import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseClientMessage } from './clientMessages.ts';
import { explainLinkerErrors, hasErrors, parseCompilerOutput } from './diagnostics.ts';
import { resolveStaticPath } from './httpServer.ts';
import { SKETCHES_DIR } from './paths.ts';
import { stripNotices } from './platformio.ts';
import { LineSplitter, describeExit } from './runner.ts';
import { isSketchSource, isValidSketchName, sketchOfFile } from './sketches.ts';
import { applyToWorld, defaultWorld, releaseAllButtons, worldCommands } from './world.ts';

describe('compiler diagnostics', () => {
  const output = [
    '/p/sketches/a/main.cpp:4:23: error: expected \';\' after expression',
    '    4 |   pinMode(PC0, OUTPUT)',
    '/p/sketches/a/main.cpp:9:7: warning: unused variable \'x\' [-Wunused-variable]',
    '/p/sim/core/include/Arduino.h:30:6: note: candidate function',
    '1 warning and 1 error generated.',
  ].join('\n');

  test('extracts file, position, severity and message', () => {
    const diagnostics = parseCompilerOutput(output);

    expect(diagnostics).toHaveLength(3);
    expect(diagnostics[0]).toEqual({
      file: '/p/sketches/a/main.cpp',
      line: 4,
      column: 23,
      severity: 'error',
      message: "expected ';' after expression",
    });
    expect(diagnostics.map((entry) => entry.severity)).toEqual(['error', 'warning', 'note']);
  });

  test('maps paths through the given function', () => {
    const diagnostics = parseCompilerOutput(output, (file) => file.replace('/p/', ''));

    expect(diagnostics[0]?.file).toBe('sketches/a/main.cpp');
  });

  test('a fatal error counts as an error', () => {
    const diagnostics = parseCompilerOutput("/p/main.cpp:1:10: fatal error: 'Foo.h' file not found");

    expect(hasErrors(diagnostics)).toBe(true);
  });

  test('explains a missing loop() reported by the linker', () => {
    const linker = 'Undefined symbols for architecture arm64:\n  "loop()", referenced from:\n      _main in libsimcore.a';

    const hints = explainLinkerErrors(linker, 'sketches/a/main.cpp');

    expect(hints).toHaveLength(1);
    expect(hints[0]?.message).toContain('loop()');
  });

  test('gives a generic hint for other linker errors', () => {
    const hints = explainLinkerErrors('Undefined symbols for architecture arm64:\n  "helper(int)", referenced from:', 'm.cpp');

    expect(hints[0]?.message).toContain('Linker-Fehler');
  });
});

describe('outside world', () => {
  test('at reset all switches are open and the user button is released (high)', () => {
    const commands = worldCommands(defaultWorld());

    expect(commands).toContain('drv B0 z');
    expect(commands).toContain('drv A1 z');
    expect(commands).toContain('drv C13 1');
    expect(commands).toContain('adc A0 1650');
    expect(commands).toContain('fgen off 0');
  });

  test('DIP switch 1 drives PB7 high, switch 8 drives PB0', () => {
    const first = applyToWorld(defaultWorld(), { type: 'dip', index: 0, on: true });
    const last = applyToWorld(defaultWorld(), { type: 'dip', index: 7, on: true });

    expect(first?.commands).toEqual(['drv B7 1']);
    expect(last?.commands).toEqual(['drv B0 1']);
  });

  test('button and DIP switch on the same pin: either one is enough for high', () => {
    const withSwitch = applyToWorld(defaultWorld(), { type: 'dip', index: 7, on: true });
    const pressed = applyToWorld(withSwitch?.world ?? defaultWorld(), { type: 'button', id: 'PB0', pressed: true });
    const released = applyToWorld(pressed?.world ?? defaultWorld(), { type: 'button', id: 'PB0', pressed: false });

    expect(pressed?.commands).toEqual(['drv B0 1']);
    expect(released?.commands).toEqual(['drv B0 1']);
  });

  test('the user button pulls PC13 low while pressed', () => {
    const pressed = applyToWorld(defaultWorld(), { type: 'button', id: 'USER', pressed: true });

    expect(pressed?.commands).toEqual(['drv C13 0']);
  });

  test('poti voltage and generator frequency are clamped to the physical range', () => {
    const pot = applyToWorld(defaultWorld(), { type: 'pot', id: 'R50', milliVolt: 9999 });
    const generator = applyToWorld(defaultWorld(), { type: 'generator', target: 'A7', hz: 5 });

    expect(pot?.commands).toEqual(['adc A0 3300']);
    expect(generator?.commands).toEqual(['fgen A7 200']);
  });

  test('does not mutate the previous state', () => {
    const before = defaultWorld();

    applyToWorld(before, { type: 'dip', index: 3, on: true });

    expect(before.dip[3]).toBe(false);
  });

  test('a restart releases held buttons but keeps the switches', () => {
    const held = applyToWorld(defaultWorld(), { type: 'button', id: 'PA1', pressed: true })?.world ?? defaultWorld();
    const switched = applyToWorld(held, { type: 'dip', index: 2, on: true })?.world ?? held;

    const restarted = releaseAllButtons(switched);

    expect(restarted.buttons.PA1).toBe(false);
    expect(restarted.dip[2]).toBe(true);
  });

  test('messages that do not concern the world are passed on', () => {
    expect(applyToWorld(defaultWorld(), { type: 'reset' })).toBeNull();
  });
});

