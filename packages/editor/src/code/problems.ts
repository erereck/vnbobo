/**
 * PROBLEMAS do Editor de Scripts (dono: L10): junta, por arquivo, os lints pt-BR do editor (`lint.ts`), os erros de
 * SINTAXE do leitor do CodeMirror e os do servidor (TS 7, sintaxe do Node, recusas do empacotador — `protocol.ts`),
 * sem repetir o mesmo problema na mesma linha. O lint pt-BR vence o erro do TS em inglês na MESMA linha quando os
 * dois falam da mesma coisa (`go.next()` = `script.navigate` × `TS2339`; `GotoSlide 5` colado do VBA = o lint ×
 * `TS1434` e o "erro de sintaxe" da linha). Puro.
 */
import { lintScript, type LintDiagnostic } from './lint.ts';
import type { ScriptDiagnostic } from './protocol.ts';
import { indexOf, lineCol } from './scan.ts';

export interface Problem {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly from: number;
  readonly to: number;
  readonly severity: 'error' | 'warning' | 'info';
  readonly code: string;
  readonly message: string;
  /** Origem: lint do editor, sintaxe, TS, empacotador. */
  readonly source: 'lint' | 'syntax' | 'ts' | 'bundler';
  readonly fix?: LintDiagnostic['fix'];
}

/** O "erro de sintaxe" (do CodeMirror ou do servidor) — coberto na linha em que o lint já explica o VBA colado. */
const SYNTAX = 'syntax';

/** Códigos do TS que um lint pt-BR do editor já explica na mesma linha (o lint fica, o TS sai). */
const COVERED_BY_LINT: Readonly<Record<string, readonly string[]>> = {
  // `GotoSlide 5` (VBA colado): o TS acusa a sintaxe (TS1434 "Unexpected keyword or identifier", TS1005…) e o nome
  'script.navigate': ['TS2339', 'TS2304', 'TS2551', 'TS2552', 'TS1434', 'TS1005', 'TS1128', 'TS1109', SYNTAX],
  'script.import': ['TS2307', 'TS2792', 'TS1543', 'TS2306'],
  'script.vba': ['TS1005', 'TS1128', 'TS1434', 'TS2304', 'TS1109', SYNTAX],
  'script.eval': [],
};

export interface FileProblemsInput {
  readonly file: string;
  readonly text: string;
  /** Erros de sintaxe do leitor do CodeMirror (índices). */
  readonly syntax?: readonly { from: number; to: number }[];
  /** Do servidor (TS 7 / sintaxe / empacotador) — todos os arquivos; este filtra os do arquivo. */
  readonly server?: readonly ScriptDiagnostic[];
}

/** Os problemas de UM arquivo, na ordem do texto. */
export function problemsOf(input: FileProblemsInput): Problem[] {
  const { file, text } = input;
  const out: Problem[] = [];
  const lints = lintScript(text, file);
  for (const d of lints) {
    const p = lineCol(text, d.from);
    out.push({
      file,
      line: p.line,
      column: p.column,
      from: d.from,
      to: d.to,
      severity: d.severity,
      code: d.code,
      message: d.message,
      source: 'lint',
      ...(d.fix ? { fix: d.fix } : {}),
    });
  }
  const lintLines = new Map<number, Set<string>>();
  for (const p of out) {
    const set = lintLines.get(p.line) ?? new Set<string>();
    for (const c of COVERED_BY_LINT[p.code] ?? []) set.add(c);
    lintLines.set(p.line, set);
  }
  const server = (input.server ?? []).filter((d) => d.file === file);
  const serverSyntax = server.find((d) => d.source === 'syntax');
  for (const s of input.syntax ?? []) {
    const p = lineCol(text, s.from);
    if (out.some((o) => o.line === p.line && o.source === 'syntax')) continue;
    if (lintLines.get(p.line)?.has(SYNTAX)) continue;
    out.push({
      file,
      line: p.line,
      column: p.column,
      from: s.from,
      to: s.to,
      severity: 'error',
      code: 'syntax',
      message: serverSyntax ? serverSyntax.message : 'erro de sintaxe (confira parênteses, chaves, vírgulas e aspas)',
      source: 'syntax',
    });
  }
  for (const d of server) {
    if (d.source === 'syntax' && (input.syntax?.length ?? 0) > 0) continue; // já está na linha certa (acima)
    if (d.line > 0 && lintLines.get(d.line)?.has(d.code)) continue;
    if (d.line > 0 && d.source === 'syntax' && lintLines.get(d.line)?.has(SYNTAX)) continue;
    const from = d.line > 0 ? indexOf(text, d.line, d.column || 1) : 0;
    const lineEnd = text.indexOf('\n', from);
    const to = d.line > 0 ? Math.max(from + 1, lineEnd < 0 ? text.length : lineEnd) : Math.min(text.length, 1);
    out.push({
      file,
      line: d.line,
      column: d.column,
      from,
      to,
      severity: d.severity,
      code: d.code,
      message: d.source === 'ts' ? `${d.code}: ${d.message}` : d.message,
      source: d.source,
    });
  }
  return out.sort((a, b) => a.line - b.line || a.column - b.column);
}

/** Problemas do servidor que não são de um arquivo (o módulo inteiro). */
export function looseProblems(server: readonly ScriptDiagnostic[]): Problem[] {
  return server
    .filter((d) => !d.file)
    .map((d) => ({
      file: '',
      line: 0,
      column: 0,
      from: 0,
      to: 0,
      severity: d.severity,
      code: d.code,
      message: d.message,
      source: d.source,
    }));
}
