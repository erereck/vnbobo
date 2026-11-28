/**
 * Fumaça do editor no MICROSOFT EDGE instalado (`e2e/support.ts`). Sobe o BUILD DE PRODUÇÃO do
 * editor (`vite build` + `vite preview`; `--dev` = servidor de desenvolvimento) numa porta livre,
 * com uma CÓPIA do projeto (os JSON; as imagens vêm do original), abre
 * `?project=<raiz/id>&chapter=<capítulo>`, espera a abertura, confere palco e miniaturas, faz
 * Ctrl+D / Ctrl+Z na faixa de miniaturas (tempos medidos DENTRO da página), confere que
 * F5/Ctrl+R/Ctrl+S não chegam ao navegador e que o aviso de saída está armado, navega até um slide
 * com conteúdo, mede a faixa a 1280 × 650 e 1366 × 768 (Página Inicial com Área de Transferência,
 * Slides, Fonte e Parágrafo abertos), procura texto interno ("tarefa E0x") no JS e na tela do build
 * e tira prints. Falha com erro de console, de página ou HTTP.
 *
 * Uso: `npm run e2e -w @vnbobo/editor` (padrão: local/subteste no ep3; sem `local/`, a fixture)
 *      `node packages/editor/e2e/smoke.ts --project fixture/minimal [--headed] [--dev]`
 *
 * Prints e o resumo em JSON: `local/.cache/editor/smoke/` (privado) ou a pasta temporária.
 */
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import {
  copyLocalProject,
  INTERNAL_TEXT,
  launchEdge,
  measureInPage,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const hasLocal = existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'));
const project = arg('project') ?? (hasLocal ? 'local/subteste' : 'fixture/minimal');
const chapter = arg('chapter') ?? (project === 'local/subteste' ? 'ep3' : undefined);
const dev = args.includes('--dev');
const outDir = outDirFor(dev ? 'smoke-dev' : 'smoke');

interface Hook {
  store: { getState(): Record<string, unknown> };
}
type SlimState = {
  doc: {
    project: { chapters: { id: string; start: string; sections: { slides: string[] }[] }[] };
    slides: Record<string, { objects: unknown[] }>;
  };
  selection: { slide: string };
};

/** Grupos que a Página Inicial NÃO pode recolher num notebook comum (o que se usa ao escrever falas). */
const HOME_KEEP_OPEN = ['clipboard', 'slides', 'font', 'paragraph'];

const copy = project.startsWith('local/') ? copyLocalProject(project.slice('local/'.length)) : null;
const editor = await startEditor({ build: !dev, ...(copy ? { server: copy.server } : {}) });
const url = `${editor.base}?project=${project}${chapter ? `&chapter=${chapter}` : ''}`;
const browser = await launchEdge({ headed: args.includes('--headed') });
const summary: Record<string, unknown> = {
  url,
  project,
  chapter,
  mode: editor.mode,
  buildMs: editor.buildMs ? Math.round(editor.buildMs) : undefined,
};
let problems: string[] = [];

/** Para cada aba: largura, rolagem e grupos recolhidos (IDs). */
async function ribbonAt(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  const out: Record<string, { scroll: number; client: number; collapsed: string[] }> = {};
  // só as abas da FAIXA (a área de baixo também tem abas: Anotações, Fala)
  const tabs = page.locator('[data-testid="ribbon"] [role="tab"]');
  for (let i = 0; i < (await tabs.count()); i++) {
    // o Fluent repete o rótulo num <span> invisível (espaço reservado para o negrito)
    const text = (await tabs.nth(i).textContent()) ?? '';
    const half = text.slice(0, text.length / 2);
    const tab = half + half === text ? half : text;
    await tabs.nth(i).click();
    await page.waitForTimeout(200);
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
  await tabs.first().click();
  await page.waitForTimeout(300);
  return out;
}

let failPage: Page | null = null;
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  failPage = page;
  problems = watchProblems(page); // a lista cresce enquanto a página vive (mesma referência)
  if (editor.outDir) {
    const leaks = scanBuild(editor.outDir);
    summary['buildInternalText'] = leaks;
    for (const l of leaks) problems.push(`texto interno no JS do build: ${l}`);
  }
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  summary['firstSlideMs'] = Date.now() - t0;
  const opened = await waitOpened(page);
  summary['openedMs'] = Date.now() - t0;
  const state = await page.evaluate(() => {
    const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as unknown as SlimState;
    const canvasSlide = (document.querySelector('[data-testid="slide-canvas"] .nv-slide') as HTMLElement | null)
      ?.dataset['nvSlide'];
    return {
      slides: s.doc.project.chapters.reduce((n, c) => n + c.sections.reduce((k, x) => k + x.slides.length, 0), 0),
      selected: s.selection.slide,
      canvasSlide,
      chapterStarts: Object.fromEntries(s.doc.project.chapters.map((c) => [c.id, c.start])),
      thumbnailsMounted: document.querySelectorAll('[data-testid="thumbnails"] [role="option"]').length,
      thumbnailsRendered: document.querySelectorAll('[data-testid="thumbnails"] .nv-slide').length,
      title: document.title,
    };
  });
  Object.assign(summary, { opened }, state);
  if (!opened.ok) problems.push(`abertura com erros: ${JSON.stringify(opened.errors)}`);
  if (state.canvasSlide !== state.selected)
    problems.push(`palco mostra ${state.canvasSlide}, seleção ${state.selected}`);
  if (chapter && state.selected !== state.chapterStarts[chapter])
    problems.push(`esperava o início do ${chapter} (${state.chapterStarts[chapter]}), veio ${state.selected}`);
  await page.waitForTimeout(1500); // miniaturas da tela (fila com orçamento por quadro)
  await page.screenshot({ path: join(outDir, 'open.png') });

  // Ctrl+D e Ctrl+Z com o foco na faixa de miniaturas (tempos medidos dentro da página)
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  const count = (): Promise<number> =>
    page.evaluate(() => {
      const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as unknown as SlimState;
      return s.doc.project.chapters.reduce((n, c) => n + c.sections.reduce((k, x) => k + x.slides.length, 0), 0);
    });
  const before = await count();
  summary['duplicate'] = await measureInPage(page, 'Control+d');
  if ((await count()) !== before + 1) problems.push('Ctrl+D não duplicou o slide');
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(outDir, 'duplicated.png') });
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const after = await count();
  if (after !== before) problems.push(`Ctrl+Z não desfez (antes ${before}, depois ${after})`);
  summary['undoOk'] = after === before;

  // teclas do PowerPoint que no navegador recarregam/salvam/imprimem: o editor segura
  const prevented = await page.evaluate(() => {
    const out: Record<string, boolean> = {};
    const keys: [string, KeyboardEventInit][] = [
      ['F5', { key: 'F5' }],
      ['Shift+F5', { key: 'F5', shiftKey: true }],
      ['Ctrl+R', { key: 'r', ctrlKey: true }],
      ['Ctrl+S', { key: 's', ctrlKey: true }],
      ['Ctrl+B', { key: 'b', ctrlKey: true }],
      ['Ctrl+P', { key: 'p', ctrlKey: true }],
      ['F12', { key: 'F12' }],
      ['Alt+ArrowLeft', { key: 'ArrowLeft', altKey: true }],
    ];
    for (const [name, init] of keys) {
      const e = new KeyboardEvent('keydown', { ...init, bubbles: true, cancelable: true });
      document.body.dispatchEvent(e);
      out[name] = e.defaultPrevented;
    }
    return out;
  });
  summary['prevented'] = prevented;
  for (const [k, v] of Object.entries(prevented)) if (!v) problems.push(`a tecla ${k} chegou ao navegador`);

  // o F5 sintético ABRE a prévia (e o F12, o Salvar como — W6, pedidos 1 do E03, 5 do E08 e 2 do E12): fecha tudo
  // com Esc, como a pessoa faria, antes de seguir (senão o PageDown vai para a prévia e o palco não muda)
  const openWindows = (): Promise<{ preview: unknown; modals: readonly string[] }> =>
    page.evaluate(() => {
      const v = (
        (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as unknown as {
          view: { preview: unknown; modals: readonly string[] };
        }
      ).view;
      return { preview: v.preview, modals: v.modals };
    });
  const opened0 = await openWindows();
  let escapes = 0;
  for (let i = 0; i < 6; i++) {
    const w = await openWindows();
    if (!w.preview && !w.modals.length) break;
    await page.keyboard.press('Escape');
    escapes++;
    await page.waitForTimeout(400);
  }
  const left = await openWindows();
  summary['afterReservedKeys'] = {
    opened: { preview: opened0.preview ?? null, modals: opened0.modals },
    escapes,
    closed: !left.preview && !left.modals.length,
  };
  if (left.preview || left.modals.length)
    problems.push(`depois das teclas seguradas ficou aberto: ${JSON.stringify(left)} (${escapes} Esc)`);
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');

  // um slide com conteúdo de verdade (o 1º do capítulo com 5+ objetos) — PageDown até ele
  const target = await page.evaluate((ch) => {
    const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState() as unknown as SlimState;
    const c = s.doc.project.chapters.find((x) => x.id === ch) ?? s.doc.project.chapters[0];
    const ids = c ? c.sections.flatMap((x) => x.slides) : [];
    const from = ids.indexOf(s.selection.slide);
    const i = ids.findIndex((id, k) => k > from && (s.doc.slides[id]?.objects.length ?? 0) >= 5);
    return { id: ids[i] ?? null, steps: i - from };
  }, chapter ?? '');
  if (target.id) {
    for (let k = 0; k < target.steps - 1; k++) await page.keyboard.press('PageDown');
    summary['navigate'] = await measureInPage(page, 'PageDown');
    await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${target.id}"]`, {
      timeout: 30_000,
    });
    summary['contentSlide'] = target.id;
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(outDir, 'content.png') });
  }

  // faixa adaptativa: a 1280 × 650 (laptop 1366 × 768 sem a moldura do navegador) e a 1366 × 768
  // nenhuma aba rola; a Página Inicial mantém Área de Transferência, Slides, Fonte e Parágrafo
  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    const ribbon = await ribbonAt(page, w, h);
    summary[`ribbon${w}`] = ribbon;
    for (const [tab, o] of Object.entries(ribbon)) {
      if (o.scroll > o.client + 1) problems.push(`a aba ${tab} transborda a ${w} px (${o.scroll} > ${o.client})`);
    }
    const home = ribbon['Página Inicial'];
    const closed = home ? home.collapsed.filter((g) => HOME_KEEP_OPEN.includes(g)) : [];
    if (closed.length) problems.push(`a ${w} px a Página Inicial recolheu ${closed.join(', ')}`);
    await page.screenshot({ path: join(outDir, `ribbon-${w}.png`) });
  }
  await page.setViewportSize({ width: 1600, height: 900 });

  // build do usuário: nada de número de tarefa/caminho de documento no texto da tela nem nas dicas
  if (editor.mode === 'build') {
    const leaks = await page.evaluate((source) => {
      const re = new RegExp(source);
      const out: string[] = [];
      if (re.test(document.body.innerText)) out.push('texto da tela');
      for (const el of document.querySelectorAll<HTMLElement>('[title], [aria-label], [aria-description]')) {
        for (const a of ['title', 'aria-label', 'aria-description']) {
          const v = el.getAttribute(a);
          if (v && re.test(v)) out.push(`${a}: ${v}`);
        }
      }
      return out;
    }, INTERNAL_TEXT.source);
    summary['renderedInternalText'] = leaks;
    for (const l of leaks) problems.push(`texto interno na tela do build: ${l}`);
  }

  // aviso de saída armado depois de uma edição (Ctrl+M)
  // (a faixa de miniaturas tem de continuar mostrando o slide ativo depois de a janela mudar de tamanho — achado
  // do E14: a 1600 → 1280 px ele sumia da faixa e este clique esperava 30 s)
  await page.click('[data-testid="thumbnails"] [role="option"][aria-selected="true"]');
  await page.keyboard.press('Control+m');
  summary['beforeUnloadArmed'] = await page.evaluate(() => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  });
  if (!summary['beforeUnloadArmed']) problems.push('o aviso de saída não está armado com alteração não gravada');
} catch (e) {
  // falha no meio: o print da tela e o erro entram no resumo (antes, só o erro do Playwright no terminal)
  problems.push(`erro: ${(e as Error).message.split('\n')[0] ?? String(e)}`);
  summary['error'] = (e as Error).stack ?? String(e);
  await failPage?.screenshot({ path: join(outDir, 'failure.png') }).catch(() => undefined);
} finally {
  await browser.close();
  await editor.close();
  copy?.cleanup();
}
summary['problems'] = problems;
writeFileSync(join(outDir, 'smoke.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (problems.length) {
  console.error(`\nFUMAÇA FALHOU (${problems.length} problema(s)).`);
  process.exit(1);
}
console.log(`\nFumaça OK (${editor.mode}). Prints em ${outDir}`);
