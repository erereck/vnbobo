/**
 * MAPA DO JOGO (PLANO_F6 L09) no MICROSOFT EDGE instalado, BUILD DE PRODUÇÃO, pelos RÓTULOS visíveis (regra 13):
 *
 * - (e) PESO: dois builds de produção do MESMO repositório — com o mapa e com `map.view.tsx`/`map.commands.ts`
 *   trocados por listas vazias (o "antes"): o JS PRINCIPAL (entrada + importações estáticas, pelo manifesto do Vite)
 *   cresce ≤ 1 % e o bloco PREGUIÇOSO do mapa (`MapView` + `@xyflow/react` + o resto só dele) ≤ 120 KB gzip; o
 *   Worker do mapa à parte; 0 texto interno no JS;
 * - fixture SINTÉTICA `logic` (sempre): Exibir › Mapa do Jogo, (g) teclado — Tab entra no mapa, setas andam entre
 *   blocos ligados, Enter vai ao slide —, (h) Pesquisar comandos "mapa"/"fluxograma" → Mapa do Jogo entre os 3; o mapa
 *   é SÓ VISÃO (achados do verificador): Delete/Backspace/Ctrl+X/D/M/V/F2 com o foco no mapa, Tab depois de clicar no
 *   palco e Delete no fundo = o mesmo documento; Exibir › Ampliar mexe no mapa; a 2ª abertura na sessão fica pronta e,
 *   depois de editar no Normal (ou de abrir e voltar logo), o Verificar e o mapa são do documento atual;
 * - os 3 JOGOS (cópias de `local/projects`, se existir), cada um em ≥ 3 aberturas FRIAS (contexto novo = sem cache):
 *   (a) clique em Mapa do Jogo → 1º desenho, medido DENTRO da página (`view.ext.map.firstDrawMs`), mediana de 3, carga
 *   registrada (SUB ≤ 1,5 s; Salve e JANTAR ≤ 0,8 s; o SUB também com a CPU 4× — registrado), ≤ 320 blocos;
 *   (f) 2 aberturas = as MESMAS posições e 0 caixas sobrepostas (as posições do `@xyflow/react` no DOM); (c) clicar num
 *   bloco → o slide ativo na faixa e no palco (por baixo do mapa) ≤ 100 ms (5 blocos, máximo); (d) os selos de achados
 *   (todos os blocos desenhados, "Ajustar à janela") = as contagens do painel Verificar, código a código, e o que se VÊ
 *   (longe: a cor do achado mais grave; perto: os selos ✖ ▲ ⓘ de cada bloco, numa janela do tamanho do mapa) = a conta
 *   pelos achados do painel; (b) só no SUB: arrastar e ampliar/reduzir com o mouse na vista de abertura E com o jogo
 *   inteiro à vista ("Ajustar à janela") — CPU da thread principal por quadro pelo trace do Edge (p95 ≤ 20 ms), com o
 *   intervalo entre quadros e um laço de controle ao lado.
 *
 * 0 erro de console/página/HTTP. Uso: `node packages/editor/e2e/L09-map.ts [--headed] [--games subteste,salve,jantar]
 * [--runs 3] [--skip-weight]` — resumo e prints em `local/.cache/editor/L09/`.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Browser, Page } from 'playwright-core';
import { build, preview, type Plugin, type UserConfig } from 'vite';
import { overlaps } from '../src/map/model.ts';
import { editorConfig } from '../vite.config.ts';
import { machineLoad, median, OPTIONAL_404, p95, round1, st } from './E14-lib.ts';
import {
  EDITOR_DIR,
  FOREGROUND_ARGS,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const argOf = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const RUNS = Math.max(3, Number(argOf('--runs') ?? 3));
const LOCAL = join(REPO_ROOT, 'local', 'projects');
const GAMES = (argOf('--games') ?? 'subteste,salve,jantar')
  .split(',')
  .filter((g) => existsSync(join(LOCAL, g, 'project.json')));
const outDir = outDirFor('L09');
const summary: Record<string, unknown> = { at: new Date().toISOString(), runs: RUNS, games: GAMES };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): void => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
};
const save = (): void => writeFileSync(join(outDir, 'summary.json'), JSON.stringify({ ...summary, problems }, null, 2));

/** Limites do critério (a) por jogo (ms). */
const FIRST_DRAW_LIMIT: Record<string, number> = { subteste: 1500, salve: 800, jantar: 800 };

// --- builds (com o mapa × sem o mapa) ----------------------------------------------------------------------
const projRoot = mkdtempSync(join(tmpdir(), 'vnbobo-l09-projects-'));
for (const id of GAMES) {
  const dst = join(projRoot, id);
  mkdirSync(dst);
  for (const name of readdirSync(join(LOCAL, id)))
    if (name !== 'assets') cpSync(join(LOCAL, id, name), join(dst, name), { recursive: true });
}
const serverOpts = { roots: { local: projRoot }, assetRoots: { local: LOCAL } };

/** Troca os 2 arquivos de entrada do mapa por listas vazias: o editor "antes da L09" (a faixa mantém o planejado). */
const withoutMap: Plugin = {
  name: 'l09-sem-mapa',
  enforce: 'pre',
  load(id) {
    const p = id.replace(/\\/g, '/').split('?')[0] as string;
    if (p.endsWith('/src/map/map.view.tsx')) return 'export const VIEW_MODES = [];';
    if (p.endsWith('/src/commands-ui/map.commands.ts')) return 'export const COMMANDS = [];';
    return null;
  },
};

function configFor(outDirBuild: string, stub: boolean): UserConfig {
  const base = editorConfig({ server: serverOpts, outDir: outDirBuild });
  return {
    ...base,
    plugins: [...(stub ? [withoutMap] : []), ...(base.plugins ?? [])],
    build: { ...base.build, manifest: true, sourcemap: false },
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
  } as UserConfig;
}

interface ManifestChunk {
  file: string;
  src?: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
}
type Manifest = Record<string, ManifestChunk>;

const gz = (path: string): number => gzipSync(readFileSync(path), { level: 9 }).length;

/** Arquivos (JS) alcançáveis por importação ESTÁTICA a partir das chaves dadas. */
function staticClosure(m: Manifest, keys: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const stack = [...keys];
  while (stack.length) {
    const k = stack.pop() as string;
    if (seen.has(k) || !m[k]) continue;
    seen.add(k);
    for (const i of m[k]?.imports ?? []) stack.push(i);
  }
  return seen;
}

interface Weight {
  mainFiles: string[];
  mainBytes: number;
  mainGzip: number;
  buildMs: number;
  map?: {
    js: string[];
    jsGzip: number;
    jsBytes: number;
    css: string[];
    cssGzip: number;
    worker: string[];
    workerGzip: number;
  };
}

