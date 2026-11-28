/**
 * Família `pp-paint` — PINTURA, TEXTURA E LUZ do PowerPoint (12).
 * DONO: tarefa "Efeitos — família pp-paint" (docs/EFEITOS_ARTISTICOS.md §5). Kernels entregues em 27/10/2026.
 *
 * Regras comuns (docs/EFEITOS_ARTISTICOS.md §1.3): código PURO; tamanhos em fração do menor lado (`sidePx`); ruído só
 * pelo kit com semente; desfoques/médias ponderados pelo alfa; o despacho mistura `amount` e copia o alfa nos efeitos
 * `preserve` — aqui cuidamos só do RGB (exceto `blur` e `glass`, `warp`: o alfa anda com os pixels).
 */
import {
  boxesForGauss,
  cellAverages,
  clamp01,
  clamp255,
  createRng,
  fbm,
  hash2,
  kuwahara,
  lumaPlane,
  resizeRgba,
  sampleBilinear,
  sidePx,
  smoothstep,
  sobel,
  valueNoise,
  voronoi,
} from './kit.ts';
import { num, type ArtisticEffectDef, type EffectContext } from './types.ts';

const F = 'pp-paint' as const;

// ---------------------------------------------------------------------------
// Ajudantes locais da família
// ---------------------------------------------------------------------------

/**
 * Campo escalar suave calculado numa GRADE grossa (passo `step` px) e ampliado por bilinear: ruído fractal caro vira
 * barato (o custo cai com step²) sem mudar a aparência, porque o campo já é suave nessa escala.
 */
function lowResField(w: number, h: number, step: number, f: (x: number, y: number) => number): Float32Array {
  const st = Math.max(1, step);
  const gw = Math.ceil(w / st) + 2;
  const gh = Math.ceil(h / st) + 2;
  const g = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) g[gy * gw + gx] = f(gx * st, gy * st);
  const out = new Float32Array(w * h);
  const cx = new Int32Array(w);
  const ct = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = (x + 0.5) / st;
    cx[x] = Math.floor(fx);
    ct[x] = fx - Math.floor(fx);
  }
  // interpola primeiro na vertical (2 linhas da grade → 1 linha), depois na horizontal: ~2 lerps por pixel
  const line = new Float32Array(gw);
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5) / st;
    const y0 = Math.floor(fy);
    const ty = fy - y0;
    const r0 = y0 * gw;
    for (let gx = 0; gx < gw; gx++) {
      const a = g[r0 + gx] as number;
      line[gx] = a + ((g[r0 + gw + gx] as number) - a) * ty;
    }
    const o = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = cx[x] as number;
      const a = line[x0] as number;
      out[o + x] = a + ((line[x0 + 1] as number) - a) * (ct[x] as number);
    }
  }
  return out;
}

/**
 * Caixa (média móvel, bordas replicadas) sobre um buffer INTERCALADO de `ch` canais, nas duas direções. A passada
 * vertical percorre as linhas em ordem (acumulador por coluna): amigável ao cache — ~4× mais rápida que desfocar
 * plano a plano com a passada vertical coluna a coluna.
 */
function boxInterleaved(buf: Float32Array, tmp: Float32Array, w: number, h: number, ch: number, r: number): void {
  if (r <= 0) return;
  const k = 1 / (r + r + 1);
  const rowLen = w * ch;
  // horizontal: buf → tmp
  if (ch === 4) boxRowsRgba(buf, tmp, w, h, r, k);
  const acc = new Float64Array(ch);
  for (let y = 0; ch !== 4 && y < h; y++) {
    const row = y * rowLen;
    for (let c = 0; c < ch; c++) {
      let a = (r + 1) * (buf[row + c] as number);
      for (let j = 0; j < r; j++) a += buf[row + Math.min(j, w - 1) * ch + c] as number;
      acc[c] = a;
    }
    const last = row + (w - 1) * ch;
    for (let x = 0; x < w; x++) {
      const add = x + r < w ? row + (x + r) * ch : last;
      const sub = x - r - 1 >= 0 ? row + (x - r - 1) * ch : row;
      const o = row + x * ch;
      for (let c = 0; c < ch; c++) {
        const a = (acc[c] as number) + (buf[add + c] as number) - (buf[sub + c] as number);
        acc[c] = a;
        tmp[o + c] = a * k;
      }
    }
  }
  // vertical: tmp → buf (linha a linha, acumulador por coluna)
  const col = new Float64Array(rowLen);
  for (let i = 0; i < rowLen; i++) {
    let a = (r + 1) * (tmp[i] as number);
    for (let j = 0; j < r; j++) a += tmp[Math.min(j, h - 1) * rowLen + i] as number;
    col[i] = a;
  }
  const lastRow = (h - 1) * rowLen;
  for (let y = 0; y < h; y++) {
    const add = y + r < h ? (y + r) * rowLen : lastRow;
    const sub = y - r - 1 >= 0 ? (y - r - 1) * rowLen : 0;
    const o = y * rowLen;
    for (let i = 0; i < rowLen; i++) {
      const a = (col[i] as number) + (tmp[add + i] as number) - (tmp[sub + i] as number);
      col[i] = a;
      buf[o + i] = a * k;
    }
  }
}

/** Passada horizontal de `boxInterleaved` desenrolada para 4 canais (o caso quente: RGBA pré-multiplicado). */
function boxRowsRgba(buf: Float32Array, tmp: Float32Array, w: number, h: number, r: number, k: number): void {
  const rowLen = w * 4;
  for (let y = 0; y < h; y++) {
    const row = y * rowLen;
    let a0 = (r + 1) * (buf[row] as number);
    let a1 = (r + 1) * (buf[row + 1] as number);
    let a2 = (r + 1) * (buf[row + 2] as number);
    let a3 = (r + 1) * (buf[row + 3] as number);
    for (let j = 0; j < r; j++) {
      const q = row + Math.min(j, w - 1) * 4;
      a0 += buf[q] as number;
      a1 += buf[q + 1] as number;
      a2 += buf[q + 2] as number;
      a3 += buf[q + 3] as number;
    }
    const last = row + (w - 1) * 4;
    for (let x = 0; x < w; x++) {
      const add = x + r < w ? row + (x + r) * 4 : last;
      const sub = x - r - 1 >= 0 ? row + (x - r - 1) * 4 : row;
      a0 += (buf[add] as number) - (buf[sub] as number);
      a1 += (buf[add + 1] as number) - (buf[sub + 1] as number);
      a2 += (buf[add + 2] as number) - (buf[sub + 2] as number);
      a3 += (buf[add + 3] as number) - (buf[sub + 3] as number);
      const o = row + x * 4;
      tmp[o] = a0 * k;
      tmp[o + 1] = a1 * k;
      tmp[o + 2] = a2 * k;
      tmp[o + 3] = a3 * k;
    }
  }
}

