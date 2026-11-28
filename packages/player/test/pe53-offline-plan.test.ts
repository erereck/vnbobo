// @vitest-environment node
/**
 * Depois da F8 (PE53, trilha OFFLINE) — o "Baixar capítulo" sem os lançadores inteiros: do launcher entra só o RETORNO
 * MÍNIMO (as seções do `project.start`/título e as com slide cuja ação leva ao capítulo), a pergunta diz as duas partes,
 * a conta de imagens é a ÚNICA do formato (`playAssetIds`, com a pose citada só pela fala) e o plano concorda com o
 * índice `sections` dos pacotes. Registros de download de antes (com os lançadores inteiros) continuam "baixado" e a
 * adoção de um build sem mudança continua sem rede para a mídia. Repro SINTÉTICO do S0 (`deploy/test/pe53-site.ts`).
 */
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { playAssetIds, createSlideResolver, type BuildManifest, type Project, type Slide } from '@vnbobo/format';
import { createBuildAssetResolver } from '../src/assets.ts';
import {
  DATA_CACHE,
  MEDIA_CACHE,
  OFFLINE_CACHE,
  adoptUnchangedDownloads,
  chapterOfflineState,
  downloadChapter,
  downloadQuestion,
  missingFromCache,
  planChapter,
  recordKey,
  type CacheLike,
  type ChapterPlan,
  type FetchLike,
  type OfflineContext,
  type OfflineRecord,
} from '../src/offline.ts';

const GAME = 'http://127.0.0.1:1/game/';

afterAll(async () => (await import('../../deploy/test/helpers.ts')).cleanTemps());

class Caches {
  readonly stores = new Map<string, Map<string, Response>>();
  open(name: string): Promise<CacheLike> {
    let m = this.stores.get(name);
    if (!m) this.stores.set(name, (m = new Map()));
    const store = m;
    return Promise.resolve({
      match: (url: string) => Promise.resolve(store.get(url)?.clone()),
      put: async (url: string, res: Response) => {
        const buf = await res.arrayBuffer();
        store.set(url, new Response(buf, { status: res.status, headers: res.headers }));
      },
      delete: (url: string) => Promise.resolve(store.delete(url)),
    });
  }
}

async function packed() {
  const { makePe53Site } = await import('../../deploy/test/pe53-site.ts');
  const h = await import('../../deploy/test/pe49-site.ts');
  const { tempDir } = await import('../../deploy/test/helpers.ts');
  const site = makePe53Site();
  const r = await h.packSite('itch-zip', site.dir, join(tempDir(), 'itch.zip'), 'always');
  return { site, manifest: r.packed, zip: r.zip as Record<string, Uint8Array> };
}

type Packed = Awaited<ReturnType<typeof packed>>;

/** A rede do pacote (as entradas do zip), contando os pedidos. */
function net(p: Packed, manifest: BuildManifest = p.manifest): { fetch: FetchLike; log: string[] } {
  const log: string[] = [];
  const fetch: FetchLike = async (url) => {
    const path = url.slice(GAME.length);
    log.push(path);
    if (path === 'build.json') return new Response(JSON.stringify(manifest), { status: 200 });
    const b = p.zip[`game/${path}`];
    return b ? new Response(b as unknown as BodyInit, { status: 200 }) : new Response('', { status: 404 });
  };
  return { fetch, log };
}

function ctxOf(p: Packed, caches: Caches, fetch: FetchLike, manifest: BuildManifest = p.manifest): OfflineContext {
  return {
    project: p.site.project,
    manifest,
    gameBase: GAME,
    resolver: createBuildAssetResolver(manifest, GAME),
    env: { caches: caches as never, fetch },
  };
}

const zipJson = (p: Packed) => async (file: string) =>
  JSON.parse(Buffer.from(p.zip[`game/${file}`] as Uint8Array).toString('utf8')) as unknown;

