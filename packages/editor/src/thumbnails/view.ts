/**
 * Estado de VISÃO da área de miniaturas/Localizar (`view.ext`, docs/EDITOR.md §4.8): janelas
 * abertas (Renomear, Excluir e redirecionar, Substituir Fontes) e o estado do Localizar (o F3
 * usa a última busca). Nada disto entra no documento nem na história.
 */
import type { ChapterId, SectionId, SlideId } from '@vnbobo/format';
import type { EditorStore, ViewState } from '../doc/store.ts';

export type ThumbDialog =
  | { kind: 'renameSlide'; slide: SlideId }
  | { kind: 'renameSection'; chapter: ChapterId; section: SectionId }
  /** W17 (erick-04): Novo Capítulo… (depois do capítulo atual) e Renomear Capítulo… (título e início). */
  | { kind: 'newChapter'; after?: ChapterId }
  | { kind: 'chapter'; chapter: ChapterId }
  | { kind: 'deleteTo'; ids: readonly SlideId[] }
  | { kind: 'replaceFonts' };

export const THUMBS_EXT = 'thumbnails';

export interface ThumbsExt {
  readonly dialog: ThumbDialog | null;
  /** Cabeçalho de seção clicado por último (`<capítulo>/<seção>`): o menu Seção ▾ age nele. */
  readonly section?: string | null;
}

const NO_THUMBS: ThumbsExt = { dialog: null };

export function thumbsExt(view: Pick<ViewState, 'ext'>): ThumbsExt {
  return (view.ext[THUMBS_EXT] as ThumbsExt | undefined) ?? NO_THUMBS;
}

/** Abre uma janela da área (a janela chama `openModal` enquanto está aberta). */
export function openThumbDialog(store: EditorStore, dialog: ThumbDialog | null): void {
  const s = store.getState();
  s.setViewExt(THUMBS_EXT, { ...thumbsExt(s.view), dialog });
}

export const FIND_EXT = 'find';

export interface FindState {
  readonly query: string;
  readonly replacement: string;
  readonly matchCase: boolean;
  readonly wholeWord: boolean;
  /**
   * "Ignorar acentos" (desligado por padrão, como o PowerPoint: sem ele "esta" não acha "está").
   * Vale para o Localizar E o Substituir — a lista mostra exatamente o que seria trocado.
   */
  readonly ignoreAccents: boolean;
  /** Mostrar a parte "Substituir por" (Ctrl+H/Ctrl+U abre já com ela). */
  readonly showReplace: boolean;
  /** Muda a cada Ctrl+F/Ctrl+H: o painel põe o foco na caixa de texto. */
  readonly focusTick: number;
  /** Ocorrência atual (a última que o Localizar mostrou), para o F3 seguir dali. */
  readonly current: FindCursor | null;
}

export interface FindCursor {
  readonly slide: SlideId;
  readonly part: number;
  readonly start: number;
}

export const NO_FIND: FindState = {
  query: '',
  replacement: '',
  matchCase: false,
  wholeWord: false,
  ignoreAccents: false,
  showReplace: false,
  focusTick: 0,
  current: null,
};

export function findState(view: Pick<ViewState, 'ext'>): FindState {
  // sempre completo: `setFindState` grava por cima do estado atual (ou de `NO_FIND`); a MESMA
  // referência a cada leitura (o seletor do zustand exige)
  return (view.ext[FIND_EXT] as FindState | undefined) ?? NO_FIND;
}

export function setFindState(store: EditorStore, patch: Partial<FindState>): void {
  const s = store.getState();
  s.setViewExt(FIND_EXT, { ...findState(s.view), ...patch });
}
