/**
 * Família `art` — PINTURA ARTÍSTICA, QUADRINHOS E PERSONAGEM (14 novos).
 * DONO: tarefa "Efeitos — família art" (docs/EFEITOS_ARTISTICOS.md §5). Kernels PUROS (sem Node/DOM): o build e o
 * editor rodam a MESMA função. Todo tamanho é fração do menor lado (`sidePx`); ruído só pelo kit com semente
 * (`hash2`/`valueNoise`/`createRng`); efeitos `seeded: false` usam uma semente FIXA interna (o resultado não depende
 * de `ctx.seed`). Alfa: ver `alpha` de cada efeito (`preserve` = o despacho copia o alfa; `shape` = usa o contorno).
 */
import {
  boxesForGauss,
  blurRgba,
  cellAverages,
  clamp,
  clamp01,
  clamp255,
  createRng,
  distanceToShape,
  distanceTransform,
  hasTransparency,
  hash2,
  hslToRgb,
  kuwahara,
  lerp,
  lumaPlane,
  newImage,
  parseColor,
  resizeRgba,
  rgbToHsl,
  sampleBilinear,
  sidePx,
  smoothstep,
  sobel,
  valueNoise,
  voronoi,
} from './kit.ts';
import { bool, choice, color, num, type ArtisticEffectDef, type EffectContext } from './types.ts';

const F = 'art' as const;

// ---------------------------------------------------------------------------
// Ajudantes privados da família
// ---------------------------------------------------------------------------

/** Semente fixa dos efeitos sem semente (a textura existe, mas não muda com `ctx.seed`). */
const FIXED_SEED = 0x5eed;

/** Tinta escura padrão dos contornos (nanquim levemente azulado). */
const INK: readonly [number, number, number] = [22, 20, 28];

/**
 * Campo de ruído fractal suave `w × h` (0..1) na escala `scalePx` (px por "ondulação"). Cada oitava é avaliada numa
 * grade grossa própria (passo ≈ escala da oitava/4) e interpolada bilinear — barato mesmo em 4 MP; oitavas finas
 * (< 8 px) são avaliadas por pixel.
 */
function noiseField(w: number, h: number, scalePx: number, seed: number, octaves = 2): Float32Array {
  const out = new Float32Array(w * h);
  let amp = 0.5;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const so = Math.max(0.5, scalePx) / (1 << o);
    const f = 1 / so;
    const sd = seed + o * 1013;
    norm += amp;
    const step = Math.floor(so / 4);
    if (step < 2) {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          out[y * w + x] = (out[y * w + x] as number) + amp * valueNoise((x + 0.5) * f, (y + 0.5) * f, sd);
    } else {
      const gw = Math.ceil(w / step) + 2;
      const gh = Math.ceil(h / step) + 2;
      const grid = new Float32Array(gw * gh);
      for (let gy = 0; gy < gh; gy++)
        for (let gx = 0; gx < gw; gx++) grid[gy * gw + gx] = valueNoise(gx * step * f, gy * step * f, sd);
      for (let y = 0; y < h; y++) {
        const fy = (y + 0.5) / step;
        const y0 = Math.floor(fy);
        const ty = fy - y0;
        for (let x = 0; x < w; x++) {
          const fx = (x + 0.5) / step;
          const x0 = Math.floor(fx);
          const tx = fx - x0;
          const i = y0 * gw + x0;
          const a = grid[i] as number;
          const b = grid[i + 1] as number;
          const c = grid[i + gw] as number;
          const d = grid[i + gw + 1] as number;
          out[y * w + x] = (out[y * w + x] as number) + amp * lerp(lerp(a, b, tx), lerp(c, d, tx), ty);
        }
      }
    }
    amp *= 0.5;
  }
  const k = 1 / norm;
  for (let i = 0; i < out.length; i++) out[i] = (out[i] as number) * k;
  return out;
}

/** Percentis 2 % e 98 % de um plano 0..1 (ponderado pelo alfa ≥ 0,5): base de contraste estável dos quantizadores. */
function percentiles(plane: Float32Array, alpha: Uint8Array): [number, number] {
  const hist = new Float64Array(256);
  let total = 0;
  for (let i = 0; i < plane.length; i++) {
    if ((alpha[i * 4 + 3] as number) < 128) continue;
    const b = Math.min(255, Math.max(0, Math.floor((plane[i] as number) * 255)));
    hist[b] = (hist[b] as number) + 1;
    total++;
  }
  if (total === 0) return [0, 1];
  const find = (q: number): number => {
    let acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b] as number;
      if (acc >= q * total) return b / 255;
    }
    return 1;
  };
  const lo = find(0.02);
  const hi = find(0.98);
  return hi - lo < 0.1 ? [Math.max(0, lo - 0.05), Math.min(1, hi + 0.05)] : [lo, hi];
}

/** Estica o plano para 0..1 entre os percentis (devolve plano novo). */
function stretched(plane: Float32Array, src: Uint8Array): Float32Array {
  const [lo, hi] = percentiles(plane, src);
  const k = 1 / Math.max(1e-3, hi - lo);
  const out = new Float32Array(plane.length);
  for (let i = 0; i < plane.length; i++) out[i] = clamp01(((plane[i] as number) - lo) * k);
  return out;
}

/**
 * Tinta de CONTORNO 0..1: Sobel de luminância (e do alfa — a borda da figura também ganha linha) suavizada por
 * `sigma` px, NORMALIZADO pela escala (≈ contraste do degrau, independe da resolução) e limiarizado entre `lo`/`hi`.
 * A espessura da linha cresce com `sigma`.
 */
function edgeInk(src: Uint8Array, w: number, h: number, sigma: number, lo: number, hi: number): Float32Array {
  const s = Math.max(0.6, sigma);
  const { L, A } = lumaBlur(src, w, h, s);
  return inkFromPlanes(L, A, w, h, s, lo, hi);
}

/** `edgeInk` a partir de planos já desfocados por `s` px (`lumaBlur`); não altera os planos. */
function inkFromPlanes(
  L: Float32Array,
  A: Float32Array,
  w: number,
  h: number,
  s: number,
  lo: number,
  hi: number,
): Float32Array {
  const n = w * h;
  // Luminância "sobre o alfa": fora da figura não há borda de cor, só a do contorno (pelo plano A).
  const M = new Float32Array(n);
  for (let i = 0; i < n; i++) M[i] = (L[i] as number) * clamp01((A[i] as number) * 4);
  const gl = gradMag(M, w, h);
  const ga = gradMag(A, w, h);
  const norm = s / 3.2;
  for (let i = 0; i < n; i++) gl[i] = smoothstep(lo, hi, Math.max(gl[i] as number, ga[i] as number) * norm);
  return gl;
}

/**
 * Luminância e alfa desfocados, PONDERADOS PELO ALFA (sem halo escuro), só 2 planos — bem mais barato que
 * `blurRgba` quando só a luminância importa. `L` 0..1 (onde o alfa some, 0); `A` 0..1.
 */
function lumaBlur(src: Uint8Array, w: number, h: number, sigma: number): { L: Float32Array; A: Float32Array } {
  const n = w * h;
  const la = new Float32Array(n);
  const a = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = (src[p + 3] as number) / 255;
    a[i] = al;
    la[i] = ((0.299 * (src[p] as number) + 0.587 * (src[p + 1] as number) + 0.114 * (src[p + 2] as number)) / 255) * al;
  }
  const bl = blurPlaneFast(la, w, h, sigma);
  const ba = blurPlaneFast(a, w, h, sigma);
  for (let i = 0; i < n; i++) {
    const al = ba[i] as number;
    bl[i] = al > 1e-4 ? clamp01((bl[i] as number) / al) : 0;
  }
  return { L: bl, A: ba };
}

/**
 * Desfoque gaussiano de um plano (3 caixas, como `blurPlane` do kit), com a passada VERTICAL linha a linha (acesso
 * contíguo à memória: ~2× mais rápido em imagens grandes). Devolve plano NOVO. Pedido ao arquiteto: promover ao kit.
 */
function blurPlaneFast(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const a = new Float32Array(plane);
  if (sigma < 0.3 || w < 2 || h < 2) return a;
  const b = new Float32Array(plane.length);
  const acc = new Float64Array(w);
  for (const rf of boxesForGauss(sigma)) {
    const r = Math.max(0, Math.round(rf));
    if (r === 0) continue;
    const k = 1 / (r + r + 1);
    // Horizontal: a → b.
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const first = a[row] as number;
      const last = a[row + w - 1] as number;
      let s = (r + 1) * first;
      for (let j = 0; j < r; j++) s += a[row + Math.min(j, w - 1)] as number;
      for (let x = 0; x < w; x++) {
        s +=
          (x + r < w ? (a[row + x + r] as number) : last) - (x - r - 1 >= 0 ? (a[row + x - r - 1] as number) : first);
        b[row + x] = s * k;
      }
    }
    // Vertical: b → a, linha a linha com somas por coluna.
    for (let x = 0; x < w; x++) acc[x] = (r + 1) * (b[x] as number);
    for (let j = 0; j < r; j++) {
      const row = Math.min(j, h - 1) * w;
      for (let x = 0; x < w; x++) acc[x] = (acc[x] as number) + (b[row + x] as number);
    }
    for (let y = 0; y < h; y++) {
      const add = Math.min(y + r, h - 1) * w;
      const sub = Math.max(y - r - 1, 0) * w;
      const out = y * w;
      for (let x = 0; x < w; x++) {
        const s = (acc[x] as number) + (b[add + x] as number) - (b[sub + x] as number);
        acc[x] = s;
        a[out + x] = s * k;
      }
    }
  }
  return a;
}

/**
 * Desfoque LARGO e barato de um plano: com `sigma` ≥ 3 px roda numa cópia reduzida (fator ≤ 8, média de área) e volta
 * bilinear (o desfoque largo esconde a redução); abaixo disso, `blurPlaneFast`.
 */
function blurPlaneCoarse(plane: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const f = Math.min(8, Math.floor(sigma / 1.5));
  if (sigma < 3 || f < 2 || w < 16 || h < 16) return blurPlaneFast(plane, w, h, sigma);
  const sw = Math.ceil(w / f);
  const sh = Math.ceil(h / f);
  const small = new Float32Array(sw * sh);
  const cnt = new Float32Array(sw * sh);
  for (let y = 0; y < h; y++) {
    const r = Math.floor(y / f) * sw;
    for (let x = 0; x < w; x++) {
      const k = r + Math.floor(x / f);
      small[k] = (small[k] as number) + (plane[y * w + x] as number);
      cnt[k] = (cnt[k] as number) + 1;
    }
  }
  for (let k = 0; k < small.length; k++) small[k] = (small[k] as number) / Math.max(1, cnt[k] as number);
  const b = blurPlaneFast(small, sw, sh, Math.sqrt(Math.max(0.09, sigma * sigma - (f * f) / 12)) / f);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / f - 0.5, 0, sh - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(sh - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp((x + 0.5) / f - 0.5, 0, sw - 1);
      const x0 = Math.floor(fx);
      const x1 = Math.min(sw - 1, x0 + 1);
      const tx = fx - x0;
      out[y * w + x] = lerp(
        lerp(b[y0 * sw + x0] as number, b[y0 * sw + x1] as number, tx),
        lerp(b[y1 * sw + x0] as number, b[y1 * sw + x1] as number, tx),
        ty,
      );
    }
  }
  return out;
}

