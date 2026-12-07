// Writes compile_commands.json so that clangd, CLion and the VS Code C/C++ extension know
// the exact flags and include paths of every sketch.
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { listSketchSources, sketchCompileArgs } from './compiler.ts';
import { PROJECT_ROOT, SKETCHES_DIR } from './paths.ts';
import { listSketches } from './sketches.ts';
import { CXX } from './toolchain.ts';

interface CompileCommand {
  readonly directory: string;
  readonly file: string;
  readonly arguments: readonly string[];
}

export async function writeCompileCommands(): Promise<void> {
  const commands: CompileCommand[] = [];
  for (const name of await listSketches()) {
    const dir = path.join(SKETCHES_DIR, name);
    for (const file of await listSketchSources(dir)) {
      commands.push({ directory: PROJECT_ROOT, file, arguments: [CXX, ...sketchCompileArgs(dir), '-c', file] });
    }
  }
  await writeFile(path.join(PROJECT_ROOT, 'compile_commands.json'), `${JSON.stringify(commands, null, 2)}\n`);
}
