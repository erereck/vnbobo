/**
 * Comandos do PAINEL DE SELEÇÃO (dono: E07 — PLANO_F4 §3): Mostrar Tudo / Ocultar Tudo, ocultar e
 * bloquear os selecionados, Renomear. Usados pelos botões do painel, pelo menu de contexto dele
 * (`panes/selection/selection.menu.ts`) e pela caixa Pesquisar. O olho de cada linha é o MESMO
 * campo `hidden` que o jogo usa; o cadeado é `locked` (só no editor: não move no palco).
 *
 * Sem atalho de teclado próprio: F2 (Renomear) é tratado pela lista do painel quando ela tem o
 * foco — fora dela, F2 é "Editar Texto" (E09) ou "Renomear Slide" (E04).
 */
import type { ObjectId, Slide } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { deleteObjects, setObjectsHidden, setObjectsLocked } from '../doc/commands/objects.ts';
import { subtreeIds } from '../doc/ids.ts';
import { countRefs, incomingObjectRefs } from '../doc/refs.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { paneTree, revealRow } from '../panes/selection/model.ts';
import { selectionPaneView, setSelectionPaneView } from '../panes/selection/view.ts';
import { activeSlide, objectsSelected, st } from './helpers.ts';
import type { UiCommand } from './registry.ts';

/** Slide visto ativo. */
function visible(env: EditorEnv): Slide | null {
  const s = st(env);
  return viewSlide(s.doc, s.selection.slide);
}

/** Todos os objetos do slide (inclusive filhos de grupos). */
function everyObject(slide: Slide): ObjectId[] {
  return paneTree(slide).rows.map((r) => r.id);
}

/** Objetos selecionados que estão no slide visto (seleção velha é ignorada). */
function selectedObjects(env: EditorEnv): { slide: Slide; ids: ObjectId[] } | null {
  const slide = visible(env);
  if (!slide) return null;
  const tree = paneTree(slide);
  const ids = st(env).selection.objects.filter((id) => tree.byId.has(id));
  return ids.length ? { slide, ids } : null;
}

/** Mostrar Tudo (`hidden: false` em todos os objetos do slide) ou Ocultar Tudo. */
export function setAllHidden(env: EditorEnv, hidden: boolean): boolean {
  const slide = visible(env);
  if (!slide) return false;
  const tree = paneTree(slide);
  const ids = everyObject(slide).filter((id) => (tree.byId.get(id)?.object.hidden === true) !== hidden);
  if (!ids.length) return false;
  return st(env).dispatch(setObjectsHidden, { slide: slide.id, ids, hidden });
}

/** Alterna `hidden` dos objetos (todos passam a ocultos se algum estiver visível). */
export function toggleHidden(env: EditorEnv, ids?: readonly ObjectId[]): boolean {
  const sel = ids ? { slide: visible(env), ids } : selectedObjects(env);
  if (!sel?.slide || !sel.ids.length) return false;
  const tree = paneTree(sel.slide);
  const hide = sel.ids.some((id) => tree.byId.get(id)?.object.hidden !== true);
  return st(env).dispatch(setObjectsHidden, { slide: sel.slide.id, ids: sel.ids, hidden: hide });
}

/** Alterna `locked` dos objetos (todos passam a travados se algum estiver solto). */
export function toggleLocked(env: EditorEnv, ids?: readonly ObjectId[]): boolean {
  const sel = ids ? { slide: visible(env), ids } : selectedObjects(env);
  if (!sel?.slide || !sel.ids.length) return false;
  const tree = paneTree(sel.slide);
  const lock = sel.ids.some((id) => tree.byId.get(id)?.object.locked !== true);
  return st(env).dispatch(setObjectsLocked, { slide: sel.slide.id, ids: sel.ids, locked: lock });
}

/**
 * Exclui os selecionados (Delete com o foco na lista do painel — as teclas sem Ctrl numa linha da
 * árvore são da lista, não do atalho global). Mesmo aviso do palco: quantas ações de outros
 * objetos/slides ainda citam o excluído.
 */
