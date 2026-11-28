/**
 * Aceitação da F5 — critério (f) da V08 (docs/PLANO_F5.md, V08): **o caminho real do Erick, numa CÓPIA do Salve**, no
 * MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO, com teclado, mouse e a área de transferência de verdade e o CONTADOR de
 * ações do E14. `copyLocalProject` (pulado sem `local/projects/salve`); nada do jogo neste arquivo: o slide do Ato II,
 * o kit da caixa e os falantes são DESCOBERTOS no projeto (`test/v08-salve-kit.ts`, as MESMAS comparações do teste
 * `test/v08-salve.test.ts`); a saída (privada, em `local/.cache/editor/V08/`) leva só números e IDs.
 *
 * A. Arquivo › **Concluir migração** (pergunta → Concluir): o projeto deixa de ser regravado pela importação
 *    (`editor.json` "owned"; o documento não muda).
 * B. **Criar layout a partir da seleção** num slide do Ato II: Exibir › Painel de Seleção, clique + Ctrl+clique nas 5
 *    peças (caixa, retrato, nome, fala, "Z") → Jogo › Layouts de Jogo › Criar layout a partir da seleção… → as 5 vagas,
 *    a máquina de escrever (Expandir por letra) e o "Z" (esmaecer depois) tirados da timeline; "Só criar o layout"
 *    (o Ato II fica como está) → Criar → o Slide Mestre abre no layout novo → Fechar.
 * C. **Personagens a partir das imagens do projeto** (V04): numa fala de cada um dos 3 que mais falam, Jogo ›
 *    Personagens › Criar personagem a partir desta fala — 0 arquivo importado.
 * D. **O começo do Ato III numa seção nova**: no slide do Ato II, Página Inicial › Novo Slide ▾ › o layout novo (o slide
 *    nasce com o CENÁRIO dele), Recortar/Colar nas miniaturas até o fim do capítulo, botão direito › Adicionar Seção ›
 *    "Ato III - Continuação"; o retrato do Ato II copiado (Ctrl+C/Ctrl+V) e levado para o lado (painel Formatar ›
 *    Tamanho e Propriedades › Posição: o colado fica EMBAIXO da vaga Retrato, que pega o arrasto) = o sprite.
 * E. **20 falas** pela aba Fala dos 3 personagens (a 1ª no slide novo; 19 pela Nova Fala — Enter; Ctrl+1/2/3 = falante)
 *    e **2 passos de movimento** (Jogo › Fala › Novo passo de movimento + arrastar o sprite; Ctrl+Enter continua) —
 *    ações contadas (≤ 1 por fala do mesmo falante, ≤ 2 na troca).
 * F. Ctrl+B → o DISCO: formato (com a F5), integridade e `@vnbobo/verify` sem erro; a seção nova com 20 falas + 2
 *    passos; **0 objetos copiados**; o palco RESOLVIDO de cada fala nova = o do slide do Ato II (caixa, cores, fontes e a
 *    animação, objeto a objeto, a menos do texto); nenhum asset novo; as seções que já existiam byte a byte iguais, a
 *    menos do FIM do capítulo (W19, correção final do autor-02): o "Ao terminar" do último slide de antes (Marcar
 *    concluído + Encerrar) passa para o último slide da seção nova e o de antes volta a só avançar — as falas novas
 *    ficam alcançáveis (antes o toque no fim antigo encerrava o jogo e o Verificar acusava os 22 slides novos).
 * G. Shift+F5 na 1ª fala nova: a prévia toca a fala no palco do jogador e os toques passam pelas falas novas.
 * H. 0 erros de console/HTTP (fora os arquivos opcionais da persistência).
 *
 * Uso: `node packages/editor/e2e/V08-salve.ts [--headed]`. Saída: `local/.cache/editor/V08/V08-salve.json`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { WEB_FONTS } from '@vnbobo/fonts';
import {
  checkProjectIntegrity,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type LayoutDef,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import type { Page } from 'playwright-core';
import { chapterEndSlide, isEndLink } from '../src/doc/chapter-ends.ts';
import { proposeCharacter } from '../src/doc/commands/characters.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { compareWithModel, salveKit } from '../test/v08-salve-kit.ts';
import {
  actionCount,
  clickObject,
  clickThumb,
  dragScreen,
  flush,
  installCounter,
  ribbonCommand,
  ribbonTab,
  st,
  task,
  toClient,
  visible,
  waitSaved,
  type Json,
} from './E14-lib.ts';
import { hook, historyLength, machineLoad, OPTIONAL, V08_OUT, V08Report, waitLoaded } from './V08-lib.ts';
import {
  copyLocalProject,
  FOREGROUND_ARGS,
  launchEdge,
  measureInPage,
  REPO_ROOT,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const report = new V08Report('V08-salve');
const shot = (page: Page, name: string): Promise<Buffer> =>
  page.screenshot({ path: join(V08_OUT, `salve-${name}.png`) });

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'salve', 'project.json'))) {
  console.log('V08-salve: sem local/projects/salve — pulado');
  process.exit(0);
}

const SECTION_TITLE = 'Ato III - Continuação';
const LAYOUT_NAME = 'Caixa do Ato II';
/** Quem fala nas 20 falas (índice do personagem, na ordem em que foram criados = Ctrl+1/2/3). */
const SPEAKERS = [0, 0, 1, 1, 2, 0, 1, 1, 2, 2, 0, 1, 0, 0, 2, 1, 1, 0, 2, 0] as const;
/** Passo de movimento depois da 7ª e da 14ª fala (índices 6 e 13). */
const STEPS_AFTER = new Set([6, 13]);

