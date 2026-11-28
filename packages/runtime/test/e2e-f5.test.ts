// @vitest-environment node
/// <reference path="../../player/src/types.ts" />
/**
 * F5 (P01) no Microsoft Edge INSTALADO (`playwright-core`, `channel: 'msedge'`), com o BUILD DE PRODUÇÃO
 * do player (vite, numa pasta temporária — `packages/player/dist` não muda) servindo um projeto SINTÉTICO
 * de 1.000 falas (gerador com semente, gravado numa pasta temporária) em PEDAÇOS de 50 slides, num
 * Android emulado (800×360, toque, `isMobile`):
 *   (a) cada slide montado no player = o resolvido (DOM: ordem dos objetos, caixa, transformação, oculto,
 *       imagem, texto), em TODOS os slides;
 *   (d) o custo de RESOLVER, separado em dois (`GameStats.source.recentResolves`): a resolução que a TROCA de
 *       slide paga (a pedida pela navegação para o slide de destino — normalmente um acerto do cache, porque a
 *       pré-carga já resolveu) e as resoluções A FRIO (moldura calculada agora, na pré-carga), com CPU 4× e 1×;
 *       e o tamanho do cache do resolvedor (≤ slides dos pedaços vivos);
 *   textScale: com o texto de fala em 1,5× e 0,75×, nenhuma caixa de fala transborda (o render reajusta).
 * OPT-IN (`VNBOBO_E2E_F5=1`, ~330 s): é MEDIDA de tempo com CPU emulada, não conferência — fica fora do portão
 * (W9, pedido 2 da P01). Roda no projeto `runtime-e2e` (grupo próprio, depois do resto, um arquivo por vez):
 * `VNBOBO_E2E_F5=1 npx vitest run --project runtime-e2e`. Sem Edge, pulado.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  androidContext,
  buildPlayerOnce,
  launchEdge,
  tapSelector,
  waitReady,
  waitSlide,
  watchPage,
} from '../../player/test/support/edge.ts';
import { serveProject, type Served } from '../../player/test/support/serve.ts';
import { dfsObjects, genVnProject, independentResolve, objectText, writeVnProject, type VnGen } from './f5-support.ts';

const ENABLED = process.env['VNBOBO_E2E_F5'] === '1';

let browser: Browser | null = null;
let served: Served | null = null;
let dir = '';
let gen: VnGen;

beforeAll(async () => {
  if (!ENABLED) return;
  browser = await launchEdge();
  if (!browser) return;
  gen = genVnProject(20261016);
  dir = mkdtempSync(join(tmpdir(), 'vnbobo-f5-'));
  writeVnProject(dir, gen);
  const playerDir = await buildPlayerOnce();
  served = await serveProject({ projectDir: dir, playerDir, chunkSlides: 50 });
}, 300_000);

afterAll(async () => {
  await browser?.close();
  await served?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
}, 60_000);

interface Seen {
  id: string;
  kind: string;
  left: string;
  top: string;
  width: string;
  height: string;
  transform: string;
  hidden: boolean;
  image: string | null;
  text: string;
}

/** Instala no jogo um ouvinte de `lineComplete` (para saber quando a fala terminou de aparecer). */
async function hookLineComplete(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __f5done: Set<string>;
      __vnbobo: { game(): { on(l: (e: { type: string; slide?: string }) => void): void } };
    };
    w.__f5done = new Set();
    w.__vnbobo.game().on((e) => {
      if (e.type === 'lineComplete' && e.slide) w.__f5done.add(e.slide);
      if (e.type === 'slide' && e.slide) w.__f5done.delete(e.slide);
    });
  });
}

/** O que `stageAt` mede do resolvedor num passo. */
interface StepResolve {
  /** A resolução do slide de destino pedida pela navegação (a que a troca paga); `null` = nenhuma (o mesmo slide). */
  swapMs: number | null;
  /** As resoluções A FRIO do passo (a pré-carga resolvendo os próximos; o destino, se ainda não estava pronto). */
  coldMs: number[];
  /** Resoluções desde o começo ao fim do passo (o `from` do passo seguinte: nada se perde entre os passos). */
  resolves: number;
  size: number;
  live: number;
}

