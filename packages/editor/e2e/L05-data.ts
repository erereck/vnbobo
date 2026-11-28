/**
 * VARIÁVEIS E DADOS EM GRADE (PLANO_F6 L05) no MICROSOFT EDGE instalado, BUILD DE PRODUÇÃO (`e2e/support.ts`),
 * pelos RÓTULOS visíveis (regra 13):
 *
 * Fase A — projeto SINTÉTICO (a fixture `minimal` copiada, com uma tabela "loja" em lista, uma "grande" de 1.000
 * linhas × 5 colunas, um rótulo `Preço: {table("loja", "Maçã", "price")}` e os minigames Loja/Deck da engine):
 * - A.1 passo 1 (Anexo A): Jogo › Variáveis › campo Nome › "Placar" › Adicionar — cliques contados;
 * - (g) colar 3 linhas de planilha no campo Nome: as válidas viram variáveis numa entrada, a de nome inválido fica
 *   VERMELHA e não grava; (f) teclado de planilha na grade de Variáveis (setas, Tab, F2, Enter, Esc, Ctrl+Z);
 * - Jogo › Dados: (c) rolar a tabela de 1.000 linhas (CPU da página por quadro pelo trace do Edge, trabalho por
 *   passo de rolagem e intervalo entre quadros ao lado de um laço de controle, p95)
 *   e editar uma célula (Enter → documento + redesenho); (b) colar 200 × 5 de TSV numa tabela nova pela área de
 *   transferência REAL (Ctrl+V), 3 vezes (p95), 1 entrada de desfazer cada, tipos inferidos; (f) teclado com
 *   acentos ("Maçã") digitado de verdade; (d) mudar o preço da Maçã SEM salvar e abrir a prévia (F5): o rótulo
 *   mostra o preço novo? (depende do pedido à L01 — o resultado vai para o resumo) e a janela avisa enquanto não;
 *   (e) renomear a tabela "loja" troca o `table(…)` do rótulo, a configuração da Loja e o PADRÃO do Deck numa
 *   entrada; (i) Pesquisar comandos: "tabela", "dados", "planilha" → Dados entre os 3 primeiros;
 * - correção final: a grade SEGUE A LINHA (Variáveis "Por nome" + renomear + Tab Tab + valor; Dados "Inserir linha →
 *   chave → Tab → valor" e trocar a chave para o fim), milhar pt-BR ("1.500"), F2 + Enter sem mudar nada não grava, o
 *   foco fica na grade depois de renomear/desfazer o renomear, a coluna lateral não rola, Importar .csv em
 *   Windows-1252 e SALVAR depois de colar/importar (grava, com a ordem das colunas — a lógica da F6 grava desde a W13
 *   onda 1), os minigames nos Usos;
 * Fase toque — contexto com `hasTouch` (`pointer: coarse`): Fechar, a forma da nova tabela, ▾ das colunas, linhas e
 *   cabeçalho com ≥ 44 px;
 * Fase B — cópia do SUB (se `local/` existir): Jogo › Dados mostra as 4 tabelas com 66 × 4, 17 × 3, 5 × 2, 10 × 1;
 *   editar uma célula e desfazer, Salvar: os arquivos `data/*.json` ficam byte a byte iguais; Variáveis: Vida,
 *   maze_keys e maze_used com 1 uso (os minigames) e excluir Vida recusado.
 *
 * 0 erro de console/página/HTTP; 0 texto interno no JS. Uso: `node packages/editor/e2e/L05-data.ts [--headed]
 * [--skip-sub]` — resumo e prints em `local/.cache/editor/L05/`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright-core';
import {
  copyLocalProject,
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
const outDir = outDirFor('L05');
const summary: Record<string, unknown> = { at: new Date().toISOString() };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): void => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : `: ${JSON.stringify(detail)}`}`);
};

// --- projeto sintético -------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l05-e2e-'));
const dir = join(root, 'dados');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), dir, { recursive: true });
{
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Record<string, unknown>;
  pj['id'] = 'dados';
  pj['tables'] = [
    { id: 'loja', file: 'data/loja.json', key: 'name', description: 'Preços da loja' },
    { id: 'grande', file: 'data/grande.json', description: 'Tabela grande (sintética)' },
    { id: 'armas', file: 'data/armas.json', description: 'Cada linha tem um nome (forma objeto)' },
  ];
  pj['modules'] = [
    { id: 'loja', entry: 'builtin:shop', title: 'Loja', config: { table: 'loja', money: 'money' } },
    { id: 'deck', entry: 'builtin:deck', title: 'Deck', config: { list: 'cards' } },
  ];
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
  const secPath = join(dir, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as { slides: { id: string; objects: unknown[] }[] };
  sec.slides[0]!.objects.push({
    id: 'demo.s256/90',
    name: 'Preço',
    kind: 'control',
    x: 40,
    y: 400,
    w: 520,
    h: 80,
    control: { type: 'label', text: 'Preço: {table("loja", "Maçã", "price")}' },
  });
  writeFileSync(secPath, JSON.stringify(sec, null, 2));
  const data = join(dir, 'data');
  mkdirSync(data, { recursive: true });
  writeFileSync(
    join(data, 'loja.json'),
    JSON.stringify(
      [
        { name: 'Maçã', price: 500 },
        { name: 'Faca', price: 350 },
        { name: 'Mapa', price: 120 },
      ],
      null,
      2,
    ),
  );
  writeFileSync(
    join(data, 'armas.json'),
    JSON.stringify({ Arco: { dano: 3, preco: 10 }, Machado: { dano: 7, preco: 20 } }, null, 2),
  );
  const big: Record<string, unknown> = {};
  for (let i = 0; i < 1000; i++)
    big[`linha ${String(i).padStart(4, '0')}`] = { a: i, b: `texto ${i}`, c: i % 2 === 0, d: i * 1.5, e: `x${i % 13}` };
  writeFileSync(join(data, 'grande.json'), JSON.stringify(big, null, 2));
}

type Json = Record<string, unknown>;
/** Lê do store do editor na página. */
const st = <T>(page: Page, fn: string): Promise<T> =>
  page.evaluate((src) => {
    const s = (
      window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
    ).__vnboboEditor.store.getState();
    return new Function('s', `return (${src})(s)`)(s) as unknown;
  }, fn) as Promise<T>;