/** Magnitude do Sobel 3×3 (só a magnitude, sem planos auxiliares; bordas replicadas). */
function gradMag(pl: Float32Array, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const r0 = (y > 0 ? y - 1 : 0) * w;
    const r1 = y * w;
    const r2 = (y < h - 1 ? y + 1 : h - 1) * w;
    for (let x = 0; x < w; x++) {
      const xl = x > 0 ? x - 1 : 0;
      const xr = x < w - 1 ? x + 1 : w - 1;
      const tl = pl[r0 + xl] as number;
      const tr = pl[r0 + xr] as number;
      const bl = pl[r2 + xl] as number;
      const br = pl[r2 + xr] as number;
      const sx = tr + 2 * (pl[r1 + xr] as number) + br - tl - 2 * (pl[r1 + xl] as number) - bl;
      const sy = bl + 2 * (pl[r2 + x] as number) + br - tl - 2 * (pl[r0 + x] as number) - tr;
      out[r1 + x] = Math.sqrt(sx * sx + sy * sy);
    }
  }
  return out;
}

/** Ampliação bilinear PRÉ-MULTIPLICADA rápida (tabelas por coluna) de `sw × sh` para `w × h`. */
function upsampleRgba(sm: Uint8Array, sw: number, sh: number, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const x0s = new Int32Array(w);
  const x1s = new Int32Array(w);
  const txs = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = clamp(((x + 0.5) * sw) / w - 0.5, 0, sw - 1);
    const x0 = Math.floor(fx);
    x0s[x] = x0 * 4;
    x1s[x] = Math.min(sw - 1, x0 + 1) * 4;
    txs[x] = fx - x0;
  }
  for (let y = 0; y < h; y++) {
    const fy = clamp(((y + 0.5) * sh) / h - 0.5, 0, sh - 1);
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const ra = y0 * sw * 4;
    const rb = Math.min(sh - 1, y0 + 1) * sw * 4;
    for (let x = 0; x < w; x++) {
      const tx = txs[x] as number;
      const a0 = ra + (x0s[x] as number);
      const a1 = ra + (x1s[x] as number);
      const b0 = rb + (x0s[x] as number);
      const b1 = rb + (x1s[x] as number);
      const w00 = (1 - tx) * (1 - ty) * (sm[a0 + 3] as number);
      const w10 = tx * (1 - ty) * (sm[a1 + 3] as number);
      const w01 = (1 - tx) * ty * (sm[b0 + 3] as number);
      const w11 = tx * ty * (sm[b1 + 3] as number);
      const a = w00 + w10 + w01 + w11;
      const o = (y * w + x) * 4;
      if (a > 1e-3) {
        const k = 1 / a;
        out[o] = clamp255(
          ((sm[a0] as number) * w00 + (sm[a1] as number) * w10 + (sm[b0] as number) * w01 + (sm[b1] as number) * w11) *
            k,
        );
        out[o + 1] = clamp255(
          ((sm[a0 + 1] as number) * w00 +
            (sm[a1 + 1] as number) * w10 +
            (sm[b0 + 1] as number) * w01 +
            (sm[b1 + 1] as number) * w11) *
            k,
        );
        out[o + 2] = clamp255(
          ((sm[a0 + 2] as number) * w00 +
            (sm[a1 + 2] as number) * w10 +
            (sm[b0 + 2] as number) * w01 +
            (sm[b1 + 2] as number) * w11) *
            k,
        );
      }
      out[o + 3] = clamp255(a);
    }
  }
  return out;
}

/**
 * Desfoque RGBA ponderado pelo alfa, BARATO: com `sigma` ≥ 1,2 px roda numa cópia reduzida (fator ≤ 4, média de
 * área) e volta bilinear — o desfoque esconde a redução. Abaixo disso, `blurRgba` direto.
 */
function blurRgbaFast(src: Uint8Array, w: number, h: number, sigma: number): Uint8Array {
  const f = Math.min(4, Math.floor(sigma / 0.6));
  if (sigma < 1.2 || f < 2 || w < 8 || h < 8) return blurRgba(src, w, h, sigma);
  const sw = Math.max(2, Math.round(w / f));
  const sh = Math.max(2, Math.round(h / f));
  const small = blurRgba(
    resizeRgba(src, w, h, sw, sh),
    sw,
    sh,
    Math.sqrt(Math.max(0, sigma * sigma - 0.1 * f * f)) / f,
  );
  return upsampleRgba(small, sw, sh, w, h);
}

/** Posterização suave: `levels` faixas com transição curta (sem serrilhado). Devolve o índice contínuo 0..levels-1. */
function softBand(v: number, levels: number, soft = 0.08): number {
  const x = clamp01(v) * levels;
  const k = Math.min(levels - 1, Math.floor(x));
  const f = x - k;
  return k >= levels - 1 ? k : k + smoothstep(1 - soft, 1, f);
}

/** Cobertura de um ponto de retícula (disco) numa grade de passo `pitch` px girada de `angle` rad. */
function halftoneDot(x: number, y: number, pitch: number, angle: number, coverage: number): number {
  if (coverage <= 0) return 0;
  if (coverage >= 1) return 1;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const u = (x * c + y * s) / pitch;
  const v = (-x * s + y * c) / pitch;
  const fu = u - Math.floor(u) - 0.5;
  const fv = v - Math.floor(v) - 0.5;
  const d = Math.sqrt(fu * fu + fv * fv) * pitch;
  // Raio pela área (até ~0,78 os discos não se tocam; acima, o disco passa da célula e os buracos fecham).
  const r = Math.sqrt(coverage / Math.PI) * pitch;
  return clamp01(r - d + 0.5);
}

const rgb01 = (hex: string): [number, number, number] => {
  const [r, g, b] = parseColor(hex);
  return [r / 255, g / 255, b / 255];
};

// ---------------------------------------------------------------------------
// Kernels
// ---------------------------------------------------------------------------

/** Pintura a Óleo: Kuwahara duplo (manchas de tinta) + pinceladas orientadas pela estrutura + relevo iluminado. */
function oilPaint(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const r = sidePx(ctx.num('radius'), w, h, 1);
  const relief = ctx.num('relief');
  let img = kuwahara(src, w, h, r);
  img = kuwahara(img, w, h, Math.max(1, r * 0.5));
  const n = w * h;
  // Orientação local (tensor de estrutura suavizado): a pincelada corre AO LONGO das bordas.
  const L = lumaBlur(img, w, h, Math.max(0.6, r * 0.4)).L;
  const g = sobel(L, w, h);
  const jxx = new Float32Array(n);
  const jyy = new Float32Array(n);
  const jxy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const gx = g.gx[i] as number;
    const gy = g.gy[i] as number;
    jxx[i] = gx * gx;
    jyy[i] = gy * gy;
    jxy[i] = gx * gy;
  }
  const sx = blurPlaneCoarse(jxx, w, h, r * 1.5);
  const sy = blurPlaneCoarse(jyy, w, h, r * 1.5);
  const sxy = blurPlaneCoarse(jxy, w, h, r * 1.5);
  // Fios de cerda: ruído fino (grão ≈ r/3) integrado ao longo da direção da pincelada (LIC curta).
  // Grão PROPORCIONAL ao raio, sem piso de 0,8 px (fechamento 28/10): com o piso, a 640 o grão e o alisamento fixo
  // do relevo (abaixo) engrossavam e borravam a pincelada — a 640 ela tem que parecer a de 1280 reduzida.
  const grain = noiseField(w, h, Math.max(0.5, r * 0.35), FIXED_SEED, 1);
  const stroke = new Float32Array(n);
  const len = Math.max(2, r * 1.6);
  const STEPS = 7;
  const taps = new Float32Array(2 * STEPS + 1);
  for (let k = -STEPS; k <= STEPS; k++) taps[k + STEPS] = (k / STEPS) * len;
  const wm = w - 1;
  const hm = h - 1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      // Direção do autovetor de menor variação (tangente à borda), SEM trigonometria: meio-ângulo de
      // (sx − sy, 2·sxy) e giro de 90° (dx, dy) = (−sen φ, cos φ). Bem mais barato que atan2 + cos + sen por pixel.
      const ja = (sx[i] as number) - (sy[i] as number);
      const jb = 2 * (sxy[i] as number);
      const jm = Math.sqrt(ja * ja + jb * jb);
      const c2 = jm > 1e-12 ? ja / jm : 1;
      const cphi = Math.sqrt(Math.max(0, (1 + c2) * 0.5));
      const sphi = (jb < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (1 - c2) * 0.5));
      const dx = -sphi;
      const dy = cphi;
      let acc = 0;
      for (let k = 0; k < taps.length; k++) {
        const t = taps[k] as number;
        const fx = x + dx * t;
        const fy = y + dy * t;
        const xx = fx <= 0 ? 0 : fx >= wm ? wm : (fx + 0.5) | 0;
        const yy = fy <= 0 ? 0 : fy >= hm ? hm : (fy + 0.5) | 0;
        acc += grain[yy * w + xx] as number;
      }
      stroke[i] = acc / taps.length;
    }
  // Altura da tinta = luminância + pincelada; relevo = derivada na direção da luz (cima-esquerda), normalizada por r.
  const H = new Float32Array(n);
  for (let i = 0; i < n; i++) H[i] = (L[i] as number) * 0.35 + (stroke[i] as number) * 1.3;
  // Alisamento do relevo: σ 0,7 px a partir de r ≈ 4,4 px (≈ 1280, o visual aprovado não muda); abaixo, mistura
  // proporcional ao raio com o binomial 3×3 (σ ≈ 0,7) — um σ fixo em px borrava a pincelada fina a 640.
  const tH = (r * 0.16) / 0.7;
  let Hs: Float32Array;
  if (tH >= 1) Hs = blurPlaneFast(H, w, h, 0.7);
  else {
    Hs = binomial3(H, w, h);
    for (let i = 0; i < n; i++) Hs[i] = lerp(H[i] as number, Hs[i] as number, tH);
  }
  const out = newImage(w, h);
  const k = Math.max(1, r * 0.5);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const ym = Math.max(0, y - 1);
      const yp = Math.min(h - 1, y + 1);
      const dHx = (Hs[y * w + xp] as number) - (Hs[y * w + xm] as number);
      const dHy = (Hs[yp * w + x] as number) - (Hs[ym * w + x] as number);
      const shade = clamp(-(dHx + dHy) * k * 2.2, -1, 1) * relief;
      // Tinta mais rica: saturação +25 % (afasta do cinza; o grampo final segura os extremos).
      const r0 = (img[p] as number) / 255;
      const g0 = (img[p + 1] as number) / 255;
      const b0 = (img[p + 2] as number) / 255;
      const gray = (r0 + g0 + b0) / 3;
      const cr = gray + (r0 - gray) * 1.25;
      const cg = gray + (g0 - gray) * 1.25;
      const cb = gray + (b0 - gray) * 1.25;
      const spec = Math.max(0, shade) * 0.35;
      const mul = 1 + shade * 0.45;
      out[p] = clamp255((cr * mul + spec) * 255);
      out[p + 1] = clamp255((cg * mul + spec) * 255);
      out[p + 2] = clamp255((cb * mul + spec) * 255);
      out[p + 3] = img[p + 3] as number;
    }
  return out;
}

