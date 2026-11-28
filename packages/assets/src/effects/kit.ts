/**
 * Kit dos Efeitos Artísticos (arquiteto, 27/10/2026 — docs/EFEITOS_ARTISTICOS.md §4). Ajudantes PUROS (sem Node/DOM;
 * prontos para Web Worker) compartilhados pelas cinco famílias de kernels. Tudo determinístico: ruído só pelo PRNG
 * com semente (`createRng`, `hash2`, `valueNoise`), nunca `Math.random`.
 *
 * Convenções:
 * - Imagem = RGBA 8 bits com alfa RETO (não pré-multiplicado), linha a linha, `w × h × 4` bytes.
 * - "Plano" = `Float32Array` de `w × h` valores (luminância, alfa, máscara…).
 * - Tamanhos chegam em FRAÇÃO do menor lado (`sidePx`) — o mesmo resultado em qualquer resolução.
 * - Desfoques e amostragem PONDERADOS PELO ALFA (pré-multiplica, processa, divide): pixel transparente não "vaza"
 *   preto para dentro da figura (sem halo escuro).
 */

// ---------------------------------------------------------------------------
// Básicos
// ---------------------------------------------------------------------------

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const clamp255 = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp01((x - e0) / (e1 - e0 || 1e-9));
  return t * t * (3 - 2 * t);
};

/** Fração do menor lado → pixels (mínimo `min`, padrão 0). */
export function sidePx(fraction: number, w: number, h: number, min = 0): number {
  return Math.max(min, fraction * Math.min(w, h));
}

/** Nova imagem RGBA vazia (transparente). */
export function newImage(w: number, h: number): Uint8Array {
  return new Uint8Array(w * h * 4);
}

/** `#RRGGBB[AA]` → [r, g, b, a] (0..255). Cor inválida = preto opaco (o validador do formato já recusou antes). */
export function parseColor(color: string): [number, number, number, number] {
  const m = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(color);
  if (!m) return [0, 0, 0, 255];
  const hex = m[1] as string;
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
    m[2] ? parseInt(m[2], 16) : 255,
  ];
}

// ---------------------------------------------------------------------------
// Luminância e planos
// ---------------------------------------------------------------------------

/** Luminância Rec. 601 em 0..255 (float; a mesma base do `grayscale` das colorOps). */
export function luma(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Plano de luminância 0..1. */
export function lumaPlane(src: Uint8Array, w: number, h: number): Float32Array {
  const n = w * h;
  const out = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4)
    out[i] = (0.299 * (src[p] as number) + 0.587 * (src[p + 1] as number) + 0.114 * (src[p + 2] as number)) / 255;
  return out;
}

/** Plano do alfa 0..1. */
export function alphaPlane(src: Uint8Array, w: number, h: number): Float32Array {
  const n = w * h;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = (src[i * 4 + 3] as number) / 255;
  return out;
}

/** Copia o alfa de `from` para `to` (mesmo tamanho). */
export function copyAlpha(from: Uint8Array, to: Uint8Array): Uint8Array {
  for (let i = 3; i < to.length; i += 4) to[i] = from[i] as number;
  return to;
}

/** Verdadeiro se há algum pixel não totalmente opaco. */
export function hasTransparency(src: Uint8Array): boolean {
  for (let i = 3; i < src.length; i += 4) if ((src[i] as number) < 255) return true;
  return false;
}

// ---------------------------------------------------------------------------
// PRNG e ruído com semente
// ---------------------------------------------------------------------------

export interface Rng {
  /** Uniforme em [0, 1). */
  next(): number;
  /** Inteiro uniforme em [0, n). */
  int(n: number): number;
  /** Uniforme em [a, b). */
  range(a: number, b: number): number;
  /** Normal padrão (Box–Muller). */
  gauss(): number;
}

/** PRNG mulberry32 com semente (inteiro). Mesma semente = mesma sequência em qualquer máquina. */
export function createRng(seed: number): Rng {
  let s = seed >>> 0 || 0x9e3779b9;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare: number | null = null;
  return {
    next,
    int: (n) => Math.floor(next() * n),
    range: (a, b) => a + (b - a) * next(),
    gauss: () => {
      if (spare !== null) {
        const v = spare;
        spare = null;
        return v;
      }
      let u = 0;
      while (u === 0) u = next();
      const v = next();
      const r = Math.sqrt(-2 * Math.log(u));
      spare = r * Math.sin(2 * Math.PI * v);
      return r * Math.cos(2 * Math.PI * v);
    },
  };
}

