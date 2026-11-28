/**
 * Pares "imagem do projeto × candidata" (A1 — F7_DESENHO §15). PURO: só as assinaturas (`signature.ts`) e os
 * tamanhos; quem decodifica e lê os arquivos é `analyze.ts`.
 *
 * - **Par**: proporções a ≤ 3 %, dHash a ≤ 5 bits (nos bits firmes), a COR conferida (média e pior célula, limites
 *   largos — `config.ts`) e a FORMA: a tinta da atual coberta pela candidata (`inkGap`, assimétrico: a candidata pode
 *   desenhar a mais). Candidata com os MESMOS bytes da atual ("já é esta") fica fora.
 * - **Marcado por padrão** só quando vale a pena sem conferir: a evidência é FORTE (distância ≤ 3 com a cor apertada,
 *   ou distância 4–5 com a cor muito apertada) E a imagem do jogo fica MAIOR que a atual (a candidata é maior nos dois
 *   lados; ou é vetorial e o resultado — a raster que veio junto ou o SVG desenhado no tamanho necessário, `apply.ts`
 *   — passa da atual) E não há outra candidata tão parecida quanto ela que seja OUTRA arte (as expressões de um
 *   personagem: mesma pose, outro rosto). Menor, do mesmo tamanho (recomprimida, ou o vetor que não muda o tamanho),
 *   parecida (cor ou distância fora do apertado) ou empatada fica DESMARCADA, com o motivo — a pessoa marca se quiser.
 * - `visibleGain` (informação, não decide): o site publicado MUDA — a atual aparece no jogo maior do que é (o tamanho
 *   necessário vem do uso, `usage.ts`, no palco de referência do build) e a nova cobre mais. Sem ganho visível a troca
 *   marcada continua valendo (a arte maior fica no projeto: Zoom no editor, um build maior no futuro), e a janela diz.
 * - **Uma candidata por imagem**: primeiro a de MELHOR evidência (a forma toda coberta, depois a pior célula de cor,
 *   a média e a distância); entre ela e as que são a MESMA arte que ela (cor quase igual entre as duas: a mesma imagem em dois
 *   tamanhos), a melhor para o jogo (marcada, vetorial, maior). Se OUTRA arte ficou tão perto quanto a mais parecida
 *   (pior célula a menos de `tieColorCell`), a linha vem desmarcada ("várias parecidas").
 *
 * Limite conhecido (de propósito): desenho A MAIS onde a atual é TRANSPARENTE não é diferença — é o caso da arte
 * original além do recorte que o jogo usa (os fundos de pentágono do SUB: 0,5–10 % da tinta da original fora da forma
 * da atual). Então um acessório novo FORA da silhueta (a gota de suor ao lado da cabeça) também não é visto: com mais
 * de uma candidata assim, a linha vem desmarcada (empate — `sameArt` exige a forma igual nos dois sentidos); com uma
 * só, a grade mostra as duas imagens para conferir.
 */
import type { AssetId } from '@vnbobo/format';
import { ART_SWAP } from './config.ts';
import {
  aspectDelta,
  colorDistance,
  hashCompare,
  inkGap,
  type ColorDistance,
  type ImageSignature,
} from './signature.ts';

/** Imagem do projeto que pode ser trocada. */
export interface CurrentImage {
  readonly asset: AssetId;
  readonly sig: ImageSignature;
  /** Tamanho NECESSÁRIO (px no palco de referência do build) — `usage.ts`. */
  readonly needPx: { readonly w: number; readonly h: number };
}

/** Imagem candidata (de uma pasta ou de um `.pptx`). */
export interface CandidateImage {
  /** Chave única na origem (caminho na pasta, parte do pacote). */
  readonly key: string;
  readonly sig: ImageSignature;
  /** `AssetId` que a imagem raster teria (SHA-256 dos bytes) — igual ao da atual = "já é esta". */
  readonly assetId?: AssetId;
  /** Tem a versão VETORIAL (SVG). */
  readonly vector: boolean;
  /** Só o SVG, sem a raster (o tamanho da assinatura é o nominal do SVG). */
  readonly svgOnly?: boolean;
}

