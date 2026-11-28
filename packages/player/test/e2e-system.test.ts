// @vitest-environment node
/**
 * Sistema e telas do player no Microsoft Edge (fixture `minimal`), achados da 2ª revisão
 * adversarial da T10: Voltar do Android (histórico de verdade), jogo começado em RETRATO,
 * teclado no PC (Enter/Espaço nos botões do player) e telas com lista em celular deitado
 * (360 px de altura). Pulado se o Edge não estiver instalado.
 */
import { resolve } from 'node:path';
import type { Browser, Page } from 'playwright-core';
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

const base = (): string => (served as Served).url;
const paused = (page: Page): Promise<boolean | undefined> => page.evaluate(() => window.__vnbobo?.game?.()?.paused);

async function newGame(page: Page): Promise<void> {
  await tapSelector(page, '[data-nv-action="new-game"]');
  await waitSlide(page, 'demo.s256');
}

/** Voltar do navegador (o do Android chega igual: `popstate`); `null` = não havia para onde. */
async function back(page: Page): Promise<void> {
  await page.goBack({ timeout: 3000 }).catch(() => null);
  await page.waitForTimeout(300);
}

describe('player no Edge: sistema e telas (2ª revisão)', () => {
  it('Voltar do Android: depois de um Voltar no título, Voltar no jogo ABRE A PAUSA (não sai do jogo)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    // uma página ANTES do jogo: sair do app seria voltar para ela
    await page.goto('about:blank');
    await page.goto(`${base()}?seed=back`);
    await waitReady(page);
    const url = page.url();
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await newGame(page);
    // pausa nativa → "Sair para o título"
    await tapSelector(page, '[data-nv-action="pause"]');
    await page.waitForSelector('[data-nv-action="quit"]');
    await tapSelector(page, '[data-nv-action="quit"]');
    await waitScreen(page, 'title');
    // Voltar no título: fica no app e avisa que o próximo sai
    await back(page);
    expect(page.url()).toBe(url);
    expect(await page.evaluate(() => window.__vnbobo?.screen?.())).toBe('title');
    expect(await page.textContent('.nvp-toast')).toContain('Voltar de novo para sair');
    // Novo jogo → Voltar = pausa (antes: a página saía para about:blank)
    await newGame(page);
    expect(await paused(page)).toBe(false);
    await back(page);
    expect(page.url()).toBe(url);
    expect(await currentSlide(page)).toBe('demo.s256');
    expect(await paused(page)).toBe(true);
    // de novo: fecha a pausa; e de novo: abre (a sentinela é sempre recolocada)
    await back(page);
    expect(await paused(page)).toBe(false);
    await back(page);
    expect(await paused(page)).toBe(true);
    expect(page.url()).toBe(url);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('Voltar do Android nos slots abertos do título volta para o título', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    await page.goto('about:blank');
    await page.goto(`${base()}?seed=back2`);
    await waitReady(page);
    const url = page.url();
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="load"]');
    await page.waitForSelector('.nvp-slots-screen');
    await back(page);
    expect(page.url()).toBe(url);
    expect(await page.locator('.nvp-slots-screen').count()).toBe(0);
    expect(await page.locator('[data-nv-action="new-game"]').count()).toBe(1);
    await ctx.close();
  }, 60_000);

  it('jogo começado já em RETRATO fica pausado atrás do "Gire o celular"; girar e Continuar retoma', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser, { width: 360, height: 800 });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${base()}?seed=portrait`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await newGame(page);
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true, undefined, { timeout: 5000 });
    const warning = await page.evaluate(
      () => getComputedStyle(document.querySelector('.nvp-root') as Element, '::after').content,
    );
    expect(warning).toContain('Gire o celular');
    // continua parado atrás do aviso
    await page.waitForTimeout(600);
    expect(await paused(page)).toBe(true);
    expect(await currentSlide(page)).toBe('demo.s256');
    // gira para paisagem: a pausa continua aberta (o jogador escolhe Continuar)
    await page.setViewportSize({ width: 800, height: 360 });
    await page.waitForTimeout(300);
    expect(await paused(page)).toBe(true);
    await tapSelector(page, '[data-nv-action="resume"]');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false, undefined, { timeout: 5000 });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('PC: Enter e Espaço ativam o botão do player com foco (título, pausa nativa); Esc abre a pausa', async (t) => {
    if (!browser) return t.skip();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${base()}?seed=keys`);
    await waitReady(page);
    await page.click('[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await page.focus('[data-nv-action="new-game"]');
    await page.keyboard.press('Enter');
    await waitSlide(page, 'demo.s256');
    expect(await page.evaluate(() => window.__vnbobo?.screen?.())).toBe('game');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-nv-action="resume"]');
    expect(await paused(page)).toBe(true);
    await page.focus('[data-nv-action="resume"]');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false, undefined, { timeout: 5000 });
    // Esc com o foco num botão da pausa também fecha a pausa
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-nv-action="settings"]');
    await page.focus('[data-nv-action="settings"]');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false, undefined, { timeout: 5000 });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('telas com lista em celular deitado: título e "Voltar" sempre à vista; a lista rola com o dedo', async (t) => {
    if (!browser) return t.skip();
    const measure = async (
      page: Page,
      screen: string,
    ): Promise<{
      vh: number;
      back: { top: number; bottom: number };
      title: { top: number };
      list: { scrollH: number; clientH: number; bottom: number } | null;
      buttons: { top: number; bottom: number; h: number }[];
      rows: number;
      codes: number;
    }> =>
      page.evaluate((sel) => {
        const root = document.querySelector(sel) as HTMLElement;
        const r = (el: Element | null): DOMRect => (el as Element).getBoundingClientRect();
        const list = root.querySelector('.nvp-list, .nvp-col') as HTMLElement | null;
        return {
          vh: innerHeight,
          back: {
            top: r(root.querySelector('[data-nv-action="back"]')).top,
            bottom: r(root.querySelector('[data-nv-action="back"]')).bottom,
          },
          title: { top: r(root.querySelector('.nvp-subtitle')).top },
          list: list ? { scrollH: list.scrollHeight, clientH: list.clientHeight, bottom: r(list).bottom } : null,
          buttons: [...root.querySelectorAll('.nvp-list .nvp-btn')].map((b) => {
            const q = b.getBoundingClientRect();
            return { top: q.top, bottom: q.bottom, h: q.height };
          }),
          // G7: cada slot ocupado tem o botão do slot e o "Código" (código de save) na mesma linha
          rows: root.querySelectorAll('.nvp-list .nvp-slot').length,
          codes: root.querySelectorAll('.nvp-list [data-nv-action^="code-"]').length,
        };
      }, `.${screen}-screen`);
    const report: Record<string, unknown> = {};
    for (const [w, h] of [
      [800, 360],
      [568, 320],
    ] as const) {
      const ctx = await androidContext(browser, { width: w, height: h });
      const page = await ctx.newPage();
      await page.goto(`${base()}?seed=slots`);
      await waitReady(page);
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitScreen(page, 'title');
      await newGame(page);
      // 3 slots + rápido + 3 automáticos = 7 linhas na tela "Carregar"
      await page.evaluate(async () => {
        const g = window.__vnbobo?.game?.();
        for (const s of ['1', '2', '3', 'quick', 'auto:demo', 'auto:x1', 'auto:x2']) await g?.save(s);
      });
      await tapSelector(page, '[data-nv-action="pause"]');
      await page.waitForSelector('[data-nv-action="quit"]');
      await tapSelector(page, '[data-nv-action="quit"]');
      await waitScreen(page, 'title');
      await tapSelector(page, '[data-nv-action="load"]');
      await page.waitForSelector('.nvp-slots-screen');
      const m = await measure(page, 'nvp-slots');
      report[`slots ${w}x${h}`] = { back: m.back, list: m.list, rows: m.rows, buttons: m.buttons.length };
      expect(m.rows).toBe(7);
      expect(m.codes).toBe(7);
      expect(m.buttons.length).toBe(21); // F8.06: cada linha ocupada = slot + Código + Apagar (3 × 7)
      expect(m.back.top).toBeGreaterThanOrEqual(0);
      expect(m.back.bottom).toBeLessThanOrEqual(m.vh);
      expect(m.title.top).toBeGreaterThanOrEqual(0);
      for (const b of m.buttons) expect(b.h).toBeGreaterThanOrEqual(44);
      // o que não coube rola DENTRO da lista com o dedo (arrasto de verdade pelo protocolo)
      const list = m.list as { scrollH: number; clientH: number; bottom: number };
      if (list.scrollH > list.clientH + 1) {
        const cdp = await ctx.newCDPSession(page);
        const box = await page.locator('.nvp-slots-screen .nvp-list').boundingBox();
        const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
        const y0 = (box?.y ?? 0) + (box?.height ?? 0) - 8;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
        for (let y = y0 - 10; y >= (box?.y ?? 0) + 8; y -= 10) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
          await page.waitForTimeout(16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(500);
        const after = await measure(page, 'nvp-slots');
        const last = after.buttons[after.buttons.length - 1] as { bottom: number };
        report[`slots ${w}x${h} depois de rolar`] = { lastBottom: last.bottom, listBottom: after.list?.bottom };
        expect(last.bottom).toBeLessThanOrEqual((after.list?.bottom ?? 0) + 1);
        expect(after.back.bottom).toBeLessThanOrEqual(after.vh);
      } else {
        for (const b of m.buttons) expect(b.bottom).toBeLessThanOrEqual(m.vh);
      }
      // Configurações (5 linhas de 44 px): "Voltar" à vista
      await tapSelector(page, '.nvp-slots-screen [data-nv-action="back"]');
      await page.waitForSelector('[data-nv-action="settings"]');
      await tapSelector(page, '[data-nv-action="settings"]');
      await page.waitForSelector('.nvp-settings-screen');
      const s = await measure(page, 'nvp-settings');
      report[`configurações ${w}x${h}`] = { back: s.back, list: s.list };
      expect(s.back.top).toBeGreaterThanOrEqual(0);
      expect(s.back.bottom).toBeLessThanOrEqual(s.vh);
      await ctx.close();
    }
    console.log('[T10] telas com lista (px):', JSON.stringify(report));
  }, 90_000);

  it('CSS PUBLICADO (aceitação da F0): telas e véu da pausa sobreposta com desfoque SEM prefixo (Chrome/Edge)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    await page.goto(`${base()}?seed=css`);
    await waitReady(page);
    // o minificador do build ficava só com o `-webkit-backdrop-filter` (o Chrome ignora): sem desfoque nenhum
    const rules = await page.evaluate(() => {
      const out: Record<string, { backdrop: string; background: string }> = {};
      for (const sheet of [...document.styleSheets])
        for (const r of [...sheet.cssRules]) {
          if (!(r instanceof CSSStyleRule)) continue;
          if (r.selectorText === '.nvp-screen' || r.selectorText.endsWith('.nv-overlay::before'))
            out[r.selectorText] ??= { backdrop: r.style.backdropFilter, background: r.style.backgroundColor };
        }
      return out;
    });
    expect(rules['.nvp-screen']?.backdrop).toBe('blur(3px)');
    const veil = Object.entries(rules).find(([k]) => k.endsWith('.nv-overlay::before'))?.[1];
    expect(veil?.backdrop).toBe('blur(4px)');
    expect(veil?.background).toBe('rgba(0, 0, 0, 0.5)');
    await ctx.close();
  }, 60_000);
});
