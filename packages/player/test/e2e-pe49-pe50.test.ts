// @vitest-environment node
/**
 * Depois da F8 (PE48–PE50, trilha PACKER) — o pacote do itch.io no Microsoft Edge (Android emulado), descompactado e
 * servido localmente (portas 6240–6249). Projeto SINTÉTICO: a fixture `minimal` + o layout `fala` da fixture `vn` +
 * personagens `ana`/`beto` com retrato/pose de ruído + `cap1` (seções `a` e `b`) e `cap2` com imagens de ruído (uma
 * delas nos dois capítulos). `vnbobo build` (player montado deste código) → `itchZipDriver` (`packMedia: 'always'`).
 *
 * 1. PE48: o slide com fala mostra o retrato/pose da personagem por `blob:` (do pacote), 0 misses, toda imagem
 *    completa — entrada fria (`?slide=`), sem service worker;
 * 2. PE49 + PE50: service worker de verdade — título → Capítulos → "Baixar capítulo" de `cap1` (os pacotes pedidos são
 *    só os do índice `sections` de `cap1`) → Começar → 3 slides → recarregar: **0 respostas 404** e 0 "Failed to load
 *    resource"; sem rede, `cap1` inteiro joga com 0 requisição falha e toda imagem completa;
 * 3. PE50 (a sensibilidade da medida): o MESMO fluxo com o `game/retained.json` apagado do servidor = o 404 de antes.
 * Medidas em `local/.cache/f8k/packer-e2e.ndjson` (privado). Pulado sem o Edge.
 */
import {
  createReadStream,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { unzipSync } from 'fflate';
import type { Browser, Page } from 'playwright-core';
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

const PORTS = [6220, 6221, 6222, 6223, 6224, 6225, 6226, 6227, 6228, 6229];
const SIDE = 160;
const MISS_PREFIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
const aid = (i: number): string => (0xbe5e00000000 + i).toString(16).padStart(16, '0');
const ICON_ANA = aid(9001);
const FELIZ = aid(9002);
const TRISTE = aid(9003); // só em `characters`: fica solta
const ICON_BETO = aid(9004);
const SHARED = aid(8000); // cap1 E cap2

let browser: Browser | null = null;
let work = '';
let itchDir = '';
let base = '';
let server: Server | null = null;
let packed: BuildManifest | null = null;
let zipFiles = 0;
const cap1: string[] = [];

function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[packer-e2e] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8k');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'packer-e2e.ndjson'),
    `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}\n`,
    {
      flag: 'a',
    },
  );
}

