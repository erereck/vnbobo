/**
 * Cenário da V07 (compactação opcional dos importados — docs/PLANO_F5.md, V07) no MICROSOFT EDGE, sobre o BUILD DE
 * PRODUÇÃO (`e2e/support.ts`), com o Edge em primeiro plano (`FOREGROUND_ARGS`), medindo DENTRO da página, MEDIANA de
 * N execuções (cada uma num contexto novo e numa CÓPIA nova do projeto real — `copyLocalProject`; nada dos jogos no
 * repositório) e a CARGA da máquina registrada. Para cada jogo (JANTAR inteiro; SUB, o capítulo ep1):
 *
 * A. botão direito numa miniatura › **Compactar falas…**: o projeto importado está "em migração" → a janela explica e
 *    oferece **Concluir migração…** → confirmar → `editor.json` `owned` no disco; a janela segue sozinha (procura);
 * B. "O capítulo inteiro" → o que vai mudar ANTES (falas, layouts, personagens; nada mudou no documento) — a detecção
 *    medida dentro da página;
 * C. **Compactar**: seção a seção, conferida contra o original e gravada (ms dentro da página); UMA entrada de desfazer
 *    por seção; a frase na barra de mensagens;
 * D. o palco RESOLVIDO de TODO slide = o original (`compareWithOriginal` dentro da página, contra o instantâneo);
 * E. **Desfazer a compactação** → o documento IGUAL ao de antes (JSON canônico); Ctrl+Y × N → o compactado de novo
 *    (palco conferido de novo);
 * F. Shift+F5 numa fala compactada: o jogador desenha a vaga da fala com o texto dela (P01: a prévia resolve);
 * G. Ctrl+B: só as seções compactadas e o `project.json` gravados; o disco válido com a F5 e íntegro; o palco
 *    resolvido DO DISCO = o original (conferido aqui, fora da página); bytes antes → depois;
 * H. recarregar a página: abre igual (vinculados, falas, layouts);
 * I. 0 erros de console/HTTP (fora os arquivos opcionais da persistência); nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V07-compact.ts [--runs 3] [--games jantar,subteste] [--headed]`.
 * Saída: `local/.cache/editor/V07/V07.json` (+ as cópias compactadas gravadas em `local/.cache/editor/V07/<jogo>/`,
 * privadas, para o site/fidelidade em `V07-site.ts`).
 */
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  createSlideResolver,
  forEachObject,
  remapIds,
  validateProject,
  validateSectionFile,
  type ObjectId,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { compareWithOriginal, touchReachPt } from '../src/compact/detect.ts';
