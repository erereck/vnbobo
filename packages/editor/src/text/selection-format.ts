/**
 * Formatação sobre a SELEÇÃO DE TEXTO do editor no lugar (ProseMirror): a mesma `RunStyleChange`/
 * `ParagraphChange` de `doc/commands/text.ts` (que formata a forma inteira) aplicada aos trechos da
 * seleção — o botão Negrito é UM só para os dois casos.
 *
 * Como no PowerPoint: cursor DENTRO de uma palavra = a palavra; cursor numa borda = o que for
 * digitado a seguir (`storedMarks`); parágrafo vazio = também o estilo de fim dele (para não se
 * perder ao sair); seleção que passa pelo fim de um parágrafo muda o estilo de fim dele.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { Paragraph, Run, RunStyle, TextLink } from '@vnbobo/format';
import {
  changeParagraph,
  changeRunStyle,
  deepEqual,
  styleOnly,
  type ParagraphChange,
  type RunAttrs,
  type RunStyleChange,
} from '../doc/commands/text.ts';
import { emptyParagraphStyle, paragraphStyleOf, runMark } from './plugins.ts';
import { DEFAULT_RUN_STYLE, inlineStyle, NV_FIELD, NV_PARAGRAPH, NV_RUN, type ParagraphProps } from './schema.ts';

/** Estado dos botões de Fonte/Parágrafo (`null` = misto ou nada selecionado). */
export interface TextFormatState {
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean | null;
  strike: boolean | null;
  font: string | null;
  size: number | null;
  color: string | null;
  highlight: string | null;
  align: NonNullable<Paragraph['align']> | null;
  bullet: 'none' | 'char' | 'autoNum' | null;
  /** `lineSpacing.pct` comum (1 = simples); `null` = misto ou em pt. */
  lineSpacing: number | null;
  /**
   * Link do trecho comum à seleção (o cursor dentro de um link = o link dele — "Editar Link…" do
   * E11); `null` = sem link ou links diferentes.
   */
  link: TextLink | null;
}

function common<T>(values: readonly T[]): T | null {
  if (!values.length) return null;
  const first = values[0] as T;
  return values.every((v) => v === first) ? first : null;
}

/** Link comum (por VALOR: trechos importados têm cópias iguais); `null` = sem link ou misto. */
function commonLink(links: readonly (TextLink | null)[]): TextLink | null {
  const first = links[0] ?? null;
  return first && links.every((l) => l === first || deepEqual(l, first)) ? first : null;
}

/** Estado a partir de estilos e parágrafos (forma inteira ou seleção). `styles` com `link` = trechos. */
export function formatStateOf(
  styles: readonly (RunStyle & { link?: TextLink })[],
  paragraphs: readonly Omit<Paragraph, 'runs'>[],
  link: TextLink | null = commonLink(styles.map((s) => s.link ?? null)),
): TextFormatState {
  return {
    link,
    bold: common(styles.map((s) => !!s.bold)),
    italic: common(styles.map((s) => !!s.italic)),
    underline: common(styles.map((s) => !!s.underline)),
    strike: common(styles.map((s) => !!s.strike)),
    font: common(styles.map((s) => s.font)),
    size: common(styles.map((s) => s.size)),
    color: common(styles.map((s) => s.color)),
    highlight: common(styles.map((s) => s.highlight ?? '')) || null,
    align: common(paragraphs.map((p) => p.align ?? 'l')),
    bullet: common(paragraphs.map((p) => p.bullet?.type ?? 'none')),
    lineSpacing: common(
      paragraphs.map((p) => (p.lineSpacing === undefined ? 1 : 'pct' in p.lineSpacing ? p.lineSpacing.pct : -1)),
    ),
  };
}

export function sameFormatState(a: TextFormatState | null, b: TextFormatState | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (Object.keys(a) as (keyof TextFormatState)[]).every((k) => a[k] === b[k]);
}

/** Parágrafos (nó e posição) tocados pela seleção. */
export function selectedParagraphs(state: EditorState): { node: PMNode; pos: number }[] {
  const { from, to } = state.selection;
  const out: { node: PMNode; pos: number }[] = [];
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === NV_PARAGRAPH) {
      out.push({ node, pos });
      return false;
    }
    return true;
  });
  if (!out.length) {
    const $from = state.selection.$from;
    if ($from.parent.type.name === NV_PARAGRAPH) out.push({ node: $from.parent, pos: $from.before() });
  }
  return out;
}

/** Estilo do texto no cursor (o que sairia digitando). */
export function cursorStyle(state: EditorState): RunStyle {
  const marks = state.storedMarks ?? state.selection.$from.marks();
  for (const m of marks) if (m.type.name === NV_RUN) return styleOnly(m.attrs['style'] as RunStyle);
  const parent = state.selection.$from.parent;
  return (parent.childCount === 0 ? emptyParagraphStyle(parent) : paragraphStyleOf(parent)) ?? DEFAULT_RUN_STYLE;
}