const history = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');
const p95 = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(s.length * 0.95) - 1)] ?? NaN;
};
const round = (x: number): number => Math.round(x * 10) / 10;

/** Evento do trace do Edge (só o que a conta usa). */
interface TraceEvent {
  readonly name?: string;
  readonly pid?: number;
  readonly tid?: number;
  readonly ts?: number;
  readonly tts?: number;
}

/**
 * CPU da thread principal da página entre marcas de quadro consecutivas (`performance.mark(<prefixo><i>)` logo no
 * começo de cada `requestAnimationFrame`): Δ`tts` (tempo de CPU da thread, µs) → ms, em ordem.
 */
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

/** Põe texto na área de transferência REAL (permissão dada ao contexto). */
async function setClipboard(page: Page, text: string): Promise<void> {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
}

async function openRibbon(page: Page, tab: string): Promise<void> {
  await page.getByRole('tab', { name: tab, exact: true }).click();
  await page.waitForTimeout(150);
}

const ribbonButton = (page: Page, name: string) =>
  page.locator('[data-testid="ribbon"] [role="toolbar"]').getByRole('button', { name, exact: true });

/** Respostas 404 de `data/` vistas por página (a prévia lendo uma tabela não salva — pedido à L01). */
const notFound = new WeakMap<Page, number>();
const seen404 = (page: Page): number => notFound.get(page) ?? 0;
/** Arquivos cujo 404 é o efeito CONHECIDO do pedido pendente (registrado no resumo, não conta como problema). */
const knownPending: string[] = [];

/** Erros de console/página/HTTP de cada fase (guardados mesmo se a fase parar no meio). */
const seenA: string[] = [];
const seenB: string[] = [];

