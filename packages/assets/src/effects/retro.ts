/**
 * Família `retro` — RETRÔ, DIGITAL E VISÕES (13 novos).
 * DONO: tarefa "Efeitos — família retro" (docs/EFEITOS_ARTISTICOS.md §5). Kernels entregues em 27/10/2026.
 *
 * Regras comuns (docs/EFEITOS_ARTISTICOS.md §1.3): puro (sem Node/DOM); todo tamanho é fração do menor lado; padrões
 * periódicos (linhas de varredura, máscara RGB, retícula) que ficariam menores que ~2 px viram a sua MÉDIA (a prévia
 * pequena tem o mesmo tom da imagem grande, sem moiré); ruído só por `hash2`/`valueNoise`/`createRng` com semente;
 * ruído de média zero (não muda o tom médio).
 */
import {
  alphaPlane,
  clamp01,
  clamp255,
  createRng,
  hasTransparency,
  hash2,
  hslToRgb,
  lerp,
  newImage,
  parseColor,
  sampleBilinear,
  smoothstep,
  valueNoise,
} from './kit.ts';
import { bool, choice, color, num, type ArtisticEffectDef, type EffectContext } from './types.ts';

const F = 'retro' as const;

// ---------------------------------------------------------------------------
// Ajudantes privados da família
// ---------------------------------------------------------------------------

type Rgb = readonly [number, number, number];

const hex = (list: string): Rgb[] =>
  list
    .trim()
    .split(/\s+/)
    .map((h) => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)] as const);

/** Paletas fixas de consoles/computadores antigos (valores públicos, de domínio comum). */
const PALETTES: Readonly<Record<string, Rgb[]>> = {
  'pico-8': hex(
    '000000 1D2B53 7E2553 008751 AB5236 5F574F C2C3C7 FFF1E8 FF004D FFA300 FFEC27 00E436 29ADFF 83769C FF77A8 FFCCAA',
  ),
  nes: hex(
    `7C7C7C 0000FC 0000BC 4428BC 940084 A80020 A81000 881400 503000 007800 006800 005800 004058 000000
     BCBCBC 0078F8 0058F8 6844FC D800CC E40058 F83800 E45C10 AC7C00 00B800 00A800 00A844 008888
     F8F8F8 3CBCFC 6888FC 9878F8 F878F8 F85898 F87858 FCA044 F8B800 B8F818 58D854 58F898 00E8D8 787878
     FCFCFC A4E4FC B8B8F8 D8B8F8 F8B8F8 F8A4C0 F0D0B0 FCE0A8 F8D878 D8F878 B8F8B8 B8F8D8 00FCFC F8D8F8`,
  ),
  'sweetie-16': hex(
    '1A1C2C 5D275D B13E53 EF7D57 FFCD75 A7F070 38B764 257179 29366F 3B5DC9 41A6F6 73EFF7 F4F4F4 94B0C2 566C86 333C57',
  ),
  'endesga-32': hex(
    `BE4A2F D77643 EAD4AA E4A672 B86F50 733E39 3E2731 A22633 E43B44 F77622 FEAE34 FEE761 63C74D 3E8948 265C42 193C3E
     124E89 0099DB 2CE8F5 FFFFFF C0CBDC 8B9BB4 5A6988 3A4466 262B44 181425 FF0044 68386C B55088 F6757A E8B796 C28569`,
  ),
  cga: hex(
    '000000 0000AA 00AA00 00AAAA AA0000 AA00AA AA5500 AAAAAA 555555 5555FF 55FF55 55FFFF FF5555 FF55FF FFFF55 FFFFFF',
  ),
};

const GAME_BOY: Readonly<Record<string, Rgb[]>> = {
  dmg: hex('0F380F 306230 8BAC0F 9BBC0F'),
  pocket: hex('1F1F1A 4D5040 8D917A C5CAA4'),
  light: hex('062A3A 1A6A6A 45B5A3 A2F2D8'),
};

/** Distância perceptual ("redmean") ao quadrado entre cores 0..255. */
function colorDist(r: number, g: number, b: number, c: Rgb): number {
  const rm = (r + c[0]) * 0.5;
  const dr = r - c[0];
  const dg = g - c[1];
  const db = b - c[2];
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
}

function nearest(r: number, g: number, b: number, pal: readonly Rgb[]): Rgb {
  let best = pal[0]!;
  let bd = Infinity;
  for (const c of pal) {
    const d = colorDist(r, g, b, c);
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}

/** Matriz de Bayer `n × n` (n potência de 2) normalizada em [0, 1). */
function bayer(n: number): Float32Array {
  let m = [0];
  let size = 1;
  while (size < n) {
    const next = new Array<number>(size * 2 * size * 2);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const v = m[y * size + x]! * 4;
        next[y * size * 2 + x] = v;
        next[y * size * 2 + x + size] = v + 2;
        next[(y + size) * size * 2 + x] = v + 3;
        next[(y + size) * size * 2 + x + size] = v + 1;
      }
    m = next;
    size *= 2;
  }
  const out = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = (m[i]! + 0.5) / (n * n);
  return out;
}
const BAYER8 = bayer(8);
const BAYER4 = bayer(4);

/** Fração do menor lado → px, com mínimo. */
const side = (ctx: EffectContext, key: string, min = 0): number => Math.max(min, ctx.num(key) * ctx.minSide);

/**
 * Quanto um padrão periódico de período `periodPx` aparece: 0 abaixo de ~1,6 px (vira a média), 1 a partir de 3 px.
 * Mantém a prévia pequena com o mesmo tom da imagem grande e evita moiré.
 */
const patternVisibility = (periodPx: number): number => smoothstep(1.6, 3, periodPx);

interface Cells {
  cw: number;
  ch: number;
  /** Índice da célula de cada coluna / linha. */
  xi: Int32Array;
  yi: Int32Array;
  /** Média da cor (alfa reto, ponderada pelo alfa) e cobertura (0..1) por célula. */
  r: Float32Array;
  g: Float32Array;
  b: Float32Array;
  a: Float32Array;
}

/** Média por área (ponderada pelo alfa) em células de `cell` px (fracionário: a grade tem o mesmo desenho em qualquer tamanho). */
function cellAverage(src: Uint8Array, w: number, h: number, cell: number): Cells {
  const cw = Math.max(1, Math.ceil(w / cell - 1e-9));
  const ch = Math.max(1, Math.ceil(h / cell - 1e-9));
  const xi = new Int32Array(w);
  const yi = new Int32Array(h);
  for (let x = 0; x < w; x++) xi[x] = Math.min(cw - 1, Math.floor(x / cell));
  for (let y = 0; y < h; y++) yi[y] = Math.min(ch - 1, Math.floor(y / cell));
  const n = cw * ch;
  const sr = new Float64Array(n);
  const sg = new Float64Array(n);
  const sb = new Float64Array(n);
  const sa = new Float64Array(n);
  const cnt = new Float64Array(n);
  for (let y = 0, p = 0; y < h; y++) {
    const row = yi[y]! * cw;
    for (let x = 0; x < w; x++, p += 4) {
      const c = row + xi[x]!;
      const al = src[p + 3]!;
      sr[c]! += src[p]! * al;
      sg[c]! += src[p + 1]! * al;
      sb[c]! += src[p + 2]! * al;
      sa[c]! += al;
      cnt[c]! += 1;
    }
  }
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  const a = new Float32Array(n);
  for (let c = 0; c < n; c++) {
    const al = sa[c]!;
    if (al > 0) {
      r[c] = sr[c]! / al;
      g[c] = sg[c]! / al;
      b[c] = sb[c]! / al;
    }
    a[c] = cnt[c]! > 0 ? al / 255 / cnt[c]! : 0;
  }
  return { cw, ch, xi, yi, r, g, b, a };
}

// --- Paleta da PRÓPRIA imagem em espaço perceptual (OKLab) — polimento 28/10 (Pôster v2, Pixel Art v2) ---------

/** sRGB 0..255 → linear (tabela). */
const SRGB_TO_LIN = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const c = i / 255;
    t[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  return t;
})();

