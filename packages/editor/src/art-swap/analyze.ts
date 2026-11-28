/**
 * **Trocar por versões melhores…** — a ANÁLISE (A1 — F7_DESENHO §15): lê as candidatas (pasta ou `.pptx`), as imagens
 * do projeto, calcula as assinaturas e devolve a PROPOSTA (um par por imagem, marcado ou não, com o motivo e onde a
 * imagem é usada). Nada é gravado: quem aplica é `apply.ts` + o comando `asset.swapArt`.
 *
 * PURO quanto ao ambiente: decodificar (`ImageDecode` — `decode.ts` no navegador, `sharp` nos testes), ler os bytes de
 * um asset do projeto e calcular o `AssetId` chegam injetados. Para não decodificar à toa (o SUB tem 728 imagens):
 * 1. o cabeçalho de cada candidata dá o tamanho sem decodificar (`readImageHeader`; SVG pelo `width/height/viewBox`);
 * 2. só se decodifica a imagem do projeto que tem ALGUMA candidata com a proporção a ≤ 3 % (e vice-versa).
 */
import type { AssetEntry, AssetId } from '@vnbobo/format';
import { readImageHeader, sniff } from '@vnbobo/assets/sniff';
import type { EditorDoc } from '../doc/model.ts';
import { ART_SWAP } from './config.ts';
import { findPairs, type ArtPair, type CandidateImage, type CurrentImage, type MatchOptions } from './match.ts';
import { aspectDelta, signatureOf, type ImageSignature, type Pixels } from './signature.ts';
import type { CandidateOrigin, CandidatePart, CandidateSource } from './sources.ts';
import { svgUnsafeReason } from './svg-safety.ts';
import { imageUsage, isSwappable, neededPx, type ImageUse } from './usage.ts';

/** Pixels decodificados para a assinatura (reduzidos a `decodeMaxSide`) + o tamanho NATURAL. */
export interface DecodedImage {
  readonly pixels: Pixels;
  readonly natural: { readonly w: number; readonly h: number };
}

/**
 * Decodifica uma imagem (raster ou SVG) para a assinatura, reduzida para caber em `maxSide` (nunca ampliada; o SVG
 * é desenhado nesse tamanho). Pixels RGBA SEM pré-multiplicar, orientação EXIF aplicada.
 */
export type ImageDecode = (bytes: Uint8Array, kind: 'raster' | 'svg', maxSide: number) => Promise<DecodedImage>;

export interface AnalyzeOptions {
  readonly doc: EditorDoc;
  readonly origin: CandidateOrigin;
  /** Bytes ORIGINAIS de um asset do projeto (servidor, pasta ou pendente). */
  readAsset(id: AssetId, entry: AssetEntry): Promise<Uint8Array>;
  readonly decode: ImageDecode;
  /** `AssetId` de bytes (16 hex do SHA-256 — `io/hash.ts`). */
  assetIdOf(bytes: Uint8Array): Promise<AssetId>;
  readonly signal?: AbortSignal;
  onProgress?(p: AnalyzeProgress): void;
  readonly match?: MatchOptions;
}

export interface AnalyzeProgress {
  readonly phase: 'candidates' | 'project';
  readonly done: number;
  readonly total: number;
}

/** Uma candidata lida (tamanho, assinatura quando decodificada). */
export interface CandidateInfo {
  readonly key: string;
  readonly source: CandidateSource;
  /** Tamanho natural da imagem que vai para o jogo (a raster; só o SVG: o tamanho dele). */
  readonly size: { readonly w: number; readonly h: number };
  readonly vector: boolean;
  /** Tamanho do SVG (quando há) — o desenho vetorial é ampliado sem perda. */
  readonly svgSize?: { readonly w: number; readonly h: number };
  readonly assetId?: AssetId;
  readonly sig?: ImageSignature;
  /** O SVG que vinha junto foi RECUSADO (`svg-safety.ts`: por quê) — a candidata segue só com a raster. */
  readonly svgRefused?: string;
  /** Por que ficou fora (`null` = entrou). */
  readonly problem: string | null;
}

/** Uma linha da grade de revisão. */
export interface ProposalRow extends ArtPair {
  readonly entry: AssetEntry;
  readonly use: ImageUse;
  /** Tamanho NECESSÁRIO da imagem no jogo (px no palco de referência). */
  readonly needPx: { readonly w: number; readonly h: number };
  readonly candidateInfo: CandidateInfo;
}

