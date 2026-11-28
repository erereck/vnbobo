/**
 * Pintura (FORMATO §6.1): preenchimentos → servidores de pintura SVG (`<linearGradient>`,
 * `<radialGradient>`, `<pattern>`) na `<defs>` do slide, ou CSS (fundo de texto); contornos →
 * atributos `stroke-*` + marcadores de ponta.
 *
 * Aproximações documentadas (VERIFICACAO §3 aceita):
 * - gradiente `rect`/`shape` = radial elíptico na caixa de referência;
 * - padrão (`pattFill`) = bitmap 8×8 (1 bit = 0,75 pt, o pixel de 96 dpi do PowerPoint);
 * - contorno com gradiente usa o gradiente no `stroke`.
 * - contorno COMPOSTO (`compound`: faixas de tinta e vão, `compoundStroke`) em caminhos
 *   fechados; caminho aberto (sem lados dentro/fora) = linha simples. Proporções de
 *   `thickThin` e posição FORA da imagem medidas no PowerPoint; os outros tipos por analogia.
 */
import type {
  Fill,
  GradientFill,
  ImageFill,
  ImageRef,
  ImageTile,
  Insets,
  Line,
  LineDash,
  LineEnd,
  PatternFill,
  Rect,
  RectAlign,
} from '@vnbobo/format';
import { cssColor, mixColor, num, svg, svgColor } from './css.ts';
import type { AssetResolver } from './index.ts';

/** Registro de `<defs>` de um slide (ids únicos no documento). */
export interface Defs {
  readonly doc: Document;
  readonly el: SVGDefsElement;
  id(prefix: string): string;
  /** URLs de imagem usadas (para `ready()`). */
  readonly imageUrls: Set<string>;
  readonly assets: AssetResolver;
}

let defsSeq = 0;

export function createDefs(doc: Document, el: SVGDefsElement, assets: AssetResolver): Defs {
  const prefix = `nv${(++defsSeq).toString(36)}-`;
  let n = 0;
  return {
    doc,
    el,
    assets,
    imageUrls: new Set(),
    id: (p) => `${prefix}${p}${(++n).toString(36)}`,
  };
}

export interface SvgPaint {
  /** Valor de `fill`/`stroke` (`none`, `#RRGGBB` ou `url(#id)`). */
  paint: string;
  /** `fill-opacity`/`stroke-opacity` (cor sólida com alfa). */
  opacity: number;
}

const NONE: SvgPaint = { paint: 'none', opacity: 1 };

/** Caixa reduzida/aumentada por inserções em FRAÇÕES (positivo = para dentro). */
export function insetRect(r: Rect, ins: Insets | undefined): Rect {
  if (!ins) return r;
  const x = r.x + ins.l * r.w;
  const y = r.y + ins.t * r.h;
  return { x, y, w: r.w * (1 - ins.l - ins.r), h: r.h * (1 - ins.t - ins.b) };
}

function alignFactors(a: RectAlign | undefined): [number, number] {
  switch (a ?? 'tl') {
    case 'tl':
      return [0, 0];
    case 't':
      return [0.5, 0];
    case 'tr':
      return [1, 0];
    case 'l':
      return [0, 0.5];
    case 'ctr':
      return [0.5, 0.5];
    case 'r':
      return [1, 0.5];
    case 'bl':
      return [0, 1];
    case 'b':
      return [0.5, 1];
    case 'br':
      return [1, 1];
  }
}

/** Origem do 1º ladrilho (pt, no referencial da caixa de referência `ref`). */
export function tileOrigin(tile: ImageTile, ref: Rect): { x: number; y: number } {
  const [ax, ay] = alignFactors(tile.align);
  return {
    x: ref.x + ax * ref.w - ax * tile.w + tile.offsetX,
    y: ref.y + ay * ref.h - ay * tile.h + tile.offsetY,
  };
}

