// Entry point: `npm start`. Builds the simulator core if needed, serves the UI, watches the
// sketches and rebuilds/restarts the active one whenever it is saved.
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { startHttpServer } from './httpServer.ts';
import { writeCompileCommands } from './ideFiles.ts';
import { errorMessage, log } from './logger.ts';
import { Session } from './session.ts';
import { listSketches, mostRecentSketch } from './sketches.ts';
import { checkCompiler, ensureCoreLibrary } from './toolchain.ts';
import { watchSketches } from './watcher.ts';

const DEFAULT_PORT = 4152;

interface Options {
  readonly port: number;
  readonly open: boolean;
  readonly sketch: string | null;
}

function readOptions(): Options {
  const { values } = parseArgs({
    options: {
      port: { type: 'string' },
      'no-open': { type: 'boolean', default: false },
      sketch: { type: 'string' },
    },
  });
  const port = Number(values.port ?? process.env.STM_SIM_PORT ?? DEFAULT_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`Ungültiger Port: ${values.port}`);
  }
  return { port, open: !values['no-open'] && process.env.STM_SIM_NO_OPEN !== '1', sketch: values.sketch ?? null };
}

function openBrowser(url: string): void {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer' : 'xdg-open';
  const child = spawn(command, [url], { stdio: 'ignore', detached: true });
  child.on('error', () => log.info(`Öffne ${url} bitte selbst im Browser.`));
  child.unref();
}

async function prepareToolchain(): Promise<void> {
  await checkCompiler();
  log.info('[core] prüfe Simulator-Core …');
  const core = await ensureCoreLibrary();
  log.info(core.rebuilt ? `[core] neu gebaut in ${(core.ms / 1000).toFixed(1)} s` : '[core] aktuell');
}

async function main(): Promise<void> {
  const options = readOptions();
  await prepareToolchain();

  const session = new Session();
  await session.refreshSketches();
  await writeCompileCommands();

  const server = await startHttpServer(session, options.port);
  const url = `http://localhost:${server.port}`;
  log.info(`\nSTM-Sim läuft: ${url}`);
  log.info('Speichere eine Datei unter sketches/<name>/ – der Simulator baut und startet sie automatisch.\n');

  const watcher = watchSketches({
    onSketchSaved: (name) => {
      session.onSketchSaved(name).catch((error: unknown) => log.error(`[watch] ${errorMessage(error)}`));
    },
    onError: (error) => log.error(`[watch] ${errorMessage(error)}`),
    onSketchListChanged: () => {
      Promise.all([session.refreshSketches(), writeCompileCommands()]).catch((error: unknown) =>
        log.error(`[watch] ${errorMessage(error)}`),
      );
    },
  });

  const initial = options.sketch ?? (await mostRecentSketch()) ?? (await listSketches())[0] ?? null;
  if (initial) {
    await session.select(initial);
  } else {
    log.info('Noch kein Programm vorhanden: Lege sketches/<name>/main.cpp an oder nutze „Neu“ in der Oberfläche.');
  }
  if (options.open) {
    openBrowser(url);
  }

  let closing = false;
  const shutdown = (): void => {
    if (closing) return;
    closing = true;
    Promise.allSettled([watcher.close(), session.shutdown(), server.close()]).finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((error: unknown) => {
  const message = errorMessage(error);
  log.error(message.includes('EADDRINUSE')
    ? `Der Port ist schon belegt – läuft STM-Sim bereits? (anderer Port: npm start -- --port 4153)`
    : `Fehler: ${message}`);
  process.exit(1);
});

