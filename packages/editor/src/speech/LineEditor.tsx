/**
 * Campo da FALA da F5 no Painel de Fala (dono: V03 — docs/PLANO_F5.md V03): texto rico SÓ com o que o
 * `LineRun` guarda — negrito, itálico, sublinhado, tachado, cor e realce (o resto do Tiptap do E09 fica
 * desligado aqui: fonte, tamanho e cor-base vêm do MODELO da vaga do layout; reestilizar o layout reestiliza
 * todas as falas). Um parágrafo só; Shift+Enter = quebra de linha DENTRO da fala; Enter fica com quem usa
 * (`onKey`: a Nova Fala). ProseMirror direto (`@tiptap/pm`, já instalado — EDITOR §7): sem a história dele
 * (uma pilha só: Ctrl+Z é do editor), sem marcas paralelas.
 *
 * O documento manda: quando os trechos vindos do documento mudam (desfazer, Modo Roteiro, o palco) e não há
 * digitação pendente, o campo recarrega (`resetKey`), guardando a posição do cursor.
 */
import { makeStyles, mergeClasses, tokens } from '@fluentui/react-components';
import type { LineRun } from '@vnbobo/format';
import { toggleMark } from '@tiptap/pm/commands';
import { Schema, type Mark, type Node as PmNode } from '@tiptap/pm/model';
import { EditorState, TextSelection, type Transaction } from '@tiptap/pm/state';
import { EditorView } from '@tiptap/pm/view';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { EDITOR_CAPTURED_KEYS, yieldKeyToApp } from '../commands-ui/shortcuts.ts';
import { cleanLineRuns } from '../doc/commands/speech.ts';

/** Ênfases que o campo liga/desliga. */
export type LineMark = 'bold' | 'italic' | 'underline' | 'strike';

