/**
 * Sessão de EDIÇÃO NO LUGAR de um texto (docs/EDITOR.md §7): o Tiptap montado sobre a forma, ligado
 * ao store pelos protocolos do editor (§4.7). Não depende de React (o palco monta a camada
 * `canvas/layers/text.tsx`, que cria a sessão).
 *
 * - **Uma pilha de desfazer** (regra 2): sem o `history` do ProseMirror. Ctrl+Z/Ctrl+Y (e
 *   `historyUndo` do menu do navegador) = `store.undo/redo` — o store descarrega o pendente antes
 *   (`flushPending`) e o editor RECARREGA do `TextBody` resultante, mantendo o cursor.
 * - **Edição pendente** (regra 9): digitação marca "sujo" e despacha `setTextBody` com coalescência
 *   `text:<id>` após `idleMs` (500) sem digitar, em todo `flushPending` e ao sair. Sem mudança = sem
 *   comando. Formatação (Negrito, Fonte…) é UMA entrada própria, despachada na hora.
 * - **Ressincronizar** (regra 11): a sessão ASSINA o objeto; texto mudado por fora (desfazer,
 *   Substituir, Pincel, Falante) recarrega o editor. Com digitação PENDENTE (quem despachou não
 *   chamou `flushPending` antes) ela NÃO some: os passos locais são reaplicados por cima da mudança
 *   de fora (`rebase.ts`) e seguem pendentes; o que não couber vira aviso. Perder o foco (clicar num
 *   botão de um painel) também descarrega o pendente, como nas Anotações.
 * - **Autoajuste** (regras 5/5b): antes de despachar, mede (`TextMeasurer`) e manda `h`
 *   (`autofit: 'shape'`) ou `fontScale`/`lineSpaceReduction` (`normal`) no MESMO `setTextBody`.
 * - **Alvos por faixa** (regra 6): o `Mapping` desde o último despacho vira o `remap` do comando.
 * - **Colar** (regra 3): texto puro com o estilo do cursor (linhas = parágrafos).
 * - **Atalhos** (regra 2): Enter = parágrafo (mantém as propriedades), Shift+Enter = quebra, Tab =
 *   tabulação, Esc = sair (na CAPTURA da janela: a dica de um botão da faixa sob o mouse segura o Esc
 *   antes do editor); Ctrl+Enter NÃO quebra (é a Nova Fala); Selecionar Tudo e os de
 *   Fonte/Parágrafo pelo PERFIL de teclado (`SELECT_ALL_KEYS`; `shortcut`, dado pela camada a partir
 *   dos comandos da faixa). Ctrl+B/I/Y/Z que o texto não usa sobem ao app (`yieldKeyToApp`: o Ctrl+B
 *   do Salvar no perfil português, com o pendente gravado antes).
 * - A edição vale para UMA forma selecionada: a seleção virar outra coisa (Selecionar Tudo da faixa,
 *   Ctrl+clique no Painel de Seleção…) encerra a edição com o pendente gravado.
 */
