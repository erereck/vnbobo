/**
 * Aceitação da F5 — medida B.5 da "Entrada da V08" (docs/PLANO_F5.md): **Falante… e renomear** refazem o ajuste das
 * falas (`line.fit`) na MESMA entrada — aplicados pelo arquiteto no fim da onda 2, sem roteiro no Edge até aqui —, numa
 * cena INLINE ("Nome: fala") e numa página NVL (o nome entra no texto mostrado), com um nome COMPRIDO. No MICROSOFT
 * EDGE, build de PRODUÇÃO, projeto SINTÉTICO (os modelos da V05, textos gerados):
 *
 * A. abrir; **Jogo › Layouts de Jogo › Reajustar o texto das falas** (V08) mede as falas escritas fora do editor — a
 *    base da medida: 0 transbordando;
 * B. **Falante…** (botão direito nas 5 falas inline selecionadas › Falante… › o nome comprido): 1 entrada, o ajuste
 *    medido de novo, 0 transbordando;
 * C. **renomear** a Ana (Jogo › Personagens › nome → um nome comprido + Enter): 1 entrada, as falas NVL e inline dela
 *    medidas de novo, 0 transbordando;
 * D. 0 erros de console/HTTP.
 *
 * Uso: `node packages/editor/e2e/V08-refit.ts [--headed]`. Saída: `local/.cache/editor/V08/V08-refit.json`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import {
  emptyProject,
  serializeDocument,
  type Character,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { layoutModel } from '../templates/layouts.ts';
import { ribbonCommand, st } from './E14-lib.ts';
import { historyLength, hook, machineLoad, OPTIONAL, V08Report } from './V08-lib.ts';
import { FOREGROUND_ARGS, launchEdge, startEditor, waitOpened, watchProblems } from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const report = new V08Report('V08-refit');
const LONG = 'Bartolomeu Augusto Ferreira';
const RENAMED = 'Anastácia Valentina Rocha';
const WORDS = 'era uma vez um reino distante onde as estrelas caíam devagar e os rios cantavam baixinho'.split(' ');
const text = (n: number, seed: number): string => {
  let t = '';
  let i = seed;
  while (t.length < n) t += `${WORDS[i++ % WORDS.length]} `;
  return `${t.trim()}.`.slice(0, n);
};
const ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

function writeProject(root: string, id: string): { inline: string[]; nvl: string[] } {
  const dir = join(root, id);
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  const characters: Character[] = [
    { id: 'ana', name: 'Ana', color: '#D2486C' },
    { id: 'beto', name: 'Beto', color: '#2F6FDB' },
    { id: 'bart', name: LONG, color: '#3E8E41' },
  ];
  const models = ['nome-fala', 'narracao'] as const;
  const layouts = models.map((m) => layoutModel(m)!.build(m));
  const fonts = [...new Set(models.flatMap((m) => layoutModel(m)!.fonts))];
  const slides: Slide[] = [];
  const inline: string[] = [];
  const nvl: string[] = [];
  // cena inline: a base + 6 falas da Ana de vários tamanhos (irmãs)
  slides.push({
    id: 'c.s1',
    name: 'Cena inline',
    hidden: false,
    kind: 'dialogue',
    background: { type: 'solid', color: '#2B3A55' },
    objects: [],
    advance: ADVANCE,
    layout: 'nome-fala',
    line: { speaker: 'ana', runs: [{ text: 'Começa a cena.' }] },
  });
  [140, 200, 260, 320, 380, 440].forEach((n, i) => {
    const sid = `c.s${i + 2}`;
    inline.push(sid);
    slides.push({
      id: sid,
      hidden: false,
      kind: 'dialogue',
      inherits: { from: 'c.s1' },
      background: { type: 'none' },
      objects: [],
      advance: ADVANCE,
      line: { speaker: 'ana', runs: [{ text: text(n, i) }] },
    });
  });
  // página NVL: 4 falas da Ana encadeadas
  let prev = '';
  [300, 340, 380, 420].forEach((n, i) => {
    const sid = `c.s${20 + i}`;
    nvl.push(sid);
    slides.push({
      id: sid,
      hidden: false,
      kind: 'dialogue',
      ...(i === 0
        ? { layout: 'narracao', background: { type: 'solid', color: '#101820' } }
        : { inherits: { from: prev }, background: { type: 'none' } }),
      objects: [],
      advance: ADVANCE,
      line: { speaker: 'ana', runs: [{ text: text(n, i + 3) }], ...(i === 0 ? { clear: true } : {}) },
    } as Slide);
    prev = sid;
  });
  const project: Project = {
    ...emptyProject(id, 'Ajuste das falas (sintético da V08)', 'c', 'c.s1'),
    fonts: { substitutions: Object.fromEntries(fonts.map((f) => [f, { family: f, metricCompatible: true }])) },
    characters,
    layouts,
    chapters: [
      {
        id: 'c',
        title: 'Capítulo',
        start: 'c.s1',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/c/main.json', slides: slides.map((s) => s.id) }],
      },
    ],
  };
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides };
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(file));
  return { inline, nvl };
}

const fits = (page: Page, ids: readonly string[]): Promise<(number | null)[]> =>
  st(page, '(s, ids) => ids.map((id) => s.doc.slides[id]?.line?.fit?.fontScale ?? null)', ids);
const overflowing = (page: Page, ids: readonly string[]): Promise<string[]> =>
  hook<string[]>(page, 'speech', 'overflowing', ids);

const root = mkdtempSync(join(tmpdir(), 'vnbobo-v08-refit-'));
const ids = writeProject(root, 'ajuste');
const all = [...ids.inline, ...ids.nvl];
const editor = await startEditor({ build: true, server: { roots: { local: root } } });
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${editor.base}?project=local/ajuste`);
  const opened = await waitOpened(page);
  report.check(opened.ok, 'abrir o projeto sintético', opened.errors);

  // A. Reajustar o texto das falas (a base: as falas foram escritas fora do editor, sem o ajuste medido)
  const over0 = await overflowing(page, all);
  await ribbonCommand(page, 'Jogo', 'speech.refitLines');
  await page.getByTestId('refit-dialog').waitFor();
  // todas as falas do projeto (a janela abre no layout do slide ativo)
  await page
    .getByTestId('refit-dialog')
    .getByRole('radio', { name: /Todas as falas do projeto/ })
    .check();
  const h0 = await historyLength(page);
  await page.getByTestId('refit-run').click();
  await page.locator('[data-refit-state="done"]').waitFor({ timeout: 60_000 });
  const resultA = (await page.getByTestId('refit-result').textContent()) ?? '';
  await page.getByTestId('refit-close').click();
  const overA = await overflowing(page, all);
  report.set('A_refit', {
    before: over0.length,
    after: overA.length,
    entries: (await historyLength(page)) - h0,
    result: resultA,
  });
  report.check(
    overA.length === 0 && (await historyLength(page)) - h0 === (over0.length ? 1 : 0),
    `A: Reajustar o texto das falas — ${over0.length} transbordando antes → ${overA.length} depois, 1 entrada ("${resultA.slice(0, 120)}")`,
  );

  // B. Falante… nas 5 falas inline → o nome comprido (o nome entra no texto mostrado)
  const inline5 = ids.inline.slice(1);
  const f0 = await fits(page, inline5);
  const thumb = (id: string) => page.locator(`[data-testid="thumbnails"] [data-slide="${id}"]`).first();
  await st(
    page,
    `(s, id) => { s.select({ slide: id, slides: [id], objects: [] }); s.setView({ focus: 'slides' }); }`,
    inline5[0],
  );
  await thumb(inline5[0] as string).click();
  await thumb(inline5.at(-1) as string).click({ modifiers: ['Shift'] });
  const hB = await historyLength(page);
  await thumb(inline5.at(-1) as string).click({ button: 'right' });
  await page.locator('[data-testid="context-menu-thumbnails"] [data-command="character.assign"]').click();
  await page.getByTestId('assign-speaker').locator('[data-assign="bart"]').click();
  await page.getByTestId('assign-speaker').waitFor({ state: 'detached' });
  await page.waitForTimeout(500);
  const f1 = await fits(page, inline5);
  const overB = await overflowing(page, inline5);
  const speakers = await st<(string | null)[]>(
    page,
    '(s, ids) => ids.map((id) => s.doc.slides[id]?.line?.speaker ?? null)',
    inline5,
  );
  const changedB = f1.filter((x, i) => x !== f0[i]).length;
  report.set('B_assign', {
    fitsBefore: f0,
    fitsAfter: f1,
    overflowing: overB,
    entries: (await historyLength(page)) - hB,
    speakers,
  });
  report.check(
    (await historyLength(page)) - hB === 1 && speakers.every((x) => x === 'bart') && overB.length === 0 && changedB > 0,
    `B: Falante… (5 falas inline → "${LONG}"): 1 entrada, o ajuste medido de novo em ${changedB} (${f0.join('/')} → ${f1.join('/')}), 0 transbordando`,
  );

  // C. renomear a Ana (as falas NVL dela) para um nome comprido
  const n0 = await fits(page, ids.nvl);
  const hC = await historyLength(page);
  await ribbonCommand(page, 'Jogo', 'speech.characters');
  await page.getByTestId('characters-dialog').waitFor();
  await page.getByTestId('character-pick-ana').click();
  const name = page.getByTestId('character-name-ana');
  await name.press('Control+a');
  await page.keyboard.type(RENAMED);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await page.getByTestId('characters-close').click();
  await page.getByTestId('characters-dialog').waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  const n1 = await fits(page, ids.nvl);
  const overC = await overflowing(page, all);
  const entriesC = (await historyLength(page)) - hC;
  const changedC = n1.filter((x, i) => x !== n0[i]).length;
  report.set('C_rename', { fitsBefore: n0, fitsAfter: n1, overflowing: overC, entries: entriesC });
  report.check(
    entriesC === 1 && overC.length === 0 && changedC > 0,
    `C: renomear a Ana → "${RENAMED}" (página NVL): 1 entrada, o ajuste medido de novo em ${changedC} falas (${n0.join('/')} → ${n1.join('/')}), 0 transbordando`,
  );

  const problems = seen.filter((p) => !OPTIONAL.test(p));
  report.check(problems.length === 0, 'D: 0 erros de console/HTTP', problems.slice(0, 10));
  report.set('loadAfter', await machineLoad());
  await ctx.close();
} catch (err) {
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  rmSync(root, { recursive: true, force: true });
}
const res = report.write();
console.log(`\nV08-refit: ${res.passed}/${res.total} — ${res.path}`);
process.exit(res.ok ? 0 : 1);
