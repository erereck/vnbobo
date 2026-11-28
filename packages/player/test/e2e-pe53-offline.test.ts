// @vitest-environment node
/**
 * Depois da F8 (PE53, trilha OFFLINE) — "Baixar capítulo" no Microsoft Edge (Android emulado, service worker de verdade)
 * com um lançador PESADO: o pacote do itch.io (`packMedia: 'always'`) descompactado e servido localmente (portas
 * 6920–6929). Projeto SINTÉTICO: a fixture `minimal` + `menu` (launcher; `menu.s1` é o `project.start` e o toque nele faz
 * `startChapter cap1`), `cap1` (4 slides) e `bonus` (launcher de extras: 2 seções × 6 slides; nada leva a ele) — imagens
 * de ruído.
 *
 * Fluxo: título → Capítulos → "Baixar capítulo" do `cap1` (a pergunta diz "capítulo X + volta ao menu Y") → Baixado →
 * recarregar → SEM REDE: Novo jogo → `menu.s1` → toque → `cap1` inteiro → fim do capítulo → de volta a `menu.s1`.
 * Critérios: 0 pacote só do `bonus` no cache; 0 requisição falha sem rede; toda imagem do palco completa. Medidas em
 * `local/.cache/f8l/offline-e2e.ndjson` (privado). Pulado sem o Edge.
 */
import {
  createReadStream,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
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
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';

const PORTS = [6920, 6921, 6922, 6923, 6924, 6925, 6926, 6927, 6928, 6929];
const SIDE = 160;
const aid = (i: number): string => (0xbe5300000000 + i).toString(16).padStart(16, '0');
const CAP1 = ['cap1.s1', 'cap1.s2', 'cap1.s3', 'cap1.s4'];

let browser: Browser | null = null;
let work = '';
let itchDir = '';
let base = '';
let server: Server | null = null;
let packed: BuildManifest | null = null;

function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[pe53-e2e] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8l');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'offline-e2e.ndjson'),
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
  const id = 'pe53-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  p.id = id;
  let s = 0x2545f491;
  const raw = Buffer.alloc(SIDE * SIDE * 3);
  let n = 0;
  const addImage = async (): Promise<string> => {
    const a = aid(n++);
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
    return a;
  };
  const slide = async (sid: string, tap?: unknown) => {
    const imgs = [await addImage(), await addImage()];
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
      advance: { onClick: true, tapAnywhere: true, ...(tap ? { tapActions: [tap] } : {}) },
    };
  };
  const chapters: [string, 'launcher' | 'story', Record<string, unknown[]>][] = [
    ['menu', 'launcher', { m: [await slide('menu.s1', { do: 'startChapter', chapter: 'cap1', mode: 'start' })] }],
    ['cap1', 'story', { a: await Promise.all(CAP1.map((x) => slide(x))) }],
    [
      'bonus',
      'launcher',
      {
        galeria: await Promise.all([...Array(6).keys()].map((k) => slide(`bonus.s${k + 1}`))),
        cenas: await Promise.all([...Array(6).keys()].map((k) => slide(`bonus.s${k + 11}`))),
      },
    ],
  ];
  p.chapters = [];
  for (const [cap, kind, secs] of chapters) {
    mkdirSync(join(dir, 'chapters', cap), { recursive: true });
    const sections = [];
    for (const [sec, list] of Object.entries(secs)) {
      writeFileSync(
        join(dir, 'chapters', cap, `${sec}.json`),
        JSON.stringify({ format: 'novelo/1', chapter: cap, section: sec, slides: list }),
      );
      sections.push({
        id: sec,
        title: sec,
        file: `chapters/${cap}/${sec}.json`,
        slides: list.map((x) => (x as { id: string }).id),
      });
    }
    p.chapters.push({ id: cap, title: cap, start: sections[0]?.slides[0], kind, onEnd: 'endShow', sections });
  }
  rmSync(join(dir, 'chapters', 'demo'), { recursive: true, force: true });
  p.start = 'menu.s1';
  // as variáveis de capítulo da fixture (do `demo`, que saiu) passam ao `cap1`
  for (const v of p.variables ?? []) if (v.chapter === 'demo') v.chapter = 'cap1';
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
    projectId: 'pe53',
    siteDir,
    hideFromSearch: true,
    outFile,
  };
  const d = driverFor('itch-zip');
  const plan = await d.plan(input, ctx as never);
  await d.commit(plan, input, ctx as never, () => undefined);
  const z = unzipSync(readFileSync(outFile));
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
  '.png': 'image/png',
  '.webp': 'image/webp',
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
  throw new Error('portas 6920–6929 ocupadas');
}

/** As imagens do palco: quantas, quantas não decodificam com tamanho > 1 (miss/quebrada) e quantas `blob:`. */
async function stageImages(page: Page): Promise<{ n: number; bad: number; blob: number }> {
  return page.evaluate(async () => {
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
    return { n: urls.length, bad, blob: urls.filter((u) => u.startsWith('blob:')).length };
  });
}