function addStops(doc: Document, g: SVGElement, fill: GradientFill): void {
  const stops = [...fill.stops].sort((a, b) => a.pos - b.pos);
  for (const s of stops) {
    const c = svgColor(s.color);
    const attrs: Record<string, string | number> = {
      offset: Math.max(0, Math.min(1, s.pos)),
      'stop-color': c.color,
    };
    if (c.opacity < 1) attrs['stop-opacity'] = c.opacity;
    g.appendChild(svg(doc, 'stop', attrs));
  }
}

function gradientPaint(fill: GradientFill, ref: Rect, defs: Defs, rotate = 0): SvgPaint {
  if (fill.stops.length === 0) return NONE;
  if (fill.stops.length === 1) return solidPaint((fill.stops[0] as { color: string }).color);
  const r = insetRect(ref, fill.tileRect);
  const id = defs.id('g');
  let g: SVGElement;
  if (fill.kind === 'linear') {
    const theta = (((fill.angle ?? 0) + rotate) * Math.PI) / 180;
    const cos = Math.cos(theta);
    const sin = Math.sin(theta);
    if (fill.scaled) {
      // definido no quadrado unitário e esticado para a caixa (as isolinhas acompanham a proporção)
      const l = (Math.abs(cos) + Math.abs(sin)) / 2;
      g = svg(defs.doc, 'linearGradient', {
        id,
        gradientUnits: 'userSpaceOnUse',
        x1: 0.5 - l * cos,
        y1: 0.5 - l * sin,
        x2: 0.5 + l * cos,
        y2: 0.5 + l * sin,
        gradientTransform: `matrix(${num(r.w)} 0 0 ${num(r.h)} ${num(r.x)} ${num(r.y)})`,
      });
    } else {
      const l = (r.w * Math.abs(cos) + r.h * Math.abs(sin)) / 2;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      g = svg(defs.doc, 'linearGradient', {
        id,
        gradientUnits: 'userSpaceOnUse',
        x1: cx - l * cos,
        y1: cy - l * sin,
        x2: cx + l * cos,
        y2: cy + l * sin,
      });
    }
  } else {
    // caminho (circle/rect/shape): começa no retângulo de foco (`focus` = fillToRect) e vai até
    // o canto mais distante da caixa de referência
    const f = insetRect(r, fill.focus);
    const cx = f.x + f.w / 2;
    const cy = f.y + f.h / 2;
    const far = Math.max(
      Math.hypot(cx - r.x, cy - r.y),
      Math.hypot(cx - r.x - r.w, cy - r.y),
      Math.hypot(cx - r.x, cy - r.y - r.h),
      Math.hypot(cx - r.x - r.w, cy - r.y - r.h),
    );
    if (fill.kind === 'radial') {
      g = svg(defs.doc, 'radialGradient', { id, gradientUnits: 'userSpaceOnUse', cx, cy, r: Math.max(far, 0.01) });
    } else {
      // rect/shape: elipse na proporção da caixa (aproximação)
      const rx = Math.max(Math.abs(cx - r.x), Math.abs(r.x + r.w - cx), 0.01);
      const ry = Math.max(Math.abs(cy - r.y), Math.abs(r.y + r.h - cy), 0.01);
      g = svg(defs.doc, 'radialGradient', {
        id,
        gradientUnits: 'userSpaceOnUse',
        cx: 0,
        cy: 0,
        r: 1,
        gradientTransform: `matrix(${num(rx)} 0 0 ${num(ry)} ${num(cx)} ${num(cy)})`,
      });
    }
  }
  addStops(defs.doc, g, fill);
  defs.el.appendChild(g);
  return { paint: `url(#${id})`, opacity: 1 };
}

function solidPaint(color: string): SvgPaint {
  const c = svgColor(color);
  return { paint: c.color, opacity: c.opacity };
}

/**
 * Coloca a imagem (já recortada por `crop`) esticada em `area`, recortando ao `area`
 * (crop positivo) — devolve o elemento SVG a inserir.
 */
