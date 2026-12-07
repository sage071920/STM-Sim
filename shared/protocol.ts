// Messages between simulator core, server and browser.
import type { ButtonId, ModuleId, PinToken, PotId } from './board.ts';

// ---- core -> server -> browser (one JSON object per line on fd 3, forwarded unchanged) --------

/** Mode character per pin, index = pin number. */
export type PinModeChar =
  | '-' // never configured
  | 'i' // input, no pull
  | 'u' // input, pull-up
  | 'd' // input, pull-down
  | 'o' // output push-pull
  | 'q' // output open-drain
  | 'p' // timer PWM
  | 'f' // other alternate function (UART, ...)
  | 'a' // analog
  | 'x'; // DAC

export interface PortFrame {
  /** 16 mode characters, pin 0 first. */
  readonly m: string;
  /** Electrical level of each pin as a bit mask. */
  readonly l: number;
  /** Bit mask of open inputs (no pull resistor, nothing connected): their level is undefined. */
  readonly z: number;
  /** Share of time (0..255) each pin was driven high during the frame. */
  readonly b: readonly number[];
}

export interface FrameMessage {
  readonly t: 'f';
  /** Simulated time since reset in milliseconds. */
  readonly ms: number;
  readonly A: PortFrame;
  readonly B: PortFrame;
  readonly C: PortFrame;
  /** Brightness (0..255) per segment a..g,dp for [right digit, left digit]. */
  readonly seg: readonly [readonly number[], readonly number[]];
  /** Active PWM outputs: pin -> [frequency in Hz, duty 0..1]. */
  readonly pwm: Readonly<Record<string, readonly [number, number]>>;
  /** Stepper motor: rotor position in half steps and whether it lost steps. */
  readonly st?: { readonly pos: number; readonly stall: 0 | 1 };
}

export interface SerialMessage {
  readonly t: 'ser';
  /** Raw UART bytes, hex encoded. */
  readonly d: string;
}

export interface LcdMessage {
  readonly t: 'lcd';
  /** False until the controller was switched to 4-bit/2-line mode by init(). */
  readonly init: boolean;
  readonly on: boolean;
  readonly cur: boolean;
  readonly blink: boolean;
  /** Cursor position, -1 when outside the visible area. */
  readonly row: number;
  readonly col: number;
  /** Character codes of the 2 x 16 visible cells. */
  readonly rows: readonly [readonly number[], readonly number[]];
  /** 8 user-defined characters, 8 rows of 5 bits each. */
  readonly cg: readonly (readonly number[])[];
}

export interface WarnMessage {
  readonly t: 'warn';
  readonly code: string;
  readonly pin: string;
  readonly ms: number;
  readonly msg: string;
}

export interface BaudMessage {
  readonly t: 'baud';
  readonly v: number;
}

export interface TraceMessage {
  readonly t: 'tr';
  readonly pin: string;
  readonly v: number;
  readonly us: number;
}

export interface HelloMessage {
  readonly t: 'hello';
  readonly v: number;
}

export type CoreMessage =
  | FrameMessage
  | SerialMessage
  | LcdMessage
  | WarnMessage
  | BaudMessage
  | TraceMessage
  | HelloMessage;

// ---- state of the outside world (owned by the server) -----------------------------------------

export type GeneratorTarget = 'off' | PinToken;

export interface WorldState {
  /** DIP switch positions, index 0 = switch 1 (PB7). */
  readonly dip: readonly boolean[];
  readonly buttons: Readonly<Record<ButtonId, boolean>>;
  /** Voltage per analog source in millivolts. */
  readonly pots: Readonly<Record<PotId, number>>;
  readonly generator: { readonly target: GeneratorTarget; readonly hz: number };
  readonly modules: Readonly<Record<ModuleId, boolean>>;
  /** 1 = real time, smaller = slow motion. */
  readonly speed: number;
  readonly paused: boolean;
}

// ---- server -> browser ------------------------------------------------------------------------

