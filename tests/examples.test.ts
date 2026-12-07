// Every example sketch must compile cleanly and run without the simulator having to
// point out a mistake (the examples are meant to show how it is done right).
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { compileSketch } from '../server/src/compiler.ts';
import { SKETCHES_DIR } from '../server/src/paths.ts';
import { defaultWorld, worldCommands } from '../server/src/world.ts';
import { runBinary } from './harness.ts';

/** Hints an example provokes on purpose, to show the effect. */
const EXPECTED_HINTS: Readonly<Record<string, readonly string[]>> = {
  '07_PWM_Dimmer': ['no-pwm'], // compares a PWM pin with one that has no timer
};

const examples = readdirSync(SKETCHES_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && /^\d\d_/.test(entry.name))
  .map((entry) => entry.name)
  .sort();

describe('example sketches', () => {
  test('there are examples to check', () => {
    expect(examples.length).toBeGreaterThanOrEqual(10);
  });

  test.each(examples)('%s compiles without warnings and runs without hints', async (name) => {
    const build = await compileSketch(path.join(SKETCHES_DIR, name), `example-${name}`);

    expect(build.output).toBe('');
    expect(build.ok).toBe(true);

    const init = worldCommands(defaultWorld()).filter((command) => !command.startsWith('speed'));
    const run = await runBinary(build.binary, { runMs: 1500, init });

    expect(run.signal).toBeNull();
    expect(run.exitCode).toBe(0);
    const unexpected = run.warnings.filter((warning) => !(EXPECTED_HINTS[name] ?? []).includes(warning.code));
    expect(unexpected.map((warning) => `${warning.code}: ${warning.msg}`)).toEqual([]);
  });
});