/** Estado dos botões para a seleção de texto. */
export function selectionFormatState(state: EditorState): TextFormatState {
  const { from, to, empty } = state.selection;
  const styles: RunStyle[] = [];
  if (empty) styles.push(cursorStyle(state));
  else {
    state.doc.nodesBetween(from, to, (node) => {
      if (node.isInline) {
        const s = inlineStyle(node);
        if (s) styles.push(s);
      }
      return true;
    });
    if (!styles.length) styles.push(cursorStyle(state));
  }
  const paragraphs = selectedParagraphs(state).map((p) => (p.node.attrs['props'] as ParagraphProps | null) ?? {});
  // o cursor dentro de um link = o link dele (o estilo do cursor não leva link: não se espalha)
  const link = empty ? linkAtCursor(state) : undefined;
  return link === undefined ? formatStateOf(styles, paragraphs) : formatStateOf(styles, paragraphs, link);
}

/** Link do trecho em que o cursor está (o da esquerda; no início do parágrafo, o da direita). */
function linkAtCursor(state: EditorState): TextLink | null {
  const $p = state.selection.$from;
  const node = $p.nodeBefore ?? $p.nodeAfter;
  if (!node) return null;
  const attrs =
    node.type.name === NV_FIELD
      ? (node.attrs['run'] as Run | null)
      : (node.marks.find((m) => m.type.name === NV_RUN)?.attrs['style'] as RunAttrs | undefined);
  return attrs?.link ?? null;
}

/** Texto do parágrafo com 1 caractere por posição (quebra = `\n`, campo = U+FFFC). */
function flatText(p: PMNode): string {
  let s = '';
  p.forEach((c) => {
    if (c.isText) s += c.text ?? '';
    else if (c.type.name === NV_FIELD) s += '￼';
    else s += '\n';
  });
  return s;
}

/** Palavra em volta do cursor (letras dos DOIS lados); `null` numa borda ou em branco. */
export function wordAround(state: EditorState): { from: number; to: number } | null {
  const $p = state.selection.$from;
  const p = $p.parent;
  if (p.type.name !== NV_PARAGRAPH) return null;
  const text = flatText(p);
  const at = $p.parentOffset;
  const isWord = (ch: string | undefined): boolean => ch !== undefined && /\S/u.test(ch);
  if (!isWord(text[at - 1]) || !isWord(text[at])) return null;
  let a = at;
  let b = at;
  while (a > 0 && isWord(text[a - 1])) a--;
  while (b < text.length && isWord(text[b])) b++;
  const base = $p.start();
  return { from: base + a, to: base + b };
}

/**
 * Transação que aplica a mudança de estilo à seleção (ou à palavra / ao que vier digitado). `null`
 * = nada a fazer.
 */
export function runChangeTransaction(state: EditorState, change: RunStyleChange): Transaction | null {
  const tr = state.tr;
  const schema = state.schema;
  const sel = state.selection;
  const range = sel.empty ? wordAround(state) : { from: sel.from, to: sel.to };
  if (range) {
    state.doc.nodesBetween(range.from, range.to, (node, pos) => {
      if (!node.isInline) return true;
      if (node.type.name === NV_FIELD) {
        const run = node.attrs['run'] as Run | null;
        if (run) {
          const next = changeRunStyle(run, change);
          if (next !== run) tr.setNodeMarkup(pos, undefined, { ...node.attrs, run: next });
        }
        return false;
      }
      let attrs: RunAttrs | undefined;
      for (const m of node.marks) if (m.type.name === NV_RUN) attrs = m.attrs['style'] as RunAttrs;
      const base = attrs ?? cursorStyle(state);
      const next = changeRunStyle(base, change);
      if (next !== base || !attrs) {
        const from = Math.max(pos, range.from);
        const to = Math.min(pos + node.nodeSize, range.to);
        tr.addMark(from, to, schema.marks[NV_RUN]!.create({ style: next }));
      }
      return false;
    });
  }
  // link é do trecho: nem o estilo de fim nem o "próximo a digitar" ganham link
  if (change.kind === 'link') return tr.docChanged ? tr : null;
  // estilo de fim: parágrafos vazios dentro da seleção, ou cujo fim a seleção atravessa
  let start = 0;
  state.doc.forEach((p) => {
    const pos = start;
    start += p.nodeSize;
    const end = pos + p.nodeSize - 1;
    const inside = sel.empty
      ? sel.from > pos && sel.from <= end && p.childCount === 0
      : sel.from <= end && sel.to >= end;
    if (!inside) return;
    const props = (p.attrs['props'] as ParagraphProps | null) ?? {};
    const current = props.endStyle ?? emptyParagraphStyle(p) ?? paragraphStyleOf(p);
    if (!current) return;
    const next = changeRunStyle(current, change);
    if (next !== props.endStyle) {
      tr.setNodeMarkup(tr.mapping.map(pos), undefined, { ...p.attrs, props: { ...props, endStyle: next } });
    }
  });
  if (sel.empty && !range) tr.setStoredMarks([runMark(schema, changeRunStyle(cursorStyle(state), change))]);
  return tr.docChanged || tr.storedMarksSet ? tr : null;
}

/** Transação que aplica a mudança de parágrafo aos parágrafos da seleção. */
export function paragraphChangeTransaction(state: EditorState, change: ParagraphChange): Transaction | null {
  const tr = state.tr;
  for (const { node, pos } of selectedParagraphs(state)) {
    const props = (node.attrs['props'] as ParagraphProps | null) ?? {};
    const next = changeParagraph(props, change);
    if (next !== props) tr.setNodeMarkup(pos, undefined, { ...node.attrs, props: next });
  }
  return tr.docChanged ? tr : null;
}