function loadDir(dir: string): { project: Project; sections: SectionFile[]; doc: EditorDoc } {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return { project, sections, doc: createDoc(project, sections) };
}

/** Conteúdo de cada arquivo JSON do projeto (o que a gravação reescreveu). */
function snapshotFiles(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.json')) out.set(relative(dir, p).replaceAll('\\', '/'), readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out;
}

const selected = (page: Page): Promise<string> => st<string>(page, '(s) => s.selection.slide');
const selectedObjects = (page: Page): Promise<string[]> => st<string[]>(page, '(s) => [...s.selection.objects]');

/** O objeto do slide VISTO (resolvido) pelo gancho da V03. */
async function viewObject(page: Page, slide: string, id: string): Promise<Json | null> {
  const objs = await hook<Json[]>(page, 'speech', 'viewObjects', slide);
  return objs.find((o) => o['id'] === id) ?? null;
}

/** Arrasta um objeto do palco (pelo centro, em pt) por `dx`,`dy` pt. */
async function dragObject(page: Page, slide: string, id: string, dx: number, dy: number): Promise<void> {
  const o = await viewObject(page, slide, id);
  if (!o) throw new Error(`objeto ${id} fora do palco de ${slide}`);
  const cx = (o['x'] as number) + (o['w'] as number) / 2;
  const cy = (o['y'] as number) + (o['h'] as number) / 2;
  await dragScreen(page, await toClient(page, cx, cy), await toClient(page, cx + dx, cy + dy));
  await page.waitForTimeout(150);
}

/** O `project.json` em memória passa no validador (o que o Ctrl+B exige)? Os erros, por fase. */
const phaseErrors: Record<string, string[]> = {};
async function notePhase(page: Page, phase: string): Promise<void> {
  const p = await st<Project>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project))');
  const v = validateProject(p);
  phaseErrors[phase] = v.ok ? [] : v.errors.map((e) => `${e.path}: ${e.message}`).slice(0, 6);
}

// ---------------------------------------------------------------------------
// O projeto (no Node, da cópia): o slide do Ato II com a caixa padrão, o kit e os 3 que mais falam
// ---------------------------------------------------------------------------

