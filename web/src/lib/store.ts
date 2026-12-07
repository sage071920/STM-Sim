// Application state of the UI. Updates are immutable; views subscribe to the slices they
// render. Frames are not stored here – they go straight to the board (60 per second).
import type { CheckResult, LcdMessage, SketchStatus, WarnMessage, WorldState } from '../../../shared/protocol.ts';

export interface AppState {
  readonly connected: boolean;
  readonly sketches: readonly string[];
  readonly status: SketchStatus | null;
  readonly world: WorldState | null;
  readonly lcd: LcdMessage | null;
  readonly hints: readonly WarnMessage[];
  readonly baud: number | null;
  readonly error: string | null;
  /** Cross-check with the real PlatformIO toolchain. */
  readonly checkRunning: boolean;
  readonly checkResult: CheckResult | null;
}

export type Listener = (state: AppState, previous: AppState) => void;

export interface Store {
  get(): AppState;
  update(patch: Partial<AppState>): void;
  subscribe(listener: Listener): void;
}

const INITIAL: AppState = {
  connected: false,
  sketches: [],
  status: null,
  world: null,
  lcd: null,
  hints: [],
  baud: null,
  error: null,
  checkRunning: false,
  checkResult: null,
};

export function createStore(): Store {
  let state = INITIAL;
  const listeners: Listener[] = [];
  return {
    get: () => state,
    update(patch: Partial<AppState>): void {
      const previous = state;
      state = { ...state, ...patch };
      for (const listener of listeners) {
        listener(state, previous);
      }
    },
    subscribe(listener: Listener): void {
      listeners.push(listener);
      listener(state, state);
    },
  };
}
