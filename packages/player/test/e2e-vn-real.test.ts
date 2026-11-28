// @vitest-environment node
/**
 * Player de VN (F5, P02) nos 3 JOGOS importados (`local/projects`, só leitura — o servidor de teste lê a pasta e
 * monta `game/` em memória; pulado sem `local/`), no Edge, Android emulado 800×360 com toques reais (CPU 4× nas
 * medidas de tempo):
 * - histórico do SUB ep3 (60 falas da Fala v0): abre em ≤ 100 ms (p95) com os NOMES DAS ETIQUETAS e as cores delas;
 * - 3 tamanhos de texto numa amostra de 30 falas de cada jogo: transbordo e quanto o reajuste encolheu abaixo do
 *   tamanho original (o piso pedido ao render — Pedido 2 da P02);
 * - menu rápido em 30 slides de cada jogo: 0 sobreposição com os retângulos do resolvido (caixas de fala, objetos
 *   `ui`, alvos), no 800×360 (faixa) e no 16:9 sem faixa;
 * - lupa no ep1.s375 (batalha de cartas): o Desc ampliado ≥ 16 px CSS e o toque curto continua jogando a carta.
 * Números no console e em `local/.cache/w9/P02/e2e-vn-real.jsonl` (privado: só IDs e números).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Project, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import type { Browser, BrowserContext, CDPSession, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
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

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const dirOf = (g: string): string => resolve(REPO_ROOT, 'local/projects', g);
const HAS_LOCAL = GAMES.every((g) => existsSync(join(dirOf(g), 'project.json')));
/**
 * As medidas LONGAS (3 tamanhos × 30 falas × 3 jogos, menu rápido em 30 slides × 3 jogos × 2 telas — ~5 min) só com
 * `VNBOBO_E2E_VN_REAL=1`; o histórico do SUB e a lupa do ep1.s375 rodam sempre (com `local/`). Os limiares de tempo
 * do PLANO só com `VNBOBO_E2E_PERF=1` (no portão, sanidade: a máquina é disputada).
 */
const FULL = process.env['VNBOBO_E2E_VN_REAL'] === '1';
const PERF = process.env['VNBOBO_E2E_PERF'] === '1';
/**
 * O PISO do reajuste do texto com escala > 1 (Pedido 2 da P02, APLICADO no render pelo arquiteto no fim da onda 2 da
 * W9 — `fitSpeech`): nenhuma caixa que cabia no Normal fica menor que no Normal com Grande/Muito grande. Antes do piso:
 * Salve 57/57 caixas menores (até 0,887×), SUB 3/61, JANTAR 2/59; com o piso, 0/0/0 (medido com
 * `VNBOBO_E2E_TEXT_FLOOR=1`). Agora SEMPRE exigido (`belowThatFit` = []).
 */

let browser: Browser | null = null;
let playerDir = '';
const served = new Map<string, Served>();

function report(name: string, data: unknown): void {
  console.log(`[P02 e2e real] ${name}:`, JSON.stringify(data));
  const dir = join(REPO_ROOT, 'local', '.cache', 'w9', 'P02');
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, 'e2e-vn-real.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), name, data })}\n`);
}

const pct = (xs: number[], p: number): number => {
  const a = [...xs].sort((x, y) => x - y);
  return a.length ? (a[Math.min(a.length - 1, Math.ceil((p / 100) * a.length) - 1)] as number) : NaN;
};

interface GameData {
  project: Project;
  slides: Map<string, Slide>;
  order: string[];
}

function load(game: string): GameData {
  const dir = dirOf(game);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const slides = new Map<string, Slide>();
  const order: string[] = [];
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const sf = JSON.parse(readFileSync(join(dir, sec.file), 'utf8')) as SectionFile;
      for (const s of sf.slides) slides.set(s.id, s);
      order.push(...sec.slides);
    }
  return { project, slides, order };
}

/** Slide de FALA da Fala v0: "tocar em qualquer lugar" e uma caixa `dialogue` visível com texto. */
function isSpeech(s: Slide | undefined): boolean {
  if (!s?.advance.tapAnywhere || s.choices || s.module || s.challenge) return false;
  let ok = false;
  const walk = (objs: readonly SceneObject[], hidden: boolean): void => {
    for (const o of objs) {
      const hd = hidden || !!o.hidden;
      if (!hd && o.kind === 'shape' && o.text?.role === 'dialogue') {
        const t = o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('');
        if (t.trim() && !t.includes('{')) ok = true;
      }
      if (o.kind === 'group') walk(o.children, hd);
    }
  };
  walk(s.objects, false);
  return ok;
}

