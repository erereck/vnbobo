/**
 * Texto (FORMATO §6.2): `TextBody` → HTML. Parágrafos são blocos (`.nv-p`), trechos são
 * `<span>` com o estilo EFETIVO (o importador já resolveu a herança).
 *
 * Decisões (com o porquê):
 * - Pilha de fontes `cssFontStack` (substituta livre → autorada → genérica); tamanho em px = pt
 *   (o palco inteiro é escalado). `FontSubstitution.weight/sizeAdjust` aplicados.
 * - `.nv-p` tem `font-size: 0`: o "strut" do bloco não impõe altura mínima de linha; a altura
 *   de cada linha vem só dos trechos (como no PowerPoint, a maior fonte da linha manda).
 *   Parágrafo vazio = espaço de largura zero com o `endStyle` (dá a altura certa).
 * - Espaçamento: `pct` = 1,2 × pct (aproximação do protótipo, validada nos diálogos); sem
 *   `lineSpacing` = `pct: 1` (o "simples" do PowerPoint) = `line-height: 1.2` (não `normal`);
 *   `pt` = px exatos.
 * - `kern` ausente = SEM kerning (o PowerPoint só faz kerning a partir de `kern`).
 * - Sobrescrito/subscrito (`baseline`) = deslocamento + 2/3 do tamanho.
 * - `wrap: false` = cada parágrafo é uma linha flexível centralizada pelo alinhamento (o texto
 *   transborda para os dois lados no centro, como no PowerPoint).
 * - Âncora vertical = `justify-content` de uma coluna flexível; o transbordo segue a âncora
 *   (`autofit: shape` mantém a altura gravada e `overflow: visible`).
 * - Preenchimento especial de texto (gradiente/imagem) = fundo do bloco de texto (caixa de
 *   referência = retângulo de texto da forma) com `background-clip: text`; trechos com
 *   `fill` ficam com cor transparente. Só o 1º preenchimento especial do corpo é usado.
 *   A sombra/brilho DESSES trechos vira `filter: drop-shadow()` no bloco de texto (por trás
 *   do conjunto já recortado): `text-shadow` seria pintado POR CIMA do fundo recortado e
 *   escureceria o gradiente (título de fim de capítulo do ep3, s2880). Nos jogos, todo corpo com
 *   preenchimento especial tem um só trecho (24 corpos), então o filtro é exato.
 * - Tabulação: `tab-size` = `tabSize` (padrão 72 pt); `tabs` explícitas são aproximadas pelo
 *   `tab-size` (CSS não tem paradas arbitrárias).
 * - Partes para animação (`splitTextParts`): letras/palavras pela MESMA definição do runtime
 *   (`iterationUnits` do formato); palavras e letras viram `inline-block` (transformáveis).
 *   `inline-block` perde o kerning/ligaduras entre letras e as quebras DENTRO da palavra (hífen,
 *   palavra maior que a linha), o que mudava a quebra de linha de falas reais (Salve, ep1).
 *   Por isso `alignSplitLayout` mede as letras no fluxo normal (`.nv-flow`: partes `inline`,
 *   que preservam kerning e quebras) e reproduz esse layout com as letras `inline-block`:
 *   quebras de linha forçadas onde estavam, parágrafo sem quebra automática e alinhado à
 *   esquerda, e `margin-left` por letra levando cada uma à posição medida.
 */
import { findSubstitution, cssFontStack } from '@vnbobo/fonts';
import {
  iterationUnits,
  OOXML_DEFAULTS,
  type Bullet,
  type FontSubstitution,
  type GradientFill,
  type ImageFill,
  type NoFill,
  type Paragraph,
  type Rect,
  type Run,
  type RunStyle,
  type Spacing,
  type TextBody,
  type UnderlineStyle,
} from '@vnbobo/format';
import { cssColor, html, num, px, setCss } from './css.ts';
import { mulLinear, rotationLinear, type Linear2 } from './effects.ts';
import { cssGradient, insetRect, lineColor, tileOrigin } from './paint.ts';
import type { AssetResolver } from './index.ts';

export interface TextContext {
  doc: Document;
  substitutions: Readonly<Record<string, FontSubstitution>>;
  assets: AssetResolver;
  imageUrls: Set<string>;
  /** Cache de substituição/pilha por família (montagem de ~170 objetos sem refazer buscas). */
  fontCache?: Map<string, FontInfo>;
}

interface FontInfo {
  sub: FontSubstitution | null;
  stack: string;
}

function fontInfo(ctx: TextContext, family: string, generic: RunStyle['generic']): FontInfo {
  const key = `${family}\u0000${generic ?? ''}`;
  const cache = (ctx.fontCache ??= new Map());
  let info = cache.get(key);
  if (!info) {
    info = {
      sub: findSubstitution(family, ctx.substitutions),
      stack: cssFontStack(family, ctx.substitutions, generic ?? 'sans-serif'),
    };
    cache.set(key, info);
  }
  return info;
}

const ALIGN: Record<NonNullable<Paragraph['align']>, string> = {
  l: 'left',
  ctr: 'center',
  r: 'right',
  just: 'justify',
  dist: 'justify',
};

