// @vitest-environment node
/**
 * Depois da F8 — PE54 e R1-02 (trilha STAGE do plantão f8m) no Microsoft Edge (Android emulado), com o pacote do itch.io
 * (imagens AGRUPADAS, `packMedia: 'always'`). Projeto SINTÉTICO (o repro do S0): a fixture `minimal` + o título desenhado
 * de `f8-title-fixture.ts` + `cap1` com 30 PNG de ruído 300×300 e:
 * - `cap1.s100` (PE54): `Slide.background` sólido preto e um grupo "palco" um pouco MAIOR que o slide (1017,6 × 572,4 em
 *   −28,8; −16,2) com o fundo, um fundo alternativo oculto e um personagem dentro, mais 21 miúdas;
 * - `cap1.s101` (R1-02): fundo sólido + uma CG de 760 × 410 (60 % do palco) + 21 miúdas.
 * Continuar frio do título com o save no slide, Slow 4G (CDP 562,5 ms / 180.000 B/s), cache desligado. Amostras a cada
 * ~100 ms: 0 amostra com o slide revelado e o fundo (PE54) / a CG (R1-02) ainda não pronta (`blob:`, decodificada,
 * opaca); a revelação ≤ 2 tetos lentos (16 s). Antes (e8f44aa, S0): 6 e 37 amostras.
 * Portas 7015. Pulado sem o Edge.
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
import { TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';

const PORT = 7015;
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
/** 2 × `readyTimeoutSlowMs` (o teto lento e o teto extra do PE52). */
const TWO_CEILINGS_MS = 16_000;

let browser: Browser | null = null;
let work = '';
let server: Server | null = null;
let url = '';

