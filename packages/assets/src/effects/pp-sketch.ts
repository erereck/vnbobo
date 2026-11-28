/**
 * Família `pp-sketch` — DESENHO E TRAÇO (10 do PowerPoint + carvão e xilogravura).
 * DONO: tarefa "Efeitos — família pp-sketch" (docs/EFEITOS_ARTISTICOS.md §5). Kernels entregues em 27/10/2026.
 *
 * Todos são `alpha: 'preserve'` (o despacho copia o alfa): o kernel só pinta o RGB. Para que o fundo transparente de
 * um sprite não vire "borda" falsa, a luminância de trabalho é PREENCHIDA sob o transparente com a média ponderada
 * pelo alfa da vizinhança (`filledLuma`). Os efeitos de linha (marcador, desenho de linha, bordas brilhantes,
 * xilogravura) somam de propósito o CONTORNO do alfa (silhueta do personagem) às bordas.
 *
 * Tamanhos: sempre fração do menor lado (`sidePx`). Ruído: só `hash2`/`valueNoise` (e as manchas de `blotPlane`, feitas com `hash2`) com a semente (os sem semente usam
 * uma semente fixa). Puro: sem Node/DOM.
 */
import {
  alphaPlane,
  boxesForGauss,
  clamp01,
  hasTransparency,
  hash2,
  kuwahara,
  lumaPlane,
  parseColor,
  resizeRgba,
  sidePx,
  smoothstep,
  valueNoise,
} from './kit.ts';
import { bool, choice, color, num, type ArtisticEffectDef, type EffectContext } from './types.ts';

const F = 'pp-sketch' as const;

/** 0..255 arredondado (igual a `clamp255` do kit, sem chamada externa no laço quente). */
const c255 = (v: number): number => (v <= 0 ? 0 : v >= 255 ? 255 : (v + 0.5) | 0);

/** Semente fixa dos efeitos sem semente (textura estável). */
const FIXED_SEED = 0x5ce7c4;

// ---------------------------------------------------------------------------
// Ajudantes da família
// ---------------------------------------------------------------------------

/** Caixa horizontal (raio `r`, bordas replicadas). */
function boxRows(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const k = 1 / (r + r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const first = src[row] as number;
    const last = src[row + w - 1] as number;
    let acc = (r + 1) * first;
    for (let j = 1; j <= r; j++) acc += src[row + Math.min(j, w - 1)] as number;
    for (let x = 0; x < w; x++) {
      dst[row + x] = acc * k;
      acc +=
        (x + r + 1 < w ? (src[row + x + r + 1] as number) : last) - (x - r >= 0 ? (src[row + x - r] as number) : first);
    }
  }
}

/** Caixa vertical com somas por LINHA (acesso sequencial na memória — bem mais rápido que coluna a coluna). */
function boxCols(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, acc: Float64Array): void {
  const k = 1 / (r + r + 1);
  for (let x = 0; x < w; x++) acc[x] = (r + 1) * (src[x] as number);
  for (let j = 1; j <= r; j++) {
    const o = Math.min(j, h - 1) * w;
    for (let x = 0; x < w; x++) acc[x] = (acc[x] as number) + (src[o + x] as number);
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) dst[row + x] = (acc[x] as number) * k;
    const add = Math.min(y + r + 1, h - 1) * w;
    const sub = Math.max(y - r, 0) * w;
    for (let x = 0; x < w; x++) acc[x] = (acc[x] as number) + (src[add + x] as number) - (src[sub + x] as number);
  }
}

/** Gaussiano por 3 caixas no tamanho dado (mesmos raios de `boxesForGauss`). */
function gauss3(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const out = new Float32Array(plane);
  if (sigma < 0.3 || w < 2 || h < 2) return out;
  const tmp = new Float32Array(plane.length);
  const acc = new Float64Array(w);
  for (const r of boxesForGauss(sigma)) {
    const rr = Math.max(0, Math.round(r));
    if (rr === 0) continue;
    boxRows(out, tmp, w, h, rr);
    boxCols(tmp, out, w, h, rr, acc);
  }
  return out;
}

/** Reduz um plano por média de blocos `f × f` (blocos parciais na borda). */
function downsample(plane: Float32Array, w: number, h: number, f: number): { p: Float32Array; sw: number; sh: number } {
  const sw = Math.ceil(w / f);
  const sh = Math.ceil(h / f);
  const small = new Float32Array(sw * sh);
  // soma em double por linha reduzida (bloco a bloco, acesso sequencial) e grava uma vez
  const acc = new Float64Array(sw);
  for (let sy = 0; sy < sh; sy++) {
    acc.fill(0);
    const yEnd = Math.min(h, (sy + 1) * f);
    for (let y = sy * f; y < yEnd; y++) {
      const row = y * w;
      for (let bx = 0, x = 0; bx < sw; bx++) {
        const xEnd = Math.min(w, x + f);
        let s = 0;
        for (; x < xEnd; x++) s += plane[row + x] as number;
        acc[bx] = (acc[bx] as number) + s;
      }
    }
    const o = sy * sw;
    for (let bx = 0; bx < sw; bx++) small[o + bx] = acc[bx] as number;
  }
  // blocos da borda direita/baixo podem ser parciais
  const lastW = w - (sw - 1) * f;
  const lastH = h - (sh - 1) * f;
  for (let y = 0; y < sh; y++) {
    const bh = y === sh - 1 ? lastH : f;
    for (let x = 0; x < sw; x++) {
      const k = y * sw + x;
      small[k] = (small[k] as number) / (bh * (x === sw - 1 ? lastW : f));
    }
  }
  return { p: small, sw, sh };
}

/** Amplia por bilinear (centros dos pixels) um plano reduzido por `f` de volta a `w × h`. */
function upsample(bs: Float32Array, sw: number, sh: number, f: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  const xi0 = new Int32Array(w);
  const xi1 = new Int32Array(w);
  const xt = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) / f - 0.5));
    const i0 = Math.floor(fx);
    xi0[x] = i0;
    xi1[x] = Math.min(sw - 1, i0 + 1);
    xt[x] = fx - i0;
  }
  // linhas reduzidas já ampliadas na horizontal (cache de 2 linhas, em double = mesmo resultado do cálculo direto):
  // cada linha de saída custa só uma interpolação vertical
  let rowA = new Float64Array(w);
  let rowB = new Float64Array(w);
  let jA = -1;
  let jB = -1;
  const fill = (dst: Float64Array, j: number): void => {
    const r = j * sw;
    for (let x = 0; x < w; x++) {
      const a = bs[r + (xi0[x] as number)] as number;
      dst[x] = a + ((bs[r + (xi1[x] as number)] as number) - a) * (xt[x] as number);
    }
  };
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) / f - 0.5));
    const j0 = Math.floor(fy);
    const j1 = Math.min(sh - 1, j0 + 1);
    const ty = fy - j0;
    if (jA !== j0) {
      if (jB === j0) {
        const t = rowA;
        rowA = rowB;
        rowB = t;
        jA = j0;
        jB = -1;
      } else {
        fill(rowA, j0);
        jA = j0;
      }
    }
    if (jB !== j1) {
      fill(rowB, j1);
      jB = j1;
    }
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const top = rowA[x] as number;
      out[row + x] = top + ((rowB[x] as number) - top) * ty;
    }
  }
  return out;
}

/**
 * Desfoque gaussiano RÁPIDO de um plano: sigma pequeno no tamanho cheio (caixas com acesso sequencial); sigma grande
 * numa cópia reduzida (média de área, fator ≈ sigma/2) e volta por bilinear — o resultado é liso de qualquer jeito.
 */
function blurFast(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const f = Math.floor(sigma / 2);
  if (f < 2 || w < f * 4 || h < f * 4) return gauss3(plane, w, h, sigma);
  const { p, sw, sh } = downsample(plane, w, h, f);
  const bs = gauss3(p, sw, sh, Math.sqrt(Math.max(0.09, sigma * sigma - (f * f) / 4)) / f);
  return upsample(bs, sw, sh, f, w, h);
}

/**
 * Plano de MANCHAS suaves 0..1 (ruído com semente numa grade de `cell` px, suavizado e ampliado): barato para
 * sujeira, falhas e papel. Contraste reescalado para ocupar ~0..1.
 */
function blotPlane(w: number, h: number, cell: number, seed: number): Float32Array {
  const f = Math.max(1, Math.round(cell));
  const sw = Math.ceil(w / f) + 1;
  const sh = Math.ceil(h / f) + 1;
  const small = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) small[y * sw + x] = hash2(x, y, seed);
  const bs = gauss3(small, sw, sh, 0.8);
  for (let k = 0; k < bs.length; k++) bs[k] = clamp01(0.5 + ((bs[k] as number) - 0.5) * 3.2);
  return upsample(bs, sw, sh, f, w, h);
}

/**
 * Amplia por 2 (bilinear, só o RGB) uma imagem `sw × sh` de volta a `w × h`; o alfa vem de `alphaFrom` (o original).
 * Rápido de propósito (o marcador chapa as cores; o contorno é desenhado no tamanho cheio).
 */
