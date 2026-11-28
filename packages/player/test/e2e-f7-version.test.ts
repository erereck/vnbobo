// @vitest-environment node
/**
 * R1 (F7) — REPUBLICAR SEM MISTURAR VERSÕES, no Microsoft Edge (Android emulado 800×360, toques reais). O player é
 * construído (`vite build`) COM os ganchos pedidos pela R1 (`e2e-f7-hooks.ts`: runtime + `app.ts` + `main.ts` +
 * `index.html`, e a CSP da L04 simulada) e servido por um servidor estático de teste que TROCA o `game/` no meio da
 * partida (`e2e-f7-site.ts`) — o jogo é SINTÉTICO (`runtime/test/dom-f7-version-support.ts`).
 * (a) sessão na versão A; o site troca para B; navegar até o slide do pedaço mudado → slide de B, 0 erros, estado igual
 *     ao de uma partida de controle só em A, ≤ 1 releitura; com a retenção do B1 o pedaço de A serve e nada é relido;
 *     estrutura mudada (slide novo, apagado com `redirects`, variável nova); slide apagado sem destino (a tela) e com
 *     destino (sem o toast de falha); o slide da TELA apagado com a troca pela pré-carga (o toque sai dele — a ponte);
 * (c) `index.html` por `file://`: a mensagem aparece (depois do atraso) com a CSP ligada e nenhum erro além do
 *     bloqueio do bundle; por `http://` nunca aparece — nem com o JS do player atrasado 3 s.
 * Pulado sem o Edge. Os números vão para o relatório no console (`[R1]`).
 */
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  makeVersion,
  publish,
  sid,
  withRetention,
  type PublishedSite,
  type SyntheticVersion,
  type VersionSpec,
} from '../../runtime/test/dom-f7-version-support.ts';
import {
  ANDROID_UA,
  androidContext,
  launchEdge,
  tapSelector,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
  type PageLog,
} from './support/edge.ts';
import { R1_HOOKS, buildHookedPlayer } from './e2e-f7-hooks.ts';
import { serveVersions, tempDir, writeGame, type VersionServer } from './e2e-f7-site.ts';

const EIGHT = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];

let browser: Browser | null = null;
let player: Awaited<ReturnType<typeof buildHookedPlayer>> | null = null;
const tmp = tempDir('vnbobo-r1-sites-');
const servers: VersionServer[] = [];

/** Grava o `game/` de uma versão (com as imagens de `also`) e devolve a pasta. */
function game(name: string, site: PublishedSite, ...versions: SyntheticVersion[]): string {
  return writeGame(join(tmp.dir, name), site, versions);
}