/**
 * Vai ao slide, espera a fala completar (completa pelo `advance` se preciso) e lê o palco montado. O tempo de
 * resolução vem do anel `recentResolves` da fonte (cada resolução com o slide, o tempo e se foi a frio): as
 * entradas novas DURANTE o `goto` com o ID do destino são a resolução da troca (a maior, por segurança: se a
 * pré-carga e a navegação resolverem o destino no mesmo passo, conta a pior); as entradas `cold` desde `from` (o
 * fim do passo anterior — inclusive a pré-carga que terminou entre os dois passos) são as a frio.
 */
async function stageAt(page: Page, id: string, from = -1): Promise<{ stage: Seen[] } & StepResolve> {
  return page.evaluate(
    async ({ sid, from }) => {
      type Sample = { id: string; ms: number; cold: boolean };
      type Stats = { resolverSize: number; liveSlides: number; resolves: number; recentResolves: Sample[] };
      type G = {
        goto(id: string): Promise<void>;
        game(): {
          slide: { id: string; advance: { tapAnywhere?: boolean } } | null;
          advance(): string;
          view: { objects: Map<string, { id: string; object: { kind: string }; el: HTMLElement }> } | null;
          stats(): { source?: Stats };
        };
      };
      const w = window as unknown as { __vnbobo: G; __f5done: Set<string> };
      const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
      /** As entradas do anel com índice global em [from, to) (`resolves` = quantas houve desde o começo). */
      const since = (st: Stats | undefined, from: number, to: number): Sample[] => {
        if (!st) return [];
        const first = st.resolves - st.recentResolves.length;
        if (from < first) throw new Error(`anel de resoluções curto: ${String(st.resolves - from)} num passo`);
        return st.recentResolves.slice(from - first, to - first);
      };
      const before = w.__vnbobo.game().stats().source?.resolves ?? 0;
      await w.__vnbobo.goto(sid);
      const game = w.__vnbobo.game();
      const atSwap = game.stats().source?.resolves ?? 0;
      await frame();
      if (game.slide?.advance.tapAnywhere) {
        for (let i = 0; i < 3 && !w.__f5done.has(sid); i++) await frame();
        if (!w.__f5done.has(sid) && game.slide?.id === sid) game.advance();
        await frame();
        await frame();
      }
      const out: Seen[] = [];
      for (const h of game.view?.objects.values() ?? []) {
        const el = h.el;
        const img = h.object.kind === 'image' ? el.querySelector(':scope > .nv-c > .nv-paint img') : null;
        const src = img?.getAttribute('src') ?? '';
        out.push({
          id: h.id,
          kind: h.object.kind,
          left: el.style.left,
          top: el.style.top,
          width: el.style.width,
          height: el.style.height,
          transform: el.style.transform,
          hidden: el.style.visibility === 'hidden',
          image: h.object.kind === 'image' ? (/[0-9a-f]{16}/.exec(src)?.[0] ?? src) : null,
          text:
            h.object.kind === 'shape'
              ? (el.querySelector(':scope > .nv-c > .nv-text')?.textContent ?? '').replace(/​/g, '')
              : '',
        });
      }
      // a pré-carga disparada pela troca termina nos quadros seguintes (o pedaço já está em memória)
      await frame();
      const end = game.stats().source;
      const nav = since(end, before, atSwap).filter((s) => s.id === sid);
      const resolves = end?.resolves ?? 0;
      return {
        stage: out,
        swapMs: nav.length ? Math.max(...nav.map((s) => s.ms)) : null,
        coldMs: since(end, from < 0 ? before : from, resolves)
          .filter((s) => s.cold)
          .map((s) => s.ms),
        resolves,
        size: end?.resolverSize ?? -1,
        live: end?.liveSlides ?? -1,
      };
    },
    { sid: id, from },
  );
}

const px = (n: number): string => `${String(Math.round(n * 1000) / 1000)}px`;

function expected(id: string): Seen[] {
  return dfsObjects(independentResolve(gen.project, gen.byId, id)).map((o) => {
    const t: string[] = [];
    if (o.rot) t.push(`rotate(${String(Math.round(o.rot * 1000) / 1000)}deg)`);
    if (o.flipH || o.flipV) t.push(`scale(${o.flipH ? -1 : 1}, ${o.flipV ? -1 : 1})`);
    return {
      id: o.id,
      kind: o.kind,
      left: px(o.x),
      top: px(o.y),
      width: px(Math.max(0, o.w)),
      height: px(Math.max(0, o.h)),
      transform: t.join(' '),
      hidden: !!o.hidden,
      image: o.kind === 'image' ? o.image.asset : null,
      text: objectText(o),
    };
  });
}