const FLEX_ALIGN: Record<NonNullable<Paragraph['align']>, string> = {
  l: 'flex-start',
  ctr: 'center',
  r: 'flex-end',
  just: 'flex-start',
  dist: 'flex-start',
};

const ANCHOR: Record<TextBody['anchor'], string> = {
  t: 'flex-start',
  ctr: 'center',
  b: 'flex-end',
  just: 'center',
  dist: 'center',
};

/** Fator de altura de linha "simples" do PowerPoint (aproximação usada com `lineSpacing.pct`). */
export const LINE_PCT_FACTOR = 1.2;
/** Escala de sobrescrito/subscrito. */
const BASELINE_SIZE = 2 / 3;

const ZWSP = '​';

/** Peso CSS efetivo de um trecho (substituta com peso fixo, ex. Arial Rounded MT Bold → 700). */
function fontWeight(style: RunStyle, sub: FontSubstitution | null): number {
  const base = sub?.weight ?? 400;
  return style.bold ? Math.max(700, base) : base;
}

function underlineCss(u: UnderlineStyle): { line: string; style: string } {
  if (u === 'dbl' || u === 'wavyDbl') return { line: 'underline', style: u === 'dbl' ? 'double' : 'wavy' };
  if (u.startsWith('dotted')) return { line: 'underline', style: 'dotted' };
  if (u.startsWith('dash') || u.startsWith('dot')) return { line: 'underline', style: 'dashed' };
  if (u.startsWith('wavy')) return { line: 'underline', style: 'wavy' };
  return { line: 'underline', style: 'solid' };
}

/** Tamanho efetivo em pt (escala do `normAutofit` × `sizeAdjust` da substituta). */
export function effectiveSize(style: RunStyle, ctx: TextContext, fontScale: number): number {
  const { sub } = fontInfo(ctx, style.font, style.generic);
  return style.size * fontScale * (sub?.sizeAdjust ?? 1);
}

/**
 * Sombra/brilho de um trecho como filtros CSS (`drop-shadow`), para o bloco de texto com
 * preenchimento especial (ver o topo do arquivo). Ordem igual à das formas: brilho, depois sombra.
 */
export function runEffectFilters(style: RunStyle): string[] {
  const out: string[] = [];
  if (style.glow && style.glow.radius > 0) {
    const g = `drop-shadow(0 0 ${px(style.glow.radius / 2)} ${cssColor(style.glow.color)})`;
    out.push(g, g);
  }
  if (style.shadow) {
    const r = (style.shadow.dir * Math.PI) / 180;
    out.push(
      `drop-shadow(${px(style.shadow.dist * Math.cos(r))} ${px(style.shadow.dist * Math.sin(r))} ${px(Math.max(0, style.shadow.blur))} ${cssColor(style.shadow.color)})`,
    );
  }
  return out;
}

/**
 * Estilo CSS de um trecho (fonte substituta, tamanho, cor, decoração, efeitos de trecho).
 * `effectsAsFilter`: a sombra/brilho do trecho vai para o filtro do bloco (`runEffectFilters`),
 * não para `text-shadow`.
 */
export function runCss(
  style: RunStyle,
  ctx: TextContext,
  fontScale: number,
  effectsAsFilter = false,
): Record<string, string | null> {
  const { sub, stack } = fontInfo(ctx, style.font, style.generic);
  let size = style.size * fontScale * (sub?.sizeAdjust ?? 1);
  const out: Record<string, string | null> = {};
  out['font-family'] = stack;
  out['font-weight'] = String(fontWeight(style, sub));
  out['font-style'] = style.italic ? 'italic' : null;
  out['font-kerning'] = style.kern !== undefined && size >= style.kern ? 'normal' : 'none';
  if (style.baseline) {
    out['vertical-align'] = px(style.baseline * size);
    size *= BASELINE_SIZE;
  }
  out['font-size'] = px(size);
  if (style.fill) {
    // gradiente/imagem: o fundo do bloco de texto aparece pelas letras (`background-clip: text`);
    // `none`: só o contorno aparece
    out['color'] = 'transparent';
    out['-webkit-text-fill-color'] = 'transparent';
  } else {
    out['color'] = cssColor(style.color);
  }
  const deco: string[] = [];
  if (style.underline) {
    const u = underlineCss(style.underline);
    deco.push(u.line);
    out['text-decoration-style'] = u.style;
  }
  if (style.strike) {
    deco.push('line-through');
    if (style.strike === 'dbl') out['text-decoration-style'] = 'double';
  }
  if (deco.length) {
    out['text-decoration-line'] = deco.join(' ');
    out['text-decoration-color'] = cssColor(style.color);
  }
  if (style.caps === 'all') out['text-transform'] = 'uppercase';
  else if (style.caps === 'small') out['font-variant'] = 'small-caps';
  if (style.spacing) out['letter-spacing'] = px(style.spacing);
  if (style.highlight) out['background-color'] = cssColor(style.highlight);
  if (style.outline && style.outline.width >= 0) {
    out['-webkit-text-stroke'] = `${px(Math.max(style.outline.width, 0.5))} ${lineColor(style.outline)}`;
  }
  const shadows: string[] = [];
  if (effectsAsFilter) return out;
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
  if (shadows.length) out['text-shadow'] = shadows.join(', ');
  return out;
}

