/**
 * Operações de COR (`colorOps` — Formato da Imagem › Cor, Correções, Definir Cor Transparente) ASSADAS
 * NO NAVEGADOR para o palco e as miniaturas do editor (dono: E08).
 *
 * CONTORNO do pedido 1 (E02/arquiteto de plantão): o servidor local monta o plano de variantes pelo
 * DISCO, então uma combinação de cores NOVA (`imageVariantKey` = asset + hash das operações) dá
 * "variante desconhecida", ele serve o ORIGINAL e guarda a falha até reiniciar (mesmo depois de
 * gravar); a pasta do computador nunca assa. Sem isto, escolher "Escala de Cinza" não mudava nada no
 * palco (medido no Edge: o pixel continuava vermelho antes e depois do Ctrl+B).
 *
 * Como funciona — o `AssetResolver` do editor (`env.assets`, `io/assets.ts`) é EMBRULHADO enquanto o
 * gancho está montado (`insert.overlay.tsx`). Para uma imagem com `colorOps` cuja chave NÃO veio do
 * disco (fora do `savedDoc`, a última gravação) ou que este editor já assou antes:
 * 1. a URL de sempre volta na hora (o render pede síncrono), MARCADA com `#nv-color=<chave>` (o
 *    fragmento não vai ao servidor nem muda o `blob:`) — ou, se houver, a última variante já assada do
 *    MESMO asset (arrastar o Brilho não pisca o original a cada passo);
 * 2. os bytes ORIGINAIS (`mediaUrl`: o `blob:` pendente ou o arquivo) são decodificados, as operações
 *    aplicadas com o MESMO `applyColorOps` do build (`@vnbobo/assets/color-ops`, tolerância do
 *    `clrChange` pelo MIME de origem, antes de reduzir) e o PNG vira uma URL `blob:`;
 * 3. os elementos marcados com a chave (palco, miniaturas, camada de corte) trocam de URL; as próximas
 *    montagens já recebem a URL assada (cache LRU). Um asset tem no máximo uma assadura esperando (a
 *    mais nova substitui: o controle deslizante não enfileira cem).
 *
 * As chaves assadas aqui ficam lembradas por projeto (`localStorage`): depois de gravar e recarregar a
 * página, o servidor ainda tem a falha guardada e o editor continua assando. Chaves que vieram do disco
 * ficam com a fonte (o servidor já as assa; a pasta do computador mostra o original — "cores
 * aproximadas", E02). Quando o pedido 1 for atendido, basta não montar o gancho.
 *
 * EFEITOS ARTÍSTICOS (27/10 — docs/EFEITOS_ARTISTICOS.md §1.2/§3.2): uma lista com `op: 'artistic'` é assada no
 * WORKER das ferramentas de imagem (`image-tools/engine.ts`, a mesma `applyColorOps` do build, com `width`/`height`),
 * NUNCA na página — um efeito pesado leva segundos numa foto de 4 MP. A chave do cache e da lembrança ganha a etiqueta
 * das versões dos kernels (`artisticKernelTag`: kernel novo = variante refeita); sem efeito artístico a chave é a de
 * antes. Enquanto a PRÉVIA da aba Efeitos Artísticos está ligada (`setArtisticBakePreview`), as chaves novas com
 * efeito são assadas REDUZIDAS (`COLOR_BAKE.previewPixels`) e não são lembradas.
 */
import { applyColorOps, clrChangeToleranceFor } from '@vnbobo/assets/color-ops';
import { artisticKernelTag } from '@vnbobo/assets/effects';
import {
  collectImageRefs,
  imageVariantKey,
  type AssetId,
  type ColorOp,
  type ImageRef,
  type Slide,
} from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import type { EditorEnv } from '../app/env.tsx';
import type { EditorDoc } from '../doc/model.ts';
import { imageToolsClient } from '../image-tools/client.ts';

