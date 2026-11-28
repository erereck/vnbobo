/**
 * Cenário do E08 (INSERIR, FORMATAR E MÚSICA) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`; saída em `local/.cache/editor/E08/`). Mouse, teclado e seletor de arquivos de
 * verdade (Playwright); o documento conferido pelo gancho `__vnboboEditor`.
 *
 * A. Fixture SINTÉTICA copiada para uma pasta gravável (`local/e08demo` do servidor):
 *    1. **Formas**: Inserir › Formas › Elipse → arrastar no palco → objeto com os padrões do Office;
 *       Caixa de Texto → clique → digitar → Esc; Desenhar Forma Livre (Rabisco) com o mouse.
 *    2. **Formatar**: painel Formatar (cor, transparência, linha, sombra, tamanho em cm) → JSON certo e
 *       o DOM do palco (atributos do render) + print.
 *    3. **Imagens**: Inserir › Imagens (seletor de arquivos) com um PNG gerado aqui → aparece no palco
 *       pela URL `blob:` (carregada, nenhum 404); a MESMA imagem de novo = UM asset; RECARREGAR sem
 *       salvar → "Recuperar…" traz a imagem; Ctrl+B grava `assets/<id>.png` (sha256 = os bytes) e,
 *       recarregando, o palco a pede ao servidor (sem `blob:`). Cor › Escala de Cinza: o PIXEL da
 *       imagem no palco fica cinza antes de gravar, depois do Ctrl+B e depois de recarregar (assada no
 *       navegador — `insert/color-bake.ts`); Sem Recolorir volta ao vermelho. Design › Formatar Plano
 *       de Fundo com a imagem selecionada: o preenchimento vai ao FUNDO, não à imagem.
 *    4. **Definir como Plano de Fundo** (botão direito na imagem) → `slide.background`; Ctrl+M = slide
 *       novo com o MESMO fundo.
 *    5. **Música**: Inserir › Áudio (WAV gerado) → Reprodução › Reproduzir em Segundo Plano → até o
 *       último slide → `bgm` explícito na faixa; Ctrl+B.
 *    6. **Publicar**: `buildSite` da CLI (o mesmo `vnbobo build`) → site servido → o player do Edge
 *       mostra a imagem inserida (variante publicada carregada) e toca a faixa no slide da faixa
 *       (`state.bgm`); o MESMO site num **Android emulado** (800 × 360, toque) também.
 * B. JANTAR (cópia; `skip` sem `local/`): o cenário em tela cheia de um slide (1º objeto, imagem do
 *    tamanho do slide) → botão direito › Definir como Plano de Fundo → Ctrl+M = slide novo com o
 *    mesmo cenário. Uma foto com operações de cor GRAVADAS vem da fonte (nada assado no navegador);
 *    Cor › Escala de Cinza nela fica cinza no palco (tempo medido).
 *
 * Uso: `node packages/editor/e2e/E08-insert-format.ts [--headed] [--only A,B]`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Browser, Page } from 'playwright-core';
import { buildSite, vnboboPaths, serveStatic } from '@vnbobo/cli';
import {
  copyLocalProject,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  startEditor,
  waitOpened,
  watchProblems,
  type EditorServer,
} from './support.ts';

const args = process.argv.slice(2);
const headed = args.includes('--headed');
const onlyArg = args.indexOf('--only');
const ONLY = onlyArg >= 0 ? new Set((args[onlyArg + 1] ?? '').split(',')) : null;
const want = (s: string): boolean => !ONLY || ONLY.has(s);
const outDir = outDirFor('E08');

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}
const checks: Check[] = [];
const summary: Record<string, unknown> = {};
function check(name: string, ok: boolean, detail = ''): void {
  checks.push({ name, ok, detail });
  console.log(`${ok ? 'ok ' : 'FALHOU'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function machineLoad(): number | null {
  try {
    const out = execFileSync(
      'powershell',
      [
        '-NoProfile',
        '-Command',
        '(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average',
      ],
      { encoding: 'utf8', timeout: 20_000 },
    );
    const n = Number(out.trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Arquivos sintéticos
// ---------------------------------------------------------------------------

/** PNG RGBA de verdade (zlib do Node): metade vermelha, metade azul. */
function makePng(w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      const i = row + 1 + x * 4;
      const left = x < w / 2;
      raw[i] = left ? 220 : 30;
      raw[i + 1] = 40;
      raw[i + 2] = left ? 40 : 200;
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

/** WAV PCM 16 bits mono 8 kHz, `ms` de um tom de 440 Hz. */
function makeWav(ms: number): Buffer {
  const rate = 8000;
  const n = Math.round((rate * ms) / 1000);
  const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const sha256 = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

// ---------------------------------------------------------------------------
// Ajudantes da página
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

/** Lê do store (`__vnboboEditor`) uma expressão sobre o estado. */
async function st<T>(page: Page, fn: string, arg?: unknown): Promise<T> {
  return page.evaluate(
    ({ fn, arg }) => {
      const s = (
        window as unknown as { __vnboboEditor: { store: { getState(): unknown } } }
      ).__vnboboEditor.store.getState();
      return new Function('s', 'arg', `return (${fn})(s, arg);`)(s, arg) as unknown;
    },
    { fn, arg },
  ) as Promise<T>;
}

const slideJson = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id]))', id);
const assetsOf = (page: Page): Promise<Record<string, Json>> =>
  st(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.assets))');
const tracksOf = (page: Page): Promise<Json[]> => st(page, '(s) => JSON.parse(JSON.stringify(s.doc.project.tracks))');
const selection = (page: Page): Promise<{ slide: string; objects: string[] }> =>
  st(page, '(s) => ({ slide: s.selection.slide, objects: [...s.selection.objects] })');

