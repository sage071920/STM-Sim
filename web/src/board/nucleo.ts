// NUCLEO-L152RE plugged onto the shield: artwork plus its live parts – LD2 (PA5), the blue
// user button (PC13, low-active) and the black reset button.
import { s, setAttr } from '../lib/dom.ts';
import { opacity, perceived } from '../lib/light.ts';
import { circle, group, header, label, rect } from './art.ts';
import { bindActivate, bindMomentary } from './controls.ts';
import type { Momentary } from './controls.ts';
import { buildTactSwitch } from './pushButtons.ts';

const BOARD = { x: 537, y: 72, width: 463, height: 383 } as const;
const SLOT_X = 851; // gap between MCU part and ST-Link part
const LD2 = { x: 757, y: 312 } as const;
const USER_BUTTON = { x: 872, y: 204 } as const;
const RESET_BUTTON = { x: 860, y: 302 } as const;
const DAC_LED_THRESHOLD = 0.55; // an LED needs about 1.8 V of the 3.3 V DAC range to light up

function smd(x: number, y: number, width: number, height: number, className = 'smd'): SVGRectElement {
  return rect(x - width / 2, y - height / 2, width, height, className, 0.6);
}

function chip(x: number, y: number, size: number, pinsPerSide: number): SVGGElement {
  const pins: SVGElement[] = [];
  const pitch = (size - 8) / pinsPerSide;
  for (let i = 0; i < pinsPerSide; i++) {
    const offset = -size / 2 + 4 + pitch * (i + 0.5);
    pins.push(
      rect(x + offset - 0.8, y - size / 2 - 4, 1.6, 4.5, 'chip-pin'),
      rect(x + offset - 0.8, y + size / 2 - 0.5, 1.6, 4.5, 'chip-pin'),
      rect(x - size / 2 - 4, y + offset - 0.8, 4.5, 1.6, 'chip-pin'),
      rect(x + size / 2 - 0.5, y + offset - 0.8, 4.5, 1.6, 'chip-pin'),
    );
  }
  return group('chip', ...pins, rect(x - size / 2, y - size / 2, size, size, 'chip-body', 1.5), circle(x - size / 2 + 5, y + size / 2 - 5, 1.8, 'chip-dot'));
}

function connectors(): SVGElement[] {
  const top = ['A5', 'A4', 'A3', 'A2', 'A1', 'A0'];
  const power = ['VIN', 'GND', 'GND', '5V', '3V3', 'NRST', 'IOREF'];
  const bottom = ['RX/D0', 'TX/D1', 'D2', 'PWM/D3', 'D4', 'PWM/D5', 'PWM/D6', 'D7', 'D8', 'PWM/D9', 'PWM/CS/D10',
    'PWM/MOSI/D11', 'MISO/D12', 'SCK/D13', 'GND', 'AVDD', 'SDA/D14', 'SCL/D15'];
  const parts: SVGElement[] = [
    header(560, 80, 19, 2, 14.4, false), // morpho CN7
    header(561, 112, 6, 1, 15.6, true), // analog
    header(668, 112, 8, 1, 15.6, true), // power
    header(567, 388, 8, 1, 15.6, true), // digital D0..D7
    header(706, 388, 10, 1, 15.6, true), // digital D8..D15
    header(560, 418, 19, 2, 14.4, false), // morpho CN10
    label(604, 152, 'AIN', 'nucleo-silk', { anchor: 'middle', size: 7 }),
    label(722, 166, 'POWER', 'nucleo-silk', { anchor: 'middle', size: 7 }),
  ];
  top.forEach((name, i) => parts.push(label(571 + i * 15.6, 132, name, 'nucleo-silk', { rotate: 90, size: 6.5 })));
  power.forEach((name, i) => parts.push(label(678 + i * 15.6, 132, name, 'nucleo-silk', { rotate: 90, size: 6.5 })));
  bottom.forEach((name, i) => {
    const x = (i < 8 ? 577 + i * 15.6 : 716 + (i - 8) * 15.6) - 2;
    parts.push(label(x, 384, name, 'nucleo-silk', { rotate: -90, size: 5.6 }));
  });
  return parts;
}

function mcuPart(): SVGElement[] {
  return [
    chip(672, 252, 62, 12),
    rect(721, 240, 30, 74, 'nucleo-sticker', 1),
    label(741, 277, 'NUCLEO', 'nucleo-sticker-text', { anchor: 'middle', rotate: 90, size: 9 }),
    label(729, 277, '-L152RE', 'nucleo-sticker-text', { anchor: 'middle', rotate: 90, size: 9 }),
    label(553, 290, 'www.st.com/stm32nucleo', 'nucleo-silk', { rotate: -90, size: 7 }),
    s('path', { d: 'M570 330 h34 l-7 10 h-20 l10 9 l-8 12 h-34 l7 -10 h20 l-10 -9 z', className: 'st-logo' }),
    smd(596, 180, 9, 22, 'crystal'),
    smd(770, 190, 14, 12, 'tantalum-smd'),
    smd(800, 190, 14, 16, 'smd smd--dark'),
    smd(783, 296, 22, 10, 'jumper'), // IDD
    label(770, 310, 'IDD', 'nucleo-silk', { size: 6 }),
    smd(812, 330, 26, 14, 'jumper'), // E5V / U5V
    label(797, 322, 'E5V', 'nucleo-silk', { size: 6 }),
    ...[0, 1, 2, 3, 4, 5].map((i) => smd(628 + i * 11, 336 + (i % 2) * 9, 5, 8)),
    ...[0, 1, 2, 3].map((i) => smd(700 + i * 9, 205, 4, 7)),
  ];
}

