// @vitest-environment node
/**
 * W17 (caça a bugs pelo uso real) — o "Baixar capítulo" e a abertura do player no Microsoft Edge com o SERVICE WORKER
 * de verdade (`?sw=1`, Android emulado 800×360, toques reais), sobre o build de PRODUÇÃO do player e o jogo SINTÉTICO
 * da R1 (`runtime/test/dom-f7-version-support.ts`, pedaços com hash no nome, como o `vnbobo build`):
 * - J06: 1ª visita (origem nova) a um jogo de 1 capítulo — o título ganha "Capítulos" quando o SW assume, sem recarregar;
 * - J02: capítulo baixado na versão A; o autor publica a B; o jogador abre ONLINE uma vez (o SW troca o par do cache);
 *   sem internet, recarrega › Continuar → joga a versão BAIXADA (antes: "Sem conexão — Esta parte do jogo ainda não
 *   foi baixada");
 * - J03: capítulo baixado e a rede "que não anda" (cada `game/*.json` leva 25 s): o título e o 1º slide sem esperar;
 * - J09: o JavaScript do player atrasado: "Carregando…" na tela já no 1º segundo (antes: tela preta).
 * Pulado sem o Edge. Números no console (`[W17]`).
 */
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { makeVersion, publish, sid } from '../../runtime/test/dom-f7-version-support.ts';
import {
  ANDROID_UA,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
} from './support/edge.ts';
import { serveVersions, tempDir, writeGame, type VersionServer } from './e2e-f7-site.ts';

const EIGHT = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];

let browser: Browser | null = null;
let playerDir: string | null = null;
const tmp = tempDir('vnbobo-w17-sites-');
const servers: VersionServer[] = [];
let siteA = '';
let siteB = '';

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  playerDir = await buildPlayerOnce();
  const va = makeVersion({ label: 'A', slides: EIGHT });
  const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s1', 's5'] });
  siteA = writeGame(join(tmp.dir, 'a'), publish(va), [va]);
  siteB = writeGame(join(tmp.dir, 'b'), publish(vb), [vb]);
}, 300_000);

afterAll(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  tmp.dispose();
}, 180_000);

async function serve(dir: string): Promise<VersionServer> {
  const s = await serveVersions(playerDir as string, dir);
  servers.push(s);
  return s;
}

/** Android COM service worker (o `androidContext` bloqueia). */
function swContext(b: Browser): Promise<BrowserContext> {
  return b.newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent: ANDROID_UA,
    locale: 'pt-BR',
    serviceWorkers: 'allow',
  });
}

const action = (page: Page, id: string): string => `[data-nv-action="${id}"]`;
const has = (page: Page, sel: string): Promise<boolean> =>
  page
    .locator(sel)
    .count()
    .then((n) => n > 0);
const statusText = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.nvp-offline-status')?.textContent ?? '');

/**
 * O aviso do título sobre a versão baixada (`.nvp-offline-stale`) — ASSÍNCRONO de propósito: desde a W18 ele espera a
 * conferência dos capítulos baixados (`adoptUnchangedDownloads`: um capítulo de outro build com o mesmo conteúdo não
 * ganha aviso). Ler logo que o título aparece era uma corrida (18 ms, medido pelo verificador). Espera até `ms`; sem
 * aviso, `''`.
 */
async function noticeText(page: Page, ms = 10_000): Promise<string> {
  await page
    .waitForFunction(() => document.querySelector('.nvp-offline-stale') !== null, undefined, { timeout: ms })
    .catch(() => undefined);
  return page.evaluate(() => document.querySelector('.nvp-offline-stale')?.textContent ?? '');
}

async function toTitle(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitReady(page);
  await tapSelector(page, action(page, 'tap-to-play'));
  await waitScreen(page, 'title');
}

async function waitControlled(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
}

