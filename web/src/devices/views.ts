// Animated views of the add-on parts (stepper, servos, DC motors).
import { STEPPER_HALF_STEPS_PER_TURN } from '../../../shared/board.ts';
import type { FrameMessage } from '../../../shared/protocol.ts';
import { formatNumber, h, s, setAttr, setText } from '../lib/dom.ts';
import { opacity, perceived } from '../lib/light.ts';
import {
  SERVO_DEGREES_PER_SECOND,
  approach,
  follow,
  halfStepsToDegrees,
  motorRpm,
  servo360Speed,
  servoTarget,
} from './models.ts';
import type { PwmSignal } from './models.ts';

const VIEW_BOX = '0 0 150 104';
const DEGREES_PER_MS_PER_RPM = 360 / 60_000;
const MOTOR_INERTIA_MS = 180;
const SERVO_PIN = 'C6';

export interface DeviceView {
  readonly body: HTMLElement;
  onFrame(frame: FrameMessage): void;
  tick(elapsedMs: number): void;
  reset(): void;
}

interface Readout {
  readonly row: HTMLElement;
  readonly value: HTMLElement;
}

function readout(name: string): Readout {
  const value = h('dd', { className: 'mono' }, '–');
  return { row: h('div', { className: 'device__fact' }, h('dt', { className: 'label' }, name), value), value };
}

function layout(drawing: SVGSVGElement, facts: readonly Readout[], note: HTMLElement): HTMLElement {
  return h('div', { className: 'device__body' }, drawing, h('dl', { className: 'device__facts' }, ...facts.map((fact) => fact.row)), note);
}

function pwmOf(frame: FrameMessage, pin: string): PwmSignal | undefined {
  const entry = frame.pwm[pin];
  return entry ? { hz: entry[0], duty: entry[1] } : undefined;
}

function drawing(label: string, ...children: SVGElement[]): SVGSVGElement {
  return s('svg', { className: 'device__drawing', viewBox: VIEW_BOX, role: 'img', 'aria-label': label }, ...children);
}

function rotate(element: SVGElement, degrees: number, cx: number, cy: number): void {
  setAttr(element, 'transform', `rotate(${degrees.toFixed(1)} ${cx} ${cy})`);
}

function signedDirection(value: number, positive: string, negative: string): string {
  if (value === 0) return 'steht';
  return value > 0 ? positive : negative;
}

// ---- stepper motor -------------------------------------------------------------------------------

export function buildStepperView(): DeviceView {
  const center = { x: 80, y: 58 };
  const rotor = s(
    'g',
    {},
    s('circle', { cx: center.x, cy: center.y, r: 26, className: 'dev-rotor' }),
    s('rect', { x: center.x - 2.5, y: center.y - 30, width: 5, height: 30, rx: 2, className: 'dev-pointer' }),
    s('circle', { cx: center.x, cy: center.y, r: 5, className: 'dev-shaft' }),
  );
  const coils = ['A', 'B', 'C', 'D'].map((name, index) => {
    const lamp = s('circle', { cx: 16, cy: 22 + index * 20, r: 5, className: 'dev-lamp-lit', opacity: 0 });
    const node = s(
      'g',
      {},
      s('circle', { cx: 16, cy: 22 + index * 20, r: 5, className: 'dev-lamp' }),
      lamp,
      s('text', { x: 27, y: 25 + index * 20, className: 'dev-text', 'font-size': 8 }, name),
    );
    return { node, lamp };
  });
  const svg = drawing(
    'Schrittmotor mit Zeiger',
    ...coils.map((coil) => coil.node),
    s('rect', { x: 44, y: 46, width: 72, height: 24, rx: 4, className: 'dev-bracket' }),
    s('circle', { cx: center.x, cy: center.y, r: 36, className: 'dev-can' }),
    s('circle', { cx: center.x, cy: center.y, r: 30, className: 'dev-face' }),
    rotor,
  );
  const angle = readout('Winkel');
  const steps = readout('Halbschritte');
  const turns = readout('Umdrehungen');
  const note = h('p', { className: 'device__note', hidden: true }, 'Motor verliert Schritte – Pause zwischen den Schritten zu kurz.');
  let shown = 0;
  let target = 0;

  return {
    body: layout(svg, [angle, steps, turns], note),
    onFrame(frame: FrameMessage): void {
      target = frame.st?.pos ?? 0;
      note.hidden = frame.st?.stall !== 1;
      coils.forEach((coil, index) => setAttr(coil.lamp, 'opacity', opacity(perceived((frame.C.b[index] ?? 0) / 255))));
    },
    tick(): void {
      if (shown === target) return;
      shown = target;
      const degrees = halfStepsToDegrees(shown, STEPPER_HALF_STEPS_PER_TURN);
      rotate(rotor, -degrees, center.x, center.y); // increasing sequence index = counter-clockwise
      setText(angle.value, `${formatNumber(((degrees % 360) + 360) % 360, 1)}°`);
      setText(steps.value, formatNumber(shown, 0));
      setText(turns.value, formatNumber(shown / STEPPER_HALF_STEPS_PER_TURN, 2));
    },
    reset(): void {
      target = 0;
      shown = -1;
      note.hidden = true;
    },
  };
}

