// @vitest-environment node
/**
 * Player de VN (F5, P02 — `docs/PLANO_F5.md` §P02) no Microsoft Edge (build de PRODUÇÃO do player), com toques DE
 * VERDADE (Android emulado 800×360, CPU 4× nas medidas de tempo; retrato 360×800) e no PC (1280×720), sobre a fixture
 * `vn` e capítulos SINTÉTICOS (`support/vn.ts`, escritos numa pasta temporária):
 * - histórico de 50 falas abre em ≤ 100 ms (p95), com nomes e cores certos;
 * - 100 falas com 50 lidas: o ⏩ para na escolha, no desafio e na 51ª (nunca passa por eles);
 * - Auto no atraso configurado (±50 ms);
 * - voltar 10 falas e avançar de novo = o MESMO mundo;
 * - 3 tamanhos de texto sem transbordo (fixture `vn` + falas longas);
 * - retrato 360×800: fala legível (≥ 16 px) sem girar e sem texto duplicado; a folha segue a máquina de escrever;
 * - lupa: toque longo amplia a carta (texto ≥ 16 px) e o toque curto joga a carta;
 * - menu rápido: 0 sobreposição com vagas/objetos `ui` (16:9 sem faixa e 800×360);
 * - "Baixar capítulo" de uma família com a base noutro capítulo → sem rede → jogar até o fim com 0 imagem quebrada;
 * - DECISOES #8: 1º toque completa a máquina de escrever; ❚❚ pausa no slide de fala.
 * Os números vão para o console (`[P02 e2e] …`). Pulado se o Edge não estiver instalado.
 */
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Project, SectionFile } from '@vnbobo/format';
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ANDROID_UA,
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitSlide,
  watchPage,
} from './support/edge.ts';
import { newestInView, type NewestInView } from './support/backlog-view.ts';
import { serveProject, type Served } from './support/serve.ts';
import { synthChapter, vnProject, type Synth } from './support/vn.ts';

const VN_DIR = resolve(REPO_ROOT, 'packages/format/fixtures/vn');
const PNG = join(VN_DIR, 'assets', 'b0bddbff73a4d537.png');

/**
 * Limiares de TEMPO do PLANO (histórico ≤ 100 ms p95, Auto ±50 ms) só com `VNBOBO_E2E_PERF=1` — é MEDIDA (como o
 * `e2e-f5` da P01): no portão os testes rodam junto com o resto da máquina e conferem só uma sanidade (5×); os números
 * vão sempre para o relatório. As rodadas medidas estão no CONTRACT (seção P02).
 */
const PERF = process.env['VNBOBO_E2E_PERF'] === '1';
const BACKLOG_P95_MS = PERF ? 100 : 500;
const AUTO_TOLERANCE_MS = PERF ? 50 : 250;

let browser: Browser | null = null;
let playerDir = '';
const servers: Served[] = [];
const dirs: string[] = [];

/** Escreve um projeto (project.json + seções + assets — cópias do PNG sintético da fixture) numa pasta temporária. */
function writeProject(project: Project, sections: Record<string, SectionFile>): string {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-p02-'));
  dirs.push(dir);
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
  for (const [file, sf] of Object.entries(sections)) {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), JSON.stringify(sf));
  }
  mkdirSync(join(dir, 'assets'), { recursive: true });
  for (const a of Object.values(project.assets)) copyFileSync(PNG, join(dir, a.file));
  return dir;
}

async function serve(dir: string): Promise<Served> {
  const s = await serveProject({ projectDir: dir, playerDir, chunkSlides: 25 });
  servers.push(s);
  return s;
}

async function serveSynth(s: Synth): Promise<Served> {
  return serve(writeProject(s.project, { 'chapters/cap/main.json': s.section }));
}

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  playerDir = await buildPlayerOnce();
}, 300_000);

afterAll(async () => {
  await browser?.close();
  for (const s of servers.splice(0)) await s.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
}, 300_000); // `browser.close()` passou de 120 s com a máquina carregada

/** Números medidos: no console e, nesta máquina (com `local/`), em `local/.cache/w9/P02/e2e-vn.jsonl` (privado). */
function report(name: string, data: unknown): void {
  console.log(`[P02 e2e] ${name}:`, JSON.stringify(data));
  const dir = join(REPO_ROOT, 'local', '.cache', 'w9', 'P02');
  if (!existsSync(join(REPO_ROOT, 'local'))) return;
  mkdirSync(dir, { recursive: true });
  appendFileSync(
    join(dir, 'e2e-vn.jsonl'),
    `${JSON.stringify({ at: new Date().toISOString(), name, data })}
`,
  );
}

const pct = (xs: number[], p: number): number => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? (a[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)] as number) : NaN;
};

async function open(
  url: string,
  slide: string,
  opts: { width?: number; height?: number; pc?: boolean; cpu?: number } = {},
): Promise<{ ctx: BrowserContext; page: Page; cdp: CDPSession; log: ReturnType<typeof watchPage> }> {
  const b = browser as Browser;
  const ctx = opts.pc
    ? await b.newContext({ viewport: { width: opts.width ?? 1280, height: opts.height ?? 720 }, locale: 'pt-BR' })
    : await androidContext(b, { width: opts.width ?? 800, height: opts.height ?? 360 });
  const page = await ctx.newPage();
  const log = watchPage(page);
  const cdp = await ctx.newCDPSession(page);
  if (opts.cpu && opts.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.cpu });
  await page.goto(url);
  await waitReady(page);
  if (opts.pc) await page.click('[data-nv-action="tap-to-play"]');
  else await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitSlide(page, slide, 30_000);
  return { ctx, page, cdp, log };
}