export function svgImageInArea(defs: Defs, ref: ImageRef, area: Rect): SVGElement {
  const doc = defs.doc;
  const c = ref.crop ?? { l: 0, t: 0, r: 0, b: 0 };
  const fw = 1 - c.l - c.r;
  const fh = 1 - c.t - c.b;
  const iw = fw > 0 ? area.w / fw : area.w;
  const ih = fh > 0 ? area.h / fh : area.h;
  const url = defs.assets.imageUrl(ref, { w: area.w, h: area.h });
  defs.imageUrls.add(url);
  const holder = svg(doc, 'svg', {
    x: area.x,
    y: area.y,
    width: Math.max(area.w, 0),
    height: Math.max(area.h, 0),
    overflow: 'hidden',
  });
  const img = svg(doc, 'image', {
    x: -c.l * iw,
    y: -c.t * ih,
    width: Math.max(iw, 0),
    height: Math.max(ih, 0),
    preserveAspectRatio: 'none',
    href: url,
  });
  if (ref.alpha !== undefined && ref.alpha < 1) img.setAttribute('opacity', num(ref.alpha));
  holder.appendChild(img);
  return holder;
}

function imagePaint(fill: ImageFill, ref: Rect, defs: Defs): SvgPaint {
  const doc = defs.doc;
  const id = defs.id('i');
  if (fill.mode === 'tile' && fill.tile && fill.tile.w > 0 && fill.tile.h > 0) {
    const t = fill.tile;
    const o = tileOrigin(t, ref);
    const flip = t.flip ?? 'none';
    const fx = flip === 'x' || flip === 'xy';
    const fy = flip === 'y' || flip === 'xy';
    const pw = t.w * (fx ? 2 : 1);
    const ph = t.h * (fy ? 2 : 1);
    const pat = svg(doc, 'pattern', {
      id,
      patternUnits: 'userSpaceOnUse',
      x: o.x,
      y: o.y,
      width: pw,
      height: ph,
    });
    const url = defs.assets.imageUrl(fill.image, { w: t.w, h: t.h });
    defs.imageUrls.add(url);
    for (let i = 0; i < (fx ? 2 : 1); i++) {
      for (let j = 0; j < (fy ? 2 : 1); j++) {
        const img = svg(doc, 'image', {
          x: 0,
          y: 0,
          width: t.w,
          height: t.h,
          preserveAspectRatio: 'none',
          href: url,
        });
        const sx = i === 1 ? -1 : 1;
        const sy = j === 1 ? -1 : 1;
        if (sx < 0 || sy < 0) {
          img.setAttribute(
            'transform',
            `translate(${num(i === 1 ? 2 * t.w : 0)} ${num(j === 1 ? 2 * t.h : 0)}) scale(${sx} ${sy})`,
          );
        }
        if (fill.image.alpha !== undefined && fill.image.alpha < 1) img.setAttribute('opacity', num(fill.image.alpha));
        pat.appendChild(img);
      }
    }
    defs.el.appendChild(pat);
    return { paint: `url(#${id})`, opacity: 1 };
  }
  const pat = svg(doc, 'pattern', {
    id,
    patternUnits: 'userSpaceOnUse',
    x: ref.x,
    y: ref.y,
    width: Math.max(ref.w, 0.01),
    height: Math.max(ref.h, 0.01),
  });
  const area = insetRect({ x: 0, y: 0, w: ref.w, h: ref.h }, fill.stretchInsets);
  pat.appendChild(svgImageInArea(defs, fill.image, area));
  defs.el.appendChild(pat);
  return { paint: `url(#${id})`, opacity: 1 };
}

// ---------------------------------------------------------------------------
// Padrões (`pattFill`): bitmaps 8×8 aproximando as hachuras do Office (GDI+)
// ---------------------------------------------------------------------------

/** Matriz de Bayer 8×8 (pontilhado ordenado) para os padrões percentuais. */
const BAYER8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54,
  22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29,
  53, 21,
];

type Bitmap = (x: number, y: number) => boolean;

const diag =
  (width: number, period: number, up: boolean): Bitmap =>
  (x, y) => {
    const v = (((up ? x + y : x - y) % period) + period) % period;
    return v < width;
  };

