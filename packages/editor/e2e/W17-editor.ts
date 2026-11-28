/**
 * W17 — roteiro do CONSERTO do grupo editor no MICROSOFT EDGE, com o BUILD DE PRODUÇÃO e projetos SINTÉTICOS (cópias
 * das fixtures do formato numa pasta temporária — nada dos jogos):
 *
 * - AMIGO-02: Arquivo › Abrir o MESMO projeto continua editável (sem a faixa falsa "aberto em outra aba");
 * - ROB-08: Arquivo › Fechar com o Backstage aberto cai em Abrir (Projetos locais), não na área em branco;
 * - ROB-03: pastas com projeto e nome que não serve / zip extraído com pasta dentro: aviso com o que fazer;
 * - ROB-09: Esc fecha o Backstage;
 * - AMIGO-07: o formulário do Inventário sem itens: o aviso numa linha e OK/Cancelar no tamanho normal;
 * - AMIGO-08: trocar de projeto (A → B → A) sem 404 de imagem do projeto anterior;
 * - ROB-05: abrir e fechar o projeto 6 vezes — os nós do DOM com o projeto fechado não crescem a cada ciclo.
 *
 * Uso: `node packages/editor/e2e/W17-editor.ts` (grava `local/.cache/editor/W17/W17-editor.json` e prints).
 */
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { launchEdge, outDirFor, REPO_ROOT, startEditor, waitOpened, watchProblems } from './support.ts';