const copy = copyLocalProject('salve');
const before = loadDir(copy.dir);
const chapter = before.project.chapters[0]!;
const act2 = chapter.sections.find((s) => /Ato II/.test(s.title) && !/III/.test(s.title));
const model = act2?.slides.map((id) => before.doc.slides[id] as Slide).find((s) => s && salveKit(s));
if (!act2 || !model) {
  report.check(false, 'um slide do Ato II com a caixa padrão (o kit)');
  report.write();
  copy.cleanup();
  process.exit(1);
}
const kit = salveKit(model)!;
const byName = new Map<string, SlideId[]>();
for (const id of orderedSlideIds(before.project)) {
  const p = proposeCharacter(before.doc, id);
  if (p.name && p.icon && p.color && !/^\?+$/.test(p.name)) byName.set(p.name, [...(byName.get(p.name) ?? []), id]);
}
const top = [...byName.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
const lastSlide = chapter.sections.at(-1)!.slides.at(-1) as SlideId;
const files0 = snapshotFiles(copy.dir);
const assets0 = Object.keys(before.project.assets).length;
/** "Slides que o jogador nunca alcança" ANTES da edição (as falas novas não podem somar a isso). */
const unreachable0 =
  verifyProject(before.project, before.sections, { freeFontFamilies: Object.keys(WEB_FONTS) }).counts?.[
    'flow.unreachable'
  ] ?? 0;
report.set('found', {
  model: model.id,
  act2Section: act2.id,
  kit: kit.ids,
  speakers: top.map(([, s]) => s.length),
  lastSlide,
});

const editor = await startEditor({ build: true, server: copy.server });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
const tasks: Record<string, { actions: number; ms: number; keys?: string[] }> = {};
let current: Page | null = null;
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  current = page;
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: editor.base });
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  const t0 = Date.now();
  await page.goto(`${editor.base}?project=local/salve`);
  const opened = await waitOpened(page);
  await waitLoaded(page);
  report.check(opened.ok, `abrir a cópia do Salve (${Date.now() - t0} ms até o projeto inteiro)`, opened.errors);
  await installCounter(page);

  // --- A. Concluir migração ----------------------------------------------------------------------------------
  const migratingBefore = await st<boolean>(page, '(s) => !!(s.view.ext["io"] && s.view.ext["io"].migrating)');
  const a = await task(page, async () => {
    await page.getByTestId('file-tab').click();
    await page.getByTestId('backstage-conclude').click();
    await page.getByTestId('conclude-confirm').click();
    await page.waitForFunction(
      () =>
        (
          (
            window as unknown as {
              __vnboboEditor: { store: { getState(): { view: { ext: Record<string, { migrating?: boolean }> } } } };
            }
          ).__vnboboEditor.store.getState().view.ext['io'] as { migrating?: boolean } | undefined
        )?.migrating === false,
      null,
      { timeout: 60_000 },
    );
  });
  tasks['A-migracao'] = { actions: a.actions, ms: a.ms };
  const meta = existsSync(join(copy.dir, 'editor.json'))
    ? (JSON.parse(readFileSync(join(copy.dir, 'editor.json'), 'utf8')) as { state?: string })
    : {};
  report.check(
    migratingBefore && meta.state === 'owned',
    `A: Arquivo › Concluir migração — "em migração" → editor.json "${meta.state}" (${a.actions} ações)`,
  );
  // de volta ao editor (a faixa), se o Arquivo ficou aberto
  // (o Arquivo continua aberto depois de Concluir migração, na página Informações: "Voltar")
  const back = page.getByRole('button', { name: /^Voltar/ }).first();
  if (
    await back.waitFor({ timeout: 5_000 }).then(
      () => true,
      () => false,
    )
  )
    await back.click();
  await page.getByTestId('thumbnails').waitFor({ timeout: 15_000 });

  // --- B. Criar layout a partir da seleção (Ato II) -------------------------------------------------------------
  await clickThumb(page, model.id);
  const modelRaw0 = await st<string>(page, '(s, id) => JSON.stringify(s.doc.slides[id])', model.id);
  const h0 = await historyLength(page);
  const b = await task(page, async () => {
    if (!(await page.getByTestId('selection-pane').count())) await ribbonCommand(page, 'Exibir', 'view.selectionPane');
    const pane = page.getByTestId('selection-pane');
    await pane.waitFor({ timeout: 15_000 });
    for (const [i, id] of kit.ids.entries()) {
      const row = pane.locator(`li[data-object="${id}"]`).first();
      await row.scrollIntoViewIfNeeded();
      await row.click(i === 0 ? {} : { modifiers: ['Control'] });
    }
    const sel = await selectedObjects(page);
    await ribbonCommand(page, 'Jogo', 'layout.fromSelection');
    const dlg = page.getByRole('dialog', { name: 'Criar layout a partir da seleção' });
    await dlg.waitFor({ timeout: 15_000 });
    const slots = (await dlg.locator('[data-plan-slots]').getAttribute('data-plan-slots')) ?? '';
    const typewriter = (await dlg.textContent())?.match(/Máquina de escrever: ([^.]+)\./)?.[1] ?? '';
    const name = dlg.getByLabel('Nome do layout');
    await name.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.type(LAYOUT_NAME);
    await dlg.getByRole('radio', { name: 'Só criar o layout' }).click();
    await page.getByTestId('from-selection-create').click();
    await page.locator('[data-master-window]').waitFor({ timeout: 20_000 });
    const made = (await page.locator('[data-master-window]').getAttribute('data-master-window')) as string;
    await page.locator('[data-master-stage] [data-view="ready"]').first().waitFor({ timeout: 20_000 });
    await shot(page, 'B-mestre');
    await page.locator('[data-master-close]').click();
    await page.locator('[data-master-window]').waitFor({ state: 'detached', timeout: 10_000 });
    return { sel, slots, typewriter, made };
  });
  tasks['B-layout'] = { actions: b.actions, ms: b.ms };
  await notePhase(page, 'B');
  const layoutId = b.result.made;
  const layout = await st<LayoutDef | null>(
    page,
    '(s, id) => JSON.parse(JSON.stringify((s.doc.project.layouts ?? []).find((l) => l.id === id) ?? null))',
    layoutId,
  );
  const modelRaw1 = await st<string>(page, '(s, id) => JSON.stringify(s.doc.slides[id])', model.id);
  report.set('B_layout', {
    selected: b.result.sel.length,
    slots: b.result.slots,
    typewriter: b.result.typewriter,
    layout: layoutId,
    entries: (await historyLength(page)) - h0,
  });
  report.check(
    [...b.result.sel].sort().join() === [...kit.ids].sort().join(),
    `B: Painel de Seleção — as 5 peças do kit selecionadas (clique + Ctrl+clique)`,
    b.result.sel,
  );
  report.check(
    b.result.slots.split(' ').sort().join() === 'advance,box,dialogue,portrait,speaker' &&
      layout?.slots?.length === 5 &&
      !!layout.typewriter &&
      (await historyLength(page)) - h0 === 1 &&
      modelRaw1 === modelRaw0,
    `B: Criar layout a partir da seleção — "${LAYOUT_NAME}" com 5 vagas (${b.result.slots}), máquina de escrever "${b.result.typewriter}", 1 entrada; o Ato II igual (só criar), ${b.actions} ações`,
    { slots: b.result.slots, typewriter: layout?.typewriter ?? null },
  );

  // --- C. Personagens a partir das falas (imagens do projeto) -------------------------------------------------
  const c = await task(page, async () => {
    for (const [, slides] of top) {
      await clickThumb(page, slides[0] as string);
      await ribbonCommand(page, 'Jogo', 'character.fromLine');
      // o personagem criado aparece na janela Personagens (nome, cor, retrato): Fechar
      await page.getByTestId('characters-dialog').waitFor({ timeout: 15_000 });
      await page.getByTestId('characters-close').click();
      await page.getByTestId('characters-dialog').waitFor({ state: 'detached', timeout: 10_000 });
    }
  });
  tasks['C-personagens'] = { actions: c.actions, ms: c.ms };
  await notePhase(page, 'C');
  const chars = await st<Json[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.characters))');
  const assets1 = await st<number>(page, '(s) => Object.keys(s.doc.project.assets).length');
  report.check(
    chars.length === 3 && new Set(chars.map((x) => x['icon'])).size === 3 && assets1 === assets0,
    `C: 3 personagens a partir das falas dos 3 que mais falam (Jogo › Personagens › Criar personagem a partir desta fala), retratos do projeto, 0 arquivo importado, ${c.actions} ações`,
    chars.map((x) => ({ icon: x['icon'], color: x['color'] })),
  );

  // --- D. O slide novo no fim, com o cenário do Ato II, a seção nova e o sprite -------------------------------
  const d = await task(page, async () => {
    // Novo Slide ▾ › o layout novo, a partir do slide do Ato II (nasce com o fundo dele)
    await clickThumb(page, model.id);
    await ribbonTab(page, 'Página Inicial');
    await visible(page, '[data-control="slide.newMenu"]').click();
    await page.locator(`[data-new-with-layout="${layoutId}"]`).first().click();
    await page.waitForTimeout(300);
    const made = await selected(page);
    // Recortar nas miniaturas e Colar depois do último slide do capítulo
    await clickThumb(page, made);
    await page.keyboard.press('Control+x');
    await page.waitForTimeout(300);
    await clickThumb(page, lastSlide);
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(500);
    const base = await selected(page);
    // botão direito › Adicionar Seção › nome
    await page.locator(`[data-testid="thumbnails"] [data-slide="${base}"]`).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Adicionar Seção' }).click();
    const rename = page.getByRole('dialog', { name: 'Renomear Seção' });
    await rename.waitFor({ timeout: 10_000 });
    await page.keyboard.press('Control+a');
    await page.keyboard.type(SECTION_TITLE);
    await rename.getByRole('button', { name: 'Renomear' }).click();
    await rename.waitFor({ state: 'detached', timeout: 10_000 });
    // o sprite: o retrato do slide do Ato II copiado e colado no slide novo, arrastado para a direita
    await clickThumb(page, model.id);
    await clickObject(page, kit.portrait);
    const copied = await selectedObjects(page);
    // (o clique no palco seleciona; o Ctrl+C vale para a REGIÃO com o foco — o palco, não as miniaturas)
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Control+c');
    await page.waitForTimeout(200);
    await clickThumb(page, base);
    await page.locator('[data-testid="slide-canvas"]').click({ position: { x: 8, y: 8 } });
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(400);
    const sprite = (await selectedObjects(page))[0] as string;
    // o colado fica no lugar do retrato — EMBAIXO da vaga Retrato do layout (as vagas ficam por cima, FORMATO §5.3):
    // arrastar ali pega a vaga; a pessoa leva o sprite pela posição do painel Formatar (Tamanho e Propriedades)
    await ribbonCommand(page, 'Exibir', 'view.formatPane');
    await page.locator('[data-format-tab="size"]').first().click();
    for (const [field, value] of [
      ['x', '620 pt'],
      ['y', '60 pt'],
    ] as const) {
      const input = page.locator(`[data-testid="format-pane"] input[data-field="${field}"]`).first();
      await input.click();
      await page.keyboard.press('Control+a');
      await page.keyboard.type(value);
      await page.keyboard.press('Enter');
    }
    await page.locator('[data-testid="task-pane-format"] [aria-label="Fechar painel"]').click();
    return { made, base, sprite, copied };
  });
  tasks['D-cena'] = { actions: d.actions, ms: d.ms };
  await notePhase(page, 'D');
  const base = d.result.base;
  const sprite = d.result.sprite;
  const order = await st<string[]>(
    page,
    '(s) => s.doc.project.chapters[0].sections.flatMap((x) => x.slides.map((id) => x.title + "|" + id))',
  );
  const baseRaw = await st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', base);
  const lastSection = await st<{ title: string; slides: string[] }>(
    page,
    '(s) => { const x = s.doc.project.chapters[0].sections.at(-1); return { title: x.title, slides: [...x.slides] }; }',
  );
  report.check(
    lastSection.title === SECTION_TITLE &&
      lastSection.slides.length === 1 &&
      lastSection.slides[0] === base &&
      order.at(-2)?.endsWith(`|${lastSlide}`) === true &&
      baseRaw['layout'] === layoutId &&
      JSON.stringify(baseRaw['background']) === JSON.stringify(model.background) &&
      !!sprite &&
      (baseRaw['objects'] as Json[]).length === 1 &&
      Math.round(((baseRaw['objects'] as Json[])[0]?.['x'] as number) ?? 0) === 620,
    `D: o slide com o layout no fim do capítulo, na seção nova "${SECTION_TITLE}", com o CENÁRIO do Ato II e o retrato colado como sprite (Novo Slide ▾, Recortar/Colar, Adicionar Seção, Ctrl+C/Ctrl+V; ${d.actions} ações)`,
    {
      lastSection,
      layout: baseRaw['layout'],
      objects: (baseRaw['objects'] as Json[]).map((o) => o['id']),
      copied: d.result.copied,
      sprite,
    },
  );

  // --- E. 20 falas + 2 passos de movimento pela aba Fala --------------------------------------------------------
  const keyOf = (i: number): string => `Control+${i + 1}`;
  await clickThumb(page, base);
  await page.getByRole('tab', { name: 'Fala' }).click();
  const perLine: { swap: boolean; actions: number; keys: string[]; store: number; afterStep: boolean }[] = [];
  const steps: string[] = [];
  const stepActions: number[] = [];
  const lines: string[] = [base];
  let previous = -1;
  let afterStep = false;
  for (const [i, who] of SPEAKERS.entries()) {
    const before1 = await actionCount(page);
    let store = 0;
    if (i === 0) {
      await page.getByTestId('speech-text').click();
    } else {
      await flush(page);
      store = (await measureInPage(page, afterStep ? 'Control+Enter' : 'Enter')).storeMs;
      lines.push(await selected(page));
    }
    if (who !== previous) await page.keyboard.press(keyOf(who));
    await page.keyboard.type(`Fala ${i + 1} do Ato III: a história continua daqui.`);
    const after1 = await actionCount(page);
    perLine.push({
      swap: i > 0 && who !== previous,
      actions: after1.n - before1.n,
      keys: after1.log.slice(before1.log.length),
      store,
      afterStep,
    });
    previous = who;
    afterStep = false;
    if (STEPS_AFTER.has(i)) {
      await flush(page);
      const s = await task(page, async () => {
        await ribbonCommand(page, 'Jogo', 'speech.newStep');
        await page.waitForTimeout(200);
        const step = await selected(page);
        await dragObject(page, step, sprite, -120, 0);
        return step;
      });
      steps.push(s.result);
      stepActions.push(s.actions);
      await page.locator('[data-testid="slide-canvas"]').focus();
      afterStep = true;
    }
  }
  await flush(page);
  const same = perLine.slice(1).filter((l) => !l.swap);
  const swaps = perLine.slice(1).filter((l) => l.swap);
  report.set('E_lines', {
    actionsPerLine: perLine.map((l) => l.actions),
    keysPerLine: perLine.map((l) => l.keys.join(' ')),
    newLineStoreMs: perLine.slice(1).map((l) => Math.round(l.store * 10) / 10),
    stepActions,
  });
  report.check(
    lines.length === 20 && new Set(lines).size === 20 && steps.length === 2,
    `E: 20 falas (a 1ª no slide novo + 19 pela Nova Fala) e 2 passos de movimento (${stepActions.join('/')} ações: Novo passo + arrastar)`,
    { lines: lines.length, steps },
  );
  report.check(
    same.every((l) => l.actions <= 1) && swaps.every((l) => l.actions <= 2),
    `E: ${same.length} falas do MESMO falante com ≤ 1 ação (${same.map((l) => l.actions).join(' ')}) e ${swaps.length} TROCAS com ≤ 2 (${swaps.map((l) => l.actions).join(' ')})`,
  );
  await shot(page, 'E-ato3');

  await notePhase(page, 'E');
  report.set('phaseErrors', phaseErrors);
  report.check(
    Object.values(phaseErrors).every((x) => x.length === 0),
    'E: o projeto em memória válido depois de cada fase (B layout, C personagens, D cena, E falas)',
    phaseErrors,
  );

  // --- F. Ctrl+B e o disco -----------------------------------------------------------------------------------
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  const saved = await waitSaved(page);
  if (!saved) await shot(page, 'F-gravar');
  report.check(
    saved,
    'F: Ctrl+B grava',
    await st<string[]>(page, '(s) => s.messages.slice(-4).map((m) => m.level + ": " + m.text)'),
  );
  const after = loadDir(copy.dir);
  const errors: string[] = [];
  const pr = validateProject(after.project);
  if (!pr.ok) errors.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of after.sections) {
    const r = validateSectionFile(f, { f5: 'accept' });
    if (!r.ok) errors.push(...r.errors.map((e) => `${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(after.project, after.sections))
    if (i.severity === 'error') errors.push(i.message);
  const verify = verifyProject(after.project, after.sections, { freeFontFamilies: Object.keys(WEB_FONTS) });
  errors.push(...verify.issues.filter((i) => i.severity === 'error').map((i) => `${i.code} ${i.slideId ?? ''}`));
  const sec = after.project.chapters[0]!.sections.at(-1)!;
  const secLines = sec.slides.filter((id) => !!after.doc.slides[id]?.line);
  const secSteps = sec.slides.filter((id) => !after.doc.slides[id]?.line);
  const diskLayout = after.project.layouts?.find((l) => l.id === layoutId);
  const cmp = diskLayout
    ? compareWithModel(after.doc, after.doc.slides[model.id] as Slide, kit, diskLayout, secLines, base)
    : { mismatches: ['sem o layout no disco'], copied: [], noSpeaker: [] };
  const files1 = snapshotFiles(copy.dir);
  const oldSections = before.project.chapters.flatMap((ch) => ch.sections.map((s) => s.file));
  // W19 (correção final do autor-02): "Ao terminar este capítulo" ACOMPANHA o último slide — a ligação do fim de antes
  // (o último slide do Ato III) vai para o último slide da seção nova e o de antes volta a só avançar. Fora esse slide,
  // as seções de antes byte a byte iguais.
  const endBefore = chapterEndSlide(before.project, chapter.id);
  const endAfter = chapterEndSlide(after.project, chapter.id);
  const endTap = endBefore ? before.doc.slides[endBefore]?.advance.tapActions : undefined;
  const linked = !!endBefore && isEndLink(endTap, chapter.id);
  const endFile = linked ? chapter.sections.find((s) => s.slides.includes(endBefore))?.file : undefined;
  const sortKeys = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sortKeys)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, sortKeys((v as Record<string, unknown>)[k])]),
          )
        : v;
  const onlyEndMoved = (f: string): boolean => {
    if (!linked || f !== endFile) return false;
    const was = JSON.parse(files0.get(f) ?? 'null') as SectionFile;
    const now = JSON.parse(files1.get(f) ?? 'null') as SectionFile | null;
    const expected = {
      ...was,
      slides: was.slides.map((s) =>
        s.id === endBefore ? { ...s, advance: { ...s.advance, tapActions: [{ do: 'next' }] } } : s,
      ),
    };
    return JSON.stringify(sortKeys(expected)) === JSON.stringify(sortKeys(now));
  };
  const changedOld = oldSections.filter((f) => files1.get(f) !== files0.get(f) && !onlyEndMoved(f));
  const endMoved =
    !linked ||
    (!!endAfter &&
      endAfter !== endBefore &&
      sec.slides.includes(endAfter) &&
      JSON.stringify(after.doc.slides[endAfter]?.advance.tapActions) === JSON.stringify(endTap));
  const unreachable1 = verify.counts?.['flow.unreachable'] ?? 0;
  const bytes = secLines.slice(1).map((id) => Buffer.byteLength(serializeDocument(after.doc.slides[id] as Slide)));
  const waits = secLines.filter((id) => after.doc.slides[id]?.advance.tapAnywhere !== true);
  report.set('F_disk', {
    errors: errors.slice(0, 20),
    verify: verify.counts,
    section: { slides: sec.slides.length, lines: secLines.length, steps: secSteps.length },
    mismatches: cmp.mismatches.slice(0, 10),
    copied: cmp.copied,
    bytesPerLine: { min: Math.min(...bytes), max: Math.max(...bytes) },
    assets: { before: assets0, after: Object.keys(after.project.assets).length },
    changedOldSections: changedOld,
    chapterEnd: { before: endBefore, after: endAfter, linked, moved: endMoved, unreachable0, unreachable1 },
    autoAdvance: waits,
  });
  report.check(
    errors.length === 0,
    `F: no disco, formato (com a F5), integridade e @vnbobo/verify sem erro (achados ${JSON.stringify(verify.counts)})`,
    errors.slice(0, 10),
  );
  report.check(
    sec.title === SECTION_TITLE && secLines.length === 20 && secSteps.length === 2,
    `F: a seção "${sec.title}" com ${secLines.length} falas + ${secSteps.length} passos de movimento`,
  );
  report.check(
    cmp.copied.length === 0 && cmp.noSpeaker.length === 0 && waits.length === 0,
    `F: 0 objetos de palco copiados (cada fala só line + sobrescritas; ${Math.min(...bytes)}–${Math.max(...bytes)} bytes por fala), todas com falante e esperando o toque`,
    { copied: cmp.copied, noSpeaker: cmp.noSpeaker, waits },
  );
  report.check(
    cmp.mismatches.length === 0,
    `F: o palco RESOLVIDO das 20 falas = o do slide do Ato II — caixa, retrato, nome, fala e "Z": lugar, tamanho, cores, fontes, Expandir por letra e o esmaecer (objeto a objeto, a menos do texto)`,
    cmp.mismatches.slice(0, 6),
  );
  report.check(
    Object.keys(after.project.assets).length === assets0 && changedOld.length === 0 && endMoved,
    `F: nenhum asset novo; as ${oldSections.length} seções que já existiam byte a byte iguais (o Ato II inclusive), a menos do fim do capítulo: ${linked ? `"Ao terminar" (${(endTap ?? []).map((a) => a.do).join(' + ')}) passou do último slide de antes para o último da seção nova` : 'sem ligação no fim'}`,
    {
      changedOld,
      endBefore,
      endAfter,
      endMoved,
      inNewSection: !!endAfter && sec.slides.includes(endAfter),
      endAfterTap: endAfter ? after.doc.slides[endAfter]?.advance.tapActions : null,
      oldEndTap: endBefore ? after.doc.slides[endBefore]?.advance.tapActions : null,
    },
  );
  report.check(
    unreachable1 <= unreachable0,
    `F: as falas novas alcançáveis no jogo — "Slides que o jogador nunca alcança" ${unreachable1} (antes da edição ${unreachable0})`,
  );

  // --- G. Shift+F5 na 1ª fala nova -----------------------------------------------------------------------------
  const previewAt = (): Promise<string | null> =>
    st(page, '(s) => (s.view.ext["preview"] && s.view.ext["preview"].at) || null');
  await clickThumb(page, base);
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Shift+F5');
  const tw = Date.now();
  while (Date.now() - tw < 20_000 && (await previewAt()) !== base) await page.waitForTimeout(60);
  const startAt = await previewAt();
  const box = (await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox())!;
  const path: string[] = [];
  for (let t = 0; t < 10; t++) {
    const now = await previewAt();
    if (now && path.at(-1) !== now) path.push(now);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3);
    await page.waitForTimeout(400);
  }
  const previewText = await page.evaluate(
    () => document.querySelector('[data-testid="preview-stage"] .nv-slide')?.textContent ?? '',
  );
  await shot(page, 'G-F5');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  const newOnes = new Set([...lines, ...steps]);
  report.check(
    startAt === base && path.length >= 4 && path.every((x) => newOnes.has(x)) && /do Ato III/.test(previewText),
    `G: Shift+F5 começa na 1ª fala nova e os toques passam pelas falas do Ato III (${path.length} slides), o texto no palco do jogador`,
    { startAt, path, previewText: previewText.slice(0, 80) },
  );

  // --- H. erros ---------------------------------------------------------------------------------------------
  const bad = seen.filter((p) => !OPTIONAL.test(p));
  report.check(bad.length === 0, 'H: 0 erros de console/HTTP', bad);
  report.set('tasks', tasks);
  report.set('loadAfter', await machineLoad());
  await ctx.close();
} catch (e) {
  report.check(false, `erro no roteiro: ${(e as Error).message.split('\n')[0]}`, (e as Error).stack);
  if (current) await current.screenshot({ path: join(V08_OUT, 'salve-falha.png') }).catch(() => undefined);
} finally {
  await browser.close();
  await editor.close();
  copy.cleanup();
}
const out = report.write();
console.log(`\nV08-salve: ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