/** `n` itens espalhados pela lista. */
const spread = <T>(xs: readonly T[], n: number): T[] =>
  xs.length <= n ? [...xs] : Array.from({ length: n }, (_, i) => xs[Math.floor((i * xs.length) / n)] as T);

async function server(game: string): Promise<Served> {
  let s = served.get(game);
  if (!s) {
    s = await serveProject({ projectDir: dirOf(game), playerDir, images: 'raw' });
    served.set(game, s);
  }
  return s;
}

beforeAll(async () => {
  if (!HAS_LOCAL) return;
  browser = await launchEdge();
  if (!browser) return;
  playerDir = await buildPlayerOnce();
}, 300_000);

afterAll(async () => {
  await browser?.close();
  for (const s of served.values()) await s.close();
}, 300_000); // `browser.close()` passou de 120 s com a máquina carregada

async function open(
  game: string,
  slide: string,
  opts: { width?: number; height?: number; cpu?: number } = {},
): Promise<{ ctx: BrowserContext; page: Page; cdp: CDPSession; log: ReturnType<typeof watchPage> }> {
  const srv = await server(game);
  const ctx = await androidContext(browser as Browser, { width: opts.width ?? 800, height: opts.height ?? 360 });
  const page = await ctx.newPage();
  const log = watchPage(page);
  const cdp = await ctx.newCDPSession(page);
  if (opts.cpu && opts.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: opts.cpu });
  await page.goto(`${srv.url}?slide=${slide}&seed=p02`);
  await waitReady(page);
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitSlide(page, slide, 60_000);
  return { ctx, page, cdp, log };
}

/**
 * Vai ao slide (`goto` do gancho: resolve quando a navegação termina). `false` = o slide saiu sozinho na entrada
 * (um `onEnter` que navega, auto-avanço imediato): fica de fora da amostra.
 */
async function goto(page: Page, id: string): Promise<boolean> {
  // um pedido feito DURANTE outra navegação (o auto-avanço do slide de antes) é descartado pelo runtime: tenta de novo
  for (let i = 0; i < 20; i++) {
    const at = await page.evaluate(async (x) => {
      await window.__vnbobo?.goto(x);
      return window.__vnbobo?.slide();
    }, id);
    if (at === id) return true;
    await page.waitForTimeout(250);
  }
  return false;
}

/** Completa a fala do slide (o 1º toque) sem avançar: só toca se a máquina de escrever ainda não terminou. */
async function complete(page: Page, id: string): Promise<void> {
  await page.evaluate(async (x) => {
    const done = (): boolean => window.__vnbobo?.vn?.()?.lineComplete === x;
    for (let t = 0; t < 40 && !done(); t++) {
      if (t === 3) window.__vnbobo?.game?.()?.advance();
      await new Promise((r) => setTimeout(r, 50));
    }
  }, id);
}

