// Two-digit 7-segment display. Segments a..g,dp = PC0..PC7; PC11 enables the right digit,
// PC12 the left one. Brightness per segment comes pre-multiplexed from the simulator core.
import { s, setAttr } from '../lib/dom.ts';
import { opacity, perceived } from '../lib/light.ts';
import { group, rect } from './art.ts';

const DIGIT_WIDTH = 55;
const DIGIT_HEIGHT = 75;
const LEFT_DIGIT_X = 216;
const RIGHT_DIGIT_X = 275;
const DIGIT_Y = 15;
const SEGMENTS_PER_DIGIT = 8;

/** Horizontal bar with pointed ends between (x0, y) and (x1, y). */
function horizontal(x0: number, x1: number, y: number): string {
  const t = 3.1;
  return `${x0},${y} ${x0 + t},${y - t} ${x1 - t},${y - t} ${x1},${y} ${x1 - t},${y + t} ${x0 + t},${y + t}`;
}

function vertical(x: number, y0: number, y1: number): string {
  const t = 3.1;
  return `${x},${y0} ${x + t},${y0 + t} ${x + t},${y1 - t} ${x},${y1} ${x - t},${y1 - t} ${x - t},${y0 + t}`;
}

/** Outline of segments a..g in digit coordinates (before the slant). */
const SEGMENT_SHAPES: readonly string[] = [
  horizontal(5, 31, 4), // a
  vertical(32.5, 5.5, 28.5), // b
  vertical(32.5, 31.5, 54.5), // c
  horizontal(5, 31, 56), // d
  vertical(3.5, 31.5, 54.5), // e
  vertical(3.5, 5.5, 28.5), // f
  horizontal(5, 31, 30), // g
];

function buildDigit(x: number): { node: SVGGElement; segments: SVGElement[] } {
  const segments: SVGElement[] = [];
  const shapes: SVGElement[] = [];
  SEGMENT_SHAPES.forEach((points) => {
    const lit = s('polygon', { points, className: 'segment-lit', opacity: 0 });
    shapes.push(s('polygon', { points, className: 'segment-off' }), lit);
    segments.push(lit);
  });
  const dot = s('circle', { cx: 41.5, cy: 56, r: 3, className: 'segment-lit', opacity: 0 });
  shapes.push(s('circle', { cx: 41.5, cy: 56, r: 3, className: 'segment-off' }), dot);
  segments.push(dot);

  const face = s('g', { transform: `translate(${x + 9} ${DIGIT_Y + 7.5}) skewX(-6)` }, ...shapes);
  const node = group(
    'digit',
    rect(x + 2, DIGIT_Y + 3, DIGIT_WIDTH, DIGIT_HEIGHT, 'digit-shadow', 1.5),
    rect(x, DIGIT_Y, DIGIT_WIDTH, DIGIT_HEIGHT, 'digit-package', 1.5),
    rect(x + 3, DIGIT_Y + 3, DIGIT_WIDTH - 6, DIGIT_HEIGHT - 6, 'digit-face', 1),
    face,
  );
  return { node, segments };
}

export interface SegmentDisplay {
  readonly element: SVGGElement;
  /** `values`: 8 smoothed brightness values for the right digit, then 8 for the left. */
  render(values: Float32Array, offset: number): void;
}

export function buildSevenSegment(): SegmentDisplay {
  const left = buildDigit(LEFT_DIGIT_X);
  const right = buildDigit(RIGHT_DIGIT_X);
  const element = group('seven-segment', left.node, right.node);
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', 'Zweistellige 7-Segment-Anzeige');
  const order = [...right.segments, ...left.segments]; // frame order: right digit first

  return {
    element,
    render(values: Float32Array, offset: number): void {
      for (let i = 0; i < 2 * SEGMENTS_PER_DIGIT; i++) {
        const segment = order[i];
        if (segment) {
          setAttr(segment, 'opacity', opacity(perceived(values[offset + i] ?? 0)));
        }
      }
    },
  };
}