const quantile = (xs: number[], q: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? NaN;
};
const p95 = (xs: number[]): number => quantile(xs, 0.95);

/**
 * CONTROLE da emulação (na MESMA página e CPU): um laço de CPU puro e FIXO (`n` iterações), medido como as
 * resoluções (5 ms entre as amostras). A emulação de CPU do Edge pausa a thread em fatias — a tarefa curta paga a
 * pausa inteira de vez em quando —, então o p95 de uma tarefa de ~0,1 ms com CPU 1× já passa de 1 ms com 4×
 * (`local/.cache/w9/P01fix/bench-control.json`). Sai no log ao lado do p95 a frio, para ler um com o outro.
 */
async function controlP95(page: Page, n: number): Promise<number> {
  const xs = await page.evaluate(async (k) => {
    const out: number[] = [];
    let sink = 0;
    for (let i = 0; i < 300; i++) {
      await new Promise((r) => setTimeout(r, 5));
      const t0 = performance.now();
      let a = 0;
      for (let j = 0; j < k; j++) a = (a * 31 + j) % 1000003;
      sink += a;
      out.push(performance.now() - t0);
    }
    return sink >= 0 ? out : [];
  }, n);
  return p95(xs);
}

/** Iterações do laço de controle (~0,1 ms com CPU 1× no Edge desta máquina, entre amostras de 5 ms). */
const CONTROL_N = 5000;

async function open(): Promise<{ page: Page; log: ReturnType<typeof watchPage>; close(): Promise<void> }> {
  const ctx = await androidContext(browser as Browser);
  const page = await ctx.newPage();
  const log = watchPage(page);
  const first = gen.order[0] as string;
  await page.goto(`${(served as Served).url}?slide=${first}&seed=f5`);
  await waitReady(page);
  await tapSelector(page, '[data-nv-action="tap-to-play"]');
  await waitSlide(page, first, 30_000);
  await hookLineComplete(page);
  return { page, log, close: () => ctx.close() };
}

