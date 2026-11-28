/**
 * L11 (c) — a REFORMA do placar e do "tablet" numa CÓPIA do JANTAR, pela INTERFACE (rótulos visíveis — regra 13; cliques,
 * teclas e caracteres contados como o E14-novice — regra 14), seguindo o PLANO estrutural de `e2e/L11-census.ts`
 * (`reformPlan`). Usado por `e2e/L11-jantar.ts`; nada do conteúdo do jogo aqui (só IDs e números do plano, em tempo de
 * execução).
 *
 * - **placar**: apagar as pílulas copiadas (miniatura › clique na pílula › Delete); "☑ Mudar variável: Somar 1 em
 *   Placar" nos objetos onde o placar subia; no 1º slide, Ao entrar › Mudar variável… › Definir como 0; o HUD só nos
 *   slides do minigame (Página Inicial › Selecionar › Selecionar Tudo › botão direito › Ocultar o HUD do capítulo; os
 *   slides do minigame com Shift › Ocultar o HUD do capítulo de novo = mostrar);
 * - **tablet**: Variáveis › Etapa; o que só existe em algumas cópias vai para a grade que fica (Copiar/Colar) com
 *   "Visível quando Etapa…" (Formatar › Tamanho e Propriedades › Lógica); quem abre cada grade vira "Ir e voltar" (e
 *   define Etapa = k nas cópias); o X da grade que fica vira "Voltar (fim do Ir e voltar)"; as cópias saem por "Excluir e
 *   Redirecionar…" para a que fica (o "Ir e voltar" que levava a elas passa a levar à que fica).
 */
import type { Page } from 'playwright-core';
import { st } from './E14-lib.ts';
import type { GridReform, ReformPlan, ScoreReform } from './L11-census.ts';
import { actionsPane, measured, objectCenter, rest, ribbon, tab, type Json, type Measured } from './L11-lib.ts';

const pane = actionsPane;

export interface ReformLog {
  steps: Record<string, Measured<unknown>>;
  /** O que não saiu como o plano (cada item vira um FALHOU no roteiro). */
  issues: string[];
  /** Objeto de origem (cópia) → objeto colado na grade que fica. */
  pasted: Record<string, string>;
}

/** Índice do slide na ordem do jogo (gancho de teste — só LEITURA). */
const orderOf = (page: Page): Promise<string[]> =>
  st<string[]>(page, '(s) => s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides))');

/**
 * Miniatura do slide: rola a faixa com a RODA do mouse até ela existir (a faixa é virtual) e clica (com Shift/Ctrl, se
 * pedido). O clique conta; rolar não (regra 14).
 */
export async function thumbAt(
  page: Page,
  slide: string,
  opts: { modifier?: 'Shift' | 'Control'; button?: 'right'; wait?: boolean } = {},
): Promise<void> {
  const strip = page.locator('[data-testid="thumbnails"]');
  const loc = strip.locator(`[data-slide="${slide}"]`).first();
  const order = await orderOf(page);
  const want = order.indexOf(slide);
  const box = await strip.boundingBox();
  for (let k = 0; k < 400 && !(await loc.count()); k++) {
    const shown = await strip
      .locator('[data-slide]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-slide') ?? ''));
    const idx = shown.map((s) => order.indexOf(s)).filter((i) => i >= 0);
    const lo = Math.min(...idx);
    const hi = Math.max(...idx);
    const rows = want < lo ? want - lo : want - hi;
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, Math.max(-6000, Math.min(6000, rows * 90)));
    await page.waitForTimeout(40);
  }
  await loc.scrollIntoViewIfNeeded();
  if (opts.button === 'right') await loc.click({ button: 'right' });
  else await loc.click(opts.modifier ? { modifiers: [opts.modifier] } : {});
  if (opts.wait !== false && !opts.modifier && opts.button !== 'right')
    await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`, { timeout: 30_000 });
}

/** Clica no objeto no palco (o centro; se outro objeto estiver por cima, tenta 4 pontos perto dos cantos). */
async function selectOnStage(page: Page, id: string, shift = false): Promise<boolean> {
  const box = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`).first().boundingBox();
  if (!box) return false;
  const points: [number, number][] = [
    [0.5, 0.5],
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];
  for (const [fx, fy] of points) {
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
    if (shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(120);
    const sel = await st<string[]>(page, '(s) => s.selection.objects');
    if (sel.includes(id)) return true;
  }
  return false;
}

