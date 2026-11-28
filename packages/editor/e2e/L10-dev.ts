/**
 * Aceitação da L10 (GUIA DESENVOLVEDOR — PLANO_F6 L10) no MICROSOFT EDGE instalado, BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), sobre um projeto SINTÉTICO: a fixture `logic` do formato (HUD com "{Placar} pts", o slide VAZIO
 * "Minigame" com Se vencer → Fim / Se perder → Falhou e o script de exemplo `heli`) copiada para uma pasta temporária
 * — nada dos jogos. Os controles são achados pelos RÓTULOS visíveis (regra 13). Mede:
 *
 * - (g) projeto RECEBIDO com script: "Este projeto tem scripts" aparece UMA vez (recarregar a página não pergunta de
 *   novo); sem confiança o minigame de script vira o CARTÃO na prévia e NENHUM pedido chega à rota dos scripts
 *   (`/__vnbobo/scripts/bundle` e `js/…`); o Editor de Scripts só lê;
 * - (a) Desenvolvedor › Novo Script ▾ › Minigame (módulo) → Criar → "Usar neste slide" no slide VAZIO → "Jogar (F5)":
 *   jogando (↑ ↓ | Fogo na tela) em ≤ 2 s; termina em VITÓRIA (→ Fim) e em DERROTA (→ Falhou); num slide sem o
 *   objeto citado, o Console mostra `objeto "Heli" não existe neste slide`;
 * - (k) `ctx.go.next()` e `GotoSlide 5` colados: o lint pt-BR com o conserto em Problemas;
 * - (c) erro de TIPO em Problemas ≤ 1,5 s depois de parar de digitar (TS 7 do repositório) e some ao corrigir;
 * - (d) autocompletar: a lista com os NOMES dos objetos do slide (`ctx.obj('`) — tecla → lista, p95;
 * - (b) com a prévia aberta (Alt+F11 encaixa o Editor de Scripts) salvar → jogando com o código novo, p95 de 20;
 * - (f) o arquivo editado FORA (outro processo) → a prévia recarrega ≤ 2 s;
 * - (i) Console: `ctx.log`, um erro com o arquivo:linha certo, `Placar = 5` muda o "{Placar} pts" do HUD;
 * - o RASCUNHO nunca some: Fechar (tela inteira e encaixado), o Alt+F11 que esconde a janela encaixada e o F5 com o
 *   foco no código (Jogar) — o texto entra no documento; com o encaixe, o Console solto sai da frente do código;
 * - (m) sessão NOVA (o Editor de Scripts nunca aberto): Configurações de Ação › Executar macro… já mostra a LISTA
 *   "Macro" com as funções do script;
 * - 0 texto interno no build; 0 erro de console/página/HTTP fora dos esperados.
 *
 * Uso: `node packages/editor/e2e/L10-dev.ts [--headed] [--dev]` — resumo e prints em `local/.cache/editor/L10/`.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Locator, Page } from 'playwright-core';
import { machineLoad, median, p95, st } from './E14-lib.ts';
import {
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
const outDir = outDirFor('L10');

// --- projeto sintético ---------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l10-e2e-'));
const dir = join(root, 'l10demo');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'logic'), dir, { recursive: true });
{
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { id: string };
  pj.id = 'l10demo';
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
}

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

const MINIGAME = 'scripts/minigame1.ts';
const tab = async (page: Page, name: string): Promise<void> => {
  await page.mouse.move(700, 420);
  await page.waitForTimeout(120);
  await page.getByRole('tab', { name, exact: true }).click();
};
const win = (page: Page): Locator => page.getByTestId('code-window');
const problemsList = (page: Page): Locator => page.getByTestId('code-problems');
/** O registro do Console: o solto (Desenvolvedor › Console) ou a aba Console do Editor de Scripts encaixado. */
const consoleRows = (page: Page): Locator =>
  page.locator('[data-testid="code-console-dock"], [data-testid="code-window"]').getByRole('log');

/** Troca o texto inteiro da superfície (uma "colagem": um evento de entrada). */
async function setCode(page: Page, text: string): Promise<void> {
  const content = win(page).locator('.cm-content');
  await content.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(text);
}

