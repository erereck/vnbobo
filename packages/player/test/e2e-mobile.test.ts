// @vitest-environment node
/**
 * Acabamento F1 no celular (G7 — `docs/PLANO_F2.md`) no Microsoft Edge (fixture `minimal` e uma cópia
 * dela com um campo de senha), com toques DE VERDADE (Android emulado 800×360 e 16:9 960×540):
 * - controles dos minigames: `split`/`dpad` medidos (≥ 44/56 px) e MULTITOQUE pelo CDP (segurar ↑ e
 *   tocar Fogo com outro dedo; deslizar no direcional);
 * - ❚❚ numa tela 16:9 sem faixa: fora de todo objeto com toque (hit test do próprio player);
 * - folha de texto: tocar no campo pequeno de baixo → folha no topo; com a altura reduzida à metade
 *   (o teclado), o campo da folha continua à vista e aceita a senha;
 * - código de save: copiar (área de transferência de verdade), apagar o armazenamento, colar → mesmo
 *   slide e variáveis; exportar ARQUIVO (download) → importar (seletor de arquivo) idem;
 * - tela cheia: liga/desliga (`document.fullscreenElement`);
 * - pausa SOBREPOSTA (slide de pausa do capítulo): ⚙ Configurações + ⛶ empilhados fora de todo objeto
 *   com toque (hit test), ⚙ tocado de verdade abre as Configurações, a escolha vale sem "Voltar"
 *   (recarregar a página mantém) — notas 7 e 8 da G3 (retomada de 14/10 18h);
 * - PWA: com o service worker (`?sw=1`), "Baixar capítulo" → OFFLINE (`setOffline` + cache HTTP limpo) →
 *   começar o capítulo e jogar sem nenhuma requisição falha; atualização do service worker → "Atualizar"
 *   no título → a página recarrega com a versão nova.
 * Pulado se o Edge não estiver instalado.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ANDROID_UA,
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
let fieldServed: Served | null = null;
let fieldDir = '';
let pauseServed: Served | null = null;
let pauseDir = '';
let playerDir = '';

/** Cópia da fixture com um slide de senha (campo pequeno no terço de baixo, como a chave mestra do ep3). */
function makeFieldProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-g7-field-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const secPath = join(dir, 'chapters/demo/main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as SectionFile;
  p.variables.push({ name: 'senha', type: 'string', initial: '', scope: 'series' });
  (p.chapters[0] as Project['chapters'][number]).sections[0]?.slides.push('demo.s260');
  sec.slides.push({
    id: 'demo.s260',
    hidden: false,
    background: { type: 'solid', color: '#203040' },
    advance: { onClick: false },
    objects: [
      {
        id: 'demo.s260/2',
        name: 'Senha',
        kind: 'control',
        x: 380,
        y: 470,
        w: 200,
        h: 25,
        control: { type: 'textInput', variable: 'senha', password: true },
      },
    ],
  } as unknown as Slide);
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(secPath, JSON.stringify(sec));
  return dir;
}

/** Cópia da fixture com um slide de PAUSA do capítulo (sobreposição) com botões no canto de cima à direita. */
function makePauseProject(): string {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-g7-pause-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const secPath = join(dir, 'chapters/demo/main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as SectionFile;
  const obj = (id: string, y: number, onClick: unknown[]): unknown => ({
    id,
    name: id,
    kind: 'shape',
    x: 800,
    y,
    w: 150,
    h: 70,
    ui: true,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#335577' },
    on: { click: onClick },
  });
  sec.slides.push({
    id: 'demo.s260',
    hidden: true,
    background: { type: 'solid', color: '#101820' },
    advance: { onClick: false },
    objects: [obj('demo.s260/1', 10, [{ do: 'resume' }]), obj('demo.s260/2', 90, [{ do: 'save' }])],
  } as unknown as Slide);
  const ch = p.chapters[0] as Project['chapters'][number];
  const main = ch.sections[0] as Project['chapters'][number]['sections'][number];
  main.slides.push('demo.s260');
  main.hidden = [...(main.hidden ?? []), 'demo.s260'];
  ch.pauseSlide = 'demo.s260';
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(secPath, JSON.stringify(sec));
  return dir;
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: FIXTURE_DIR, playerDir, chunkSlides: 2 });
  fieldDir = makeFieldProject();
  fieldServed = await serveProject({ projectDir: fieldDir, playerDir });
  pauseDir = makePauseProject();
  pauseServed = await serveProject({ projectDir: pauseDir, playerDir });
}, 300_000); // o build do player (vite) passa de 1 min com a máquina carregada