function upsampleRgb2(
  small: Uint8Array,
  sw: number,
  sh: number,
  alphaFrom: Uint8Array,
  w: number,
  h: number,
): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const x0 = new Int32Array(w);
  const x1 = new Int32Array(w);
  const xt = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) / 2 - 0.5));
    const i0 = Math.floor(fx);
    x0[x] = i0 * 4;
    x1[x] = Math.min(sw - 1, i0 + 1) * 4;
    xt[x] = fx - i0;
  }
  // linha reduzida ampliada na horizontal (3 canais, double) em cache: mesmo resultado do cálculo direto
  const rows = new Map<number, Float64Array>();
  const rowOf = (j: number): Float64Array => {
    let r = rows.get(j);
    if (r) return r;
    if (rows.size >= 2) for (const k of rows.keys()) if (k < j - 1) rows.delete(k);
    r = new Float64Array(w * 3);
    const base = j * sw * 4;
    for (let x = 0; x < w; x++) {
      const a = base + (x0[x] as number);
      const b = base + (x1[x] as number);
      const t = xt[x] as number;
      for (let c = 0; c < 3; c++) {
        const va = small[a + c] as number;
        r[x * 3 + c] = va + ((small[b + c] as number) - va) * t;
      }
    }
    rows.set(j, r);
    return r;
  };
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) / 2 - 0.5));
    const j0 = Math.floor(fy);
    const ty = fy - j0;
    const top = rowOf(j0);
    const bot = rowOf(Math.min(sh - 1, j0 + 1));
    for (let x = 0, o = y * w * 4, q = 0; x < w; x++, o += 4, q += 3) {
      for (let c = 0; c < 3; c++) {
        const tv = top[q + c] as number;
        out[o + c] = (tv + ((bot[q + c] as number) - tv) * ty + 0.5) | 0;
      }
      out[o + 3] = alphaFrom[o + 3] as number;
    }
  }
  return out;
}

/** Sobel 3×3 rápido (bordas replicadas): gx, gy e magnitude — mesma escala do `sobel` do kit. */
function sobelFast(p: Float32Array, w: number, h: number): { gx: Float32Array; gy: Float32Array; mag: Float32Array } {
  const n = w * h;
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const mag = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const ru = Math.max(0, y - 1) * w;
    const rc = y * w;
    const rd = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : 0;
      const xr = x < w - 1 ? x + 1 : w - 1;
      const tl = p[ru + xl] as number;
      const t = p[ru + x] as number;
      const tr = p[ru + xr] as number;
      const l = p[rc + xl] as number;
      const r = p[rc + xr] as number;
      const bl = p[rd + xl] as number;
      const b = p[rd + x] as number;
      const br = p[rd + xr] as number;
      const sx = tr + 2 * r + br - tl - 2 * l - bl;
      const sy = bl + 2 * b + br - tl - 2 * t - tr;
      const i = rc + x;
      gx[i] = sx;
      gy[i] = sy;
      mag[i] = Math.sqrt(sx * sx + sy * sy);
    }
  }
  return { gx, gy, mag };
}

/**
 * Luminância 0..1 com o transparente PREENCHIDO pela média (ponderada pelo alfa) da vizinhança — o fundo do sprite
 * não cria borda falsa. Imagem opaca: igual a `lumaPlane`.
 */
function filledLuma(src: Uint8Array, w: number, h: number): Float32Array {
  const L = lumaPlane(src, w, h);
  if (!hasTransparency(src)) return L;
  const n = w * h;
  const sigma = Math.max(2, 0.03 * Math.min(w, h));
  const f = Math.floor(sigma / 2);
  let fillPlane: Float32Array;
  if (f >= 2 && w >= f * 4 && h >= f * 4) {
    // caminho rápido: L·A e A reduzidos numa passada só; a razão (o preenchimento) é feita no tamanho reduzido e
    // ampliada uma vez (é lisa de qualquer jeito)
    const { planes, sw, sh } = downsampleRgbaPremul(src, w, h, f, L);
    const s = Math.sqrt(Math.max(0.09, sigma * sigma - (f * f) / 4)) / f;
    const bLA = gauss3(planes[0] as Float32Array, sw, sh, s);
    const bA = gauss3(planes[1] as Float32Array, sw, sh, s);
    for (let k = 0; k < bA.length; k++) {
      const ba = bA[k] as number;
      bLA[k] = ba > 1e-4 ? (bLA[k] as number) / ba : 1;
    }
    fillPlane = upsample(bLA, sw, sh, f, w, h);
  } else {
    const A = alphaPlane(src, w, h);
    const LA = new Float32Array(n);
    for (let i = 0; i < n; i++) LA[i] = (L[i] as number) * (A[i] as number);
    const bLA = blurFast(LA, w, h, sigma);
    const bA = blurFast(A, w, h, sigma);
    for (let i = 0; i < n; i++) {
      const ba = bA[i] as number;
      bLA[i] = ba > 1e-4 ? (bLA[i] as number) / ba : 1;
    }
    fillPlane = bLA;
  }
  for (let i = 0, p = 3; i < n; i++, p += 4) {
    const a8 = src[p] as number;
    if (a8 === 255) continue;
    const a = a8 / 255;
    L[i] = (L[i] as number) * a + (fillPlane[i] as number) * (1 - a);
  }
  return L;
}

/**
 * Reduz por média de blocos `f × f` (numa passada só, direto do RGBA) os planos PONDERADOS pelo alfa. Com `L`:
 * [L·A, A]; sem `L`: [R·A, G·A, B·A, A] (0..1).
 */
function downsampleRgbaPremul(
  src: Uint8Array,
  w: number,
  h: number,
  f: number,
  L?: Float32Array,
): { planes: Float32Array[]; sw: number; sh: number } {
  const sw = Math.ceil(w / f);
  const sh = Math.ceil(h / f);
  const nc = L ? 2 : 4;
  const planes: Float32Array[] = [];
  for (let c = 0; c < nc; c++) planes.push(new Float32Array(sw * sh));
  const acc = new Float64Array(sw * nc);
  const inv255 = 1 / 255;
  for (let sy = 0; sy < sh; sy++) {
    acc.fill(0);
    const y0 = sy * f;
    const yEnd = Math.min(h, y0 + f);
    for (let y = y0; y < yEnd; y++) {
      const row = y * w;
      for (let bx = 0, x = 0; bx < sw; bx++) {
        const xEnd = Math.min(w, x + f);
        const q = bx * nc;
        if (L) {
          let sla = 0;
          let sa = 0;
          for (; x < xEnd; x++) {
            const a = (src[(row + x) * 4 + 3] as number) * inv255;
            sla += (L[row + x] as number) * a;
            sa += a;
          }
          acc[q] = (acc[q] as number) + sla;
          acc[q + 1] = (acc[q + 1] as number) + sa;
        } else {
          let sr = 0;
          let sg = 0;
          let sb = 0;
          let sa = 0;
          for (; x < xEnd; x++) {
            const p = (row + x) * 4;
            const a = (src[p + 3] as number) * inv255;
            sr += (src[p] as number) * a;
            sg += (src[p + 1] as number) * a;
            sb += (src[p + 2] as number) * a;
            sa += a;
          }
          acc[q] = (acc[q] as number) + sr * inv255;
          acc[q + 1] = (acc[q + 1] as number) + sg * inv255;
          acc[q + 2] = (acc[q + 2] as number) + sb * inv255;
          acc[q + 3] = (acc[q + 3] as number) + sa;
        }
      }
    }
    const bh = yEnd - y0;
    const o = sy * sw;
    for (let bx = 0; bx < sw; bx++) {
      const area = bh * (Math.min(w, (bx + 1) * f) - bx * f);
      for (let c = 0; c < nc; c++) (planes[c] as Float32Array)[o + bx] = (acc[bx * nc + c] as number) / area;
    }
  }
  return { planes, sw, sh };
}

/** Magnitude da borda da SILHUETA (Sobel do alfa suavizado), 0..1; `null` se a imagem é opaca. */
function alphaEdge(src: Uint8Array, w: number, h: number, sigma: number): Float32Array | null {
  if (!hasTransparency(src)) return null;
  const A = blurFast(alphaPlane(src, w, h), w, h, sigma);
  const { mag } = sobelFast(A, w, h);
  const k = Math.max(1, sigma) / 2;
  for (let i = 0; i < mag.length; i++) mag[i] = clamp01((mag[i] as number) * k);
  return mag;
}

/** Valor no percentil `q` (0..1) de um plano não negativo (histograma de 1024 caixas). */
function percentile(plane: Float32Array, q: number): number {
  let max = 0;
  for (let i = 0; i < plane.length; i++) if ((plane[i] as number) > max) max = plane[i] as number;
  if (max <= 0) return 0;
  const bins = new Uint32Array(1024);
  const k = 1023 / max;
  for (let i = 0; i < plane.length; i++) {
    const b = Math.floor((plane[i] as number) * k);
    bins[b] = (bins[b] as number) + 1;
  }
  const target = q * plane.length;
  let acc = 0;
  for (let b = 0; b < 1024; b++) {
    acc += bins[b] as number;
    if (acc >= target) return (b + 1) / k;
  }
  return max;
}

/**
 * Um TRAÇO de hachura em (x, y): linhas paralelas de ângulo (cos, sin), período `period` px, quebradas em traços de
 * comprimento ~`len` px com ponta afinada, posição/força variadas pela semente. `gate` 0..1 = fração dos traços que
 * aparecem (densidade). Devolve a cobertura de tinta 0..1 (antisserrilhada).
 */
