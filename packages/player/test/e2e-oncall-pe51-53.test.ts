// @vitest-environment node
/**
 * Depois da F8 — fechamento do plantão PE51–PE53 (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da 90f5214"): as
 * DUAS trilhas juntas (VIEW ↔ OFFLINE) num pacote do itch.io de verdade, no Microsoft Edge (Android emulado). Projeto
 * SINTÉTICO: a fixture `minimal` + o título desenhado de `f8-title-fixture.ts` (mais um botão "Capítulos") + o layout
 * `fala` da fixture `vn` SEM vaga de retrato (as poses da `ana` são citadas SÓ pela fala) + um lançador `menu` (título
 * e `menu.s2`, cujo toque abre o `cap1`) + um lançador PESADO `bonus` (galeria e cenas; a galeria REVÊ o `cap1`) + 3
 * capítulos (`cap1` leve; `cap2` com o slide frio: FUNDO de imagem + 8 imagens grandes + fala com pose; `cap3`). PNG de
 * ruído SEM pixel azul (canal azul ≤ 127). `vnbobo export --itch --agrupar-midia` (o comando da CLI, que monta o site com
 * o player deste código) → o zip DESCOMPACTADO e servido SEM Range (portas 6990–6999).
 *
 * 1. PE51 + PE53 (node): o resumo do export coerente com o zip (nada do "Fica fora do envio" no zip; a linha do
 *    `retained.json` vazio; o arquivo é `{"files":[]}`); `mediaPackIssues` = []; para TODO slide, todo arquivo
 *    agrupado de `playAssetIds(resolvido).shown` está num pacote cujo `sections` tem a seção dele (0 fora); a pose
 *    citada só pela fala do `cap2` num pacote com `cap2/a`;
 * 2. PE52 (Edge, Slow 4G, cache desligado): pausa › Carregar FRIO do título desenhado (o Continuar) → em TODA amostra
 *    (DOM + captura, ≤ 100 ms de mediana) 0 pixel azul; nenhuma amostra com o slide revelado (a fala, o ▶) antes do
 *    fundo ser `blob:`; "Carregando…" sem buraco até a revelação; 0 miss;
 * 3. PE53 (Edge, service worker): "Baixar capítulo" do `cap1` (leve) → os arquivos de mídia do registro só do `cap1` e
 *    do retorno (seções do `menu`), bytes ≤ esses + 5 %, 0 pacote do `bonus`; SEM REDE: Novo jogo → `menu.s2` → o
 *    `cap1` inteiro → de volta a `menu.s2`, 0 requisição falha e toda imagem completa.
 * Medidas em `local/.cache/f8l/oncall-e2e.ndjson` (privado). Pulado sem o Edge.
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
import {
  createSlideResolver,
  mediaPackIssues,
  playAssetIds,
  type BuildManifest,
  type Project,
  type Slide,
} from '@vnbobo/format';
import {
  ANDROID_UA,
  REPO_ROOT,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';

/** Portas do plantão PE51–PE53. */
const PORTS = [6990, 6991, 6992, 6993, 6994, 6995, 6996, 6997, 6998, 6999];
const CHAPTERS_BTN = 'menu.s1/6';
const EP = 'menu.s2';
const COLD = 'cap2.s5';
const COLD_IMAGES = 9; // fundo + 8
const CAP1 = ['cap1.s1', 'cap1.s2', 'cap1.s3', 'cap1.s4'];
const SLOW = { offline: false, latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 };
const aid = (i: number): string => (0x0ca1500000000 + i).toString(16).padStart(16, '0');
const ICON = aid(90001);
const FELIZ = aid(90002); // citada pela fala do cap1 e do cap3
const TRISTE = aid(90003); // citada SÓ pela fala do slide frio do cap2

let browser: Browser | null = null;
let work = '';
let base = '';
let itchDir = '';
let server: Server | null = null;
let packed: BuildManifest | null = null;
let exportText = '';
let zipNames: string[] = [];
let retained: string | null = null;

