/**
 * Roteiro de ENGENHARIA do E14 (PLANO_F4, seção E14 — "suíte Playwright no Edge") sobre o BUILD DE PRODUÇÃO e uma
 * CÓPIA do SUB importado (`copyLocalProject`: os JSON numa pasta temporária; as imagens do original, só leitura):
 *
 * 1. abrir o ep3 (`?project=local/subteste&chapter=ep3`): abertura sem erro, 1º slide no palco;
 * 2. EDITAR o texto de uma fala (duplo clique na caixa, Ctrl+End, digitar, Esc);
 * 3. MOVER (arrastar), GIRAR (Alt+→ = 15°) e REDIMENSIONAR (alça do canto) um objeto;
 * 4. DUPLICAR o slide (Ctrl+D com o foco nas miniaturas) e DESFAZER (Ctrl+Z) — só a duplicação sai;
 * 5. SALVAR (Ctrl+B) e conferir o DISCO: a seção do slide com o texto e a pose novos, sem a cópia, o projeto válido
 *    (formato + integridade) e, como o SUB está "em migração", o `patches/editor.json` com as correções;
 *    5b. Ctrl+B SEM Esc, com o texto EM EDIÇÃO (o verificador da W7 achou a tecla engolida pelo ProseMirror): o
 *    disco tem o digitado, sem alteração pendente, e a edição continua;
 * 6. REABRIR (página nova) e conferir o que voltou do disco;
 * 7. F5 (início do ep3) e jogar até o próximo slide (toques no palco da prévia); Shift+F5 no slide editado mostra o
 *    texto novo; Esc volta;
 * 8. 0 erros de console/HTTP (fora os arquivos OPCIONAIS da persistência).
 *
 * Uso: `node packages/editor/e2e/E14-engineering.ts [--headed] [--run <n>]` (`e2e/run-all.ts` roda 3 vezes seguidas).
 * Sem `local/projects/subteste`, termina com "pulado" (o roteiro é sobre o jogo importado).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import {
  checkProjectIntegrity,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import {
  clickThumb,
  E14_OUT,
  machineLoad,
  OPTIONAL_404,
  Report,
  selection,
  slideIds,
  slideJson,
  st,
  waitSaved,
  type Json,
} from './E14-lib.ts';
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
const RUN = args.indexOf('--run') >= 0 ? (args[args.indexOf('--run') + 1] ?? '1') : '1';
const NAME = `engineering-${RUN}`;
const report = new Report(NAME);
const MARK = ` (E14 ${RUN})`;

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'))) {
  report.check(true, 'pulado: sem local/projects/subteste');
  report.write();
  process.exit(0);
}

const plain = (o: Json | undefined): string =>
  ((o?.['text'] as { paragraphs?: { runs: { text: string }[] }[] } | undefined)?.paragraphs ?? [])
    .map((p) => p.runs.map((r) => r.text).join(''))
    .join('\n');

interface Target {
  slide: string;
  text: string;
  object: string;
}

/** O 1º slide do ep3 com uma caixa de texto de topo (fala) e um objeto de topo grande o bastante para as alças. */
const findTarget = (page: Page): Promise<Target | null> =>
  st<Target | null>(
    page,
    `(s) => {
      const ids = s.doc.project.chapters.find((c) => c.id === 'ep3').sections.flatMap((x) => x.slides);
      const plain = (o) => (o.text?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('');
      for (const id of ids) {
        const slide = s.doc.slides[id];
        if (!slide || slide.hidden) continue;
        const top = slide.objects.filter((o) => !o.hidden && !o.locked);
        const text = top.find((o) => o.kind === 'shape' && plain(o).length >= 12 && o.w >= 120 && !o.on);
        // o objeto de CIMA no próprio centro (nada de topo por cima dele ali): o clique o pega
        const all = slide.objects;
        const free = (o) => {
          const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
          return all.slice(all.indexOf(o) + 1).every((u) => u.hidden || cx < u.x || cx > u.x + u.w || cy < u.y || cy > u.y + u.h);
        };
        const obj = [...top].reverse().find((o) => o !== text && (o.kind === 'image' || o.kind === 'shape') && o.w >= 80 && o.h >= 80 && o.w <= 700 && o.h <= 400 && !o.on && !o.rot && free(o));
        if (text && obj) return { slide: id, text: text.id, object: obj.id };
      }
      return null;
    }`,
  );