/** Por que a proposta está (des)marcada. */
export type PairReason =
  /** Marcada: maior que a atual. */
  | 'bigger'
  /** Marcada: versão vetorial e a imagem do jogo fica maior que a atual. */
  | 'vector'
  /** Desmarcada: versão vetorial, mas a imagem do jogo ficaria do mesmo tamanho da atual. */
  | 'vectorSame'
  /** Desmarcada: menor que a atual. */
  | 'smaller'
  /** Desmarcada: do mesmo tamanho (outra compressão). */
  | 'same'
  /** Desmarcada: parecida (distância 4–5 ou a cor fora do apertado) — confira antes de marcar. */
  | 'far'
  /** Desmarcada: outra candidata, de OUTRA arte, é tão parecida quanto esta — confira qual é a certa. */
  | 'ambiguous'
  /** Desmarcada: a candidata é uma imagem do projeto que também é trocada nesta proposta (troca encadeada). */
  | 'chain';

export interface ArtPair {
  readonly current: AssetId;
  readonly candidate: string;
  /** Distância de Hamming dos dHash (0–64). */
  readonly distance: number;
  /** Diferença relativa das proporções. */
  readonly aspect: number;
  readonly color: ColorDistance;
  /** Fração da forma da atual que a candidata não cobre (`inkGap`). */
  readonly gap: number;
  /** Candidata ÷ atual (lado maior). */
  readonly scale: number;
  readonly marked: boolean;
  readonly reason: PairReason;
  /** O site publicado melhora (a atual aparece ampliada e a nova cobre mais) — só informação. */
  readonly visibleGain: boolean;
  /** Outras candidatas que também formam par com esta imagem (não escolhidas). */
  readonly others: number;
}

export interface MatchOptions {
  readonly maxDistance?: number;
  readonly markDistance?: number;
  readonly maxAspectDelta?: number;
  readonly maxColorMean?: number;
  readonly maxColorCell?: number;
  readonly maxInkGap?: number;
}

/** As medidas de um par possível. */
export interface PairMeasure {
  readonly distance: number;
  readonly aspect: number;
  readonly color: ColorDistance;
  readonly gap: number;
}

/** A candidata forma par com a atual? (`null` = não; senão as medidas). */
export function pairMeasure(cur: ImageSignature, cand: ImageSignature, opts: MatchOptions = {}): PairMeasure | null {
  const aspect = aspectDelta(cur, cand);
  if (aspect > (opts.maxAspectDelta ?? ART_SWAP.maxAspectDelta)) return null;
  const { distance, bits } = hashCompare(cur, cand);
  if (bits < ART_SWAP.minHashBits) return null;
  if (distance > (opts.maxDistance ?? ART_SWAP.maxDistance)) return null;
  const color = colorDistance(cur.thumb, cand.thumb);
  if (color.mean > (opts.maxColorMean ?? ART_SWAP.maxColorMean)) return null;
  if (color.max > (opts.maxColorCell ?? ART_SWAP.maxColorCell)) return null;
  const gap = inkGap(cur, cand);
  if (gap > (opts.maxInkGap ?? ART_SWAP.maxInkGap)) return null;
  return { distance, aspect, color, gap };
}

/** Quanto a atual cobre do tamanho necessário (1 = cobre; < 1 = aparece ampliada no jogo). */
export function coverage(size: { w: number; h: number }, needPx: { w: number; h: number }): number {
  if (needPx.w <= 0 || needPx.h <= 0) return Infinity;
  return Math.min(size.w / needPx.w, size.h / needPx.h);
}

/**
 * A evidência basta para MARCAR sem conferir? (a forma toda coberta; cor apertada; distância 4–5 só com a cor muito
 * apertada)
 */