async function buildSynthetic(playerDist: string): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const paths = vnboboPaths(work);
  const id = 'packer-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn/project.json'), 'utf8'));
  p.id = id;
  p.layouts = vn.layouts.filter((l: { id: string }) => l.id === 'fala');
  let s = 0x3c6ef372;
  const raw = Buffer.alloc(SIDE * SIDE * 3);
  const addImage = async (a: string): Promise<void> => {
    for (let k = 0; k < raw.length; k++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      raw[k] = s & 0xff;
    }
    const png = await sharp(raw, { raw: { width: SIDE, height: SIDE, channels: 3 } })
      .png()
      .toBuffer();
    writeFileSync(join(dir, 'assets', `${a}.png`), png);
    p.assets[a] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${a}.png`,
      bytes: png.length,
      w: SIDE,
      h: SIDE,
      hasAlpha: false,
      originalName: `ruido-${a}.png`,
      origin: [],
    };
  };
  for (const a of [ICON_ANA, FELIZ, TRISTE, ICON_BETO, SHARED]) await addImage(a);
  p.characters = [
    {
      id: 'ana',
      name: 'Ana',
      color: '#D2486C',
      icon: ICON_ANA,
      sprites: { feliz: FELIZ, triste: TRISTE },
      side: 'left',
    },
    { id: 'beto', name: 'Beto', color: '#2F6FDB', icon: ICON_BETO, side: 'right' },
  ];
  let n = 0;
  const slide = async (sid: string, extra: Record<string, unknown> = {}, shared = false) => {
    const own = [aid(n++), aid(n++)];
    for (const a of own) await addImage(a);
    const imgs = shared ? [...own, SHARED] : own;
    return {
      id: sid,
      hidden: false,
      background: { type: 'solid', color: '#202830' },
      objects: imgs.map((a, k) => ({
        id: `${sid}/${k + 1}`,
        name: `Imagem ${k + 1}`,
        kind: 'image',
        x: 20 + k * 220,
        y: 20,
        w: 200,
        h: 200,
        image: { asset: a },
      })),
      advance: { onClick: true, tapAnywhere: true },
      ...extra,
    };
  };
  const fala = (speaker: string, expression?: string) => ({
    layout: 'fala',
    line: { speaker, runs: [{ text: 'Fala sintética.' }], ...(expression ? { expression } : {}) },
  });
  const chapters: Record<string, Record<string, unknown[]>> = { cap1: { a: [], b: [] }, cap2: { main: [] } };
  for (let k = 1; k <= 6; k++)
    (chapters.cap1?.a as unknown[]).push(
      await slide(`cap1.s${k}`, k === 3 ? fala('ana') : k === 4 ? fala('ana', 'feliz') : {}, k === 2),
    );
  for (let k = 1; k <= 6; k++) (chapters.cap1?.b as unknown[]).push(await slide(`cap1.s${k + 6}`));
  for (let k = 1; k <= 6; k++)
    (chapters.cap2?.main as unknown[]).push(await slide(`cap2.s${k}`, k === 2 ? fala('beto') : {}, k === 5));
  for (const [cap, secs] of Object.entries(chapters)) {
    mkdirSync(join(dir, 'chapters', cap), { recursive: true });
    const sections = [];
    for (const [sec, list] of Object.entries(secs)) {
      writeFileSync(
        join(dir, 'chapters', cap, `${sec}.json`),
        JSON.stringify({ format: 'novelo/1', chapter: cap, section: sec, slides: list }),
      );
      const ids = list.map((x) => (x as { id: string }).id);
      if (cap === 'cap1') cap1.push(...ids);
      sections.push({ id: sec, title: sec, file: `chapters/${cap}/${sec}.json`, slides: ids });
    }
    p.chapters.push({
      id: cap,
      title: cap === 'cap1' ? 'Capítulo 1' : 'Capítulo 2',
      start: sections[0]?.slides[0],
      kind: 'story',
      onEnd: 'endShow',
      sections,
    });
  }
  p.start = 'cap1.s1';
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  const r = await buildSite(id, {
    paths,
    playerDist,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-31T12:00:00.000Z'),
  }).catch((e: unknown) => {
    const issues = (e as { issues?: readonly string[] }).issues ?? [];
    throw new Error([e instanceof Error ? e.message : String(e), ...issues].join('\n'));
  });
  return r.outDir;
}

async function itchUnzip(siteDir: string, outDir: string): Promise<void> {
  const { driverFor, createRedactor, memoryStore } = await import('../../deploy/src/index.ts');
  const redactor = createRedactor();
  const ctx = {
    credentials: memoryStore(redactor),
    redactor,
    transport: () => {
      throw new Error('sem rede');
    },
  };
  const outFile = join(work, 'jogo-itch.zip');
  const input = {
    target: { id: 'itch', kind: 'itch-zip' as const, packMedia: 'always' as const },
    projectId: 'packer',
    siteDir,
    hideFromSearch: true,
    outFile,
  };
  const d = driverFor('itch-zip');
  const plan = await d.plan(input, ctx as never);
  await d.commit(plan, input, ctx as never, () => undefined);
  const z = unzipSync(readFileSync(outFile));
  zipFiles = Object.keys(z).length;
  for (const [name, bytes] of Object.entries(z)) {
    const abs = join(outDir, ...name.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
  packed = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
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

async function serve(root: string): Promise<string> {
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
  server = srv;
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      srv.once('error', () => done(false));
      srv.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return `http://127.0.0.1:${port}/`;
  }
  throw new Error('portas 6240–6249 ocupadas');
}

