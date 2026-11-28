// @vitest-environment node
/**
 * Depois da F8 — fechamento do plantão PE55 + R1-04 + pendência do efeito de entrada (`docs/CONTRATO_MUDANCAS.md`,
 * "Pedido da adoção da dcde9df (PE55)") de ponta a ponta no Microsoft Edge (Android emulado), com o build de produção
 * do player. Projeto SINTÉTICO: a fixture `minimal` + o título desenhado de `f8-title-fixture.ts` + o layout `fala` da
 * fixture `vn` sem vaga de retrato, e:
 * - `cap1.s10` (PE55 a): um grupo "palco" (1017,6 × 572,4 em −28,8; −16,2) com o fundo SOLTO 960×540 dentro + 12
 *   imagens 400×400 (em pacote) e a fala; o mesmo fundo em `cap2.s1` → sai `compartilhada` (solto) no pacote do itch;
 * - `cap1.s11` (PE55 c): fundo de 1º nível em pacote + 12 imagens + uma CG SOLTA 1520×820 a 760 × 410 pt (60 %, o
 *   `hold`); a mesma CG em `cap3.s1`.
 * PNG de ruído SEM azul. `vnbobo export --itch --agrupar-midia` (o comando da CLI) → o zip descompactado; o site
 * construído pelo mesmo comando (`local/dist/<id>`, sem pacotes) = o site comum. Os dois servidos SEM Range (portas
 * 7190–7199).
 *
 * 1. Slow 4G (CDP 562,5 ms / 180.000 B/s), cache desligado: Continuar e Carregar (título › Carregar › espaço 1) FRIOS,
 *    nos dois sites → 0 quadro (gravador rAF) com a fala revelada e o `<img>` alvo ainda não carregado (o palco preto);
 *    0 bloco azul 2×2 nas capturas; "Carregando…" ≤ 1 s do toque e sem buraco > 150 ms até a revelação (R1-04);
 *    revelação ≤ t0 + 2·limit (≤ 16,7 s do toque); 1 requisição do arquivo alvo.
 * 2. Rede normal: entrada direta (`goto`) nos slides e um Continuar, nos dois sites → 0 aviso "não ficaram prontas",
 *    0 imagem incompleta, mediana do `totalMs` ≤ 1.500 ms e o Continuar revelado ≤ 3.000 ms do toque (limites
 *    declarados: folga para a máquina carregada; medidas livres ~0,3 s).
 * Medidas em `local/.cache/f8n/oncall-e2e.ndjson` (privado). Pulado sem o Edge.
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
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ANDROID_UA, REPO_ROOT, buildPlayerOnce, launchEdge, waitSlide } from './support/edge.ts';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';

const PORTS = [7190, 7191, 7192, 7193, 7194, 7195, 7196, 7197, 7198, 7199];
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
/** O teto de rede lenta (`RUNTIME_CONFIG.readyTimeoutSlowMs`, 8 s) × 2 + a seção antes do `t0` (S0: 0,2–0,7 s). */
const REVEAL_MAX_MS = 16_700;
const NS = 12;
const GROUP = 'cap1.s10';
const GROUP_BG = 'cap1.s10/2';
const CG = 'cap1.s11';
const CG_IMG = 'cap1.s11/1';
const DIRECT = ['cap1.s1', 'cap1.s2', 'cap1.s3', GROUP, CG];
const DIRECT_MEDIAN_MAX_MS = 1500;
const NORMAL_CONTINUE_MAX_MS = 3000;

type Site = 'itch' | 'comum';
type Json = Record<string, unknown>;

let browser: Browser | null = null;
let work = '';
const servers: Server[] = [];
const sites: Record<Site, string> = { itch: '', comum: '' };
const files = { bg: '', cg: '' };

