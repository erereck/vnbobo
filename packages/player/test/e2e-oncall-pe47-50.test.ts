// @vitest-environment node
/**
 * Depois da F8 — fechamento do plantão PE47–PE50 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção do itch.io"): as
 * DUAS trilhas juntas (LOAD ↔ PACKER) num site de verdade, no Microsoft Edge (Android emulado). Projeto SINTÉTICO: a
 * fixture `minimal` + o título desenhado de `f8-title-fixture.ts` (mais um botão "Capítulos") + o layout `fala` da
 * fixture `vn` + personagens `ana`/`beto` com retrato/poses de ruído + 3 capítulos × 2 seções × 18 slides com 10 PNG
 * de ruído cada (1.080 imagens) e um slide "galeria" no fim do `cap3` com imagens do `cap1` e do `cap2`. `vnbobo
 * build` (player montado deste código) → `itchZipDriver` (auto: o site passa de 1.000 arquivos) → o zip
 * DESCOMPACTADO e servido localmente SEM Range (portas 6290–6299).
 *
 * 1. o zip: ≤ 1.000 arquivos, `mediaPackIssues` = [], índice `sections` em todo pacote, `game/retained.json` =
 *    `{"files":[]}`, as poses citadas por fala AGRUPADAS e a pose sem fala solta;
 * 2. Continuar FRIO do título desenhado em Slow 4G com cache desligado: revelado ≤ teto (rede lenta) + o tempo de UM
 *    pacote (o maior do slide) + folga do pedaço; "Carregando…" ≤ 1 s e sem buraco até a revelação; toque DUPLO no
 *    Continuar e toques em outros botões = 0 ação (uma navegação só); 0 imagem visível pela metade, 0 miss;
 * 3. R1-06: atravessando as 6 seções, URLs `blob:` vivas ≤ as dos pacotes que citam a seção atual, a anterior e a
 *    seguinte (índice `sections`), revogadas > 0; voltar 2 seções e a "galeria": 0 miss, toda imagem completa;
 * 4. service worker: título → Capítulos → "Baixar capítulo" do `cap2` (os pacotes no cache = exatamente os do índice
 *    do `cap2`) → Começar → a fala do `beto` com o retrato por `blob:` → recarregar: 0 respostas 404 e 0 "Failed to
 *    load resource"; a fala da `ana` (cap1, frio, sem SW) com retrato e pose por `blob:`.
 * Medidas em `local/.cache/f8k/oncall-e2e.ndjson` (privado). Pulado sem o Edge.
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
import { mediaPackIssues, mediaPacksForSections, type BuildManifest } from '@vnbobo/format';
import { RUNTIME_CONFIG } from '@vnbobo/runtime';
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
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';

/** Portas do plantão PE47–PE50. */
const PORTS = [6290, 6291, 6292, 6293, 6294, 6295, 6296, 6297, 6298, 6299];
const CHAPTERS = ['cap1', 'cap2', 'cap3'] as const;
const SECTIONS = ['a', 'b'] as const;
const PER_SECTION = 18;
const PER_SLIDE = 10;
const SIDE = 96;
/** O slide frio do Continuar (meio da seção `cap3/b`) e a "galeria" (o último do `cap3`). */
const COLD = 'cap3.s25';
const GALLERY = 'cap3.s36';
const CHAPTERS_BTN = 'menu.s1/6';
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const MISS = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
const aid = (i: number): string => (0x0ca1100000000 + i).toString(16).padStart(16, '0');
const ICON_ANA = aid(90001);
const FELIZ = aid(90002);
const TRISTE = aid(90003); // só em `characters`: fica solta
/** O retrato-padrão do layout `fala` da fixture `vn` (também usado pela `demo` da `minimal`). */
const LAYOUT_PORTRAIT = 'b0bddbff73a4d537';
const ICON_BETO = aid(90004);

let browser: Browser | null = null;
let work = '';
let base = '';
let server: Server | null = null;
let packed: BuildManifest | null = null;
let zipFiles = 0;
let retained: string | null = null;
/** Seções na ordem (`"<cap>/<seção>"`) e os slides de cada uma. */
const sections: { key: string; slides: string[] }[] = [];
/** As imagens de cada slide (os objetos próprios). */
const imagesBySlide = new Map<string, string[]>();

