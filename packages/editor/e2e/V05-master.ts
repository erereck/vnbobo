/**
 * Cenário da V05 (layouts de jogo — docs/PLANO_F5.md, V05) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), com o Edge em primeiro plano (`FOREGROUND_ARGS`), medindo DENTRO da página, MEDIANA de N
 * execuções (cada uma num contexto novo e numa cópia nova do projeto) e a CARGA da máquina registrada.
 *
 * Projeto SINTÉTICO gerado aqui (nada dos jogos): os layouts e personagens da fixture `vn` + 4 cenas ADV de
 * 200 falas vinculadas (800 falas no layout "Fala (ADV)"), uma página de 10 falas ENCADEADAS com o mesmo
 * layout ADV, 2 slides da Fala v0 (a caixa do modelo "Novela visual" do Novo projeto) e 3 falas VINCULADAS da Fala
 * v0 (irmãs do 2º, o texto pela sobrescrita da caixa) = 815 slides.
 *
 * A. abrir; Página Inicial › Layout ▾ e Novo Slide ▾ e Exibir › Slide Mestre são os controles REAIS;
 * B. **Exibir › Slide Mestre**: clique → janela com o palco do layout pronta (ms);
 * C. critério (a): **reestilizar a caixa das 800 falas = 1 edição** no Slide Mestre (objeto "Caixa" → Preenchimento
 *    › Vermelho Escuro): 1 entrada de desfazer, `changedSince` = só `project.json`, as 810 falas resolvidas com a
 *    caixa nova; a frase do ALCANCE (V02) À VISTA dentro do Slide Mestre (`elementFromPoint`); Ctrl+Z/Ctrl+Y dentro
 *    do Slide Mestre; C2: excluir o ▶ que uma ação do jogo cita = RECUSA, também à vista dentro da janela;
 * D. Prévia com a fala de exemplo (a máquina de escrever tocando) e Fechar;
 * E. **F5 mostra a caixa nova** (P01): Shift+F5 numa fala → o palco do jogador desenha a caixa na cor nova;
 * F. critério (b): **Layout ▾ na página de 10 falas encadeadas → Narração (NVL)**: a 10ª acumula as 10, a letra só
 *    no parágrafo novo; 1 entrada;
 * G. critério (d): **Criar layout a partir da seleção** (menu de contexto do objeto) num slide da Fala v0 → as 4 vagas
 *    certas, aplicado à sequência (os 2 slides + as 3 falas VINCULADAS ao 2º — a Nova Fala da V02 num projeto sem
 *    layout): a janela e a barra contam os mesmos 5, kit fora, fala na `line`, cada fala vinculada com o SEU texto na
 *    vaga; abre o Slide Mestre no layout novo;
 * H. Ctrl+B grava: o disco válido (`{ f5: 'accept' }`) e íntegro, com a caixa nova no `project.json`;
 * I. 0 erros de console/HTTP (fora os arquivos opcionais da persistência) e nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V05-master.ts [--runs 3] [--headed]`. Saída: `local/.cache/editor/V05/V05.json`.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  remapIds,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { novelaVisual } from '../templates/projects.ts';
import { machineLoad, median, OPTIONAL_404, round1 } from './E14-lib.ts';
import {
  FOREGROUND_ARGS,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUNS = args.indexOf('--runs') >= 0 ? Number(args[args.indexOf('--runs') + 1]) : 3;
const OUT = outDirFor('V05');

const SCENES = 4;
const LINES = 200;
const NEW_FILL = '#C00000';

const report: Record<string, unknown> = { startedAt: new Date().toISOString() };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 600)}`}`);
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} ${what}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`,
  );
  return ok;
};

// ---------------------------------------------------------------------------
// Projeto sintético
// ---------------------------------------------------------------------------

const VN = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'vn');
const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

function sprite(id: string, k: number, x: number): ShapeObject {
  return {
    id,
    name: `Sprite ${k}`,
    kind: 'shape',
    x,
    y: 140,
    w: 90,
    h: 200,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: k % 2 ? '#3366AA' : '#AA6633' },
  };
}

interface Ids {
  lines: string[];
  page: string[];
  v0: string[];
  /** Falas VINCULADAS da Fala v0 (irmãs do 2º slide da v0, o texto pela sobrescrita da caixa — o que a V02 grava). */
  linkedV0: string[];
}

