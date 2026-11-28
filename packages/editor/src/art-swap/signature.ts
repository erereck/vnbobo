/**
 * Assinatura de uma imagem para achar a MESMA arte em outro tamanho (A1 — F7_DESENHO §15). PURO (sem DOM): recebe
 * os pixels já decodificados (RGBA sem pré-multiplicar, em qualquer tamanho — `decode.ts` no navegador, `sharp` nos
 * testes) e devolve:
 *
 * - **dHash de 64 bits**: a imagem em cinza reduzida a 9 × 8 por MÉDIA DE ÁREA (cada pixel de origem pesa pela
 *   fração que cobre — o resultado não depende do tamanho de origem nem do filtro do navegador) e, em cada linha, 1
 *   bit por par de vizinhos (esquerdo mais claro que o direito). Redimensionar e recomprimir mudam poucos bits;
 *   outra arte muda ~metade.
 * - **máscara do dHash**: os bits cujo par de vizinhos difere de verdade (≥ `hashMinStep` em 255). Artes de desenho
 *   têm áreas lisas: ali o vizinho da esquerda e o da direita quase empatam e qualquer ruído (JPEG, 1 % de corte) vira
 *   o bit. A distância (`hashCompare`) só conta os bits FIRMES nas duas — medido nas artes sintéticas: as versões
 *   recomprimidas/cortadas iam a 2–12 bits de distância pelo dHash puro e ficam em 0–3; as artes diferentes ficam
 *   longe do mesmo jeito (7–15). Com poucos bits firmes em comum (imagem quase lisa) não há par.
 * - **miniatura de cor** 16 × 16 (por célula: a cor MÉDIA da parte VISÍVEL + quanto dela é visível): confere a COR e os
 *   DETALHES (o dHash só vê o claro/escuro de 9 × 8 — o mesmo desenho tingido de outra cor, ou com outra roupa, teria
 *   quase o mesmo hash). A comparação (`colorDistance`) só olha as células quase todas visíveis NAS DUAS: a arte
 *   original costuma ter desenho ALÉM do recorte que o jogo usa (medido no PowerPoint de artes do SUB: o fundo de
 *   batalha inteiro × o mesmo fundo já recortado no pentágono, transparente fora dele) e um sprite pode ter sido salvo
 *   sobre branco — o que uma das duas não mostra não é diferença.
 * - **máscaras de FORMA** `maskSide`² (0–255 por célula): a COBERTURA (alfa médio) e a TINTA (alfa × "não é branco"
 *   — o que a imagem desenha de fato; o fundo branco de um sprite salvo sem transparência não é tinta). A conferência
 *   é ASSIMÉTRICA (`inkGap`): a tinta da ATUAL tem de estar coberta pela candidata — a candidata pode ter desenho A MAIS
 *   (a arte original além do recorte), mas não pode faltar a forma que o jogo mostra. Sem isso, silhuetas pretas de
 *   personagens DIFERENTES viravam par: o dHash (9 × 8, composto sobre branco) e a cor (só onde as duas são visíveis)
 *   quase empatam (medido no SUB × o PowerPoint do ep2 — CONTRACT, seção A1).
 * - tamanho natural e proporção.
 *
 * Transparência no dHash: os pixels são compostos sobre BRANCO (um sprite com fundo transparente e a mesma arte com
 * fundo branco dão o mesmo hash; o valor de cor guardado num pixel 100 % transparente não conta).
 */
import { ART_SWAP } from './config.ts';

/** Pixels decodificados: RGBA, 4 bytes por pixel, sem pré-multiplicar. */
export interface Pixels {
  readonly data: Uint8Array | Uint8ClampedArray;
  readonly w: number;
  readonly h: number;
}

export interface ImageSignature {
  /** Tamanho NATURAL (px) — o do arquivo, não o decodificado para a assinatura. */
  readonly w: number;
  readonly h: number;
  /** dHash de 64 bits em 16 dígitos hexadecimais. */
  readonly dhash: string;
  /** Bits FIRMES do dHash (o par de vizinhos difere ≥ `hashMinStep`), 16 hex. */
  readonly dmask: string;
  /**
   * Miniatura `thumbSide`² × 4 (0–255): por célula, a cor MÉDIA dos pixels visíveis (RGB pesado pelo alfa — sem
   * o fundo) e a cobertura (alfa médio).
   */
  readonly thumb: Uint8Array;
  /** Cobertura `maskSide`² (alfa médio por célula, 0–255). */
  readonly cover: Uint8Array;
  /** Tinta `maskSide`² (alfa × não-branco, médio por célula, 0–255) — `inkGap`. */
  readonly ink: Uint8Array;
}