/** Desfoque ≈ gaussiano (3 caixas de Kovesi, ou `passes` caixas) de um buffer intercalado, NO LUGAR. */
function gaussInterleaved(buf: Float32Array, w: number, h: number, ch: number, sigma: number, passes = 3): void {
  if (sigma < 0.3 || w < 2 || h < 2) return;
  const tmp = new Float32Array(buf.length);
  for (const r of boxesForGauss(sigma, passes)) boxInterleaved(buf, tmp, w, h, ch, Math.max(0, Math.round(r)));
}

/**
 * Igual ao `blurRgba` do kit (pré-multiplicado pelo alfa, sem halo escuro; o alfa também desfoca), mas com as caixas
 * intercaladas — cabe no orçamento "leve".
 */
function fastBlurRgba(src: Uint8Array, w: number, h: number, sigma: number, passes = 3): Uint8Array {
  if (sigma < 0.3) return src.slice();
  const f = Math.floor(sigma / 1.5); // σ ≥ 3: resolução reduzida já basta (gaussiano largo é limitado em banda)
  if (f >= 2 && w >= f * 8 && h >= f * 8) {
    const sw = Math.max(1, Math.round(w / f));
    const sh = Math.max(1, Math.round(h / f));
    const small = fastBlurRgba(
      resizeRgba(src, w, h, sw, sh),
      sw,
      sh,
      Math.sqrt(Math.max(0.1, sigma * sigma - (f * f) / 4)) / f,
      passes,
    );
    return upsampleRgba(small, sw, sh, w, h);
  }
  const n = w * h;
  const buf = new Float32Array(n * 4);
  for (let p = 0; p < n * 4; p += 4) {
    const al = (src[p + 3] as number) / 255;
    buf[p] = (src[p] as number) * al;
    buf[p + 1] = (src[p + 1] as number) * al;
    buf[p + 2] = (src[p + 2] as number) * al;
    buf[p + 3] = al;
  }
  gaussInterleaved(buf, w, h, 4, sigma, passes);
  const out = new Uint8Array(src.length);
  for (let p = 0; p < n * 4; p += 4) {
    const al = buf[p + 3] as number;
    if (al > 1e-6) {
      out[p] = clamp255((buf[p] as number) / al);
      out[p + 1] = clamp255((buf[p + 1] as number) / al);
      out[p + 2] = clamp255((buf[p + 2] as number) / al);
    }
    out[p + 3] = clamp255(al * 255);
  }
  return out;
}

/**
 * Ampliação bilinear PRÉ-MULTIPLICADA (mesma convenção de centros do `resizeRgba` do kit), separável: interpola duas
 * linhas da imagem pequena e depois na horizontal — sem chamada por pixel. Para imagens já suaves (desfoque largo).
 */
function upsampleRgba(src: Uint8Array, sw: number, sh: number, w: number, h: number): Uint8Array {
  const pm = new Float32Array(sw * sh * 4);
  for (let p = 0; p < pm.length; p += 4) {
    const al = (src[p + 3] as number) / 255;
    pm[p] = (src[p] as number) * al;
    pm[p + 1] = (src[p + 1] as number) * al;
    pm[p + 2] = (src[p + 2] as number) * al;
    pm[p + 3] = al;
  }
  const kx = sw / w;
  const ky = sh / h;
  const cx = new Int32Array(w);
  const ct = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = Math.min(sw - 1, Math.max(0, (x + 0.5) * kx - 0.5));
    const x0 = Math.min(sw - 2, Math.floor(fx));
    cx[x] = Math.max(0, x0) * 4;
    ct[x] = sw > 1 ? fx - Math.max(0, x0) : 0;
  }
  const line = new Float32Array((sw + 1) * 4);
  const out = new Uint8Array(w * h * 4);
  const last = sw > 1 ? 4 : 0;
  for (let y = 0; y < h; y++) {
    const fy = Math.min(sh - 1, Math.max(0, (y + 0.5) * ky - 0.5));
    const y0 = Math.min(Math.max(0, sh - 2), Math.floor(fy));
    const ty = sh > 1 ? fy - y0 : 0;
    const r0 = y0 * sw * 4;
    const r1 = Math.min(sh - 1, y0 + 1) * sw * 4;
    for (let i = 0; i < sw * 4; i++) {
      const a = pm[r0 + i] as number;
      line[i] = a + ((pm[r1 + i] as number) - a) * ty;
    }
    const o = y * w * 4;
    for (let x = 0; x < w; x++) {
      const q = cx[x] as number;
      const t = ct[x] as number;
      const al = (line[q + 3] as number) + ((line[q + last + 3] as number) - (line[q + 3] as number)) * t;
      const p = o + x * 4;
      if (al > 1e-6) {
        out[p] = clamp255(((line[q] as number) + ((line[q + last] as number) - (line[q] as number)) * t) / al);
        out[p + 1] = clamp255(
          ((line[q + 1] as number) + ((line[q + last + 1] as number) - (line[q + 1] as number)) * t) / al,
        );
        out[p + 2] = clamp255(
          ((line[q + 2] as number) + ((line[q + last + 2] as number) - (line[q + 2] as number)) * t) / al,
        );
      }
      out[p + 3] = clamp255(al * 255);
    }
  }
  return out;
}

