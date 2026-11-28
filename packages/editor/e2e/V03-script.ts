/**
 * Cenário da V03 — MODO ROTEIRO (docs/PLANO_F5.md V03) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO:
 *
 * A. **Critério (a)**: colar ≥ 30 linhas SINTÉTICAS de CADA fonte da tabela (o corpo de `test/script-corpus.ts`:
 *    roteiro, WhatsApp Android/iPhone/Web com mensagens de várias linhas e linhas de sistema, travessão, expressão,
 *    Word e Docs em HTML, 3 sem nome — 200+ no total, 3 personagens, ~10 % com outra grafia) com a ÁREA DE
 *    TRANSFERÊNCIA de verdade (Ctrl+V; o HTML pelo `ClipboardItem`) numa linha em edição → a janela → "Colar N
 *    falas": falas VINCULADAS, 1 entrada de desfazer por colagem, 0 linha perdida, 0 linha de sistema importada,
 *    100 % dos falantes certos (contados contra a resposta do corpo) — e o tempo do clique em "Colar" até o documento
 *    e o quadro seguinte (dentro da página); uma colagem de 210 falas de uma vez ≤ 2 s.
 * B. Enter numa linha = Nova Fala com o cursor na linha nova; ↑ volta; Esc sai; o Modo Roteiro fecha pela faixa.
 * C. **Critério (f)** (cópia do JANTAR, `skipIf` sem `local/`): o Modo Roteiro lista as ~800 falas da Fala v0 com os
 *    nomes das etiquetas (contadas na tela) e o tempo para abrir.
 * D. **"Concluir migração antes"** (PLANO_F5 regra 8): no JANTAR importado ("em migração"), Enter numa fala → a
 *    janela explica; "Concluir migração e criar a fala" grava o `editor.json` (owned) e cria a fala VINCULADA (a Fala v0
 *    irmã); antes disso nenhum slide novo.
 * H. 0 erros de console/HTTP.
 *
 * Uso: `node packages/editor/e2e/V03-script.ts [--headed]`. Saída: `local/.cache/editor/V03/V03-script.json`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import { serializeDocument, type Project, type SectionFile } from '@vnbobo/format';
import { novelaVisualVn } from '../templates/projects.ts';
import {
  bigScript,
  CORPUS_CHARACTERS,
  scriptCorpus,
  type CorpusSample,
  type ExpectedLine,
} from '../test/script-corpus.ts';
import { machineLoad, Report, st, waitSaved, type Json } from './E14-lib.ts';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  startEditor,
  waitOpened,
  watchProblems,
  type ProjectCopy,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const OUT = outDirFor('V03');
const report = new Report('V03-script');
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;
const PASTE_GOAL_MS = 2000;
const HAS_JANTAR = existsSync(join(REPO_ROOT, 'local', 'projects', 'jantar', 'project.json'));

/** O "Novela visual" da camada de VN com os 3 personagens do corpo (Ana, Beto, Cláudia). */
function writeRoteiro(root: string, id: string): void {
  const { project, sections } = novelaVisualVn();
  const p: Project = {
    ...project,
    id,
    title: 'Roteiro (sintético da V03)',
    characters: CORPUS_CHARACTERS.map((c) => ({ ...c })),
  };
  const dir = join(root, id);
  for (const c of p.chapters)
    for (const s of c.sections) {
      const file = join(dir, ...s.file.split('/'));
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(
        file,
        serializeDocument(sections.find((x) => x.chapter === c.id && x.section === s.id) as SectionFile),
      );
    }
  writeFileSync(join(dir, 'project.json'), serializeDocument(p));
}

const order = (page: Page): Promise<string[]> =>
  st(page, '(s) => s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides))');

async function slidesJson(page: Page, ids: readonly string[]): Promise<(Json | null)[]> {
  return st(page, '(s, ids) => ids.map((id) => JSON.parse(JSON.stringify(s.doc.slides[id] ?? null)))', ids);
}

/** Põe o texto (e o HTML) na área de transferência DE VERDADE e cola com Ctrl+V no campo em foco. */
async function paste(page: Page, sample: { text: string; html?: string }): Promise<void> {
  await page.evaluate(async ({ text, html }) => {
    const items: Record<string, Blob> = { 'text/plain': new Blob([text], { type: 'text/plain' }) };
    if (html) items['text/html'] = new Blob([html], { type: 'text/html' });
    await navigator.clipboard.write([new ClipboardItem(items)]);
  }, sample);
  await page.keyboard.press('Control+v');
}

