/**
 * Cenário do E04 (miniaturas, seções e Localizar) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO e
 * uma CÓPIA do SUB inteiro (2.473 slides, 4 capítulos — `e2e/support.ts`):
 *
 * 1. **Rolar a faixa de miniaturas do início ao fim** (3 execuções, página nova em cada): a rolagem
 *    anda 120 px por quadro (≈ uma volta da roda por quadro) e, DENTRO da página, mede o intervalo
 *    entre quadros (rAF), as Long Tasks e quantas miniaturas estão MONTADAS (render no DOM) a cada
 *    quadro. Critério: p95 de quadro ≤ 50 ms (mediana das 3) e ≤ 30 montadas. Também um "salto"
 *    (arrastar a barra de rolagem: 3.000 px por quadro) e a Classificação de Slides (grade).
 * 2. **Arrastar 10 slides de uma seção para outra** com o mouse de verdade (clique + Shift+clique,
 *    arrastar até a borda de baixo — rolagem automática — e soltar no cabeçalho da seção de
 *    destino): ordem certa, ocultos da seção (`Section.hidden`) sincronizados, UMA entrada na
 *    história, Ctrl+Z devolve a ordem; quadros durante o arrasto.
 *    2b. Esc no meio do arrasto + soltar fora da faixa: nada muda e o clique seguinte seleciona.
 *    2c. Ctrl+↓ num slide cujo vizinho de baixo tem "Slide anterior" explícito: a barra mostra o
 *    aviso com o botão "Fixar destino antigo"; clicar converte o link em `goto`; 2× Ctrl+Z devolve.
 * 3. **F2 = Renomear Slide** (o nome aparece embaixo da miniatura; Ctrl+Z desfaz).
 * 4. **SlidePicker** (Excluir e Redirecionar… pelo menu de contexto da miniatura) e **Localizar**
 *    (Ctrl+L): tempo da busca DENTRO da página (`data-ms` do status) com o índice quente e com o
 *    índice FRIO (o mesmo projeto reaberto como cópia nova: nada memoizado). Metas: < 100 ms
 *    quente, < 200 ms frio. Cancelar a janela não muda o documento.
 *    **"ep2 #705"** (posição no .pptm) acha o mesmo slide depois de inserir 3 slides antes dele
 *    (Ctrl+M) — e o número mostrado anda 3.
 *    4c. Acento: "voce" × "você" × "voce" com "Ignorar acentos" (o padrão respeita o acento).
 *    4d. Delete num slide com links (inclusive do vizinho de baixo): a frase da barra conta os que
 *    foram ao slide que ficou no lugar e os que foram ao anterior — conferido contra o documento.
 *    4e. Classificação de Slides pelo BOTÃO da faixa: foco na grade (→ anda), menus de contexto
 *    (célula fora da seleção, cabeçalho de seção, Shift+F10) e Arquivo › Voltar (a grade continua).
 *    4f. Classificação ROLADA (ativo no fundo de uma grade longa): F2 + Esc, F2 → nome → Enter e
 *    Excluir e Redirecionar… › Cancelar não deixam a grade em branco (itens à vista > 0, o ativo à
 *    vista, a mesma posição depois do F2 + Esc, foco na grade); Shift+F10/tecla Menu abrem o menu
 *    junto do slide ATIVO, na grade e na faixa.
 * 5. **Toque** (Android emulado 800 × 360, deitado): deslizar o dedo na faixa rola sem reordenar;
 *    tocar numa miniatura seleciona.
 * 6. Nenhum erro de console/HTTP; nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/E04-scroll-drag.ts [--headed] [--dev] [--runs 3] [--functional]`
 * Saída: `local/.cache/editor/E04/` (prints + `E04.json`; `--functional` = 1 execução sem as medidas de
 * rolagem, em `E04-functional.json`). Sem `local/` = pulado (dados reais).
 */
import { existsSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const RUNS = args.includes('--functional') ? 1 : runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
const dev = args.includes('--dev');
/** Só a parte funcional (sem as medidas de rolagem) — para depurar o roteiro. */
const functional = args.includes('--functional');
const outDir = outDirFor('E04');
const SCROLL_STEP = 120;
const JUMP_STEP = 3000;

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'))) {
  console.log('[E04] sem local/projects/subteste: cenário pulado (usa dados reais).');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

interface Section {
  id: string;
  title: string;
  slides: string[];
  hidden?: string[];
}
interface Chapter {
  id: string;
  title: string;
  sections: Section[];
}
interface StoreState {
  doc: { project: { chapters: Chapter[] }; slides: Record<string, { hidden?: boolean; name?: string }> } | null;
  selection: { slide: string | null; slides: string[] };
  history: { past: unknown[] };
  messages: { text: string; action?: { label: string } }[];
  view: { ext: Record<string, unknown> };
  select(sel: { slide?: string; slides?: string[]; objects?: string[] }): void;
  setView(v: Record<string, unknown>): void;
  open(doc: unknown): number;
}
type Hooked = Window & { __vnboboEditor: { store: { getState(): StoreState } } };

/** Carga da CPU da máquina (%), amostrada em 1 s (outros agentes rodam em paralelo). */
async function machineLoad(): Promise<number> {
  const a = cpus().map((c) => c.times);
  await new Promise((r) => setTimeout(r, 1000));
  const b = cpus().map((c) => c.times);
  let idle = 0;
  let total = 0;
  b.forEach((t, i) => {
    const s = a[i] as typeof t;
    const sum = (x: typeof t): number => x.user + x.nice + x.sys + x.idle + x.irq;
    idle += t.idle - s.idle;
    total += sum(t) - sum(s);
  });
  return Math.round((1 - idle / total) * 100);
}

const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] ?? NaN;
};
const median = (xs: number[]): number => pct(xs, 50);
const round = (x: number): number => Math.round(x * 10) / 10;

interface ScrollStats {
  frames: number;
  p50: number;
  p95: number;
  p99: number;
  max: number;
  over50: number;
  longTasks: number;
  longestTask: number;
  longTaskTotal: number;
  /** Miniaturas MONTADAS (render no DOM) no pior quadro / hospedeiros (linhas) no pior quadro. */
  maxMounted: number;
  maxHosts: number;
  /** Montadas depois de assentar no fim (as linhas visíveis desenhadas). */
  endMounted: number;
  endHosts: number;
  ms: number;
  distancePx: number;
}

/**
 * Rola `selector` do topo ao fim, `step` px por quadro, medindo DENTRO da página: intervalo entre
 * quadros (rAF), Long Tasks e miniaturas montadas por quadro; depois espera as do fim montarem.
 */
function scrollThrough(page: Page, selector: string, step: number): Promise<ScrollStats> {
  return page.evaluate(
    async ({ selector, step }) => {
      const pane = document.querySelector<HTMLElement>(selector);
      if (!pane) throw new Error(`sem ${selector}`);
      const mounted = (): number => pane.querySelectorAll('.nv-slide').length;
      const hosts = (): number => pane.querySelectorAll('[data-thumb]').length;
      pane.scrollTop = 0;
      await new Promise((r) => setTimeout(r, 1500));
      const longs: number[] = [];
      let t0 = performance.now();
      const obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.startTime >= t0) longs.push(e.duration);
      });
      try {
        obs.observe({ type: 'longtask', buffered: false });
      } catch {
        /* sem Long Tasks */
      }
      const frames: number[] = [];
      let maxMounted = 0;
      let maxHosts = 0;
      const start = pane.scrollTop;
      t0 = performance.now();
      await new Promise<void>((done) => {
        let last = t0;
        const tick = (t: number): void => {
          frames.push(t - last);
          last = t;
          maxMounted = Math.max(maxMounted, mounted());
          maxHosts = Math.max(maxHosts, hosts());
          if (pane.scrollTop + pane.clientHeight >= pane.scrollHeight - 1) return done();
          pane.scrollTop = pane.scrollTop + step;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const ms = performance.now() - t0;
      const distancePx = pane.scrollTop - start;
      // assentar: a fila monta as miniaturas visíveis do fim (até 5 s)
      const settle = performance.now();
      while (performance.now() - settle < 5000) {
        await new Promise((r) => requestAnimationFrame(r));
        maxMounted = Math.max(maxMounted, mounted());
        if (mounted() >= hosts() && hosts() > 0) break;
      }
      await new Promise((r) => setTimeout(r, 100));
      obs.disconnect();
      const sorted = [...frames].sort((a, b) => a - b);
      const q = (p: number): number => sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? NaN;
      return {
        frames: frames.length,
        p50: q(0.5),
        p95: q(0.95),
        p99: q(0.99),
        max: sorted[sorted.length - 1] ?? NaN,
        over50: frames.filter((f) => f > 50).length,
        longTasks: longs.length,
        longestTask: Math.max(0, ...longs),
        longTaskTotal: longs.reduce((a, b) => a + b, 0),
        maxMounted,
        maxHosts,
        endMounted: mounted(),
        endHosts: hosts(),
        ms,
        distancePx,
      };
    },
    { selector, step },
  );
}

