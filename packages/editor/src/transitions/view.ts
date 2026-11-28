/**
 * Estado de VISÃO das transições (`view.ext.transition`; dono: E10) — fora do documento e da história:
 * o pedido de **Visualizar** (quem toca é a camada `canvas/layers/motion.tsx`, que tem o palco) e a
 * pergunta do "Ao tocar em qualquer lugar" (`advance.overlay.tsx`).
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import { nextPreviewToken } from '../animation/view.ts';
import type { EditorEnv } from '../app/env.tsx';
import type { ViewState } from '../doc/store.ts';

/** Pergunta aberta: os slides a ligar e os objetos com clique que ainda não são `ui`. */
export interface TapQuestion {
  readonly slides: readonly SlideId[];
  readonly objects: readonly { readonly slide: SlideId; readonly id: ObjectId; readonly name: string }[];
}

export interface TransitionViewExt {
  /** Pedido de Visualizar (o palco toca); `token` muda a cada clique e nunca se repete. */
  readonly preview: { readonly slide: SlideId; readonly token: number } | null;
  readonly playing: boolean;
  readonly ask: TapQuestion | null;
}

export const TRANSITION_EXT = 'transition';
export const TRANSITION_DEFAULTS: TransitionViewExt = Object.freeze({ preview: null, playing: false, ask: null });

export function transitionExt(view: Pick<ViewState, 'ext'>): TransitionViewExt {
  return (view.ext[TRANSITION_EXT] as TransitionViewExt | undefined) ?? TRANSITION_DEFAULTS;
}

export function setTransitionExt(env: Pick<EditorEnv, 'store'>, patch: Partial<TransitionViewExt>): void {
  const s = env.store.getState();
  s.setViewExt(TRANSITION_EXT, { ...transitionExt(s.view), ...patch });
}

export function requestTransitionPreview(env: Pick<EditorEnv, 'store'>, slide: SlideId): void {
  const st = env.store.getState();
  st.flushPending();
  // token que nunca se repete (`nextPreviewToken`): o palco ignora um pedido com o token já tocado
  setTransitionExt(env, { preview: { slide, token: nextPreviewToken() } });
}

/** Abre a pergunta do "Ao tocar em qualquer lugar". */
export function askTapAnywhere(env: Pick<EditorEnv, 'store'>, q: TapQuestion): void {
  setTransitionExt(env, { ask: q });
}
