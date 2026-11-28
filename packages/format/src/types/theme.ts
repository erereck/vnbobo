/**
 * F8 (S0 marco 1) — TEMA do player por projeto (`PlayerSettings.theme`; F8_DESENHO §5.2; FORMATO §4.4). INERTE até a
 * F8.05: as telas NATIVAS do player (salvar/carregar, configurações, histórico, capítulos, confirmações, título
 * nativo) e o menu rápido passam a usar SÓ as variáveis CSS que o tema define. Ausente = a aparência de hoje.
 *
 * Validação: cores `#RRGGBB[AA]`; imagens = `AssetId` de imagem (integridade: existe e é imagem); fontes = família de
 * `@vnbobo/fonts` ou de `Project.fonts.faces` (outra família = aviso `theme.font`, quando quem confere passa a lista
 * de famílias — `IntegrityOptions.fontFamilies`); par texto/superfície com contraste < 4,5:1 = aviso
 * `theme.lowContrast` (`themeContrastIssues`). Nenhuma fonte da Microsoft (DECISOES #7).
 */
import type { AssetId, Color } from './common.ts';

/**
 * As cores (tokens) das telas nativas. Texto: `text`, `textMuted`; superfícies: `bg` (fundo da tela), `surface`
 * (painel), `surfaceRaised` (botão/slot); `accent` (seleção, botão principal), `focus` (anel de foco), `danger`
 * (apagar, sobrescrever).
 */
export interface ThemePalette {
  bg: Color;
  surface: Color;
  surfaceRaised: Color;
  text: Color;
  textMuted: Color;
  accent: Color;
  focus: Color;
  danger: Color;
}

export interface ThemeColors extends ThemePalette {
  /** Paleta do "Alto contraste" do jogador (`PlayerPrefs.highContrast`, F8.07). Ausente = a do player. */
  contrast?: ThemePalette;
}

/** Imagens de um botão por estado (`normal` obrigatório; estado ausente = `normal`). */
export interface ThemeButtonImages {
  normal: AssetId;
  hover?: AssetId;
  focus?: AssetId;
  pressed?: AssetId;
  disabled?: AssetId;
}

export interface ThemeImages {
  /** Fundo dos painéis (9 fatias pelo CSS do player — F8.05). */
  panel?: AssetId;
  button?: ThemeButtonImages;
  /** Moldura de cada slot de save. */
  slotFrame?: AssetId;
  /** Ícones por nome (`save`, `load`, `settings`, `backlog`…; o player decide os nomes que usa). */
  icons?: Record<string, AssetId>;
}

/** Famílias das telas nativas (nomes de família; ausente = a do player). */
export interface ThemeFonts {
  title?: string;
  ui?: string;
  /** Texto longo (histórico, avisos). */
  reading?: string;
}

export interface PlayerTheme {
  colors: ThemeColors;
  fonts?: ThemeFonts;
  /** Raio dos cantos de painéis e botões, em px CSS (0..64). Ausente = o do player. */
  radius?: number;
  images?: ThemeImages;
}