const PATTERNS: Record<string, Bitmap> = {
  horz: (_x, y) => y === 0,
  vert: (x) => x === 0,
  ltHorz: (_x, y) => y % 4 === 0,
  ltVert: (x) => x % 4 === 0,
  dkHorz: (_x, y) => y % 4 < 2,
  dkVert: (x) => x % 4 < 2,
  narHorz: (_x, y) => y % 2 === 0,
  narVert: (x) => x % 2 === 0,
  dashHorz: (x, y) => y % 4 === 0 && (x + (y % 8 === 0 ? 0 : 4)) % 8 < 4,
  dashVert: (x, y) => x % 4 === 0 && (y + (x % 8 === 0 ? 0 : 4)) % 8 < 4,
  cross: (x, y) => x === 0 || y === 0,
  dnDiag: diag(1, 4, false),
  upDiag: diag(1, 4, true),
  ltDnDiag: diag(1, 4, false),
  ltUpDiag: diag(1, 4, true),
  dkDnDiag: diag(2, 4, false),
  dkUpDiag: diag(2, 4, true),
  wdDnDiag: diag(3, 8, false),
  wdUpDiag: diag(3, 8, true),
  dashDnDiag: (x, y) => diag(1, 4, false)(x, y) && y % 8 < 4,
  dashUpDiag: (x, y) => diag(1, 4, true)(x, y) && y % 8 < 4,
  diagCross: (x, y) => diag(1, 8, false)(x, y) || diag(1, 8, true)(x, y),
  smCheck: (x, y) => (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0,
  lgCheck: (x, y) => (Math.floor(x / 4) + Math.floor(y / 4)) % 2 === 0,
  smGrid: (x, y) => x % 4 === 0 || y % 4 === 0,
  lgGrid: (x, y) => x === 0 || y === 0,
  dotGrid: (x, y) => (x === 0 && y % 2 === 0) || (y === 0 && x % 2 === 0),
  smConfetti: (x, y) => BAYER8[(y % 8) * 8 + (x % 8)]! < 10,
  lgConfetti: (x, y) => BAYER8[(Math.floor(y / 2) % 8) * 8 + (Math.floor(x / 2) % 8)]! < 14,
  horzBrick: (x, y) => y % 4 === 0 || (x === (y < 4 ? 0 : 4) && y % 4 !== 0),
  diagBrick: (x, y) => diag(1, 8, true)(x, y) || (y === 7 - (x % 8) && x < 4),
  solidDmnd: (x, y) => Math.abs(x - 3.5) + Math.abs(y - 3.5) <= 3,
  openDmnd: (x, y) => Math.abs(Math.abs(x - 3.5) + Math.abs(y - 3.5) - 3) < 0.6,
  dotDmnd: (x, y) => (x === 0 && y === 0) || (x === 4 && y === 4),
  plaid: (x, y) => y < 2 || x < 2 || (x + y) % 2 === 0,
  sphere: (x, y) => Math.hypot(x - 3.5, y - 3.5) < 3,
  weave: (x, y) => diag(1, 8, true)(x, y) || diag(1, 8, false)((x + 4) % 8, y),
  divot: (x, y) => (y === 1 && x === 2) || (y === 2 && x === 3) || (y === 5 && x === 6) || (y === 6 && x === 5),
  shingle: (x, y) => y === 0 || (x === y && x < 4),
  wave: (x, y) => y === Math.round(3.5 + 2 * Math.sin((x / 8) * 2 * Math.PI)),
  trellis: (x, y) => y % 2 === 0 || x % 4 === 1,
  zigZag: (x, y) => y === (x < 4 ? x : 7 - x),
};

function percentPattern(pct: number): Bitmap {
  const limit = Math.round((pct / 100) * 64);
  return (x, y) => BAYER8[(y % 8) * 8 + (x % 8)]! < limit;
}

function patternBitmap(preset: string): Bitmap {
  const m = /^pct(\d+)$/.exec(preset);
  if (m) return percentPattern(Number(m[1]));
  return PATTERNS[preset] ?? percentPattern(50);
}

/** Tamanho de um bit do padrão em pt (1 px a 96 dpi). */
const PATTERN_BIT_PT = 0.75;

function patternPaint(fill: PatternFill, defs: Defs): SvgPaint {
  const doc = defs.doc;
  const id = defs.id('p');
  const size = 8 * PATTERN_BIT_PT;
  const pat = svg(doc, 'pattern', { id, patternUnits: 'userSpaceOnUse', x: 0, y: 0, width: size, height: size });
  const bg = svgColor(fill.bg);
  const fg = svgColor(fill.fg);
  const bgRect = svg(doc, 'rect', { x: 0, y: 0, width: size, height: size, fill: bg.color });
  if (bg.opacity < 1) bgRect.setAttribute('fill-opacity', num(bg.opacity));
  pat.appendChild(bgRect);
  const bits = patternBitmap(fill.preset);
  let d = '';
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (bits(x, y)) {
        const px0 = x * PATTERN_BIT_PT;
        const py0 = y * PATTERN_BIT_PT;
        d += `M${num(px0)} ${num(py0)}h${num(PATTERN_BIT_PT)}v${num(PATTERN_BIT_PT)}h${num(-PATTERN_BIT_PT)}Z`;
      }
    }
  }
  if (d) {
    const fgPath = svg(doc, 'path', { d, fill: fg.color });
    if (fg.opacity < 1) fgPath.setAttribute('fill-opacity', num(fg.opacity));
    pat.appendChild(fgPath);
  }
  defs.el.appendChild(pat);
  return { paint: `url(#${id})`, opacity: 1 };
}