const editingText = (page: Page): Promise<string | null> => st(page, '(s) => s.view.editingText');
const objectOf = async (page: Page, slide: string, id: string): Promise<Json | undefined> =>
  ((await slideJson(page, slide))['objects'] as Json[]).find((o) => o['id'] === id);
const box = async (page: Page, id: string) =>
  page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`).first().boundingBox();

const copy = copyLocalProject('subteste');
const editor = await startEditor({ build: true, server: copy.server });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
let current: Page | null = null;
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  current = page;
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  const url = `${editor.base}?project=local/subteste&chapter=ep3`;

  // 1. abrir
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForSelector('[data-testid="slide-canvas"] .nv-slide', { timeout: 60_000 });
  const firstMs = Date.now() - t0;
  const opened = await waitOpened(page);
  const openedMs = Date.now() - t0;
  const start = await st<string>(page, '(s) => s.doc.project.chapters.find((c) => c.id === "ep3").start');
  report.check(
    opened.ok && (await selection(page)).slide === start,
    `1: ep3 aberto (1º slide em ${firstMs} ms, tudo em ${openedMs} ms), no início do capítulo`,
    opened.errors,
  );
  const target = await findTarget(page);
  if (!target) throw new Error('nenhum slide do ep3 com fala e objeto');
  report.set('target', target);
  const before = await slideIds(page);

  // 2. editar o texto de uma fala
  await clickThumb(page, target.slide);
  const tb = await box(page, target.text);
  if (!tb) throw new Error('caixa de texto fora do palco');
  await page.mouse.dblclick(tb.x + tb.width / 2, tb.y + tb.height / 2);
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
      ).__vnboboEditor.store.getState().view.editingText !== null,
    null,
    { timeout: 10_000 },
  );
  const editing = await editingText(page);
  await page.keyboard.press('Control+End');
  await page.keyboard.type(MARK);
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
      ).__vnboboEditor.store.getState().view.editingText === null,
  );
  let newText = plain(await objectOf(page, target.slide, target.text));
  report.check(
    editing === target.text && newText.includes(MARK.trim()),
    '2: duplo clique na fala, Ctrl+End, digitar, Esc → o texto novo no documento',
    { editing, newText: newText.slice(-80) },
  );

  // 3. mover, girar e redimensionar um objeto
  const o0 = (await objectOf(page, target.slide, target.object)) as Json;
  const ob = await box(page, target.object);
  if (!ob) throw new Error('objeto fora do palco');
  const cx = ob.x + ob.width / 2;
  const cy = ob.y + ob.height / 2;
  await page.mouse.click(cx, cy);
  const picked = (await selection(page)).objects;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 20, cy + 10, { steps: 4 });
  await page.mouse.move(cx + 40, cy + 20, { steps: 4 });
  await page.mouse.up();
  const o1 = (await objectOf(page, target.slide, target.object)) as Json;
  await page.keyboard.press('Alt+ArrowRight');
  await page.waitForTimeout(150);
  const o2 = (await objectOf(page, target.slide, target.object)) as Json;
  const se = await page.locator('[data-handle="se"]').first().boundingBox();
  if (!se) throw new Error('sem a alça do canto');
  const hx = se.x + se.width / 2;
  const hy = se.y + se.height / 2;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  await page.mouse.move(hx + 15, hy + 10, { steps: 4 });
  await page.mouse.move(hx + 30, hy + 20, { steps: 4 });
  await page.mouse.up();
  const o3 = (await objectOf(page, target.slide, target.object)) as Json;
  const n = (o: Json, k: string): number => Number(o[k] ?? 0);
  report.set('pose', {
    before: { x: o0['x'], y: o0['y'], w: o0['w'], h: o0['h'], rot: o0['rot'] ?? 0 },
    moved: { x: o1['x'], y: o1['y'] },
    rotated: o2['rot'],
    resized: { w: o3['w'], h: o3['h'] },
  });
  report.check(
    picked[0] === target.object &&
      n(o1, 'x') > n(o0, 'x') &&
      n(o1, 'y') > n(o0, 'y') &&
      Math.abs(n(o2, 'rot') - (n(o0, 'rot') + 15)) < 0.01 &&
      n(o3, 'w') > n(o2, 'w') &&
      n(o3, 'h') > n(o2, 'h'),
    '3: o objeto anda com o arrasto, gira 15° com Alt+→ e cresce pela alça do canto',
    { picked },
  );

  // 4. duplicar o slide e desfazer só a duplicação
  await clickThumb(page, target.slide);
  await page.keyboard.press('Control+d');
  await page.waitForTimeout(300);
  const afterDup = await slideIds(page);
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const afterUndo = await slideIds(page);
  const keptText = plain(await objectOf(page, target.slide, target.text));
  const keptPose = (await objectOf(page, target.slide, target.object)) as Json;
  report.check(
    afterDup.length === before.length + 1 &&
      afterUndo.length === before.length &&
      JSON.stringify(afterUndo) === JSON.stringify(before) &&
      keptText === newText &&
      keptPose['w'] === o3['w'] &&
      keptPose['rot'] === o3['rot'],
    '4: Ctrl+D na faixa duplica; Ctrl+Z desfaz só a duplicação (texto e pose ficam)',
    { before: before.length, afterDup: afterDup.length, afterUndo: afterUndo.length },
  );

  // 5. salvar e conferir o disco
  const tSave = Date.now();
  await page.keyboard.press('Control+b');
  const saved = await waitSaved(page);
  const saveMs = Date.now() - tSave;
  const project = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as Project;
  const sectionOf = project.chapters.flatMap((c) => c.sections).find((s) => s.slides.includes(target.slide));
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as SectionFile),
  );
  const file = sections.find((f) => f.slides.some((s) => s.id === target.slide));
  const diskSlide = file?.slides.find((s) => s.id === target.slide) as unknown as Json | undefined;
  const diskText = plain((diskSlide?.['objects'] as Json[] | undefined)?.find((o) => o['id'] === target.text));
  const diskObj = (diskSlide?.['objects'] as Json[] | undefined)?.find((o) => o['id'] === target.object);
  const errors: string[] = [];
  if (!validateProject(project).ok) errors.push('project.json inválido');
  for (const f of sections) if (!validateSectionFile(f, { f5: 'accept' }).ok) errors.push(`${f.section} inválida`);
  for (const i of checkProjectIntegrity(project, sections)) if (i.severity === 'error') errors.push(i.message);
  const patchPath = join(copy.dir, 'patches', 'editor.json');
  const patch = existsSync(patchPath) ? readFileSync(patchPath, 'utf8') : '';
  const editorJson = existsSync(join(copy.dir, 'editor.json'))
    ? (JSON.parse(readFileSync(join(copy.dir, 'editor.json'), 'utf8')) as Json)
    : null;
  report.set('save', {
    saveMs,
    section: sectionOf?.file,
    editorState: editorJson?.['state'],
    patchBytes: patch.length,
  });
  report.check(
    saved &&
      diskText === newText &&
      !!diskObj &&
      diskObj['x'] === o3['x'] &&
      diskObj['w'] === o3['w'] &&
      diskObj['rot'] === o3['rot'] &&
      project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides)).length === before.length &&
      errors.length === 0 &&
      editorJson?.['state'] === 'migrating' &&
      patch.includes(target.text),
    `5: Ctrl+B (${saveMs} ms) → no disco o texto e a pose novos, sem a cópia; projeto válido; "em migração" com o patch`,
    { errors: errors.slice(0, 5), diskText: diskText.slice(-60), editorState: editorJson?.['state'] },
  );

  // 5b. Ctrl+B SEM Esc: duplo clique na fala, Ctrl+End, digitar e Ctrl+B com o texto ainda em edição
  const MARK2 = ` [sem Esc ${RUN}]`;
  await clickThumb(page, target.slide);
  const tb2 = await box(page, target.text);
  if (!tb2) throw new Error('caixa de texto fora do palco (5b)');
  await page.mouse.dblclick(tb2.x + tb2.width / 2, tb2.y + tb2.height / 2);
  await page.waitForFunction(
    () =>
      (
        window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: unknown } } } } }
      ).__vnboboEditor.store.getState().view.editingText !== null,
    null,
    { timeout: 10_000 },
  );
  await page.keyboard.press('Control+End');
  await page.keyboard.type(MARK2);
  const t5b = Date.now();
  await page.keyboard.press('Control+b');
  const sectionPath = sectionOf ? join(copy.dir, sectionOf.file) : '';
  let onDisk = false;
  while (!onDisk && Date.now() - t5b < 10_000) {
    await page.waitForTimeout(100);
    onDisk = !!sectionPath && readFileSync(sectionPath, 'utf8').includes(MARK2.trim());
  }
  const ms5b = Date.now() - t5b;
  const clean5b = (await waitSaved(page, 5_000)) && !(await page.title()).includes('•');
  const editing5b = (await editingText(page)) === target.text;
  await page.keyboard.press('Escape');
  newText = plain(await objectOf(page, target.slide, target.text));
  report.check(
    onDisk && clean5b && editing5b && newText.endsWith(MARK2),
    `5b: Ctrl+B com o texto EM EDIÇÃO (sem Esc) grava em ${ms5b} ms — o digitado no disco, sem alteração pendente, a edição continua`,
    { onDisk, clean5b, editing5b, title: await page.title() },
  );

  // 6. reabrir
  const page2 = await ctx.newPage();
  current = page2;
  const seen2 = watchProblems(page2);
  await page2.goto(`${editor.base}?project=local/subteste&slide=${target.slide}`);
  const reopened = await waitOpened(page2);
  const backText = plain(await objectOf(page2, target.slide, target.text));
  const backObj = (await objectOf(page2, target.slide, target.object)) as Json;
  const dirty = await st<boolean>(page2, '(s) => s.isDirty()');
  report.check(
    reopened.ok && backText === newText && backObj['w'] === o3['w'] && backObj['rot'] === o3['rot'] && !dirty,
    '6: reaberto numa página nova — o texto e a pose voltam do disco, sem alteração pendente',
  );
  await page.close();

  // 7. F5 e jogar até o próximo slide; Shift+F5 no slide editado
  const previewAt = (): Promise<string | null> =>
    st(page2, '(s) => (s.view.ext["preview"] && s.view.ext["preview"].at) || null');
  const waitChange = async (from: string | null, ms = 15_000): Promise<string | null> => {
    const t = Date.now();
    let at = await previewAt();
    while ((at === from || at === null) && Date.now() - t < ms) {
      await page2.waitForTimeout(60);
      at = await previewAt();
    }
    return at;
  };
  const stageCenter = async (): Promise<{ x: number; y: number }> => {
    const b = (await page2.locator('[data-testid="preview-stage"] .nv-stage').boundingBox())!;
    return { x: b.x + b.width / 2, y: b.y + b.height * 0.45 };
  };
  await page2.locator('[data-testid="slide-canvas"]').focus();
  await page2.keyboard.press('F5');
  const first = await waitChange(null);
  const c = await stageCenter();
  let next: string | null = first;
  let taps = 0;
  for (; taps < 6 && next === first; taps++) {
    await page2.mouse.click(c.x, c.y);
    next = await waitChange(first, 2_500);
  }
  await page2.screenshot({ path: join(E14_OUT, `${NAME}-F5-proximo.png`) });
  await page2.keyboard.press('Escape');
  await page2.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  report.check(
    first === start && !!next && next !== first,
    `7: F5 começa no início do ep3 e ${taps} toque(s) levam ao próximo slide`,
    {
      first,
      next,
      taps,
    },
  );
  await clickThumb(page2, target.slide);
  await page2.keyboard.press('Shift+F5');
  const at = await waitChange(null);
  await page2.waitForTimeout(1200);
  const shownText = await page2.evaluate(
    () => document.querySelector('[data-testid="preview-stage"] .nv-slide')?.textContent ?? '',
  );
  // o texto pode estar no typewriter: um toque completa
  let shows = shownText.includes(MARK.trim());
  if (!shows) {
    await page2.mouse.click(c.x, c.y);
    await page2.waitForTimeout(400);
    shows = (
      await page2.evaluate(() => document.querySelector('[data-testid="preview-stage"] .nv-slide')?.textContent ?? '')
    ).includes(MARK.trim());
  }
  await page2.screenshot({ path: join(E14_OUT, `${NAME}-shiftF5-editado.png`) });
  await page2.keyboard.press('Escape');
  await page2.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  report.check(at === target.slide && shows, '7: Shift+F5 no slide editado mostra o texto novo na prévia', { at });

  // 8. erros
  const problems = [...seen, ...seen2].filter((p) => !OPTIONAL_404.test(p));
  report.check(problems.length === 0, '8: 0 erros de console/HTTP', problems.slice(0, 8));
  report.set('loadAfter', await machineLoad());
  await ctx.close();
} catch (err) {
  await current?.screenshot({ path: join(E14_OUT, `${NAME}-falha.png`) }).catch(() => undefined);
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  copy.cleanup();
}
const out = report.write();
console.log(`\nE14 engenharia (${NAME}): ${out.passed}/${out.total} — ${out.path}`);
process.exit(out.ok ? 0 : 1);