/** Toca (ou clica, no PC) num botão do player pela ação. */
async function press(page: Page, action: string, pc = false): Promise<void> {
  const sel = `[data-nv-action="${action}"]`;
  await page.waitForSelector(sel, { state: 'visible', timeout: 10_000 });
  if (pc) await page.click(sel);
  else await tapSelector(page, sel);
}

/** Avança (o pipeline do toque) até chegar no slide — rápido, pelo gancho do jogo. */
async function advanceTo(page: Page, id: string, timeout = 60_000): Promise<void> {
  await page.evaluate(
    async ({ id, timeout }) => {
      const t0 = performance.now();
      const g = window.__vnbobo?.game?.();
      while (window.__vnbobo?.slide() !== id) {
        if (performance.now() - t0 > timeout) throw new Error(`não chegou em ${id} (em ${window.__vnbobo?.slide()})`);
        const s = g?.slide;
        if (s?.choices) g?.input({ type: 'click', object: s.choices.items[0] as string, t: performance.now() });
        else if (document.querySelector('[data-nv-action="win"]'))
          (document.querySelector('[data-nv-action="win"]') as HTMLElement).click();
        else g?.advance();
        await new Promise((r) => setTimeout(r, 20));
      }
    },
    { id, timeout },
  );
}

const vnState = (page: Page) => page.evaluate(() => window.__vnbobo?.vn?.() ?? null);

