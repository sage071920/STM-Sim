// Drawing primitives for the board artwork. Coordinates are in board units
// (1 unit = 2 px of the reference photo); colours come from classes in board.css.
import { s } from '../lib/dom.ts';

export const BOARD_WIDTH = 1010;
export const BOARD_HEIGHT = 572;

export function group(className: string, ...children: SVGElement[]): SVGGElement {
  return s('g', { className }, ...children);
}

export function rect(x: number, y: number, width: number, height: number, className: string, radius = 0): SVGRectElement {
  return s('rect', { x, y, width, height, rx: radius, className });
}

export function circle(cx: number, cy: number, r: number, className: string): SVGCircleElement {
  return s('circle', { cx, cy, r, className });
}

export interface TextOptions {
  readonly anchor?: 'start' | 'middle' | 'end';
  readonly rotate?: number;
  readonly size?: number;
}

/** Silkscreen-style text. Decorative labels are hidden from assistive technology. */
export function label(x: number, y: number, content: string, className = 'silk', options: TextOptions = {}): SVGTextElement {
  return s(
    'text',
    {
      x,
      y,
      className,
      'text-anchor': options.anchor ?? 'start',
      'font-size': options.size ?? 7,
      transform: options.rotate ? `rotate(${options.rotate} ${x} ${y})` : null,
      'aria-hidden': 'true',
    },
    content,
  );
}

/** Axial resistor lying horizontally, with its two solder pads. */
export function resistor(x: number, y: number, width = 40): SVGGElement {
  const bodyWidth = width * 0.5;
  const bodyX = x + (width - bodyWidth) / 2;
  return group(
    'part-resistor',
    s('line', { x1: x, y1: y, x2: x + width, y2: y, className: 'wire' }),
    circle(x, y, 2.1, 'pad'),
    circle(x + width, y, 2.1, 'pad'),
    rect(bodyX, y - 2.6, bodyWidth, 5.2, 'resistor-body', 2.4),
    rect(bodyX + bodyWidth * 0.2, y - 2.6, 1.6, 5.2, 'resistor-band'),
    rect(bodyX + bodyWidth * 0.42, y - 2.6, 1.6, 5.2, 'resistor-band resistor-band--dark'),
    rect(bodyX + bodyWidth * 0.64, y - 2.6, 1.6, 5.2, 'resistor-band'),
  );
}

/** Gold-plated 2 mm socket (high-current outputs and PC8..PC15 test points). */
export function goldSocket(x: number, y: number, name: string, labelDx = 0, labelDy = -12): SVGGElement {
  return group(
    'part-socket',
    circle(x, y, 10, 'socket-pad'),
    circle(x, y, 7.2, 'socket-gold'),
    circle(x, y, 3.6, 'socket-hole'),
    label(x + labelDx, y + labelDy, name, 'silk', { anchor: 'middle', size: 7.5 }),
  );
}

/** Pin or socket header: a black body with one contact per position. */
export function header(x: number, y: number, columns: number, rows: number, pitch = 6.3, female = true): SVGGElement {
  const body = rect(x, y, columns * pitch, rows * pitch, female ? 'header-body' : 'header-body header-body--pins', 0.8);
  const contacts: SVGElement[] = [];
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const cx = x + pitch * (column + 0.5);
      const cy = y + pitch * (row + 0.5);
      contacts.push(
        female ? rect(cx - 1.5, cy - 1.5, 3, 3, 'header-hole', 0.4) : rect(cx - 1.1, cy - 1.1, 2.2, 2.2, 'header-pin'),
      );
    }
  }
  return group('part-header', body, ...contacts);
}

export function electrolytic(x: number, y: number, r: number): SVGGElement {
  return group(
    'part-capacitor',
    circle(x, y, r, 'cap-can'),
    circle(x, y, r * 0.74, 'cap-top'),
    s('path', { d: `M${x - r * 0.5} ${y} H${x + r * 0.5} M${x} ${y - r * 0.5} V${y + r * 0.5}`, className: 'cap-vent' }),
  );
}

/** Dual in-line IC with legs on the long sides. */
export function dipIc(x: number, y: number, width: number, height: number, legs: number): SVGGElement {
  const parts: SVGElement[] = [];
  const pitch = width / legs;
  for (let i = 0; i < legs; i++) {
    const legX = x + pitch * (i + 0.5) - 2;
    parts.push(rect(legX, y - 5, 4, 6, 'ic-leg'), rect(legX, y + height - 1, 4, 6, 'ic-leg'));
  }
  parts.push(rect(x, y, width, height, 'ic-body', 1.5), circle(x + 5, y + height / 2, 2.6, 'ic-notch'));
  return group('part-ic', ...parts);
}

/** Small through-hole transistor (TO-92) seen from above. */
export function transistor(x: number, y: number): SVGGElement {
  return group('part-transistor', s('path', { d: `M${x - 8} ${y - 3} h16 v6 a8 8 0 0 1 -16 0 z`, className: 'ic-body' }));
}

/** Mounting hole of a PCB. */
export function mountingHole(x: number, y: number, r = 6): SVGGElement {
  return group('part-hole', circle(x, y, r + 2.5, 'hole-ring'), circle(x, y, r, 'hole'));
}