function record(kind: string, data: Record<string, unknown>): void {
  console.log(`[oncall-pe51-53] ${kind} ${JSON.stringify(data)}`);
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  const dir = join(REPO_ROOT, 'local', '.cache', 'f8l');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, 'oncall-e2e.ndjson'),
    `${JSON.stringify({ kind, at: new Date().toISOString(), ...data })}\n`,
    {
      flag: 'a',
    },
  );
}

/** Monta o projeto sintético e exporta pelo comando da CLI (itch.io, mídia agrupada). Devolve o caminho do zip. */
async function exportSynthetic(playerDist: string): Promise<string> {
  const sharp = (await import('sharp')).default;
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const { exportCommand } = await import('../../cli/src/commands/export.ts');
  const paths = vnboboPaths(work);
  const id = 'oncall-pe51-53';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const vn = JSON.parse(readFileSync(resolve(REPO_ROOT, 'packages/format/fixtures/vn/project.json'), 'utf8'));
  p.id = id;
  // o layout `fala` SEM as vagas de retrato: a pose não aparece no palco, só a fala a cita
  p.layouts = vn.layouts
    .filter((l: { id: string }) => l.id === 'fala')
    .map((l: { slots: { role?: string }[] }) => ({ ...l, slots: l.slots.filter((s) => s.role !== 'portrait') }));
  let seed = 0x1b873593;
  let n = 0;
  const addImage = async (side: number, a = aid(n++)): Promise<string> => {
    const raw = Buffer.alloc(side * side * 3);
    for (let k = 0; k < raw.length; k++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      raw[k] = k % 3 === 2 ? seed & 0x7f : seed & 0xff; // sem azul: o detector de pixel azul não confunde
    }
    const png = await sharp(raw, { raw: { width: side, height: side, channels: 3 } })
      .png()
      .toBuffer();
    writeFileSync(join(dir, 'assets', `${a}.png`), png);
    p.assets[a] = {
      kind: 'image',
      mime: 'image/png',
      file: `assets/${a}.png`,
      bytes: png.length,
      w: side,
      h: side,
      hasAlpha: false,
      originalName: `ruido-${a}.png`,
      origin: [],
    };
    return a;
  };
  for (const a of [ICON, FELIZ, TRISTE]) await addImage(96, a);
  p.characters = [{ id: 'ana', name: 'Ana', color: '#D2486C', icon: ICON, sprites: { feliz: FELIZ, triste: TRISTE } }];
  const fala = (expression: string, text = 'Fala sintética.') => ({
    layout: 'fala',
    line: { speaker: 'ana', runs: [{ text }], expression },
  });
  const slideOf = (sid: string, imgs: string[], extra: Record<string, unknown> = {}, side = 160) => ({
    id: sid,
    hidden: false,
    background: { type: 'solid', color: '#202830' },
    transition: { type: 'fade', ms: 300 },
    objects: imgs.map((a, k) => ({
      id: `${sid}/${k + 1}`,
      name: `Imagem ${k + 1}`,
      kind: 'image',
      x: 20 + (k % 4) * 230,
      y: 30 + Math.floor(k / 4) * 240,
      w: side,
      h: side,
      image: { asset: a },
    })),
    advance: { onClick: true, tapAnywhere: true },
    ...extra,
  });
  const chapters: { id: string; kind: 'launcher' | 'story'; secs: Record<string, unknown[]> }[] = [];
  // o retorno do cap1: `menu.s2` (o toque abre o cap1)
  const ep = slideOf(EP, [await addImage(160)], {
    advance: {
      onClick: true,
      tapAnywhere: true,
      tapActions: [{ do: 'startChapter', chapter: 'cap1', mode: 'start' }],
    },
  });
  chapters.push({
    id: 'cap1',
    kind: 'story',
    secs: {
      a: await Promise.all(
        CAP1.map(async (sid, k) => slideOf(sid, [await addImage(160)], k === 1 ? fala('feliz') : {})),
      ),
    },
  });
  const cap2: unknown[] = [];
  for (let k = 0; k < 6; k++) {
    const sid = `cap2.s${k + 1}`;
    if (sid !== COLD) {
      cap2.push(slideOf(sid, [await addImage(160)]));
      continue;
    }
    const bg = await addImage(400);
    const imgs: string[] = [];
    for (let j = 0; j < COLD_IMAGES - 1; j++) imgs.push(await addImage(400));
    cap2.push({
      ...slideOf(sid, imgs, fala('triste', 'Fala fria.'), 200),
      background: { type: 'image', image: { asset: bg }, mode: 'stretch' },
    });
  }
  chapters.push({ id: 'cap2', kind: 'story', secs: { a: cap2 } });
  chapters.push({
    id: 'cap3',
    kind: 'story',
    secs: {
      a: await Promise.all(
        [0, 1, 2].map(async (k) => slideOf(`cap3.s${k + 1}`, [await addImage(160)], k === 0 ? fala('feliz') : {})),
      ),
    },
  });
  // o lançador PESADO: nada do capítulo leva a ele; a 1ª cena da galeria REVÊ o cap1 (`replay`: não é retorno)
  const bonus: Record<string, unknown[]> = { galeria: [], cenas: [] };
  for (const sec of ['galeria', 'cenas'])
    for (let k = 0; k < 8; k++) {
      const sid = `bonus.s${(sec === 'galeria' ? 1 : 11) + k}`;
      const extra =
        sec === 'galeria' && k === 0
          ? { advance: { onClick: true, tapActions: [{ do: 'startChapter', chapter: 'cap1', mode: 'replay' }] } }
          : {};
      (bonus[sec] as unknown[]).push(slideOf(sid, [await addImage(300)], extra, 300));
    }
  chapters.push({ id: 'bonus', kind: 'launcher', secs: bonus });
  rmSync(join(dir, 'chapters', 'demo'), { recursive: true, force: true });
  for (const v of p.variables ?? []) if (v.chapter === 'demo') v.chapter = 'cap1';
  p.chapters = [];
  for (const ch of chapters) {
    mkdirSync(join(dir, 'chapters', ch.id), { recursive: true });
    const sections = [];
    for (const [sec, list] of Object.entries(ch.secs)) {
      writeFileSync(
        join(dir, 'chapters', ch.id, `${sec}.json`),
        JSON.stringify({ format: 'novelo/1', chapter: ch.id, section: sec, slides: list }),
      );
      sections.push({
        id: sec,
        title: sec,
        file: `chapters/${ch.id}/${sec}.json`,
        slides: list.map((x) => (x as { id: string }).id),
      });
    }
    p.chapters.push({
      id: ch.id,
      title: ch.id,
      start: sections[0]?.slides[0],
      kind: ch.kind,
      onEnd: 'endShow',
      sections,
    });
  }
  p.start = EP;
  withDesignedTitle(p);
  // o `menu` (do título desenhado) ganha a seção `ep`
  p.chapters[0].sections.push({ id: 'ep', title: 'ep', file: 'chapters/menu/ep.json', slides: [EP] });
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
  writeFileSync(
    join(dir, 'chapters', 'menu', 'ep.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'menu', section: 'ep', slides: [ep] }),
  );
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  const out = join(work, 'jogo-itch.zip');
  const lines: string[] = [];
  const io = {
    out: (l: string) => lines.push(l),
    err: (l: string) => lines.push(`ERR ${l}`),
  };
  const code = await exportCommand(
    id,
    io as never,
    {
      kind: 'itch-zip',
      out,
      packMedia: 'always',
      build: { paths, playerDist, engine: { version: '0.0.0' }, now: () => new Date('2026-10-31T12:00:00.000Z') },
    } as never,
  );
  exportText = lines.join('\n');
  if (code !== 0) throw new Error(`export falhou (${code}):\n${exportText}`);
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
  throw new Error('portas 6990–6999 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  work = mkdtempSync(join(tmpdir(), 'vnbobo-oncall-pe51-53-'));
  const zip = await exportSynthetic(await buildPlayerOnce());
  const z = unzipSync(readFileSync(zip));
  zipNames = Object.keys(z);
  itchDir = join(work, 'itch');
  for (const [name, bytes] of Object.entries(z)) {
    const abs = join(itchDir, ...name.split('/'));
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, bytes);
  }
  packed = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
  const r = z['game/retained.json'];
  retained = r ? Buffer.from(r).toString('utf8') : null;
  rmSync(zip, { force: true });
  rmSync(join(work, 'projects'), { recursive: true, force: true });
  base = await serve(itchDir);
}, 900_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  if (work) rmSync(work, { recursive: true, force: true });
}, 180_000);

