// Compiles one sketch folder into a native executable linked against the simulator core.
import { mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import type { Diagnostic } from '../../shared/protocol.ts';
import { explainLinkerErrors, hasErrors, parseCompilerOutput } from './diagnostics.ts';
import { BUILD_DIR, displayPath } from './paths.ts';
import { runProcess } from './process.ts';
import { CORE_LIBRARY, CXX, SKETCH_FLAGS, includeFlags } from './toolchain.ts';

const SOURCE_EXTENSIONS: readonly string[] = ['.cpp', '.cc', '.cxx'];
const COMPILE_TIMEOUT_MS = 120_000;

export interface CompileResult {
  readonly ok: boolean;
  readonly binary: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly output: string;
  readonly ms: number;
}

/** All C++ sources of a sketch folder (sub-folders included), main.cpp first. */
export async function listSketchSources(sketchDir: string): Promise<string[]> {
  const entries = await readdir(sketchDir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && SOURCE_EXTENSIONS.includes(path.extname(entry.name)))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort((a, b) => Number(path.basename(b) === 'main.cpp') - Number(path.basename(a) === 'main.cpp') || a.localeCompare(b));
}

/** Arguments for compiling the given sources (also used for compile_commands.json). */
export function sketchCompileArgs(sketchDir: string): string[] {
  return [...SKETCH_FLAGS, ...includeFlags(), `-I${sketchDir}`];
}

export async function compileSketch(sketchDir: string, outputName: string): Promise<CompileResult> {
  const started = Date.now();
  const outputDir = path.join(BUILD_DIR, 'sketches', outputName);
  const binary = path.join(outputDir, 'sketch');
  const sources = await listSketchSources(sketchDir);
  const mainFile = displayPath(path.join(sketchDir, 'main.cpp'));

  if (sources.length === 0) {
    const diagnostic: Diagnostic = {
      file: mainFile,
      line: 1,
      column: 1,
      severity: 'error',
      message: 'In diesem Ordner liegt keine .cpp-Datei. Lege eine main.cpp mit setup() und loop() an.',
    };
    return { ok: false, binary, diagnostics: [diagnostic], output: diagnostic.message, ms: Date.now() - started };
  }

  await mkdir(outputDir, { recursive: true });
  const args = [...sketchCompileArgs(sketchDir), ...sources, CORE_LIBRARY, '-o', binary];
  const result = await runProcess(CXX, args, { timeoutMs: COMPILE_TIMEOUT_MS });
  const parsed = parseCompilerOutput(result.output, displayPath);
  const failed = result.code !== 0;
  const diagnostics = failed && !hasErrors(parsed) ? [...parsed, ...explainLinkerErrors(result.output, mainFile)] : parsed;
  return { ok: !failed, binary, diagnostics, output: result.output, ms: Date.now() - started };
}
