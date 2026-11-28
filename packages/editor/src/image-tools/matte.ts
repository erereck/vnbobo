/**
 * **Borda suave** do Remover Plano de Fundo (M1): a máscara binária da `segment.ts` vira ALFA fracionário só numa
 * faixa estreita em volta da fronteira (1 px de cada lado + a vizinhança), e a cor dos pixels meio transparentes é
 * "descontaminada" (sem o halo da cor do fundo antigo quando a imagem vai para outro fundo). PURO.
 *
 * Para cada pixel da faixa: B = média dos pixels de FUNDO certos (fora da faixa) numa janela 7×7 (11×11 se faltar),
 * F = média dos de PRIMEIRO PLANO certos (num objeto FINO, todo dentro da faixa: o pixel do lado dele mais distante
 * de B); alfa = projeção de (C − B) em (F − B) — o modelo de mistura C = αF + (1 − α)B de uma borda suavizada
 * (antialias). Contraste fraco entre F e B (< `minContrast`): alfa pela distância (a máscara borrada 3×3). Pixels
 * da fronteira têm alfa livre; os de dentro da faixa, com contraste fraco, ficam do lado deles (≥ 0,5 no primeiro
 * plano, ≤ 0,5 no fundo) — a textura do objeto não vira furo.
 */

export interface MatteOptions {
  /** Contraste RGB mínimo entre F e B para a projeção (abaixo: alfa pela distância). Padrão 24. */
  minContrast?: number;
  /** Descontaminar a cor dos pixels meio transparentes. Padrão: sim. */
  decontaminate?: boolean;
}

export interface MatteResult {
  /** Pixels na faixa da borda. */
  readonly band: number;
  /** Desses, quantos tiveram o alfa pela projeção (contraste suficiente). */
  readonly projected: number;
}

const BAND_FRONTIER = 1;
const BAND_INNER = 2;

/**
 * Escreve em `out` (RGBA, w × h) a imagem `rgba` com o alfa da máscara suavizado na borda. O alfa da ENTRADA também
 * vale (um pixel já transparente continua transparente). `scratch` (opcional, `w × h` zerado) evita alocar.
 */
