// @vitest-environment happy-dom
/**
 * Depois da F8 (PE43) — o leitor dos PACOTES DE MÍDIA no player (`src/media-packs.ts`, `version/assets.ts`,
 * `offline.ts`): o pacote do itch.io guarda as imagens dos slides concatenadas em `game/media/packs/<n>.<hash8>.bin`
 * (`BuiltFile.pack`). Aqui: `prepare` baixa o pacote inteiro uma vez (pedidos iguais juntos) e dá URLs `blob:` ESTÁVEIS
 * com os bytes exatos de cada arquivo; pedido sem `prepare` = PNG 1×1 + contador; LRU por bytes com os 2 últimos
 * `prepare` fixos e revogação; troca de versão revoga; sem pacotes = o resolvedor de sempre (nem `prepare`); "Baixar
 * capítulo" baixa os PACOTES; o jogo de verdade (happy-dom) monta a imagem do slide por `blob:` com 0 misses. Tudo
 * sintético (a fixture `minimal` e bytes gerados).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BuildManifest, BuiltFile } from '@vnbobo/format';
import { createBuildAssetResolver } from '../src/assets.ts';
import { MEDIA_PACK_READER, MISS_IMAGE_URL, MediaPackStore, type ObjectUrlApi } from '../src/media-packs.ts';
import { PACK_READER_MARKER } from '../../deploy/src/config.ts';
import { versionedAssetResolver } from '../src/version/assets.ts';
import { MEDIA_CACHE, downloadChapter, planChapter, type OfflineContext } from '../src/offline.ts';
import {
  MemoryCaches,
  boot,
  click,
  defaultFiles,
  destroyApps,
  fixtureManifest,
  fixtureProject,
  fixtureSection,
  until,
  type FakeFiles,
} from './support/boot.ts';

afterEach(() => {
  destroyApps();
  vi.unstubAllGlobals();
});

const BASE = 'https://jogo.test/game/';

/** Asset i (16 hex). */
const A = (i: number): string => `cccccccccccc${i.toString(16).padStart(4, '0')}`;

/** Bytes do arquivo i (conteúdo distinto e conferível). */
const bytesOf = (i: number, n: number): Uint8Array => Uint8Array.from({ length: n }, (_, k) => (i * 31 + k) & 0xff);

interface PackedSite {
  manifest: BuildManifest;
  /** Caminho relativo a `game/` → bytes. */
  files: Map<string, Uint8Array>;
}

/**
 * Manifesto com `packs` grupos de `perPack` imagens de `size` bytes (asset i no pacote ⌊i/perPack⌋+1) e uma variante de
 * cor do asset 0 no mesmo pacote dele.
 */
function packedSite(packs: number, perPack: number, size: number): PackedSite {
  const images: Record<string, BuiltFile> = {};
  const files = new Map<string, Uint8Array>();
  const packInfo: NonNullable<BuildManifest['packs']> = {};
  let i = 0;
  for (let p = 1; p <= packs; p++) {
    const path = `media/packs/${p}.0000000${p}.bin`;
    const parts: Uint8Array[] = [];
    let offset = 0;
    const put = (key: string, file: string, data: Uint8Array): void => {
      images[key] = { file, mime: 'image/webp', bytes: data.length, w: 4, h: 4, pack: { file: path, offset } };
      parts.push(data);
      offset += data.length;
    };
    for (let k = 0; k < perPack; k++, i++) {
      put(A(i), `media/${A(i)}.webp`, bytesOf(i, size));
      if (i === 0) put(`${A(0)}-0123456789abcdef`, 'media/variante.webp', bytesOf(999, 7));
    }
    const all = new Uint8Array(offset);
    let o = 0;
    for (const part of parts) {
      all.set(part, o);
      o += part.length;
    }
    files.set(path, all);
    packInfo[path] = { bytes: offset, sha256: '0'.repeat(64) };
  }
  // uma imagem SOLTA (fora dos pacotes) e um áudio
  images[A(0xfff)] = { file: `media/${A(0xfff)}.webp`, mime: 'image/webp', bytes: 5 };
  files.set(`media/${A(0xfff)}.webp`, bytesOf(0xfff, 5));
  const manifest = {
    ...JSON.parse(JSON.stringify(fixtureManifest)),
    images,
    media: { [A(0xffe)]: { file: 'media/som.mp3', mime: 'audio/mpeg', bytes: 3 } },
    packs: packInfo,
  } as BuildManifest;
  return { manifest, files };
}