interface Sites {
  a: string;
  b: string;
  bRetained: string;
  a0: string;
  b0: string;
  c: string;
  d0: string;
  /** B com o s1 E o s5 mudados (pedaços 0 e 2 com nome novo) — o cache do service worker perde o pedaço 0 de A. */
  b15: string;
  /** A com o s3 de BOTÃO (não é slide de fala) — o "Atualizar" do service worker novo aparece nele. */
  menu: string;
  /** B sem o s4 (o slide que vai estar NA TELA quando a pré-carga achar o 404), sem e com `redirects` s4 → s5. */
  e4: string;
  e4r: string;
  /** Sem pré-carga: s5 apagado COM destino (`redirects` s5 → s6). */
  f0: string;
  /** Estrutura de A (para conferir o estado). */
  va: SyntheticVersion;
  sa: PublishedSite;
  sb15: PublishedSite;
}
let sites: Sites | null = null;

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  player = await buildHookedPlayer({ csp: true });
  const A: VersionSpec = { label: 'A', slides: EIGHT };
  const va = makeVersion(A);
  const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s5'] });
  const sa = publish(va);
  const sb = publish(vb);
  // sem pré-carga: a troca acontece na NAVEGAÇÃO
  const va0 = makeVersion({ ...A, slidesAhead: 0 });
  const vb0 = makeVersion({ label: 'B', slides: EIGHT, changed: ['s5'], slidesAhead: 0 });
  // estrutura: s4b depois do s4, s6 apagado (→ s7), variável nova
  const vc = makeVersion({
    label: 'C',
    slides: ['s1', 's2', 's3', 's4', 's4b', 's5', 's7', 's8'],
    extraVars: { extra: 7 },
    redirects: { s6: 's7' },
    contentVersion: 2,
  });
  // s5 apagado SEM destino
  const vd0 = makeVersion({ label: 'D', slides: EIGHT.filter((s) => s !== 's5'), slidesAhead: 0 });
  const vb15 = makeVersion({ label: 'B', slides: EIGHT, changed: ['s1', 's5'] });
  const sb15 = publish(vb15);
  const vm = makeVersion({ ...A, buttons: ['s3'] });
  const noS4 = EIGHT.filter((s) => s !== 's4');
  const ve4 = makeVersion({ label: 'E', slides: noS4 });
  const ve4r = makeVersion({ label: 'E', slides: noS4, redirects: { s4: 's5' } });
  const vf0 = makeVersion({
    label: 'F',
    slides: EIGHT.filter((s) => s !== 's5'),
    redirects: { s5: 's6' },
    slidesAhead: 0,
  });
  sites = {
    e4: game('e4', publish(ve4), ve4),
    e4r: game('e4r', publish(ve4r), ve4r),
    f0: game('f0', publish(vf0), vf0),
    a: game('a', sa, va),
    b: game('b', sb, vb),
    bRetained: game('b-retida', withRetention(sb, sa), vb, va),
    a0: game('a0', publish(va0), va0),
    b0: game('b0', publish(vb0), vb0),
    c: game('c', publish(vc), vc),
    d0: game('d0', publish(vd0), vd0),
    b15: game('b15', sb15, vb15),
    menu: game('menu', publish(vm), vm),
    va,
    sa,
    sb15,
  };
}, 300_000); // o `vite build` do player passa de 1 min com a máquina carregada

afterAll(async () => {
  await browser?.close();
  for (const s of servers) await s.close();
  player?.dispose();
  tmp.dispose();
}, 180_000);

async function serve(gameDir: string): Promise<VersionServer> {
  const s = await serveVersions((player as NonNullable<typeof player>).dir, gameDir);
  servers.push(s);
  return s;
}

/** Registra os toasts e as violações de CSP desde o começo da página. */
async function instrument(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    const w = window as unknown as { __toasts: string[]; __csp: string[] };
    w.__toasts = [];
    w.__csp = [];
    document.addEventListener('securitypolicyviolation', (e) => w.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    new MutationObserver((ms) => {
      for (const m of ms)
        for (const n of m.addedNodes)
          if (n instanceof HTMLElement && n.classList.contains('nvp-toast')) w.__toasts.push(n.textContent ?? '');
    }).observe(document, { childList: true, subtree: true });
  });
}

interface Session {
  ctx: BrowserContext;
  page: Page;
  log: PageLog;
}

async function newGame(srv: VersionServer, seed: string): Promise<Session> {
  const ctx = await androidContext(browser as Browser);
  await instrument(ctx);
  const page = await ctx.newPage();
  const log = watchPage(page);
  await page.goto(`${srv.url}?seed=${seed}`);
  await waitReady(page);
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitScreen(page, 'title');
  await tapSelector(page, '[data-nv-action="new-game"]');
  await waitSlide(page, sid('s1'));
  return { ctx, page, log };
}

/** Toque em "qualquer lugar" até o slide `id` entrar (o 1º toque pode só completar a fala). Devolve o tempo (ms). */
async function tapTo(page: Page, id: string): Promise<number> {
  const t0 = Date.now();
  for (let i = 0; i < 4; i++) {
    const free = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
    await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 120);
    try {
      await waitSlide(page, id, 4000);
      return Date.now() - t0;
    } catch {
      // ainda não: o toque completou a fala ou a navegação demorou
    }
  }
  await waitSlide(page, id, 4000);
  return Date.now() - t0;
}

const stageText = (page: Page): Promise<string> =>
  page.evaluate(() => document.querySelector('.nvp-host')?.textContent ?? '');
