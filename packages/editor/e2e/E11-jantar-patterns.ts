/**
 * Cenário do E11 (CAMADA SEM CÓDIGO) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO (`e2e/support.ts`;
 * saída em `local/.cache/editor/E11/`): um projeto SINTÉTICO novo (o modelo "Em branco" copiado para
 * uma pasta gravável) refeito pela INTERFACE com os padrões do JANTAR (docs/EDITOR.md §11.3), como o
 * amigo faria — teclado e mouse de verdade (Playwright); o documento conferido pelo gancho
 * `__vnboboEditor`:
 *
 * 1. **▶ próximo** numa fala: Inserir › Formas › Triângulo → Ctrl+K → "Próximo slide" (a forma já
 *    recebe o toque: `ui`);
 * 2. **hub com setas** (Ctrl+K pela lista — NÃO relativo, `goto` pelo ID): no 2º destino diferente o
 *    slide vira menu (aviso na barra);
 * 3. **QTE por tempo**: Ao Entrar/Sair do Slide › Avançar "Após 2 s" + o alvo com Ação › Hiperlink
 *    para › Slide…;
 * 4. **área de toque por hover** (labirinto): Inserir › Área de Toque, aba "Ao passar o mouse/arrastar
 *    o dedo", zona de início do arrasto;
 * 5. **placar** com Jogo › Variáveis + Inserir › Rótulo de Variável + "Somar 1 em Placar" na lista;
 * 6. Ctrl+B → os arquivos gravados passam no `@vnbobo/verify` (sem erro, 0 `flow.inertNav`) e na regra
 *    local `flow.tapAnywhereMenu`;
 * 7. o site publicado (`buildSite` da CLI) jogado num **Android emulado** 800 × 360 com TOQUE: o ▶
 *    avança, tocar fora das setas no hub NÃO avança, a seta leva ao destino, o "+1" muda o placar.
 *
 * Uso: `node packages/editor/e2e/E11-jantar-patterns.ts [--headed]`.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { buildSite, vnboboPaths, serveStatic } from '@vnbobo/cli';
import {
  checkProjectIntegrity,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { tapAnywhereMenuInFiles } from '../src/actions/lint.ts';
import {
  EDITOR_DIR,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const headed = args.includes('--headed');
const outDir = outDirFor('E11');

type Json = Record<string, unknown>;
interface Check {
  name: string;
  ok: boolean;
  detail: string;
}
const checks: Check[] = [];
const summary: Record<string, unknown> = {};
function check(name: string, ok: boolean, detail = ''): void {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'ok ' : 'FALHOU'} ${name}${detail ? ` — ${detail}` : ''}`);
}

// ---------------------------------------------------------------------------
// Ajudantes (store pelo gancho, palco, faixa)
// ---------------------------------------------------------------------------

async function st<T>(page: Page, fn: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    ({ fn, arg }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      return new Function('s', 'arg', `return (${fn})(s, arg);`)(s, arg) as unknown;
    },
    { fn, arg },
  ) as Promise<T>;
}

const slideJson = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', id);
const objectsOf = async (page: Page, id: string): Promise<Json[]> => (await slideJson(page, id))['objects'] as Json[];
const slideIds = (page: Page): Promise<string[]> =>
  st(page, '(s) => s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides))');
const lastMessage = (page: Page): Promise<string> => st(page, '(s) => s.messages.at(-1)?.text ?? ""');

async function selectSlide(page: Page, slide: string, objects: string[] = []): Promise<void> {
  await st(
    page,
    '(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: a.objects }); s.setView({ focus: "canvas" }); }',
    {
      slide,
      objects,
    },
  );
  await page.waitForFunction(
    (id) => !!document.querySelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`),
    slide,
    { timeout: 30_000 },
  );
}

async function toClient(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ x, y }) => {
      const r = document
        .querySelector('[data-testid="slide-canvas"] [data-testid="slide-page"]')!
        .getBoundingClientRect();
      const k = r.width / 960;
      return { x: r.left + x * k, y: r.top + y * k };
    },
    { x, y },
  );
}

async function dragOnStage(page: Page, a: [number, number], b: [number, number]): Promise<void> {
  const p = await toClient(page, ...a);
  const q = await toClient(page, ...b);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move((p.x + q.x) / 2, (p.y + q.y) / 2, { steps: 4 });
  await page.mouse.move(q.x, q.y, { steps: 4 });
  await page.mouse.up();
}

async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).first().click();
}
const visible = (page: Page, sel: string) => page.locator(`${sel}:visible`).first();

/** Inserir › Formas › `preset` e arrastar de `a` a `b` (pt). Devolve o ID do objeto novo. */
async function drawShape(page: Page, preset: string, a: [number, number], b: [number, number]): Promise<string> {
  await tab(page, 'Inserir');
  await visible(page, '[data-control="insert.shapes"]').click();
  await page.locator(`[data-shape="${preset}"]`).first().click();
  await dragOnStage(page, a, b);
  return st<string>(page, '(s) => s.selection.objects[0]');
}