/** `fetch` que serve os bytes de `files` (relativo a `game/`) e conta os pedidos. */
function binFetch(files: Map<string, Uint8Array>) {
  const calls: string[] = [];
  const f = async (url: string): Promise<Response> => {
    const rel = url.replace(/^.*\/game\//, '');
    calls.push(rel);
    await new Promise((r) => setTimeout(r, 1));
    const body = files.get(rel);
    return body ? new Response(body.slice(), { status: 200 }) : new Response('não achou', { status: 404 });
  };
  return Object.assign(f, { calls });
}

/** URLs de objeto falsas (contáveis) com o Blob guardado para conferir os bytes. */
function fakeUrls(): ObjectUrlApi & { live: Map<string, Blob>; revoked: string[] } {
  let n = 0;
  const live = new Map<string, Blob>();
  const revoked: string[] = [];
  return {
    live,
    revoked,
    createObjectURL(b) {
      const u = `blob:teste/${++n}`;
      live.set(u, b);
      return u;
    },
    revokeObjectURL(u) {
      live.delete(u);
      revoked.push(u);
    },
  };
}

const blobBytes = async (b: Blob | undefined): Promise<number[]> => [
  ...new Uint8Array(await (b as Blob).arrayBuffer()),
];

describe('MediaPackStore', () => {
  it('a marca do leitor no bundle = a que o pacote do itch.io confere (contrato entre player e deploy)', () => {
    expect(MEDIA_PACK_READER).toBe(PACK_READER_MARKER);
    expect(new MediaPackStore(fixtureManifest, BASE).reader).toBe(PACK_READER_MARKER);
  });

  it('prepare: o pacote inteiro UMA vez (pedidos juntos), URLs estáveis com os bytes exatos de cada arquivo', async () => {
    const site = packedSite(2, 3, 40);
    const fetch = binFetch(site.files);
    const urls = fakeUrls();
    const store = new MediaPackStore(site.manifest, BASE, { fetch, urls });
    await Promise.all([store.prepare(new Set([A(0)])), store.prepare(new Set([A(1), A(2)]))]);
    expect(fetch.calls).toEqual(['media/packs/1.00000001.bin']);
    const u0 = store.urlFor(site.manifest.images[A(0)] as BuiltFile);
    expect(u0).toMatch(/^blob:/);
    expect(await blobBytes(urls.live.get(u0 as string))).toEqual([...bytesOf(0, 40)]);
    expect((urls.live.get(u0 as string) as Blob).type).toBe('image/webp');
    // a variante de cor do asset 0 veio junto (mesmo pacote)
    const uv = store.urlFor(site.manifest.images[`${A(0)}-0123456789abcdef`] as BuiltFile);
    expect(await blobBytes(urls.live.get(uv as string))).toEqual([...bytesOf(999, 7)]);
    expect(await blobBytes(urls.live.get(store.urlFor(site.manifest.images[A(2)] as BuiltFile) as string))).toEqual([
      ...bytesOf(2, 40),
    ]);
    // estável: o mesmo arquivo, a mesma URL; um prepare de novo não baixa nada
    await store.prepare(new Set([A(0)]));
    expect(store.urlFor(site.manifest.images[A(0)] as BuiltFile)).toBe(u0);
    expect(fetch.calls.length).toBe(1);
    // asset sem pacote (solto) ou desconhecido: nada a fazer
    await store.prepare(new Set([A(0xfff), 'ffffffffffffffff']));
    expect(fetch.calls.length).toBe(1);
    expect(store.urlFor(site.manifest.images[A(0xfff)] as BuiltFile)).toBeNull();
    expect(store.stats.misses).toBe(0);
  });

  it('pedido SEM prepare: PNG 1×1 em data:, conta, avisa uma vez e começa a baixar', async () => {
    const site = packedSite(1, 2, 10);
    const fetch = binFetch(site.files);
    const log: string[] = [];
    const store = new MediaPackStore(site.manifest, BASE, {
      fetch,
      urls: fakeUrls(),
      log: (l, m) => log.push(`${l}:${m}`),
    });
    const b = site.manifest.images[A(1)] as BuiltFile;
    expect(store.urlFor(b)).toBeNull();
    expect(store.miss(b)).toBe(MISS_IMAGE_URL);
    expect(store.miss(b)).toBe(MISS_IMAGE_URL);
    expect(store.stats.misses).toBe(2);
    expect(log).toHaveLength(1);
    await until(() => store.urlFor(b) !== null);
    expect(fetch.calls).toEqual(['media/packs/1.00000001.bin']);
  });

  it('pacote que não veio (rede): prepare rejeita com o erro do fetch; HTTP 404 também; tamanho errado também', async () => {
    const site = packedSite(1, 1, 10);
    const offline = new MediaPackStore(site.manifest, BASE, {
      fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      urls: fakeUrls(),
    });
    await expect(offline.prepare(new Set([A(0)]))).rejects.toThrow(/Failed to fetch/);
    const missing = new MediaPackStore(site.manifest, BASE, { fetch: binFetch(new Map()), urls: fakeUrls() });
    await expect(missing.prepare(new Set([A(0)]))).rejects.toThrow(/HTTP 404/);
    const short = new Map(site.files);
    short.set('media/packs/1.00000001.bin', new Uint8Array(3));
    const wrong = new MediaPackStore(site.manifest, BASE, { fetch: binFetch(short), urls: fakeUrls() });
    await expect(wrong.prepare(new Set([A(0)]))).rejects.toThrow(/3 bytes/);
    // depois da falha, uma nova tentativa busca de novo (nada fica preso)
    await expect(missing.prepare(new Set([A(0)]))).rejects.toThrow(/HTTP 404/);
  });

  it('LRU por bytes: os pacotes dos 2 últimos prepare ficam; os que saem têm TODAS as URLs revogadas; dispose revoga tudo', async () => {
    const site = packedSite(6, 2, 100); // 6 pacotes de 200 B (o 1º com a variante: 207 B)
    const fetch = binFetch(site.files);
    const urls = fakeUrls();
    const store = new MediaPackStore(site.manifest, BASE, { fetch, urls, memoryBytes: 450 });
    const urlsOfPack = (p: number): string[] =>
      [A((p - 1) * 2), A((p - 1) * 2 + 1)].map((a) => store.urlFor(site.manifest.images[a] as BuiltFile) as string);
    await store.prepare(new Set([A(0)])); // pacote 1
    const p1 = [...urlsOfPack(1), store.urlFor(site.manifest.images[`${A(0)}-0123456789abcdef`] as BuiltFile)];
    await store.prepare(new Set([A(2)])); // pacote 2
    expect(store.stats.evicted).toEqual([]);
    await store.prepare(new Set([A(4)])); // pacote 3: 607 B > 450 → sai o 1 (o mais antigo fora dos 2 últimos)
    expect(store.stats.evicted).toEqual(['media/packs/1.00000001.bin']);
    expect(urls.revoked.sort()).toEqual([...p1].sort());
    expect(store.stats.liveBytes).toBe(400);
    // um prepare com DOIS pacotes (4 e 5) fixa os dois e o anterior (3); o 2 sai
    await store.prepare(new Set([A(6), A(8)]));
    expect(store.stats.evicted).toEqual(['media/packs/1.00000001.bin', 'media/packs/2.00000002.bin']);
    // fixos passam do limite (3 pacotes = 600 B > 450): os dos 2 últimos prepare nunca saem
    expect(store.stats.livePacks).toBe(3);
    expect(store.stats.revoked).toBe(store.stats.revokedByEviction);
    expect(store.stats.revokedByEviction).toBe(5);
    // o pacote que saiu volta num prepare novo, com URLs NOVAS (e o fetch de novo)
    await store.prepare(new Set([A(0)]));
    expect(fetch.calls.filter((c) => c === 'media/packs/1.00000001.bin')).toHaveLength(2);
    expect(store.urlFor(site.manifest.images[A(0)] as BuiltFile)).not.toBe(p1[0]);
    const before = urls.live.size;
    expect(before).toBeGreaterThan(0);
    store.dispose();
    expect(urls.live.size).toBe(0);
    expect(store.stats.liveBytes).toBe(0);
  });
});

describe('versionedAssetResolver com pacotes', () => {
  it('sem pacotes: o resolvedor de sempre — nem `prepare` (o runtime não monta o conjunto), as mesmas URLs', () => {
    const r = versionedAssetResolver(fixtureManifest, BASE);
    const plain = createBuildAssetResolver(fixtureManifest, BASE);
    expect(r.prepare).toBeUndefined();
    expect('prepare' in r && typeof r.prepare === 'function').toBe(false);
    expect(r.imageUrl({ asset: 'b0bddbff73a4d537' })).toBe(plain.imageUrl({ asset: 'b0bddbff73a4d537' }));
    expect(r.packStats()).toBeNull();
  });

  it('com pacotes: prepare → blob:; imagem solta e mídia = a URL de sempre; swap revoga e troca a loja', async () => {
    const site = packedSite(2, 2, 20);
    const urls = fakeUrls();
    const fetch = binFetch(site.files);
    const r = versionedAssetResolver(site.manifest, BASE, { fetch, urls });
    expect(typeof r.prepare).toBe('function');
    await r.prepare?.(new Set([A(0), A(2)]));
    expect(r.imageUrl({ asset: A(0) })).toMatch(/^blob:teste\//);
    expect(r.imageUrl({ asset: A(0), colorOps: [{ op: 'grayscale' }] } as never)).toMatch(/^blob:/);
    expect(r.imageUrl({ asset: A(0xfff) })).toBe(`${BASE}media/${A(0xfff)}.webp`);
    expect(r.mediaUrl(A(0xffe))).toBe(`${BASE}media/som.mp3`);
    expect(r.packStats()?.misses).toBe(0);
    // sem prepare: o PNG 1×1 e o contador
    expect(r.imageUrl({ asset: A(1) })).toMatch(/^blob:/); // mesmo pacote do A(0): já pronto
    expect(r.imageUrl({ asset: A(3) })).toMatch(/^blob:/);
    const s2 = packedSite(3, 1, 20);
    // asset A(1) passa a morar no pacote 2 da versão nova: a velha revoga tudo
    r.swap(s2.manifest);
    expect(urls.live.size).toBe(0);
    expect(r.packStats()?.livePacks).toBe(0);
    expect(r.imageUrl({ asset: A(1) })).toBe(MISS_IMAGE_URL);
    expect(r.packStats()?.misses).toBe(1);
    // versão nova SEM pacotes: o prepare some
    r.swap(fixtureManifest);
    expect(r.prepare).toBeUndefined();
    expect(r.imageUrl({ asset: 'b0bddbff73a4d537' })).toBe(`${BASE}media/b0bddbff73a4d537.webp`);
  });
});

/** O site da fixture `minimal` com a imagem do slide num pacote. */
function minimalPacked(): { files: FakeFiles; pack: string; manifest: BuildManifest } {
  const files = defaultFiles();
  const manifest = files['build.json'] as BuildManifest;
  const pack = 'media/packs/1.abcdef01.bin';
  const img = manifest.images['b0bddbff73a4d537'] as BuiltFile;
  const content = 'RIFFWEBP';
  img.bytes = content.length;
  img.pack = { file: pack, offset: 0 };
  manifest.packs = { [pack]: { bytes: content.length, sha256: 'a'.repeat(64) } };
  delete files['media/b0bddbff73a4d537.webp'];
  files[pack] = content;
  return { files, pack, manifest };
}

describe('Baixar capítulo com pacotes', () => {
  it('o plano baixa o PACOTE (uma vez, com o tamanho dele), nunca blob: nem o arquivo lógico; vai para o cache de mídia', async () => {
    const { files, pack, manifest } = minimalPacked();
    const project = fixtureProject();
    const caches = new MemoryCaches();
    const fetch = (url: string): Promise<Response> => {
      const rel = url.replace(/^.*\/game\//, '');
      const body = files[rel];
      if (body === undefined) return Promise.resolve(new Response('', { status: 404 }));
      return Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body)));
    };
    const resolver = versionedAssetResolver(manifest, BASE, { urls: fakeUrls(), fetch });
    await resolver.prepare?.(new Set(['b0bddbff73a4d537']));
    const ctx: OfflineContext = {
      project,
      manifest,
      gameBase: BASE,
      resolver,
      env: { caches: caches as never, fetch },
    };
    const getJson = async (file: string): Promise<unknown> =>
      file.includes('chapters/') ? fixtureSection() : files[file];
    const plan = await planChapter(ctx, 'demo', getJson);
    const urls = plan.files.map((f) => f.url);
    expect(urls.filter((u) => u === `${BASE}${pack}`)).toHaveLength(1);
    expect(urls.some((u) => u.startsWith('blob:') || u.startsWith('data:'))).toBe(false);
    expect(urls).not.toContain(`${BASE}media/b0bddbff73a4d537.webp`);
    expect(plan.files.find((f) => f.url === `${BASE}${pack}`)).toMatchObject({ cache: MEDIA_CACHE, bytes: 8 });
    await downloadChapter(ctx, plan);
    const media = caches.stores.get(MEDIA_CACHE);
    expect(media?.has(`${BASE}${pack}`)).toBe(true);
  });

  it('sem pacotes: o plano de sempre (a URL do resolvedor)', async () => {
    const files = defaultFiles();
    const manifest = files['build.json'] as BuildManifest;
    const ctx: OfflineContext = {
      project: fixtureProject(),
      manifest,
      gameBase: BASE,
      resolver: createBuildAssetResolver(manifest, BASE),
      env: { caches: new MemoryCaches() as never, fetch: () => Promise.resolve(new Response('')) },
    };
    const plan = await planChapter(ctx, 'demo', async (f) => (f.includes('chapters/') ? fixtureSection() : files[f]));
    expect(plan.files.map((f) => f.url)).toContain(`${BASE}media/b0bddbff73a4d537.webp`);
  });
});

