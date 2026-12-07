// The rendered board: Base-Shield with the Nucleo plugged in and the LCD, showing live what
// the sketch outputs and passing on everything the user operates.
import { DIGIT_LEFT, DIGIT_RIGHT } from '../../../shared/board.ts';
import type { ClientMessage, FrameMessage, LcdMessage, WorldState } from '../../../shared/protocol.ts';
import { s } from '../lib/dom.ts';
import { Glow } from '../lib/light.ts';
import { BOARD_HEIGHT, BOARD_WIDTH } from './art.ts';
import { buildDipSwitch } from './dipSwitch.ts';
import { buildLcd } from './lcdDisplay.ts';
import { buildLeds } from './leds.ts';
import { buildNucleo } from './nucleo.ts';
import { buildPotentiometers } from './potentiometers.ts';
import { buildPushButtons } from './pushButtons.ts';
import { buildSevenSegment } from './sevenSegment.ts';
import { buildShield } from './shield.ts';

const LED_CHANNELS = 8;
const SEGMENT_OFFSET = LED_CHANNELS;
const SEGMENTS_PER_DIGIT = 8;
const LD2_CHANNEL = SEGMENT_OFFSET + 2 * SEGMENTS_PER_DIGIT;
const CHANNEL_COUNT = LD2_CHANNEL + 1;
const LD2_PIN = 5;
const DAC_MODE = 'x';

function haloGradient(id: string, color: string): SVGElement {
  return s(
    'radialGradient',
    { id },
    s('stop', { offset: '0%', 'stop-color': color, 'stop-opacity': 0.95 }),
    s('stop', { offset: '35%', 'stop-color': color, 'stop-opacity': 0.4 }),
    s('stop', { offset: '100%', 'stop-color': color, 'stop-opacity': 0 }),
  );
}

function definitions(): SVGDefsElement {
  return s(
    'defs',
    {},
    haloGradient('halo-red', '#ff4b33'),
    haloGradient('halo-green', '#4dff86'),
    haloGradient('halo-yellow', '#ffd633'),
  );
}

export interface BoardView {
  readonly element: SVGSVGElement;
  onFrame(frame: FrameMessage): void;
  showLcd(message: LcdMessage | null): void;
  setWorld(world: WorldState): void;
  /** Clears everything that glows, e.g. when the sketch restarts. */
  reset(): void;
  /** Called once per animation frame. */
  tick(elapsedMs: number, nowMs: number): void;
}

export function buildBoard(send: (message: ClientMessage) => void): BoardView {
  const glow = new Glow(CHANNEL_COUNT);
  let ledViaDac = false;

  const leds = buildLeds();
  const segments = buildSevenSegment();
  const lcd = buildLcd();
  const dip = buildDipSwitch((index, on) => send({ type: 'dip', index, on }));
  const buttons = buildPushButtons((id, pressed) => send({ type: 'button', id, pressed }));
  const pots = buildPotentiometers({
    onVoltage: (milliVolt) => send({ type: 'pot', id: 'R50', milliVolt }),
    onGenerator: (target, hz) => send({ type: 'generator', target, hz }),
  });
  const nucleo = buildNucleo({
    onUserButton: (pressed) => send({ type: 'button', id: 'USER', pressed }),
    onReset: () => send({ type: 'reset' }),
  });

  const halos = s('g', { className: 'halos', 'aria-hidden': 'true' }, leds.halos, nucleo.halo);
  const element = s(
    'svg',
    {
      className: 'board-svg',
      viewBox: `0 0 ${BOARD_WIDTH} ${BOARD_HEIGHT}`,
      role: 'group',
      'aria-label': 'Base-Shield V1.1 mit NUCLEO-L152RE',
    },
    definitions(),
    buildShield(),
    segments.element,
    leds.element,
    dip.element,
    buttons.element,
    pots.element,
    nucleo.element,
    lcd.element,
    halos,
  );

  const render = (elapsedMs: number): void => {
    const values = glow.step(elapsedMs);
    leds.render(values, 0);
    segments.render(values, SEGMENT_OFFSET);
    nucleo.renderLed(values[LD2_CHANNEL] ?? 0, ledViaDac);
  };

  return {
    element,
    onFrame(frame: FrameMessage): void {
      for (let i = 0; i < LED_CHANNELS; i++) {
        glow.setTarget(i, (frame.C.b[i] ?? 0) / 255);
      }
      for (let i = 0; i < SEGMENTS_PER_DIGIT; i++) {
        glow.setTarget(SEGMENT_OFFSET + i, (frame.seg[DIGIT_RIGHT][i] ?? 0) / 255);
        glow.setTarget(SEGMENT_OFFSET + SEGMENTS_PER_DIGIT + i, (frame.seg[DIGIT_LEFT][i] ?? 0) / 255);
      }
      glow.setTarget(LD2_CHANNEL, (frame.A.b[LD2_PIN] ?? 0) / 255);
      ledViaDac = frame.A.m[LD2_PIN] === DAC_MODE;
    },
    showLcd: (message) => lcd.show(message),
    setWorld(world: WorldState): void {
      dip.setPositions(world.dip);
      buttons.setPressed(world.buttons);
      nucleo.setUserPressed(world.buttons.USER);
      pots.setWorld(world);
    },
    reset(): void {
      glow.reset();
      lcd.show(null);
      render(0);
    },
    tick(elapsedMs: number, nowMs: number): void {
      render(elapsedMs);
      lcd.tick(nowMs);
    },
  };
}
