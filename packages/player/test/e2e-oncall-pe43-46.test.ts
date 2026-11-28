// @vitest-environment node
/**
 * Depois da F8 — fechamento do plantão PE43–PE46 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7"): as TRÊS
 * trilhas juntas (PACK ↔ BOOT ↔ REVEAL) num site de verdade, no Microsoft Edge. Projeto SINTÉTICO: a fixture `minimal`
 * (capítulo `demo`, com uma pausa DESENHADA) + 2 capítulos com 1.060 imagens de ruído (10 por slide) e um fundo grande
 * de ruído num slide do capítulo 2. `vnbobo build` (player montado deste código) → `itchZipDriver` (auto: o site passa
 * de 1.000 arquivos e as imagens vão para pacotes) → o zip DESCOMPACTADO e servido localmente (portas 6790–6799).
 *
 * 1. o zip: ≤ 1.000 arquivos, pacotes sem problema (`mediaPackIssues`);
 * 2. Slow 4G (CDP), entrada FRIA num slide com imagens agrupadas + o fundo grande: amostrado a cada quadro, 0 quadros
 *    com uma imagem do slide novo visível antes do `decode()` dela e 0 `<img>` incompleto visível (nunca a imagem
 *    pela metade), 0 misses do pacote;
 * 3. service worker de verdade, perfil novo, UMA visita (título → Novo jogo → 3 slides) → sem rede → recarregar: o
 *    título abre (≤ 3 s), o Continuar volta ao slide com as imagens dos pacotes (do cache do SW), o toque seguinte
 *    entra; uma parte nunca baixada: 3 tentativas = 1 aviso "sem conexão";
 * 4. 800×360 → pausa desenhada → 360×800: sem modo leitura, "Gire o celular" por cima; → 800×360: a pausa ≥ 44 px.
 * Medidas em `local/.cache/f8j/oncall-e2e.ndjson` (privado). Pulado sem o Edge.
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
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mediaPackIssues, type BuildManifest } from '@vnbobo/format';
import { OFFLINE_SECTION_TEXT } from '../src/sw-warm.ts';
import {
  ANDROID_UA,
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';

/** Portas do plantão PE43–PE46. */
const PORTS = [6790, 6791, 6792, 6793, 6794, 6795, 6796, 6797, 6798, 6799];
const IMAGES = 1060;
const PER_SLIDE = 10;
const SIDE = 96;
const BIG = 'b1600000000000aa';
/** O slide frio do cenário 2 (fundo grande + 10 imagens agrupadas). */
const COLD = 'cap2.s20';
const SLOW_4G = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const FAST = { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 };
const MISS_PREFIX = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';

let browser: Browser | null = null;
let work = '';
let base = '';
let server: Server | null = null;
let packed: BuildManifest | null = null;
let zipFiles = 0;
const slides: string[] = [];

const assetId = (i: number): string => (0xe0de00000000 + i).toString(16).padStart(16, '0');

function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[oncall] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8j');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'oncall-e2e.ndjson'),
    `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}\n`,
    {
      flag: 'a',
    },
  );
}

/** Ruído (xorshift32): não comprime. */
function noise(n: number, state: { s: number }): Buffer {
  const raw = Buffer.alloc(n);
  let s = state.s;
  for (let k = 0; k < n; k++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    raw[k] = s & 0xff;
  }
  state.s = s;
  return raw;
}

