/**
 * Fumaça do ESQUELETO DA F6 do editor (PLANO_F6 L01 (d), (h) e a proteção do HUD) no MICROSOFT EDGE instalado, BUILD
 * DE PRODUÇÃO (`e2e/support.ts`), sobre um projeto SINTÉTICO (a fixture `minimal` copiada para uma pasta temporária,
 * com um grupo marcado como componente e um HUD de capítulo — nada dos jogos):
 *
 * - TODAS as abas da faixa — inclusive Desenvolvedor (ligada pelo store) e a contextual Componente (selecionando o
 *   componente) — a 1280 × 650 e a 1366 × 768: nenhuma rola e nenhum grupo recolhe (a linha de base do 18/10 era
 *   "nenhum grupo recolhido" em todas);
 * - os itens novos aparecem pelos RÓTULOS visíveis (regra 13): Dados, Regras do Slide…, HUD do Capítulo…, Regras do
 *   Capítulo…, Componentes, Mapa do Jogo, Editor de Scripts, Mostrar na sequência só quando…, Ocultar o HUD…;
 * - Pesquisar comandos: "placar", "mochila", "fluxograma" e "VBA" acham o comando planejado entre os 3 primeiros;
 * - Excluir o slide do HUD pela faixa pergunta "Excluir o HUD do capítulo?" (Cancelar não muda nada); Ctrl+X REAL
 *   na miniatura do HUD não recorta (a dica na barra); Excluir e Redirecionar… faz a MESMA pergunta e confirmar
 *   exclui (Ctrl+Z devolve); a Pesquisar com a guia Desenvolvedor desligada põe Componentes antes ("código");
 * - 0 texto interno ("tarefa L0x", "PLANO_F6"…) no JS e na tela; 0 erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/L01-skeleton.ts [--headed]` — resumo e prints em `local/.cache/editor/L01/`.
 */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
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
const outDir = outDirFor('L01');
/** O que o build do usuário não pode ter (`INTERNAL_TEXT` já pega os números/documentos da F5–F7). */
const INTERNAL = INTERNAL_TEXT;

// --- projeto sintético -------------------------------------------------------------------------------------
const root = mkdtempSync(join(tmpdir(), 'vnbobo-l01-e2e-'));
const dir = join(root, 'f6demo');
cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), dir, { recursive: true });
{
  const pj = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Record<string, unknown> & {
    id: string;
    chapters: { hud?: { slide: string } }[];
  };
  pj.id = 'f6demo';
  // o slide oculto da fixture vira o HUD do capítulo (só para a proteção; o arquivo não é gravado pelo editor)
  pj.chapters[0]!.hud = { slide: 'demo.s258' };
  writeFileSync(join(dir, 'project.json'), JSON.stringify(pj, null, 2));
  const secPath = join(dir, 'chapters', 'demo', 'main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8')) as {
    slides: { id: string; objects: Record<string, unknown>[] }[];
  };
  const s0 = sec.slides[0]!;
  const kids = s0.objects.map((o, i) => ({ ...o, component: { type: 'meter', version: 1, part: `p${i}` } }));
  s0.objects = [
    {
      id: 'demo.s256/900',
      kind: 'group',
      name: 'Contador (componente)',
      x: 0,
      y: 0,
      w: 960,
      h: 540,
      children: kids,
      component: { type: 'meter', version: 1 },
    },
  ];
  writeFileSync(secPath, JSON.stringify(sec, null, 2));
}

const editor = await startEditor({
  build: true,
  server: { roots: { local: root } },
});
const browser = await launchEdge({ headed: args.includes('--headed'), args: FOREGROUND_ARGS });
const summary: Record<string, unknown> = { mode: editor.mode, buildMs: Math.round(editor.buildMs ?? 0) };
let problems: string[] = [];

type Tabs = Record<string, { scroll: number; client: number; collapsed: string[] }>;