import { Editor } from '@tiptap/core';
import {
  chainCommands,
  deleteSelection,
  joinBackward,
  joinForward,
  selectNodeBackward,
  selectNodeForward,
} from '@tiptap/pm/commands';
import { Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { TextSelection, type Transaction } from '@tiptap/pm/state';
import { Mapping, type Step } from '@tiptap/pm/transform';
import type { EditorView } from '@tiptap/pm/view';
import {
  OOXML_DEFAULTS,
  type FontSubstitution,
  type ObjectId,
  type RunStyle,
  type ShapeObject,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { EDITOR_CAPTURED_KEYS, shortcutOf, yieldKeyToApp } from '../commands-ui/shortcuts.ts';
import {
  deepEqual,
  normalizeRuns,
  setTextBody,
  type ParagraphChange,
  type RunStyleChange,
} from '../doc/commands/text.ts';
import { readObject, type ReadonlyObject } from '../doc/slide-view.ts';
import { step, type BatchStep } from '../doc/transaction.ts';
import type { EditorState as StoreState, EditorStore, KeyboardProfile } from '../doc/store.ts';
import {
  activeTextSession,
  setActiveTextSession,
  TEXT_EXT,
  textExtState,
  type ActiveTextSession,
  type TextEditStart,
} from './active.ts';
import { bodyToJSON, bodyToNode, charToPos, nodeToBody, posToChar } from './mapping.ts';
import { withFit, type TextMeasurer } from './measure.ts';
import {
  behaviorExtension,
  caretOutOfBullet,
  drawsBullet,
  homeInBulletParagraph,
  runMark,
  SYNC_META,
} from './plugins.ts';
import { textExtensions, NV_PARAGRAPH, HARD_BREAK, type TextSchemaContext } from './schema.ts';
import { rebaseLocal } from './rebase.ts';
import { pmTextRemap } from './remap.ts';
import {
  cursorStyle,
  paragraphChangeTransaction,
  runChangeTransaction,
  sameFormatState,
  selectedParagraphs,
  selectionFormatState,
  wordAround,
  type TextFormatState,
} from './selection-format.ts';

/** Espera sem digitar antes de despachar (ms) — o mesmo das Anotações. */
export const TEXT_IDLE_MS = 500;

/**
 * Selecionar Tudo no texto em edição: as MESMAS teclas do `object.selectAll` (`builtin.ts`) por
 * perfil — o teste confere que não divergem.
 */
export const SELECT_ALL_KEYS: Readonly<Record<KeyboardProfile, readonly string[]>> = {
  pt: ['Ctrl+T', 'Ctrl+A'],
  en: ['Ctrl+A'],
};

export type { TextEditStart };

export interface TextSessionOptions {
  store: EditorStore;
  slide: SlideId;
  id: ObjectId;
  /** Onde o editor é montado (a camada do palco). */
  element: HTMLElement;
  /** Atalho do editor → comando de texto da faixa (Negrito, Centralizar…); `true` = tratado. */
  shortcut?: (key: string) => boolean;
  /**
   * Tecla que o texto NÃO trata e é do APP (a Nova Fala, Ctrl+Enter — pedido E15 (3), feito na V03): o evento vai
   * ao REGISTRO de comandos (`handleShortcut`: janela modal, prévia, habilitado, `keyWhen`, perfil); `true` =
   * tratada (o ProseMirror segura a tecla e ela não vira quebra).
   */
  appKey?: (event: KeyboardEvent) => boolean;
  measurer?: TextMeasurer | null;
  /** Suspende o re-render do palco enquanto edita (`useCanvas().api.suspendRerender`). */
  suspend?: () => () => void;
  idleMs?: number;
  start?: TextEditStart;
  /** Chamado uma vez quando a sessão termina (por qualquer motivo). */
  onClose?: (reason: 'escape' | 'other') => void;
}

/** Cor de texto legível sobre o preenchimento da forma (texto novo numa forma sem texto). */
function contrastOn(o: ReadonlyObject): string {
  if (o.kind !== 'shape' || o.fill.type !== 'solid') return '#000000';
  const c = o.fill.color;
  const alpha = c.length === 9 ? parseInt(c.slice(7, 9), 16) / 255 : 1;
  if (alpha < 0.5) return '#000000';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5 ? '#FFFFFF' : '#000000';
}

/** Família do texto novo (a do Office; a substituta livre entra no projeto no 1º despacho). */
export const NEW_TEXT_FONT = 'Calibri';

/** Corpo de texto de uma forma que ainda não tem texto (centralizado, como no PowerPoint). */
export function defaultTextBodyFor(o: ReadonlyObject): TextBody {
  const style: RunStyle = { font: NEW_TEXT_FONT, size: OOXML_DEFAULTS.fontSizePt, color: contrastOn(o) };
  return {
    insets: { ...OOXML_DEFAULTS.textInsets },
    anchor: 'ctr',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ align: 'ctr', runs: [], endStyle: style }],
  };
}

/**
 * Leva a seleção do DOM para o estado do ProseMirror já (o que o `selectionchange` faria depois).
 * Usa o observador do próprio ProseMirror (`domObserver.flush`, interno mas estável na 1.x — trata
 * o cursor dentro de marcas, nós atômicos etc.); sem ele, ou sem foco, não faz nada.
 */
function syncDomSelection(view: EditorView): void {
  if (!view.hasFocus()) return;
  try {
    (view as unknown as { domObserver?: { flush(): void } }).domObserver?.flush();
  } catch {
    // versão sem o observador: fica a seleção do estado
  }
}

