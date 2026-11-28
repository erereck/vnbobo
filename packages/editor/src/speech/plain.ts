/**
 * Texto da FALA como texto PURO (a aba Fala da Fala v0 — docs/EDITOR.md §12.0): a caixa de texto da
 * aba mostra o corpo (`TextBody`) da caixa de fala como texto simples e devolve a edição como um
 * corpo novo que PRESERVA a formatação do que não mudou. PURO (sem DOM).
 *
 * - Texto puro = parágrafos separados por `\n`; a quebra de linha dentro do parágrafo (`\n` no
 *   trecho, Shift+Enter) também aparece como `\n` — na aba, Enter é a Nova Fala, então tudo o que a
 *   pessoa digita com Shift+Enter vira QUEBRA no parágrafo atual (nunca parágrafo novo).
 * - A edição vira UMA troca contígua (prefixo e sufixo comuns — o que a digitação entre dois
 *   despachos produz): trechos antes e depois mantêm estilo, `link` e campos; o texto novo leva o
 *   estilo do caractere ANTES do cursor (como o PowerPoint), sem `link`/campo; apagar através do fim
 *   de um parágrafo junta os dois (propriedades do 1º, estilo de fim do último).
 * - Posições = deslocamento global do runtime em unidades de código (cada fim de parágrafo conta 1 —
 *   o mesmo de `src/text/mapping.ts`), então o `TextRemap` devolvido remapeia os alvos de animação
 *   por parágrafo/caractere no MESMO `setTextBody` (docs/EDITOR.md §7 regra 6).
 */
import type { Paragraph, Run, RunStyle, TextBody } from '@vnbobo/format';
import { normalizeParagraphRuns, styleOnly, type TextRemap } from '../doc/commands/text.ts';

/** Estilo de quem não tem nenhum trecho nem estilo de fim (o mesmo padrão do texto novo do E09). */
export const FALLBACK_RUN_STYLE: RunStyle = Object.freeze({ font: 'Calibri', size: 18, color: '#000000' });

/** Fim de linha do sistema (CR LF, CR, U+2028, U+2029, VT) — vira quebra de linha. */
const LINE_BREAKS = new RegExp('\\r\\n?|[\\u2028\\u2029\\x0B]', 'g');
/** Controles fora a tabulação e a quebra de linha. */
const CONTROLS = new RegExp('[\\x00-\\x08\\x0C\\x0E-\\x1F\\x7F]', 'g');

/**
 * Texto como o formato aceita num trecho: quebras do sistema viram quebra de linha e os caracteres de
 * controle saem (a tabulação fica) — o mesmo do colar do texto no palco (E09).
 */
export function cleanPlainText(text: string): string {
  return text.replace(LINE_BREAKS, '\n').replace(CONTROLS, '');
}

/** Texto de um parágrafo (campos contam pelo texto deles). */
function paragraphPlain(p: Paragraph): string {
  let s = '';
  for (const r of p.runs) s += r.text;
  return s;
}

/** O corpo como texto puro (parágrafos separados por `\n`). */
export function bodyPlainText(body: TextBody | null | undefined): string {
  if (!body) return '';
  return body.paragraphs.map(paragraphPlain).join('\n');
}

/** 1º estilo do corpo: o do 1º trecho, senão o estilo de fim do 1º parágrafo que tiver. */
export function firstStyleOf(body: TextBody | null | undefined): RunStyle | null {
  for (const p of body?.paragraphs ?? []) {
    const r = p.runs[0];
    if (r) return styleOnly(r);
    if (p.endStyle) return p.endStyle;
  }
  return null;
}

const isHigh = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;

/** A troca contígua de `before` para `after`: `[start, end)` do antigo sai, `inserted` entra. */
export interface PlainEdit {
  start: number;
  end: number;
  inserted: string;
}

/** Prefixo e sufixo comuns (sem partir um par substituto — emoji fica inteiro de um lado só). */
export function plainEdit(before: string, after: string): PlainEdit | null {
  if (before === after) return null;
  let a = 0;
  const max = Math.min(before.length, after.length);
  while (a < max && before.charCodeAt(a) === after.charCodeAt(a)) a++;
  if (a > 0 && isHigh(before.charCodeAt(a - 1))) a--;
  let b = 0;
  while (
    b < before.length - a &&
    b < after.length - a &&
    before.charCodeAt(before.length - 1 - b) === after.charCodeAt(after.length - 1 - b)
  ) {
    b++;
  }
  if (b > 0 && isLow(before.charCodeAt(before.length - b))) b--;
  return { start: a, end: before.length - b, inserted: after.slice(a, after.length - b) };
}