/** Cor média de um padrão (para usos que não aceitam `<pattern>`, ex. texto). */
export function patternAverageColor(fill: PatternFill): string {
  const bits = patternBitmap(fill.preset);
  let on = 0;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (bits(x, y)) on++;
  return mixColor(fill.bg, fill.fg, on / 64);
}

/**
 * Preenchimento → pintura SVG. `ref` = caixa de referência no espaço do usuário do SVG
 * (a caixa do objeto, o slide no fundo). `rotate` = graus a descontar no ângulo de gradiente
 * linear (`rotateWithShape: false`).
 */
export function svgPaint(fill: Fill | undefined, ref: Rect, defs: Defs, rotate = 0): SvgPaint {
  if (!fill) return NONE;
  switch (fill.type) {
    case 'none':
      return NONE;
    case 'solid':
      return solidPaint(fill.color);
    case 'gradient':
      return gradientPaint(fill, ref, defs, fill.rotateWithShape === false ? -rotate : 0);
    case 'image':
      return imagePaint(fill, ref, defs);
    case 'pattern':
      return patternPaint(fill, defs);
  }
}

/** Aplica uma pintura como `fill` de um elemento SVG. */
export function applyFill(el: SVGElement, p: SvgPaint): void {
  el.setAttribute('fill', p.paint);
  if (p.paint !== 'none' && p.opacity < 1) el.setAttribute('fill-opacity', num(p.opacity));
}

// ---------------------------------------------------------------------------
// CSS (fundo de texto com gradiente/ladrilho; fundo de slide sólido)
// ---------------------------------------------------------------------------

/** Gradiente → CSS (`linear-gradient`/`radial-gradient`) para a caixa `w × h`. */
export function cssGradient(fill: GradientFill): string {
  const stops = [...fill.stops]
    .sort((a, b) => a.pos - b.pos)
    .map((s) => `${cssColor(s.color)} ${num(Math.max(0, Math.min(1, s.pos)) * 100)}%`)
    .join(', ');
  if (fill.stops.length < 2)
    return fill.stops[0]
      ? `linear-gradient(${cssColor(fill.stops[0].color)}, ${cssColor(fill.stops[0].color)})`
      : 'none';
  if (fill.kind === 'linear') return `linear-gradient(${num((fill.angle ?? 0) + 90)}deg, ${stops})`;
  const f = fill.focus ?? { l: 0.5, t: 0.5, r: 0.5, b: 0.5 };
  const cx = (f.l + (1 - f.r)) / 2;
  const cy = (f.t + (1 - f.b)) / 2;
  const shape = fill.kind === 'radial' ? 'circle' : 'ellipse';
  return `radial-gradient(${shape} farthest-corner at ${num(cx * 100)}% ${num(cy * 100)}%, ${stops})`;
}

// ---------------------------------------------------------------------------
// Contornos
// ---------------------------------------------------------------------------

