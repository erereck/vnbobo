/**
 * Cor de TEXTO legível para um controle novo (Rótulo de Variável, Campo de Texto — E14): o placar nascia sempre
 * preto e, no slide Fim do modelo Novela visual (fundo #1E1E1E), saía preto sobre quase preto (contraste ~1,2:1).
 * Agora a cor é a de MAIOR contraste (preto ou branco, pela luminância relativa da WCAG) com o que está atrás do
 * centro da caixa: a forma de cima com preenchimento opaco que o cobre, senão o fundo do slide. Imagem (atrás ou no
 * fundo) = cor desconhecida → preto, como antes (dá para trocar em Página Inicial › Cor da Fonte).
 *
 * PURO (só tipos do formato): a prévia "Ver como Celular" usa as mesmas contas para avisar de um rótulo ilegível
 * (`preview/legibility.ts`).
 */
import type { Color, Fill, Rect, SceneObject } from '@vnbobo/format';

/** O que as contas leem do slide (o slide VISTO do editor ou o do formato; somente leitura). */
export interface BackdropSlide {
  readonly background: unknown;
  readonly objects: readonly unknown[];
}

/** RGB 0..1 e alfa de `#RRGGBB[AA]` (`null` = não é uma cor do formato). */
function rgba(color: string): { r: number; g: number; b: number; a: number } | null {
  if (!/^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/.test(color)) return null;
  const n = (i: number): number => parseInt(color.slice(i, i + 2), 16) / 255;
  return { r: n(1), g: n(3), b: n(5), a: color.length === 9 ? n(7) : 1 };
}

/** Luminância relativa (WCAG 2) de `#RRGGBB[AA]` (o alfa é ignorado); `null` = cor inválida. */
export function relativeLuminance(color: string): number | null {
  const c = rgba(color);
  if (!c) return null;
  const lin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** Razão de contraste (WCAG 2) entre duas cores (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a) ?? 0;
  const lb = relativeLuminance(b) ?? 0;
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Preto ou branco: o de MAIOR contraste com o fundo `bg`. */
export function legibleOn(bg: string): '#000000' | '#FFFFFF' {
  return contrastRatio('#FFFFFF', bg) > contrastRatio('#000000', bg) ? '#FFFFFF' : '#000000';
}

const hex = (v: number): string =>
  Math.round(Math.min(1, Math.max(0, v)) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();

/** Média de cores (opacas), ou `null` se nenhuma for opaca o bastante. */
function average(colors: readonly string[]): Color | null {
  const list = colors.map(rgba).filter((c): c is NonNullable<typeof c> => c !== null && c.a >= 0.5);
  if (!list.length) return null;
  const m = (k: 'r' | 'g' | 'b'): number => list.reduce((s, c) => s + c[k], 0) / list.length;
  return `#${hex(m('r'))}${hex(m('g'))}${hex(m('b'))}`;
}

/**
 * Cor (aproximada) de um preenchimento: sólido; gradiente = média das paradas; padrão = média de frente e fundo.
 * `transparent` = deixa ver o que está atrás (sem preenchimento ou quase transparente); `unknown` = imagem.
 */
export function fillColor(fill: Fill | undefined): Color | 'transparent' | 'unknown' {
  if (!fill) return 'transparent';
  switch (fill.type) {
    case 'solid':
      return average([fill.color]) ?? 'transparent';
    case 'gradient':
      return average(fill.stops.map((s) => s.color)) ?? 'transparent';
    case 'pattern':
      return average([fill.fg, fill.bg]) ?? 'transparent';
    case 'image':
      return 'unknown';
    default:
      return 'transparent';
  }
}

/**
 * Cor atrás do ponto `(x, y)` do slide (pt), ou `null` se for imagem (desconhecida). `below` = só os objetos de
 * BAIXO desse índice da lista de topo (o próprio controle não conta como fundo dele).
 */
export function backdropColorAt(slide: BackdropSlide, x: number, y: number, below?: number): Color | null {
  const objects = slide.objects as readonly SceneObject[];
  // de cima para baixo: o 1º que COBRE o ponto e não é transparente decide (rotação ignorada — é uma estimativa)
  for (let i = (below ?? objects.length) - 1; i >= 0; i--) {
    const o = objects[i];
    if (!o || o.hidden) continue;
    if (x < o.x || y < o.y || x > o.x + o.w || y > o.y + o.h) continue;
    if (o.kind === 'image') return null;
    if (o.kind !== 'shape') continue; // grupo, controle, área de toque, mídia: olha o de baixo
    const c = fillColor(o.fill);
    if (c === 'unknown') return null;
    if (c !== 'transparent') return c;
  }
  const bg = fillColor(slide.background as Fill);
  if (bg === 'unknown') return null;
  return bg === 'transparent' ? '#FFFFFF' : bg;
}

/** Cor do texto de um controle novo na caixa `box` (pt): legível sobre o que está atrás dela; preto se não se sabe. */
export function legibleTextColorAt(slide: BackdropSlide | null, box: Rect): Color {
  const bg = slide ? backdropColorAt(slide, box.x + box.w / 2, box.y + box.h / 2) : null;
  return bg ? legibleOn(bg) : '#000000';
}

/** Contraste mínimo do texto comum (WCAG AA). */
export const MIN_TEXT_CONTRAST = 4.5;

/**
 * Rótulos de Variável / Campos de Texto (objetos de topo) cuja cor do texto tem pouco contraste com o que está atrás
 * (`< MIN_TEXT_CONTRAST`). Fundo desconhecido (imagem) não conta.
 */
export function lowContrastControls(slide: BackdropSlide): { id: string; name: string; ratio: number }[] {
  const out: { id: string; name: string; ratio: number }[] = [];
  const objects = slide.objects as readonly SceneObject[];
  objects.forEach((o, i) => {
    if (o.kind !== 'control' || o.hidden) return;
    const color = o.control.style?.color ?? '#000000';
    const bg = backdropColorAt(slide, o.x + o.w / 2, o.y + o.h / 2, i);
    if (!bg) return;
    const ratio = contrastRatio(color, bg);
    if (ratio < MIN_TEXT_CONTRAST) out.push({ id: o.id, name: o.name, ratio: Math.round(ratio * 10) / 10 });
  });
  return out;
}
