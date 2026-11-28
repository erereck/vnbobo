/**
 * Cenário do E09 (texto rico) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO e uma CÓPIA do SUB
 * (`e2e/support.ts`; PLANO_F4 §1.9 e §1.13). A caixa de fala é achada nos DADOS (1º slide visível do
 * ep3 "tocar em qualquer lugar" com typewriter numa forma de topo com texto):
 *
 * 1. **Editar uma fala** com o mouse e o teclado de verdade: duplo clique numa palavra (a ferramenta
 *    `select` do E05 liga a edição; o E09 põe o cursor no ponto e seleciona a palavra), Ctrl+End,
 *    digitar; **Ctrl+Z e Ctrl+Y DURANTE a edição** (o texto do editor = o do documento — uma pilha
 *    só); **Esc** (sai e grava; o palco mostra o texto novo e o texto renderizado volta a aparecer);
 *    **Ctrl+Z no palco devolve o texto original**.
 * 1b. **Atalhos do perfil português**: Ctrl+T DENTRO do texto em edição seleciona o texto todo (e o
 *    keydown sai com `defaultPrevented` — o navegador não abre aba/janela), Ctrl+N negrita; com a
 *    forma selecionada SEM edição, Ctrl+Espaço (atalho do app) = Limpar Toda a Formatação em 1
 *    entrada; Ctrl+Z (um por entrada) volta ao original.
 * 1c. **Convivência com o resto da janela**: Substituir Tudo do painel Localizar clicado < 500 ms
 *    depois de digitar mantém a digitação; Esc com a dica de um botão (Negrito da faixa, Desfazer da
 *    barra de Acesso Rápido) visível sob o mouse sai no 1º toque; Selecionar Tudo da faixa com o texto
 *    em edição sai da edição (grava o digitado) — nada de estado misto.
 * 2. **Latência de digitação**: F2 + Ctrl+End e 200 caracteres (com uma pausa de 700 ms no meio para o
 *    despacho `setTextBody` acontecer), medida DENTRO da página por **Event Timing** (interações por
 *    `interactionId`, a maior duração de cada uma; as que ficaram abaixo do limiar de 16 ms contam
 *    16) e por uma medida própria `keydown` → quadro seguinte; Long Tasks junto; **mediana de 3
 *    execuções** do p95; carga da máquina registrada. **Controle**: o mesmo texto num
 *    `contenteditable` puro na MESMA página, logo antes e logo depois — a meta vale para máquina
 *    ociosa (PLANO_F4 §1.13), então execução em que um controle passa da meta (quadros travados pela
 *    máquina, não pelo editor) fica registrada mas não entra na mediana (até `RUNS × 4` tentativas;
 *    sem 3 válidas = INCONCLUSIVO, vermelho). O tempo dos tratadores (`processingMax`) vai junto.
 * 3. **"Reduzir o Texto quando Houver Excesso"** pelo MENU DE CONTEXTO (botão direito → item do E09)
 *    e 240 caracteres na caixa: depois do Esc o texto RENDERIZADO pelo `@vnbobo/render` cabe na caixa
 *    (altura do conteúdo ≤ altura útil) com o `fontScale` gravado < 1 — e o editor no lugar também
 *    cabe enquanto edita; CONTROLE: o mesmo texto com "Não Ajustar Automaticamente" transborda.
 * 4. **"Redimensionar forma para ajustar o texto"** (`autofit: 'shape'`, 1ª caixa assim no ep3):
 *    Enter + uma linha → a altura MEDIDA vai no mesmo `setTextBody` (a caixa cresce e abraça o
 *    texto renderizado); Ctrl+Z volta texto e altura.
 * 5. 0 erros de console/HTTP (fora os arquivos OPCIONAIS da persistência) e nada de texto interno
 *    no JS do build.
 *
 * Uso: `node packages/editor/e2e/E09-text.ts [--headed] [--runs 3]` (sem `local/`, roda na fixture).
 * Saída: `local/.cache/editor/E09/` (prints + `E09.json`).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
  type ProjectCopy,
} from './support.ts';

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const outDir = outDirFor('E09');

/** Metas (PLANO_F4 E09): p95 da latência de entrada ≤ 50 ms (Event Timing, mediana de 3). */
const INPUT_P95_GOAL_MS = 50;
/** Limiar mínimo do Event Timing: interação mais curta não é relatada (conta como 16). */
const EVENT_THRESHOLD_MS = 16;
/**
 * Tentativas da medida de digitação até juntar `RUNS` execuções VÁLIDAS (os controles da mesma
 * página dentro da meta): com outros agentes rodando, a máquina trava quadros por centenas de ms.
 */
const MAX_TYPING_ATTEMPTS = RUNS * 4;

/** Texto digitado (só ASCII: cada caractere vira keydown/keypress/input reais no Edge). */
const SENTENCE =
  'Amanha cedo a gente volta ao parque, procura a chave perto do lago e depois decide o que fazer com ela. ';
const typed = (n: number): string => SENTENCE.repeat(Math.ceil(n / SENTENCE.length)).slice(0, n);

// ---------------------------------------------------------------------------
// A caixa de fala (dos DADOS da cópia)
// ---------------------------------------------------------------------------

interface Obj {
  id: string;
  kind: string;
  hidden?: boolean;
  locked?: boolean;
  text?: { autofit: string; paragraphs: { runs: { text: string }[] }[] };
  children?: Obj[];
}
interface SlideJson {
  id: string;
  hidden?: boolean;
  advance?: { tapAnywhere?: boolean };
  objects: Obj[];
  timeline?: { main: { effects: { target: { object: string }; iterate?: unknown }[] }[] };
}

const plainOf = (o: Pick<Obj, 'text'> | undefined): string =>
  o?.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') ?? '';

