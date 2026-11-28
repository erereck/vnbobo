/**
 * Medidas de DESEMPENHO do E14 — a tabela de EDITOR §6 — no BUILD DE PRODUÇÃO (`startEditor({ build: true })`),
 * sobre uma CÓPIA do SUB (2.473 slides), com o Edge em PRIMEIRO PLANO (`FOREGROUND_ARGS` — pedido 8 do E13: sem isso
 * o Windows põe o Edge do script em "modo de eficiência" e as medidas saem até 5× piores), tudo medido DENTRO da
 * página, MEDIANA de 3 execuções (cada uma num contexto novo do navegador) e a CARGA da máquina registrada antes e
 * depois de cada execução (outros agentes rodam em paralelo — as metas valem para máquina ociosa):
 *
 * 1. abrir o SUB no ep3: 1º slide no palco (meta < 2 s) e tudo carregado e verificado (meta < 6 s);
 * 2. miniaturas montadas com 2.473 slides (meta ≤ 30) e ROLAR a faixa do SUB inteira: p95 do quadro (meta ≤ 50 ms);
 * 3. Ctrl+D na faixa (keydown → store / palco / miniatura; metas palco < 150 ms, miniatura < 200 ms) e o desfazer;
 * 4. PageDown (keydown → palco; meta < 150 ms);
 * 5. Excluir 1 slide com o índice de referências aquecido depois de abrir (keydown → store; meta < 100 ms);
 * 6. memória com o SUB aberto (heap JS pela CDP + conjunto de trabalho dos processos do Edge; meta < 1,5 GB);
 * 7. Jogo › Verificar Jogo no SUB inteiro (clique → resultado, no Worker; meta do E13 < 3 s) — re-medida do E13;
 * 8. Salvar o SUB depois de editar 1 slide (keydown → gravado; meta do E02 < 300 ms) — re-medida do E02;
 * 9. a FAIXA a 1280 × 650 e 1366 × 768 com TODOS os controles reais — também as abas CONTEXTUAIS (Formato da Forma,
 *    Formato da Imagem, Reprodução): nenhuma rola e a Página Inicial mantém Área de Transferência, Slides, Fonte e
 *    Parágrafo abertos.
 *
 * Uso: `node packages/editor/e2e/E14-perf.ts [--runs 3] [--headed]`. Saída: `local/.cache/editor/E14/perf.json`.
 */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { E14_OUT, machineLoad, median, OPTIONAL_404, p95, Report, round1, st } from './E14-lib.ts';
import {
  copyLocalProject,
  FOREGROUND_ARGS,
  launchEdge,
  measureInPage,
  REPO_ROOT,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUNS = args.indexOf('--runs') >= 0 ? Number(args[args.indexOf('--runs') + 1]) : 3;
const report = new Report('perf');

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'))) {
  report.check(true, 'pulado: sem local/projects/subteste');
  report.write();
  process.exit(0);
}

/** Conjunto de trabalho (bytes) de PIDs pelo `tasklist` do Windows. */
function workingSet(pids: readonly number[]): number {
  let total = 0;
  for (const pid of pids) {
    try {
      const out = execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
      const m = /"([\d.,\s]+) K"/.exec(out);
      if (m) total += Number((m[1] as string).replace(/[^\d]/g, '')) * 1024;
    } catch {
      // processo saiu
    }
  }
  return total;
}

const HOME_KEEP_OPEN = ['clipboard', 'slides', 'font', 'paragraph'];

/** Largura de cada aba da faixa (rola?) e os grupos recolhidos. */
async function ribbonFits(
  page: Page,
): Promise<Record<string, { scroll: number; client: number; collapsed: string[] }>> {
  const out: Record<string, { scroll: number; client: number; collapsed: string[] }> = {};
  const tabs = page.locator('[data-testid="ribbon"] [role="tab"]');
  const n = await tabs.count();
  for (let i = 0; i < n; i++) {
    const text = (await tabs.nth(i).textContent()) ?? '';
    const half = text.slice(0, text.length / 2);
    const name = half + half === text ? half : text;
    await tabs.nth(i).click();
    await page.waitForTimeout(250);
    out[name] = await page.evaluate(() => {
      const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement;
      return {
        scroll: body.scrollWidth,
        client: body.clientWidth,
        collapsed: [...body.querySelectorAll<HTMLElement>(':scope > [data-collapsed="true"]')].map(
          (g) => g.dataset['group'] ?? '?',
        ),
      };
    });
  }
  await tabs.first().click();
  return out;
}