const linToSrgb255 = (c: number): number =>
  clamp255((c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255);

/** sRGB (0..255, fracionário) → OKLab (L 0..1). */
function toOklab(r: number, g: number, b: number): [number, number, number] {
  const lin = (v: number): number => {
    const i = v <= 0 ? 0 : v >= 255 ? 255 : v;
    const f = i | 0;
    const t = i - f;
    return f >= 255 ? SRGB_TO_LIN[255]! : SRGB_TO_LIN[f]! + (SRGB_TO_LIN[f + 1]! - SRGB_TO_LIN[f]!) * t;
  };
  const lr = lin(r);
  const lg = lin(g);
  const lb = lin(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromOklab(L: number, A: number, B: number): Rgb {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    linToSrgb255(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linToSrgb255(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linToSrgb255(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/**
 * Espaço da paleta v3 (28/10, Pôster v3 / Pixel Art v3): OKLab com os eixos de cor (a, b) multiplicados por
 * `CHROMA_SCALE`. Em OKLab puro a luminosidade domina o corte e a distância: cores de destaque escuras ou de pouca
 * área (azul-marinho, roxo, vermelho, verde da folhagem) caíam num neutro do mesmo L. Com a croma pesada, mudar de
 * matiz conta tanto quanto mudar de faixa de luz — o que se espera de um cartaz.
 */
const CHROMA_SCALE = 2.5;
/** Peso extra das células coloridas na escolha da paleta: `cobertura × (1 + CHROMA_WEIGHT × croma OKLab)`. */
const CHROMA_WEIGHT = 6;

function toPalSpace(r: number, g: number, b: number, cs: number): [number, number, number] {
  const [L, A, B] = toOklab(r, g, b);
  return [L, A * cs, B * cs];
}

/**
 * Paleta de `colors` cores tirada das CÉLULAS da imagem (média por área), em OKLab com a croma escalada por `cs`:
 * corte pela caixa de maior erro quadrático no eixo de maior variância (peso de célula `cobertura × (1 + cw ×
 * croma)`), + as cores de destaque de `hueAccents` (só com `cw > 0`), + 3 passes de k-médias. Determinístico. As
 * cores em `lab` ficam NO ESPAÇO ESCALADO (consultas usam `toPalSpace(…, cs)`); `rgb` já volta para sRGB.
 */
function chromaPalette(
  cells: Cells,
  colors: number,
  cs: number,
  cw: number,
  ink?: readonly [number, number, number],
): { lab: Float32Array; rgb: Rgb[] } {
  const idx: number[] = [];
  for (let c = 0; c < cells.a.length; c++) if (cells.a[c]! >= 0.5) idx.push(c);
  if (idx.length === 0) return { lab: new Float32Array([0, 0, 0]), rgb: [[0, 0, 0]] };
  const m = idx.length;
  const P = new Float32Array(m * 3);
  const wt = new Float32Array(m);
  for (let k = 0; k < m; k++) {
    const c = idx[k]!;
    const [L, A, B] = toOklab(cells.r[c]!, cells.g[c]!, cells.b[c]!);
    P[k * 3] = L;
    P[k * 3 + 1] = A * cs;
    P[k * 3 + 2] = B * cs;
    wt[k] = cw > 0 ? cells.a[c]! * (1 + cw * Math.hypot(A, B)) : cells.a[c]!;
  }
  type Box = { items: Int32Array; sse: number; axis: number; mean: number };
  const makeBox = (items: Int32Array): Box => {
    let sw = 0;
    const s1 = [0, 0, 0];
    const s2 = [0, 0, 0];
    for (const i of items) {
      const q = wt[i]!;
      sw += q;
      for (let a = 0; a < 3; a++) {
        const v = P[i * 3 + a]!;
        s1[a]! += v * q;
        s2[a]! += v * v * q;
      }
    }
    let axis = 0;
    let best = -1;
    let sse = 0;
    for (let a = 0; a < 3; a++) {
      const varA = sw > 0 ? s2[a]! - (s1[a]! * s1[a]!) / sw : 0;
      sse += varA;
      if (varA > best) {
        best = varA;
        axis = a;
      }
    }
    return { items, sse, axis, mean: sw > 0 ? s1[axis]! / sw : 0 };
  };
  const all = new Int32Array(m);
  for (let k = 0; k < m; k++) all[k] = k;
  const boxes: Box[] = [makeBox(all)];
  while (boxes.length < colors) {
    let bi = -1;
    let bs = 1e-9;
    for (let i = 0; i < boxes.length; i++)
      if (boxes[i]!.items.length > 1 && boxes[i]!.sse > bs) {
        bs = boxes[i]!.sse;
        bi = i;
      }
    if (bi < 0) break;
    const box = boxes[bi]!;
    let nl = 0;
    for (const i of box.items) if (P[i * 3 + box.axis]! < box.mean) nl++;
    if (nl === 0 || nl === box.items.length) break;
    const left = new Int32Array(nl);
    const right = new Int32Array(box.items.length - nl);
    let li = 0;
    let ri = 0;
    for (const i of box.items)
      if (P[i * 3 + box.axis]! < box.mean) left[li++] = i;
      else right[ri++] = i;
    boxes.splice(bi, 1, makeBox(left), makeBox(right));
  }
  const K = boxes.length;
  let lab = new Float32Array(K * 3);
  const boxWeight = new Float64Array(K);
  boxes.forEach((box, k) => {
    let sw = 0;
    for (const i of box.items) {
      const q = wt[i]!;
      sw += q;
      lab[k * 3]! += P[i * 3]! * q;
      lab[k * 3 + 1]! += P[i * 3 + 1]! * q;
      lab[k * 3 + 2]! += P[i * 3 + 2]! * q;
    }
    for (let a = 0; a < 3; a++) lab[k * 3 + a]! /= sw;
    boxWeight[k] = sw;
  });
  if (cs > 1) {
    // até 1/3 da paleta vira destaque; os destaques ENTRAM NO LUGAR das caixas de menor peso (o total não muda)
    const extra = hueAccents(P, wt, m, lab, K, cs).slice(0, Math.min(6, Math.floor(colors / 3)) * 3);
    // tinta: traço fino escuro (texto, contorno) some na média das células — entra se for bem mais escuro que tudo
    if (ink && K >= 3 + extra.length / 3) {
      let minL = Infinity;
      for (let k = 0; k < K; k++) minL = Math.min(minL, lab[k * 3]!);
      for (let k = 0; k < extra.length; k += 3) minL = Math.min(minL, extra[k]!);
      if (ink[0] < minL - 0.15) extra.push(ink[0], ink[1] * cs, ink[2] * cs);
    }
    const nx = extra.length / 3;
    if (nx > 0) {
      const order = Array.from({ length: K }, (_, k) => k).sort((x, y) => boxWeight[y]! - boxWeight[x]! || x - y);
      const keep = order.slice(0, K - nx).sort((x, y) => x - y);
      const next = new Float32Array(K * 3);
      keep.forEach((k, j) => next.set(lab.subarray(k * 3, k * 3 + 3), j * 3));
      next.set(extra, keep.length * 3);
      lab = next;
    }
  }
  // k-médias (Lloyd), poucos passes: as cores vão para o centro das regiões reais
  const acc = new Float64Array(K * 4);
  for (let it = 0; it < 3; it++) {
    acc.fill(0);
    for (let i = 0; i < m; i++) {
      const k = nearestLab(lab, K, P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
      const q = wt[i]!;
      acc[k * 4]! += P[i * 3]! * q;
      acc[k * 4 + 1]! += P[i * 3 + 1]! * q;
      acc[k * 4 + 2]! += P[i * 3 + 2]! * q;
      acc[k * 4 + 3]! += q;
    }
    for (let k = 0; k < K; k++)
      if (acc[k * 4 + 3]! > 0) for (let a = 0; a < 3; a++) lab[k * 3 + a] = acc[k * 4 + a]! / acc[k * 4 + 3]!;
  }
  const rgb: Rgb[] = [];
  for (let k = 0; k < K; k++) rgb.push(fromOklab(lab[k * 3]!, lab[k * 3 + 1]! / cs, lab[k * 3 + 2]! / cs));
  return { lab, rgb };
}

/**
 * Cores de destaque garantidas: agrupa as células coloridas (croma OKLab > 0,03) em 12 faixas de matiz de 30°; cada
 * faixa com ≥ 0,4% do peso total que não tenha nenhuma cor da paleta com matiz a < 22° ganha a sua cor média (até 6,
 * as de maior peso primeiro). Assim uma mancha pequena de roxo, vermelho ou azul não some num neutro. `P` e `lab`
 * estão no espaço escalado por `cs`. Devolve as cores novas (L, a·cs, b·cs) em sequência.
 */
function hueAccents(P: Float32Array, wt: Float32Array, m: number, lab: Float32Array, K: number, cs: number): number[] {
  const BINS = 12;
  const acc = new Float64Array(BINS * 4);
  let total = 0;
  for (let i = 0; i < m; i++) {
    const q = wt[i]!;
    total += q;
    const A = P[i * 3 + 1]! / cs;
    const B = P[i * 3 + 2]! / cs;
    if (Math.hypot(A, B) <= 0.03) continue;
    const hue = Math.atan2(B, A) + Math.PI;
    const bin = Math.min(BINS - 1, Math.floor((hue / (2 * Math.PI)) * BINS));
    acc[bin * 4]! += P[i * 3]! * q;
    acc[bin * 4 + 1]! += P[i * 3 + 1]! * q;
    acc[bin * 4 + 2]! += P[i * 3 + 2]! * q;
    acc[bin * 4 + 3]! += q;
  }
  const cand: { q: number; L: number; A: number; B: number }[] = [];
  for (let bin = 0; bin < BINS; bin++) {
    const q = acc[bin * 4 + 3]!;
    if (q < total * 0.004) continue;
    cand.push({ q, L: acc[bin * 4]! / q, A: acc[bin * 4 + 1]! / q, B: acc[bin * 4 + 2]! / q });
  }
  cand.sort((x, y) => y.q - x.q);
  const out: number[] = [];
  const covered = (A: number, B: number): boolean => {
    const h = Math.atan2(B, A);
    const near = (a: number, b: number): boolean => {
      if (Math.hypot(a, b) / cs <= 0.02) return false;
      const d = Math.abs(Math.atan2(b, a) - h);
      return Math.min(d, 2 * Math.PI - d) < (22 * Math.PI) / 180;
    };
    for (let k = 0; k < K; k++) if (near(lab[k * 3 + 1]!, lab[k * 3 + 2]!)) return true;
    for (let k = 0; k < out.length; k += 3) if (near(out[k + 1]!, out[k + 2]!)) return true;
    return false;
  };
  for (const c of cand) {
    if (out.length >= 18) break;
    if (!covered(c.A, c.B)) out.push(c.L, c.A, c.B);
  }
  return out;
}

/** Índice da cor OKLab mais próxima (distância euclidiana). */
function nearestLab(lab: Float32Array, K: number, L: number, A: number, B: number): number {
  let best = 0;
  let bd = Infinity;
  for (let k = 0; k < K; k++) {
    const dl = L - lab[k * 3]!;
    const da = A - lab[k * 3 + 1]!;
    const db = B - lab[k * 3 + 2]!;
    const d = dl * dl + da * da + db * db;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/**
 * Índice da paleta OKLab para cada pixel (planos 0..255), com tabela preguiçosa de 6 bits por canal (64³): o custo
 * por pixel vira uma consulta. O desvio de até 2 níveis por canal só mexe na fronteira entre faixas (invisível).
 */
function labIndices(
  lab: Float32Array,
  K: number,
  r: Float32Array,
  g: Float32Array,
  b: Float32Array,
  cs = 1,
): Uint8Array {
  const table = new Uint8Array(64 * 64 * 64).fill(255);
  const out = new Uint8Array(r.length);
  for (let i = 0; i < r.length; i++) {
    const rv = r[i]!;
    const gv = g[i]!;
    const bv = b[i]!;
    const ri = rv <= 0 ? 0 : rv >= 255 ? 63 : (rv * 0.25) | 0;
    const gi = gv <= 0 ? 0 : gv >= 255 ? 63 : (gv * 0.25) | 0;
    const bi = bv <= 0 ? 0 : bv >= 255 ? 63 : (bv * 0.25) | 0;
    const key = (ri << 12) | (gi << 6) | bi;
    let k = table[key]!;
    if (k === 255) {
      const [L, A, B] = toPalSpace(ri * 4 + 1.5, gi * 4 + 1.5, bi * 4 + 1.5, cs);
      k = nearestLab(lab, K, L, A, B);
      table[key] = k;
    }
    out[i] = k;
  }
  return out;
}

/** Amplia uma grade de células (RGBA por célula, `Uint8Array` cw×ch×4) para o tamanho cheio por vizinho mais próximo. */
function expandCells(cellRgba: Uint8Array, cells: Cells, w: number, h: number): Uint8Array {
  const out = newImage(w, h);
  for (let y = 0, p = 0; y < h; y++) {
    const row = cells.yi[y]! * cells.cw;
    for (let x = 0; x < w; x++, p += 4) {
      const c = (row + cells.xi[x]!) * 4;
      out[p] = cellRgba[c]!;
      out[p + 1] = cellRgba[c + 1]!;
      out[p + 2] = cellRgba[c + 2]!;
      out[p + 3] = cellRgba[c + 3]!;
    }
  }
  return out;
}

/** Passe vertical de caixa percorrendo LINHAS (amigável ao cache; bordas replicadas). */
function boxCol(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  const k = 1 / (2 * r + 1);
  const acc = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    let a = (r + 1) * src[x]!;
    for (let j = 0; j < r; j++) a += src[Math.min(j, h - 1) * w + x]!;
    acc[x] = a;
  }
  for (let y = 0; y < h; y++) {
    const add = Math.min(y + r, h - 1) * w;
    const sub = Math.max(y - r - 1, 0) * w;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const a = acc[x]! + src[add + x]! - src[sub + x]!;
      acc[x] = a;
      dst[row + x] = a * k;
    }
  }
}

/** Raios das 3 caixas que aproximam um gaussiano (Kovesi). */
function gaussBoxes(sigma: number): number[] {
  const wIdeal = Math.sqrt(4 * sigma * sigma + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const m = Math.round((12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4));
  return [0, 1, 2].map((i) => Math.max(0, Math.round(((i < m ? wl : wl + 2) - 1) / 2)));
}

/** Média por área em blocos de `k × k` px. */
function downsample(plane: Float32Array, w: number, h: number, k: number): { d: Float32Array; sw: number; sh: number } {
  const sw = Math.ceil(w / k);
  const sh = Math.ceil(h / k);
  const d = new Float32Array(sw * sh);
  const xi = new Int32Array(w);
  for (let x = 0; x < w; x++) xi[x] = Math.floor(x / k);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / k) * sw;
    const off = y * w;
    for (let x = 0; x < w; x++) {
      const j = row + xi[x]!;
      d[j] = d[j]! + plane[off + x]!;
    }
  }
  for (let cy = 0; cy < sh; cy++) {
    const ch = Math.min(k, h - cy * k);
    for (let cx = 0; cx < sw; cx++) {
      const j = cy * sw + cx;
      d[j] = d[j]! / (ch * Math.min(k, w - cx * k));
    }
  }
  return { d, sw, sh };
}

/** Ampliação bilinear (separável) de um plano reduzido por `k` de volta a `w × h`. */
function upsample(small: Float32Array, sw: number, sh: number, w: number, h: number, k: number): Float32Array {
  const x0 = new Int32Array(w);
  const x1 = new Int32Array(w);
  const tx = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const f = Math.min(sw - 1, Math.max(0, (x + 0.5) / k - 0.5));
    x0[x] = Math.floor(f);
    x1[x] = Math.min(sw - 1, x0[x]! + 1);
    tx[x] = f - x0[x]!;
  }
  // 1º: cada linha reduzida ampliada na horizontal (w × sh)
  const wide = new Float32Array(w * sh);
  for (let sy = 0; sy < sh; sy++) {
    const so = sy * sw;
    const wo = sy * w;
    for (let x = 0; x < w; x++) {
      const a = small[so + x0[x]!]!;
      wide[wo + x] = a + (small[so + x1[x]!]! - a) * tx[x]!;
    }
  }
  // 2º: mistura vertical entre duas linhas largas
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = Math.min(sh - 1, Math.max(0, (y + 0.5) / k - 0.5));
    const y0 = Math.floor(f);
    const r0 = y0 * w;
    const r1 = Math.min(sh - 1, y0 + 1) * w;
    const ty = f - y0;
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const a = wide[r0 + x]!;
      out[row + x] = a + (wide[r1 + x]! - a) * ty;
    }
  }
  return out;
}

/**
 * Desfoque gaussiano RÁPIDO de um plano (3 caixas, passe vertical por linhas). Sigma grande roda numa cópia reduzida
 * (o desfoque largo não tem detalhe a perder) e volta por bilinear — mantém os leves dentro de ~120 ms/MP.
 */
function fastBlur(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  if (sigma < 0.3 || w < 2 || h < 2) return plane.slice();
  if (sigma > 3) {
    const k = Math.max(2, Math.floor(sigma / 2));
    const { d, sw, sh } = downsample(plane, w, h, k);
    if (sw >= 2 && sh >= 2) return upsample(fastBlur(d, sw, sh, sigma / k), sw, sh, w, h, k);
  }
  const out = plane.slice();
  const tmp = new Float32Array(plane.length);
  for (const r of gaussBoxes(sigma)) {
    if (r < 1) continue;
    boxRow(out, tmp, w, h, r);
    boxCol(tmp, out, w, h, r);
  }
  return out;
}

/** Desfoque de plano ponderado pelo alfa (sem puxar o preto dos transparentes). */
function blurWeighted(plane: Float32Array, alpha: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const n = w * h;
  if (sigma < 0.3) return plane.slice();
  const pa = new Float32Array(n);
  for (let i = 0; i < n; i++) pa[i] = plane[i]! * alpha[i]!;
  const bp = fastBlur(pa, w, h, sigma);
  const ba = fastBlur(alpha, w, h, sigma);
  for (let i = 0; i < n; i++) bp[i] = ba[i]! > 1e-5 ? bp[i]! / ba[i]! : plane[i]!;
  return bp;
}

/** Desfoque RGBA ponderado pelo alfa (rápido): devolve os planos R, G, B (0..255, alfa reto) e A (0..1). */
function blurRgbaPlanes(
  src: Uint8Array,
  w: number,
  h: number,
  sigma: number,
): { r: Float32Array; g: Float32Array; b: Float32Array; a: Float32Array } {
  const n = w * h;
  let r: Float32Array = new Float32Array(n);
  let g: Float32Array = new Float32Array(n);
  let b: Float32Array = new Float32Array(n);
  let a: Float32Array = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = src[p + 3]! / 255;
    a[i] = al;
    r[i] = src[p]! * al;
    g[i] = src[p + 1]! * al;
    b[i] = src[p + 2]! * al;
  }
  if (sigma >= 0.3) {
    r = fastBlur(r, w, h, sigma);
    g = fastBlur(g, w, h, sigma);
    b = fastBlur(b, w, h, sigma);
    a = fastBlur(a, w, h, sigma);
  }
  for (let i = 0; i < n; i++) {
    const al = a[i]!;
    if (al > 1e-5) {
      r[i] = r[i]! / al;
      g[i] = g[i]! / al;
      b[i] = b[i]! / al;
    } else {
      r[i] = 0;
      g[i] = 0;
      b[i] = 0;
    }
  }
  return { r, g, b, a };
}

/** Magnitude do Sobel 3×3 (bordas replicadas), sem fechamentos por pixel. */
function sobelMag(pl: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const rm = Math.max(0, y - 1) * w;
    const r0 = y * w;
    const rp = Math.min(h - 1, y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x < w - 1 ? x + 1 : w - 1;
      const tl = pl[rm + xm]!;
      const t = pl[rm + x]!;
      const tr = pl[rm + xp]!;
      const l = pl[r0 + xm]!;
      const r = pl[r0 + xp]!;
      const bl = pl[rp + xm]!;
      const b = pl[rp + x]!;
      const br = pl[rp + xp]!;
      const sx = tr + 2 * r + br - tl - 2 * l - bl;
      const sy = bl + 2 * b + br - tl - 2 * t - tr;
      out[r0 + x] = Math.sqrt(sx * sx + sy * sy);
    }
  }
  return out;
}

/** Faixa robusta (percentis) de um plano 0..1 sobre os pixels visíveis: [baixo, alto]. */
function robustRange(plane: Float32Array, alpha: Float32Array, lo: number, hi: number): [number, number] {
  const hist = new Float64Array(256);
  let total = 0;
  for (let i = 0; i < plane.length; i++) {
    const a = alpha[i]!;
    if (a <= 0) continue;
    const t = (plane[i]! * 255 + 0.5) | 0;
    const k = t > 255 ? 255 : t < 0 ? 0 : t;
    hist[k] = hist[k]! + a;
    total += a;
  }
  if (total <= 0) return [0, 1];
  const pick = (q: number): number => {
    let acc = 0;
    for (let k = 0; k < 256; k++) {
      acc += hist[k]!;
      if (acc >= q * total) return k / 255;
    }
    return 1;
  };
  const a = pick(lo);
  const b = pick(hi);
  return b - a < 0.08 ? [Math.max(0, (a + b) / 2 - 0.04), Math.min(1, (a + b) / 2 + 0.04)] : [a, b];
}

/** Tabela de 256 cores a partir de paradas [posição 0..1, cor]. */
function gradientLut(stops: readonly (readonly [number, string])[]): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  const cols = stops.map(([t, c]) => [t, parseColor(c)] as const);
  for (let i = 0; i < 256; i++) {
    const t = i / 255;
    let k = 0;
    while (k < cols.length - 2 && t > cols[k + 1]![0]) k++;
    const [t0, c0] = cols[k]!;
    const [t1, c1] = cols[k + 1]!;
    const u = clamp01((t - t0) / (t1 - t0 || 1));
    for (let c = 0; c < 3; c++) lut[i * 3 + c] = clamp255(lerp(c0[c]!, c1[c]!, u));
  }
  return lut;
}

const THERMAL_LUTS: Readonly<Record<string, Uint8Array>> = {
  iron: gradientLut([
    [0, '#00000A'],
    [0.15, '#1F0A5C'],
    [0.32, '#7A0E8C'],
    [0.5, '#C8263C'],
    [0.66, '#F0661A'],
    [0.82, '#FCC22A'],
    [1, '#FFFFE8'],
  ]),
  rainbow: gradientLut([
    [0, '#000033'],
    [0.14, '#0018C8'],
    [0.3, '#00A0F0'],
    [0.46, '#00D060'],
    [0.62, '#E8E800'],
    [0.8, '#FF6000'],
    [0.93, '#FF0000'],
    [1, '#FFFFFF'],
  ]),
  'white-hot': gradientLut([
    [0, '#050505'],
    [0.7, '#B8B8B8'],
    [1, '#FFFFFF'],
  ]),
};

/** Fator de "scanline" em [0..1] de média `mean` com perfil cosseno; desaparece (vira média) se o período < 2 px. */
function scanFactor(pos: number, period: number, depth: number, vis: number): number {
  const ph = pos / period;
  const wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * (ph - Math.floor(ph)));
  // média de (1 − depth·(1 − wave)) = 1 − depth/2
  const exact = 1 - depth * (1 - wave);
  return lerp(1 - depth / 2, exact, vis);
}