const roundStats = (s: ScrollStats): ScrollStats =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, round(v)])) as unknown as ScrollStats;

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    return {
      selection: s.selection,
      entries: s.history.past.length,
      messages: s.messages.map((m) => ({ text: m.text, action: m.action?.label ?? null })),
    };
  });

const chapters = (page: Page): Promise<Chapter[]> =>
  page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().doc!.project.chapters);

const row = (id: string): string => `[data-testid="thumbnails"] [data-slide="${id}"]`;

/** Caixa da linha de miniatura INTEIRA dentro da faixa (ou null). */
async function visibleBox(page: Page, selector: string, margin = 0) {
  return page.evaluate(
    ({ selector, margin }) => {
      const pane = document.querySelector<HTMLElement>('[data-testid="thumbnails"]');
      const el = document.querySelector<HTMLElement>(selector);
      if (!pane || !el) return null;
      const p = pane.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      if (r.top < p.top + margin || r.bottom > p.bottom - margin) return null;
      return { x: r.x, y: r.y, width: r.width, height: r.height, paneTop: p.top, paneBottom: p.bottom, paneX: p.x };
    },
    { selector, margin },
  );
}

/**
 * Rola a faixa (roda do mouse) até a linha aparecer inteira; devolve a caixa. A direção vem da
 * posição da linha (acima/abaixo); sem a linha no DOM (virtualizada), `absent` decide.
 */
async function wheelTo(page: Page, selector: string, absent: 1 | -1 = 1) {
  const pane = await page.locator('[data-testid="thumbnails"]').boundingBox();
  if (!pane) throw new Error('faixa de miniaturas fora da tela');
  await page.mouse.move(pane.x + pane.width / 2, pane.y + pane.height / 2);
  for (let i = 0; i < 120; i++) {
    const box = await visibleBox(page, selector, 4);
    if (box) return box;
    const where = await page.evaluate((sel) => {
      const p = document.querySelector('[data-testid="thumbnails"]')?.getBoundingClientRect();
      const r = document.querySelector(sel)?.getBoundingClientRect();
      if (!p || !r) return 0;
      return r.top < p.top + 4 ? -1 : 1;
    }, selector);
    await page.mouse.wheel(0, (where || absent) * 120);
    await page.waitForTimeout(60);
  }
  await page.screenshot({ path: join(outDir, 'wheel-failed.png') });
  throw new Error(`a linha ${selector} não apareceu rolando a faixa`);
}

/** Total de ocorrências no status do Localizar ("12 ocorrências em 3 slides"; "Nenhuma…" = 0). */
const countOf = (status: string): number => Number(/^(\d+) ocorrências?/.exec(status)?.[1] ?? 0);

/** Tempo (`data-ms`) do status depois de digitar `query` na caixa (limpa antes). */
async function searchMs(
  page: Page,
  input: string,
  status: string,
  query: string,
): Promise<{ ms: number; text: string }> {
  await page.fill(input, '');
  await page.waitForFunction((sel) => !document.querySelector(sel)?.hasAttribute('data-ms'), status, {
    timeout: 10_000,
  });
  await page.fill(input, query);
  await page.waitForFunction((sel) => document.querySelector(sel)?.hasAttribute('data-ms'), status, {
    timeout: 15_000,
  });
  return page.$eval(status, (el) => ({ ms: Number(el.getAttribute('data-ms')), text: el.textContent ?? '' }));
}

/**
 * Reabre o MESMO projeto como uma cópia nova (`structuredClone` + congelado, como o documento do
 * editor): nada do índice de texto memoizado vale — a próxima busca paga o índice FRIO. Devolve o
 * `data-ms` novo do status (a busca que a interface refaz sozinha com o documento novo).
 */
async function coldSearchMs(page: Page, status: string): Promise<number> {
  return page.evaluate(async (sel) => {
    const el = document.querySelector(sel);
    if (!el) throw new Error(`sem ${sel}`);
    const before = el.getAttribute('data-ms');
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const deepFreeze = (o: unknown): void => {
      if (!o || typeof o !== 'object' || Object.isFrozen(o)) return;
      Object.freeze(o);
      for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
    };
    const clone = structuredClone(s.doc);
    deepFreeze(clone);
    const changed = new Promise<string>((done, fail) => {
      const t = setTimeout(() => fail(new Error('a busca não refez com o documento novo')), 20_000);
      const mo = new MutationObserver(() => {
        const now = el.getAttribute('data-ms');
        if (now !== null && now !== before) {
          clearTimeout(t);
          mo.disconnect();
          done(now);
        }
      });
      mo.observe(el, { attributes: true, attributeFilter: ['data-ms'] });
    });
    s.open(clone);
    return Number(await changed);
  }, status);
}

