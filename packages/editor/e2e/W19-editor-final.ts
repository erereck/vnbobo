/**
 * W19 — roteiro da CORREÇÃO FINAL do grupo editor no MICROSOFT EDGE, com o BUILD DE PRODUÇÃO e um projeto SINTÉTICO
 * (Arquivo › Novo › "Novela visual" numa pasta temporária; imagens PNG geradas aqui — nada dos jogos), 1366×768. O
 * fluxo do próprio achado do verificador:
 *
 * - autor-02 (major): Novo Capítulo "A Travessia" (seguir + trava) e "O Retorno" (seguir) com as opções padrão; DEPOIS
 *   Layout › Caixa padrão + "Escrever fala neste slide" no slide em branco de A Travessia, 5 falas pelo Modo Roteiro, um
 *   passo de movimento (ele só GUARDA a ligação: avança sozinho), a fala depois dele (Ctrl+Enter, que a recebe) e um
 *   Novo Slide. Só o último slide de A marca o capítulo e segue para O Retorno; Ctrl+Z/Ctrl+Y levam a ligação junto; na
 *   prévia (Do Começo do Jogo › Novo Jogo, tocando) o caminho passa por TODAS as falas de A antes de O Retorno; o
 *   Verificar não acusa slide inalcançável em A Travessia;
 * - autor-02: Renomear Capítulo diz para onde o jogo vai — F8.04 (regra normativa da F8_DESENHO §1): num jogo SEM
 *   `import`, todo fim sem `returnTo` vai à tela de título, então os 3 capítulos dizem "Voltar à tela de título";
 * - autor-02 (trava): na prévia, Capítulos mostra "A Travessia (bloqueado)" desligado e "Abrir mesmo assim (prévia)";
 * - autor-08: Inventário com "Chave dourada", "Lanterna velha", "Bilhete de trem" e "Mapa" — na prévia da Mochila cada
 *   nome cabe na etiqueta (2 linhas) e o Verificar não acusa "Texto pequeno no celular";
 * - 0 erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/W19-editor-final.ts [--headed]` (grava `local/.cache/editor/W19/W19-editor-final.json`
 * e prints).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Page } from 'playwright-core';
import { FOREGROUND_ARGS, launchEdge, outDirFor, startEditor, waitOpened, watchProblems } from './support.ts';

const HEADED = process.argv.includes('--headed');
const OUT = outDirFor('W19');
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const data: Record<string, unknown> = {};
const check = (ok: boolean, name: string, detail?: unknown): void => {
  const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
  checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 3000) } : {}) });
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d ? ` — ${d.slice(0, 500)}` : ''}`);
};

// --- PNG sintético (cor sólida) ------------------------------------------------------------------------------------
const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC[(c ^ b) & 255] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, body: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const td = Buffer.concat([Buffer.from(type), body]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, c]);
}
function png(size: number, [r, g, b]: readonly [number, number, number]): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = size * 3 + 1;
  const raw = Buffer.alloc(row * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) raw.set([r, g, b], y * row + 1 + x * 3);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const root = mkdtempSync(join(tmpdir(), 'vnbobo-w19-final-'));
const local = join(root, 'local');
const files = join(root, 'files');
mkdirSync(local);
mkdirSync(files);
const ITEMS: readonly [string, string, readonly [number, number, number]][] = [
  ['Chave dourada', 'chave', [230, 200, 20]],
  ['Lanterna velha', 'lanterna', [60, 120, 200]],
  ['Bilhete de trem', 'bilhete', [200, 80, 80]],
  ['Mapa', 'mapa', [200, 160, 60]],
];
for (const [, file, color] of ITEMS) writeFileSync(join(files, `${file}.png`), png(64, color));

// --- ajudantes -----------------------------------------------------------------------------------------------------
const st = <T>(page: Page, fn: string, arg?: unknown): Promise<T> =>
  page.evaluate(
    ({ f, a }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      return JSON.parse(JSON.stringify(new Function('s', 'a', `return (${f})(s, a);`)(s, a) ?? null)) as unknown;
    },
    { f: fn, a: arg },
  ) as Promise<T>;

const tab = async (page: Page, name: string): Promise<void> => {
  await page.getByRole('tab', { name, exact: true }).first().click();
  await page.waitForTimeout(300);
};

const selectSlide = async (page: Page, id: string): Promise<void> => {
  await st(
    page,
    `(s) => { s.select({ slide: '${id}', slides: ['${id}'], objects: [] }); s.setView({ focus: 'slides' }); }`,
  );
  await page.waitForTimeout(400);
};

async function newProject(page: Page, base: string, name: string): Promise<void> {
  await page.goto(base);
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: 'Novo', exact: true }).first().click();
  await page.waitForTimeout(800);
  await page.getByText('Novela visual', { exact: true }).click();
  await page.getByLabel('Nome do jogo').fill(name);
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  const opened = await waitOpened(page);
  if (!opened.ok) throw new Error(`abrir: ${JSON.stringify(opened.errors)}`);
  await page.waitForTimeout(1500);
}

async function sectionMenu(page: Page, item: RegExp): Promise<void> {
  await tab(page, 'Página Inicial');
  await page
    .getByRole('button', { name: /^Seção/ })
    .first()
    .click();
  await page.waitForTimeout(300);
  await page.getByRole('menuitem', { name: item }).click();
  await page.waitForTimeout(600);
}

async function newChapter(page: Page, title: string, lock: boolean): Promise<{ link: boolean | null }> {
  await sectionMenu(page, /Novo Capítulo/);
  const box = page.getByTestId('chapter-link-previous');
  const link = (await box.count()) ? await box.isChecked() : null;
  if (lock) await page.getByTestId('chapter-lock').check();
  await page.getByTestId('chapter-title').fill(title);
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.waitForTimeout(800);
  return { link };
}

async function section(page: Page, name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    check(false, `${name}: o roteiro não chegou ao fim`, (e as Error).message.split('\n')[0]);
    for (let i = 0; i < 3; i++) await page.keyboard.press('Escape').catch(() => undefined);
    await page.waitForTimeout(500);
  }
}

interface ChapterState {
  id: string;
  title: string;
  start: string;
  slides: string[];
  /** Os slides do capítulo com "Marcar capítulo concluído" nas ações do toque. */
  completing: string[];
  /** Ações do toque do último slide. */
  endTap: unknown;
}
const chapters = (page: Page): Promise<ChapterState[]> =>
  st<ChapterState[]>(
    page,
    `(s) => s.doc.project.chapters.map((c) => { const slides = c.sections.flatMap((x) => x.slides); return { id: c.id, title: c.title, start: c.start, slides, completing: slides.filter((id) => (s.doc.slides[id]?.advance.tapActions ?? []).some((a) => a.do === 'completeChapter')), endTap: s.doc.slides[slides[slides.length - 1]]?.advance.tapActions ?? null }; })`,
  );

