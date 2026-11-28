/**
 * Cenário do E01 (NÚCLEO DO DOCUMENTO) no MICROSOFT EDGE (`e2e/support.ts`).
 *
 * Parte 1 — BUILD DE PRODUÇÃO + CÓPIA do SUB (`?chapter=ep3`; `--runs` execuções, padrão 3, cada
 * uma numa página nova; números = mediana/p95; carga da máquina registrada):
 *  1. o índice de referências AQUECE sozinho em fatias ociosas depois de abrir (`refsReady()`):
 *     tempo da abertura até ficar pronto e as Long Tasks nesse intervalo;
 *  2. Delete no slide do ep3 com MAIS links de entrada (achado aqui, no Node, na cópia): numa
 *     página LOGO depois de abrir ("frio") e noutra DEPOIS do aquecimento — keydown → store
 *     dentro da página; links redirecionados (nenhum slide de origem aponta mais para ele), save
 *     redirecionado, Ctrl+Z volta tudo;
 *  3. comando comum e desfazer pelo TECLADO: 10× (Ctrl+M → Ctrl+Z) e 10× (Ctrl+D → Ctrl+Z) por
 *     execução, keydown → store dentro da página (p95) E, separado, só o núcleo (`dispatch`/`undo`
 *     do store cronometrados — `wrapCore`), com a carga da máquina medida durante as teclas;
 *  4. links relativos (1ª execução), pelo caminho do usuário: clique na miniatura do slide logo antes
 *     de um "voltar" com "Slide anterior" → Ctrl+M pelo TECLADO → a barra mostra o aviso e o BOTÃO
 *     "Fixar destino antigo" (`[data-testid=message-action]`, do E03) → CLIQUE do mouse nele →
 *     converte o link em `goto` numa ENTRADA e o botão some → clique na miniatura + Ctrl+Z desfaz
 *     SÓ o Fixar (o link volta a `prev`, o slide novo fica) → Ctrl+Z tira o slide novo; aviso
 *     VELHO: Ctrl+M de novo → Ctrl+Z → o aviso e o botão saem da tela e o ID guardado não age.
 *
 * Parte 2 — servidor de DESENVOLVIMENTO + fixture `minimal` (funcional; os comandos do núcleo são
 * importados do FONTE pelo próprio Vite — `import('/src/doc/commands/…')` —, os mesmos do app):
 *  5. TRANSAÇÃO: 60 prévias de mover uma forma → o palco mostra a prévia e a história não muda;
 *     Cancelar → documento IGUAL (mesma referência) e o palco volta; de novo + OK → UMA entrada;
 *     Ctrl+Z volta;
 *  6. SEÇÕES: Adicionar Seção num slide → cabeçalho na faixa de miniaturas; Renomear; Remover Seção
 *     (os slides vão para a anterior; a dica do Desfazer diz "Desfazer Remover Seção") — três
 *     Ctrl+Z devolvem o projeto igual;
 *  7. REPARENTAR: forma para dentro de um grupo → a caixa dela NA TELA não muda (±0,5 pt do slide);
 *     Ctrl+Z;
 *  8. Informações do projeto: o título novo aparece na janela; Ctrl+Z;
 *  9. CAPA num slide + Delete desse slide nas miniaturas: a capa volta à automática, o aviso aparece
 *     na tela, a integridade ESTRITA (a do `vnbobo build`) fica sem erro; Ctrl+Z devolve os dois.
 * Falha com erro de console/página/HTTP, com texto interno no JS do build ou com critério violado
 * (os 404 das sondagens do E02 vão para `foreign`); cão de guarda por parte e até 3 tentativas de
 * build (o fonte de outras tarefas pode estar no meio de uma edição).
 *
 * Uso: `node packages/editor/e2e/E01-core.ts [--headed] [--runs 3] [--skip-dev] [--skip-prod]`
 * (sem `local/`, só a parte 2). Saída: `local/.cache/editor/E01/` (`E01.json` + prints).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  forEachAction,
  forEachReference,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { Browser, Page } from 'playwright-core';
import type { EditorStore } from '../src/doc/store.ts';
import {
  copyLocalProject,
  launchEdge,
  measureInPage,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type InPageTiming,
} from './support.ts';

const args = process.argv.slice(2);
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
const HEADED = args.includes('--headed');
const SKIP_DEV = args.includes('--skip-dev');
const SKIP_PROD = args.includes('--skip-prod');
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const outDir = outDirFor('E01');

type Hooked = Window & { __vnboboEditor: { store: EditorStore; opened: unknown } };
/** O que o script de início da página guarda (`installProbe`). */
interface Probe {
  opened: number | null;
  ready: number | null;
  longTasks: [number, number][];
}
type Probed = Window & { __e01: Probe };

const summary: Record<string, unknown> = { runs: RUNS };
const problems: string[] = [];
const fail = (text: string): void => void problems.push(text);
/** Último passo começado (o cão de guarda diz onde a página parou de responder). */
let lastStep = '';
const mark = (label: string): void => {
  lastStep = label;
  console.error(`[E01 ${new Date().toTimeString().slice(0, 8)}] ${label}`);
};

/**
 * Roda uma parte com prazo: o `page.evaluate` não tem tempo limite, e o servidor de
 * desenvolvimento serve o código que OUTRAS tarefas estão editando agora (um laço infinito
 * passageiro deixaria o cenário parado para sempre). Estourou = problema com o último passo.
 */
async function watchdog(label: string, ms: number, run: () => Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const work = run();
  work.catch(() => undefined); // a rejeição depois do prazo não derruba o processo
  const late = new Promise<'late'>((done) => (timer = setTimeout(() => done('late'), ms)));
  const r = await Promise.race([work, late]);
  clearTimeout(timer);
  if (r === 'late') fail(`${label}: parou em "${lastStep}" por mais de ${ms / 1000} s (página sem resposta?)`);
}

/** Problemas de OUTRAS tarefas (registrados no resumo e nos Pedidos; não reprovam o E01). */
const foreign: string[] = [];

