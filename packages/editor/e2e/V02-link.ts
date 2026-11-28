/**
 * Cenário da V02 (Nova Fala e herança — docs/PLANO_F5.md, V02) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), com o Edge em primeiro plano (`FOREGROUND_ARGS`), medindo DENTRO da página, MEDIANA de N
 * execuções (cada uma num contexto novo e numa cópia nova do projeto) e a CARGA da máquina registrada (outros
 * agentes rodam em paralelo).
 *
 * Projeto SINTÉTICO gerado aqui (nada dos jogos): os layouts e personagens da fixture `vn` + 5 cenas, cada uma
 * com uma BASE de 20 objetos (19 sprites e um grupo) e 200 falas ADV VINCULADAS a ela = 1.005 slides.
 *
 * A. abrir; o seletor de alcance SEMPRE à vista na barra de status, com o valor atual, e em Jogo › Fala;
 * B. **Ctrl+Enter** (Nova Fala) 20× numa fala com o teclado de verdade: keydown → store / palco / miniatura
 *    (p95; meta do critério (i): ≤ 50 ms) — cada fala nova vinculada à MESMA base, sem objetos copiados;
 * C. **`viewSlide` de um vinculado** num projeto de 1.000 falas: frio (logo depois de a base mudar — a cadeia não
 *    bate no cache) e quente, p95 de 200 falas (meta ≤ 2 ms);
 * D. **mudar um objeto da base com 200 dependentes**: comando + miniaturas VISÍVEIS redesenhadas (p95 de 12;
 *    meta ≤ 100 ms), com "Sequência toda" e com "Só nesta fala" (200 compensações), pelo CAMINHO REAL — o
 *    objeto selecionado no palco, o alcance escolhido no seletor da barra e a SETA do teclado (keydown →
 *    documento → miniaturas) — e, de referência, pelo gancho (um comando direto); a barra diz o que mudou;
 * E. o alcance pela INTERFACE: escolher "Só nesta fala" no seletor da barra e mover (seta) um sprite herdado
 *    numa fala → só ela grava; "Sequência toda" → a base muda e a barra diz "Mudou também…";
 * F. **Desvincular** pelo menu de contexto da miniatura: o palco igual (a menos dos IDs), sem herança;
 * G. **Excluir base de falas…** (menu → janela → Excluir): 1 entrada, as 200 falas com o MESMO palco, o save da
 *    base vai para a herdeira;
 * H. **Ctrl+B** grava: o disco válido (`{ f5: 'accept' }`) e íntegro; bytes por fala sem sobrescrita ≤ 600 no
 *    JSON canônico; 0 objetos copiados nas falas vinculadas;
 * I. 0 erros de console/HTTP (fora os arquivos opcionais da persistência) e nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V02-link.ts [--runs 3] [--headed]`. Saída: `local/.cache/editor/V02/V02.json`.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type GroupObject,
  type Project,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import { machineLoad, median, OPTIONAL_404, p95, round1 } from './E14-lib.ts';
import {
  FOREGROUND_ARGS,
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
const HEADED = args.includes('--headed');
const RUNS = args.indexOf('--runs') >= 0 ? Number(args[args.indexOf('--runs') + 1]) : 3;
const OUT = outDirFor('V02');

const GOALS = { newLineP95: 50, viewP95: 2, baseChangeP95: 100, bytesPerLine: 600 } as const;
const SCENES = 5;
const LINES = 200;

const report: Record<string, unknown> = { startedAt: new Date().toISOString(), goals: GOALS };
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

function sprite(id: string, k: number, x: number, y: number, h = 110): ShapeObject {
  return {
    id,
    name: `Sprite ${k}`,
    kind: 'shape',
    x,
    y,
    w: 60,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: k % 2 ? '#3366AA' : '#AA6633' },
  };
}

/** Base de 20 objetos de topo (19 sprites numa grade acima da caixa de fala + 1 grupo com 2 filhos). */
function baseObjects(base: string): SceneObject[] {
  const out: SceneObject[] = [];
  for (let k = 1; k <= 19; k++) {
    const col = (k - 1) % 10;
    const row = Math.floor((k - 1) / 10);
    out.push(sprite(`${base}/${k}`, k, 20 + col * 94, 30 + row * 130));
  }
  const group: GroupObject = {
    id: `${base}/90`,
    name: 'Grupo',
    kind: 'group',
    x: 866,
    y: 160,
    w: 60,
    h: 110,
    children: [sprite(`${base}/91`, 91, 866, 160, 50), sprite(`${base}/92`, 92, 866, 220, 50)],
  };
  out.push(group);
  return out;
}

