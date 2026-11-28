// @vitest-environment happy-dom
/**
 * F8.05 — `applyPlayerTheme`: sem tema não toca em nada; com tema põe o valor FINAL de cada variável da tabela no
 * elemento raiz + a classe `nvp-themed`; "Alto contraste" troca a paleta; as imagens viram uma folha própria (com
 * URL escapada, ícones só com nome seguro); `update`/`dispose` limpam tudo. Tema sintético (`EXAMPLE_THEME`).
 */
import type { PlayerTheme } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyPlayerTheme,
  EXAMPLE_THEME,
  onAccentColor,
  THEME_STYLE_ATTR,
  THEME_VARS,
  THEMED_CLASS,
  themeCssVars,
  themeImageCss,
  withAlpha,
} from '../src/theme/index.ts';

const root = (): HTMLElement => {
  const el = document.createElement('div');
  el.id = 'app';
  document.body.appendChild(el);
  return el;
};
const sheets = (): Element[] => [...document.head.querySelectorAll(`style[${THEME_STYLE_ATTR}]`)];

afterEach(() => {
  document.body.innerHTML = '';
  for (const s of sheets()) s.remove();
});

const withImages = (): PlayerTheme => ({
  ...EXAMPLE_THEME,
  images: {
    panel: '00000000000000a1',
    button: { normal: '00000000000000a2', hover: '00000000000000a3', disabled: '00000000000000a4' },
    slotFrame: '00000000000000a5',
    icons: { save: '00000000000000a6', 'bad name"]{}': '00000000000000a7', settings: '00000000000000ff' },
  },
});
const urlOf = (id: string): string | undefined => (id.endsWith('ff') ? undefined : `game/media/${id}.png`);

describe('F8.05 — applyPlayerTheme', () => {
  it('sem tema: nenhuma variável, nenhuma classe, nenhuma folha (a aparência de hoje)', () => {
    const el = root();
    const h = applyPlayerTheme(el, undefined, { imageUrl: urlOf });
    expect(el.getAttribute('style')).toBeNull();
    expect(el.classList.contains(THEMED_CLASS)).toBe(false);
    expect(sheets()).toEqual([]);
    expect(h.vars()).toEqual([]);
  });

  it('com tema: o valor final de CADA variável temável; as fixas (legibilidade no jogo) não mudam', () => {
    const el = root();
    const h = applyPlayerTheme(el, EXAMPLE_THEME);
    const themable = THEME_VARS.filter((v) => v.themed !== null).map((v) => v.name);
    expect([...h.vars()].sort()).toEqual([...themable].sort());
    const c = EXAMPLE_THEME.colors;
    expect(el.style.getPropertyValue('--vnbobo-ui-fg')).toBe(c.text);
    expect(el.style.getPropertyValue('--vnbobo-ui-accent')).toBe(c.accent);
    expect(el.style.getPropertyValue('--vnbobo-btn-bg')).toBe(c.surfaceRaised);
    expect(el.style.getPropertyValue('--vnbobo-screen-bg')).toBe(withAlpha(c.bg, 0.88));
    expect(el.style.getPropertyValue('--vnbobo-radius')).toBe('16px');
    expect(el.style.getPropertyValue('--vnbobo-font-ui')).toBe('"Nunito", system-ui, sans-serif');
    expect(el.style.getPropertyValue('--vnbobo-font-title')).toBe('"Chewy", system-ui, sans-serif');
    expect(el.style.getPropertyValue('--vnbobo-on-accent')).toBe(onAccentColor(c));
    expect(el.style.getPropertyValue('--vnbobo-cursor-dot')).toBe('');
    expect(el.classList.contains(THEMED_CLASS)).toBe(true);
    h.dispose();
    expect(el.getAttribute('style') ?? '').toBe('');
    expect(el.classList.contains(THEMED_CLASS)).toBe(false);
  });

  it('não apaga variáveis que não são do tema (--nvp-side do app)', () => {
    const el = root();
    el.style.setProperty('--nvp-side', '12px');
    const h = applyPlayerTheme(el, EXAMPLE_THEME);
    h.dispose();
    expect(el.style.getPropertyValue('--nvp-side')).toBe('12px');
  });

  it('"Alto contraste": a paleta contrast; sem paleta contrast, a normal', () => {
    const el = root();
    const h = applyPlayerTheme(el, EXAMPLE_THEME, { highContrast: true });
    expect(el.style.getPropertyValue('--vnbobo-ui-fg')).toBe('#FFFFFF');
    expect(el.style.getPropertyValue('--vnbobo-focus')).toBe('#FFFF00');
    h.update(EXAMPLE_THEME, { highContrast: false });
    expect(el.style.getPropertyValue('--vnbobo-focus')).toBe(EXAMPLE_THEME.colors.focus);
    const { contrast: _c, ...plain } = EXAMPLE_THEME.colors;
    h.update({ ...EXAMPLE_THEME, colors: plain }, { highContrast: true });
    expect(el.style.getPropertyValue('--vnbobo-focus')).toBe(EXAMPLE_THEME.colors.focus);
    // tema retirado (versão nova sem tema): tudo sai
    h.update(undefined);
    expect(el.classList.contains(THEMED_CLASS)).toBe(false);
    expect(h.vars()).toEqual([]);
  });

  it('cores com alfa (#RRGGBBAA) multiplicam o alfa da variável derivada', () => {
    expect(withAlpha('#11223380', 0.5)).toBe('rgba(17, 34, 51, 0.251)');
    const vars = themeCssVars({ ...EXAMPLE_THEME, colors: { ...EXAMPLE_THEME.colors, bg: '#000000' } });
    expect(vars['--vnbobo-screen-paused']).toBe('rgba(0, 0, 0, 0.96)');
  });

  it('imagens: painel, botão por estado, moldura do slot e ícones numa folha própria; sem URL = ignorada', () => {
    const el = root();
    const h = applyPlayerTheme(el, withImages(), { imageUrl: urlOf });
    const s = sheets();
    expect(s).toHaveLength(1);
    const css = s[0]?.textContent ?? '';
    expect(css).toContain(
      '.nvp-themed .nvp-panel { border: 12px solid transparent; border-image: url("game/media/00000000000000a1.png")',
    );
    expect(css).toContain('.nvp-themed .nvp-panel .nvp-btn:hover:not(:disabled)');
    expect(css).toContain('url("game/media/00000000000000a4.png")');
    expect(css).toContain('.nvp-themed .nvp-slot {');
    expect(css).toContain('[data-nv-action="save"]::before');
    // nome de ícone fora do padrão e asset sem arquivo publicado: fora
    expect(css).not.toContain('bad name');
    expect(css).not.toContain('settings');
    expect(css).not.toContain('a7');
    h.dispose();
    expect(sheets()).toEqual([]);
  });

  it('URL com aspas/barra invertida/quebra de linha é escapada (não fecha a regra)', () => {
    const css = themeImageCss({ ...EXAMPLE_THEME, images: { panel: '00000000000000a1' } }, () => 'a"b\\c\nd.png');
    expect(css).toContain('url("a\\"b\\\\cd.png")');
  });

  it('sem imageUrl: só as cores (as imagens precisam do resolvedor do build)', () => {
    const el = root();
    applyPlayerTheme(el, withImages());
    expect(sheets()).toEqual([]);
    expect(el.classList.contains(THEMED_CLASS)).toBe(true);
  });
});
