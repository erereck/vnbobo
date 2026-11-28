/**
 * Cores do formato: `#RRGGBB` ou `#RRGGBBAA`, hex MAIÚSCULO (alpha só quando < 1).
 * CSS aceita as duas formas diretamente.
 */
import type { Color } from './types/common.ts';

export const COLOR_RE = /^#[0-9A-F]{6}([0-9A-F]{2})?$/;

export interface Rgba {
  /** 0..255 */
  r: number;
  g: number;
  b: number;
  /** 0..1 */
  a: number;
}

export function isColor(s: string): s is Color {
  return COLOR_RE.test(s);
}

export function parseColor(c: Color): Rgba {
  const m = /^#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})?$/.exec(c);
  if (!m) throw new Error(`Cor inválida: ${c}`);
  return {
    r: parseInt(m[1] as string, 16),
    g: parseInt(m[2] as string, 16),
    b: parseInt(m[3] as string, 16),
    a: m[4] === undefined ? 1 : parseInt(m[4], 16) / 255,
  };
}

function hex2(n: number): string {
  return Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .toUpperCase()
    .padStart(2, '0');
}

/** Formata; omite o alpha quando é 1 (após arredondar para 8 bits). */
export function formatColor({ r, g, b, a }: Rgba): Color {
  const alpha = Math.max(0, Math.min(255, Math.round(a * 255)));
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${alpha === 255 ? '' : hex2(alpha)}`;
}

export function withAlpha(c: Color, a: number): Color {
  return formatColor({ ...parseColor(c), a });
}

export function colorAlpha(c: Color): number {
  return parseColor(c).a;
}

/** Totalmente transparente (botões invisíveis do autor usam alpha 0). */
export function isTransparent(c: Color): boolean {
  return parseColor(c).a === 0;
}

/**
 * F8 (F8.05 — `theme.lowContrast`): cor efetiva de `top` (com alfa) pintada sobre `bottom` (opaca), no espaço sRGB
 * (a mistura do navegador).
 */
export function compositeOver(top: Rgba, bottom: Rgba): Rgba {
  const a = top.a;
  return {
    r: top.r * a + bottom.r * (1 - a),
    g: top.g * a + bottom.g * (1 - a),
    b: top.b * a + bottom.b * (1 - a),
    a: 1,
  };
}

/** Luminância relativa (WCAG 2.x) de uma cor opaca. */
export function relativeLuminance({ r, g, b }: Rgba): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/**
 * Razão de contraste WCAG (1..21) do texto `fg` sobre o fundo `bg`. Alfa: o fundo é pintado sobre `base` (padrão
 * preto, o palco/letterbox) e o texto sobre o fundo resultante. Puro (F8.05: o script de contraste e o aviso
 * `theme.lowContrast` usam esta função).
 */
export function contrastRatio(fg: Color, bg: Color, base: Color = '#000000'): number {
  const b = compositeOver(parseColor(bg), compositeOver(parseColor(base), { r: 0, g: 0, b: 0, a: 1 }));
  const f = compositeOver(parseColor(fg), b);
  const lf = relativeLuminance(f);
  const lb = relativeLuminance(b);
  return (Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05);
}