async function selectSlide(page: Page, slide: string, objects: string[] = []): Promise<void> {
  await st(
    page,
    '(s, a) => { s.select({ slide: a.slide, slides: [a.slide], objects: a.objects }); s.setView({ focus: "canvas" }); }',
    {
      slide,
      objects,
    },
  );
  await page.waitForFunction(
    (id) => !!document.querySelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${id}"]`),
    slide,
    { timeout: 30_000 },
  );
}

/** pt do palco → px da janela. */
async function toClient(page: Page, x: number, y: number): Promise<{ x: number; y: number }> {
  return page.evaluate(
    ({ x, y }) => {
      const r = document
        .querySelector('[data-testid="slide-canvas"] [data-testid="slide-page"]')!
        .getBoundingClientRect();
      const k = r.width / 960;
      return { x: r.left + x * k, y: r.top + y * k };
    },
    { x, y },
  );
}

async function dragOnStage(page: Page, pts: [number, number][]): Promise<void> {
  const first = await toClient(page, ...pts[0]!);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (const p of pts.slice(1)) {
    const c = await toClient(page, ...p);
    await page.mouse.move(c.x, c.y, { steps: 4 });
  }
  await page.mouse.up();
}

async function tab(page: Page, name: string): Promise<void> {
  await page.getByRole('tab', { name, exact: true }).first().click();
}

const visible = (page: Page, sel: string) => page.locator(`${sel}:visible`).first();

/**
 * A faixa com os controles REAIS do E08 a 1280 × 650 e 1366 × 768: nenhuma das abas pedidas rola e a
 * Página Inicial mantém Área de Transferência, Slides, Fonte e Parágrafo abertos (critério do E03,
 * remedido pelo E14 depois das entregas). Volta a 1366 × 768.
 */