async function plan(p: Packed, chapter: string): Promise<ChapterPlan> {
  return planChapter(ctxOf(p, new Caches(), net(p).fetch), chapter, zipJson(p), undefined, { probeSizes: false });
}

/** Bytes das imagens SOLTAS que os slides das seções mostram (a conta única) — a "mídia do capítulo/menu". */
function looseBytes(p: Packed, sections: readonly string[]): number {
  const byId = new Map<string, Slide>();
  for (const files of Object.values(p.site.manifest.sections))
    for (const f of files) {
      const j = JSON.parse(Buffer.from(p.zip[`game/${f}`] as Uint8Array).toString('utf8')) as { slides: Slide[] };
      for (const s of j.slides) byId.set(s.id, s);
    }
  const resolver = createSlideResolver((id) => byId.get(id));
  const used = new Set<string>();
  for (const ch of p.site.project.chapters)
    for (const sec of ch.sections) {
      if (!sections.includes(`${ch.id}/${sec.id}`)) continue;
      for (const id of sec.slides)
        for (const a of playAssetIds(resolver.resolve(p.site.project, id), p.site.project).shown) used.add(a);
    }
  let n = 0;
  for (const [k, b] of Object.entries(p.site.manifest.images)) if (used.has(k.slice(0, 16))) n += b.bytes;
  return n;
}

const mediaOf = (pl: ChapterPlan) => pl.files.filter((f) => f.url.startsWith(`${GAME}media/`));
const packsOf = (pl: ChapterPlan) =>
  new Set(
    mediaOf(pl)
      .map((f) => f.url.slice(GAME.length))
      .filter((u) => u.startsWith('media/packs/')),
  );