/** Padrões de tracejado do OOXML (múltiplos da largura). */
const DASHES: Record<string, number[]> = {
  solid: [],
  dot: [1, 3],
  dash: [4, 3],
  lgDash: [8, 3],
  dashDot: [4, 3, 1, 3],
  lgDashDot: [8, 3, 1, 3],
  lgDashDotDot: [8, 3, 1, 3, 1, 3],
  sysDash: [3, 1],
  sysDot: [1, 1],
  sysDashDot: [3, 1, 1, 1],
  sysDashDotDot: [3, 1, 1, 1, 1, 1],
};

export function dashArray(dash: LineDash | undefined, width: number): string | null {
  if (!dash) return null;
  const units = typeof dash === 'string' ? (DASHES[dash] ?? []) : dash.custom.flatMap((d) => [d.dash, d.space]);
  if (units.length === 0) return null;
  const w = Math.max(width, 1);
  return units.map((u) => num(u * w)).join(' ');
}

const END_SIZE: Record<'sm' | 'med' | 'lg', number> = { sm: 2, med: 3, lg: 5 };

/** Marcador SVG de ponta de linha (`head` no início, `tail` no fim). */
function marker(
  defs: Defs,
  end: LineEnd,
  width: number,
  color: string,
  opacity: number,
  atStart: boolean,
): string | null {
  if (end.type === 'none') return null;
  const doc = defs.doc;
  const id = defs.id('m');
  const lw = END_SIZE[end.w ?? 'med'];
  const ll = END_SIZE[end.len ?? 'med'];
  const m = svg(doc, 'marker', {
    id,
    viewBox: `0 0 ${ll} ${lw}`,
    refX: end.type === 'oval' || end.type === 'diamond' ? ll / 2 : ll,
    refY: lw / 2,
    markerWidth: ll,
    markerHeight: lw,
    markerUnits: 'strokeWidth',
    orient: atStart ? 'auto-start-reverse' : 'auto',
    overflow: 'visible',
  });
  let shape: SVGElement;
  switch (end.type) {
    case 'oval':
      shape = svg(doc, 'ellipse', { cx: ll / 2, cy: lw / 2, rx: ll / 2, ry: lw / 2 });
      break;
    case 'diamond':
      shape = svg(doc, 'path', { d: `M0 ${lw / 2} L${ll / 2} 0 L${ll} ${lw / 2} L${ll / 2} ${lw} Z` });
      break;
    case 'stealth':
      shape = svg(doc, 'path', { d: `M0 0 L${ll} ${lw / 2} L0 ${lw} L${ll * 0.3} ${lw / 2} Z` });
      break;
    case 'arrow':
      shape = svg(doc, 'path', {
        d: `M0 0 L${ll} ${lw / 2} L0 ${lw}`,
        fill: 'none',
        stroke: color,
        'stroke-width': 1 / Math.max(width, 1),
      });
      break;
    default:
      shape = svg(doc, 'path', { d: `M0 0 L${ll} ${lw / 2} L0 ${lw} Z` });
  }
  if (end.type !== 'arrow') {
    shape.setAttribute('fill', color);
    if (opacity < 1) shape.setAttribute('fill-opacity', num(opacity));
  }
  m.appendChild(shape);
  defs.el.appendChild(m);
  return `url(#${id})`;
}

/**
 * Aplica o contorno a um caminho. `width: 0` = 1 px de TELA (`vector-effect:
 * non-scaling-stroke`). `align: in` = traço com o dobro da largura recortado pela forma
 * (o chamador passa `clipId`).
 */
