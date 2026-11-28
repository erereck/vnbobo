/**
 * Estado de VISÃO da janela **Dados** (F6, L05 — Jogo › Dados, `game.data`): aberta ou não e a tabela mostrada
 * (`view.ext.data`). Nada de documento aqui (comandos em `doc/commands/data.ts`).
 */
import type { TableId } from '@vnbobo/format';
import type { EditorStore, ViewState } from '../doc/store.ts';

/** `view.ext.data`. */
export const DATA_EXT = 'data';

/** ID da janela modal (pelo store). */
export const DATA_MODAL = 'data.window';

export interface DataViewExt {
  readonly open?: boolean | undefined;
  /** Tabela mostrada (padrão: a 1ª). */
  readonly table?: TableId | undefined;
}

const EMPTY: DataViewExt = Object.freeze({});

export function dataExt(view: Pick<ViewState, 'ext'>): DataViewExt {
  return (view.ext[DATA_EXT] as DataViewExt | undefined) ?? EMPTY;
}

function setDataExt(store: EditorStore, patch: Partial<DataViewExt>): void {
  const st = store.getState();
  const next: Record<string, unknown> = { ...dataExt(st.view), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
  st.setViewExt(DATA_EXT, next);
}

/** Abre a janela Dados (numa tabela, se dada). */
export function openData(store: EditorStore, table?: TableId): void {
  setDataExt(store, { open: true, ...(table ? { table } : {}) });
}

/** Fecha a janela Dados. */
export function closeData(store: EditorStore): void {
  setDataExt(store, { open: undefined });
}

/** Mostra outra tabela na janela. */
export function showTable(store: EditorStore, table: TableId | undefined): void {
  setDataExt(store, { table });
}