/**
 * Sondagens da abertura do E02 (`.novelo-save.json`, `editor.json`, `patches/editor.json`) que
 * respondem 404 quando o arquivo não existe — o Edge registra cada uma também como erro de console
 * (sem a URL). Saem dos problemas do E01 (pedido ao E02: abrir sem 404); o resto continua valendo.
 */
const E02_PROBE = /^HTTP 404 .*\/fs\/(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;
const CONSOLE_404 = 'console: Failed to load resource: the server responded with a status of 404 (Not Found)';
function report(where: string, seen: readonly string[]): void {
  const probes = seen.filter((p) => E02_PROBE.test(p));
  foreign.push(...probes.map((p) => `${where}: ${p}`));
  let unmatched = probes.length;
  for (const p of seen) {
    if (E02_PROBE.test(p)) continue;
    if (p === CONSOLE_404 && unmatched > 0) {
      unmatched--;
      continue;
    }
    fail(`${where}: ${p}`);
  }
}

// ---------------------------------------------------------------------------
// Contas
// ---------------------------------------------------------------------------

const pct = (xs: readonly number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))] ?? NaN;
};
const median = (xs: readonly number[]): number => pct(xs, 50);
const round = (x: number): number => Math.round(x * 10) / 10;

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
// Alvos achados na CÓPIA do SUB (Node)
// ---------------------------------------------------------------------------

interface SubTargets {
  /** Slide do ep3 com mais links de entrada (não é início nem Pausa). */
  linked: { id: SlideId; links: number; sources: SlideId[] };
  /** Slide com "Slide anterior" (`prev`) num botão e o slide logo antes dele no capítulo. */
  relative: { slide: SlideId; before: SlideId } | null;
  /** Slide de conteúdo do ep3 para Ctrl+M/Ctrl+D. */
  content: SlideId;
}

function subTargets(dir: string): SubTargets {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const slides = new Map<SlideId, Slide>();
  for (const c of project.chapters) {
    for (const s of c.sections) {
      const file = JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile;
      for (const sl of file.slides) slides.set(sl.id, sl);
    }
  }
  const incoming = new Map<SlideId, SlideId[]>();
  for (const [sid, s] of slides) {
    forEachReference(s, (ref) => {
      if (ref.definition || ref.kind !== 'slide' || ref.id === sid) return;
      incoming.set(ref.id, [...(incoming.get(ref.id) ?? []), sid]);
    });
  }
  const ep3 = project.chapters.find((c) => c.id === 'ep3');
  if (!ep3) throw new Error('o SUB copiado não tem o ep3');
  const ep3Ids = ep3.sections.flatMap((s) => s.slides);
  const protectedIds = new Set([ep3.start, ep3.pauseSlide, project.start]);
  let linked: SubTargets['linked'] | null = null;
  for (const id of ep3Ids) {
    const from = incoming.get(id) ?? [];
    if (protectedIds.has(id) || !from.length) continue;
    if (!linked || from.length > linked.links) linked = { id, links: from.length, sources: [...new Set(from)] };
  }
  if (!linked) throw new Error('nenhum slide do ep3 com links de entrada');
  let relative: SubTargets['relative'] = null;
  for (const c of project.chapters) {
    const ids = c.sections.flatMap((s) => s.slides);
    for (let i = 1; i < ids.length && !relative; i++) {
      const s = slides.get(ids[i] as SlideId);
      if (!s) continue;
      let hit = false;
      forEachAction(s, (a, site) => void (hit ||= a.do === 'prev' && site.where === 'object.click'));
      if (hit) relative = { slide: s.id, before: ids[i - 1] as SlideId };
    }
    if (relative) break;
  }
  const content = ep3Ids.find((id) => (slides.get(id)?.objects.length ?? 0) >= 5) ?? ep3.start;
  return { linked, relative, content };
}

// ---------------------------------------------------------------------------
// Na página
// ---------------------------------------------------------------------------

/**
 * Script de início: Long Tasks (com `buffered`) e o instante em que a abertura termina e em que o
 * índice de referências fica pronto (`refsReady()`), por sondagem a cada 10 ms.
 */
function installProbe(): void {
  const w = window as unknown as Probed & Partial<Hooked>;
  const probe: Probe = { opened: null, ready: null, longTasks: [] };
  w.__e01 = probe;
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) probe.longTasks.push([e.startTime, e.duration]);
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* sem Long Tasks */
  }
  const iv = setInterval(() => {
    const hook = w.__vnboboEditor;
    if (!hook) return;
    if (probe.opened === null && hook.opened) probe.opened = performance.now();
    if (probe.opened !== null && hook.store.getState().refsReady()) {
      probe.ready = performance.now();
      clearInterval(iv);
    }
  }, 10);
}

/**
 * Mede SÓ o núcleo (`dispatch`/`undo` do store — o código do E01) trocando as ações do estado por
 * versões cronometradas. O "keydown → store" do `measureInPage` soma também o caminho da interface
 * (roteamento do atalho, `flushPending`, ouvintes síncronos do store de outras áreas): os dois
 * números vão separados para o CONTRACT (revisão do E01).
 */
function wrapCore(): void {
  type Timed = { dispatch: number[]; undo: number[] };
  const w = window as unknown as Hooked & { __e01core?: Timed };
  if (w.__e01core) return;
  const timed: Timed = { dispatch: [], undo: [] };
  w.__e01core = timed;
  const store = w.__vnboboEditor.store;
  const { dispatch, undo } = store.getState();
  store.setState({
    dispatch: ((cmd, a, o) => {
      const t0 = performance.now();
      const r = dispatch(cmd, a, o);
      timed.dispatch.push(performance.now() - t0);
      return r;
    }) as typeof dispatch,
    undo: () => {
      const t0 = performance.now();
      const r = undo();
      timed.undo.push(performance.now() - t0);
      return r;
    },
  });
}

