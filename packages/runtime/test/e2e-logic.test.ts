// @vitest-environment node
/**
 * L02 (F6) no Microsoft Edge INSTALADO (`playwright-core`, `channel: 'msedge'`; sem Edge = pulado), com o runtime +
 * render num BUILD DE PRODUÇÃO (vite → pasta temporária; a página `test/e2e-logic/` com fonte em memória):
 * - critério (d) com TOQUES reais num Android emulado (800×360, `isMobile`, `hasTouch`) e com o MOUSE no PC: botão do
 *   HUD num slide de fala roda a ação e não avança; tocar fora dos botões do HUD avança; `hud: 'hide'` esconde sem
 *   desmontar; slide com módulo não mostra o HUD sem `hud: 'show'`; o contador do HUD muda no MESMO quadro do
 *   `setVar`; o HUD não entra no Morph; o temporizador dispara em `afterMs` ± 1 quadro no relógio de verdade;
 * - critério (g) (MEDIDA, opt-in `VNBOBO_E2E_L02_PERF=1`): num slide com 200 regras e 50 temporizadores, o tempo de
 *   avaliar depois de um `setVar` (p95); a troca de slide com HUD de 20 objetos × sem HUD em pares intercalados
 *   (mediana das razões e p95 absoluto) — CPU 1× e 4× (com o laço de CONTROLE, regra da W9).
 * Projetos SINTÉTICOS. Roda no projeto `runtime-e2e`.
 */
