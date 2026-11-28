/**
 * Aceitação da F5 — critério (a) da V08 (docs/PLANO_F5.md, V08): **o capítulo de teste escrito NO EDITOR, sem duplicar**,
 * no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO (`e2e/support.ts`), com teclado, mouse e a área de transferência de
 * verdade e o CONTADOR de ações do E14 (`E14-lib.ts`: tecla de comando ou clique; o texto digitado é conteúdo). O store
 * pelo gancho de teste só para LER/conferir (e, onde o comentário diz, para pôr o foco num slide — o que a pessoa faria
 * clicando na miniatura). Tudo SINTÉTICO (nomes, textos, PNGs e WAVs gerados aqui).
 *
 * A. Arquivo › Novo › "Novela visual" (a camada de VN: layout "Caixa padrão") → "Capítulo de Teste".
 * B. Jogo › Personagens: Cora (nova) e as 4 imagens de cada um dos 3 (padrão + feliz/bravo/triste) por "Importar
 *    imagens…" (os arquivos `padrao.png`, `feliz.png`… — o nome vira a expressão).
 * C. Exibir › Slide Mestre: a vaga RETRATO na "Caixa padrão" (a expressão aparece) e dois modelos — Narração (NVL) e
 *    Conversa (chat) — pelo "Inserir modelo ▾".
 * D. Os sprites da Ana e do Beto no palco da 1ª fala (Inserir › Imagens, arrastados para os lados).
 * E. A cena ADV pela aba Fala: a 1ª e a 2ª fala do modelo reescritas e 14 falas pela Nova Fala (Enter; Ctrl+1/2/3 =
 *    falante) — **≤ 1 ação por fala do mesmo falante e ≤ 2 na troca** —, 3 com EXPRESSÃO (Mais ▾ › Expressão da fala…)
 *    e 3 **passos de movimento** (Jogo › Fala › Novo passo de movimento + arrastar o sprite; Ctrl+Enter continua).
 * F. Jogo › Modo Roteiro: **colar 30 falas de uma vez** (Ctrl+V com a área de transferência) → 1 entrada; o tempo.
 * G. Mais 2 passos de movimento no meio das falas coladas.
 * H. **O cenário muda no meio**: Design › Formatar Plano de Fundo (sólido, Azul Escuro) com "Daqui em diante" — as falas
 *    SEGUINTES acompanham, as de antes ficam (contado no palco resolvido).
 * I. **Restaurar herança**: "Só nesta fala" no seletor da barra + seta num sprite herdado; Formatar › Herança ›
 *    Restaurar → a fala volta a mostrar o que vem de cima.
 * J. Página Inicial › Novo Slide ▾ › Narração: uma página NVL de 6 falas (a 4ª com Página nova).
 * K. Novo Slide ▾ › Conversa: 5 mensagens de chat.
 * L. **A escolha com 2 ramos que voltam**: no slide de escolha do modelo, Novo Slide ▾ › Nova Fala na cena… (a cena
 *    ADV) e Enter: ramo A (2 falas), ramo B (2), a fala de volta; Ctrl+K nos 2 botões; Jogo › Eventos do slide na última
 *    do ramo A: "Ao tocar em qualquer lugar" → Ir para o slide… (a fala de volta).
 * M. **Música por zonas**: Inserir › Áudio + Reprodução › Reproduzir em Segundo Plano — "Tema" da 1ª fala até a última
 *    colada, "Noite" na narração (a conversa fica em silêncio).
 * N. **Desvincular** uma fala (menu da miniatura): o MESMO palco, agora com os objetos próprios.
 * O. Ctrl+B → o DISCO: formato (com a F5), integridade e `@vnbobo/verify` sem erro; **50+ falas, 0 objetos de palco
 *    copiados** (cada fala vinculada = só `line` + sobrescritas; a desvinculada de propósito à parte), **≤ 600 bytes
 *    por fala sem sobrescrita** (JSON canônico, do disco).
 * P. F5 (o capítulo do começo) e Apresentação de Slides › Ver como Celular (moldura 800 × 360).
 * Q. Jogo › Publicar → "Testar no navegador": o site abre e joga (Edge); o site e o projeto ficam guardados em
 *    `local/.cache/editor/V08/` para o `e2e/V08-play.ts` (Android emulado).
 * R. 0 erros de console/HTTP (fora os arquivos opcionais da persistência); nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V08-chapter.ts [--headed]`. Saída: `local/.cache/editor/V08/V08-chapter.json`.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from 'playwright-core';
import { serializeDocument, type Slide } from '@vnbobo/format';
import {
  actionCount,
  checkDisk,
  clickObject,
  clickThumb,
  dragScreen,
  flush,
  installCounter,
  makeWav,
  openSite,
  p95,
  pickInLinkDialog,
  ribbonCommand,
  ribbonTab,
  st,
  startNewGame,
  task,
  toClient,
  visible,
  waitSaved,
  type Json,
} from './E14-lib.ts';
import { hook, lineFamilies, machineLoad, OPTIONAL, stripOrder, V08_OUT, V08Report, type LineInfo } from './V08-lib.ts';
import {
  FOREGROUND_ARGS,
  launchEdge,
  measureInPage,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const report = new V08Report('V08-chapter');
const shot = (page: Page, name: string): Promise<Buffer> =>
  page.screenshot({ path: join(V08_OUT, `chapter-${name}.png`) });

type Who = 'ana' | 'beto' | 'cora';
const KEY: Record<Who, string> = { ana: 'Control+1', beto: 'Control+2', cora: 'Control+3' };
/** Quem fala nas 14 falas da cena ADV (depois das 2 do modelo, da Ana e do Beto). */
const ADV: readonly Who[] = [
  'ana',
  'ana',
  'beto',
  'cora',
  'cora',
  'ana',
  'beto',
  'beto',
  'ana',
  'cora',
  'ana',
  'beto',
  'beto',
  'ana',
];
const STEPS_AFTER = new Set([3, 7, 11]);
const EXPRESSION_AT: Record<number, string> = { 1: 'feliz', 5: 'bravo', 9: 'triste' };