/** O painel Configurações de Ação aberto (Inserir › Ação: 2 cliques, só quando fechado). */
async function ensureActionsPane(page: Page): Promise<void> {
  if (
    await pane(page)
      .isVisible()
      .catch(() => false)
  )
    return;
  await tab(page, 'Inserir');
  await ribbon(page).getByRole('button', { name: 'Ação', exact: true }).click();
  await pane(page).waitFor();
}

/** Lê um objeto (com filhos) do documento — gancho de teste, só LEITURA. */
async function objectJson(page: Page, slide: string, id: string): Promise<Json | null> {
  return st<Json | null>(
    page,
    `(s, a) => { const walk = (l) => { for (const o of l ?? []) { if (o.id === a.id) return o; const f = walk(o.children); if (f) return f; } return null; }; const o = walk(s.doc.slides[a.slide]?.objects); return o ? JSON.parse(JSON.stringify(o)) : null; }`,
    { slide, id },
  );
}

/** Um campo de texto do painel: clique no FIM, apaga o que tinha (Backspace = caracteres) e digita. */
async function retype(page: Page, field: ReturnType<Page['getByRole']>, value: string): Promise<number> {
  await field.scrollIntoViewIfNeeded();
  const b = (await field.boundingBox())!;
  await page.mouse.click(b.x + b.width - 6, b.y + Math.min(b.height / 2, 12));
  const old = await field.inputValue();
  // com "selecionar ao focar", o texto já está selecionado: digitar troca
  const selected = await field.evaluate(
    (el) =>
      (el as HTMLInputElement).selectionStart === 0 &&
      (el as HTMLInputElement).selectionEnd === (el as HTMLInputElement).value.length,
  );
  let erased = 0;
  if (!selected) for (; erased < old.length; erased++) await page.keyboard.press('Backspace');
  await page.keyboard.type(value);
  return erased + value.length;
}

// ---------------------------------------------------------------------------------------------------------------
// o placar
// ---------------------------------------------------------------------------------------------------------------

/** Apaga as pílulas copiadas (miniatura › clique › Delete). */
export async function deletePills(page: Page, score: ScoreReform, log: ReformLog): Promise<void> {
  log.steps['placar 1: apagar as pílulas copiadas'] = await measured(page, async () => {
    let deletes = 0;
    for (const p of score.pills) {
      await thumbAt(page, p.slide);
      if (!(await selectOnStage(page, p.id))) {
        log.issues.push(`pílula ${p.slide}:${p.id} não selecionável no palco`);
        continue;
      }
      await page.keyboard.press('Delete');
      deletes++;
      await page.waitForTimeout(80);
      if (await objectJson(page, p.slide, p.id)) log.issues.push(`pílula ${p.slide}:${p.id} continua no slide`);
    }
    return { result: { deletes }, chars: 0, steps: 1 };
  });
}

/** "☑ Mudar variável:" (Somar 1 na variável padrão — a única, Placar) nos objetos onde o placar subia. */
export async function addIncrements(page: Page, score: ScoreReform, log: ReformLog): Promise<void> {
  log.steps['placar 2: "Mudar variável: Somar 1" onde o placar subia'] = await measured(page, async () => {
    for (const inc of score.increments) {
      await thumbAt(page, inc.slide);
      if (!(await selectOnStage(page, inc.object))) {
        log.issues.push(`objeto do aro ${inc.slide}:${inc.object} não selecionável`);
        continue;
      }
      await ensureActionsPane(page);
      await pane(page).getByRole('checkbox', { name: 'Mudar variável:' }).click();
      await page.waitForTimeout(250);
      const click = ((await objectJson(page, inc.slide, inc.object))?.['on'] as Json | undefined)?.['click'];
      if (!JSON.stringify(click).includes('{"do":"setVar","name":"Placar","op":"add","value":"1"}'))
        log.issues.push(`"Somar 1 em Placar" não gravado em ${inc.object}: ${JSON.stringify(click)}`);
    }
    return { result: null, chars: 0, steps: 1 };
  });
}

