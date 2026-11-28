/**
 * Conversões de unidade. Formato: pt, graus, ms. OOXML: EMU, 1/60000°, 1/100000.
 */
import {
  CM_PER_INCH,
  EMU_PER_PT,
  OOXML_ANGLE_PER_DEG,
  OOXML_FONT_SIZE_PER_PT,
  OOXML_PERCENT,
  OOXML_SPC_PER_PT,
  PT_PER_INCH,
} from './constants.ts';

/** Arredonda para `decimals` casas (padrão 3). Use ao gravar JSON para evitar ruído de ponto flutuante. */
export function round(n: number, decimals = 3): number {
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export function emuToPt(emu: number): number {
  return emu / EMU_PER_PT;
}
export function ptToEmu(pt: number): number {
  return Math.round(pt * EMU_PER_PT);
}
export function ptToCm(pt: number): number {
  return (pt / PT_PER_INCH) * CM_PER_INCH;
}
export function cmToPt(cm: number): number {
  return (cm / CM_PER_INCH) * PT_PER_INCH;
}
/** Ângulo OOXML (1/60 000 °) → graus. */
export function ooxmlAngleToDeg(v: number): number {
  return v / OOXML_ANGLE_PER_DEG;
}
export function degToOoxmlAngle(deg: number): number {
  return Math.round(deg * OOXML_ANGLE_PER_DEG);
}
/** Percentual OOXML (100 000 = 100 %) → fração (1). */
export function ooxmlPercentToFraction(v: number): number {
  return v / OOXML_PERCENT;
}
export function fractionToOoxmlPercent(f: number): number {
  return Math.round(f * OOXML_PERCENT);
}
/** `sz` OOXML (centésimos de pt) → pt. */
export function ooxmlFontSizeToPt(sz: number): number {
  return sz / OOXML_FONT_SIZE_PER_PT;
}
/** `spc` OOXML (centésimos de pt) → pt. */
export function ooxmlSpcToPt(spc: number): number {
  return spc / OOXML_SPC_PER_PT;
}

/** Normaliza ângulo para [0, 360). */
export function normalizeDeg(deg: number): number {
  const r = deg % 360;
  return r < 0 ? r + 360 : r;
}

export interface StageFit {
  /** px CSS por pt. */
  scale: number;
  /** Deslocamento do palco dentro da viewport (faixas pretas), em px CSS. */
  offsetX: number;
  offsetY: number;
  /** Tamanho do palco em px CSS. */
  width: number;
  height: number;
}

/**
 * Encaixa o palco (pt) numa viewport (px) mantendo a proporção (letterbox).
 * Ex.: palco 960×540 numa tela 800×360 → scale 0,6667, offsetX 80.
 */
export function fitStage(viewportW: number, viewportH: number, stage: { w: number; h: number }): StageFit {
  const scale = Math.max(0, Math.min(viewportW / stage.w, viewportH / stage.h));
  const width = stage.w * scale;
  const height = stage.h * scale;
  return { scale, offsetX: (viewportW - width) / 2, offsetY: (viewportH - height) / 2, width, height };
}