const stageImages = (page: Page): Promise<string[]> =>
  page.evaluate(() => [...document.querySelectorAll('.nvp-host img')].map((i) => i.getAttribute('src') ?? ''));
const gameState = (page: Page): Promise<Record<string, unknown>> =>
  page.evaluate(() => JSON.parse(JSON.stringify(window.__vnbobo?.game?.()?.state ?? null)) as Record<string, unknown>);
const errors = (page: Page): Promise<string[]> => page.evaluate(() => window.__vnbobo?.errors() ?? []);
const toasts = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __toasts: string[] }).__toasts);
const cspViolations = (page: Page): Promise<string[]> =>
  page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);

function withoutPlaytime(s: Record<string, unknown>): Record<string, unknown> {
  const c = JSON.parse(JSON.stringify(s)) as Record<string, unknown> & { entry?: Record<string, unknown> };
  delete c['playtimeMs'];
  if (c.entry) delete c.entry['playtimeMs'];
  return c;
}

/** Erros de console que NÃO são o 404 esperado do pedaço da versão anterior. */
function unexpectedConsole(log: PageLog): string[] {
  return log.console
    .filter((m) => m.type === 'error')
    .map((m) => m.text)
    .filter((t) => !/status of 404/.test(t));
}

function report(what: string, data: unknown): void {
  console.log(`[R1] ${what}: ${JSON.stringify(data)}`);
}

