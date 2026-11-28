/**
 * Cenário do E12 (prévia F5 e "Jogar no Celular") no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO do
 * editor (`--dev` = servidor de desenvolvimento) e uma CÓPIA do SUB (`e2e/support.ts`; sem `local/`,
 * só a fixture):
 *
 * A. **A fixture joga do título ao fim dentro do editor**: Apresentação de Slides › Do Começo do Jogo →
 *    "Novo Jogo" → clique de MOUSE no botão do slide → toques na fala (o 1º completa o typewriter) →
 *    auto-avanço → fim do capítulo → tela de título; Esc volta ao editor no último slide jogado.
 * B. **F5 no ep2 do SUB começa no início do ep2** (não no launcher) — tempo F5 → 1º slide medido na
 *    página.
 * C. **Shift+F5 no ep3 começa no slide atual e um toque avança a fala** (clique de verdade no palco);
 *    Ctrl+D/Delete/Ctrl+M com a prévia aberta NÃO mudam o documento; Esc volta ao slide onde parou.
 * D. **100 aberturas**: ouvintes, nós, heap (CDP, depois de coletar o lixo), contextos de áudio
 *    abertos e elementos `<audio>` antes × depois.
 * E. **"Ver como celular"**: a moldura tem 800 × 360 px CSS e mostra o slide atual inteiro (print).
 * F. **Jogar no Celular**: a janela com o QR (print); o "celular" (Edge com Android emulado 800 × 360,
 *    toque) abre a prévia pelo IP da REDE com o token e mede o carregamento do pacote estático; sem
 *    token = 403; "Celular conectado ✓"; o texto de uma fala editado no editor (F2, digitar, Esc — SEM
 *    gravar) aparece no celular, que recarrega sozinho (tempo medido), sem escanear de novo; o disco
 *    não muda; o servidor do editor recusa quem vem pela rede; fechar a janela derruba a prévia.
 * G. 0 erros de console/HTTP (fora os arquivos OPCIONAIS da persistência) e nada de texto interno no
 *    JS do build.
 * H. **Prévia aberta no meio de uma edição de texto** (F2, digitar, Shift+F5): o Tab não sai da
 *    prévia; Esc → o cursor volta ao texto (digitar entra na caixa; o Backspace apaga um caractere,
 *    não a caixa).
 *
 * O QR lido por um Android DE VERDADE é registro MANUAL (PLANO_F4 E12; CONTRACT, seção E12).
 *
 * Uso: `node packages/editor/e2e/E12-preview.ts [--headed] [--dev] [--cycles 100]`.
 * Saída: `local/.cache/editor/E12/` (prints + `E12.json`).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type ProjectCopy,
} from './support.ts';

const args = process.argv.slice(2);
const headed = args.includes('--headed');
const useDev = args.includes('--dev');
const cyclesArg = args.indexOf('--cycles');
const CYCLES = cyclesArg >= 0 ? Number(args[cyclesArg + 1]) : 100;
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const outDir = outDirFor('E12');

const report: Record<string, unknown> = { startedAt: new Date().toISOString(), mode: useDev ? 'dev' : 'build' };
const problems: string[] = [];
const check = (ok: boolean, what: string): boolean => {
  if (!ok) problems.push(what);
  return ok;
};

// ---------------------------------------------------------------------------
// Dados (da cópia)
// ---------------------------------------------------------------------------

interface Obj {
  id: string;
  kind: string;
  hidden?: boolean;
  locked?: boolean;
  text?: { autofit: string; paragraphs: { runs: { text: string }[] }[] };
}
interface SlideJson {
  id: string;
  hidden?: boolean;
  advance?: { tapAnywhere?: boolean };
  objects: Obj[];
  timeline?: { main: { effects: { target: { object: string }; iterate?: unknown }[] }[] };
}
interface ProjectJson {
  chapters: { id: string; start: string; sections: { file: string; slides: string[] }[] }[];
  start: string;
}

const plainOf = (o: Obj | undefined): string =>
  o?.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') ?? '';

/** O "próximo" na ordem do capítulo (`resolveSequential` pula os ocultos a partir de um visível). */
function nextVisible(copy: ProjectCopy, project: ProjectJson, id: string): string | null {
  const chapter = project.chapters.find((c) => c.sections.some((s) => s.slides.includes(id)));
  const hidden = new Set<string>();
  for (const s of chapter?.sections ?? []) {
    const file = JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as { slides: SlideJson[] };
    for (const x of file.slides) if (x.hidden) hidden.add(x.id);
  }
  const order = (chapter?.sections ?? []).flatMap((s) => s.slides);
  return order.slice(order.indexOf(id) + 1).find((x) => !hidden.has(x)) ?? null;
}