/** Clica em "Colar N falas" e mede (dentro da página) clique → documento → quadro seguinte. */
async function applyMeasured(page: Page): Promise<{ docMs: number; frameMs: number }> {
  await page.evaluate(() => {
    type Store = { getState(): { doc: unknown }; subscribe(fn: (s: { doc: unknown }) => void): () => void };
    const w = window as unknown as { __vnboboEditor: { store: Store }; __v03paste?: Promise<unknown> };
    const store = w.__vnboboEditor.store;
    let t0 = 0;
    const btn = document.querySelector('[data-testid="script-paste-apply"]');
    btn?.addEventListener('click', () => (t0 = performance.now()), { capture: true, once: true });
    const before = store.getState().doc;
    w.__v03paste = new Promise((done) => {
      const unsub = store.subscribe((s) => {
        if (!t0 || s.doc === before) return;
        unsub();
        const docMs = performance.now() - t0;
        requestAnimationFrame(() => requestAnimationFrame(() => done({ docMs, frameMs: performance.now() - t0 })));
      });
    });
  });
  await page.getByTestId('script-paste-apply').click();
  return (await page.evaluate(() => (window as unknown as { __v03paste: Promise<unknown> }).__v03paste)) as {
    docMs: number;
    frameMs: number;
  };
}

/** A fala de um slide (F5): falante, texto, expressão e ênfase. */
function lineOf(s: Json | null): {
  speaker: string | null;
  text: string;
  expression?: string;
  runs: { text: string; bold?: boolean; italic?: boolean; underline?: string; strike?: string }[];
} {
  const line = (s?.['line'] ?? null) as {
    speaker?: string;
    expression?: string;
    runs?: { text: string; bold?: boolean; italic?: boolean; underline?: string; strike?: string }[];
  } | null;
  return {
    speaker: line?.speaker ?? null,
    text: (line?.runs ?? []).map((r) => r.text).join(''),
    ...(line?.expression ? { expression: line.expression } : {}),
    runs: line?.runs ?? [],
  };
}

