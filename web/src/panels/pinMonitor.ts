// Pin monitor: mode and level of every pin of port A, B and C, laid out like a register
// (bit 15 on the left). Shows at a glance what pinMode/PortOut/PortIn really configured.
import { inputPins, pinRoles } from '../../../shared/board.ts';
import type { PinToken, PortLetter } from '../../../shared/board.ts';
import type { FrameMessage, PortFrame } from '../../../shared/protocol.ts';
import { h, setAttr, setText } from '../lib/dom.ts';

const PORTS: readonly PortLetter[] = ['A', 'B', 'C'];
const PIN_COUNT = 16;
const REFRESH_INTERVAL_MS = 100;
const TOGGLE_MIN_DUTY = 0.02;
const TOGGLE_MAX_DUTY = 0.98;

interface ModeInfo {
  readonly short: string;
  readonly text: string;
  readonly kind: 'none' | 'input' | 'output' | 'special';
}

const MODES: Readonly<Record<string, ModeInfo>> = {
  '-': { short: '·', text: 'nicht konfiguriert', kind: 'none' },
  i: { short: 'E', text: 'Eingang ohne Pull-Widerstand', kind: 'input' },
  u: { short: 'E↑', text: 'Eingang mit Pull-Up', kind: 'input' },
  d: { short: 'E↓', text: 'Eingang mit Pull-Down', kind: 'input' },
  o: { short: 'A', text: 'Ausgang', kind: 'output' },
  q: { short: 'A°', text: 'Ausgang (Open-Drain)', kind: 'output' },
  p: { short: '∿', text: 'PWM-Ausgang (Timer)', kind: 'special' },
  f: { short: 'F', text: 'Sonderfunktion (z. B. serielle Schnittstelle)', kind: 'special' },
  a: { short: '≈', text: 'Analog-Eingang', kind: 'special' },
  x: { short: 'DA', text: 'Analog-Ausgang (DAC)', kind: 'special' },
};

const UNKNOWN_MODE: ModeInfo = { short: '?', text: 'unbekannt', kind: 'none' };

/** State right after reset: nothing configured. */
const EMPTY_PORT: PortFrame = { m: '-'.repeat(PIN_COUNT), l: 0, z: 0, b: new Array<number>(PIN_COUNT).fill(0) };

interface Cell {
  readonly element: HTMLElement;
  readonly mode: HTMLElement;
  readonly level: HTMLElement;
  readonly role: string;
  readonly name: string;
  /** A switch or button sits on this pin, so an open input matters. */
  readonly hasInputSource: boolean;
}

function hex16(value: number): string {
  return `0x${value.toString(16).toUpperCase().padStart(4, '0')}`;
}

export interface PinMonitor {
  readonly element: HTMLElement;
  onFrame(frame: FrameMessage): void;
  reset(): void;
  /** Applies the latest frame to the page, at most ten times per second. */
  flush(nowMs: number): void;
}

