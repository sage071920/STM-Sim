import { describe, expect, test } from 'vitest';
import { brightness, lastFrame, simulate, warningCodes } from '../harness.ts';

describe('external interrupts', () => {
  const countPresses = (mode: string): string =>
    `volatile int count = 0;
     void onButton() { count++; }
     void setup() {
       Serial.begin(9600);
       pinMode(PA1, INPUT_PULLDOWN);
       attachInterrupt(digitalPinToInterrupt(PA1), onButton, ${mode});
     }
     void loop() { delay(450); Serial.println(count); }`;

  const twoPresses = {
    runMs: 500,
    init: ['drv A1 z'],
    script: [[100, 'drv A1 1'], [150, 'drv A1 z'], [300, 'drv A1 1'], [350, 'drv A1 z']] as const,
  };

  test('RISING fires once per press, also while loop() sits in delay()', async () => {
    const run = await simulate(countPresses('RISING'), twoPresses);

    expect(run.serial.trim()).toBe('2');
  });

  test('CHANGE fires on press and release', async () => {
    const run = await simulate(countPresses('CHANGE'), twoPresses);

    expect(run.serial.trim()).toBe('4');
  });

  test('FALLING reacts to the release of a high-active button', async () => {
    const run = await simulate(
      `volatile bool on = false;
       void toggle() { on = !on; digitalWrite(PC0, on); }
       void setup() { pinMode(PC0, OUTPUT); pinMode(PA1, INPUT_PULLDOWN); attachInterrupt(PA1, toggle, FALLING); }
       void loop() {}`,
      { runMs: 300, init: ['drv A1 z'], script: [[100, 'drv A1 1'], [200, 'drv A1 z']], trace: ['C0'] },
    );

    expect(run.traces).toHaveLength(1);
    expect(run.traces[0]?.us).toBeGreaterThanOrEqual(200_000);
    expect(run.traces[0]?.us).toBeLessThan(200_100);
  });

  test('an interrupt gets through a loop that makes no API call', async () => {
    const run = await simulate(
      `volatile bool pressed = false;
       void onButton() { pressed = true; }
       void setup() {
         pinMode(PC0, OUTPUT);
         pinMode(PA1, INPUT_PULLDOWN);
         attachInterrupt(PA1, onButton, RISING);
         while (!pressed) {}
         digitalWrite(PC0, HIGH);
       }
       void loop() {}`,
      { runMs: 200, init: ['drv A1 z'], script: [[100, 'drv A1 1']] },
    );

    expect(brightness(lastFrame(run), 'C', 0)).toBe(1);
  });

  test('noInterrupts() defers the handler until interrupts() is called', async () => {
    const run = await simulate(
      `volatile int count = 0;
       void onButton() { count++; }
       void setup() {
         Serial.begin(9600);
         pinMode(PA1, INPUT_PULLDOWN);
         attachInterrupt(PA1, onButton, RISING);
         noInterrupts();
         delay(200);
         Serial.println(count);
         interrupts();
         Serial.println(count);
       }
       void loop() {}`,
      { runMs: 300, init: ['drv A1 z'], script: [[100, 'drv A1 1']] },
    );

    expect(run.serial.trim().split(/\s+/)).toEqual(['0', '1']);
  });

  test('an interrupt pin without pull resistor is reported as floating', async () => {
    const run = await simulate(
      `void onButton() {}
       void setup() { attachInterrupt(PA1, onButton, FALLING); }
       void loop() {}`,
      { runMs: 50, init: ['drv A1 z'] },
    );

    expect(warningCodes(run)).toContain('floating');
  });

  test('PA1 and PB1 share EXTI line 1: the pin attached last wins', async () => {
    const run = await simulate(
      `volatile int a = 0, b = 0;
       void onA() { a++; }
       void onB() { b++; }
       void setup() {
         Serial.begin(9600);
         pinMode(PA1, INPUT_PULLDOWN);
         pinMode(PB1, INPUT_PULLDOWN);
         attachInterrupt(PA1, onA, RISING);
         attachInterrupt(PB1, onB, RISING);
       }
       void loop() { delay(250); Serial.printf("%d %d\\n", a, b); }`,
      { runMs: 300, init: ['drv A1 z', 'drv B1 z'], script: [[100, 'drv A1 1'], [150, 'drv B1 1']] },
    );

    expect(run.serial.trim()).toBe('0 1');
    expect(warningCodes(run)).toContain('exti-shared');
  });
});

describe('timer interrupts (HardwareTimer)', () => {
  test('overflow callback runs at the configured frequency while loop() is busy', async () => {
    const run = await simulate(
      `HardwareTimer timer(TIM2);
       volatile int ticks = 0;
       void onTick() { ticks++; digitalWrite(PC0, ticks % 2); }
       void setup() {
         Serial.begin(9600);
         pinMode(PC0, OUTPUT);
         timer.setOverflow(10, HERTZ_FORMAT);
         timer.attachInterrupt(onTick);
         timer.resume();
       }
       void loop() { delay(1050); Serial.println(ticks); delay(100000); }`,
      { runMs: 1100, trace: ['C0'] },
    );

    expect(run.serial.trim()).toBe('10');
    expect(run.traces[0]?.us).toBeGreaterThan(99_000);
    expect(run.traces[0]?.us).toBeLessThan(101_000);
  });

  test('setOverflow in microseconds and pause()', async () => {
    const run = await simulate(
      `HardwareTimer *timer = new HardwareTimer(TIM3);
       volatile int ticks = 0;
       void onTick() { ticks++; }
       void setup() {
         Serial.begin(9600);
         timer->setOverflow(20000, MICROSEC_FORMAT);
         timer->attachInterrupt(onTick);
         timer->resume();
         delay(205);
         timer->pause();
         delay(200);
         Serial.println(ticks);
       }
       void loop() {}`,
      { runMs: 500 },
    );

    expect(run.serial.trim()).toBe('10');
  });
});

describe('frequency generator', () => {
  test('counting rising edges for one second measures the frequency', async () => {
    const run = await simulate(
      `volatile uint32_t edges = 0;
       void onEdge() { edges++; }
       void setup() {
         Serial.begin(9600);
         pinMode(PA7, INPUT_PULLDOWN);
         attachInterrupt(PA7, onEdge, RISING);
       }
       void loop() {
         edges = 0;
         delay(1000);
         Serial.println(edges);
       }`,
      { runMs: 1100, init: ['fgen A7 440'] },
    );

    const measured = Number(run.serial.trim().split(/\s+/)[0]);

    expect(measured).toBeGreaterThanOrEqual(439);
    expect(measured).toBeLessThanOrEqual(441);
  });

  test('pulseIn measures the high time of the square wave', async () => {
    const run = await simulate(
      `void setup() {
         Serial.begin(9600);
         pinMode(PA1, INPUT_PULLDOWN);
         Serial.println(pulseIn(PA1, HIGH));
       }
       void loop() {}`,
      { runMs: 100, init: ['drv A1 z', 'fgen A1 500'] },
    );

    const micros = Number(run.serial.trim());

    expect(micros).toBeGreaterThan(990);
    expect(micros).toBeLessThan(1010);
  });
});
