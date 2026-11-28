// @vitest-environment node
/**
 * Player no Microsoft Edge (Playwright, `channel: 'msedge'`) com a fixture `minimal`, em
 * celular Android emulado (800×360 paisagem, toque). Critérios da T10 (PLANO_F0):
 * (1) joga do título ao fim; (2) `?still=` resolve `ready` em < 2 s por slide; (3) nenhum
 * vazamento de listeners em 100 trocas de slide. Pulado se o Edge não estiver instalado.
 */
import { resolve } from 'node:path';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  currentSlide,
  launchEdge,
  leakMetrics,
  tapObject,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');

let browser: Browser | null = null;
let served: Served | null = null;

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: FIXTURE_DIR, playerDir, chunkSlides: 2 });
}, 300_000); // o build do player (vite) passa de 1 min com a máquina carregada

// fechar o Edge pode passar de 10 s com o portão GLOBAL rodando tudo em paralelo (T13)
afterAll(async () => {
  await browser?.close();
  await served?.close();
}, 180_000); // P02 (W9): com a máquina carregada o `browser.close()` passou de 60 s

const edge = () => browser as Browser;
const base = () => (served as Served).url;

describe.skipIf(!process.env['PATH'])('player no Edge (fixture minimal, Android emulado)', () => {
  it('joga do título ao fim com toques de verdade; IndexedDB real; sem erros de console', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(edge());
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${base()}?seed=e2e`);
    await waitReady(page);
    expect(await page.evaluate(() => window.__vnbobo?.screen?.())).toBe('tap');
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s256');
    // botão "Começar" (ui) pelo teste de toque
    expect(await tapObject(page, 'demo.s256/3')).toBe(true);
    await waitSlide(page, 'demo.s257');
    // fala com typewriter: o 1º toque (em qualquer lugar) completa, o 2º avança
    await page.waitForTimeout(150);
    const tapAnywhere = async (): Promise<void> => {
      const p = await page.evaluate(() => window.__vnbobo?.toClient?.(480, 150));
      await page.touchscreen.tap((p as { x: number }).x, (p as { y: number }).y);
    };
    await tapAnywhere();
    await page.waitForTimeout(100);
    expect(await currentSlide(page)).toBe('demo.s257');
    const hiddenLetters = await page.evaluate(
      () =>
        [...document.querySelectorAll('[data-nv-id="demo.s257/5"] .nv-ch')].filter(
          (e) => (e as HTMLElement).style.visibility === 'hidden',
        ).length,
    );
    expect(hiddenLetters).toBe(0);
    await tapAnywhere();
    await waitSlide(page, 'demo.s259');
    await page.waitForSelector('.nvp-toast');
    expect(await page.textContent('.nvp-toast')).toContain('Você tem 50 C.');
    // IndexedDB REAL: autosave da entrada no slide de fala
    const auto = await page.evaluate(
      () =>
        new Promise<unknown>((res) => {
          const r = indexedDB.open('novelo');
          r.onsuccess = () => {
            const g = r.result.transaction('kv').objectStore('kv').get('novelo:minimal:save:auto:demo');
            g.onsuccess = () => res(g.result);
          };
        }),
    );
    expect((auto as { slideId?: string } | undefined)?.slideId).toBe('demo.s257');
    // fim: auto-avanço de 3 s → endShow → título. W19 (fechamento; FORMATO §5.2): o jogo TERMINOU no capítulo de
    // `project.start` — o autosave dele sai antes da tela de título, e sem outro save não há "Continuar" (antes ele
    // levava de volta ao capítulo terminado: Continuar → fim → título, o laço)
    await waitScreen(page, 'title', 10_000);
    expect(await page.locator('[data-nv-action="continue"]').count()).toBe(0);
    const autoAfter = await page.evaluate(
      () =>
        new Promise<unknown>((res) => {
          const r = indexedDB.open('novelo');
          r.onsuccess = () => {
            const g = r.result.transaction('kv').objectStore('kv').get('novelo:minimal:save:auto:demo');
            g.onsuccess = () => res(g.result);
          };
        }),
    );
    expect(autoAfter).toBeUndefined();
    expect(await page.locator('[data-nv-action="new-game"]').count()).toBe(1);
    const errors = await page.evaluate(() => window.__vnbobo?.errors() ?? []);
    // único aviso esperado: a navegação do onExit de s259 é ignorada (FORMATO §8.1)
    expect(errors.filter((e) => !e.includes('onExit'))).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    expect(log.failedRequests).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('?still= resolve ready em < 2 s por slide (página nova, a frio)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(edge());
    const page = await ctx.newPage();
    const log = watchPage(page);
    const times: Record<string, number> = {};
    for (const id of ['demo.s256', 'demo.s257', 'demo.s258', 'demo.s259']) {
      await page.goto(`${base()}?still=${id}&mode=static`);
      await waitReady(page);
      times[id] = await page.evaluate(() => performance.now());
      expect(await page.locator(`[data-nv-slide="${id}"]`).count()).toBe(1);
      expect(await page.locator('.nvp-screen').count()).toBe(0);
    }
    for (const ms of Object.values(times)) expect(ms).toBeLessThan(2000);
    expect(log.pageErrors).toEqual([]);
    console.log('[T10] ?still= (ms desde a navegação até ready):', JSON.stringify(times));
    await ctx.close();
  }, 60_000);

  it('100 trocas de slide sem vazar listeners, nós nem memória', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(edge());
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${base()}?slide=demo.s257&seed=leak`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitSlide(page, 'demo.s257');
    const cdp = await ctx.newCDPSession(page);
    const go = async (n: number): Promise<void> => {
      for (let i = 0; i < n; i++)
        await page.evaluate((id) => window.__vnbobo?.goto(id), i % 2 === 0 ? 'demo.s256' : 'demo.s257');
    };
    await go(10);
    const before = await leakMetrics(page, cdp);
    await go(100);
    // Sob carga (portão GLOBAL com outros Edge abertos), a última troca ainda pode estar em curso e segurar ouvintes
    // temporários no `JSEventListeners` (medido na W5: 58 → 61 uma vez, 3/3 verde sozinho). Mede de novo depois de
    // o jogo assentar (até ~1 s): um vazamento de verdade continua lá.
    let after = await leakMetrics(page, cdp);
    for (let i = 0; i < 5 && after.listeners > before.listeners; i++) {
      await page.waitForTimeout(200);
      after = await leakMetrics(page, cdp);
    }
    console.log('[T10] vazamento (antes → depois de 100 trocas):', JSON.stringify({ before, after }));
    expect(after.listeners).toBeLessThanOrEqual(before.listeners);
    expect(after.windowListeners).toBe(before.windowListeners);
    expect(after.documentListeners).toBe(before.documentListeners);
    expect(after.nodes).toBeLessThanOrEqual(before.nodes + 50);
    expect(after.heapMB).toBeLessThan(before.heapMB + 5);
    const stats = await page.evaluate(() => window.__vnbobo?.game?.()?.stats());
    expect(stats?.mountedViews).toBe(1);
    expect(stats?.runningLists).toBe(0);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);
});
