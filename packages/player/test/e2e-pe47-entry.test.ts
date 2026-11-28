// @vitest-environment node
/**
 * Depois da F8 (PE47 + R1-06, trilha LOAD) — no Microsoft Edge (Android emulado), o pacote do itch.io com imagens
 * AGRUPADAS × o site solto. Projeto SINTÉTICO (o repro do S0): a fixture `minimal` + o título desenhado de
 * `f8-title-fixture.ts` + `cap1` (2 seções, 40 slides, 36 PNG de ruído 400×400, um por slide) + `cap2` (4 seções de 5
 * slides com uma imagem cada). O slide frio `cap1.s36` cita 8 imagens de 8 slides diferentes (8 pacotes). Mede:
 * - Slow 4G (CDP 562,5 ms / 180.000 B/s), cache desligado: do toque ao slide revelado no `?slide=` e no Continuar do
 *   título desenhado (com pacotes ≤ solto + 3,5 s); depois da revelação, quadro a quadro, nenhuma imagem visível pela
 *   metade, 0 misses, toda imagem completa no fim e o fim de todas;
 * - o "Carregando…" visível ≤ 1 s depois do toque e até a revelação (Continuar do título desenhado e Carregar → slot);
 *   3 toques em outros botões do título durante a entrada = 0 ação; a entrada que falha sem rede libera a tela;
 * - rede normal: `timing.totalMs` de 20 entradas aquecidas (p50/p95, registrados para o antes × depois);
 * - R1-06: atravessando 6 seções, URLs `blob:` vivas ≤ as dos pacotes da seção atual + a anterior, revogadas > 0;
 *   voltar 2 seções e o slide "galeria" (o frio, com imagens de muitas seções): 0 misses, toda imagem completa.
 * Com `PE47_PLAYER_DIST` (um player montado de antes) só REGISTRA (o "antes"). Portas 6210–6219. Pulado sem o Edge.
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
import type { BuildManifest } from '@vnbobo/format';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import { MISS_IMAGE_URL } from '../src/media-packs.ts';

const PORT_ITCH = 6210;
const PORT_LOOSE = 6211;
const SIDE = 400;
const COLD = 'cap1.s36';
const COLD_IMGS = [0, 4, 8, 12, 16, 20, 24, 28];
// PE52 (VIEW, f8l): a URL do miss vem da loja (o PNG mudou de azul para transparente)
const MISS = MISS_IMAGE_URL;
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const BASELINE = process.env['PE47_PLAYER_DIST'] ?? '';

let browser: Browser | null = null;
let work = '';
let looseDir = '';
let itchDir = '';
let servers: Server[] = [];
let packed: BuildManifest | null = null;
/** Seção → slides (na ordem), para o R1-06. */
const sections: { key: string; slides: string[] }[] = [];
/** Slide → assets de imagem. */
const slideImages = new Map<string, string[]>();

const aid = (i: number): string => (0xf8c470000000 + i).toString(16).padStart(16, '0');

