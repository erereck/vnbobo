// @vitest-environment node
/**
 * Playthrough REAL (T10): o SUB TESTE() importado (`local/projects/subteste`, privado) servido
 * localmente com as variantes de imagem do build, jogado no Edge como um celular Android
 * (800×360 paisagem, toque, CPU 4× mais lenta), do "Toque para jogar" → launcher → início do
 * ep3 → quebra-cabeças do PC (senha, teclado, labirinto) → fim do ep3 → de volta ao launcher.
 * Registra erros de console, travas, tempo por troca de slide e memória; grava o relatório
 * (só IDs e números) em `local/.cache/t10/`.
 *
 * Sempre que `local/` existir (e o Edge estiver instalado): `?still=` < 2 s numa amostra de slides
 * reais e 100 trocas de slides reais sem vazamento (~1 min).
 * O playthrough é longo (minutos): roda só com `VNBOBO_E2E_REAL=1`.
 *   VNBOBO_E2E_REAL=1 npx vitest run --project player test/e2e-real.test.ts
 * Opções: `VNBOBO_E2E_CPU` (padrão 4), `VNBOBO_E2E_IMAGES` (`variant` | `raw`).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Project, SectionFile } from '@vnbobo/format';
import { buildFlowGraph } from '@vnbobo/verify';
import type { Browser } from 'playwright-core';
import { afterAll, describe, expect, it } from 'vitest';
import { FlowBot } from './support/bot.ts';
import {
  REPO_ROOT,
  androidContext,
  buildPlayerOnce,
  currentSlide,
  launchEdge,
  leakMetrics,
  mediaSamples,
  tapObject,
  tapSelector,
  trackMedia,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
  type MediaSample,
} from './support/edge.ts';
import { serveProject, type Served } from './support/serve.ts';

const PROJECT_DIR = resolve(REPO_ROOT, 'local/projects/subteste');
const OUT_DIR = resolve(REPO_ROOT, 'local/.cache/t10');
const HAS_LOCAL = existsSync(join(PROJECT_DIR, 'project.json'));
const ENABLED = process.env['VNBOBO_E2E_REAL'] === '1' && HAS_LOCAL;

let browser: Browser | null = null;
let served: Served | null = null;
// 120 s: com a máquina carregada o `browser.close()` passou de 60 s depois do playthrough longo (P02, W9 — o teste
// passou e o gancho estourou)
afterAll(async () => {
  await browser?.close();
  await served?.close();
}, 120_000);

function pct(xs: number[], p: number): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number;
}

async function setup(): Promise<{ browser: Browser; served: Served } | null> {
  browser ??= await launchEdge();
  if (!browser) return null;
  if (!served) {
    const playerDir = await buildPlayerOnce();
    const images = process.env['VNBOBO_E2E_IMAGES'] === 'raw' ? 'raw' : 'variant';
    served = await serveProject({
      projectDir: PROJECT_DIR,
      playerDir,
      images,
      cacheDir: resolve(REPO_ROOT, 'local/.cache/assets'),
    });
  }
  return { browser, served };
}

describe.skipIf(!HAS_LOCAL)('slides reais do ep3 no Edge (amostra; Android emulado)', () => {
  it('?still= resolve ready em < 2 s por slide (página nova, navegador a frio)', async (t) => {
    const env = await setup();
    if (!env) return t.skip();
    const project = JSON.parse(readFileSync(join(PROJECT_DIR, 'project.json'), 'utf8')) as Project;
    const ep3 = project.chapters.find((c) => c.id === 'ep3')?.sections.flatMap((s) => s.slides) ?? [];
    const sample = [...new Set([...ep3.filter((_, i) => i % 17 === 0), 'ep3.s2730', 'ep3.s2880', 'ep3.s2229'])];
    // Mede o PLAYER, não o servidor de teste: no site publicado as variantes de imagem são arquivos
    // prontos; aqui elas saem do sharp no 1º pedido (o 1º slide pesado chegava a ~2 s só de espera
    // do servidor — revisão adversarial). O servidor é aquecido antes; o navegador começa a frio
    // (contexto novo, cache HTTP vazio). Uma 2ª passada no MESMO contexto (cache HTTP cheio) é só
    // informativa.
    const warmed = await env.served.warm(sample);
    const ctx = await androidContext(env.browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    const pass = async (): Promise<Record<string, number>> => {
      const times: Record<string, number> = {};
      for (const id of sample) {
        await page.goto(`${env.served.url}?still=${id}&mode=static`);
        await waitReady(page);
        times[id] = Math.round(await page.evaluate(() => performance.now()));
      }
      return times;
    };
    const cold = await pass();
    const warm = await pass();
    const summary = (times: Record<string, number>): object => {
      const all = Object.values(times);
      return { n: all.length, median: pct(all, 50), max: Math.max(...all) };
    };
    console.log(
      '[T10] ?still= ep3 (ms da navegação até ready):',
      JSON.stringify({ variantsWarmed: warmed, cold: summary(cold), httpCached: summary(warm), times: cold }),
    );
    // W13 onda 1 (Pedido 8 da L02): com a máquina disputada um slide isolado passa de 2 s (cada vez um diferente, nos
    // dois players — antes 1/12 e depois 2/12 passadas). O critério continua "CADA slide < 2 s a frio": o que estourou
    // é medido de novo UMA vez, num contexto NOVO (cache vazio — mais frio que a passada, onde fontes e imagens comuns
    // já estão no cache), e vale a melhor das duas medidas a frio
    const slow = Object.entries(cold)
      .filter(([, ms]) => ms >= 2000)
      .map(([id]) => id);
    const retried: Record<string, number> = {};
    if (slow.length) {
      const again = await androidContext(env.browser);
      const p2 = await again.newPage();
      for (const id of slow) {
        await p2.goto(`${env.served.url}?still=${id}&mode=static`);
        await waitReady(p2);
        retried[id] = Math.round(await p2.evaluate(() => performance.now()));
      }
      await again.close();
      console.log('[T10] ?still= medido de novo (contexto novo):', JSON.stringify(retried));
    }
    for (const [id, ms] of Object.entries(cold)) expect(Math.min(ms, retried[id] ?? ms), id).toBeLessThan(2000);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 300_000);

  it('100 trocas entre slides reais sem vazar listeners, nós nem memória', async (t) => {
    const env = await setup();
    if (!env) return t.skip();
    const project = JSON.parse(readFileSync(join(PROJECT_DIR, 'project.json'), 'utf8')) as Project;
    const ep3 = project.chapters.find((c) => c.id === 'ep3')?.sections.flatMap((s) => s.slides) ?? [];
    // 10 slides: fala, auto, Morph e o PC (muitos destinos de pré-carga)
    const cycle = [...ep3.slice(10, 16), 'ep3.s2730', 'ep3.s2743', 'ep3.s2752', 'ep3.s2733'];
    const ctx = await androidContext(env.browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    await page.goto(`${env.served.url}?slide=${cycle[0]}&seed=leak`);
    await waitReady(page);
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitSlide(page, cycle[0] as string, 30_000);
    const cdp = await ctx.newCDPSession(page);
    const go = async (n: number): Promise<void> => {
      for (let i = 1; i <= n; i++)
        await page.evaluate((id) => window.__vnbobo?.goto(id), cycle[i % cycle.length] as string);
    };
    await go(20);
    await page.waitForTimeout(3000);
    const before = await leakMetrics(page, cdp);
    await go(100);
    await page.waitForTimeout(3000);
    const after = await leakMetrics(page, cdp);
    console.log('[T10] vazamento ep3 (antes → depois de 100 trocas):', JSON.stringify({ before, after }));
    expect(await currentSlide(page)).toBe(cycle[0]);
    expect(after.listeners).toBeLessThanOrEqual(before.listeners + 2);
    expect(after.windowListeners).toBe(before.windowListeners);
    expect(after.documentListeners).toBe(before.documentListeners);
    expect(after.nodes).toBeLessThanOrEqual(before.nodes + 30);
    expect(after.heapMB).toBeLessThan(before.heapMB + 4);
    expect(log.pageErrors).toEqual([]);
    await ctx.close();
  }, 300_000);

  it('carry real (política de autoplay de verdade): a mídia com playAcrossSlides do 1º capítulo continua nos slides seguintes', async (t) => {
    const env = await setup();
    if (!env) return t.skip();
    const project = JSON.parse(readFileSync(join(PROJECT_DIR, 'project.json'), 'utf8')) as Project;
    // achada pelos DADOS (sem nome fixo): 1ª mídia "toca entre slides" do capítulo inicial
    const first = project.chapters.find((c) => c.sections.some((s) => s.slides.includes(project.start)));
    let found: { slide: string; asset: string; n: number } | null = null;
    for (const sec of first?.sections ?? []) {
      const sf = JSON.parse(readFileSync(join(PROJECT_DIR, sec.file), 'utf8')) as SectionFile;
      for (const s of sf.slides)
        for (const o of s.objects)
          if (!found && o.kind === 'media' && (o.media.playAcrossSlides ?? 1) > 2 && !s.hidden)
            found = { slide: s.id, asset: o.media.asset, n: o.media.playAcrossSlides ?? 1 };
    }
    if (!found) return t.skip();
    const target = found;
    const real = await launchEdge({ realAutoplay: true });
    if (!real) return t.skip();
    try {
      const ctx = await androidContext(real);
      const page = await ctx.newPage();
      await trackMedia(page);
      const log = watchPage(page);
      await page.goto(`${env.served.url}?slide=${target.slide}&seed=carry`);
      await waitReady(page);
      await tapSelector(page, '[data-nv-action="tap-to-play"]');
      await waitSlide(page, target.slide, 30_000);
      const file = env.served.manifest.media[target.asset]?.file ?? target.asset;
      // espera a mídia começar (timeline/onEnter do slide de origem)
      let idx = -1;
      for (let k = 0; k < 60 && idx < 0; k++) {
        idx = (await mediaSamples(page)).find((m) => m.src.endsWith(file) && !m.paused)?.i ?? -1;
        if (idx < 0) await page.waitForTimeout(250);
      }
      expect(idx, 'a mídia carry começou a tocar').toBeGreaterThanOrEqual(0);
      // sai do slide de origem (auto-avanço do próprio slide, ou o próximo da seção)
      const order = first?.sections.flatMap((s) => s.slides) ?? [];
      const next = order[order.indexOf(target.slide) + 1] as string;
      if ((await currentSlide(page)) === target.slide) await page.evaluate((id) => window.__vnbobo?.goto(id), next);
      await page.waitForFunction((id) => window.__vnbobo?.slide() !== id, target.slide, { timeout: 15_000 });
      const a = (await mediaSamples(page))[idx] as MediaSample;
      await page.waitForTimeout(1200);
      const b = (await mediaSamples(page))[idx] as MediaSample;
      console.log(
        '[T10] carry real:',
        JSON.stringify({ from: target.slide, n: target.n, now: await currentSlide(page), a, b }),
      );
      expect(b.paused).toBe(false);
      expect(b.connected).toBe(true);
      expect(b.inCarry).toBe(true);
      expect(b.t).toBeGreaterThan(a.t + 0.5);
      expect(log.pageErrors).toEqual([]);
      await ctx.close();
    } finally {
      await real.close();
    }
  }, 120_000);
});

describe.skipIf(!ENABLED)('playthrough real do ep3 (Edge, Android emulado)', () => {
  it('do launcher ao fim do ep3 com toques de verdade', async () => {
    const env = await setup();
    if (!env) throw new Error('Edge não encontrado');
    const { browser, served } = env;
    const project = JSON.parse(readFileSync(join(PROJECT_DIR, 'project.json'), 'utf8')) as Project;
    const sections = project.chapters.flatMap((c) =>
      c.sections.map((s) => JSON.parse(readFileSync(join(PROJECT_DIR, s.file), 'utf8')) as SectionFile),
    );
    const graph = buildFlowGraph(project, sections, { moduleOutcomes: 'win' });
    const images = process.env['VNBOBO_E2E_IMAGES'] === 'raw' ? 'raw' : 'variant';
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const log = watchPage(page);
    const cdp = await ctx.newCDPSession(page);
    const cpu = Number(process.env['VNBOBO_E2E_CPU'] ?? 4);
    if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
    const t0 = Date.now();
    await page.goto(`${served.url}?seed=ep3-bot`);
    await waitReady(page);
    const bootMs = Date.now() - t0;
    await tapSelector(page, '[data-nv-action="tap-to-play"]');
    await waitScreen(page, 'title');
    await tapSelector(page, '[data-nv-action="new-game"]');
    await waitSlide(page, project.start, 30_000);
    const bot = new FlowBot(page, graph, sections, { stepTimeoutMs: 25_000 });
    const memStart = await leakMetrics(page, cdp);
    // launcher → início do ep3
    expect(await bot.goTo((e) => e.to === 'ep3.s2680', 'ep3.s2680', cdp)).toBe(true);
    const ep3Start = bot.report.steps.length;
    // pausa no meio da fala: o slide de pausa do capítulo por cima; Continuar não reinicia
    expect(await bot.goTo((e) => e.to === 'ep3.s2611', 'ep3.s2611', cdp)).toBe(true);
    await page.waitForTimeout(200);
    await tapSelector(page, '.nvp-pausebtn');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.view?.slide.id === 'ep3.s2229', undefined, {
      timeout: 15_000,
    });
    const pausedOk = await page.evaluate(() => window.__vnbobo?.game?.()?.paused === true);
    await page.waitForTimeout(300);
    await tapObject(page, 'ep3.s2229/59');
    await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === false, undefined, { timeout: 10_000 });
    const afterPause = await currentSlide(page);
    // o PC do ep3: teclado numérico, palavra-senha, labirinto (tocando o alvo), e a senha final
    const detours = ['ep3.s2753', 'ep3.s2758', 'ep3.s2746'];
    const detourResult: Record<string, boolean> = {};
    for (const d of detours) detourResult[d] = await bot.goTo((e) => e.to === d, d, cdp);
    expect(await bot.goTo((e) => e.to === 'ep3.s2880', 'ep3.s2880', cdp)).toBe(true);
    // fim: concluir capítulo + salvar, depois "voltar" (endShow → quem abriu o capítulo)
    await page.waitForTimeout(800);
    await tapObject(page, 'ep3.s2880/26');
    // P02 (W9): a ação `save` do botão abre a tela "Salvar" (os slots) POR CIMA do slide — antes este passo tocava o
    // "voltar" (endShow) por baixo dela e nada acontecia (o vermelho do `endShow` que a P01 e a I01 acharam). O jogador
    // escolhe o slot; a tela fecha e o jogo segue no slide.
    await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'visible', timeout: 15_000 });
    await tapSelector(page, '[data-nv-action="slot-1"]');
    await page.waitForFunction(() => !document.querySelector('.nvp-slots-screen'), undefined, { timeout: 15_000 });
    await page.waitForTimeout(800);
    expect(await bot.goTo((e) => e.from === 'ep3.s2880' && e.to === 'endShow', 'endShow', cdp)).toBe(true);
    await page.waitForFunction(() => window.__vnbobo?.slide()?.startsWith('menu.') === true, undefined, {
      timeout: 30_000,
    });
    const endSlide = await currentSlide(page);
    await page.waitForTimeout(2500);
    const memEnd = await leakMetrics(page, cdp);
    const timings = (await page.evaluate(() => window.__vnbobo?.timings?.() ?? [])) ?? [];
    const novErrors = await page.evaluate(() => window.__vnbobo?.errors() ?? []);
    const profile = await page.evaluate(
      () =>
        new Promise<unknown>((res) => {
          const r = indexedDB.open('novelo');
          r.onsuccess = () => {
            const g = r.result.transaction('kv').objectStore('kv').get('novelo:subteste:profile');
            g.onsuccess = () => res(g.result);
          };
        }),
    );
    const totalMs = Date.now() - t0;
    const ep3Timings = timings.filter((x) => x.slide.startsWith('ep3.'));
    const total = ep3Timings.map((x) => x.timing.totalMs);
    const noTransition = ep3Timings.map((x) => x.timing.totalMs - x.timing.transitionMs);
    const steps = bot.report.steps.slice(ep3Start);
    const visitedEp3 = new Set(bot.report.visited.filter((s) => s.startsWith('ep3.')));
    const summary = {
      date: new Date().toISOString(),
      cpuThrottle: cpu,
      images,
      viewport: '800x360 paisagem, isMobile, hasTouch',
      bootToTapScreenMs: bootMs,
      wallClockMs: totalMs,
      steps: bot.report.steps.length,
      stepsEp3: steps.length,
      uniqueEp3SlidesVisited: visitedEp3.size,
      ep3Slides: project.chapters.find((c) => c.id === 'ep3')?.sections.reduce((n, s) => n + s.slides.length, 0),
      stalls: bot.report.stalls,
      forced: bot.report.steps.filter((s) => s.forced).length,
      detours: detourResult,
      pause: { overlayOpened: pausedOk, slideAfterResume: afterPause },
      end: endSlide,
      slideChangeTotalMs: {
        n: total.length,
        median: pct(total, 50),
        p90: pct(total, 90),
        p99: pct(total, 99),
        max: Math.max(...total),
      },
      slideChangeWithoutTransitionMs: {
        median: pct(noTransition, 50),
        p90: pct(noTransition, 90),
        max: Math.max(...noTransition),
      },
      fetchMs: {
        p90: pct(
          ep3Timings.map((x) => x.timing.fetchMs),
          90,
        ),
        max: Math.max(...ep3Timings.map((x) => x.timing.fetchMs)),
      },
      mountMs: {
        median: pct(
          ep3Timings.map((x) => x.timing.mountMs),
          50,
        ),
        p90: pct(
          ep3Timings.map((x) => x.timing.mountMs),
          90,
        ),
        max: Math.max(...ep3Timings.map((x) => x.timing.mountMs)),
      },
      readyMs: {
        median: pct(
          ep3Timings.map((x) => x.timing.readyMs),
          50,
        ),
        p90: pct(
          ep3Timings.map((x) => x.timing.readyMs),
          90,
        ),
        max: Math.max(...ep3Timings.map((x) => x.timing.readyMs)),
      },
      worstSlides: [...ep3Timings].sort((a, b) => b.timing.totalMs - a.timing.totalMs).slice(0, 8),
      gestureToNextSlideMs: {
        median: pct(
          steps.map((s) => s.ms),
          50,
        ),
        p90: pct(
          steps.map((s) => s.ms),
          90,
        ),
        max: Math.max(...steps.map((s) => s.ms)),
      },
      console: {
        errors: log.console.filter((c) => c.type === 'error'),
        warnings: log.console.filter((c) => c.type === 'warning').length,
      },
      pageErrors: log.pageErrors,
      failedRequests: log.failedRequests,
      vnboboErrors: novErrors,
      memory: { start: memStart, end: memEnd, samples: bot.report.memory },
      profileCompleted: (profile as { completedChapters?: string[] } | undefined)?.completedChapters ?? null,
      server: {
        requests: served.stats.requests,
        MB: +(served.stats.bytes / 1048576).toFixed(1),
        byKind: served.stats.byKind,
        errors: served.stats.errors,
      },
      notes: bot.report.notes,
    };
    mkdirSync(OUT_DIR, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    writeFileSync(
      join(OUT_DIR, `ep3-playthrough-${stamp}.json`),
      JSON.stringify({ summary, steps: bot.report.steps, timings }, null, 1),
    );
    console.log('[T10] playthrough ep3:', JSON.stringify(summary, null, 1));
    expect(log.pageErrors).toEqual([]);
    expect(summary.console.errors).toEqual([]);
    expect(bot.report.stalls).toEqual([]);
    expect(pausedOk).toBe(true);
    expect(endSlide?.startsWith('menu.')).toBe(true);
    await ctx.close();
  }, 1_800_000);
});