afterAll(async () => {
  await browser?.close();
  await served?.close();
  await fieldServed?.close();
  await pauseServed?.close();
  if (fieldDir) rmSync(fieldDir, { recursive: true, force: true });
  if (pauseDir) rmSync(pauseDir, { recursive: true, force: true });
}, 120_000);

const base = (): string => (served as Served).url;

async function startAt(page: Page, url: string, slide: string): Promise<void> {
  await page.goto(url);
  await waitReady(page);
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitSlide(page, slide);
}

/** Caixa (px do cliente) de um seletor. */
async function box(page: Page, sel: string): Promise<{ x: number; y: number; w: number; h: number }> {
  const b = await page.locator(sel).first().boundingBox();
  if (!b) throw new Error(`sem caixa: ${sel}`);
  return { x: b.x, y: b.y, w: b.width, h: b.height };
}

describe('G7 no Edge: controles dos minigames', () => {
  it('split: botões ≥ 44 px; segurar ↑ (dedo 1) e tocar Fogo (dedo 2) ao mesmo tempo — toques reais do CDP', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await startAt(page, `${base()}?slide=demo.s256&seed=ctl`, 'demo.s256');
    // os controles que um módulo pediria (`GameUi.controls` do jogo, com uma função de registro)
    await page.evaluate(() => {
      const w = window as unknown as { __ctl: string[] };
      w.__ctl = [];
      const g = window.__vnbobo?.game?.() as unknown as {
        ui: { controls(s: object, p: (a: string, d: boolean) => void, o: object): void };
      };
      g.ui.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, (a, d) => w.__ctl.push(`${a}:${d ? 'down' : 'up'}`), {
        layout: 'split',
      });
    });
    await page.waitForSelector('.nvp-controls-split');
    const up = await box(page, '[data-nv-action="touch-up"]');
    const down = await box(page, '[data-nv-action="touch-down"]');
    const fire = await box(page, '[data-nv-action="touch-confirm"]');
    for (const b of [up, down, fire]) {
      expect(b.w).toBeGreaterThanOrEqual(44);
      expect(b.h).toBeGreaterThanOrEqual(44);
    }
    // movimento à esquerda, Fogo à direita, ↑ em cima de ↓
    expect(up.x + up.w).toBeLessThan(400);
    expect(fire.x).toBeGreaterThan(400);
    expect(up.y).toBeLessThan(down.y);
    const cdp = await ctx.newCDPSession(page);
    const c = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...c(up), id: 1 }] });
    await page.waitForTimeout(80);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { ...c(up), id: 1 },
        { ...c(fire), id: 2 },
      ],
    });
    await page.waitForTimeout(80);
    const held = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held.sort());
    // solta SÓ o dedo 2 (Fogo): no CDP, `touchEnd` com pontos solta os listados e `touchEnd` vazio solta
    // o resto (conferido no Edge — `local/.cache/g7/touch-semantics.ts`)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...c(fire), id: 2 }] });
    await page.waitForTimeout(80);
    const heldAfterFire = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held);
    // o dedo 1 escorrega para fora do botão sem soltar: continua segurando (captura do ponteiro)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: c(up).x + 60, y: c(up).y - 40, id: 1 }],
    });
    await page.waitForTimeout(50);
    const heldOutside = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(80);
    const trace = await page.evaluate(() => (window as unknown as { __ctl: string[] }).__ctl);
    expect(held).toEqual(['confirm', 'up']);
    expect(heldAfterFire).toEqual(['up']);
    expect(heldOutside).toEqual(['up']);
    expect(trace).toEqual(['up:down', 'confirm:down', 'confirm:up', 'up:up']);
    // nenhum toque nos botões virou clique/avanço no slide
    expect(await currentSlide(page)).toBe('demo.s256');
    // pausa esconde e solta; o fim do módulo (null) tira
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...c(down), id: 3 }] });
    await page.waitForTimeout(50);
    await page.evaluate(() => window.__vnbobo?.game?.()?.pause());
    await page.waitForTimeout(100);
    const paused = await page.evaluate(() => ({
      display: getComputedStyle(document.querySelector('.nvp-controls') as Element).display,
      held: window.__vnbobo?.touchControls?.()?.held,
    }));
    expect(paused).toEqual({ display: 'none', held: [] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.evaluate(() => window.__vnbobo?.game?.()?.resume());
    await page.evaluate(() => {
      const g = window.__vnbobo?.game?.() as unknown as { ui: { controls(s: null, p: () => void): void } };
      g.ui.controls(null, () => undefined);
    });
    expect(await page.locator('.nvp-controls').count()).toBe(0);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('❚❚ com um 2º dedo enquanto o 1º segura ↑ pausa — toques reais do CDP (pedido 5 da G3)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await startAt(page, `${base()}?slide=demo.s256&seed=pause2`, 'demo.s256');
    await page.evaluate(() => {
      const g = window.__vnbobo?.game?.() as unknown as {
        ui: { controls(s: object, p: (a: string, d: boolean) => void, o: object): void };
      };
      g.ui.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, () => undefined, { layout: 'split' });
    });
    await page.waitForSelector('.nvp-controls-split');
    const up = await box(page, '[data-nv-action="touch-up"]');
    const pause = await box(page, '[data-nv-action="pause"]');
    const c = (b: { x: number; y: number; w: number; h: number }) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ ...c(up), id: 1 }] });
    await page.waitForTimeout(80);
    const heldBefore = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held);
    // dedo 2 no ❚❚ (não primário: o navegador não gera click para ele) e solta só ele
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { ...c(up), id: 1 },
        { ...c(pause), id: 2 },
      ],
    });
    await page.waitForTimeout(60);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ ...c(pause), id: 2 }] });
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true, null, { timeout: 5000 });
    const heldPaused = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(heldBefore).toEqual(['up']);
    // a pausa solta o ↑ (nada fica preso)
    expect(heldPaused).toEqual([]);
    expect(await currentSlide(page)).toBe('demo.s256');
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);

  it('?dev=1: o botão "dev" não cai em cima do split nem do ❚❚, nem depois de uma pausa (pedidos 4 da G3 e 5 da G6)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    await startAt(page, `${base()}?dev=1&slide=demo.s256&seed=devbtn`, 'demo.s256');
    await page.evaluate(() => {
      const g = window.__vnbobo?.game?.() as unknown as {
        ui: { controls(s: object, p: (a: string, d: boolean) => void, o: object): void };
      };
      g.ui.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, () => undefined, { layout: 'split' });
    });
    await page.waitForSelector('.nvp-controls-split');
    const probe = (): Promise<{ hits: (string | null)[]; overlap: number }> =>
      page.evaluate(() => {
        const dev = document.querySelector('[data-nv-action="dev-panel"]')?.getBoundingClientRect();
        const hits: (string | null)[] = [];
        let overlap = 0;
        for (const sel of ['touch-up', 'touch-down', 'touch-confirm', 'pause']) {
          const r = document.querySelector(`[data-nv-action="${sel}"]`)?.getBoundingClientRect();
          if (!r) continue;
          const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          hits.push(el?.closest('[data-nv-action]')?.getAttribute('data-nv-action') ?? null);
          if (dev) {
            const w = Math.min(r.right, dev.right) - Math.max(r.left, dev.left);
            const h = Math.min(r.bottom, dev.bottom) - Math.max(r.top, dev.top);
            if (w > 0 && h > 0) overlap += w * h;
          }
        }
        return { hits, overlap };
      });
    const before = await probe();
    await tapSelector(page, '[data-nv-action="pause"]');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
    await page.evaluate(() => window.__vnbobo?.game?.()?.resume());
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
    const after = await probe();
    const want = ['touch-up', 'touch-down', 'touch-confirm', 'pause'];
    expect(before).toEqual({ hits: want, overlap: 0 });
    expect(after).toEqual({ hits: want, overlap: 0 });
    // o "dev" continua lá (canto de cima à esquerda) e abre o painel
    await tapSelector(page, '[data-nv-action="dev-panel"]');
    await page.waitForSelector('[data-nv-action="dev-win-module"]');
    await ctx.close();
  }, 60_000);

  it('dpad: braços ≥ 56 px; deslizar ↑ → → sem soltar; OK com outro dedo', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    await startAt(page, `${base()}?slide=demo.s256&seed=dpad`, 'demo.s256');
    await page.evaluate(() => {
      const w = window as unknown as { __ctl: string[] };
      w.__ctl = [];
      const g = window.__vnbobo?.game?.() as unknown as {
        ui: { controls(s: object, p: (a: string, d: boolean) => void, o: object): void };
      };
      g.ui.controls(
        { up: '↑', down: '↓', left: '←', right: '→', confirm: 'OK' },
        (a, d) => w.__ctl.push(`${a}:${d ? 'down' : 'up'}`),
        { layout: 'dpad' },
      );
    });
    await page.waitForSelector('.nvp-dpad');
    const pad = await box(page, '.nvp-dpad');
    const arms = await page.$$eval('.nvp-dpad-arm', (els) =>
      els.map((e) => {
        const r = e.getBoundingClientRect();
        return { w: r.width, h: r.height };
      }),
    );
    expect(arms).toHaveLength(4);
    for (const a of arms) {
      expect(a.w).toBeGreaterThanOrEqual(56);
      expect(a.h).toBeGreaterThanOrEqual(56);
    }
    const ok = await box(page, '[data-nv-action="touch-confirm"]');
    const cx = pad.x + pad.w / 2;
    const cy = pad.y + pad.h / 2;
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: pad.y + 20, id: 1 }] });
    await page.waitForTimeout(50);
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: cx + (i * (pad.w / 2 - 20)) / 6, y: pad.y + 20 + (i * (cy - pad.y - 20)) / 6, id: 1 }],
      });
      await page.waitForTimeout(20);
    }
    const right = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { x: pad.x + pad.w - 20, y: cy, id: 1 },
        { x: ok.x + ok.w / 2, y: ok.y + ok.h / 2, id: 2 },
      ],
    });
    await page.waitForTimeout(50);
    const both = await page.evaluate(() => window.__vnbobo?.touchControls?.()?.held.sort());
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(50);
    const trace = await page.evaluate(() => (window as unknown as { __ctl: string[] }).__ctl);
    expect(right).toEqual(['right']);
    expect(both).toEqual(['confirm', 'right']);
    expect(trace[0]).toBe('up:down');
    expect(trace).toContain('right:down');
    expect(trace.filter((x) => x.endsWith(':down')).length).toBe(trace.filter((x) => x.endsWith(':up')).length);
    await ctx.close();
  }, 60_000);
});