/** 1º slide visível do ep3 com fala (typewriter numa forma de TOPO com texto ≥ 40 caracteres). */
function findSpeech(copy: ProjectCopy): { slide: string; box: string; file: string; next: string | null } {
  const project = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as ProjectJson;
  for (const s of project.chapters.find((c) => c.id === 'ep3')?.sections ?? []) {
    const file = JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as { slides: SlideJson[] };
    for (const slide of file.slides) {
      if (slide.hidden || !slide.advance?.tapAnywhere || !slide.timeline) continue;
      for (const g of slide.timeline.main)
        for (const e of g.effects) {
          if (!e.iterate) continue;
          const o = slide.objects.find((x) => x.id === e.target.object);
          if (o?.kind === 'shape' && !o.locked && !o.hidden && o.text?.autofit === 'none' && plainOf(o).length >= 40)
            return { slide: slide.id, box: o.id, file: s.file, next: nextVisible(copy, project, slide.id) };
        }
    }
  }
  throw new Error('nenhuma fala no ep3 da cópia');
}

const copy = hasLocal ? copyLocalProject('subteste') : null;
const projectJson = copy ? (JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as ProjectJson) : null;
const SPEECH = copy
  ? findSpeech(copy)
  : { slide: 'demo.s257', box: 'demo.s257/5', file: 'chapters/demo/main.json', next: 'demo.s259' };

// ---------------------------------------------------------------------------
// Ajudantes na página
// ---------------------------------------------------------------------------

interface Store {
  getState(): {
    doc: { project: { chapters: unknown[] }; slides: Record<string, unknown> } | null;
    selection: { slide: string | null };
    view: { preview: string | null; ext: Record<string, unknown> };
    history: { past: unknown[] };
    isDirty(): boolean;
    select(sel: { slide?: string; slides?: string[]; objects: string[] }): void;
  };
  subscribe(fn: (s: ReturnType<Store['getState']>) => void): () => void;
}
type Hooked = Window & { __vnboboEditor: { store: Store }; __e12?: { t0: number; t1: number; first: string | null } };

const previewAt = (page: Page): Promise<string | null> =>
  page.evaluate(
    () =>
      ((window as unknown as Hooked).__vnboboEditor.store.getState().view.ext['preview'] as { at?: string } | undefined)
        ?.at ?? null,
  );

async function waitAt(page: Page, want: (at: string | null) => boolean, timeoutMs = 30_000): Promise<string | null> {
  const t0 = Date.now();
  let at = await previewAt(page);
  while (!want(at) && Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(50);
    at = await previewAt(page);
  }
  return at;
}

const docState = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    return {
      entries: s.history.past.length,
      slides: Object.keys(s.doc?.slides ?? {}).length,
      selection: s.selection.slide,
      dirty: s.isDirty(),
      preview: s.view.preview,
    };
  });

async function select(page: Page, slide: string, objects: string[] = []): Promise<void> {
  await page.evaluate(
    ({ slide, objects }) =>
      (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide, slides: [slide], objects }),
    { slide, objects },
  );
}

/** Mede DENTRO da página: tecla → o jogo entra no 1º slide (evento `slide` → `ext.preview.at`). */
async function armFirstSlideTimer(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Hooked;
    w.__e12 = { t0: 0, t1: 0, first: null };
    window.addEventListener('keydown', () => void (w.__e12!.t0 = performance.now()), { capture: true, once: true });
    const unsub = w.__vnboboEditor.store.subscribe((s) => {
      const at = (s.view.ext['preview'] as { at?: string } | undefined)?.at;
      if (at && w.__e12!.t0 && !w.__e12!.t1) {
        w.__e12!.t1 = performance.now();
        w.__e12!.first = at;
        unsub();
      }
    });
  });
}
/** O 1º slide em que o jogo entrou (um slide de passagem — `afterMs: 0` — sai antes de qualquer espera). */
const firstSlide = (page: Page): Promise<string | null> =>
  page.evaluate(() => (window as unknown as Hooked).__e12?.first ?? null);
const firstSlideMs = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const t = (window as unknown as Hooked).__e12;
    return t && t.t1 ? Math.round(t.t1 - t.t0) : -1;
  });