/** Hash inteiro de (x, y, semente) → [0, 1). Acesso aleatório (ruído por pixel sem guardar estado). */
export function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(seed | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Ruído de valor 2D suave em [0, 1) (interpolação suave entre os nós inteiros). */
export function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

/** Ruído fractal (soma de oitavas de `valueNoise`), normalizado para [0, 1). */
export function fbm(x: number, y: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f, y * f, seed + o * 1013);
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

// ---------------------------------------------------------------------------
// Desfoques (caixa ×3 ≈ gaussiano), ponderados pelo alfa
// ---------------------------------------------------------------------------

/** Raios das 3 caixas que aproximam um gaussiano de desvio `sigma` (Kovesi). */
export function boxesForGauss(sigma: number, n = 3): number[] {
  const wIdeal = Math.sqrt((12 * sigma * sigma) / n + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal = (12 * sigma * sigma - n * wl * wl - 4 * n * wl - 3 * n) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(((i < m ? wl : wu) - 1) / 2);
  return out;
}

function boxH(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const k = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const first = src[row] as number;
    const last = src[row + w - 1] as number;
    let acc = (r + 1) * first;
    for (let j = 0; j < r; j++) acc += src[row + Math.min(j, w - 1)] as number;
    for (let x = 0; x < w; x++) {
      acc +=
        (x + r < w ? (src[row + x + r] as number) : last) - (x - r - 1 >= 0 ? (src[row + x - r - 1] as number) : first);
      dst[row + x] = acc * k;
    }
  }
}

function boxV(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const k = 1 / (r + r + 1);
  for (let x = 0; x < w; x++) {
    const first = src[x] as number;
    const last = src[x + (h - 1) * w] as number;
    let acc = (r + 1) * first;
    for (let j = 0; j < r; j++) acc += src[x + Math.min(j, h - 1) * w] as number;
    for (let y = 0; y < h; y++) {
      acc +=
        (y + r < h ? (src[x + (y + r) * w] as number) : last) -
        (y - r - 1 >= 0 ? (src[x + (y - r - 1) * w] as number) : first);
      dst[x + y * w] = acc * k;
    }
  }
}

/** Desfoque gaussiano (aprox. 3 caixas, O(n) por qualquer raio) de um plano; devolve um plano NOVO. */
export function blurPlane(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const out = new Float32Array(plane);
  if (sigma < 0.3 || w < 2 || h < 2) return out;
  const tmp = new Float32Array(plane.length);
  for (const r of boxesForGauss(sigma)) {
    const rr = Math.max(0, Math.round(r));
    if (rr === 0) continue;
    boxH(out, tmp, w, h, rr);
    boxV(tmp, out, w, h, rr);
  }
  return out;
}

/**
 * Desfoque gaussiano de uma imagem RGBA, PONDERADO PELO ALFA (sem halo escuro): pré-multiplica, desfoca os 4 planos
 * e divide. O alfa também é desfocado (a borda da figura amacia). Devolve imagem NOVA.
 */
export function blurRgba(src: Uint8Array, w: number, h: number, sigma: number): Uint8Array {
  if (sigma < 0.3) return src.slice();
  const n = w * h;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const a = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = (src[p + 3] as number) / 255;
    a[i] = al;
    r[i] = (src[p] as number) * al;
    g[i] = (src[p + 1] as number) * al;
    b[i] = (src[p + 2] as number) * al;
  }
  const br = blurPlane(r, w, h, sigma);
  const bg = blurPlane(g, w, h, sigma);
  const bb = blurPlane(b, w, h, sigma);
  const ba = blurPlane(a, w, h, sigma);
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = ba[i] as number;
    if (al > 1e-6) {
      out[p] = clamp255((br[i] as number) / al);
      out[p + 1] = clamp255((bg[i] as number) / al);
      out[p + 2] = clamp255((bb[i] as number) / al);
    }
    out[p + 3] = clamp255(al * 255);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Bordas
// ---------------------------------------------------------------------------

export interface Gradient {
  gx: Float32Array;
  gy: Float32Array;
  /** Magnitude (√(gx² + gy²)); num plano 0..1 o máximo teórico é ≈ 5,66. */
  mag: Float32Array;
}

/** Sobel 3×3 sobre um plano (bordas replicadas). */
export function sobel(plane: Float32Array, w: number, h: number): Gradient {
  const n = w * h;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const mag = new Float32Array(n);
  const at = (x: number, y: number): number =>
    plane[(y < 0 ? 0 : y >= h ? h - 1 : y) * w + (x < 0 ? 0 : x >= w ? w - 1 : x)] as number;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const tl = at(x - 1, y - 1);
      const t = at(x, y - 1);
      const tr = at(x + 1, y - 1);
      const l = at(x - 1, y);
      const r = at(x + 1, y);
      const bl = at(x - 1, y + 1);
      const b = at(x, y + 1);
      const br = at(x + 1, y + 1);
      const sx = tr + 2 * r + br - tl - 2 * l - bl;
      const sy = bl + 2 * b + br - tl - 2 * t - tr;
      const i = y * w + x;
      gx[i] = sx;
      gy[i] = sy;
      mag[i] = Math.sqrt(sx * sx + sy * sy);
    }
  return { gx, gy, mag };
}