describe('PE53 — Baixar capítulo: retorno mínimo dos lançadores', () => {
  it('cap1: ≤ mídia do cap1 + menu + 5 %; 0 pacote só do bonus; partes; o plano concorda com o índice', async () => {
    const p = await packed();
    const out: Record<string, unknown> = {};
    for (const cap of ['cap1', 'cap2']) {
      const pl = await plan(p, cap);
      const media = mediaOf(pl).reduce((s, f) => s + f.bytes, 0);
      const want = pl.returnSections ?? [];
      // o critério do S0: a mídia do capítulo + a do `menu` (inteiro: o pacote do `menu` é por capítulo, não por seção)
      const budget = looseBytes(p, [`${cap}/a`, 'menu/m', 'menu/ep', 'menu/sobre']) * 1.05;
      const bonusOnly = [...packsOf(pl)].filter((u) =>
        (p.manifest.packs?.[u]?.sections ?? []).every((s) => s.startsWith('bonus/')),
      );
      // o índice: os pacotes cujo `sections` cita o capítulo ou o retorno = os do plano
      const scope = new Set([`${cap}/a`, ...want]);
      const indexed = new Set(
        Object.entries(p.manifest.packs ?? {})
          .filter(([, info]) => (info.sections ?? []).some((s) => scope.has(s)))
          .map(([file]) => file),
      );
      out[cap] = {
        mediaBytes: media,
        budget: Math.round(budget),
        bytes: pl.bytes,
        chapterBytes: pl.chapterBytes,
        returnBytes: pl.returnBytes,
        returnSections: want,
        packs: packsOf(pl).size,
        bonusOnly: bonusOnly.length,
      };
      expect(media, cap).toBeLessThanOrEqual(budget);
      expect(bonusOnly, cap).toEqual([]);
      expect([...packsOf(pl)].sort(), cap).toEqual([...indexed].sort());
      expect((pl.chapterBytes ?? 0) + (pl.returnBytes ?? 0)).toBe(pl.bytes);
      expect(pl.returnBytes, cap).toBeGreaterThan(0);
      // nada do bonus (pedaço ou pacote) no plano
      expect(pl.files.filter((f) => f.url.includes('/chapters/bonus/'))).toEqual([]);
    }
    expect((out['cap1'] as { returnSections: string[] }).returnSections).toEqual(['menu/m', 'menu/ep']);
    expect((out['cap2'] as { returnSections: string[] }).returnSections).toEqual(['menu/m']);
    // a pose citada só pela fala do cap2 entra no plano do cap2 (pelo pacote compartilhado com o cap1)
    const posePack = p.manifest.images[(await import('../../deploy/test/pe53-site.ts')).POSE]?.pack?.file as string;
    expect(packsOf(await plan(p, 'cap2')).has(posePack)).toBe(true);
    console.log(`[pe53-offline-plan] ${JSON.stringify(out)}`);
  }, 120_000);

  it('a pergunta diz as duas partes (uma só quando a outra é 0)', () => {
    const MB = 1024 * 1024;
    const files = [
      { bytes: 3 * MB, part: 'chapter' as const },
      { bytes: MB / 2, part: 'return' as const },
      { bytes: MB / 2 },
    ];
    const q = downloadQuestion({ bytes: 4 * MB }, { bytes: 4 * MB, files });
    expect(q.text).toBe(
      'Baixar 4,0 MB para jogar sem internet? (capítulo 3,5 MB + volta ao menu 512 KB; use o Wi-Fi se puder)',
    );
    expect(q.confirm).toBe('Baixar (4,0 MB)');
    // só o capítulo falta (o menu já está no cache): o texto de sempre
    const only = downloadQuestion({ bytes: 4 * MB }, { bytes: 3 * MB, files: [{ bytes: 3 * MB, part: 'chapter' }] });
    expect(only.text).toBe('Baixar 3,0 MB para jogar sem internet? (use o Wi-Fi se puder)');
    // sem a lista (o `missingFromCache` falhou): a proporção do plano
    const ratio = downloadQuestion({ bytes: 4 * MB, chapterBytes: 3 * MB, returnBytes: MB }, { bytes: 4 * MB });
    expect(ratio.text).toContain('capítulo 3,0 MB + volta ao menu 1,0 MB');
  });

  it('download pelo plano novo: a pergunta real tem as duas partes; registro antigo (launchers inteiros) = done; adoção sem mídia', async () => {
    const p = await packed();
    const caches = new Caches();
    const n1 = net(p);
    const ctx = ctxOf(p, caches, n1.fetch);
    const pl = await planChapter(ctx, 'cap1', zipJson(p), undefined, { probeSizes: false });
    const missing = await missingFromCache(ctx, pl);
    const q = downloadQuestion(pl, missing);
    expect(q.text).toMatch(
      /^Baixar .+ para jogar sem internet\? \(capítulo .+ \+ volta ao menu .+; use o Wi-Fi se puder\)$/,
    );
    await downloadChapter(ctx, pl);
    expect(await chapterOfflineState(ctx, 'cap1')).toMatchObject({ state: 'done' });

    // registro de ANTES do PE53: os mesmos arquivos + o lançador `bonus` inteiro (pedaços e pacotes) — continua "baixado"
    const bonusFiles = Object.keys(p.zip)
      .filter((k) => k.startsWith('game/chapters/bonus/'))
      .map((k) => `${GAME}${k.slice('game/'.length)}`);
    const bonusPacks = Object.entries(p.manifest.packs ?? {})
      .filter(([, i]) => (i.sections ?? []).every((s) => s.startsWith('bonus/')))
      .map(([f]) => `${GAME}${f}`);
    const oldUrls = [...pl.files.map((f) => f.url), ...bonusFiles, ...bonusPacks];
    const media = await caches.open(MEDIA_CACHE);
    const data = await caches.open(DATA_CACHE);
    for (const u of [...bonusFiles, ...bonusPacks]) {
      const r = await n1.fetch(u);
      await (u.endsWith('.json') ? data : media).put(u, r);
    }
    const offline = await caches.open(OFFLINE_CACHE);
    const oldRec: OfflineRecord = {
      format: 'novelo-offline/1',
      projectId: p.site.project.id,
      chapter: 'cap2',
      builtAt: p.manifest.builtAt,
      urls: oldUrls,
      bytes: 1,
      savedAt: '2026-10-30T00:00:00.000Z',
    };
    await offline.put(recordKey(ctx, 'cap2'), new Response(JSON.stringify(oldRec)));
    expect(await chapterOfflineState(ctx, 'cap2')).toMatchObject({ state: 'done' });

    // build NOVO sem mudança de conteúdo: o cap1 baixado pelo plano novo (sem o bonus no cache de antes) é ADOTADO sem
    // trazer mídia nem pedaços (o `chunksAllCached` não exige mais as seções do lançador fora do retorno)
    const fresh = new Caches();
    const n2 = net(p);
    const c2 = ctxOf(p, fresh, n2.fetch);
    await downloadChapter(c2, await planChapter(c2, 'cap1', zipJson(p), undefined, { probeSizes: false }));
    const v2: BuildManifest = { ...p.manifest, builtAt: '2026-11-01T00:00:00.000Z' };
    const n3 = net(p, v2);
    const c3 = ctxOf(p, fresh, n3.fetch, v2);
    expect(await adoptUnchangedDownloads(c3)).toEqual(['cap1']);
    expect(n3.log.filter((u) => u.startsWith('media/') || u.startsWith('chapters/'))).toEqual([]);
    expect(await chapterOfflineState(c3, 'cap1')).toMatchObject({ state: 'done' });
  }, 120_000);
});

