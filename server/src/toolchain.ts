// Compiler flags and the one-time build of the simulator core into a static library.
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { BUILD_DIR, CORE_DIR, CORE_INCLUDE_DIRS } from './paths.ts';
import { runProcess } from './process.ts';

export const CXX = process.env.STM_SIM_CXX ?? 'clang++';
export const CC = process.env.STM_SIM_CC ?? 'clang';

const CORE_BUILD_DIR = path.join(BUILD_DIR, 'core');
export const CORE_LIBRARY = path.join(CORE_BUILD_DIR, 'libsimcore.a');
const CORE_HASH_FILE = path.join(CORE_BUILD_DIR, 'core.hash');

/** `char` is unsigned on ARM; the sketch must see the same. */
const COMMON_FLAGS = ['-funsigned-char', '-fno-common'] as const;

const CORE_FLAGS = [
  ...COMMON_FLAGS,
  '-O2',
  '-g',
  '-DSIM_CORE_BUILD',
  '-w', // warnings of vendored code are not the user's business
] as const;

/**
 * Flags for the user's sketch. `trace-pc-guard` makes every basic block advance the
 * simulated clock, so busy loops take time and interrupts get through.
 */
export const SKETCH_FLAGS: readonly string[] = [
  '-std=gnu++17',
  ...COMMON_FLAGS,
  '-O0',
  '-g',
  '-fsanitize-coverage=trace-pc-guard',
  '-D_FORTIFY_SOURCE=0',
  '-DARDUINO=10819',
  '-DARDUINO_ARCH_STM32',
  '-DARDUINO_NUCLEO_L152RE',
  '-DSTM32L1xx',
  '-Wall',
  '-Wno-unused-variable',
  '-Wno-unused-but-set-variable',
  '-Wno-unused-function',
  '-Wno-format',
  '-fno-color-diagnostics',
  '-fdiagnostics-absolute-paths',
];

export function includeFlags(): string[] {
  return CORE_INCLUDE_DIRS.map((dir) => `-I${dir}`);
}

async function listFiles(dir: string, extensions: readonly string[]): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && extensions.includes(path.extname(entry.name)))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

async function hashCoreInputs(sources: readonly string[], headers: readonly string[]): Promise<string> {
  const hash = createHash('sha256');
  hash.update(JSON.stringify([CXX, CC, CORE_FLAGS, process.version]));
  for (const file of [...sources, ...headers]) {
    hash.update(file);
    hash.update(await readFile(file));
  }
  return hash.digest('hex');
}

async function readTextOrNull(file: string): Promise<string | null> {
  try {
    return await readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}

async function runLimited<T>(items: readonly T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await worker(item);
    }
  });
  await Promise.all(runners);
}

interface CompileJob {
  readonly source: string;
  readonly object: string;
}

async function compileCoreFile(job: CompileJob): Promise<void> {
  const isC = path.extname(job.source) === '.c';
  const args = [...(isC ? [] : ['-std=gnu++17']), ...CORE_FLAGS, ...includeFlags(), '-c', job.source, '-o', job.object];
  const result = await runProcess(isC ? CC : CXX, args);
  if (result.code !== 0) {
    throw new Error(`Simulator-Core konnte nicht gebaut werden (${path.basename(job.source)}):\n${result.output}`);
  }
}

export interface CoreBuildResult {
  readonly rebuilt: boolean;
  readonly ms: number;
}

/** Builds build/core/libsimcore.a unless it is up to date. */
export async function ensureCoreLibrary(): Promise<CoreBuildResult> {
  const started = Date.now();
  const sources = await listFiles(CORE_DIR, ['.cpp', '.c']);
  const headers = await listFiles(CORE_DIR, ['.h']);
  const hash = await hashCoreInputs(sources, headers);
  if ((await readTextOrNull(CORE_HASH_FILE)) === hash && (await exists(CORE_LIBRARY))) {
    return { rebuilt: false, ms: Date.now() - started };
  }

  await rm(CORE_BUILD_DIR, { recursive: true, force: true });
  await mkdir(CORE_BUILD_DIR, { recursive: true });
  const jobs: CompileJob[] = sources.map((source, index) => ({
    source,
    object: path.join(CORE_BUILD_DIR, `${index}_${path.basename(source)}.o`),
  }));
  await runLimited(jobs, Math.max(2, os.availableParallelism()), compileCoreFile);
  const archive = await runProcess('ar', ['rcs', CORE_LIBRARY, ...jobs.map((job) => job.object)]);
  if (archive.code !== 0) {
    throw new Error(`Simulator-Core konnte nicht gepackt werden:\n${archive.output}`);
  }
  await writeFile(CORE_HASH_FILE, hash);
  return { rebuilt: true, ms: Date.now() - started };
}

/** Fails with a helpful message when no usable compiler is installed. */
export async function checkCompiler(): Promise<void> {
  try {
    const result = await runProcess(CXX, ['--version']);
    if (result.code === 0 && /clang/i.test(result.output)) {
      return;
    }
  } catch {
    // handled below
  }
  throw new Error(
    `Der C++-Compiler "${CXX}" wurde nicht gefunden. Auf dem Mac installierst du ihn mit: xcode-select --install`,
  );
}