async function measureBuild(dir: string, stub: boolean): Promise<Weight> {
  const t0 = performance.now();
  await build(configFor(dir, stub));
  const buildMs = performance.now() - t0;
  const m = JSON.parse(readFileSync(join(dir, '.vite', 'manifest.json'), 'utf8')) as Manifest;
  const entry = Object.keys(m).filter((k) => m[k]?.isEntry);
  const main = staticClosure(m, entry);
  const files = [...main].map((k) => m[k]?.file as string).filter((f) => f.endsWith('.js'));
  const w: Weight = {
    mainFiles: files.sort(),
    mainBytes: files.reduce((a, f) => a + statSync(join(dir, f)).size, 0),
    mainGzip: files.reduce((a, f) => a + gz(join(dir, f)), 0),
    buildMs: Math.round(buildMs),
  };
  if (!stub) {
    const lazyKeys = Object.keys(m).filter((k) => /src\/map\/(MapView\.tsx|run\.ts)$/.test(k));
    const lazy = [...staticClosure(m, lazyKeys)].filter((k) => !main.has(k));
    const js = lazy.map((k) => m[k]?.file as string).filter((f) => f.endsWith('.js'));
    const css = [...new Set(lazy.flatMap((k) => m[k]?.css ?? []))];
    const assets = existsSync(join(dir, 'assets')) ? readdirSync(join(dir, 'assets')) : [];
    const worker = assets.filter((f) => /^map\.worker-.*\.js$/.test(f)).map((f) => `assets/${f}`);
    w.map = {
      js: js.sort(),
      jsBytes: js.reduce((a, f) => a + statSync(join(dir, f)).size, 0),
      jsGzip: js.reduce((a, f) => a + gz(join(dir, f)), 0),
      css,
      cssGzip: css.reduce((a, f) => a + gz(join(dir, f)), 0),
      worker,
      workerGzip: worker.reduce((a, f) => a + gz(join(dir, f)), 0),
    };
  }
  return w;
}

const outBefore = mkdtempSync(join(tmpdir(), 'vnbobo-l09-antes-'));
const outAfter = mkdtempSync(join(tmpdir(), 'vnbobo-l09-depois-'));
let browser: Browser | null = null;
let server: Awaited<ReturnType<typeof preview>> | null = null;

// --- ajudantes na página ---------------------------------------------------------------------------------
interface MapState {
  status: string;
  firstDrawMs: number | null;
  selected: string | null;
  opened: string | null;
  stats: { sent: number; batches: number; worker: boolean; ms: number; sendMs: number } | null;
  ms: { sections: number; graph: number; layout: number } | null;
  nodes: number;
  edges: number;
  sideEdges: number;
  slides: number;
}
const mapState = (page: Page): Promise<MapState> =>
  st<MapState>(
    page,
    `(s) => { const m = s.view.ext.map; const r = m && m.result; return { status: m ? m.status : 'none',
      firstDrawMs: m ? m.firstDrawMs : null, selected: m ? m.selected : null, opened: m ? m.opened : null,
      stats: m ? m.stats : null, ms: r ? r.ms : null, nodes: r ? r.ids.length : 0, edges: r ? r.graph.edges.length : 0,
      sideEdges: r ? r.graph.sideEdges.length : 0, slides: r ? r.slides : 0 }; }`,
  );

const ribbonButton = (page: Page, name: string) =>
  page.locator('[data-testid="ribbon"] [role="toolbar"]').getByRole('button', { name, exact: true });

/**
 * A faixa de aviso do arquivo (exemplo somente leitura, projeto em migração…) flutua no alto da área principal, por
 * cima do palco — e do mapa: o usuário a fecha com OK, o roteiro também.
 */
async function dismissBanner(page: Page): Promise<void> {
  // projeto com scripts recebido (a fixture `logic` tem um): a pergunta de confiança da L10 — o mapa não roda
  // script nenhum, a resposta é a que não executa nada
  const trust = page.locator('[role="dialog"], [role="alertdialog"]').filter({ hasText: 'Este projeto tem scripts' });
  if (
    await trust
      .waitFor({ state: 'visible', timeout: 4000 })
      .then(() => true)
      .catch(() => false)
  )
    await trust.getByRole('button', { name: /Não confiar/ }).click();
  const banner = page.getByTestId('file-banner');
  if (await banner.isVisible().catch(() => false))
    await banner
      .getByRole('button', { name: 'OK', exact: true })
      .click()
      .catch(() => undefined);
}

async function openRibbon(page: Page, tab: string): Promise<void> {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(120);
}

/** Exibir › Mapa do Jogo e espera o 1º desenho (`data-map-ready`). Devolve o tempo DENTRO da página e o de fora. */
async function openMap(page: Page): Promise<{ firstDrawMs: number; wallMs: number }> {
  await openRibbon(page, 'Exibir');
  const t0 = Date.now();
  await ribbonButton(page, 'Mapa do Jogo').click();
  await page.waitForSelector('[data-map-ready="1"]', { timeout: 120_000 });
  const wallMs = Date.now() - t0;
  await page.waitForFunction(
    () => {
      const m = (
        window as unknown as {
          __vnboboEditor: {
            store: { getState(): { view: { ext: Record<string, { firstDrawMs: number | null } | undefined> } } };
          };
        }
      ).__vnboboEditor.store.getState().view.ext['map'];
      return !!m && m.firstDrawMs !== null;
    },
    null,
    { timeout: 30_000 },
  );
  const m = await mapState(page);
  return { firstDrawMs: m.firstDrawMs as number, wallMs };
}

/** Posições (px do mapa) e tamanhos de TODOS os blocos desenhados (o `translate` do `@xyflow/react`). */
const drawnBoxes = (page: Page): Promise<{ id: string; x: number; y: number; w: number; h: number }[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.react-flow__node')].map((el) => {
      const m = /translate\(\s*([-\d.]+)px\s*,\s*([-\d.]+)px\s*\)/.exec(el.style.transform);
      return {
        id: el.getAttribute('data-id') ?? '',
        x: m ? Number(m[1]) : NaN,
        y: m ? Number(m[2]) : NaN,
        w: el.offsetWidth,
        h: el.offsetHeight,
      };
    }),
  );

const layoutJson = (page: Page): Promise<string> =>
  st<string>(page, '(s) => JSON.stringify(s.view.ext.map.result.layout.pos)');

/** "Ajustar à janela" e espera todos os blocos do resultado no DOM. */
async function fitAll(page: Page): Promise<number> {
  await page.getByRole('toolbar', { name: 'Mapa do Jogo' }).getByRole('button', { name: 'Ajustar à janela' }).click();
  const want = (await mapState(page)).nodes;
  await page.waitForFunction((n) => document.querySelectorAll('.react-flow__node').length >= n, want, {
    timeout: 30_000,
  });
  await page.waitForTimeout(250);
  return want;
}

