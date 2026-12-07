// "Bausteine": add-on parts from the course that can be plugged onto the shield, plus the
// temperature sensor voltage on PA4.
import { MODULES, POTS, SUPPLY_MILLIVOLT } from '../../../shared/board.ts';
import type { ModuleId } from '../../../shared/board.ts';
import type { ClientMessage, FrameMessage, WorldState } from '../../../shared/protocol.ts';
import { formatNumber, h, setText } from '../lib/dom.ts';
import { buildMotorView, buildServo360View, buildServoView, buildStepperView } from './views.ts';
import type { DeviceView } from './views.ts';

const VIEW_BUILDERS: Readonly<Record<ModuleId, () => DeviceView>> = {
  stepper: buildStepperView,
  servo: buildServoView,
  servo360: buildServo360View,
  dcmotor: buildMotorView,
};

interface DeviceCard {
  readonly id: ModuleId;
  readonly element: HTMLElement;
  readonly toggle: HTMLButtonElement;
  readonly view: DeviceView;
  attached: boolean;
}

export interface DeviceTray {
  readonly element: HTMLElement;
  setWorld(world: WorldState): void;
  onFrame(frame: FrameMessage): void;
  tick(elapsedMs: number): void;
  reset(): void;
}

function buildCard(id: ModuleId, title: string, pins: string, send: (message: ClientMessage) => void): DeviceCard {
  const view = VIEW_BUILDERS[id]();
  const toggle = h('button', { className: 'btn device__toggle', type: 'button', 'aria-pressed': 'false' }, 'Anstecken');
  view.body.hidden = true;
  const element = h(
    'article',
    { className: 'device', 'data-attached': 'false' },
    h(
      'header',
      { className: 'device__head' },
      h('div', {}, h('h3', { className: 'device__title' }, title), h('p', { className: 'device__pins mono' }, pins)),
      toggle,
    ),
    view.body,
  );
  const card: DeviceCard = { id, element, toggle, view, attached: false };
  toggle.addEventListener('click', () => send({ type: 'module', id, attached: !card.attached }));
  return card;
}

function buildTemperatureControl(send: (message: ClientMessage) => void): {
  element: HTMLElement;
  set(milliVolt: number): void;
} {
  const spec = POTS.find((pot) => pot.id === 'TEMP');
  const value = h('output', { className: 'mono', for: 'temp-voltage' }, '');
  const slider = h('input', {
    type: 'range',
    id: 'temp-voltage',
    name: 'temp-voltage',
    className: 'range',
    min: 0,
    max: SUPPLY_MILLIVOLT,
    step: 10,
    value: spec?.defaultMilliVolt ?? 0,
  });
  const show = (milliVolt: number): void => setText(value, `${formatNumber(milliVolt, 0)} mV`);
  slider.addEventListener('input', () => {
    const milliVolt = Number(slider.value);
    show(milliVolt);
    send({ type: 'pot', id: 'TEMP', milliVolt });
  });
  show(Number(slider.value));
  const element = h(
    'div',
    { className: 'sensor' },
    h('label', { className: 'label', for: 'temp-voltage' }, 'Temperatursensor · Spannung an PA4'),
    slider,
    value,
  );
  return {
    element,
    set(milliVolt: number): void {
      if (document.activeElement !== slider) {
        slider.value = String(Math.round(milliVolt));
        show(milliVolt);
      }
    },
  };
}

export function buildDeviceTray(send: (message: ClientMessage) => void): DeviceTray {
  const cards = MODULES.map((module) => buildCard(module.id, module.title, module.pins, send));
  const temperature = buildTemperatureControl(send);
  let lastFrame: FrameMessage | null = null;

  const element = h(
    'section',
    { className: 'tray', 'aria-labelledby': 'tray-heading' },
    h(
      'header',
      { className: 'tray__head' },
      h('h2', { className: 'tray__title', id: 'tray-heading' }, 'Bausteine'),
      h('p', { className: 'tray__lead' }, 'Zusatzteile aus dem Unterricht – angesteckt zeigen sie, was dein Programm an ihren Pins ausgibt.'),
    ),
    h('div', { className: 'tray__grid' }, ...cards.map((card) => card.element)),
    temperature.element,
  );

  const setAttached = (card: DeviceCard, attached: boolean): void => {
    if (card.attached === attached) return;
    card.attached = attached;
    card.element.dataset.attached = String(attached);
    card.toggle.setAttribute('aria-pressed', String(attached));
    setText(card.toggle, attached ? 'Abziehen' : 'Anstecken');
    card.view.body.hidden = !attached;
    if (attached && lastFrame) {
      card.view.onFrame(lastFrame);
    }
  };

  return {
    element,
    setWorld(world: WorldState): void {
      for (const card of cards) {
        setAttached(card, world.modules[card.id]);
      }
      temperature.set(world.pots.TEMP);
    },
    onFrame(frame: FrameMessage): void {
      lastFrame = frame;
      for (const card of cards) {
        if (card.attached) card.view.onFrame(frame);
      }
    },
    tick(elapsedMs: number): void {
      for (const card of cards) {
        if (card.attached) card.view.tick(elapsedMs);
      }
    },
    reset(): void {
      lastFrame = null;
      for (const card of cards) {
        card.view.reset();
      }
    },
  };
}
