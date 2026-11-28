// @vitest-environment node
/**
 * F8.AC — aceitação da F8, roteiros (1), (2), (3), (4), (6) e (10) do `docs/PLANO_F8.md` no Microsoft Edge instalado
 * (`channel: 'msedge'`; pulado sem ele), com o player de PRODUÇÃO e um site de verdade (`buildSite` da CLI).
 *
 * O projeto é o de ACEITAÇÃO (`packages/screenplay/test/fixtures/aceitacao/`: roteiro SINTÉTICO, conteúdo inventado,
 * 40 imagens geradas por código), gerado AQUI numa pasta temporária pelo `vnbobo roteiro` de verdade (mundo →
 * `--catalogar` → geração → patches do editor → geração). Servidor na faixa da AC (6110–6119).
 *
 * (1) do Novo jogo aos créditos, escolhas sorteadas por semente: 0 erro de console, 0 requisição falha, 0 imagem
 *     quebrada, 0 fala transbordando;
 * (2) salvar → fechar → reabrir → carregar → mesmo slide, variáveis e histórico;
 * (3) revisita do capítulo 1 com a campanha no 3 → Continuar intacto; o menu de ordem livre da revisita começa como
 *     passagem nova (`aqui()` só da passagem atual);
 * (4) todas as preferências persistem (inclusive a tela cheia); "Reduzir tremores" → 0 deslocamento no pico; a opção
 *     sensível troca as 2 imagens;
 * (6) Android emulado 800×360 com toques e CPU 4× mais lenta (memória: imagens decodificadas montadas e heap MEDIDOS;
 *     o teto da pré-carga é o CONFIGURADO no projeto, não uma medida);
 * (10) as telas nativas só por teclado, com foco inicial e retorno de foco.
 *
 * DEFEITOS CONHECIDOS DA ENGINE (fora dos arquivos da AC; pedidos ao plantão em `packages/cli/CONTRACT.md`, F8.AC):
 * cada item do (2) e do (10) é MEDIDO e AFIRMADO — a lista do que falha tem de ser EXATAMENTE `KNOWN_DEFECTS`. Um
 * defeito novo deixa o teste vermelho; um defeito consertado TAMBÉM (tire-o da lista). `VNBOBO_AC_STRICT=1` exige
 * lista vazia (o critério do PLANO; é o modo do fechamento da F8).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptanceShape,
  generateAcceptance,
  type AcceptanceShape,
} from '../../screenplay/test/fixtures/aceitacao/mundo.ts';
import {
  androidContext,
  buildPlayerOnce,
  launchEdge,
  waitReady,
  waitScreen,
  waitSlide,
  watchPage,
} from './support/edge.ts';

const PORTS = [6110, 6111, 6112, 6113, 6114, 6115, 6116, 6117, 6118, 6119];
const SEED = Number(process.env['VNBOBO_AC_SEED'] ?? 20261028);
const STRICT = process.env['VNBOBO_AC_STRICT'] === '1';

/**
 * Defeitos da engine que a aceitação MEDE e ainda acha. Os 8 achados da 1ª rodada (28/10) foram CONSERTADOS no
 * fechamento da F8 (plantão): escolhas da sobreposição no teclado (game-runtime), foco inicial de Capítulos/Salvar/
 * Carregar, foco de volta no ≡ do menu rápido e depois do Histórico, Esc numa tela aberta da pausa = Voltar, e o
 * Continuar pela ação `load` com o histórico (evento `saveLoaded`). Lista vazia = o critério do PLANO.
 */
const KNOWN_DEFECTS: Readonly<Record<'(2)' | '(10)', readonly string[]>> = {
  '(2)': [],
  '(10)': [],
};

/** Afirma a lista de defeitos achados (ordenada) contra a conhecida — ou contra [] no modo estrito. */
function expectDefects(roteiro: '(2)' | '(10)', found: readonly string[]): void {
  const got = [...found].sort();
  report[`${roteiro} defeitos`] = got;
  const want = STRICT ? [] : [...KNOWN_DEFECTS[roteiro]].sort();
  expect(
    got,
    `${roteiro}: defeitos achados ≠ conhecidos (novo defeito = regressão; sumiu = consertado, tire de KNOWN_DEFECTS)`,
  ).toEqual(want);
}

interface Running {
  url: string;
  close(): Promise<void>;
}

let browser: Browser | null = null;
let site: Running | null = null;
let shape: AcceptanceShape;
let projectDir = '';
let root = '';
const report: Record<string, unknown> = {};

/** Semente → sorteio (mulberry32). */
function rngOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SlideJson {
  id: string;
  timeline?: { main: { effects: { intensity?: string; target?: { object?: string } }[] }[] };
}

function sectionSlides(section: string): SlideJson[] {
  const p = JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8')) as {
    chapters: { sections: { id: string; file: string }[] }[];
  };
  for (const ch of p.chapters)
    for (const s of ch.sections)
      if (s.id === section)
        return (JSON.parse(readFileSync(join(projectDir, s.file), 'utf8')) as { slides: SlideJson[] }).slides;
  return [];
}

const lastOf = (chapter: string): string => {
  const secs = shape.chapters[chapter] as readonly string[];
  const sl = shape.sections[secs[secs.length - 1] as string] as readonly string[];
  return sl[sl.length - 1] as string;
};

