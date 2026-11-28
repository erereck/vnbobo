/**
 * **Pasta do computador: cores EXATAS** (M1 — fim do "cores aproximadas" do E02/E08; docs/F7_DESENHO.md §14). Numa
 * pasta aberta sem o servidor do VNbobo, a imagem com operações de cor (`colorOps`: Recolorir, Correções,
 * Definir Cor Transparente — e as que vieram do PowerPoint) aparecia SEM o ajuste. Aqui o resolvedor de imagens da
 * fonte é EMBRULHADO: para cada `ImageRef` com `colorOps`, a URL de sempre volta na hora (o render pede síncrono),
 * MARCADA (`#nv-folder=<chave>`), e o Worker (`client.ts`) assa os bytes ORIGINAIS com o MESMO `applyColorOps` do
 * build (`@vnbobo/assets/color-ops`, tolerância do `clrChange` pelo formato REAL dos bytes): PNG decodificado sem o
 * canvas (exato, inclusive nos pixels meio transparentes), o resto por `createImageBitmap` com `premultiplyAlpha:
 * 'none'` e `colorSpaceConversion: 'none'`; a saída é um PNG sem perda. Pronta, os elementos marcados (palco,
 * miniaturas, camada de corte) trocam de URL e as próximas montagens já recebem a assada.
 *
 * GANCHO (pedido à L01/arquiteto do editor — `io/assets.ts` é dela): `assetResolverFor` devolve
 * `withFolderColorBake(resolvedor, source)`; e o aviso "Cores aproximadas" do `io/open.ts` passa a valer só com
 * `!folderColorBakeAvailable()`. A fonte pode TROCAR de pasta (fonte trocável — `io/switchable.ts`): o tipo é
 * conferido a cada chamada e a memória é zerada quando a chave da fonte muda.
 *
 * Memória: a imagem assada que sai do limite (`cacheEntries`, a usada há mais tempo) só tem a URL solta se nenhum
 * elemento da página ainda a mostra (senão fica, acima do limite). Quando o app troca de fonte ele cria um resolvedor
 * NOVO: `disposeFolderColorBake(resolvedorVelho)` solta as URLs do velho (pedido de 1 linha ao dono do `App.tsx` —
 * CONTRACT, seção M1).
 */
import { sniff } from '@vnbobo/assets/sniff';
import { imageVariantKey, type AssetId, type ColorOp, type ImageRef } from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import type { ProjectSource } from '../io/source.ts';
import { imageToolsClient } from './client.ts';

export const FOLDER_BAKE = Object.freeze({
  /** Fragmento que marca a URL provisória. */
  marker: 'nv-folder=',
  /** Imagens assadas guardadas (URLs `blob:`; a usada há mais tempo sai). */
  cacheEntries: 64,
  /** Assaduras ao mesmo tempo. */
  concurrency: 2,
});

export interface FolderBakeDeps {
  /** Bytes originais pela URL de mídia da fonte. */
  load(url: string): Promise<Blob>;
  /** Assa as operações (padrão: no Worker das ferramentas de imagem). */
  bake(blob: Blob, ops: readonly ColorOp[], mime: string | undefined): Promise<Blob>;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  root(): ParentNode | null;
}

type Resolver = AssetResolver & { thumbUrl?: (ref: ImageRef, maxWidthPx: number) => string };