function spacingPx(s: Spacing | undefined, size: number, lnReduction: number): string | null {
  if (!s) return null;
  if ('pt' in s) return px(s.pt);
  return px(s.pct * LINE_PCT_FACTOR * size * (1 - lnReduction));
}

function firstStyle(p: Paragraph): RunStyle | undefined {
  return p.runs.find((r) => r.text.length > 0) ?? p.runs[0] ?? p.endStyle;
}

// ---------------------------------------------------------------------------
// Marcadores
// ---------------------------------------------------------------------------

function toRoman(n: number): string {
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
  for (const [v, s] of map) while (n >= v) ((out += s), (n -= v));
  return out;
}

function toAlpha(n: number): string {
  let out = '';
  for (let k = n; k > 0; k = Math.floor((k - 1) / 26)) out = String.fromCharCode(97 + ((k - 1) % 26)) + out;
  return out;
}

/** Texto do número automático (`ST_TextAutonumberScheme`, os comuns; resto = `1.`). */
export function autoNumberText(scheme: string, n: number): string {
  const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Period|ParenR|ParenBoth|Plain|Minus)?/.exec(scheme);
  if (!m) return `${n}.`;
  const kind = m[1];
  let core =
    kind === 'arabic'
      ? String(n)
      : kind === 'alphaLc'
        ? toAlpha(n)
        : kind === 'alphaUc'
          ? toAlpha(n).toUpperCase()
          : kind === 'romanLc'
            ? toRoman(n)
            : toRoman(n).toUpperCase();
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
      core += '.';
      return core;
  }
}

function bulletSpan(
  b: Bullet,
  label: string,
  p: Paragraph,
  ctx: TextContext,
  fontScale: number,
): HTMLSpanElement | null {
  if (b.type === 'none') return null;
  const base = firstStyle(p);
  if (!base) return null;
  const { underline: _u, strike: _s, fill: _f, ...rest } = base;
  void _u;
  void _s;
  void _f;
  const style: RunStyle = {
    ...rest,
    font: b.font ?? base.font,
    color: b.color ?? base.color,
    size: base.size * (b.size ?? 1),
  };
  const span = html(ctx.doc, 'span', 'nv-bu');
  setCss(span, runCss(style, ctx, fontScale));
  const indent = p.indent ?? 0;
  if (indent < 0) span.style.minWidth = px(-indent);
  span.textContent = indent < 0 ? label : `${label} `;
  return span;
}

// ---------------------------------------------------------------------------
// Corpo de texto
// ---------------------------------------------------------------------------

/** Preenchimento especial (gradiente/imagem) de um trecho, se houver. */
function specialOf(r: RunStyle): GradientFill | ImageFill | null {
  const f: GradientFill | ImageFill | NoFill | undefined = r.fill;
  return f && f.type !== 'none' ? f : null;
}

/** Primeiro trecho com preenchimento especial (gradiente/imagem) do corpo, se houver. */
function specialRun(paragraphs: readonly Paragraph[]): (Run & { fill: GradientFill | ImageFill }) | null {
  for (const p of paragraphs) {
    for (const r of p.runs) if (r.text && specialOf(r)) return r as Run & { fill: GradientFill | ImageFill };
  }
  return null;
}

export interface TextLayout {
  /** `.nv-text` (posicionado no retângulo de texto menos as margens). */
  el: HTMLElement;
  /** Um `.nv-p` por parágrafo. */
  paragraphs: HTMLElement[];
  /** Retângulo de texto (sem margens) no referencial da caixa do objeto (pt). */
  rect: Rect;
  /** Parágrafos efetivos (com o texto do mundo aplicado). */
  source: readonly Paragraph[];
  /** Corpo de texto (propriedades do bloco). */
  body: TextBody;
  fontScale: number;
  /**
   * Parte linear 2D da transformação do `.nv-text` (rotação do corpo, `vert270`, contra-espelho)
   * em torno do centro do retângulo de texto; a câmera 3D do texto fica de fora (aproximação do
   * teste de toque, como nos objetos).
   */
  linear: Linear2;
  /** Filtros do bloco vindos dos trechos (sombra/brilho de texto com preenchimento especial). */
  filters: string[];
}

