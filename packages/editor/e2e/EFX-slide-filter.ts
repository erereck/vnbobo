/**
 * Filtro do Slide no EDITOR (Efeitos Artísticos — docs/EFEITOS_ARTISTICOS.md §2/§3), MICROSOFT EDGE, build de
 * PRODUÇÃO (`vite build` + `vite preview`, porta própria 5951). Projeto SINTÉTICO: cópia da fixture `minimal` numa
 * pasta temporária (raiz `fixture`), com um slide de céu em degradê e formas.
 *
 * - aba Efeitos Artísticos › Filtro do Slide (se a tarefa do editor já pôs os itens): galeria com a miniatura do slide
 *   em cada preset, prévia grande ao passar o mouse SEM sujar o documento, clique = UMA entrada no Desfazer;
 *   Intensidade digitada; Remover Filtro;
 * - Formatar Plano de Fundo › seção "Filtro do Slide" (preset pelo menu, ajuste fino arrastado = uma entrada);
 * - o palco e a miniatura do slide mostram o filtro (`.nv-filter`), a caixa de fala fica fora; Ctrl+Z desfaz;
 * - nenhum erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/EFX-slide-filter.ts [--headed]`. Prints e resumo: `local/.cache/efx/e2e-filtro/`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, preview } from 'vite';
import { editorConfig } from '../vite.config.ts';
import { launchEdge, REPO_ROOT, waitOpened, watchProblems } from './support.ts';

const PORT = 5951;
const OUT = existsSync(join(REPO_ROOT, 'local'))
  ? join(REPO_ROOT, 'local', '.cache', 'efx', 'e2e-filtro')
  : mkdtempSync(join(tmpdir(), 'vnbobo-efx-e2e-'));
mkdirSync(OUT, { recursive: true });

// projeto sintético
const root = mkdtempSync(join(tmpdir(), 'vnbobo-efx-editor-'));
const dir = join(root, 'efxfiltro');
cpSync(join(REPO_ROOT, 'packages/format/fixtures/minimal'), dir, { recursive: true });
{
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'));
  const secPath = join(dir, 'chapters/demo/main.json');
  const sec = JSON.parse(readFileSync(secPath, 'utf8'));
  const box = sec.slides[1].objects[0];
  const ball = (k: number, x: number, y: number, color: string) => ({
    id: `demo.s300/${k}`,
    name: `Bola ${k}`,
    kind: 'shape',
    x,
    y,
    w: 140,
    h: 140,
    geometry: { preset: 'ellipse' },
    fill: { type: 'solid', color },
  });
  sec.slides.push({
    id: 'demo.s300',
    hidden: false,
    background: {
      type: 'gradient',
      kind: 'linear',
      angle: 90,
      stops: [
        { pos: 0, color: '#2B5CB8' },
        { pos: 0.55, color: '#F7B267' },
        { pos: 1, color: '#3E8E41' },
      ],
    },
    advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] },
    objects: [
      ball(2, 80, 60, '#E63946'),
      ball(3, 300, 150, '#FFD166'),
      ball(4, 620, 60, '#06D6A0'),
      ball(5, 760, 200, '#118AB2'),
      { ...box, id: 'demo.s300/9', ui: true },
    ],
  });
  p.chapters[0].sections[0].slides.push('demo.s300');
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(secPath, JSON.stringify(sec));
}

const outDir = mkdtempSync(join(tmpdir(), 'vnbobo-efx-editor-build-'));
const config = {
  ...editorConfig({ server: { roots: { fixture: root } }, outDir }),
  configFile: false as const,
  root: join(REPO_ROOT, 'packages', 'editor'),
  logLevel: 'warn' as const,
};
const t0 = performance.now();
await build(config);
const buildMs = Math.round(performance.now() - t0);
const server = await preview({ ...config, preview: { port: PORT, strictPort: true, host: 'localhost' } });
const browser = await launchEdge({ headed: process.argv.includes('--headed') });
const summary: Record<string, unknown> = { buildMs };
const fails: string[] = [];
const check = (ok: boolean, what: string): void => {
  if (!ok) fails.push(what);
  console.log(`${ok ? 'ok ' : 'FALHOU'} ${what}`);
};

type Hook = {
  store: {
    getState(): {
      doc: { slides: Record<string, { filter?: Record<string, unknown> }> } | null;
      history: { past: readonly { label: string }[] };
      select(s: unknown): void;
      setView(v: unknown): void;
      setViewExt(k: string, v: unknown): void;
      undo(): boolean;
    };
  };
};

try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const problems = watchProblems(page);
  await page.goto(`http://localhost:${PORT}/?project=fixture/efxfiltro&slide=demo.s300`);
  const opened = await waitOpened(page);
  check(opened.ok, 'projeto aberto');
  await page.evaluate(() => {
    const h = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor;
    h.store.getState().select({ slide: 'demo.s300', slides: ['demo.s300'], objects: [] });
  });
  await page.waitForTimeout(600);
  const state = () =>
    page.evaluate(() => {
      const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState();
      return { filter: s.doc?.slides['demo.s300']?.filter ?? null, past: s.history.past.map((e) => e.label) };
    });
  const stageInfo = () =>
    page.evaluate(() => {
      const stage = document.querySelector('[data-testid="slide-canvas"] .nv-slide[data-nv-slide="demo.s300"]');
      const box = stage?.querySelector<HTMLElement>(':scope > .nv-filter');
      const speech = [...(stage?.querySelectorAll<HTMLElement>('.nv-o') ?? [])].find(
        (e) => e.dataset['nvId'] === 'demo.s300/9',
      );
      const thumb = document.querySelector(`[data-thumb="demo.s300"] .nv-filter`);
      return {
        stageFilter: box ? getComputedStyle(box).filter : null,
        speechOutside: !!speech && speech.parentElement === stage,
        thumbFilter: !!thumb,
      };
    });
  await page.screenshot({ path: join(OUT, 'editor-00-sem-filtro.png') });
  const start = await state();
  check(start.filter === null, 'começa sem filtro');

  // --- aba Efeitos Artísticos (se os itens já estão na faixa) ---
  const hasTab = await page.evaluate(() => !!document.querySelector('[data-control="slideFilter.gallery"]'));
  let ribbonTabFound = false;
  await page.evaluate(() =>
    (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store
      .getState()
      .setView({ ribbonTab: 'artisticEffects' }),
  );
  await page.waitForTimeout(300);
  ribbonTabFound = await page.evaluate(() => !!document.querySelector('[data-control="slideFilter.gallery"]'));
  summary['ribbonTab'] = ribbonTabFound || hasTab;
  if (ribbonTabFound) {
    await page.screenshot({ path: join(OUT, 'editor-01-aba.png') });
    await page.click('[data-control="slideFilter.gallery"]');
    await page.waitForSelector('[data-slide-filter-gallery]');
    await page.waitForTimeout(1500); // miniaturas pela fila
    await page.screenshot({ path: join(OUT, 'editor-02-galeria.png') });
    const thumbs = await page.evaluate(() => document.querySelectorAll('[data-slide-filter-gallery] .nv-slide').length);
    check(thumbs >= 15, `galeria com as miniaturas do slide (${thumbs})`);
    await page.hover('[data-slide-filter="night"]');
    await page.waitForTimeout(800);
    const prev = await page.evaluate(() => {
      const p = document.querySelector('[data-slide-filter-preview]');
      return { which: p?.getAttribute('data-slide-filter-preview'), filter: !!p?.querySelector('.nv-filter') };
    });
    check(prev.which === 'night' && prev.filter, 'prévia grande ao passar o mouse (Noite)');
    const mid = await state();
    check(mid.filter === null && mid.past.length === start.past.length, 'prévia não suja o documento nem o Desfazer');
    await page.screenshot({ path: join(OUT, 'editor-03-previa-noite.png') });
    await page.click('[data-slide-filter="night"]');
    await page.waitForTimeout(800);
    const after = await state();
    check(JSON.stringify(after.filter) === '{"preset":"night"}', 'clique grava o preset');
    check(after.past.length === start.past.length + 1, 'UMA entrada no Desfazer');
    const st = await stageInfo();
    check(!!st.stageFilter && st.stageFilter.startsWith('brightness(0.68)'), `palco filtrado (${st.stageFilter})`);
    check(st.speechOutside, 'caixa de fala (ui) fora do filtro no palco');
    check(st.thumbFilter, 'miniatura da faixa com o filtro');
    await page.screenshot({ path: join(OUT, 'editor-04-noite.png') });
    // Intensidade digitada
    const input = page.locator('[data-field="slideFilter.intensity"]').first();
    await input.fill('50');
    await input.press('Enter');
    await page.waitForTimeout(400);
    const half = await state();
    check(half.filter?.['intensity'] === 0.5, 'Intensidade 50 %');
    await page.screenshot({ path: join(OUT, 'editor-05-intensidade-50.png') });
    // Ctrl+Z (fora do campo — dentro dele o Ctrl+Z é do texto, como no Office) volta a 100 %
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(300);
    check(JSON.stringify((await state()).filter) === '{"preset":"night"}', 'Ctrl+Z desfaz a intensidade');
  }

  // --- Formatar Plano de Fundo › Filtro do Slide ---
  await page.evaluate(() => {
    const s = (window as unknown as { __vnboboEditor: Hook }).__vnboboEditor.store.getState();
    s.setViewExt('format', { mode: 'background', tab: 'fill' });
    s.setView({ taskPane: 'format' });
  });
  await page.waitForSelector('[data-slide-filter-section]', { timeout: 15_000 });
  await page.locator('[data-slide-filter-section]').scrollIntoViewIfNeeded();
  await page.click('[data-field="slideFilter.preset"]');
  await page.click('[role="option"]:has-text("Filme Antigo")');
  await page.waitForTimeout(600);
  const film = await state();
  check(film.filter?.['preset'] === 'old-film', 'painel: preset Filme Antigo');
  const before = film.past.length;
  // arrasta o Brilho (uma entrada por gesto)
  const slider = page
    .locator('[data-field="slideFilter.brightness"] input, input[data-field="slideFilter.brightness"]')
    .first();
  const box = await slider.boundingBox();
  if (box) {
    await page.mouse.move(box.x + box.width * 0.33, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width * (0.33 + i * 0.02), box.y + box.height / 2);
    await page.mouse.up();
    await page.waitForTimeout(400);
  }
  const dragged = await state();
  check(
    typeof dragged.filter?.['brightness'] === 'number',
    `painel: Brilho arrastado (${dragged.filter?.['brightness']})`,
  );
  check(dragged.past.length === before + 1, `arrastar = UMA entrada (${dragged.past.length - before})`);
  await page.screenshot({ path: join(OUT, 'editor-06-painel-filme-antigo.png') });
  await page.locator('[data-slide-filter-section]').screenshot({ path: join(OUT, 'editor-07-secao-painel.png') });
  const overflow = await page.evaluate(() => {
    const e = document.querySelector('[data-slide-filter-section]') as HTMLElement;
    const p = e.closest('[class]')?.parentElement as HTMLElement;
    return { section: e.scrollWidth - e.clientWidth, pane: p ? p.scrollWidth - p.clientWidth : 0 };
  });
  check(overflow.section <= 1, 'seção do painel sem estouro horizontal (' + JSON.stringify(overflow) + ')');
  // Remover Filtro
  await page.click('[data-field="slideFilter.reset"]');
  await page.waitForTimeout(400);
  check((await state()).filter === null, 'Remover Filtro');
  check((await stageInfo()).stageFilter === null, 'palco sem filtro depois de Remover');
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(400);
  check((await state()).filter?.['preset'] === 'old-film', 'Ctrl+Z traz o filtro de volta');
  summary['problems'] = problems.filter((p) => !/favicon/.test(p));
  check(
    !(summary['problems'] as string[]).length,
    `sem erros de console/página/HTTP (${(summary['problems'] as string[]).join(' | ')})`,
  );
  await page.close();
} catch (e) {
  fails.push(`exceção: ${(e as Error).message}`);
  console.error(e);
} finally {
  summary['fails'] = fails;
  writeFileSync(join(OUT, 'editor-summary.json'), JSON.stringify(summary, null, 2));
  await browser.close();
  await server.close();
  rmSync(outDir, { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
}
console.log(fails.length ? `\n${fails.length} FALHA(S)` : '\nTUDO OK');
process.exit(fails.length ? 1 : 0);
