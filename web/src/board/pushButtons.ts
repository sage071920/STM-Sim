// The six tact switches of the shield (high-active): PB0, PB3, PB4 next to the DIP switch
// and PA1, PA6, PA10 at the lower edge.
import { BUTTONS } from '../../../shared/board.ts';
import type { ButtonId } from '../../../shared/board.ts';
import { s } from '../lib/dom.ts';
import { circle, group, label, rect } from './art.ts';
import { bindMomentary } from './controls.ts';
import type { Momentary } from './controls.ts';

const SIZE = 30;

interface Placement {
  readonly x: number;
  readonly y: number;
  readonly labelY: number;
}

const PLACEMENTS: Readonly<Partial<Record<ButtonId, Placement>>> = {
  PB0: { x: 150.7, y: 303, labelY: 329 },
  PB3: { x: 193.4, y: 303, labelY: 329 },
  PB4: { x: 236.3, y: 303, labelY: 329 },
  PA1: { x: 525, y: 505, labelY: 483 },
  PA6: { x: 598, y: 505, labelY: 483 },
  PA10: { x: 674, y: 505, labelY: 483 },
};

/** A 6x6 mm tact switch seen from above; the returned element is the operable control. */
export function buildTactSwitch(x: number, y: number, ariaLabel: string, capClass = 'tact-cap'): SVGGElement {
  const half = SIZE / 2;
  const corner = half - 4;
  return s(
    'g',
    { className: 'tact control', role: 'button', tabindex: 0, 'aria-pressed': 'false', 'aria-label': ariaLabel },
    rect(x - half - 4, y - 5, SIZE + 8, 10, 'tact-legs', 1),
    rect(x - half, y - half, SIZE, SIZE, 'tact-body', 3),
    circle(x - corner, y - corner, 2.2, 'tact-rivet'),
    circle(x + corner, y - corner, 2.2, 'tact-rivet'),
    circle(x - corner, y + corner, 2.2, 'tact-rivet'),
    circle(x + corner, y + corner, 2.2, 'tact-rivet'),
    circle(x, y, 10.5, 'tact-well'),
    circle(x, y, 9, capClass),
    circle(x, y, 13, 'tact-latch-ring'),
  );
}

export interface ButtonBank {
  readonly element: SVGGElement;
  setPressed(states: Readonly<Record<ButtonId, boolean>>): void;
}

export function buildPushButtons(onChange: (id: ButtonId, pressed: boolean) => void): ButtonBank {
  const bindings = new Map<ButtonId, Momentary>();
  const nodes: SVGElement[] = [];

  for (const spec of BUTTONS) {
    const place = PLACEMENTS[spec.id];
    if (!place) continue; // the user button belongs to the Nucleo
    const control = buildTactSwitch(place.x, place.y, `Taster ${spec.id}, high-aktiv`);
    bindings.set(spec.id, bindMomentary(control, (pressed) => onChange(spec.id, pressed)));
    nodes.push(control, label(place.x, place.labelY, spec.id, 'silk', { anchor: 'middle', size: 8 }));
  }

  const element = group(
    'push-buttons',
    label(222, 276, 'On = High', 'silk', { anchor: 'middle', size: 7.5 }),
    ...nodes,
  );

  return {
    element,
    setPressed(states: Readonly<Record<ButtonId, boolean>>): void {
      for (const [id, binding] of bindings) {
        binding.setPressed(states[id] ?? false);
      }
    },
  };
}