function stLinkPart(): SVGElement[] {
  return [
    rect(SLOT_X - 2, 150, 4, 60, 'nucleo-slot', 2),
    rect(SLOT_X - 2, 232, 4, 150, 'nucleo-slot', 2),
    circle(826, 148, 7, 'hole'),
    header(872, 106, 6, 1, 13, false),
    label(868, 100, 'CN4', 'nucleo-silk', { size: 6 }),
    smd(905, 200, 34, 13, 'crystal'),
    chip(906, 250, 40, 8),
    rect(960, 300, 40, 48, 'usb', 3),
    rect(966, 308, 30, 32, 'usb-inner', 1.5),
    label(972, 296, 'USB', 'nucleo-silk', { anchor: 'middle', size: 6 }),
    smd(948, 196, 26, 10, 'jumper'),
    label(930, 186, 'ST-LINK', 'nucleo-silk', { size: 7 }),
    label(928, 222, 'NUCLEO', 'nucleo-silk', { size: 6 }),
    smd(978, 402, 7, 5, 'smd-led smd-led--com'),
    label(978, 394, 'LD1', 'nucleo-silk', { anchor: 'middle', size: 5.5 }),
    smd(968, 282, 7, 5, 'smd-led smd-led--power'),
    label(968, 276, 'PWR', 'nucleo-silk', { anchor: 'middle', size: 5.5 }),
    ...[0, 1, 2, 3, 4].map((i) => smd(920 + i * 9, 150 + (i % 2) * 6, 5, 8)),
    ...[0, 1, 2].map((i) => smd(940 + i * 9, 362, 5, 8)),
    s('path', { d: 'M905 80 l14 5 v10 l-14 5 l-14 -5 v-10 z', className: 'st-logo st-logo--small' }),
  ];
}

export interface NucleoHandlers {
  onUserButton(pressed: boolean): void;
  onReset(): void;
}

export interface NucleoView {
  readonly element: SVGGElement;
  readonly halo: SVGElement;
  /** Smoothed duty cycle of PA5 (0..1) and whether the pin is driven by the DAC. */
  renderLed(duty: number, viaDac: boolean): void;
  setUserPressed(pressed: boolean): void;
}

export function buildNucleo(handlers: NucleoHandlers): NucleoView {
  const ledLit = smd(LD2.x, LD2.y, 9, 6, 'smd-led-lit');
  ledLit.setAttribute('opacity', '0');
  const halo = s('circle', { cx: LD2.x, cy: LD2.y, r: 20, fill: 'url(#halo-green)', className: 'led-halo', opacity: 0 });

  const userButton = buildTactSwitch(USER_BUTTON.x, USER_BUTTON.y, 'Blauer User-Button B1 an PC13, low-aktiv', 'tact-cap tact-cap--user');
  const user: Momentary = bindMomentary(userButton, handlers.onUserButton);
  const resetButton = buildTactSwitch(RESET_BUTTON.x, RESET_BUTTON.y, 'Reset-Taster: Programm neu starten', 'tact-cap');
  resetButton.removeAttribute('aria-pressed');
  bindActivate(resetButton, handlers.onReset);

  const element = group(
    'nucleo',
    rect(BOARD.x + 3, BOARD.y + 5, BOARD.width, BOARD.height, 'nucleo-shadow', 5),
    rect(BOARD.x, BOARD.y, BOARD.width, BOARD.height, 'nucleo-pcb', 5),
    ...connectors(),
    ...mcuPart(),
    ...stLinkPart(),
    smd(LD2.x, LD2.y, 9, 6, 'smd-led smd-led--ld2'),
    ledLit,
    label(LD2.x, LD2.y - 7, 'LD2', 'nucleo-silk nucleo-silk--strong', { anchor: 'middle', size: 7 }),
    userButton,
    label(USER_BUTTON.x, USER_BUTTON.y - 20, 'USER', 'nucleo-silk nucleo-silk--strong', { anchor: 'middle', size: 7 }),
    resetButton,
    label(RESET_BUTTON.x, RESET_BUTTON.y + 26, 'RESET', 'nucleo-silk nucleo-silk--strong', { anchor: 'middle', size: 7 }),
  );

  return {
    element,
    halo,
    renderLed(duty: number, viaDac: boolean): void {
      const drive = viaDac ? Math.max(0, (duty - DAC_LED_THRESHOLD) / (1 - DAC_LED_THRESHOLD)) : duty;
      const level = perceived(drive);
      setAttr(ledLit, 'opacity', opacity(level));
      setAttr(halo, 'opacity', opacity(level * 0.85));
    },
    setUserPressed(pressed: boolean): void {
      user.setPressed(pressed);
    },
  };
}