/** O navegador assa no Worker (canvas fora da tela + `createImageBitmap`)? Sem isso, as cores ficam aproximadas. */
export function folderColorBakeAvailable(): boolean {
  return typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function';
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function defaultBake(blob: Blob, ops: readonly ColorOp[], mime: string | undefined): Promise<Blob> {
  const r = await imageToolsClient().request({ type: 'bake', blob, ops, ...(mime ? { mime } : {}) });
  if (r.type === 'baked') return r.blob;
  throw new Error(r.type === 'error' ? r.message : 'resposta inesperada do Worker');
}

/** Formato REAL pelos primeiros bytes (a tolerância do `clrChange` depende dele, como no build). */
async function mimeOf(blob: Blob): Promise<string | undefined> {
  try {
    return sniff(new Uint8Array(await blob.slice(0, 64).arrayBuffer()))?.mime ?? (blob.type || undefined);
  } catch {
    return blob.type || undefined;
  }
}

export interface FolderBake<R> {
  readonly resolver: R;
  /** Termina quando não há assadura esperando nem em andamento (testes). */
  idle(): Promise<void>;
  stats(): { baked: number; failed: number; pending: number };
  dispose(): void;
}

/**
 * Embrulha o resolvedor de uma fonte: só age quando a fonte é uma PASTA do computador (`kind === 'directory'`) —
 * pelo servidor, o servidor assa (variante do `@vnbobo/assets`).
 */
export function createFolderColorBake<R extends Resolver>(
  resolver: R,
  source: Pick<ProjectSource, 'kind' | 'key'>,
  over: Partial<FolderBakeDeps> = {},
): FolderBake<R> {
  const deps: FolderBakeDeps = {
    load: async (url) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.blob();
    },
    bake: defaultBake,
    createUrl: (b) => URL.createObjectURL(b),
    revokeUrl: (u) => URL.revokeObjectURL(u),
    root: () => (typeof document === 'undefined' ? null : document),
    ...over,
  };
  const prevImage = resolver.imageUrl;
  const prevThumb = resolver.thumbUrl;
  const prevMedia = resolver.mediaUrl;
  /** chave → URL assada (ordem = uso). */
  const baked = new Map<string, string>();
  const failed = new Set<string>();
  const running = new Set<string>();
  const queued = new Map<string, ImageRef>();
  let waiters: (() => void)[] = [];
  let sourceKey = source.key;
  let disposed = false;

  const settle = (): void => {
    if (running.size || queued.size) return;
    const w = waiters;
    waiters = [];
    for (const f of w) f();
  };

  const reset = (): void => {
    for (const u of baked.values()) deps.revokeUrl(u);
    baked.clear();
    failed.clear();
    queued.clear();
  };

  /** Algum elemento da página ainda mostra esta URL assada? */
  const inUse = (url: string): boolean => {
    const root = deps.root();
    if (!root) return false;
    const q = JSON.stringify(url);
    return root.querySelector(`img[src=${q}], image[href=${q}], [style*=${q}]`) !== null;
  };

  const swap = (key: string, url: string): void => {
    const root = deps.root();
    if (!root) return;
    const tail = `#${FOLDER_BAKE.marker}${key}`;
    const q = JSON.stringify(tail);
    for (const el of root.querySelectorAll(`img[src$=${q}]`)) el.setAttribute('src', url);
    for (const el of root.querySelectorAll(`image[href$=${q}]`)) el.setAttribute('href', url);
    const re = new RegExp(`url\\(\\s*(["']?)[^"')]*${escapeRe(tail)}\\1\\s*\\)`, 'g');
    for (const el of root.querySelectorAll<HTMLElement>(`[style*=${q}]`)) {
      if (el.style?.backgroundImage) el.style.backgroundImage = el.style.backgroundImage.replace(re, `url("${url}")`);
    }
  };

  const run = async (key: string, ref: ImageRef): Promise<void> => {
    running.add(key);
    const epoch = sourceKey;
    try {
      const blob = await deps.load(prevMedia.call(resolver, ref.asset as AssetId));
      const out = await deps.bake(blob, ref.colorOps ?? [], await mimeOf(blob));
      if (disposed || epoch !== sourceKey) return;
      const url = deps.createUrl(out);
      baked.set(key, url);
      if (baked.size > FOLDER_BAKE.cacheEntries) {
        for (const [k, u] of baked) {
          if (baked.size <= FOLDER_BAKE.cacheEntries) break;
          // a recém-assada e as que ainda estão na tela ficam (soltar quebraria a imagem à vista)
          if (k === key || inUse(u)) continue;
          baked.delete(k);
          deps.revokeUrl(u);
        }
      }
      swap(key, url);
    } catch {
      if (!disposed) failed.add(key);
    } finally {
      running.delete(key);
      pump();
    }
  };

  const pump = (): void => {
    while (!disposed && running.size < FOLDER_BAKE.concurrency && queued.size) {
      const [key, ref] = queued.entries().next().value as [string, ImageRef];
      queued.delete(key);
      void run(key, ref);
    }
    settle();
  };

  const wrap = (ref: ImageRef, url: string): string => {
    if (disposed || source.kind !== 'directory' || !ref.colorOps?.length) return url;
    if (source.key !== sourceKey) {
      sourceKey = source.key;
      reset();
    }
    const key = imageVariantKey(ref);
    const done = baked.get(key);
    if (done !== undefined) {
      baked.delete(key);
      baked.set(key, done);
      return done;
    }
    if (failed.has(key)) return url;
    if (!running.has(key) && !queued.has(key)) {
      queued.set(key, ref);
      pump();
    }
    return url.includes('#') ? url : `${url}#${FOLDER_BAKE.marker}${key}`;
  };

  resolver.imageUrl = (ref, displayPt) => wrap(ref, prevImage.call(resolver, ref, displayPt));
  if (prevThumb) {
    // a miniatura da pasta é uma variante REDUZIDA sem cor; com cor, a assada (inteira) — certa, um pouco maior
    resolver.thumbUrl = (ref, maxWidthPx) => wrap(ref, prevThumb.call(resolver, ref, maxWidthPx));
  }
  return {
    resolver,
    idle() {
      if (disposed || (!running.size && !queued.size)) return Promise.resolve();
      return new Promise<void>((done) => waiters.push(done));
    },
    stats: () => ({ baked: baked.size, failed: failed.size, pending: running.size + queued.size }),
    dispose() {
      if (disposed) return;
      disposed = true;
      resolver.imageUrl = prevImage;
      if (prevThumb) resolver.thumbUrl = prevThumb;
      reset();
      const w = waiters;
      waiters = [];
      for (const f of w) f();
    },
  };
}

/** O gancho do `io/assets.ts` (uma linha): o mesmo resolvedor, embrulhado quando a fonte é uma pasta. */
/** Os embrulhos vivos (o resolvedor devolvido → o embrulho), para `disposeFolderColorBake`. */
const live = new WeakMap<object, FolderBake<Resolver>>();

export function withFolderColorBake<R extends Resolver>(resolver: R, source: Pick<ProjectSource, 'kind' | 'key'>): R {
  if (!folderColorBakeAvailable()) return resolver;
  const bake = createFolderColorBake(resolver, source);
  live.set(bake.resolver, bake);
  return bake.resolver;
}

/**
 * Solta o embrulho de um resolvedor que o app largou (troca de fonte): as URLs `blob:` assadas são revogadas e o
 * resolvedor volta ao de antes. Resolvedor sem embrulho (sem canvas, servidor) ou `null`: nada. GANCHO pedido ao
 * dono do `App.tsx` (1 linha: `useEffect(() => () => disposeFolderColorBake(env.assets), [env.assets])`).
 */
export function disposeFolderColorBake(resolver: object | null | undefined): void {
  if (!resolver) return;
  const bake = live.get(resolver);
  if (!bake) return;
  live.delete(resolver);
  bake.dispose();
}