/**
 * PE53 (correção final, achados do verificador): a adoção W18 depois do retorno mínimo e a falha de leitura na inspeção.
 * Repro SINTÉTICO: launcher `inicio` (titulo = project.start; escolha com startChapter c1), c1 e launcher `extras`.
 */
describe('PE53 — correção final: adoção e falha na inspeção do retorno', () => {
  async function site() {
    const h = await import('../../deploy/test/pe49-site.ts');
    const { tempDir } = await import('../../deploy/test/helpers.ts');
    const images: Record<string, number> = {};
    const img = (n: number, b: number): string => {
      const a = h.aid(n);
      images[a] = b;
      return a;
    };
    const tap = (actions: unknown[]) => ({ advance: { onClick: true, tapActions: actions } });
    const s = h.makeSynthSite({
      images,
      chapters: [
        {
          id: 'inicio',
          kind: 'launcher',
          sections: [
            { id: 'titulo', slides: [{ id: 'ini.t0', images: [img(0x50, 20_000)] }] },
            {
              id: 'escolha',
              slides: [
                {
                  id: 'ini.e0',
                  images: [img(0x51, 25_000)],
                  extra: tap([{ do: 'startChapter', chapter: 'c1', mode: 'start' }]),
                },
              ],
            },
          ],
        },
        { id: 'c1', sections: [{ id: 'a', slides: [{ id: 'c1.a0', images: [img(0x1000, 40_000)] }] }] },
        {
          id: 'extras',
          kind: 'launcher',
          sections: [{ id: 'galeria', slides: [{ id: 'ext.g0', images: [img(0x3000, 300_000)] }] }],
        },
      ],
    } as never);
    const r = await h.packSite('itch-zip', s.dir, join(tempDir(), 'adopt.zip'), 'always');
    return { site: s, manifest: r.packed as BuildManifest, zip: { ...(r.zip as Record<string, Uint8Array>) } };
  }

  /** Build v2 com SÓ a seção `key` trocada (pedaço com hash novo). */
  function bump(p: Packed, key: string): BuildManifest {
    const old = p.manifest.sections[key]?.[0] as string;
    const j = JSON.parse(Buffer.from(p.zip[`game/${old}`] as Uint8Array).toString('utf8')) as { slides: Slide[] };
    (j.slides[0] as unknown as { name?: string }).name = 'Editado';
    const neu = old.replace(/.[0-9a-f]{8}.json$/, '.abcd1234.json');
    p.zip[`game/${neu}`] = Buffer.from(JSON.stringify(j));
    return { ...p.manifest, builtAt: '2026-11-02T00:00:00.000Z', sections: { ...p.manifest.sections, [key]: [neu] } };
  }

  async function downloaded(p: Packed): Promise<{ caches: Caches; plan: ChapterPlan }> {
    const caches = new Caches();
    const ctx = ctxOf(p, caches, net(p).fetch);
    const pl = await planChapter(ctx, 'c1', zipJson(p), undefined, { probeSizes: false });
    await downloadChapter(ctx, pl);
    return { caches, plan: pl };
  }

  it('a seção do menu que abre o capítulo mudou: NÃO adota (fica o aviso)', async () => {
    const p = await site();
    const { caches, plan: pl } = await downloaded(p);
    expect(pl.returnSections).toEqual(['inicio/titulo', 'inicio/escolha']);
    expect(pl.skippedChunks).toEqual(p.manifest.sections['extras/galeria']);
    const v2 = bump(p, 'inicio/escolha');
    const c2 = ctxOf(p, caches, net(p, v2).fetch, v2);
    expect(await adoptUnchangedDownloads(c2)).toEqual([]);
    expect(await chapterOfflineState(c2, 'c1')).toMatchObject({ state: 'stale' });
  }, 120_000);

  it('registro sem returnSections (anterior à correção): a seção do menu que mudou é lida da rede e NÃO adota', async () => {
    const p = await site();
    const { caches } = await downloaded(p);
    const off = await caches.open(OFFLINE_CACHE);
    const ctx = ctxOf(p, caches, net(p).fetch);
    const rec = JSON.parse(await (await off.match(recordKey(ctx, 'c1')))!.text()) as OfflineRecord;
    delete rec.returnSections;
    delete rec.skippedChunks;
    await off.put(recordKey(ctx, 'c1'), new Response(JSON.stringify(rec)));
    const v2 = bump(p, 'inicio/escolha');
    const c2 = ctxOf(p, caches, net(p, v2).fetch, v2);
    expect(await adoptUnchangedDownloads(c2)).toEqual([]);
  }, 120_000);

  it('só a galeria (fora do retorno) mudou: adota, lendo só o pedaço novo da galeria (JSON), sem mídia', async () => {
    const p = await site();
    const { caches } = await downloaded(p);
    const v2 = bump(p, 'extras/galeria');
    const n = net(p, v2);
    const c2 = ctxOf(p, caches, n.fetch, v2);
    expect(await adoptUnchangedDownloads(c2)).toEqual(['c1']);
    expect(n.log.filter((u) => u.startsWith('media/'))).toEqual([]);
    expect(n.log.filter((u) => u.startsWith('chapters/'))).toEqual(v2.sections['extras/galeria']);
    expect(await chapterOfflineState(c2, 'c1')).toMatchObject({ state: 'done' });
  }, 120_000);

  it('plano online: a falha ao ler o pedaço de um launcher NÃO é engolida (o download acusa)', async () => {
    const p = await site();
    const bad = p.manifest.sections['inicio/escolha']?.[0];
    const flaky = async (f: string): Promise<unknown> => {
      if (f === bad) throw new Error('rede caiu');
      return zipJson(p)(f);
    };
    // `inicio/escolha` é fixa? (não: o start é o título) — então é inspecionada e a falha propaga
    await expect(
      planChapter(ctxOf(p, new Caches(), net(p).fetch), 'c1', flaky, undefined, { probeSizes: false }),
    ).rejects.toThrow('rede caiu');
  }, 120_000);
});

// o tipo do projeto do repro (para o compilador): sem uso em tempo de execução
export type { Project };