function writeProject(root: string, id: string): Ids {
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  cpSync(join(VN, 'assets'), join(dir, 'assets'), { recursive: true });
  const vn = JSON.parse(readFileSync(join(VN, 'project.json'), 'utf8')) as Project;
  // a Fala v0 do "Novela visual" pelo CONSTRUTOR (V08: a pasta do Novo projeto saiu na camada de VN desde a V03 —
  // ler `templates/novela-visual/` dava slides de fala sem a caixa e o roteiro quebrava na montagem)
  const v0 = novelaVisual();
  const novela = v0.project;
  const cenas = v0.sections.find((x) => x.section === 'cenas') as SectionFile;
  const slides: Slide[] = [];
  const ids: Ids = { lines: [], page: [], v0: [], linkedV0: [] };
  let n = 0;
  for (let sc = 1; sc <= SCENES; sc++) {
    const base = `c.s${++n}`;
    ids.lines.push(base);
    slides.push({
      id: base,
      name: `Cena ${sc}`,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: sc % 2 ? '#335577' : '#553377' },
      objects: [sprite(`${base}/1`, 1, 200), sprite(`${base}/2`, 2, 640)],
      advance: ADVANCE,
      layout: 'fala',
      line: { speaker: 'ana', runs: [{ text: `Cena ${sc}, fala 1` }] },
    });
    for (let i = 2; i <= LINES; i++) {
      const sid = `c.s${++n}`;
      ids.lines.push(sid);
      slides.push({
        id: sid,
        hidden: false,
        kind: 'dialogue',
        inherits: { from: base },
        background: { type: 'none' },
        objects: [],
        advance: ADVANCE,
        line: { speaker: i % 2 ? 'ana' : 'beto', runs: [{ text: `Cena ${sc}, fala ${i}: um pouco de texto.` }] },
        // o ▶ do layout escondido por uma ação do jogo: excluí-lo no Slide Mestre é RECUSADO (C2)
        ...(sc === 1 && i === 2 ? { onEnter: [{ do: 'hide' as const, targets: ['layout:fala/6'] }] } : {}),
      });
    }
  }
  // página de 10 falas ENCADEADAS (cada uma herda da anterior) com o layout ADV
  let prev = '';
  for (let i = 1; i <= 10; i++) {
    const sid = `c.s${++n}`;
    ids.page.push(sid);
    slides.push({
      id: sid,
      hidden: false,
      kind: 'dialogue',
      background: i === 1 ? { type: 'solid', color: '#111111' } : { type: 'none' },
      objects: [],
      advance: ADVANCE,
      ...(i === 1 ? { layout: 'fala' } : { inherits: { from: prev } }),
      line: { runs: [{ text: `Frase ${i} da narração.` }] },
    });
    prev = sid;
  }
  // 2 slides da Fala v0 (a caixa do modelo "Novela visual": caixa + nome + ▶ e o typewriter na timeline)
  for (const src of cenas.slides.filter((s) => s.kind === 'dialogue')) {
    const sid = `c.s${++n}`;
    ids.v0.push(sid);
    const map = new Map<string, string>();
    const walk = (list: readonly SceneObject[]): void => {
      for (const o of list) map.set(o.id, o.id.replace(src.id, sid));
    };
    walk(src.objects);
    slides.push(remapIds({ ...src, id: sid }, { objects: map, slides: new Map([[src.id, sid]]) }));
  }
  // 3 falas VINCULADAS da Fala v0 (projeto que usa a F5 sem layout — a Nova Fala da V02): irmãs do 2º slide da v0,
  // cada uma com o SEU texto pela sobrescrita da caixa (G: criar o layout passa a família junto)
  const v0base = ids.v0[1] as string;
  const box = (slides.at(-1) as Slide).objects.find((o) => o.id === `${v0base}/2`) as ShapeObject;
  const body = box.text as NonNullable<ShapeObject['text']>;
  const p0 = body.paragraphs[0] as NonNullable<ShapeObject['text']>['paragraphs'][number];
  for (let i = 1; i <= 3; i++) {
    const sid = `c.s${++n}`;
    ids.linkedV0.push(sid);
    const r0 = p0.runs[0] ?? { font: 'Nunito', size: 24, color: '#222222', text: '' };
    slides.push({
      id: sid,
      hidden: false,
      kind: 'dialogue',
      inherits: { from: v0base },
      background: { type: 'none' },
      objects: [],
      advance: ADVANCE,
      overrides: {
        [box.id]: { text: { ...body, paragraphs: [{ ...p0, runs: [{ ...r0, text: `Fala vinculada ${i}` }] }] } },
      },
    });
  }
  const chapter = vn.chapters[0] as Project['chapters'][number];
  const project: Project = {
    ...vn,
    id,
    title: 'Layouts (sintético da V05)',
    start: 'c.s1',
    fonts: {
      substitutions: {
        ...novela.fonts.substitutions,
        'Comic Relief': { family: 'Comic Relief', metricCompatible: true },
      },
    },
    chapters: [
      {
        ...chapter,
        id: 'c',
        title: 'Capítulo',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(file));
  return ids;
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

interface LayoutHooks {
  fills(ids: readonly string[], object: string): (string | null)[];
  text(id: string, object: string): string;
  paragraphs(id: string, object: string): number;
  letterTarget(id: string): unknown;
  changes(): { project: boolean; sections: string[] };
  raw(id: string): { layout: unknown; objects: number; line: unknown } | null;
}
type Hooked = {
  __vnboboEditor: {
    store: {
      getState(): {
        doc: { project: { layouts?: { id: string }[] } } | null;
        selection: { slide: string | null; objects: string[] };
        history: { past: unknown[] };
        isDirty(): boolean;
        select(s: unknown): void;
        setView(v: unknown): void;
        view: { ext: Record<string, unknown>; modals: string[] };
        messages: { text: string }[];
      };
      subscribe(fn: (s: { doc: unknown }) => void): () => void;
    };
    layouts?: LayoutHooks;
  };
};

const hooks = (page: Page) =>
  page.evaluateHandle(() => (window as unknown as Hooked).__vnboboEditor.layouts as LayoutHooks);

async function historyLength(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().history.past.length);
}

async function select(page: Page, slide: string, objects: string[] = []): Promise<void> {
  await page.evaluate(
    ({ s, o }) => {
      const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
      st.select({ slide: s, slides: [s], objects: o });
    },
    { s: slide, o: objects },
  );
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`);
      return !!el && el.style.opacity === '';
    },
    slide,
    { timeout: 30_000 },
  );
}

/** Clica e mede, DENTRO da página, até o documento mudar (ms). */
async function clickUntilDoc(page: Page, selector: string): Promise<number> {
  await page.evaluate(() => {
    const w = window as unknown as Hooked & { __docChange?: Promise<number> };
    const store = w.__vnboboEditor.store;
    const before = store.getState().doc;
    let t0 = 0;
    window.addEventListener('pointerdown', () => (t0 = performance.now()), { capture: true, once: true });
    w.__docChange = new Promise((done) => {
      const unsub = store.subscribe((s) => {
        if (s.doc === before || !t0) return;
        unsub();
        done(performance.now() - t0);
      });
    });
  });
  await page.locator(selector).first().click();
  return (await page.evaluate(() => (window as unknown as { __docChange: Promise<number> }).__docChange)) as number;
}

async function ribbonTab(page: Page, name: string): Promise<void> {
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: name }).first().click();
}

interface RunResult {
  loadBefore: number;
  loadAfter: number;
  openMs: number;
  masterMs: number;
  restyleMs: number;
  layoutSwitchMs: number;
  previewMs: number | null;
}

async function oneRun(browser: Browser, base: string, projectId: string, ids: Ids, full: boolean): Promise<RunResult> {
  const loadBefore = await machineLoad();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  const t0 = Date.now();
  await page.goto(`${base}?project=local/${projectId}&slide=c.s5`);
  const opened = await waitOpened(page);
  const openMs = Date.now() - t0;
  check(
    opened.ok,
    `abrir o projeto de ${ids.lines.length + ids.page.length + ids.v0.length + ids.linkedV0.length} slides`,
    opened.errors,
  );
  await page.waitForFunction(() => !!(window as unknown as Hooked).__vnboboEditor.layouts, null, { timeout: 30_000 });
  await select(page, 'c.s5');

  // A. os controles reais
  const layoutBtn = page.locator('[data-testid="ribbon"] [data-control="slide.layout"]').first();
  const newMenu = page.locator('[data-testid="ribbon"] [data-control="slide.newMenu"]').first();
  check(
    (await layoutBtn.count()) > 0 &&
      (await layoutBtn.getAttribute('aria-disabled')) !== 'true' &&
      (await newMenu.count()) > 0,
    'A. Página Inicial: Layout ▾ e Novo Slide ▾ reais e habilitados',
  );
  await ribbonTab(page, 'Exibir');
  const masterBtn = page.locator('[data-testid="ribbon"] [data-command="view.master"]').first();
  check((await masterBtn.getAttribute('aria-disabled')) !== 'true', 'A. Exibir › Slide Mestre habilitado');

  // B. abrir o Slide Mestre
  await page.evaluate(() => {
    const w = window as unknown as { __masterOpen?: Promise<number> };
    let t = 0;
    window.addEventListener('pointerdown', () => (t = performance.now()), { capture: true, once: true });
    w.__masterOpen = new Promise((done) => {
      const tick = (): void => {
        const ready = document.querySelector('[data-master-stage] [data-view="ready"]');
        if (t && ready) done(performance.now() - t);
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  await masterBtn.click();
  const masterMs = (await page.evaluate(
    () => (window as unknown as { __masterOpen: Promise<number> }).__masterOpen,
  )) as number;
  const win = page.locator('[data-master-window]');
  check(
    (await win.getAttribute('data-master-window')) === 'fala',
    'B. o Slide Mestre abre no layout do slide ativo ("fala")',
  );
  check(
    (await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().view.modals.length)) > 0,
    'B. o Slide Mestre é modal (os atalhos do slide por trás param)',
  );

  // C. critério (a): a caixa das 800 falas numa edição
  await page.locator('[data-master-object="layout:fala/1"]').click();
  await page.locator('[data-master-selected="layout:fala/1"]').waitFor({ timeout: 10_000 });
  if (full) await page.screenshot({ path: join(OUT, 'master-edit.png') });
  const h0 = await historyLength(page);
  await page.locator('[data-master-selected="layout:fala/1"] button[aria-label="Preenchimento"]').click();
  const restyleMs = await clickUntilDoc(page, `[data-color="${NEW_FILL}"]`);
  const h = await hooks(page);
  const changes = await h.evaluate((x) => x.changes());
  const all = [...ids.lines, ...ids.page];
  const fills = await h.evaluate((x, a) => x.fills(a, 'layout:fala/1'), all);
  const shown = fills.filter((c) => (c ?? '').toUpperCase().startsWith(NEW_FILL)).length;
  check(
    (await historyLength(page)) === h0 + 1 && changes.project && changes.sections.length === 0 && shown === all.length,
    `C. (a) reestilizar a caixa: 1 entrada, só o project.json, ${all.length} falas com a caixa nova`,
    { entries: (await historyLength(page)) - h0, changes, shown },
  );
  // a frase do ALCANCE (V02) aparece DENTRO do Slide Mestre, no MESMO gesto (a janela cobre a barra de status)
  const reach = await masterMessage(page, /Mudou também \d+ slides vinculados/);
  check(reach.ok, 'C. a frase do alcance aparece POR CIMA, dentro do Slide Mestre', reach);
  // Ctrl+Z / Ctrl+Y dentro do Slide Mestre
  await page.locator('[data-master-stage]').focus();
  await page.keyboard.press('Control+z');
  const undone = await h.evaluate((x, a) => x.fills(a, 'layout:fala/1'), ['c.s5']);
  await page.keyboard.press('Control+y');
  const redone = await h.evaluate((x, a) => x.fills(a, 'layout:fala/1'), ['c.s5']);
  check(
    !(undone[0] ?? '').toUpperCase().startsWith(NEW_FILL) && (redone[0] ?? '').toUpperCase().startsWith(NEW_FILL),
    'C. Ctrl+Z e Ctrl+Y dentro do Slide Mestre',
    { undone, redone },
  );
  // as recusas aparecem DENTRO do Slide Mestre (a janela cobre a barra de status)
  if (full) {
    await page.locator('[data-master-object="layout:fala/6"]').click();
    await page.locator('[data-master-delete]').click();
    const refused = await masterMessage(page, /anima ou aciona este objeto do layout/);
    const still = await page.evaluate(() =>
      (
        (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.project.layouts as
          { id: string; objects?: { id: string }[] }[] | undefined
      )
        ?.find((l) => l.id === 'fala')
        ?.objects?.some((o) => o.id === 'layout:fala/6'),
    );
    check(
      refused.ok && still === true,
      'C2. excluir o ▶ que uma ação cita: RECUSA visível dentro do Slide Mestre (e o ▶ fica)',
      { refused, still },
    );
    await page.screenshot({ path: join(OUT, 'master-refused.png') });
  }

  // D. prévia com a fala de exemplo e fechar
  let previewMs: number | null = null;
  const tp = Date.now();
  await page.locator('[data-master-mode="preview"]').click();
  try {
    await page.locator('[data-master-stage="preview"] .nv-o[data-nv-id="layout:fala/2"]').waitFor({ timeout: 10_000 });
    previewMs = Date.now() - tp;
    check(true, 'D. prévia: a fala de exemplo no palco do Slide Mestre');
    if (full) {
      await page.waitForTimeout(2500);
      await page.screenshot({ path: join(OUT, 'master-preview.png') });
    }
  } catch {
    check(false, 'D. prévia: a fala de exemplo no palco do Slide Mestre');
  }
  await page.locator('[data-master-mode="edit"]').click();
  await page.locator('[data-master-close]').click();
  await win.waitFor({ state: 'detached', timeout: 10_000 });

  // E. F5 mostra a caixa nova (o player resolve — P01)
  await select(page, 'c.s5');
  await page.locator('[data-testid="slide-canvas"]').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Shift+F5');
  try {
    const box = page.locator('[data-testid="preview-stage"] .nv-o[data-nv-id="layout:fala/1"]').first();
    await box.waitFor({ timeout: 30_000 });
    const html = (await box.evaluate((el) => el.outerHTML)).toLowerCase();
    check(html.includes(NEW_FILL.slice(1).toLowerCase()), 'E. Shift+F5: o jogador desenha a caixa na cor nova (P01)');
  } catch (e) {
    await page.screenshot({ path: join(OUT, 'preview-timeout.png') });
    check(false, 'E. Shift+F5: o jogador desenha a caixa na cor nova (P01)', String(e));
  }
  await page.keyboard.press('Escape');
  await page.locator('[data-testid="preview"]').waitFor({ state: 'detached', timeout: 15_000 });

  // F. critério (b): Layout ▾ → Narração na página de 10 falas encadeadas
  await ribbonTab(page, 'Página Inicial');
  const root = ids.page[0] as string;
  const last = ids.page.at(-1) as string;
  await select(page, root);
  const h1 = await historyLength(page);
  await layoutBtn.click();
  const layoutSwitchMs = await clickUntilDoc(page, '[data-layout-option="nvl"]');
  const paragraphs = await h.evaluate((x, id) => x.paragraphs(id, 'layout:nvl/1'), last);
  const target = await h.evaluate((x, id) => x.letterTarget(id), last);
  check(
    (await historyLength(page)) === h1 + 1 &&
      paragraphs === 10 &&
      JSON.stringify(target) === JSON.stringify({ object: 'layout:nvl/1', paragraphs: [9, 9] }),
    'F. (b) Layout ▾ → Narração: a 10ª fala acumula as 10 e a letra só no parágrafo novo; 1 entrada',
    { paragraphs, target },
  );

  if (full) {
    await everyModel(page);
    await newSlideMenu(page, ids);
    await fromSelection(page, ids);
  }

  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  check(bad.length === 0, `I. 0 erros de console/HTTP (execução de ${projectId})`, bad);
  if (full) await save(page);
  await ctx.close();
  const loadAfter = await machineLoad();
  return { loadBefore, loadAfter, openMs, masterMs, restyleMs, layoutSwitchMs, previewMs };
}

interface LayoutInfo {
  id: string;
  behavior?: string;
  slots?: { role: string; object: string }[];
}

/**
 * D2. critério (c): cada MODELO da galeria (Inserir modelo ▾) entra no projeto e a PRÉVIA do Slide Mestre mostra o
 * comportamento dele com a fala de exemplo (a vaga Fala com o texto; no chat, as mensagens; na narração, a página).
 */
async function everyModel(page: Page): Promise<void> {
  await ribbonTab(page, 'Exibir');
  await page.locator('[data-testid="ribbon"] [data-command="view.master"]').first().click();
  const win = page.locator('[data-master-window]');
  await win.waitFor({ timeout: 15_000 });
  const seen: Record<string, string> = {};
  for (let i = 0; i < 12; i++) {
    await page.locator('[data-master-gallery]').click();
    const items = page.locator('[role="menuitem"][data-model]');
    await items.first().waitFor({ timeout: 10_000 });
    const item = items.nth(i);
    const model = (await item.getAttribute('data-model')) as string;
    const before = await win.getAttribute('data-master-window');
    await item.click();
    await page.waitForFunction(
      (b) => document.querySelector('[data-master-window]')?.getAttribute('data-master-window') !== b,
      before,
      { timeout: 10_000 },
    );
    const id = (await win.getAttribute('data-master-window')) as string;
    const info = (await page.evaluate(
      (lid) =>
        (
          (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.project.layouts as LayoutInfo[] | undefined
        )?.find((l) => l.id === lid) ?? null,
      id,
    )) as LayoutInfo | null;
    await page.locator('[data-master-mode="preview"]').click();
    const dlg = info?.slots?.find((s) => s.role === 'dialogue')?.object ?? '';
    let shown = '';
    try {
      await page.waitForFunction(
        ({ lid }) =>
          document.querySelectorAll(`[data-master-stage="preview"] .nv-o[data-nv-id^="layout:${lid}/"]`).length > 0,
        { lid: id },
        { timeout: 10_000 },
      );
      shown = await page.evaluate(
        ({ lid, d, behavior }) => {
          const stage = document.querySelector('[data-master-stage="preview"]');
          if (!stage) return '';
          if (behavior === 'chat') {
            // as mensagens têm IDs sintéticos (a vaga-modelo some no lugar delas)
            const msgs = [...stage.querySelectorAll(`.nv-o[data-nv-id^="layout:${lid}/"]`)].filter((e) =>
              /exemplo|resposta|terceira/.test(e.textContent ?? ''),
            );
            return `${msgs.length} mensagens`;
          }
          return stage.querySelector(`.nv-o[data-nv-id="${d}"]`)?.textContent ?? '';
        },
        { lid: id, d: dlg, behavior: info?.behavior ?? 'adv' },
      );
    } catch {
      shown = '';
    }
    seen[model] = `${info?.behavior ?? 'adv'}: ${shown.slice(0, 60)}`;
    const ok =
      info?.behavior === 'chat'
        ? /^3 mensagens/.test(shown)
        : info?.behavior === 'nvl'
          ? /exemplo/.test(shown) && /resposta/.test(shown)
          : /exemplo/.test(shown);
    check(ok, `D2. (c) modelo "${model}" (${info?.behavior ?? 'adv'}): a prévia mostra a fala de exemplo`, shown);
    await page.locator('[data-master-mode="edit"]').click();
  }
  report['models'] = seen;
  await page.locator('[data-master-close]').click();
  await win.waitFor({ state: 'detached', timeout: 10_000 });
  await ribbonTab(page, 'Página Inicial');
}

/** Novo Slide ▾ › slide com o layout X e Nova Fala na cena… (menu da miniatura). */
async function newSlideMenu(page: Page, ids: Ids): Promise<void> {
  const at = ids.lines[450] as string;
  await select(page, at);
  const h0 = await historyLength(page);
  await page.locator('[data-testid="ribbon"] [data-control="slide.newMenu"]').first().click();
  await page.locator('[data-new-with-layout="balao"]').click();
  await page.waitForFunction(
    (n) => (window as unknown as Hooked).__vnboboEditor.store.getState().history.past.length > n,
    h0,
  );
  const made = await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().selection.slide);
  const raw = await (await hooks(page)).evaluate((x, id) => x.raw(id as string), made);
  check(
    raw?.layout === 'balao' && JSON.stringify(raw.line) === JSON.stringify({ speaker: 'ana', runs: [] }),
    'Novo Slide ▾ › slide com o layout "Balão": fala vazia (do mesmo falante) logo depois do atual',
    raw,
  );
  // Nova Fala na cena… a partir da cena 4: sugere a cena 3 (o corte A-B-A) e cria a fala depois do atual
  const cur = ids.lines[700] as string;
  await select(page, cur);
  await page.click(`[data-testid="thumbnails"] [data-slide="${cur}"]`, { button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="layout.newLineInScene"]').click();
  const dlg = page.getByRole('dialog', { name: 'Nova Fala na cena' });
  await dlg.waitFor({ timeout: 10_000 });
  const hint = (await dlg.textContent()) ?? '';
  await page.getByTestId('scene-picker-ok').click();
  await dlg.waitFor({ state: 'detached', timeout: 10_000 });
  const nl = await page.evaluate(() => {
    const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
    const id = s.selection.slide as string;
    const d = s.doc as unknown as { slides: Record<string, { inherits?: { from: string } }> };
    return { id, from: d.slides[id]?.inherits?.from ?? null };
  });
  check(
    /Sugestão: a última cena antes do corte/.test(hint) && nl.from === ids.lines[400],
    'Nova Fala na cena…: a sugestão é a cena de antes do corte; a fala nova herda da base dela',
    { hint: hint.slice(0, 160), nl },
  );
}

/**
 * A ÚLTIMA mensagem do store está à vista DENTRO do Slide Mestre (`[data-master-message]`; o `elementFromPoint` no
 * centro dela cai nela) com o texto pedido.
 */
async function masterMessage(page: Page, pattern: RegExp): Promise<{ ok: boolean; text: string; top: boolean }> {
  try {
    await page.waitForFunction(
      (src) =>
        new RegExp(src).test(document.querySelector('[data-master-window] [data-master-message]')?.textContent ?? ''),
      pattern.source,
      { timeout: 10_000 },
    );
  } catch {
    // mede assim mesmo (o retorno diz o que havia)
  }
  return page.evaluate((src) => {
    const el = document.querySelector('[data-master-window] [data-master-message]');
    if (!el) return { ok: false, text: '', top: false };
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const top = !!hit && el.contains(hit);
    const text = (el.textContent ?? '').slice(0, 300);
    const last = (window as unknown as Hooked).__vnboboEditor.store.getState().messages.at(-1)?.text ?? '';
    return { ok: top && new RegExp(src).test(text) && text.includes(last.slice(0, 60)), text, top };
  }, pattern.source);
}

/** G. Criar layout a partir da seleção (menu de contexto do objeto) num slide da Fala v0. */
async function fromSelection(page: Page, ids: Ids): Promise<void> {
  const slide = ids.v0[0] as string;
  const kit = [`${slide}/2`, `${slide}/3`, `${slide}/4`];
  await select(page, slide, kit);
  await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().setView({ focus: 'canvas' }));
  const box = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${slide}/2"]`).first().boundingBox();
  if (!box) {
    check(false, 'G. a caixa da Fala v0 no palco');
    return;
  }
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
  const item = page.locator('[data-testid="context-menu-object"] [data-command="layout.fromSelection"]');
  await item.waitFor({ timeout: 10_000 });
  // o botão direito pode ter mudado a seleção (o objeto sob o mouse): a janela recebe a seleção do momento
  await page.evaluate(
    ({ s, o }) =>
      (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: s, slides: [s], objects: o }),
    { s: slide, o: kit },
  );
  await item.click();
  const dlg = page.getByRole('dialog', { name: 'Criar layout a partir da seleção' });
  await dlg.waitFor({ timeout: 10_000 });
  const slots = await dlg.locator('[data-plan-slots]').getAttribute('data-plan-slots');
  check(
    slots === 'dialogue box speaker advance',
    'G. (d) as 4 vagas certas: Fala, Caixa (tinta), Nome, Avançar',
    slots,
  );
  // a janela conta o que muda pelo MESMO plano do comando: os 2 slides da v0 + as 3 falas vinculadas à 2ª
  const counted = await dlg.locator('input[value="sequence"]').getAttribute('data-apply-count');
  const label = (await dlg.locator('label', { hasText: 'Aplicar à sequência' }).textContent()) ?? '';
  const expected = ids.v0.length + ids.linkedV0.length;
  check(
    counted === String(expected) && label.includes(`(${expected} slides, 3 falas vinculadas que herdam a caixa)`),
    `G. a janela conta ${expected} slides na sequência (inclusive as 3 falas vinculadas)`,
    { counted, label },
  );
  const h0 = await historyLength(page);
  await page.getByTestId('from-selection-create').click();
  await page.locator('[data-master-window]').waitFor({ timeout: 15_000 });
  const made = (await page.locator('[data-master-window]').getAttribute('data-master-window')) as string;
  const h = await hooks(page);
  const raws = await Promise.all(ids.v0.map((id) => h.evaluate((x, sid) => x.raw(sid), id)));
  check(
    (await historyLength(page)) === h0 + 1 &&
      raws.every((r) => r && r.layout !== undefined && r.objects === 0 && r.line),
    'G. aplicado à sequência (os 2 slides da Fala v0): kit fora, fala na line, 1 entrada; o Slide Mestre abre no layout novo',
    raws,
  );
  // as falas vinculadas: cada uma RESOLVE o próprio texto na vaga Fala do layout novo (nada se apaga)
  const texts = await Promise.all(
    ids.linkedV0.map((id) => h.evaluate((x, a) => x.text(a.id, a.o), { id, o: `layout:${made}/2` })),
  );
  check(
    texts.every((t, i) => t === `Fala vinculada ${i + 1}`),
    'G. as 3 falas vinculadas da Fala v0 passam junto, cada uma com a SUA fala na vaga do layout',
    texts,
  );
  const applied = await masterMessage(page, new RegExp(`Aplicado a ${expected} slides, inclusive 3 falas vinculadas`));
  check(applied.ok, 'G. a barra diz o MESMO número da janela, visível dentro do Slide Mestre', applied);
  await page.locator('[data-master-close]').click();
  await page.locator('[data-master-window]').waitFor({ state: 'detached', timeout: 10_000 });
}

