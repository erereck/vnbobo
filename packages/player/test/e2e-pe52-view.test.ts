// @vitest-environment node
/**
 * Depois da F8 — PE52 e R1-04 (trilha VIEW do plantão f8l) no Microsoft Edge (Android emulado), com o pacote do itch.io
 * (imagens AGRUPADAS, `packMedia: 'always'`). Projeto SINTÉTICO (o repro do S0): a fixture `minimal` + o título
 * desenhado de `f8-title-fixture.ts` + `cap1` (40 slides, 36 PNG de ruído 400×400 SEM pixel azul — o canal azul ≤ 127).
 * O slide frio `cap1.s36` tem FUNDO de imagem + 15 imagens (16 arquivos em 4 pacotes). Slow 4G (CDP 562,5 ms /
 * 180.000 B/s), cache desligado. Mede:
 * - PE52, Continuar do título desenhado com o save no slide frio: amostras (DOM + captura da tela) a cada ≤ 100 ms
 *   (mediana) — 0 pixel azul (B ≥ 150, R ≤ 60, G ≤ 60) em TODAS; na 1ª com o slide revelado o fundo já é `blob:`; a
 *   revelação ≤ 11.366 + 500 ms; o "Carregando…" visível ≤ 1 s depois do toque e até a revelação, sem buraco; 0 miss;
 *   quadro a quadro (rAF), 0 imagem visível pela metade depois da revelação;
 * - R1-04, de um slide COMUM (`cap1.s1`) para o frio por navegação de jogo: "Carregando…" ≤ 1,5 s depois do começo e
 *   até a revelação;
 * - rede normal: 20 navegações seguidas (transição de 1 s) e o sinal 0 vezes.
 * Portas 6912–6913. Pulado sem o Edge.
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
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPlayerOnce, launchEdge, REPO_ROOT } from './support/edge.ts';
import { titleSection, withDesignedTitle } from './f8-title-fixture.ts';

const PORT = 6912;
const SIDE = 400;
const COLD = 'cap1.s36';
const COLD_IMGS = Array.from({ length: 16 }, (_, k) => k * 2);
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
/** S0 (f8l): o fim de todas as imagens do slide frio, antes (ms). */
const ALL_IMAGES_BEFORE_MS = 11_366;

let browser: Browser | null = null;
let work = '';
let server: Server | null = null;
let url = '';

const aid = (i: number): string => (0xf8c520000000 + i).toString(16).padStart(16, '0');

