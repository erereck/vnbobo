/**
 * Resolver de assets a partir do `BuildManifest` publicado (contrato build → player; o player
 * nunca monta URL com hash por conta própria).
 */
import { builtFileFetchPath, imageVariantKey, type BuildManifest, type BuiltFile, type ImageRef } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';

/**
 * `gameBase` = URL da pasta `game/` (com barra final). Variante não encontrada → cai para o
 * arquivo do próprio asset em `images`/`media` e, por fim, `media/<AssetId>`.
 */
export function createBuildAssetResolver(manifest: BuildManifest, gameBase: string): AssetResolver {
  const url = (file: string): string => gameBase + file;
  return {
    imageUrl(ref) {
      const built = builtImageOf(manifest, ref);
      return built ? url(built.file) : url(`media/${ref.asset}`);
    },
    mediaUrl(asset) {
      const built = manifest.media[asset];
      return built ? url(built.file) : url(`media/${asset}`);
    },
  };
}

/**
 * F8.06 (F8_DESENHO §5.3): a URL da MINIATURA de save de um asset — a variante pequena (~320 px, WebP, ≤ 30 KB) que o
 * build lista em `BuildManifest.thumbs`. `null` = sem variante (site de antes da F8, asset que não pode ser miniatura,
 * asset que sumiu): o slot fica sem miniatura (nunca a imagem grande no lugar).
 */
export function thumbUrl(manifest: Pick<BuildManifest, 'thumbs'>, gameBase: string, asset: string): string | null {
  const built = manifest.thumbs?.[asset];
  return built ? gameBase + built.file : null;
}

/** O arquivo publicado de uma imagem: a variante, senão o arquivo do próprio asset em `images`/`media`. */
export function builtImageOf(
  manifest: Pick<BuildManifest, 'images' | 'media'>,
  ref: Pick<ImageRef, 'asset' | 'colorOps'>,
): BuiltFile | undefined {
  return manifest.images[imageVariantKey(ref)] ?? manifest.images[ref.asset] ?? manifest.media[ref.asset];
}

/**
 * Depois da F8 (PE43): a URL de REDE de um arquivo publicado — o pacote de mídia quando ele mora num
 * (`builtFileFetchPath`), senão o próprio arquivo. "Baixar capítulo" usa esta (o resolvedor devolve `blob:`).
 */
export function builtFetchUrl(gameBase: string, built: Pick<BuiltFile, 'file' | 'pack'>): string {
  return gameBase + builtFileFetchPath(built);
}
