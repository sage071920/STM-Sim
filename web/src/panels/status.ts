// One place that turns the technical run state into what the user reads.
import type { AppState } from '../lib/store.ts';

export type StatusTone = 'ok' | 'busy' | 'warn' | 'error' | 'idle';

export interface StatusSummary {
  readonly tone: StatusTone;
  readonly label: string;
  readonly detail: string;
}

export function summarize(state: AppState): StatusSummary {
  const status = state.status;
  if (!state.connected) {
    return {
      tone: 'error',
      label: 'Keine Verbindung',
      detail: 'Der Simulator-Server antwortet nicht. Läuft „npm start“ noch im Terminal?',
    };
  }
  if (!status?.sketch) {
    return { tone: 'idle', label: 'Kein Programm', detail: 'Lege mit „Neu“ ein Programm an oder speichere eine Datei unter sketches/.' };
  }
  if (status.building && status.phase !== 'running') {
    return { tone: 'busy', label: 'Kompiliert …', detail: 'Der Code wird übersetzt.' };
  }
  if (status.buildFailed) {
    return status.phase === 'running'
      ? { tone: 'warn', label: 'Fehler im Code', detail: 'Es läuft noch die letzte Version, die sich übersetzen ließ.' }
      : { tone: 'error', label: 'Fehler im Code', detail: 'Das Programm lässt sich nicht übersetzen – siehe Probleme.' };
  }
  if (status.phase === 'crashed') {
    return { tone: 'error', label: 'Abgestürzt', detail: status.exitReason ?? 'Das Programm wurde unerwartet beendet.' };
  }
  if (status.phase === 'running') {
    const paused = state.world?.paused ?? false;
    return paused
      ? { tone: 'warn', label: 'Pausiert', detail: 'Die simulierte Zeit steht.' }
      : { tone: 'ok', label: status.building ? 'Läuft · kompiliert …' : 'Läuft', detail: 'Das Programm wird ausgeführt.' };
  }
  return { tone: 'idle', label: 'Gestoppt', detail: '' };
}