async function buildItch(): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { unzipSync } = await import('fflate');
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const { driverFor, createRedactor, memoryStore } = await import('../../deploy/src/index.ts');
  const playerDist = await buildPlayerOnce();
  const paths = vnboboPaths(work);
  const id = 'pe52-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  p.id = id;
  let seed = 0x1b873593;
  const raw = Buffer.alloc(SIDE * SIDE * 3);
  for (let i = 0; i < 36; i++) {
    for (let k = 0; k < raw.length; k++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      raw[k] = k % 3 === 2 ? seed & 0x7f : seed & 0xff;
    }
    const png = await sharp(raw, { raw: { width: SIDE, height: SIDE, channels: 3 } })
      .png()
      .toBuffer();
    writeFileSync(join(dir, 'assets', `${aid(i)}.png`), png);
    p.assets[aid(i)] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${aid(i)}.png`,
      bytes: png.length,
      w: SIDE,
      h: SIDE,
      hasAlpha: false,
      originalName: `ruido${i}.png`,
      origin: [],
    };
  }
  const ids: string[] = [];
  const slides = Array.from({ length: 40 }, (_, k) => {
    const sid = `cap1.s${k}`;
    ids.push(sid);
    const imgs = sid === COLD ? COLD_IMGS.slice(1) : k < 36 ? [k] : [];
    return {
      id: sid,
      hidden: false,
      background:
        sid === COLD
          ? { type: 'image', image: { asset: aid(COLD_IMGS[0] as number) }, mode: 'stretch' }
          : { type: 'solid', color: '#202830' },
      transition: { type: 'fade', ms: sid === COLD ? 300 : 1000 },
      objects: imgs.map((i, j) => ({
        id: `${sid}/${j + 1}`,
        name: `Imagem ${j + 1}`,
        kind: 'image',
        x: 20 + (j % 4) * 230,
        y: 40 + Math.floor(j / 4) * 250,
        w: 200,
        h: 200,
        image: { asset: aid(i) },
      })),
      advance: { onClick: true, tapAnywhere: true },
    };
  });
  mkdirSync(join(dir, 'chapters', 'cap1'), { recursive: true });
  writeFileSync(
    join(dir, 'chapters', 'cap1', 'main.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'cap1', section: 'main', slides }),
  );
  p.chapters.push({
    id: 'cap1',
    title: 'Capítulo 1',
    start: ids[0],
    kind: 'story',
    onEnd: 'endShow',
    sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap1/main.json', slides: ids }],
  });
  p.start = 'cap1.s0';
  withDesignedTitle(p);
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(titleSection()));
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  const r = await buildSite(id, {
    paths,
    playerDist,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-31T12:00:00.000Z'),
  });
  const redactor = createRedactor();
  const ctx = {
    credentials: memoryStore(redactor),
    redactor,
    transport: () => {
      throw new Error('sem rede');
    },
  } as never;
  const outFile = join(work, 'itch.zip');
  const input = {
    target: { id: 'itch', kind: 'itch-zip', packMedia: 'always' },
    projectId: id,
    siteDir: r.outDir,
    hideFromSearch: true,
    outFile,
  } as never;
  const d = driverFor('itch-zip');
  await d.commit(await d.plan(input, ctx), input, ctx, () => undefined);
  const z = unzipSync(readFileSync(outFile));
  const itch = join(work, 'itch');
  for (const [name, bytes] of Object.entries(z)) {
    const a = join(itch, ...name.split('/'));
    mkdirSync(dirname(a), { recursive: true });
    writeFileSync(a, bytes);
  }
  return itch;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.bin': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
};

async function serve(root: string, port: number): Promise<string> {
  const srv = createServer((rq, res) => {
    let rel = decodeURIComponent(new URL(rq.url ?? '/', 'http://x').pathname).slice(1);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const abs = normalize(join(root, rel));
    if (!abs.startsWith(normalize(root) + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', MIME[extname(abs)] ?? 'application/octet-stream');
    res.setHeader('content-length', String(statSync(abs).size));
    res.setHeader('cache-control', 'no-cache');
    createReadStream(abs).pipe(res);
  });
  await new Promise<void>((ok) => srv.listen(port, '127.0.0.1', ok));
  server = srv;
  return `http://127.0.0.1:${port}/`;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-pe52-'));
  url = await serve(await buildItch(), PORT);
}, 300_000);

afterAll(async () => {
  await browser?.close();
  server?.close();
  if (work) rmSync(work, { recursive: true, force: true });
}, 60_000);

type Hooks = {
  __vnbobo: {
    slide(): string | null;
    screen?(): string;
    tapToPlay(): Promise<void>;
    goto(id: string): Promise<void>;
    game(): { save(slot: string): Promise<void> };
    objectPoint(id: string): { x: number; y: number };
  };
};
const hooks = () => (window as unknown as Hooks).__vnbobo;

async function newPage(): Promise<{ ctx: BrowserContext; page: Page; cdp: CDPSession }> {
  const ctx = await (browser as Browser).newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  return { ctx, page, cdp };
}

async function slow(cdp: CDPSession): Promise<void> {
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', SLOW);
}

async function toTitle(page: Page): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(
    () => {
      const v = (window as unknown as Partial<Hooks>).__vnbobo;
      return v?.screen?.() === 'tap' || !!v?.slide?.();
    },
    undefined,
    { timeout: 120_000, polling: 50 },
  );
  if (await page.evaluate(() => (window as unknown as Hooks).__vnbobo.screen?.() === 'tap'))
    await page.evaluate(() => (window as unknown as Hooks).__vnbobo.tapToPlay());
  await page.waitForFunction(() => (window as unknown as Hooks).__vnbobo.slide() === 'menu.s1', undefined, {
    timeout: 120_000,
    polling: 50,
  });
}

interface Sample {
  t: number;
  revealed: boolean;
  busy: boolean;
  prov: number;
  blob: number;
  bgBlob: boolean;
  missEls: number;
  blue: number;
}