export type Severity = 'error' | 'warning' | 'note';

export interface Diagnostic {
  /** Path relative to the project, or absolute for files outside of it. */
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly severity: Severity;
  readonly message: string;
}

export type RunPhase = 'idle' | 'compiling' | 'running' | 'crashed' | 'stopped';

export interface SketchStatus {
  readonly sketch: string | null;
  readonly phase: RunPhase;
  /** True while the compiler is running (the previous build may still be executing). */
  readonly building: boolean;
  /** True when the last build failed: the previous build is still running. */
  readonly buildFailed: boolean;
  readonly diagnostics: readonly Diagnostic[];
  /** Raw compiler output of the last build. */
  readonly buildOutput: string;
  readonly buildMs: number;
  /** Human readable reason when phase is 'crashed' or 'stopped'. */
  readonly exitReason: string | null;
  /** Increases with every (re)start of the sketch process. */
  readonly runId: number;
}

/** Result of building the sketch with the real PlatformIO toolchain. */
export interface CheckResult {
  readonly sketch: string;
  readonly ok: boolean;
  /** One line for the UI, e.g. memory usage or the reason of a failure. */
  readonly summary: string;
  readonly diagnostics: readonly Diagnostic[];
  readonly output: string;
}

export type ServerMessage =
  | { readonly type: 'hello'; readonly sketches: readonly string[]; readonly world: WorldState; readonly status: SketchStatus }
  | { readonly type: 'sketches'; readonly sketches: readonly string[] }
  | { readonly type: 'status'; readonly status: SketchStatus }
  | { readonly type: 'world'; readonly world: WorldState }
  | { readonly type: 'stdout'; readonly text: string }
  | { readonly type: 'check'; readonly result: CheckResult | null; readonly running: boolean }
  | { readonly type: 'error'; readonly message: string };

// ---- browser -> server ------------------------------------------------------------------------

export type ClientMessage =
  | { readonly type: 'dip'; readonly index: number; readonly on: boolean }
  | { readonly type: 'button'; readonly id: ButtonId; readonly pressed: boolean }
  | { readonly type: 'pot'; readonly id: PotId; readonly milliVolt: number }
  | { readonly type: 'generator'; readonly target: GeneratorTarget; readonly hz: number }
  | { readonly type: 'module'; readonly id: ModuleId; readonly attached: boolean }
  | { readonly type: 'serial'; readonly text: string }
  | { readonly type: 'speed'; readonly speed: number }
  | { readonly type: 'pause'; readonly paused: boolean }
  | { readonly type: 'reset' }
  | { readonly type: 'select'; readonly sketch: string }
  | { readonly type: 'create'; readonly name: string }
  | { readonly type: 'check' };

function isPortFrame(value: unknown): value is PortFrame {
  if (typeof value !== 'object' || value === null) return false;
  const port = value as Partial<Record<keyof PortFrame, unknown>>;
  return typeof port.m === 'string' && typeof port.l === 'number' && typeof port.z === 'number' && Array.isArray(port.b);
}

/** Structural check of a frame before it reaches the rendering code. */
export function isFrameMessage(value: unknown): value is FrameMessage {
  if (typeof value !== 'object' || value === null) return false;
  const frame = value as Partial<Record<keyof FrameMessage, unknown>>;
  const segments = frame.seg;
  return (
    frame.t === 'f' &&
    typeof frame.ms === 'number' &&
    isPortFrame(frame.A) &&
    isPortFrame(frame.B) &&
    isPortFrame(frame.C) &&
    Array.isArray(segments) &&
    segments.length === 2 &&
    segments.every((digit) => Array.isArray(digit)) &&
    typeof frame.pwm === 'object' &&
    frame.pwm !== null
  );
}

export function isCoreMessage(value: unknown): value is CoreMessage {
  return typeof value === 'object' && value !== null && typeof (value as { t?: unknown }).t === 'string';
}
