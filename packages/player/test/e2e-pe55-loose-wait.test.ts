// @vitest-environment node
/**
 * Depois da F8 — PE55 (trilha WAIT do plantão f8n) no Microsoft Edge (Android emulado): a revelação espera o fundo e a
 * imagem grande (`hold`) SOLTOS, no pacote do itch.io (`packMedia: 'always'`, os arquivos 'compartilhada' ficam soltos)
 * e no site comum (sem pacotes). Projeto SINTÉTICO (o repro do S0 do f8n): a fixture `minimal` + o título desenhado de
 * `f8-title-fixture.ts` + o layout `fala` da fixture `vn`; `cap1.s100` = um grupo "palco" com o fundo SOLTO (960×540)
 * dentro e 12 imagens de ruído 400×400; `cap1.s101` = fundo em pacote, 12 imagens e uma CG SOLTA de 60 % (1520 px);
 * `cap2.s1`/`cap3.s1` usam o fundo/a CG também (por isso saem soltos). Slow 4G (CDP 562,5 ms / 180.000 B/s), cache
 * desligado, Continuar frio do título com o save no slide. Gravador por `requestAnimationFrame` na página:
 * - 0 quadro com a fala revelada e o `<img>` alvo ainda não carregado (antes da WAIT: 555 / 124 / 401 quadros);
 * - 1 requisição do arquivo alvo por entrada (a pré-carga e o `<img>` dividem a mesma);
 * - revelação ≤ t0 + 2·limit (≤ 16,7 s do toque);
 * - "Carregando…" ≤ 1 s do toque e sem buraco > 150 ms até a revelação (R1-04).
 * Portas 7112–7113. Pulado sem o Edge.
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
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildPlayerOnce, launchEdge, REPO_ROOT } from './support/edge.ts';
import { titleSection, withDesignedTitle } from './f8-title-fixture.ts';

const PORTS = { itch: 7112, comum: 7113 };
const NS = 12;
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
/** O teto de rede lenta (`RUNTIME_CONFIG.readyTimeoutSlowMs`) × 2 + a seção antes do `t0` (S0: 0,2–0,7 s). */
const REVEAL_MAX_MS = 16_700;

let browser: Browser | null = null;
let work = '';
const servers: Server[] = [];
const sites: Record<'itch' | 'comum', string> = { itch: '', comum: '' };
let files = { bg: '', cg: '' };

type Json = Record<string, unknown>;

