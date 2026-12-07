import { describe, expect, test } from 'vitest';
import { approach, follow, halfStepsToDegrees, motorRpm, servo360Speed, servoPulseMs, servoTarget } from './models.ts';

describe('servo SG90 (180°)', () => {
  test('pulse width follows duty cycle and frequency', () => {
    expect(servoPulseMs({ hz: 50, duty: 0.075 })).toBeCloseTo(1.5, 5);
  });

  test('the course values 3 % / 8 % / 13 % at 50 Hz reach 0°, 90° and 180°', () => {
    expect(servoTarget({ hz: 50, duty: 0.03 }).angle).toBeCloseTo(0, 5);
    expect(servoTarget({ hz: 50, duty: 0.08 }).angle).toBeCloseTo(90, 5);
    expect(servoTarget({ hz: 50, duty: 0.13 }).angle).toBeCloseTo(180, 5);
  });

  test('datasheet values 1 ms and 2 ms do not reach the end positions', () => {
    expect(servoTarget({ hz: 50, duty: 0.05 }).angle).toBeCloseTo(36, 5);
    expect(servoTarget({ hz: 50, duty: 0.1 }).angle).toBeCloseTo(126, 5);
  });

  test('a signal with the default 1 kHz PWM frequency is not a valid servo signal', () => {
    expect(servoTarget({ hz: 1000, duty: 0.5 }).valid).toBe(false);
  });

  test('no signal at all is invalid', () => {
    expect(servoTarget(undefined).valid).toBe(false);
  });

  test('pulses beyond the mechanical range are clamped', () => {
    expect(servoTarget({ hz: 50, duty: 0.145 }).angle).toBe(180);
  });
});

describe('servo 360°', () => {
  test('1.5 ms stops the servo', () => {
    expect(servo360Speed({ hz: 50, duty: 0.075 }).rpm).toBe(0);
  });

  test('shorter pulses turn clockwise, longer ones counter-clockwise', () => {
    expect(servo360Speed({ hz: 50, duty: 0.025 }).rpm).toBeLessThan(0);
    expect(servo360Speed({ hz: 50, duty: 0.125 }).rpm).toBeGreaterThan(0);
  });

  test('speed grows with the distance from the stop pulse', () => {
    const slow = Math.abs(servo360Speed({ hz: 50, duty: 0.07 }).rpm);
    const fast = Math.abs(servo360Speed({ hz: 50, duty: 0.03 }).rpm);

    expect(fast).toBeGreaterThan(slow);
  });
});

describe('DC motor on the H-bridge', () => {
  test('stands still without PWM', () => {
    expect(motorRpm(0, true)).toBe(0);
  });

  test('does not start below the minimum duty cycle', () => {
    expect(motorRpm(0.05, true)).toBe(0);
  });

  test('direction pin reverses the rotation', () => {
    expect(motorRpm(0.5, true)).toBeGreaterThan(0);
    expect(motorRpm(0.5, false)).toBe(-motorRpm(0.5, true));
  });

  test('speed is proportional to the duty cycle', () => {
    expect(motorRpm(1, true)).toBeCloseTo(2 * motorRpm(0.5, true), 5);
  });
});

describe('motion helpers', () => {
  test('approach limits the step', () => {
    expect(approach(0, 100, 30)).toBe(30);
    expect(approach(90, 100, 30)).toBe(100);
    expect(approach(0, -100, 30)).toBe(-30);
  });

  test('follow converges to the target', () => {
    expect(follow(0, 100, 10_000, 200)).toBeCloseTo(100, 3);
    expect(follow(0, 100, 200, 200)).toBeCloseTo(63.2, 0);
  });

  test('4096 half steps are one revolution', () => {
    expect(halfStepsToDegrees(4096, 4096)).toBe(360);
    expect(halfStepsToDegrees(512, 4096)).toBe(45);
  });
});
