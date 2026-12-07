import { describe, expect, test } from 'vitest';
import { brightness, drivenMask, lastFrame, simulate, warningCodes } from '../harness.ts';

describe('digital output and timing', () => {
  test('blink toggles LD2 exactly every delay() period', async () => {
    const run = await simulate(
      `void setup() { pinMode(PA5, OUTPUT); }
       void loop() { digitalWrite(PA5, HIGH); delay(1000); digitalWrite(PA5, LOW); delay(1000); }`,
      { runMs: 3500, trace: ['A5'] },
    );

    const edges = run.traces.map((trace) => ({ level: trace.v, ms: trace.us / 1000 }));

    expect(edges.map((edge) => edge.level)).toEqual([1, 0, 1, 0]);
    expect(edges[0]?.ms).toBeLessThan(1);
    expect(edges[1]?.ms).toBeCloseTo(1000, 0);
    expect(edges[2]?.ms).toBeCloseTo(2000, 0);
    expect(edges[3]?.ms).toBeCloseTo(3000, 0);
  });

  test('pin names PA5, D13 and LED_BUILTIN address the same pin', async () => {
    const run = await simulate(
      `void setup() { pinMode(D13, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); Serial.begin(9600); Serial.println(PA5); }
       void loop() {}`,
      { runMs: 50 },
    );

    expect(brightness(lastFrame(run), 'A', 5)).toBe(1);
    expect(run.serial.trim()).toBe('210'); // PIN_A18 like on the real core
  });

  test('digitalWrite without pinMode leaves the LED dark and explains why', async () => {
    const run = await simulate(`void setup() { digitalWrite(PC0, HIGH); } void loop() {}`, { runMs: 50 });

    expect(brightness(lastFrame(run), 'C', 0)).toBe(0);
    expect(warningCodes(run)).toContain('pinmode');
  });

  test('a busy loop without API calls still consumes simulated time', async () => {
    const run = await simulate(
      `void setup() { pinMode(PA5, OUTPUT); }
       void loop() {
         digitalWrite(PA5, HIGH);
         for (volatile uint32_t i = 0; i < 400000; i++) {}
         digitalWrite(PA5, LOW);
         for (volatile uint32_t i = 0; i < 400000; i++) {}
       }`,
      { runMs: 1000, trace: ['A5'] },
    );

    const firstFall = run.traces.find((trace) => trace.v === 0);

    expect(firstFall).toBeDefined();
    expect((firstFall?.us ?? 0) / 1000).toBeGreaterThan(50);
    expect((firstFall?.us ?? 0) / 1000).toBeLessThan(300);
  });
});

describe('digital input', () => {
  const copyPb0ToPc0 = (mode: string): string =>
    `void setup() { pinMode(PC0, OUTPUT); pinMode(PB0, ${mode}); }
     void loop() { digitalWrite(PC0, digitalRead(PB0)); }`;

  test('switch with INPUT_PULLDOWN reads 0 when open and 1 when closed', async () => {
    const run = await simulate(copyPb0ToPc0('INPUT_PULLDOWN'), {
      runMs: 300,
      init: ['drv B0 z'],
      script: [[100, 'drv B0 1'], [200, 'drv B0 z']],
      trace: ['C0'],
    });

    expect(run.traces.map((trace) => trace.v)).toEqual([1, 0]);
    expect(run.traces[0]?.us).toBeGreaterThanOrEqual(100_000);
    expect(run.traces[0]?.us).toBeLessThan(100_100);
    expect(warningCodes(run)).not.toContain('floating');
  });

  test('high-active switch with INPUT_PULLUP always reads 1', async () => {
    const run = await simulate(copyPb0ToPc0('INPUT_PULLUP'), {
      runMs: 200,
      init: ['drv B0 z'],
      script: [[100, 'drv B0 1']],
    });

    expect(run.frames.every((frame) => brightness(frame, 'C', 0) > 0.99)).toBe(true);
  });

  test('open input without pull resistor is flagged as floating and reads noise', async () => {
    const run = await simulate(copyPb0ToPc0('INPUT'), { runMs: 2000, init: ['drv B0 z'], trace: ['C0'] });

    expect(warningCodes(run)).toContain('floating');
    expect(run.traces.length).toBeGreaterThan(2);
  });

  test('user button on PC13 is low-active with its external pull-up', async () => {
    const run = await simulate(
      `void setup() { pinMode(PA5, OUTPUT); pinMode(USER_BTN, INPUT); }
       void loop() { digitalWrite(PA5, digitalRead(USER_BTN) == LOW); }`,
      { runMs: 300, init: ['drv C13 1'], script: [[100, 'drv C13 0'], [200, 'drv C13 1']], trace: ['A5'] },
    );

    expect(run.traces.map((trace) => trace.v)).toEqual([1, 0]);
    expect(warningCodes(run)).toEqual([]);
  });

  test('digitalRead without pinMode returns 0 and explains why', async () => {
    const run = await simulate(
      `void setup() { pinMode(PC0, OUTPUT); }
       void loop() { digitalWrite(PC0, digitalRead(PB0)); }`,
      { runMs: 100, init: ['drv B0 1'] },
    );

    expect(drivenMask(lastFrame(run), 'C')).toBe(0);
    expect(warningCodes(run)).toContain('pinmode');
  });
});