/** Grava a sequência de slides em que o jogo entra (um de passagem — `afterMs` — conta). */
async function recordSequence(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Hooked & { __e12seq: string[]; __e12unsub?: () => void };
    w.__e12seq = [];
    w.__e12unsub = w.__vnboboEditor.store.subscribe((s) => {
      const at = (s.view.ext['preview'] as { at?: string } | undefined)?.at;
      if (at && w.__e12seq[w.__e12seq.length - 1] !== at) w.__e12seq.push(at);
    });
  });
}
const sequence = (page: Page, stop = false): Promise<string[]> =>
  page.evaluate((stop) => {
    const w = window as unknown as { __e12seq?: string[]; __e12unsub?: () => void };
    if (stop) w.__e12unsub?.();
    return [...(w.__e12seq ?? [])];
  }, stop);

/** Centro do palco da prévia (um toque "em qualquer lugar"). */
async function stageCenter(page: Page): Promise<{ x: number; y: number }> {
  const box = await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox();
  if (!box) throw new Error('palco da prévia fora da tela');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function clickObject(page: Page, id: string): Promise<boolean> {
  const el = page.locator(`[data-testid="preview-stage"] .nv-o[data-nv-id="${id}"]`).first();
  const box = await el.boundingBox();
  if (!box) return false;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  return true;
}

async function openEditor(browser: Browser, base: string, query: string) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  // contextos de áudio criados × fechados (100 aberturas não podem deixar áudio vivo)
  await ctx.addInitScript({
    content: `(() => {
      window.__ac = { created: 0, closed: 0 };
      const Orig = window.AudioContext;
      if (!Orig) return;
      window.AudioContext = class extends Orig {
        constructor(o) { super(o); window.__ac.created++; }
        close() { window.__ac.closed++; return super.close(); }
      };
    })();`,
  });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  await page.goto(`${base}${query}`);
  const opened = await waitOpened(page);
  return { ctx, page, seen, opened };
}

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

// ---------------------------------------------------------------------------
// Cenários
// ---------------------------------------------------------------------------