/** Monta o texto de um corpo dentro do retângulo `textRect` (pt, referencial da caixa). */
export function buildText(
  body: TextBody,
  paragraphs: readonly Paragraph[],
  textRect: Rect,
  ctx: TextContext,
  opts: { counterMirror: boolean; scene3d?: string | null },
): TextLayout {
  const doc = ctx.doc;
  const el = html(doc, 'div', body.wrap ? 'nv-text' : 'nv-text nv-nowrap');
  const ins = body.insets;
  const rect: Rect = {
    x: textRect.x + ins.l,
    y: textRect.y + ins.t,
    w: Math.max(0, textRect.w - ins.l - ins.r),
    h: Math.max(0, textRect.h - ins.t - ins.b),
  };
  el.style.left = px(rect.x);
  el.style.top = px(rect.y);
  el.style.width = px(rect.w);
  el.style.height = px(rect.h);
  el.style.justifyContent = ANCHOR[body.anchor] ?? 'flex-start';
  if (body.anchorCenter) el.style.alignItems = 'center';
  if (body.vert && body.vert !== 'horz') {
    el.style.writingMode = body.vert === 'mongolianVert' ? 'vertical-lr' : 'vertical-rl';
  }
  const transforms: string[] = [];
  let linear: Linear2 = [1, 0, 0, 1];
  if (body.rot) {
    transforms.push(`rotate(${num(body.rot)}deg)`);
    linear = mulLinear(linear, rotationLinear(body.rot));
  }
  if (body.vert === 'vert270') {
    transforms.push('rotate(180deg)');
    linear = mulLinear(linear, rotationLinear(180));
  }
  if (opts.counterMirror) {
    transforms.push('scaleX(-1)');
    linear = mulLinear(linear, [-1, 0, 0, 1]);
  }
  if (opts.scene3d) transforms.push(opts.scene3d);
  if (transforms.length) el.style.transform = transforms.join(' ');
  const fontScale = body.autofit === 'normal' ? (body.fontScale ?? 1) : 1;
  const lnReduction = body.autofit === 'normal' ? (body.lineSpaceReduction ?? 0) : 0;

  const special = specialRun(paragraphs);
  let filters: string[] = [];
  if (special) {
    applyTextFill(el, special.fill, rect, ctx);
    // efeitos do 1º trecho especial que os tenha (aproximação se houver trechos com efeitos diferentes)
    const fxRun = paragraphs
      .flatMap((p) => p.runs)
      .find((r) => r.text && specialOf(r) && (r.shadow || (r.glow && r.glow.radius > 0)));
    filters = fxRun ? runEffectFilters(fxRun) : [];
    if (filters.length) el.style.filter = filters.join(' ');
  }

  let host: HTMLElement = el;
  if (body.columns && body.columns.count > 1) {
    host = html(doc, 'div');
    host.style.columnCount = String(body.columns.count);
    host.style.columnGap = px(body.columns.spacing);
    host.style.width = '100%';
    el.appendChild(host);
  }

  const out: HTMLElement[] = [];
  const counters: number[] = [];
  paragraphs.forEach((p, i) => {
    const level = p.level ?? 0;
    let label = '';
    if (p.bullet?.type === 'autoNum') {
      const startAt = p.bullet.startAt ?? 1;
      counters[level] = counters[level] === undefined ? startAt : (counters[level] as number) + 1;
      counters.length = level + 1;
      label = autoNumberText(p.bullet.scheme, counters[level] as number);
    } else {
      counters.length = Math.min(counters.length, level);
      if (p.bullet?.type === 'char') label = p.bullet.char;
    }
    const pe = buildParagraph(p, i, body.wrap, label, ctx, fontScale, lnReduction, !!special);
    out.push(pe);
    host.appendChild(pe);
  });
  return { el, paragraphs: out, rect, source: paragraphs, body, fontScale, linear, filters };
}

function applyTextFill(el: HTMLElement, fill: GradientFill | ImageFill, rect: Rect, ctx: TextContext): void {
  if (fill.type === 'gradient') {
    el.style.backgroundImage = cssGradient(fill);
    el.style.backgroundSize = '100% 100%';
  } else {
    const url = ctx.assets.imageUrl(fill.image, { w: rect.w, h: rect.h });
    ctx.imageUrls.add(url);
    el.style.backgroundImage = `url("${url.replace(/"/g, '%22')}")`;
    if (fill.mode === 'tile' && fill.tile && fill.tile.w > 0 && fill.tile.h > 0) {
      const o = tileOrigin(fill.tile, { x: 0, y: 0, w: rect.w, h: rect.h });
      el.style.backgroundSize = `${px(fill.tile.w)} ${px(fill.tile.h)}`;
      el.style.backgroundPosition = `${px(o.x)} ${px(o.y)}`;
      el.style.backgroundRepeat = 'repeat';
    } else {
      const a = insetRect({ x: 0, y: 0, w: rect.w, h: rect.h }, fill.stretchInsets);
      el.style.backgroundSize = `${px(a.w)} ${px(a.h)}`;
      el.style.backgroundPosition = `${px(a.x)} ${px(a.y)}`;
      el.style.backgroundRepeat = 'no-repeat';
    }
  }
  setCss(el, { 'background-clip': 'text', '-webkit-background-clip': 'text' });
}

function appendRunText(span: HTMLElement, text: string, doc: Document): void {
  const parts = text.split('\n');
  parts.forEach((t, i) => {
    if (i > 0) span.appendChild(doc.createElement('br'));
    if (t) span.appendChild(doc.createTextNode(t));
  });
}

