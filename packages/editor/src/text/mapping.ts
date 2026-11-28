/**
 * `TextBody` ↔ documento ProseMirror (docs/EDITOR.md §7). Puro (sem DOM): roda no Node nos testes de
 * propriedade sobre TODOS os corpos de texto dos jogos importados.
 *
 * Regra 4 (sem perda): `nodeToBody(bodyToNode(b), b)` = `normalizeRuns(b)` — identidade a menos da
 * fusão de trechos ADJACENTES de estilo idêntico (e dos trechos vazios que o render pula). Tudo o
 * que o editor não mostra (contorno, sombra, brilho, preenchimento, realce, `baseline`, `caps`,
 * `spacing`, `kern`, `lang`, `fontEa`… e campos que o formato ganhar) viaja INTEIRO nos atributos.
 */
import type { JSONContent } from '@tiptap/core';
import type { Node as PMNode, Schema } from '@tiptap/pm/model';
import type { Paragraph, Run, RunStyle, TextBody } from '@vnbobo/format';
import { deepEqual, normalizeParagraphRuns, runAttrs, styleOnly, type RunAttrs } from '../doc/commands/text.ts';
import {
  DEFAULT_RUN_STYLE,
  HARD_BREAK,
  NV_FIELD,
  NV_PARAGRAPH,
  NV_RUN,
  textSchema,
  type ParagraphProps,
} from './schema.ts';

const hasContent = (r: Run): boolean => r.text.length > 0 || r.field !== undefined;

function paragraphJSON(p: Paragraph): JSONContent {
  const { runs, ...props } = p;
  const norm = normalizeParagraphRuns(runs);
  if (!norm.some(hasContent)) {
    return { type: NV_PARAGRAPH, attrs: { props, phantom: norm[0] ?? null } };
  }
  const content: JSONContent[] = [];
  for (const r of norm) {
    if (r.field !== undefined) {
      content.push({ type: NV_FIELD, attrs: { run: r } });
      continue;
    }
    const marks = [{ type: NV_RUN, attrs: { style: runAttrs(r) } }];
    r.text.split('\n').forEach((t, i) => {
      if (i > 0) content.push({ type: HARD_BREAK, marks });
      if (t) content.push({ type: 'text', text: t, marks });
    });
  }
  return { type: NV_PARAGRAPH, attrs: { props, phantom: null }, content };
}

/** JSON do Tiptap de um corpo (pelo menos um parágrafo: o ProseMirror não tem documento vazio). */
export function bodyToJSON(body: TextBody): JSONContent {
  const paragraphs = body.paragraphs.length ? body.paragraphs.map(paragraphJSON) : [paragraphJSON({ runs: [] })];
  return { type: 'doc', content: paragraphs };
}

/** Documento ProseMirror de um corpo. */
export function bodyToNode(body: TextBody, schema: Schema = textSchema()): PMNode {
  return schema.nodeFromJSON(bodyToJSON(body));
}

/** Atributos (estilo + link) da marca `nvRun` de um nó; `undefined` sem marca. */
function markAttrs(node: PMNode): RunAttrs | undefined {
  for (const m of node.marks) if (m.type.name === NV_RUN) return (m.attrs['style'] as RunAttrs | null) ?? undefined;
  return undefined;
}

/** Estilo de referência de um parágrafo (o último trecho, senão o fim, senão o fantasma). */
function paragraphStyle(p: PMNode): RunStyle | undefined {
  let found: RunStyle | undefined;
  p.forEach((c) => {
    const s = c.type.name === NV_FIELD ? ((c.attrs['run'] as Run | null) ?? undefined) : markAttrs(c);
    if (s) found = s;
  });
  if (found) return styleOnly(found);
  const props = p.attrs['props'] as ParagraphProps | null;
  if (props?.endStyle) return props.endStyle;
  const phantom = p.attrs['phantom'] as Run | null;
  return phantom ? styleOnly(phantom) : undefined;
}

/**
 * Corpo a partir do documento do editor. Os campos do BLOCO (margens, âncora, autoajuste, papel…)
 * vêm de `base`; os parágrafos, do documento. Texto sem a marca `nvRun` (só se algo escapou do
 * plugin que a garante) recebe o estilo vizinho — o `RunStyle` é obrigatório no formato.
 */
