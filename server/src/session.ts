// The one simulation session of the server: which sketch is active, its build and run
// state, the outside world, and what a newly connected browser needs to catch up.
//
// Everything that changes the life cycle (select, build, start, stop) runs through one
// queue, so two overlapping requests (double reset, save during a restart, two browser
// tabs) can never leave a second sketch process running unnoticed.
import path from 'node:path';
import type { CheckResult, ClientMessage, ServerMessage, SketchStatus, WorldState } from '../../shared/protocol.ts';
import { compileSketch } from './compiler.ts';
import type { CompileResult } from './compiler.ts';
import { errorMessage, log } from './logger.ts';
import { displayPath } from './paths.ts';
import { checkWithPlatformio } from './platformio.ts';
import { SketchProcess, describeExit } from './runner.ts';
import type { ExitInfo } from './runner.ts';
import { createSketch, hashSketch, listSketches, resolveSketchDir } from './sketches.ts';
import { applyToWorld, defaultWorld, releaseAllButtons, worldCommands } from './world.ts';

const MAX_REPLAY_SERIAL_LINES = 400;
const MAX_REPLAY_STDOUT_CHARS = 16_000;

type Listener = (payload: string) => void;

/** What the core reported since the sketch started, replayed to browsers that connect later. */
interface RunCache {
  frame: string | null;
  lcd: string | null;
  baud: string | null;
  warnings: string[];
  serial: string[];
  stdout: string;
}

function emptyCache(): RunCache {
  return { frame: null, lcd: null, baud: null, warnings: [], serial: [], stdout: '' };
}

function initialStatus(): SketchStatus {
  return {
    sketch: null,
    phase: 'idle',
    building: false,
    buildFailed: false,
    diagnostics: [],
    buildOutput: '',
    buildMs: 0,
    exitReason: null,
    runId: 0,
  };
}