// ---------------------------------------------------------------------------
// Cor: posterização e misturas (canais em 0..1)
// ---------------------------------------------------------------------------

/** Quantiza `v` (0..1) em `levels` níveis (≥ 2). */
export function posterize(v: number, levels: number): number {
  const l = Math.max(2, Math.round(levels)) - 1;
  return Math.round(clamp01(v) * l) / l;
}

export const blendMultiply = (a: number, b: number): number => a * b;
export const blendScreen = (a: number, b: number): number => 1 - (1 - a) * (1 - b);
export const blendOverlay = (a: number, b: number): number => (a < 0.5 ? 2 * a * b : 1 - 2 * (1 - a) * (1 - b));
/** Luz suave (fórmula do W3C, `soft-light` do CSS). */
export function blendSoftLight(a: number, b: number): number {
  if (b <= 0.5) return a - (1 - 2 * b) * a * (1 - a);
  const d = a <= 0.25 ? ((16 * a - 12) * a + 4) * a : Math.sqrt(a);
  return a + (2 * b - 1) * (d - a);
}

/** RGB 0..1 → HSL 0..1. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hh: number;
  if (max === r) hh = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) hh = (b - r) / d + 2;
  else hh = (r - g) / d + 4;
  return [hh / 6, s, l];
}

/** HSL 0..1 → RGB 0..1. */
export function hslToRgb(hh: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    let u = t;
    if (u < 0) u += 1;
    if (u > 1) u -= 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [f(hh + 1 / 3), f(hh), f(hh - 1 / 3)];
}

/**
 * Mistura `effect` sobre `base` por `amount` (0..1), canal a canal INCLUSIVE o alfa. `amount` 0 = cópia EXATA da
 * base; 1 = cópia exata do efeito. RGB misturado ponderado pelo alfa (sem escurecer a borda). Devolve imagem NOVA.
 */
