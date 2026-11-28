/**
 * Aceitação da L06 (CONDIÇÕES E REGRAS NA INTERFACE — PLANO_F6 L06) no MICROSOFT EDGE instalado, BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), sobre um projeto SINTÉTICO (a fixture `logic` do formato copiada para uma pasta temporária, mais
 * uma seção "Fila" com 50 placas iguais e um minigame da engine declarado — nada dos jogos). Os controles são achados
 * pelos RÓTULOS visíveis (regra 13); as ações contadas como o E14-novice (regra 14: cliques; teclas de comando = 0;
 * caracteres à parte):
 *
 * - (a) caminho A.3 "Visível quando Placar ≥ 3" pelo construtor, só com o mouse e o "3" (≤ 10 cliques, ≤ 2 caracteres)
 *   — pelo Formatar Forma… numa forma e numa imagem (o painel diz "Formatar Imagem"); 50 objetos de "Selecionar
 *   Semelhantes em Todos os Slides" = 1 entrada;
 * - (i) "Somar 1 em Placar" num botão que JÁ tem link: ≤ 4 cliques com o painel fechado, ≤ 2 com ele aberto, sem abrir
 *   "Mais ações (lista)"; "Dar item" pelo seletor, sem aspas;
 * - (j) Minigame deste slide: um minigame da engine com Se vencer / Se perder / Checkpoint, sem o JSON do Objeto;
 * - Se/Senão em blocos: ARRASTAR (mouse de verdade) uma ação para dentro do "Então" e de volta para fora;
 * - (h) selos ƒ ⏱ ↷ ⛔ ✦ na faixa e na Classificação de Slides com a frase; o "ƒ" no palco e no Painel de Seleção; a
 *   janela Link marca o slide com condição de sequência;
 * - (d) na PRÉVIA (F5): "Avançar após 5 s para: Falhou" (tempo medido dentro da página), "Quando Placar ≥ 3 → Bônus"
 *   (regra do slide) no 3º ponto, "Só deixar avançar quando visitou…" segura o clique, e o painel F2 com "esperando…"
 *   — depende do runtime da lógica (L02 m1a): o que o runtime da árvore ainda não joga fica registrado;
 * - (k) Pesquisar comandos: "regra", "se", "quando", "esconder slide", "minigame";
 * - (f) 0 `flow.inertNav` e 0 `flow.tapAnywhereMenu` no fim; o documento válido com `ENGINE_ACCEPT` + integridade;
 * - 0 texto interno no build e na tela; 0 erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/L06-logic.ts [--headed]` — resumo e prints em `local/.cache/editor/L06/`.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  ENGINE_ACCEPT,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { tapAnywhereMenuInFiles } from '../src/actions/lint.ts';
import { actionCount, installCounter, machineLoad, median, st, toClient } from './E14-lib.ts';
import {
  FOREGROUND_ARGS,
  INTERNAL_TEXT,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const outDir = outDirFor('L06');

// --- projeto sintético -------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l06-e2e-'));
const dir = join(root, 'l06demo');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic'), dir, { recursive: true });
const FILA = Array.from({ length: 50 }, (_, i) => `jogo.s${101 + i}`);
{
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  pj.id = 'l06demo';
  pj.modules = [...(pj.modules ?? []), { id: 'loja', entry: 'builtin:shop', title: 'Loja (minigame da engine)' }];
  const ch = pj.chapters[0]!;
  ch.sections.splice(1, 0, { id: 'fila', title: 'Fila', file: 'chapters/jogo/fila.json', slides: FILA });
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
  // o hub avança SOZINHO depois de 1 s, mas só quando visitou os dois lugares (o projeto é quiosque: o clique não avança)
  const mainPath = join(dir, 'chapters', 'jogo', 'main.json');
  const main = JSON.parse(readFileSync(mainPath, 'utf8')) as {
    slides: { id: string; advance: Record<string, unknown> }[];
  };
  main.slides.find((s) => s.id === 'jogo.s1')!.advance['afterMs'] = 1000;
  writeFileSync(mainPath, JSON.stringify(main, null, 2));
  const slides = FILA.map((id, i) => ({
    id,
    name: `Fila ${i + 1}`,
    kind: 'exploration',
    hidden: false,
    advance: { onClick: false },
    background: { type: 'solid', color: '#1F2A44' },
    objects: [
      {
        id: `${id}/1`,
        name: 'Placa de saída',
        kind: 'shape',
        x: 380,
        y: 220,
        w: 200,
        h: 66,
        geometry: { preset: 'roundRect' },
        fill: { type: 'solid', color: '#70AD47' },
        on: { click: [{ do: 'next' }] },
      },
    ],
  }));
  writeFileSync(
    join(dir, 'chapters', 'jogo', 'fila.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'jogo', section: 'fila', slides }, null, 2),
  );
}

// `--dev`: servidor de desenvolvimento (só funcional — quando o build de produção da árvore está quebrado por outra tarefa)
const editor = await startEditor({ build: !args.includes('--dev'), server: { roots: { local: root } } });
const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
const summary: Record<string, unknown> = { mode: editor.mode, buildMs: Math.round(editor.buildMs ?? 0) };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  const d = detail === undefined ? '' : ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`;
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${what}${ok ? '' : d}`);
  if (!ok) problems.push(`${what}${d}`);
  return ok;
};

type Json = Record<string, unknown>;
/** JSON canônico (chaves em ordem) para comparar o que o editor gravou. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x as Json).sort(([a], [b]) => a.localeCompare(b)))
      : x,
  );
const raw = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id] ?? null))', id);
const objectOf = async (page: Page, slide: string, id: string): Promise<Json | undefined> => {
  const walk = (list: Json[]): Json | undefined => {
    for (const o of list) {
      if (o['id'] === id) return o;
      const c = o['children'] as Json[] | undefined;
      const f = c ? walk(c) : undefined;
      if (f) return f;
    }
    return undefined;
  };
  return walk(((await raw(page, slide))['objects'] as Json[]) ?? []);
};
const entries = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');
const ribbon = (page: Page): Locator => page.locator('[data-testid="ribbon"] [role="toolbar"]');
/** Aba da faixa (o mouse sai de cima de um botão antes: a dica do Fluent cobriria as abas). */
const tab = async (page: Page, name: string): Promise<void> => {
  await page.mouse.move(700, 400);
  await page.waitForTimeout(150);
  await page.getByRole('tab', { name, exact: true }).click();
};
const pane = (page: Page): Locator => page.getByTestId('actions-pane');

