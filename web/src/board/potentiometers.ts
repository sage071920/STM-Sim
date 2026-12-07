// Trimmer potis of the shield: R50 (voltage on PA0) and R49 (frequency generator), plus
// the jumper that routes the generator signal to PA1 or PA7.
import { GENERATOR, SUPPLY_MILLIVOLT } from '../../../shared/board.ts';
import type { GeneratorTarget, WorldState } from '../../../shared/protocol.ts';
import { formatNumber, s, setAttr, setText } from '../lib/dom.ts';
import { circle, group, label, rect } from './art.ts';
import { bindActivate, bindKnob, knobAngle } from './controls.ts';

const BODY_SIZE = 36;
const KNOB_RADIUS = 12.5;

interface Trimmer {
  readonly node: SVGGElement;
  setValue(value: number, valueText: string): void;
  value(): number;
  /** True while the user is turning the knob; server echoes must not fight the pointer. */
  isDragging(): boolean;
}

interface TrimmerOptions {
  readonly x: number;
  readonly y: number;
  readonly ariaLabel: string;
  onInput(value: number): void;
}

function buildTrimmer(options: TrimmerOptions): Trimmer {
  const { x, y } = options;
  let current = 0.5;
  const pointer = s(
    'g',
    {},
    circle(x, y, KNOB_RADIUS, 'trimmer-knob'),
    s('path', {
      d: `M${x - 2} ${y - KNOB_RADIUS + 1} L${x} ${y - KNOB_RADIUS - 3.5} L${x + 2} ${y - KNOB_RADIUS + 1} Z`,
      className: 'trimmer-mark',
    }),
    rect(x - 1.4, y - KNOB_RADIUS + 2, 2.8, KNOB_RADIUS + 3, 'trimmer-slot', 1),
    rect(x - 5.5, y - 1.4, 11, 2.8, 'trimmer-slot', 1),
  );
  const node = s(
    'g',
    {
      className: 'trimmer control',
      role: 'slider',
      tabindex: 0,
      'aria-label': options.ariaLabel,
      'aria-valuemin': 0,
      'aria-valuemax': 100,
    },
    rect(x - BODY_SIZE / 2, y - BODY_SIZE / 2, BODY_SIZE, BODY_SIZE, 'trimmer-body', 2.5),
    circle(x, y, KNOB_RADIUS + 3.5, 'trimmer-ring'),
    pointer,
  );
  bindKnob(node, { centerX: x, centerY: y, onInput: options.onInput }, () => current);

  return {
    node,
    value: () => current,
    isDragging: () => node.classList.contains('is-dragging'),
    setValue(value: number, valueText: string): void {
      current = value;
      setAttr(pointer, 'transform', `rotate(${knobAngle(value).toFixed(1)} ${x} ${y})`);
      setAttr(node, 'aria-valuenow', String(Math.round(value * 100)));
      setAttr(node, 'aria-valuetext', valueText);
    },
  };
}

/** Value tag next to a part, e.g. "1,65 V". */
function readout(x: number, y: number, width: number): { node: SVGGElement; text: SVGTextElement } {
  const text = s('text', { x: x + width / 2, y: y + 8.6, className: 'readout-text', 'text-anchor': 'middle', 'font-size': 8 });
  return { node: group('readout', rect(x, y, width, 12, 'readout-box', 1.5), text), text };
}

const JUMPER = { x: 706, y: 499 } as const;
const JUMPER_PITCH = 9;
const TARGETS: readonly GeneratorTarget[] = ['off', 'A1', 'A7'];

function jumperDescription(target: GeneratorTarget): string {
  return target === 'off' ? 'nicht gesteckt' : `auf P${target} gesteckt`;
}

export interface PotBank {
  readonly element: SVGGElement;
  setWorld(world: WorldState): void;
}

export interface PotHandlers {
  onVoltage(milliVolt: number): void;
  onGenerator(target: GeneratorTarget, hz: number): void;
}