export interface Proposal {
  readonly origin: { readonly kind: CandidateOrigin['kind']; readonly name: string };
  readonly rows: readonly ProposalRow[];
  readonly candidates: readonly CandidateInfo[];
  readonly stats: {
    /** Imagens do projeto que podem ser trocadas / decodificadas (tinham candidata com a proporção certa). */
    readonly currents: number;
    readonly decodedCurrents: number;
    readonly candidates: number;
    readonly decodedCandidates: number;
    readonly pairs: number;
    readonly marked: number;
    /** Candidatas que são a MESMA imagem de alguma do projeto (mesmos bytes — "já é esta"). */
    readonly identical: number;
    /** Fora: tipo, tamanho ou limite (a lista da origem) + as que não abriram. */
    readonly skipped: number;
    /** SVG recusados pela conferência de segurança (`svg-safety.ts`; a raster que vinha junto continua). */
    readonly svgRefused: number;
    readonly ms: { readonly candidates: number; readonly project: number; readonly match: number };
  };
}

/** Tamanho de um SVG pelo `width`/`height` (com unidade) ou, sem eles, pelo `viewBox`. `null` = desconhecido. */
export function svgSize(text: string): { w: number; h: number } | null {
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return null;
  const attr = (n: string): string | undefined => new RegExp(`\\s${n}\\s*=\\s*["']([^"']*)["']`, 'i').exec(tag)?.[1];
  const UNIT: Record<string, number> = { '': 1, px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4 };
  const len = (v: string | undefined): number | null => {
    const m = v ? /^\s*([0-9.]+(?:e[-+]?\d+)?)\s*([a-z]*)\s*$/i.exec(v) : null;
    const k = UNIT[(m?.[2] ?? '').toLowerCase()];
    if (!m || k === undefined) return null;
    const n = parseFloat(m[1] as string) * k;
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const vb = attr('viewBox')
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const vw = vb && vb.length === 4 && (vb[2] as number) > 0 ? (vb[2] as number) : null;
  const vh = vb && vb.length === 4 && (vb[3] as number) > 0 ? (vb[3] as number) : null;
  let w = len(attr('width'));
  let h = len(attr('height'));
  if (w && !h && vw && vh) h = (w * vh) / vw;
  if (h && !w && vw && vh) w = (h * vw) / vh;
  w ??= vw;
  h ??= vh;
  return w && h ? { w: Math.round(w), h: Math.round(h) } : null;
}

/** Corre `fn` sobre os itens com no máximo `limit` ao mesmo tempo (ordem do resultado = a dos itens). */
async function pool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (t: T, i: number) => Promise<R>,
  signal?: AbortSignal,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      signal?.throwIfAborted();
      const i = next++;
      out[i] = await fn(items[i] as T, i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  signal?.throwIfAborted();
  return out;
}

const RASTER_MIME = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);

/** Lê o cabeçalho de uma candidata (sem decodificar) e devolve os bytes que serão decodificados. */
async function readCandidate(
  src: CandidateSource,
  assetIdOf: (b: Uint8Array) => Promise<AssetId>,
): Promise<{ info: CandidateInfo; bytes: Uint8Array | null; kind: 'raster' | 'svg' }> {
  const fail = (problem: string): { info: CandidateInfo; bytes: null; kind: 'raster' } => ({
    info: { key: src.key, source: src, size: { w: 0, h: 0 }, vector: !!src.svg, problem },
    bytes: null,
    kind: 'raster',
  });
  let svgDims: { w: number; h: number } | undefined;
  let svgRefused: string | undefined;
  if (src.svg) {
    const svgBytes = await src.svg.read();
    const unsafe = svgUnsafeReason(svgBytes);
    if (unsafe && !src.raster) return fail(`SVG recusado: ${unsafe}`);
    if (unsafe) {
      // o SVG não entra no projeto (`svg-safety.ts`): a candidata segue só com a raster
      svgRefused = unsafe;
      src = { key: src.key, raster: src.raster as CandidatePart };
    } else {
      svgDims = svgSize(new TextDecoder().decode(svgBytes)) ?? undefined;
      if (!svgDims && !src.raster) return fail('SVG sem tamanho (width/height/viewBox)');
    }
  }
  if (src.raster) {
    const bytes = await src.raster.read();
    const kind = sniff(bytes);
    if (!kind || !RASTER_MIME.has(kind.mime)) return fail('não é uma imagem PNG, JPEG, GIF, WebP ou BMP');
    const h = readImageHeader(bytes);
    if (!h || !h.w || !h.h) return fail('imagem sem tamanho legível');
    if (h.frames > 1) return fail('imagem animada');
    const turned = (h.orientation ?? 1) >= 5;
    const size = turned ? { w: h.h, h: h.w } : { w: h.w, h: h.h };
    return {
      info: {
        key: src.key,
        source: src,
        size,
        vector: !!src.svg,
        ...(svgDims ? { svgSize: svgDims } : {}),
        ...(svgRefused ? { svgRefused } : {}),
        assetId: await assetIdOf(bytes),
        problem: null,
      },
      bytes,
      kind: 'raster',
    };
  }
  const svgBytes = await (src.svg as NonNullable<CandidateSource['svg']>).read();
  return {
    info: {
      key: src.key,
      source: src,
      size: svgDims as { w: number; h: number },
      vector: true,
      svgSize: svgDims as { w: number; h: number },
      problem: null,
    },
    bytes: svgBytes,
    kind: 'svg',
  };
}

