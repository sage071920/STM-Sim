import { describe, expect, test } from 'vitest';
import { simulate, warningCodes } from '../harness.ts';

async function serialOf(setupBody: string, globals = ''): Promise<string> {
  const run = await simulate(`${globals}\nvoid setup() { Serial.begin(9600); ${setupBody} }\nvoid loop() {}`, {
    runMs: 400,
  });
  return run.serial;
}

describe('Serial.print / println', () => {
  test('numbers in different bases and floats with decimals', async () => {
    const text = await serialOf(`
      Serial.print(78); Serial.println('N');
      Serial.println(78, BIN); Serial.println(78, OCT); Serial.println(78, HEX);
      Serial.println(1.23456); Serial.println(1.23456, 0); Serial.println(3.141256f, 4);
      Serial.println("Hello world.");`);

    expect(text).toBe('78N\r\n1001110\r\n116\r\n4E\r\n1.23\r\n1\r\n3.1413\r\nHello world.\r\n');
  });

  test('String objects', async () => {
    const text = await serialOf(`
      String name = "Nucleo";
      String line = name + "-" + String(152) + " " + String(3.14159, 3);
      Serial.println(line);
      Serial.println(line.length());
      Serial.println(line.substring(0, 6).equals("Nucleo") ? "ok" : "no");`);

    expect(text).toBe('Nucleo-152 3.142\r\n16\r\nok\r\n');
  });

  test('nothing is sent without Serial.begin()', async () => {
    const run = await simulate(`void setup() { Serial.println("lost"); } void loop() {}`, { runMs: 50 });

    expect(run.serial).toBe('');
    expect(warningCodes(run)).toContain('serial-begin');
  });

  test('output blocks at the baud rate once the 64 byte buffer is full', async () => {
    const run = await simulate(
      `void setup() {
         Serial.begin(9600);
         pinMode(PC0, OUTPUT);
         for (int i = 0; i < 20; i++) Serial.print("0123456789");
         digitalWrite(PC0, HIGH);
       }
       void loop() {}`,
      { runMs: 400, trace: ['C0'] },
    );

    // 200 bytes at 960 bytes/s: all but the last 64 must have left the buffer first.
    expect(run.traces[0]?.us).toBeGreaterThan(135_000);
    expect(run.traces[0]?.us).toBeLessThan(150_000);
  });

  test('PortOut on PortA disconnects the serial transmit pin', async () => {
    const run = await simulate(
      `void setup() {
         Serial.begin(9600);
         Serial.println("before");
         PortOut portA(PortA, 0x0020);
         Serial.println("after");
       }
       void loop() {}`,
      { runMs: 100 },
    );

    expect(run.serial).toBe('before\r\n');
    expect(warningCodes(run)).toContain('serial-pin');
  });
});

describe('Serial.printf with the rules of the 32-bit target', () => {
  test('width, zero padding, hex and float precision', async () => {
    const text = await serialOf(`
      int x = 20; short s = 2; float f = 3.141256;
      Serial.printf("x = %5d\\n", x);
      Serial.printf("x = %05d\\n", x);
      Serial.printf("s = %5d\\n", s);
      Serial.printf("x = %#x\\n", x);
      Serial.printf("f = %4.2f\\n", f);
      Serial.printf("%d%%\\n", 50);`);

    expect(text).toBe('x =    20\nx = 00020\ns =     2\nx = 0x14\nf = 3.14\n50%\n');
  });

  test('char is unsigned like on ARM', async () => {
    const text = await serialOf(`
      char b1 = 0b01011010;
      char swapped = ((b1 & 0xF0) >> 4) | ((b1 & 0x0F) << 4);
      Serial.printf("%x %d\\n", swapped, swapped);`);

    expect(text).toBe('a5 165\n');
  });

  test('%lu with millis() and 32-bit wrap-around of unsigned long arithmetic', async () => {
    const text = await serialOf(`
      delay(25);
      uint32_t t = millis();
      Serial.printf("%lu %u\\n", t, t);
      uint32_t big = 4000000000UL;
      Serial.printf("%lu %ld\\n", big, big);`);

    expect(text).toBe('25 25\n4000000000 -294967296\n');
  });

  test('register values can be printed directly', async () => {
    const text = await serialOf(`
      pinMode(PC0, OUTPUT);
      GPIOC->ODR = 0x2A;
      Serial.printf("%x\\n", GPIOC->ODR);
      Serial.println(GPIOC->ODR, BIN);`);

    expect(text).toBe('2a\n101010\r\n');
  });

  test('C strings work, String objects and %b do not (as on the board)', async () => {
    const run = await simulate(
      `void setup() {
         Serial.begin(9600);
         const char *chars = "C-Arr";
         String object = "Hi";
         bool flag = true;
         Serial.printf("%s|%s|%b|%d\\n", chars, object.c_str(), flag, flag);
         Serial.printf("%s\\n", object);
       }
       void loop() {}`,
      { runMs: 100 },
    );

    expect(run.serial.startsWith('C-Arr|Hi|b|1\n')).toBe(true);
    expect(warningCodes(run)).toEqual(expect.arrayContaining(['printf-unknown-b', 'printf-string-object']));
  });

  test('string literals, char arrays and a ternary of literals work with %s', async () => {
    const text = await serialOf(`
      char buffer[8] = "Puffer";
      bool right = true;
      Serial.printf("%s|%s|%s|%c\\n", "direkt", buffer, right ? "rechts" : "links ", 'x');`);

    expect(text).toBe('direkt|Puffer|rechts|x\n');
  });

  test('plain printf and sprintf follow the same rules', async () => {
    const run = await simulate(
      `void setup() {
         Serial.begin(9600);
         char text[32];
         sprintf(text, "%03d|%5.1f", 7, 2.25);
         Serial.println(text);
         printf("stdout %d\\n", 42);
       }
       void loop() {}`,
      { runMs: 100 },
    );

    expect(run.serial).toBe('007|  2.2\r\n');
    expect(run.stdout).toContain('stdout 42');
  });
});

describe('Serial input', () => {
  test('bytes typed into the monitor arrive via available() and read()', async () => {
    const run = await simulate(
      `void setup() { Serial.begin(9600); }
       void loop() {
         if (Serial.available() > 0) {
           char c = Serial.read();
           Serial.print((char)(c + 1));
         }
       }`,
      { runMs: 200, script: [[50, `rx ${Buffer.from('HAL').toString('hex')}`]] },
    );

    expect(run.serial).toBe('IBM');
  });

  test('readStringUntil and parseInt', async () => {
    const run = await simulate(
      `void setup() { Serial.begin(9600); }
       void loop() {
         if (Serial.available() > 0) {
           String word = Serial.readStringUntil(' ');
           int number = Serial.parseInt();
           Serial.printf("%s=%d\\n", word.c_str(), number * 2);
         }
       }`,
      { runMs: 1500, script: [[50, `rx ${Buffer.from('led 21\n').toString('hex')}`]] },
    );

    expect(run.serial.startsWith('led=42\n')).toBe(true);
  });
});
