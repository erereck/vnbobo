// @vitest-environment node
/**
 * F8.04 no Microsoft Edge — título desenhado e saída (F8_DESENHO §5.1) num SITE DE VERDADE: `buildSite` da CLI sobre
 * uma cópia SINTÉTICA da fixture `minimal` com o título desenhado de `f8-title-fixture.ts`, o player de PRODUÇÃO
 * (`vite build`), IndexedDB real. Servidor na faixa da F8.04 (6001–6009; a 6000 o Chromium recusa).
 *
 * 1. Edge (teclado e mouse): o título nativo NUNCA monta (observador desde o 1º script da página, abertura → jogo →
 *    "Sair para o título" → fim do capítulo); sem save o Continuar fica desabilitado e o Tab/Shift+Tab/setas nunca o
 *    selecionam; Enter ativa; Esc no título não abre nada; gravar e voltar ao título o habilita SEM recarregar; apagar
 *    o último (Carregar aberto do título) o desabilita; o Histórico abre e volta ao MESMO slide; no site o "Sair" some
 *    (com o gancho `quitlessSlide` ligado no jogo — pedido ao plantão; sem ele, a asserção é pulada e registrada).
 * 2. Android emulado 800×360 (toques reais): o título nativo nunca monta; o Continuar desabilitado não responde ao
 *    toque; os botões têm ≥ 44 px; tocar em Novo jogo começa o jogo.
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Project } from '@vnbobo/format';
import { TITLE, TITLE_BUTTONS, titleSection, withDesignedTitle } from './f8-title-fixture.ts';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapObject,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';

/** O jogo já liga o gancho `quitlessSlide` (pedido da F8.04 ao plantão)? */
const QUIT_HOOKED = readFileSync(resolve(REPO_ROOT, 'packages/runtime/src/dom/game-runtime.ts'), 'utf8').includes(
  'quitlessSlide(',
);
// 6000 é porta "insegura" no Chromium (X11 — ERR_UNSAFE_PORT): a faixa usada é 6001–6009
const PORTS = [6001, 6002, 6003, 6004, 6005, 6006, 6007, 6008, 6009];
const temps: string[] = [];
const temp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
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

let site: { url: string; server: Server } | null = null;
let browser: Browser | null = null;

async function listen(server: Server): Promise<number> {
  for (const port of PORTS) {
    const ok = await new Promise<boolean>((done) => {
      server.once('error', () => done(false));
      server.listen(port, '127.0.0.1', () => done(true));
    });
    if (ok) return port;
  }
  throw new Error('portas 6001–6009 ocupadas');
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const playerDir = await buildPlayerOnce();
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { vnboboPaths } = await import('../../cli/src/paths.ts');
  const root = temp('vnbobo-e2e-f804-');
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'titulo-f804');
  cpSync(resolve(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
  const project = withDesignedTitle(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project);
  project.id = 'titulo-f804';
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  mkdirSync(join(dir, 'chapters', 'menu'), { recursive: true });
  writeFileSync(join(dir, 'chapters', 'menu', 'm.json'), JSON.stringify(titleSection()));
  const r = await buildSite('titulo-f804', {
    paths,
    playerDist: playerDir,
    engine: { version: '0.0.0' },
    now: () => new Date('2026-10-28T12:00:00.000Z'),
  });
  const out = r.outDir;
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    let rel = decodeURIComponent(u.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const abs = normalize(join(out, rel));
    if (!abs.startsWith(out + sep) || !existsSync(abs) || !statSync(abs).isFile()) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader('content-type', MIME[extname(abs)] ?? 'application/octet-stream');
    res.end(readFileSync(abs));
  });
  const port = await listen(server);
  site = { url: `http://127.0.0.1:${port}/`, server };
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((ok) => (site ? site.server.close(() => ok()) : ok()));
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
}, 120_000);

/** Observador do título nativo desde o 1º script da página. */
const WATCH_NATIVE = `
  window.__f804native = 0;
  new MutationObserver(() => {
    if (document.querySelector('.nvp-title-menu-screen')) window.__f804native++;
  }).observe(document, { childList: true, subtree: true });
`;
const nativeSeen = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { __f804native: number }).__f804native);
const attr = (page: Page, id: string, name: string): Promise<string | null> =>
  page.evaluate(
    ([oid, n]) =>
      window.__vnbobo
        ?.game?.()
        ?.view?.get(oid as string)
        ?.el.getAttribute(n as string) ?? null,
    [id, name],
  );