describe('G7 no Edge: ❚❚ numa tela 16:9 e folha de texto', () => {
  it('16:9 (960×540, toque): o ❚❚ fica sobre o palco, semitransparente, sem tocar em objeto com toque (hit test)', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser, { width: 960, height: 540 });
    const page = await ctx.newPage();
    await startAt(page, `${base()}?slide=demo.s256&seed=p169`, 'demo.s256');
    const r = await page.evaluate(() => {
      const spot = window.__vnbobo?.pauseSpot?.();
      const g = window.__vnbobo?.game?.();
      const v = g?.view;
      if (!spot || !v) return null;
      let hits = 0;
      const s = spot.stageRect;
      for (let i = 0; i <= 8; i++)
        for (let j = 0; j <= 8; j++)
          if (v.hitTest(s.x + (s.w * i) / 8, s.y + (s.h * j) / 8, { interaction: 'click' })) hits++;
      const b = document.querySelector('.nvp-pausebtn') as HTMLElement;
      return { spot, hits, opacity: getComputedStyle(b).opacity };
    });
    expect(r).not.toBeNull();
    expect(r?.spot.onStage).toBe(true);
    expect(r?.spot.blocked).toBe(0);
    expect(r?.hits).toBe(0);
    expect(Number(r?.opacity)).toBeLessThan(0.7);
    // tocar no ❚❚ pausa (não vai para o slide)
    await tapSelector(page, '[data-nv-action="pause"]');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
    await ctx.close();
  }, 60_000);

  it('campo pequeno embaixo: tocar abre a folha no topo; com a altura pela metade (teclado) ela segue à vista e aceita a senha', async (t) => {
    if (!browser || !fieldServed) return t.skip();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await startAt(page, `${fieldServed.url}?slide=demo.s260&seed=field`, 'demo.s260');
    const field = await box(page, '.nv-input');
    expect(field.y).toBeGreaterThan(360 * 0.66); // terço de baixo
    await page.touchscreen.tap(field.x + field.w / 2, field.y + field.h / 2);
    await page.waitForSelector('.nvp-sheet');
    // o teclado sobe: metade da altura
    await page.setViewportSize({ width: 800, height: 180 });
    await page.waitForTimeout(200);
    const sheet = await box(page, '.nvp-sheet-input');
    const active = await page.evaluate(() => document.activeElement?.classList.contains('nvp-sheet-input'));
    expect(active).toBe(true);
    expect(sheet.y).toBeGreaterThanOrEqual(0);
    expect(sheet.y + sheet.h).toBeLessThanOrEqual(180);
    expect(sheet.h).toBeGreaterThanOrEqual(44);
    await page.keyboard.type('Chave123');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.state.vars['senha'] === 'Chave123');
    expect(await page.locator('.nvp-sheet').count()).toBe(0);
    await page.setViewportSize({ width: 800, height: 360 });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 60_000);
});