/** Uma amostra do DOM (o slide frio). */
function domSample(cold: string): Omit<Sample, 't' | 'blue'> {
  const root = document.querySelector(`[data-nv-slide="${cold}"]`);
  const revealed = !!root && getComputedStyle(root).visibility !== 'hidden';
  const els = root ? [...root.querySelectorAll('img, image')] : [];
  const src = (e: Element): string => e.getAttribute('src') ?? e.getAttribute('href') ?? '';
  const bg = root?.querySelector('pattern image');
  const prov = els.filter((e) => src(e).startsWith('data:image/png'));
  return {
    revealed,
    busy: !!document.querySelector('.nvp-busy'),
    prov: prov.length,
    blob: els.filter((e) => src(e).startsWith('blob:')).length,
    bgBlob: !!bg && src(bg).startsWith('blob:'),
    missEls: prov.filter((e) => !src(e).includes('#')).length,
  };
}

/** Amostra (DOM + captura) até `until`; os pixels são contados depois (a amostragem fica rápida). */
async function watch(page: Page, cdp: CDPSession, t0: number, until: (s: Sample[]) => boolean): Promise<Sample[]> {
  const sharp = (await import('sharp')).default;
  const s: Sample[] = [];
  const shots: string[] = [];
  while (Date.now() - t0 < 60_000) {
    const x = await page.evaluate(domSample, COLD);
    const shot = (await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })) as {
      data: string;
    };
    s.push({ t: Date.now() - t0, ...x, blue: -1 });
    shots.push(shot.data);
    if (until(s)) break;
  }
  for (let i = 0; i < s.length; i++) {
    const { data, info } = await sharp(Buffer.from(shots[i] as string, 'base64'))
      .raw()
      .toBuffer({ resolveWithObject: true });
    let n = 0;
    for (let k = 0; k < data.length; k += info.channels)
      if ((data[k + 2] as number) >= 150 && (data[k] as number) <= 60 && (data[k + 1] as number) <= 60) n++;
    (s[i] as Sample).blue = n;
  }
  return s;
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
const gaps = (s: Sample[]): number[] => s.slice(1).map((x, i) => x.t - (s[i] as Sample).t);

