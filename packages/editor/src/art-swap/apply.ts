/**
 * Da PROPOSTA (`analyze.ts`) às trocas do comando `asset.swapArt` (A1): lê as candidatas escolhidas, monta as
 * entradas dos assets novos (formato real pelos bytes, `AssetId` = SHA-256, tamanho, alfa — como o "Alterar Imagem")
 * e devolve os bytes que a interface põe no `PendingAssets` ANTES de despachar. Nada é gravado aqui.
 *
 * Versão VETORIAL: o jogo desenha o `asset` (raster); o SVG vai junto como `ImageRef.svg` (FORMATO §6.1). A raster
 * que acompanha o SVG (o PNG do PowerPoint) só serve se cobrir o tamanho necessário (o maior entre o que o jogo
 * pede e o da imagem atual); senão o SVG é DESENHADO nesse tamanho (`RasterizeSvg` — canvas no navegador) e o PNG
 * desenhado entra no lugar. Assim a troca por um vetor nunca deixa a imagem do jogo menor: sem quem desenhe o SVG e
 * com a raster menor que o necessário, a troca é RECUSADA (com a frase), nunca feita pela raster menor.
 *
 * SVG só entra no projeto se passar na conferência de segurança (`svg-safety.ts`) — a análise já tira os recusados;
 * aqui é a segunda trava.
 *
 * F7 (W15, G13): com "Manter as imagens antigas" (`keepOld`), a imagem nova diz de qual saiu —
 * `derivedFrom: { asset: <antiga>, op: 'replace' }` (`withReplaceDerivations`; FORMATO §6.3). Sem `keepOld` não: as
 * antigas sem uso saem do projeto na mesma entrada e o campo ficaria órfão (e a regra de USO do formato — a origem de
 * uma derivada usada conta como usada — impediria justamente essa limpeza).
 */
import type { AssetEntry, AssetId } from '@vnbobo/format';
import { readImageHeader, sniff } from '@vnbobo/assets/sniff';
import type { ArtSwap, SwapArtArgs } from '../doc/commands/art-swap.ts';
import { svgSize, type ProposalRow } from './analyze.ts';
import { ART_SWAP } from './config.ts';
import { svgUnsafeReason } from './svg-safety.ts';

/** Bytes de um asset novo (vão para o `PendingAssets` antes do comando). */
export interface NewMedia {
  readonly id: AssetId;
  readonly entry: AssetEntry;
  readonly bytes: Uint8Array;
}

export interface SwapPlan {
  readonly args: SwapArtArgs;
  readonly media: readonly NewMedia[];
  /** Trocas cuja imagem nova foi DESENHADA a partir do SVG. */
  readonly rasterized: number;
}

/** Desenha um SVG em `w × h` px e devolve o PNG (canvas no navegador; `sharp` nos testes). */
export type RasterizeSvg = (svg: Uint8Array, w: number, h: number) => Promise<Uint8Array>;

export interface PlanDeps {
  assetIdOf(bytes: Uint8Array): Promise<AssetId>;
  /** Sem ela, o vetor só entra com a raster que veio junto, e só se ela cobrir o necessário (senão: recusa). */
  readonly rasterize?: RasterizeSvg;
  /** Nome da origem (`Artes.pptx`, a pasta) — vai para `AssetEntry.origin[].file`. */
  readonly originName: string;
  readonly originKind: 'folder' | 'pptx';
}

const baseName = (p: string): string => p.split('/').pop() ?? p;

/** Entrada de manifesto de uma imagem nova (recusa o que não é imagem). */
export async function mediaEntry(
  bytes: Uint8Array,
  name: string,
  origin: AssetEntry['origin'][number],
  assetIdOf: (b: Uint8Array) => Promise<AssetId>,
): Promise<NewMedia> {
  const kind = sniff(bytes);
  if (!kind || kind.kind !== 'image') throw new Error(`"${name}" não é uma imagem.`);
  if (kind.mime === 'image/svg+xml') {
    const unsafe = svgUnsafeReason(bytes);
    if (unsafe) throw new Error(`O desenho vetorial "${name}" não pode entrar no projeto (${unsafe}).`);
  }
  const id = await assetIdOf(bytes);
  const entry: AssetEntry = {
    kind: 'image',
    mime: kind.mime,
    file: `assets/${id}.${kind.ext}`,
    bytes: bytes.byteLength,
    originalName: name,
    origin: [origin],
  };
  if (kind.mime === 'image/svg+xml') {
    const s = svgSize(new TextDecoder().decode(bytes));
    if (s) {
      entry.w = s.w;
      entry.h = s.h;
    }
  } else {
    const h = readImageHeader(bytes);
    if (h) {
      const turned = (h.orientation ?? 1) >= 5;
      entry.w = turned ? h.h : h.w;
      entry.h = turned ? h.w : h.h;
      if (h.dpi) entry.dpi = turned ? { x: h.dpi.y, y: h.dpi.x } : h.dpi;
      if (h.alphaChannel) entry.hasAlpha = true;
    }
  }
  return { id, entry, bytes };
}

/**
 * Tamanho em que o SVG é desenhado: cobre o necessário E o tamanho da imagem atual (nunca menor que ela), na
 * proporção do SVG, com o teto do build.
 */