/** PNG RGBA sintético de uma cor (nada dos jogos). */
function makePng(w: number, h: number, rgb: [number, number, number]): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      // um "corpo" simples: mais claro no meio
      const k = Math.abs(x - w / 2) < w / 4 ? 40 : 0;
      raw[i] = Math.min(255, rgb[0] + k);
      raw[i + 1] = Math.min(255, rgb[1] + k);
      raw[i + 2] = Math.min(255, rgb[2] + k);
      raw[i + 3] = 255;
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const COLORS: Record<Who, [number, number, number][]> = {
  ana: [
    [200, 70, 100],
    [230, 120, 140],
    [170, 40, 60],
    [140, 90, 120],
  ],
  beto: [
    [50, 110, 210],
    [90, 150, 240],
    [30, 70, 160],
    [80, 100, 140],
  ],
  cora: [
    [60, 140, 70],
    [100, 180, 110],
    [40, 100, 50],
    [90, 120, 95],
  ],
};
const IMAGE_NAMES = ['padrao', 'feliz', 'bravo', 'triste'] as const;

/** As 30 falas COLADAS (Ana/Beto/Cora com outras grafias, uma expressão). */
function pastedScript(): string {
  const names = ['Ana', 'Beto', 'Cora', 'ANA', 'beto', 'Córa'];
  const out: string[] = [];
  for (let i = 1; i <= 30; i++) {
    const n = names[i % names.length] as string;
    out.push(i === 7 ? `${n} (feliz): Fala colada ${i}, com expressão.` : `${n}: Fala colada ${i} do roteiro.`);
  }
  return out.join('\n');
}

// ---------------------------------------------------------------------------
// Ajudantes da página
// ---------------------------------------------------------------------------

const selected = (page: Page): Promise<string> => st<string>(page, '(s) => s.selection.slide');
const pastLen = (page: Page): Promise<number> => st<number>(page, '(s) => s.history.past.length');

/** O objeto do slide VISTO (resolvido) pelo gancho da V03. */
async function viewObject(page: Page, slide: string, id: string): Promise<Json | null> {
  const objs = await hook<Json[]>(page, 'speech', 'viewObjects', slide);
  return objs.find((o) => o['id'] === id) ?? null;
}

/** Arrasta um objeto do palco (pelo centro, em pt) por `dx`,`dy` pt. */
async function dragObject(page: Page, slide: string, id: string, dx: number, dy: number): Promise<void> {
  const o = await viewObject(page, slide, id);
  if (!o) throw new Error(`objeto ${id} fora do palco de ${slide}`);
  const cx = (o['x'] as number) + (o['w'] as number) / 2;
  const cy = (o['y'] as number) + (o['h'] as number) * 0.35;
  await dragScreen(page, await toClient(page, cx, cy), await toClient(page, cx + dx, cy + dy));
  await page.waitForTimeout(150);
}

/** O campo da fala (aba Fala), com o texto todo selecionado (Ctrl+T) — reescrever a fala do modelo. */
async function rewriteLine(page: Page, text: string): Promise<void> {
  await page.getByTestId('speech-text').click();
  await page.keyboard.press('Control+t');
  await page.keyboard.type(text);
}

/** Expressão da fala pela aba Fala (Mais ▾ › Expressão da fala… — ou a faixa de expressões, quando à vista). */
async function setExpression(page: Page, key: string): Promise<void> {
  const strip = page.locator('[data-testid="speech-expressions"] [data-pose]');
  if (await strip.count()) {
    await page.locator(`[data-testid="speech-expressions"] [data-pose="${key}"]`).first().click();
    return;
  }
  await page.getByTestId('speech-more').click();
  await page.getByRole('menuitem', { name: 'Expressão da fala…' }).click();
  await page.getByTestId('line-expression').locator(`[data-pose="${key}"]`).click();
  await page.getByTestId('line-expression').waitFor({ state: 'detached' });
}

/** Página nova (NVL): o botão da aba (área grande) ou Mais ▾ › Página nova. */
async function pageBreak(page: Page): Promise<void> {
  const btn = page.getByTestId('speech-page-break');
  if (await btn.count()) {
    await btn.first().click();
    return;
  }
  await page.getByTestId('speech-more').click();
  await page.getByRole('menuitemcheckbox', { name: /Página nova/ }).click();
  await page.keyboard.press('Escape');
}

/** Escolhe o alcance pelo seletor da barra de status. */
async function chooseScope(page: Page, label: RegExp): Promise<void> {
  await page.locator('[data-status-item="link.scope"] [data-control="link.scope"]').click();
  await page.getByRole('menuitemradio', { name: label }).click();
  await page.waitForTimeout(150);
}

/**
 * Slide Mestre › Inserir modelo ▾ › o modelo, como alguém com o MOUSE alcança (correção final da V08): a lista cabe na
 * janela (com os 12 modelos ela passava de 1.100 px e não rolava numa tela de notebook — o Playwright clicava fora da
 * área visível), a roda sobre a lista a rola até o item aparecer e o clique é dentro da janela. Devolve o que mediu.
 */
async function pickGalleryModel(page: Page, model: string): Promise<{ fits: boolean; wheels: number }> {
  await page.locator('[data-master-gallery]').click();
  const list = page.locator('[data-master-gallery-list]');
  await list.waitFor();
  const vh = await page.evaluate(() => window.innerHeight);
  const item = page.locator(`[role="menuitem"][data-model="${model}"]`);
  // o posicionamento do Fluent mede um quadro depois de abrir
  await page.waitForTimeout(150);
  const box = await list.boundingBox();
  const fits = !!box && box.y >= 0 && box.y + box.height <= vh + 1;
  let wheels = 0;
  for (; wheels < 30; wheels++) {
    const b = await item.boundingBox();
    if (b && b.y >= (box?.y ?? 0) && b.y + b.height <= Math.min(vh, (box?.y ?? 0) + (box?.height ?? vh)) + 1) break;
    if (!box) break;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await page.waitForTimeout(80);
  }
  const b = await item.boundingBox();
  if (!b || b.y < 0 || b.y + b.height > vh + 1)
    throw new Error(`o modelo ${model} não ficou dentro da janela (${vh} px)`);
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  return { fits, wheels };
}

/** Novo Slide ▾ (Página Inicial) › item. */
async function newSlideMenu(page: Page, item: string): Promise<void> {
  await ribbonTab(page, 'Página Inicial');
  await visible(page, '[data-control="slide.newMenu"]').click();
  await page.locator(item).first().click();
}

