/**
 * Esquema do editor de texto rico (Tiptap/ProseMirror) — docs/EDITOR.md §7. Só o que o `TextBody`
 * tem, sem nada do StarterKit além de `doc`, `text` e `hardBreak` (escritos aqui: sem `history`, sem
 * negrito/itálico/listas/código do Tiptap — o Ctrl+B dele criaria uma marca paralela):
 *
 * | `TextBody`            | ProseMirror                                                            |
 * |-----------------------|------------------------------------------------------------------------|
 * | `Paragraph`           | nó `nvParagraph` com `props` = TODAS as propriedades INTEIRAS (menos os |
 * |                       | trechos) e `phantom` = o trecho vazio de um parágrafo sem texto         |
 * | `Run` (estilo + link) | texto com UMA marca `nvRun` com UM atributo `style` = `RunStyle`+`link` |
 * | `Run.field`           | nó inline ATÔMICO `nvField` (`run` = o trecho inteiro)                  |
 * | `\n`                  | nó `hardBreak` (com a marca do trecho)                                  |
 * | `\t`                  | o caractere no texto                                                    |
 *
 * Os atributos guardam os objetos INTEIROS (campos futuros do formato não caem). O desenho dos nós
 * usa as regras de CSS do render (`css.ts`).
 */
import { getSchema, Mark, Node, type AnyExtension } from '@tiptap/core';
import type { Schema } from '@tiptap/pm/model';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Paragraph, Run, RunStyle } from '@vnbobo/format';
import { paragraphCssText, runCssText, type TextCssContext } from './css.ts';

export const NV_PARAGRAPH = 'nvParagraph';
export const NV_RUN = 'nvRun';
export const NV_FIELD = 'nvField';
export const HARD_BREAK = 'hardBreak';

/** Estilo usado quando nada no texto diz outro (o mesmo do render para `setText` sem estilo). */
export const DEFAULT_RUN_STYLE: RunStyle = Object.freeze({ font: 'Calibri', size: 18, color: '#000000' });

/** Propriedades do parágrafo guardadas no nó (o parágrafo sem os trechos). */
export type ParagraphProps = Omit<Paragraph, 'runs'>;

export interface TextSchemaContext extends TextCssContext {
  /** `TextBody.wrap` (sem quebra automática = cada parágrafo numa linha). */
  wrap: boolean;
}

/** Estilo (sem `link`) da marca `nvRun` de um nó, se houver. */
export function markStyle(node: PMNode): RunStyle | undefined {
  for (const m of node.marks) if (m.type.name === NV_RUN) return (m.attrs['style'] as RunStyle | null) ?? undefined;
  return undefined;
}

/** Estilo de um nó inline (texto/quebra: a marca; campo: o trecho dele). */
export function inlineStyle(node: PMNode): RunStyle | undefined {
  if (node.type.name === NV_FIELD) return (node.attrs['run'] as Run | null) ?? undefined;
  return markStyle(node);
}

/** Estilo do "suporte" da linha (fim do parágrafo): `endStyle`, senão o trecho fantasma, senão o último. */
export function strutStyle(node: PMNode): RunStyle | undefined {
  const props = node.attrs['props'] as ParagraphProps | null;
  if (node.childCount === 0) return props?.endStyle ?? (node.attrs['phantom'] as Run | null) ?? undefined;
  const last = node.lastChild;
  return (last && inlineStyle(last)) ?? props?.endStyle;
}

/** Extensões do editor (o contexto dá as substituições de fonte e a quebra automática). */
export function textExtensions(ctx: TextSchemaContext): AnyExtension[] {
  const Doc = Node.create({ name: 'doc', topNode: true, content: `${NV_PARAGRAPH}+` });
  const Text = Node.create({ name: 'text', group: 'inline' });
  const NvParagraph = Node.create({
    name: NV_PARAGRAPH,
    group: 'block',
    content: 'inline*',
    addAttributes() {
      return {
        props: { default: null, rendered: false, keepOnSplit: true },
        phantom: { default: null, rendered: false, keepOnSplit: true },
      };
    },
    parseHTML() {
      return [{ tag: 'p' }, { tag: 'div', priority: 10 }];
    },
    renderHTML({ node }) {
      const props = (node.attrs['props'] as ParagraphProps | null) ?? {};
      const first = node.firstChild ? inlineStyle(node.firstChild) : undefined;
      const strut = strutStyle(node) ?? (node.childCount === 0 ? DEFAULT_RUN_STYLE : undefined);
      return ['div', { class: 'nv-ep', style: paragraphCssText(props, first ?? strut, strut, ctx, ctx.wrap) }, 0];
    },
  });
  const NvRun = Mark.create({
    name: NV_RUN,
    inclusive: true,
    addAttributes() {
      return { style: { default: null, rendered: false } };
    },
    parseHTML() {
      return [];
    },
    renderHTML({ mark }) {
      const style = (mark.attrs['style'] as RunStyle | null) ?? DEFAULT_RUN_STYLE;
      return ['span', { class: 'nv-er', style: runCssText(style, ctx) }, 0];
    },
  });
  const HardBreak = Node.create({
    name: HARD_BREAK,
    inline: true,
    group: 'inline',
    selectable: false,
    parseHTML() {
      return [{ tag: 'br' }];
    },
    renderHTML() {
      return ['br'];
    },
    renderText() {
      return '\n';
    },
  });
  const NvField = Node.create({
    name: NV_FIELD,
    inline: true,
    group: 'inline',
    atom: true,
    selectable: true,
    addAttributes() {
      return { run: { default: null, rendered: false } };
    },
    parseHTML() {
      return [];
    },
    renderHTML({ node }) {
      const run = (node.attrs['run'] as Run | null) ?? { ...DEFAULT_RUN_STYLE, text: '' };
      return ['span', { class: 'nv-ef', contenteditable: 'false', style: runCssText(run, ctx) }, run.text];
    },
    renderText({ node }) {
      return (node.attrs['run'] as Run | null)?.text ?? '';
    },
  });
  return [Doc, Text, NvParagraph, NvRun, HardBreak, NvField];
}

let cached: Schema | null = null;

/** Esquema sem contexto de desenho (conversões e testes no Node). */
export function textSchema(): Schema {
  return (cached ??= getSchema(textExtensions({ substitutions: {}, wrap: true })));
}