/** Lê um plano com bordas replicadas. */
function at(p: Float32Array, w: number, h: number, x: number, y: number): number {
  const xx = x < 0 ? 0 : x >= w ? w - 1 : x;
  const yy = y < 0 ? 0 : y >= h ? h - 1 : y;
  return p[yy * w + xx] as number;
}

/**
 * Campo de DIREÇÃO das pinceladas (tensor de estrutura suavizado por `sigma`): `tc/ts` = vetor unitário TANGENTE às
 * bordas (a pincelada corre ao longo das formas). Em áreas lisas, tende à diagonal (o "jeito" do PowerPoint).
 */
function flowField(lum: Float32Array, w: number, h: number, sigma: number): { tc: Float32Array; ts: Float32Array } {
  const g = sobel(lum, w, h);
  const n = w * h;
  const J = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const gx = g.gx[i] as number;
    const gy = g.gy[i] as number;
    J[i * 3] = gx * gx;
    J[i * 3 + 1] = gy * gy;
    J[i * 3 + 2] = gx * gy;
  }
  gaussInterleaved(J, w, h, 3, sigma);
  const tc = new Float32Array(n);
  const ts = new Float32Array(n);
  const bias = 0.01; // normal (1, 1)/√2 → tangente na diagonal "/"
  for (let i = 0; i < n; i++) {
    const a = (J[i * 3] as number) + bias;
    const b = (J[i * 3 + 1] as number) + bias;
    const c = (J[i * 3 + 2] as number) + bias;
    const ang = 0.5 * Math.atan2(2 * c, a - b);
    tc[i] = -Math.sin(ang);
    ts[i] = Math.cos(ang);
  }
  return { tc, ts };
}

/** Saturação: aproxima/afasta o RGB (0..255) da luminância `l` por `s` (1 = igual). */
function sat(c: number, l: number, s: number): number {
  return l + (c - l) * s;
}

// ---------------------------------------------------------------------------
// Kernels
// ---------------------------------------------------------------------------