// ---------------------------------------------------------------------------
// Kernels
// ---------------------------------------------------------------------------

function applyPixelArt(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const cell = side(ctx, 'cell', 1);
  const cells = cellAverage(src, w, h, cell);
  const n = cells.cw * cells.ch;
  // pequeno realce de contraste e saturação antes de quantizar: sprites têm cores vivas
  for (let c = 0; c < n; c++) {
    const r = cells.r[c]!;
    const g = cells.g[c]!;
    const b = cells.b[c]!;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    cells.r[c] = Math.min(255, Math.max(0, l + (r - l) * 1.18 + (l - 128) * 0.08));
    cells.g[c] = Math.min(255, Math.max(0, l + (g - l) * 1.18 + (l - 128) * 0.08));
    cells.b[c] = Math.min(255, Math.max(0, l + (b - l) * 1.18 + (l - 128) * 0.08));
  }
  const name = ctx.str('palette');
  // automática (v2, 28/10): paleta OKLab (corte + k-médias) e cor mais próxima em OKLab — a v1 (corte mediano em
  // RGB) juntava tons médios vizinhos (pele virava o creme do halo do sol)
  const auto = name === 'auto' ? chromaPalette(cells, ctx.num('colors'), CHROMA_SCALE, CHROMA_WEIGHT) : undefined;
  const pal = auto ? auto.rgb : (PALETTES[name] ?? PALETTES['pico-8']!);
  const opaque = new Uint8Array(n);
  for (let c = 0; c < n; c++) opaque[c] = cells.a[c]! >= 0.5 ? 1 : 0;
  const outline = ctx.bool('outline');
  // tons do contorno: a cor mais escura da paleta
  let darkest = pal[0]!;
  for (const c of pal) if (c[0] + c[1] + c[2] < darkest[0] + darkest[1] + darkest[2]) darkest = c;
  const cache = new Map<number, Rgb>();
  const grid = new Uint8Array(n * 4);
  for (let cy = 0; cy < cells.ch; cy++)
    for (let cx = 0; cx < cells.cw; cx++) {
      const c = cy * cells.cw + cx;
      if (!opaque[c]) continue;
      let col: Rgb;
      const edge =
        outline &&
        (cx === 0 ||
          cy === 0 ||
          cx === cells.cw - 1 ||
          cy === cells.ch - 1 ||
          !opaque[c - 1] ||
          !opaque[c + 1] ||
          !opaque[c - cells.cw] ||
          !opaque[c + cells.cw]);
      // contorno só onde a figura toca o transparente (imagem opaca não ganha moldura)
      const touchesTransparent =
        edge &&
        ((cx > 0 && !opaque[c - 1]) ||
          (cx < cells.cw - 1 && !opaque[c + 1]) ||
          (cy > 0 && !opaque[c - cells.cw]) ||
          (cy < cells.ch - 1 && !opaque[c + cells.cw]));
      if (touchesTransparent) col = darkest;
      else {
        const r = Math.round(cells.r[c]!);
        const g = Math.round(cells.g[c]!);
        const b = Math.round(cells.b[c]!);
        const key = (r << 16) | (g << 8) | b;
        col =
          cache.get(key) ??
          (auto ? pal[nearestLab(auto.lab, pal.length, ...toPalSpace(r, g, b, CHROMA_SCALE))]! : nearest(r, g, b, pal));
        cache.set(key, col);
      }
      grid[c * 4] = col[0];
      grid[c * 4 + 1] = col[1];
      grid[c * 4 + 2] = col[2];
      grid[c * 4 + 3] = 255;
    }
  return expandCells(grid, cells, w, h);
}

