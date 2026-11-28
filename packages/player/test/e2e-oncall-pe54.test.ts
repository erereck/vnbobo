// @vitest-environment node
/**
 * Depois da F8 — fechamento do plantão PE54 + R1-02 + R1-03 (`docs/CONTRATO_MUDANCAS.md`, "Pedido da adoção da e8f44aa
 * (PE54)") num pacote do itch.io de verdade, no Microsoft Edge (Android emulado). Projeto SINTÉTICO: a fixture `minimal`
 * + o título desenhado de `f8-title-fixture.ts` + o layout `fala` da fixture `vn` sem vaga de retrato + `cap1` com:
 * - `cap1.s10` (PE54): `Slide.background` sólido preto e um grupo "palco" um pouco MAIOR que o slide (1017,6 × 572,4 em
 *   −28,8; −16,2) com o fundo, um fundo alternativo OCULTO e um personagem dentro, + 12 imagens 300×300 e a fala;
 * - `cap1.s11` (R1-02): fundo sólido + uma CG 760 × 410 (60 % do palco) + 12 imagens 300×300 e a fala;
 * - `cap1.s20…s31` (R1-03): fundo de imagem 960×540 + 4 imagens 400×600 + a fala.
 * PNG de ruído SEM azul (canal azul ≤ 127). `vnbobo export --itch --agrupar-midia` (o comando da CLI) → o zip
 * descompactado servido SEM Range (portas 7090–7099).
 *
 * 1. PE54 / R1-02 (Slow 4G, cache desligado): pausa › Carregar FRIO (o Continuar do título desenhado) → 0 amostra com o
 *    slide revelado (fala, ▶) antes do fundo do grupo / da CG prontos (`blob:`, decodificada, opaca); 0 bloco azul 2×2
 *    nas capturas; "Carregando…" sem buraco até a revelação; revelação ≤ 2 tetos lentos (16 s).
 * 2. R1-03 (rede normal, servidor local): entrada direta (`goto`) nos 12 slides + no do grupo → 0 aviso "não ficaram
 *    prontas", 0 imagem incompleta; mediana do `totalMs` ≤ 1.500 ms (limite declarado: folga para a máquina carregada;
 *    medida livre ~330 ms).
 * Medidas em `local/.cache/f8m/oncall-e2e.ndjson` (privado). Pulado sem o Edge.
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

const PORTS = [7090, 7091, 7092, 7093, 7094, 7095, 7096, 7097, 7098, 7099];
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const TWO_CEILINGS_MS = 16_000;
const GROUP = 'cap1.s10';
const GROUP_BG = 'cap1.s10/2';
const CG = 'cap1.s11';
const CG_IMG = 'cap1.s11/1';
const DIRECT = Array.from({ length: 12 }, (_, k) => `cap1.s${20 + k}`);
const DIRECT_MEDIAN_MAX_MS = 1500;

let browser: Browser | null = null;
let work = '';
let base = '';
let server: Server | null = null;

function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[oncall-pe54] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8m');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'oncall-e2e.ndjson'),
    `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}\n`,
    {
      flag: 'a',
    },
  );
}

async function exportSynthetic(playerDist: string): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const { exportCommand } = await import('../../cli/src/commands/export.ts');
  const paths = vnboboPaths(work);
  const id = 'oncall-pe54';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn/project.json'), 'utf8'));
  p.id = id;
  p.layouts = vn.layouts
    .filter((l: { id: string }) => l.id === 'fala')
    .map((l: { slots: { role?: string }[] }) => ({ ...l, slots: l.slots.filter((s) => s.role !== 'portrait') }));
  let seed = 0x2c1b3c6d;
  let n = 0;
  const addImage = async (w: number, h: number): Promise<string> => {
    const a = (0xf8e540000000 + n++).toString(16).padStart(16, '0');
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
    for (let k = 0; k < 12; k++)
      out.push(img(`${sid}/${50 + k}`, await addImage(300, 300), 20 + (k % 6) * 150, 380, 60, 60));
    return out;
  };
  const slides: object[] = [];
  for (let k = 0; k < 3; k++)
    slides.push(slide(`cap1.s${k + 1}`, [img(`cap1.s${k + 1}/1`, await addImage(160, 160), 100, 100, 160, 160)]));
  const bgA = await addImage(960, 540);
  const bgB = await addImage(960, 540);
  const chara = await addImage(220, 420);
  slides.push(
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
          children: [
            img(GROUP_BG, bgA, 0, 0, 1017.6, 572.4),
            img('cap1.s10/3', bgB, 0, 0, 1017.6, 572.4, { hidden: true }),
            img('cap1.s10/4', chara, 420, 80, 220, 420),
          ],
        },
        ...(await smalls(GROUP)),
      ],
      fala('Fala do palco.'),
    ),
  );
  slides.push(
    slide(CG, [...(await smalls(CG)), img(CG_IMG, await addImage(760, 410), 100, 40, 760, 410)], fala('Fala da CG.')),
  );
  for (const sid of DIRECT) {
    const objs: object[] = [];
    for (let j = 0; j < 4; j++) objs.push(img(`${sid}/${j + 1}`, await addImage(400, 600), 40 + j * 230, 60, 200, 300));
    slides.push(
      slide(sid, objs, {
        background: { type: 'image', image: { asset: await addImage(960, 540) }, mode: 'stretch' },
        ...fala(`Fala ${sid}.`),
      }),
    );
  }
  const ids = slides.map((s) => (s as { id: string }).id);
  rmSync(join(dir, 'chapters', 'demo'), { recursive: true, force: true });
  for (const v of p.variables ?? []) if (v.chapter === 'demo') v.chapter = 'cap1';
  mkdirSync(join(dir, 'chapters', 'cap1'), { recursive: true });
  writeFileSync(
    join(dir, 'chapters', 'cap1', 'main.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'cap1', section: 'main', slides }),
  );
  p.chapters = [
    {
      id: 'cap1',
      title: 'Capítulo 1',
      start: ids[0],
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap1/main.json', slides: ids }],
    },
  ];
  p.start = ids[0];
  withDesignedTitle(p);
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(titleSection()));
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  const out = join(work, 'jogo-itch.zip');
  const lines: string[] = [];
  const io = { out: (l: string) => lines.push(l), err: (l: string) => lines.push(`ERR ${l}`) };
  const code = await exportCommand(
    id,
    io as never,
    {
      kind: 'itch-zip',
      out,
      packMedia: 'always',
      build: { paths, playerDist, engine: { version: '0.0.0' }, now: () => new Date('2026-11-02T12:00:00.000Z') },
    } as never,
  );
  if (code !== 0) throw new Error(`export falhou (${code}):\n${lines.join('\n')}`);
  return out;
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

/** Servidor estático SEM Range (sempre 200 com o arquivo inteiro). */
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
  throw new Error('portas 7090–7099 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-oncall-pe54-'));
  const zip = await exportSynthetic(await buildPlayerOnce());
  const z = unzipSync(readFileSync(zip));
  const itchDir = join(work, 'itch');
  for (const [name, bytes] of Object.entries(z)) {
    const abs = join(itchDir, ...name.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
  rmSync(zip, { force: true });
  rmSync(join(work, 'projects'), { recursive: true, force: true });
  base = await serve(itchDir);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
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

async function toTitle(page: Page): Promise<void> {
  await page.goto(base);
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

/** Carregar frio (Continuar do título desenhado) no slide `sid` em Slow 4G; amostras até o alvo pronto e revelado. */
async function coldLoad(sid: string, target: string, text: string) {
  const { ctx, page, cdp } = await newContext();
  try {
    await toTitle(page);
    await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
    await waitSlide(page, sid, 60_000);
    await page.evaluate(async () =>
      (window.__vnbobo as unknown as { game(): { save(slot: string): Promise<void> } }).game().save('1'),
    );
    await page.goto('about:blank');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', SLOW);
    await toTitle(page);
    await page.waitForTimeout(800);
    const pt = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.cont);
    if (!pt) throw new Error('Continuar sem ponto');
    type S = { t: number; revealed: boolean; ready: boolean; busy: boolean; text: boolean };
    const samples: S[] = [];
    const shots: string[] = [];
    const t0 = Date.now();
    await page.touchscreen.tap(pt.x, pt.y);
    while (Date.now() - t0 < 90_000) {
      const x = await page.evaluate(
        (a) => {
          const root = document.querySelector(`[data-nv-slide="${a.sid}"]`);
          const revealed = !!root && getComputedStyle(root).visibility !== 'hidden';
          const im = document
            .querySelector(`[data-nv-id="${a.target}"]`)
            ?.querySelector('img, image') as HTMLImageElement | null;
          const src = im ? (im.getAttribute('src') ?? im.getAttribute('href') ?? '') : '';
          let op = 1;
          for (let e: Element | null = im; e && e !== root && e !== document.body; e = e.parentElement)
            op *= +getComputedStyle(e).opacity;
          const decoded = !!im && (im.complete ?? true) && (im.naturalWidth ?? 1) > 0;
          return {
            revealed,
            ready: !!im && src.startsWith('blob:') && decoded && op > 0.5,
            busy: !!document.querySelector('.nvp-busy'),
            text: revealed && (document.querySelector('.nvp-host')?.textContent ?? '').includes(a.text),
          };
        },
        { sid, target, text },
      );
      const shot = (await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })) as {
        data: string;
      };
      samples.push({ t: Date.now() - t0, ...x });
      shots.push(shot.data);
      if (x.revealed && x.ready && samples.filter((s) => s.revealed).length > 5) break;
    }
    const blue = await blueBlocks(shots);
    const rev = samples.find((s) => s.revealed);
    const busy0 = samples.find((s) => s.busy);
    const gaps = samples.slice(1).map((s, i) => s.t - (samples[i] as S).t);
    return {
      samples: samples.length,
      medianGapMs: [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0,
      revealMs: rev?.t ?? null,
      readyMs: samples.find((s) => s.ready)?.t ?? null,
      textMs: samples.find((s) => s.text)?.t ?? null,
      revealedBeforeTarget: samples.filter((s) => s.revealed && !s.ready).length,
      textBeforeTarget: samples.filter((s) => s.text && !s.ready).length,
      blueFrames: blue.frames,
      blueMax: blue.max,
      busyFirstMs: busy0?.t ?? null,
      holes: samples.filter((s) => busy0 && rev && s.t >= busy0.t && s.t < rev.t && !s.busy).length,
    };
  } finally {
    await ctx.close();
  }
}

function expectCold(m: Awaited<ReturnType<typeof coldLoad>>): void {
  expect(m.revealMs).not.toBeNull();
  expect(m.medianGapMs).toBeLessThanOrEqual(150);
  expect(m.revealedBeforeTarget).toBe(0);
  expect(m.textBeforeTarget).toBe(0);
  expect(m.blueFrames).toBe(0);
  expect(m.busyFirstMs as number).toBeLessThanOrEqual(1000);
  expect(m.holes).toBe(0);
  expect(m.revealMs as number).toBeLessThanOrEqual(TWO_CEILINGS_MS);
}

describe('plantão PE54 + R1-02 + R1-03 — ponta a ponta no pacote do itch.io', () => {
  it('PE54: Carregar frio em Slow 4G — o fundo dentro do grupo palco pronto antes da fala/▶', async (t) => {
    if (!browser) return t.skip();
    const m = await coldLoad(GROUP, GROUP_BG, 'Fala do palco');
    record('pe54-cold-load', m);
    expectCold(m);
  }, 300_000);

  it('R1-02: Carregar frio em Slow 4G — a CG de 60 % pronta antes da fala/▶', async (t) => {
    if (!browser) return t.skip();
    const m = await coldLoad(CG, CG_IMG, 'Fala da CG');
    record('r102-cold-load', m);
    expectCold(m);
  }, 300_000);

  it('R1-03: rede normal, entrada direta (goto) — 0 aviso de teto, 0 imagem incompleta, sem atraso a mais', async (t) => {
    if (!browser) return t.skip();
    const { ctx, page, warns } = await newContext();
    try {
      await toTitle(page);
      const rows: { sid: string; totalMs: number; fetchMs: number; readyMs: number; incomplete: number }[] = [];
      for (const sid of [GROUP, ...DIRECT]) {
        await page.evaluate((s) => window.__vnbobo?.goto(s), sid);
        await waitSlide(page, sid, 60_000);
        const r = await page.evaluate((s) => {
          const tm = (window.__vnbobo?.timings?.() ?? []).filter((x) => x.slide === s).pop()?.timing;
          const root = document.querySelector(`[data-nv-slide="${s}"]`);
          const imgs = root ? [...root.querySelectorAll('img')] : [];
          return {
            totalMs: tm?.totalMs ?? -1,
            fetchMs: tm?.fetchMs ?? -1,
            readyMs: tm?.readyMs ?? -1,
            incomplete: imgs.filter((i) => !i.complete || i.naturalWidth === 0).length,
          };
        }, sid);
        rows.push({ sid, ...r });
      }
      const totals = rows.map((r) => r.totalMs).sort((a, b) => a - b);
      const m = {
        rows,
        medianTotalMs: totals[totals.length >> 1],
        maxTotalMs: totals[totals.length - 1],
        ceilingWarnings: warns.filter((w) => /não ficaram prontas/.test(w)).length,
        incomplete: rows.reduce((a, r) => a + r.incomplete, 0),
      };
      record('r103-direct', m);
      expect(rows.every((r) => r.totalMs >= 0)).toBe(true);
      expect(m.ceilingWarnings).toBe(0);
      expect(m.incomplete).toBe(0);
      expect(m.medianTotalMs as number).toBeLessThanOrEqual(DIRECT_MEDIAN_MAX_MS);
    } finally {
      await ctx.close();
    }
  }, 300_000);
});
