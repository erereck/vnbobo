/**
 * Aceitação da F5 — critério (b) da V08 (docs/PLANO_F5.md, V08) e a medida B.4 da "Entrada da V08", no MICROSOFT EDGE,
 * sobre o BUILD DE PRODUÇÃO, numa CÓPIA do JANTAR importado (`copyLocalProject`; pulado sem `local/`):
 *
 * A. o caminho do amigo do JANTAR: botão direito numa miniatura › **Compactar falas…** → o projeto está "em migração"
 *    → **Concluir migração…** → "O capítulo inteiro" → **Compactar** (a V07) → Ctrl+B (a base da medida);
 * B. **Reestilizar 800 caixas = 1 edição** (critério (b)): Exibir › Slide Mestre no layout das falas compactadas → a
 *    CAIXA → Preenchimento › uma cor = 1 entrada de desfazer, `changedSince` = só o `project.json`, o palco RESOLVIDO de
 *    TODAS as falas compactadas do layout com a caixa nova (contado), a frase do alcance; Ctrl+B → no disco SÓ o
 *    `project.json` mudou (as 11 seções byte a byte iguais);
 * C. **B.4 — o reajuste depois de reestilizar**: as falas compactadas que TRANSBORDAM com o `line.fit` gravado (o
 *    gancho `speech.overflowing`, a medida da V03) antes de tudo, depois da cor (B) e depois de uma 2ª reestilização
 *    que mexe no texto (o TAMANHO da fonte do texto modelo da vaga Fala +4 pt, 1 edição); e, se alguma passar a
 *    transbordar, **Jogo › Layouts de Jogo › Reajustar o texto das falas** (quando existir) → 0;
 * D. 0 erros de console/HTTP (fora os arquivos opcionais da persistência).
 *
 * Uso: `node packages/editor/e2e/V08-restyle.ts [--headed]`. Saída: `local/.cache/editor/V08/V08-restyle.json`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import type { Page } from 'playwright-core';
import { st, waitSaved } from './E14-lib.ts';
import {
  clickUntilDoc,
  closeMaster,
  historyLength,
  hook,
  lineFamilies,
  machineLoad,
  openMaster,
  OPTIONAL,
  V08_OUT,
  V08Report,
  waitLoaded,
  type LineInfo,
} from './V08-lib.ts';
import {
  copyLocalProject,
  FOREGROUND_ARGS,
  launchEdge,
  REPO_ROOT,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const report = new V08Report('V08-restyle');
const NEW_FILL = '#C00000';
const SIZE_STEP = 4;

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'jantar', 'project.json'))) {
  console.log('V08-restyle: sem local/projects/jantar — pulado');
  process.exit(0);
}

/** Bytes e conteúdo de cada arquivo JSON do projeto (para saber o que a gravação reescreveu). */
function snapshotFiles(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (d: string): void => {
    for (const n of readdirSync(d)) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else if (n.endsWith('.json')) out.set(relative(dir, p).replaceAll('\\', '/'), readFileSync(p, 'utf8'));
    }
  };
  walk(dir);
  return out;
}

function changedFiles(a: Map<string, string>, b: Map<string, string>): string[] {
  const keys = new Set([...a.keys(), ...b.keys()]);
  return [...keys].filter((k) => a.get(k) !== b.get(k)).sort();
}

interface LayoutInfo {
  id: string;
  name: string;
  behavior?: string;
  slots: { role: string; object: string }[];
}

const layoutsOf = (page: Page): Promise<LayoutInfo[]> =>
  st<LayoutInfo[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.layouts ?? []))');

/** A fonte (tamanho) do 1º trecho do texto modelo de um objeto do layout. */
const modelSize = (page: Page, layout: string, object: string): Promise<number | null> =>
  st<number | null>(
    page,
    `(s, a) => { const l = (s.doc.project.layouts ?? []).find((x) => x.id === a.layout); const o = l && l.objects.find((x) => x.id === a.object); const r = o && o.text && o.text.paragraphs[0] && o.text.paragraphs[0].runs[0]; return r ? (r.size ?? null) : null; }`,
    { layout, object },
  );

