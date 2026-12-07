// The eight LEDs LC0..LC7 (PC0..PC7) in two staggered columns, as on the shield.
import { LEDS } from '../../../shared/board.ts';
import type { LedColor } from '../../../shared/board.ts';
import { s, setAttr } from '../lib/dom.ts';
import { opacity, perceived } from '../lib/light.ts';
import { circle, group, label } from './art.ts';

const RADIUS = 7.6;
const HALO_RADIUS = 24;

/** Centre of LC0..LC7. Even numbers sit in the right column, odd ones in the left. */
const POSITIONS: readonly (readonly [number, number])[] = [
  [479, 34],
  [452, 46],
  [479, 61],
  [452, 70],
  [479, 85],
  [452, 94],
  [479, 111],
  [452, 120],
];

interface LedView {
  readonly lit: SVGCircleElement;
  readonly halo: SVGCircleElement;
}

function buildLed(x: number, y: number, color: LedColor, name: string, labelLeft: boolean): { node: SVGGElement; view: LedView } {
  const lit = circle(x, y, RADIUS, `led-lit led-lit--${color}`);
  const halo = s('circle', { cx: x, cy: y, r: HALO_RADIUS, fill: `url(#halo-${color})`, className: 'led-halo' });
  lit.setAttribute('opacity', '0');
  halo.setAttribute('opacity', '0');
  const node = group(
    'led',
    circle(x, y, RADIUS + 2.2, 'led-base'),
    circle(x, y, RADIUS, `led-dome led-dome--${color}`),
    lit,
    s('ellipse', { cx: x - 2.2, cy: y - 2.6, rx: 2.6, ry: 1.6, className: 'led-shine' }),
    // as on the shield: vertical text left of the left column, horizontal above the right one
    labelLeft
      ? label(x - 11, y + 6, name, 'silk silk--small', { rotate: -90, size: 5.5 })
      : label(x - 13, y - 7, name, 'silk silk--small', { anchor: 'middle', size: 5.5 }),
  );
  return { node, view: { lit, halo } };
}

export interface LedBank {
  readonly element: SVGGElement;
  /** Halos are drawn in a separate layer above the other parts. */
  readonly halos: SVGGElement;
  /** `values`: smoothed duty cycle (0..1) of PC0..PC7 starting at `offset`. */
  render(values: Float32Array, offset: number): void;
}

export function buildLeds(): LedBank {
  const views: LedView[] = [];
  const nodes: SVGGElement[] = [];
  LEDS.forEach((led, index) => {
    const [x, y] = POSITIONS[index] ?? [0, 0];
    const { node, view } = buildLed(x, y, led.color, led.label, index % 2 === 1);
    nodes.push(node);
    views.push(view);
  });
  const element = group('leds', ...nodes);
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', 'Acht LEDs LC0 bis LC7 an PC0 bis PC7');
  const halos = group('led-halos', ...views.map((view) => view.halo));
  halos.setAttribute('aria-hidden', 'true');

  return {
    element,
    halos,
    render(values: Float32Array, offset: number): void {
      views.forEach((view, index) => {
        const level = perceived(values[offset + index] ?? 0);
        setAttr(view.lit, 'opacity', opacity(level));
        setAttr(view.halo, 'opacity', opacity(level * 0.9));
      });
    },
  };
}