export function strongEvidence(
  m: Pick<PairMeasure, 'distance' | 'color'> & { readonly gap?: number },
  opts: MatchOptions = {},
): boolean {
  if ((m.gap ?? 0) > ART_SWAP.markInkGap) return false;
  if (m.distance <= (opts.markDistance ?? ART_SWAP.markDistance)) {
    return m.color.max <= ART_SWAP.markColorCell && m.color.mean <= ART_SWAP.markColorMean;
  }
  return m.color.max <= ART_SWAP.markFarColorCell && m.color.mean <= ART_SWAP.markFarColorMean;
}

/**
 * Marcação e motivo de um par (regra no topo do arquivo), sem olhar as outras candidatas (`findPairs` desmarca o
 * empate).
 */
export function judgePair(
  cur: CurrentImage,
  cand: CandidateImage,
  m: Pick<PairMeasure, 'distance' | 'color'> & { readonly gap?: number },
  opts: MatchOptions = {},
): { marked: boolean; reason: PairReason; visibleGain: boolean } {
  const strong = strongEvidence(m, opts);
  const c = cand.sig;
  const a = cur.sig;
  const tol = ART_SWAP.sameSizeTolerance;
  // "do mesmo tamanho" com folga (a mesma arte salva de novo pode ganhar ou perder 1–2 % de borda)
  const linear = Math.sqrt((c.w * c.h) / (a.w * a.h));
  const sameSize = Math.abs(linear - 1) <= tol;
  const bigger = !sameSize && c.w > a.w && c.h > a.h;
  const smaller = !sameSize && c.w <= a.w && c.h <= a.h;
  const now = coverage(a, cur.needPx);
  if (cand.vector) {
    // o resultado: a raster que veio junto, se cobrir o que o jogo pede e a atual; senão o SVG desenhado no maior
    // dos dois (`apply.ts`) — cresce só se a raster for maior que a atual ou se o jogo pedir mais que a atual
    const rasterGrows = !cand.svgOnly && bigger;
    const needGrows = now < 1 / (1 + tol);
    const visibleGain = now < 1 && needGrows;
    if (!rasterGrows && !needGrows) return { marked: false, reason: 'vectorSame', visibleGain: false };
    return { marked: strong, reason: strong ? 'vector' : 'far', visibleGain };
  }
  if (smaller) return { marked: false, reason: 'smaller', visibleGain: false };
  if (!bigger) return { marked: false, reason: 'same', visibleGain: false };
  const visibleGain = now < 1 && coverage(c, cur.needPx) > now;
  return { marked: strong, reason: strong ? 'bigger' : 'far', visibleGain };
}

/** Duas candidatas são a MESMA arte entre si (então tanto faz qual delas — vale a melhor para o jogo)? */
function sameArt(a: ImageSignature, b: ImageSignature, opts: MatchOptions): boolean {
  if (aspectDelta(a, b) > (opts.maxAspectDelta ?? ART_SWAP.maxAspectDelta)) return false;
  const h = hashCompare(a, b);
  if (h.bits < ART_SWAP.minHashBits || h.distance > (opts.maxDistance ?? ART_SWAP.maxDistance)) return false;
  const color = colorDistance(a.thumb, b.thumb);
  if (color.max > ART_SWAP.sameArtColorCell || color.mean > ART_SWAP.sameArtColorMean) return false;
  // a forma igual nos dois sentidos: um acessório a mais fora da silhueta é OUTRA versão (vira empate, não escolha)
  return inkGap(a, b) <= ART_SWAP.sameArtInkGap && inkGap(b, a) <= ART_SWAP.sameArtInkGap;
}

/**
 * Ordem da EVIDÊNCIA (negativo = `a` é mais parecida com a atual): a forma toda coberta primeiro, depois a pior
 * célula, a média e a distância.
 */
