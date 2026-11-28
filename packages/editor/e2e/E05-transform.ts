/**
 * Cenário do E05 no MICROSOFT EDGE (PLANO_F4 §1.9; `e2e/support.ts`): o palco sobre o BUILD DE
 * PRODUÇÃO e uma CÓPIA do SUB, com o mouse de verdade (Playwright) e as contas conferidas por uma
 * implementação INDEPENDENTE das matrizes (FORMATO §2.2, escrita aqui — não usa `canvas/transform.ts`).
 *
 * 1. **Transformar no ep3** (`ep3.s2647`): mover, redimensionar (alça) e girar (alça) um objeto de
 *    topo, um filho GIRADO de grupo e — depois de girar o grupo 30° com Alt+→ — um filho de grupo
 *    GIRADO; cada gesto confere os cantos no mundo contra a conta (tolerância 0,01 pt) e o Ctrl+Z
 *    devolve o JSON do slide igual.
 * 2. **Desempenho do arrasto** num slide de 173 objetos (`ep3.s2229`): quadros (rAF) e Long Tasks
 *    DENTRO da página durante o arrasto; p95 de quadro, mediana de 3 execuções; carga da máquina.
 * 3. **Seleção por clique** em 20 pontos de 4 slides do ep3: o objeto selecionado = o objeto de topo
 *    da folha PINTADA mais de cima no ponto, tirada do DOM do próprio render (`elementsFromPoint`
 *    com `pointer-events` ligado só para a conta: caminhos SVG pela geometria, imagens pela caixa,
 *    texto pelo bloco de texto).
 * 4. **Funcional** (mouse e teclado de verdade): Esc no meio do arrasto cancela (nada gravado, pose
 *    de volta); Ctrl+roda amplia o PALCO (não a página do navegador) com o ponto sob o mouse
 *    parado; Cortar pela faixa (Formato da Imagem › Cortar → alça "e" → Enter) com o corte
 *    conferido pela conta do quadro; losango amarelo de um retângulo arredondado (a alça vai até o
 *    mouse, `adjust` conferido); duplo clique numa fala = edição de texto no lugar (camada do E09)
 *    e Esc sai sem mudar nada.
 * 5. **Grupos** (os achados da revisão, mouse e teclado de verdade): Shift+clique soma o FILHO e
 *    Ctrl+clique tira; arrastar com 2 filhos move só os dois; seleção misturada [filho, grupo-pai]
 *    anda/gira UMA vez; cortar um filho para fora refaz a caixa do grupo (irmãos e o quadro da
 *    imagem parados na tela); grupo travado pelo Painel de Seleção protege o filho (Cortar
 *    desabilitado, arrastar sem efeito); Shift+← num grupo para em 1 pt; prévia de grupo
 *    redimensionado = o gravado (px de tela); clique sem arrastar no Cortar não grava; oculto
 *    dentro de oculto esmaecido a 35 %.
 * 6. **Teclado do palco** (revisão de 14/10, 18h): Alt apertado e solto no meio do arrasto não abre
 *    as KeyTips e o Esc seguinte ainda cancela (nada gravado); Alt solto depois de soltar o mouse
 *    também não abre; o Alt sozinho continua abrindo; Ctrl+A com o foco nas miniaturas não seleciona
 *    objetos nem o texto da página.
 * 7. **Toque** (Android emulado: 800 × 360, `isMobile`, `hasTouch`): tocar seleciona (ponteiro
 *    `touch`), arrastar com o dedo move UMA vez sem rolar o palco nem a página, Ctrl+Z volta exato.
 *
 * Uso: `node packages/editor/e2e/E05-transform.ts [--headed] [--dev] [--runs 3] [--only keyboard,touch]`
 * (seções: transform, drag, clicks, functional, groups, keyboard, thin, touch).
 * Saída: `local/.cache/editor/E05/` (prints + `summary.json`; com `--only`, `summary-<seções>.json`).
 * Sem `local/` = pulado (dados reais).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const dev = args.includes('--dev');
const runsArg = args.indexOf('--runs');
const RUNS = runsArg >= 0 ? Number(args[runsArg + 1]) : 3;
/** `--only keyboard,touch`: só essas seções (iteração); o `summary.json` fica para o cenário inteiro. */
const onlyArg = args.indexOf('--only');
const ONLY = onlyArg >= 0 ? new Set((args[onlyArg + 1] ?? '').split(',')) : null;
const want = (section: string): boolean => !ONLY || ONLY.has(section);
const outDir = outDirFor('E05');
const TOL = 0.01;

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'))) {
  console.log('[E05] sem local/projects/subteste: cenário pulado (usa dados reais).');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Matrizes (independentes do editor)
// ---------------------------------------------------------------------------

type M = [number, number, number, number, number, number];
type Pt = { x: number; y: number };
interface Obj {
  id: string;
  kind: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
  hidden?: boolean;
  children?: Obj[];
}

const mul = (a: M, b: M): M => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const ap = (m: M, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

/** Matriz local → pai: T(x + w/2, y + h/2) · R(rot) · S(±1) · T(−w/2, −h/2) (FORMATO §2.2). */
function local(o: Obj): M {
  const r = ((o.rot ?? 0) * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const fx = o.flipH ? -1 : 1;
  const fy = o.flipV ? -1 : 1;
  const a = c * fx;
  const b = s * fx;
  const cc = -s * fy;
  const d = c * fy;
  const cx = o.x + o.w / 2;
  const cy = o.y + o.h / 2;
  return [a, b, cc, d, cx - (a * o.w) / 2 - (cc * o.h) / 2, cy - (b * o.w) / 2 - (d * o.h) / 2];
}

function worldOf(objects: Obj[], id: string, parent: M = [1, 0, 0, 1, 0, 0]): { o: Obj; m: M } | null {
  for (const o of objects) {
    const m = mul(parent, local(o));
    if (o.id === id) return { o, m };
    if (o.children) {
      const r = worldOf(o.children, id, m);
      if (r) return r;
    }
  }
  return null;
}

const cornersOf = (w: { o: Obj; m: M }): Pt[] => [
  ap(w.m, { x: 0, y: 0 }),
  ap(w.m, { x: w.o.w, y: 0 }),
  ap(w.m, { x: w.o.w, y: w.o.h }),
  ap(w.m, { x: 0, y: w.o.h }),
];
const near = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const rotAround = (c: Pt, p: Pt, deg: number): Pt => {
  const r = (deg * Math.PI) / 180;
  const dx = p.x - c.x;
  const dy = p.y - c.y;
  return { x: c.x + dx * Math.cos(r) - dy * Math.sin(r), y: c.y + dx * Math.sin(r) + dy * Math.cos(r) };
};

// ---------------------------------------------------------------------------
// Página
// ---------------------------------------------------------------------------

type Hook = { store: { getState(): Record<string, unknown> } };

async function slideJson(page: Page, slide: string): Promise<{ objects: Obj[] }> {
  return (await page.evaluate((id) => {
    const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
      doc: { slides: Record<string, unknown> };
    };
    return JSON.parse(JSON.stringify(s.doc.slides[id]));
  }, slide)) as { objects: Obj[] };
}

async function geometry(page: Page): Promise<{ left: number; top: number; scale: number }> {
  return page.evaluate(() => {
    const r = document.querySelector('[data-testid="slide-page"]')!.getBoundingClientRect();
    const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
      view: { effectiveZoom: number };
    };
    return { left: r.left, top: r.top, scale: s.view.effectiveZoom };
  });
}

async function goToSlide(page: Page, slide: string): Promise<void> {
  await page.evaluate((id) => {
    const st = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
      select(s: unknown): void;
    };
    st.select({ slide: id, slides: [id], objects: [] });
  }, slide);
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`, { timeout: 30_000 });
  await page.waitForFunction(
    (id) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`);
      return !!el && el.style.opacity === '';
    },
    slide,
    { timeout: 30_000 },
  );
}

async function select(page: Page, ids: string[]): Promise<void> {
  await page.evaluate((sel) => {
    const st = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
      select(s: unknown): void;
      setView(v: unknown): void;
    };
    st.select({ objects: sel });
    st.setView({ focus: 'canvas' });
    document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!.focus({ preventScroll: true });
  }, ids);
}

/** Registra as coordenadas EXATAS que a página recebeu (o Playwright pode arredondar). */
async function armPointerLog(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __e05: { down: Pt | null; up: Pt | null } };
    w.__e05 = { down: null, up: null };
    const opts = { capture: true };
    window.addEventListener('pointerdown', (e) => (w.__e05.down = { x: e.clientX, y: e.clientY }), opts);
    window.addEventListener('pointerup', (e) => (w.__e05.up = { x: e.clientX, y: e.clientY }), opts);
  });
}

async function pointerLog(page: Page): Promise<{ down: Pt; up: Pt }> {
  return (await page.evaluate(() => (window as unknown as { __e05: unknown }).__e05)) as { down: Pt; up: Pt };
}