describe.skipIf(!ENABLED)('F5 no Edge (build de produção do player, Android emulado 800×360)', () => {
  it('(a) os 1.000+ slides sintéticos montados = o resolvido; (d) resolução NA TROCA p95 ≤ 1 ms (CPU 4×), a frio medida, cache ≤ slides vivos', async (t) => {
    if (!browser || !served) return t.skip();
    const { page, log, close } = await open();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const swapMs: number[] = [];
    const coldMs: number[] = [];
    let worstSize = 0;
    let seen = -1;
    for (const id of gen.order) {
      const r = await stageAt(page, id, seen);
      seen = r.resolves;
      expect(r.stage, id).toEqual(expected(id));
      if (r.swapMs !== null) swapMs.push(r.swapMs);
      coldMs.push(...r.coldMs);
      expect(r.size, id).toBeLessThanOrEqual(r.live);
      worstSize = Math.max(worstSize, r.size);
    }
    const summary = {
      slides: gen.order.length,
      swaps: swapMs.length,
      swapP95: p95(swapMs),
      swapMax: Math.max(...swapMs),
      cold: coldMs.length,
      coldMedian: quantile(coldMs, 0.5),
      coldP95: p95(coldMs),
      coldMax: Math.max(...coldMs),
      controlP95: await controlP95(page, CONTROL_N),
      worstSize,
    };
    console.log('[P01 e2e] (a)/(d) Edge Android 4× CPU:', JSON.stringify(summary));
    // a troca nunca paga uma resolução cara: o destino já foi resolvido na pré-carga
    expect(summary.swaps).toBeGreaterThan(gen.order.length * 0.9);
    expect(summary.swapP95).toBeLessThanOrEqual(1);
    // toda resolução de slide vinculado é medida a frio uma vez (na pré-carga ou na própria troca)
    expect(summary.cold).toBeGreaterThan(gen.order.length * 0.9);
    // Resolução A FRIO com CPU 4×: só REGISTRADA. Nas rodadas da P01 e da verificação, p95 1,6–4,8 ms — o mesmo que o
    // laço de CONTROLE de custo igual com CPU 1× (é a emulação, não o resolvedor). O critério (d) a frio com 4× espera
    // a decisão do arquiteto da F5 (Pedido 4 da P01 no CONTRACT do runtime). O custo de resolver é conferido com CPU
    // 1× no teste seguinte, que serve de guarda de regressão.
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
    await close();
  }, 900_000);

  it('(d) resolução A FRIO com CPU 1× (o custo de resolver, sem as fatias da emulação): p95 ≤ 1 ms', async (t) => {
    if (!browser || !served) return t.skip();
    const { page, log, close } = await open();
    const coldMs: number[] = [];
    const swapMs: number[] = [];
    const walk = gen.order.slice(0, 400);
    let seen = -1;
    for (const id of walk) {
      const r = await stageAt(page, id, seen);
      seen = r.resolves;
      coldMs.push(...r.coldMs);
      if (r.swapMs !== null) swapMs.push(r.swapMs);
    }
    const summary = {
      slides: walk.length,
      cold: coldMs.length,
      coldMedian: quantile(coldMs, 0.5),
      coldP95: p95(coldMs),
      coldMax: Math.max(...coldMs),
      swapP95: p95(swapMs),
      controlP95: await controlP95(page, CONTROL_N),
    };
    console.log('[P01 e2e] (d) Edge Android 1× CPU:', JSON.stringify(summary));
    expect(summary.cold).toBeGreaterThan(walk.length * 0.9);
    expect(summary.coldP95).toBeLessThanOrEqual(1);
    expect(summary.swapP95).toBeLessThanOrEqual(1);
    expect(log.pageErrors).toEqual([]);
    await close();
  }, 600_000);

  it('texto de fala com 1,5× e 0,75× (Game.setTextScale): nenhuma caixa dialogue/speaker transborda, inclusive as falas longas', async (t) => {
    if (!browser || !served) return t.skip();
    const { page, close } = await open();
    const long = gen.slides.filter((s) => (s.line?.runs[0]?.text.length ?? 0) > 250).map((s) => s.id);
    const sample = [...long.slice(0, 15), ...gen.order.filter((_, i) => i % 67 === 3).slice(0, 15)];
    expect(long.length).toBeGreaterThan(10);
    const results: { id: string; scale: number; box: string; overflow: number; fontPx: number }[] = [];
    for (const scale of [1.5, 0.75, 1]) {
      await page.evaluate(
        (s) =>
          (window as unknown as { __vnbobo: { game(): { setTextScale(x: number): void } } }).__vnbobo
            .game()
            .setTextScale(s),
        scale,
      );
      for (const id of sample) {
        await stageAt(page, id);
        const m = await page.evaluate(() => {
          const out: { box: string; overflow: number; fontPx: number }[] = [];
          for (const box of document.querySelectorAll<HTMLElement>('.nv-slide .nv-o')) {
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
        for (const x of m) results.push({ id, scale, ...x });
      }
    }
    const worst = Math.max(...results.filter((r) => r.scale !== 1).map((r) => r.overflow));
    const bad = results.filter((r) => r.scale !== 1 && r.overflow > 1);
    console.log(
      '[P01 e2e] textScale:',
      JSON.stringify({ boxes: results.length, worstOverflowPt: worst, bad: bad.slice(0, 12) }),
    );
    expect(worst).toBeLessThanOrEqual(1);
    // a escala vale de verdade: fala curta ADV em 1,5× = 36 px (24 pt do modelo), em 0,75× = 18 px
    const adv = (scale: number): number[] =>
      results.filter((r) => r.scale === scale && r.box === 'layout:fala/2').map((r) => r.fontPx);
    expect(adv(1.5)).toContain(36);
    expect(adv(0.75)).toContain(18);
    expect(adv(1)).toContain(24);
    // as LONGAS encolheram para caber (e nunca abaixo do piso de 1/4)
    const shrunk = results.filter((r) => r.scale === 1.5 && r.box === 'layout:fala/2' && r.fontPx < 36);
    expect(shrunk.length).toBeGreaterThan(0);
    for (const r of shrunk) expect(r.fontPx).toBeGreaterThanOrEqual(36 * 0.25 - 0.5);
    await close();
  }, 600_000);
});