const selected = (page: Page): Promise<string | null> =>
  page.evaluate((ids) => {
    const v = window.__vnbobo?.game?.()?.view;
    for (const id of ids) if (v?.get(id)?.el.dataset['nvSelected'] === '1') return id;
    return null;
  }, Object.values(TITLE_BUTTONS));
const exists = (page: Page, id: string): Promise<boolean> =>
  page.evaluate((oid) => window.__vnbobo?.game?.()?.view?.get(oid) !== undefined, id);
async function clickObject(page: Page, id: string): Promise<void> {
  const p = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
  if (!p) throw new Error(`objeto sem ponto: ${id}`);
  await page.mouse.click(p.x, p.y);
}
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** Uma tecla e a ESPERA da seleção mudar (com a máquina disputada, o quadro do jogo pode atrasar). */
async function step(page: Page, k: string): Promise<string | null> {
  const before = await selected(page);
  await page.keyboard.press(k);
  await page
    .waitForFunction(
      ({ ids, prev }) => {
        const v = window.__vnbobo?.game?.()?.view;
        let now: string | null = null;
        for (const id of ids) if (v?.get(id)?.el.dataset['nvSelected'] === '1') now = id;
        return now !== prev;
      },
      { ids: Object.values(TITLE_BUTTONS) as string[], prev: before },
      { timeout: 5000, polling: 20 },
    )
    .catch(() => undefined);
  return selected(page);
}

