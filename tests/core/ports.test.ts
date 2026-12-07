import { describe, expect, test } from 'vitest';
import { brightness, drivenMask, lastFrame, port, simulate, warningCodes } from '../harness.ts';

describe('PortOut (school library, register level)', () => {
  test('writes a value to PC0..PC7', async () => {
    const run = await simulate(
      `PortOut leds(PortC, 0xFF);
       void setup() {}
       void loop() { leds = 0b10100101; delay(10); }`,
      { runMs: 100 },
    );

    expect(drivenMask(lastFrame(run), 'C')).toBe(0b10100101);
  });

  test('write() replaces the whole ODR, so a digitalWrite on PC11 must be repeated', async () => {
    const run = await simulate(
      `PortOut segments(PortC, 0xFF);
       void setup() { pinMode(PC11, OUTPUT); digitalWrite(PC11, HIGH); segments = 0x06; }
       void loop() {}`,
      { runMs: 100 },
    );

    const frame = lastFrame(run);

    expect(drivenMask(frame, 'C')).toBe(0x06); // PC11 was cleared by the port write
    expect(frame.seg[0]?.every((value) => value === 0)).toBe(true);
  });

  test('the constructor turns pins outside the mask into inputs', async () => {
    const run = await simulate(
      `void setup() {
         pinMode(PC11, OUTPUT);
         PortOut segments(PortC, 0xFF);
         digitalWrite(PC11, HIGH);
       }
       void loop() {}`,
      { runMs: 50 },
    );

    expect(port(lastFrame(run), 'C').m[11]).toBe('i');
    expect(warningCodes(run)).toContain('write-input');
  });

  test('missing break statements: PortOut on PortA also reconfigures and writes PortB and PortC', async () => {
    const run = await simulate(
      `PortOut portA(PortA, 0x0020);
       void setup() { portA = 0x0020; }
       void loop() {}`,
      { runMs: 50 },
    );

    const frame = lastFrame(run);

    expect(brightness(frame, 'A', 5)).toBeGreaterThan(0.9);
    expect(port(frame, 'B').m[5]).toBe('o');
    expect(port(frame, 'C').m[5]).toBe('o');
    expect(drivenMask(frame, 'B')).toBe(0x0020);
    expect(drivenMask(frame, 'C')).toBe(0x0020);
  });
});

describe('PortIn (school library, register level)', () => {
  const showSwitches = `PortIn switches(PortB, 0xFF);
     PortOut leds(PortC, 0xFF);
     void setup() { switches.mode(PullDown); }
     void loop() { leds = switches; delay(1); }`;

  test('reads the DIP switches as one number', async () => {
    const run = await simulate(showSwitches, {
      runMs: 100,
      init: ['drv B0 1', 'drv B1 z', 'drv B2 1', 'drv B3 z', 'drv B4 z', 'drv B5 z', 'drv B6 z', 'drv B7 1'],
    });

    expect(drivenMask(lastFrame(run), 'C')).toBe(0b10000101);
    expect(warningCodes(run)).toEqual([]);
  });

  test('without mode(PullDown) open switches float', async () => {
    const run = await simulate(
      `PortIn switches(PortB, 0xFF);
       PortOut leds(PortC, 0xFF);
       void setup() {}
       void loop() { leds = switches; delay(1); }`,
      { runMs: 100, init: ['drv B0 z', 'drv B1 z'] },
    );

    expect(warningCodes(run)).toContain('floating');
  });

  test('pins outside the mask become outputs and read back their latch', async () => {
    const run = await simulate(
      `PortIn low(PortB, 0x0F);
       void setup() { Serial.begin(9600); low.mode(PullDown); Serial.println(low.read()); }
       void loop() {}`,
      { runMs: 50, init: ['drv B0 1', 'drv B1 z', 'drv B2 z', 'drv B3 z', 'drv B5 1'] },
    );

    expect(port(lastFrame(run), 'B').m.slice(0, 8)).toBe('ddddoooo');
    expect(run.serial.trim()).toBe('1'); // PB5 is an output driving low: its switch is not readable
    expect(warningCodes(run)).toContain('conflict');
  });

  test('mode(PullDown) only reaches pins 0..7', async () => {
    const run = await simulate(
      `PortIn all(PortB, 0xFFFF);
       void setup() { all.mode(PullDown); }
       void loop() {}`,
      { runMs: 20 },
    );

    expect(port(lastFrame(run), 'B').m).toBe('ddddddddiiiiiiii');
  });
});

describe('direct register access', () => {
  test('MODER and ODR drive the LEDs once the port clock is enabled', async () => {
    const run = await simulate(
      `void setup() {
         RCC->AHBENR |= (1 << 2);
         GPIOC->MODER = 0x00005555;
         GPIOC->ODR = 0x3F;
         GPIOC->ODR |= (1 << 7);
         GPIOC->ODR &= ~(1 << 0);
         GPIOC->BSRR = (1 << 6) | (1 << (16 + 1));
       }
       void loop() {}`,
      { runMs: 20 },
    );

    expect(drivenMask(lastFrame(run), 'C')).toBe(0b11111100);
    expect(warningCodes(run)).toEqual([]);
  });

  test('without the port clock register writes are ignored', async () => {
    const run = await simulate(
      `void setup() { GPIOC->MODER = 0x00005555; GPIOC->ODR = 0xFF; }
       void loop() {}`,
      { runMs: 20 },
    );

    expect(drivenMask(lastFrame(run), 'C')).toBe(0);
    expect(warningCodes(run)).toContain('clock');
  });

  test('IDR reflects switches and can be copied register to register', async () => {
    const run = await simulate(
      `void setup() {
         pinMode(PC0, OUTPUT);
         pinMode(PB0, INPUT_PULLDOWN);
         GPIOC->MODER = 0x00005555;
         GPIOB->PUPDR = 0xAAAA;
       }
       void loop() { GPIOC->ODR = GPIOB->IDR & 0xFF; }`,
      { runMs: 50, init: ['drv B1 1', 'drv B6 1', 'drv B0 z'] },
    );

    expect(drivenMask(lastFrame(run), 'C')).toBe(0b01000010);
  });
});