/** Cada aba VISÍVEL da faixa: largura, rolagem e grupos recolhidos. */
async function ribbonAt(page: Page, width: number, height: number): Promise<Tabs> {
  await page.setViewportSize({ width, height });
  await page.waitForTimeout(400);
  const out: Tabs = {};
  const tabs = page.locator('[data-testid="ribbon"] [role="tab"]');
  for (let i = 0; i < (await tabs.count()); i++) {
    const text = (await tabs.nth(i).textContent()) ?? '';
    const half = text.slice(0, text.length / 2);
    const tab = half + half === text ? half : text;
    await tabs.nth(i).click();
    await page.waitForTimeout(250);
    out[tab] = await page.evaluate(() => {
      const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement;
      return {
        scroll: body.scrollWidth,
        client: body.clientWidth,
        collapsed: [...body.querySelectorAll<HTMLElement>(':scope > [data-collapsed="true"]')].map(
          (g) => g.dataset['group'] ?? '?',
        ),
      };
    });
  }
  return out;
}

type Store = { getState(): Record<string, (...a: unknown[]) => unknown> & { view: { developer: boolean } } };
const store = (page: Page, fn: string, arg: unknown): Promise<unknown> =>
  page.evaluate(
    ([f, a]) => {
      const s = (window as unknown as { __vnboboEditor: { store: Store } }).__vnboboEditor.store.getState();
      return (s[f as string] as (x: unknown) => unknown)(a);
    },
    [fn, arg] as const,
  );

