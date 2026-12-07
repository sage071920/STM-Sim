// Regression tests for defects found in the code review of the simulator core.
import { describe, expect, test } from 'vitest';
import { lcdLine, simulate } from '../harness.ts';

describe('timers', () => {
  test('changing a compare value in loop() does not starve the overflow interrupt', async () => {
    const run = await simulate(
      `HardwareTimer timer(TIM3);
       volatile int ticks = 0;
       void onTick() { ticks++; }
       void setup() {
         Serial.begin(9600);
         timer.setOverflow(1000, HERTZ_FORMAT);
         timer.attachInterrupt(onTick);
         timer.resume();
       }
       void loop() {
         for (int i = 0; i < 300; i++) { timer.setCaptureCompare(1, i, TICK_COMPARE_FORMAT); delayMicroseconds(300); }
         Serial.println(ticks);
         delay(100000);
       }`,
      { runMs: 200 },
    );

    const ticks = Number(run.serial.trim());

    expect(ticks).toBeGreaterThanOrEqual(88);
    expect(ticks).toBeLessThanOrEqual(92);
  });

  test('analogWrite in loop() keeps a timer interrupt on the same timer running', async () => {
    const run = await simulate(
      `HardwareTimer timer(TIM3);
       volatile int ticks = 0;
       void onTick() { ticks++; }
       void setup() {
         Serial.begin(9600);
         timer.setOverflow(100, HERTZ_FORMAT);
         timer.attachInterrupt(onTick);
         timer.resume();
         analogWriteFrequency(100);
       }
       void loop() {
         for (int i = 0; i < 500; i++) { analogWrite(PC6, i % 255); delay(1); }
         Serial.println(ticks);
         delay(100000);
       }`,
      { runMs: 600 },
    );

    expect(Number(run.serial.trim())).toBeGreaterThanOrEqual(48);
  });

  test('pause() and resume() continue the count instead of restarting it', async () => {
    const run = await simulate(
      `HardwareTimer timer(TIM2);
       void setup() {
         Serial.begin(9600);
         timer.setPrescaleFactor(32000);        // 1 tick = 1 ms
         timer.setOverflow(10000, TICK_FORMAT);
         timer.resume();
         delay(300);
         timer.pause();
         delay(500);
         timer.resume();
         delay(200);
         Serial.println(timer.getCount());
         timer.setCount(1000);
         Serial.println(timer.getCount());
       }
       void loop() {}`,
      { runMs: 1200 },
    );
    const [afterResume, afterSet] = run.serial.trim().split(/\s+/).map(Number);

    expect(afterResume).toBeGreaterThanOrEqual(499);
    expect(afterResume).toBeLessThanOrEqual(502);
    expect(afterSet).toBe(1000);
  });

  test('an invalid pin name is ignored', async () => {
    const run = await simulate(
      `HardwareTimer timer(TIM2);
       void setup() {
         Serial.begin(9600);
         timer.setMode(1, TIMER_OUTPUT_COMPARE_PWM1, (PinName)0x70);
         Serial.println("ok");
       }
       void loop() {}`,
      { runMs: 50 },
    );

    expect(run.signal).toBeNull();
    expect(run.serial.trim()).toBe('ok');
  });
});

describe('serial input', () => {
  test('a long line arrives completely when the sketch keeps reading', async () => {
    const text = 'x'.repeat(150);
    const run = await simulate(
      `int received = 0;
       void setup() { Serial.begin(9600); }
       void loop() {
         while (Serial.available() > 0) { Serial.read(); received++; }
         if (millis() > 400 && received >= 0) { Serial.println(received); received = -100000; }
       }`,
      { runMs: 500, script: [[50, `rx ${Buffer.from(text).toString('hex')}`]] },
    );

    expect(run.serial.trim()).toBe('150');
  });

  test('bytes are lost when the sketch does not read and the 64 byte buffer is full', async () => {
    const run = await simulate(
      `void setup() { Serial.begin(9600); delay(400); Serial.println(Serial.available()); }
       void loop() {}`,
      { runMs: 500, script: [[50, `rx ${Buffer.from('x'.repeat(150)).toString('hex')}`]] },
    );

    expect(run.serial.trim()).toBe('64');
  });
});

describe('process exit', () => {
  test('text printed with plain printf is not lost at the end of a run', async () => {
    const run = await simulate(`void setup() { printf("teil %d", 42); } void loop() {}`, { runMs: 30 });

    expect(run.stdout).toBe('teil 42');
  });
});

describe('LCD display shift', () => {
  test('the "shift display left" command moves the text one column to the left', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() { mylcd.init(); mylcd.printf("ABCDEFGH"); mylcd.cursorpos(0x98); }
       void loop() {}`,
      { runMs: 300 },
    );
    const message = run.lcd.at(-1);

    expect(message && lcdLine(message, 0).startsWith('BCDEFGH')).toBe(true);
  });
});
