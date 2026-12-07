// Build result: compiler errors and warnings with file and line, plus the raw output.
import type { ClientMessage, Diagnostic, Severity } from '../../../shared/protocol.ts';
import { clear, h, setText } from '../lib/dom.ts';
import type { AppState } from '../lib/store.ts';
import { summarize } from './status.ts';

const SEVERITY_LABEL: Readonly<Record<Severity, string>> = {
  error: 'Fehler',
  warning: 'Warnung',
  note: 'Hinweis',
};

function diagnosticItem(diagnostic: Diagnostic): HTMLLIElement {
  return h(
    'li',
    { className: 'problem', 'data-severity': diagnostic.severity },
    h('span', { className: 'problem__badge label' }, SEVERITY_LABEL[diagnostic.severity]),
    h('span', { className: 'problem__where mono' }, `${diagnostic.file}:${diagnostic.line}`),
    h('span', { className: 'problem__text' }, diagnostic.message),
  );
}

function countText(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export interface ProblemsPanel {
  readonly element: HTMLElement;
  render(state: AppState): void;
}

export function buildProblems(send: (message: ClientMessage) => void): ProblemsPanel {
  const summaryLine = h('p', { className: 'problems__summary' });
  const detailLine = h('p', { className: 'problems__detail' });
  const list = h('ul', { className: 'problems__list' });
  const rawOutput = h('pre', { className: 'problems__raw mono' });
  const raw = h('details', { className: 'problems__details' }, h('summary', {}, 'Vollständige Compiler-Ausgabe'), rawOutput);

  // cross-check with the real toolchain
  const checkButton = h('button', { className: 'btn', type: 'button' }, 'Mit echtem Compiler prüfen');
  checkButton.title = 'Übersetzt das Programm zusätzlich mit PlatformIO für das echte NUCLEO-L152RE (ohne es zu flashen).';
  checkButton.addEventListener('click', () => send({ type: 'check' }));
  const checkSummary = h('p', { className: 'check__summary', role: 'status' });
  const checkList = h('ul', { className: 'problems__list' });
  const check = h('div', { className: 'check' }, checkButton, checkSummary, checkList);

  const element = h(
    'section',
    { className: 'panel problems', 'aria-labelledby': 'problems-heading' },
    h(
      'header',
      { className: 'panel__head' },
      h('h2', { className: 'panel__title', id: 'problems-heading' }, h('span', { className: 'panel__index mono' }, '01'), 'Programm'),
    ),
    summaryLine,
    detailLine,
    list,
    raw,
    check,
  );

  let renderedKey = '';
  let renderedCheck: unknown = null;

  const renderCheck = (state: AppState): void => {
    const sketch = state.status?.sketch ?? null;
    const result = state.checkResult && state.checkResult.sketch === sketch ? state.checkResult : null;
    checkButton.disabled = !state.connected || !sketch || state.checkRunning;
    setText(checkButton, state.checkRunning ? 'Echter Compiler läuft …' : 'Mit echtem Compiler prüfen');
    setText(checkSummary, state.checkRunning ? 'PlatformIO übersetzt für das NUCLEO-L152RE (beim ersten Mal dauert das etwas).' : (result?.summary ?? ''));
    checkSummary.hidden = !state.checkRunning && !result;
    check.dataset.result = state.checkRunning || !result ? 'none' : result.ok ? 'ok' : 'error';
    if (result === renderedCheck) return;
    renderedCheck = result;
    clear(checkList);
    for (const diagnostic of result?.diagnostics ?? []) {
      checkList.append(diagnosticItem(diagnostic));
    }
    checkList.hidden = (result?.diagnostics.length ?? 0) === 0;
  };

  return {
    element,
    render(state: AppState): void {
      renderCheck(state);
      const status = state.status;
      const summary = summarize(state);
      element.dataset.tone = summary.tone;

      const diagnostics = (status?.diagnostics ?? []).filter((diagnostic) => diagnostic.severity !== 'note');
      const errors = diagnostics.filter((diagnostic) => diagnostic.severity === 'error').length;
      const warnings = diagnostics.length - errors;
      const counts = status?.sketch
        ? ` · ${countText(errors, 'Fehler', 'Fehler')}, ${countText(warnings, 'Warnung', 'Warnungen')}` +
          (status.buildMs > 0 ? ` · übersetzt in ${status.buildMs} ms` : '')
        : '';
      setText(summaryLine, `${summary.label}${counts}`);
      setText(detailLine, summary.detail);
      detailLine.hidden = summary.detail === '' || summary.tone === 'ok';

      const key = JSON.stringify([status?.runId, status?.buildFailed, diagnostics, status?.buildOutput]);
      if (key === renderedKey) return;
      renderedKey = key;
      clear(list);
      for (const diagnostic of diagnostics) {
        list.append(diagnosticItem(diagnostic));
      }
      list.hidden = diagnostics.length === 0;
      const output = status?.buildOutput.trim() ?? '';
      setText(rawOutput, output);
      raw.hidden = output === '';
      raw.open = (status?.buildFailed ?? false) && errors === 0;
    },
  };
}