async function phaseA(context: BrowserContext, base: string): Promise<void> {
  const page = await context.newPage();
  const seen = watchProblems(page);
  const sync = setInterval(() => seenA.splice(0, seenA.length, ...seen), 200);
  page.on('response', (r) => {
    if (r.status() === 404 && r.url().includes('/data/')) notFound.set(page, seen404(page) + 1);
  });
  page.on('close', () => clearInterval(sync));
  await page.goto(`${base}?project=local/dados`);
  const opened = await waitOpened(page);
  check(opened.ok, 'abertura do projeto sintético', opened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });

  // --- A.1 passo 1: criar a variável (cliques contados) ------------------------------------------------------
  let clicks = 0;
  await openRibbon(page, 'Jogo');
  clicks++;
  await ribbonButton(page, 'Variáveis').click();
  clicks++;
  const pane = page.getByTestId('variables-pane');
  await pane.getByLabel('Nome da nova variável').click();
  clicks++;
  await page.keyboard.type('Placar');
  await pane.getByRole('button', { name: 'Adicionar' }).click();
  clicks++;
  const placar = await st<Json | null>(page, `(s) => s.doc.project.variables.find((v) => v.name === 'Placar') ?? null`);
  check(!!placar, 'A.1 passo 1 criou a variável Placar');
  summary['A1step1'] = { clicks, chars: 'Placar'.length, budget: '4 cliques, 6 caracteres', created: placar };
  check(clicks <= 4, 'A.1 passo 1 dentro de 4 cliques', clicks);

  // --- (g) colar 3 linhas: 2 válidas numa entrada, a inválida vermelha ---------------------------------------
  const h0 = await history(page);
  await setClipboard(page, 'Vidas\tNúmero\t3\nNome Errado\tTexto\tx\nApelido\tTexto\tZé\n');
  await pane.getByLabel('Nome da nova variável').click();
  await page.keyboard.press('Control+V');
  await page.waitForTimeout(300);
  const names = await st<string[]>(page, '(s) => s.doc.project.variables.map((v) => v.name)');
  const h1 = await history(page);
  const red = await pane
    .locator('input[aria-invalid="true"]')
    .evaluateAll((els) =>
      els.map((e) => ({ value: (e as HTMLInputElement).value, title: (e as HTMLInputElement).title })),
    );
  summary['g_pasteVariables'] = { names, entries: h1 - h0, red };
  check(
    names.includes('Vidas') && names.includes('Apelido') && !names.includes('Nome Errado'),
    '(g) colar variáveis',
    names,
  );
  check(h1 - h0 === 1, '(g) uma entrada de desfazer', h1 - h0);
  check(
    red.some((r) => r.value === 'Nome Errado'),
    '(g) a linha com nome inválido fica vermelha',
    red,
  );

  // --- (f) teclado na grade de Variáveis ----------------------------------------------------------------------
  const grid = pane.getByRole('grid', { name: 'Variáveis' });
  await grid.locator('[data-cell="0:0"]').click();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  const at1 = await page.evaluate(() => (document.activeElement as HTMLElement).dataset['cell']);
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('F2');
  await page.keyboard.press('End');
  await page.keyboard.type('X');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const renamed = await st<string>(page, '(s) => s.doc.project.variables[1].name');
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(150);
  const undone = await st<string>(page, '(s) => s.doc.project.variables[1].name');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.type('outro');
  await page.keyboard.press('Escape');
  const after = await st<string>(page, '(s) => s.doc.project.variables[0].name');
  summary['f_variablesKeyboard'] = { tabTo: at1, renamed, undone, escKept: after };
  check(at1 === '1:1', '(f) ↓ e Tab andam na grade', at1);
  check(renamed === 'cardsX' && undone === 'cards' && after === 'money', '(f) F2/Enter/Ctrl+Z/Esc', {
    renamed,
    undone,
    after,
  });
  await page.screenshot({ path: join(outDir, 'A-variaveis.png') });

  // --- (correção final) ordenada POR NOME, renomear muda a linha de lugar: a grade SEGUE a variável ------------
  await pane.getByRole('combobox', { name: 'Ordenar' }).click();
  await page.getByRole('option', { name: 'Por nome' }).click();
  await page.waitForTimeout(200);
  const sortedNames = await grid
    .locator('input[data-field$=".name"]')
    .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
  const cardsRow = sortedNames.indexOf('cards');
  const hv = await history(page);
  await grid.locator(`[data-cell="${cardsRow}:0"]`).click();
  await page.keyboard.type('zcards');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const followCell = await page.evaluate(() => ({
    cell: (document.activeElement as HTMLElement).dataset['cell'],
    label: document.activeElement?.getAttribute('aria-label'),
  }));
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  const afterFollow = await st<Json>(
    page,
    `(s) => Object.fromEntries(s.doc.project.variables.map((v) => [v.name, v.initial]))`,
  );
  const deckList = await st<unknown>(page, `(s) => s.doc.project.modules.find((m) => m.id === 'deck').config.list`);
  summary['f_variablesFollowRow'] = { sortedNames, cardsRow, followCell, afterFollow, deckList };
  check(
    followCell.label === 'Valor inicial de zcards' &&
      JSON.stringify(afterFollow['zcards']) === '[99]' &&
      afterFollow['money'] === 50,
    '(f) renomear com "Por nome": o Tab segue a variável (o valor vai para ELA)',
    { followCell, afterFollow },
  );
  check(deckList === 'zcards', 'renomear a variável troca a configuração do minigame (Deck: list)', deckList);
  // desfaz (valor e renomear) e volta a ordem do projeto
  await page.keyboard.press('Control+Z');
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(150);
  check((await history(page)) === hv, 'desfazer o valor e o renomear', { hv, now: await history(page) });
  await pane.getByRole('combobox', { name: 'Ordenar' }).click();
  await page.getByRole('option', { name: 'Ordem do projeto' }).click();
  // os minigames que leem a variável pelo nome contam nos Usos (o Deck lê "cards"; a Loja lê "money" e "cards")
  const usesCards = await pane.locator('[data-variable-uses="cards"]').textContent();
  await pane.locator('[data-variable-uses="cards"]').click();
  const usesList = await pane.getByTestId('variable-uses-cards').textContent();
  summary['moduleVarUses'] = { cards: usesCards, list: usesList };
  check(/Minigame Deck: cartas do jogador/.test(usesList ?? ''), 'Usos: o minigame que lê a variável', usesList);
  await pane.locator('[data-variable-uses="cards"]').click();

  // --- Jogo › Dados ---------------------------------------------------------------------------------------
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Dados').click();
  const win = page.getByTestId('data-window');
  await win.waitFor({ timeout: 15_000 });
  await page.waitForSelector('[data-table-size="grande"]:not(:text("…"))', { timeout: 15_000 }).catch(() => undefined);
  const sizes = await win
    .locator('[data-table-size]')
    .evaluateAll((els) => Object.fromEntries(els.map((e) => [(e as HTMLElement).dataset['tableSize'], e.textContent])));
  summary['tableSizes'] = sizes;
  check(sizes['grande'] === '1000 × 5' && sizes['loja'] === '3 × 2', 'tamanhos das tabelas', sizes);

  // --- (c) rolar 1.000 linhas e editar uma célula -----------------------------------------------------------
  await win.locator('[data-table-item="grande"]').click();
  await page.waitForSelector('[data-testid="data-grid"] [data-cell="0:1"]');
  // CPU do processo de página por quadro (regra 11/15 — com a máquina disputada o intervalo entre quadros mede a
  // CARGA, não a grade): o trace do Edge dá o tempo de CPU da thread principal (`tts`) em cada marca de quadro; a
  // diferença entre duas marcas = TUDO o que a página fez naquele quadro (evento de rolagem, React, estilo, layout,
  // pintura, GC), sem o tempo em que a thread esperou a CPU.
  const browser = context.browser();
  const traced = browser !== null;
  if (browser)
    await browser.startTracing(page, { categories: ['devtools.timeline', 'blink.user_timing'] }).catch(() => undefined);
  const scroll = await page.evaluate(async () => {
    const scroller = document.querySelector<HTMLElement>('[data-testid="data-grid"] [data-grid-scroller]')!;
    const inner = scroller.firstElementChild as HTMLElement;
    const work: number[] = [];
    let t0 = 0;
    const mo = new MutationObserver(() => {
      if (t0) {
        work.push(performance.now() - t0);
        t0 = 0;
      }
    });
    mo.observe(inner, { childList: true });
    scroller.addEventListener('scroll', () => (t0 = performance.now()), { capture: true });
    // laço de CONTROLE (regra 11): os mesmos quadros sem rolar — a máquina disputada também perde quadros
    const control: number[] = [];
    let prev = performance.now();
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      performance.mark(`l05-control-${i}`);
      const now = performance.now();
      control.push(now - prev);
      prev = now;
    }
    const intervals: number[] = [];
    let last = performance.now();
    const max = scroller.scrollHeight - scroller.clientHeight;
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      performance.mark(`l05-scroll-${i}`);
      const now = performance.now();
      intervals.push(now - last);
      last = now;
      // ~3 telas por segundo, ida e volta (rolar com a rodinha rápido)
      const pos = (i * 90) % (2 * max);
      scroller.scrollTop = pos < max ? pos : 2 * max - pos;
    }
    mo.disconnect();
    const rendered = scroller.querySelectorAll('[role="row"]').length;
    scroller.scrollTop = 0;
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    return { intervals: intervals.slice(5), control: control.slice(5), work, rendered, max };
  });
  const cpu = { scroll: [] as number[], control: [] as number[] };
  if (browser && traced) {
    try {
      const buf = await browser.stopTracing();
      const events = (JSON.parse(buf.toString('utf8')) as { traceEvents?: TraceEvent[] }).traceEvents ?? [];
      cpu.scroll = cpuPerFrame(events, 'l05-scroll-').slice(5);
      cpu.control = cpuPerFrame(events, 'l05-control-').slice(5);
    } catch {
      // sem trace: só os intervalos (o resumo diz)
    }
  }
  const scrollP95 = p95(scroll.intervals);
  const workP95 = p95(scroll.work);
  const cpuP95 = cpu.scroll.length ? p95(cpu.scroll) : NaN;
  summary['c_scrollCpu'] = cpu.scroll.length
    ? {
        frames: cpu.scroll.length,
        p95: round(cpuP95),
        median: round([...cpu.scroll].sort((a, b) => a - b)[Math.floor(cpu.scroll.length / 2)]!),
        max: round(Math.max(...cpu.scroll)),
        over16: cpu.scroll.filter((x) => x > 16).length,
        controlP95: round(p95(cpu.control)),
      }
    : 'sem trace';
  summary['c_scroll'] = {
    frames: scroll.intervals.length,
    intervalP95: round(scrollP95),
    intervalMedian: round([...scroll.intervals].sort((a, b) => a - b)[Math.floor(scroll.intervals.length / 2)]!),
    longFrames: scroll.intervals.filter((x) => x > 25).length,
    controlP95: round(p95(scroll.control)),
    controlLongFrames: scroll.control.filter((x) => x > 25).length,
    workSteps: scroll.work.length,
    workP95: round(workP95),
    workMax: round(Math.max(...scroll.work)),
    rowsInDom: scroll.rendered,
  };
  check(workP95 <= 16, '(c) trabalho por passo de rolagem p95 ≤ 16 ms', workP95);
  if (cpu.scroll.length) check(cpuP95 <= 16, '(c) CPU da página por quadro rolando p95 ≤ 16 ms', cpuP95);
  // sem trace, o intervalo entre quadros (sensível à carga da máquina — o laço de controle fica ao lado)
  else
    check(
      scrollP95 <= Math.max(17.5, p95(scroll.control) + 2),
      '(c) intervalo entre quadros rolando p95 ≤ 1 quadro (ou o do laço de controle + 2 ms)',
      { scrollP95, control: p95(scroll.control) },
    );
  check(scroll.rendered < 80, '(c) só as linhas visíveis no DOM', scroll.rendered);
  // editar uma célula: Enter → documento + a grade redesenhada
  const edits: number[] = [];
  for (let k = 0; k < 5; k++) {
    await page.locator('[data-testid="data-grid"] [data-cell="2:1"]').click();
    await page.keyboard.type(String(7000 + k));
    await page.evaluate(
      (want) => {
        const w = window as unknown as { __e2eEdit?: Promise<number> };
        w.__e2eEdit = new Promise((done) => {
          let t0 = 0;
          window.addEventListener('keydown', (e) => e.key === 'Enter' && (t0 = performance.now()), {
            capture: true,
            once: true,
          });
          const tick = (): void => {
            // a célula que saiu da edição volta a ser TEXTO (a grade de Dados só tem campo na ativa — `lightCells`)
            const el = document.querySelector<HTMLElement>('[data-testid="data-grid"] [data-cell="2:1"]');
            const shown = el instanceof HTMLInputElement ? el.value : el?.textContent;
            if (t0 && shown === want && document.activeElement?.getAttribute('data-cell') === '3:1')
              done(performance.now() - t0);
            else requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
        });
      },
      String(7000 + k),
    );
    await page.keyboard.press('Enter');
    edits.push(await page.evaluate(() => (window as unknown as { __e2eEdit: Promise<number> }).__e2eEdit));
  }
  const editVal = await st<unknown>(page, `(s) => s.doc.data.grande['linha 0002'].a`);
  summary['c_editCell'] = { ms: edits.map(round), p95: round(p95(edits)), value: editVal };
  check(p95(edits) <= 50, '(c) editar uma célula ≤ 50 ms', edits);
  check(editVal === 7004, '(c) a célula gravou o número', editVal);
  await page.screenshot({ path: join(outDir, 'A-dados-grande.png') });
  // (f) Ctrl+C de uma FAIXA (Shift+setas) pela área de transferência real: o texto com tabulações do Excel
  await page.locator('[data-testid="data-grid"] [data-cell="0:0"]').click();
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Control+C');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  summary['f_copyRange'] = copied;
  check(copied === 'linha 0000\t0\ttexto 0\r\nlinha 0001\t1\ttexto 1\r\n', '(f) Ctrl+C copia a faixa como TSV', copied);

  // --- (correção final) a grade SEGUE A LINHA quando a chave nova reordena (forma objeto) ----------------------
  await win.locator('[data-table-item="armas"]').click();
  await page.waitForSelector('[data-testid="data-grid"] [data-cell="0:1"]');
  const cellNow = (): Promise<string | undefined> =>
    page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset['cell']);
  const armas = (): Promise<Json> => st<Json>(page, `(s) => s.doc.data.armas`);
  await page.locator('[data-testid="data-grid"] [data-cell="0:0"]').click();
  await win.getByTestId('data-insert-row').click();
  await page.waitForFunction(() => (document.activeElement as HTMLElement | null)?.dataset['cell'] === '2:0');
  await page.keyboard.type('Espada');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(100);
  const afterTab = await cellNow();
  await page.keyboard.type('99');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  const insertFlow = await armas();
  // trocar a chave para o FIM ("Arco" → "Zarabatana") + Tab + valor: cai na Zarabatana, não no Machado
  await page.locator('[data-testid="data-grid"] [data-cell="0:0"]').click();
  await page.keyboard.type('Zarabatana');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(100);
  const afterTab2 = await cellNow();
  await page.keyboard.type('5');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  const renameFlow = await armas();
  summary['f_followRow'] = { afterTab, insertFlow, afterTab2, renameFlow };
  check(
    afterTab === '1:1' && // Arco, Espada, Machado: a linha nova é a 2ª
      JSON.stringify(insertFlow) ===
        JSON.stringify({ Arco: { dano: 3, preco: 10 }, Espada: { dano: 99 }, Machado: { dano: 7, preco: 20 } }),
    '(f) Inserir linha → chave → Tab → valor escreve na linha NOVA',
    { afterTab, insertFlow },
  );
  check(
    afterTab2 === '2:1' &&
      (renameFlow['Zarabatana'] as Json | undefined)?.['dano'] === 5 &&
      (renameFlow['Machado'] as Json | undefined)?.['dano'] === 7,
    '(f) trocar a chave para o fim + Tab: o valor cai na linha renomeada',
    { afterTab2, renameFlow },
  );
  // milhar do Excel em português (digitado e colado): 1.500 = 1500
  await page.locator('[data-testid="data-grid"] [data-cell="1:2"]').click();
  await page.keyboard.type('2.000');
  await page.keyboard.press('Enter');
  await setClipboard(page, '1.500');
  await page.locator('[data-testid="data-grid"] [data-cell="0:2"]').click();
  await page.keyboard.press('Control+V');
  await page.waitForTimeout(150);
  const milhar = await armas();
  summary['f_thousands'] = milhar;
  check(
    (milhar['Espada'] as Json)['preco'] === 1500 && (milhar['Machado'] as Json)['preco'] === 2000,
    '(f) "1.500" e "2.000" = mil e quinhentos e dois mil',
    milhar,
  );
  // F2 + Enter sem mudar nada: nenhuma entrada de desfazer
  const hf = await history(page);
  await page.locator('[data-testid="data-grid"] [data-cell="0:1"]').click();
  await page.keyboard.press('F2');
  await page.keyboard.press('Enter');
  await page.keyboard.press('F2');
  await page.keyboard.press('Tab');
  check((await history(page)) === hf, '(f) F2 + Enter/Tab sem mudar nada não grava', (await history(page)) - hf);
  // renomear a tabela (Enter): o foco fica na GRADE; Ctrl+Z (desfaz o renomear) e Ctrl+Y dali
  await win.getByRole('button', { name: 'Renomear…' }).click();
  await win.getByLabel('Novo nome da tabela').fill('armas2');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const focusAfterRename = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="data-grid"]'));
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(300);
  const focusAfterUndo = await page.evaluate(() => !!document.activeElement?.closest('[data-testid="data-grid"]'));
  const tablesAfterUndo = await st<string[]>(page, `(s) => s.doc.project.tables.map((t) => t.id)`);
  await page.keyboard.press('Control+Y');
  await page.waitForTimeout(300);
  const tablesAfterRedo = await st<string[]>(page, `(s) => s.doc.project.tables.map((t) => t.id)`);
  await page.keyboard.press('Control+Z');
  await page.waitForTimeout(300);
  summary['focusRename'] = { focusAfterRename, focusAfterUndo, tablesAfterUndo, tablesAfterRedo };
  check(
    focusAfterRename && focusAfterUndo && tablesAfterUndo.includes('armas') && tablesAfterRedo.includes('armas2'),
    'renomear tabela e desfazer: o foco fica na grade (Ctrl+Y refaz dali)',
    summary['focusRename'],
  );
  // a coluna lateral não rola na horizontal (o Dropdown da forma cabe na caixa)
  const side = await win.evaluate((w) => {
    const list = w.querySelector('[aria-label="Tabelas"]')!.parentElement as HTMLElement;
    const dd = w.querySelector('[aria-label="Forma da nova tabela"]') as HTMLElement;
    return {
      scrollWidth: list.scrollWidth,
      clientWidth: list.clientWidth,
      dropdown: Math.round(dd.getBoundingClientRect().width),
    };
  });
  summary['sideColumn'] = side;
  check(side.scrollWidth <= side.clientWidth, 'a coluna lateral de Dados não rola na horizontal', side);

  // --- (f) acentos digitados de verdade + (d) preço novo SEM salvar na prévia -------------------------------
  await win.locator('[data-table-item="loja"]').click();
  await page.locator('[data-testid="data-grid"] [data-cell="1:0"]').click();
  await page.keyboard.type('Açaí gelado');
  await page.keyboard.press('Escape'); // cancela (a chave fica "Faca")
  const keyAfterEsc = await st<string>(page, `(s) => s.doc.data.loja[1].name`);
  await page.locator('[data-testid="data-grid"] [data-cell="2:0"]').click();
  await page.keyboard.type('Pão de açúcar');
  await page.keyboard.press('Enter');
  const typed = await st<string>(page, `(s) => s.doc.data.loja[2].name`);
  summary['f_accents'] = { keyAfterEsc, typed };
  check(keyAfterEsc === 'Faca' && typed === 'Pão de açúcar', '(f) acentos pelo teclado e Esc', { keyAfterEsc, typed });
  await page.locator('[data-testid="data-grid"] [data-cell="0:1"]').click();
  await page.keyboard.type('777');
  await page.keyboard.press('Enter');
  const priceNow = await st<unknown>(page, `(s) => s.doc.data.loja[0].price`);
  await page.waitForTimeout(400);
  const note = await win.getByText(/ainda joga com os Dados SALVOS/).count();
  await page.screenshot({ path: join(outDir, 'A-dados-loja.png') });
  await win.getByTestId('data-close').click();
  await page.locator('[data-testid="thumbnails"] [data-slide="demo.s256"]').click();
  await page.keyboard.press('Shift+F5');
  await page.getByTestId('preview').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  const previewText = (await page.getByTestId('preview-frame').textContent()) ?? '';
  await page.screenshot({ path: join(outDir, 'A-previa.png') });
  await page.keyboard.press('Escape');
  await page
    .getByTestId('preview')
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  const live = /Preço: 777/.test(previewText);
  summary['d_preview'] = {
    unsavedPrice: priceNow,
    previewShows: previewText.match(/Preço: [^\s]+/)?.[0] ?? previewText.slice(0, 80),
    liveInPreview: live,
    windowNote: note > 0,
    status: live
      ? 'OK — a prévia joga com a tabela em memória'
      : 'PENDENTE — pedido à L01 (preview/doc-source.ts lê doc.data)',
  };
  check(live || note > 0, '(d) a prévia mostra o preço novo, ou a janela avisa que ainda não', summary['d_preview']);

  // reabre Dados (a prévia fechou a janela)
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Dados').click();
  await win.waitFor();
  // --- (b) colar 200 × 5 de TSV numa tabela nova (área de transferência real) --------------------------------
  await win.getByLabel('Nome da nova tabela').fill('colada');
  await win.getByRole('button', { name: 'Nova tabela', exact: true }).click();
  await page.waitForSelector('[data-testid="data-grid"] [data-cell="empty"]');
  const tsv = ['Carta\tPoder\tCusto\tRara\tTipo'];
  for (let i = 0; i < 200; i++) tsv.push(`Carta ${i}\t${i}\t${i},5\t${i % 2 ? 'sim' : 'não'}\tTipo ${i % 7}`);
  await setClipboard(page, `${tsv.join('\r\n')}\r\n`);
  const pastes: number[] = [];
  const entries: number[] = [];
  for (let k = 0; k < 3; k++) {
    await page.locator('[data-testid="data-grid"] [data-cell="empty"]').click();
    await page.evaluate(() => {
      const w = window as unknown as { __e2ePaste?: Promise<number> };
      w.__e2ePaste = new Promise((done) => {
        let t0 = 0;
        document.addEventListener('paste', () => (t0 = performance.now()), { capture: true, once: true });
        const tick = (): void => {
          const g = document.querySelector('[data-testid="data-grid"]');
          if (t0 && g?.getAttribute('aria-rowcount') === '201' && g.querySelector('[data-cell="0:1"]'))
            done(performance.now() - t0);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    });
    const before = await history(page);
    await page.keyboard.press('Control+V');
    pastes.push(await page.evaluate(() => (window as unknown as { __e2ePaste: Promise<number> }).__e2ePaste));
    entries.push((await history(page)) - before);
    if (k < 2) {
      await page.locator('[data-testid="data-grid"] [data-cell="0:0"]').click();
      await page.keyboard.press('Control+Z');
      await page.waitForSelector('[data-testid="data-grid"] [data-cell="empty"]');
    }
  }
  const pasted = await st<Json>(
    page,
    `(s) => {
    const d = s.doc.data.colada; const def = s.doc.project.tables.find((t) => t.id === 'colada');
    const first = d['Carta 7'];
    return { rows: Object.keys(d).length, first, columns: def.columns ?? null };
  }`,
  );
  summary['b_paste200x5'] = { ms: pastes.map(round), p95: round(p95(pastes)), entries, result: pasted };
  check(p95(pastes) <= 500, '(b) colar 200 × 5 ≤ 500 ms (p95 de 3)', pastes);
  check(
    entries.every((e) => e === 1),
    '(b) 1 entrada de desfazer por colar',
    entries,
  );
  const first = pasted['first'] as Json | undefined;
  check(
    pasted['rows'] === 200 &&
      first?.['Poder'] === 7 &&
      first?.['Custo'] === 7.5 &&
      first?.['Rara'] === true &&
      first?.['Tipo'] === 'Tipo 0',
    '(b) tipos inferidos (número, sim/não, texto)',
    pasted,
  );

  // a prévia com uma tabela NOVA não salva: sem o pedido à L01 a fonte da prévia a procura no disco (404)
  await win.getByTestId('data-close').click();
  const before404 = seen404(page);
  await page.keyboard.press('Shift+F5');
  await page.getByTestId('preview').waitFor({ timeout: 20_000 });
  await page.waitForTimeout(2500);
  const started = (await page.getByTestId('preview-frame').locator('.nv-slide').count()) > 0;
  await page.keyboard.press('Escape');
  await page
    .getByTestId('preview')
    .waitFor({ state: 'detached', timeout: 10_000 })
    .catch(() => undefined);
  const got404 = seen404(page) > before404;
  summary['d_newTable'] = {
    previewStarted: started,
    newTable404: got404,
    status: got404
      ? 'PENDENTE — pedido à L01 (a prévia lê a tabela do disco)'
      : 'OK — a prévia joga com a tabela nova em memória',
  };
  check(started, '(d) a prévia começa mesmo com uma tabela nova ainda não salva');
  knownPending.push(...(got404 ? ['data/colada.json'] : []));
  // --- (e) renomear a tabela "loja" pela janela ----------------------------------------------------------------
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Dados').click();
  await win.waitFor();
  await win.locator('[data-table-item="loja"]').click();
  const h2 = await history(page);
  await win.getByRole('button', { name: 'Renomear…' }).click();
  await win.getByLabel('Novo nome da tabela').fill('precos');
  await win.getByRole('button', { name: 'OK', exact: true }).click();
  await page.waitForTimeout(300);
  const renamedTable = await st<Json>(
    page,
    `(s) => {
    const slide = s.doc.slides['demo.s256'];
    const label = slide.objects.find((o) => o.id === 'demo.s256/90');
    return {
      tables: s.doc.project.tables.map((t) => t.id + ':' + t.file),
      label: label.control.text,
      loja: s.doc.project.modules.find((m) => m.id === 'loja').config,
      deck: s.doc.project.modules.find((m) => m.id === 'deck').config,
      message: s.messages.at(-1)?.text ?? null,
    };
  }`,
  );
  summary['e_renameTable'] = { ...renamedTable, entries: (await history(page)) - h2 };
  check(
    (renamedTable['label'] as string).includes('table("precos"') &&
      (renamedTable['loja'] as Json)['table'] === 'precos' &&
      (renamedTable['deck'] as Json)['shopTable'] === 'precos',
    '(e) renomear a loja troca os usos literais',
    renamedTable,
  );
  check((await history(page)) - h2 === 1, '(e) numa entrada');

  // --- (correção final) Importar .csv do Excel em português (Windows-1252) e SALVAR tudo -----------------------
  const csv = Buffer.from('Nome;Preço;Descrição\r\nMaçã;1,5;Fruta doce\r\nPão;2;Fresquinho\r\n', 'latin1');
  await win
    .getByTestId('data-import-file')
    .setInputFiles({ name: 'Itens da loja.csv', mimeType: 'text/csv', buffer: csv });
  await page.waitForFunction(
    () =>
      !!(
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: { data: Record<string, unknown> } } } } }
      ).__vnboboEditor.store.getState().doc.data['Itens_da_loja'],
    null,
    { timeout: 10_000 },
  );
  const imported = await st<Json>(page, `(s) => s.doc.data['Itens_da_loja']`);
  summary['csvLatin1'] = imported;
  check(
    JSON.stringify(imported, Object.keys(imported).concat(['Descrição', 'Preço']).sort()) ===
      JSON.stringify({ Maçã: { Descrição: 'Fruta doce', Preço: 1.5 }, Pão: { Descrição: 'Fresquinho', Preço: 2 } }),
    'Importar .csv em Windows-1252: os acentos chegam certos',
    imported,
  );
  await win.getByTestId('data-close').click();
  await page.keyboard.press('Control+B');
  await page.waitForTimeout(3000);
  const saveMsg = await st<string | null>(page, `(s) => s.messages.at(-1)?.text ?? null`);
  const onDisk = {
    itens: existsSync(join(dir, 'data', 'Itens_da_loja.json')),
    colada: existsSync(join(dir, 'data', 'colada.json')),
    precos: existsSync(join(dir, 'data', 'precos.json')),
    lojaGone: !existsSync(join(dir, 'data', 'loja.json')),
    columns: (
      JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { tables: { id: string; columns?: unknown }[] }
    ).tables
      .filter((t) => t.columns)
      .map((t) => t.id),
    dirty: await st<boolean>(page, `(s) => s.dirty ?? null`),
  };
  summary['saveAfterPasteImport'] = { message: saveMsg, onDisk };
  check(
    // W13 onda 1: a lógica da F6 GRAVA (`F6_ON_DISK`) — as colunas coladas vão com a ordem da planilha (`columns`);
    // com a chave desligada a gravação não escrevia `columns` só pela ordem (e nunca era recusada por isso)
    onDisk.itens &&
      onDisk.colada &&
      onDisk.precos &&
      onDisk.lojaGone &&
      !/Ainda não dá para salvar/.test(saveMsg ?? ''),
    'Salvar depois de colar a planilha e importar o .csv (grava, inclusive a ordem das colunas)',
    summary['saveAfterPasteImport'],
  );
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Dados').click();
  await win.waitFor();
  await win.getByTestId('data-close').click();

  // --- (i) Pesquisar comandos -----------------------------------------------------------------------------
  const searches: Record<string, string[]> = {};
  for (const q of ['tabela', 'dados', 'planilha']) {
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
      options.slice(0, 3).some((t) => t.startsWith('Dados')),
      `(i) "${q}" acha Dados entre os 3`,
      options.slice(0, 3),
    );
    await page.keyboard.press('Escape');
  }
  summary['i_search'] = searches;
  seenA.splice(0, seenA.length, ...seen);
  await page.close();
}

