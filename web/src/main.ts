// UI entry point: builds the page, connects to the simulator and routes messages.
import '@fontsource/ibm-plex-sans-condensed/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-500.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/layout.css';
import './styles/board.css';
import './styles/panels.css';
import './styles/devices.css';

import { isFrameMessage } from '../../shared/protocol.ts';
import type { CoreMessage, ServerMessage } from '../../shared/protocol.ts';
import { buildBoard } from './board/board.ts';
import { buildDeviceTray } from './devices/tray.ts';
import { connect } from './lib/connection.ts';
import type { IncomingMessage } from './lib/connection.ts';
import { h } from './lib/dom.ts';
import { createStore } from './lib/store.ts';
import { initTheme } from './lib/theme.ts';
import { buildBoardFigure } from './panels/boardFigure.ts';
import { buildHints } from './panels/hints.ts';
import { buildPinMonitor } from './panels/pinMonitor.ts';
import { buildProblems } from './panels/problems.ts';
import { buildSerialMonitor } from './panels/serialMonitor.ts';
import { buildTopBar } from './panels/topBar.ts';

const root = document.getElementById('app');
if (!root) {
  throw new Error('#app fehlt');
}

const theme = initTheme();
const store = createStore();
const connection = connect({
  onMessage: handleMessage,
  onStateChange: (connected) => store.update({ connected }),
});
const send = connection.send;

const board = buildBoard(send);
const figure = buildBoardFigure(board.element);
const topBar = buildTopBar(send, theme);
const serial = buildSerialMonitor(send);
const problems = buildProblems(send);
const hints = buildHints();
const pins = buildPinMonitor();
const devices = buildDeviceTray(send);

root.append(
  topBar.element,
  h(
    'main',
    { className: 'workbench' },
    h('div', { className: 'workbench__stage' }, figure.element, hints.element, devices.element),
    h('aside', { className: 'workbench__instruments', 'aria-label': 'Messgeräte' }, problems.element, serial.element, pins.element),
  ),
);

store.subscribe((state, previous) => {
  topBar.render(state);
  problems.render(state);
  hints.render(state.hints);
  figure.render(state);
  serial.setBaud(state.baud);
  if (state.world && state.world !== previous.world) {
    board.setWorld(state.world);
    devices.setWorld(state.world);
  }
  if (state.lcd !== previous.lcd) {
    board.showLcd(state.lcd);
  }
});

/** A new run of the sketch starts with a clean bench. */
function resetRun(): void {
  board.reset();
  serial.clear();
  devices.reset();
  pins.reset();
  figure.setSimulatedTime(0);
  store.update({ lcd: null, hints: [], baud: null });
}

function handleServerMessage(message: ServerMessage): void {
  switch (message.type) {
    case 'hello':
      resetRun();
      store.update({ sketches: message.sketches, world: message.world, status: message.status, error: null });
      break;
    case 'sketches':
      store.update({ sketches: message.sketches });
      break;
    case 'status': {
      const previous = store.get().status;
      if (previous && previous.runId !== message.status.runId) {
        resetRun();
      }
      store.update({ status: message.status, error: null });
      break;
    }
    case 'world':
      store.update({ world: message.world });
      break;
    case 'stdout':
      serial.appendText(message.text);
      break;
    case 'error':
      store.update({ error: message.message });
      break;
    case 'check':
      store.update({ checkRunning: message.running, checkResult: message.result ?? store.get().checkResult });
      break;
    default:
      break;
  }
}

function handleCoreMessage(message: CoreMessage): void {
  switch (message.t) {
    case 'f':
      if (!isFrameMessage(message)) break;
      board.onFrame(message);
      devices.onFrame(message);
      pins.onFrame(message);
      figure.setSimulatedTime(message.ms);
      break;
    case 'ser':
      serial.appendHex(message.d);
      break;
    case 'lcd':
      store.update({ lcd: message });
      break;
    case 'warn':
      store.update({ hints: [...store.get().hints, message] });
      break;
    case 'baud':
      store.update({ baud: message.v });
      break;
    default:
      break;
  }
}

function handleMessage(message: IncomingMessage): void {
  if ('type' in message) {
    handleServerMessage(message);
  } else {
    handleCoreMessage(message);
  }
}

let lastTick = performance.now();
function animate(now: number): void {
  // Re-arm first: one failing frame must not freeze the whole display.
  requestAnimationFrame(animate);
  const elapsed = Math.min(100, now - lastTick);
  lastTick = now;
  try {
    board.tick(elapsed, now);
    devices.tick(elapsed);
    serial.flush();
    pins.flush(now);
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : String(error);
    store.update({ error: `Anzeigefehler: ${detail}` });
  }
}
requestAnimationFrame(animate);