describe('o jogo (happy-dom) com pacotes', () => {
  it('o slide com imagem monta por blob: depois do prepare do runtime — 0 misses, 0 erros', async () => {
    const { files, pack } = minimalPacked();
    const calls: string[] = [];
    // o resolvedor do app usa o `fetch` global (o `app.ts` não passa o dele — pedido no relatório)
    vi.stubGlobal('fetch', async (url: string) => {
      const rel = String(url).replace(/^.*\/game\//, '');
      calls.push(rel);
      const body = files[rel];
      return body === undefined ? new Response('', { status: 404 }) : new Response(String(body));
    });
    const { app, root } = await boot('', { files });
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    await until(() => [...root.querySelectorAll('img, image')].length > 0);
    const srcs = [...root.querySelectorAll('img, image')]
      .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '')
      .filter((s) => s.length > 0 && !s.startsWith('data:image/svg'));
    expect(srcs.length).toBeGreaterThan(0);
    expect(srcs.every((s) => s.startsWith('blob:'))).toBe(true);
    expect(calls.filter((c) => c === pack)).toHaveLength(1);
    const stats = (app as unknown as { resolver: ReturnType<typeof versionedAssetResolver> }).resolver.packStats();
    expect(stats?.misses).toBe(0);
    expect(app.hooks.errors()).toEqual([]);
  });
});
