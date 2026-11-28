/** Zoom "Ajustar à janela" do palco (puro). */

/** Margem em volta do slide no "Ajustar à janela" (px de tela). */
export const CANVAS_MARGIN = 24;

/** Fator que faz o slide inteiro caber na área visível, com a margem. */
export function fitScale(
  viewW: number,
  viewH: number,
  stage: { w: number; h: number },
  margin = CANVAS_MARGIN,
): number {
  const s = Math.min((viewW - 2 * margin) / stage.w, (viewH - 2 * margin) / stage.h);
  return Number.isFinite(s) && s > 0.02 ? s : 0.5;
}