/** Grava o projeto em `<root>/<id>/` e devolve os IDs das bases. */
function writeProject(root: string, id: string): { bases: string[]; lines: string[][] } {
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  cpSync(join(VN, 'assets'), join(dir, 'assets'), { recursive: true });
  const vn = JSON.parse(readFileSync(join(VN, 'project.json'), 'utf8')) as Project;
  const slides: Slide[] = [];
  const bases: string[] = [];
  const lines: string[][] = [];
  let n = 0;
  for (let sc = 1; sc <= SCENES; sc++) {
    const base = `c.s${++n}`;
    bases.push(base);
    slides.push({
      id: base,
      name: `Cena ${sc}`,
      hidden: false,
      kind: 'dialogue',
      background: { type: 'solid', color: sc % 2 ? '#335577' : '#553377' },
      objects: baseObjects(base),
      advance: ADVANCE,
      layout: 'fala',
      line: { speaker: 'ana', runs: [{ text: `Cena ${sc}, fala 1` }] },
    });
    const mine: string[] = [];
    for (let i = 2; i <= LINES + 1; i++) {
      const sid = `c.s${++n}`;
      mine.push(sid);
      slides.push({
        id: sid,
        hidden: false,
        kind: 'dialogue',
        inherits: { from: base },
        background: { type: 'none' },
        objects: [],
        advance: ADVANCE,
        line: { speaker: i % 2 ? 'ana' : 'beto', runs: [{ text: `Cena ${sc}, fala ${i}` }] },
      });
    }
    lines.push(mine);
  }
  const chapter = vn.chapters[0] as Project['chapters'][number];
  const project: Project = {
    ...vn,
    id,
    title: 'Mil falas (sintético da V02)',
    start: 'c.s1',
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
  return { bases, lines };
}

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

interface LinkHooks {
  patch(slide: string, id: string, patch: Record<string, unknown>, scope: string): number;
  viewColdMs(base: string, ids: readonly string[]): { cold: number[]; warm: number[] };
  stages(ids: readonly string[]): (string | null)[];
  lastMessage(): string | null;
}
interface RawSlide {
  id: string;
  inherits?: { from: string };
  objects: unknown[];
  overrides?: Record<string, Record<string, unknown>>;
}
type Hooked = {
  __vnboboEditor: {
    store: {
      getState(): {
        doc: { slides: Record<string, RawSlide>; project: { redirects?: { slides?: Record<string, string> } } } | null;
        selection: { slide: string | null };
        history: { past: unknown[] };
        messages: { text: string }[];
        isDirty(): boolean;
        select(s: unknown): void;
        setView(v: unknown): void;
        view: { ext: Record<string, unknown> };
      };
    };
    link?: LinkHooks;
  };
};

const row = (id: string): string => `[data-testid="thumbnails"] [data-slide="${id}"]`;

async function goTo(page: Page, slide: string): Promise<void> {
  await page.evaluate((id) => {
    (window as unknown as Hooked).__vnboboEditor.store.getState().select({ slide: id, slides: [id], objects: [] });
  }, slide);
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`);
      return !!el && el.style.opacity === '';
    },
    slide,
    { timeout: 30_000 },
  );
}

async function raw(page: Page, id: string): Promise<RawSlide | null> {
  return page.evaluate(
    (sid) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.slides[sid] ?? null,
    id,
  );
}

async function historyLength(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.store.getState().history.past.length);
}

/**
 * Muda o `x` de um objeto da base pelo gancho (um comando, com o alcance) e mede, DENTRO da página: o comando
 * (com o aviso de alcance, que roda no mesmo gesto) e até as miniaturas VISÍVEIS da família serem redesenhadas
 * (o elemento `.nv-slide` de cada uma trocado; as que não mudam são esperadas até 1,5 s sem mudança).
 */
async function baseChange(
  page: Page,
  base: string,
  id: string,
  x: number,
  scope: string,
): Promise<{ commandMs: number; thumbsMs: number; redrawn: number; visible: number }> {
  return page.evaluate(
    async ({ base, id, x, scope }) => {
      const w = window as unknown as Hooked;
      const thumbs = (): Map<string, Element | null> => {
        const m = new Map<string, Element | null>();
        for (const el of document.querySelectorAll<HTMLElement>('[data-testid="thumbnails"] [data-slide]')) {
          const sid = el.dataset['slide'];
          if (sid) m.set(sid, el.querySelector('.nv-slide'));
        }
        return m;
      };
      const before = thumbs();
      const t0 = performance.now();
      w.__vnboboEditor.link!.patch(base, id, { x }, scope);
      const commandMs = performance.now() - t0;
      const changedAt = new Map<string, number>();
      await new Promise<void>((done) => {
        let quietSince = performance.now();
        const tick = (): void => {
          const now = performance.now();
          for (const [sid, el] of thumbs()) {
            if (changedAt.has(sid) || !before.has(sid)) continue;
            if (el && el !== before.get(sid)) {
              changedAt.set(sid, now - t0);
              quietSince = now;
            }
          }
          if (changedAt.size >= before.size || now - quietSince > 1500 || now - t0 > 10_000) done();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      return {
        commandMs,
        thumbsMs: Math.max(commandMs, ...changedAt.values()),
        redrawn: changedAt.size,
        visible: before.size,
      };
    },
    { base, id, x, scope },
  );
}

/**
 * O caminho de ENTRADA real (o que o critério (i) mede): o objeto da base selecionado no palco e a SETA do
 * teclado de verdade (`canvas.nudge` → `patchObject` com o alcance do seletor + o aviso de alcance). Mede do
 * `keydown` (ouvinte em captura) até o documento mudar (comando) e até as miniaturas VISÍVEIS redesenhadas.
 */
async function baseNudge(
  page: Page,
  base: string,
  id: string,
): Promise<{ commandMs: number; thumbsMs: number; redrawn: number; visible: number }> {
  await page.evaluate(
    ({ base, id }) => {
      const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
      st.select({ slide: base, slides: [base], objects: [id] });
      st.setView({ focus: 'canvas' });
      document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')?.focus({ preventScroll: true });
    },
    { base, id },
  );
  await page.evaluate(() => {
    const w = window as unknown as Hooked & {
      __nudge?: Promise<unknown>;
      __vnboboEditor: { store: { subscribe(fn: (s: { doc: unknown }) => void): () => void } };
    };
    const thumbs = (): Map<string, Element | null> => {
      const m = new Map<string, Element | null>();
      for (const el of document.querySelectorAll<HTMLElement>('[data-testid="thumbnails"] [data-slide]')) {
        const sid = el.dataset['slide'];
        if (sid) m.set(sid, el.querySelector('.nv-slide'));
      }
      return m;
    };
    const before = thumbs();
    let t0 = 0;
    window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
    const doc0 = w.__vnboboEditor.store.getState().doc;
    w.__nudge = new Promise((done) => {
      let commandMs = -1;
      const unsub = w.__vnboboEditor.store.subscribe((s) => {
        if (s.doc !== doc0 && commandMs < 0) {
          commandMs = performance.now() - t0;
          unsub();
        }
      });
      const changedAt = new Map<string, number>();
      let quiet = 0;
      const tick = (): void => {
        const now = performance.now();
        if (t0) {
          for (const [sid, el] of thumbs()) {
            if (changedAt.has(sid) || !before.has(sid)) continue;
            if (el && el !== before.get(sid)) {
              changedAt.set(sid, now - t0);
              quiet = now;
            }
          }
        }
        // as que não mudam (Só nesta fala: só a da base) são esperadas até 1,2 s sem mudança
        const settled = commandMs >= 0 && now - Math.max(quiet, t0 + commandMs) > 1200;
        if (t0 && (changedAt.size >= before.size || settled || now - t0 > 8000)) {
          done({
            commandMs,
            thumbsMs: Math.max(commandMs, ...changedAt.values()),
            redrawn: changedAt.size,
            visible: before.size,
          });
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  });
  await page.keyboard.press('ArrowRight');
  return (await page.evaluate(() => (window as unknown as { __nudge: Promise<unknown> }).__nudge)) as never;
}

/** Escolhe o alcance pelo seletor da barra de status (como a pessoa). */
async function chooseScope(page: Page, label: RegExp): Promise<void> {
  await page.locator('[data-status-item="link.scope"] [data-control="link.scope"]').click();
  await page.getByRole('menuitemradio', { name: label }).click();
  await page.waitForTimeout(200);
}

interface BaseResult {
  commandP95: number;
  thumbsP95: number;
  redrawn: number;
  visible: number;
  message: string | null;
}

interface RunResult {
  loadBefore: number;
  loadAfter: number;
  openMs: number;
  newLine: { store: number[]; stage: number[]; thumb: number[] };
  view: { coldP95: number; warmP95: number; coldMax: number };
  /** Pela SETA do teclado (o caminho real — a meta do critério (i)). */
  keyAll: BaseResult;
  keyHere: BaseResult;
  /** Pelo gancho (um comando direto, sem o teclado) — referência. */
  baseAll: BaseResult;
  baseHere: BaseResult;
}

async function oneRun(browser: Browser, base: string, projectId: string, full: boolean): Promise<RunResult> {
  const loadBefore = await machineLoad();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  const t0 = Date.now();
  await page.goto(`${base}?project=local/${projectId}`);
  const opened = await waitOpened(page);
  const openMs = Date.now() - t0;
  check(opened.ok, `abrir o projeto de ${SCENES * (LINES + 1)} slides`, opened.errors);
  await page.waitForFunction(() => !!(window as unknown as Hooked).__vnboboEditor.link, null, { timeout: 30_000 });

  // A. o seletor de alcance à vista
  const status = page.locator('[data-status-item="link.scope"] [data-control="link.scope"]');
  await status.waitFor({ timeout: 15_000 });
  const statusText = (await status.textContent()) ?? '';
  check(/Aplicar a: Daqui em diante/.test(statusText), 'A. barra de status: "Aplicar a" com o valor atual', statusText);
  if (full) {
    await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Jogo' }).first().click();
    const ribbon = page.locator('[data-testid="ribbon"] [data-control="link.scope"]');
    check(
      (await ribbon.count()) > 0 && (await ribbon.first().isVisible()),
      'A. Jogo › Fala: "Aplicar a" (o real) na faixa',
    );
    await page.locator('[data-testid="ribbon"] [role="tab"]').first().click();
  }

  // B. Ctrl+Enter 20× numa fala
  const firstLine = 'c.s50';
  await goTo(page, firstLine);
  const nl: { store: number[]; stage: number[]; thumb: number[] } = { store: [], stage: [], thumb: [] };
  const made: string[] = [];
  for (let i = 0; i < 20; i++) {
    const cur = await page.evaluate(
      () => (window as unknown as Hooked).__vnboboEditor.store.getState().selection.slide,
    );
    await page.click(row(cur as string));
    const t: InPageTiming = await measureInPage(page, 'Control+Enter');
    nl.store.push(t.storeMs);
    nl.stage.push(t.stageMs);
    if (t.thumbMs !== null) nl.thumb.push(t.thumbMs);
    const now = await page.evaluate(
      () => (window as unknown as Hooked).__vnboboEditor.store.getState().selection.slide,
    );
    made.push(now as string);
  }
  const madeRaw = await Promise.all(made.map((id) => raw(page, id)));
  check(
    madeRaw.every((s) => s?.inherits?.from === 'c.s1' && s.objects.length === 0),
    'B. 20 Novas Falas = irmãs vinculadas à MESMA base, 0 objetos copiados',
    madeRaw.map((s) => [s?.id, s?.inherits?.from, s?.objects.length]),
  );

  // C. viewSlide frio/quente das 200 falas da cena 2
  const scene2 = 'c.s202';
  const ids2 = Array.from({ length: LINES }, (_, i) => `c.s${203 + i}`);
  const view = await page.evaluate(
    ({ b, ids }) => (window as unknown as Hooked).__vnboboEditor.link!.viewColdMs(b, ids),
    { b: scene2, ids: ids2 },
  );

  // D. mudar um objeto da base com 200 dependentes (a base selecionada: a faixa mostra o começo da cena)
  await goTo(page, scene2);
  await page.waitForTimeout(800);
  // cada rodada parte do MESMO documento (Ctrl+Z depois de medir): "Só nesta fala" grava as 200 compensações
  // toda vez (sem desfazer, as sobrescritas da 1ª já prenderiam o valor e as seguintes não gravariam nada)
  const runs = async (scope: string) => {
    const out: Awaited<ReturnType<typeof baseChange>>[] = [];
    let message: string | null = null;
    for (let i = 0; i < 12; i++) {
      out.push(await baseChange(page, scene2, `${scene2}/3`, 230 + i, scope));
      await page.waitForTimeout(100);
      message ??= await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.link!.lastMessage());
      await page.evaluate(() =>
        (window as unknown as { __vnboboEditor: { store: { getState(): { undo(): boolean } } } }).__vnboboEditor.store
          .getState()
          .undo(),
      );
      await page.waitForTimeout(250);
    }
    return {
      commandP95: p95(out.map((o) => o.commandMs)),
      thumbsP95: p95(out.map((o) => o.thumbsMs)),
      redrawn: median(out.map((o) => o.redrawn)),
      visible: median(out.map((o) => o.visible)),
      message,
    };
  };
  const stagesBefore = await page.evaluate(
    (ids) => (window as unknown as Hooked).__vnboboEditor.link!.stages(ids),
    ids2.slice(0, 20),
  );
  // D (o caminho real): a seta do teclado com o alcance escolhido no seletor da barra
  const keyRuns = async (label: RegExp): Promise<BaseResult> => {
    await chooseScope(page, label);
    const out: Awaited<ReturnType<typeof baseNudge>>[] = [];
    let message: string | null = null;
    for (let i = 0; i < 12; i++) {
      out.push(await baseNudge(page, scene2, `${scene2}/3`));
      await page.waitForTimeout(100);
      message ??= await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.link!.lastMessage());
      await page.evaluate(() =>
        (window as unknown as { __vnboboEditor: { store: { getState(): { undo(): boolean } } } }).__vnboboEditor.store
          .getState()
          .undo(),
      );
      await page.waitForTimeout(250);
    }
    return {
      commandP95: p95(out.map((o) => o.commandMs)),
      thumbsP95: p95(out.map((o) => o.thumbsMs)),
      redrawn: median(out.map((o) => o.redrawn)),
      visible: median(out.map((o) => o.visible)),
      message,
    };
  };
  const keyAll = await keyRuns(/Sequência toda/);
  const keyHere = await keyRuns(/Só nesta fala/);
  await chooseScope(page, /Daqui em diante/);
  check(
    /Mudou também 200 slides vinculados/.test(keyAll.message ?? ''),
    'D. seta com Sequência toda na base: a barra diz "Mudou também 200…"',
    keyAll.message,
  );
  check(
    /Só nesta fala: os 200 slides que herdam deste continuam como estavam/.test(keyHere.message ?? ''),
    'D. seta com Só nesta fala na base: a barra diz que as 200 continuam',
    keyHere.message,
  );
  const baseAll = await runs('all');
  const baseHere = await runs('here');
  const stagesAfterHere = await page.evaluate(
    (ids) => (window as unknown as Hooked).__vnboboEditor.link!.stages(ids),
    ids2.slice(0, 20),
  );
  check(
    /Mudou também 200 slides vinculados/.test(baseAll.message ?? ''),
    'D. Sequência toda na base: a barra diz "Mudou também 200…"',
    baseAll.message,
  );
  check(
    /Só nesta fala: os 200 slides que herdam deste continuam como estavam/.test(baseHere.message ?? ''),
    'D. Só nesta fala na base: a barra diz que as 200 continuam',
    baseHere.message,
  );
  check(
    stagesAfterHere.every((x, i) => x === stagesBefore[i]),
    'D. desfazer cada rodada devolve o palco de antes (20 primeiras falas da cena)',
  );

  if (full) await functional(page, seen);

  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  check(bad.length === 0, `I. 0 erros de console/HTTP (execução de ${projectId})`, bad);
  await ctx.close();
  const loadAfter = await machineLoad();
  return {
    loadBefore,
    loadAfter,
    openMs,
    newLine: nl,
    view: { coldP95: p95(view.cold), warmP95: p95(view.warm), coldMax: Math.max(...view.cold) },
    keyAll,
    keyHere,
    baseAll,
    baseHere,
  };
}

/** E–H: o alcance pela interface, Desvincular, Excluir base de falas… e gravar. */
async function functional(page: Page, _seen: string[]): Promise<void> {
  // E. "Só nesta fala" pelo seletor da barra + seta num sprite herdado da fala c.s210 (cena 2)
  const line = 'c.s210';
  const sprite = 'c.s202/5';
  await goTo(page, line);
  const pick = async (label: RegExp): Promise<void> => {
    await page.locator('[data-status-item="link.scope"] [data-control="link.scope"]').click();
    await page.getByRole('menuitemradio', { name: label }).click();
    await page.waitForTimeout(150);
  };
  await pick(/Só nesta fala/);
  const scopeNow = await page
    .locator('[data-status-item="link.scope"] [data-control="link.scope"]')
    .getAttribute('data-scope');
  check(scopeNow === 'here', 'E. o seletor da barra mudou para "Só nesta fala"', scopeNow);
  const baseX = ((await raw(page, 'c.s202'))?.objects as { id: string; x: number }[]).find((o) => o.id === sprite)?.x;
  await page.evaluate(
    ({ s, o }) => {
      const st = (window as unknown as Hooked).__vnboboEditor.store.getState();
      st.select({ slide: s, slides: [s], objects: [o] });
      st.setView({ focus: 'canvas' });
      document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!.focus({ preventScroll: true });
    },
    { s: line, o: sprite },
  );
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  const here = await raw(page, line);
  const next = await raw(page, 'c.s211');
  const baseNow = ((await raw(page, 'c.s202'))?.objects as { id: string; x: number }[]).find((o) => o.id === sprite)?.x;
  check(
    typeof here?.overrides?.[sprite]?.['x'] === 'number' && !next?.overrides?.[sprite] && baseNow === baseX,
    'E. Só nesta fala + seta: só a fala grava a sobrescrita (a seguinte e a base intactas)',
    { here: here?.overrides?.[sprite], next: next?.overrides?.[sprite], baseX, baseNow },
  );
  await pick(/Sequência toda/);
  await page.evaluate(() =>
    document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!.focus({ preventScroll: true }),
  );
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(400);
  const msg = await page.evaluate(() => (window as unknown as Hooked).__vnboboEditor.link!.lastMessage());
  check(
    /Mudou também 200 slides vinculados/.test(msg ?? ''),
    'E. Sequência toda + seta: "Mudou também 200…" na barra',
    msg,
  );
  await pick(/Daqui em diante/);

  // F. Desvincular pelo menu de contexto (fala c.s300, cena 2)
  const victim = 'c.s300';
  const [stageBefore] = await page.evaluate(
    (id) => (window as unknown as Hooked).__vnboboEditor.link!.stages([id]),
    victim,
  );
  await goTo(page, victim);
  await page.click(row(victim), { button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="link.unlink"]').click();
  await page.waitForTimeout(300);
  const unlinked = await raw(page, victim);
  const [stageAfter] = await page.evaluate(
    (id) => (window as unknown as Hooked).__vnboboEditor.link!.stages([id]),
    victim,
  );
  check(
    !unlinked?.inherits && (unlinked?.objects.length ?? 0) > 0 && stageAfter === stageBefore,
    'F. Desvincular (menu da miniatura): sem herança, com os objetos, MESMO palco (a menos dos IDs)',
    { inherits: unlinked?.inherits, objects: unlinked?.objects.length, same: stageAfter === stageBefore },
  );

  // G. Excluir base de falas… da cena 3 (c.s403: 200 falas)
  const base3 = 'c.s403';
  const deps3 = Array.from({ length: LINES }, (_, i) => `c.s${404 + i}`);
  const before3 = await page.evaluate((ids) => (window as unknown as Hooked).__vnboboEditor.link!.stages(ids), deps3);
  await goTo(page, base3);
  const h0 = await historyLength(page);
  await page.click(row(base3), { button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="link.deleteBase"]').click();
  const dialog = page.getByRole('dialog', { name: 'Excluir base de falas' });
  await dialog.waitFor({ timeout: 10_000 });
  const tDel = Date.now();
  await page.getByTestId('delete-base-confirm').click();
  await dialog.waitFor({ state: 'detached', timeout: 10_000 });
  const deleteMs = Date.now() - tDel;
  const after3 = await page.evaluate((ids) => (window as unknown as Hooked).__vnboboEditor.link!.stages(ids), deps3);
  const gone = await raw(page, base3);
  const redirect = await page.evaluate(
    (b) => (window as unknown as Hooked).__vnboboEditor.store.getState().doc?.project.redirects?.slides?.[b] ?? null,
    base3,
  );
  check(
    !gone &&
      (await historyLength(page)) === h0 + 1 &&
      after3.every((s, i) => s === before3[i]) &&
      redirect === deps3[0],
    'G. Excluir base de falas…: 1 entrada, as 200 falas com o MESMO palco, save da base → a herdeira',
    {
      gone: !gone,
      entries: (await historyLength(page)) - h0,
      same: after3.filter((s, i) => s === before3[i]).length,
      redirect,
      deleteMs,
    },
  );
  report['deleteBaseMs'] = deleteMs;

  // H. gravar e conferir o disco
  await page.click(row(deps3[0] as string));
  const tSave = Date.now();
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
    report['saveMs'] = Date.now() - tSave;
  } catch (e) {
    await page.screenshot({ path: join(OUT, 'save-timeout.png') });
    const diag = await page.evaluate(() => {
      const s = (window as unknown as Hooked).__vnboboEditor.store.getState();
      return { messages: s.messages.slice(-3).map((m) => m.text), io: s.view.ext['io'] ?? null, dirty: s.isDirty() };
    });
    console.log(JSON.stringify(diag, null, 1));
    check(false, 'H. Ctrl+B gravou', diag);
    throw e;
  }
}

function checkDisk(dir: string): void {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const pv = validateProject(project);
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  const sv = files.map((f) => validateSectionFile(f, { f5: 'accept' }));
  const integrity = checkProjectIntegrity(project, files).filter((i) => i.severity === 'error');
  check(pv.ok && sv.every((r) => r.ok) && integrity.length === 0, 'H. disco: válido ({ f5: accept }) e íntegro', {
    project: pv.ok ? [] : pv.errors.slice(0, 3),
    sections: sv.flatMap((r) => (r.ok ? [] : r.errors.slice(0, 3))),
    integrity: integrity.slice(0, 3),
  });
  const slides = files.flatMap((f) => f.slides);
  const linked = slides.filter((s) => s.inherits);
  const plain = linked.filter((s) => !s.overrides && !s.removed);
  const bytes = plain.map((s) => new TextEncoder().encode(serializeDocument(s)).length);
  const copied = linked.reduce((n, s) => n + s.objects.length, 0);
  report['disk'] = {
    slides: slides.length,
    linked: linked.length,
    plainLinked: plain.length,
    bytesPerLineMax: Math.max(...bytes),
    bytesPerLineMedian: median(bytes),
    objectsCopied: copied,
  };
  check(
    Math.max(...bytes) <= GOALS.bytesPerLine,
    `H. fala vinculada sem sobrescrita ≤ ${GOALS.bytesPerLine} bytes no JSON canônico`,
    report['disk'],
  );
  check(copied === 0, 'H. 0 objetos copiados nas falas vinculadas', copied);
}

// ---------------------------------------------------------------------------

const root = mkdtempSync(join(tmpdir(), 'vnbobo-v02-'));
const ids = Array.from({ length: RUNS }, (_, i) => `v02-mil-${i + 1}`);
for (const id of ids) writeProject(root, id);
const server = await startEditor({ build: true, server: { roots: { local: root } } });
report['buildMs'] = Math.round(server.buildMs ?? 0);
const internal = scanBuild(server.outDir as string);
check(internal.length === 0, 'I. nada de texto interno no JS do build', internal);
let browser: Browser | null = null;
try {
  browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
  const results: RunResult[] = [];
  for (let r = 0; r < RUNS; r++) {
    const res = await oneRun(browser, server.base, ids[r] as string, r === 0);
    results.push(res);
    console.log(
      `execução ${r + 1}: carga ${res.loadBefore}→${res.loadAfter} %; Ctrl+Enter p95 store ${round1(p95(res.newLine.store))} / palco ${round1(p95(res.newLine.stage))} / miniatura ${round1(p95(res.newLine.thumb))} ms; viewSlide p95 frio ${round1(res.view.coldP95)} / quente ${round1(res.view.warmP95)} ms; seta na base (todas) cmd ${round1(res.keyAll.commandP95)} / miniaturas ${round1(res.keyAll.thumbsP95)} ms (${res.keyAll.redrawn}/${res.keyAll.visible}); seta (só nesta) cmd ${round1(res.keyHere.commandP95)} / miniaturas ${round1(res.keyHere.thumbsP95)} ms (${res.keyHere.redrawn}/${res.keyHere.visible}); gancho (todas) ${round1(res.baseAll.thumbsP95)} / (só nesta) ${round1(res.baseHere.thumbsP95)} ms`,
    );
  }
  checkDisk(join(root, ids[0] as string));
  const med = (f: (r: RunResult) => number): number => round1(median(results.map(f)));
  const summary = {
    runs: RUNS,
    loads: results.map((r) => [r.loadBefore, r.loadAfter]),
    openMs: med((r) => r.openMs),
    newLineP95: {
      store: med((r) => p95(r.newLine.store)),
      stage: med((r) => p95(r.newLine.stage)),
      thumb: med((r) => p95(r.newLine.thumb)),
    },
    viewP95: {
      cold: med((r) => r.view.coldP95),
      warm: med((r) => r.view.warmP95),
      coldMax: med((r) => r.view.coldMax),
    },
    keyAll: {
      command: med((r) => r.keyAll.commandP95),
      thumbs: med((r) => r.keyAll.thumbsP95),
      redrawn: med((r) => r.keyAll.redrawn),
      visible: med((r) => r.keyAll.visible),
    },
    keyHere: {
      command: med((r) => r.keyHere.commandP95),
      thumbs: med((r) => r.keyHere.thumbsP95),
      redrawn: med((r) => r.keyHere.redrawn),
      visible: med((r) => r.keyHere.visible),
    },
    baseAll: {
      command: med((r) => r.baseAll.commandP95),
      thumbs: med((r) => r.baseAll.thumbsP95),
      redrawn: med((r) => r.baseAll.redrawn),
      visible: med((r) => r.baseAll.visible),
    },
    baseHere: {
      command: med((r) => r.baseHere.commandP95),
      thumbs: med((r) => r.baseHere.thumbsP95),
      redrawn: med((r) => r.baseHere.redrawn),
      visible: med((r) => r.baseHere.visible),
    },
  };
  report['summary'] = summary;
  report['runs'] = results;
  check(
    summary.newLineP95.store <= GOALS.newLineP95,
    `B. Ctrl+Enter p95 (keydown → documento) ≤ ${GOALS.newLineP95} ms (mediana de ${RUNS})`,
    summary.newLineP95,
  );
  check(
    summary.viewP95.cold <= GOALS.viewP95,
    `C. viewSlide de um vinculado p95 ≤ ${GOALS.viewP95} ms (frio, 1.000 falas)`,
    summary.viewP95,
  );
  check(
    summary.keyAll.thumbs <= GOALS.baseChangeP95,
    `D. base com 200 dependentes, SETA com Sequência toda: keydown → miniaturas visíveis p95 ≤ ${GOALS.baseChangeP95} ms`,
    summary.keyAll,
  );
  check(
    summary.keyHere.thumbs <= GOALS.baseChangeP95,
    `D. base com 200 dependentes, SETA com Só nesta fala (200 compensações): p95 ≤ ${GOALS.baseChangeP95} ms`,
    summary.keyHere,
  );
  check(
    summary.baseAll.thumbs <= GOALS.baseChangeP95 && summary.baseHere.thumbs <= GOALS.baseChangeP95,
    `D. (gancho, sem teclado) Sequência toda / Só nesta fala p95 ≤ ${GOALS.baseChangeP95} ms`,
    { all: summary.baseAll, here: summary.baseHere },
  );
} catch (e) {
  check(false, 'o cenário parou no meio', String((e as Error).message).split(/\r?\n/)[0]);
} finally {
  await browser?.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
report['problems'] = problems;
report['ok'] = problems.length === 0;
writeFileSync(join(OUT, 'V02.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(
  problems.length
    ? `\nV02: ${problems.length} problema(s) — ${join(OUT, 'V02.json')}`
    : `\nV02: tudo verde — ${join(OUT, 'V02.json')}`,
);
process.exit(problems.length ? 1 : 0);
