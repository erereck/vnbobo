/**
 * Texto puro ⇄ trechos de FALA (`LineRun[]`) — o Modo Roteiro edita a fala como texto (dono: V03). Como a
 * `plain.ts` da Fala v0: a edição vira UMA troca contígua (`plainEdit`, sem partir par substituto) aplicada aos
 * trechos — a ênfase do que não mudou fica; o texto novo leva a ênfase do caractere antes do cursor. PURO.
 */
import type { LineRun } from '@vnbobo/format';
import { cleanLineRuns } from '../doc/commands/speech.ts';
import { plainEdit } from './plain.ts';

export function lineRunsText(runs: readonly LineRun[]): string {
  return runs.map((r) => r.text).join('');
}

/** Ênfase do trecho que contém o caractere `at` (o de antes do cursor; no começo, o 1º). */
function emphasisAt(runs: readonly LineRun[], at: number): Omit<LineRun, 'text'> {
  let pos = 0;
  let last: LineRun | undefined;
  for (const r of runs) {
    if (at > pos && at <= pos + r.text.length) {
      last = r;
      break;
    }
    pos += r.text.length;
    last ??= r;
  }
  if (!last) return {};
  const { text: _t, ...e } = last;
  void _t;
  return e;
}

/** Os trechos com o texto `next` no lugar do de agora (ênfase preservada fora da troca). */
export function applyPlainRuns(runs: readonly LineRun[], next: string): LineRun[] {
  const before = lineRunsText(runs);
  const edit = plainEdit(before, next);
  if (!edit) return cleanLineRuns(runs);
  const out: LineRun[] = [];
  let pos = 0;
  const emph = emphasisAt(runs, edit.start);
  let inserted = false;
  const insert = (): void => {
    if (inserted) return;
    inserted = true;
    if (edit.inserted) out.push({ ...emph, text: edit.inserted });
  };
  for (const r of runs) {
    const a = pos;
    const b = pos + r.text.length;
    pos = b;
    // parte antes da troca
    if (a < edit.start) out.push({ ...r, text: r.text.slice(0, Math.min(r.text.length, edit.start - a)) });
    if (b >= edit.start) insert();
    // parte depois da troca
    if (b > edit.end) out.push({ ...r, text: r.text.slice(Math.max(0, edit.end - a)) });
  }
  insert();
  return cleanLineRuns(out);
}
