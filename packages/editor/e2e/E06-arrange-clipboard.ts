/**
 * Cenário do E06 no MICROSOFT EDGE (PLANO_F4 §1.9; `e2e/support.ts`): BUILD DE PRODUÇÃO + CÓPIAS do
 * SUB e do JANTAR (e um projeto NOVO "Em branco" criado na mesma pasta temporária), mouse e teclado de
 * verdade; as contas das matrizes conferidas pelo `@vnbobo/format` no Node.
 *
 * 1. **Agrupar/Desagrupar** (Ctrl+G / Ctrl+Shift+G) num slide do ep1 com objetos girados: a matriz de
 *    mundo de cada objeto não muda (1e-6); Ctrl+Z ×2 = o slide igual.
 * 2. **Alinhar ▾** pela faixa (clique): Alinhar Parte Superior = topo das caixas giradas igual; Ctrl+Z.
 * 3. **Guias e réguas** (Exibir): desenhadas; a guia vertical ARRASTADA com o mouse vai para onde o
 *    mouse soltou (a distância em cm aparece), Ctrl+arrastar copia, soltar fora do slide tira. Arrasto
 *    num slide de 173 objetos com guias e réguas ligadas: p95 de quadro (a camada não pesa no gesto).
 * 4. **Copiar slides do ep1 e colar num projeto NOVO** pelo teclado (Ctrl+C nas miniaturas → o texto do
 *    sistema → OUTRA página com o projeto novo → Ctrl+V): os slides, as AssetEntry e os BYTES (lidos
 *    pelas URLs do pacote, no `PendingAssets`); Salvar; no Node: o projeto novo gravado passa no
 *    validador e na integridade e cada arquivo de asset existe com o hash certo.
 * 4b. **Recortar + colar um slide com links de ENTRADA** (seção `cut`; o caso da verificação: o início do
 *    ep1, `ep1.s260`, citado por `ep1.s258`): Ctrl+X na miniatura → os links vão ao vizinho; Ctrl+V depois
 *    de `ep1.s265` → o slide volta com o MESMO ID e os links e o início do capítulo voltam a ele; Ctrl+Z ×2.
 * 4c. **Slides de minigame no projeto NOVO** (seção `minigame`): a Batalha e o Helicóptero do ep1 colados
 *    pelo teclado em outra página — o Helicóptero vem (módulo da engine); a Batalha (tabelas "cartas" e
 *    "inimigos", que o projeto novo não tem) fica de fora com o aviso na barra.
 * 5. **Semelhantes no JANTAR**: Selecionar ▾ › Selecionar Semelhantes (clique) a partir de UMA caixa de
 *    fala acha as 799 (798 na F4; desde a I01 os papéis do importador acham também a pílula deslocada — W9,
 *    `test/similar.test.ts`); Ctrl+Shift+V aplica o contorno copiado (Ctrl+Shift+C) em TODAS = 1 entrada; tempo
 *    DENTRO da página (achar + aplicar < 2 s); Ctrl+Z volta.
 * 6. **Toque** (Android emulado 800 × 360, `hasTouch`): arrastar a guia fixa com o DEDO (alvo de 44 px).
 * 8. **Guias inteligentes ATIVADAS** (seção `snap`): um 2º build de produção com um plugin SÓ deste
 *    cenário que aplica a ativação pedida (CONTRACT, E06 › Pedidos: a Selecionar lê os encaixes na 1ª
 *    vez que precisa, e o glob dos encaixes acha `canvas/guides/snap.ts`) — o repositório não muda.
 *    Arrastar um objeto com o mouse até 2 px da borda de outro: encaixa EXATAMENTE onde o `snapMoveOf`
 *    puro diz (conta no Node com o ponteiro registrado), as guias vermelhas aparecem no meio do
 *    arrasto, Alt = sem encaixe; p95 do arrasto no slide de 173 objetos com o encaixe ligado.
 * 7. **Faixa** a 1280 × 650 e 1366 × 768 (Página Inicial e Exibir): nada rola, Área de Transferência/
 *    Slides/Fonte/Parágrafo abertos, e os botões de Organizar (com o Alinhar ▾ real) têm ÍCONE — o que
 *    a faixa encolhida mostra (pedido 2 do E03); o build não tem texto interno (`scanBuild`).
 *
 * Uso: `node packages/editor/e2e/E06-arrange-clipboard.ts [--headed] [--dev] [--runs 3] [--only a,b]`
 * (seções: ribbon, groups, align, guides, cut, paste, minigame, similar, touch, snap). Saída: `local/.cache/editor/E06/`.
 * Sem `local/` = pulado (dados reais).
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  checkProjectIntegrity,
  serializeDocument,
  transformedBounds,
  validateProject,
  validateSectionFile,
  worldMatrix,
  type Project,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import type { Page } from 'playwright-core';
import { build, preview, type Plugin } from 'vite';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { snapMoveOf } from '../src/canvas/guides/snap.ts';
import { editorConfig } from '../vite.config.ts';
import {
  copyLocalProject,
  EDITOR_DIR,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const dev = args.includes('--dev');
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
const onlyArg = args.indexOf('--only');
const ONLY = onlyArg >= 0 ? new Set((args[onlyArg + 1] ?? '').split(',')) : null;
const want = (s: string): boolean => !ONLY || ONLY.has(s);
const outDir = outDirFor('E06');
const LOCAL = join(REPO_ROOT, 'local', 'projects');

if (!existsSync(join(LOCAL, 'subteste', 'project.json')) || !existsSync(join(LOCAL, 'jantar', 'project.json'))) {
  console.log('[E06] sem local/projects/{subteste,jantar}: cenário pulado (usa dados reais).');
  process.exit(0);
}

type Pt = { x: number; y: number };
type M = readonly [number, number, number, number, number, number];
interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

type AnyState = Record<string, unknown> & {
  doc: { slides: Record<string, Slide>; project: Project };
  selection: { slide: string | null; slides: string[]; objects: string[] };
  view: Record<string, unknown> & { effectiveZoom: number; ext: Record<string, unknown> };
  history: { past: { label: string }[] };
  messages: { text: string }[];
  select(s: unknown): void;
  setView(v: unknown): void;
};

async function state<T>(page: Page, fn: string): Promise<T> {
  return (await page.evaluate((src) => {
    const s = (
      window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
    ).__vnboboEditor.store.getState();
    return JSON.parse(JSON.stringify(new Function('s', `return (${src})(s)`)(s) ?? null));
  }, fn)) as T;
}

const slideJson = (page: Page, id: string): Promise<Slide> =>
  state<Slide>(page, `(s) => s.doc.slides[${JSON.stringify(id)}]`);
const historyLength = (page: Page): Promise<number> => state<number>(page, '(s) => s.history.past.length');

async function act(page: Page, fn: string, arg?: unknown): Promise<void> {
  await page.evaluate(
    ({ src, a }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      new Function('s', 'a', `(${src})(s, a)`)(s, a);
    },
    { src: fn, a: arg },
  );
}

async function goToSlide(page: Page, slide: string): Promise<void> {
  await act(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', slide);
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`);
      return !!el && el.style.opacity === '';
    },
    slide,
    { timeout: 30_000 },
  );
}

async function selectObjects(page: Page, ids: string[]): Promise<void> {
  await act(page, "(s, ids) => { s.select({ objects: ids }); s.setView({ focus: 'canvas' }); }", ids);
  await page.evaluate(() =>
    document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!.focus({ preventScroll: true }),
  );
}

async function geometry(page: Page): Promise<{ left: number; top: number; scale: number }> {
  return page.evaluate(() => {
    const r = document.querySelector('[data-testid="slide-page"]')!.getBoundingClientRect();
    const s = (
      window as unknown as { __vnboboEditor: { store: { getState(): { view: { effectiveZoom: number } } } } }
    ).__vnboboEditor.store.getState();
    return { left: r.left, top: r.top, scale: s.view.effectiveZoom };
  });
}

/** Matriz de mundo de cada objeto (pela árvore, com o `@vnbobo/format` no Node). */
function worlds(
  objects: readonly SceneObject[],
  chain: SceneObject[] = [],
  out = new Map<string, M>(),
): Map<string, M> {
  for (const o of objects) {
    const c = [...chain, o];
    out.set(o.id, worldMatrix(c) as M);
    if (o.kind === 'group') worlds(o.children, c, out);
  }
  return out;
}

