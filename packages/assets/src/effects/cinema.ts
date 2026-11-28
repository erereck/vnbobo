/**
 * Família `cinema` — FOTO, CINEMA E MEMÓRIA (13 novos, pensados para visual novel).
 * DONO: tarefa "Efeitos — família cinema" (docs/EFEITOS_ARTISTICOS.md §5). Kernels entregues em 27/10/2026.
 *
 * Regras seguidas por todos (docs/EFEITOS_ARTISTICOS.md §1.3):
 * - tamanhos em FRAÇÃO do menor lado e posições em fração da largura/altura — mesmo visual em qualquer resolução;
 * - ruído só com semente (`hash2`/`valueNoise`/`createRng` do kit), em coordenadas relativas ao menor lado;
 * - `preserve`: o kernel só mexe no RGB (o despacho copia o alfa); desfoques ponderados pelo alfa (`blurRgba`);
 * - `warp`: o alfa anda junto — tudo é feito em planos PRÉ-MULTIPLICADOS e dividido no fim (sem halo escuro).
 */
import * as kit from './kit.ts';
import { bool, color, num, type ArtisticEffectDef, type EffectContext } from './types.ts';

/**
 * Ajudantes do kit em CONSTANTES LOCAIS (lidos uma vez): no Vitest/Vite o import vira acesso a um objeto de módulo
 * com getters a cada chamada, o que deixava os laços por pixel 3–6× mais lentos (medido: vinheta 52 → 190 ms/MP).
 */
const {
  blendScreen,
  blendSoftLight,
  boxesForGauss,
  clamp,
  clamp01,
  clamp255,
  createRng,
  fbm,
  hash2,
  lerp,
  parseColor,
  sampleBilinear,
  smoothstep,
  valueNoise,
} = kit;

const F = 'cinema' as const;

// ---------------------------------------------------------------------------
// Ajudantes da família
// ---------------------------------------------------------------------------

/** Matriz sépia clássica (canais 0..255) — devolve em `o[0..2]`. */
function sepia(r: number, g: number, b: number, o: number[]): void {
  o[0] = 0.393 * r + 0.769 * g + 0.189 * b;
  o[1] = 0.349 * r + 0.686 * g + 0.168 * b;
  o[2] = 0.272 * r + 0.534 * g + 0.131 * b;
}

/** Luminância 0..1. */
const lum = (r: number, g: number, b: number): number => (0.299 * r + 0.587 * g + 0.114 * b) / 255;

/**
 * Granulação de filme com média zero em [-1, 1): ruído de valor com célula proporcional ao menor lado (≈ 1/700),
 * então o "tamanho do grão" é o mesmo numa prévia e no tamanho cheio.
 */
function grainPlane(w: number, h: number, seed: number, minSide: number): Float32Array {
  const cell = minSide / 700;
  if (cell < 1.5) {
    // imagem pequena: um valor por pixel (sem interpolação; amplitude ajustada à do grão interpolado)
    const out = new Float32Array(w * h);
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) out[i] = (hash2(x, y, seed) - 0.5) * 1.8;
    return out;
  }
  return coarseField(w, h, cell, (x, y) => (hash2(Math.round(x / cell), Math.round(y / cell), seed) - 0.5) * 2.4);
}

/**
 * Campo suave calculado numa GRADE de passo `step` px (`fn(x, y)` nos nós, em pixels) e interpolado bilinear em
 * cada pixel — ruídos de baixa frequência (manchas, vinheta irregular) e o grão saem baratos em qualquer tamanho.
 */
function coarseField(w: number, h: number, step: number, fn: (x: number, y: number) => number): Float32Array {
  const gw = Math.ceil((w - 1) / step) + 2;
  const gh = Math.ceil((h - 1) / step) + 2;
  const grid = new Float32Array(gw * gh);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) grid[j * gw + i] = fn(i * step, j * step);
  const out = new Float32Array(w * h);
  const inv = 1 / step;
  const xi = new Int32Array(w);
  const xt = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const gx = x * inv;
    xi[x] = Math.floor(gx);
    xt[x] = gx - Math.floor(gx);
  }
  for (let y = 0; y < h; y++) {
    const gy = y * inv;
    const j0 = Math.floor(gy);
    const ty = gy - j0;
    const r0 = j0 * gw;
    const r1 = r0 + gw;
    for (let x = 0; x < w; x++) {
      const i0 = xi[x] as number;
      const tx = xt[x] as number;
      const a = (grid[r0 + i0] as number) + ((grid[r0 + i0 + 1] as number) - (grid[r0 + i0] as number)) * tx;
      const b = (grid[r1 + i0] as number) + ((grid[r1 + i0 + 1] as number) - (grid[r1 + i0] as number)) * tx;
      out[y * w + x] = a + (b - a) * ty;
    }
  }
  return out;
}

/**
 * Distância normalizada ao centro para vinhetas: 0 no centro, 1 na metade do menor eixo "esticado".
 * `roundness` 0 = elipse da proporção da imagem; 1 = círculo (relativo ao menor lado).
 */
function vignetteDist(x: number, y: number, w: number, h: number, roundness: number): number {
  const cx = (x + 0.5) / w - 0.5;
  const cy = (y + 0.5) / h - 0.5;
  const de = Math.sqrt(2 * (cx * cx + cy * cy));
  const s = Math.min(w, h) / 2;
  const ux = (x + 0.5 - w / 2) / s;
  const uy = (y + 0.5 - h / 2) / s;
  const dc = Math.sqrt((ux * ux + uy * uy) / 2);
  return lerp(de, dc, roundness);
}

/** Curva em S normalizada (sigmoide): `k` 0 = identidade; maior = mais contraste. 0..1 → 0..1. */
function sCurve(v: number, k: number): number {
  if (k < 1e-3) return v;
  const s = (t: number): number => 1 / (1 + Math.exp(-k * (t - 0.5)));
  const s0 = s(0);
  return (s(v) - s0) / (s(1) - s0);
}

/** Tabela (1024 entradas) de uma curva 0..1 → 0..1. */
function curveLut(fn: (v: number) => number): Float32Array {
  const t = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) t[i] = fn(i / 1023);
  return t;
}
const lutAt = (t: Float32Array, v: number): number => t[(clamp01(v) * 1023 + 0.5) | 0] as number;

/** Planos PRÉ-MULTIPLICADOS: r·a, g·a, b·a (0..255) e a (0..1). */
interface Planes {
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  a: Float32Array;
}