/** Type tag of a core line without parsing the whole JSON. */
function coreLineKind(line: string): string {
  const match = /^\{"t":"([a-z]+)"/.exec(line);
  return match?.[1] ?? '';
}

export class Session {
  private status: SketchStatus = initialStatus();
  private world: WorldState = defaultWorld();
  private sketches: readonly string[] = [];
  private process: SketchProcess | null = null;
  private cache: RunCache = emptyCache();
  private readonly listeners = new Set<Listener>();

  private queue: Promise<void> = Promise.resolve();
  private builtHash: string | null = null;
  private lastBuild: CompileResult | null = null;
  private checking = false;
  private lastCheck: CheckResult | null = null;

  // ---- subscriptions --------------------------------------------------------------------------

  /** Registers a browser connection and sends it the current state. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(JSON.stringify(this.helloMessage()));
    for (const line of this.replayLines()) {
      listener(line);
    }
    if (this.cache.stdout) {
      listener(JSON.stringify({ type: 'stdout', text: this.cache.stdout } satisfies ServerMessage));
    }
    listener(JSON.stringify({ type: 'check', running: this.checking, result: this.lastCheck } satisfies ServerMessage));
    return () => this.listeners.delete(listener);
  }

  private helloMessage(): ServerMessage {
    return { type: 'hello', sketches: this.sketches, world: this.world, status: this.status };
  }

  private replayLines(): string[] {
    const { baud, lcd, frame, warnings, serial } = this.cache;
    return [baud, lcd, ...warnings, ...serial, frame].filter((line): line is string => line !== null);
  }

  private broadcastRaw(payload: string): void {
    for (const listener of this.listeners) {
      listener(payload);
    }
  }

  private broadcast(message: ServerMessage): void {
    this.broadcastRaw(JSON.stringify(message));
  }

  private setStatus(patch: Partial<SketchStatus>): void {
    this.status = { ...this.status, ...patch };
    this.broadcast({ type: 'status', status: this.status });
  }

  // ---- life cycle queue -----------------------------------------------------------------------

  /** Runs a life-cycle step after all previously requested ones have finished. */
  private enqueue(step: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(step).catch((error: unknown) => {
      log.error(`[session] ${errorMessage(error)}`);
      this.broadcast({ type: 'error', message: errorMessage(error) });
    });
    return this.queue;
  }

  get activeSketch(): string | null {
    return this.status.sketch;
  }

  refreshSketches(): Promise<void> {
    return this.enqueue(async () => {
      this.sketches = await listSketches();
      this.broadcast({ type: 'sketches', sketches: this.sketches });
      const active = this.status.sketch;
      if (active && !this.sketches.includes(active)) {
        await this.closeActiveSketch();
      }
    });
  }

  /** Makes a sketch the active one and builds it. */
  select(name: string): Promise<void> {
    return this.enqueue(() => this.selectNow(name));
  }

  /** Called by the file watcher. Follows the sketch that was saved last. */
  onSketchSaved(name: string): Promise<void> {
    return this.enqueue(() => (this.status.sketch === name ? this.buildNow() : this.selectNow(name)));
  }

  shutdown(): Promise<void> {
    return this.enqueue(() => this.stopProcess());
  }

  // ---- steps (only called from inside the queue) ------------------------------------------------

  private async selectNow(name: string): Promise<void> {
    const dir = await resolveSketchDir(name);
    if (!dir) {
      this.broadcast({ type: 'error', message: `Das Programm "${name}" wurde nicht gefunden.` });
      return;
    }
    if (this.status.sketch !== name) {
      await this.stopProcess();
      this.forgetBuild();
      // A new run id makes every browser clear what the previous sketch left on the board.
      this.setStatus({ ...initialStatus(), sketch: name, runId: this.status.runId + 1 });
    }
    await this.buildNow();
  }

  /** The active sketch folder was deleted or renamed. */
  private async closeActiveSketch(): Promise<void> {
    await this.stopProcess();
    this.forgetBuild();
    this.setStatus({ ...initialStatus(), runId: this.status.runId + 1 });
  }

  private forgetBuild(): void {
    this.builtHash = null;
    this.lastBuild = null;
    this.cache = emptyCache();
  }

  private async buildNow(): Promise<void> {
    const name = this.status.sketch;
    const dir = name ? await resolveSketchDir(name) : null;
    if (!name || !dir) {
      return;
    }
    const hash = await hashSketch(dir);
    if (hash === this.builtHash && this.process?.running && !this.status.buildFailed) {
      return; // saved without changes
    }
    const running = this.process?.running ?? false;
    this.setStatus({ building: true, phase: running ? this.status.phase : 'compiling' });
    log.info(`[build] start ${displayPath(dir)}`);
    let result: CompileResult;
    try {
      result = await compileSketch(dir, name);
    } catch (error: unknown) {
      this.setStatus({ building: false, phase: this.process?.running ? 'running' : 'stopped' });
      throw error;
    }
    this.reportBuild(name, result);
    if (!result.ok) {
      this.setStatus({
        building: false,
        phase: this.process?.running ? 'running' : 'stopped',
        buildFailed: true,
        diagnostics: result.diagnostics,
        buildOutput: result.output,
        buildMs: result.ms,
      });
      return;
    }
    this.builtHash = hash;
    this.lastBuild = result;
    await this.startNow(result, false);
  }

  private reportBuild(name: string, result: CompileResult): void {
    if (result.output.trim()) {
      log.info(result.output.trimEnd());
    }
    const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
    const warnings = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'warning').length;
    const verdict = result.ok ? 'ok' : 'fehlgeschlagen';
    log.info(`[build] ende ${name}: ${verdict}, ${errors} Fehler, ${warnings} Warnungen, ${result.ms} ms`);
  }

  /**
   * Starts a build from the beginning. `keepFailure` is set when the reset button restarts
   * the last good build while the current source does not compile: the errors stay visible.
   */
  private async startNow(result: CompileResult, keepFailure: boolean): Promise<void> {
    await this.stopProcess();
    this.cache = emptyCache();
    this.world = releaseAllButtons(this.world);
    this.broadcast({ type: 'world', world: this.world });
    const runId = this.status.runId + 1;
    const build = keepFailure
      ? {}
      : { buildFailed: false, diagnostics: result.diagnostics, buildOutput: result.output, buildMs: result.ms };
    this.setStatus({ ...build, phase: 'running', building: false, exitReason: null, runId });
    this.process = new SketchProcess(result.binary, worldCommands(this.world), {
      onCoreLine: (line) => this.onCoreLine(runId, line),
      onStdout: (text) => this.onStdout(runId, text),
      onExit: (info) => this.onExit(runId, info),
    });
  }

  private async stopProcess(): Promise<void> {
    const current = this.process;
    this.process = null;
    await current?.stop();
  }

  /** Reset button: run the last successful build again from the start. */
  private async restartNow(): Promise<void> {
    if (this.lastBuild) {
      await this.startNow(this.lastBuild, this.status.buildFailed);
    } else {
      await this.buildNow();
    }
  }

  private async createNow(rawName: string): Promise<void> {
    const name = rawName.trim();
    const dir = await createSketch(name);
    log.info(`[sketch] neu: ${displayPath(path.join(dir, 'main.cpp'))}`);
    this.sketches = await listSketches();
    this.broadcast({ type: 'sketches', sketches: this.sketches });
    await this.selectNow(name);
  }

  // ---- events from the sketch process ---------------------------------------------------------

  private onCoreLine(runId: number, line: string): void {
    if (runId !== this.status.runId) return;
    switch (coreLineKind(line)) {
      case 'f': this.cache.frame = line; break;
      case 'lcd': this.cache.lcd = line; break;
      case 'baud': this.cache.baud = line; break;
      case 'warn': this.cache.warnings.push(line); break;
      case 'ser':
        this.cache.serial.push(line);
        if (this.cache.serial.length > MAX_REPLAY_SERIAL_LINES) {
          this.cache.serial.splice(0, this.cache.serial.length - MAX_REPLAY_SERIAL_LINES);
        }
        break;
      default: break;
    }
    this.broadcastRaw(line);
  }

  private onStdout(runId: number, text: string): void {
    if (runId !== this.status.runId) return;
    this.cache.stdout = (this.cache.stdout + text).slice(-MAX_REPLAY_STDOUT_CHARS);
    this.broadcast({ type: 'stdout', text });
  }

  private onExit(runId: number, info: ExitInfo): void {
    if (runId !== this.status.runId || info.requested) return;
    const reason = describeExit(info);
    log.info(`[run] ${this.status.sketch ?? ''} beendet: ${reason}`);
    this.setStatus({ phase: 'crashed', exitReason: reason });
  }

  // ---- messages from the browser --------------------------------------------------------------

  async handle(message: ClientMessage): Promise<void> {
    const change = applyToWorld(this.world, message);
    if (change) {
      this.world = change.world;
      for (const command of change.commands) {
        this.process?.send(command);
      }
      this.broadcast({ type: 'world', world: this.world });
      return;
    }
    switch (message.type) {
      case 'serial':
        this.process?.send(`rx ${Buffer.from(message.text, 'utf8').toString('hex')}`);
        break;
      case 'reset':
        await this.enqueue(() => this.restartNow());
        break;
      case 'select':
        await this.select(message.sketch);
        break;
      case 'create':
        await this.enqueue(() => this.createNow(message.name));
        break;
      case 'check':
        await this.crossCheck();
        break;
      default:
        break;
    }
  }

  /** Builds the active sketch with the real PlatformIO toolchain and reports the result. */
  private async crossCheck(): Promise<void> {
    const name = this.status.sketch;
    if (!name || this.checking) return;
    this.checking = true;
    this.broadcast({ type: 'check', running: true, result: null });
    try {
      const check = await checkWithPlatformio(name);
      const summary = check.ok
        ? `Übersetzt für das echte Board in ${(check.ms / 1000).toFixed(1)} s. ${check.memory.join(' · ')}`
        : check.diagnostics.length > 0
          ? 'Der echte Compiler meldet Fehler.'
          : (check.output.split('\n').at(-1) ?? 'Fehlgeschlagen.');
      log.info(`[check] ${name}: ${check.ok ? 'ok' : 'fehlgeschlagen'}`);
      this.lastCheck = { sketch: name, ok: check.ok, summary, diagnostics: check.diagnostics, output: check.output };
    } catch (error: unknown) {
      this.lastCheck = { sketch: name, ok: false, summary: errorMessage(error), diagnostics: [], output: '' };
    } finally {
      this.checking = false;
    }
    this.broadcast({ type: 'check', running: false, result: this.lastCheck });
  }
}