/** Capítulos › Baixar › confirmar › "Baixado". */
async function download(page: Page): Promise<void> {
  await tapSelector(page, action(page, 'chapters'));
  await page.waitForSelector(action(page, 'offline-download-cap'), { timeout: 15_000 });
  await tapSelector(page, action(page, 'offline-download-cap'));
  await page.waitForFunction(
    () =>
      document.querySelector('[data-nv-action="offline-confirm-cap"]') !== null ||
      (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'),
    undefined,
    { timeout: 30_000 },
  );
  if (await has(page, action(page, 'offline-confirm-cap')))
    await tapSelector(page, action(page, 'offline-confirm-cap'));
  await page.waitForFunction(
    () => (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'),
    undefined,
    { timeout: 60_000 },
  );
}

async function tapTo(page: Page, id: string): Promise<void> {
  for (let i = 0; i < 4; i++) {
    const free = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
    await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 120);
    try {
      await waitSlide(page, id, 4000);
      return;
    } catch {
      // o toque completou a fala
    }
  }
  await waitSlide(page, id, 4000);
}

describe('W17 no Edge — service worker de verdade', () => {
  it('J06 + J02: "Capítulos" aparece quando o SW assume; a versão baixada joga sem internet depois de uma visita à nova', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(siteA);
    // o SW chega DEPOIS de o título ser desenhado (o pior caso da 1ª visita)
    srv.delay(/\/sw\.js$/, 2500);
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      await toTitle(page, `${srv.url}?sw=1&seed=w17-j02`);
      const atTitle = await has(page, action(page, 'chapters'));
      await waitControlled(page);
      // J06: sem recarregar, o título redesenha com "Capítulos"
      await page.waitForSelector(action(page, 'chapters'), { timeout: 8000 });
      console.log(`[W17] J06 Capítulos no 1º título: ${atTitle}; depois do SW assumir: true`);
      await download(page);
      await tapSelector(page, action(page, 'back'));
      await waitScreen(page, 'title');
      await tapSelector(page, action(page, 'new-game'));
      await waitSlide(page, sid('s1'));
      await tapTo(page, sid('s2'));
      await page.evaluate(() => window.__vnbobo?.game?.()?.flush());
      // o autor publica a B (s1 e s5 mudados: pedaços 0 e 2 com outro hash); o jogador abre ONLINE uma vez
      srv.publish(siteB);
      await toTitle(page, `${srv.url}?sw=1&seed=w17-j02`);
      const cachedBuilt = await page.evaluate(async () => {
        const c = await caches.open('novelo-game-data');
        const r = await c.match(new URL('game/build.json', location.href).href);
        return r ? ((await r.json()) as { builtAt: string }).builtAt : null;
      });
      const stale = await noticeText(page);
      console.log(`[W17] J02 online na B: build.json do cache = ${cachedBuilt}; título: "${stale}"`);
      expect(stale).toContain('baixe o capítulo de novo');
      // fechamento da W17 (verificador do grupo player): a linha do aviso CENTRADA como o menu no celular deitado
      const geo = await page.evaluate(() => {
        const box = (sel: string): DOMRect | undefined => document.querySelector(sel)?.getBoundingClientRect();
        const a = box('.nvp-offline-stale');
        const m = box('.nvp-title-menu .nvp-col');
        return a && m
          ? {
              stale: a.left + a.width / 2,
              menu: m.left + m.width / 2,
              bottomGap: innerHeight - a.bottom,
              w: innerWidth,
            }
          : null;
      });
      console.log(`[W17] J02 aviso no título: ${JSON.stringify(geo)}`);
      expect(geo).not.toBeNull();
      expect(Math.abs((geo?.stale ?? 0) - (geo?.menu ?? 1e9))).toBeLessThan(4);
      // SEM internet: recarregar › Toque para jogar › Continuar
      await ctx.setOffline(true);
      const t0 = Date.now();
      await toTitle(page, `${srv.url}?sw=1&seed=w17-j02`);
      const pinned = await noticeText(page);
      await tapSelector(page, action(page, 'continue'));
      await waitSlide(page, sid('s2'), 15_000);
      expect(await has(page, '.nvp-start-error')).toBe(false);
      await tapTo(page, sid('s3'));
      console.log(`[W17] J02 sem internet: título "${pinned}"; Continuar → s2 → s3 em ${Date.now() - t0} ms`);
      expect(pinned).toContain('versão baixada');
    } finally {
      await ctx.close();
    }
  }, 240_000);

  it('J03: capítulo baixado e a rede que não anda (25 s por JSON): título e 1º slide sem esperar a rede', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(siteA);
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      await toTitle(page, `${srv.url}?sw=1&seed=w17-j03`);
      await waitControlled(page);
      await page.waitForSelector(action(page, 'chapters'), { timeout: 8000 });
      await download(page);
      expect(await statusText(page)).toMatch(/^Baixado/);
      srv.delay(/^\/game\/.*\.json$/, 25_000);
      const t0 = Date.now();
      await toTitle(page, `${srv.url}?sw=1&seed=w17-j03`);
      const titleMs = Date.now() - t0;
      const t1 = Date.now();
      await tapSelector(page, action(page, 'new-game'));
      await waitSlide(page, sid('s1'), 20_000);
      const firstMs = Date.now() - t1;
      const t2 = Date.now();
      await tapTo(page, sid('s2'));
      await tapTo(page, sid('s3'));
      const nextMs = Date.now() - t2;
      console.log(`[W17] J03 rede de 25 s: título ${titleMs} ms; 1º slide ${firstMs} ms; s1 → s3 ${nextMs} ms`);
      expect(titleMs).toBeLessThan(15_000);
      expect(firstMs).toBeLessThan(6000);
      expect(nextMs).toBeLessThan(12_000);
    } finally {
      await ctx.close();
    }
  }, 240_000);
});

describe('W17 no Edge — abertura com o JavaScript do player lento (J09)', () => {
  it('"Carregando…" na tela no 1º segundo, antes de o módulo do player chegar', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(siteA);
    srv.delay(/^\/assets\/.*\.js$/, 4000);
    const ctx = await androidContext(browser);
    try {
      const page = await ctx.newPage();
      void page.goto(srv.url).catch(() => undefined);
      await page.waitForTimeout(1000);
      const early = await page.evaluate(() => {
        const el = document.getElementById('nvp-boot');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { text: el.textContent, visible: getComputedStyle(el).visibility !== 'hidden' && r.width > 0 };
      });
      console.log(`[W17] J09 com o JS atrasado 4 s, aos 1 s: ${JSON.stringify(early)}`);
      expect(early).toEqual({ text: 'Carregando…', visible: true });
      await waitReady(page);
      expect(await page.evaluate(() => document.getElementById('nvp-boot') === null)).toBe(true);
      expect(await page.evaluate(() => document.getElementById('nvp-file-notice') === null)).toBe(true);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
