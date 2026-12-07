import { describe, expect, test } from 'vitest';
import { lastFrame, lcdLine, simulate, warningCodes } from '../harness.ts';
import type { LcdMessage } from '../../shared/protocol.ts';
import type { SimRun } from '../harness.ts';

function lastLcd(run: SimRun): LcdMessage {
  const message = run.lcd.at(-1);
  if (!message) {
    throw new Error('no LCD message');
  }
  return message;
}

describe('LCD (school library on an HD44780 model)', () => {
  test('init, locate and printf put text on both lines', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() {
         mylcd.init();
         mylcd.locate(0, 0);
         mylcd.printf("Wert: %d", 42);
         mylcd.locate(3, 1);
         mylcd.printf("%04dmV", 330);
       }
       void loop() {}`,
      { runMs: 400 },
    );
    const message = lastLcd(run);

    expect(message.init).toBe(true);
    expect(message.on).toBe(true);
    expect(lcdLine(message, 0)).toBe('Wert: 42        ');
    expect(lcdLine(message, 1)).toBe('   0330mV       ');
    expect(message.cur).toBe(true);
    expect([message.row, message.col]).toEqual([1, 9]);
    expect(warningCodes(run)).toEqual([]);
  });

  test('without init() the display stays uninitialised', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() { mylcd.cls(); mylcd.printf("Hallo"); }
       void loop() {}`,
      { runMs: 200 },
    );

    expect(lastLcd(run).init).toBe(false);
    expect(warningCodes(run)).toContain('lcd-init');
  });

  test('printf outputs at most 16 characters and warns beyond the 20 byte buffer', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() { mylcd.init(); mylcd.printf("0123456789ABCDEFGHIJKLMN"); }
       void loop() {}`,
      { runMs: 400 },
    );
    const message = lastLcd(run);

    expect(lcdLine(message, 0)).toBe('0123456789ABCDEF');
    expect(lcdLine(message, 1)).toBe('                ');
    expect(warningCodes(run)).toContain('lcd-overflow');
  });

  test('a newline is sent as a character, not as a line break', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() { mylcd.init(); mylcd.printf("A\\nB"); }
       void loop() {}`,
      { runMs: 300 },
    );
    const message = lastLcd(run);

    expect([...message.rows[0].slice(0, 3)]).toEqual([65, 10, 66]);
    expect(lcdLine(message, 1).trim()).toBe('');
  });

  test('cls() clears and homes, putc() writes one character', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() { mylcd.init(); mylcd.printf("alt"); mylcd.cls(); mylcd.putc('Z'); }
       void loop() {}`,
      { runMs: 300 },
    );

    expect(lcdLine(lastLcd(run), 0)).toBe('Z               ');
  });

  test('createChar stores a custom glyph that printUserChar shows', async () => {
    const run = await simulate(
      `lcd mylcd;
       uint8_t heart[8] = { 0, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0, 0 };
       void setup() { mylcd.init(); mylcd.createChar(1, heart); mylcd.locate(0, 0); mylcd.printUserChar(1); }
       void loop() {}`,
      { runMs: 400 },
    );
    const message = lastLcd(run);

    expect(message.rows[0][0]).toBe(1);
    expect([...(message.cg[1] ?? [])]).toEqual([0, 0b01010, 0b11111, 0b11111, 0b01110, 0b00100, 0, 0]);
  });

  test('every character costs about 6 ms', async () => {
    const run = await simulate(
      `lcd mylcd;
       void setup() {
         Serial.begin(9600);
         mylcd.init();
         uint32_t start = millis();
         mylcd.printf("0123456789");
         Serial.println(millis() - start);
       }
       void loop() {}`,
      { runMs: 400 },
    );

    expect(Number(run.serial.trim())).toBe(60);
  });
});

describe('7-segment display (multiplexed)', () => {
  const multiplex = (digitDelay: number): string =>
    `PortOut segments(PortC, 0xFF);
     const unsigned int digits[] = { 0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F };
     void setup() { pinMode(PC11, OUTPUT); pinMode(PC12, OUTPUT); }
     void loop() {
       segments = digits[2];
       digitalWrite(PC11, HIGH); delay(${digitDelay}); digitalWrite(PC11, LOW);
       segments = digits[4];
       digitalWrite(PC12, HIGH); delay(${digitDelay}); digitalWrite(PC12, LOW);
     }`;

  const litSegments = (values: readonly number[]): number =>
    values.reduce((mask, value, index) => (value > 80 ? mask | (1 << index) : mask), 0);

  test('shows "42" with each digit lit about half of the time', async () => {
    const run = await simulate(multiplex(10), { runMs: 400, frameMs: 40 });
    const frame = lastFrame(run);

    expect(litSegments(frame.seg[0])).toBe(0x5b); // right digit: 2
    expect(litSegments(frame.seg[1])).toBe(0x66); // left digit: 4
    expect((frame.seg[0][0] ?? 0) / 255).toBeCloseTo(0.5, 1);
  });

  test('too slow multiplexing shows one digit at a time (flicker)', async () => {
    const run = await simulate(multiplex(200), { runMs: 1000, frameMs: 20 });

    const rightOnly = run.frames.some((frame) => litSegments(frame.seg[0]) === 0x5b && litSegments(frame.seg[1]) === 0);
    const leftOnly = run.frames.some((frame) => litSegments(frame.seg[1]) === 0x66 && litSegments(frame.seg[0]) === 0);

    expect(rightOnly && leftOnly).toBe(true);
  });

  test('segments stay dark while no digit is enabled', async () => {
    const run = await simulate(
      `PortOut segments(PortC, 0xFF);
       void setup() { segments = 0x7F; }
       void loop() {}`,
      { runMs: 100 },
    );
    const frame = lastFrame(run);

    expect(litSegments(frame.seg[0])).toBe(0);
    expect(litSegments(frame.seg[1])).toBe(0);
  });
});

describe('stepper motor on PC0..PC3', () => {
  const stepperSketch = (pauseStatement: string, order: string): string =>
    `PortOut motor(PortC, 0x0F);
     int halfstep[8] = { 0b1000, 0b1100, 0b0100, 0b0110, 0b0010, 0b0011, 0b0001, 0b1001 };
     void setup() {}
     void loop() {
       for (int cycle = 0; cycle < 64; cycle++) {
         for (${order}) { motor = halfstep[s]; ${pauseStatement} }
       }
       delay(100000);
     }`;

  test('64 half-step cycles turn the shaft by 512 half steps (45 degrees)', async () => {
    const run = await simulate(stepperSketch('delay(1);', 'int s = 0; s < 8; s++'), { runMs: 700 });

    expect(lastFrame(run).st?.pos).toBeCloseTo(511, 0);
    expect(lastFrame(run).st?.stall).toBe(0);
  });

  test('reversed sequence turns the other way', async () => {
    const run = await simulate(stepperSketch('delay(1);', 'int s = 7; s >= 0; s--'), { runMs: 700 });

    expect(lastFrame(run).st?.pos).toBeCloseTo(-511, 0);
  });

  test('without a pause between the steps the motor loses lock', async () => {
    const run = await simulate(stepperSketch('', 'int s = 0; s < 8; s++'), { runMs: 300 });

    expect(Math.abs(lastFrame(run).st?.pos ?? 999)).toBeLessThan(16);
    expect(warningCodes(run)).toContain('stepper-stall');
  });
});
