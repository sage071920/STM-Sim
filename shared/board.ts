// Wiring of the Base-Shield V1.1 on the NUCLEO-L152RE – the single source of truth for
// which part sits on which pin. Used by the server (state of the outside world) and by the
// UI (labels, rendering).

export type PortLetter = 'A' | 'B' | 'C';

/** Pin in the notation of the simulator core, e.g. "C13" for PC13. */
export type PinToken = `${PortLetter}${number}`;

export type LedColor = 'red' | 'green' | 'yellow';

export interface LedSpec {
  readonly label: string;
  readonly pin: PinToken;
  readonly color: LedColor;
}

/** LC0..LC7 on PC0..PC7, colours as on the photo. */
export const LEDS: readonly LedSpec[] = [
  { label: 'LC0', pin: 'C0', color: 'red' },
  { label: 'LC1', pin: 'C1', color: 'green' },
  { label: 'LC2', pin: 'C2', color: 'yellow' },
  { label: 'LC3', pin: 'C3', color: 'red' },
  { label: 'LC4', pin: 'C4', color: 'green' },
  { label: 'LC5', pin: 'C5', color: 'yellow' },
  { label: 'LC6', pin: 'C6', color: 'red' },
  { label: 'LC7', pin: 'C7', color: 'green' },
];

/** Segment order of the frame's `seg` arrays: a, b, c, d, e, f, g, dp = PC0..PC7. */
export const SEGMENT_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'] as const;

/** Index into the frame's `seg` array. */
export const DIGIT_RIGHT = 0; // PC11, ones
export const DIGIT_LEFT = 1; // PC12, tens

export interface DipSpec {
  /** Number printed on the switch (1..8). */
  readonly number: number;
  readonly pin: PinToken;
}

/** DIP switch S1: switch 1 = PB7 ... switch 8 = PB0, "On = High". */
export const DIP_SWITCHES: readonly DipSpec[] = [
  { number: 1, pin: 'B7' },
  { number: 2, pin: 'B6' },
  { number: 3, pin: 'B5' },
  { number: 4, pin: 'B4' },
  { number: 5, pin: 'B3' },
  { number: 6, pin: 'B2' },
  { number: 7, pin: 'B1' },
  { number: 8, pin: 'B0' },
];

export type ButtonId = 'PB0' | 'PB3' | 'PB4' | 'PA1' | 'PA6' | 'PA10' | 'USER';

export interface ButtonSpec {
  readonly id: ButtonId;
  readonly pin: PinToken;
  /** Level the button puts on the pin while pressed. */
  readonly pressedLevel: 0 | 1;
  /** Level while released; null = nothing connected (needs a pull resistor in the MCU). */
  readonly releasedLevel: 0 | 1 | null;
  readonly group: 'dip' | 'bottom' | 'nucleo';
}

/**
 * Assumption (course script: "always use INPUT_PULLDOWN"): the shield has no external
 * pull-down resistors. If the real board turns out to have them, set `releasedLevel: 0`
 * here and EXTERNAL_PULL_DOWN below.
 */
export const BUTTONS: readonly ButtonSpec[] = [
  { id: 'PB0', pin: 'B0', pressedLevel: 1, releasedLevel: null, group: 'dip' },
  { id: 'PB3', pin: 'B3', pressedLevel: 1, releasedLevel: null, group: 'dip' },
  { id: 'PB4', pin: 'B4', pressedLevel: 1, releasedLevel: null, group: 'dip' },
  { id: 'PA1', pin: 'A1', pressedLevel: 1, releasedLevel: null, group: 'bottom' },
  { id: 'PA6', pin: 'A6', pressedLevel: 1, releasedLevel: null, group: 'bottom' },
  { id: 'PA10', pin: 'A10', pressedLevel: 1, releasedLevel: null, group: 'bottom' },
  // Blue user button B1 on the Nucleo: external pull-up, pressed = GND.
  { id: 'USER', pin: 'C13', pressedLevel: 0, releasedLevel: 1, group: 'nucleo' },
];

/** DIP switch in the OFF position: null = open, 0 = pulled to GND by the shield. */
export const DIP_OFF_LEVEL: 0 | null = null;

export type PotId = 'R50' | 'TEMP';

export interface PotSpec {
  readonly id: PotId;
  readonly pin: PinToken;
  readonly label: string;
  readonly defaultMilliVolt: number;
}

export const SUPPLY_MILLIVOLT = 3300;

export const POTS: readonly PotSpec[] = [
  { id: 'R50', pin: 'A0', label: 'Poti R50', defaultMilliVolt: 1650 },
  { id: 'TEMP', pin: 'A4', label: 'Temperatursensor', defaultMilliVolt: 250 },
];

/** Frequency generator: poti R49, jumper to PA1 or PA7. */
export const GENERATOR = {
  minHz: 200,
  maxHz: 1000,
  defaultHz: 500,
  pins: ['A1', 'A7'] as readonly PinToken[],
} as const;

export const NUCLEO = {
  ledPin: 'A5' as PinToken, // LD2, green
  userButtonPin: 'C13' as PinToken,
} as const;

export type ModuleId = 'stepper' | 'servo' | 'servo360' | 'dcmotor';

export interface ModuleSpec {
  readonly id: ModuleId;
  readonly title: string;
  readonly pins: string;
}

export const MODULES: readonly ModuleSpec[] = [
  { id: 'stepper', title: 'Schrittmotor 28BYJ-48', pins: 'IN1–IN4 an PC0–PC3' },
  { id: 'servo', title: 'Servo SG90 (180°)', pins: 'Signal an PC6' },
  { id: 'servo360', title: 'Servo 360°', pins: 'Signal an PC6' },
  { id: 'dcmotor', title: 'DC-Motor (DRV8835)', pins: 'M1: PA8 Richtung, PC7 PWM · M2: PA9, PB6' },
];

export const STEPPER_HALF_STEPS_PER_TURN = 4096;

/** Pins with a switch or button on them: left open they need a pull resistor in the MCU. */
export function inputPins(): ReadonlySet<PinToken> {
  return new Set<PinToken>([...DIP_SWITCHES.map((dip) => dip.pin), ...BUTTONS.map((button) => button.pin)]);
}

/** What is wired to a pin, for the pin monitor. */
export function pinRoles(): ReadonlyMap<PinToken, string> {
  const roles = new Map<PinToken, string>();
  const add = (pin: PinToken, text: string): void => {
    const existing = roles.get(pin);
    roles.set(pin, existing ? `${existing} · ${text}` : text);
  };
  LEDS.forEach((led, index) => add(led.pin, `${led.label} / Seg. ${SEGMENT_NAMES[index]}`));
  add('C11', '7-Seg rechts (Einer)');
  add('C12', '7-Seg links (Zehner)');
  DIP_SWITCHES.forEach((dip) => add(dip.pin, `DIP ${dip.number}`));
  BUTTONS.forEach((button) => add(button.pin, button.id === 'USER' ? 'User-Button' : 'Taster'));
  add('A0', 'Poti R50');
  add('A4', 'Temp.-Sensor');
  add('A5', 'LD2');
  add('A2', 'Serial TX');
  add('A3', 'Serial RX');
  add('A11', 'LCD SCL');
  add('A12', 'LCD SDA');
  add('A7', 'Freq.-Gen. (Jumper)');
  add('A8', 'Motor 1 Richtung');
  add('A9', 'Motor 2 Richtung');
  return roles;
}