export function vectorTarget(
  row: Pick<ProposalRow, 'needPx' | 'entry'>,
  svg: { w: number; h: number },
): { w: number; h: number } {
  const want = { w: Math.max(row.needPx.w, row.entry.w ?? 0), h: Math.max(row.needPx.h, row.entry.h ?? 0) };
  const s = Math.max(want.w / svg.w, want.h / svg.h);
  const cap = ART_SWAP.maxSidePx / Math.max(svg.w * s, svg.h * s);
  const k = s * Math.min(1, cap);
  return { w: Math.max(1, Math.round(svg.w * k)), h: Math.max(1, Math.round(svg.h * k)) };
}

/**
 * F7 (W15, G13): as entradas NOVAS de `args` com `derivedFrom: { asset: <antiga>, op: 'replace', at }` — só a raster
 * que entra no lugar de UMA antiga (duas antigas trocadas pela mesma nova: de qual ela "saiu" é ambíguo, sem o campo) e
 * que ainda não está no projeto (`existing`: uma entrada que já existe não é reescrita pelo comando). O SVG que vai
 * junto (`ImageRef.svg`) não leva o campo. Devolve `args` igual quando nada muda.
 */
export function withReplaceDerivations(
  args: SwapArtArgs,
  existing: Readonly<Record<AssetId, unknown>>,
  at: string = new Date().toISOString(),
): SwapArtArgs {
  const sources = new Map<AssetId, Set<AssetId>>();
  for (const s of args.swaps) {
    if (s.from === s.to) continue;
    const set = sources.get(s.to) ?? new Set<AssetId>();
    set.add(s.from);
    sources.set(s.to, set);
  }
  let changed = false;
  const entries: Record<AssetId, AssetEntry> = { ...(args.entries ?? {}) };
  for (const [to, from] of sources) {
    const entry = entries[to];
    if (!entry || from.size !== 1 || Object.hasOwn(existing, to) || entry.derivedFrom) continue;
    entries[to] = { ...entry, derivedFrom: { asset: [...from][0] as AssetId, op: 'replace', at } };
    changed = true;
  }
  return changed ? { ...args, entries } : args;
}

/** As trocas das linhas escolhidas (as marcadas, ou as que a pessoa marcou/desmarcou). */
export async function planSwaps(
  rows: readonly ProposalRow[],
  chosen: ReadonlySet<AssetId>,
  deps: PlanDeps,
): Promise<SwapPlan> {
  const media = new Map<AssetId, NewMedia>();
  const swaps: ArtSwap[] = [];
  let rasterized = 0;
  const originOf = (path: string): AssetEntry['origin'][number] =>
    deps.originKind === 'pptx' ? { file: deps.originName, part: path } : { file: baseName(path) };
  for (const row of rows) {
    if (!chosen.has(row.current)) continue;
    const src = row.candidateInfo.source;
    let svg: NewMedia | undefined;
    if (src.svg)
      svg = await mediaEntry(await src.svg.read(), baseName(src.svg.path), originOf(src.svg.path), deps.assetIdOf);
    let raster: NewMedia | undefined;
    if (svg) {
      const size = svgSize(new TextDecoder().decode(svg.bytes)) ?? row.candidateInfo.size;
      const target = vectorTarget(row, size);
      const enough = (w: number, h: number): boolean => w >= target.w * 0.98 && h >= target.h * 0.98;
      if (src.raster && enough(row.candidateInfo.size.w, row.candidateInfo.size.h)) {
        raster = await mediaEntry(
          await src.raster.read(),
          baseName(src.raster.path),
          originOf(src.raster.path),
          deps.assetIdOf,
        );
      } else if (deps.rasterize) {
        const png = await deps.rasterize(svg.bytes, target.w, target.h);
        const name = `${baseName(src.svg?.path ?? row.candidate).replace(/\.svg$/i, '')}.png`;
        raster = await mediaEntry(png, name, originOf(src.svg?.path ?? row.candidate), deps.assetIdOf);
        rasterized++;
      } else if (src.raster) {
        // a raster menor deixaria a imagem do jogo MENOR que o necessário (ou que a atual): recusa
        throw new Error(
          `"${baseName(row.candidate)}": a imagem que veio com o desenho vetorial é menor do que o jogo precisa e este navegador não conseguiu desenhar o vetor — desmarque esta linha.`,
        );
      } else {
        throw new Error(`"${row.candidate}" é só vetorial e este navegador não conseguiu desenhá-la.`);
      }
    } else if (src.raster) {
      raster = await mediaEntry(
        await src.raster.read(),
        baseName(src.raster.path),
        originOf(src.raster.path),
        deps.assetIdOf,
      );
    } else throw new Error(`"${row.candidate}" não tem imagem.`);
    if (raster.id === row.current) continue; // a mesma imagem (não deveria chegar aqui: a análise tira)
    if (!media.has(raster.id)) media.set(raster.id, raster);
    if (svg && !media.has(svg.id)) media.set(svg.id, svg);
    swaps.push({ from: row.current, to: raster.id, ...(svg ? { svg: svg.id } : {}) });
  }
  const entries = Object.fromEntries([...media.values()].map((m) => [m.id, m.entry] as const));
  return { args: { swaps, entries }, media: [...media.values()], rasterized };
}