/** Ctrl+K com o objeto selecionado → busca → linha do slide (ou relativo) → OK. */
async function ctrlK(page: Page, pick: { query?: string; slide?: string; relative?: string }): Promise<void> {
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+k');
  const dialog = page.getByTestId('link-dialog');
  await dialog.waitFor();
  if (pick.relative) {
    await dialog.getByRole('option', { name: pick.relative, exact: true }).click();
  } else {
    await dialog.getByLabel('Procurar slide').fill(pick.query ?? '');
    await dialog.locator(`[data-slide="${pick.slide}"]`).first().click();
  }
  await dialog.getByTestId('link-ok').click();
  await dialog.waitFor({ state: 'detached' });
}

/** Painel Configurações de Ação, modo objeto: Hiperlink para › Slide… (busca) na aba pedida. */
async function hyperlinkToSlide(page: Page, tabName: 'click' | 'hover', query: string, slide: string): Promise<void> {
  const pane = page.getByTestId('actions-pane');
  await pane.waitFor();
  if (tabName === 'hover') await pane.locator('[data-actions-tab-button="hover"]').click();
  await pane.getByLabel('Hiperlink para:').check();
  await pane.getByRole('combobox', { name: 'Hiperlink para' }).click();
  await page.getByRole('option', { name: 'Slide…' }).click();
  await pane.getByRole('button', { name: 'Slide de destino' }).click();
  await page.getByLabel('Procurar slide').last().fill(query);
  await page.locator(`[data-testid="slide-picker"] [data-slide="${slide}"]`).last().click();
  await page.getByTestId('slide-field-ok').click();
}

/**
 * Ctrl+K → a janela Link desenhada, medido DENTRO da página (do `keydown` ao quadro em que a janela
 * aparece); o 1º Esc fecha (conta quantas vezes — depois de usar a faixa, uma dica aberta atrás da
 * janela consumia o 1º Esc; se falhar, fecha por "Cancelar" e o cenário segue). Mediana de 3.
 */
async function timeLinkDialog(page: Page): Promise<{ ms: number; escClosed: number }> {
  const runs: number[] = [];
  let escClosed = 0;
  for (let i = 0; i < 3; i++) {
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.evaluate(() => {
      const w = window as unknown as { __e11t?: Promise<number> };
      w.__e11t = new Promise((done) => {
        let t0 = 0;
        window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
        const obs = new MutationObserver(() => {
          if (!document.querySelector('[data-testid="link-dialog"]')) return;
          obs.disconnect();
          requestAnimationFrame(() => done(performance.now() - t0));
        });
        obs.observe(document.body, { childList: true, subtree: true });
      });
    });
    await page.keyboard.press('Control+k');
    runs.push(await page.evaluate(() => (window as unknown as { __e11t: Promise<number> }).__e11t));
    // o Esc só fecha com o foco DENTRO da janela (o Fluent move o foco um instante depois de desenhar;
    // com a máquina carregada, o Esc ia para o palco e a janela ficava aberta)
    await page.waitForFunction(() =>
      document.querySelector('[data-testid="link-dialog"]')?.contains(document.activeElement),
    );
    await page.keyboard.press('Escape');
    const dialog = page.getByTestId('link-dialog');
    if (
      await dialog.waitFor({ state: 'detached', timeout: 5_000 }).then(
        () => true,
        () => false,
      )
    )
      escClosed++;
    else {
      await dialog.getByRole('button', { name: 'Cancelar' }).click();
      await dialog.waitFor({ state: 'detached' });
    }
  }
  runs.sort((a, b) => a - b);
  return { ms: Math.round(runs[1]! * 10) / 10, escClosed };
}