async function ribbonFits(page: Page, tabs: readonly string[]): Promise<{ overflow: string[]; detail: Json }> {
  const overflow: string[] = [];
  const detail: Json = {};
  for (const [w, h] of [
    [1280, 650],
    [1366, 768],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const name of tabs) {
      await tab(page, name);
      await page.waitForTimeout(250);
      const m = await page.evaluate(() => {
        const body = document.querySelector('[data-testid="ribbon"] [role="toolbar"]') as HTMLElement;
        return {
          scroll: body.scrollWidth,
          client: body.clientWidth,
          collapsed: [...body.querySelectorAll<HTMLElement>(':scope > [data-collapsed="true"]')].map(
            (g) => g.dataset['group'] ?? '?',
          ),
        };
      });
      detail[`${name}@${w}`] = m;
      if (m.scroll > m.client + 1) overflow.push(`${name} a ${w} px (${m.scroll} > ${m.client})`);
      if (name === 'Página Inicial') {
        const closed = m.collapsed.filter((g) => ['clipboard', 'slides', 'font', 'paragraph'].includes(g));
        if (closed.length) overflow.push(`a ${w} px a Página Inicial recolheu ${closed.join(', ')}`);
      }
    }
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  return { overflow, detail };
}

async function save(page: Page): Promise<number> {
  const t0 = Date.now();
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Control+b');
  await page.waitForFunction(
    () =>
      !(window as unknown as { __vnboboEditor: { store: { getState(): { isDirty(): boolean } } } }).__vnboboEditor.store
        .getState()
        .isDirty(),
    null,
    { timeout: 60_000 },
  );
  return Date.now() - t0;
}

/** A `<img>` de um objeto no palco: URL e se carregou (largura natural). */
async function stageImage(page: Page, id: string): Promise<{ src: string; natural: number } | null> {
  return page.evaluate((id) => {
    const img = document.querySelector<HTMLImageElement>(`[data-testid="slide-canvas"] [data-nv-id="${id}"] img`);
    return img ? { src: img.currentSrc || img.src, natural: img.naturalWidth } : null;
  }, id);
}

// ---------------------------------------------------------------------------
// A. Fixture
// ---------------------------------------------------------------------------

async function scenarioA(browser: Browser): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-e08-'));
  const id = 'e08demo';
  const dir = join(root, id);
  cpSync(join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal'), dir, { recursive: true });
  const editor = await startEditor({ build: true, server: { roots: { local: root } } });
  const problems: string[] = [];
  summary['buildMs'] = editor.buildMs;
  summary['scanBuild'] = scanBuild(editor.outDir!);
  check(
    'A0 build sem texto interno',
    (summary['scanBuild'] as string[]).length === 0,
    JSON.stringify(summary['scanBuild']),
  );
  const files = mkdtempSync(join(tmpdir(), 'vnbobo-e08-files-'));
  const pngPath = join(files, 'Cenario Teste.png');
  const png = makePng(64, 32);
  writeFileSync(pngPath, png);
  const wavPath = join(files, 'Tema da Praia.wav');
  writeFileSync(wavPath, makeWav(800));
  let site: Awaited<ReturnType<typeof serveStatic>> | null = null;
  const siteDir = mkdtempSync(join(tmpdir(), 'vnbobo-e08-site-'));
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    problems.push(...[]);
    const watched = watchProblems(page);
    page.on('dialog', (d) => void d.accept());
    await page.goto(`${editor.base}?project=local/${id}`);
    const opened = await waitOpened(page);
    check('A0 abre a cópia gravável da fixture', opened.ok, JSON.stringify(opened.errors));

    // --- 1. Formas ----------------------------------------------------------------------
    const S = 'demo.s258';
    await selectSlide(page, S);
    await tab(page, 'Inserir');
    await visible(page, '[data-control="insert.shapes"]').click();
    await page.locator('[data-shape="ellipse"]').first().waitFor();
    await page.screenshot({ path: join(outDir, 'A1-galeria-formas.png') });
    summary['galleryShapes'] = await page.locator('[data-control-popover="insert.shapes"] [data-shape]').count();
    await page.locator('[data-shape="ellipse"]').first().click();
    const tool = await st<string>(page, '(s) => s.view.tool');
    await dragOnStage(page, [
      [100, 100],
      [200, 150],
      [300, 200],
    ]);
    let objs = (await slideJson(page, S))['objects'] as Json[];
    const ellipse = objs.at(-1)!;
    check(
      'A1 Formas › Elipse + arrastar = forma com os padrões do Office',
      tool === 'insert' &&
        (ellipse['geometry'] as Json)['preset'] === 'ellipse' &&
        Math.abs((ellipse['x'] as number) - 100) < 1 &&
        Math.abs((ellipse['w'] as number) - 200) < 1 &&
        JSON.stringify(ellipse['fill']) === JSON.stringify({ type: 'solid', color: '#4472C4' }),
      JSON.stringify({
        tool,
        x: ellipse['x'],
        y: ellipse['y'],
        w: ellipse['w'],
        h: ellipse['h'],
        fill: ellipse['fill'],
        name: ellipse['name'],
      }),
    );
    await visible(page, '[data-command="insert.textbox"]').click();
    const tb = await toClient(page, 120, 300);
    await page.mouse.click(tb.x, tb.y);
    await page.waitForFunction(
      () =>
        !!(
          window as unknown as { __vnboboEditor: { store: { getState(): { view: { editingText: string | null } } } } }
        ).__vnboboEditor.store.getState().view.editingText,
      null,
      { timeout: 10_000 },
    );
    await page.keyboard.type('Olá do E08');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    objs = (await slideJson(page, S))['objects'] as Json[];
    const box = objs.at(-1)!;
    const boxText = ((box['text'] as Json)['paragraphs'] as Json[])
      .flatMap((p) => (p['runs'] as Json[]).map((r) => r['text']))
      .join('');
    check(
      'A1 Caixa de Texto: clique + digitar + Esc grava o texto',
      boxText === 'Olá do E08',
      JSON.stringify({ name: box['name'], boxText }),
    );
    await tab(page, 'Desenhar');
    await visible(page, '[data-command="draw.pen"]').click();
    await dragOnStage(page, [
      [500, 100],
      [560, 140],
      [620, 120],
      [680, 200],
    ]);
    objs = (await slideJson(page, S))['objects'] as Json[];
    const scribble = objs.at(-1)!;
    check(
      'A1 Desenhar Forma Livre (mouse) = forma `custom`',
      'custom' in (scribble['geometry'] as Json) && String(scribble['name']).startsWith('Forma Livre'),
      JSON.stringify({ name: scribble['name'], box: [scribble['x'], scribble['y'], scribble['w'], scribble['h']] }),
    );
    await page.screenshot({ path: join(outDir, 'A1-formas.png') });

    // --- 2. Formatar ------------------------------------------------------------------------
    await selectSlide(page, S, [ellipse['id'] as string]);
    await tab(page, 'Exibir');
    await visible(page, '[data-command="view.formatPane"]').click();
    const pane = page.getByTestId('format-pane');
    await pane.waitFor();
    await pane.locator('button[aria-label="Cor do preenchimento"]').click();
    await page.locator('[data-color="#C00000"]').first().click();
    await pane.locator('input[data-field="fill-transparency"]').fill('40');
    await pane.locator('input[data-field="line-width"]').fill('6');
    await pane.locator('input[data-field="line-width"]').press('Enter');
    await pane.locator('[data-format-tab="effects"]').click();
    await pane.locator('[role="combobox"][aria-label="Sombra"]').click();
    await page.getByRole('option', { name: 'Deslocamento: Inferior Direito' }).click();
    await pane.locator('[data-format-tab="size"]').click();
    await pane.locator('input[data-field="height"]').fill('4 cm');
    await pane.locator('input[data-field="height"]').press('Enter');
    await page.waitForTimeout(500);
    const fmt = ((await slideJson(page, S))['objects'] as Json[]).find((o) => o['id'] === ellipse['id'])!;
    const dom = await page.evaluate((id) => {
      const el = document.querySelector(`[data-testid="slide-canvas"] [data-nv-id="${id}"]`);
      return { html: el?.innerHTML ?? '', style: el?.getAttribute('style') ?? '' };
    }, ellipse['id'] as string);
    check(
      'A2 painel Formatar grava cada campo (cor, transparência, linha 6 pt, sombra, 4 cm)',
      JSON.stringify(fmt['fill']) === JSON.stringify({ type: 'solid', color: '#C0000099' }) &&
        (fmt['line'] as Json)['width'] === 6 &&
        ((fmt['effects'] as Json)['outerShadow'] as Json)['dir'] === 45 &&
        Math.abs((fmt['h'] as number) - (4 * 72) / 2.54) < 0.01,
      JSON.stringify({ fill: fmt['fill'], line: fmt['line'], effects: fmt['effects'], h: fmt['h'] }),
    );
    check(
      'A2 o palco mostra a mudança (render: fill/opacity/stroke/drop-shadow)',
      /fill="#C00000"/.test(dom.html) &&
        /fill-opacity="0\.6/.test(dom.html) &&
        /stroke-width="6"/.test(dom.html) &&
        /drop-shadow/.test(dom.html + dom.style),
      `${dom.html.length} caracteres de DOM`,
    );
    await page.screenshot({ path: join(outDir, 'A2-formatar.png') });
    // a faixa com os controles reais (forma selecionada: aba Formato da Forma visível)
    const fits = await ribbonFits(page, [
      'Página Inicial',
      'Inserir',
      'Desenhar',
      'Design',
      'Transições',
      'Jogo',
      'Formato da Forma',
    ]);
    summary['ribbonShape'] = fits.detail;
    check(
      'A2 faixa a 1280/1366 com os controles do E08: nenhuma aba rola (Fonte/Parágrafo abertos)',
      fits.overflow.length === 0,
      JSON.stringify(fits.overflow),
    );
    await page.screenshot({ path: join(outDir, 'A2-faixa-formato-da-forma.png') });

    // --- 3. Imagens (pendentes, um asset, recuperar, gravar) ----------------------------------------
    const S2 = 'demo.s257';
    await selectSlide(page, S2);
    await tab(page, 'Inserir');
    const n0 = Object.keys(await assetsOf(page)).length;
    const t0 = Date.now();
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      visible(page, '[data-command="insert.image"]').click(),
    ]);
    await chooser.setFiles(pngPath);
    await page.waitForFunction(
      (n) =>
        Object.keys(
          (
            window as unknown as { __vnboboEditor: { store: { getState(): { doc: { project: { assets: object } } } } } }
          ).__vnboboEditor.store.getState().doc.project.assets,
        ).length > n,
      n0,
      { timeout: 20_000 },
    );
    const imgId = (await selection(page)).objects[0]!;
    await page.waitForFunction(
      (id) =>
        (document.querySelector<HTMLImageElement>(`[data-testid="slide-canvas"] [data-nv-id="${id}"] img`)
          ?.naturalWidth ?? 0) > 0,
      imgId,
      { timeout: 20_000 },
    );
    const insertMs = Date.now() - t0;
    const shown = await stageImage(page, imgId);
    const [chooser2] = await Promise.all([
      page.waitForEvent('filechooser'),
      visible(page, '[data-command="insert.image"]').click(),
    ]);
    await chooser2.setFiles(pngPath);
    await page.waitForTimeout(800);
    const assets = await assetsOf(page);
    const assetId = Object.keys(assets).find((k) => assets[k]!['originalName'] === 'Cenario Teste.png')!;
    const imgObjs = ((await slideJson(page, S2))['objects'] as Json[]).filter(
      (o) => (o['image'] as Json | undefined)?.['asset'] === assetId,
    );
    check(
      'A3 Inserir › Imagens: aparece no palco pela URL blob: (carregada, sem 404) no tamanho natural',
      !!shown && shown.src.startsWith('blob:') && shown.natural === 64,
      JSON.stringify({ shown, insertMs }),
    );
    check(
      'A3 a MESMA imagem duas vezes = UM asset (dois objetos)',
      Object.keys(assets).length === n0 + 1 && imgObjs.length === 2 && assetId === sha256(png).slice(0, 16),
      JSON.stringify({ n0, n: Object.keys(assets).length, objetos: imgObjs.length, assetId }),
    );
    summary['insertImageMs'] = insertMs;
    // recarregar SEM salvar → "Recuperar…" traz a imagem
    await page.waitForTimeout(3600); // diário: 3 s ocioso
    await page.reload();
    await waitOpened(page);
    const offered = await page
      .getByTestId('dialog-recovery')
      .waitFor({ timeout: 15_000 })
      .then(
        () => true,
        () => false,
      );
    await page.screenshot({ path: join(outDir, 'A3-recuperar.png') });
    if (offered) await page.getByTestId('recovery-apply').click();
    await page.waitForTimeout(800);
    await selectSlide(page, S2);
    let back: { src: string; natural: number } | null = null;
    try {
      await page.waitForFunction(
        (id) =>
          (document.querySelector<HTMLImageElement>(`[data-testid="slide-canvas"] [data-nv-id="${id}"] img`)
            ?.naturalWidth ?? 0) > 0,
        imgId,
        { timeout: 20_000 },
      );
      back = await stageImage(page, imgId);
    } catch {
      back = await stageImage(page, imgId);
    }
    check(
      'A3 recarregar sem salvar → "Recuperar…" traz a imagem (blob:, carregada)',
      offered && !!back && back.src.startsWith('blob:') && back.natural === 64,
      JSON.stringify({ offered, back }),
    );
    const saveMs = await save(page);
    const file = join(dir, 'assets', `${assetId}.png`);
    const onDisk = existsSync(file) ? readFileSync(file) : null;
    check(
      'A3 Ctrl+B grava assets/<id>.png com os MESMOS bytes',
      !!onDisk && sha256(onDisk) === sha256(png),
      JSON.stringify({ saveMs, file: existsSync(file) }),
    );
    await page.reload();
    await waitOpened(page);
    await selectSlide(page, S2);
    await page.waitForFunction(
      (id) =>
        (document.querySelector<HTMLImageElement>(`[data-testid="slide-canvas"] [data-nv-id="${id}"] img`)
          ?.naturalWidth ?? 0) > 0,
      imgId,
      { timeout: 20_000 },
    );
    const served = await stageImage(page, imgId);
    check(
      'A3 depois de gravar, o servidor serve a imagem (sem blob:, sem 404)',
      !!served && !served.src.startsWith('blob:') && served.natural > 0,
      JSON.stringify(served),
    );

    // arrastar o ARQUIVO do computador para o palco: imagem nova centrada no ponto (mesmo asset)
    const dropAt = await toClient(page, 700, 400);
    const nObjs = ((await slideJson(page, S2))['objects'] as Json[]).length;
    await page.evaluate(
      async ({ bytes, x, y }) => {
        const dt = new DataTransfer();
        dt.items.add(new File([new Uint8Array(bytes)], 'Cenario Teste.png', { type: 'image/png' }));
        const target = document.elementFromPoint(x, y)!;
        for (const type of ['dragenter', 'dragover', 'drop'])
          target.dispatchEvent(
            new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }),
          );
      },
      { bytes: [...png], x: dropAt.x, y: dropAt.y },
    );
    await page.waitForFunction(
      ({ slide, n }) =>
        (
          window as unknown as {
            __vnboboEditor: { store: { getState(): { doc: { slides: Record<string, { objects: unknown[] }> } } } };
          }
        ).__vnboboEditor.store.getState().doc.slides[slide]!.objects.length > n,
      { slide: S2, n: nObjs },
      { timeout: 15_000 },
    );
    const dropped = ((await slideJson(page, S2))['objects'] as Json[]).at(-1)!;
    check(
      'A3 arrastar o arquivo para o palco = imagem no ponto solto (o mesmo asset, nenhum novo)',
      (dropped['image'] as Json)['asset'] === assetId &&
        Math.abs((dropped['x'] as number) + (dropped['w'] as number) / 2 - 700) < 1 &&
        Object.keys(await assetsOf(page)).length === n0 + 1,
      JSON.stringify({ x: dropped['x'], y: dropped['y'], w: dropped['w'], h: dropped['h'] }),
    );
    // Alterar Imagem… (menu da imagem): outra imagem no MESMO objeto, caixa mantida
    const png2Path = join(files, 'Outra.png');
    const png2 = makePng(32, 32);
    writeFileSync(png2Path, png2);
    const dc = await toClient(page, 700, 400);
    await page.mouse.click(dc.x, dc.y, { button: 'right' });
    const [chooser4] = await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByRole('menuitem', { name: 'Alterar Imagem…' }).click(),
    ]);
    await chooser4.setFiles(png2Path);
    await page.waitForTimeout(800);
    const changed = ((await slideJson(page, S2))['objects'] as Json[]).find((o) => o['id'] === dropped['id'])!;
    check(
      'A3 Alterar Imagem…: o objeto troca de imagem (asset novo) e mantém a caixa',
      (changed['image'] as Json)['asset'] === sha256(png2).slice(0, 16) &&
        changed['x'] === dropped['x'] &&
        changed['w'] === dropped['w'],
      JSON.stringify({ image: changed['image'], x: changed['x'], w: changed['w'] }),
    );
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');

    // operações de cor: o JSON grava `colorOps` E o PALCO do editor mostra a cor (o pixel da `<img>` do
    // palco — o servidor local não assa a combinação nova, o editor assa no navegador): antes de
    // gravar, depois do Ctrl+B e depois de RECARREGAR a página; "Sem Recolorir" volta ao vermelho
    await selectSlide(page, S2, [imgId]);
    const stagePixel = async (): Promise<{ src: string; px: number[] }> =>
      page.evaluate(async (id) => {
        const i = document.querySelector<HTMLImageElement>(`[data-testid="slide-canvas"] [data-nv-id="${id}"] img`);
        if (!i) return { src: '', px: [] as number[] };
        if (!i.complete) await new Promise((r) => i.addEventListener('load', () => r(0), { once: true }));
        if (!i.naturalWidth) return { src: i.currentSrc || i.src, px: [] as number[] };
        const b = await createImageBitmap(i);
        const c = new OffscreenCanvas(b.width, b.height);
        const g = c.getContext('2d')!;
        g.drawImage(b, 0, 0);
        return { src: (i.currentSrc || i.src).slice(0, 90), px: [...g.getImageData(2, 2, 1, 1).data] };
      }, imgId);
    const waitPixel = async (ok: (px: number[]) => boolean, ms = 10_000) => {
      const t0 = Date.now();
      let last = await stagePixel();
      while (!ok(last.px) && Date.now() - t0 < ms) {
        await page.waitForTimeout(100);
        last = await stagePixel();
      }
      return { ...last, ms: Date.now() - t0 };
    };
    const isGray = (p: number[]): boolean =>
      p.length === 4 && Math.abs(p[0]! - p[1]!) < 8 && Math.abs(p[1]! - p[2]!) < 8 && p[0]! < 160;
    const isRed = (p: number[]): boolean => p.length === 4 && p[0]! > 180 && p[1]! < 90 && p[2]! < 90;
    const red0 = await waitPixel(isRed);
    await tab(page, 'Formato da Imagem');
    await visible(page, '[data-control="picture.color"]').click();
    await page.locator('[data-option="recolor-grayscale"]').first().click();
    const grayNow = await waitPixel(isGray);
    const ops = ((await slideJson(page, S2))['objects'] as Json[]).find((o) => o['id'] === imgId)!['image'] as Json;
    await page.screenshot({ path: join(outDir, 'A3-cor-escala-de-cinza.png') });
    check(
      'A3 Cor › Escala de Cinza grava colorOps E o palco do editor mostra cinza (antes de gravar)',
      JSON.stringify(ops['colorOps']) === JSON.stringify([{ op: 'grayscale' }]) && isRed(red0.px) && isGray(grayNow.px),
      JSON.stringify({ antes: red0, depois: grayNow }),
    );
    await save(page);
    const graySaved = await waitPixel(isGray, 3000);
    await page.reload();
    await waitOpened(page);
    // o diário ainda guarda os bytes da imagem do "Alterar Imagem…" DESFEITO acima (pendente sem uso,
    // fora da gravação): a janela "Recuperar…" aparece — registrada (pedido ao E02) e descartada
    const recovery = await page
      .getByTestId('dialog-recovery')
      .waitFor({ timeout: 4000 })
      .then(
        async () => (await page.getByTestId('dialog-recovery').textContent())?.slice(0, 200) ?? '',
        () => null,
      );
    summary['recoveryAfterSavedReload'] = recovery;
    if (recovery !== null) await page.getByTestId('recovery-discard').click();
    await selectSlide(page, S2, [imgId]);
    const grayReload = await waitPixel(isGray);
    summary['colorOpsStage'] = { before: red0, gray: grayNow, saved: graySaved, reloaded: grayReload };
    check(
      'A3 o palco continua cinza depois do Ctrl+B e depois de recarregar a página',
      isGray(graySaved.px) && isGray(grayReload.px),
      JSON.stringify({ gravado: graySaved, recarregado: grayReload }),
    );
    const fitsPic = await ribbonFits(page, ['Formato da Imagem']);
    summary['ribbonPicture'] = fitsPic.detail;
    check(
      'A3 faixa Formato da Imagem a 1280/1366: não rola',
      fitsPic.overflow.length === 0,
      JSON.stringify(fitsPic.overflow),
    );
    await tab(page, 'Formato da Imagem');
    await visible(page, '[data-control="picture.color"]').click();
    await page.locator('[data-option="recolor-none"]').first().click();
    const redAgain = await waitPixel(isRed);
    const opsNone = ((await slideJson(page, S2))['objects'] as Json[]).find((o) => o['id'] === imgId)!['image'] as Json;
    check(
      'A3 Recolorir › Sem Recolorir: colorOps sai e o palco volta ao vermelho',
      !opsNone['colorOps'] && isRed(redAgain.px),
      JSON.stringify({ image: opsNone, px: redAgain }),
    );

    // Design › Formatar Plano de Fundo COM a imagem selecionada: o preenchimento vai ao FUNDO do slide
    await selectSlide(page, S2, [imgId]);
    const bgBefore = (await slideJson(page, S2))['background'];
    await tab(page, 'Design');
    await visible(page, '[data-command="design.background"]').click();
    const bgPane = page.getByTestId('format-pane');
    await page.waitForSelector('[data-testid="format-pane"][data-format-mode="background"]');
    await bgPane.locator('input[data-fill-kind="gradient"]').click();
    await page.waitForTimeout(300);
    const bgGrad = (await slideJson(page, S2))['background'] as Json;
    const imgAfterBg = ((await slideJson(page, S2))['objects'] as Json[]).find((o) => o['id'] === imgId)!;
    check(
      'A3 Formatar Plano de Fundo com a imagem selecionada: o gradiente vai ao fundo, a imagem fica sem preenchimento',
      bgGrad['type'] === 'gradient' &&
        !('fill' in imgAfterBg) &&
        JSON.stringify((await selection(page)).objects) === JSON.stringify([imgId]),
      JSON.stringify({ antes: bgBefore, fundo: bgGrad, fillDaImagem: imgAfterBg['fill'] ?? null }),
    );
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    check(
      'A3 Ctrl+Z desfaz o fundo numa entrada',
      JSON.stringify((await slideJson(page, S2))['background']) === JSON.stringify(bgBefore),
    );
    await st(page, '(s) => s.setViewExt("format", { mode: "object", tab: "fill" })');

    // --- 4. Definir como Plano de Fundo + Ctrl+M ----------------------------------------------------
    const imgObj = ((await slideJson(page, S2))['objects'] as Json[]).find((o) => o['id'] === imgId)!;
    const c = await toClient(
      page,
      (imgObj['x'] as number) + (imgObj['w'] as number) / 2,
      (imgObj['y'] as number) + (imgObj['h'] as number) / 2,
    );
    await selectSlide(page, S2, [imgId]);
    await page.mouse.click(c.x, c.y, { button: 'right' });
    // o botão direito seleciona a de CIMA no ponto (a 2ª cópia da mesma imagem)
    const target = (await selection(page)).objects[0]!;
    await page.getByRole('menuitem', { name: 'Definir como Plano de Fundo' }).click();
    const bg = (await slideJson(page, S2))['background'] as Json;
    const gone = !((await slideJson(page, S2))['objects'] as Json[]).some((o) => o['id'] === target);
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Control+m');
    await page.waitForTimeout(500);
    const created = (await selection(page)).slide;
    const bgNew = (await slideJson(page, created))['background'];
    check(
      'A4 botão direito › Definir como Plano de Fundo → fundo do slide; Ctrl+M herda o mesmo fundo',
      (bg['image'] as Json)?.['asset'] === assetId &&
        gone &&
        created !== S2 &&
        JSON.stringify(bgNew) === JSON.stringify(bg),
      JSON.stringify({ bg, created, bgNew }),
    );
    await page.screenshot({ path: join(outDir, 'A4-plano-de-fundo.png') });

    // --- 5. Música --------------------------------------------------------------------------------
    await selectSlide(page, S2);
    await tab(page, 'Inserir');
    const [chooser3] = await Promise.all([
      page.waitForEvent('filechooser'),
      visible(page, '[data-command="insert.audio"]').click(),
    ]);
    await chooser3.setFiles(wavPath);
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
      { timeout: 20_000 },
    );
    const fitsPlay = await ribbonFits(page, ['Reprodução']);
    summary['ribbonPlayback'] = fitsPlay.detail;
    check(
      'A5 faixa Reprodução a 1280/1366: não rola',
      fitsPlay.overflow.length === 0,
      JSON.stringify(fitsPlay.overflow),
    );
    await page.screenshot({ path: join(outDir, 'A5-faixa-reproducao.png') });
    await tab(page, 'Reprodução');
    await visible(page, '[data-command="playback.background"]').click();
    const dialog = page.getByRole('dialog', { name: 'Reproduzir em Segundo Plano' });
    await dialog.waitFor();
    const order = await st<string[]>(page, '(s) => s.doc.project.chapters[0].sections.flatMap((x) => x.slides)');
    const last = order[order.length - 1]!;
    await dialog.locator(`[role="option"][data-slide="${last}"]`).click();
    await page.screenshot({ path: join(outDir, 'A5-segundo-plano.png') });
    await dialog.getByRole('button', { name: 'OK' }).click();
    await page.waitForTimeout(300);
    const tracks = await tracksOf(page);
    const track = tracks.find((t) => t['title'] === 'Tema da Praia');
    const from = order.indexOf(S2);
    const bgms = await Promise.all(order.map(async (sid) => (await slideJson(page, sid))['bgm']));
    check(
      'A5 Reproduzir em Segundo Plano: faixa nova + bgm explícito do slide até o último; o ícone sai',
      !!track &&
        order.slice(from).every((_, i) => JSON.stringify(bgms[from + i]) === JSON.stringify({ track: track['id'] })) &&
        bgms[0] === null,
      JSON.stringify({ track, bgms }),
    );
    await save(page);

    // --- 6. Publicar e jogar (Edge e Android emulado) ------------------------------------------------
    const t1 = Date.now();
    const result = await buildSite(id, {
      paths: { ...vnboboPaths(), projects: root },
      out: siteDir,
      playerDist: join(REPO_ROOT, 'packages', 'player', 'dist'),
      log: () => undefined,
    });
    summary['publishMs'] = Date.now() - t1;
    const published = readdirSync(join(siteDir, 'game'), { recursive: true }).map(String);
    check(
      'A6 vnbobo build do projeto editado (verificador sem erro)',
      !result.verify.blocking,
      `${published.length} arquivos em game/`,
    );
    site = await serveStatic(siteDir, { port: 0 });
    const siteUrl = site.url.endsWith('/') ? site.url : `${site.url}/`;
    for (const [label, opts] of [
      ['Edge', { viewport: { width: 1280, height: 720 } }],
      [
        'Android 800×360',
        {
          viewport: { width: 800, height: 360 },
          deviceScaleFactor: 2,
          isMobile: true,
          hasTouch: true,
          userAgent:
            'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36',
        },
      ],
    ] as const) {
      const pctx = await browser.newContext(opts);
      const p = await pctx.newPage();
      const pprob = watchProblems(p);
      await p.goto(`${siteUrl}?slide=${created}`);
      await p.waitForFunction(() => !!(window as unknown as { __vnbobo?: unknown }).__vnbobo, null, {
        timeout: 30_000,
      });
      await p.evaluate(() => (window as unknown as { __vnbobo: { ready: Promise<void> } }).__vnbobo.ready);
      if (label.startsWith('Android')) {
        const vp = p.viewportSize()!;
        await p.touchscreen.tap(vp.width / 2, vp.height / 2);
      } else {
        await p.evaluate(() =>
          (window as unknown as { __vnbobo: { tapToPlay?(): Promise<void> } }).__vnbobo.tapToPlay?.(),
        );
      }
      await p.waitForFunction(
        (sid) => (window as unknown as { __vnbobo: { slide(): string | null } }).__vnbobo.slide() === sid,
        created,
        { timeout: 30_000 },
      );
      await p.waitForTimeout(800);
      // o fundo de imagem é um padrão SVG (`<image href>` nas definições do slide): cada imagem do slide
      // é pedida ao site e decodificada (status, tipo e largura)
      const bgImg = await p.evaluate(async () => {
        const hrefs = [
          ...document.querySelectorAll<Element>('.nv-slide image, .nv-slide img, .nv-defs image, svg image'),
        ]
          .map((el) => el.getAttribute('href') ?? el.getAttribute('xlink:href') ?? (el as HTMLImageElement).src)
          .filter((h): h is string => !!h);
        const out: { src: string; status: number; natural: number }[] = [];
        for (const h of [...new Set(hrefs)]) {
          const r = await fetch(h);
          let natural = 0;
          try {
            natural = (await createImageBitmap(await r.blob())).width;
          } catch {
            natural = 0;
          }
          out.push({ src: h, status: r.status, natural });
        }
        return out;
      });
      const bgmState = await p.evaluate(
        () =>
          (window as unknown as { __vnbobo: { game?(): { state: { bgm: unknown } } | null } }).__vnbobo.game?.()?.state
            .bgm ?? null,
      );
      await p.screenshot({ path: join(outDir, `A6-player-${label.startsWith('Android') ? 'android' : 'edge'}.png`) });
      // a variante publicada da imagem INSERIDA (o nome leva o asset), carregada no tamanho natural
      const imageOk = bgImg.some(
        (i) => i.status === 200 && i.natural === 64 && i.src.includes(`game/media/${assetId}`),
      );
      check(
        `A6 ${label}: o player publicado mostra a imagem inserida (fundo) e toca a faixa`,
        imageOk && JSON.stringify(bgmState) === JSON.stringify({ track: track?.['id'] }) && pprob.length === 0,
        JSON.stringify({ bgImg, bgmState, problemas: pprob }),
      );
      await pctx.close();
    }
    problems.push(...watched);
    await ctx.close();
  } finally {
    await site?.close();
    await editor.close();
    rmSync(root, { recursive: true, force: true });
    rmSync(files, { recursive: true, force: true });
    rmSync(siteDir, { recursive: true, force: true });
  }
  check('A erros de console/HTTP no editor', problems.length === 0, JSON.stringify(problems.slice(0, 10)));
}

