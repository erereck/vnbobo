/**
 * F8.05 — aplica o TEMA do projeto (`PlayerSettings.theme`) no elemento raiz do player (F8_DESENHO §5.2).
 *
 * - cores, raio e fontes: as variáveis de `vars.ts` (valor FINAL de cada uma) no `style` do elemento raiz + a classe
 *   `nvp-themed`, que liga as regras SÓ do tema do `style.css` (painel com fundo, texto secundário, fontes de título e
 *   de leitura). Sem tema nada disso acontece: a aparência de hoje, pixel a pixel;
 * - imagens (painel em 9 fatias, botão por estado, moldura do slot, ícones por ação): uma folha `<style>` própria,
 *   com as URLs que o hospedeiro resolve (`imageUrl`; sem URL = a imagem é ignorada e vale a cor);
 * - "Alto contraste" (F8.07): `update(theme, { highContrast: true })` troca para a paleta `colors.contrast`.
 *
 * Ciclo de vida: `dispose()` tira TUDO (variáveis, classes, folha) — a regra de limpeza total das cenas.
 */
import type { AssetId, PlayerTheme } from '@vnbobo/format';
import { onAccentColor } from './contrast.ts';
import { effectivePalette, themeCssVars } from './vars.ts';

export interface ApplyThemeOptions {
  /** URL de uma imagem do tema (o resolvedor do build); `undefined` = sem arquivo publicado (a imagem é ignorada). */
  imageUrl?: (asset: AssetId) => string | undefined;
  /** "Alto contraste" do jogador (`PlayerPrefs.highContrast`, F8.07): usa `colors.contrast` quando o tema tem. */
  highContrast?: boolean;
}

export interface ThemeHandle {
  /** Troca o tema (versão nova publicada) ou a preferência de alto contraste. `undefined` = sem tema. */
  update(theme: PlayerTheme | undefined, opts?: ApplyThemeOptions): void;
  /** Os nomes das variáveis postas agora (testes, painel dev). */
  vars(): readonly string[];
  dispose(): void;
}

/** Classe do elemento raiz com um tema aplicado (liga as regras só do tema no `style.css`). */
export const THEMED_CLASS = 'nvp-themed';
/** Atributo da folha `<style>` das imagens do tema. */
export const THEME_STYLE_ATTR = 'data-vnbobo-theme';

const ICON_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** `url("…")` com aspas e barras escapadas. */
function cssUrl(u: string): string {
  return `url("${u.replace(/[\\"]/g, (c) => `\\${c}`).replace(/[\n\r]/g, '')}")`;
}

/**
 * A folha das IMAGENS do tema (texto CSS; vazio sem imagem). Escopo `.nvp-themed`: nada vaza para um player sem tema.
 * Os botões que recebem a imagem são os das telas nativas e do menu rápido (não os redondos do ❚❚/controles).
 */
export function themeImageCss(theme: PlayerTheme, imageUrl: (asset: AssetId) => string | undefined): string {
  const im = theme.images;
  if (!im) return '';
  const url = (id: AssetId | undefined): string | undefined => (id === undefined ? undefined : imageUrl(id));
  const out: string[] = [];
  const T = `.${THEMED_CLASS}`;
  const panel = url(im.panel);
  if (panel)
    out.push(
      `${T} .nvp-panel { border: 12px solid transparent; border-image: ${cssUrl(panel)} 33% fill / 12px stretch; }`,
    );
  const btn = im.button;
  const normal = url(btn?.normal);
  if (btn && normal) {
    const sel = (state: string): string =>
      [`${T} .nvp-panel .nvp-btn${state}`, `${T} .nvp-quickmenu > .nvp-btn${state}`].join(', ');
    out.push(
      `${sel('')} { background-image: ${cssUrl(normal)}; background-size: 100% 100%; background-repeat: no-repeat; background-position: center; }`,
    );
    const states: [string, AssetId | undefined][] = [
      [':hover:not(:disabled)', btn.hover],
      [':focus-visible', btn.focus],
      [':active:not(:disabled)', btn.pressed],
      [':disabled', btn.disabled],
    ];
    for (const [state, id] of states) {
      const u = url(id);
      if (u) out.push(`${sel(state)} { background-image: ${cssUrl(u)}; }`);
    }
  }
  const frame = url(im.slotFrame);
  if (frame)
    out.push(
      `${T} .nvp-slot { border: 8px solid transparent; border-image: ${cssUrl(frame)} 33% fill / 8px stretch; }`,
    );
  for (const [name, id] of Object.entries(im.icons ?? {})) {
    const u = url(id);
    if (!u || !ICON_NAME_RE.test(name)) continue;
    out.push(
      `${T} [data-nv-action="${name}"]::before { content: ''; display: inline-block; width: 1.25em; height: 1.25em; margin-right: 0.4em; vertical-align: -0.25em; background: ${cssUrl(u)} center / contain no-repeat; }`,
    );
  }
  return out.join('\n');
}

/**
 * Aplica `theme` em `root` (o elemento do player — `#app`). Sem tema (`undefined`) não toca em nada; o handle
 * continua valendo para um `update` posterior.
 */
export function applyPlayerTheme(
  root: HTMLElement,
  theme: PlayerTheme | undefined,
  opts: ApplyThemeOptions = {},
): ThemeHandle {
  const doc = root.ownerDocument;
  let names: string[] = [];
  let sheet: HTMLStyleElement | null = null;
  let current: ApplyThemeOptions = opts;

  const clear = (): void => {
    for (const n of names) root.style.removeProperty(n);
    names = [];
    root.classList.remove(THEMED_CLASS);
    sheet?.remove();
    sheet = null;
  };

  const set = (t: PlayerTheme | undefined, o: ApplyThemeOptions): void => {
    clear();
    if (!t) return;
    const p = effectivePalette(t, o.highContrast);
    const vars = themeCssVars(t, { highContrast: o.highContrast === true, onAccent: onAccentColor(p) });
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    names = Object.keys(vars);
    root.classList.add(THEMED_CLASS);
    const css = o.imageUrl ? themeImageCss(t, o.imageUrl) : '';
    if (css) {
      sheet = doc.createElement('style');
      sheet.setAttribute(THEME_STYLE_ATTR, '');
      sheet.textContent = css;
      doc.head.appendChild(sheet);
    }
  };

  let theme_ = theme;
  set(theme_, current);
  return {
    update(t, o) {
      theme_ = t;
      current = { ...current, ...o };
      set(theme_, current);
    },
    vars: () => [...names],
    dispose: clear,
  };
}