async function phaseB(context: BrowserContext, base: string, subDir: string): Promise<void> {
  const page = await context.newPage();
  const seen = watchProblems(page);
  const sync = setInterval(() => seenB.splice(0, seenB.length, ...seen), 200);
  page.on('close', () => clearInterval(sync));
  const dataDir = join(subDir, 'data');
  const before = Object.fromEntries(readdirSync(dataDir).map((f) => [f, readFileSync(join(dataDir, f))]));
  await page.goto(`${base}?project=local/subteste&chapter=ep3`);
  const opened = await waitOpened(page, 180_000);
  check(opened.ok, 'abertura do SUB', opened.errors);
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Dados').click();
  const win = page.getByTestId('data-window');
  await win.waitFor({ timeout: 20_000 });
  await page.waitForFunction(
    () => [...document.querySelectorAll('[data-table-size]')].every((e) => e.textContent !== '…'),
    null,
    { timeout: 30_000 },
  );
  const sizes = await win
    .locator('[data-table-size]')
    .evaluateAll((els) => Object.fromEntries(els.map((e) => [(e as HTMLElement).dataset['tableSize'], e.textContent])));
  summary['B_subSizes'] = sizes;
  check(
    sizes['cartas'] === '66 × 4' &&
      sizes['inimigos'] === '17 × 3' &&
      sizes['loja'] === '5 × 2' &&
      sizes['tipos'] === '10 × 1',
    '(a) as 4 tabelas do SUB com as contagens do censo',
    sizes,
  );
  await page.screenshot({ path: join(outDir, 'B-sub-dados.png') });
  // editar e desfazer, salvar: nada de data/ regravado
  await win.locator('[data-table-item="loja"]').click();
  await page.locator('[data-testid="data-grid"] [data-cell="0:1"]').click();
  await page.keyboard.type('1');
  await page.keyboard.press('Enter');
  await page.locator('[data-testid="data-grid"] [data-cell="0:1"]').click();
  await page.keyboard.press('Control+Z');
  await win.getByTestId('data-close').click();
  await page.keyboard.press('Control+B');
  await page.waitForTimeout(3000);
  const after = Object.fromEntries(readdirSync(dataDir).map((f) => [f, readFileSync(join(dataDir, f))]));
  const same = Object.keys(before).every((f) => after[f] && Buffer.compare(before[f]!, after[f]!) === 0);
  summary['B_subBytes'] = { files: Object.keys(before), identical: same };
  check(same, '(a) data/*.json do SUB byte a byte iguais depois de editar+desfazer+salvar');
  // (correção final) as variáveis que os minigames leem pelo nome (Vida, maze_keys, maze_used — antes "0 usos, pode
  // excluir") contam nos Usos e o Excluir recusa
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Variáveis').click();
  const pane = page.getByTestId('variables-pane');
  await pane.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  const uses = await pane
    .locator('[data-variable-uses]')
    .evaluateAll((els) =>
      Object.fromEntries(els.map((e) => [(e as HTMLElement).dataset['variableUses'], e.textContent])),
    );
  await pane.locator('[data-variable-uses="Vida"]').click();
  const vidaUses = await pane.getByTestId('variable-uses-Vida').textContent();
  await pane.locator('[data-variable-delete="Vida"]').click();
  await page.waitForTimeout(200);
  const refusal = await st<string | null>(page, `(s) => s.messages.at(-1)?.text ?? null`);
  const stillThere = await st<boolean>(page, `(s) => s.doc.project.variables.some((v) => v.name === 'Vida')`);
  summary['B_subVariableUses'] = { uses, vidaUses, refusal, stillThere };
  check(
    uses['Vida'] === '1' && uses['maze_keys'] === '1' && uses['maze_used'] === '1' && uses['Dinheiro'] === '23',
    'SUB: Usos contam os minigames (Vida 1, maze_keys 1, maze_used 1, Dinheiro 21+2)',
    uses,
  );
  check(stillThere && /minigame/.test(refusal ?? ''), 'SUB: excluir Vida é recusado (a batalha lê pelo padrão)', {
    refusal,
    vidaUses,
  });
  await page.screenshot({ path: join(outDir, 'B-sub-variaveis.png') });
  seenB.splice(0, seenB.length, ...seen);
  await page.close();
}

