// Header: which program runs, in which state, and the run controls.
import type { ClientMessage } from '../../../shared/protocol.ts';
import { clear, h, setText } from '../lib/dom.ts';
import type { AppState } from '../lib/store.ts';
import type { Theme } from '../lib/theme.ts';
import { summarize } from './status.ts';

const SPEEDS: readonly { readonly value: number; readonly label: string; readonly title: string }[] = [
  { value: 1, label: '1×', title: 'Echtzeit' },
  { value: 0.25, label: '0,25×', title: 'Zeitlupe: viermal langsamer' },
  { value: 0.05, label: '0,05×', title: 'Starke Zeitlupe: macht Multiplexen und PWM sichtbar' },
];

export interface TopBar {
  readonly element: HTMLElement;
  render(state: AppState): void;
}

export function buildTopBar(send: (message: ClientMessage) => void, theme: Theme): TopBar {
  const select = h('select', { className: 'field sketch-select', id: 'sketch-select', name: 'sketch' });
  select.addEventListener('change', () => send({ type: 'select', sketch: select.value }));

  // "Neu": inline form instead of a dialog
  const nameInput = h('input', {
    className: 'field',
    type: 'text',
    name: 'sketch-name',
    placeholder: 'z. B. 02_Taster',
    maxlength: 64,
    autocomplete: 'off',
    'aria-label': 'Name des neuen Programms',
  });
  const newForm = h(
    'form',
    { className: 'new-sketch', hidden: true },
    nameInput,
    h('button', { className: 'btn', type: 'submit' }, 'Anlegen'),
  );
  const newButton = h('button', { className: 'btn btn--quiet', type: 'button', 'aria-expanded': 'false' }, '+ Neu');
  newButton.addEventListener('click', () => {
    newForm.hidden = !newForm.hidden;
    newButton.setAttribute('aria-expanded', String(!newForm.hidden));
    if (!newForm.hidden) nameInput.focus();
  });
  newForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (name) {
      send({ type: 'create', name });
      nameInput.value = '';
      newForm.hidden = true;
      newButton.setAttribute('aria-expanded', 'false');
    }
  });

  const statusLabel = h('span', { className: 'status-chip__label' });
  const statusChip = h('p', { className: 'status-chip', role: 'status' }, h('span', { className: 'status-chip__lamp', 'aria-hidden': 'true' }), statusLabel);

  const resetButton = h('button', { className: 'btn', type: 'button', title: 'Programm neu starten (wie der schwarze Reset-Taster)' }, 'Reset');
  resetButton.addEventListener('click', () => send({ type: 'reset' }));
  const pauseButton = h('button', { className: 'btn', type: 'button', 'aria-pressed': 'false' }, 'Pause');
  let paused = false;
  pauseButton.addEventListener('click', () => send({ type: 'pause', paused: !paused }));

  const speedButtons = SPEEDS.map((speed) => {
    const button = h('button', { type: 'button', title: speed.title, 'aria-pressed': 'false' }, speed.label);
    button.addEventListener('click', () => send({ type: 'speed', speed: speed.value }));
    return { speed: speed.value, button };
  });
  const speedGroup = h('div', { className: 'segmented', role: 'group', 'aria-label': 'Geschwindigkeit' }, ...speedButtons.map((entry) => entry.button));

  const themeButton = h('button', { className: 'btn btn--quiet', type: 'button' }, '');
  const showTheme = (): void => {
    const dark = document.documentElement.dataset.theme === 'dark';
    setText(themeButton, dark ? 'Hell' : 'Dunkel');
    themeButton.title = dark ? 'Zum hellen Design wechseln' : 'Zum dunklen Design wechseln';
  };
  themeButton.addEventListener('click', () => {
    theme.toggle();
    showTheme();
  });
  showTheme();

  const errorLine = h('p', { className: 'top-bar__error', role: 'alert', hidden: true });

  const element = h(
    'header',
    { className: 'top-bar' },
    h(
      'div',
      { className: 'brand' },
      h('p', { className: 'brand__mark' }, 'STM', h('span', { className: 'brand__dot', 'aria-hidden': 'true' }, '·'), 'SIM'),
      h('p', { className: 'brand__sub label' }, 'Nucleo-L152RE · Base-Shield V1.1'),
    ),
    h(
      'div',
      { className: 'top-bar__program' },
      h('label', { className: 'label', for: 'sketch-select' }, 'Programm'),
      h('div', { className: 'top-bar__row' }, select, newButton, newForm),
    ),
    statusChip,
    h(
      'div',
      { className: 'top-bar__controls', role: 'group', 'aria-label': 'Ablaufsteuerung' },
      resetButton,
      pauseButton,
      speedGroup,
      themeButton,
    ),
    errorLine,
  );

  let renderedSketches = '';

  return {
    element,
    render(state: AppState): void {
      const key = state.sketches.join('\n');
      if (key !== renderedSketches) {
        renderedSketches = key;
        clear(select);
        for (const name of state.sketches) {
          select.append(h('option', { value: name }, name));
        }
      }
      select.value = state.status?.sketch ?? '';
      select.disabled = !state.connected || state.sketches.length === 0;

      const summary = summarize(state);
      statusChip.dataset.tone = summary.tone;
      statusChip.title = summary.detail;
      setText(statusLabel, summary.label);

      paused = state.world?.paused ?? false;
      pauseButton.setAttribute('aria-pressed', String(paused));
      setText(pauseButton, paused ? 'Weiter' : 'Pause');
      const speed = state.world?.speed ?? 1;
      for (const entry of speedButtons) {
        entry.button.setAttribute('aria-pressed', String(Math.abs(entry.speed - speed) < 1e-6));
      }
      const running = state.connected && state.status?.sketch != null;
      resetButton.disabled = !running;
      pauseButton.disabled = !running;

      showTheme();

      errorLine.hidden = !state.error;
      setText(errorLine, state.error ?? '');
    },
  };
}