/** Toque em "qualquer lugar" até o slide `id` entrar. */
async function tapTo(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const free = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
    await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 300);
    try {
      await waitSlide(page, id, 5000);
      return;
    } catch {
      // o toque pode cair na transição: de novo
    }
  }
  await waitSlide(page, id, 5000);
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-pe53-e2e-'));
  const site = await buildSynthetic(await buildPlayerOnce());
  itchDir = join(work, 'itch');
  await itchUnzip(site, itchDir);
  rmSync(site, { recursive: true, force: true });
  base = await serve(itchDir);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

describe('PE53 no Edge: Baixar capítulo com lançador pesado', () => {
  it('baixa só o cap1 + o retorno; sem rede: menu → cap1 inteiro → volta ao menu com 0 requisição falha', async (t) => {
    if (!browser || !packed) return t.skip();
    expect(mediaPackIssues(packed)).toEqual([]);
    const ctx = await browser.newContext({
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
      await page.goto(`${base}?sw=1&seed=pe53`);
      await waitReady(page);
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitScreen(page, 'title');
      await tapSelector(page, '[data-nv-action="chapters"]');
      await tapSelector(page, '[data-nv-action="offline-download-cap1"]');
      await page.waitForSelector('[data-nv-action="offline-confirm-cap1"]', { timeout: 60_000 });
      const question = await page.evaluate(() =>
        [...document.querySelectorAll('.nvp-offline-status')].map((e) => e.textContent ?? '').join(' | '),
      );
      await tapSelector(page, '[data-nv-action="offline-confirm-cap1"]');
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('.nvp-offline-status')].some((e) =>
            (e.textContent ?? '').startsWith('Baixado'),
          ),
        undefined,
        { timeout: 120_000 },
      );
      const cached = await page.evaluate(async () => {
        const out: string[] = [];
        for (const n of await caches.keys())
          for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname);
        return out;
      });
      const packsCached = [...new Set(cached.filter((u) => u.includes('/game/media/packs/')))];
      const bonusOnly = packsCached.filter((u) =>
        (packed?.packs?.[u.replace(/^\/game\//, '')]?.sections ?? []).every((x) => x.startsWith('bonus/')),
      );
      // o REGISTRO do download (o que o capítulo diz ter baixado): nada do bonus. Os pedaços JSON do bonus que o plano
      // LÊ para inspecionar (há ação que abre o cap1?) o service worker guarda no cache de dados (NetworkFirst): medido
      const recordUrls = await page.evaluate(async () => {
        const c = await caches.open('novelo-offline');
        const out: string[] = [];
        for (const r of await c.keys()) {
          const rec = (await (await c.match(r))?.json()) as { urls?: string[] } | undefined;
          out.push(...(rec?.urls ?? []));
        }
        return out.map((u) => new URL(u).pathname);
      });
      const bonusChunks = recordUrls.filter((u) => u.includes('/game/chapters/bonus/'));
      const inspected = cached.filter((u) => u.includes('/game/chapters/bonus/'));
      const packBytes = (pred: (secs: readonly string[]) => boolean) =>
        Object.values(packed?.packs ?? {})
          .filter((i) => pred(i.sections ?? []))
          .reduce((sum, i) => sum + i.bytes, 0);
      await page.waitForTimeout(1500);
      await page.reload();
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      await page.waitForTimeout(1000);
      // SEM REDE: Novo jogo → menu → cap1 inteiro → fim → menu
      await ctx.setOffline(true);
      log.failedRequests.length = 0;
      await tapSelector(page, '[data-nv-action="new-game"]');
      await waitSlide(page, 'menu.s1', 30_000);
      const visited: string[] = ['menu.s1'];
      let bad = 0;
      let images = 0;
      for (const id of [...CAP1, 'menu.s1']) {
        await page.waitForTimeout(400);
        await tapTo(page, id);
        visited.push(id);
        await page.waitForTimeout(300);
        const st = await stageImages(page);
        bad += st.bad;
        images += st.n;
      }
      const out = {
        question,
        packsCached: packsCached.length,
        bonusOnly: bonusOnly.length,
        bonusChunks: bonusChunks.length,
        recordFiles: recordUrls.length,
        inspectedBonusChunks: inspected.length,
        twoParts: question.includes('volta ao menu'),
        bonusPackBytes: packBytes((x) => x.every((y) => y.startsWith('bonus/'))),
        cap1PackBytes: packBytes((x) => x.some((y) => y.startsWith('cap1/'))),
        visited,
        images,
        bad,
        offlineFailed: [...log.failedRequests],
        pageErrors: [...log.pageErrors],
      };
      record('pe53-sw', out);
      await ctx.setOffline(false);
      // a parte "volta ao menu" aparece quando falta algo do menu no cache (o título já pode ter trazido o `start`)
      expect(question).toMatch(
        /^Baixar .+ para jogar sem internet\? \((capítulo .+ \+ volta ao menu .+; )?use o Wi-Fi se puder\)/,
      );
      expect(recordUrls.length).toBeGreaterThan(0);
      expect(packsCached.length).toBeGreaterThan(0);
      expect(bonusOnly).toEqual([]);
      expect(bonusChunks).toEqual([]);
      expect(out.offlineFailed).toEqual([]);
      expect(bad).toBe(0);
      expect(images).toBeGreaterThan(0);
      expect(out.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 600_000);
});