async function build(): Promise<{ loose: string; itch: string }> {
  const sharp = (await import('sharp')).default;
  const { unzipSync } = await import('fflate');
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const { driverFor, createRedactor, memoryStore } = await import('../../deploy/src/index.ts');
  const playerDist = await buildPlayerOnce();
  const paths = vnboboPaths(work);
  const id = 'pe55-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn/project.json'), 'utf8'));
  p.id = id;
  p.layouts = vn.layouts
    .filter((l: Json) => l['id'] === 'fala')
    .map((l: Json) => ({ ...l, slots: (l['slots'] as Json[]).filter((x) => x['role'] !== 'portrait') }));
  let s = 0x2b873593;
  let seq = 0;
  const add = async (w: number, h: number, name: string): Promise<string> => {
    const a = (0xf8e700000000 + seq++).toString(16).padStart(16, '0');
    const raw = Buffer.alloc(w * h * 3);
    for (let k = 0; k < raw.length; k++) {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      raw[k] = k % 3 === 2 ? s & 0x7f : s & 0xff; // sem azul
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
      originalName: name,
      origin: [],
    };
    return a;
  };
  const small: string[] = [];
  for (let i = 0; i < 2 * NS + 3; i++) small.push(await add(400, 400, `p${i}.png`));
  const bgShared = await add(960, 540, 'fundo-comp.png');
  const cgShared = await add(1520, 820, 'cg-comp.png');
  const bgPacked = await add(960, 540, 'fundo-cap1.png');
  const icon = await add(96, 96, 'icone.png');
  const pose = await add(96, 96, 'pose.png');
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
  const smalls = (sid: string, from: number) =>
    Array.from({ length: NS }, (_, k) =>
      img(`${sid}/${50 + k}`, small[from + k] as string, 20 + (k % 7) * 130, 200 + Math.floor(k / 7) * 40, 220, 220),
    );
  const fala = (text: string) => ({ layout: 'fala', line: { speaker: 'ana', runs: [{ text }], expression: 'feliz' } });
  const slide = (sid: string, objects: unknown[], extra: Json = {}) => ({
    id: sid,
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    transition: { type: 'fade', ms: 300 },
    objects,
    advance: { onClick: true, tapAnywhere: true },
    ...extra,
  });
  const cap1 = [0, 1, 2].map((k) =>
    slide(`cap1.s${k}`, [img(`cap1.s${k}/1`, small[2 * NS + k] as string, 100, 100, 200, 200)], fala(`Aquece ${k}.`)),
  );
  cap1.push(
    slide(
      'cap1.s100',
      [
        {
          id: 'cap1.s100/1',
          name: 'Palco',
          kind: 'group',
          x: -28.8,
          y: -16.2,
          w: 1017.6,
          h: 572.4,
          children: [img('cap1.s100/2', bgShared, 0, 0, 1017.6, 572.4)],
        },
        ...smalls('cap1.s100', 0),
      ],
      fala('Fala do palco.'),
    ),
  );
  cap1.push(
    slide(
      'cap1.s101',
      [
        img('cap1.s101/0', bgPacked, 0, 0, 960, 540),
        ...smalls('cap1.s101', NS),
        img('cap1.s101/1', cgShared, 100, 40, 760, 410),
      ],
      fala('Fala da CG.'),
    ),
  );
  const chapters: [string, unknown[]][] = [
    ['cap1', cap1],
    ['cap2', [slide('cap2.s1', [img('cap2.s1/1', bgShared, 0, 0, 960, 540)], fala('Cap 2.'))]],
    ['cap3', [slide('cap3.s1', [img('cap3.s1/1', cgShared, 100, 40, 760, 410)], fala('Cap 3.'))]],
  ];
  p.characters = [{ id: 'ana', name: 'Ana', color: '#D2486C', icon, sprites: { feliz: pose } }];
  rmSync(join(dir, 'chapters', 'demo'), { recursive: true, force: true });
  for (const v of p.variables ?? []) if (v.chapter === 'demo') v.chapter = 'cap1';
  p.chapters = [];
  for (const [cid, list] of chapters) {
    mkdirSync(join(dir, 'chapters', cid), { recursive: true });
    writeFileSync(
      join(dir, 'chapters', cid, 'main.json'),
      JSON.stringify({ format: 'novelo/1', chapter: cid, section: 'main', slides: list }),
    );
    const ids = list.map((x) => (x as Json)['id']);
    p.chapters.push({
      id: cid,
      title: cid,
      start: ids[0],
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Principal', file: `chapters/${cid}/main.json`, slides: ids }],
    });
  }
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
  const bm = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8'));
  // o fundo e a CG compartilhados saem SOLTOS no itch (o motivo do PE55)
  expect(bm.images[bgShared].pack).toBeUndefined();
  expect(bm.images[cgShared].pack).toBeUndefined();
  expect(bm.images[bgPacked].pack).toBeDefined();
  files = { bg: bm.images[bgShared].file, cg: bm.images[cgShared].file };
  return { loose: r.outDir, itch };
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
  servers.push(srv);
  return `http://127.0.0.1:${port}/`;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-pe55-'));
  const b = await build();
  sites.itch = await serve(b.itch, PORTS.itch);
  sites.comum = await serve(b.loose, PORTS.comum);
}, 300_000);

afterAll(async () => {
  await browser?.close();
  for (const s of servers) s.close();
  if (work) rmSync(work, { recursive: true, force: true });
}, 60_000);

interface Hooks {
  __vnbobo: {
    slide(): string | null;
    screen?(): string;
    tapToPlay(): Promise<void>;
    goto(id: string): Promise<void>;
    game(): { save(slot: string): Promise<void> };
    objectPoint(id: string): { x: number; y: number };
  };
}
interface Rec {
  t0: number;
  busy: [number, boolean][];
  rev: number | null;
  text: number | null;
  loaded: number | null;
  blackText: number;
}

