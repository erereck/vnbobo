/**
 * F8.05 — as VARIÁVEIS CSS das telas nativas e do menu rápido (F8_DESENHO §5.2). Puro (sem DOM).
 *
 * Duas camadas:
 * - o valor PADRÃO de cada variável mora no `:root` do `style.css`, LITERALMENTE igual à cor de antes da F8.05 (projeto
 *   sem tema = a aparência de hoje, pixel a pixel — conferido no Edge com o build de produção);
 * - um tema (`PlayerSettings.theme`) DERIVA o valor de cada variável dos 8 tokens da paleta (`themeCssVars`), com o
 *   mesmo papel da cor de antes (véu = `bg` com alfa, botão = `surfaceRaised`, borda = `text` com alfa…).
 *
 * Toda cor das folhas do player que são da F8.05 (`style.css`, `quickmenu.css`) passa por uma destas variáveis: fora
 * do `:root` não sobra cor fixa (teste `theme-css.test.ts`). As variáveis com `themed: null` são de LEGIBILIDADE no
 * meio do jogo (o cursor de toque, o brilho do alvo, sombras, o painel dev): ficam fixas com qualquer tema.
 *
 * Por que o JS escreve TODAS as variáveis (e não só os 8 tokens): uma variável derivada declarada no `:root`
 * (`--a: var(--b)`) é resolvida no `:root`; trocar `--b` no `#app` não muda `--a` dos descendentes. Então o tema
 * põe, no elemento raiz do player, o valor FINAL de cada uma.
 */
import { parseColor, type PlayerTheme, type ThemePalette } from '@vnbobo/format';

/** A paleta efetiva (a do tema ou, com "Alto contraste", a `contrast` dele) + o que mais as variáveis usam. */
export interface ThemeInputs {
  p: ThemePalette;
  /** Cor do texto sobre `accent` (botão principal): `text` ou `bg`, o de maior contraste. */
  onAccent: string;
  radius: number | undefined;
  fonts: PlayerTheme['fonts'];
}

export interface ThemeVar {
  /** Nome da variável (`--vnbobo-…`). */
  name: string;
  /** Valor padrão (o do `:root` do `style.css`; = a cor de antes). */
  fallback: string;
  /** Valor com um tema; `null` = não muda com o tema (legibilidade no jogo). */
  themed: ((t: ThemeInputs) => string | undefined) | null;
}

/** `rgba()` de uma cor `#RRGGBB[AA]` com o alfa multiplicado por `a` (2 casas, como o CSS escrito à mão). */
export function withAlpha(color: string, a: number): string {
  const c = parseColor(color);
  const alpha = Math.round(c.a * a * 1000) / 1000;
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${alpha})`;
}

/** Pilha de fontes de uma família do tema (aspas escapadas; a fonte do sistema como queda). */
export function fontStack(family: string | undefined, fallback: string): string | undefined {
  if (family === undefined || family.trim() === '') return undefined;
  return `"${family.replace(/["\\]/g, '')}", ${fallback}`;
}

const UI_FONT = 'system-ui, sans-serif';

/**
 * A tabela. A ORDEM é a do `:root` do `style.css`. Os nomes antigos `--vnbobo-ui-fg`/`--vnbobo-ui-accent` continuam
 * (outras folhas e jogos os usam).
 */