function toPlanes(src: Uint8Array, n: number): Planes {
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
  return { r, g, b, a };
}

function fromPlanes(pl: Planes, n: number): Uint8Array {
  const out = new Uint8Array(n * 4);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = pl.a[i] as number;
    if (al > 1e-6) {
      out[p] = clamp255((pl.r[i] as number) / al);
      out[p + 1] = clamp255((pl.g[i] as number) / al);
      out[p + 2] = clamp255((pl.b[i] as number) / al);
    }
    out[p + 3] = clamp255(al * 255);
  }
  return out;
}

const mapPlanes = (pl: Planes, f: (p: Float32Array) => Float32Array): Planes => ({
  r: f(pl.r),
  g: f(pl.g),
  b: f(pl.b),
  a: f(pl.a),
});

/** Caixa VERTICAL (raio inteiro `r`, bordas replicadas) percorrendo por LINHAS (acumulador por coluna; amigo do cache). */
function boxCols(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = new Float32Array(src.length);
  const acc = new Float32Array(w);
  const k = 1 / (2 * r + 1);
  const last = (h - 1) * w;
  for (let x = 0; x < w; x++) acc[x] = (r + 1) * (src[x] as number);
  for (let j = 1; j <= r; j++) {
    const row = Math.min(j, h - 1) * w;
    for (let x = 0; x < w; x++) acc[x] = (acc[x] as number) + (src[row + x] as number);
  }
  for (let y = 0; y < h; y++) {
    const o = y * w;
    const add = y + r + 1 < h ? (y + r + 1) * w : last;
    const sub = y - r >= 0 ? (y - r) * w : 0;
    for (let x = 0; x < w; x++) {
      const a = acc[x] as number;
      out[o + x] = a * k;
      acc[x] = a + (src[add + x] as number) - (src[sub + x] as number);
    }
  }
  return out;
}

/** Gaussiano aproximado por 3 caixas (`boxesForGauss` do kit), as duas direções percorridas por linhas. */
function gaussRows(pl: Float32Array, w: number, h: number, sigma: number): Float32Array {
  let out: Float32Array = pl.slice();
  if (sigma < 0.3 || w < 2 || h < 2) return out;
  for (const r of boxesForGauss(sigma)) {
    const rr = Math.max(0, Math.round(r));
    if (rr === 0) continue;
    out = boxCols(boxRows(out, w, h, rr), w, h, rr);
  }
  return out;
}

/**
 * Desfoque gaussiano de um plano; para sigma grande roda numa cópia reduzida (fator 2 ou 4, média de área) e amplia
 * bilinear — o resultado é liso de todo jeito e custa ~1/4 ou ~1/16.
 */
function fastBlur(pl: Float32Array, w: number, h: number, sigma: number, coarse = 1): Float32Array {
  const k = Math.max(coarse, sigma >= 24 ? 8 : sigma >= 8 ? 4 : sigma >= 2.5 ? 2 : 1);
  if (k === 1 || w < k * 4 || h < k * 4) return gaussRows(pl, w, h, sigma);
  const sw = Math.ceil(w / k);
  const sh = Math.ceil(h / k);
  const small = new Float32Array(sw * sh);
  const cnt = new Float32Array(sw * sh);
  for (let y = 0; y < h; y++) {
    const row = ((y / k) | 0) * sw;
    for (let x = 0; x < w; x++) {
      const j = row + ((x / k) | 0);
      small[j] = (small[j] as number) + (pl[y * w + x] as number);
      cnt[j] = (cnt[j] as number) + 1;
    }
  }
  for (let j = 0; j < small.length; j++) small[j] = (small[j] as number) / (cnt[j] as number);
  const b = gaussRows(small, sw, sh, sigma / k);
  const out = new Float32Array(w * h);
  const xi0 = new Int32Array(w);
  const xi1 = new Int32Array(w);
  const xt = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = clamp((x + 0.5) / k - 0.5, 0, sw - 1);
    const x0 = Math.floor(fx);
    xi0[x] = x0;
    xi1[x] = Math.min(sw - 1, x0 + 1);
    xt[x] = fx - x0;
  }
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / k - 0.5, 0, sh - 1);
    const y0 = Math.floor(fy);
    const r0 = y0 * sw;
    const r1 = Math.min(sh - 1, y0 + 1) * sw;
    const ty = fy - y0;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = xi0[x] as number;
      const x1 = xi1[x] as number;
      const tx = xt[x] as number;
      const a = (b[r0 + x0] as number) + ((b[r0 + x1] as number) - (b[r0 + x0] as number)) * tx;
      const c = (b[r1 + x0] as number) + ((b[r1 + x1] as number) - (b[r1 + x0] as number)) * tx;
      out[row + x] = a + (c - a) * ty;
    }
  }
  return out;
}

/** Bilinear num plano (centros dos pixels nos inteiros; bordas replicadas). */
function bil(pl: Float32Array, w: number, h: number, x: number, y: number): number {
  const fx = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
  const fy = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const tx = fx - x0;
  const ty = fy - y0;
  const r0 = y0 * w;
  const r1 = y1 * w;
  const a = (pl[r0 + x0] as number) + ((pl[r0 + x1] as number) - (pl[r0 + x0] as number)) * tx;
  const b = (pl[r1 + x0] as number) + ((pl[r1 + x1] as number) - (pl[r1 + x0] as number)) * tx;
  return a + (b - a) * ty;
}

/** Bilinear de DOIS planos com os mesmos pesos (cor pré-multiplicada + alfa) → `res[0..1]`. */
function bil2(pc: Float32Array, pa: Float32Array, w: number, h: number, x: number, y: number, res: Float64Array): void {
  const fx = x < 0 ? 0 : x > w - 1 ? w - 1 : x;
  const fy = y < 0 ? 0 : y > h - 1 ? h - 1 : y;
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = x0 + 1 < w ? x0 + 1 : x0;
  const y1 = y0 + 1 < h ? y0 + 1 : y0;
  const tx = fx - x0;
  const ty = fy - y0;
  const i00 = y0 * w + x0;
  const i10 = y0 * w + x1;
  const i01 = y1 * w + x0;
  const i11 = y1 * w + x1;
  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;
  res[0] =
    (pc[i00] as number) * w00 + (pc[i10] as number) * w10 + (pc[i01] as number) * w01 + (pc[i11] as number) * w11;
  res[1] =
    (pa[i00] as number) * w00 + (pa[i10] as number) * w10 + (pa[i01] as number) * w01 + (pa[i11] as number) * w11;
}