function isEmptyBody(b: TextBody): boolean {
  return b.paragraphs.every((p) => p.runs.every((r) => r.text === '' && r.field === undefined));
}

export class TextEditSession implements ActiveTextSession {
  readonly slide: SlideId;
  readonly id: ObjectId;
  readonly editor: Editor;
  private readonly store: EditorStore;
  private readonly opts: TextSessionOptions;
  private readonly ctx: TextSchemaContext;
  /** Corpo que o conteúdo do editor representa (campos do bloco vêm daqui). */
  private base: TextBody;
  /** Referência de `object.text` em sincronia com o editor (a lida ou a despachada). */
  private knownRef: unknown;
  /** Referência que a sessão está despachando agora (não é mudança "de fora"). */
  private pendingRef: unknown = undefined;
  /** Documento do editor no último despacho/recarga e o mapeamento desde então. */
  private baseDoc: PMNode;
  private mapping = new Mapping();
  /** Passos do editor desde o último despacho/recarga (`baseDoc` + `steps` = o documento do editor). */
  private steps: Step[] = [];
  private dirty = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private closed = false;
  private closing = false;
  private ctrlEnter = false;
  private docChangedSinceSuspend = false;
  private release: (() => void) | null;
  private readonly unregisterFlush: () => void;
  private readonly unsubscribe: () => void;
  private readonly unlistenEscape: () => void;

  constructor(opts: TextSessionOptions) {
    this.opts = opts;
    this.store = opts.store;
    this.slide = opts.slide;
    this.id = opts.id;
    const st = opts.store.getState();
    const o = st.doc ? readObject(st.doc, opts.slide, opts.id) : null;
    if (!st.doc || !o || o.kind !== 'shape') throw new Error('Só formas e caixas de texto têm texto editável.');
    this.knownRef = o.text;
    this.base = (o.text as TextBody | undefined) ?? defaultTextBodyFor(o);
    this.ctx = { substitutions: st.doc.project.fonts.substitutions, wrap: this.base.wrap };
    this.editor = new Editor({
      element: opts.element,
      extensions: [...textExtensions(this.ctx), behaviorExtension(this.ctx)],
      content: bodyToJSON(this.base),
      enableCoreExtensions: { keymap: false },
      enableInputRules: false,
      enablePasteRules: false,
      editorProps: {
        attributes: {
          class: 'nv-text-editor',
          spellcheck: 'false',
          role: 'textbox',
          'aria-multiline': 'true',
          'aria-label': 'Texto da forma',
        },
        handleKeyDown: (view, event) => this.onKeyDown(view, event),
        handlePaste: (view, event) => this.onPaste(view, event),
        handleDOMEvents: {
          beforeinput: (_view, event) => this.onBeforeInput(event),
          keyup: () => {
            this.ctrlEnter = false;
            return false;
          },
          // sair do campo descarrega o pendente (como nas Anotações): um painel que despacha direto
          // no clique (Substituir Tudo do Localizar) vem DEPOIS do `mousedown` que tira o foco daqui
          blur: () => {
            this.flush();
            return false;
          },
        },
      },
      onTransaction: ({ transaction, appendedTransactions }) =>
        this.onTransactions([transaction, ...appendedTransactions]),
    });
    this.baseDoc = this.editor.state.doc;
    this.applyVars();
    this.unlistenEscape = this.listenEscape(opts.element.ownerDocument.defaultView);
    this.unregisterFlush = st.registerFlush(() => this.flush());
    this.unsubscribe = opts.store.subscribe((s, prev) => this.onStore(s, prev));
    setActiveTextSession(opts.store, this);
    this.release = opts.suspend?.() ?? null;
    this.applyStart(opts.start ?? { mode: 'end' });
    this.publishState();
  }

  get view(): EditorView {
    return this.editor.view;
  }

  /** Há digitação ainda não despachada? */
  get pending(): boolean {
    return this.dirty;
  }

  // -------------------------------------------------------------------------
  // Início
  // -------------------------------------------------------------------------

