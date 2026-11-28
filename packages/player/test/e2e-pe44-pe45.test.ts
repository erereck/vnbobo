// @vitest-environment node
/**
 * Depois da F8 — PE44 e PE45 (trilha BOOT) no Microsoft Edge, num SITE DE VERDADE (`buildSite` da CLI sobre uma cópia
 * SINTÉTICA da fixture `minimal`), player de PRODUÇÃO. Servidor na faixa da trilha (6730–6739); cada cenário num
 * contexto NOVO do Playwright (perfil vazio: sem service worker, sem caches). Rede cortada pela emulação do CDP
 * (`Network.emulateNetworkConditions`) + `setOffline`.
 *
 * O jogo sintético: o capítulo `demo` da fixture com (1) uma pausa DESENHADA (`demo.s260`, botão "Voltar" que retoma) e
 * (2) uma seção própria `extra` (`demo.s261`, um pedaço que só é buscado quando o jogo chega lá); o 1º slide
 * (`demo.s256`) vai a ela com um toque.
 *
 * PE44: perfil novo, `?sw=1`, UMA visita (até o título) → sem rede → recarregar: o título abre (≤ 3 s) e o Novo jogo
 * entra no 1º slide com as imagens; sem rede, a seção nunca baixada: 5 toques = 1 aviso na tela; a rede volta → o toque
 * seguinte entra. Sem service worker: cada arquivo de `game/` pedido UMA vez (nada a mais). 2ª visita (já controlada):
 * nenhum arquivo pedido duas vezes.
 * PE45: 800×360 → pausa desenhada → 360×800: `.nvp-reading` falso, "Gire o celular" visível e por cima de todo botão do
 * player; → 800×360: o mesmo slide, a pausa com o botão ≥ 44 px. Sem pausa, em pé: o modo leitura de sempre.
 * Números no console (`[PE44]`, `[PE45]`).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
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
} from './support/edge.ts';

const PORTS = [6730, 6731, 6732, 6733, 6734, 6735, 6736, 6737, 6738, 6739];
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
};

const temps: string[] = [];
let browser: Browser | null = null;
let server: Server | null = null;
let base = '';
/** Pedidos ao servidor (caminho), na ordem. */
const hits: string[] = [];

async function listen(s: Server): Promise<number> {
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      s.once('error', () => done(false));
      s.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return port;
  }
  throw new Error('portas 6730–6739 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-e2e-pe44-'));
  temps.push(root);
  const paths = vnboboPaths(root);
  const id = 'pe44-sintetico';
  const dir = join(paths.projects, id);
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  p.id = id;
  const secPath = join(dir, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as SectionFile;
  // 1º slide: um toque vai à seção `extra`
  const s256 = sec.slides.find((x) => x.id === 'demo.s256') as Slide;
  s256.advance = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'goto', slide: 'demo.s261' }] };
  // pausa desenhada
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
  } as unknown as Slide);
  const ch = p.chapters[0] as Project['chapters'][number] & { pauseSlide?: string };
  const main = ch.sections[0] as { slides: string[]; hidden?: string[] };
  main.slides.push('demo.s260');
  main.hidden = [...(main.hidden ?? []), 'demo.s260'];
  ch.pauseSlide = 'demo.s260';
  // a seção nunca baixada
  ch.sections.push({ id: 'extra', title: 'Extra', file: 'chapters/demo/extra.json', slides: ['demo.s261'] });
  const extra = {
    format: sec.format,
    chapter: 'demo',
    section: 'extra',
    slides: [
      {
        id: 'demo.s261',
        hidden: false,
        background: { type: 'solid', color: '#304050' },
        objects: [],
        advance: { onClick: false },
      },
    ],
  };
  writeFileSync(join(dir, 'chapters', 'demo', 'extra.json'), JSON.stringify(extra));
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(secPath, JSON.stringify(sec));
  const r = await buildSite(id, {
    paths,
    playerDist: playerDir,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-31T12:00:00.000Z'),
  }).catch((e: unknown) => {
    const issues = (e as { issues?: readonly string[] }).issues ?? [];
    throw new Error([e instanceof Error ? e.message : String(e), ...issues].join('\n'));
  });
  const site = r.outDir;
  server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    hits.push(path);
    let rel = path.slice(1);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    const abs = normalize(join(site, rel));
    if (!abs.startsWith(site + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', MIME[extname(abs)] ?? 'application/octet-stream');
    res.setHeader('cache-control', 'no-cache');
    res.end(readFileSync(abs));
  });
  base = `http://127.0.0.1:${await listen(server)}/`;
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done) => (server ? server.close(() => done()) : done()));
  for (const t of temps) rmSync(t, { recursive: true, force: true });
}, 120_000);