function stroke(
  x: number,
  y: number,
  c: number,
  s: number,
  period: number,
  len: number,
  gate: number,
  seed: number,
  thick = 1,
): number {
  if (gate <= 0) return 0;
  const u = x * c + y * s;
  const v = -x * s + y * c;
  const vr = v / period;
  const k = Math.floor(vr);
  const f = vr - k;
  // memória por semente (pixels vizinhos caem quase sempre no mesmo traço): mesmos valores, sem refazer os hashes
  const slot = Math.imul(seed | 0, 0x9e3779b1) >>> 28;
  if (SK_SEED[slot] !== seed || SK_K[slot] !== k) {
    SK_SEED[slot] = seed;
    SK_K[slot] = k;
    SK_SEG[slot] = NaN;
    SK_OFF[slot] = hash2(k, 7, seed) * 13.7;
  }
  const ur = u / len + (SK_OFF[slot] as number);
  const seg = Math.floor(ur);
  const t = ur - seg;
  if (SK_SEG[slot] !== seg) {
    SK_SEG[slot] = seg;
    SK_H1[slot] = hash2(k, seg, seed);
    SK_H2[slot] = hash2(seg, k, seed + 31);
    SK_H3[slot] = hash2(seg + 3, k - 5, seed + 77);
  }
  const hk = SK_H1[slot] as number;
  if (hk >= gate) return 0;
  const hk2 = SK_H2[slot] as number;
  const center = 0.3 + 0.4 * hk2;
  const d = Math.abs(f - center) * period;
  const half = Math.max(0.45, period * (0.16 + 0.12 * hk2) * thick);
  const cov = d < half - 0.5 ? 1 : d > half + 0.5 ? 0 : half + 0.5 - d;
  if (cov <= 0) return 0;
  // ponta afinada nos dois extremos do traço; um trecho em branco entre traços
  const taper = t > 0.88 ? 0 : Math.min(1, t * 6, (0.88 - t) * 8);
  return cov * taper * (0.55 + 0.45 * (SK_H3[slot] as number));
}

// memória dos hashes de `stroke` (16 posições, por semente). Só acelera: o valor é sempre o do hash.
const SK_SEED = new Float64Array(16).fill(NaN);
const SK_K = new Float64Array(16);
const SK_SEG = new Float64Array(16);
const SK_OFF = new Float64Array(16);
const SK_H1 = new Float64Array(16);
const SK_H2 = new Float64Array(16);
const SK_H3 = new Float64Array(16);

/**
 * Orientação TANGENTE suavizada (perpendicular ao gradiente) por tensor de estrutura: devolve o ângulo em [0, π) e a
 * coerência 0..1 (0 = área lisa, sem direção). `sigma` px suaviza o campo.
 */
function tangentField(
  L0: Float32Array,
  w0: number,
  h0: number,
  sigma0: number,
): { angle: Float32Array; coherence: Float32Array; f: number; sw: number } {
  // o campo é liso (sigma grande): calcula numa cópia reduzida por f e o chamador lê o bloco
  const f = Math.max(1, Math.min(Math.floor(sigma0 / 2), 4, Math.floor(Math.min(w0, h0) / 8)));
  const red = f > 1 ? downsample(L0, w0, h0, f) : { p: L0, sw: w0, sh: h0 };
  const L = red.p;
  const w = red.sw;
  const h = red.sh;
  const sigma = sigma0 / f;
  const { gx, gy } = sobelFast(L, w, h);
  const n = w * h;
  if (f > 1)
    for (let i = 0; i < n; i++) {
      gx[i] = (gx[i] as number) / f;
      gy[i] = (gy[i] as number) / f;
    }
  const jxx = new Float32Array(n);
  const jxy = new Float32Array(n);
  const jyy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = gx[i] as number;
    const b = gy[i] as number;
    jxx[i] = a * a;
    jxy[i] = a * b;
    jyy[i] = b * b;
  }
  const sxx = blurFast(jxx, w, h, sigma);
  const sxy = blurFast(jxy, w, h, sigma);
  const syy = blurFast(jyy, w, h, sigma);
  const angle = new Float32Array(n);
  const coherence = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = sxx[i] as number;
    const b = sxy[i] as number;
    const d = syy[i] as number;
    const grad = 0.5 * Math.atan2(2 * b, a - d); // direção do gradiente
    let t = grad + Math.PI / 2;
    if (t < 0) t += Math.PI;
    if (t >= Math.PI) t -= Math.PI;
    angle[i] = t;
    const tr = a + d;
    const diff = Math.sqrt((a - d) * (a - d) + 4 * b * b);
    coherence[i] = tr > 1e-6 ? clamp01((diff / tr) * smoothstep(0.0005, 0.01, tr)) : 0;
  }
  return { angle, coherence, f, sw: w };
}

/** Ângulos fixos (4 direções) com cos/sin pré-calculados para hachura orientada. */
const DIRS = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4].map((a) => [Math.cos(a), Math.sin(a)] as const);

/**
 * Hachura orientada: mistura as duas direções fixas mais próximas de `angle` (em [0, π)), para que o traço siga a
 * forma sem "quebrar" a linha a cada pixel.
 */
function orientedStroke(
  x: number,
  y: number,
  angle: number,
  period: number,
  len: number,
  gate: number,
  seed: number,
): number {
  const q = (angle / (Math.PI / 4)) % 4;
  const i0 = Math.floor(q);
  const t = q - i0;
  const i1 = (i0 + 1) % 4;
  const d0 = DIRS[i0] as readonly [number, number];
  const d1 = DIRS[i1] as readonly [number, number];
  const a = t < 0.85 ? stroke(x, y, d0[0], d0[1], period, len, gate, seed + i0 * 101) : 0;
  const b = t > 0.15 ? stroke(x, y, d1[0], d1[1], period, len, gate, seed + i1 * 101) : 0;
  const wa = 1 - smoothstep(0.15, 0.85, t);
  return a * wa + b * (1 - wa);
}

/** Esboço por "subexposição de cor": cinza ÷ (1 − desfoque do negativo) → claro com linhas nas bordas (0..1). */
function dodgeSketch(L: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const n = w * h;
  const inv = new Float32Array(n);
  for (let i = 0; i < n; i++) inv[i] = 1 - (L[i] as number);
  const b = blurFast(inv, w, h, sigma);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const den = 1 - (b[i] as number);
    out[i] = den <= 1e-4 ? 1 : clamp01((L[i] as number) / den);
  }
  return out;
}

function writeGray(out: Uint8Array, p: number, v: number): void {
  const g = c255(v * 255);
  out[p] = g;
  out[p + 1] = g;
  out[p + 2] = g;
}

// ---------------------------------------------------------------------------
// Kernels
// ---------------------------------------------------------------------------

/** Mínimo numa janela quadrada (2r+1)², separável: fila monotônica por linha e por coluna (O(n), sem depender de r). */
function minFilter(src: Float32Array, w: number, h: number, r: number): Float32Array {
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const q = new Int32Array(Math.max(w, h));
  const pass = (
    from: Float32Array,
    to: Float32Array,
    len: number,
    lines: number,
    step: number,
    stride: number,
  ): void => {
    for (let l = 0; l < lines; l++) {
      const base = l * stride;
      let head = 0;
      let tail = 0;
      let next = 0;
      for (let k = 0; k < len; k++) {
        // entra tudo até k + r; sai o que ficou antes de k − r
        const hiK = Math.min(len - 1, k + r);
        while (next <= hiK) {
          const v = from[base + next * step] as number;
          while (tail > head && (from[base + (q[tail - 1] as number) * step] as number) >= v) tail--;
          q[tail++] = next++;
        }
        while ((q[head] as number) < k - r) head++;
        to[base + k * step] = from[base + (q[head] as number) * step] as number;
      }
    }
  };
  pass(src, tmp, w, h, 1, w);
  pass(tmp, out, h, w, w, 1);
  return out;
}

/**
 * Posterização SUAVE da luz em `levels` níveis: o valor fica parado no patamar e sobe numa rampa curta
 * (largura `ramp` do passo) — contínua, para que a fronteira entre níveis possa ser alisada sem degrau.
 */
function softLevel(v: number, levels: number, ramp: number): number {
  const t = clamp01(v) * (levels - 1);
  const k = Math.min(levels - 2, Math.floor(t));
  return (k + smoothstep(0.5 - ramp, 0.5 + ramp, t - k)) / (levels - 1);
}

/**
 * Marcador (v2): Kuwahara (raio = size) → LUZ posterizada em 7 níveis com transição suave e alisada (sem escada);
 * o croma da cor chapada é mantido como VETOR (matiz contínuo, só mais vivo — nada de arredondar canal a canal,
 * que criava cinza e rosa inexistentes); contorno escuro tirado em resolução CHEIA, com limiar relativo à força
 * típica das bordas da imagem (arte muito detalhada não vira emaranhado) e mais forte no lado escuro da borda;
 * listra diagonal de caneta como modulação leve (±3 %) aplicada DEPOIS da posterização.
 * v3: traço escuro mais fino que o raio (texto) volta escuro e chapado (luz do original), sem contorno por dentro e
 * sem a meia tinta do lado claro em volta (acabou a auréola cinza e o filete claro no meio da barra).
 */