function applyDither8bit(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const cell = side(ctx, 'cell', 1);
  const cells = cellAverage(src, w, h, cell);
  const levels = ctx.num('levels');
  const mode = ctx.str('palette');
  const grid = new Uint8Array(cells.cw * cells.ch * 4);
  const L = levels - 1;
  const cga = PALETTES['cga']!;
  for (let cy = 0; cy < cells.ch; cy++)
    for (let cx = 0; cx < cells.cw; cx++) {
      const c = cy * cells.cw + cx;
      const t = BAYER8[(cy & 7) * 8 + (cx & 7)]!;
      const r = cells.r[c]! / 255;
      const g = cells.g[c]! / 255;
      const b = cells.b[c]! / 255;
      let o: Rgb;
      if (mode === 'mono') {
        const v = Math.min(L, Math.floor((0.299 * r + 0.587 * g + 0.114 * b) * L + t)) / L;
        o = [v * 255, v * 255, v * 255];
      } else if (mode === 'cga') {
        const s = (t - 0.5) * 0.42 * 255;
        o = nearest(cells.r[c]! + s, cells.g[c]! + s, cells.b[c]! + s, cga);
      } else {
        o = [
          (Math.min(L, Math.floor(r * L + t)) / L) * 255,
          (Math.min(L, Math.floor(g * L + t)) / L) * 255,
          (Math.min(L, Math.floor(b * L + t)) / L) * 255,
        ];
      }
      grid[c * 4] = clamp255(o[0]);
      grid[c * 4 + 1] = clamp255(o[1]);
      grid[c * 4 + 2] = clamp255(o[2]);
      grid[c * 4 + 3] = 255;
    }
  return expandCells(grid, cells, w, h);
}

function applyGameBoy(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const cell = side(ctx, 'cell', 1);
  const cells = cellAverage(src, w, h, cell);
  const n = cells.cw * cells.ch;
  const lum = new Float32Array(n);
  for (let c = 0; c < n; c++) lum[c] = (0.299 * cells.r[c]! + 0.587 * cells.g[c]! + 0.114 * cells.b[c]!) / 255;
  // normaliza a faixa (2 %–98 %) para usar os 4 tons; o contraste estica em volta do meio
  const [lo, hi] = robustRange(lum, cells.a, 0.02, 0.98);
  const k = 1 + ctx.num('contrast') * 1.0;
  const pal = GAME_BOY[ctx.str('palette')] ?? GAME_BOY['dmg']!;
  const dither = ctx.bool('dither');
  const grid = new Uint8Array(n * 4);
  for (let cy = 0; cy < cells.ch; cy++)
    for (let cx = 0; cx < cells.cw; cx++) {
      const c = cy * cells.cw + cx;
      const v = clamp01(((lum[c]! - lo) / (hi - lo) - 0.5) * k + 0.5);
      const t = dither ? BAYER4[(cy & 3) * 4 + (cx & 3)]! : 0.5;
      const q = Math.min(3, Math.max(0, Math.floor(v * 3 + t)));
      const col = pal[q]!;
      grid[c * 4] = col[0];
      grid[c * 4 + 1] = col[1];
      grid[c * 4 + 2] = col[2];
      grid[c * 4 + 3] = 255;
    }
  const out = expandCells(grid, cells, w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  // grade do LCD: linha fina mais escura entre os pixels (só quando o pixel tem ≥ 3 px)
  const vis = smoothstep(2.5, 5, cell) * 0.16;
  if (vis > 0) {
    const gapX = new Float32Array(w);
    const gapY = new Float32Array(h);
    for (let x = 0; x < w; x++) gapX[x] = x > 0 && cells.xi[x] !== cells.xi[x - 1] ? 1 : 0;
    for (let y = 0; y < h; y++) gapY[y] = y > 0 && cells.yi[y] !== cells.yi[y - 1] ? 1 : 0;
    const d = pal[0]!;
    for (let y = 0, p = 0; y < h; y++)
      for (let x = 0; x < w; x++, p += 4) {
        const g = Math.max(gapX[x]!, gapY[y]!) * vis;
        if (g > 0) {
          oc[p] = lerp(out[p]!, d[0], g);
          oc[p + 1] = lerp(out[p + 1]!, d[1], g);
          oc[p + 2] = lerp(out[p + 2]!, d[2], g);
        }
      }
  }
  return out;
}

function applyCrt(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const s = ctx.minSide;
  const k = ctx.num('curvature') * 0.22;
  const opaqueImage = !hasTransparency(src);
  const img = k > 0 ? newImage(w, h) : src.slice();
  const edgeSoft = Math.max(1, s * 0.004);
  const bezel = new Float32Array(w * h).fill(1);
  const halfW = w * 0.5;
  const halfH = h * 0.5;
  const nxs = new Float32Array(w);
  for (let x = 0; x < w; x++) nxs[x] = ((x + 0.5) / w) * 2 - 1;
  if (k > 0)
    for (let y = 0; y < h; y++) {
      const ny = ((y + 0.5) / h) * 2 - 1;
      const ny2 = ny * ny;
      for (let x = 0; x < w; x++) {
        const nx = nxs[x]!;
        const ux = nx * (1 + k * ny2);
        const uy = ny * (1 + k * nx * nx);
        const i = y * w + x;
        // distância (px) até a borda da tela curva → máscara suave (a moldura)
        const m = clamp01(Math.min((1 - Math.abs(ux)) * halfW, (1 - Math.abs(uy)) * halfH) / edgeSoft);
        bezel[i] = m;
        if (m > 0) sampleBilinear(src, w, h, (ux + 1) * halfW, (uy + 1) * halfH, img, i * 4);
      }
    }
  const glowAmt = ctx.num('glow');
  const glow = glowAmt > 0 ? blurRgbaPlanes(img, w, h, s * 0.012) : null;
  const period = Math.max(0.5, ctx.num('lineSpacing') * s);
  const lineVis = patternVisibility(period);
  // perfil da linha por LINHA da imagem: 0 no centro do feixe, 1 no vão (a média vira 0,5 quando some)
  const gap = new Float32Array(h);
  const ny2s = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const ph = (y + 0.5) / period;
    const wave = 0.5 + 0.5 * Math.cos(2 * Math.PI * (ph - Math.floor(ph)));
    gap[y] = lerp(0.5, 1 - wave, lineVis);
    const ny = ((y + 0.5) / h) * 2 - 1;
    ny2s[y] = ny * ny;
  }
  // máscara de abertura: trios verticais R G B por COLUNA
  const phos = Math.max(1, period * 0.5);
  const maskVis = patternVisibility(phos * 3) * ctx.num('mask');
  const off = 1 - 0.4 * maskVis;
  const mr = new Float32Array(w);
  const mg = new Float32Array(w);
  const mb = new Float32Array(w);
  const nx2s = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const ph = Math.floor((x + 0.5) / phos) % 3;
    mr[x] = ph === 0 ? 1 : off;
    mg[x] = ph === 1 ? 1 : off;
    mb[x] = ph === 2 ? 1 : off;
    nx2s[x] = nxs[x]! * nxs[x]!;
  }
  // compensa o escurecimento médio das linhas e da máscara
  const comp = 1.3 / (1 - 0.4 * maskVis * (2 / 3));
  const vigK = 0.22 * (0.4 + k * 3);
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  for (let y = 0, i = 0; y < h; y++) {
    const gp = gap[y]!;
    const ny2 = ny2s[y]!;
    for (let x = 0; x < w; x++, i++) {
      const p = i * 4;
      const m = bezel[i]!;
      let r = img[p]! / 255;
      let g = img[p + 1]! / 255;
      let b = img[p + 2]! / 255;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      // linha de varredura: o feixe claro "engorda" (escurece menos nos claros)
      const sc = (1 - 0.72 * (1 - 0.45 * l) * gp) * comp * (1 - vigK * (nx2s[x]! + ny2));
      r *= sc * mr[x]!;
      g *= sc * mg[x]!;
      b *= sc * mb[x]!;
      if (glow) {
        const ga = glowAmt * 0.7 * glow.a[i]!;
        r = 1 - (1 - Math.min(1, r)) * (1 - (glow.r[i]! / 255) * ga);
        g = 1 - (1 - Math.min(1, g)) * (1 - (glow.g[i]! / 255) * ga);
        b = 1 - (1 - Math.min(1, b)) * (1 - (glow.b[i]! / 255) * ga);
      }
      if (opaqueImage) {
        // fora da tela = moldura preta dentro do quadro
        oc[p] = r * m * 255;
        oc[p + 1] = g * m * 255;
        oc[p + 2] = b * m * 255;
        out[p + 3] = 255;
      } else {
        oc[p] = r * 255;
        oc[p + 1] = g * 255;
        oc[p + 2] = b * 255;
        oc[p + 3] = img[p + 3]! * m;
      }
    }
  }
  return out;
}

/** Desfoque horizontal (caixa de raio r, bordas replicadas) de um plano. */
function boxRow(src: Float32Array, dst: Float32Array, w: number, h: number, r: number): void {
  if (r < 1) {
    dst.set(src);
    return;
  }
  const k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const first = src[row]!;
    const last = src[row + w - 1]!;
    let acc = (r + 1) * first;
    for (let j = 0; j < r; j++) acc += src[row + Math.min(j, w - 1)]!;
    let x = 0;
    const e1 = Math.min(w, r + 1);
    for (; x < e1; x++) {
      acc += (x + r < w ? src[row + x + r]! : last) - first;
      dst[row + x] = acc * k;
    }
    const e2 = w - r;
    for (; x < e2; x++) {
      acc += src[row + x + r]! - src[row + x - r - 1]!;
      dst[row + x] = acc * k;
    }
    for (; x < w; x++) {
      acc += last - src[row + x - r - 1]!;
      dst[row + x] = acc * k;
    }
  }
}

