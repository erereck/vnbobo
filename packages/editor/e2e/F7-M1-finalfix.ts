/**
 * Roteiro da CORREÇÃO FINAL da M1 (F7 — ferramentas de imagem) no MICROSOFT EDGE, BUILD DE PRODUÇÃO com os ganchos da
 * M1 na memória (`F7-M1-hooks.ts`, inclusive o Pedido 3 — a faixa). Confere no app o que a verificação independente
 * achou (editor/CONTRACT.md, seção M1, "Correção final"):
 *
 * 1. **Cor Transparente noutra cor** numa imagem com "Definir Cor Transparente" do branco (como 131 objetos dos jogos):
 *    Formatar › Imagem › Cor Transparente… → clique no quadrado VERDE → Manter Alterações → a lista de cores fica sem
 *    a do branco (ela está ASSADA no PNG, e a origem a grava); Ctrl+B → no PNG gravado o branco E o verde têm alfa 0 e
 *    o vermelho 255; **Restaurar Imagem Original** → o `ImageRef` igual ao de antes (a do branco de volta).
 * 2. **Manter Alterações × cálculo** (imagem de 2400 × 1800): marca A (Remover) no círculo, marca B no quadrado e um
 *    clique IMEDIATO no botão (pelo DOM, sem esperar) → nada é gravado enquanto "Procurando…"; o botão nunca fica
 *    habilitado em "busy" (observador na página); depois, Manter Alterações → no PNG o círculo E o quadrado saíram.
 * 3. **Faixa › Formato da Imagem › Proporção ▾ › 1:1** (o controle do Pedido 3) = uma entrada, caixa quadrada.
 * 4. **Celular** (Edge emulado 800 × 360, toque): alvos de toque da janela ≥ 44 px (botões, interruptor, barra de
 *    tolerância, caixas de seleção); sem rolar: a prévia inteira, a barra da tolerância, o estado e os botões à
 *    vista; um traço com o DEDO (CDP `Input.dispatchTouchEvent`) + Manter Alterações = 1 entrada.
 * 5. 0 erros de console/HTTP.
 *
 * Uso: `node packages/editor/e2e/F7-M1-finalfix.ts [--headed]`. Saída: `local/.cache/editor/F7-M1/finalfix.json` e
 * prints. Imagens SINTÉTICAS (nada de `local/projects`). O Edge aberto aqui fecha no `finally`.
 *
 * Dono: M1 (F7).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serializeDocument, type AssetEntry, type ColorOp, type Project } from '@vnbobo/format';
import type { Page } from 'playwright-core';
import { build, preview, type InlineConfig } from 'vite';
import { encodePng } from '../src/image-tools/png.ts';
import { nodeDeflate, sha256Hex, sharpRgba } from '../test/image-tools-support.ts';
import { editorConfig } from '../vite.config.ts';
import { m1HooksPlugin } from './F7-M1-hooks.ts';
import { EDITOR_DIR, launchEdge, outDirFor, REPO_ROOT, waitOpened, watchProblems } from './support.ts';

const HEADED = process.argv.includes('--headed');
const outDir = outDirFor('F7-M1');
const report: Record<string, unknown> = { startedAt: new Date().toISOString() };
const failures: string[] = [];
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
}

const FIXTURE_DIR = join(REPO_ROOT, 'packages', 'format', 'fixtures', 'minimal');
const FIXTURE_ASSET = 'b0bddbff73a4d537';
const S1 = 'demo.s256';
const LOGO = 'demo.s256/2';
const S2 = 'demo.s257';
const BIG = 'demo.s257/50';
const WHITE: ColorOp = { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' };

/** Fundo branco, quadrado verde, círculo vermelho (frações da imagem: o mesmo desenho em qualquer tamanho). */
const SQUARE = { x0: 0.125, y0: 1 / 3, x1: 0.375, y1: 2 / 3 };
const CIRCLE = { cx: 0.72, cy: 0.5, r: 0.23 };
function drawing(w: number, h: number): Uint8Array {
  const rgba = new Uint8Array(w * h * 4);
  const r = CIRCLE.r * h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const sq = x >= SQUARE.x0 * w && x < SQUARE.x1 * w && y >= SQUARE.y0 * h && y < SQUARE.y1 * h;
      const ci = (x - CIRCLE.cx * w) ** 2 + (y - CIRCLE.cy * h) ** 2 <= r * r;
      rgba.set(sq ? [20, 170, 40, 255] : ci ? [210, 30, 30, 255] : [255, 255, 255, 255], i);
    }
  return rgba;
}