import { machineLoad, median, OPTIONAL_404, round1, st, waitSaved } from './E14-lib.ts';
import {
  copyLocalProject,
  FOREGROUND_ARGS,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type ProjectCopy,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUNS = args.indexOf('--runs') >= 0 ? Number(args[args.indexOf('--runs') + 1]) : 3;
const GAMES = (args.indexOf('--games') >= 0 ? (args[args.indexOf('--games') + 1] as string) : 'jantar,subteste').split(
  ',',
);
const OUT = outDirFor('V07');

/** O capítulo compactado de cada jogo (o SUB: o ep1, o do critério). */
const CHAPTER: Record<string, string> = { jantar: 'cap1', subteste: 'ep1', salve: 'salve' };

const report: Record<string, unknown> = { startedAt: new Date().toISOString(), runs: RUNS };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 600)}`}`);
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} ${what}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`,
  );
  return ok;
};

// ---------------------------------------------------------------------------
// Disco (fora da página, sem o código do editor)
// ---------------------------------------------------------------------------

interface Disk {
  project: Project;
  sections: SectionFile[];
  slides: Map<string, Slide>;
  bytes: Map<string, number>;
}

function readDisk(dir: string): Disk {
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections: SectionFile[] = [];
  const slides = new Map<string, Slide>();
  const bytes = new Map<string, number>([['project.json', statSync(join(dir, 'project.json')).size]]);
  for (const c of project.chapters)
    for (const s of c.sections) {
      const f = JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile;
      sections.push(f);
      bytes.set(s.file, statSync(join(dir, s.file)).size);
      for (const sl of f.slides) slides.set(sl.id, sl);
    }
  return { project, sections, slides, bytes };
}

/** Válido com a F5 e íntegro (o que a gravação escreveu). */
function diskErrors(d: Disk): string[] {
  const errors: string[] = [];
  const pr = validateProject(d.project);
  if (!pr.ok) errors.push(...pr.errors.map((e) => `project ${e.path}: ${e.message}`));
  for (const f of d.sections) {
    const r = validateSectionFile(f, { f5: 'accept' });
    if (!r.ok) errors.push(...r.errors.map((e) => `${f.section} ${e.path}: ${e.message}`));
  }
  for (const i of checkProjectIntegrity(d.project, d.sections)) if (i.severity === 'error') errors.push(i.message);
  return errors;
}

/** O palco resolvido de TODO slide do disco depois = o do disco antes (IDs pelo `merged`). */
function diskStageDiffs(a: Disk, b: Disk, merged: Record<string, Record<ObjectId, ObjectId>>): string[] {
  const layoutIds = new Set<ObjectId>();
  for (const l of b.project.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutIds.add(o.id));
  const ctx = { stage: b.project.stage, characters: b.project.characters, layouts: b.project.layouts };
  const ctx0 = { stage: a.project.stage, characters: a.project.characters, layouts: a.project.layouts };
  const r1 = createSlideResolver((id) => b.slides.get(id));
  const r0 = createSlideResolver((id) => a.slides.get(id));
  const out: string[] = [];
  for (const id of b.slides.keys()) {
    const map = merged[id];
    const original = r0.resolve(ctx0, id).slide;
    const expected = map ? remapIds(original, { objects: new Map(Object.entries(map)) }) : original;
    const d = compareWithOriginal(expected, r1.resolve(ctx, id).slide, {
      stage: ctx.stage,
      isLayoutObject: (x) => layoutIds.has(x),
      touchReach: touchReachPt(a.project),
    });
    if (d.length && out.length < 10) out.push(`${id}: ${d[0]?.detail ?? ''}`);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Na página
// ---------------------------------------------------------------------------

type Hooks = Record<string, (...a: unknown[]) => unknown>;

function hook<T>(page: Page, name: string, ...a: unknown[]): Promise<T> {
  return page.evaluate(
    ({ name, a }) => {
      const h = (window as unknown as { __vnboboEditor: { compact?: Hooks } }).__vnboboEditor.compact;
      if (!h) throw new Error('sem os ganchos da compactação');
      return (h[name] as (...x: unknown[]) => unknown)(...a);
    },
    { name, a },
  ) as Promise<T>;
}

async function waitLoaded(page: Page): Promise<void> {
  await page.waitForFunction(
    () => {
      type Doc = { project: { chapters: { sections: { slides: string[] }[] }[] }; slides: Record<string, unknown> };
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): { doc: Doc | null; loading: unknown } } } }
      ).__vnboboEditor.store.getState();
      const doc = s.doc;
      return (
        !!doc &&
        s.loading === null &&
        doc.project.chapters.every((c) => c.sections.every((x) => x.slides.every((id) => !!doc.slides[id])))
      );
    },
    null,
    { timeout: 180_000 },
  );
  await page.waitForFunction(
    () => !!(window as unknown as { __vnboboEditor: { compact?: unknown } }).__vnboboEditor.compact,
    null,
    {
      timeout: 30_000,
    },
  );
}

const historyLength = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');

interface RunMeasure {
  load: number;
  detectSectionMs: number;
  detectChapterMs: number;
  runMs: number;
  sectionP95Ms: number;
  undoAllMs: number;
  redoAllMs: number;
  saveMs: number;
  compareMs: number;
  proposed: number;
  applied: number;
  excluded: number;
  sections: number;
  entries: number;
  bytes: { before: number; after: number };
}

async function oneRun(browser: Browser, base: string, game: string, copy: ProjectCopy, n: number): Promise<RunMeasure> {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  try {
    return await steps(page, base, game, copy, n);
  } catch (err) {
    await page.screenshot({ path: join(OUT, `${game}-${n}-falha.png`) }).catch(() => undefined);
    throw err;
  } finally {
    await ctx.close();
  }
}

async function steps(page: Page, base: string, game: string, copy: ProjectCopy, n: number): Promise<RunMeasure> {
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  const chapter = CHAPTER[game] as string;
  const tag = `${game} #${n}`;
  const load = await machineLoad(800);
  await page.goto(`${base}?project=local/${game}&chapter=${chapter}`);
  const opened = await waitOpened(page);
  check(opened.ok, `${tag}: abrir a cópia`, opened.errors);
  await waitLoaded(page);
  const disk0 = readDisk(copy.dir);

  // A. botão direito numa miniatura › Compactar falas… (em migração → Concluir migração…)
  const first = await st<string>(
    page,
    '(s, ch) => s.doc.project.chapters.find((c) => c.id === ch).sections.find((x) => x.slides.length).slides[0]',
    chapter,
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
  check(
    (await dlg.getAttribute('data-compact-window')) === 'migrating' &&
      (await dlg.textContent())?.includes('em migração') === true,
    `${tag} A: projeto importado "em migração" — a janela explica e oferece Concluir migração`,
  );
  await page.getByTestId('compact-conclude').click();
  await page.getByTestId('conclude-confirm').click();
  await page
    .locator('[data-compact-state="review"], [data-compact-state="empty"]')
    .first()
    .waitFor({ timeout: 120_000 });
  const meta = existsSync(join(copy.dir, 'editor.json'))
    ? JSON.parse(readFileSync(join(copy.dir, 'editor.json'), 'utf8'))
    : null;
  check(
    meta?.state === 'owned',
    `${tag} A: Concluir migração → editor.json "owned" no disco; a janela procurou sozinha`,
    meta,
  );
  const detectSectionMs = (await hook<number | null>(page, 'detectMs')) ?? NaN;

  // B. o capítulo inteiro: o que vai mudar ANTES (nada mudou ainda)
  const docBefore = await st<number>(page, '(s) => s.history.past.length');
  await dlg.getByRole('radio', { name: /O capítulo inteiro/ }).click();
  await page.locator('[data-compact-sections]').waitFor({ timeout: 120_000 });
  const proposed = Number(await page.locator('[data-compact-state="review"]').getAttribute('data-compact-proposed'));
  const detectChapterMs = (await hook<number | null>(page, 'detectMs')) ?? NaN;
  const layoutsShown = await page.locator('[data-compact-layout]').count();
  check(
    proposed > 0 && layoutsShown > 0 && docBefore === 0 && (await historyLength(page)) === 0,
    `${tag} B: o capítulo inteiro — ${proposed} slides propostos, ${layoutsShown} layout(s) a criar, nada mudou ainda`,
  );
  await hook(page, 'snapshot');
  if (n === 1) await page.screenshot({ path: join(OUT, `${game}-B-revisao.png`) });

  // C. Compactar
  await page.getByTestId('compact-run').click();
  await page.locator('[data-compact-state="done"]').waitFor({ timeout: 300_000 });
  const last = await hook<{
    runMs: number;
    detectMs: number;
    sections: { ref: string; status: string; slides: number; excluded: number; ms: number }[];
    summary: { slides: number; excluded: number; sections: number; bytes: { before: number; after: number } };
  }>(page, 'last');
  const entries = await historyLength(page);
  if (n === 1) await page.screenshot({ path: join(OUT, `${game}-C-relatorio.png`) });
  const appliedSections = last.sections.filter((x) => x.status === 'applied').length;
  const msg = await st<string>(page, '(s) => s.messages.at(-1)?.text ?? ""');
  check(
    entries === appliedSections && appliedSections > 0 && msg.startsWith('Falas compactadas:'),
    `${tag} C: ${last.summary.slides} slides compactados em ${appliedSections} seções = ${entries} entradas de desfazer; ${last.summary.excluded} deixados de fora pela conferência; a barra diz o resultado`,
    { entries, appliedSections, msg },
  );
  // C2. o foco fica DENTRO da janela depois de Compactar (os botões somem durante): na região viva do resultado
  const focusDone = await page.evaluate(() => {
    const a = document.activeElement as HTMLElement | null;
    return {
      inDialog: !!a?.closest('[role="dialog"]'),
      region: !!a?.matches('[data-compact-result-region]'),
      live: a?.getAttribute('aria-live') ?? null,
      tag: a?.tagName ?? null,
    };
  });
  check(
    focusDone.inDialog && focusDone.region && focusDone.live === 'polite',
    `${tag} C: depois de Compactar o foco fica na janela (região viva do resultado, aria-live polite)`,
    focusDone,
  );
  const sectionMs = last.sections
    .filter((x) => x.status === 'applied')
    .map((x) => x.ms)
    .sort((a, b) => a - b);

  // D. o palco resolvido de todo slide = o original
  const cmp = await hook<{ checked: number; diffs: string[]; ms: number }>(page, 'compare');
  check(
    cmp.diffs.length === 0 && cmp.checked > 0,
    `${tag} D: palco resolvido × original — ${cmp.checked} slides, 0 diferença`,
    cmp.diffs,
  );

  // E. Desfazer a compactação = o documento de antes; Ctrl+Y × N = o compactado de novo
  const undoAllMs = await page.evaluate(async () => {
    const t = performance.now();
    (document.querySelector('[data-testid="compact-undo"]') as HTMLButtonElement).click();
    await new Promise((r) => setTimeout(r, 0));
    return performance.now() - t;
  });
  await page.getByText(/Compactação desfeita/).waitFor({ timeout: 60_000 });
  check(
    await hook<boolean>(page, 'equalsSnapshot'),
    `${tag} E: Desfazer a compactação → o documento IGUAL ao de antes`,
  );
  // pelo TECLADO: o Desfazer sumiu, o foco voltou à região ("Compactação desfeita") e o Esc fecha a janela
  const focusUndone = await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
  await page.keyboard.press('Escape');
  await dlg.waitFor({ state: 'detached', timeout: 15_000 });
  check(focusUndone, `${tag} E: depois de desfazer o foco continua na janela e o Esc a fecha`);
  await page.locator('[data-testid="slide-canvas"]').click({ position: { x: 5, y: 5 } });
  const redoAllMs = await page.evaluate(async (n) => {
    const s = (window as unknown as { __vnboboEditor: { store: { getState(): { redo(): boolean } } } }).__vnboboEditor
      .store;
    const t = performance.now();
    for (let i = 0; i < n; i++) s.getState().redo();
    return performance.now() - t;
  }, entries);
  const cmp2 = await hook<{ checked: number; diffs: string[] }>(page, 'compare');
  check(
    (await historyLength(page)) === entries && cmp2.diffs.length === 0,
    `${tag} E: refazer as ${entries} entradas → o compactado de novo, palco conferido (${cmp2.checked} slides)`,
    cmp2.diffs,
  );

  // F. Shift+F5 numa fala compactada
  const [pick] = await hook<{ slide: string; slot: string; text: string }[]>(page, 'sample', 1);
  if (pick) {
    await st(
      page,
      '(s, id) => { s.select({ slide: id, slides: [id], objects: [] }); s.setView({ focus: "canvas" }); }',
      pick.slide,
    );
    await page.waitForTimeout(300);
    await page.keyboard.press('Shift+F5');
    try {
      const box = page.locator(`[data-testid="preview-stage"] .nv-o[data-nv-id="${pick.slot}"]`).first();
      await box.waitFor({ timeout: 30_000 });
      await page.waitForTimeout(1500);
      const text = (await box.textContent()) ?? '';
      const want = pick.text.replace(/\s+/g, ' ').trim().slice(0, 12);
      check(
        text.replace(/\s+/g, ' ').includes(want),
        `${tag} F: Shift+F5 numa fala compactada — o jogador desenha a vaga com a fala ("${want}…")`,
        { text: text.slice(0, 80), want },
      );
    } catch (e) {
      await page.screenshot({ path: join(OUT, `${game}-preview-timeout.png`) });
      check(false, `${tag} F: Shift+F5 numa fala compactada`, String(e));
    }
    await page.keyboard.press('Escape');
    await page.locator('[data-testid="preview"]').waitFor({ state: 'detached', timeout: 15_000 });
  } else check(false, `${tag} F: nenhuma fala compactada com layout para o F5`);

  // G. Ctrl+B: o que foi gravado
  const changes = await hook<{ project: boolean; sections: string[] }>(page, 'changes');
  const merged = await hook<Record<string, Record<ObjectId, ObjectId>>>(page, 'merged');
  await page.keyboard.press('Control+b');
  const saved = await waitSaved(page, 180_000);
  const saveMs = await st<number>(page, '(s) => s.view.ext["io"]?.lastSave?.ms ?? NaN');
  const disk1 = readDisk(copy.dir);
  const errors = diskErrors(disk1);
  const changedFiles = [...disk1.bytes.keys()].filter((f) => disk1.bytes.get(f) !== disk0.bytes.get(f));
  check(
    saved && errors.length === 0 && changes.project && changes.sections.length === appliedSections,
    `${tag} G: Ctrl+B gravou ${changedFiles.length} arquivos (${changes.sections.length} seções + project.json); o disco válido com a F5 e íntegro`,
    { errors: errors.slice(0, 5), changes },
  );
  const stageDisk = diskStageDiffs(disk0, disk1, merged);
  check(
    stageDisk.length === 0,
    `${tag} G: palco resolvido DO DISCO × original — ${disk1.slides.size} slides, 0 diferença (fora da página)`,
    stageDisk,
  );
  const secBytes = (d: Disk): number =>
    [...d.bytes].filter(([f]) => f !== 'project.json' && f.includes(`/${chapter}/`)).reduce((s, [, b]) => s + b, 0);
  const bytes = { before: secBytes(disk0), after: secBytes(disk1) };

  // H. recarregar: abre igual
  const f5Before = await hook<{ linked: number; withLine: number; layouts: number }>(page, 'f5');
  await page.reload();
  const reopened = await waitOpened(page);
  await waitLoaded(page);
  const f5After = await hook<{ linked: number; withLine: number; layouts: number }>(page, 'f5');
  check(
    reopened.ok && JSON.stringify(f5After) === JSON.stringify(f5Before),
    `${tag} H: recarregar abre o compactado igual (${f5After.linked} vinculados, ${f5After.withLine} falas na linha, ${f5After.layouts} layouts)`,
    { f5Before, f5After, errors: reopened.errors },
  );

  // I. erros
  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  check(bad.length === 0, `${tag} I: 0 erros de console/HTTP`, bad.slice(0, 5));
  if (n === 1) {
    // a cópia compactada fica (privada) para o site e a fidelidade (`V07-site.ts`)
    const keep = join(OUT, game);
    // a junção das imagens que o `V07-site.ts` cria (se ficou de uma execução interrompida) sai ANTES: nunca
    // atravessar para o projeto original
    const link = join(keep, 'assets');
    if (existsSync(link) && lstatSync(link).isSymbolicLink()) unlinkSync(link);
    rmSync(keep, { recursive: true, force: true });
    mkdirSync(keep, { recursive: true });
    cpSync(copy.dir, keep, { recursive: true });
    writeFileSync(join(OUT, `${game}-merged.json`), `${JSON.stringify(merged)}\n`);
  }
  return {
    load,
    detectSectionMs: round1(detectSectionMs),
    detectChapterMs: round1(detectChapterMs),
    runMs: round1(last.runMs),
    sectionP95Ms: round1(sectionMs[Math.max(0, Math.ceil(sectionMs.length * 0.95) - 1)] ?? 0),
    undoAllMs: round1(undoAllMs),
    redoAllMs: round1(redoAllMs),
    saveMs: round1(saveMs),
    compareMs: round1(cmp.ms),
    proposed,
    applied: last.summary.slides,
    excluded: last.summary.excluded,
    sections: appliedSections,
    entries,
    bytes,
  };
}