/** Pinceladas: tinta de fundo desfocada + pinceladas elípticas curtas carimbadas ao longo das formas, com cerdas. */
function paintStrokes(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const inten = ctx.num('intensity');
  const S = sidePx(ctx.num('size') * 2.5, w, h, 3);
  const n = w * h;
  const base = fastBlurRgba(src, w, h, S * 0.2);
  const under = fastBlurRgba(src, w, h, S * 0.5);
  const { tc, ts } = flowField(lumaPlane(base, w, h), w, h, S * 0.7);
  const R = new Float32Array(n);
  const G = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    R[i] = under[p] as number;
    G[i] = under[p + 1] as number;
    B[i] = under[p + 2] as number;
  }
  const rng = createRng(ctx.seed * 7 + 1);
  const spacing = S * 0.42;
  const cols = Math.ceil(w / spacing) + 1;
  const rows = Math.ceil(h / spacing) + 1;
  const total = cols * rows;
  const order = new Int32Array(total);
  for (let k = 0; k < total; k++) order[k] = k;
  for (let k = total - 1; k > 0; k--) {
    const j = rng.int(k + 1);
    const t = order[k] as number;
    order[k] = order[j] as number;
    order[j] = t;
  }
  const bristleSeed = ctx.seed + 31;
  for (let o = 0; o < total; o++) {
    const k = order[o] as number;
    const cx = ((k % cols) + rng.next()) * spacing;
    const cy = (Math.floor(k / cols) + rng.next()) * spacing;
    const ix = Math.min(w - 1, Math.max(0, Math.floor(cx)));
    const iy = Math.min(h - 1, Math.max(0, Math.floor(cy)));
    const ci = iy * w + ix;
    const ca = (base[ci * 4 + 3] as number) / 255;
    const jit = rng.next();
    const jl = rng.next();
    const jw = rng.next();
    const jb = rng.next();
    if (ca < 0.05) continue;
    const ang = Math.atan2(ts[ci] as number, tc[ci] as number) + (jit - 0.5) * (0.25 + 0.35 * inten);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    const half = (S * (0.8 + 0.5 * jl)) / 2;
    const hw = (S * (0.26 + 0.12 * jw)) / 2;
    const f = 1 + (jb - 0.5) * 0.16 * inten;
    const cr = (base[ci * 4] as number) * f;
    const cg = (base[ci * 4 + 1] as number) * f;
    const cb = (base[ci * 4 + 2] as number) * f;
    const rad = Math.ceil(half + 1);
    const x0 = Math.max(0, Math.floor(cx) - rad);
    const x1 = Math.min(w - 1, Math.floor(cx) + rad);
    const y0 = Math.max(0, Math.floor(cy) - rad);
    const y1 = Math.min(h - 1, Math.floor(cy) + rad);
    const sid = k * 13.37;
    for (let y = y0; y <= y1; y++) {
      const dy = y + 0.5 - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - cx;
        const u = (dx * c + dy * s) / half;
        const v = (-dx * s + dy * c) / hw;
        const e = u * u + v * v;
        if (e >= 1) continue;
        const cov = (1 - smoothstep(0.55, 1, e)) * ca;
        // cerdas: listras finas ao longo do traço; relevo: luz de um lado, sombra do outro; ponta mais escura
        const bristle = valueNoise(v * 3.5 + 50, sid + u * 0.6, bristleSeed) - 0.5;
        const shade = 1 + inten * (0.3 * bristle - 0.12 * v - 0.06 * u * u);
        const i = y * w + x;
        R[i] = (R[i] as number) + (cr * shade - (R[i] as number)) * cov;
        G[i] = (G[i] as number) + (cg * shade - (G[i] as number)) * cov;
        B[i] = (B[i] as number) + (cb * shade - (B[i] as number)) * cov;
      }
    }
  }
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    out[p] = clamp255(R[i] as number);
    out[p + 1] = clamp255(G[i] as number);
    out[p + 2] = clamp255(B[i] as number);
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Pincel: Kuwahara (cores chapadas) + borrão curto ao longo das formas + textura de cerdas na diagonal. */
function paintBrush(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const r = sidePx(ctx.num('size'), w, h, 1);
  const k = kuwahara(src, w, h, r);
  const { tc, ts } = flowField(lumaPlane(k, w, h), w, h, r * 1.5);
  const L = r * 2.2;
  const N = 2;
  const out = new Uint8Array(src.length);
  const bl = r * 4;
  const bw = Math.max(0.35, r * 0.3);
  const ca = Math.cos(-0.6);
  const sa = Math.sin(-0.6);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const dx = tc[i] as number;
      const dy = ts[i] as number;
      let rr = 0;
      let gg = 0;
      let bb = 0;
      let aa = 0;
      for (let j = -N; j <= N; j++) {
        const t = (j / N) * L;
        const sx = Math.round(x + dx * t);
        const sy = Math.round(y + dy * t);
        const q = ((sy < 0 ? 0 : sy >= h ? h - 1 : sy) * w + (sx < 0 ? 0 : sx >= w ? w - 1 : sx)) * 4;
        const wt = (k[q + 3] as number) * (1 - Math.abs(j) / (N + 1));
        rr += (k[q] as number) * wt;
        gg += (k[q + 1] as number) * wt;
        bb += (k[q + 2] as number) * wt;
        aa += wt;
      }
      const p = i * 4;
      if (aa <= 0) continue;
      const u = (x * ca - y * sa) / bl;
      const v = (x * sa + y * ca) / bw;
      const tex = 1 + 0.14 * (valueNoise(u, v, ctx.seed) - 0.5);
      out[p] = clamp255((rr / aa) * tex);
      out[p + 1] = clamp255((gg / aa) * tex);
      out[p + 2] = clamp255((bb / aa) * tex);
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Brilho Difuso: imagem acinzentada e lavada; as luzes viram um brilho branco difuso salpicado de grão. */
function glowDiffused(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const diff = ctx.num('diffusion');
  const ms = Math.min(w, h);
  const n = w * h;
  const lum = lumaPlane(src, w, h);
  const mask = new Float32Array(n);
  for (let i = 0; i < n; i++) mask[i] = smoothstep(0.42, 0.95, lum[i] as number) * ((src[i * 4 + 3] as number) / 255);
  const glow = mask;
  gaussInterleaved(glow, w, h, 1, (0.004 + 0.03 * diff) * ms);
  const gc = Math.max(0.5, 0.0022 * ms);
  const out = new Uint8Array(src.length);
  const gain = 0.7 + 0.5 * diff;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const l = (lum[i] as number) * 255;
      const g = clamp01((glow[i] as number) * gain);
      const grain = valueNoise(x / gc, y / gc, ctx.seed);
      const spark = grain > 1 - 0.6 * g ? 0.55 * g : 0;
      const wash = 0.25 + 0.35 * g;
      for (let c = 0; c < 3; c++) {
        let v = sat(src[p + c] as number, l, 0.3) / 255;
        v = 0.1 + 0.78 * v + 0.04; // contraste reduzido, pretos erguidos
        v = 1 - (1 - v) * (1 - g * wash * 1.6); // brilho em tela
        v = v + (1 - v) * spark;
        // leve tom quente-acinzentado do PowerPoint
        out[p + c] = clamp255(v * 255 * (c === 0 ? 1.02 : c === 2 ? 0.96 : 1));
      }
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Desfoque: gaussiano ponderado pelo alfa (a borda da figura amacia junto). */
function blur(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  // σ = raio × menor lado (o doc dizia ÷ 2: forte demais para o padrão do PowerPoint ser visível na prévia)
  const sigma = ctx.num('radius') * Math.min(w, h);
  return sigma < 0.8 ? blurTiny(src, w, h, sigma) : fastBlurRgba(src, w, h, sigma);
}

/**
 * Desfoque de SUBPIXEL (σ < 0,8 px, onde as 3 caixas do kit arredondam para nada): núcleo separável de 3 toques
 * [k, 1 − 2k, k] com variância 2k = σ², pré-multiplicado pelo alfa. Mantém a prévia pequena coerente com o tamanho cheio.
 */
function blurTiny(src: Uint8Array, w: number, h: number, sigma: number): Uint8Array {
  const k = Math.min(1 / 3, (sigma * sigma) / 2);
  if (k <= 0) return src.slice();
  const n = w * h;
  const a = new Float32Array(n * 4);
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    const al = src[p + 3] as number;
    a[p] = (src[p] as number) * al;
    a[p + 1] = (src[p + 1] as number) * al;
    a[p + 2] = (src[p + 2] as number) * al;
    a[p + 3] = al;
  }
  const t = new Float32Array(n * 4);
  const c = 1 - 2 * k;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const l = (y * w + (x > 0 ? x - 1 : 0)) * 4;
      const r = (y * w + (x < w - 1 ? x + 1 : x)) * 4;
      for (let ch = 0; ch < 4; ch++)
        t[p + ch] = c * (a[p + ch] as number) + k * ((a[l + ch] as number) + (a[r + ch] as number));
    }
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const u = ((y > 0 ? y - 1 : 0) * w + x) * 4;
      const d = ((y < h - 1 ? y + 1 : y) * w + x) * 4;
      const al = c * (t[p + 3] as number) + k * ((t[u + 3] as number) + (t[d + 3] as number));
      if (al > 1e-3)
        for (let ch = 0; ch < 3; ch++)
          out[p + ch] = clamp255(
            (c * (t[p + ch] as number) + k * ((t[u + ch] as number) + (t[d + ch] as number))) / al,
          );
      out[p + 3] = clamp255(al);
    }
  return out;
}