beforeAll(async () => {
  browser = await launchEdge();
  if (!browser) return;
  const t0 = performance.now();
  const playerDist = await buildPlayerOnce();
  const { main } = await import('../../cli/src/index.ts');
  const { buildSite } = await import('../../cli/src/commands/build.ts');
  const { locateProject } = await import('../../cli/src/project-dir.ts');
  const { serveStatic } = await import('../../cli/src/server.ts');
  root = mkdtempSync(join(tmpdir(), 'vnbobo-f8ac-'));
  projectDir = join(root, 'projeto');
  const quiet = { out: (): void => {}, err: (): void => {} };
  const gen = await generateAcceptance(root, projectDir, (a) => main(a, quiet));
  shape = acceptanceShape(projectDir);
  const loc = locateProject(
    { positionals: [], values: { dir: projectDir, out: join(root, 'site'), cache: join(root, 'cache') } },
    { env: {} },
  );
  const t1 = performance.now();
  const built = await buildSite(loc.id, {
    paths: loc.paths,
    ...(loc.out ? { out: loc.out } : {}),
    playerDist,
    projectArg: loc.commandArg,
    now: () => new Date('2026-10-28T12:00:00.000Z'),
    engine: { version: '0.0.0' },
  });
  report['preparo'] = { gerarMs: gen.ms, buildMs: Math.round(performance.now() - t1), totalMs: Math.round(t1 - t0) };
  for (const port of PORTS) {
    try {
      const s = await serveStatic(built.outDir, { port });
      site = { url: s.url, close: () => s.close() };
      break;
    } catch {
      // porta ocupada: a próxima da faixa
    }
  }
  if (!site) throw new Error('portas 6110–6119 ocupadas');
}, 600_000);

afterAll(async () => {
  console.info(`[F8.AC roteiros] ${JSON.stringify(report)}`);
  // as medidas também num arquivo (o Vitest não mostra o console de um teste que passou): VNBOBO_AC_REPORT=<arquivo>
  const out = process.env['VNBOBO_AC_REPORT'];
  if (out)
    writeFileSync(
      out,
      `${JSON.stringify(report, null, 2)}
`,
    );
  await browser?.close();
  await site?.close();
  if (root) rmSync(root, { recursive: true, force: true });
}, 120_000);

// ---------------------------------------------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------------------------------------------

interface Session {
  ctx: BrowserContext;
  page: Page;
  log: ReturnType<typeof watchPage>;
  http: string[];
}

async function open(ctx?: BrowserContext): Promise<Session> {
  const c =
    ctx ??
    (await (browser as Browser).newContext({
      viewport: { width: 1280, height: 720 },
      serviceWorkers: 'block',
      locale: 'pt-BR',
    }));
  const page = await c.newPage();
  const log = watchPage(page);
  const http: string[] = [];
  page.on('response', (r) => {
    if (r.status() >= 400) http.push(`${r.status()} ${r.url()}`);
  });
  await page.goto(`${(site as Running).url}?seed=f8ac`);
  await waitReady(page);
  await page.click('[data-nv-action="tap-to-play"]');
  await waitSlide(page, shape.title);
  return { ctx: c, page, log, http };
}

const cleanLog = (s: Session): void => {
  expect(s.log.pageErrors).toEqual([]);
  expect(s.log.console.filter((c) => c.type === 'error')).toEqual([]);
  expect(s.log.failedRequests).toEqual([]);
  expect(s.http).toEqual([]);
};

const slideNow = (page: Page): Promise<string> => page.evaluate(() => window.__vnbobo?.slide() ?? '');

/** Centro (px do cliente) do objeto VISÍVEL com esse `data-nv-name`. */
async function namePoint(page: Page, name: string): Promise<{ x: number; y: number } | null> {
  return page.evaluate((n) => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-nv-name]')) {
      if (el.dataset['nvName'] !== n) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && getComputedStyle(el).visibility !== 'hidden')
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }
    return null;
  }, name);
}

async function clickName(page: Page, name: string): Promise<void> {
  let p = await namePoint(page, name);
  for (let i = 0; i < 50 && !p; i++) {
    await page.waitForTimeout(100);
    p = await namePoint(page, name);
  }
  if (!p) throw new Error(`botão desenhado ausente: ${name}`);
  await page.mouse.click(p.x, p.y);
}