describe('G7 no Edge: código de save, arquivo e tela cheia', () => {
  it('slot 1 → código (copiar) → armazenamento apagado → colar → Continuar = mesmo slide e variáveis; arquivo idem', async (t) => {
    if (!browser) return t.skip();
    const ctx = await androidContext(browser);
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base() });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await startAt(page, `${base()}?slide=demo.s257&seed=code`, 'demo.s257');
    await page.evaluate(() => window.__vnbobo?.game?.()?.setVar('money', 321));
    await tapSelector(page, '[data-nv-action="pause"]');
    await tapSelector(page, '[data-nv-action="save"]');
    await tapSelector(page, '[data-nv-action="slot-1"]');
    await page.waitForSelector('[data-nv-action="quit"]');
    await tapSelector(page, '[data-nv-action="quit"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="load"]');
    await tapSelector(page, '[data-nv-action="code-1"]');
    const code = await page.inputValue('.nvp-code');
    expect(code.startsWith('NV1.')).toBe(true);
    await tapSelector(page, '[data-nv-action="copy-code"]');
    await page.waitForFunction(() => document.querySelector('.nvp-toast')?.textContent === 'Código copiado');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
    // arquivo
    const dl = page.waitForEvent('download');
    await tapSelector(page, '[data-nv-action="export-file"]');
    const download = await dl;
    const file = join(mkdtempSync(join(tmpdir(), 'vnbobo-g7-dl-')), download.suggestedFilename());
    await download.saveAs(file);
    expect(download.suggestedFilename()).toBe('minimal-slot1.txt');
    // apaga TODO o armazenamento e recarrega
    const wipe = async (): Promise<void> => {
      await page.evaluate(
        () =>
          new Promise<void>((res) => {
            const r = indexedDB.deleteDatabase('novelo');
            r.onsuccess = r.onerror = r.onblocked = () => res();
          }),
      );
      await page.goto(`${base()}?seed=code2`);
      await waitReady(page);
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitScreen(page, 'title');
    };
    await wipe();
    expect(await page.locator('[data-nv-action="continue"]').count()).toBe(0);
    await tapSelector(page, '[data-nv-action="load"]');
    await tapSelector(page, '[data-nv-action="paste-code"]');
    await tapSelector(page, '[data-nv-action="paste-clipboard"]');
    await page.waitForFunction((c) => (document.querySelector('.nvp-code') as HTMLTextAreaElement)?.value === c, code);
    await tapSelector(page, '[data-nv-action="paste-load"]');
    await waitSlide(page, 'demo.s257');
    expect(await page.evaluate(() => window.__vnbobo?.game?.()?.state.vars['money'])).toBe(321);
    // Continuar depois (o código virou o slot 1)
    await tapSelector(page, '[data-nv-action="pause"]');
    await tapSelector(page, '[data-nv-action="quit"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="continue"]');
    await waitSlide(page, 'demo.s257');
    expect(await page.evaluate(() => window.__vnbobo?.game?.()?.state.vars['money'])).toBe(321);
    // arquivo num armazenamento apagado
    await wipe();
    await tapSelector(page, '[data-nv-action="load"]');
    const chooser = page.waitForEvent('filechooser');
    await tapSelector(page, '[data-nv-action="import-file"]');
    await (await chooser).setFiles(file);
    await waitSlide(page, 'demo.s257');
    expect(await page.evaluate(() => window.__vnbobo?.game?.()?.state.vars['money'])).toBe(321);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 90_000);

  it('tela cheia: o ícone do título liga e desliga (document.fullscreenElement); "Tela cheia" na pausa', async (t) => {
    if (!browser) return t.skip();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await ctx.newPage();
    await page.goto(`${base()}?seed=fs`);
    await waitReady(page);
    await page.click('[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    const supported = await page.evaluate(() => document.fullscreenEnabled);
    if (!supported) {
      expect(await page.locator('[data-nv-action="fullscreen"]').count()).toBe(0);
      await ctx.close();
      return;
    }
    await page.click('[data-nv-action="fullscreen"]');
    await page.waitForFunction(() => document.fullscreenElement !== null);
    expect(await page.getAttribute('[data-nv-action="fullscreen"]', 'aria-label')).toBe('Sair da tela cheia');
    await page.click('[data-nv-action="fullscreen"]');
    await page.waitForFunction(() => document.fullscreenElement === null);
    await page.click('[data-nv-action="new-game"]');
    await waitSlide(page, 'demo.s256');
    await page.click('[data-nv-action="pause"]');
    await page.click('[data-nv-action="fullscreen-pause"]');
    await page.waitForFunction(() => document.fullscreenElement !== null);
    expect(await page.getAttribute('[data-nv-action="fullscreen-pause"]', 'aria-label')).toBe('Sair da tela cheia');
    await ctx.close();
  }, 60_000);
});