/** H. gravar. */
async function save(page: Page): Promise<void> {
  await page.locator('[data-testid="slide-canvas"]').click({ position: { x: 5, y: 5 } });
  const t = Date.now();
  await page.keyboard.press('Control+b');
  try {
    await page.waitForFunction(
      () => {
        const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
        const io = (s.view.ext['io'] as { saving?: boolean } | undefined) ?? {};
        return !s.isDirty() && !io.saving;
      },
      null,
      { timeout: 60_000 },
    );
    report['saveMs'] = Date.now() - t;
  } catch (e) {
    await page.screenshot({ path: join(OUT, 'save-timeout.png') });
    check(false, 'H. Ctrl+B gravou', String(e));
  }
}

function checkDisk(dir: string): void {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const pv = validateProject(project);
  const sv = files.map((f) => validateSectionFile(f, { f5: 'accept' }));
  const integrity = checkProjectIntegrity(project, files).filter((i) => i.severity === 'error');
  check(pv.ok && sv.every((r) => r.ok) && integrity.length === 0, 'H. disco: válido ({ f5: accept }) e íntegro', {
    project: pv.ok ? [] : pv.errors.slice(0, 3),
    sections: sv.flatMap((r) => (r.ok ? [] : r.errors.slice(0, 3))),
    integrity: integrity.slice(0, 3),
  });
  const box = project.layouts?.find((l) => l.id === 'fala')?.objects?.find((o) => o.id === 'layout:fala/1') as
    ShapeObject | undefined;
  check(
    box?.fill.type === 'solid' && box.fill.color.toUpperCase().startsWith(NEW_FILL),
    'H. a caixa nova no project.json (uma edição para todas as falas)',
    box?.fill,
  );
  report['disk'] = { layouts: (project.layouts ?? []).map((l) => l.id), slides: files.flatMap((f) => f.slides).length };
}