/**
 * Uma passada de "zoom" com dobra: `dst(p) = src(p) + weight · src(c + (p − c)·f)`. Repetida com f, f², f⁴…
 * acumula 2ⁿ amostras ao longo do raio com só n leituras por pixel (zoom-blur e raios de luz).
 */
function zoomPass(
  src: Float32Array,
  w: number,
  h: number,
  cx: number,
  cy: number,
  f: number,
  weight: number,
): Float32Array {
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const sy = cy + (y - cy) * f;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      out[i] = (src[i] as number) + weight * bil(src, w, h, cx + (x - cx) * f, sy);
    }
  }
  return out;
}

/** `zoomPass` nos 4 planos de uma vez (pesos bilineares calculados uma vez), com média 50/50. */
function zoomPass4(src: Planes, w: number, h: number, cx: number, cy: number, f: number): Planes {
  const n = w * h;
  const out: Planes = {
    r: new Float32Array(n),
    g: new Float32Array(n),
    b: new Float32Array(n),
    a: new Float32Array(n),
  };
  const { r: sr, g: sg, b: sb, a: sa } = src;
  for (let y = 0; y < h; y++) {
    let fy = cy + (y - cy) * f;
    fy = fy < 0 ? 0 : fy > h - 1 ? h - 1 : fy;
    const y0 = Math.floor(fy);
    const y1 = y0 + 1 < h ? y0 + 1 : y0;
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      let fx = cx + (x - cx) * f;
      fx = fx < 0 ? 0 : fx > w - 1 ? w - 1 : fx;
      const x0 = Math.floor(fx);
      const x1 = x0 + 1 < w ? x0 + 1 : x0;
      const tx = fx - x0;
      const i00 = y0 * w + x0;
      const i10 = y0 * w + x1;
      const i01 = y1 * w + x0;
      const i11 = y1 * w + x1;
      const w00 = 0.5 * (1 - tx) * (1 - ty);
      const w10 = 0.5 * tx * (1 - ty);
      const w01 = 0.5 * (1 - tx) * ty;
      const w11 = 0.5 * tx * ty;
      const i = y * w + x;
      out.r[i] =
        0.5 * (sr[i] as number) +
        w00 * (sr[i00] as number) +
        w10 * (sr[i10] as number) +
        w01 * (sr[i01] as number) +
        w11 * (sr[i11] as number);
      out.g[i] =
        0.5 * (sg[i] as number) +
        w00 * (sg[i00] as number) +
        w10 * (sg[i10] as number) +
        w01 * (sg[i01] as number) +
        w11 * (sg[i11] as number);
      out.b[i] =
        0.5 * (sb[i] as number) +
        w00 * (sb[i00] as number) +
        w10 * (sb[i10] as number) +
        w01 * (sb[i01] as number) +
        w11 * (sb[i11] as number);
      out.a[i] =
        0.5 * (sa[i] as number) +
        w00 * (sa[i00] as number) +
        w10 * (sa[i10] as number) +
        w01 * (sa[i01] as number) +
        w11 * (sa[i11] as number);
    }
  }
  return out;
}

/** Caixa horizontal (raio inteiro `r`, bordas replicadas) em cada linha de um plano `w × h`. */
function boxRows(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const out = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const first = src[row] as number;
    const last = src[row + w - 1] as number;
    let acc = (r + 1) * first;
    for (let j = 1; j <= r; j++) acc += src[row + Math.min(j, w - 1)] as number;
    for (let x = 0; x < w; x++) {
      out[row + x] = acc * k;
      const add = x + r + 1 < w ? (src[row + x + r + 1] as number) : last;
      const sub = x - r >= 0 ? (src[row + x - r] as number) : first;
      acc += add - sub;
    }
  }
  return out;
}

function transpose(src: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + y] = src[y * w + x] as number;
  return out;
}

/**
 * Desfoque de movimento de um plano ao longo da inclinação `t` (|t| ≤ 1, dy/dx), comprimento `len` px no eixo x:
 * cisalha as colunas (cada linha do buffer vira uma reta inclinada), caixa horizontal O(1) por pixel (duas vezes,
 * com raios r e r/3 — rastro firme com pontas suaves) e desfaz o cisalhamento.
 */
function shearBlur(pl: Float32Array, w: number, h: number, t: number, r: number): Float32Array {
  const K = Math.max(0, (w - 1) * t);
  const H2 = h + Math.ceil((w - 1) * Math.abs(t)) + 1;
  const sheared = new Float32Array(w * H2);
  for (let j = 0; j < H2; j++)
    for (let x = 0; x < w; x++) {
      const sy = j - K + x * t;
      const yy = sy < 0 ? 0 : sy > h - 1 ? h - 1 : sy;
      const y0 = Math.floor(yy);
      const y1 = y0 + 1 < h ? y0 + 1 : y0;
      const ty = yy - y0;
      sheared[j * w + x] = (pl[y0 * w + x] as number) * (1 - ty) + (pl[y1 * w + x] as number) * ty;
    }
  let blurred = boxRows(sheared, w, H2, r);
  const r2 = Math.round(r / 3);
  if (r2 > 0) blurred = boxRows(blurred, w, H2, r2);
  const out = new Float32Array(pl.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = y - x * t + K;
      const j0 = Math.floor(j);
      const j1 = j0 + 1 < H2 ? j0 + 1 : j0;
      const tj = j - j0;
      out[y * w + x] = (blurred[j0 * w + x] as number) * (1 - tj) + (blurred[j1 * w + x] as number) * tj;
    }
  return out;
}

// ---------------------------------------------------------------------------
// Kernels
// ---------------------------------------------------------------------------