interface RunResult {
  loadBefore: number;
  loadAfter: number;
  firstSlideMs: number;
  openedMs: number;
  thumbnailsMounted: number;
  scrollFrames: { p95: number; max: number; frames: number };
  duplicate: { store: number; stage: number; thumb: number | null; undoMs: number };
  pageDown: { stageP95: number; storeP95: number };
  deleteMs: number;
  memory: { jsHeapMB: number; edgeWorkingSetMB: number };
  verify: { ms: number; status: unknown; engineMs: unknown; longTasks: number; worstFrame: number };
  save: { ms: number; ok: boolean };
  problems: string[];
}

async function oneRun(browser: Browser, base: string, r: number): Promise<RunResult> {
  const loadBefore = await machineLoad();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  // 1. abrir
  const t0 = Date.now();
  await page.goto(`${base}?project=local/subteste&chapter=ep3`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  const firstSlideMs = Date.now() - t0;
  const opened = await waitOpened(page);
  const openedMs = Date.now() - t0;
  if (!opened.ok) seen.push(`abertura: ${JSON.stringify(opened.errors)}`);
  await page.waitForTimeout(1500);
  // 2. miniaturas montadas + rolar a faixa inteira
  const thumbnailsMounted = await page.evaluate(
    () => document.querySelectorAll('[data-testid="thumbnails"] [role="option"]').length,
  );
  const scrollFrames = await page.evaluate(async () => {
    const el = document.querySelector<HTMLElement>('[data-testid="thumbnails"]')!;
    const start = el.scrollTop;
    el.scrollTop = 0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const frames: number[] = [];
    let last = performance.now();
    const step = Math.max(400, Math.round(el.scrollHeight / 600)); // ~600 quadros para a faixa inteira
    await new Promise<void>((done) => {
      const tick = (t: number): void => {
        frames.push(t - last);
        last = t;
        if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) return done();
        el.scrollTop += step;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    el.scrollTop = start;
    const s = frames.slice(2).sort((a, b) => a - b);
    return {
      p95: s[Math.ceil(s.length * 0.95) - 1] ?? 0,
      max: s[s.length - 1] ?? 0,
      frames: s.length,
    };
  });
  await page.waitForTimeout(800);
  // 3. Ctrl+D (+ desfazer)
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  const dup = await measureInPage(page, 'Control+d');
  await page.waitForTimeout(400);
  // Ctrl+Z: keydown → documento novo no store
  const undoP = page.evaluate(() => {
    const store = (
      window as unknown as {
        __vnboboEditor: { store: { getState(): { doc: unknown }; subscribe(f: () => void): () => void } };
      }
    ).__vnboboEditor.store;
    const before = store.getState().doc;
    let t0 = 0;
    window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
    return new Promise<number>((done) => {
      const un = store.subscribe(() => {
        if (store.getState().doc !== before && t0) {
          un();
          done(performance.now() - t0);
        }
      });
    });
  });
  await page.keyboard.press('Control+z');
  const undo = await undoP;
  await page.waitForTimeout(400);
  // 4. PageDown ×10
  const pd: { store: number; stage: number }[] = [];
  for (let i = 0; i < 10; i++) {
    const m = await measureInPage(page, 'PageDown');
    pd.push({ store: m.storeMs, stage: m.stageMs });
    await page.waitForTimeout(120);
  }
  // 5. Excluir 1 slide (índice de referências aquecido depois de abrir) + desfazer
  await page.waitForTimeout(1500);
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  const del = await measureInPage(page, 'Delete');
  await page.waitForTimeout(400);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  // 6. memória
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable').catch(() => undefined);
  await cdp.send('HeapProfiler.collectGarbage').catch(() => undefined);
  const metrics = (await cdp.send('Performance.getMetrics').catch(() => ({ metrics: [] }))) as {
    metrics: { name: string; value: number }[];
  };
  const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
  const browserCdp = await browser.newBrowserCDPSession();
  const info = (await browserCdp.send('SystemInfo.getProcessInfo').catch(() => ({ processInfo: [] }))) as {
    processInfo: { type: string; id: number }[];
  };
  const ws = workingSet(info.processInfo.map((p) => p.id));
  // 7. Verificar Jogo
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Jogo' }).first().click();
  await page.locator('button[data-command="game.verify"]').first().waitFor();
  const verify = await page.evaluate(async () => {
    type H = { __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } } };
    const long: number[] = [];
    const obs = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) long.push(e.duration);
    });
    obs.observe({ type: 'longtask' });
    const frames: number[] = [];
    let last = performance.now();
    let running = true;
    const loop = (t: number): void => {
      frames.push(t - last);
      last = t;
      if (running) requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    const t0 = performance.now();
    document.querySelector<HTMLButtonElement>('button[data-command="game.verify"]')!.click();
    const store = (window as unknown as H).__vnboboEditor.store;
    const v = await new Promise<Record<string, unknown>>((done) => {
      const check = (): void => {
        const x = store.getState().view.ext['verify'] as Record<string, unknown> | undefined;
        if (x && (x['status'] === 'done' || x['status'] === 'failed')) done(x);
        else setTimeout(check, 5);
      };
      check();
    });
    const ms = performance.now() - t0;
    running = false;
    obs.disconnect();
    return {
      ms,
      status: v['status'],
      engineMs: v['engineMs'],
      longTasks: long.length,
      worstFrame: Math.max(0, ...frames.slice(1)),
    };
  });
  // 8. Salvar depois de editar 1 slide (as Anotações do slide ativo: uma propriedade — num projeto "em migração" slide
  // novo/excluído pede Concluir migração, então a medida do E02 é a de uma correção de propriedade)
  await page
    .getByRole('tab', { name: 'Anotações' })
    .click()
    .catch(() => undefined);
  await page.getByLabel('Anotações', { exact: true }).click();
  await page.keyboard.type(' E14');
  await page.waitForTimeout(800);
  const save = await page.evaluate(async () => {
    type S = { isDirty(): boolean; view: { ext: Record<string, unknown> } };
    const store = (
      window as unknown as { __vnboboEditor: { store: { getState(): S; subscribe(f: () => void): () => void } } }
    ).__vnboboEditor.store;
    let t0 = 0;
    window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
    (window as unknown as { __e14save: Promise<number> }).__e14save = new Promise<number>((done) => {
      const check = (): void => {
        const s = store.getState();
        const io = s.view.ext['io'] as { saving?: boolean } | undefined;
        if (t0 && !s.isDirty() && !io?.saving) done(performance.now() - t0);
        else setTimeout(check, 2);
      };
      setTimeout(check, 0);
    });
    return true;
  });
  void save;
  await page.keyboard.press('Control+b');
  const saveMs = await Promise.race([
    page.evaluate(() => (window as unknown as { __e14save: Promise<number> }).__e14save),
    new Promise<number>((r) => setTimeout(() => r(-1), 60_000)),
  ]);
  if (r === 0) await page.screenshot({ path: join(E14_OUT, 'perf-sub-aberto.png') });
  const loadAfter = await machineLoad();
  const problems = seen.filter((p) => !OPTIONAL_404.test(p));
  await ctx.close();
  return {
    loadBefore,
    loadAfter,
    firstSlideMs,
    openedMs,
    thumbnailsMounted,
    scrollFrames: { p95: round1(scrollFrames.p95), max: round1(scrollFrames.max), frames: scrollFrames.frames },
    duplicate: {
      store: round1(dup.storeMs),
      stage: round1(dup.stageMs),
      thumb: dup.thumbMs === null ? null : round1(dup.thumbMs),
      undoMs: round1(undo),
    },
    pageDown: { storeP95: round1(p95(pd.map((x) => x.store))), stageP95: round1(p95(pd.map((x) => x.stage))) },
    deleteMs: round1(del.storeMs),
    memory: { jsHeapMB: Math.round(heap / 1048576), edgeWorkingSetMB: Math.round(ws / 1048576) },
    verify: {
      ms: Math.round(verify.ms),
      status: verify.status,
      engineMs: verify.engineMs,
      longTasks: verify.longTasks,
      worstFrame: round1(verify.worstFrame),
    },
    save: { ms: round1(saveMs), ok: saveMs >= 0 },
    problems,
  };
}