/** Tela Clara: imagem clareada e levemente suavizada vista através de uma malha fina e clara. */
function lightScreen(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const P = sidePx(ctx.num('grid'), w, h, 0.5);
  const soft = src; // sem desfoque: a malha já dá a "tela"; mantém o efeito no orçamento leve
  const out = new Uint8Array(src.length);
  // perfil de uma linha da malha: fração da célula coberta pela linha clara (triângulo suavizado, antisserrilhado)
  const line = (t: number): number => {
    const f = t - Math.floor(t);
    const d = Math.min(f, 1 - f) * 2; // 0 na linha, 1 no meio da célula
    return 1 - smoothstep(0.15, 0.55, d);
  };
  // malha menor que ~1 px vira só um véu claro com a MESMA luz média (sem moiré; prévia = tamanho cheio)
  const fade = smoothstep(1.2, 3, P);
  let avgLine = 0;
  for (let j = 0; j < 32; j++)
    for (let i = 0; i < 32; i++) avgLine += Math.max(line((i + 0.5) / 32), line((j + 0.5) / 32));
  avgLine /= 1024;
  const colLine = new Float32Array(w);
  for (let x = 0; x < w; x++) colLine[x] = line((x + 0.5) / P);
  for (let y = 0; y < h; y++) {
    const ly = line((y + 0.5) / P);
    for (let x = 0; x < w; x++) {
      const lx = colLine[x] as number;
      const mesh = Math.max(lx, ly) * fade + avgLine * (1 - fade);
      const cellShade = (1 - 0.1 * (1 - mesh)) * 0.98;
      const p = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        let v = (soft[p + c] as number) / 255;
        v = 1 - (1 - v) * 0.6; // tela com branco ~40 %
        v *= cellShade;
        v = 1 - (1 - v) * (1 - 0.45 * mesh);
        out[p + c] = clamp255(v * 255);
      }
      out[p + 3] = src[p + 3] as number;
    }
  }
  return out;
}

/** Esponja de Aquarela: cores chapadas e saturadas, poros de esponja, bordas entre manchas escurecidas. */
function watercolorSponge(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const r = sidePx(ctx.num('size'), w, h, 1);
  const k = kuwahara(src, w, h, r * 1.2);
  const lum = lumaPlane(k, w, h);
  const soft = lum.slice();
  gaussInterleaved(soft, w, h, 1, r * 0.5);
  const edges = sobel(soft, w, h).mag;
  const cell = Math.max(1.5, r * 1.6);
  const tex = lowResField(w, h, r * 0.6, (x, y) => fbm(x / (r * 3), y / (r * 3), ctx.seed + 5, 3));
  const out = new Uint8Array(src.length);
  for (let i = 0, p = 0; i < w * h; i++, p += 4) {
    const l = (lum[i] as number) * 255;
    // poros da esponja: furos claros (pouco pigmento) e pontos escuros (pigmento acumulado), ruído na escala do poro
    const px = i % w;
    const py = (i - px) / w;
    // grade do ruído girada (~34°): os poros não alinham com os eixos
    const pn = valueNoise((px * 0.83 + py * 0.56) / cell, (py * 0.83 - px * 0.56) / cell, ctx.seed);
    const pore = smoothstep(0.6, 0.85, pn);
    const wall = 1 - smoothstep(0.12, 0.32, pn);
    const tx = tex[i] as number;
    const m = (0.93 + 0.32 * (tx - 0.5)) * (1 - 0.1 * wall) * (1 + 0.16 * pore * (tx < 0.55 ? 1 : 0.3));
    const ed = clamp01((edges[i] as number) * 2.2);
    const dark = 1 - 0.35 * ed;
    for (let c = 0; c < 3; c++) {
      let v = sat(k[p + c] as number, l, 1.35);
      v = 128 + (v - 128) * 1.12; // contraste
      out[p + c] = clamp255(v * m * dark);
    }
    out[p + 3] = src[p + 3] as number;
  }
  return out;
}

/** Granulação do Filme: grão correlacionado na luminância, mais forte nos meios-tons; cor levemente apagada. */
function filmGrain(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const size = ctx.num('size');
  const strength = ctx.num('strength');
  const ms = Math.min(w, h);
  const gc = Math.max(0.6, (0.0006 + 0.0035 * size) * ms);
  const amp = 40 + 150 * strength;
  const out = new Uint8Array(src.length);
  // o MESMO ruído de valor do kit (`valueNoise(x/gc, y/gc, semente)`), com os nós e os pesos pré-calculados por
  // coluna/linha: 1 hash por nó em vez de 4 por pixel (o resultado é idêntico bit a bit)
  const gw = Math.floor((w - 1) / gc) + 2;
  const gh = Math.floor((h - 1) / gc) + 2;
  const grid = new Float64Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) grid[gy * gw + gx] = hash2(gx, gy, ctx.seed);
  const cx0 = new Int32Array(w);
  const cu = new Float64Array(w);
  for (let x = 0; x < w; x++) {
    const fx = x / gc;
    const xi = Math.floor(fx);
    const t = fx - xi;
    cx0[x] = xi;
    cu[x] = t * t * (3 - 2 * t);
  }
  for (let y = 0; y < h; y++) {
    const fy = y / gc;
    const yi = Math.floor(fy);
    const ty = fy - yi;
    const v = ty * ty * (3 - 2 * ty);
    const r0 = yi * gw;
    const r1 = r0 + gw;
    for (let x = 0; x < w; x++) {
      const xi = cx0[x] as number;
      const u = cu[x] as number;
      const na = grid[r0 + xi] as number;
      const nb = grid[r0 + xi + 1] as number;
      const nc = grid[r1 + xi] as number;
      const dd = grid[r1 + xi + 1] as number;
      const top = na + (nb - na) * u;
      const noise = top + (nc + (dd - nc) * u - top) * v;
      const p = (y * w + x) * 4;
      const r = src[p] as number;
      const g = src[p + 1] as number;
      const b = src[p + 2] as number;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const ln = l / 255;
      // ruído de valor centrado (média zero)
      const nz = (noise - 0.5) * 1.4;
      const d = nz * amp * (0.25 + 3 * ln * (1 - ln));
      out[p] = clamp255(sat(r, l, 0.85) + d);
      out[p + 1] = clamp255(sat(g, l, 0.85) + d);
      out[p + 2] = clamp255(sat(b, l, 0.85) + d);
      out[p + 3] = src[p + 3] as number;
    }
  }
  return out;
}