describe('PE52 + R1-04 — Edge, pacote do itch.io, Slow 4G', () => {
  it('Continuar frio: 0 pixel azul, o fundo já está na revelação, "Carregando…" sem buraco, 0 miss', async (t) => {
    if (!browser) return t.skip();
    const { ctx, page, cdp } = await newPage();
    const warns: string[] = [];
    page.on('console', (m) => warns.push(m.text()));
    await toTitle(page);
    await page.evaluate(async (c) => (window as unknown as Hooks).__vnbobo.goto(c), COLD);
    await page.waitForFunction((c) => (window as unknown as Hooks).__vnbobo.slide() === c, COLD, { polling: 50 });
    await page.evaluate(async () => (window as unknown as Hooks).__vnbobo.game().save('1'));
    await page.goto('about:blank');
    await slow(cdp);
    await toTitle(page);
    await page.waitForTimeout(800);
    await page.evaluate((cold) => {
      const st = { frames: 0, half: 0 };
      (window as unknown as { __pe52: typeof st }).__pe52 = st;
      const step = (): void => {
        const root = document.querySelector(`[data-nv-slide="${cold}"]`);
        if (root && getComputedStyle(root).visibility !== 'hidden') {
          st.frames++;
          for (const im of root.querySelectorAll('img')) {
            let op = 1;
            for (let e: Element | null = im; e && e !== document.body; e = e.parentElement)
              op *= +getComputedStyle(e).opacity;
            if (op > 0 && !im.complete) st.half++;
          }
        }
        if (st.frames < 2000) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }, COLD);
    const pt = await page.evaluate(() => (window as unknown as Hooks).__vnbobo.objectPoint('menu.s1/1'));
    const t0 = Date.now();
    await page.touchscreen.tap(pt.x, pt.y);
    const s = await watch(page, cdp, t0, (a) => {
      const l = a[a.length - 1] as Sample;
      return l.revealed && l.prov === 0 && l.blob >= COLD_IMGS.length && a.filter((x) => x.revealed).length > 5;
    });
    const raf = await page.evaluate(() => (window as unknown as { __pe52: { frames: number; half: number } }).__pe52);
    await ctx.close();
    const rev = s.find((x) => x.revealed);
    const busy0 = s.find((x) => x.busy);
    const holes = s.filter((x) => busy0 && rev && x.t >= busy0.t && x.t < rev.t && !x.busy).length;
    const report = {
      samples: s.length,
      medianGapMs: median(gaps(s)),
      revealMs: rev?.t,
      bgAtReveal: rev?.bgBlob,
      blueFrames: s.filter((x) => x.blue > 0).length,
      busyFirstMs: busy0?.t,
      holes,
      missEls: s.filter((x) => x.missEls > 0).length,
      missWarnings: warns.filter((w) => /pedida antes de pronta/.test(w)).length,
      raf,
      allMs: s[s.length - 1]?.t,
    };
    console.log('[pe52]', JSON.stringify(report));
    expect(report.medianGapMs).toBeLessThanOrEqual(100);
    expect(report.blueFrames).toBe(0);
    expect(rev).toBeDefined();
    expect(report.bgAtReveal).toBe(true);
    expect(report.revealMs as number).toBeLessThanOrEqual(ALL_IMAGES_BEFORE_MS + 500);
    expect(report.busyFirstMs as number).toBeLessThanOrEqual(1000);
    expect(holes).toBe(0);
    expect(report.missEls).toBe(0);
    expect(report.missWarnings).toBe(0);
    expect(raf.half).toBe(0);
  }, 180_000);

  it('R1-04: de um slide comum para o frio — "Carregando…" ≤ 1,5 s e até a revelação', async (t) => {
    if (!browser) return t.skip();
    const { ctx, page, cdp } = await newPage();
    await toTitle(page);
    await page.evaluate(async () => (window as unknown as Hooks).__vnbobo.goto('cap1.s1'));
    await page.waitForFunction(() => (window as unknown as Hooks).__vnbobo.slide() === 'cap1.s1', undefined, {
      polling: 50,
    });
    await page.waitForTimeout(1500);
    await slow(cdp);
    const t0 = Date.now();
    void page.evaluate(async (c) => (window as unknown as Hooks).__vnbobo.goto(c), COLD).catch(() => undefined);
    const s = await watch(page, cdp, t0, (a) => a.filter((x) => x.revealed).length > 3);
    await ctx.close();
    const rev = s.find((x) => x.revealed);
    const busy0 = s.find((x) => x.busy);
    const holes = s.filter((x) => busy0 && rev && x.t >= busy0.t && x.t < rev.t && !x.busy).length;
    console.log('[r104]', JSON.stringify({ revealMs: rev?.t, busyFirstMs: busy0?.t, holes, samples: s.length }));
    expect(rev).toBeDefined();
    expect(busy0?.t as number).toBeLessThanOrEqual(1500);
    expect(holes).toBe(0);
    expect(s.filter((x) => rev && x.t > rev.t + 150 && x.busy).length).toBe(0);
  }, 180_000);

  it('rede normal: 20 navegações (transição de 1 s) e o sinal 0 vezes', async (t) => {
    if (!browser) return t.skip();
    const { ctx, page } = await newPage();
    await toTitle(page);
    // a 1ª entrada no capítulo sai do título desenhado (o caminho do PE47, com o sinal de menu): fora da conta
    await page.evaluate(async () => (window as unknown as Hooks).__vnbobo.goto('cap1.s0'));
    await page.waitForFunction(() => (window as unknown as Hooks).__vnbobo.slide() === 'cap1.s0', undefined, {
      polling: 20,
    });
    await page.evaluate(() => {
      const w = window as unknown as { __busySeen: number };
      w.__busySeen = 0;
      new MutationObserver(() => {
        if (document.querySelector('.nvp-busy')) w.__busySeen++;
      }).observe(document.body, { childList: true, subtree: true });
    });
    for (let k = 1; k <= 20; k++) {
      await page.waitForTimeout(300);
      await page.evaluate(async (id) => (window as unknown as Hooks).__vnbobo.goto(id), `cap1.s${k}`);
      await page.waitForFunction((id) => (window as unknown as Hooks).__vnbobo.slide() === id, `cap1.s${k}`, {
        polling: 20,
      });
    }
    const seen = await page.evaluate(() => (window as unknown as { __busySeen: number }).__busySeen);
    await ctx.close();
    expect(seen).toBe(0);
  }, 180_000);
});