export function buildPotentiometers(handlers: PotHandlers): PotBank {
  let generator: WorldState['generator'] = { target: 'off', hz: GENERATOR.defaultHz };
  const span = GENERATOR.maxHz - GENERATOR.minHz;

  const voltageReadout = readout(578, 44, 40);
  const frequencyReadout = readout(262, 327, 42);

  const voltage = buildTrimmer({
    x: 555,
    y: 50,
    ariaLabel: 'Poti R50, Spannung an PA0',
    onInput: (value) => {
      showVoltage(value * SUPPLY_MILLIVOLT);
      handlers.onVoltage(value * SUPPLY_MILLIVOLT);
    },
  });
  const frequency = buildTrimmer({
    x: 283,
    y: 308,
    ariaLabel: 'Poti R49, Frequenz des Frequenzgenerators',
    onInput: (value) => {
      generator = { ...generator, hz: GENERATOR.minHz + value * span };
      showGenerator();
      handlers.onGenerator(generator.target, generator.hz);
    },
  });

  const cap = rect(JUMPER.x, JUMPER.y - 4.5, JUMPER_PITCH * 2, 9, 'jumper-cap', 1.5);
  const jumper = s(
    'g',
    { className: 'jumper-select control', role: 'button', tabindex: 0 },
    rect(JUMPER.x - 4, JUMPER.y - 9, JUMPER_PITCH * 3 + 8, 18, 'hit-area'),
    rect(JUMPER.x - 2, JUMPER.y - 4, JUMPER_PITCH * 3 + 4, 8, 'header-body', 1),
    ...[0, 1, 2].map((i) => rect(JUMPER.x + JUMPER_PITCH * (i + 0.5) - 1.4, JUMPER.y - 1.4, 2.8, 2.8, 'header-pin')),
    cap,
  );
  bindActivate(jumper, () => {
    const next = TARGETS[(TARGETS.indexOf(generator.target) + 1) % TARGETS.length] ?? 'off';
    generator = { ...generator, target: next };
    showGenerator();
    handlers.onGenerator(generator.target, generator.hz);
  });

  function showVoltage(milliVolt: number): void {
    const text = `${formatNumber(milliVolt / 1000, 2)} V`;
    voltage.setValue(milliVolt / SUPPLY_MILLIVOLT, text);
    setText(voltageReadout.text, text);
  }

  function showGenerator(): void {
    const text = `${Math.round(generator.hz)} Hz`;
    frequency.setValue((generator.hz - GENERATOR.minHz) / span, text);
    setText(frequencyReadout.text, text);
    // The cap bridges the middle pin (generator) with PA1 (left) or PA7 (right).
    const offset = generator.target === 'A1' ? 0 : generator.target === 'A7' ? JUMPER_PITCH : JUMPER_PITCH * 2.4;
    setAttr(cap, 'x', String(JUMPER.x + offset));
    setAttr(cap, 'width', String(generator.target === 'off' ? JUMPER_PITCH * 0.9 : JUMPER_PITCH * 2));
    jumper.classList.toggle('is-off', generator.target === 'off');
    setAttr(jumper, 'aria-label', `Jumper Frequenzgenerator: ${jumperDescription(generator.target)}. Aktivieren zum Umstecken.`);
  }

  const element = group(
    'potentiometers',
    voltage.node,
    voltageReadout.node,
    label(555, 79, 'A0', 'silk', { anchor: 'middle', size: 8 }),
    label(578, 40, 'R50', 'silk silk--small', { size: 6 }),
    frequency.node,
    frequencyReadout.node,
    label(294, 276, 'Frequenz', 'silk', { anchor: 'middle', size: 7.5 }),
    jumper,
    label(JUMPER.x - 6, JUMPER.y + 3, 'PA1', 'silk silk--small', { anchor: 'end', size: 6 }),
    label(JUMPER.x + JUMPER_PITCH * 3 + 6, JUMPER.y + 3, 'PA7', 'silk silk--small', { size: 6 }),
    label(JUMPER.x + JUMPER_PITCH * 1.5, JUMPER.y + 17, 'FREQUENZ', 'silk silk--small', { anchor: 'middle', size: 6 }),
  );
  showVoltage(SUPPLY_MILLIVOLT / 2);
  showGenerator();

  return {
    element,
    setWorld(world: WorldState): void {
      if (!voltage.isDragging()) {
        showVoltage(world.pots.R50);
      }
      if (!frequency.isDragging()) {
        generator = world.generator;
        showGenerator();
      }
    },
  };
}