async function scenarioFixture(browser: Browser, base: string): Promise<void> {
  const { ctx, page, seen } = await openEditor(browser, base, '?project=fixture/minimal');
  const r: Record<string, unknown> = {};
  try {
    await page.getByRole('tab', { name: 'Apresentação de Slides' }).click();
    await page.getByRole('button', { name: /Do Começo do Jogo/ }).click();
    await page.waitForSelector('[data-testid="preview"] [data-screen="title"]', { timeout: 15_000 });
    await page.screenshot({ path: join(outDir, 'A-title.png') });
    await page.click('[data-testid="preview"] [data-action="new-game"]');
    check((await waitAt(page, (a) => a === 'demo.s256')) === 'demo.s256', 'A: Novo Jogo não entrou no 1º slide');
    await page.waitForTimeout(300);
    check(await clickObject(page, 'demo.s256/3'), 'A: botão "Começar" fora do palco');
    check((await waitAt(page, (a) => a === 'demo.s257')) === 'demo.s257', 'A: "Começar" não levou à fala');
    await page.waitForTimeout(150);
    const c = await stageCenter(page);
    await page.mouse.click(c.x, c.y); // completa o typewriter
    await page.waitForTimeout(300);
    r['afterFirstTap'] = await previewAt(page);
    check(r['afterFirstTap'] === 'demo.s257', 'A: o 1º toque saiu da fala (devia completar o texto)');
    await page.mouse.click(c.x, c.y);
    check(
      (await waitAt(page, (a) => a === 'demo.s259')) === 'demo.s259',
      'A: o 2º toque não avançou (pulando o oculto)',
    );
    const t0 = Date.now();
    await page.waitForSelector('[data-testid="preview"] [data-screen="title"]', { timeout: 15_000 });
    r['endToTitleMs'] = Date.now() - t0;
    await page.screenshot({ path: join(outDir, 'A-end-title.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
    const st = await docState(page);
    r['selectionAfterEsc'] = st.selection;
    check(st.selection === 'demo.s259', `A: Esc não voltou ao último slide jogado (${st.selection})`);
    check(!st.dirty, 'A: jogar sujou o documento');
    r['ok'] = true;
  } finally {
    r['problems'] = [...seen];
    report['A_fixture'] = r;
    await ctx.close();
  }
}

async function scenarioSub(browser: Browser, base: string): Promise<Page | null> {
  if (!copy || !projectJson) return null;
  const ep2 = projectJson.chapters.find((c) => c.id === 'ep2');
  const r: Record<string, unknown> = {};
  // B. F5 no ep2
  {
    const { ctx, page, seen, opened } = await openEditor(browser, base, '?project=local/subteste&chapter=ep2');
    try {
      r['openMs'] = opened.ms;
      const sel = (await docState(page)).selection;
      r['selected'] = sel;
      await armFirstSlideTimer(page);
      await page.keyboard.press('F5');
      await waitAt(page, (a) => a !== null, 60_000);
      const at = await firstSlide(page);
      r['B_firstSlide'] = at;
      r['B_nowAt'] = await previewAt(page);
      r['B_firstSlideMs'] = await firstSlideMs(page);
      check(at === ep2?.start, `B: F5 no ep2 começou em ${at}, não no início do ep2 (${ep2?.start})`);
      check(!!at && !at.startsWith('menu.'), 'B: F5 no ep2 abriu o launcher');
      await page.screenshot({ path: join(outDir, 'B-ep2-f5.png') });
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-testid="preview"]', { state: 'detached' });
    } finally {
      r['B_problems'] = [...seen];
      await ctx.close();
    }
  }
  report['B_ep2'] = r;
  // C. Shift+F5 no ep3 (a página fica aberta para D, E e F)
  const c: Record<string, unknown> = { slide: SPEECH.slide, box: SPEECH.box };
  const { page, seen } = await openEditor(browser, base, '?project=local/subteste&chapter=ep3');
  c['problemsRef'] = seen;
  await select(page, SPEECH.slide);
  await page.focus('[data-testid="slide-canvas"]');
  await armFirstSlideTimer(page);
  await recordSequence(page);
  await page.keyboard.press('Shift+F5');
  c['firstSlide'] = await waitAt(page, (a) => a !== null, 60_000);
  c['firstSlideMs'] = await firstSlideMs(page);
  check(c['firstSlide'] === SPEECH.slide, `C: Shift+F5 começou em ${String(c['firstSlide'])}, não no slide atual`);
  const before = await docState(page);
  for (const k of ['Control+d', 'Delete', 'Control+m', 'Control+z']) await page.keyboard.press(k);
  const during = await docState(page);
  c['docUnchanged'] = during.entries === before.entries && during.slides === before.slides;
  check(c['docUnchanged'] === true, 'C: Ctrl+D/Delete/Ctrl+M/Ctrl+Z com a prévia aberta mudaram o documento');
  check(during.preview === 'current', 'C: a prévia fechou com as teclas do editor');
  const center = await stageCenter(page);
  await page.mouse.click(center.x, center.y);
  await page.waitForTimeout(400);
  let taps = 1;
  if ((await sequence(page)).length < 2) {
    // o 1º toque completou o typewriter; o 2º avança
    await page.mouse.click(center.x, center.y);
    taps = 2;
  }
  const next = await waitAt(page, (a) => a !== null && a !== SPEECH.slide, 15_000);
  const seq = await sequence(page, true);
  c['sequence'] = seq.slice(0, 4);
  c['taps'] = taps;
  c['expectedNext'] = SPEECH.next;
  check(seq[0] === SPEECH.slide && seq[1] === SPEECH.next, `C: o toque não levou ao próximo (${seq.join(' → ')})`);
  await page.screenshot({ path: join(outDir, 'C-ep3-shift-f5.png') });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached' });
  const after = await docState(page);
  c['selectionAfterEsc'] = after.selection;
  check(after.selection === next, `C: Esc não voltou ao slide onde o jogo parou (${after.selection} × ${next})`);
  report['C_ep3'] = c;
  return page;
}

interface Metrics {
  listeners: number;
  nodes: number;
  heapMB: number;
  audioElements: number;
  previewStages: number;
  previewUi: number;
  audioContextsOpen: number;
  audioContextsCreated: number;
}

async function metrics(page: Page): Promise<Metrics> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.collectGarbage');
  await page.waitForTimeout(300);
  await cdp.send('HeapProfiler.collectGarbage');
  await cdp.send('Performance.enable');
  const m = (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] };
  await cdp.detach();
  const pick = Object.fromEntries(m.metrics.map((x) => [x.name, x.value]));
  const dom = await page.evaluate(() => ({
    audio: document.querySelectorAll('audio, video').length,
    stages: document.querySelectorAll('.nv-stage').length,
    previewUi: document.querySelectorAll('.nve-pv-ui').length,
    ac: (window as unknown as { __ac?: { created: number; closed: number } }).__ac ?? { created: 0, closed: 0 },
  }));
  return {
    listeners: pick['JSEventListeners'] ?? -1,
    nodes: pick['Nodes'] ?? -1,
    heapMB: Math.round(((pick['JSHeapUsedSize'] ?? 0) / 1024 / 1024) * 10) / 10,
    audioElements: dom.audio,
    previewStages: dom.stages,
    previewUi: dom.previewUi,
    audioContextsOpen: dom.ac.created - dom.ac.closed,
    audioContextsCreated: dom.ac.created,
  };
}