/** O código da janela mostra `marker`? (o fim do arquivo: o CodeMirror só desenha as linhas visíveis) */
async function codeShows(page: Page, marker: string): Promise<boolean> {
  const content = win(page).locator('.cm-content');
  await content.click();
  await page.keyboard.press('Control+End');
  return content
    .getByText(marker)
    .first()
    .waitFor({ timeout: 5000 })
    .then(() => true)
    .catch(() => false);
}

/** Texto gravado do script (no documento). */
const docText = (page: Page, path = MINIGAME): Promise<string> =>
  st<string>(page, '(s, p) => s.doc.files[p] ?? ""', path);

/** Espera um texto aparecer no Console encaixado (devolve ms desde `t0`). */
async function waitConsole(page: Page, re: RegExp, t0: number, timeout = 15_000): Promise<number> {
  await consoleRows(page).getByText(re).first().waitFor({ timeout });
  return performance.now() - t0;
}

const requests: string[] = [];
let page: Page | null = null;
try {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('request', (r) => {
    if (r.url().includes('/__vnbobo/scripts/')) requests.push(r.url().replace(editor.base, '/'));
  });
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  summary['buildInternalText'] = leaks;
  for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);
  summary['load'] = await machineLoad();

  // -----------------------------------------------------------------------------------------------------------
  // (g) a pergunta UMA vez; sem confiança: cartão, nada empacotado
  // -----------------------------------------------------------------------------------------------------------
  let asked = 0;
  await page.exposeFunction('__l10Asked', () => void asked++);
  await page.addInitScript(() => {
    new MutationObserver(() => {
      const d = document.querySelector('[data-testid="code-trust"]');
      const w = window as unknown as { __l10Seen?: boolean; __l10Asked?: () => void };
      if (d && !w.__l10Seen) {
        w.__l10Seen = true;
        w.__l10Asked?.();
      }
      if (!d) w.__l10Seen = false;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.goto(`${editor.base}?project=local/l10demo`);
  const opened = await waitOpened(page);
  check(opened.ok, 'projeto aberto', opened.errors);
  const trust = page.getByRole('alertdialog', { name: 'Este projeto tem scripts' });
  // abrir o projeto NÃO pergunta (quem só edita slides não é interrompido)
  await page.waitForTimeout(1500);
  check(asked === 0, '(g) abrir o projeto recebido não pergunta nada (só quando os scripts importam)');
  // a guia Desenvolvedor (Exibir › Guia Desenvolvedor) e o Editor de Scripts: AGORA pergunta
  await tab(page, 'Exibir');
  await page.getByRole('button', { name: 'Guia Desenvolvedor' }).click();
  await tab(page, 'Desenvolvedor');
  await page.getByRole('button', { name: 'Editor de Scripts' }).click();
  await trust.waitFor({ timeout: 30_000 });
  check(true, '(g) a pergunta "Este projeto tem scripts" aparece ao abrir o Editor de Scripts');
  await trust.getByRole('button', { name: 'Não confiar (só ler)' }).click();
  await trust.waitFor({ state: 'detached' });
  await win(page).waitFor({ timeout: 30_000 });
  check(
    (await win(page)
      .getByText(/não tem a sua confiança/)
      .count()) === 1 && (await win(page).getByRole('button', { name: 'Salvar' }).isDisabled()),
    '(g) sem confiança: Editor de Scripts só leitura (aviso, Salvar desligado)',
  );
  await win(page).getByRole('button', { name: 'Jogar (F5)' }).click(); // o 1º módulo: heli, no slide "Minigame"
  await page.getByTestId('preview').waitFor();
  const card = page.getByRole('button', { name: /Vencer/ });
  await card.first().waitFor({ timeout: 15_000 });
  check(true, '(g) sem confiança: o minigame de script vira o CARTÃO Vencer/Perder/Pular na prévia');
  check(
    !requests.some((u) => /\/__vnbobo\/scripts\/(bundle|check|js\/)/.test(u)),
    '(g) sem confiança: nenhum pedido de empacotar/conferir/importar script',
    requests,
  );
  await page.keyboard.press('Escape');
  await page.getByTestId('preview').waitFor({ state: 'detached' });
  // recarregar a página: a pergunta NÃO volta
  await page.reload();
  await waitOpened(page);
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  await page.waitForTimeout(1500);
  check(
    asked === 1,
    `(g) a pergunta apareceu ${asked}× em 2 aberturas com o Editor de Scripts e uma prévia (esperado 1)`,
  );
  summary['g'] = { asked, scriptRequests: requests.length };

  // confia agora (pelo aviso do Editor de Scripts) — o resto do roteiro é o Erick no projeto dele
  await win(page).getByRole('button', { name: 'Confiar neste projeto' }).click();
  await win(page)
    .getByText(/não tem a sua confiança/)
    .waitFor({ state: 'detached' });

  // -----------------------------------------------------------------------------------------------------------
  // (a) Novo Script › Minigame → Usar neste slide (vazio) → Jogar (F5)
  // -----------------------------------------------------------------------------------------------------------
  await win(page).getByRole('button', { name: 'Novo Script ▾' }).click();
  await page.getByRole('menuitem', { name: 'Minigame (módulo)' }).click();
  const dlg = page.getByRole('dialog', { name: 'Novo Script' });
  await dlg.waitFor();
  check((await dlg.getByRole('textbox').inputValue()) === 'minigame1', '(a) nome sugerido "minigame1"');
  await dlg.getByRole('button', { name: 'Criar' }).click();
  await dlg.waitFor({ state: 'detached' });
  await win(page).locator('.cm-content').getByText('ctx.controls').waitFor();
  check(true, '(a) Novo Script › Minigame: o arquivo abre no Editor de Scripts');
  // o slide VAZIO "Minigame" (jogo.s7): selecionado pela miniatura, com a janela fechada
  await win(page).getByRole('button', { name: 'Fechar', exact: true }).click();
  await page.locator('[data-testid="thumbnails"] [data-slide="jogo.s7"]').first().click();
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  await win(page).getByRole('navigation', { name: 'Arquivos' }).getByText('minigame1.ts').click();
  // uma partida CURTA para vencer (DURACAO 3 s) — "mudar e salvar", como o autor
  await win(page).locator('.cm-content').getByText('ctx.controls').waitFor();
  let code = await docText(page);
  await setCode(page, code.replace('const DURACAO = 20;', 'const DURACAO = 3;'));
  await page.keyboard.press('Control+S');
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { doc: { files: Record<string, string> } } } };
    };
    return /DURACAO = 3;/.test(w.__vnboboEditor.store.getState().doc.files['scripts/minigame1.ts'] ?? '');
  });
  await win(page).getByRole('button', { name: 'Usar neste slide' }).click();
  await win(page).waitFor({ state: 'detached' });
  const mod = await st<Record<string, unknown>>(page, '(s) => s.doc.slides["jogo.s7"].module');
  const names = await st<string[]>(page, '(s) => s.doc.slides["jogo.s7"].objects.map((o) => o.name)');
  check(
    mod['module'] === 'minigame1' && Array.isArray(mod['onWin']) && Array.isArray(mod['onLose']),
    '(a) Usar neste slide: o minigame ligado ao slide, os destinos Se vencer/Se perder mantidos',
    mod,
  );
  check(
    ['Jogador', 'Inimigo', 'Tiro', 'Tempo'].every((n) => names.includes(n)),
    '(a) as peças criadas no slide vazio',
    names,
  );
  check(
    (await page.getByTestId('actions-pane').count()) === 1,
    '(a) "Minigame deste slide" aberto (Configurações de Ação)',
  );
  // o Console encaixado (Desenvolvedor › Console) — fica por cima da prévia
  await tab(page, 'Desenvolvedor');
  await page.getByRole('button', { name: 'Console' }).click();
  await page.getByTestId('code-console-dock').waitFor();
  // Jogar (F5): do Editor de Scripts
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  const playTimes: number[] = [];
  const t0 = performance.now();
  await win(page).getByRole('button', { name: 'Jogar (F5)' }).click();
  const controls = page.getByTestId('preview-controls');
  await controls.getByRole('button', { name: 'Fogo' }).waitFor({ timeout: 15_000 });
  playTimes.push(performance.now() - t0);
  const labels = await controls.getByRole('button').allInnerTexts();
  check(labels.join(' ') === '↑ ↓ Fogo', '(a) o controle ↑ ↓ | Fogo na tela', labels);
  check(playTimes[0]! <= 2000, `(a) Jogar (F5) → jogando em ${Math.round(playTimes[0]!)} ms (≤ 2 s)`);
  await controls.getByRole('button', { name: 'Fogo' }).click();
  // vence por tempo (3 s) → Fim
  await page.getByTestId('preview-label').getByText(/Fim/).waitFor({ timeout: 15_000 });
  check(true, '(a) vitória por tempo → slide "Fim" (Se vencer)');
  await page.keyboard.press('Escape');
  await page.getByTestId('preview').waitFor({ state: 'detached' });

  // derrota: partida longa (o inimigo encosta ou passa)
  // a prévia fechou: o Editor de Scripts (aberto antes do F5) volta sozinho
  await win(page).waitFor();
  code = await docText(page);
  await setCode(page, code.replace('const DURACAO = 3;', 'const DURACAO = 60;'));
  await page.keyboard.press('Control+S');
  await page.waitForFunction(() => {
    const w = window as unknown as {
      __vnboboEditor: { store: { getState(): { doc: { files: Record<string, string> } } } };
    };
    return /DURACAO = 60;/.test(w.__vnboboEditor.store.getState().doc.files['scripts/minigame1.ts'] ?? '');
  });
  await win(page).getByRole('button', { name: 'Jogar (F5)' }).click();
  await page.getByTestId('preview-controls').waitFor();
  await page
    .getByTestId('preview-label')
    .getByText(/Falhou/)
    .waitFor({ timeout: 30_000 });
  check(true, '(a) derrota (inimigo encosta/passa) → slide "Falhou" (Se perder)');
  await page.keyboard.press('Escape');
  await page.getByTestId('preview').waitFor({ state: 'detached' });

  // -----------------------------------------------------------------------------------------------------------
  // (k) lints pt-BR; (c) erro de tipo pelo TS 7; (d) autocompletar
  // -----------------------------------------------------------------------------------------------------------
  // a prévia fechou: o Editor de Scripts (aberto antes do F5) volta sozinho
  await win(page).waitFor();
  code = await docText(page);
  const withNav = code.replace(
    "ctx.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, { layout: 'split' });",
    "ctx.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, { layout: 'split' });\n  ctx.go.next();\n  GotoSlide 5",
  );
  await setCode(page, withNav);
  const nav = problemsList(page).getByText(/scripts não navegam/);
  await nav.first().waitFor({ timeout: 10_000 });
  check(
    (await nav.count()) >= 2,
    `(k) ctx.go.next() e GotoSlide 5: ${await nav.count()} avisos pt-BR "scripts não navegam…"`,
  );
  check(
    (await problemsList(page).getByRole('button', { name: 'Consertar' }).count()) >= 1,
    '(k) com o conserto (Consertar)',
  );
  await page.screenshot({ path: join(outDir, 'k-lint.png') });
  // (c) erro de TIPO: medido de "parou de digitar" até o TS2322 em Problemas
  const typeTimes: number[] = [];
  for (let i = 0; i < 5; i++) {
    await setCode(page, code.replace('const VELOCIDADE = 260;', `const VELOCIDADE: number = 'rápido${i}';`));
    const t = performance.now();
    await problemsList(page)
      .getByText(/TS2322/)
      .first()
      .waitFor({ timeout: 10_000 });
    typeTimes.push(performance.now() - t);
    await setCode(page, code);
    await problemsList(page)
      .getByText(/TS2322/)
      .first()
      .waitFor({ state: 'detached', timeout: 10_000 });
  }
  summary['c'] = {
    ms: typeTimes.map(Math.round),
    median: Math.round(median(typeTimes)),
    p95: Math.round(p95(typeTimes)),
  };
  check(
    p95(typeTimes) <= 1500,
    `(c) erro de tipo em Problemas: p95 ${Math.round(p95(typeTimes))} ms (≤ 1,5 s) e some ao corrigir`,
  );
  // (d) autocompletar: tecla → a lista com os nomes dos objetos do slide (dentro da página)
  const acTimes: number[] = [];
  for (let i = 0; i < 30; i++) {
    await setCode(
      page,
      `${code}
const x${i} = ctx.obj(`,
    );
    // a tecla de verdade; o tempo é medido DENTRO da página (do keydown até a lista com os nomes)
    await page.evaluate(() => {
      const w = window as unknown as { __ac?: Promise<number> };
      w.__ac = new Promise<number>((resolve) => {
        let t0 = 0;
        window.addEventListener('keydown', () => (t0 = performance.now()), { capture: true, once: true });
        const o = new MutationObserver(() => {
          const tip = document.querySelector('.cm-tooltip-autocomplete');
          if (t0 && tip && /Jogador/.test(tip.textContent ?? '')) {
            o.disconnect();
            resolve(performance.now() - t0);
          }
        });
        o.observe(document.body, { childList: true, subtree: true, characterData: true });
        setTimeout(() => resolve(-1), 5000);
      });
    });
    await page.keyboard.type("'");
    acTimes.push(await page.evaluate(() => (window as unknown as { __ac: Promise<number> }).__ac));
    await page.keyboard.press('Escape');
  }
  summary['d'] = { ms: acTimes.map(Math.round), median: Math.round(median(acTimes)), p95: Math.round(p95(acTimes)) };
  check(
    acTimes.every((t) => t >= 0),
    '(d) autocompletar: a lista com os NOMES dos objetos do slide (Jogador…)',
  );
  check(
    median(acTimes) <= 50 && p95(acTimes) <= 150,
    `(d) tecla → lista com os nomes (na página, 30 vezes): mediana ${Math.round(median(acTimes))} ms (≤ 50), p95 ${Math.round(p95(acTimes))} ms — com os 20 ms de espera do CodeMirror`,
  );
  await setCode(page, code);
  await page.keyboard.press('Control+S');
  await page.waitForTimeout(300);

  // -----------------------------------------------------------------------------------------------------------
  // (b) salvar com a prévia aberta (Alt+F11 encaixa) → jogando com o código novo, 20×
  // -----------------------------------------------------------------------------------------------------------
  await win(page).getByRole('button', { name: 'Jogar (F5)' }).click();
  await page.getByTestId('preview-controls').waitFor();
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  check(
    (await win(page).getAttribute('data-docked')) === '1',
    '(b) Alt+F11 na prévia: o Editor de Scripts encaixado à direita',
  );
  const base = (await docText(page)).replace('const DURACAO = 60;', 'const DURACAO = 600;');
  const saveTimes: number[] = [];
  for (let i = 1; i <= 20; i++) {
    await setCode(
      page,
      base.replace(
        "const jogador = ctx.obj('Jogador');",
        `const jogador = ctx.obj('Jogador');\n  ctx.log('versao ${i}');`,
      ),
    );
    const t = performance.now();
    await page.keyboard.press('Control+S');
    saveTimes.push(await waitConsole(page, new RegExp(`versao ${i}$`), t));
  }
  summary['b'] = {
    ms: saveTimes.map(Math.round),
    median: Math.round(median(saveTimes)),
    p95: Math.round(p95(saveTimes)),
  };
  check(
    p95(saveTimes) <= 1000,
    `(b) salvar com a prévia aberta → código novo jogando: p95 ${Math.round(p95(saveTimes))} ms (≤ 1 s, 20 salvamentos)`,
  );
  await page.screenshot({ path: join(outDir, 'b-docked.png') });
  check(
    (await page.getByTestId('code-console-dock').count()) === 0 &&
      (await win(page).getByRole('tab', { name: 'Console', selected: true }).count()) === 1,
    '(b) encaixado: o Console solto sai da frente do código (o registro na aba Console da janela)',
  );
  // o rascunho NÃO some ao esconder a janela encaixada (Alt+F11) nem no Fechar dela
  {
    const pg = page;
    const marked = (m: string): Promise<boolean> => docText(pg).then((t) => t.includes(m));
    // o texto da versão 20 (o vigia do (f) troca o ctx.log dela): volta no fim deste bloco
    const before = await docText(page);
    await setCode(page, `${base}\n// R_DOCK_ALTF11\n`);
    await page.keyboard.press('Alt+F11');
    await win(page).waitFor({ state: 'detached' });
    const hid = await marked('R_DOCK_ALTF11');
    await page.keyboard.press('Alt+F11');
    await win(page).waitFor();
    const back = (await codeShows(page, 'R_DOCK_ALTF11')) ? 1 : 0;
    await setCode(page, `${base}\n// R_DOCK_FECHAR\n`);
    await win(page).getByRole('button', { name: 'Fechar', exact: true }).click();
    await win(page).waitFor({ state: 'detached' });
    const closed = await marked('R_DOCK_FECHAR');
    check(hid && back === 1, '(rascunho) encaixado + Alt+F11 que esconde: o texto entrou no documento e volta', {
      hid,
      back,
    });
    check(closed, '(rascunho) encaixado + Fechar: o texto entrou no documento');
    summary['draftDocked'] = { hid, back, closed };
    await page.keyboard.press('Alt+F11');
    await win(page).waitFor();
    await setCode(page, before);
    await page.keyboard.press('Control+S');
    await page.waitForTimeout(400);
  }

  // (f) editado FORA (outro processo: este roteiro grava o arquivo no disco)
  const extTimes: number[] = [];
  for (let i = 1; i <= 5; i++) {
    const disk = readFileSync(join(dir, 'scripts', 'minigame1.ts'), 'utf8');
    const next = disk.replace(/ctx\.log\('(versao \d+|externo \d+)'\);/, `ctx.log('externo ${i}');`);
    const t = performance.now();
    writeFileSync(join(dir, 'scripts', 'minigame1.ts'), next);
    extTimes.push(await waitConsole(page, new RegExp(`externo ${i}$`), t, 10_000));
    await page.waitForTimeout(300);
  }
  summary['f'] = { ms: extTimes.map(Math.round), max: Math.round(Math.max(...extTimes)) };
  check(
    Math.max(...extTimes) <= 2000,
    `(f) editado fora → a prévia recarrega: máx. ${Math.round(Math.max(...extTimes))} ms (≤ 2 s)`,
  );

  // (i) erro com arquivo:linha certos
  const withErr = base.replace(
    '      const resta =',
    "      if (ctx.elapsed() > 0.3) throw new Error('boom');\n      const resta =",
  );
  const errLine = withErr.split('\n').findIndex((l) => l.includes("throw new Error('boom')")) + 1;
  await setCode(page, withErr);
  await page.keyboard.press('Control+S');
  const boom = consoleRows(page).locator('[data-level="error"]').filter({ hasText: 'boom' }).first();
  await boom.waitFor({ timeout: 10_000 });
  const where = await boom.getByRole('button').innerText();
  check(
    where === `${MINIGAME}:${errLine}` || where.startsWith(`${MINIGAME}:${errLine}:`),
    `(i) erro do script no Console com o arquivo:linha (${where}; esperado linha ${errLine})`,
  );
  await setCode(page, base);
  await page.keyboard.press('Control+S');
  await page.waitForTimeout(400);
  await page.keyboard.press('Alt+F11'); // tira o encaixe
  await page.keyboard.press('Escape');
  await page.getByTestId('preview').waitFor({ state: 'detached' });

  // num slide sem o objeto citado
  // a prévia fechou: o Editor de Scripts (aberto antes do F5) volta sozinho
  await win(page).waitFor();
  // F5 com o foco no código = Jogar (sem salvar antes: o rascunho entra no documento e joga)
  await setCode(page, base.replace("ctx.obj('Jogador')", "ctx.obj('Heli')"));
  const t1 = performance.now();
  await page.keyboard.press('F5');
  await page.getByTestId('preview').waitFor({ timeout: 10_000 });
  check(
    (await docText(page)).includes("ctx.obj('Heli')"),
    '(rascunho) F5 com o foco no código: joga, com o texto digitado no documento',
  );
  await waitConsole(page, /objeto "Heli" não existe neste slide/, t1, 10_000);
  check(true, '(a) slide sem o objeto citado: o Console mostra `objeto "Heli" não existe neste slide`');
  await page.keyboard.press('Escape');
  await page.getByTestId('preview').waitFor({ state: 'detached' });
  // a prévia fechou: o Editor de Scripts (aberto antes do F5) volta sozinho
  await win(page).waitFor();
  await setCode(page, base);
  await page.keyboard.press('Control+S');
  await page.waitForTimeout(300);
  // o rascunho NÃO some no Fechar (tela inteira): entra no documento, que fica "sujo"
  await setCode(page, `${base}\n// R_FECHAR\n`);
  await win(page).getByRole('button', { name: 'Fechar', exact: true }).click();
  await win(page).waitFor({ state: 'detached' });
  const closedFull = (await docText(page)).includes('R_FECHAR');
  const dirtyFull = await st<boolean>(page, '(s) => s.isDirty()');
  check(closedFull && dirtyFull, '(rascunho) Fechar (tela inteira): o texto entrou no documento, "não salvo"', {
    closedFull,
    dirtyFull,
  });
  await page.keyboard.press('Alt+F11');
  await win(page).waitFor();
  check(await codeShows(page, 'R_FECHAR'), '(rascunho) reabrir depois do Fechar: o texto está no código');
  await setCode(page, base);
  await page.keyboard.press('Control+S');
  await page.waitForTimeout(300);
  await win(page).getByRole('button', { name: 'Fechar', exact: true }).click();

  // (i) Placar = 5 → o HUD da prévia mostra "5 pts"
  // o slide 1 (a faixa de miniaturas é virtual: a seleção vai pelo store; o resto pela interface)
  await st(page, '(s) => s.select({ slide: "jogo.s1", slides: ["jogo.s1"], objects: [] })');
  await page.waitForTimeout(200);
  await page.keyboard.press('Shift+F5');
  await page.getByTestId('preview').getByText('0 pts').waitFor({ timeout: 15_000 });
  const input = page.getByRole('textbox', { name: 'Expressão do Console' });
  await input.click();
  await page.keyboard.type('Placar = 5');
  await page.keyboard.press('Enter');
  await page.getByTestId('preview').getByText('5 pts').waitFor({ timeout: 5000 });
  check(true, '(i) "Placar = 5" no Console → o HUD da prévia mostra "5 pts"');
  await input.click();
  await page.keyboard.type('Placar + 1');
  await page.keyboard.press('Enter');
  await consoleRows(page)
    .locator('[data-level="result"]')
    .filter({ hasText: /^← ?6$|6/ })
    .first()
    .waitFor();
  check(true, '(i) expressão "Placar + 1" = 6 (a linguagem do formato)');
  await page.screenshot({ path: join(outDir, 'i-console-hud.png') });
  await page.keyboard.press('Escape');

  // -----------------------------------------------------------------------------------------------------------
  // (m) sessão NOVA: "Executar macro:" lista as funções sem abrir o Editor de Scripts
  // -----------------------------------------------------------------------------------------------------------
  {
    const fresh = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const mp = await fresh.newPage();
    const seenM = watchProblems(mp);
    await mp.goto(`${editor.base}?project=local/l10demo`);
    await waitOpened(mp);
    await tab(mp, 'Exibir');
    await mp.getByRole('button', { name: 'Guia Desenvolvedor' }).click();
    await st(mp, '(s) => s.select({ slide: "jogo.s5", slides: ["jogo.s5"], objects: [] })');
    await mp.waitForTimeout(300);
    const files0 = await st<string[]>(mp, '(s) => Object.keys(s.doc.files)');
    const el = mp.locator('[data-testid="slide-canvas"] [data-nv-name="Seguir"]').first();
    const box = await el.boundingBox();
    if (!box) throw new Error('(m) objeto "Seguir" não achado no slide');
    await mp.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await mp.mouse.click(box.x + box.width / 2, box.y + box.height / 2, { button: 'right' });
    await mp.getByRole('menuitem', { name: 'Configurações de Ação' }).click();
    const pane = mp.getByTestId('actions-pane');
    await pane.waitFor();
    await pane.getByRole('radio', { name: 'Mais ações (lista)' }).click();
    await pane.getByRole('combobox', { name: 'Adicionar ação' }).first().click();
    await mp.getByRole('option', { name: /Executar macro/ }).click();
    const macro = pane.getByRole('combobox', { name: 'Macro' });
    const listed = await macro
      .first()
      .waitFor({ timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
    let options: string[] = [];
    if (listed) {
      await macro.first().click();
      // as opções da lista "Macro" (as miniaturas dos slides também são `option`: ficam de fora)
      options = (await mp.getByRole('option').allInnerTexts()).filter((o) => /›|não achada/.test(o));
      await mp.keyboard.press('Escape');
    }
    await mp.screenshot({ path: join(outDir, 'm-fresh.png') });
    check(
      listed && options.some((o) => /heli\.ts › bonus\(/.test(o)),
      '(m) sessão nova (Editor de Scripts nunca aberto): "Macro" é a LISTA das funções do script',
      { scriptsAtOpen: files0, options },
    );
    check(
      (await mp.getByRole('alertdialog', { name: 'Este projeto tem scripts' }).count()) === 0,
      '(m) ler os scripts para a lista não pergunta pela confiança',
    );
    summary['m'] = { scriptsAtOpen: files0, options };
    const mProblems = seenM.filter((x) => !x.includes('update/status'));
    check(mProblems.length === 0, '(m) 0 erro de console/página/HTTP', mProblems);
    await fresh.close();
  }

  // -----------------------------------------------------------------------------------------------------------
  // toque (a): ↑ ↓ | Fogo por TOQUE, na moldura "Ver como celular" (800 × 360), num navegador com toque
  // -----------------------------------------------------------------------------------------------------------
  {
    const touch = await browser.newContext({ viewport: { width: 1366, height: 768 }, hasTouch: true });
    const tp = await touch.newPage();
    const seenTouch = watchProblems(tp);
    await tp.goto(`${editor.base}?project=local/l10demo`);
    await waitOpened(tp);
    // outro navegador (sem a resposta): jogar o slide do minigame mostra o CARTÃO; ao fechar a prévia, a pergunta
    await st(tp, '(s) => s.select({ slide: "jogo.s7", slides: ["jogo.s7"], objects: [] })');
    await tp.waitForTimeout(200);
    await tp.keyboard.press('Shift+F5');
    await tp
      .getByRole('button', { name: /Vencer/ })
      .first()
      .waitFor({ timeout: 15_000 });
    await tp.keyboard.press('Escape');
    const q = tp.getByRole('alertdialog', { name: 'Este projeto tem scripts' });
    await q.waitFor({ timeout: 30_000 });
    check(true, '(g) depois de uma prévia com o cartão no lugar do script, a pergunta aparece');
    await q.getByRole('button', { name: 'Confiar neste projeto' }).tap();
    await q.waitFor({ state: 'detached' });
    await tp.keyboard.press('Shift+F5');
    await tp.getByRole('button', { name: 'Ver como celular' }).tap();
    const fire = tp.getByTestId('preview-controls').getByRole('button', { name: 'Fogo' });
    await fire.waitFor({ timeout: 15_000 });
    const frame = await tp.getByTestId('preview-frame').boundingBox();
    const shots = tp.getByTestId('preview-stage').locator('[data-nv-name="Tiro"]');
    const before = await shots.count();
    for (let i = 0; i < 3; i++) {
      await fire.tap();
      await tp.waitForTimeout(300);
    }
    const after = await shots.count();
    check(
      !!frame && Math.round(frame.width) === 800 && Math.round(frame.height) === 360,
      '(a) toque: a moldura "Ver como celular" de 800 × 360',
      frame,
    );
    check(after > before, `(a) toque em "Fogo": ${after - before} tiro(s) na tela (antes ${before})`);
    await tp.screenshot({ path: join(outDir, 'a-touch-phone.png') });
    const touchProblems = seenTouch.filter((p) => !p.includes('update/status'));
    summary['touch'] = { before, after, problems: touchProblems };
    check(touchProblems.length === 0, '(a) toque: 0 erro de console/página/HTTP', seenTouch);
    await touch.close();
  }

  // erros do navegador: os esperados (o erro de propósito do script, a falta do "Heli")
  const unexpected = seen.filter((p) => !/boom|não existe neste slide|update\/status/.test(p));
  summary['pageProblems'] = unexpected;
  check(unexpected.length === 0, '0 erro de console/página/HTTP inesperado', unexpected);
} catch (e) {
  problems.push(`roteiro parou: ${(e as Error).stack ?? String(e)}`);
  console.log(`FALHOU roteiro parou: ${(e as Error).message}`);
  if (page) await page.screenshot({ path: join(outDir, 'falha.png') }).catch(() => undefined);
} finally {
  summary['scriptRequests'] = requests.length;
  summary['problems'] = problems;
  writeFileSync(join(outDir, 'L10-dev.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  await editor.close();
  rmSync(root, { recursive: true, force: true });
}
console.log(
  problems.length ? `\n${problems.length} problema(s) — ver ${join(outDir, 'L10-dev.json')}` : '\nL10-dev VERDE',
);
process.exit(problems.length ? 1 : 0);
