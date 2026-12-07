// Turns clang's text output into structured diagnostics for the UI.
import type { Diagnostic, Severity } from '../../shared/protocol.ts';

const DIAGNOSTIC_LINE = /^(.+?):(\d+):(\d+): (fatal error|error|warning|note): (.*)$/;

function toSeverity(kind: string): Severity {
  if (kind === 'warning') return 'warning';
  if (kind === 'note') return 'note';
  return 'error';
}

export type PathMapper = (absolutePath: string) => string;

/** Extracts `file:line:col: error: message` lines. Unknown lines are ignored. */
export function parseCompilerOutput(output: string, mapPath: PathMapper = (file) => file): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const line of output.split('\n')) {
    const match = DIAGNOSTIC_LINE.exec(line);
    if (!match) continue;
    const [, file, lineNumber, column, kind, message] = match;
    diagnostics.push({
      file: mapPath(file as string),
      line: Number(lineNumber),
      column: Number(column),
      severity: toSeverity(kind as string),
      message: message as string,
    });
  }
  return diagnostics;
}

/**
 * Linker errors carry no source position. The common beginner cases get a readable hint.
 */
export function explainLinkerErrors(output: string, mainFile: string): Diagnostic[] {
  const hints: Diagnostic[] = [];
  const missing = new Set<string>();
  for (const name of ['setup', 'loop']) {
    if (new RegExp(`"_?${name}\\(\\)"|_${name}\\b.*referenced from|"${name}\\(\\)"`).test(output)) {
      missing.add(name);
    }
  }
  for (const name of missing) {
    hints.push({
      file: mainFile,
      line: 1,
      column: 1,
      severity: 'error',
      message: `Die Funktion void ${name}() fehlt. Jedes Arduino-Programm braucht setup() und loop().`,
    });
  }
  if (hints.length === 0 && /Undefined symbols|undefined reference|duplicate symbol/.test(output)) {
    hints.push({
      file: mainFile,
      line: 1,
      column: 1,
      severity: 'error',
      message:
        'Linker-Fehler: Eine Funktion oder Variable wird benutzt, ist aber nirgends definiert (oder doppelt ' +
        'definiert). Details stehen in der Build-Ausgabe.',
    });
  }
  return hints;
}

export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((diagnostic) => diagnostic.severity === 'error');
}