function applyVhs(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const s = ctx.minSide;
  const seed = ctx.seed;
  const n = w * h;
  const noise = ctx.num('noise');
  const tracking = ctx.num('tracking');
  const rng = createRng(seed * 7919 + 17);
  // deslocamento horizontal de cada linha: tremor leve + faixa de falha de trilha no pé + faixa solta no meio
  const offs = new Float32Array(h);
  const trackNoise = new Float32Array(h);
  const footK = clamp01(tracking * 2.4);
  const bandH = 0.05 + 0.07 * tracking;
  const midY = rng.range(0.15, 0.75);
  const midH = rng.range(0.012, 0.03);
  const midDir = rng.next() < 0.5 ? -1 : 1;
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    let o = (valueNoise(v * 70, 0.5, seed) - 0.5) * s * 0.005 * (0.3 + tracking);
    const foot = smoothstep(1 - bandH, 1 - bandH * 0.55, v) * footK;
    if (foot > 0) {
      o += (valueNoise(v * 160, 3.5, seed + 1) - 0.2) * s * 0.08 * foot;
      trackNoise[y] = foot;
    }
    const mid = tracking > 0.15 ? Math.max(0, 1 - Math.abs(v - midY) / midH) : 0;
    if (mid > 0) {
      o += midDir * s * 0.03 * tracking * smoothstep(0, 0.5, mid);
      trackNoise[y] = Math.max(trackNoise[y]!, mid * tracking);
    }
    offs[y] = o;
  }
  // YIQ pré-multiplicado + alfa, amostrado com o deslocamento da linha
  const Y = new Float32Array(n);
  const I = new Float32Array(n);
  const Q = new Float32Array(n);
  const A = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const o = offs[y]!;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(w - 1, Math.max(0, x - o));
      const x0 = Math.floor(fx);
      const x1 = Math.min(w - 1, x0 + 1);
      const t = fx - x0;
      const p0 = (y * w + x0) * 4;
      const p1 = (y * w + x1) * 4;
      const a0 = (src[p0 + 3]! / 255) * (1 - t);
      const a1 = (src[p1 + 3]! / 255) * t;
      const r = (src[p0]! * a0 + src[p1]! * a1) / 255;
      const g = (src[p0 + 1]! * a0 + src[p1 + 1]! * a1) / 255;
      const b = (src[p0 + 2]! * a0 + src[p1 + 2]! * a1) / 255;
      const i = y * w + x;
      Y[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      I[i] = 0.596 * r - 0.274 * g - 0.322 * b;
      Q[i] = 0.211 * r - 0.523 * g + 0.312 * b;
      A[i] = a0 + a1;
    }
  }
  const tmp = new Float32Array(n);
  const tmp2 = new Float32Array(n);
  // luma amolecida (a fita tem pouca resolução horizontal); croma bem borrada e deslocada (vazamento)
  const ry = Math.round(s * 0.0018);
  const rc = Math.round(ctx.num('bleed') * s * 1.4);
  const blurInto = (pl: Float32Array, r: number): Float32Array => {
    boxRow(pl, tmp, w, h, r);
    boxRow(tmp, tmp2, w, h, r);
    return tmp2.slice();
  };
  const bY = blurInto(Y, ry);
  const bAy = blurInto(A, ry);
  const bI = blurInto(I, rc);
  const bQ = blurInto(Q, rc);
  const bAc = blurInto(A, rc);
  const shift = Math.round(ctx.num('bleed') * s);
  const grain = Math.max(1, s * 0.0025);
  const cg = Math.max(1, s * 0.008);
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  for (let y = 0; y < h; y++) {
    const tn = trackNoise[y]!;
    const gy = Math.floor(y / grain);
    // brilho de cada linha oscila um pouco; linha de interferência solta (rara), clara
    const rowJit = (hash2(gy, 77, seed) - 0.5) * noise * 0.05;
    const streakRow = hash2(Math.floor((y / h) * 300), 1, seed) < noise * 0.03 ? 1 : 0;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const ay = bAy[i]!;
      const yy = ay > 1e-5 ? bY[i]! / ay : Y[i]!;
      const ic = y * w + Math.max(0, x - shift);
      const ac = bAc[ic]!;
      const ii = ac > 1e-5 ? bI[ic]! / ac : 0;
      const qq = ac > 1e-5 ? bQ[ic]! / ac : 0;
      // ruído: grão alongado na horizontal (média zero) + manchas de cor + chuvisco na faixa de trilha
      const gn = hash2(Math.floor(x / (grain * 4)), gy, seed) - 0.5;
      let lum = yy * 0.88 + 0.06 + gn * noise * 0.2 + rowJit;
      if (tn > 0) {
        const sn = hash2(Math.floor(x / grain), gy, seed + 9);
        lum = lerp(lum, sn > 0.55 ? 0.95 : 0.25 + sn * 0.6, tn * 0.75);
      }
      if (streakRow) lum += Math.max(0, valueNoise(x / (s * 0.04), y, seed + 3) - 0.4) * noise * 1.4;
      const cn = (hash2(Math.floor(x / (cg * 3)), Math.floor(y / cg), seed + 5) - 0.5) * noise * 0.06;
      const iv = ii * 1.35 + 0.015 + cn;
      const qv = qq * 1.35 + 0.025 - cn * 0.5;
      const p = i * 4;
      oc[p] = (lum + 0.956 * iv + 0.621 * qv) * 255;
      oc[p + 1] = (lum - 0.272 * iv - 0.647 * qv) * 255;
      oc[p + 2] = (lum - 1.106 * iv + 1.703 * qv) * 255;
      out[p + 3] = 255;
    }
  }
  return out;
}

function applyGlitch(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const s = ctx.minSide;
  const rng = createRng(ctx.seed * 104729 + 7);
  const intensity = ctx.num('intensity');
  const blocks = ctx.num('blocks');
  const split = ctx.num('rgbSplit') * s;
  // faixas de altura aleatória (frações da altura)
  const weights: number[] = [];
  let tot = 0;
  for (let k = 0; k < blocks; k++) {
    const v = 0.2 + rng.next() ** 2 * 1.8;
    weights.push(v);
    tot += v;
  }
  const cuts: number[] = [0];
  let acc = 0;
  for (const v of weights) {
    acc += v;
    cuts.push(acc / tot);
  }
  type Band = { dx: number; split: number; swap: number; dark: number };
  const bands: Band[] = weights.map(() => {
    const active = rng.next() < 0.3 + 0.55 * intensity;
    const dx = active ? Math.round(rng.range(-1, 1) * w * 0.14 * intensity) : 0;
    const sp = Math.round(rng.next() < 0.5 + 0.3 * intensity ? split * rng.range(0.6, 2.2) : split * 0.3);
    const swap = rng.next() < intensity * 0.22 ? 1 + rng.int(2) : 0;
    const dark = rng.next() < intensity * 0.15 ? rng.range(0.15, 0.4) : 0;
    return { dx, split: sp, swap, dark };
  });
  const rowBand = new Int32Array(h);
  for (let y = 0, b = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    while (b < bands.length - 1 && v > cuts[b + 1]!) b++;
    rowBand[y] = b;
  }
  // blocos corrompidos (grade de ~0,045 do lado): copiados de outro lugar — tabela por bloco
  const bs = Math.max(2, s * 0.045);
  const nbx = Math.ceil(w / bs);
  const nby = Math.ceil(h / bs);
  const bseed = ctx.seed * 31 + 5;
  const bdx = new Int32Array(nbx * nby);
  const bdy = new Int32Array(nbx * nby);
  const bon = new Uint8Array(nbx * nby);
  for (let by = 0; by < nby; by++)
    for (let bx = 0; bx < nbx; bx++) {
      const c = by * nbx + bx;
      if (hash2(bx, by, bseed) < intensity * 0.05) {
        bon[c] = 1;
        bdx[c] = Math.round((hash2(bx, by, bseed + 1) - 0.5) * w * 0.3);
        bdy[c] = Math.round((hash2(bx, by, bseed + 2) - 0.5) * bs * 4);
      }
    }
  const bxOf = new Int32Array(w);
  for (let x = 0; x < w; x++) bxOf[x] = Math.min(nbx - 1, Math.floor(x / bs));
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  const wrap = (x: number): number => (x >= 0 ? (x < w ? x : x % w) : (x % w) + w) % w;
  for (let y = 0; y < h; y++) {
    const band = bands[rowBand[y]!]!;
    const brow = Math.min(nby - 1, Math.floor(y / bs)) * nbx;
    for (let x = 0; x < w; x++) {
      let sx = x - band.dx;
      let sy = y;
      const c = brow + bxOf[x]!;
      if (bon[c]) {
        sx += bdx[c]!;
        sy = Math.min(h - 1, Math.max(0, y + bdy[c]!));
      }
      const row = sy * w;
      const pr = (row + wrap(sx + band.split)) * 4;
      const pg = (row + wrap(sx)) * 4;
      const pb = (row + wrap(sx - band.split)) * 4;
      const ar = src[pr + 3]!;
      const ag = src[pg + 3]!;
      const ab = src[pb + 3]!;
      const a = ar > ag ? (ar > ab ? ar : ab) : ag > ab ? ag : ab;
      if (a === 0) continue;
      // cada canal vem da sua amostra (a borda da figura ganha franja vermelha/azul)
      let r = (src[pr]! * ar) / a;
      let g = (src[pg + 1]! * ag) / a;
      let b = (src[pb + 2]! * ab) / a;
      if (band.swap === 1) [r, g, b] = [g, b, r];
      else if (band.swap === 2) [r, g, b] = [b, r, g];
      if (band.dark > 0) {
        r *= 1 - band.dark;
        g *= 1 - band.dark;
        b = b * (1 - band.dark) + 255 * band.dark * 0.5;
      }
      const p = (y * w + x) * 4;
      oc[p] = r;
      oc[p + 1] = g;
      oc[p + 2] = b;
      out[p + 3] = a;
    }
  }
  return out;
}

