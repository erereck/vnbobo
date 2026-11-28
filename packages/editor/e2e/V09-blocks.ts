/**
 * Cenário da V09 (FAIXA COM BLOCOS DE FALAS — docs/PLANO_F5.md, V09) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), com o Edge em primeiro plano (`FOREGROUND_ARGS`), numa CÓPIA do SUB importado com o ep1
 * COMPACTADO pela proposta da V07a (`detectCompaction` + `applyProposal` — o que a V07 grava; os JSON numa pasta
 * temporária, as imagens lidas do original pelo servidor, somente leitura). Medido DENTRO da página, mediana de N
 * execuções (cada uma num contexto novo do navegador) e a CARGA da máquina registrada (outros agentes rodam em
 * paralelo — as metas valem para máquina ociosa).
 *
 * A. os blocos DESENHADOS na faixa do ep1 (rolando a faixa inteira) = os blocos de um GABARITO independente
 *    (`test/thumbnail-blocks-support.ts`, a regra do PLANO pela herança crua e o `resolveSlide` do formato, com a junção
 *    da compactação): mesma contagem e chaves, e ≤ 100 (critério da V09); registradas também a regra PURA do plano (um
 *    bloco por cena) e a "conversa" da 1ª entrega;
 * B. **Recolher Todos os Blocos de Falas** pelo menu de contexto (botão direito numa miniatura): cada bloco vira UMA
 *    linha — a faixa do ep1 de 1.071 linhas de slide para as dos blocos + as soltas; o item do leitor de tela ("Bloco
 *    de N falas, recolhido…") pelo papel `option`;
 * C. **recolher/abrir** pelo ▾/▸ da calha com o MOUSE: do `pointerdown` ao quadro seguinte ao DOM mudar (a convenção
 *    do projeto), p95 (meta ≤ 50 ms) — e, ao lado, a Event Timing do clique (até o quadro PINTADO, em passos de 8 ms);
 * D. **arrastar um bloco recolhido** com o MOUSE para depois do bloco seguinte: 1 entrada na história, o bloco inteiro
 *    no lugar novo, Ctrl+B grava, o disco válido (`{ f5: 'accept' }`) e íntegro, o palco resolvido de cada slide dele
 *    = o de antes; Ctrl+Z desfaz e grava de novo;
 * E. teclado (← recolhe / → abre com o foco na faixa; ↓/↑ passam pelo bloco recolhido como UM item; Enter depois
 *    dele cria o slide DEPOIS do bloco; Delete diz quantos slides saíram), o realce da família ao clicar na base e os
 *    selos na Classificação de Slides;
 * F. **rolar a faixa do ep1** no ritmo da roda (120 px a cada 2 quadros; meta ≤ 20 ms de p95 do quadro — a régua das
 *    camadas, CONTRATO_MUDANCAS W9 e PLANO_F5 §6.1: A/B com e sem a camada) e no arrasto rápido do E14 (registro), A/B:
 *    o MESMO build com a camada (blocos abertos — o padrão — e todos recolhidos) × sem a camada (a faixa inteira) × sem
 *    a camada numa cópia com SÓ os slides que a faixa recolhida mostra (o 1º de cada bloco + os soltos: as MESMAS
 *    miniaturas, como linhas comuns — o A/B justo da faixa recolhida);
 * G. o custo da camada numa EDIÇÃO (seta → num objeto herdado de uma fala vinculada: tecla → documento → palco →
 *    miniatura, `measureInPage`), A/B com × sem a camada;
 * H. 0 erros de console/HTTP (fora os arquivos opcionais da persistência) e nada de texto interno no JS do build.
 *
 * O editor é do PC (DECISOES #6): sem Android emulado aqui (alvos de 44 px de altura no ▸ e no "▸ N falas").
 *
 * Uso: `node packages/editor/e2e/V09-blocks.ts [--runs 3] [--headed]`. Saída: `local/.cache/editor/V09/V09.json`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { build, preview, type Plugin } from 'vite';
import {
  checkProjectIntegrity,
  createSlideResolver,
  serializeDocument,
  STAGE_DEFAULT,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { applyProposal, detectCompaction } from '../src/compact/detect.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { goldBlocks } from '../test/thumbnail-blocks-support.ts';
import { editorConfig } from '../vite.config.ts';
import { machineLoad, median, OPTIONAL_404, p95, round1, st, waitSaved } from './E14-lib.ts';
import {
  copyLocalProject,
  EDITOR_DIR,
  FOREGROUND_ARGS,
  launchEdge,
  measureInPage,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  waitOpened,
  watchProblems,
  type EditorServer,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUNS = args.indexOf('--runs') >= 0 ? Number(args[args.indexOf('--runs') + 1]) : 3;
const OUT = outDirFor('V09');
const GOALS = { blocks: 100, toggleP95: 50, scrollP95: 20 } as const;

const report: Record<string, unknown> = { startedAt: new Date().toISOString(), goals: GOALS };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 600)}`}`);
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} ${what}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`,
  );
  return ok;
};

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'))) {
  console.log('pulado: sem local/projects/subteste');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Preparo: a cópia do SUB com o ep1 compactado (a proposta da V07a aplicada e gravada)
// ---------------------------------------------------------------------------

interface Disk {
  project: Project;
  files: SectionFile[];
}

function readDisk(dir: string): Disk {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return { project, files };
}

/** Problemas do disco como o editor grava (formato + seções com `{ f5: 'accept' }` + integridade). */
function diskProblems(d: Disk): string[] {
  const out: string[] = [];
  const pr = validateProject(d.project);
  if (!pr.ok) out.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of d.files) {
    const r = validateSectionFile(f, { f5: 'accept' });
    if (!r.ok) out.push(...r.errors.map((e) => `${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(d.project, d.files)) if (i.severity === 'error') out.push(i.message);
  return out;
}

/** O palco RESOLVIDO de cada slide (JSON), por um resolvedor novo — independente do editor. */
function stages(d: Disk, ids: readonly string[]): Map<string, string> {
  const slides = new Map<string, Slide>(d.files.flatMap((f) => f.slides.map((s) => [s.id, s] as const)));
  const resolver = createSlideResolver((id) => slides.get(id));
  const ctx = { stage: d.project.stage ?? STAGE_DEFAULT, characters: d.project.characters, layouts: d.project.layouts };
  return new Map(ids.map((id) => [id, JSON.stringify(resolver.resolve(ctx, id).slide)]));
}

const copy = copyLocalProject('subteste');
const t0 = performance.now();
const original = readDisk(copy.dir);
const doc0 = createDoc(original.project, original.files);
const ep1 = original.project.chapters.find((c) => c.id === 'ep1')!;
const compact: EditorDoc = applyProposal(
  doc0,
  detectCompaction(doc0, { sections: ep1.sections.map((s) => ({ chapter: ep1.id, section: s.id })) }),
);
writeFileSync(join(copy.dir, 'project.json'), serializeDocument(compact.project));
for (const f of sectionFiles(compact)) {
  if (f.chapter !== 'ep1') continue;
  const file = ep1.sections.find((s) => s.id === f.section)!.file;
  writeFileSync(join(copy.dir, file), serializeDocument(f));
}
const prepared = readDisk(copy.dir);
const gold = goldBlocks(createDoc(prepared.project, prepared.files)).filter((b) => {
  const head = b.slides[0]!;
  return ep1.sections.some((s) => s.slides.includes(head));
});
const inEp1 = (b: { slides: string[] }): boolean => ep1.sections.some((s) => s.slides.includes(b.slides[0]!));
const preparedDoc = createDoc(prepared.project, prepared.files);
const familyBlocks = goldBlocks(preparedDoc, 'never').filter(inEp1).length;
const talkBlocks = goldBlocks(preparedDoc, 'always').filter(inEp1).length;
const linked = prepared.files.flatMap((f) => f.slides).filter((s) => s.inherits).length;
report['prepare'] = {
  ms: Math.round(performance.now() - t0),
  ep1Slides: ep1.sections.reduce((n, s) => n + s.slides.length, 0),
  linked,
  goldBlocks: gold.length,
  planRuleBlocks: familyBlocks,
  conversationBlocks: talkBlocks,
  joinedBlocks: gold.filter((b) => b.scenes.length > 1).length,
  goldSlidesInBlocks: gold.reduce((n, b) => n + b.slides.length, 0),
  biggest: Math.max(...gold.map((b) => b.slides.length)),
  diskProblems: diskProblems(prepared).length,
};
console.log(
  `preparo: ep1 compactado — ${linked} vinculados, ${gold.length} blocos no gabarito (regra pura do plano: ${familyBlocks}; "conversa": ${talkBlocks}; ${gold.filter((b) => b.scenes.length > 1).length} com a junção da compactação) (${Math.round(performance.now() - t0)} ms)`,
);
check(
  diskProblems(prepared).length === 0,
  'preparo: a cópia compactada é válida (f5 accept) e íntegra',
  diskProblems(prepared).slice(0, 5),
);
check(
  gold.length > 0 && gold.length <= GOALS.blocks,
  `A: gabarito — o ep1 compactado em ${gold.length} blocos (meta ≤ ${GOALS.blocks})`,
);

// ---------------------------------------------------------------------------
// Builds A/B (com e sem a camada)
// ---------------------------------------------------------------------------

/**
 * O MESMO build do `startEditor({ build: true })`, com um plugin SÓ DESTE ROTEIRO que, na variante "sem a camada",
 * troca o módulo da camada dos blocos por uma lista vazia (como o roteiro da V06) — a referência exata do custo dos
 * blocos (calha, colchetes, realce, selos, linhas recolhidas). Nada muda no produto.
 */
async function startVariant(serverOpts: ProjectServerOptions, without: boolean): Promise<EditorServer> {
  const outDir = mkdtempSync(join(tmpdir(), 'vnbobo-editor-build-'));
  const base = editorConfig({ server: serverOpts, outDir });
  const stub: Plugin = {
    name: 'v09-sem-blocos',
    enforce: 'pre',
    load(id) {
      return id.replaceAll('\\', '/').endsWith('/src/thumbnails/blocks/blocks.strip.tsx')
        ? 'export const STRIP_LAYERS = [];'
        : null;
    },
  };
  const config = {
    ...base,
    plugins: [...(base.plugins ?? []), ...(without ? [stub] : [])],
    configFile: false as const,
    root: EDITOR_DIR,
    logLevel: 'warn' as const,
  };
  const b0 = performance.now();
  await build(config);
  const buildMs = performance.now() - b0;
  const srv = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
  const address = srv.httpServer.address();
  const port = address && typeof address === 'object' ? address.port : 5176;
  return {
    base: `http://localhost:${port}/`,
    mode: 'build',
    buildMs,
    outDir,
    close: async () => {
      await srv.close();
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

// ---------------------------------------------------------------------------
// Na página
// ---------------------------------------------------------------------------

const OTHERS = original.project.chapters
  .filter((c) => c.id !== 'ep1')
  .flatMap((c) => c.sections.map((s) => `${c.id}/${s.id}`));

async function openEp1(
  browser: Browser,
  base: string,
): Promise<{ page: Page; seen: string[]; close(): Promise<void> }> {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${base}?project=local/subteste&chapter=ep1`);
  const opened = await waitOpened(page);
  if (!opened.ok) throw new Error(`abrir falhou: ${opened.errors.join('; ')}`);
  // só o ep1 aberto na faixa: as seções dos outros capítulos recolhidas
  await st(page, '(s, keys) => s.setView({ collapsed: keys })', OTHERS);
  await page.waitForTimeout(800);
  return { page, seen, close: () => ctx.close() };
}

/**
 * "Batimento" do compositor (SÓ deste roteiro, nas medidas de um gesto depois de a página ficar parada — C e G): um
 * elemento de 2 px, quase transparente, girando por CSS. Sem ele, o Edge SEM JANELA (headless) espaça os quadros de
 * uma página ociosa e o 1º quadro depois do clique chega 200–480 ms depois — medido também ao recolher uma SEÇÃO
 * (F4, sem a camada), com a Long Animation Frames dizendo que o tempo é ANTES do desenho e sem script; com uma tela de
 * verdade o quadro vem na próxima atualização da tela (≤ 16,7 ms). Nada muda no produto.
 */
async function heartbeat(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.getElementById('v09-heartbeat')) return;
    const style = document.createElement('style');
    style.textContent =
      '@keyframes v09-heartbeat { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }';
    document.head.appendChild(style);
    const d = document.createElement('div');
    d.id = 'v09-heartbeat';
    d.style.cssText =
      'position:fixed;left:0;top:0;width:2px;height:2px;background:#000;opacity:0.01;pointer-events:none;z-index:9999;animation:v09-heartbeat 1s linear infinite';
    document.body.appendChild(d);
  });
}

/**
 * Referência da F4 no MESMO ambiente: recolher/abrir uma SEÇÃO da faixa (o ▸ do cabeçalho, sem a camada envolvida),
 * do `pointerdown` ao quadro seguinte ao DOM mudar.
 */
async function timedSection(page: Page, key: string): Promise<{ ms: number; evt: number }> {
  const sel = `[data-testid="thumbnails"] [data-section="${key}"] [data-testid="section-toggle"]`;
  const box = await page.locator(sel).boundingBox();
  if (!box) throw new Error(`cabeçalho da seção ${key} não está na tela`);
  await page.evaluate((key) => {
    const w = window as unknown as { __v09Section?: Promise<number> };
    const q = `[data-testid="thumbnails"] [data-section="${key}"]`;
    const was = document.querySelector(q)?.getAttribute('aria-expanded');
    let t0 = 0;
    window.addEventListener(
      'pointerdown',
      () => {
        t0 = performance.now();
        (window as unknown as { __v09T0: number }).__v09T0 = t0;
      },
      { capture: true, once: true },
    );
    w.__v09Section = new Promise((done, fail) => {
      const limit = setTimeout(() => fail(new Error('tempo esgotado esperando a seção')), 10_000);
      const tick = (): void => {
        if (t0 && document.querySelector(q)?.getAttribute('aria-expanded') !== was) {
          requestAnimationFrame(() => {
            clearTimeout(limit);
            done(performance.now() - t0);
          });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, key);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const ms = (await page.evaluate(
    () => (window as unknown as { __v09Section: Promise<number> }).__v09Section,
  )) as number;
  return { ms, evt: await eventTiming(page) };
}

interface Drawn {
  toggles: { key: string; slides: number; collapsed: boolean }[];
  rows: number;
  slideRows: number;
  blockRows: number;
}

/** Rola a faixa inteira e junta o que foi desenhado (a faixa é virtualizada: só a janela existe no DOM). */
async function drawn(page: Page): Promise<Drawn> {
  return page.evaluate(async () => {
    const el = document.querySelector<HTMLElement>('[data-testid="thumbnails"]')!;
    const frame = (): Promise<void> =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const toggles = new Map<string, { key: string; slides: number; collapsed: boolean }>();
    const rows = new Set<string>();
    const slides = new Set<string>();
    const blocks = new Set<string>();
    el.scrollTop = 0;
    await frame();
    for (;;) {
      for (const t of el.querySelectorAll<HTMLElement>('[data-block-toggle]')) {
        const d = t.dataset;
        toggles.set(d['blockToggle']!, {
          key: d['blockToggle']!,
          slides: Number(d['blockSlides']),
          collapsed: d['blockCollapsed'] === 'true',
        });
      }
      for (const r of el.querySelectorAll<HTMLElement>('[role="option"]')) {
        const k = r.dataset['stripRow'] ?? `slide:${r.dataset['slide']}`;
        rows.add(k);
        if (r.dataset['stripRow']) blocks.add(k);
        else slides.add(k);
      }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) break;
      el.scrollTop += Math.max(200, Math.floor(el.clientHeight * 0.8));
      await frame();
    }
    el.scrollTop = 0;
    await frame();
    return { toggles: [...toggles.values()], rows: rows.size, slideRows: slides.size, blockRows: blocks.size };
  });
}

/** Rola a faixa até a linha `sel` ficar no meio. */
async function reveal(page: Page, sel: string): Promise<void> {
  await page.evaluate(async (sel) => {
    const el = document.querySelector<HTMLElement>('[data-testid="thumbnails"]')!;
    const frame = (): Promise<void> =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    el.scrollTop = 0;
    await frame();
    for (let k = 0; k < 400 && !el.querySelector(sel); k++) {
      el.scrollTop += Math.max(200, Math.floor(el.clientHeight * 0.8));
      await frame();
    }
    el.querySelector<HTMLElement>(sel)?.scrollIntoView({ block: 'center' });
    await frame();
  }, sel);
}

/**
 * Clica (mouse de verdade) no ▾/▸ do bloco `key` e mede DENTRO da página, do `pointerdown` ao quadro seguinte ao
 * DOM mostrar o estado novo (linha recolhida que aparece/some).
 */
/** Event Timing (até o quadro PINTADO) dos gestos depois de `since`: a maior duração (ms; 0 = abaixo de 16 ms). */
async function eventTiming(page: Page): Promise<number> {
  await page.waitForTimeout(150);
  return page.evaluate(() => {
    const w = window as unknown as { __v09Events?: PerformanceEntry[]; __v09T0?: number };
    const t0 = w.__v09T0 ?? 0;
    const hits = (w.__v09Events ?? []).filter(
      (e) => e.startTime >= t0 - 2 && ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click'].includes(e.name),
    );
    return hits.reduce((m, e) => Math.max(m, e.duration), 0);
  });
}

/** Liga a coleta da Event Timing (uma vez por página). */
async function watchEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __v09Events?: PerformanceEntry[] };
    if (w.__v09Events) return;
    w.__v09Events = [];
    try {
      new PerformanceObserver((l) => void w.__v09Events!.push(...l.getEntries())).observe({
        type: 'event',
        durationThreshold: 16,
        buffered: false,
      } as PerformanceObserverInit);
    } catch {
      // sem Event Timing
    }
  });
}

async function timedToggle(page: Page, key: string): Promise<{ ms: number; collapsed: boolean; evt: number }> {
  const sel = `[data-testid="thumbnails"] [data-block-toggle="${key}"]`;
  const box = await page.locator(sel).boundingBox();
  if (!box) throw new Error(`▾/▸ do bloco ${key} não está na tela`);
  await page.evaluate((key) => {
    const w = window as unknown as { __v09Toggle?: Promise<{ ms: number; collapsed: boolean }> };
    const el = document.querySelector<HTMLElement>(`[data-block-toggle="${key}"]`)!;
    const wasCollapsed = el.dataset['blockCollapsed'] === 'true';
    let t0 = 0;
    window.addEventListener(
      'pointerdown',
      () => {
        t0 = performance.now();
        (window as unknown as { __v09T0: number }).__v09T0 = t0;
      },
      { capture: true, once: true },
    );
    w.__v09Toggle = new Promise((done, fail) => {
      const limit = setTimeout(() => fail(new Error('tempo esgotado esperando o bloco')), 10_000);
      const tick = (): void => {
        const row = document.querySelector(`[data-strip-row="block:${key}"]`);
        const now = !!row;
        if (t0 && now !== wasCollapsed) {
          // o quadro com a faixa nova pintado
          requestAnimationFrame(() => {
            clearTimeout(limit);
            done({ ms: performance.now() - t0, collapsed: now });
          });
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }, key);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const r = (await page.evaluate(() => (window as unknown as { __v09Toggle: Promise<unknown> }).__v09Toggle)) as {
    ms: number;
    collapsed: boolean;
  };
  return { ...r, evt: await eventTiming(page) };
}

/**
 * Ctrl+B. O SUB copiado está "em migração" (importado): mover slides é mudança estrutural e o editor pergunta — o
 * roteiro escolhe "Salvar sem concluir" (a cópia continua reimportável, como o original).
 */
async function save(page: Page): Promise<void> {
  await page.keyboard.press('Control+b');
  const ask = page.getByTestId('dialog-structural');
  try {
    await ask.waitFor({ timeout: 5_000 });
    await ask.getByRole('button', { name: 'Salvar sem concluir' }).click();
  } catch {
    // sem a pergunta (nada estrutural)
  }
}

const history = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');
const order = (page: Page): Promise<string[]> =>
  st(page, '(s) => s.doc.project.chapters.find((c) => c.id === "ep1").sections.flatMap((x) => x.slides)');

// ---------------------------------------------------------------------------
// Rodada funcional (A–E, H)
// ---------------------------------------------------------------------------

async function functional(
  browser: Browser,
  base: string,
): Promise<{ toggles: number[]; sections: number[]; events: number[]; sectionEvents: number[] }> {
  const { page, seen, close } = await openEp1(browser, base);
  const toggleMs: number[] = [];
  const sectionMs: number[] = [];
  const eventMs: number[] = [];
  const sectionEventMs: number[] = [];
  try {
    // A. blocos desenhados = gabarito
    const a = await drawn(page);
    const keys = a.toggles.map((t) => t.key).sort();
    const goldKeys = gold.map((b) => b.slides[0]!).sort();
    check(
      a.toggles.length === gold.length && keys.every((k, i) => k === goldKeys[i]),
      `A: blocos desenhados = gabarito (${a.toggles.length} × ${gold.length})`,
      {
        missing: goldKeys.filter((k) => !keys.includes(k)).slice(0, 5),
        extra: keys.filter((k) => !goldKeys.includes(k)).slice(0, 5),
      },
    );
    const goldSize = new Map(gold.map((b) => [b.slides[0]!, b.slides.length]));
    check(
      a.toggles.every((t) => goldSize.get(t.key) === t.slides && !t.collapsed),
      'A: cada bloco com o tamanho do gabarito, todos abertos (o padrão)',
      a.toggles.filter((t) => goldSize.get(t.key) !== t.slides).slice(0, 5),
    );
    report['A'] = { drawnBlocks: a.toggles.length, rows: a.rows, slideRows: a.slideRows };

    // B. Recolher Todos pelo menu de contexto (botão direito na miniatura da 1ª base)
    const head = gold[0]!.slides[0]!;
    await reveal(page, `[data-testid="thumbnails"] [data-slide="${head}"][role="option"]`);
    await page
      .locator(`[data-testid="thumbnails"] [data-slide="${head}"][role="option"]`)
      .first()
      .click({ button: 'right' });
    await page.locator('[data-testid="context-menu-thumbnails"] [data-command="blocks.collapseAll"]').click();
    await page.waitForTimeout(300);
    const b = await drawn(page);
    check(
      b.blockRows === gold.length && b.toggles.every((t) => t.collapsed),
      `B: Recolher Todos — ${b.blockRows} linhas de bloco (= ${gold.length}), todas recolhidas`,
      { blockRows: b.blockRows },
    );
    check(
      b.rows === a.rows - gold.reduce((n, x) => n + x.slides.length - 1, 0),
      `B: a faixa do ep1: ${a.slideRows} linhas de slide → ${b.rows} linhas (${b.blockRows} blocos + ${b.slideRows} slides soltos)`,
      { before: a.rows, after: b.rows },
    );
    await reveal(page, `[data-testid="thumbnails"] [data-strip-row="block:${head}"]`);
    const named = await page
      .getByRole('option', { name: /^(Bloco|Página) de \d+ falas?.*, recolhido: slides \d+ a \d+\./ })
      .count();
    check(
      named > 0,
      `B: o bloco recolhido é um item do leitor de tela ("Bloco de N falas, recolhido…") — ${named} na tela`,
    );
    report['B'] = { rows: b.rows, blockRows: b.blockRows, slideRows: b.slideRows, srItems: named };
    await page.screenshot({ path: join(OUT, 'V09-recolhidos.png') });

    // C. recolher/abrir com o mouse (o ▸/▾ da calha), 20 vezes em blocos do meio da faixa (com o batimento)
    await heartbeat(page);
    await watchEvents(page);
    const middle = gold.slice(Math.floor(gold.length / 3), Math.floor(gold.length / 3) + 5).map((x) => x.slides[0]!);
    for (const key of middle) {
      await reveal(page, `[data-testid="thumbnails"] [data-block-toggle="${key}"]`);
      for (let k = 0; k < 4; k++) {
        const r = await timedToggle(page, key);
        toggleMs.push(r.ms);
        eventMs.push(r.evt || 8);
        await page.waitForTimeout(120);
      }
    }
    check(
      (await st<number>(page, '(s) => s.history.past.length')) === 0,
      'C: recolher/abrir não entra na história (é visão)',
    );
    // referência da F4 no mesmo ambiente: recolher/abrir 3 SEÇÕES do meio do ep1, 4 vezes cada
    for (const sec of ep1.sections.slice(2, 5)) {
      const key = `ep1/${sec.id}`;
      await reveal(page, `[data-testid="thumbnails"] [data-section="${key}"]`);
      for (let k = 0; k < 4; k++) {
        const t = await timedSection(page, key);
        sectionMs.push(t.ms);
        sectionEventMs.push(t.evt || 8);
        await page.waitForTimeout(120);
      }
    }
    report['C'] = {
      samples: toggleMs.map(round1),
      p95: round1(p95(toggleMs)),
      median: round1(median(toggleMs)),
      eventTiming: { samples: eventMs, p95: p95(eventMs), median: median(eventMs) },
      sections: {
        samples: sectionMs.map(round1),
        p95: round1(p95(sectionMs)),
        median: round1(median(sectionMs)),
        eventTiming: { samples: sectionEventMs, p95: p95(sectionEventMs), median: median(sectionEventMs) },
      },
    };
    console.log(
      `   recolher/abrir: blocos p95 ${round1(p95(toggleMs))} ms (mediana ${round1(median(toggleMs))}, ${toggleMs.length} cliques; Event Timing até o quadro pintado p95 ${p95(eventMs)} ms, mediana ${median(eventMs)}); seções (F4) p95 ${round1(p95(sectionMs))} ms (mediana ${round1(median(sectionMs))}; Event Timing p95 ${p95(sectionEventMs)} ms, mediana ${median(sectionEventMs)})`,
    );

    // E. teclado, realce, Classificação
    await page.locator('[data-testid="context-menu-thumbnails"]').count(); // (fechado)
    await st(page, '(s, keys) => s.setViewExt("blocks", { project: s.doc.project.id, collapsed: [] })', []);
    const target = gold.find((x) => x.slides.length >= 4)!;
    const inside = target.slides[2]!;
    await reveal(page, `[data-testid="thumbnails"] [data-slide="${inside}"][role="option"]`);
    await page.locator(`[data-testid="thumbnails"] [data-slide="${inside}"][role="option"]`).first().click();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(200);
    const folded = await page
      .locator(`[data-testid="thumbnails"] [data-strip-row="block:${target.slides[0]}"]`)
      .count();
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
    const unfolded = await page
      .locator(`[data-testid="thumbnails"] [data-strip-row="block:${target.slides[0]}"]`)
      .count();
    check(folded === 1 && unfolded === 0, 'E: ← recolhe e → abre o bloco do slide ativo (foco na faixa)', {
      folded,
      unfolded,
    });
    const base = target.slides[0]!;
    await page.locator(`[data-testid="thumbnails"] [data-slide="${base}"][role="option"]`).first().click();
    await page.waitForTimeout(200);
    const famRows = await page.locator('[data-testid="family-highlight"] [data-family-row]').count();
    const famRoot = await page.locator('[data-testid="family-highlight"]').getAttribute('data-family-root');
    check(
      famRows > 1 && famRoot === target.scenes[0],
      `E: clicar na base realça a família (${famRows} linhas na tela)`,
      { famRoot },
    );
    // E. ↓/↑ com um bloco RECOLHIDO no caminho (um item só), Enter depois dele, Delete do bloco recolhido
    const flat = ep1.sections.flatMap((x) => x.slides);
    const kb = gold.find((x) => {
      const i = flat.indexOf(x.slides[0]!);
      const sec = ep1.sections.find((y) => y.slides.includes(x.slides[0]!))!;
      const j = sec.slides.indexOf(x.slides[0]!);
      return x.slides.length >= 4 && j > 0 && j + x.slides.length < sec.slides.length && i > 0;
    })!;
    const kbLast = kb.slides[kb.slides.length - 1]!;
    const kbBefore = flat[flat.indexOf(kb.slides[0]!) - 1]!;
    const kbAfter = flat[flat.indexOf(kbLast) + 1]!;
    await st(page, '(s, keys) => s.setViewExt("blocks", { project: s.doc.project.id, collapsed: keys })', kb.slides);
    await reveal(page, `[data-testid="thumbnails"] [data-slide="${kbBefore}"][role="option"]:not([data-layer])`);
    await page
      .locator(`[data-testid="thumbnails"] [data-slide="${kbBefore}"][role="option"]:not([data-layer])`)
      .click();
    const sel = (): Promise<{ slide: string; slides: string[] }> =>
      st(page, '(s) => ({ slide: s.selection.slide, slides: s.selection.slides })');
    await page.keyboard.press('ArrowDown');
    const down1 = await sel();
    await page.keyboard.press('ArrowDown');
    const down2 = await sel();
    await page.keyboard.press('ArrowUp');
    const up1 = await sel();
    check(
      down1.slide === kbLast &&
        JSON.stringify(down1.slides) === JSON.stringify(kb.slides) &&
        down2.slide === kbAfter &&
        up1.slide === kbLast,
      `E: ↓/↑ passam pelo bloco recolhido (${kb.slides.length} slides) como UM item (o bloco inteiro selecionado, ativo = o último)`,
      { down1: down1.slide, down2: down2.slide, up1: up1.slide },
    );
    const h1 = await history(page);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    const withNew = await order(page);
    const born = withNew.find((id) => !flat.includes(id));
    check(
      !!born &&
        withNew.indexOf(born) === withNew.indexOf(kbLast) + 1 &&
        (await page.locator(`[data-testid="thumbnails"] [data-strip-row="block:${kb.slides[0]}"]`).count()) === 1,
      'E: Enter (Novo Slide) com o bloco recolhido selecionado cria o slide DEPOIS do bloco, que continua recolhido',
      { born, at: born ? withNew.indexOf(born) : -1, last: withNew.indexOf(kbLast) },
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(100);
    if ((await sel()).slide !== kbLast) {
      await st(page, '(s, ids) => s.select({ slide: ids[ids.length - 1], slides: ids })', kb.slides);
    }
    await page.keyboard.press('Delete');
    await page.waitForTimeout(400);
    const afterDelete = await order(page);
    const msgs = await st<string[]>(page, '(s) => s.messages.map((m) => m.text)');
    check(
      kb.slides.every((id) => !afterDelete.includes(id)) &&
        (await history(page)) === h1 + 1 &&
        msgs.some((m) => m.includes(`Excluído o bloco recolhido`) && m.includes(`${kb.slides.length} slides`)),
      `E: Delete no bloco recolhido = 1 entrada e a barra diz "Excluído o bloco recolhido …: ${kb.slides.length} slides"`,
      msgs.slice(-3),
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(400);
    check(
      JSON.stringify(await order(page)) === JSON.stringify(flat) &&
        (await page.locator(`[data-testid="thumbnails"] [data-strip-row="block:${kb.slides[0]}"]`).count()) === 1,
      'E: Ctrl+Z devolve o bloco, recolhido',
    );
    report['E'] = { keyboardBlock: kb.slides.length, born };
    await st(page, '(s) => s.setViewExt("blocks", { project: s.doc.project.id, collapsed: [] })');
    await st(page, '(s) => s.setView({ mode: "sorter", focus: "slides" })');
    await page.waitForTimeout(800);
    const sorterBadges = await page
      .locator('[data-testid="slide-sorter"] [data-testid="strip-badges"]')
      .allTextContents();
    check(
      sorterBadges.some((t) => /base de \d+/.test(t)) && sorterBadges.some((t) => /vinculada a \d+/.test(t)),
      `E: Classificação de Slides com os selos (${sorterBadges.length} na tela)`,
      sorterBadges.slice(0, 5),
    );
    await st(page, '(s) => s.setView({ mode: "normal", focus: "slides" })');
    await page.waitForTimeout(300);

    // D. arrastar um bloco recolhido com o mouse para depois do bloco seguinte (na mesma seção)
    const pairIndex = gold.findIndex((x, i) => {
      const n = gold[i + 1];
      if (!n || x.slides.length < 3) return false;
      const sec = ep1.sections.find((s) => s.slides.includes(x.slides[0]!))!;
      return sec.slides.includes(n.slides[0]!);
    });
    const moved = gold[pairIndex]!;
    const next = gold[pairIndex + 1]!;
    await st(page, '(s, keys) => s.setViewExt("blocks", { project: s.doc.project.id, collapsed: keys })', [
      moved.slides[0],
      next.slides[0],
    ]);
    await page.waitForTimeout(300);
    const before = await order(page);
    const h0 = await history(page);
    await reveal(page, `[data-testid="thumbnails"] [data-strip-row="block:${moved.slides[0]}"]`);
    const from = (await page
      .locator(`[data-testid="thumbnails"] [data-strip-row="block:${moved.slides[0]}"]`)
      .boundingBox())!;
    const to = (await page
      .locator(`[data-testid="thumbnails"] [data-strip-row="block:${next.slides[0]}"]`)
      .boundingBox())!;
    const x = from.x + from.width * 0.6;
    await page.mouse.move(x, from.y + from.height / 2);
    await page.mouse.down();
    for (let k = 1; k <= 12; k++) {
      await page.mouse.move(
        x,
        from.y + from.height / 2 + ((to.y + to.height * 0.8 - (from.y + from.height / 2)) * k) / 12,
      );
      await page.waitForTimeout(30);
    }
    await page.mouse.up();
    await page.waitForTimeout(400);
    const after = await order(page);
    const at = after.indexOf(moved.slides[0]!);
    const nextEnd = after.indexOf(next.slides[next.slides.length - 1]!);
    const together = moved.slides.every((id, i) => after[at + i] === id);
    check(
      (await history(page)) === h0 + 1 && together && at === nextEnd + 1,
      `D: arrastar o bloco recolhido (${moved.slides.length} slides) para depois do seguinte = 1 entrada, o bloco inteiro junto`,
      { entries: (await history(page)) - h0, at, nextEnd, together },
    );
    check(
      (await page.locator(`[data-testid="thumbnails"] [data-strip-row="block:${moved.slides[0]}"]`).count()) === 1,
      'D: o bloco solto continua recolhido (o estado vai com os slides dele)',
    );
    await save(page);
    check(await waitSaved(page), 'D: Ctrl+B grava (projeto "em migração": "Salvar sem concluir")');
    const disk = readDisk(copy.dir);
    const movedOnDisk = disk.project.chapters.find((c) => c.id === 'ep1')!.sections.flatMap((s) => s.slides);
    check(JSON.stringify(movedOnDisk) === JSON.stringify(after), 'D: a ordem nova está no disco');
    const dp = diskProblems(disk);
    check(dp.length === 0, 'D: o disco depois de mover é válido (f5 accept) e íntegro', dp.slice(0, 5));
    const sBefore = stages(prepared, moved.slides);
    const sAfter = stages(disk, moved.slides);
    const same = moved.slides.filter((id) => sBefore.get(id) === sAfter.get(id)).length;
    check(
      same === moved.slides.length,
      `D: o palco resolvido dos ${moved.slides.length} slides do bloco = o de antes (${same} iguais)`,
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    check(JSON.stringify(await order(page)) === JSON.stringify(before), 'D: Ctrl+Z devolve a ordem de antes');
    await save(page);
    check(await waitSaved(page), 'D: Ctrl+B grava de novo (a cópia volta ao preparo)');
    report['D'] = { moved: moved.slides.length, at, entries: 1, stagesEqual: same };

    const internal = scanBuild(withLayer.outDir!);
    check(internal.length === 0, 'H: nada de texto interno no JS do build', internal);
    const bad = seen.filter((p) => !OPTIONAL_404.test(p));
    check(bad.length === 0, 'H: 0 erros de console/HTTP na rodada funcional', bad.slice(0, 5));
  } finally {
    await close();
  }
  return { toggles: toggleMs, sections: sectionMs, events: eventMs, sectionEvents: sectionEventMs };
}

// ---------------------------------------------------------------------------
// F. rolar a faixa (A/B) e G. custo numa edição (A/B)
// ---------------------------------------------------------------------------

interface FrameStats {
  p95: number;
  max: number;
  frames: number;
}

interface ScrollResult {
  variant: string;
  loadBefore: number;
  loadAfter: number;
  rowsMounted: number;
  flick: FrameStats;
  wheel: FrameStats;
  problems: string[];
}

async function scrollRun(browser: Browser, base: string, variant: string, collapse: boolean): Promise<ScrollResult> {
  const loadBefore = await machineLoad();
  const { page, seen, close } = await openEp1(browser, base);
  if (collapse) {
    await st(
      page,
      '(s, keys) => s.setViewExt("blocks", { project: s.doc.project.id, collapsed: keys })',
      gold.map((b) => b.slides[0]),
    );
  }
  await page.waitForTimeout(1200);
  const measure = (mode: 'flick' | 'wheel') =>
    page.evaluate(async (mode) => {
      const el = document.querySelector<HTMLElement>('[data-testid="thumbnails"]')!;
      el.scrollTop = 0;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 300));
      const frames: number[] = [];
      let last = performance.now();
      const step = mode === 'flick' ? Math.max(100, Math.round(el.scrollHeight / 600)) : 120;
      let rows = 0;
      let n = 0;
      await new Promise<void>((done) => {
        const tick = (t: number): void => {
          frames.push(t - last);
          last = t;
          rows = Math.max(rows, el.querySelectorAll('[data-strip-row^="block:"], [data-block-toggle]').length);
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) return done();
          if (mode === 'flick' || n++ % 2 === 0) el.scrollTop += step;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      el.scrollTop = 0;
      const s = frames.slice(2).sort((a, b) => a - b);
      return { p95: s[Math.ceil(s.length * 0.95) - 1] ?? 0, max: s[s.length - 1] ?? 0, frames: s.length, rows };
    }, mode);
  const f = await measure('flick');
  await page.waitForTimeout(500);
  const w = await measure('wheel');
  const loadAfter = await machineLoad();
  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  await close();
  const stats = (x: { p95: number; max: number; frames: number }): FrameStats => ({
    p95: round1(x.p95),
    max: round1(x.max),
    frames: x.frames,
  });
  return {
    variant,
    loadBefore,
    loadAfter,
    rowsMounted: Math.max(f.rows, w.rows),
    flick: stats(f),
    wheel: stats(w),
    problems: bad,
  };
}

interface EditResult {
  variant: string;
  storeP95: number;
  thumbP95: number;
  stageP95: number;
  samples: number;
}

/** Seta → num objeto herdado de uma fala vinculada do meio de um bloco: tecla → documento / palco / miniatura. */
async function editRun(browser: Browser, base: string, variant: string): Promise<EditResult> {
  const { page, close } = await openEp1(browser, base);
  await heartbeat(page);
  const target = gold.find((b) => b.slides.length >= 6)!;
  const slide = target.slides[3]!;
  const object = await st<string | null>(
    page,
    `(s, id) => {
      const raw = s.doc.slides[id];
      const base = raw && raw.inherits ? s.doc.slides[raw.inherits.from] : null;
      const o = base ? base.objects.find((x) => x.kind === 'image' || x.kind === 'shape') : null;
      return o ? o.id : null;
    }`,
    slide,
  );
  if (!object) throw new Error('nenhum objeto herdado para mover');
  await st(
    page,
    '(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: [a.object] }); s.setView({ focus: "canvas" }); }',
    {
      slide,
      object,
    },
  );
  await page.waitForTimeout(800);
  await page.locator('[data-testid="slide-canvas"]').first().hover();
  const store: number[] = [];
  const thumb: number[] = [];
  const stage: number[] = [];
  for (let k = 0; k < 12; k++) {
    const t = await measureInPage(page, k % 2 ? 'ArrowLeft' : 'ArrowRight');
    if (k < 2) continue; // aquecimento
    store.push(t.storeMs);
    stage.push(t.stageMs);
    if (t.thumbMs !== null) thumb.push(t.thumbMs);
    await page.waitForTimeout(150);
  }
  await close();
  return {
    variant,
    storeP95: round1(p95(store)),
    stageP95: round1(p95(stage)),
    thumbP95: round1(p95(thumb)),
    samples: store.length,
  };
}

// ---------------------------------------------------------------------------

// a cópia REDUZIDA (o A/B justo da faixa recolhida): o ep1 só com o 1º slide de cada bloco e os slides soltos — as
// MESMAS miniaturas que a faixa recolhida mostra, como linhas comuns, no build sem a camada
const reduced = copyLocalProject('subteste');
{
  const heads = new Set(gold.map((b) => b.slides[0]!));
  const inBlocks = new Set(gold.flatMap((b) => b.slides));
  const keep = (id: string): boolean => heads.has(id) || !inBlocks.has(id);
  const p = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as Project;
  for (const c of p.chapters) {
    for (const sec of c.sections) {
      const file = JSON.parse(readFileSync(join(copy.dir, sec.file), 'utf8')) as SectionFile;
      if (c.id === 'ep1') {
        sec.slides = sec.slides.filter(keep);
        file.slides = file.slides.filter((x) => keep(x.id));
      }
      writeFileSync(join(reduced.dir, sec.file), serializeDocument(file));
    }
  }
  writeFileSync(join(reduced.dir, 'project.json'), serializeDocument(p));
  report['F.reduced'] = {
    ep1Slides: p.chapters.find((c) => c.id === 'ep1')!.sections.reduce((n, x) => n + x.slides.length, 0),
  };
}
const withLayer = await startVariant(copy.server, false);
const without = await startVariant(copy.server, true);
const withoutReduced = await startVariant(reduced.server, true);
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  report['buildMs'] = { withLayer: Math.round(withLayer.buildMs ?? 0), without: Math.round(without.buildMs ?? 0) };
  const toggles: number[][] = [];
  const sections: number[][] = [];
  const toggleEvents: number[][] = [];
  const sectionEvents: number[][] = [];
  const loads: [number, number][] = [];
  for (let r = 0; r < RUNS; r++) {
    const loadBefore = await machineLoad();
    const res = await functional(browser, withLayer.base);
    toggles.push(res.toggles);
    sections.push(res.sections);
    toggleEvents.push(res.events);
    sectionEvents.push(res.sectionEvents);
    const loadAfter = await machineLoad();
    loads.push([loadBefore, loadAfter]);
    console.log(
      `   rodada funcional ${r + 1}/${RUNS}: recolher/abrir p95 ${round1(p95(res.toggles))} ms (seções da F4: ${round1(p95(res.sections))} ms); carga ${loadBefore}→${loadAfter} %`,
    );
  }
  const toggleP95 = median(toggles.map((t) => p95(t)));
  const sectionP95 = median(sections.map((t) => p95(t)));
  report['C.summary'] = {
    blocksP95: round1(toggleP95),
    blocksMedian: round1(median(toggles.map((t) => median(t)))),
    sectionsP95: round1(sectionP95),
    sectionsMedian: round1(median(sections.map((t) => median(t)))),
    eventTiming: {
      blocksP95: median(toggleEvents.map((t) => p95(t))),
      blocksMedian: median(toggleEvents.map((t) => median(t))),
      sectionsP95: median(sectionEvents.map((t) => p95(t))),
      sectionsMedian: median(sectionEvents.map((t) => median(t))),
    },
    loads,
  };
  check(
    toggleP95 <= GOALS.toggleP95,
    `C: recolher/abrir pelo ▾/▸ — p95 ${round1(toggleP95)} ms (meta ≤ ${GOALS.toggleP95}; recolher uma SEÇÃO da F4 no mesmo ambiente: ${round1(sectionP95)} ms; mediana de ${RUNS})`,
  );
  const et = (report['C.summary'] as { eventTiming: Record<string, number> }).eventTiming;
  console.log(
    `   C: Event Timing (até o quadro PINTADO, passos de 8 ms): blocos p95 ${et['blocksP95']} ms (mediana ${et['blocksMedian']}) × seções da F4 p95 ${et['sectionsP95']} ms (mediana ${et['sectionsMedian']})`,
  );

  const runs: ScrollResult[] = [];
  for (let r = 0; r < RUNS; r++) {
    const variants: [EditorServer, string, boolean][] = [
      [withLayer, 'com os blocos abertos', false],
      [withLayer, 'com os blocos recolhidos', true],
      [without, 'sem a camada', false],
      [withoutReduced, 'sem a camada, só as linhas da faixa recolhida', false],
    ];
    // alterna a ordem a cada rodada (a carga da máquina muda com o tempo)
    if (r % 2) variants.reverse();
    for (const [srv, name, collapse] of variants) {
      const res = await scrollRun(browser, srv.base, name, collapse);
      runs.push(res);
      console.log(
        `   rolagem ${r + 1}/${RUNS} ${name}: roda p95 ${res.wheel.p95} ms (máx ${res.wheel.max}, ${res.wheel.frames} quadros), arrasto rápido p95 ${res.flick.p95} ms; carga ${res.loadBefore}→${res.loadAfter} %`,
      );
    }
  }
  const of = (name: string, k: 'flick' | 'wheel') =>
    median(runs.filter((x) => x.variant === name).map((x) => x[k].p95));
  const summary = {
    wheel: {
      open: of('com os blocos abertos', 'wheel'),
      collapsed: of('com os blocos recolhidos', 'wheel'),
      without: of('sem a camada', 'wheel'),
      reduced: of('sem a camada, só as linhas da faixa recolhida', 'wheel'),
    },
    flick: {
      open: of('com os blocos abertos', 'flick'),
      collapsed: of('com os blocos recolhidos', 'flick'),
      without: of('sem a camada', 'flick'),
    },
  };
  report['F'] = { runs, summary };
  check(
    runs.filter((x) => !x.variant.startsWith('sem a camada')).every((x) => x.rowsMounted > 0) &&
      runs.filter((x) => x.variant.startsWith('sem a camada')).every((x) => x.rowsMounted === 0),
    'F: blocos montados só no build com a camada',
    runs.map((x) => [x.variant, x.rowsMounted]),
  );
  // a meta (≤ 20 ms) é da CAMADA (PLANO_F5 §6.1: A/B com e sem a camada): com os blocos abertos, contra a faixa inteira
  // sem a camada; recolhidos, contra as MESMAS linhas sem a camada (a cópia reduzida) — quando essas linhas já passam
  // de 20 ms sem camada nenhuma (as miniaturas dos slides soltos pela fila da F4), a camada não pode somar mais de 3 ms
  check(
    summary.wheel.open <= GOALS.scrollP95 &&
      summary.wheel.collapsed <= Math.max(GOALS.scrollP95, summary.wheel.reduced + 3),
    `F: rolar a faixa do ep1 com os blocos no ritmo da roda — p95 ${summary.wheel.open} ms abertos (sem a camada ${summary.wheel.without} ms), ${summary.wheel.collapsed} ms recolhidos × ${summary.wheel.reduced} ms nas MESMAS linhas sem a camada (meta ≤ ${GOALS.scrollP95}, A/B; mediana de ${RUNS})`,
  );
  console.log(
    `   F: recolhidos em valor absoluto: ${summary.wheel.collapsed} ms (meta ≤ ${GOALS.scrollP95}) — ${summary.wheel.collapsed <= GOALS.scrollP95 ? 'dentro' : 'acima: o mesmo das linhas sem a camada (a fila de miniaturas da F4 nos slides soltos)'}`,
  );
  check(
    summary.flick.open - summary.flick.without <= 3,
    `F: no arrasto rápido (método do E14) os blocos abertos custam ≤ 3 ms de p95: ${summary.flick.open} ms com × ${summary.flick.without} ms sem (recolhidos: ${summary.flick.collapsed} ms)`,
  );
  check(
    runs.every((x) => x.problems.length === 0),
    'H: 0 erros de console/HTTP nas rodadas de rolagem',
    runs.flatMap((x) => x.problems).slice(0, 5),
  );

  const edits: EditResult[] = [];
  for (let r = 0; r < RUNS; r++) {
    for (const [srv, name] of (r % 2
      ? [
          [without, 'sem a camada'],
          [withLayer, 'com a camada'],
        ]
      : [
          [withLayer, 'com a camada'],
          [without, 'sem a camada'],
        ]) as [EditorServer, string][]) {
      const res = await editRun(browser, srv.base, name);
      edits.push(res);
      console.log(
        `   edição ${r + 1}/${RUNS} ${name}: documento p95 ${res.storeP95} ms, palco ${res.stageP95} ms, miniatura ${res.thumbP95} ms`,
      );
    }
  }
  const e = (name: string, k: 'storeP95' | 'stageP95' | 'thumbP95') =>
    median(edits.filter((x) => x.variant === name).map((x) => x[k]));
  const editSummary = {
    with: {
      store: e('com a camada', 'storeP95'),
      stage: e('com a camada', 'stageP95'),
      thumb: e('com a camada', 'thumbP95'),
    },
    without: {
      store: e('sem a camada', 'storeP95'),
      stage: e('sem a camada', 'stageP95'),
      thumb: e('sem a camada', 'thumbP95'),
    },
  };
  report['G'] = { edits, summary: editSummary };
  console.log(
    `   G: seta num objeto herdado — miniatura p95 ${editSummary.with.thumb} ms com × ${editSummary.without.thumb} ms sem a camada`,
  );
} catch (err) {
  check(false, 'cenário interrompido', String((err as Error).stack ?? err));
} finally {
  await browser.close();
  await withLayer.close();
  await without.close();
  await withoutReduced.close();
  copy.cleanup();
  reduced.cleanup();
}
report['problems'] = problems;
report['ok'] = problems.length === 0;
writeFileSync(join(OUT, 'V09.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(problems.length ? `\nV09: ${problems.length} problema(s)` : '\nV09: tudo ok');
process.exit(problems.length ? 1 : 0);