  private applyStart(start: TextEditStart): void {
    const view = this.editor.view;
    const doc = view.state.doc;
    const all = TextSelection.create(doc, 1, Math.max(1, doc.content.size - 1));
    let tr: Transaction = view.state.tr;
    if (start.mode === 'all' || start.mode === 'replace') tr = tr.setSelection(all);
    else if (start.mode === 'end') tr = tr.setSelection(TextSelection.atEnd(doc));
    else {
      let pos: number | null = null;
      try {
        pos = view.posAtCoords({ left: start.x, top: start.y })?.pos ?? null;
      } catch {
        pos = null; // sem layout (testes)
      }
      tr = tr.setSelection(pos === null ? TextSelection.atEnd(doc) : TextSelection.create(doc, pos));
    }
    view.dispatch(tr);
    if (start.mode === 'point' && start.word) this.selectWord();
    if (start.mode === 'replace') this.insertPlainText(start.text);
    this.focus();
  }

  private selectWord(): void {
    const view = this.editor.view;
    const w = wordAround(view.state);
    if (w) view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, w.from, w.to)));
  }

  /**
   * Cursor no ponto da tela (e, com `word`, a palavra em volta selecionada) — o duplo clique da
   * ferramenta `select` (E05) liga a edição sem saber do texto; a camada chama isto em seguida.
   */
  placeAt(clientX: number, clientY: number, word: boolean): void {
    if (this.closed) return;
    const view = this.editor.view;
    let pos: number | null = null;
    try {
      pos = view.posAtCoords({ left: clientX, top: clientY })?.pos ?? null;
    } catch {
      pos = null; // sem layout (testes)
    }
    if (pos === null) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
    if (word) this.selectWord();
    this.focus();
  }

  /**
   * O documento mudou desde que o palco foi suspenso (despacho desta edição, desfazer/refazer,
   * Substituir…) — o slide remonta ao soltar? A camada mantém o texto renderizado escondido até
   * essa remontagem; senão o texto ANTIGO pisca depois do Esc.
   */
  get stagePending(): boolean {
    return this.docChangedSinceSuspend;
  }

  focus(): void {
    if (this.closed) return;
    try {
      this.editor.view.focus();
    } catch {
      // sem DOM de verdade
    }
  }

  // -------------------------------------------------------------------------
  // Transações do editor
  // -------------------------------------------------------------------------

  private onTransactions(trs: readonly Transaction[]): void {
    if (this.closed) return;
    let changed = false;
    for (const tr of trs) {
      if (!tr.docChanged || tr.getMeta(SYNC_META)) continue;
      this.mapping.appendMapping(tr.mapping);
      this.steps.push(...tr.steps);
      changed = true;
    }
    if (changed) {
      this.dirty = true;
      this.schedule();
    }
    this.publishState();
  }

  private schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.store.getState().flushPending();
    }, this.opts.idleMs ?? TEXT_IDLE_MS);
  }

  /** Estado dos botões (Negrito, Fonte…) na seleção de texto → `view.ext.text`. */
  private publishState(): void {
    if (this.closed) return;
    const state = this.formatState();
    const st = this.store.getState();
    if (!sameFormatState(textExtState(st.view.ext), state)) st.setViewExt(TEXT_EXT, state);
  }

  formatState(): TextFormatState {
    return selectionFormatState(this.editor.state);
  }

  hasRange(): boolean {
    return !this.editor.state.selection.empty;
  }

  /** Seleciona o texto TODO da forma (Selecionar Tudo com o texto em edição, como no PowerPoint). */
  selectAll(): boolean {
    if (this.closed) return false;
    const view = this.editor.view;
    const doc = view.state.doc;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(doc, 1, Math.max(1, doc.content.size - 1))));
    this.focus();
    return true;
  }

  // -------------------------------------------------------------------------
  // Despacho (edição pendente)
  // -------------------------------------------------------------------------

  /** Descarrega a digitação pendente (`registerFlush`). */
  flush(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (!this.dirty || this.closed) return;
    this.commit({ coalesceKey: `text:${this.id}` });
  }

  private rebase(doc: PMNode): void {
    this.baseDoc = doc;
    this.mapping = new Mapping();
    this.steps = [];
    this.dirty = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }

  private commit(opts: {
    coalesceKey?: string;
    label?: string;
    fonts?: Readonly<Record<string, FontSubstitution>>;
    /** Passos que entram ANTES do texto, no MESMO commit (uma entrada — pedido E11 (2)). */
    before?: readonly BatchStep[];
  }): void {
    const st = this.store.getState();
    const o = st.doc ? readObject(st.doc, this.slide, this.id) : null;
    const pmDoc = this.editor.state.doc;
    if (!o || o.kind !== 'shape') {
      this.rebase(pmDoc);
      return;
    }
    let body = nodeToBody(pmDoc, this.base);
    if (deepEqual(body, normalizeRuns(this.base)) || (!o.text && isEmptyBody(body))) {
      this.rebase(pmDoc);
      return;
    }
    const shape = o as unknown as ShapeObject;
    const fit = this.opts.measurer?.fit(shape, body) ?? null;
    body = withFit(body, fit);
    const h = body.autofit === 'shape' && fit?.h !== undefined && Math.abs(fit.h - o.h) >= 0.25 ? fit.h : undefined;
    const fonts = { ...this.missingFonts(body), ...opts.fonts };
    const remap = pmTextRemap(this.baseDoc, pmDoc, this.mapping);
    const scaleBefore = this.base.fontScale;
    this.rebase(pmDoc);
    this.base = body;
    this.pendingRef = body;
    const args = {
      slide: this.slide,
      id: this.id,
      text: body,
      remap,
      ...(h !== undefined ? { h } : {}),
      ...(opts.label ? { label: opts.label } : {}),
      ...(Object.keys(fonts).length ? { fonts } : {}),
    };
    const dopts = opts.coalesceKey !== undefined ? { coalesceKey: opts.coalesceKey } : undefined;
    const ok = opts.before?.length
      ? st.dispatchBatch(opts.label ?? 'Editar texto', [...opts.before, step(setTextBody, args)], dopts)
      : st.dispatch(setTextBody, args, dopts);
    this.pendingRef = undefined;
    if (ok) this.knownRef = body;
    this.applyVars();
    if (h !== undefined || body.fontScale !== scaleBefore) this.refreshStage();
  }

  /** Famílias usadas no corpo que o projeto ainda não substitui (texto novo em Calibri…). */
  private missingFonts(body: TextBody): Record<string, FontSubstitution> {
    const subs = this.store.getState().doc?.project.fonts.substitutions ?? {};
    const out: Record<string, FontSubstitution> = {};
    for (const p of body.paragraphs) {
      for (const s of [...p.runs, ...(p.endStyle ? [p.endStyle] : [])]) {
        if (s.font === NEW_TEXT_FONT && !subs[s.font]) out[s.font] = { family: 'Carlito', metricCompatible: true };
      }
    }
    return out;
  }

  /** O palco volta a desenhar uma vez (a forma mudou de altura/escala) e segue suspenso. */
  private refreshStage(): void {
    if (!this.release || !this.opts.suspend) return;
    this.release();
    this.release = this.opts.suspend();
    this.docChangedSinceSuspend = false;
  }

  private applyVars(): void {
    const dom = this.editor.view.dom as HTMLElement;
    const normal = this.base.autofit === 'normal';
    dom.style.setProperty('--nv-fs', String(normal ? (this.base.fontScale ?? 1) : 1));
    dom.style.setProperty('--nv-ln', String(normal ? 1 - (this.base.lineSpaceReduction ?? 0) : 1));
  }

  // -------------------------------------------------------------------------
  // Sincronia com o store
  // -------------------------------------------------------------------------

  private onStore(s: StoreState, prev: StoreState): void {
    if (this.closed) return;
    if (
      !s.doc ||
      s.view.editingText !== this.id ||
      s.selection.slide !== this.slide ||
      // a edição é de UMA forma selecionada: Selecionar Tudo da faixa, Ctrl+clique etc. saem dela
      s.selection.objects.length !== 1 ||
      s.selection.objects[0] !== this.id ||
      s.view.focus === 'slides'
    ) {
      this.closeSoon(!!s.doc);
      return;
    }
    if (s.doc === prev.doc) return;
    this.docChangedSinceSuspend = true;
    const o = readObject(s.doc, this.slide, this.id);
    if (!o || o.kind !== 'shape') {
      this.closeSoon(false);
      return;
    }
    this.ctx.substitutions = s.doc.project.fonts.substitutions;
    if (o.text === this.knownRef || o.text === this.pendingRef) {
      this.knownRef = o.text;
      return;
    }
    const text = (o.text as TextBody | undefined) ?? null;
    if (this.dirty && this.merge(text, o)) return;
    this.reload(text, o);
  }

  /**
   * Mudança de fora com digitação PENDENTE (quem despachou não descarregou antes — EDITOR §4.7):
   * reaplica a digitação por cima do texto novo, que continua pendente (despacha no ocioso/flush
   * como sempre, numa entrada própria). `false` = os passos locais não reproduzem o editor (recarrega).
   */
  private merge(text: TextBody | null, o: ReadonlyObject): boolean {
    const view = this.editor.view;
    const old = view.state;
    const nextBase = text ?? defaultTextBodyFor(o);
    const theirs = bodyToNode(nextBase, old.schema);
    const r = rebaseLocal(this.baseDoc, this.steps, theirs);
    if (!r) return false;
    const max = r.doc.content.size - 1;
    const clamp = (n: number): number => Math.max(1, Math.min(n, max));
    const tr = old.tr.replaceWith(0, old.doc.content.size, r.doc.content).setMeta(SYNC_META, true);
    try {
      tr.setSelection(
        TextSelection.create(
          tr.doc,
          clamp(r.mapping.map(old.selection.anchor)),
          clamp(r.mapping.map(old.selection.head)),
        ),
      );
    } catch {
      tr.setSelection(TextSelection.atEnd(tr.doc));
    }
    view.dispatch(tr);
    this.knownRef = text ?? undefined;
    this.base = nextBase;
    this.ctx.wrap = this.base.wrap;
    this.baseDoc = theirs;
    this.steps = r.steps;
    this.mapping = new Mapping(r.steps.map((s) => s.getMap()));
    this.dirty = !view.state.doc.eq(theirs);
    if (this.dirty) this.schedule();
    else if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.applyVars();
    this.publishState();
    if (r.lost > 0) {
      // depois do aviso do comando de fora (estamos dentro da assinatura do store)
      queueMicrotask(() =>
        this.store
          .getState()
          .notify('warning', 'Parte do texto digitado caiu num trecho trocado ao mesmo tempo e não foi mantida.'),
      );
    }
    return true;
  }

  /** Recarrega do `TextBody` (mudança de fora: desfazer, Substituir…), mantendo o cursor. */
  private reload(text: TextBody | null, o: ReadonlyObject): void {
    const view = this.editor.view;
    const old = view.state;
    const anchor = posToChar(old.doc, old.selection.anchor);
    const head = posToChar(old.doc, old.selection.head);
    this.knownRef = text ?? undefined;
    this.base = text ?? defaultTextBodyFor(o);
    this.ctx.wrap = this.base.wrap;
    const fresh = bodyToNode(this.base, view.state.schema);
    const tr = old.tr.replaceWith(0, old.doc.content.size, fresh.content).setMeta(SYNC_META, true);
    const max = tr.doc.content.size - 1;
    const clamp = (n: number): number => Math.max(1, Math.min(n, max));
    try {
      tr.setSelection(TextSelection.create(tr.doc, clamp(charToPos(tr.doc, anchor)), clamp(charToPos(tr.doc, head))));
    } catch {
      tr.setSelection(TextSelection.atEnd(tr.doc));
    }
    view.dispatch(tr);
    this.rebase(view.state.doc);
    this.applyVars();
    this.publishState();
  }

  // -------------------------------------------------------------------------
  // Formatação na seleção de texto
  // -------------------------------------------------------------------------

  applyRunChange(
    change: RunStyleChange,
    label: string,
    fonts?: Readonly<Record<string, FontSubstitution>>,
    before?: readonly BatchStep[],
  ): void {
    if (this.closed) return;
    this.flush();
    const tr = runChangeTransaction(this.editor.state, change);
    if (!tr) return;
    this.editor.view.dispatch(tr);
    // `before`: passos do MESMO gesto (as regras do Link de trecho) — uma entrada com o texto; sem mudança no
    // texto, nada (as regras sozinhas não valem)
    if (tr.docChanged) this.commit({ label, ...(fonts ? { fonts } : {}), ...(before?.length ? { before } : {}) });
    this.publishState();
  }

  applyParagraphChange(change: ParagraphChange, label: string): void {
    if (this.closed) return;
    this.flush();
    const tr = paragraphChangeTransaction(this.editor.state, change);
    if (!tr) return;
    this.editor.view.dispatch(tr);
    this.commit({ label });
    this.publishState();
  }

  // -------------------------------------------------------------------------
  // Teclado, colar
  // -------------------------------------------------------------------------

  private onKeyDown(view: EditorView, event: KeyboardEvent): boolean {
    if (event.isComposing) return false;
    // A seleção que o navegador moveu sozinho (Ctrl+End, Shift+setas, clique) só entra no estado do
    // ProseMirror no `selectionchange`, que é ASSÍNCRONO: uma tecla logo em seguida (Ctrl+End e
    // Enter; Shift+→ e Ctrl+N) agiria na seleção ANTIGA — medido no Edge: F2 (tudo selecionado),
    // Ctrl+End e Enter apagava o texto. O `forceFlush` do ProseMirror no keydown só age com um
    // `flush` já agendado; aqui lemos a seleção do DOM antes de tratar a tecla.
    syncDomSelection(view);
    // W18 (avancado-03): cursor do DOM dentro de um marcador (Home do navegador, clique no número) → começo do texto
    caretOutOfBullet(view);
    const key = shortcutOf(event);
    if (!key) return false;
    const state = view.state;
    // Selecionar Tudo DENTRO do texto, pelas teclas do perfil (português: Ctrl+T, como o PowerPoint;
    // sem isto o Ctrl+T sobe e, na janela de aplicativo, abre outra janela do navegador)
    if (SELECT_ALL_KEYS[this.store.getState().view.keyboardProfile].includes(key)) return this.selectAll();
    switch (key) {
      case 'Escape':
        this.close('escape');
        return true;
      case 'Home':
      case 'Shift+Home':
        return homeInBulletParagraph(view, key === 'Shift+Home');
      case 'Ctrl+Z':
        this.store.getState().undo();
        return true;
      case 'Ctrl+Y':
      case 'Ctrl+Shift+Z':
        this.store.getState().redo();
        return true;
      case 'Enter':
        this.splitParagraph(view);
        return true;
      case 'Shift+Enter':
        view.dispatch(state.tr.replaceSelectionWith(state.schema.nodes[HARD_BREAK]!.create(), true).scrollIntoView());
        return true;
      case 'Tab':
        if (this.listStep(1)) return true;
        view.dispatch(state.tr.insertText('\t').scrollIntoView());
        return true;
      case 'Shift+Tab':
        this.listStep(-1);
        return true;
      case 'Backspace':
        return chainCommands(deleteSelection, joinBackward, selectNodeBackward)(state, view.dispatch);
      case 'Delete':
        return chainCommands(deleteSelection, joinForward, selectNodeForward)(state, view.dispatch);
      case 'Ctrl+Enter':
        // Nova Fala (E15/V03) é do app: roteada ao REGISTRO (o ProseMirror faz `preventDefault` em todo Enter que
        // não trata, e a tecla chegava à janela já segurada); tecla segurada = uma fala só; sem comando que trate,
        // a quebra que o navegador faria é segurada
        if (event.repeat) return true;
        if (this.opts.appKey?.(event)) return true;
        this.ctrlEnter = true;
        return false;
    }
    const handled = this.opts.shortcut?.(key) ?? false;
    // Ctrl+B/I/Y/Z que o texto não usa: o ProseMirror segura a tecla do navegador mesmo assim (`captureKeyDown`) e o
    // atalho do APP não rodava — no perfil português, o Ctrl+B do Salvar com o texto em edição (verificador da W7)
    if (!handled && EDITOR_CAPTURED_KEYS.has(key)) yieldKeyToApp(event);
    return handled;
  }

  /**
   * W18 (avancado-07): Tab no COMEÇO de um item com marcador (ou com vários itens selecionados) desce um nível da lista;
   * Shift+Tab num item com marcador sobe um — como no PowerPoint. `false` = não é o caso (o Tab insere a tabulação).
   */
  private listStep(step: 1 | -1): boolean {
    const state = this.editor.view.state;
    const sel = state.selection;
    const paragraphs = selectedParagraphs(state);
    if (!paragraphs.length || !paragraphs.every(({ node }) => drawsBullet(node))) return false;
    const several = sel.$from.parent !== sel.$to.parent;
    if (step > 0 && !several && sel.from !== sel.$from.start()) return false;
    this.applyParagraphChange({ listIndent: step }, step > 0 ? 'Aumentar Nível da Lista' : 'Diminuir Nível da Lista');
    return true;
  }

  /** Enter: parágrafo novo com as MESMAS propriedades (alinhamento, marcadores…) e o estilo do cursor. */
  private splitParagraph(view: EditorView): void {
    const state = view.state;
    const marks = state.storedMarks ?? state.selection.$from.marks();
    const tr = state.tr;
    if (!state.selection.empty) tr.deleteSelection();
    const $pos = tr.selection.$from;
    const p = $pos.parent;
    if (p.type.name !== NV_PARAGRAPH) return;
    tr.split($pos.pos, 1, [{ type: p.type, attrs: { ...p.attrs, phantom: null } }]);
    if (marks.length) tr.ensureMarks(marks);
    view.dispatch(tr.scrollIntoView());
  }

  private onBeforeInput(e: InputEvent): boolean {
    if (this.ctrlEnter && (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak')) {
      e.preventDefault();
      return true;
    }
    if (e.inputType === 'historyUndo' || e.inputType === 'historyRedo') {
      e.preventDefault();
      if (e.inputType === 'historyUndo') this.store.getState().undo();
      else this.store.getState().redo();
      return true;
    }
    return false;
  }

  private onPaste(_view: EditorView, event: ClipboardEvent): boolean {
    this.insertPlainText(event.clipboardData?.getData('text/plain') ?? '');
    return true;
  }

  /** Insere texto PURO com o estilo do cursor (linhas viram parágrafos com as propriedades do atual). */
  insertPlainText(raw: string): void {
    const view = this.editor.view;
    const state = view.state;
    const text = raw
      .replace(/\r\n?|[\u2028\u2029\u000B]/g, '\n')
      .replace(/[\u0000-\u0008\u000C\u000E-\u001F\u007F]/g, '');
    const schema = state.schema;
    const mark = runMark(schema, cursorStyle(state));
    const parent = state.selection.$from.parent;
    const attrs = parent.type.name === NV_PARAGRAPH ? { ...parent.attrs, phantom: null } : null;
    const paragraphs = text
      .split('\n')
      .map((line) => schema.nodes[NV_PARAGRAPH]!.create(attrs, line ? schema.text(line, [mark]) : null));
    const tr = state.tr.replaceSelection(new Slice(Fragment.from(paragraphs), 1, 1));
    view.dispatch(tr.scrollIntoView());
  }

  // -------------------------------------------------------------------------
  // Fim
  // -------------------------------------------------------------------------

  /**
   * Esc com o foco no texto, na CAPTURA da janela (antes de qualquer ouvinte do documento): a dica
   * (Tooltip do Fluent) de um botão da faixa/barra de Acesso Rápido sob o mouse faz `preventDefault`
   * no Esc na captura do `document`, e o ProseMirror ignora tecla já tratada — era preciso um 2º Esc
   * (medido no Edge). As KeyTips do app (captura registrada antes) continuam com a prioridade.
   */
  private listenEscape(win: (Window & typeof globalThis) | null): () => void {
    if (!win) return () => undefined;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (this.closed || e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      const target = e.target as Node | null;
      if (!target || !this.editor.view.dom.contains(target)) return;
      e.preventDefault();
      this.close('escape');
    };
    win.addEventListener('keydown', onKeyDown, { capture: true });
    return () => win.removeEventListener('keydown', onKeyDown, { capture: true });
  }

  private closeSoon(flush: boolean): void {
    if (this.closing || this.closed) return;
    this.closing = true;
    queueMicrotask(() => this.close('other', flush));
  }

  /** Descarrega o pendente e encerra (Esc, clique fora, outro slide, objeto excluído…). */
  close(reason: 'escape' | 'other' = 'other', flush = true): void {
    if (this.closed) return;
    if (flush) this.flush();
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.unlistenEscape();
    this.unregisterFlush();
    this.unsubscribe();
    if (activeTextSession(this.store) === this) setActiveTextSession(this.store, null);
    this.editor.destroy();
    this.release?.();
    this.release = null;
    const st = this.store.getState();
    if (st.view.ext[TEXT_EXT] !== undefined && st.view.ext[TEXT_EXT] !== null) st.setViewExt(TEXT_EXT, null);
    if (st.view.editingText === this.id) st.setView({ editingText: null });
    this.opts.onClose?.(reason);
  }

  get isClosed(): boolean {
    return this.closed;
  }
}