interface TraceEvent {
  readonly name?: string;
  readonly tts?: number;
}
/** CPU da thread principal entre marcas de quadro consecutivas (Δ`tts`, µs → ms) — o molde do L05. */
function cpuPerFrame(events: readonly TraceEvent[], prefix: string): number[] {
  const marks = events
    .filter((e) => typeof e.name === 'string' && e.name.startsWith(prefix) && typeof e.tts === 'number')
    .map((e) => ({ i: Number(e.name!.slice(prefix.length)), tts: e.tts! }))
    .sort((a, b) => a.i - b.i);
  const out: number[] = [];
  for (let k = 1; k < marks.length; k++)
    if (marks[k]!.i === marks[k - 1]!.i + 1) out.push((marks[k]!.tts - marks[k - 1]!.tts) / 1000);
  return out;
}

/** Um ponto do FUNDO do mapa (sem bloco), para arrastar. */
async function panePoint(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const flow = document.querySelector('[data-testid="map-flow"]') as HTMLElement;
    const r = flow.getBoundingClientRect();
    for (let fy = 0.3; fy < 0.95; fy += 0.05)
      for (let fx = 0.2; fx < 0.75; fx += 0.05) {
        const x = r.left + r.width * fx;
        const y = r.top + r.height * fy;
        const el = document.elementFromPoint(x, y);
        if (el && el.classList.contains('react-flow__pane')) return { x, y };
      }
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
}