/**
 * H. Prévia aberta NO MEIO de uma edição de texto (F2, digitar, Shift+F5): o Tab fica dentro da prévia
 * e, ao voltar (Esc), o cursor volta ao texto — digitar entra na caixa e o Backspace apaga um
 * caractere, não a caixa (achado da verificação: o foco ficava no `<body>` e o Backspace excluía o
 * objeto). Desfaz tudo no fim.
 */
async function scenarioFocusReturn(page: Page): Promise<void> {
  const r: Record<string, unknown> = { slide: SPEECH.slide, box: SPEECH.box };
  const textOf = () =>
    page.evaluate(
      ({ slide, box }) => {
        const s = (window as unknown as Hooked).__vnboboEditor.store.getState() as unknown as {
          doc: { slides: Record<string, { objects: Obj[] }> };
          history: { past: { label?: string }[] };
          view: { editingText: string | null };
        };
        const o = s.doc.slides[slide]?.objects.find((x) => x.id === box);
        return {
          exists: !!o,
          text: o?.text?.paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n') ?? null,
          entries: s.history.past.length,
          lastLabel: s.history.past.at(-1)?.label ?? null,
          editing: s.view.editingText,
        };
      },
      { slide: SPEECH.slide, box: SPEECH.box },
    );
  await page.keyboard.press('Escape');
  await select(page, SPEECH.slide, [SPEECH.box]);
  await page.focus('[data-testid="slide-canvas"]');
  const base = await textOf();
  await page.keyboard.press('F2');
  await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' ABC', { delay: 10 });
  await page.keyboard.press('Shift+F5');
  await waitAt(page, (a) => a !== null, 30_000);
  // Tab: 6 vezes, nenhuma fora da prévia
  const foci: string[] = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    foci.push(
      await page.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        const inside = !!a?.closest('[data-testid="preview"]');
        return `${inside ? '' : 'FORA:'}${a?.tagName ?? '?'}:${(a?.textContent ?? '').slice(0, 12)}`;
      }),
    );
  }
  r['tabFoci'] = foci;
  check(
    foci.every((f) => !f.startsWith('FORA:')),
    `H: o Tab saiu da prévia (${foci.join(', ')})`,
  );
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached' });
  r['activeAfterClose'] = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return a ? `${a.tagName}${a.isContentEditable ? ' (texto em edição)' : ''}` : null;
  });
  await page.keyboard.type('XYZ', { delay: 10 });
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(500);
  const after = await textOf();
  r['after'] = { exists: after.exists, endsWith: after.text?.slice(-6) ?? null, lastLabel: after.lastLabel };
  check(after.exists, 'H: o Backspace depois de voltar da prévia EXCLUIU a caixa em edição');
  check(
    !!after.text?.endsWith(' ABCXY'),
    `H: o texto digitado depois de voltar se perdeu (…${after.text?.slice(-12)})`,
  );
  // limpa: sai da edição e desfaz até o estado de antes
  await page.keyboard.press('Escape');
  for (let i = 0; i < 6 && (await textOf()).entries > base.entries; i++) await page.keyboard.press('Control+z');
  r['restored'] = (await textOf()).text === base.text;
  report['H_focus'] = r;
}