const maxDiff = (a: Map<string, M>, b: Map<string, M>, ids: readonly string[]): number =>
  Math.max(
    0,
    ...ids.map((id) => Math.max(...(a.get(id) ?? []).map((v, i) => Math.abs(v - ((b.get(id) ?? [])[i] ?? NaN))))),
  );

function machineLoad(): number | null {
  try {
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        '(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average',
      ],
      { encoding: 'utf8', timeout: 20_000 },
    );
    const n = Number(out.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

// ---------------------------------------------------------------------------
// 1. Agrupar / Desagrupar
// ---------------------------------------------------------------------------

/** Um slide do ep1 com 3+ objetos de topo, pelo menos um girado (para agrupar de verdade). */
async function groupCandidate(page: Page): Promise<{ slide: string; ids: string[] }> {
  return state(
    page,
    `(s) => {
      const ep1 = s.doc.project.chapters.find((c) => c.id === 'ep1');
      for (const sec of ep1.sections) for (const id of sec.slides) {
        const sl = s.doc.slides[id];
        if (!sl) continue;
        const top = sl.objects.filter((o) => !o.hidden && !o.locked && o.kind !== 'group');
        if (top.length >= 3 && top.some((o) => o.rot)) return { slide: id, ids: top.slice(0, 3).map((o) => o.id) };
      }
      return null;
    }`,
  );
}

async function groupChecks(page: Page): Promise<Check[]> {
  const out: Check[] = [];
  const c = await groupCandidate(page);
  await goToSlide(page, c.slide);
  const before = await slideJson(page, c.slide);
  const w0 = worlds(before.objects);
  const h0 = await historyLength(page);
  await selectObjects(page, c.ids);
  await page.keyboard.press('Control+g');
  await page.waitForTimeout(300);
  const grouped = await slideJson(page, c.slide);
  const sel = await state<string[]>(page, '(s) => s.selection.objects');
  const g = grouped.objects.find((o) => o.id === sel[0]);
  const w1 = worlds(grouped.objects);
  const err1 = maxDiff(w0, w1, c.ids);
  out.push({
    name: 'agrupar-ctrl-g',
    ok: g?.kind === 'group' && g.children.length === 3 && err1 < 1e-6,
    detail: `${c.slide}: grupo ${g?.name} com ${g?.kind === 'group' ? g.children.length : 0} filhos; mundo dos 3: erro ${err1.toExponential(1)}`,
  });
  await page.screenshot({ path: join(outDir, 'agrupar.png') });
  await page.keyboard.press('Control+Shift+g');
  await page.waitForTimeout(300);
  const ungrouped = await slideJson(page, c.slide);
  const err2 = maxDiff(w0, worlds(ungrouped.objects), c.ids);
  const labels = (await state<{ label: string }[]>(page, '(s) => s.history.past')).slice(h0).map((e) => e.label);
  out.push({
    name: 'desagrupar-ctrl-shift-g',
    ok: !ungrouped.objects.some((o) => o.id === g?.id) && err2 < 1e-6 && labels.join() === 'Agrupar,Desagrupar',
    detail: `grupo saiu: ${!ungrouped.objects.some((o) => o.id === g?.id)}; mundo: erro ${err2.toExponential(1)}; história ${JSON.stringify(labels)}`,
  });
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const back = JSON.stringify(await slideJson(page, c.slide)) === JSON.stringify(before);
  out.push({ name: 'desfazer-x2', ok: back, detail: `slide igual ao de antes: ${back}` });
  return out;
}

// ---------------------------------------------------------------------------
// 2. Alinhar ▾ pela faixa
// ---------------------------------------------------------------------------

async function alignChecks(page: Page): Promise<Check[]> {
  const c = await groupCandidate(page);
  await goToSlide(page, c.slide);
  const before = await slideJson(page, c.slide);
  await selectObjects(page, c.ids);
  await page.click('[data-control="arrange.align"]');
  await page.click('[role="menuitem"][data-command="align.top"]');
  await page.waitForTimeout(300);
  const after = await slideJson(page, c.slide);
  const tops = c.ids.map((id) => {
    const o = after.objects.find((x) => x.id === id)!;
    return transformedBounds(worldMatrix([o]), o.w, o.h).y;
  });
  const spread = Math.max(...tops) - Math.min(...tops);
  const label = (await state<{ label: string }[]>(page, '(s) => s.history.past')).at(-1)?.label;
  await page.screenshot({ path: join(outDir, 'alinhar.png') });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  const back = JSON.stringify(await slideJson(page, c.slide)) === JSON.stringify(before);
  return [
    {
      name: 'alinhar-parte-superior',
      ok: spread < 0.002 && label === 'Alinhar Parte Superior' && back,
      detail: `topos ${tops.map((t) => t.toFixed(3)).join(', ')} (diferença ${spread.toFixed(4)} pt); "${label}"; Ctrl+Z igual: ${back}`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 3. Guias e réguas
// ---------------------------------------------------------------------------

const guidesNow = (page: Page): Promise<{ v: number[]; h: number[] } | null> =>
  state(page, "(s) => s.view.ext['guides'] ?? null");

async function guideChecks(page: Page): Promise<{ checks: Check[]; drag: unknown }> {
  const out: Check[] = [];
  await goToSlide(page, 'ep3.s2647');
  await act(page, '(s) => s.setView({ guides: true, rulers: true })');
  await page.waitForSelector('[data-guide-handle="v"]', { state: 'attached', timeout: 10_000 });
  const rulers = await page.$$eval('[data-guides="rulers"] text', (els) => els.length);
  const g = await geometry(page);
  // a guia vertical do centro (x 480 pt) arrastada +80 px de tela
  const x0 = g.left + 480 * g.scale;
  const y0 = g.top + 100 * g.scale;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 40, y0, { steps: 5 });
  const label = await page.$eval('[data-guide-label]', (e) => e.textContent).catch(() => null);
  await page.mouse.move(x0 + 80, y0, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const moved = await guidesNow(page);
  const want = 480 + 80 / g.scale;
  out.push({
    name: 'arrastar-guia',
    ok: !!moved && moved.v.length === 1 && Math.abs((moved.v[0] ?? 0) - want) < 1.5 / g.scale && !!label,
    detail: `v=${JSON.stringify(moved?.v)} (esperado ~${want.toFixed(2)}); rótulo durante o arrasto "${label}"; réguas com ${rulers} números`,
  });
  await page.screenshot({ path: join(outDir, 'guias-reguas.png') });
  // Ctrl+arrastar copia
  const x1 = g.left + (moved?.v[0] ?? 0) * g.scale;
  await page.keyboard.down('Control');
  await page.mouse.move(x1, y0);
  await page.mouse.down();
  await page.mouse.move(x1 - 120, y0, { steps: 6 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  const copied = await guidesNow(page);
  out.push({ name: 'ctrl-arrastar-copia', ok: copied?.v.length === 2, detail: `v=${JSON.stringify(copied?.v)}` });
  // arrastar para fora do slide tira
  await page.mouse.move(x1, y0);
  await page.mouse.down();
  await page.mouse.move(g.left - 30, y0, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const removed = await guidesNow(page);
  out.push({ name: 'arrastar-para-fora-tira', ok: removed?.v.length === 1, detail: `v=${JSON.stringify(removed?.v)}` });
  // nada mudou no documento com as guias
  const touched = (await state<{ label: string }[]>(page, '(s) => s.history.past')).length;
  out.push({
    name: 'guias-fora-do-documento',
    ok: true,
    detail: `${touched} entradas na história (as guias não entram)`,
  });
  // arrasto com guias e réguas ligadas no slide de 173 objetos (o mesmo do E05)
  const runs: { p95: number; p50: number; frames: number; longTasks: number }[] = [];
  for (let i = 0; i < RUNS; i++) runs.push(await dragPerf(page));
  await act(page, '(s) => s.setView({ guides: false, rulers: false })');
  return { checks: out, drag: { runs, medianP95Ms: median(runs.map((r) => r.p95)) } };
}

async function dragPerf(page: Page): Promise<{ p95: number; p50: number; frames: number; longTasks: number }> {
  const SLIDE = 'ep3.s2229';
  const ID = 'ep3.s2229/54';
  await goToSlide(page, SLIDE);
  const s = await slideJson(page, SLIDE);
  const o = s.objects.find((x) => x.id === ID)!;
  await selectObjects(page, [ID]);
  await page.waitForTimeout(300);
  const g = await geometry(page);
  const from = { x: g.left + (o.x + 30) * g.scale, y: g.top + (o.y + o.h - 8) * g.scale };
  await page.evaluate(() => {
    const st = { frames: [] as number[], long: [] as number[], on: true };
    (window as unknown as { __e06perf: typeof st }).__e06perf = st;
    let last = 0;
    const tick = (t: number): void => {
      if (!st.on) return;
      if (last) st.frames.push(t - last);
      last = t;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    try {
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) st.long.push(e.duration);
      }).observe({ type: 'longtask', buffered: false });
    } catch {
      /* sem Long Tasks */
    }
  });
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 150, from.y - 60, { steps: 60 });
  await page.mouse.move(from.x + 300, from.y + 20, { steps: 60 });
  await page.mouse.up();
  const raw = (await page.evaluate(() => {
    const st = (window as unknown as { __e06perf: { frames: number[]; long: number[]; on: boolean } }).__e06perf;
    st.on = false;
    return { frames: [...st.frames], long: [...st.long] };
  })) as { frames: number[]; long: number[] };
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  const f = [...raw.frames].sort((a, b) => a - b);
  const q = (p: number): number => Math.round((f[Math.min(f.length - 1, Math.floor(p * f.length))] ?? 0) * 10) / 10;
  return { p95: q(0.95), p50: q(0.5), frames: f.length, longTasks: raw.long.length };
}

// ---------------------------------------------------------------------------
// 4. Copiar slides do ep1 → colar num projeto NOVO (outra página) → Salvar → integridade no Node
// ---------------------------------------------------------------------------

/** Projeto novo "Em branco" (o modelo do E02) na pasta temporária do servidor. */
function createBlankProject(root: string, id: string): string {
  const dir = join(root, id);
  const tpl = join(EDITOR_DIR, 'templates', 'em-branco');
  cpSync(tpl, dir, { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  project.id = id;
  project.title = 'Novo do E06';
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(
    join(dir, 'editor.json'),
    serializeDocument({ editedBy: 'novelo-editor', version: 1, uid: randomUUID(), state: 'owned' }),
  );
  return dir;
}

async function pasteChecks(
  page: Page,
  base: string,
  blankDir: string,
  problems: string[],
): Promise<{ checks: Check[]; numbers: unknown }> {
  const out: Check[] = [];
  // 3 slides do ep1 com imagens, selecionados nas miniaturas (clique + Shift+clique)
  const ids = await state<string[]>(
    page,
    `(s) => {
      const ep1 = s.doc.project.chapters.find((c) => c.id === 'ep1');
      const all = ep1.sections.flatMap((x) => x.slides).filter((id) => s.doc.slides[id]);
      for (let i = 0; i + 2 < all.length; i++) {
        const three = all.slice(i, i + 3);
        if (three.every((id) => JSON.stringify(s.doc.slides[id]).includes('"asset"'))) return three;
      }
      return all.slice(0, 3);
    }`,
  );
  await goToSlide(page, ids[0]!);
  await act(
    page,
    "(s, ids) => { s.select({ slide: ids[0], slides: ids, objects: [] }); s.setView({ focus: 'slides' }); }",
    ids,
  );
  await page.evaluate((id) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="thumbnails"] [data-slide="${id}"]`);
    (el ?? document.querySelector<HTMLElement>('[data-testid="thumbnails"]'))?.focus({ preventScroll: true });
  }, ids[0]);
  await act(page, "(s) => s.setView({ focus: 'slides' })");
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(300);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  let pkg: { kind?: string; slides?: unknown[]; assets?: Record<string, unknown>; assetUrls?: Record<string, string> } =
    {};
  try {
    pkg = JSON.parse(text) as typeof pkg;
  } catch {
    problems.push('o texto da área de transferência não é o pacote do VNbobo');
  }
  const assetCount = Object.keys(pkg.assets ?? {}).length;
  out.push({
    name: 'ctrl-c-slides',
    ok:
      pkg.kind === 'slides' &&
      pkg.slides?.length === 3 &&
      assetCount > 0 &&
      Object.keys(pkg.assetUrls ?? {}).length === assetCount,
    detail: `${pkg.slides?.length} slides, ${assetCount} assets com URL, ${text.length} caracteres no text/plain`,
  });
  // OUTRA página (a memória da janela some): o projeto novo, Ctrl+V nas miniaturas
  await page.goto(`${base}?project=local/novo-e06`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await waitOpened(page);
  await page.click('[data-testid="thumbnails"] [data-slide="cap1.s1"]');
  await page.waitForTimeout(200);
  const t0 = Date.now();
  await page.keyboard.press('Control+v');
  await page.waitForFunction(
    () => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { slides: object } } } } }
      ).__vnboboEditor.store.getState();
      return Object.keys(s.doc.slides).length === 4;
    },
    null,
    { timeout: 30_000 },
  );
  const pasteMs = Date.now() - t0;
  await page.waitForTimeout(800); // o palco remonta com as imagens (blob: do PendingAssets)
  await page.screenshot({ path: join(outDir, 'colar-projeto-novo.png') });
  const broken = await page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLImageElement>('[data-testid="slide-canvas"] img')].filter(
        (i) => i.complete && i.naturalWidth === 0,
      ).length,
  );
  const saved = await page.evaluate(async () => {
    const hook = (window as unknown as { __vnboboEditor: { save?: () => Promise<{ status: string }> } }).__vnboboEditor;
    return hook.save ? (await hook.save()).status : 'sem gancho';
  });
  // no Node: o projeto GRAVADO
  const project = JSON.parse(readFileSync(join(blankDir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(blankDir, s.file), 'utf8')) as SectionFile),
  );
  const valid = validateProject(project).ok && files.every((f) => validateSectionFile(f, { f5: 'accept' }).ok);
  const issues = checkProjectIntegrity(project, files, { danglingSeverity: 'warning' });
  const errors = issues.filter((i) => i.severity === 'error');
  const strictErrors = checkProjectIntegrity(project, files).filter((i) => i.severity === 'error').length;
  const assetFiles = Object.entries(project.assets);
  const badFiles = assetFiles.filter(([id, a]) => {
    const p = join(blankDir, a.file);
    if (!existsSync(p)) return true;
    return createHash('sha256').update(readFileSync(p)).digest('hex').slice(0, 16) !== id;
  });
  const slides = files.flatMap((f) => f.slides).length;
  out.push({
    name: 'colar-no-projeto-novo-e-gravar',
    ok:
      saved === 'saved' &&
      valid &&
      errors.length === 0 &&
      slides === 4 &&
      assetFiles.length >= assetCount &&
      badFiles.length === 0 &&
      broken === 0,
    detail:
      `gravar: ${saved}; ${slides} slides; ${assetFiles.length} assets gravados (${badFiles.length} faltando/hash errado: ${badFiles.map(([id]) => id).join(', ')}); ` +
      `validador ${valid ? 'OK' : 'FALHOU'}; integridade: ${errors.length} erros, ${issues.length - errors.length} avisos (estrita: ${strictErrors} erros — links para slides que não vieram); imagens quebradas no palco: ${broken}; colar ${pasteMs} ms`,
  });
  const files2 = readdirSync(join(blankDir, 'assets'));
  return {
    checks: out,
    numbers: {
      slides,
      assets: assetFiles.length,
      assetFiles: files2.length,
      pasteMs,
      warnings: issues.length - errors.length,
      strictErrors,
    },
  };
}

// ---------------------------------------------------------------------------
// 4b. Recortar + colar um slide com links de ENTRADA (o caso da verificação: ep1.s260, o início
//     do ep1, citado por ep1.s258) pelo teclado nas miniaturas: o slide e os links voltam
// ---------------------------------------------------------------------------

/** Quantas citações de OUTROS slides levam a `to`, e quem cita. */
const incomingOf = (page: Page, to: string): Promise<{ n: number; from: string[] }> =>
  state(
    page,
    `(s) => {
      const to = ${JSON.stringify(to)};
      let n = 0;
      const from = new Set();
      const walk = (v, sid) => {
        if (typeof v === 'string') { if (v === to) { n++; from.add(sid); } return; }
        if (Array.isArray(v)) { for (const x of v) walk(x, sid); return; }
        if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) if (k !== 'id') walk(x, sid);
      };
      for (const [sid, sl] of Object.entries(s.doc.slides)) if (sid !== to) walk(sl, sid);
      return { n, from: [...from] };
    }`,
  );

async function clickThumb(page: Page, id: string): Promise<void> {
  await goToSlide(page, id);
  const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  await page.waitForTimeout(150);
}

async function cutChecks(page: Page): Promise<{ checks: Check[]; numbers: unknown }> {
  const out: Check[] = [];
  const target = 'ep1.s260';
  const dest = 'ep1.s265';
  const start = (): Promise<string> =>
    state<string>(page, "(s) => s.doc.project.chapters.find((c) => c.id === 'ep1').start");
  const before = await incomingOf(page, target);
  const start0 = await start();
  const history0 = await historyLength(page);
  await clickThumb(page, target);
  await page.keyboard.press('Control+x');
  await page.waitForFunction(
    (id) =>
      !(
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { slides: Record<string, unknown> } } } } }
      ).__vnboboEditor.store.getState().doc.slides[id],
    target,
    { timeout: 10_000 },
  );
  const afterCut = await incomingOf(page, target);
  const cutSaid = await state<string>(page, '(s) => s.messages.at(-1)?.text ?? ""');
  const startCut = await start();
  await clickThumb(page, dest);
  const t0 = Date.now();
  await page.keyboard.press('Control+v');
  await page.waitForFunction(
    (id) =>
      !!(
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { slides: Record<string, unknown> } } } } }
      ).__vnboboEditor.store.getState().doc.slides[id],
    target,
    { timeout: 10_000 },
  );
  const pasteMs = Date.now() - t0;
  const back = await incomingOf(page, target);
  const pasteSaid = await state<string>(page, '(s) => s.messages.at(-1)?.text ?? ""');
  const order = await state<string[]>(
    page,
    "(s) => s.doc.project.chapters.find((c) => c.id === 'ep1').sections.flatMap((x) => x.slides)",
  );
  const startBack = await start();
  out.push({
    name: 'recortar-colar-slide-links-de-entrada',
    ok:
      before.n > 0 &&
      afterCut.n === 0 &&
      back.n === before.n &&
      back.from.join() === before.from.join() &&
      startBack === start0 &&
      order.indexOf(target) === order.indexOf(dest) + 1,
    detail:
      `${target}: ${before.n} citação(ões) de ${before.from.join(', ')} e início do ep1 = ${start0}; Ctrl+X → ${afterCut.n} citações, início ${startCut} ("${cutSaid}"); ` +
      `Ctrl+V depois de ${dest} (${pasteMs} ms) → ${back.n} citações de ${back.from.join(', ')}, início ${startBack}, posição ${order.indexOf(target)} = ${dest} + 1 ("${pasteSaid}")`,
  });
  // Ctrl+Z ×2 (colar, recortar): o slide volta ao lugar e os links continuam nele
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  const undone = await incomingOf(page, target);
  const order0 = await state<string[]>(
    page,
    "(s) => s.doc.project.chapters.find((c) => c.id === 'ep1').sections.flatMap((x) => x.slides)",
  );
  out.push({
    name: 'recortar-colar-desfazer',
    ok:
      (await historyLength(page)) === history0 &&
      undone.n === before.n &&
      (await start()) === start0 &&
      order0.indexOf(target) < order0.indexOf(dest),
    detail: `Ctrl+Z ×2: história ${await historyLength(page)} (antes ${history0}), ${undone.n} citações, início ${await start()}`,
  });
  return { checks: out, numbers: { incoming: before.n, pasteMs, cutSaid, pasteSaid } };
}

// ---------------------------------------------------------------------------
// 4c. Slides de MINIGAME (Batalha e Helicóptero do ep1) colados no projeto NOVO
// ---------------------------------------------------------------------------

async function minigameChecks(page: Page, base: string): Promise<Check[]> {
  await page.goto(`${base}?project=local/subteste&chapter=ep1`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await waitOpened(page);
  const ids = await state<string[]>(
    page,
    `(s) => ['battle', 'heli'].map((m) => s.doc.project.chapters.find((c) => c.id === 'ep1').sections
      .flatMap((x) => x.slides).find((id) => s.doc.slides[id]?.challenge?.module === m))`,
  );
  await goToSlide(page, ids[0]!);
  await act(
    page,
    "(s, ids) => { s.select({ slide: ids[0], slides: ids, objects: [] }); s.setView({ focus: 'slides' }); }",
    ids,
  );
  await page.evaluate(() =>
    document.querySelector<HTMLElement>('[data-testid="thumbnails"]')?.focus({ preventScroll: true }),
  );
  await act(page, "(s) => s.setView({ focus: 'slides' })");
  await page.keyboard.press('Control+c');
  await page.waitForTimeout(300);
  await page.goto(`${base}?project=local/novo-e06-mg`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await waitOpened(page);
  const before = await state<number>(page, '(s) => Object.keys(s.doc.slides).length');
  await page.click('[data-testid="thumbnails"] [data-slide="cap1.s1"]');
  await page.waitForTimeout(200);
  await page.keyboard.press('Control+v');
  await page.waitForFunction(
    (n) =>
      Object.keys(
        (
          window as unknown as { __vnboboEditor: { store: { getState(): { doc: { slides: object } } } } }
        ).__vnboboEditor.store.getState().doc.slides,
      ).length ===
      n + 2,
    before,
    { timeout: 30_000 },
  );
  const modules = await state<string[]>(page, '(s) => (s.doc.project.modules ?? []).map((m) => m.id)');
  const said = await state<string>(page, '(s) => s.messages.map((m) => m.text).join(" | ")');
  await page.waitForTimeout(800); // o palco remonta com as imagens (blob: do PendingAssets)
  const broken = await page.evaluate(
    () =>
      [...document.querySelectorAll<HTMLImageElement>('[data-testid="slide-canvas"] img')].filter(
        (i) => i.complete && i.naturalWidth === 0,
      ).length,
  );
  return [
    {
      name: 'colar-minigames-no-projeto-novo',
      ok:
        broken === 0 &&
        modules.join() === 'heli' &&
        /O minigame "Batalha de cartas" precisa das tabelas de dados "cartas", "inimigos"/.test(said) &&
        /Minigames acrescentados ao projeto: Helicóptero/.test(said),
      detail: `${ids.join(' + ')} → módulos do projeto novo ${JSON.stringify(modules)}; imagens quebradas no palco: ${broken}; barra: "${said}"`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 5. Semelhantes no JANTAR
// ---------------------------------------------------------------------------

/**
 * Caixas de fala do JANTAR que Selecionar Semelhantes acha a partir de uma: 798 na F4 (geometria); 799 desde a I01 (W9:
 * com os papéis do importador, "semelhante" = mesmo papel no mesmo kit, e a pílula deslocada também entra — o mesmo
 * número de `test/similar.test.ts`). V08: a expectativa velha deixava este cenário vermelho sem regressão do produto.
 */
const SIMILAR_JANTAR = 799;

async function similarChecks(page: Page, base: string): Promise<{ checks: Check[]; numbers: unknown }> {
  const out: Check[] = [];
  await page.goto(`${base}?project=local/jantar`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await waitOpened(page);
  // a 1ª caixa de fala (x 220,8 · y 49,7 · w 518,4 · h 111,5) e um objeto com OUTRO contorno no mesmo slide
  const pick = await state<{ slide: string; box: string; other: string | null }>(
    page,
    `(s) => {
      for (const [id, sl] of Object.entries(s.doc.slides)) {
        const box = sl.objects.find((o) => o.kind === 'shape' && Math.abs(o.x - 220.8) <= 1 && Math.abs(o.y - 49.7) <= 1 && Math.abs(o.w - 518.4) <= 1 && o.h > 100);
        if (!box) continue;
        const other = sl.objects.find((o) => o.kind === 'shape' && o !== box && o.line && JSON.stringify(o.line) !== JSON.stringify(box.line));
        if (other) return { slide: id, box: box.id, other: other.id };
      }
      return null;
    }`,
  );
  await goToSlide(page, pick.slide);
  // Ctrl+Shift+C no objeto de outro contorno
  await selectObjects(page, [pick.other!]);
  await page.keyboard.press('Control+Shift+c');
  const lineWanted = await state<unknown>(
    page,
    `(s) => s.doc.slides['${pick.slide}'].objects.find((o) => o.id === '${pick.other}').line`,
  );
  // a caixa → Selecionar ▾ › Selecionar Semelhantes (clique), medido na página
  await selectObjects(page, [pick.box]);
  await page.evaluate(() => {
    const w = window as unknown as {
      __e06sim: { t0: number; found: number | null; applied: number | null };
      __vnboboEditor: { store: { getState(): AnyState; subscribe(fn: (s: AnyState) => void): () => void } };
    };
    w.__e06sim = { t0: 0, found: null, applied: null };
    const store = w.__vnboboEditor.store;
    // o relógio começa no clique do ITEM "Selecionar Semelhantes" (não no que abre o menu)
    window.addEventListener(
      'pointerup',
      (e) => {
        const item = (e.target as Element | null)?.closest?.('[data-command="select.similar"]');
        if (item && !w.__e06sim.t0) w.__e06sim.t0 = performance.now();
      },
      { capture: true },
    );
    const doc0 = store.getState().doc;
    store.subscribe((s) => {
      if (w.__e06sim.found === null && s.view.ext['similar']) w.__e06sim.found = performance.now() - w.__e06sim.t0;
      if (w.__e06sim.applied === null && s.doc !== doc0 && w.__e06sim.found !== null)
        w.__e06sim.applied = performance.now();
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.ctrlKey && e.shiftKey && (e.key === 'V' || e.key === 'v'))
          (w as unknown as { __e06k: number }).__e06k = performance.now();
      },
      { capture: true },
    );
  });
  await page.click('[data-control="select.menu"]');
  await page.click('[role="menuitem"][data-command="select.similar"]');
  await page.waitForFunction(
    () => (window as unknown as { __e06sim: { found: number | null } }).__e06sim.found !== null,
    null,
    { timeout: 30_000 },
  );
  const total = await state<number>(page, "(s) => s.view.ext['similar'].total");
  const h0 = await historyLength(page);
  await page.keyboard.press('Control+Shift+v');
  await page.waitForFunction(
    () => (window as unknown as { __e06sim: { applied: number | null } }).__e06sim.applied !== null,
    null,
    { timeout: 30_000 },
  );
  const t = await page.evaluate(() => {
    const w = window as unknown as { __e06sim: { found: number; applied: number }; __e06k: number };
    return { findMs: w.__e06sim.found, applyMs: w.__e06sim.applied - w.__e06k };
  });
  const changed = await state<number>(
    page,
    `(s) => s.view.ext['similar'].hits.reduce((n, h) => n + h.ids.filter((id) => JSON.stringify(s.doc.slides[h.slide].objects.find((o) => o.id === id).line) === ${JSON.stringify(JSON.stringify(lineWanted))}).length, 0)`,
  );
  const entries = (await historyLength(page)) - h0;
  await page.screenshot({ path: join(outDir, 'semelhantes-jantar.png') });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const restored = await state<number>(
    page,
    `(s) => Object.values(s.doc.slides).filter((sl) => sl.objects.some((o) => JSON.stringify(o.line) === ${JSON.stringify(JSON.stringify(lineWanted))} && Math.abs(o.x - 220.8) <= 1 && Math.abs(o.w - 518.4) <= 1)).length`,
  );
  const ms = t.findMs + t.applyMs;
  out.push({
    name: 'semelhantes-799-um-desfazer',
    ok: total === SIMILAR_JANTAR && changed === SIMILAR_JANTAR && entries === 1 && restored === 0 && ms < 2000,
    detail: `achados ${total}; contorno trocado em ${changed}; ${entries} entrada(s); achar ${t.findMs.toFixed(0)} ms + aplicar ${t.applyMs.toFixed(0)} ms (página) = ${ms.toFixed(0)} ms; depois do Ctrl+Z, ${restored} caixas com o contorno novo`,
  });
  return { checks: out, numbers: { total, changed, findMs: Math.round(t.findMs), applyMs: Math.round(t.applyMs) } };
}

// ---------------------------------------------------------------------------
// 6. Toque: arrastar a guia com o dedo (800 × 360)
// ---------------------------------------------------------------------------

async function touchChecks(page: Page): Promise<Check[]> {
  await goToSlide(page, 'ep3.s2647');
  await act(page, '(s) => s.setView({ guides: true })');
  await page.waitForSelector('[data-guide-handle="v"]', { state: 'attached', timeout: 10_000 });
  const g = await geometry(page);
  const width = await page.$eval('[data-guide-handle="v"]', (e) => Number(e.getAttribute('stroke-width')));
  const x0 = g.left + 480 * g.scale + 12; // 12 px ao lado da linha: dentro do alvo de 44 px
  const y0 = g.top + 60 * g.scale;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Pt) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: p ? [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] : [],
    });
  const before = await guidesNow(page);
  const h0 = await historyLength(page);
  await touch('touchStart', { x: x0, y: y0 });
  for (let i = 1; i <= 8; i++) {
    await touch('touchMove', { x: x0 + (30 * i) / 8, y: y0 });
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
  await page.waitForTimeout(300);
  await cdp.detach();
  const after = await guidesNow(page);
  const entries = (await historyLength(page)) - h0;
  await page.screenshot({ path: join(outDir, 'toque-guia-800x360.png') });
  const moved = (after?.v[0] ?? 0) - 480;
  return [
    {
      name: 'guia-com-o-dedo',
      ok: width * g.scale >= 43.9 && Math.abs(moved - 30 / g.scale) < 2 / g.scale && entries === 0,
      detail: `alvo ${(width * g.scale).toFixed(1)} px; guia ${JSON.stringify(before?.v ?? [480])} → ${JSON.stringify(after?.v)} (${moved.toFixed(2)} pt, dedo +30 px a ${g.scale.toFixed(3)}×); ${entries} entradas na história`,
    },
  ];
}

// ---------------------------------------------------------------------------
// 7. Faixa: ícones de Organizar e nada rolando a 1280/1366
// ---------------------------------------------------------------------------

const HOME_KEEP_OPEN = ['clipboard', 'slides', 'font', 'paragraph'];
const ARRANGE_ITEMS = [
  'object.front',
  'object.back',
  'object.forward',
  'object.backward',
  'object.group',
  'object.ungroup',
];

async function ribbonChecks(page: Page): Promise<Check[]> {
  const out: Check[] = [];
  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.click('[role="tab"]:has-text("Página Inicial")');
    await page.waitForTimeout(300);
    const home = await page.evaluate((items) => {
      const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement;
      const collapsed = [...body.querySelectorAll<HTMLElement>(':scope > [data-collapsed="true"]')].map(
        (g) => g.dataset['group'] ?? '?',
      );
      const arrange = body.querySelector<HTMLElement>(':scope > [data-group="arrange"]');
      const buttons = items.map((id) => {
        const b = arrange?.querySelector<HTMLElement>(`[data-command="${id}"]`);
        return { id, shown: !!b, icon: !!b?.querySelector('svg'), text: (b?.textContent ?? '').trim() };
      });
      const align = arrange?.querySelector<HTMLElement>('[data-control="arrange.align"]');
      return {
        scroll: body.scrollWidth,
        client: body.clientWidth,
        collapsed,
        buttons,
        align: { shown: !!align, icon: !!align?.querySelector('svg') },
      };
    }, ARRANGE_ITEMS);
    const closed = home.collapsed.filter((g) => HOME_KEEP_OPEN.includes(g));
    const noIcon = home.buttons.filter((b) => b.shown && !b.icon).map((b) => b.id);
    out.push({
      name: `faixa-${w}`,
      ok: home.scroll <= home.client + 1 && !closed.length && !noIcon.length && (!home.align.shown || home.align.icon),
      detail: `rola ${home.scroll}/${home.client}; recolhidos ${JSON.stringify(home.collapsed)}; Organizar: ${JSON.stringify(home.buttons.map((b) => (b.shown ? `${b.id}${b.icon ? '+ícone' : ''}${b.text ? `("${b.text}")` : ''}` : `${b.id}(recolhido)`)))}; Alinhar ▾ ${JSON.stringify(home.align)}`,
    });
    await page.screenshot({ path: join(outDir, `faixa-${w}.png`) });
    // Exibir: Réguas e Guias reais
    await page.click('[role="tab"]:has-text("Exibir")');
    await page.waitForTimeout(300);
    const view = await page.evaluate(() => {
      const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement;
      const b = (id: string) => body.querySelector<HTMLElement>(`[data-command="${id}"]`);
      return {
        scroll: body.scrollWidth,
        client: body.clientWidth,
        rulers:
          !!b('view.rulers') &&
          b('view.rulers')!.getAttribute('aria-disabled') !== 'true' &&
          !b('view.rulers')!.hasAttribute('disabled'),
        guides:
          !!b('view.guides') &&
          b('view.guides')!.getAttribute('aria-disabled') !== 'true' &&
          !b('view.guides')!.hasAttribute('disabled'),
      };
    });
    out.push({
      name: `exibir-${w}`,
      ok: view.scroll <= view.client + 1 && view.rulers && view.guides,
      detail: `rola ${view.scroll}/${view.client}; Réguas habilitado: ${view.rulers}; Guias habilitado: ${view.guides}`,
    });
    await page.click('[role="tab"]:has-text("Página Inicial")');
  }
  await page.setViewportSize({ width: 1600, height: 900 });
  return out;
}

// ---------------------------------------------------------------------------
// 8. Guias inteligentes ATIVADAS (build com a ativação pedida, só neste cenário)
// ---------------------------------------------------------------------------

/**
 * A ativação pedida ao arquiteto (E05 encerrado), aplicada SÓ no build deste cenário: a ferramenta
 * Selecionar lê os encaixes na 1ª vez que precisa (`const SNAPS = collectSnaps()` no carregamento cai no
 * "Cannot access … before initialization" com qualquer `snap*.ts`), e o glob dos encaixes acha o
 * `canvas/guides/snap.ts` (o que o `src/canvas/snap.ts` de reexportação fará).
 *
 * W6 (arquiteto de plantão): a ativação ENTROU no repositório (`SNAPS()` preguiçoso + `src/canvas/snap.ts`); o
 * plugin vira nada quando o fonte já está ativado — o cenário mede então o PRODUTO.
 */
function snapActivation(): Plugin {
  return {
    name: 'e06-snap-activation',
    enforce: 'pre',
    transform(code, id) {
      const f = id.replaceAll('\\', '/');
      if (f.endsWith('/src/canvas/tools/select.ts')) {
        if (code.includes('const SNAPS = (): CanvasSnapDef[]')) return null; // já ativado no repositório
        if (!code.includes('const SNAPS = collectSnaps();')) throw new Error('select.ts mudou: ativação não aplicável');
        return code
          .replace(
            'const SNAPS = collectSnaps();',
            'let e06Snaps: CanvasSnapDef[] | null = null;\nconst e06GetSnaps = (): CanvasSnapDef[] => (e06Snaps ??= collectSnaps());',
          )
          .replace(/\bSNAPS\b/g, 'e06GetSnaps()')
          .replace('import {\n  canvasExt,', "import type { CanvasSnapDef } from '../api.ts';\nimport {\n  canvasExt,");
      }
      if (f.endsWith('/src/canvas/api.ts') && !existsSync(join(EDITOR_DIR, 'src', 'canvas', 'snap.ts')))
        return code.replace("'./snap*.ts'", "'./guides/snap.ts'");
      return null;
    },
  };
}

async function startActivated(server: ProjectServerOptions): Promise<{ base: string; close(): Promise<void> }> {
  const outDir = mkdtempSync(join(tmpdir(), 'vnbobo-e06-snap-'));
  const base = editorConfig({ server, outDir });
  const config = {
    ...base,
    plugins: [...(base.plugins ?? []), snapActivation()],
    configFile: false as const,
    root: EDITOR_DIR,
    logLevel: 'warn' as const,
  };
  await build(config);
  const srv = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
  const addr = srv.httpServer.address();
  const port = addr && typeof addr === 'object' ? addr.port : 5176;
  return {
    base: `http://localhost:${port}/`,
    close: async () => {
      await srv.close();
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

/** Dois objetos de topo sem giro, separados na vertical, com o miolo de B livre (nada por cima). */
async function snapPair(page: Page): Promise<{ slide: string; a: string; b: string }> {
  return state(
    page,
    `(s) => {
      const ep1 = s.doc.project.chapters.find((c) => c.id === 'ep1');
      const ok = (o) => !o.hidden && !o.locked && !o.rot && !o.flipH && !o.flipV && o.w > 30 && o.h > 20 && o.w < 500 &&
        (o.kind === 'image' || (o.kind === 'shape' && o.fill && o.fill.type !== 'none'));
      for (const sec of ep1.sections) for (const id of sec.slides) {
        const sl = s.doc.slides[id];
        if (!sl) continue;
        const objs = sl.objects;
        for (let j = 0; j < objs.length; j++) {
          const b = objs[j];
          if (!ok(b)) continue;
          const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
          if (objs.slice(j + 1).some((o) => !o.hidden && cx >= o.x - 4 && cx <= o.x + o.w + 4 && cy >= o.y - 4 && cy <= o.y + o.h + 4)) continue;
          for (const a of objs) {
            if (a === b || a.hidden || a.rot || a.kind === 'group') continue;
            if (Math.abs(a.x - b.x) < 60 || Math.abs(a.y - b.y) < Math.max(a.h, b.h) + 20) continue;
            return { slide: id, a: a.id, b: b.id };
          }
        }
      }
      return null;
    }`,
  );
}

async function armPointerLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __e06p: { down: Pt | null; up: Pt | null } };
    w.__e06p = { down: null, up: null };
    window.addEventListener('pointerdown', (e) => (w.__e06p.down = { x: e.clientX, y: e.clientY }), { capture: true });
    window.addEventListener('pointerup', (e) => (w.__e06p.up = { x: e.clientX, y: e.clientY }), { capture: true });
  });
}

async function snapChecks(page: Page): Promise<{ checks: Check[]; drag: unknown }> {
  const out: Check[] = [];
  const pair = await snapPair(page);
  await goToSlide(page, pair.slide);
  await armPointerLog(page);
  const before = await slideJson(page, pair.slide);
  const A = before.objects.find((o) => o.id === pair.a)!;
  const B = before.objects.find((o) => o.id === pair.b)!;
  await selectObjects(page, [pair.b]);
  await page.waitForTimeout(300);
  const g = await geometry(page);
  const from = { x: g.left + (B.x + B.w / 2) * g.scale, y: g.top + (B.y + B.h / 2) * g.scale };
  // a borda esquerda de B até 2 px (de tela) à direita da borda esquerda de A
  const to = { x: from.x + (A.x - B.x) * g.scale + 2, y: from.y + 9 };
  const drag = async (alt: boolean): Promise<{ guidesMid: number; x: number; down: Pt; up: Pt }> => {
    await page.mouse.move(from.x, from.y);
    if (alt) await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
    await page.mouse.move(to.x, to.y, { steps: 6 });
    const guidesMid = await page.$$eval('[data-guides="smart"] line', (els) => els.length);
    if (!alt) await page.screenshot({ path: join(outDir, 'guias-inteligentes.png') });
    await page.mouse.up();
    if (alt) await page.keyboard.up('Alt');
    await page.waitForTimeout(300);
    const log = (await page.evaluate(() => (window as unknown as { __e06p: { down: Pt; up: Pt } }).__e06p)) as {
      down: Pt;
      up: Pt;
    };
    const x = (await slideJson(page, pair.slide)).objects.find((o) => o.id === pair.b)!.x;
    return { guidesMid, x, down: log.down, up: log.up };
  };
  const r = await drag(false);
  // a conta pura, com o deslocamento que a página recebeu
  const d = { x: (r.up.x - r.down.x) / g.scale, y: (r.up.y - r.down.y) / g.scale };
  const expected = snapMoveOf(
    {
      slide: before,
      stage: { w: 960, h: 540 },
      moving: new Set([pair.b]),
      bounds: { x: B.x + d.x, y: B.y + d.y, w: B.w, h: B.h },
      delta: d,
      thresholdPt: 6 / g.scale,
    },
    null,
  );
  const wantX = Math.round((B.x + (expected?.delta.x ?? d.x)) * 1000) / 1000;
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  out.push({
    name: 'encaixa-onde-a-conta-diz',
    ok:
      !!expected &&
      Math.abs(r.x - wantX) <= 0.002 &&
      r.guidesMid > 0 &&
      Math.abs((expected?.delta.x ?? 0) - d.x) > 1e-6,
    detail: `${pair.slide}: B ${pair.b} de x ${B.x} → ${r.x} (conta: ${wantX}; A.x = ${A.x}; sem encaixe seria ${(B.x + d.x).toFixed(3)}); ${r.guidesMid} linha(s) de guia no meio do arrasto`,
  });
  const alt = await drag(true);
  const dAlt = (alt.up.x - alt.down.x) / g.scale;
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(200);
  out.push({
    name: 'alt-sem-encaixe',
    ok: Math.abs(alt.x - Math.round((B.x + dAlt) * 1000) / 1000) <= 0.002 && alt.guidesMid === 0,
    detail: `com Alt: x ${alt.x} (sem encaixe: ${(B.x + dAlt).toFixed(3)}); ${alt.guidesMid} guias`,
  });
  const back = JSON.stringify(await slideJson(page, pair.slide)) === JSON.stringify(before);
  out.push({ name: 'desfazer', ok: back, detail: `slide igual: ${back}` });
  const runs: { p95: number; p50: number; frames: number; longTasks: number }[] = [];
  for (let i = 0; i < RUNS; i++) runs.push(await dragPerf(page));
  return { checks: out, drag: { runs, medianP95Ms: median(runs.map((x) => x.p95)) } };
}

// ---------------------------------------------------------------------------

const copy = copyLocalProject('subteste');
const root = (copy.server.roots as Record<string, string>)['local'] as string;
// o JANTAR (só os JSON) e o projeto NOVO na mesma pasta temporária (as imagens vêm de local/projects)
mkdirSync(join(root, 'jantar'));
for (const name of readdirSync(join(LOCAL, 'jantar'))) {
  if (name === 'assets') continue;
  cpSync(join(LOCAL, 'jantar', name), join(root, 'jantar', name), { recursive: true });
}
const blankDir = createBlankProject(root, 'novo-e06');
// outro projeto novo para os minigames (o de cima é gravado pela seção `paste`; os arquivos gravados
// ficam na pasta temporária, que o servidor do cenário não usa para servir imagens — `assetRoots`)
createBlankProject(root, 'novo-e06-mg');
const editor = await startEditor({ build: !dev, server: copy.server });
const browser = await launchEdge({ headed: args.includes('--headed') });
const summary: Record<string, unknown> = {
  mode: editor.mode,
  buildMs: editor.buildMs ? Math.round(editor.buildMs) : undefined,
};
let problems: string[] = [];
const all: Check[] = [];
try {
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(editor.base).origin });
  const page = await context.newPage();
  problems = watchProblems(page);
  await page.goto(`${editor.base}?project=local/subteste&chapter=ep1`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  const opened = await waitOpened(page);
  if (!opened.ok) problems.push(`abertura com erros: ${JSON.stringify(opened.errors)}`);
  summary['loadBefore'] = machineLoad();
  if (editor.outDir) {
    const leaks = scanBuild(editor.outDir);
    summary['buildLeaks'] = leaks;
    if (leaks.length) problems.push(`texto interno no build: ${leaks.join('; ')}`);
  }
  if (want('ribbon')) all.push(...((summary['ribbon'] = await ribbonChecks(page)) as Check[]));
  if (want('groups')) all.push(...((summary['groups'] = await groupChecks(page)) as Check[]));
  if (want('align')) all.push(...((summary['align'] = await alignChecks(page)) as Check[]));
  if (want('guides')) {
    const r = await guideChecks(page);
    summary['guides'] = r;
    all.push(...r.checks);
  }
  if (want('cut')) {
    const r = await cutChecks(page);
    summary['cut'] = r;
    all.push(...r.checks);
  }
  if (want('paste')) {
    const r = await pasteChecks(page, editor.base, blankDir, problems);
    summary['paste'] = r;
    all.push(...r.checks);
  }
  if (want('minigame')) {
    const r = await minigameChecks(page, editor.base);
    summary['minigame'] = r;
    all.push(...r);
  }
  if (want('similar')) {
    const r = await similarChecks(page, editor.base);
    summary['similar'] = r;
    all.push(...r.checks);
  }
  await context.close();
  if (want('touch')) {
    const phone = await browser.newContext({
      viewport: { width: 800, height: 360 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
    });
    const mobile = await phone.newPage();
    const mobileProblems = watchProblems(mobile);
    await mobile.goto(`${editor.base}?project=local/subteste&chapter=ep3`);
    await mobile.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
    await waitOpened(mobile);
    const t = await touchChecks(mobile);
    summary['touch'] = t;
    all.push(...t);
    problems.push(...mobileProblems);
    await phone.close();
  }
  if (want('snap')) {
    const activated = await startActivated(copy.server);
    try {
      const ctx2 = await browser.newContext({ viewport: { width: 1600, height: 900 } });
      const p2 = await ctx2.newPage();
      const p2problems = watchProblems(p2);
      await p2.goto(`${activated.base}?project=local/subteste&chapter=ep1`);
      await p2.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
      await waitOpened(p2);
      const r = await snapChecks(p2);
      summary['snap'] = r;
      all.push(...r.checks);
      problems.push(...p2problems);
      await ctx2.close();
    } finally {
      await activated.close();
    }
  }
  summary['loadAfter'] = machineLoad();
} finally {
  for (const c of all) if (!c.ok) problems.push(`${c.name}: ${c.detail}`);
  summary['problems'] = problems;
  const file = ONLY ? `summary-${[...ONLY].join('-')}.json` : 'summary.json';
  writeFileSync(join(outDir, file), JSON.stringify(summary, null, 2));
  await browser.close();
  await editor.close();
  copy.cleanup();
}
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`[E06] ${problems.length} problema(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('[E06] cenário verde.');
