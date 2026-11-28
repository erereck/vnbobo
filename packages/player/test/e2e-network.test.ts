// @vitest-environment node
/**
 * Rede instável no Microsoft Edge (Android emulado, fixture `minimal`) — achado MAIOR da aceitação da
 * F0: quando o 1º slide de Novo jogo/Começar/Continuar/Carregar não carregava, o jogador ficava numa
 * tela preta sem saída (sem mensagem; o ❚❚ e o Voltar do Android não faziam nada). Aqui:
 * - UMA requisição abortada do 1º pedaço (`route.abort` uma única vez): o jogo começa mesmo assim
 *   (nova tentativa do `createFetchSlideSource`);
 * - offline de verdade (`context.setOffline`): tela "Sem conexão" com "Tentar de novo" e "Voltar ao
 *   título"; a rede volta → "Tentar de novo" começa o jogo;
 * - rede lenta (pedaço segurado): "Carregando…", o ❚❚ abre a pausa nativa sem "Salvar" e "Sair para o
 *   título" abandona o carregamento (o pedaço que chega depois não monta nada); o Voltar do Android
 *   abre/fecha a pausa e o slide que chega entra por baixo dela.
 * Pulado se o Edge não estiver instalado.
 */
import { resolve } from 'node:path';
import type { Browser, Page, Route } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  currentSlide,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const FIXTURE_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
/** Pedaço do 1º slide da fixture (`demo.s256`, 2 slides por pedaço). */
const FIRST_CHUNK = '**/game/chapters/demo/main.0.json';

let browser: Browser | null = null;
let served: Served | null = null;

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: FIXTURE_DIR, playerDir, chunkSlides: 2 });
}, 300_000); // o build do player (vite) passa de 1 min com a máquina carregada

afterAll(async () => {
  await browser?.close();
  await served?.close();
}, 180_000); // P02 (W9): com a máquina carregada o `browser.close()` passou de 60 s

const base = (): string => (served as Served).url;
const paused = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.__vnbobo?.game?.()?.paused);
const halted = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.__vnbobo?.game?.()?.halted);
const errors = (page: Page): Promise<string[]> => page.evaluate(() => window.__vnbobo?.errors() ?? []);

async function toTitle(page: Page, seed: string): Promise<void> {
  await page.goto(`${base()}?seed=${seed}`);
  await waitReady(page);
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitScreen(page, 'title');
}

describe('player no Edge: rede instável no 1º slide (aceitação da F0)', () => {
  it('UMA requisição abortada do 1º pedaço: o jogo começa mesmo assim (nova tentativa), sem erro', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await toTitle(page, 'abort1');
    let hits = 0;
    await page.route(FIRST_CHUNK, async (route: Route) => {
      hits++;
      if (hits === 1) await route.abort('failed');
      else await route.continue();
    });
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s256');
    expect(hits).toBe(2);
    expect(await errors(page)).toEqual([]);
    expect(await page.locator('.nvp-start-error-screen').count()).toBe(0);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('OFFLINE: "Sem conexão" com Tentar de novo / Voltar ao título; a rede volta e "Tentar de novo" começa', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await toTitle(page, 'offline');
    await ctx.setOffline(true);
    await tapSelector(page, '[data-nv-action="new-game"]');
    // 3 tentativas (0 + 0,5 + 1,5 s) e a tela de falha — nunca a tela preta
    await page.waitForSelector('.nvp-start-error-screen', { timeout: 15_000 });
    expect(await page.textContent('.nvp-start-error-screen')).toContain('Sem conexão');
    expect(await halted(page)).toBe(true);
    expect(await currentSlide(page)).toBeNull();
    expect(await page.locator('.nvp-pausebtn').count()).toBe(0);
    expect((await errors(page)).some((e) => e.includes('não carregou'))).toBe(true);
    // "Voltar ao título" e de novo o Novo jogo offline
    await tapSelector(page, '[data-nv-action="title"]');
    await page.waitForSelector('[data-nv-action="new-game"]');
    await tapSelector(page, '[data-nv-action="new-game"]');
    await page.waitForSelector('[data-nv-action="retry-start"]', { timeout: 15_000 });
    // a rede voltou
    await ctx.setOffline(false);
    await tapSelector(page, '[data-nv-action="retry-start"]');
    await waitSlide(page, 'demo.s256');
    expect(await page.locator('.nvp-start-error-screen').count()).toBe(0);
    expect(await page.locator('.nvp-pausebtn').count()).toBe(1);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 90_000);

  it('rede LENTA: "Carregando…", o ❚❚ abre a pausa nativa e "Sair para o título" abandona o carregamento', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await toTitle(page, 'slow');
    const held: Route[] = [];
    let released = false;
    await page.route(FIRST_CHUNK, async (route: Route) => {
      if (released) await route.continue();
      else held.push(route);
    });
    await tapSelector(page, '[data-nv-action="new-game"]');
    await page.waitForSelector('.nvp-busy', { timeout: 5000 });
    expect(await page.textContent('.nvp-busy')).toContain('Carregando');
    expect(await currentSlide(page)).toBeNull();
    // o ❚❚ responde: pausa nativa, sem "Salvar" (nada para salvar ainda)
    await tapSelector(page, '[data-nv-action="pause"]');
    await page.waitForSelector('[data-nv-action="quit"]');
    expect(await paused(page)).toBe(true);
    expect(await page.locator('[data-nv-action="save"]').count()).toBe(0);
    await tapSelector(page, '[data-nv-action="quit"]');
    await waitScreen(page, 'title');
    await page.waitForSelector('[data-nv-action="new-game"]');
    // o pedaço chega DEPOIS: nada monta, continua no título
    released = true;
    for (const r of held.splice(0)) await r.continue();
    await page.waitForTimeout(500);
    expect(await currentSlide(page)).toBeNull();
    expect(await page.evaluate(() => window.__vnbobo?.screen?.())).toBe('title');
    expect(await page.locator('.nvp-busy').count()).toBe(0);
    // e o jogo começa normalmente depois
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s256');
    expect(await errors(page)).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('rede LENTA: Voltar do Android abre a pausa; o slide que chega entra por baixo dela e Continuar segue', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto('about:blank');
    await toTitle(page, 'slowback');
    const url = page.url();
    const held: Route[] = [];
    let released = false;
    await page.route(FIRST_CHUNK, async (route: Route) => {
      if (released) await route.continue();
      else held.push(route);
    });
    await tapSelector(page, '[data-nv-action="new-game"]');
    await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'game');
    await page.waitForTimeout(200);
    await page.goBack({ timeout: 3000 }).catch(() => null);
    await page.waitForSelector('[data-nv-action="resume"]', { timeout: 5000 });
    expect(page.url()).toBe(url);
    expect(await paused(page)).toBe(true);
    // o pedaço chega com a pausa aberta: o slide entra congelado por baixo
    released = true;
    for (const r of held.splice(0)) await r.continue();
    await waitSlide(page, 'demo.s256');
    expect(await paused(page)).toBe(true);
    expect(await page.locator('[data-nv-action="resume"]').count()).toBe(1);
    await tapSelector(page, '[data-nv-action="resume"]');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
    expect(await currentSlide(page)).toBe('demo.s256');
    expect(await errors(page)).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);
});