export const LINE_SCHEMA = new Schema({
  nodes: {
    doc: { content: 'paragraph' },
    paragraph: { content: 'inline*', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    text: { group: 'inline' },
    hard_break: {
      inline: true,
      group: 'inline',
      selectable: false,
      parseDOM: [{ tag: 'br' }],
      toDOM: () => ['br'],
    },
  },
  marks: {
    bold: { parseDOM: [{ tag: 'b' }, { tag: 'strong' }], toDOM: () => ['strong', 0] },
    italic: { parseDOM: [{ tag: 'i' }, { tag: 'em' }], toDOM: () => ['em', 0] },
    underline: {
      attrs: { value: { default: 'sng' } },
      parseDOM: [{ tag: 'u' }],
      toDOM: () => ['u', 0],
    },
    strike: { attrs: { value: { default: 'sng' } }, parseDOM: [{ tag: 's' }], toDOM: () => ['s', 0] },
    color: {
      attrs: { color: {} },
      toDOM: (m) => ['span', { style: `color: ${String(m.attrs['color']).slice(0, 7)}` }, 0],
    },
    highlight: {
      attrs: { color: {} },
      toDOM: (m) => ['span', { style: `background-color: ${String(m.attrs['color']).slice(0, 7)}` }, 0],
    },
  },
});

const S = LINE_SCHEMA;

function marksOf(r: LineRun): Mark[] {
  const out: Mark[] = [];
  if (r.bold) out.push(S.marks['bold']!.create());
  if (r.italic) out.push(S.marks['italic']!.create());
  if (r.underline) out.push(S.marks['underline']!.create({ value: r.underline }));
  if (r.strike) out.push(S.marks['strike']!.create({ value: r.strike }));
  if (r.color) out.push(S.marks['color']!.create({ color: r.color }));
  if (r.highlight) out.push(S.marks['highlight']!.create({ color: r.highlight }));
  return out;
}

/** Trechos → documento do campo (um parágrafo; `\n` = quebra). */
export function lineDoc(runs: readonly LineRun[]): PmNode {
  const content: PmNode[] = [];
  for (const r of runs) {
    const marks = marksOf(r);
    r.text.split('\n').forEach((part, i) => {
      if (i) content.push(S.nodes['hard_break']!.create());
      if (part) content.push(S.text(part, marks));
    });
  }
  return S.node('doc', null, [S.node('paragraph', null, content)]);
}

/** Documento do campo → trechos. */
export function lineRunsOf(doc: PmNode): LineRun[] {
  const out: LineRun[] = [];
  doc.descendants((n) => {
    if (n.isText) {
      const r: LineRun = { text: n.text ?? '' };
      for (const m of n.marks) {
        const name = m.type.name;
        if (name === 'bold') r.bold = true;
        else if (name === 'italic') r.italic = true;
        else if (name === 'underline') r.underline = m.attrs['value'] as LineRun['underline'];
        else if (name === 'strike') r.strike = m.attrs['value'] as LineRun['strike'];
        else if (name === 'color') r.color = m.attrs['color'] as string;
        else if (name === 'highlight') r.highlight = m.attrs['color'] as string;
      }
      out.push(r);
    } else if (n.type.name === 'hard_break') out.push({ text: '\n' });
    return true;
  });
  return cleanLineRuns(out);
}

/** O texto do campo com UMA posição por caractere/quebra (a contagem do ProseMirror dentro do parágrafo). */
export function flatText(doc: PmNode): string {
  return doc.textBetween(0, doc.content.size, '', '\n');
}

/**
 * Onde fica o cursor (`offset` no texto `before`) depois de o texto virar `after` por fora (desfazer/refazer, o Modo
 * Roteiro): antes do trecho que mudou, fica; dentro dele ou logo no fim (o caso do Ctrl+Y com o cursor no fim), vai
 * para o FIM do trecho novo; depois, anda junto — digitar em seguida continua do lugar certo.
 */
export function mapOffset(before: string, after: string, offset: number): number {
  const max = Math.min(before.length, after.length);
  let p = 0;
  while (p < max && before[p] === after[p]) p++;
  let s = 0;
  while (s < max - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  const endBefore = before.length - s;
  const endAfter = after.length - s;
  if (offset < p) return offset;
  if (offset >= endBefore) return Math.max(0, offset + (after.length - before.length));
  return endAfter;
}

/** Os trechos são os mesmos (comparação de conteúdo). */
export function sameRuns(a: readonly LineRun[], b: readonly LineRun[]): boolean {
  return JSON.stringify(cleanLineRuns(a)) === JSON.stringify(cleanLineRuns(b));
}

/** Estado das ênfases na seleção (os botões marcados). */
export interface LineFormatState {
  readonly bold: boolean;
  readonly italic: boolean;
  readonly underline: boolean;
  readonly strike: boolean;
}

function markActive(state: EditorState, name: string): boolean {
  const type = S.marks[name]!;
  const { from, to, empty, $from } = state.selection;
  if (empty) return !!type.isInSet(state.storedMarks ?? $from.marks());
  return state.doc.rangeHasMark(from, to, type);
}

export interface LineEditorHandle {
  focus(atEnd?: boolean): void;
  selectAll(): void;
  toggle(mark: LineMark): void;
  /** Cor (`null` = tira) ou realce do trecho selecionado. */
  setColor(kind: 'color' | 'highlight', color: string | null): void;
  /** Os trechos digitados agora. */
  runs(): LineRun[];
  format(): LineFormatState;
}

export interface LineEditorProps {
  /** Os trechos do DOCUMENTO (o campo recarrega quando mudam e não há digitação pendente). */
  readonly runs: readonly LineRun[];
  /** Muda = o campo recarrega do documento (troca de slide, despacho do pendente). */
  readonly resetKey: string;
  /** Digitou (o pendente). */
  onChange(runs: LineRun[]): void;
  /** Tecla do app (Enter = Nova Fala, Ctrl+1..9, Ctrl+Z…); `true` = tratada. */
  onKey(key: string, e: KeyboardEvent): boolean;
  /** Teclas das ênfases pelo perfil (negrito, itálico, sublinhado). */
  readonly markKeys: Readonly<Partial<Record<LineMark, readonly string[]>>>;
  /** Tecla → nome do atalho (`commands-ui/shortcuts.ts` `shortcutOf`). */
  shortcut(e: KeyboardEvent): string | null;
  onBlur?(): void;
  onFormat?(state: LineFormatState): void;
  readonly placeholder: string;
  readonly ariaLabel: string;
  readonly className?: string;
  readonly testId?: string;
}

const useStyles = makeStyles({
  host: {
    position: 'relative',
    minHeight: 0,
    minWidth: 0,
    overflowY: 'auto',
    backgroundColor: tokens.colorNeutralBackground1,
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderRadius: tokens.borderRadiusMedium,
    ':focus-within': { borderBottomColor: tokens.colorBrandStroke1 },
    '& .ProseMirror': {
      outline: 'none',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      padding: '4px 8px',
      minHeight: '1.3em',
      fontSize: tokens.fontSizeBase400,
      lineHeight: '1.4',
    },
    '& .ProseMirror p': { margin: 0 },
    '& .ProseMirror[data-empty="true"]::before': {
      content: 'attr(data-placeholder)',
      color: tokens.colorNeutralForeground4,
      position: 'absolute',
      pointerEvents: 'none',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      maxWidth: 'calc(100% - 16px)',
    },
  },
});

/** O `EditorView` de um campo montado (pelo elemento do texto) — testes e o cenário no Edge digitam por ele. */
const views = new WeakMap<Element, EditorView>();

export function lineEditorView(el: Element | null | undefined): EditorView | null {
  return (el && views.get(el)) ?? null;
}

function isEmptyDoc(doc: PmNode): boolean {
  return doc.textContent.length === 0 && doc.firstChild?.childCount === 0;
}

/** Campo da fala (ver o topo do arquivo). */
export const LineEditor = forwardRef<LineEditorHandle, LineEditorProps>(function LineEditor(props, ref) {
  const styles = useStyles();
  const host = useRef<HTMLDivElement | null>(null);
  const view = useRef<EditorView | null>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const v = new EditorView(el, {
      state: EditorState.create({ schema: S, doc: lineDoc(live.current.runs) }),
      attributes: (state) => ({
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': live.current.ariaLabel,
        'data-placeholder': live.current.placeholder,
        'data-empty': String(isEmptyDoc(state.doc)),
        ...(live.current.testId ? { 'data-testid': live.current.testId } : {}),
      }),
      dispatchTransaction(this: EditorView, tr: Transaction) {
        const next = this.state.apply(tr);
        this.updateState(next);
        if (tr.docChanged) live.current.onChange(lineRunsOf(next.doc));
        live.current.onFormat?.(formatOf(next));
      },
      handleKeyDown(v2, event) {
        if (event.isComposing || event.keyCode === 229) return false;
        const key = live.current.shortcut(event);
        if (!key) return false;
        if (key === 'Shift+Enter') {
          v2.dispatch(v2.state.tr.replaceSelectionWith(S.nodes['hard_break']!.create()).scrollIntoView());
          return true;
        }
        for (const m of ['bold', 'italic', 'underline', 'strike'] as const) {
          if (live.current.markKeys[m]?.includes(key)) {
            toggleMark(S.marks[m]!)(v2.state, v2.dispatch);
            return true;
          }
        }
        if (live.current.onKey(key, event)) return true;
        // Ctrl+B/I/Y/Z que o campo não usa: o ProseMirror segura a tecla do navegador (`captureKeyDown`) e o atalho
        // do APP (o Ctrl+B do Salvar no perfil português) não rodaria — a mesma regra do texto do palco (E09)
        if (EDITOR_CAPTURED_KEYS.has(key)) yieldKeyToApp(event);
        // Enter sozinho nunca parte o parágrafo (a fala é um parágrafo só)
        return key === 'Enter' || key === 'Ctrl+Enter';
      },
      handleDOMEvents: {
        beforeinput(v2, e) {
          const ev = e as InputEvent;
          // teclado do celular: "Enter" chega como `insertParagraph` — é a Nova Fala, como o Enter
          if (ev.inputType === 'insertParagraph') {
            ev.preventDefault();
            live.current.onKey('Enter', new KeyboardEvent('keydown', { key: 'Enter' }));
            return true;
          }
          if (ev.inputType === 'historyUndo' || ev.inputType === 'historyRedo') {
            ev.preventDefault();
            live.current.onKey(ev.inputType === 'historyUndo' ? 'Ctrl+Z' : 'Ctrl+Y', new KeyboardEvent('keydown'));
            return true;
          }
          void v2;
          return false;
        },
        blur() {
          live.current.onBlur?.();
          return false;
        },
      },
      // colar: texto PURO com a ênfase do cursor (linhas = quebras dentro da fala)
      handlePaste(v2, event) {
        const text = event.clipboardData?.getData('text/plain') ?? '';
        const lines = text
          .replace(/\r\n?|[\u2028\u2029\u000b]/g, '\n')
          .replace(/[\u0000-\u0008\u000c\u000e-\u001f\u007f]/g, '');
        const marks = v2.state.storedMarks ?? v2.state.selection.$from.marks();
        const nodes: PmNode[] = [];
        lines.split('\n').forEach((part, i) => {
          if (i) nodes.push(S.nodes['hard_break']!.create());
          if (part) nodes.push(S.text(part, marks));
        });
        let tr = v2.state.tr.deleteSelection();
        for (const n of nodes) tr = tr.insert(tr.selection.from, n);
        v2.dispatch(tr.scrollIntoView());
        return true;
      },
    });
    view.current = v;
    views.set(v.dom, v);
    return () => {
      views.delete(v.dom);
      v.destroy();
      view.current = null;
    };
  }, []);

  // documento → campo (sem digitação pendente: quem usa decide pelo `resetKey`)
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    if (sameRuns(lineRunsOf(v.state.doc), props.runs)) return;
    const pos = v.state.selection.head;
    const doc = lineDoc(props.runs);
    let state = EditorState.create({ schema: S, doc });
    // o cursor ACOMPANHA a mudança (desfazer/refazer): no fim do trecho que voltou, não onde estava antes
    const at = 1 + mapOffset(flatText(v.state.doc), flatText(doc), pos - 1);
    state = state.apply(
      state.tr.setSelection(TextSelection.create(doc, Math.max(1, Math.min(at, doc.content.size - 1)))),
    );
    v.updateState(state);
    // `updateState` não chama as `attributes`: o "vazio" (placeholder) é atualizado à mão
    v.dom.setAttribute('data-empty', String(isEmptyDoc(doc)));
  }, [props.resetKey, props.runs]);

  useImperativeHandle(
    ref,
    (): LineEditorHandle => ({
      focus(atEnd = true) {
        const v = view.current;
        if (!v) return;
        v.focus();
        if (atEnd) {
          const end = v.state.doc.content.size - 1;
          v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, Math.max(1, end))));
        }
      },
      selectAll() {
        const v = view.current;
        if (!v) return;
        const end = v.state.doc.content.size - 1;
        v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1, Math.max(1, end))));
      },
      toggle(mark) {
        const v = view.current;
        if (v) toggleMark(S.marks[mark]!)(v.state, v.dispatch);
      },
      setColor(kind, color) {
        const v = view.current;
        if (!v) return;
        const type = S.marks[kind]!;
        const { from, to, empty } = v.state.selection;
        let tr = v.state.tr;
        if (empty) {
          tr = color ? tr.addStoredMark(type.create({ color })) : tr.removeStoredMark(type);
        } else {
          tr = tr.removeMark(from, to, type);
          if (color) tr = tr.addMark(from, to, type.create({ color }));
        }
        v.dispatch(tr);
      },
      runs: () => (view.current ? lineRunsOf(view.current.state.doc) : []),
      format: () =>
        view.current ? formatOf(view.current.state) : { bold: false, italic: false, underline: false, strike: false },
    }),
    [],
  );

  return (
    <div
      ref={host}
      className={mergeClasses(styles.host, props.className)}
      // o clique na borda do campo põe o cursor no fim (o ProseMirror ocupa só a altura do texto)
      onMouseDown={(e) => {
        if (e.target === host.current) {
          e.preventDefault();
          view.current?.focus();
        }
      }}
    />
  );
});

function formatOf(state: EditorState): LineFormatState {
  return {
    bold: markActive(state, 'bold'),
    italic: markActive(state, 'italic'),
    underline: markActive(state, 'underline'),
    strike: markActive(state, 'strike'),
  };
}