function compare(expected: readonly ExpectedLine[], got: ReturnType<typeof lineOf>[]): string[] {
  const bad: string[] = [];
  if (expected.length !== got.length) bad.push(`${got.length} falas (esperadas ${expected.length})`);
  expected.forEach((e, i) => {
    const g = got[i];
    if (!g) return;
    if (g.speaker !== e.speaker) bad.push(`#${i + 1} falante ${g.speaker} ≠ ${e.speaker}`);
    if (g.text !== e.text) bad.push(`#${i + 1} texto "${g.text.slice(0, 40)}"`);
    if ((g.expression ?? undefined) !== e.expression) bad.push(`#${i + 1} expressão ${g.expression}`);
    for (const em of e.emphasis ?? []) {
      const r = g.runs.find((x) => x.text === em.text);
      if (
        !r ||
        !!r.bold !== !!em.bold ||
        !!r.italic !== !!em.italic ||
        !!r.underline !== !!em.underline ||
        !!r.strike !== !!em.strike
      )
        bad.push(`#${i + 1} ênfase de "${em.text}"`);
    }
  });
  return bad;
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

const copy: ProjectCopy | null = HAS_JANTAR ? copyLocalProject('jantar') : null;
const root = copy ? join(copy.dir, '..') : join(OUT, 'projects');
mkdirSync(root, { recursive: true });
writeRoteiro(root, 'roteiro');
const editor = await startEditor({
  build: true,
  server: copy ? copy.server : { roots: { local: root } },
});
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const browser = await launchEdge({ headed: HEADED });
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: editor.base });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());

  // A. o colar de cada fonte
  await page.goto(`${editor.base}?project=local/roteiro`);
  await waitOpened(page);
  await st(page, `(s) => { s.select({ slide: 'cap1.s3', slides: ['cap1.s3'], objects: [] }); }`);
  await page.getByRole('tab', { name: 'Jogo' }).click();
  await page.locator('[data-command="speech.script"]:visible').first().click();
  await page.getByTestId('script-view').waitFor();
  const corpus: CorpusSample[] = [...scriptCorpus(), { ...bigScript(), source: 'roteiro grande (uma colagem)' }];
  const results: Record<string, unknown>[] = [];
  let totalLines = 0;
  for (const sample of corpus) {
    // a linha em edição: a última fala da lista (o colar entra depois dela)
    const all0 = await order(page);
    const active = await st<string>(page, '(s) => s.selection.slide');
    const entries0 = await st<number>(page, '(s) => s.history.past.length');
    if (!(await page.getByTestId('script-edit').count())) {
      await page.locator(`[data-testid="script-list"] [data-slide="${active}"] [data-testid="script-text"]`).click();
    }
    await page.getByTestId('script-edit').focus();
    await paste(page, sample);
    await page.getByTestId('script-paste-dialog').waitFor();
    const summary = (await page.getByTestId('script-paste-summary').textContent()) ?? '';
    const t = await applyMeasured(page);
    await page.getByTestId('script-paste-dialog').waitFor({ state: 'detached' });
    const all = await order(page);
    const at = all0.indexOf(active);
    const created = all.slice(at + 1, at + 1 + (all.length - all0.length));
    const got = (await slidesJson(page, created)).map(lineOf);
    const linked = (await slidesJson(page, created)).every((s) => !!(s?.['inherits'] as Json | undefined));
    const bad = compare(sample.expected, got);
    const entries = (await st<number>(page, '(s) => s.history.past.length')) - entries0;
    totalLines += created.length;
    results.push({
      source: sample.source,
      lines: created.length,
      expected: sample.expected.length,
      system: sample.system,
      summary,
      entries,
      linked,
      docMs: Math.round(t.docMs),
      frameMs: Math.round(t.frameMs),
      bad: bad.slice(0, 8),
    });
    report.check(
      bad.length === 0 && entries === 1 && linked && summary.includes(`${sample.expected.length} falas`),
      `A: ${sample.source} — ${created.length} falas vinculadas, ${sample.system} de sistema descartadas, 1 entrada, ${t.frameMs.toFixed(0)} ms (${bad.slice(0, 3).join('; ') || 'falantes e textos 100 % certos'})`,
    );
    // a próxima colagem parte da última fala colada
    await st(page, `(s) => s.select({ slide: '${created.at(-1)}', slides: ['${created.at(-1)}'], objects: [] })`);
  }
  report.set('A_paste', { totalLines, results });
  const big = results.at(-1) as { frameMs: number; lines: number };
  report.check(
    big.lines >= 200 && big.frameMs <= PASTE_GOAL_MS,
    `A: ${big.lines} falas numa colagem em ${big.frameMs} ms (meta ≤ ${PASTE_GOAL_MS} ms, build de produção)`,
  );
  report.check(totalLines >= 400, `A: ${totalLines} falas coladas no total (200+ do corpo + a colagem grande)`);
  await page.screenshot({ path: join(OUT, 'A-roteiro.png') });

  // B. Enter numa linha = Nova Fala; ↑; Esc; fechar pela faixa
  {
    const before = (await order(page)).length;
    const active = await st<string>(page, '(s) => s.selection.slide');
    await page.locator(`[data-testid="script-list"] [data-slide="${active}"]`).click();
    if (!(await page.getByTestId('script-edit').count())) {
      await page.locator(`[data-testid="script-list"] [data-slide="${active}"] [data-testid="script-text"]`).click();
    }
    await page.getByTestId('script-edit').focus();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
    await page.keyboard.type('Linha nova pelo Enter do roteiro.');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(300);
    const after = await order(page);
    const fresh = after[after.indexOf(active) + 1] as string;
    const [fj] = await slidesJson(page, [fresh]);
    const sel = await st<string>(page, '(s) => s.selection.slide');
    await page.keyboard.press('Escape');
    const editing = await page.getByTestId('script-edit').count();
    await page.getByRole('tab', { name: 'Jogo' }).click();
    await page.locator('[data-command="speech.script"]:visible').first().click();
    await page.getByTestId('script-view').waitFor({ state: 'detached' });
    report.check(
      after.length === before + 1 &&
        lineOf(fj ?? null).text === 'Linha nova pelo Enter do roteiro.' &&
        sel === active &&
        editing === 0,
      'B: Enter = Nova Fala com o cursor na linha nova; ↑ volta à de cima (o digitado gravado); Esc sai; a faixa fecha o Modo Roteiro',
    );
  }
  await page.keyboard.press('Control+b');
  report.check(await waitSaved(page), 'A/B: Ctrl+B grava o projeto com as falas coladas');

  // C + D. JANTAR (cópia): o roteiro lista as ~800 falas; Concluir migração antes da Nova Fala vinculada
  if (copy) {
    const jp = await ctx.newPage();
    const seenJ = watchProblems(jp);
    jp.on('dialog', (d) => void d.accept());
    await jp.goto(`${editor.base}?project=local/jantar`);
    await waitOpened(jp, 180_000);
    const first = await st<string>(jp, '(s) => s.doc.project.chapters[0].sections[0].slides[1]');
    const migrating = await st<boolean>(jp, '(s) => s.view.ext.io?.migrating === true');
    await st(jp, `(s) => s.select({ slide: '${first}', slides: ['${first}'], objects: [] })`);
    await jp.getByRole('tab', { name: 'Jogo' }).click();
    const t0 = Date.now();
    await jp.locator('[data-command="speech.script"]:visible').first().click();
    await jp.getByTestId('script-view').waitFor();
    const counts = await jp.evaluate(async () => {
      // todas as seções do capítulo, uma a uma (o Modo Roteiro mostra a seção do slide ativo)
      type St = {
        doc: { project: { chapters: { sections: { slides: string[] }[] }[] } };
        select(s: unknown): void;
      };
      const store = (window as unknown as { __vnboboEditor: { store: { getState(): St } } }).__vnboboEditor.store;
      let v0 = 0;
      let named = 0;
      for (const c of store.getState().doc.project.chapters)
        for (const s of c.sections) {
          const id = s.slides[0];
          if (!id) continue;
          store.getState().select({ slide: id, slides: [id], objects: [] });
          await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
          const rows = [...document.querySelectorAll<HTMLElement>('[data-testid="script-list"] [data-kind="v0"]')];
          v0 += rows.length;
          named += rows.filter((r) =>
            /:$/.test(r.querySelector('[data-testid="script-name"]')?.textContent ?? ''),
          ).length;
        }
      return { v0, named };
    });
    const openMs = Date.now() - t0;
    report.set('C_jantar', { ...counts, openMs, migrating });
    report.check(
      counts.v0 >= 790 && counts.named >= 680,
      `C: JANTAR (cópia) — o Modo Roteiro lista ${counts.v0} falas da Fala v0, ${counts.named} com o nome da etiqueta`,
    );
    // D. Concluir migração antes da Nova Fala vinculada
    const v0row = await jp.evaluate(
      () =>
        document.querySelector<HTMLElement>('[data-testid="script-list"] [data-kind="v0"]')?.dataset['slide'] ?? null,
    );
    if (v0row) {
      await jp.locator(`[data-testid="script-list"] [data-slide="${v0row}"] [data-testid="script-text"]`).click();
      await jp.getByTestId('script-edit').focus();
      const n0 = (await order(jp)).length;
      await jp.keyboard.press('End');
      await jp.keyboard.press('Enter');
      const asked = await jp
        .getByTestId('speech-migrate')
        .isVisible({ timeout: 5_000 })
        .catch(() => false);
      const n1 = (await order(jp)).length;
      await jp.getByTestId('speech-migrate-conclude').click();
      await jp.getByTestId('speech-migrate').waitFor({ state: 'detached' });
      await jp.waitForTimeout(500);
      const all = await order(jp);
      const fresh = all[all.indexOf(v0row) + 1] as string;
      const [fj] = await slidesJson(jp, [fresh]);
      const meta = JSON.parse(readFileSync(join(copy.dir, 'editor.json'), 'utf8')) as { state?: string };
      const nowMigrating = await st<boolean>(jp, '(s) => s.view.ext.io?.migrating === true');
      report.set('D_migrate', { asked, n0, n1, n2: all.length, inherits: fj?.['inherits'] ?? null, meta: meta.state });
      report.check(
        migrating &&
          asked &&
          n1 === n0 &&
          all.length === n0 + 1 &&
          !!fj?.['inherits'] &&
          meta.state === 'owned' &&
          !nowMigrating,
        `D: JANTAR em migração — Enter pede "Concluir migração" ANTES (nenhum slide novo até lá); concluir grava editor.json "owned" e cria a fala VINCULADA`,
      );
    } else report.check(false, 'D: uma fala da Fala v0 na lista do JANTAR');
    const pj = seenJ.filter((p) => !OPTIONAL.test(p));
    report.check(pj.length === 0, 'H: 0 erros de console/HTTP no JANTAR', pj);
    await jp.close();
  } else {
    report.set('C_jantar', 'sem local/: pulado');
  }

  const problems = seen.filter((p) => !OPTIONAL.test(p));
  report.check(problems.length === 0, 'H: 0 erros de console/HTTP', problems);
  report.set('loadAfter', await machineLoad());
} finally {
  await browser.close();
  await editor.close();
  copy?.cleanup();
}
const summary = {
  name: report.name,
  startedAt: report.startedAt,
  ok: report.failed.length === 0,
  passed: report.checks.length - report.failed.length,
  total: report.checks.length,
  checks: report.checks,
  data: report.data,
};
writeFileSync(join(OUT, 'V03-script.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(`V03-script: ${summary.passed}/${summary.total} ok — ${join(OUT, 'V03-script.json')}`);
process.exit(summary.ok ? 0 : 1);
