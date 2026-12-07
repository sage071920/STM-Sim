// State of everything outside the microcontroller (switches, buttons, potis, jumper) and
// its translation into commands for the simulator core. Pure functions, no I/O.
import {
  BUTTONS,
  DIP_OFF_LEVEL,
  DIP_SWITCHES,
  GENERATOR,
  MODULES,
  POTS,
  SUPPLY_MILLIVOLT,
} from '../../shared/board.ts';
import type { ButtonId, ModuleId, PinToken, PotId } from '../../shared/board.ts';
import type { ClientMessage, WorldState } from '../../shared/protocol.ts';

const MIN_SPEED = 0.01;
const MAX_SPEED = 4;

export interface WorldChange {
  readonly world: WorldState;
  /** Commands that bring a running simulation up to date. */
  readonly commands: readonly string[];
}

function fromEntries<K extends string, V>(entries: readonly (readonly [K, V])[]): Record<K, V> {
  return Object.fromEntries(entries) as Record<K, V>;
}

export function defaultWorld(): WorldState {
  return {
    dip: DIP_SWITCHES.map(() => false),
    buttons: fromEntries<ButtonId, boolean>(BUTTONS.map((button) => [button.id, false])),
    pots: fromEntries<PotId, number>(POTS.map((pot) => [pot.id, pot.defaultMilliVolt])),
    generator: { target: 'off', hz: GENERATOR.defaultHz },
    modules: fromEntries<ModuleId, boolean>(MODULES.map((module) => [module.id, false])),
    speed: 1,
    paused: false,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Levels that the parts wired to one pin put on it: 1, 0, or null when nothing drives. */
function sourcesOnPin(world: WorldState, pin: PinToken): (0 | 1 | null)[] {
  const levels: (0 | 1 | null)[] = [];
  DIP_SWITCHES.forEach((dip, index) => {
    if (dip.pin === pin) {
      levels.push(world.dip[index] ? 1 : DIP_OFF_LEVEL);
    }
  });
  for (const button of BUTTONS) {
    if (button.pin === pin) {
      levels.push(world.buttons[button.id] ? button.pressedLevel : button.releasedLevel);
    }
  }
  return levels;
}

function wiredDigitalPins(): PinToken[] {
  return [...new Set([...DIP_SWITCHES.map((dip) => dip.pin), ...BUTTONS.map((button) => button.pin)])];
}

/** A closed contact to 3.3 V wins over a pull resistor on the shield. */
function driveCommand(world: WorldState, pin: PinToken): string {
  const levels = sourcesOnPin(world, pin);
  const state = levels.includes(1) ? '1' : levels.includes(0) ? '0' : 'z';
  return `drv ${pin} ${state}`;
}

function potCommand(world: WorldState, id: PotId): string {
  const spec = POTS.find((pot) => pot.id === id);
  return `adc ${spec?.pin ?? 'A0'} ${Math.round(world.pots[id])}`;
}

function generatorCommand(world: WorldState): string {
  const { target, hz } = world.generator;
  return target === 'off' ? 'fgen off 0' : `fgen ${target} ${Math.round(hz)}`;
}

/** Complete description of the outside world, used when a sketch (re)starts. */
export function worldCommands(world: WorldState): string[] {
  return [
    ...wiredDigitalPins().map((pin) => driveCommand(world, pin)),
    ...POTS.map((pot) => potCommand(world, pot.id)),
    generatorCommand(world),
    `speed ${world.speed}`,
    ...(world.paused ? ['pause'] : []),
  ];
}

function pinOfDip(index: number): PinToken | null {
  return DIP_SWITCHES[index]?.pin ?? null;
}

function pinOfButton(id: ButtonId): PinToken | null {
  return BUTTONS.find((button) => button.id === id)?.pin ?? null;
}

/** Applies a message from the UI. Returns null for messages that do not concern the world. */
export function applyToWorld(world: WorldState, message: ClientMessage): WorldChange | null {
  switch (message.type) {
    case 'dip': {
      const pin = pinOfDip(message.index);
      if (!pin) return null;
      const next = { ...world, dip: world.dip.map((on, index) => (index === message.index ? message.on : on)) };
      return { world: next, commands: [driveCommand(next, pin)] };
    }
    case 'button': {
      const pin = pinOfButton(message.id);
      if (!pin) return null;
      const next = { ...world, buttons: { ...world.buttons, [message.id]: message.pressed } };
      return { world: next, commands: [driveCommand(next, pin)] };
    }
    case 'pot': {
      const milliVolt = clamp(message.milliVolt, 0, SUPPLY_MILLIVOLT);
      const next = { ...world, pots: { ...world.pots, [message.id]: milliVolt } };
      return { world: next, commands: [potCommand(next, message.id)] };
    }
    case 'generator': {
      const target = message.target === 'off' || GENERATOR.pins.includes(message.target) ? message.target : 'off';
      const hz = clamp(message.hz, GENERATOR.minHz, GENERATOR.maxHz);
      const next = { ...world, generator: { target, hz } };
      return { world: next, commands: [generatorCommand(next)] };
    }
    case 'module': {
      const next = { ...world, modules: { ...world.modules, [message.id]: message.attached } };
      return { world: next, commands: [] };
    }
    case 'speed': {
      const next = { ...world, speed: clamp(message.speed, MIN_SPEED, MAX_SPEED) };
      return { world: next, commands: [`speed ${next.speed}`] };
    }
    case 'pause': {
      const next = { ...world, paused: message.paused };
      return { world: next, commands: [message.paused ? 'pause' : 'resume'] };
    }
    default:
      return null;
  }
}

/** Buttons are momentary: after a restart of the UI or server none of them is held down. */
export function releaseAllButtons(world: WorldState): WorldState {
  return { ...world, buttons: fromEntries<ButtonId, boolean>(BUTTONS.map((button) => [button.id, false])) };
}