function buildParagraph(
  p: Paragraph,
  index: number,
  wrap: boolean,
  label: string,
  ctx: TextContext,
  fontScale: number,
  lnReduction: number,
  bodyHasSpecialFill: boolean,
): HTMLElement {
  const doc = ctx.doc;
  const pe = html(doc, 'div', 'nv-p');
  pe.dataset['p'] = String(index);
  const align = p.align ?? 'l';
  const base = firstStyle(p);
  const size = base ? effectiveSize(base, ctx, fontScale) : OOXML_DEFAULTS.fontSizePt;
  const css: Record<string, string | null> = {
    'text-align': ALIGN[align],
    'tab-size': px(p.tabSize ?? OOXML_DEFAULTS.tabSizePt),
    '-moz-tab-size': px(p.tabSize ?? OOXML_DEFAULTS.tabSizePt),
  };
  if (align === 'dist') css['text-align-last'] = 'justify';
  if (p.rtl) css['direction'] = 'rtl';
  if (p.marginLeft) css[p.rtl ? 'padding-right' : 'padding-left'] = px(p.marginLeft);
  if (p.indent) css['text-indent'] = px(p.indent);
  const spacing = p.lineSpacing ?? { pct: 1 };
  css['line-height'] = 'pt' in spacing ? px(spacing.pt) : num(spacing.pct * LINE_PCT_FACTOR * (1 - lnReduction));
  css['margin-top'] = spacingPx(p.spaceBefore, size, lnReduction);
  css['margin-bottom'] = spacingPx(p.spaceAfter, size, lnReduction);
  if (!wrap) css['justify-content'] = FLEX_ALIGN[align];
  setCss(pe, css);

  const target = wrap ? pe : pe.appendChild(html(doc, 'div', 'nv-pi'));
  if (p.bullet && label) {
    const bu = bulletSpan(p.bullet, label, p, ctx, fontScale);
    if (bu) target.appendChild(bu);
  }
  const hasText = p.runs.some((r) => r.text.length > 0);
  if (hasText) {
    p.runs.forEach((r, ri) => {
      if (!r.text) return;
      const span = html(doc, 'span', 'nv-r');
      span.dataset['r'] = String(ri);
      setCss(span, runCss(r, ctx, fontScale, bodyHasSpecialFill && !!specialOf(r)));
      if (r.lang) span.lang = r.lang;
      if (r.link) span.dataset['link'] = '1';
      appendRunText(span, r.text, doc);
      target.appendChild(span);
    });
  } else {
    const st = p.endStyle ?? base;
    const span = html(doc, 'span', 'nv-r');
    if (st) setCss(span, runCss(st, ctx, fontScale));
    span.textContent = ZWSP;
    target.appendChild(span);
  }
  return pe;
}

// ---------------------------------------------------------------------------
// Texto do mundo (`setText`) e partes para animação
// ---------------------------------------------------------------------------

/** Corpo padrão para `setText` num objeto sem texto. */
export function defaultTextBody(): TextBody {
  return {
    insets: { ...OOXML_DEFAULTS.textInsets },
    anchor: 'ctr',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ align: 'ctr', runs: [] }],
  };
}

/**
 * Parágrafos efetivos com o texto do mundo: o texto vira UM parágrafo (`\n` = quebra de
 * linha) com as propriedades do 1º parágrafo e o estilo do 1º trecho (como `TextRange.Text`
 * no VBA, que herda o estilo do início).
 */
export function paragraphsWithText(body: TextBody, text: string): Paragraph[] {
  const first = body.paragraphs[0];
  const style: RunStyle = (first && firstStyle(first)) ?? {
    font: 'Calibri',
    size: OOXML_DEFAULTS.fontSizePt,
    color: '#000000',
  };
  const { text: _ignored, link: _link, field: _field, ...runStyle } = style as Run;
  void _ignored;
  void _link;
  void _field;
  const para: Paragraph = { ...(first ?? { runs: [] }), runs: [{ ...runStyle, text }] };
  delete para.bullet;
  return [para];
}

/** Letra dividida, com a posição no texto do parágrafo (para `alignSplitLayout`). */
export interface SplitLetter {
  el: HTMLElement;
  paragraph: number;
  /** Intervalo [start, end) no texto concatenado dos trechos do parágrafo. */
  start: number;
  end: number;
  /** `.nv-w` da palavra que contém a letra. */
  word: HTMLElement;
  /** É a primeira letra da palavra. */
  first: boolean;
}

export interface SplitParts {
  letters: HTMLElement[];
  words: HTMLElement[];
  paragraphs: HTMLElement[];
  /** Uma entrada por letra, na ordem de `letters`. */
  meta: SplitLetter[];
}

/**
 * Divide o DOM do texto em palavras/letras pela definição normativa (`iterationUnits`).
 * Reconstrói o conteúdo de cada parágrafo: espaços continuam como texto, cada palavra é um
 * `.nv-w` e cada letra um `.nv-ch` (ambos `inline-block`), com os estilos dos trechos
 * preservados (uma palavra pode atravessar trechos). O layout do fluxo normal é reproduzido
 * depois por `alignSplitLayout` (precisa de layout do navegador).
 */