export const COLOR_BAKE = Object.freeze({
  /** Fragmento que marca a URL provisória (a troca acha os elementos por ele). */
  marker: 'nv-color=',
  /** Variantes assadas guardadas (URLs `blob:`; a usada há mais tempo sai). */
  cacheEntries: 48,
  /** Assaduras ao mesmo tempo. */
  concurrency: 2,
  /** Acima disto (px), reduz antes de assar — o palco e as miniaturas não precisam de mais. */
  maxPixels: 16_000_000,
  /** Chave do `localStorage` (+ `:<fonte>`) com as chaves assadas no navegador. */
  storageKey: 'novelo.editor.colorBake',
  /** Quantas chaves lembrar por projeto (as mais antigas saem). */
  storedKeys: 300,
  /** Prévia da aba Efeitos Artísticos: assadura reduzida a no máximo isto (px). */
  previewPixels: 500_000,
  /** Separador da etiqueta dos kernels na chave (`<variante>~fx~<etiqueta>`). */
  fxSeparator: '~fx~',
});

/** A lista tem efeito artístico (assado no Worker)? */
export const hasArtistic = (ops: readonly ColorOp[] | undefined): boolean => !!ops?.some((o) => o.op === 'artistic');

/**
 * Chave da assadura no editor: a da variante (`imageVariantKey`) e, só com efeito artístico, a etiqueta das versões
 * dos kernels — o kernel que mudar (`version` subiu) dá uma chave nova (nada de imagem velha no cache/lembrança).
 */
export function bakeKeyOf(ref: Pick<ImageRef, 'asset' | 'colorOps'>): string {
  const key = imageVariantKey(ref);
  const tag = ref.colorOps?.length ? artisticKernelTag(ref.colorOps) : '';
  return tag ? `${key}${COLOR_BAKE.fxSeparator}${tag}` : key;
}

let previewDepth = 0;

/**
 * Liga/desliga a PRÉVIA (aba Efeitos Artísticos: passar o mouse, arrastar um controle): enquanto ligada, as chaves
 * novas com efeito artístico são assadas reduzidas e ficam fora da lembrança. Conta aninhada.
 */
export function setArtisticBakePreview(on: boolean): void {
  previewDepth = Math.max(0, previewDepth + (on ? 1 : -1));
}

/** A prévia está ligada? */
export const artisticBakePreview = (): boolean => previewDepth > 0;

/** Opções de uma assadura. */
export interface BakeOptions {
  /** Reduz a no máximo isto (px) antes de assar. */
  maxPixels?: number;
}

/**
 * Assa no WORKER das ferramentas de imagem (`bake`, `image-tools/engine.ts`): o caminho de toda lista com efeito
 * artístico. Sem Worker (testes), o mesmo motor roda na página.
 */
export async function bakeInWorker(
  blob: Blob,
  ops: readonly ColorOp[],
  mime: string | undefined,
  opts: BakeOptions = {},
): Promise<Blob> {
  const r = await imageToolsClient().request({
    type: 'bake',
    blob,
    ops,
    ...(mime ? { mime } : {}),
    maxPixels: opts.maxPixels ?? COLOR_BAKE.maxPixels,
  });
  if (r.type === 'baked') return r.blob;
  throw new Error(r.type === 'error' ? r.message : 'resposta inesperada do Worker');
}