async function dragScreen(page: Page, from: Pt, to: Pt, steps = 12): Promise<{ down: Pt; up: Pt }> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
  await page.waitForTimeout(150);
  return pointerLog(page);
}

async function undo(page: Page): Promise<void> {
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(150);
}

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

// ---------------------------------------------------------------------------
// 1. Transformar (contas conferidas)
// ---------------------------------------------------------------------------

interface Check {
  name: string;
  maxErrPt: number;
  ok: boolean;
  undoOk: boolean;
}

async function transformChecks(page: Page, problems: string[]): Promise<Check[]> {
  const SLIDE = 'ep3.s2647';
  await goToSlide(page, SLIDE);
  await armPointerLog(page);
  const checks: Check[] = [];
  const toScreen = (g: { left: number; top: number; scale: number }, p: Pt): Pt => ({
    x: g.left + p.x * g.scale,
    y: g.top + p.y * g.scale,
  });
  const toSlide = (g: { left: number; top: number; scale: number }, p: Pt): Pt => ({
    x: (p.x - g.left) / g.scale,
    y: (p.y - g.top) / g.scale,
  });

  async function gesture(
    name: string,
    id: string,
    kind: 'move' | 'resize' | 'rotate',
    target: (w: { o: Obj; m: M }, g: { left: number; top: number; scale: number }) => { from: Pt; to: Pt },
  ): Promise<void> {
    const before = await slideJson(page, SLIDE);
    const w0 = worldOf(before.objects, id);
    if (!w0) throw new Error(`${id} não está em ${SLIDE}`);
    await select(page, [id]);
    await page.waitForTimeout(100);
    const g = await geometry(page);
    const t = target(w0, g);
    const log = await dragScreen(page, toScreen(g, t.from), toScreen(g, t.to));
    const after = await slideJson(page, SLIDE);
    const w1 = worldOf(after.objects, id);
    if (!w1) throw new Error(`${id} sumiu`);
    const c0 = cornersOf(w0);
    const c1 = cornersOf(w1);
    const down = toSlide(g, log.down);
    const up = toSlide(g, log.up);
    let expected: Pt[];
    if (kind === 'move') {
      const d = { x: up.x - down.x, y: up.y - down.y };
      expected = c0.map((p) => ({ x: p.x + d.x, y: p.y + d.y }));
    } else if (kind === 'resize') {
      // alça "se": o canto "nw" fica; o "se" vai junto com o mouse; os outros dois fecham o retângulo
      const d = { x: up.x - down.x, y: up.y - down.y };
      const nw = c0[0]!;
      const se = { x: c0[2]!.x + d.x, y: c0[2]!.y + d.y };
      // eixos locais (unitários) no mundo
      const ux = { x: (c0[1]!.x - nw.x) / w0.o.w, y: (c0[1]!.y - nw.y) / w0.o.w };
      const uy = { x: (c0[3]!.x - nw.x) / w0.o.h, y: (c0[3]!.y - nw.y) / w0.o.h };
      const v = { x: se.x - nw.x, y: se.y - nw.y };
      const a = v.x * ux.x + v.y * ux.y;
      const b = v.x * uy.x + v.y * uy.y;
      expected = [nw, { x: nw.x + ux.x * a, y: nw.y + ux.y * a }, se, { x: nw.x + uy.x * b, y: nw.y + uy.y * b }];
    } else {
      const c = { x: (c0[0]!.x + c0[2]!.x) / 2, y: (c0[0]!.y + c0[2]!.y) / 2 };
      const delta = ((Math.atan2(up.y - c.y, up.x - c.x) - Math.atan2(down.y - c.y, down.x - c.x)) * 180) / Math.PI;
      expected = c0.map((p) => rotAround(c, p, delta));
    }
    const maxErrPt = Math.max(...c1.map((p, i) => near(p, expected[i]!)));
    await page.screenshot({ path: join(outDir, `${name}.png`) });
    await undo(page);
    const back = await slideJson(page, SLIDE);
    const undoOk = JSON.stringify(back) === JSON.stringify(before);
    const ok = maxErrPt <= TOL && undoOk;
    checks.push({ name, maxErrPt: Math.round(maxErrPt * 1e6) / 1e6, ok, undoOk });
    if (!ok)
      problems.push(
        `${name}: erro ${maxErrPt.toFixed(4)} pt (tolerância ${TOL}); desfazer ${undoOk ? 'ok' : 'DIFERENTE'}`,
      );
  }

  const center = (w: { o: Obj; m: M }): Pt => ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 });
  const corner = (w: { o: Obj; m: M }, fx: number, fy: number): Pt => ap(w.m, { x: fx * w.o.w, y: fy * w.o.h });
  /** Alça de rotação: 22 px de tela acima do meio do lado de cima (no "para cima" do objeto). */
  const rotHandle = (w: { o: Obj; m: M }, g: { scale: number }): Pt => {
    const top = corner(w, 0.5, 0);
    const c = center(w);
    const n = Math.hypot(top.x - c.x, top.y - c.y) || 1;
    return { x: top.x + ((top.x - c.x) / n) * (22 / g.scale), y: top.y + ((top.y - c.y) / n) * (22 / g.scale) };
  };
  const plus = (p: Pt, dx: number, dy: number, g: { scale: number }): Pt => ({
    x: p.x + dx / g.scale,
    y: p.y + dy / g.scale,
  });
  const spin = (w: { o: Obj; m: M }, g: { scale: number }, deg: number): { from: Pt; to: Pt } => {
    const from = rotHandle(w, g);
    return { from, to: rotAround(center(w), from, deg) };
  };

  // objeto de topo (imagem, sem nada por cima no centro)
  const TOP = 'ep3.s2647/6';
  await gesture('topo-mover', TOP, 'move', (w, g) => ({ from: center(w), to: plus(center(w), 47, -23, g) }));
  await gesture('topo-girar', TOP, 'rotate', (w, g) => spin(w, g, 37));
  // redimensionar pela alça "e" (imagem: cantos mantêm a proporção) — conferido como "se" sem mudar a altura
  await gesture('topo-redimensionar', 'ep3.s2647/12', 'resize', (w, g) => ({
    from: corner(w, 1, 1),
    to: plus(corner(w, 1, 1), 31, 17, g),
  }));
  // filho GIRADO (90°) do grupo "Next"
  const CHILD = 'ep3.s2647/34';
  await gesture('filho-girado-mover', CHILD, 'move', (w, g) => ({ from: center(w), to: plus(center(w), -40, 25, g) }));
  await gesture('filho-girado-redimensionar', CHILD, 'resize', (w, g) => ({
    from: corner(w, 1, 1),
    to: plus(corner(w, 1, 1), 9, 14, g),
  }));
  await gesture('filho-girado-girar', CHILD, 'rotate', (w, g) => spin(w, g, -52));
  // grupo GIRADO 30° pelo teclado (Alt+→ duas vezes = UMA entrada) e um filho dele
  await select(page, ['ep3.s2647/32']);
  const beforeGroup = await slideJson(page, SLIDE);
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForTimeout(150);
  const rotatedGroup = worldOf((await slideJson(page, SLIDE)).objects, 'ep3.s2647/32');
  if (rotatedGroup?.o.rot !== 30) problems.push(`Alt+→ ×2 deveria dar 30°, deu ${rotatedGroup?.o.rot}`);
  const ARROW = 'ep3.s2647/33';
  await gesture('filho-de-grupo-girado-mover', ARROW, 'move', (w, g) => ({
    from: center(w),
    to: plus(center(w), 35, 30, g),
  }));
  await gesture('filho-de-grupo-girado-redimensionar', ARROW, 'resize', (w, g) => ({
    from: corner(w, 1, 1),
    to: plus(corner(w, 1, 1), -12, 20, g),
  }));
  await gesture('filho-de-grupo-girado-girar', ARROW, 'rotate', (w, g) => spin(w, g, 64));
  await undo(page); // o giro do grupo
  const groupBack = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(beforeGroup);
  checks.push({ name: 'grupo-girar-alt-seta (desfazer)', maxErrPt: 0, ok: groupBack, undoOk: groupBack });
  if (!groupBack) problems.push('Ctrl+Z não desfez o Alt+→ ×2 do grupo numa entrada só');
  return checks;
}

// ---------------------------------------------------------------------------
// 2. Desempenho do arrasto no slide de 173 objetos
// ---------------------------------------------------------------------------

interface DragPerf {
  /** Soltar o mouse → slide remontado com o comando (ms, dentro da página). */
  commitMs: number | null;
  frames: number;
  p50: number;
  p95: number;
  max: number;
  longTasks: number;
  longestTaskMs: number;
  moved: boolean;
}

