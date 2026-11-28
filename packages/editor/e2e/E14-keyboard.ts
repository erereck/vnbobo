/**
 * Revisão de ACESSIBILIDADE BÁSICA POR TECLADO do E14 (PLANO_F4 E14, "revisão adversarial … acessibilidade por
 * teclado") e as PENDÊNCIAS DA ONDA A conferidas no Edge, sobre o BUILD DE PRODUÇÃO e a fixture sintética `minimal`
 * (nada dos jogos):
 *
 * 1. **F6 / Shift+F6** passam pelas regiões (palco → área de baixo → barra de status → faixa → miniaturas → palco),
 *    também saindo de um campo de texto (Anotações);
 * 2. **menu de contexto pelo TECLADO** (Shift+F10) no palco com objeto selecionado abre JUNTO do objeto; no palco
 *    VAZIO, o menu do palco (Colar, Réguas, Guias, Adicionar Guia…) junto do slide; no Painel de Seleção, junto da
 *    linha com o foco; nas miniaturas, junto do slide ativo — e o botão direito do MOUSE continua abrindo no clique;
 * 3. **Esc fecha o menu e o foco VOLTA** ao elemento que o tinha (palco, linha do painel, miniaturas);
 * 4. **a dica que engolia o 1º Esc**: com a dica de um botão da faixa aberta (mouse parado sobre ele), uma janela
 *    modal aberta pelo teclado (F12 = Salvar como) fecha no 1º Esc;
 * 5. **Selecionar todos os slides**: Ctrl+T (perfil português) com o foco nas miniaturas seleciona os 4 slides; e
 *    Página Inicial › Selecionar ▾ › Selecionar Tudo com o foco nelas também;
 * 6. **Selecionar Tudo da faixa com texto em edição** seleciona o TEXTO todo e a edição continua (o foco volta ao texto);
 * 7. **KeyTips**: Alt mostra as letras, Esc esconde;
 * 8. **nomes acessíveis**: nenhum botão/aba/campo/item de menu VISÍVEL sem nome (rótulo, `aria-label`, `title` ou
 *    texto) nem com o nome PADRÃO em inglês de um componente ("Open …"), em todas as abas da faixa e nos menus de
 *    contexto; o foco do teclado tem indicador visível;
 * 9. 0 erros de console/HTTP.
 *
 * Uso: `node packages/editor/e2e/E14-keyboard.ts [--headed] [--run <n>]`.
 */
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { E14_OUT, OPTIONAL_404, Report, selection, slideIds, st, waitStage } from './E14-lib.ts';
import { FOREGROUND_ARGS, launchEdge, startEditor, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUN = args.indexOf('--run') >= 0 ? (args[args.indexOf('--run') + 1] ?? '1') : '1';
const NAME = `keyboard-${RUN}`;
const report = new Report(NAME);

/** Em que região está o foco (as mesmas do F6). */
const focusRegion = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body) return 'body';
    const at = (sel: string): boolean => !!document.querySelector(sel)?.contains(a);
    if (at('[data-testid="thumbnails"]')) return 'thumbnails';
    if (at('[data-testid="slide-canvas"]')) return 'canvas';
    if (
      a.closest('[role="tablist"][aria-label="Área abaixo do slide"]') ||
      a.matches('textarea[aria-label="Anotações"], [data-testid="speech-text"]')
    )
      return 'bottom';
    if (a.closest('[data-testid^="task-pane-"]')) return 'task';
    if (at('[data-testid="status-bar"]')) return 'status';
    if (at('[data-testid="ribbon"]')) return 'ribbon';
    if (a.closest('[data-context-menu]')) return 'menu';
    return `outro:${a.tagName.toLowerCase()}${a.getAttribute('data-testid') ? `#${a.getAttribute('data-testid')}` : ''}`;
  });