describe('G7 no Edge: Configurações na pausa sobreposta (notas 7 e 8 da G3)', () => {
  for (const size of [
    { width: 800, height: 360 },
    { width: 960, height: 540 },
  ]) {
    it(`${size.width}×${size.height}, toque: ⚙ + ⛶ fora dos objetos da pausa; ⚙ → Configurações; a escolha vale sem "Voltar"`, async (t) => {
      if (!browser || !pauseServed) return t.skip();
      const ctx = await androidContext(browser, size);
      const page = await ctx.newPage();
      const log = watchPage(page);
      await startAt(page, `${pauseServed.url}?slide=demo.s256&seed=pf${size.width}`, 'demo.s256');
      await tapSelector(page, '[data-nv-action="pause"]');
      await page.waitForSelector('.nvp-floatbar [data-nv-action="settings-overlay"]');
      // hit test da pausa (a visão é a do slide da pausa) em 9×9 pontos de CADA botão flutuante
      const r = await page.evaluate(() => {
        const nv = window.__vnbobo;
        const v = nv?.game?.()?.view;
        const bar = document.querySelector('.nvp-floatbar') as HTMLElement | null;
        if (!nv?.toClient || !v || !bar) return null;
        // px do cliente → pt do palco pelo inverso do `toClient` (linear: escala + deslocamento)
        const o = nv.toClient(0, 0);
        const u = nv.toClient(100, 100);
        const sx = (u.x - o.x) / 100;
        const sy = (u.y - o.y) / 100;
        const out: { action: string | null; w: number; h: number; hits: number; onTop: boolean }[] = [];
        for (const b of [...bar.children] as HTMLElement[]) {
          const r = b.getBoundingClientRect();
          let hits = 0;
          for (let i = 0; i <= 8; i++)
            for (let j = 0; j <= 8; j++) {
              const x = (r.left + (r.width * i) / 8 - o.x) / sx;
              const y = (r.top + (r.height * j) / 8 - o.y) / sy;
              if (v.hitTest(x, y, { interaction: 'click' })) hits++;
            }
          const c = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          out.push({ action: b.getAttribute('data-nv-action'), w: r.width, h: r.height, hits, onTop: c === b });
        }
        return { slide: v.slide.id, corner: bar.dataset['corner'] ?? null, buttons: out };
      });
      expect(r).not.toBeNull();
      expect(r?.slide).toBe('demo.s260');
      const fsSupported = await page.evaluate(() => document.fullscreenEnabled);
      expect(r?.buttons.map((b) => b.action)).toEqual(
        fsSupported ? ['settings-overlay', 'fullscreen-overlay'] : ['settings-overlay'],
      );
      for (const b of r?.buttons ?? []) {
        expect(b.w).toBeGreaterThanOrEqual(44);
        expect(b.h).toBeGreaterThanOrEqual(44);
        expect(b.hits, `${b.action} em cima de objeto da pausa (canto ${r?.corner})`).toBe(0);
        expect(b.onTop).toBe(true);
      }
      // ⚙ tocado de verdade → Configurações; liga "Pular minigames" com um toque; a pausa continua
      await tapSelector(page, '[data-nv-action="settings-overlay"]');
      await page.waitForSelector('.nvp-settings-screen');
      expect(await page.locator('.nvp-floatbar').count()).toBe(0);
      await tapSelector(page, '[data-nv-action="story-mode"]');
      expect(await page.isChecked('[data-nv-action="story-mode"]')).toBe(true);
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.paused)).toBe(true);
      // recarregar SEM "Voltar" (a aba morta pelo Android): a escolha ficou gravada
      await page.waitForTimeout(150);
      await page.reload();
      await waitReady(page);
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitSlide(page, 'demo.s256');
      await tapSelector(page, '[data-nv-action="pause"]');
      await page.waitForSelector('[data-nv-action="settings-overlay"]');
      await tapSelector(page, '[data-nv-action="settings-overlay"]');
      await page.waitForSelector('.nvp-settings-screen');
      expect(await page.isChecked('[data-nv-action="story-mode"]')).toBe(true);
      // Voltar → a pausa e os flutuantes de volta; continuar pelo slide da pausa → somem
      await tapSelector(page, '[data-nv-action="back"]');
      await page.waitForSelector('.nvp-floatbar');
      await page.evaluate(() => window.__vnbobo?.game?.()?.input({ type: 'click', object: 'demo.s260/1', t: 0 }));
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
      expect(await page.locator('.nvp-floatbar').count()).toBe(0);
      expect(log.pageErrors).toEqual([]);
      expect(await page.evaluate(() => window.__vnbobo?.errors() ?? [])).toEqual([]);
      await ctx.close();
    }, 90_000);
  }
});

