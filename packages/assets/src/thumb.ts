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
import type { AssetId, BuiltFile } from '@vnbobo/format';
import sharp from 'sharp';
import { cacheGet, cachePut, sha256Hex } from './cache.ts';
// W20: a parte pura (quais imagens, a configuração) mora em `thumb-plan.ts` (o Publicar no navegador usa)
import { publishedImage, THUMB_CONFIG } from './thumb-plan.ts';
export { isThumbFullscreenObject, publishedImage, THUMB_CONFIG, thumbCandidates } from './thumb-plan.ts';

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
