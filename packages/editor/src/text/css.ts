/**
 * CSS do texto EM EDIÇÃO (docs/EDITOR.md §7 regra 8): as MESMAS regras do `@vnbobo/render`
 * (`render/src/text.ts` — `runCss`, `buildParagraph`), escritas como texto de `style` para os nós
 * do ProseMirror. "Tamanho, fonte e cor têm que bater" com o palco; quebra de linha igual não é
 * exigida (DECISOES #19). O render não exporta estas funções (pedido ao T08 no CONTRACT, E09):
 * enquanto isso, ESTE arquivo é a cópia — mudança de regra no render = mudança aqui.
 *
 * A escala do "Reduzir o texto quando houver excesso" (`fontScale`) e a redução de entrelinha
 * entram por variáveis CSS (`--nv-fs`, `--nv-ln`) na raiz do editor: medir de novo e trocar a escala
 * não refaz os nós.
 */
import { cssFontStack, findSubstitution } from '@vnbobo/fonts';
import {
  OOXML_DEFAULTS,
  type Color,
  type FontSubstitution,
  type Paragraph,
  type RunStyle,
  type Spacing,
  type UnderlineStyle,
} from '@vnbobo/format';

/** Mesmo fator do render (`LINE_PCT_FACTOR`): entrelinha "simples" = 1,2 × a fonte. */
export const LINE_PCT_FACTOR = 1.2;
/** Sobrescrito/subscrito: 2/3 do tamanho (render). */
const BASELINE_SIZE = 2 / 3;

export interface TextCssContext {
  substitutions: Readonly<Record<string, FontSubstitution>>;
}

/** Número curto para CSS (3 casas, sem `-0`). */
function num(n: number): string {
  const r = Math.round(n * 1000) / 1000;
  return Object.is(r, -0) ? '0' : String(r);
}
const px = (n: number): string => `${num(n)}px`;
/** Tamanho escalado pela variável do autoajuste. */
const scaled = (n: number): string => `calc(${px(n)} * var(--nv-fs, 1))`;

/** `#RRGGBB[AA]` → CSS (o alfa vira `rgba`). */
export function cssColor(c: Color): string {
  if (c.length === 9) {
    const r = parseInt(c.slice(1, 3), 16);
    const g = parseInt(c.slice(3, 5), 16);
    const b = parseInt(c.slice(5, 7), 16);
    const a = parseInt(c.slice(7, 9), 16) / 255;
    return `rgba(${r}, ${g}, ${b}, ${num(a)})`;
  }
  return c;
}

function underlineStyle(u: UnderlineStyle): string {
  if (u === 'dbl') return 'double';
  if (u === 'wavyDbl' || u.startsWith('wavy')) return 'wavy';
  if (u.startsWith('dotted')) return 'dotted';
  if (u.startsWith('dash') || u.startsWith('dot')) return 'dashed';
  return 'solid';
}

/** Tamanho efetivo (pt) sem a escala do autoajuste: `size × sizeAdjust` da substituta. */
export function sizeOf(style: RunStyle, ctx: TextCssContext): number {
  return style.size * (findSubstitution(style.font, ctx.substitutions)?.sizeAdjust ?? 1);
}

function decl(out: string[], prop: string, value: string | null | undefined): void {
  if (value) out.push(`${prop}: ${value}`);
}

/** `style` de um trecho (as regras do `runCss` do render). */
export function runCssText(style: RunStyle, ctx: TextCssContext): string {
  const sub = findSubstitution(style.font, ctx.substitutions);
  let size = style.size * (sub?.sizeAdjust ?? 1);
  const out: string[] = [];
  decl(out, 'font-family', cssFontStack(style.font, ctx.substitutions, style.generic ?? 'sans-serif'));
  const base = sub?.weight ?? 400;
  decl(out, 'font-weight', String(style.bold ? Math.max(700, base) : base));
  decl(out, 'font-style', style.italic ? 'italic' : 'normal');
  decl(out, 'font-kerning', style.kern !== undefined && size >= style.kern ? 'normal' : 'none');
  if (style.baseline) {
    decl(out, 'vertical-align', scaled(style.baseline * size));
    size *= BASELINE_SIZE;
  }
  decl(out, 'font-size', scaled(size));
  decl(out, 'color', cssColor(style.color));
  const deco: string[] = [];
  if (style.underline) {
    deco.push('underline');
    decl(out, 'text-decoration-style', underlineStyle(style.underline));
  }
  if (style.strike) {
    deco.push('line-through');
    if (style.strike === 'dbl') decl(out, 'text-decoration-style', 'double');
  }
  if (deco.length) {
    decl(out, 'text-decoration-line', deco.join(' '));
    decl(out, 'text-decoration-color', cssColor(style.color));
  }
  if (style.caps === 'all') decl(out, 'text-transform', 'uppercase');
  else if (style.caps === 'small') decl(out, 'font-variant', 'small-caps');
  if (style.spacing) decl(out, 'letter-spacing', px(style.spacing));
  if (style.highlight) decl(out, 'background-color', cssColor(style.highlight));
  if (style.outline && style.outline.width >= 0) {
    const f = style.outline.fill;
    const color = f.type === 'solid' ? cssColor(f.color) : cssColor(f.stops[0]?.color ?? style.color);
    decl(out, '-webkit-text-stroke', `${px(Math.max(style.outline.width, 0.5))} ${color}`);
  }
  const shadows: string[] = [];
  if (style.shadow) {
    const r = (style.shadow.dir * Math.PI) / 180;
    shadows.push(
      `${px(style.shadow.dist * Math.cos(r))} ${px(style.shadow.dist * Math.sin(r))} ${px(style.shadow.blur)} ${cssColor(style.shadow.color)}`,
    );
  }
  if (style.glow && style.glow.radius > 0) {
    const g = `0 0 ${px(style.glow.radius)} ${cssColor(style.glow.color)}`;
    shadows.push(g, g, g);
  }
  if (shadows.length) decl(out, 'text-shadow', shadows.join(', '));
  return out.join('; ');
}

