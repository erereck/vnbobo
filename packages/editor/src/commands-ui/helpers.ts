/**
 * Ajudantes dos `UiCommand`s (leitura do store pelo ambiente). Compartilhados pelos arquivos
 * `*.commands.ts` de todas as tarefas; mudar a semântica de um deles é pedido ao E03.
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';

export const st = (env: EditorEnv) => env.store.getState();
export const hasDoc = (env: EditorEnv): boolean => st(env).doc !== null;
export const activeSlide = (env: EditorEnv): SlideId | null => st(env).selection.slide;
export const objectsSelected = (env: EditorEnv): boolean => st(env).selection.objects.length > 0;
/** Foco do teclado no palco (Delete/Ctrl+D/setas são dos objetos). */
export const canvasFocus = (env: EditorEnv): boolean => st(env).view.focus === 'canvas';
/** Foco do teclado na faixa de miniaturas (Delete/Ctrl+D/Enter são dos slides). */
export const slidesFocus = (env: EditorEnv): boolean => st(env).view.focus === 'slides';

/**
 * F6: a seleção de SLIDES (ou o ativo) tem o slide do HUD de um capítulo? Duplicar, mover e recortar ficam
 * desabilitados com a dica `HUD_SLIDE_LOCKED` (o comando do documento também recusa — `refuseHudSlides`).
 */
export function hudSlideSelected(env: EditorEnv): boolean {
  const s = st(env);
  const project = s.doc?.project;
  if (!project?.chapters.some((c) => c.hud)) return false;
  const ids = s.selection.slides.length ? s.selection.slides : s.selection.slide ? [s.selection.slide] : [];
  return ids.some((id) => project.chapters.some((c) => c.hud?.slide === id));
}
