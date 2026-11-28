/**
 * Cor em **CIELAB** para as ferramentas de imagem (Remover Plano de Fundo, Cor Transparente com tolerância — M1,
 * docs/F7_DESENHO.md §14). PURO (sem DOM/Node): roda no Worker e nos testes.
 *
 * sRGB (8 bits, gama do sRGB) → linear (tabela de 256) → XYZ (D65, matriz do sRGB) → Lab (f(t) por TABELA com
 * interpolação linear: o `Math.cbrt` por pixel era o grosso dos 707 ms da sonda ingênua numa imagem de 2500×2496).
 * Distância = ΔE76 (euclidiana no Lab): a tolerância "12" é uma diferença de cor que se nota lado a lado.
 *
 * Para caber na memória do Worker (6,2 milhões de pixels numa imagem de 2500×2496), o Lab de cada pixel fica
 * QUANTIZADO em 3 bytes (`L·2,55`, `a+128`, `b+128`): erro ≤ 0,75 ΔE (medido: 0,72 no pior de 20 mil cores
 * sorteadas — `test/image-tools-pixels.test.ts`), desprezível contra tolerâncias ≥ 2.
 */

const LIN = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Branco D65 (o do sRGB). */
const XN = 0.95047;
const YN = 1;
const ZN = 1.08883;
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;

const F_STEPS = 4096;
/** f(t) do Lab em `F_STEPS + 2` pontos de t ∈ [0, 1] (o último repete para a interpolação na borda). */
const F_TABLE = new Float32Array(F_STEPS + 2);
for (let i = 0; i <= F_STEPS + 1; i++) {
  const t = Math.min(1, i / F_STEPS);
  F_TABLE[i] = t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}

/** f(t) do Lab por tabela (t fora de [0, 1] é preso — no sRGB nunca passa de 1,0001). */
function f(t: number): number {
  const x = (t <= 0 ? 0 : t >= 1 ? 1 : t) * F_STEPS;
  const i = x | 0;
  const a = F_TABLE[i] as number;
  return a + ((F_TABLE[i + 1] as number) - a) * (x - i);
}

/** f(t) exato (referência dos testes). */
function fExact(t: number): number {
  return t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116;
}

export interface Lab {
  L: number;
  a: number;
  b: number;
}

/** sRGB 8 bits → Lab (exato, sem tabela de f — referência e casos pontuais como a cor escolhida). */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = LIN[r & 255] as number;
  const G = LIN[g & 255] as number;
  const B = LIN[b & 255] as number;
  const fx = fExact((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN);
  const fy = fExact((0.2126729 * R + 0.7151522 * G + 0.072175 * B) / YN);
  const fz = fExact((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN);
  return { L: 116 * fy - 16, a: 500 * (fx - fy), b: 200 * (fy - fz) };
}

/**
 * sRGB 8 bits → Lab com a TABELA de f(t) (a mesma do Lab da imagem inteira): para os laços quentes (a borda da
 * segmentação) — sem os 3 `Math.cbrt` por pixel. Escreve em `out` (sem alocar).
 */
export function rgbToLabFast(r: number, g: number, b: number, out: Lab): Lab {
  const R = LIN[r & 255] as number;
  const G = LIN[g & 255] as number;
  const B = LIN[b & 255] as number;
  const fx = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN);
  const fy = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B);
  const fz = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN);
  out.L = 116 * fy - 16;
  out.a = 500 * (fx - fy);
  out.b = 200 * (fy - fz);
  return out;
}

/** ΔE76 entre duas cores Lab. */
export function deltaE(p: Lab, q: Lab): number {
  return Math.hypot(p.L - q.L, p.a - q.a, p.b - q.b);
}

/** Escala do L quantizado (`L8 = L·2,55`). */
export const L_SCALE = 2.55;
/** Peso do L quantizado na distância ao quadrado: (ΔL8 / 2,55)² = ΔL8² · `L_WEIGHT`. */
export const L_WEIGHT = 1 / (L_SCALE * L_SCALE);

/**
 * Lab QUANTIZADO de todos os pixels RGBA (`out` com 3 bytes por pixel: L·2,55, a+128, b+128). O alfa não entra
 * (quem chama decide o que fazer com os transparentes).
 */
export function labImage(rgba: Uint8Array | Uint8ClampedArray, n: number, out = new Uint8Array(n * 3)): Uint8Array {
  labImageRow(rgba, 0, n, out, colorCache());
  return out;
}

/**
 * Memória das cores já convertidas (tabela de espalhamento de 64 mil entradas; a mais nova fica na posição): um
 * desenho tem poucas cores e cada uma aparece em milhares de pixels — sem ela, o Lab da imagem de 2500 × 2496 era
 * calculado pixel a pixel. ~260 KB.
 */
interface ColorCache {
  keys: Int32Array;
  vals: Uint8Array;
}

const CACHE_BITS = 16;

function colorCache(): ColorCache {
  return { keys: new Int32Array(1 << CACHE_BITS).fill(-1), vals: new Uint8Array(3 << CACHE_BITS) };
}