/** Áudio WAV pelo Inserir › Áudio e Reprodução › Reproduzir em Segundo Plano até `until`. */
async function backgroundMusic(page: Page, wav: string, until: string): Promise<void> {
  await ribbonTab(page, 'Inserir');
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'),
    visible(page, '[data-command="insert.audio"]').click(),
  ]);
  await chooser.setFiles(wav);
  await page.waitForFunction(
    () => {
      const s = (
        window as unknown as {
          __vnboboEditor: {
            store: {
              getState(): {
                doc: { slides: Record<string, { objects: { kind: string }[] }> };
                selection: { slide: string };
              };
            };
          };
        }
      ).__vnboboEditor.store.getState();
      return s.doc.slides[s.selection.slide]!.objects.some((o) => o.kind === 'media');
    },
    null,
    { timeout: 30_000 },
  );
  await ribbonCommand(page, 'Reprodução', 'playback.background');
  const dialog = page.getByRole('dialog', { name: 'Reproduzir em Segundo Plano' });
  await dialog.waitFor();
  const opt = dialog.locator(`[role="option"][data-slide="${until}"]`);
  if (!(await opt.count())) {
    await dialog.getByLabel('Procurar slide').fill(String(await slideNumber(page, until)));
  }
  await opt.first().scrollIntoViewIfNeeded();
  await opt.first().click();
  await dialog.getByRole('button', { name: 'OK' }).click();
  await dialog.waitFor({ state: 'detached' });
}