/** (b) arrastar e ampliar/reduzir com o mouse (SUB): CPU por quadro (trace) + intervalo + laço de controle. */
async function dragZoom(page: Page): Promise<Record<string, unknown>> {
  const b = page.context().browser();
  if (b) await b.startTracing(page, { categories: ['devtools.timeline', 'blink.user_timing'] }).catch(() => undefined);
  // laço de controle (os mesmos quadros sem mexer) e depois o laço da interação
  const control = await page.evaluate(async () => {
    const out: number[] = [];
    let prev = performance.now();
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      performance.mark(`l09-control-${i}`);
      const now = performance.now();
      out.push(now - prev);
      prev = now;
    }
    return out.slice(3);
  });
  await page.evaluate(() => {
    const w = window as unknown as { __l09: { run: boolean; intervals: number[]; i: number } };
    w.__l09 = { run: true, intervals: [], i: 0 };
    let prev = performance.now();
    const tick = (): void => {
      if (!w.__l09.run) return;
      performance.mark(`l09-move-${w.__l09.i++}`);
      const now = performance.now();
      w.__l09.intervals.push(now - prev);
      prev = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const p = await panePoint(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  // arrastar: ida e volta, 2 vezes (~2 s)
  for (let rep = 0; rep < 2; rep++) {
    await page.mouse.move(p.x - 400, p.y - 250, { steps: 30 });
    await page.mouse.move(p.x, p.y, { steps: 30 });
  }
  await page.mouse.up();
  // rodinha: reduzir e ampliar (o zoom do d3 no `@xyflow/react`)
  for (let k = 0; k < 12; k++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(30);
  }
  for (let k = 0; k < 12; k++) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(200);
  const moved = await page.evaluate(() => {
    const w = window as unknown as { __l09: { run: boolean; intervals: number[]; i: number } };
    w.__l09.run = false;
    return w.__l09.intervals.slice(3);
  });
  let cpu: number[] = [];
  let cpuControl: number[] = [];
  if (b) {
    try {
      const buf = await b.stopTracing();
      const events = (JSON.parse(buf.toString('utf8')) as { traceEvents?: TraceEvent[] }).traceEvents ?? [];
      cpu = cpuPerFrame(events, 'l09-move-').slice(3);
      cpuControl = cpuPerFrame(events, 'l09-control-').slice(3);
    } catch {
      // sem trace: só os intervalos
    }
  }
  return {
    frames: moved.length,
    cpuP95: cpu.length ? round1(p95(cpu)) : null,
    cpuMedian: cpu.length ? round1(median(cpu)) : null,
    cpuMax: cpu.length ? round1(Math.max(...cpu)) : null,
    cpuOver20: cpu.filter((x) => x > 20).length,
    cpuControlP95: cpuControl.length ? round1(p95(cpuControl)) : null,
    intervalP95: round1(p95(moved)),
    intervalMedian: round1(median(moved)),
    controlIntervalP95: round1(p95(control)),
  };
}

/**
 * (c) clicar num bloco → o slide ativo na FAIXA (a linha dele selecionada e à vista) e no PALCO, por baixo do mapa.
 * O palco tem "buffer duplo" (`canvas/host.ts`): o slide novo é MONTADO na hora e só aparece quando as imagens dele
 * ficam prontas (limite 1,5 s) — num slide nunca visto, o tempo de baixar/decodificar as imagens é do palco (o
 * mesmo de qualquer salto no modo Normal), não do mapa. Por isso: 1ª passada FRIA (5 blocos: faixa + palco MONTADO;
 * o "visível" registrado) e 2ª passada nos MESMOS blocos (imagens já carregadas: faixa + palco VISÍVEL). A FIGURA da
 * miniatura é registrada à parte: a faixa segura as miniaturas novas até a rolagem parar (`SCROLL_HOLD_MS`, V09).
 */
interface ClickPass {
  store: number[];
  strip: number[];
  stageMounted: number[];
  stageVisible: number[];
  picture: (number | null)[];
}
interface ClickTimes {
  targets: string[];
  cold: ClickPass;
  warm: ClickPass;
  /** O critério: fria = max(faixa, palco montado); quente = max(faixa, palco visível). */
  coldMs: number[];
  warmMs: number[];
}
async function clickOnce(page: Page, target: { id: string; x: number; y: number }, pass: ClickPass): Promise<void> {
  await page.evaluate((id) => {
    const w = window as unknown as {
      __vnboboEditor: {
        store: { getState(): { selection: { slide: string | null } }; subscribe(fn: () => void): () => void };
      };
      __l09click?: Promise<unknown>;
    };
    let t0 = 0;
    window.addEventListener('pointerdown', () => (t0 = performance.now()), { capture: true, once: true });
    w.__l09click = new Promise((done, fail) => {
      const limit = setTimeout(() => fail(new Error('tempo esgotado esperando o palco e a faixa')), 10_000);
      let storeMs = -1;
      const unsub = w.__vnboboEditor.store.subscribe(() => {
        if (t0 && storeMs < 0 && w.__vnboboEditor.store.getState().selection.slide === id)
          storeMs = performance.now() - t0;
      });
      let mounted = -1;
      let visible = -1;
      let strip = -1;
      let picture = -1;
      const tick = (): void => {
        if (!t0) return void requestAnimationFrame(tick);
        const now = performance.now() - t0;
        const stage = document.querySelector<HTMLElement>(
          `[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`,
        );
        if (mounted < 0 && stage) mounted = now;
        if (visible < 0 && stage && stage.style.opacity === '') visible = now;
        const pane = document.querySelector('[data-testid="thumbnails"]')?.getBoundingClientRect();
        const row = document.querySelector(`[data-testid="thumbnails"] [data-slide="${id}"][aria-selected="true"]`);
        const rr = row?.getBoundingClientRect();
        if (strip < 0 && pane && rr && rr.bottom > pane.top && rr.top < pane.bottom) strip = now;
        if (picture < 0 && row?.querySelector('.nv-slide')) picture = now;
        if (visible >= 0 && strip >= 0 && (picture >= 0 || now > 2000)) {
          clearTimeout(limit);
          unsub();
          done({ store: storeMs, mounted, visible, strip, picture: picture >= 0 ? picture : null });
        } else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, target.id);
  await page.mouse.click(target.x, target.y);
  const r = (await page.evaluate(() => (window as unknown as { __l09click: Promise<unknown> }).__l09click)) as {
    store: number;
    mounted: number;
    visible: number;
    strip: number;
    picture: number | null;
  };
  pass.store.push(round1(r.store));
  pass.strip.push(round1(r.strip));
  pass.stageMounted.push(round1(r.mounted));
  pass.stageVisible.push(round1(r.visible));
  pass.picture.push(r.picture === null ? null : round1(r.picture));
  await page.waitForTimeout(150);
}

async function clickTiming(page: Page, tries = 5): Promise<ClickTimes> {
  // blocos desenhados INTEIROS e à mostra (o centro não está embaixo da miniatura/legenda), diferentes do slide
  // ativo, espalhados pela lista
  const pick = (n: number) =>
    page.evaluate((n) => {
      const flow = (document.querySelector('[data-testid="map-flow"]') as HTMLElement).getBoundingClientRect();
      const cur = (
        window as unknown as { __vnboboEditor: { store: { getState(): { selection: { slide: string | null } } } } }
      ).__vnboboEditor.store.getState().selection.slide;
      const ok = [...document.querySelectorAll<HTMLElement>('.react-flow__node')].filter((el) => {
        const r = el.getBoundingClientRect();
        if (el.getAttribute('data-id') === cur) return false;
        if (
          r.left < flow.left + 10 ||
          r.right > flow.right - 10 ||
          r.top < flow.top + 10 ||
          r.bottom > flow.bottom - 10
        )
          return false;
        return (
          document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.react-flow__node') === el
        );
      });
      const picked: { id: string; x: number; y: number }[] = [];
      const take = Math.min(n, ok.length);
      for (let j = 0; j < take; j++) {
        const el = ok[Math.floor((j * ok.length) / take)] as HTMLElement;
        const r = el.getBoundingClientRect();
        picked.push({ id: el.getAttribute('data-id') as string, x: r.left + r.width / 2, y: r.top + r.height / 2 });
      }
      return picked;
    }, n);
  // "Reduzir" (pela barra do mapa) até caber a quantidade de blocos, no máximo 6 vezes (80 % → ~27 %)
  const zoomOut = page.getByRole('toolbar', { name: 'Mapa do Jogo' }).getByRole('button', { name: 'Reduzir' });
  let targets = await pick(tries);
  for (let i = 0; i < 6 && targets.length < tries; i++) {
    await zoomOut.click();
    await page.waitForTimeout(300);
    targets = await pick(tries);
  }
  const pass = (): ClickPass => ({ store: [], strip: [], stageMounted: [], stageVisible: [], picture: [] });
  const out: ClickTimes = { targets: targets.map((t) => t.id), cold: pass(), warm: pass(), coldMs: [], warmMs: [] };
  for (const t of targets) await clickOnce(page, t, out.cold);
  for (const t of targets) await clickOnce(page, t, out.warm);
  out.coldMs = out.cold.strip.map((x, i) => Math.max(x, out.cold.stageMounted[i] as number));
  out.warmMs = out.warm.strip.map((x, i) => Math.max(x, out.warm.stageVisible[i] as number));
  return out;
}

/** (d) selos de achados no mapa (todos os blocos) × o painel Verificar, código a código. */
async function findingsVsPanel(page: Page): Promise<Record<string, unknown>> {
  // os achados chegam sozinhos (o mapa roda o Verificar sem abrir o painel)
  await page.waitForFunction(
    () => {
      const v = (
        window as unknown as {
          __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { status: string } | undefined> } } } };
        }
      ).__vnboboEditor.store.getState().view.ext['verify'];
      return v?.status === 'done';
    },
    null,
    { timeout: 120_000 },
  );
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-map-node]')].every((el) => el.getAttribute('data-finding-codes') !== ''),
    null,
    { timeout: 30_000 },
  );
  const drawn = await fitAll(page);
  const map = await page.evaluate(() => {
    const sum: Record<string, number> = {};
    const els = [...document.querySelectorAll('[data-map-node]')];
    let withFindings = 0;
    for (const el of els) {
      const codes = JSON.parse(el.getAttribute('data-finding-codes') || '{}') as Record<string, number>;
      if (Object.keys(codes).length) withFindings++;
      for (const [c, n] of Object.entries(codes)) sum[c] = (sum[c] ?? 0) + n;
    }
    return { sum, nodes: els.length, withFindings };
  });
  const unplaced = await st<Record<string, number>>(
    page,
    `(s) => { const out = {}; for (const f of s.view.ext.verify.findings) if (!f.slide) out[f.code] = (out[f.code] || 0) + 1; return out; }`,
  );
  // o painel, aberto pela faixa
  await page.getByRole('toolbar', { name: 'Mapa do Jogo' }).getByRole('button', { name: 'Voltar ao Normal' }).click();
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Verificar Jogo').click();
  await page.waitForSelector('[data-testid="verify-summary"]', { timeout: 120_000 });
  const panel = await page.evaluate(() => {
    const out: Record<string, number> = {};
    for (const g of document.querySelectorAll<HTMLElement>('[data-testid^="verify-group-"]')) {
      const code = (g.getAttribute('data-testid') as string).slice('verify-group-'.length);
      const spans = g.querySelectorAll('button span');
      out[code] = (out[code] ?? 0) + Number((spans[spans.length - 1]?.textContent ?? '0').replace(/\D/g, ''));
    }
    return out;
  });
  const total: Record<string, number> = { ...map.sum };
  for (const [c, n] of Object.entries(unplaced)) total[c] = (total[c] ?? 0) + n;
  const diff = Object.keys({ ...panel, ...total }).filter((c) => (panel[c] ?? 0) !== (total[c] ?? 0));
  return { drawn, nodesWithFindings: map.withFindings, mapByCode: map.sum, unplaced, panel, diff };
}

/** Espera o Verificar (que o mapa pede sozinho, painel fechado) terminar. */
const waitVerifyDone = (page: Page): Promise<unknown> =>
  page.waitForFunction(
    () =>
      (
        window as unknown as {
          __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { status: string } | undefined> } } } };
        }
      ).__vnboboEditor.store.getState().view.ext['verify']?.status === 'done',
    null,
    { timeout: 120_000 },
  );

