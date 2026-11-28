/**
 * Aceitação da F6 — o AMIGO (L11 (a) e (b); PLANO_F6 L11, Anexo A — A.1, A.2 e A.6) no MICROSOFT EDGE instalado, o
 * EDITOR no BUILD DE PRODUÇÃO (`e2e/support.ts`) sobre o projeto SINTÉTICO "parecido com o JANTAR" gerado A PARTIR do
 * "Novela visual" (`makeFriendProject` — Corredor/hub, Quarto, Cozinha, Sala, basquete de 3 rodadas, Resultado,
 * Vitória e Derrota; 3 imagens de cor lisa). Os controles são achados pelos RÓTULOS visíveis (regra 13); a contagem é a
 * do E14-novice (regra 14: cliques — clique, botão direito, toque —, teclas de comando = 0, caracteres à parte, KLM).
 * Os atalhos de TESTE (fora da conta) estão marcados: só ler o documento e o Salvar entre as tarefas.
 *
 * - **(a) Placar sem copiar slide** — caminho A.1 (Variáveis › Placar; HUD do Capítulo… › Componentes › Contador;
 *   "Mudar variável" nos 3 aros; no Resultado, Ao entrar "Se Placar ≥ 3 → Vitória, Senão → Derrota"; Ver como Celular):
 *   ≤ 46 cliques, 0 tecla de comando, ≤ 12 caracteres; a LINHA DE BASE do E11 pelo MESMO roteiro numa cópia do mesmo
 *   projeto — caminho A.2 (Rótulo de Variável copiado nos 10 slides + "Somar 1" pela lista): A.1 ≤ 0,6 × A.2; 0 slide
 *   copiado (pelo palco RESOLVIDO); o `{Placar}` UMA vez (no HUD) × 10 na linha de base; verificador sem erro;
 * - **(b) Inventário sem copiar slide** — caminho A.6 (Componentes › Inventário com Chave, Mapa e Lanterna criados no
 *   formulário com imagens sintéticas e "Abrir pela mochila no HUD"; "Dar item" pelo seletor em 3 objetos; a porta "Se
 *   tem o item Chave → Sala; Senão → Mensagem 'Está trancada'"; Ver como Celular): ≤ 62 cliques, 0 tecla de comando,
 *   ≤ 40 caracteres, nenhuma aspa digitada, 0 slide copiado;
 * - **o jogo PUBLICADO** do que o editor gravou (`buildSite` + servidor estático — o mesmo site do Publicar) no Android
 *   EMULADO 800 × 360 com TOQUES reais: o placar do HUD aparece nos 10 slides do capítulo e sobe nos aros; 3 pontos →
 *   Vitória, 0 → Derrota; salvar/carregar = o mesmo placar; a porta SEM a chave mostra "Está trancada" (nunca um toque
 *   morto) e com ela leva à Sala; a mochila mostra Lanterna, Chave e Mapa na ordem em que foram pegos; 0 erro de
 *   console/página/HTTP.
 *
 * A.1, A.2 e A.6 rodam cada um num CONTEXTO novo do navegador (nada lembrado: painéis, guia) — o A.6 é o amigo voltando
 * ao projeto dele noutro dia.
 *
 * Uso: `node packages/editor/e2e/L11-friend.ts [--headed] [--dev] [--base <url> --projects <pasta>]` — resumo e prints em
 * `local/.cache/editor/L11/` (`L11-friend.json`).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, BrowserContext, Locator, Page } from 'playwright-core';
import type { Project, SectionFile } from '@vnbobo/format';
import { buildSite, resolvePlayerDist, serveStatic } from '@vnbobo/cli/site';
import { vnboboPaths } from '../../cli/src/paths.ts';
import {
  checkDisk,
  installCounter,
  machineLoad,
  openSite,
  startNewGame,
  st,
  waitSaved,
  type SitePage,
} from './E14-lib.ts';
import {
  actionsPane,
  copiedStages,
  FRIEND,
  ITEMS,
  KLM,
  L11_OUT,
  L11Report,
  labelsOf,
  makeFriendProject,
  measured,
  objectCenter,
  objectOf,
  rawSlide,
  rest,
  ribbon,
  tab,
  thumb,
  type Json,
  type Measured,
} from './L11-lib.ts';
import {
  FOREGROUND_ARGS,
  launchEdge,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const opt = (name: string): string | undefined => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const report = new L11Report('L11-friend');
const check = report.check.bind(report);

// --- os projetos (sintéticos) --------------------------------------------------------------------------------------
const reuse = opt('--base');
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l11-friend-'));
const projects = opt('--projects') ?? join(root, 'local', 'projects');
mkdirSync(projects, { recursive: true });
const tag = reuse ? Date.now().toString(36) : '';
const JOGO = `l11jogo${tag}`;
const BASE = `l11base${tag}`;
/** (a′) o mesmo projeto com DUAS variáveis numéricas (achado do verificador: o padrão caía na 1ª). */
const DUAS = `l11duas${tag}`;
makeFriendProject(projects, JOGO);
makeFriendProject(projects, BASE);
makeFriendProject(projects, DUAS);

const editor = reuse
  ? { base: reuse, mode: 'reuse', buildMs: 0, outDir: undefined as string | undefined, close: async () => undefined }
  : await startEditor({ build: !args.includes('--dev'), server: { roots: { local: projects } } });
const browser: Browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
report.set('mode', editor.mode);
report.set('buildMs', Math.round(editor.buildMs ?? 0));

/** Ver o que a tela tem (só quando um passo falha — diagnóstico do roteiro). */
async function dump(page: Page, label: string, loc?: Locator): Promise<void> {
  try {
    const snap = await (loc ?? page.locator('body')).ariaSnapshot({ timeout: 3000 });
    console.log(`----- ${label}\n${snap.slice(0, 5000)}`);
    await page.screenshot({ path: join(L11_OUT, `dump-${label.replace(/[^a-z0-9]+/gi, '-')}.png`) });
  } catch {
    // sem tela
  }
}

const contexts: BrowserContext[] = [];
const editorProblems: string[] = [];

/** Contexto NOVO do navegador + o projeto aberto, com o contador de ações. */
async function openProject(id: string): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  contexts.push(ctx);
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('close', () => editorProblems.push(...seen));
  await page.goto(`${editor.base}?project=local/${id}`);
  const opened = await waitOpened(page);
  check(opened.ok, `projeto ${id} aberto`, opened.errors);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  await installCounter(page);
  await rest(page);
  return page;
}

/** Salvar (o botão Salvar da barra de acesso rápido — fora da conta) e esperar o disco. */
async function save(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Salvar', exact: true }).first().click();
  check(await waitSaved(page), 'gravado no disco (Salvar)');
}