function applyHalftone(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const cell = side(ctx, 'cell', 0.5);
  const base = (ctx.num('angle') * Math.PI) / 180;
  const mono = ctx.str('mode') === 'mono';
  // tinta lida numa grade REDUZIDA (passo ~ meia célula), desfocada ~ meia célula: o centro de cada ponto
  const k = Math.max(1, Math.floor(cell / 2));
  const n = w * h;
  const pr = new Float32Array(n);
  const pg = new Float32Array(n);
  const pb = new Float32Array(n);
  const pa = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = src[p + 3]! / 255;
    pa[i] = al;
    pr[i] = (src[p]! / 255) * al;
    pg[i] = (src[p + 1]! / 255) * al;
    pb[i] = (src[p + 2]! / 255) * al;
  }
  const sig = (cell * 0.42) / k;
  const small = (pl: Float32Array): Float32Array => {
    const d = k > 1 ? downsample(pl, w, h, k).d : pl;
    const sw0 = Math.ceil(w / k);
    const sh0 = Math.ceil(h / k);
    return fastBlur(d, sw0, sh0, sig);
  };
  const sw = Math.ceil(w / k);
  const sh = Math.ceil(h / k);
  const sr = small(pr);
  const sg = small(pg);
  const sb = small(pb);
  const sa = small(pa);
  const ns = sw * sh;
  const nInk = mono ? 1 : 4;
  const inks = Array.from({ length: nInk }, () => new Float32Array(ns));
  for (let i = 0; i < ns; i++) {
    const al = sa[i]!;
    if (al <= 1e-5) continue;
    const r = sr[i]! / al;
    const g = sg[i]! / al;
    const b = sb[i]! / al;
    if (mono) {
      inks[0]![i] = clamp01(1 - (0.299 * r + 0.587 * g + 0.114 * b));
      continue;
    }
    const c = 1 - r;
    const m = 1 - g;
    const yv = 1 - b;
    const kk = Math.min(c, m, yv) * 0.7;
    const d = 1 - kk || 1;
    inks[0]![i] = clamp01((c - kk) / d);
    inks[1]![i] = clamp01((m - kk) / d);
    inks[2]![i] = clamp01((yv - kk) / d);
    inks[3]![i] = kk;
  }
  // ângulos clássicos relativos ao preto (K = `angle`): C −30°, M +30°, Y −45°
  const angles = mono ? [base] : [base - Math.PI / 6, base + Math.PI / 6, base - Math.PI / 4, base];
  const cs = angles.map((a) => Math.cos(a));
  const ss = angles.map((a) => Math.sin(a));
  const vis = smoothstep(2, 4.5, cell);
  const inv = 1 / cell;
  const kInv = 1 / k;
  const invPi = 1 / Math.PI;
  const cover = new Float32Array(4);
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  const paper = [250, 247, 238] as const;
  const at = (px: number, py: number): number => {
    const xi = Math.min(sw - 1, Math.max(0, Math.floor(px * kInv)));
    const yi = Math.min(sh - 1, Math.max(0, Math.floor(py * kInv)));
    return yi * sw + xi;
  };
  // a tinta do centro só é relida quando o pixel muda de célula (vizinhos quase sempre dividem a mesma)
  const lastU = new Float64Array(4).fill(NaN);
  const lastV = new Float64Array(4);
  const lastT = new Float64Array(4);
  const colIdx = new Int32Array(w);
  for (let x = 0; x < w; x++) colIdx[x] = Math.min(sw - 1, Math.floor((x + 0.5) * kInv));
  for (let y = 0; y < h; y++) {
    const cy = y + 0.5;
    const rowIdx = Math.min(sh - 1, Math.floor(cy * kInv)) * sw;
    lastU.fill(NaN);
    for (let x = 0; x < w; x++) {
      const cx = x + 0.5;
      const here = rowIdx + colIdx[x]!;
      for (let s = 0; s < nInk; s++) {
        const ink = inks[s]!;
        const flat = ink[here]!;
        if (vis <= 0) {
          cover[s] = flat;
          continue;
        }
        const c = cs[s]!;
        const sn = ss[s]!;
        const u = (cx * c + cy * sn) * inv;
        const v = (cy * c - cx * sn) * inv;
        const cu = Math.floor(u) + 0.5;
        const cv = Math.floor(v) + 0.5;
        let t: number;
        if (cu === lastU[s] && cv === lastV[s]) t = lastT[s]!;
        else {
          // centro da célula de volta às coordenadas da imagem
          t = ink[at((cu * c - cv * sn) * cell, (cu * sn + cv * c) * cell)]!;
          lastU[s] = cu;
          lastV[s] = cv;
          lastT[s] = t;
        }
        let cov = 0;
        if (t > 0) {
          const rad = Math.sqrt(t * invPi) * 1.02;
          const du = u - cu;
          const dv = v - cv;
          cov = (rad - Math.sqrt(du * du + dv * dv)) * cell + 0.5;
          cov = cov < 0 ? 0 : cov > 1 ? 1 : cov;
        }
        cover[s] = flat + (cov - flat) * vis;
      }
      const p = (y * w + x) * 4;
      if (mono) {
        const kk = 1 - cover[0]! * 0.94;
        oc[p] = paper[0] * kk;
        oc[p + 1] = paper[1] * kk;
        oc[p + 2] = paper[2] * kk;
      } else {
        const c = cover[0]!;
        const m = cover[1]!;
        const kk = 1 - cover[3]! * 0.92;
        oc[p] = paper[0] * (1 - c * 0.95) * (1 - m * 0.1) * kk;
        oc[p + 1] = paper[1] * (1 - m * 0.92) * (1 - c * 0.2) * kk;
        oc[p + 2] = paper[2] * (1 - cover[2]! * 0.95) * (1 - m * 0.25) * kk;
      }
      out[p + 3] = 255;
    }
  }
  return out;
}

function applyHologram(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const s = ctx.minSide;
  const seed = ctx.seed;
  const n = w * h;
  const [cr, cg, cb] = parseColor(ctx.str('color'));
  const flicker = ctx.num('flicker');
  const keep = 1 - ctx.num('transparency');
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  // bordas (inclusive o contorno da figura): Sobel do (luma × alfa) suavizado, normalizado pela escala
  const pa = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const l = (0.299 * src[p]! + 0.587 * src[p + 1]! + 0.114 * src[p + 2]!) / 255;
    const a = src[p + 3]! / 255;
    L[i] = l;
    A[i] = a;
    pa[i] = (0.3 + 0.7 * l) * a;
  }
  const sig = Math.max(0.7, s * 0.003);
  const edges = sobelMag(fastBlur(pa, w, h, sig), w, h);
  const eScale = (Math.sqrt(sig * sig + 0.6) / 3.2) * 2.4;
  const halo = fastBlur(A, w, h, s * 0.02);
  const period = Math.max(0.5, ctx.num('lines') * s);
  const lineVis = patternVisibility(period);
  // por linha: varredura, tremulação (brilho) e deslocamento por faixas
  const rowK = new Float32Array(h);
  const rowShift = new Int32Array(h);
  for (let y = 0; y < h; y++) {
    const v = (y + 0.5) / h;
    const band = valueNoise(v * 14, 0.5, seed);
    const dim = 1 - flicker * 0.6 * smoothstep(0.55, 0.85, band);
    rowK[y] = (scanFactor(y + 0.5, period, 0.55, lineVis) / (1 - 0.55 / 2)) * dim;
    const jump = valueNoise(v * 9, 7.5, seed + 1);
    rowShift[y] = Math.round(
      smoothstep(0.7, 0.9, jump) * flicker * s * 0.03 * (hash2(Math.floor(v * 9), 0, seed) < 0.5 ? -1 : 1),
    );
  }
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  for (let y = 0; y < h; y++) {
    const rk = rowK[y]!;
    const sh = rowShift[y]!;
    const row = y * w;
    const kr = keep * rk;
    for (let x = 0; x < w; x++) {
      const sx = x - sh < 0 ? 0 : x - sh >= w ? w - 1 : x - sh;
      const i = row + sx;
      const l = L[i]!;
      const l2 = l * l;
      let e = edges[i]! * eScale;
      if (e > 1) e = 1;
      // corpo: escuros quase somem, claros e bordas acendem
      let fa = (A[i]! * (0.35 + 0.65 * l) + e * 0.9) * kr;
      if (fa > 1) fa = 1;
      // brilho difuso em volta da figura (só FORA dela, dentro do quadro)
      let ha = halo[row + x]! * 0.5 * keep * (1 - A[row + x]!);
      if (ha > 1) ha = 1;
      const hb = ha * (1 - fa);
      const oa = fa + hb;
      if (oa <= 0) continue;
      const tone = 0.65 + 0.65 * l;
      let wt = e * 0.6 + l2 * l * 0.3;
      if (wt > 1) wt = 1;
      const inv = 1 / oa;
      const r = ((cr * tone + (255 - cr * tone) * wt) * fa + cr * hb) * inv;
      const g = ((cg * tone + (255 - cg * tone) * wt) * fa + cg * hb) * inv;
      const b = ((cb * tone + (255 - cb * tone) * wt) * fa + cb * hb) * inv;
      const p = (row + x) * 4;
      oc[p] = r;
      oc[p + 1] = g;
      oc[p + 2] = b;
      oc[p + 3] = oa * 255;
    }
  }
  return out;
}

/** Tabela do fósforo verde da visão noturna (1024 passos de 0..1). */
const NV_LUT = ((): Uint8Array => {
  const lut = new Uint8Array(1024 * 3);
  for (let i = 0; i < 1024; i++) {
    const v = i / 1023;
    lut[i * 3] = clamp255((v * v * 0.7 + 0.01) * 255);
    lut[i * 3 + 1] = clamp255((0.03 + 0.97 * Math.pow(v, 0.85)) * 255);
    lut[i * 3 + 2] = clamp255((v * v * 0.4 + 0.02) * 255);
  }
  return lut;
})();

function applyNightVision(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const s = ctx.minSide;
  const seed = ctx.seed;
  const n = w * h;
  // amplificador: realça os escuros (curva exponencial, tabela por luminância), ganho controla o quanto
  const k = 0.6 + ctx.num('gain') * 3.2;
  const norm = 1 / (1 - Math.exp(-k));
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) curve[i] = (1 - Math.exp((-k * i) / 1023)) * norm * 0.92;
  const amp = new Float32Array(n);
  const hot = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const v = curve[((0.299 * src[p]! + 0.587 * src[p + 1]! + 0.114 * src[p + 2]!) * (1023 / 255) + 0.5) | 0]!;
    amp[i] = v;
    hot[i] = v > 0.75 ? ((v - 0.75) * src[p + 3]!) / 255 : 0;
  }
  // bloom: o que estourou espalha
  const bloom = fastBlur(hot, w, h, s * 0.025);
  const noise = ctx.num('noise');
  const grain = Math.max(1, s * 0.0025);
  // v2 (28/10): figura com transparência (personagem, sprite) não ganha a lente — ela cortava de preto a cabeça e
  // os pés; a lente é um enquadramento de CENA
  const scope = ctx.bool('scope') && !hasTransparency(src);
  const rad = s * 0.5;
  const soft = s * 0.06;
  const dx2 = new Float32Array(w);
  for (let x = 0; x < w; x++) dx2[x] = (x + 0.5 - w / 2) ** 2;
  const gx = new Int32Array(w);
  for (let x = 0; x < w; x++) gx[x] = Math.floor(x / grain);
  const out = newImage(w, h);
  for (let y = 0; y < h; y++) {
    const dy2 = (y + 0.5 - h / 2) ** 2;
    const gy = Math.floor(y / grain);
    // leve faixa horizontal do tubo intensificador
    const rowN = (hash2(gy, 3, seed) - 0.5) * noise * 0.06;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const hn = hash2(gx[x]!, gy, seed);
      const sparkle = hn > 1 - noise * 0.003 ? 0.6 : 0;
      let v = amp[i]! + bloom[i]! * 2.2 + (hn - 0.5) * noise * 0.42 + rowN + sparkle;
      const d = Math.sqrt(dx2[x]! + dy2);
      if (scope) v *= 1 - smoothstep(rad - soft, rad, d);
      v *= 1 - 0.35 * smoothstep(rad * 0.35, rad * 1.3, d);
      const t = Math.round(clamp01(v) * 1023) * 3;
      const p = i * 4;
      out[p] = NV_LUT[t]!;
      out[p + 1] = NV_LUT[t + 1]!;
      out[p + 2] = NV_LUT[t + 2]!;
      out[p + 3] = 255;
    }
  }
  return out;
}

