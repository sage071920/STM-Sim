import { describe, expect, test } from 'vitest';
import { brightness, lastFrame, port, simulate, warningCodes } from '../harness.ts';

async function readings(setupBody: string, init: readonly string[]): Promise<number[]> {
  const run = await simulate(`void setup() { Serial.begin(9600); ${setupBody} }\nvoid loop() {}`, {
    runMs: 100,
    init,
  });
  return run.serial.trim().split(/\s+/).map(Number);
}

describe('analogRead', () => {
  test('default resolution is 10 bit', async () => {
    const [low, mid, high] = await readings(
      `Serial.println(analogRead(PA0)); Serial.println(analogRead(A1)); Serial.println(analogRead(PA4));`,
      ['adc A0 0', 'adc A1 1650', 'adc A4 3300'],
    );

    expect(low).toBe(0);
    expect(mid).toBeGreaterThanOrEqual(511);
    expect(mid).toBeLessThanOrEqual(512);
    expect(high).toBe(1023);
  });

  test('12 bit: 1.5 V reads 1861 as in the rule-of-three example', async () => {
    const [value, full] = await readings(
      `analogReadResolution(12); Serial.println(analogRead(PA0)); Serial.println(analogRead(PA1));`,
      ['adc A0 1500', 'adc A1 3300'],
    );

    expect(value).toBe(1861);
    expect(full).toBe(4095);
  });

  test('8 bit resolution', async () => {
    const [value] = await readings(`analogReadResolution(8); Serial.println(analogRead(PA0));`, ['adc A0 3300']);

    expect(value).toBe(255);
  });

  test('a pin without analog input returns 0 with a hint', async () => {
    const run = await simulate(
      `void setup() { Serial.begin(9600); Serial.println(analogRead(PC6)); } void loop() {}`,
      { runMs: 50 },
    );

    expect(run.serial.trim()).toBe('0');
    expect(warningCodes(run)).toContain('adc-pin');
  });
});

describe('analogWrite / PWM', () => {
  test('8 bit duty on a PWM pin dims the LED', async () => {
    const run = await simulate(`void setup() { analogWrite(PC6, 64); } void loop() {}`, { runMs: 100 });
    const frame = lastFrame(run);

    expect(brightness(frame, 'C', 6)).toBeCloseTo(64 / 255, 1);
    expect(port(frame, 'C').m[6]).toBe('p');
    expect(frame.pwm['C6']?.[0]).toBeCloseTo(1000, 0);
    expect(frame.pwm['C6']?.[1]).toBeCloseTo(64 / 255, 2);
  });

  test('16 bit resolution at 50 Hz gives the servo pulse width', async () => {
    const run = await simulate(
      `void setup() { analogWriteFrequency(50); analogWriteResolution(16); analogWrite(PC6, 4915); }
       void loop() {}`,
      { runMs: 100 },
    );
    const [hz, duty] = lastFrame(run).pwm['C6'] ?? [0, 0];

    expect(hz).toBeCloseTo(50, 3);
    expect((duty * 1000) / hz).toBeCloseTo(1.5, 2); // pulse width in ms
  });

  test('a pin without timer is only switched fully on or off', async () => {
    const run = await simulate(
      `void setup() { analogWrite(PC0, 100); analogWrite(PC1, 200); } void loop() {}`,
      { runMs: 100 },
    );
    const frame = lastFrame(run);

    expect(brightness(frame, 'C', 0)).toBe(0);
    expect(brightness(frame, 'C', 1)).toBe(1);
    expect(warningCodes(run)).toContain('no-pwm');
  });

  test('PC6 and PC7 share timer 3: the last analogWrite sets the frequency of both', async () => {
    const run = await simulate(
      `void setup() {
         analogWriteFrequency(50); analogWriteResolution(16); analogWrite(PC6, 4915);
         analogWriteFrequency(1000); analogWriteResolution(8); analogWrite(PC7, 128);
       }
       void loop() {}`,
      { runMs: 100 },
    );
    const frame = lastFrame(run);

    expect(frame.pwm['C6']?.[0]).toBeCloseTo(1000, 0);
    expect(frame.pwm['C7']?.[0]).toBeCloseTo(1000, 0);
    expect(frame.pwm['C7']?.[1]).toBeCloseTo(128 / 255, 2);
  });

  test('digitalWrite has no effect on a PWM pin until pinMode() is called again', async () => {
    const run = await simulate(
      `void setup() {
         analogWrite(PC6, 255);
         digitalWrite(PC6, LOW);
         delay(50);
         pinMode(PC6, OUTPUT);
         digitalWrite(PC6, LOW);
       }
       void loop() {}`,
      { runMs: 100, trace: ['C6'] },
    );

    expect(run.traces.map((trace) => trace.v)).toEqual([1, 0]);
    expect(run.traces[1]?.us).toBeGreaterThan(50_000);
  });

  test('analogWrite on PA5 uses the DAC', async () => {
    const run = await simulate(`void setup() { analogWrite(PA5, 255); } void loop() {}`, { runMs: 50 });
    const frame = lastFrame(run);

    expect(port(frame, 'A').m[5]).toBe('x');
    expect(brightness(frame, 'A', 5)).toBe(1);
  });
});

describe('map()', () => {
  test('scales 8 bit to 16 bit like in the script', async () => {
    const [low, one, high] = await readings(
      `Serial.println(map(0, 0, 255, 0, 65535)); Serial.println(map(1, 0, 255, 0, 65535));
       Serial.println(map(255, 0, 255, 0, 65535));`,
      [],
    );

    expect([low, one, high]).toEqual([0, 257, 65535]);
  });
});
