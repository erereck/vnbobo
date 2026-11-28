// @vitest-environment node
/**
 * W15 (pedido 6 da L11) no Microsoft Edge — "Continuar" depois de Carregar: com o autosave num slide MAIS NOVO (s259),
 * Pausa › Carregar › Slot 1 (s257) e RECARREGAR A PÁGINA logo depois → "Continuar" do título volta a s257 (antes da
 * W15 voltava a s259, o automático de ANTES do Carregar — medido pela L11 com o `L11-friend`). IndexedDB de verdade,
 * Android emulado (800×360, toques reais), fixture `minimal` (sintética). Pulado se o Edge não estiver instalado.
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
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await served?.close();
}, 180_000);

/** Os saves gravados no IndexedDB (slot → slide), pela API do jogo (a mesma que o player usa). */
const saves = (page: Page): Promise<Record<string, string>> =>
  page.evaluate(async () => {
    const g = window.__vnbobo?.game?.() as unknown as { flush(): Promise<void> } | null;
    await g?.flush();
    const req = indexedDB.open('novelo');
    const db = await new Promise<IDBDatabase>((ok, ko) => {
      req.onsuccess = () => ok(req.result);
      req.onerror = () => ko(req.error);
    });
    const out: Record<string, string> = {};
    const tx = db.transaction(db.objectStoreNames[0] as string, 'readonly');
    const store = tx.objectStore(db.objectStoreNames[0] as string);
    const all = await new Promise<{ keys: IDBValidKey[]; values: unknown[] }>((ok, ko) => {
      const k = store.getAllKeys();
      const v = store.getAll();
      tx.oncomplete = () => ok({ keys: k.result, values: v.result });
      tx.onerror = () => ko(tx.error);
    });
    all.keys.forEach((key, i) => {
      const m = /:save:(.+)$/.exec(String(key));
      const v = all.values[i] as { slideId?: string } | undefined;
      if (m && v?.slideId) out[m[1] as string] = v.slideId;
    });
    db.close();
    return out;
  });

describe('W15 no Edge — "Continuar" depois de Carregar (pedido 6 da L11)', () => {
  it('autosave em s259, Carregar o slot 1 (s257), recarregar logo depois → "Continuar" volta a s257', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${(served as Served).url}?seed=w15`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s256');
    // s257 (fala): autosave aqui; o slot 1 também
    await page.evaluate(() => window.__vnbobo?.goto('demo.s257'));
    await waitSlide(page, 'demo.s257');
    await page.evaluate(() => window.__vnbobo?.game?.()?.save('1'));
    await page.waitForTimeout(1700); // a espera entre autosaves (1,5 s): o de s259 grava na hora
    // s259 (cena, avança sozinha em 3 s): autosave aqui — a pausa abre já (congela o avanço)
    await page.evaluate(() => window.__vnbobo?.goto('demo.s259'));
    await waitSlide(page, 'demo.s259');
    await tapSelector(page, '[data-nv-action="pause"]');
    await page.waitForSelector('[data-nv-action="load"]');
    const before = await saves(page);
    expect(before).toMatchObject({ '1': 'demo.s257', 'auto:demo': 'demo.s259' });
    // Pausa › Carregar › Slot 1
    await tapSelector(page, '[data-nv-action="load"]');
    await page.waitForSelector('[data-nv-action="slot-1"]');
    await tapSelector(page, '[data-nv-action="slot-1"]');
    await waitSlide(page, 'demo.s257');
    // … e a página recarrega LOGO depois (sem esperar nada do jogo)
    await page.reload();
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    const after = await saves(page);
    const label = await page.textContent('[data-nv-action="continue"]');
    await tapSelector(page, '[data-nv-action="continue"]');
    await waitSlide(page, 'demo.s257');
    const slide = await currentSlide(page);
    console.log('[W15] continuar depois de carregar:', JSON.stringify({ before, after, label, slide }));
    expect(after['auto:demo']).toBe('demo.s257');
    expect(slide).toBe('demo.s257');
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 120_000);
});