export function splitTextParts(layout: TextLayout, doc: Document): SplitParts {
  const letters: HTMLElement[] = [];
  const words: HTMLElement[] = [];
  const meta: SplitLetter[] = [];
  layout.source.forEach((p, pi) => {
    const pe = layout.paragraphs[pi];
    if (!pe) return;
    // filhos diretos (sem seletores: barato e sem caches de consulta presos ao documento)
    const target =
      (Array.from(pe.children).find((c) => c.classList.contains('nv-pi')) as HTMLElement | undefined) ?? pe;
    const runSpans = Array.from(target.children).filter((c) => c.classList.contains('nv-r')) as HTMLElement[];
    if (!p.runs.some((r) => r.text.length > 0)) return;
    const styleByRun = new Map<number, { style: string; lang: string }>();
    for (const s of runSpans)
      styleByRun.set(Number(s.dataset['r']), { style: s.getAttribute('style') ?? '', lang: s.lang });
    for (const s of runSpans) s.remove();
    const text = p.runs.map((r) => r.text).join('');
    const runOf: number[] = [];
    p.runs.forEach((r, ri) => {
      for (let k = 0; k < r.text.length; k++) runOf.push(ri);
    });
    const letterUnits = iterationUnits([p], 'letter');
    const wordUnits = iterationUnits([p], 'word');
    const letterAt = new Map<number, number>();
    for (const u of letterUnits) letterAt.set(u.start, u.end);
    let pos = 0;
    let wi = 0;
    const styledSpan = (ri: number): HTMLElement => {
      const span = html(doc, 'span', 'nv-r');
      span.dataset['r'] = String(ri);
      const st = styleByRun.get(ri);
      if (st?.style) span.setAttribute('style', st.style);
      if (st?.lang) span.lang = st.lang;
      return span;
    };
    while (pos < text.length) {
      const w = wordUnits[wi];
      if (w && pos === w.start) {
        const we = html(doc, 'span', 'nv-w');
        words.push(we);
        let k = w.start;
        // letra (grafema) aberta: pode continuar no trecho seguinte (ex. marcas combinantes com
        // outro estilo) — a continuação entra na MESMA `.nv-ch`, num `<span>` com o estilo do trecho
        let open: { el: HTMLElement; end: number } | null = null;
        while (k < w.end) {
          const ri = runOf[k] as number;
          let end = k;
          while (end < w.end && runOf[end] === ri) end++;
          let q = k;
          if (open && q < open.end) {
            const stop = Math.min(open.end, end);
            const cont = html(doc, 'span');
            const st = styleByRun.get(ri);
            if (st?.style) cont.setAttribute('style', st.style);
            cont.textContent = text.slice(q, stop);
            open.el.appendChild(cont);
            q = stop;
          }
          if (q < end) {
            const span = styledSpan(ri);
            while (q < end) {
              const le = letterAt.get(q) ?? q + 1;
              const ch = html(doc, 'span', 'nv-ch');
              ch.textContent = text.slice(q, Math.min(le, end));
              span.appendChild(ch);
              letters.push(ch);
              meta.push({ el: ch, paragraph: pi, start: q, end: le, word: we, first: q === w.start });
              open = { el: ch, end: le };
              q = Math.min(le, end);
            }
            we.appendChild(span);
          }
          k = end;
        }
        target.appendChild(we);
        pos = w.end;
        wi++;
      } else {
        const stop = w ? w.start : text.length;
        let k = pos;
        while (k < stop) {
          const ri = runOf[k] as number;
          let end = k;
          while (end < stop && runOf[end] === ri) end++;
          const seg = text.slice(k, end);
          const span = styledSpan(ri);
          appendRunText(span, seg, doc);
          target.appendChild(span);
          k = end;
        }
        pos = stop;
      }
    }
  });
  return { letters, words, paragraphs: layout.paragraphs, meta };
}

// ---------------------------------------------------------------------------
// Layout das partes = layout do fluxo normal
// ---------------------------------------------------------------------------

/** O que `alignSplitLayout` mudou (para desfazer antes de medir de novo). */
interface AlignState {
  brs: HTMLElement[];
  inlineWords: HTMLElement[];
  margins: HTMLElement[];
  styles: [HTMLElement, string, string, string][];
}

const alignStates = new WeakMap<TextLayout, AlignState>();

/** Desfaz `alignSplitLayout` (quebras forçadas, palavras `inline`, margens, estilos de parágrafo). */
export function resetSplitLayout(layout: TextLayout): void {
  const st = alignStates.get(layout);
  if (!st) return;
  alignStates.delete(layout);
  for (const br of st.brs) br.remove();
  for (const w of st.inlineWords) w.classList.remove('nv-wi');
  for (const el of st.margins) el.style.marginLeft = '';
  for (const [el, prop, value, priority] of st.styles.reverse()) {
    if (value) el.style.setProperty(prop, value, priority);
    else el.style.removeProperty(prop);
  }
}