export interface ColorBakeDeps {
  /** Bytes ORIGINAIS do asset. Padrão: `fetch(assets.mediaUrl(asset))` (pendente `blob:` ou arquivo). */
  load(asset: AssetId): Promise<Blob>;
  /**
   * Assa as operações; devolve a imagem pronta. Padrão: `bakeColorOpsBlob` (canvas, na página) e, com efeito
   * artístico, `bakeInWorker`. `opts.maxPixels` = prévia reduzida.
   */
  bake(blob: Blob, ops: readonly ColorOp[], mime: string | undefined, opts?: BakeOptions): Promise<Blob>;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  /** Onde procurar os elementos marcados (padrão: `document`). */
  root(): ParentNode | null;
  /** Onde lembrar as chaves assadas (padrão: `localStorage`, se houver). */
  storage: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export interface ColorBakeHandle {
  /** Devolve o resolvedor original e solta as URLs. */
  dispose(): void;
  /** Termina quando não há assadura esperando nem em andamento. */
  idle(): Promise<void>;
  stats(): { baked: number; failed: number; remembered: number; pending: number };
}

type Resolver = AssetResolver & { thumbUrl?: (ref: ImageRef, maxWidthPx: number) => string };

/** Canvas 2D com leitura de pixels e `createImageBitmap` (Edge/Chrome; o happy-dom não tem). */
export function canBakeInBrowser(): boolean {
  if (typeof createImageBitmap !== 'function') return false;
  try {
    if (typeof OffscreenCanvas === 'function' && new OffscreenCanvas(1, 1).getContext('2d')) return true;
    return typeof document !== 'undefined' && !!document.createElement('canvas').getContext('2d');
  } catch {
    return false;
  }
}

interface Surface {
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
  png(): Promise<Blob>;
}

function surface(w: number, h: number): Surface {
  if (typeof OffscreenCanvas === 'function') {
    const c = new OffscreenCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (ctx) return { ctx, png: () => c.convertToBlob({ type: 'image/png' }) };
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('canvas 2D indisponível');
  return {
    ctx,
    png: () =>
      new Promise<Blob>((ok, fail) =>
        c.toBlob((b) => (b ? ok(b) : fail(new Error('não foi possível gerar o PNG'))), 'image/png'),
      ),
  };
}

/**
 * Assa `ops` numa imagem (bytes de PNG/JPEG/GIF/BMP/WebP) e devolve um PNG. Pixels RGBA com alfa
 * direto (`getImageData`), as operações na ordem, ANTES de qualquer redução (como o build).
 */
export async function bakeColorOpsBlob(blob: Blob, ops: readonly ColorOp[], mime?: string): Promise<Blob> {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image', premultiplyAlpha: 'none' });
  try {
    const k = Math.min(1, Math.sqrt(COLOR_BAKE.maxPixels / Math.max(1, bmp.width * bmp.height)));
    const w = Math.max(1, Math.round(bmp.width * k));
    const h = Math.max(1, Math.round(bmp.height * k));
    const s = surface(w, h);
    s.ctx.drawImage(bmp, 0, 0, w, h);
    const data = s.ctx.getImageData(0, 0, w, h);
    const px = applyColorOps(new Uint8Array(data.data.buffer, data.data.byteOffset, data.data.byteLength), ops, {
      clrChangeTolerance: clrChangeToleranceFor(mime),
      width: w,
      height: h,
    });
    data.data.set(px);
    s.ctx.putImageData(data, 0, 0);
    return await s.png();
  } finally {
    bmp.close();
  }
}

/** Chaves de variante COM operações de cor de um slide (memo por objeto: o slide é imutável). */
const slideKeys = new WeakMap<Slide, readonly string[]>();
function colorKeysOf(slide: Slide): readonly string[] {
  let keys = slideKeys.get(slide);
  if (!keys) {
    keys = collectImageRefs(slide)
      .filter((r) => !!r.colorOps?.length)
      .map((r) => imageVariantKey(r));
    slideKeys.set(slide, keys);
  }
  return keys;
}

const diskKeysMemo = new WeakMap<EditorDoc, ReadonlySet<string>>();
/** Chaves com cor do documento GRAVADO (`savedDoc`: o que a fonte tem no disco). */
function diskKeysOf(saved: EditorDoc): ReadonlySet<string> {
  let set = diskKeysMemo.get(saved);
  if (!set) {
    const s = new Set<string>();
    for (const slide of Object.values(saved.slides)) for (const k of colorKeysOf(slide)) s.add(k);
    set = s;
    diskKeysMemo.set(saved, set);
  }
  return set;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readList(storage: ColorBakeDeps['storage'], key: string): string[] {
  try {
    const raw = storage?.getItem(key);
    const v = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Embrulha o resolvedor de `env.assets` (ver o topo). `null` = nada a fazer (sem projeto, ou sem
 * canvas — happy-dom — e sem `bake` injetado).
 */
export function installColorBake(env: EditorEnv, over: Partial<ColorBakeDeps> = {}): ColorBakeHandle | null {
  const assets = env.assets as Resolver | null;
  const source = env.source;
  if (!assets || !source) return null;
  if (!over.bake && !canBakeInBrowser()) return null;
  const prevImage = assets.imageUrl;
  const prevThumb = assets.thumbUrl;
  const prevMedia = assets.mediaUrl;
  const deps: ColorBakeDeps = {
    load: async (asset) => {
      const r = await fetch(prevMedia.call(assets, asset));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.blob();
    },
    bake: (blob, ops, mime, opts) =>
      hasArtistic(ops) ? bakeInWorker(blob, ops, mime, opts) : bakeColorOpsBlob(blob, ops, mime),
    createUrl: (b) => URL.createObjectURL(b),
    revokeUrl: (u) => URL.revokeObjectURL(u),
    root: () => (typeof document === 'undefined' ? null : document),
    storage: defaultStorage(),
    ...over,
  };

  const storeKey = `${COLOR_BAKE.storageKey}:${source.key}`;
  const remembered = new Set<string>(readList(deps.storage, storeKey));
  const remember = (key: string): void => {
    if (remembered.has(key)) return;
    remembered.add(key);
    for (const old of remembered) {
      if (remembered.size <= COLOR_BAKE.storedKeys) break;
      remembered.delete(old);
    }
    try {
      deps.storage?.setItem(storeKey, JSON.stringify([...remembered]));
    } catch {
      // armazenamento cheio/bloqueado: vale só nesta página
    }
  };

  /** chave → URL assada (ordem = uso: a primeira é a usada há mais tempo). */
  const baked = new Map<string, string>();
  /** asset → chave assada mais recente (URL provisória enquanto a nova assa). */
  const latest = new Map<AssetId, string>();
  /** chave → URL da fonte (volta para ela se a assadura falhar). */
  const plain = new Map<string, string>();
  const failed = new Set<string>();
  const running = new Set<string>();
  const queued = new Map<AssetId, { key: string; ref: ImageRef; preview: boolean }>();
  let waiters: (() => void)[] = [];
  let disposed = false;

  const settle = (): void => {
    if (running.size || queued.size) return;
    const w = waiters;
    waiters = [];
    for (const f of w) f();
  };

  const hit = (key: string): string | undefined => {
    const u = baked.get(key);
    if (u !== undefined) {
      baked.delete(key);
      baked.set(key, u);
    }
    return u;
  };

  const put = (key: string, asset: AssetId, url: string): void => {
    baked.set(key, url);
    latest.set(asset, key);
    for (const [k, u] of baked) {
      if (baked.size <= COLOR_BAKE.cacheEntries) break;
      baked.delete(k);
      deps.revokeUrl(u);
      for (const [a, lk] of latest) if (lk === k) latest.delete(a);
    }
  };

  /** Troca a URL nos elementos marcados com a chave (palco, miniaturas, camadas). */
  const swap = (key: string, url: string): void => {
    const root = deps.root();
    if (!root) return;
    const tail = `#${COLOR_BAKE.marker}${key}`;
    const q = JSON.stringify(tail);
    for (const el of root.querySelectorAll(`img[src$=${q}]`)) el.setAttribute('src', url);
    for (const el of root.querySelectorAll(`image[href$=${q}]`)) el.setAttribute('href', url);
    const re = new RegExp(`url\\(\\s*(["']?)[^"')]*${escapeRe(tail)}\\1\\s*\\)`, 'g');
    for (const el of root.querySelectorAll<HTMLElement>(`[style*=${q}]`)) {
      if (el.style?.backgroundImage) el.style.backgroundImage = el.style.backgroundImage.replace(re, `url("${url}")`);
    }
  };

  const run = async (asset: AssetId, key: string, ref: ImageRef, preview: boolean): Promise<void> => {
    running.add(key);
    try {
      const mime = env.store.getState().doc?.project.assets[asset]?.mime;
      const blob = await deps.load(asset);
      const out = preview
        ? await deps.bake(blob, ref.colorOps ?? [], mime, { maxPixels: COLOR_BAKE.previewPixels })
        : await deps.bake(blob, ref.colorOps ?? [], mime);
      if (disposed) return;
      const url = deps.createUrl(out);
      put(key, asset, url);
      swap(key, url);
    } catch {
      if (disposed) return;
      failed.add(key);
      const back = plain.get(key);
      if (back) swap(key, back);
    } finally {
      running.delete(key);
      pump();
    }
  };

  const pump = (): void => {
    while (!disposed && running.size < COLOR_BAKE.concurrency && queued.size) {
      const [asset, job] = queued.entries().next().value as [AssetId, { key: string; ref: ImageRef; preview: boolean }];
      queued.delete(asset);
      void run(asset, job.key, job.ref, job.preview);
    }
    settle();
  };

  const request = (ref: ImageRef, key: string, preview = false): void => {
    if (running.has(key) || baked.has(key) || failed.has(key)) return;
    queued.set(ref.asset, { key, ref, preview }); // a mais nova do asset substitui a que esperava
    pump();
  };

  const mark = (url: string, key: string): string => (url.includes('#') ? url : `${url}#${COLOR_BAKE.marker}${key}`);

  const wrap = (ref: ImageRef, url: string): string => {
    if (disposed || !ref.colorOps?.length) return url;
    const full = bakeKeyOf(ref);
    // prévia (aba Efeitos Artísticos): a reduzida, com chave própria; a cheia já assada serve também
    const preview = artisticBakePreview() && hasArtistic(ref.colorOps) && !baked.has(full);
    const key = preview ? `${full}~prev` : full;
    const done = hit(key);
    if (done !== undefined) return done;
    if (failed.has(key)) return url;
    if (!preview && !remembered.has(key)) {
      const saved = env.store.getState().savedDoc;
      if (saved && diskKeysOf(saved).has(imageVariantKey(ref))) return url; // veio do disco: a fonte assa
      remember(key);
    }
    if (!plain.has(key)) plain.set(key, url);
    request(ref, key, preview);
    const lk = latest.get(ref.asset);
    const interim = lk !== undefined ? baked.get(lk) : undefined;
    return mark(interim ?? url, key);
  };

  const imageUrl: Resolver['imageUrl'] = (ref, displayPt) => wrap(ref, prevImage.call(assets, ref, displayPt));
  const thumbUrl = prevThumb
    ? (ref: ImageRef, maxWidthPx: number): string => wrap(ref, prevThumb.call(assets, ref, maxWidthPx))
    : undefined;
  assets.imageUrl = imageUrl;
  if (thumbUrl) assets.thumbUrl = thumbUrl;

  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      if (assets.imageUrl === imageUrl) assets.imageUrl = prevImage;
      if (thumbUrl && assets.thumbUrl === thumbUrl && prevThumb) assets.thumbUrl = prevThumb;
      for (const u of baked.values()) deps.revokeUrl(u);
      baked.clear();
      latest.clear();
      queued.clear();
      plain.clear();
      const w = waiters;
      waiters = [];
      for (const f of w) f();
    },
    idle() {
      if (disposed || (!running.size && !queued.size)) return Promise.resolve();
      return new Promise<void>((done) => waiters.push(done));
    },
    stats: () => ({
      baked: baked.size,
      failed: failed.size,
      remembered: remembered.size,
      pending: running.size + queued.size,
    }),
  };
}