function swContext(b: Browser, sw: 'allow' | 'block' = 'allow'): Promise<BrowserContext> {
  return b.newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: sw,
  });
}

async function setNetwork(ctx: BrowserContext, page: Page, online: boolean): Promise<void> {
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', {
    offline: !online,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  await ctx.setOffline(!online);
}

/** Os caminhos de `game/` nos caches do service worker. */
function cachedGame(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    const out: string[] = [];
    for (const n of await caches.keys())
      for (const r of await (await caches.open(n)).keys()) {
        const p = new URL(r.url).pathname;
        if (p.includes('/game/')) out.push(p);
      }
    return out.sort();
  });
}

/** Conta os avisos (toasts) com o texto dado que APARECEREM daqui em diante. */
async function countToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __toasts: string[] };
    w.__toasts = [];
    new MutationObserver((list) => {
      for (const m of list)
        for (const n of m.addedNodes)
          if (n instanceof HTMLElement && n.classList.contains('nvp-toast')) w.__toasts.push(n.textContent ?? '');
    }).observe(document.body, { childList: true, subtree: true });
  });
}
const toasts = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);

const gameHits = (from: number): string[] => hits.slice(from).filter((h) => h.startsWith('/game/'));
const dupes = (list: readonly string[]): string[] => list.filter((h, i) => list.indexOf(h) !== i);

describe('PE44 — offline depois de UMA visita', () => {
  it('perfil novo, ?sw=1: 1 visita ao título → sem rede → recarregar abre o título e o Novo jogo entra', async (t) => {
    if (!browser) return t.skip();
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      const h0 = hits.length;
      await page.goto(`${base}?sw=1`);
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
      // o aquecimento termina sozinho: espera o par e o pedaço do começo no cache
      await page.waitForFunction(
        async () => {
          const paths: string[] = [];
          for (const n of await caches.keys())
            for (const r of await (await caches.open(n)).keys()) paths.push(new URL(r.url).pathname);
          return (
            paths.some((p) => p.endsWith('/game/build.json')) && paths.some((p) => p.endsWith('/game/project.json'))
          );
        },
        undefined,
        { timeout: 20_000, polling: 200 },
      );
      await page.waitForTimeout(1500);
      const cached = await cachedGame(page);
      const visit1 = gameHits(h0);
      console.log(
        '[PE44] 1ª visita: pedidos game/',
        visit1.length,
        'repetidos (o aquecimento):',
        dupes(visit1).length,
        'no cache:',
        cached,
      );
      // sem rede → recarregar
      await setNetwork(ctx, page, false);
      const t0 = Date.now();
      await page.reload();
      await waitReady(page);
      const readyMs = Date.now() - t0;
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      const titleMs = Date.now() - t0;
      console.log('[PE44] sem rede: pronto em', readyMs, 'ms; título em', titleMs, 'ms');
      expect(titleMs).toBeLessThanOrEqual(3000);
      // Novo jogo → o 1º slide, com as imagens
      await tapSelector(page, '[data-nv-action="new-game"]');
      await waitSlide(page, 'demo.s256', 10_000);
      await page.waitForTimeout(500);
      const imgs = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLImageElement>('.nvp-host img')].map((i) => i.naturalWidth),
      );
      console.log('[PE44] sem rede, 1º slide: imagens naturalWidth', imgs);
      expect(imgs.length).toBeGreaterThan(0);
      expect(imgs.every((w) => w > 0)).toBe(true);
      // a seção nunca baixada, sem rede: 5 toques = 1 aviso
      await countToasts(page);
      const free = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
      for (let i = 0; i < 5; i++) {
        await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 200);
        await page.waitForTimeout(400);
      }
      const all = await toasts(page);
      const shown = all.filter((x) => x === OFFLINE_SECTION_TEXT).length;
      const onScreen = await page.evaluate(() => document.querySelector('.nvp-toast')?.textContent ?? '');
      console.log('[PE44] seção nunca baixada sem rede: 5 toques →', all.length, 'aviso(s):', JSON.stringify(all));
      expect(shown).toBe(1);
      // nenhum outro aviso por toque (antes: "o próximo slide não carregou" a cada toque)
      expect(all).toHaveLength(1);
      expect(onScreen).toBe(OFFLINE_SECTION_TEXT);
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('demo.s256');
      // a rede volta → o toque seguinte entra
      await setNetwork(ctx, page, true);
      await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 200);
      await waitSlide(page, 'demo.s261', 10_000);
      expect((await toasts(page)).filter((x) => x === OFFLINE_SECTION_TEXT)).toHaveLength(1);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 180_000);

  it('2ª visita (já controlada): nenhum arquivo de game/ pedido duas vezes; sem rede abre como hoje', async (t) => {
    if (!browser) return t.skip();
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      await page.goto(`${base}?sw=1`);
      await waitReady(page);
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
      await page.waitForTimeout(2000);
      const h0 = hits.length;
      await page.reload();
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      await page.waitForTimeout(1500);
      const visit2 = gameHits(h0);
      console.log('[PE44] 2ª visita: pedidos game/', visit2.length, 'repetidos:', dupes(visit2));
      expect(dupes(visit2)).toEqual([]);
      await setNetwork(ctx, page, false);
      await page.reload();
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
    } finally {
      await ctx.close();
    }
  }, 120_000);

  it('sem service worker: cada arquivo de game/ pedido uma vez (nenhuma requisição a mais)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await swContext(browser, 'block');
    try {
      const page = await ctx.newPage();
      const h0 = hits.length;
      await page.goto(`${base}?sw=1`);
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitScreen(page, 'title');
      await page.waitForTimeout(2500);
      const visit = gameHits(h0);
      console.log('[PE44] sem SW: pedidos game/', visit.length, 'repetidos:', dupes(visit));
      expect(visit.length).toBeGreaterThan(0);
      expect(dupes(visit)).toEqual([]);
      expect(await page.evaluate(() => navigator.serviceWorker?.controller ?? null)).toBeNull();
    } finally {
      await ctx.close();
    }
  }, 120_000);
});