/** A letra `b` começa outra linha em relação à anterior `a` (texto da esquerda para a direita). */
function startsLine(a: DOMRect, b: DOMRect): boolean {
  // tolerâncias relativas à altura das letras (texto de 1 pt existe: dados invisíveis das cartas)
  const h = Math.min(a.height, b.height);
  return b.left < a.left - Math.min(0.5, h / 4) || b.top >= a.bottom - h / 4;
}

/** Letras de escrita da direita para a esquerda (hebraico, árabe…): a ordem visual não é a do texto. */
const RTL_CHARS = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Primeiro filho com a classe (filhos diretos; sem seletores). */
function childWithClass(el: HTMLElement, cls: string): HTMLElement | undefined {
  return Array.from(el.children).find((c) => c.classList.contains(cls)) as HTMLElement | undefined;
}

/** Medida do texto inteiro (tela): uma por letra, na ordem de `SplitParts.meta`, e os marcadores. */
export interface UnsplitMeasure {
  letters: DOMRect[];
  /** Marcador (`.nv-bu`) por índice de parágrafo. */
  bullets: Map<number, DOMRect>;
}

/**
 * Retângulos (tela) das letras (`iterationUnits`, na ordem de `SplitParts.meta`) e dos marcadores
 * medidos no texto AINDA SEM DIVISÃO, com `Range` sobre os nós de texto dos trechos — o layout
 * exato que a divisão deve reproduzir. `null` sem layout ou se o DOM não for o do `buildText`.
 */
export function measureUnsplitLetters(layout: TextLayout): UnsplitMeasure | null {
  const tr = layout.el.getBoundingClientRect();
  const doc = layout.el.ownerDocument;
  if (!(tr.width > 0) || typeof doc.createRange !== 'function') return null;
  const out: DOMRect[] = [];
  const bullets = new Map<number, DOMRect>();
  for (let pi = 0; pi < layout.source.length; pi++) {
    const p = layout.source[pi] as Paragraph;
    const pe = layout.paragraphs[pi];
    if (!pe || !p.runs.some((r) => r.text.length > 0)) continue;
    const target = childWithClass(pe, 'nv-pi') ?? pe;
    const bu = childWithClass(target, 'nv-bu');
    if (bu) bullets.set(pi, bu.getBoundingClientRect());
    const spans = new Map<number, HTMLElement>();
    for (const c of Array.from(target.children)) {
      const r = (c as HTMLElement).dataset?.['r'];
      if (c.classList.contains('nv-r') && r !== undefined) spans.set(Number(r), c as HTMLElement);
    }
    // nós de texto → intervalo no texto do parágrafo (`\n` = <br>, como em `appendRunText`)
    const nodes: { node: Text; start: number; end: number }[] = [];
    let base = 0;
    p.runs.forEach((r, ri) => {
      let pos = base;
      for (const n of Array.from(spans.get(ri)?.childNodes ?? [])) {
        if (n.nodeType === 3) {
          const len = (n as Text).data.length;
          nodes.push({ node: n as Text, start: pos, end: pos + len });
          pos += len;
        } else if (n.nodeName === 'BR') pos += 1;
      }
      base += r.text.length;
    });
    for (const u of iterationUnits([p], 'letter')) {
      const seg = nodes.find((s) => u.start >= s.start && u.start < s.end);
      if (!seg) return null;
      const range = doc.createRange();
      range.setStart(seg.node, u.start - seg.start);
      range.setEnd(seg.node, Math.min(u.end, seg.end) - seg.start);
      out.push(range.getBoundingClientRect());
    }
  }
  return { letters: out, bullets };
}

/**
 * Reproduz, com as letras `inline-block` (transformáveis), o layout do fluxo normal do texto:
 *
 * 1. mede cada letra com `.nv-flow` no bloco (palavras e letras `inline`: o navegador quebra
 *    as linhas e aplica kerning/ligaduras como no texto sem divisão);
 * 2. força as quebras de linha medidas (`<br class="nv-brk">`; uma quebra no meio da palavra —
 *    hífen ou palavra maior que a linha — deixa o `.nv-w` `inline`, `.nv-wi`, e a palavra perde
 *    a transformação própria; as letras continuam transformáveis);
 * 3. parágrafo sem quebra automática (`pre`) e alinhado à esquerda;
 * 4. `margin-left` (na palavra, para a 1ª letra dela; senão na letra): a primeira letra da linha
 *    vai à posição medida e as outras mantêm o avanço medido (kerning).
 *
 * O passo 1 usa `unsplit` (medida EXATA do texto antes da divisão, `measureUnsplitLetters`)
 * quando houver; `.nv-flow` serve para refazer depois (ex. fontes que carregaram mais tarde) e
 * pode diferir em frações de px por letra (arredondamento por elemento).
 *
 * Exige layout (navegador) e o pose sem transformações (o chamador zera as do objeto, dos grupos
 * e do bloco de texto). Pula parágrafos RTL ou com letras RTL (a ordem visual não é a do texto),
 * com tabulação (as paradas dependem da posição) e corpos verticais ou em colunas. Devolve
 * `false` se não fez nada (ex. happy-dom, sem layout).
 */