async function scenarioCycles(page: Page, slide: string): Promise<void> {
  const r: Record<string, unknown> = { cycles: CYCLES, slide };
  const cycle = async (): Promise<number> => {
    await select(page, slide);
    await page.focus('[data-testid="slide-canvas"]');
    const t0 = Date.now();
    await page.keyboard.press('Shift+F5');
    await waitAt(page, (a) => a !== null, 30_000);
    const ms = Date.now() - t0;
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached' });
    return ms;
  };
  await cycle();
  const base = await metrics(page);
  const times: number[] = [];
  for (let i = 0; i < CYCLES; i++) times.push(await cycle());
  const end = await metrics(page);
  times.sort((a, b) => a - b);
  r['base'] = base;
  r['after'] = end;
  r['openMs'] = { median: times[Math.floor(times.length / 2)], p95: times[Math.floor(times.length * 0.95)] };
  check(end.listeners <= base.listeners + 5, `D: ouvintes cresceram ${base.listeners} → ${end.listeners}`);
  check(end.nodes <= base.nodes * 1.1 + 200, `D: nós cresceram ${base.nodes} → ${end.nodes}`);
  check(end.heapMB <= base.heapMB + 15, `D: heap cresceu ${base.heapMB} → ${end.heapMB} MB`);
  check(end.audioContextsOpen === 0, `D: ${end.audioContextsOpen} contexto(s) de áudio abertos depois de fechar`);
  check(end.audioElements <= base.audioElements, `D: elementos de mídia sobrando (${end.audioElements})`);
  check(end.previewStages === 0 && end.previewUi === 0, 'D: palco/telas da prévia sobrando');
  report['D_cycles'] = r;
}

async function scenarioAsPhone(page: Page, slide: string): Promise<void> {
  const r: Record<string, unknown> = { slide };
  await select(page, slide);
  await page.focus('[data-testid="slide-canvas"]');
  await page.keyboard.press('Shift+F5');
  await waitAt(page, (a) => a === slide, 30_000);
  await page.click('[data-testid="preview-phone-frame"]');
  await page.waitForSelector('[data-testid="preview"][data-phone="1"]');
  await page.waitForTimeout(300);
  const frame = await page.evaluate(() => {
    const f = document.querySelector<HTMLElement>('[data-testid="preview-frame"]');
    const st = document.querySelector<HTMLElement>('[data-testid="preview-stage"] .nv-stage');
    const slideEl = document.querySelector<HTMLElement>('[data-testid="preview-stage"] .nv-slide');
    const fr = f?.getBoundingClientRect();
    const sr = slideEl?.getBoundingClientRect();
    return {
      w: f?.clientWidth ?? 0,
      h: f?.clientHeight ?? 0,
      transform: st?.style.transform ?? '',
      slide: slideEl?.dataset['nvSlide'] ?? null,
      inside: !!(
        fr &&
        sr &&
        sr.left >= fr.left - 1 &&
        sr.right <= fr.right + 1 &&
        sr.top >= fr.top - 1 &&
        sr.bottom <= fr.bottom + 1
      ),
      note: document.querySelector('[data-testid="preview-legibility"]')?.textContent ?? null,
    };
  });
  Object.assign(r, frame);
  check(frame.w === 800 && frame.h === 360, `E: moldura ${frame.w} × ${frame.h} (esperado 800 × 360)`);
  check(frame.slide === slide, `E: a moldura mostra ${frame.slide}, não o slide atual`);
  check(frame.inside, 'E: o slide passa da moldura');
  await page.screenshot({ path: join(outDir, 'E-as-phone.png') });
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached' });
  report['E_asPhone'] = r;
}