function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[oncall-pe47-50] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8k');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'oncall-e2e.ndjson'),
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
  const id = 'oncall-pe47-50';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn/project.json'), 'utf8'));
  p.id = id;
  p.layouts = vn.layouts.filter((l: { id: string }) => l.id === 'fala');
  let s = 0x2545f491;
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
  for (const a of [ICON_ANA, FELIZ, TRISTE, ICON_BETO]) await addImage(a);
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
  const fala = (speaker: string, expression?: string) => ({
    layout: 'fala',
    line: { speaker, runs: [{ text: 'Fala sintética.' }], ...(expression ? { expression } : {}) },
  });
  let n = 0;
  const slideOf = (sid: string, imgs: string[], extra: Record<string, unknown> = {}) => {
    imagesBySlide.set(sid, imgs);
    return {
      id: sid,
      hidden: false,
      background: { type: 'solid', color: '#202830' },
      transition: { type: 'fade', ms: 300 },
      objects: imgs.map((a, k) => ({
        id: `${sid}/${k + 1}`,
        name: `Imagem ${k + 1}`,
        kind: 'image',
        x: 20 + (k % 5) * 180,
        y: 40 + Math.floor(k / 5) * 220,
        w: 160,
        h: 160,
        image: { asset: a },
      })),
      advance: { onClick: true, tapAnywhere: true },
      ...extra,
    };
  };
  for (const cap of CHAPTERS) {
    mkdirSync(join(dir, 'chapters', cap), { recursive: true });
    const secs = [];
    for (const [si, sec] of SECTIONS.entries()) {
      const list = [];
      const ids: string[] = [];
      for (let k = 1; k <= PER_SECTION; k++) {
        const sid = `${cap}.s${si * PER_SECTION + k}`;
        ids.push(sid);
        let imgs: string[];
        if (sid === GALLERY) {
          // a "galeria": imagens de um slide do cap1 e de um do cap2 (vários capítulos)
          imgs = [
            ...(imagesBySlide.get('cap1.s2') ?? []).slice(0, 5),
            ...(imagesBySlide.get('cap2.s20') ?? []).slice(0, 5),
          ];
        } else {
          imgs = [];
          for (let j = 0; j < PER_SLIDE; j++) {
            const a = aid(n++);
            await addImage(a);
            imgs.push(a);
          }
        }
        const extra =
          sid === 'cap1.s3'
            ? fala('ana', 'feliz')
            : sid === 'cap1.s4'
              ? fala('ana')
              : sid === 'cap2.s5'
                ? fala('beto')
                : {};
        list.push(slideOf(sid, imgs, extra));
      }
      writeFileSync(
        join(dir, 'chapters', cap, `${sec}.json`),
        JSON.stringify({ format: 'novelo/1', chapter: cap, section: sec, slides: list }),
      );
      secs.push({ id: sec, title: sec, file: `chapters/${cap}/${sec}.json`, slides: ids });
      sections.push({ key: `${cap}/${sec}`, slides: ids });
    }
    p.chapters.push({
      id: cap,
      title: `Capítulo ${cap.slice(3)}`,
      start: secs[0]?.slides[0],
      kind: 'story',
      onEnd: 'endShow',
      sections: secs,
    });
  }
  p.start = 'cap1.s1';
  withDesignedTitle(p);
  // o título sintético + um botão "Capítulos" (para o "Baixar capítulo")
  const menu = titleSection();
  const title = menu.slides[0] as unknown as { objects: Record<string, unknown>[]; choices?: { items: string[] } };
  const tmpl = title.objects[2] as Record<string, unknown>;
  title.objects.push({
    ...tmpl,
    id: CHAPTERS_BTN,
    name: 'Capítulos',
    x: 650,
    y: 230,
    w: 280,
    on: { click: [{ do: 'menu', menu: 'chapters' }] },
  });
  title.choices?.items.push(CHAPTERS_BTN);
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(menu));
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
  const r = z['game/retained.json'];
  retained = r ? Buffer.from(r).toString('utf8') : null;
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