export function applyStroke(el: SVGElement, line: Line, ref: Rect, defs: Defs, opts: { clipId?: string } = {}): void {
  const p = line.fill.type === 'solid' ? solidPaint(line.fill.color) : gradientPaint(line.fill, ref, defs);
  el.setAttribute('stroke', p.paint);
  if (p.opacity < 1) el.setAttribute('stroke-opacity', num(p.opacity));
  const inner = line.align === 'in' && opts.clipId !== undefined;
  if (line.width <= 0) {
    el.setAttribute('stroke-width', '1');
    el.setAttribute('vector-effect', 'non-scaling-stroke');
  } else {
    el.setAttribute('stroke-width', num(inner ? line.width * 2 : line.width));
  }
  if (inner) el.setAttribute('clip-path', `url(#${opts.clipId})`);
  const dash = dashArray(line.dash, line.width);
  if (dash) el.setAttribute('stroke-dasharray', dash);
  el.setAttribute('stroke-linecap', line.cap === 'round' ? 'round' : line.cap === 'square' ? 'square' : 'butt');
  el.setAttribute('stroke-linejoin', line.join ?? 'round');
  if ((line.join ?? 'round') === 'miter') el.setAttribute('stroke-miterlimit', '8');
  const color =
    line.fill.type === 'solid' ? svgColor(line.fill.color) : svgColor(line.fill.stops[0]?.color ?? '#000000');
  if (line.head) {
    const m = marker(defs, line.head, line.width, color.color, color.opacity, true);
    if (m) el.setAttribute('marker-start', m);
  }
  if (line.tail) {
    const m = marker(defs, line.tail, line.width, color.color, color.opacity, false);
    if (m) el.setAttribute('marker-end', m);
  }
}

// ---------------------------------------------------------------------------
// Contorno composto (`Line.compound`)
// ---------------------------------------------------------------------------

/**
 * Faixas de um contorno composto, como frações da largura, de FORA para DENTRO; índices pares
 * = tinta, ímpares = vão. `thickThin` CALIBRADO no ep1 s703 (as 41 molduras "dupla, preta" de
 * 18 pt, únicos contornos compostos dos jogos): grossa 0,60 / vão 0,20 / fina 0,19 numa borda e
 * 0,60 / 0,19 / 0,21 na outra → 3/5, 1/5, 1/5, a grossa POR FORA. `thinThick` = o espelho;
 * `dbl` e `tri` por analogia [A VERIFICAR na fidelidade T12, sem caso real].
 */
export const COMPOUND_BANDS: Readonly<Record<'dbl' | 'thickThin' | 'thinThick' | 'tri', readonly number[]>> = {
  dbl: [1 / 3, 1 / 3, 1 / 3],
  thickThin: [3 / 5, 1 / 5, 1 / 5],
  thinThick: [1 / 5, 1 / 5, 3 / 5],
  tri: [1 / 6, 1 / 6, 2 / 6, 1 / 6, 1 / 6],
};

/**
 * Onde fica a largura do contorno em relação ao caminho: `ctr` = centrada (padrão das formas),
 * `in` = para dentro (`Line.align: 'in'`), `out` = para fora (contorno composto de IMAGEM: no
 * PowerPoint a moldura do ep1 s703 fica INTEIRA fora da foto — medido nas bordas de baixo e da
 * esquerda, 11,9–12,2 px de 12 a 640×360).
 */
export type StrokePlacement = 'ctr' | 'in' | 'out';

/**
 * Faixas de TINTA `[a, b]` de um contorno composto em distância com sinal ao caminho (pt; + =
 * para fora da área preenchida). `null` = linha simples (sem `compound`, `sng` ou largura 0).
 */
export function compoundInk(line: Line, place: StrokePlacement): [number, number][] | null {
  const c = line.compound;
  if (!c || c === 'sng' || !(line.width > 0)) return null;
  const bands = COMPOUND_BANDS[c];
  const w = line.width;
  const top = place === 'out' ? w : place === 'in' ? 0 : w / 2;
  const ink: [number, number][] = [];
  let s = top;
  let sum = 0;
  bands.forEach((f, i) => {
    sum += f;
    // a última borda é exata (sem resíduo de ponto flutuante: 0 na imagem, a borda da forma)
    const a = i === bands.length - 1 ? top - w : top - sum * w;
    if (i % 2 === 0) ink.push([a, s]);
    s = a;
  });
  return ink;
}

/**
 * Todos os subcaminhos de `d` terminam fechados (`Z`)? O preset `line` tem `fill="norm"` num
 * caminho ABERTO (sem lados dentro/fora para o contorno composto).
 */
