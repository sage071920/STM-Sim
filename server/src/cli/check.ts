// npm run check -- <programm>   (ohne Namen: alle Programme)
// Übersetzt Sketches mit dem echten PlatformIO-Toolchain für das NUCLEO-L152RE.
import { errorMessage, log } from '../logger.ts';
import { checkWithPlatformio } from '../platformio.ts';
import { listSketches } from '../sketches.ts';

async function main(): Promise<number> {
  const requested = process.argv.slice(2);
  const names = requested.length > 0 ? requested : await listSketches();
  let failures = 0;
  for (const name of names) {
    const result = await checkWithPlatformio(name);
    const seconds = (result.ms / 1000).toFixed(1);
    if (result.ok) {
      log.info(`OK      ${name}  (${seconds} s)  ${result.memory.join('  ')}`);
    } else {
      failures++;
      log.error(`FEHLER  ${name}  (${seconds} s)`);
      const details = result.diagnostics.length > 0
        ? result.diagnostics.map((entry) => `  ${entry.file}:${entry.line}: ${entry.severity}: ${entry.message}`).join('\n')
        : result.output;
      log.error(details);
    }
  }
  return failures === 0 ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (error: unknown) => {
    log.error(`Fehler: ${errorMessage(error)}`);
    process.exit(1);
  },
);
