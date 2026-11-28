/**
 * F8.06 (F8_DESENHO §5.3) — a VARIANTE PEQUENA das imagens que podem ser miniatura de save (`SaveData.thumb`):
 * ~320 px de largura, WebP, ≤ 30 KB, listada em `BuildManifest.thumbs`. Node + sharp.
 *
 * - **Quais imagens** (`thumbCandidates`): o fundo de imagem de cada slide (`Slide.background` resolvido) e cada imagem
 *   de TELA CHEIA (primeiro nível, não `ui`, cobrindo ≥ `THUMB_CONFIG.fullscreenMinArea` do palco) — a MESMA regra do
 *   runtime (`@vnbobo/runtime` `isThumbFullscreen`/`saveThumbAsset`; teste de paridade em `assets/test/thumb-*`).
 * - **De onde**: da imagem JÁ PUBLICADA do asset (`BuildManifest.images[asset]`, em `game/`) — o mesmo visual do jogo
 *   (efeitos de cor do build), sem reler o original. Animada = o 1º quadro.
 * - **Quais imagens (2)**: também o asset FIXO de cada `setImage` cujo alvo é uma imagem de tela cheia (o runtime grava o
 *   asset trocado pelo mundo). `setImage` com `assetExpr` não é resolvível no build: fica sem miniatura (o slot mostra
 *   o rótulo, como hoje).
 * - **Como**: cabe DENTRO de `width` × `height` (sem ampliar — imagem alta também é limitada), WebP com a qualidade
 *   descendo até caber em `maxBytes`; nem a menor cabe = encolhe (`scales`) e tenta de novo; nem assim = ERRO (vai
 *   para `failed`, a CLI avisa; nunca publica acima do teto). Cache em disco (`cache.ts`) pela chave = bytes da imagem
 *   publicada + parâmetros + versão.
 * - Nome publicado: `media/thumbs/<AssetId>-<sha8>.webp` (os cabeçalhos de cache imutável de `game/media/` valem).
 *
 * Quem chama: o `buildSite` da CLI (`cli/src/commands/build.ts`) — o MESMO do Publicar do editor (`@vnbobo/cli/site`).
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { AssetId, BuiltFile, Project, SceneObject, Slide } from '@vnbobo/format';
import sharp from 'sharp';
import { cacheGet, cachePut, sha256Hex } from './cache.ts';

export const THUMB_CONFIG = {
  /** Largura máxima da miniatura (px). */
  width: 320,
  /** Altura máxima da miniatura (px; imagem alta/estreita também é limitada). */
  height: 320,
  /** Teto do arquivo (bytes). */
  maxBytes: 30 * 1024,
  /** Qualidades WebP tentadas, nesta ordem (fica a 1ª que cabe). */
  qualities: [74, 62, 50, 40, 30, 22] as readonly number[],
  /** Escalas da caixa tentadas quando nem a menor qualidade cabe (nenhuma cabe = erro). */
  scales: [1, 0.75, 0.5, 0.35, 0.25] as readonly number[],
  /** Fração mínima do palco que uma imagem cobre para ser "tela cheia" (a mesma do runtime). */
  fullscreenMinArea: 0.9,
  /** Pasta dentro de `game/`. */
  dir: 'media/thumbs',
  /** Versão do passo (entra na chave do cache). */
  version: 2,
} as const;

/** A imagem é de TELA CHEIA para a miniatura? (mesma regra de `isThumbFullscreen` do runtime). */
export function isThumbFullscreenObject(o: SceneObject, stage: { w: number; h: number }): boolean {
  if (o.kind !== 'image' || o.ui === true) return false;
  return Math.max(0, o.w) * Math.max(0, o.h) >= THUMB_CONFIG.fullscreenMinArea * stage.w * stage.h;
}

/**
 * Os assets que podem ser miniatura: fundos de imagem e imagens de tela cheia dos slides RESOLVIDOS, mais o asset fixo
 * de cada `setImage` (em qualquer lugar das seções) cujo alvo — por ID ou por `identity` — é uma imagem de tela cheia.
 */
export function thumbCandidates(
  project: Pick<Project, 'stage'>,
  sections: Iterable<{ slides: readonly Pick<Slide, 'objects' | 'background'>[] }>,
): Set<AssetId> {
  const out = new Set<AssetId>();
  const full = new Set<string>();
  const secs = [...sections];
  for (const sec of secs)
    for (const s of sec.slides) {
      if (s.background.type === 'image') out.add(s.background.image.asset);
      for (const o of s.objects)
        if (o.kind === 'image' && isThumbFullscreenObject(o, project.stage)) {
          out.add(o.image.asset);
          full.add(o.id);
          const identity = (o as { identity?: unknown }).identity;
          if (typeof identity === 'string') full.add(`identity:${identity}`);
        }
    }
  if (full.size) for (const sec of secs) collectSetImage(sec, full, out, 0);
  return out;
}

/** Varre (profundidade limitada) atrás de `{ do: 'setImage', target, asset }` com alvo em `full`. */
function collectSetImage(node: unknown, full: ReadonlySet<string>, out: Set<AssetId>, depth: number): void {
  if (depth > 64 || node === null || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const x of node) collectSetImage(x, full, out, depth + 1);
    return;
  }
  const r = node as Record<string, unknown>;
  if (r.do === 'setImage' && typeof r.asset === 'string') {
    const t = r.target;
    const key =
      typeof t === 'string'
        ? t
        : t && typeof t === 'object' && typeof (t as { identity?: unknown }).identity === 'string'
          ? `identity:${(t as { identity: string }).identity}`
          : undefined;
    if (key !== undefined && full.has(key)) out.add(r.asset as AssetId);
  }
  for (const v of Object.values(r)) collectSetImage(v, full, out, depth + 1);
}