/** Quadros (rAF) dentro da página entre `start` e `stop`. */
const framesStart = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { __e04f: number[]; __e04on: boolean };
    w.__e04f = [];
    w.__e04on = true;
    let last = performance.now();
    const tick = (t: number): void => {
      w.__e04f.push(t - last);
      last = t;
      if (w.__e04on) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
const framesStop = (page: Page): Promise<number[]> =>
  page.evaluate(() => {
    const w = window as unknown as { __e04f: number[]; __e04on: boolean };
    w.__e04on = false;
    return w.__e04f.slice(1);
  });

/**
 * A persistência (E02) procura arquivos OPCIONAIS do projeto ao abrir (manifesto de gravação,
 * `editor.json`, `patches/editor.json`): 404 neles é esperado na cópia de um importado. O Chromium
 * repete cada falha de recurso no console sem a URL — a URL já está na linha HTTP.
 */
function classify(seen: readonly string[]): { own: string[]; foreign: string[] } {
  const optional = /HTTP 404 .*\/fs\/(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;
  const own: string[] = [];
  const other: string[] = [];
  for (const p of seen) {
    if (optional.test(p)) other.push(p);
    else if (/^console: Failed to load resource: the server responded with a status of 404/.test(p)) continue;
    else own.push(p);
  }
  return { own, foreign: [...new Set(other)] };
}

// ---------------------------------------------------------------------------
// Cenário
// ---------------------------------------------------------------------------

const copy = copyLocalProject('subteste');
const editor = await startEditor({ build: !dev, server: copy.server });
const url = `${editor.base}?project=local/subteste`;
const browser = await launchEdge({ headed: args.includes('--headed') });
const summary: Record<string, unknown> = { url, mode: editor.mode, buildMs: Math.round(editor.buildMs ?? 0) };
const problems: string[] = [];
const foreign: string[] = [];
const loads: number[] = [];

try {
  if (editor.outDir) for (const l of scanBuild(editor.outDir)) problems.push(`texto interno no JS do build: ${l}`);
  const runs: (ScrollStats & { images: { reduced: number; full: number } })[] = [];
  let totalSlides = 0;
  for (let run = 0; run < RUNS; run++) {
    loads.push(await machineLoad());
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const seen = watchProblems(page);
    await page.goto(url);
    const opened = await waitOpened(page);
    if (!opened.ok) problems.push(`abertura com erros: ${JSON.stringify(opened.errors).slice(0, 400)}`);
    await page.waitForSelector('[data-testid="thumbnails"] .nv-slide', { timeout: 60_000 });
    totalSlides = (await chapters(page)).reduce((n, c) => n + c.sections.reduce((k, s) => k + s.slides.length, 0), 0);
    await page.waitForTimeout(1500); // índices aquecidos, fontes e imagens do 1º quadro

    // ---- 1. rolar do início ao fim (e as imagens que as miniaturas pedem: variante reduzida `?w=`)
    const images = { reduced: 0, full: 0 };
    const onRequest = (r: { url(): string }): void => {
      const u = r.url();
      if (!/\/image\//.test(u)) return;
      if (/[?&]w=\d+/.test(u)) images.reduced++;
      else images.full++;
    };
    if (!functional) {
      page.on('request', onRequest);
      const stats = await scrollThrough(page, '[data-testid="thumbnails"]', SCROLL_STEP);
      page.off('request', onRequest);
      runs.push({ ...roundStats(stats), images });
      if (run === 0) await page.screenshot({ path: join(outDir, 'scroll-end.png') });
    }

    if (run < RUNS - 1) {
      const { own, foreign: f } = classify(seen);
      problems.push(...own.map((p) => `execução ${run + 1}: ${p}`));
      foreign.push(...f);
      await page.close();
      continue;
    }

    // ---- 1b. salto (barra de rolagem) e Classificação de Slides — última execução
    if (!functional) {
      summary['jump'] = roundStats(await scrollThrough(page, '[data-testid="thumbnails"]', JUMP_STEP));
      await page.evaluate(() =>
        (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ mode: 'sorter', focus: 'slides' }),
      );
      await page.waitForSelector('[data-testid="slide-sorter"] .nv-slide', { timeout: 30_000 });
      await page.screenshot({ path: join(outDir, 'sorter.png') });
      summary['sorter'] = roundStats(
        await scrollThrough(page, '[data-testid="slide-sorter"] [role="listbox"]', SCROLL_STEP * 2),
      );
      await page.evaluate(() =>
        (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ mode: 'normal', focus: 'slides' }),
      );
      await page.waitForSelector('[data-testid="slide-sorter"]', { state: 'detached' });
    }

    // ---- 2. arrastar 10 slides de uma seção do ep2 para outra (mouse de verdade)
    const plan = await page.evaluate(() => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      const doc = s.doc!;
      const ch = doc.project.chapters.find((c) => c.id === 'ep2') ?? doc.project.chapters[0]!;
      // 10 slides seguidos que terminam 5 antes do fim da seção (o cabeçalho da seguinte fica
      // fora da tela quando o arrasto começa: precisa da rolagem automática), com ocultos se houver
      // (janela com MAIS ocultos — prova a sincronização de `Section.hidden`; empate = a mais perto
      // do fim; no máximo 200 slides antes do fim, ~15 s de rolagem automática)
      let best: { si: number; ids: string[]; hidden: number; gap: number } | null = null;
      ch.sections.forEach((sec, si) => {
        if (sec.slides.length < 16 || si + 1 >= ch.sections.length) return;
        for (let end = sec.slides.length - 5; end >= 10 && sec.slides.length - end <= 200; end--) {
          const ids = sec.slides.slice(end - 10, end);
          const hidden = ids.filter((id) => doc.slides[id]?.hidden).length;
          const gap = sec.slides.length - end;
          if (!best || hidden > best.hidden || (hidden === best.hidden && gap < best.gap))
            best = { si, ids, hidden, gap };
        }
      });
      if (!best) return null;
      const b = best as { si: number; ids: string[]; hidden: number };
      const to = ch.sections[b.si + 1]!;
      return {
        chapter: ch.id,
        from: ch.sections[b.si]!.id,
        fromTitle: ch.sections[b.si]!.title,
        to: to.id,
        toTitle: to.title,
        ids: b.ids,
        hidden: b.hidden,
      };
    });
    if (!plan) throw new Error('nenhuma seção do ep2 com 12+ slides');
    const before = await chapters(page);
    const entries0 = (await state(page)).entries;
    // seleciona: clique no 1º, roda do mouse, Shift+clique no 10º
    await page.evaluate(
      (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
      plan.ids[0]!,
    );
    await page.waitForTimeout(300);
    const first = await wheelTo(page, row(plan.ids[0]!));
    await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
    const last = await wheelTo(page, row(plan.ids[9]!));
    await page.keyboard.down('Shift');
    await page.mouse.click(last.x + last.width / 2, last.y + last.height / 2);
    await page.keyboard.up('Shift');
    const selected = (await state(page)).selection.slides;
    if (selected.length !== 10) problems.push(`Shift+clique selecionou ${selected.length} slides (esperava 10)`);
    // arrasta pelo 10º até a borda de baixo (rolagem automática) e solta no cabeçalho de destino
    await framesStart(page);
    const gx = last.x + last.width / 2;
    const gy = last.y + last.height / 2;
    await page.mouse.move(gx, gy);
    await page.mouse.down();
    await page.mouse.move(gx, gy + 8, { steps: 2 });
    await page.mouse.move(gx, last.paneBottom + 20, { steps: 6 });
    const header = `[data-testid="thumbnails"] [data-section="${plan.chapter}/${plan.to}"]`;
    const paneScroll = (): Promise<number> =>
      page.$eval('[data-testid="thumbnails"]', (el) => (el as HTMLElement).scrollTop);
    const scroll0 = await paneScroll();
    const t0 = Date.now();
    let dropBox: Awaited<ReturnType<typeof visibleBox>> = null;
    while (Date.now() - t0 < 60_000) {
      const box = await visibleBox(page, header);
      if (box && box.y < box.paneBottom - 160) {
        dropBox = box;
        break;
      }
      await page.waitForTimeout(50);
    }
    const autoScrolledPx = (await paneScroll()) - scroll0;
    const autoScrollPxPerS = Math.round(autoScrolledPx / Math.max(0.001, (Date.now() - t0) / 1000));
    if (!dropBox) {
      await page.screenshot({ path: join(outDir, 'drag-failed.png') });
      const badge = await page.getByText(/^Mover \d+ slides?$/).count();
      throw new Error(
        `a rolagem automática não chegou à seção de destino (rolou ${autoScrolledPx} px; arrasto ${badge ? 'ativo' : 'NÃO começou'})`,
      );
    }
    // tira o ponteiro da borda (a rolagem automática para) e só então mira no cabeçalho: com a máquina
    // disputada, entre achar o cabeçalho e o mouse chegar a faixa ainda rolava centenas de px e o
    // cabeçalho saía da tela (o arrasto soltava num slide da seção errada — falha do roteiro)
    await page.mouse.move(gx, (dropBox.paneTop + dropBox.paneBottom) / 2, { steps: 4 });
    await page.waitForTimeout(150);
    let aim = await wheelTo(page, header, -1); // ainda arrastando: a roda rola a faixa, o ponteiro fica no meio
    // longe das bordas (a faixa de rolagem automática tem 48 px)
    for (let i = 0; i < 6; i++) {
      const cy = aim.y + aim.height / 2;
      if (cy > aim.paneTop + 80 && cy < aim.paneBottom - 80) break;
      await page.mouse.wheel(0, cy <= aim.paneTop + 80 ? -120 : 120);
      await page.waitForTimeout(100);
      aim = (await visibleBox(page, header)) ?? (await wheelTo(page, header, -1));
    }
    await page.mouse.move(gx, aim.y + aim.height / 2, { steps: 4 });
    await page.waitForTimeout(150);
    aim = (await visibleBox(page, header)) ?? aim;
    await page.mouse.move(gx, aim.y + aim.height / 2, { steps: 2 });
    await page.waitForTimeout(150);
    const indicator = await page.locator('[data-testid="drop-indicator"]').count();
    await page.screenshot({ path: join(outDir, 'dragging.png') });
    await page.mouse.up();
    const dragFrames = await framesStop(page);
    await page.waitForTimeout(300);
    const after = await chapters(page);
    const ch0 = before.find((c) => c.id === plan.chapter)!;
    const ch1 = after.find((c) => c.id === plan.chapter)!;
    const fromAfter = ch1.sections.find((s) => s.id === plan.from)!;
    const toAfter = ch1.sections.find((s) => s.id === plan.to)!;
    const toBefore = ch0.sections.find((s) => s.id === plan.to)!;
    const hiddenOk = await page.evaluate(
      ({ chapter, secs }) => {
        const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
        const ch = doc.project.chapters.find((c) => c.id === chapter)!;
        return secs.every((id) => {
          const sec = ch.sections.find((s) => s.id === id)!;
          const expected = sec.slides.filter((x) => doc.slides[x]?.hidden);
          return JSON.stringify(sec.hidden ?? []) === JSON.stringify(expected);
        });
      },
      { chapter: plan.chapter, secs: [plan.from, plan.to] },
    );
    const st1 = await state(page);
    const drag = {
      from: plan.fromTitle,
      to: plan.toTitle,
      slides: plan.ids.length,
      hiddenAmongThem: plan.hidden,
      indicatorShown: indicator > 0,
      autoScrolledPx,
      autoScrollPxPerS,
      orderOk:
        JSON.stringify(toAfter.slides) === JSON.stringify([...plan.ids, ...toBefore.slides]) &&
        !fromAfter.slides.some((id) => plan.ids.includes(id)),
      hiddenOk,
      entries: st1.entries - entries0,
      relativeLinkNotice: st1.messages.some((m) => m.action === 'Fixar destino antigo'),
      framesP95Ms: round(pct(dragFrames, 95)),
      framesMaxMs: round(Math.max(...dragFrames)),
      frames: dragFrames.length,
      undoOk: false,
    };
    await page.screenshot({ path: join(outDir, 'dropped.png') });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    drag.undoOk = JSON.stringify(await chapters(page)) === JSON.stringify(before);
    summary['drag'] = drag;
    for (const k of ['indicatorShown', 'orderOk', 'hiddenOk', 'undoOk'] as const) {
      if (!drag[k]) problems.push(`arrastar 10 slides: ${k} falhou`);
    }
    if (drag.entries !== 1) problems.push(`arrastar 10 slides gerou ${drag.entries} entradas na história`);
    // parado na borda, a rolagem automática anda até 28 px por quadro (~1.700 px/s a 60 Hz); a
    // regressão do ponteiro velho dava ~120 px/s
    if (autoScrolledPx > 2000 && autoScrollPxPerS < 300)
      problems.push(`rolagem automática lenta: ${autoScrollPxPerS} px/s`);

    // ---- 2b. Esc no meio do arrasto + soltar FORA da faixa (sobre o palco): nada muda, e o clique
    // seguinte numa miniatura seleciona (antes o "clique depois do arrasto" ficava engolido)
    {
      // o 1º slide da seção de destino (a faixa rola até o slide selecionado) e um vizinho visível
      await page.evaluate(
        (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
        toBefore.slides[0]!,
      );
      await page.waitForTimeout(300);
      const a = await wheelTo(page, row(toBefore.slides[0]!));
      const fromBefore = ch0.sections.find((s) => s.id === plan.from)!;
      let bId: string | null = null;
      let b: Awaited<ReturnType<typeof visibleBox>> = null;
      for (const id of [toBefore.slides[1], toBefore.slides[2], fromBefore.slides.at(-1)]) {
        b = id ? await visibleBox(page, row(id)) : null;
        if (b) {
          bId = id!;
          break;
        }
      }
      const before2 = { order: JSON.stringify(await chapters(page)), entries: (await state(page)).entries };
      const ax = a.x + a.width / 2;
      const ay = a.y + a.height / 2;
      await page.mouse.move(ax, ay);
      await page.mouse.down();
      await page.mouse.move(ax, ay + 30, { steps: 4 });
      const started = (await page.getByText(/^Mover \d+ slides?$/).count()) > 0;
      await page.keyboard.press('Escape');
      await page.mouse.move(a.paneX + 400, ay + 30, { steps: 4 }); // sobre o palco
      await page.mouse.up();
      await page.waitForTimeout(200);
      const unchanged =
        JSON.stringify(await chapters(page)) === before2.order && (await state(page)).entries === before2.entries;
      let clickSelects = false;
      if (b) {
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
        await page.waitForTimeout(200);
        clickSelects = (await state(page)).selection.slide === bId;
      }
      summary['dragEsc'] = { started, unchanged, clickSelects };
      if (!started) problems.push('Esc no arrasto: o arrasto não começou');
      if (!unchanged) problems.push('Esc no arrasto: o documento mudou');
      if (!clickSelects) problems.push('Esc no arrasto: o clique seguinte numa miniatura não selecionou');
    }

    // ---- 2c. Ctrl+↓ num slide cujo vizinho de baixo tem um "Slide anterior" EXPLÍCITO (o "voltar"
    // ao hub): o destino do link muda → a barra mostra o aviso com o BOTÃO "Fixar destino antigo"
    // (aviso do store/E01 + botão da barra/E03); clicar converte o `prev` em `goto` para o slide
    // antigo (uma entrada a mais); 2× Ctrl+Z devolve a ordem e o link
    {
      const cand = await page.evaluate(() => {
        const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
        const slides = doc.slides as Record<string, { hidden?: boolean; objects?: unknown }>;
        for (const c of doc.project.chapters) {
          for (const s of c.sections) {
            for (let k = 2; k < s.slides.length; k++) {
              const [x, a, b] = [s.slides[k - 2]!, s.slides[k - 1]!, s.slides[k]!].map((id) => slides[id]);
              if (!x || !a || !b || x.hidden || a.hidden || b.hidden) continue;
              if (JSON.stringify(b.objects).includes('"do":"prev"')) return { a: s.slides[k - 1]!, b: s.slides[k]! };
            }
          }
        }
        return null;
      });
      const slideJson = (id: string): Promise<string> =>
        page.evaluate(
          (id) => JSON.stringify((window as unknown as Hooked).__vnboboEditor.store.getState().doc!.slides[id]),
          id,
        );
      const prevCount = (json: string): number => json.split('"do":"prev"').length - 1;
      if (!cand) problems.push('Fixar destino antigo: nenhum "Slide anterior" explícito achado no SUB');
      else {
        await page.evaluate(
          (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
          cand.a,
        );
        await page.waitForTimeout(300);
        const ab = await wheelTo(page, row(cand.a));
        await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2); // foco nas miniaturas
        await page.waitForTimeout(150);
        const order0 = JSON.stringify(await chapters(page));
        const e0 = (await state(page)).entries;
        const b0 = await slideJson(cand.b);
        await page.keyboard.press('Control+ArrowDown');
        const btn = page.locator('[data-testid="message-action"]');
        const shown = await btn
          .first()
          .waitFor({ timeout: 5000 })
          .then(() => true)
          .catch(() => false);
        const label = shown ? ((await btn.first().textContent()) ?? '').trim() : null;
        const notice = (await state(page)).messages.find((m) => m.action === 'Fixar destino antigo')?.text ?? null;
        if (shown) await btn.first().click();
        await page.waitForTimeout(300);
        const b1 = await slideJson(cand.b);
        const e1 = (await state(page)).entries;
        const fixed = b1.includes(`"slide":"${cand.a}"`) && prevCount(b1) < prevCount(b0);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(200);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(300);
        const undone = JSON.stringify(await chapters(page)) === order0 && (await slideJson(cand.b)) === b0;
        summary['fixRelative'] = { a: cand.a, b: cand.b, notice, label, fixed, entries: e1 - e0, undone };
        if (label !== 'Fixar destino antigo') problems.push(`Fixar destino antigo: botão da barra = ${label}`);
        if (!fixed) problems.push('Fixar destino antigo: o "Slide anterior" não virou "goto" para o slide antigo');
        if (e1 - e0 !== 2) problems.push(`Fixar destino antigo: ${e1 - e0} entradas (esperado 2: mover + fixar)`);
        if (!undone) problems.push('Fixar destino antigo: 2× Ctrl+Z não devolveu a ordem e o link');
      }
    }

    // ---- 3. F2 = Renomear Slide
    const named = plan.ids[2]!;
    await page.evaluate(
      (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
      named,
    );
    await page.waitForTimeout(200);
    const nb = await wheelTo(page, row(named));
    await page.mouse.click(nb.x + nb.width / 2, nb.y + nb.height / 2);
    await page.keyboard.press('F2');
    const dialog = page.getByRole('dialog', { name: 'Renomear Slide' });
    await dialog.waitFor({ timeout: 5000 });
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Parque (hub)');
    await page.keyboard.press('Enter');
    await dialog.waitFor({ state: 'detached', timeout: 5000 });
    const caption = await page
      .locator(`${row(named)} [data-testid="slide-name"]`)
      .textContent({ timeout: 5000 })
      .catch(() => null);
    await page.screenshot({ path: join(outDir, 'renamed.png') });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const unnamed = await page.evaluate(
      (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc!.slides[id]?.name ?? null,
      named,
    );
    summary['rename'] = { caption, undone: unnamed === null };
    if (caption !== 'Parque (hub)') problems.push(`F2: o nome não apareceu embaixo da miniatura (${caption})`);
    if (unnamed !== null) problems.push('F2: Ctrl+Z não tirou o nome');

    // ---- 4a. SlidePicker pelo menu de contexto (Excluir e Redirecionar…), índice quente e frio
    const entriesPicker = (await state(page)).entries;
    await page.click(row(named), { button: 'right' });
    await page.locator('[data-testid="context-menu-thumbnails"] [data-command="slide.deleteTo"]').click();
    const picker = page.getByRole('dialog', { name: /Excluir slide e redirecionar/ });
    await picker.waitFor({ timeout: 5000 });
    const pin = '[role="dialog"] input[aria-label="Procurar slide"]';
    const pst = '[data-testid="slide-picker-status"]';
    const pickerWarm: Record<string, { ms: number; text: string }> = {};
    for (const q of ['dinheiro', 'você', 'ep2 #705', 'jogo', 'a']) pickerWarm[q] = await searchMs(page, pin, pst, q);
    await page.fill(pin, 'dinheiro');
    await page.waitForFunction((sel) => document.querySelector(sel)?.hasAttribute('data-ms'), pst);
    await page.screenshot({ path: join(outDir, 'slide-picker.png') });
    const pickerCold = await coldSearchMs(page, pst);
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await picker.waitFor({ state: 'detached', timeout: 5000 });
    const afterCancel = await state(page);
    summary['slidePicker'] = {
      warm: Object.fromEntries(Object.entries(pickerWarm).map(([q, r]) => [q, { ms: r.ms, status: r.text }])),
      warmMedianMs: median(Object.values(pickerWarm).map((r) => r.ms)),
      coldMs: pickerCold,
      cancelKeptDoc: afterCancel.entries <= entriesPicker,
    };

    // ---- 4b. Localizar (Ctrl+L): índice quente; "ep2 #705" depois de inserir 3 slides; frio
    const fin = '#nv-find-query';
    const fst = '[data-testid="find-status"]';
    const anchor = await page.evaluate(() => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      return s.doc!.project.chapters.find((c) => c.id === 'ep2')!.sections[0]!.slides[0]!;
    });
    await page.evaluate(
      (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
      anchor,
    );
    await page.click(row(anchor));
    await page.keyboard.press('Control+l');
    await page.waitForSelector('[data-testid="find-pane"]');
    const findWarm: Record<string, { ms: number; text: string }> = {};
    for (const q of ['dinheiro', 'você', 'jogo', 'xyzzy-nada', 'a']) findWarm[q] = await searchMs(page, fin, fst, q);
    // "ep2 #705": o slide pela posição no .pptm
    // (a lista só vale depois do status da busca NOVA: `searchMs` limpa e espera o `data-ms`)
    findWarm['ep2 #705'] = await searchMs(page, fin, fst, 'ep2 #705');
    const numRow = page.locator('[data-testid="find-pane"] [data-kind="number"]').first();
    await numRow.waitFor({ timeout: 10_000 });
    const target = await numRow.getAttribute('data-slide');
    const targetText0 = await numRow.textContent();
    const pos0 = await page.evaluate((id) => {
      const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
      const ids = doc.project.chapters.find((c) => c.id === 'ep2')!.sections.flatMap((s) => s.slides);
      return ids.indexOf(id ?? '') + 1;
    }, target);
    // 3 slides novos (Ctrl+M) ANTES dele, com o foco nas miniaturas
    const before705 = await page.evaluate((id) => {
      const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
      const ids = doc.project.chapters.find((c) => c.id === 'ep2')!.sections.flatMap((s) => s.slides);
      return ids[ids.indexOf(id ?? '') - 5] ?? null;
    }, target);
    let insertedOk = false;
    let undoneOk = false;
    const chaptersBefore = JSON.stringify(await chapters(page));
    let targetText1: string | null = null;
    let target1: string | null = null;
    if (target && before705) {
      await page.evaluate(
        (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
        before705,
      );
      await page.waitForTimeout(200);
      const ab = await wheelTo(page, row(before705));
      await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
      for (let i = 0; i < 3; i++) await page.keyboard.press('Control+m');
      await page.waitForTimeout(400);
      // a lista do Localizar refaz com o documento novo
      await searchMs(page, fin, fst, 'ep2 #705');
      await numRow.waitFor({ timeout: 10_000 });
      target1 = await numRow.getAttribute('data-slide');
      targetText1 = await numRow.textContent();
      const pos1 = await page.evaluate((id) => {
        const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
        const ids = doc.project.chapters.find((c) => c.id === 'ep2')!.sections.flatMap((s) => s.slides);
        return ids.indexOf(id ?? '') + 1;
      }, target1);
      insertedOk = target1 === target && pos1 === pos0 + 3;
      await page.screenshot({ path: join(outDir, 'find-705.png') });
      await page.click(row(before705)).catch(() => undefined);
      for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
      await page.waitForTimeout(200);
      undoneOk = JSON.stringify(await chapters(page)) === chaptersBefore;
    }
    summary['find705'] = {
      slide: target,
      numberBefore: pos0,
      before: targetText0,
      after: targetText1,
      sameSlideAfterInsert: insertedOk,
      undoneOk,
    };
    if (!undoneOk) problems.push('3× Ctrl+Z não desfez os 3 slides inseridos com Ctrl+M');
    if (!insertedOk)
      problems.push(`"ep2 #705" não achou o mesmo slide depois de inserir 3 antes (${target} → ${target1})`);
    // frio: o projeto reaberto como cópia nova, com a busca na caixa
    await page.fill(fin, 'dinheiro');
    await page.waitForFunction((sel) => document.querySelector(sel)?.hasAttribute('data-ms'), fst);
    await page.screenshot({ path: join(outDir, 'find.png') });
    const findCold = await coldSearchMs(page, fst);
    summary['find'] = {
      warm: Object.fromEntries(Object.entries(findWarm).map(([q, r]) => [q, { ms: r.ms, status: r.text }])),
      warmMedianMs: median(Object.values(findWarm).map((r) => r.ms)),
      coldMs: findCold,
    };

    // ---- 4c. acento (como o PowerPoint): sem "Diferenciar maiúsculas" o acento CONTA; "Ignorar
    // acentos" junta as grafias — "voce" (ignorar) = "voce" + "você" (+ outras grafias acentuadas)
    try {
      const plain = countOf((await searchMs(page, fin, fst, 'voce')).text);
      const accented = countOf((await searchMs(page, fin, fst, 'você')).text);
      const ignore = page.getByRole('checkbox', { name: 'Ignorar acentos' });
      await ignore.check();
      const folded = countOf((await searchMs(page, fin, fst, 'voce')).text);
      await ignore.uncheck();
      summary['accents'] = { voce: plain, você: accented, voceIgnoringAccents: folded };
      if (!accented || folded < plain + accented)
        problems.push(`Ignorar acentos: "voce" ${folded} < "voce" ${plain} + "você" ${accented}`);
    } catch (e) {
      problems.push(`4c (acento) roteiro: ${(e as Error).message.slice(0, 300)}`);
    }

    // ---- 4d. Excluir com links (Pedido 5 do E01): a frase conta SÓ os links que foram ao slide que
    // ficou no lugar; os do PRÓPRIO slide seguinte (que iriam apontar para ele mesmo) vão ao anterior e
    // vêm na frase do comando. Conferido contra o documento: referências a cada destino antes × depois.
    try {
      const cand = await page.evaluate(() => {
        const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
        const slides = doc.slides as Record<string, { hidden?: boolean }>;
        const json = new Map(Object.entries(slides).map(([id, s]) => [id, JSON.stringify(s)]));
        for (const c of doc.project.chapters) {
          for (const sec of c.sections) {
            const vis = sec.slides.filter((id) => slides[id] && !slides[id]!.hidden);
            for (let k = 1; k + 1 < vis.length; k++) {
              const [p, x, r] = [vis[k - 1]!, vis[k]!, vis[k + 1]!];
              // o vizinho que fica no lugar (r) aponta para x, e mais alguém também
              if (sec.slides.indexOf(r) !== sec.slides.indexOf(x) + 1) continue;
              if (!json.get(r)!.includes(`"${x}"`)) continue;
              let others = 0;
              for (const [id, j] of json) if (id !== x && id !== r && j.includes(`"${x}"`)) others++;
              if (others) return { p, x, r };
            }
          }
        }
        return null;
      });
      if (!cand) problems.push('Excluir com links: nenhum slide com link do vizinho de baixo e de outros no SUB');
      else {
        /** Referências (`"<id>"` exato) a cada destino nos slides que sobram, fora o próprio. */
        const refs = (): Promise<Record<string, number>> =>
          page.evaluate((c) => {
            const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc!;
            const out: Record<string, number> = { p: 0, x: 0, r: 0 };
            for (const [id, s] of Object.entries(doc.slides)) {
              if (id === c.x) continue;
              const j = JSON.stringify(s);
              for (const k of ['p', 'x', 'r'] as const) {
                if (id === c[k]) continue;
                const needle = `"${c[k]}"`;
                for (let i = j.indexOf(needle); i >= 0; i = j.indexOf(needle, i + needle.length)) out[k]!++;
              }
            }
            return out;
          }, cand);
        const r0 = await refs();
        const order0 = JSON.stringify(await chapters(page));
        const e0 = (await state(page)).entries;
        await page.evaluate(
          (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id] }),
          cand.x,
        );
        await page.waitForTimeout(300);
        const xb = await wheelTo(page, row(cand.x));
        await page.mouse.click(xb.x + xb.width / 2, xb.y + xb.height / 2); // foco nas miniaturas
        await page.keyboard.press('Delete');
        await page.waitForTimeout(400);
        const r1 = await refs();
        const st = await state(page);
        const text = st.messages.at(-1)?.text ?? '';
        const toR = r1['r']! - r0['r']!;
        const toP = r1['p']! - r0['p']!;
        const saidMain = Number(/^(\d+) links? que levavam? ao slide excluído/.exec(text)?.[1] ?? 0);
        const saidPrev = Number(/(\d+) links? do slide seguinte ao excluído/.exec(text)?.[1] ?? 0);
        const deleted = !JSON.stringify(await chapters(page)).includes(`"${cand.x}"`);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(300);
        const undone = JSON.stringify(await chapters(page)) === order0;
        summary['deleteMessage'] = {
          refsToDeleted: r0['x'],
          toReplacement: toR,
          toPrevious: toP,
          saidMain,
          saidPrev,
          entries: st.entries - e0,
          message: text.slice(0, 300),
          undone,
        };
        if (!deleted) problems.push('Excluir com links: Delete não excluiu o slide');
        if (saidMain !== toR || saidPrev !== toP || toR + toP !== r0['x'])
          problems.push(
            `Excluir com links: a frase diz ${saidMain} + ${saidPrev}, o documento ${toR} ao lugar + ${toP} ao anterior (de ${r0['x']})`,
          );
        if (st.entries - e0 !== 1) problems.push(`Excluir com links: ${st.entries - e0} entradas (esperado 1)`);
        if (!undone) problems.push('Excluir com links: Ctrl+Z não devolveu a ordem');
      }
    } catch (e) {
      problems.push(`4d (Excluir com links) roteiro: ${(e as Error).message.slice(0, 300)}`);
    }

    // ---- 4e. Classificação de Slides pelo BOTÃO da faixa (Exibir): foco na grade (as setas andam
    // sem clicar antes), menus de contexto do editor (célula, Shift+F10, cabeçalho) e a volta do
    // Arquivo (Backstage remonta a janela: a grade continua lá)
    const sorter = '[data-testid="slide-sorter"]';
    try {
      const grid = `${sorter} [role="listbox"]`;
      await page.getByRole('tab', { name: 'Exibir' }).click();
      await page.locator('[data-command="view.slideSorter"]').first().click();
      await page.waitForSelector(`${sorter} .nv-slide`, { timeout: 30_000 });
      await page.waitForTimeout(400);
      const focusOnGrid = await page.evaluate((sel) => document.activeElement === document.querySelector(sel), grid);
      const sel0 = (await state(page)).selection.slide;
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      const sel1 = (await state(page)).selection.slide;
      const cols = await page.evaluate((sel) => {
        const tops = [...document.querySelectorAll<HTMLElement>(`${sel} [role="option"]`)].map((e) => e.style.top);
        return tops.filter((t) => t === tops[0]).length;
      }, sorter);
      const menuItems = (id: string): Promise<number> =>
        page
          .locator(`[data-testid="context-menu-${id}"]`)
          .waitFor({ timeout: 5000 })
          .then(() => page.locator(`[data-testid="context-menu-${id}"] [role="menuitem"]`).count())
          .catch(() => 0);
      const closeMenu = async (): Promise<void> => {
        await page.keyboard.press('Escape');
        await page.waitForSelector('[data-context-menu]', { state: 'detached', timeout: 5000 }).catch(() => undefined);
      };
      // botão direito numa célula que NÃO está selecionada: seleciona só ela
      const otherId = await page.evaluate(
        ({ sel, cur }) =>
          [...document.querySelectorAll(`${sel} [role="option"]`)]
            .map((e) => e.getAttribute('data-slide'))
            .find((id) => id && id !== cur) ?? null,
        { sel: sorter, cur: sel1 },
      );
      const other = page.locator(`${sorter} [data-slide="${otherId}"]`);
      await other.click({ button: 'right' });
      const cellMenu = await menuItems('thumbnails');
      const cellSelected = (await state(page)).selection.slides;
      await closeMenu();
      // Shift+F10 com o foco na grade
      await page.focus(grid);
      await page.keyboard.press('Shift+F10');
      const keyboardMenu = await menuItems('thumbnails');
      await closeMenu();
      // cabeçalho de seção (o 1º, no topo da grade): o menu Seção, agindo NESSA seção
      await page.$eval(grid, (el) => void ((el as HTMLElement).scrollTop = 0));
      await page.waitForTimeout(400);
      const header = page.locator(`${sorter} [data-section]`).first();
      const headerKey = await header.getAttribute('data-section', { timeout: 10_000 });
      await header.click({ button: 'right' });
      const sectionMenu = await menuItems('section');
      const current = await page.evaluate(
        () =>
          ((window as unknown as Hooked).__vnboboEditor.store.getState().view.ext['thumbnails'] as { section?: string })
            ?.section ?? null,
      );
      await page.screenshot({ path: join(outDir, 'sorter-menu.png') });
      await closeMenu();
      // Arquivo (Backstage) e Voltar: a grade continua à vista
      await page.getByTestId('file-tab').click();
      await page.getByRole('button', { name: 'Voltar ao projeto' }).click();
      const backVisible = await page
        .waitForSelector(`${sorter} .nv-slide`, { timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      summary['sorterUi'] = {
        focusOnGrid,
        arrowRightMoved: sel0 !== sel1,
        columns: cols,
        cellMenuItems: cellMenu,
        cellMenuSelectsOnly: JSON.stringify(cellSelected) === JSON.stringify([otherId]),
        sectionMenuItems: sectionMenu,
        sectionMenuActsOn: current === headerKey,
        keyboardMenuItems: keyboardMenu,
        visibleAfterBackstage: backVisible,
      };
      if (!focusOnGrid) problems.push('Classificação de Slides: o foco não foi para a grade ao entrar pela faixa');
      if (sel0 === sel1) problems.push('Classificação de Slides: → não andou depois de entrar pela faixa');
      if (!cellMenu) problems.push('Classificação de Slides: botão direito na célula não abriu o menu');
      if (JSON.stringify(cellSelected) !== JSON.stringify([otherId]))
        problems.push('Classificação de Slides: botão direito numa célula fora da seleção não a selecionou');
      if (!sectionMenu || current !== headerKey)
        problems.push(`Classificação de Slides: menu Seção no cabeçalho (${sectionMenu} itens, seção ${current})`);
      if (!keyboardMenu) problems.push('Classificação de Slides: Shift+F10 na grade não abriu o menu');
      if (!backVisible) problems.push('Classificação de Slides: a grade sumiu depois de Arquivo › Voltar');
    } catch (e) {
      await page.screenshot({ path: join(outDir, 'sorter-failed.png') }).catch(() => undefined);
      problems.push(`4e (Classificação de Slides) roteiro: ${(e as Error).message.slice(0, 300)}`);
    } finally {
      await page.evaluate(() =>
        (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ mode: 'normal', focus: 'slides' }),
      );
      await page.waitForSelector(sorter, { state: 'detached' }).catch(() => undefined);
    }

    // ---- 4f. Classificação ROLADA e as janelas: com o ativo no fundo de uma grade longa, F2 + Esc,
    // F2 → nome → Enter e Excluir e Redirecionar… › Cancelar tiram a grade do DOM; o elemento novo
    // nasce com scrollTop 0 e a grade ficava EM BRANCO (linhas a ~30.000 px). Agora ela volta na
    // mesma posição. E Shift+F10/tecla Menu abrem o menu junto da célula ATIVA (o Edge manda o
    // centro da lista, não 0,0), na grade e na faixa.
    try {
      const grid = `${sorter} [role="listbox"]`;
      const look = (label: string) =>
        page.evaluate(
          ({ grid, label }) => {
            const g = document.querySelector<HTMLElement>(grid);
            const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
            if (!g) return { label, grid: false, scrollTop: -1, visible: 0, activeVisible: false, focusOnGrid: false };
            const r = g.getBoundingClientRect();
            const items = [...g.querySelectorAll<HTMLElement>('[role="option"], [data-section]')];
            const visible = items.filter((e) => {
              const b = e.getBoundingClientRect();
              return b.height > 0 && b.bottom > r.top && b.top < r.bottom;
            }).length;
            const a = [...g.querySelectorAll('[data-slide]')]
              .find((e) => e.getAttribute('data-slide') === s.selection.slide)
              ?.getBoundingClientRect();
            return {
              label,
              grid: true,
              scrollTop: Math.round(g.scrollTop),
              visible,
              activeVisible: !!a && a.top >= r.top - 1 && a.bottom <= r.bottom + 1,
              focusOnGrid: document.activeElement === g,
            };
          },
          { grid, label },
        );
      /** Abre o menu pela tecla e devolve o ponto pedido (`view.ext.contextMenu`) × a caixa do slide ativo. */
      const keyboardMenu = async (list: string, key: string) => {
        await page.focus(list);
        await page.keyboard.press(key);
        const opened = await page
          .locator('[data-testid="context-menu-thumbnails"]')
          .waitFor({ timeout: 3000 })
          .then(() => true)
          .catch(() => false);
        const where = await page.evaluate((list) => {
          const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
          const p = s.view.ext['contextMenu'] as { x: number; y: number } | undefined;
          const cell = [...document.querySelectorAll(`${list} [data-slide]`)]
            .find((e) => e.getAttribute('data-slide') === s.selection.slide)
            ?.getBoundingClientRect();
          const box = document.querySelector('[data-testid="context-menu-thumbnails"]')?.getBoundingClientRect();
          return {
            point: p ? { x: Math.round(p.x), y: Math.round(p.y) } : null,
            cell: cell
              ? { x: Math.round(cell.x), y: Math.round(cell.y), w: Math.round(cell.width), h: Math.round(cell.height) }
              : null,
            menuBox: box ? { x: Math.round(box.x), y: Math.round(box.y) } : null,
            near: !!p && !!cell && p.x >= cell.left && p.x <= cell.right && p.y >= cell.top && p.y <= cell.bottom,
          };
        }, list);
        let escapes = 0;
        for (; escapes < 3; escapes++) {
          if (!(await page.locator('[data-context-menu]').count())) break;
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
        }
        // onde o foco ficou depois do Esc (o menu é do E03): informativo
        const focusBack = await page.evaluate((list) => document.activeElement === document.querySelector(list), list);
        return { key, opened, ...where, escapes, focusBack };
      };
      const chs = await chapters(page);
      const ep2 = chs.find((c) => c.id === 'ep2') ?? chs[0]!;
      const sec = ep2.sections[2] ?? ep2.sections[0]!;
      const deep = sec.slides[Math.min(40, sec.slides.length - 1)]!;
      await page.evaluate((id) => {
        const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
        s.select({ slide: id, slides: [id] });
        s.setView({ mode: 'sorter', focus: 'slides' });
      }, deep);
      await page.waitForSelector(`${sorter} .nv-slide`, { timeout: 30_000 });
      await page.waitForTimeout(600);
      const steps = [await look('entrou')];
      const back = async (label: string): Promise<void> => {
        await page.waitForSelector(`${sorter} .nv-slide`, { timeout: 10_000 });
        await page.waitForTimeout(500);
        steps.push(await look(label));
      };
      const rename = page.getByRole('dialog', { name: 'Renomear Slide' });
      // F2 + Esc
      await page.focus(grid);
      await page.keyboard.press('F2');
      await rename.waitFor({ timeout: 5000 });
      await page.keyboard.press('Escape');
      await rename.waitFor({ state: 'detached', timeout: 5000 });
      await back('F2 + Esc');
      // F2 → nome → Enter (o foco voltou à grade: o F2 vale sem clicar), depois Ctrl+Z
      const e0 = (await state(page)).entries;
      await page.keyboard.press('F2');
      await rename.waitFor({ timeout: 5000 });
      await page.keyboard.press('Control+a');
      await page.keyboard.type('Nome teste');
      await page.keyboard.press('Enter');
      await rename.waitFor({ state: 'detached', timeout: 5000 });
      await back('F2 + nome + Enter');
      const renamed = await page.evaluate(
        (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc!.slides[id]?.name ?? null,
        deep,
      );
      const renameEntries = (await state(page)).entries - e0;
      await page.keyboard.press('Control+z');
      await page.waitForTimeout(300);
      // Excluir e Redirecionar… pelo menu da célula ativa › Cancelar
      await page.locator(`${sorter} [data-slide="${deep}"]`).click({ button: 'right' });
      await page.locator('[data-testid="context-menu-thumbnails"] [data-command="slide.deleteTo"]').click();
      const pick = page.getByRole('dialog', { name: /Excluir slide e redirecionar/ });
      await pick.waitFor({ timeout: 5000 });
      await pick.getByRole('button', { name: 'Cancelar' }).click();
      await pick.waitFor({ state: 'detached', timeout: 5000 });
      await back('Excluir e Redirecionar… › Cancelar');
      // menu pelo teclado: na grade e na faixa
      const menus = [await keyboardMenu(grid, 'Shift+F10'), await keyboardMenu(grid, 'ContextMenu')];
      await page.screenshot({ path: join(outDir, 'sorter-modal-roundtrip.png') });
      await page.evaluate(() =>
        (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ mode: 'normal', focus: 'slides' }),
      );
      await page.waitForSelector(sorter, { state: 'detached' });
      await page.waitForTimeout(400);
      menus.push({ ...(await keyboardMenu('[data-testid="thumbnails"]', 'Shift+F10')), key: 'faixa: Shift+F10' });
      const undone = await page.evaluate(
        (id) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc!.slides[id]?.name ?? null,
        deep,
      );
      summary['sorterRoundTrip'] = {
        active: deep,
        steps,
        renamed,
        renameEntries,
        renameUndone: undone === null,
        menus,
      };
      const entered = steps[0]!;
      for (const s of steps) {
        if (!s.grid || s.visible === 0 || !s.activeVisible)
          problems.push(
            `Classificação rolada: "${s.label}" deixou a grade em branco/sem o ativo (${s.visible} visíveis, scrollTop ${s.scrollTop})`,
          );
        if (s.label === 'F2 + Esc' && s.scrollTop !== entered.scrollTop)
          problems.push(`Classificação rolada: F2 + Esc mudou a posição (${entered.scrollTop} → ${s.scrollTop})`);
        if (s !== entered && !s.focusOnGrid) problems.push(`Classificação rolada: "${s.label}" sem o foco na grade`);
      }
      if (renamed !== 'Nome teste' || renameEntries !== 1)
        problems.push(`Classificação rolada: F2 → nome → Enter (${renamed}, ${renameEntries} entradas)`);
      if (undone !== null) problems.push('Classificação rolada: Ctrl+Z não desfez o nome');
      for (const m of menus) {
        // a tecla Menu pelo CDP pode não gerar `contextmenu`: só conta se abriu
        if (!m.opened && m.key === 'ContextMenu') continue;
        if (!m.opened) problems.push(`menu pelo teclado (${m.key}) não abriu`);
        else if (!m.near)
          problems.push(
            `menu pelo teclado (${m.key}) longe do slide ativo: ${JSON.stringify(m.point)} × ${JSON.stringify(m.cell)}`,
          );
      }
    } catch (e) {
      await page.screenshot({ path: join(outDir, 'sorter-roundtrip-failed.png') }).catch(() => undefined);
      problems.push(`4f (Classificação rolada + janelas) roteiro: ${(e as Error).message.slice(0, 300)}`);
    } finally {
      await page.evaluate(() =>
        (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ mode: 'normal', focus: 'slides' }),
      );
      await page.waitForSelector(sorter, { state: 'detached' }).catch(() => undefined);
    }

    const { own, foreign: f } = classify(seen);
    problems.push(...own);
    foreign.push(...f);
    await page.close();
  }

  // ---- 5. toque (Android emulado, 800 × 360 deitado): o editor é do PC (DECISOES #6), mas abrir
  // num celular/tablet não pode estragar nada — deslizar o dedo na faixa ROLA (não reordena) e tocar
  // numa miniatura seleciona
  {
    const ctx = await browser.newContext({ viewport: { width: 800, height: 360 }, hasTouch: true, isMobile: true });
    const tp = await ctx.newPage();
    const seenTouch = watchProblems(tp);
    try {
      await tp.goto(url);
      await waitOpened(tp);
      await tp.waitForSelector('[data-testid="thumbnails"] .nv-slide', { timeout: 60_000 });
      await tp.waitForTimeout(1500);
      const pane = (await tp.locator('[data-testid="thumbnails"]').boundingBox())!;
      const order0 = JSON.stringify(await chapters(tp));
      const e0 = (await state(tp)).entries;
      const top = (): Promise<number> => tp.$eval('[data-testid="thumbnails"]', (el) => (el as HTMLElement).scrollTop);
      const top0 = await top();
      const cdp = await ctx.newCDPSession(tp);
      const x = pane.x + pane.width / 2;
      const y0 = pane.y + pane.height * 0.85;
      const dy = Math.max(6, Math.floor((pane.height * 0.7) / 15));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] });
      for (let i = 1; i <= 15; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 - i * dy }] });
        await tp.waitForTimeout(16);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await tp.waitForTimeout(1000);
      const scrolled = (await top()) - top0;
      const reordered = JSON.stringify(await chapters(tp)) !== order0 || (await state(tp)).entries !== e0;
      // toque numa miniatura à vista (não a selecionada; a 360 px de altura cabe ~1,5 linha, então
      // vale a parte visível dela): seleciona
      const sel0 = (await state(tp)).selection.slide;
      const target = await tp.evaluate((cur) => {
        const p = document.querySelector('[data-testid="thumbnails"]')!.getBoundingClientRect();
        for (const el of document.querySelectorAll<HTMLElement>('[data-testid="thumbnails"] [data-slide]')) {
          const r = el.getBoundingClientRect();
          const id = el.getAttribute('data-slide');
          const top = Math.max(r.top, p.top);
          const bottom = Math.min(r.bottom, p.bottom);
          if (id !== cur && bottom - top >= 30) return { id, x: r.x + r.width / 2, y: (top + bottom) / 2 };
        }
        return null;
      }, sel0);
      let tapSelects = false;
      if (target) {
        await tp.touchscreen.tap(target.x, target.y);
        await tp.waitForTimeout(300);
        tapSelects = (await state(tp)).selection.slide === target.id;
      }
      const pageOverflowX = await tp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      await tp.screenshot({ path: join(outDir, 'touch-800x360.png') });
      summary['touch'] = {
        viewport: '800x360',
        paneHeight: Math.round(pane.height),
        swipeScrolledPx: scrolled,
        reordered,
        tapTarget: target?.id ?? null,
        tapSelects,
        pageOverflowX,
      };
      if (reordered) problems.push('toque: deslizar o dedo na faixa reordenou slides');
      if (scrolled < 50) problems.push(`toque: deslizar o dedo na faixa não rolou (${scrolled} px)`);
      if (!target) problems.push('toque: nenhuma miniatura à vista para tocar');
      else if (!tapSelects) problems.push('toque: tocar numa miniatura não a selecionou');
      const { own, foreign: f } = classify(seenTouch);
      problems.push(...own.map((p) => `toque: ${p}`));
      foreign.push(...f);
    } catch (e) {
      await tp.screenshot({ path: join(outDir, 'touch-failed.png') }).catch(() => undefined);
      problems.push(`5 (toque) roteiro: ${(e as Error).message.slice(0, 300)}`);
    } finally {
      await ctx.close();
    }
  }

  summary['slides'] = totalSlides;
  if (runs.length)
    summary['scroll'] = {
      stepPx: SCROLL_STEP,
      runs,
      medianP95Ms: round(median(runs.map((r) => r.p95))),
      medianP50Ms: round(median(runs.map((r) => r.p50))),
      worstMaxMs: round(Math.max(...runs.map((r) => r.max))),
      maxMounted: Math.max(...runs.map((r) => r.maxMounted)),
      maxHosts: Math.max(...runs.map((r) => r.maxHosts)),
      imagesReduced: runs.reduce((n, r) => n + r.images.reduced, 0),
      imagesFull: runs.reduce((n, r) => n + r.images.full, 0),
    };
  if (runs.some((r) => r.images.full > 0))
    problems.push('rolar a faixa: miniatura pediu a imagem do PALCO (sem `?w=`) em vez da variante reduzida');
  summary['machineLoadPct'] = loads;
  const sc = summary['scroll'] as { medianP95Ms: number; maxMounted: number } | undefined;
  if (sc && sc.medianP95Ms > 50)
    problems.push(`rolar a faixa: p95 de quadro (mediana de ${RUNS}) = ${sc.medianP95Ms} ms (meta ≤ 50)`);
  if (sc && sc.maxMounted > 30)
    problems.push(`rolar a faixa: ${sc.maxMounted} miniaturas montadas num quadro (meta ≤ 30)`);
  const fd = summary['find'] as { warmMedianMs: number; coldMs: number } | undefined;
  const pk = summary['slidePicker'] as { warmMedianMs: number; coldMs: number; cancelKeptDoc: boolean } | undefined;
  if (fd && fd.warmMedianMs >= 100) problems.push(`Localizar (quente) = ${fd.warmMedianMs} ms (meta < 100)`);
  if (fd && fd.coldMs >= 200) problems.push(`Localizar (índice frio) = ${fd.coldMs} ms (meta < 200)`);
  if (pk && pk.warmMedianMs >= 100) problems.push(`SlidePicker (quente) = ${pk.warmMedianMs} ms (meta < 100)`);
  if (pk && pk.coldMs >= 200) problems.push(`SlidePicker (índice frio) = ${pk.coldMs} ms (meta < 200)`);
  if (pk && !pk.cancelKeptDoc) problems.push('Cancelar a janela Excluir e Redirecionar mudou o documento');
} finally {
  await browser.close();
  await editor.close();
  copy.cleanup();
}
summary['problems'] = problems;
summary['foreignProblems'] = [...new Set(foreign)];
// a rodada só funcional (1 execução, sem rolagem) não sobrescreve o registro medido das 3 execuções
writeFileSync(join(outDir, functional ? 'E04-functional.json' : 'E04.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nE04 FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nE04 OK. Prints em ${outDir}`);