export function buildPinMonitor(): PinMonitor {
  const roles = pinRoles();
  const sources = inputPins();
  const cells = new Map<PortLetter, Cell[]>();
  const summaries = new Map<PortLetter, HTMLElement>();
  const rows: HTMLElement[] = [];

  for (const port of PORTS) {
    const portCells: Cell[] = [];
    const strip = h('div', { className: 'pins__strip', role: 'list' });
    for (let pin = PIN_COUNT - 1; pin >= 0; pin--) {
      const name = `P${port}${pin}`;
      const token = `${port}${pin}` as PinToken;
      const role = roles.get(token) ?? '';
      const mode = h('span', { className: 'pin__mode' }, '·');
      const level = h('span', { className: 'pin__level' });
      const element = h('div', { className: 'pin', role: 'listitem', 'data-wired': role ? 'true' : 'false' },
        h('span', { className: 'pin__number mono' }, String(pin)), mode, level);
      strip.append(element);
      portCells[pin] = { element, mode, level, role, name, hasInputSource: sources.has(token) };
    }
    cells.set(port, portCells);
    const summary = h('span', { className: 'pins__value mono' }, '');
    summaries.set(port, summary);
    rows.push(h('div', { className: 'pins__port' }, h('div', { className: 'pins__name' }, h('span', { className: 'label' }, `Port ${port}`), summary), strip));
  }

  const element = h(
    'section',
    { className: 'panel pins', 'aria-labelledby': 'pins-heading' },
    h(
      'header',
      { className: 'panel__head' },
      h('h2', { className: 'panel__title', id: 'pins-heading' }, h('span', { className: 'panel__index mono' }, '03'), 'Pin-Monitor'),
    ),
    ...rows,
    h(
      'p',
      { className: 'pins__legend' },
      h('span', {}, 'E Eingang (↑ Pull-Up, ↓ Pull-Down)'),
      h('span', {}, 'A Ausgang'),
      h('span', {}, '∿ PWM'),
      h('span', {}, '≈ Analog'),
      h('span', {}, '~ wechselt schnell'),
      h('span', {}, '? offener Eingang'),
    ),
  );

  let latest: FrameMessage | null = null;
  let dirty = false;
  let lastRefresh = 0;

  const renderPort = (port: PortLetter, frame: PortFrame): void => {
    const portCells = cells.get(port) ?? [];
    for (let pin = 0; pin < PIN_COUNT; pin++) {
      const cell = portCells[pin];
      if (!cell) continue;
      const code = frame.m[pin] ?? '-';
      const info = MODES[code] ?? UNKNOWN_MODE;
      // Unconnected pins are open by nature; only flag those with a switch or button on them.
      const open = ((frame.z >> pin) & 1) === 1;
      const floating = open && cell.hasInputSource;
      const high = ((frame.l >> pin) & 1) === 1;
      const duty = (frame.b[pin] ?? 0) / 255;
      const idle = info.kind === 'none' || (open && !floating) || code === 'f';
      // A pin that switches faster than the eye can follow (multiplexing, PWM) has no single level.
      const toggling = !idle && !floating && info.kind !== 'input' && duty > TOGGLE_MIN_DUTY && duty < TOGGLE_MAX_DUTY;
      const state = idle ? 'none' : floating ? 'floating' : toggling ? 'toggling' : high || duty >= TOGGLE_MAX_DUTY ? 'high' : 'low';
      setText(cell.mode, info.short);
      setText(cell.level, idle ? '' : floating ? '?' : toggling ? '~' : state === 'high' ? '1' : '0');
      setAttr(cell.element, 'data-kind', info.kind);
      setAttr(cell.element, 'data-state', state);
      const levelText = open
        ? 'offen, Wert undefiniert'
        : toggling
          ? `wechselt schnell, ${Math.round(duty * 100)} % der Zeit High`
          : state === 'high'
            ? 'High'
            : 'Low';
      const title = `${cell.name}${cell.role ? ` (${cell.role})` : ''}: ${info.text}${info.kind === 'none' ? '' : `, ${levelText}`}`;
      setAttr(cell.element, 'title', title);
      setAttr(cell.element, 'aria-label', title);
    }
    const summary = summaries.get(port);
    if (summary) setText(summary, `Pegel ${hex16(frame.l)}`);
  };

  return {
    element,
    onFrame(frame: FrameMessage): void {
      latest = frame;
      dirty = true;
    },
    reset(): void {
      latest = null;
      dirty = false;
      for (const port of PORTS) {
        renderPort(port, EMPTY_PORT);
      }
    },
    flush(nowMs: number): void {
      if (!dirty || !latest || nowMs - lastRefresh < REFRESH_INTERVAL_MS) return;
      lastRefresh = nowMs;
      dirty = false;
      for (const port of PORTS) {
        renderPort(port, latest[port]);
      }
    },
  };
}