// ---- servo 180° ----------------------------------------------------------------------------------

function servoBody(): SVGElement[] {
  return [
    s('rect', { x: 36, y: 52, width: 78, height: 40, rx: 4, className: 'dev-servo-body' }),
    s('rect', { x: 24, y: 58, width: 102, height: 7, rx: 2, className: 'dev-servo-ear' }),
    s('circle', { cx: 75, cy: 52, r: 13, className: 'dev-servo-hub' }),
  ];
}

export function buildServoView(): DeviceView {
  const pivot = { x: 75, y: 52 };
  const horn = s(
    'g',
    {},
    s('rect', { x: pivot.x - 4, y: pivot.y - 40, width: 8, height: 44, rx: 4, className: 'dev-horn' }),
    s('circle', { cx: pivot.x, cy: pivot.y - 34, r: 1.6, className: 'dev-shaft' }),
    s('circle', { cx: pivot.x, cy: pivot.y, r: 3.5, className: 'dev-shaft' }),
  );
  const scale = s('path', { d: 'M 31 52 A 44 44 0 0 1 119 52', className: 'dev-scale' });
  const svg = drawing(
    'Servo mit Hebel',
    scale,
    s('text', { x: 22, y: 50, className: 'dev-text', 'font-size': 7, 'text-anchor': 'end' }, '0°'),
    s('text', { x: 75, y: 7, className: 'dev-text', 'font-size': 7, 'text-anchor': 'middle' }, '90°'),
    s('text', { x: 128, y: 50, className: 'dev-text', 'font-size': 7 }, '180°'),
    ...servoBody(),
    horn,
  );
  const angle = readout('Winkel');
  const pulse = readout('Pulsweite');
  const frequency = readout('Frequenz');
  const note = h('p', { className: 'device__note' }, 'Kein gültiges Servo-Signal an PC6 (erwartet: PWM mit 50 Hz, Puls 0,6–2,6 ms).');
  let current = 90;
  let target = 90;

  const show = (): void => {
    rotate(horn, current - 90, pivot.x, pivot.y);
    setText(angle.value, `${formatNumber(current, 0)}°`);
  };
  show();

  return {
    body: layout(svg, [angle, pulse, frequency], note),
    onFrame(frame: FrameMessage): void {
      const signal = pwmOf(frame, SERVO_PIN);
      const state = servoTarget(signal);
      note.hidden = state.valid;
      setText(pulse.value, state.valid ? `${formatNumber(state.pulseMs, 2)} ms` : '–');
      setText(frequency.value, signal ? `${formatNumber(signal.hz, 0)} Hz` : '–');
      if (state.valid) target = state.angle;
    },
    tick(elapsedMs: number): void {
      if (current === target) return;
      current = approach(current, target, (SERVO_DEGREES_PER_SECOND * elapsedMs) / 1000);
      show();
    },
    reset(): void {
      note.hidden = false;
    },
  };
}

// ---- servo 360° ----------------------------------------------------------------------------------

function spokedWheel(cx: number, cy: number, r: number): SVGGElement {
  return s(
    'g',
    {},
    s('circle', { cx, cy, r, className: 'dev-wheel' }),
    s('path', { d: `M${cx} ${cy - r} V${cy + r} M${cx - r} ${cy} H${cx + r}`, className: 'dev-spoke' }),
    s('circle', { cx, cy: cy - r + 5, r: 3, className: 'dev-pointer' }),
    s('circle', { cx, cy, r: 3.5, className: 'dev-shaft' }),
  );
}