describe('P02 no Edge: histórico, pular, auto, voltar', () => {
  it('histórico de 50 falas abre em ≤ 100 ms (p95) com nomes e cores certos — Android 4× (toque) e PC', async (t) => {
    if (!browser) return t.skip();
    const s = synthChapter({
      lines: 60,
      text: (i) => `Fala ${i}: uma frase sintética do histórico, para ler de novo.`,
    });
    const srv = await serveSynth(s);
    const out: Record<string, unknown> = {};
    for (const mode of ['android', 'pc'] as const) {
      const pc = mode === 'pc';
      const { ctx, page, log } = await open(`${srv.url}?slide=c.s1&seed=bl`, 'c.s1', pc ? { pc } : { cpu: 4 });
      // a fala mais nova À VISTA ao abrir — com 10 falas e com 55 (logo ao abrir e depois de as antigas entrarem)
      await advanceTo(page, s.lineIds[9] as string);
      await press(page, 'quick-menu', pc);
      await press(page, 'quick-backlog', pc);
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.lastOpenMs !== null);
      await page.waitForTimeout(80);
      const at10 = await newestInView(page);
      out[`${mode}.newest10`] = at10;
      expect(at10.visible, `${mode} 10 falas`).toBe(true);
      expect(at10.text).toMatch(/^Fala 10:/);
      expect(at10.gapToBottom).toBeLessThanOrEqual(2);
      await press(page, 'backlog-close', pc);
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.open === false);
      await advanceTo(page, s.lineIds[54] as string);
      const st = await vnState(page);
      expect(st?.backlog.size).toBeGreaterThanOrEqual(50);
      const times: number[] = [];
      for (let k = 0; k < 15; k++) {
        await press(page, 'quick-menu', pc);
        await press(page, 'quick-backlog', pc);
        await page.waitForFunction(
          () => window.__vnbobo?.vn?.()?.backlog.open === true && window.__vnbobo.vn?.()?.backlog.lastOpenMs !== null,
        );
        await page.waitForTimeout(80);
        times.push((await vnState(page))?.backlog.lastOpenMs ?? NaN);
        if (k === 0) {
          const now = await newestInView(page);
          await page.waitForTimeout(600);
          const later = await newestInView(page);
          out[`${mode}.newest55`] = { now, later };
          for (const v of [now, later]) {
            expect(v.visible, `${mode} 55 falas`).toBe(true);
            expect(v.text).toMatch(/^Fala 55:/);
            expect(v.gapToBottom).toBeLessThanOrEqual(2);
          }
          expect(later.items).toBe(st?.backlog.size);
          // nomes e cores no DOM: a etiqueta na cor do personagem
          const names = await page.evaluate(() =>
            [...document.querySelectorAll<HTMLElement>('.nvp-backlog-item')].slice(-4).map((el) => ({
              name: el.querySelector('.nvp-backlog-name')?.textContent,
              bg: getComputedStyle(el.querySelector('.nvp-backlog-name') as HTMLElement).backgroundColor,
              text: el.querySelector('.nvp-backlog-text')?.textContent,
            })),
          );
          for (const n of names) {
            expect(['Ana', 'Beto']).toContain(n.name);
            expect(n.bg).toBe(n.name === 'Ana' ? 'rgb(210, 72, 108)' : 'rgb(47, 111, 219)');
          }
          out[`${mode}.items`] = await page.evaluate(() => document.querySelectorAll('.nvp-backlog-item').length);
        }
        await press(page, 'backlog-close', pc);
        await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.open === false);
      }
      out[mode] = { n: times.length, median: pct(times, 50), p95: pct(times, 95), max: Math.max(...times) };
      expect(pct(times, 95)).toBeLessThanOrEqual(BACKLOG_P95_MS);
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    report('histórico (50+ falas)', out);
  }, 300_000);

  it('histórico CHEIO (300 falas): abre com a mais nova à vista e sem tarefa longa depois (Android 4×, toque)', async (t) => {
    if (!browser) return t.skip();
    const s = synthChapter({
      lines: 310,
      text: (i) => `Fala ${i}: uma frase sintética do histórico cheio, para ler de novo depois.`,
    });
    const srv = await serveSynth(s);
    const { ctx, page, cdp, log } = await open(`${srv.url}?slide=c.s1&seed=bl300`, 'c.s1');
    await advanceTo(page, s.lineIds[305] as string, 240_000);
    expect((await vnState(page))?.backlog.size).toBe(300);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    // tarefas longas (> 50 ms) do navegador, a partir de agora
    await page.evaluate(() => {
      const w = window as unknown as { __p02Long: { at: number; ms: number }[] };
      w.__p02Long = [];
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) w.__p02Long.push({ at: e.startTime, ms: e.duration });
      }).observe({ type: 'longtask', buffered: false });
    });
    const times: number[] = [];
    const longAfter: number[] = [];
    let newest: NewestInView | null = null;
    for (let k = 0; k < 8; k++) {
      await press(page, 'quick-menu');
      const t0 = await page.evaluate(() => performance.now());
      await press(page, 'quick-backlog');
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.lastOpenMs !== null);
      await page.waitForTimeout(800);
      times.push((await vnState(page))?.backlog.lastOpenMs ?? NaN);
      const long = await page.evaluate(
        (from) =>
          (window as unknown as { __p02Long: { at: number; ms: number }[] }).__p02Long
            .filter((e) => e.at >= from)
            .map((e) => e.ms),
        t0,
      );
      longAfter.push(Math.max(0, ...long));
      newest = await newestInView(page);
      expect(newest.visible, `abertura ${k}`).toBe(true);
      expect(newest.items).toBe(300);
      await press(page, 'backlog-close');
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.open === false);
      await page.waitForTimeout(200);
    }
    report('histórico cheio (300 falas, Android 4×)', {
      openMs: { median: pct(times, 50), p95: pct(times, 95), max: Math.max(...times) },
      maxLongTaskFromOpenMs: { median: pct(longAfter, 50), max: Math.max(...longAfter) },
      newest,
    });
    expect(newest?.text).toMatch(/^Fala 306:/);
    expect(pct(times, 95)).toBeLessThanOrEqual(BACKLOG_P95_MS * (PERF ? 1.5 : 1));
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 420_000);

  it('100 falas, 50 lidas: o ⏩ (toque) para na escolha, no desafio e na 51ª — nunca passa por eles', async (t) => {
    if (!browser) return t.skip();
    const s = synthChapter({ lines: 100, choiceAfter: [20], challengeAfter: [35], text: (i) => `Fala ${i}.` });
    const srv = await serveSynth(s);
    const { ctx, page, log } = await open(`${srv.url}?slide=c.s1&seed=sk`, 'c.s1');
    // lê as 50 primeiras (o perfil grava `seen` no IndexedDB de verdade)
    await advanceTo(page, s.lineIds[49] as string, 120_000);
    await page.evaluate(() => window.__vnbobo?.game?.()?.flush());
    // de novo do começo (página nova: o perfil continua)
    await page.goto(`${srv.url}?slide=c.s1&seed=sk2`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitSlide(page, 'c.s1');
    const visited: string[] = [];
    await page.exposeFunction('__p02Visit', (id: string) => void visited.push(id));
    await page.evaluate(() =>
      window.__vnbobo?.game?.()?.on((e) => {
        if (e.type === 'slide') (window as unknown as { __p02Visit(id: string): void }).__p02Visit(e.slide);
      }),
    );
    const skipToStop = async (): Promise<{ slide: string; reason: string }> => {
      await press(page, 'quick-menu');
      await press(page, 'quick-skip');
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.skip === false, undefined, { timeout: 60_000 });
      const st = await vnState(page);
      return { slide: (await page.evaluate(() => window.__vnbobo?.slide())) ?? '', reason: st?.lastStop?.reason ?? '' };
    };
    const t0 = Date.now();
    expect(await skipToStop()).toEqual({ slide: s.choices[0], reason: 'escolha' });
    await page.waitForTimeout(400);
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(s.choices[0]);
    const item = await page.evaluate((id) => window.__vnbobo?.objectPoint?.(`${id}/2`), s.choices[0] as string);
    await page.touchscreen.tap(item?.x ?? 0, item?.y ?? 0);
    await waitSlide(page, s.lineIds[20] as string);
    expect(await skipToStop()).toEqual({ slide: s.challenges[0], reason: 'minigame' });
    await tapSelector(page, '[data-nv-action="win"]');
    await waitSlide(page, s.lineIds[35] as string);
    expect(await skipToStop()).toEqual({ slide: s.lineIds[50], reason: 'não lido' });
    const ms = Date.now() - t0;
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(s.lineIds[50]);
    for (const sp of [s.choices[0], s.challenges[0]]) expect(visited.filter((v) => v === sp)).toHaveLength(1);
    expect(visited).not.toContain(s.lineIds[51]);
    report('pular só o lido', { visited: visited.length, ms });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 300_000);

  it('Auto no atraso configurado (±50 ms) — Android (toque) 1× e 4×, PC', async (t) => {
    if (!browser) return t.skip();
    const s = synthChapter({ lines: 12, text: (i) => `Fala ${i} do Auto, com algumas letras.` });
    const srv = await serveSynth(s);
    const out: Record<string, unknown> = {};
    for (const run of [{ name: 'android1x' }, { name: 'android4x', cpu: 4 }, { name: 'pc', pc: true }]) {
      const { ctx, page, log } = await open(`${srv.url}?slide=c.s1&seed=au`, 'c.s1', run);
      // Configurações → Velocidade do Auto: Rápida (500 ms + 20 ms/letra)
      await page.evaluate(() => window.__vnbobo?.game?.()?.pause());
      await press(page, 'settings', run.pc);
      await page.selectOption('[data-nv-action="auto-speed"]', '2');
      await press(page, 'back', run.pc);
      await press(page, 'resume', run.pc);
      await press(page, 'quick-menu', run.pc);
      await press(page, 'quick-auto', run.pc);
      await waitSlide(page, s.lineIds[7] as string, 60_000);
      const st = await vnState(page);
      const diffs = (st?.autoLog ?? []).map((a) => a.elapsedMs - a.waitMs);
      out[run.name] = {
        n: diffs.length,
        wait: st?.autoLog.map((a) => a.waitMs),
        maxAbsDiff: Math.max(...diffs.map(Math.abs)),
        median: pct(diffs, 50),
      };
      expect(diffs.length).toBeGreaterThanOrEqual(6);
      for (const a of st?.autoLog ?? []) expect(a.waitMs).toBeGreaterThan(500);
      for (const d of diffs) expect(Math.abs(d)).toBeLessThanOrEqual(AUTO_TOLERANCE_MS);
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    report('Auto', out);
  }, 300_000);

  it('voltar 10 falas (toque no menu rápido) e avançar de novo = o MESMO mundo', async (t) => {
    if (!browser) return t.skip();
    const s = synthChapter({ lines: 30, choiceAfter: [12], text: (i) => `Fala ${i}.` });
    const srv = await serveSynth(s);
    const { ctx, page, log } = await open(`${srv.url}?slide=c.s1&seed=rb`, 'c.s1');
    const world = (): Promise<unknown> =>
      page.evaluate(() => {
        const g = window.__vnbobo?.game?.();
        return JSON.parse(JSON.stringify({ vars: g?.state.vars, world: g?.state.world }));
      });
    const at = s.lineIds[21] as string;
    await advanceTo(page, at);
    await page.waitForTimeout(200);
    const final = await world();
    const path: string[] = [];
    for (let k = 0; k < 10; k++) {
      const from = await page.evaluate(() => window.__vnbobo?.slide());
      await press(page, 'quick-menu');
      await press(page, 'quick-back');
      await page.waitForFunction(
        (f) => window.__vnbobo?.slide() !== f && window.__vnbobo?.vn?.()?.rollingBack === false,
        from,
        { timeout: 15_000 },
      );
      path.push((await page.evaluate(() => window.__vnbobo?.slide())) ?? '');
    }
    const back10 = path[path.length - 1] as string;
    expect(s.order.indexOf(back10)).toBe(s.order.indexOf(at) - 10);
    await advanceTo(page, at);
    await page.waitForTimeout(200);
    expect(await world()).toEqual(final);
    report('voltar fala', { path });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 180_000);

  it('voltar passa POR CIMA do passo de movimento (fixture `vn`: de cena.s5 vai a cena.s3 e não fica preso)', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(VN_DIR);
    const { ctx, page, log } = await open(`${srv.url}?slide=cena.s1&seed=rbstep`, 'cena.s1');
    await advanceTo(page, 'cena.s3');
    await page.waitForTimeout(150);
    await advanceTo(page, 'cena.s5'); // passa pelo cena.s4 (avança sozinho)
    await page.waitForTimeout(300);
    const path: string[] = [];
    for (const expected of ['cena.s3', 'cena.s2', 'cena.s1']) {
      const from = await page.evaluate(() => window.__vnbobo?.slide());
      await press(page, 'quick-menu');
      await press(page, 'quick-back');
      await page.waitForFunction(
        (f) => window.__vnbobo?.slide() !== f && window.__vnbobo?.vn?.()?.rollingBack === false,
        from,
        { timeout: 15_000 },
      );
      await page.waitForTimeout(1200); // o alvo não avança sozinho de volta
      const at = (await page.evaluate(() => window.__vnbobo?.slide())) ?? '';
      path.push(at);
      expect(at).toBe(expected);
    }
    expect((await vnState(page))?.canBack).toBe(false);
    report('voltar por cima do passo', { path });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 180_000);
});

/** Transbordo das caixas de fala (pt) no slide atual (a medida do `runtime/test/e2e-f5.test.ts`). */
async function speechBoxes(page: Page): Promise<{ box: string; overflow: number; fontPx: number }[]> {
  return page.evaluate(() => {
    const out: { box: string; overflow: number; fontPx: number }[] = [];
    for (const box of document.querySelectorAll<HTMLElement>('.nvp-host .nv-slide .nv-o')) {
      const tx = box.querySelector<HTMLElement>(':scope > .nv-c > .nv-text');
      if (!tx || box.style.visibility === 'hidden') continue;
      const ps = [...tx.querySelectorAll<HTMLElement>(':scope > .nv-p, :scope > div > .nv-p')];
      if (!ps.length || !tx.textContent?.trim()) continue;
      const r = tx.getBoundingClientRect();
      const a = ps[0]?.getBoundingClientRect();
      const b = ps[ps.length - 1]?.getBoundingClientRect();
      const span = tx.querySelector<HTMLElement>('.nv-r');
      const root = box.closest<HTMLElement>('.nv-slide');
      const k = root ? root.offsetWidth / root.getBoundingClientRect().width : 1;
      out.push({
        box: box.dataset['nvId'] ?? '',
        overflow: a && b ? Math.max(0, (b.bottom - r.bottom) * k, (r.top - a.top) * k) : 0,
        fontPx: span ? Number.parseFloat(span.style.fontSize) : 0,
      });
    }
    return out;
  });
}

describe('P02 no Edge: tamanho do texto, retrato, lupa, menu rápido, offline', () => {
  it('3 tamanhos de texto (Configurações) sem transbordo: fixture `vn` e falas longas', async (t) => {
    if (!browser) return t.skip();
    const long = synthChapter({
      lines: 12,
      text: (i) =>
        i % 2 ? `Fala longa ${i}: ${'uma frase comprida que continua e continua, '.repeat(7)}fim.` : `Fala curta ${i}.`,
    });
    const srvLong = await serveSynth(long);
    const srvVn = await serve(VN_DIR);
    const results: { slide: string; scale: number; box: string; overflow: number; fontPx: number }[] = [];
    for (const [srv, ids, start] of [
      [srvVn, vnProject().chapters[0]?.sections[0]?.slides ?? [], 'cena.s1'],
      [srvLong, long.lineIds, 'c.s1'],
    ] as const) {
      const { ctx, page, log } = await open(`${srv.url}?slide=${start}&seed=ts`, start, { cpu: 4 });
      for (const [i, scale] of [1, 1.25, 1.5].entries()) {
        // pela tela de Configurações (o jogador)
        await page.evaluate(() => window.__vnbobo?.game?.()?.pause());
        await press(page, 'settings');
        await page.selectOption('[data-nv-action="text-size"]', String(i));
        await press(page, 'back');
        await press(page, 'resume');
        for (const id of ids) {
          // um slide que sai sozinho na entrada (o passo `afterMs: 0` da fixture) fica de fora
          const at = await page.evaluate(async (x) => {
            await window.__vnbobo?.goto(x);
            return window.__vnbobo?.slide();
          }, id);
          if (at !== id) continue;
          // completa a fala (o 1º toque) sem avançar: só toca se a máquina de escrever ainda não terminou
          await page.evaluate(async (x) => {
            const done = (): boolean => window.__vnbobo?.vn?.()?.lineComplete === x;
            for (let t = 0; t < 40 && !done(); t++) {
              if (t === 3) window.__vnbobo?.game?.()?.advance();
              await new Promise((r) => setTimeout(r, 50));
            }
          }, id);
          await page.waitForTimeout(60);
          if ((await page.evaluate(() => window.__vnbobo?.slide())) !== id) continue;
          for (const b of await speechBoxes(page)) results.push({ slide: id, scale, ...b });
        }
      }
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    const scaled = results.filter((r) => r.scale !== 1);
    const worst = Math.max(...scaled.map((r) => r.overflow));
    const bad = scaled.filter((r) => r.overflow > 1);
    // a escala vale: a fala curta da fixture (24 pt) em 1,25× = 30 px e 1,5× = 36 px
    const adv = (scale: number) =>
      results.filter((r) => r.scale === scale && r.box === 'layout:fala/2').map((r) => r.fontPx);
    report('tamanho do texto', {
      boxes: results.length,
      worstOverflowPt: worst,
      bad: bad.slice(0, 8),
      adv125: [...new Set(adv(1.25))],
      adv15: [...new Set(adv(1.5))],
    });
    expect(worst).toBeLessThanOrEqual(1);
    expect(adv(1.25)).toContain(30);
    expect(adv(1.5)).toContain(36);
  }, 300_000);

  it('retrato 360×800: fala legível (≥ 16 px) sem girar e sem texto duplicado; a folha segue a máquina de escrever', async (t) => {
    if (!browser) return t.skip();
    const s = synthChapter({
      lines: 3,
      choiceAfter: [2],
      text: (i) =>
        `Fala ${i} lida com o celular em pé, uma frase longa o bastante para a máquina de escrever ainda estar escrevendo quando o dedo tocar a folha.`,
    });
    const v0 = synthChapter({
      lines: 2,
      mode: 'v0',
      text: (i) =>
        `Fala ${i} da caixa importada, em pé: ${'uma frase comprida, '.repeat(12)}para a máquina de escrever da timeline ainda estar escrevendo.`,
    });
    const out: Record<string, unknown> = {};
    for (const [name, synth] of [
      ['layout', s],
      ['v0', v0],
    ] as const) {
      const srv = await serveSynth(synth);
      const { ctx, page, log } = await open(`${srv.url}?slide=c.s1&seed=pt`, 'c.s1', { width: 360, height: 800 });
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.reading.active === true, undefined, {
        timeout: 10_000,
      });
      const m = await page.evaluate(() => {
        const root = document.querySelector('.nvp-root') as HTMLElement;
        const sheet = document.querySelector('.nvp-readsheet') as HTMLElement;
        const hidden = [...document.querySelectorAll<HTMLElement>('.nvp-host .nvp-readhide')];
        const r = sheet.getBoundingClientRect();
        return {
          fontPx: Number.parseFloat(getComputedStyle(sheet.querySelector('.nvp-read-text') as HTMLElement).fontSize),
          rotate: getComputedStyle(root, '::after').content,
          paused: window.__vnbobo?.game?.()?.paused,
          stageHidden: hidden.map((el) => getComputedStyle(el).opacity),
          sheet: { top: r.top, h: r.height },
          hostH: (document.querySelector('.nvp-host') as HTMLElement).getBoundingClientRect().height,
          text: sheet.textContent,
          hiddenLetters: [...sheet.querySelectorAll<HTMLElement>('.nvp-read-ch')].filter(
            (l) => l.style.visibility === 'hidden' || l.style.opacity === '0',
          ).length,
        };
      });
      out[name] = m;
      expect(m.fontPx).toBeGreaterThanOrEqual(16);
      expect(m.rotate === 'none' || m.rotate === 'normal' || m.rotate === '').toBe(true);
      expect(m.paused).toBe(false);
      expect(m.stageHidden.length).toBeGreaterThan(0);
      for (const o of m.stageHidden) expect(o).toBe('0');
      expect(Math.abs(m.hostH - (360 * 540) / 960)).toBeLessThanOrEqual(1);
      // 1º toque NA FOLHA completa; o seguinte avança
      const tap = async (): Promise<void> => {
        const b = await page.locator('.nvp-readsheet').boundingBox();
        await page.touchscreen.tap((b?.x ?? 0) + 40, (b?.y ?? 0) + (b?.height ?? 0) - 40);
      };
      // (só vale se a fala ainda estava escrevendo — a medida `hiddenLetters` acima)
      const writing = await page.evaluate(
        () =>
          [...document.querySelectorAll<HTMLElement>('.nvp-read-ch')].filter(
            (l) => l.style.visibility === 'hidden' || l.style.opacity === '0',
          ).length,
      );
      expect(writing).toBeGreaterThan(0);
      await tap();
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll<HTMLElement>('.nvp-read-ch')].every(
            (l) => l.style.visibility !== 'hidden' && l.style.opacity !== '0',
          ),
        undefined,
        { timeout: 5000 },
      );
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('c.s1');
      await tap();
      await waitSlide(page, synth.lineIds[1] as string);
      // entrar de novo no MESMO slide (goto para si mesmo): a visão NOVA também tira as caixas do palco
      const again = synth.lineIds[1] as string;
      const ids = name === 'layout' ? ['layout:fala/2', 'layout:fala/3'] : [`${again}/20`, `${again}/21`];
      const viewBefore = await page.evaluateHandle(() => window.__vnbobo?.game?.()?.view);
      await page.evaluate(async (id) => {
        await window.__vnbobo?.goto(id);
      }, again);
      await page.waitForFunction((v) => window.__vnbobo?.game?.()?.view !== v, viewBefore, { timeout: 10_000 });
      await page.waitForTimeout(150);
      const reentry = await page.evaluate(
        (list) => ({
          onStage: list.filter((id) => {
            const el = window.__vnbobo?.game?.()?.view?.get(id)?.el;
            return !!el && !el.classList.contains('nvp-readhide');
          }),
          sheets: document.querySelectorAll('.nvp-readsheet').length,
          active: window.__vnbobo?.vn?.()?.reading.active,
        }),
        ids,
      );
      out[`${name}.reentry`] = reentry;
      expect(reentry).toEqual({ onStage: [], sheets: 1, active: true });
      if (name === 'layout') {
        // escolha: sem folha, pede para girar (pausa)
        await page.evaluate(() => {
          const g = window.__vnbobo?.game?.();
          g?.advance();
          g?.advance();
        });
        await waitSlide(page, s.choices[0] as string);
        await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true, undefined, { timeout: 5000 });
        expect(await page.evaluate(() => window.__vnbobo?.vn?.()?.reading.active)).toBe(false);
      }
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    report('retrato', out);
  }, 180_000);

  it('lupa (toque longo real) amplia a carta com texto ≥ 16 px e não a joga; toque curto joga', async (t) => {
    if (!browser) return t.skip();
    const project = vnProject();
    project.id = 'cartas';
    project.start = 'm.s1';
    project.variables = [{ name: 'jogadas', type: 'number', initial: 0, scope: 'series' }] as Project['variables'];
    const shape = (id: string, x: number, y: number, w: number, h: number, txt?: string, size = 8) => ({
      id,
      name: id,
      kind: 'shape',
      x,
      y,
      w,
      h,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#334455' },
      ...(txt
        ? {
            text: {
              insets: { l: 2, t: 2, r: 2, b: 2 },
              anchor: 't',
              wrap: true,
              autofit: 'none',
              paragraphs: [{ runs: [{ text: txt, font: 'Carlito', size, color: '#FFFFFF' }] }],
            },
          }
        : {}),
    });
    const card = (n: number, x: number) => ({
      id: `m.s1/${n}0`,
      name: `Carta${n}`,
      kind: 'group',
      x,
      y: 330,
      w: 91,
      h: 160,
      on: { click: [{ do: 'setVar', name: 'jogadas', op: 'add', value: '1' }] },
      children: [
        shape(`m.s1/${n}1`, 0, 0, 91, 160),
        shape(`m.s1/${n}2`, 0, 91, 91, 20, `Carta ${n}`, 10),
        shape(`m.s1/${n}3`, 0, 111, 91, 49, 'Investida de força 10 que segura o rival por uma rodada.', 7),
      ],
    });
    project.chapters = [
      {
        id: 'm',
        title: 'Mão',
        start: 'm.s1',
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'main', title: 'Mão', file: 'chapters/m/main.json', slides: ['m.s1'] }],
      },
    ] as Project['chapters'];
    const slide = {
      id: 'm.s1',
      hidden: false,
      kind: 'exploration',
      background: { type: 'solid', color: '#101010' },
      objects: [card(1, 30), card(2, 145), card(3, 260)],
      advance: { onClick: false },
    };
    const srv = await serve(
      writeProject(project, {
        'chapters/m/main.json': {
          format: 'novelo/1',
          chapter: 'm',
          section: 'main',
          slides: [slide],
        } as unknown as SectionFile,
      }),
    );
    const { ctx, page, cdp, log } = await open(`${srv.url}?slide=m.s1&seed=zm`, 'm.s1');
    const jogadas = (): Promise<unknown> => page.evaluate(() => window.__vnbobo?.game?.()?.state.vars['jogadas']);
    const p = await page.evaluate(() => window.__vnbobo?.toClient?.(75, 460));
    // toque curto: joga a carta
    await page.touchscreen.tap(p?.x ?? 0, p?.y ?? 0);
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.state.vars['jogadas'] === 1);
    // toque LONGO de verdade (CDP: o dedo fica 650 ms parado)
    const touch = (type: 'touchStart' | 'touchEnd') =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: p?.x ?? 0, y: p?.y ?? 0, id: 7 }],
      });
    await touch('touchStart');
    await page.waitForTimeout(650);
    const z = await page.evaluate(() => {
      const st = window.__vnbobo?.vn?.()?.zoom;
      const desc = document.querySelector<HTMLElement>('.nvp-zoom [data-nv-zoom-id="m.s1/13"] .nv-r');
      const content = document.querySelector<HTMLElement>('.nvp-zoom-content');
      const m = content ? new DOMMatrixReadOnly(getComputedStyle(content).transform) : null;
      return {
        st,
        descCssPx: desc && m ? Number.parseFloat(desc.style.fontSize) * m.a : 0,
        menu: document.querySelector('.nvp-zoom') !== null,
      };
    });
    await touch('touchEnd');
    await page.waitForTimeout(150);
    expect(z.st?.open).toBe(true);
    expect(z.st?.focus).toBe('m.s1/10');
    expect(z.descCssPx).toBeGreaterThanOrEqual(16);
    expect(await jogadas()).toBe(1);
    // tocar na lente fecha (e não joga)
    await page.touchscreen.tap(400, 180);
    await page.waitForFunction(() => window.__vnbobo?.vn?.()?.zoom.open === false);
    await page.waitForTimeout(150);
    expect(await jogadas()).toBe(1);
    // de novo o toque curto joga
    await page.touchscreen.tap(p?.x ?? 0, p?.y ?? 0);
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.state.vars['jogadas'] === 2);
    report('lupa', { ...z.st, descCssPx: z.descCssPx });
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 120_000);

  it('menu rápido: 0 sobreposição com vagas e objetos `ui` (fixture `vn`; 800×360 com faixa e 16:9 sem faixa)', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(VN_DIR);
    const ids = vnProject().chapters[0]?.sections[0]?.slides ?? [];
    const out: Record<string, unknown> = {};
    for (const [name, size] of [
      ['800x360', { width: 800, height: 360 }],
      ['960x540', { width: 960, height: 540 }],
    ] as const) {
      const { ctx, page } = await open(`${srv.url}?slide=cena.s1&seed=qm`, 'cena.s1', size);
      let checked = 0;
      let worst = 0;
      const corners = new Set<string>();
      for (const id of ids) {
        // o passo `afterMs: 0` da fixture sai sozinho na entrada: fica de fora
        const at = await page.evaluate(async (x) => {
          await window.__vnbobo?.goto(x);
          return window.__vnbobo?.slide();
        }, id);
        if (at !== id) continue;
        const r = await page.evaluate(() => {
          const q = window.__vnbobo?.vn?.()?.quick;
          const btn = document.querySelector<HTMLElement>('[data-nv-action="quick-menu"]');
          if (!q?.visible || !btn) return null;
          // retângulos do RESOLVIDO: os objetos do layout e os `ui`, na caixa medida do palco
          const g = window.__vnbobo?.game?.();
          const v = g?.view;
          const rects: { x: number; y: number; w: number; h: number }[] = [];
          for (const h of v?.objects.values() ?? []) {
            if (g?.resolved?.layoutObjects.has(h.id) || h.object.ui) rects.push(h.baseBounds());
          }
          const b = btn.getBoundingClientRect();
          const tl = window.__vnbobo?.toClient?.(0, 0) ?? { x: 0, y: 0 };
          const br = window.__vnbobo?.toClient?.(960, 540) ?? { x: 1, y: 1 };
          const s = (br.x - tl.x) / 960;
          const me = { x: (b.left - tl.x) / s, y: (b.top - tl.y) / s, w: b.width / s, h: b.height / s };
          let blocked = 0;
          for (const o of rects) {
            const w = Math.min(me.x + me.w, o.x + o.w) - Math.max(me.x, o.x);
            const hh = Math.min(me.y + me.h, o.y + o.h) - Math.max(me.y, o.y);
            if (w > 0 && hh > 0) blocked += w * hh;
          }
          return { blocked, corner: q.corner, onStage: q.onStage, w: b.width };
        });
        if (!r) continue;
        checked++;
        corners.add(`${r.corner}${r.onStage ? '' : ' (faixa)'}`);
        worst = Math.max(worst, r.blocked);
        expect(r.w).toBeGreaterThanOrEqual(44);
      }
      out[name] = { checked, worst, corners: [...corners] };
      expect(checked).toBeGreaterThanOrEqual(11);
      expect(worst).toBe(0);
      await ctx.close();
    }
    report('menu rápido', out);
  }, 180_000);

  it('Baixar capítulo (base em OUTRO capítulo) → sem rede → jogar até o fim com 0 imagem quebrada; DECISOES #8', async (t) => {
    if (!browser) return t.skip();
    // família: a base mora no capítulo `a`; o capítulo `b` (falas que herdam dela) é o baixado
    const project = vnProject();
    project.id = 'familia';
    project.start = 'a.s1';
    const ids = {
      base: 'aaaaaaaaaaaa0001',
      pose: 'aaaaaaaaaaaa0002',
      face: 'aaaaaaaaaaaa0004',
      beto: 'aaaaaaaaaaaa0005',
    };
    const fixtureAsset = project.assets['b0bddbff73a4d537'];
    for (const id of Object.values(ids))
      project.assets[id] = { ...(fixtureAsset as object), file: `assets/${id}.png` } as never;
    const ana = project.characters.find((c) => c.id === 'ana');
    const beto = project.characters.find((c) => c.id === 'beto');
    if (ana) ana.sprites = { feliz: ids.face };
    if (beto) beto.icon = ids.beto;
    const tap = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };
    const img = (id: string, asset: string) => ({
      id,
      name: id,
      kind: 'image',
      x: 100,
      y: 80,
      w: 200,
      h: 300,
      image: { asset },
    });
    const a = [
      {
        id: 'a.s1',
        hidden: false,
        kind: 'dialogue',
        background: { type: 'solid', color: '#202020' },
        layout: 'fala',
        objects: [img('a.s1/2', ids.base)],
        advance: tap,
        line: { speaker: 'ana', runs: [{ text: 'A base.' }] },
      },
    ];
    const b = [
      {
        id: 'b.s1',
        hidden: false,
        kind: 'dialogue',
        background: { type: 'none' },
        inherits: { from: 'a.s1' },
        objects: [],
        overrides: { 'a.s1/2': { image: { asset: ids.pose } } },
        advance: tap,
        line: { speaker: 'ana', expression: 'feliz', runs: [{ text: 'Herdei de outro capítulo.' }] },
      },
      {
        id: 'b.s2',
        hidden: false,
        kind: 'dialogue',
        background: { type: 'none' },
        inherits: { from: 'a.s1' },
        objects: [],
        advance: tap,
        line: { speaker: 'beto', runs: [{ text: 'Eu também.' }] },
      },
    ];
    project.chapters = [
      {
        id: 'a',
        title: 'A',
        start: 'a.s1',
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'main', title: 'A', file: 'chapters/a/main.json', slides: ['a.s1'] }],
      },
      {
        id: 'b',
        title: 'B',
        start: 'b.s1',
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'main', title: 'B', file: 'chapters/b/main.json', slides: ['b.s1', 'b.s2'] }],
      },
    ] as Project['chapters'];
    const sec = (chapter: string, slides: unknown[]) =>
      ({ format: 'novelo/1', chapter, section: 'main', slides }) as unknown as SectionFile;
    const srv = await serve(
      writeProject(project, { 'chapters/a/main.json': sec('a', a), 'chapters/b/main.json': sec('b', b) }),
    );
    const ctx = await (browser as Browser).newContext({
      viewport: { width: 800, height: 360 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: ANDROID_UA,
      locale: 'pt-BR',
      serviceWorkers: 'allow',
    });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${srv.url}?sw=1&seed=off`);
    await waitReady(page);
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 20_000 });
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'title');
    await tapSelector(page, '[data-nv-action="chapters"]');
    await tapSelector(page, '[data-nv-action="offline-download-b"]');
    await tapSelector(page, '[data-nv-action="offline-confirm-b"]');
    await page.waitForFunction(
      () => [...document.querySelectorAll('.nvp-offline-status')].some((e) => e.textContent?.startsWith('Baixado')),
      undefined,
      { timeout: 30_000 },
    );
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await ctx.setOffline(true);
    log.failedRequests.length = 0;
    await tapSelector(page, '[data-nv-action="chapter-start-b"]');
    await waitSlide(page, 'b.s1');
    const broken: string[] = [];
    let shown = 0;
    const check = async (): Promise<void> => {
      await page.waitForTimeout(400);
      const r = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll<HTMLImageElement>('.nvp-host img')];
        return {
          n: imgs.length,
          broken: imgs.filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.getAttribute('src') ?? ''),
        };
      });
      shown += r.n;
      broken.push(...r.broken);
    };
    // DECISOES #8: com a fala ainda escrevendo, o 1º toque completa (não avança)
    const free = await page.evaluate(() => window.__vnbobo?.freePoint?.());
    await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 180);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe('b.s1');
    await check();
    await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 180);
    await waitSlide(page, 'b.s2');
    await check();
    // ❚❚ pausa no slide de fala (pausa em todo lugar)
    await tapSelector(page, '.nvp-pausebtn');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
    await tapSelector(page, '[data-nv-action="resume"]');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false);
    report('offline (família F5)', { imagesShown: shown, broken, failed: log.failedRequests });
    expect(shown).toBeGreaterThan(0);
    expect(broken).toEqual([]);
    expect(log.failedRequests).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    await ctx.setOffline(false);
    await ctx.close();
  }, 180_000);
  it('fixture `vn`: Baixar o capítulo → sem rede → jogar do começo ao fim (toques) com 0 imagem quebrada', async (t) => {
    if (!browser) return t.skip();
    const srv = await serve(VN_DIR);
    const ctx = await (browser as Browser).newContext({
      viewport: { width: 800, height: 360 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: ANDROID_UA,
      locale: 'pt-BR',
      serviceWorkers: 'allow',
    });
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${srv.url}?sw=1&seed=offvn`);
    await waitReady(page);
    await page.waitForFunction(() => navigator.serviceWorker?.controller !== null, undefined, { timeout: 20_000 });
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'title');
    await tapSelector(page, '[data-nv-action="chapters"]');
    await tapSelector(page, '[data-nv-action="offline-download-cena"]');
    await tapSelector(page, '[data-nv-action="offline-confirm-cena"]');
    await page.waitForFunction(
      () => (document.querySelector('.nvp-offline-status')?.textContent ?? '').startsWith('Baixado'),
      undefined,
      { timeout: 30_000 },
    );
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await ctx.setOffline(true);
    log.failedRequests.length = 0;
    await tapSelector(page, '[data-nv-action="chapter-start-cena"]');
    await waitSlide(page, 'cena.s1');
    const broken: string[] = [];
    const visited = new Set<string>();
    let shown = 0;
    for (let i = 0; i < 60; i++) {
      const at = (await page.evaluate(() => window.__vnbobo?.slide())) ?? '';
      visited.add(at);
      await page.waitForTimeout(250);
      const r = await page.evaluate(() => {
        const imgs = [...document.querySelectorAll<HTMLImageElement>('.nvp-host img')];
        return {
          n: imgs.length,
          broken: imgs.filter((x) => !x.complete || x.naturalWidth === 0).map((x) => x.getAttribute('src') ?? ''),
        };
      });
      shown += r.n;
      broken.push(...r.broken);
      if (at === 'cena.s12') break;
      const free = await page.evaluate(() => window.__vnbobo?.freePoint?.());
      await page.touchscreen.tap(free?.x ?? 400, free?.y ?? 180);
    }
    report('offline (fixture vn)', { visited: [...visited], imagesShown: shown, broken, failed: log.failedRequests });
    expect(visited.has('cena.s12')).toBe(true);
    expect(visited.size).toBeGreaterThanOrEqual(10);
    expect(shown).toBeGreaterThan(0);
    expect(broken).toEqual([]);
    expect(log.failedRequests).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    await ctx.setOffline(false);
    await ctx.close();
  }, 180_000);
});