// ---------------------------------------------------------------------------
// B. JANTAR (cópia): cenário em tela cheia → plano de fundo → Ctrl+M
// ---------------------------------------------------------------------------

async function scenarioB(browser: Browser): Promise<void> {
  if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'jantar', 'project.json'))) {
    console.log('[E08] sem local/projects/jantar: cenário B pulado (dados reais).');
    return;
  }
  const copy = copyLocalProject('jantar');
  // o 1º slide cujo 1º objeto é uma IMAGEM de topo do tamanho do slide (o cenário dos importados)
  const project = JSON.parse(readFileSync(join(copy.dir, 'project.json'), 'utf8')) as {
    chapters: { id: string; sections: { file: string }[] }[];
  };
  let target: { slide: string; id: string } | null = null;
  // a 1ª foto de tela cheia com operações de cor GRAVADAS no disco (o servidor assa; o editor não)
  let colorTarget: { slide: string; id: string } | null = null;
  let scanned = 0;
  let fullScene = 0;
  for (const s of project.chapters[0]!.sections) {
    const f = JSON.parse(readFileSync(join(copy.dir, s.file), 'utf8')) as { slides: { id: string; objects: Json[] }[] };
    for (const sl of f.slides) {
      scanned++;
      const o = sl.objects[0];
      const full =
        o &&
        o['kind'] === 'image' &&
        Math.abs(o['x'] as number) <= 1 &&
        Math.abs(o['y'] as number) <= 1 &&
        Math.abs((o['w'] as number) - 960) <= 1 &&
        Math.abs((o['h'] as number) - 540) <= 1;
      for (const x of sl.objects)
        if (
          !colorTarget &&
          x['kind'] === 'image' &&
          ((x['image'] as Json)['colorOps'] as unknown[] | undefined)?.length &&
          (x['w'] as number) >= 900
        )
          colorTarget = { slide: sl.id, id: x['id'] as string };
      if (full) {
        fullScene++;
        target ??= { slide: sl.id, id: o['id'] as string };
      }
    }
  }
  summary['jantarScan'] = { scanned, fullScene };
  if (!target) {
    check('B JANTAR tem slide com cenário em tela cheia', false, JSON.stringify(summary['jantarScan']));
    copy.cleanup();
    return;
  }
  const editor: EditorServer = await startEditor({ build: true, server: copy.server });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await ctx.newPage();
    const problems = watchProblems(page);
    page.on('dialog', (d) => void d.accept());
    await page.goto(`${editor.base}?project=local/jantar&slide=${target.slide}`);
    await waitOpened(page);
    await selectSlide(page, target.slide, [target.id]);
    // o cenário fica POR BAIXO de tudo: selecionado (como pelo Painel de Seleção) e o menu de contexto
    // aberto pelo TECLADO (Shift+F10 com o foco no palco), como o PowerPoint permite
    await page.locator('[data-testid="slide-canvas"]').focus();
    const t0 = Date.now();
    await page.keyboard.press('Shift+F10');
    await page.getByRole('menuitem', { name: 'Definir como Plano de Fundo' }).click();
    const bg = (await slideJson(page, target.slide))['background'] as Json;
    const objs = (await slideJson(page, target.slide))['objects'] as Json[];
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Control+m');
    await page.waitForTimeout(600);
    const created = (await selection(page)).slide;
    const bgNew = (await slideJson(page, created))['background'];
    summary['jantarMs'] = Date.now() - t0;
    await page.screenshot({ path: join(outDir, 'B-jantar-ctrl-m.png') });
    check(
      'B JANTAR: Definir como Plano de Fundo + Ctrl+M = slide novo com o mesmo cenário',
      bg['type'] === 'image' &&
        !objs.some((o) => o['id'] === target!.id) &&
        created !== target.slide &&
        JSON.stringify(bgNew) === JSON.stringify(bg),
      JSON.stringify({ target, bg, created, bgNew }),
    );
    // operações de cor: a que veio do DISCO vem da fonte (variante do servidor, nada assado no
    // navegador); Escala de Cinza numa foto real aparece no palco (assada no navegador) — tempo medido
    if (colorTarget) {
      await selectSlide(page, colorTarget.slide, [colorTarget.id]);
      const state = () =>
        page.evaluate(async (id) => {
          const i = document.querySelector<HTMLImageElement>(`[data-testid="slide-canvas"] [data-nv-id="${id}"] img`);
          if (!i) return null;
          if (!i.complete) await new Promise((r) => i.addEventListener('load', () => r(0), { once: true }));
          let gray = false;
          if (i.naturalWidth) {
            const b = await createImageBitmap(i);
            const c = new OffscreenCanvas(b.width, b.height);
            const g = c.getContext('2d')!;
            g.drawImage(b, 0, 0);
            const d = g.getImageData(0, 0, b.width, b.height).data;
            let n = 0;
            let bad = 0;
            const sx = Math.max(1, Math.floor(b.width / 16));
            const sy = Math.max(1, Math.floor(b.height / 16));
            for (let y = 0; y < b.height; y += sy)
              for (let x = 0; x < b.width; x += sx) {
                const k = (y * b.width + x) * 4;
                if (d[k + 3]! < 128) continue;
                n++;
                if (Math.abs(d[k]! - d[k + 1]!) > 8 || Math.abs(d[k + 1]! - d[k + 2]!) > 8) bad++;
              }
            gray = n > 0 && bad === 0;
          }
          return { src: (i.currentSrc || i.src).slice(0, 110), natural: i.naturalWidth, gray };
        }, colorTarget.id);
      let disk = await state();
      for (let k = 0; k < 50 && !(disk && disk.natural > 0); k++) {
        await page.waitForTimeout(200);
        disk = await state();
      }
      check(
        'B JANTAR: foto com operações de cor do DISCO vem da fonte (variante do servidor, nada assado no navegador)',
        !!disk && disk.natural > 0 && !disk.src.startsWith('blob:') && !disk.src.includes('#nv-color'),
        JSON.stringify({ colorTarget, disk }),
      );
      await tab(page, 'Formato da Imagem');
      await visible(page, '[data-control="picture.color"]').click();
      const t1 = Date.now();
      await page.locator('[data-option="recolor-grayscale"]').first().click();
      let gray = await state();
      while (!(gray?.gray && gray.src.startsWith('blob:')) && Date.now() - t1 < 15_000) {
        await page.waitForTimeout(50);
        gray = await state();
      }
      const grayMs = Date.now() - t1;
      summary['jantarGrayMs'] = grayMs;
      await page.screenshot({ path: join(outDir, 'B-jantar-escala-de-cinza.png') });
      check(
        'B JANTAR: Cor › Escala de Cinza numa foto do jogo aparece no palco (assada no navegador)',
        !!gray?.gray && gray.src.startsWith('blob:'),
        JSON.stringify({ gray, ms: grayMs }),
      );
    }
    check('B erros de console/HTTP', problems.length === 0, JSON.stringify(problems.slice(0, 10)));
    await ctx.close();
  } finally {
    await editor.close();
    copy.cleanup();
  }
}

// ---------------------------------------------------------------------------

const browser = await launchEdge({ headed });
summary['loadBefore'] = machineLoad();
try {
  if (want('A')) await scenarioA(browser);
  if (want('B')) await scenarioB(browser);
} finally {
  await browser.close();
}
summary['loadAfter'] = machineLoad();
summary['checks'] = checks;
writeFileSync(
  join(outDir, ONLY ? `summary-${[...ONLY].join('')}.json` : 'summary.json'),
  JSON.stringify(summary, null, 2),
);
const failed = checks.filter((c) => !c.ok);
console.log(`\n[E08] ${checks.length - failed.length}/${checks.length} verificações ok — ${outDir}`);
process.exit(failed.length ? 1 : 0);