try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  problems = watchProblems(page);
  const leaks = editor.outDir ? scanBuild(editor.outDir) : [];
  summary['buildInternalText'] = leaks;
  for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);

  await page.goto(`${editor.base}?project=local/f6demo`);
  const opened = await waitOpened(page);
  summary['opened'] = { ok: opened.ok, errors: opened.errors };
  if (!opened.ok) problems.push(`abertura: ${opened.errors.join('; ')}`);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });

  // Desenvolvedor ligada (Arquivo › Opções / Exibir › Guia Desenvolvedor) e o componente selecionado
  await store(page, 'setView', { developer: true });
  await store(page, 'select', { slide: 'demo.s256', slides: ['demo.s256'], objects: ['demo.s256/900'] });
  await page.waitForTimeout(500);

  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    const ribbon = await ribbonAt(page, w, h);
    summary[`ribbon${w}`] = ribbon;
    for (const need of ['Jogo', 'Exibir', 'Desenvolvedor', 'Componente', 'Inserir', 'Design', 'Apresentação de Slides'])
      if (!ribbon[need]) problems.push(`a ${w} px não achei a aba ${need}`);
    for (const [tab, o] of Object.entries(ribbon)) {
      if (o.scroll > o.client + 1) problems.push(`a aba ${tab} transborda a ${w} px (${o.scroll} > ${o.client})`);
      if (o.collapsed.length) problems.push(`a ${w} px a aba ${tab} recolheu ${o.collapsed.join(', ')}`);
    }
    await page.screenshot({ path: join(outDir, `ribbon-${w}.png`) });
  }
  await page.setViewportSize({ width: 1600, height: 900 });

  // os itens novos pelos RÓTULOS visíveis (planejados: desabilitados, com "em breve" na dica)
  const labels: Record<string, string[]> = {
    Jogo: ['Dados', 'Regras do Slide…', 'HUD do Capítulo (placar, vida, mochila)…', 'Regras do Capítulo…'],
    Inserir: ['Componentes'],
    Exibir: ['Mapa do Jogo'],
    Desenvolvedor: ['Editor de Scripts', 'Novo Script', 'Console'],
    'Apresentação de Slides': ['Mostrar na sequência só quando…'],
    Design: ['Ocultar o HUD do capítulo'],
    Componente: ['Editar Componente…', 'Converter em Formas'],
  };
  const found: Record<string, string[]> = {};
  for (const [tab, names] of Object.entries(labels)) {
    await page.getByRole('tab', { name: tab, exact: true }).click();
    await page.waitForTimeout(250);
    found[tab] = [];
    for (const name of names) {
      const n = await page
        .locator('[data-testid="ribbon"] [role="toolbar"]')
        .getByRole('button', { name, exact: false })
        .count();
      if (n) found[tab]!.push(name);
      else problems.push(`aba ${tab}: não achei o botão "${name}"`);
    }
  }
  summary['newItems'] = found;

  // Pesquisar comandos com as palavras do usuário (PLANO_F6 §1.2)
  const searches: Record<string, string[]> = {};
  const want: Record<string, string> = {
    placar: 'HUD do Capítulo (placar, vida, mochila)…',
    mochila: 'Componentes',
    fluxograma: 'Mapa do Jogo',
    VBA: 'Editor de Scripts',
  };
  for (const [q, label] of Object.entries(want)) {
    const box = page.getByRole('combobox', { name: 'Pesquisar comandos' });
    await box.click();
    await box.fill(q);
    await page.waitForTimeout(300);
    const options = await page
      .getByRole('listbox', { name: 'Resultados da pesquisa' })
      .getByRole('option')
      .allTextContents();
    searches[q] = options.slice(0, 3);
    if (!options.slice(0, 3).some((t) => t.includes(label)))
      problems.push(`"${q}" não achou "${label}" entre os 3: ${options.slice(0, 3)}`);
    await page.keyboard.press('Escape');
  }
  summary['search'] = searches;

  // proteção do HUD: Excluir Slide no slide do HUD pergunta antes; Cancelar não muda nada
  await store(page, 'select', { slide: 'demo.s258', slides: ['demo.s258'], objects: [] });
  await store(page, 'setView', { focus: 'slides' });
  await page.getByRole('tab', { name: 'Página Inicial', exact: true }).click();
  await page.locator('[data-testid="ribbon"] [role="toolbar"]').getByRole('button', { name: 'Excluir Slide' }).click();
  const dialog = page.getByRole('dialog', { name: 'Excluir o HUD do capítulo' });
  await dialog.waitFor({ timeout: 10_000 });
  summary['hudDeleteAsks'] = await dialog.textContent();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();
  const stillHud = await page.evaluate(() => {
    const s = (
      window as unknown as { __vnboboEditor: { store: Store } }
    ).__vnboboEditor.store.getState() as unknown as {
      doc: { project: { chapters: { hud?: { slide: string } }[] }; slides: Record<string, unknown> };
    };
    return !!s.doc.slides['demo.s258'] && s.doc.project.chapters[0]!.hud?.slide === 'demo.s258';
  });
  summary['hudKeptOnCancel'] = stillHud;
  if (!stillHud) problems.push('Cancelar na pergunta do HUD mudou o documento');
  // Duplicar Slide desabilitado no slide do HUD (com a dica)
  const dup = page.locator('[data-testid="ribbon"] [role="toolbar"]').getByRole('button', { name: 'Duplicar Slide' });
  summary['hudDuplicateDisabled'] =
    (await dup.getAttribute('disabled')) !== null || (await dup.getAttribute('aria-disabled')) === 'true';
  if (!summary['hudDuplicateDisabled']) problems.push('Duplicar Slide habilitado no slide do HUD');

  // (verificador da L01) Ctrl+X REAL na miniatura do HUD: o evento nativo `cut` não recorta — a dica na barra
  type DocState = { slides: string[]; hud: string | null; msg: string | undefined };
  const docState = (): Promise<DocState> =>
    page.evaluate(() => {
      const s = (
        window as unknown as { __vnboboEditor: { store: Store } }
      ).__vnboboEditor.store.getState() as unknown as {
        doc: { project: { chapters: { hud?: { slide: string }; sections: { slides: string[] }[] }[] } };
        messages: { text: string }[];
      };
      const c = s.doc.project.chapters[0]!;
      return { slides: c.sections.flatMap((x) => x.slides), hud: c.hud?.slide ?? null, msg: s.messages.at(-1)?.text };
    });
  const initial = await docState();
  const hudThumb = page.locator('[data-testid="thumbnails"] [data-slide="demo.s258"]').first();
  await hudThumb.click();
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+x');
  await page.waitForTimeout(400);
  const afterCut = await docState();
  summary['hudCtrlX'] = afterCut;
  if (JSON.stringify(afterCut.slides) !== JSON.stringify(initial.slides) || afterCut.hud !== 'demo.s258')
    problems.push(`Ctrl+X recortou o slide do HUD: ${JSON.stringify(afterCut)}`);
  if (!afterCut.msg?.startsWith('Este slide é o HUD do capítulo'))
    problems.push(`Ctrl+X no HUD sem a dica: ${afterCut.msg ?? '(nada)'}`);

  // Excluir e Redirecionar… (menu de contexto) no HUD: a MESMA pergunta; confirmar exclui e limpa o HUD
  await hudThumb.click({ button: 'right' });
  await page.getByRole('menuitem', { name: /Excluir e Redirecionar/ }).click();
  const redirect = page.getByRole('dialog').first();
  await redirect.waitFor({ timeout: 10_000 });
  await redirect.getByText('Slide 2', { exact: true }).first().click();
  await redirect
    .getByRole('button', { name: /^Excluir/ })
    .first()
    .click();
  const hudAsk = page.getByRole('dialog', { name: 'Excluir o HUD do capítulo' });
  const asked = await hudAsk
    .waitFor({ timeout: 10_000 })
    .then(() => true)
    .catch(() => false);
  summary['hudRedirectAsks'] = asked;
  if (!asked) problems.push('Excluir e Redirecionar… excluiu o HUD sem perguntar');
  else {
    summary['hudRedirectText'] = await hudAsk.textContent();
    await hudAsk.getByRole('button', { name: 'Excluir o HUD' }).click();
    await page.waitForTimeout(400);
    const gone = await docState();
    summary['hudRedirectDone'] = gone;
    if (gone.hud !== null || gone.slides.includes('demo.s258'))
      problems.push(`confirmar a pergunta do HUD não excluiu: ${JSON.stringify(gone)}`);
    await store(page, 'undo', undefined);
    await page.waitForTimeout(300);
    const back = await docState();
    if (back.hud !== 'demo.s258' || JSON.stringify(back.slides) !== JSON.stringify(initial.slides))
      problems.push(`Ctrl+Z não devolveu o HUD: ${JSON.stringify(back)}`);
  }

  // Pesquisar com a guia Desenvolvedor DESLIGADA: "código" leva primeiro aos Componentes (não a uma guia escondida)
  await store(page, 'setView', { developer: false });
  {
    const box = page.getByRole('combobox', { name: 'Pesquisar comandos' });
    await box.click();
    await box.fill('código');
    await page.waitForTimeout(300);
    const options = await page
      .getByRole('listbox', { name: 'Resultados da pesquisa' })
      .getByRole('option')
      .allTextContents();
    summary['searchDevOff'] = options.slice(0, 3);
    if (!options[0]?.includes('Componentes'))
      problems.push(`"código" com a guia Desenvolvedor desligada: ${options.slice(0, 3)}`);
    await page.keyboard.press('Escape');
  }

  // texto interno na tela do build
  const rendered = await page.evaluate((source) => {
    const re = new RegExp(source);
    const out: string[] = [];
    if (re.test(document.body.innerText)) out.push('texto da tela');
    for (const el of document.querySelectorAll<HTMLElement>('[title], [aria-label], [aria-description]'))
      for (const a of ['title', 'aria-label', 'aria-description']) {
        const v = el.getAttribute(a);
        if (v && re.test(v)) out.push(`${a}: ${v}`);
      }
    return out;
  }, INTERNAL.source);
  summary['renderedInternalText'] = rendered;
  for (const l of rendered) problems.push(`texto interno na tela do build: ${l}`);
  await page.screenshot({ path: join(outDir, 'final.png') });
} finally {
  summary['problems'] = problems;
  writeFileSync(join(outDir, 'L01-skeleton.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  await editor.close();
  rmSync(root, { recursive: true, force: true });
}
console.log(JSON.stringify({ problems, search: summary['search'], newItems: summary['newItems'] }, null, 2));
process.exit(problems.length ? 1 : 0);