/**
 * Cinza (BT.601) composto sobre branco, RGBA pré-multiplicado (para a média de cor por célula) e a FORMA (alfa e
 * tinta, 2 canais), em `Float32Array` (cor 0–255; alfa e tinta 0–1).
 */
function flatten(px: Pixels): { luma: Float32Array; prgba: Float32Array; shape: Float32Array } {
  const n = px.w * px.h;
  if (px.data.length < n * 4) throw new Error(`Pixels incompletos (${px.data.length} < ${n * 4}).`);
  const luma = new Float32Array(n);
  const prgba = new Float32Array(n * 4);
  const shape = new Float32Array(n * 2);
  const d = px.data;
  const w0 = ART_SWAP.inkWhiteFrom;
  const w1 = ART_SWAP.inkWhiteTo;
  for (let i = 0; i < n; i++) {
    const R = d[i * 4] as number;
    const G = d[i * 4 + 1] as number;
    const B = d[i * 4 + 2] as number;
    const a = (d[i * 4 + 3] as number) / 255;
    const r = R * a;
    const g = G * a;
    const b = B * a;
    prgba[i * 4] = r;
    prgba[i * 4 + 1] = g;
    prgba[i * 4 + 2] = b;
    prgba[i * 4 + 3] = a;
    const bg = 255 * (1 - a);
    luma[i] = 0.299 * (r + bg) + 0.587 * (g + bg) + 0.114 * (b + bg);
    // "branco" pelo canal mais escuro (um amarelo-claro não é branco), em rampa suave (o ruído do JPEG no fundo)
    const white = Math.max(0, Math.min(1, (Math.min(R, G, B) - w0) / (w1 - w0)));
    shape[i * 2] = a;
    shape[i * 2 + 1] = a * (1 - white);
  }
  return { luma, prgba, shape };
}

/**
 * Pesos de uma redução por MÉDIA DE ÁREA num eixo: para cada célula de destino, os índices de origem e a fração de
 * cada um (soma 1). Ampliar (destino maior que a origem) também funciona (cada célula pega um pedaço de 1 pixel).
 */
function areaWeights(src: number, dst: number): { idx: number[]; w: number[] }[] {
  const scale = src / dst;
  const out: { idx: number[]; w: number[] }[] = [];
  for (let t = 0; t < dst; t++) {
    const a = t * scale;
    const b = a + scale;
    const idx: number[] = [];
    const w: number[] = [];
    for (let s = Math.floor(a); s < Math.min(src, Math.ceil(b)); s++) {
      const cover = Math.min(b, s + 1) - Math.max(a, s);
      if (cover > 1e-9) {
        idx.push(s);
        w.push(cover / scale);
      }
    }
    out.push({ idx, w });
  }
  return out;
}

/** Redução por média de área de uma imagem de `ch` canais (separável: linhas, depois colunas). */
export function areaResize(
  src: Float32Array,
  sw: number,
  sh: number,
  ch: number,
  tw: number,
  th: number,
): Float32Array {
  const wx = areaWeights(sw, tw);
  const wy = areaWeights(sh, th);
  const mid = new Float32Array(tw * sh * ch);
  for (let y = 0; y < sh; y++) {
    for (let x = 0; x < tw; x++) {
      const { idx, w } = wx[x] as { idx: number[]; w: number[] };
      for (let c = 0; c < ch; c++) {
        let acc = 0;
        for (let k = 0; k < idx.length; k++)
          acc += (src[(y * sw + (idx[k] as number)) * ch + c] as number) * (w[k] as number);
        mid[(y * tw + x) * ch + c] = acc;
      }
    }
  }
  const out = new Float32Array(tw * th * ch);
  for (let y = 0; y < th; y++) {
    const { idx, w } = wy[y] as { idx: number[]; w: number[] };
    for (let x = 0; x < tw; x++) {
      for (let c = 0; c < ch; c++) {
        let acc = 0;
        for (let k = 0; k < idx.length; k++)
          acc += (mid[((idx[k] as number) * tw + x) * ch + c] as number) * (w[k] as number);
        out[(y * tw + x) * ch + c] = acc;
      }
    }
  }
  return out;
}

