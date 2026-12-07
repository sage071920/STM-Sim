// Locations inside the project.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const PROJECT_ROOT = path.resolve(here, '..', '..');
export const SKETCHES_DIR = path.join(PROJECT_ROOT, 'sketches');
export const CORE_DIR = path.join(PROJECT_ROOT, 'sim', 'core');
export const BUILD_DIR = path.join(PROJECT_ROOT, 'build');
export const WEB_DIST_DIR = path.join(PROJECT_ROOT, 'web', 'dist');

export const CORE_INCLUDE_DIRS: readonly string[] = [
  path.join(CORE_DIR, 'include'),
  path.join(CORE_DIR, 'vendor', 'stm32duino'),
  path.join(CORE_DIR, 'libs', 'PortOut'),
  path.join(CORE_DIR, 'libs', 'PortIn'),
];

/** Path as shown to the user: relative to the project when possible. */
export function displayPath(file: string): string {
  const relative = path.relative(PROJECT_ROOT, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? file : relative;
}