export function mixImages(base: Uint8Array, effect: Uint8Array, amount: number): Uint8Array {
  const t = clamp01(amount);
  if (t <= 0) return base.slice();
  if (t >= 1) return effect.slice();
  const out = new Uint8Array(base.length);
  for (let p = 0; p < base.length; p += 4) {
    const a0 = base[p + 3] as number;
    const a1 = effect[p + 3] as number;
    const wa0 = a0 * (1 - t);
    const wa1 = a1 * t;
    const a = wa0 + wa1;
    if (a > 0) {
      out[p] = clamp255(((base[p] as number) * wa0 + (effect[p] as number) * wa1) / a);
      out[p + 1] = clamp255(((base[p + 1] as number) * wa0 + (effect[p + 1] as number) * wa1) / a);
      out[p + 2] = clamp255(((base[p + 2] as number) * wa0 + (effect[p + 2] as number) * wa1) / a);
    }
    out[p + 3] = clamp255(a);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Amostragem e redimensionamento (pré-multiplicados)
// ---------------------------------------------------------------------------

/**
 * Amostra bilinear PRÉ-MULTIPLICADA em (x, y) (centros dos pixels em +0,5; bordas replicadas) e escreve o RGBA
 * (alfa reto) em `out[o..o+3]`. Para distorções (vidro, ondas, redemoinho): a figura se move com o seu alfa.
 */
export function sampleBilinear(
  src: Uint8Array,
  w: number,
  h: number,
  x: number,
  y: number,
  out: Uint8Array,
  o: number,
): void {
  const fx = clamp(x - 0.5, 0, w - 1);
  const fy = clamp(y - 0.5, 0, h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const p00 = (y0 * w + x0) * 4;
  const p10 = (y0 * w + x1) * 4;
  const p01 = (y1 * w + x0) * 4;
  const p11 = (y1 * w + x1) * 4;
  const w00 = ((1 - tx) * (1 - ty) * (src[p00 + 3] as number)) / 255;
  const w10 = (tx * (1 - ty) * (src[p10 + 3] as number)) / 255;
  const w01 = ((1 - tx) * ty * (src[p01 + 3] as number)) / 255;
  const w11 = (tx * ty * (src[p11 + 3] as number)) / 255;
  const a = w00 + w10 + w01 + w11;
  if (a > 1e-6) {
    for (let c = 0; c < 3; c++)
      out[o + c] = clamp255(
        ((src[p00 + c] as number) * w00 +
          (src[p10 + c] as number) * w10 +
          (src[p01 + c] as number) * w01 +
          (src[p11 + c] as number) * w11) /
          a,
      );
  } else {
    out[o] = 0;
    out[o + 1] = 0;
    out[o + 2] = 0;
  }
  out[o + 3] = clamp255(a * 255);
}

/**
 * Redimensiona RGBA para `nw × nh`, pré-multiplicado: REDUÇÃO por média de área (sem serrilhado) e AMPLIAÇÃO
 * bilinear. Usado pelo despacho para rodar efeitos caros num "tamanho de trabalho" e voltar.
 */
export function resizeRgba(src: Uint8Array, w: number, h: number, nw: number, nh: number): Uint8Array {
  if (nw === w && nh === h) return src.slice();
  const out = new Uint8Array(nw * nh * 4);
  if (nw <= w && nh <= h) {
    const sx = w / nw;
    const sy = h / nh;
    for (let y = 0; y < nh; y++) {
      const y0 = Math.floor(y * sy);
      const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
      for (let x = 0; x < nw; x++) {
        const x0 = Math.floor(x * sx);
        const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        let cnt = 0;
        for (let yy = y0; yy < y1; yy++)
          for (let xx = x0; xx < x1; xx++) {
            const p = (yy * w + xx) * 4;
            const al = src[p + 3] as number;
            r += (src[p] as number) * al;
            g += (src[p + 1] as number) * al;
            b += (src[p + 2] as number) * al;
            a += al;
            cnt++;
          }
        const o = (y * nw + x) * 4;
        if (a > 0) {
          out[o] = clamp255(r / a);
          out[o + 1] = clamp255(g / a);
          out[o + 2] = clamp255(b / a);
        }
        out[o + 3] = clamp255(a / cnt);
      }
    }
    return out;
  }
  const kx = w / nw;
  const ky = h / nh;
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) sampleBilinear(src, w, h, (x + 0.5) * kx, (y + 0.5) * ky, out, (y * nw + x) * 4);
  return out;
}

// ---------------------------------------------------------------------------
// Voronoi (grade com sementes deslocadas: vizinhança 3×3, O(9n))
// ---------------------------------------------------------------------------

export interface Voronoi {
  /** Índice da célula de cada pixel. */
  cell: Int32Array;
  /** Distância (px) do pixel à semente mais próxima. */
  d1: Float32Array;
  /** Distância (px) até a FRONTEIRA com a 2ª célula mais próxima (≈ (d2 − d1) / 2): 0 na borda (chumbo do vitral). */
  edge: Float32Array;
  /** Posições das sementes (x, y intercalados) e quantas células. */
  sites: Float32Array;
  count: number;
  cols: number;
  rows: number;
}

/**
 * Diagrama de Voronoi com uma semente por célula de uma grade de passo `cellPx` (deslocada por `jitter` 0..1 com o
 * PRNG da semente). Rápido e determinístico; bom para vitral, bolhas de mosaico, células de pintura.
 */
export function voronoi(w: number, h: number, cellPx: number, seed: number, jitter = 0.9): Voronoi {
  const step = Math.max(2, cellPx);
  const cols = Math.ceil(w / step) + 1;
  const rows = Math.ceil(h / step) + 1;
  const count = cols * rows;
  const sites = new Float32Array(count * 2);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      sites[k * 2] = (c + 0.5 + (hash2(c, r, seed) - 0.5) * jitter) * step;
      sites[k * 2 + 1] = (r + 0.5 + (hash2(c, r, seed + 7919) - 0.5) * jitter) * step;
    }
  const n = w * h;
  const cell = new Int32Array(n);
  const d1 = new Float32Array(n);
  const edge = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const gr = Math.floor((y + 0.5) / step);
    for (let x = 0; x < w; x++) {
      const gc = Math.floor((x + 0.5) / step);
      let best = Infinity;
      let second = Infinity;
      let bi = 0;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = gr + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = gc + dc;
          if (cc < 0 || cc >= cols) continue;
          const k = rr * cols + cc;
          const dx = (sites[k * 2] as number) - (x + 0.5);
          const dy = (sites[k * 2 + 1] as number) - (y + 0.5);
          const d = dx * dx + dy * dy;
          if (d < best) {
            second = best;
            best = d;
            bi = k;
          } else if (d < second) second = d;
        }
      }
      const i = y * w + x;
      cell[i] = bi;
      d1[i] = Math.sqrt(best);
      edge[i] = Math.max(0, (Math.sqrt(second) - Math.sqrt(best)) / 2);
    }
  }
  return { cell, d1, edge, sites, count, cols, rows };
}