/** Sufixo da variante com efeito de cor: `imageVariantKey` = `<asset>-<fnv1a64 em 16 hex>` (`format/src/hash.ts`). */
const COLOR_VARIANT_SUFFIX_RE = /^-[0-9a-f]{16}$/;

/** A imagem publicada de um asset: `images[asset]`, senão a 1ª variante com efeito de cor (`<asset>-…`). */
function publishedImage(images: Readonly<Record<string, BuiltFile>>, asset: AssetId): BuiltFile | undefined {
  const own = images[asset];
  if (own) return own;
  for (const [k, v] of Object.entries(images))
    if (k.startsWith(asset) && COLOR_VARIANT_SUFFIX_RE.test(k.slice(asset.length))) return v;
  return undefined;
}

/** O erro de quando nem a menor qualidade na menor escala cabe no teto (vai para `ThumbBuildResult.failed`). */
export class ThumbTooLargeError extends Error {
  readonly smallest: number;
  readonly maxBytes: number;
  constructor(smallest: number, maxBytes: number) {
    super(`miniatura não cabe em ${maxBytes} B (a menor tentativa deu ${smallest} B)`);
    this.name = 'ThumbTooLargeError';
    this.smallest = smallest;
    this.maxBytes = maxBytes;
  }
}

/**
 * WebP pequeno de uma imagem (bytes): cabe dentro de `width` × `height` (sem ampliar), qualidade descendo até caber;
 * nem a menor cabe = encolhe a caixa (`THUMB_CONFIG.scales`); nem assim = `ThumbTooLargeError` (nunca acima do teto).
 */
export async function makeThumb(
  input: Uint8Array,
  opts: { width?: number; height?: number; maxBytes?: number } = {},
): Promise<{ data: Uint8Array; w: number; h: number; quality: number }> {
  const width = opts.width ?? THUMB_CONFIG.width;
  const height = opts.height ?? THUMB_CONFIG.height;
  const maxBytes = opts.maxBytes ?? THUMB_CONFIG.maxBytes;
  let smallest = Infinity;
  for (const scale of THUMB_CONFIG.scales)
    for (const quality of THUMB_CONFIG.qualities) {
      const { data, info } = await sharp(input, { animated: false })
        .resize({
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale)),
          fit: 'inside',
          withoutEnlargement: true,
        })
        .webp({ quality, effort: 4 })
        .toBuffer({ resolveWithObject: true });
      if (data.length <= maxBytes) return { data: new Uint8Array(data), w: info.width, h: info.height, quality };
      smallest = Math.min(smallest, data.length);
    }
  throw new ThumbTooLargeError(smallest, maxBytes);
}

export interface ThumbBuildResult {
  thumbs: Record<AssetId, BuiltFile>;
  made: number;
  cached: number;
  /** Assets candidatos sem imagem publicada (ex. SVG não publicado) — sem miniatura. */
  missing: number;
  failed: string[];
  ms: number;
}

/** Gera as miniaturas dos `candidates` em `gameDir` (regras no topo do arquivo). */
export async function buildThumbs(opts: {
  candidates: Iterable<AssetId>;
  images: Readonly<Record<string, BuiltFile>>;
  gameDir: string;
  cacheDir: string;
}): Promise<ThumbBuildResult> {
  const t0 = performance.now();
  const thumbs: Record<AssetId, BuiltFile> = {};
  let made = 0;
  let cached = 0;
  let missing = 0;
  const failed: string[] = [];
  for (const asset of [...new Set(opts.candidates)].sort()) {
    const src = publishedImage(opts.images, asset);
    if (!src || !src.mime.startsWith('image/') || src.mime === 'image/svg+xml') {
      missing++;
      continue;
    }
    try {
      const bytes = await readFile(join(opts.gameDir, src.file));
      const key = sha256Hex(
        bytes,
        `thumb:v${THUMB_CONFIG.version}:${THUMB_CONFIG.width}x${THUMB_CONFIG.height}:${THUMB_CONFIG.maxBytes}:${THUMB_CONFIG.qualities.join(',')}:${THUMB_CONFIG.scales.join(',')}`,
      );
      let hit = await cacheGet(opts.cacheDir, key);
      let data: Uint8Array;
      if (hit) {
        data = await readFile(hit.path);
        cached++;
      } else {
        const t = await makeThumb(bytes);
        data = t.data;
        hit = await cachePut(opts.cacheDir, key, data, {
          mime: 'image/webp',
          ext: 'webp',
          w: t.w,
          h: t.h,
          bytes: data.length,
          sha256: sha256Hex(data),
          encoder: `webp-thumb-q${t.quality}`,
        });
        made++;
      }
      const file = `${THUMB_CONFIG.dir}/${asset}-${hit.meta.sha256.slice(0, 8)}.webp`;
      const abs = join(opts.gameDir, file);
      await mkdir(dirname(abs), { recursive: true });
      await writeFile(abs, data);
      thumbs[asset] = { file, mime: 'image/webp', bytes: data.length, w: hit.meta.w, h: hit.meta.h };
    } catch (e) {
      failed.push(`${asset}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { thumbs, made, cached, missing, failed, ms: performance.now() - t0 };
}