/** O projeto e todos os slides do site descompactado; o resolvedor. */
function siteSlides(): { project: Project; sections: Map<string, string[]>; resolve: (id: string) => Set<string> } {
  const pk = packed as BuildManifest;
  const project = JSON.parse(readFileSync(join(itchDir, 'game', 'project.json'), 'utf8')) as Project;
  const byId = new Map<string, Slide>();
  const sections = new Map<string, string[]>();
  for (const [key, files] of Object.entries(pk.sections)) {
    const ids: string[] = [];
    for (const f of files) {
      const j = JSON.parse(readFileSync(join(itchDir, 'game', f), 'utf8')) as { slides: Slide[] };
      for (const s of j.slides) {
        byId.set(s.id, s);
        ids.push(s.id);
      }
    }
    sections.set(key, ids);
  }
  const resolver = createSlideResolver((id) => byId.get(id));
  return {
    project,
    sections,
    resolve: (id) => {
      const a = playAssetIds(resolver.resolve(project, id), project);
      return new Set([...a.shown, ...a.dynamic]);
    },
  };
}

describe('plantão PE51–PE53 — ponta a ponta no pacote do itch.io', () => {
  it('PE51 + PE53 (node): resumo do export = zip; 0 imagem citada fora do sections; a pose da fala agrupada', (t) => {
    if (!browser || !packed) return t.skip();
    const pk = packed;
    const fora = exportText.split('\n').filter((l) => l.includes('Fica fora do envio'));
    const listed = fora.flatMap((l) => l.replace(/^.*Fica fora do envio:\s*/, '').split(/,\s*/)).filter(Boolean);
    const { project, sections } = siteSlides();
    const byId = new Map<string, Slide>();
    for (const files of Object.values(pk.sections))
      for (const f of files)
        for (const s of (JSON.parse(readFileSync(join(itchDir, 'game', f), 'utf8')) as { slides: Slide[] }).slides)
          byId.set(s.id, s);
    const resolver = createSlideResolver((id) => byId.get(id));
    const outside: string[] = [];
    let checked = 0;
    for (const [key, ids] of sections)
      for (const id of ids) {
        const shown = playAssetIds(resolver.resolve(project, id), project).shown;
        for (const [k, b] of Object.entries(pk.images)) {
          if (!b.pack || !shown.has(k.slice(0, 16))) continue;
          checked++;
          if (!(pk.packs?.[b.pack.file]?.sections ?? []).includes(key)) outside.push(`${id} → ${k}`);
        }
      }
    const triste = Object.entries(pk.images).find(([k]) => k.startsWith(TRISTE))?.[1];
    const m = {
      zipFiles: zipNames.length,
      packs: Object.keys(pk.packs ?? {}).length,
      fora,
      listedInZip: listed.filter((p) => zipNames.includes(p.trim())),
      retainedLine: exportText.includes('game/retained.json: vazio (nenhum pedaço retido)'),
      retained,
      issues: mediaPackIssues(pk),
      checked,
      outside,
      tristePack: triste?.pack ? (pk.packs?.[triste.pack.file]?.sections ?? []) : null,
    };
    record('export', m);
    expect(m.packs).toBeGreaterThan(3);
    expect(m.listedInZip).toEqual([]);
    for (const l of fora) expect(l).not.toContain('retained.json');
    expect(m.retainedLine).toBe(true);
    expect(retained).toBe('{"files":[]}');
    expect(m.issues).toEqual([]);
    expect(checked).toBeGreaterThan(20);
    expect(outside).toEqual([]);
    // a pose citada só pela fala do slide frio: agrupada com a seção do cap2 no índice
    expect(m.tristePack).toContain('cap2/a');
  });

  it('PE52: Carregar frio em Slow 4G — 0 pixel azul, nada revelado (fala/▶) antes do fundo, sinal sem buraco', async (t) => {
    if (!browser) return t.skip();
    const ctx: BrowserContext = await browser.newContext({
      viewport: { width: 800, height: 360 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      userAgent: ANDROID_UA,
      locale: 'pt-BR',
      serviceWorkers: 'block',
    });
    try {
      const page = await ctx.newPage();
      const cdp: CDPSession = await ctx.newCDPSession(page);
      await cdp.send('Network.enable');
      const warns: string[] = [];
      page.on('console', (m) => warns.push(m.text()));
      const toTitle = async (): Promise<void> => {
        await page.goto(base);
        await page.waitForFunction(
          () => window.__vnbobo?.screen?.() === 'tap' || !!window.__vnbobo?.slide(),
          undefined,
          {
            timeout: 120_000,
            polling: 50,
          },
        );
        if (await page.evaluate(() => window.__vnbobo?.screen?.() === 'tap'))
          await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
        await waitSlide(page, TITLE, 120_000);
      };
      // o save no slide frio (rede normal)
      await toTitle();
      await page.evaluate((c) => window.__vnbobo?.goto(c), COLD);
      await waitSlide(page, COLD, 60_000);
      await page.evaluate(async () =>
        (window.__vnbobo as unknown as { game(): { save(slot: string): Promise<void> } }).game().save('1'),
      );
      await page.goto('about:blank');
      await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
      await cdp.send('Network.emulateNetworkConditions', SLOW);
      await toTitle();
      await page.waitForTimeout(800);
      const pt = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.cont);
      if (!pt) throw new Error('Continuar sem ponto');
      const sharp = (await import('sharp')).default;
      type S = {
        t: number;
        revealed: boolean;
        busy: boolean;
        bgBlob: boolean;
        blob: number;
        miss: number;
        text: boolean;
      };
      const samples: S[] = [];
      const shots: string[] = [];
      const t0 = Date.now();
      await page.touchscreen.tap(pt.x, pt.y);
      while (Date.now() - t0 < 90_000) {
        const x = await page.evaluate((cold) => {
          const root = document.querySelector(`[data-nv-slide="${cold}"]`);
          const revealed = !!root && getComputedStyle(root).visibility !== 'hidden';
          const els = root ? [...root.querySelectorAll('img, image')] : [];
          const src = (e: Element): string => e.getAttribute('src') ?? e.getAttribute('href') ?? '';
          const bg = root?.querySelector('pattern image');
          return {
            revealed,
            busy: !!document.querySelector('.nvp-busy'),
            bgBlob: !!bg && src(bg).startsWith('blob:'),
            blob: els.filter((e) => src(e).startsWith('blob:')).length,
            miss: els.filter((e) => src(e).startsWith('data:image/png') && !src(e).includes('#')).length,
            text: revealed && (document.querySelector('.nvp-host')?.textContent ?? '').includes('Fala fria'),
          };
        }, COLD);
        const shot = (await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })) as {
          data: string;
        };
        samples.push({ t: Date.now() - t0, ...x });
        shots.push(shot.data);
        if (x.revealed && x.blob >= COLD_IMAGES && samples.filter((s) => s.revealed).length > 5) break;
      }
      let blueFrames = 0;
      let blueMax = 0;
      for (const b64 of shots) {
        const { data, info } = await sharp(Buffer.from(b64, 'base64')).raw().toBuffer({ resolveWithObject: true });
        // conta só blocos 2×2 azuis: a provisória pintava retângulos CHEIOS; as franjas do ClearType no texto da
        // fala (1 px de largura) também passam no limiar e, com a máquina carregada, entravam na conta (01/11)
        const ch = info.channels;
        const blue = (x: number, y: number): boolean => {
          const k = (y * info.width + x) * ch;
          return (data[k + 2] as number) >= 150 && (data[k] as number) <= 60 && (data[k + 1] as number) <= 60;
        };
        let nb = 0;
        for (let y = 0; y + 1 < info.height; y++)
          for (let x = 0; x + 1 < info.width; x++)
            if (blue(x, y) && blue(x + 1, y) && blue(x, y + 1) && blue(x + 1, y + 1)) nb++;
        if (nb > 0) blueFrames++;
        blueMax = Math.max(blueMax, nb);
      }
      const rev = samples.find((s) => s.revealed);
      const busy0 = samples.find((s) => s.busy);
      const gaps = samples.slice(1).map((s, i) => s.t - (samples[i] as S).t);
      const m = {
        samples: samples.length,
        medianGapMs: [...gaps].sort((a, b) => a - b)[gaps.length >> 1] ?? 0,
        revealMs: rev?.t,
        revealedBeforeBg: samples.filter((s) => s.revealed && !s.bgBlob).length,
        textMs: samples.find((s) => s.text)?.t ?? null,
        allMs: samples[samples.length - 1]?.t,
        blueFrames,
        blueMax,
        busyFirstMs: busy0?.t,
        holes: samples.filter((s) => busy0 && rev && s.t >= busy0.t && s.t < rev.t && !s.busy).length,
        missFrames: samples.filter((s) => s.miss > 0).length,
        missWarnings: warns.filter((w) => /pedida antes de pronta/.test(w)).length,
      };
      record('pe52-cold-load', m);
      expect(m.medianGapMs).toBeLessThanOrEqual(100);
      expect(rev).toBeDefined();
      expect(m.blueFrames).toBe(0);
      expect(m.revealedBeforeBg).toBe(0);
      expect(m.busyFirstMs as number).toBeLessThanOrEqual(1000);
      expect(m.holes).toBe(0);
      expect(m.missFrames).toBe(0);
      expect(m.missWarnings).toBe(0);
    } finally {
      await ctx.close();
    }
  }, 300_000);

  it('PE53: Baixar capítulo do cap1 — só o capítulo + o retorno; sem rede até a volta ao menu', async (t) => {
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
      const toTitle = async (): Promise<void> => {
        await waitReady(page);
        await page.waitForFunction(
          () => window.__vnbobo?.screen?.() === 'tap' || !!window.__vnbobo?.slide(),
          undefined,
          {
            timeout: 120_000,
            polling: 50,
          },
        );
        if (await page.evaluate(() => window.__vnbobo?.screen?.() === 'tap'))
          await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
        await waitSlide(page, TITLE, 60_000);
      };
      await page.goto(`${base}?sw=1&seed=oc53`);
      await waitReady(page);
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
      await toTitle();
      await page.waitForTimeout(1500);
      const pt = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, CHAPTERS_BTN);
      if (!pt) throw new Error('Capítulos sem ponto');
      await page.touchscreen.tap(pt.x, pt.y);
      await page.waitForSelector('[data-nv-action="offline-download-cap1"]', { timeout: 30_000 });
      await page.locator('[data-nv-action="offline-download-cap1"]').first().scrollIntoViewIfNeeded();
      await tapSelector(page, '[data-nv-action="offline-download-cap1"]');
      await page.waitForSelector('[data-nv-action="offline-confirm-cap1"]', { timeout: 120_000 });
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
        { timeout: 180_000 },
      );
      // o REGISTRO do download: os arquivos que o capítulo diz ter baixado
      const recordUrls = await page.evaluate(async () => {
        const c = await caches.open('novelo-offline');
        const out: string[] = [];
        for (const r of await c.keys()) {
          const rec = (await (await c.match(r))?.json()) as { urls?: string[] } | undefined;
          out.push(...(rec?.urls ?? []));
        }
        return [...new Set(out.map((u) => new URL(u).pathname.replace(/^\/game\//, '')))];
      });
      // o permitido: pacotes cujo índice cita o cap1 ou o menu; arquivos soltos que um slide do cap1/menu cita
      const { sections, resolve: assetsOf } = siteSlides();
      const allowedKeys = [...sections.keys()].filter((k) => k.startsWith('cap1/') || k.startsWith('menu/'));
      const cited = new Set<string>();
      for (const k of allowedKeys) for (const id of sections.get(k) ?? []) for (const a of assetsOf(id)) cited.add(a);
      const looseByFile = new Map<string, { asset: string; bytes: number }>();
      for (const [k, b] of Object.entries(pk.images))
        if (!b.pack) looseByFile.set(b.file, { asset: k.slice(0, 16), bytes: b.bytes });
      const sizeOf = (f: string): number => statSync(join(itchDir, 'game', ...f.split('/'))).size;
      const media = recordUrls.filter((u) => u.startsWith('media/'));
      const allowed = (f: string): boolean => {
        const info = pk.packs?.[f];
        if (info) return (info.sections ?? []).some((s) => allowedKeys.includes(s));
        const l = looseByFile.get(f);
        return !!l && cited.has(l.asset);
      };
      const allowedTotal =
        Object.entries(pk.packs ?? {})
          .filter(([f]) => allowed(f))
          .reduce((s, [f]) => s + sizeOf(f), 0) +
        [...looseByFile.entries()].filter(([, l]) => cited.has(l.asset)).reduce((s, [f]) => s + sizeOf(f), 0);
      const mediaBytes = media.reduce((s, f) => s + sizeOf(f), 0);
      const bonusPackBytes = Object.entries(pk.packs ?? {})
        .filter(([, i]) => (i.sections ?? []).every((s) => s.startsWith('bonus/')))
        .reduce((s, [f]) => s + sizeOf(f), 0);
      const bonusOnly = media.filter((f) => (pk.packs?.[f]?.sections ?? ['x']).every((s) => s.startsWith('bonus/')));
      await page.waitForTimeout(1500);
      await page.reload();
      await toTitle();
      await page.waitForTimeout(1000);
      // SEM REDE: Novo jogo → menu.s2 → o cap1 inteiro → de volta a menu.s2
      await ctx.setOffline(true);
      log.failedRequests.length = 0;
      const ng = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(id) ?? null, TITLE_BUTTONS.newGame);
      if (!ng) throw new Error('Novo jogo sem ponto');
      await page.touchscreen.tap(ng.x, ng.y);
      await waitSlide(page, EP, 30_000);
      const visited = [EP];
      let bad = 0;
      let images = 0;
      for (const id of [...CAP1, EP]) {
        await page.waitForTimeout(400);
        for (let i = 0; i < 6; i++) {
          const free = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
          await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 300);
          try {
            await waitSlide(page, id, 4000);
            break;
          } catch {
            // o toque pode cair na transição ou terminar a fala: de novo
          }
        }
        await waitSlide(page, id, 5000);
        visited.push(id);
        await page.waitForTimeout(300);
        const st = await page.evaluate(async () => {
          const urls = [...document.querySelectorAll('.nvp-host svg image, .nvp-host img')]
            .map((e) => e.getAttribute('href') ?? e.getAttribute('xlink:href') ?? e.getAttribute('src') ?? '')
            .filter((u) => u && !u.startsWith('data:image/svg'));
          let nbad = 0;
          for (const u of urls) {
            const im = new Image();
            im.src = u;
            try {
              await im.decode();
              if (!(im.naturalWidth > 1)) nbad++;
            } catch {
              nbad++;
            }
          }
          return { n: urls.length, bad: nbad };
        });
        bad += st.bad;
        images += st.n;
      }
      await ctx.setOffline(false);
      const m = {
        question,
        recordFiles: recordUrls.length,
        mediaFiles: media.length,
        mediaBytes,
        allowedTotal,
        bonusPackBytes,
        foreign: media.filter((f) => !allowed(f)),
        bonusOnly,
        visited,
        images,
        bad,
        offlineFailed: [...log.failedRequests],
        pageErrors: [...log.pageErrors],
      };
      record('pe53-download', m);
      expect(question).toMatch(/^Baixar .+ para jogar sem internet\?/);
      expect(m.mediaFiles).toBeGreaterThan(0);
      expect(m.foreign).toEqual([]);
      expect(m.bonusOnly).toEqual([]);
      expect(m.mediaBytes).toBeLessThanOrEqual(Math.ceil(allowedTotal * 1.05));
      expect(m.mediaBytes).toBeLessThan(bonusPackBytes / 2);
      expect(m.offlineFailed).toEqual([]);
      expect(m.bad).toBe(0);
      expect(m.images).toBeGreaterThan(0);
      expect(m.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 600_000);
});