/** Menu de contexto aberto: qual, onde (ponto do store) e os itens. */
const openMenu = (page: Page): Promise<{ menu: string; x: number; y: number; items: string[] } | null> =>
  page.evaluate(() => {
    const st = (
      window as unknown as { __vnboboEditor: { store: { getState(): { view: { ext: Record<string, unknown> } } } } }
    ).__vnboboEditor.store.getState();
    const m = st.view.ext['contextMenu'] as { menu: string; x: number; y: number } | undefined;
    if (!m) return null;
    const items = [...document.querySelectorAll('[data-context-menu] [role="menuitem"]')].map((e) =>
      (e.textContent ?? '').trim(),
    );
    return { ...m, items };
  });

async function waitMenu(page: Page): Promise<{ menu: string; x: number; y: number; items: string[] } | null> {
  for (let i = 0; i < 40; i++) {
    const m = await openMenu(page);
    if (m && m.items.length) return m;
    await page.waitForTimeout(50);
  }
  return openMenu(page);
}

const inside = (
  p: { x: number; y: number },
  b: { x: number; y: number; width: number; height: number } | null,
): boolean => !!b && p.x >= b.x - 1 && p.x <= b.x + b.width + 1 && p.y >= b.y - 1 && p.y <= b.y + b.height + 1;

/**
 * Elementos interativos VISÍVEIS sem nome acessível — ou com o nome PADRÃO EM INGLÊS de um componente (o Fluent dá
 * "Open <rótulo>" à seta de uma caixa de combinação: o leitor de tela lia inglês na faixa — verificador da W7).
 */
const unnamed = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const out: string[] = [];
    const english = /^(Open|Close|Dismiss|Clear|Expand|Collapse|Show|Hide|More|Previous|Next|Remove|Select)/;
    const sel =
      'button, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemcheckbox"], [role="option"], input:not([type="hidden"]), textarea, select, [role="combobox"], [role="checkbox"], [role="radio"], [role="treeitem"], a[href]';
    for (const el of document.querySelectorAll<HTMLElement>(sel)) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || el.closest('[aria-hidden="true"]')) continue;
      const s = getComputedStyle(el);
      if (s.visibility === 'hidden' || s.display === 'none') continue;
      const by = el.getAttribute('aria-labelledby');
      const labelled = by
        ? by
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join('')
            .trim()
        : '';
      const labels = (el as HTMLInputElement).labels
        ? [...((el as HTMLInputElement).labels ?? [])].map((l) => l.textContent ?? '').join('')
        : '';
      const name =
        el.getAttribute('aria-label') ||
        labelled ||
        el.getAttribute('title') ||
        (el.textContent ?? '').trim() ||
        labels.trim() ||
        el.getAttribute('placeholder') ||
        (el.closest('[role="tooltip"]') ? 'tooltip' : '');
      if (!name || english.test(name)) {
        const id =
          el.getAttribute('data-testid') ?? el.getAttribute('data-command') ?? el.getAttribute('data-control') ?? '';
        out.push(
          `${el.tagName.toLowerCase()}[${el.getAttribute('role') ?? ''}]${id ? `#${id}` : ''}${name ? ` em inglês: "${name}"` : ''}`,
        );
      }
    }
    return [...new Set(out)];
  });