async function buildSynthetic(playerDist: string): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const paths = vnboboPaths(work);
  const id = 'pe47-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  p.id = id;
  let seed = 0x1b873593;
  const raw = Buffer.alloc(SIDE * SIDE * 3);
  const N = 56;
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < raw.length; k++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      raw[k] = seed & 0xff;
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
  const slide = (sid: string, imgs: number[]) => {
    slideImages.set(sid, imgs.map(aid));
    return {
      id: sid,
      hidden: false,
      background: { type: 'solid', color: '#202830' },
      transition: { type: 'fade', ms: 300 },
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
  };
  const chapter = (cap: string, title: string, secs: { id: string; slides: ReturnType<typeof slide>[] }[]) => {
    mkdirSync(join(dir, 'chapters', cap), { recursive: true });
    for (const s of secs) {
      writeFileSync(
        join(dir, 'chapters', cap, `${s.id}.json`),
        JSON.stringify({ format: 'novelo/1', chapter: cap, section: s.id, slides: s.slides }),
      );
      sections.push({ key: `${cap}/${s.id}`, slides: s.slides.map((x) => x.id) });
    }
    p.chapters.push({
      id: cap,
      title,
      start: secs[0]?.slides[0]?.id,
      kind: 'story',
      onEnd: 'endShow',
      sections: secs.map((s) => ({
        id: s.id,
        title: s.id,
        file: `chapters/${cap}/${s.id}.json`,
        slides: s.slides.map((x) => x.id),
      })),
    });
  };
  const cap1 = Array.from({ length: 40 }, (_, k) =>
    slide(`cap1.s${k}`, `cap1.s${k}` === COLD ? COLD_IMGS : k < 36 ? [k] : []),
  );
  chapter('cap1', 'Capítulo 1', [
    { id: 'a', slides: cap1.slice(0, 20) },
    { id: 'b', slides: cap1.slice(20) },
  ]);
  chapter(
    'cap2',
    'Capítulo 2',
    ['a', 'b', 'c', 'd'].map((sec, si) => ({
      id: sec,
      slides: Array.from({ length: 5 }, (_, k) => slide(`cap2.s${si * 5 + k}`, [36 + si * 5 + k])),
    })),
  );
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
  }).catch((e: unknown) => {
    throw new Error(`${(e as Error).message}: ${JSON.stringify((e as { issues?: unknown }).issues)}`);
  });
  return r.outDir;
}

/**
 * O site com pacotes do REPRO do S0, montado aqui (independente do planejador do deploy, que a trilha PACKER muda): uma
 * cópia do site solto em que as imagens de todos os slides (`cap1` e `cap2`) vão, na ordem, para pacotes de
 * `PER_PACK` imagens (`media/packs/<n>.<hash8>.bin`, o formato `vnbobo-media-packs/1` do PE43: concatenação crua,
 * `BuiltFile.pack`, `BuildManifest.packs`) e saem do disco. O slide frio cita 8 imagens de 8 pacotes.
 */