/** Clica na miniatura do slide (não conta: a pessoa já está no slide). */
async function goSlide(page: Page, id: string): Promise<void> {
  await st(page, '(s, id) => s.select({ slide: id, slides: [id], objects: [] })', id);
  const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await thumb.scrollIntoViewIfNeeded();
  await thumb.click();
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`, { timeout: 30_000 });
}

/** O centro de um objeto no palco (px de tela). */
async function objectCenter(page: Page, slide: string, id: string): Promise<{ x: number; y: number }> {
  const o = (await objectOf(page, slide, id))!;
  return toClient(page, (o['x'] as number) + (o['w'] as number) / 2, (o['y'] as number) + (o['h'] as number) / 2);
}

/** Conta as ações de interface (cliques e teclas de comando) e os caracteres digitados de um trecho. */
async function measured<T>(page: Page, fn: () => Promise<{ result: T; chars: number }>) {
  const a = await actionCount(page);
  const t0 = performance.now();
  const { result, chars } = await fn();
  const b = await actionCount(page);
  const log = b.log.slice(a.log.length);
  const pointer = (x: string): boolean => x === 'clique' || x === 'toque' || x === 'botão direito';
  return {
    result,
    clicks: log.filter(pointer).length,
    keys: log.filter((x) => !pointer(x)),
    chars,
    ms: Math.round(performance.now() - t0),
  };
}

let shotPage: Page | null = null;
let seenAll: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  shotPage = page;
  const seen = watchProblems(page);
  seenAll = seen;
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  summary['buildInternalText'] = leaks;
  for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);
  summary['load'] = await machineLoad();
  await page.goto(`${editor.base}?project=local/l06demo`);
  const opened = await waitOpened(page);
  check(opened.ok, 'projeto aberto', opened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await installCounter(page);

  // ---------------------------------------------------------------------------------------------------------
  // (a) A.3 — "Visível quando Placar ≥ 3" pelo Formatar Forma…, só com o mouse e o "3"
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s2');
  const aro = await objectCenter(page, 'jogo.s2', 'jogo.s2/2');
  const a3 = await measured(page, async () => {
    await page.mouse.click(aro.x, aro.y); // objeto (1)
    await page.mouse.click(aro.x, aro.y, { button: 'right' }); // botão direito (1)
    await page.getByRole('menuitem', { name: 'Formatar Forma…' }).click(); // (1)
    const fp = page.getByTestId('format-pane');
    await fp.getByRole('tab', { name: 'Tamanho e Propriedades' }).click(); // Lógica (1)
    const logic = fp.getByRole('region', { name: 'Lógica' });
    await logic.getByRole('button', { name: 'Definir…' }).first().click(); // (1)
    const value = logic.getByRole('textbox', { name: 'Visível quando: valor' });
    await value.click(); // (1)
    await page.keyboard.type('3'); // 1 caractere
    await fp.getByText('Formatar Forma', { exact: true }).click(); // fora (1)
    await page.waitForTimeout(300);
    return { result: null, chars: 1 };
  });
  const vis = (await objectOf(page, 'jogo.s2', 'jogo.s2/2'))?.['visibleWhen'];
  summary['A3'] = { ...a3, visibleWhen: vis };
  check(vis === 'Placar >= 3', '(a) A.3: Visível quando Placar ≥ 3 gravado', vis);
  check(a3.clicks <= 10, `(a) A.3: ${a3.clicks} cliques (≤ 10)`, a3);
  check(a3.keys.length === 0, '(a) A.3: 0 tecla de comando', a3.keys);
  check(a3.chars <= 2, `(a) A.3: ${a3.chars} caractere(s) (≤ 2)`);
  // o "ƒ" no palco (tracejado: falsa com os valores iniciais) e no Painel de Seleção
  check(
    (await page.locator('[data-logic-mark="jogo.s2/2"][data-logic-off]').count()) === 1,
    '(h) palco: "ƒ" tracejado no objeto com condição falsa agora',
  );
  await page.screenshot({ path: join(outDir, 'a3-format-logic.png') });

  // o mesmo caminho numa IMAGEM, com o painel fechado (o painel diz "Formatar Imagem"; o menu do objeto não tem
  // item próprio da lógica — o teto de altura do menu de uma forma, E14)
  await st(page, '(s) => s.setView({ taskPane: null })');
  await goSlide(page, 'jogo.s3');
  const mapa = await objectCenter(page, 'jogo.s3', 'jogo.s3/1');
  const a3menu = await measured(page, async () => {
    await page.mouse.click(mapa.x, mapa.y); // objeto (1)
    await page.mouse.click(mapa.x, mapa.y, { button: 'right' }); // (1)
    await page.getByRole('menuitem', { name: 'Formatar Forma…' }).click(); // (1)
    await page.getByTestId('format-pane').getByRole('tab', { name: 'Tamanho e Propriedades' }).click(); // (1)
    const logic = page.getByTestId('format-pane').getByRole('region', { name: 'Lógica' });
    await logic.getByRole('button', { name: 'Definir…' }).first().click();
    await logic.getByRole('textbox', { name: 'Visível quando: valor' }).click();
    await page.keyboard.type('3');
    await page.getByTestId('format-pane').getByText('Formatar Imagem', { exact: true }).click();
    await page.waitForTimeout(300);
    return { result: null, chars: 1 };
  });
  summary['A3image'] = { ...a3menu, visibleWhen: (await objectOf(page, 'jogo.s3', 'jogo.s3/1'))?.['visibleWhen'] };
  check(
    (await objectOf(page, 'jogo.s3', 'jogo.s3/1'))?.['visibleWhen'] === 'Placar >= 3' && a3menu.clicks <= 10,
    `(a) A.3 numa imagem: ${a3menu.clicks} cliques (≤ 10)`,
    a3menu,
  );

  // 50 objetos de "Selecionar Semelhantes em Todos os Slides" = 1 entrada
  await goSlide(page, FILA[0]!);
  const placa = await objectCenter(page, FILA[0]!, `${FILA[0]}/1`);
  await page.mouse.click(placa.x, placa.y);
  await page.mouse.click(placa.x, placa.y, { button: 'right' });
  await page.getByRole('menuitem', { name: 'Selecionar Semelhantes em Todos os Slides' }).click();
  await page.waitForTimeout(600);
  const fp = page.getByTestId('format-pane');
  if (!(await fp.count())) {
    await page.mouse.click(placa.x, placa.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Formatar Forma…' }).click();
  }
  await fp.getByRole('tab', { name: 'Tamanho e Propriedades' }).click();
  const logic50 = fp.getByRole('region', { name: 'Lógica' });
  const note50 = await logic50.textContent();
  const before50 = await entries(page);
  await logic50.getByRole('button', { name: 'Definir…' }).nth(1).click(); // Habilitado quando
  await page.waitForTimeout(400);
  const enabled50 = await st<number>(
    page,
    `(s, ids) => ids.filter((id) => (s.doc.slides[id]?.objects?.[0]?.enabledWhen) === 'Placar >= 1').length`,
    FILA,
  );
  summary['similar50'] = { note: note50?.slice(0, 80), enabled: enabled50, entries: (await entries(page)) - before50 };
  check(
    enabled50 === 50 && (await entries(page)) - before50 === 1,
    '(a) 50 objetos de "Selecionar Semelhantes em Todos os Slides" = 1 entrada',
    summary['similar50'],
  );
  await st(page, '(s) => s.undo()');

  // ---------------------------------------------------------------------------------------------------------
  // (i) "Somar 1 em Placar" num botão que JÁ tem link; "Dar item" sem aspas
  // ---------------------------------------------------------------------------------------------------------
  await st(page, '(s) => s.setView({ taskPane: null })');
  await goSlide(page, 'jogo.s3');
  const voltar = await objectCenter(page, 'jogo.s3', 'jogo.s3/2');
  const closed = await measured(page, async () => {
    await page.mouse.click(voltar.x, voltar.y); // objeto (1)
    await page.mouse.click(voltar.x, voltar.y, { button: 'right' }); // (1)
    await page.getByRole('menuitem', { name: 'Configurações de Ação' }).click(); // (1)
    await pane(page).getByRole('checkbox', { name: 'Mudar variável:' }).click(); // (1)
    await page.waitForTimeout(300);
    return { result: null, chars: 0 };
  });
  const voltarClick = ((await objectOf(page, 'jogo.s3', 'jogo.s3/2'))?.['on'] as Json)?.['click'];
  summary['somar1Closed'] = { ...closed, click: voltarClick };
  check(
    canon(voltarClick) ===
      canon([
        { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
        { do: 'goto', slide: 'jogo.s1' },
      ]) &&
      closed.clicks <= 4 &&
      closed.keys.length === 0,
    `(i) "Somar 1 em Placar" com o painel FECHADO: ${closed.clicks} cliques (≤ 4), sem "Mais ações (lista)"`,
    summary['somar1Closed'],
  );
  check((await pane(page).locator('[data-add-action="click"]').count()) === 0, '(i) a lista não abriu');
  const open2 = await measured(page, async () => {
    const mapaNow294 = await objectCenter(page, 'jogo.s3', 'jogo.s3/1');
    await page.mouse.click(mapaNow294.x, mapaNow294.y); // outro objeto (1) — o painel SEGUE a seleção
    await pane(page).getByRole('checkbox', { name: 'Mudar variável:' }).click(); // (1)
    await page.waitForTimeout(300);
    return { result: null, chars: 0 };
  });
  const mapaClick = ((await objectOf(page, 'jogo.s3', 'jogo.s3/1'))?.['on'] as Json)?.['click'];
  summary['somar1Open'] = { ...open2, click: mapaClick };
  check(
    canon(mapaClick) ===
      canon([
        { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
        { do: 'giveItem', list: 'Itens', item: '"mapa"' },
      ]) && open2.clicks <= 2,
    `(i) "Somar 1 em Placar" com o painel ABERTO: ${open2.clicks} cliques (≤ 2)`,
    summary['somar1Open'],
  );
  // Dar item no Voltar: o item pelo seletor (o nome, sem aspas)
  const voltarNow311 = await objectCenter(page, 'jogo.s3', 'jogo.s3/2');
  await page.mouse.click(voltarNow311.x, voltarNow311.y);
  const give = await measured(page, async () => {
    await pane(page).getByRole('checkbox', { name: 'Dar item:' }).click();
    await pane(page).getByRole('combobox', { name: 'Dar item: item' }).click();
    await page.getByRole('option', { name: 'Lanterna' }).click();
    await page.waitForTimeout(300);
    return { result: null, chars: 0 };
  });
  const giveClick = ((await objectOf(page, 'jogo.s3', 'jogo.s3/2'))?.['on'] as Json)?.['click'] as Json[];
  summary['darItem'] = { ...give, click: giveClick };
  check(
    canon(giveClick?.[1]) === canon({ do: 'giveItem', list: 'Itens', item: '"lanterna"' }) && give.chars === 0,
    `(i) "Dar item: Lanterna" pelo seletor, 0 caracteres (${give.clicks} cliques)`,
    summary['darItem'],
  );
  await page.screenshot({ path: join(outDir, 'i-object-boxes.png') });

  // ---------------------------------------------------------------------------------------------------------
  // Se/Senão em blocos: arrastar para DENTRO do "Então" e de volta para FORA (mouse de verdade)
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s1');
  const lugarA = await objectCenter(page, 'jogo.s1', 'jogo.s1/1');
  await page.mouse.click(lugarA.x, lugarA.y);
  await pane(page).getByRole('radio', { name: 'Mais ações (lista)' }).click();
  await pane(page).getByRole('combobox', { name: 'Adicionar ação' }).click();
  await page.getByRole('option', { name: 'Se… senão' }).click();
  await page.waitForTimeout(300);
  const handle = pane(page).locator('[data-action-row="click.0"] [aria-label="Arrastar para reordenar"]').first();
  const thenZone = pane(page).locator('[data-testid="action-list-click.1.then"]').first();
  const drag = async (from: Locator, to: Locator, dy = 0): Promise<void> => {
    const a = (await from.boundingBox())!;
    const b = (await to.boundingBox())!;
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 + 8, { steps: 4 });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2 + dy, { steps: 12 });
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(400);
  };
  await drag(handle, thenZone);
  const inside = ((await objectOf(page, 'jogo.s1', 'jogo.s1/1'))?.['on'] as Json)?.['click'];
  summary['dragIn'] = inside;
  check(
    canon(inside) === canon([{ do: 'if', cond: 'Placar >= 1', then: [{ do: 'goto', slide: 'jogo.s2' }] }]),
    'Se/Senão em blocos: arrastar a ação para DENTRO do "Então"',
    inside,
  );
  await page.screenshot({ path: join(outDir, 'block-drag-in.png') });
  const innerHandle = pane(page)
    .locator('[data-action-row="click.0.then.0"] [aria-label="Arrastar para reordenar"]')
    .first();
  // solta no fim da lista de fora (a área do "Adicionar ação…" dela, fora das linhas)
  await drag(innerHandle, pane(page).locator('[data-add-action="click"]').first());
  const outside = ((await objectOf(page, 'jogo.s1', 'jogo.s1/1'))?.['on'] as Json)?.['click'];
  summary['dragOut'] = outside;
  check(
    canon(outside) ===
      canon([
        { do: 'if', cond: 'Placar >= 1', then: [] },
        { do: 'goto', slide: 'jogo.s2' },
      ]),
    'Se/Senão em blocos: arrastar de volta para FORA do bloco',
    outside,
  );
  // limpa: tira o bloco (o hub volta ao que era)
  await pane(page).locator('[data-action-row="click.0"]').getByRole('button', { name: 'Excluir ação' }).click();

  // ---------------------------------------------------------------------------------------------------------
  // modo Slide: Avançar após 5 s para: Falhou; Regras do Slide (Quando Placar ≥ 3 → Bônus); Mostrar na sequência
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s3');
  await tab(page, 'Jogo');
  await ribbon(page).getByRole('button', { name: 'Regras do Slide…' }).click();
  await pane(page).waitFor();
  const ms = pane(page).getByRole('textbox', { name: 'Avançar após (segundos)' });
  await ms.click();
  await ms.fill('5');
  await pane(page).getByText('Avançar slide', { exact: true }).click();
  await pane(page).getByRole('combobox', { name: 'Avançar após: para' }).click();
  await page.getByRole('option', { name: 'Slide…' }).click();
  await pane(page).getByRole('button', { name: 'Avançar após: slide' }).click();
  await page.getByLabel('Procurar slide').fill('Falhou');
  await page.locator('[data-testid="slide-picker"] [data-slide="jogo.s6"]').first().click();
  await page.getByTestId('slide-field-ok').click();
  const s3 = await raw(page, 'jogo.s3');
  summary['advanceTimer'] = s3['timers'];
  check(
    canon((s3['timers'] as Json[])?.[0]?.['actions']) === canon([{ do: 'goto', slide: 'jogo.s6' }]) &&
      (s3['timers'] as Json[])?.[0]?.['afterMs'] === 5000,
    '(d) "Avançar após 5 s para: Falhou" grava o 1º temporizador',
    s3['timers'],
  );
  await page.screenshot({ path: join(outDir, 'slide-advance-after.png') });

  await goSlide(page, 'jogo.s2');
  const rules = pane(page).getByRole('region', { name: 'Regras do Slide' });
  await rules.getByRole('button', { name: 'Quando [condição]' }).click();
  const condValue = rules.getByRole('textbox', { name: 'Condição: valor' });
  await condValue.click();
  await page.keyboard.type('3');
  await rules.getByText('Fazer', { exact: true }).first().click();
  await rules.getByRole('combobox', { name: 'Adicionar ação' }).first().click();
  await page.getByRole('option', { name: 'Ir para o slide…' }).click();
  await page.waitForTimeout(300);
  // o destino: Bônus
  await rules.getByRole('button', { name: 'Slide', exact: true }).first().click();
  await page.getByLabel('Procurar slide').fill('Bônus');
  await page.locator('[data-testid="slide-picker"] [data-slide="jogo.s5"]').first().click();
  await page.getByTestId('slide-field-ok').click();
  const s2 = await raw(page, 'jogo.s2');
  const w = (s2['watches'] as Json[] | undefined)?.[0];
  summary['slideRule'] = w;
  check(
    w?.['when'] === 'Placar >= 3' && canon(w?.['actions']) === canon([{ do: 'goto', slide: 'jogo.s5' }]),
    'Regras do Slide: "Quando Placar ≥ 3 → Ir para: Bônus" pela interface',
    w,
  );
  const rulePhrase = await rules.locator('[data-rule-phrase]').first().textContent();
  check(
    rulePhrase === 'Quando Placar ≥ 3: Ir para: Bônus (slide 5)',
    '(h) a frase legível da regra no painel',
    rulePhrase,
  );
  await page.screenshot({ path: join(outDir, 'slide-rules.png') });

  // Mostrar na sequência só quando… pela faixa (Apresentação de Slides › Configurar)
  await goSlide(page, 'jogo.s4');
  await tab(page, 'Apresentação de Slides');
  await ribbon(page).getByRole('button', { name: 'Mostrar na sequência só quando…' }).click();
  const showSec = pane(page).getByRole('region', { name: 'Mostrar na sequência só quando' });
  await showSec.getByRole('button', { name: 'Definir…' }).click();
  const s4 = await raw(page, 'jogo.s4');
  const cond4 = await st<string | undefined>(
    page,
    "(s) => s.doc.project.chapters[0].sections[0].conditional?.['jogo.s4']",
  );
  check(
    s4['showWhen'] === 'Placar >= 1' && cond4 === 'Placar >= 1',
    'Mostrar na sequência só quando… (com a cópia da seção)',
    {
      showWhen: s4['showWhen'],
      cond4,
    },
  );
  await st(page, '(s) => s.undo()');

  // ---------------------------------------------------------------------------------------------------------
  // (j) Minigame deste slide: o minigame da engine com Se vencer / Se perder / Checkpoint, sem JSON
  // ---------------------------------------------------------------------------------------------------------
  await goSlide(page, 'jogo.s7');
  const t7 = page.locator('[data-testid="thumbnails"] [data-slide="jogo.s7"]').first();
  await t7.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Minigame deste Slide…' }).click();
  const mg = pane(page).getByRole('region', { name: 'Minigame deste slide' });
  await mg.getByRole('combobox', { name: 'Minigame' }).click();
  await page.getByRole('option', { name: 'Loja (minigame da engine)' }).click();
  const pickSlide = async (button: string, query: string, id: string): Promise<void> => {
    await mg.getByRole('button', { name: button }).click();
    await page.getByLabel('Procurar slide').fill(query);
    await page.locator(`[data-testid="slide-picker"] [data-slide="${id}"]`).first().click();
    await page.getByTestId('slide-field-ok').click();
    await page.waitForTimeout(200);
  };
  await pickSlide('Se vencer (e ao pular): ir para', 'Fim', 'jogo.s8');
  await pickSlide('Se perder: ir para', 'Falhou', 'jogo.s6');
  await pickSlide('Minigame: checkpoint', 'Centro', 'jogo.s1');
  const s7 = await raw(page, 'jogo.s7');
  summary['minigame'] = s7['module'];
  check(
    canon(s7['module']) ===
      canon({
        module: 'loja',
        onWin: [{ do: 'goto', slide: 'jogo.s8' }],
        onLose: [{ do: 'goto', slide: 'jogo.s6' }],
        checkpoint: 'jogo.s1',
      }),
    '(j) Minigame deste slide: Loja com Se vencer/Se perder/Checkpoint, sem o JSON do Objeto',
    s7['module'],
  );
  await page.screenshot({ path: join(outDir, 'j-minigame.png') });

  // Regras do Capítulo… (Jogo › Projeto)
  await tab(page, 'Jogo');
  await ribbon(page).getByRole('button', { name: 'Regras do Capítulo…' }).click();
  const chap = pane(page).getByRole('region', { name: 'Regras do Capítulo' });
  const chapText = (await chap.textContent()) ?? '';
  check(
    /Quando Vida ≤ 0: Fim de jogo: Falhou \(slide 6\)/.test(chapText),
    'Regras do Capítulo: a regra do capítulo em frase',
  );
  await page.screenshot({ path: join(outDir, 'chapter-rules.png') });

  // ---------------------------------------------------------------------------------------------------------
  // (h) selos na faixa e na Classificação; Painel de Seleção; janela Link
  // ---------------------------------------------------------------------------------------------------------
  const badges = async (root: string): Promise<Record<string, { label: string; tip: string }>> =>
    page.evaluate((root) => {
      const out: Record<string, { label: string; tip: string }> = {};
      for (const el of document.querySelectorAll<HTMLElement>(`${root} [data-slide]`)) {
        const b = el.querySelector<HTMLElement>('[data-testid="strip-badges"] span');
        if (b) out[el.dataset['slide'] as string] = { label: b.textContent ?? '', tip: b.title };
      }
      return out;
    }, root);
  await page.locator('[data-testid="thumbnails"] [data-slide="jogo.s1"]').first().scrollIntoViewIfNeeded();
  const strip = await badges('[data-testid="thumbnails"]');
  summary['stripBadges'] = strip;
  const want: Record<string, RegExp> = {
    'jogo.s1': /⛔/,
    'jogo.s2': /ƒ.*✦/,
    'jogo.s3': /ƒ.*⏱.*✦/,
    'jogo.s4': /⏱/,
    'jogo.s5': /↷/,
  };
  for (const [id, re] of Object.entries(want))
    check(re.test(strip[id]?.label ?? ''), `(h) selo da faixa em ${id}: ${strip[id]?.label ?? '(nenhum)'}`, strip[id]);
  check(
    strip['jogo.s3']?.tip.includes('Avançar após 5 s para: Falhou (slide 6)') ?? false,
    '(h) a frase do selo (dica/leitor de tela)',
    strip['jogo.s3']?.tip,
  );
  await page.screenshot({ path: join(outDir, 'h-strip.png') });
  await tab(page, 'Exibir');
  await ribbon(page).getByRole('button', { name: 'Classificação de Slides' }).click();
  await page.waitForTimeout(800);
  const sorter = await badges('body');
  summary['sorterBadges'] = Object.keys(sorter).length;
  check(Object.keys(sorter).length >= 5, `(h) selos na Classificação de Slides: ${Object.keys(sorter).length}`);
  await page.screenshot({ path: join(outDir, 'h-sorter.png') });
  await ribbon(page).getByRole('button', { name: 'Normal' }).click();
  await page.waitForTimeout(500);
  // Painel de Seleção: o ƒ da Casa 1 (Mochila)
  await goSlide(page, 'jogo.s9');
  await tab(page, 'Página Inicial');
  await st(page, "(s) => s.setView({ taskPane: 'selection' })");
  const role = page.locator('[data-role-badge="logic.conditions"]').first();
  await role.waitFor({ timeout: 10_000 });
  check((await role.textContent()) === 'ƒ', '(h) Painel de Seleção: o selo "ƒ"');
  // janela Link: a lista e o aviso do slide com condição
  await goSlide(page, 'jogo.s2');
  const salvar = await objectCenter(page, 'jogo.s2', 'jogo.s2/2');
  await page.mouse.click(salvar.x, salvar.y);
  await page.keyboard.press('Control+k');
  const dialog = page.getByTestId('link-dialog');
  await dialog.waitFor();
  const list = await dialog.getByTestId('link-conditional-list').textContent();
  await dialog.getByLabel('Procurar slide').fill('Bônus');
  await dialog.locator('[data-slide="jogo.s5"]').first().click();
  const warn = await dialog.getByTestId('link-conditional').textContent();
  summary['linkDialog'] = { list, warn };
  check(
    /Bônus/.test(list ?? '') && /o link entra mesmo assim/.test(warn ?? ''),
    '(h) janela Link marca o slide com condição',
    summary['linkDialog'],
  );
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  // ---------------------------------------------------------------------------------------------------------
  // (k) Pesquisar comandos
  // ---------------------------------------------------------------------------------------------------------
  const searches: Record<string, string[]> = {};
  const words: Record<string, RegExp> = {
    regra: /Regras do (Slide|Capítulo)/,
    se: /Regras do Slide|Regras do Capítulo|Mostrar na sequência|Visível quando/,
    quando: /Regras do Slide|Regras do Capítulo|Mostrar na sequência|Visível quando/,
    'esconder slide': /Mostrar na sequência só quando/,
    minigame: /Minigame deste Slide/,
  };
  for (const [q, re] of Object.entries(words)) {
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
      options.slice(0, 3).some((t) => re.test(t)),
      `(k) "${q}" acha a L06 entre os 3 primeiros`,
      options.slice(0, 3),
    );
    await page.keyboard.press('Escape');
  }
  summary['search'] = searches;

  // ---------------------------------------------------------------------------------------------------------
  // (d) na PRÉVIA: o F2 com "esperando…"; temporizador; regra no 3º ponto; "Só deixar avançar"
  // ---------------------------------------------------------------------------------------------------------
  const previewAt = (): Promise<string | null> => st<string | null>(page, "(s) => s.view.ext['preview']?.at ?? null");
  const waitAt = async (want: string, ms = 15_000): Promise<boolean> => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if ((await previewAt()) === want) return true;
      await page.waitForTimeout(25);
    }
    return false;
  };
  const clickInPreview = async (id: string): Promise<void> => {
    await page.locator(`[data-testid="preview-stage"] .nv-o[data-nv-id="${id}"]`).first().click({ force: true });
    await page.waitForTimeout(250);
  };
  const preview: Record<string, unknown> = {};
  // regra do slide: 3 pontos no Aro → Bônus no 3º
  await goSlide(page, 'jogo.s2');
  await page.keyboard.press('Shift+F5');
  preview['enteredS2'] = await waitAt('jogo.s2', 30_000);
  await page.keyboard.press('F2');
  await page.waitForTimeout(600);
  const f2 = await page
    .locator('[data-dev-section="logic.rules"]')
    .first()
    .textContent()
    .catch(() => null);
  preview['f2'] = f2;
  check(
    /esperando Placar ≥ 3 \(slide\).*agora 0/.test(f2 ?? ''),
    '(h) F2 da prévia: "esperando Placar ≥ 3 — agora 0"',
    f2,
  );
  await page.screenshot({ path: join(outDir, 'd-preview-f2.png') });
  await clickInPreview('jogo.s2/1');
  await clickInPreview('jogo.s2/1');
  preview['after2'] = await previewAt();
  await clickInPreview('jogo.s2/1');
  preview['ruleNavigated'] = await waitAt('jogo.s5', 3000);
  preview['after3'] = await previewAt();
  check(
    preview['after2'] === 'jogo.s2' && preview['ruleNavigated'] === true,
    '(d) "Quando Placar ≥ 3 → Bônus" navega no 3º ponto (runtime da lógica, L02)',
    { after2: preview['after2'], after3: preview['after3'] },
  );
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached' }).catch(() => undefined);
  /** Prévia a partir de `from` (Shift+F5): ms do jogo ENTRAR em `from` até entrar em `to` (dentro da página). */
  const timeTo = async (from: string, to: string): Promise<number> => {
    await goSlide(page, from);
    await page.evaluate(
      ({ from, to }) => {
        const w = window as unknown as {
          __vnboboEditor: {
            store: { subscribe(fn: (s: { view: { ext: Record<string, { at?: string }> } }) => void): () => void };
          };
          __l06: { t0: number; t1: number };
        };
        w.__l06 = { t0: 0, t1: 0 };
        const unsub = w.__vnboboEditor.store.subscribe((s) => {
          const at = s.view.ext['preview']?.at;
          if (at === from && !w.__l06.t0) w.__l06.t0 = performance.now();
          if (at === to && w.__l06.t0 && !w.__l06.t1) {
            w.__l06.t1 = performance.now();
            unsub();
          }
        });
      },
      { from, to },
    );
    await page.keyboard.press('Shift+F5');
    const reached = await waitAt(to, 9000);
    const t = await page.evaluate(() => {
      const w = window as unknown as { __l06: { t0: number; t1: number } };
      return w.__l06.t1 && w.__l06.t0 ? Math.round(w.__l06.t1 - w.__l06.t0) : -1;
    });
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached' }).catch(() => undefined);
    return reached ? t : -1;
  };
  // temporizador: "Avançar após 5 s para: Falhou" (entrar no s3 → s6)
  const timings: number[] = [];
  for (let i = 0; i < 5; i++) timings.push(await timeTo('jogo.s3', 'jogo.s6'));
  preview['timerMs'] = timings;
  check(
    // a mediana em 5 s ± 50 ms; cada uma até 1 quadro (16,7 ms) a mais — a entrada e a saída são vistas pelo store
    timings.every((t) => t > 0 && Math.abs(t - 5000) <= 50 + 17) && Math.abs(median(timings) - 5000) <= 50,
    `(d) "Avançar após 5 s para: Falhou" na prévia: ${timings.join(', ')} ms (mediana ${median(timings)}; 5 s ± 50 ms)`,
    timings,
  );
  // (g) QTE pelos DOIS caminhos (s4: "Avançar após 2 s para: Slide… Falhou" × "… para: Próximo slide" — o seguinte,
  // Bônus, é pulado pela condição de sequência, então o "próximo" é o Falhou) jogam igual
  await goSlide(page, 'jogo.s4');
  await tab(page, 'Jogo');
  await ribbon(page).getByRole('button', { name: 'Regras do Slide…' }).click();
  const qteMs = pane(page).getByRole('textbox', { name: 'Avançar após (segundos)' });
  await qteMs.click();
  await qteMs.fill('2');
  await pane(page).getByText('Avançar slide', { exact: true }).click();
  const viaTimer: number[] = [];
  for (let i = 0; i < 3; i++) viaTimer.push(await timeTo('jogo.s4', 'jogo.s6'));
  await goSlide(page, 'jogo.s4');
  await pane(page).getByRole('combobox', { name: 'Avançar após: para' }).click();
  await page.getByRole('option', { name: /^Próximo slide/ }).click();
  await page.waitForTimeout(300);
  const s4qte = await raw(page, 'jogo.s4');
  const viaNext: number[] = [];
  for (let i = 0; i < 3; i++) viaNext.push(await timeTo('jogo.s4', 'jogo.s6'));
  preview['qte'] = { viaTimer, viaNext, advance: s4qte['advance'], timers: s4qte['timers'] };
  check(
    (s4qte['advance'] as Json)['afterMs'] === 2000 &&
      [...viaTimer, ...viaNext].every((t) => t > 0 && Math.abs(t - 2000) <= 50) &&
      Math.abs(median(viaTimer) - median(viaNext)) <= 50,
    `(g) QTE pelos dois caminhos joga igual: temporizador ${viaTimer.join('/')} ms × "Próximo slide" ${viaNext.join('/')} ms`,
    preview['qte'],
  );
  // "Só deixar avançar quando visitou…" segura o clique no hub
  await goSlide(page, 'jogo.s1');
  await page.keyboard.press('Shift+F5');
  await waitAt('jogo.s1', 30_000);
  await page.waitForTimeout(1600); // o "Avançar após 1 s" passou e a condição segura
  preview['hubHeld'] = await previewAt();
  await page.evaluate(() => {
    const w = window as unknown as {
      __vnboboEditor: {
        store: { subscribe(fn: (s: { view: { ext: Record<string, { at?: string }> } }) => void): () => void };
      };
      __l06seq: string[];
    };
    w.__l06seq = [];
    w.__vnboboEditor.store.subscribe((s) => {
      const at = s.view.ext['preview']?.at;
      if (at && w.__l06seq[w.__l06seq.length - 1] !== at) w.__l06seq.push(at);
    });
  });
  await clickInPreview('jogo.s1/1');
  await waitAt('jogo.s2');
  await clickInPreview('jogo.s2/3');
  await waitAt('jogo.s1');
  await clickInPreview('jogo.s1/2');
  await waitAt('jogo.s3');
  await clickInPreview('jogo.s3/2');
  await waitAt('jogo.s1');
  preview['hubReleased'] = await waitAt('jogo.s2', 3000);
  preview['hubSequence'] = await page.evaluate(() => (window as unknown as { __l06seq: string[] }).__l06seq);
  check(
    preview['hubHeld'] === 'jogo.s1' && preview['hubReleased'] === true,
    '(d) "Só deixar avançar quando visitou Lugar A e Lugar B" segura o avanço sozinho até as visitas',
    { held: preview['hubHeld'], released: preview['hubReleased'] },
  );
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached' }).catch(() => undefined);
  summary['preview'] = preview;
  summary['timerMedianMs'] = median(timings.filter((t) => t > 0));

  // ---------------------------------------------------------------------------------------------------------
  // (f) o documento: válido com ENGINE_ACCEPT + integridade; 0 flow.inertNav; 0 flow.tapAnywhereMenu
  // ---------------------------------------------------------------------------------------------------------
  const files = await st<{ project: Project; sections: SectionFile[] }>(
    page,
    `(s) => {
      const p = s.doc.project;
      const sections = p.chapters.flatMap((c) => c.sections.map((sec) => ({
        format: 'novelo/1', chapter: c.id, section: sec.id,
        slides: sec.slides.map((id) => s.doc.slides[id]).filter(Boolean),
      })));
      return JSON.parse(JSON.stringify({ project: p, sections }));
    }`,
  );
  const invalid = [
    ...(validateProject(files.project, ENGINE_ACCEPT).ok ? [] : ['project.json']),
    ...files.sections.filter((f) => !validateSectionFile(f, ENGINE_ACCEPT).ok).map((f) => f.section),
  ];
  const integrity = checkProjectIntegrity(files.project, files.sections).filter((i) => i.severity === 'error');
  const issues = verifyProject(files.project, files.sections).issues;
  const inert = issues.filter((i) => i.code === 'flow.inertNav').length;
  const menu = issues.filter((i) => (i.code as string) === 'flow.tapAnywhereMenu').length;
  const localMenu = tapAnywhereMenuInFiles(files.project, files.sections).length;
  summary['final'] = {
    invalid,
    integrity: integrity.length,
    inert,
    menu,
    localMenu,
    errors: issues.filter((i) => i.severity === 'error').map((i) => i.code),
  };
  check(
    !invalid.length && !integrity.length,
    '(f) o documento valida com ENGINE_ACCEPT e integridade',
    summary['final'],
  );
  check(inert === 0 && menu === 0 && localMenu === 0, '(f) 0 flow.inertNav e 0 flow.tapAnywhereMenu', summary['final']);

  // texto interno na tela; erros de console/HTTP
  const rendered = await page.evaluate((source) => {
    const re = new RegExp(source);
    const out: string[] = [];
    if (re.test(document.body.innerText)) out.push('texto da tela');
    for (const el of document.querySelectorAll<HTMLElement>('[title], [aria-label]'))
      for (const a of ['title', 'aria-label']) {
        const v = el.getAttribute(a);
        if (v && re.test(v)) out.push(`${a}: ${v}`);
      }
    return out;
  }, INTERNAL_TEXT.source);
  check(!rendered.length, '0 texto interno na tela', rendered);
  const errs = [...seen].filter((e) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(e));
  summary['consoleProblems'] = errs;
  check(!errs.length, '0 erro de console/página/HTTP', errs.slice(0, 5));
} catch (e) {
  problems.push(`exceção: ${(e as Error).message.split('\n')[0]}`);
  await shotPage?.screenshot({ path: join(outDir, 'erro.png') }).catch(() => undefined);
} finally {
  summary['problems'] = problems;
  summary['console'] = seenAll.slice(0, 20);
  writeFileSync(join(outDir, 'L06-logic.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  await editor.close();
  rmSync(root, { recursive: true, force: true });
}
console.log(JSON.stringify({ problems }, null, 2));
process.exit(problems.length ? 1 : 0);
