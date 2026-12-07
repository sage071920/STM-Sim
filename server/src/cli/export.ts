// npm run export -- <programm> [zielordner]
// Erzeugt ein fertiges PlatformIO-Projekt (zum Mitnehmen in die Schule / zum Flashen).
import path from 'node:path';
import { errorMessage, log } from '../logger.ts';
import { PROJECT_ROOT, displayPath } from '../paths.ts';
import { exportProject } from '../platformio.ts';

async function main(): Promise<void> {
  const [name, target] = process.argv.slice(2);
  if (!name) {
    throw new Error('Aufruf: npm run export -- <programm> [zielordner]');
  }
  const dir = path.resolve(PROJECT_ROOT, target ?? path.join('export', name));
  const result = await exportProject(name, dir);
  log.info(`PlatformIO-Projekt geschrieben: ${displayPath(result.dir)}`);
  log.info('Öffne den Ordner in VS Code (PlatformIO) und lade das Programm mit "Upload" auf das Board.');
  for (const note of result.notes) {
    log.error(`Hinweis: ${note}`);
  }
}

main().catch((error: unknown) => {
  log.error(`Fehler: ${errorMessage(error)}`);
  process.exit(1);
});