export function isClosedPath(d: string): boolean {
  const subs = d.split(/(?=[Mm])/).filter((p) => p.trim().length > 0);
  return subs.length > 0 && subs.every((p) => /[Zz]\s*$/.test(p));
}

/** Traço auxiliar da máscara do contorno composto (largura total `width`, centrado no caminho). */
function maskStroke(doc: Document, d: string, width: number, color: string, line: Line): SVGElement {
  const join = line.join ?? 'round';
  const attrs: Record<string, string | number> = {
    d,
    fill: 'none',
    stroke: color,
    'stroke-width': width,
    'stroke-linejoin': join,
  };
  if (join === 'miter') attrs['stroke-miterlimit'] = 8;
  return svg(doc, 'path', attrs);
}

/**
 * Contorno COMPOSTO de um caminho FECHADO `d` (preenchimento par-ímpar): um traço só, com a
 * largura que cobre todas as faixas, recortado por uma máscara que mantém só a tinta. A máscara
 * é pintada por LADO (fora = retângulo grande menos a área, dentro = a área, via `clipPath`):
 * em cada lado, da faixa mais externa para a mais interna, traço branco com o dobro da distância
 * externa e traço preto com o dobro da interna (o vão). `ref` = caixa do objeto (pt). Devolve
 * `null` quando o contorno é simples (o chamador usa `applyStroke`).
 */
export function compoundStroke(
  d: string,
  line: Line,
  ref: Rect,
  defs: Defs,
  place: StrokePlacement,
): SVGElement | null {
  const ink = compoundInk(line, place);
  if (!ink || !isClosedPath(d)) return null;
  const doc = defs.doc;
  const reach = Math.max(...ink.map(([a, b]) => Math.max(Math.abs(a), Math.abs(b))));
  const pad = 4 * reach + 4;
  const region = { x: ref.x - pad, y: ref.y - pad, w: ref.w + 2 * pad, h: ref.h + 2 * pad };
  const maskId = defs.id('cm');
  const mask = svg(doc, 'mask', {
    id: maskId,
    maskUnits: 'userSpaceOnUse',
    x: region.x,
    y: region.y,
    width: region.w,
    height: region.h,
  });
  const side = (spans: [number, number][], clipD: string): void => {
    if (spans.length === 0) return;
    const clipId = defs.id('cs');
    const cp = svg(doc, 'clipPath', { id: clipId });
    cp.appendChild(svg(doc, 'path', { d: clipD, 'clip-rule': 'evenodd' }));
    defs.el.appendChild(cp);
    const g = svg(doc, 'g', { 'clip-path': `url(#${clipId})` });
    for (const [a, b] of [...spans].sort((p, q) => q[1] - p[1])) {
      g.appendChild(maskStroke(doc, d, 2 * b, '#FFFFFF', line));
      if (a > 0) g.appendChild(maskStroke(doc, d, 2 * a, '#000000', line));
    }
    mask.appendChild(g);
  };
  const outside = ink.filter(([, b]) => b > 0).map(([a, b]): [number, number] => [Math.max(a, 0), b]);
  const inside = ink.filter(([a]) => a < 0).map(([a, b]): [number, number] => [Math.max(-b, 0), -a]);
  side(outside, `M${num(region.x)} ${num(region.y)}h${num(region.w)}v${num(region.h)}h${num(-region.w)}Z${d}`);
  side(inside, d);
  defs.el.appendChild(mask);
  const pe = svg(doc, 'path', { d, fill: 'none', mask: `url(#${maskId})` });
  // pintura, tracejado (múltiplos da largura NOMINAL) e junção do contorno; sem pontas (caminho fechado)
  const { head: _head, tail: _tail, ...plain } = line;
  applyStroke(pe, { ...plain, align: 'ctr' }, ref, defs);
  pe.setAttribute('stroke-width', num(2 * reach));
  return pe;
}

/** Cor representativa de um contorno (texto com contorno em gradiente). */
export function lineColor(line: Line): string {
  return line.fill.type === 'solid' ? cssColor(line.fill.color) : cssColor(line.fill.stops[0]?.color ?? '#000000');
}