function record(kind: string, data: Json): void {
  console.log(`[oncall-pe55] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8n');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'oncall-e2e.ndjson'),
    `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}\n`,
    {
      flag: 'a',
    },
  );
}

async function exportSynthetic(playerDist: string): Promise<{ zip: string; site: string }> {
  const sharp = (await import('sharp')).default;
  const { vnboboPaths, distDir } = await import('../../cli/src/paths.ts');
  const { exportCommand } = await import('../../cli/src/commands/export.ts');
  const paths = vnboboPaths(work);
  const id = 'oncall-pe55';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn/project.json'), 'utf8'));
  p.id = id;
  p.layouts = vn.layouts
    .filter((l: Json) => l['id'] === 'fala')
    .map((l: Json) => ({ ...l, slots: (l['slots'] as Json[]).filter((x) => x['role'] !== 'portrait') }));
  let seed = 0x3d2c4b5a;
  let n = 0;
  const addImage = async (w: number, h: number): Promise<string> => {
    const a = (0xf8e550000000 + n++).toString(16).padStart(16, '0');
    const raw = Buffer.alloc(w * h * 3);
    for (let k = 0; k < raw.length; k++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      raw[k] = k % 3 === 2 ? seed & 0x7f : seed & 0xff; // sem azul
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
      originalName: `ruido-${a}.png`,
      origin: [],
    };
    return a;
  };
  const icon = await addImage(96, 96);
  const pose = await addImage(96, 96);
  p.characters = [{ id: 'ana', name: 'Ana', color: '#D2486C', icon, sprites: { feliz: pose } }];
  const fala = (text: string) => ({ layout: 'fala', line: { speaker: 'ana', runs: [{ text }], expression: 'feliz' } });
  const img = (oid: string, asset: string, x: number, y: number, w: number, h: number) => ({
    id: oid,
    name: oid,
    kind: 'image',
    x,
    y,
    w,
    h,
    image: { asset },
  });
  const slide = (sid: string, objects: object[], extra: object = {}) => ({
    id: sid,
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    transition: { type: 'fade', ms: 300 },
    objects,
    advance: { onClick: true, tapAnywhere: true },
    ...extra,
  });
  const smalls = async (sid: string) => {
    const out: object[] = [];
    for (let k = 0; k < NS; k++)
      out.push(
        img(`${sid}/${50 + k}`, await addImage(400, 400), 20 + (k % 7) * 130, 200 + Math.floor(k / 7) * 40, 220, 220),
      );
    return out;
  };
  const bgShared = await addImage(960, 540);
  const cgShared = await addImage(1520, 820);
  const cap1: object[] = [];
  for (let k = 1; k <= 3; k++)
    cap1.push(
      slide(`cap1.s${k}`, [img(`cap1.s${k}/1`, await addImage(200, 200), 100, 100, 200, 200)], fala(`Aquece ${k}.`)),
    );
  cap1.push(
    slide(
      GROUP,
      [
        {
          id: 'cap1.s10/1',
          name: 'Palco',
          kind: 'group',
          x: -28.8,
          y: -16.2,
          w: 1017.6,
          h: 572.4,
          children: [img(GROUP_BG, bgShared, 0, 0, 1017.6, 572.4)],
        },
        ...(await smalls(GROUP)),
      ],
      fala('Fala do palco.'),
    ),
  );
  cap1.push(
    slide(
      CG,
      [
        img('cap1.s11/0', await addImage(960, 540), 0, 0, 960, 540),
        ...(await smalls(CG)),
        img(CG_IMG, cgShared, 100, 40, 760, 410),
      ],
      fala('Fala da CG.'),
    ),
  );
  const chapters: [string, object[]][] = [
    ['cap1', cap1],
    ['cap2', [slide('cap2.s1', [img('cap2.s1/1', bgShared, 0, 0, 960, 540)], fala('Cap 2.'))]],
    ['cap3', [slide('cap3.s1', [img('cap3.s1/1', cgShared, 100, 40, 760, 410)], fala('Cap 3.'))]],
  ];
  rmSync(join(dir, 'chapters', 'demo'), { recursive: true, force: true });
  for (const v of p.variables ?? []) if (v.chapter === 'demo') v.chapter = 'cap1';
  p.chapters = [];
  for (const [cid, list] of chapters) {
    mkdirSync(join(dir, 'chapters', cid), { recursive: true });
    writeFileSync(
      join(dir, 'chapters', cid, 'main.json'),
      JSON.stringify({ format: 'novelo/1', chapter: cid, section: 'main', slides: list }),
    );
    const ids = list.map((x) => (x as { id: string }).id);
    p.chapters.push({
      id: cid,
      title: cid,
      start: ids[0],
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Principal', file: `chapters/${cid}/main.json`, slides: ids }],
    });
  }
  p.start = 'cap1.s1';
  withDesignedTitle(p);
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(titleSection()));
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  const zip = join(work, 'jogo-itch.zip');
  const lines: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(`ERR ${l}`) };
  const code = await exportCommand(
    id,
    io as never,
    {
      kind: 'itch-zip',
      out: zip,
      packMedia: 'always',
      build: { paths, playerDist, engine: { version: '0.0.0' }, now: () => new Date('2026-11-03T12:00:00.000Z') },
    } as never,
  );
  if (code !== 0) throw new Error(`export falhou (${code}):\n${lines.join('\n')}`);
  const site = distDir(id, paths);
  const bm = JSON.parse(readFileSync(join(site, 'game', 'build.json'), 'utf8'));
  files.bg = bm.images[bgShared].file;
  files.cg = bm.images[cgShared].file;
  return { zip, site };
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

/** Servidor estático SEM Range (sempre 200 com o arquivo inteiro), na 1ª porta livre da faixa. */
async function serve(root: string): Promise<string> {
  const srv = createServer((req, res) => {
    let rel = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname).slice(1);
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
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      srv.once('error', () => done(false));
      srv.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) {
      servers.push(srv);
      return `http://127.0.0.1:${port}/`;
    }
  }
  throw new Error('portas 7190–7199 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-oncall-pe55-'));
  const { zip, site } = await exportSynthetic(await buildPlayerOnce());
  const z = unzipSync(readFileSync(zip));
  const itchDir = join(work, 'itch');
  for (const [name, bytes] of Object.entries(z)) {
    const abs = join(itchDir, ...name.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
  rmSync(zip, { force: true });
  const bm = JSON.parse(readFileSync(join(itchDir, 'game', 'build.json'), 'utf8')) as {
    packs?: unknown;
    images: Record<string, { pack?: unknown; file: string }>;
  };
  // o motivo do PE55: o fundo e a CG compartilhados saem SOLTOS no pacote do itch (os outros, em pacote)
  expect(bm.packs).toBeDefined();
  const loose = Object.values(bm.images)
    .filter((i) => i.pack === undefined)
    .map((i) => i.file);
  expect(loose).toContain(files.bg);
  expect(loose).toContain(files.cg);
  sites.itch = await serve(itchDir);
  sites.comum = await serve(site);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await Promise.all(servers.map((s) => new Promise<void>((done) => s.close(() => done()))));
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

async function newContext(): Promise<{ ctx: BrowserContext; page: Page; cdp: CDPSession; warns: string[] }> {
  const ctx = await (browser as Browser).newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  const warns: string[] = [];
  page.on('console', (m) => warns.push(m.text()));
  return { ctx, page, cdp, warns };
}

async function toTitle(page: Page, site: Site): Promise<void> {
  await page.goto(sites[site]);
  await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'tap' || !!window.__vnbobo?.slide(), undefined, {
    timeout: 120_000,
    polling: 50,
  });
  if (await page.evaluate(() => window.__vnbobo?.screen?.() === 'tap'))
    await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
  await waitSlide(page, TITLE, 120_000);
}

async function blueBlocks(shots: string[]): Promise<{ frames: number; max: number }> {
  const sharp = (await import('sharp')).default;
  let frames = 0;
  let max = 0;
  for (const b64 of shots) {
    const { data, info } = await sharp(Buffer.from(b64, 'base64')).raw().toBuffer({ resolveWithObject: true });
    const ch = info.channels;
    const blue = (x: number, y: number): boolean => {
      const k = (y * info.width + x) * ch;
      return (data[k + 2] as number) >= 150 && (data[k] as number) <= 60 && (data[k + 1] as number) <= 60;
    };
    let nb = 0;
    for (let y = 0; y + 1 < info.height; y++)
      for (let x = 0; x + 1 < info.width; x++)
        if (blue(x, y) && blue(x + 1, y) && blue(x, y + 1) && blue(x + 1, y + 1)) nb++;
    if (nb > 0) frames++;
    max = Math.max(max, nb);
  }
  return { frames, max };
}

interface Rec {
  t0: number;
  busy: [number, boolean][];
  rev: number | null;
  text: number | null;
  loaded: number | null;
  blackText: number;
  frames: number;
}

/** O gravador (rAF, na página): o sinal, a revelação, a fala e o `<img>` alvo carregado (`complete`/`naturalWidth`). */
function recorder(o: { sid: string; target: string; text: string }): void {
  const rec: Rec = { t0: performance.now(), busy: [], rev: null, text: null, loaded: null, blackText: 0, frames: 0 };
  let busy = false;
  const tick = (): void => {
    rec.frames++;
    const t = performance.now() - rec.t0;
    const b = !!document.querySelector('.nvp-busy');
    if (b !== busy) {
      rec.busy.push([t, b]);
      busy = b;
    }
    const root = document.querySelector(`[data-nv-slide="${o.sid}"]`);
    const revealed = !!root && getComputedStyle(root).visibility !== 'hidden';
    const im = document.querySelector(`[data-nv-id="${o.target}"]`)?.querySelector('img');
    const src = im?.getAttribute('src') ?? '';
    const loaded = !!im && !src.startsWith('data:') && im.complete && im.naturalWidth > 0;
    const txt = revealed && (document.querySelector('.nvp-host')?.textContent ?? '').includes(o.text);
    if (revealed && rec.rev === null) rec.rev = t;
    if (txt && rec.text === null) rec.text = t;
    if (loaded && rec.loaded === null) rec.loaded = t;
    if (txt && !loaded) rec.blackText++;
    if (t < 60_000 && (rec.loaded === null || rec.rev === null || t - Math.max(rec.loaded, rec.rev) < 500))
      requestAnimationFrame(tick);
    else (window as unknown as { __rec: Rec }).__rec = rec;
  };
  requestAnimationFrame(tick);
}

type How = 'continuar' | 'carregar';

/** Salva no slide (rede normal), e entra FRIA de novo pelo título em Slow 4G com o cache desligado. */
async function coldEntry(site: Site, how: How, sid: string, target: string, text: string, file: string) {
  const { ctx, page, cdp, warns } = await newContext();
  try {
    await toTitle(page, site);
    await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
    await waitSlide(page, sid, 60_000);
    await page.evaluate(async () =>
      (window.__vnbobo as unknown as { game(): { save(slot: string): Promise<void> } }).game().save('1'),
    );
    await page.goto('about:blank');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', SLOW);
    const reqs: string[] = [];
    cdp.on('Network.requestWillBeSent', (e) => {
      if (e.request.url.includes(file)) reqs.push(e.request.url);
    });
    await toTitle(page, site);
    await page.waitForTimeout(800);
    const tapAt = async (id: string): Promise<void> => {
      const pt = await page.evaluate((x) => window.__vnbobo?.objectPoint?.(x) ?? null, id);
      if (!pt) throw new Error(`${id} sem ponto`);
      await page.touchscreen.tap(pt.x, pt.y);
    };
    if (how === 'carregar') {
      await tapAt(TITLE_BUTTONS.load);
      await page.waitForSelector('[data-nv-action="slot-1"]', { timeout: 60_000 });
      await page.waitForTimeout(300);
    }
    warns.length = 0;
    await page.evaluate(recorder, { sid, target, text });
    if (how === 'carregar') await page.click('[data-nv-action="slot-1"]');
    else await tapAt(TITLE_BUTTONS.cont);
    const shots: string[] = [];
    const tStart = Date.now();
    while (Date.now() - tStart < 90_000) {
      const shot = (await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })) as {
        data: string;
      };
      shots.push(shot.data);
      if (await page.evaluate(() => !!(window as unknown as { __rec?: Rec }).__rec)) break;
      await page.waitForTimeout(150);
    }
    const rec = await page.evaluate(() => (window as unknown as { __rec?: Rec }).__rec ?? null);
    if (!rec) throw new Error(`${site}/${how}/${sid}: o gravador não terminou`);
    let first: number | null = null;
    let off: number | null = null;
    let maxHole = 0;
    for (const [t, on] of rec.busy) {
      if (rec.rev !== null && t > rec.rev) break;
      if (on) {
        if (first === null) first = t;
        if (off !== null) maxHole = Math.max(maxHole, t - off);
        off = null;
      } else if (first !== null) off = t;
    }
    // o sinal apagou ANTES da revelação e não voltou = buraco até a revelação
    if (off !== null && rec.rev !== null) maxHole = Math.max(maxHole, rec.rev - off);
    const blue = await blueBlocks(shots);
    return {
      site,
      how,
      sid,
      frames: rec.frames,
      revealMs: rec.rev === null ? null : Math.round(rec.rev),
      textMs: rec.text === null ? null : Math.round(rec.text),
      loadedMs: rec.loaded === null ? null : Math.round(rec.loaded),
      blackTextFrames: rec.blackText,
      busyFirstMs: first === null ? null : Math.round(first),
      maxHoleMs: Math.round(maxHole),
      requests: reqs.length,
      shots: shots.length,
      blueFrames: blue.frames,
      blueMax: blue.max,
      ceilingWarnings: warns.filter((w) => /não ficaram prontas/.test(w)).length,
    };
  } finally {
    await ctx.close();
  }
}