const copy = copyLocalProject('subteste');
const editor = await startEditor({ build: true, server: copy.server });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  const runs: RunResult[] = [];
  for (let r = 0; r < RUNS; r++) {
    const res = await oneRun(browser, editor.base, r);
    runs.push(res);
    console.log(`execução ${r + 1}: ${JSON.stringify(res)}`);
  }
  const med = (f: (x: RunResult) => number): number => round1(median(runs.map(f)));
  const summary = {
    load: runs.map((x) => `${x.loadBefore}→${x.loadAfter} %`),
    firstSlideMs: med((x) => x.firstSlideMs),
    openedMs: med((x) => x.openedMs),
    thumbnailsMounted: med((x) => x.thumbnailsMounted),
    scrollP95: med((x) => x.scrollFrames.p95),
    dupStore: med((x) => x.duplicate.store),
    dupStage: med((x) => x.duplicate.stage),
    dupThumb: med((x) => x.duplicate.thumb ?? 9999),
    undoMs: med((x) => x.duplicate.undoMs),
    pageDownStageP95: med((x) => x.pageDown.stageP95),
    deleteMs: med((x) => x.deleteMs),
    jsHeapMB: med((x) => x.memory.jsHeapMB),
    edgeWorkingSetMB: med((x) => x.memory.edgeWorkingSetMB),
    verifyMs: med((x) => x.verify.ms),
    saveMs: med((x) => x.save.ms),
  };
  report.set('runs', runs);
  report.set('median', summary);
  report.check(summary.firstSlideMs < 2000, `1: 1º slide no palco ${summary.firstSlideMs} ms (meta < 2 s)`);
  report.check(summary.openedMs < 6000, `1: tudo carregado e verificado ${summary.openedMs} ms (meta < 6 s)`);
  report.check(
    summary.thumbnailsMounted <= 30,
    `2: miniaturas montadas com 2.473 slides: ${summary.thumbnailsMounted} (meta ≤ 30)`,
  );
  report.check(
    summary.scrollP95 <= 50,
    `2: rolar a faixa do SUB inteira: p95 do quadro ${summary.scrollP95} ms (meta ≤ 50)`,
  );
  report.check(
    summary.dupStage < 150 && summary.dupThumb < 200,
    `3: Ctrl+D store/palco/miniatura ${summary.dupStore}/${summary.dupStage}/${summary.dupThumb} ms (metas palco < 150, miniatura < 200); desfazer ${summary.undoMs} ms (< 50)`,
  );
  report.check(summary.undoMs < 50, `3: Ctrl+Z ${summary.undoMs} ms (meta p95 < 50 ms)`);
  report.check(summary.pageDownStageP95 < 150, `4: PageDown → palco p95 ${summary.pageDownStageP95} ms (meta < 150)`);
  report.check(summary.deleteMs < 100, `5: Excluir 1 slide (índice aquecido) ${summary.deleteMs} ms (meta < 100)`);
  report.check(
    summary.edgeWorkingSetMB < 1536,
    `6: memória com o SUB aberto: heap JS ${summary.jsHeapMB} MB, Edge inteiro ${summary.edgeWorkingSetMB} MB (meta < 1,5 GB)`,
  );
  report.check(
    summary.verifyMs < 3000 && runs.every((x) => x.verify.status === 'done'),
    `7: Verificar Jogo no SUB ${summary.verifyMs} ms (meta < 3 s); quadro mais longo da página durante a verificação nos dados`,
  );
  report.check(
    summary.saveMs < 300 && runs.every((x) => x.save.ok),
    `8: Salvar o SUB depois de editar as Anotações de 1 slide ${summary.saveMs} ms (meta < 300)`,
  );
  const problems = runs.flatMap((x) => x.problems);
  report.check(problems.length === 0, '0 erros de console/HTTP nas medidas', problems.slice(0, 6));

  // 9. a faixa com TODOS os controles reais, inclusive as abas contextuais
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${editor.base}?project=local/subteste&chapter=ep3`);
  await waitOpened(page);
  // um slide com forma de texto, imagem e áudio? Basta selecionar cada tipo onde houver
  const pick = await st<Record<string, string | null>>(
    page,
    `(s) => {
      const out = { shape: null, image: null, audio: null };
      for (const c of s.doc.project.chapters) for (const x of c.sections) for (const id of x.slides) {
        const sl = s.doc.slides[id]; if (!sl) continue;
        for (const o of sl.objects) {
          if (!out.shape && o.kind === 'shape' && !o.hidden) out.shape = id + '|' + o.id;
          if (!out.image && o.kind === 'image' && !o.hidden) out.image = id + '|' + o.id;
          if (!out.audio && o.kind === 'media' && o.media?.type === 'audio') out.audio = id + '|' + o.id;
        }
      }
      return out;
    }`,
  );
  const ribbon: Record<string, unknown> = {};
  const overflow: string[] = [];
  const closedHome: string[] = [];
  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const kind of ['shape', 'image', 'audio'] as const) {
      const v = pick[kind];
      if (!v) continue;
      const [slide, obj] = v.split('|') as [string, string];
      await st(
        page,
        '(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: [a.obj] }); s.setView({ focus: "canvas" }); }',
        {
          slide,
          obj,
        },
      );
      await page.waitForTimeout(400);
      const fits = await ribbonFits(page);
      ribbon[`${w}-${kind}`] = fits;
      for (const [tab, o] of Object.entries(fits))
        if (o.scroll > o.client + 1) overflow.push(`${tab} a ${w} px (${o.scroll} > ${o.client})`);
      const home = fits['Página Inicial'];
      for (const g of home?.collapsed.filter((x) => HOME_KEEP_OPEN.includes(x)) ?? []) closedHome.push(`${w}: ${g}`);
      await page.screenshot({ path: join(E14_OUT, `perf-faixa-${w}-${kind}.png`) });
    }
  }
  report.set('ribbon', ribbon);
  report.check(
    overflow.length === 0,
    `9: a 1280 × 650 e 1366 × 768 nenhuma aba rola — com forma, imagem e áudio selecionados (abas contextuais incluídas)`,
    overflow,
  );
  report.check(
    closedHome.length === 0,
    '9: a Página Inicial mantém Área de Transferência, Slides, Fonte e Parágrafo',
    closedHome,
  );
  await ctx.close();
} catch (err) {
  report.check(false, `erro nas medidas: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  copy.cleanup();
}
const out = report.write();
console.log(`\nE14 desempenho: ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
