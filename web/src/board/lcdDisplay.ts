// LCD module 16x2 (HD44780 with I2C backpack) drawn as a dot matrix.
import type { LcdMessage } from '../../../shared/protocol.ts';
import { s } from '../lib/dom.ts';
import { circle, group, header, label, rect } from './art.ts';
import { GLYPH_COLUMNS, GLYPH_ROWS, glyph } from './lcdFont.ts';

const MODULE = { x: 15, y: 340, width: 490, height: 217 } as const;
const BEZEL = { x: 37, y: 375, width: 443, height: 152 } as const;
const SCREEN = { x: 55, y: 406, width: 407, height: 93 } as const;

const COLUMNS = 16;
const ROWS = 2;
const DOT_PITCH = 4.06;
const DOT_SIZE = 3.45;
const CELL_PITCH = DOT_PITCH * (GLYPH_COLUMNS + 1);
const ROW_PITCH = DOT_PITCH * (GLYPH_ROWS + 1.4);
const MATRIX_X = SCREEN.x + (SCREEN.width - (CELL_PITCH * COLUMNS - DOT_PITCH)) / 2;
const MATRIX_Y = SCREEN.y + (SCREEN.height - (ROW_PITCH + DOT_PITCH * GLYPH_ROWS)) / 2;
const DOTS_PER_CELL = GLYPH_COLUMNS * GLYPH_ROWS;
const CURSOR_ROW = GLYPH_ROWS - 1;
const BLINK_INTERVAL_MS = 400;
const NO_CUSTOM_GLYPHS: readonly (readonly number[])[] = [];

function buildDots(): SVGRectElement[] {
  const dots: SVGRectElement[] = [];
  for (let row = 0; row < ROWS; row++) {
    for (let column = 0; column < COLUMNS; column++) {
      for (let dotRow = 0; dotRow < GLYPH_ROWS; dotRow++) {
        for (let dotColumn = 0; dotColumn < GLYPH_COLUMNS; dotColumn++) {
          dots.push(
            rect(
              MATRIX_X + column * CELL_PITCH + dotColumn * DOT_PITCH,
              MATRIX_Y + row * ROW_PITCH + dotRow * DOT_PITCH,
              DOT_SIZE,
              DOT_SIZE,
              'lcd-dot',
              0.35,
            ),
          );
        }
      }
    }
  }
  return dots;
}

function moduleArtwork(): SVGElement[] {
  const pinNames = ['VSS', 'VDD', 'V0', 'RS', 'RW', 'E', 'D0', 'D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'A', 'K'];
  const pinLabels = pinNames.map((name, index) =>
    label(462 - index * 15.6, 552, name, 'silk silk--small', { anchor: 'middle', size: 5.5, rotate: 0 }),
  );
  return [
    rect(MODULE.x, MODULE.y, MODULE.width, MODULE.height, 'lcd-pcb', 3),
    ...[
      [22, 352],
      [497, 348],
      [22, 546],
      [497, 546],
    ].map(([x, y]) => group('lcd-screw', circle(x ?? 0, y ?? 0, 7, 'screw'), rect((x ?? 0) - 4.5, (y ?? 0) - 0.9, 9, 1.8, 'screw-slot'))),
    rect(BEZEL.x, BEZEL.y, BEZEL.width, BEZEL.height, 'lcd-bezel', 3),
    rect(SCREEN.x - 9, SCREEN.y - 9, SCREEN.width + 18, SCREEN.height + 18, 'lcd-glass', 2),
    rect(SCREEN.x, SCREEN.y, SCREEN.width, SCREEN.height, 'lcd-screen', 1.5),
    header(216, 532, 16, 1, 15.6, false),
    ...pinLabels,
    label(210, 549, '16', 'silk silk--small', { anchor: 'end', size: 6 }),
    label(476, 549, '1', 'silk silk--small', { size: 6 }),
  ];
}

export interface LcdView {
  readonly element: SVGGElement;
  show(message: LcdMessage | null): void;
  /** Advances the cursor blink; `nowMs` is a monotonic clock. */
  tick(nowMs: number): void;
}

export function buildLcd(): LcdView {
  const dots = buildDots();
  const state = new Uint8Array(dots.length);
  let current: LcdMessage | null = null;
  let blinkOn = true;

  const matrix = group('lcd-matrix', ...dots);
  const description = s('desc', {});
  const element = group('lcd', ...moduleArtwork(), matrix);
  element.setAttribute('role', 'img');
  element.setAttribute('aria-label', 'LCD-Anzeige 2 mal 16 Zeichen');
  element.append(description);

  const setDot = (index: number, on: boolean): void => {
    const value = on ? 1 : 0;
    if (state[index] !== value) {
      state[index] = value;
      dots[index]?.classList.toggle('is-on', on);
    }
  };

  const paintCell = (cell: number, rows: readonly number[]): void => {
    for (let dotRow = 0; dotRow < GLYPH_ROWS; dotRow++) {
      const bits = rows[dotRow] ?? 0;
      for (let dotColumn = 0; dotColumn < GLYPH_COLUMNS; dotColumn++) {
        setDot(cell * DOTS_PER_CELL + dotRow * GLYPH_COLUMNS + dotColumn, ((bits >> (GLYPH_COLUMNS - 1 - dotColumn)) & 1) === 1);
      }
    }
  };

  const withCursor = (rows: readonly number[], message: LcdMessage): readonly number[] => {
    if (message.blink && blinkOn) {
      return rows.map(() => 0b11111);
    }
    return message.cur ? rows.map((bits, row) => (row === CURSOR_ROW ? 0b11111 : bits)) : rows;
  };

  const paint = (): void => {
    const message = current;
    matrix.classList.toggle('is-uninitialised', !message?.init);
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < COLUMNS; column++) {
        const cell = row * COLUMNS + column;
        if (!message?.init) {
          // Power-on state of a 2-line module: the upper line shows solid blocks.
          paintCell(cell, glyph(row === 0 ? 0xff : 0x20, NO_CUSTOM_GLYPHS));
          continue;
        }
        if (!message.on) {
          paintCell(cell, glyph(0x20, NO_CUSTOM_GLYPHS));
          continue;
        }
        const rows = glyph(message.rows[row as 0 | 1][column] ?? 0x20, message.cg);
        const isCursorCell = message.row === row && message.col === column;
        paintCell(cell, isCursorCell ? withCursor(rows, message) : rows);
      }
    }
  };

  const describe = (): void => {
    const message = current;
    if (!message?.init) {
      description.textContent = 'Nicht initialisiert: obere Zeile zeigt Balken.';
      return;
    }
    const lines = message.rows.map((codes) => codes.map((code) => (code >= 0x20 && code < 0x7f ? String.fromCharCode(code) : ' ')).join(''));
    description.textContent = `Zeile 1: ${lines[0] ?? ''}. Zeile 2: ${lines[1] ?? ''}.`;
  };

  paint();
  describe();

  return {
    element,
    show(message: LcdMessage | null): void {
      current = message;
      paint();
      describe();
    },
    tick(nowMs: number): void {
      const next = Math.floor(nowMs / BLINK_INTERVAL_MS) % 2 === 0;
      if (next !== blinkOn) {
        blinkOn = next;
        if (current?.init && current.on && current.blink) paint();
      }
    },
  };
}
