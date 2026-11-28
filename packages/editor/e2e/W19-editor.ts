/**
 * W19 — roteiro do CONSERTO do grupo editor no MICROSOFT EDGE, com o BUILD DE PRODUÇÃO e projetos SINTÉTICOS (Arquivo ›
 * Novo › "Novela visual" numa pasta temporária; imagens PNG geradas aqui — nada dos jogos), 1366×768:
 *
 * - REG3-01: Jogo › Ao Entrar/Sair do Slide › Se… senão › "Já visitou os slides…" FICA (com "Adicionar slide…") e monta
 *   o "visitou A, B e C" sem escrever a expressão; o mesmo slide de novo não entra;
 * - REG3-04: Excluir Slide citado na condição → o slide que ficou no lugar, SEM repetir;
 * - REG3-03: a fala (vaga do layout) em edição: Marcadores/Espaçamento desligados, com o motivo na dica;
 * - PPTX-08: fora do quiosque, Transições › "Ao clicar com o mouse" mostra o avanço por clique e deixa tirar; tirado, tocar
 *   no fundo do slide na prévia não avança;
 * - PPTX-07: num botão com a macro "Ignorada pelo jogo", o rádio "Hiperlink para:" troca a ação (e a barra diz o que saiu);
 * - autor-02: Novo Capítulo "Ao terminar <anterior>, seguir para este" + "liberar só depois…"; Renomear Capítulo › "Ao
 *   terminar"; na prévia, o toque no Fim do capítulo 1 leva ao 1º slide do capítulo 2;
 * - autor-04: "Escrever fala neste slide" põe o cursor na fala (o digitado entra);
 * - autor-01/05/08: a Mochila criada em Jogo › Variáveis + Inventário com as imagens trazidas "Do computador…" no próprio
 *   seletor; a lista ganha a tabela; "Dar item" oferece os itens; o Verificar sem "Texto pequeno no celular";
 * - autor-06: Substituir Tudo nas falas sem "Mudou também N slides vinculados";
 * - autor-07: Ctrl+L "A Travessia 1" (título do capítulo) acha e o Enter vai ao slide;
 * - autor-09: o Contador num slide de outro capítulo não sugere a variável do Capítulo 1;
 * - autor-10: 15 personagens novos (17 com Ana e Beto) = 17 cores;
 * - 0 erro de console/página/HTTP.
 *
 * Uso: `node packages/editor/e2e/W19-editor.ts [--headed]` (grava `local/.cache/editor/W19/W19-editor.json` e prints).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 2000) } : {}) });
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d ? ` — ${d.slice(0, 400)}` : ''}`);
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

const root = mkdtempSync(join(tmpdir(), 'vnbobo-w19-editor-'));
const local = join(root, 'local');
const files = join(root, 'files');
mkdirSync(local);
mkdirSync(files);
const IMAGES: readonly [string, string, readonly [number, number, number]][] = [
  ['Mapa', 'mapa', [200, 160, 60]],
  ['Chave', 'chave', [230, 200, 20]],
  ['Lanterna', 'lanterna', [60, 120, 200]],
];
for (const [, file, color] of IMAGES) writeFileSync(join(files, `${file}.png`), png(64, color));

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

async function thumb(page: Page, re: RegExp): Promise<void> {
  const o = page.getByRole('option', { name: re }).first();
  await o.scrollIntoViewIfNeeded();
  await o.click();
  await page.waitForTimeout(600);
}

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

async function newChapter(page: Page, title: string, lock: boolean): Promise<{ link: boolean | null }> {
  await tab(page, 'Página Inicial');
  await page
    .getByRole('button', { name: /^Seção/ })
    .first()
    .click();
  await page.waitForTimeout(300);
  await page.getByRole('menuitem', { name: /Novo Capítulo/ }).click();
  await page.waitForTimeout(500);
  const box = page.getByTestId('chapter-link-previous');
  const link = (await box.count()) ? await box.isChecked() : null;
  if (lock) await page.getByTestId('chapter-lock').check();
  await page.getByTestId('chapter-title').fill(title);
  await page.getByRole('button', { name: 'Criar', exact: true }).click();
  await page.waitForTimeout(800);
  return { link };
}

async function previewText(page: Page): Promise<string> {
  return (await page.locator('[data-testid="preview-stage"]').innerText()).replace(/\s+/g, ' ').slice(0, 80);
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

const server = await startEditor({ build: true, server: { roots: { local } } });
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 }, locale: 'pt-BR' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(server.base).origin });
  const page = await context.newPage();
  const problems = watchProblems(page);
  await newProject(page, server.base, 'Teste W19');
  const project = join(local, 'teste-w19');

  // --- REG3-01 / REG3-04 ----------------------------------------------------------------------------------------
  await section(page, 'REG3-01', async () => {
    await thumb(page, /^Slide 5: Fim/);
    await tab(page, 'Jogo');
    await page.getByRole('button', { name: 'Ao Entrar/Sair do Slide' }).first().click();
    await page.waitForTimeout(1000);
    const add = page.locator('button[data-add-action="onEnter"]');
    await add.scrollIntoViewIfNeeded();
    await add.click();
    await page.waitForTimeout(600);
    await page.getByRole('option', { name: 'Se… senão', exact: true }).click();
    await page.waitForTimeout(800);
    const mode = page.getByRole('combobox', { name: 'Se: tipo' });
    for (let i = 0; i < 2; i++) {
      await mode.scrollIntoViewIfNeeded();
      await mode.click();
      await page.waitForTimeout(400);
      await page.getByRole('option', { name: 'Já visitou os slides…', exact: true }).click();
      await page.waitForTimeout(800);
    }
    const shown = await mode.innerText();
    const adds = await page.getByRole('button', { name: 'Se: slides: adicionar' }).count();
    check(
      /Já visitou os slides…/.test(shown) && adds === 1,
      'REG3-01: "Já visitou os slides…" fica escolhido, com "Adicionar slide…"',
      { shown, adds },
    );
    await page.screenshot({ path: join(OUT, 'reg3-01-modo.png') });
    const picker = page.locator('[role=dialog][aria-label="Se: slides: adicionar"]');
    const addSlide = async (index: number): Promise<void> => {
      await page.getByRole('button', { name: 'Se: slides: adicionar' }).click();
      await page.waitForTimeout(600);
      await picker.getByRole('option').nth(index).click();
      await page.waitForTimeout(200);
      await picker.getByRole('button', { name: 'Usar este slide' }).click();
      await page.waitForTimeout(700);
    };
    // o slide de referência (Fim) sai; entram Primeira fala, Segunda fala e Escolha (índices 1–3); Escolha de novo não
    await addSlide(1);
    await addSlide(2);
    await addSlide(3);
    await page.getByRole('button', { name: 'Tirar Fim (slide 5)' }).click();
    await page.waitForTimeout(500);
    await addSlide(3);
    const cond = await st<string>(page, '(s) => s.doc.slides["cap1.s5"].onEnter?.[0]?.cond');
    data['reg3-01-cond'] = cond;
    check(
      cond === 'visited("cap1.s2") and visited("cap1.s3") and visited("cap1.s4")',
      'REG3-01: o "visitou A, B e C" montado pela interface (e o repetido não entra)',
      cond,
    );
    await page.screenshot({ path: join(OUT, 'reg3-01-tres-slides.png') });
  });

  await section(page, 'REG3-04', async () => {
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(1500);
    await thumb(page, /^Slide 3: Segunda fala/);
    await tab(page, 'Página Inicial');
    await page.getByRole('button', { name: 'Excluir Slide' }).first().click();
    await page.waitForTimeout(1500);
    const cond = await st<string>(page, '(s) => s.doc.slides["cap1.s5"].onEnter?.[0]?.cond');
    check(
      cond === 'visited("cap1.s2") and visited("cap1.s4")',
      'REG3-04: excluir um slide citado leva ao que ficou no lugar, sem repetir',
      cond,
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(800);
  });

  // --- REG3-03 ---------------------------------------------------------------------------------------------------
  await section(page, 'REG3-03', async () => {
    await thumb(page, /^Slide 2: Primeira fala/);
    await tab(page, 'Página Inicial');
    const c = await page.evaluate(() => {
      const r = document
        .querySelector('[data-testid="slide-canvas"] [data-nv-id="layout:fala/2"]')
        ?.getBoundingClientRect();
      return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
    });
    if (!c) throw new Error('sem a vaga da fala no palco');
    await page.mouse.dblclick(c.x, c.y);
    await page.waitForTimeout(800);
    await page.keyboard.press('Control+a');
    await page.waitForTimeout(300);
    const states = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          '[data-control="paragraph.bullets"] button, [data-control="paragraph.lineSpacing"]',
        ),
      ]
        .filter((e) => e.getBoundingClientRect().width > 0)
        .map((e) => e.getAttribute('aria-disabled') === 'true' || (e as HTMLButtonElement).disabled),
    );
    await page.locator('[data-control="paragraph.bullets"] button[aria-label="Marcadores"]:visible').first().hover();
    await page.waitForTimeout(1200);
    const tip = await page.evaluate(() =>
      [...document.querySelectorAll('[role=tooltip]')].map((e) => (e as HTMLElement).innerText).join(' | '),
    );
    check(
      states.length >= 3 && states.every(Boolean) && /A fala não tem parágrafo próprio/.test(tip),
      'REG3-03: na fala em edição, Marcadores e Espaçamento desligados e a dica diz por quê',
      { states },
    );
    await page.screenshot({ path: join(OUT, 'reg3-03-fala.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
  });

  // --- PPTX-07 / PPTX-08 (o projeto fora do quiosque e um botão com macro, gravados no arquivo) --------------------
  await section(page, 'PPTX-07/08', async () => {
    await page.keyboard.press('Control+b');
    await page.waitForTimeout(1500);
    const pj = JSON.parse(readFileSync(join(project, 'project.json'), 'utf8')) as {
      player: { kiosk: boolean };
      chapters: { sections: { file: string }[] }[];
    };
    pj.player.kiosk = false;
    writeFileSync(join(project, 'project.json'), JSON.stringify(pj, null, 2));
    const secFile = join(project, pj.chapters[0]!.sections[1]!.file);
    const sec = JSON.parse(readFileSync(secFile, 'utf8')) as {
      slides: { id: string; advance: unknown; objects: { id: string; on?: unknown }[] }[];
    };
    const esc = sec.slides.find((x) => x.id === 'cap1.s4')!;
    esc.advance = { onClick: true };
    esc.objects.find((o) => o.id === 'cap1.s4/3')!.on = {
      click: [{ do: 'unsupported', macro: 'MacroDoBotao', reason: 'sem regra no perfil' }],
    };
    writeFileSync(secFile, JSON.stringify(sec, null, 2));
    await page.goto(`${server.base}?project=local/teste-w19&slide=cap1.s4`);
    await waitOpened(page);
    await page.waitForTimeout(1500);
    // PPTX-08: Transições › Ao clicar com o mouse
    await tab(page, 'Transições');
    const box = page.locator('[data-control="advance.onClick"]:visible').first();
    const before = await box.isChecked();
    await page.screenshot({ path: join(OUT, 'pptx-08-transicoes.png') });
    await box.click();
    await page.waitForTimeout(500);
    const adv = await st<unknown>(page, '(s) => s.doc.slides["cap1.s4"].advance');
    check(
      before && JSON.stringify(adv) === '{"onClick":false}',
      'PPTX-08: "Ao clicar com o mouse" mostra o avanço por clique e tira',
      { before, adv },
    );
    await page.keyboard.press('Shift+F5');
    await page.waitForSelector('[data-testid="preview-stage"] .nv-stage', { timeout: 30_000 });
    await page.waitForTimeout(1500);
    const stage = (await page.locator('[data-testid="preview-stage"]').boundingBox())!;
    const t0 = await previewText(page);
    await page.mouse.click(stage.x + 30, stage.y + stage.height - 30);
    await page.waitForTimeout(1800);
    const t1 = await previewText(page);
    check(t0 === t1 && /para onde vamos/.test(t1), 'PPTX-08: sem ele, tocar no fundo não avança', { t0, t1 });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
    // PPTX-07: o rádio num botão com a macro importada
    await st(
      page,
      "(s) => { s.select({ slide: 'cap1.s4', slides: ['cap1.s4'], objects: ['cap1.s4/3'] }); s.setView({ focus: 'canvas' }); }",
    );
    await page.waitForTimeout(400);
    await tab(page, 'Jogo');
    await page
      .getByRole('button', { name: /Configurações de Ação/ })
      .first()
      .click();
    await page.waitForTimeout(1000);
    await page.getByText('Hiperlink para:', { exact: true }).click();
    await page.waitForTimeout(800);
    const click = await st<unknown>(page, '(s) => s.doc.slides["cap1.s4"].objects.find(o => o.id === "cap1.s4/3").on');
    const msg = await st<string>(page, '(s) => s.messages.at(-1)?.text');
    check(
      JSON.stringify(click) === '{"click":[{"do":"next"}]}' &&
        /Saiu da lista: "Ignorada pelo jogo: MacroDoBotao/.test(msg),
      'PPTX-07: "Hiperlink para:" troca a macro "Ignorada pelo jogo" e a barra diz',
      { click, msg },
    );
    await page.screenshot({ path: join(OUT, 'pptx-07-acao.png') });
    await page.keyboard.press('Escape');
  });

  // --- autor-02 / autor-04 --------------------------------------------------------------------------------------
  await section(page, 'autor-02', async () => {
    await thumb(page, /^Slide 5: Fim/);
    const a = await newChapter(page, 'A Travessia', true);
    const b = await newChapter(page, 'O Retorno', false);
    const flow = await st<{
      fim: unknown;
      chapters: { id: string; start: string; unlockWhen?: string }[];
      trav: unknown;
    }>(
      page,
      '(s) => { const c = s.doc.project.chapters; return { fim: s.doc.slides["cap1.s5"].advance.tapActions, chapters: c.map(x => ({ id: x.id, start: x.start, unlockWhen: x.unlockWhen })), trav: s.doc.slides[c[1].start].advance.tapActions }; }',
    );
    data['autor-02-flow'] = flow;
    const [, trav, ret] = flow.chapters;
    check(
      a.link === true &&
        b.link === true &&
        JSON.stringify(flow.fim) === JSON.stringify([{ do: 'completeChapter' }, { do: 'goto', slide: trav?.start }]) &&
        JSON.stringify(flow.trav) === JSON.stringify([{ do: 'completeChapter' }, { do: 'goto', slide: ret?.start }]) &&
        trav?.unlockWhen === 'completed("cap1")',
      'autor-02: Novo Capítulo liga o fim do anterior a ele e trava até terminar o anterior',
      flow,
    );
    // Renomear Capítulo no 1: as duas opções
    await thumb(page, /^Slide 5: Fim/);
    await tab(page, 'Página Inicial');
    await page
      .getByRole('button', { name: /^Seção/ })
      .first()
      .click();
    await page.waitForTimeout(300);
    await page.getByRole('menuitem', { name: /Renomear Capítulo/ }).click();
    await page.waitForTimeout(600);
    const radios = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="chapter-at-end"] input[type=radio]')].map(
        (e) => (e as HTMLInputElement).value + ((e as HTMLInputElement).checked ? '*' : ''),
      ),
    );
    await page.screenshot({ path: join(OUT, 'autor-02-renomear.png') });
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    check(radios.join(',') === 'title,next*', 'autor-02: Renomear Capítulo › "Ao terminar" mostra a escolha', radios);
    // na prévia: tocar no Fim do capítulo 1 leva ao capítulo 2
    await thumb(page, /^Slide 5: Fim/);
    await page.keyboard.press('Shift+F5');
    await page.waitForSelector('[data-testid="preview-stage"] .nv-stage', { timeout: 30_000 });
    await page.waitForTimeout(1800);
    const stage = (await page.locator('[data-testid="preview-stage"]').boundingBox())!;
    await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height / 2);
    await page.waitForTimeout(2500);
    const at = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="preview-stage"] .nv-slide')].map((e) =>
        e.getAttribute('data-nv-slide'),
      ),
    );
    check(at.includes(trav?.start ?? '?'), 'autor-02: na prévia, o toque no Fim do capítulo 1 vai ao capítulo 2', at);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1200);
  });

  await section(page, 'autor-04', async () => {
    const start = await st<string>(page, '(s) => s.doc.project.chapters[1].start');
    await st(
      page,
      `(s) => { s.select({ slide: '${start}', slides: ['${start}'], objects: [] }); s.setView({ focus: 'slides' }); }`,
    );
    await page.waitForTimeout(500);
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
    await page.keyboard.type('Ola mundo');
    await page.waitForTimeout(1500);
    const line = await st<{ runs: { text: string }[] } | null>(page, `(s) => s.doc.slides['${start}'].line ?? null`);
    check(
      line?.runs.map((r) => r.text).join('') === 'Ola mundo',
      'autor-04: "Escrever fala neste slide" põe o cursor na fala (o digitado entra)',
      line,
    );
    await page.screenshot({ path: join(OUT, 'autor-04-fala.png') });
  });

  // --- autor-01 / autor-05 / autor-08 -----------------------------------------------------------------------------
  await section(page, 'autor-01', async () => {
    await page.keyboard.press('Escape');
    await thumb(page, /^Slide 4: Escolha/);
    await st(page, "(s) => s.setView({ taskPane: 'variables' })");
    await page.waitForTimeout(600);
    await page.getByTestId('new-variable').getByRole('textbox').first().click();
    await page.evaluate(
      (t) => navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([t], { type: 'text/plain' }) })]),
      'Mochila\tLista\t\tJogo todo\r\nCoragem\tNúmero\t3\tJogo todo\r\nPlacar\tNúmero\t0\tCapítulo 1\r\nPistas\tNúmero\t0\tA Travessia\r\n',
    );
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(800);
    await st(page, '(s) => s.setView({ taskPane: null })');
    await tab(page, 'Inserir');
    await page.getByRole('button', { name: 'Componentes', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Inventário/ }).click();
    const inv = page.getByRole('dialog', { name: 'Inventário', exact: true });
    await inv.waitFor();
    const emptyText: string[] = [];
    for (const [i, [name, file]] of IMAGES.entries()) {
      await inv.getByRole('button', { name: 'Item', exact: true }).click();
      await inv.getByRole('textbox', { name: `Nome do item ${i + 1}` }).fill(name);
      await inv.getByRole('button', { name: `Imagem do item ${i + 1}…` }).click();
      const picker = page.getByTestId('project-image-picker');
      await picker.waitFor();
      if (i === 0) emptyText.push((await picker.innerText()).replace(/\s+/g, ' '));
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        picker.getByTestId('project-image-import').click(),
      ]);
      await chooser.setFiles(join(files, `${file}.png`));
      await picker.waitFor({ state: 'detached' });
      await page.waitForTimeout(300);
    }
    check(
      /Nenhuma imagem no projeto ainda/.test(emptyText[0] ?? ''),
      'autor-05: o seletor sem imagens oferece "Do computador…" (e as 3 entraram por ele)',
      emptyText[0],
    );
    await page.screenshot({ path: join(OUT, 'autor-01-inventario.png') });
    await inv.getByRole('button', { name: 'OK', exact: true }).click();
    await inv.waitFor({ state: 'detached' });
    await page.waitForTimeout(800);
    const v = await st<{ itemTable?: string; max?: number }>(
      page,
      '(s) => s.doc.project.variables.find(v => v.name === "Mochila")',
    );
    check(!!v.itemTable && v.max === 8, 'autor-01: a Mochila criada antes ganha a tabela do Inventário', v);
    await st(
      page,
      "(s) => { s.select({ slide: 'cap1.s4', slides: ['cap1.s4'], objects: ['cap1.s4/4'] }); s.setView({ focus: 'canvas' }); }",
    );
    await page.waitForTimeout(400);
    await tab(page, 'Jogo');
    await page
      .getByRole('button', { name: /Configurações de Ação/ })
      .first()
      .click();
    await page.waitForTimeout(1000);
    await page.getByRole('checkbox', { name: 'Dar item:' }).check();
    await page.waitForTimeout(600);
    await page
      .getByRole('combobox', { name: 'Dar item: item' })
      .or(page.getByRole('button', { name: 'Dar item: item' }))
      .first()
      .click();
    await page.waitForTimeout(500);
    const opts = await page.evaluate(() =>
      [...document.querySelectorAll('[role=option], [role=menuitem], [role=menuitemradio]')]
        .filter((e) => e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().x > 900)
        .map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').trim()),
    );
    check(
      ['Mapa', 'Chave', 'Lanterna'].every((n) => opts.includes(n)),
      'autor-01: "Dar item" oferece os itens',
      opts,
    );
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: 'Verificar Jogo' }).first().click();
    await page.waitForTimeout(2500);
    const text = await page.evaluate(() => document.body.innerText);
    check(!/Texto pequeno/.test(text), 'autor-08: o Verificar não acusa "Texto pequeno no celular" na Mochila nova');
    await page.screenshot({ path: join(OUT, 'autor-08-verificar.png') });
  });

  // --- autor-09 -------------------------------------------------------------------------------------------------
  await section(page, 'autor-09', async () => {
    await page.keyboard.press('Escape');
    const start = await st<string>(page, '(s) => s.doc.project.chapters[2].start');
    await st(
      page,
      `(s) => { s.select({ slide: '${start}', slides: ['${start}'], objects: [] }); s.setView({ focus: 'slides' }); }`,
    );
    await page.waitForTimeout(500);
    await tab(page, 'Inserir');
    await page.getByRole('button', { name: 'Componentes', exact: true }).click();
    await page.getByRole('menuitem', { name: /^Contador/ }).click();
    const dlg = page.getByRole('dialog', { name: 'Contador', exact: true });
    await dlg.waitFor();
    const shown = await dlg.getByRole('combobox', { name: 'Variável' }).innerText();
    await page.screenshot({ path: join(OUT, 'autor-09-contador.png') });
    await dlg.getByRole('button', { name: 'Cancelar', exact: true }).click();
    check(shown !== 'Placar', 'autor-09: o Contador em "O Retorno" não sugere "Placar" (do Capítulo 1)', shown);
  });

  // --- autor-06 / autor-07 --------------------------------------------------------------------------------------
  await section(page, 'autor-06', async () => {
    await page.keyboard.press('Escape');
    await thumb(page, /^Slide 2: Primeira fala/);
    await page.keyboard.press('Control+u');
    await page.waitForTimeout(400);
    await page.locator('#nv-find-query').fill('fala');
    await page.locator('#nv-find-replace').fill('linha');
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /^Substituir Tudo/ }).click();
    await page.waitForTimeout(2000);
    const msgs = await st<string[]>(page, '(s) => s.messages.slice(-2).map(m => m.text)');
    check(
      msgs.some((m) => /substituídas em/.test(m)) && !msgs.some((m) => /vinculad/.test(m)),
      'autor-06: Substituir Tudo nas falas sem "Mudou também N slides vinculados"',
      msgs,
    );
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(800);
  });

  await section(page, 'autor-07', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+l');
    await page.waitForTimeout(400);
    await page.locator('#nv-find-query').fill('A Travessia 1');
    await page.waitForTimeout(600);
    const listed = await page.evaluate(() =>
      [...(document.querySelector('[data-testid=find-pane]')?.querySelectorAll('[role=option]') ?? [])]
        .slice(0, 2)
        .map((o) => (o as HTMLElement).innerText.replace(/\s+/g, ' ')),
    );
    await page.screenshot({ path: join(OUT, 'autor-07-localizar.png') });
    await page.locator('#nv-find-query').press('Enter');
    await page.waitForTimeout(600);
    const sel = await st<string>(page, '(s) => s.selection.slide');
    const start = await st<string>(page, '(s) => s.doc.project.chapters[1].start');
    check(
      /^A Travessia · Slide 1/.test(listed[0] ?? '') && sel === start,
      'autor-07: Ctrl+L "A Travessia 1" acha pelo título e o Enter vai ao slide',
      { listed, sel },
    );
    await page.keyboard.press('Escape');
  });

  // --- autor-10 -------------------------------------------------------------------------------------------------
  await section(page, 'autor-10', async () => {
    await tab(page, 'Jogo');
    await page.getByRole('button', { name: 'Personagens', exact: true }).first().click();
    await page.getByTestId('characters-dialog').waitFor();
    for (let i = 0; i < 15; i++) {
      await page.getByTestId('character-add').click();
      await page.waitForTimeout(120);
    }
    await page.screenshot({ path: join(OUT, 'autor-10-personagens.png') });
    await page.getByTestId('characters-close').click();
    const colors = await st<string[]>(page, '(s) => s.doc.project.characters.map(c => (c.color ?? "").toUpperCase())');
    data['autor-10-colors'] = colors;
    check(colors.length === 17 && new Set(colors).size === 17, 'autor-10: 17 personagens, 17 cores', colors);
  });

  const real = problems.filter((p) => !/slider-vertical/.test(p));
  check(real.length === 0, '0 erro de console/página/HTTP', real);
} finally {
  await browser.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
  writeFileSync(join(OUT, 'W19-editor.json'), JSON.stringify({ checks, data }, null, 2));
}
const failed = checks.filter((c) => !c.ok);
console.log(`\nW19 editor: ${checks.length - failed.length}/${checks.length} ok`);
process.exit(failed.length ? 1 : 0);
