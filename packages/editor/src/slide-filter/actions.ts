/**
 * Ações da interface do Filtro do Slide (faixa e painel): calculam os alvos (seleção + alcance "Aplicar a") e
 * despacham UM comando (`setSlideFilter`) — uma entrada no Desfazer por mudança; arrastar um controle usa a
 * coalescência (`coalesceKey`) e vira uma entrada por gesto.
 */
import type { SlideFilter, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { setSlideFilter, type SetSlideFilterArgs } from './command.ts';
import { applyToAllTargets, filterTargets, slideFilterOf } from './model.ts';

/** Alvos de agora (seleção da faixa estendida pelo alcance). */
export function currentTargets(env: EditorEnv): SlideId[] {
  const s = env.store.getState();
  return filterTargets(s.doc, s.selection);
}

/** Aplica nos alvos de agora. Devolve se algo foi aplicado. */
export function applySlideFilter(
  env: EditorEnv,
  args: Omit<SetSlideFilterArgs, 'slides'>,
  opts: { coalesceKey?: string } = {},
): boolean {
  const slides = currentTargets(env);
  if (!slides.length) return false;
  return env.store.getState().dispatch(setSlideFilter, { ...args, slides }, opts);
}

/** "Aplicar a Todos": o filtro do slide atual em cada slide do alcance (sem alcance = o capítulo). */
export function applyFilterToAll(env: EditorEnv): boolean {
  const s = env.store.getState();
  const cur = s.selection.slide;
  if (!s.doc || !cur) return false;
  const slides = applyToAllTargets(s.doc, cur);
  if (!slides.length) return false;
  const filter: SlideFilter | null = slideFilterOf(s.doc, cur) ?? null;
  return s.dispatch(setSlideFilter, { slides, filter, label: 'Aplicar Filtro do Slide a Todos' });
}

/** "Remover Filtro" nos alvos de agora. */
export function removeSlideFilter(env: EditorEnv): boolean {
  return applySlideFilter(env, { filter: null, label: 'Remover Filtro do Slide' });
}
