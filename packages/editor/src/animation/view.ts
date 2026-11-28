/**
 * Estado de VISÃO das animações (`view.ext.animation`; dono: E10) — fora do documento e da história.
 *
 * - **Seleção do Painel de Animação** (`refs`): vale enquanto a seleção de objetos for a mesma de
 *   quando a pessoa clicou no painel (`objectsKey`); clicar noutro objeto no palco faz a faixa e o
 *   painel seguirem as animações DELE (como o PowerPoint).
 * - **Reproduzir** (`play`): o pedido que a camada do palco (`canvas/layers/motion.tsx`) toca com o
 *   amostrador do runtime; `playing` diz se está tocando (o botão vira "Parar").
 * - **Pincel de Animação** (`painter`): armado com a origem; o próximo objeto clicado (ou Alt+Shift+C
 *   com slides selecionados nas miniaturas) recebe — `animation/painter.ts`.
 */
import type { Effect, ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { EditorDoc } from '../doc/model.ts';
import type { Selection } from '../doc/selection.ts';
import { timelineSlide } from '../doc/slide-view.ts';
import type { ViewState } from '../doc/store.ts';
import { allEffects, sameRef, type EffectRef } from './timing.ts';

export interface AnimationPlay {
  readonly slide: SlideId;
  /** Grupo da sequência principal de onde começa (Reproduzir a partir de). */
  readonly fromGroup: number;
  /** Muda a cada pedido (o palco toca de novo); nunca se repete (`nextPreviewToken`). */
  readonly token: number;
}

export interface AnimationPainter {
  readonly slide: SlideId;
  readonly object: ObjectId;
  /** Duplo clique no botão: continua armado depois de aplicar (até Esc / clicar no botão). */
  readonly sticky: boolean;
}

export interface AnimationViewExt {
  readonly slide: SlideId | null;
  readonly refs: readonly EffectRef[];
  readonly objectsKey: string;
  readonly play: AnimationPlay | null;
  readonly playing: boolean;
  readonly painter: AnimationPainter | null;
}

export const ANIMATION_EXT = 'animation';

export const ANIMATION_DEFAULTS: AnimationViewExt = Object.freeze({
  slide: null,
  refs: [],
  objectsKey: '',
  play: null,
  playing: false,
  painter: null,
});

export function animationExt(view: Pick<ViewState, 'ext'>): AnimationViewExt {
  return (view.ext[ANIMATION_EXT] as AnimationViewExt | undefined) ?? ANIMATION_DEFAULTS;
}

export function setAnimationExt(env: Pick<EditorEnv, 'store'>, patch: Partial<AnimationViewExt>): void {
  const s = env.store.getState();
  s.setViewExt(ANIMATION_EXT, { ...animationExt(s.view), ...patch });
}

export const objectsKeyOf = (objects: readonly ObjectId[]): string => objects.join('\n');

/** As animações que a faixa e o painel editam agora: as do painel, ou as dos objetos selecionados. */
export interface ActiveEffects {
  readonly slide: SlideId | null;
  readonly refs: readonly EffectRef[];
  /** Os efeitos (na ordem das refs). */
  readonly effects: readonly Effect[];
  /** Vieram do painel (`true`) ou dos objetos selecionados. */
  readonly fromPane: boolean;
}

const EMPTY: ActiveEffects = Object.freeze({ slide: null, refs: [], effects: [], fromPane: false });
const activeMemo = new WeakMap<EditorDoc, WeakMap<Selection, WeakMap<object, ActiveEffects>>>();

export function activeEffects(
  doc: EditorDoc | null,
  selection: Selection,
  view: Pick<ViewState, 'ext'>,
): ActiveEffects {
  const slideId = selection.slide;
  const s = doc && slideId ? timelineSlide(doc, slideId) : null;
  if (!doc || !slideId || !s) return EMPTY;
  const ext = animationExt(view);
  let bySel = activeMemo.get(doc);
  if (!bySel) activeMemo.set(doc, (bySel = new WeakMap()));
  let byExt = bySel.get(selection);
  if (!byExt) bySel.set(selection, (byExt = new WeakMap()));
  const hit = byExt.get(ext);
  if (hit) return hit;
  const all = allEffects(s.timeline);
  let out: ActiveEffects;
  const paneValid =
    ext.slide === slideId &&
    ext.refs.length > 0 &&
    ext.objectsKey === objectsKeyOf(selection.objects) &&
    ext.refs.every((r) => all.some((f) => sameRef(f.ref, r)));
  if (paneValid) {
    const refs = ext.refs;
    out = {
      slide: slideId,
      refs,
      effects: refs.map((r) => all.find((f) => sameRef(f.ref, r))?.effect as Effect),
      fromPane: true,
    };
  } else {
    const objs = new Set(selection.objects);
    const mine = all.filter((f) => objs.has(f.effect.target.object));
    out = { slide: slideId, refs: mine.map((f) => f.ref), effects: mine.map((f) => f.effect), fromPane: false };
  }
  byExt.set(ext, out);
  return out;
}

/** Seleciona animações no painel (e os objetos delas no palco, como o PowerPoint). */
export function selectEffects(env: Pick<EditorEnv, 'store'>, slide: SlideId, refs: readonly EffectRef[]): void {
  const st = env.store.getState();
  const s = timelineSlide(st.doc, slide);
  const all = allEffects(s?.timeline);
  const objects: ObjectId[] = [];
  for (const r of refs) {
    const o = all.find((f) => sameRef(f.ref, r))?.effect.target.object;
    if (o && !objects.includes(o)) objects.push(o);
  }
  paneSelecting++;
  try {
    st.select({ slide, slides: st.selection.slides.includes(slide) ? st.selection.slides : [slide], objects });
  } finally {
    paneSelecting--;
  }
  setAnimationExt(env, { slide, refs: [...refs], objectsKey: objectsKeyOf(env.store.getState().selection.objects) });
}

/**
 * Seleção feita PELO PAINEL (`selectEffects`) em curso: o Pincel de Animação armado ouve a seleção e
 * não aplica quando ela muda por um clique numa linha do painel (`painter.ts`) — como no PowerPoint, o
 * pincel só aplica no clique num objeto do slide.
 */
let paneSelecting = 0;
export const selectingFromPane = (): boolean => paneSelecting > 0;

let previewSeq = 0;

/**
 * Token de um pedido de prévia (Reproduzir, Visualizar a transição): cresce sempre, nunca se repete.
 * Com `(pedido anterior ?? 0) + 1` ele voltava a 1 depois que a prévia terminava (pedido = `null`) e
 * a camada do palco, que lembra o último que tocou, ignorava o pedido novo (o botão virava "Parar" sem
 * tocar nada).
 */
export function nextPreviewToken(): number {
  return ++previewSeq;
}

/** Pede ao palco para tocar as animações do slide (a partir do grupo). */
export function requestPlay(env: Pick<EditorEnv, 'store'>, slide: SlideId, fromGroup = 0): void {
  const st = env.store.getState();
  st.flushPending();
  setAnimationExt(env, { play: { slide, fromGroup, token: nextPreviewToken() } });
}

export function stopPlay(env: Pick<EditorEnv, 'store'>): void {
  setAnimationExt(env, { play: null, playing: false });
}