const pane = actionsPane;

/** "Slide" › escolher a linha do slide pelo NOME no seletor (rolando com a roda) › Usar este slide — 3 cliques. */
async function pickSlideFrom(page: Page, button: Locator, name: string): Promise<void> {
  await button.click(); // (1)
  const picker = page.getByTestId('slide-picker');
  await picker.waitFor();
  // a linha pelo NOME do slide (o número muda quando um componente cria slide — a Mochila)
  const row = picker.getByRole('option', { name: new RegExp(`Slide \\d+ ${name}$`) }).first();
  const box = await picker.getByRole('listbox').or(picker).first().boundingBox();
  for (let i = 0; i < 40 && !(await row.isVisible().catch(() => false)); i++) {
    if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height * 0.6);
    await page.mouse.wheel(0, 160);
    await page.waitForTimeout(60);
  }
  await row.scrollIntoViewIfNeeded();
  await row.click(); // (1)
  await page.getByRole('button', { name: 'Usar este slide' }).click(); // (1)
  await picker.waitFor({ state: 'detached' }).catch(() => undefined);
}

/** Passo do Resultado (A.1 passo 7 = A.2 passo 6): Ao entrar "Se Placar ≥ 3 → Vitória, Senão → Derrota". */
async function resultRule(page: Page): Promise<{ result: null; chars: number; steps: number }> {
  await thumb(page, FRIEND.resultado); // (1)
  const enter = pane(page).getByRole('region', { name: 'Ao entrar no slide' });
  if (!(await enter.isVisible().catch(() => false))) {
    // o painel aberto mostra o modo do Objeto (seleção anterior): o modo Slide pelo grupo "Mostrar"
    await pane(page)
      .getByRole('group', { name: 'Mostrar' })
      .getByRole('button', { name: 'Slide', exact: true })
      .click();
  }
  await enter.waitFor({ timeout: 10_000 });
  await enter.getByRole('combobox', { name: 'Adicionar ação' }).click(); // (1)
  await page.getByRole('option', { name: 'Se… senão' }).click(); // (1)
  const value = enter.getByRole('textbox', { name: 'Se: valor' });
  await value.click(); // (1) — o operador já vem "≥ é pelo menos" e a variável é a única: Placar
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Delete');
  await page.keyboard.type('3');
  const adds = enter.getByRole('combobox', { name: 'Adicionar ação' });
  await adds.first().click(); // Então: Adicionar ação (1)
  await page.getByRole('option', { name: 'Ir para o slide…' }).click(); // (1) — o seguinte: Vitória
  await enter.getByRole('button', { name: 'Senão', exact: true }).click(); // (1)
  await adds.nth(1).click(); // Senão: Adicionar ação (1)
  await page.getByRole('option', { name: 'Ir para o slide…' }).click(); // (1)
  await pickSlideFrom(page, enter.getByRole('button', { name: 'Slide', exact: true }).nth(1), 'Derrota'); // (3)
  await page.waitForTimeout(300);
  return { result: null, chars: 1, steps: 1 };
}

/** Apresentação de Slides › Ver como Celular › Fechar (3 cliques). */
async function seeAsPhone(page: Page, shot: string): Promise<{ result: Json; chars: number; steps: number }> {
  await tab(page, 'Apresentação de Slides'); // (1)
  await ribbon(page).getByRole('button', { name: 'Ver como Celular' }).click(); // (1)
  await page.waitForSelector('[data-testid="preview"][data-phone="1"]', { timeout: 30_000 });
  await page.waitForSelector('[data-testid="preview-stage"] .nv-slide', { timeout: 30_000 });
  await page.waitForTimeout(600);
  const frame = await page.evaluate(() => {
    const fr = document.querySelector<HTMLElement>('[data-testid="preview-frame"]');
    return { w: fr?.clientWidth ?? 0, h: fr?.clientHeight ?? 0 };
  });
  await page.screenshot({ path: join(L11_OUT, shot) });
  await page
    .getByTestId('preview')
    .getByRole('button', { name: /^Fechar/ })
    .click(); // (1)
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  return { result: frame, chars: 0, steps: 1 };
}

const sum = (xs: readonly Measured<unknown>[]): { clicks: number; keys: string[]; chars: number; steps: number } => ({
  clicks: xs.reduce((n, m) => n + m.clicks, 0),
  keys: xs.flatMap((m) => m.keys),
  chars: xs.reduce((n, m) => n + m.chars, 0),
  steps: xs.reduce((n, m) => n + m.steps, 0),
});

/** Lê o projeto gravado (disco) e confere formato, integridade e verificador. */
function disk(id: string): { project: Project; sections: SectionFile[]; errors: string[]; codes: string[] } {
  const d = checkDisk(join(projects, id));
  return {
    project: d.project,
    sections: d.sections,
    errors: d.errors,
    codes: [...new Set(d.verify.issues.map((i) => `${i.severity}:${i.code}`))],
  };
}

/** Variáveis: Jogo › Variáveis › campo Nome › "Placar" › Adicionar (4 cliques, 6 caracteres). */
async function newVariable(page: Page, name = 'Placar'): Promise<{ result: null; chars: number; steps: number }> {
  await tab(page, 'Jogo'); // (1)
  await ribbon(page).getByRole('button', { name: 'Variáveis', exact: true }).click(); // (1)
  await page.getByRole('textbox', { name: 'Nome da nova variável' }).click(); // (1)
  await page.keyboard.type(name);
  await page.getByRole('button', { name: 'Adicionar', exact: true }).click(); // (1)
  await page.waitForFunction((n) => {
    const w = window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: Project } } } } };
    return w.__vnboboEditor.store.getState().doc.project.variables.some((v) => v.name === n);
  }, name);
  return { result: null, chars: name.length, steps: 1 };
}

/** Abre o painel Configurações de Ação pela faixa quando ele não está aberto (Inserir › Ação: 2 cliques). */
async function ensurePane(page: Page): Promise<void> {
  if (
    await pane(page)
      .isVisible()
      .catch(() => false)
  )
    return;
  await tab(page, 'Inserir'); // (1)
  await ribbon(page).getByRole('button', { name: 'Ação', exact: true }).click(); // (1)
  await pane(page).waitFor();
}

