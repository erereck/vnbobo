/**
 * R1 (F7) — resolvedor de imagens/mídia que TROCA de versão: o jogo recebe UM objeto (`GameOptions.assets`) na
 * criação; quando a fonte de slides passa para a versão nova publicada, o player troca o manifesto POR DENTRO dele
 * (`swap`) antes de o slide novo ser montado — as variantes com hash da versão nova resolvem, nenhuma volta para o
 * `media/<AssetId>` cru. O mesmo `createBuildAssetResolver` de sempre faz a conta (`../assets.ts`).
 *
 * Também avisa (`onUnknown`) quando um slide pede um asset que NEM EXISTE no manifesto atual: com os pedaços de nome
 * fixo de antes do B1, é o sintoma de um pedaço da versão nova lido com o manifesto velho (o player pede uma
 * conferência da versão — `VersionRecovery`).
 */
import { imageVariantKey, type AssetId, type BuildManifest, type BuiltFile } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { builtImageOf, createBuildAssetResolver } from '../assets.ts';
import {
  MediaPackStore,
  type MediaPackStats,
  type MediaPackStoreOptions,
  type PackPrepareOptions,
} from '../media-packs.ts';

export interface VersionedAssetResolver extends AssetResolver {
  /** Passa a resolver pelo manifesto da versão nova. */
  swap(manifest: BuildManifest): void;
  /** O manifesto em uso. */
  readonly manifest: BuildManifest;
  /** Asset que o manifesto atual não conhece (nem variante, nem arquivo próprio). Devolve o "desligar". */
  onUnknown(listener: (asset: AssetId) => void): () => void;
  /**
   * Depois da F8 (PE43): os números do leitor de pacotes de mídia da versão em uso (`null` = o manifesto não tem
   * pacotes — todo site fora do pacote do itch.io).
   */
  packStats(): MediaPackStats | null;
  /**
   * R1-06: o jogo entrou na seção `key` (`"<capítulo>/<seção>"`; `next` = a seguinte) — a loja de pacotes revoga o que nem
   * esta seção nem a anterior usaram (`MediaPackStore.enterSection`). Sem pacotes: nada.
   */
  enterSection(key: string, next?: string): void;
}

/** PE43: a loja de pacotes de um manifesto (`null` = sem pacotes: o resolvedor de sempre). */
function storeFor(manifest: BuildManifest, gameBase: string, opts: MediaPackStoreOptions): MediaPackStore | null {
  if (!manifest.packs || !Object.keys(manifest.packs).length) return null;
  const store = new MediaPackStore(manifest, gameBase, opts);
  return store.empty ? null : store;
}

export function versionedAssetResolver(
  manifest: BuildManifest,
  gameBase: string,
  /** PE43 (opcional): `fetch`/URLs/memória/registro do leitor de pacotes (testes). */
  packOptions: MediaPackStoreOptions = {},
): VersionedAssetResolver {
  let current = manifest;
  let inner = createBuildAssetResolver(manifest, gameBase);
  let packs = storeFor(manifest, gameBase, packOptions);
  /** PE43: a URL de um arquivo agrupado (a `blob:` do pacote pronto, ou o PNG 1×1 de um pedido sem `prepare`). */
  const packedUrl = (built: BuiltFile | undefined): string | null => {
    if (!packs || !built?.pack || !packs.packed(built)) return null;
    // PE47: o pacote a caminho (o slide entrou com o teto vencido) = a URL provisória, sem contar miss
    return packs.urlFor(built) ?? packs.pendingUrl(built) ?? packs.miss(built);
  };
  const listeners = new Set<(asset: AssetId) => void>();
  /** Avisa quando o resolvedor cairia no `media/<AssetId>` cru (nem variante, nem arquivo do próprio asset). */
  const check = (asset: AssetId, variant?: string): void => {
    if (!listeners.size || current.images[asset] || current.media[asset]) return;
    if (variant !== undefined && current.images[variant]) return;
    for (const l of [...listeners]) l(asset);
  };
  const resolver: VersionedAssetResolver = {
    imageUrl(ref, displayPt) {
      if (listeners.size) check(ref.asset, imageVariantKey(ref));
      return (packs && packedUrl(builtImageOf(current, ref))) || inner.imageUrl(ref, displayPt);
    },
    mediaUrl(asset) {
      check(asset);
      return (packs && packedUrl(current.media[asset])) || inner.mediaUrl(asset);
    },
    swap(next) {
      current = next;
      inner = createBuildAssetResolver(next, gameBase);
      // PE43: loja nova para a versão nova; a velha revoga as URLs dela
      packs?.dispose();
      packs = storeFor(next, gameBase, packOptions);
    },
    enterSection(key, next) {
      packs?.enterSection(key, next);
    },
    packStats() {
      return packs ? { ...packs.stats, evicted: [...packs.stats.evicted] } : null;
    },
    get manifest() {
      return current;
    },
    onUnknown(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
  // PE43: `prepare` SÓ existe quando a versão em uso tem pacotes (getter): sem pacotes o runtime nem monta o conjunto de
  // assets (o caminho de sempre)
  // PE47: as opções (`background` da pré-carga) passam adiante
  const prepare = (assets: ReadonlySet<AssetId>, signal?: AbortSignal, opts?: PackPrepareOptions): Promise<void> =>
    packs ? packs.prepare(assets, signal, opts) : Promise.resolve();
  Object.defineProperty(resolver, 'prepare', { get: () => (packs ? prepare : undefined), enumerable: true });
  return resolver;
}