/** Bolhas de Mosaico: células redondas (Voronoi) com a cor média, abauladas, com brilho e aro escuro. */
function mosaicBubbles(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const pressure = ctx.num('pressure');
  const cell = sidePx(ctx.num('size'), w, h, 3);
  const vor = voronoi(w, h, cell, ctx.seed, 0.85);
  const avg = cellAverages(src, vor.cell, vor.count);
  const out = new Uint8Array(src.length);
  const keep = 0.25 - 0.15 * pressure; // um pouco do detalhe original dentro da bolha
  const hlGain = 0.3 + 0.5 * pressure;
  const rimGain = 0.25 + 0.4 * pressure;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const kc = vor.cell[i] as number;
      const d1 = vor.d1[i] as number;
      const R = d1 + (vor.edge[i] as number) + 1e-6;
      const t = d1 / R;
      const nx = (x + 0.5 - (vor.sites[kc * 2] as number)) / R;
      const ny = (y + 0.5 - (vor.sites[kc * 2 + 1] as number)) / R;
      const z = Math.sqrt(Math.max(0, 1 - Math.min(1, t * t)));
      const shade = 0.82 + 0.28 * z + 0.12 * pressure * (-nx - ny) * 0.5;
      const hx = nx + 0.32;
      const hy = ny + 0.32;
      const hl = Math.exp(-(hx * hx + hy * hy) / 0.035) * hlGain;
      const rim = 1 - rimGain * smoothstep(0.78, 1, t);
      for (let c = 0; c < 3; c++) {
        const col = (avg[kc * 4 + c] as number) * (1 - keep) + (src[p + c] as number) * keep;
        const v = (col * shade * rim) / 255;
        out[p + c] = clamp255((1 - (1 - v) * (1 - hl)) * 255);
      }
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Vidro: refração por um vidro de relevo irregular (gradiente de um campo fractal) + reflexo nas cristas. */
function glass(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const scaling = ctx.num('scaling');
  const s = sidePx(ctx.num('size'), w, h, 1.5);
  const H = lowResField(w, h, Math.max(1, s / 5), (x, y) => fbm(x / s, y / s, ctx.seed, 3));
  // relevo grande desloca menos que proporcionalmente (o máximo continua legível)
  const amp = (0.3 + 1.3 * scaling) * Math.sqrt(s * 0.015 * Math.min(w, h));
  const out = new Uint8Array(src.length);
  const d = Math.max(1, Math.round(s / 6));
  const k = s / (2 * d);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const gx = (at(H, w, h, x + d, y) - at(H, w, h, x - d, y)) * k;
      const gy = (at(H, w, h, x, y + d) - at(H, w, h, x, y - d)) * k;
      const o = (y * w + x) * 4;
      sampleBilinear(src, w, h, x + 0.5 + gx * amp, y + 0.5 + gy * amp, out, o);
      const lit = (-gx - gy) * (0.25 + 0.35 * scaling);
      if (lit !== 0)
        for (let c = 0; c < 3; c++) {
          const v = out[o + c] as number;
          out[o + c] = clamp255(lit > 0 ? v + (255 - v) * Math.min(1, lit) : v * (1 + Math.max(-1, lit) * 0.6));
        }
    }
  return out;
}