const sitePages: SitePage[] = [];
try {
  report.set('load', await machineLoad());
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  check(leaks.length === 0, '0 texto interno no JS do build do editor', leaks);

  // =================================================================================================================
  // (a) A.1 — o placar pela F6 (HUD do capítulo)
  // =================================================================================================================
  const page = await openProject(JOGO);
  const a1: Record<string, Measured<unknown>> = {};
  a1['1 Variáveis › Placar'] = await measured(page, () => newVariable(page));
  a1['2 HUD do Capítulo…'] = await measured(page, async () => {
    await ribbon(page).getByRole('button', { name: 'HUD do Capítulo (placar, vida, mochila)…' }).click(); // (1)
    await page.getByTestId('hud-edit-band').waitFor({ timeout: 15_000 });
    return { result: null, chars: 0, steps: 1 };
  });
  let counterVariable = '';
  a1['3 Componentes › Contador'] = await measured(page, async () => {
    await tab(page, 'Inserir'); // (1)
    await ribbon(page).getByRole('button', { name: 'Componentes', exact: true }).click(); // (1)
    await page.getByRole('menuitem', { name: /^Contador/ }).click(); // (1)
    const dialog = page.getByRole('dialog', { name: 'Contador', exact: true });
    await dialog.waitFor({ timeout: 15_000 });
    counterVariable = (await dialog.getByRole('combobox').first().textContent()) ?? '';
    await dialog.getByRole('button', { name: 'OK', exact: true }).click(); // (1)
    await dialog.waitFor({ state: 'detached' });
    return { result: null, chars: 0, steps: 1 };
  });
  a1['4 Fechar HUD'] = await measured(page, async () => {
    await page.getByTestId('hud-edit-band').getByRole('button', { name: 'Fechar HUD' }).click(); // (1)
    await page.getByTestId('hud-edit-band').waitFor({ state: 'detached', timeout: 10_000 });
    return { result: null, chars: 0, steps: 1 };
  });
  const hudId = await st<string | null>(page, '(s) => s.doc.project.chapters[0].hud?.slide ?? null');
  check(!!hudId && /Placar/.test(counterVariable), '(a) o Contador sugere a variável Placar (só OK)', {
    hudId,
    counterVariable,
  });
  // passos 5–6: "Mudar variável" nos 3 aros (o painel segue a seleção depois de aberto)
  for (const [r, round] of FRIEND.rounds.entries()) {
    a1[`${r === 0 ? 5 : 6} Rodada ${r + 1}: aro › Mudar variável`] = await measured(page, async () => {
      await thumb(page, round); // (1)
      const c = await objectCenter(page, FRIEND.aro(r));
      await page.mouse.click(c.x, c.y); // (1)
      await ensurePane(page); // (2, só na 1ª)
      await pane(page).getByRole('checkbox', { name: 'Mudar variável:' }).click(); // (1)
      await page.waitForTimeout(300);
      return { result: null, chars: 0, steps: r === 0 ? 1 : 0.5 };
    });
  }
  const aroClicks = [];
  for (const [r, round] of FRIEND.rounds.entries())
    aroClicks.push(((await objectOf(page, round, FRIEND.aro(r)))?.['on'] as Json | undefined)?.['click']);
  check(
    aroClicks.every(
      (c) =>
        JSON.stringify(c) === JSON.stringify([{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }, { do: 'next' }]),
    ),
    '(a) os 3 aros: "Somar 1 em Placar" antes do "Próximo slide" (o link de antes mantido)',
    aroClicks,
  );
  a1['7 Resultado: Se Placar ≥ 3 → Vitória, Senão → Derrota'] = await measured(page, () => resultRule(page));
  const onEnter = (await rawSlide(page, FRIEND.resultado))['onEnter'];
  const RULE = [
    {
      do: 'if',
      cond: 'Placar >= 3',
      then: [{ do: 'goto', slide: FRIEND.vitoria }],
      else: [{ do: 'goto', slide: FRIEND.derrota }],
    },
  ];
  check(
    JSON.stringify(onEnter) === JSON.stringify(RULE),
    '(a) Resultado: Ao entrar "Se Placar ≥ 3 → Vitória, Senão → Derrota"',
    onEnter,
  );
  a1['8 Ver como Celular'] = await measured(page, () => seeAsPhone(page, 'a-ver-como-celular.png'));
  const A1 = sum(Object.values(a1));
  report.set('A1', { total: { ...A1, klmS: KLM(A1.clicks, A1.chars, 8) }, steps: a1 });
  check(
    A1.clicks <= 46 && A1.keys.length === 0 && A1.chars <= 12,
    `(a) A.1 medido: ${A1.clicks} cliques (≤ 46), ${A1.keys.length} teclas de comando, ${A1.chars} caracteres (≤ 12), ~${KLM(A1.clicks, A1.chars, 8)} s KLM`,
    A1,
  );
  await save(page);
  await page.close();

  // =================================================================================================================
  // (a) A.2 — a LINHA DE BASE do E11 (sem HUD): Rótulo de Variável copiado nos 10 slides + "Somar 1" pela lista
  // =================================================================================================================
  const page2 = await openProject(BASE);
  const a2: Record<string, Measured<unknown>> = {};
  a2['1 Variáveis › Placar'] = await measured(page2, () => newVariable(page2));
  let labelId = '';
  a2['2 Inserir › Rótulo de Variável › arrastar'] = await measured(page2, async () => {
    await tab(page2, 'Inserir'); // (1)
    await ribbon(page2).getByRole('button', { name: 'Rótulo de Variável' }).click(); // (1)
    const dialog = page2.getByRole('dialog', { name: 'Rótulo de Variável' });
    await dialog.waitFor();
    await dialog.getByRole('button', { name: 'Inserir', exact: true }).click(); // (1)
    await dialog.waitFor({ state: 'detached' });
    const r = (await page2.locator('[data-testid="slide-canvas"] [data-testid="slide-page"]').boundingBox())!;
    const k = r.width / 960;
    await page2.mouse.move(r.x + 40 * k, r.y + 30 * k);
    await page2.mouse.down(); // arrastar (1)
    await page2.mouse.move(r.x + 140 * k, r.y + 55 * k, { steps: 4 });
    await page2.mouse.move(r.x + 240 * k, r.y + 80 * k, { steps: 4 });
    await page2.mouse.up();
    await page2.waitForTimeout(300);
    labelId = (await st<{ objects: string[] }>(page2, '(s) => s.selection')).objects[0] ?? '';
    return { result: null, chars: 0, steps: 1 };
  });
  a2['3 botão direito no rótulo › Copiar'] = await measured(page2, async () => {
    const c = await objectCenter(page2, labelId);
    await page2.mouse.click(c.x, c.y, { button: 'right' }); // (1)
    await page2.getByRole('menuitem', { name: /^Copiar/ }).click(); // (1)
    return { result: null, chars: 0, steps: 1 };
  });
  const others = (await st<string[]>(page2, '(s) => s.doc.project.chapters[0].sections[0].slides')).filter(
    (s) => s !== FRIEND.hub,
  );
  a2[`4 colar nos outros ${others.length} slides`] = await measured(page2, async () => {
    for (const s of others) {
      await thumb(page2, s); // (1)
      const r = (await page2.locator('[data-testid="slide-canvas"] [data-testid="slide-page"]').boundingBox())!;
      const k = r.width / 960;
      await page2.mouse.click(r.x + 900 * k, r.y + 515 * k, { button: 'right' }); // (1)
      await page2
        .getByRole('menuitem', { name: /^Colar/ })
        .first()
        .click(); // (1)
      await page2.waitForTimeout(150);
    }
    return { result: null, chars: 0, steps: 1 };
  });
  for (const [r, round] of FRIEND.rounds.entries()) {
    a2[`5 Rodada ${r + 1}: aro › lista › Mudar variável…`] = await measured(page2, async () => {
      await thumb(page2, round); // (1)
      const c = await objectCenter(page2, FRIEND.aro(r));
      await page2.mouse.click(c.x, c.y); // (1)
      await ensurePane(page2); // (2, só na 1ª)
      await pane(page2).getByRole('radio', { name: 'Mais ações (lista)' }).click(); // (1)
      await pane(page2).getByRole('combobox', { name: 'Adicionar ação' }).first().click(); // (1)
      await page2.getByRole('option', { name: 'Mudar variável…' }).click(); // (1)
      await page2.waitForTimeout(300);
      return { result: null, chars: 0, steps: r === 0 ? 1 : 0.5 };
    });
  }
  a2['6 Resultado (igual ao A.1 passo 7)'] = await measured(page2, () => resultRule(page2));
  a2['7 Ver como Celular'] = await measured(page2, () => seeAsPhone(page2, 'a2-ver-como-celular.png'));
  const A2 = sum(Object.values(a2));
  report.set('A2', { total: { ...A2, klmS: KLM(A2.clicks, A2.chars, 7) }, steps: a2 });
  const baseClicks = [];
  for (const [r, round] of FRIEND.rounds.entries())
    baseClicks.push(((await objectOf(page2, round, FRIEND.aro(r)))?.['on'] as Json | undefined)?.['click']);
  check(
    baseClicks.every((c) => JSON.stringify(c).includes('"setVar"')),
    '(a) linha de base: "Somar 1 em Placar" pela lista nos 3 aros',
    baseClicks,
  );
  const ratio = Math.round((A1.clicks / Math.max(1, A2.clicks)) * 100) / 100;
  report.set('ratioA1A2', ratio);
  check(
    ratio <= 0.6,
    `(a) A.1 ${A1.clicks} cliques × linha de base A.2 ${A2.clicks} cliques = ${ratio} (≤ 0,6); KLM ${KLM(A1.clicks, A1.chars, 8)} s × ${KLM(A2.clicks, A2.chars, 7)} s`,
  );
  await save(page2);
  await page2.close();

  // o gravado das duas: formato, integridade, verificador; "0 slide copiado"; o `{Placar}` uma vez × 10
  const dj = disk(JOGO);
  const db = disk(BASE);
  report.set('diskA1', { errors: dj.errors, codes: dj.codes });
  report.set('diskA2', { errors: db.errors, codes: db.codes });
  check(dj.errors.length === 0, '(a) o gravado do A.1: válido, íntegro, verificador sem ERRO', dj.errors);
  check(db.errors.length === 0, '(a) o gravado da linha de base: válido, íntegro, verificador sem ERRO', db.errors);
  const copiedA1 = copiedStages(dj.project, dj.sections);
  check(copiedA1.length === 0, '(a) 0 slide copiado (pares com o mesmo palco resolvido, fora os vinculados)', copiedA1);
  const lblA1 = labelsOf(dj.sections, 'Placar');
  const lblA2 = labelsOf(db.sections, 'Placar');
  report.set('placarLabels', { a1: lblA1, a2: lblA2.length });
  check(
    lblA1.length === 1 && lblA1[0]!.startsWith(`${hudId}:`) && lblA2.length === 10,
    `(a) o {Placar} UMA vez, no HUD (${lblA1.length}); na linha de base, ${lblA2.length} cópias`,
    lblA1,
  );

  // =================================================================================================================
  // (b) A.6 — a mochila (sessão NOVA no MESMO projeto, já com o HUD)
  // =================================================================================================================
  const page3 = await openProject(JOGO);
  const a6: Record<string, Measured<unknown>> = {};
  const invDialog = page3.getByRole('dialog', { name: 'Inventário', exact: true });
  a6['1 Inserir › Componentes › Inventário'] = await measured(page3, async () => {
    await tab(page3, 'Inserir'); // (1)
    await ribbon(page3).getByRole('button', { name: 'Componentes', exact: true }).click(); // (1)
    await page3.getByRole('menuitem', { name: /^Inventário/ }).click(); // (1)
    await invDialog.waitFor({ timeout: 15_000 });
    return { result: null, chars: 0, steps: 1 };
  });
  a6['2 os 3 itens no formulário (+ Item › Nome › Imagem…)'] = await measured(page3, async () => {
    let chars = 0;
    for (const [i, it] of ITEMS.entries()) {
      await invDialog.getByRole('button', { name: 'Item', exact: true }).click(); // + Item (1)
      await invDialog.getByRole('textbox', { name: `Nome do item ${i + 1}` }).click(); // (1)
      await page3.keyboard.type(it.name);
      chars += it.name.length;
      await invDialog.getByRole('button', { name: `Imagem do item ${i + 1}…` }).click(); // (1)
      const picker = page3.getByTestId('project-image-picker');
      await picker.waitFor();
      await picker.getByRole('button', { name: new RegExp(`^${it.name}\\.png`) }).click(); // (1)
      await picker.waitFor({ state: 'detached' });
    }
    return { result: null, chars, steps: 1 };
  });
  let openByHud: boolean | null = null;
  a6['3 "Abrir pela mochila no HUD" › OK'] = await measured(page3, async () => {
    const box = invDialog.getByRole('checkbox', { name: /mochila no HUD/ });
    openByHud = (await box.count()) ? await box.isChecked() : null;
    if (openByHud === false) await box.click();
    await invDialog.getByRole('button', { name: 'OK', exact: true }).click(); // (1)
    await invDialog.waitFor({ state: 'detached' });
    await page3.waitForTimeout(400);
    return { result: null, chars: 0, steps: 1 };
  });
  const giveTargets: [string, string, string][] = [
    [FRIEND.hub, FRIEND.lanterna, 'Lanterna'],
    [FRIEND.quarto, FRIEND.chave, 'Chave'],
    [FRIEND.cozinha, FRIEND.mapa, 'Mapa'],
  ];
  a6['4 "Dar item" em 3 objetos'] = await measured(page3, async () => {
    for (const [slide, obj, item] of giveTargets) {
      await thumb(page3, slide); // (1)
      const c = await objectCenter(page3, obj);
      await page3.mouse.click(c.x, c.y); // (1)
      await ensurePane(page3); // (2, só na 1ª)
      await pane(page3).getByRole('checkbox', { name: 'Dar item:' }).click(); // (1)
      await pane(page3).getByRole('combobox', { name: 'Dar item: item' }).click(); // (1)
      await page3.getByRole('option', { name: item }).click(); // (1)
      await page3.waitForTimeout(300);
    }
    return { result: null, chars: 0, steps: 1 };
  });
  const given = [];
  for (const [slide, obj] of giveTargets)
    given.push(((await objectOf(page3, slide, obj))?.['on'] as Json | undefined)?.['click']);
  check(
    given.every((g, i) => JSON.stringify(g).includes(`"item":"\\"${giveTargets[i]![2].toLowerCase()}\\""`)),
    '(b) "Dar item" pelo seletor nos 3 objetos (Lanterna, Chave, Mapa) — 0 aspa digitada',
    given,
  );
  let erased = 0;
  a6['5 a porta: Se tem o item Chave → Sala; Senão → Mensagem'] = await measured(page3, async () => {
    await thumb(page3, FRIEND.hub); // (1)
    const c = await objectCenter(page3, FRIEND.porta);
    await page3.mouse.click(c.x, c.y); // (1)
    const p = pane(page3);
    try {
      await p.getByRole('radio', { name: 'Mais ações (lista)' }).click(); // (1)
      await p.getByRole('combobox', { name: 'Adicionar ação' }).first().click(); // (1)
      await page3.getByRole('option', { name: 'Se… senão' }).click(); // (1)
      await page3.waitForTimeout(300);
      await p.getByRole('combobox', { name: 'Se: tipo' }).click(); // (1)
      await page3.getByRole('option', { name: /tem o item/i }).click(); // (1)
      await page3.waitForTimeout(300);
      await p.getByRole('combobox', { name: 'Se: item' }).click(); // (1)
      await page3.getByRole('option', { name: 'Chave' }).click(); // (1)
      const adds = p.getByRole('combobox', { name: 'Adicionar ação' });
      await adds.first().click(); // Então: Adicionar ação (1)
      await page3.getByRole('option', { name: 'Ir para o slide…' }).click(); // (1)
      // o "Slide" da ação nova (o último botão "Slide" do painel — o 1º é o modo "Mostrar › Slide")
      await pickSlideFrom(page3, p.getByRole('button', { name: 'Slide', exact: true }).last(), 'Sala'); // (3)
      await p.getByRole('button', { name: 'Senão', exact: true }).click(); // (1)
      await adds.nth(1).click(); // Senão: Adicionar ação (1)
      await page3.getByRole('option', { name: 'Mostrar mensagem…' }).click(); // (1)
      await page3.waitForTimeout(300);
      // o campo "Texto" da mensagem vem com "Olá!": clique no FIM do campo, Backspace (contados como caracteres) e o
      // texto; confirmar = clicar fora (no título do painel — o clique conta, regra 14)
      const msg = p.getByRole('textbox', { name: 'Texto', exact: true }).last();
      await msg.scrollIntoViewIfNeeded();
      const mb = (await msg.boundingBox())!;
      await page3.mouse.click(mb.x + mb.width - 8, mb.y + Math.min(mb.height / 2, 14)); // (1)
      const old = await msg.inputValue();
      for (let i = 0; i < old.length; i++) await page3.keyboard.press('Backspace');
      erased = old.length;
      await page3.keyboard.type('Está trancada');
      const typed = await msg.inputValue();
      if (typed !== 'Está trancada') {
        console.log('campo Texto:', JSON.stringify({ old, typed }));
        await dump(page3, 'mensagem', p);
      }
      // confirmar: clicar fora do campo (no texto "Senão" do bloco — o clique conta, regra 14)
      await p.getByText('Senão', { exact: true }).last().click(); // (1)
      await page3.waitForTimeout(300);
    } catch (e) {
      await dump(page3, 'porta', p);
      throw e;
    }
    return { result: null, chars: 'Está trancada'.length + erased, steps: 1 };
  });
  const door = ((await objectOf(page3, FRIEND.hub, FRIEND.porta))?.['on'] as Json | undefined)?.['click'];
  report.set('door', door);
  check(
    JSON.stringify(door).includes('"do":"if"') &&
      JSON.stringify(door).includes(`"slide":"${FRIEND.sala}"`) &&
      JSON.stringify(door).includes('Está trancada'),
    '(b) a porta: "Se tem o item Chave → Ir para Sala; Senão → Mensagem Está trancada"',
    door,
  );
  a6['6 Ver como Celular'] = await measured(page3, () => seeAsPhone(page3, 'b-ver-como-celular.png'));
  const A6 = sum(Object.values(a6));
  report.set('A6', { total: { ...A6, klmS: KLM(A6.clicks, A6.chars, 6) }, steps: a6, openByHud });
  check(
    A6.clicks <= 62 && A6.keys.length === 0 && A6.chars <= 40,
    `(b) A.6 medido: ${A6.clicks} cliques (≤ 62), ${A6.keys.length} teclas de comando, ${A6.chars} caracteres (≤ 40), ~${KLM(A6.clicks, A6.chars, 6)} s KLM`,
    A6,
  );
  await save(page3);
  await page3.close();
  const dj2 = disk(JOGO);
  report.set('diskA6', { errors: dj2.errors, codes: dj2.codes });
  check(dj2.errors.length === 0, '(b) o gravado: válido, íntegro, verificador sem ERRO', dj2.errors);
  const copiedA6 = copiedStages(dj2.project, dj2.sections);
  check(copiedA6.length === 0, '(b) 0 slide copiado', copiedA6);

  // =================================================================================================================
  // (a′) DUAS variáveis numéricas — o padrão das caixas é a variável RECENTE, não a 1ª (achado do verificador da L11:
  // com [Vida, Placar] o "Mudar variável" do aro somava em Vida). Fora da conta do A.1.
  // =================================================================================================================
  {
    const page4 = await openProject(DUAS);
    await newVariable(page4, 'Vida');
    // a 2ª no painel Variáveis já aberto (clicar de novo em "Variáveis" fecharia o painel)
    await page4.getByRole('textbox', { name: 'Nome da nova variável' }).click();
    await page4.keyboard.type('Placar');
    await page4.getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page4.waitForFunction(() => {
      const w = window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: Project } } } } };
      return w.__vnboboEditor.store.getState().doc.project.variables.some((v) => v.name === 'Placar');
    });
    await tab(page4, 'Jogo');
    await ribbon(page4).getByRole('button', { name: 'HUD do Capítulo (placar, vida, mochila)…' }).click();
    await page4.getByTestId('hud-edit-band').waitFor({ timeout: 15_000 });
    await tab(page4, 'Inserir');
    await ribbon(page4).getByRole('button', { name: 'Componentes', exact: true }).click();
    await page4.getByRole('menuitem', { name: /^Contador/ }).click();
    const dialog = page4.getByRole('dialog', { name: 'Contador', exact: true });
    await dialog.waitFor({ timeout: 15_000 });
    const suggested = (await dialog.getByRole('combobox').first().textContent()) ?? '';
    await dialog.getByRole('button', { name: 'OK', exact: true }).click();
    await dialog.waitFor({ state: 'detached' });
    await page4.getByTestId('hud-edit-band').getByRole('button', { name: 'Fechar HUD' }).click();
    await page4.getByTestId('hud-edit-band').waitFor({ state: 'detached', timeout: 10_000 });
    // o 1º aro pela caixa "☑ Mudar variável:"; o 2º pela lista (Mais ações › Adicionar ação › Mudar variável…)
    await thumb(page4, FRIEND.rounds[0]!);
    const c1 = await objectCenter(page4, FRIEND.aro(0));
    await page4.mouse.click(c1.x, c1.y);
    await ensurePane(page4);
    await pane(page4).getByRole('checkbox', { name: 'Mudar variável:' }).click();
    await page4.waitForTimeout(300);
    await thumb(page4, FRIEND.rounds[1]!);
    const c2 = await objectCenter(page4, FRIEND.aro(1));
    await page4.mouse.click(c2.x, c2.y);
    await pane(page4).getByRole('radio', { name: 'Mais ações (lista)' }).click();
    await pane(page4).getByRole('combobox', { name: 'Adicionar ação' }).first().click();
    await page4.getByRole('option', { name: 'Mudar variável…' }).click();
    await page4.waitForTimeout(300);
    // o Resultado: Ao entrar › Se… senão (a condição que nasce)
    await thumb(page4, FRIEND.resultado);
    const enter = pane(page4).getByRole('region', { name: 'Ao entrar no slide' });
    if (!(await enter.isVisible().catch(() => false)))
      await pane(page4)
        .getByRole('group', { name: 'Mostrar' })
        .getByRole('button', { name: 'Slide', exact: true })
        .click();
    await enter.getByRole('combobox', { name: 'Adicionar ação' }).click();
    await page4.getByRole('option', { name: 'Se… senão' }).click();
    await page4.waitForTimeout(300);
    const aro1 = ((await objectOf(page4, FRIEND.rounds[0]!, FRIEND.aro(0)))?.['on'] as Json | undefined)?.['click'];
    const aro2 = ((await objectOf(page4, FRIEND.rounds[1]!, FRIEND.aro(1)))?.['on'] as Json | undefined)?.['click'];
    const enterRule = (await rawSlide(page4, FRIEND.resultado))['onEnter'] as Json[] | undefined;
    const vars = await st<string[]>(page4, '(s) => s.doc.project.variables.map((v) => v.name)');
    report.set('duasVariaveis', { vars, suggested, aro1, aro2, enterRule });
    check(
      JSON.stringify(vars) === JSON.stringify(['Vida', 'Placar']) &&
        /Placar/.test(suggested) &&
        JSON.stringify(aro1).includes('"name":"Placar"') &&
        JSON.stringify(aro2).includes('"name":"Placar"') &&
        enterRule?.[0]?.['cond'] === 'Placar >= 1',
      '(a′) com [Vida, Placar]: o Contador sugere Placar, "☑ Mudar variável" e "Mudar variável…" somam em Placar e o "Se… senão" nasce com "Placar >= 1"',
      { vars, suggested, aro1, aro2, cond: enterRule?.[0]?.['cond'] },
    );
    await page4.close();
  }
  const realProblems = editorProblems.filter(
    (x) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(x),
  );
  check(realProblems.length === 0, '0 erro de console/página/HTTP no editor', editorProblems);

  // =================================================================================================================
  // o site PUBLICADO no Android emulado 800 × 360 (toques reais)
  // =================================================================================================================
  const paths = vnboboPaths(join(projects, '..', '..'));
  // a pasta do site dentro do `local/` do mundo (a CLI recusa saída fora dele quando a raiz é a mesma)
  const out = join(paths.dist, JOGO);
  const player = await resolvePlayerDist(vnboboPaths(REPO_ROOT), (m) => console.log(m));
  const built = await buildSite(JOGO, {
    paths,
    out,
    playerDist: player.dir,
    cacheDir: join(root, 'cache'),
    danglingRefs: 'warning',
  });
  report.set('site', { chunks: built.chunks, ms: Math.round(built.timings.total), player: player.source });
  const server = await serveStatic(out, { port: 0 });
  try {
    const site = await openSite(browser, server.url, true);
    sitePages.push(site);
    const p = site.page;
    await startNewGame(site);
    check(await site.until(FRIEND.hub), 'site: Novo jogo → o Corredor');
    const proj = JSON.parse(readFileSync(join(projects, JOGO, 'project.json'), 'utf8')) as Project;
    const hud = proj.chapters[0]!.hud!.slide;
    const hudOf = (sp: SitePage): Promise<string> =>
      sp.page.evaluate((h) => {
        const layer = document.querySelector<HTMLElement>(`.nv-slide[data-nv-slide="${h}"]`);
        if (!layer) return '(sem HUD)';
        const cs = getComputedStyle(layer);
        if (cs.visibility === 'hidden' || cs.display === 'none' || layer.getBoundingClientRect().width === 0)
          return '(sem HUD)';
        return (layer.querySelector('[data-nv-name="Valor do contador"]')?.textContent ?? '').trim();
      }, hud);
    const seenHud: Record<string, string> = {};
    const note = async (sp: SitePage): Promise<void> => {
      const s = (await sp.slide()) ?? '?';
      await sp.page.waitForTimeout(250);
      if (!(s in seenHud)) seenHud[s] = await hudOf(sp);
    };
    const go = async (sp: SitePage, obj: string, to: string): Promise<boolean> => {
      await sp.tapObject(obj);
      const ok = await sp.until(to, 15_000);
      await note(sp);
      return ok;
    };
    await note(site);
    // a porta SEM a chave: a mensagem (nunca um toque morto)
    await site.tapObject(FRIEND.porta);
    const locked = await p
      .getByText('Está trancada')
      .first()
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    check(locked && (await site.slide()) === FRIEND.hub, '(b) site: a porta sem a chave mostra "Está trancada"', {
      locked,
    });
    await p.screenshot({ path: join(L11_OUT, 'b-site-trancada.png') });
    await p.waitForTimeout(400);
    await site.tapStage(); // fecha a mensagem
    await p.waitForTimeout(400);
    // pegar: Lanterna (corredor), Chave (quarto), Mapa (cozinha)
    await site.tapObject(FRIEND.lanterna);
    await p.waitForTimeout(300);
    await go(site, FRIEND.quartoBtn, FRIEND.quarto);
    await site.tapObject(FRIEND.chave);
    await p.waitForTimeout(300);
    await go(site, FRIEND.voltar(FRIEND.quarto), FRIEND.hub);
    await go(site, FRIEND.cozinhaBtn, FRIEND.cozinha);
    await site.tapObject(FRIEND.mapa);
    await p.waitForTimeout(300);
    await go(site, FRIEND.voltar(FRIEND.cozinha), FRIEND.hub);
    const itens = (await site.vars())['Itens'];
    check(
      JSON.stringify(itens) === JSON.stringify(['lanterna', 'chave', 'mapa']),
      '(b) site: os 3 itens na mochila na ordem em que foram pegos',
      itens,
    );
    // a mochila pelo botão do HUD
    const hudSec = proj.chapters[0]!.sections.find((s) => s.slides.includes(hud))!;
    const hudSlide = (JSON.parse(readFileSync(join(projects, JOGO, hudSec.file), 'utf8')) as SectionFile).slides.find(
      (s) => s.id === hud,
    )!;
    const bag = hudSlide.objects.find((o) => o.component?.type === 'inventory');
    if (bag) {
      const box = await p.locator(`[data-nv-slide="${hud}"] [data-nv-id="${bag.id}"]`).first().boundingBox();
      if (box) await site.tap(box.x + box.width / 2, box.y + box.height / 2);
      const bagSlide = (bag.on?.click?.[0] as { slide?: string } | undefined)?.slide ?? '';
      const opened = await site.until(bagSlide, 10_000);
      await p.waitForTimeout(500);
      const grid = await p.evaluate((sid) => {
        const rootEl = document.querySelector(`[data-nv-slide="${sid}"]`);
        const cells: (string | null)[] = [];
        for (let k = 1; k <= 3; k++) {
          const el = [...(rootEl?.querySelectorAll<HTMLElement>('[data-nv-id]') ?? [])].find(
            (e) => e.getAttribute('data-nv-name') === `Item ${k}`,
          );
          const vis = el && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
          const img = el?.querySelector('img, image');
          const src = img?.getAttribute('src') ?? img?.getAttribute('href') ?? '';
          cells.push(vis ? (src.match(/[0-9a-f]{16}/)?.[0] ?? src) : null);
        }
        return cells;
      }, bagSlide);
      await p.screenshot({ path: join(L11_OUT, 'b-site-mochila.png') });
      const want = ['Lanterna', 'Chave', 'Mapa'].map((n) => ITEMS.find((i) => i.name === n)!.asset);
      check(
        opened && JSON.stringify(grid) === JSON.stringify(want),
        '(b) site: a mochila (botão do HUD) mostra Lanterna, Chave e Mapa na ordem, com as imagens certas',
        { opened, grid, want },
      );
      // volta pelo "Voltar" da mochila (o `return` do Ir e voltar)
      const bagSec = proj.chapters[0]!.sections.find((s) => s.slides.includes(bagSlide));
      const bagObjects = bagSec
        ? ((JSON.parse(readFileSync(join(projects, JOGO, bagSec.file), 'utf8')) as SectionFile).slides.find(
            (s) => s.id === bagSlide,
          )?.objects ?? [])
        : [];
      // o "Voltar" pode estar DENTRO do grupo do Inventário (o componente agrupa as partes)
      const findReturn = (list: readonly Json[]): Json | undefined => {
        for (const o of list) {
          if (JSON.stringify(o['on'] ?? {}).includes('"return"')) return o;
          const f = Array.isArray(o['children']) ? findReturn(o['children'] as Json[]) : undefined;
          if (f) return f;
        }
        return undefined;
      };
      const backObj = findReturn(bagObjects as unknown as Json[]);
      if (backObj) await site.tapObject(backObj['id'] as string);
      check(await site.until(FRIEND.hub, 10_000), '(b) site: "Voltar" da mochila volta ao Corredor', {
        back: backObj?.['id'] ?? null,
        at: await site.slide(),
      });
    } else check(false, '(b) o botão Mochila no HUD');
    // a porta COM a chave → Sala → quadra
    check(await go(site, FRIEND.porta, FRIEND.sala), '(b) site: com a chave, a porta leva à Sala');
    await go(site, FRIEND.quadraBtn, FRIEND.rounds[0]!);
    // basquete: acertar os 3 aros → Resultado → Vitória (o placar sobe no HUD a cada aro); antes do 3º aro, a PAUSA ›
    // Salvar › Slot 1 com TOQUES (o caminho do jogador — não a API do jogo)
    const tapButton = async (sp: SitePage, name: string | RegExp): Promise<boolean> => {
      const b = sp.page.getByRole('button', { name }).first();
      const shown = await b
        .waitFor({ timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      const box = shown ? await b.boundingBox() : null;
      if (!box) return false;
      await sp.tap(box.x + box.width / 2, box.y + box.height / 2);
      await sp.page.waitForTimeout(400);
      return true;
    };
    const tapFirstSlot = async (sp: SitePage): Promise<boolean> => {
      const b = sp.page.locator('.nvp-slots .nvp-slot button').first();
      const box = await b.boundingBox().catch(() => null);
      if (!box) return false;
      await sp.tap(box.x + box.width / 2, box.y + box.height / 2);
      await sp.page.waitForTimeout(1200);
      return true;
    };
    const climb: string[] = [];
    let atSave: { slide: string | null; hud: string; vars: Record<string, unknown> } | null = null;
    const savedByTouch: boolean[] = [];
    for (const [r] of FRIEND.rounds.entries()) {
      if (r === 2) {
        atSave = { slide: await site.slide(), hud: await hudOf(site), vars: await site.vars() };
        savedByTouch.push(await tapButton(site, 'Pausa'), await tapButton(site, /^Salvar$/), await tapFirstSlot(site));
        savedByTouch.push(await tapButton(site, /^Continuar$/));
      }
      const next = r < 2 ? FRIEND.rounds[r + 1]! : FRIEND.vitoria;
      await site.tapObject(FRIEND.aro(r));
      await site.until(next, 15_000);
      await note(site);
      climb.push(await hudOf(site));
    }
    const placar = (await site.vars())['Placar'];
    report.set('climb', climb);
    check(
      placar === 3 && (await site.slide()) === FRIEND.vitoria && climb.join('|') === '1|2|3',
      `(a) site: 3 aros → o HUD ${climb.join(' → ')} → Vitória (Placar ${String(placar)})`,
      { placar, climb },
    );
    // PAUSA › Carregar › Slot 1 (toques): de volta à rodada 3 com o placar 2 (no HUD) e a mochila de antes
    const loadedByTouch = [
      await tapButton(site, 'Pausa'),
      await tapButton(site, /^Carregar$/),
      await tapFirstSlot(site),
    ];
    const afterLoad = { slide: await site.slide(), hud: await hudOf(site), vars: await site.vars() };
    report.set('pausaSalvarCarregar', { atSave, savedByTouch, loadedByTouch, afterLoad });
    check(
      savedByTouch.every(Boolean) &&
        loadedByTouch.every(Boolean) &&
        !!atSave &&
        afterLoad.slide === atSave.slide &&
        afterLoad.slide === FRIEND.rounds[2] &&
        afterLoad.vars['Placar'] === 2 &&
        afterLoad.hud === '2' &&
        JSON.stringify(afterLoad.vars['Itens']) === JSON.stringify(atSave.vars['Itens']),
      `(a) site: Pausa › Salvar e Pausa › Carregar com TOQUES devolvem a rodada 3 com o placar ${String(afterLoad.vars['Placar'])} (HUD ${afterLoad.hud}) e a mochila`,
      { atSave, afterLoad, savedByTouch, loadedByTouch },
    );
    // CONHECIDO (player, F2/F3 — fora da F6; registrado ao dono e no TESTE_COM_PESSOAS §9): recarregar a página logo
    // depois de Carregar › "Continuar" do título volta ao AUTOSAVE de ANTES do Carregar. Medido, não conta como falha.
    {
      await p.reload();
      await p.waitForFunction(() => (window as unknown as { __vnbobo?: unknown }).__vnbobo !== undefined);
      await p.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
      const vp = p.viewportSize()!;
      await site.tap(vp.width / 2, vp.height / 2);
      await p.waitForTimeout(800);
      const continued = await tapButton(site, /^Continuar/);
      await p.waitForTimeout(1200);
      const afterContinue = { continued, slide: await site.slide(), placar: (await site.vars())['Placar'] };
      report.set('conhecidoContinuarDepoisDeCarregar', {
        ...afterContinue,
        esperado: { slide: FRIEND.rounds[2], placar: 2 },
        defeito: afterContinue.slide !== FRIEND.rounds[2],
      });
      console.log(
        `conhecido (player): recarregar › Continuar depois de Carregar → ${afterContinue.slide} Placar ${String(afterContinue.placar)} (o carregado era ${FRIEND.rounds[2]} Placar 2)`,
      );
    }
    // o jogo segue do ponto carregado: o 3º aro → Vitória com 3
    if ((await site.slide()) !== FRIEND.rounds[2]) {
      await tapButton(site, 'Pausa');
      await tapButton(site, /^Carregar$/);
      await tapFirstSlot(site);
    }
    await site.tapObject(FRIEND.aro(2));
    await site.until(FRIEND.vitoria, 15_000);
    check(
      (await site.slide()) === FRIEND.vitoria && (await site.vars())['Placar'] === 3 && (await hudOf(site)) === '3',
      '(a) site: depois de carregar, o 3º aro → Vitória com o placar 3 (HUD 3)',
      { slide: await site.slide(), vars: await site.vars() },
    );
    const errors = await site.errors();
    check(site.problems.length === 0 && errors.length === 0, 'site: 0 erro de console/página/HTTP e 0 erro do jogo', {
      problems: site.problems,
      errors,
    });
    await p.screenshot({ path: join(L11_OUT, 'a-site-vitoria.png') });

    // Derrota: um JOGO NOVO (outro celular) errando os 3 aros — Placar 0 < 3
    const s2 = await openSite(browser, server.url, true);
    sitePages.push(s2);
    await startNewGame(s2);
    await s2.until(FRIEND.hub);
    await go(s2, FRIEND.quartoBtn, FRIEND.quarto);
    await s2.tapObject(FRIEND.chave);
    await s2.page.waitForTimeout(300);
    await go(s2, FRIEND.voltar(FRIEND.quarto), FRIEND.hub);
    await go(s2, FRIEND.porta, FRIEND.sala);
    await go(s2, FRIEND.quadraBtn, FRIEND.rounds[0]!);
    for (const r of [0, 1, 2]) await go(s2, FRIEND.errar(r), r < 2 ? FRIEND.rounds[r + 1]! : FRIEND.derrota);
    check(
      (await s2.slide()) === FRIEND.derrota && (await s2.vars())['Placar'] === 0,
      '(a) site: errando os 3 aros (Placar 0) → Derrota',
      { slide: await s2.slide(), placar: (await s2.vars())['Placar'] },
    );
    const e2 = await s2.errors();
    check(s2.problems.length === 0 && e2.length === 0, 'site (2º jogo): 0 erro', { problems: s2.problems, e2 });
    report.set('hudOnSlides', seenHud);
    // os 10 slides do capítulo: o jogador PARA em 9 (o Resultado só redireciona no Ao entrar — o HUD dele é o do
    // capítulo, sem "Ocultar", conferido no gravado)
    const story = Object.keys(seenHud).filter((s) => /^jogo\.s\d+$/.test(s));
    const withHud = story.filter((s) => seenHud[s] !== '(sem HUD)');
    const stops = [
      FRIEND.hub,
      FRIEND.quarto,
      FRIEND.cozinha,
      FRIEND.sala,
      ...FRIEND.rounds,
      FRIEND.vitoria,
      FRIEND.derrota,
    ];
    const resultHud = dj2.sections.flatMap((f) => f.slides).find((s) => s.id === FRIEND.resultado)?.hud ?? null;
    check(
      stops.every((s) => withHud.includes(s)) && resultHud !== 'hide',
      `(a) site: o placar do HUD aparece nos ${withHud.length} slides em que o jogador para (de ${stops.length}) e o Resultado não oculta o HUD`,
      { seenHud, resultHud },
    );
  } finally {
    await server.close();
  }
} catch (e) {
  check(false, `roteiro interrompido: ${(e as Error).message}`, (e as Error).stack);
} finally {
  for (const s of sitePages) await s.close().catch(() => undefined);
  for (const c of contexts) await c.close().catch(() => undefined);
  await browser.close();
  await editor.close();
  if (!reuse) rmSync(root, { recursive: true, force: true });
  const path = report.write();
  console.log(`\nL11-friend: ${report.failed.length ? `${report.failed.length} FALHA(S)` : 'tudo ok'} — ${path}`);
  process.exit(report.failed.length ? 1 : 0);
}