const editor = await startEditor({ build: true });
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
let current: Page | null = null;
try {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  current = page;
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${editor.base}?project=fixture/minimal`);
  const opened = await waitOpened(page);
  report.check(opened.ok, 'abre a fixture sintética');
  await page.waitForTimeout(800);

  // --- 1. F6 / Shift+F6 --------------------------------------------------------------------------------------
  await page.locator('[data-testid="slide-canvas"]').focus();
  const cycle: string[] = [await focusRegion(page)];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('F6');
    await page.waitForTimeout(120);
    cycle.push(await focusRegion(page));
  }
  await page.keyboard.press('Shift+F6');
  await page.waitForTimeout(120);
  const back = await focusRegion(page);
  // de dentro das Anotações (campo de texto)
  await page.getByLabel('Anotações', { exact: true }).click();
  await page.keyboard.press('F6');
  await page.waitForTimeout(120);
  const fromNotes = await focusRegion(page);
  report.set('F6', { cycle, back, fromNotes });
  report.check(
    JSON.stringify(cycle) ===
      JSON.stringify(['canvas', 'bottom', 'status', 'ribbon', 'thumbnails', 'canvas', 'bottom']) &&
      back === 'canvas' &&
      fromNotes === 'status',
    '1: F6 passa palco → área de baixo → status → faixa → miniaturas → palco; Shift+F6 volta; F6 sai das Anotações',
    { cycle, back, fromNotes },
  );

  // --- 2/3. menu de contexto pelo TECLADO -------------------------------------------------------------------------
  // palco com objeto selecionado (o botão "Começar" do 1º slide)
  await st(
    page,
    '(s) => { s.select({ slide: "demo.s256", slides: ["demo.s256"], objects: ["demo.s256/3"] }); s.setView({ focus: "canvas" }); }',
  );
  await waitStage(page, 'demo.s256');
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Shift+F10');
  const mObj = await waitMenu(page);
  const objBox = await page
    .locator('[data-testid="slide-canvas"] .nv-o[data-nv-id="demo.s256/3"]')
    .first()
    .boundingBox();
  await page.screenshot({ path: join(E14_OUT, `${NAME}-menu-objeto-teclado.png`) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const afterObj = await focusRegion(page);
  report.check(
    mObj?.menu === 'object' && inside(mObj, objBox) && afterObj === 'canvas',
    '2/3: Shift+F10 no palco com objeto: menu do OBJETO junto dele; Esc devolve o foco ao palco',
    { menu: mObj, objBox, afterObj },
  );
  // palco vazio
  await st(
    page,
    '(s) => { s.select({ slide: "demo.s256", slides: ["demo.s256"], objects: [] }); s.setView({ focus: "canvas" }); }',
  );
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Shift+F10');
  const mEmpty = await waitMenu(page);
  const pageBox = await page.locator('[data-testid="slide-canvas"] [data-testid="slide-page"]').first().boundingBox();
  await page.screenshot({ path: join(E14_OUT, `${NAME}-menu-palco-vazio.png`) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const afterEmpty = await focusRegion(page);
  const wanted = ['Colar', 'Réguas', 'Guias', 'Adicionar Guia Vertical', 'Adicionar Guia Horizontal'];
  const has = (items: string[], w: string): boolean => items.some((i) => i.startsWith(w));
  report.check(
    mEmpty?.menu === 'canvas' &&
      inside(mEmpty, pageBox) &&
      wanted.every((w) => has(mEmpty.items, w)) &&
      afterEmpty === 'canvas',
    '2/3: menu do palco VAZIO pelo teclado (Colar, Réguas, Guias, Adicionar Guia) junto do slide; Esc devolve o foco',
    { items: mEmpty?.items, at: mEmpty && { x: mEmpty.x, y: mEmpty.y }, pageBox, afterEmpty },
  );
  // botão direito do mouse continua no ponto do clique
  const click = { x: (pageBox?.x ?? 0) + 300, y: (pageBox?.y ?? 0) + 200 };
  await page.mouse.click(click.x, click.y, { button: 'right' });
  const mMouse = await waitMenu(page);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  report.check(
    !!mMouse && Math.abs(mMouse.x - click.x) < 2 && Math.abs(mMouse.y - click.y) < 2,
    '2: o botão direito do mouse abre no ponto do clique (depois do Shift+F10)',
    { mMouse, click },
  );
  // Painel de Seleção: Alt+F10 abre; foco numa linha; Shift+F10
  await st(
    page,
    '(s) => { s.select({ slide: "demo.s257", slides: ["demo.s257"], objects: ["demo.s257/5"] }); s.setView({ focus: "canvas", taskPane: "selection" }); }',
  );
  await page.locator('[data-testid="selection-pane"]').waitFor({ timeout: 10_000 });
  const row = page.locator('[data-testid="selection-pane"] li[data-object="demo.s257/5"]').first();
  await row.focus();
  await page.keyboard.press('Shift+F10');
  const mPane = await waitMenu(page);
  const rowBox = await row.boundingBox();
  await page.screenshot({ path: join(E14_OUT, `${NAME}-menu-painel-selecao.png`) });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const afterPane = await page.evaluate(() => document.activeElement?.getAttribute('data-object') ?? null);
  report.check(
    mPane?.menu === 'selectionPane' && inside(mPane, rowBox) && afterPane === 'demo.s257/5',
    '2/3: Shift+F10 no Painel de Seleção: menu junto da linha com o foco; Esc devolve o foco à linha',
    { menu: mPane, rowBox, afterPane },
  );
  await st(page, '(s) => s.setView({ taskPane: null })');
  // miniaturas
  await page.locator('[data-testid="thumbnails"] [role="option"][aria-selected="true"]').click();
  await page.keyboard.press('Shift+F10');
  const mThumb = await waitMenu(page);
  const thumbBox = await page.locator('[data-testid="thumbnails"] [role="option"][aria-selected="true"]').boundingBox();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const afterThumb = await focusRegion(page);
  report.check(
    mThumb?.menu === 'thumbnails' && inside(mThumb, thumbBox) && afterThumb === 'thumbnails',
    '2/3: Shift+F10 nas miniaturas: menu junto do slide ativo; Esc devolve o foco às miniaturas',
    { menu: mThumb, thumbBox, afterThumb },
  );
  // ArrowDown depois do Esc anda na lista (o foco voltou mesmo)
  const before = (await selection(page)).slide;
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(200);
  const after = (await selection(page)).slide;
  report.check(before !== after, '3: depois do Esc, ↓ anda nas miniaturas (antes as setas paravam até um clique)', {
    before,
    after,
  });

  // --- 4. a dica da faixa × o 1º Esc de uma janela modal -----------------------------------------------------------
  const newSlide = page.locator('[data-testid="ribbon"] button[data-command="slide.new"]:visible').first();
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Página Inicial' }).first().click();
  await newSlide.hover();
  await page.waitForSelector('[role="tooltip"]', { state: 'visible', timeout: 5_000 }).catch(() => undefined);
  const tipShown = await page.locator('[role="tooltip"]:visible').count();
  await page.keyboard.press('F12');
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { modals: readonly string[] } } } } }
      ).__vnboboEditor.store.getState().view.modals.length > 0,
    null,
    { timeout: 10_000 },
  );
  await page.waitForTimeout(400);
  const modal = await st<string[]>(page, '(s) => [...s.view.modals]');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  const left = await st<string[]>(page, '(s) => [...s.view.modals]');
  report.check(
    tipShown > 0 && modal.length > 0 && left.length === 0,
    '4: com a dica de um botão da faixa aberta, F12 (Salvar como) e o 1º Esc fecha a janela',
    { tipShown, modal, left },
  );
  if (left.length) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }

  // --- 5. Selecionar todos os slides -------------------------------------------------------------------------------
  const all = await slideIds(page);
  await page.locator('[data-testid="thumbnails"] [role="option"][aria-selected="true"]').click();
  await page.keyboard.press('Control+t');
  await page.waitForTimeout(200);
  const selKeys = (await selection(page)).slides.length;
  await page.locator('[data-testid="thumbnails"] [role="option"][aria-selected="true"]').first().click();
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Página Inicial' }).first().click();
  await page.locator('[data-control="select.menu"]:visible').first().click();
  await page.getByRole('menuitem', { name: /^Selecionar Tudo/ }).click();
  await page.waitForTimeout(200);
  const selRibbon = (await selection(page)).slides.length;
  report.check(
    selKeys === all.length && selRibbon === all.length,
    `5: Ctrl+T nas miniaturas e Selecionar ▾ › Selecionar Tudo (foco nelas) selecionam os ${all.length} slides`,
    { selKeys, selRibbon, total: all.length },
  );

  // --- 6. Selecionar Tudo da faixa com texto em edição --------------------------------------------------------------
  await st(
    page,
    '(s) => { s.select({ slide: "demo.s257", slides: ["demo.s257"], objects: ["demo.s257/5"] }); s.setView({ focus: "canvas" }); }',
  );
  await waitStage(page, 'demo.s257');
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('F2');
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
      ).__vnboboEditor.store.getState().view.editingText !== null,
  );
  await page.keyboard.press('End');
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Página Inicial' }).first().click();
  await page.locator('[data-control="select.menu"]:visible').first().click();
  await page.getByRole('menuitem', { name: /^Selecionar Tudo/ }).click();
  await page.waitForTimeout(300);
  const textSel = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return {
      editable: !!el?.isContentEditable,
      selected: window.getSelection()?.toString() ?? '',
      full: el?.isContentEditable ? (el.innerText ?? '') : '',
    };
  });
  const stillEditing = await st<string | null>(page, '(s) => s.view.editingText');
  await page.keyboard.press('Escape');
  report.check(
    stillEditing === 'demo.s257/5' &&
      textSel.editable &&
      textSel.selected.replace(/\s+/g, '') === textSel.full.replace(/\s+/g, '') &&
      textSel.selected.length > 0,
    '6: Selecionar ▾ › Selecionar Tudo com o texto em edição seleciona o TEXTO todo e a edição continua (foco no texto)',
    { stillEditing, ...textSel, full: textSel.full.slice(0, 80) },
  );

  // --- 7. KeyTips ----------------------------------------------------------------------------------------------------
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Escape');
  await page.keyboard.down('Alt');
  await page.keyboard.up('Alt');
  await page.waitForTimeout(250);
  const tipsOn = await st<boolean>(page, '(s) => s.view.keyTips');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const tipsOff = await st<boolean>(page, '(s) => s.view.keyTips');
  report.check(tipsOn && !tipsOff, '7: Alt mostra as KeyTips e Esc esconde', { tipsOn, tipsOff });

  // --- 8. nomes acessíveis e indicador de foco ------------------------------------------------------------------------
  const missing: Record<string, string[]> = {};
  const tabs = page.locator('[data-testid="ribbon"] [role="tab"]');
  for (let i = 0; i < (await tabs.count()); i++) {
    const name = ((await tabs.nth(i).textContent()) ?? '').slice(0, 40);
    await tabs.nth(i).click();
    await page.waitForTimeout(200);
    const u = await unnamed(page);
    if (u.length) missing[name] = u;
  }
  // nos menus de contexto
  await st(
    page,
    '(s) => { s.select({ slide: "demo.s256", slides: ["demo.s256"], objects: ["demo.s256/3"] }); s.setView({ focus: "canvas" }); }',
  );
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Shift+F10');
  await waitMenu(page);
  const um = await unnamed(page);
  if (um.length) missing['menu do objeto'] = um;
  await page.keyboard.press('Escape');
  report.set('unnamed', missing);
  report.check(
    Object.keys(missing).length === 0,
    '8: nenhum controle VISÍVEL sem nome acessível nem com o nome padrão em inglês (todas as abas da faixa e o menu do objeto)',
    missing,
  );
  // indicador de foco: Tab a partir da aba ativa; o botão com o foco é DIFERENTE na tela do mesmo botão sem o foco
  await page.mouse.move(5, 760);
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Página Inicial' }).first().click();
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Página Inicial' }).first().focus();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(400);
  const focused = (await page.evaluateHandle(() => document.activeElement)).asElement();
  const name = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el ? (el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30) ?? el.tagName) : null;
  });
  const withRing = focused ? await focused.screenshot() : null;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(400);
  const without = focused ? await focused.screenshot() : null;
  report.check(
    !!withRing && !!without && !withRing.equals(without),
    `8: o foco do teclado tem indicador visível (Tab na faixa: "${name}" muda na tela com o foco)`,
  );

  const problems = seen.filter((p) => !OPTIONAL_404.test(p));
  report.check(problems.length === 0, '9: 0 erros de console/HTTP', problems.slice(0, 8));
  await ctx.close();
} catch (err) {
  await current?.screenshot({ path: join(E14_OUT, `${NAME}-falha.png`) }).catch(() => undefined);
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
}
const out = report.write();
console.log(`\nE14 teclado (${NAME}): ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
