/**
 * Estado de VISÃO dos layouts de jogo (V05 — docs/PLANO_F5.md): o Slide Mestre aberto (`view.ext`), as
 * janelas "Criar layout a partir da seleção" e "Nova Fala na cena…", e a regra de QUANDO a interface
 * oferece os layouts.
 *
 * **Ordem das ondas (FORMATO §5.3.7, PLANO_F5 regra 3)**: antes da P01 no portão global, nenhum produtor
 * grava campo da F5 num projeto que ainda não usa a F5. Criar um layout faz o projeto "usar a F5" (a Nova
 * Fala da V02 passa a gravar vinculados — `usesF5`), então a interface dos layouts (Slide Mestre, Layout ▾,
 * os itens de layout do Novo Slide ▾, Criar layout a partir da seleção) só aparece HABILITADA em projeto que
 * JÁ usa a F5 — a MESMA chave da V02 (`linkedLinesFor` = `LINKED_BY_DEFAULT || usesF5`): quando o arquiteto
 * de plantão ligar `LINKED_BY_DEFAULT`, tudo abre junto, em todo projeto.
 */
import type { LayoutId, ObjectId, SlideId } from '@vnbobo/format';
import { linkedLinesFor } from '../doc/commands/link.ts';
import type { EditorDoc } from '../doc/model.ts';
import { resolvedOf } from '../doc/slide-view.ts';
import type { EditorStore, ViewState } from '../doc/store.ts';

/** A interface dos layouts vale neste documento? (ver o topo). */
export function layoutsAvailable(doc: EditorDoc | null | undefined): boolean {
  return !!doc && linkedLinesFor(doc);
}

/** Dica dos itens desabilitados por causa da ordem das ondas (sem número de tarefa no build). */
export const LAYOUTS_LATER = 'Layouts de jogo: disponível em projetos que já usam a camada de visual novel.';

/** Layout EFETIVO de um slide (gravado ou herdado; `null` = nenhum ou cadeia que não fecha). */
export function effectiveLayout(doc: EditorDoc | null | undefined, slide: SlideId | null | undefined): LayoutId | null {
  return resolvedOf(doc, slide)?.layout?.id ?? null;
}

// ---------------------------------------------------------------------------
// Slide Mestre (Exibir › Slide Mestre)
// ---------------------------------------------------------------------------

export const MASTER_VIEW = 'layoutsMaster';

export interface MasterView {
  /** O layout em edição (`null` = o 1º). */
  readonly layout: LayoutId | null;
  /** Objeto a selecionar ao abrir (selo do Painel de Seleção, "Editar no Slide Mestre"). */
  readonly object: ObjectId | null;
}

export function masterView(view: Pick<ViewState, 'ext'>): MasterView | null {
  return (view.ext[MASTER_VIEW] as MasterView | null | undefined) ?? null;
}

export function openMaster(store: EditorStore, opts: Partial<MasterView> = {}): void {
  store
    .getState()
    .setViewExt(MASTER_VIEW, { layout: opts.layout ?? null, object: opts.object ?? null } satisfies MasterView);
}

export function closeMaster(store: EditorStore): void {
  store.getState().setViewExt(MASTER_VIEW, null);
}

// ---------------------------------------------------------------------------
// Janelas
// ---------------------------------------------------------------------------

export const FROM_SELECTION_VIEW = 'layoutsFromSelection';

export interface FromSelectionView {
  readonly slide: SlideId;
  readonly ids: readonly ObjectId[];
}

export function fromSelectionView(view: Pick<ViewState, 'ext'>): FromSelectionView | null {
  return (view.ext[FROM_SELECTION_VIEW] as FromSelectionView | null | undefined) ?? null;
}

export function openFromSelection(store: EditorStore, v: FromSelectionView | null): void {
  store.getState().setViewExt(FROM_SELECTION_VIEW, v);
}

export const SCENE_PICKER_VIEW = 'layoutsScenePicker';

export interface ScenePickerView {
  /** A fala nova entra depois deste slide. */
  readonly after: SlideId;
}

export function scenePickerView(view: Pick<ViewState, 'ext'>): ScenePickerView | null {
  return (view.ext[SCENE_PICKER_VIEW] as ScenePickerView | null | undefined) ?? null;
}

export function openScenePicker(store: EditorStore, v: ScenePickerView | null): void {
  store.getState().setViewExt(SCENE_PICKER_VIEW, v);
}