function closer(a: PairMeasure, b: PairMeasure): number {
  const fa = a.gap <= ART_SWAP.markInkGap;
  const fb = b.gap <= ART_SWAP.markInkGap;
  if (fa !== fb) return fa ? -1 : 1;
  if (a.color.max !== b.color.max) return a.color.max - b.color.max;
  if (a.color.mean !== b.color.mean) return a.color.mean - b.color.mean;
  return a.distance - b.distance;
}

/** Ordem de preferência para o JOGO entre candidatas da mesma arte (negativo = `a` é melhor). */
function better(
  a: { marked: boolean; vector: boolean; area: number; m: PairMeasure },
  b: { marked: boolean; vector: boolean; area: number; m: PairMeasure },
): number {
  if (a.marked !== b.marked) return a.marked ? -1 : 1;
  if (a.vector !== b.vector) return a.vector ? -1 : 1;
  if (a.area !== b.area) return b.area - a.area;
  return closer(a.m, b.m);
}

/**
 * Os pares: no máximo UM por imagem do projeto, na ordem das imagens (regra da escolha no topo do arquivo). Uma
 * candidata pode servir a várias imagens (a mesma arte usada em dois tamanhos no projeto vira dois assets).
 */
export function findPairs(
  currents: readonly CurrentImage[],
  candidates: readonly CandidateImage[],
  opts: MatchOptions = {},
): ArtPair[] {
  const out: ArtPair[] = [];
  for (const cur of currents) {
    const found: {
      cand: CandidateImage;
      m: PairMeasure;
      j: ReturnType<typeof judgePair>;
      marked: boolean;
      vector: boolean;
      area: number;
    }[] = [];
    for (const cand of candidates) {
      if (cand.assetId === cur.asset) continue; // "já é esta"
      const m = pairMeasure(cur.sig, cand.sig, opts);
      if (!m) continue;
      const j = judgePair(cur, cand, m, opts);
      found.push({ cand, m, j, marked: j.marked, vector: cand.vector, area: cand.sig.w * cand.sig.h });
    }
    if (!found.length) continue;
    // 1. a mais parecida; 2. o grupo da MESMA arte que ela; 3. dele, a melhor para o jogo
    const closest = found.reduce((x, y) => (closer(y.m, x.m) < 0 ? y : x));
    const group = found.filter((f) => f === closest || sameArt(f.cand.sig, closest.cand.sig, opts));
    const best = group.reduce((x, y) => (better(y, x) < 0 ? y : x));
    // empate: outra arte (fora do grupo) tão parecida quanto a mais parecida
    const tied = found.some((f) => !group.includes(f) && f.m.color.max - closest.m.color.max < ART_SWAP.tieColorCell);
    const j = tied && best.j.marked ? { ...best.j, marked: false, reason: 'ambiguous' as const } : best.j;
    out.push({
      current: cur.asset,
      candidate: best.cand.key,
      distance: best.m.distance,
      aspect: best.m.aspect,
      color: best.m.color,
      gap: best.m.gap,
      scale: Math.max(best.cand.sig.w, best.cand.sig.h) / Math.max(cur.sig.w, cur.sig.h),
      marked: j.marked,
      reason: j.reason,
      visibleGain: j.visibleGain,
      others: found.length - 1,
    });
  }
  // troca ENCADEADA (A → B, sendo B uma imagem do projeto que também é trocada, B → C): o comando recusa (o resultado
  // dependeria da ordem) — a de A fica desmarcada, com o motivo; a pessoa escolhe
  const assetOf = new Map(candidates.map((c) => [c.key, c.assetId] as const));
  const swappedAway = new Set(out.filter((p) => p.marked).map((p) => p.current));
  return out.map((p) => {
    const to = assetOf.get(p.candidate);
    return p.marked && to && swappedAway.has(to) ? { ...p, marked: false, reason: 'chain' as const } : p;
  });
}
