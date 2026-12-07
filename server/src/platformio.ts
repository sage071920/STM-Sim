// Bridge to the real toolchain: turns a sketch into a PlatformIO project for the
// NUCLEO-L152RE (to take to school) and builds it with PlatformIO as a cross-check that
// code which runs in the simulator also compiles for the board.
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Diagnostic } from '../../shared/protocol.ts';
import { loadConfig } from './config.ts';
import { parseCompilerOutput } from './diagnostics.ts';
import { BUILD_DIR, CORE_DIR, displayPath } from './paths.ts';
import { runProcess } from './process.ts';
import { resolveSketchDir } from './sketches.ts';

const PIO = process.env.STM_SIM_PIO ?? 'pio';
const CHECK_DIR = path.join(BUILD_DIR, 'pio-check');
const CHECK_TIMEOUT_MS = 15 * 60_000;

const GENERATED_MARKER = 'erzeugt von STM-Sim';
const LIBRARY_SOURCE = /\.(h|hpp|c|cpp)$/;

/** Same settings as the school project. */
const PLATFORMIO_INI = `; PlatformIO-Projekt für das NUCLEO-L152RE (${GENERATED_MARKER})
[env:nucleo_l152re]
platform = ststm32
board = nucleo_l152re
framework = arduino
upload_protocol = stlink

upload_flags =
    -c
    reset_config srst_only srst_nogate connect_assert_srst

build_flags = -Wl,-u,_printf_float
`;

export interface ExportResult {
  readonly dir: string;
  /** Human readable notes, e.g. a library that could not be added. */
  readonly notes: readonly string[];
}

async function isDirectory(dir: string): Promise<boolean> {
  try {
    return (await stat(dir)).isDirectory();
  } catch {
    return false;
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

/** Folder of the school's LCD library (the one that contains LCD.h), if configured. */
async function findSchoolLcdLibrary(): Promise<string | null> {
  const { schoolLibraries } = await loadConfig();
  if (!schoolLibraries || !(await isDirectory(schoolLibraries))) {
    return null;
  }
  for (const entry of await readdir(schoolLibraries, { withFileTypes: true })) {
    const candidate = path.join(schoolLibraries, entry.name);
    if (entry.isDirectory() && (await exists(path.join(candidate, 'LCD.h')))) {
      return candidate;
    }
  }
  return null;
}

function isHidden(file: string): boolean {
  return path.basename(file).startsWith('.');
}

/**
 * src/ of the target is replaced on every export. Refuse folders that contain sources but
 * were not written by STM-Sim, so that a mistyped path cannot wipe someone's project.
 */
async function assertSafeTarget(targetDir: string): Promise<void> {
  if (!(await exists(path.join(targetDir, 'src')))) {
    return;
  }
  let ini = '';
  try {
    ini = await readFile(path.join(targetDir, 'platformio.ini'), 'utf8');
  } catch {
    // no platformio.ini: not one of ours
  }
  if (!ini.includes(GENERATED_MARKER)) {
    throw new Error(
      `Der Zielordner ${displayPath(targetDir)} enthält schon einen src-Ordner, der nicht von STM-Sim stammt. ` +
        'Wähle einen anderen (leeren) Ordner.',
    );
  }
}

/** Copies only source files of a library – no build scripts or manifests from a shared folder. */
async function copyLibrarySources(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.isFile() && LIBRARY_SOURCE.test(entry.name)) {
      await cp(path.join(from, entry.name), path.join(to, entry.name));
    }
  }
}