/** Toque/clique num objeto pelo ponto que o teste de toque do player confirma. */
async function hitObject(page: Page, id: string, touch: boolean): Promise<void> {
  const p = await page.evaluate((oid) => window.__vnbobo?.objectPoint?.(oid) ?? null, id);
  if (!p) throw new Error(`objeto sem ponto: ${id}`);
  if (touch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

interface StepInfo {
  slide: string;
  screen: string;
  items: string[];
  warn: boolean;
  complete: boolean;
}

async function stepInfo(page: Page): Promise<StepInfo> {
  return page.evaluate(() => {
    const h = window.__vnbobo;
    const g = h?.game?.();
    const slide = h?.slide() ?? '';
    const items = (g?.slide?.choices?.items ?? []).filter((id) => {
      const v = g?.view?.get(id);
      if (!v) return false;
      const r = v.el.getBoundingClientRect();
      return r.width > 0 && getComputedStyle(v.el).visibility !== 'hidden' && v.el.style.opacity !== '0';
    });
    return {
      slide,
      screen: h?.screen?.() ?? '',
      items,
      warn: !!document.querySelector('[role="dialog"][data-nv-warning]'),
      complete: h?.vn?.()?.lineComplete === slide,
    };
  });
}

interface Quality {
  measured: number;
  images: number;
  broken: string[];
  overflow: { slide: string; box: string; pt: number }[];
  maxDecodedMB: number;
}

const newQuality = (): Quality => ({ measured: 0, images: 0, broken: [], overflow: [], maxDecodedMB: 0 });

/** Imagens quebradas, transbordo das caixas de fala (pt do palco) e bytes decodificados montados agora. */
async function measure(page: Page, q: Quality, slide: string): Promise<void> {
  const m = await page.evaluate(() => {
    const imgs = [...document.querySelectorAll<HTMLImageElement>('.nvp-host img')];
    const broken = imgs.filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.getAttribute('src') ?? '');
    let decoded = 0;
    for (const i of imgs) decoded += i.naturalWidth * i.naturalHeight * 4;
    const over: { box: string; pt: number }[] = [];
    const g = window.__vnbobo?.game?.();
    for (const h of g?.view?.objects.values() ?? []) {
      const o = h.object;
      if (o.kind !== 'shape' || o.text?.role !== 'dialogue') continue;
      const tx = h.el.querySelector<HTMLElement>(':scope > .nv-c > .nv-text');
      if (!tx || getComputedStyle(h.el).visibility === 'hidden' || !tx.textContent?.trim()) continue;
      const ps = [...tx.querySelectorAll<HTMLElement>(':scope > .nv-p, :scope > div > .nv-p')];
      if (!ps.length) continue;
      const r = tx.getBoundingClientRect();
      const a = ps[0]?.getBoundingClientRect();
      const b = ps[ps.length - 1]?.getBoundingClientRect();
      const root = h.el.closest<HTMLElement>('.nv-slide');
      const k = root ? root.offsetWidth / root.getBoundingClientRect().width : 1;
      const pt = a && b ? Math.max(0, (b.bottom - r.bottom) * k, (r.top - a.top) * k) : 0;
      if (pt > 1) over.push({ box: h.id, pt: Math.round(pt * 10) / 10 });
    }
    return { n: imgs.length, broken, decoded, over };
  });
  q.measured++;
  q.images += m.n;
  q.broken.push(...m.broken);
  for (const o of m.over) q.overflow.push({ slide, ...o });
  q.maxDecodedMB = Math.max(q.maxDecodedMB, m.decoded / (1024 * 1024));
}

interface PlayOptions {
  rng: () => number;
  until: (slide: string, steps: number) => boolean;
  max?: number;
  quality?: Quality;
  touch?: boolean;
  pick?: (slide: string, items: string[]) => string | undefined;
  onSlide?: (slide: string, info: StepInfo) => Promise<void> | void;
}

/** Joga com toques: escolhas e pontos sorteados pela semente; o aviso de conteúdo é aceito. */
async function play(page: Page, o: PlayOptions): Promise<string[]> {
  const visited: string[] = [];
  const measured = new Set<string>();
  let stuck = 0;
  for (let step = 0; step < (o.max ?? 5000); step++) {
    const s = await stepInfo(page);
    if (visited[visited.length - 1] !== s.slide) {
      visited.push(s.slide);
      stuck = 0;
      await o.onSlide?.(s.slide, s);
    }
    if (o.until(s.slide, visited.length)) return visited;
    if (s.warn) {
      await page.click('[data-nv-action="warning-continue"]');
      await page.waitForSelector('[role="dialog"][data-nv-warning]', { state: 'detached' });
      continue;
    }
    if (o.quality && (s.complete || s.items.length) && !measured.has(s.slide)) {
      measured.add(s.slide);
      await measure(page, o.quality, s.slide);
    }
    if (s.items.length) {
      const id = o.pick?.(s.slide, s.items) ?? (s.items[Math.floor(o.rng() * s.items.length)] as string);
      await hitObject(page, id, o.touch === true);
    } else {
      const fp = await page.evaluate(() => window.__vnbobo?.freePoint?.() ?? null);
      if (fp) {
        if (o.touch) await page.touchscreen.tap(fp.x, fp.y);
        else await page.mouse.click(fp.x, fp.y);
      }
    }
    const moved = await page
      .waitForFunction(
        ([sl, was]) => {
          const h = window.__vnbobo;
          return (
            h?.slide() !== sl ||
            (!was && h?.vn?.()?.lineComplete === sl) ||
            !!document.querySelector('[role="dialog"][data-nv-warning]')
          );
        },
        [s.slide, s.complete] as const,
        { timeout: 6000, polling: 25 },
      )
      .then(() => true)
      .catch(() => false);
    if (!moved && ++stuck > 6) throw new Error(`preso no slide ${s.slide} (tela ${s.screen})`);
  }
  throw new Error(`passos demais: ${visited.slice(-6).join(' → ')}`);
}

/** Título desenhado › Novo jogo: espera o 1º slide do capítulo 1. */
async function newGame(page: Page): Promise<void> {
  await clickName(page, 'novo_jogo');
  await waitSlide(
    page,
    (shape.sections[(shape.chapters['cap1'] as readonly string[])[0] as string] as readonly string[])[0] as string,
  );
}

/** Da tela de título (desenhada) ao começo de um capítulo pela tela nativa de Capítulos. */
async function startChapter(page: Page, chapter: string): Promise<void> {
  await clickName(page, 'capitulos');
  await waitScreen(page, 'chapters');
  await page.click(`[data-nv-action="chapter-start-${chapter}"]`);
  await page.waitForFunction(() => window.__vnbobo?.screen?.() === 'game');
}

/** Conclui capítulos depressa (preparo, não é o que se testa): começa, salta ao último slide e toca para terminar. */
async function completeChapters(page: Page, chapters: readonly string[]): Promise<void> {
  for (const ch of chapters) {
    if (ch === 'cap1') await newGame(page);
    else await startChapter(page, ch);
    const first = (shape.sections[(shape.chapters[ch] as readonly string[])[0] as string] as readonly string[])[0];
    await waitSlide(page, first as string);
    if (await page.locator('[role="dialog"][data-nv-warning]').count())
      await page.click('[data-nv-action="warning-continue"]');
    await page.evaluate((id) => window.__vnbobo?.goto(id), lastOf(ch));
    await waitSlide(page, lastOf(ch));
    await play(page, { rng: rngOf(1), until: (sl) => sl === shape.title, max: 20 });
  }
}

async function snapshotGame(page: Page): Promise<{ slide: string; vars: unknown; backlog: string[] }> {
  return page.evaluate(() => {
    const g = window.__vnbobo?.game?.();
    return {
      slide: window.__vnbobo?.slide() ?? '',
      vars: JSON.parse(JSON.stringify(g?.state.vars ?? {})) as unknown,
      backlog: (window.__vnbobo?.vn?.()?.backlog.entries ?? []).map((e) => `${e.slide}|${e.text}`),
    };
  });
}

/** Pausa desenhada (Esc) › Salvar › espaço `slot` (vazio). */
async function saveFromPause(page: Page, slot: number): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
  await clickName(page, 'salvar');
  await page.waitForSelector(`[data-nv-action="slot-${slot}"]`);
  await page.click(`[data-nv-action="slot-${slot}"]`);
  await page.waitForSelector(`[data-nv-action="slot-${slot}"]`, { state: 'detached' });
}