function applyThermal(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const n = w * h;
  const A = new Float32Array(n);
  const L0 = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    L0[i] = (0.299 * src[p]! + 0.587 * src[p + 1]! + 0.114 * src[p + 2]!) / 255;
    A[i] = src[p + 3]! / 255;
  }
  const L = blurWeighted(L0, A, w, h, side(ctx, 'smooth'));
  // a câmera ajusta a escala ao que está na cena (1 %–99 %)
  const [lo, hi] = robustRange(L, A, 0.01, 0.99);
  const lut = THERMAL_LUTS[ctx.str('palette')] ?? THERMAL_LUTS['iron']!;
  const out = newImage(w, h);
  const kk = 255 / (hi - lo);
  for (let i = 0, p = 0; i < L.length; i++, p += 4) {
    const t = Math.round(Math.min(255, Math.max(0, (L[i]! - lo) * kk))) * 3;
    out[p] = lut[t]!;
    out[p + 1] = lut[t + 1]!;
    out[p + 2] = lut[t + 2]!;
    out[p + 3] = 255;
  }
  return out;
}

function applyXRay(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const s = ctx.minSide;
  const n = w * h;
  const A = new Float32Array(n);
  const L = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    L[i] = (0.299 * src[p]! + 0.587 * src[p + 1]! + 0.114 * src[p + 2]!) / 255;
    A[i] = src[p + 3]! / 255;
  }
  // v2 (28/10): a faixa da chapa sai da luminância suavizada numa fração do lado — traços de 1 px (texto, linhas)
  // e o ruído fino não mexem mais nos percentis conforme a resolução (a prévia saía bem mais clara)
  const [lo, hi] = robustRange(blurWeighted(L, A, w, h, s * 0.002), A, 0.01, 0.99);
  const gamma = 0.8 + ctx.num('contrast') * 1.6;
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) curve[i] = Math.pow(1 - i / 1023, gamma);
  const v = new Float32Array(n);
  const kk = 1023 / (hi - lo);
  for (let i = 0; i < n; i++) {
    const t = ((L[i]! - lo) * kk + 0.5) | 0;
    v[i] = curve[t > 1023 ? 1023 : t < 0 ? 0 : t]!;
  }
  const sig = Math.max(0.7, s * 0.003);
  // bordas da densidade × alfa (o contorno da figura também brilha, como a pele na chapa)
  const va = new Float32Array(n);
  for (let i = 0; i < n; i++) va[i] = v[i]! * A[i]!;
  const edges = sobelMag(fastBlur(va, w, h, sig), w, h);
  const eScale = (Math.sqrt(sig * sig + 0.6) / 3.2) * 1.6;
  const glowAmt = ctx.num('glow') * 0.8;
  const sq = new Float32Array(n);
  for (let i = 0; i < n; i++) sq[i] = v[i]! * v[i]! * A[i]!;
  const glow = fastBlur(sq, w, h, s * 0.02);
  const [tr, tg, tb] = parseColor(ctx.str('tint'));
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const e = clamp01(edges[i]! * eScale);
    const val = clamp01(v[i]! * 0.85 + e * 0.35 + glow[i]! * glowAmt);
    // filme azul-escuro → tom → branco nos mais densos
    const wt = val * val * val * 0.7;
    oc[p] = lerp(6 + tr * val * 0.95, 255, wt);
    oc[p + 1] = lerp(10 + tg * val * 0.95, 255, wt);
    oc[p + 2] = lerp(22 + tb * val * 0.95, 255, wt);
    out[p + 3] = 255;
  }
  return out;
}

/** Rosa-neon de rua (matiz 0,92) em saturação plena e claridade ½: (r, g, b) da cor "pura". */
const NEON_PINK: readonly [number, number, number] = hslToRgb(0.92, 1, 0.5);

function applyNeon(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const n = w * h;
  const tube = side(ctx, 'width', 0.5);
  const sig = Math.max(0.7, tube * 0.8);
  const sm = blurRgbaPlanes(src, w, h, sig);
  const A = alphaPlane(src, w, h);
  // borda = degrau de luminância (normalizado pela escala do desfoque) + contorno do alfa
  const pl = new Float32Array(n);
  for (let i = 0; i < n; i++) pl[i] = ((0.299 * sm.r[i]! + 0.587 * sm.g[i]! + 0.114 * sm.b[i]!) / 255) * sm.a[i]!;
  const g = sobelMag(pl, w, h);
  const eScale = Math.sqrt(sig * sig + 0.6) / 3.2;
  // tubo mais fino que o pixel (prévia pequena): a borda de ~1 px fica proporcionalmente grossa — atenua
  const thin = Math.min(1, (tube * 0.8) / Math.max(sig, 1.2));
  // cor do tubo: matiz da imagem com saturação puxada e claridade fixa
  const satK = ctx.num('saturation');
  const edge = new Float32Array(n);
  const er = new Float32Array(n);
  const eg = new Float32Array(n);
  const eb = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const e = smoothstep(0.05, 0.16, g[i]! * eScale) * thin;
    edge[i] = e;
    if (e <= 0) continue;
    // HSL em linha (sem alocar): a cor de saturação plena do matiz é (c - mín) / croma; HSL(s, l) dessa matiz
    // é l + C·(pura - ½), C = (1 - |2l - 1|)·s — mesma conta do hslToRgb, ~5× mais rápida
    const r0 = sm.r[i]! / 255;
    const g0 = sm.g[i]! / 255;
    const b0 = sm.b[i]! / 255;
    const mx = Math.max(r0, g0, b0);
    const mn = Math.min(r0, g0, b0);
    const d = mx - mn;
    const ll = (mx + mn) / 2;
    const ss = d < 1e-6 ? 0 : d / (1 - Math.abs(2 * ll - 1));
    // pixel sem cor: matiz rosa-neon de rua (constante; determinístico)
    const gray = ss < 0.08;
    const pr = gray ? NEON_PINK[0] : (r0 - mn) / d;
    const pg = gray ? NEON_PINK[1] : (g0 - mn) / d;
    const pb = gray ? NEON_PINK[2] : (b0 - mn) / d;
    const sat = lerp(Math.min(1, ss * 2), 1, satK);
    const lt = lerp(0.5, 0.62, ll);
    const C = (1 - Math.abs(2 * lt - 1)) * sat;
    er[i] = (lt + C * (pr - 0.5)) * e;
    eg[i] = (lt + C * (pg - 0.5)) * e;
    eb[i] = (lt + C * (pb - 0.5)) * e;
  }
  const glowSig = side(ctx, 'glow', 0.5);
  const gr = fastBlur(er, w, h, glowSig);
  const gg = fastBlur(eg, w, h, glowSig);
  const gb = fastBlur(eb, w, h, glowSig);
  const bgK = (1 - ctx.num('darkness')) * 0.9;
  const out = newImage(w, h);
  const oc = new Uint8ClampedArray(out.buffer, out.byteOffset, out.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const e = edge[i]!;
    const core = e * e * 0.55; // núcleo do tubo quase branco
    const r0 = src[p]! / 255;
    const g0 = src[p + 1]! / 255;
    const b0 = src[p + 2]! / 255;
    const l = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
    // fundo: imagem escurecida e um pouco dessaturada
    oc[p] = (lerp(r0, l, 0.3) * bgK + gr[i]! * 2 + er[i]! + core) * 255;
    oc[p + 1] = (lerp(g0, l, 0.3) * bgK + gg[i]! * 2 + eg[i]! + core) * 255;
    oc[p + 2] = (lerp(b0, l, 0.3) * bgK + gb[i]! * 2 + eb[i]! + core) * 255;
    out[p + 3] = 255;
  }
  return out;
}

/**
 * Limpa o granulado do mapa de índices preservando linhas: um pixel cuja cor aparece no máximo 2 vezes na sua
 * vizinhança 3×3 (ele + 1 vizinho = salpico) vira a cor majoritária (≥ 5 de 9) — só se as duas cores tiverem
 * luminosidade parecida (|ΔL OKLab| < 0,15): o granulado de textura some, mas traço escuro sobre claro (texto, linha
 * fina com antisserrilhado em resolução baixa) fica. Passes = `max(1, round(menor lado × 0,0012))`.
 */
function majorityFilter(idx: Uint8Array, w: number, h: number, lab: Float32Array, ctx: EffectContext): Uint8Array {
  const K = lab.length / 3;
  const passes = Math.max(1, Math.round(ctx.minSide * 0.0012));
  const cnt = new Uint8Array(Math.max(1, K));
  let cur = idx;
  for (let pass = 0; pass < passes; pass++) {
    const nxt = cur.slice();
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const c0 = cur[i]!;
        // atalho: com 2 vizinhos em cruz iguais o pixel já não é salpico (o laço completo só roda nos raros)
        const cross =
          (cur[i - 1] === c0 ? 1 : 0) +
          (cur[i + 1] === c0 ? 1 : 0) +
          (cur[i - w] === c0 ? 1 : 0) +
          (cur[i + w] === c0 ? 1 : 0);
        if (cross >= 2) continue;
        let same = 0;
        for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) if (cur[i + dy + dx] === c0) same++;
        if (same <= 2) {
          for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) cnt[cur[i + dy + dx]!]!++;
          let best = c0;
          let bc = 4;
          for (let dy = -w; dy <= w; dy += w)
            for (let dx = -1; dx <= 1; dx++) {
              const v = cur[i + dy + dx]!;
              if (cnt[v]! > bc) {
                bc = cnt[v]!;
                best = v;
              }
            }
          if (Math.abs(lab[best * 3]! - lab[c0 * 3]!) < 0.15) nxt[i] = best;
          for (let dy = -w; dy <= w; dy += w) for (let dx = -1; dx <= 1; dx++) cnt[cur[i + dy + dx]!] = 0;
        }
      }
    cur = nxt;
  }
  return cur;
}

/** Desfoque gaussiano dos 3 planos de cor de uma imagem OPACA (sem o plano de alfa). */
function blurOpaqueRgb(
  src: Uint8Array,
  w: number,
  h: number,
  sigma: number,
): { r: Float32Array; g: Float32Array; b: Float32Array } {
  const n = w * h;
  const r = new Float32Array(n);
  const g = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    r[i] = src[p]!;
    g[i] = src[p + 1]!;
    b[i] = src[p + 2]!;
  }
  return { r: fastBlur(r, w, h, sigma), g: fastBlur(g, w, h, sigma), b: fastBlur(b, w, h, sigma) };
}

/** Cor média (OKLab) do 0,1 % de pixels opacos mais escuros — a "tinta" de texto e contornos finos. */
function inkColor(img: Uint8Array): [number, number, number] | undefined {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let p = 0; p < img.length; p += 4)
    if (img[p + 3]! >= 128) {
      hist[(img[p]! * 77 + img[p + 1]! * 150 + img[p + 2]! * 29) >> 8]!++;
      n++;
    }
  if (n === 0) return undefined;
  const want = Math.max(1, Math.round(n * 0.001));
  let cut = 0;
  for (let acc = 0; cut < 256; cut++) {
    acc += hist[cut]!;
    if (acc >= want) break;
  }
  let r = 0;
  let g = 0;
  let b = 0;
  let c = 0;
  for (let p = 0; p < img.length; p += 4)
    if (img[p + 3]! >= 128 && (img[p]! * 77 + img[p + 1]! * 150 + img[p + 2]! * 29) >> 8 <= cut) {
      r += img[p]!;
      g += img[p + 1]!;
      b += img[p + 2]!;
      c++;
    }
  return toOklab(r / c, g / c, b / c);
}

