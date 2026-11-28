/**
 * @vnbobo/assets — pipeline de imagens e mídia do BUILD (Node + sharp/libvips).
 *
 * Regras (análise §4.10, medidas reais: série SUB 506 MB → ~32,5 MB sem música):
 * - formato real pelos bytes (`sniff`), nunca pela extensão (BMP disfarçado → WebP);
 * - UMA versão de cada imagem: redimensionada ao MAIOR tamanho exibido num palco 1920×1080
 *   (com folga `zoomFactor`), WebP qualidade 80; manter JPEG original (sem EXIF) se menor;
 *   WebP sem perdas quando é menor (imagens pequenas);
 * - remover canal alpha quando a imagem é toda opaca;
 * - ASSAR operações de cor (`ColorOp`: clrChange, duotone, grayscale, biLevel, lum, artistic) nos pixels,
 *   gerando a variante `imageVariantKey(ref)`;
 * - GIF animado → WebP animado; áudio → AAC-LC `.m4a` com o ffmpeg do `ffmpeg-static` quando houver (W8;
 *   sem ele, ou quando não compensa, vai como está, com nota); MP4 copiado; `.wdp`/WMF/EMF nunca publicados;
 * - dedupe por hash; cache em disco por (hash de entrada + parâmetros) — refazer tudo do
 *   zero leva minutos, com cache é incremental;
 * - nunca publica fontes da Microsoft (fontes vêm de `@vnbobo/fonts`).
 * Contrato completo: CONTRACT.md. Módulos: `plan.ts` (puro), `variant.ts` (conversão + cache),
 * `color-ops.ts` (puro), `header.ts`/`bmp.ts` (puros), `probe.ts`, `fonts.ts`, `audio.ts` (ffmpeg), `build.ts`.
 */
import type { ColorOp } from '@vnbobo/format';
import { applyColorOps, type ColorOpsOptions } from './color-ops.ts';

export { sniff, type SniffResult } from './sniff.ts';
export { readImageHeader, effectiveFrameDelay, type ImageHeader } from './header.ts';
export { decodeBmp, BmpDecodeError, type DecodedImage } from './bmp.ts';
export {
  ASSET_PIPELINE_DEFAULTS,
  ASSET_PIPELINE_VERSION,
  pipelineSettings,
  type AssetPipelineSettings,
} from './config.ts';
export {
  CLR_CHANGE_TOLERANCE,
  applyColorOps,
  clrChangeToleranceFor,
  isOpaqueRgba,
  lumTable,
  parseHexColor,
  type ColorOpsOptions,
} from './color-ops.ts';
// Efeitos Artísticos (arquiteto, 27/10/2026): registro e despacho puros (também em `@vnbobo/assets/effects`)
export {
  ARTISTIC_CATEGORIES,
  ARTISTIC_EFFECTS,
  ARTISTIC_RUNTIME,
  applyArtistic,
  artisticEffect,
  artisticKernelTag,
  resolveArtisticParams,
  type ArtisticEffectDef,
  type ArtisticFamily,
  type ParamSpec,
} from './effects/index.ts';
export {
  naturalRequest,
  outputSize,
  planImageVariants,
  // Plano completo com as listas do relatório (`unplaced`, `svgOnly`) — Pedido 8 do T06 (fim da onda 1).
  planImages,
  type ImagePlan,
  type ImageVariantRequest,
  type PlanOptions,
} from './plan.ts';
export { mp4VideoSize, probeAsset, type AssetProbe, type ProbeOptions } from './probe.ts';
export {
  AssetConversionError,
  convertImage,
  ensureVariant,
  projectFileIdentity,
  projectFileReader,
  stripJpegMetadata,
  VARIANT_DIGEST_MEMO,
  type AssetIdentity,
  type AssetReader,
  type VariantContext,
  type VariantResult,
} from './variant.ts';
export { cacheGet, cachePaths, cachePut, sha256Hex, type CacheMeta } from './cache.ts';
export { FONTS_CSS, FONTS_DIR, buildFonts, type FontBuildResult } from './fonts.ts';
// W8 (trilha ÁUDIO, Pedido 11): procura do ffmpeg e versão do pipeline de áudio (a CLI e o editor leem `report.audio`).
export { AUDIO_PIPELINE_VERSION, ffmpegStaticPath, findFfmpeg, type FfmpegOption } from './audio.ts';
export {
  MEDIA_DIR,
  buildAssets,
  buildImageVariant,
  variantOnDemand,
  type AssetBuildOptions,
  type AssetBuildReport,
  type AssetBuildResult,
  type AudioBuildStats,
  type SkippedAsset,
} from './build.ts';
// F8.06 (pedido ao plantão, fechamento da onda 2a): a miniatura dos saves feita no build
export {
  THUMB_CONFIG,
  ThumbTooLargeError,
  buildThumbs,
  isThumbFullscreenObject,
  makeThumb,
  thumbCandidates,
  type ThumbBuildResult,
} from './thumb.ts';

/**
 * Aplica operações de cor sobre pixels RGBA (sharp `raw`: 4 canais, 8 bits, alfa direto).
 * Devolve uma cópia (a entrada não muda). Fórmulas e tolerância do `clrChange`: `color-ops.ts`.
 */
export async function bakeColorOps(
  input: Uint8Array,
  ops: readonly ColorOp[],
  opts: ColorOpsOptions = {},
): Promise<Uint8Array> {
  return applyColorOps(input, ops, opts);
}
