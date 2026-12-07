// One running sketch process and its pipes to the simulator core.
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import os from 'node:os';
import type { Readable, Writable } from 'node:stream';

const STOP_GRACE_MS = 300;
const BACKGROUND_PRIORITY = 10;

export interface ExitInfo {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
  /** True when stop() was called, i.e. the exit was requested by the server. */
  readonly requested: boolean;
}

export interface RunnerEvents {
  /** One JSON line from the core (frame, serial data, LCD, hint). */
  onCoreLine(line: string): void;
  /** Text the sketch wrote to stdout/stderr with its own printf. */
  onStdout(text: string): void;
  onExit(info: ExitInfo): void;
}

/** Splits a byte stream into lines, keeping an incomplete tail for the next chunk. */
export class LineSplitter {
  private tail = '';

  push(chunk: string): string[] {
    const parts = (this.tail + chunk).split('\n');
    this.tail = parts.pop() ?? '';
    return parts.filter((line) => line.length > 0);
  }
}

export class SketchProcess {
  private readonly child: ChildProcess;
  private readonly commandPipe: Writable | null;
  private stopRequested = false;
  private exited = false;

  constructor(binary: string, initCommands: readonly string[], events: RunnerEvents) {
    this.child = spawn(binary, [], {
      env: { ...process.env, STM_SIM_PROTO: '1', STM_SIM_MODE: 'realtime', STM_SIM_INIT: initCommands.join(';') },
      // 0 stdin (unused), 1 stdout, 2 stderr, 3 core -> server, 4 server -> core
      stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'],
    });
    this.commandPipe = (this.child.stdio[4] as Writable | null | undefined) ?? null;
    this.commandPipe?.on('error', () => undefined); // the process may already be gone

    const splitter = new LineSplitter();
    const protocol = (this.child.stdio[3] as Readable | null | undefined) ?? null;
    protocol?.setEncoding('utf8');
    protocol?.on('data', (chunk: string) => {
      for (const line of splitter.push(chunk)) {
        events.onCoreLine(line);
      }
    });
    this.child.stdout?.setEncoding('utf8');
    this.child.stderr?.setEncoding('utf8');
    this.child.stdout?.on('data', (text: string) => events.onStdout(text));
    this.child.stderr?.on('data', (text: string) => events.onStdout(text));

    this.child.on('error', () => this.finish(events, null, null));
    this.child.on('close', (code, signal) => this.finish(events, code, signal));
    this.lowerPriority();
  }

  private finish(events: RunnerEvents, code: number | null, signal: NodeJS.Signals | null): void {
    if (this.exited) return;
    this.exited = true;
    events.onExit({ code, signal, requested: this.stopRequested });
  }

  /** A sketch that spins in an empty loop must not make the machine sluggish. */
  private lowerPriority(): void {
    if (this.child.pid === undefined) return;
    try {
      os.setPriority(this.child.pid, BACKGROUND_PRIORITY);
    } catch {
      // not essential
    }
  }

  send(command: string): void {
    if (!this.exited && this.commandPipe?.writable) {
      this.commandPipe.write(`${command}\n`);
    }
  }

  get running(): boolean {
    return !this.exited;
  }

  /** Ends the process: closing the command pipe makes the core exit, SIGKILL as a fallback. */
  stop(): Promise<void> {
    this.stopRequested = true;
    if (this.exited) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.child.kill('SIGKILL'), STOP_GRACE_MS);
      this.child.once('close', () => {
        clearTimeout(timer);
        resolve();
      });
      this.commandPipe?.end();
      this.child.kill('SIGTERM');
    });
  }
}

const SIGNAL_REASONS: Readonly<Record<string, string>> = {
  SIGSEGV:
    'Speicherzugriffsfehler: Das Programm hat auf Speicher zugegriffen, der ihm nicht gehört – meist ein Array-Index ' +
    'außerhalb des Arrays oder ein ungültiger Zeiger. Auf dem Board wäre das ein HardFault (Programm bleibt stehen).',
  SIGBUS: 'Speicherzugriffsfehler (ungültige Adresse). Auf dem Board wäre das ein HardFault.',
  SIGFPE: 'Rechenfehler: Division durch null.',
  SIGABRT: 'Das Programm wurde abgebrochen (z. B. Zugriff außerhalb eines String-/Array-Bereichs).',
  SIGILL: 'Ungültige Anweisung – z. B. eine Funktion mit Rückgabetyp, die nichts zurückgibt.',
  SIGTRAP: 'Ungültige Anweisung – z. B. eine Funktion mit Rückgabetyp, die nichts zurückgibt.',
};

export function describeExit(info: ExitInfo): string {
  if (info.signal) {
    return SIGNAL_REASONS[info.signal] ?? `Das Programm wurde durch das Signal ${info.signal} beendet.`;
  }
  return `Das Programm hat sich beendet (Code ${info.code ?? '?'}). Ein Mikrocontroller-Programm läuft normalerweise endlos.`;
}