const hex8 = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

/** dHash (64 bits, 16 hex) e a máscara dos bits firmes de uma imagem em cinza `w × h`. */
export function dHashOf(luma: Float32Array, w: number, h: number): { dhash: string; dmask: string } {
  const cols = ART_SWAP.hashCols;
  const rows = ART_SWAP.hashRows;
  const g = areaResize(luma, w, h, 1, cols, rows);
  const words = [0, 0];
  const masks = [0, 0];
  let bit = 0;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols - 1; x++) {
      const step = (g[y * cols + x] as number) - (g[y * cols + x + 1] as number);
      const k = bit < 32 ? 0 : 1;
      words[k] = ((words[k] as number) << 1) | (step > 0 ? 1 : 0);
      masks[k] = ((masks[k] as number) << 1) | (Math.abs(step) >= ART_SWAP.hashMinStep ? 1 : 0);
      bit++;
    }
  }
  return {
    dhash: hex8(words[0] as number) + hex8(words[1] as number),
    dmask: hex8(masks[0] as number) + hex8(masks[1] as number),
  };
}

function popcount32(n: number): number {
  let v = n >>> 0;
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

const halves = (h: string): [number, number] => {
  if (!/^[0-9a-f]{16}$/.test(h)) throw new Error(`dHash inválido (${h}).`);
  return [parseInt(h.slice(0, 8), 16), parseInt(h.slice(8), 16)];
};

/** Distância de Hamming entre dois dHash (0–64), todos os bits. */
export function hashDistance(a: string, b: string): number {
  const [a0, a1] = halves(a);
  const [b0, b1] = halves(b);
  return popcount32(a0 ^ b0) + popcount32(a1 ^ b1);
}

/** Distância só nos bits FIRMES nas duas assinaturas (`distance`) e quantos são (`bits`). */
export function hashCompare(
  a: Pick<ImageSignature, 'dhash' | 'dmask'>,
  b: Pick<ImageSignature, 'dhash' | 'dmask'>,
): { distance: number; bits: number } {
  const [a0, a1] = halves(a.dhash);
  const [b0, b1] = halves(b.dhash);
  const [m0, m1] = halves(a.dmask);
  const [n0, n1] = halves(b.dmask);
  const k0 = m0 & n0;
  const k1 = m1 & n1;
  return { distance: popcount32((a0 ^ b0) & k0) + popcount32((a1 ^ b1) & k1), bits: popcount32(k0) + popcount32(k1) };
}

/** Diferença de cor entre duas miniaturas (0–255 por canal). */
export interface ColorDistance {
  /** Média das células comparadas. */
  readonly mean: number;
  /** A célula MAIS diferente — pega um detalhe trocado (um olho, a roupa) que a média dilui. */
  readonly max: number;
  /** Células comparadas (as quase todas visíveis nas duas). */
  readonly cells: number;
}

/**
 * Diferença de cor entre duas miniaturas, só nas células quase todas visíveis NAS DUAS (cobertura ≥
 * `minCellCover`); a diferença de uma célula é a média dos 3 canais. Sem célula em comum (uma imagem transparente onde
 * a outra desenha): 255 — não dá para dizer que é a mesma arte.
 */
export function colorDistance(a: Uint8Array, b: Uint8Array): ColorDistance {
  if (a.length !== b.length || !a.length || a.length % 4) throw new Error('Miniaturas de tamanhos diferentes.');
  const minCover = Math.round(ART_SWAP.minCellCover * 255);
  let acc = 0;
  let cells = 0;
  let max = 0;
  for (let i = 0; i < a.length; i += 4) {
    if ((a[i + 3] as number) < minCover || (b[i + 3] as number) < minCover) continue;
    let cell = 0;
    for (let c = 0; c < 3; c++) cell += Math.abs((a[i + c] as number) - (b[i + c] as number));
    cell /= 3;
    acc += cell;
    cells++;
    if (cell > max) max = cell;
  }
  return cells ? { mean: acc / cells, max, cells } : { mean: 255, max: 255, cells: 0 };
}

/**
 * Quanto da TINTA da atual a candidata NÃO cobre (0 = tudo coberto; 0,3 = 30 % da forma da atual fica transparente na
 * candidata). ASSIMÉTRICA de propósito: a candidata pode desenhar a mais (a arte original além do recorte, o sprite
 * salvo sobre branco), mas não pode faltar o que o jogo mostra. A cobertura da candidata numa célula é a MAIOR da
 * vizinhança de raio `radius` (tolera o desalinhamento de um corte de 1–2 % na borda).
 */
export function inkGap(
  cur: Pick<ImageSignature, 'ink'>,
  cand: Pick<ImageSignature, 'cover'>,
  radius: number = ART_SWAP.inkRadius,
): number {
  const side = ART_SWAP.maskSide;
  if (cur.ink.length !== side * side || cand.cover.length !== side * side) {
    throw new Error('Máscaras de tamanhos diferentes.');
  }
  let total = 0;
  let missing = 0;
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const ink = cur.ink[y * side + x] as number;
      if (!ink) continue;
      let c = 0;
      for (let yy = Math.max(0, y - radius); yy <= Math.min(side - 1, y + radius); yy++)
        for (let xx = Math.max(0, x - radius); xx <= Math.min(side - 1, x + radius); xx++)
          c = Math.max(c, cand.cover[yy * side + xx] as number);
      total += ink;
      if (ink > c) missing += ink - c;
    }
  }
  return total ? missing / total : 0;
}

