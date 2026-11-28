// @vitest-environment node
/**
 * O PLAYER de verdade com a fixture SINTÉTICA `logic` do formato (FORMATO §5.9) no Microsoft Edge, celular Android
 * emulado (800×360, toques reais) — o critério COMUM L02 × L04 do PLANO_F6 ("e2e do player com a fixture `logic`"),
 * escrito pelo arquiteto da F6 de plantão (W13 onda 1) junto com a troca da guarda do `app.ts` para `ENGINE_ACCEPT`:
 * antes o player RECUSAVA o projeto na tela de erro ("este projeto usa a lógica da F6 (Regras do Capítulo (watches),
 * HUD do Capítulo (hud)) — atualize o VNbobo"). Confere: o jogo abre; o HUD do capítulo aparece por cima do slide com o
 * Contador e a Barra; os objetos do slide e o botão Mochila do HUD jogam por TOQUE; o contador e a barra mudam no
 * mesmo quadro do `setVar`; a mochila mostra as casas pela tabela (`imageExpr` + `visibleWhen`); a Regra do Capítulo
 * ("Vida ≤ 0 → Game over") leva ao slide de falha com o HUD escondido; 0 erro de página/console/jogo. Os scripts
 * (`game/scripts/heli.js`) são da L04-B: o slide do minigame de script não é visitado aqui. Pulado sem o Edge.
 */
import { resolve } from 'node:path';
import type { Browser } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapObject,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const LOGIC_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/logic');

let browser: Browser | null = null;
let served: Served | null = null;

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: LOGIC_DIR, playerDir });
}, 300_000);

// o `browser.close()` do Edge desta máquina chega a 60–80 s com a máquina disputada (Pedido 5 da L02): no máximo 15 s
afterAll(async () => {
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
  await served?.close();
}, 60_000);

describe.skipIf(!process.env['PATH'])('player no Edge com a fixture `logic` (F6, Android emulado)', () => {
  it('abre (ENGINE_ACCEPT), HUD por cima, toques nos objetos e no HUD, barra no mesmo quadro, Regra do Capítulo', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${(served as Served).url}?seed=e2e`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="new-game"]');
    // chegar = o slide na tela e a navegação terminada (durante a navegação a entrada é ignorada)
    const arrive = async (id: string): Promise<void> => {
      await waitSlide(page, id);
      await page.waitForTimeout(200);
    };
    await arrive('jogo.s1');
    expect(await page.evaluate(() => window.__vnbobo?.screen?.())).toBe('game');

    const vars = () =>
      page.evaluate(() => ({ ...(window.__vnbobo?.game?.()?.state.vars as Record<string, unknown> | undefined) }));
    const hud = () =>
      page.evaluate(() => {
        const root = document.querySelector<HTMLElement>('[data-nv-slide="jogo.s10"]');
        const meter = root?.querySelector<HTMLElement>('[data-nv-id="jogo.s10/4"]');
        return {
          present: !!root,
          visibility: root?.style.visibility ?? null,
          counter: root?.querySelector('[data-nv-id="jogo.s10/3"]')?.textContent?.trim() ?? null,
          fraction: Number(
            Number(meter?.querySelector<HTMLElement>('.nv-meter-fill')?.dataset['nvFraction']).toFixed(3),
          ),
          label: meter?.querySelector('.nv-meter-label')?.textContent ?? null,
        };
      });
    const tap = async (id: string): Promise<void> => {
      expect(await tapObject(page, id), `toque em ${id}`).toBe(true);
    };

    // o HUD do capítulo por cima do 1º slide: Contador "{Placar} pts" e a Barra de vida segmentada cheia
    expect(await hud()).toMatchObject({ present: true, counter: '0 pts', fraction: 1, label: '3/3' });
    expect((await hud()).visibility).not.toBe('hidden');
    // W13 onda 2 (Pedido 1 da L08): o HUD NÃO leva o véu da pausa (o `::before` da sobreposição do player) — o jogo por
    // baixo continua nítido, o mesmo quadro do palco do editor
    const veil = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-nv-slide="jogo.s10"]');
      if (!root) return null;
      const b = getComputedStyle(root, '::before');
      return { marked: root.hasAttribute('data-nv-hud'), content: b.content, backdrop: b.backdropFilter };
    });
    expect(veil).toMatchObject({ marked: true, content: 'none' });

    // Lugar A: o aro dá ponto e a chave — o contador do HUD acompanha
    await tap('jogo.s1/1');
    await arrive('jogo.s2');
    await tap('jogo.s2/1');
    await page.waitForTimeout(200);
    expect(await vars()).toMatchObject({ Placar: 1, Itens: ['chave'] });
    expect((await hud()).counter).toBe('1 pts');
    await tap('jogo.s2/3');
    await arrive('jogo.s1');

    // Lugar B: o mapa; a barra cai um segmento no MESMO quadro do `setVar`
    await tap('jogo.s1/2');
    await arrive('jogo.s3');
    await tap('jogo.s3/1');
    await page.waitForTimeout(200);
    expect((await vars())['Itens']).toEqual(['chave', 'mapa']);
    const sameFrame = await page.evaluate(() => {
      window.__vnbobo?.game?.()?.setVar('Vida', 2);
      const fill = document.querySelector<HTMLElement>('[data-nv-id="jogo.s10/4"] .nv-meter-fill');
      return Number(fill?.dataset['nvFraction']);
    });
    expect(sameFrame).toBeCloseTo(2 / 3, 3);
    await tap('jogo.s3/2');
    await arrive('jogo.s1');
    await tap('jogo.s1/1');
    await arrive('jogo.s2');

    // Mochila: o botão do HUD (por TOQUE, no ponto do palco dele) chama a mochila a partir do slide de baixo
    const mochila = await page.evaluate(() => window.__vnbobo?.toClient?.(840, 43) ?? null);
    expect(mochila).not.toBeNull();
    await page.touchscreen.tap(mochila!.x, mochila!.y);
    await arrive('jogo.s9');
    const casas = await page.evaluate(async () => {
      const out: string[] = [];
      for (const n of [1, 2, 3]) {
        const el = document.querySelector<HTMLElement>(`[data-nv-id="jogo.s9/${n}"]`);
        const img = el?.querySelector('img');
        if (img && !img.complete) await new Promise((r) => img.addEventListener('load', r, { once: true }));
        out.push(`${el?.style.visibility === 'hidden' ? 'oculta' : 'visível'}:${img?.naturalWidth ?? 0}`);
      }
      return out;
    });
    expect(casas).toEqual(['visível:4', 'visível:4', 'oculta:4']);
    await tap('jogo.s9/9');
    await arrive('jogo.s2');

    // Regra do Capítulo "Vida ≤ 0 → Game over (slide de falha)", com o HUD escondido nele (`hud: 'hide'`)
    await page.evaluate(() => window.__vnbobo?.game?.()?.setVar('Vida', 0));
    await waitSlide(page, 'jogo.s6');
    await page.waitForTimeout(200);
    expect((await hud()).visibility).toBe('hidden');

    expect(await page.evaluate(() => window.__vnbobo?.errors?.() ?? [])).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((m) => m.type === 'error')).toEqual([]);
    await ctx.close();
  }, 180_000);
});
