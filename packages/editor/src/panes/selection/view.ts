/**
 * Estado de VISÃO do Painel de Seleção (`view.ext.selectionPane` — PLANO_F4 §1.12): filtro por
 * nome, grupos recolhidos e o objeto em "Renomear". Nada disso entra no documento nem na história.
 */
import type { ObjectId } from '@vnbobo/format';
import type { EditorStore, ViewState } from '../../doc/store.ts';

export const SELECTION_PANE_EXT = 'selectionPane';

export interface SelectionPaneView {
  /** Texto do filtro por nome ('' = sem filtro). */
  readonly filter: string;
  /** Grupos recolhidos (IDs de objeto são únicos no projeto: vale para todos os slides). */
  readonly collapsed: readonly ObjectId[];
  /** Objeto com o nome em edição (Renomear: duplo clique, F2 ou menu). */
  readonly renaming: ObjectId | null;
}

export const DEFAULT_SELECTION_PANE_VIEW: SelectionPaneView = Object.freeze({
  filter: '',
  collapsed: Object.freeze([]) as readonly ObjectId[],
  renaming: null,
});

/** Leitura tipada (referência ESTÁVEL: pode ser devolvida por um seletor do zustand). */
export function selectionPaneView(view: Pick<ViewState, 'ext'>): SelectionPaneView {
  return (view.ext[SELECTION_PANE_EXT] as SelectionPaneView | undefined) ?? DEFAULT_SELECTION_PANE_VIEW;
}

export function setSelectionPaneView(store: EditorStore, patch: Partial<SelectionPaneView>): void {
  const st = store.getState();
  const cur = selectionPaneView(st.view);
  const next = { ...cur, ...patch };
  if (next.filter === cur.filter && next.collapsed === cur.collapsed && next.renaming === cur.renaming) return;
  st.setViewExt(SELECTION_PANE_EXT, next);
}