/** Cimento: imagem meio dessaturada multiplicada num reboco granulado em relevo, com rachaduras sinuosas. */
function cement(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const cracking = ctx.num('cracking');
  const ms = Math.min(w, h);
  const n = w * h;
  const seed = ctx.seed;
  const grit = Math.max(0.5, ms * 0.004);
  const fine = lowResField(w, h, Math.max(1.5, grit * 0.5), (x, y) => fbm(x / grit, y / grit, seed, 3));
  const coarse = lowResField(w, h, ms * 0.02, (x, y) => fbm(x / (ms * 0.12), y / (ms * 0.12), seed + 3, 3));
  const H = new Float32Array(n);
  for (let i = 0; i < n; i++) H[i] = 0.65 * (fine[i] as number) + 0.35 * (coarse[i] as number);
  // rachaduras: bordas de Voronoi lidas em coordenadas deformadas (sinuosas), interrompidas por ruído
  const cellPx = ms * (0.42 - 0.26 * cracking);
  const cw0 = Math.max(0.6, ms * 0.0022 * (0.7 + 0.8 * cracking));
  const fv = Math.max(1, Math.floor(cw0 / 1.5));
  const vw = Math.ceil(w / fv);
  const vh = Math.ceil(h / fv);
  const vor = voronoi(vw, vh, cellPx / fv, seed + 11, 1);
  const edgeAt = (x: number, y: number): number => {
    if (fv === 1) {
      const xi = Math.round(x);
      const yi = Math.round(y);
      return vor.edge[(yi < 0 ? 0 : yi >= h ? h - 1 : yi) * w + (xi < 0 ? 0 : xi >= w ? w - 1 : xi)] as number;
    }
    const gx = Math.min(vw - 1.001, Math.max(0, x / fv));
    const gy = Math.min(vh - 1.001, Math.max(0, y / fv));
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const tx = gx - x0;
    const ty = gy - y0;
    const k0 = y0 * vw + x0;
    const e0 = (vor.edge[k0] as number) + ((vor.edge[k0 + 1] as number) - (vor.edge[k0] as number)) * tx;
    const e1 = (vor.edge[k0 + vw] as number) + ((vor.edge[k0 + vw + 1] as number) - (vor.edge[k0 + vw] as number)) * tx;
    return (e0 + (e1 - e0) * ty) * fv;
  };
  const warpS = ms * 0.05;
  const wx = lowResField(w, h, warpS / 4, (x, y) => fbm(x / warpS, y / warpS, seed + 21, 3) - 0.5);
  const wy = lowResField(w, h, warpS / 4, (x, y) => fbm(x / warpS, y / warpS, seed + 22, 3) - 0.5);
  const keepS = ms * 0.08;
  const keep = lowResField(w, h, keepS / 4, (x, y) => fbm(x / keepS, y / keepS, seed + 23, 2));
  const cw = cw0;
  const warpAmp = ms * 0.06;
  const d = Math.max(1, Math.round(ms * 0.0025));
  const embossK = 0.9 / (d / grit + 0.5);
  const lim = 0.25 + 0.7 * cracking;
  const out = new Uint8Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const e = edgeAt(x + (wx[i] as number) * warpAmp, y + (wy[i] as number) * warpAmp);
      const vis = 1 - smoothstep(lim - 0.08, lim + 0.08, keep[i] as number);
      const crack = (1 - smoothstep(cw * 0.3, cw, e)) * vis * (0.35 + 0.65 * cracking);
      const sh = (at(H, w, h, x - d, y - d) - at(H, w, h, x + d, y + d)) * embossK * 4;
      const base = (0.8 + 0.4 * ((H[i] as number) - 0.5)) * (1 + sh) * (1 - 0.7 * crack);
      const r = src[p] as number;
      const g = src[p + 1] as number;
      const b = src[p + 2] as number;
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      out[p] = clamp255((sat(r, l, 0.5) * 0.85 + 168 * 0.15) * base);
      out[p + 1] = clamp255((sat(g, l, 0.5) * 0.85 + 165 * 0.15) * base);
      out[p + 2] = clamp255((sat(b, l, 0.5) * 0.85 + 158 * 0.15) * base);
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

/** Texturizador: trama de tela de pintura (fios por cima/por baixo) em relevo iluminado do alto à esquerda. */
function texturizer(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const relief = ctx.num('relief');
  const P = sidePx(ctx.num('scaling'), w, h, 2.5);
  const half = P / 2;
  const n = w * h;
  const H = new Float32Array(n);
  const seed = ctx.seed;
  // senos por coluna e por linha (o perfil do fio só depende de x OU de y): nada de trigonometria por pixel
  const colIdx = new Int32Array(w);
  const sinX = new Float32Array(w);
  const sqX = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const a = (x + 0.5) / half;
    colIdx[x] = Math.floor(a);
    sinX[x] = Math.sin(Math.PI * (a - Math.floor(a)));
    sqX[x] = Math.sqrt(sinX[x] as number);
  }
  for (let y = 0; y < h; y++) {
    const fyAll = (y + 0.5) / half;
    const row = Math.floor(fyAll);
    const sy = Math.sin(Math.PI * (fyAll - row));
    const sqY = Math.sqrt(sy);
    let lastCol = -1;
    let irr = 1;
    for (let x = 0; x < w; x++) {
      const col = colIdx[x] as number;
      if (col !== lastCol) {
        lastCol = col;
        irr = 0.85 + 0.3 * hash2(col, row, seed); // irregularidade do fio (por célula)
      }
      // perfil arredondado do fio: horizontal por cima nas células pares, vertical nas ímpares
      H[y * w + x] =
        ((row + col) & 1) === 0
          ? sqY * (0.75 + 0.25 * (sinX[x] as number)) * irr
          : (sqX[x] as number) * (0.75 + 0.25 * sy) * irr;
    }
  }
  const out = new Uint8Array(src.length);
  const k = 0.35 + 0.9 * relief;
  const shK = Math.min(1.5, half / 2);
  for (let y = 0; y < h; y++) {
    const up = (y > 0 ? y - 1 : 0) * w;
    const dn = (y < h - 1 ? y + 1 : y) * w;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const sh = ((H[up + (x > 0 ? x - 1 : 0)] as number) - (H[dn + (x < w - 1 ? x + 1 : x)] as number)) * shK;
      const m = (1 + k * 0.5 * sh) * (1 - 0.12 * k * (1 - (H[i] as number)));
      out[p] = clamp255((src[p] as number) * m);
      out[p + 1] = clamp255((src[p + 1] as number) * m);
      out[p + 2] = clamp255((src[p + 2] as number) * m);
      out[p + 3] = src[p + 3] as number;
    }
  }
  return out;
}

/** Pastéis Suaves: imagem suavizada, clara e pouco saturada, com riscas curtas e esfumadas de giz sobre papel. */
function pastelsSmooth(src: Uint8Array, w: number, h: number, ctx: EffectContext): Uint8Array {
  const sc = sidePx(ctx.num('scaling'), w, h, 0.6);
  const ms = Math.min(w, h);
  const soft = fastBlurRgba(src, w, h, sc * 0.7);
  const lum = lumaPlane(soft, w, h);
  const out = new Uint8Array(src.length);
  // v3: riscas mais CURTAS e largas (esfumadas) e de contraste menor também nos meio-tons; a direção ondula devagar
  // pela imagem (deslocamento suave do domínio, ~±12°), em vez de uma chuva paralela de riscos finos
  const L = sc * 2.4;
  const W = Math.max(0.6, sc * 0.6);
  const ca = Math.cos(-0.8);
  const sa = Math.sin(-0.8);
  const dirS = ms * 0.12;
  const amp = dirS * 0.12;
  const wst = Math.max(2, dirS * 0.1);
  const warpX = lowResField(w, h, wst, (x, y) => (fbm(x / dirS, y / dirS, ctx.seed + 21, 2) - 0.5) * 2 * amp);
  const warpY = lowResField(w, h, wst, (x, y) => (fbm(x / dirS, y / dirS, ctx.seed + 22, 2) - 0.5) * 2 * amp);
  const paperS = Math.max(0.6, ms * 0.006);
  const paper = lowResField(w, h, Math.max(1.5, paperS * 0.5), (x, y) => fbm(x / paperS, y / paperS, ctx.seed + 9, 2));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const p = i * 4;
      const xx = x + (warpX[i] as number);
      const yy = y + (warpY[i] as number);
      const u = (xx * ca + yy * sa) / L;
      const v = (-xx * sa + yy * ca) / W;
      const stroke = valueNoise(u, v, ctx.seed);
      const l = (lum[i] as number) * 255;
      const pp = paper[i] as number;
      // onde o giz falhou aparece um tom só um pouco mais CLARO da própria cor; mais rara e fraca nos escuros
      const gap = smoothstep(0.62, 0.95, stroke + (l / 255) * 0.15) * (0.06 + 0.12 * (l / 255));
      const mod = 1 + 0.05 * (stroke - 0.5) + 0.06 * (pp - 0.5);
      for (let c = 0; c < 3; c++) {
        let v2 = sat(soft[p + c] as number, l, 0.8) / 255;
        v2 = 1 - (1 - v2) * 0.8; // clarear (tela leve)
        v2 *= mod;
        v2 = v2 + (Math.min(0.97, v2 + 0.16) - v2) * gap * 1.6;
        out[p + c] = clamp255(v2 * 255);
      }
      out[p + 3] = src[p + 3] as number;
    }
  return out;
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------