/**
 * Pôster v3 (28/10): a paleta pesa a croma (`chromaPalette`) para as cores de destaque de pouca área não virarem
 * neutro (+ cores de destaque garantidas por faixa de matiz), e um filtro de maioria tira o granulado sem apagar
 * linhas. Pôster v2 (28/10): reduz às cores DA PRÓPRIA imagem. A v1 quantizava cada canal numa tabela fixa — cores pouco
 * saturadas caíam num cinza neutro e meios-tons ganhavam matiz alheio (faixa cinza no céu, bloco verde-azulado).
 * Agora: paleta de `round(níveis × 2,5)` cores tirada das células da imagem (OKLab, corte + k-médias) e cada pixel
 * (levemente suavizado) vai para a cor mais próxima, sem pontilhar — áreas chapadas com o matiz de cada região.
 */
function applyPosterize(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const sigma = side(ctx, 'smooth');
  // imagem opaca: 3 planos sem a ponderação pelo alfa (mesmo resultado, ~1/3 mais rápido)
  const sm = sigma >= 0.3 && !hasTransparency(src) ? blurOpaqueRgb(src, w, h, sigma) : blurRgbaPlanes(src, w, h, sigma);
  // filtro sigma (v3): onde o pixel difere pouco da média local (grão, textura) fica a média; onde difere muito
  // (traço, texto, borda nítida) volta o original — áreas chapadas sem borrar as linhas
  const flat = newImage(w, h);
  const fc = new Uint8ClampedArray(flat.buffer, flat.byteOffset, flat.length);
  for (let i = 0, p = 0; i < sm.r.length; i++, p += 4) {
    if (src[p + 3]! > 0) {
      const dr = src[p]! - sm.r[i]!;
      const dg = src[p + 1]! - sm.g[i]!;
      const db = src[p + 2]! - sm.b[i]!;
      const d = Math.max(dr < 0 ? -dr : dr, dg < 0 ? -dg : dg, db < 0 ? -db : db);
      if (d > 14) {
        const t = d >= 36 ? 1 : (d - 14) / 22;
        sm.r[i] = sm.r[i]! + dr * t;
        sm.g[i] = sm.g[i]! + dg * t;
        sm.b[i] = sm.b[i]! + db * t;
      }
    }
    fc[p] = sm.r[i]!;
    fc[p + 1] = sm.g[i]!;
    fc[p + 2] = sm.b[i]!;
    fc[p + 3] = src[p + 3]!;
  }
  const colors = Math.max(2, Math.round(ctx.num('levels') * 2.5));
  // estatística da paleta (da imagem já sem grão) em células de 0,006 do lado (~28 mil células em qualquer resolução)
  const cells = cellAverage(flat, w, h, Math.max(1, ctx.minSide * 0.006));
  const { lab, rgb } = chromaPalette(cells, colors, CHROMA_SCALE, CHROMA_WEIGHT, inkColor(flat));
  const idx = majorityFilter(labIndices(lab, rgb.length, sm.r, sm.g, sm.b, CHROMA_SCALE), w, h, lab, ctx);
  const out = newImage(w, h);
  for (let i = 0, p = 0; i < idx.length; i++, p += 4) {
    const c = rgb[idx[i]!]!;
    out[p] = c[0];
    out[p + 1] = c[1];
    out[p + 2] = c[2];
    out[p + 3] = 255;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------

export const RETRO_EFFECTS: readonly ArtisticEffectDef[] = [
  {
    id: 'pixel-art',
    label: 'Pixel Art',
    look: 'Sprite de videogame: pixels grandes e paleta limitada.',
    category: 'retro',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'shape',
    version: 3, // polimento 28/10: paleta automática em OKLab (v2); croma pesada + cores de destaque (v3)
    params: [
      num('cell', 'Tamanho do Pixel', 'side', 0.003, 0.05, 0.012, 0.001),
      choice('palette', 'Paleta', 'auto', [
        ['auto', 'Automática (da imagem)'],
        ['pico-8', 'PICO-8'],
        ['nes', 'NES'],
        ['sweetie-16', 'Sweetie 16'],
        ['endesga-32', 'Endesga 32'],
      ]),
      num('colors', 'Cores (automática)', 'count', 4, 64, 16, 1),
      bool('outline', 'Contorno', false),
    ],
    apply: applyPixelArt,
  },
  {
    id: 'dither-8bit',
    label: '8 Bits (Pontilhado)',
    look: 'Computador antigo: poucas cores com pontilhado ordenado.',
    category: 'retro',
    family: F,
    cost: 'light',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('cell', 'Tamanho do Ponto', 'side', 0.001, 0.02, 0.006, 0.0005),
      num('levels', 'Níveis por Canal', 'count', 2, 8, 3, 1),
      choice('palette', 'Paleta', 'rgb', [
        ['rgb', 'RGB por níveis'],
        ['cga', 'CGA'],
        ['mono', 'Monocromática'],
      ]),
    ],
    apply: applyDither8bit,
  },
  {
    id: 'game-boy',
    label: 'Game Boy',
    look: 'Quatro tons de verde de console portátil antigo.',
    category: 'retro',
    family: F,
    cost: 'light',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('cell', 'Tamanho do Pixel', 'side', 0.001, 0.03, 0.006, 0.0005),
      num('contrast', 'Contraste', 'fraction', 0, 1, 0.5, 0.05),
      choice('palette', 'Paleta', 'dmg', [
        ['dmg', 'Clássica (verde)'],
        ['pocket', 'Pocket (cinza)'],
        ['light', 'Light (azul)'],
      ]),
      bool('dither', 'Pontilhado', true),
    ],
    apply: applyGameBoy,
  },
  {
    id: 'crt',
    label: 'Tela CRT',
    look: 'Televisão de tubo: linhas, máscara RGB e tela curva.',
    category: 'retro',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'warp',
    params: [
      num('lineSpacing', 'Espaçamento das Linhas', 'side', 0.002, 0.01, 0.004, 0.0005),
      num('mask', 'Máscara RGB', 'fraction', 0, 1, 0.5, 0.05),
      num('curvature', 'Curvatura', 'fraction', 0, 1, 0.3, 0.05),
      num('glow', 'Brilho', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: applyCrt,
  },
  {
    id: 'vhs',
    label: 'VHS',
    look: 'Fita de vídeo: cor vazando, ruído e falha de trilha.',
    category: 'retro',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('noise', 'Ruído', 'fraction', 0, 1, 0.4, 0.05),
      num('bleed', 'Vazamento de Cor', 'side', 0, 0.01, 0.004, 0.0005),
      num('tracking', 'Falha de Trilha', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: applyVhs,
  },
  {
    id: 'glitch',
    label: 'Glitch',
    look: 'Erro digital: faixas deslocadas e canais separados.',
    category: 'retro',
    family: F,
    cost: 'light',
    seeded: true,
    alpha: 'warp',
    params: [
      num('intensity', 'Intensidade', 'fraction', 0, 1, 0.5, 0.05),
      num('blocks', 'Faixas', 'count', 2, 40, 12, 1),
      num('rgbSplit', 'Separação RGB', 'side', 0, 0.02, 0.006, 0.0005),
    ],
    apply: applyGlitch,
  },
  {
    id: 'halftone',
    label: 'Meio-Tom (Retícula)',
    look: 'Impressão de jornal/gibi: pontos de tamanhos variados.',
    category: 'comic',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('cell', 'Tamanho da Retícula', 'side', 0.004, 0.04, 0.01, 0.001),
      num('angle', 'Ângulo', 'deg', 0, 90, 45, 5),
      choice('mode', 'Cores', 'cmyk', [
        ['cmyk', 'CMYK'],
        ['mono', 'Preto'],
      ]),
    ],
    apply: applyHalftone,
  },
  {
    id: 'hologram',
    label: 'Holograma',
    look: 'Projeção azul translúcida com linhas e tremulação.',
    category: 'vision',
    family: F,
    cost: 'light',
    seeded: true,
    alpha: 'shape',
    params: [
      color('color', 'Cor', '#4FE8FF'),
      num('lines', 'Linhas', 'side', 0.002, 0.02, 0.005, 0.0005),
      num('flicker', 'Tremulação', 'fraction', 0, 1, 0.3, 0.05),
      num('transparency', 'Transparência', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: applyHologram,
  },
  {
    id: 'night-vision',
    label: 'Visão Noturna',
    look: 'Óculos de visão noturna: verde, ruidoso e estourado.',
    category: 'vision',
    family: F,
    cost: 'light',
    seeded: true,
    alpha: 'preserve',
    version: 2, // polimento 28/10: sem lente circular em imagem com transparência
    params: [
      num('gain', 'Ganho', 'fraction', 0, 1, 0.6, 0.05),
      num('noise', 'Ruído', 'fraction', 0, 1, 0.4, 0.05),
      bool('scope', 'Lente Circular', true),
    ],
    apply: applyNightVision,
  },
  {
    id: 'thermal',
    label: 'Câmera Térmica',
    look: 'Mapa de calor: azul frio a amarelo quente.',
    category: 'vision',
    family: F,
    cost: 'light',
    seeded: false,
    alpha: 'preserve',
    params: [
      choice('palette', 'Paleta', 'iron', [
        ['iron', 'Ferro'],
        ['rainbow', 'Arco-íris'],
        ['white-hot', 'Branco quente'],
      ]),
      num('smooth', 'Suavizar', 'side', 0, 0.02, 0.004, 0.001),
    ],
    apply: applyThermal,
  },
  {
    id: 'x-ray',
    label: 'Raio-X',
    look: 'Chapa de raio-X: negativo azulado com brilho.',
    category: 'vision',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    version: 2, // polimento 28/10: faixa da chapa pela luminância suavizada (estável na resolução)
    params: [
      num('contrast', 'Contraste', 'fraction', 0, 1, 0.5, 0.05),
      color('tint', 'Tom', '#9FD8FF'),
      num('glow', 'Brilho', 'fraction', 0, 1, 0.4, 0.05),
    ],
    apply: applyXRay,
  },
  {
    id: 'neon',
    label: 'Neon',
    look: 'Letreiro de neon: contornos saturados brilhando no escuro.',
    category: 'vision',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('width', 'Largura do Tubo', 'side', 0.001, 0.01, 0.003, 0.0005),
      num('glow', 'Brilho', 'side', 0.002, 0.04, 0.012, 0.001),
      num('saturation', 'Saturação', 'fraction', 0, 1, 0.8, 0.05),
      num('darkness', 'Escurecer Fundo', 'fraction', 0, 1, 0.85, 0.05),
    ],
    apply: applyNeon,
  },
  {
    id: 'posterize',
    label: 'Pôster (Posterizar)',
    look: 'Cartaz serigrafado: poucas faixas de cor chapada.',
    category: 'comic',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    version: 3, // polimento 28/10: paleta da própria imagem (v2); croma pesada, destaques e filtro de maioria (v3)
    params: [num('levels', 'Níveis', 'count', 2, 16, 5, 1), num('smooth', 'Suavizar', 'side', 0, 0.01, 0.003, 0.0005)],
    apply: applyPosterize,
  },
];
