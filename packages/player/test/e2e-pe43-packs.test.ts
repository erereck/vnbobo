// @vitest-environment node
/**
 * Depois da F8 (PE43) — o pacote do itch.io com as imagens AGRUPADAS, descompactado e servido, no Microsoft Edge
 * (Android emulado). Projeto SINTÉTICO: a fixture `minimal` + 2 capítulos com 1.100 imagens de ruído (geradas aqui) em
 * 110 slides; `vnbobo build` de verdade (o player montado deste código) e o `itchZipDriver` (auto: o site passa de 1.000
 * arquivos). Mede:
 * - o zip: arquivos, pacotes, maior pacote (≤ 1.000 arquivos);
 * - jogar TODOS os slides: toda imagem do palco carrega (`naturalWidth > 0`, a URL `blob:` decodifica), 0 misses (o
 *   PNG 1×1 nunca aparece, nenhum aviso de imagem pedida antes de pronta), 0 `pageerror`, Blobs vivos ≤ 48 MB depois
 *   de atravessar tudo e as URLs revogadas = as dos pacotes que saíram (grupos inteiros);
 * - entrada fria em Slow 4G (CDP: 562,5 ms, 180.000 B/s, sem cache) num slide do meio: tempo com pacote ≤ o do site
 *   solto + o tempo de UM pacote;
 * - "Baixar capítulo" com pacotes (service worker de verdade) → sem rede o capítulo joga com 0 requisição falha.
 * Portas 6720–6729. Pulado sem o Edge.
 */
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  cpSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { unzipSync } from 'fflate';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaPackIssues, type BuildManifest } from '@vnbobo/format';
import {
  ANDROID_UA,
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  currentSlide,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';

const PORT_ITCH = 6720;
const PORT_LOOSE = 6721;
const IMAGES = 1100;
const PER_SLIDE = 10;
const SIDE = 300; // px da imagem de ruído (~60 KB em WebP: as 1.100 passam de 48 MB)
const MEMORY = 48 * 1024 * 1024;
const MISS_PREFIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';

let browser: Browser | null = null;
let work = '';
let looseDir = '';
let itchDir = '';
let servers: Server[] = [];
let zipInfo: { files: number; packs: number; largest: number; packedFiles: number; zipBytes: number } | null = null;
let packed: BuildManifest | null = null;
const slides: string[] = [];

const assetId = (i: number): string => (0xc0de00000000 + i).toString(16).padStart(16, '0');

async function buildSynthetic(playerDist: string): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const paths = vnboboPaths(work);
  const id = 'pe43-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  p.id = id;
  // ruído de verdade (xorshift32, semente fixa): não comprime — cada imagem pesa perto do que um fundo pesa
  let seed = 0x2545f491;
  const raw = Buffer.alloc(SIDE * SIDE * 3);
  for (let i = 0; i < IMAGES; i++) {
    for (let k = 0; k < raw.length; k++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      raw[k] = seed & 0xff;
    }
    const png = await sharp(raw, { raw: { width: SIDE, height: SIDE, channels: 3 } })
      .png()
      .toBuffer();
    const a = assetId(i);
    writeFileSync(join(dir, 'assets', `${a}.png`), png);
    p.assets[a] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${a}.png`,
      bytes: png.length,
      w: SIDE,
      h: SIDE,
      hasAlpha: false,
      originalName: `ruido${i}.png`,
      origin: [],
    };
  }
  const nSlides = IMAGES / PER_SLIDE;
  for (const cap of ['cap1', 'cap2']) {
    const list: unknown[] = [];
    const ids: string[] = [];
    const half = nSlides / 2;
    for (let s = 0; s < half; s++) {
      const g = (cap === 'cap1' ? 0 : half) + s;
      const sid = `${cap}.s${s + 1}`;
      ids.push(sid);
      list.push({
        id: sid,
        hidden: false,
        background: { type: 'solid', color: '#202830' },
        objects: Array.from({ length: PER_SLIDE }, (_, k) => ({
          id: `${sid}/${k + 1}`,
          name: `Imagem ${k + 1}`,
          kind: 'image',
          x: (k % 5) * 140,
          y: Math.floor(k / 5) * 140,
          w: 400,
          h: 400,
          image: { asset: assetId(g * PER_SLIDE + k) },
        })),
        advance: { onClick: true, tapAnywhere: true },
      });
    }
    mkdirSync(join(dir, 'chapters', cap), { recursive: true });
    writeFileSync(
      join(dir, 'chapters', cap, 'main.json'),
      JSON.stringify({ format: 'novelo/1', chapter: cap, section: 'main', slides: list }),
    );
    p.chapters.push({
      id: cap,
      title: cap === 'cap1' ? 'Capítulo 1' : 'Capítulo 2',
      start: ids[0],
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Principal', file: `chapters/${cap}/main.json`, slides: ids }],
    });
    slides.push(...ids);
  }
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  const r = await buildSite(id, { paths, playerDist, engine: { version: '0.0.0' } });
  return r.outDir;
}

async function itchZip(siteDir: string, outDir: string): Promise<void> {
  const { driverFor, createRedactor, memoryStore } = await import('../../deploy/src/index.ts');
  const redactor = createRedactor();
  const ctx = {
    credentials: memoryStore(redactor),
    redactor,
    transport: () => {
      throw new Error('sem rede');
    },
  };
  const d = driverFor('itch-zip');
  const outFile = join(work, 'jogo-itch.zip');
  const input = {
    target: { id: 'itch', kind: 'itch-zip' as const },
    projectId: 'pe43',
    siteDir,
    hideFromSearch: true,
    outFile,
  };
  const plan = await d.plan(input, ctx as never);
  const res = await d.commit(plan, input, ctx as never, () => undefined);
  const z = unzipSync(readFileSync(outFile));
  for (const [name, bytes] of Object.entries(z)) {
    const abs = join(outDir, ...name.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
  packed = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
  const packs = Object.values(packed.packs ?? {});
  zipInfo = {
    files: Object.keys(z).length,
    packs: packs.length,
    largest: Math.max(0, ...packs.map((x) => x.bytes)),
    packedFiles: new Set(
      Object.values(packed.images)
        .filter((b) => b.pack)
        .map((b) => b.file),
    ).size,
    zipBytes: res.output?.bytes ?? 0,
  };
  rmSync(outFile, { force: true });
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
  '.txt': 'text/plain',
};

function serve(root: string, port: number): Promise<Server> {
  const srv = createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).slice(1);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const abs = normalize(join(root, rel));
    if (!abs.startsWith(root + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', MIME[extname(abs)] ?? 'application/octet-stream');
    res.setHeader('content-length', String(statSync(abs).size));
    res.setHeader('cache-control', 'no-cache');
    createReadStream(abs).pipe(res);
  });
  servers.push(srv);
  return new Promise((ok) => srv.listen(port, '127.0.0.1', () => ok(srv)));
}

/** Registro das URLs de objeto (antes de carregar): criadas (com tamanho e grupo síncrono) e revogadas. */
async function trackObjectUrls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as {
      __pe43: { created: Map<string, { size: number; batch: number }>; revoked: Set<string>; batch: number };
    };
    w.__pe43 = { created: new Map(), revoked: new Set(), batch: 0 };
    let open = false;
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => {
      const u = create(b);
      if (!open) {
        open = true;
        w.__pe43.batch++;
        queueMicrotask(() => (open = false));
      }
      w.__pe43.created.set(u, { size: (b as Blob).size ?? 0, batch: w.__pe43.batch });
      return u;
    };
    URL.revokeObjectURL = (u: string) => {
      w.__pe43.revoked.add(u);
      revoke(u);
    };
  });
}

/** As imagens do palco: cada `<image>`/`<img>` decodifica com tamanho > 0 (e nenhuma é o PNG 1×1 do miss). */
async function stageImages(page: Page): Promise<{ n: number; bad: string[]; blob: number; miss: number }> {
  return page.evaluate(async (missPrefix) => {
    const els = [...document.querySelectorAll('svg image, img')];
    const urls = els
      .map((e) => e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? e.getAttribute('src') ?? '')
      .filter((u) => u && !u.startsWith('data:image/svg'));
    const bad: string[] = [];
    for (const u of urls) {
      const im = new Image();
      im.src = u;
      try {
        await im.decode();
        if (!(im.naturalWidth > 1)) bad.push(u);
      } catch {
        bad.push(u);
      }
    }
    return {
      n: urls.length,
      bad,
      blob: urls.filter((u) => u.startsWith('blob:')).length,
      miss: urls.filter((u) => u.startsWith(missPrefix)).length,
    };
  }, MISS_PREFIX);
}

const ms = (t0: number): number => Math.round(performance.now() - t0);

/** Medidas (linha JSON) em `local/.cache/f8j/pe43-e2e.ndjson` — privado, fora do git; nada sem `local/`. */
function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[pe43] ${kind} ${JSON.stringify(data)}`);
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8j');
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'pe43-e2e.ndjson'),
    `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}
`,
    {
      flag: 'a',
    },
  );
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-pe43-e2e-'));
  const playerDir = await buildPlayerOnce();
  const t0 = performance.now();
  looseDir = await buildSynthetic(playerDir);
  const tBuild = ms(t0);
  itchDir = join(work, 'itch');
  await itchZip(looseDir, itchDir);
  record('zip', { buildMs: tBuild, ...zipInfo });
  await serve(itchDir, PORT_ITCH);
  await serve(looseDir, PORT_LOOSE);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  for (const s of servers) await new Promise((ok) => s.close(() => ok(undefined)));
  servers = [];
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