async function dragPerf(page: Page): Promise<DragPerf> {
  const SLIDE = 'ep3.s2229';
  const ID = 'ep3.s2229/54';
  await goToSlide(page, SLIDE);
  const before = await slideJson(page, SLIDE);
  const w = worldOf(before.objects, ID)!;
  await select(page, [ID]);
  await page.waitForTimeout(300);
  const g = await geometry(page);
  // um ponto do retângulo arredondado sem os retângulos de dentro por cima (y > 288)
  const from = { x: g.left + (w.o.x + 30) * g.scale, y: g.top + (w.o.y + w.o.h - 8) * g.scale };
  await page.evaluate(() => {
    const st = { frames: [] as number[], long: [] as number[], on: true, commit: null as number | null };
    const before = document.querySelector('[data-testid="slide-canvas"] .nv-slide');
    window.addEventListener(
      'pointerup',
      () => {
        const t0 = performance.now();
        const poll = (): void => {
          const now = document.querySelector<HTMLElement>('[data-testid="slide-canvas"] .nv-slide');
          if (now && now !== before && now.style.opacity === '') st.commit = performance.now() - t0;
          else if (performance.now() - t0 < 5000) requestAnimationFrame(poll);
        };
        requestAnimationFrame(poll);
      },
      { capture: true, once: true },
    );
    (window as unknown as { __perf: typeof st }).__perf = st;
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
  // 120 movimentos ao longo de ~300 px de tela (o arrasto de verdade: vai e volta)
  await page.mouse.move(from.x + 150, from.y - 60, { steps: 60 });
  await page.mouse.move(from.x + 300, from.y + 20, { steps: 60 });
  await page.mouse.up();
  const raw = (await page.evaluate(() => {
    const st = (window as unknown as { __perf: { frames: number[]; long: number[]; on: boolean } }).__perf;
    st.on = false;
    return { frames: [...st.frames], long: st.long };
  })) as { frames: number[]; long: number[] };
  await page.waitForTimeout(600);
  const commitMs = (await page.evaluate(
    () => (window as unknown as { __perf: { commit: number | null } }).__perf.commit,
  )) as number | null;
  const after = worldOf((await slideJson(page, SLIDE)).objects, ID)!;
  const moved = Math.abs(after.o.x - w.o.x - 300 / g.scale) < 0.5;
  await undo(page);
  const f = [...raw.frames].sort((a, b) => a - b);
  const q = (p: number): number => f[Math.min(f.length - 1, Math.floor(p * f.length))] ?? 0;
  return {
    commitMs: commitMs === null ? null : Math.round(commitMs),
    frames: f.length,
    p50: Math.round(q(0.5) * 10) / 10,
    p95: Math.round(q(0.95) * 10) / 10,
    max: Math.round((f.at(-1) ?? 0) * 10) / 10,
    longTasks: raw.long.length,
    longestTaskMs: Math.round(Math.max(0, ...raw.long)),
    moved,
  };
}

// ---------------------------------------------------------------------------
// 3. Seleção por clique × geometria pintada do render
// ---------------------------------------------------------------------------

interface ClickPoint {
  slide: string;
  point: Pt;
  expected: string | null;
  got: string | null;
  ok: boolean;
}

async function clickChecks(page: Page): Promise<ClickPoint[]> {
  const slides = ['ep3.s2647', 'ep3.s2646', 'ep3.s2651', 'ep3.s2229'];
  const out: ClickPoint[] = [];
  let seed = 20261013;
  const rand = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (const slide of slides) {
    await goToSlide(page, slide);
    await page.waitForTimeout(300);
    const json = await slideJson(page, slide);
    // 10 pontos: o centro dos 4 objetos visíveis de cima, um entre os dois de cima e 5 sorteados (semente fixa)
    const vis = json.objects.filter((o) => !o.hidden).reverse();
    const pts: Pt[] = [];
    for (const o of vis) {
      const w = worldOf(json.objects, o.id)!;
      const c = ap(w.m, { x: o.w / 2, y: o.h / 2 });
      if (c.x > 2 && c.y > 2 && c.x < 958 && c.y < 538) pts.push(c);
      if (pts.length === 4) break;
    }
    if (pts.length >= 2) pts.push({ x: (pts[0]!.x + pts[1]!.x) / 2, y: (pts[0]!.y + pts[1]!.y) / 2 });
    while (pts.length < 10) pts.push({ x: 20 + rand() * 920, y: 20 + rand() * 500 });
    for (const p of pts) {
      // seleção vazia ANTES de medir: a faixa contextual (Formato da Forma) não pode mexer no layout no meio
      await page.evaluate(() => {
        const st = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
          select(s: unknown): void;
        };
        st.select({ objects: [] });
      });
      await page.waitForTimeout(80);
      const g = await geometry(page);
      const client = { x: g.left + p.x * g.scale, y: g.top + p.y * g.scale };
      const expected = await page.evaluate(({ x, y }) => {
        const style = document.createElement('style');
        style.textContent =
          '[data-testid="slide-canvas"] .nv-slide, [data-testid="slide-canvas"] .nv-slide * { pointer-events: auto !important; }';
        document.head.append(style);
        try {
          const els = document.elementsFromPoint(x, y);
          // folha PINTADA mais de cima: caminho SVG (geometria), imagem (caixa) ou texto visível
          const painted = els.find((el) => {
            if (!el.closest('[data-testid="slide-canvas"] .nv-slide')) return false;
            const tag = el.tagName.toLowerCase();
            if (
              tag === 'img' ||
              tag === 'image' ||
              tag === 'path' ||
              tag === 'rect' ||
              tag === 'ellipse' ||
              tag === 'polygon'
            )
              return !el.closest('defs, clipPath, mask, pattern');
            // texto: o BLOCO de texto (retângulo da forma menos as margens), como a regra do render
            return el.classList.contains('nv-text') && (el.textContent ?? '').trim() !== '';
          });
          if (!painted) return null;
          // objeto de TOPO (o 1º clique do PowerPoint pega o grupo)
          let top: Element | null = null;
          for (let e: Element | null = painted; e; e = e.parentElement) {
            if (e.classList.contains('nv-slide')) break;
            if ((e as HTMLElement).dataset['nvId']) top = e;
          }
          return top ? ((top as HTMLElement).dataset['nvId'] ?? null) : null;
        } finally {
          style.remove();
        }
      }, client);
      await page.mouse.click(client.x, client.y);
      await page.waitForTimeout(60);
      const got = await page.evaluate(() => {
        const st = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
          selection: { objects: string[] };
        };
        return st.selection.objects[0] ?? null;
      });
      out.push({
        slide,
        point: { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 },
        expected,
        got,
        ok: expected === got,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 4. Funcional: Esc, Ctrl+roda, Cortar, losango, duplo clique (E09)
// ---------------------------------------------------------------------------

interface Functional {
  name: string;
  ok: boolean;
  detail: string;
}

async function storeState<T>(page: Page, pick: string): Promise<T> {
  return (await page.evaluate((path) => {
    let v: unknown = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState();
    for (const k of path.split('.')) v = (v as Record<string, unknown> | null)?.[k];
    return JSON.parse(JSON.stringify(v ?? null)) as unknown;
  }, pick)) as T;
}

const historyLength = async (page: Page): Promise<number> => (await storeState<unknown[]>(page, 'history.past')).length;

async function setView(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((p) => {
    const st = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
      setView(v: unknown): void;
    };
    st.setView(p);
  }, patch);
}

async function functionalChecks(page: Page, problems: string[]): Promise<Functional[]> {
  const out: Functional[] = [];
  const check = (name: string, ok: boolean, detail: string): void => {
    out.push({ name, ok, detail });
    if (!ok) problems.push(`${name}: ${detail}`);
  };
  const toScreen = (g: { left: number; top: number; scale: number }, p: Pt): Pt => ({
    x: g.left + p.x * g.scale,
    y: g.top + p.y * g.scale,
  });

  // --- Esc no meio do arrasto ------------------------------------------------------------
  {
    const SLIDE = 'ep3.s2647';
    const ID = 'ep3.s2647/6';
    await goToSlide(page, SLIDE);
    await select(page, [ID]);
    await page.waitForTimeout(100);
    const before = await slideJson(page, SLIDE);
    const h0 = await historyLength(page);
    // o objeto NO PALCO (as miniaturas desenham os mesmos IDs com o mesmo render)
    const stageCss = (id: string): string | null =>
      document.querySelector<HTMLElement>(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`)?.style.transform ??
      null;
    const css0 = await page.evaluate(stageCss, ID);
    const g = await geometry(page);
    const w = worldOf(before.objects, ID)!;
    const c = toScreen(g, ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 }));
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 60, c.y + 30, { steps: 10 });
    const during = await page.evaluate(stageCss, ID);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.waitForTimeout(200);
    const css1 = await page.evaluate(stageCss, ID);
    const same = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'esc-cancela-arrasto',
      same && (await historyLength(page)) === h0 && css1 === css0 && during !== css0,
      `documento igual: ${same}; prévia durante: "${during}"; depois: "${css1}" (antes "${css0}")`,
    );
  }

  // --- Ctrl+roda: zoom do PALCO centrado no mouse ----------------------------------------
  {
    await setView(page, { zoom: 1.5 });
    await page.waitForTimeout(300);
    const dpr0 = await page.evaluate(() => window.devicePixelRatio);
    const g0 = await geometry(page);
    const mouse = toScreen(g0, { x: 480, y: 270 });
    // o ponto pode ter rolado para fora da área: rola até ele ficar no meio do palco
    await page.evaluate(
      ({ x, y }) => {
        const vp = document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!;
        const r = vp.getBoundingClientRect();
        vp.scrollLeft += x - (r.left + r.width / 2);
        vp.scrollTop += y - (r.top + r.height / 2);
      },
      { x: mouse.x, y: mouse.y },
    );
    await page.waitForTimeout(100);
    const g1 = await geometry(page);
    const vp = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="slide-canvas"]')!.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    const under0 = { x: (vp.x - g1.left) / g1.scale, y: (vp.y - g1.top) / g1.scale };
    await page.mouse.move(vp.x, vp.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -120);
    await page.keyboard.up('Control');
    await page.waitForTimeout(300);
    const g2 = await geometry(page);
    const under1 = { x: (vp.x - g2.left) / g2.scale, y: (vp.y - g2.top) / g2.scale };
    const dpr1 = await page.evaluate(() => window.devicePixelRatio);
    const drift = near(under0, under1) * g2.scale;
    check(
      'ctrl-roda-zoom',
      Math.abs(g2.scale / g1.scale - 1.1) < 0.01 && drift <= 1 && dpr1 === dpr0,
      `zoom ${g1.scale} → ${g2.scale}; ponto sob o mouse andou ${drift.toFixed(2)} px; devicePixelRatio ${dpr0} → ${dpr1}`,
    );
    await setView(page, { zoom: 'fit' });
    await page.waitForTimeout(300);
  }

  // --- Cortar pela faixa (Formato da Imagem › Cortar) ------------------------------------
  {
    const SLIDE = 'ep3.s2647';
    const ID = 'ep3.s2647/21';
    await goToSlide(page, SLIDE);
    await select(page, []);
    const before = await slideJson(page, SLIDE);
    const w = worldOf(before.objects, ID)!;
    const g = await geometry(page);
    const center = toScreen(g, ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 }));
    await page.mouse.click(center.x, center.y);
    await page.waitForTimeout(150);
    const selected = await storeState<string[]>(page, 'selection.objects');
    let via = 'faixa (Formato da Imagem › Cortar)';
    try {
      await page.getByRole('tab', { name: 'Formato da Imagem' }).first().click({ timeout: 5000 });
      await page.locator('[data-command="picture.crop"]').first().click({ timeout: 5000 });
    } catch (err) {
      via = `store (faixa indisponível: ${(err as Error).message.split('\n')[0]})`;
      problems.push(`cortar: botão da faixa não alcançado — ${via}`);
      await setView(page, { cropping: ID, tool: 'crop', focus: 'canvas' });
    }
    await page.waitForSelector('[data-testid="crop-layer"]', { timeout: 5000 });
    const mode = await storeState<{ cropping: string | null; tool: string }>(page, 'view');
    const g1 = await geometry(page);
    // alça "e" (meio do lado direito) 40 px de tela para dentro
    const e = toScreen(g1, ap(w.m, { x: w.o.w, y: w.o.h / 2 }));
    const log = await dragScreen(page, e, { x: e.x - 40, y: e.y }, 8);
    await page.screenshot({ path: join(outDir, 'cortar.png') });
    const after = worldOf((await slideJson(page, SLIDE)).objects, ID)!.o as Obj & {
      image?: { crop?: { l: number; t: number; r: number; b: number } };
    };
    const d = (log.up.x - log.down.x) / g1.scale; // negativo (para dentro)
    // quadro da imagem inteira = a caixa sem corte (a imagem não tinha corte): r = −d / largura
    const expectR = -d / w.o.w;
    const crop = after.image?.crop;
    const cropOk =
      !!crop &&
      Math.abs(crop.r - expectR) < 2e-4 &&
      crop.l === 0 &&
      Math.abs(after.w - (w.o.w + d)) < 0.01 &&
      Math.abs(after.x - w.o.x) < 0.001;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const exited = await storeState<{ cropping: string | null; tool: string }>(page, 'view');
    await undo(page);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'cortar-pela-faixa',
      selected[0] === ID &&
        mode.cropping === ID &&
        mode.tool === 'crop' &&
        cropOk &&
        exited.cropping === null &&
        exited.tool === 'select' &&
        back,
      `via ${via}; corte ${JSON.stringify(crop)} (r esperado ${expectR.toFixed(5)}); largura ${after.w} (esperada ${(w.o.w + d).toFixed(3)}); Enter sai: ${exited.cropping === null}; Ctrl+Z: ${back}`,
    );
  }

  // --- Losango amarelo (retângulo arredondado), reto e GIRADO ----------------------------
  // girado: Alt+→ ×3 (45°, UMA entrada) antes; o losango anda no eixo x LOCAL do objeto (a trilha do
  // `ahXY` do roundRect) e o mouse sai 3 px dela — a alça fica na projeção do mouse sobre a trilha
  for (const rotSteps of [0, 3]) {
    const SLIDE = 'ep3.s2641';
    const ID = 'ep3.s2641/17';
    const name = rotSteps ? 'losango-ajuste-girado' : 'losango-ajuste';
    await goToSlide(page, SLIDE);
    await select(page, [ID]);
    await page.waitForTimeout(150);
    const before = await slideJson(page, SLIDE);
    const h0 = await historyLength(page);
    for (let i = 0; i < rotSteps; i++) await page.keyboard.press('Alt+ArrowRight');
    if (rotSteps) await page.waitForTimeout(200);
    const turned = await slideJson(page, SLIDE);
    const w = worldOf(turned.objects, ID)!;
    const o = w.o as Obj & { geometry?: { adjust?: Record<string, number> } };
    const hRot = await historyLength(page);
    const diamond = async (): Promise<Pt | null> =>
      page.evaluate((id) => {
        const el = document.querySelector(`[data-adjust="${id}"] [data-adjust-handle="0"]`);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }, ID);
    const d0 = await diamond();
    const g = await geometry(page);
    let ok = false;
    let detail = 'losango não desenhado';
    if (rotSteps && ((o.rot ?? 0) !== 15 * rotSteps || hRot !== h0 + 1)) {
      detail = `Alt+→ ×${rotSteps}: rot ${o.rot} (esperado ${15 * rotSteps}), ${hRot - h0} entradas (esperada 1)`;
    } else if (d0) {
      // eixo x local do objeto na tela (unitário) e a sua normal
      const n = Math.hypot(w.m[0], w.m[1]) || 1;
      const ux = { x: w.m[0] / n, y: w.m[1] / n };
      const nx = { x: -ux.y, y: ux.x };
      const target = {
        x: d0.x + ux.x * 5 * g.scale + nx.x * 3,
        y: d0.y + ux.y * 5 * g.scale + nx.y * 3,
      };
      const log = await dragScreen(page, d0, target, 6);
      await page.waitForTimeout(200);
      const d1 = await diamond();
      const after = worldOf((await slideJson(page, SLIDE)).objects, ID)!.o as typeof o;
      // roundRect: x1 = min(w, h) · adj / 100 000 (a alça anda só no lado de cima, no eixo x local)
      const along = ((log.up.x - log.down.x) * ux.x + (log.up.y - log.down.y) * ux.y) / g.scale;
      const ss = Math.min(o.w, o.h);
      const adj0 = o.geometry?.adjust?.['adj'] ?? 16667;
      const adjExpected = ((ss * adj0) / 100000 + along) * (100000 / ss);
      const adj1 = after.geometry?.adjust?.['adj'] ?? Number.NaN;
      const labels = await storeState<{ label: string }[]>(page, 'history.past');
      const proj = { x: d0.x + ux.x * along * g.scale, y: d0.y + ux.y * along * g.scale };
      const off = d1 ? near(d1, proj) : Number.POSITIVE_INFINITY;
      ok =
        Math.abs(adj1 - adjExpected) <= 60 &&
        off <= 1.5 &&
        labels.length === hRot + 1 &&
        labels.at(-1)?.label === 'Ajustar forma';
      detail =
        `rot ${o.rot ?? 0}°; adj ${adj0} → ${adj1} (esperado ≈ ${Math.round(adjExpected)}); losango ` +
        `${JSON.stringify(d0)} → ${JSON.stringify(d1)} (a ${off.toFixed(2)} px da projeção do mouse na trilha)`;
      await page.screenshot({ path: join(outDir, `${name}.png`) });
    }
    for (let i = 0; i < 4 && (await historyLength(page)) > h0; i++) await undo(page);
    if (JSON.stringify(await slideJson(page, SLIDE)) !== JSON.stringify(before)) {
      ok = false;
      detail += '; Ctrl+Z não devolveu o slide';
    }
    check(name, ok, detail);
  }

  // --- Duplo clique numa fala = editar o texto no lugar (E09) ----------------------------
  {
    const SLIDE = 'ep3.s2647';
    const ID = 'ep3.s2647/31';
    await goToSlide(page, SLIDE);
    await select(page, []);
    const before = await slideJson(page, SLIDE);
    const h0 = await historyLength(page);
    const w = worldOf(before.objects, ID)!;
    const g = await geometry(page);
    const c = toScreen(g, ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 }));
    await page.mouse.dblclick(c.x, c.y);
    let layer = false;
    try {
      await page.waitForSelector(`[data-text-edit="${ID}"]`, { timeout: 5000 });
      layer = true;
    } catch {
      layer = false;
    }
    const editing = await storeState<string | null>(page, 'view.editingText');
    await page.screenshot({ path: join(outDir, 'duplo-clique-texto.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    const left = await storeState<string | null>(page, 'view.editingText');
    const same = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'duplo-clique-edita-texto',
      editing === ID && layer && left === null && same && (await historyLength(page)) === h0,
      `editingText ${editing}; editor no lugar: ${layer}; depois do Esc: ${left}; documento igual: ${same}`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// 5. Grupos (achados da revisão): vários filhos, seleção misturada, corte de filho, grupo
//    travado, clique sem arrastar no Cortar, Shift+← num grupo, ocultos aninhados, prévia de
//    grupo redimensionado
// ---------------------------------------------------------------------------

/** União (referencial do grupo) das caixas giradas dos filhos — conta independente. */
function unionOf(children: Obj[]): { x0: number; y0: number; x1: number; y1: number } {
  const u = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const c of children) {
    for (const p of cornersOf({ o: c, m: local(c) })) {
      u.x0 = Math.min(u.x0, p.x);
      u.y0 = Math.min(u.y0, p.y);
      u.x1 = Math.max(u.x1, p.x);
      u.y1 = Math.max(u.y1, p.y);
    }
  }
  return u;
}

/** Maior distância (pt) entre os cantos de `id` depois e os de antes deslocados por `d`. */
function cornerShift(before: Obj[], after: Obj[], id: string, d: Pt = { x: 0, y: 0 }): number {
  const a = cornersOf(worldOf(before, id)!);
  const b = cornersOf(worldOf(after, id)!);
  return Math.max(...a.map((p, i) => near({ x: p.x + d.x, y: p.y + d.y }, b[i]!)));
}

async function groupChecks(page: Page, problems: string[]): Promise<Functional[]> {
  const out: Functional[] = [];
  const check = (name: string, ok: boolean, detail: string): void => {
    out.push({ name, ok, detail });
    if (!ok) problems.push(`${name}: ${detail}`);
  };
  const SLIDE = 'ep3.s2647';
  const [GROUP, C5, C7, C8] = ['ep3.s2647/2', 'ep3.s2647/5', 'ep3.s2647/7', 'ep3.s2647/8'];
  const sel = (): Promise<string[]> => storeState<string[]>(page, 'selection.objects');
  /** Centro do objeto NA TELA agora (a faixa contextual muda a altura do palco ao selecionar). */
  const centerOn = async (slide: string, id: string): Promise<Pt> => {
    await page.waitForTimeout(120);
    const w = worldOf((await slideJson(page, slide)).objects, id)!;
    const g = await geometry(page);
    const c = ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 });
    return { x: g.left + c.x * g.scale, y: g.top + c.y * g.scale };
  };
  const clickOn = async (slide: string, id: string, mod?: 'Shift' | 'Control'): Promise<void> => {
    const c = await centerOn(slide, id);
    if (mod) await page.keyboard.down(mod);
    await page.mouse.click(c.x, c.y);
    if (mod) await page.keyboard.up(mod);
    // > 500 ms: o próximo clique não vira duplo clique (contagem do palco)
    await page.waitForTimeout(650);
  };
  const undoTo = async (h0: number): Promise<void> => {
    await page.evaluate(() =>
      document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!.focus({ preventScroll: true }),
    );
    for (let i = 0; i < 80 && (await historyLength(page)) > h0; i++) await undo(page);
  };
  const openCropFromRibbon = async (): Promise<boolean> => {
    try {
      await page.getByRole('tab', { name: 'Formato da Imagem' }).first().click({ timeout: 5000 });
      await page.locator('[data-command="picture.crop"]').first().click({ timeout: 5000 });
      await page.waitForSelector('[data-testid="crop-layer"]', { timeout: 5000 });
      return true;
    } catch {
      return false;
    }
  };

  // --- (a) Shift+clique soma o FILHO; Ctrl+clique tira -----------------------------------
  await goToSlide(page, SLIDE);
  await select(page, []);
  const before = await slideJson(page, SLIDE);
  const h0 = await historyLength(page);
  {
    const seen: string[][] = [];
    await clickOn(SLIDE, C8);
    seen.push(await sel());
    await clickOn(SLIDE, C8);
    seen.push(await sel());
    await clickOn(SLIDE, C7, 'Shift');
    seen.push(await sel());
    await clickOn(SLIDE, C5, 'Shift');
    seen.push(await sel());
    await clickOn(SLIDE, C5, 'Control');
    seen.push(await sel());
    const want = [[GROUP], [C8], [C8, C7], [C8, C7, C5], [C8, C7]];
    check(
      'grupo-shift-clique-filhos',
      JSON.stringify(seen) === JSON.stringify(want) && (await historyLength(page)) === h0,
      `seleções ${JSON.stringify(seen)} (esperadas ${JSON.stringify(want)})`,
    );
  }

  // --- (b) arrastar com 2 filhos selecionados move só os dois ----------------------------
  {
    const c = await centerOn(SLIDE, C7);
    const g = await geometry(page);
    const log = await dragScreen(page, c, { x: c.x + 60, y: c.y + 40 }, 12);
    await page.waitForTimeout(250);
    const after = (await slideJson(page, SLIDE)).objects;
    const d = { x: (log.up.x - log.down.x) / g.scale, y: (log.up.y - log.down.y) / g.scale };
    const e7 = cornerShift(before.objects, after, C7, d);
    const e8 = cornerShift(before.objects, after, C8, d);
    const e5 = cornerShift(before.objects, after, C5);
    const s = await sel();
    const entries = (await historyLength(page)) - h0;
    await undoTo(h0);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'grupo-arrastar-2-filhos',
      e7 <= TOL && e8 <= TOL && e5 <= TOL && JSON.stringify(s) === JSON.stringify([C8, C7]) && entries === 1 && back,
      `d = (${d.x.toFixed(2)}, ${d.y.toFixed(2)}) pt; erro 7 ${e7.toExponential(2)}, 8 ${e8.toExponential(2)}, 5 parado ${e5.toExponential(2)} pt; seleção ${JSON.stringify(s)}; ${entries} entrada(s); Ctrl+Z: ${back}`,
    );
  }

  // --- (c) seleção misturada [filho, grupo-pai]: tudo anda UMA vez -----------------------
  {
    await select(page, [C8, GROUP]);
    const c = await centerOn(SLIDE, C8);
    const g = await geometry(page);
    const log = await dragScreen(page, c, { x: c.x + 60, y: c.y + 40 }, 12);
    await page.waitForTimeout(250);
    const moved = (await slideJson(page, SLIDE)).objects;
    const d = { x: (log.up.x - log.down.x) / g.scale, y: (log.up.y - log.down.y) / g.scale };
    const eDrag = Math.max(...[C5, C7, C8].map((id) => cornerShift(before.objects, moved, id, d)));
    await select(page, [C8, GROUP]);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    const nudged = (await slideJson(page, SLIDE)).objects;
    const eNudge = Math.max(...[C5, C7, C8].map((id) => cornerShift(moved, nudged, id, { x: 2, y: 0 })));
    await page.keyboard.press('Alt+ArrowRight');
    await page.waitForTimeout(200);
    const turned = (await slideJson(page, SLIDE)).objects;
    const gRot = worldOf(turned, GROUP)!.o.rot ?? 0;
    const cRot = worldOf(turned, C8)!.o.rot ?? 0;
    await undoTo(h0);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'selecao-mista-filho-pai',
      eDrag <= TOL && eNudge <= TOL && Math.abs(gRot - 15) < 1e-9 && Math.abs(cRot - 6.6758) < 1e-9 && back,
      `arrastar: erro máx. ${eDrag.toExponential(2)} pt (o filho não anda em dobro); seta: ${eNudge.toExponential(2)} pt; Alt+→: grupo ${gRot}°, filho ${cRot}° (fica); Ctrl+Z: ${back}`,
    );
  }

  // --- (d) cortar um FILHO para fora: a caixa do grupo é refeita -------------------------
  {
    await select(page, []);
    await clickOn(SLIDE, C8);
    await clickOn(SLIDE, C8);
    const viaRibbon = (await sel())[0] === C8 && (await openCropFromRibbon());
    const g = await geometry(page);
    const w = worldOf(before.objects, C8)!;
    const toScr = (p: Pt): Pt => ({ x: g.left + p.x * g.scale, y: g.top + p.y * g.scale });
    // alça "w" (x local 0) puxada 40 px PARA FORA (o filho está espelhado: na tela, à direita)
    const hw = ap(w.m, { x: 0, y: w.o.h / 2 });
    const mid = ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 });
    const n = near(hw, mid);
    const from = toScr(hw);
    const to = { x: from.x + ((hw.x - mid.x) / n) * 40, y: from.y + ((hw.y - mid.y) / n) * 40 };
    await dragScreen(page, from, to, 8);
    await page.waitForTimeout(250);
    const after = (await slideJson(page, SLIDE)).objects;
    const img = worldOf(after, C8)!.o as Obj & { image?: { crop?: { l: number; t: number; r: number; b: number } } };
    const crop = img.image?.crop ?? { l: 0, t: 0, r: 0, b: 0 };
    const grp = worldOf(after, GROUP)!.o;
    const u = unionOf(grp.children ?? []);
    const tight = Math.max(Math.abs(u.x0), Math.abs(u.y0), Math.abs(u.x1 - grp.w), Math.abs(u.y1 - grp.h));
    const sibs = Math.max(cornerShift(before.objects, after, C5), cornerShift(before.objects, after, C7));
    // o QUADRO da imagem inteira não sai do lugar na tela (o corte só muda a parte visível)
    const W = img.w / (1 - crop.l - crop.r);
    const H = img.h / (1 - crop.t - crop.b);
    const fw = worldOf(after, C8)!;
    const frame = [
      { x: -crop.l * W, y: -crop.t * H },
      { x: -crop.l * W + W, y: -crop.t * H + H },
    ].map((p) => ap(fw.m, p));
    const frame0 = [ap(w.m, { x: 0, y: 0 }), ap(w.m, { x: w.o.w, y: w.o.h })];
    const frameErr = Math.max(near(frame[0]!, frame0[0]!), near(frame[1]!, frame0[1]!));
    await page.screenshot({ path: join(outDir, 'cortar-filho-de-grupo.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    await undoTo(h0);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'cortar-filho-refaz-grupo',
      viaRibbon && crop.l < -0.05 && tight <= TOL && sibs <= TOL && frameErr <= TOL && back,
      `faixa: ${viaRibbon}; corte ${JSON.stringify(crop)}; grupo justo a ${tight.toExponential(2)} pt; irmãos ${sibs.toExponential(2)} pt; quadro da imagem ${frameErr.toExponential(2)} pt; Ctrl+Z: ${back}`,
    );
  }

  // --- (e) grupo TRAVADO (Painel de Seleção): o filho não corta nem se move ---------------
  {
    await setView(page, { taskPane: 'selection' });
    await select(page, [GROUP]);
    let locked = false;
    try {
      await page.getByRole('button', { name: 'Bloquear Agrupar 1', exact: true }).first().click({ timeout: 5000 });
      await page.waitForTimeout(200);
      locked = !!(worldOf((await slideJson(page, SLIDE)).objects, GROUP)!.o as Obj & { locked?: boolean }).locked;
    } catch {
      locked = false;
    }
    const lockedDoc = await slideJson(page, SLIDE);
    await select(page, [C8]);
    await page.waitForTimeout(200);
    let cropDisabled = false;
    try {
      await page.getByRole('tab', { name: 'Formato da Imagem' }).first().click({ timeout: 5000 });
      cropDisabled = await page
        .locator('[data-command="picture.crop"]')
        .first()
        .evaluate((el) => (el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true');
    } catch {
      cropDisabled = false;
    }
    const c = await centerOn(SLIDE, C8);
    await dragScreen(page, c, { x: c.x + 40, y: c.y + 30 }, 8);
    await page.waitForTimeout(200);
    const still = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(lockedDoc);
    await setView(page, { taskPane: null });
    await undoTo(h0);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'grupo-travado-protege-filho',
      locked && cropDisabled && still && back,
      `travado pelo Painel de Seleção: ${locked}; Cortar desabilitado: ${cropDisabled}; arrastar o filho não mudou nada: ${still}; Ctrl+Z: ${back}`,
    );
  }

  // --- (f) Shift+← num grupo para em 1 pt; os filhos voltam -------------------------------
  {
    const NEXT = 'ep3.s2647/32';
    await select(page, [NEXT]);
    for (let i = 0; i < 60; i++) await page.keyboard.press('Shift+ArrowLeft');
    await page.waitForTimeout(200);
    const shrunk = worldOf((await slideJson(page, SLIDE)).objects, NEXT)!.o;
    for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.waitForTimeout(200);
    const grown = worldOf((await slideJson(page, SLIDE)).objects, NEXT)!.o;
    const orig = worldOf(before.objects, NEXT)!.o;
    const ratio = (o: Obj, i: number): number => (o.children![i]!.w || 0) / o.w;
    const ratioErr = Math.max(...[0, 1].map((i) => Math.abs(ratio(grown, i) / ratio(orig, i) - 1)));
    const minChild = Math.min(...(shrunk.children ?? []).map((ch) => ch.w));
    await undoTo(h0);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'shift-seta-grupo-piso',
      shrunk.w === 1 && minChild > 0 && grown.w === 11 && ratioErr < 0.01 && back,
      `60× Shift+←: largura ${shrunk.w} pt, menor filho ${minChild} pt; 5× Shift+→: ${grown.w} pt, proporção dos filhos ±${(ratioErr * 100).toFixed(2)} %; Ctrl+Z: ${back}`,
    );
  }

  // --- (g) prévia de GRUPO redimensionado = o resultado gravado --------------------------
  {
    await select(page, [GROUP]);
    await page.waitForTimeout(250);
    const g = await geometry(page);
    const w = worldOf(before.objects, GROUP)!;
    const e = ap(w.m, { x: w.o.w, y: w.o.h / 2 });
    const from = { x: g.left + e.x * g.scale, y: g.top + e.y * g.scale };
    const rects = (): Promise<Record<string, number[]>> =>
      page.evaluate(
        (ids) => {
          const outR: Record<string, number[]> = {};
          for (const id of ids) {
            const r = document
              .querySelector(`[data-testid="slide-canvas"] .nv-slide .nv-o[data-nv-id="${id}"]`)!
              .getBoundingClientRect();
            outR[id] = [r.left, r.top, r.right, r.bottom];
          }
          return outR;
        },
        [C5, C7, C8],
      );
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 70, from.y, { steps: 10 });
    await page.waitForTimeout(100);
    const during = await rects();
    await page.mouse.up();
    await page.waitForTimeout(600);
    const after = await rects();
    const gap = Math.max(...[C5, C7, C8].flatMap((id) => during[id]!.map((v, i) => Math.abs(v - after[id]![i]!))));
    const resized = worldOf((await slideJson(page, SLIDE)).objects, GROUP)!.o;
    await undoTo(h0);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'previa-grupo-redimensionado',
      resized.w > w.o.w + 30 && Math.abs(resized.h - w.o.h) < 1e-6 && gap <= 0.5 && back,
      `largura ${w.o.w} → ${resized.w} pt (altura igual); prévia × gravado: ${gap.toFixed(3)} px (antes da correção: 1,77 px); Ctrl+Z: ${back}`,
    );
  }

  // --- (h) Cortar: clique sem arrastar numa imagem JÁ cortada não grava nada ------------
  {
    const S2 = 'ep3.s2745';
    const IMG = 'ep3.s2745/5';
    await goToSlide(page, S2);
    await select(page, []);
    const b2 = await slideJson(page, S2);
    const h2 = await historyLength(page);
    await clickOn(S2, IMG);
    const ok = (await sel())[0] === IMG && (await openCropFromRibbon());
    await clickOn(S2, IMG);
    const same = JSON.stringify(await slideJson(page, S2)) === JSON.stringify(b2);
    const entries = (await historyLength(page)) - h2;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check(
      'cortar-clique-sem-arrastar',
      ok && same && entries === 0,
      `modo Cortar pela faixa: ${ok}; slide igual (até a ordem das chaves do corte importado): ${same}; ${entries} entrada(s)`,
    );
  }

  // --- (i) Mostrar Objetos Ocultos: oculto dentro de oculto a 35 %, não 12 % --------------
  {
    const S3 = 'ep3.s2730';
    await goToSlide(page, S3);
    await setView(page, { showHidden: true });
    await page.waitForTimeout(400);
    await page.waitForFunction(
      () => {
        const el = document.querySelector<HTMLElement>(
          '[data-testid="slide-canvas"] .nv-slide .nv-o[data-nv-id="ep3.s2730/32"]',
        );
        return !!el && el.style.opacity !== '';
      },
      undefined,
      { timeout: 15_000 },
    );
    const eff = await page.evaluate(
      (ids) => {
        const res: Record<string, number> = {};
        for (const id of ids) {
          let el: Element | null = document.querySelector(
            `[data-testid="slide-canvas"] .nv-slide .nv-o[data-nv-id="${id}"]`,
          );
          let o = 1;
          while (el && !el.classList.contains('nv-slide')) {
            o *= Number(getComputedStyle(el).opacity);
            el = el.parentElement;
          }
          res[id] = o;
        }
        return res;
      },
      ['ep3.s2730/32', 'ep3.s2730/16', 'ep3.s2730/3092'],
    );
    await page.screenshot({ path: join(outDir, 'ocultos-aninhados.png') });
    await setView(page, { showHidden: false });
    await page.waitForTimeout(300);
    check(
      'ocultos-aninhados-esmaecidos',
      Object.values(eff).every((v) => Math.abs(v - 0.35) < 0.01),
      `opacidade efetiva ${JSON.stringify(eff)} (esperada 0,35 em todos; antes da correção os filhos ficavam a 0,1225)`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// 6. Teclado do palco (revisão de 14/10, 18h): Alt usado com o mouse não abre as KeyTips e o Esc
//    continua cancelando; o Alt sozinho continua abrindo; Ctrl+A com o foco nas miniaturas não
//    seleciona o texto da página
// ---------------------------------------------------------------------------

/** As KeyTips estão na tela? (estado no store + letras desenhadas) */
async function keyTipsShown(page: Page): Promise<{ state: boolean; badges: number }> {
  return page.evaluate(() => {
    const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as {
      view: { keyTips: boolean; ext: Record<string, unknown> };
    };
    return {
      state: s.view.keyTips || s.view.ext['keyTips'] !== undefined,
      badges: document.querySelectorAll('[data-keytip-badge]').length,
    };
  });
}

async function keyboardChecks(page: Page, problems: string[]): Promise<Functional[]> {
  const out: Functional[] = [];
  const check = (name: string, ok: boolean, detail: string): void => {
    out.push({ name, ok, detail });
    if (!ok) problems.push(`${name}: ${detail}`);
  };
  const SLIDE = 'ep3.s2647';
  const ID = 'ep3.s2647/6';
  await goToSlide(page, SLIDE);
  await select(page, [ID]);
  await page.waitForTimeout(200);
  const before = await slideJson(page, SLIDE);
  const h0 = await historyLength(page);
  const center = async (): Promise<Pt> => {
    const g = await geometry(page);
    const w = worldOf((await slideJson(page, SLIDE)).objects, ID)!;
    const c = ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 });
    return { x: g.left + c.x * g.scale, y: g.top + c.y * g.scale };
  };

  // --- (a) a sequência da revisão: Alt apertado e solto NO MEIO do arrasto, Esc, soltar ---------
  {
    const c = await center();
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 30, c.y + 15, { steps: 6 });
    await page.keyboard.down('Alt');
    await page.mouse.move(c.x + 60, c.y + 30, { steps: 6 });
    await page.keyboard.up('Alt');
    await page.waitForTimeout(150);
    const mid = await keyTipsShown(page);
    await page.keyboard.press('Escape');
    await page.mouse.move(c.x + 80, c.y + 40, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(200);
    const entries = (await historyLength(page)) - h0;
    const same = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    const after = await keyTipsShown(page);
    check(
      'alt-no-meio-do-arrasto',
      !mid.state && mid.badges === 0 && entries === 0 && same && !after.state,
      `KeyTips no meio: ${JSON.stringify(mid)} (esperado nenhuma); Esc cancelou: ${entries} entrada(s), slide igual ${same}; depois ${JSON.stringify(after)} (antes da correção: KeyTips abertas e 1 entrada)`,
    );
  }

  // --- (b) Alt apertado no arrasto e solto DEPOIS de soltar o mouse -----------------------------
  {
    await select(page, [ID]);
    const c = await center();
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 20, c.y + 10, { steps: 4 });
    await page.keyboard.down('Alt');
    await page.mouse.move(c.x + 50, c.y + 25, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(100);
    await page.keyboard.up('Alt');
    await page.waitForTimeout(150);
    const tips = await keyTipsShown(page);
    const entries = (await historyLength(page)) - h0;
    await select(page, [ID]);
    for (let i = 0; i < 10 && (await historyLength(page)) > h0; i++) await undo(page);
    const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
    check(
      'alt-solto-depois-do-mouse',
      !tips.state && tips.badges === 0 && entries === 1 && back,
      `KeyTips: ${JSON.stringify(tips)}; ${entries} entrada(s) (o arrasto sem encaixe grava); Ctrl+Z: ${back}`,
    );
  }

  // --- (c) controle: o Alt sozinho (sem mouse) continua abrindo as KeyTips -----------------------
  {
    await select(page, [ID]);
    await page.keyboard.press('Alt');
    await page.waitForTimeout(200);
    const open = await keyTipsShown(page);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    const closed = await keyTipsShown(page);
    const sel = await storeState<string[]>(page, 'selection.objects');
    check(
      'alt-sozinho-abre-keytips',
      open.state &&
        open.badges > 0 &&
        !closed.state &&
        closed.badges === 0 &&
        JSON.stringify(sel) === JSON.stringify([ID]),
      `Alt → ${JSON.stringify(open)}; Esc → ${JSON.stringify(closed)}; seleção ${JSON.stringify(sel)}`,
    );
  }

  // --- (d) Ctrl+A com o foco nas miniaturas: nem o palco nem o navegador selecionam --------------
  {
    await select(page, []);
    const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${SLIDE}"]`).first();
    await thumb.click();
    await page.waitForTimeout(250);
    const focus0 = await storeState<string>(page, 'view.focus');
    await page.evaluate(() => window.getSelection()?.removeAllRanges());
    await page.keyboard.press('Control+a');
    await page.waitForTimeout(200);
    const pageText = await page.evaluate(() => window.getSelection()?.toString().length ?? 0);
    const sel = await storeState<string[]>(page, 'selection.objects');
    const focus1 = await storeState<string>(page, 'view.focus');
    const slide = await storeState<string>(page, 'selection.slide');
    check(
      'ctrl-a-nas-miniaturas',
      focus0 === 'slides' && pageText === 0 && sel.length === 0 && focus1 === 'slides' && slide === SLIDE,
      `foco ${focus0} → ${focus1}; texto da página selecionado: ${pageText} caractere(s) (a revisão mediu 179 sem o contorno); objetos ${sel.length}; slide ${slide}`,
    );
  }
  return out;
}

// ---------------------------------------------------------------------------
// 6b. Objeto FINO na tela (`ep3.s2747/77`, 44,8 × 11,7 pt girado 270°: ~12 px de espessura no
//     palco ajustado): arrastar pelo MEIO move — antes a folga das alças do lado (7 px) cobria o
//     miolo e o gesto virava "Redimensionar" (achado medindo o toque a 800 × 360)
// ---------------------------------------------------------------------------

async function thinChecks(page: Page, problems: string[]): Promise<Functional[]> {
  const out: Functional[] = [];
  const SLIDE = 'ep3.s2747';
  const ID = 'ep3.s2747/77';
  await goToSlide(page, SLIDE);
  await select(page, [ID]);
  await page.waitForTimeout(300);
  const before = await slideJson(page, SLIDE);
  const h0 = await historyLength(page);
  const g = await geometry(page);
  const w = worldOf(before.objects, ID)!;
  const c0 = ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 });
  const c = { x: g.left + c0.x * g.scale, y: g.top + c0.y * g.scale };
  const log = await dragScreen(page, c, { x: c.x + 40, y: c.y + 25 }, 10);
  await page.waitForTimeout(250);
  const after = (await slideJson(page, SLIDE)).objects;
  const past = await storeState<{ label: string }[]>(page, 'history.past');
  const labels = past.slice(h0).map((e) => e.label);
  const d = { x: (log.up.x - log.down.x) / g.scale, y: (log.up.y - log.down.y) / g.scale };
  const err = cornerShift(before.objects, after, ID, d);
  const size =
    cornerShift(before.objects, after, ID, d) <= TOL && Math.abs((worldOf(after, ID)!.o.h ?? 0) - w.o.h) < 1e-9;
  await select(page, [ID]);
  for (let i = 0; i < 10 && (await historyLength(page)) > h0; i++) await undo(page);
  const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
  const ok = JSON.stringify(labels) === JSON.stringify(['Mover objeto']) && err <= TOL && size && back;
  const detail = `espessura na tela ${(w.o.h * g.scale).toFixed(1)} px (palco a ${g.scale.toFixed(3)}×); história ${JSON.stringify(labels)} (antes: "Redimensionar"); erro ${err.toExponential(2)} pt; tamanho igual ${size}; Ctrl+Z: ${back}`;
  out.push({ name: 'objeto-fino-arrasta-pelo-meio', ok, detail });
  if (!ok) problems.push(`objeto-fino-arrasta-pelo-meio: ${detail}`);
  return out;
}

// ---------------------------------------------------------------------------
// 7. Toque (Android emulado, 800 × 360, `hasTouch`/`isMobile`): o editor roda no PC (DECISOES
//    #6), mas o palco aceita toque — tocar seleciona, arrastar com o dedo move UMA vez (sem rolar a
//    página nem o palco) e Ctrl+Z volta exato
// ---------------------------------------------------------------------------

async function touchChecks(page: Page, problems: string[]): Promise<Functional[]> {
  const out: Functional[] = [];
  const check = (name: string, ok: boolean, detail: string): void => {
    out.push({ name, ok, detail });
    if (!ok) problems.push(`toque: ${name}: ${detail}`);
  };
  const SLIDE = 'ep3.s2647';
  const ID = 'ep3.s2647/6';
  await goToSlide(page, SLIDE);
  await select(page, []);
  await page.waitForTimeout(300);
  const before = await slideJson(page, SLIDE);
  const h0 = await historyLength(page);
  await page.evaluate(() => {
    const w = window as unknown as { __e05touch: string[] };
    w.__e05touch = [];
    window.addEventListener('pointerdown', (e) => w.__e05touch.push(e.pointerType), { capture: true });
  });
  const center = async (): Promise<{ c: Pt; g: { left: number; top: number; scale: number } }> => {
    const g = await geometry(page);
    const w = worldOf((await slideJson(page, SLIDE)).objects, ID)!;
    const c = ap(w.m, { x: w.o.w / 2, y: w.o.h / 2 });
    return { c: { x: g.left + c.x * g.scale, y: g.top + c.y * g.scale }, g };
  };
  const scrolls = (): Promise<number[]> =>
    page.evaluate(() => {
      const v = document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!;
      const s = document.scrollingElement!;
      return [v.scrollLeft, v.scrollTop, s.scrollLeft, s.scrollTop];
    });

  // tocar = selecionar
  const { c, g } = await center();
  await page.touchscreen.tap(c.x, c.y);
  await page.waitForTimeout(650);
  const tapped = await storeState<string[]>(page, 'selection.objects');
  const types = await page.evaluate(() => (window as unknown as { __e05touch: string[] }).__e05touch.slice());
  await page.screenshot({ path: join(outDir, 'toque-800x360.png') });
  check(
    'tocar-seleciona',
    JSON.stringify(tapped) === JSON.stringify([ID]) && types.length > 0 && types.every((t) => t === 'touch'),
    `seleção ${JSON.stringify(tapped)}; ponteiros ${JSON.stringify(types)}; palco a ${g.scale.toFixed(3)}× (${(960 * g.scale).toFixed(0)} px de largura)`,
  );

  // arrastar com o dedo (eventos de toque do protocolo, como o Android emulado entrega)
  const s0 = await scrolls();
  const cdp = await page.context().newCDPSession(page);
  const D = { x: 48, y: 24 };
  const STEPS = 12;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Pt) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: p ? [{ x: p.x, y: p.y, id: 1, radiusX: 4, radiusY: 4, force: 1 }] : [],
    });
  await touch('touchStart', c);
  for (let i = 1; i <= STEPS; i++) {
    await touch('touchMove', { x: c.x + (D.x * i) / STEPS, y: c.y + (D.y * i) / STEPS });
    await page.waitForTimeout(16);
  }
  await touch('touchEnd');
  await page.waitForTimeout(400);
  await cdp.detach();
  const after = (await slideJson(page, SLIDE)).objects;
  const entries = (await historyLength(page)) - h0;
  const labels = (await storeState<{ label: string }[]>(page, 'history.past')).slice(h0).map((e) => e.label);
  const s1 = await scrolls();
  const d = { x: D.x / g.scale, y: D.y / g.scale };
  const err = cornerShift(before.objects, after, ID, d);
  const others = Math.max(
    0,
    ...before.objects.filter((o) => o.id !== ID).map((o) => cornerShift(before.objects, after, o.id)),
  );
  await page.screenshot({ path: join(outDir, 'toque-arrasto-800x360.png') });
  await page.evaluate(() =>
    document.querySelector<HTMLElement>('[data-testid="slide-canvas"]')!.focus({ preventScroll: true }),
  );
  for (let i = 0; i < 10 && (await historyLength(page)) > h0; i++) await undo(page);
  const back = JSON.stringify(await slideJson(page, SLIDE)) === JSON.stringify(before);
  // tolerância do toque: o protocolo arredonda o ponto a 1 px de tela (= 1/escala pt)
  const tolTouch = Math.max(TOL, 1.01 / g.scale);
  check(
    'arrastar-com-o-dedo',
    entries === 1 &&
      labels[0] === 'Mover objeto' &&
      err <= tolTouch &&
      others <= 1e-6 &&
      JSON.stringify(s0) === JSON.stringify(s1) &&
      back,
    `${entries} entrada(s) ${JSON.stringify(labels)} (regra antiga das alças: "Redimensionar"; a caixa tem ${(worldOf(before.objects, ID)!.o.h * g.scale).toFixed(1)} px de altura no palco a ${(g.scale * 100).toFixed(1)} %); deslocamento ${d.x.toFixed(2)}/${d.y.toFixed(2)} pt com erro ${err.toFixed(4)} pt (tolerância ${tolTouch.toFixed(3)}); outros objetos ${others.toExponential(1)} pt; rolagem ${JSON.stringify(s0)} → ${JSON.stringify(s1)}; Ctrl+Z: ${back}`,
  );
  return out;
}