/** 1º slide visível do ep3 com fala (typewriter numa forma de TOPO com texto ≥ 60 caracteres). */
function findSpeechBox(copy: ProjectCopy): { slide: string; box: string } {
  const project = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as {
    chapters: { id: string; sections: { file: string }[] }[];
  };
  const ep3 = project.chapters.find((c) => c.id === 'ep3');
  for (const s of ep3?.sections ?? []) {
    const file = JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as { slides: SlideJson[] };
    for (const slide of file.slides) {
      if (slide.hidden || !slide.advance?.tapAnywhere || !slide.timeline) continue;
      for (const g of slide.timeline.main) {
        for (const e of g.effects) {
          if (!e.iterate) continue;
          const o = slide.objects.find((x) => x.id === e.target.object);
          if (o?.kind === 'shape' && !o.locked && !o.hidden && o.text?.autofit === 'none' && plainOf(o).length >= 60)
            return { slide: slide.id, box: o.id };
        }
      }
    }
  }
  throw new Error('nenhuma caixa de fala no ep3 da cópia');
}

/**
 * 1ª caixa de texto de TOPO do ep3 com "Redimensionar forma para ajustar o texto" (`autofit:
 * 'shape'`) e ≥ 30 caracteres — o importado mais comum (1.247 corpos `shape` no SUB).
 */
function findShapeFit(copy: ProjectCopy): { slide: string; box: string } | null {
  const project = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as {
    chapters: { id: string; sections: { file: string }[] }[];
  };
  for (const s of project.chapters.find((c) => c.id === 'ep3')?.sections ?? []) {
    const file = JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as { slides: SlideJson[] };
    for (const slide of file.slides) {
      if (slide.hidden) continue;
      const o = slide.objects.find(
        (x) => x.kind === 'shape' && !x.locked && !x.hidden && x.text?.autofit === 'shape' && plainOf(x).length >= 30,
      );
      if (o) return { slide: slide.id, box: o.id };
    }
  }
  return null;
}

const copy = hasLocal ? copyLocalProject('subteste') : null;
const { slide: SLIDE, box: BOX } = copy ? findSpeechBox(copy) : { slide: 'demo.s257', box: 'demo.s257/5' };
const SHAPE_FIT = copy ? findShapeFit(copy) : null;
const project = hasLocal ? 'local/subteste' : 'fixture/minimal';

// ---------------------------------------------------------------------------
// Ajudantes na página
// ---------------------------------------------------------------------------

interface Store {
  getState(): {
    doc: { slides: Record<string, { objects: Obj[] }> } | null;
    selection: { slide: string | null; objects: string[] };
    view: { editingText: string | null; focus: string };
    history: { past: unknown[] };
    undoLabel(): string | null;
    select(sel: { slide?: string; slides?: string[]; objects: string[] }): void;
    setView(v: Record<string, unknown>): void;
  };
}
type Hooked = Window & { __vnboboEditor: { store: Store } };

/** Estado do texto da caixa: documento, editor (se houver) e o que o palco renderizou. */
interface TextState {
  doc: string;
  autofit: string | undefined;
  fontScale: number | undefined;
  lineSpaceReduction: number | undefined;
  editing: string | null;
  editor: string | null;
  stage: string | null;
  hiddenStyle: boolean;
  selectionText: string;
  entries: number;
  /** Altura da forma no documento (pt). */
  h: number;
}

interface Target {
  slide: string;
  box: string;
}

const textState = (page: Page, t: Target = { slide: SLIDE, box: BOX }): Promise<TextState> =>
  page.evaluate(({ slide, box }) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const find = (l: Obj[]): Obj | undefined => {
      for (const o of l) {
        if (o.id === box) return o;
        const c = o.children ? find(o.children) : undefined;
        if (c) return c;
      }
      return undefined;
    };
    const o = find(s.doc?.slides[slide]?.objects ?? []) as
      (Obj & { text?: { autofit: string; fontScale?: number; lineSpaceReduction?: number } }) | undefined;
    const plain = o?.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') ?? '';
    const editor = document.querySelector<HTMLElement>('[data-layer="text"] .nv-text-editor');
    const roots = [
      ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`),
    ];
    const root = roots.find((r) => r.style.opacity === '') ?? roots[roots.length - 1];
    const stage = root?.querySelector<HTMLElement>(`.nv-o[data-nv-id="${box}"] > .nv-c > .nv-text`);
    return {
      doc: plain,
      autofit: o?.text?.autofit,
      fontScale: o?.text?.fontScale,
      lineSpaceReduction: o?.text?.lineSpaceReduction,
      editing: s.view.editingText,
      editor: editor ? editor.innerText : null,
      stage: stage ? stage.innerText : null,
      hiddenStyle: !!document.head.querySelector(`style[data-nv-text-edit="${box}"]`),
      selectionText: window.getSelection()?.toString() ?? '',
      entries: s.history.past.length,
      h: (o as { h?: number } | undefined)?.h ?? 0,
    };
  }, t);

/** Trechos da caixa no documento: quantos, quantos em negrito, o corpo inteiro (JSON) e a história. */
const runsState = (page: Page, t: Target = { slide: SLIDE, box: BOX }) =>
  page.evaluate(({ slide, box }) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const find = (l: Obj[]): Obj | undefined => {
      for (const o of l) {
        if (o.id === box) return o;
        const c = o.children ? find(o.children) : undefined;
        if (c) return c;
      }
      return undefined;
    };
    const o = find(s.doc?.slides[slide]?.objects ?? []);
    const runs = (o?.text?.paragraphs ?? []).flatMap((p) => p.runs as { text: string; bold?: boolean }[]);
    return {
      runs: runs.length,
      bold: runs.filter((r) => r.bold === true).length,
      json: JSON.stringify(o?.text ?? null),
      entries: s.history.past.length,
      undoLabel: s.undoLabel(),
    };
  }, t);

/** Texto sem espaços em branco (editor × documento: quebras de linha/parágrafo saem diferente no DOM). */
const squash = (s: string | null): string => (s ?? '').replace(/\s+/g, '');

/** Centro (tela) de uma palavra de ≥ 4 letras do texto RENDERIZADO da caixa no palco. */
const wordOnStage = (page: Page): Promise<{ x: number; y: number; word: string } | null> =>
  page.evaluate(
    ({ slide, box }) => {
      const root = [
        ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`),
      ].find((r) => r.style.opacity === '');
      const text = root?.querySelector<HTMLElement>(`.nv-o[data-nv-id="${box}"] .nv-text`);
      if (!text) return null;
      const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const t = n.textContent ?? '';
        const m = /(?:^|\s)([A-Za-zÀ-ÿ]{4,})(?=\s)/u.exec(t);
        if (!m) continue;
        const start = (m.index ?? 0) + m[0].length - (m[1] as string).length;
        const range = document.createRange();
        range.setStart(n, start);
        range.setEnd(n, start + (m[1] as string).length);
        const r = range.getBoundingClientRect();
        if (r.width > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2, word: m[1] as string };
      }
      return null;
    },
    { slide: SLIDE, box: BOX },
  );