/**
 * Aquarela (Bousseau): cor simplificada que ESCORRE (amostragem deslocada por ruído), pigmento que se acumula nas
 * bordas das manchas, granulação, turbulência e papel. Densidade d > 1 escurece: C' = C − (C − C²)(d − 1).
 */
function watercolor(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const flow = sidePx(ctx.num('flow'), w, h, 1);
  const gran = ctx.num('granulation');
  const edges = ctx.num('edges');
  const paper = ctx.bool('paper');
  const side = Math.min(w, h);
  const seed = ctx.seed;
  const base = kuwahara(src, w, h, Math.max(1, flow * 0.8));
  const nx = noiseField(w, h, flow * 4, seed + 11, 3);
  const ny = noiseField(w, h, flow * 4, seed + 23, 3);
  const n = w * h;
  const wet = newImage(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = ((nx[i] as number) - 0.5) * 2.5 * flow;
      const dy = ((ny[i] as number) - 0.5) * 2.5 * flow;
      const p = i * 4;
      sampleBilinear(base, w, h, x + 0.5 + dx, y + 0.5 + dy, wet, p);
      // A amostra deslocada caiu (em parte) no transparente: completa com a cor do próprio pixel, nunca com o RGB
      // preto do vazio (sem crescente escuro na borda do sprite). O alfa de trabalho é o do original.
      const sa = (wet[p + 3] as number) / 255;
      if (sa < 1) {
        const a0 = 1 - sa;
        wet[p] = clamp255((wet[p] as number) * sa + (base[p] as number) * a0);
        wet[p + 1] = clamp255((wet[p + 1] as number) * sa + (base[p + 1] as number) * a0);
        wet[p + 2] = clamp255((wet[p + 2] as number) * sa + (base[p + 2] as number) * a0);
      }
      wet[p + 3] = src[p + 3] as number;
    }
  const sg = Math.max(0.6, flow * 0.25);
  const lb = lumaBlur(wet, w, h, sg);
  const Lw = lb.L;
  // Degrau só de ALFA não é borda de mancha: fora da figura a luminância vira a da vizinhança (sem contorno escuro).
  for (let i = 0; i < n; i++) if ((lb.A[i] as number) < 0.02) Lw[i] = -1;
  fillOutside(Lw, w, h);
  const ge = gradMag(Lw, w, h);
  const Lb = blurPlaneCoarse(Lw, w, h, flow * 1.5);
  const turb = noiseField(w, h, side * 0.08, seed + 31, 3);
  const grainN = noiseField(w, h, Math.max(0.6, side * 0.0035), seed + 41, 2);
  const paperN = paper ? noiseField(w, h, Math.max(0.6, side * 0.006), FIXED_SEED + 51, 3) : null;
  const tint = paper ? [0.99, 0.975, 0.94] : [1, 1, 1];
  const norm = sg / 3.2;
  const out = newImage(w, h);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    // Borda da mancha (degrau de cor) + pigmento empoçado no lado escuro.
    const edge = smoothstep(0.015, 0.12, (ge[i] as number) * norm);
    const pool = clamp01(((Lb[i] as number) - (Lw[i] as number)) * 5);
    let d = 1 + edges * (edge * 0.75 + pool * 0.6);
    d += 0.4 * ((turb[i] as number) - 0.5);
    d += gran * 0.9 * ((grainN[i] as number) - 0.5);
    if (paperN) d += 0.35 * ((paperN[i] as number) - 0.5);
    for (let c = 0; c < 3; c++) {
      let v = (wet[p + c] as number) / 255;
      // Aguado: pigmento transparente (o papel clareia) antes da densidade.
      v = 1 - (1 - v) * 0.85;
      v = v - (v - v * v) * (d - 1);
      out[p + c] = clamp255(v * (tint[c] as number) * 255);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/**
 * Preenche os pixels marcados com -1 (fora da figura) com o valor do vizinho válido mais próximo (varreduras em
 * linha e coluna, ida e volta): um degrau só de alfa deixa de parecer borda para o Sobel e para o desfoque.
 */
function fillOutside(pl: Float32Array, w: number, h: number): void {
  let any = false;
  for (let i = 0; i < pl.length; i++)
    if ((pl[i] as number) < 0) {
      any = true;
      break;
    }
  if (!any) return;
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      const r = y * w;
      let last = -1;
      for (let x = 0; x < w; x++) {
        const v = pl[r + x] as number;
        if (v >= 0) last = v;
        else if (last >= 0) pl[r + x] = last;
      }
      last = -1;
      for (let x = w - 1; x >= 0; x--) {
        const v = pl[r + x] as number;
        if (v >= 0) last = v;
        else if (last >= 0) pl[r + x] = last;
      }
    }
    for (let x = 0; x < w; x++) {
      let last = -1;
      for (let y = 0; y < h; y++) {
        const v = pl[y * w + x] as number;
        if (v >= 0) last = v;
        else if (last >= 0) pl[y * w + x] = last;
      }
      last = -1;
      for (let y = h - 1; y >= 0; y--) {
        const v = pl[y * w + x] as number;
        if (v >= 0) last = v;
        else if (last >= 0) pl[y * w + x] = last;
      }
    }
  }
  for (let i = 0; i < pl.length; i++) if ((pl[i] as number) < 0) pl[i] = 0;
}

/** Pontilhismo: pontos redondos de cor pura (saturada, variada) carimbados em ordem aleatória sobre o papel. */
function pointillism(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const D = sidePx(ctx.num('dotSize'), w, h, 1.5);
  const density = ctx.num('density');
  const [pr, pg, pb] = parseColor(ctx.str('paper'));
  const rng = createRng(ctx.seed * 2654435761 + 17);
  // Cor de referência: cópia reduzida (≈ 2 px por ponto) — média de área barata; o fundo usa a mesma, ampliada.
  const f = Math.max(1, D * 0.5);
  const sw = Math.max(1, Math.round(w / f));
  const sh = Math.max(1, Math.round(h / f));
  const small = resizeRgba(src, w, h, sw, sh);
  const big = upsampleRgba(small, sw, sh, w, h);
  const out = newImage(w, h);
  // Fundo: papel com um véu da imagem (os vãos entre pontos não ficam "mortos" nem viram chuvisco).
  for (let p = 0; p < out.length; p += 4) {
    const k = 0.6 * ((big[p + 3] as number) / 255);
    out[p] = clamp255(lerp(pr, big[p] as number, k));
    out[p + 1] = clamp255(lerp(pg, big[p + 1] as number, k));
    out[p + 2] = clamp255(lerp(pb, big[p + 2] as number, k));
    out[p + 3] = 255;
  }
  const spacing = D * (1.15 - 0.6 * density);
  const cols = Math.ceil(w / spacing) + 1;
  const rows = Math.ceil(h / spacing) + 1;
  const count = cols * rows;
  const xs = new Float32Array(count);
  const ys = new Float32Array(count);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      xs[k] = (c + rng.next()) * spacing - spacing * 0.5;
      ys[k] = (r + rng.next()) * spacing - spacing * 0.5;
    }
  const order = new Int32Array(count);
  for (let k = 0; k < count; k++) order[k] = k;
  for (let k = count - 1; k > 0; k--) {
    const j = rng.int(k + 1);
    const t = order[k] as number;
    order[k] = order[j] as number;
    order[j] = t;
  }
  for (let q = 0; q < count; q++) {
    const k = order[q] as number;
    const cx = xs[k] as number;
    const cy = ys[k] as number;
    const sp = (clamp(Math.floor(cy / f), 0, sh - 1) * sw + clamp(Math.floor(cx / f), 0, sw - 1)) * 4;
    // Variação sempre consumida (sequência estável), mesmo quando o ponto é pulado.
    // Variação ~normal barata (soma de 2 uniformes, desvio ≈ 1).
    const jh = (rng.next() + rng.next() - 1) * 2.45;
    const jl = (rng.next() + rng.next() - 1) * 2.45;
    const div = rng.next();
    const rad = (D / 2) * (0.8 + 0.35 * rng.next());
    if ((small[sp + 3] as number) < 64) continue;
    const r0 = (small[sp] as number) / 255;
    const g0 = (small[sp + 1] as number) / 255;
    const b0 = (small[sp + 2] as number) / 255;
    // Divisionismo: ~1/6 dos pontos com matiz vizinho (a mistura acontece no olho). Giro de matiz em volta do eixo
    // cinza (matriz de rotação, sem ida e volta por HSL) + saturação (afasta do cinza) + brilho variado.
    const ang = 2 * Math.PI * (jh * 0.02 + (div < 0.08 ? 0.06 : div > 0.92 ? -0.06 : 0));
    const ca = Math.cos(ang);
    const k1 = (1 - ca) / 3;
    const k2 = Math.sqrt(1 / 3) * Math.sin(ang);
    let cr = r0 * (ca + k1) + g0 * (k1 - k2) + b0 * (k1 + k2);
    let cg = r0 * (k1 + k2) + g0 * (ca + k1) + b0 * (k1 - k2);
    let cb = r0 * (k1 - k2) + g0 * (k1 + k2) + b0 * (ca + k1);
    const gray = (cr + cg + cb) / 3;
    const dl = jl * 0.05;
    cr = clamp01(gray + (cr - gray) * 1.4 + dl);
    cg = clamp01(gray + (cg - gray) * 1.4 + dl);
    cb = clamp01(gray + (cb - gray) * 1.4 + dl);
    // Disco antisserrilhado: miolo (d ≤ r − ½) pintado direto; só a borda calcula a cobertura.
    const R = rad + 0.5;
    const R2 = R * R;
    const ri = rad - 0.5;
    const ri2 = ri > 0 ? ri * ri : -1;
    const r255 = Math.round(cr * 255);
    const g255 = Math.round(cg * 255);
    const b255 = Math.round(cb * 255);
    const x0 = Math.max(0, Math.floor(cx - R));
    const x1 = Math.min(w - 1, Math.floor(cx + R));
    const y0 = Math.max(0, Math.floor(cy - R));
    const y1 = Math.min(h - 1, Math.floor(cy + R));
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      const dy2 = dy * dy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const d2 = dx * dx + dy2;
        if (d2 >= R2) continue;
        const p = (y * w + x) * 4;
        if (d2 <= ri2) {
          out[p] = r255;
          out[p + 1] = g255;
          out[p + 2] = b255;
          continue;
        }
        const cov = R - Math.sqrt(d2);
        out[p] = clamp255(lerp(out[p] as number, r255, cov));
        out[p + 1] = clamp255(lerp(out[p + 1] as number, g255, cov));
        out[p + 2] = clamp255(lerp(out[p + 2] as number, b255, cov));
      }
    }
  }
  return out;
}