async function save(page: Page): Promise<number> {
  const t0 = Date.now();
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  await page.waitForFunction(
    () =>
      !(window as unknown as { __vnboboEditor: { store: { getState(): { isDirty(): boolean } } } }).__vnboboEditor.store
        .getState()
        .isDirty(),
    null,
    { timeout: 60_000 },
  );
  return Date.now() - t0;
}

// ---------------------------------------------------------------------------
// O cenário
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-e11-'));
  const id = 'e11demo';
  const dir = join(root, id);
  cpSync(join(EDITOR_DIR, 'templates', 'em-branco'), dir, { recursive: true });
  const editor = await startEditor({ build: true, server: { roots: { local: root } } });
  summary['buildMs'] = Math.round(editor.buildMs ?? 0);
  const scan = scanBuild(editor.outDir!);
  check('0 build de produção sem texto interno', scan.length === 0, JSON.stringify(scan));
  const browser = await launchEdge({ headed });
  const siteDir = mkdtempSync(join(tmpdir(), 'vnbobo-e11-site-'));
  let site: Awaited<ReturnType<typeof serveStatic>> | null = null;
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const problems = watchProblems(page);
    page.on('dialog', (d) => void d.accept());
    await page.goto(`${editor.base}?project=local/${id}`);
    const opened = await waitOpened(page);
    check('0 abre a cópia do modelo "Em branco"', opened.ok, JSON.stringify(opened.errors));
    const [s1] = await slideIds(page);
    await selectSlide(page, s1!);

    // --- 1. ▶ próximo numa fala -------------------------------------------------------------
    const tri = await drawShape(page, 'triangle', [860, 460], [910, 510]);
    await ctrlK(page, { relative: 'Próximo slide' });
    const triJson = (await objectsOf(page, s1!)).find((o) => o['id'] === tri)!;
    check(
      '1 ▶ com Ctrl+K › Próximo slide = `next` e recebe o toque (`ui`) na fala',
      JSON.stringify((triJson['on'] as Json)['click']) === JSON.stringify([{ do: 'next' }]) && triJson['ui'] === true,
      JSON.stringify({ on: triJson['on'], ui: triJson['ui'], msg: await lastMessage(page) }),
    );
    await page.screenshot({ path: join(outDir, '1-seta-proximo.png') });

    // slides 2..9 (Ctrl+M depois de uma fala = fala)
    for (let i = 0; i < 8; i++) {
      await page.locator('[data-testid="slide-canvas"]').focus();
      await page.keyboard.press('Control+m');
    }
    const ids = await slideIds(page);
    check('1 Ctrl+M ×8 = 9 slides', ids.length === 9, ids.join(' '));
    const [, hub, a, b, qte, fail, win, maze, score] = ids as [string, ...string[]];

    // --- 2. hub com setas (Ctrl+K pela lista) ---------------------------------------------------
    await selectSlide(page, hub!);
    const right = await drawShape(page, 'rightArrow', [700, 240], [820, 300]);
    const timing = await timeLinkDialog(page);
    summary['ctrlKToDialogMs'] = timing.ms;
    check(
      '2 o 1º Esc fecha a janela Link (depois de usar a faixa: Inserir › Formas)',
      timing.escClosed === 3,
      `${timing.escClosed}/3`,
    );
    await ctrlK(page, { query: '3', slide: a! });
    const tapAfterFirst = ((await slideJson(page, hub!))['advance'] as Json)['tapAnywhere'];
    const left = await drawShape(page, 'leftArrow', [140, 240], [260, 300]);
    await ctrlK(page, { query: '4', slide: b! });
    const hubJson = await slideJson(page, hub!);
    const hubObjs = hubJson['objects'] as Json[];
    const menuMsg = await lastMessage(page);
    check(
      '2 hub: setas com `goto` pelo ID (não relativo), `ui`; no 2º destino o slide vira menu (aviso)',
      tapAfterFirst === true &&
        (hubJson['advance'] as Json)['tapAnywhere'] === undefined &&
        JSON.stringify((hubObjs.find((o) => o['id'] === right)!['on'] as Json)['click']) ===
          JSON.stringify([{ do: 'goto', slide: a }]) &&
        JSON.stringify((hubObjs.find((o) => o['id'] === left)!['on'] as Json)['click']) ===
          JSON.stringify([{ do: 'goto', slide: b }]) &&
        hubObjs.every((o) => o['ui'] === true) &&
        /virou um menu/.test(menuMsg),
      JSON.stringify({ advance: hubJson['advance'], menuMsg }),
    );
    await page.screenshot({ path: join(outDir, '2-hub-menu.png') });

    // --- 3. QTE por tempo -----------------------------------------------------------------------
    await selectSlide(page, qte!);
    await tab(page, 'Jogo');
    await visible(page, '[data-command="game.slideEvents"]').click();
    const pane = page.getByTestId('actions-pane');
    await pane.waitFor();
    await pane.locator('input[data-field="slide.tapAnywhere"]').uncheck();
    // L06: o "Após" virou "Avançar após N s para: Próximo slide" (grava o MESMO `afterMs`)
    const after = pane.locator('input[data-field="slide.advanceAfter.ms"]');
    await after.fill('2');
    await after.press('Enter');
    const target = await drawShape(page, 'ellipse', [420, 220], [520, 300]);
    await tab(page, 'Inserir');
    await visible(page, '[data-command="insert.action"]').click();
    await hyperlinkToSlide(page, 'click', '7', win!);
    const qteJson = await slideJson(page, qte!);
    const tgt = (qteJson['objects'] as Json[]).find((o) => o['id'] === target)!;
    check(
      '3 QTE: Avançar após 2 s (sem "tocar em qualquer lugar") + alvo com Ação › Slide… = `goto`',
      (qteJson['advance'] as Json)['afterMs'] === 2000 &&
        !(qteJson['advance'] as Json)['tapAnywhere'] &&
        JSON.stringify((tgt['on'] as Json)['click']) === JSON.stringify([{ do: 'goto', slide: win }]),
      JSON.stringify({ advance: qteJson['advance'], on: tgt['on'] }),
    );
    await page.screenshot({ path: join(outDir, '3-qte.png') });

    // --- 4. labirinto por hover ---------------------------------------------------------------
    await selectSlide(page, maze!);
    await tab(page, 'Jogo');
    await visible(page, '[data-command="game.slideEvents"]').click();
    await pane.locator('input[data-field="slide.tapAnywhere"]').uncheck();
    const start = await drawShape(page, 'ellipse', [60, 230], [120, 290]);
    await tab(page, 'Inserir');
    await visible(page, '[data-command="insert.hotspot"]').click();
    await dragOnStage(page, [300, 60], [360, 480]);
    const wall = await st<string>(page, '(s) => s.selection.objects[0]');
    await hyperlinkToSlide(page, 'hover', '6', fail!);
    // zona de início = a elipse
    await pane.getByRole('combobox', { name: 'Zona de início do arrasto' }).click();
    const startName = (await objectsOf(page, maze!)).find((o) => o['id'] === start)!['name'] as string;
    await page.getByRole('menuitemcheckbox', { name: startName }).click();
    // fecha a lista clicando na caixa (Esc subiria ao palco e tiraria a seleção)
    await pane.getByRole('combobox', { name: 'Zona de início do arrasto' }).click();
    // a chegada: outra área de toque com hover → Próximo slide
    await tab(page, 'Inserir');
    await visible(page, '[data-command="insert.hotspot"]').click();
    await dragOnStage(page, [800, 220], [900, 320]);
    const goal = await st<string>(page, '(s) => s.selection.objects[0]');
    await pane.locator('[data-actions-tab-button="hover"]').click();
    await pane.getByLabel('Hiperlink para:').check();
    const mazeJson = await slideJson(page, maze!);
    const mo = mazeJson['objects'] as Json[];
    const dashed = await page.locator(`[data-hotspot="${wall}"]`).getAttribute('stroke-dasharray');
    check(
      '4 labirinto: Área de Toque (tracejada no palco) com hover → slide de falha, chegada → próximo, zona de início',
      JSON.stringify((mo.find((o) => o['id'] === wall)!['on'] as Json)['hover']) ===
        JSON.stringify([{ do: 'goto', slide: fail }]) &&
        JSON.stringify((mo.find((o) => o['id'] === goal)!['on'] as Json)['hover']) ===
          JSON.stringify([{ do: 'next' }]) &&
        JSON.stringify(mazeJson['touch']) === JSON.stringify({ startZone: start }) &&
        dashed === '6 4',
      JSON.stringify({ touch: mazeJson['touch'], dashed, kinds: mo.map((o) => o['kind']) }),
    );
    await page.screenshot({ path: join(outDir, '4-labirinto.png') });

    // --- 5. placar -----------------------------------------------------------------------------
    await selectSlide(page, score!);
    await tab(page, 'Jogo');
    await visible(page, '[data-command="game.variables"]').click();
    const vars = page.getByTestId('variables-pane');
    await vars.getByLabel('Nome da nova variável').fill('Placar');
    await vars.getByTestId('new-variable-add').click();
    await tab(page, 'Inserir');
    await visible(page, '[data-command="insert.variableLabel"]').click();
    await page.getByTestId('control-ok').click();
    await dragOnStage(page, [40, 30], [240, 80]);
    const label = await st<string>(page, '(s) => s.selection.objects[0]');
    const plus = await drawShape(page, 'rect', [400, 380], [520, 440]);
    await tab(page, 'Inserir');
    await visible(page, '[data-command="insert.action"]').click();
    await pane.getByLabel('Mais ações (lista)').check();
    await pane.locator('[data-add-action="click"]').click();
    await page.getByRole('option', { name: 'Mudar variável…' }).click();
    const scoreJson = await slideJson(page, score!);
    const so = scoreJson['objects'] as Json[];
    const lbl = so.find((o) => o['id'] === label)!;
    const pl = so.find((o) => o['id'] === plus)!;
    const phrase = await pane.locator('[data-action-phrase="click.0"]').textContent();
    check(
      '5 placar: Variáveis › Placar + Rótulo de Variável {Placar} + "Somar 1 em Placar" (com `ui` na fala)',
      (lbl['control'] as Json)['text'] === '{Placar}' &&
        JSON.stringify((pl['on'] as Json)['click']) ===
          JSON.stringify([{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }]) &&
        pl['ui'] === true &&
        phrase === 'Somar 1 em Placar',
      JSON.stringify({ control: lbl['control'], on: pl['on'], phrase }),
    );
    await page.screenshot({ path: join(outDir, '5-placar.png') });

    // --- 6. gravar e verificar os ARQUIVOS --------------------------------------------------------
    summary['saveMs'] = await save(page);
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    const sections = project.chapters.flatMap((c) =>
      c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
    );
    const invalid = [
      ...(validateProject(project).ok ? [] : ['project.json']),
      ...sections.filter((f) => !validateSectionFile(f, { f5: 'accept' }).ok).map((f) => f.section),
    ];
    const integrity = checkProjectIntegrity(project, sections).filter((i) => i.severity === 'error');
    const report = verifyProject(project, sections);
    const errors = report.issues.filter((i) => i.severity === 'error');
    const inert = report.issues.filter((i) => i.code === 'flow.inertNav');
    const menus = tapAnywhereMenuInFiles(project, sections);
    summary['verify'] = report.counts;
    check(
      '6 Ctrl+B → arquivos válidos, integridade sem erro, @vnbobo/verify sem erro, 0 flow.inertNav, 0 flow.tapAnywhereMenu',
      !invalid.length && !integrity.length && !errors.length && !inert.length && !menus.length,
      JSON.stringify({ invalid, integrity, errors: errors.map((e) => e.code), counts: report.counts, menus }),
    );
    writeFileSync(join(outDir, 'verify.json'), JSON.stringify(report, null, 2));
    check('6 sem erros de console/HTTP no editor', problems.length === 0, problems.slice(0, 5).join(' | '));

    // --- 7. o jogo publicado num Android emulado (toque) -----------------------------------------
    const t1 = Date.now();
    const result = await buildSite(id, {
      paths: { ...vnboboPaths(), projects: root },
      out: siteDir,
      playerDist: join(REPO_ROOT, 'packages', 'player', 'dist'),
      log: () => undefined,
    });
    summary['publishMs'] = Date.now() - t1;
    check('7 vnbobo build (verificador sem bloqueio)', !result.verify.blocking);
    site = await serveStatic(siteDir, { port: 0 });
    const siteUrl = site.url.endsWith('/') ? site.url : `${site.url}/`;
    const phone = await browser.newContext({
      viewport: { width: 800, height: 360 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
    });
    const p = await phone.newPage();
    const pprob = watchProblems(p);
    const current = (): Promise<string | null> =>
      p.evaluate(() => (window as unknown as { __vnbobo: { slide(): string | null } }).__vnbobo.slide());
    const until = (sid: string): Promise<unknown> =>
      p.waitForFunction(
        (x) => (window as unknown as { __vnbobo: { slide(): string | null } }).__vnbobo.slide() === x,
        sid,
        { timeout: 20_000 },
      );
    /** pt do palco do player → px. */
    const tapAt = async (x: number, y: number): Promise<void> => {
      const c = await p.evaluate(
        ({ x, y }) => {
          const r = document.querySelector('.nv-slide')!.getBoundingClientRect();
          return { x: r.left + (x * r.width) / 960, y: r.top + (y * r.height) / 540 };
        },
        { x, y },
      );
      await p.touchscreen.tap(c.x, c.y);
    };
    await p.goto(`${siteUrl}?slide=${s1}`);
    await p.waitForFunction(() => !!(window as unknown as { __vnbobo?: unknown }).__vnbobo, null, { timeout: 30_000 });
    await p.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
    await p.touchscreen.tap(400, 180); // "Toque para jogar"
    await until(s1!);
    await p.waitForTimeout(400);
    await tapAt(885, 485); // o ▶
    await until(hub!);
    await p.waitForTimeout(500);
    await tapAt(480, 450); // fora das setas: o hub é menu, NÃO avança
    await p.waitForTimeout(700);
    const stayed = (await current()) === hub;
    await tapAt(760, 270); // a seta → destino A
    await until(a!);
    await p.screenshot({ path: join(outDir, '7-android-destino.png') });
    // o placar: vai direto ao slide do placar e toca no "+1"
    await p.evaluate(
      (sid) =>
        (window as unknown as { __vnbobo: { game(): { goto(id: string): Promise<void> } } }).__vnbobo.game().goto(sid),
      score!,
    );
    await until(score!);
    await p.waitForTimeout(500);
    const before = await p.evaluate(() => document.querySelector('.nv-slide')?.textContent ?? '');
    await tapAt(460, 410);
    await p.waitForTimeout(500);
    const placar = await p.evaluate(
      () =>
        (window as unknown as { __vnbobo: { game(): { state: { vars: Record<string, unknown> } } } }).__vnbobo.game()
          .state.vars['Placar'],
    );
    const afterText = await p.evaluate(() => document.querySelector('.nv-slide')?.textContent ?? '');
    await p.screenshot({ path: join(outDir, '7-android-placar.png') });
    check(
      '7 Android 800×360 (toque): ▶ avança; fora das setas o hub não avança; a seta leva ao destino; +1 → Placar 1 no rótulo',
      stayed && placar === 1 && /1/.test(afterText) && afterText !== before,
      JSON.stringify({ stayed, placar, before: before.slice(0, 40), after: afterText.slice(0, 40), problems: pprob }),
    );
    await phone.close();
    await ctx.close();
  } finally {
    await browser.close();
    await editor.close();
    if (site) await site.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(siteDir, { recursive: true, force: true });
  }
  const failed = checks.filter((c) => !c.ok);
  writeFileSync(join(outDir, 'E11.json'), JSON.stringify({ checks, summary }, null, 2));
  console.log(`\nE11: ${checks.length - failed.length}/${checks.length} verificações ok. Saída: ${outDir}`);
  process.exit(failed.length ? 1 : 0);
}

await main();