/** Servidor estático SEM Range (sempre 200 com o arquivo inteiro), como o CDN do itch visto pelo `fetch` do player. */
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
  throw new Error('portas 6290–6299 ocupadas');
}

/** As imagens do slide `sid`: quantas, quantas não decodificam com tamanho > 1, quantas `blob:`, quantas miss. */
async function slideImages(
  page: Page,
  sid: string,
): Promise<{ n: number; bad: number; blob: number; miss: number; other: string[] }> {
  return page.evaluate(
    async ({ sid, miss }) => {
      const root = document.querySelector(`[data-nv-slide="${sid}"]`);
      const urls = [...(root?.querySelectorAll('img, svg image') ?? [])]
        .map((e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '')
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
        miss: urls.filter((u) => u.startsWith(miss)).length,
        other: urls.filter((u) => !u.startsWith('blob:')).map((u) => u.slice(0, 96)),
      };
    },
    { sid, miss: MISS },
  );
}

/** Os pacotes de mídia no cache do service worker (`media/packs/…`, relativos a `game/`). */
function cachedPacksOf(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const n of await caches.keys())
      for (const r of await (await caches.open(n)).keys())
        if (r.url.includes('/game/media/packs/')) out.push(new URL(r.url).pathname.split('/game/')[1] ?? '');
    return [...new Set(out)];
  });
}

async function tapToPlay(page: Page): Promise<void> {
  await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'tap' || window.__vnbobo?.slide(), undefined, {
    timeout: 120_000,
    polling: 50,
  });
  if (await page.evaluate(() => window.__vnbobo?.screen?.() === 'tap'))
    await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
}

async function tapTitle(page: Page, id: string): Promise<void> {
  const pt = await page.evaluate((x) => window.__vnbobo?.objectPoint?.(x) ?? null, id);
  if (!pt) throw new Error(`${id} sem ponto`);
  await page.touchscreen.tap(pt.x, pt.y);
}

const busyVisible = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const b = document.querySelector<HTMLElement>('.nvp-busy');
    return !!b && getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0;
  });

