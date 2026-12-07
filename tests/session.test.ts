// Life cycle of the session with a real sketch process: restarts must never leave a second
// process behind, whatever the timing of the requests.
import { execFile } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { ServerMessage, SketchStatus } from '../shared/protocol.ts';
import { SKETCHES_DIR } from '../server/src/paths.ts';
import { Session } from '../server/src/session.ts';

const run = promisify(execFile);
const NAME = 'zz_Session_Test';
const DIR = path.join(SKETCHES_DIR, NAME);
const VALID = '#include <Arduino.h>\nvoid setup() { pinMode(PA5, OUTPUT); }\nvoid loop() { digitalToggle(PA5); delay(50); }\n';
const BROKEN = `${VALID}int kaputt = ;\n`;

async function processCount(): Promise<number> {
  try {
    const { stdout } = await run('pgrep', ['-f', `build/sketches/${NAME}/sketch`]);
    return stdout.trim().split('\n').filter(Boolean).length;
  } catch {
    return 0; // pgrep exits with 1 when nothing matches
  }
}

function watchStatus(session: Session): () => SketchStatus | null {
  let latest: SketchStatus | null = null;
  session.subscribe((payload) => {
    const message = JSON.parse(payload) as ServerMessage | { t: string };
    if ('type' in message && (message.type === 'status' || message.type === 'hello')) {
      latest = message.status;
    }
  });
  return () => latest;
}

describe('session life cycle', () => {
  const session = new Session();
  const status = watchStatus(session);

  beforeAll(async () => {
    await mkdir(DIR, { recursive: true });
    await writeFile(path.join(DIR, 'main.cpp'), VALID);
    await session.refreshSketches();
  });

  afterAll(async () => {
    await session.shutdown();
    await rm(DIR, { recursive: true, force: true });
  });

  test('selecting a sketch builds and runs exactly one process', async () => {
    await session.select(NAME);

    expect(status()?.phase).toBe('running');
    expect(await processCount()).toBe(1);
  });

  test('five resets at once still leave exactly one process', async () => {
    const before = status()?.runId ?? 0;

    await Promise.all(Array.from({ length: 5 }, () => session.handle({ type: 'reset' })));

    expect(await processCount()).toBe(1);
    expect(status()?.runId).toBe(before + 5);
  });

  test('a failed build keeps the last good version running and reports the error', async () => {
    await writeFile(path.join(DIR, 'main.cpp'), BROKEN);

    await session.onSketchSaved(NAME);

    expect(status()?.buildFailed).toBe(true);
    expect(status()?.phase).toBe('running');
    expect(status()?.diagnostics.some((entry) => entry.severity === 'error')).toBe(true);
    expect(await processCount()).toBe(1);
  });

  test('reset during a failed build restarts the old version but keeps showing the error', async () => {
    await session.handle({ type: 'reset' });

    expect(status()?.buildFailed).toBe(true);
    expect(status()?.phase).toBe('running');
  });

  test('fixing the source clears the error', async () => {
    await writeFile(path.join(DIR, 'main.cpp'), VALID);

    await session.onSketchSaved(NAME);

    expect(status()?.buildFailed).toBe(false);
    expect(await processCount()).toBe(1);
  });

  test('deleting the sketch folder stops the process', async () => {
    await rm(DIR, { recursive: true, force: true });

    await session.refreshSketches();

    expect(status()?.sketch).toBeNull();
    expect(await processCount()).toBe(0);
  });
});