export function deleteSelected(env: EditorEnv): boolean {
  const sel = selectedObjects(env);
  if (!sel) return false;
  const removed = new Set<ObjectId>();
  const tree = paneTree(sel.slide);
  for (const id of sel.ids) {
    const o = tree.byId.get(id)?.object;
    if (o) for (const x of subtreeIds(o)) removed.add(x);
  }
  const s = st(env);
  if (!s.dispatch(deleteObjects, { slide: sel.slide.id, ids: sel.ids })) return false;
  const after = st(env).doc;
  const n = after ? countRefs(incomingObjectRefs(after, removed)) : 0;
  if (n) {
    s.notify(
      'warning',
      `${n} ${n === 1 ? 'ação ainda cita' : 'ações ainda citam'} o objeto excluído (Verificar Jogo mostra; Ctrl+Z desfaz).`,
    );
  }
  return true;
}

/**
 * Começa a renomear `id` (abre o Painel de Seleção se estiver fechado). A linha precisa APARECER para
 * o campo existir: o filtro que a esconde sai e os grupos recolhidos acima dela abrem (`revealRow`);
 * o campo, ao receber o foco, rola a lista até ela. Objeto fora do slide visto: nada acontece.
 */
export function startRename(env: EditorEnv, id: ObjectId): boolean {
  const slide = visible(env);
  if (!slide) return false;
  const tree = paneTree(slide);
  if (!tree.byId.has(id)) return false;
  const s = st(env);
  if (s.view.taskPane !== 'selection') s.setView({ taskPane: 'selection' });
  setSelectionPaneView(env.store, { ...revealRow(tree, selectionPaneView(st(env).view), id), renaming: id });
  return true;
}

const anyHidden = (env: EditorEnv): boolean => {
  const slide = visible(env);
  return !!slide && paneTree(slide).rows.some((r) => r.object.hidden === true);
};
const anyVisible = (env: EditorEnv): boolean => {
  const slide = visible(env);
  return !!slide && paneTree(slide).rows.some((r) => r.object.hidden !== true);
};
const allSelected = (env: EditorEnv, key: 'hidden' | 'locked'): boolean => {
  const sel = selectedObjects(env);
  if (!sel) return false;
  const tree = paneTree(sel.slide);
  return sel.ids.every((id) => tree.byId.get(id)?.object[key] === true);
};

export const COMMANDS: readonly UiCommand[] = [
  {
    id: 'selectionPane.showAll',
    label: 'Mostrar Tudo',
    tip: 'Mostra todos os objetos do slide (inclusive os de dentro dos grupos).',
    enabled: anyHidden,
    run: (env) => void setAllHidden(env, false),
  },
  {
    id: 'selectionPane.hideAll',
    label: 'Ocultar Tudo',
    tip: 'Oculta todos os objetos do slide. Oculto = começa invisível no jogo (uma ação "Mostrar" pode revelá-lo).',
    enabled: anyVisible,
    run: (env) => void setAllHidden(env, true),
  },
  {
    id: 'selectionPane.toggleHidden',
    label: 'Ocultar',
    tip: 'Oculta (ou mostra) os objetos selecionados — o mesmo "oculto" que o jogo usa.',
    enabled: objectsSelected,
    checked: (env) => allSelected(env, 'hidden'),
    run: (env) => void toggleHidden(env),
  },
  {
    id: 'selectionPane.toggleLocked',
    label: 'Bloquear',
    tip: 'Bloqueia (ou desbloqueia) os objetos selecionados: não se movem nem mudam de tamanho no palco.',
    enabled: objectsSelected,
    checked: (env) => allSelected(env, 'locked'),
    run: (env) => void toggleLocked(env),
  },
  {
    id: 'selectionPane.rename',
    label: 'Renomear',
    tip: 'Muda o nome do objeto no Painel de Seleção (duplo clique ou F2 na lista).',
    enabled: (env) => !!selectedObjects(env) && st(env).selection.objects.length === 1,
    run: (env) => {
      const id = activeSlide(env) ? st(env).selection.objects[0] : undefined;
      if (id) startRename(env, id);
    },
  },
];