async function scenarioPhone(browser: Browser, page: Page, editorBase: string): Promise<void> {
  const r: Record<string, unknown> = { slide: SPEECH.slide, box: SPEECH.box };
  const diskFile = copy
    ? join(copy.dir, SPEECH.file)
    : join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal', SPEECH.file);
  const diskBefore = readFileSync(diskFile, 'utf8');
  await select(page, SPEECH.slide);
  await page.getByRole('tab', { name: 'Apresentação de Slides' }).click();
  await page.getByRole('button', { name: /Jogar no Celular/ }).click();
  const urlText = await page.locator('[data-testid="phone-url"]').textContent({ timeout: 60_000 });
  const url = new URL(urlText ?? '');
  const [, token] = url.pathname.split('/');
  r['url'] = `${url.protocol}//<ip>:${url.port}/<token>/${url.search}`;
  r['address'] = url.hostname;
  check(/^[0-9a-f]{32}$/.test(token ?? ''), 'F: URL sem token');
  check(url.searchParams.get('slide') === SPEECH.slide, 'F: o QR não leva o slide atual');
  await page.locator('[data-testid="phone-panel"]').screenshot({ path: join(outDir, 'F-phone-panel.png') });
  // sem token = 403; o servidor do editor não atende pela rede
  r['noToken'] = (await fetch(`${url.protocol}//${url.host}/`)).status;
  r['wrongToken'] = (await fetch(`${url.protocol}//${url.host}/${'0'.repeat(32)}/`)).status;
  check(
    r['noToken'] === 403 && r['wrongToken'] === 403,
    `F: sem token ${String(r['noToken'])}/${String(r['wrongToken'])}`,
  );
  const editorPort = new URL(editorBase).port;
  r['editorFromLan'] = await fetch(`http://${url.hostname}:${editorPort}/__vnbobo/api/projects`).then(
    (x) => `HTTP ${x.status}`,
    (e: Error) => `recusado (${(e.cause as { code?: string } | undefined)?.code ?? e.message})`,
  );
  check(
    !String(r['editorFromLan']).startsWith('HTTP 2'),
    `F: o servidor do editor respondeu pela rede (${String(r['editorFromLan'])})`,
  );
  // o "celular": Edge com Android emulado, toque, 800 × 360
  const phone = await browser.newContext({
    viewport: { width: 800, height: 360 },
    deviceScaleFactor: 2.75,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
  });
  const p2 = await phone.newPage();
  const phoneProblems = watchProblems(p2);
  let requests = 0;
  let bytes = 0;
  p2.on('requestfinished', (req) => {
    requests++;
    void req
      .sizes()
      .then((s) => (bytes += s.responseBodySize + s.responseHeadersSize))
      .catch(() => undefined);
  });
  const t0 = Date.now();
  await p2.goto(url.toString(), { waitUntil: 'load' });
  const loadMs = Date.now() - t0;
  await p2.waitForFunction(() => (window as unknown as { __vnbobo?: { ready: Promise<void> } }).__vnbobo?.ready, null, {
    timeout: 30_000,
  });
  await p2.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
  const readyMs = Date.now() - t0;
  const nav = await p2.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    return {
      domContentLoaded: Math.round(n?.domContentLoadedEventEnd ?? 0),
      load: Math.round(n?.loadEventEnd ?? 0),
      js: res.filter((x) => x.initiatorType === 'script' || x.name.endsWith('.js')).length,
    };
  });
  r['load'] = { loadMs, readyMs, ...nav, requests, kB: Math.round(bytes / 1024) };
  const connected = await page
    .waitForSelector('[data-testid="phone-status"][data-phones="1"]', { timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  r['connected'] = connected;
  r['statusText'] = await page.locator('[data-testid="phone-status"]').textContent();
  check(connected, 'F: a janela não mostrou "Celular conectado"');
  // "Toque para jogar" → o slide do QR
  await p2.touchscreen.tap(400, 180);
  const phoneSlide = async (): Promise<string | null> =>
    p2.evaluate(() => (window as unknown as { __vnbobo?: { slide(): string | null } }).__vnbobo?.slide() ?? null);
  const waitPhone = async (want: string, ms = 30_000): Promise<string | null> => {
    const t = Date.now();
    let s = await phoneSlide().catch(() => null);
    while (s !== want && Date.now() - t < ms) {
      await p2.waitForTimeout(100);
      s = await phoneSlide().catch(() => null);
    }
    return s;
  };
  r['phoneSlide'] = await waitPhone(SPEECH.slide);
  check(r['phoneSlide'] === SPEECH.slide, `F: o celular abriu em ${String(r['phoneSlide'])}`);
  await p2.screenshot({ path: join(outDir, 'F-phone-android.png') });
  // editar a fala no editor (F2, digitar, Esc) SEM gravar
  const NEW_TEXT = 'Fala nova do E12 no celular';
  await select(page, SPEECH.slide, [SPEECH.box]);
  await page.focus('[data-testid="slide-canvas"]');
  await page.keyboard.press('F2');
  await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
  await page.keyboard.type(NEW_TEXT, { delay: 5 });
  const reloaded = p2.waitForEvent('load', { timeout: 30_000 }).then(
    () => Date.now(),
    () => -1,
  );
  const tEdit = Date.now();
  await page.keyboard.press('Escape');
  const tLoad = await reloaded;
  r['editToPhoneReloadMs'] = tLoad > 0 ? tLoad - tEdit : -1;
  check(tLoad > 0, 'F: o celular não recarregou depois da edição');
  await p2
    .evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready)
    .catch(() => undefined);
  await p2.touchscreen.tap(400, 180);
  r['phoneSlideAfterEdit'] = await waitPhone(SPEECH.slide);
  await p2.waitForTimeout(800);
  const phoneText = await p2
    .locator(`.nv-o[data-nv-id="${SPEECH.box}"] .nv-text`)
    .first()
    .innerText()
    .catch(() => '');
  r['phoneText'] = phoneText.replace(/\s+/g, ' ').trim().slice(0, 80);
  check(phoneText.replace(/\s+/g, ' ').includes(NEW_TEXT), 'F: o texto editado não apareceu no celular');
  await p2.screenshot({ path: join(outDir, 'F-phone-after-edit.png') });
  const st = await docState(page);
  r['editorDirty'] = st.dirty;
  check(st.dirty, 'F: a edição não ficou pendente (foi gravada?)');
  check(readFileSync(diskFile, 'utf8') === diskBefore, 'F: o arquivo da seção mudou no disco (a prévia não grava)');
  // fechar a janela derruba a prévia
  await page.click('[data-testid="phone-close"]');
  await page.waitForTimeout(500);
  r['afterClose'] = await fetch(url.toString()).then(
    (x) => `HTTP ${x.status}`,
    (e: Error) => `recusado (${(e.cause as { code?: string } | undefined)?.code ?? e.message})`,
  );
  check(
    !String(r['afterClose']).startsWith('HTTP 2'),
    `F: a prévia continuou no ar depois de fechar (${String(r['afterClose'])})`,
  );
  r['phoneProblems'] = phoneProblems.filter((p) => !/ERR_ABORTED|net::ERR_CONNECTION_REFUSED/.test(p));
  check(
    (r['phoneProblems'] as string[]).length === 0,
    `F: erros no celular: ${(r['phoneProblems'] as string[]).join(' | ')}`,
  );
  await phone.close();
  report['F_phone'] = r;
}