function applyMarker(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const rPx = sidePx(ctx.num('size'), w, h, 1);
  // raio grande: o achatamento roda em meia resolução (as cores são chapadas de qualquer jeito); o resto, cheio
  const half = rPx >= 4 && w >= 8 && h >= 8;
  let flat: Uint8Array;
  // v3: luz do ORIGINAL levemente borrada (Lo) — o Kuwahara desbota traço escuro mais fino que o raio (texto) para
  // um cinza, e o contorno dos dois lados o engordava com auréola cinza; com Lo o traço volta escuro e chapado.
  // `LoS`/`loW`/`loF`: a mesma luz na grade em que o mínimo da vizinhança é tirado (meia resolução no caminho rápido)
  let Lo: Float32Array;
  let LoS: Float32Array;
  let loW = w;
  let loH = h;
  let loF = 1;
  if (half) {
    const hw = Math.ceil(w / 2);
    const hh = Math.ceil(h / 2);
    const small = resizeRgba(src, w, h, hw, hh);
    flat = upsampleRgb2(kuwahara(small, hw, hh, rPx / 2), hw, hh, src, w, h);
    LoS = filledLuma(small, hw, hh);
    Lo = upsample(LoS, hw, hh, 2, w, h);
    loW = hw;
    loH = hh;
    loF = 2;
  } else {
    flat = kuwahara(src, w, h, rPx);
    Lo = blurFast(filledLuma(src, w, h), w, h, Math.max(0.7, rPx * 0.12));
    LoS = Lo;
  }
  const n = w * h;
  const levels = 7;
  // luz chapada (transparente preenchido) → níveis suaves → alisados (a borda do nível segue a forma, sem serrilhado)
  const Lf = filledLuma(flat, w, h);
  const Q = new Float32Array(n);
  for (let i = 0; i < n; i++) Q[i] = softLevel(Lf[i] as number, levels, 0.16);
  const Qs = gauss3(Q, w, h, Math.max(0.7, rPx * 0.2));
  // contorno: Sobel da luz chapada suavizada, em resolução cheia
  const sig = Math.max(0.6, rPx * 0.35);
  const Ls = blurFast(Lf, w, h, sig);
  const { mag } = sobelFast(Ls, w, h);
  const ae = alphaEdge(src, w, h, sig);
  const edgeK = Math.max(1, sig);
  for (let i = 0; i < n; i++) mag[i] = (mag[i] as number) * edgeK;
  // limiar relativo: só as bordas PRINCIPAIS (percentil 90) — numa imagem com poucas bordas fica no absoluto
  // (percentil numa amostra de 1 a cada 3 pixels: o valor é o mesmo para efeito prático e custa 1/3)
  const sub = new Float32Array(Math.ceil(n / 3));
  for (let i = 0, j = 0; i < n; i += 3, j++) sub[j] = mag[i] as number;
  const lo = Math.max(0.07, percentile(sub, 0.9) * 0.6);
  const hi = lo * 2.8;
  const out = new Uint8Array(src.length);
  const streakP = Math.max(1.5, rPx * 0.9);
  const lr = Math.max(1, Math.round(sig * 1.5));
  // o mais escuro do original numa janela que cobre todo o alcance do contorno (traço escuro vizinho = sem tinta
  // do lado claro)
  const nearMin = minFilter(LoS, loW, loH, Math.ceil((lr * 3) / loF));
  let sa = NaN;
  let sb = NaN;
  let streak = 1;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    // passadas diagonais da caneta: faixas de largura ~raio com força variada (hash só quando muda de faixa)
    const ka = Math.floor((x - y) / streakP);
    const kb = Math.floor((x + y) / (streakP * 8));
    if (ka !== sa || kb !== sb) {
      sa = ka;
      sb = kb;
      streak = 0.97 + 0.03 * hash2(ka, kb, FIXED_SEED);
    }
    let e = smoothstep(lo, hi, mag[i] as number);
    // mais tinta no lado escuro da borda (a linha não dobra em volta de traços finos)
    // lado escuro: a luz está abaixo da média dos 4 vizinhos a ~1,5 sigma (laplaciano em escala)
    const l0 = Ls[x >= lr ? i - lr : i] as number;
    const l1 = Ls[x < w - lr ? i + lr : i] as number;
    const l2 = Ls[y >= lr ? i - lr * w : i] as number;
    const l3 = Ls[y < h - lr ? i + lr * w : i] as number;
    const lm = (l0 + l1 + l2 + l3) * 0.25;
    // v3: o lado claro só ganha meia tinta se o vizinho escuro NÃO for já quase preto (traço escuro fino, como
    // texto, não ganha auréola cinza em volta)
    const nm = loF === 1 ? (nearMin[i] as number) : (nearMin[((y / loF) | 0) * loW + ((x / loF) | 0)] as number);
    const lightSide = 0.5 * smoothstep(0.12, 0.3, nm);
    e *= lightSide + (1 - lightSide) * smoothstep(-0.01, 0.01, lm - (Ls[i] as number));
    // traço fino bem mais escuro que a cor chapada: fica com a luz do original (tinta chapada, sem filete claro)
    const lo0 = Lo[i] as number;
    const qs = Qs[i] as number;
    const ql = qs + (Math.min(qs, lo0) - qs) * smoothstep(0.15, 0.3, qs - lo0);
    // v3: pixel que já é quase preto quase não ganha contorno (sem filete claro no meio de um traço fino)
    e *= smoothstep(0.06, 0.32, ql);
    if (ae) e = Math.max(e, ae[i] as number);
    const fr = (flat[p] as number) / 255;
    const fg = (flat[p + 1] as number) / 255;
    const fb = (flat[p + 2] as number) / 255;
    const fl = 0.299 * fr + 0.587 * fg + 0.114 * fb;
    const k = (1 - 0.78 * e) * streak * 255;
    out[p] = c255((ql + (fr - fl) * 1.2) * k);
    out[p + 1] = c255((ql + (fg - fl) * 1.2) * k);
    out[p + 2] = c255((ql + (fb - fl) * 1.2) * k);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Lápis – Escala de Cinza: esboço por subexposição × sombreado a grafite com traços a 45°. */
function applyPencilGrayscale(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const sizePx = sidePx(ctx.num('size'), w, h, 0.5);
  const L = filledLuma(src, w, h);
  const sketch = dodgeSketch(L, w, h, Math.max(0.8, sizePx * 2.2));
  const tone = blurFast(L, w, h, Math.max(0.6, sizePx * 1.5));
  // período mínimo de 2,5 px (v2): abaixo disso a hachura fica densa e escura em imagem pequena
  const period = Math.max(2.5, sizePx * 1.4);
  const len = period * 14;
  const seed = ctx.seed;
  const c = Math.cos(Math.PI / 4);
  const s = -Math.sin(Math.PI / 4);
  const out = new Uint8Array(src.length);
  const n = w * h;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const dark = 1 - (tone[i] as number);
    const d = smoothstep(0.08, 0.9, dark);
    // camada 1 (sempre) e camada 2 cruzada só nas sombras
    const s1 = stroke(x, y, c, s, period, len, 0.35 + 0.65 * d, seed);
    const s2 = d > 0.45 ? stroke(x, y, c, -s, period * 1.1, len, (d - 0.45) * 1.6, seed + 9) : 0;
    const grain = 0.85 + 0.15 * hash2(x, y, seed + 3);
    const graphite = Math.min(1, (s1 * 0.75 + s2 * 0.6) * d * grain + d * 0.22);
    const lineV = sketch[i] as number;
    const v = (0.96 - 0.62 * graphite) * (0.25 + 0.75 * lineV);
    writeGray(out, p, v);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Esboço a Lápis: traços curtos que SEGUEM as formas (tangente), densidade ∝ escuridão × pressão; 15 % da cor. */
function applyPencilSketch(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const pressure = ctx.num('pressure');
  const side = Math.min(w, h);
  const L = filledLuma(src, w, h);
  const Ls = blurFast(L, w, h, Math.max(0.6, side * 0.0015));
  const sketch = dodgeSketch(L, w, h, Math.max(0.8, side * 0.004));
  const { angle, coherence, f: tf, sw: tw } = tangentField(Ls, w, h, Math.max(1.5, side * 0.012));
  const period = Math.max(1.8, side * 0.0065);
  const len = Math.max(10, side * 0.09);
  const seed = ctx.seed;
  const out = new Uint8Array(src.length);
  const n = w * h;
  const gamma = 1.6 - pressure * 1.0; // mais pressão = mais área sombreada
  const LUT = new Float32Array(1025);
  for (let k = 0; k <= 1024; k++) LUT[k] = Math.pow(k / 1024, gamma);
  const paper = [0.985, 0.965, 0.915];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const dark = LUT[Math.round(clamp01(1 - (Ls[i] as number)) * 1024)] as number;
    const ti = ((y / tf) | 0) * tw + ((x / tf) | 0);
    const coh = coherence[ti] as number;
    const ang = coh > 0.25 ? (angle[ti] as number) : Math.PI / 4;
    const s1 = orientedStroke(x, y, ang, period, len, smoothstep(0.12, 0.8, dark), seed);
    // segunda passada cruzada fixa (45°) nas sombras mais fundas
    const s2 = dark > 0.5 ? stroke(x, y, 0.7071, 0.7071, period * 1.15, len * 0.8, (dark - 0.5) * 1.8, seed + 5) : 0;
    const ink = Math.min(1, (s1 * 0.8 + s2 * 0.55) * (0.55 + 0.45 * pressure) + dark * 0.12);
    const lineV = 0.3 + 0.7 * (sketch[i] as number);
    const graphite = (1 - 0.7 * ink) * lineV;
    const lum = luma01(src, p);
    for (let ch = 0; ch < 3; ch++) {
      const base = (paper[ch] as number) * graphite;
      // mantém ≈ 15 % da cor (o matiz da imagem tingindo o grafite)
      const tint = lum > 1e-3 ? ((src[p + ch] as number) / 255 / lum) * base : base;
      out[p + ch] = c255((base * 0.85 + clamp01(tint) * 0.15) * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

function luma01(src: Uint8Array, p: number): number {
  return (0.299 * (src[p] as number) + 0.587 * (src[p + 1] as number) + 0.114 * (src[p + 2] as number)) / 255;
}

/** Desenho de Linha: XDoG (diferença de gaussianas com limiar suave) → linha preta sobre branco, sem sombreado. */
function applyLineDrawing(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const sizePx = sidePx(ctx.num('size'), w, h, 0.5);
  const detail = ctx.num('detail');
  const L = filledLuma(src, w, h);
  // pré-borrão mínimo de ~1 px: o ruído fino de foto não vira chuvisco em imagem pequena
  const s1 = Math.max(1, sizePx);
  const g1 = blurFast(L, w, h, s1);
  const g2 = blurFast(L, w, h, s1 * 1.6);
  const ae = alphaEdge(src, w, h, Math.max(0.6, sizePx * 0.6));
  const n0 = w * h;
  const absD = new Float32Array(n0);
  for (let i = 0; i < n0; i++) absD[i] = Math.abs((g1[i] as number) - (g2[i] as number));
  // limiar: mais detalhe = menor = mais linhas; nunca abaixo do NÍVEL DE RUÍDO estimado (mediana de |DoG|)
  const eps = Math.max(0.022 - 0.018 * detail, Math.min(0.03, percentile(absD, 0.5) * 3));
  const soft = 0.012;
  const out = new Uint8Array(src.length);
  const n = w * h;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const d = (g1[i] as number) - (g2[i] as number);
    // linha no lado ESCURO da borda (d < 0)
    let ink = smoothstep(eps, eps + soft, -d);
    if (ae) ink = Math.max(ink, smoothstep(0.25, 0.6, ae[i] as number));
    writeGray(out, p, 1 - 0.92 * ink);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Esboço com Giz: quadro escuro azulado + riscos de giz claro (hachura ±45°) onde há luz e bordas. */
function applyChalkSketch(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const pressure = ctx.num('pressure');
  const side = Math.min(w, h);
  const seed = ctx.seed;
  const L = filledLuma(src, w, h);
  const Ls = blurFast(L, w, h, Math.max(0.6, side * 0.002));
  const { mag } = sobelFast(Ls, w, h);
  const edgeK = Math.max(1, side * 0.002);
  const period = Math.max(1.8, side * 0.006);
  const len = Math.max(6, side * 0.05);
  const grainP = blotPlane(w, h, Math.max(1, side * 0.0025), seed + 2);
  const out = new Uint8Array(src.length);
  const n = w * h;
  const board = [0.17, 0.2, 0.21];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const light = Ls[i] as number;
    const lt = Math.pow(light, 1.1 - pressure * 0.5);
    const a = stroke(x, y, 0.7071, -0.7071, period, len, 0.3 + 0.7 * lt, seed, 1.6);
    const b = lt > 0.55 ? stroke(x, y, 0.7071, 0.7071, period * 1.2, len, (lt - 0.55) * 2.2, seed + 17, 1.4) : 0;
    const edge = smoothstep(0.06, 0.2, (mag[i] as number) * edgeK);
    // pó de giz: o grão do quadro "come" parte do traço
    const dust = (grainP[i] as number) * 0.5 + hash2(x, y, seed + 4) * 0.5;
    let chalk =
      lt * lt * (0.35 + 0.25 * pressure) +
      (a * 0.8 + b * 0.6) * Math.sqrt(lt) * (0.5 + 0.5 * pressure) +
      edge * 0.55 * (0.4 + 0.6 * lt);
    chalk *= smoothstep(0.15, 0.6, dust + 0.2 * pressure);
    chalk = clamp01(chalk * 1.1);
    const boardV = 0.82 + 0.18 * light + 0.06 * (dust - 0.5);
    // cor do giz: a da imagem, dessaturada e clareada
    const lum = luma01(src, p);
    for (let ch = 0; ch < 3; ch++) {
      const col = (src[p + ch] as number) / 255;
      const chalkCol = clamp01(0.45 + 0.55 * (lum + (col - lum) * 0.6));
      const bg = (board[ch] as number) * boardV;
      out[p + ch] = c255((bg + (chalkCol - bg) * chalk) * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Gravação Cruzada: até 4 camadas de hachura (45°, 135°, 0°, 90°) ligadas pela escuridão; tinta sobre papel. */
function applyCrisscross(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const pressure = ctx.num('pressure');
  // espaçamento mínimo de 3 px (v2): abaixo disso a hachura vira xadrez de pixels serrilhado
  const P = sidePx(ctx.num('spacing'), w, h, 3);
  // espaçamento abaixo de ~3 px (prévia pequena): a linha vira o seu TOM médio (sem serrilhado nem mudar o tom)
  const avgK = clamp01((3 - P) / 1.5);
  const side = Math.min(w, h);
  const L = filledLuma(src, w, h);
  const sigL = Math.max(0.6, P * 0.35, side * 0.0015);
  const Ls = blurFast(L, w, h, sigL);
  const { mag } = sobelFast(Ls, w, h);
  const edgeK = Math.max(1, sigL);
  const shift = (pressure - 0.5) * 0.3;
  const thr = [0.85 + shift, 0.62 + shift, 0.42 + shift, 0.22 + shift];
  const ANG = [Math.PI / 4, (3 * Math.PI) / 4, 0, Math.PI / 2];
  const AC = Float64Array.from(ANG, Math.cos);
  const AS = Float64Array.from(ANG, Math.sin);
  const out = new Uint8Array(src.length);
  const n = w * h;
  const paper = [0.96, 0.94, 0.88];
  const ink = [0.12, 0.1, 0.09];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = (i % w) + 0.5;
    const y = (i - (i % w)) / w + 0.5;
    const l = Ls[i] as number;
    let cov = 0;
    for (let k = 0; k < 4; k++) {
      const t = thr[k] as number;
      if (l >= t) break;
      const g = clamp01((t - l) / 0.22); // linha engrossa à medida que escurece
      const c = AC[k] as number;
      const s = AS[k] as number;
      const v = (-x * s + y * c) / P;
      const f = Math.abs(v - Math.round(v)) * P; // distância ao centro da linha (px)
      const halfTrue = P * (0.06 + 0.14 * g);
      const half = Math.max(0.3, halfTrue);
      let lc = clamp01(half + 0.5 - f);
      if (avgK > 0) lc += (clamp01((2 * halfTrue) / P) - lc) * avgK;
      cov = 1 - (1 - cov) * (1 - lc);
    }
    const e = smoothstep(0.08, 0.22, (mag[i] as number) * edgeK);
    cov = 1 - (1 - cov) * (1 - e * 0.85);
    for (let ch = 0; ch < 3; ch++) {
      const col = (src[p + ch] as number) / 255;
      const pa = (paper[ch] as number) * 0.85 + col * 0.15;
      const ik = (ink[ch] as number) * 0.8 + col * 0.2 * 0.5;
      out[p + ch] = c255((pa + (ik - pa) * cov) * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/**
 * Fotocópia (v2): papel branco com o TRAÇO e os escuros. Tinta onde a luz está bem abaixo da média da vizinhança
 * (limiar LOCAL: bordas e detalhes, sem o halo branco de um limiar global) ou abaixo de um limiar absoluto baixo
 * (escuros profundos chapados). A saída é binária com antisserrilhado de ~1 px (o campo é dividido pelo próprio
 * gradiente), seja qual for o ruído da entrada. v3: o toner falhado é só pontinho FINO e raro no preto (a v2 fazia
 * manchas cinza grandes, com cara de camuflagem).
 */
function applyPhotocopy(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const detail = ctx.num('detail');
  const side = Math.min(w, h);
  const seed = ctx.seed;
  const L = filledLuma(src, w, h);
  // pré-borrão mínimo em px: o ruído fino de foto não vira chuvisco em imagem pequena
  const Lf = blurFast(L, w, h, Math.max(0.8, side * 0.0012));
  const local = blurFast(L, w, h, Math.max(2, side * (0.01 + 0.02 * (1 - detail))));
  const tLocal = 0.03 + 0.04 * (1 - detail);
  const absT = 0.2 + 0.1 * detail;
  const n = w * h;
  const V = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const l = Lf[i] as number;
    V[i] = Math.max((local[i] as number) - l - tLocal, (absT - l) * 1.5);
  }
  // toner falhado (v3): pontinhos FINOS e raros (Ø ≈ 0,3 % do menor lado), nunca manchas grandes de camuflagem
  const cell = Math.max(1.5, side * 0.004);
  const rr = Math.max(0.5, cell * 0.3);
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const v = V[i] as number;
    // gradiente do campo (diferenças centrais): a transição tinta/papel ocupa ~1 px
    const gx = (V[x < w - 1 ? i + 1 : i] as number) - (V[x > 0 ? i - 1 : i] as number);
    const gy = (V[y < h - 1 ? i + w : i] as number) - (V[y > 0 ? i - w : i] as number);
    const g = Math.max(1e-5, 0.5 * Math.sqrt(gx * gx + gy * gy));
    let white = clamp01(0.5 - v / g);
    const hsh = hash2(x, y, seed);
    if (white > 0.5) {
      // pontos de toner perdidos no branco
      if (hsh < 0.0015) white *= 0.35;
    } else {
      // falhas no preto chapado: no máximo um pontinho por célula, em ~6 % das células
      const cx = Math.floor(x / cell);
      const cy = Math.floor(y / cell);
      if (hash2(cx, cy, seed + 11) < 0.06) {
        const sx = (cx + 0.4 + 0.2 * hash2(cx, cy, seed + 12)) * cell;
        const sy = (cy + 0.4 + 0.2 * hash2(cx, cy, seed + 13)) * cell;
        const d = Math.hypot(x + 0.5 - sx, y + 0.5 - sy);
        white = Math.max(white, clamp01(rr + 0.5 - d) * (0.2 + 0.1 * hsh));
      }
    }
    writeGray(out, p, 0.08 + 0.88 * white);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/**
 * Recorte: luminância suavizada em `shades` tons × 7 grupos de matiz; cada grupo recebe a cor MÉDIA dos seus pixels
 * (paleta da própria imagem); fronteiras secas e uma sombrinha de papel sobreposto.
 */
function applyCutout(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const shades = Math.max(2, Math.round(ctx.num('shades')));
  const side = Math.min(w, h);
  const n = w * h;
  // cor e luminância suavizadas (ponderadas pelo alfa)
  const sig = Math.max(0.8, side * 0.007);
  const A = alphaPlane(src, w, h);
  const R = new Float32Array(n);
  const G = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const a = A[i] as number;
    R[i] = ((src[p] as number) / 255) * a;
    G[i] = ((src[p + 1] as number) / 255) * a;
    B[i] = ((src[p + 2] as number) / 255) * a;
  }
  const bR = blurFast(R, w, h, sig);
  const bG = blurFast(G, w, h, sig);
  const bB = blurFast(B, w, h, sig);
  const bA = blurFast(A, w, h, sig);
  const L = new Float32Array(n);
  const key = new Int32Array(n);
  let lo = 1;
  let hi = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.max(1e-4, bA[i] as number);
    const r = (bR[i] as number) / a;
    const g = (bG[i] as number) / a;
    const b = (bB[i] as number) / a;
    bR[i] = r;
    bG[i] = g;
    bB[i] = b;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    L[i] = l;
    if ((A[i] as number) > 0.5) {
      if (l < lo) lo = l;
      if (l > hi) hi = l;
    }
  }
  if (hi <= lo) {
    lo = 0;
    hi = 1;
  }
  const HUES = 7;
  const nk = shades * HUES;
  const acc = new Float64Array(nk * 4);
  for (let i = 0; i < n; i++) {
    let r = bR[i] as number;
    let g = bG[i] as number;
    let b = bB[i] as number;
    let li = L[i] as number;
    // v3: traço fino de alto contraste (texto, estaca, boca), que o borrão desbotaria para um cinza que não existe
    // na imagem: o pixel cuja cor ORIGINAL está longe da borrada é agrupado pela cor original
    if ((A[i] as number) > 0.5) {
      const q = i * 4;
      const or = (src[q] as number) / 255;
      const og = (src[q + 1] as number) / 255;
      const ob = (src[q + 2] as number) / 255;
      const ol = 0.299 * or + 0.587 * og + 0.114 * ob;
      const dr = or - r;
      const dg = og - g;
      const db = ob - b;
      if (dr * dr + dg * dg + db * db > 0.25 * 0.25) {
        r = or;
        g = og;
        b = ob;
        li = ol;
      }
    }
    const lv = Math.min(shades - 1, Math.floor(clamp01((li - lo) / (hi - lo)) * shades));
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    let hb = 0;
    if (mx - mn > 0.12) {
      let hue: number;
      if (mx === r) hue = ((g - b) / (mx - mn) + 6) % 6;
      else if (mx === g) hue = (b - r) / (mx - mn) + 2;
      else hue = (r - g) / (mx - mn) + 4;
      hb = 1 + (Math.floor(hue + 0.5) % 6);
    }
    const k = lv * HUES + hb;
    key[i] = k;
    // a cor do grupo é a média dos pixels ORIGINAIS (não dos borrados): só cores que a imagem tem
    const a = A[i] as number;
    const p = i * 4;
    acc[k * 4] = (acc[k * 4] as number) + ((src[p] as number) / 255) * a;
    acc[k * 4 + 1] = (acc[k * 4 + 1] as number) + ((src[p + 1] as number) / 255) * a;
    acc[k * 4 + 2] = (acc[k * 4 + 2] as number) + ((src[p + 2] as number) / 255) * a;
    acc[k * 4 + 3] = (acc[k * 4 + 3] as number) + a;
  }
  const pal = new Float32Array(nk * 3);
  let total = 0;
  for (let k = 0; k < nk; k++) {
    const a = acc[k * 4 + 3] as number;
    total += a;
    const lv = Math.floor(k / HUES);
    const fallback = lo + ((lv + 0.5) / shades) * (hi - lo);
    for (let c = 0; c < 3; c++) pal[k * 3 + c] = a > 1e-6 ? (acc[k * 4 + c] as number) / a : fallback;
  }
  // faixas de TRANSIÇÃO (anel entre dois matizes, que o borrão desbota para um cinza próprio): grupo pequeno
  // (< 1,5 % da área) com cor PARECIDA com a de um grupo grande é fundido nele. Detalhe pequeno de cor distinta
  // (olho, boca) continua.
  const remap = new Int32Array(nk);
  for (let k = 0; k < nk; k++) remap[k] = k;
  const bigMin = total * 0.015;
  for (let k = 0; k < nk; k++) {
    const ak = acc[k * 4 + 3] as number;
    if (ak <= 1e-6 || ak >= bigMin) continue;
    let best = -1;
    let bestD = 0.22 * 0.22;
    for (let j = 0; j < nk; j++) {
      if ((acc[j * 4 + 3] as number) < bigMin) continue;
      const dr = (pal[k * 3] as number) - (pal[j * 3] as number);
      const dg = (pal[k * 3 + 1] as number) - (pal[j * 3 + 1] as number);
      const db = (pal[k * 3 + 2] as number) - (pal[j * 3 + 2] as number);
      const d = dr * dr + dg * dg + db * db;
      if (d < bestD) {
        bestD = d;
        best = j;
      }
    }
    if (best >= 0) remap[k] = best;
  }
  for (let i = 0; i < n; i++) key[i] = remap[key[i] as number] as number;
  // faixa FINA de grupo pequeno (largura < ~2 r px): o pixel cujo grupo quase não aparece nas 8 amostras a r px
  // vira o grupo mais frequente delas (um olho ou uma janela, maiores que r, ficam)
  const rr = Math.max(2, Math.round(side * 0.012));
  const thin = new Int32Array(key);
  const smp = new Int32Array(8);
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const k = key[i] as number;
        if ((acc[k * 4 + 3] as number) >= bigMin) continue;
        let own = 0;
        let m = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const xx = Math.min(w - 1, Math.max(0, x + dx * rr));
            const yy = Math.min(h - 1, Math.max(0, y + dy * rr));
            const kk = key[yy * w + xx] as number;
            if (kk === k) own++;
            smp[m++] = kk;
          }
        if (own > 3) continue;
        let best = k;
        let bestC = 0;
        for (let a = 0; a < 8; a++) {
          const ka = smp[a] as number;
          if (ka === k) continue;
          let c = 0;
          for (let b = 0; b < 8; b++) if (smp[b] === ka) c++;
          if (c > bestC) {
            bestC = c;
            best = ka;
          }
        }
        // só some a faixa de cor INTERMEDIÁRIA (perto da vizinha); um detalhe fino de cor própria (boca) fica
        const dr = (pal[k * 3] as number) - (pal[best * 3] as number);
        const dg = (pal[k * 3 + 1] as number) - (pal[best * 3 + 1] as number);
        const db = (pal[k * 3 + 2] as number) - (pal[best * 3 + 2] as number);
        if (dr * dr + dg * dg + db * db < 0.35 * 0.35) thin[i] = best;
      }
    key.set(thin);
  }
  // sombra do papel de cima: o pixel deslocado (para cima/esquerda) é de um tom MAIS CLARO = borda de recorte
  const off = Math.max(1, Math.round(side * 0.003));
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const k = key[i] as number;
    const j = Math.max(0, y - off) * w + Math.max(0, x - off);
    const kj = key[j] as number;
    const shadow = Math.floor(kj / HUES) > Math.floor(k / HUES) ? 0.82 : 1;
    for (let c = 0; c < 3; c++) out[p + c] = c255((pal[k * 3 + c] as number) * shadow * 255);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Bordas Brilhantes: Sobel da luminância suavizada → contorno neon (matiz da imagem saturado) sobre preto. */
function applyGlowEdges(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const wPx = sidePx(ctx.num('width'), w, h, 0.5);
  const brightness = ctx.num('brightness');
  const side = Math.min(w, h);
  const L = filledLuma(src, w, h);
  const sig = Math.max(0.6, wPx * 0.6);
  const Ls = blurFast(L, w, h, sig);
  const { mag } = sobelFast(Ls, w, h);
  const ae = alphaEdge(src, w, h, sig);
  const n = w * h;
  // normaliza pela borda forte típica da imagem (percentil 97) — adaptativo e independente da resolução
  const ref = Math.max(percentile(mag, 0.97), 0.02 / Math.max(1, sig));
  const e = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = clamp01((mag[i] as number) / ref);
    if (ae) v = Math.max(v, ae[i] as number);
    e[i] = v * v;
  }
  const glow = blurFast(e, w, h, Math.max(1, wPx * 2.5 + side * 0.002));
  // cor: matiz suavizado da própria imagem, saturado
  // a cor neon é lisa: calculada numa cópia reduzida (fator ≈ sigma/2) e ampliada — 3 planos em vez de 4 desfoques
  const colSig = Math.max(1, side * 0.004);
  const fc = Math.max(1, Math.floor(colSig / 2));
  const red = downsampleRgbaPremul(src, w, h, fc);
  const sc = Math.sqrt(Math.max(0.09, colSig * colSig - (fc > 1 ? (fc * fc) / 4 : 0))) / fc;
  const bl = red.planes.map((pl) => gauss3(pl, red.sw, red.sh, sc));
  const [pr, pg, pb, pa] = bl as [Float32Array, Float32Array, Float32Array, Float32Array];
  for (let k = 0; k < pa.length; k++) {
    const a = Math.max(1e-4, pa[k] as number);
    const cr = clamp01((pr[k] as number) / a);
    const cg = clamp01((pg[k] as number) / a);
    const cb = clamp01((pb[k] as number) / a);
    const mx = Math.max(cr, cg, cb);
    const mn = Math.min(cr, cg, cb);
    const span = mx - mn;
    // saturação total do matiz (neon) só onde a imagem tem cor; cinza continua branco
    const sat = smoothstep(0.03, 0.18, span);
    const nr = span > 1e-4 ? (cr - mn) / span : 1;
    const ng = span > 1e-4 ? (cg - mn) / span : 1;
    const nb = span > 1e-4 ? (cb - mn) / span : 1;
    pr[k] = 0.85 + (nr * 0.95 + 0.05 - 0.85) * sat;
    pg[k] = 0.85 + (ng * 0.95 + 0.05 - 0.85) * sat;
    pb[k] = 0.85 + (nb * 0.95 + 0.05 - 0.85) * sat;
  }
  const up = (pl: Float32Array): Float32Array => (fc > 1 ? upsample(pl, red.sw, red.sh, fc, w, h) : pl);
  const nR = up(pr);
  const nG = up(pg);
  const nB = up(pb);
  const out = new Uint8Array(src.length);
  const gain = 0.6 + 1.2 * brightness;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const r = nR[i] as number;
    const g = nG[i] as number;
    const b = nB[i] as number;
    const core = (e[i] as number) * gain;
    const halo = (glow[i] as number) * gain * 0.9;
    const k = core + halo;
    // núcleo mais quente/claro (puxa para branco), halo na cor
    const whiteK = clamp01(core - 0.8) * 0.6;
    out[p] = c255((r * k + whiteK) * 255);
    out[p + 1] = c255((g * k + whiteK) * 255);
    out[p + 2] = c255((b * k + whiteK) * 255);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/**
 * Embalagem Plástica (v2): relevo da luminância suavizada → reflexos brancos de filme plástico + dobras levemente
 * escuras. O campo de altura, a inclinação e a curvatura são calculados numa cópia REDUZIDA (são lisos) e só então
 * ampliados por bilinear: derivar a imagem já ampliada criava a grade/xadrez de 2–3 px. O reflexo entra em
 * "tela" sobre a cor original (não escurece a base; matiz e saturação ficam).
 */
function applyPlasticWrap(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const smooth = ctx.num('smoothness');
  const highlight = ctx.num('highlight');
  const side = Math.min(w, h);
  const L = filledLuma(src, w, h);
  const sigPx = Math.max(1, side * (0.004 + 0.016 * smooth));
  const n = w * h;
  let base = L;
  if (hasTransparency(src)) {
    const A = alphaPlane(src, w, h);
    base = new Float32Array(n);
    for (let i = 0; i < n; i++) base[i] = (L[i] as number) * 0.7 + (A[i] as number) * 0.5;
  }
  // derivadas no tamanho reduzido (fator f ≈ sigma/2), em unidades de px CHEIO
  const f = Math.max(1, Math.min(Math.floor(sigPx / 2), Math.floor(side / 16)));
  const red = f > 1 ? downsample(base, w, h, f) : { p: base, sw: w, sh: h };
  const sw = red.sw;
  const sh = red.sh;
  const Hs = gauss3(red.p, sw, sh, Math.sqrt(Math.max(0.09, sigPx * sigPx - (f > 1 ? (f * f) / 4 : 0))) / f);
  const sgx = new Float32Array(sw * sh);
  const sgy = new Float32Array(sw * sh);
  const slap = new Float32Array(sw * sh);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++) {
      const i = y * sw + x;
      const c = Hs[i] as number;
      const l = Hs[x > 0 ? i - 1 : i] as number;
      const r = Hs[x < sw - 1 ? i + 1 : i] as number;
      const u = Hs[y > 0 ? i - sw : i] as number;
      const d = Hs[y < sh - 1 ? i + sw : i] as number;
      // mesma escala do Sobel (8 × derivada por px) usada no desenho original; por px CHEIO = ÷ f
      sgx[i] = ((r - l) * 4) / f;
      sgy[i] = ((d - u) * 4) / f;
      slap[i] = (l + r + u + d - 4 * c) / (f * f);
    }
  const gx = f > 1 ? upsample(sgx, sw, sh, f, w, h) : sgx;
  const gy = f > 1 ? upsample(sgy, sw, sh, f, w, h) : sgy;
  const lapP = f > 1 ? upsample(slap, sw, sh, f, w, h) : slap;
  const out = new Uint8Array(src.length);
  const bump = sigPx * 6; // inclinação por "sigma" → independente da resolução
  const lx = -0.5;
  const ly = -0.6;
  const lz = 0.62;
  const ln = Math.hypot(lx, ly, lz);
  // meio-vetor entre luz e olho (0, 0, 1)
  let hx = lx / ln;
  let hy = ly / ln;
  let hz = lz / ln + 1;
  const hn = Math.hypot(hx, hy, hz);
  hx /= hn;
  hy /= hn;
  hz /= hn;
  const shin = 28 - 14 * smooth;
  const s2 = sigPx * sigPx;
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const nx = -(gx[i] as number) * bump;
    const ny = -(gy[i] as number) * bump;
    const nl = Math.hypot(nx, ny, 1);
    const ndh = Math.max(0, (nx * hx + ny * hy + hz) / nl);
    const spec = Math.pow(ndh, shin);
    const slope = 1 - 1 / nl; // 0 no plano, →1 na dobra
    const ridge = smoothstep(0.02, 0.12, -(lapP[i] as number) * s2);
    const hl = clamp01(spec * 1.3 + ridge * 0.35 * slope) * (0.25 + 0.75 * highlight);
    // sombra só na dobra e fraca; o filme tira um pouco de contraste (base 0,95)
    const k = 0.95 - clamp01(slope * 1.5) * 0.12;
    for (let c = 0; c < 3; c++) {
      const v = ((src[p + c] as number) / 255) * k;
      out[p + c] = c255((v + (1 - v) * hl) * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Carvão: curva escura e contrastada, esfumada; papel áspero; traços diagonais nas sombras; tinta sobre `paper`. */
function applyCharcoal(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const pressure = ctx.num('pressure');
  const smudgePx = sidePx(ctx.num('smudge'), w, h);
  const [pr, pg, pb] = parseColor(ctx.str('paper'));
  const side = Math.min(w, h);
  const seed = ctx.seed;
  const L = filledLuma(src, w, h);
  const n = w * h;
  const D = new Float32Array(n);
  const lo = 0.22 - 0.15 * pressure;
  const hi = 0.86 - 0.2 * pressure;
  for (let i = 0; i < n; i++) D[i] = 1 - smoothstep(lo, hi, L[i] as number);
  const Ds = blurFast(D, w, h, Math.max(0.5, smudgePx));
  // linhas de definição (DoG) para não virar só borrão
  const g1 = blurFast(L, w, h, Math.max(0.6, side * 0.0015));
  const g2 = blurFast(L, w, h, Math.max(1, side * 0.0035));
  const period = Math.max(1.8, side * 0.007);
  const len = Math.max(8, side * 0.06);
  const toothP = blotPlane(w, h, Math.max(1.5, side * 0.006), seed);
  const out = new Uint8Array(src.length);
  const ink = [0.07, 0.065, 0.06];
  const paper = [pr / 255, pg / 255, pb / 255];
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const d = Ds[i] as number;
    // papel áspero: o carvão pega nos "picos" (ruído grosso + fino)
    const tooth = (toothP[i] as number) * 0.6 + hash2(x, y, seed + 1) * 0.4;
    const st = d > 0.3 ? stroke(x, y, 0.8, -0.6, period, len, (d - 0.3) * 1.5, seed + 3) : 0;
    let dark = d * (0.82 + 0.18 * pressure) + st * 0.25 * d;
    // grão: nos meios-tons o papel aparece entre os grãos
    dark *= 0.72 + 0.28 * smoothstep(0.25, 0.75, tooth + (dark - 0.5) * 0.8);
    const line = smoothstep(0.012, 0.05, (g2[i] as number) - (g1[i] as number));
    dark = clamp01(1 - (1 - dark) * (1 - line * 0.75));
    for (let c = 0; c < 3; c++) {
      const pa = paper[c] as number;
      out[p + c] = c255((pa + ((ink[c] as number) - pa) * dark) * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Xilogravura: `levels` tons; sulcos paralelos (seguindo as formas ou horizontais) de largura ∝ escuridão. */
function applyWoodcut(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const levels = Math.max(2, Math.round(ctx.num('levels')));
  const P = Math.max(1.5, sidePx(ctx.num('lineWidth'), w, h) * 2.6);
  const [ir, ig, ib] = parseColor(ctx.str('ink'));
  const [pr, pg, pb] = parseColor(ctx.str('paper'));
  const grain = ctx.bool('grain');
  const contour = ctx.str('direction') !== 'horizontal';
  const side = Math.min(w, h);
  const seed = ctx.seed;
  const L = filledLuma(src, w, h);
  const Ls = blurFast(L, w, h, Math.max(0.6, side * 0.002));
  const big = contour ? blurFast(L, w, h, Math.max(2, side * 0.025)) : null;
  const g2 = blurFast(L, w, h, Math.max(1, side * 0.0035));
  const ae = alphaEdge(src, w, h, Math.max(0.6, side * 0.0015));
  const n = w * h;
  const out = new Uint8Array(src.length);
  const curveK = side * 0.12; // quanto as curvas de nível entortam os sulcos (em px de deslocamento)
  const gS = Math.max(2, side * 0.01);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const x = i % w;
    const y = (i - x) / w;
    const dRaw = 1 - smoothstep(0.08, 0.92, Ls[i] as number);
    // tons em degraus (corte seco), com os extremos chapados
    const q = Math.round(dRaw * levels) / levels;
    let coord = y + 0.5;
    if (big) coord += (big[i] as number) * curveK;
    let wood = 0;
    if (grain) {
      wood = valueNoise(x / (gS * 12), y / gS, seed) - 0.5;
      coord += wood * P * 0.8;
    }
    const f = Math.abs(coord / P - Math.round(coord / P)) * P; // distância ao centro do sulco (px)
    let inkC: number;
    if (q <= 0) inkC = 0;
    else if (q >= 1) inkC = 1;
    else {
      // tinta = faixa ao redor do centro de largura q·P (o resto foi entalhado)
      const half = (q * P) / 2;
      inkC = clamp01(half + 0.5 - f);
    }
    // contornos entalhados (borda forte = tinta)
    const line = smoothstep(0.02, 0.06, (g2[i] as number) - (Ls[i] as number));
    inkC = Math.max(inkC, line);
    if (ae) inkC = Math.max(inkC, smoothstep(0.3, 0.6, ae[i] as number));
    // falhas de impressão: o papel aparece em pontinhos no preto chapado
    if (grain && inkC > 0.9 && hash2(x, y, seed + 5) < 0.004 + Math.max(0, wood) * 0.02) inkC *= 0.4;
    out[p] = c255(pr + (ir - pr) * inkC);
    out[p + 1] = c255(pg + (ig - pg) * inkC);
    out[p + 2] = c255(pb + (ib - pb) * inkC);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------

export const PP_SKETCH_EFFECTS: readonly ArtisticEffectDef[] = [
  {
    id: 'marker',
    version: 3,
    label: 'Marcador',
    look: 'Cores chapadas de caneta hidrográfica com contorno escuro.',
    category: 'sketch',
    family: F,
    powerpoint: 'Marcador / Marker',
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [num('size', 'Tamanho', 'side', 0.002, 0.03, 0.008, 0.001)],
    apply: applyMarker,
  },
  {
    id: 'pencil-grayscale',
    version: 2,
    label: 'Lápis – Escala de Cinza',
    look: 'Desenho a grafite em tons de cinza sobre papel.',
    category: 'sketch',
    family: F,
    powerpoint: 'Lápis – Escala de Cinza / Pencil Grayscale',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [num('size', 'Tamanho do Lápis', 'side', 0.001, 0.012, 0.003, 0.0005)],
    apply: applyPencilGrayscale,
  },
  {
    id: 'pencil-sketch',
    label: 'Esboço a Lápis',
    look: 'Esboço rápido: traços hachurados seguindo as formas.',
    category: 'sketch',
    family: F,
    powerpoint: 'Esboço a Lápis / Pencil Sketch',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [num('pressure', 'Pressão', 'fraction', 0, 1, 0.5, 0.05)],
    apply: applyPencilSketch,
  },
  {
    id: 'line-drawing',
    version: 2,
    label: 'Desenho de Linha',
    look: 'Só as linhas de contorno, pretas sobre branco.',
    category: 'sketch',
    family: F,
    powerpoint: 'Desenho de Linha / Line Drawing',
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('size', 'Tamanho do Lápis', 'side', 0.0005, 0.006, 0.0015, 0.0005),
      num('detail', 'Detalhe', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: applyLineDrawing,
  },
  {
    id: 'chalk-sketch',
    label: 'Esboço com Giz',
    look: 'Giz claro e colorido riscado sobre fundo escuro.',
    category: 'sketch',
    family: F,
    powerpoint: 'Esboço com Giz / Chalk Sketch',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [num('pressure', 'Pressão', 'fraction', 0, 1, 0.5, 0.05)],
    apply: applyChalkSketch,
  },
  {
    id: 'crisscross-etching',
    version: 2,
    label: 'Gravação Cruzada',
    look: 'Gravura em metal: hachuras cruzadas mais densas no escuro.',
    category: 'sketch',
    family: F,
    powerpoint: 'Gravação Cruzada / Crisscross Etching',
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('pressure', 'Pressão', 'fraction', 0, 1, 0.5, 0.05),
      num('spacing', 'Espaçamento', 'side', 0.003, 0.02, 0.006, 0.001),
    ],
    apply: applyCrisscross,
  },
  {
    id: 'photocopy',
    version: 3,
    label: 'Fotocópia',
    look: 'Xerox: preto e branco duro com toner falhado.',
    category: 'sketch',
    family: F,
    powerpoint: 'Fotocópia / Photocopy',
    cost: 'light',
    seeded: true,
    alpha: 'preserve',
    params: [num('detail', 'Detalhe', 'fraction', 0, 1, 0.5, 0.05)],
    apply: applyPhotocopy,
  },
  {
    id: 'cutout',
    version: 3,
    label: 'Recorte',
    look: 'Colagem de papel recortado em poucos tons.',
    category: 'sketch',
    family: F,
    powerpoint: 'Recorte / Cutout',
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [num('shades', 'Número de Tons', 'count', 2, 8, 4, 1)],
    apply: applyCutout,
  },
  {
    id: 'glow-edges',
    label: 'Bordas Brilhantes',
    look: 'Contornos coloridos brilhando sobre preto.',
    category: 'sketch',
    family: F,
    powerpoint: 'Bordas Brilhantes / Glow Edges',
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('width', 'Largura', 'side', 0.001, 0.01, 0.003, 0.0005),
      num('brightness', 'Brilho', 'fraction', 0, 1, 0.7, 0.05),
    ],
    apply: applyGlowEdges,
  },
  {
    id: 'plastic-wrap',
    version: 2,
    label: 'Embalagem Plástica',
    look: 'Como se embrulhada em filme plástico brilhante.',
    category: 'texture',
    family: F,
    powerpoint: 'Embalagem Plástica / Plastic Wrap',
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('smoothness', 'Suavidade', 'fraction', 0, 1, 0.5, 0.05),
      num('highlight', 'Reflexo', 'fraction', 0, 1, 0.6, 0.05),
    ],
    apply: applyPlasticWrap,
  },
  {
    id: 'charcoal',
    label: 'Carvão',
    look: 'Carvão esfumado: preto aveludado, borrões e papel áspero.',
    category: 'sketch',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('pressure', 'Pressão', 'fraction', 0, 1, 0.6, 0.05),
      num('smudge', 'Esfumado', 'side', 0, 0.02, 0.006, 0.001),
      color('paper', 'Papel', '#EFEBE3'),
    ],
    apply: applyCharcoal,
  },
  {
    id: 'woodcut',
    label: 'Xilogravura',
    look: 'Cordel: tinta preta entalhada em sulcos sobre papel.',
    category: 'sketch',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('levels', 'Níveis', 'count', 2, 4, 2, 1),
      num('lineWidth', 'Largura do Sulco', 'side', 0.001, 0.01, 0.003, 0.0005),
      color('ink', 'Tinta', '#1A1410'),
      color('paper', 'Papel', '#F2E8D0'),
      bool('grain', 'Veio da Madeira', true),
      choice('direction', 'Sulcos', 'contour', [
        ['contour', 'Seguindo as formas'],
        ['horizontal', 'Horizontais'],
      ]),
    ],
    apply: applyWoodcut,
  },
];