export function applyMatte(
  rgba: Uint8Array | Uint8ClampedArray,
  w: number,
  h: number,
  mask: Uint8Array,
  out: Uint8Array | Uint8ClampedArray,
  opts: MatteOptions = {},
  scratch?: Uint8Array,
): MatteResult {
  const n = w * h;
  const minC2 = (opts.minContrast ?? 24) ** 2;
  const strongC2 = 9 * minC2;
  const decon = opts.decontaminate ?? true;
  const band = scratch ?? new Uint8Array(n);
  // 1. cópia + alfa da máscara; a fronteira (difere de um vizinho 4)
  out.set(rgba);
  const list: number[] = [];
  for (let y = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++) {
      const v = mask[p];
      if (!v) out[p * 4 + 3] = 0;
      if (
        (x > 0 && mask[p - 1] !== v) ||
        (x < w - 1 && mask[p + 1] !== v) ||
        (y > 0 && mask[p - w] !== v) ||
        (y < h - 1 && mask[p + w] !== v)
      ) {
        band[p] = BAND_FRONTIER;
        list.push(p);
      }
    }
  }
  // 2. a vizinhança 8 da fronteira
  const frontier = list.length;
  for (let k = 0; k < frontier; k++) {
    const p = list[k] as number;
    const x = p % w;
    const y = (p - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy;
      if (yy < 0 || yy >= h) continue;
      for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx;
        if (xx < 0 || xx >= w) continue;
        const q = yy * w + xx;
        if (!band[q]) {
          band[q] = BAND_INNER;
          list.push(q);
        }
      }
    }
  }
  // 3. na faixa: projeção (ou distância)
  let projected = 0;
  /** Média RGB dos pixels do lado `side` numa janela (`sure`: só os de fora da faixa). */
  const meanOf = (x: number, y: number, r: number, side: number, acc: Float64Array, sure = true): number => {
    let c = 0;
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    const x0 = Math.max(0, x - r);
    const x1 = Math.min(w - 1, x + r);
    for (let yy = y0; yy <= y1; yy++) {
      for (let xx = x0, q = yy * w + x0; xx <= x1; xx++, q++) {
        if ((sure && band[q]) || mask[q] !== side) continue;
        const j = q * 4;
        if ((rgba[j + 3] as number) < 16) continue;
        s0 += rgba[j] as number;
        s1 += rgba[j + 1] as number;
        s2 += rgba[j + 2] as number;
        c++;
      }
    }
    if (c) {
      acc[0] = s0 / c;
      acc[1] = s1 / c;
      acc[2] = s2 / c;
    }
    return c;
  };
  /**
   * Somas ACUMULADAS por coluna dos pixels CERTOS (fora da faixa, alfa ≥ 16) de uma linha, numa altura de `2r + 1`:
   * [contagem, R, G, B] do fundo e [contagem, R, G, B] do primeiro plano (8 vetores; a posição k + 1 soma as colunas
   * `c0` .. `c0 + k`). A janela (2r + 1)² de um pixel = diferença de duas posições.
   */
  interface ColumnSums {
    cap: number;
    c0: number;
    arr: Int32Array[];
  }
  const newSums = (): ColumnSums => ({ cap: 0, c0: 0, arr: [] });
  const fillSums = (S: ColumnSums, y: number, r: number, cA: number, cB: number): void => {
    const m = cB - cA + 1;
    if (m + 1 > S.cap) {
      S.cap = Math.max(m + 1, S.cap * 2, 64);
      S.arr = Array.from({ length: 8 }, () => new Int32Array(S.cap));
    }
    S.c0 = cA;
    const [pcb, pb0, pb1, pb2, pcf, pf0, pf1, pf2] = S.arr as [
      Int32Array,
      Int32Array,
      Int32Array,
      Int32Array,
      Int32Array,
      Int32Array,
      Int32Array,
      Int32Array,
    ];
    const ya = Math.max(0, y - r);
    const yb = Math.min(h - 1, y + r);
    for (let c = cA, k = 0; c <= cB; c++, k++) {
      let cb = 0;
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let cf = 0;
      let f0 = 0;
      let f1 = 0;
      let f2 = 0;
      for (let q = ya * w + c, qe = yb * w + c; q <= qe; q += w) {
        if (band[q]) continue;
        const j = q * 4;
        if ((rgba[j + 3] as number) < 16) continue;
        if (mask[q] === 1) {
          f0 += rgba[j] as number;
          f1 += rgba[j + 1] as number;
          f2 += rgba[j + 2] as number;
          cf++;
        } else {
          b0 += rgba[j] as number;
          b1 += rgba[j + 1] as number;
          b2 += rgba[j + 2] as number;
          cb++;
        }
      }
      pcb[k + 1] = (pcb[k] as number) + cb;
      pb0[k + 1] = (pb0[k] as number) + b0;
      pb1[k + 1] = (pb1[k] as number) + b1;
      pb2[k + 1] = (pb2[k] as number) + b2;
      pcf[k + 1] = (pcf[k] as number) + cf;
      pf0[k + 1] = (pf0[k] as number) + f0;
      pf1[k + 1] = (pf1[k] as number) + f1;
      pf2[k + 1] = (pf2[k] as number) + f2;
    }
  };
  /** As 8 somas da janela (2r + 1)² do pixel da coluna `x` (já preenchidas por `fillSums`). */
  const windowOf = (S: ColumnSums, x: number, r: number, out: Int32Array): void => {
    const a = Math.max(0, x - r) - S.c0;
    const b = Math.min(w - 1, x + r) - S.c0 + 1;
    const arr = S.arr;
    for (let i = 0; i < 8; i++) out[i] = ((arr[i] as Int32Array)[b] as number) - ((arr[i] as Int32Array)[a] as number);
  };
  /** Objeto FINO: a cor do pixel do lado do primeiro plano mais distante de B na janela (o "miolo" do fio). */
  const farthestFrom = (x: number, y: number, r: number, b: Float64Array, acc: Float64Array): number => {
    let best = -1;
    let bestD = -1;
    for (let yy = Math.max(0, y - r); yy <= Math.min(h - 1, y + r); yy++) {
      for (let xx = Math.max(0, x - r); xx <= Math.min(w - 1, x + r); xx++) {
        const q = yy * w + xx;
        if (mask[q] !== 1) continue;
        const j = q * 4;
        if ((rgba[j + 3] as number) < 16) continue;
        const e0 = (rgba[j] as number) - (b[0] as number);
        const e1 = (rgba[j + 1] as number) - (b[1] as number);
        const e2 = (rgba[j + 2] as number) - (b[2] as number);
        const d = e0 * e0 + e1 * e1 + e2 * e2;
        if (d > bestD) {
          bestD = d;
          best = j;
        }
      }
    }
    if (best < 0) return 0;
    acc[0] = rgba[best] as number;
    acc[1] = rgba[best + 1] as number;
    acc[2] = rgba[best + 2] as number;
    return 1;
  };
  const F = new Float64Array(3);
  const B = new Float64Array(3);
  /**
   * Um pixel OPACO da faixa (`p` = `y·w + x`), com as somas dos pixels CERTOS da janela 7 × 7 (`near`) e, quando
   * falta um dos lados nela, da 11 × 11 (`wide`): fundo [contagem, R, G, B], primeiro plano [contagem, R, G, B].
   */
  const shade = (p: number, x: number, y: number, near: Int32Array, wide: Int32Array | null): void => {
    const kind = band[p];
    const i = p * 4;
    const inA = rgba[i + 3] as number;
    const fg = mask[p] === 1;
    // fundo e primeiro plano CERTOS (fora da faixa) em 7 × 7; o que faltar, em 11 × 11
    let nb = near[0] as number;
    let nf = near[4] as number;
    if (nb) {
      B[0] = (near[1] as number) / nb;
      B[1] = (near[2] as number) / nb;
      B[2] = (near[3] as number) / nb;
    }
    if (nf) {
      F[0] = (near[5] as number) / nf;
      F[1] = (near[6] as number) / nf;
      F[2] = (near[7] as number) / nf;
    }
    if (wide !== null) {
      if (!nb) {
        nb = wide[0] as number;
        if (nb) {
          B[0] = (wide[1] as number) / nb;
          B[1] = (wide[2] as number) / nb;
          B[2] = (wide[3] as number) / nb;
        }
      }
      if (!nf) {
        nf = wide[4] as number;
        if (nf) {
          F[0] = (wide[5] as number) / nf;
          F[1] = (wide[6] as number) / nf;
          F[2] = (wide[7] as number) / nf;
        }
      }
    }
    if (!nb) nb = meanOf(x, y, 3, 0, B, false);
    if (!nf && nb) nf = farthestFrom(x, y, 3, B, F);
    let alpha: number;
    const c0 = rgba[i] as number;
    const c1 = rgba[i + 1] as number;
    const c2 = rgba[i + 2] as number;
    const d0 = (F[0] as number) - (B[0] as number);
    const d1 = (F[1] as number) - (B[1] as number);
    const d2 = (F[2] as number) - (B[2] as number);
    // sem um dos lados não há contraste medido (antes valia o F/B que sobrava do pixel ANTERIOR — dependia da ordem)
    const len2 = nb && nf ? d0 * d0 + d1 * d1 + d2 * d2 : 0;
    if (nb && nf && len2 >= minC2) {
      alpha = ((c0 - (B[0] as number)) * d0 + (c1 - (B[1] as number)) * d1 + (c2 - (B[2] as number)) * d2) / len2;
      projected++;
    } else {
      // contraste fraco: a máscara borrada 3×3 (borda suavizada pela distância)
      let s = 0;
      let c = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
          s += mask[yy * w + xx] as number;
          c++;
        }
      }
      alpha = s / c;
    }
    // dentro da faixa (fora da fronteira), com contraste fraco a projeção é pouco confiável (a textura do objeto
    // viraria furo): o pixel fica do lado da máscara; com contraste forte, vale a projeção
    if (kind === BAND_INNER && len2 < strongC2) alpha = fg ? Math.max(0.5, alpha) : Math.min(0.5, alpha);
    alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    out[i + 3] = Math.round(alpha * inA);
    if (decon && alpha > 0 && alpha < 1 && nb) {
      if (alpha < 0.15 && nf) {
        out[i] = Math.round(F[0] as number);
        out[i + 1] = Math.round(F[1] as number);
        out[i + 2] = Math.round(F[2] as number);
      } else {
        const k = 1 - alpha;
        out[i] = clamp255((c0 - k * (B[0] as number)) / alpha);
        out[i + 1] = clamp255((c1 - k * (B[1] as number)) / alpha);
        out[i + 2] = clamp255((c2 - k * (B[2] as number)) / alpha);
      }
    }
  };
  // por LINHA, em TRECHOS de pixels seguidos da faixa: as janelas saem de somas por COLUNA feitas uma vez por trecho
  // (7 leituras por coluna) — antes eram 49 leituras por pixel, e mais 121 quando faltava um dos lados (o grosso da
  // borda suave numa imagem com muito contorno: 0,6–1 s numa de 2500 × 2500 do SUB). A 11 × 11 só é somada no trecho
  // que precisa dela. Somas inteiras: o resultado é o mesmo da janela pixel a pixel.
  const near = newSums();
  const wide = newSums();
  const nearW = new Int32Array(8);
  const wideW = new Int32Array(8);
  // a faixa em ordem de leitura (linha a linha): só ela é percorrida, não a imagem inteira
  const sorted = Int32Array.from(list).sort();
  for (let k = 0; k < sorted.length;) {
    const p0 = sorted[k] as number;
    const x = p0 % w;
    const y = (p0 - x) / w;
    const row = p0 - x;
    // o trecho: os seguintes da lista que são o pixel ao lado, na mesma linha
    let xe = x;
    while (k + 1 < sorted.length && sorted[k + 1] === row + xe + 1 && xe + 1 < w) {
      k++;
      xe++;
    }
    k++;
    fillSums(near, y, 3, Math.max(0, x - 3), Math.min(w - 1, xe + 3));
    let wideReady = false;
    for (let xx = x; xx <= xe; xx++) {
      const p = row + xx;
      if ((rgba[p * 4 + 3] as number) < 16) {
        out[p * 4 + 3] = 0;
        continue;
      }
      windowOf(near, xx, 3, nearW);
      let useWide: Int32Array | null = null;
      if (!nearW[0] || !nearW[4]) {
        if (!wideReady) {
          fillSums(wide, y, 5, Math.max(0, x - 5), Math.min(w - 1, xe + 5));
          wideReady = true;
        }
        windowOf(wide, xx, 5, wideW);
        useWide = wideW;
      }
      shade(p, xx, y, nearW, useWide);
    }
  }
  // deixa a memória de trabalho zerada para a próxima vez
  for (const p of list) band[p] = 0;
  return { band: list.length, projected };
}

function clamp255(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}