// ---------------------------------------------------------------------------

const t0 = Date.now();
report['loadBefore'] = await machineLoad();
const server = await startEditor({ build: !useDev, ...(copy ? { server: copy.server } : {}) });
report['buildMs'] = server.buildMs;
const browser = await launchEdge({ headed });
let main: Page | null = null;
try {
  await scenarioFixture(browser, server.base);
  main = await scenarioSub(browser, server.base);
  if (!main) {
    const opened = await openEditor(browser, server.base, '?project=fixture/minimal');
    main = opened.page;
    (report as Record<string, unknown>)['mainProblemsRef'] = opened.seen;
  }
  await scenarioFocusReturn(main);
  await scenarioCycles(main, SPEECH.slide);
  await scenarioAsPhone(main, SPEECH.slide);
  await scenarioPhone(browser, main, server.base);
} catch (e) {
  problems.push(`exceção: ${(e as Error).stack ?? String(e)}`);
  if (main) await main.screenshot({ path: join(outDir, 'erro.png') }).catch(() => undefined);
} finally {
  // erros de console/HTTP do editor (fora os arquivos OPCIONAIS da persistência)
  const optional = /HTTP 404 .*\/fs\/(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;
  const ref = ((report['C_ep3'] as Record<string, unknown> | undefined)?.['problemsRef'] ??
    report['mainProblemsRef'] ??
    []) as string[];
  const editorProblems = [...ref].filter((p) => !optional.test(p));
  report['editorProblems'] = editorProblems;
  if (report['C_ep3']) delete (report['C_ep3'] as Record<string, unknown>)['problemsRef'];
  delete report['mainProblemsRef'];
  check(editorProblems.length === 0, `G: erros no editor: ${editorProblems.slice(0, 5).join(' | ')}`);
  const fixtureProblems = ((report['A_fixture'] as Record<string, unknown> | undefined)?.['problems'] ??
    []) as string[];
  check(
    fixtureProblems.filter((p) => !optional.test(p)).length === 0,
    `G: erros na fixture: ${fixtureProblems.join(' | ')}`,
  );
  if (server.outDir) {
    const internal = scanBuild(server.outDir);
    report['internalText'] = internal;
    check(internal.length === 0, `G: texto interno no build: ${internal.join(' | ')}`);
  }
  await browser.close();
  await server.close();
  copy?.cleanup();
  report['loadAfter'] = await machineLoad();
  report['totalMs'] = Date.now() - t0;
  report['problems'] = problems;
  writeFileSync(join(outDir, 'E12.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  console.log(problems.length ? `\nE12: ${problems.length} problema(s)` : '\nE12: tudo certo');
  process.exitCode = problems.length ? 1 : 0;
}