/** Diferença relativa entre as proporções (0 = iguais; 0,03 = 3 %). */
export function aspectDelta(a: { w: number; h: number }, b: { w: number; h: number }): number {
  const ra = a.w / a.h;
  const rb = b.w / b.h;
  if (!Number.isFinite(ra) || !Number.isFinite(rb) || ra <= 0 || rb <= 0) return Infinity;
  return Math.abs(ra - rb) / Math.max(ra, rb);
}

/**
 * Assinatura dos pixels decodificados. `natural` = o tamanho do ARQUIVO (o decodificado pode ter sido reduzido para
 * ganhar tempo); ausente = o dos pixels.
 */
export function signatureOf(px: Pixels, natural?: { w: number; h: number }): ImageSignature {
  if (px.w < 1 || px.h < 1) throw new Error('Imagem vazia.');
  const { luma, prgba, shape } = flatten(px);
  const side = ART_SWAP.thumbSide;
  const t = areaResize(prgba, px.w, px.h, 4, side, side);
  const clamp = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));
  const thumb = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const a = t[i * 4 + 3] as number;
    // a cor da PARTE visível da célula (média pré-multiplicada ÷ cobertura); célula vazia = preta e cobertura 0
    for (let c = 0; c < 3; c++) thumb[i * 4 + c] = a > 1e-6 ? clamp((t[i * 4 + c] as number) / a) : 0;
    thumb[i * 4 + 3] = clamp(a * 255);
  }
  const ms = ART_SWAP.maskSide;
  const m = areaResize(shape, px.w, px.h, 2, ms, ms);
  const cover = new Uint8Array(ms * ms);
  const ink = new Uint8Array(ms * ms);
  for (let i = 0; i < ms * ms; i++) {
    cover[i] = clamp((m[i * 2] as number) * 255);
    ink[i] = clamp((m[i * 2 + 1] as number) * 255);
  }
  return { w: natural?.w ?? px.w, h: natural?.h ?? px.h, ...dHashOf(luma, px.w, px.h), thumb, cover, ink };
}

/** Tamanho de decodificação para a assinatura: o natural reduzido para caber em `decodeMaxSide` (nunca ampliado). */
export function decodeSize(
  natural: { w: number; h: number },
  maxSide: number = ART_SWAP.decodeMaxSide,
): {
  w: number;
  h: number;
} {
  const s = Math.min(1, maxSide / Math.max(natural.w, natural.h));
  return { w: Math.max(1, Math.round(natural.w * s)), h: Math.max(1, Math.round(natural.h * s)) };
}