/** No 1º slide do minigame: Ao entrar › Mudar variável… › Definir como 0 (recomeçar zera o placar). */
export async function resetAtStart(page: Page, score: ScoreReform, log: ReformLog): Promise<void> {
  log.steps['placar 3: Ao entrar no 1º slide: Placar = 0'] = await measured(page, async () => {
    await thumbAt(page, score.start);
    await ensureActionsPane(page);
    const enter = pane(page).getByRole('region', { name: 'Ao entrar no slide' });
    if (!(await enter.isVisible().catch(() => false)))
      await pane(page)
        .getByRole('group', { name: 'Mostrar' })
        .getByRole('button', { name: 'Slide', exact: true })
        .click();
    await enter.waitFor({ timeout: 10_000 });
    await enter.getByRole('combobox', { name: 'Adicionar ação' }).click();
    await page.getByRole('option', { name: 'Mudar variável…' }).click();
    await page.waitForTimeout(250);
    await enter.getByRole('combobox', { name: 'Operação', exact: true }).last().click();
    await page.getByRole('option', { name: 'Definir como', exact: true }).click();
    await page.waitForTimeout(200);
    const chars = await retype(page, enter.getByRole('textbox', { name: 'Valor', exact: true }).last(), '0');
    // confirmar = clicar fora (no título da região)
    await enter.getByText('Ao entrar no slide', { exact: true }).first().click();
    await page.waitForTimeout(250);
    const onEnter = (await st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', score.start))[
      'onEnter'
    ];
    if (!JSON.stringify(onEnter).includes('{"do":"setVar","name":"Placar","op":"set","value":"0"}'))
      log.issues.push(`Ao entrar "Placar = 0" não gravado: ${JSON.stringify(onEnter)}`);
    return { result: null, chars, steps: 1 };
  });
}

/** Ocultar o HUD do capítulo pelo menu da miniatura (o item é uma caixa de seleção do menu). */
async function hideHudMenu(page: Page, slide: string): Promise<void> {
  await thumbAt(page, slide, { button: 'right' });
  await page.locator('[role^="menuitem"]', { hasText: 'Ocultar o HUD do capítulo' }).first().click();
  await page.waitForTimeout(300);
}

/** O HUD só nos slides do minigame. */
export async function hudOnlyInRange(page: Page, score: ScoreReform, log: ReformLog): Promise<void> {
  const order = await orderOf(page);
  log.steps['placar 4: o HUD só nos slides do minigame'] = await measured(page, async () => {
    await thumbAt(page, order[0]!);
    await tab(page, 'Página Inicial');
    await ribbon(page).getByRole('button', { name: 'Selecionar', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Selecionar Tudo/ }).click();
    await page.waitForTimeout(300);
    const all = await st<number>(page, '(s) => s.selection.slides.length');
    if (all !== order.length) log.issues.push(`Selecionar Tudo: ${all} de ${order.length} slides`);
    await hideHudMenu(page, order[0]!);
    await thumbAt(page, score.range[0]!);
    await thumbAt(page, score.range[score.range.length - 1]!, { modifier: 'Shift' });
    const picked = await st<number>(page, '(s) => s.selection.slides.length');
    if (picked !== score.range.length) log.issues.push(`slides do minigame: ${picked} de ${score.range.length}`);
    await hideHudMenu(page, score.range[score.range.length - 1]!);
    return { result: null, chars: 0, steps: 1 };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// o tablet
// ---------------------------------------------------------------------------------------------------------------

const OP_LABEL: Record<string, RegExp> = { '<': /^< /, '>=': /^≥ /, '==': /^= / };

/** "Visível quando Etapa <op> <valor>" no objeto selecionado (Formatar › Tamanho e Propriedades › Lógica). */
async function visibleWhen(
  page: Page,
  slide: string,
  id: string,
  cond: { op: string; value: number },
  log: ReformLog,
): Promise<number> {
  const fp = page.getByTestId('format-pane');
  if (!(await fp.isVisible().catch(() => false))) {
    const c = await objectCenter(page, id);
    await page.mouse.click(c.x, c.y, { button: 'right' });
    await page
      .getByRole('menuitem', { name: /^Formatar (Forma|Imagem)…/ })
      .first()
      .click();
    await fp.waitFor({ timeout: 10_000 });
  }
  const props = fp.getByRole('tab', { name: 'Tamanho e Propriedades' });
  if ((await props.getAttribute('aria-selected')) !== 'true') await props.click();
  const logic = fp.getByRole('region', { name: 'Lógica' });
  await logic.getByRole('button', { name: 'Definir…' }).first().click();
  await page.waitForTimeout(200);
  const variable = logic.getByRole('combobox', { name: 'Visível quando: variável' });
  if (!((await variable.textContent()) ?? '').includes('Etapa')) {
    log.issues.push(`"Definir…" não nasceu com Etapa em ${id} (${await variable.textContent()})`);
    await variable.click();
    await page.getByRole('option', { name: 'Etapa', exact: true }).click();
  }
  if (cond.op !== '>=') {
    await logic.getByRole('combobox', { name: 'Visível quando: operador' }).click();
    await page.getByRole('option', { name: OP_LABEL[cond.op]! }).click();
  }
  const chars = await retype(page, logic.getByRole('textbox', { name: 'Visível quando: valor' }), String(cond.value));
  await fp
    .getByText(/^Formatar (Forma|Imagem)$/)
    .first()
    .click();
  await page.waitForTimeout(250);
  const want = `Etapa ${cond.op} ${cond.value}`;
  const got = (await objectJson(page, slide, id))?.['visibleWhen'];
  if (got !== want) log.issues.push(`Visível quando de ${id}: ${String(got)} (esperado ${want})`);
  return chars;
}

/** Variáveis › Etapa (4 cliques, 5 caracteres). */
async function newEtapa(page: Page): Promise<void> {
  await tab(page, 'Jogo');
  await ribbon(page).getByRole('button', { name: 'Variáveis', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nome da nova variável' }).click();
  await page.keyboard.type('Etapa');
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { doc: { project: { variables: { name: string }[] } } } } };
    };
    return w.__vnboboEditor.store.getState().doc.project.variables.some((v) => v.name === 'Etapa');
  });
}