describe('R1 no Edge — republicar no meio da partida (player com os ganchos)', () => {
  it('os ganchos do pedido se aplicam ao código de hoje (ou já estão nele)', (t) => {
    if (!browser || !player) return t.skip();
    const seen = new Set([...player.report.applied, ...player.report.already]);
    expect([...seen].sort()).toEqual(R1_HOOKS.map((h) => h.id).sort());
    report('ganchos', { aplicados: player.report.applied.size, jaNoCodigo: player.report.already.size });
  });

  it('(a) sessão em A, o site troca para B: o slide do pedaço mudado vem de B, 0 erros, estado = controle, 1 releitura', async (t) => {
    if (!browser || !sites) return t.skip();
    // controle: a partida inteira em A
    const ctlSrv = await serve(sites.a);
    const ctl = await newGame(ctlSrv, 'r1');
    for (const s of ['s2', 's3', 's4', 's5']) await tapTo(ctl.page, sid(s));
    const want = withoutPlaytime(await gameState(ctl.page));
    expect(await stageText(ctl.page)).toContain('Fala s5');
    await ctl.ctx.close();
    // a mesma partida, com a troca no s3
    const srv = await serve(sites.a);
    const s = await newGame(srv, 'r1');
    await tapTo(s.page, sid('s2'));
    await tapTo(s.page, sid('s3'));
    const builds0 = srv.count('/game/build.json');
    srv.publish(sites.b);
    await tapTo(s.page, sid('s4'));
    const ms = await tapTo(s.page, sid('s5'));
    await s.page.waitForTimeout(300);
    const text = await stageText(s.page);
    const imgs = await stageImages(s.page);
    const vb = makeVersion({ label: 'B', slides: EIGHT, changed: ['s5'] });
    const bImage = Object.keys(vb.project.assets).find((id) => !(id in sites!.va.project.assets)) as string;
    const got = withoutPlaytime(await gameState(s.page));
    const rereads = srv.count('/game/build.json') - builds0;
    report('troca A→B (pré-carga)', {
      rereads,
      notFound: srv.notFound,
      toasts: await toasts(s.page),
      tapToS5Ms: ms,
      console: s.log.console.length,
    });
    expect(text).toContain('Fala s5 — versão B');
    expect(imgs.some((u) => u.includes(bImage))).toBe(true);
    expect(await errors(s.page)).toEqual([]);
    expect(s.log.pageErrors).toEqual([]);
    expect(unexpectedConsole(s.log)).toEqual([]);
    expect(await cspViolations(s.page)).toEqual([]);
    expect(rereads).toBe(1);
    expect(srv.count('/game/project.json')).toBe(2);
    expect(await toasts(s.page)).toContain('Jogo atualizado');
    expect(got).toEqual(want);
    await s.ctx.close();
  }, 120_000);

  it('(a) com a RETENÇÃO do B1: o pedaço de A continua no ar — serve A e nada é relido', async (t) => {
    if (!browser || !sites) return t.skip();
    const srv = await serve(sites.a);
    const s = await newGame(srv, 'r1-ret');
    await tapTo(s.page, sid('s2'));
    await tapTo(s.page, sid('s3'));
    const builds0 = srv.count('/game/build.json');
    srv.publish(sites.bRetained);
    await tapTo(s.page, sid('s4'));
    await tapTo(s.page, sid('s5'));
    const text = await stageText(s.page);
    report('retenção', { rereads: srv.count('/game/build.json') - builds0, notFound: srv.notFound });
    expect(text).toContain('Fala s5');
    expect(text).not.toContain('versão B');
    expect(srv.count('/game/build.json') - builds0).toBe(0);
    expect(srv.notFound).toEqual([]);
    expect(await errors(s.page)).toEqual([]);
    expect(s.log.console.filter((m) => m.type === 'error')).toEqual([]);
    await s.ctx.close();
  }, 120_000);

  it('(a) sem pré-carga: a troca acontece no toque (≤ 1 releitura) e o slide vem de B', async (t) => {
    if (!browser || !sites) return t.skip();
    const srv = await serve(sites.a0);
    const s = await newGame(srv, 'r1-nav');
    for (const x of ['s2', 's3', 's4']) await tapTo(s.page, sid(x));
    const builds0 = srv.count('/game/build.json');
    srv.publish(sites.b0);
    const ms = await tapTo(s.page, sid('s5'));
    const timing = await s.page.evaluate(() => window.__vnbobo?.timings?.().at(-1) ?? null);
    report('troca A→B (navegação)', { rereads: srv.count('/game/build.json') - builds0, tapToS5Ms: ms, timing });
    expect(await stageText(s.page)).toContain('Fala s5 — versão B');
    expect(srv.count('/game/build.json') - builds0).toBe(1);
    expect(await errors(s.page)).toEqual([]);
    expect(unexpectedConsole(s.log)).toEqual([]);
    await s.ctx.close();
  }, 120_000);

  it('(a) estrutura mudada: segue a ORDEM da versão nova (slide novo), a variável nova existe, o apagado vai para o `redirects`', async (t) => {
    if (!browser || !sites) return t.skip();
    const srv = await serve(sites.a);
    const s = await newGame(srv, 'r1-struct');
    await tapTo(s.page, sid('s2'));
    await tapTo(s.page, sid('s3'));
    srv.publish(sites.c);
    await tapTo(s.page, sid('s4'));
    // a pré-carga do s5 (pedaço de A) achou o 404: troca feita antes do próximo toque
    await s.page.waitForFunction(() =>
      (window as unknown as { __toasts: string[] }).__toasts.includes('Jogo atualizado'),
    );
    await tapTo(s.page, sid('s4b'));
    expect(await stageText(s.page)).toContain('Fala s4b');
    await tapTo(s.page, sid('s5'));
    await tapTo(s.page, sid('s7'));
    const st = await gameState(s.page);
    report('estrutura', { vars: st['vars'], history: st['history'] });
    expect(st['vars']).toEqual({ pontos: 7, extra: 7 });
    expect((st['history'] as string[]).slice(-4)).toEqual([sid('s4'), sid('s4b'), sid('s5'), sid('s7')]);
    expect(await errors(s.page)).toEqual([]);
    expect(unexpectedConsole(s.log)).toEqual([]);
    await s.ctx.close();
  }, 120_000);

  it('(a) slide apagado SEM destino: o slide atual continua e a tela "Este jogo foi atualizado" leva ao título', async (t) => {
    if (!browser || !sites) return t.skip();
    const srv = await serve(sites.a0);
    const s = await newGame(srv, 'r1-gone');
    for (const x of ['s2', 's3', 's4']) await tapTo(s.page, sid(x));
    srv.publish(sites.d0);
    const free = await s.page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
    await s.page.touchscreen.tap(free?.x ?? 400, free?.y ?? 120);
    await s.page.waitForSelector('.nvp-version-removed-screen', { timeout: 10_000 });
    expect(await s.page.evaluate(() => window.__vnbobo?.slide())).toBe(sid('s4'));
    expect(await s.page.textContent('.nvp-version-removed-screen')).toContain('Este jogo foi atualizado');
    await tapSelector(s.page, '[data-nv-action="version-title"]');
    await waitScreen(s.page, 'title');
    expect(s.log.pageErrors).toEqual([]);
    await s.ctx.close();
  }, 120_000);

  it('(a) slide apagado COM destino na navegação: vai ao destino sem o toast de falha e sem erro (como no save)', async (t) => {
    if (!browser || !sites) return t.skip();
    const srv = await serve(sites.a0);
    const s = await newGame(srv, 'r1-redir');
    for (const x of ['s2', 's3', 's4']) await tapTo(s.page, sid(x));
    srv.publish(sites.f0);
    await tapTo(s.page, sid('s6'));
    const st = await gameState(s.page);
    const shown = await toasts(s.page);
    report('apagado com destino (navegação)', { toasts: shown, errors: (await errors(s.page)).length });
    expect(await stageText(s.page)).toContain('Fala s6');
    expect(shown).toContain('Jogo atualizado');
    expect(shown).not.toContain('Não foi possível carregar o próximo slide.');
    expect(await errors(s.page)).toEqual([]);
    expect(s.log.pageErrors).toEqual([]);
    expect(unexpectedConsole(s.log)).toEqual([]);
    expect(st['visited']).not.toContain(sid('s5'));
    await s.ctx.close();
  }, 120_000);

  // o slide que ESTÁ NA TELA não existe na versão nova e a troca vem da PRÉ-CARGA (fora da navegação): antes da ponte
  // o jogador ficava preso nele (cada toque = "next: slide atual fora do índice" — verificação da R1)
  for (const withRedirect of [false, true])
    it(`(a) slide da TELA apagado e a troca pela pré-carga${withRedirect ? ' (com `redirects`)' : ''}: o toque sai dele para o s5 de B`, async (t) => {
      if (!browser || !sites) return t.skip();
      const srv = await serve(sites.a);
      const s = await newGame(srv, withRedirect ? 'r1-tela-r' : 'r1-tela');
      await tapTo(s.page, sid('s2'));
      await tapTo(s.page, sid('s3'));
      const builds0 = srv.count('/game/build.json');
      srv.publish(withRedirect ? sites.e4r : sites.e4);
      await tapTo(s.page, sid('s4')); // o pedaço [s3, s4] de A já estava na memória
      await s.page.waitForFunction(() =>
        (window as unknown as { __toasts: string[] }).__toasts.includes('Jogo atualizado'),
      );
      expect(await s.page.evaluate(() => window.__vnbobo?.slide())).toBe(sid('s4'));
      const ms = await tapTo(s.page, sid('s5'));
      await tapTo(s.page, sid('s6'));
      const st = await gameState(s.page);
      const shown = await toasts(s.page);
      report(`slide da tela apagado (pré-carga${withRedirect ? ', redirects' : ''})`, {
        tapToS5Ms: ms,
        toasts: shown,
        vars: st['vars'],
        history: st['history'],
      });
      expect(await stageText(s.page)).toContain('Fala s6');
      expect(await errors(s.page)).toEqual([]);
      expect(s.log.pageErrors).toEqual([]);
      expect(unexpectedConsole(s.log)).toEqual([]);
      expect(shown).not.toContain('Não foi possível carregar o próximo slide.');
      expect(st['vars']).toEqual({ pontos: 6 });
      expect(st['visited']).not.toContain(sid('s4'));
      expect(st['history']).not.toContain(sid('s4'));
      expect(srv.count('/game/build.json') - builds0).toBe(1); // 1 releitura
      await s.ctx.close();
    }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// Com o SERVICE WORKER ligado (`?sw=1`): NetworkFirst do `novelo-game-data`, limpeza do cache, "Atualizar" no jogo
// ---------------------------------------------------------------------------------------------------------------------

/** Contexto Android COM service worker (o `androidContext` bloqueia). */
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

/** Abre o jogo com o service worker já controlando a página e começa um Novo jogo. */
async function newSwGame(srv: VersionServer, seed: string): Promise<Session> {
  const ctx = await swContext(browser as Browser);
  await instrument(ctx);
  const page = await ctx.newPage();
  const log = watchPage(page);
  await page.goto(`${srv.url}?sw=1&seed=${seed}`);
  await waitReady(page);
  await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 20_000 });
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitScreen(page, 'title');
  await tapSelector(page, '[data-nv-action="new-game"]');
  await waitSlide(page, sid('s1'));
  return { ctx, page, log };
}

/** Pedaços (caminho a partir de `game/`) no cache `novelo-game-data` do service worker. */
const cachedChunks = (page: Page): Promise<string[]> =>
  page.evaluate(async () => {
    const c = await caches.open('novelo-game-data');
    return (await c.keys())
      .map((r) => new URL(r.url).pathname)
      .filter((p) => p.startsWith('/game/chapters/'))
      .map((p) => p.slice('/game/'.length))
      .sort();
  });

describe('R1 no Edge — com o service worker (`?sw=1`)', () => {
  it('(a)+(d) NetworkFirst: a troca é igual (1 releitura) e o `novelo-game-data` perde o pedaço de A que B não cita', async (t) => {
    if (!browser || !sites) return t.skip();
    const S = sites;
    const srv = await serve(S.a);
    const s = await newSwGame(srv, 'r1-sw');
    await tapTo(s.page, sid('s2'));
    await tapTo(s.page, sid('s3'));
    await s.page.waitForTimeout(300);
    const before = await cachedChunks(s.page);
    // B: s1 e s5 mudaram — o pedaço 0 de A (já no cache) e o 2 trocam de nome; o 1 é igual nas duas
    const a0 = S.sa.chunks[0] as string;
    const a1 = S.sa.chunks[1] as string;
    expect(before).toEqual([a0, a1].sort());
    const builds0 = srv.count('/game/build.json');
    srv.publish(S.b15);
    await tapTo(s.page, sid('s4'));
    await tapTo(s.page, sid('s5'));
    expect(await stageText(s.page)).toContain('Fala s5 — versão B');
    await s.page.waitForFunction(
      async (gone) => {
        const c = await caches.open('novelo-game-data');
        return !(await c.keys()).some((r) => r.url.endsWith(gone));
      },
      a0,
      { timeout: 10_000, polling: 100 },
    );
    const after = await cachedChunks(s.page);
    const bChunks = new Set(S.sb15.chunks);
    report('service worker', {
      rereads: srv.count('/game/build.json') - builds0,
      cacheAntes: before.length,
      cacheDepois: after.length,
      foraDeB: after.filter((c) => !bChunks.has(c)).length,
      notFound: srv.notFound,
    });
    expect(srv.count('/game/build.json') - builds0).toBe(1);
    expect(after).not.toContain(a0);
    expect(after).toContain(a1);
    expect(after.every((c) => bChunks.has(c))).toBe(true);
    expect(await errors(s.page)).toEqual([]);
    expect(s.log.pageErrors).toEqual([]);
    expect(unexpectedConsole(s.log)).toEqual([]);
    await s.ctx.close();
  }, 120_000);

  it('service worker novo esperando: "Atualizar" aparece NO JOGO só fora de slide de fala; o toque grava e recarrega; "Continuar" volta ao slide', async (t) => {
    if (!browser || !player || !sites) return t.skip();
    // cópia do player só deste teste (o `sw.js` muda no meio)
    const copy = tempDir('vnbobo-r1-sw-');
    cpSync(player.dir, copy.dir, { recursive: true });
    const srv = await serveVersions(copy.dir, sites.menu);
    servers.push(srv);
    const s = await newSwGame(srv, 'r1-upd');
    await tapTo(s.page, sid('s2'));
    // publica um service worker novo e pede a conferência (o navegador faz isso sozinho ao navegar)
    writeFileSync(join(copy.dir, 'sw.js'), `${readFileSync(join(copy.dir, 'sw.js'), 'utf8')}\n// versão 2 (R1)\n`);
    await s.page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()));
    await s.page.waitForFunction(() => navigator.serviceWorker.getRegistration().then((r) => !!r?.waiting), undefined, {
      timeout: 20_000,
    });
    await s.page.waitForTimeout(500);
    const onSpeech = await s.page.locator('.nvp-version-pill').count();
    // s3 é slide de BOTÃO: o "Atualizar" aparece
    await tapTo(s.page, sid('s3'));
    await s.page.waitForSelector('[data-nv-action="version-update"]', { timeout: 10_000 });
    const pill = await s.page.locator('[data-nv-action="version-update"]').boundingBox();
    const varsBefore = (await gameState(s.page))['vars'];
    const nav = s.page.waitForEvent('framenavigated');
    await tapSelector(s.page, '[data-nv-action="version-update"]');
    await nav;
    await waitReady(s.page);
    await tapSelector(s.page, '[data-nv-action="tap-to-play"]');
    await waitScreen(s.page, 'title');
    const reg = await s.page.evaluate(() =>
      navigator.serviceWorker.getRegistration().then((r) => ({ waiting: !!r?.waiting, active: !!r?.active })),
    );
    const offerAfter = await s.page.locator('[data-nv-action="apply-update"]').count();
    await tapSelector(s.page, '[data-nv-action="continue"]');
    await waitSlide(s.page, sid('s3'));
    const varsAfter = (await gameState(s.page))['vars'];
    report('atualizar no jogo', { pillNaFala: onSpeech, pill, reg, ofertaDepois: offerAfter, varsBefore, varsAfter });
    expect(onSpeech).toBe(0);
    expect(pill && pill.height >= 44 && pill.width >= 44).toBe(true);
    expect(reg).toEqual({ waiting: false, active: true });
    expect(offerAfter).toBe(0);
    expect(varsAfter).toEqual(varsBefore);
    expect(s.log.pageErrors).toEqual([]);
    await s.ctx.close();
    copy.dispose();
  }, 120_000);
});

