/**
 * Estado de visão de ORGANIZAR e das GUIAS FIXAS (dono: E06): "Alinhar ao Slide" × "Alinhar Objetos
 * Selecionados" (`view.ext.arrange`) e as guias de desenho (`view.ext.guides`, guardadas no navegador
 * por projeto — `fixed.ts`). Nada disso é do documento (não entra na história nem no projeto).
 */
import type { EditorEnv } from '../../app/env.tsx';
import type { ViewState } from '../../doc/store.ts';
import {
  fixedGuidesOf,
  GUIDES_EXT,
  normalizeGuides,
  readStoredGuides,
  writeStoredGuides,
  type FixedGuides,
} from './fixed.ts';

export const ARRANGE_EXT = 'arrange';

export interface ArrangeViewExt {
  /** Referência de Alinhar/Distribuir (padrão do PowerPoint: os selecionados). */
  alignTo: 'selection' | 'slide';
}

const NO_ARRANGE: ArrangeViewExt = Object.freeze({ alignTo: 'selection' });

export function arrangeExt(view: Pick<ViewState, 'ext'>): ArrangeViewExt {
  return (view.ext[ARRANGE_EXT] as ArrangeViewExt | undefined) ?? NO_ARRANGE;
}

export const alignTo = (env: EditorEnv): ArrangeViewExt['alignTo'] => arrangeExt(env.store.getState().view).alignTo;

export function setAlignTo(env: EditorEnv, to: ArrangeViewExt['alignTo']): void {
  const s = env.store.getState();
  s.setViewExt(ARRANGE_EXT, { ...arrangeExt(s.view), alignTo: to });
}

/** `localStorage` (ou `null`: bloqueado, Node). */
export function browserStorage(): Storage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

function stageOf(env: EditorEnv): { w: number; h: number } {
  const p = env.store.getState().doc?.project;
  return { w: p?.stage?.w ?? 960, h: p?.stage?.h ?? 540 };
}

/** As guias do projeto aberto (as guardadas; senão as padrão no centro). */
export function guidesOf(env: EditorEnv): FixedGuides {
  return fixedGuidesOf(env.store.getState().view, stageOf(env));
}

/** Troca as guias (visão + navegador). */
export function setFixedGuides(env: EditorEnv, g: FixedGuides): void {
  const s = env.store.getState();
  const next = normalizeGuides(g);
  s.setViewExt(GUIDES_EXT, next);
  const id = s.doc?.project.id;
  if (id) writeStoredGuides(browserStorage(), id, next);
}

/** Lê as guias guardadas do projeto aberto para a visão (abrir projeto). */
export function loadStoredGuides(env: EditorEnv): void {
  const s = env.store.getState();
  const id = s.doc?.project.id;
  const stored = id ? readStoredGuides(browserStorage(), id) : null;
  s.setViewExt(GUIDES_EXT, stored ?? undefined);
}

/** Menu do palco › Adicionar Guia Vertical/Horizontal: no centro (liga Exibir › Guias). */
export function addFixedGuide(env: EditorEnv, axis: 'v' | 'h'): void {
  const g = guidesOf(env);
  const stage = stageOf(env);
  const list = axis === 'v' ? g.v : g.h;
  const size = axis === 'v' ? stage.w : stage.h;
  // no centro; se já há uma lá, um pouco ao lado (como o PowerPoint, que põe a nova junto da outra)
  let at = size / 2;
  while (list.some((x) => Math.abs(x - at) < 0.5) && at < size) at += 18;
  setFixedGuides(env, axis === 'v' ? { v: [...g.v, at], h: g.h } : { v: g.v, h: [...g.h, at] });
  if (!env.store.getState().view.guides) env.store.getState().setView({ guides: true });
}