/** Toque como ponteiro (`pointer: coarse`): os alvos da janela Dados e da grade com ≥ 44 px. */
async function phaseTouch(context: BrowserContext, base: string): Promise<void> {
  const page = await context.newPage();
  await page.goto(`${base}?project=local/dados`);
  const opened = await waitOpened(page);
  check(opened.ok, 'abertura (toque)', opened.errors);
  await openRibbon(page, 'Jogo');
  await ribbonButton(page, 'Dados').click();
  const win = page.getByTestId('data-window');
  await win.waitFor({ timeout: 15_000 });
  await win.locator('[data-table-item="armas"]').click();
  await page.waitForSelector('[data-testid="data-grid"] [data-cell="0:1"]');
  const sizes = await win.evaluate((w) => {
    const h = (el: Element | null): number => (el ? Math.round(el.getBoundingClientRect().height) : -1);
    const wd = (el: Element | null): number => (el ? Math.round(el.getBoundingClientRect().width) : -1);
    const menus = [...w.querySelectorAll('[data-column-menu]')];
    return {
      coarse: matchMedia('(pointer: coarse)').matches,
      close: h(w.querySelector('[data-testid="data-close"]')),
      shape: h(w.querySelector('[aria-label="Forma da nova tabela"]')),
      newName: h(w.querySelector('[aria-label="Nome da nova tabela"]')),
      menuMin: Math.min(...menus.map((m) => Math.min(h(m), wd(m)))),
      row: h(w.querySelector('[data-testid="data-grid"] [role="row"][data-row="0"]')),
      header: h(w.querySelector('[data-testid="data-grid"] [role="row"][aria-rowindex="1"]')),
    };
  });
  summary['touchTargets'] = sizes;
  check(
    sizes.coarse &&
      sizes.close >= 44 &&
      sizes.shape >= 44 &&
      sizes.newName >= 44 &&
      sizes.menuMin >= 44 &&
      sizes.row >= 44 &&
      sizes.header >= 44,
    'toque: Fechar, Forma da nova tabela, Nome, ▾ das colunas, linhas e cabeçalho ≥ 44 px',
    sizes,
  );
  await page.screenshot({ path: join(outDir, 'T-toque.png') });
  await page.close();
}