// ---------------------------------------------------------------------------------------------------------------------
// (c) `index.html` aberto por `file://`
// ---------------------------------------------------------------------------------------------------------------------

/** Amostra a visibilidade do aviso a cada 50 ms desde o começo da página (`performance.now()`) até 8 s. */
async function sampleNotice(ctx: BrowserContext): Promise<void> {
  await ctx.addInitScript(() => {
    const w = window as unknown as { __notice: { t: number; present: boolean; visible: boolean }[] };
    w.__notice = [];
    const tick = (): void => {
      const el = document.getElementById('nvp-file-notice');
      w.__notice.push({
        t: performance.now(),
        present: !!el,
        visible: !!el && el.checkVisibility({ visibilityProperty: true, opacityProperty: true }),
      });
      if (performance.now() < 8000) setTimeout(tick, 50);
    };
    tick();
  });
}

interface NoticeSample {
  t: number;
  present: boolean;
  visible: boolean;
}
const noticeSamples = (page: Page): Promise<NoticeSample[]> =>
  page.evaluate(() => (window as unknown as { __notice: NoticeSample[] }).__notice);
/** Visível no instante `ms` (a amostra mais próxima depois dele). */
const visibleAt = (s: readonly NoticeSample[], ms: number): boolean | null => s.find((x) => x.t >= ms)?.visible ?? null;

