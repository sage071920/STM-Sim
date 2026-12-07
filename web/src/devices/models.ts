// Behaviour of the add-on parts as pure functions of the signals on their pins.

/** PWM signal on a pin: frequency in Hz and duty cycle 0..1. */
export interface PwmSignal {
  readonly hz: number;
  readonly duty: number;
}

const SERVO_MIN_HZ = 30;
const SERVO_MAX_HZ = 400;
const SERVO_MIN_VALID_PULSE_MS = 0.3;
const SERVO_MAX_VALID_PULSE_MS = 3.0;

/**
 * SG90 as measured in the course (not as in the datasheet): about 0.6 ms pulse for 0° and
 * 2.6 ms for 180°. With the datasheet values (1..2 ms) the servo does not reach its ends.
 */
const SERVO_PULSE_AT_0_MS = 0.6;
const SERVO_PULSE_AT_180_MS = 2.6;
export const SERVO_DEGREES_PER_SECOND = 600;

/** Continuous-rotation servo: 1.5 ms stops, 0.5 ms / 2.5 ms are full speed. */
const SERVO360_STOP_MS = 1.5;
const SERVO360_SPAN_MS = 1.0;
const SERVO360_DEADBAND_MS = 0.03;
const SERVO360_MAX_RPM = 100;

const MOTOR_MAX_RPM = 180;
const MOTOR_START_DUTY = 0.08;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Pulse width in milliseconds, or null when the signal is not usable for a servo. */
export function servoPulseMs(signal: PwmSignal | undefined): number | null {
  if (!signal || signal.hz < SERVO_MIN_HZ || signal.hz > SERVO_MAX_HZ) {
    return null;
  }
  const pulse = (signal.duty * 1000) / signal.hz;
  return pulse >= SERVO_MIN_VALID_PULSE_MS && pulse <= SERVO_MAX_VALID_PULSE_MS ? pulse : null;
}

export interface ServoTarget {
  readonly valid: boolean;
  readonly pulseMs: number;
  /** Commanded angle 0..180 degrees. */
  readonly angle: number;
}

export function servoTarget(signal: PwmSignal | undefined): ServoTarget {
  const pulse = servoPulseMs(signal);
  if (pulse === null) {
    return { valid: false, pulseMs: 0, angle: 0 };
  }
  const share = (pulse - SERVO_PULSE_AT_0_MS) / (SERVO_PULSE_AT_180_MS - SERVO_PULSE_AT_0_MS);
  return { valid: true, pulseMs: pulse, angle: clamp(share, 0, 1) * 180 };
}

export interface RotationSpeed {
  readonly valid: boolean;
  readonly pulseMs: number;
  /** Revolutions per minute; positive = counter-clockwise, negative = clockwise. */
  readonly rpm: number;
}

export function servo360Speed(signal: PwmSignal | undefined): RotationSpeed {
  const pulse = servoPulseMs(signal);
  if (pulse === null) {
    return { valid: false, pulseMs: 0, rpm: 0 };
  }
  const offset = pulse - SERVO360_STOP_MS;
  if (Math.abs(offset) <= SERVO360_DEADBAND_MS) {
    return { valid: true, pulseMs: pulse, rpm: 0 };
  }
  return { valid: true, pulseMs: pulse, rpm: clamp(offset / SERVO360_SPAN_MS, -1, 1) * SERVO360_MAX_RPM };
}

/**
 * DC motor on the DRV8835 (PHASE/ENABLE mode): the duty cycle on the PWM pin sets the
 * speed, the direction pin the sense of rotation. Positive = clockwise.
 */
export function motorRpm(duty: number, directionHigh: boolean): number {
  if (duty < MOTOR_START_DUTY) {
    return 0; // too little voltage to overcome friction
  }
  return clamp(duty, 0, 1) * MOTOR_MAX_RPM * (directionHigh ? 1 : -1);
}

/** Moves `current` towards `target` by at most `maxStep`. */
export function approach(current: number, target: number, maxStep: number): number {
  return current + clamp(target - current, -maxStep, maxStep);
}

/** First-order lag: how a rotor with inertia follows a change of speed. */
export function follow(current: number, target: number, elapsedMs: number, timeConstantMs: number): number {
  return current + (target - current) * (1 - Math.exp(-elapsedMs / timeConstantMs));
}

export function halfStepsToDegrees(halfSteps: number, halfStepsPerTurn: number): number {
  return (halfSteps / halfStepsPerTurn) * 360;
}