/** O estado do PE45 na tela. */
function probe(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector('.nvp-root') as HTMLElement;
    const g = window.__vnbobo?.game?.() as { paused: boolean; view?: { slide: { id: string } } } | null;
    const after = getComputedStyle(root, '::after');
    const btn = [...document.querySelectorAll('[data-nv-id="demo.s260/1"]')].map((e) => {
      const r = (e as HTMLElement).getBoundingClientRect();
      return [Math.round(r.width), Math.round(r.height)];
    });
    // botões do player visíveis e quem está no centro de cada um (o "Gire o celular" é o ::after da raiz)
    const controls = [...root.querySelectorAll<HTMLElement>('button, .nvp-btn, .nvp-pausebtn')]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return { id: e.getAttribute('data-nv-action') ?? e.className, onTop: !!top && (top === e || e.contains(top)) };
      });
    return {
      reading: root.classList.contains('nvp-reading'),
      paused: g?.paused ?? null,
      view: g?.view?.slide.id ?? null,
      slide: window.__vnbobo?.slide() ?? null,
      rotate: after.content,
      rotateZ: after.zIndex,
      btn,
      controls,
    };
  });
}

describe('PE45 — pausa desenhada aberta e o celular em pé', () => {
  it('800×360 → pausa → 360×800: sem modo leitura, "Gire o celular" por cima; → 800×360: a pausa ≥ 44 px', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`${base}?slide=demo.s257`);
      await waitReady(page);
      await page.evaluate(() => window.__vnbobo?.tapToPlay?.());
      await waitSlide(page, 'demo.s257');
      await page.waitForTimeout(600);
      // sem pausa, em pé: o modo leitura de sempre
      await page.setViewportSize({ width: 360, height: 800 });
      await page.waitForTimeout(600);
      const standNoPause = await probe(page);
      expect(standNoPause.reading).toBe(true);
      await page.setViewportSize({ width: 800, height: 360 });
      await page.waitForTimeout(600);
      // a pausa desenhada
      await page.evaluate(() => (window.__vnbobo?.game?.() as { pause(): void }).pause());
      await page.waitForFunction(
        () => (window.__vnbobo?.game?.() as { view?: { slide: { id: string } } }).view?.slide.id === 'demo.s260',
      );
      await page.waitForTimeout(400);
      const lying = await probe(page);
      await page.setViewportSize({ width: 360, height: 800 });
      await page.waitForTimeout(800);
      const standing = await probe(page);
      console.log('[PE45] em pé com a pausa:', JSON.stringify(standing));
      expect(standing.reading).toBe(false);
      expect(standing.rotate).toContain('Gire o celular');
      expect(standing.paused).toBe(true);
      expect(standing.controls.filter((c) => c.onTop)).toEqual([]);
      await page.setViewportSize({ width: 800, height: 360 });
      await page.waitForTimeout(800);
      const back = await probe(page);
      console.log('[PE45] deitado de novo:', JSON.stringify({ lying: lying.btn, back: back.btn, slide: back.slide }));
      expect(back.slide).toBe('demo.s257');
      expect(back.view).toBe('demo.s260');
      expect(back.reading).toBe(false);
      expect(back.rotate === 'none' || back.rotate === 'normal').toBe(true);
      expect(back.btn.length).toBe(1);
      expect(Math.min(...(back.btn[0] as number[]))).toBeGreaterThanOrEqual(44);
      expect(errors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