const pct = (xs: number[], p: number): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? (s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] as number) : NaN;
};

// ---------------------------------------------------------------------------------------------------------------

describe('F8.AC — roteiros de aceitação no Edge (projeto sintético, build de produção)', { timeout: 1_200_000 }, () => {
  it('(1) do Novo jogo aos créditos, escolhas sorteadas: 0 erro, 0 requisição falha, 0 imagem quebrada, 0 transbordo', async (t) => {
    if (!browser || !site) return t.skip();
    const t0 = performance.now();
    const s = await open();
    const q = newQuality();
    const rng = rngOf(SEED);
    const all: string[] = [];
    try {
      await newGame(s.page);
      for (const ch of ['cap1', 'cap2', 'cap3']) {
        if (ch !== 'cap1') await startChapter(s.page, ch);
        const v = await play(s.page, { rng, quality: q, until: (sl, n) => n > 3 && sl === shape.title });
        all.push(...v);
      }
      const credits = shape.sections['creditos'] as readonly string[];
      report['(1)'] = {
        ms: Math.round(performance.now() - t0),
        seed: SEED,
        slidesVisited: all.length,
        distinct: new Set(all).size,
        measured: q.measured,
        images: q.images,
        broken: q.broken,
        overflow: q.overflow,
      };
      expect(all).toContain(credits[credits.length - 1]);
      for (const ch of ['cap1', 'cap2', 'cap3']) expect(all).toContain(lastOf(ch));
      expect(q.measured).toBeGreaterThan(900);
      expect(q.broken).toEqual([]);
      expect(q.overflow).toEqual([]);
      cleanLog(s);
    } finally {
      await s.ctx.close();
    }
  });

  it('(2) salvar → fechar → reabrir → carregar: mesmo slide, variáveis e histórico', async (t) => {
    if (!browser || !site) return t.skip();
    const t0 = performance.now();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
    const a = await open(ctx);
    // depois da escolha do telhado (a variável do eco) e alguns slides do menu de ordem livre
    const target = (shape.sections['roteiro_livre'] as readonly string[])[4] as string;
    await newGame(a.page);
    const rng = rngOf(SEED + 2);
    await play(a.page, { rng, until: (sl) => sl === target });
    const before = await snapshotGame(a.page);
    await saveFromPause(a.page, 1);
    cleanLog(a);
    await a.page.close();
    const b = await open(ctx);
    try {
      await clickName(b.page, 'continuar');
      await waitSlide(b.page, before.slide);
      await b.page.waitForTimeout(300);
      const viaContinue = await snapshotGame(b.page);
      // "carregar": Pausa desenhada › Carregar › espaço 1
      await b.page.keyboard.press('Escape');
      await b.page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await clickName(b.page, 'carregar');
      await b.page.waitForSelector('[data-nv-action="slot-1"]');
      await b.page.click('[data-nv-action="slot-1"]');
      await b.page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
      await waitSlide(b.page, before.slide);
      await b.page.waitForTimeout(300);
      const after = await snapshotGame(b.page);
      report['(2)'] = {
        ms: Math.round(performance.now() - t0),
        slide: before.slide,
        vars: before.vars,
        backlog: { before: before.backlog.length, after: after.backlog.length, continuar: viaContinue.backlog.length },
      };
      expect(viaContinue.slide).toBe(before.slide);
      expect(viaContinue.vars).toEqual(before.vars);
      expect(after.slide).toBe(before.slide);
      expect(after.vars).toEqual(before.vars);
      expect((before.vars as Record<string, unknown>)['presente']).toMatch(/lanterna|garrafa|cobertor/);
      expect(after.backlog).toEqual(before.backlog);
      // Continuar deve restaurar o histórico como o Carregar (F8.04)
      expectDefects(
        '(2)',
        viaContinue.backlog.length === before.backlog.length && before.backlog.length > 1
          ? []
          : ['continuar-sem-historico'],
      );
      cleanLog(b);
    } finally {
      await ctx.close();
    }
  });

  it('(3) revisita do capítulo 1 com a campanha no 3: ordem livre como passagem nova; Continuar intacto', async (t) => {
    if (!browser || !site) return t.skip();
    const t0 = performance.now();
    const s = await open();
    const livre = shape.sections['roteiro_livre'] as readonly string[];
    try {
      // campanha: no menu de ordem livre escolhe 2 assuntos (visitados na campanha) e salta ao fim do capítulo
      await newGame(s.page);
      let menuSlide = '';
      const picks: string[] = [];
      await play(s.page, {
        rng: rngOf(SEED + 3),
        until: () => picks.length >= 2 && !!menuSlide,
        pick: (sl, items) => {
          if (!livre.includes(sl) || items.length < 4) return undefined;
          menuSlide = sl;
          const id = items[0] as string;
          picks.push(id);
          return id;
        },
      });
      expect(menuSlide).not.toBe('');
      await s.page.evaluate((id) => window.__vnbobo?.goto(id), lastOf('cap1'));
      await play(s.page, { rng: rngOf(1), until: (sl) => sl === shape.title, max: 20 });
      await completeChapters(s.page, ['cap2']);
      // campanha no capítulo 3 (aviso de conteúdo aceito), alguns slides
      await startChapter(s.page, 'cap3');
      await play(s.page, { rng: rngOf(SEED + 4), until: (_sl, n) => n > 6 });
      const campaign = await snapshotGame(s.page);
      expect(campaign.slide.startsWith('cap3.')).toBe(true);
      // pausa › Título
      await s.page.keyboard.press('Escape');
      await s.page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await clickName(s.page, 'titulo');
      await waitSlide(s.page, shape.title);
      // Capítulos › Revisitar o capítulo 1
      await clickName(s.page, 'capitulos');
      await waitScreen(s.page, 'chapters');
      expect(await s.page.textContent('[data-nv-action="chapter-start-cap1"]')).toBe('Revisitar');
      await s.page.click('[data-nv-action="chapter-start-cap1"]');
      await s.page.waitForFunction(() => window.__vnbobo?.game?.()?.replayState?.().active === true);
      const counts: number[] = [];
      await play(s.page, {
        rng: rngOf(SEED + 5),
        until: () => counts.length >= 2,
        pick: (sl, items) => {
          if (sl !== menuSlide) return undefined;
          counts.push(items.length);
          return items[0];
        },
      });
      // revisita: os 5 assuntos de novo (passagem nova), depois 4 (o escolhido NESTA passagem some)
      expect(counts).toEqual([5, 4]);
      // sair da revisita pela pausa › Título → Continuar = a campanha intacta
      await s.page.keyboard.press('Escape');
      await s.page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await clickName(s.page, 'titulo');
      await waitSlide(s.page, shape.title);
      expect(await s.page.evaluate(() => window.__vnbobo?.game?.()?.replayState?.().active)).toBe(false);
      await clickName(s.page, 'continuar');
      await waitSlide(s.page, campaign.slide);
      const back = await snapshotGame(s.page);
      expect(back.vars).toEqual(campaign.vars);
      report['(3)'] = { ms: Math.round(performance.now() - t0), counts, campaign: campaign.slide };
      cleanLog(s);
    } finally {
      await s.ctx.close();
    }
  });

  it('(4) preferências persistem (tela cheia inclusive); Reduzir tremores = 0 deslocamento; opção sensível troca as 2 imagens', async (t) => {
    if (!browser || !site) return t.skip();
    const t0 = performance.now();
    const s = await open();
    try {
      await clickName(s.page, 'configuracoes');
      await s.page.waitForSelector('.nvp-settings-screen');
      // muda TODOS os controles das Configurações
      const changed = await s.page.evaluate(() => {
        const out: Record<string, string> = {};
        for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>(
          '.nvp-settings-screen input[data-nv-action], .nvp-settings-screen select[data-nv-action]',
        )) {
          const id = el.getAttribute('data-nv-action') as string;
          if (el instanceof HTMLInputElement && el.type === 'checkbox') {
            el.click();
            out[id] = String(el.checked);
          } else if (el instanceof HTMLInputElement && el.type === 'range') {
            const v = Number(el.value) === Number(el.min) ? el.max : el.min;
            el.value = v;
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            out[id] = el.value;
          } else if (el instanceof HTMLSelectElement) {
            el.selectedIndex = (el.selectedIndex + 1) % el.options.length;
            el.dispatchEvent(new Event('change', { bubbles: true }));
            out[id] = el.value;
          }
        }
        // o que a tela mostra depois de tudo (o tamanho do texto tem dois controles na mesma preferência)
        for (const id of Object.keys(out)) {
          const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(
            `.nvp-settings-screen [data-nv-action="${id}"]`,
          );
          if (el) out[id] = el instanceof HTMLInputElement && el.type === 'checkbox' ? String(el.checked) : el.value;
        }
        return out;
      });
      for (const id of ['fullscreen-pref', 'reduce-shake', 'option-sensivel_suave', 'option-intensidade_suave'])
        expect(Object.keys(changed)).toContain(id);
      await s.page.waitForTimeout(700);
      await s.page.reload();
      await waitReady(s.page);
      await s.page.click('[data-nv-action="tap-to-play"]');
      await waitSlide(s.page, shape.title);
      await clickName(s.page, 'configuracoes');
      await s.page.waitForSelector('.nvp-settings-screen');
      const now = await s.page.evaluate((ids) => {
        const out: Record<string, string> = {};
        for (const id of ids) {
          const el = document.querySelector<HTMLInputElement | HTMLSelectElement>(
            `.nvp-settings-screen [data-nv-action="${id}"]`,
          );
          if (!el) continue;
          out[id] = el instanceof HTMLInputElement && el.type === 'checkbox' ? String(el.checked) : el.value;
        }
        return out;
      }, Object.keys(changed));
      expect(now).toEqual(changed);
      expect(changed['reduce-shake']).toBe('true');
      expect(changed['option-sensivel_suave']).toBe('true');
      await s.page.keyboard.press('Escape');
      await s.page.waitForSelector('.nvp-settings-screen', { state: 'detached' });

      // tremor: o grupo do palco não sai do lugar com "Reduzir tremores"; sem ela (outro perfil), sai
      const shakeSlide = ['vento', 'obra', 'intensa']
        .flatMap((sec) => sectionSlides(sec))
        .find((sl) => sl.timeline?.main.some((g) => g.effects.some((e) => e.intensity === 'shake'))) as SlideJson;
      const sensitiveObjs = Object.keys(shape.sensitive).filter((id) => !id.startsWith('extras.'));
      const peak = async (page: Page): Promise<number> => {
        await page.evaluate((id) => window.__vnbobo?.goto(id), shakeSlide.id);
        return page.evaluate(
          () =>
            new Promise<number>((done) => {
              const el = document.querySelector<HTMLElement>('[data-nv-name="Palco"]');
              if (!el) return done(-1);
              const r0 = el.getBoundingClientRect();
              let max = 0;
              const t1 = performance.now();
              const tick = (): void => {
                const r = el.getBoundingClientRect();
                max = Math.max(max, Math.abs(r.left - r0.left), Math.abs(r.top - r0.top));
                if (performance.now() - t1 < 1400) requestAnimationFrame(tick);
                else done(max);
              };
              requestAnimationFrame(tick);
            }),
        );
      };
      const imgOf = async (page: Page): Promise<Record<string, string>> => {
        const out: Record<string, string> = {};
        for (const obj of sensitiveObjs) {
          const sec = Object.entries(shape.sections).find(([, sl]) => sl.some((x) => obj.startsWith(`${x}/`)));
          for (const sl of sec?.[1] ?? []) {
            await page.evaluate((id) => window.__vnbobo?.goto(id), sl);
            await waitSlide(page, sl);
            const src = await page.evaluate((id) => {
              const v = window.__vnbobo?.game?.()?.view?.get(id);
              if (!v || v.el.getBoundingClientRect().width === 0 || getComputedStyle(v.el).visibility === 'hidden')
                return null;
              return v.el.querySelector('img')?.getAttribute('src') ?? null;
            }, obj);
            if (src) {
              out[obj] = src;
              break;
            }
          }
        }
        return out;
      };
      const reduced = await peak(s.page);
      const softSrc = await imgOf(s.page);
      const c = await open();
      const control = await peak(c.page);
      const fullSrc = await imgOf(c.page);
      await c.ctx.close();
      report['(4)'] = {
        ms: Math.round(performance.now() - t0),
        prefs: changed,
        shakePeakPx: { reduced, control },
        sensitive: { softSrc, fullSrc },
      };
      expect(reduced).toBe(0);
      expect(control).toBeGreaterThan(0);
      expect(Object.keys(softSrc)).toHaveLength(2);
      for (const [obj, src] of Object.entries(softSrc)) {
        const alias = shape.sensitive[obj] as string;
        expect(src).toContain(shape.assets[`${alias}_suave`] as string);
        expect(fullSrc[obj]).toContain(shape.assets[alias] as string);
      }
      cleanLog(s);
    } finally {
      await s.ctx.close();
    }
  });

  it('(6) Android emulado 800×360, toques, CPU 4× mais lenta: capítulo 1 inteiro', async (t) => {
    if (!browser || !site) return t.skip();
    const t0 = performance.now();
    const ctx = await androidContext(browser);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    const log = watchPage(page);
    const http: string[] = [];
    page.on('response', (r) => {
      if (r.status() >= 400) http.push(`${r.status()} ${r.url()}`);
    });
    try {
      await page.goto(`${site.url}?seed=f8ac-android`);
      await waitReady(page);
      const tap = await page.locator('[data-nv-action="tap-to-play"]').boundingBox();
      await page.touchscreen.tap((tap?.x ?? 0) + (tap?.width ?? 0) / 2, (tap?.y ?? 0) + (tap?.height ?? 0) / 2);
      await waitSlide(page, shape.title);
      // alvos de toque do título desenhado ≥ 44 px CSS
      const heights = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-nv-name]')]
          .filter((e) => ['novo_jogo', 'capitulos', 'galeria', 'configuracoes'].includes(e.dataset['nvName'] ?? ''))
          .map((e) => e.getBoundingClientRect().height),
      );
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
      const p = await namePoint(page, 'novo_jogo');
      await page.touchscreen.tap(p?.x ?? 0, p?.y ?? 0);
      const q = newQuality();
      const v = await play(page, {
        rng: rngOf(SEED + 6),
        touch: true,
        quality: q,
        until: (sl, n) => n > 3 && sl === shape.title,
      });
      const timings = (await page.evaluate(() => window.__vnbobo?.timings?.() ?? [])).map((x) => x.timing.totalMs);
      await cdp.send('Performance.enable');
      const mem = await cdp
        .send('Performance.getMetrics')
        .catch(() => ({ metrics: [] as { name: string; value: number }[] }));
      const heap = mem.metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? NaN;
      // o teto CONFIGURADO (player.preload.maxDecodedMB; 150 é o padrão do runtime) — a ocupação real do cache de
      // pré-carga não é exposta nos ganchos de teste (pedido ao plantão)
      const preloadCfg = (
        JSON.parse(readFileSync(join(projectDir, 'project.json'), 'utf8')) as {
          player?: { preload?: { maxDecodedMB?: number } };
        }
      ).player?.preload?.maxDecodedMB;
      report['(6)'] = {
        ms: Math.round(performance.now() - t0),
        slides: v.length,
        touchTargetsPx: heights.map((h) => Math.round(h)),
        slideTotalMs: { n: timings.length, p50: Math.round(pct(timings, 50)), p95: Math.round(pct(timings, 95)) },
        memoria: {
          imagensDecodificadasMontadasMaxMB: Math.round(q.maxDecodedMB * 10) / 10,
          tetoConfiguradoDaPreCargaMB: preloadCfg ?? 150,
          tetoConfiguradoOrigem: preloadCfg === undefined ? 'padrão do runtime' : 'project.json',
          heapMB: Math.round((heap / 1048576) * 10) / 10,
        },
        broken: q.broken,
        overflow: q.overflow,
      };
      expect(v).toContain(lastOf('cap1'));
      expect(q.broken).toEqual([]);
      expect(q.overflow).toEqual([]);
      expect(log.pageErrors).toEqual([]);
      expect(log.console.filter((c) => c.type === 'error')).toEqual([]);
      expect(log.failedRequests).toEqual([]);
      expect(http).toEqual([]);
    } finally {
      await ctx.close();
    }
  });

  it('(10) telas nativas só por teclado: foco inicial e retorno de foco', async (t) => {
    if (!browser || !site) return t.skip();
    const t0 = performance.now();
    const s = await open();
    const page = s.page;
    const focused = (): Promise<string | null> =>
      page.evaluate(() => document.activeElement?.getAttribute('data-nv-action') ?? null);
    const inside = (sel: string): Promise<boolean> => page.evaluate((x) => !!document.activeElement?.closest(x), sel);
    /** Tab até o controle `action` (no máximo 40). */
    const tabTo = async (action: string): Promise<void> => {
      for (let i = 0; i < 40; i++) {
        if ((await focused()) === action) return;
        await page.keyboard.press('Tab');
      }
      throw new Error(`Tab não chegou a ${action}`);
    };
    /** Seleção do menu desenhado (↓) até o botão `name`. */
    const selectTo = async (name: string): Promise<void> => {
      for (let i = 0; i < 12; i++) {
        const sel = await page.evaluate(
          () => document.querySelector<HTMLElement>('[data-nv-selected="1"]')?.dataset['nvName'] ?? null,
        );
        if (sel === name) return;
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(150);
      }
      const seen = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('[data-nv-selected]')]
          .map((e) => `${e.dataset['nvName']}=${e.dataset['nvSelected']}`)
          .join(','),
      );
      throw new Error(`↓ não chegou a ${name} (${await slideNow(page)}: ${seen}; foco ${await focused()})`);
    };
    const steps: string[] = [];
    try {
      await completeChapters(page, ['cap1', 'cap2']);
      // título desenhado › Configurações (↓ + Enter): foco inicial dentro; Esc fecha e o título segue no teclado
      await page.waitForTimeout(600);
      await selectTo('configuracoes');
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');
      await page.waitForSelector('.nvp-settings-screen');
      expect(await inside('.nvp-settings-screen')).toBe(true);
      await tabTo('reduce-shake');
      await page.keyboard.press('Space');
      expect(await page.isChecked('[data-nv-action="reduce-shake"]')).toBe(true);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.nvp-settings-screen', { state: 'detached' });
      steps.push('configurações');
      // Capítulos (↓ + Enter): foco inicial dentro; Tab até o capítulo 3; Enter
      await page.waitForTimeout(300);
      await selectTo('capitulos');
      await page.waitForTimeout(150);
      await page.keyboard.press('Enter');
      await waitScreen(page, 'chapters');
      // a tela de Capítulos aberta pelo título desenhado põe o foco inicial nela — afirmado em expectDefects no fim
      const chaptersFocus = await inside('.nvp-chapters-screen');
      await tabTo('chapter-start-cap3');
      await page.keyboard.press('Enter');
      // aviso de conteúdo: foco inicial no Continuar; Enter segue
      await page.waitForSelector('[role="dialog"][data-nv-warning="cap3"]');
      expect(await focused()).toBe('warning-continue');
      await page.keyboard.press('Enter');
      await page.waitForSelector('[role="dialog"][data-nv-warning]', { state: 'detached' });
      steps.push('capítulos', 'aviso');
      // jogo: Espaço avança
      const s0 = await slideNow(page);
      for (let i = 0; i < 6 && (await slideNow(page)) === s0; i++) {
        await page.keyboard.press('Space');
        await page.waitForTimeout(250);
      }
      expect(await slideNow(page)).not.toBe(s0);
      // menu rápido pelo teclado (o ⋯ abre a faixa quando ela está recolhida)
      const quick = async (action: string): Promise<void> => {
        if (
          !(await page
            .locator(`[data-nv-action="${action}"]`)
            .isVisible()
            .catch(() => false))
        ) {
          await tabTo('quick-menu');
          await page.keyboard.press('Enter');
          await page.waitForSelector(`[data-nv-action="${action}"]`, { state: 'visible' });
        }
        await tabTo(action);
        await page.keyboard.press('Enter');
      };
      // gravação rápida (o botão grava sem tela)
      await quick('quick-save');
      await page.waitForTimeout(500);
      const afterQuickSave = await focused();
      steps.push('gravação rápida');
      // Histórico: foco dentro; Esc fecha
      await quick('quick-backlog');
      await page.waitForSelector('.nvp-backlog-list');
      expect(await inside('.nvp-backlog-list, [role="dialog"]')).toBe(true);
      await page.keyboard.press('Escape');
      await page.waitForSelector('.nvp-backlog-list', { state: 'detached' });
      // o foco volta no quadro seguinte (o ≡ reaparece depois do Histórico fechar)
      await page.waitForTimeout(300);
      const back2 = await focused();
      steps.push('histórico');
      // Salvar/Carregar: neste projeto as telas de saves só se abrem pela PAUSA DESENHADA — pelo teclado (↓ até o
      // botão + Enter). Salvar no espaço 1 (vazio) → de novo no 1: confirmação com foco no Cancelar, Esc devolve o foco
      // ao espaço; Esc na tela = Voltar (a pausa continua).
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await page.waitForTimeout(300);
      const openFromPause = async (name: string): Promise<void> => {
        await selectTo(name);
        await page.waitForTimeout(150);
        await page.keyboard.press('Enter');
      };
      await openFromPause('salvar');
      await page.waitForSelector('[data-nv-action="slot-1"]');
      const focusDesc = (): Promise<string> =>
        page.evaluate(() => {
          const e = document.activeElement;
          return `${e?.tagName ?? '?'}:${e?.getAttribute('data-nv-action') ?? e?.className ?? ''}`;
        });
      const saveInitial = await focusDesc();
      await tabTo('slot-1');
      await page.keyboard.press('Enter');
      await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await page.waitForTimeout(300);
      await openFromPause('salvar');
      await page.waitForSelector('[data-nv-action="slot-1"]');
      await tabTo('slot-1');
      await page.keyboard.press('Enter');
      await page.waitForSelector('[role="alertdialog"]');
      expect(await focused()).toBe('confirm-cancel');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[role="alertdialog"]', { state: 'detached' });
      expect(await focused()).toBe('slot-1');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[data-nv-action="slot-1"]', { state: 'detached' });
      steps.push('salvar', 'confirmação de substituir');
      // Carregar: foco inicial na tela; Apagar → confirmação com foco no Cancelar; Tab vai ao OK; Esc devolve o foco
      // ao Apagar; Esc fecha a tela
      const pausedAfterSaveEsc = await page.evaluate(() => window.__vnbobo?.game?.()?.paused === true);
      if (!pausedAfterSaveEsc) {
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      }
      await page.waitForTimeout(300);
      await openFromPause('carregar');
      await page.waitForSelector('[data-nv-action^="delete-"]');
      const loadInitial = await focusDesc();
      const del = await page.evaluate(
        () => document.querySelector('[data-nv-action^="delete-"]')?.getAttribute('data-nv-action') as string,
      );
      await tabTo(del);
      await page.keyboard.press('Enter');
      await page.waitForSelector('[role="alertdialog"]');
      expect(await focused()).toBe('confirm-cancel');
      await page.keyboard.press('Tab');
      expect(await focused()).toBe('confirm-ok');
      await page.keyboard.press('Escape');
      await page.waitForSelector('[role="alertdialog"]', { state: 'detached' });
      expect(await focused()).toBe(del);
      await page.keyboard.press('Escape');
      await page.waitForSelector(`[data-nv-action="${del}"]`, { state: 'detached' });
      await page.waitForTimeout(100);
      // aberta por um botão DESENHADO: o foco volta ao jogo (o <body>) com a pausa aberta e a seleção dela no lugar —
      // o teclado continua na pausa desenhada; aberta por um controle do player, o foco volta para ele
      const back3 =
        (await focused()) ??
        (await page.evaluate(() => {
          const body = document.activeElement === document.body;
          const sel = document.querySelector<HTMLElement>('[data-nv-selected="1"]')?.dataset['nvName'];
          return body && window.__vnbobo?.game?.()?.paused === true && sel ? `pausa-desenhada:${sel}` : null;
        }));
      steps.push('carregar', 'confirmação de apagar');
      // pausa desenhada pelo teclado (sobreposição com `choices`): ↓ move a seleção
      if (!(await page.evaluate(() => window.__vnbobo?.game?.()?.paused === true))) await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__vnbobo?.game?.()?.paused === true);
      await page.waitForTimeout(300);
      const selBefore = await page.evaluate(
        () => document.querySelector<HTMLElement>('[data-nv-selected="1"]')?.dataset['nvName'] ?? null,
      );
      await page.keyboard.press('ArrowDown');
      // a entrada anda no quadro seguinte do jogo
      await page.waitForTimeout(200);
      const selAfter = await page.evaluate(
        () => document.querySelector<HTMLElement>('[data-nv-selected="1"]')?.dataset['nvName'] ?? null,
      );
      await page.keyboard.press('Escape');
      const defects: string[] = [];
      if (!chaptersFocus) defects.push('capitulos-sem-foco-inicial');
      if (afterQuickSave !== 'quick-menu') defects.push('gravacao-rapida-sem-retorno-de-foco');
      if (back2 !== 'quick-menu') defects.push('historico-sem-retorno-de-foco');
      const noFocus = (d: string): boolean => ['BODY:', 'HTML:', '?:'].some((p) => d.startsWith(p));
      if (noFocus(saveInitial)) defects.push('salvar-sem-foco-inicial');
      if (noFocus(loadInitial)) defects.push('carregar-sem-foco-inicial');
      if (back3 === null) defects.push('carregar-sem-retorno-de-foco');
      if (selBefore === selAfter) defects.push('pausa-desenhada-sem-teclado');
      report['(10)'] = {
        ms: Math.round(performance.now() - t0),
        steps,
        focusAfterQuickSave: afterQuickSave,
        focusAfterBacklog: back2,
        focusAfterLoad: back3,
        chaptersInitialFocus: chaptersFocus,
        saveInitialFocus: saveInitial,
        pausedAfterSaveEsc,
        loadInitialFocus: loadInitial,
        drawnPauseKeyboard: { selBefore, selAfter, moves: selBefore !== selAfter },
      };
      expectDefects('(10)', defects);
      cleanLog(s);
    } finally {
      await s.ctx.close();
    }
  });
});
