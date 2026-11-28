/**
 * Capa da prévia de link (Open Graph — DECISOES #16: substitui o Discord RPC e o título da janela).
 * Dono: T11 CLI.
 *
 * O slide inicial dos jogos importados costuma ser uma vinheta PRETA (SUB TESTE(), Salve a Pátria):
 * "a maior imagem do slide inicial" publicava um retângulo preto 1920×1080 no `og:image`. Agora:
 *
 *   1. ordem dos slides = a ordem em que o jogador os encontra: busca em largura no grafo de fluxo do
 *      verificador (`buildFlowGraph`) a partir de `project.start` (depois as outras entradas), sem a
 *      sobreposição de pausa nem arestas passivas; até `cover.maxSlides` slides;
 *   2. candidatas: imagens PUBLICADAS desses slides (`BuildManifest.images`) grandes o bastante
 *      (`minWidth × minHeight`) e horizontais (`minAspect`: as prévias recortam em 1,91:1), sem
 *      decodificar; no mesmo slide, as de MAIS bytes primeiro (mais detalhe, não mais área);
 *   3. conteúdo pelos pixels (sharp `stats`, até `maxDecodes` imagens): opaca, entropia ≥ `minEntropy`
 *      e desvio-padrão ≥ `minStdev` — preto, degradê e logotipo sobre fundo liso não passam;
 *   4. a primeira que passa vira `game/cover.<hash>.jpg`: JPEG (WebP não aparece em todo app),
 *      1200×630 com recorte central (sem ampliar), até `maxBytes`. Nenhuma passa = sem `og:image`
 *      (nota no build).
 *
 * Escolha do autor (`Project.cover`, aceito pelo arquiteto na T13) vence a heurística: `image` = a variante
 * publicada SEM operações de cor dessa imagem (ou a maior variante dela); `slide` = a maior imagem publicada do
 * slide. Sem checagem de conteúdo (o autor escolheu); sem imagem publicada, cai na heurística. A captura do
 * slide RENDERIZADO (com os textos) no Edge fica para a F1.
 *
 * F5 (P04): a ordem e as imagens vêm do slide RESOLVIDO (`resolveProject`) — o fundo e os sprites que um
 * slide vinculado HERDA também são candidatos, e a fala sem nada próprio não "pula" a imagem da base.
 * Resolver de novo seções já resolvidas não custa nada (nenhum campo da F5: o mesmo objeto).
 */
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type SharpModule from 'sharp';
import {
  collectImageRefs,
  imageVariantKey,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { buildFlowGraph } from '@vnbobo/verify';
import { CLI_CONFIG, CliError, resolveProject } from './config.ts';

/** F5: as seções com o slide RESOLVIDO (a capa é o que o jogador vê); herança que não fecha → as cruas. */
function resolvedForCover(project: Project, sections: readonly SectionFile[]): readonly SectionFile[] {
  try {
    return resolveProject(project, sections).sections;
  } catch (e) {
    if (e instanceof CliError) return sections; // a integridade já acusa (e o build recusa) a cadeia quebrada
    throw e;
  }
}

type Sharp = typeof SharpModule;
let sharpFn: Sharp | undefined;

/**
 * O sharp: primeiro o resolvido a partir da própria CLI — no pacote portátil o `@vnbobo/assets` está EMPACOTADO no
 * `server.mjs` e só o `sharp` existe em `app/node_modules` (sem isto a capa nunca saía no pacote e o site ia sem
 * `og:image`: D2 3 / G15) —; senão, o resolvido a partir do `@vnbobo/assets`. No repositório os dois são o MESMO
 * arquivo (mesma versão, Pedido 10 do T11): a mesma instância do pipeline de assets (um só cache do libvips).
 * (Gancho G15 do PLANO_F7 §2.2, trecho G — aplicado pela W13 onda 1.)
 */
export function loadSharp(): Sharp {
  if (!sharpFn) {
    const req = createRequire(import.meta.url);
    try {
      sharpFn = req('sharp') as Sharp;
    } catch (direct) {
      try {
        sharpFn = createRequire(req.resolve('@vnbobo/assets'))('sharp') as Sharp;
      } catch {
        throw direct; // o erro que importa é o do `sharp` (ausente ou binário quebrado), não o do caminho alternativo
      }
    }
  }
  return sharpFn;
}

/**
 * Slides na ordem em que o jogador os encontra (busca em largura no grafo de fluxo), a partir de
 * `project.start` e depois das outras entradas. Ignora a pausa (`overlay`), as arestas passivas e os
 * destinos dinâmicos (`endShow`, `lastViewed`/`return`).
 */
export function coverSlideOrder(
  project: Project,
  sections: readonly SectionFile[],
  max: number = CLI_CONFIG.cover.maxSlides,
): Slide[] {
  const graph = buildFlowGraph(project, resolvedForCover(project, sections));
  const next = new Map<SlideId, SlideId[]>();
  for (const e of graph.edges) {
    if (e.overlay !== undefined || e.passive || e.to === 'endShow' || e.to === 'dynamic') continue;
    const list = next.get(e.from);
    if (list) list.push(e.to);
    else next.set(e.from, [e.to]);
  }
  const order: Slide[] = [];
  const seen = new Set<SlideId>();
  for (const root of [project.start, ...graph.entries]) {
    if (!root || seen.has(root)) continue;
    seen.add(root);
    const queue: SlideId[] = [root];
    for (let i = 0; i < queue.length && order.length < max; i++) {
      const id = queue[i]!;
      const slide = graph.slides.get(id);
      if (slide) order.push(slide);
      for (const to of next.get(id) ?? [])
        if (!seen.has(to)) {
          seen.add(to);
          queue.push(to);
        }
    }
    if (order.length >= max) break;
  }
  return order;
}

export interface CoverCandidate {
  slide: SlideId;
  /** Chave `imageVariantKey` no manifesto. */
  key: string;
  image: BuiltFile;
}

/** A imagem publicada serve de capa pelo tamanho? (sem decodificar). */
export function coverSizeOk(image: Pick<BuiltFile, 'w' | 'h'>): boolean {
  const c = CLI_CONFIG.cover;
  return !!image.w && !!image.h && image.w >= c.minWidth && image.h >= c.minHeight && image.w / image.h >= c.minAspect;
}

/**
 * Candidatas a capa, na ordem dos slides; no mesmo slide, mais bytes primeiro (empate: chave).
 * Cada ARQUIVO aparece uma vez (o mesmo fundo repetido em vários slides é decodificado uma vez).
 */
export function coverCandidates(slides: readonly Slide[], images: BuildManifest['images']): CoverCandidate[] {
  const out: CoverCandidate[] = [];
  const files = new Set<string>();
  for (const slide of slides) {
    const here: CoverCandidate[] = [];
    for (const ref of collectImageRefs(slide)) {
      const key = imageVariantKey(ref);
      const image = images[key];
      if (!image || files.has(image.file) || !coverSizeOk(image)) continue;
      files.add(image.file);
      here.push({ slide: slide.id, key, image });
    }
    here.sort((a, b) => b.image.bytes - a.image.bytes || a.key.localeCompare(b.key));
    out.push(...here);
  }
  return out;
}

export interface ImageContent {
  /** Entropia do histograma em cinza (bits; 0 = cor única). */
  entropy: number;
  /** Desvio-padrão médio dos canais de cor (0–255). */
  stdev: number;
  opaque: boolean;
}

/**
 * Bytes da imagem para o sharp. NUNCA o caminho: no Windows o libvips mantém o arquivo ABERTO no
 * cache dele, e a troca do site (`rename` da pasta montada) falha com "arquivo em uso".
 */
const readImage = (file: string): Promise<Buffer> => readFile(file);

/** Medidas de conteúdo de uma imagem (sharp `stats`; GIF/WebP animado: o 1º quadro). */
export async function imageContent(file: string): Promise<ImageContent> {
  const s = await loadSharp()(await readImage(file)).stats();
  const color = s.channels.length >= 3 ? s.channels.slice(0, 3) : s.channels.slice(0, 1);
  const stdev = color.reduce((n, ch) => n + ch.stdev, 0) / Math.max(1, color.length);
  return { entropy: s.entropy, stdev, opaque: s.isOpaque };
}

/** Tem conteúdo de verdade para uma prévia de link? (preto, degradê, logo sobre fundo liso: não). */
export function hasCoverContent(c: ImageContent): boolean {
  const cfg = CLI_CONFIG.cover;
  return c.opaque && c.entropy >= cfg.minEntropy && c.stdev >= cfg.minStdev;
}

/**
 * Capa escolhida pelo autor (`Project.cover`), entre as imagens PUBLICADAS: `image` → a variante sem
 * operações de cor (chave = o AssetId) ou, sem ela, a maior variante desse asset; `slide` → a maior imagem
 * publicada do slide. `null` = sem escolha (ou nada publicado para ela).
 */
export function authorCover(
  project: Project,
  sections: readonly SectionFile[],
  images: BuildManifest['images'],
): CoverCandidate | null {
  const c = project.cover;
  if (!c) return null;
  if (c.image) {
    const exact = images[c.image];
    if (exact) return { slide: c.slide ?? project.start, key: c.image, image: exact };
    let best: CoverCandidate | null = null;
    for (const [key, image] of Object.entries(images))
      if (key.startsWith(`${c.image}-`) && (!best || image.bytes > best.image.bytes))
        best = { slide: c.slide ?? project.start, key, image };
    if (best) return best;
  }
  if (c.slide) {
    const slide = resolvedForCover(project, sections)
      .flatMap((f) => f.slides)
      .find((s) => s.id === c.slide);
    let best: CoverCandidate | null = null;
    for (const ref of slide ? collectImageRefs(slide) : []) {
      const key = imageVariantKey(ref);
      const image = images[key];
      if (image && (!best || (image.w ?? 0) * (image.h ?? 0) > (best.image.w ?? 0) * (best.image.h ?? 0)))
        best = { slide: c.slide, key, image };
    }
    if (best) return best;
  }
  return null;
}

export interface CoverChoice {
  candidate?: CoverCandidate & { content: ImageContent };
  /** Slides percorridos e imagens decodificadas (para a nota quando não há capa). */
  slides: number;
  examined: number;
}

/**
 * Escolhe a imagem da capa entre as PUBLICADAS em `gameDir` (só lê): a primeira candidata, na ordem
 * de `coverCandidates`, com conteúdo (`hasCoverContent`). Imagem ilegível é pulada.
 */
export async function findCover(
  project: Project,
  sections: readonly SectionFile[],
  images: BuildManifest['images'],
  gameDir: string,
): Promise<CoverChoice> {
  const resolved = resolvedForCover(project, sections);
  const slides = coverSlideOrder(project, resolved);
  const chosen = authorCover(project, resolved, images);
  if (chosen) {
    try {
      const content = await imageContent(join(gameDir, chosen.image.file));
      return { candidate: { ...chosen, content }, slides: slides.length, examined: 1 };
    } catch {
      // imagem ilegível: segue a heurística
    }
  }
  let examined = 0;
  for (const cand of coverCandidates(slides, images)) {
    if (examined >= CLI_CONFIG.cover.maxDecodes) break;
    examined++;
    let content: ImageContent;
    try {
      content = await imageContent(join(gameDir, cand.image.file));
    } catch {
      continue;
    }
    if (hasCoverContent(content)) return { candidate: { ...cand, content }, slides: slides.length, examined };
  }
  return { slides: slides.length, examined };
}

/**
 * Grava a capa a partir de uma imagem: JPEG `width × height` (recorte central, sem ampliar — imagem
 * menor gera capa menor na mesma proporção), qualidade decrescente até caber em `maxBytes`.
 * Nome pelo conteúdo: `cover.<hash>.jpg` (relativo a `gameDir`).
 */
export async function writeCoverJpeg(source: string, gameDir: string): Promise<BuiltFile> {
  const c = CLI_CONFIG.cover;
  const sharp = loadSharp();
  const input = await readImage(source);
  const meta = await sharp(input).metadata();
  const srcW = meta.width;
  const srcH = meta.pageHeight ?? meta.height;
  const ratio = c.width / c.height;
  const w = Math.max(1, Math.min(c.width, srcW, Math.round(srcH * ratio)));
  const h = Math.max(1, Math.round(w / ratio));
  let jpeg: Buffer | undefined;
  for (const quality of c.quality) {
    jpeg = await sharp(input)
      .resize(w, h, { fit: 'cover', position: 'centre' })
      .flatten({ background: '#000000' })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
    if (jpeg.length <= c.maxBytes) break;
  }
  if (!jpeg) throw new Error('capa: nenhuma qualidade configurada');
  const file = `cover.${createHash('sha256').update(jpeg).digest('hex').slice(0, 8)}.jpg`;
  await writeFile(join(gameDir, file), jpeg);
  return { file, mime: 'image/jpeg', bytes: jpeg.length, w, h };
}

export interface CoverResult {
  /** Arquivo publicado (relativo a `game/`) — `undefined` = sem `og:image`. */
  cover?: BuiltFile & { slide: SlideId; source: string; content: ImageContent };
  slides: number;
  examined: number;
}

/** Escolhe e grava a capa do site em `gameDir` (`findCover` + `writeCoverJpeg`). */
export async function buildCover(
  project: Project,
  sections: readonly SectionFile[],
  images: BuildManifest['images'],
  gameDir: string,
): Promise<CoverResult> {
  const choice = await findCover(project, sections, images, gameDir);
  if (!choice.candidate) return { slides: choice.slides, examined: choice.examined };
  const { slide, image, content } = choice.candidate;
  const file = await writeCoverJpeg(join(gameDir, image.file), gameDir);
  return { cover: { ...file, slide, source: image.file, content }, slides: choice.slides, examined: choice.examined };
}
