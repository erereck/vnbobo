// @vitest-environment node
/**
 * W18 (2ª rodada da caça a bugs pelo uso real) — os consertos do grupo player no Microsoft Edge, Android emulado com
 * TOQUE de verdade, sobre o build de PRODUÇÃO do player:
 * - celular-05: rolar as Configurações com o dedo começando na barra da Música (toque pelo CDP, como o dedo) — o
 *   volume não muda (antes caía para o valor do ponto tocado e ficava gravado);
 * - celular-03: celular 16:9 deitado (640×360, sem faixa) com a Mochila do HUD do capítulo no canto de cima à direita
 *   (fixture `logic`): o ❚❚ vai para outro canto e o toque na Mochila abre a mochila (antes: a pausa);
 * - celular-01: o app sai da frente com o capítulo ainda carregando (a tabela demora): o jogo entra PAUSADO;
 * - celular-02 + REG-01 + VER-04 com o SERVICE WORKER de verdade (`?sw=1`, o jogo sintético da R1): o Voltar do
 *   Android cancela o "Baixar capítulo"; a republicação SEM mudança não pede para baixar de novo (e joga sem internet);
 *   o download de antes da W17 diz a verdade sem internet.
 * Pulado sem o Edge. Números no console (`[W18]`).
 */
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Project } from '@vnbobo/format';
import { makeVersion, publish, sid } from '../../runtime/test/dom-f7-version-support.ts';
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
import { serveProject, type Served } from './support/serve.ts';
import { serveVersions, tempDir, writeGame, type VersionServer } from './e2e-f7-site.ts';

const LOGIC_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/logic');
const EIGHT = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];
/** A Mochila do HUD da fixture `logic` (`jogo.s10/5`, pt do palco). */
const MOCHILA = { x: 740, y: 10, w: 200, h: 66 };

let browser: Browser | null = null;
let playerDir: string | null = null;
let logic: Served | null = null;
const tmp = tempDir('vnbobo-w18-sites-');
const servers: VersionServer[] = [];
let siteA = '';
let siteA2 = '';
let siteB = '';

/**
 * Plantão (fechamento da 2b — pedido 1 da F8.08): com `audioChannels` ligado, um projeto SEM áudio mostra o aviso e
 * nenhuma barra. A fixture `logic` (sem áudio) é copiada para a pasta temporária com UMA faixa sintética (WAV de 1 s de
 * silêncio) para a barra da Música do celular-05 existir — a fixture do repositório não muda.
 */
function logicWithMusic(): string {
  const dir = join(tmp.dir, 'logic');
  cpSync(LOGIC_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const id = 'ab'.repeat(8);
  const rate = 8000;
  const wav = Buffer.alloc(44 + rate);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + rate, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(rate, 40);
  wav.fill(128, 44);
  writeFileSync(join(dir, `assets/${id}.wav`), wav);
  p.assets[id] = {
    kind: 'audio',
    mime: 'audio/wav',
    file: `assets/${id}.wav`,
    bytes: wav.length,
    durationMs: 1000,
    originalName: 'tema.wav',
    origin: [{ file: 'sintetico', part: 'tema.wav' }],
  } as Project['assets'][string];
  p.tracks = [{ id: 'Tema', asset: id, loop: true }];
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  return dir;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  playerDir = await buildPlayerOnce();
  logic = await serveProject({ projectDir: logicWithMusic(), playerDir });
  const va = makeVersion({ label: 'A', slides: EIGHT });
  const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s1', 's5'] });
  siteA = writeGame(join(tmp.dir, 'a'), publish(va), [va]);
  // a MESMA versão publicada de novo (o `vnbobo build` outra vez): só o `builtAt` muda
  siteA2 = writeGame(join(tmp.dir, 'a2'), publish(va, { builtAt: '2026-10-23T20:53:55.600Z' }), [va]);
  siteB = writeGame(join(tmp.dir, 'b'), publish(vb), [vb]);
}, 300_000);

afterAll(async () => {
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
  await logic?.close();
  for (const s of servers) await s.close();
  tmp.dispose();
}, 120_000);

const action = (id: string): string => `[data-nv-action="${id}"]`;
const has = (page: Page, sel: string): Promise<boolean> =>
  page
    .locator(sel)
    .count()
    .then((n) => n > 0);
const statusText = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.nvp-offline-status')?.textContent ?? '');
const noticeText = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.nvp-offline-stale')?.textContent ?? '');

async function toTitle(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await waitReady(page);
  await tapSelector(page, action('tap-to-play'));
  await waitScreen(page, 'title');
}

