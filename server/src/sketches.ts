// The user's sketch folders below sketches/.
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { SKETCHES_DIR } from './paths.ts';

const NAME_PATTERN = /^[A-Za-z0-9ÄÖÜäöüß][A-Za-z0-9ÄÖÜäöüß _.-]{0,63}$/;
const WATCHED_EXTENSIONS: readonly string[] = ['.cpp', '.cc', '.cxx', '.c', '.h', '.hpp'];

const NEW_SKETCH_TEMPLATE = `#include <Arduino.h>
#include <PortOut.h>
#include <PortIn.h>
#include <LCD.h>

void setup() {
  // einmal beim Start

}

void loop() {
  // immer wieder

}
`;

/** Letters, digits, space, underscore, dot and dash – nothing that could leave the folder. */
export function isValidSketchName(name: string): boolean {
  return NAME_PATTERN.test(name) && !name.includes('..') && !name.endsWith('.') && !name.endsWith(' ');
}

export function isSketchSource(file: string): boolean {
  return WATCHED_EXTENSIONS.includes(path.extname(file));
}

export async function listSketches(): Promise<string[]> {
  await mkdir(SKETCHES_DIR, { recursive: true });
  const entries = await readdir(SKETCHES_DIR, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && isValidSketchName(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b, 'de', { numeric: true }));
}

/** Folder of an existing sketch; null when the name is not one of the listed folders. */
export async function resolveSketchDir(name: string): Promise<string | null> {
  if (!isValidSketchName(name)) {
    return null;
  }
  const names = await listSketches();
  return names.includes(name) ? path.join(SKETCHES_DIR, name) : null;
}

export async function createSketch(name: string): Promise<string> {
  if (!isValidSketchName(name)) {
    throw new Error('Der Name darf nur Buchstaben, Ziffern, Leerzeichen, "_", "-" und "." enthalten.');
  }
  const dir = path.join(SKETCHES_DIR, name);
  // The file system does not distinguish upper and lower case.
  const taken = (await listSketches()).some((existing) => existing.toLowerCase() === name.toLowerCase());
  if (taken) {
    throw new Error(`Das Programm "${name}" gibt es schon.`);
  }
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'main.cpp'), NEW_SKETCH_TEMPLATE, { flag: 'wx' });
  return dir;
}

async function sourceFiles(sketchDir: string): Promise<string[]> {
  const entries = await readdir(sketchDir, { withFileTypes: true, recursive: true });
  return entries
    .filter((entry) => entry.isFile() && isSketchSource(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/** Fingerprint of all sources of a sketch; unchanged content means no rebuild is needed. */
export async function hashSketch(sketchDir: string): Promise<string> {
  const hash = createHash('sha256');
  for (const file of await sourceFiles(sketchDir)) {
    hash.update(path.relative(sketchDir, file));
    hash.update(await readFile(file));
  }
  return hash.digest('hex');
}

/** The sketch whose sources were saved last, or null when there is none. */
export async function mostRecentSketch(): Promise<string | null> {
  let best: { name: string; time: number } | null = null;
  for (const name of await listSketches()) {
    for (const file of await sourceFiles(path.join(SKETCHES_DIR, name))) {
      const time = (await stat(file)).mtimeMs;
      if (!best || time > best.time) {
        best = { name, time };
      }
    }
  }
  return best?.name ?? null;
}

/** Sketch name for a changed file below sketches/, or null. */
export function sketchOfFile(file: string): string | null {
  const relative = path.relative(SKETCHES_DIR, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  const [name] = relative.split(path.sep);
  return name && isValidSketchName(name) ? name : null;
}