/** O documento é o MESMO objeto de antes (nada mudou: o `immer` troca a referência em qualquer edição). */
const sameDoc = (page: Page): Promise<{ same: boolean; dirty: boolean; mode: string; objects: number }> =>
  page.evaluate(() => {
    const w = window as unknown as {
      __l09doc?: unknown;
      __vnboboEditor: {
        store: {
          getState(): { doc: unknown; isDirty(): boolean; view: { mode: string }; selection: { objects: unknown[] } };
        };
      };
    };
    const s = w.__vnboboEditor.store.getState();
    return { same: s.doc === w.__l09doc, dirty: s.isDirty(), mode: s.view.mode, objects: s.selection.objects.length };
  });
const keepDoc = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const w = window as unknown as { __l09doc?: unknown; __vnboboEditor: { store: { getState(): { doc: unknown } } } };
    w.__l09doc = w.__vnboboEditor.store.getState().doc;
  });

/**
 * O mapa é SÓ VISÃO (achados do verificador da L09) e reabre na mesma sessão, na fixture `logic`, com teclas e cliques
 * de verdade: clique num OBJETO do palco → Exibir › Mapa do Jogo (2ª abertura: pronto de novo) → os objetos soltam e o
 * teclado sai do palco; Exibir › Ampliar/Reduzir mexem no MAPA (o zoom do palco escondido fica); clique num bloco +
 * Delete/Backspace/Ctrl+X/D/M/V/F2 = o MESMO documento; Tab não seleciona objeto do slide escondido nem prende o foco;
 * clique no fundo + Delete = nada; no Normal o Delete volta a valer; excluir no Normal um slide com achado e reabrir =
 * o Verificar e o mapa do documento ATUAL; abrir e voltar logo, reabrir = o Verificar vem.
 */
async function viewOnly(page: Page): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = {};
  await page.getByTestId('map-view').waitFor({ state: 'detached', timeout: 10_000 });
  const obj = page.locator('[data-testid="slide-canvas"] .nv-o[data-nv-id]').first();
  const ob = (await obj.count()) ? await obj.boundingBox() : null;
  if (ob) await page.mouse.click(ob.x + ob.width / 2, ob.y + ob.height / 2);
  await page.waitForTimeout(150);
  out['stage'] = await st(page, '(s) => ({ focus: s.view.focus, objects: s.selection.objects.length })');
  const reopened = await openMap(page);
  out['reopen'] = reopened;
  check(typeof reopened.firstDrawMs === 'number', 'só visão: a 2ª abertura na sessão fica pronta', reopened);
  const calm = await st<{ focus: string; objects: number }>(
    page,
    '(s) => ({ focus: s.view.focus, objects: s.selection.objects.length })',
  );
  out['calm'] = calm;
  check(calm.focus === 'slides' && calm.objects === 0, 'só visão: abrir o mapa solta os objetos e o palco', {
    before: out['stage'],
    calm,
  });
  // Exibir › Zoom com o mapa aberto
  const vp = (): Promise<string> =>
    page.evaluate(() => document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform ?? '');
  const stageZoom = (): Promise<unknown> => st(page, '(s) => s.view.zoom');
  const zoom0 = { map: await vp(), stage: await stageZoom() };
  await ribbonButton(page, 'Ampliar').click();
  await page.waitForTimeout(350);
  const zoom1 = { map: await vp(), stage: await stageZoom() };
  await ribbonButton(page, 'Reduzir').click();
  await page.waitForTimeout(350);
  out['zoom'] = { zoom0, zoom1 };
  check(
    zoom1.map !== zoom0.map && JSON.stringify(zoom1.stage) === JSON.stringify(zoom0.stage),
    'só visão: Exibir › Ampliar mexe no mapa, não no palco escondido',
    out['zoom'],
  );
  await page.mouse.move(700, 700);
  // teclas de edição com o foco no mapa (depois de clicar num bloco)
  const ids = await st<string[]>(page, '(s) => s.view.ext.map.result.ids');
  const cur = await st<string>(page, '(s) => s.selection.slide');
  const target = ids.find((i) => i !== cur) as string;
  const block = page.locator(`.react-flow__node[data-id="${target}"]`);
  await keepDoc(page);
  const keys: Record<string, unknown> = {};
  for (const key of ['Delete', 'Backspace', 'Control+x', 'Control+d', 'Control+m', 'Control+v', 'F2']) {
    await block.click();
    await page.waitForTimeout(80);
    await page.keyboard.press(key);
    await page.waitForTimeout(200);
    const r = await sameDoc(page);
    keys[key] = r;
    check(r.same && !r.dirty && r.mode === 'map', `só visão: ${key} no mapa não mexe no documento`, r);
  }
  out['keys'] = keys;
  await block.click();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(120);
  const tab = await page.evaluate(() => ({
    active: document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName ?? null,
  }));
  const afterTab = { ...tab, ...(await sameDoc(page)) };
  out['tab'] = afterTab;
  check(
    afterTab.objects === 0 && afterTab.active !== 'map-flow',
    'só visão: Tab não pega objeto escondido nem prende o foco',
    afterTab,
  );
  const pane = await panePoint(page);
  await page.mouse.click(pane.x, pane.y);
  await page.keyboard.press('Delete');
  await page.waitForTimeout(200);
  const bg = await sameDoc(page);
  check(bg.same && !bg.dirty, 'só visão: clique no fundo + Delete não apaga nada', bg);
  // num campo de digitar (Pesquisar comandos) com o mapa aberto, Ctrl+A é do campo (não o "selecionar tudo" do Normal)
  const search = page.getByRole('combobox', { name: 'Pesquisar comandos' });
  await search.click();
  await search.fill('mapa do jogo');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('fluxo');
  const typed = await search.inputValue();
  await page.keyboard.press('Escape');
  const inField = { typed, ...(await sameDoc(page)) };
  out['typingField'] = inField;
  check(
    typed === 'fluxo' && inField.same && inField.mode === 'map',
    'só visão: Ctrl+A na Pesquisar comandos é do campo',
    inField,
  );
  await search.fill('');
  await page.keyboard.press('Escape');
  // no Normal, a guarda sai: excluir um slide COM achado e reabrir = o Verificar do documento atual
  await waitVerifyDone(page);
  const victim = await st<string | null>(
    page,
    '(s) => { const f = s.view.ext.verify.findings.find((f) => f.slide && f.level === "warning" && f.slide !== s.view.ext.map.result.ids[0]); return f ? f.slide : null; }',
  );
  await page.getByRole('toolbar', { name: 'Mapa do Jogo' }).getByRole('button', { name: 'Voltar ao Normal' }).click();
  if (victim) {
    await page.locator(`[data-testid="thumbnails"] [data-slide="${victim}"]`).click();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    const gone = await st<boolean>(page, '(s, id) => !s.doc.slides[id]', victim);
    check(gone, 'só visão: no Normal o Delete volta a valer (slide com achado excluído)', victim);
    await openMap(page);
    const current = await page
      .waitForFunction(
        () => {
          const s = (
            window as unknown as {
              __vnboboEditor: {
                store: {
                  getState(): {
                    doc: unknown;
                    view: { ext: Record<string, { status?: string; doc?: unknown } | undefined> };
                  };
                };
              };
            }
          ).__vnboboEditor.store.getState();
          return (
            s.view.ext['verify']?.status === 'done' &&
            s.view.ext['verify']?.doc === s.doc &&
            s.view.ext['map']?.doc === s.doc
          );
        },
        null,
        { timeout: 60_000 },
      )
      .then(() => true)
      .catch(() => false);
    const bar = (await page.getByRole('toolbar', { name: 'Mapa do Jogo' }).textContent()) ?? '';
    out['afterEdit'] = { victim, current, bar };
    check(
      current && !bar.includes('mudou'),
      'só visão: reabrir depois de editar = Verificar e mapa do documento atual',
      out['afterEdit'],
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
  } else check(false, 'só visão: a fixture tem um aviso com slide (para excluir)', victim);
  // abrir e voltar ao Normal logo (antes do 1º desenho), reabrir: o Verificar vem
  await page.getByRole('toolbar', { name: 'Mapa do Jogo' }).getByRole('button', { name: 'Voltar ao Normal' }).click();
  await openRibbon(page, 'Exibir');
  await ribbonButton(page, 'Mapa do Jogo').click();
  await ribbonButton(page, 'Normal').click();
  const quickMode = await st<string>(page, '(s) => s.view.mode');
  await page.waitForTimeout(150);
  await openMap(page);
  const fresh = await page
    .waitForFunction(
      () => {
        const s = (
          window as unknown as {
            __vnboboEditor: {
              store: {
                getState(): {
                  doc: unknown;
                  view: { ext: Record<string, { status?: string; doc?: unknown } | undefined> };
                };
              };
            };
          }
        ).__vnboboEditor.store.getState();
        return s.view.ext['verify']?.status === 'done' && s.view.ext['verify']?.doc === s.doc;
      },
      null,
      { timeout: 60_000 },
    )
    .then(() => true)
    .catch(() => false);
  check(fresh, 'só visão: abrir e voltar logo, reabrir = o Verificar do documento atual', quickMode);
  out['quickReopen'] = { fresh, modeRightAfter: quickMode };
  return out;
}