function sepiaMemory(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const tone = ctx.num('tone');
  const fade = ctx.num('fade');
  const soft = ctx.num('softness') * ctx.minSide;
  const n = w * h;
  const out = new Uint8Array(src.length);
  const lift = fade * 0.28 * 255;
  const span = 1 - fade * 0.28 - fade * 0.06;
  // quase sem cor; tone 0 = um resto da cor original, tone 1 = sépia pleno e mais quente
  const keep = 0.3 * (1 - tone);
  const warm = 0.55 + 0.45 * tone;
  const la = new Float32Array(n);
  const al = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = src[p] as number;
    const g = src[p + 1] as number;
    const b = src[p + 2] as number;
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    out[p] = clamp255(lift * 1.08 + lerp(lerp(L, r, keep), L * 1.13 + 8, warm) * span);
    out[p + 1] = clamp255(lift + lerp(lerp(L, g, keep), L * 0.97 + 3, warm) * span);
    out[p + 2] = clamp255(lift * 0.8 + lerp(lerp(L, b, keep), L * 0.72, warm) * span);
    const a = (src[p + 3] as number) / 255;
    la[i] = L * a;
    al[i] = a;
  }

  // brilho de lembrança: a luminância desfocada (ponderada pelo alfa), já em sépia, somada em "screen" pela metade
  // (sempre — com maciez 0 o "desfocado" é a própria imagem e o brilho continua igual: sem salto entre prévia e cheio)
  const bl = fastBlur(la, w, h, soft);
  const ba = fastBlur(al, w, h, soft);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const A = ba[i] as number;
    if (A <= 1e-6) continue;
    const L = (bl[i] as number) / A;
    const gr = (lift * 1.08 + lerp(L, L * 1.13 + 8, warm) * span) / 255;
    const gg = (lift + lerp(L, L * 0.97 + 3, warm) * span) / 255;
    const gb = (lift * 0.8 + lerp(L, L * 0.72, warm) * span) / 255;
    const cr = (out[p] as number) / 255;
    const cg = (out[p + 1] as number) / 255;
    const cb = (out[p + 2] as number) / 255;
    out[p] = clamp255(255 * lerp(lerp(cr, gr, 0.35), blendScreen(cr, gr * 0.55), 0.5));
    out[p + 1] = clamp255(255 * lerp(lerp(cg, gg, 0.35), blendScreen(cg, gg * 0.55), 0.5));
    out[p + 2] = clamp255(255 * lerp(lerp(cb, gb, 0.35), blendScreen(cb, gb * 0.55), 0.5));
  }
  return out;
}

function oldPhoto(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const age = ctx.num('age');
  const scratches = ctx.num('scratches');
  const stains = ctx.num('stains');
  const vig = ctx.num('vignette');
  const seed = ctx.seed;
  const ms = ctx.minSide;
  const n = w * h;
  // Camada de arranhões/poeira (−1 escuro … +1 claro), pintada por traço.
  const marks = new Float32Array(n);
  const rng = createRng(seed * 7919 + 17);
  const lines = Math.round(scratches * 14);
  for (let l = 0; l < lines; l++) {
    const x0 = rng.next() * w;
    const slope = rng.range(-0.04, 0.04);
    const ya = rng.next() * h * 0.7;
    const yb = Math.min(h, ya + h * rng.range(0.25, 1));
    const half = Math.max(0.5, ms * rng.range(0.0008, 0.0022));
    const sign = rng.next() < 0.75 ? 1 : -1;
    const strength = rng.range(0.35, 0.9) * sign;
    const wob = rng.next() * 100;
    for (let y = Math.floor(ya); y < yb; y++) {
      const fade = smoothstep(0, 0.08, (y - ya) / h) * smoothstep(0, 0.08, (yb - y) / h);
      const cx = x0 + (y - ya) * slope + (valueNoise(y / (ms * 0.08), wob, seed) - 0.5) * ms * 0.006;
      const xa = Math.max(0, Math.floor(cx - half - 1));
      const xb = Math.min(w - 1, Math.ceil(cx + half + 1));
      for (let x = xa; x <= xb; x++) {
        const cover = clamp01(half + 0.5 - Math.abs(x + 0.5 - cx));
        const i = y * w + x;
        marks[i] = clamp((marks[i] as number) + strength * cover * fade, -1, 1);
      }
    }
  }
  const specks = Math.round(scratches * 70);
  for (let d = 0; d < specks; d++) {
    const cx = rng.next() * w;
    const cy = rng.next() * h;
    const rad = Math.max(0.6, ms * rng.range(0.0012, 0.005));
    const sign = rng.next() < 0.5 ? 1 : -1;
    const st = rng.range(0.4, 0.9) * sign;
    for (let y = Math.max(0, Math.floor(cy - rad - 1)); y <= Math.min(h - 1, Math.ceil(cy + rad + 1)); y++)
      for (let x = Math.max(0, Math.floor(cx - rad - 1)); x <= Math.min(w - 1, Math.ceil(cx + rad + 1)); x++) {
        const cover = clamp01(rad + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy));
        const i = y * w + x;
        marks[i] = clamp((marks[i] as number) + st * cover, -1, 1);
      }
  }
  const out = new Uint8Array(src.length);
  const s = [0, 0, 0];
  const grainP = grainPlane(w, h, seed, ms);
  const step = Math.max(1, ms / 160);
  const stainP =
    stains > 0 ? coarseField(w, h, step, (x, y) => fbm((x / ms) * 3.2, (y / ms) * 3.2, seed + 101, 4)) : null;
  const edgeP = coarseField(w, h, step, (x, y) => fbm((x / ms) * 2.5, (y / ms) * 2.5, seed + 303, 3));
  const contrast = 1 - 0.38 * age;
  const toneK = 0.55 + 0.45 * age;
  const stainCut = 0.7 - stains * 0.14;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const r = src[p] as number;
      const g = src[p + 1] as number;
      const b = src[p + 2] as number;
      sepia(r, g, b, s);
      const L = lum(r, g, b);
      let cr = lerp(r, (s[0] as number) * 0.96, toneK) / 255;
      let cg = lerp(g, (s[1] as number) * 0.93, toneK) / 255;
      let cb = lerp(b, (s[2] as number) * 0.86, toneK) / 255;
      // contraste reduzido em volta do cinza médio e pretos de papel
      cr = 0.5 + (cr - 0.5) * contrast + age * 0.04;
      cg = 0.5 + (cg - 0.5) * contrast + age * 0.03;
      cb = 0.5 + (cb - 0.5) * contrast;
      // manchas amareladas/acastanhadas (fbm grosso)
      if (stainP) {
        const f = stainP[i] as number;
        const st = smoothstep(stainCut, stainCut + 0.1, f) * (0.3 + 0.6 * stains);
        cr = lerp(cr, cr * 0.93 + 0.05, st);
        cg = lerp(cg, cg * 0.82 + 0.02, st);
        cb = lerp(cb, cb * 0.55, st);
      }
      // vinheta irregular (borda queimada)
      const d = vignetteDist(x, y, w, h, 0.4) + ((edgeP[i] as number) - 0.5) * 0.25;
      const vm = smoothstep(0.55 - vig * 0.25, 1.15, d) * vig;
      const dark = 1 - vm * 0.85;
      cr *= dark;
      cg *= dark * 0.97;
      cb *= dark * 0.92;
      // grão + arranhões
      const gr = (grainP[i] as number) * (0.03 + 0.06 * age) * (0.6 + 0.4 * (1 - L));
      const m = marks[i] as number;
      const mk = m > 0 ? m * (1 - cr) * 0.85 : m * cr * 0.7;
      out[p] = clamp255(255 * (cr + gr + mk));
      out[p + 1] = clamp255(255 * (cg + gr + mk * 0.97));
      out[p + 2] = clamp255(255 * (cb + gr + mk * 0.9));
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

