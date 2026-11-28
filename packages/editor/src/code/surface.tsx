/**
 * A SUPERFÍCIE de código do Editor de Scripts (dono: L10 — PLANO_F6 L10; F6_DESENHO §D7.1/§D7.8): o CodeMirror 6
 * (autorizado e instalado em 19/10 — DECISOES #21), carregado num BLOCO PREGUIÇOSO junto com a janela (só quem abre
 * a guia Desenvolvedor paga — critério (h)).
 *
 * - JavaScript/TypeScript (`@codemirror/lang-javascript`), números de linha, desfazer próprio do texto, chaves e
 *   aspas fechadas, Tab indenta (Esc + Tab sai do campo — acessibilidade do CodeMirror). Sem a busca do CodeMirror
 *   (`@codemirror/search`, ~9 KB gzip): o bloco ficou dentro do orçamento (h) — os scripts são curtos;
 * - AUTOCOMPLETAR pela API documentada e pelos nomes do projeto (`complete.ts` — o mesmo dado da Ajuda);
 * - PROBLEMAS sublinhados (lints pt-BR do editor, erros de sintaxe do leitor do CodeMirror e os do TS 7 do servidor),
 *   com a mensagem ao passar o mouse — por decorações próprias (sem o `@codemirror/lint`, ~6 KB gzip: o bloco cabe no
 *   orçamento (h)); o CONSERTO (botão) fica na lista de Problemas da janela;
 * - SOMENTE LEITURA (projeto sem confiança, tipos gerados, Referência VBA).
 *
 * A troca do contorno (§D7.8) pelo CodeMirror é este arquivo: a janela só conhece as `SurfaceProps`.
 */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
  type CompletionContext,
  type CompletionResult as CmCompletionResult,
} from '@codemirror/autocomplete';
import { history, historyKeymap, indentWithTab, standardKeymap, toggleComment } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import {
  bracketMatching,
  defaultHighlightStyle,
  indentOnInput,
  syntaxHighlighting,
  syntaxTree,
} from '@codemirror/language';
import { Compartment, EditorSelection, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  type DecorationSet,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import type { CompletionResult } from './complete.ts';

/** Um problema para sublinhar (índices no texto). */
export interface SurfaceDiagnostic {
  readonly from: number;
  readonly to: number;
  readonly severity: 'error' | 'warning' | 'info';
  readonly message: string;
  readonly fix?: { readonly label: string; readonly from: number; readonly to: number; readonly insert: string };
}

export interface SurfaceProps {
  /** Texto (fonte da verdade fora; a superfície avisa cada mudança). */
  readonly value: string;
  /** `ts`, `js` (scripts) ou `text` (VBA, tipos gerados). */
  readonly language: 'ts' | 'js' | 'text';
  readonly readOnly: boolean;
  readonly diagnostics: readonly SurfaceDiagnostic[];
  /** Sugestões no cursor (`complete.ts`); ausente = sem autocompletar. */
  readonly complete?: (text: string, pos: number, explicit: boolean) => CompletionResult | null;
  onChange(text: string): void;
  /**
   * Ctrl+S / Ctrl+B (os dois perfis: no código, ambos SALVAM) — a superfície trata a tecla antes do roteador do
   * editor (que, com a prévia aberta, só olha o escopo `preview`: sem isto o Salvar encaixado na prévia não gravava).
   */
  onSave?(): void;
  /** Linha a mostrar (muda = rola e põe o cursor lá). */
  readonly gotoLine?: number | undefined;
  /** O cursor mudou (linha/coluna 1-based). */
  onCursor?(line: number, column: number): void;
  /** Erros de SINTAXE do leitor do CodeMirror (para os Problemas — funciona sem servidor). */
  onSyntaxErrors?(errors: readonly { from: number; to: number }[]): void;
  /** Rótulo acessível. */
  readonly label: string;
  /** Recebe o "inserir no cursor" (a Ajuda insere um membro). */
  readonly insertRef?: { current: ((text: string) => void) | null };
}

const THEME = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: '#ffffff' },
  '.cm-scroller': {
    fontFamily: "'Cascadia Mono', 'Consolas', 'DejaVu Sans Mono', ui-monospace, monospace",
    lineHeight: '1.5',
  },
  '.cm-gutters': { backgroundColor: '#f7f7f7', borderRight: '1px solid #e0e0e0', color: '#8a8a8a' },
  '.cm-activeLine': { backgroundColor: '#f2f6fc' },
  '.cm-activeLineGutter': { backgroundColor: '#e8eef8' },
  '.cm-tooltip-autocomplete ul li': { padding: '4px 6px' },
  '.cm-nv-error': { textDecoration: 'underline wavy #c50f1f', textUnderlineOffset: '3px' },
  '.cm-nv-warning': { textDecoration: 'underline wavy #bc4b09', textUnderlineOffset: '3px' },
  '.cm-nv-info': { textDecoration: 'underline dotted #0078d4', textUnderlineOffset: '3px' },
  '.cm-tooltip.cm-completionInfo': { maxWidth: '420px', whiteSpace: 'pre-wrap' },
  // alvos de toque ≥ 44 px no celular/tablet (a lista do autocompletar)
  '@media (pointer: coarse)': { '.cm-tooltip-autocomplete ul li': { minHeight: '44px', lineHeight: '36px' } },
});

function languageOf(lang: SurfaceProps['language']): Extension {
  return lang === 'text' ? [] : javascript({ typescript: lang === 'ts' });
}