async function buildSynthetic(playerDist: string): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const paths = vnboboPaths(work);
  const id = 'oncall-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  p.id = id;
  const state = { s: 0x1b873593 };
  const addImage = (a: string, file: Buffer, w: number, h: number, mime: string, ext: string): void => {
    writeFileSync(join(dir, 'assets', `${a}.${ext}`), file);
    p.assets[a] = {
      kind: 'image',
      mime,
      file: `assets/${a}.${ext}`,
      bytes: file.length,
      w,
      h,
      hasAlpha: false,
      originalName: `ruido-${a}.${ext}`,
      origin: [],
    };
  };
  for (let i = 0; i < IMAGES; i++) {
    const png = await sharp(noise(SIDE * SIDE * 3, state), { raw: { width: SIDE, height: SIDE, channels: 3 } })
      .png()
      .toBuffer();
    addImage(assetId(i), png, SIDE, SIDE, 'image/png', 'png');
  }
  const big = await sharp(noise(1920 * 1080 * 3, state), { raw: { width: 1920, height: 1080, channels: 3 } })
    .webp({ quality: 80 })
    .toBuffer();
  addImage(BIG, big, 1920, 1080, 'image/webp', 'webp');
  // a pausa DESENHADA do capítulo `demo` (o PE45: `demo.s257` é um slide de fala da fixture)
  const secPath = join(dir, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8'));
  sec.slides.push({
    id: 'demo.s260',
    hidden: true,
    background: { type: 'solid', color: '#101820' },
    advance: { onClick: false },
    objects: [
      {
        id: 'demo.s260/1',
        name: 'Voltar',
        kind: 'shape',
        x: 10,
        y: 10,
        w: 300,
        h: 80,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#335577' },
        on: { click: [{ do: 'resume' }] },
        ui: true,
      },
    ],
    choices: { items: ['demo.s260/1'] },
  });
  writeFileSync(secPath, JSON.stringify(sec));
  const demo = p.chapters[0];
  demo.sections[0].slides.push('demo.s260');
  demo.sections[0].hidden = [...(demo.sections[0].hidden ?? []), 'demo.s260'];
  demo.pauseSlide = 'demo.s260';
  const nSlides = IMAGES / PER_SLIDE;
  const half = nSlides / 2;
  for (const cap of ['cap1', 'cap2']) {
    const list: unknown[] = [];
    const ids: string[] = [];
    for (let s = 0; s < half; s++) {
      const g = (cap === 'cap1' ? 0 : half) + s;
      const sid = `${cap}.s${s + 1}`;
      ids.push(sid);
      list.push({
        id: sid,
        hidden: false,
        background:
          sid === COLD
            ? { type: 'image', image: { asset: BIG }, mode: 'stretch' }
            : { type: 'solid', color: '#202830' },
        transition: { type: 'fade', ms: 400 },
        objects: Array.from({ length: PER_SLIDE }, (_, k) => ({
          id: `${sid}/${k + 1}`,
          name: `Imagem ${k + 1}`,
          kind: 'image',
          x: 20 + (k % 5) * 180,
          y: 40 + Math.floor(k / 5) * 220,
          w: 160,
          h: 160,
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
    target: { id: 'itch', kind: 'itch-zip' as const },
    projectId: 'oncall',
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
  throw new Error('portas 6790–6799 ocupadas');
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

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-oncall-e2e-'));
  const t0 = performance.now();
  const site = await buildSynthetic(await buildPlayerOnce());
  const tBuild = Math.round(performance.now() - t0);
  const itchDir = join(work, 'itch');
  await itchUnzip(site, itchDir);
  rmSync(site, { recursive: true, force: true });
  const packs = Object.values(packed?.packs ?? {});
  record('zip', {
    buildMs: tBuild,
    files: zipFiles,
    packs: packs.length,
    largest: Math.max(0, ...packs.map((x) => x.bytes)),
    bigPacked: Boolean(packed?.images[BIG]?.pack),
  });
  base = await serve(itchDir);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

interface Frame {
  t: number;
  vis: string | null;
  op: number;
  imgs: { key: string; op: number; incomplete: boolean }[];
}

/** Registra o 1º `decode()` resolvido de cada URL (antes de carregar a página). */
const DECODE_HOOK = (): void => {
  const w = window as unknown as { __dec: Record<string, number> };
  w.__dec = {};
  const protos = [
    HTMLImageElement.prototype,
    (window as unknown as { SVGImageElement?: { prototype: object } }).SVGImageElement?.prototype,
  ];
  for (const P of protos as ({ decode?: () => Promise<void> } | undefined)[]) {
    if (!P || typeof P.decode !== 'function') continue;
    const orig = P.decode;
    P.decode = function (this: Element & { src?: string }) {
      const url = this.getAttribute('src') ?? this.getAttribute('href') ?? this.src ?? '';
      return orig.call(this).then((v: void) => {
        if (url && !(url in w.__dec)) w.__dec[url] = performance.now();
        return v;
      });
    };
  }
};

describe('Plantão PE43–PE46 no Edge: pacote do itch.io com > 1.000 imagens', () => {
  it('o zip: ≤ 1.000 arquivos, pacotes sem problema', (t) => {
    if (!browser || !packed) return t.skip();
    expect(zipFiles).toBeLessThanOrEqual(1000);
    expect(Object.keys(packed.packs ?? {}).length).toBeGreaterThan(0);
    expect(mediaPackIssues(packed)).toEqual([]);
  });

  it('Slow 4G, entrada fria: 0 quadros com imagem antes do decode(), 0 <img> incompleto visível, 0 miss', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      const log = watchPage(page);
      await page.addInitScript(DECODE_HOOK);
      // o slide de antes não pré-carrega nada do capítulo 2 (o último da `demo`)
      await page.goto(`${base}?slide=demo.s259&seed=frio`);
      await waitReady(page);
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitSlide(page, 'demo.s259', 30_000);
      await page.waitForTimeout(1500);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', SLOW_4G);
      await page.evaluate((cold) => {
        const w = window as unknown as { __frames: Frame[]; __stop: boolean };
        w.__frames = [];
        w.__stop = false;
        const sample = (t: number): void => {
          const root = document.querySelector<HTMLElement>(`.nv-slide[data-nv-slide="${cold}"]`);
          const f: Frame = { t, vis: null, op: 0, imgs: [] };
          if (root) {
            const cs = getComputedStyle(root);
            f.vis = cs.visibility;
            f.op = parseFloat(cs.opacity);
            for (const el of root.querySelectorAll('img, image')) {
              const url = el.getAttribute('src') ?? el.getAttribute('href') ?? '';
              f.imgs.push({
                key: url,
                op: parseFloat(getComputedStyle(el).opacity),
                incomplete: el instanceof HTMLImageElement && !el.complete,
              });
            }
          }
          w.__frames.push(f);
        };
        const tick = (t: number): void => {
          if (w.__stop) return;
          setTimeout(() => sample(t), 0);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }, COLD);
      const t0 = await page.evaluate(() => performance.now());
      void page.evaluate((id) => window.__vnbobo?.goto(id), COLD).catch(() => undefined);
      await waitSlide(page, COLD, 90_000);
      // todas as imagens do slide decodificadas + o esmaecer + folga
      await page.waitForFunction(
        (cold) => {
          const dec = (window as unknown as { __dec: Record<string, number> }).__dec;
          const root = document.querySelector(`.nv-slide[data-nv-slide="${cold}"]`);
          const urls = [...(root?.querySelectorAll('img, image') ?? [])].map(
            (e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '',
          );
          return urls.length > 0 && urls.every((u) => u in dec);
        },
        COLD,
        { timeout: 90_000, polling: 100 },
      );
      await page.waitForTimeout(800);
      const data = await page.evaluate(() => {
        const w = window as unknown as { __frames: Frame[]; __stop: boolean; __dec: Record<string, number> };
        w.__stop = true;
        return {
          frames: w.__frames,
          dec: w.__dec,
          conn: (navigator as { connection?: { effectiveType?: string } }).connection?.effectiveType ?? null,
        };
      });
      let early = 0;
      let incompleteVisible = 0;
      let firstVisible = Infinity;
      for (const f of data.frames) {
        const alpha = f.vis === 'visible' ? f.op : 0;
        if (alpha > 0.01) firstVisible = Math.min(firstVisible, f.t);
        for (const im of f.imgs) {
          const a = alpha * im.op;
          if (a > 0.01 && f.t < (data.dec[im.key] ?? Infinity)) early++;
          if (a > 0.01 && im.incomplete) incompleteVisible++;
        }
      }
      await cdp.send('Network.emulateNetworkConditions', FAST);
      const s = await stageImages(page);
      const m = {
        effectiveType: data.conn,
        frames: data.frames.length,
        earlyFrames: early,
        incompleteVisible,
        revealAfterGotoMs: Math.round(firstVisible - t0),
        lastDecodeAfterGotoMs: Math.round(Math.max(...Object.values(data.dec)) - t0),
        images: s,
        pageErrors: log.pageErrors.length,
      };
      record('slow4g-cold', m);
      expect(data.frames.length).toBeGreaterThan(30);
      expect(early).toBe(0);
      expect(incompleteVisible).toBe(0);
      expect(s.n).toBeGreaterThanOrEqual(PER_SLIDE);
      expect(s.bad).toBe(0);
      expect(s.miss).toBe(0);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 300_000);

  it('service worker: UMA visita → sem rede → recarregar: título, Continuar com as imagens dos pacotes, o toque seguinte entra', async (t) => {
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
    try {
      const page = await ctx.newPage();
      const log = watchPage(page);
      await page.goto(`${base}?sw=1&seed=off1`);
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
      await tapSelector(page, '[data-nv-action="new-game"]');
      await waitSlide(page, 'cap1.s1', 30_000);
      const free = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
      for (const next of ['cap1.s2', 'cap1.s3']) {
        await page.waitForTimeout(900);
        await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 340);
        await waitSlide(page, next, 30_000);
      }
      // a pré-carga do próximo e o aquecimento terminam; o autosave grava
      await page.waitForTimeout(3000);
      await tapSelector(page, '[data-nv-action="pause"]');
      await tapSelector(page, '[data-nv-action="quit"]');
      await waitScreen(page, 'title');
      const cached = await page.evaluate(async () => {
        const out: string[] = [];
        for (const n of await caches.keys())
          for (const r of await (await caches.open(n)).keys()) out.push(new URL(r.url).pathname);
        return out;
      });
      const packsCached = cached.filter((p) => p.includes('/game/media/packs/')).length;
      // sem rede → recarregar
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.emulateNetworkConditions', { ...FAST, offline: true });
      await ctx.setOffline(true);
      const t0 = Date.now();
      await page.reload();
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      const titleMs = Date.now() - t0;
      await tapSelector(page, '[data-nv-action="continue"]');
      await waitSlide(page, 'cap1.s3', 15_000);
      await page.waitForTimeout(500);
      const atContinue = await stageImages(page);
      await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 340);
      await waitSlide(page, 'cap1.s4', 15_000);
      await page.waitForTimeout(500);
      const afterTap = await stageImages(page);
      // uma parte nunca baixada (o capítulo 2): 3 tentativas = 1 aviso
      await page.evaluate(() => {
        const w = window as unknown as { __toasts: string[] };
        w.__toasts = [];
        new MutationObserver((list) => {
          for (const m of list)
            for (const n of m.addedNodes)
              if (n instanceof HTMLElement && n.classList.contains('nvp-toast')) w.__toasts.push(n.textContent ?? '');
        }).observe(document.body, { childList: true, subtree: true });
      });
      for (let i = 0; i < 3; i++) {
        await page.evaluate(() => window.__vnbobo?.goto('cap2.s40')).catch(() => undefined);
        await page.waitForTimeout(500);
      }
      const toasts = await page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);
      const m = {
        cachedGame: cached.filter((p) => p.includes('/game/')).length,
        packsCached,
        titleMs,
        atContinue,
        afterTap,
        toasts,
        slideAfter: await page.evaluate(() => window.__vnbobo?.slide() ?? null),
        pageErrors: log.pageErrors.length,
      };
      record('sw-one-visit-offline', m);
      expect(packsCached).toBeGreaterThan(0);
      expect(titleMs).toBeLessThanOrEqual(3000);
      for (const s of [atContinue, afterTap]) {
        expect(s.n).toBeGreaterThanOrEqual(PER_SLIDE);
        expect(s.bad).toBe(0);
        expect(s.miss).toBe(0);
        expect(s.blob).toBe(s.n);
      }
      expect(toasts.filter((x) => x === OFFLINE_SECTION_TEXT)).toHaveLength(1);
      expect(toasts).toHaveLength(1);
      expect(m.slideAfter).toBe('cap1.s4');
      expect(log.pageErrors).toEqual([]);
      await ctx.setOffline(false);
    } finally {
      await ctx.close();
    }
  }, 300_000);

  it('pausa desenhada aberta + celular em pé: pede para girar; deitado de novo, a pausa ≥ 44 px', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      const log = watchPage(page);
      await page.goto(`${base}?slide=demo.s257&seed=giro`);
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitSlide(page, 'demo.s257');
      await page.waitForTimeout(600);
      await page.evaluate(() => (window.__vnbobo?.game?.() as { pause(): void }).pause());
      await page.waitForFunction(
        () => (window.__vnbobo?.game?.() as { view?: { slide: { id: string } } }).view?.slide.id === 'demo.s260',
      );
      const probe = () =>
        page.evaluate(() => {
          const root = document.querySelector('.nvp-root') as HTMLElement;
          const btn = [...document.querySelectorAll('[data-nv-id="demo.s260/1"]')].map((e) => {
            const r = (e as HTMLElement).getBoundingClientRect();
            return Math.min(r.width, r.height);
          });
          const onTop = [...root.querySelectorAll<HTMLElement>('button, .nvp-btn, .nvp-pausebtn')].filter((e) => {
            const r = e.getBoundingClientRect();
            if (!(r.width > 0 && r.height > 0) || getComputedStyle(e).visibility === 'hidden') return false;
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !!top && (top === e || e.contains(top));
          }).length;
          return {
            reading: root.classList.contains('nvp-reading'),
            rotate: getComputedStyle(root, '::after').content,
            paused: (window.__vnbobo?.game?.() as { paused: boolean } | null)?.paused ?? null,
            slide: window.__vnbobo?.slide() ?? null,
            btn,
            onTop,
          };
        });
      await page.setViewportSize({ width: 360, height: 800 });
      await page.waitForTimeout(800);
      const standing = await probe();
      await page.setViewportSize({ width: 800, height: 360 });
      await page.waitForTimeout(800);
      const back = await probe();
      record('pause-portrait', { standing, back });
      expect(standing.reading).toBe(false);
      expect(standing.rotate).toContain('Gire o celular');
      expect(standing.paused).toBe(true);
      expect(standing.onTop).toBe(0);
      expect(back.slide).toBe('demo.s257');
      expect(back.btn).toHaveLength(1);
      expect(back.btn[0] as number).toBeGreaterThanOrEqual(44);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