/**
 * Lab SUAVIZADO (média 3×3, borda replicada) guardado como a SOMA das 9 amostras quantizadas (0..2295, 2 bytes por
 * canal): o ruído cai ~3× e a precisão sobe (a média de 9 arredondamentos). Calculado por linhas com uma janela de 3
 * linhas de Lab — o Lab da imagem inteira nunca fica na memória. Distância nestas unidades: ΔE² · 81.
 */
export function labSmooth(rgba: Uint8Array | Uint8ClampedArray, w: number, h: number): Uint16Array {
  const out = new Uint16Array(w * h * 3);
  const rows = [new Uint8Array(w * 3), new Uint8Array(w * 3), new Uint8Array(w * 3)];
  /** Somas horizontais (3 vizinhos) de cada linha da janela. */
  const hs = [new Uint16Array(w * 3), new Uint16Array(w * 3), new Uint16Array(w * 3)];
  const cache = colorCache();
  const rowLab = (y: number, lab: Uint8Array, hsum: Uint16Array): void => {
    const yy = y < 0 ? 0 : y >= h ? h - 1 : y;
    labImageRow(rgba, yy * w, w, lab, cache);
    for (let x = 0; x < w; x++) {
      const l = (x > 0 ? x - 1 : 0) * 3;
      const r = (x < w - 1 ? x + 1 : w - 1) * 3;
      const c = x * 3;
      hsum[c] = (lab[l] as number) + (lab[c] as number) + (lab[r] as number);
      hsum[c + 1] = (lab[l + 1] as number) + (lab[c + 1] as number) + (lab[r + 1] as number);
      hsum[c + 2] = (lab[l + 2] as number) + (lab[c + 2] as number) + (lab[r + 2] as number);
    }
  };
  rowLab(-1, rows[0] as Uint8Array, hs[0] as Uint16Array);
  rowLab(0, rows[1] as Uint8Array, hs[1] as Uint16Array);
  for (let y = 0; y < h; y++) {
    rowLab(y + 1, rows[(y + 2) % 3] as Uint8Array, hs[(y + 2) % 3] as Uint16Array);
    const a = hs[y % 3] as Uint16Array;
    const b = hs[(y + 1) % 3] as Uint16Array;
    const c = hs[(y + 2) % 3] as Uint16Array;
    const o = y * w * 3;
    for (let k = 0; k < w * 3; k++) out[o + k] = (a[k] as number) + (b[k] as number) + (c[k] as number);
  }
  return out;
}

/** Lab quantizado de `w` pixels a partir do pixel `start`. */
function labImageRow(
  rgba: Uint8Array | Uint8ClampedArray,
  start: number,
  w: number,
  out: Uint8Array,
  cache: ColorCache,
): void {
  // memo do último pixel (o vizinho repete a cor na maior parte de um desenho) e a tabela das cores já vistas
  const keys = cache.keys;
  const vals = cache.vals;
  let last = -1;
  let lL = 0;
  let la = 0;
  let lb = 0;
  for (let x = 0, i = start * 4, o = 0; x < w; x++, i += 4, o += 3) {
    const key = ((rgba[i] as number) << 16) | ((rgba[i + 1] as number) << 8) | (rgba[i + 2] as number);
    if (key !== last) {
      last = key;
      const slot = Math.imul(key, 0x9e3779b1) >>> (32 - CACHE_BITS);
      if (keys[slot] === key) {
        lL = vals[slot * 3] as number;
        la = vals[slot * 3 + 1] as number;
        lb = vals[slot * 3 + 2] as number;
        out[o] = lL;
        out[o + 1] = la;
        out[o + 2] = lb;
        continue;
      }
      const R = LIN[rgba[i] as number] as number;
      const G = LIN[rgba[i + 1] as number] as number;
      const B = LIN[rgba[i + 2] as number] as number;
      const fx = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN);
      const fy = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B);
      const fz = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN);
      const L = (116 * fy - 16) * L_SCALE;
      const A = 500 * (fx - fy) + 128;
      const Bb = 200 * (fy - fz) + 128;
      lL = L <= 0 ? 0 : L >= 255 ? 255 : (L + 0.5) | 0;
      la = A <= 0 ? 0 : A >= 255 ? 255 : (A + 0.5) | 0;
      lb = Bb <= 0 ? 0 : Bb >= 255 ? 255 : (Bb + 0.5) | 0;
      keys[slot] = key;
      vals[slot * 3] = lL;
      vals[slot * 3 + 1] = la;
      vals[slot * 3 + 2] = lb;
    }
    out[o] = lL;
    out[o + 1] = la;
    out[o + 2] = lb;
  }
}

/** Lab (contínuo) → as unidades do Lab quantizado (sem arredondar). */
export function labToUnits(c: Lab): [number, number, number] {
  return [c.L * L_SCALE, c.a + 128, c.b + 128];
}

/** Unidades quantizadas → Lab. */
export function unitsToLab(L8: number, a8: number, b8: number): Lab {
  return { L: L8 / L_SCALE, a: a8 - 128, b: b8 - 128 };
}