/** Cor média (ponderada pelo alfa) de cada célula: `[r, g, b, a]` por célula, 0..255. */
export function cellAverages(src: Uint8Array, cell: Int32Array, count: number): Float32Array {
  const acc = new Float64Array(count * 5);
  for (let i = 0, p = 0; i < cell.length; i++, p += 4) {
    const k = (cell[i] as number) * 5;
    const al = src[p + 3] as number;
    acc[k] = (acc[k] as number) + (src[p] as number) * al;
    acc[k + 1] = (acc[k + 1] as number) + (src[p + 1] as number) * al;
    acc[k + 2] = (acc[k + 2] as number) + (src[p + 2] as number) * al;
    acc[k + 3] = (acc[k + 3] as number) + al;
    acc[k + 4] = (acc[k + 4] as number) + 1;
  }
  const out = new Float32Array(count * 4);
  for (let k = 0; k < count; k++) {
    const a = acc[k * 5 + 3] as number;
    const c = acc[k * 5 + 4] as number;
    if (a > 0) {
      out[k * 4] = (acc[k * 5] as number) / a;
      out[k * 4 + 1] = (acc[k * 5 + 1] as number) / a;
      out[k * 4 + 2] = (acc[k * 5 + 2] as number) / a;
    }
    out[k * 4 + 3] = c > 0 ? a / c : 0;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Alfa: distância à figura (contorno de adesivo, aura, silhueta)
// ---------------------------------------------------------------------------

function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array): void {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s =
      ((f[q] as number) + q * q - ((f[v[k] as number] as number) + (v[k] as number) * (v[k] as number))) /
      (2 * q - 2 * (v[k] as number));
    while (s <= (z[k] as number)) {
      k--;
      s =
        ((f[q] as number) + q * q - ((f[v[k] as number] as number) + (v[k] as number) * (v[k] as number))) /
        (2 * q - 2 * (v[k] as number));
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while ((z[k + 1] as number) < q) k++;
    const dq = q - (v[k] as number);
    d[q] = dq * dq + (f[v[k] as number] as number);
  }
}

/**
 * Distância euclidiana EXATA (px) de cada pixel ao pixel "dentro" mais próximo (Felzenszwalb–Huttenlocher, O(n)).
 * `inside[i]` verdadeiro = distância 0. Sem nenhum pixel dentro, tudo = `Infinity`.
 */
export function distanceTransform(inside: (i: number) => boolean, w: number, h: number): Float32Array {
  const INF = 1e20;
  const n = w * h;
  const grid = new Float64Array(n);
  for (let i = 0; i < n; i++) grid[i] = inside(i) ? 0 : INF;
  const m = Math.max(w, h);
  const f = new Float64Array(m);
  const d = new Float64Array(m);
  const v = new Int32Array(m);
  const z = new Float64Array(m + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x] as number;
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y] as number;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x] as number;
    edt1d(f, w, d, v, z);
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x] as number;
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const g = grid[i] as number;
    out[i] = g >= INF / 2 ? Infinity : Math.sqrt(g);
  }
  return out;
}