/** O tablet: as variações por etapa, quem abre, quem fecha, as cópias fora. */
export async function reformGrid(page: Page, grid: GridReform, log: ReformLog): Promise<void> {
  log.steps['tablet 1: Variáveis › Etapa'] = await measured(page, async () => {
    await newEtapa(page);
    return { result: null, chars: 5, steps: 1 };
  });
  // o que já está na grade que fica (etapa 1)
  log.steps['tablet 2: "Visível quando" no que só a 1ª grade tem'] = await measured(page, async () => {
    let chars = 0;
    for (const v of grid.variants.filter((x) => x.slide === grid.keep)) {
      await thumbAt(page, grid.keep);
      if (!(await selectOnStage(page, v.object))) {
        log.issues.push(`objeto ${v.object} da grade que fica não selecionável`);
        continue;
      }
      chars += await visibleWhen(page, grid.keep, v.object, v.cond, log);
    }
    return { result: null, chars, steps: 1 };
  });
  // o que vem das cópias: Copiar na cópia, Colar na que fica (mesmo lugar), "Visível quando" em cada um
  for (const copy of grid.copies) {
    const from = grid.variants.filter((x) => x.slide === copy);
    if (!from.length) continue;
    log.steps[`tablet 3: copiar da cópia ${grid.copies.indexOf(copy) + 2} e "Visível quando"`] = await measured(
      page,
      async () => {
        let chars = 0;
        await thumbAt(page, copy);
        for (const [k, v] of from.entries())
          if (!(await selectOnStage(page, v.object, k > 0)))
            log.issues.push(`objeto ${v.object} da cópia não selecionável`);
        const first = await objectCenter(page, from[0]!.object);
        await page.mouse.click(first.x, first.y, { button: 'right' });
        await page
          .getByRole('menuitem', { name: /^Copiar/ })
          .first()
          .click();
        await thumbAt(page, grid.keep);
        const r = (await page.locator('[data-testid="slide-canvas"] [data-testid="slide-page"]').boundingBox())!;
        const before = await st<string[]>(page, '(s, id) => s.doc.slides[id].objects.map((o) => o.id)', grid.keep);
        await page.mouse.click(r.x + r.width * 0.93, r.y + r.height * 0.95, { button: 'right' });
        await page
          .getByRole('menuitem', { name: /^Colar/ })
          .first()
          .click();
        await page.waitForTimeout(400);
        const after = await st<Json[]>(
          page,
          '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id].objects))',
          grid.keep,
        );
        const fresh = after.filter((o) => !before.includes(o['id'] as string));
        if (fresh.length !== from.length)
          log.issues.push(`colados ${fresh.length} de ${from.length} na grade que fica`);
        // o colado de cada origem: a mesma caixa (colar noutro slide mantém o lugar)
        for (const v of from) {
          const src = await objectJson(page, copy, v.object);
          const hit = fresh.find(
            (o) =>
              Math.abs((o['x'] as number) - (src?.['x'] as number)) < 0.5 &&
              Math.abs((o['y'] as number) - (src?.['y'] as number)) < 0.5 &&
              o['kind'] === src?.['kind'],
          );
          if (!hit) {
            log.issues.push(`o colado de ${v.object} não está no mesmo lugar`);
            continue;
          }
          log.pasted[v.object] = hit['id'] as string;
        }
        for (const v of from) {
          const id = log.pasted[v.object];
          if (!id) continue;
          if (!(await selectOnStage(page, id))) {
            log.issues.push(`colado ${id} não selecionável`);
            continue;
          }
          chars += await visibleWhen(page, grid.keep, id, v.cond, log);
        }
        return { result: null, chars, steps: 1 };
      },
    );
  }
  // quem abre: "Ir e voltar" (e Etapa = k nas cópias)
  log.steps['tablet 4: quem abre cada grade → "Ir e voltar" (Etapa = k)'] = await measured(page, async () => {
    let chars = 0;
    for (const o of grid.openers) {
      await thumbAt(page, o.slide);
      if (!(await selectOnStage(page, o.object))) {
        log.issues.push(`quem abre ${o.object} não selecionável`);
        continue;
      }
      await ensureActionsPane(page);
      const p = pane(page);
      await p.getByRole('radio', { name: /^Ir e voltar/ }).click();
      await page.waitForTimeout(200);
      if (o.era > 1) {
        await p.getByRole('checkbox', { name: 'Mudar variável:' }).click();
        await page.waitForTimeout(200);
        await p.getByRole('combobox', { name: 'Mudar variável: operação' }).click();
        await page.getByRole('option', { name: 'Definir como', exact: true }).click();
        await page.waitForTimeout(150);
        chars += await retype(page, p.getByRole('textbox', { name: 'Mudar variável: valor' }), String(o.era));
        await p.getByRole('tab', { name: 'Ao clicar/tocar' }).click(); // confirmar = clicar fora (1)
        await page.waitForTimeout(250);
      }
      const click = ((await objectJson(page, o.slide, o.object))?.['on'] as Json | undefined)?.['click'];
      const want = [
        ...(o.era > 1 ? [{ do: 'setVar', name: 'Etapa', op: 'set', value: String(o.era) }] : []),
        { do: 'call', slide: o.via },
      ];
      if (JSON.stringify(click) !== JSON.stringify(want))
        log.issues.push(`quem abre ${o.object}: ${JSON.stringify(click)} (esperado ${JSON.stringify(want)})`);
    }
    return { result: null, chars, steps: 1 };
  });
  // quem fecha a que fica: "Voltar (fim do Ir e voltar)"
  log.steps['tablet 5: o X da grade que fica → "Voltar (fim do Ir e voltar)"'] = await measured(page, async () => {
    await thumbAt(page, grid.keep);
    if (!(await selectOnStage(page, grid.closer))) log.issues.push(`o X ${grid.closer} não selecionável`);
    await ensureActionsPane(page);
    const p = pane(page);
    await p.getByRole('radio', { name: 'Mais ações (lista)' }).click();
    await page.waitForTimeout(200);
    await p.getByRole('button', { name: 'Excluir ação' }).first().click();
    await page.waitForTimeout(200);
    await p.getByRole('combobox', { name: 'Adicionar ação' }).first().click();
    await page.getByRole('option', { name: 'Voltar (fim do Ir e voltar)' }).click();
    await page.waitForTimeout(250);
    const click = ((await objectJson(page, grid.keep, grid.closer))?.['on'] as Json | undefined)?.['click'];
    if (JSON.stringify(click) !== JSON.stringify([{ do: 'return' }]))
      log.issues.push(`o X: ${JSON.stringify(click)} (esperado "Voltar")`);
    return { result: null, chars: 0, steps: 1 };
  });
  // as cópias: Excluir e Redirecionar… para a que fica
  log.steps['tablet 6: as cópias › Excluir e Redirecionar… para a que fica'] = await measured(page, async () => {
    const keepNumber = (await orderOf(page)).indexOf(grid.keep) + 1;
    await thumbAt(page, grid.copies[0]!);
    for (const c of grid.copies.slice(1)) await thumbAt(page, c, { modifier: 'Control' });
    const picked = await st<string[]>(page, '(s) => s.selection.slides');
    if (picked.length !== grid.copies.length) log.issues.push(`cópias selecionadas: ${picked.length}`);
    await thumbAt(page, grid.copies[grid.copies.length - 1]!, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Excluir e Redirecionar…' }).click();
    const dialog = page.getByRole('dialog', { name: /^Excluir \d+ slides e redirecionar/ });
    await dialog.waitFor({ timeout: 10_000 });
    await dialog.getByRole('textbox', { name: 'Procurar slide' }).click();
    await page.keyboard.type(String(keepNumber));
    await page.waitForTimeout(400);
    // a busca pelo número também acha slides com o número no TEXTO: a linha com "Slide N" visível (rolando a lista com a
    // roda; o nome acessível da linha começa pela miniatura, por isso o texto e não o nome)
    const row = dialog
      .getByRole('option')
      .filter({ hasText: new RegExp(`Slide ${keepNumber}(?!\\d)`) })
      .first();
    const list = await dialog.getByRole('listbox').first().boundingBox();
    for (let k = 0; k < 60 && !(await row.isVisible().catch(() => false)); k++) {
      if (list) await page.mouse.move(list.x + list.width / 2, list.y + list.height / 2);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(60);
    }
    if (!(await row.isVisible().catch(() => false))) {
      const names = await dialog
        .getByRole('option')
        .evaluateAll((els) => els.slice(0, 8).map((e) => e.getAttribute('data-slide')));
      log.issues.push(`"Slide ${keepNumber}" não apareceu no seletor (${JSON.stringify(names)})`);
    }
    await row.click();
    await dialog.getByRole('button', { name: 'Excluir', exact: true }).click();
    await dialog.waitFor({ state: 'detached', timeout: 30_000 });
    await page.waitForTimeout(400);
    const left = await st<string[]>(page, '(s, ids) => ids.filter((id) => !!s.doc.slides[id])', grid.copies);
    if (left.length) log.issues.push(`cópias que ficaram: ${left.join(', ')}`);
    for (const o of grid.openers) {
      const click = ((await objectJson(page, o.slide, o.object))?.['on'] as Json | undefined)?.['click'] as
        Json[] | undefined;
      const call = click?.find((a) => a['do'] === 'call')?.['slide'];
      const want = o.era === 1 ? o.via : grid.keep;
      if (call !== want)
        log.issues.push(`depois de excluir, quem abre ${o.object} leva a ${String(call)} (esperado ${want})`);
    }
    return { result: null, chars: String(keepNumber).length, steps: 1 };
  });
  await rest(page);
}

/** A reforma inteira, na ordem que a pessoa faria (o placar antes do tablet). */
export async function reform(page: Page, plan: ReformPlan, hud: () => Promise<void>): Promise<ReformLog> {
  const log: ReformLog = { steps: {}, issues: [], pasted: {} };
  if (!plan.score) log.issues.push('sem o placar no plano');
  if (!plan.grid) log.issues.push('sem o tablet no plano');
  if (plan.score) await deletePills(page, plan.score, log);
  // Placar + HUD do Capítulo + Contador (o A.1 passos 1–4 — medido à parte pelo roteiro)
  await hud();
  if (plan.score) {
    await addIncrements(page, plan.score, log);
    await resetAtStart(page, plan.score, log);
    await hudOnlyInRange(page, plan.score, log);
  }
  if (plan.grid) await reformGrid(page, plan.grid, log);
  return log;
}