/** Espera o palco mostrar a caixa com um texto (depois da remontagem) e sem o estilo de edição. */
async function waitStageText(
  page: Page,
  want: (s: TextState) => boolean,
  t: Target = { slide: SLIDE, box: BOX },
  timeoutMs = 10_000,
): Promise<TextState> {
  const t0 = Date.now();
  let st = await textState(page, t);
  while (!want(st) && Date.now() - t0 < timeoutMs) {
    await page.waitForTimeout(100);
    st = await textState(page, t);
  }
  return st;
}

/**
 * Altura do CONTEÚDO do texto (1º parágrafo ao último, com as margens) × altura útil da caixa
 * (`.nv-text`) no palco ou no editor, em px de tela.
 */
const overflowOf = (page: Page, where: 'stage' | 'editor', t: Target = { slide: SLIDE, box: BOX }) =>
  page.evaluate(
    ({ slide, box, where }) => {
      let host: HTMLElement | null = null;
      let ps: HTMLElement[] = [];
      if (where === 'stage') {
        const root = [
          ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`),
        ].find((r) => r.style.opacity === '');
        host = root?.querySelector<HTMLElement>(`.nv-o[data-nv-id="${box}"] > .nv-c > .nv-text`) ?? null;
        ps = host ? ([...host.querySelectorAll('.nv-p')] as HTMLElement[]) : [];
      } else {
        const editor = document.querySelector<HTMLElement>('[data-layer="text"] .nv-text-editor');
        host = editor?.parentElement?.parentElement ?? null; // a caixa de texto (retângulo menos as margens)
        ps = editor ? ([...editor.querySelectorAll(':scope > .nv-ep')] as HTMLElement[]) : [];
      }
      const first = ps[0];
      const last = ps[ps.length - 1];
      if (!host || !first || !last) return null;
      const m = (e: HTMLElement, side: 'marginTop' | 'marginBottom'): number =>
        parseFloat(getComputedStyle(e)[side]) || 0;
      const top = first.getBoundingClientRect().top - m(first, 'marginTop');
      const bottom = last.getBoundingClientRect().bottom + m(last, 'marginBottom');
      return { content: bottom - top, box: host.getBoundingClientRect().height };
    },
    { ...t, where },
  );

/** Seleciona a caixa e põe o foco no palco (como depois de um clique nela). */
async function selectBox(page: Page, t: Target = { slide: SLIDE, box: BOX }): Promise<void> {
  await page.evaluate(({ slide, box }) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    s.select({ slide, slides: [slide], objects: [box] });
  }, t);
  await page.focus('[data-testid="slide-canvas"]');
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

const pct = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? NaN;
};
const median = (xs: readonly number[]): number => pct(xs, 50);
const round = (x: number): number => Math.round(x * 10) / 10;

interface TypingMeasure {
  keys: number;
  /** Event Timing: interações relatadas (≥ 16 ms) e o p95 com as não relatadas contando 16. */
  eventInteractions: number;
  eventP95: number;
  eventMax: number;
  /**
   * Event Timing: o tempo dos TRATADORES (`processingEnd − processingStart`, o maior evento de cada
   * interação relatada) — a parte da latência que é do código da página; o resto é atraso de entrada
   * e de apresentação (quadro), onde a disputa da máquina aparece.
   */
  processingMax: number;
  /** Medida própria: keydown → quadro seguinte. */
  frameP95: number;
  frameMedian: number;
  frameMax: number;
  longTaskMax: number;
}

interface TypingRun extends TypingMeasure {
  load: number;
  /**
   * CONTROLE na MESMA página, logo antes e logo depois: o mesmo texto num `contenteditable` puro (sem
   * o código do editor). A meta vale para máquina ociosa (PLANO_F4 §1.13): execução em que um controle
   * passa da meta = a máquina travou os quadros (outros agentes) — fica registrada, mas não entra na
   * mediana.
   */
  control: { before: TypingMeasure; after: TypingMeasure };
  valid: boolean;
}

/** Um `contenteditable` puro por cima da página (o controle da medida de digitação). */
async function focusControl(page: Page): Promise<void> {
  await page.evaluate(() => {
    let d = document.getElementById('e09-control');
    if (!d) {
      d = document.createElement('div');
      d.id = 'e09-control';
      d.contentEditable = 'true';
      d.style.cssText =
        'position:fixed;left:16px;bottom:16px;width:480px;height:120px;z-index:2147483647;overflow:auto;' +
        'background:#fff;color:#000;font:16px sans-serif;border:1px solid #888';
      document.body.appendChild(d);
    }
    d.textContent = '';
  });
  await page.focus('#e09-control');
}

async function removeControl(page: Page): Promise<void> {
  await page.evaluate(() => document.getElementById('e09-control')?.remove());
}

/** Digita `text` medindo DENTRO da página (Event Timing + keydown → próximo quadro + Long Tasks). */
async function typeMeasured(page: Page, text: string, pauseAt: number): Promise<TypingMeasure> {
  await page.evaluate(() => {
    const w = window as unknown as {
      __e09: { frames: number[]; events: { id: number; dur: number; proc: number }[]; longs: number[]; stop(): void };
    };
    const frames: number[] = [];
    const events: { id: number; dur: number; proc: number }[] = [];
    const longs: number[] = [];
    // só as teclas DIGITADAS: o relato das anteriores (F2, Ctrl+End, foco — medido: um keydown de
    // 20–32 ms de tratador) chega depois e ficaria na conta
    const since = performance.now();
    const po = new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceEventTiming[]) {
        if (e.interactionId && e.startTime >= since)
          events.push({ id: e.interactionId, dur: e.duration, proc: e.processingEnd - e.processingStart });
      }
    });
    po.observe({ type: 'event', durationThreshold: 16, buffered: false } as PerformanceObserverInit);
    const lt = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) longs.push(e.duration);
    });
    try {
      lt.observe({ type: 'longtask', buffered: false });
    } catch {
      /* sem Long Tasks */
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key.length !== 1) return;
      const t0 = e.timeStamp;
      requestAnimationFrame(() => {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => frames.push(performance.now() - t0);
        ch.port2.postMessage(0);
      });
    };
    window.addEventListener('keydown', onKey, { capture: true });
    w.__e09 = {
      frames,
      events,
      longs,
      stop: () => {
        window.removeEventListener('keydown', onKey, { capture: true });
        po.disconnect();
        lt.disconnect();
      },
    };
  });
  await page.keyboard.type(text.slice(0, pauseAt), { delay: 35 });
  await page.waitForTimeout(700); // o despacho pendente (~500 ms ocioso) acontece aqui
  await page.keyboard.type(text.slice(pauseAt), { delay: 35 });
  await page.waitForTimeout(400);
  const raw = await page.evaluate(() => {
    const w = window as unknown as {
      __e09: { frames: number[]; events: { id: number; dur: number; proc: number }[]; longs: number[]; stop(): void };
    };
    w.__e09.stop();
    return { frames: w.__e09.frames, events: w.__e09.events, longs: w.__e09.longs };
  });
  const byInteraction = new Map<number, number>();
  for (const e of raw.events) byInteraction.set(e.id, Math.max(byInteraction.get(e.id) ?? 0, e.dur));
  const reported = [...byInteraction.values()];
  const processingMax = Math.max(0, ...raw.events.map((e) => e.proc));
  const all = [...reported, ...Array(Math.max(0, text.length - reported.length)).fill(EVENT_THRESHOLD_MS)];
  return {
    keys: text.length,
    eventInteractions: reported.length,
    eventP95: round(pct(all, 95)),
    eventMax: round(Math.max(EVENT_THRESHOLD_MS, ...reported)),
    processingMax: round(processingMax),
    frameP95: round(pct(raw.frames, 95)),
    frameMedian: round(median(raw.frames)),
    frameMax: round(Math.max(...raw.frames)),
    longTaskMax: round(Math.max(0, ...raw.longs)),
  };
}

/**
 * A persistência (E02) procura arquivos OPCIONAIS ao abrir (manifesto de gravação, `editor.json`,
 * `patches/editor.json`): 404 neles é esperado na cópia de um importado. O Chromium repete cada
 * falha de recurso no console sem a URL — a URL já está na linha HTTP.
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

const editor = await startEditor({ build: true, ...(copy ? { server: copy.server } : {}) });
const url = `${editor.base}?project=${project}&slide=${SLIDE}`;
const browser = await launchEdge({ headed: args.includes('--headed') });
const summary: Record<string, unknown> = {
  url,
  slide: SLIDE,
  box: BOX,
  mode: editor.mode,
  buildMs: Math.round(editor.buildMs ?? 0),
};
const problems: string[] = [];
const foreign: string[] = [];

async function openPage(slide = SLIDE): Promise<{ page: Page; seen: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const seen = watchProblems(page);
  await page.goto(`${editor.base}?project=${project}&slide=${slide}`);
  const opened = await waitOpened(page);
  if (!opened.ok) problems.push(`abertura com erros: ${JSON.stringify(opened.errors)}`);
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`, { timeout: 60_000 });
  await page.waitForTimeout(1200); // fontes e miniaturas assentam
  return { page, seen };
}

function collect(seen: readonly string[], label: string): void {
  const { own, foreign: f } = classify(seen);
  problems.push(...own.map((p) => `${label}: ${p}`));
  foreign.push(...f);
}

try {
  if (editor.outDir) for (const l of scanBuild(editor.outDir)) problems.push(`texto interno no JS do build: ${l}`);

  // ---- 1. editar uma fala: duplo clique, digitar, Ctrl+Z/Ctrl+Y na edição, Esc, Ctrl+Z no palco
  {
    const { page, seen } = await openPage();
    const original = (await textState(page)).doc;
    const target = await wordOnStage(page);
    if (!target) throw new Error('nenhuma palavra visível na caixa de fala');
    await page.mouse.dblclick(target.x, target.y);
    await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
    await page.waitForTimeout(150);
    const started = await textState(page);
    await page.screenshot({ path: join(outDir, 'editing-word.png') });
    const suffix = ' (editado no E09)';
    await page.keyboard.press('Control+End');
    // sem atraso entre as teclas: o critério aqui é a pilha única (o ritmo real está no passo 2)
    await page.keyboard.type(suffix);
    const typedPending = await textState(page); // ainda pendente (< 500 ms)
    await page.keyboard.press('Control+z'); // descarrega a digitação e desfaz — uma pilha só
    await page.waitForTimeout(150);
    const undone = await textState(page);
    await page.keyboard.press('Control+y');
    await page.waitForTimeout(150);
    const redone = await textState(page);
    await page.screenshot({ path: join(outDir, 'editing-redone.png') });
    await page.keyboard.press('Escape');
    const afterEsc = await waitStageText(page, (s) => !s.hiddenStyle && squash(s.stage) === squash(original + suffix));
    await page.screenshot({ path: join(outDir, 'after-esc.png') });
    await page.keyboard.press('Control+z');
    const afterUndo = await waitStageText(page, (s) => !s.hiddenStyle && squash(s.stage) === squash(original));
    await page.screenshot({ path: join(outDir, 'after-undo.png') });
    const edit = {
      clickedWord: target.word,
      editingStarted: started.editing === BOX,
      selectedOnDoubleClick: started.selectionText,
      pendingWhileTyping: typedPending.doc === original,
      undoInsideEditor: { doc: undone.doc === original, editorEqualsDoc: squash(undone.editor) === squash(undone.doc) },
      redoInsideEditor: {
        doc: redone.doc === original + suffix,
        editorEqualsDoc: squash(redone.editor) === squash(redone.doc),
      },
      esc: {
        left: afterEsc.editing === null,
        doc: afterEsc.doc === original + suffix,
        stageShowsNew: squash(afterEsc.stage) === squash(original + suffix),
        renderedVisible: !afterEsc.hiddenStyle,
      },
      undoOnStage: {
        doc: afterUndo.doc === original,
        stageShowsOriginal: squash(afterUndo.stage) === squash(original),
      },
    };
    summary['edit'] = edit;
    if (!edit.editingStarted) problems.push(`duplo clique não editou a caixa (editingText = ${started.editing})`);
    if (!started.selectionText.trim()) problems.push('duplo clique: nenhuma palavra selecionada no editor');
    else if (started.selectionText.trim() !== target.word)
      summary['editNote'] =
        `duplo clique selecionou "${started.selectionText}" (palavra sob o mouse: "${target.word}")`;
    if (!edit.pendingWhileTyping) problems.push('a digitação foi despachada antes do ocioso (esperado: pendente)');
    for (const [k, v] of Object.entries({
      'Ctrl+Z na edição (documento)': edit.undoInsideEditor.doc,
      'Ctrl+Z na edição (editor = documento)': edit.undoInsideEditor.editorEqualsDoc,
      'Ctrl+Y na edição (documento)': edit.redoInsideEditor.doc,
      'Ctrl+Y na edição (editor = documento)': edit.redoInsideEditor.editorEqualsDoc,
      'Esc sai': edit.esc.left,
      'Esc grava': edit.esc.doc,
      'palco mostra o texto novo': edit.esc.stageShowsNew,
      'texto renderizado visível depois do Esc': edit.esc.renderedVisible,
      'Ctrl+Z no palco devolve o texto': edit.undoOnStage.doc,
      'palco mostra o texto original depois do Ctrl+Z': edit.undoOnStage.stageShowsOriginal,
    }))
      if (!v) problems.push(`edição: ${k} falhou`);
    collect(seen, 'edição');
    await page.close();
  }

  // ---- 1b. atalhos do perfil português: Ctrl+T (Selecionar Tudo DENTRO do texto) + Ctrl+N na edição;
  //          Ctrl+Espaço com a forma selecionada SEM edição (atalho do app → Limpar Toda a Formatação)
  {
    const { page, seen } = await openPage();
    const original = await runsState(page);
    await selectBox(page);
    await page.keyboard.press('F2');
    await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
    await page.keyboard.press('Control+End'); // recolhe a seleção do F2
    const collapsed = (await textState(page)).selectionText;
    // tecla injetada pelo CDP nunca aciona os aceleradores do navegador (contar abas daria 0 de
    // qualquer jeito): o que protege é o keydown sair TRATADO (`defaultPrevented`) — o E03 mediu que
    // isso basta na janela `--app`. Ouvinte na bolha da janela, o ÚLTIMO (depois dos do app)
    await page.evaluate(() => {
      const w = window as unknown as { __e09CtrlT: boolean | null };
      w.__e09CtrlT = null;
      window.addEventListener('keydown', (e) => {
        if (e.ctrlKey && (e.key === 't' || e.key === 'T')) w.__e09CtrlT = e.defaultPrevented;
      });
    });
    const pagesBefore = page.context().pages().length;
    await page.keyboard.press('Control+t');
    await page.waitForTimeout(150);
    const pagesAfter = page.context().pages().length;
    const ctrlTPrevented = await page.evaluate(() => (window as unknown as { __e09CtrlT: boolean | null }).__e09CtrlT);
    const afterT = await textState(page);
    // negrito (perfil português) no texto todo: ALTERNA — se o texto já era negrito, sai; o 2º Ctrl+N
    // devolve, para o Ctrl+Espaço abaixo ter o que limpar
    await page.keyboard.press('Control+n');
    const toggled = await runsState(page);
    if (toggled.bold === 0) await page.keyboard.press('Control+n');
    const bolded = await runsState(page);
    await page.keyboard.press('Escape');
    await waitStageText(page, (s) => s.editing === null && !s.hiddenStyle);
    await selectBox(page);
    await page.keyboard.press('Control+Space');
    await page.waitForTimeout(150);
    const cleared = await runsState(page);
    for (let k = original.entries; k < cleared.entries; k++) await page.keyboard.press('Control+z');
    await page.waitForTimeout(150);
    const back = await runsState(page);
    const allBold = (r: { bold: number; runs: number }): boolean => r.runs > 0 && r.bold === r.runs;
    const shortcuts = {
      ctrlT: {
        selectedAllText: collapsed === '' && squash(afterT.selectionText) === squash(afterT.doc),
        stillEditing: afterT.editing === BOX,
        keydownDefaultPrevented: ctrlTPrevented,
        newBrowserPages: pagesAfter - pagesBefore,
      },
      ctrlN: {
        originalBoldRuns: `${original.bold}/${original.runs}`,
        firstPress: `${toggled.bold}/${toggled.runs}`,
        boldRuns: `${bolded.bold}/${bolded.runs}`,
        entries: bolded.entries - original.entries,
      },
      ctrlSpaceOnShape: {
        boldRuns: `${cleared.bold}/${cleared.runs}`,
        label: cleared.undoLabel,
        entries: cleared.entries - bolded.entries,
      },
      undoBackToOriginal: back.json === original.json,
    };
    summary['shortcuts'] = shortcuts;
    for (const [k, v] of Object.entries({
      'Ctrl+T seleciona o texto todo da caixa em edição': shortcuts.ctrlT.selectedAllText,
      'Ctrl+T não sai da edição': shortcuts.ctrlT.stillEditing,
      // o keydown sai TRATADO: o navegador não age (nem na janela de aplicativo)
      'Ctrl+T sai com defaultPrevented (o navegador não abre aba/janela)': ctrlTPrevented === true,
      // alterna no texto TODO: tudo negrito → nada; senão → tudo
      'Ctrl+N depois do Ctrl+T alterna o negrito do texto todo':
        toggled.entries === original.entries + 1 && (allBold(original) ? toggled.bold === 0 : allBold(toggled)),
      'Ctrl+N de novo deixa o texto todo em negrito': allBold(bolded),
      'Ctrl+Espaço na forma tira o negrito de todos os trechos': cleared.runs > 0 && cleared.bold === 0,
      'Ctrl+Espaço = 1 entrada "Limpar Toda a Formatação"':
        shortcuts.ctrlSpaceOnShape.entries === 1 && cleared.undoLabel === 'Limpar Toda a Formatação',
      'Ctrl+Z (uma vez por entrada) volta o texto original': shortcuts.undoBackToOriginal,
    }))
      if (!v) problems.push(`atalhos: ${k} falhou`);
    collect(seen, 'atalhos');
    await page.close();
  }

  // ---- 1c. a edição convive com o resto da janela (achados da revisão adversarial, 14/10):
  //          (a) Substituir Tudo do painel Localizar clicado < 500 ms depois de digitar não perde a
  //          digitação; (b) Esc com a dica de um botão (Negrito da faixa, Desfazer da barra de Acesso
  //          Rápido) visível sob o mouse sai no 1º toque; (c) Selecionar Tudo da FAIXA com o texto em
  //          edição não deixa estado misto (sai da edição, grava o digitado, os objetos selecionados)
  {
    const startEditing = async (page: Page): Promise<void> => {
      await selectBox(page);
      await page.keyboard.press('F2');
      await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
      await page.keyboard.press('Control+End');
    };
    const coexist: Record<string, unknown> = {};
    // (a) Substituir Tudo com digitação PENDENTE
    {
      const { page, seen } = await openPage();
      const original = await textState(page);
      const word = /[A-Za-zÀ-ÿ]{4,}/u.exec(original.doc)?.[0] ?? '';
      await selectBox(page);
      await page.keyboard.press('Control+u'); // Substituir (perfil português)
      await page.waitForSelector('#nv-find-replace', { timeout: 10_000 });
      await page.fill('#nv-find-query', word);
      await page.fill('#nv-find-replace', 'TROCADO');
      await page.waitForTimeout(800);
      const btn = page.getByTestId('find-pane').getByRole('button', { name: /^Substituir Tudo/ });
      const bb = await btn.boundingBox();
      if (!word || !bb) problems.push('convivência: painel Substituir sem o botão "Substituir Tudo" ou sem palavra');
      else {
        await startEditing(page);
        await page.evaluate(
          ({ slide, box }) => {
            const w = window as unknown as Hooked & { __e09r: { key: number; down: number; docAtDown: string } };
            w.__e09r = { key: 0, down: 0, docAtDown: '' };
            window.addEventListener('keydown', () => (w.__e09r.key = performance.now()), { capture: true });
            window.addEventListener(
              'pointerdown',
              () => {
                w.__e09r.down = performance.now();
                const s = w.__vnboboEditor.store.getState();
                const o = s.doc?.slides[slide]?.objects.find((x) => x.id === box);
                w.__e09r.docAtDown =
                  o?.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') ?? '';
              },
              { capture: true },
            );
          },
          { slide: SLIDE, box: BOX },
        );
        const suffix = ' pendente';
        await page.keyboard.type(suffix);
        await page.waitForTimeout(80);
        await page.mouse.click(bb.x + bb.width / 2, bb.y + bb.height / 2);
        await page.waitForTimeout(1500);
        const t = await page.evaluate(
          () => (window as unknown as { __e09r: { key: number; down: number; docAtDown: string } }).__e09r,
        );
        const after = await textState(page);
        const labels = await page.evaluate(() =>
          (
            window as unknown as {
              __vnboboEditor: { store: { getState(): { history: { past: { label: string }[] } } } };
            }
          ).__vnboboEditor.store
            .getState()
            .history.past.map((e) => e.label),
        );
        const replace = {
          word,
          keyToClickMs: Math.round(t.down - t.key),
          pendingAtClick: !t.docAtDown.includes(suffix.trim()),
          keptTyping: after.doc.endsWith(suffix),
          replaced: after.doc.includes('TROCADO') && !after.doc.includes(word),
          editorEqualsDoc: after.editor === null || squash(after.editor) === squash(after.doc),
          labels,
        };
        coexist['replaceAllWhileTyping'] = replace;
        if (!(replace.keyToClickMs < 500 && replace.pendingAtClick))
          summary['coexistNote'] =
            `Substituir Tudo: o clique saiu ${replace.keyToClickMs} ms depois da tecla (a digitação já não estava pendente)`;
        for (const [k, v] of Object.entries({
          'Substituir Tudo < 500 ms depois de digitar mantém a digitação': replace.keptTyping,
          'Substituir Tudo troca a palavra': replace.replaced,
          'editor = documento depois do Substituir Tudo': replace.editorEqualsDoc,
        }))
          if (!v) problems.push(`convivência: ${k} falhou (${JSON.stringify(replace)})`);
      }
      collect(seen, 'convivência (Substituir)');
      await page.close();
    }
    // (b) Esc com a dica do botão visível (mouse PARADO sobre Negrito / Desfazer)
    {
      const { page, seen } = await openPage();
      const tooltips = (): Promise<number> =>
        page.evaluate(
          () =>
            [...document.querySelectorAll<HTMLElement>('[role="tooltip"]')].filter((t) => {
              const r = t.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && getComputedStyle(t).visibility !== 'hidden';
            }).length,
        );
      const esc: Record<string, unknown> = {};
      for (const [name, selector, prep] of [
        ['ribbonBold', '[data-command="text.bold"] >> nth=0', 'Shift+Home'],
        ['quickAccessUndo', '[data-command="edit.undo"] >> nth=0', ''],
      ] as const) {
        await startEditing(page);
        await page.keyboard.type(' x');
        await page.waitForTimeout(700); // uma entrada para o Desfazer ter o que desfazer
        if (prep) await page.keyboard.press(prep);
        await page.click(selector);
        await page.waitForTimeout(1200); // a dica aparece com o mouse parado
        const tips = await tooltips();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        const st = await textState(page);
        esc[name] = { visibleTooltips: tips, leftOnFirstEsc: st.editing === null };
        if (st.editing !== null) {
          problems.push(`convivência: Esc com a dica de "${name}" visível não saiu da edição no 1º toque`);
          await page.keyboard.press('Escape');
        }
        await page.mouse.move(5, 890);
      }
      coexist['escWithTooltip'] = esc;
      if (!Object.values(esc).some((e) => (e as { visibleTooltips: number }).visibleTooltips > 0))
        summary['coexistEscNote'] = 'nenhuma dica ficou visível: o Esc não foi exercitado com a dica';
      collect(seen, 'convivência (Esc)');
      await page.close();
    }
    // (c) Selecionar Tudo da FAIXA (Página Inicial › Selecionar ▾) com o texto em edição
    {
      const { page, seen } = await openPage();
      const original = await textState(page);
      await startEditing(page);
      await page.keyboard.type(' Q');
      const item = page.locator('[data-testid="ribbon"] [data-command="object.selectAll"]').first();
      let how = 'direto';
      if (!(await item.isVisible().catch(() => false))) {
        how = 'menu';
        await page
          .getByTestId('ribbon')
          .getByRole('button', { name: /^Selecionar/ })
          .first()
          .click();
        await page.waitForTimeout(300);
      }
      await page.locator('[data-command="object.selectAll"]').first().click();
      const after = await waitStageText(page, (s) => s.editing === null && !s.hiddenStyle);
      const selected = await page.evaluate(
        () => (window as unknown as Hooked).__vnboboEditor.store.getState().selection.objects.length,
      );
      const selAll = {
        how,
        leftEditing: after.editing === null,
        typedSaved: after.doc === `${original.doc} Q`,
        selectedObjects: selected,
        renderedVisible: !after.hiddenStyle,
      };
      coexist['ribbonSelectAll'] = selAll;
      for (const [k, v] of Object.entries({
        'Selecionar Tudo da faixa sai da edição': selAll.leftEditing,
        'Selecionar Tudo da faixa grava o digitado': selAll.typedSaved,
        'Selecionar Tudo da faixa seleciona os objetos': selAll.selectedObjects > 1,
        'texto renderizado visível depois do Selecionar Tudo': selAll.renderedVisible,
      }))
        if (!v) problems.push(`convivência: ${k} falhou (${JSON.stringify(selAll)})`);
      collect(seen, 'convivência (Selecionar Tudo)');
      await page.close();
    }
    summary['coexist'] = coexist;
  }

  // ---- 2. latência de digitação (200 caracteres; mediana de 3 execuções VÁLIDAS — controle na mesma página)
  const runs: TypingRun[] = [];
  const text200 = ` ${typed(199)}`;
  for (let attempt = 0; attempt < MAX_TYPING_ATTEMPTS && runs.filter((r) => r.valid).length < RUNS; attempt++) {
    const load = await machineLoad();
    const { page, seen } = await openPage();
    const original = (await textState(page)).doc;
    await focusControl(page);
    const before = await typeMeasured(page, text200, 100);
    await removeControl(page);
    await selectBox(page);
    await page.keyboard.press('F2');
    await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
    await page.keyboard.press('Control+End');
    const r = await typeMeasured(page, text200, 100);
    await page.keyboard.press('Escape');
    const after = await waitStageText(page, (s) => s.editing === null && !s.hiddenStyle);
    if (after.doc !== original + text200)
      problems.push(`execução ${attempt + 1}: o texto digitado não chegou inteiro ao documento`);
    if (attempt === 0) await page.screenshot({ path: join(outDir, 'typed-200.png') });
    await focusControl(page);
    const afterCtl = await typeMeasured(page, text200, 100);
    await removeControl(page);
    const valid = before.eventP95 <= INPUT_P95_GOAL_MS && afterCtl.eventP95 <= INPUT_P95_GOAL_MS;
    runs.push({ ...r, load, control: { before, after: afterCtl }, valid });
    collect(seen, `digitação ${attempt + 1}`);
    await page.close();
  }
  const valid = runs.filter((r) => r.valid);
  const p95s = valid.map((r) => r.eventP95);
  summary['typing'] = {
    runs,
    attempts: runs.length,
    validRuns: valid.length,
    eventP95MedianOf3: valid.length ? round(median(p95s)) : null,
    frameP95MedianOf3: valid.length ? round(median(valid.map((r) => r.frameP95))) : null,
    // transparência: a mediana do p95 do editor em TODAS as tentativas (com a máquina travando ou não)
    eventP95MedianAllAttempts: round(median(runs.map((r) => r.eventP95))),
    processingMax: round(Math.max(0, ...runs.map((r) => r.processingMax))),
    goalMs: INPUT_P95_GOAL_MS,
  };
  if (valid.length < RUNS)
    problems.push(
      `digitação: INCONCLUSIVO — só ${valid.length} de ${runs.length} execuções com a máquina livre (o controle ` +
        `passou de ${INPUT_P95_GOAL_MS} ms nas outras: ${runs.map((r) => `${r.control.before.eventP95}/${r.control.after.eventP95}`).join(', ')} ms)`,
    );
  else if (median(p95s) > INPUT_P95_GOAL_MS)
    problems.push(
      `digitação: p95 (Event Timing, mediana de ${RUNS} válidas) = ${round(median(p95s))} ms > ${INPUT_P95_GOAL_MS} ms`,
    );

  // ---- 3. "Reduzir o texto quando houver excesso" pelo menu de contexto + 240 caracteres
  {
    const { page, seen } = await openPage();
    await selectBox(page);
    const rect = await page.evaluate(
      ({ slide, box }) => {
        const root = [
          ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`),
        ].find((r) => r.style.opacity === '');
        const r = root?.querySelector<HTMLElement>(`.nv-o[data-nv-id="${box}"] .nv-text`)?.getBoundingClientRect();
        return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
      },
      { slide: SLIDE, box: BOX },
    );
    if (!rect) throw new Error('caixa de fala fora do palco');
    await page.mouse.click(rect.x, rect.y, { button: 'right' });
    const menu = page.locator('[data-testid="context-menu-object"]');
    const menuShown = await menu
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    if (menuShown) {
      await page.screenshot({ path: join(outDir, 'context-menu.png') });
      await menu.locator('[data-command="text.autofitShrink"]').click();
    } else problems.push('menu de contexto do objeto não abriu');
    await page.waitForTimeout(200);
    const before = await textState(page);
    if (before.autofit !== 'normal')
      problems.push(`"Reduzir o texto" não ligou o autoajuste (autofit = ${before.autofit})`);
    await selectBox(page);
    await page.keyboard.press('F2'); // tudo selecionado: o que se digita SUBSTITUI
    await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
    const text = typed(240);
    await page.keyboard.type(text, { delay: 5 });
    await page.waitForTimeout(900); // despacho com a medida (fontScale) e o editor reescalado
    const inEditor = await overflowOf(page, 'editor');
    await page.screenshot({ path: join(outDir, 'reduce-editing.png') });
    await page.keyboard.press('Escape');
    const after = await waitStageText(
      page,
      (s) => s.editing === null && !s.hiddenStyle && squash(s.stage) === squash(text),
    );
    await page.waitForTimeout(300);
    const onStage = await overflowOf(page, 'stage');
    await page.screenshot({ path: join(outDir, 'reduce-stage.png') });
    // CONTROLE: o mesmo texto com "Não Ajustar Automaticamente" (menu de contexto) transborda
    await page.mouse.click(rect.x, rect.y, { button: 'right' });
    let control: { content: number; box: number } | null = null;
    if (
      await menu.waitFor({ timeout: 5000 }).then(
        () => true,
        () => false,
      )
    ) {
      await menu.locator('[data-command="text.autofitNone"]').click();
      await waitStageText(page, (s) => s.autofit === 'none' && s.fontScale === undefined);
      await page.waitForTimeout(600); // o palco remonta com a escala 1
      control = await overflowOf(page, 'stage');
      await page.screenshot({ path: join(outDir, 'reduce-control-none.png') });
    }
    const fits = (o: { content: number; box: number } | null): boolean => !!o && o.content <= o.box + 1;
    summary['reduce'] = {
      menuShown,
      chars: text.length,
      autofit: after.autofit,
      fontScale: after.fontScale ?? 1,
      lineSpaceReduction: after.lineSpaceReduction ?? 0,
      stage: onStage && { contentPx: round(onStage.content), boxPx: round(onStage.box), fits: fits(onStage) },
      editor: inEditor && { contentPx: round(inEditor.content), boxPx: round(inEditor.box), fits: fits(inEditor) },
      // controle: sem o autoajuste (escala 1) o mesmo texto não cabe
      withoutReduce: control && { contentPx: round(control.content), boxPx: round(control.box), fits: fits(control) },
    };
    if (after.doc !== text) problems.push('Reduzir: o texto digitado não chegou ao documento');
    if (!fits(onStage)) problems.push(`Reduzir: o texto renderizado transborda (${JSON.stringify(onStage)})`);
    if (!fits(inEditor)) problems.push(`Reduzir: o editor no lugar transborda (${JSON.stringify(inEditor)})`);
    if (!(after.fontScale !== undefined && after.fontScale < 1))
      summary['reduceNote'] = 'o texto coube sem reduzir (fontScale = 1): o teste não exercitou a redução';
    else if (!control) problems.push('Reduzir: o controle "Não Ajustar Automaticamente" não rodou');
    else if (fits(control))
      problems.push(
        `Reduzir: a escala ${after.fontScale} foi gravada, mas o texto cabia na escala 1 (${JSON.stringify(control)})`,
      );
    collect(seen, 'reduzir');
    await page.close();
  }

  // ---- 4. "Redimensionar forma para ajustar o texto": uma linha a mais → a altura MEDIDA vai junto
  if (SHAPE_FIT) {
    const t = SHAPE_FIT;
    const { page, seen } = await openPage(t.slide);
    const before = await textState(page, t);
    const box0 = await overflowOf(page, 'stage', t);
    await selectBox(page, t);
    await page.keyboard.press('F2');
    await page.waitForSelector('[data-layer="text"] .nv-text-editor', { timeout: 10_000 });
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    const line = 'Uma linha a mais para a caixa crescer junto com o texto.';
    await page.keyboard.type(line, { delay: 5 });
    await page.keyboard.press('Escape');
    const after = await waitStageText(
      page,
      (s) => s.editing === null && !s.hiddenStyle && squash(s.stage) === squash(`${before.doc}\n${line}`),
      t,
    );
    await page.waitForTimeout(300);
    const box1 = await overflowOf(page, 'stage', t);
    await page.screenshot({ path: join(outDir, 'shape-fit.png') });
    // uma entrada por "rajada" de digitação (coalescência `text:<id>` em até 1 s): sob carga alta uma
    // pausa > 500 ms no meio da digitação vira 2 entradas — desfaz tantas quantas a edição criou
    const created = after.entries - before.entries;
    for (let k = 0; k < created; k++) await page.keyboard.press('Control+z');
    const undone = await waitStageText(page, (s) => s.h === before.h && squash(s.stage) === squash(before.doc), t);
    // a caixa ABRAÇA o texto: a altura útil = a altura do conteúdo (arredondamento de layout)
    const hugs = (o: { content: number; box: number } | null): boolean => !!o && Math.abs(o.box - o.content) <= 2;
    summary['shapeFit'] = {
      ...t,
      h: { before: round(before.h), after: round(after.h), undone: round(undone.h) },
      stageBefore: box0 && { contentPx: round(box0.content), boxPx: round(box0.box) },
      stageAfter: box1 && { contentPx: round(box1.content), boxPx: round(box1.box), hugs: hugs(box1) },
      historyEntries: created,
      undoneToStart: undone.entries === before.entries,
    };
    if (!(after.h > before.h)) problems.push(`autoajuste da forma: a altura não cresceu (${before.h} → ${after.h})`);
    if (!hugs(box1)) problems.push(`autoajuste da forma: a caixa não abraça o texto (${JSON.stringify(box1)})`);
    if (undone.h !== before.h || undone.doc !== before.doc)
      problems.push('autoajuste da forma: Ctrl+Z não voltou texto e altura');
    collect(seen, 'autoajuste da forma');
    await page.close();
  }
} finally {
  await browser.close();
  await editor.close();
  copy?.cleanup();
}
summary['problems'] = problems;
summary['foreignProblems'] = [...new Set(foreign)];
writeFileSync(join(outDir, 'E09.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nE09 FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nE09 OK. Prints em ${outDir}`);
