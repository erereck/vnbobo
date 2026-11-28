/**
 * F8.05 — um tema de EXEMPLO, sintético (cores inventadas; fontes livres de `@vnbobo/fonts`). Serve aos testes, ao
 * script de contraste e à documentação: todo par texto/superfície das duas paletas ≥ 4,5:1 (medido em
 * `theme-contrast.test.ts`).
 */
import type { PlayerTheme } from '@vnbobo/format';

export const EXAMPLE_THEME: PlayerTheme = {
  colors: {
    bg: '#14121F',
    surface: '#221E33',
    surfaceRaised: '#2E2945',
    text: '#F5F0E6',
    textMuted: '#C8C0D8',
    accent: '#E8A33D',
    focus: '#7FD1FF',
    danger: '#FF8A80',
    contrast: {
      bg: '#000000',
      surface: '#000000',
      surfaceRaised: '#1A1A1A',
      text: '#FFFFFF',
      textMuted: '#E6E6E6',
      accent: '#FFD400',
      focus: '#FFFF00',
      danger: '#FF6B6B',
    },
  },
  fonts: { title: 'Chewy', ui: 'Nunito', reading: 'Gelasio' },
  radius: 16,
};