/** O que a conta do PAINEL dá por bloco (achados com slide + links relativos → o bloco do slide), na página. */
const expectedByNode = (page: Page): Promise<Record<string, { e: number; w: number; i: number }>> =>
  st(
    page,
    `(s) => { const v = s.view.ext.verify; const nodeOf = s.view.ext.map.result.graph.nodeOf; const out = {};
      const add = (slide, level) => { const n = slide ? nodeOf[slide] : undefined; if (n === undefined) return;
        const c = out[n] || (out[n] = { e: 0, w: 0, i: 0 }); c[level === 'error' ? 'e' : level === 'warning' ? 'w' : 'i']++; };
      for (const f of v.findings) add(f.slide, f.level); for (const l of v.loose) add(l.slide, 'info'); return out; }`,
  );

/**
 * (d) o que o usuário VÊ nos blocos = a conta pelos achados do painel:
 * - LONGE ("Ajustar à janela" num jogo grande: zoom < 28 %, os selos não cabem): a COR do bloco = o achado mais grave
 *   (`data-far-level`), em todos;
 * - PERTO: a janela do Edge do tamanho do mapa a ~43 % de zoom ("Ajustar à janela" com todos os blocos com texto) — os
 *   selos ✖ ▲ ⓘ de CADA bloco lidos no DOM.
 */
async function visibleBadges(page: Page): Promise<Record<string, unknown>> {
  await waitVerifyDone(page);
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-map-node]')].every((el) => el.getAttribute('data-finding-codes') !== ''),
    null,
    { timeout: 30_000 },
  );
  const want = await expectedByNode(page);
  const total = (await mapState(page)).nodes;
  await fitAll(page);
  const far = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-map-node]')].map((el) => ({
      id: el.closest('.react-flow__node')?.getAttribute('data-id') ?? '',
      far: el.hasAttribute('data-far'),
      level: el.getAttribute('data-far-level'),
    })),
  );
  const levelOf = (c: { e: number; w: number } | undefined): string => (c?.e ? 'error' : c?.w ? 'warning' : 'none');
  // (um jogo pequeno cabe inteiro com texto: nenhum de longe — nada a conferir aqui)
  const farBad = far.filter((b) => b.far && b.level !== levelOf(want[b.id]));
  const farCount = far.filter((b) => b.far).length;
  const layout = await st<{ width: number; height: number }>(
    page,
    '(s) => ({ width: s.view.ext.map.result.layout.width, height: s.view.ext.map.result.layout.height })',
  );
  const size = page.viewportSize() ?? { width: 1366, height: 768 };
  await page.setViewportSize({
    width: Math.ceil(layout.width * 0.5) + 460,
    height: Math.ceil(layout.height * 0.5) + 420,
  });
  await page.waitForTimeout(400);
  await fitAll(page);
  await page.waitForFunction(
    (n) =>
      document.querySelectorAll('[data-map-node]').length >= n &&
      document.querySelectorAll('[data-map-node][data-far]').length === 0,
    total,
    { timeout: 30_000 },
  );
  const near = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-map-node]')].map((el) => {
      // o selo é o `span` com SÓ "▲ 4" (o que agrupa os selos tem "▲ 4ⓘ 1")
      const read = (mark: string): number => {
        for (const s of el.querySelectorAll('span')) {
          const m = new RegExp(`^${mark} (\\d+)$`).exec((s.textContent ?? '').trim());
          if (m) return Number(m[1]);
        }
        return 0;
      };
      return {
        id: el.closest('.react-flow__node')?.getAttribute('data-id') ?? '',
        e: read('✖'),
        w: read('▲'),
        i: read('ⓘ'),
      };
    }),
  );
  const zoom = await page.evaluate(() => {
    const t = document.querySelector<HTMLElement>('.react-flow__viewport')?.style.transform ?? '';
    const i = t.indexOf('scale(');
    return i < 0 ? NaN : parseFloat(t.slice(i + 6));
  });
  await page.setViewportSize(size);
  await page.waitForTimeout(300);
  const nearBad = near.filter((b) => {
    const c = want[b.id] ?? { e: 0, w: 0, i: 0 };
    return b.e !== c.e || b.w !== c.w || b.i !== c.i;
  });
  return {
    far: { checked: far.length, far: farCount, bad: farBad.slice(0, 5), badCount: farBad.length },
    near: {
      checked: near.length,
      zoom: Math.round(zoom * 1000) / 1000,
      bad: nearBad.slice(0, 5),
      badCount: nearBad.length,
    },
    nodes: total,
    withFindings: Object.keys(want).length,
  };
}