const PER_PACK = 4;
async function packedSite(siteDir: string, out: string): Promise<void> {
  const { createHash } = await import('node:crypto');
  cpSync(siteDir, out, { recursive: true });
  const game = join(out, 'game');
  const m = JSON.parse(readFileSync(join(game, 'build.json'), 'utf8')) as BuildManifest;
  const packs: NonNullable<BuildManifest['packs']> = {};
  for (let first = 0; first < 56; first += PER_PACK) {
    const parts: Buffer[] = [];
    const members: { key: string; offset: number }[] = [];
    let offset = 0;
    for (let i = first; i < Math.min(56, first + PER_PACK); i++) {
      const key = aid(i);
      const b = m.images[key];
      if (!b) continue;
      const bytes = readFileSync(join(game, b.file));
      members.push({ key, offset });
      parts.push(bytes);
      offset += bytes.length;
      rmSync(join(game, b.file), { force: true });
    }
    const all = Buffer.concat(parts);
    const sha = createHash('sha256').update(all).digest('hex');
    const path = `media/packs/${first / PER_PACK + 1}.${sha.slice(0, 8)}.bin`;
    mkdirSync(join(game, 'media', 'packs'), { recursive: true });
    writeFileSync(join(game, path), all);
    packs[path] = { bytes: all.length, sha256: sha };
    for (const { key, offset: o } of members) (m.images[key] as { pack?: unknown }).pack = { file: path, offset: o };
  }
  m.packs = packs;
  writeFileSync(join(game, 'build.json'), JSON.stringify(m));
  packed = m;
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

/** Medidas (linha JSON) em `local/.cache/f8k/pe47-e2e.ndjson` — privado, fora do git; nada sem `local/`. */
function record(kind: string, data: Record<string, unknown>): void {
  const tag = BASELINE ? 'antes' : 'depois';
  console.log(`[pe47] ${tag} ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const d = join(REPO_ROOT, 'local', '.cache', 'f8k');
  mkdirSync(d, { recursive: true });
  writeFileSync(
    join(d, 'pe47-e2e.ndjson'),
    `${JSON.stringify({ tag, kind, at: new Date().toISOString(), ...data })}\n`,
    {
      flag: 'a',
    },
  );
}

/** URLs de objeto criadas/revogadas (antes de carregar a página). */
async function trackObjectUrls(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __pe47: { created: Set<string>; revoked: Set<string> } };
    w.__pe47 = { created: new Set(), revoked: new Set() };
    const create = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b: Blob | MediaSource) => {
      const u = create(b);
      w.__pe47.created.add(u);
      return u;
    };
    URL.revokeObjectURL = (u: string) => {
      w.__pe47.revoked.add(u);
      revoke(u);
    };
  });
}

/**
 * Amostrador quadro a quadro (rAF) do slide `sid`, instalado na página: em cada quadro com o slide visível, conta as
 * imagens VISÍVEIS (opacidade > 0) que não estão completas (pela metade), as que mostram o PNG do miss, e guarda o 1º
 * quadro em que todas estão completas (`naturalWidth > 1`) e com a opacidade final (o esmaecer acabou).
 */
async function installSampler(page: Page, sid: string): Promise<void> {
  await page.evaluate(
    ({ sid, miss }) => {
      const w = window as unknown as { __pe47s: Record<string, unknown> };
      const t0 = performance.now();
      const s = { frames: 0, half: 0, missFrames: 0, revealAt: -1, allAt: -1, imgs: 0 };
      w.__pe47s = s;
      const step = (): void => {
        const root = document.querySelector<HTMLElement>(`[data-nv-slide="${sid}"]`);
        if (root && getComputedStyle(root).visibility !== 'hidden') {
          if (s.revealAt < 0) s.revealAt = performance.now() - t0;
          s.frames++;
          const imgs = [...root.querySelectorAll('img')];
          s.imgs = imgs.length;
          let done = imgs.length > 0;
          for (const im of imgs) {
            const op = parseFloat(getComputedStyle(im).opacity);
            const src = im.getAttribute('src') ?? '';
            const complete = im.complete && im.naturalWidth > 1;
            if (op > 0 && !im.complete) s.half++;
            if (op > 0 && src === miss) s.missFrames++;
            if (!complete || im.style.opacity !== '') done = false;
          }
          if (done && s.allAt < 0) s.allAt = performance.now() - t0;
        }
        if (s.allAt < 0 && performance.now() - t0 < 120_000) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    },
    { sid, miss: MISS },
  );
}

async function sampler(
  page: Page,
): Promise<{ frames: number; half: number; missFrames: number; revealAt: number; allAt: number; imgs: number }> {
  return page.evaluate(() => (window as unknown as { __pe47s: never }).__pe47s);
}

async function slowPage(ctx: BrowserContext, page: Page): Promise<CDPSession> {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp.send('Network.emulateNetworkConditions', SLOW);
  return cdp;
}

async function tapToPlay(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'tap' || window.__vnbobo?.slide(), undefined, {
    timeout: 120_000,
    polling: 50,
  });
  if (await page.evaluate(() => window.__vnbobo?.screen?.() === 'tap'))
    await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
}

/** O "Carregando…" está VISÍVEL agora? */
const busyVisible = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('.nvp-busy');
    return !!b && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0;
  });

const quantile = (xs: number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] ?? NaN;
};

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-pe47-e2e-'));
  const playerDir = BASELINE || (await buildPlayerOnce());
  looseDir = await buildSynthetic(playerDir);
  itchDir = join(work, 'itch');
  await packedSite(looseDir, itchDir);
  const coldPacks = new Set(COLD_IMGS.map((i) => packed?.images[aid(i)]?.pack?.file).filter(Boolean));
  record('site', {
    packs: Object.keys(packed?.packs ?? {}).length,
    coldPacks: coldPacks.size,
    coldPackBytes: [...coldPacks].reduce((a, f) => a + (packed?.packs?.[f as string]?.bytes ?? 0), 0),
    coldLooseBytes: COLD_IMGS.reduce((a, i) => a + (packed?.images[aid(i)]?.bytes ?? 0), 0),
  });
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
let looseGotoMs = 0;
let looseContinueMs = 0;

/** `?slide=` frio em Slow 4G: do "Toque para jogar" ao slide revelado + o amostrador. */
async function coldGoto(base: string) {
  const ctx = await androidContext(browser as Browser);
  const page = await ctx.newPage();
  const log = watchPage(page);
  await slowPage(ctx, page);
  await page.goto(`${base}?slide=${COLD}`);
  await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'tap', undefined, { timeout: 120_000, polling: 50 });
  await installSampler(page, COLD);
  const t0 = Date.now();
  await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
  await waitSlide(page, COLD, 120_000);
  const revealMs = Date.now() - t0;
  await page.waitForFunction(
    () => (window as unknown as { __pe47s: { allAt: number } }).__pe47s.allAt >= 0,
    undefined,
    {
      timeout: 120_000,
      polling: 100,
    },
  );
  const s = await sampler(page);
  const misses = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text)).length;
  // o fim das imagens contado do toque (o amostrador começou um pouco antes)
  const out = {
    revealMs,
    endImagesMs: Math.round(s.allAt - (s.revealAt - revealMs)),
    ...s,
    misses,
    pageErrors: log.pageErrors.length,
  };
  await ctx.close();
  return out;
}

/** Grava um save no slide frio (rede normal) e devolve o contexto com ele (a página em branco). */
async function withSaveAtCold(base: string): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await androidContext(browser as Browser);
  const page = await ctx.newPage();
  await page.goto(base);
  await waitReady(page);
  await tapToPlay(page);
  await waitSlide(page, TITLE, 60_000);
  await page.evaluate((sid) => window.__vnbobo?.goto(sid), COLD);
  await waitSlide(page, COLD, 60_000);
  await page.evaluate(async () => {
    await window.__vnbobo?.game?.()?.save('1');
  });
  await page.goto('about:blank');
  return { ctx, page };
}

/** Abre o título desenhado em Slow 4G (sem cache) e espera o Continuar. */
async function slowTitle(base: string, ctx: BrowserContext, page: Page): Promise<CDPSession> {
  const cdp = await slowPage(ctx, page);
  await page.goto(base);
  await tapToPlay(page);
  await waitSlide(page, TITLE, 120_000);
  await page.waitForTimeout(800);
  return cdp;
}

/** Amostra (a cada ~100 ms) o "Carregando…" e o slide até o `until` valer. */
async function watchEntry(page: Page, t0: number, until: string, extraTaps?: (elapsed: number) => Promise<void>) {
  const samples: { t: number; slide: string | null; busy: boolean }[] = [];
  while (Date.now() - t0 < 120_000) {
    const slide = await page.evaluate(() => window.__vnbobo?.slide() ?? null);
    const busy = await busyVisible(page);
    samples.push({ t: Date.now() - t0, slide, busy });
    if (slide === until) break;
    if (extraTaps) await extraTaps(Date.now() - t0);
    await page.waitForTimeout(100);
  }
  const reveal = samples.find((x) => x.slide === until)?.t ?? -1;
  const firstBusy = samples.find((x) => x.busy)?.t ?? -1;
  // do 1º "Carregando…" até a revelação, sem buraco
  const gap = samples.filter((x) => firstBusy >= 0 && x.t >= firstBusy && x.slide !== until && !x.busy).length;
  return { reveal, firstBusy, gap, slides: [...new Set(samples.map((x) => x.slide))] };
}

describe('PE47 no Edge: a entrada fria com pacotes dentro do teto', () => {
  it('?slide= frio em Slow 4G: com pacotes ≤ solto + 3,5 s; 0 imagem pela metade, 0 miss, todas completas', async (t) => {
    if (!browser || !packed) return t.skip();
    const loose = await coldGoto(looseBase);
    looseGotoMs = loose.revealMs;
    const itch = await coldGoto(itchBase);
    record('goto', { loose, itch });
    if (BASELINE) return;
    expect(itch.revealMs).toBeLessThanOrEqual(loose.revealMs + 3500);
    expect(itch.half).toBe(0);
    expect(itch.missFrames).toBe(0);
    expect(itch.misses).toBe(0);
    expect(itch.allAt).toBeGreaterThan(0);
    expect(itch.imgs).toBe(COLD_IMGS.length);
    expect(itch.pageErrors).toBe(0);
  }, 600_000);

  it('Continuar do título desenhado em Slow 4G: ≤ solto + 3,5 s; "Carregando…" ≤ 1 s até a revelação; 3 toques = 0 ação', async (t) => {
    if (!browser || !packed) return t.skip();
    const run = async (base: string, taps: boolean) => {
      const { ctx, page } = await withSaveAtCold(base);
      const log = watchPage(page);
      await slowTitle(base, ctx, page);
      await installSampler(page, COLD);
      const pt = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.cont);
      if (!pt) throw new Error('Continuar sem ponto');
      const others = [TITLE_BUTTONS.newGame, TITLE_BUTTONS.load, TITLE_BUTTONS.backlog];
      const tapped: string[] = [];
      const t0 = Date.now();
      await page.touchscreen.tap(pt.x, pt.y);
      const w = await watchEntry(page, t0, COLD, async (el) => {
        // 3 toques em OUTROS botões do título durante a entrada (aos ~1,5 s, 2,5 s e 3,5 s)
        const next = others[tapped.length];
        if (taps && next && el > 1500 + tapped.length * 1000) {
          const q = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, next);
          if (q) await page.touchscreen.tap(q.x, q.y);
          tapped.push(next);
        }
      });
      await page.waitForFunction(
        () => (window as unknown as { __pe47s: { allAt: number } }).__pe47s.allAt >= 0,
        undefined,
        {
          timeout: 120_000,
          polling: 100,
        },
      );
      await page.waitForTimeout(1500);
      const s = await sampler(page);
      const after = await page.evaluate(() => ({
        slide: window.__vnbobo?.slide() ?? null,
        screens: document.querySelectorAll('.nvp-screen').length,
        guard: !!document.querySelector('.nvp-entry-guard'),
      }));
      const misses = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text)).length;
      await ctx.close();
      return { ...w, tapped: tapped.length, after, half: s.half, missFrames: s.missFrames, allAt: s.allAt, misses };
    };
    const loose = await run(looseBase, false);
    looseContinueMs = loose.reveal;
    const itch = await run(itchBase, true);
    record('continue', { loose, itch });
    if (BASELINE) return;
    expect(itch.reveal).toBeLessThanOrEqual(loose.reveal + 3500);
    expect(itch.firstBusy).toBeGreaterThanOrEqual(0);
    expect(itch.firstBusy).toBeLessThanOrEqual(1000);
    expect(itch.gap).toBe(0);
    expect(itch.tapped).toBe(3);
    // 0 ação: o slide final é o do save, nenhuma tela aberta, nenhum outro slide no caminho, a guarda saiu
    expect(itch.slides).toEqual([TITLE, COLD]);
    expect(itch.after).toEqual({ slide: COLD, screens: 0, guard: false });
    expect(itch.half).toBe(0);
    expect(itch.missFrames).toBe(0);
    expect(itch.misses).toBe(0);
  }, 600_000);

  it('Carregar (slot) do título desenhado em Slow 4G: "Carregando…" ≤ 1 s e até a revelação', async (t) => {
    if (!browser || !packed) return t.skip();
    const { ctx, page } = await withSaveAtCold(itchBase);
    await slowTitle(itchBase, ctx, page);
    const pt = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.load);
    if (!pt) throw new Error('Carregar sem ponto');
    await page.touchscreen.tap(pt.x, pt.y);
    await page.waitForSelector('[data-nv-action="slot-1"]', { timeout: 30_000 });
    const box = await page.locator('[data-nv-action="slot-1"]').first().boundingBox();
    if (!box) throw new Error('slot sem caixa');
    const t0 = Date.now();
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    const w = await watchEntry(page, t0, COLD);
    record('load-slot', w);
    await ctx.close();
    if (BASELINE) return;
    expect(w.reveal).toBeGreaterThan(0);
    expect(w.firstBusy).toBeGreaterThanOrEqual(0);
    expect(w.firstBusy).toBeLessThanOrEqual(1000);
    expect(w.gap).toBe(0);
  }, 600_000);

  it('a entrada que falha sem rede libera o título: o toque seguinte funciona', async (t) => {
    if (!browser || !packed) return t.skip();
    const { ctx, page } = await withSaveAtCold(itchBase);
    const cdp = await slowTitle(itchBase, ctx, page);
    await cdp.send('Network.emulateNetworkConditions', { ...SLOW, offline: true });
    // os eventos do jogo (diagnóstico registrado)
    await page.evaluate(() => {
      const w = window as unknown as { __ev: string[] };
      w.__ev = [];
      window.__vnbobo?.game?.()?.on((e) => {
        const x = e as { type: string; active?: boolean };
        w.__ev.push(x.active === undefined ? x.type : `${x.type}:${x.active}`);
      });
    });
    const pt = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.cont);
    if (!pt) throw new Error('Continuar sem ponto');
    await page.touchscreen.tap(pt.x, pt.y);
    // durante a entrada: a guarda está lá; a falha chega (o pedaço/pacote não vem): a guarda sai
    const guardDuring = await page
      .waitForSelector('.nvp-entry-guard', { state: 'attached', timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    await page.waitForFunction(() => (window as unknown as { __ev: string[] }).__ev.includes('loadFailed'), undefined, {
      timeout: 60_000,
      polling: 100,
    });
    await page.waitForFunction(() => !document.querySelector('.nvp-entry-guard'), undefined, {
      timeout: 60_000,
      polling: 100,
    });
    await page.waitForTimeout(500);
    const stillTitle = await page.evaluate(() => window.__vnbobo?.slide() ?? null);
    // o aviso da falha (a mensagem do runtime, se houver) sai com um toque no botão dele — o toque funciona
    const dialog = await page.evaluate(() => {
      const d = document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
      return d ? (d.innerText ?? '').replace(/s+/g, ' ').slice(0, 120) : null;
    });
    if (dialog !== null) {
      const b = await page.locator('[role="dialog"] button, [role="alertdialog"] button').first().boundingBox();
      if (b) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      await page.waitForTimeout(500);
    }
    // o toque seguinte (Carregar) abre a tela
    const q = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.load);
    const atTap = q
      ? await page.evaluate(({ x, y }) => {
          const el = document.elementFromPoint(x, y);
          const path: string[] = [];
          for (let e: Element | null = el; e && path.length < 4; e = e.parentElement)
            path.push(`${e.tagName}.${e.className}`);
          return path.join(' < ');
        }, q)
      : null;
    if (q) await page.touchscreen.tap(q.x, q.y);
    const opened = await page
      .waitForSelector('[data-nv-action="slot-1"]', { timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    const diag = await page.evaluate(() => ({
      screen: window.__vnbobo?.screen?.() ?? null,
      paused: window.__vnbobo?.game?.()?.paused ?? null,
      screens: [...document.querySelectorAll('.nvp-screen')].map((e) => e.className),
      errors: (window.__vnbobo?.errors() ?? []).slice(-6),
      events: (window as unknown as { __ev: string[] }).__ev.filter((x) => x !== 'log'),
    }));
    record('offline', { guardDuring, stillTitle, atTap, dialog, opened, tapped: !!q, ...diag });
    await ctx.close();
    if (BASELINE) return;
    expect(guardDuring).toBe(true);
    expect(stillTitle).toBe(TITLE);
    expect(opened).toBe(true);
  }, 300_000);

  it('rede normal: timing.totalMs de 20 entradas aquecidas (p50/p95 registrados)', async (t) => {
    if (!browser || !packed) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    await page.goto(itchBase);
    await waitReady(page);
    await tapToPlay(page);
    await waitSlide(page, TITLE, 60_000);
    const pair = ['cap1.s10', 'cap1.s11'];
    for (const sid of pair) {
      await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
      await waitSlide(page, sid, 60_000);
    }
    const before = await page.evaluate(() => window.__vnbobo?.timings?.().length ?? 0);
    for (let i = 0; i < 20; i++) {
      const sid = pair[i % 2] as string;
      await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
      await waitSlide(page, sid, 60_000);
      await page.waitForTimeout(50);
    }
    const totals = await page.evaluate(
      (n) => (window.__vnbobo?.timings?.() ?? []).slice(n).map((x) => x.timing.totalMs),
      before,
    );
    const r = { n: totals.length, p50: quantile(totals, 0.5), p95: quantile(totals, 0.95) };
    record('warm', r);
    await ctx.close();
    expect(r.n).toBeGreaterThanOrEqual(20);
  }, 300_000);

  it('R1-06: 6 seções — URLs vivas ≤ as da atual + anterior, revogadas > 0; voltar 2 seções e a "galeria": 0 misses', async (t) => {
    if (!browser || !packed || BASELINE) return t.skip();
    const pk = packed;
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await trackObjectUrls(page);
    await page.goto(itchBase);
    await waitReady(page);
    await tapToPlay(page);
    await waitSlide(page, TITLE, 60_000);
    /** URLs (arquivos agrupados) dos pacotes que as seções citam. */
    const urlsOf = (keys: string[], extra: string[] = []): number => {
      const packs = new Set<string>();
      for (const sid of [...keys.flatMap((k) => sections.find((s) => s.key === k)?.slides ?? []), ...extra])
        for (const a of slideImages.get(sid) ?? []) {
          const f = pk.images[a]?.pack?.file;
          if (f) packs.add(f);
        }
      return new Set(
        Object.values(pk.images)
          .filter((b) => b.pack && packs.has(b.pack.file))
          .map((b) => b.file),
      ).size;
    };
    const live = () =>
      page.evaluate(() => {
        const w = window as unknown as { __pe47: { created: Set<string>; revoked: Set<string> } };
        return { live: w.__pe47.created.size - w.__pe47.revoked.size, revoked: w.__pe47.revoked.size };
      });
    const per: { section: string; live: number; limit: number }[] = [];
    let prev: string | null = null;
    /** Os pacotes da pré-carga: os 3 slides seguintes na sequência (`preload.slidesAhead` padrão = 3). */
    const ahead = (key: string): string[] => {
      const k = sections.findIndex((x) => x.key === key);
      const nextSec = sections[k + 1];
      return nextSec && nextSec.key.split('/')[0] === key.split('/')[0] ? nextSec.slides.slice(0, 3) : [];
    };
    for (const sec of sections) {
      for (const sid of sec.slides) {
        await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
        await waitSlide(page, sid, 60_000);
      }
      await page.waitForTimeout(300);
      const l = await live();
      per.push({ section: sec.key, live: l.live, limit: urlsOf(prev ? [prev, sec.key] : [sec.key], ahead(sec.key)) });
      prev = sec.key;
    }
    const end = await live();
    // voltar 2 seções (cap2/b) e a "galeria" (o slide frio: imagens de 8 slides, das duas seções do cap1)
    const back = sections[sections.length - 3] as { slides: string[] };
    const check: { sid: string; n: number; bad: number; miss: number }[] = [];
    for (const sid of [...back.slides, COLD]) {
      await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
      await waitSlide(page, sid, 60_000);
      await page.waitForFunction(
        () => [...document.querySelectorAll('[data-nv-slide] img')].every((i) => (i as HTMLImageElement).complete),
        undefined,
        { timeout: 30_000, polling: 100 },
      );
      check.push(
        await page.evaluate(
          ({ s, miss }) => {
            const imgs = [...document.querySelectorAll<HTMLImageElement>(`[data-nv-slide="${s}"] img`)];
            return {
              sid: s,
              n: imgs.length,
              bad: imgs.filter((i) => !(i.naturalWidth > 1)).length,
              miss: imgs.filter((i) => (i.getAttribute('src') ?? '').startsWith(miss)).length,
            };
          },
          { s: sid, miss: MISS.slice(0, 60) },
        ),
      );
    }
    const missWarnings = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text)).length;
    record('r106', { per, end, check, missWarnings, pageErrors: log.pageErrors.length });
    await ctx.close();
    for (const p of per) expect(p.live, p.section).toBeLessThanOrEqual(p.limit);
    expect(end.revoked).toBeGreaterThan(0);
    for (const c of check) {
      expect(c.n, c.sid).toBeGreaterThan(0);
      expect(c.bad, c.sid).toBe(0);
      expect(c.miss, c.sid).toBe(0);
    }
    expect(missWarnings).toBe(0);
    expect(log.pageErrors).toEqual([]);
  }, 600_000);
});
