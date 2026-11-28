/**
 * Estado de visão da área de MÚSICA (dono: E08): a janela "Reproduzir em Segundo Plano" aberta e o
 * que está tocando para ouvir no editor (Reprodução › Reproduzir, o ▶ do painel Músicas). Fora do
 * documento: `view.ext.music`. O som do editor é um `<audio>` só, parado ao trocar de projeto.
 */
import type { AssetId, ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import type { EditorStore, ViewState } from '../doc/store.ts';

export interface MusicViewExt {
  /** Janela "Reproduzir em Segundo Plano" aberta para este áudio. */
  background: { slide: SlideId; media: ObjectId } | null;
  /** O que toca no editor agora (asset), para os botões ▶/■. */
  playing: AssetId | null;
}

export const MUSIC_EXT = 'music';
const DEFAULTS: MusicViewExt = Object.freeze({ background: null, playing: null });

export function musicExt(view: Pick<ViewState, 'ext'>): MusicViewExt {
  return (view.ext[MUSIC_EXT] as MusicViewExt | undefined) ?? DEFAULTS;
}

export function setMusicExt(store: EditorStore, patch: Partial<MusicViewExt>): void {
  const st = store.getState();
  st.setViewExt(MUSIC_EXT, { ...musicExt(st.view), ...patch });
}

export function openBackgroundDialog(env: EditorEnv, slide: SlideId, media: ObjectId): void {
  setMusicExt(env.store, { background: { slide, media } });
}

export function closeBackgroundDialog(store: EditorStore): void {
  if (musicExt(store.getState().view).background) setMusicExt(store, { background: null });
}

// ---------------------------------------------------------------------------
// Ouvir no editor
// ---------------------------------------------------------------------------

const players = new WeakMap<EditorStore, HTMLAudioElement>();

/** Toca o áudio (URL do resolvedor do editor: `blob:` enquanto não gravado). Outro toque = troca. */
export function playPreview(env: EditorEnv, asset: AssetId, volume = 1): boolean {
  const url = env.assets?.mediaUrl(asset);
  if (!url || typeof Audio === 'undefined') return false;
  stopPreview(env.store);
  const el = new Audio(url);
  el.volume = Math.max(0, Math.min(1, volume));
  players.set(env.store, el);
  const end = (): void => {
    if (players.get(env.store) === el) {
      players.delete(env.store);
      setMusicExt(env.store, { playing: null });
    }
  };
  el.addEventListener('ended', end);
  el.addEventListener('error', end);
  setMusicExt(env.store, { playing: asset });
  void el.play().catch(end);
  return true;
}

export function stopPreview(store: EditorStore): void {
  const el = players.get(store);
  players.delete(store);
  if (el) {
    el.pause();
    el.removeAttribute('src');
  }
  if (musicExt(store.getState().view).playing) setMusicExt(store, { playing: null });
}

export function previewPlaying(store: EditorStore): AssetId | null {
  return musicExt(store.getState().view).playing;
}
