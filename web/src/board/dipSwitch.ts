// DIP switch S1: switch 1 = PB7 ... switch 8 = PB0, up = ON = High.
import { DIP_SWITCHES } from '../../../shared/board.ts';
import { s, setAttr } from '../lib/dom.ts';
import { group, label, rect } from './art.ts';
import { bindActivate } from './controls.ts';

const BODY = { x: 320, y: 257, width: 116, height: 52 } as const;
const FIRST_SLOT_X = 330.6;
const SLOT_PITCH = 13.4;
const SLOT_TOP = 271;
const SLOT_HEIGHT = 21;
const SLOT_WIDTH = 7.6;
const SLIDER_HEIGHT = 9.5;

export interface DipSwitchBank {
  readonly element: SVGGElement;
  setPositions(positions: readonly boolean[]): void;
}

export function buildDipSwitch(onToggle: (index: number, on: boolean) => void): DipSwitchBank {
  const switches: SVGGElement[] = [];
  let positions: boolean[] = DIP_SWITCHES.map(() => false);

  const render = (): void => {
    positions.forEach((on, index) => {
      const control = switches[index];
      if (!control) return;
      setAttr(control, 'aria-checked', String(on));
      control.classList.toggle('is-on', on);
    });
  };

  DIP_SWITCHES.forEach((spec, index) => {
    const center = FIRST_SLOT_X + index * SLOT_PITCH;
    // Drawn in the OFF position (bottom); the stylesheet moves it up when the switch is on.
    const sliderY = SLOT_TOP + SLOT_HEIGHT - SLIDER_HEIGHT - 1;
    const slider = rect(center - SLOT_WIDTH / 2 + 0.6, sliderY, SLOT_WIDTH - 1.2, SLIDER_HEIGHT, 'dip-slider', 0.8);
    const control = s(
      'g',
      {
        className: 'dip-switch control',
        role: 'switch',
        tabindex: 0,
        'aria-checked': 'false',
        'aria-label': `DIP-Schalter ${spec.number} an P${spec.pin}`,
      },
      rect(center - SLOT_PITCH / 2, BODY.y + 6, SLOT_PITCH, BODY.height - 8, 'hit-area'),
      rect(center - SLOT_WIDTH / 2, SLOT_TOP, SLOT_WIDTH, SLOT_HEIGHT, 'dip-slot', 0.8),
      slider,
      label(center, BODY.y + BODY.height - 6, String(spec.number), 'dip-number', { anchor: 'middle', size: 9 }),
    );
    bindActivate(control, () => {
      const next = !(positions[index] ?? false);
      positions = positions.map((on, i) => (i === index ? next : on));
      render();
      onToggle(index, next);
    });
    switches.push(control);
  });

  const pinLabels = DIP_SWITCHES.map((spec, index) =>
    label(FIRST_SLOT_X + index * SLOT_PITCH + 2, BODY.y + BODY.height + 17, `P${spec.pin}`, 'silk silk--small', {
      rotate: -90,
      size: 5.5,
    }),
  );

  const element = group(
    'dip',
    rect(BODY.x, BODY.y, BODY.width, BODY.height, 'dip-body', 1.5),
    label(BODY.x + 6, BODY.y + 13, 'ON', 'dip-number', { size: 9.5 }),
    ...switches,
    ...pinLabels,
    label(BODY.x + 7, BODY.y - 3, 'S1', 'silk', { size: 7 }),
    label(BODY.x + 72, BODY.y - 4, 'On = High', 'silk', { size: 7.5 }),
  );
  render();

  return {
    element,
    setPositions(next: readonly boolean[]): void {
      positions = DIP_SWITCHES.map((_, index) => next[index] ?? false);
      render();
    },
  };
}