/** Toque do dedo pelo CDP (início, passos, fim) — o mesmo caminho do toque de verdade (rolagem, deslizantes). */
async function drag(
  cdp: CDPSession,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 12,
  ms = 300,
): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...from, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    await new Promise((r) => setTimeout(r, ms / steps));
    const p = { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...p, id: 1 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Android com o "sair do app" simulável (`window.__hidden` + `visibilitychange`, como o driver dos verificadores). */
async function androidWithVisibility(b: Browser, size: { width: number; height: number }): Promise<BrowserContext> {
  const ctx = await androidContext(b, size);
  await ctx.addInitScript(() => {
    const w = window as unknown as { __hidden: boolean };
    w.__hidden = false;
    Object.defineProperty(Document.prototype, 'visibilityState', {
      configurable: true,
      get: () => (w.__hidden ? 'hidden' : 'visible'),
    });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => w.__hidden });
  });
  return ctx;
}

const setHidden = (page: Page, hidden: boolean): Promise<void> =>
  page.evaluate((h) => {
    (window as unknown as { __hidden: boolean }).__hidden = h;
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

// ---------------------------------------------------------------------------------------------------------------------
// celular-05, celular-03, celular-01 — a fixture `logic` sem service worker
// ---------------------------------------------------------------------------------------------------------------------

describe('W18 no Edge — toque de verdade (fixture `logic`, Android emulado)', () => {
  it('celular-05: rolar as Configurações com o dedo na barra da Música não muda o volume (e tocar muda)', async (t) => {
    if (!browser || !logic) return t.skip();
    const ctx = await androidContext(browser, { width: 640, height: 360 });
    try {
      const page = await ctx.newPage();
      const cdp = await ctx.newCDPSession(page);
      await toTitle(page, `${logic.url}?seed=w18`);
      await tapSelector(page, action('settings'));
      await page.waitForSelector(action('volume-music'));
      const read = (): Promise<{ music: string; scroll: number }> =>
        page.evaluate(() => {
          const m = document.querySelector<HTMLInputElement>('[data-nv-action="volume-music"]');
          let sc = m?.parentElement ?? null;
          while (sc && sc.scrollHeight <= sc.clientHeight + 1) sc = sc.parentElement;
          return { music: m?.value ?? '', scroll: Math.round(sc?.scrollTop ?? 0) };
        });
      const box = await page.locator(action('volume-music')).boundingBox();
      if (!box) throw new Error('sem a barra da Música');
      const before = await read();
      // o dedo encosta a 25 % da barra (o valor do ponto seria ~25) e sobe 110 px: a rolagem da lista
      const at = { x: box.x + box.width * 0.25, y: box.y + box.height / 2 };
      await drag(cdp, at, { x: at.x + 2, y: at.y - 110 });
      await page.waitForTimeout(800);
      const afterScroll = await read();
      console.log(
        `[W18] celular-05 rolagem na barra: antes ${JSON.stringify(before)}, depois ${JSON.stringify(afterScroll)}`,
      );
      expect(before.music).toBe('100');
      expect(afterScroll.music).toBe('100');
      // gravado? Voltar, recarregar, Configurações de novo
      await tapSelector(page, action('back'));
      await toTitle(page, `${logic.url}?seed=w18`);
      await tapSelector(page, action('settings'));
      await page.waitForSelector(action('volume-music'));
      expect((await read()).music).toBe('100');
      // controle: um TOQUE parado na barra muda o volume (o valor do ponto tocado)
      const box2 = await page.locator(action('volume-music')).boundingBox();
      if (!box2) throw new Error('sem a barra da Música');
      await page.touchscreen.tap(box2.x + box2.width * 0.3, box2.y + box2.height / 2);
      await page.waitForTimeout(500);
      const tapped = Number((await read()).music);
      console.log(`[W18] celular-05 toque parado a 30 % da barra: ${tapped}`);
      expect(tapped).toBeLessThan(60);
      expect(tapped).toBeGreaterThan(5);
    } finally {
      await ctx.close();
    }
  }, 180_000);

  it('celular-03: 640×360 sem faixa — o ❚❚ sai de cima da Mochila do HUD e o toque nela abre a mochila', async (t) => {
    if (!browser || !logic) return t.skip();
    const ctx = await androidContext(browser, { width: 640, height: 360 });
    try {
      const page = await ctx.newPage();
      await toTitle(page, `${logic.url}?seed=w18`);
      await tapSelector(page, action('new-game'));
      await waitSlide(page, 'jogo.s1');
      await page.waitForTimeout(300);
      const spot = await page.evaluate(() => window.__vnbobo?.pauseSpot?.() ?? null);
      const r = spot?.stageRect ?? { x: 0, y: 0, w: 0, h: 0 };
      const ov =
        Math.max(0, Math.min(r.x + r.w, MOCHILA.x + MOCHILA.w) - Math.max(r.x, MOCHILA.x)) *
        Math.max(0, Math.min(r.y + r.h, MOCHILA.y + MOCHILA.h) - Math.max(r.y, MOCHILA.y));
      console.log(
        `[W18] celular-03 ❚❚: ${spot?.corner} blocked=${spot?.blocked} sobre a Mochila=${Math.round(ov)} pt²`,
      );
      expect(spot?.onStage).toBe(true);
      expect(ov).toBe(0);
      // o toque a 85 % da largura da Mochila (onde o ❚❚ ficava) abre a mochila, não a pausa
      const p = await page.evaluate(
        ([x, y]) => window.__vnbobo?.toClient?.(x as number, y as number) ?? null,
        [MOCHILA.x + MOCHILA.w * 0.85, MOCHILA.y + MOCHILA.h / 2],
      );
      if (!p) throw new Error('sem o ponto da Mochila');
      await page.touchscreen.tap(p.x, p.y);
      await waitSlide(page, 'jogo.s9');
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.paused)).toBe(false);
    } finally {
      await ctx.close();
    }
  }, 180_000);

  it('celular-01: saiu do app com o capítulo carregando (tabela lenta) — o jogo entra pausado e não toca escondido', async (t) => {
    if (!browser || !logic) return t.skip();
    const ctx = await androidWithVisibility(browser, { width: 640, height: 360 });
    try {
      const page = await ctx.newPage();
      // a tabela do capítulo demora (a rede lenta do começo do jogo)
      await page.route('**/game/data/**', async (route) => {
        await new Promise((r) => setTimeout(r, 2500));
        await route.continue();
      });
      await toTitle(page, `${logic.url}?seed=w18`);
      await tapSelector(page, action('new-game'));
      await page.waitForTimeout(300);
      const during = await page.evaluate(() => ({
        screen: window.__vnbobo?.screen?.(),
        slide: window.__vnbobo?.slide?.(),
        halted: window.__vnbobo?.game?.()?.halted,
      }));
      await setHidden(page, true);
      await waitSlide(page, 'jogo.s1', 20_000);
      await page.waitForTimeout(1500);
      const hiddenState = await page.evaluate(() => ({
        paused: window.__vnbobo?.game?.()?.paused,
        slide: window.__vnbobo?.slide?.(),
        playing: [...document.querySelectorAll('audio,video')].filter((m) => !(m as HTMLMediaElement).paused).length,
      }));
      console.log(`[W18] celular-01 na janela: ${JSON.stringify(during)}; escondido: ${JSON.stringify(hiddenState)}`);
      expect(during.halted).toBe(true);
      expect(hiddenState).toEqual({ paused: true, slide: 'jogo.s1', playing: 0 });
      // voltou ao app: a pausa espera o Continuar
      await setHidden(page, false);
      await page.waitForSelector(action('resume'));
      await tapSelector(page, action('resume'));
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
    } finally {
      await ctx.close();
    }
  }, 180_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-02, REG-01, VER-04 — "Baixar capítulo" com o service worker de verdade
// ---------------------------------------------------------------------------------------------------------------------

async function serve(dir: string): Promise<VersionServer> {
  const s = await serveVersions(playerDir as string, dir);
  servers.push(s);
  return s;
}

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

async function waitControlled(page: Page): Promise<void> {
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 30_000 });
}

/** Capítulos › Baixar › confirmar (se perguntar). */
async function startDownload(page: Page): Promise<void> {
  await tapSelector(page, action('chapters'));
  await page.waitForSelector(action('offline-download-cap'), { timeout: 15_000 });
  await tapSelector(page, action('offline-download-cap'));
  await page.waitForFunction(
    () =>
      document.querySelector('[data-nv-action="offline-confirm-cap"]') !== null ||
      (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixando'),
    undefined,
    { timeout: 30_000 },
  );
  if (await has(page, action('offline-confirm-cap'))) await tapSelector(page, action('offline-confirm-cap'));
}

async function download(page: Page): Promise<void> {
  await startDownload(page);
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

/** Baixa a versão servida e joga até o s2 (o automático gravado). */
async function downloadAndPlay(page: Page, url: string): Promise<void> {
  await toTitle(page, url);
  await waitControlled(page);
  await page.waitForSelector(action('chapters'), { timeout: 8000 });
  await download(page);
  await tapSelector(page, action('back'));
  await waitScreen(page, 'title');
  await tapSelector(page, action('new-game'));
  await waitSlide(page, sid('s1'));
  await tapTo(page, sid('s2'));
  await page.evaluate(() => window.__vnbobo?.game?.()?.flush());
}

describe('W18 no Edge — "Baixar capítulo" com o service worker de verdade', () => {
  it('celular-02: o Voltar do Android no meio do download cancela (toast, nada mais baixa, a tela reaberta oferece baixar)', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(siteA);
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      await toTitle(page, `${srv.url}?sw=1&seed=w18-c02`);
      await waitControlled(page);
      await page.waitForSelector(action('chapters'), { timeout: 8000 });
      srv.delay(/^\/game\/media\//, 1500); // cada imagem leva 1,5 s: o download fica "Baixando…"
      await startDownload(page);
      await page.waitForFunction(
        () => (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixando'),
        undefined,
        { timeout: 30_000 },
      );
      await page.evaluate(() => history.back()); // o Voltar do Android
      await waitScreen(page, 'title');
      await page.waitForFunction(
        () => document.querySelector('.nvp-toast')?.textContent === 'Download cancelado',
        undefined,
        {
          timeout: 5000,
        },
      );
      await page.waitForTimeout(500);
      const at = srv.log.length;
      await page.waitForTimeout(4000);
      const later = srv.log.slice(at).filter((p) => p.startsWith('/game/'));
      console.log(`[W18] celular-02 pedidos de game/ nos 4 s depois do Voltar: ${later.length}`);
      expect(later).toEqual([]);
      await tapSelector(page, action('chapters'));
      await page.waitForSelector(action('offline-download-cap'), { timeout: 15_000 });
      expect(await statusText(page)).toMatch(/^Jogar sem internet:/);
    } finally {
      await ctx.close();
    }
  }, 240_000);

  it('REG-01: republicação SEM mudança — nenhum aviso, "Baixado", sem baixar mídia/pedaços; sem internet joga', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(siteA);
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      await downloadAndPlay(page, `${srv.url}?sw=1&seed=w18-reg01`);
      // o autor publica de novo o MESMO jogo (só o `builtAt` muda); o jogador abre online
      srv.publish(siteA2);
      srv.resetCounts();
      await toTitle(page, `${srv.url}?sw=1&seed=w18-reg01`);
      await page.waitForTimeout(3000);
      const notice = await noticeText(page);
      const fetched = srv.log.filter((p) => /^\/game\/(media|chapters)\//.test(p));
      console.log(`[W18] REG-01 online na A2: aviso "${notice}"; mídia/pedaços pedidos: ${fetched.length}`);
      expect(notice).toBe('');
      expect(fetched).toEqual([]);
      await tapSelector(page, action('chapters'));
      await page.waitForFunction(
        () => (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'),
        undefined,
        { timeout: 15_000 },
      );
      // sem internet: abre, sem aviso, Continuar → s2 → s3
      await ctx.setOffline(true);
      await toTitle(page, `${srv.url}?sw=1&seed=w18-reg01`);
      await page.waitForTimeout(1000);
      expect(await noticeText(page)).toBe('');
      await tapSelector(page, action('continue'));
      await waitSlide(page, sid('s2'), 15_000);
      expect(await has(page, '.nvp-start-error')).toBe(false);
      await tapTo(page, sid('s3'));
    } finally {
      await ctx.close();
    }
  }, 240_000);

  it('VER-04: download de antes da W17 (sem a cópia do par) e uma versão nova — sem internet a frase diz a verdade', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(siteA);
    const ctx = await swContext(browser);
    try {
      const page = await ctx.newPage();
      await downloadAndPlay(page, `${srv.url}?sw=1&seed=w18-ver04`);
      // como um download da W16: sem a cópia do par
      await page.evaluate(async () => {
        const pins = await caches.open('novelo-offline-pins');
        for (const r of await pins.keys()) await pins.delete(r);
      });
      srv.publish(siteB);
      await toTitle(page, `${srv.url}?sw=1&seed=w18-ver04`);
      await page.waitForFunction(() => document.querySelector('.nvp-offline-stale') !== null, undefined, {
        timeout: 10_000,
      });
      const online = await noticeText(page);
      await ctx.setOffline(true);
      await toTitle(page, `${srv.url}?sw=1&seed=w18-ver04`);
      await page.waitForFunction(() => document.querySelector('.nvp-offline-stale') !== null, undefined, {
        timeout: 10_000,
      });
      const offline = await noticeText(page);
      await tapSelector(page, action('continue'));
      await page.waitForSelector('.nvp-start-error', { timeout: 20_000 });
      await page.waitForFunction(
        () => (document.querySelector('.nvp-start-error .nvp-text')?.textContent ?? '').includes('anterior'),
        undefined,
        { timeout: 5000 },
      );
      const err = await page.evaluate(() => document.querySelector('.nvp-start-error .nvp-text')?.textContent ?? '');
      console.log(`[W18] VER-04 título online "${online}"; sem internet "${offline}"; Continuar: "${err}"`);
      expect(online).toContain('versão anterior');
      expect(offline).toContain('versão anterior');
      expect(err).toContain('baixada numa versão anterior');
    } finally {
      await ctx.close();
    }
  }, 240_000);
});