export function alignSplitLayout(
  layout: TextLayout,
  meta: readonly SplitLetter[],
  unsplit?: UnsplitMeasure | null,
): boolean {
  resetSplitLayout(layout);
  const body = layout.body;
  if (meta.length === 0 || (body.vert && body.vert !== 'horz') || (body.columns && body.columns.count > 1))
    return false;
  const tr = layout.el.getBoundingClientRect();
  if (!(tr.width > 0) || !(layout.rect.w > 0)) return false;
  const k = layout.rect.w / tr.width;
  const texts = layout.source.map((p) => p.runs.map((r) => r.text).join(''));
  const eligible = layout.source.map(
    (p, i) => !p.rtl && !/[\t]/.test(texts[i] ?? '') && !RTL_CHARS.test(texts[i] ?? ''),
  );
  const exact = unsplit && unsplit.letters.length === meta.length ? unsplit : null;
  const picked = meta.map((l, i) => ({ l, i })).filter(({ l }) => eligible[l.paragraph]);
  const letters = picked.map(({ l }) => l);
  if (letters.length === 0) return false;
  const doc = layout.el.ownerDocument;
  const paragraphs = new Set(letters.map((l) => l.paragraph));
  const bulletOf = (pi: number): HTMLElement | undefined => {
    const pe = layout.paragraphs[pi];
    return pe ? childWithClass(childWithClass(pe, 'nv-pi') ?? pe, 'nv-bu') : undefined;
  };

  let flow: DOMRect[];
  let bullets: Map<number, DOMRect>;
  if (exact) {
    flow = picked.map(({ i }) => exact.letters[i] as DOMRect);
    bullets = exact.bullets;
  } else {
    layout.el.classList.add('nv-flow');
    flow = letters.map((l) => l.el.getBoundingClientRect());
    bullets = new Map();
    for (const pi of paragraphs) {
      const bu = bulletOf(pi);
      if (bu) bullets.set(pi, bu.getBoundingClientRect());
    }
    layout.el.classList.remove('nv-flow');
  }

  const st: AlignState = { brs: [], inlineWords: [], margins: [], styles: [] };
  alignStates.set(layout, st);
  const setStyle = (el: HTMLElement, prop: string, value: string): void => {
    st.styles.push([el, prop, el.style.getPropertyValue(prop), el.style.getPropertyPriority(prop)]);
    el.style.setProperty(prop, value);
  };
  const lineStart: boolean[] = [];
  letters.forEach((l, i) => {
    const prev = i > 0 ? letters[i - 1] : undefined;
    const samePara = !!prev && prev.paragraph === l.paragraph;
    const start = !samePara || startsLine(flow[i - 1] as DOMRect, flow[i] as DOMRect);
    lineStart.push(start);
    if (!start || !samePara || !prev) return;
    // quebra já explícita (`\n` = <br>) entre as duas letras
    if ((texts[l.paragraph] ?? '').slice(prev.end, l.start).includes('\n')) return;
    const br = doc.createElement('br');
    br.className = 'nv-brk';
    if (l.first) l.word.parentNode?.insertBefore(br, l.word);
    else {
      if (!l.word.classList.contains('nv-wi')) {
        l.word.classList.add('nv-wi');
        st.inlineWords.push(l.word);
      }
      l.el.parentNode?.insertBefore(br, l.el);
    }
    st.brs.push(br);
  });
  for (const pi of paragraphs) {
    const pe = layout.paragraphs[pi];
    if (!pe) continue;
    if (body.wrap) setStyle(pe, 'white-space', 'pre');
    else setStyle(pe, 'justify-content', 'flex-start');
    setStyle(pe, 'text-align', 'left');
    if (pe.style.getPropertyValue('text-align-last')) setStyle(pe, 'text-align-last', 'left');
  }
  // marcador: volta à posição medida (a 1ª letra da linha é posicionada depois, já com ele no lugar)
  for (const [pi, want] of bullets) {
    const bu = bulletOf(pi);
    if (!bu || !paragraphs.has(pi)) continue;
    const m = (want.left - bu.getBoundingClientRect().left) * k;
    if (Math.abs(m) >= 0.01) setStyle(bu, 'margin-left', px(m));
  }

  const block = letters.map((l) => l.el.getBoundingClientRect());
  letters.forEach((l, i) => {
    const f = flow[i] as DOMRect;
    const b = block[i] as DOMRect;
    const m = lineStart[i]
      ? f.left - b.left
      : f.left - (flow[i - 1] as DOMRect).left - (b.left - (block[i - 1] as DOMRect).left);
    if (Math.abs(m * k) < 0.01) return;
    // 1ª letra da palavra: a margem vai na PALAVRA (fora da caixa dela e dos trechos: a medida da
    // palavra e os retângulos dos links de trecho não incluem o recuo da linha)
    const el = l.first ? l.word : l.el;
    el.style.marginLeft = px(m * k);
    st.margins.push(el);
  });
  return true;
}

/** Texto visível com conteúdo (para o teste de toque de formas sem preenchimento). */
export function hasVisibleText(paragraphs: readonly Paragraph[]): boolean {
  return paragraphs.some((p) => p.runs.some((r) => /\S/u.test(r.text)));
}