function expectCold(m: Awaited<ReturnType<typeof coldEntry>>): void {
  expect(m.revealMs).not.toBeNull();
  expect(m.textMs).not.toBeNull();
  expect(m.blackTextFrames).toBe(0);
  expect(m.blueFrames).toBe(0);
  expect(m.busyFirstMs).not.toBeNull();
  expect(m.busyFirstMs as number).toBeLessThanOrEqual(1000);
  expect(m.maxHoleMs).toBeLessThanOrEqual(150);
  expect(m.revealMs as number).toBeLessThanOrEqual(REVEAL_MAX_MS);
  expect(m.requests).toBe(1);
}

describe('plantão PE55 + R1-04 — ponta a ponta: o fundo/a CG SOLTOS seguram a fala (itch.io e site comum)', () => {
  const cases: [Site, How, string, string, string, 'bg' | 'cg'][] = [
    ['itch', 'continuar', GROUP, GROUP_BG, 'Fala do palco', 'bg'],
    ['itch', 'carregar', CG, CG_IMG, 'Fala da CG', 'cg'],
    ['comum', 'carregar', GROUP, GROUP_BG, 'Fala do palco', 'bg'],
    ['comum', 'continuar', CG, CG_IMG, 'Fala da CG', 'cg'],
  ];
  for (const [site, how, sid, target, text, f] of cases) {
    it(`${site}: ${how} frio em Slow 4G no ${sid === GROUP ? 'fundo solto do grupo palco' : 'hold solto (CG 60 %)'} — 0 quadro sobre o palco preto, 0 azul, sinal sem buraco`, async (t) => {
      if (!browser) return t.skip();
      const m = await coldEntry(site, how, sid, target, text, files[f]);
      record('cold', m);
      expectCold(m);
    }, 300_000);
  }

  for (const site of ['itch', 'comum'] as const) {
    it(`${site}: rede normal — entrada direta e Continuar sem atraso a mais, 0 aviso de teto`, async (t) => {
      if (!browser) return t.skip();
      const { ctx, page, warns } = await newContext();
      try {
        await toTitle(page, site);
        const rows: { sid: string; totalMs: number; incomplete: number }[] = [];
        for (const sid of DIRECT) {
          await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
          await waitSlide(page, sid, 60_000);
          const r = await page.evaluate((s) => {
            const tm = (window.__vnbobo?.timings?.() ?? []).filter((x) => x.slide === s).pop()?.timing;
            const root = document.querySelector(`[data-nv-slide="${s}"]`);
            const imgs = root ? [...root.querySelectorAll('img')] : [];
            return {
              totalMs: tm?.totalMs ?? -1,
              incomplete: imgs.filter((i) => !i.complete || i.naturalWidth === 0).length,
            };
          }, sid);
          rows.push({ sid, ...r });
        }
        await page.evaluate(async () =>
          (window.__vnbobo as unknown as { game(): { save(slot: string): Promise<void> } }).game().save('1'),
        );
        await toTitle(page, site);
        await page.waitForTimeout(300);
        await page.evaluate(recorder, { sid: CG, target: CG_IMG, text: 'Fala da CG' });
        const pt = await page.evaluate((x) => window.__vnbobo?.objectPoint?.(x) ?? null, TITLE_BUTTONS.cont);
        if (!pt) throw new Error('Continuar sem ponto');
        await page.touchscreen.tap(pt.x, pt.y);
        await page.waitForFunction(() => !!(window as unknown as { __rec?: Rec }).__rec, undefined, {
          timeout: 60_000,
          polling: 100,
        });
        const rec = await page.evaluate(() => (window as unknown as { __rec: Rec }).__rec);
        const totals = rows.map((r) => r.totalMs).sort((a, b) => a - b);
        const m = {
          site,
          rows,
          medianTotalMs: totals[totals.length >> 1] as number,
          maxTotalMs: totals[totals.length - 1] as number,
          continueRevealMs: rec.rev === null ? null : Math.round(rec.rev),
          continueBlackText: rec.blackText,
          ceilingWarnings: warns.filter((w) => /não ficaram prontas/.test(w)).length,
          incomplete: rows.reduce((a, r) => a + r.incomplete, 0),
        };
        record('normal', m);
        expect(rows.every((r) => r.totalMs >= 0)).toBe(true);
        expect(m.ceilingWarnings).toBe(0);
        expect(m.incomplete).toBe(0);
        expect(m.medianTotalMs).toBeLessThanOrEqual(DIRECT_MEDIAN_MAX_MS);
        expect(m.continueRevealMs).not.toBeNull();
        expect(m.continueRevealMs as number).toBeLessThanOrEqual(NORMAL_CONTINUE_MAX_MS);
        expect(m.continueBlackText).toBe(0);
      } finally {
        await ctx.close();
      }
    }, 300_000);
  }
});
