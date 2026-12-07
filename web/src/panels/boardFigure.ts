// Frame around the rendered board in the manner of a datasheet figure: corner marks,
// caption, simulated time and a notice when the program is not running normally.
import { formatNumber, h, setText } from '../lib/dom.ts';
import type { AppState } from '../lib/store.ts';
import { summarize } from './status.ts';

export interface BoardFigure {
  readonly element: HTMLElement;
  render(state: AppState): void;
  setSimulatedTime(ms: number): void;
}

export function buildBoardFigure(board: SVGSVGElement): BoardFigure {
  const time = h('span', { className: 'mono figure__time' }, '0,000 s');
  const notice = h('p', { className: 'figure__notice', role: 'status', hidden: true });
  const sketchName = h('span', { className: 'mono' }, '–');
  let shownMs = -1;

  const element = h(
    'figure',
    { className: 'figure' },
    h(
      'div',
      { className: 'figure__plate' },
      h('h1', { className: 'visually-hidden', id: 'board-heading', tabindex: -1 }, 'Simuliertes Board'),
      h('div', { className: 'figure__scroll' }, board),
      notice,
    ),
    h(
      'figcaption',
      { className: 'figure__caption' },
      h('span', { className: 'label' }, 'Abb. 1'),
      h('span', {}, 'Base-Shield V1.1 mit NUCLEO-L152RE · Programm ', sketchName),
      h('span', { className: 'figure__clock' }, h('span', { className: 'label' }, 'Simulierte Zeit'), time),
    ),
    h(
      'p',
      { className: 'figure__help' },
      'Bedienung: DIP-Schalter anklicken · Taster gedrückt halten (Umschalt+Klick rastet ein) · Potis ziehen oder mit den ',
      'Pfeiltasten drehen · Tab springt von Bauteil zu Bauteil.',
    ),
  );

  return {
    element,
    render(state: AppState): void {
      setText(sketchName, state.status?.sketch ?? '–');
      const summary = summarize(state);
      const show = summary.tone === 'error' || summary.tone === 'warn';
      notice.hidden = !show;
      notice.dataset.tone = summary.tone;
      setText(notice, show ? `${summary.label}: ${summary.detail}` : '');
      element.classList.toggle('is-stale', summary.tone === 'error');
    },
    setSimulatedTime(ms: number): void {
      const rounded = Math.floor(ms / 10);
      if (rounded !== shownMs) {
        shownMs = rounded;
        setText(time, `${formatNumber(ms / 1000, 2)} s`);
      }
    },
  };
}
