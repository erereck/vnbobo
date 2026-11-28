/**
 * F8.05 — o CONTRASTE do tema (o "script de contraste" do PLANO_F8). Puro (sem DOM).
 *
 * Os pares do formato (`themeContrastIssues`: `text`/`textMuted` × `bg`/`surface`/`surfaceRaised`, o aviso
 * `theme.lowContrast` do validador) + os que só o player conhece: o texto do botão principal sobre `accent`
 * (`onAccent`) e o texto de erro (`danger`) sobre o painel. A mesma `contrastRatio` do formato (regra 8: não reescrever).
 * O anel de foco (`focus` × `bg`) é contorno, não texto: o mínimo dele é 3:1 (WCAG 1.4.11).
 */
import { THEME_MIN_CONTRAST, contrastRatio, type PlayerTheme, type ThemePalette } from '@vnbobo/format';

/** Contraste mínimo de um contorno/indicador de foco (WCAG 1.4.11, não texto). */
export const THEME_MIN_NON_TEXT_CONTRAST = 3;

export interface ThemePair {
  palette: 'colors' | 'colors.contrast';
  /** Ex.: `text/surface`, `onAccent/accent`, `focus/bg`. */
  pair: string;
  ratio: number;
  min: number;
  ok: boolean;
}

/** O texto sobre `accent` (botão principal): `text` ou `bg`, o de MAIOR contraste. */
export function onAccentColor(p: ThemePalette): string {
  return contrastRatio(p.text, p.accent, p.bg) >= contrastRatio(p.bg, p.accent, p.bg) ? p.text : p.bg;
}

const round = (x: number): number => Math.round(x * 100) / 100;

function palettePairs(p: ThemePalette, palette: ThemePair['palette'], out: ThemePair[]): void {
  const add = (pair: string, fg: string, bg: string, base: string, min: number): void => {
    const ratio = contrastRatio(fg, bg, base);
    out.push({ palette, pair, ratio: round(ratio), min, ok: ratio >= min });
  };
  // a superfície é pintada sobre o fundo da tela (`bg`), e o fundo sobre o preto do palco (a regra do formato)
  for (const text of ['text', 'textMuted'] as const)
    for (const surface of ['bg', 'surface', 'surfaceRaised'] as const)
      add(`${text}/${surface}`, p[text], p[surface], surface === 'bg' ? '#000000' : p.bg, THEME_MIN_CONTRAST);
  add('onAccent/accent', onAccentColor(p), p.accent, p.bg, THEME_MIN_CONTRAST);
  add('danger/surface', p.danger, p.surface, p.bg, THEME_MIN_CONTRAST);
  add('danger/bg', p.danger, p.bg, '#000000', THEME_MIN_CONTRAST);
  add('focus/bg', p.focus, p.bg, '#000000', THEME_MIN_NON_TEXT_CONTRAST);
  add('focus/surface', p.focus, p.surface, p.bg, THEME_MIN_NON_TEXT_CONTRAST);
}

/** TODOS os pares texto/superfície das duas paletas do tema, com a razão medida. */
export function themeContrastReport(theme: PlayerTheme): ThemePair[] {
  const out: ThemePair[] = [];
  palettePairs(theme.colors, 'colors', out);
  if (theme.colors.contrast) palettePairs(theme.colors.contrast, 'colors.contrast', out);
  return out;
}