describe('R1 no Edge — `index.html` por `file://` × `http://` (bloco estático + CSP da L04)', () => {
  it('(c) file://: a mensagem aparece depois do atraso; só o bundle bloqueado no console; 0 violação de CSP', async (t) => {
    if (!browser || !player || !sites) return t.skip();
    const site = tempDir('vnbobo-r1-file-');
    cpSync(player.dir, site.dir, { recursive: true });
    cpSync(sites.a, join(site.dir, 'game'), { recursive: true });
    const ctx = await (browser as Browser).newContext({ viewport: { width: 800, height: 360 } });
    await sampleNotice(ctx);
    await instrument(ctx);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(pathToFileURL(join(site.dir, 'index.html')).href);
    // até haver amostra 2,1 s DEPOIS da presença do aviso (as amostras vão até 8 s do começo da página)
    await page.waitForFunction(
      () => {
        const s = (window as unknown as { __notice: { t: number; present: boolean }[] }).__notice;
        const p = s.find((x) => x.present);
        return !!p && (s.at(-1)?.t ?? 0) >= p.t + 2100;
      },
      null,
      { timeout: 8000, polling: 100 },
    );
    const samples = await noticeSamples(page);
    // W15 (registrado à R1 no fechamento da F6: 1 de 4 rodadas sem a mensagem aos 2.000 ms): os tempos contam da
    // PRESENÇA do aviso no DOM (o atraso de 1,5 s da animação começa quando o elemento ganha estilo), não do começo
    // da navegação — com a máquina carregada o `file://` levava centenas de ms só para chegar ao `<div>`
    const presentAt = samples.find((x) => x.present)?.t ?? 0;
    const at = {
      0: visibleAt(samples, presentAt),
      500: visibleAt(samples, presentAt + 500),
      2000: visibleAt(samples, presentAt + 2000),
    };
    const firstVisible = samples.find((x) => x.visible)?.t ?? null;
    const shot = await page.screenshot();
    const text = await page.evaluate(() => document.getElementById('nvp-file-notice')?.innerText ?? '');
    const errs = log.console.filter((m) => m.type === 'error').map((m) => m.text);
    const csp = await cspViolations(page);
    report('file://', {
      at,
      presentMs: Math.round(presentAt),
      firstVisibleMs: firstVisible && Math.round(firstVisible),
      errors: errs.length,
      csp,
      shotBytes: shot.length,
    });
    expect(at).toEqual({ 0: false, 500: false, 2000: true });
    expect((firstVisible ?? 0) - presentAt).toBeGreaterThanOrEqual(1400);
    expect(text).toContain('Este jogo não abre direto do arquivo');
    expect(text).toContain('Testar no navegador');
    // só o bundle do player (módulo e CSS com `crossorigin`) bloqueado pela origem `null` — nada mais
    for (const e of errs) expect(e).toMatch(/blocked by CORS policy|net::ERR_FAILED/);
    expect(
      errs
        .filter((e) => /CORS/.test(e))
        .map((e) => (/\.js'/.test(e) ? 'js' : /\.css'/.test(e) ? 'css' : e))
        .sort(),
    ).toEqual(['css', 'js']);
    expect(log.pageErrors).toEqual([]);
    expect(csp).toEqual([]);
    await ctx.close();
    site.dispose();
  }, 60_000);

  it('(c) http://: a mensagem NUNCA aparece (0, 500, 2.000 ms) — nem com o JS do player atrasado 3 s', async (t) => {
    if (!browser || !sites) return t.skip();
    for (const slowJs of [false, true]) {
      const srv = await serve(sites.a);
      if (slowJs) srv.delay(/^\/assets\/.*\.js$/, 3000);
      const ctx = await androidContext(browser as Browser);
      await sampleNotice(ctx);
      await instrument(ctx);
      const page = await ctx.newPage();
      const log = watchPage(page);
      await page.goto(srv.url);
      await waitReady(page);
      await page.waitForTimeout(slowJs ? 500 : 2500);
      const samples = await noticeSamples(page);
      const shown = samples.filter((x) => x.visible);
      const removed = await page.evaluate(() => document.getElementById('nvp-file-notice') === null);
      report(`http (JS ${slowJs ? 'atrasado 3 s' : 'normal'})`, {
        samples: samples.length,
        shown: shown.length,
        at: { 0: visibleAt(samples, 0), 500: visibleAt(samples, 500), 2000: visibleAt(samples, 2000) },
        removed,
        lastSampleMs: Math.round(samples.at(-1)?.t ?? 0),
      });
      expect(samples.length).toBeGreaterThan(10);
      expect(shown).toEqual([]);
      expect(removed).toBe(true);
      expect(await cspViolations(page)).toEqual([]);
      expect(log.console.filter((m) => m.type === 'error')).toEqual([]);
      await ctx.close();
    }
  }, 120_000);
});