/** Seleciona um slide com o foco na faixa de miniaturas e espera o palco mostrá-lo. */
async function selectSlide(page: Page, id: SlideId): Promise<void> {
  await page.evaluate((slide) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    s.select({ slide, slides: [slide], objects: [] });
    s.setView({ focus: 'slides' });
  }, id);
  await page.waitForFunction(
    (slide) =>
      [
        ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`),
      ].some((el) => el.style.opacity === ''),
    id,
    { timeout: 30_000 },
  );
}

/** Estado resumido do documento para as conferências. */
const docFacts = (page: Page, ids: { gone?: SlideId; sources?: readonly SlideId[]; json?: SlideId }) =>
  page.evaluate((q) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const doc = s.doc;
    if (!doc) return null;
    const count = doc.project.chapters.reduce((n, c) => n + c.sections.reduce((k, x) => k + x.slides.length, 0), 0);
    const gone = q.gone;
    return {
      slides: count,
      entries: s.history.past.length,
      topLabel: s.history.past[s.history.past.length - 1]?.label ?? null,
      exists: gone ? Boolean(doc.slides[gone]) : null,
      redirect: gone ? (doc.project.redirects?.slides?.[gone] ?? null) : null,
      stillLinking: gone
        ? (q.sources ?? []).filter((id) => JSON.stringify(doc.slides[id] ?? '').includes(`"${gone}"`))
        : [],
      json: q.json ? JSON.stringify(doc.slides[q.json] ?? null) : null,
      lastMessage: s.messages[s.messages.length - 1]?.text ?? null,
      refsReady: s.refsReady(),
    };
  }, ids);

const countOf = (text: string, needle: string): number => text.split(needle).length - 1;

async function openSub(browser: Browser, base: string): Promise<{ page: Page; problems: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const seen = watchProblems(page);
  await page.addInitScript(installProbe);
  await page.goto(`${base}?project=local/subteste&chapter=ep3`);
  const opened = await waitOpened(page);
  if (!opened.ok) fail(`abertura com erros: ${JSON.stringify(opened.errors)}`);
  return { page, problems: seen };
}

// ---------------------------------------------------------------------------
// Parte 1: produção + SUB
// ---------------------------------------------------------------------------

async function partProduction(browser: Browser): Promise<void> {
  const copy = copyLocalProject('subteste');
  const targets = subTargets(copy.dir);
  summary['targets'] = targets;
  // o build pega o fonte de TODAS as tarefas: no meio da edição de outra ele pode falhar — de novo
  // até 3 vezes (30 s entre elas)
  let editor: Awaited<ReturnType<typeof startEditor>> | null = null;
  for (let k = 1; !editor; k++) {
    try {
      mark(`produção: build (${k}ª tentativa)`);
      editor = await startEditor({ build: true, server: copy.server });
    } catch (e) {
      if (k >= 3) {
        copy.cleanup();
        throw e;
      }
      await new Promise((r) => setTimeout(r, 30_000));
    }
  }
  summary['buildMs'] = editor.buildMs ? Math.round(editor.buildMs) : undefined;
  if (editor.outDir) for (const l of scanBuild(editor.outDir)) fail(`texto interno no JS do build: ${l}`);
  const runs: Record<string, unknown>[] = [];
  const cmdStore: number[] = [];
  const undoStore: number[] = [];
  const coreDispatch: number[] = [];
  const coreUndo: number[] = [];
  try {
    for (let r = 0; r < RUNS; r++) {
      const run: Record<string, unknown> = { load: await machineLoad() };
      runs.push(run);

      // 2a. Delete LOGO depois de abrir (o aquecimento pode não ter terminado)
      {
        mark(`produção ${r + 1}: Delete logo depois de abrir`);
        const { page, problems: seen } = await openSub(browser, editor.base);
        await selectSlide(page, targets.linked.id);
        const before = await docFacts(page, { gone: targets.linked.id });
        const t = await measureInPage(page, 'Delete');
        const after = await docFacts(page, { gone: targets.linked.id, sources: targets.linked.sources });
        run['deleteRightAfterOpen'] = { storeMs: round(t.storeMs), refsReadyBefore: before?.refsReady ?? null };
        if (after?.exists !== false) fail(`execução ${r + 1}: Delete (frio) não excluiu o slide`);
        report(`execução ${r + 1} (frio)`, seen);
        await page.close();
      }

      mark(`produção ${r + 1}: aquecimento`);
      // 1. aquecimento + 2b. Delete depois do aquecimento + 3. Ctrl+M/Ctrl+D/Ctrl+Z
      const { page, problems: seen } = await openSub(browser, editor.base);
      await page.waitForFunction(() => (window as unknown as Probed).__e01.ready !== null, null, { timeout: 60_000 });
      const probe = await page.evaluate(() => (window as unknown as Probed).__e01);
      const warmMs = (probe.ready ?? 0) - (probe.opened ?? 0);
      const inWarm = probe.longTasks.filter(
        ([start, dur]) => start + dur >= (probe.opened ?? 0) && start <= (probe.ready ?? 0),
      );
      run['warm'] = {
        msAfterOpen: round(warmMs),
        longTasks: inWarm.length,
        longestTaskMs: round(Math.max(0, ...inWarm.map(([, d]) => d))),
      };

      mark(`produção ${r + 1}: Delete depois do aquecimento`);
      await selectSlide(page, targets.linked.id);
      const t: InPageTiming = await measureInPage(page, 'Delete');
      const after = await docFacts(page, { gone: targets.linked.id, sources: targets.linked.sources });
      run['deleteAfterWarm'] = { storeMs: round(t.storeMs), stageMs: round(t.stageMs), message: after?.lastMessage };
      if (after?.exists !== false) fail(`execução ${r + 1}: Delete não excluiu o slide`);
      if (after?.stillLinking.length)
        fail(`execução ${r + 1}: links ainda apontam para o excluído: ${after.stillLinking}`);
      if (!after?.redirect) fail(`execução ${r + 1}: o excluído não ganhou redirecionamento de save`);
      if (r === 0) await page.screenshot({ path: join(outDir, 'delete-links.png') });
      await page.keyboard.press('Control+z');
      const undone = await docFacts(page, { gone: targets.linked.id, sources: targets.linked.sources });
      if (!undone?.exists || undone.stillLinking.length !== targets.linked.sources.length) {
        fail(`execução ${r + 1}: Ctrl+Z não devolveu o slide e os links`);
      }

      mark(`produção ${r + 1}: Ctrl+M/Ctrl+D/Ctrl+Z`);
      await selectSlide(page, targets.content);
      await page.evaluate(wrapCore);
      run['loadDuringKeys'] = await machineLoad();
      for (let i = 0; i < 20; i++) {
        const key = i % 2 === 0 ? 'Control+m' : 'Control+d';
        const before = await docFacts(page, {});
        const c = await measureInPage(page, key);
        const mid = await docFacts(page, {});
        const u = await measureInPage(page, 'Control+z');
        const end = await docFacts(page, {});
        cmdStore.push(c.storeMs);
        undoStore.push(u.storeMs);
        if (mid?.slides !== (before?.slides ?? 0) + 1) fail(`execução ${r + 1}: ${key} não criou o slide`);
        if (end?.slides !== before?.slides) fail(`execução ${r + 1}: Ctrl+Z depois de ${key} não desfez`);
      }
      const core = await page.evaluate(
        () => (window as unknown as { __e01core: { dispatch: number[]; undo: number[] } }).__e01core,
      );
      coreDispatch.push(...core.dispatch);
      coreUndo.push(...core.undo);

      // 4. links relativos + "Fixar destino antigo" (uma vez)
      if (r === 0 && targets.relative) await relativeLinks(page, targets.relative);
      report(`execução ${r + 1}`, seen);
      await page.close();
    }
  } finally {
    await editor.close();
    copy.cleanup();
  }
  const pick = (k: string, f: string): number[] =>
    runs.map((x) => (x[k] as Record<string, number> | undefined)?.[f] ?? NaN).filter((v) => !Number.isNaN(v));
  summary['production'] = {
    runs,
    medians: {
      warmMsAfterOpen: median(pick('warm', 'msAfterOpen')),
      warmLongestTaskMs: median(pick('warm', 'longestTaskMs')),
      deleteRightAfterOpenStoreMs: median(pick('deleteRightAfterOpen', 'storeMs')),
      deleteAfterWarmStoreMs: median(pick('deleteAfterWarm', 'storeMs')),
    },
    loads: { atStart: runs.map((x) => x['load']), duringKeys: runs.map((x) => x['loadDuringKeys']) },
    // keydown → store: atalho + interface + núcleo (o que o usuário sente)
    commonCommand: { n: cmdStore.length, p95StoreMs: round(pct(cmdStore, 95)), medianStoreMs: round(median(cmdStore)) },
    undo: { n: undoStore.length, p95StoreMs: round(pct(undoStore, 95)), medianStoreMs: round(median(undoStore)) },
    // só o núcleo (store.dispatch/undo do E01), as MESMAS teclas
    coreOnly: {
      n: coreDispatch.length,
      dispatchP95Ms: round(pct(coreDispatch, 95)),
      dispatchMedianMs: round(median(coreDispatch)),
      undoP95Ms: round(pct(coreUndo, 95)),
      undoMedianMs: round(median(coreUndo)),
    },
  };
}

/** Clica na miniatura do slide (foco na faixa de miniaturas, como o usuário faz antes de Ctrl+M/Ctrl+Z). */
async function clickThumb(page: Page, id: SlideId): Promise<void> {
  const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await thumb.waitFor({ timeout: 30_000 });
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
}

async function relativeLinks(page: Page, rel: NonNullable<SubTargets['relative']>): Promise<void> {
  mark('produção: links relativos');
  await selectSlide(page, rel.before);
  await clickThumb(page, rel.before);
  const before = await docFacts(page, { json: rel.slide });
  // TECLADO: Ctrl+M com o foco nas miniaturas
  await page.keyboard.press('Control+m');
  const button = page.locator('[data-testid="message-action"]');
  await button.waitFor({ state: 'visible', timeout: 10_000 });
  const notice = await page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const m = [...s.messages].reverse().find((x) => x.action?.label === 'Fixar destino antigo');
    return m
      ? {
          id: m.id,
          text: m.text,
          label: m.action?.label ?? null,
          links: (m.action?.args as { links: unknown[] }).links.length,
          onScreen: document.body.innerText.includes(m.text),
        }
      : null;
  });
  const buttonText = (await button.innerText()).trim();
  const buttonBox = await button.boundingBox();
  await page.screenshot({ path: join(outDir, 'relative-notice.png') });
  const inserted = await docFacts(page, { json: rel.slide });
  // MOUSE: o botão "Fixar destino antigo" da barra de mensagens (E03 desenha `EditorMessage.action`)
  await button.click();
  let fixed = false;
  try {
    await page.waitForFunction(
      (n) => (window as unknown as Hooked).__vnboboEditor.store.getState().history.past.length === n,
      (inserted?.entries ?? 0) + 1,
      { timeout: 5_000 },
    );
    fixed = true;
  } catch {
    /* registrado abaixo */
  }
  const afterFix = await docFacts(page, { json: rel.slide });
  const buttonGone = (await button.count()) === 0;
  // de volta às miniaturas (clique no slide novo, que continua selecionado) e Ctrl+Z pelo teclado
  const current = await page.evaluate(
    () => (window as unknown as Hooked).__vnboboEditor.store.getState().selection.slide,
  );
  if (current) await clickThumb(page, current);
  await page.keyboard.press('Control+z');
  const afterUndo = await docFacts(page, { json: rel.slide });
  await page.keyboard.press('Control+z');
  const afterUndo2 = await docFacts(page, { json: rel.slide });
  // aviso VELHO (revisão do E01): Ctrl+M de novo → aviso → Ctrl+Z da inserção → o aviso sai da tela
  // e o botão guardado não age (antes: o texto falso ficava e o Fixar ainda convertia o link)
  await selectSlide(page, rel.before);
  await clickThumb(page, rel.before);
  await page.keyboard.press('Control+m');
  await button.waitFor({ state: 'visible', timeout: 10_000 });
  const staleBefore = await page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const m = [...s.messages].reverse().find((x) => x.action);
    return m ? { id: m.id, text: m.text, onScreen: document.body.innerText.includes(m.text) } : null;
  });
  await page.keyboard.press('Control+z'); // o foco continua nas miniaturas
  let staleGone = false;
  try {
    await page.waitForFunction((text) => !document.body.innerText.includes(text), staleBefore?.text ?? '', {
      timeout: 5_000,
    });
    staleGone = true;
  } catch {
    /* registrado abaixo */
  }
  const stale = await page.evaluate((id) => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const entries = s.history.past.length;
    const inStore = s.messages.some((m) => m.id === id);
    const ran = s.runMessageAction(id);
    return { inStore, ran, entriesChanged: s.history.past.length !== entries };
  }, staleBefore?.id ?? -1);
  const afterStale = await docFacts(page, { json: rel.slide });
  const prev = (j: string | null | undefined): number => countOf(j ?? '', '"do":"prev"');
  const gotos = (j: string | null | undefined): number => countOf(j ?? '', '"do":"goto"');
  const result = {
    target: rel,
    notice,
    button: { text: buttonText, box: buttonBox, goneAfterClick: buttonGone },
    fixed,
    fixEntryLabel: afterFix?.topLabel,
    entries: { beforeFix: inserted?.entries, afterFix: afterFix?.entries },
    prevLinks: { before: prev(before?.json), afterFix: prev(afterFix?.json), afterUndo: prev(afterUndo?.json) },
    gotoLinks: { before: gotos(before?.json), afterFix: gotos(afterFix?.json), afterUndo: gotos(afterUndo?.json) },
    slides: {
      before: before?.slides,
      afterInsert: inserted?.slides,
      afterUndoFix: afterUndo?.slides,
      afterUndoInsert: afterUndo2?.slides,
    },
    staleNotice: {
      shownBeforeUndo: staleBefore?.onScreen ?? false,
      goneFromScreenAfterUndo: staleGone,
      buttonGoneAfterUndo: (await button.count()) === 0,
      ...stale,
      linkAfter: afterStale?.json === before?.json ? 'igual ao original' : 'MUDOU',
    },
  };
  summary['relativeLinks'] = result;
  if (!staleBefore?.onScreen) fail('aviso velho: o 2º aviso não apareceu na tela');
  if (!staleGone || stale.inStore) fail('aviso velho: depois do Ctrl+Z da inserção o aviso continuou');
  if (stale.ran || stale.entriesChanged) fail('aviso velho: o botão guardado ainda agiu depois do Ctrl+Z');
  if (afterStale?.json !== before?.json || afterStale?.slides !== before?.slides) {
    fail('aviso velho: o slide do "voltar" não ficou igual ao original');
  }
  if (!notice) return fail('Ctrl+M antes do "voltar" não mostrou o aviso com "Fixar destino antigo"');
  if (!notice.onScreen) fail('o aviso de links relativos não aparece na tela');
  if (buttonText !== 'Fixar destino antigo') fail(`o botão da barra diz "${buttonText}"`);
  if (!fixed) fail('o clique em "Fixar destino antigo" não gerou a entrada');
  if (!buttonGone) fail('o botão "Fixar destino antigo" continuou na barra depois do clique');
  if (!result.staleNotice.buttonGoneAfterUndo) fail('aviso velho: o botão continuou na barra depois do Ctrl+Z');
  if ((afterFix?.entries ?? 0) !== (inserted?.entries ?? 0) + 1) fail('"Fixar" não gerou exatamente UMA entrada');
  if (prev(afterFix?.json) >= prev(before?.json) || gotos(afterFix?.json) <= gotos(before?.json)) {
    fail('"Fixar" não converteu o prev em goto');
  }
  if (afterUndo?.json !== inserted?.json) fail('Ctrl+Z depois do Fixar não devolveu o link relativo');
  if (afterUndo?.slides !== (before?.slides ?? 0) + 1) fail('Ctrl+Z depois do Fixar desfez mais que o Fixar');
  if (afterUndo2?.slides !== before?.slides || afterUndo2?.json !== before?.json) {
    fail('o 2º Ctrl+Z não tirou o slide novo');
  }
}

// ---------------------------------------------------------------------------
// Parte 2: desenvolvimento + fixture (comandos do fonte)
// ---------------------------------------------------------------------------

type Box = [number, number, number, number];

/**
 * Caixa de um objeto como o palco a DESENHA (a camada visível), em pt do SLIDE: a caixa na tela
 * relativa à do slide e dividida pela escala. Assim a medida não muda quando o palco muda de
 * tamanho (uma aba contextual que aparece com a seleção muda o zoom "Ajustar").
 */
const boxOf = (page: Page, slide: string, id: string): Promise<Box | null> =>
  page.evaluate(
    ([s, o]) => {
      const roots = [
        ...document.querySelectorAll<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${s}"]`),
      ];
      const root = roots.find((r) => r.style.opacity === '') ?? roots[roots.length - 1];
      const el = root?.querySelector<HTMLElement>(`[data-nv-id="${o}"]`);
      if (!root || !el) return null;
      const page = root.getBoundingClientRect();
      const k = 960 / page.width;
      const r = el.getBoundingClientRect();
      return [(r.x - page.x) * k, (r.y - page.y) * k, r.width * k, r.height * k] as [number, number, number, number];
    },
    [slide, id] as const,
  );