/** Vitral: cacos de Voronoi com a cor média saturada, luz no centro de cada caco, vidro manchado e chumbo. */
function stainedGlass(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const C = sidePx(ctx.num('cell'), w, h, 4);
  const leadDes = ctx.num('lead') * Math.min(w, h);
  const leadW = Math.max(0.8, leadDes);
  const leadK = Math.min(1, leadDes / 0.8);
  const glow = ctx.num('glow');
  const vor = voronoi(w, h, C, ctx.seed, 0.95);
  const avg = cellAverages(src, vor.cell, vor.count);
  // Cor de vidro de cada caco: saturada e com brilho "de luz atravessando".
  const glass = new Float32Array(vor.count * 3);
  for (let k = 0; k < vor.count; k++) {
    const [hh, s, l] = rgbToHsl(
      (avg[k * 4] as number) / 255,
      (avg[k * 4 + 1] as number) / 255,
      (avg[k * 4 + 2] as number) / 255,
    );
    const [r, g, b] = hslToRgb(hh, Math.min(1, s * 1.5 + 0.12), 0.12 + 0.78 * l);
    glass[k * 3] = r;
    glass[k * 3 + 1] = g;
    glass[k * 3 + 2] = b;
  }
  const mottle = noiseField(w, h, C * 0.35, ctx.seed + 5, 2);
  const out = newImage(w, h);
  const half = leadW * 0.5;
  const step = Math.max(2, C);
  const { sites, cols, rows } = vor;
  for (let y = 0; y < h; y++) {
    const py = y + 0.5;
    const gr = Math.floor(py / step);
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const k = vor.cell[i] as number;
      const d1 = vor.d1[i] as number;
      // Distância EXATA à bissetriz mais próxima (chumbo de largura constante, sem cunhas nos vértices).
      const px = x + 0.5;
      const s1x = sites[k * 2] as number;
      const s1y = sites[k * 2 + 1] as number;
      const d1sq = (px - s1x) * (px - s1x) + (py - s1y) * (py - s1y);
      const gc = Math.floor(px / step);
      let e = Infinity;
      for (let dr = -1; dr <= 1; dr++) {
        const rr = gr + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -1; dc <= 1; dc++) {
          const cc = gc + dc;
          if (cc < 0 || cc >= cols) continue;
          const j = rr * cols + cc;
          if (j === k) continue;
          const s2x = sites[j * 2] as number;
          const s2y = sites[j * 2 + 1] as number;
          const sep = Math.hypot(s2x - s1x, s2y - s1y);
          if (sep < 1e-6) continue;
          const dd = ((px - s2x) * (px - s2x) + (py - s2y) * (py - s2y) - d1sq) / (2 * sep);
          if (dd < e) e = dd;
        }
      }
      const light = 1 + glow * (0.55 * (1 - smoothstep(0, C * 0.75, d1)) - 0.2);
      const tex = 0.9 + 0.2 * (mottle[i] as number);
      const lead = (1 - smoothstep(half - 0.5, half + 0.5, e)) * leadK;
      // Chumbo arredondado: um pouco mais claro no meio da tira.
      const leadShade = (30 + 50 * clamp01(1 - e / Math.max(0.5, half))) / 255;
      const p = i * 4;
      for (let c = 0; c < 3; c++) {
        const v = clamp01((glass[k * 3 + c] as number) * light * tex);
        out[p + c] = clamp255(lerp(v, leadShade, lead) * 255);
      }
      out[p + 3] = src[p + 3] as number;
    }
  }
  return out;
}

/** Distância perceptiva barata entre duas cores RGB (0..255) que não esmaga o croma (azul × amarelo, pele × cinza). */
function colorDist(r1: number, g1: number, b1: number, r2: number, g2: number, b2: number): number {
  // Espaço oponente: claridade + dois eixos de croma (vermelho–verde, amarelo–azul), o croma pesando o dobro.
  const dr = r1 - r2;
  const dg = g1 - g2;
  const db = b1 - b2;
  const dl = (dr + dg + db) / 3;
  const c1 = dr - dg;
  const c2 = (dr + dg) / 2 - db;
  return 9 * dl * dl + 2 * (c1 * c1 + c2 * c2);
}

/** Índice da cor da paleta mais próxima (empate: a de menor índice). */
function nearestColor(pal: Float64Array, K: number, r: number, g: number, b: number): number {
  let best = Infinity;
  let bj = 0;
  for (let j = 0; j < K; j++) {
    const d = colorDist(r, g, b, pal[j * 3] as number, pal[j * 3 + 1] as number, pal[j * 3 + 2] as number);
    if (d < best) {
      best = d;
      bj = j;
    }
  }
  return bj;
}

/**
 * Paleta de `K` cores das células vivas (`rgb` 3 por célula). Início pelo ponto mais distante (a 1ª é a célula mais
 * perto da média; cada próxima, a mais longe das já escolhidas — os extremos de croma entram cedo), 8 rodadas de
 * k-médias e, no fim, cada cor encaixa na célula real mais próxima do seu centro. Determinístico.
 */
function palette(rgb: Float32Array, live: readonly number[], K: number): Float64Array {
  const pal = new Float64Array(K * 3);
  const L = live.length;
  if (L === 0) return pal;
  // Amostra determinística (no máximo ~6.000 células): o início pelo ponto mais distante é O(K·N).
  const step = Math.max(1, Math.floor(L / 6000));
  const pick: number[] = [];
  for (let i = 0; i < L; i += step) pick.push(live[i] as number);
  let mr = 0;
  let mg = 0;
  let mb = 0;
  for (const k of pick) {
    mr += rgb[k * 3] as number;
    mg += rgb[k * 3 + 1] as number;
    mb += rgb[k * 3 + 2] as number;
  }
  mr /= pick.length;
  mg /= pick.length;
  mb /= pick.length;
  const dmin = new Float64Array(pick.length).fill(Infinity);
  let first = 0;
  let fd = Infinity;
  for (let i = 0; i < pick.length; i++) {
    const k = pick[i] as number;
    const d = colorDist(rgb[k * 3] as number, rgb[k * 3 + 1] as number, rgb[k * 3 + 2] as number, mr, mg, mb);
    if (d < fd) {
      fd = d;
      first = i;
    }
  }
  // Cores RESERVADAS (não andam no k-médias): as de croma mais forte — um detalhe pequeno e saturado (olho lilás,
  // laço, boca) não pode ser engolido pelos cinzas da maior parte da figura.
  const sat = (k: number): number =>
    Math.max(rgb[k * 3] as number, rgb[k * 3 + 1] as number, rgb[k * 3 + 2] as number) -
    Math.min(rgb[k * 3] as number, rgb[k * 3 + 1] as number, rgb[k * 3 + 2] as number);
  const bySat = pick.map((_, i) => i).sort((a, b) => sat(pick[b] as number) - sat(pick[a] as number) || a - b);
  const reserved: number[] = [];
  if (K >= 6 && bySat.length > 0) {
    const top = bySat.slice(0, Math.max(1, Math.ceil(bySat.length * 0.03)));
    const i1 = top[Math.min(top.length - 1, Math.floor(bySat.length * 0.005))] as number;
    if (sat(pick[i1] as number) >= 48) {
      reserved.push(i1);
      const k1 = pick[i1] as number;
      let i2 = -1;
      let far = 0;
      for (const i of top) {
        const k = pick[i] as number;
        const d = colorDist(
          rgb[k * 3] as number,
          rgb[k * 3 + 1] as number,
          rgb[k * 3 + 2] as number,
          rgb[k1 * 3] as number,
          rgb[k1 * 3 + 1] as number,
          rgb[k1 * 3 + 2] as number,
        );
        if (d > far) {
          far = d;
          i2 = i;
        }
      }
      if (i2 >= 0 && far > 9 * 60 * 60) reserved.push(i2);
    }
  }
  const R = reserved.length;
  let cur = first;
  for (let j = 0; j < K; j++) {
    if (j < R) cur = reserved[j] as number;
    const k = pick[cur] as number;
    pal[j * 3] = rgb[k * 3] as number;
    pal[j * 3 + 1] = rgb[k * 3 + 1] as number;
    pal[j * 3 + 2] = rgb[k * 3 + 2] as number;
    let far = -1;
    for (let i = 0; i < pick.length; i++) {
      const q = pick[i] as number;
      const d = colorDist(
        rgb[q * 3] as number,
        rgb[q * 3 + 1] as number,
        rgb[q * 3 + 2] as number,
        pal[j * 3] as number,
        pal[j * 3 + 1] as number,
        pal[j * 3 + 2] as number,
      );
      if (d < (dmin[i] as number)) dmin[i] = d;
      if ((dmin[i] as number) > far) {
        far = dmin[i] as number;
        cur = i;
      }
    }
  }
  const sum = new Float64Array(K * 4);
  for (let it = 0; it < 8; it++) {
    sum.fill(0);
    for (const k of live) {
      const j = nearestColor(pal, K, rgb[k * 3] as number, rgb[k * 3 + 1] as number, rgb[k * 3 + 2] as number);
      sum[j * 4] = (sum[j * 4] as number) + (rgb[k * 3] as number);
      sum[j * 4 + 1] = (sum[j * 4 + 1] as number) + (rgb[k * 3 + 1] as number);
      sum[j * 4 + 2] = (sum[j * 4 + 2] as number) + (rgb[k * 3 + 2] as number);
      sum[j * 4 + 3] = (sum[j * 4 + 3] as number) + 1;
    }
    for (let j = R; j < K; j++) {
      const m = sum[j * 4 + 3] as number;
      if (m > 0) for (let q = 0; q < 3; q++) pal[j * 3 + q] = (sum[j * 4 + q] as number) / m;
    }
  }
  // Encaixe na célula real mais próxima (a linha é uma cor que EXISTE na imagem).
  for (let j = R; j < K; j++) {
    let best = Infinity;
    let bk = -1;
    for (const k of live) {
      const d = colorDist(
        rgb[k * 3] as number,
        rgb[k * 3 + 1] as number,
        rgb[k * 3 + 2] as number,
        pal[j * 3] as number,
        pal[j * 3 + 1] as number,
        pal[j * 3 + 2] as number,
      );
      if (d < best) {
        best = d;
        bk = k;
      }
    }
    if (bk >= 0) for (let q = 0; q < 3; q++) pal[j * 3 + q] = rgb[bk * 3 + q] as number;
  }
  return pal;
}