export const PP_PAINT_EFFECTS: readonly ArtisticEffectDef[] = [
  {
    id: 'paint-strokes',
    label: 'Pinceladas',
    look: 'Pinceladas curtas e visíveis seguindo as formas.',
    category: 'paint',
    family: F,
    powerpoint: 'Pinceladas / Paint Strokes',
    cost: 'heavy',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('intensity', 'Intensidade', 'fraction', 0, 1, 0.5, 0.05),
      num('size', 'Tamanho do Pincel', 'side', 0.004, 0.03, 0.01, 0.001),
    ],
    apply: paintStrokes,
  },
  {
    id: 'paint-brush',
    label: 'Pincel',
    look: 'Pintura de pincel macio, contornos borrados.',
    category: 'paint',
    family: F,
    powerpoint: 'Pincel / Paint Brush',
    cost: 'heavy',
    seeded: true,
    alpha: 'preserve',
    params: [num('size', 'Tamanho do Pincel', 'side', 0.002, 0.02, 0.006, 0.001)],
    apply: paintBrush,
  },
  {
    id: 'glow-diffused',
    label: 'Brilho Difuso',
    look: 'Luz branca difusa e granulada nas partes claras.',
    category: 'photo',
    family: F,
    powerpoint: 'Brilho Difuso / Glow Diffused',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [num('diffusion', 'Difusão', 'fraction', 0, 1, 0.5, 0.05)],
    apply: glowDiffused,
  },
  {
    id: 'blur',
    label: 'Desfoque',
    look: 'Desfoque suave e uniforme.',
    category: 'blur-distort',
    family: F,
    powerpoint: 'Desfoque / Blur',
    cost: 'light',
    seeded: false,
    alpha: 'warp',
    params: [num('radius', 'Raio', 'side', 0, 0.05, 0.01, 0.001)],
    apply: blur,
  },
  {
    id: 'light-screen',
    label: 'Tela Clara',
    look: 'Clareado por trás de uma tela de malha fina.',
    category: 'texture',
    family: F,
    powerpoint: 'Tela Clara / Light Screen',
    cost: 'light',
    seeded: false,
    alpha: 'preserve',
    params: [num('grid', 'Tamanho da Grade', 'side', 0.002, 0.02, 0.006, 0.001)],
    apply: lightScreen,
  },
  {
    id: 'watercolor-sponge',
    label: 'Esponja de Aquarela',
    look: 'Aquarela aplicada com esponja: manchas porosas.',
    category: 'paint',
    family: F,
    powerpoint: 'Esponja de Aquarela / Watercolor Sponge',
    cost: 'heavy',
    seeded: true,
    alpha: 'preserve',
    params: [num('size', 'Tamanho do Pincel', 'side', 0.002, 0.02, 0.006, 0.001)],
    apply: watercolorSponge,
  },
  {
    id: 'film-grain',
    label: 'Granulação do Filme',
    look: 'Grão de película fotográfica.',
    category: 'photo',
    family: F,
    powerpoint: 'Granulação do Filme / Film Grain',
    cost: 'light',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('size', 'Tamanho do Grão', 'fraction', 0, 1, 0.4, 0.05),
      num('strength', 'Força', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: filmGrain,
  },
  {
    id: 'mosaic-bubbles',
    label: 'Bolhas de Mosaico',
    look: 'Mosaico de bolhas arredondadas com brilho.',
    category: 'texture',
    family: F,
    powerpoint: 'Bolhas de Mosaico / Mosaic Bubbles',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('pressure', 'Pressão', 'fraction', 0, 1, 0.5, 0.05),
      num('size', 'Tamanho', 'side', 0.01, 0.06, 0.025, 0.002),
    ],
    apply: mosaicBubbles,
  },
  {
    id: 'glass',
    label: 'Vidro',
    look: 'Visto através de vidro canelado/fosco.',
    category: 'blur-distort',
    family: F,
    powerpoint: 'Vidro / Glass',
    cost: 'medium',
    seeded: true,
    alpha: 'warp',
    params: [
      num('scaling', 'Escala', 'fraction', 0, 1, 0.5, 0.05),
      num('size', 'Tamanho do Relevo', 'side', 0.004, 0.05, 0.015, 0.001),
    ],
    apply: glass,
  },
  {
    id: 'cement',
    label: 'Cimento',
    look: 'Pintado num muro de cimento rachado.',
    category: 'texture',
    family: F,
    powerpoint: 'Cimento / Cement',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [num('cracking', 'Rachaduras', 'fraction', 0, 1, 0.5, 0.05)],
    apply: cement,
  },
  {
    id: 'texturizer',
    label: 'Texturizador',
    look: 'Impresso em tela de pintura com relevo.',
    category: 'texture',
    family: F,
    powerpoint: 'Texturizador / Texturizer',
    cost: 'light',
    seeded: true,
    alpha: 'preserve',
    params: [
      num('scaling', 'Escala', 'side', 0.005, 0.05, 0.015, 0.001),
      num('relief', 'Relevo', 'fraction', 0, 1, 0.5, 0.05),
    ],
    apply: texturizer,
  },
  {
    id: 'pastels-smooth',
    version: 3,
    label: 'Pastéis Suaves',
    look: 'Giz pastel claro e esfumado.',
    category: 'paint',
    family: F,
    powerpoint: 'Pastéis Suaves / Pastels Smooth',
    cost: 'medium',
    seeded: true,
    alpha: 'preserve',
    params: [num('scaling', 'Escala', 'side', 0.002, 0.02, 0.006, 0.001)],
    apply: pastelsSmooth,
  },
];