/** Amostrador por quadro do slide `sid`: imagens visíveis pela metade, miss, e o 1º quadro com todas completas. */
async function installSampler(page: Page, sid: string): Promise<void> {
  await page.evaluate(
    ({ sid, miss }) => {
      const w = window as unknown as { __oc: Record<string, number> };
      const t0 = performance.now();
      const s = { frames: 0, half: 0, missFrames: 0, allAt: -1, imgs: 0 };
      w.__oc = s;
      const step = (): void => {
        const root = document.querySelector<HTMLElement>(`[data-nv-slide="${sid}"]`);
        if (root && getComputedStyle(root).visibility !== 'hidden') {
          s.frames++;
          const imgs = [...root.querySelectorAll('img')];
          s.imgs = imgs.length;
          let done = imgs.length > 0;
          for (const im of imgs) {
            const op = parseFloat(getComputedStyle(im).opacity);
            if (op > 0 && !im.complete) s.half++;
            if (op > 0 && (im.getAttribute('src') ?? '') === miss) s.missFrames++;
            if (!(im.complete && im.naturalWidth > 1) || im.style.opacity !== '') done = false;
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

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-oncall-pe47-50-'));
  const t0 = performance.now();
  const site = await buildSynthetic(await buildPlayerOnce());
  const buildMs = Math.round(performance.now() - t0);
  const itchDir = join(work, 'itch');
  await itchUnzip(site, itchDir);
  rmSync(site, { recursive: true, force: true });
  const packs = Object.values(packed?.packs ?? {});
  record('zip', {
    buildMs,
    files: zipFiles,
    packs: packs.length,
    largest: Math.max(0, ...packs.map((x) => x.bytes)),
    loose: Object.values(packed?.images ?? {}).filter((b) => !b.pack).length,
  });
  base = await serve(itchDir);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

describe('Plantão PE47–PE50 no Edge: pacote do itch.io com > 1.000 imagens, 3 capítulos e personagens', () => {
  it('o zip: ≤ 1.000 arquivos, índice por seção, retained.json vazio, poses de fala agrupadas', (t) => {
    if (!browser || !packed) return t.skip();
    const pk = packed;
    expect(zipFiles).toBeLessThanOrEqual(1000);
    expect(mediaPackIssues(pk)).toEqual([]);
    const infos = Object.values(pk.packs ?? {});
    expect(infos.length).toBeGreaterThan(0);
    for (const info of infos) expect(info.sections?.length ?? 0).toBeGreaterThan(0);
    // um capítulo por pacote, fora os de várias seções/capítulos da "galeria"
    const multi = infos.filter((i) => new Set((i.sections ?? []).map((x) => x.split('/')[0])).size > 1).length;
    expect(retained).toBe('{"files":[]}');
    for (const a of [ICON_ANA, FELIZ, ICON_BETO]) expect(pk.images[a]?.pack, a).toBeTruthy();
    expect(pk.images[TRISTE]?.pack).toBeUndefined();
    record('zip-check', { packs: infos.length, multiChapterPacks: multi });
  });

  it('Continuar FRIO do título desenhado em Slow 4G: ≤ teto + 1 pacote; sinal ≤ 1 s; toque duplo = 0 ação; 0 pela metade', async (t) => {
    if (!browser || !packed) return t.skip();
    const pk = packed;
    const ctx = await androidContext(browser);
    try {
      // o save no slide frio (rede normal), depois uma página nova sem cache, em Slow 4G
      let page = await ctx.newPage();
      await page.goto(base);
      await waitReady(page);
      await tapToPlay(page);
      await waitSlide(page, TITLE, 60_000);
      await page.evaluate((sid) => window.__vnbobo?.goto(sid), COLD);
      await waitSlide(page, COLD, 60_000);
      await page.evaluate(async () => {
        await window.__vnbobo?.game?.()?.save('1');
      });
      await page.close();
      page = await ctx.newPage();
      const log = watchPage(page);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', SLOW);
      await page.goto(base);
      await tapToPlay(page);
      await waitSlide(page, TITLE, 120_000);
      await page.waitForTimeout(800);
      await page.evaluate(() => {
        const w = window as unknown as { __ev: string[] };
        w.__ev = [];
        window.__vnbobo?.game?.()?.on((e) => {
          const x = e as { type: string; active?: boolean; slide?: string };
          if (x.type === 'navigation') w.__ev.push(`navigation:${x.active}`);
          else if (x.type === 'slide') w.__ev.push(`slide:${x.slide}`);
          else if (x.type === 'saveLoaded' || x.type === 'menu' || x.type === 'loadFailed') w.__ev.push(x.type);
        });
      });
      await installSampler(page, COLD);
      const t0 = Date.now();
      await tapTitle(page, TITLE_BUTTONS.cont);
      await page.waitForTimeout(150);
      await tapTitle(page, TITLE_BUTTONS.cont).catch(() => undefined);
      const others = [TITLE_BUTTONS.newGame, TITLE_BUTTONS.load, CHAPTERS_BTN];
      let tapped = 0;
      const samples: { t: number; slide: string | null; busy: boolean }[] = [];
      while (Date.now() - t0 < 120_000) {
        const slide = await page.evaluate(() => window.__vnbobo?.slide() ?? null);
        samples.push({ t: Date.now() - t0, slide, busy: await busyVisible(page) });
        if (slide === COLD) break;
        const el = Date.now() - t0;
        if (tapped < others.length && el > 1500 + tapped * 1000) {
          await tapTitle(page, others[tapped] as string).catch(() => undefined);
          tapped++;
        }
        await page.waitForTimeout(100);
      }
      const reveal = samples.find((x) => x.slide === COLD)?.t ?? -1;
      const firstBusy = samples.find((x) => x.busy)?.t ?? -1;
      const gap = samples.filter((x) => firstBusy >= 0 && x.t >= firstBusy && x.slide !== COLD && !x.busy).length;
      await page.waitForFunction(() => (window as unknown as { __oc: { allAt: number } }).__oc.allAt >= 0, undefined, {
        timeout: 120_000,
        polling: 100,
      });
      await page.waitForTimeout(1500);
      const s = await page.evaluate(() => (window as unknown as { __oc: Record<string, number> }).__oc);
      const after = await page.evaluate(() => ({
        slide: window.__vnbobo?.slide() ?? null,
        screens: document.querySelectorAll('.nvp-screen').length,
        guard: !!document.querySelector('.nvp-entry-guard'),
        events: (window as unknown as { __ev: string[] }).__ev,
        conn: (navigator as { connection?: { effectiveType?: string } }).connection?.effectiveType ?? null,
      }));
      // o teto e o tempo de UM pacote (o maior dos que o slide frio cita) nesta rede
      const coldPacks = new Set(
        (imagesBySlide.get(COLD) ?? []).map((x) => pk.images[x]?.pack?.file).filter((x): x is string => !!x),
      );
      const largest = Math.max(0, ...[...coldPacks].map((f) => pk.packs?.[f]?.bytes ?? 0));
      const ceiling = Math.max(RUNTIME_CONFIG.readyTimeoutMs, RUNTIME_CONFIG.readyTimeoutSlowMs);
      const onePackMs = Math.round(2 * SLOW.latency + (largest / SLOW.downloadThroughput) * 1000);
      /** Folga do pedaço da seção e da leitura do save (antes de o `prepare` começar — fora do teto, de propósito). */
      const SLACK = 2000;
      const misses = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text)).length;
      const m = {
        reveal,
        bound: ceiling + onePackMs + SLACK,
        ceiling,
        onePackMs,
        largest,
        coldPacks: coldPacks.size,
        firstBusy,
        gap,
        tapped,
        ...s,
        misses,
        after,
        pageErrors: log.pageErrors.length,
      };
      record('continue-cold', m);
      expect(reveal).toBeGreaterThan(0);
      expect(reveal).toBeLessThanOrEqual(m.bound);
      expect(firstBusy).toBeGreaterThanOrEqual(0);
      expect(firstBusy).toBeLessThanOrEqual(1000);
      expect(gap).toBe(0);
      expect(tapped).toBe(3);
      // uma navegação só (o 2º toque no Continuar e os outros botões não agiram); nenhuma tela aberta; a guarda saiu
      expect(after.events.filter((e) => e === 'navigation:true')).toHaveLength(1);
      expect(after.events.filter((e) => e.startsWith('slide:'))).toEqual([`slide:${COLD}`]);
      expect(after.events).not.toContain('menu');
      expect(after.slide).toBe(COLD);
      expect(after.screens).toBe(0);
      expect(after.guard).toBe(false);
      expect(s.half).toBe(0);
      expect(s.missFrames).toBe(0);
      expect(s.allAt).toBeGreaterThan(0);
      expect(misses).toBe(0);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 600_000);

  it('R1-06: 6 seções — URLs vivas ≤ as dos pacotes da anterior/atual/seguinte, revogadas > 0; voltar e a galeria sem quebra', async (t) => {
    if (!browser || !packed) return t.skip();
    const pk = packed;
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      const log = watchPage(page);
      await page.addInitScript(() => {
        const w = window as unknown as { __urls: { created: Set<string>; revoked: Set<string> } };
        w.__urls = { created: new Set(), revoked: new Set() };
        const create = URL.createObjectURL.bind(URL);
        const revoke = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (b: Blob | MediaSource) => {
          const u = create(b);
          w.__urls.created.add(u);
          return u;
        };
        URL.revokeObjectURL = (u: string) => {
          w.__urls.revoked.add(u);
          revoke(u);
        };
      });
      await page.goto(base);
      await waitReady(page);
      await tapToPlay(page);
      await waitSlide(page, TITLE, 60_000);
      /** Arquivos agrupados nos pacotes cujo índice cita alguma das seções. */
      const limitOf = (keys: string[]): number => {
        const packs = new Set(mediaPacksForSections(pk, keys));
        return Object.values(pk.images).filter((b) => b.pack && packs.has(b.pack.file)).length;
      };
      const live = () =>
        page.evaluate(() => {
          const w = window as unknown as { __urls: { created: Set<string>; revoked: Set<string> } };
          return { live: w.__urls.created.size - w.__urls.revoked.size, revoked: w.__urls.revoked.size };
        });
      const per: { section: string; live: number; limit: number }[] = [];
      for (const [k, sec] of sections.entries()) {
        for (const sid of sec.slides) {
          if (sid === GALLERY) continue;
          await page.evaluate((x) => window.__vnbobo?.goto(x), sid);
          await waitSlide(page, sid, 60_000);
        }
        await page.waitForTimeout(400);
        const keys = [sections[k - 1]?.key, sec.key, sections[k + 1]?.key].filter((x): x is string => !!x);
        per.push({ section: sec.key, live: (await live()).live, limit: limitOf(keys) });
      }
      const end = await live();
      // voltar 2 seções (cap2/b) e a "galeria" (imagens do cap1 e do cap2)
      const check: { sid: string; n: number; bad: number; blob: number; miss: number; other: string[] }[] = [];
      for (const sid of [...(sections[3]?.slides.slice(0, 3) ?? []), GALLERY]) {
        await page.evaluate((x) => window.__vnbobo?.goto(x), sid);
        await waitSlide(page, sid, 60_000);
        await page.waitForFunction(
          (x) =>
            [...document.querySelectorAll(`[data-nv-slide="${x}"] img`)].every(
              (i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).style.opacity === '',
            ),
          sid,
          { timeout: 30_000, polling: 100 },
        );
        check.push({ sid, ...(await slideImages(page, sid)) });
      }
      const missWarnings = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text)).length;
      record('r106', { per, end, check, missWarnings, pageErrors: log.pageErrors.length });
      for (const p of per) expect(p.live, p.section).toBeLessThanOrEqual(p.limit);
      expect(end.revoked).toBeGreaterThan(0);
      for (const c of check) {
        expect(c.n, c.sid).toBe(PER_SLIDE);
        expect(c.bad, c.sid).toBe(0);
        expect(c.miss, c.sid).toBe(0);
        expect(c.blob, c.sid).toBe(PER_SLIDE);
      }
      expect(missWarnings).toBe(0);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 600_000);

  it('fala fria (?slide=) → retrato e pose da personagem pelo pacote (blob:), 0 miss', async (t) => {
    if (!browser || !packed) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      const log = watchPage(page);
      await page.goto(`${base}?slide=cap1.s3`);
      await tapToPlay(page);
      await waitSlide(page, 'cap1.s3', 60_000);
      await page.waitForTimeout(1500);
      const st = await slideImages(page, 'cap1.s3');
      const missWarnings = log.console.filter((c) => /imagem de pacote pedida antes de pronta/.test(c.text)).length;
      record('sprites', { slide: st, missWarnings });
      // as 10 imagens do slide + o retrato/pose da personagem (o layout de fala monta dentro do slide), TODAS do pacote
      expect(st.n).toBeGreaterThan(PER_SLIDE);
      // fora do pacote só o retrato-padrão do layout de fala (o do outro lado; compartilhado com a `demo`: solto
      // como "compartilhada")
      expect(st.blob).toBeGreaterThanOrEqual(st.n - 1);
      expect(st.other.every((u) => u.includes(`/media/${LAYOUT_PORTRAIT}.`))).toBe(true);
      expect(st.bad).toBe(0);
      expect(st.miss).toBe(0);
      expect(missWarnings).toBe(0);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 300_000);

  it('service worker: Baixar capítulo do cap2 = só os pacotes do cap2; fala com retrato por blob:; 0 404 e 0 "Failed to load resource"', async (t) => {
    if (!browser || !packed) return t.skip();
    const pk = packed;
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
      const notFound: string[] = [];
      page.on('response', (r) => {
        if (r.status() === 404) notFound.push(new URL(r.url()).pathname);
      });
      await page.goto(`${base}?sw=1&seed=oc5`);
      await waitReady(page);
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
      await tapToPlay(page);
      await waitSlide(page, TITLE, 60_000);
      await page.waitForTimeout(600);
      await page.waitForTimeout(1500);
      const before = await cachedPacksOf(page);
      await tapTitle(page, CHAPTERS_BTN);
      await page.waitForSelector('[data-nv-action="offline-download-cap2"]', { timeout: 30_000 });
      await page.locator('[data-nv-action="offline-download-cap2"]').first().scrollIntoViewIfNeeded();
      await tapSelector(page, '[data-nv-action="offline-download-cap2"]');
      // o 1º toque pergunta o tamanho (sem estimativa lembrada); com ela, baixa direto
      await page
        .waitForFunction(
          () =>
            !!document.querySelector('[data-nv-action="offline-confirm-cap2"]') ||
            [...document.querySelectorAll('.nvp-offline-status')].some((e) =>
              (e.textContent ?? '').startsWith('Baixado'),
            ),
          undefined,
          { timeout: 120_000 },
        )
        .catch(async (e: unknown) => {
          const dbg = await page.evaluate(() => ({
            screen: window.__vnbobo?.screen?.() ?? null,
            slide: window.__vnbobo?.slide() ?? null,
            actions: [...document.querySelectorAll('[data-nv-action]')].map((x) => x.getAttribute('data-nv-action')),
            status: [...document.querySelectorAll('.nvp-offline-status')].map((x) => x.textContent),
            errors: (window.__vnbobo?.errors() ?? []).slice(-6),
          }));
          console.log(`[oncall-pe47-50] download-debug ${JSON.stringify(dbg)}`);
          throw e;
        });
      if (await page.$('[data-nv-action="offline-confirm-cap2"]'))
        await tapSelector(page, '[data-nv-action="offline-confirm-cap2"]');
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('.nvp-offline-status')].some((e) =>
            (e.textContent ?? '').startsWith('Baixado'),
          ),
        undefined,
        { timeout: 180_000 },
      );
      const after = await cachedPacksOf(page);
      // o que o DOWNLOAD trouxe (antes dele, a pré-carga do título já pode ter guardado o 1º pacote do Novo jogo)
      const cachedPacks = after.filter((p) => !before.includes(p));
      const want = mediaPacksForSections(pk, ['cap2/a', 'cap2/b']);
      await page.waitForTimeout(1500);
      await tapSelector(page, '[data-nv-action="chapter-start-cap2"]');
      await waitSlide(page, 'cap2.s1', 60_000);
      for (const next of ['cap2.s2', 'cap2.s3', 'cap2.s4', 'cap2.s5']) {
        await page.waitForTimeout(500);
        await page.evaluate((sid) => window.__vnbobo?.goto(sid), next);
        await waitSlide(page, next, 30_000);
      }
      await page.waitForTimeout(1200);
      const fala = await slideImages(page, 'cap2.s5');
      await page.reload();
      await waitReady(page);
      await tapToPlay(page);
      await waitSlide(page, TITLE, 60_000);
      await page.waitForTimeout(2000);
      const failedToLoad = log.console.filter((c) => /Failed to load resource/i.test(c.text)).map((c) => c.text);
      const m = {
        cachedPacks: cachedPacks.length,
        cachedBefore: before,
        want: want.length,
        foreign: cachedPacks.filter((p) => !want.includes(p)),
        missing: want.filter((p) => !cachedPacks.includes(p)),
        fala,
        notFound,
        failedToLoad,
        pageErrors: log.pageErrors.length,
      };
      record('sw-download-cap2', m);
      expect(m.foreign).toEqual([]);
      expect(m.missing).toEqual([]);
      // a fala do beto: as 10 imagens + o retrato, todas do pacote (do cache do SW)
      expect(fala.n).toBeGreaterThan(PER_SLIDE);
      expect(fala.blob).toBeGreaterThanOrEqual(fala.n - 1);
      expect(fala.other.every((u) => u.includes(`/media/${LAYOUT_PORTRAIT}.`))).toBe(true);
      expect(fala.bad).toBe(0);
      expect(fala.miss).toBe(0);
      expect(notFound).toEqual([]);
      expect(failedToLoad).toEqual([]);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 600_000);
});