interface Img {
  png: Uint8Array;
  id: string;
  w: number;
  h: number;
}

async function image(w: number, h: number): Promise<Img> {
  const png = await encodePng(drawing(w, h), w, h, nodeDeflate);
  return { png, id: sha256Hex(png).slice(0, 16), w, h };
}

function writeProject(root: string, logo: Img, big: Img): string {
  const dir = join(root, 'm1fix');
  mkdirSync(join(dir, 'chapters', 'demo'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const project = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8').replaceAll(FIXTURE_ASSET, logo.id),
  ) as Project;
  project.id = 'm1fix';
  Object.assign(project.assets[logo.id] as AssetEntry, { bytes: logo.png.length, w: logo.w, h: logo.h });
  project.assets[big.id] = {
    ...(project.assets[logo.id] as AssetEntry),
    file: `assets/${big.id}.png`,
    bytes: big.png.length,
    w: big.w,
    h: big.h,
    originalName: 'grande.png',
    origin: [{ file: 'grande.png' }],
  };
  const section = JSON.parse(
    readFileSync(join(FIXTURE_DIR, 'chapters', 'demo', 'main.json'), 'utf8').replaceAll(FIXTURE_ASSET, logo.id),
  ) as { slides: { id: string; objects: Record<string, unknown>[] }[] };
  const l = section.slides[0]?.objects.find((o) => o['id'] === LOGO) as Record<string, unknown>;
  Object.assign(l, { x: 300, y: 40, w: 400, h: 300, image: { asset: logo.id, colorOps: [WHITE] } });
  section.slides[1]?.objects.push({
    id: BIG,
    name: 'Grande',
    kind: 'image',
    x: 300,
    y: 40,
    w: 400,
    h: 300,
    image: { asset: big.id },
  });
  writeFileSync(join(dir, 'project.json'), serializeDocument(project));
  writeFileSync(join(dir, 'chapters', 'demo', 'main.json'), serializeDocument(section));
  writeFileSync(join(dir, 'assets', `${logo.id}.png`), logo.png);
  writeFileSync(join(dir, 'assets', `${big.id}.png`), big.png);
  return dir;
}

interface Info {
  image: Record<string, unknown> | null;
  past: number;
  undo: string | null;
  part: string | null;
  dirty: boolean;
}

async function info(page: Page, slide: string, id: string): Promise<Info> {
  return page.evaluate(
    ([slide, id]) => {
      type O = { id: string; image?: Record<string, unknown> & { asset: string }; children?: O[] };
      type S = {
        doc: {
          slides: Record<string, { objects: O[] }>;
          project: { assets: Record<string, { origin?: { part?: string }[] }> };
        } | null;
        history: { past: unknown[] };
        undoLabel(): string | null;
        isDirty(): boolean;
      };
      const s = (window as unknown as { __vnboboEditor: { store: { getState(): S } } }).__vnboboEditor.store.getState();
      const find = (list: O[]): O | undefined => {
        for (const o of list) {
          if (o.id === id) return o;
          const c = o.children ? find(o.children) : undefined;
          if (c) return c;
        }
        return undefined;
      };
      const img = find(s.doc?.slides[slide]?.objects ?? [])?.image ?? null;
      const part =
        (img && s.doc?.project.assets[img.asset]?.origin?.find((o) => o.part?.startsWith('novelo-derived:'))?.part) ??
        null;
      return {
        image: img ? (JSON.parse(JSON.stringify(img)) as Record<string, unknown>) : null,
        past: s.history.past.length,
        undo: s.undoLabel(),
        part,
        dirty: s.isDirty(),
      };
    },
    [slide, id] as const,
  );
}

async function select(page: Page, slide: string, id: string): Promise<void> {
  await page.evaluate(
    ([sl, id]) => {
      type St = { getState(): { select(s: unknown): void; setView(v: unknown): void } };
      const st = (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store.getState();
      st.select({ slide: sl, slides: [sl], objects: [id] });
      st.setView({ focus: 'canvas', ribbonTab: 'pictureFormat' });
    },
    [slide, id] as const,
  );
}

async function openFromPane(page: Page, command: string): Promise<void> {
  await page.evaluate(() => {
    type St = { getState(): { setView(v: unknown): void } };
    (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store
      .getState()
      .setView({ taskPane: 'format' });
  });
  const pane = page.getByTestId('format-pane');
  await pane.waitFor({ timeout: 30_000 });
  await pane.locator('[data-format-tab="picture"]').click();
  await pane.locator(`[data-command="${command}"]`).click();
}

async function waitReady(page: Page, timeout = 120_000): Promise<void> {
  await page.waitForFunction(
    () => document.querySelector('[data-image-tool]')?.getAttribute('data-image-tool-state') === 'ready',
    null,
    { timeout },
  );
}

async function save(page: Page): Promise<void> {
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
}

/** Alfa do PNG gravado de um asset, num ponto em frações da imagem. */
async function alphaAt(dir: string, asset: string, fx: number, fy: number): Promise<number> {
  const r = await sharpRgba(new Uint8Array(readFileSync(join(dir, 'assets', `${asset}.png`))));
  const x = Math.floor(fx * r.w);
  const y = Math.floor(fy * r.h);
  return r.rgba[(y * r.w + x) * 4 + 3] as number;
}

/** Arrasta no canvas da janela (frações do canvas) com o mouse. */
async function strokeMouse(page: Page, from: [number, number], to: [number, number]): Promise<void> {
  const box = await page.locator('[data-image-tool-canvas]').boundingBox();
  if (!box) throw new Error('sem canvas');
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 5 });
  await page.mouse.up();
}

async function main(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-m1-fix-'));
  const dist = mkdtempSync(join(tmpdir(), 'vnbobo-m1-fix-editor-'));
  try {
    const logo = await image(640, 480);
    const big = await image(2400, 1800);
    const dir = writeProject(root, logo, big);
    const base = editorConfig({ server: { roots: { local: root } }, outDir: dist });
    const config: InlineConfig = {
      ...base,
      plugins: [m1HooksPlugin(), ...(base.plugins ?? [])],
      configFile: false,
      root: EDITOR_DIR,
      logLevel: 'warn',
    };
    await build(config);
    const srv = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
    const addr = srv.httpServer.address();
    const port = addr && typeof addr === 'object' ? addr.port : 5176;
    const url = `http://localhost:${port}/?project=local/m1fix`;
    const browser = await launchEdge({ headed: HEADED });
    try {
      // ------------------------------------------------------------ desktop
      const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
      const page = await context.newPage();
      const problems = watchProblems(page);
      await page.goto(url);
      check((await waitOpened(page)).ok, 'projeto sintético abriu');

      // 1. Cor Transparente no VERDE de uma imagem com o branco transparente
      await select(page, S1, LOGO);
      const before = await info(page, S1, LOGO);
      check(
        JSON.stringify(before.image?.['colorOps']) === JSON.stringify([WHITE]),
        'logo com "Definir Cor Transparente"',
      );
      await openFromPane(page, 'picture.transparentColor');
      await waitReady(page);
      const canvas = page.locator('[data-image-tool-canvas]');
      const cb = await canvas.boundingBox();
      if (!cb) throw new Error('sem canvas');
      await page.mouse.click(cb.x + cb.width * 0.25, cb.y + cb.height * 0.5); // o quadrado verde
      await page.waitForFunction(
        () => /fica transparente/.test(document.querySelector('[data-image-tool-status]')?.textContent ?? ''),
        null,
        { timeout: 60_000 },
      );
      await waitReady(page);
      check(
        (await page.locator('[data-image-tool-color]').getAttribute('data-image-tool-color')) === '20,170,40',
        'conta-gotas: o verde',
      );
      await page.getByTestId('image-tool-apply').click();
      await page.locator('[data-image-tool]').waitFor({ state: 'detached', timeout: 60_000 });
      const tc = await info(page, S1, LOGO);
      const tcAsset = String(tc.image?.['asset']);
      report['transparentColor'] = { image: tc.image, part: tc.part };
      check(tc.past === before.past + 1 && tc.undo === 'Cor Transparente', 'Cor Transparente: 1 entrada');
      check(tc.image?.['colorOps'] === undefined, 'a "Definir Cor Transparente" saiu da lista (está no PNG)');
      check(!!tc.part?.endsWith(':clr:FFFFFF-FFFFFF00'), `a origem grava a cor assada (${tc.part})`);
      await save(page);
      const aWhite = await alphaAt(dir, tcAsset, 0.02, 0.02);
      const aGreen = await alphaAt(dir, tcAsset, 0.25, 0.5);
      const aRed = await alphaAt(dir, tcAsset, CIRCLE.cx, CIRCLE.cy);
      report['transparentColorPng'] = { white: aWhite, green: aGreen, red: aRed };
      check(
        aWhite === 0 && aGreen === 0 && aRed === 255,
        `PNG gravado: branco ${aWhite}, verde ${aGreen}, vermelho ${aRed}`,
      );
      // Restaurar pelo painel → a original IGUAL
      await page.getByTestId('format-pane').locator('[data-command="picture.restoreOriginal"]').click();
      const restored = await info(page, S1, LOGO);
      report['restored'] = restored.image;
      check(
        JSON.stringify(restored.image) === JSON.stringify(before.image) &&
          restored.undo === 'Restaurar Imagem Original',
        `Restaurar: o ImageRef igual ao de antes (${JSON.stringify(restored.image)})`,
      );

      // 3. Faixa › Proporção ▾ › 1:1
      await select(page, S1, LOGO);
      const r0 = await info(page, S1, LOGO);
      const ctl = page.getByTestId('ribbon').locator('[data-control="picture.cropRatio"]:visible').first();
      await ctl.click();
      await page.getByRole('menuitem', { name: '1:1' }).click();
      const r1 = await info(page, S1, LOGO);
      const box = await page.evaluate(
        ([slide, id]) => {
          type O = { id: string; w: number; h: number };
          type S = { doc: { slides: Record<string, { objects: O[] }> } };
          const s = (
            window as unknown as { __vnboboEditor: { store: { getState(): S } } }
          ).__vnboboEditor.store.getState();
          const o = s.doc.slides[slide]?.objects.find((x) => x.id === id);
          return o ? { w: o.w, h: o.h } : null;
        },
        [S1, LOGO] as const,
      );
      check(
        r1.past === r0.past + 1 && !!box && Math.abs(box.w - box.h) < 1e-6,
        `faixa › Proporção ▾ › 1:1: 1 entrada, ${JSON.stringify(box)}`,
      );

      // 2. Manter Alterações × cálculo (imagem grande)
      await select(page, S2, BIG);
      const b0 = await info(page, S2, BIG);
      await page.evaluate(() => {
        const w = window as unknown as { __m1Race?: { busy: number; enabledWhileBusy: number } };
        const r = { busy: 0, enabledWhileBusy: 0 };
        w.__m1Race = r;
        const test = (): void => {
          const el = document.querySelector('[data-image-tool]');
          if (el?.getAttribute('data-image-tool-state') !== 'busy') return;
          r.busy++;
          const b = document.querySelector<HTMLButtonElement>('[data-testid="image-tool-apply"]');
          if (b && !b.disabled) r.enabledWhileBusy++;
        };
        new MutationObserver(test).observe(document.body, { subtree: true, childList: true, attributes: true });
      });
      await openFromPane(page, 'picture.removeBackground');
      await waitReady(page);
      await page.locator('[data-image-tool] [data-command="picture.markRemove"]').click();
      await strokeMouse(page, [CIRCLE.cx - 0.05, CIRCLE.cy], [CIRCLE.cx + 0.05, CIRCLE.cy]);
      await strokeMouse(page, [0.2, 0.5], [0.3, 0.5]);
      // clique IMEDIATO pelo DOM (sem esperar o botão habilitar)
      const immediate = await page.evaluate(() => {
        const b = document.querySelector<HTMLButtonElement>('[data-testid="image-tool-apply"]');
        const st = document.querySelector('[data-image-tool]')?.getAttribute('data-image-tool-state') ?? null;
        const disabled = !!b?.disabled;
        b?.click();
        return { state: st, disabled };
      });
      report['raceImmediate'] = immediate;
      check(
        immediate.state !== 'busy' || immediate.disabled,
        `clique imediato com "${immediate.state}": botão ${immediate.disabled ? 'desabilitado' : 'HABILITADO'}`,
      );
      await page.waitForTimeout(300);
      const mid = await info(page, S2, BIG);
      check(mid.past === b0.past, 'nada gravado durante "Procurando…"');
      await waitReady(page);
      await page.getByTestId('image-tool-apply').click();
      await page.locator('[data-image-tool]').waitFor({ state: 'detached', timeout: 60_000 });
      const race = await page.evaluate(
        () => (window as unknown as { __m1Race: { busy: number; enabledWhileBusy: number } }).__m1Race,
      );
      report['race'] = race;
      check(
        race.busy > 0 && race.enabledWhileBusy === 0,
        `"busy" visto ${race.busy}×, botão habilitado em busy ${race.enabledWhileBusy}×`,
      );
      const b1 = await info(page, S2, BIG);
      check(b1.past === b0.past + 1, 'Manter Alterações: 1 entrada');
      await save(page);
      const bAsset = String(b1.image?.['asset']);
      const circ = await alphaAt(dir, bAsset, CIRCLE.cx, CIRCLE.cy);
      const sq = await alphaAt(dir, bAsset, 0.25, 0.5);
      report['racePng'] = { circle: circ, square: sq };
      check(circ === 0 && sq === 0, `PNG gravado: o círculo (marca A) ${circ} e o quadrado (marca B) ${sq} saíram`);
      const bad = problems.filter((p) => !OPTIONAL.test(p));
      report['problems'] = bad;
      check(bad.length === 0, `desktop: 0 erros de console/HTTP (${bad.slice(0, 3).join(' | ')})`);
      await context.close();

      // ------------------------------------------------------------ 4. celular 800 × 360, toque
      const phone = await browser.newContext({ viewport: { width: 800, height: 360 }, hasTouch: true, isMobile: true });
      const p2 = await phone.newPage();
      const problems2 = watchProblems(p2);
      await p2.goto(url);
      check((await waitOpened(p2)).ok, 'celular: projeto abriu');
      await select(p2, S2, BIG);
      const m0 = await info(p2, S2, BIG);
      await p2.evaluate(
        ([slide, object]) => {
          type St = { getState(): { setViewExt(a: string, v: unknown): void } };
          (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store
            .getState()
            .setViewExt('imageTools', { mode: 'removeBackground', slide, object });
        },
        [S2, BIG] as const,
      );
      await waitReady(p2);
      const layout = await p2.evaluate(() => {
        const win = document.querySelector('[data-image-tool]') as HTMLElement;
        const rect = (el: Element | null) => {
          const r = el?.getBoundingClientRect();
          return r ? { x: r.x, y: r.y, w: r.width, h: r.height, bottom: r.bottom, right: r.right } : null;
        };
        const targets: { what: string; w: number; h: number }[] = [];
        const add = (what: string, el: Element | null): void => {
          const r = el?.getBoundingClientRect();
          if (r && r.width > 0) targets.push({ what, w: Math.round(r.width), h: Math.round(r.height) });
        };
        win.querySelectorAll('button').forEach((b) => add(`botão "${b.textContent?.trim()}"`, b));
        win.querySelectorAll('input[type="range"]').forEach((i) => add('barra de tolerância', i));
        win.querySelectorAll('input[role="switch"]').forEach((i) => add('interruptor', i));
        win.querySelectorAll('input[type="checkbox"]:not([role="switch"])').forEach((i) => add('caixa de seleção', i));
        const content = win.querySelector('.fui-DialogContent') as HTMLElement | null;
        return {
          coarse: matchMedia('(pointer: coarse)').matches,
          viewport: { w: innerWidth, h: innerHeight },
          surface: rect(win),
          stage: rect(win.querySelector('[data-image-tool-canvas]')?.parentElement ?? null),
          canvas: rect(win.querySelector('[data-image-tool-canvas]')),
          slider: rect(win.querySelector('input[type="range"]')),
          status: rect(win.querySelector('[data-image-tool-status]')),
          apply: rect(win.querySelector('[data-testid="image-tool-apply"]')),
          content: rect(content),
          state: win.getAttribute('data-image-tool-state'),
          applyDisabled:
            (win.querySelector('[data-testid="image-tool-apply"]') as HTMLButtonElement | null)?.disabled ?? null,
          contentScroll: content ? { scroll: content.scrollHeight, client: content.clientHeight } : null,
          targets,
        };
      });
      report['phone'] = layout;
      check(layout.coarse, 'celular: (pointer: coarse)');
      check(
        layout.state === 'ready' && layout.applyDisabled === false,
        `celular: com a sugestão à vista, Manter Alterações habilitado (${layout.state}, desabilitado: ${layout.applyDisabled})`,
      );
      const small = layout.targets.filter((t) => t.w < 44 || t.h < 44);
      check(
        small.length === 0,
        `celular: alvos de toque ≥ 44 px (${small.map((t) => `${t.what} ${t.w}×${t.h}`).join(', ')})`,
      );
      // à vista = dentro da tela E (o que está no conteúdo da janela) dentro da área visível dele
      const inView = (r: { y: number; bottom: number } | null, clip = layout.content): boolean =>
        !!r &&
        r.y >= 0 &&
        r.bottom <= layout.viewport.h + 0.5 &&
        (!clip || (r.y >= clip.y - 0.5 && r.bottom <= clip.bottom + 0.5));
      check(
        inView(layout.canvas) && inView(layout.slider) && inView(layout.status) && inView(layout.apply, null),
        'celular: prévia, tolerância, estado e botões à vista sem rolar',
      );
      check(
        !!layout.canvas &&
          !!layout.stage &&
          layout.canvas.y >= layout.stage.y - 0.5 &&
          layout.canvas.bottom <= layout.stage.bottom + 0.5,
        'celular: a prévia inteira dentro da área (sem corte)',
      );
      check(
        !layout.contentScroll || layout.contentScroll.scroll <= layout.contentScroll.client + 1,
        `celular: a janela não precisa rolar (${JSON.stringify(layout.contentScroll)})`,
      );
      await p2.screenshot({ path: join(outDir, 'finalfix-phone.png') });
      // traço com o DEDO (Marcar Áreas para Remover no quadrado) e Manter Alterações por toque
      await p2.locator('[data-image-tool] [data-command="picture.markRemove"]').tap();
      const cv = await p2.locator('[data-image-tool-canvas]').boundingBox();
      if (!cv) throw new Error('sem canvas no celular');
      const cdp = await phone.newCDPSession(p2);
      const pt = (fx: number, fy: number) => ({ x: cv.x + cv.width * fx, y: cv.y + cv.height * fy, id: 1 });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [pt(0.2, 0.5)] });
      for (const fx of [0.23, 0.26, 0.3])
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [pt(fx, 0.5)] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await p2
        .waitForFunction(
          () => document.querySelector('[data-image-tool]')?.getAttribute('data-image-tool-state') === 'busy',
          null,
          { timeout: 10_000 },
        )
        .catch(() => undefined);
      await waitReady(p2);
      await p2.getByTestId('image-tool-apply').tap();
      await p2.locator('[data-image-tool]').waitFor({ state: 'detached', timeout: 60_000 });
      const m1 = await info(p2, S2, BIG);
      check(
        m1.past === m0.past + 1 && m1.undo === 'Remover Plano de Fundo',
        'celular: traço com o dedo + Manter Alterações = 1 entrada',
      );
      const bad2 = problems2.filter((p) => !OPTIONAL.test(p));
      check(bad2.length === 0, `celular: 0 erros de console/HTTP (${bad2.slice(0, 3).join(' | ')})`);
      await phone.close();
    } finally {
      await browser.close();
      await srv.close();
    }
  } catch (e) {
    failures.push(`exceção: ${e instanceof Error ? (e.message.split('\n')[0] ?? '') : String(e)}`);
    console.error(e);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(dist, { recursive: true, force: true });
    report['failures'] = failures;
    report['finishedAt'] = new Date().toISOString();
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'finalfix.json'), JSON.stringify(report, null, 2));
    console.log(
      `\n${failures.length ? `FALHOU (${failures.length})` : 'OK'} — relatório em ${join(outDir, 'finalfix.json')}`,
    );
  }
  if (failures.length) process.exitCode = 1;
}

await main();
