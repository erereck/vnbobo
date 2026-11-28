/**
 * Roteiro do E14 — **JOGO DO ZERO** (PLANO_F4, seção E14; EDITOR §2 fluxo 1) no MICROSOFT EDGE, sobre o BUILD DE
 * PRODUÇÃO (`e2e/support.ts`), num projeto NOVO criado pela interface a partir do modelo "Novela visual" (sintético —
 * nada dos jogos) numa pasta temporária. O que a pessoa faz de verdade, com teclado e mouse, CONTANDO as ações de
 * interface (contador dentro da página — `E14-lib.ts`):
 *
 * A. Arquivo › Novo › Novela visual › CLIQUE no nome sugerido e digitar (troca o sugerido) › Criar.
 * B. 1ª fala a partir do modelo (miniatura, aba Fala, clique no texto, Ctrl+T, digitar) — meta < 1 min desde o
 *    projeto aberto.
 * C. 20 falas de 2 personagens pela Fala v0 (Enter = Nova Fala; Ctrl+1/Ctrl+2 = Falante): ≤ 1 ação por fala do
 *    MESMO falante e ≤ 2 na TROCA (PowerPoint hoje: ~3 e ~15) — e o typewriter que o modelo já traz.
 * D. Tela de título: o texto do título no slide de abertura (duplo clique, Ctrl+T, digitar, Esc) e Jogo › Tela de
 *    Título (título do jogo).
 * E. Escolha com 2 destinos por Ctrl+K: uma fala nova "Caminho B" (Nova Fala depois da "Segunda fala" + Ctrl+↓ para
 *    depois da Escolha) e, no slide de escolha, "Ir ao parque" → Fim e "Ouvir de novo" → Caminho B.
 * F. Variável com placar visível e uma condição: Jogo › Variáveis (Placar); "Ir ao parque" com "Somar 1 em Placar"
 *    (Configurações de Ação › lista) ANTES do salto; no Fim, Inserir › Rótulo de Variável ("Pontos: {Placar}") e
 *    Ao Entrar "Somar 1 em Placar" QUANDO "Placar ≥ 1" (só quem passou pelo parque ganha o bônus).
 *    F'. (conferência) o rótulo nasce LEGÍVEL no Fim escuro (contraste ≥ 4,5:1) e, selecionado, Página Inicial › Fonte
 *    fica ligada nele (Negrito grava `control.style.bold`).
 * G. Música de fundo: na 1ª fala, Inserir › Áudio (WAV gerado) → Reprodução › Reproduzir em Segundo Plano → até o
 *    último slide.
 * H0. (conferência) Ctrl+B SEM Esc, com o texto da Pergunta EM EDIÇÃO → o disco tem o digitado (não vira negrito).
 * H. Ctrl+B → o DISCO: formato, integridade e `@vnbobo/verify` sem erro (e sem bloqueio). H'. Arquivo › Abrir ›
 *    Recentes com o título novo.
 * I. F5 (início do capítulo) → toques: abertura → 1ª fala (o 1º toque completa o typewriter) → Esc volta.
 * J. Apresentação de Slides › Ver como Celular: moldura 800 × 360 com o slide inteiro.
 * K. Jogo › Publicar → "Testar no navegador" abre o SITE; jogado no Edge (mouse, o caminho do parque inteiro:
 *    Novo jogo → 25 falas → Escolha → Fim com "Pontos: 2" LEGÍVEL — cor calculada pelo navegador contra o fundo —,
 *    música tocando) e no Android emulado 800 × 360 com toque
 *    (o caminho B: Caminho B → Fim com "Pontos: 0" — a condição falsa).
 * L. 0 erros de console/HTTP (fora os arquivos OPCIONAIS da persistência), 0 erros do jogo, nada de texto interno no
 *    JS do build.
 *
 * O QR lido por um Android de VERDADE é MANUAL (`docs/TESTE_COM_PESSOAS.md`).
 *
 * Uso: `node packages/editor/e2e/E14-from-scratch.ts [--headed] [--run <n>]` (o `--run` só nomeia o JSON:
 * `local/.cache/editor/E14/from-scratch-<n>.json`; `e2e/run-all.ts` roda 3 vezes seguidas).
 */
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import {
  actionCount,
  checkDisk,
  clickObject,
  clickThumb,
  contrastRatio,
  E14_OUT,
  flush,
  installCounter,
  lastMessage,
  machineLoad,
  makeWav,
  openSite,
  OPTIONAL_404,
  p95,
  pickInLinkDialog,
  projectJson,
  Report,
  ribbonCommand,
  ribbonTab,
  slideIds,
  slideJson,
  st,
  startNewGame,
  task,
  visible,
  waitSaved,
  dragOnStage,
  type Json,
} from './E14-lib.ts';
import {
  FOREGROUND_ARGS,
  launchEdge,
  measureInPage,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUN = args.indexOf('--run') >= 0 ? (args[args.indexOf('--run') + 1] ?? '1') : '1';
const NAME = `from-scratch-${RUN}`;
const report = new Report(NAME);
const shot = (page: Page, name: string): Promise<Buffer> =>
  page.screenshot({ path: join(E14_OUT, `${NAME}-${name}.png`) });

type Who = 'Ana' | 'Beto';
/** Quem fala em cada uma das 20 falas novas (a anterior a elas é da Ana) — o mesmo roteiro do E15. */
const SCRIPT: readonly Who[] = [
  'Ana',
  'Beto',
  'Beto',
  'Ana',
  'Ana',
  'Ana',
  'Beto',
  'Ana',
  'Beto',
  'Beto',
  'Ana',
  'Ana',
  'Beto',
  'Ana',
  'Beto',
  'Beto',
  'Beto',
  'Ana',
  'Beto',
  'Ana',
];
const lineText = (i: number, who: Who): string => `Fala ${i + 1} de ${who}: vamos ver se tudo funciona.`;
const FIRST_LINE = 'Oi, Beto! Vamos fazer um jogo do zero hoje?';
const GAME_TITLE = 'O Jogo do Zero';

/** Objeto do slide pelo nome (o modelo tem nomes: "Título", "Ir ao parque"…). */
async function objectNamed(page: Page, slide: string, name: string): Promise<Json | null> {
  const objs = ((await slideJson(page, slide))['objects'] as Json[]) ?? [];
  return objs.find((o) => o['name'] === name) ?? null;
}

/** Texto puro da caixa com `role` (fala/etiqueta) de um slide. */
const textOf = (o: Json | undefined | null): string =>
  ((o?.['text'] as { paragraphs?: { runs: { text: string }[] }[] } | undefined)?.paragraphs ?? [])
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join('\n');

const projectsRoot = mkdtempSync(join(tmpdir(), 'vnbobo-e14-zero-'));
const files = mkdtempSync(join(tmpdir(), 'vnbobo-e14-zero-files-'));
const wavPath = join(files, 'Tema de Abertura.wav');
writeFileSync(wavPath, makeWav(1500));
const editor = await startEditor({ build: true, server: { roots: { local: projectsRoot } } });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const leaks = scanBuild(editor.outDir ?? '');
report.check(leaks.length === 0, 'L: nada de texto interno no JS do build', leaks);
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
const tasks: Record<string, { actions: number; ms: number; keys: string[] }> = {};
let current: Page | null = null;
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  current = page;
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(editor.base);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  await installCounter(page);

  // --- A. Novo projeto ---------------------------------------------------------------------------
  // como o novato: CLICA no nome sugerido e digita (o clique seleciona o texto todo — antes ficava "Minha novelaJogo…")
  const a = await task(page, async () => {
    await page.getByTestId('backstage-new').click();
    await page.getByTestId('template-novela-visual').click();
    await page.getByLabel('Nome do jogo').click();
    await page.keyboard.type('Jogo do Zero');
    await page.getByTestId('create-project').click();
    return waitOpened(page);
  });
  tasks['A-novo-projeto'] = a;
  const id = await st<string>(page, '(s) => s.doc.project.id');
  const createdTitle = await st<string>(page, '(s) => s.doc.project.title');
  const dir = join(projectsRoot, id);
  report.check(
    a.result.ok && a.result.errors.length === 0 && createdTitle === 'Jogo do Zero' && id === 'jogo-do-zero',
    `A: projeto "${id}" ("${createdTitle}") criado do modelo Novela visual — clique no nome + digitar troca o sugerido`,
    a,
  );
  const tOpened = performance.now();

  // --- B. 1ª fala ---------------------------------------------------------------------------------
  const b = await task(page, async () => {
    await clickThumb(page, 'cap1.s2');
    await page.getByRole('tab', { name: 'Fala' }).click();
    await page.getByTestId('speech-text').click();
    await page.keyboard.press('Control+t');
    await page.keyboard.type(FIRST_LINE);
  });
  tasks['B-primeira-fala'] = b;
  const firstMs = performance.now() - tOpened;
  report.check(
    firstMs < 60_000,
    `B: 1ª fala escrita em ${(firstMs / 1000).toFixed(1)} s desde o projeto aberto (< 1 min)`,
    b,
  );

  // --- C. 20 falas -------------------------------------------------------------------------------
  const perLine: {
    who: Who;
    swap: boolean;
    actions: number;
    keys: string[];
    enterStore: number;
    stage: number;
    thumb: number | null;
  }[] = [];
  let previous: Who = 'Ana';
  for (const [i, who] of SCRIPT.entries()) {
    const before = await actionCount(page);
    await flush(page); // o digitado da fala anterior entra ANTES da medida (gancho de teste, não conta)
    const enter = await measureInPage(page, 'Enter');
    if (who !== previous) await page.keyboard.press(who === 'Ana' ? 'Control+1' : 'Control+2');
    await page.keyboard.type(lineText(i, who));
    const after = await actionCount(page);
    perLine.push({
      who,
      swap: who !== previous,
      actions: after.n - before.n,
      keys: after.log.slice(before.log.length),
      enterStore: enter.storeMs,
      stage: enter.stageMs,
      thumb: enter.thumbMs,
    });
    previous = who;
  }
  const same = perLine.filter((l) => !l.swap);
  const swaps = perLine.filter((l) => l.swap);
  report.set('C_lines', {
    actionsPerLine: perLine.map((l) => l.actions),
    keysPerLine: perLine.map((l) => l.keys.join(' ')),
    maxSame: Math.max(...same.map((l) => l.actions)),
    maxSwap: Math.max(...swaps.map((l) => l.actions)),
    newLineP95: {
      store: p95(perLine.map((l) => l.enterStore)),
      stage: p95(perLine.map((l) => l.stage)),
      thumb: p95(perLine.flatMap((l) => (l.thumb !== null ? [l.thumb] : []))),
    },
  });
  report.check(
    same.every((l) => l.actions <= 1),
    `C: ${same.length} falas do MESMO falante com ≤ 1 ação (${same.map((l) => l.actions).join(' ')})`,
  );
  report.check(
    swaps.every((l) => l.actions <= 2),
    `C: ${swaps.length} TROCAS de falante com ≤ 2 ações (${swaps.map((l) => l.actions).join(' ')})`,
  );
  await flush(page);
  await shot(page, 'C-20-falas');

  // --- D. Tela de título -------------------------------------------------------------------------
  const titleShape = (await objectNamed(page, 'cap1.s1', 'Título'))?.['id'] as string;
  const d = await task(page, async () => {
    await clickThumb(page, 'cap1.s1');
    await clickObject(page, titleShape, { double: true });
    await page.waitForFunction(
      () =>
        (
          window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
        ).__vnboboEditor.store.getState().view.editingText !== null,
    );
    await page.keyboard.press('Control+t');
    await page.keyboard.type(GAME_TITLE);
    await page.keyboard.press('Escape');
    await ribbonCommand(page, 'Jogo', 'game.titleScreen');
    const form = page.getByTestId('title-screen');
    await form.waitFor();
    await form.getByLabel('Título do jogo').fill(GAME_TITLE);
    await form.getByTestId('title-ok').click();
    await form.waitFor({ state: 'detached' });
  });
  tasks['D-tela-de-titulo'] = d;
  const titleText = textOf(await objectNamed(page, 'cap1.s1', 'Título'));
  const projTitle = (await projectJson(page))['title'];
  report.check(
    titleText === GAME_TITLE && projTitle === GAME_TITLE,
    'D: o título no slide de abertura e em Jogo › Tela de Título',
    { titleText, projTitle, d },
  );
  await shot(page, 'D-titulo');

  // --- E. Escolha com 2 destinos (Ctrl+K) ----------------------------------------------------------
  const e = await task(page, async () => {
    // a fala do caminho B: Nova Fala depois da "Segunda fala" e Ctrl+↓ para depois da Escolha
    await clickThumb(page, 'cap1.s3');
    await page.getByTestId('speech-text').click();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+2');
    await page.keyboard.type('Caminho B: então vamos ouvir tudo de novo amanhã.');
    await flush(page);
    const created = (await st<string>(page, '(s) => s.selection.slide')) as string;
    await clickThumb(page, created);
    await page.keyboard.press('Control+ArrowDown');
    await page.waitForTimeout(200);
    // no slide de escolha: cada botão com Ctrl+K
    await clickThumb(page, 'cap1.s4');
    const park = (await objectNamed(page, 'cap1.s4', 'Ir ao parque'))?.['id'] as string;
    const again = (await objectNamed(page, 'cap1.s4', 'Ouvir de novo'))?.['id'] as string;
    await clickObject(page, park);
    await page.keyboard.press('Control+k');
    await pickInLinkDialog(page, { query: 'Fim', slide: 'cap1.s5' });
    await clickObject(page, again);
    await page.keyboard.press('Control+k');
    await pickInLinkDialog(page, { query: 'Caminho B', slide: created });
    return { created, park, again };
  });
  tasks['E-escolha'] = e;
  const order = await slideIds(page);
  const choice = await slideJson(page, 'cap1.s4');
  const objs = choice['objects'] as Json[];
  const nav = (oid: string): unknown => (objs.find((o) => o['id'] === oid)?.['on'] as Json | undefined)?.['click'];
  report.set('E_order', order);
  report.check(
    order.indexOf(e.result.created) === order.indexOf('cap1.s4') + 1 &&
      JSON.stringify(nav(e.result.park)) === JSON.stringify([{ do: 'goto', slide: 'cap1.s5' }]) &&
      JSON.stringify(nav(e.result.again)) === JSON.stringify([{ do: 'goto', slide: e.result.created }]),
    'E: escolha com 2 destinos por Ctrl+K (Fim e Caminho B, logo depois da Escolha)',
    { park: nav(e.result.park), again: nav(e.result.again), created: e.result.created },
  );
  await shot(page, 'E-escolha');

  // --- F. Variável, placar e condição --------------------------------------------------------------
  const f = await task(page, async () => {
    await ribbonCommand(page, 'Jogo', 'game.variables');
    const vars = page.getByTestId('variables-pane');
    await vars.getByLabel('Nome da nova variável').fill('Placar');
    await vars.getByTestId('new-variable-add').click();
    // "Ir ao parque": Somar 1 em Placar ANTES do salto
    await clickThumb(page, 'cap1.s4');
    await clickObject(page, e.result.park);
    await ribbonCommand(page, 'Inserir', 'insert.action');
    const pane = page.getByTestId('actions-pane');
    await pane.waitFor();
    await pane.getByLabel('Mais ações (lista)').check(); // F6 (L06): o antigo "Lista de ações (avançado)"
    await pane.locator('[data-add-action="click"]').click();
    await page.getByRole('option', { name: 'Mudar variável…' }).click();
    await pane.locator('[data-action-row="click.1"]').getByRole('button', { name: 'Mover para cima' }).click();
    // no Fim: o rótulo do placar e o bônus com condição ao entrar
    await clickThumb(page, 'cap1.s5');
    await ribbonCommand(page, 'Inserir', 'insert.variableLabel');
    const field = page.getByLabel('Texto do rótulo');
    await field.fill('Pontos: {Placar}');
    await page.getByTestId('control-ok').click();
    await dragOnStage(page, [330, 380], [630, 440]);
    await ribbonCommand(page, 'Jogo', 'game.slideEvents');
    await pane.waitFor();
    await pane.locator('[data-add-action="onEnter"]').click();
    await page.getByRole('option', { name: 'Mudar variável…' }).click();
    // (a ação nova já abre o formulário dela: o "Quando…" está à vista)
    await pane.getByRole('combobox', { name: 'Quando: tipo' }).click();
    await page.getByRole('option', { name: 'Uma variável…' }).click();
  });
  tasks['F-placar-condicao'] = f;
  const parkOn = (
    ((await slideJson(page, 'cap1.s4'))['objects'] as Json[]).find((o) => o['id'] === e.result.park)?.['on'] as Json
  )['click'];
  const fim = await slideJson(page, 'cap1.s5');
  const label = (fim['objects'] as Json[]).find((o) => (o['control'] as Json | undefined)?.['text'] !== undefined);
  const variables = (await projectJson(page))['variables'] as Json[];
  report.check(
    variables.some((v) => v['name'] === 'Placar') &&
      JSON.stringify(parkOn) ===
        JSON.stringify([
          { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
          { do: 'goto', slide: 'cap1.s5' },
        ]) &&
      (label?.['control'] as Json | undefined)?.['text'] === 'Pontos: {Placar}' &&
      JSON.stringify(fim['onEnter']) ===
        JSON.stringify([{ do: 'setVar', name: 'Placar', op: 'add', value: '1', when: 'Placar >= 1' }]),
    'F: Placar + "Somar 1" antes do salto + Rótulo "Pontos: {Placar}" + Ao Entrar com condição "Placar ≥ 1"',
    { parkOn, label: label?.['control'], onEnter: fim['onEnter'], variables },
  );
  await shot(page, 'F-placar');
  // F'. o placar LEGÍVEL (o verificador da W7 achou "Pontos" preto no Fim escuro, ~1,2:1, sem como mudar pela faixa):
  // a cor nasce contrastando com o fundo e, com o rótulo selecionado, Página Inicial › Fonte age nele (fora das ações
  // contadas do jogo — é conferência)
  const fimBg = ((fim['background'] as Json | undefined)?.['color'] as string | undefined) ?? '#FFFFFF';
  const labelId = label?.['id'] as string;
  const labelColor = ((label?.['control'] as Json | undefined)?.['style'] as Json | undefined)?.['color'] as string;
  const bornRatio = contrastRatio(labelColor ?? '#000000', fimBg);
  await clickThumb(page, 'cap1.s5');
  await clickObject(page, labelId);
  await ribbonTab(page, 'Página Inicial');
  const fontUi = await page.evaluate(() => {
    const on = (sel: string): boolean => {
      const el = [...document.querySelectorAll<HTMLElement>(sel)].find((e) => e.offsetParent !== null);
      return !!el && el.getAttribute('aria-disabled') !== 'true' && !(el as HTMLButtonElement).disabled;
    };
    return {
      color: on('[data-control="font.color"] button[aria-label="Cor da Fonte"]'),
      colorMenu: on('[data-control="font.color"] button[aria-label="Cor da Fonte — mais opções"]'),
      // (o `data-control` da Combobox do Fluent fica no próprio `<input>`)
      family: on('input[data-control="font.family"]'),
      size: on('input[data-control="font.size"]'),
      bold: on('[data-command="text.bold"]'),
    };
  });
  await visible(page, '[data-command="text.bold"]').click();
  await page.waitForTimeout(150);
  const boldStyle = (
    ((await slideJson(page, 'cap1.s5'))['objects'] as Json[]).find((o) => o['id'] === labelId)?.['control'] as Json
  )?.['style'] as Json | undefined;
  report.set('F_label', { fimBg, labelColor, bornRatio, fontUi, boldStyle });
  report.check(
    bornRatio >= 4.5 && Object.values(fontUi).every(Boolean) && boldStyle?.['bold'] === true,
    `F': o Rótulo nasce LEGÍVEL no Fim (${labelColor} sobre ${fimBg}: ${bornRatio}:1, mín. 4,5) e, selecionado, Fonte/Tamanho/Cor da Fonte/Negrito da faixa ficam ligados (Negrito → control.style.bold)`,
    { fontUi, boldStyle },
  );
  await page.keyboard.press('Escape');

  // --- G. Música de fundo -------------------------------------------------------------------------
  const g = await task(page, async () => {
    await clickThumb(page, 'cap1.s2');
    await ribbonTab(page, 'Inserir');
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      visible(page, '[data-command="insert.audio"]').click(),
    ]);
    await chooser.setFiles(wavPath);
    await page.waitForFunction(
      () => {
        const s = (
          window as unknown as {
            __vnboboEditor: {
              store: {
                getState(): {
                  doc: { slides: Record<string, { objects: { kind: string }[] }> };
                  selection: { slide: string };
                };
              };
            };
          }
        ).__vnboboEditor.store.getState();
        return s.doc.slides[s.selection.slide]!.objects.some((o) => o.kind === 'media');
      },
      null,
      { timeout: 30_000 },
    );
    await ribbonCommand(page, 'Reprodução', 'playback.background');
    const dialog = page.getByRole('dialog', { name: 'Reproduzir em Segundo Plano' });
    await dialog.waitFor();
    const all = await slideIds(page);
    await dialog.locator(`[role="option"][data-slide="${all[all.length - 1]}"]`).click();
    await dialog.getByRole('button', { name: 'OK' }).click();
    await dialog.waitFor({ state: 'detached' });
  });
  tasks['G-musica'] = g;
  const tracks = (await projectJson(page))['tracks'] as Json[];
  const track = tracks.find((t) => t['title'] === 'Tema de Abertura');
  const all = await slideIds(page);
  const bgms = await Promise.all(all.map(async (sid) => (await slideJson(page, sid))['bgm'] ?? null));
  const from = all.indexOf('cap1.s2');
  report.check(
    !!track &&
      bgms.slice(from).every((x) => JSON.stringify(x) === JSON.stringify({ track: track['id'] })) &&
      bgms[0] === null,
    'G: Reproduzir em Segundo Plano: faixa nova + música da 1ª fala até o último slide',
    { track, bgms },
  );

  // --- H0. Ctrl+B SEM Esc: com o texto em edição no palco (onde a pessoa mais aperta — escrevendo uma fala). O
  // verificador da W7 achou o Ctrl+B engolido pelo ProseMirror: nada salvo, nada em negrito. Conferência (fora das
  // ações contadas do jogo): o DISCO tem o texto recém-digitado e não sobra alteração pendente.
  const questionBefore = await objectNamed(page, 'cap1.s4', 'Pergunta');
  const question = questionBefore?.['id'] as string;
  const boldsOf = (o: Json | null | undefined): boolean[] =>
    (((o?.['text'] as Json | undefined)?.['paragraphs'] as { runs: Json[] }[] | undefined) ?? []).flatMap((p) =>
      p.runs.map((r) => r['bold'] === true),
    );
  // o negrito que a Pergunta do modelo JÁ tem (o texto digitado no fim herda o do cursor)
  const boldBefore = boldsOf(questionBefore).at(-1) ?? false;
  await clickThumb(page, 'cap1.s4');
  await clickObject(page, question, { double: true });
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
      ).__vnboboEditor.store.getState().view.editingText !== null,
  );
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' (sem Esc)');
  await page.keyboard.press('Control+b');
  const t0b = Date.now();
  let onDisk = false;
  while (!onDisk && Date.now() - t0b < 10_000) {
    await page.waitForTimeout(100);
    onDisk = readdirSync(join(dir, 'chapters', 'cap1')).some((f) =>
      readFileSync(join(dir, 'chapters', 'cap1', f), 'utf8').includes('(sem Esc)'),
    );
  }
  const savedMs = Date.now() - t0b;
  await waitSaved(page, 5_000);
  const stillEditing = (await st<string | null>(page, '(s) => s.view.editingText')) !== null;
  const cleanAfter = !(await st<boolean>(page, '(s) => s.isDirty()')) && !(await page.title()).includes('•');
  const pergunta = await objectNamed(page, 'cap1.s4', 'Pergunta');
  // no perfil português o Ctrl+B é o Salvar: o negrito NÃO muda (o negrito é o Ctrl+N) — todos os trechos, também o
  // digitado, com o negrito que o texto do modelo já tinha (a Pergunta do modelo é negrito)
  const boldAfter = boldsOf(pergunta);
  const boldKept = boldAfter.length > 0 && boldAfter.every((b) => b === boldBefore);
  report.check(
    onDisk && stillEditing && cleanAfter && textOf(pergunta).endsWith('(sem Esc)') && boldKept,
    `H0: Ctrl+B com o texto EM EDIÇÃO (sem Esc) salva em ${savedMs} ms: "(sem Esc)" no disco, sem alteração pendente, o negrito como estava, a edição continua`,
    { onDisk, stillEditing, cleanAfter, boldBefore, boldAfter, title: await page.title() },
  );
  await page.keyboard.press('Escape');

  // --- H. gravar e conferir o disco ---------------------------------------------------------------
  await page.locator('[data-testid="slide-canvas"]').focus();
  const h = await task(page, async () => {
    await page.keyboard.press('Control+b');
    return waitSaved(page);
  });
  tasks['H-salvar'] = { ...h, result: undefined } as never;
  const disk = checkDisk(dir);
  report.set('H_disk', {
    errors: disk.errors,
    counts: disk.verify.counts,
    slides: disk.project.chapters[0]?.sections.flatMap((s) => s.slides).length,
  });
  report.check(
    h.result && disk.errors.length === 0 && !disk.blocking,
    'H: Ctrl+B → no disco, formato/integridade/@vnbobo/verify sem erro e sem bloqueio',
    { errors: disk.errors, counts: disk.verify.counts },
  );
  // H'. Arquivo › Abrir › Recentes com o título NOVO (Jogo › Tela de Título) depois de salvar — antes ficava o da
  // criação (verificador da W7). Conferência fora das ações contadas.
  await page.getByRole('button', { name: 'Arquivo' }).click();
  await page.getByTestId('backstage-open').click();
  const recentCard = page.locator(`[data-testid="recent-dev:local/${id}"]`);
  await recentCard.waitFor({ timeout: 10_000 });
  const recentTitle = (await recentCard.locator('.fui-Text').first().textContent())?.trim() ?? '';
  report.check(
    recentTitle === GAME_TITLE,
    `H': Arquivo › Abrir › Recentes mostra o título novo depois de salvar ("${recentTitle}")`,
  );
  await page.getByRole('button', { name: 'Voltar ao projeto' }).click();
  await page.getByTestId('start-screen').waitFor({ state: 'detached', timeout: 10_000 });

  // --- I. F5 ----------------------------------------------------------------------------------------
  const previewAt = (): Promise<string | null> =>
    st(page, '(s) => (s.view.ext["preview"] && s.view.ext["preview"].at) || null');
  const waitAt = async (want: string, ms = 20_000): Promise<boolean> => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if ((await previewAt()) === want) return true;
      await page.waitForTimeout(60);
    }
    return false;
  };
  const stageCenter = async (): Promise<{ x: number; y: number }> => {
    const box = (await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height * 0.4 };
  };
  await page.locator('[data-testid="slide-canvas"]').focus();
  const i1 = await task(page, async () => {
    await page.keyboard.press('F5');
    const atStart = await waitAt('cap1.s1');
    const c = await stageCenter();
    // abertura (toque em qualquer lugar): o 1º toque pode só terminar a animação de entrada do título — como no
    // jogo publicado; conta quantos toques levaram à 1ª fala
    let openingTaps = 0;
    let atLine = false;
    while (!atLine && openingTaps < 4) {
      await page.mouse.click(c.x, c.y);
      openingTaps++;
      atLine = await waitAt('cap1.s2', 2_500);
    }
    await page.waitForTimeout(150);
    await page.mouse.click(c.x, c.y); // completa o typewriter
    await page.waitForTimeout(250);
    const stillLine = (await previewAt()) === 'cap1.s2';
    const text = await page.evaluate(
      () => document.querySelector('[data-testid="preview-stage"] .nv-slide')?.textContent ?? '',
    );
    await shot(page, 'I-F5-fala');
    await page.mouse.click(c.x, c.y); // avança
    const next = await waitAt(all[all.indexOf('cap1.s2') + 1] as string);
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
    return { atStart, openingTaps, atLine, stillLine, typed: text.includes(FIRST_LINE.slice(0, 12)), next };
  });
  tasks['I-F5'] = i1 as never;
  report.check(
    i1.result.atStart && i1.result.atLine && i1.result.stillLine && i1.result.typed && i1.result.next,
    'I: F5 começa na abertura; toque → 1ª fala; o 1º toque completa o typewriter, o 2º avança; Esc volta',
    i1.result,
  );

  // --- J. Ver como Celular --------------------------------------------------------------------------
  await clickThumb(page, 'cap1.s4');
  const j = await task(page, async () => {
    await ribbonCommand(page, 'Apresentação de Slides', 'show.asPhone');
    await page.waitForSelector('[data-testid="preview"][data-phone="1"]', { timeout: 20_000 });
    await page.waitForTimeout(400);
    const frame = await page.evaluate(() => {
      const fr = document.querySelector<HTMLElement>('[data-testid="preview-frame"]');
      const sl = document.querySelector<HTMLElement>('[data-testid="preview-stage"] .nv-slide');
      const a = fr?.getBoundingClientRect();
      const b = sl?.getBoundingClientRect();
      return {
        w: fr?.clientWidth ?? 0,
        h: fr?.clientHeight ?? 0,
        slide: sl?.dataset['nvSlide'] ?? null,
        inside: !!(
          a &&
          b &&
          b.left >= a.left - 1 &&
          b.right <= a.right + 1 &&
          b.top >= a.top - 1 &&
          b.bottom <= a.bottom + 1
        ),
      };
    });
    await shot(page, 'J-ver-como-celular');
    await page.keyboard.press('Escape');
    await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
    return frame;
  });
  tasks['J-ver-como-celular'] = j as never;
  report.check(
    j.result.w === 800 && j.result.h === 360 && j.result.slide === 'cap1.s4' && j.result.inside,
    'J: Ver como Celular = moldura 800 × 360 com o slide de escolha inteiro',
    j.result,
  );

  // --- K. Publicar e jogar o site --------------------------------------------------------------------
  const k = await task(page, async () => {
    await ribbonCommand(page, 'Jogo', 'game.publish');
    const dialog = page.locator('[data-testid="publish-dialog"]');
    await dialog.waitFor();
    const t0 = Date.now();
    let pub: Json = {};
    for (;;) {
      pub = await st<Json>(page, '(s) => JSON.parse(JSON.stringify(s.view.ext["publish"] ?? {}))');
      if (pub['phase'] === 'done' || pub['phase'] === 'refused' || pub['phase'] === 'failed') break;
      if (Date.now() - t0 > 300_000) break;
      await page.waitForTimeout(150);
    }
    await shot(page, 'K-publicar');
    let url: string | null = null;
    if (pub['phase'] === 'done') {
      const [tab] = await Promise.all([
        page.context().waitForEvent('page'),
        dialog.locator('[data-testid="publish-test"]').click(),
      ]);
      await tab.waitForLoadState();
      url = tab.url();
      await tab.close();
    }
    return { pub, url, ms: Date.now() - t0 };
  });
  const pubResult = k.result.pub['result'] as { files: unknown[]; bytes: number; outDir: string } | undefined;
  tasks['K-publicar'] = { actions: k.actions, ms: k.ms, keys: k.keys };
  report.set('K_publish', {
    phase: k.result.pub['phase'],
    ms: k.result.ms,
    files: pubResult?.files.length,
    bytes: pubResult?.bytes,
    url: k.result.url,
    refusal: k.result.pub['refusal'] ?? null,
  });
  report.check(
    k.result.pub['phase'] === 'done' && !!k.result.url,
    'K: Jogo › Publicar terminou e "Testar no navegador" abriu o site',
    {
      phase: k.result.pub['phase'],
      refusal: k.result.pub['refusal'],
      message: k.result.pub['message'],
    },
  );
  if (pubResult?.outDir) {
    // DIRECAO #26/#27: nenhuma fonte da Microsoft/Monotype nem caminho local nos dados publicados
    const list = (d: string): string[] =>
      readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? list(join(d, n)) : [join(d, n)]));
    const all = list(pubResult.outDir);
    const msFonts = all.filter((f) =>
      /calibri|comic ?sans|comicbd|arial|segoe|trebuc|tahoma|verdana|\.fntdata$/i.test(f),
    );
    const leakPaths: string[] = [];
    for (const f of all.filter((x) => /\.(json|js|html|css|webmanifest|txt|md)$/i.test(x))) {
      const text = readFileSync(f, 'utf8');
      if (/[A-Za-z]:\\\\(Users|Windows)|AppData|\/Users\/[a-z]|vnbobo-e14-zero/i.test(text))
        leakPaths.push(f.slice(pubResult.outDir.length));
    }
    report.set('K_privacy', { files: all.length, msFonts, leakPaths });
    report.check(
      msFonts.length === 0 && leakPaths.length === 0,
      `K: o site publicado (${all.length} arquivos) sem fonte da Microsoft e sem caminho local (DIRECAO #26/#27)`,
      { msFonts, leakPaths },
    );
  }
  if (k.result.url) {
    // K1. Edge de mesa: o caminho do PARQUE do começo ao fim, com o mouse
    const site = await openSite(browser, k.result.url, false);
    await startNewGame(site);
    const path: string[] = [];
    let ok = await site.until('cap1.s1');
    for (let n = 0; ok && n < 120; n++) {
      const at = await site.slide();
      if (at && path.at(-1) !== at) path.push(at);
      if (at === 'cap1.s4' || at === 'cap1.s5') break;
      await site.tapStage();
      await site.page.waitForTimeout(220);
    }
    const atChoice = (await site.slide()) === 'cap1.s4';
    const tappedPark = atChoice && (await site.tapObject(e.result.park));
    const atEnd = await site.until('cap1.s5');
    await site.page.waitForTimeout(600);
    const vars = await site.vars();
    const shown = await site.page.evaluate(() => document.querySelector('.nv-slide')?.textContent ?? '');
    const bgm = await site.page.evaluate(
      () =>
        (window as unknown as { __vnbobo: { game(): { state: { bgm?: unknown } } | null } }).__vnbobo.game()?.state
          .bgm ?? null,
    );
    await site.page.screenshot({ path: join(E14_OUT, `${NAME}-K1-site-fim-parque.png`) });
    // o placar como APARECE (cor e peso calculados pelo navegador) contra o fundo do Fim — não só o textContent
    const drawn = await site.page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.nv-slide .nv-label');
      const cs = el ? getComputedStyle(el) : null;
      return { text: el?.textContent ?? '', color: cs?.color ?? '', weight: cs?.fontWeight ?? '' };
    });
    const drawnRatio = contrastRatio(drawn.color, fimBg);
    const errs = await site.errors();
    report.check(
      atChoice &&
        tappedPark &&
        atEnd &&
        vars['Placar'] === 2 &&
        /Pontos: 2/.test(shown) &&
        drawn.text === 'Pontos: 2' &&
        drawnRatio >= 4.5 &&
        Number(drawn.weight) >= 700 &&
        !!bgm &&
        errs.length === 0 &&
        site.problems.length === 0,
      `K1: site no Edge (mouse): ${path.length} slides até a Escolha → "Ir ao parque" → Fim com "Pontos: 2" LEGÍVEL (${drawn.color} sobre ${fimBg}: ${drawnRatio}:1, negrito) (1 + bônus da condição), música tocando, 0 erros`,
      { path: path.length, vars, shown: shown.slice(0, 120), drawn, bgm, errs, problems: site.problems },
    );
    await site.close();
    // K2. Android emulado 800 × 360 com TOQUE: o caminho B (a condição é falsa: sem bônus)
    const phone = await openSite(browser, k.result.url, true);
    await startNewGame(phone);
    await phone.until('cap1.s1');
    await phone.page.evaluate(
      (sid) => (window as unknown as { __vnbobo: { goto(id: string): Promise<void> } }).__vnbobo.goto(sid),
      'cap1.s4',
    );
    const atChoice2 = await phone.until('cap1.s4');
    await phone.page.waitForTimeout(400);
    const tappedAgain = await phone.tapObject(e.result.again);
    const atB = await phone.until(e.result.created);
    await phone.page.waitForTimeout(300);
    await phone.tapStage(); // completa o typewriter
    await phone.page.waitForTimeout(300);
    await phone.tapStage(); // avança
    const atEnd2 = await phone.until('cap1.s5');
    await phone.page.waitForTimeout(600);
    const vars2 = await phone.vars();
    const shown2 = await phone.page.evaluate(() => document.querySelector('.nv-slide')?.textContent ?? '');
    await phone.page.screenshot({ path: join(E14_OUT, `${NAME}-K2-android-fim-B.png`) });
    const errs2 = await phone.errors();
    report.check(
      atChoice2 &&
        tappedAgain &&
        atB &&
        atEnd2 &&
        (vars2['Placar'] ?? 0) === 0 &&
        /Pontos: 0/.test(shown2) &&
        errs2.length === 0 &&
        phone.problems.length === 0,
      'K2: site no Android emulado 800 × 360 (toque): "Ouvir de novo" → Caminho B → Fim com "Pontos: 0" (condição falsa), 0 erros',
      { vars: vars2, shown: shown2.slice(0, 120), errs: errs2, problems: phone.problems },
    );
    await phone.close();
  }

  // --- L. erros ---------------------------------------------------------------------------------------
  const problems = seen.filter((p) => !OPTIONAL_404.test(p));
  report.check(problems.length === 0, 'L: 0 erros de console/HTTP no editor', problems.slice(0, 10));
  report.set('lastMessage', await lastMessage(page));
  const total = Object.values(tasks).reduce((n, t) => n + t.actions, 0);
  report.set('tasks', tasks);
  report.set('totalActions', total);
  report.set('loadAfter', await machineLoad());
  await ctx.close();
} catch (err) {
  await current?.screenshot({ path: join(E14_OUT, `${NAME}-falha.png`) }).catch(() => undefined);
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  rmSync(projectsRoot, { recursive: true, force: true });
  rmSync(`${projectsRoot} - publicados`, { recursive: true, force: true });
  rmSync(files, { recursive: true, force: true });
}
const out = report.write();
console.log(`\nE14 jogo do zero (${NAME}): ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