/** Distância (px) de cada pixel até a FIGURA (alfa ≥ `threshold`, 0..255). */
export function distanceToShape(src: Uint8Array, w: number, h: number, threshold = 128): Float32Array {
  return distanceTransform((i) => (src[i * 4 + 3] as number) >= threshold, w, h);
}

// ---------------------------------------------------------------------------
// Suavização que preserva bordas (marcador, pincel, óleo, aquarela, recorte)
// ---------------------------------------------------------------------------

/**
 * Filtro de Kuwahara clássico (4 quadrantes de lado `radius` px): cada pixel recebe a MÉDIA do quadrante de menor
 * variância de luminância — achata as cores e mantém as bordas (base de "pintura"). O(n) por qualquer raio (imagens
 * integrais). Médias pré-multiplicadas pelo alfa; o alfa de saída = o de entrada. Devolve imagem NOVA.
 */
export function kuwahara(src: Uint8Array, w: number, h: number, radius: number): Uint8Array {
  const r = Math.max(1, Math.round(radius));
  const W = w + 1;
  const size = W * (h + 1);
  const sR = new Float64Array(size);
  const sG = new Float64Array(size);
  const sB = new Float64Array(size);
  const sA = new Float64Array(size);
  const sL = new Float64Array(size);
  const sL2 = new Float64Array(size);
  for (let y = 0; y < h; y++) {
    let aR = 0;
    let aG = 0;
    let aB = 0;
    let aA = 0;
    let aL = 0;
    let aL2 = 0;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const al = (src[p + 3] as number) / 255;
      const l = luma(src[p] as number, src[p + 1] as number, src[p + 2] as number) / 255;
      aR += (src[p] as number) * al;
      aG += (src[p + 1] as number) * al;
      aB += (src[p + 2] as number) * al;
      aA += al;
      aL += l * al;
      aL2 += l * l * al;
      const i = (y + 1) * W + x + 1;
      const up = y * W + x + 1;
      sR[i] = (sR[up] as number) + aR;
      sG[i] = (sG[up] as number) + aG;
      sB[i] = (sB[up] as number) + aB;
      sA[i] = (sA[up] as number) + aA;
      sL[i] = (sL[up] as number) + aL;
      sL2[i] = (sL2[up] as number) + aL2;
    }
  }
  const box = (t: Float64Array, x0: number, y0: number, x1: number, y1: number): number =>
    (t[y1 * W + x1] as number) - (t[y0 * W + x1] as number) - (t[y1 * W + x0] as number) + (t[y0 * W + x0] as number);
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let best = Infinity;
      let bR = 0;
      let bG = 0;
      let bB = 0;
      for (let q = 0; q < 4; q++) {
        const x0 = Math.max(0, q & 1 ? x : x - r);
        const x1 = Math.min(w, (q & 1 ? x + r : x) + 1);
        const y0 = Math.max(0, q & 2 ? y : y - r);
        const y1 = Math.min(h, (q & 2 ? y + r : y) + 1);
        const a = box(sA, x0, y0, x1, y1);
        if (a <= 1e-9) continue;
        const m = box(sL, x0, y0, x1, y1) / a;
        const v = box(sL2, x0, y0, x1, y1) / a - m * m;
        if (v < best) {
          best = v;
          bR = box(sR, x0, y0, x1, y1) / a;
          bG = box(sG, x0, y0, x1, y1) / a;
          bB = box(sB, x0, y0, x1, y1) / a;
        }
      }
      const p = (y * w + x) * 4;
      out[p] = clamp255(bR);
      out[p + 1] = clamp255(bG);
      out[p + 2] = clamp255(bB);
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}
