/**
 * Plugins do editor de texto (docs/EDITOR.md §7):
 *
 * - **estilo garantido**: o `RunStyle` é OBRIGATÓRIO no formato — todo texto/quebra sem a marca
 *   `nvRun` (digitado num parágrafo vazio, colado, arrastado, quebra inserida) recebe o estilo do
 *   vizinho da esquerda (como no PowerPoint), senão o da direita, senão o `endStyle`/fantasma do
 *   parágrafo, senão o do parágrafo vizinho. Sem link: o link não se espalha para texto novo.
 * - **parágrafo vazio**: o `endStyle` é atributo do parágrafo; entrar nele aplica as `storedMarks`
 *   (o que se digita sai com o estilo dele) e um parágrafo que FICOU vazio por edição ganha o
 *   `endStyle` do texto que estava lá (senão a linha vazia teria altura zero no jogo).
 * - **marcadores**: o símbolo/número de cada parágrafo como decoração (não editável), com a mesma
 *   numeração do render.
 *
 * Transações de SINCRONIA (`SYNC_META`: recarregar do `TextBody`) não passam pelos ajustes.
 */
import { Extension } from '@tiptap/core';
import type { Mark, Node as PMNode, Schema } from '@tiptap/pm/model';
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import type { Run, RunStyle } from '@vnbobo/format';
import { styleOnly } from '../doc/commands/text.ts';
import { autoNumberText, runCssText, type TextCssContext } from './css.ts';
import { DEFAULT_RUN_STYLE, inlineStyle, NV_FIELD, NV_PARAGRAPH, NV_RUN, type ParagraphProps } from './schema.ts';

/** Meta das transações que recarregam o documento do `TextBody` (não são edição do usuário). */
export const SYNC_META = 'nvSync';

export const ENSURE_KEY = new PluginKey('nvEnsureStyle');
export const BULLETS_KEY = new PluginKey('nvBullets');

/** Marca `nvRun` com um estilo (sem link). */
export function runMark(schema: Schema, style: RunStyle): Mark {
  return schema.marks[NV_RUN]!.create({ style: styleOnly(style) });
}

/** Estilo de referência de um parágrafo: o último trecho, senão o fim, senão o fantasma. */
export function paragraphStyleOf(p: PMNode): RunStyle | undefined {
  let found: RunStyle | undefined;
  p.forEach((c) => {
    const s = inlineStyle(c);
    if (s) found = s;
  });
  if (found) return styleOnly(found);
  const props = p.attrs['props'] as ParagraphProps | null;
  if (props?.endStyle) return props.endStyle;
  const phantom = p.attrs['phantom'] as Run | null;
  return phantom ? styleOnly(phantom) : undefined;
}

/** Estilo do fim de um parágrafo vazio (o que se digita nele). */
export function emptyParagraphStyle(p: PMNode): RunStyle | undefined {
  const props = p.attrs['props'] as ParagraphProps | null;
  const phantom = p.attrs['phantom'] as Run | null;
  return props?.endStyle ?? (phantom ? styleOnly(phantom) : undefined);
}

function nearbyStyle(doc: PMNode, index: number): RunStyle {
  for (let k = index; k >= 0; k--) {
    const s = paragraphStyleOf(doc.child(k));
    if (s) return s;
  }
  for (let k = index + 1; k < doc.childCount; k++) {
    const s = paragraphStyleOf(doc.child(k));
    if (s) return s;
  }
  return DEFAULT_RUN_STYLE;
}

/** Intervalos (no documento NOVO) tocados pelas transações. */
function touchedRanges(trs: readonly Transaction[]): [number, number][] {
  const out: [number, number][] = [];
  trs.forEach((tr, i) => {
    tr.mapping.maps.forEach((map, k) => {
      map.forEach((_a, _b, from, to) => {
        // leva o intervalo até o documento final (mapas seguintes da mesma e das outras transações)
        let f = from;
        let t = to;
        for (let j = k + 1; j < tr.mapping.maps.length; j++) {
          f = tr.mapping.maps[j]!.map(f, -1);
          t = tr.mapping.maps[j]!.map(t, 1);
        }
        for (let q = i + 1; q < trs.length; q++) {
          f = trs[q]!.mapping.map(f, -1);
          t = trs[q]!.mapping.map(t, 1);
        }
        out.push([f, t]);
      });
    });
  });
  return out;
}