// ---------------------------------------------------------------------------

const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
const copies: ProjectCopy[] = [];
try {
  for (const game of GAMES) {
    if (!existsSync(join(REPO_ROOT, 'local', 'projects', game, 'project.json'))) {
      console.log(`pulado: sem local/projects/${game}`);
      continue;
    }
    const runs: RunMeasure[] = [];
    for (let n = 1; n <= RUNS; n++) {
      const copy = copyLocalProject(game);
      copies.push(copy);
      const server = await startEditor({ build: true, server: copy.server });
      if (n === 1 && game === GAMES[0]) {
        const internal = scanBuild(server.outDir as string);
        check(internal.length === 0, 'I: nada de texto interno no JS do build', internal);
        report['buildMs'] = round1(server.buildMs ?? 0);
      }
      try {
        runs.push(await oneRun(browser, server.base, game, copy, n));
      } catch (e) {
        check(false, `${game} #${n}: o roteiro parou`, String((e as Error).stack ?? e));
      } finally {
        await server.close();
      }
    }
    const med = (k: keyof RunMeasure): number => median(runs.map((r) => r[k] as number));
    report[game] = {
      runs,
      median: {
        load: med('load'),
        detectSectionMs: med('detectSectionMs'),
        detectChapterMs: med('detectChapterMs'),
        runMs: med('runMs'),
        sectionP95Ms: med('sectionP95Ms'),
        undoAllMs: med('undoAllMs'),
        redoAllMs: med('redoAllMs'),
        saveMs: med('saveMs'),
        compareMs: med('compareMs'),
      },
    };
    console.log(`${game}: ${JSON.stringify((report[game] as { median: unknown }).median)}`);
  }
} finally {
  await browser.close();
  for (const c of copies) c.cleanup();
}
report['problems'] = problems;
report['ok'] = problems.length === 0;
report['finishedAt'] = new Date().toISOString();
writeFileSync(join(OUT, 'V07.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(
  problems.length
    ? `\n${problems.length} problema(s) — ${join(OUT, 'V07.json')}`
    : `\nV07 ok — ${join(OUT, 'V07.json')}`,
);
process.exit(problems.length ? 1 : 0);