/** Ponto-Cruz: grade de pontos em X com cores de linha de uma paleta (k-médias), sobre tecido de trama aberta. */
function crossStitch(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  // Célula INTEIRA (px): fracionária, alternava 5 e 6 px e o X saía torto (grade clara por cima de tudo).
  const c = Math.max(4, Math.round(sidePx(ctx.num('cell'), w, h, 3)));
  const K = Math.max(2, Math.round(ctx.num('colors')));
  const [fr, fg, fb] = parseColor(ctx.str('fabric'));
  const cols = Math.ceil(w / c);
  const rows = Math.ceil(h / c);
  const cells = cols * rows;
  // Grade centralizada: as sobras (células cortadas) ficam divididas entre as duas bordas.
  const ox = Math.floor((cols * c - w) / 2);
  const oy = Math.floor((rows * c - h) / 2);
  // Cor média e cobertura de cada célula.
  const acc = new Float64Array(cells * 5);
  for (let y = 0; y < h; y++) {
    const cy = Math.min(rows - 1, Math.floor((y + oy) / c));
    for (let x = 0; x < w; x++) {
      const cx = Math.min(cols - 1, Math.floor((x + ox) / c));
      const k = (cy * cols + cx) * 5;
      const p = (y * w + x) * 4;
      const a = src[p + 3] as number;
      acc[k] = (acc[k] as number) + (src[p] as number) * a;
      acc[k + 1] = (acc[k + 1] as number) + (src[p + 1] as number) * a;
      acc[k + 2] = (acc[k + 2] as number) + (src[p + 2] as number) * a;
      acc[k + 3] = (acc[k + 3] as number) + a;
      acc[k + 4] = (acc[k + 4] as number) + 1;
    }
  }
  const cellRgb = new Float32Array(cells * 3);
  const on = new Uint8Array(cells);
  const live: number[] = [];
  for (let k = 0; k < cells; k++) {
    const a = acc[k * 5 + 3] as number;
    const cnt = acc[k * 5 + 4] as number;
    if (cnt > 0 && a / cnt >= 127.5) {
      on[k] = 1;
      live.push(k);
      cellRgb[k * 3] = (acc[k * 5] as number) / a;
      cellRgb[k * 3 + 1] = (acc[k * 5 + 1] as number) / a;
      cellRgb[k * 3 + 2] = (acc[k * 5 + 2] as number) / a;
    }
  }
  // Paleta de linhas tirada DA PRÓPRIA imagem: k-médias com distância perceptiva (pesos 2/4/3 — o azul e o amarelo
  // não se confundem como na luminância) iniciado pelo PONTO MAIS DISTANTE (pega os extremos de croma: a boca
  // vermelha, o sol amarelo, o laço lilás) e, no fim, cada linha vira a cor de célula REAL mais próxima do centro
  // (nada de média acinzentada entre cores distantes).
  const pal = palette(cellRgb, live, K);
  const assign = new Int32Array(cells);
  for (const k of live)
    assign[k] = nearestColor(
      pal,
      K,
      cellRgb[k * 3] as number,
      cellRgb[k * 3 + 1] as number,
      cellRgb[k * 3 + 2] as number,
    );
  const HW = 0.23;
  const SQ2 = Math.SQRT1_2;
  const TW = Math.PI * 7;
  // Tabelas por coluna e por linha (u, v e o que depende só deles): o laço por pixel fica só com somas e produtos.
  const colU = new Float32Array(w);
  const colC = new Int32Array(w);
  const colDu2 = new Float32Array(w);
  const colSin = new Float32Array(w);
  const colCos = new Float32Array(w);
  const colW = new Uint8Array(w);
  for (let x = 0; x < w; x++) {
    const cx = Math.min(cols - 1, Math.floor((x + ox) / c));
    const u = (x + ox + 0.5) / c - cx;
    colU[x] = u;
    colC[x] = cx;
    colDu2[x] = Math.min(u, 1 - u) ** 2;
    colSin[x] = Math.sin(u * TW);
    colCos[x] = Math.cos(u * TW);
    colW[x] = Math.floor(u * 4) & 1;
  }
  const vary = new Float32Array(cells);
  for (let k = 0; k < cells; k++) vary[k] = 1 + (hash2(k % cols, Math.floor(k / cols), ctx.seed) - 0.5) * 0.12;
  const out = newImage(w, h);
  for (let y = 0; y < h; y++) {
    const cy = Math.min(rows - 1, Math.floor((y + oy) / c));
    const v = (y + oy + 0.5) / c - cy;
    const dv2 = Math.min(v, 1 - v) ** 2;
    const sv = Math.sin(v * TW);
    const cv = Math.cos(v * TW);
    const wv = Math.floor(v * 4) & 1;
    for (let x = 0; x < w; x++) {
      const u = colU[x] as number;
      const k = cy * cols + (colC[x] as number);
      const p = (y * w + x) * 4;
      // Tecido (Aida): trama em xadrez fino + furos nos cantos das células.
      const weave = 0.95 + 0.05 * (((colW[x] as number) + wv) & 1);
      const hole = 1 - 0.3 * (1 - smoothstep(0.05, 0.16, Math.sqrt((colDu2[x] as number) + dv2)));
      let r = (fr * weave * hole) / 255;
      let g = (fg * weave * hole) / 255;
      let b = (fb * weave * hole) / 255;
      if (on[k] === 1) {
        const j = assign[k] as number;
        const tr = (pal[j * 3] as number) / 255;
        const tg = (pal[j * 3 + 1] as number) / 255;
        const tb = (pal[j * 3 + 2] as number) / 255;
        const vk = vary[k] as number;
        // As pernas do X vão de furo a furo (canto a canto); o tecido aparece nos 4 triângulos entre elas.
        const dUnder = Math.abs(u - v) * SQ2; // "\" — perna de baixo
        const dTop = Math.abs(u + v - 1) * SQ2; // "/" — perna de cima
        const covTop = clamp01((HW - dTop) * c + 0.5);
        const covUnder = clamp01((HW - dUnder) * c + 0.5);
        if (covUnder > 0) {
          // Perfil arredondado do fio + torção (listras ao longo do fio: sen((u+v)·7π) pela soma de arcos).
          const twist = (colSin[x] as number) * cv + (colCos[x] as number) * sv;
          const t = dUnder / HW;
          const m = (1 - 0.4 * t * t) * (0.9 + 0.1 * twist) * (1 - 0.25 * (1 - smoothstep(HW, HW * 1.6, dTop))) * vk;
          r = lerp(r, tr * m, covUnder);
          g = lerp(g, tg * m, covUnder);
          b = lerp(b, tb * m, covUnder);
        }
        if (covTop > 0) {
          const twist = (colSin[x] as number) * cv - (colCos[x] as number) * sv;
          const t = dTop / HW;
          const m = (1 - 0.35 * t * t) * (0.92 + 0.08 * twist) * 1.04 * vk;
          r = lerp(r, tr * m, covTop);
          g = lerp(g, tg * m, covTop);
          b = lerp(b, tb * m, covTop);
        }
        out[p + 3] = 255;
      } else out[p + 3] = 0;
      out[p] = clamp255(r * 255);
      out[p + 1] = clamp255(g * 255);
      out[p + 2] = clamp255(b * 255);
    }
  }
  // Imagem opaca: todas as células ficam (o tecido aparece nos vãos). Com alfa: só as células da figura.
  return out;
}

