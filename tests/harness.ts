// Test harness: compiles a sketch given as source text and runs it headless in simulated
// time (no real waiting). Inputs are scripted at exact virtual times.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  CoreMessage,
  FrameMessage,
  LcdMessage,
  PortFrame,
  TraceMessage,
  WarnMessage,
} from '../shared/protocol.ts';
import { isCoreMessage } from '../shared/protocol.ts';
import { compileSketch } from '../server/src/compiler.ts';
import type { CompileResult } from '../server/src/compiler.ts';
import { BUILD_DIR } from '../server/src/paths.ts';

export interface SimOptions {
  /** Simulated run time in milliseconds. */
  readonly runMs: number;
  /** Length of one frame (brightness integration window) in milliseconds. Default 10. */
  readonly frameMs?: number;
  /** Timed inputs: [time in ms, command], e.g. [100, 'drv B0 1']. */
  readonly script?: readonly (readonly [number, string])[];
  /** State of the outside world at reset, e.g. ['drv C13 1', 'adc A0 1650']. */
  readonly init?: readonly string[];
  /** Pins whose every change is reported with an exact timestamp, e.g. ['A5']. */
  readonly trace?: readonly string[];
}

export interface SimRun {
  readonly frames: readonly FrameMessage[];
  readonly serial: string;
  readonly lcd: readonly LcdMessage[];
  readonly warnings: readonly WarnMessage[];
  readonly traces: readonly TraceMessage[];
  readonly stdout: string;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
}

const SKETCH_HEADER = '#include <Arduino.h>\n#include <PortOut.h>\n#include <PortIn.h>\n#include <LCD.h>\n';
const PROCESS_TIMEOUT_MS = 20_000;

/** Compiles source text as a sketch; identical sources share one build. */
export async function compileSource(source: string): Promise<CompileResult> {
  const hash = createHash('sha256').update(source).digest('hex').slice(0, 16);
  const dir = path.join(BUILD_DIR, 'tests', hash);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, 'main.cpp'), source);
  return compileSketch(dir, `test-${hash}`);
}

function decodeSerial(hexChunks: readonly string[]): string {
  return Buffer.from(hexChunks.join(''), 'hex').toString('utf8');
}

function parseLines(text: string): CoreMessage[] {
  const messages: CoreMessage[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    const value: unknown = JSON.parse(line);
    if (isCoreMessage(value)) {
      messages.push(value);
    }
  }
  return messages;
}

function collect(messages: readonly CoreMessage[], stdout: string, code: number | null, signal: NodeJS.Signals | null): SimRun {
  const serialChunks: string[] = [];
  const frames: FrameMessage[] = [];
  const lcd: LcdMessage[] = [];
  const warnings: WarnMessage[] = [];
  const traces: TraceMessage[] = [];
  for (const message of messages) {
    if (message.t === 'f') frames.push(message);
    else if (message.t === 'ser') serialChunks.push(message.d);
    else if (message.t === 'lcd') lcd.push(message);
    else if (message.t === 'warn') warnings.push(message);
    else if (message.t === 'tr') traces.push(message);
  }
  return { frames, serial: decodeSerial(serialChunks), lcd, warnings, traces, stdout, exitCode: code, signal };
}

export function runBinary(binary: string, options: SimOptions): Promise<SimRun> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    STM_SIM_PROTO: '1',
    STM_SIM_MODE: 'headless',
    STM_SIM_RUN_MS: String(options.runMs),
    STM_SIM_FRAME_MS: String(options.frameMs ?? 10),
    STM_SIM_SCRIPT: (options.script ?? []).map(([ms, command]) => `${ms} ${command}`).join(';'),
    STM_SIM_INIT: (options.init ?? []).join(';'),
    STM_SIM_TRACE: (options.trace ?? []).join(','),
  };
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [], { env, stdio: ['ignore', 'pipe', 'pipe', 'pipe', 'pipe'] });
    const protocol: Buffer[] = [];
    const stdout: Buffer[] = [];
    child.stdio[3]?.on('data', (chunk: Buffer) => protocol.push(chunk));
    child.stdout?.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr?.on('data', (chunk: Buffer) => stdout.push(chunk));
    const timer = setTimeout(() => child.kill('SIGKILL'), PROCESS_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      try {
        const messages = parseLines(Buffer.concat(protocol).toString('utf8'));
        resolve(collect(messages, Buffer.concat(stdout).toString('utf8'), code, signal));
      } catch (error) {
        reject(error);
      }
    });
  });
}

/** Compiles (with the usual includes in front) and runs a sketch. Throws on compile errors. */
export async function simulate(body: string, options: SimOptions): Promise<SimRun> {
  const build = await compileSource(SKETCH_HEADER + body);
  if (!build.ok) {
    throw new Error(`Sketch does not compile:\n${build.output}`);
  }
  return runBinary(build.binary, options);
}

// ---- helpers for assertions -------------------------------------------------------------------

export type PortName = 'A' | 'B' | 'C';

export function lastFrame(run: SimRun): FrameMessage {
  const frame = run.frames.at(-1);
  if (!frame) {
    throw new Error('simulation produced no frame');
  }
  return frame;
}

export function port(frame: FrameMessage, name: PortName): PortFrame {
  return frame[name];
}

/** Brightness 0..1 of a pin in a frame. */
export function brightness(frame: FrameMessage, name: PortName, pin: number): number {
  return (port(frame, name).b[pin] ?? 0) / 255;
}

/** Bit mask of pins that were driven high for more than half of the frame. */
export function drivenMask(frame: FrameMessage, name: PortName): number {
  return port(frame, name).b.reduce((mask, value, pin) => (value > 127 ? mask | (1 << pin) : mask), 0);
}

export function warningCodes(run: SimRun): string[] {
  return run.warnings.map((warning) => warning.code);
}

/** Text of an LCD line from character codes. */
export function lcdLine(message: LcdMessage, row: 0 | 1): string {
  return String.fromCharCode(...message.rows[row]);
}