/** Erros de sintaxe do leitor do CodeMirror (nós de erro da árvore). */
function syntaxErrorsOf(state: EditorState): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  syntaxTree(state).iterate({
    enter: (n) => {
      if (n.type.isError) {
        out.push({ from: n.from, to: Math.max(n.to, Math.min(state.doc.length, n.from + 1)) });
        return false;
      }
      return undefined;
    },
  });
  return out.slice(0, 50);
}

/** Os problemas como SUBLINHADOS (decorações; a mensagem no `title`). */
const setMarks = StateEffect.define<readonly SurfaceDiagnostic[]>();

function buildMarks(ds: readonly SurfaceDiagnostic[], length: number): DecorationSet {
  const ranges = ds
    .map((d) => {
      let from = Math.max(0, Math.min(d.from, length));
      let to = Math.max(from, Math.min(d.to, length));
      if (to === from) {
        if (to < length) to = from + 1;
        else if (from > 0) from = to - 1;
        else return null;
      }
      return Decoration.mark({ class: `cm-nv-${d.severity}`, attributes: { title: d.message } }).range(from, to);
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((x, y) => x.from - y.from || x.to - y.to);
  return Decoration.set(ranges, true);
}

const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const e of tr.effects) if (e.is(setMarks)) next = buildMarks(e.value, tr.state.doc.length);
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function CodeSurface(props: SurfaceProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const ro = useRef(new Compartment());
  const lang = useRef(new Compartment());

  // cria a vista uma vez
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const completion = (ctx: CompletionContext): CmCompletionResult | null => {
      const fn = latest.current.complete;
      if (!fn) return null;
      const r = fn(ctx.state.doc.toString(), ctx.pos, ctx.explicit);
      if (!r) return null;
      return {
        from: r.from,
        options: r.options.map((o) => ({
          label: o.label,
          type: o.type,
          ...(o.detail ? { detail: o.detail } : {}),
          ...(o.info ? { info: o.info } : {}),
          ...(o.apply !== undefined ? { apply: o.apply } : {}),
          ...(o.boost !== undefined ? { boost: o.boost } : {}),
        })),
        validFor: /^[\w$À-￿]*$/,
      };
    };
    const state = EditorState.create({
      doc: latest.current.value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        indentOnInput(),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        bracketMatching(),
        closeBrackets(),
        // a lista abre 20 ms depois da tecla (o padrão do CodeMirror é 100 ms): o critério (d) é a lista em ≤ 50 ms
        autocompletion({
          override: [completion],
          activateOnTyping: true,
          activateOnTypingDelay: 20,
          maxRenderedOptions: 60,
        }),
        highlightActiveLine(),
        marksField,
        keymap.of([
          { key: 'Mod-s', run: () => (latest.current.onSave?.(), !!latest.current.onSave), preventDefault: true },
          { key: 'Mod-b', run: () => (latest.current.onSave?.(), !!latest.current.onSave), preventDefault: true },
        ]),
        keymap.of([
          ...closeBracketsKeymap,
          ...standardKeymap,
          ...historyKeymap,
          { key: 'Mod-/', run: toggleComment },
          ...completionKeymap,
          indentWithTab,
        ]),
        lang.current.of(languageOf(latest.current.language)),
        ro.current.of([
          EditorState.readOnly.of(latest.current.readOnly),
          EditorView.editable.of(!latest.current.readOnly),
        ]),
        THEME,
        EditorView.contentAttributes.of({
          'aria-label': latest.current.label,
          spellcheck: 'false',
          autocorrect: 'off',
          autocapitalize: 'off',
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) latest.current.onChange(u.state.doc.toString());
          if (u.selectionSet || u.docChanged) {
            const head = u.state.selection.main.head;
            const line = u.state.doc.lineAt(head);
            latest.current.onCursor?.(line.number, head - line.from + 1);
          }
          if (u.docChanged || syntaxTree(u.startState) !== syntaxTree(u.state))
            latest.current.onSyntaxErrors?.(syntaxErrorsOf(u.state));
        }),
      ],
    });
    const v = new EditorView({ state, parent: el });
    view.current = v;
    latest.current.onSyntaxErrors?.(syntaxErrorsOf(v.state));
    if (latest.current.insertRef)
      latest.current.insertRef.current = (text: string) => {
        const sel = v.state.selection.main;
        v.dispatch({
          changes: { from: sel.from, to: sel.to, insert: text },
          selection: EditorSelection.cursor(sel.from + text.length),
          scrollIntoView: true,
        });
        v.focus();
      };
    return () => {
      if (latest.current.insertRef) latest.current.insertRef.current = null;
      v.destroy();
      view.current = null;
    };
  }, []);

  // texto trocado por fora (outro arquivo, recarga do disco)
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const cur = v.state.doc.toString();
    if (cur !== props.value) v.dispatch({ changes: { from: 0, to: cur.length, insert: props.value } });
  }, [props.value]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({
      effects: ro.current.reconfigure([
        EditorState.readOnly.of(props.readOnly),
        EditorView.editable.of(!props.readOnly),
      ]),
    });
  }, [props.readOnly]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ effects: lang.current.reconfigure(languageOf(props.language)) });
  }, [props.language]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ effects: setMarks.of(props.diagnostics) });
  }, [props.diagnostics]);

  useEffect(() => {
    const v = view.current;
    if (!v || !props.gotoLine) return;
    const n = Math.max(1, Math.min(props.gotoLine, v.state.doc.lines));
    const line = v.state.doc.line(n);
    v.dispatch({ selection: EditorSelection.cursor(line.from), scrollIntoView: true });
    v.focus();
  }, [props.gotoLine]);

  return <div ref={host} data-testid="code-surface" style={{ height: '100%', minHeight: 0, overflow: 'hidden' }} />;
}

export default CodeSurface;