/** Planta Azul: linhas brancas (bordas) e hachura nas sombras sobre papel azul com grade técnica. */
function blueprint(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const side = Math.min(w, h);
  // Traços mais finos que o mínimo desenhável (prévias pequenas) viram OPACIDADE: a cobertura média se mantém.
  const lwDes = ctx.num('lineWidth') * side;
  const G = sidePx(ctx.num('grid'), w, h);
  const [pr, pg, pb] = parseColor(ctx.str('paper'));
  const s = Math.max(0.6, lwDes * 0.9);
  const inkK = Math.min(1, (lwDes * 0.9) / 0.6);
  const lb = lumaBlur(src, w, h, s);
  const ink = inkFromPlanes(lb.L, lb.A, w, h, s, 0.05, 0.13);
  const L = stretched(lb.L, src);
  const tex = noiseField(w, h, side * 0.02, FIXED_SEED + 3, 2);
  const hatchPDes = side * 0.008;
  const hatchP = Math.max(3, hatchPDes);
  const hatchWDes = lwDes * 0.6;
  const hatchW = Math.max(0.5, hatchWDes);
  const hatchK = Math.min(1, (hatchWDes / hatchPDes) * (hatchP / hatchW));
  const gridW = Math.max(0.5, lwDes * 0.5);
  const gridK = Math.min(1, (lwDes * 0.5) / 0.5);
  const WHITE = [236, 244, 255] as const;
  const out = newImage(w, h);
  const cxm = w / 2;
  const cym = h / 2;
  const maxR = Math.hypot(cxm, cym);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let gridA = 0;
      if (G >= 2) {
        const fx = (x + 0.5) % G;
        const fy = (y + 0.5) % G;
        const dxl = Math.min(fx, G - fx);
        const dyl = Math.min(fy, G - fy);
        const mx = Math.round((x + 0.5) / G) % 5 === 0;
        const my = Math.round((y + 0.5) / G) % 5 === 0;
        const ax = clamp01(gridW - dxl + 0.5) * (mx ? 0.34 : 0.16);
        const ay = clamp01(gridW - dyl + 0.5) * (my ? 0.34 : 0.16);
        gridA = Math.max(ax, ay) * gridK;
      }
      // Hachura diagonal nas sombras (desenho técnico).
      const dark = 1 - smoothstep(0.15, 0.38, L[i] as number);
      let hatchA = 0;
      if (dark > 0) {
        const ft = ((x + y) / Math.SQRT2) % hatchP;
        hatchA = clamp01(hatchW - Math.min(ft, hatchP - ft) + 0.5) * dark * 0.4 * hatchK;
      }
      const a = Math.max((ink[i] as number) * inkK, gridA, hatchA);
      // Papel: textura leve e cantos um pouco mais escuros.
      const vig = 1 - 0.18 * smoothstep(0.55, 1, Math.hypot(x - cxm, y - cym) / maxR);
      const t = (0.94 + 0.12 * (tex[i] as number)) * vig;
      const p = i * 4;
      out[p] = clamp255(lerp(pr * t, WHITE[0], a));
      out[p + 1] = clamp255(lerp(pg * t, WHITE[1], a));
      out[p + 2] = clamp255(lerp(pb * t, WHITE[2], a));
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Quadrinhos: cel shading (luminosidade em faixas sobre a cor saturada) + contorno de nanquim. */
function comic(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const levels = Math.round(ctx.num('levels'));
  const o = sidePx(ctx.num('outline'), w, h);
  const sat = ctx.num('saturation');
  const side = Math.min(w, h);
  const flat = kuwahara(src, w, h, Math.max(1, side * 0.004));
  const ink = o > 0 ? edgeInk(src, w, h, Math.max(0.6, o * 0.7), 0.07, 0.15) : null;
  const inkK = Math.min(1, (o * 0.7) / 0.6);
  // Luminosidade SUAVIZADA só para escolher a faixa: o ruído fino de foto não salpica (sal e pimenta) a passagem
  // entre duas faixas num degradê; a cor de cada pixel continua a dele.
  const n = w * h;
  // Fechamento 28/10: a faixa sai da luminosidade da ENTRADA (ruído branco, que a média apaga; a do Kuwahara vem em
  // manchas) com DOIS desfoques ponderados pelo alfa (o transparente não escurece a borda): o LARGO (σ ≈ 0,006 do lado)
  // nas áreas lisas — uma área chapada saturada com ruído (flor vermelha) parada em cima do limiar não mancha mais
  // —, e o CURTO (σ ≈ 0,0015) perto das bordas de verdade, onde os dois discordam: o largo ali criaria um anel.
  const la = new Float32Array(n);
  const aw = new Float32Array(n);
  for (let i = 0, q = 0; i < n; i++, q += 4) {
    const r0 = src[q] as number;
    const g0 = src[q + 1] as number;
    const b0 = src[q + 2] as number;
    const a = (src[q + 3] as number) / 255;
    aw[i] = a;
    la[i] = ((Math.max(r0, g0, b0) + Math.min(r0, g0, b0)) / 510) * a;
  }
  const sSmall = Math.max(0.8, side * 0.0015);
  const sBig = Math.max(1.5, side * 0.006);
  // Imagem opaca (fundos): os pesos valem 1 em toda parte — dois desfoques a menos. O largo roda reduzido.
  let opaque = true;
  for (let i = 0; i < n && opaque; i++) if ((aw[i] as number) < 1) opaque = false;
  const laS = blurPlaneFast(la, w, h, sSmall);
  const awS = opaque ? null : blurPlaneFast(aw, w, h, sSmall);
  const laB = blurPlaneCoarse(la, w, h, sBig);
  const awB = opaque ? null : blurPlaneCoarse(aw, w, h, sBig);
  const ls = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dS = awS ? (awS[i] as number) : 1;
    const dB = awB ? (awB[i] as number) : 1;
    // Peso ~0 = pixel transparente (o despacho guarda o alfa 0): qualquer faixa serve.
    const vS = dS > 1e-4 ? (laS[i] as number) / dS : 0;
    const vB = dB > 1e-4 ? (laB[i] as number) / dB : vS;
    ls[i] = lerp(vB, vS, smoothstep(0.012, 0.03, Math.abs(vB - vS)));
  }
  // Índice de faixa por pixel; um pixel SOLTO numa faixa diferente da dos 4 vizinhos (que concordam entre si) entra
  // na faixa deles — divisa de duas cores de luminosidade parecida, parada no limiar, não vira pontilhado.
  const band = new Float32Array(n);
  for (let i = 0; i < n; i++) band[i] = softBand(ls[i] as number, levels, 0.1);
  if (w >= 3 && h >= 3) {
    const fixed = band.slice();
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const bi = band[i] as number;
        const a0 = band[i - 1] as number;
        // Rejeição barata: solto exige |b − vizinho| > 0,25 (quase nenhum pixel passa daqui).
        if (bi - a0 <= 0.25 && a0 - bi <= 0.25) continue;
        const a1 = band[i + 1] as number;
        const a2 = band[i - w] as number;
        const a3 = band[i + w] as number;
        const mx = Math.max(a0, a1, a2, a3);
        const mn = Math.min(a0, a1, a2, a3);
        const mean = (a0 + a1 + a2 + a3) / 4;
        if (mx - mn < 0.25 && Math.abs(bi - mean) > 0.5) fixed[i] = mean;
      }
    band.set(fixed);
  }
  const out = newImage(w, h);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    let r = (flat[p] as number) / 255;
    let g = (flat[p + 1] as number) / 255;
    let b = (flat[p + 2] as number) / 255;
    // Na divisa entre duas cores de luminosidade parecida (vaso verde no mar azul) o Kuwahara às vezes devolve a
    // MISTURA das duas (pontos verde-azulados na borda): longe demais do pixel de entrada, volta para ele.
    const dFlat = Math.max(
      Math.abs((flat[p] as number) - (src[p] as number)),
      Math.abs((flat[p + 1] as number) - (src[p + 1] as number)),
      Math.abs((flat[p + 2] as number) - (src[p + 2] as number)),
    );
    if (dFlat > 32) {
      const t = smoothstep(32, 64, dFlat);
      r = lerp(r, (src[p] as number) / 255, t);
      g = lerp(g, (src[p + 1] as number) / 255, t);
      b = lerp(b, (src[p + 2] as number) / 255, t);
    }
    // Saturação: afasta do cinza (luminosidade HSL) — sem ida e volta por HSL (mais barato, mesmo visual).
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const l = (mx + mn) / 2;
    let boost = 1 + sat * 1.3;
    // Grampo: nenhum canal sai de 0..1 ao saturar.
    if (mx > l) boost = Math.min(boost, (1 - l) / (mx - l));
    if (mn < l) boost = Math.min(boost, l / (l - mn));
    r = l + (r - l) * boost;
    g = l + (g - l) * boost;
    b = l + (b - l) * boost;
    // Faixas de luminosidade centradas: a média da imagem quase não muda (só fica chapada).
    const lq = ((band[i] as number) + 0.5) / levels;
    if (lq <= l) {
      const m = l > 1e-4 ? lq / l : 0;
      r *= m;
      g *= m;
      b *= m;
    } else {
      const m = l < 1 - 1e-4 ? (1 - lq) / (1 - l) : 0;
      r = 1 - (1 - r) * m;
      g = 1 - (1 - g) * m;
      b = 1 - (1 - b) * m;
    }
    const k = ink ? (ink[i] as number) * inkK : 0;
    out[p] = clamp255(lerp(r * 255, INK[0], k));
    out[p + 1] = clamp255(lerp(g * 255, INK[1], k));
    out[p + 2] = clamp255(lerp(b * 255, INK[2], k));
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Mangá: papel branco, nanquim nas sombras, retícula de pontos (45°) nos meios-tons e contorno — sem cor. */
function manga(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const T = sidePx(ctx.num('tone'), w, h, 2.5);
  const inkDes = ctx.num('ink') * Math.min(w, h) * 0.8;
  const inkK = Math.min(1, inkDes / 0.6);
  const levels = Math.round(ctx.num('levels'));
  const side = Math.min(w, h);
  const L = stretched(lumaBlur(src, w, h, Math.max(0.6, side * 0.0015)).L, src);
  const ink = edgeInk(src, w, h, Math.max(0.6, inkDes), 0.06, 0.14);
  // Faixas: nanquim (< INK_T), (levels − 1) retículas de cobertura decrescente, papel (> PAPER_T).
  const INK_T = 0.16;
  const PAPER_T = 0.7;
  const tones = levels - 1;
  const coverageAt = (v: number): number => {
    if (v < INK_T) return 1;
    if (v > PAPER_T) return 0;
    const x = ((v - INK_T) / (PAPER_T - INK_T)) * tones;
    const k = Math.min(tones - 1, Math.floor(x));
    return tones <= 1 ? 0.4 : 0.55 - (0.37 * k) / (tones - 1);
  };
  const out = newImage(w, h);
  const SOFT = 0.025;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const v = L[i] as number;
      // Transição suave entre faixas (média das coberturas vizinhas): sem degrau serrilhado.
      const cov = (coverageAt(v - SOFT) + 2 * coverageAt(v) + coverageAt(v + SOFT)) / 4;
      let k: number;
      if (cov >= 0.999) k = 1;
      else if (cov <= 0.001) k = 0;
      else {
        const solid = smoothstep(0.62, 0.95, cov);
        k = lerp(halftoneDot(x + 0.5, y + 0.5, T, Math.PI / 4, cov), 1, solid);
      }
      k = Math.max(k, (ink[i] as number) * inkK);
      const g = lerp(250, 18, k);
      const p = i * 4;
      out[p] = clamp255(g);
      out[p + 1] = clamp255(g);
      out[p + 2] = clamp255(g + 2 * (1 - k));
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Paletas do Pop Art por faixa de luminância (escuro → claro). `dots` = faixas com pontos Ben-Day (cor, fundo). */
const POP = {
  warhol: {
    bands: ['#24104F', '#E8187C', '#FF8A1F', '#FFE53B'],
    dots: [-1, -1, 1, -1] as readonly number[],
    dotBg: '#FFE53B',
  },
  lichtenstein: {
    bands: ['#101014', '#1A4FB0', '#E3241B', '#FFD60A', '#FFF7E0'],
    dots: [-1, -1, 1, -1, -1] as readonly number[],
    dotBg: '#FFF7E0',
  },
} as const;

/** Pop Art: luminância em faixas de cores berrantes chapadas, pontos Ben-Day nas faixas médias e contorno grosso. */
function popArt(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const scheme = ctx.str('scheme') === 'lichtenstein' ? POP.lichtenstein : POP.warhol;
  const dots = ctx.bool('dots');
  const cell = sidePx(ctx.num('cell'), w, h, 2.5);
  const side = Math.min(w, h);
  // Uma só luminância desfocada serve às faixas e ao contorno (as faixas + o contorno já achatam a imagem).
  const s = Math.max(0.8, side * 0.0024);
  const inkK = Math.min(1, (side * 0.0024) / 0.8);
  const lb = lumaBlur(src, w, h, s);
  const ink = inkFromPlanes(lb.L, lb.A, w, h, s, 0.06, 0.13);
  const L = stretched(lb.L, src);
  const pal = scheme.bands.map(rgb01);
  const bg = rgb01(scheme.dotBg);
  const nb = pal.length;
  const out = newImage(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const bandF = softBand(L[i] as number, nb, 0.12);
      const k0 = Math.floor(bandF);
      const t = bandF - k0;
      const k1 = Math.min(nb - 1, k0 + 1);
      const colorOf = (k: number): readonly [number, number, number] => {
        const c = pal[k] as [number, number, number];
        if (!dots || scheme.dots[k] !== 1) return c;
        // Ben-Day: pontos da cor da faixa sobre o fundo claro (grade a 45°, cobertura ~45 %).
        const d = halftoneDot(x + 0.5, y + 0.5, cell, Math.PI / 4, 0.45);
        return [lerp(bg[0], c[0], d), lerp(bg[1], c[1], d), lerp(bg[2], c[2], d)];
      };
      const a = colorOf(k0);
      const b = t > 0 ? colorOf(k1) : a;
      const kk = (ink[i] as number) * inkK;
      const p = i * 4;
      for (let c = 0; c < 3; c++) out[p + c] = clamp255(lerp(lerp(a[c] as number, b[c] as number, t) * 255, 12, kk));
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Silhueta: a figura vira sombra chapada com luz de contorno (pelo alfa; em imagem opaca, pela luminância). */
function silhouette(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const [cr, cg, cb] = parseColor(ctx.str('color'));
  const [rr, rg, rb] = parseColor(ctx.str('rimColor'));
  const rim = ctx.num('rim');
  const rimW = sidePx(0.016, w, h, 1);
  const out = newImage(w, h);
  const n = w * h;
  if (hasTransparency(src)) {
    // Distância de cada pixel da figura até o lado de fora: perto da borda = luz de contorno.
    const dIn = distanceTransform((i) => (src[i * 4 + 3] as number) < 128, w, h);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      const d = dIn[i] as number;
      const t = d === Infinity ? 0 : clamp01(rim * 2.6 * Math.exp(-d / rimW));
      out[p] = clamp255(lerp(cr, rr, t));
      out[p + 1] = clamp255(lerp(cg, rg, t));
      out[p + 2] = clamp255(lerp(cb, rb, t));
      out[p + 3] = src[p + 3] as number;
    }
    return out;
  }
  // Opaca: o escuro vira sombra (contraluz) e o claro fica como céu; luz nas bordas do lado escuro. A luminância é
  // suavizada antes do limiar (o ruído fino não vira salpicado no halo do sol nem no chão).
  const L = stretched(binomial3(lumaPlane(src, w, h), w, h), src);
  const Lb = blurPlaneCoarse(L, w, h, rimW);
  const cc = [cr, cg, cb];
  const rc = [rr, rg, rb];
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const v = L[i] as number;
    const t = smoothstep(0.4, 0.6, v);
    const glowT = clamp01(rim * 2.5 * Math.max(0, (Lb[i] as number) - v) * (1 - t));
    for (let c = 0; c < 3; c++) {
      const base = lerp(cc[c] as number, (src[p + c] as number) * 0.9 + 25, t);
      out[p + c] = clamp255(lerp(base, rc[c] as number, glowT));
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Suavização binomial 3×3 ([1 2 1]⊗[1 2 1]/16, bordas replicadas): corta o ruído de pixel por ~2/3, quase de graça. */
function binomial3(pl: Float32Array, w: number, h: number): Float32Array {
  const t = new Float32Array(pl.length);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const l = pl[r + (x > 0 ? x - 1 : 0)] as number;
      const rr = pl[r + (x < w - 1 ? x + 1 : x)] as number;
      t[r + x] = (l + 2 * (pl[r + x] as number) + rr) * 0.25;
    }
  }
  const out = new Float32Array(pl.length);
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : 0) * w;
    const dn = (y < h - 1 ? y + 1 : y) * w;
    const r = y * w;
    for (let x = 0; x < w; x++)
      out[r + x] = ((t[up + x] as number) + 2 * (t[r + x] as number) + (t[dn + x] as number)) * 0.25;
  }
  return out;
}