export function nodeToBody(doc: PMNode, base: TextBody): TextBody {
  const blocks: PMNode[] = [];
  doc.forEach((p) => {
    if (p.type.name === NV_PARAGRAPH) blocks.push(p);
  });
  const fallback = (i: number, runs: readonly Run[]): RunStyle => {
    const last = runs[runs.length - 1];
    if (last) return styleOnly(last);
    const self = paragraphStyle(blocks[i] as PMNode);
    if (self) return self;
    for (let k = i - 1; k >= 0; k--) {
      const s = paragraphStyle(blocks[k] as PMNode);
      if (s) return s;
    }
    for (let k = i + 1; k < blocks.length; k++) {
      const s = paragraphStyle(blocks[k] as PMNode);
      if (s) return s;
    }
    return DEFAULT_RUN_STYLE;
  };
  const paragraphs = blocks.map((p, i): Paragraph => {
    const props = (p.attrs['props'] as ParagraphProps | null) ?? {};
    const runs: Run[] = [];
    const push = (attrs: RunAttrs, text: string): void => {
      const last = runs[runs.length - 1];
      if (last && last.field === undefined && deepEqual(runAttrs(last), attrs)) {
        runs[runs.length - 1] = { ...last, text: last.text + text };
      } else runs.push({ ...attrs, text });
    };
    p.forEach((c) => {
      if (c.isText) push(markAttrs(c) ?? fallback(i, runs), c.text ?? '');
      else if (c.type.name === HARD_BREAK) push(markAttrs(c) ?? fallback(i, runs), '\n');
      else if (c.type.name === NV_FIELD) {
        const run = c.attrs['run'] as Run | null;
        if (run) runs.push(run);
      }
    });
    if (!runs.length) {
      const phantom = p.attrs['phantom'] as Run | null;
      if (phantom) runs.push(phantom);
    }
    return { ...props, runs };
  });
  const single = paragraphs[0];
  const empty =
    base.paragraphs.length === 0 &&
    paragraphs.length === 1 &&
    single !== undefined &&
    single.runs.length === 0 &&
    deepEqual({ ...single, runs: undefined }, {});
  return { ...base, paragraphs: empty ? [] : paragraphs };
}

// ---------------------------------------------------------------------------
// Posições: caractere do runtime (FORMATO §7) ↔ posição do ProseMirror
// ---------------------------------------------------------------------------

/** Tamanho em caracteres de um nó inline (campo = o texto dele; quebra = 1). */
function inlineChars(n: PMNode): number {
  if (n.isText) return n.text?.length ?? 0;
  if (n.type.name === NV_FIELD) return (n.attrs['run'] as Run | null)?.text.length ?? 0;
  return 1;
}

/**
 * Posição do ProseMirror do caractere `offset` (deslocamento global do runtime: os parágrafos
 * somam o texto + 1). Dentro de um campo, cai no início dele; depois do fim, no fim do texto.
 */
export function charToPos(doc: PMNode, offset: number): number {
  let acc = 0;
  let start = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const p = doc.child(i);
    const len = textLength(p);
    if (offset <= acc + len) {
      let local = Math.max(0, offset - acc);
      let at = start + 1;
      for (let k = 0; k < p.childCount; k++) {
        const c = p.child(k);
        const chars = inlineChars(c);
        if (c.isText) {
          if (local <= chars) return at + local;
        } else if (local < chars || local === 0) return at;
        local -= chars;
        at += c.nodeSize;
      }
      return at;
    }
    acc += len + 1;
    start += p.nodeSize;
  }
  return Math.max(0, doc.content.size - 1);
}

function textLength(p: PMNode): number {
  let n = 0;
  p.forEach((c) => (n += inlineChars(c)));
  return n;
}

/** Caractere (deslocamento global do runtime) de uma posição do ProseMirror. */
export function posToChar(doc: PMNode, pos: number): number {
  let acc = 0;
  let start = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const p = doc.child(i);
    const end = start + p.nodeSize;
    if (pos < end) {
      if (pos <= start + 1) return acc;
      let at = start + 1;
      let chars = acc;
      for (let k = 0; k < p.childCount; k++) {
        const c = p.child(k);
        const cEnd = at + c.nodeSize;
        if (pos <= at) return chars;
        if (pos < cEnd) return chars + (c.isText ? pos - at : inlineChars(c));
        at = cEnd;
        chars += inlineChars(c);
      }
      return chars;
    }
    acc += textLength(p) + 1;
    start = end;
  }
  return Math.max(0, acc - 1);
}

/** Índice do parágrafo (filho do topo) que contém a posição (preso aos limites). */
export function paragraphIndexAt(doc: PMNode, pos: number): number {
  let start = 0;
  for (let i = 0; i < doc.childCount; i++) {
    start += doc.child(i).nodeSize;
    if (pos < start) return i;
  }
  return Math.max(0, doc.childCount - 1);
}

/** Posição logo DEPOIS da abertura (início do conteúdo) e antes do fechamento do parágrafo `i`. */
export function paragraphBounds(doc: PMNode, i: number): { from: number; to: number } {
  let start = 0;
  const n = Math.max(0, Math.min(i, doc.childCount - 1));
  for (let k = 0; k < n; k++) start += doc.child(k).nodeSize;
  const p = doc.child(n);
  return { from: start + 1, to: start + 1 + p.content.size };
}