function noir(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const contrast = ctx.num('contrast');
  const vig = ctx.num('vignette');
  const grain = ctx.num('grain');
  const gp = grain > 0 ? grainPlane(w, h, ctx.seed, ctx.minSide) : null;
  const k = 2 + contrast * 11;
  const gamma = 1 + 0.45 * contrast;
  // pé suave: nas sombras a curva nunca desce abaixo de uma reta fraca (0,6·v) — halos e calçadas de uma cena
  // noturna continuam legíveis em vez de virar preto chapado; nos meios-tons e luzes o S manda
  const curve = curveLut((v) => Math.max(sCurve(Math.pow(v, gamma), k), 0.6 * v * (1 - smoothstep(0.3, 0.7, v))));
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      let v = lutAt(curve, lum(src[p] as number, src[p + 1] as number, src[p + 2] as number));
      const d = vignetteDist(x, y, w, h, 0.3);
      v *= 1 - smoothstep(0.45, 1.2, d) * vig * 0.92;
      if (gp) v += (gp[i] as number) * grain * 0.13 * (0.4 + 0.6 * Math.sqrt(v * (1 - v)) * 2);
      const c = clamp255(v * 255);
      out[p] = c;
      out[p + 1] = c;
      out[p + 2] = c;
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

function vignette(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const size = ctx.num('size');
  const softness = ctx.num('softness');
  const round = ctx.num('roundness');
  const [cr, cg, cb, ca] = parseColor(ctx.str('color'));
  const r0 = 1.25 - size;
  const r1 = r0 + 0.12 + softness * 0.9;
  const alpha = ca / 255;
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const t = smoothstep(r0, r1, vignetteDist(x, y, w, h, round)) * alpha;
      out[p] = clamp255(lerp(src[p] as number, cr, t));
      out[p + 1] = clamp255(lerp(src[p + 1] as number, cg, t));
      out[p + 2] = clamp255(lerp(src[p + 2] as number, cb, t));
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

function cinemaDuotone(src: Uint8Array, _w: number, _h: number, ctx: EffectContext): Uint8Array {
  const [sr, sg, sb] = parseColor(ctx.str('shadows'));
  const [hr, hg, hb] = parseColor(ctx.str('highlights'));
  const k = 1.5 + ctx.num('contrast') * 7;
  const curve = curveLut((v) => sCurve(v, k));
  const out = new Uint8Array(src.length);
  for (let p = 0; p < src.length; p += 4) {
    const r = (src[p] as number) / 255;
    const g = (src[p + 1] as number) / 255;
    const b = (src[p + 2] as number) / 255;
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    const t = smoothstep(0.05, 0.95, L);
    const tr = lerp(sr, hr, t) / 255;
    const tg = lerp(sg, hg, t) / 255;
    const tb = lerp(sb, hb, t) / 255;
    // split-toning em soft-light, depois um pouco do próprio tom por cima (cor de cinema)
    const Lt = 0.299 * tr + 0.587 * tg + 0.114 * tb;
    let nr = lerp(r, L, 0.3) + (tr - Lt) * 0.55;
    let ng = lerp(g, L, 0.3) + (tg - Lt) * 0.55;
    let nb = lerp(b, L, 0.3) + (tb - Lt) * 0.55;
    nr = lerp(nr, blendSoftLight(clamp01(nr), tr), 0.5);
    ng = lerp(ng, blendSoftLight(clamp01(ng), tg), 0.5);
    nb = lerp(nb, blendSoftLight(clamp01(nb), tb), 0.5);
    // preserva a luminância original, depois a curva em S
    const L2 = 0.299 * nr + 0.587 * ng + 0.114 * nb;
    const target = lutAt(curve, L);
    const d = target - L2;
    nr += d;
    ng += d;
    nb += d;
    out[p] = clamp255(nr * 255);
    out[p + 1] = clamp255(ng * 255);
    out[p + 2] = clamp255(nb * 255);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

function fadedFilm(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const fade = ctx.num('fade');
  const warm = ctx.num('warmth');
  const grain = ctx.num('grain');
  const gp = grain > 0 ? grainPlane(w, h, ctx.seed, ctx.minSide) : null;
  const lift = fade * 0.24;
  const crush = fade * 0.1;
  const desat = 0.15 + 0.25 * fade;
  const gr = 1 + 0.09 * warm;
  const gg = 1 + 0.015 * warm;
  const gb = 1 - 0.11 * warm;
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      let r = (src[p] as number) / 255;
      let g = (src[p + 1] as number) / 255;
      let b = (src[p + 2] as number) / 255;
      const L = 0.299 * r + 0.587 * g + 0.114 * b;
      r = lerp(r, L, desat);
      g = lerp(g, L, desat);
      b = lerp(b, L, desat);
      // pretos lavados com leve verde-azulado; brancos rebaixados
      const sh = (1 - L) * (1 - L);
      r = lift + r * (1 - lift - crush) - sh * fade * 0.02;
      g = lift + g * (1 - lift - crush) + sh * fade * 0.025;
      b = lift + b * (1 - lift - crush) + sh * fade * 0.04;
      const n = gp ? (gp[i] as number) * grain * 0.09 : 0;
      out[p] = clamp255((r * gr + n) * 255);
      out[p + 1] = clamp255((g * gg + n) * 255);
      out[p + 2] = clamp255((b * gb + n) * 255);
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

function tiltShift(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const focus = ctx.num('focus');
  const band = ctx.num('band');
  const sigma = ctx.num('blur') * ctx.minSide;
  const sat = ctx.num('saturation');
  const n = w * h;
  const base = toPlanes(src, n);
  const b1 = mapPlanes(base, (p) => fastBlur(p, w, h, sigma * 0.45));
  const b2 = mapPlanes(b1, (p) => fastBlur(p, w, h, sigma * 0.89));
  const mix: Planes = {
    r: new Float32Array(n),
    g: new Float32Array(n),
    b: new Float32Array(n),
    a: new Float32Array(n),
  };
  const pairs: [Float32Array, Float32Array, Float32Array, Float32Array][] = [
    [base.r, b1.r, b2.r, mix.r],
    [base.g, b1.g, b2.g, mix.g],
    [base.b, b1.b, b2.b, mix.b],
    [base.a, b1.a, b2.a, mix.a],
  ];
  for (let y = 0; y < h; y++) {
    const dv = Math.abs((y + 0.5) / h - focus) - band / 2;
    const m = smoothstep(0, 0.3, dv);
    const lo = m < 0.5;
    const t = lo ? m * 2 : m * 2 - 1;
    const row = y * w;
    for (const [p0, p1, p2, dst] of pairs) {
      const a = lo ? p0 : p1;
      const b = lo ? p1 : p2;
      for (let i = row; i < row + w; i++) dst[i] = (a[i] as number) + ((b[i] as number) - (a[i] as number)) * t;
    }
  }
  const out = fromPlanes(mix, n);
  if (sat <= 0) return out;
  // cores de brinquedo: saturação e contraste extras (em volta da luminância, sem HSL)
  const sk = 1 + sat * 1.1;
  const ck = 1 + sat * 0.3;
  for (let p = 0; p < out.length; p += 4) {
    const r = out[p] as number;
    const g = out[p + 1] as number;
    const b = out[p + 2] as number;
    const L = 0.299 * r + 0.587 * g + 0.114 * b;
    const Lc = 127.5 + (L - 127.5) * ck;
    out[p] = clamp255(Lc + (r - L) * sk);
    out[p + 1] = clamp255(Lc + (g - L) * sk);
    out[p + 2] = clamp255(Lc + (b - L) * sk);
  }
  return out;
}

function motionBlur(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const ang = (ctx.num('angle') * Math.PI) / 180;
  const len = ctx.num('length') * ctx.minSide;
  const n = w * h;
  if (len < 1) return src.slice();
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const planes = toPlanes(src, n);
  let res: Planes;
  if (Math.abs(c) >= Math.abs(s)) {
    const r = Math.max(1, Math.round((len * Math.abs(c)) / 2));
    res = mapPlanes(planes, (p) => shearBlur(p, w, h, s / c, r));
  } else {
    const r = Math.max(1, Math.round((len * Math.abs(s)) / 2));
    const t = c / s;
    res = mapPlanes(planes, (p) => transpose(shearBlur(transpose(p, w, h), h, w, t, r), h, w));
  }
  return fromPlanes(res, n);
}

/** Centro em pixels (centros dos pixels nos inteiros), de frações da largura/altura. */
const centerPx = (fx: number, fy: number, w: number, h: number): [number, number] => [fx * w - 0.5, fy * h - 0.5];

function zoomBlur(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const strength = ctx.num('strength');
  const [cx, cy] = centerPx(ctx.num('centerX'), ctx.num('centerY'), w, h);
  const n = w * h;
  if (strength <= 0) return src.slice();
  const passes = 6;
  const fMin = 1 - strength * 0.4;
  const g = Math.pow(fMin, 1 / (2 ** passes - 1));
  let pl = toPlanes(src, n);
  for (let i = 0; i < passes; i++) pl = zoomPass4(pl, w, h, cx, cy, Math.pow(g, 2 ** i));
  return fromPlanes(pl, n);
}

function chromaticAberration(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const shift = ctx.num('shift') * ctx.minSide;
  const radial = ctx.bool('radial');
  const n = w * h;
  const pl = toPlanes(src, n);
  const out = new Uint8Array(src.length);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const half = Math.min(w, h) / 2;
  const rs = new Float64Array(2);
  const bs = new Float64Array(2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let dx: number;
      let dy: number;
      if (radial) {
        // deslocamento cresce com a distância ao centro (0 no centro, `shift` na quina)
        const ux = x - cx;
        const uy = y - cy;
        const k = shift / half;
        dx = ux * k;
        dy = uy * k;
      } else {
        dx = shift;
        dy = 0;
      }
      // vermelho amostrado mais perto do centro (a franja vermelha aparece por fora), azul ao contrário
      const rx = x - dx;
      const ry = y - dy;
      const bx = x + dx;
      const by = y + dy;
      bil2(pl.r, pl.a, w, h, rx, ry, rs);
      bil2(pl.b, pl.a, w, h, bx, by, bs);
      const ag = pl.a[y * w + x] as number;
      const a = Math.max(rs[1] as number, ag, bs[1] as number);
      const p = (y * w + x) * 4;
      if (a > 1e-6) {
        // cada canal com a SUA cor reta (dividida pelo próprio alfa); onde um canal não tem alfa, a cor média
        // das três. A franja vem da diferença de alfa, mas escurece no máximo à metade: sem anel escuro em volta de
        // sprite de borda macia; em imagem opaca (alfas = 1) o resultado é o mesmo de antes
        const ar = rs[1] as number;
        const ab = bs[1] as number;
        const pg = pl.g[y * w + x] as number;
        const mean = ((rs[0] as number) + pg + (bs[0] as number)) / (ar + ag + ab);
        const sr = ar > 1e-4 ? (rs[0] as number) / ar : mean;
        const sg = ag > 1e-4 ? pg / ag : mean;
        const sb = ab > 1e-4 ? (bs[0] as number) / ab : mean;
        out[p] = clamp255(sr * (0.5 + (0.5 * ar) / a));
        out[p + 1] = clamp255(sg * (0.5 + (0.5 * ag) / a));
        out[p + 2] = clamp255(sb * (0.5 + (0.5 * ab) / a));
      }
      out[p + 3] = clamp255(a * 255);
    }
  return out;
}

function dreamyGlow(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const glow = ctx.num('glow');
  const sigma = ctx.num('radius') * ctx.minSide;
  const [tr, tg, tb] = parseColor(ctx.str('tint'));
  const n = w * h;
  const tint = [tr / 255, tg / 255, tb / 255];
  // realces (curva suave) tingidos, como imagem própria com o alfa da entrada
  const hl = new Uint8Array(src.length);
  for (let p = 0; p < src.length; p += 4) {
    const r = src[p] as number;
    const g = src[p + 1] as number;
    const b = src[p + 2] as number;
    const k = smoothstep(0.28, 1, lum(r, g, b));
    hl[p] = clamp255(r * k * (tr / 255));
    hl[p + 1] = clamp255(g * k * (tg / 255));
    hl[p + 2] = clamp255(b * k * (tb / 255));
    hl[p + 3] = src[p + 3] as number;
  }
  const bloom = fromPlanes(
    mapPlanes(toPlanes(hl, n), (q) => fastBlur(q, w, h, sigma)),
    n,
  );
  const soft = fromPlanes(
    mapPlanes(toPlanes(src, n), (q) => fastBlur(q, w, h, sigma * 0.25, sigma >= 24 ? 4 : sigma >= 4 ? 2 : 1)),
    n,
  );
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const L = lum(src[p] as number, src[p + 1] as number, src[p + 2] as number);
    for (let c = 0; c < 3; c++) {
      let v = lerp((src[p + c] as number) / 255, (soft[p + c] as number) / 255, 0.45);
      v = lerp(L, v, 1.1); // saturação +10 %
      v = 0.5 + (v - 0.5) * 0.88 + 0.03; // contraste −12 %, levemente mais claro
      v = lerp(v, blendSoftLight(clamp01(v), tint[c] as number), 0.35);
      v = blendScreen(v, ((bloom[p + c] as number) / 255) * glow * 1.5);
      out[p + c] = clamp255(v * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

function lightRays(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const [cx, cy] = centerPx(ctx.num('sourceX'), ctx.num('sourceY'), w, h);
  const length = ctx.num('length');
  const thr = ctx.num('threshold');
  const [lr, lg, lb] = parseColor(ctx.str('color'));
  const n = w * h;
  // máscara de luz: o que é mais claro que o limiar (com o alfa), levemente amaciada
  let mask: Float32Array = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const L = lum(src[p] as number, src[p + 1] as number, src[p + 2] as number);
    mask[i] = smoothstep(thr - 0.12, thr + 0.08, L) * ((src[p + 3] as number) / 255);
  }
  mask = gaussRows(mask, w, h, ctx.minSide * 0.003);
  // cena com muita área clara: o ganho cai com a fração de área "luz" (acima de 12 %), senão tudo vira creme
  let cover = 0;
  for (let i = 0; i < n; i++) cover += mask[i] as number;
  cover /= Math.max(1, n);
  const coverGain = cover > 0.12 ? 0.12 / cover : 1;
  // acumulação radial com decaimento: 2⁷ = 128 amostras em 7 passadas (soma exata de decay^k · mask(f^k))
  const passes = 7;
  const taps = 2 ** passes;
  const fMin = Math.max(0.02, 1 - (0.15 + 0.85 * length));
  const g = Math.pow(fMin, 1 / (taps - 1));
  const decay = Math.pow(0.08, 1 / taps);
  let acc: Float32Array = mask;
  for (let i = 0; i < passes; i++) acc = zoomPass(acc, w, h, cx, cy, Math.pow(g, 2 ** i), Math.pow(decay, 2 ** i));
  let norm = 0;
  for (let k = 0; k < taps; k++) norm += Math.pow(decay, k);
  const gain = (1.7 / norm) * coverGain;
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const ray = clamp01((acc[i] as number) * gain);
    const rv = ray * (2 - ray) * 0.85; // ombro suave
    out[p] = clamp255(255 * blendScreen((src[p] as number) / 255, (rv * lr) / 255));
    out[p + 1] = clamp255(255 * blendScreen((src[p + 1] as number) / 255, (rv * lg) / 255));
    out[p + 2] = clamp255(255 * blendScreen((src[p + 2] as number) / 255, (rv * lb) / 255));
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

function waterRipple(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const ms = ctx.minSide;
  const amp = ctx.num('amplitude') * ms;
  const lambda = ctx.num('wavelength') * ms;
  const [cx, cy] = centerPx(ctx.num('centerX'), ctx.num('centerY'), w, h);
  const out = new Uint8Array(src.length);
  const reach = Math.hypot(w, h) * 0.75;
  const k = (2 * Math.PI) / lambda;
  // o perfil só depende da distância ao centro: tabela a 1/4 px (interpolada) em vez de exp/sin/cos por pixel
  const STEP = 4;
  const maxD = Math.hypot(Math.max(cx, w - 1 - cx), Math.max(cy, h - 1 - cy)) + 2;
  const len = Math.ceil(maxD * STEP) + 2;
  const dispT = new Float32Array(len);
  const shT = new Float32Array(len);
  const lightK = clamp01((amp * k) / 1.2) * 0.12;
  for (let i = 0; i < len; i++) {
    const d = i / STEP;
    const damp = Math.exp(-d / reach) * smoothstep(0, lambda * 0.5, d);
    dispT[i] = amp * Math.sin(d * k) * damp;
    // luz nas cristas: a inclinação da onda clareia/escurece um pouco
    shT[i] = 1 + Math.cos(d * k) * damp * lightK;
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const t = d * STEP;
      const ti = t | 0;
      const tf = t - ti;
      const d0 = dispT[ti] as number;
      const disp = d0 + ((dispT[ti + 1] as number) - d0) * tf;
      const s0 = shT[ti] as number;
      const sh = s0 + ((shT[ti + 1] as number) - s0) * tf;
      const ux = d > 1e-6 ? dx / d : 0;
      const uy = d > 1e-6 ? dy / d : 0;
      const p = (y * w + x) * 4;
      sampleBilinear(src, w, h, x + 0.5 + ux * disp, y + 0.5 + uy * disp, out, p);
      out[p] = clamp255((out[p] as number) * sh);
      out[p + 1] = clamp255((out[p + 1] as number) * sh);
      out[p + 2] = clamp255((out[p + 2] as number) * sh);
    }
  return out;
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------

export const CINEMA_EFFECTS: readonly ArtisticEffectDef[] = [
  {
    id: 'sepia-memory',
    label: 'Sépia (Memória)',
    look: 'Lembrança: sépia quente, levemente lavada e macia.',
    category: 'photo',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('tone', 'Tom', 'fraction', 0, 1, 0.6, 0.05),
      num('fade', 'Desbotar', 'fraction', 0, 1, 0.2, 0.05),
      num('softness', 'Maciez', 'side', 0, 0.01, 0.002, 0.0005),
    ],
    apply: sepiaMemory,
  },
  {
    id: 'old-photo',
    label: 'Foto Antiga',
    look: 'Foto de álbum: sépia, vinheta, arranhões e manchas.',
    category: 'photo',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('age', 'Idade', 'fraction', 0, 1, 0.6, 0.05),
      num('scratches', 'Arranhões', 'fraction', 0, 1, 0.5, 0.05),
      num('stains', 'Manchas', 'fraction', 0, 1, 0.4, 0.05),
      num('vignette', 'Vinheta', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: oldPhoto,
  },
  {
    id: 'noir',
    label: 'Noir',
    look: 'Filme policial: preto e branco duro, sombras fundas.',
    category: 'photo',
    family: F,
    cost: 'light',
    version: 2, // correção final (28/10): kernel mudou → variantes em cache refeitas
    seeded: true,
    alpha: 'preserve',
    params: [
      num('contrast', 'Contraste', 'fraction', 0, 1, 0.6, 0.05),
      num('vignette', 'Vinheta', 'fraction', 0, 1, 0.5, 0.05),
      num('grain', 'Granulação', 'fraction', 0, 1, 0.2, 0.05),
    ],
    apply: noir,
  },
  {
    id: 'vignette',
    label: 'Vinheta',
    look: 'Bordas escurecidas que puxam o olhar para o centro.',
    category: 'photo',
    family: F,
    cost: 'light',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('size', 'Tamanho', 'fraction', 0, 1, 0.5, 0.05),
      num('softness', 'Suavidade', 'fraction', 0, 1, 0.5, 0.05),
      num('roundness', 'Arredondamento', 'fraction', 0, 1, 0.5, 0.05),
      color('color', 'Cor', '#000000'),
    ],
    apply: vignette,
  },
  {
    id: 'cinema-duotone',
    label: 'Duotom de Cinema',
    look: 'Sombras frias e luzes quentes (azul-petróleo e laranja).',
    category: 'photo',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      color('shadows', 'Sombras', '#0B3D5C'),
      color('highlights', 'Realces', '#FF9E5E'),
      num('contrast', 'Contraste', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: cinemaDuotone,
  },
  {
    id: 'faded-film',
    label: 'Filme Desbotado',
    look: 'Pretos lavados, cor gasta, filme de 35 mm velho.',
    category: 'photo',
    family: F,
    cost: 'light',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('fade', 'Desbotar', 'fraction', 0, 1, 0.5, 0.05),
      num('warmth', 'Temperatura', 'fraction', -1, 1, 0.3, 0.05),
      num('grain', 'Granulação', 'fraction', 0, 1, 0.2, 0.05),
    ],
    apply: fadedFilm,
  },
  {
    id: 'tilt-shift',
    label: 'Miniatura (Tilt-Shift)',
    look: 'Cidade de brinquedo: faixa nítida, resto desfocado e saturado.',
    category: 'blur-distort',
    family: F,
    cost: 'heavy',
    seeded: false,
    alpha: 'warp',
    params: [
      num('focus', 'Posição do Foco', 'fraction', 0, 1, 0.5, 0.05),
      num('band', 'Largura do Foco', 'fraction', 0, 1, 0.25, 0.05),
      num('blur', 'Desfoque', 'side', 0, 0.04, 0.012, 0.001),
      num('saturation', 'Saturação', 'fraction', 0, 1, 0.4, 0.05),
    ],
    apply: tiltShift,
  },
  {
    id: 'motion-blur',
    label: 'Desfoque de Movimento',
    look: 'Rastro de velocidade numa direção.',
    category: 'blur-distort',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'warp',
    params: [num('angle', 'Ângulo', 'deg', 0, 360, 0, 5), num('length', 'Comprimento', 'side', 0, 0.2, 0.04, 0.005)],
    apply: motionBlur,
  },
  {
    id: 'zoom-blur',
    label: 'Desfoque de Zoom',
    look: 'Impacto: raios de movimento saindo de um ponto.',
    category: 'blur-distort',
    family: F,
    cost: 'heavy',
    seeded: false,
    alpha: 'warp',
    params: [
      num('centerX', 'Centro X', 'fraction', 0, 1, 0.5, 0.05),
      num('centerY', 'Centro Y', 'fraction', 0, 1, 0.5, 0.05),
      num('strength', 'Força', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: zoomBlur,
  },
  {
    id: 'chromatic-aberration',
    label: 'Aberração Cromática',
    look: 'Franjas vermelhas e azuis de lente barata ou tontura.',
    category: 'blur-distort',
    family: F,
    cost: 'medium',
    version: 2, // correção final (28/10): kernel mudou → variantes em cache refeitas
    seeded: false,
    alpha: 'warp',
    params: [num('shift', 'Deslocamento', 'side', 0, 0.02, 0.006, 0.0005), bool('radial', 'Radial', true)],
    apply: chromaticAberration,
  },
  {
    id: 'dreamy-glow',
    label: 'Sonho (Brilho Suave)',
    look: 'Brilho etéreo nas luzes, como um sonho ou memória feliz.',
    category: 'photo',
    family: F,
    cost: 'heavy',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('glow', 'Brilho', 'fraction', 0, 1, 0.6, 0.05),
      num('radius', 'Raio', 'side', 0.005, 0.05, 0.02, 0.001),
      color('tint', 'Tom', '#FFE6F2'),
    ],
    apply: dreamyGlow,
  },
  {
    id: 'light-rays',
    label: 'Raios de Luz',
    look: 'Raios de sol atravessando a cena a partir de um ponto.',
    category: 'photo',
    family: F,
    cost: 'heavy',
    version: 2, // correção final (28/10): kernel mudou → variantes em cache refeitas
    seeded: false,
    alpha: 'preserve',
    params: [
      num('sourceX', 'Origem X', 'fraction', 0, 1, 0.5, 0.05),
      num('sourceY', 'Origem Y', 'fraction', 0, 1, 0.1, 0.05),
      num('length', 'Comprimento', 'fraction', 0, 1, 0.5, 0.05),
      num('threshold', 'Limiar', 'fraction', 0, 1, 0.7, 0.05),
      color('color', 'Cor', '#FFF2CC'),
    ],
    apply: lightRays,
  },
  {
    id: 'water-ripple',
    label: 'Ondas na Água',
    look: 'Reflexo na água: ondulações concêntricas.',
    category: 'blur-distort',
    family: F,
    cost: 'medium',
    version: 2, // correção final (28/10): kernel mudou → variantes em cache refeitas
    seeded: false,
    alpha: 'warp',
    params: [
      num('amplitude', 'Amplitude', 'side', 0, 0.03, 0.008, 0.001),
      num('wavelength', 'Comprimento de Onda', 'side', 0.01, 0.2, 0.05, 0.005),
      num('centerX', 'Centro X', 'fraction', 0, 1, 0.5, 0.05),
      num('centerY', 'Centro Y', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: waterRipple,
  },
];