const itchBase = `http://127.0.0.1:${PORT_ITCH}/`;
const looseBase = `http://127.0.0.1:${PORT_LOOSE}/`;

describe('PE43 no Edge: o pacote do itch.io com imagens agrupadas', () => {
  it('o zip: ≤ 1.000 arquivos, pacotes sem problema', (t) => {
    if (!browser || !zipInfo || !packed) return t.skip();
    expect(zipInfo.files).toBeLessThanOrEqual(1000);
    expect(zipInfo.packedFiles).toBeGreaterThanOrEqual(IMAGES);
    expect(mediaPackIssues(packed)).toEqual([]);
  });

  it('todos os slides: toda imagem carrega por blob:, 0 misses, 0 pageerror, Blobs ≤ 48 MB, revogadas = pacotes que saíram', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await trackObjectUrls(page);
    await page.goto(`${itchBase}?seed=pk`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    let images = 0;
    let blobs = 0;
    const bad: string[] = [];
    let misses = 0;
    const t0 = performance.now();
    for (const id of slides) {
      await page.evaluate((sid) => window.__vnbobo?.goto(sid), id);
      await waitSlide(page, id, 30_000);
      const s = await stageImages(page);
      expect(s.n, id).toBeGreaterThanOrEqual(PER_SLIDE);
      images += s.n;
      blobs += s.blob;
      misses += s.miss;
      bad.push(...s.bad.map((u) => `${id} ${u}`));
    }
    const tPlay = ms(t0);
    const mem = await page.evaluate(() => {
      const w = window as unknown as {
        __pe43: { created: Map<string, { size: number; batch: number }>; revoked: Set<string> };
      };
      const created = [...w.__pe43.created.entries()];
      const live = created.filter(([u]) => !w.__pe43.revoked.has(u));
      const byBatch = new Map<number, { total: number; revoked: number }>();
      for (const [u, c] of created) {
        const b = byBatch.get(c.batch) ?? { total: 0, revoked: 0 };
        b.total++;
        if (w.__pe43.revoked.has(u)) b.revoked++;
        byBatch.set(c.batch, b);
      }
      const batches = [...byBatch.values()];
      return {
        created: created.length,
        revoked: w.__pe43.revoked.size,
        liveBytes: live.reduce((s, [, c]) => s + c.size, 0),
        batches: batches.length,
        fullyRevoked: batches.filter((b) => b.revoked === b.total).length,
        partiallyRevoked: batches.filter((b) => b.revoked > 0 && b.revoked < b.total).length,
      };
    });
    const missWarnings = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text));
    record('play', {
      slides: slides.length,
      ms: tPlay,
      images,
      blobs,
      misses,
      missWarnings: missWarnings.length,
      pageErrors: log.pageErrors.length,
      ...mem,
    });
    expect(bad).toEqual([]);
    expect(misses).toBe(0);
    expect(missWarnings).toEqual([]);
    expect(blobs).toBe(images);
    expect(log.pageErrors).toEqual([]);
    expect(mem.liveBytes).toBeLessThanOrEqual(MEMORY);
    // houve saída (o jogo passa de 48 MB) e cada pacote que saiu teve TODAS as URLs revogadas (nenhuma a mais)
    expect(mem.revoked).toBeGreaterThan(0);
    expect(mem.partiallyRevoked).toBe(0);
    expect(await page.evaluate(() => window.__vnbobo?.errors().filter((e) => e.startsWith('error')))).toEqual([]);
    await ctx.close();
  }, 600_000);

  it('entrada fria em Slow 4G (sem cache): com pacote ≤ solto + o tempo de UM pacote', async (t) => {
    if (!browser || !packed) return t.skip();
    const target = slides[Math.floor(slides.length / 2) + 3] as string; // um slide do meio do capítulo 2
    const LAT = 562.5;
    const BPS = 180_000;
    const cold = async (base: string): Promise<number> => {
      const ctx = await androidContext(browser as Browser);
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: LAT,
        downloadThroughput: BPS,
        uploadThroughput: 84_375,
      });
      // sem rede lenta até o "Toque para jogar" (a casca do player é igual nos dois): mede do toque até as imagens
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1,
      });
      await page.goto(`${base}?seed=frio&slide=${target}`);
      await waitReady(page);
      await cdp.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: LAT,
        downloadThroughput: BPS,
        uploadThroughput: 84_375,
      });
      const t0 = performance.now();
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitSlide(page, target, 120_000);
      for (;;) {
        const s = await stageImages(page);
        if (s.n >= PER_SLIDE && s.bad.length === 0) break;
        await page.waitForTimeout(50);
      }
      const took = ms(t0);
      await ctx.close();
      return took;
    };
    const loose = await cold(looseBase);
    const pack = await cold(itchBase);
    // "um pacote" = o maior pacote do site (latência + bytes na banda emulada)
    const largest = Math.max(...Object.values(packed.packs ?? {}).map((p) => p.bytes));
    const onePack = LAT + (largest / BPS) * 1000;
    record('cold', { target, looseMs: loose, packMs: pack, onePackMs: Math.round(onePack), largest });
    expect(pack).toBeLessThanOrEqual(loose + onePack);
  }, 600_000);

  it('Baixar capítulo com pacotes (service worker) → sem rede o capítulo joga com 0 requisição falha', async (t) => {
    if (!browser) return t.skip();
    const ctx: BrowserContext = await browser.newContext({
      viewport: { width: 800, height: 360 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: ANDROID_UA,
      locale: 'pt-BR',
      serviceWorkers: 'allow',
    });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${itchBase}?sw=1&seed=off`);
    await waitReady(page);
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="chapters"]');
    await tapSelector(page, '[data-nv-action="offline-download-cap1"]');
    await tapSelector(page, '[data-nv-action="offline-confirm-cap1"]');
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll('.nvp-offline-status')].some((e) => (e.textContent ?? '').startsWith('Baixado')),
      undefined,
      { timeout: 120_000 },
    );
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const packsViaSw: string[] = [];
    page.on('response', (r) => {
      if (/\/game\/media\/packs\//.test(r.url()) && r.fromServiceWorker()) packsViaSw.push(r.url());
    });
    await ctx.setOffline(true);
    log.failedRequests.length = 0;
    await tapSelector(page, '[data-nv-action="chapter-start-cap1"]');
    await waitSlide(page, 'cap1.s1', 30_000);
    const cap1 = slides.filter((s) => s.startsWith('cap1.'));
    let bad = 0;
    for (const id of cap1) {
      if ((await currentSlide(page)) !== id) await page.evaluate((sid) => window.__vnbobo?.goto(sid), id);
      await waitSlide(page, id, 30_000);
      const s = await stageImages(page);
      bad += s.bad.length + s.miss;
    }
    record('offline', { slides: cap1.length, packsViaSw: packsViaSw.length, failed: log.failedRequests.length, bad });
    expect(bad).toBe(0);
    expect(log.failedRequests).toEqual([]);
    expect(packsViaSw.length).toBeGreaterThan(0);
    expect(log.pageErrors).toEqual([]);
    await ctx.setOffline(false);
    await ctx.close();
  }, 600_000);
});