/** Mesma caixa (pt do slide) a ±`tol`. */
const sameBox = (a: Box | null, b: Box | null, tol = 0.5): boolean =>
  Boolean(a && b && a.every((v, i) => Math.abs(v - (b[i] as number)) <= tol));

/** Espera a caixa do objeto no palco satisfazer `ok` (o palco remonta o slide depois do comando). */
async function waitBox(page: Page, slide: string, id: string, ok: (b: Box | null) => boolean): Promise<Box | null> {
  for (let i = 0; i < 100; i++) {
    const b = await boxOf(page, slide, id);
    if (ok(b)) return b;
    await page.waitForTimeout(50);
  }
  return boxOf(page, slide, id);
}

async function partDev(browser: Browser): Promise<void> {
  const editor = await startEditor({ build: false });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const seen = watchProblems(page);
  let reloads = 0;
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) reloads++;
  });
  const out: Record<string, unknown> = {};
  summary['dev'] = out;
  try {
    mark('dev: abrir a fixture');
    await page.goto(`${editor.base}?project=fixture/minimal`);
    await waitOpened(page);
    const SLIDE = 'demo.s257';
    const SHAPE = 'demo.s257/9';
    const GROUP = 'demo.s257/7';
    await selectSlide(page, SLIDE);
    const box0 = await waitBox(page, SLIDE, SHAPE, (b) => b !== null);

    // 5. transação
    mark('dev: transação');
    const tx = await page.evaluate(
      async ([slide, shape]) => {
        const objects = (await import(
          /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/objects.ts')
        )) as typeof import('../src/doc/commands/objects.ts');
        const store = (window as unknown as Hooked).__vnboboEditor.store;
        const st = () => store.getState();
        const base = st().doc;
        const entries = st().history.past.length;
        const o = st().doc?.slides[slide]?.objects.find((x) => x.id === shape);
        if (!o) return null;
        const t = st().begin('Arrastar');
        const times: number[] = [];
        for (let i = 1; i <= 60; i++) {
          const t0 = performance.now();
          t.preview(objects.transformObjects, { slide, items: [{ id: shape, x: o.x + i, y: o.y + i }] });
          times.push(performance.now() - t0);
        }
        (window as unknown as { __e01tx: unknown; __e01base: unknown }).__e01tx = t;
        (window as unknown as { __e01base: unknown }).__e01base = base;
        return {
          entries,
          entriesDuringPreview: st().history.past.length,
          docChanged: st().doc !== base,
          steps: t.steps,
          dirty: st().isDirty(),
          maxPreviewMs: Math.max(...times),
          x: o.x,
        };
      },
      [SLIDE, SHAPE] as const,
    );
    const boxPreview = await waitBox(page, SLIDE, SHAPE, (b) => !sameBox(b, box0, 5));
    await page.screenshot({ path: join(outDir, 'transaction-preview.png') });
    const cancelled = await page.evaluate(() => {
      const store = (window as unknown as Hooked).__vnboboEditor.store;
      const w = window as unknown as { __e01tx: { cancel(): void }; __e01base: unknown };
      w.__e01tx.cancel();
      const before = w.__e01base;
      const s = store.getState();
      return {
        sameDoc: s.doc === before,
        inTransaction: s.inTransaction(),
        entries: s.history.past.length,
        dirty: s.isDirty(),
      };
    });
    const boxCancel = await waitBox(page, SLIDE, SHAPE, (b) => sameBox(b, box0));
    const committed = await page.evaluate(
      async ([slide, shape]) => {
        const objects = (await import(
          /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/objects.ts')
        )) as typeof import('../src/doc/commands/objects.ts');
        const st = () => (window as unknown as Hooked).__vnboboEditor.store.getState();
        const o = st().doc?.slides[slide]?.objects.find((x) => x.id === shape);
        if (!o) return null;
        const entries = st().history.past.length;
        const t = st().begin('Arrastar');
        for (let i = 1; i <= 60; i++) {
          t.preview(objects.transformObjects, { slide, items: [{ id: shape, x: o.x + 2 * i, y: o.y + i }] });
        }
        const ok = t.commit();
        const s = st();
        const after = s.doc?.slides[slide]?.objects.find((x) => x.id === shape);
        s.setView({ focus: 'slides' });
        return {
          ok,
          added: s.history.past.length - entries,
          label: s.history.past[s.history.past.length - 1]?.label ?? null,
          x: after?.x ?? null,
          expectedX: o.x + 120,
        };
      },
      [SLIDE, SHAPE] as const,
    );
    const boxCommit = await waitBox(page, SLIDE, SHAPE, (b) => !sameBox(b, box0, 5));
    await page.keyboard.press('Control+z');
    const boxUndo = await waitBox(page, SLIDE, SHAPE, (b) => sameBox(b, box0));
    const undoneClean = await page.evaluate(
      () => !(window as unknown as Hooked).__vnboboEditor.store.getState().isDirty(),
    );
    out['transaction'] = {
      preview: tx,
      cancel: cancelled,
      commit: committed,
      undoneClean,
      boxes: { before: box0, preview: boxPreview, cancel: boxCancel, commit: boxCommit, undo: boxUndo },
    };
    if (!tx || tx.entriesDuringPreview !== tx.entries || !tx.docChanged || tx.steps !== 60) {
      fail('transação: prévias mexeram na história ou não mudaram o documento');
    }
    if (sameBox(boxPreview, box0, 5)) fail('transação: o palco não mostrou a prévia');
    if (!cancelled.sameDoc || cancelled.inTransaction || cancelled.dirty)
      fail('transação: Cancelar não deixou o documento intacto');
    if (!sameBox(boxCancel, box0)) fail('transação: o palco não voltou depois de Cancelar');
    if (
      !committed?.ok ||
      committed.added !== 1 ||
      committed.label !== 'Arrastar' ||
      committed.x !== committed.expectedX
    ) {
      fail(`transação: OK não gerou UMA entrada com o resultado (${JSON.stringify(committed)})`);
    }
    if (!sameBox(boxUndo, box0) || !undoneClean) fail('transação: Ctrl+Z depois do OK não voltou ao gravado');

    // 6. seções
    mark('dev: seções');
    const sec = await page.evaluate(async () => {
      const sections = (await import(
        /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/sections.ts')
      )) as typeof import('../src/doc/commands/sections.ts');
      const st = () => (window as unknown as Hooked).__vnboboEditor.store.getState();
      const original = JSON.stringify(st().doc?.project);
      const ok = st().dispatch(sections.addSection, { before: 'demo.s258', title: 'Ato II' });
      const chapter = st().doc?.project.chapters[0];
      const added = chapter?.sections[1];
      st().setView({ focus: 'slides' });
      return {
        ok,
        original,
        sections: chapter?.sections.map((s) => ({
          id: s.id,
          title: s.title,
          file: s.file,
          slides: s.slides,
          hidden: s.hidden ?? [],
        })),
        id: added?.id ?? null,
      };
    });
    const header = async (title: string): Promise<boolean> => {
      try {
        await page.waitForFunction(
          (t) =>
            [...document.querySelectorAll('[data-testid="thumbnails"] [data-section]')].some((el) =>
              el.textContent?.includes(t),
            ),
          title,
          { timeout: 5_000 },
        );
        return true;
      } catch {
        return false;
      }
    };
    const headerAdded = await header('Ato II');
    await page.screenshot({ path: join(outDir, 'section-added.png') });
    const renamed = await page.evaluate(async (id) => {
      const sections = (await import(
        /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/sections.ts')
      )) as typeof import('../src/doc/commands/sections.ts');
      const st = () => (window as unknown as Hooked).__vnboboEditor.store.getState();
      return st().dispatch(sections.renameSection, { chapter: 'demo', section: id ?? '', title: 'Final' });
    }, sec.id);
    const headerRenamed = await header('Final');
    const merged = await page.evaluate(async (id) => {
      const sections = (await import(
        /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/sections.ts')
      )) as typeof import('../src/doc/commands/sections.ts');
      const st = () => (window as unknown as Hooked).__vnboboEditor.store.getState();
      const ok = st().dispatch(sections.deleteSection, { chapter: 'demo', section: id ?? '' });
      st().setView({ focus: 'slides' });
      const c = st().doc?.project.chapters[0];
      return {
        ok,
        undoLabel: st().undoLabel(),
        sections: c?.sections.map((s) => ({ id: s.id, slides: s.slides, hidden: s.hidden ?? [] })),
      };
    }, sec.id);
    // a dica do Desfazer usa o nome do menu do PowerPoint ("Remover Seção", não "Excluir seção")
    const undoButton = page.locator('button[aria-label^="Desfazer"]').first();
    let undoTooltip: string[] = [];
    if (await undoButton.count()) {
      await undoButton.hover().catch(() => undefined);
      await page.waitForTimeout(800);
      undoTooltip = (await page.locator('[role="tooltip"]').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
      await page.mouse.move(5, 5);
    }
    for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z');
    const restored = await page.evaluate(
      (original) =>
        JSON.stringify((window as unknown as Hooked).__vnboboEditor.store.getState().doc?.project) === original,
      sec.original,
    );
    out['sections'] = {
      add: { ok: sec.ok, sections: sec.sections, headerAdded },
      renamed,
      headerRenamed,
      merged,
      undoTooltip,
      restored,
    };
    if (merged.undoLabel !== 'Remover Seção')
      fail(`seções: rótulo do Desfazer "${merged.undoLabel}" (esperado Remover Seção)`);
    if (undoTooltip.length && !undoTooltip.some((t) => t.includes('Desfazer Remover Seção')))
      fail(`seções: dica do Desfazer ${JSON.stringify(undoTooltip)} (esperado "Desfazer Remover Seção")`);
    const addedSlides = sec.sections?.find((s) => s.id === sec.id)?.slides ?? [];
    if (!sec.ok || addedSlides.join() !== 'demo.s258,demo.s259')
      fail('seções: Adicionar Seção não levou o slide e os seguintes');
    if (!headerAdded) fail('seções: o cabeçalho da seção nova não apareceu na faixa de miniaturas');
    if (!renamed || !headerRenamed) fail('seções: Renomear não apareceu na faixa de miniaturas');
    const back = merged.sections?.[0];
    if (
      !merged.ok ||
      merged.sections?.length !== 1 ||
      back?.slides.join() !== 'demo.s256,demo.s257,demo.s258,demo.s259'
    ) {
      fail('seções: Excluir seção não devolveu os slides à anterior na ordem');
    }
    if (back && back.hidden.join() !== 'demo.s258') fail('seções: ocultos dessincronizados depois de Excluir seção');
    if (!restored) fail('seções: três Ctrl+Z não devolveram o projeto igual');

    // 7. reparentar sem mudar a tela
    mark('dev: reparentar');
    await selectSlide(page, SLIDE);
    const shapeBefore = await waitBox(page, SLIDE, SHAPE, (b) => b !== null);
    const rep = await page.evaluate(
      async ([slide, shape, group]) => {
        const objects = (await import(
          /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/objects.ts')
        )) as typeof import('../src/doc/commands/objects.ts');
        const st = () => (window as unknown as Hooked).__vnboboEditor.store.getState();
        const before = JSON.stringify(st().doc?.slides[slide]);
        const ok = st().dispatch(objects.reparentObjects, { slide, ids: [shape], parent: group });
        const g = st().doc?.slides[slide]?.objects.find((o) => o.id === group);
        st().setView({ focus: 'slides' });
        return { ok, before, inGroup: g?.kind === 'group' && g.children.some((c) => c.id === shape) };
      },
      [SLIDE, SHAPE, GROUP] as const,
    );
    const shapeAfter = await waitBox(page, SLIDE, SHAPE, (b) => b !== null);
    await page.waitForTimeout(400);
    const shapeAfterStable = await boxOf(page, SLIDE, SHAPE);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    const repUndone = await page.evaluate(
      ([slide, before]) =>
        JSON.stringify((window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[slide]) === before,
      [SLIDE, rep.before] as const,
    );
    out['reparent'] = {
      ok: rep.ok,
      inGroup: rep.inGroup,
      before: shapeBefore,
      after: shapeAfterStable ?? shapeAfter,
      undone: repUndone,
    };
    if (!rep.ok || !rep.inGroup) fail('reparentar: a forma não entrou no grupo');
    if (!sameBox(shapeBefore, shapeAfterStable)) fail('reparentar: a caixa da forma mudou na tela');
    if (!repUndone) fail('reparentar: Ctrl+Z não voltou o slide igual');

    // 8. informações do projeto
    mark('dev: informações do projeto');
    const info = await page.evaluate(async () => {
      const project = (await import(
        /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/project.ts')
      )) as typeof import('../src/doc/commands/project.ts');
      const st = () => (window as unknown as Hooked).__vnboboEditor.store.getState();
      const ok = st().dispatch(project.setProjectInfo, { title: 'Título trocado pelo E01', authors: ['Ana', 'Bia'] });
      st().setView({ focus: 'slides' });
      return { ok, title: st().doc?.project.title, authors: st().doc?.project.authors };
    });
    let titleShown = false;
    try {
      await page.waitForFunction(() => document.title.includes('Título trocado pelo E01'), null, { timeout: 5_000 });
      titleShown = true;
    } catch {
      /* registrado abaixo */
    }
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const infoUndone = await page.evaluate(
      () => (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.project.title,
    );
    out['projectInfo'] = { ...info, titleShown, undoneTitle: infoUndone };
    if (!info.ok || !titleShown) fail('informações: o título novo não apareceu na janela');
    if (infoUndone === 'Título trocado pelo E01') fail('informações: Ctrl+Z não desfez o título');

    // 9. capa escolhida num slide (Arquivo › Informações) + Delete desse slide nas miniaturas: a capa
    //    volta à automática com aviso NA TELA e a integridade ESTRITA (a do `vnbobo build`) fica limpa
    mark('dev: excluir o slide da capa');
    const COVER = 'demo.s259';
    const coverSet = await page.evaluate(async (slide) => {
      const project = (await import(
        /* URL do Vite, não resolvida pelo TS */ String('/src/doc/commands/project.ts')
      )) as typeof import('../src/doc/commands/project.ts');
      return (window as unknown as Hooked).__vnboboEditor.store
        .getState()
        .dispatch(project.setProjectInfo, { cover: { slide } });
    }, COVER);
    await selectSlide(page, COVER);
    await page.keyboard.press('Delete');
    let coverNotice = false;
    try {
      await page.waitForFunction(() => document.body.innerText.includes('era a capa do jogo'), null, {
        timeout: 5_000,
      });
      coverNotice = true;
    } catch {
      /* registrado abaixo */
    }
    const afterCover = await page.evaluate(async () => {
      const model = (await import(
        /* URL do Vite, não resolvida pelo TS */ String('/src/doc/model.ts')
      )) as typeof import('../src/doc/model.ts');
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      const doc = s.doc;
      return doc
        ? {
            exists: Boolean(doc.slides['demo.s259']),
            cover: doc.project.cover ?? null,
            undoLabel: s.undoLabel(),
            project: JSON.stringify(doc.project),
            files: JSON.stringify(model.sectionFiles(doc)),
          }
        : null;
    });
    const strict = afterCover
      ? checkProjectIntegrity(JSON.parse(afterCover.project) as Project, JSON.parse(afterCover.files) as SectionFile[])
          .filter((i) => i.severity === 'error')
          .map((i) => `${i.path}: ${i.message}`)
      : ['sem documento'];
    await page.evaluate(() =>
      (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ focus: 'slides' }),
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const coverBack = await page.evaluate(() => {
      const doc = (window as unknown as Hooked).__vnboboEditor.store.getState().doc;
      return { exists: Boolean(doc?.slides['demo.s259']), cover: doc?.project.cover ?? null };
    });
    out['coverDelete'] = {
      coverSet,
      deleted: afterCover?.exists === false,
      coverAfter: afterCover?.cover,
      undoLabel: afterCover?.undoLabel,
      noticeOnScreen: coverNotice,
      strictErrors: strict,
      undo: coverBack,
    };
    if (!coverSet || afterCover?.exists !== false) fail('capa: o Delete não excluiu o slide da capa');
    if (afterCover?.cover) fail(`capa: ficou ${JSON.stringify(afterCover.cover)} depois de excluir o slide`);
    if (!coverNotice) fail('capa: o aviso "era a capa do jogo" não apareceu na tela');
    if (strict.length) fail(`capa: integridade ESTRITA com erro depois do Delete: ${strict.join('; ')}`);
    if (!coverBack.exists || coverBack.cover?.slide !== COVER) fail('capa: Ctrl+Z não devolveu o slide e a capa');
  } finally {
    out['reloads'] = reloads - 1;
    report('dev', seen);
    await page.close().catch(() => undefined);
    await editor.close();
  }
  if (reloads > 1) fail(`dev: a página recarregou ${reloads - 1}× no meio (HMR de outro agente?) — rode de novo`);
}

// ---------------------------------------------------------------------------

const browser = await launchEdge({ headed: HEADED });
summary['loadAtStart'] = await machineLoad();
try {
  if (hasLocal && !SKIP_PROD) await watchdog('produção', 15 * 60_000, () => partProduction(browser));
  else summary['production'] = SKIP_PROD ? 'pulada (--skip-prod)' : 'sem local/: parte 1 pulada';
  if (!SKIP_DEV) await watchdog('dev', 4 * 60_000, () => partDev(browser));
} catch (e) {
  fail(`exceção: ${(e as Error).stack ?? String(e)}`);
} finally {
  await browser.close();
}
summary['problems'] = problems;
summary['foreign'] = foreign;
writeFileSync(join(outDir, 'E01.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nE01 NO EDGE FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nE01 no Edge OK. Saída em ${outDir}`);
process.exit(0); // servidores de uma parte que estourou o prazo não seguram o processo