/** Distância com sinal a um retângulo de cantos arredondados (centro na origem; meia largura/altura; raio). */
function sdRoundRect(px: number, py: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(px) - (hw - r);
  const qy = Math.abs(py) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

/** Contorno de Adesivo: borda opaca em volta da figura (dentro do quadro) + sombra suave deslocada. */
/** Quanto o fio de corte escurece a cor do contorno (≈ #0000002E por cima do branco). */
const RIM_DARK = 0.18;

function stickerOutline(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const W = sidePx(ctx.num('width'), w, h, 1);
  const [or, og, ob] = parseColor(ctx.str('color'));
  const shadow = ctx.num('shadow');
  const n = w * h;
  const out = newImage(w, h);
  // Fio de corte: uma linha fina e translúcida escura na borda EXTERNA do contorno (como num adesivo recortado de
  // verdade) — o contorno branco aparece mesmo sobre fundo claro (xadrez, papel, céu).
  const rimPx = Math.max(1, W * 0.08);
  const rimOf = (dOut: number): number => RIM_DARK * clamp01(1 - Math.abs(dOut + rimPx * 0.75) / (rimPx * 0.75));
  if (!hasTransparency(src)) {
    // Imagem opaca: vira um adesivo retangular — moldura de largura W para dentro e cantos arredondados.
    const R = W * 2;
    const ri = Math.max(0.5, R - W);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const px = x + 0.5;
        const py = y + 0.5;
        const dOuter = sdRoundRect(px - w / 2, py - h / 2, w / 2, h / 2, R);
        const dInner = sdRoundRect(px - w / 2, py - h / 2, w / 2 - W, h / 2 - W, ri);
        const imgA = clamp01(0.5 - dInner);
        const dk = 1 - rimOf(dOuter);
        out[p] = clamp255(lerp(or * dk, src[p] as number, imgA));
        out[p + 1] = clamp255(lerp(og * dk, src[p + 1] as number, imgA));
        out[p + 2] = clamp255(lerp(ob * dk, src[p + 2] as number, imgA));
        out[p + 3] = clamp255(clamp01(0.5 - dOuter) * 255);
      }
    return out;
  }
  const d = distanceToShape(src, w, h, 128);
  // Camada do contorno (antisserrilhada pela distância).
  const ring = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const dd = d[i] as number;
    ring[i] = dd === Infinity ? 0 : clamp01(W - dd + 0.5);
  }
  let shadowA: Float32Array | null = null;
  if (shadow > 0) {
    const sb = blurPlaneCoarse(ring, w, h, W * 0.45);
    const ox = Math.round(W * 0.3);
    const oy = Math.round(W * 0.45);
    shadowA = new Float32Array(n);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const sx = x - ox;
        const sy = y - oy;
        if (sx >= 0 && sy >= 0) shadowA[y * w + x] = (sb[sy * w + sx] as number) * shadow * 0.65;
      }
  }
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    // Fundo: sombra (preta) → contorno (cor) → figura (por cima, com o seu alfa).
    let a = shadowA ? (shadowA[i] as number) : 0;
    let r = 0;
    let g = 0;
    let b = 0;
    const ra = ring[i] as number;
    if (ra > 0) {
      const na = ra + a * (1 - ra);
      const dk = 1 - rimOf((d[i] as number) - W);
      r = (or * dk * ra) / na;
      g = (og * dk * ra) / na;
      b = (ob * dk * ra) / na;
      a = na;
    }
    const fa = (src[p + 3] as number) / 255;
    if (fa > 0) {
      const na = fa + a * (1 - fa);
      r = ((src[p] as number) * fa + r * a * (1 - fa)) / na;
      g = ((src[p + 1] as number) * fa + g * a * (1 - fa)) / na;
      b = ((src[p + 2] as number) * fa + b * a * (1 - fa)) / na;
      a = na;
    }
    out[p] = clamp255(r);
    out[p + 1] = clamp255(g);
    out[p + 2] = clamp255(b);
    out[p + 3] = clamp255(a * 255);
  }
  return out;
}

/** Aura: brilho colorido que sai da figura (exp(−d/raio)), com chamas opcionais subindo; em opaca, pelo claro. */
function outerAura(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const R = sidePx(ctx.num('radius'), w, h, 1);
  const [ar, ag, ab] = parseColor(ctx.str('color'));
  const strength = ctx.num('strength');
  const flames = ctx.num('flames');
  const n = w * h;
  // Chamas: ruído ALONGADO na vertical (línguas de fogo), gerado numa grade comprimida 3× em y.
  const fl = flames > 0 ? stretchedNoise(w, h, R * 0.6, 3, ctx.seed + 77) : null;
  // Variação sutil da intensidade (a aura "respira") mesmo sem chamas.
  const shimmer = noiseField(w, h, R * 1.5, ctx.seed + 5, 2);
  const out = newImage(w, h);
  const hot = (t: number, base: number): number => lerp(base, 255, t * t * 0.7);
  if (!hasTransparency(src)) {
    // Opaca: as áreas claras emitem a aura (brilho colorido em "tela").
    const L = lumaPlane(src, w, h);
    const m = new Float32Array(n);
    for (let i = 0; i < n; i++) m[i] = smoothstep(0.6, 0.92, L[i] as number);
    const g = blurPlaneCoarse(m, w, h, R * 0.8);
    for (let i = 0; i < n; i++) {
      const p = i * 4;
      let k = clamp01((g[i] as number) * strength * 1.8 * (0.8 + 0.4 * (shimmer[i] as number)));
      if (fl) k = clamp01(k * (1 + flames * 1.4 * ((fl[i] as number) - 0.45)));
      out[p] = clamp255(255 - (255 - (src[p] as number)) * (1 - (ar / 255) * k));
      out[p + 1] = clamp255(255 - (255 - (src[p + 1] as number)) * (1 - (ag / 255) * k));
      out[p + 2] = clamp255(255 - (255 - (src[p + 2] as number)) * (1 - (ab / 255) * k));
      out[p + 3] = src[p + 3] as number;
    }
    return out;
  }
  const d = distanceToShape(src, w, h, 64);
  // Com chamas, a aura sobe: distância também à figura deslocada para CIMA (o brilho se estica acima dela).
  let dUp: Float32Array | null = null;
  if (fl) {
    const shift = Math.max(1, Math.round(R * 2.5 * flames));
    dUp = distanceTransform(
      (i) => {
        const ys = Math.floor(i / w) + shift;
        return ys < h && (src[(ys * w + (i % w)) * 4 + 3] as number) >= 64;
      },
      w,
      h,
    );
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      let dd = d[i] as number;
      let glow = 0;
      if (dUp) dd = lerp(dd, Math.min(dd, (dUp[i] as number) + R * 0.5), flames);
      if (dd !== Infinity) {
        let rr = R * (0.85 + 0.3 * (shimmer[i] as number));
        if (fl) {
          // Línguas de fogo: o raio oscila forte com o ruído alongado.
          rr *= 1 + flames * (3 * (fl[i] as number) - 1.3);
          rr = Math.max(R * 0.12, rr);
        }
        glow = clamp01(Math.exp(-dd / rr) * strength * 1.4);
      }
      // Núcleo mais quente (perto da figura tende ao branco).
      const core = clamp01(Math.exp(-dd / (R * 0.25)));
      let r = hot(core, ar);
      let g = hot(core, ag);
      let b = hot(core, ab);
      let a = glow;
      const fa = (src[p + 3] as number) / 255;
      if (fa > 0) {
        const na = fa + a * (1 - fa);
        r = ((src[p] as number) * fa + r * a * (1 - fa)) / na;
        g = ((src[p + 1] as number) * fa + g * a * (1 - fa)) / na;
        b = ((src[p + 2] as number) * fa + b * a * (1 - fa)) / na;
        a = na;
      }
      out[p] = clamp255(r);
      out[p + 1] = clamp255(g);
      out[p + 2] = clamp255(b);
      out[p + 3] = clamp255(a * 255);
    }
  return out;
}

/** Ruído suave alongado: escala `scalePx` em x e `scalePx × aspect` em y (grade comprimida + bilinear em y). */
function stretchedNoise(w: number, h: number, scalePx: number, aspect: number, seed: number): Float32Array {
  const hs = Math.max(2, Math.ceil(h / aspect) + 1);
  const small = noiseField(w, hs, scalePx, seed, 3);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = clamp((y + 0.5) / aspect - 0.5, 0, hs - 1);
    const y0 = Math.floor(fy);
    const y1 = Math.min(hs - 1, y0 + 1);
    const t = fy - y0;
    for (let x = 0; x < w; x++) out[y * w + x] = lerp(small[y0 * w + x] as number, small[y1 * w + x] as number, t);
  }
  return out;
}