const OUT = outDirFor('W17');
const FIX = join(REPO_ROOT, 'packages', 'format', 'fixtures');
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const data: Record<string, unknown> = {};
const check = (ok: boolean, name: string, detail?: unknown): void => {
  const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
  checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 2000) } : {}) });
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d ? ` — ${d.slice(0, 300)}` : ''}`);
};

const root = mkdtempSync(join(tmpdir(), 'vnbobo-w17-editor-'));
const local = join(root, 'local');
mkdirSync(local);
mkdirSync(join(root, 'fixture'));
cpSync(join(FIX, 'logic'), join(local, 'logica'), { recursive: true });
cpSync(join(FIX, 'vn'), join(local, 'vn'), { recursive: true });
cpSync(join(FIX, 'minimal'), join(local, 'Meu Jogo Ação - Cópia'), { recursive: true });
cpSync(join(FIX, 'minimal'), join(local, 'jogo-extraido', 'minimo'), { recursive: true });
// AMIGO-08: um 2º projeto com OUTRA imagem (as fixtures dividem a mesma — o 404 do projeto anterior não aparecia)
{
  const dir = join(local, 'vnb');
  cpSync(join(FIX, 'vn'), dir, { recursive: true });
  const OLD = 'b0bddbff73a4d537';
  const NEW = 'c0ffee00c0ffee00';
  renameSync(join(dir, 'assets', `${OLD}.png`), join(dir, 'assets', `${NEW}.png`));
  const swap = (f: string): void => writeFileSync(f, readFileSync(f, 'utf8').replaceAll(OLD, NEW));
  swap(join(dir, 'project.json'));
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(join(d, e.name));
      else if (e.name.endsWith('.json')) swap(join(d, e.name));
    }
  };
  walk(join(dir, 'chapters'));
  const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { id: string; title: string };
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ ...p, id: 'vnb', title: 'Projeto VN B' }));
}

const st = <T>(page: Page, fn: string): Promise<T> =>
  page.evaluate((f) => {
    const s = (
      window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
    ).__vnboboEditor.store.getState();
    return new Function('s', `return (${f})(s);`)(s) as unknown;
  }, fn) as Promise<T>;

const server = await startEditor({ build: true, server: { roots: { local, fixture: join(root, 'fixture') } } });
const browser = await launchEdge();
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  const problems = watchProblems(page);
  const openFromStart = async (id: string): Promise<void> => {
    await page.getByTestId('backstage-open').click();
    const card = page.getByTestId(`project-local-${id}`);
    await card.waitFor({ timeout: 30_000 });
    await page.evaluate(() => {
      (window as unknown as { __vnboboEditor: { opened: unknown } }).__vnboboEditor.opened = null;
    });
    await card.getByRole('button', { name: 'Abrir' }).first().click();
    const r = await waitOpened(page);
    if (!r.ok) throw new Error(`abrir ${id}: ${JSON.stringify(r.errors)}`);
  };
  const fileMenu = async (): Promise<void> => {
    await page.getByTestId('file-tab').click();
    await page.getByTestId('start-screen').waitFor();
  };

  await page.goto(`${server.base}?project=local/logica`);
  await waitOpened(page);
  await page.waitForTimeout(800);

  // --- AMIGO-02: Arquivo › Abrir o MESMO projeto ------------------------------------------------------------
  await fileMenu();
  await openFromStart('logica');
  await page.waitForTimeout(1500);
  const ro = await st<string | null>(page, '(s) => s.view.ext.io?.readOnly ?? null');
  const banner = await page.getByText(/já está aberto em outra aba/).count();
  check(ro === null && banner === 0, 'AMIGO-02: reabrir o mesmo projeto continua editável', { ro, banner });
  await page.screenshot({ path: join(OUT, 'amigo02-reopen.png') });

  // --- ROB-09: Esc fecha o Backstage ------------------------------------------------------------------------
  await fileMenu();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check((await page.getByTestId('start-screen').count()) === 0, 'ROB-09: Esc fecha o Backstage');
  // (sem o conserto o Backstage continua aberto: o Voltar, para o roteiro seguir — a contraprova no HEAD)
  if (await page.getByTestId('start-screen').count())
    await page.getByRole('button', { name: 'Voltar ao projeto' }).click();

  // --- ROB-08: Fechar → Abrir (não em branco); ROB-03: pastas deixadas de fora ------------------------------
  await fileMenu();
  await page.getByTestId('backstage-close').click();
  await page.getByTestId('start-screen').waitFor();
  await page.waitForTimeout(500);
  const current = await page.getByTestId('backstage-open').getAttribute('aria-current');
  const localTitle = await page.getByText('Projetos locais', { exact: true }).count();
  check(current === 'page' && localTitle > 0, 'ROB-08: depois de Fechar, a tela inicial fica em Abrir', {
    current,
    localTitle,
  });
  await page.screenshot({ path: join(OUT, 'rob08-after-close.png') });
  const ignored = page.getByTestId('ignored-folders');
  await ignored.waitFor({ timeout: 15_000 }).catch(() => undefined);
  const text = (await ignored.count()) ? await ignored.innerText() : '';
  check(
    /Meu Jogo Ação - Cópia/.test(text) && /meu-jogo-acao-copia/.test(text) && /Extrair Tudo/.test(text),
    'ROB-03: as pastas com projeto deixadas de fora dizem o que fazer',
    text,
  );
  await page.screenshot({ path: join(OUT, 'rob03-ignored.png') });

  // --- ROB-05: abrir e fechar 6 vezes -----------------------------------------------------------------------
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const nodes = async (): Promise<number> => {
    await cdp.send('HeapProfiler.collectGarbage');
    await cdp.send('HeapProfiler.collectGarbage');
    const m = (await cdp.send('Performance.getMetrics')) as { metrics: { name: string; value: number }[] };
    return m.metrics.find((x) => x.name === 'Nodes')?.value ?? -1;
  };
  const series: number[] = [];
  for (let i = 0; i < 6; i++) {
    await openFromStart('vn');
    for (let k = 0; k < 3; k++) await page.keyboard.press('PageDown');
    await page.waitForTimeout(400);
    await fileMenu();
    await page.getByTestId('backstage-close').click();
    await page.getByTestId('start-screen').waitFor();
    await page.waitForTimeout(400);
    series.push(await nodes());
  }
  data['rob05Nodes'] = series;
  const growth = (series.at(-1)! - series[1]!) / (series.length - 2);
  check(growth < 60, 'ROB-05: os nós do DOM com o projeto fechado não crescem a cada ciclo', { series, growth });

  // --- AMIGO-08: trocar de projeto sem 404 de imagem do anterior ---------------------------------------------
  await openFromStart('vn');
  await page.waitForTimeout(800);
  const before = problems.length;
  for (const id of ['vnb', 'vn', 'vnb']) {
    await fileMenu();
    await openFromStart(id);
    await page.waitForTimeout(1200);
  }
  const fresh = problems.slice(before).filter((p) => /\/image\//.test(p) || /Failed to load resource/.test(p));
  check(fresh.length === 0, 'AMIGO-08: trocar de projeto (A → B → A, imagens diferentes) sem 404 de imagem', fresh);

  // --- AMIGO-07: o formulário do Inventário sem itens (projeto sem tabela de itens: o formulário nasce vazio) ----
  await fileMenu();
  await openFromStart('vn');
  await page.waitForTimeout(800);
  await page.mouse.move(700, 420);
  await page.getByRole('tab', { name: 'Inserir', exact: true }).click();
  await page.getByRole('button', { name: 'Componentes', exact: true }).click();
  await page.getByRole('menuitem', { name: /^Inventário/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Inventário', exact: true });
  await dialog.waitFor({ timeout: 15_000 });
  const problem = dialog.getByTestId('component-problem');
  const has = await problem.count();
  const pBox = has ? await problem.boundingBox() : null;
  const okBox = await dialog.getByTestId('component-ok').boundingBox();
  data['amigo07'] = { pBox, okBox };
  check(
    !!pBox && pBox.width > 150 && pBox.height < 40 && !!okBox && okBox.height < 50,
    'AMIGO-07: o aviso numa linha e o OK no tamanho normal',
    { pBox, okBox },
  );
  await page.screenshot({ path: join(OUT, 'amigo07-inventory.png') });
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  const other = problems.filter((p) => !/HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/.test(p));
  data['problems'] = other;
  check(other.length === 0, 'sem erro de console/página/HTTP no roteiro', other);
} finally {
  await browser.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
const ok = checks.every((c) => c.ok);
writeFileSync(
  join(OUT, 'W17-editor.json'),
  `${JSON.stringify({ ok, passed: checks.filter((c) => c.ok).length, total: checks.length, checks, data, buildMs: server.buildMs }, null, 2)}\n`,
);
console.log(ok ? 'W17-editor: OK' : 'W17-editor: FALHOU');
process.exit(ok ? 0 : 1);