export function buildServo360View(): DeviceView {
  const pivot = { x: 75, y: 52 };
  const wheel = spokedWheel(pivot.x, pivot.y, 30);
  const svg = drawing('Servo mit Rad', ...servoBody(), wheel);
  const speed = readout('Drehzahl');
  const direction = readout('Richtung');
  const pulse = readout('Pulsweite');
  const note = h('p', { className: 'device__note' }, 'Kein gültiges Servo-Signal an PC6 (erwartet: PWM mit 50 Hz, Puls 0,5–2,5 ms; 1,5 ms = Stopp).');
  let rpm = 0;
  let targetRpm = 0;
  let angle = 0;

  return {
    body: layout(svg, [speed, direction, pulse], note),
    onFrame(frame: FrameMessage): void {
      const state = servo360Speed(pwmOf(frame, SERVO_PIN));
      note.hidden = state.valid;
      targetRpm = state.valid ? state.rpm : 0;
      setText(pulse.value, state.valid ? `${formatNumber(state.pulseMs, 2)} ms` : '–');
      setText(speed.value, `${formatNumber(Math.abs(targetRpm), 0)} U/min`);
      setText(direction.value, signedDirection(targetRpm, 'gegen den Uhrzeigersinn', 'im Uhrzeigersinn'));
    },
    tick(elapsedMs: number): void {
      rpm = follow(rpm, targetRpm, elapsedMs, MOTOR_INERTIA_MS);
      if (Math.abs(rpm) < 0.05) return;
      angle = (angle - rpm * DEGREES_PER_MS_PER_RPM * elapsedMs) % 360; // positive rpm = counter-clockwise
      rotate(wheel, angle, pivot.x, pivot.y);
    },
    reset(): void {
      targetRpm = 0;
      note.hidden = false;
    },
  };
}

// ---- DC motors on the DRV8835 --------------------------------------------------------------------

interface MotorChannel {
  readonly name: string;
  readonly pwmPort: 'B' | 'C';
  readonly pwmPin: number;
  readonly directionPin: number;
  readonly cx: number;
}

const MOTOR_CHANNELS: readonly MotorChannel[] = [
  { name: 'M1', pwmPort: 'C', pwmPin: 7, directionPin: 8, cx: 40 },
  { name: 'M2', pwmPort: 'B', pwmPin: 6, directionPin: 9, cx: 110 },
];

export function buildMotorView(): DeviceView {
  const cy = 50;
  const motors = MOTOR_CHANNELS.map((channel) => {
    const wheel = spokedWheel(channel.cx, cy, 24);
    const node = s(
      'g',
      {},
      s('rect', { x: channel.cx - 30, y: cy - 16, width: 60, height: 32, rx: 6, className: 'dev-can' }),
      wheel,
      s('text', { x: channel.cx, y: 96, className: 'dev-text', 'font-size': 9, 'text-anchor': 'middle' }, channel.name),
    );
    return { channel, wheel, node, rpm: 0, targetRpm: 0, angle: 0 };
  });
  const svg = drawing('Zwei Gleichstrommotoren', ...motors.map((motor) => motor.node));
  const facts = MOTOR_CHANNELS.map((channel) => readout(`${channel.name} Tastgrad`));
  const directions = MOTOR_CHANNELS.map((channel) => readout(`${channel.name} Richtung`));
  const note = h('p', { className: 'device__note', hidden: true });

  return {
    body: layout(svg, [facts[0], directions[0], facts[1], directions[1]].filter((fact): fact is Readout => fact !== undefined), note),
    onFrame(frame: FrameMessage): void {
      motors.forEach((motor, index) => {
        const duty = (frame[motor.channel.pwmPort].b[motor.channel.pwmPin] ?? 0) / 255;
        const directionHigh = (frame.A.b[motor.channel.directionPin] ?? 0) > 127;
        motor.targetRpm = motorRpm(duty, directionHigh);
        const fact = facts[index];
        const direction = directions[index];
        if (fact) setText(fact.value, `${formatNumber(duty * 100, 0)} %`);
        if (direction) setText(direction.value, signedDirection(motor.targetRpm, 'Rechtslauf', 'Linkslauf'));
      });
    },
    tick(elapsedMs: number): void {
      for (const motor of motors) {
        motor.rpm = follow(motor.rpm, motor.targetRpm, elapsedMs, MOTOR_INERTIA_MS);
        if (Math.abs(motor.rpm) < 0.05) continue;
        motor.angle = (motor.angle + motor.rpm * DEGREES_PER_MS_PER_RPM * elapsedMs) % 360;
        rotate(motor.wheel, motor.angle, motor.channel.cx, cy);
      }
    },
    reset(): void {
      for (const motor of motors) {
        motor.targetRpm = 0;
      }
    },
  };
}