async function usesLcd(sketchDir: string): Promise<boolean> {
  const entries = await readdir(sketchDir, { withFileTypes: true, recursive: true });
  for (const entry of entries) {
    if (!entry.isFile() || !/\.(cpp|h|hpp|cc|cxx)$/.test(entry.name)) continue;
    const text = await readFile(path.join(entry.parentPath, entry.name), 'utf8');
    if (/#\s*include\s*[<"]LCD\.h[>"]/.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * Writes a complete PlatformIO project: platformio.ini, the sketch in src/ and the
 * libraries in lib/ (PortOut/PortIn are the school's originals shipped with the simulator;
 * the LCD library is copied from the configured school project).
 */
export async function exportProject(sketchName: string, targetDir: string): Promise<ExportResult> {
  const sketchDir = await resolveSketchDir(sketchName);
  if (!sketchDir) {
    throw new Error(`Das Programm "${sketchName}" wurde nicht gefunden.`);
  }
  await assertSafeTarget(targetDir);
  const notes: string[] = [];
  const srcDir = path.join(targetDir, 'src');
  const libDir = path.join(targetDir, 'lib');
  await rm(srcDir, { recursive: true, force: true });
  await mkdir(srcDir, { recursive: true });
  await mkdir(libDir, { recursive: true });

  await writeFile(path.join(targetDir, 'platformio.ini'), PLATFORMIO_INI);
  await cp(sketchDir, srcDir, { recursive: true, filter: (source) => !isHidden(source) });
  for (const name of ['PortOut', 'PortIn']) {
    await cp(path.join(CORE_DIR, 'libs', name), path.join(libDir, name), { recursive: true });
  }

  const lcdLibrary = await findSchoolLcdLibrary();
  if (lcdLibrary) {
    await copyLibrarySources(lcdLibrary, path.join(libDir, path.basename(lcdLibrary)));
  } else if (await usesLcd(sketchDir)) {
    notes.push(
      'Die LCD-Bibliothek der Schule wurde nicht gefunden. Trage in stm-sim.config.json unter "schoolLibraries" den ' +
        'lib-Ordner eines Schulprojekts ein oder kopiere den Ordner mit LCD.h von Hand nach lib/.',
    );
  }
  return { dir: targetDir, notes };
}

export interface PlatformioCheck {
  readonly ok: boolean;
  readonly output: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly ms: number;
  /** "RAM: ..." and "Flash: ..." lines of a successful build. */
  readonly memory: readonly string[];
}

/** Maps a path inside the temporary PlatformIO project back to the sketch folder. */
function mapToSketch(sketchDir: string): (file: string) => string {
  const srcDir = path.join(CHECK_DIR, 'src');
  return (file) => {
    const absolute = path.isAbsolute(file) ? file : path.join(CHECK_DIR, file);
    const relative = path.relative(srcDir, absolute);
    return relative.startsWith('..') ? displayPath(absolute) : displayPath(path.join(sketchDir, relative));
  };
}

/** PlatformIO frames its upgrade and clean-up notices with lines of asterisks. */
export function stripNotices(output: string): string {
  return output.replace(/\*{20,}\n[\s\S]*?\n\*{20,}\n?/g, '').trim();
}

function failed(message: string, started: number): PlatformioCheck {
  return { ok: false, output: message, diagnostics: [], ms: Date.now() - started, memory: [] };
}

/** Builds the sketch with the real ARM toolchain. The first run takes a while (framework build). */
export async function checkWithPlatformio(sketchName: string): Promise<PlatformioCheck> {
  const started = Date.now();
  const sketchDir = await resolveSketchDir(sketchName);
  if (!sketchDir) {
    return failed(`Das Programm "${sketchName}" wurde nicht gefunden.`, started);
  }
  const exported = await exportProject(sketchName, CHECK_DIR);
  if (exported.notes.length > 0) {
    return failed(exported.notes.join('\n'), started);
  }
  let result;
  try {
    result = await runProcess(PIO, ['run', '--disable-auto-clean', '-d', CHECK_DIR], { timeoutMs: CHECK_TIMEOUT_MS });
  } catch {
    return failed('PlatformIO ("pio") wurde nicht gefunden. Installation: https://platformio.org/install/cli', started);
  }
  const output = stripNotices(result.output);
  return {
    ok: result.code === 0,
    output,
    diagnostics: parseCompilerOutput(output, mapToSketch(sketchDir)).filter((entry) => entry.severity !== 'note'),
    ms: Date.now() - started,
    memory: output.split('\n').filter((line) => /^(RAM|Flash):/.test(line)).map((line) => line.replace(/\s*\[[= ]*\]\s*/, ' ')),
  };
}