const editor = await startEditor({ build: true, server: { roots: { local: root } } });
summary['buildMs'] = Math.round(editor.buildMs ?? 0);
const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
try {
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  summary['buildInternalText'] = leaks;
  for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  try {
    await phaseA(context, editor.base);
  } catch (e) {
    problems.push(`fase A parou: ${(e as Error).message.split(String.fromCharCode(10))[0]}`);
    const pages = context.pages();
    if (pages[0]) await pages[0].screenshot({ path: join(outDir, 'A-erro.png') }).catch(() => undefined);
  }
  await context.close();
  const touch = await browser.newContext({ viewport: { width: 1600, height: 900 }, hasTouch: true });
  try {
    await phaseTouch(touch, editor.base);
  } catch (e) {
    problems.push(`fase toque parou: ${(e as Error).message.split(String.fromCharCode(10))[0]}`);
  }
  await touch.close();
} finally {
  await editor.close();
}
const subExists = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'data')) && !args.includes('--skip-sub');
if (subExists) {
  const copy = copyLocalProject('subteste');
  const editorB = await startEditor({ build: true, server: copy.server });
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    try {
      await phaseB(context, editorB.base, copy.dir);
    } catch (e) {
      problems.push(`fase B parou: ${(e as Error).message.split(String.fromCharCode(10))[0]}`);
      const pages = context.pages();
      if (pages[0]) await pages[0].screenshot({ path: join(outDir, 'B-erro.png') }).catch(() => undefined);
    }
    await context.close();
  } finally {
    await editorB.close();
    copy.cleanup();
  }
} else summary['B_sub'] = 'pulada (sem local/projects/subteste)';
await browser.close();
rmSync(root, { recursive: true, force: true });
// o 404 da tabela não salva (pedido à L01) fica no resumo, não como problema; a linha genérica do console também
const pendingRe = knownPending.length ? { test: (x: string) => knownPending.some((f) => x.includes(f)) } : null;
if (pendingRe) {
  const before = seenA.length;
  const kept = seenA.filter((x) => !pendingRe.test(x));
  const removed = before - kept.length;
  // cada 404 também aparece como "Failed to load resource" no console
  let consoleDrop = removed;
  const final = kept.filter((x) => !(consoleDrop > 0 && /Failed to load resource: .*404/.test(x) && consoleDrop--));
  seenA.splice(0, seenA.length, ...final);
  summary['knownPending404'] = { files: knownPending, ignored: removed };
}
summary['problemsA'] = seenA;
summary['problemsB'] = seenB;
problems.push(...seenA, ...seenB);
summary['problems'] = problems;
writeFileSync(join(outDir, 'L05-data.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`L05: ${problems.length} problema(s)`);
  process.exitCode = 1;
}