/** (g) teclado: Tab entra no mapa; setas andam entre blocos LIGADOS; Enter vai ao slide. */
async function keyboard(page: Page): Promise<Record<string, unknown>> {
  await page.getByRole('toolbar', { name: 'Mapa do Jogo' }).getByRole('button', { name: 'Voltar ao Normal' }).focus();
  await page.keyboard.press('Tab');
  const focused = await page.evaluate(
    () => document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.tagName,
  );
  const steps: { from: string; to: string; key: string; linked: boolean; live: string }[] = [];
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp']) {
    const from = (await mapState(page)).selected as string;
    await page.keyboard.press(key);
    await page.waitForTimeout(60);
    const to = (await mapState(page)).selected as string;
    const linked = await st<boolean>(
      page,
      `(s, a) => s.view.ext.map.result.graph.edges.some((e) => (e.from === a.from && e.to === a.to) || (e.from === a.to && e.to === a.from))`,
      { from, to },
    );
    const live = (await page.getByTestId('map-live').textContent()) ?? '';
    steps.push({ from, to, key, linked, live });
  }
  const before = (await mapState(page)).selected as string;
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const after = await st<{ mode: string; slide: string | null }>(
    page,
    '(s) => ({ mode: s.view.mode, slide: s.selection.slide })',
  );
  return { focused, steps, enter: { block: before, ...after } };
}