// ---------------------------------------------------------------------------

const copy = copyLocalProject('subteste');
const editor = await startEditor({ build: !dev, server: copy.server });
const browser = await launchEdge({ headed: args.includes('--headed') });
const summary: Record<string, unknown> = {
  mode: editor.mode,
  buildMs: editor.buildMs ? Math.round(editor.buildMs) : undefined,
};
let problems: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  problems = watchProblems(page);
  await page.goto(`${editor.base}?project=local/subteste&chapter=ep3`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  const opened = await waitOpened(page);
  if (!opened.ok) problems.push(`abertura com erros: ${JSON.stringify(opened.errors)}`);
  summary['loadBefore'] = machineLoad();
  // coordenadas exatas do ponteiro (`dragScreen`) para qualquer seção, mesmo com `--only`
  await armPointerLog(page);

  if (want('transform')) summary['transform'] = await transformChecks(page, problems);

  if (want('drag')) {
    const perfRuns: DragPerf[] = [];
    for (let i = 0; i < RUNS; i++) perfRuns.push(await dragPerf(page));
    const p95s = perfRuns.map((r) => r.p95).sort((a, b) => a - b);
    summary['drag'] = { runs: perfRuns, medianP95Ms: p95s[Math.floor(p95s.length / 2)] };
    for (const r of perfRuns) if (!r.moved) problems.push('o arrasto de desempenho não moveu o objeto certo');
    await page.screenshot({ path: join(outDir, 'drag-173.png') });
  }

  if (want('clicks')) {
    const clicks = await clickChecks(page);
    summary['clicks'] = { total: clicks.length, ok: clicks.filter((c) => c.ok).length, points: clicks };
    for (const c of clicks)
      if (!c.ok)
        problems.push(`clique em ${c.slide} (${c.point.x}, ${c.point.y}): esperado ${c.expected}, veio ${c.got}`);
    if (clicks.length < 20) problems.push(`só ${clicks.length} pontos de clique (meta: 20)`);
  }

  if (want('functional')) summary['functional'] = await functionalChecks(page, problems);
  if (want('groups')) summary['groups'] = await groupChecks(page, problems);
  if (want('keyboard')) summary['keyboard'] = await keyboardChecks(page, problems);
  if (want('thin')) summary['thin'] = await thinChecks(page, problems);
  await page.close();

  // Android emulado (paisagem de celular, toque): outra janela, o mesmo servidor e a mesma cópia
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
    const openedPhone = await waitOpened(mobile);
    if (!openedPhone.ok) problems.push(`toque: abertura com erros: ${JSON.stringify(openedPhone.errors)}`);
    summary['touch'] = await touchChecks(mobile, problems);
    // mesmo filtro de ruído de outras tarefas do fim (sem prefixo)
    problems.push(...mobileProblems);
    await phone.close();
  }
  summary['loadAfter'] = machineLoad();
} finally {
  // 404 de arquivos que a PERSISTÊNCIA (E02, em andamento em paralelo) procura e ainda não existem
  // no projeto copiado: ruído de outra tarefa, registrado à parte (o mesmo número de linhas de console)
  const others = problems.filter((p) => /^HTTP 404 .*\/__vnbobo\/[^ ]*\/fs\//.test(p));
  let consoleNoise = others.length;
  problems = problems.filter((p) => {
    if (others.includes(p)) return false;
    if (consoleNoise > 0 && /^console: Failed to load resource: .*404/.test(p)) {
      consoleNoise--;
      return false;
    }
    return true;
  });
  summary['othersNoise'] = others;
  summary['problems'] = problems;
  const summaryFile = ONLY ? `summary-${[...ONLY].join('-')}.json` : 'summary.json';
  writeFileSync(join(outDir, summaryFile), JSON.stringify(summary, null, 2));
  await browser.close();
  await editor.close();
  copy.cleanup();
}
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`[E05] ${problems.length} problema(s):\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('[E05] cenário verde.');