const ALIGN: Record<NonNullable<Paragraph['align']>, string> = {
  l: 'left',
  ctr: 'center',
  r: 'right',
  just: 'justify',
  dist: 'justify',
};

function spacingCss(s: Spacing | undefined, size: number): string | null {
  if (!s) return null;
  if ('pt' in s) return px(s.pt);
  return `calc(${px(s.pct * LINE_PCT_FACTOR * size)} * var(--nv-fs, 1) * var(--nv-ln, 1))`;
}

/**
 * `style` de um parágrafo (as regras do `buildParagraph` do render). `strut` = estilo do fim do
 * parágrafo (ou do 1º trecho): dá a altura da linha VAZIA e do cursor — no render o bloco tem
 * `font-size: 0` e o parágrafo vazio ganha um espaço de largura zero com o `endStyle`.
 */
export function paragraphCssText(
  p: Omit<Paragraph, 'runs'>,
  first: RunStyle | undefined,
  strut: RunStyle | undefined,
  ctx: TextCssContext,
  wrap: boolean,
): string {
  const out: string[] = [];
  const align = p.align ?? 'l';
  const size = first ? sizeOf(first, ctx) : OOXML_DEFAULTS.fontSizePt;
  decl(out, 'margin', '0');
  decl(out, 'padding', '0');
  decl(out, 'white-space', wrap ? 'pre-wrap' : 'pre');
  decl(out, 'text-align', ALIGN[align]);
  if (align === 'dist') decl(out, 'text-align-last', 'justify');
  decl(out, 'tab-size', px(p.tabSize ?? OOXML_DEFAULTS.tabSizePt));
  if (p.rtl) decl(out, 'direction', 'rtl');
  if (p.marginLeft) decl(out, p.rtl ? 'padding-right' : 'padding-left', px(p.marginLeft));
  if (p.indent) decl(out, 'text-indent', px(p.indent));
  const spacing = p.lineSpacing ?? { pct: 1 };
  decl(
    out,
    'line-height',
    'pt' in spacing ? px(spacing.pt) : `calc(${num(spacing.pct * LINE_PCT_FACTOR)} * var(--nv-ln, 1))`,
  );
  decl(out, 'margin-top', spacingCss(p.spaceBefore, size));
  decl(out, 'margin-bottom', spacingCss(p.spaceAfter, size));
  if (strut) {
    const s = sizeOf(strut, ctx);
    decl(out, 'font-family', cssFontStack(strut.font, ctx.substitutions, strut.generic ?? 'sans-serif'));
    decl(out, 'font-size', scaled(s));
    decl(out, 'color', cssColor(strut.color));
  } else decl(out, 'font-size', '0');
  return out.join('; ');
}

/** Texto do número automático (mesma tabela do render: `autoNumberText`). */
export function autoNumberText(scheme: string, n: number): string {
  const roman = (k: number): string => {
    const map: [number, string][] = [
      [1000, 'm'],
      [900, 'cm'],
      [500, 'd'],
      [400, 'cd'],
      [100, 'c'],
      [90, 'xc'],
      [50, 'l'],
      [40, 'xl'],
      [10, 'x'],
      [9, 'ix'],
      [5, 'v'],
      [4, 'iv'],
      [1, 'i'],
    ];
    let out = '';
    for (const [v, s] of map) while (k >= v) ((out += s), (k -= v));
    return out;
  };
  const alpha = (k: number): string => {
    let out = '';
    for (let x = k; x > 0; x = Math.floor((x - 1) / 26)) out = String.fromCharCode(97 + ((x - 1) % 26)) + out;
    return out;
  };
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain|Minus)?/.exec(scheme);
  if (!m) return `${n}.`;
  const kind = m[1];
  const core =
    kind === 'arabic'
      ? String(n)
      : kind === 'alphaLc'
        ? alpha(n)
        : kind === 'alphaUc'
          ? alpha(n).toUpperCase()
          : kind === 'romanLc'
            ? roman(n)
            : roman(n).toUpperCase();
  switch (m[2]) {
    case 'ParenR':
      return `${core})`;
    case 'ParenBoth':
      return `(${core})`;
    case 'Plain':
      return core;
    case 'Minus':
      return `- ${core} -`;
    default:
      return `${core}.`;
  }
}