async function buildItch(): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { unzipSync } = await import('fflate');
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const { driverFor, createRedactor, memoryStore } = await import('../../deploy/src/index.ts');
  const playerDist = await buildPlayerOnce();
  const paths = vnboboPaths(work);
  const id = 'pe54-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  p.id = id;
  let seed = 0x1b873593;
  let n = 0;
  const addImage = async (w: number, h: number): Promise<string> => {
    const a = (0xf8d540000000 + n++).toString(16).padStart(16, '0');
    const raw = Buffer.alloc(w * h * 3);
    for (let k = 0; k < raw.length; k++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      raw[k] = seed & 0xff;
    }
    const png = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
      .png()
      .toBuffer();
    writeFileSync(join(dir, 'assets', `${a}.png`), png);
    p.assets[a] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${a}.png`,
      bytes: png.length,
      w,
      h,
      hasAlpha: false,
      originalName: `ruido${n}.png`,
      origin: [],
    };
    return a;
  };
  const small: string[] = [];
  for (let i = 0; i < 30; i++) small.push(await addImage(300, 300));
  const bgA = await addImage(960, 540);
  const bgB = await addImage(960, 540);
  const cg = await addImage(760, 410);
  const img = (oid: string, asset: string, x: number, y: number, w: number, h: number, extra: object = {}) => ({
    id: oid,
    name: oid,
    kind: 'image',
    x,
    y,
    w,
    h,
    image: { asset },
    ...extra,
  });
  const smalls = (sid: string, from: number) =>
    Array.from({ length: 21 }, (_, k) =>
      img(
        `${sid}/${50 + k}`,
        small[(from + k) % small.length] as string,
        20 + (k % 7) * 130,
        380 + Math.floor(k / 7) * 70,
        60,
        60,
      ),
    );
  const slide = (sid: string, objects: object[], background: object = { type: 'solid', color: '#000000' }) => ({
    id: sid,
    hidden: false,
    background,
    transition: { type: 'fade', ms: 300 },
    objects,
    advance: { onClick: true, tapAnywhere: true },
  });
  const slides = [
    ...Array.from({ length: 4 }, (_, k) =>
      slide(`cap1.s${k}`, [img(`cap1.s${k}/1`, small[k] as string, 100, 100, 200, 200)], {
        type: 'solid',
        color: '#203040',
      }),
    ),
    slide('cap1.s100', [
      ...smalls('cap1.s100', 1),
      {
        id: 'cap1.s100/1',
        name: 'Palco',
        kind: 'group',
        x: -28.8,
        y: -16.2,
        w: 1017.6,
        h: 572.4,
        children: [
          img('cap1.s100/2', bgA, 0, 0, 1017.6, 572.4),
          img('cap1.s100/3', bgB, 0, 0, 1017.6, 572.4, { hidden: true }),
          img('cap1.s100/4', small[0] as string, 420, 80, 220, 420),
        ],
      },
    ]),
    slide('cap1.s101', [...smalls('cap1.s101', 3), img('cap1.s101/1', cg, 100, 40, 760, 410)]),
  ];
  const ids = slides.map((s) => s.id);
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
    now: () => new Date('2026-11-02T12:00:00.000Z'),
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
  work = mkdtempSync(join(tmpdir(), 'vnbobo-pe54-'));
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

/** O slide `sid` revelado? E a imagem `target` pronta (`blob:`, decodificada, opaca)? */
function sample(a: { sid: string; target: string }): { revealed: boolean; ready: boolean; why: string } {
  const root = document.querySelector(`[data-nv-slide="${a.sid}"]`);
  const revealed = !!root && getComputedStyle(root).visibility !== 'hidden';
  const im = document
    .querySelector(`[data-nv-id="${a.target}"]`)
    ?.querySelector('img, image') as HTMLImageElement | null;
  const src = im ? (im.getAttribute('src') ?? im.getAttribute('href') ?? '') : '';
  let op = 1;
  // a opacidade ABAIXO da raiz do slide (a transição de entrada esmaece a raiz inteira: não é a imagem que falta)
  for (let e: Element | null = im; e && e !== root && e !== document.body; e = e.parentElement)
    op *= +getComputedStyle(e).opacity;
  const blob = src.startsWith('blob:');
  const decoded = !!im && (im.complete ?? true) && (im.naturalWidth ?? 1) > 0;
  const ready = !!im && blob && decoded && op > 0.5;
  return { revealed, ready, why: `blob=${blob} decoded=${decoded} op=${op.toFixed(2)}` };
}

/** Continuar frio no slide `sid`: as amostras até o slide revelado com o alvo pronto. */
async function coldContinue(sid: string, target: string) {
  const { ctx, page, cdp } = await newPage();
  await toTitle(page);
  await page.evaluate(async (s) => (window as unknown as Hooks).__vnbobo.goto(s), sid);
  await page.waitForFunction((s) => (window as unknown as Hooks).__vnbobo.slide() === s, sid, { polling: 50 });
  await page.evaluate(async () => (window as unknown as Hooks).__vnbobo.game().save('1'));
  await page.goto('about:blank');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', SLOW);
  await toTitle(page);
  await page.waitForTimeout(800);
  const pt = await page.evaluate((id) => (window as unknown as Hooks).__vnbobo.objectPoint(id), TITLE_BUTTONS.cont);
  const t0 = Date.now();
  await page.touchscreen.tap(pt.x, pt.y);
  const s: { t: number; revealed: boolean; ready: boolean; why: string }[] = [];
  while (Date.now() - t0 < 60_000) {
    const x = await page.evaluate(sample, { sid, target });
    s.push({ t: Date.now() - t0, ...x });
    if (x.revealed && x.ready) break;
    await page.waitForTimeout(100);
  }
  await ctx.close();
  const rev = s.find((x) => x.revealed);
  return {
    revealMs: rev?.t ?? null,
    targetMs: s[s.length - 1]?.ready ? (s[s.length - 1] as { t: number }).t : null,
    revealedWithout: s.filter((x) => x.revealed && !x.ready).length,
    without: s.filter((x) => x.revealed && !x.ready).map((x) => `${x.t}: ${x.why}`),
    samples: s.length,
  };
}

describe('PE54 + R1-02 — Edge, pacote do itch.io, Slow 4G, Continuar frio', () => {
  it('PE54: o fundo dentro do grupo palco já está pronto na revelação', async (t) => {
    if (!browser) return t.skip();
    const r = await coldContinue('cap1.s100', 'cap1.s100/2');
    console.log('[pe54]', JSON.stringify(r));
    expect(r.revealMs).not.toBeNull();
    expect(r.revealedWithout).toBe(0);
    expect(r.revealMs as number).toBeLessThanOrEqual(TWO_CEILINGS_MS);
  }, 300_000);

  it('R1-02: a CG de 60 % já está pronta na revelação (dentro de 2 tetos)', async (t) => {
    if (!browser) return t.skip();
    const r = await coldContinue('cap1.s101', 'cap1.s101/1');
    console.log('[r102]', JSON.stringify(r));
    expect(r.revealMs).not.toBeNull();
    expect(r.revealedWithout).toBe(0);
    expect(r.revealMs as number).toBeLessThanOrEqual(TWO_CEILINGS_MS);
  }, 300_000);
});