const previewAt = (page: Page): Promise<string | null> =>
  st<string | null>(page, '(s) => s.view.ext.preview?.at ?? null');
const previewText = (page: Page): Promise<string> =>
  page.evaluate(() => (document.querySelector('[data-testid="preview"]') as HTMLElement | null)?.innerText ?? '');

async function openFromStart(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await tab(page, 'Apresentação de Slides');
  await page
    .getByRole('button', { name: /Do Começo do Jogo/ })
    .first()
    .click();
  await page.locator('[data-testid="preview-stage"]').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1800);
}

const server = await startEditor({ build: true, server: { roots: { local } } });
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'pt-BR' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(server.base).origin });
  const page = await context.newPage();
  const problems = watchProblems(page);
  await newProject(page, server.base, 'Final W19');
  let trav: ChapterState | undefined;
  let ret: ChapterState | undefined;
  /** O passo de movimento posto no fim de A Travessia. */
  let stepId: string | undefined;

  // --- autor-02: o fluxo do achado ----------------------------------------------------------------------------------
  await section(page, 'autor-02 fluxo', async () => {
    await selectSlide(page, 'cap1.s5');
    const a = await newChapter(page, 'A Travessia', true);
    const b = await newChapter(page, 'O Retorno', false);
    [, trav, ret] = await chapters(page);
    check(
      a.link === true && b.link === true && !!trav && !!ret,
      'autor-02: Novo Capítulo com "seguir" marcado por padrão',
      { a, b },
    );
    // a 1ª fala no slide em branco (Layout › Caixa padrão + "Escrever fala neste slide")
    await selectSlide(page, trav!.start);
    await tab(page, 'Página Inicial');
    await page
      .getByRole('button', { name: /^Layout/ })
      .first()
      .click();
    await page.waitForTimeout(400);
    await page
      .getByRole('menuitemradio', { name: /Caixa padrão/ })
      .or(page.getByRole('menuitem', { name: /Caixa padrão/ }))
      .first()
      .click();
    await page.waitForTimeout(500);
    await page.getByRole('tab', { name: 'Fala' }).click();
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Escrever fala neste slide' }).click();
    await page.waitForTimeout(600);
    await page.keyboard.type('Começo do capítulo antes do anoitecer.');
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape');
    // 5 falas pelo Modo Roteiro, coladas depois da 1ª
    await tab(page, 'Jogo');
    await page.locator('[data-command="speech.script"]:visible').first().click();
    await page.getByTestId('script-view').waitFor();
    await page.waitForTimeout(600);
    const row = page.locator(`[data-testid="script-list"] [data-slide="${trav!.start}"]`);
    if (!(await row.locator('[data-testid="script-edit"]').count()))
      await row.locator('[data-testid="script-text"]').click();
    await page.waitForTimeout(300);
    await page.getByTestId('script-edit').focus();
    await page.keyboard.press('End');
    await page.evaluate(
      (t) => navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }) })]),
      'Ana: Já é tarde.\nBeto: Ainda dá tempo.\nAna: O barco sai às oito.\nBeto: Então vamos.\nAna: Segura a lanterna.',
    );
    await page.keyboard.press('Control+v');
    await page.getByTestId('script-paste-dialog').waitFor({ timeout: 30_000 });
    await page.getByTestId('script-paste-apply').click();
    await page.getByTestId('script-paste-dialog').waitFor({ state: 'detached', timeout: 60_000 });
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: 'Voltar ao Normal' }).click();
    await page.waitForTimeout(800);
    // um PASSO de movimento no fim (Jogo › Novo passo de movimento) e a fala seguinte (Ctrl+Enter): o passo avança
    // sozinho, então só GUARDA a ligação, e a fala depois dele a recebe (V08-salve: falas, passo, falas)
    let now = await chapters(page);
    const fifth = now[1]!.slides[now[1]!.slides.length - 1]!;
    await selectSlide(page, fifth);
    await tab(page, 'Jogo');
    await page.locator('[data-command="speech.newStep"]:visible').first().click();
    await page.waitForTimeout(900);
    const withStep = (await chapters(page))[1]!;
    stepId = withStep.slides[withStep.slides.length - 1]!;
    const stepBar = await st<string[]>(page, '(s) => s.messages.slice(-4).map((m) => m.text)');
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(700);
    await page.keyboard.type('Depois do passo, a conversa continua.');
    await page.waitForTimeout(700);
    await page.keyboard.press('Escape');
    now = await chapters(page);
    const lastLine = now[1]!.slides[now[1]!.slides.length - 1]!;
    check(
      withStep.slides.length === 7 &&
        JSON.stringify(withStep.completing) === JSON.stringify([stepId]) &&
        stepBar.some((m) => /avança sozinho/.test(m)) &&
        now[1]!.slides.length === 8 &&
        JSON.stringify(now[1]!.completing) === JSON.stringify([lastLine]),
      'autor-02: o passo de movimento no fim GUARDA a ligação e a fala seguinte (Ctrl+Enter) a recebe',
      { step: withStep.completing, bar: stepBar, completing: now[1]!.completing, slides: now[1]!.slides.length },
    );
    // Novo Slide depois da última fala
    await selectSlide(page, lastLine);
    await tab(page, 'Página Inicial');
    await page.locator('[data-command="slide.new"]:visible').first().click();
    await page.waitForTimeout(800);
    now = await chapters(page);
    trav = now[1];
    ret = now[2];
    const last = trav!.slides[trav!.slides.length - 1]!;
    data['autor-02-chapters'] = now;
    check(
      trav!.slides.length === 9 &&
        JSON.stringify(trav!.completing) === JSON.stringify([last]) &&
        JSON.stringify(trav!.endTap) === JSON.stringify([{ do: 'completeChapter' }, { do: 'goto', slide: ret!.start }]),
      'autor-02: depois das 5 falas e do Novo Slide, SÓ o último slide de A Travessia marca o capítulo e segue para O Retorno',
      { slides: trav!.slides.length, completing: trav!.completing, endTap: trav!.endTap },
    );
    // Ctrl+Z / Ctrl+Y levam a ligação junto
    await selectSlide(page, last);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(700);
    const undone = (await chapters(page))[1]!;
    await page.keyboard.press('Control+y');
    await page.waitForTimeout(700);
    const redone = (await chapters(page))[1]!;
    check(
      undone.slides.length === 8 &&
        JSON.stringify(undone.completing) === JSON.stringify([undone.slides[7]]) &&
        JSON.stringify(redone.completing) === JSON.stringify([last]),
      'autor-02: Ctrl+Z devolve a ligação à última fala; Ctrl+Y leva de novo ao slide novo',
      { undone: undone.completing, redone: redone.completing },
    );
  });

  // --- autor-02: jogando do começo na prévia -----------------------------------------------------------------------
  await section(page, 'autor-02 prévia', async () => {
    await openFromStart(page);
    await page.getByRole('button', { name: 'Novo Jogo' }).click();
    await page.waitForTimeout(1500);
    const path: string[] = [String(await previewAt(page))];
    for (let i = 0; i < 40; i++) {
      const go = page.locator('[data-testid="preview-stage"]').getByText('Ir ao parque');
      if ((await go.count()) && (await go.first().isVisible())) {
        const b = (await go.first().boundingBox())!;
        await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
      } else {
        const box = (await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox())!;
        await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3);
      }
      await page.waitForTimeout(1100);
      const at = String(await previewAt(page));
      if (at !== path[path.length - 1]) path.push(at);
      if (at === ret!.start || /Novo Jogo/.test(await previewText(page))) break;
    }
    data['autor-02-path'] = path;
    // o passo de movimento passa sozinho (~1 s de Morph) e pode cair entre duas leituras: fica fora da comparação
    const seen = path.filter((id) => id !== stepId);
    const from = seen.indexOf('cap1.s5');
    const expected = ['cap1.s5', ...trav!.slides, ret!.start].filter((id) => id !== stepId);
    check(
      from >= 0 && JSON.stringify(seen.slice(from, from + expected.length)) === JSON.stringify(expected),
      'autor-02: na prévia (Do Começo do Jogo, tocando), TODAS as falas de A Travessia antes de O Retorno',
      { path: path.map((p) => p.slice(-8)), expected: expected.map((p) => p.slice(-8)) },
    );
    await page.screenshot({ path: join(OUT, 'final-autor-02-previa.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  });

  // --- autor-02 (trava): a tela Capítulos da prévia ------------------------------------------------------------------
  await section(page, 'autor-02 trava', async () => {
    await openFromStart(page);
    await page.getByRole('button', { name: 'Capítulos' }).first().click();
    await page.waitForTimeout(800);
    const caps = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="preview"] button')]
        .filter((b) => b.getBoundingClientRect().width > 0)
        .map(
          (b) =>
            (b as HTMLElement).innerText.replace(/\n/g, ' ') +
            ((b as HTMLButtonElement).disabled ? ' [desligado]' : ''),
        ),
    );
    data['autor-02-capitulos'] = caps;
    await page.screenshot({ path: join(OUT, 'final-autor-02-capitulos.png') });
    check(
      caps.includes('A Travessia (bloqueado) [desligado]') &&
        caps.includes('Abrir mesmo assim (prévia)') &&
        caps.includes('Capítulo 1') &&
        caps.includes('O Retorno'),
      'autor-02: a tela Capítulos da prévia mostra A Travessia travada (e o autor ainda abre)',
      caps,
    );
    await page.getByRole('button', { name: 'Abrir mesmo assim (prévia)' }).click();
    await page.waitForTimeout(2000);
    const at = await previewAt(page);
    check(at === trav!.start, 'autor-02: "Abrir mesmo assim" abre A Travessia na prévia', at);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  });

  // --- autor-02: Renomear Capítulo diz para onde o jogo vai ----------------------------------------------------------
  await section(page, 'autor-02 renomear', async () => {
    const texts: string[] = [];
    for (const id of ['cap1.s1', trav!.start, ret!.start]) {
      await selectSlide(page, id);
      await sectionMenu(page, /Renomear Capítulo/);
      texts.push((await page.getByRole('dialog').last().innerText()).replace(/\n+/g, ' | '));
      await page.screenshot({ path: join(OUT, `final-autor-02-renomear-${texts.length}.png`) });
      await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
      await page.waitForTimeout(400);
    }
    data['autor-02-renomear'] = texts;
    check(
      /Voltar à tela de título/.test(texts[0] ?? '') &&
        /Voltar à tela de título/.test(texts[1] ?? '') &&
        !/começo do jogo/.test(texts[1] ?? '') &&
        /slide 9, o último/.test(texts[1] ?? '') &&
        /último capítulo da história\. Ao terminar: voltar à tela de título/.test(texts[2] ?? ''),
      'autor-02: Renomear Capítulo — sem import, todo fim sem returnTo volta à tela de título (F8.04)',
      texts,
    );
  });

  // --- autor-08: nomes compridos na Mochila ----------------------------------------------------------------------------
  await section(page, 'autor-08', async () => {
    await page.keyboard.press('Escape');
    await selectSlide(page, 'cap1.s2');
    await tab(page, 'Inserir');
    await page.getByRole('button', { name: 'Componentes', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Inventário/ }).click();
    const inv = page.getByRole('dialog', { name: 'Inventário', exact: true });
    await inv.waitFor();
    for (const [i, [name, file]] of ITEMS.entries()) {
      await inv.getByRole('button', { name: 'Item', exact: true }).click();
      await inv.getByRole('textbox', { name: `Nome do item ${i + 1}` }).fill(name);
      await inv.getByRole('button', { name: `Imagem do item ${i + 1}…` }).click();
      const picker = page.getByTestId('project-image-picker');
      await picker.waitFor();
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        picker.getByTestId('project-image-import').click(),
      ]);
      await chooser.setFiles(join(files, `${file}.png`));
      await picker.waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
    }
    await inv.getByRole('button', { name: 'OK', exact: true }).click();
    await inv.waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
    const msgs = await st<string[]>(page, '(s) => s.messages.slice(-2).map((m) => m.text)');
    check(!msgs.some((m) => /não cabe/.test(m)), 'autor-08: nomes de até 15 letras em 2 palavras não têm aviso', msgs);
    const table = await st<string>(page, '(s) => s.doc.project.tables[0].id');
    const keys = await st<string[]>(page, `(s) => Object.keys(s.doc.data['${table}'])`);
    const list = await st<string>(page, "(s) => s.doc.project.variables.find((v) => v.type === 'list').name");
    const hud = await st<string>(page, '(s) => s.doc.project.chapters[0].hud.slide');
    const mochila = await st<string>(
      page,
      `(s) => s.doc.slides['${hud}'].objects.find((o) => o.name === 'Mochila').id`,
    );
    // prévia no slide: a lista com os 4 itens (Depuração) e a Mochila aberta
    await selectSlide(page, 'cap1.s2');
    await page.keyboard.press('Shift+F5');
    await page.locator('[data-testid="preview-stage"] .nv-stage').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Depuração' }).click();
    await page.waitForTimeout(600);
    const field = page.locator(`input[aria-label="${list}"]`).first();
    await field.fill(JSON.stringify(keys));
    await field.press('Enter');
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: 'Depuração' }).click();
    await page.waitForTimeout(400);
    const btn = (await page
      .locator(`[data-testid="preview-stage"] .nv-o[data-nv-id="${mochila}"]`)
      .first()
      .boundingBox())!;
    await page.mouse.click(btn.x + btn.width / 2, btn.y + btn.height / 2);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: join(OUT, 'final-autor-08-mochila.png') });
    const labels = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="preview-stage"] .nv-label')]
        .filter((e) => (e as HTMLElement).innerText.trim() && e.getBoundingClientRect().width > 0)
        .map((e) => {
          const box = e.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(e);
          const text = range.getBoundingClientRect();
          return {
            t: (e as HTMLElement).innerText.replace(/\n/g, '⏎'),
            box: [Math.round(box.left), Math.round(box.top), Math.round(box.right), Math.round(box.bottom)],
            text: [Math.round(text.left), Math.round(text.top), Math.round(text.right), Math.round(text.bottom)],
            lines: range.getClientRects().length,
          };
        }),
    );
    data['autor-08-labels'] = labels;
    const named = labels.filter((l) => ITEMS.some(([n]) => l.t.replace(/⏎/g, ' ') === n));
    check(
      named.length === 4 &&
        named.every((l) => l.text[2]! <= l.box[2]! + 1 && l.text[3]! <= l.box[3]! + 1 && l.text[0]! >= l.box[0]! - 1),
      'autor-08: na prévia da Mochila, os 4 nomes (2 linhas) ficam dentro da etiqueta — nada por cima da fileira de baixo',
      labels,
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  });

  // --- o Verificar ------------------------------------------------------------------------------------------------------
  await section(page, 'Verificar', async () => {
    await page.keyboard.press('Escape');
    await tab(page, 'Jogo');
    await page.locator('[data-command="game.verify"]:visible').first().click();
    await page.waitForTimeout(2500);
    const text = await page.evaluate(() => document.body.innerText);
    data['verificar'] = text.slice(0, 4000);
    await page.screenshot({ path: join(OUT, 'final-verificar.png') });
    check(
      !/A Travessia · Slide \d+ sempre vai para/.test(text) && !/Texto pequeno/.test(text),
      'Verificar: sem slide inalcançável em A Travessia e sem "Texto pequeno no celular"',
    );
  });

  const real = problems.filter((p) => !/slider-vertical/.test(p));
  check(real.length === 0, '0 erro de console/página/HTTP', real);
} finally {
  await browser.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
  writeFileSync(join(OUT, 'W19-editor-final.json'), JSON.stringify({ checks, data }, null, 2));
}
const failed = checks.filter((c) => !c.ok);
console.log(`\nW19 editor (correção final): ${checks.length - failed.length}/${checks.length} ok`);
process.exit(failed.length ? 1 : 0);