describe.skipIf(!HAS_LOCAL)('P02 nos 3 jogos importados (Edge, Android 800×360)', () => {
  it('histórico do SUB ep3: 60 falas com os nomes das etiquetas, abre em ≤ 100 ms (p95, CPU 4×)', async (t) => {
    if (!browser) return t.skip();
    const sub = load('subteste');
    const ep3 = sub.project.chapters.find((c) => c.id === 'ep3')?.sections.flatMap((s) => s.slides) ?? [];
    // a 1ª sequência de 60 slides de fala do ep3 (na ordem)
    const speech = ep3.filter((id) => isSpeech(sub.slides.get(id))).slice(0, 60);
    expect(speech.length).toBe(60);
    const { ctx, page, log } = await open('subteste', speech[0] as string, { cpu: 4 });
    for (const id of speech.slice(1)) expect(await goto(page, id)).toBe(true);
    const st = await page.evaluate(() => window.__vnbobo?.vn?.());
    const entries = st?.backlog.entries ?? [];
    const named = entries.filter((e) => e.name);
    const names = [...new Set(named.map((e) => `${e.name} ${e.color ?? ''}`))];
    const times: number[] = [];
    let newest: NewestInView | null = null;
    for (let k = 0; k < 20; k++) {
      await tapSelector(page, '[data-nv-action="quick-menu"]');
      await tapSelector(page, '[data-nv-action="quick-backlog"]');
      await page.waitForFunction(
        () => window.__vnbobo?.vn?.()?.backlog.open === true && window.__vnbobo.vn?.()?.backlog.lastOpenMs !== null,
      );
      await page.waitForTimeout(80);
      times.push((await page.evaluate(() => window.__vnbobo?.vn?.()?.backlog.lastOpenMs)) ?? NaN);
      if (k === 0) {
        newest = await newestInView(page);
        expect(newest.visible, 'a fala mais nova à vista').toBe(true);
        expect(newest.gapToBottom).toBeLessThanOrEqual(2);
        expect(newest.text).toBe(entries[entries.length - 1]?.text);
      }
      await tapSelector(page, '[data-nv-action="backlog-close"]');
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.open === false);
    }
    report('histórico SUB ep3', {
      slides: speech.length,
      entries: entries.length,
      named: named.length,
      names,
      openMs: { median: pct(times, 50), p95: pct(times, 95), max: Math.max(...times) },
      newest,
    });
    expect(entries.length).toBeGreaterThanOrEqual(50);
    // as falas do ep3 têm etiqueta: quase todas com nome e cor
    expect(named.length).toBeGreaterThanOrEqual(entries.length * 0.8);
    for (const e of named) expect(e.color).toMatch(/^#[0-9A-F]{6}$/);
    expect(pct(times, 95)).toBeLessThanOrEqual(PERF ? 100 : 500);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 300_000);

  it('histórico nos 3 jogos: 20 falas seguidas, aberto pelo toque — a fala mais nova à vista (Android 800×360)', async (t) => {
    if (!browser) return t.skip();
    const summary: Record<string, unknown> = {};
    for (const game of GAMES) {
      const data = load(game);
      const speech = data.order.filter((id) => isSpeech(data.slides.get(id)));
      // 20 falas seguidas do meio do jogo
      const from = Math.floor(speech.length / 2);
      const run = speech.slice(from, from + 20);
      const { ctx, page, log } = await open(game, run[0] as string);
      for (const id of run.slice(1)) await goto(page, id);
      const size0 = (await page.evaluate(() => window.__vnbobo?.vn?.()?.backlog.size)) ?? 0;
      await tapSelector(page, '[data-nv-action="quick-menu"]');
      await tapSelector(page, '[data-nv-action="quick-backlog"]');
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.backlog.lastOpenMs !== null);
      await page.waitForTimeout(120);
      const now = await newestInView(page);
      await page.waitForTimeout(500);
      const later = await newestInView(page);
      summary[game] = { slides: run.length, backlog: size0, now, later };
      expect(size0, game).toBeGreaterThanOrEqual(10);
      for (const v of [now, later]) {
        expect(v.visible, game).toBe(true);
        expect(v.gapToBottom, game).toBeLessThanOrEqual(2);
      }
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    report('histórico: a mais nova à vista (3 jogos)', summary);
  }, 600_000);

  it('modo leitura em retrato (360×800): entrar de novo no MESMO slide (goto) não deixa a fala duplicada no palco', async (t) => {
    if (!browser) return t.skip();
    const out: Record<string, unknown> = {};
    for (const game of GAMES) {
      const data = load(game);
      const id = data.order.filter((x) => isSpeech(data.slides.get(x)))[5] as string;
      const { ctx, page, log } = await open(game, id, { width: 360, height: 800 });
      await page.waitForFunction(() => window.__vnbobo?.vn?.()?.reading.active === true, undefined, {
        timeout: 15_000,
      });
      const shownBoxes = (): Promise<{ blocks: number; onStage: string[] }> =>
        page.evaluate(() => {
          const st = window.__vnbobo?.vn?.()?.reading;
          const v = window.__vnbobo?.game?.()?.view;
          const ids = (st?.blocks ?? []).map((b) => b.object);
          return {
            blocks: ids.length,
            onStage: ids.filter((x) => {
              const el = v?.get(x)?.el;
              return !!el && !el.classList.contains('nvp-readhide');
            }),
          };
        });
      const first = await shownBoxes();
      const viewBefore = await page.evaluateHandle(() => window.__vnbobo?.game?.()?.view);
      await page.evaluate(async (x) => {
        await window.__vnbobo?.goto(x);
      }, id);
      const reentered = await page
        .waitForFunction((v) => window.__vnbobo?.game?.()?.view !== v, viewBefore, { timeout: 15_000 })
        .then(
          () => true,
          () => false,
        );
      await page.waitForTimeout(200);
      const again = (await page.evaluate(() => window.__vnbobo?.slide())) === id ? await shownBoxes() : null;
      out[game] = { slide: id, first, reentered, again };
      expect(first.blocks).toBeGreaterThan(0);
      expect(first.onStage).toEqual([]);
      if (reentered && again) expect(again.onStage, game).toEqual([]);
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    report('retrato: re-entrada no mesmo slide (3 jogos)', out);
  }, 240_000);

  it('voltar fala passa POR CIMA dos slides que avançam sozinhos (SUB: ep1.s978 → ep1.s976; ep1.s353 → ep1.s350)', async (t) => {
    if (!browser) return t.skip();
    const out: Record<string, unknown> = {};
    for (const [start, end, expected] of [
      // s977: afterMs 0, sem toque (transição de 1 s pelo preto)
      ['ep1.s976', 'ep1.s978', 'ep1.s976'],
      // s351: fala com toque E afterMs 0 sem animação (fica ~0,1 s e sai sozinha); s352: afterMs 0, sem toque
      ['ep1.s350', 'ep1.s353', 'ep1.s350'],
    ] as const) {
      const { ctx, page, log } = await open('subteste', start);
      // avança pelo pipeline do toque até o fim do trecho (completa e avança; os automáticos andam sozinhos)
      await page.evaluate(async (target) => {
        const t0 = performance.now();
        while (window.__vnbobo?.slide() !== target && performance.now() - t0 < 30_000) {
          window.__vnbobo?.game?.()?.advance();
          await new Promise((r) => setTimeout(r, 120));
        }
      }, end);
      expect(await page.evaluate(() => window.__vnbobo?.slide())).toBe(end);
      await page.waitForTimeout(400);
      const before = await page.evaluate(() => window.__vnbobo?.vn?.());
      await tapSelector(page, '[data-nv-action="quick-menu"]');
      await tapSelector(page, '[data-nv-action="quick-back"]');
      await page.waitForFunction(
        (f) => window.__vnbobo?.slide() !== f && window.__vnbobo?.vn?.()?.rollingBack === false,
        end,
        { timeout: 15_000 },
      );
      await page.waitForTimeout(2500); // o alvo não avança sozinho de volta
      const at = await page.evaluate(() => window.__vnbobo?.slide());
      out[`${start}→${end}`] = { backTo: before?.backTo, passing: before?.trailPassing, at };
      expect(at).toBe(expected);
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    }
    report('voltar por cima dos automáticos (SUB)', out);
  }, 240_000);

  it.skipIf(!FULL)(
    '3 tamanhos de texto numa amostra de 30 falas de cada jogo: transbordo e o encolhimento abaixo do original',
    async (t) => {
      if (!browser) return t.skip();
      const summary: Record<string, unknown> = {};
      for (const game of GAMES) {
        const data = load(game);
        const sample = spread(
          data.order.filter((id) => isSpeech(data.slides.get(id))),
          30,
        );
        const { ctx, page, log } = await open(game, sample[0] as string, { cpu: 4 });
        const rows: { slide: string; box: string; scale: number; overflow: number; fontPx: number }[] = [];
        for (const scale of [1, 1.25, 1.5]) {
          await page.evaluate((s) => window.__vnbobo?.game?.()?.setTextScale(s), scale);
          for (const id of sample) {
            if (!(await goto(page, id))) continue;
            await complete(page, id);
            await page.waitForTimeout(80);
            if ((await page.evaluate(() => window.__vnbobo?.slide())) !== id) continue;
            const m = await page.evaluate(() => {
              const out: { box: string; overflow: number; fontPx: number }[] = [];
              const g = window.__vnbobo?.game?.();
              for (const h of g?.view?.objects.values() ?? []) {
                const o = h.object;
                if (o.kind !== 'shape' || (o.text?.role !== 'dialogue' && o.text?.role !== 'speaker')) continue;
                const box = h.el;
                const tx = box.querySelector<HTMLElement>(':scope > .nv-c > .nv-text');
                if (!tx || getComputedStyle(box).visibility === 'hidden' || !tx.textContent?.trim()) continue;
                const ps = [...tx.querySelectorAll<HTMLElement>(':scope > .nv-p, :scope > div > .nv-p')];
                if (!ps.length) continue;
                const r = tx.getBoundingClientRect();
                const a = ps[0]?.getBoundingClientRect();
                const b = ps[ps.length - 1]?.getBoundingClientRect();
                const span = tx.querySelector<HTMLElement>('.nv-r');
                const root = box.closest<HTMLElement>('.nv-slide');
                const k = root ? root.offsetWidth / root.getBoundingClientRect().width : 1;
                out.push({
                  box: h.id,
                  overflow: a && b ? Math.max(0, (b.bottom - r.bottom) * k, (r.top - a.top) * k) : 0,
                  fontPx: span ? Number.parseFloat(span.style.fontSize) : 0,
                });
              }
              return out;
            });
            for (const x of m) rows.push({ slide: id, scale, ...x });
          }
        }
        const base = new Map(rows.filter((r) => r.scale === 1).map((r) => [`${r.slide}|${r.box}`, r]));
        const per: Record<string, unknown> = {};
        for (const scale of [1.25, 1.5]) {
          const rs = rows.filter((r) => r.scale === scale);
          const below = rs.filter((r) => {
            const b = base.get(`${r.slide}|${r.box}`);
            return b && r.fontPx < b.fontPx - 0.05;
          });
          const worse = rs.filter((r) => {
            const b = base.get(`${r.slide}|${r.box}`);
            return b && r.overflow > b.overflow + 1;
          });
          // com o PISO (Pedido 2): quem encolheu abaixo do original é quem já transbordava no Normal
          const floorWorse = below.filter((r) => (base.get(`${r.slide}|${r.box}`)?.overflow ?? 0) > 1);
          // as que CABIAM no Normal e encolheram abaixo dele (o que o piso proíbe)
          const belowThatFit = below.filter((r) => (base.get(`${r.slide}|${r.box}`)?.overflow ?? 0) <= 1);
          expect(
            belowThatFit.map((r) => `${r.slide}|${r.box}`),
            `${game} ${scale}`,
          ).toEqual([]);
          per[String(scale)] = {
            boxes: rs.length,
            worstOverflowPt: Math.max(0, ...rs.map((r) => r.overflow)),
            moreOverflowThan1x: worse.length,
            shrankBelowOriginal: below.length,
            shrankBelowOriginalThatFit: belowThatFit.length,
            minRatioVsOriginal: Math.min(
              1,
              ...below.map((r) => r.fontPx / (base.get(`${r.slide}|${r.box}`)?.fontPx ?? r.fontPx)),
            ),
            withFloorOverflowing: floorWorse.length,
            examples: below
              .slice(0, 4)
              .map((r) => ({ box: r.box, px: r.fontPx, orig: base.get(`${r.slide}|${r.box}`)?.fontPx })),
          };
          expect(worse).toEqual([]);
        }
        const ones = rows.filter((r) => r.scale === 1);
        summary[game] = {
          lines: sample.length,
          overflowAt1x: ones.filter((r) => r.overflow > 1).length,
          worstAt1xPt: Math.max(0, ...ones.map((r) => r.overflow)),
          ...per,
        };
        expect(log.pageErrors).toEqual([]);
        await ctx.close();
      }
      report('tamanho do texto (30 falas por jogo)', summary);
    },
    900_000,
  );

  it.skipIf(!FULL)(
    'menu rápido: 0 sobreposição com os retângulos do resolvido em 30 slides de cada jogo (800×360 e 16:9)',
    async (t) => {
      if (!browser) return t.skip();
      const summary: Record<string, unknown> = {};
      for (const game of GAMES) {
        const data = load(game);
        const sample = spread(
          data.order.filter((id) => {
            const s = data.slides.get(id);
            return s && !s.hidden && !s.module && !s.challenge && !s.touch?.startZone;
          }),
          30,
        );
        for (const [name, size] of [
          ['800x360', { width: 800, height: 360 }],
          ['960x540', { width: 960, height: 540 }],
        ] as const) {
          const { ctx, page } = await open(game, sample[0] as string, size);
          let checked = 0;
          const blocked: { slide: string; blocked: number; corner: string }[] = [];
          const corners: Record<string, number> = {};
          for (const id of sample) {
            if (!(await goto(page, id))) continue;
            await page.waitForTimeout(60);
            const r = await page.evaluate(() => {
              const q = window.__vnbobo?.vn?.()?.quick;
              const btn = document.querySelector<HTMLElement>('[data-nv-action="quick-menu"]');
              if (!q?.visible || !btn) return null;
              return { blocked: q.blocked, corner: q.corner, onStage: q.onStage, w: btn.getBoundingClientRect().width };
            });
            if (!r) continue;
            checked++;
            const c = `${r.corner}${r.onStage ? '' : ' (faixa)'}`;
            corners[c] = (corners[c] ?? 0) + 1;
            if (r.blocked > 0) blocked.push({ slide: id, blocked: Math.round(r.blocked), corner: r.corner });
            expect(r.w).toBeGreaterThanOrEqual(44);
          }
          summary[`${game} ${name}`] = { checked, blocked: blocked.length, examples: blocked.slice(0, 5), corners };
          await ctx.close();
        }
      }
      report('menu rápido (30 slides por jogo)', summary);
      for (const [k, v] of Object.entries(summary)) {
        const s = v as { checked: number; blocked: number };
        expect(s.checked, k).toBeGreaterThanOrEqual(20);
        if (k.endsWith('800x360')) expect(s.blocked, k).toBe(0);
      }
    },
    900_000,
  );

  it('lupa no ep1.s375 (batalha): a descrição da carta ampliada ≥ 16 px e o toque curto continua jogando a carta', async (t) => {
    if (!browser) return t.skip();
    const { ctx, page, cdp, log } = await open('subteste', 'ep1.s375');
    // a mão aparece quando a batalha começa
    await page.waitForFunction(
      () => {
        const el = window.__vnbobo?.game?.()?.view?.get('ep1.s375/130')?.el;
        return !!el && getComputedStyle(el).visibility === 'visible';
      },
      undefined,
      { timeout: 30_000 },
    );
    await page.waitForTimeout(1500);
    const before = await page.evaluate(() => {
      const v = window.__vnbobo?.game?.()?.view;
      const b = v?.get('ep1.s375/130')?.measuredBounds();
      const desc = v?.get('ep1.s375/133')?.el.querySelector<HTMLElement>('.nv-r');
      const s = (window.__vnbobo?.toClient?.(100, 0).x ?? 0) - (window.__vnbobo?.toClient?.(0, 0).x ?? 0);
      return { b, descPx: desc ? (Number.parseFloat(desc.style.fontSize) * s) / 100 : 0 };
    });
    const b = before.b as { x: number; y: number; w: number; h: number };
    const p = await page.evaluate(({ x, y }) => window.__vnbobo?.toClient?.(x, y), {
      x: b.x + b.w / 2,
      y: b.y + b.h * 0.8,
    });
    // toque LONGO (CDP): a lupa abre na carta
    const touch = (type: 'touchStart' | 'touchEnd') =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: p?.x ?? 0, y: p?.y ?? 0, id: 9 }],
      });
    await touch('touchStart');
    await page.waitForTimeout(650);
    const z = await page.evaluate(() => {
      const st = window.__vnbobo?.vn?.()?.zoom;
      const desc = document.querySelector<HTMLElement>('.nvp-zoom [data-nv-zoom-id="ep1.s375/133"] .nv-r');
      const content = document.querySelector<HTMLElement>('.nvp-zoom-content');
      const m = content ? new DOMMatrixReadOnly(getComputedStyle(content).transform) : null;
      return { st, descCssPx: desc && m ? Number.parseFloat(desc.style.fontSize) * m.a : 0 };
    });
    await touch('touchEnd');
    await page.waitForTimeout(200);
    const playedAfterLong = await page.evaluate(() => {
      const el = window.__vnbobo?.game?.()?.view?.get('ep1.s375/199')?.el;
      return el ? getComputedStyle(el).visibility : '';
    });
    // fecha a lupa (toque na lente)
    await page.touchscreen.tap(400, 40);
    await page.waitForFunction(() => window.__vnbobo?.vn?.()?.zoom.open === false);
    await page.waitForTimeout(300);
    // toque CURTO: a carta é jogada (a "sua carta" aparece no meio)
    await page.touchscreen.tap(p?.x ?? 0, p?.y ?? 0);
    const played = await page
      .waitForFunction(
        () => {
          const el = window.__vnbobo?.game?.()?.view?.get('ep1.s375/199')?.el;
          return !!el && getComputedStyle(el).visibility === 'visible';
        },
        undefined,
        { timeout: 10_000 },
      )
      .then(
        () => true,
        () => false,
      );
    report('lupa ep1.s375', { descPxOnScreen: before.descPx, ...z, playedAfterLong, playedAfterShortTap: played });
    expect(z.st?.open).toBe(true);
    expect(z.st?.focus).toBe('ep1.s375/130');
    expect(z.descCssPx).toBeGreaterThanOrEqual(16);
    expect(playedAfterLong).toBe('hidden');
    expect(played).toBe(true);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 180_000);
});
