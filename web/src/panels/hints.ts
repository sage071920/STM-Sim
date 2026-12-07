// Hints from the simulator about typical mistakes (open input, missing pinMode, LCD not
// initialised, ...). On the real board these would simply "not work" without any message.
import type { WarnMessage } from '../../../shared/protocol.ts';
import { clear, formatNumber, h } from '../lib/dom.ts';

export interface HintsPanel {
  readonly element: HTMLElement;
  render(hints: readonly WarnMessage[]): void;
}

function hintItem(hint: WarnMessage): HTMLLIElement {
  return h(
    'li',
    { className: 'hint' },
    h('span', { className: 'hint__pin mono' }, hint.pin),
    h('p', { className: 'hint__text' }, hint.msg),
    h('span', { className: 'hint__time mono' }, `bei ${formatNumber(hint.ms / 1000, 2)} s`),
  );
}

export function buildHints(): HintsPanel {
  const list = h('ul', { className: 'hints__list' });
  const element = h(
    'section',
    { className: 'hints', 'aria-labelledby': 'hints-heading', 'aria-live': 'polite', hidden: true },
    h('h2', { className: 'hints__title label', id: 'hints-heading' }, 'Hinweise des Simulators'),
    list,
  );
  let rendered: readonly WarnMessage[] = [];

  return {
    element,
    render(hints: readonly WarnMessage[]): void {
      if (hints === rendered) return;
      rendered = hints;
      element.hidden = hints.length === 0;
      clear(list);
      for (const hint of hints) {
        list.append(hintItem(hint));
      }
    },
  };
}