describe('messages from the browser', () => {
  test('accepts a valid message', () => {
    expect(parseClientMessage('{"type":"dip","index":3,"on":true}')).toEqual({ type: 'dip', index: 3, on: true });
  });

  test.each([
    ['not json', 'nope'],
    ['unknown type', '{"type":"shutdown"}'],
    ['switch index out of range', '{"type":"dip","index":8,"on":true}'],
    ['unknown button', '{"type":"button","id":"PZ9","pressed":true}'],
    ['generator on a pin without jumper', '{"type":"generator","target":"C0","hz":300}'],
    ['non-numeric voltage', '{"type":"pot","id":"R50","milliVolt":"12"}'],
    ['oversized serial text', JSON.stringify({ type: 'serial', text: 'x'.repeat(5000) })],
  ])('rejects %s', (_name, raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });
});

describe('sketch names and files', () => {
  test.each(['01_Blink', 'Übung 3', 'a.b-c'])('accepts "%s"', (name) => {
    expect(isValidSketchName(name)).toBe(true);
  });

  test.each(['', '..', '../x', 'a/b', '.versteckt', 'name.', 'x'.repeat(80)])('rejects "%s"', (name) => {
    expect(isValidSketchName(name)).toBe(false);
  });

  test('recognises sketch sources', () => {
    expect(isSketchSource('main.cpp')).toBe(true);
    expect(isSketchSource('helfer.h')).toBe(true);
    expect(isSketchSource('notizen.txt')).toBe(false);
  });

  test('maps a changed file to its sketch', () => {
    expect(sketchOfFile(path.join(SKETCHES_DIR, '01_Blink', 'main.cpp'))).toBe('01_Blink');
    expect(sketchOfFile(path.join(SKETCHES_DIR, '..', 'package.json'))).toBeNull();
  });
});

describe('static files', () => {
  const root = '/srv/dist';

  test('serves index.html for the root path', () => {
    expect(resolveStaticPath('/', root)).toBe('/srv/dist/index.html');
  });

  test('ignores the query string', () => {
    expect(resolveStaticPath('/assets/app.js?v=1', root)).toBe('/srv/dist/assets/app.js');
  });

  test.each(['/../secret', '/assets/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/%E0%A4%A'])('refuses %s', (url) => {
    expect(resolveStaticPath(url, root)).toBeNull();
  });
});

describe('sketch process helpers', () => {
  test('splits a stream into complete lines', () => {
    const splitter = new LineSplitter();

    expect(splitter.push('{"t":"f"}\n{"t":"s')).toEqual(['{"t":"f"}']);
    expect(splitter.push('er"}\n')).toEqual(['{"t":"ser"}']);
  });

  test('explains a segmentation fault in plain words', () => {
    expect(describeExit({ code: null, signal: 'SIGSEGV', requested: false })).toContain('Array');
  });

  test('strips PlatformIO notices from the build output', () => {
    const stars = '*'.repeat(80);
    const output = `${stars}\nThere is a new version\n${stars}\nRAM:   [  ] 2%\n${stars}\nprune\n${stars}\n`;

    expect(stripNotices(output)).toBe('RAM:   [  ] 2%');
  });
});