// --- roteiro ----------------------------------------------------------------------------------------------
try {
  if (!args.includes('--skip-weight')) {
    const before = await measureBuild(outBefore, true);
    summary['weightBefore'] = { ...before, mainFiles: before.mainFiles.length };
    save();
  }
  const after = await measureBuild(outAfter, false);
  summary['weightAfter'] = { ...after, mainFiles: after.mainFiles.length };
  const before = summary['weightBefore'] as Weight | undefined;
  if (before) {
    const growth = (after.mainBytes - before.mainBytes) / before.mainBytes;
    const growthGz = (after.mainGzip - before.mainGzip) / before.mainGzip;
    summary['e_mainGrowth'] = {
      bytes: after.mainBytes - before.mainBytes,
      pct: Math.round(growth * 10000) / 100,
      gzipBytes: after.mainGzip - before.mainGzip,
      gzipPct: Math.round(growthGz * 10000) / 100,
    };
    check(growth <= 0.01 && growthGz <= 0.01, '(e) JS principal cresce ≤ 1 %', summary['e_mainGrowth']);
  }
  const lazyGz = (after.map?.jsGzip ?? 0) + (after.map?.cssGzip ?? 0);
  check(after.map !== undefined && after.map.js.length > 0, '(e) o mapa num bloco preguiçoso', after.map);
  check(lazyGz <= 120 * 1024, '(e) bloco preguiçoso do mapa ≤ 120 KB gzip', lazyGz);
  check((after.map?.worker.length ?? 0) === 1, '(e) um Worker só, o do mapa', after.map?.worker);
  const internal = scanBuild(outAfter);
  summary['internalText'] = internal;
  check(internal.length === 0, 'texto interno no JS do build', internal);
  save();

  server = await preview({
    ...configFor(outAfter, false),
    preview: { port: 0, strictPort: false, host: 'localhost' },
  });
  const addr = server.httpServer.address();
  const base = `http://localhost:${typeof addr === 'object' && addr ? addr.port : 5176}/`;
  browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });

  // --- fixture sintética: rótulos, teclado, Pesquisar comandos -----------------------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    const seen = watchProblems(page);
    await page.goto(`${base}?project=fixture/logic`);
    await waitOpened(page);
    await dismissBanner(page);
    await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
    const opened = await openMap(page);
    const m = await mapState(page);
    summary['logic'] = { ...opened, nodes: m.nodes, edges: m.edges, sideEdges: m.sideEdges, worker: m.stats?.worker };
    check(m.stats?.worker === true, 'o grafo saiu do Worker do mapa (fixture)', m.stats);
    // filtro "mostrar pausa, HUD e regras": as ligações laterais aparecem (a fixture tem HUD e Regra do Capítulo)
    const plainEdges = await page.locator('.react-flow__edge').count();
    await page.getByRole('checkbox', { name: 'Mostrar pausa, HUD e regras' }).check();
    await page.waitForTimeout(200);
    const withSide = await page.locator('.react-flow__edge').count();
    summary['logicSideEdges'] = { plainEdges, withSide };
    check(withSide > plainEdges, 'filtro: as ligações da pausa/HUD/regras aparecem', { plainEdges, withSide });
    await page.getByRole('checkbox', { name: 'Mostrar pausa, HUD e regras' }).uncheck();
    await page.screenshot({ path: join(outDir, 'logic-map.png') });
    const kb = await keyboard(page);
    summary['g_keyboard'] = kb;
    check(kb['focused'] === 'map-flow', '(g) Tab entra no mapa', kb['focused']);
    const steps = kb['steps'] as { from: string; to: string; linked: boolean; live: string; key: string }[];
    const moves = steps.filter((s) => s.from !== s.to);
    check(moves.length >= 2, '(g) as setas andam', steps);
    check(
      moves.filter((s) => s.key !== 'ArrowRight' && s.key !== 'ArrowLeft').every((s) => s.linked),
      '(g) ↑ ↓ só para blocos ligados',
      steps,
    );
    check(
      steps.every((s) => s.live.startsWith('Bloco: ')),
      '(g) a leitura do bloco',
      steps,
    );
    const enter = kb['enter'] as { block: string; mode: string; slide: string };
    check(enter.mode === 'normal' && enter.slide === enter.block, '(g) Enter vai ao slide', enter);
    // (h) Pesquisar comandos
    const searches: Record<string, string[]> = {};
    for (const q of ['mapa', 'fluxograma']) {
      const box = page.getByRole('combobox', { name: 'Pesquisar comandos' });
      await box.click();
      await box.fill(q);
      await page.waitForTimeout(300);
      const options = await page
        .getByRole('listbox', { name: 'Resultados da pesquisa' })
        .getByRole('option')
        .allTextContents();
      searches[q] = options.slice(0, 3);
      check(
        options.slice(0, 3).some((t) => t.startsWith('Mapa do Jogo')),
        `(h) "${q}" acha Mapa do Jogo entre os 3`,
        options,
      );
      await page.keyboard.press('Escape');
    }
    summary['h_search'] = searches;
    summary['viewOnly'] = await viewOnly(page);
    summary['logicProblems'] = seen.filter((p) => !OPTIONAL_404.test(p));
    check((summary['logicProblems'] as string[]).length === 0, 'erros (fixture)', summary['logicProblems']);
    await context.close();
    save();
  }

  // --- toque (`pointer: coarse`): os controles do mapa com ≥ 44 px (regra do editor) ------------------------
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, hasTouch: true });
    const page = await context.newPage();
    await page.goto(`${base}?project=fixture/logic`);
    await waitOpened(page);
    await dismissBanner(page);
    await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
    await openMap(page);
    const small = await page.evaluate(() => {
      const view = document.querySelector('[data-testid="map-view"]') as HTMLElement;
      const out: { what: string; h: number }[] = [];
      let n = 0;
      for (const el of view.querySelectorAll<HTMLElement>('button, select, .fui-Checkbox')) {
        if (el.closest('.react-flow__node, .react-flow__minimap, .react-flow__attribution')) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        n++;
        if (r.height < 44)
          out.push({
            what: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 40),
            h: Math.round(r.height),
          });
      }
      return { checked: n, small: out };
    });
    summary['touchTargets'] = small;
    check(small.checked >= 8 && small.small.length === 0, 'toque: controles do mapa ≥ 44 px', small);
    await context.close();
    save();
  }

  // --- os 3 jogos ------------------------------------------------------------------------------------------
  const games: Record<string, unknown> = {};
  summary['gamesResult'] = games;
  for (const id of GAMES) {
    const g: Record<string, unknown> = {};
    games[id] = g;
    const loadBefore = await machineLoad();
    const draws: number[] = [];
    const walls: number[] = [];
    const layouts: string[] = [];
    const seenAll: string[] = [];
    for (let r = 0; r < RUNS; r++) {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      const seen = watchProblems(page);
      await page.goto(`${base}?project=local/${id}`);
      await waitOpened(page);
      await dismissBanner(page);
      await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 120_000 });
      await page.waitForTimeout(500);
      const o = await openMap(page);
      draws.push(o.firstDrawMs);
      walls.push(o.wallMs);
      const m = await mapState(page);
      if (r === 0) {
        g['graph'] = {
          nodes: m.nodes,
          edges: m.edges,
          sideEdges: m.sideEdges,
          slides: m.slides,
          stats: m.stats,
          ms: m.ms,
        };
        check(m.nodes <= 320, `(a) ${id}: ≤ 320 blocos`, m.nodes);
        check(m.stats?.worker === true, `${id}: o grafo saiu do Worker do mapa`, m.stats);
        await page.screenshot({ path: join(outDir, `${id}-map.png`) });
      }
      layouts.push(await layoutJson(page));
      if (r === 0) {
        if (id === 'subteste') {
          g['b_dragZoom'] = await dragZoom(page);
          const dz = g['b_dragZoom'] as { cpuP95: number | null; intervalP95: number; controlIntervalP95: number };
          if (dz.cpuP95 !== null) check(dz.cpuP95 <= 20, '(b) SUB: arrastar/zoom CPU por quadro p95 ≤ 20 ms', dz);
          else
            check(dz.intervalP95 <= Math.max(20, dz.controlIntervalP95 + 2), '(b) SUB: intervalo p95 (sem trace)', dz);
        }
        g['c_click'] = await clickTiming(page);
        const c = g['c_click'] as ClickTimes;
        check(
          c.coldMs.length >= 3 && Math.max(...c.coldMs, ...c.warmMs) <= 100,
          `(c) ${id}: clicar num bloco → slide ativo na faixa e no palco ≤ 100 ms`,
          c,
        );
        // (f) 0 sobreposição pelas caixas do DOM (todos desenhados)
        await fitAll(page);
        const boxes = await drawnBoxes(page);
        const ov = overlaps(boxes);
        g['f_overlaps'] = { boxes: boxes.length, overlaps: ov.length };
        check(boxes.length === m.nodes && ov.length === 0, `(f) ${id}: 0 blocos sobrepostos`, g['f_overlaps']);
        if (id === 'subteste') {
          // (b) também com o JOGO INTEIRO à vista (achado do verificador: era aí que passava de 40 ms)
          g['b_dragZoomFit'] = await dragZoom(page);
          const dz = g['b_dragZoomFit'] as { cpuP95: number | null };
          if (dz.cpuP95 !== null)
            check(dz.cpuP95 <= 20, '(b) SUB: arrastar/zoom com "Ajustar à janela" p95 ≤ 20 ms', dz);
        }
        g['d_visible'] = await visibleBadges(page);
        const dv = g['d_visible'] as { far: { badCount: number }; near: { badCount: number; checked: number } };
        check(
          dv.far.badCount === 0 && dv.near.badCount === 0 && dv.near.checked === m.nodes,
          `(d) ${id}: o que se VÊ nos blocos (cor longe, selos perto) = a conta pelo painel`,
          dv,
        );
        g['d_findings'] = await findingsVsPanel(page);
        const d = g['d_findings'] as { diff: string[] };
        check(d.diff.length === 0, `(d) ${id}: selos = painel, código a código`, g['d_findings']);
      }
      seenAll.push(...seen.filter((p) => !OPTIONAL_404.test(p)));
      await context.close();
      save();
    }
    // CPU 4× (registrado, regra 11) — só o SUB
    if (id === 'subteste') {
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      await page.goto(`${base}?project=local/${id}`);
      await waitOpened(page);
      await dismissBanner(page);
      await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 120_000 });
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      const o = await openMap(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      g['a_cpu4x'] = o;
      await context.close();
    }
    const loadAfter = await machineLoad();
    g['a_firstDraw'] = {
      ms: draws.map(round1),
      median: round1(median(draws)),
      wallMs: walls,
      limit: FIRST_DRAW_LIMIT[id],
      loadPct: [loadBefore, loadAfter],
    };
    check(
      median(draws) <= (FIRST_DRAW_LIMIT[id] as number),
      `(a) ${id}: 1º desenho (mediana de ${RUNS})`,
      g['a_firstDraw'],
    );
    g['f_deterministic'] = layouts.every((l) => l === layouts[0]);
    check(g['f_deterministic'] === true, `(f) ${id}: ${RUNS} aberturas = as mesmas posições`);
    g['problems'] = seenAll;
    check(seenAll.length === 0, `${id}: erros de console/página/HTTP`, seenAll);
    save();
  }
} catch (e) {
  problems.push(`roteiro parou: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
} finally {
  save();
  await browser?.close().catch(() => undefined);
  await server?.close().catch(() => undefined);
  for (const d of [outBefore, outAfter, projRoot]) rmSync(d, { recursive: true, force: true });
}
console.log(JSON.stringify({ ...summary, problems }, null, 2));
console.log(problems.length ? `\nL09: ${problems.length} problema(s).` : '\nL09: tudo certo.');
process.exit(problems.length ? 1 : 0);