/** Ajustes depois de cada edição (ver o topo do arquivo). */
function ensureStyle(trs: readonly Transaction[], oldState: EditorState, state: EditorState): Transaction | null {
  if (trs.some((t) => t.getMeta(SYNC_META))) return null;
  const docChanged = trs.some((t) => t.docChanged);
  const tr = state.tr;
  const schema = state.schema;
  if (docChanged) {
    const touched = touchedRanges(trs);
    let start = 0;
    state.doc.forEach((p, _o, i) => {
      const pStart = start;
      start += p.nodeSize;
      if (p.type.name !== NV_PARAGRAPH) return;
      // 1. inline sem marca: estilo do vizinho
      let left: RunStyle | undefined;
      const orphans: [number, number][] = [];
      let firstRight: RunStyle | undefined;
      p.forEach((c, off) => {
        const s = inlineStyle(c);
        if (s) {
          const st = styleOnly(s);
          for (const [from, to] of orphans.splice(0)) tr.addMark(from, to, runMark(schema, st));
          left = st;
          firstRight ??= st;
          return;
        }
        const from = pStart + 1 + off;
        const to = from + c.nodeSize;
        if (left) tr.addMark(from, to, runMark(schema, left));
        else orphans.push([from, to]);
      });
      if (orphans.length) {
        const st = firstRight ?? emptyParagraphStyle(p) ?? nearbyStyle(state.doc, i);
        for (const [from, to] of orphans) tr.addMark(from, to, runMark(schema, st));
      }
      // 2. parágrafo que ficou vazio por esta edição, sem estilo de fim: o do texto que estava lá
      if (p.childCount === 0 && !emptyParagraphStyle(p)) {
        const end = pStart + p.nodeSize;
        if (touched.some(([f, t]) => f <= end && t >= pStart)) {
          const old = i < oldState.doc.childCount ? paragraphStyleOf(oldState.doc.child(i)) : undefined;
          const style = old ?? nearbyStyle(state.doc, i);
          const props = (p.attrs['props'] as ParagraphProps | null) ?? {};
          tr.setNodeMarkup(pStart, undefined, { ...p.attrs, props: { ...props, endStyle: style } });
        }
      }
    });
  }
  // 3. cursor num parágrafo vazio: as storedMarks são o estilo dele
  const sel = (tr.docChanged ? tr : state).selection;
  if (sel.empty && !tr.storedMarks && !state.storedMarks) {
    const parent = sel.$from.parent;
    if (parent.type.name === NV_PARAGRAPH && parent.childCount === 0) {
      const st = emptyParagraphStyle(parent);
      if (st) tr.setStoredMarks([runMark(schema, st)]);
    }
  }
  return tr.docChanged || tr.storedMarksSet ? tr : null;
}

function bulletDecorations(doc: PMNode, ctx: TextCssContext): DecorationSet {
  const decos: Decoration[] = [];
  const counters: number[] = [];
  let start = 0;
  doc.forEach((p) => {
    const pos = start;
    start += p.nodeSize;
    const props = (p.attrs['props'] as ParagraphProps | null) ?? {};
    const level = props.level ?? 0;
    const b = props.bullet;
    let label = '';
    if (b?.type === 'autoNum') {
      const startAt = b.startAt ?? 1;
      counters[level] = counters[level] === undefined ? startAt : (counters[level] as number) + 1;
      counters.length = level + 1;
      label = autoNumberText(b.scheme, counters[level] as number);
    } else {
      counters.length = Math.min(counters.length, level);
      if (b?.type === 'char') label = b.char;
    }
    if (!label || !b || b.type === 'none') return;
    const base = (p.firstChild && inlineStyle(p.firstChild)) ?? emptyParagraphStyle(p) ?? DEFAULT_RUN_STYLE;
    const style: RunStyle = {
      ...styleOnly(base),
      font: b.font ?? base.font,
      color: b.color ?? base.color,
      size: base.size * (b.size ?? 1),
    };
    delete style.underline;
    delete style.strike;
    const indent = props.indent ?? 0;
    decos.push(
      Decoration.widget(
        pos + 1,
        (view) => {
          const span = view.dom.ownerDocument.createElement('span');
          span.className = 'nv-ebu';
          span.contentEditable = 'false';
          // `text-indent: 0` (W18, correção final — avancado-07): o span `inline-block` HERDAVA o `text-indent` do
          // parágrafo e, com o recuo deslocado (negativo), o glifo saía `-indent` à esquerda da própria caixa — fora
          // da caixa de texto. Assim o marcador fica na margem da 1ª linha e o texto começa `-indent` depois
          span.setAttribute(
            'style',
            `${runCssText(style, ctx)}; display: inline-block; white-space: pre; text-indent: 0`,
          );
          if (indent < 0) span.style.minWidth = `${-indent}px`;
          span.textContent = indent < 0 ? label : `${label} `;
          return span;
        },
        { side: -1, ignoreSelection: true, key: `bu:${label}:${JSON.stringify(style)}:${indent}` },
      ),
    );
  });
  return DecorationSet.create(doc, decos);
}

/** O parágrafo desenha um marcador/número (o widget `nv-ebu` de `bulletDecorations`)? */
export function drawsBullet(p: PMNode): boolean {
  const b = ((p.attrs['props'] as ParagraphProps | null) ?? {}).bullet;
  return !!b && (b.type === 'autoNum' || (b.type === 'char' && !!b.char));
}