export const THEME_VARS: readonly ThemeVar[] = [
  // ---- os tokens ----
  { name: '--vnbobo-ui-fg', fallback: '#fff', themed: ({ p }) => p.text },
  { name: '--vnbobo-ui-accent', fallback: '#4472c4', themed: ({ p }) => p.accent },
  { name: '--vnbobo-on-accent', fallback: '#fff', themed: ({ onAccent }) => onAccent },
  { name: '--vnbobo-text-muted', fallback: '#fff', themed: ({ p }) => p.textMuted },
  { name: '--vnbobo-focus', fallback: '#fff', themed: ({ p }) => p.focus },
  { name: '--vnbobo-danger', fallback: '#ffb4a8', themed: ({ p }) => p.danger },
  { name: '--vnbobo-surface', fallback: 'transparent', themed: ({ p }) => p.surface },
  {
    name: '--vnbobo-radius',
    fallback: '10px',
    themed: ({ radius }) => (radius === undefined ? undefined : `${radius}px`),
  },
  { name: '--vnbobo-font-ui', fallback: UI_FONT, themed: ({ fonts }) => fontStack(fonts?.ui, UI_FONT) },
  {
    name: '--vnbobo-font-title',
    fallback: 'inherit',
    themed: ({ fonts }) => fontStack(fonts?.title ?? fonts?.ui, UI_FONT),
  },
  {
    name: '--vnbobo-font-reading',
    fallback: 'inherit',
    themed: ({ fonts }) => fontStack(fonts?.reading ?? fonts?.ui, UI_FONT),
  },
  // ---- telas (véus e fundos) ----
  { name: '--vnbobo-screen-bg', fallback: 'rgba(0, 0, 0, 0.62)', themed: ({ p }) => withAlpha(p.bg, 0.88) },
  { name: '--vnbobo-screen-bg-solid', fallback: 'rgba(0, 0, 0, 0.8)', themed: ({ p }) => withAlpha(p.bg, 0.94) },
  { name: '--vnbobo-screen-opaque', fallback: '#000', themed: ({ p }) => p.bg },
  { name: '--vnbobo-screen-paused', fallback: 'rgba(0, 0, 0, 0.94)', themed: ({ p }) => withAlpha(p.bg, 0.96) },
  { name: '--vnbobo-backlog-bg', fallback: 'rgba(0, 0, 0, 0.92)', themed: ({ p }) => withAlpha(p.bg, 0.96) },
  { name: '--vnbobo-veil', fallback: 'rgba(0, 0, 0, 0.5)', themed: ({ p }) => withAlpha(p.bg, 0.5) },
  { name: '--vnbobo-veil-solid', fallback: 'rgba(0, 0, 0, 0.65)', themed: ({ p }) => withAlpha(p.bg, 0.65) },
  // ---- botões e campos ----
  { name: '--vnbobo-btn-bg', fallback: 'rgba(255, 255, 255, 0.1)', themed: ({ p }) => p.surfaceRaised },
  { name: '--vnbobo-btn-border', fallback: 'rgba(255, 255, 255, 0.35)', themed: ({ p }) => withAlpha(p.text, 0.35) },
  { name: '--vnbobo-input-border', fallback: '#888', themed: ({ p }) => p.textMuted },
  { name: '--vnbobo-divider', fallback: 'rgba(255, 255, 255, 0.15)', themed: ({ p }) => withAlpha(p.text, 0.15) },
  { name: '--vnbobo-chip-bg', fallback: 'rgba(255, 255, 255, 0.18)', themed: ({ p }) => withAlpha(p.text, 0.18) },
  // ---- avisos ----
  { name: '--vnbobo-toast-bg', fallback: 'rgba(0, 0, 0, 0.82)', themed: ({ p }) => withAlpha(p.surface, 0.95) },
  { name: '--vnbobo-busy-bg', fallback: 'rgba(0, 0, 0, 0.6)', themed: ({ p }) => withAlpha(p.surface, 0.85) },
  { name: '--vnbobo-hint-bg', fallback: 'rgba(0, 0, 0, 0.78)', themed: ({ p }) => withAlpha(p.surface, 0.94) },
  { name: '--vnbobo-sheet-bg', fallback: 'rgba(0, 0, 0, 0.88)', themed: ({ p }) => withAlpha(p.surface, 0.96) },
  { name: '--vnbobo-readsheet-bg', fallback: '#101014', themed: ({ p }) => p.surface },
  // ---- botões flutuantes (❚❚, menu rápido, tela cheia, controles de toque, lupa) ----
  { name: '--vnbobo-hud-bg', fallback: 'rgba(0, 0, 0, 0.35)', themed: ({ p }) => withAlpha(p.surface, 0.55) },
  { name: '--vnbobo-hud-border', fallback: 'rgba(255, 255, 255, 0.25)', themed: ({ p }) => withAlpha(p.text, 0.3) },
  { name: '--vnbobo-hud-on', fallback: 'rgba(68, 114, 196, 0.85)', themed: ({ p }) => withAlpha(p.accent, 0.85) },
  { name: '--vnbobo-hud-on-border', fallback: '#fff', themed: ({ p }) => p.focus },
  { name: '--vnbobo-quickmenu-bg', fallback: 'rgba(0, 0, 0, 0.8)', themed: ({ p }) => withAlpha(p.surface, 0.94) },
  {
    name: '--vnbobo-quickmenu-border',
    fallback: 'rgba(255, 255, 255, 0.45)',
    themed: ({ p }) => withAlpha(p.text, 0.45),
  },
  { name: '--vnbobo-float-bg', fallback: 'rgba(0, 0, 0, 0.45)', themed: ({ p }) => withAlpha(p.surface, 0.6) },
  { name: '--vnbobo-ctl-border', fallback: 'rgba(255, 255, 255, 0.45)', themed: ({ p }) => withAlpha(p.text, 0.45) },
  { name: '--vnbobo-ctl-on', fallback: 'rgba(68, 114, 196, 0.75)', themed: ({ p }) => withAlpha(p.accent, 0.75) },
  { name: '--vnbobo-dpad-bg', fallback: 'rgba(0, 0, 0, 0.2)', themed: ({ p }) => withAlpha(p.surface, 0.3) },
  { name: '--vnbobo-dpad-ghost-bg', fallback: 'rgba(0, 0, 0, 0.08)', themed: ({ p }) => withAlpha(p.surface, 0.12) },
  { name: '--vnbobo-dpad-ghost-arm', fallback: 'rgba(0, 0, 0, 0.18)', themed: ({ p }) => withAlpha(p.surface, 0.25) },
  { name: '--vnbobo-zoom-bg', fallback: 'rgba(0, 0, 0, 0.82)', themed: ({ p }) => withAlpha(p.bg, 0.88) },
  { name: '--vnbobo-zoom-border', fallback: 'rgba(255, 255, 255, 0.7)', themed: ({ p }) => withAlpha(p.text, 0.7) },
  { name: '--vnbobo-zoom-close-bg', fallback: 'rgba(0, 0, 0, 0.6)', themed: ({ p }) => withAlpha(p.surface, 0.7) },
  // ---- legibilidade no meio do jogo: fixas com qualquer tema ----
  { name: '--vnbobo-ink-bg', fallback: '#000', themed: null },
  { name: '--vnbobo-cursor-ring', fallback: '#ffffff', themed: null },
  { name: '--vnbobo-cursor-halo', fallback: 'rgba(0, 0, 0, 0.7)', themed: null },
  { name: '--vnbobo-cursor-inner', fallback: 'rgba(0, 0, 0, 0.35)', themed: null },
  { name: '--vnbobo-cursor-dot', fallback: '#ff2d55', themed: null },
  { name: '--vnbobo-glow', fallback: '#ffffff', themed: null },
  { name: '--vnbobo-shadow', fallback: 'rgba(0, 0, 0, 0.5)', themed: null },
  { name: '--vnbobo-shadow-strong', fallback: 'rgba(0, 0, 0, 0.6)', themed: null },
  { name: '--vnbobo-dev-bg', fallback: 'rgba(0, 0, 0, 0.8)', themed: null },
];

/** A paleta efetiva: a `contrast` do tema com "Alto contraste" ligado (quando o tema tem uma). */
export function effectivePalette(theme: PlayerTheme, highContrast = false): ThemePalette {
  return highContrast && theme.colors.contrast ? theme.colors.contrast : theme.colors;
}

/** As variáveis (nome → valor final) que um tema põe no elemento raiz do player. */
export function themeCssVars(
  theme: PlayerTheme,
  opts: { highContrast?: boolean; onAccent?: string } = {},
): Record<string, string> {
  const p = effectivePalette(theme, opts.highContrast);
  const inputs: ThemeInputs = {
    p,
    onAccent: opts.onAccent ?? p.text,
    radius: theme.radius,
    fonts: theme.fonts,
  };
  const out: Record<string, string> = {};
  for (const v of THEME_VARS) {
    const value = v.themed?.(inputs);
    if (value !== undefined) out[v.name] = value;
  }
  return out;
}