/** A proposta (sem gravar nada). */
export async function analyzeArtSwap(o: AnalyzeOptions): Promise<Proposal> {
  const { doc, signal } = o;
  const stage = { w: doc.project.stage?.w ?? 960, h: doc.project.stage?.h ?? 540 };
  const usage = imageUsage(doc);
  const currents = Object.entries(doc.project.assets).filter(([id, e]) => isSwappable(e, usage.get(id)));
  const curSize = (e: AssetEntry): { w: number; h: number } => ({ w: e.w as number, h: e.h as number });
  const near = (a: { w: number; h: number }, b: { w: number; h: number }): boolean =>
    aspectDelta(a, b) <= (o.match?.maxAspectDelta ?? ART_SWAP.maxAspectDelta);

  // 1. candidatas: cabeçalho de todas; assinatura só das que têm alguma imagem do projeto com a mesma proporção
  const t0 = performance.now();
  let done = 0;
  const cands = o.origin.candidates;
  const infos = await pool(
    cands,
    ART_SWAP.concurrency,
    async (src) => {
      let r: Awaited<ReturnType<typeof readCandidate>>;
      try {
        r = await readCandidate(src, o.assetIdOf);
      } catch (e) {
        r = {
          info: { key: src.key, source: src, size: { w: 0, h: 0 }, vector: !!src.svg, problem: (e as Error).message },
          bytes: null,
          kind: 'raster',
        };
      }
      let info = r.info;
      if (r.bytes && currents.some(([, e]) => near(curSize(e), info.size))) {
        try {
          const d = await o.decode(r.bytes, r.kind, ART_SWAP.decodeMaxSide);
          info = { ...info, sig: signatureOf(d.pixels, info.size) };
        } catch (e) {
          info = { ...info, problem: `não abriu (${(e as Error).message})` };
        }
      }
      o.onProgress?.({ phase: 'candidates', done: ++done, total: cands.length });
      return info;
    },
    signal,
  );
  const t1 = performance.now();

  // 2. imagens do projeto que têm alguma candidata assinada com a mesma proporção
  const signed = infos.filter((c) => c.sig);
  const wanted = currents.filter(([id, e]) => signed.some((c) => c.assetId !== id && near(curSize(e), c.size)));
  done = 0;
  const curImgs = await pool(
    wanted,
    ART_SWAP.concurrency,
    async ([id, e]): Promise<CurrentImage | null> => {
      try {
        const bytes = await o.readAsset(id, e);
        const d = await o.decode(bytes, 'raster', ART_SWAP.decodeMaxSide);
        return { asset: id, sig: signatureOf(d.pixels, curSize(e)), needPx: neededPx(usage.get(id), e, stage) };
      } catch {
        return null; // imagem do projeto que não abre: fica fora da proposta (a verificação do projeto avisa)
      } finally {
        o.onProgress?.({ phase: 'project', done: ++done, total: wanted.length });
      }
    },
    signal,
  );
  const t2 = performance.now();

  // 3. pares
  const candImgs: CandidateImage[] = signed.map((c) => ({
    key: c.key,
    sig: c.sig as ImageSignature,
    vector: c.vector,
    ...(c.vector && !c.source.raster ? { svgOnly: true } : {}),
    ...(c.assetId ? { assetId: c.assetId } : {}),
  }));
  const pairs = findPairs(
    curImgs.filter((c): c is CurrentImage => !!c),
    candImgs,
    o.match,
  );
  const byKey = new Map(infos.map((c) => [c.key, c] as const));
  const curById = new Map(curImgs.filter((c): c is CurrentImage => !!c).map((c) => [c.asset, c] as const));
  const rows: ProposalRow[] = pairs.map((p) => ({
    ...p,
    entry: doc.project.assets[p.current] as AssetEntry,
    use: usage.get(p.current) as ImageUse,
    needPx: (curById.get(p.current) as CurrentImage).needPx,
    candidateInfo: byKey.get(p.candidate) as CandidateInfo,
  }));
  const t3 = performance.now();
  const projectIds = new Set(Object.keys(doc.project.assets));
  return {
    origin: { kind: o.origin.kind, name: o.origin.name },
    rows,
    candidates: infos,
    stats: {
      currents: currents.length,
      decodedCurrents: curImgs.filter(Boolean).length,
      candidates: infos.length,
      decodedCandidates: signed.length,
      pairs: rows.length,
      marked: rows.filter((r) => r.marked).length,
      identical: infos.filter((c) => c.assetId && projectIds.has(c.assetId)).length,
      skipped: o.origin.skipped.length + infos.filter((c) => c.problem).length,
      svgRefused: infos.filter((c) => c.svgRefused || c.problem?.startsWith('SVG recusado')).length,
      ms: { candidates: t1 - t0, project: t2 - t1, match: t3 - t2 },
    },
  };
}