/** O marcador (`.nv-ebu`) DESTE editor que contém o nó do DOM (`null` = fora de marcador). */
function bulletAround(view: EditorView, node: Node | null): Element | null {
  const el = node ? (node.nodeType === 1 ? (node as Element) : node.parentElement) : null;
  const hit = el?.closest('.nv-ebu') ?? null;
  return hit && view.dom.contains(hit) ? hit : null;
}

/**
 * W18 (avancado-03): o cursor do DOM DENTRO de um marcador (o widget não editável do começo do parágrafo: o Home do
 * navegador, o clique em cima do número) volta para o começo do TEXTO do parágrafo — no estado do ProseMirror e no DOM.
 * Sem isto o ProseMirror ignorava essa seleção (`ignoreSelection` do widget): o que se digitava sumia e
 * Enter/Tab/Backspace agiam no lugar ANTIGO (o Enter quebrava a palavra; o Backspace apagava a palavra selecionada).
 * Chamado no começo de cada tecla (antes do navegador inserir o caractere). Devolve `true` se corrigiu.
 */
export function caretOutOfBullet(view: EditorView): boolean {
  const sel = view.dom.ownerDocument.getSelection?.();
  if (!sel || !sel.anchorNode || !sel.focusNode) return false;
  const fb = bulletAround(view, sel.focusNode);
  const ab = bulletAround(view, sel.anchorNode);
  if (!fb && !ab) return false;
  let head: number;
  let anchor: number;
  try {
    head = view.posAtDOM(fb ?? sel.focusNode, fb ? 0 : sel.focusOffset);
    anchor = view.posAtDOM(ab ?? sel.anchorNode, ab ? 0 : sel.anchorOffset);
  } catch {
    return false;
  }
  const doc = view.state.doc;
  const max = doc.content.size;
  const next = TextSelection.between(doc.resolve(Math.min(anchor, max)), doc.resolve(Math.min(head, max)));
  if (!next.eq(view.state.selection)) view.dispatch(view.state.tr.setSelection(next));
  // o DOM também: com o estado já nessa posição, o ProseMirror não reescreveria a seleção do DOM
  try {
    const a = view.domAtPos(next.anchor, 1);
    const h = view.domAtPos(next.head, 1);
    sel.setBaseAndExtent(a.node, a.offset, h.node, h.offset);
  } catch {
    // sem layout (testes): fica o estado
  }
  return true;
}

/**
 * W18 (avancado-03): Home / Shift+Home na 1ª LINHA de um parágrafo com marcador vai ao começo do TEXTO dele (como sem
 * marcador e como no PowerPoint) — o Home do navegador poria o cursor dentro do marcador. Nas linhas quebradas de baixo
 * (sem marcador no começo), fica o Home do navegador (`false`).
 */
export function homeInBulletParagraph(view: EditorView, extend: boolean): boolean {
  const state = view.state;
  const sel = state.selection;
  const $head = sel.$head;
  const p = $head.parent;
  if (p.type.name !== NV_PARAGRAPH || !drawsBullet(p)) return false;
  const start = $head.start();
  if ($head.pos !== start) {
    try {
      const first = view.coordsAtPos(start, 1);
      const here = view.coordsAtPos($head.pos, sel.empty || $head.pos < sel.anchor ? 1 : -1);
      // a cabeça numa linha ABAIXO da 1ª (sem layout — testes — as caixas vêm zeradas: 1ª linha)
      if (first.bottom > first.top && here.top >= first.bottom - 1) return false;
    } catch {
      // sem layout: 1ª linha
    }
  }
  const next = extend ? TextSelection.create(state.doc, sel.anchor, start) : TextSelection.create(state.doc, start);
  view.dispatch(state.tr.setSelection(next).scrollIntoView());
  return true;
}

/** Extensão com os plugins do editor (o contexto dá as fontes para o desenho dos marcadores). */
export function behaviorExtension(ctx: TextCssContext) {
  return Extension.create({
    name: 'nvBehavior',
    addProseMirrorPlugins() {
      return [
        new Plugin({ key: ENSURE_KEY, appendTransaction: ensureStyle }),
        new Plugin({
          key: BULLETS_KEY,
          state: {
            init: (_c, state) => bulletDecorations(state.doc, ctx),
            apply: (tr, old, _o, state) => (tr.docChanged ? bulletDecorations(state.doc, ctx) : old),
          },
          props: {
            decorations(state) {
              return BULLETS_KEY.getState(state) as DecorationSet;
            },
          },
        }),
      ];
    },
  });
}

/** O nó é um campo (`nvField`)? */
export const isField = (n: PMNode): boolean => n.type.name === NV_FIELD;