/** Fantasma: tingido (tela), meio dessaturado, desfocado e translúcido, sumindo embaixo (na caixa da figura). */
function ghost(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const transp = ctx.num('transparency');
  const [tr, tg, tb] = parseColor(ctx.str('tint'));
  const blur = sidePx(ctx.num('blur'), w, h);
  const fade = ctx.num('fadeBottom');
  const img = blur >= 0.3 ? blurRgbaFast(src, w, h, blur) : src;
  // Caixa vertical da figura (alfa > 16).
  let y0 = h;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if ((img[(y * w + x) * 4 + 3] as number) > 16) {
        if (y < y0) y0 = y;
        y1 = y;
        break;
      }
  const out = newImage(w, h);
  if (y1 < 0) return out;
  const span = Math.max(1, y1 - y0 + 1);
  const tr01 = tr / 255;
  const tg01 = tg / 255;
  const tb01 = tb / 255;
  const aK = 1 - transp * 0.7;
  for (let y = 0; y < h; y++) {
    const t = (y + 0.5 - y0) / span;
    const fadeK = fade > 0 ? 1 - smoothstep(1 - fade, 1.02, t) : 1;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const r0 = (img[p] as number) / 255;
      const g0 = (img[p + 1] as number) / 255;
      const b0 = (img[p + 2] as number) / 255;
      const l = 0.299 * r0 + 0.587 * g0 + 0.114 * b0;
      // Meio dessaturado, clareado por "tela" do tom e puxado para o tom (sem lavar o desenho).
      const vr = 1 - (1 - lerp(r0, l, 0.45)) * (1 - tr01 * 0.35);
      const vg = 1 - (1 - lerp(g0, l, 0.45)) * (1 - tg01 * 0.35);
      const vb = 1 - (1 - lerp(b0, l, 0.45)) * (1 - tb01 * 0.35);
      out[p] = clamp255(lerp(vr, vr * tr01, 0.25) * 255);
      out[p + 1] = clamp255(lerp(vg, vg * tg01, 0.25) * 255);
      out[p + 2] = clamp255(lerp(vb, vb * tb01, 0.25) * 255);
      out[p + 3] = clamp255((img[p + 3] as number) * aK * fadeK);
    }
  }
  return out;
}

/** Redemoinho: gira a coordenada de amostragem por ângulo × (1 − d/r)² dentro do raio (o alfa anda junto). */
function swirl(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const ang = (ctx.num('angle') * Math.PI) / 180;
  const r = ctx.num('radius') * 0.5 * Math.hypot(w, h);
  const cx = ctx.num('centerX') * w;
  const cy = ctx.num('centerY') * h;
  const out = newImage(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      if (r <= 0 || d >= r) {
        out[o] = src[o] as number;
        out[o + 1] = src[o + 1] as number;
        out[o + 2] = src[o + 2] as number;
        out[o + 3] = src[o + 3] as number;
        continue;
      }
      const t = 1 - d / r;
      const th = ang * t * t;
      const c = Math.cos(th);
      const s = Math.sin(th);
      sampleBilinear(src, w, h, cx + dx * c - dy * s, cy + dx * s + dy * c, out, o);
    }
  return out;
}

// ---------------------------------------------------------------------------
// Registro da família
// ---------------------------------------------------------------------------

export const ART_EFFECTS: readonly ArtisticEffectDef[] = [
  {
    id: 'oil-paint',
    label: 'Pintura a Óleo',
    look: 'Tela a óleo: manchas de tinta espessa com relevo.',
    category: 'paint',
    family: F,
    cost: 'heavy',
    seeded: false,
    alpha: 'preserve',
    version: 3,
    params: [
      num('radius', 'Raio do Pincel', 'side', 0.002, 0.02, 0.006, 0.001),
      num('relief', 'Relevo', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: oilPaint,
  },
  {
    id: 'watercolor',
    label: 'Aquarela',
    look: 'Aquarela molhada: cores que escorrem, bordas escuras, papel.',
    category: 'paint',
    family: F,
    cost: 'heavy',
    seeded: true,
    alpha: 'preserve',
    version: 2,
    params: [
      num('flow', 'Escorrer', 'side', 0.004, 0.03, 0.01, 0.001),
      num('granulation', 'Granulação', 'fraction', 0, 1, 0.4, 0.05),
      num('edges', 'Bordas Escuras', 'fraction', 0, 1, 0.5, 0.05),
      bool('paper', 'Textura de Papel', true),
    ],
    apply: watercolor,
  },
  {
    id: 'pointillism',
    label: 'Pontilhismo',
    look: 'Seurat: a imagem feita de pontinhos de cor pura.',
    category: 'paint',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('dotSize', 'Tamanho do Ponto', 'side', 0.003, 0.02, 0.009, 0.0005),
      num('density', 'Densidade', 'fraction', 0, 1, 0.7, 0.05),
      color('paper', 'Papel', '#F5F0E6'),
    ],
    apply: pointillism,
  },
  {
    id: 'stained-glass',
    label: 'Vitral',
    look: 'Vitral de igreja: cacos de cor unidos por chumbo.',
    category: 'texture',
    family: F,
    cost: 'heavy',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('cell', 'Tamanho do Caco', 'side', 0.02, 0.12, 0.05, 0.005),
      num('lead', 'Espessura do Chumbo', 'side', 0.001, 0.01, 0.003, 0.0005),
      num('glow', 'Luz', 'fraction', 0, 1, 0.3, 0.05),
    ],
    apply: stainedGlass,
  },
  {
    id: 'cross-stitch',
    label: 'Ponto-Cruz',
    look: 'Bordado em tecido: cada pixel um X de linha.',
    category: 'texture',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'shape',
    version: 2,
    params: [
      num('cell', 'Tamanho do Ponto', 'side', 0.006, 0.03, 0.016, 0.001),
      num('colors', 'Cores de Linha', 'count', 4, 32, 12, 1),
      color('fabric', 'Tecido', '#F4EFE4'),
    ],
    apply: crossStitch,
  },
  {
    id: 'blueprint',
    label: 'Planta Azul',
    look: 'Planta de engenharia: linhas brancas sobre azul com grade.',
    category: 'sketch',
    family: F,
    // fechamento (28/10): 368 ms/MP com a máquina livre (> 350 do médio) → pesado; acima de 2 MP a saída muda → versão 2
    cost: 'heavy',
    version: 2,
    seeded: false,
    alpha: 'preserve',
    params: [
      num('lineWidth', 'Largura da Linha', 'side', 0.0005, 0.006, 0.0015, 0.0005),
      num('grid', 'Grade', 'side', 0, 0.1, 0.04, 0.005),
      color('paper', 'Papel', '#1E4D8C'),
    ],
    apply: blueprint,
  },
  {
    id: 'comic',
    label: 'Quadrinhos',
    look: 'Gibi colorido: cores em faixas e contorno de nanquim.',
    category: 'comic',
    family: F,
    // pesado desde o polimento (28/10): a v3 mede ~400 ms/MP (acima dos 350 do médio); versão 4 porque acima de 2 MP
    // a imagem passa a ser processada reduzida (`workMaxPixels.heavy`) e a saída muda.
    cost: 'heavy',
    seeded: false,
    alpha: 'preserve',
    version: 4,
    params: [
      num('levels', 'Níveis de Sombra', 'count', 3, 6, 4, 1),
      num('outline', 'Contorno', 'side', 0, 0.008, 0.002, 0.0005),
      num('saturation', 'Saturação', 'fraction', 0, 1, 0.6, 0.05),
    ],
    apply: comic,
  },
  {
    id: 'manga',
    label: 'Mangá',
    look: 'Página de mangá: nanquim preto e retícula nas sombras.',
    category: 'comic',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      num('tone', 'Retícula', 'side', 0.003, 0.02, 0.006, 0.0005),
      num('ink', 'Nanquim', 'side', 0.0005, 0.006, 0.0015, 0.0005),
      num('levels', 'Tons', 'count', 2, 4, 3, 1),
    ],
    apply: manga,
  },
  {
    id: 'pop-art',
    label: 'Pop Art',
    look: 'Cartaz pop: cores berrantes chapadas e pontos Ben-Day.',
    category: 'comic',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'preserve',
    params: [
      choice('scheme', 'Esquema', 'warhol', [
        ['warhol', 'Serigrafia (Warhol)'],
        ['lichtenstein', 'Gibi (Lichtenstein)'],
      ]),
      bool('dots', 'Pontos Ben-Day', true),
      num('cell', 'Tamanho do Ponto', 'side', 0.004, 0.03, 0.01, 0.001),
    ],
    apply: popArt,
  },
  {
    id: 'silhouette',
    label: 'Silhueta (Mistério)',
    look: 'Personagem misterioso: só a sombra, com luz no contorno.',
    category: 'character',
    family: F,
    cost: 'light',
    seeded: false,
    alpha: 'shape',
    version: 2,
    params: [
      color('color', 'Cor', '#0A0A14'),
      num('rim', 'Luz no Contorno', 'fraction', 0, 1, 0.3, 0.05),
      color('rimColor', 'Cor da Luz', '#6F8BFF'),
    ],
    apply: silhouette,
  },
  {
    id: 'sticker-outline',
    label: 'Contorno de Adesivo',
    look: 'Adesivo recortado: borda branca grossa em volta da figura.',
    category: 'character',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'shape',
    version: 2,
    params: [
      num('width', 'Largura', 'side', 0.004, 0.04, 0.015, 0.001),
      color('color', 'Cor', '#FFFFFF'),
      num('shadow', 'Sombra', 'fraction', 0, 1, 0.45, 0.05),
    ],
    apply: stickerOutline,
  },
  {
    id: 'outer-aura',
    label: 'Aura (Brilho Externo)',
    look: 'Poder ou magia: brilho colorido em volta da figura.',
    category: 'character',
    family: F,
    cost: 'medium',
    seeded: true,
    alpha: 'shape',
    params: [
      num('radius', 'Raio', 'side', 0.005, 0.08, 0.03, 0.001),
      color('color', 'Cor', '#8FD3FF'),
      num('strength', 'Força', 'fraction', 0, 1, 0.7, 0.05),
      num('flames', 'Chamas', 'fraction', 0, 1, 0, 0.05),
    ],
    apply: outerAura,
  },
  {
    id: 'ghost',
    label: 'Fantasma',
    look: 'Espírito: translúcido, azulado e sumindo embaixo.',
    category: 'character',
    family: F,
    cost: 'light',
    seeded: false,
    alpha: 'shape',
    params: [
      num('transparency', 'Transparência', 'fraction', 0, 1, 0.5, 0.05),
      color('tint', 'Tom', '#CFE8FF'),
      num('blur', 'Desfoque', 'side', 0, 0.02, 0.004, 0.001),
      num('fadeBottom', 'Sumir Embaixo', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: ghost,
  },
  {
    id: 'swirl',
    label: 'Redemoinho',
    look: 'Torção em espiral: tontura, portal, transe.',
    category: 'blur-distort',
    family: F,
    cost: 'medium',
    seeded: false,
    alpha: 'warp',
    params: [
      num('angle', 'Ângulo', 'deg', -720, 720, 180, 15),
      num('radius', 'Raio', 'fraction', 0, 1, 0.5, 0.05),
      num('centerX', 'Centro X', 'fraction', 0, 1, 0.5, 0.05),
      num('centerY', 'Centro Y', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: swirl,
  },
];
