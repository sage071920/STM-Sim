// Watches sketches/ and reports which sketch was saved. Editors save in different ways
// (in place, via temp file + rename, autosave bursts), so events are collected per sketch
// and reported once after a short quiet period.
import chokidar from 'chokidar';
import type { FSWatcher } from 'chokidar';
import { SKETCHES_DIR } from './paths.ts';
import { isSketchSource, sketchOfFile } from './sketches.ts';

const QUIET_PERIOD_MS = 120;

export interface WatcherEvents {
  onSketchSaved(name: string): void;
  onSketchListChanged(): void;
  onError(error: unknown): void;
}

export function watchSketches(events: WatcherEvents): FSWatcher {
  const timers = new Map<string, NodeJS.Timeout>();

  const schedule = (key: string, action: () => void): void => {
    const existing = timers.get(key);
    if (existing) clearTimeout(existing);
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        action();
      }, QUIET_PERIOD_MS),
    );
  };

  const onFile = (file: string): void => {
    const name = sketchOfFile(file);
    if (name && isSketchSource(file)) {
      schedule(`sketch:${name}`, () => events.onSketchSaved(name));
    }
  };
  const onDirectory = (): void => schedule('list', events.onSketchListChanged);

  const watcher = chokidar.watch(SKETCHES_DIR, { ignoreInitial: true, depth: 4 });
  watcher.on('add', onFile).on('change', onFile).on('addDir', onDirectory).on('unlinkDir', onDirectory);
  // Without a listener an 'error' event (e.g. too many open files) would end the server.
  watcher.on('error', (error) => events.onError(error));
  return watcher;
}
