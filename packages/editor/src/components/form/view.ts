/**
 * Estado de visão dos componentes (`view.ext.components`, dono: L07): a janela do formulário aberta (qual componente,
 * em que slide, reabrindo qual raiz ou sobre qual objeto) e a janela "Cor do Texto" de um Rótulo de Variável / Campo de
 * Texto (a pendência do E14: a cor pelo menu do botão direito).
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import type { EditorStore, ViewState } from '../../doc/store.ts';

export const COMPONENTS_EXT = 'components';

/** A janela do formulário de um componente. */
export interface ComponentDialogState {
  /** `component.type`. */
  type: string;
  slide: SlideId;
  /** Reabrindo (Editar Componente…): a raiz marcada. */
  root: ObjectId | null;
  /** Componente NOVO: os objetos selecionados quando abriu (o gatilho, o objeto que vira a raiz). */
  selected: readonly ObjectId[];
}

/** A janela "Cor do Texto" (Rótulo de Variável, Campo de Texto). */
export interface TextColorDialogState {
  slide: SlideId;
  ids: readonly ObjectId[];
}

/** A janela "Rótulo de Variável" do duplo clique (o texto com {Placar} e a cor). */
export interface LabelEditState {
  slide: SlideId;
  id: ObjectId;
}

export interface ComponentsViewExt {
  dialog: ComponentDialogState | null;
  textColor: TextColorDialogState | null;
  labelEdit: LabelEditState | null;
}

export const COMPONENTS_DEFAULTS: ComponentsViewExt = Object.freeze({ dialog: null, textColor: null, labelEdit: null });

export function componentsExt(view: Pick<ViewState, 'ext'>): ComponentsViewExt {
  return (view.ext[COMPONENTS_EXT] as ComponentsViewExt | undefined) ?? COMPONENTS_DEFAULTS;
}

function setExt(store: EditorStore, patch: Partial<ComponentsViewExt>): void {
  const st = store.getState();
  st.setViewExt(COMPONENTS_EXT, { ...componentsExt(st.view), ...patch });
}

/** Abre (ou fecha, com `null`) o formulário de um componente. */
export function openComponentDialog(store: EditorStore, state: ComponentDialogState | null): void {
  setExt(store, { dialog: state });
}

/** Abre (ou fecha) a janela "Cor do Texto". */
export function openTextColorDialog(store: EditorStore, state: TextColorDialogState | null): void {
  setExt(store, { textColor: state });
}

/** Abre (ou fecha) a janela "Rótulo de Variável" do duplo clique. */
export function openLabelEdit(store: EditorStore, state: LabelEditState | null): void {
  setExt(store, { labelEdit: state });
}

/** Abre o formulário de um componente NOVO no slide ativo (com a seleção atual). */
export function openNewComponent(env: EditorEnv, type: string): boolean {
  const st = env.store.getState();
  const slide = st.selection.slide;
  if (!st.doc || !slide) return false;
  openComponentDialog(env.store, { type, slide, root: null, selected: [...st.selection.objects] });
  return true;
}
