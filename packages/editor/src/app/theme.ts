/**
 * Tema Fluent UI v9 com a cor do PowerPoint (laranja-avermelhado #C43E1C) e as cores de
 * superfície do Office (faixa clara, área de trabalho cinza).
 */
import { createLightTheme, type BrandVariants, type Theme } from '@fluentui/react-components';

export const POWERPOINT_BRAND: BrandVariants = {
  10: '#070201',
  20: '#2A0E07',
  30: '#46140A',
  40: '#5D180C',
  50: '#741C0E',
  60: '#8B2111',
  70: '#A32715',
  80: '#C43E1C',
  90: '#CB5131',
  100: '#D26347',
  110: '#D9765D',
  120: '#DF8873',
  130: '#E59B8A',
  140: '#EBAEA0',
  150: '#F1C1B6',
  160: '#F7D5CD',
};

export const vnboboTheme: Theme = {
  ...createLightTheme(POWERPOINT_BRAND),
  fontFamilyBase: '"Segoe UI", "Segoe UI Web (West European)", -apple-system, system-ui, sans-serif',
};

/** Cores fixas da "janela" do Office (não dependem do tema Fluent). */
export const OFFICE_COLORS = {
  titleBar: '#F3F3F3',
  ribbon: '#F9F9F9',
  ribbonBorder: '#E1E1E1',
  workspace: '#E6E6E6',
  thumbBorder: '#C8C6C4',
  thumbSelected: '#C43E1C',
  statusBar: '#F3F3F3',
  hiddenSlide: 'rgba(255,255,255,0.55)',
} as const;