async function overflowing(page: Page, lines: readonly string[]): Promise<{ ids: string[]; ms: number }> {
  const t0 = Date.now();
  const ids = await hook<string[]>(page, 'speech', 'overflowing', lines);
  return { ids, ms: Date.now() - t0 };
}

const copy = copyLocalProject('jantar');
const editor = await startEditor({ build: true, server: copy.server });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
let page: Page | null = null;
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${editor.base}?project=local/jantar&chapter=cap1`);
  const opened = await waitOpened(page);
  report.check(opened.ok, 'abrir a cópia do JANTAR', opened.errors);
  await waitLoaded(page);

  // --- A. Compactar (o caminho da V07: Concluir migração → o capítulo inteiro → Compactar) -------------------------
  const first = await st<string>(
    page,
    '(s) => s.doc.project.chapters[0].sections.find((x) => x.slides.length).slides[0]',
  );
  await st(
    page,
    '(s, id) => { s.select({ slide: id, slides: [id], objects: [] }); s.setView({ focus: "slides" }); }',
    first,
  );
  const thumb = page.locator(`[data-testid="thumbnails"] [data-slide="${first}"][role="option"]`);
  await thumb.waitFor({ timeout: 30_000 });
  await thumb.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Compactar falas…' }).click();
  const dlg = page.getByRole('dialog', { name: 'Compactar falas' });
  await dlg.waitFor({ timeout: 15_000 });
  const migrating = (await dlg.getAttribute('data-compact-window')) === 'migrating';
  await page.getByTestId('compact-conclude').click();
  await page.getByTestId('conclude-confirm').click();
  await page
    .locator('[data-compact-state="review"], [data-compact-state="empty"]')
    .first()
    .waitFor({ timeout: 120_000 });
  await dlg.getByRole('radio', { name: /O capítulo inteiro/ }).click();
  await page.locator('[data-compact-sections]').waitFor({ timeout: 120_000 });
  const t0c = Date.now();
  await page.getByTestId('compact-run').click();
  await page.locator('[data-compact-state="done"]').waitFor({ timeout: 300_000 });
  const compactMs = Date.now() - t0c;
  await page.getByTestId('compact-close').click();
  await dlg.waitFor({ state: 'detached', timeout: 10_000 });
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  report.check(await waitSaved(page), 'A: Ctrl+B grava o JANTAR compactado (a base da medida)');
  const lines = await lineFamilies(page);
  const byLayout = new Map<string, LineInfo[]>();
  for (const l of lines) if (l.layout) byLayout.set(l.layout, [...(byLayout.get(l.layout) ?? []), l]);
  const ranked = [...byLayout.entries()].sort((a, b) => b[1].length - a[1].length);
  const [mainId, mainLines] = ranked[0] ?? ['', []];
  const layouts = await layoutsOf(page);
  const main = layouts.find((l) => l.id === mainId);
  const dialogue = main?.slots.find((s) => s.role === 'dialogue')?.object ?? null;
  // a CAIXA: a vaga `box`, se o layout tem; na pílula do JANTAR a caixa É a forma da vaga Fala (o texto mora nela)
  const box = main?.slots.find((s) => s.role === 'box')?.object ?? dialogue;
  const ids = mainLines.map((l) => l.id);
  report.set('A_compact', {
    migrating,
    compactMs,
    lines: lines.length,
    layouts: ranked.map(([id, ls]) => ({ id, name: layouts.find((x) => x.id === id)?.name, lines: ls.length })),
    main: { id: mainId, name: main?.name, box, dialogue, lines: ids.length },
  });
  report.check(
    migrating && ids.length >= 700 && !!box && !!dialogue,
    `A: compactado pela V07 depois de Concluir migração — ${lines.length} falas com layout; o layout principal "${main?.name}" com ${ids.length} falas (caixa ${box}, fala ${dialogue})`,
  );
  const files0 = snapshotFiles(copy.dir);

  // B.4 (antes): as falas que transbordam com o ajuste gravado, logo depois de compactar
  const ov0 = await overflowing(page, ids);

  // --- B. 1 edição no Slide Mestre: a cor da CAIXA -----------------------------------------------------------
  await st(page, '(s, id) => { s.select({ slide: id, slides: [id], objects: [] }); }', ids[Math.floor(ids.length / 2)]);
  const opened1 = await openMaster(page);
  if (opened1 !== mainId) {
    // o Slide Mestre abre no layout do slide ativo; se não, escolhe o layout na lista (clique)
    await page.locator(`[data-master-layout="${mainId}"]`).first().click();
  }
  const fills0 = await hook<(string | null)[]>(page, 'layouts', 'fills', ids, box);
  await page.locator(`[data-master-object="${box}"]`).click();
  await page.locator(`[data-master-selected="${box}"]`).waitFor({ timeout: 10_000 });
  const h0 = await historyLength(page);
  await page.locator(`[data-master-selected="${box}"] button[aria-label="Preenchimento"]`).click();
  const restyleMs = await clickUntilDoc(page, `[data-color="${NEW_FILL}"]`);
  const entries = (await historyLength(page)) - h0;
  const changes = await hook<{ project: boolean; sections: string[] }>(page, 'layouts', 'changes');
  const fills = await hook<(string | null)[]>(page, 'layouts', 'fills', ids, box);
  const shown = fills.filter((c) => (c ?? '').toUpperCase().startsWith(NEW_FILL)).length;
  const message = await st<string>(page, '(s) => s.messages.at(-1)?.text ?? ""');
  report.set('B_restyle', {
    restyleMs: Math.round(restyleMs),
    entries,
    changes,
    shown,
    lines: ids.length,
    before: [...new Set(fills0)].slice(0, 4),
    message,
  });
  report.check(
    entries === 1 && changes.project && changes.sections.length === 0 && shown === ids.length,
    `B: (b) 1 edição no Slide Mestre (a cor da caixa) = ${entries} entrada de desfazer, só o project.json, ${shown}/${ids.length} falas do layout principal com a caixa nova no palco resolvido — ${shown} das ${lines.length} falas compactadas (as outras ${lines.length - ids.length} em ${ranked.length - 1} variante(s) de layout) (clique → documento ${Math.round(restyleMs)} ms)`,
    { changes, shown },
  );
  await page.screenshot({ path: join(V08_OUT, 'restyle-B-mestre.png') });
  await closeMaster(page);
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  report.check(await waitSaved(page), 'B: Ctrl+B depois da reestilização');
  const files1 = snapshotFiles(copy.dir);
  const written = changedFiles(files0, files1);
  report.set('B_disk', written);
  report.check(
    written.length === 1 && written[0] === 'project.json',
    `B: no disco só o project.json mudou (${written.join(', ') || 'nada'}); as seções byte a byte iguais`,
  );
  const ov1 = await overflowing(page, ids);

  // --- C. B.4: uma reestilização que mexe no texto (o tamanho da fonte do texto modelo da vaga Fala) ------------
  await openMaster(page);
  if ((await page.locator('[data-master-window]').getAttribute('data-master-window')) !== mainId)
    await page.locator(`[data-master-layout="${mainId}"]`).first().click();
  await page.locator(`[data-master-object="${dialogue}"]`).click();
  await page.locator(`[data-master-selected="${dialogue}"]`).waitFor({ timeout: 10_000 });
  const size0 = await modelSize(page, mainId, dialogue as string);
  const h1 = await historyLength(page);
  const field = page.locator(`[data-field="layout.size:${dialogue}"]`).first();
  await field.click();
  await field.press('Control+a');
  await page.keyboard.type(String((size0 ?? 18) + SIZE_STEP));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(400);
  const size1 = await modelSize(page, mainId, dialogue as string);
  const entries2 = (await historyLength(page)) - h1;
  await closeMaster(page);
  const ov2 = await overflowing(page, ids);
  report.set('C_overflow', {
    beforeRestyle: ov0.ids.length,
    afterColor: ov1.ids.length,
    afterSize: ov2.ids.length,
    size: [size0, size1],
    entries: entries2,
    sample: ov2.ids.slice(0, 12),
    measureMs: [ov0.ms, ov1.ms, ov2.ms],
  });
  report.check(
    ov1.ids.length === ov0.ids.length,
    `C: B.4 — depois da cor da caixa, ${ov1.ids.length} falas compactadas transbordam com o ajuste gravado (antes: ${ov0.ids.length}); a cor não mexe no texto`,
  );
  report.check(
    size1 === (size0 ?? 18) + SIZE_STEP && entries2 === 1,
    `C: 2ª reestilização = 1 edição (o tamanho do texto modelo da vaga Fala ${size0} → ${size1} pt)`,
  );
  console.log(
    `B.4: transbordando com o ajuste gravado — antes ${ov0.ids.length}, depois da cor ${ov1.ids.length}, depois de +${SIZE_STEP} pt ${ov2.ids.length} (de ${ids.length}; medir ${ov2.ms} ms)`,
  );
  // o gesto "Reajustar o texto das falas" (se existir no build) leva a 0
  const refitBtn = page.locator('[data-testid="ribbon"] [data-command="speech.refitLines"]');
  await page.locator('[data-testid="ribbon"] [role="tab"]', { hasText: 'Jogo' }).first().click();
  if (ov2.ids.length > 0 && (await refitBtn.count()) > 0) {
    const h2 = await historyLength(page);
    await refitBtn.first().click();
    const dialog = page.getByTestId('refit-dialog');
    await dialog.waitFor({ timeout: 10_000 });
    const scopeLabel = (await dialog.locator('input[type="radio"]:checked').first().getAttribute('value')) ?? '';
    const t0r = Date.now();
    await page.getByTestId('refit-run').click();
    await page.locator('[data-refit-state="done"]').first().waitFor({ timeout: 300_000 });
    const refitMs = Date.now() - t0r;
    const resultText = (await page.getByTestId('refit-result').textContent()) ?? '';
    const entries3 = (await historyLength(page)) - h2;
    await page.getByTestId('refit-close').click();
    await dialog.waitFor({ state: 'detached', timeout: 10_000 });
    const ov3 = await overflowing(page, ids);
    const changes3 = await hook<{ project: boolean; sections: string[] }>(page, 'layouts', 'changes');
    // o que nem o mínimo resolve (o aviso diz os slides): conferido à parte
    const minimum = await st<number>(
      page,
      `(s, ids) => ids.filter((id) => { const f = s.doc.slides[id]?.line?.fit; return f && f.fontScale <= 0.25; }).length`,
      ov3.ids,
    );
    report.set('C_refit', {
      scope: scopeLabel,
      refitMs,
      entries: entries3,
      after: ov3.ids.length,
      atMinimum: minimum,
      sections: changes3.sections.length,
      result: resultText,
    });
    report.check(
      entries3 === 1 && ov3.ids.length <= ov0.ids.length && ov3.ids.length === minimum,
      `C: Jogo › Layouts de Jogo › Reajustar o texto das falas (layout "${scopeLabel}") → ${ov3.ids.length} transbordando (de ${ov2.ids.length}; só as que nem o mínimo resolve), 1 entrada, ${refitMs} ms — "${resultText.slice(0, 160)}"`,
    );
  } else {
    report.set('C_refit', ov2.ids.length > 0 ? 'o gesto não existe neste build' : 'nada a reajustar');
  }

  const problems = seen.filter((p) => !OPTIONAL.test(p));
  report.check(problems.length === 0, 'D: 0 erros de console/HTTP', problems.slice(0, 10));
  report.set('loadAfter', await machineLoad());
  await ctx.close();
} catch (err) {
  await page?.screenshot({ path: join(V08_OUT, 'restyle-falha.png') }).catch(() => undefined);
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  copy.cleanup();
}
const out = report.write();
console.log(`\nV08-restyle: ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