/** Número do slide na faixa do capítulo (o que a pessoa lê na miniatura). */
async function slideNumber(page: Page, id: string): Promise<number> {
  return (await stripOrder(page)).indexOf(id) + 1;
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

const projectsRoot = mkdtempSync(join(tmpdir(), 'vnbobo-v08-chapter-'));
const files = mkdtempSync(join(tmpdir(), 'vnbobo-v08-files-'));
const images: Record<Who, string[]> = { ana: [], beto: [], cora: [] };
for (const who of ['ana', 'beto', 'cora'] as const) {
  const d = join(files, who);
  mkdirSync(d);
  IMAGE_NAMES.forEach((n, i) => {
    const p = join(d, `${n}.png`);
    writeFileSync(p, makePng(240, 360, COLORS[who][i] as [number, number, number]));
    images[who].push(p);
  });
}
const wavTema = join(files, 'Tema.wav');
const wavNoite = join(files, 'Noite.wav');
writeFileSync(wavTema, makeWav(1500));
writeFileSync(wavNoite, makeWav(900));

const editor = await startEditor({ build: true, server: { roots: { local: projectsRoot } } });
report.set('buildMs', Math.round(editor.buildMs ?? 0));
const leaks = scanBuild(editor.outDir ?? '');
report.check(leaks.length === 0, 'R: nada de texto interno no JS do build', leaks);
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
const tasks: Record<string, { actions: number; ms: number; keys?: string[] }> = {};
let current: Page | null = null;
try {
  report.set('loadBefore', await machineLoad());
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const page = await ctx.newPage();
  current = page;
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: editor.base });
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(editor.base);
  await page.getByTestId('start-screen').waitFor({ timeout: 60_000 });
  await installCounter(page);

  // --- A. Novo projeto -------------------------------------------------------------------------------
  const a = await task(page, async () => {
    await page.getByTestId('backstage-new').click();
    await page.getByTestId('template-novela-visual').click();
    await page.getByLabel('Nome do jogo').click();
    await page.keyboard.type('Capítulo de Teste');
    await page.getByTestId('create-project').click();
    return waitOpened(page);
  });
  tasks['A-novo'] = { actions: a.actions, ms: a.ms };
  const id = await st<string>(page, '(s) => s.doc.project.id');
  const dir = join(projectsRoot, id);
  const layouts0 = await st<string[]>(page, '(s) => (s.doc.project.layouts ?? []).map((l) => l.id)');
  report.check(
    a.result.ok && layouts0.length === 1,
    `A: projeto "${id}" do modelo Novela visual, na camada de VN (layout ${layouts0.join(', ')})`,
    a.result,
  );

  // --- B. Personagens -------------------------------------------------------------------------------
  const b = await task(page, async () => {
    await ribbonCommand(page, 'Jogo', 'speech.characters');
    await page.getByTestId('characters-dialog').waitFor();
    await page.getByTestId('character-add').click();
    const made = await st<string>(page, '(s) => s.doc.project.characters.at(-1).id');
    const name = page.getByTestId(`character-name-${made}`);
    await name.press('Control+a');
    await page.keyboard.type('Cora');
    await page.keyboard.press('Enter');
    for (const who of ['ana', 'beto', made] as const) {
      await page.getByTestId(`character-pick-${who}`).click();
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        page.getByTestId('character-import').click(),
      ]);
      const key = who === 'ana' || who === 'beto' ? who : 'cora';
      await chooser.setFiles(images[key]);
      await page.waitForFunction(
        (cid) =>
          document.querySelectorAll(`[data-testid="character-images-${cid}"] [data-cell][data-filled="true"]`).length >=
          4,
        who,
        { timeout: 60_000 },
      );
    }
    await page.getByTestId('characters-close').click();
    await page.getByTestId('characters-dialog').waitFor({ state: 'detached' });
    return made;
  });
  tasks['B-personagens'] = { actions: b.actions, ms: b.ms };
  const chars = await st<Json[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.characters))');
  const cora = b.result;
  report.check(
    chars.length === 3 &&
      chars.every(
        (c) =>
          !!c['icon'] &&
          Object.keys((c['sprites'] as Json) ?? {})
            .sort()
            .join() === 'bravo,feliz,triste',
      ),
    `B: 3 personagens (Ana, Beto e ${chars[2]?.['name']}) com a imagem padrão e 3 expressões cada (Importar imagens…), ${b.actions} ações`,
    chars.map((c) => ({ id: c['id'], icon: c['icon'], sprites: Object.keys((c['sprites'] as Json) ?? {}) })),
  );

  // --- C. Slide Mestre: retrato + Narração + Conversa ----------------------------------------------------------
  await clickThumb(page, 'cap1.s2');
  const gallery: { model: string; fits: boolean; wheels: number }[] = [];
  const c = await task(page, async () => {
    await ribbonCommand(page, 'Exibir', 'view.master');
    const win = page.locator('[data-master-window]');
    await win.waitFor({ timeout: 20_000 });
    await page.locator('[data-insert-part="portrait"]').click();
    for (const model of ['narracao', 'conversa']) {
      const before = await win.getAttribute('data-master-window');
      gallery.push({ model, ...(await pickGalleryModel(page, model)) });
      await page.waitForFunction(
        (b) => document.querySelector('[data-master-window]')?.getAttribute('data-master-window') !== b,
        before,
      );
    }
    await page.locator('[data-master-close]').click();
    await win.waitFor({ state: 'detached' });
  });
  tasks['C-layouts'] = { actions: c.actions, ms: c.ms };
  const layouts = await st<Json[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.layouts ?? []))');
  const fala = layouts.find((l) => l['id'] === 'fala');
  const nvlLayout = layouts.find((l) => l['behavior'] === 'nvl')?.['id'] as string;
  const chatLayout = layouts.find((l) => l['behavior'] === 'chat')?.['id'] as string;
  report.check(
    !!nvlLayout &&
      !!chatLayout &&
      ((fala?.['slots'] as Json[]) ?? []).some((s) => s['role'] === 'portrait') &&
      gallery.every((g) => g.fits),
    `C: Slide Mestre — vaga Retrato na Caixa padrão + Narração (${nvlLayout}) + Conversa (${chatLayout}), ${c.actions} ações; Inserir modelo ▾ cabe na janela e rola com a roda (${gallery.map((g) => `${g.model}: ${g.wheels} giro(s)`).join(', ')})`,
    gallery,
  );

  // --- D. Sprites da Ana e do Beto no palco da 1ª fala -------------------------------------------------------
  const sprites: Record<'ana' | 'beto', string> = { ana: '', beto: '' };
  const d = await task(page, async () => {
    for (const [who, dx] of [
      ['ana', -300],
      ['beto', 300],
    ] as const) {
      await ribbonTab(page, 'Inserir');
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        visible(page, '[data-command="insert.image"]').click(),
      ]);
      await chooser.setFiles(images[who][0] as string);
      await page.waitForFunction(
        (n) => {
          const s = (
            window as unknown as {
              __vnboboEditor: { store: { getState(): { doc: { slides: Record<string, { objects: unknown[] }> } } } };
            }
          ).__vnboboEditor.store.getState();
          return (s.doc.slides['cap1.s2']?.objects.length ?? 0) >= n;
        },
        who === 'ana' ? 1 : 2,
      );
      const oid = await st<string>(page, '(s) => s.doc.slides["cap1.s2"].objects.at(-1).id');
      sprites[who] = oid;
      await dragObject(page, 'cap1.s2', oid, dx, -40);
    }
  });
  tasks['D-sprites'] = { actions: d.actions, ms: d.ms };
  const baseObjs = await st<Json[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.slides["cap1.s2"].objects))');
  const icons = Object.fromEntries(chars.map((ch) => [ch['id'], ch['icon']]));
  report.check(
    baseObjs.length === 2 &&
      (baseObjs[0]?.['image'] as Json)?.['asset'] === icons['ana'] &&
      (baseObjs[1]?.['image'] as Json)?.['asset'] === icons['beto'],
    'D: os sprites da Ana e do Beto no palco da 1ª fala (a imagem É a do personagem: Pose e balão a reconhecem)',
    baseObjs.map((o) => ({ id: o['id'], x: o['x'], asset: (o['image'] as Json)?.['asset'] })),
  );

  // --- E. Cena ADV: 2 falas do modelo + 14 pela Nova Fala, 3 expressões, 3 passos ------------------------------
  await clickThumb(page, 'cap1.s2');
  await page.getByRole('tab', { name: 'Fala' }).click();
  const e0 = await task(page, async () => {
    await rewriteLine(page, 'Ana: começa a cena de teste do capítulo.');
    await clickThumb(page, 'cap1.s3');
    await rewriteLine(page, 'Beto: e eu respondo do lado direito.');
  });
  tasks['E-modelo'] = { actions: e0.actions, ms: e0.ms };
  const perLine: { who: Who; swap: boolean; actions: number; keys: string[]; enter: number; afterStep: boolean }[] = [];
  const expressionActions: number[] = [];
  const stepActions: number[] = [];
  const steps: string[] = [];
  let previous: Who = 'beto';
  let afterStep = false;
  for (const [i, who] of ADV.entries()) {
    const before = await actionCount(page);
    await flush(page);
    const enter = await measureInPage(page, afterStep ? 'Control+Enter' : 'Enter');
    if (who !== previous) await page.keyboard.press(KEY[who]);
    await page.keyboard.type(`Fala ${i + 1} de ${who}: a cena continua.`);
    const after = await actionCount(page);
    perLine.push({
      who,
      swap: who !== previous,
      actions: after.n - before.n,
      keys: after.log.slice(before.log.length),
      enter: enter.storeMs,
      afterStep,
    });
    previous = who;
    afterStep = false;
    const ex = EXPRESSION_AT[i];
    if (ex) {
      await flush(page);
      const t = await task(page, () => setExpression(page, ex));
      expressionActions.push(t.actions);
      await page.getByTestId('speech-text').click();
      await page.keyboard.press('End');
    }
    if (STEPS_AFTER.has(i)) {
      await flush(page);
      const s = await task(page, async () => {
        await ribbonCommand(page, 'Jogo', 'speech.newStep');
        await page.waitForTimeout(200);
        const step = await selected(page);
        await dragObject(page, step, sprites.ana, 60, 0);
        return step;
      });
      steps.push(s.result);
      stepActions.push(s.actions);
      await page.locator('[data-testid="slide-canvas"]').focus();
      afterStep = true;
    }
  }
  await flush(page);
  const same = perLine.filter((l) => !l.swap);
  const swaps = perLine.filter((l) => l.swap);
  report.set('E_lines', {
    actionsPerLine: perLine.map((l) => l.actions),
    keysPerLine: perLine.map((l) => l.keys.join(' ')),
    newLineStoreP95: p95(perLine.map((l) => l.enter)),
    expressionActions,
    stepActions,
  });
  report.check(
    same.every((l) => l.actions <= 1),
    `E: ${same.length} falas do MESMO falante com ≤ 1 ação (${same.map((l) => l.actions).join(' ')})`,
  );
  report.check(
    swaps.every((l) => l.actions <= 2),
    `E: ${swaps.length} TROCAS de falante com ≤ 2 ações (${swaps.map((l) => l.actions).join(' ')})`,
  );
  report.check(
    steps.length === 3 && expressionActions.length === 3,
    `E: 3 expressões (${expressionActions.join('/')} ações cada, Mais ▾ › Expressão da fala…) e 3 passos de movimento (${stepActions.join('/')} ações: Novo passo + arrastar)`,
  );
  await shot(page, 'E-cena-adv');

  // --- F. Modo Roteiro: colar 30 falas -----------------------------------------------------------------------
  const lastAdv = await selected(page);
  const n0 = (await stripOrder(page)).length;
  const h0 = await pastLen(page);
  const f = await task(page, async () => {
    await ribbonCommand(page, 'Jogo', 'speech.script');
    await page.getByTestId('script-view').waitFor();
    if (!(await page.getByTestId('script-edit').count())) {
      await page.locator(`[data-testid="script-list"] [data-slide="${lastAdv}"] [data-testid="script-text"]`).click();
    }
    await page.getByTestId('script-edit').focus();
    await page.keyboard.press('End');
    await page.evaluate(async (text) => {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    }, pastedScript());
    await page.keyboard.press('Control+v');
    await page.getByTestId('script-paste-dialog').waitFor();
    const t0 = await page.evaluate(() => performance.now());
    await page.getByTestId('script-paste-apply').click();
    await page.getByTestId('script-paste-dialog').waitFor({ state: 'detached' });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const ms = (await page.evaluate(() => performance.now())) - t0;
    await page.keyboard.press('Escape');
    await ribbonCommand(page, 'Jogo', 'speech.script');
    await page.getByTestId('script-view').waitFor({ state: 'detached' });
    return ms;
  });
  const order1 = await stripOrder(page);
  const pasted = order1.slice(order1.indexOf(lastAdv) + 1, order1.indexOf(lastAdv) + 31);
  const pasteEntries = (await pastLen(page)) - h0;
  const pastedLines = (await lineFamilies(page)).filter((l) => pasted.includes(l.id));
  tasks['F-colar'] = { actions: f.actions, ms: f.ms };
  report.set('F_paste', { ms: Math.round(f.result), entries: pasteEntries, added: order1.length - n0 });
  report.check(
    order1.length - n0 === 30 && pasteEntries === 1 && pastedLines.length === 30 && pastedLines.every((l) => !!l.from),
    `F: Modo Roteiro — 30 falas coladas de uma vez = ${pasteEntries} entrada, todas vinculadas, clique em "Colar" → quadro em ${Math.round(f.result)} ms (${f.actions} ações)`,
  );

  // --- G. Mais 2 passos no meio das coladas ------------------------------------------------------------
  for (const k of [9, 19]) {
    await clickThumb(page, pasted[k] as string);
    const s = await task(page, async () => {
      await ribbonCommand(page, 'Jogo', 'speech.newStep');
      await page.waitForTimeout(200);
      const step = await selected(page);
      await dragObject(page, step, sprites.beto, -50, 0);
      return step;
    });
    steps.push(s.result);
    stepActions.push(s.actions);
  }
  const stepRaw = await Promise.all(
    steps.map((s) => st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', s)),
  );
  report.check(
    steps.length === 5 &&
      stepRaw.every(
        (s) =>
          (s['transition'] as Json)?.['type'] === 'morph' &&
          !s['line'] &&
          (s['objects'] as unknown[]).length === 0 &&
          !!s['overrides'],
      ),
    `G: 5 passos de movimento (Morph, sem fala, 0 objetos próprios, o sprite pela sobrescrita)`,
  );

  // --- H. O cenário muda no meio ("Daqui em diante") ---------------------------------------------------------
  const sceneryAt = pasted[15] as string;
  await clickThumb(page, sceneryAt);
  const bgOf = (ids: string[]): Promise<string[]> =>
    hook<unknown[]>(page, 'link', 'stages', ids).then((xs) =>
      xs.map((x) => JSON.stringify((JSON.parse(String(x)) as { background: unknown }).background)),
    );
  const h = await task(page, async () => {
    await ribbonCommand(page, 'Design', 'design.background');
    const pane = page.getByTestId('format-pane');
    await page.waitForSelector('[data-testid="format-pane"][data-format-mode="background"]');
    await pane.locator('input[data-fill-kind="solid"]').click();
    await pane.locator('button[aria-label="Cor do preenchimento"]').click();
    await page.locator('[data-color="#002060"]').first().click();
    await page.waitForTimeout(300);
    await page.locator('[data-testid="task-pane-format"] [aria-label="Fechar painel"]').click();
  });
  tasks['H-cenario'] = { actions: h.actions, ms: h.ms };
  const lines1 = await lineFamilies(page);
  const advIds = lines1.filter((l) => l.layout === 'fala').map((l) => l.id);
  const at = advIds.indexOf(sceneryAt);
  const bgs = await bgOf(advIds);
  const newBg = bgs[at] as string;
  const followed = bgs.slice(at).filter((x) => x === newBg).length;
  const kept = bgs.slice(0, at).filter((x) => x !== newBg).length;
  report.set('H_scenery', { at, followed, of: advIds.length - at, kept, before: at, newBg });
  report.check(
    newBg.includes('#002060') && followed === advIds.length - at && kept === at,
    `H: o cenário muda no meio com "Daqui em diante": as ${followed} falas seguintes acompanham, as ${kept} de antes ficam (${h.actions} ações)`,
  );

  // --- I. "Só nesta fala" + seta num sprite herdado, e Restaurar herança ------------------------------------
  const restored = pasted[4] as string;
  await clickThumb(page, restored);
  const i1 = await task(page, async () => {
    await chooseScope(page, /Só nesta fala/);
    await clickObject(page, sprites.beto);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(200);
  });
  const ov = await st<Json | null>(
    page,
    '(s, a) => JSON.parse(JSON.stringify(s.doc.slides[a.id].overrides?.[a.o] ?? null))',
    {
      id: restored,
      o: sprites.beto,
    },
  );
  const i2 = await task(page, async () => {
    // botão direito no sprite › Formatar Imagem… (o painel abre no objeto: a seção Herança)
    const box = await page
      .locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${sprites.beto}"]`)
      .first()
      .boundingBox();
    if (!box) throw new Error('sprite fora do palco');
    await page.mouse.click(box.x + box.width / 2, box.y + box.height * 0.3, { button: 'right' });
    await page.locator('[data-testid="context-menu-object"] [data-command="format.object"]').click();
    await page.getByTestId('format-inheritance').waitFor({ timeout: 10_000 });
    await page.locator('[data-testid="format-inheritance"] [data-restore="x"]').click();
    await page.waitForTimeout(200);
    await page.locator('[data-testid="task-pane-format"] [aria-label="Fechar painel"]').click();
    await chooseScope(page, /Daqui em diante/);
  });
  const ovAfter = await st<Json | null>(
    page,
    '(s, a) => JSON.parse(JSON.stringify(s.doc.slides[a.id].overrides?.[a.o] ?? null))',
    {
      id: restored,
      o: sprites.beto,
    },
  );
  tasks['I-restaurar'] = { actions: i1.actions + i2.actions, ms: i1.ms + i2.ms };
  report.check(
    typeof ov?.['x'] === 'number' && ovAfter === null,
    `I: "Só nesta fala" + seta grava a sobrescrita SÓ nesta fala (x ${ov?.['x']}); Formatar › Herança › Restaurar → volta a vir de cima`,
    { ov, ovAfter },
  );
  await page.keyboard.press('Escape');

  // --- J. Narração (NVL) --------------------------------------------------------------------------------
  const lastPasted = pasted[29] as string;
  await clickThumb(page, lastPasted);
  await page.getByRole('tab', { name: 'Fala' }).click();
  const j = await task(page, async () => {
    await newSlideMenu(page, `[data-new-with-layout="${nvlLayout}"]`);
    await page.waitForTimeout(200);
    await page.getByTestId('speech-text').click();
    await page
      .getByTestId('speech-narration')
      .click()
      .catch(() => undefined);
    await page.getByTestId('speech-text').click();
    await page.keyboard.type('Narração: a noite caiu sobre a praça.');
    for (let k = 2; k <= 6; k++) {
      await page.keyboard.press('Enter');
      await page.keyboard.type(`Narração ${k}: o vento mudou de direção.`);
      if (k === 4) {
        await flush(page);
        await pageBreak(page);
        await page.getByTestId('speech-text').click();
        await page.keyboard.press('End');
      }
    }
    await flush(page);
  });
  tasks['J-narracao'] = { actions: j.actions, ms: j.ms };
  const lines2 = await lineFamilies(page);
  const nvl = lines2.filter((l) => l.layout === nvlLayout);
  report.check(
    nvl.length === 6 && nvl.slice(1).every((l) => !!l.from),
    `J: página NVL de ${nvl.length} falas (a 1ª com o layout Narração, as outras encadeadas; a 4ª com Página nova), ${j.actions} ações`,
  );

  // --- K. Conversa (chat) --------------------------------------------------------------------------------
  const k = await task(page, async () => {
    await newSlideMenu(page, `[data-new-with-layout="${chatLayout}"]`);
    await page.waitForTimeout(200);
    await page.getByTestId('speech-text').click();
    await page.keyboard.press('Control+1');
    await page.keyboard.type('Mensagem 1: chegou?');
    const order: Who[] = ['beto', 'ana', 'cora', 'beto'];
    let prev: Who = 'ana';
    order.forEach(() => undefined);
    for (const [n, w] of order.entries()) {
      await page.keyboard.press('Enter');
      if (w !== prev) await page.keyboard.press(KEY[w]);
      prev = w;
      await page.keyboard.type(`Mensagem ${n + 2}: sim, estou aqui.`);
    }
    await flush(page);
  });
  tasks['K-conversa'] = { actions: k.actions, ms: k.ms };
  const chat = (await lineFamilies(page)).filter((l) => l.layout === chatLayout);
  report.check(chat.length === 5, `K: conversa de chat com ${chat.length} mensagens, ${k.actions} ações`);

  // --- L. A escolha com 2 ramos que voltam ---------------------------------------------------------------
  await clickThumb(page, 'cap1.s4');
  const l = await task(page, async () => {
    await newSlideMenu(page, '[data-command="layout.newLineInScene"]');
    const dlg = page.getByRole('dialog', { name: 'Nova Fala na cena' });
    await dlg.waitFor();
    await dlg.getByLabel('Procurar slide').fill('Primeira fala');
    await dlg.locator('[role="option"][data-slide="cap1.s2"]').first().click();
    await page.getByTestId('scene-picker-ok').click();
    await dlg.waitFor({ state: 'detached' });
    await page.getByTestId('speech-text').click();
    await page.keyboard.press('Control+t');
    await page.keyboard.press('Control+1');
    await page.keyboard.type('Ramo A: fomos ao parque.');
    const branch: [Who, string][] = [
      ['beto', 'Ramo A: e voltamos para casa.'],
      ['cora', 'Ramo B: ouvimos tudo de novo.'],
      ['beto', 'Ramo B: e voltamos para casa.'],
      ['ana', 'De volta: os dois caminhos se encontram aqui.'],
    ];
    let prev: Who = 'ana';
    for (const [w, t] of branch) {
      await page.keyboard.press('Enter');
      if (w !== prev) await page.keyboard.press(KEY[w]);
      prev = w;
      await page.keyboard.type(t);
    }
    await flush(page);
  });
  const order2 = await stripOrder(page);
  const [a1, a2, b1, b2, merge] = order2.slice(order2.indexOf('cap1.s4') + 1, order2.indexOf('cap1.s4') + 6) as [
    string,
    string,
    string,
    string,
    string,
  ];
  // os 2 botões da escolha com Ctrl+K
  const l2 = await task(page, async () => {
    await clickThumb(page, 'cap1.s4');
    await clickObject(page, 'cap1.s4/3');
    await page.keyboard.press('Control+k');
    await pickInLinkDialog(page, { query: 'Ramo A', slide: a1 });
    await clickObject(page, 'cap1.s4/4');
    await page.keyboard.press('Control+k');
    await pickInLinkDialog(page, { query: 'Ramo B', slide: b1 });
  });
  // a última do ramo A volta à fala de encontro (Ao tocar em qualquer lugar → Ir para o slide…)
  await clickThumb(page, a2);
  const l3 = await task(page, async () => {
    await ribbonCommand(page, 'Jogo', 'game.slideEvents');
    const pane = page.getByTestId('actions-pane');
    await pane.waitFor();
    await pane.locator('[data-add-action="tapActions"]').click();
    await page.getByRole('option', { name: 'Ir para o slide…' }).click();
    await pane.locator('[data-field="tapActions.1.slide"]').click();
    const pop = page.locator('[role="dialog"][aria-label="Slide"], .fui-PopoverSurface').last();
    await pop.getByLabel('Procurar slide').fill('De volta');
    await pop.locator(`[role="option"][data-slide="${merge}"]`).first().click();
    await page.getByTestId('slide-field-ok').click();
    await pane.locator('[data-action-row="tapActions.0"]').getByRole('button', { name: 'Excluir ação' }).click();
    await page.waitForTimeout(200);
  });
  tasks['L-escolha'] = { actions: l.actions + l2.actions + l3.actions, ms: l.ms + l2.ms + l3.ms };
  const choice = await st<Json>(page, '(s) => JSON.parse(JSON.stringify(s.doc.slides["cap1.s4"]))');
  const click = (oid: string): string =>
    JSON.stringify(((choice['objects'] as Json[]).find((o) => o['id'] === oid)?.['on'] as Json | undefined)?.['click']);
  const a2raw = await st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', a2);
  report.check(
    click('cap1.s4/3') === JSON.stringify([{ do: 'goto', slide: a1 }]) &&
      click('cap1.s4/4') === JSON.stringify([{ do: 'goto', slide: b1 }]) &&
      JSON.stringify((a2raw['advance'] as Json)['tapActions']) === JSON.stringify([{ do: 'goto', slide: merge }]) &&
      order2.indexOf(merge) === order2.indexOf(b2) + 1,
    `L: a escolha com 2 ramos que voltam (Nova Fala na cena…, Ctrl+K nos 2 botões, o ramo A volta pela ação do toque), ${l.actions + l2.actions + l3.actions} ações`,
    { a: click('cap1.s4/3'), b: click('cap1.s4/4'), a2: (a2raw['advance'] as Json)['tapActions'] },
  );

  // --- M. Música por zonas ------------------------------------------------------------------------------------
  const m = await task(page, async () => {
    await clickThumb(page, 'cap1.s2');
    await backgroundMusic(page, wavTema, lastPasted);
    await clickThumb(page, nvl[0]?.id as string);
    await backgroundMusic(page, wavNoite, nvl.at(-1)?.id as string);
  });
  tasks['M-musica'] = { actions: m.actions, ms: m.ms };
  const bgm = await st<Record<string, unknown>>(
    page,
    '(s) => Object.fromEntries(s.doc.project.chapters[0].sections.flatMap((x) => x.slides).map((id) => [id, s.doc.slides[id].bgm === undefined ? "continua" : JSON.stringify(s.doc.slides[id].bgm)]))',
  );
  const tracks = await st<Json[]>(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.tracks))');
  const trackOf = (title: string): string => tracks.find((t) => t['title'] === title)?.['id'] as string;
  const zoneOk =
    advIds.every((x) => bgm[x] === JSON.stringify({ track: trackOf('Tema') })) &&
    nvl.every((x) => bgm[x.id] === JSON.stringify({ track: trackOf('Noite') })) &&
    bgm[chat[0]?.id as string] === 'null';
  // as barras das zonas na calha da faixa (a camada da V06; só as montadas — a faixa é virtualizada)
  const zonesShown = await page.locator('[data-testid="music-zones"] [data-zone-track]').count();
  report.check(
    zoneOk && tracks.length === 2,
    `M: música por zonas — "Tema" em ${advIds.length} falas da cena ADV, "Noite" nas ${nvl.length} da narração, silêncio na conversa (zonas na faixa: ${zonesShown}), ${m.actions} ações`,
  );

  // --- N. Desvincular ----------------------------------------------------------------------------------------
  const lines3 = await lineFamilies(page);
  const victim = advIds[6] as string;
  const [stageBefore] = await hook<(string | null)[]>(page, 'link', 'stages', [victim]);
  await clickThumb(page, victim);
  const n = await task(page, async () => {
    await page.locator(`[data-testid="thumbnails"] [data-slide="${victim}"]`).first().click({ button: 'right' });
    await page.locator('[data-testid="context-menu-thumbnails"] [data-command="link.unlink"]').click();
    await page.waitForTimeout(300);
  });
  tasks['N-desvincular'] = { actions: n.actions, ms: n.ms };
  const [stageAfter] = await hook<(string | null)[]>(page, 'link', 'stages', [victim]);
  const victimRaw = await st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', victim);
  report.check(
    !victimRaw['inherits'] && (victimRaw['objects'] as unknown[]).length > 0 && stageAfter === stageBefore,
    `N: Desvincular (menu da miniatura): sem herança, ${(victimRaw['objects'] as unknown[]).length} objetos próprios, o MESMO palco (a menos dos IDs)`,
  );
  void lines3;

  // --- O. Ctrl+B e o disco -------------------------------------------------------------------------------
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  report.check(await waitSaved(page), 'O: Ctrl+B grava');
  const disk = checkDisk(dir);
  const diskSlides = new Map<string, Slide>();
  for (const s of disk.sections) for (const sl of s.slides) diskSlides.set(sl.id, sl);
  const allLines = [...diskSlides.values()].filter((s) => !!s.line);
  const linked = allLines.filter((s) => !!s.inherits);
  const copied = linked.filter((s) => s.objects.length > 0).map((s) => s.id);
  const plain = linked.filter((s) => !s.overrides && !s.removed);
  const bytes = plain.map((s) => Buffer.byteLength(serializeDocument(s)));
  const withOv = linked.filter((s) => !!s.overrides || !!s.removed);
  report.set('O_disk', {
    errors: disk.errors,
    counts: disk.verify.counts,
    lines: allLines.length,
    linked: linked.length,
    copied,
    plain: plain.length,
    plainMaxBytes: Math.max(...bytes),
    withOverrides: withOv.length,
    withOverridesMaxBytes: Math.max(0, ...withOv.map((s) => Buffer.byteLength(serializeDocument(s)))),
    unlinked: victim,
  });
  report.check(
    disk.errors.length === 0 && !disk.blocking,
    'O: no disco, formato (com a F5), integridade e @vnbobo/verify sem erro e sem bloqueio',
    disk.errors.slice(0, 10),
  );
  report.check(
    allLines.length >= 50 && copied.length === 0,
    `O: ${allLines.length} falas, ${linked.length} vinculadas — 0 objetos de palco copiados (cada uma só line + sobrescritas; a desvinculada de propósito à parte)`,
    copied,
  );
  const autoLines = allLines.filter((s) => s.advance.tapAnywhere !== true).map((s) => s.id);
  report.check(
    autoLines.length === 0,
    `O: toda fala ESPERA o toque — também as escritas depois de um passo de movimento e as coladas a partir delas (${autoLines.length} com avanço automático)`,
    autoLines.slice(0, 10),
  );
  report.check(
    plain.length >= 30 && Math.max(...bytes) <= 600,
    `O: ${plain.length} falas sem sobrescrita, no máximo ${Math.max(...bytes)} bytes cada (meta ≤ 600, JSON canônico do disco)`,
  );

  // --- P. F5 e Ver como Celular ----------------------------------------------------------------------------
  const previewAt = (): Promise<string | null> =>
    st(page, '(s) => (s.view.ext["preview"] && s.view.ext["preview"].at) || null');
  const waitAt = async (want: string, ms = 20_000): Promise<boolean> => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if ((await previewAt()) === want) return true;
      await page.waitForTimeout(60);
    }
    return false;
  };
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('F5');
  const atStart = await waitAt('cap1.s1');
  const box = (await page.locator('[data-testid="preview-stage"] .nv-stage').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height * 0.3;
  const previewPath: string[] = [];
  for (let t = 0; t < 14; t++) {
    const now = await previewAt();
    if (now && previewPath.at(-1) !== now) previewPath.push(now);
    await page.mouse.click(cx, cy);
    await page.waitForTimeout(260);
  }
  await shot(page, 'P-F5');
  const previewText = await page.evaluate(
    () => document.querySelector('[data-testid="preview-stage"] .nv-slide')?.textContent ?? '',
  );
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  report.check(
    atStart && previewPath.includes('cap1.s2') && previewPath.length >= 4,
    `P: F5 — o capítulo do começo, os toques passam pelas falas (${previewPath.length} slides: ${previewPath.slice(0, 6).join(' → ')}…)`,
    { previewText: previewText.slice(0, 120) },
  );
  await clickThumb(page, nvl[2]?.id as string);
  await ribbonCommand(page, 'Apresentação de Slides', 'show.asPhone');
  await page.waitForSelector('[data-testid="preview"][data-phone="1"]', { timeout: 20_000 });
  await page.waitForTimeout(500);
  const frame = await page.evaluate(() => {
    const fr = document.querySelector<HTMLElement>('[data-testid="preview-frame"]');
    const sl = document.querySelector<HTMLElement>('[data-testid="preview-stage"] .nv-slide');
    return { w: fr?.clientWidth ?? 0, h: fr?.clientHeight ?? 0, slide: sl?.dataset['nvSlide'] ?? null };
  });
  await shot(page, 'P-celular');
  await page.keyboard.press('Escape');
  await page.waitForSelector('[data-testid="preview"]', { state: 'detached', timeout: 10_000 });
  report.check(
    frame.w === 800 && frame.h === 360 && frame.slide === nvl[2]?.id,
    'P: Ver como Celular = moldura 800 × 360 com a fala NVL',
    frame,
  );

  // --- Q. Publicar e abrir o site -------------------------------------------------------------------------
  await ribbonCommand(page, 'Jogo', 'game.publish');
  const dialog = page.locator('[data-testid="publish-dialog"]');
  await dialog.waitFor();
  let pub: Json = {};
  const tp = Date.now();
  for (;;) {
    pub = await st<Json>(page, '(s) => JSON.parse(JSON.stringify(s.view.ext["publish"] ?? {}))');
    if (pub['phase'] === 'done' || pub['phase'] === 'refused' || pub['phase'] === 'failed') break;
    if (Date.now() - tp > 300_000) break;
    await page.waitForTimeout(150);
  }
  await shot(page, 'Q-publicar');
  let url: string | null = null;
  if (pub['phase'] === 'done') {
    const [tab] = await Promise.all([
      page.context().waitForEvent('page'),
      dialog.locator('[data-testid="publish-test"]').click(),
    ]);
    await tab.waitForLoadState();
    url = tab.url();
    await tab.close();
  }
  const out = pub['result'] as { files: unknown[]; bytes: number; outDir: string } | undefined;
  report.set('Q_publish', {
    phase: pub['phase'],
    ms: Date.now() - tp,
    files: out?.files.length,
    bytes: out?.bytes,
    url,
  });
  report.check(
    pub['phase'] === 'done' && !!url,
    'Q: Jogo › Publicar terminou e "Testar no navegador" abriu o site',
    pub['refusal'] ?? pub['message'],
  );
  if (url && out?.outDir) {
    const site = await openSite(browser, url, false);
    await startNewGame(site);
    const reached = await site.until('cap1.s1');
    for (let t = 0; t < 8; t++) {
      await site.tapStage();
      await site.page.waitForTimeout(250);
    }
    const now = await site.slide();
    const errs = await site.errors();
    report.check(
      reached && !!now && now !== 'cap1.s1' && errs.length === 0 && site.problems.length === 0,
      `Q: o site joga no Edge (abertura → ${now}), 0 erros`,
      { errs, problems: site.problems },
    );
    await site.close();
    // o site e o projeto para o roteiro do Android (V08-play) — sintéticos, na pasta privada da tarefa
    const keepSite = join(V08_OUT, 'site');
    const keepProject = join(V08_OUT, 'project');
    rmSync(keepSite, { recursive: true, force: true });
    rmSync(keepProject, { recursive: true, force: true });
    cpSync(out.outDir, keepSite, { recursive: true });
    cpSync(dir, keepProject, { recursive: true });
    const meta = {
      at: new Date().toISOString(),
      project: id,
      adv: advIds,
      pasted,
      steps,
      nvl: nvl.map((x) => x.id),
      chat: chat.map((x) => x.id),
      choice: 'cap1.s4',
      branchA: [a1, a2],
      branchB: [b1, b2],
      merge,
      end: 'cap1.s5',
      sceneryAt,
      unlinked: victim,
      sprites,
      characters: ['ana', 'beto', cora],
    };
    writeFileSync(join(V08_OUT, 'chapter-meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
    report.set('kept', { site: keepSite, project: keepProject });
  }

  // --- R. Erros ----------------------------------------------------------------------------------------
  const problems = seen.filter((p) => !OPTIONAL.test(p));
  report.check(problems.length === 0, 'R: 0 erros de console/HTTP no editor', problems.slice(0, 10));
  const total = Object.values(tasks).reduce((s, t) => s + t.actions, 0) + perLine.reduce((s, x) => s + x.actions, 0);
  report.set('tasks', tasks);
  report.set('totalActions', total);
  report.set('lines', (await lineFamilies(page)).length);
  report.set('loadAfter', await machineLoad());
  void ({} as LineInfo);
  await ctx.close();
} catch (err) {
  await current?.screenshot({ path: join(V08_OUT, 'chapter-falha.png') }).catch(() => undefined);
  report.check(false, `erro no roteiro: ${(err as Error).message.split('\n')[0]}`, (err as Error).stack);
} finally {
  await browser.close();
  await editor.close();
  rmSync(projectsRoot, { recursive: true, force: true });
  rmSync(`${projectsRoot} - publicados`, { recursive: true, force: true });
  rmSync(files, { recursive: true, force: true });
}
if (!existsSync(join(V08_OUT, 'chapter-meta.json'))) console.log('(sem o site guardado: o V08-play não roda)');
void readFileSync;
const res = report.write();
console.log(`\nV08-chapter: ${res.passed}/${res.total} — ${res.path}`);
process.exit(res.ok ? 0 : 1);
