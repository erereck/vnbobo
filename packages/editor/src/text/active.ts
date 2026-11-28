/**
 * Sessão de edição de texto ATIVA (uma por store: o editor no lugar de `view.editingText`). Os
 * botões de Fonte/Parágrafo, o Link de trecho (E11) e o Falante (E15) perguntam aqui se há texto
 * em edição — com sessão, agem na SELEÇÃO DE TEXTO; sem, na forma inteira.
 */
import type { FontSubstitution } from '@vnbobo/format';
import type { ParagraphChange, RunStyleChange } from '../doc/commands/text.ts';
import type { EditorStore } from '../doc/store.ts';
import type { BatchStep } from '../doc/transaction.ts';
import type { TextFormatState } from './selection-format.ts';

/** O que os outros módulos usam da sessão (a classe fica em `session.ts`). */
export interface ActiveTextSession {
  readonly slide: string;
  readonly id: string;
  /**
   * Aplica uma mudança de estilo de trecho à seleção de texto (um desfazer). `before` = passos do mesmo gesto que
   * entram no MESMO commit (as regras do Link de trecho — pedido E11 (2), V03).
   */
  applyRunChange(
    change: RunStyleChange,
    label: string,
    fonts?: Readonly<Record<string, FontSubstitution>>,
    before?: readonly BatchStep[],
  ): void;
  /** Aplica uma mudança de parágrafo aos parágrafos da seleção (um desfazer). */
  applyParagraphChange(change: ParagraphChange, label: string): void;
  /** Estado dos botões para a seleção de texto atual. */
  formatState(): TextFormatState;
  /** Há texto selecionado (não só o cursor)? */
  hasRange(): boolean;
  /**
   * Seleciona o texto TODO da forma em edição (`true` = feito). Para o Selecionar Tudo da faixa
   * (`object.selectAll`, E05) agir no texto com edição, como no PowerPoint e como o Ctrl+T/Ctrl+A.
   */
  selectAll(): boolean;
  /** Devolve o foco ao texto (depois de uma caixa da faixa). */
  focus(): void;
  /** Descarrega a digitação pendente e encerra a edição. */
  close(): void;
}

const sessions = new WeakMap<EditorStore, ActiveTextSession>();

export function activeTextSession(store: EditorStore): ActiveTextSession | null {
  return sessions.get(store) ?? null;
}

export function setActiveTextSession(store: EditorStore, session: ActiveTextSession | null): void {
  if (session) sessions.set(store, session);
  else sessions.delete(store);
}

/** Como a edição começa (docs/EDITOR.md §3.4). */
export type TextEditStart =
  /** F2: todo o texto selecionado (como no PowerPoint). */
  | { mode: 'all' }
  /** Digitar com a forma selecionada: o que foi digitado SUBSTITUI o texto. */
  | { mode: 'replace'; text: string }
  /** Duplo clique: cursor no ponto (tela) e, com `word`, a palavra selecionada. */
  | { mode: 'point'; x: number; y: number; word?: boolean }
  /** Cursor no fim. */
  | { mode: 'end' };

const starts = new WeakMap<EditorStore, { id: string; start: TextEditStart }>();

/**
 * Entra na edição de texto do objeto (`view.editingText`), dizendo como começar. A camada do palco
 * (`canvas/layers/text.tsx`) cria a sessão e consome o pedido.
 */
export function beginTextEdit(store: EditorStore, id: string, start: TextEditStart): void {
  starts.set(store, { id, start });
  const st = store.getState();
  st.setView({ editingText: id, focus: 'canvas' });
}

/** Pedido de início para `id` (consumido: só vale uma vez). */
export function takeTextStart(store: EditorStore, id: string): TextEditStart | null {
  const s = starts.get(store);
  starts.delete(store);
  return s && s.id === id ? s.start : null;
}

/** Estado de visão da área de texto (`view.ext.text`): o estado dos botões na seleção de texto. */
export const TEXT_EXT = 'text';

/** Estado dos botões guardado na visão (só com edição no lugar). */
export function textExtState(ext: Readonly<Record<string, unknown>>): TextFormatState | null {
  return (ext[TEXT_EXT] as TextFormatState | undefined) ?? null;
}