// ---------------------------------------------------------------------------

const root = mkdtempSync(join(tmpdir(), 'vnbobo-v05-'));
const ids = Array.from({ length: RUNS }, (_, i) => `v05-layouts-${i + 1}`);
let made: Ids | null = null;
for (const id of ids) made = writeProject(root, id);
const server = await startEditor({ build: true, server: { roots: { local: root } } });
report['buildMs'] = Math.round(server.buildMs ?? 0);
const internal = scanBuild(server.outDir as string);
check(internal.length === 0, 'I. nada de texto interno no JS do build', internal);
let browser: Browser | null = null;
try {
  browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
  const results: RunResult[] = [];
  for (let r = 0; r < RUNS; r++) {
    const res = await oneRun(browser, server.base, ids[r] as string, made as Ids, r === 0);
    results.push(res);
    console.log(
      `execução ${r + 1}: carga ${res.loadBefore}→${res.loadAfter} %; abrir ${res.openMs} ms; Slide Mestre ${round1(res.masterMs)} ms; caixa das 800 falas ${round1(res.restyleMs)} ms; Layout ▾ → NVL ${round1(res.layoutSwitchMs)} ms; prévia ${res.previewMs ?? '-'} ms`,
    );
  }
  checkDisk(join(root, ids[0] as string));
  const med = (f: (r: RunResult) => number): number => round1(median(results.map(f)));
  report['summary'] = {
    runs: RUNS,
    loads: results.map((r) => [r.loadBefore, r.loadAfter]),
    openMs: med((r) => r.openMs),
    masterOpenMs: med((r) => r.masterMs),
    restyle800Ms: med((r) => r.restyleMs),
    layoutSwitchMs: med((r) => r.layoutSwitchMs),
    previewMs: med((r) => r.previewMs ?? 0),
  };
  console.log(JSON.stringify(report['summary']));
} finally {
  await browser?.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
  report['problems'] = problems;
  writeFileSync(join(OUT, 'V05.json'), JSON.stringify(report, null, 1));
  console.log(problems.length ? `\n${problems.length} problema(s):\n${problems.join('\n')}` : '\nV05: tudo verde');
  if (problems.length) process.exitCode = 1;
}
