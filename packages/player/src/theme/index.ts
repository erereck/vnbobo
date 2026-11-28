/**
 * F8.05 — tema do player por projeto (F8_DESENHO §5.2). Entrada do módulo: `applyPlayerTheme` (o app chama ao abrir
 * o projeto e a cada versão nova), as variáveis (`THEME_VARS`, `themeCssVars`), o contraste (`themeContrastReport`) e
 * um tema de exemplo SINTÉTICO (`EXAMPLE_THEME`).
 */
export {
  applyPlayerTheme,
  themeImageCss,
  THEMED_CLASS,
  THEME_STYLE_ATTR,
  type ApplyThemeOptions,
  type ThemeHandle,
} from './apply.ts';
export { onAccentColor, themeContrastReport, THEME_MIN_NON_TEXT_CONTRAST, type ThemePair } from './contrast.ts';
export { EXAMPLE_THEME } from './example.ts';
export { effectivePalette, fontStack, themeCssVars, THEME_VARS, withAlpha, type ThemeVar } from './vars.ts';