/** As imagens do palco: cada uma decodifica com tamanho > 1 (nenhuma é o PNG 1×1 do miss). */
async function stageImages(page: Page): Promise<{ n: number; bad: number; blob: number; miss: number }> {
  return page.evaluate(async (missPrefix) => {
    const urls = [...document.querySelectorAll('.nvp-host svg image, .nvp-host img')]
      .map((e) => e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? e.getAttribute('src') ?? '')
      .filter((u) => u && !u.startsWith('data:image/svg'));
    let bad = 0;
    for (const u of urls) {
      const im = new Image();
      im.src = u;
      try {
        await im.decode();
        if (!(im.naturalWidth > 1)) bad++;
      } catch {
        bad++;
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

/** O `href` da imagem de um objeto do palco (o retrato da vaga do layout). */
const objectImage = (page: Page, id: string): Promise<string | null> =>
  page.evaluate((oid) => {
    const el = document.querySelector(`.nvp-host [data-nv-id="${oid}"]`);
    const im = el?.matches('image, img') ? el : el?.querySelector('image, img');
    return im?.getAttribute('href') ?? im?.getAttribute('xlink:href') ?? im?.getAttribute('src') ?? null;
  }, id);

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-packer-e2e-'));
  const t0 = performance.now();
  const site = await buildSynthetic(await buildPlayerOnce());
  itchDir = join(work, 'itch');
  await itchUnzip(site, itchDir);
  rmSync(site, { recursive: true, force: true });
  record('zip', {
    buildMs: Math.round(performance.now() - t0),
    files: zipFiles,
    packs: Object.keys(packed?.packs ?? {}).length,
    sections: Object.fromEntries(Object.entries(packed?.packs ?? {}).map(([k, v]) => [k, v.sections ?? null])),
  });
  base = await serve(itchDir);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

interface SwRun {
  notFound: string[];
  failedToLoad: string[];
  downloadPacks: string[];
  offlineFailed: string[];
  offlineBad: number;
  pageErrors: string[];
}

/** O fluxo do PE50 (com SW): título → Capítulos → Baixar cap1 → Começar → 3 slides → recarregar → sem rede, cap1. */
async function swSession(seed: string): Promise<SwRun> {
  const ctx = await (browser as Browser).newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: 'allow',
  });
  try {
    const page = await ctx.newPage();
    const log = watchPage(page);
    const notFound: string[] = [];
    page.on('response', (r) => {
      if (r.status() === 404) notFound.push(new URL(r.url()).pathname);
    });
    await page.goto(`${base}?sw=1&seed=${seed}`);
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
    // os pacotes que o download deixou no cache (o título não busca imagem de capítulo nenhum)
    const downloadPacks = await page.evaluate(async () => {
      const out: string[] = [];
      for (const n of await caches.keys())
        for (const r of await (await caches.open(n)).keys())
          if (r.url.includes('/game/media/packs/')) out.push(new URL(r.url).pathname);
      return out;
    });
    // a limpeza do cache depois do download lê o retained.json
    await page.waitForTimeout(2000);
    await tapSelector(page, '[data-nv-action="chapter-start-cap1"]');
    await waitSlide(page, 'cap1.s1', 30_000);
    for (const next of ['cap1.s2', 'cap1.s3', 'cap1.s4']) {
      await page.waitForTimeout(700);
      await page.evaluate((sid) => window.__vnbobo?.goto(sid), next);
      await waitSlide(page, next, 30_000);
    }
    await page.waitForTimeout(1500);
    await page.reload();
    await waitReady(page);
    await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
    await waitScreen(page, 'title');
    await page.waitForTimeout(1500);
    const failedToLoad = log.console.filter((c) => /Failed to load resource/i.test(c.text)).map((c) => c.text);
    // sem rede: cap1 inteiro
    await ctx.setOffline(true);
    log.failedRequests.length = 0;
    await tapSelector(page, '[data-nv-action="chapters"]');
    // o capítulo já jogado mostra "Continuar" (o autosave do slide 4)
    await tapSelector(page, '[data-nv-action="chapter-continue-cap1"]');
    await page
      .waitForFunction(() => (window.__vnbobo?.slide() ?? '').startsWith('cap1.'), undefined, { timeout: 30_000 })
      .catch(async (e: unknown) => {
        const dbg = await page.evaluate(() => ({
          screen: window.__vnbobo?.screen?.() ?? null,
          slide: window.__vnbobo?.slide() ?? null,
          text: document.body.innerText.slice(0, 600),
        }));
        console.log(`[packer-e2e] offline-start ${JSON.stringify(dbg)} ${JSON.stringify(log.failedRequests)}`);
        throw e;
      });
    let offlineBad = 0;
    for (const id of cap1) {
      if ((await currentSlide(page)) !== id) await page.evaluate((sid) => window.__vnbobo?.goto(sid), id);
      await waitSlide(page, id, 30_000);
      await page.waitForTimeout(300);
      const st = await stageImages(page);
      offlineBad += st.bad + st.miss;
    }
    const out = {
      notFound,
      failedToLoad,
      downloadPacks: [...new Set(downloadPacks)],
      offlineFailed: [...log.failedRequests],
      offlineBad,
      pageErrors: [...log.pageErrors],
    };
    await ctx.setOffline(false);
    return out;
  } finally {
    await ctx.close();
  }
}

describe('PACKER (PE48–PE50) no Edge: pacote do itch.io', () => {
  it('o zip: pacotes sem problema, índice por seção, retained.json vazio, a pose sem fala solta', (t) => {
    if (!browser || !packed) return t.skip();
    expect(mediaPackIssues(packed)).toEqual([]);
    expect(readFileSync(join(itchDir, 'game', 'retained.json'), 'utf8')).toBe('{"files":[]}');
    for (const a of [ICON_ANA, FELIZ, ICON_BETO]) expect(packed.images[a]?.pack, a).toBeDefined();
    expect(packed.images[TRISTE]?.pack).toBeUndefined();
    for (const info of Object.values(packed.packs ?? {})) expect(info.sections?.length).toBeGreaterThan(0);
    // a imagem dos dois capítulos: solta ou num pacote do conjunto {cap1, cap2} (nunca no de um capítulo só)
    const sharedPack = packed.images[SHARED]?.pack?.file;
    if (sharedPack) {
      const caps = new Set((packed.packs?.[sharedPack]?.sections ?? []).map((x) => x.split('/')[0]));
      expect(caps.has('cap1') && caps.has('cap2')).toBe(true);
    }
  });

  it('PE48: fala fria (?slide=) → retrato/pose pelo pacote (blob:), 0 misses, toda imagem completa', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const out: Record<string, unknown> = {};
      for (const [sid, slot] of [
        ['cap1.s3', 'layout:fala/4'],
        ['cap1.s4', 'layout:fala/4'],
        ['cap2.s2', 'layout:fala/5'],
      ] as const) {
        const page = await ctx.newPage();
        const log = watchPage(page);
        await page.goto(`${base}?slide=${sid}&seed=pe48`);
        await waitReady(page);
        await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
        await waitSlide(page, sid, 30_000);
        await page.waitForTimeout(800);
        const portrait = await objectImage(page, slot);
        const st = await stageImages(page);
        const missWarnings = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text));
        out[sid] = { portrait: portrait?.slice(0, 5), ...st, missWarnings: missWarnings.length };
        expect(portrait?.startsWith('blob:'), `${sid} ${portrait}`).toBe(true);
        expect(st.miss).toBe(0);
        expect(st.bad).toBe(0);
        expect(missWarnings).toEqual([]);
        expect(log.pageErrors).toEqual([]);
        await page.close();
      }
      record('pe48-portrait', out);
    } finally {
      await ctx.close();
    }
  }, 300_000);

  it('PE49 + PE50 (service worker): Baixar cap1 pede só pacotes de cap1; 0 404, 0 "Failed to load resource"; sem rede cap1 joga com 0 falha', async (t) => {
    if (!browser || !packed) return t.skip();
    const run = await swSession('pe50');
    const cap1Packs = new Set(
      Object.entries(packed.packs ?? {})
        .filter(([, i]) => (i.sections ?? []).some((s) => s.startsWith('cap1/')))
        .map(([p]) => `/game/${p}`),
    );
    const foreign = run.downloadPacks.filter((p) => !cap1Packs.has(p));
    record('pe49-pe50-sw', { ...run, cap1Packs: cap1Packs.size, foreign });
    expect(run.downloadPacks.length).toBeGreaterThan(0);
    expect(foreign).toEqual([]);
    expect(run.notFound).toEqual([]);
    expect(run.failedToLoad).toEqual([]);
    expect(run.offlineFailed).toEqual([]);
    expect(run.offlineBad).toBe(0);
    expect(run.pageErrors).toEqual([]);
  }, 600_000);

  it('PE50 (sensibilidade): sem o retained.json no servidor, o mesmo fluxo dá o 404 de antes', async (t) => {
    if (!browser) return t.skip();
    const file = join(itchDir, 'game', 'retained.json');
    renameSync(file, `${file}.fora`);
    try {
      const run = await swSession('pe50-antes');
      record('pe50-antes', { notFound: run.notFound, failedToLoad: run.failedToLoad.length });
      expect(run.notFound.filter((p) => p.endsWith('/game/retained.json')).length).toBeGreaterThan(0);
    } finally {
      renameSync(`${file}.fora`, file);
    }
  }, 600_000);
});