/** O gravador (rAF): o sinal, a revelação, a fala e o `<img>` alvo carregado (`complete` e `naturalWidth`). */
function recorder(o: { sid: string; target: string; text: string }): void {
  const rec: Rec = { t0: performance.now(), busy: [], rev: null, text: null, loaded: null, blackText: 0 };
  let busy = false;
  const tick = (): void => {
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
    if (rec.loaded === null || rec.rev === null || t - Math.max(rec.loaded, rec.rev) < 500) requestAnimationFrame(tick);
    else (window as unknown as { __rec: Rec }).__rec = rec;
  };
  requestAnimationFrame(tick);
}

async function coldContinue(site: 'itch' | 'comum', sid: string, target: string, text: string, file: string) {
  const url = sites[site];
  const ctx = await (browser as Browser).newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    locale: 'pt-BR',
    serviceWorkers: 'block',
  });
  try {
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    const toTitle = async (): Promise<void> => {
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
    };
    await toTitle();
    await page.evaluate(async (s) => (window as unknown as Hooks).__vnbobo.goto(s), sid);
    await page.waitForFunction((s) => (window as unknown as Hooks).__vnbobo.slide() === s, sid, {
      timeout: 60_000,
      polling: 50,
    });
    await page.evaluate(async () => (window as unknown as Hooks).__vnbobo.game().save('1'));
    await page.goto('about:blank');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Network.emulateNetworkConditions', SLOW);
    const reqs: string[] = [];
    cdp.on('Network.requestWillBeSent', (e) => {
      if (e.request.url.includes(file)) reqs.push(e.request.url);
    });
    await toTitle();
    await page.waitForTimeout(800);
    const pt = await page.evaluate(() => (window as unknown as Hooks).__vnbobo.objectPoint('menu.s1/1'));
    await page.evaluate(recorder, { sid, target, text });
    await page.touchscreen.tap(pt.x, pt.y);
    await page.waitForFunction(() => !!(window as unknown as { __rec?: Rec }).__rec, undefined, {
      timeout: 90_000,
      polling: 200,
    });
    const rec = await page.evaluate(() => (window as unknown as { __rec: Rec }).__rec);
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
    return { ...rec, busyFirst: first, maxHole, requests: reqs.length };
  } finally {
    await ctx.close();
  }
}

describe('PE55 — Edge, Slow 4G, Continuar frio: a fala não corre sobre o palco preto', () => {
  for (const site of ['itch', 'comum'] as const) {
    it(`${site}: (a) fundo solto num grupo palco e (c) CG solta — 0 quadro sem o alvo, 1 requisição, sinal sem buraco`, async (t) => {
      if (!browser) return t.skip();
      const a = await coldContinue(site, 'cap1.s100', 'cap1.s100/2', 'Fala do palco', files.bg);
      const c = await coldContinue(site, 'cap1.s101', 'cap1.s101/1', 'Fala da CG', files.cg);
      console.log(
        `[PE55] ${site}: ` +
          JSON.stringify({
            a: {
              rev: a.rev,
              loaded: a.loaded,
              black: a.blackText,
              req: a.requests,
              busy: a.busyFirst,
              hole: a.maxHole,
            },
            c: {
              rev: c.rev,
              loaded: c.loaded,
              black: c.blackText,
              req: c.requests,
              busy: c.busyFirst,
              hole: c.maxHole,
            },
          }),
      );
      for (const r of [a, c]) {
        expect(r.blackText).toBe(0);
        expect(r.requests).toBe(1);
        expect(r.rev).not.toBeNull();
        expect(r.rev as number).toBeLessThanOrEqual(REVEAL_MAX_MS);
        expect(r.busyFirst).not.toBeNull();
        expect(r.busyFirst as number).toBeLessThanOrEqual(1000);
        expect(r.maxHole).toBeLessThanOrEqual(150);
      }
    }, 240_000);
  }
});