describe('G7 no Edge: PWA (service worker de verdade)', () => {
  async function swContext(b: Browser): Promise<BrowserContext> {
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

  it('Baixar capítulo → offline (sem cache HTTP) → começar e jogar o capítulo sem requisição falha', async (t) => {
    if (!browser) return t.skip();
    const ctx = await swContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${base()}?sw=1&seed=off`);
    await waitReady(page);
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 20_000 });
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="chapters"]');
    await tapSelector(page, '[data-nv-action="offline-download-demo"]');
    // W7: o tamanho aparece ANTES de baixar (1º toque pergunta)
    await tapSelector(page, '[data-nv-action="offline-confirm-demo"]');
    await page.waitForFunction(
      () => (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'),
      undefined,
      { timeout: 20_000 },
    );
    // Sem o cache HTTP (a mídia do servidor de teste vai com `max-age`): o que carregar offline vem do Cache
    // Storage pelo service worker. `Network.setCacheDisabled` vale para a página; o `clearBrowserCache` levava
    // 100–185 s no Edge com o service worker ativo (medido, `local/.cache/g7/offline-debug.ts`).
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    const viaSw: string[] = [];
    page.on('response', (r) => {
      if (/\/game\//.test(r.url()) && r.fromServiceWorker()) viaSw.push(r.url());
    });
    await ctx.setOffline(true);
    log.failedRequests.length = 0;
    await tapSelector(page, '[data-nv-action="chapter-start-demo"]');
    await waitSlide(page, 'demo.s256');
    // joga: botão → fala (toque completa e avança) → mensagem com auto-avanço → fim (título)
    const seen = new Set<string>();
    for (let i = 0; i < 12 && (await page.evaluate(() => window.__vnbobo?.screen?.())) === 'game'; i++) {
      const s = await currentSlide(page);
      if (s) seen.add(s);
      if (s === 'demo.s259') break; // auto-avanço → endShow (toques aqui só caem no `onExit`)
      const p = await page.evaluate(() => {
        const v = window.__vnbobo?.game?.()?.view;
        const target = v?.slide.objects.find((o) => o.on?.click?.length)?.id;
        return (target ? window.__vnbobo?.objectPoint?.(target) : null) ?? window.__vnbobo?.freePoint?.() ?? null;
      });
      if (p) await page.touchscreen.tap(p.x, p.y);
      const win = page.locator('[data-nv-action="win"]');
      if (await win.count()) await win.first().tap();
      await page.waitForTimeout(700);
    }
    await waitScreen(page, 'title', 20_000);
    expect(seen.size).toBeGreaterThanOrEqual(3);
    expect(log.failedRequests).toEqual([]);
    expect(viaSw.length).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__vnbobo?.errors().filter((e) => e.startsWith('error')))).toEqual([]);
    // fechar e reabrir OFFLINE: a casca (precache) e o capítulo baixado abrem o jogo
    await page.reload();
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="chapters"]');
    await tapSelector(page, '[data-nv-action="chapter-start-demo"]');
    await waitSlide(page, 'demo.s256');
    expect(log.pageErrors).toEqual([]);
    await ctx.setOffline(false);
    await ctx.close();
  }, 120_000);

  it('atualização: service worker novo esperando → "Atualizar" no título → recarrega com a versão nova', async (t) => {
    if (!browser) return t.skip();
    // cópia do player só deste teste (o sw.js muda no meio)
    const dir = mkdtempSync(join(tmpdir(), 'vnbobo-g7-sw-'));
    cpSync(playerDir, dir, { recursive: true });
    const srv = await serveProject({ projectDir: FIXTURE_DIR, playerDir: dir });
    const ctx = await swContext(browser);
    const page = await ctx.newPage();
    try {
      await page.goto(`${srv.url}?sw=1&seed=upd`);
      await waitReady(page);
      await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 20_000 });
      const v1 = await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL);
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitScreen(page, 'title');
      expect(await page.locator('[data-nv-action="apply-update"]').count()).toBe(0);
      // publica uma versão nova do service worker e pede a checagem (o navegador faz isso sozinho ao navegar)
      writeFileSync(join(dir, 'sw.js'), `${readFileSync(join(dir, 'sw.js'), 'utf8')}\n// versão 2\n`);
      await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
      await page.waitForSelector('[data-nv-action="apply-update"]', { timeout: 20_000 });
      await page.evaluate(() => ((window as unknown as { __marker: number }).__marker = 1));
      const nav = page.waitForEvent('framenavigated');
      await tapSelector(page, '[data-nv-action="apply-update"]');
      await nav;
      await waitReady(page);
      const after = await page.evaluate(() => ({
        marker: (window as unknown as { __marker?: number }).__marker ?? null,
        waiting: navigator.serviceWorker.controller !== null,
      }));
      expect(after).toEqual({ marker: null, waiting: true });
      const reg = await page.evaluate(() =>
        navigator.serviceWorker.getRegistration().then((r) => ({ waiting: !!r?.waiting, active: !!r?.active })),
      );
      expect(reg).toEqual({ waiting: false, active: true });
      expect(v1).toContain('sw.js');
    } finally {
      await ctx.close();
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 90_000);
});