describe('F8.04 no Edge — título desenhado e saída', () => {
  it('teclado e mouse: nunca o nativo; Continuar desabilitado/fora do foco; Esc; save e apagar; Histórico; Sair', async (t) => {
    if (!browser || !site) return t.skip();
    const ctx = await browser.newContext({ viewport: { width: 800, height: 360 }, serviceWorkers: 'block' });
    await ctx.addInitScript(WATCH_NATIVE);
    const page = await ctx.newPage();
    const log = watchPage(page);
    try {
      await page.goto(`${site.url}?seed=f804`);
      await waitReady(page);
      await page.click('[data-nv-action="tap-to-play"]');
      await waitSlide(page, TITLE);
      // 1. sem save: Continuar desabilitado e nunca selecionado
      expect(await attr(page, TITLE_BUTTONS.cont, 'aria-disabled')).toBe('true');
      expect(await selected(page)).toBe(TITLE_BUTTONS.newGame);
      const seen = new Set<string | null>();
      for (const k of ['Tab', 'Tab', 'Tab', 'Tab', 'Tab', 'Shift+Tab', 'ArrowDown', 'ArrowUp', 'ArrowUp']) {
        seen.add(await step(page, k));
      }
      expect(seen.has(TITLE_BUTTONS.cont)).toBe(false);
      const reachable: string[] = [TITLE_BUTTONS.newGame, TITLE_BUTTONS.load, TITLE_BUTTONS.backlog];
      if (!QUIT_HOOKED) reachable.push(TITLE_BUTTONS.quit);
      for (const id of reachable) expect(seen.has(id), id).toBe(true);
      // o clique no Continuar desabilitado não faz nada
      await clickObject(page, TITLE_BUTTONS.cont);
      await pause(300);
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(TITLE);
      // 2. Esc no título: nada (nem a pausa)
      await page.keyboard.press('Escape');
      await pause(300);
      expect(await page.locator('.nvp-pause-screen').count()).toBe(0);
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.paused)).toBe(false);
      // 3. Histórico: abre e volta ao MESMO slide
      await clickObject(page, TITLE_BUTTONS.backlog);
      await page.waitForSelector('.nvp-backlog-screen');
      await page.click('[data-nv-action="backlog-close"]');
      await page.waitForSelector('.nvp-backlog-screen', { state: 'detached' });
      await pause(100);
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(TITLE);
      expect(await page.evaluate(() => window.__vnbobo?.game?.()?.paused)).toBe(false);
      // 4. Sair: some no site (com o gancho ligado no jogo)
      if (QUIT_HOOKED) expect(await exists(page, TITLE_BUTTONS.quit)).toBe(false);
      // 5. Novo jogo pelo teclado (Tab até ele + Enter) → a história; grava; "Sair para o título" da pausa
      for (let i = 0; i < 6 && (await selected(page)) !== TITLE_BUTTONS.newGame; i++) await step(page, 'Tab');
      expect(await selected(page)).toBe(TITLE_BUTTONS.newGame);
      await page.keyboard.press('Enter');
      await waitSlide(page, 'demo.s256');
      await page.evaluate(() => window.__vnbobo?.game?.()?.save('1'));
      await page.click('[data-nv-action="pause"]');
      await page.waitForSelector('[data-nv-action="quit"]');
      await page.click('[data-nv-action="quit"]');
      await waitSlide(page, TITLE);
      await page.waitForFunction(
        (id) => window.__vnbobo?.game?.()?.view?.get(id)?.el.getAttribute('aria-disabled') === null,
        TITLE_BUTTONS.cont,
      );
      expect(await selected(page)).toBe(TITLE_BUTTONS.cont);
      // 6. Carregar aberto do título → apagar o último → Voltar: o Continuar desabilita (sem recarregar)
      await clickObject(page, TITLE_BUTTONS.load);
      await page.waitForSelector('[data-nv-action="delete-1"]');
      // o autosave da entrada também é um save: apaga todos os que houver
      for (;;) {
        const del = await page.$('[data-nv-action^="delete-"]');
        if (!del) break;
        await del.click();
        await page.waitForSelector('[data-nv-action="confirm-ok"]');
        await page.click('[data-nv-action="confirm-ok"]');
        await page.waitForSelector('[role="alertdialog"]', { state: 'detached' });
        await pause(100);
      }
      await page.click('[data-nv-action="back"]');
      await page.waitForFunction(
        ({ id, t }) =>
          window.__vnbobo?.slide() === t &&
          window.__vnbobo?.game?.()?.view?.get(id)?.el.getAttribute('aria-disabled') === 'true',
        { id: TITLE_BUTTONS.cont as string, t: TITLE },
      );
      // 7. o fim do capítulo de história (sem returnTo, jogo sem import) → o título desenhado
      await clickObject(page, TITLE_BUTTONS.newGame);
      await waitSlide(page, 'demo.s256');
      await page.evaluate(() =>
        (window.__vnbobo?.game?.() as unknown as { request(r: unknown): Promise<void> })
          .request({ kind: 'endShow' })
          .catch(() => undefined),
      );
      await waitSlide(page, TITLE);
      expect(await nativeSeen(page)).toBe(0);
      expect(log.pageErrors).toEqual([]);
      if (!QUIT_HOOKED)
        t.annotate?.('gancho quitlessSlide ainda não ligado no jogo: o "Sair" do site não foi conferido');
    } finally {
      await ctx.close();
    }
  }, 120_000);

  it('Android emulado 800×360: nunca o nativo; Continuar desabilitado não responde ao toque; alvos ≥ 44 px', async (t) => {
    if (!browser || !site) return t.skip();
    const ctx = await androidContext(browser);
    await ctx.addInitScript(WATCH_NATIVE);
    const page = await ctx.newPage();
    const log = watchPage(page);
    try {
      await page.goto(`${site.url}?seed=f804a`);
      await waitReady(page);
      const tap = await page.locator('[data-nv-action="tap-to-play"]').boundingBox();
      if (!tap) throw new Error('sem "Toque para jogar"');
      await page.touchscreen.tap(tap.x + tap.width / 2, tap.y + tap.height / 2);
      await waitSlide(page, TITLE);
      const sizes = await page.evaluate(
        (ids) => {
          const v = window.__vnbobo?.game?.()?.view;
          return ids.map((id) => {
            const r = v?.get(id)?.el.getBoundingClientRect();
            return r ? Math.min(r.width, r.height) : 0;
          });
        },
        Object.values(TITLE_BUTTONS).slice(0, 4),
      );
      for (const s of sizes) expect(s).toBeGreaterThanOrEqual(44);
      expect(await attr(page, TITLE_BUTTONS.cont, 'aria-disabled')).toBe('true');
      await tapObject(page, TITLE_BUTTONS.cont);
      await pause(400);
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(TITLE);
      await tapObject(page, TITLE_BUTTONS.newGame);
      await waitSlide(page, 'demo.s256');
      expect(await nativeSeen(page)).toBe(0);
      expect(log.pageErrors).toEqual([]);
    } finally {
      await ctx.close();
    }
  }, 120_000);
});