import { appendFileSync, createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';
import type { Chapter, Project, Slide } from '@vnbobo/format';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { androidContext, launchEdge, watchPage, type PageLog } from '../../player/test/support/edge.ts';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import type { BootConfig } from './e2e-logic/main.ts';

const HARNESS = resolve(import.meta.dirname, 'e2e-logic');
/** A fixture SINTÉTICA `logic` (L00), servida CRUA em `/fixture/logic/` (a fonte de verdade a lê e valida). */
const LOGIC_DIR = resolve(import.meta.dirname, '..', '..', 'format', 'fixtures', 'logic');
const PERF = process.env['VNBOBO_E2E_L02_PERF'] === '1';
/** Arquivo para anexar as medidas (o Vitest esconde a saída dos testes que passam). */
const PERF_OUT = process.env['VNBOBO_E2E_L02_OUT'];
const record = (label: string, value: unknown): void => {
  const line = `${label} ${JSON.stringify(value)}`;
  console.log(line);
  if (PERF_OUT)
    appendFileSync(
      PERF_OUT,
      `${new Date().toISOString()} ${line}
`,
    );
};

let browser: Browser | null = null;
let server: Server | null = null;
let base = '';
let out = '';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  out = mkdtempSync(join(tmpdir(), 'vnbobo-l02-'));
  const { build } = await import('vite');
  const prev = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production';
  try {
    await build({
      root: HARNESS,
      configFile: false,
      base: './',
      mode: 'production',
      logLevel: 'warn',
      build: { outDir: out, emptyOutDir: true, target: 'es2022', sourcemap: false },
    });
  } finally {
    if (prev === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = prev;
  }
  server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)).replace(/^[\\/]+/, '');
    const fixture = /^fixture[\\/]logic[\\/]/.exec(path);
    const root = fixture ? LOGIC_DIR : out;
    const file = join(root, fixture ? path.slice(fixture[0].length) : path || 'index.html');
    if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    // isolamento de origem: `performance.now()` com 5 µs (sem ele o Chromium arredonda para 100 µs — as medidas
    // de (g) são de décimos de ms)
    res.writeHead(200, {
      'content-type': MIME[extname(file)] ?? 'application/octet-stream',
      'cross-origin-opener-policy': 'same-origin',
      'cross-origin-embedder-policy': 'require-corp',
    });
    createReadStream(file).pipe(res);
  });
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/`;
}, 180_000);

afterAll(async () => {
  // O Edge desta máquina leva 60–80 s para FECHAR (medido em 19/10 num script à parte: abrir 1,2 s, fechar o contexto
  // 0,4 s, `browser.close()` 60,5–81,8 s): espera no máximo 15 s — o processo termina sozinho depois.
  await Promise.race([browser?.close(), new Promise((r) => setTimeout(r, 15_000))]);
  server?.closeAllConnections();
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  if (out) rmSync(out, { recursive: true, force: true });
}, 60_000);

// ---------------------------------------------------------------------------
// Projetos sintéticos
// ---------------------------------------------------------------------------

const MINIMAL = project as unknown as Project;

const shape = (id: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) =>
  ({
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#336699' },
    ...extra,
  }) as Slide['objects'][number];

const slide = (id: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  hidden: false,
  background: { type: 'solid', color: '#202830' },
  objects: [],
  advance: { onClick: false },
  ...extra,
});

function projectOf(slides: Slide[], chapter: Partial<Chapter> = {}, extraVars: Project['variables'] = []): Project {
  const p = JSON.parse(JSON.stringify(MINIMAL)) as Project;
  p.id = 'l02';
  p.start = slides[0]?.id ?? 'demo.s1';
  p.variables = [
    ...p.variables,
    { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
    { name: 'T', type: 'number', initial: 0, scope: 'series' },
    ...extraVars,
  ];
  p.chapters = [
    {
      id: 'demo',
      title: 'Demo',
      start: p.start,
      sections: [
        {
          id: 'main',
          title: 'Principal',
          file: 'chapters/demo/main.json',
          slides: slides.map((s) => s.id),
          hidden: slides.filter((s) => s.hidden).map((s) => s.id),
        },
      ],
      ...chapter,
    },
  ];
  return p;
}

/** HUD: contador `{Placar}`, botão "+1" (≥ 44 px no 800×360) e painel decorativo SEM ação embaixo. */
function hudSlide(extraObjects = 0): Slide {
  return slide('demo.s9', {
    hidden: true,
    kind: 'system',
    objects: [
      {
        id: 'demo.s9/1',
        name: 'Contador',
        kind: 'control',
        x: 640,
        y: 10,
        w: 120,
        h: 50,
        control: { type: 'label', text: '{Placar}', style: { font: 'Arimo', size: 28, color: '#FFFFFF' } },
      } as Slide['objects'][number],
      shape('demo.s9/2', 800, 0, 150, 90, { on: { click: [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }] } }),
      shape('demo.s9/3', 0, 420, 960, 120, { fill: { type: 'solid', color: '#00000080' } }),
      ...Array.from({ length: extraObjects }, (_, i) =>
        shape(`demo.s9/${10 + i}`, 20 + (i % 10) * 60, 100 + Math.floor(i / 10) * 40, 50, 30),
      ),
    ],
  });
}

function hudGame(): BootConfig {
  const dialogue = (id: string): Slide =>
    slide(id, { kind: 'dialogue', advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] } });
  const slides = [
    dialogue('demo.s1'),
    dialogue('demo.s2'),
    slide('demo.s3', { hud: 'hide' }),
    slide('demo.s4', { module: { module: 'nada', onWin: [], onLose: [] } }),
    slide('demo.s5', { module: { module: 'nada', onWin: [], onLose: [] }, hud: 'show' }),
    slide('demo.s6', { objects: [shape('demo.s6/1', 100, 200, 120, 80)] }),
    slide('demo.s7', {
      objects: [shape('demo.s6/1', 600, 200, 120, 80)],
      transition: { type: 'morph', ms: 500, msSource: 'explicit' },
    }),
    hudSlide(),
  ];
  // "Dica" do HUD só com "Ao passar o mouse" (+100): o mouse e o toque disparam; clicar nela não avança a fala
  slides[slides.length - 1]?.objects.push(
    shape('demo.s9/4', 300, 0, 150, 90, { on: { hover: [{ do: 'setVar', name: 'Placar', op: 'add', value: '100' }] } }),
  );
  return { project: projectOf(slides, { hud: { slide: 'demo.s9' } }), slides, skipTransitions: false };
}

// ---------------------------------------------------------------------------
// Apoio
// ---------------------------------------------------------------------------

async function open(ctx: BrowserContext): Promise<{ page: Page; log: PageLog }> {
  const page = await ctx.newPage();
  const log = watchPage(page);
  await page.goto(base);
  await page.waitForFunction(() => window.__l02 !== undefined, undefined, { timeout: 30_000 });
  return { page, log };
}

// o projeto vai como TEXTO (o tipo do `evaluate` do Playwright não aguenta o `Project` inteiro — TS2589)
const boot = (page: Page, cfg: BootConfig) =>
  page.evaluate((json) => window.__l02.boot(JSON.parse(json) as BootConfig), JSON.stringify(cfg));
const slideId = (page: Page) => page.evaluate(() => window.__l02.game().slide?.id ?? null);
const vars = (page: Page) => page.evaluate(() => ({ ...window.__l02.game().state.vars }));

async function waitSlide(page: Page, id: string): Promise<void> {
  await page.waitForFunction((s) => window.__l02.game().slide?.id === s, id, { timeout: 15_000, polling: 16 });
}

async function tapAt(page: Page, p: { x: number; y: number }, touch: boolean): Promise<void> {
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

/** W16: dois quadros da página depois do toque — o jogo já passou por um `processInput` com ele (asserções do "NÃO"). */
const afterFrames = (page: Page): Promise<unknown> =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/**
 * W16 (tarefa C, item 1): espera o jogo CONTAR o toque (o `Placar` chegar a `want`, até 2 s) em vez de um prazo fixo.
 * O jogo conta o toque no quadro seguinte (`processInput`), e o portão GLOBAL roda dezenas de Edge e workers ao mesmo
 * tempo: um quadro atrasado passava do prazo e parecia "o 1º toque que não chega" (~1 de 7 no portão da W13). Antes:
 * `waitForTimeout(150)` e ler o Placar. Um toque PERDIDO de verdade nunca conta: a falha diz se ele chegou à janela e
 * ao alvo e quantos quadros a página pintou (`__l02.inputs()`).
 */
async function waitPlacar(page: Page, want: number, what: string): Promise<void> {
  try {
    await page.waitForFunction((n) => window.__l02.game().state.vars['Placar'] === n, want, {
      timeout: 2_000,
      polling: 16,
    });
  } catch {
    const seen = await page.evaluate(() => ({
      placar: window.__l02.game().state.vars['Placar'],
      slide: window.__l02.game().slide?.id ?? null,
      inputs: window.__l02.inputs(),
    }));
    throw new Error(`${what}: o Placar não chegou a ${want} em 2 s — ${JSON.stringify(seen)}`);
  }
}

/** O roteiro do critério (d), com toque (Android) ou mouse (PC). */
async function hudScript(page: Page, touch: boolean): Promise<void> {
  await boot(page, hudGame());
  await waitSlide(page, 'demo.s1');
  await page.waitForTimeout(100);
  const button = await page.evaluate(() => window.__l02.point('demo.s9/2'));
  const panel = await page.evaluate(() => window.__l02.point('demo.s9/3'));
  expect(button && panel).toBeTruthy();
  // (1) botão do HUD num slide de fala: roda a ação e NÃO avança
  await tapAt(page, button as { x: number; y: number }, touch);
  await waitPlacar(page, 1, '(1) 1º toque no botão do HUD');
  await page.waitForTimeout(150);
  expect((await vars(page))['Placar']).toBe(1);
  expect(await slideId(page)).toBe('demo.s1');
  // (2) no painel do HUD SEM ação: o toque passa ao slide = "qualquer lugar" → avança
  await tapAt(page, panel as { x: number; y: number }, touch);
  await waitSlide(page, 'demo.s2');
  // (3) o contador muda no MESMO quadro do `setVar` (antes do próximo quadro do navegador)
  const same = await page.evaluate(() => {
    const g = window.__l02.game();
    g.setVar('Placar', 42);
    return window.__l02.host()?.querySelector('[data-nv-id="demo.s9/1"]')?.textContent ?? null;
  });
  expect(same).toBe('42');
  // (4) `hud: 'hide'` esconde SEM desmontar; módulo sem `show` = oculto; com `show` = visível
  const hud = await page.evaluate(async () => {
    const h = window.__l02.host()?.querySelector<HTMLElement>('[data-nv-slide="demo.s9"]');
    if (!h) return null;
    h.dataset['marca'] = 'x';
    const vis = (): string => h.style.visibility;
    const out: string[] = [];
    for (const id of ['demo.s3', 'demo.s4', 'demo.s5', 'demo.s1']) {
      await window.__l02.game().goto(id);
      out.push(`${id}:${vis()}:${h.isConnected}:${h.dataset['marca'] ?? ''}`);
    }
    return out;
  });
  expect(hud).toEqual(['demo.s3:hidden:true:x', 'demo.s4:hidden:true:x', 'demo.s5::true:x', 'demo.s1::true:x']);
  // (5) objeto do HUD só com "Ao passar o mouse" (correção final da L02): o MOUSE chegando nele dispara o hover (o
  // toque, ao tocar); o clique/toque nele é do HUD — NÃO avança a fala de baixo
  const dica = (await page.evaluate(() => window.__l02.point('demo.s9/4'))) as { x: number; y: number };
  expect(dica).toBeTruthy();
  const before = (await vars(page))['Placar'] as number;
  if (touch) await page.touchscreen.tap(dica.x, dica.y);
  else await page.mouse.move(dica.x, dica.y);
  await page.waitForFunction((n) => window.__l02.game().state.vars['Placar'] === n, before + 100, {
    timeout: 5_000,
    polling: 16,
  });
  await tapAt(page, dica, touch);
  // o toque de novo é um hover novo (espera o quadro que o conta — W16); o mouse parado na Dica não repete o hover
  if (touch) await waitPlacar(page, before + 200, '(5) 2º toque na Dica');
  else await afterFrames(page);
  await page.waitForTimeout(300);
  expect(await slideId(page)).toBe('demo.s1');
  expect((await vars(page))['Placar']).toBe(before + (touch ? 200 : 100));
}

describe('L02 no Edge (build de produção)', () => {
  it('(d) Android 800×360 com toques reais: HUD — botão, "qualquer lugar", contador, `hide`, módulo', async (ctx) => {
    if (!browser) return ctx.skip();
    const c = await androidContext(browser);
    const { page, log } = await open(c);
    await hudScript(page, true);
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((m) => m.type === 'error')).toEqual([]);
    await c.close();
  }, 120_000);

  it('(d) PC com mouse: o mesmo roteiro', async (ctx) => {
    if (!browser) return ctx.skip();
    const c = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const { page, log } = await open(c);
    await hudScript(page, false);
    expect(log.pageErrors).toEqual([]);
    await c.close();
  }, 120_000);

  it('(d) o HUD não entra no Morph (a raiz e os objetos dele não mexem durante a transição)', async (ctx) => {
    if (!browser) return ctx.skip();
    const c = await androidContext(browser);
    const { page } = await open(c);
    await boot(page, { ...hudGame(), start: 'demo.s6' });
    await waitSlide(page, 'demo.s6');
    const seen = await page.evaluate(async () => {
      const host = window.__l02.host() as HTMLElement;
      const h = host.querySelector<HTMLElement>('[data-nv-slide="demo.s9"]') as HTMLElement;
      const before = [...h.querySelectorAll<HTMLElement>('[data-nv-id]')].map((e) => e.getBoundingClientRect().x);
      const samples = new Set<string>();
      let morphLayer = false;
      let on = true;
      const tick = (): void => {
        if (!on) return;
        samples.add(`${h.style.transform}|${h.style.opacity}|${h.style.clipPath}`);
        const xs = [...h.querySelectorAll<HTMLElement>('[data-nv-id]')].map((e) => e.getBoundingClientRect().x);
        if (xs.some((x, i) => Math.abs(x - (before[i] as number)) > 0.5)) samples.add('mexeu');
        // a camada do Morph existe enquanto a transição anda (o par do slide sobe para ela)
        if (host.querySelectorAll('.nv-stage > .nv-slide:not([data-nv-slide])').length) morphLayer = true;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      await window.__l02.game().goto('demo.s7');
      on = false;
      return { samples: [...samples], morphLayer };
    });
    expect(seen.samples).toEqual(['||']);
    expect(seen.morphLayer).toBe(true);
    await c.close();
  }, 120_000);

  // W13 onda 2 (arquiteto de plantão): o critério é o RELÓGIO DO JOGO (L02 (b)) — o `slideTime()` no instante do
  // disparo; a parede fica só como sanidade larga (o relógio do jogo acompanha o de verdade). Medido só pela parede, o
  // caso ficava vermelho em ~1 de 6 rodadas com o Edge sem tela disputado, sem mudança nenhuma no runtime
  it('(b) temporizador: "Após 1 s" dispara em 1.000 ms ± 1 quadro no relógio do jogo (que acompanha o de verdade)', async (ctx) => {
    if (!browser) return ctx.skip();
    const c = await androidContext(browser);
    const { page } = await open(c);
    const slides = [
      slide('demo.s1', {
        timers: [{ id: 't', afterMs: 1000, actions: [{ do: 'setVar', name: 'T', op: 'set', value: '1' }] }],
      }),
    ];
    const r = await page.evaluate(
      async (json) => {
        const w = window.__l02;
        await w.boot(JSON.parse(json) as BootConfig);
        // o relógio do slide começa no fim do `onEnter` (vazio: o 1º quadro depois da entrada)
        await w.frame();
        const t0 = performance.now();
        while (w.game().state.vars['T'] !== 1) await w.frame();
        const f = w.fired().find((x) => x.id === 't' && x.slide === 'demo.s1');
        return { wall: performance.now() - t0, game: f?.slideTime ?? NaN };
      },
      JSON.stringify({ project: projectOf(slides), slides } satisfies BootConfig),
    );
    console.log('[L02] (b) Após 1 s:', JSON.stringify(r));
    expect(r.game).toBeGreaterThanOrEqual(1000);
    expect(r.game).toBeLessThan(1000 + 2 * 17 + 10);
    expect(r.wall).toBeGreaterThan(1000 - 17);
    expect(r.wall).toBeLessThan(1000 + 400);
    await c.close();
  }, 120_000);

  it('(h) a fixture `logic` pela fonte de VERDADE (valida com `ENGINE_ACCEPT`), Android com toques reais', async (ctx) => {
    if (!browser) return ctx.skip();
    const c = await androidContext(browser);
    const { page, log } = await open(c);
    const logic = JSON.parse(readFileSync(join(LOGIC_DIR, 'project.json'), 'utf8')) as Project;
    // a fixture vem com `kiosk` (toque no vazio nunca avança): sem ele, o hub mostra o "Só deixar avançar quando…"
    logic.player.kiosk = false;
    await boot(page, { project: logic, slides: [], fetchBase: './fixture/logic/' });
    // chegar = o slide na tela e a navegação TERMINADA (durante a navegação a entrada é ignorada — regra de sempre;
    // um toque 16 ms depois de o slide aparecer não é de gente)
    const arrive = async (id: string): Promise<void> => {
      await waitSlide(page, id);
      await page.waitForTimeout(150);
    };
    await arrive('jogo.s1');
    const tap = async (id: string): Promise<void> => {
      const p = await page.evaluate((i) => window.__l02.point(i), id);
      if (!p) throw new Error(`sem o objeto ${id} na tela`);
      await page.touchscreen.tap(p.x, p.y);
    };
    const tapEmpty = async (): Promise<void> => {
      const p = await page.evaluate(() => window.__l02.stagePoint(480, 500));
      if (!p) throw new Error('sem palco');
      await page.touchscreen.tap(p.x, p.y);
    };
    const meter = (id: string) =>
      page.evaluate((i) => {
        const el = window.__l02.host()?.querySelector<HTMLElement>(`[data-nv-id="${i}"]`);
        const fill = el?.querySelector<HTMLElement>('.nv-meter-fill');
        return {
          f: Number(Number(fill?.dataset['nvFraction']).toFixed(3)),
          label: el?.querySelector('.nv-meter-label')?.textContent ?? null,
        };
      }, id);
    const hudVisibility = () =>
      page.evaluate(
        () => window.__l02.host()?.querySelector<HTMLElement>('[data-nv-slide="jogo.s10"]')?.style.visibility ?? null,
      );
    // HUD do capítulo com a barra de vida segmentada cheia
    expect(await meter('jogo.s10/4')).toEqual({ f: 1, label: '3/3' });
    // "Só deixar avançar quando…" (visitou A e B) ainda falsa: tocar no vazio do hub NÃO avança
    await tapEmpty();
    await afterFrames(page);
    await page.waitForTimeout(300);
    expect(await slideId(page)).toBe('jogo.s1');
    // Lugar A: o aro dá ponto e a chave
    await tap('jogo.s1/1');
    await arrive('jogo.s2');
    await tap('jogo.s2/1');
    await waitPlacar(page, 1, '(h) o Aro');
    expect(await vars(page)).toMatchObject({ Placar: 1, Itens: ['chave'] });
    await tap('jogo.s2/3');
    await arrive('jogo.s1');
    // Lugar B: o mapa; a Regra do Slide "Quando Vida mudar" mostra o aviso; a barra cai um segmento NA HORA
    await tap('jogo.s1/2');
    await arrive('jogo.s3');
    await tap('jogo.s3/1');
    // o quadro que conta o toque (W16 — ver `waitPlacar`)
    await page.waitForFunction(() => (window.__l02.game().state.vars['Itens'] as string[]).length === 2, undefined, {
      timeout: 2_000,
      polling: 16,
    });
    expect((await vars(page))['Itens']).toEqual(['chave', 'mapa']);
    const sameFrame = await page.evaluate(() => {
      window.__l02.game().setVar('Vida', 2);
      const fill = window.__l02.host()?.querySelector<HTMLElement>('[data-nv-id="jogo.s10/4"] .nv-meter-fill');
      return Number(fill?.dataset['nvFraction']);
    });
    expect(sameFrame).toBeCloseTo(2 / 3, 3);
    // a regra roda no quadro seguinte: espera o quadro (W16 — o mesmo caso do `waitPlacar`; antes, 100 ms fixos)
    await page.waitForFunction(() => window.__l02.messages().includes('Vida: 2'), undefined, {
      timeout: 2_000,
      polling: 16,
    });
    expect(await page.evaluate(() => window.__l02.messages())).toContain('Vida: 2');
    await tap('jogo.s3/2');
    await arrive('jogo.s1');
    // agora visitou os dois: o toque no vazio avança
    await tapEmpty();
    await arrive('jogo.s2');
    // Mochila (botão do HUD, `call` a partir do slide de baixo): as casas pela tabela (`imageExpr`)
    await tap('jogo.s10/5');
    await arrive('jogo.s9');
    const casas = await page.evaluate(async () => {
      const host = window.__l02.host() as HTMLElement;
      const out: string[] = [];
      for (const n of [1, 2, 3]) {
        const el = host.querySelector<HTMLElement>(`[data-nv-id="jogo.s9/${n}"]`);
        const img = el?.querySelector('img');
        if (img && !img.complete) await new Promise((r) => img.addEventListener('load', r, { once: true }));
        out.push(`${el?.style.visibility === 'hidden' ? 'oculta' : 'visível'}:${img?.naturalWidth ?? 0}`);
      }
      return out;
    });
    expect(casas).toEqual(['visível:4', 'visível:4', 'oculta:4']);
    await tap('jogo.s9/9');
    await arrive('jogo.s2');
    // Regra do Capítulo "Vida ≤ 0 → Game over (slide de falha)", com o HUD escondido nela
    await page.evaluate(() => window.__l02.game().setVar('Vida', 0));
    await waitSlide(page, 'jogo.s6');
    expect(await hudVisibility()).toBe('hidden');
    // QTE: a barra de tempo desce com `slideTime()` e o temporizador de 3 s leva à falha — no RELÓGIO DO JOGO (o
    // `slideTime()` do disparo e o da amostra da barra; W13 onda 2: medido pela parede, a entrada e a saída do slide
    // entravam na conta e o caso ficava vermelho em ~1 de 4 rodadas sem mudança nenhuma no runtime); a parede fica como
    // sanidade larga
    const qte = await page.evaluate(async () => {
      const w = window.__l02;
      await w.game().goto('jogo.s4');
      const t0 = performance.now();
      const fill = (): number =>
        Number(w.host()?.querySelector<HTMLElement>('[data-nv-id="jogo.s4/1"] .nv-meter-fill')?.dataset['nvFraction']);
      let mid = NaN;
      let midAt = NaN;
      while (w.game().slide?.id === 'jogo.s4') {
        const st = Number(w.game().evaluate('slideTime()'));
        // a fração DESENHADA é a do último quadro: compara com o `slideTime()` desse mesmo quadro (o de antes do await)
        if (Number.isNaN(mid) && st >= 1500) {
          mid = fill();
          midAt = st;
        }
        await w.frame();
      }
      const f = [...w.fired()].reverse().find((x) => x.id === 't1' && x.slide === 'jogo.s4');
      return { wall: performance.now() - t0, game: f?.slideTime ?? NaN, mid, midAt, slide: w.game().slide?.id ?? null };
    });
    console.log('[L02] (h) QTE:', JSON.stringify(qte));
    expect(qte.slide).toBe('jogo.s6');
    expect(qte.game).toBeGreaterThanOrEqual(3000);
    expect(qte.game).toBeLessThan(3000 + 2 * 17 + 10);
    expect(qte.wall).toBeGreaterThan(3000 - 17);
    expect(qte.wall).toBeLessThan(3000 + 1000);
    // a barra no meio: a fração = (3000 − slideTime) / 3000, com 1 quadro de folga (o desenho é do quadro anterior)
    expect(qte.midAt).toBeLessThan(1500 + 200);
    expect(Math.abs(qte.mid - (3000 - qte.midAt) / 3000)).toBeLessThan(0.03);
    expect((await page.evaluate(() => window.__l02.messages())).filter((m) => m === 'Rápido!')).toHaveLength(2);
    expect(await page.evaluate(() => window.__l02.game().errors())).toEqual([]);
    expect(log.pageErrors).toEqual([]);
    expect(log.console.filter((m) => m.type === 'error')).toEqual([]);
    await c.close();
  }, 120_000);
});

// ---------------------------------------------------------------------------
// (g) MEDIDAS (opt-in)
// ---------------------------------------------------------------------------

const p95 = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(0.95 * s.length))] ?? NaN;
};
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] ?? NaN;
};

describe.skipIf(!PERF)('L02 (g) — medidas no Edge (opt-in VNBOBO_E2E_L02_PERF=1)', () => {
  it('200 regras + 50 temporizadores: avaliar depois de um `setVar` (p95) com CPU 1× e 4× + laço de controle', async (ctx) => {
    if (!browser) return ctx.skip();
    const watches = Array.from({ length: 200 }, (_, i) => ({
      id: `w${i}`,
      when: `X == ${-1 - i} and Placar >= 0`,
      actions: [{ do: 'setVar', name: 'T', op: 'add', value: '1' }],
    }));
    const timers = Array.from({ length: 50 }, (_, i) => ({
      id: `t${i}`,
      afterMs: 60_000 + i,
      repeat: true,
      actions: [],
    }));
    const slides = [slide('demo.s1', { watches, timers } as Partial<Slide>)];
    const cfg: BootConfig = {
      project: projectOf(slides, {}, [{ name: 'X', type: 'number', initial: 0, scope: 'series' }]),
      slides,
    };
    const result: Record<string, unknown> = {};
    for (const rate of [1, 4]) {
      const c = await androidContext(browser);
      const { page } = await open(c);
      const cdp = await c.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      await boot(page, cfg);
      const r = await page.evaluate(async () => {
        const w = window.__l02;
        const g = w.game();
        if (!crossOriginIsolated) throw new Error('sem isolamento de origem: performance.now() grosso');
        await w.frame();
        const control = [w.control(), w.control(), w.control()];
        const times: number[] = [];
        for (let i = 0; i < 300; i++) {
          const t0 = performance.now();
          g.setVar('X', i);
          times.push(performance.now() - t0);
          if (i % 10 === 0) await w.frame();
        }
        return { times, control, fired: g.state.vars['T'] };
      });
      result[`cpu${rate}x`] = {
        p95: Number(p95(r.times).toFixed(4)),
        median: Number(median(r.times).toFixed(4)),
        control: r.control.map((x) => Number(x.toFixed(1))),
        fired: r.fired,
      };
      await c.close();
    }
    record('L02(g) regras', result);
    expect((result['cpu1x'] as { p95: number }).p95).toBeLessThanOrEqual(0.2);
  }, 300_000);

  it('troca de slide com HUD de 20 objetos × sem HUD: ≥ 9 pares intercalados (mediana das razões) e p95 absoluto', async (ctx) => {
    if (!browser) return ctx.skip();
    const N = 12;
    // slide típico de jogo: 20 objetos, metade com texto
    const text = (t: string) => ({
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text: t, font: 'Arimo', size: 18, color: '#FFFFFF' }] }],
    });
    const content = (i: number): Slide['objects'] =>
      Array.from({ length: 20 }, (_, k) =>
        shape(
          `demo.s${i}/${k + 1}`,
          30 + (k % 5) * 180,
          60 + Math.floor(k / 5) * 110,
          150,
          90,
          k % 2 ? { text: text(`Opção ${k} do slide ${i}`) } : {},
        ),
      );
    const slides = Array.from({ length: N }, (_, i) => slide(`demo.s${i + 1}`, { objects: content(i + 1) }));
    const hud = hudSlide(17); // 3 + 17 = 20 objetos
    const withHud: BootConfig = {
      project: projectOf([...slides, hud], { hud: { slide: 'demo.s9' } }),
      slides: [...slides, hud],
      name: 'hud',
      input: false,
    };
    const without: BootConfig = { project: projectOf(slides), slides, name: 'sem', input: false };
    const result: Record<string, unknown> = {};
    for (const rate of [1, 4]) {
      const c = await androidContext(browser);
      const { page } = await open(c);
      const cdp = await c.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      await boot(page, withHud);
      await boot(page, without);
      const r = await page.evaluate(async (n) => {
        const w = window.__l02;
        const control = [w.control(), w.control(), w.control()];
        const pairs: { hud: number; sem: number }[] = [];
        const phases: Record<string, number[][]> = { hud: [], sem: [] };
        const swap = async (name: string, id: string): Promise<number> => {
          const t0 = performance.now();
          await w.game(name).goto(id);
          const dt = performance.now() - t0;
          const t = w.game(name).stats().lastTiming;
          if (t) phases[name]?.push([t.fetchMs, t.mountMs, t.readyMs, t.transitionMs]);
          return dt;
        };
        /** Uma amostra = um LOTE de 4 trocas seguidas (o tempo de cada troca é de ~1 ms: o lote tira o ruído). */
        const batch = async (name: string, from: number): Promise<number> => {
          let t = 0;
          for (let k = 0; k < 4; k++) t += await swap(name, `demo.s${((from + k) % n) + 1}`);
          return t / 4;
        };
        // aquecimento: uma volta em cada
        for (let i = 1; i <= n; i++) {
          await swap('hud', `demo.s${i}`);
          await swap('sem', `demo.s${i}`);
        }
        for (let round = 0; round < 5; round++)
          for (let i = 0; i < n; i++) {
            const from = i + round * 4;
            // a ordem alterna a cada par (nenhum lado sempre primeiro)
            if ((i + round) % 2) {
              const a = await batch('hud', from);
              const b = await batch('sem', from);
              pairs.push({ hud: a, sem: b });
            } else {
              const b = await batch('sem', from);
              const a = await batch('hud', from);
              pairs.push({ hud: a, sem: b });
            }
            await w.frame();
          }
        const med = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? NaN;
        const phase = (name: string) =>
          [0, 1, 2, 3].map((k) => Number(med((phases[name] ?? []).map((x) => x[k] as number)).toFixed(3)));
        return { pairs, control, phases: { hud: phase('hud'), sem: phase('sem') } };
      }, N);
      const ratios = r.pairs.map((p) => p.hud / p.sem);
      result[`cpu${rate}x`] = {
        pairs: r.pairs.length,
        ratioMedian: Number(median(ratios).toFixed(3)),
        hudP95: Number(p95(r.pairs.map((p) => p.hud)).toFixed(2)),
        semP95: Number(p95(r.pairs.map((p) => p.sem)).toFixed(2)),
        hudMedian: Number(median(r.pairs.map((p) => p.hud)).toFixed(2)),
        semMedian: Number(median(r.pairs.map((p) => p.sem)).toFixed(2)),
        control: r.control.map((x) => Number(x.toFixed(1))),
        /** Medianas por fase (fetch, mount, ready, transição — o HUD é sincronizado nesta). */
        phases: r.phases,
      };
      await c.close();
    }
    record('L02(g) HUD', result);
    const one = result['cpu1x'] as { ratioMedian: number; hudP95: number; pairs: number };
    expect(one.pairs).toBeGreaterThanOrEqual(9);
    expect(one.ratioMedian).toBeLessThanOrEqual(1.1);
    expect(one.hudP95).toBeLessThanOrEqual(16.7);
  }, 600_000);
});