/** Trechos de `runs` entre `[from, to)` (deslocamento dentro do parágrafo); campo partido vira texto. */
function sliceRuns(runs: readonly Run[], from: number, to: number): Run[] {
  const out: Run[] = [];
  let at = 0;
  for (const r of runs) {
    const len = r.text.length;
    const s = Math.max(from, at);
    const e = Math.min(to, at + len);
    if (e > s || (len === 0 && at >= from && at < to)) {
      if (s === at && e === at + len) out.push(r);
      else {
        const { field: _f, ...rest } = r;
        void _f;
        out.push({ ...rest, text: r.text.slice(s - at, e - at) });
      }
    }
    at += len;
  }
  return out;
}

/** Estilo do caractere logo antes de `offset` no parágrafo (no início: o do 1º trecho; vazio: o do fim). */
function styleBefore(p: Paragraph, offset: number): RunStyle | null {
  let at = 0;
  if (offset > 0) {
    for (const r of p.runs) {
      const len = r.text.length;
      if (len > 0 && offset - 1 >= at && offset - 1 < at + len) return styleOnly(r);
      at += len;
    }
  }
  const first = p.runs.find((r) => r.text.length > 0) ?? p.runs[0];
  if (first) return styleOnly(first);
  return p.endStyle ?? null;
}

/** Onde cai o deslocamento global `offset` (parágrafo e deslocamento dentro dele). */
function locate(starts: readonly number[], lengths: readonly number[], offset: number): { p: number; at: number } {
  for (let i = 0; i < starts.length; i++) {
    const s = starts[i] as number;
    if (offset <= s + (lengths[i] as number)) return { p: i, at: Math.max(0, offset - s) };
  }
  const last = starts.length - 1;
  return { p: Math.max(0, last), at: lengths[last] ?? 0 };
}

export interface PlainApplyResult {
  /** Corpo novo (a MESMA referência se o texto não mudou). */
  body: TextBody;
  /** Como as posições antigas caem no texto novo (`null` = nada mudou). */
  remap: TextRemap | null;
}

/**
 * O corpo com o texto puro `next` (a edição contígua aplicada aos trechos de `body`). `fallback` = o
 * estilo do texto novo quando o corpo não tem trecho nem estilo de fim (caixa sem texto nenhum).
 */
export function applyPlainText(
  body: TextBody,
  next: string,
  fallback: RunStyle = FALLBACK_RUN_STYLE,
): PlainApplyResult {
  const before = bodyPlainText(body);
  const edit = plainEdit(before, cleanPlainText(next));
  if (!edit) return { body, remap: null };
  const paragraphs: readonly Paragraph[] = body.paragraphs.length ? body.paragraphs : [{ runs: [] }];
  const starts: number[] = [];
  const lengths: number[] = [];
  let acc = 0;
  for (const p of paragraphs) {
    starts.push(acc);
    const len = paragraphPlain(p).length;
    lengths.push(len);
    acc += len + 1;
  }
  const s = locate(starts, lengths, edit.start);
  const e = locate(starts, lengths, edit.end);
  const ps = paragraphs[s.p] as Paragraph;
  const pe = paragraphs[e.p] as Paragraph;
  const style =
    styleBefore(ps, s.at) ??
    firstStyleOf(body) ??
    // corpo sem estilo nenhum: o padrão de quem chamou (o estilo da caixa do modelo)
    fallback;
  const left = sliceRuns(ps.runs, 0, s.at);
  const right = sliceRuns(pe.runs, e.at, Number.POSITIVE_INFINITY);
  const middle: Run[] = edit.inserted ? [{ ...style, text: edit.inserted }] : [];
  const runs = normalizeParagraphRuns([...left, ...middle, ...right]);
  const { runs: _r, endStyle: _e, ...props } = ps;
  void _r;
  void _e;
  const merged: Paragraph = { ...props, runs };
  const endStyle = pe.endStyle ?? (runs.length ? undefined : style);
  if (endStyle) merged.endStyle = endStyle;
  const out: TextBody = {
    ...body,
    paragraphs: [...paragraphs.slice(0, s.p), merged, ...paragraphs.slice(e.p + 1)],
  };
  const removed = edit.end - edit.start;
  const delta = edit.inserted.length - removed;
  const merges = e.p - s.p;
  const remap: TextRemap = {
    paragraph(old) {
      if (old < s.p) return { index: old, deleted: false };
      if (old > e.p) return { index: old - merges, deleted: false };
      // dentro da faixa juntada: o parágrafo inteiro saiu se começou e acabou dentro do apagado
      const from = starts[old] ?? 0;
      const to = from + (lengths[old] ?? 0);
      const gone = old !== s.p && old !== e.p ? true : from >= edit.start && to <= edit.end && to > from;
      return { index: s.p, deleted: gone };
    },
    char(old, side) {
      if (old < edit.start || (old === edit.start && side === 'end')) return { offset: old, deleted: false };
      if (old >= edit.end && !(old === edit.end && removed === 0 && side === 'end')) {
        return { offset: old + delta, deleted: false };
      }
      return { offset: side === 'start' ? edit.start + edit.inserted.length : edit.start, deleted: removed > 0 };
    },
  };
  return { body: out, remap };
}
