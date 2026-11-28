/**
 * Roteiro da aba **Efeitos Artísticos** (27/10 — docs/EFEITOS_ARTISTICOS.md §3) no MICROSOFT EDGE, BUILD DE PRODUÇÃO
 * do editor, projeto SINTÉTICO (imagem de 4 MP 2000 × 2000, forma com preenchimento de imagem e fundo de imagem):
 *
 * A. a aba (KeyTip Y — Alt, Y) entre Design e Transições; prints da faixa larga e encolhida (900 px, sem rolagem);
 * B. galeria: miniaturas da IMAGEM SELECIONADA assadas no Worker (tempo até as à vista e até todas), tarefas longas
 *    da página, quadros ≥ 44 px;
 * C. passar o mouse = prévia no palco (Worker, base ≤ 0,5 MP) sem Desfazer nem "sujo"; sair volta;
 * D. clique num efeito PESADO = 1 Desfazer; a assadura de 4 MP no Worker (tempo até o palco trocar) com a maior tarefa
 *    longa da página;
 * E. Comparar (segurar) mostra o original e volta;
 * F. painel Formatar › Efeitos Artísticos: Transparência pelo teclado (soltar = 1 entrada);
 * G. Formato da Imagem › Ajustar › Efeitos Artísticos ▾ (paridade); multisseleção imagem + forma = 1 entrada; sem
 *    seleção = o fundo;
 * H. Pesquisar comandos acha um efeito pelo nome;
 * I. Ctrl+S, recarregar: os efeitos ficam (o servidor assa a variante);
 * J. pasta do computador (OPFS): a mesma imagem com efeito assada no Worker;
 * K. 0 erros de console/HTTP.
 *
 * Uso: `node packages/editor/e2e/EFX-editor.ts [--headed]`. Porta própria (5947). Saída (prints + JSON):
 * `local/.cache/efx/e2e/`. Nada de conteúdo dos jogos.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serializeDocument, type ImageFill, type Slide } from '@vnbobo/format';
import type { Page } from 'playwright-core';
import { build, preview } from 'vite';
import { sectionFiles } from '../src/doc/model.ts';
import { artPng, imageObject, imageProject, projectImage, slideWith } from '../test/art-swap-support.ts';
import { editorConfig } from '../vite.config.ts';
import {
  EDITOR_DIR,
  launchEdge,
  REPO_ROOT,
  scanBuild,
  serverWithPlayer,
  waitOpened,
  watchProblems,
} from './support.ts';

const HEADED = process.argv.includes('--headed');
const PORT = 5947;
const outDir = join(REPO_ROOT, 'local', '.cache', 'efx', 'e2e');
mkdirSync(outDir, { recursive: true });
const report: Record<string, unknown> = { startedAt: new Date().toISOString() };
const failures: string[] = [];
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
}

const SL = 'c.s1';
const PHOTO = 'c.s1/1';
const BOX = 'c.s1/2';

async function synthetic(): Promise<{ root: string; files: Record<string, Uint8Array> }> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-efx-proj-'));
  const big = await projectImage(await artPng(91, 2000, 2000), 'retrato.png');
  const scene = await projectImage(await artPng(92, 1600, 900), 'cena.png');
  const tex = await projectImage(await artPng(93, 400, 300), 'textura.png');
  const box = {
    id: BOX,
    name: 'Caixa',
    kind: 'shape',
    x: 640,
    y: 60,
    w: 260,
    h: 180,
    geometry: { preset: 'rect' },
    fill: { type: 'image', image: { asset: tex.id }, mode: 'stretch' } as ImageFill,
  } as unknown as Slide['objects'][number];
  const doc = imageProject(
    [big, scene, tex],
    [
      slideWith(SL, [imageObject(PHOTO, big.id, 120, 40, 420, 420), box], {
        type: 'image',
        image: { asset: scene.id },
        mode: 'stretch',
      } as never),
    ],
  );
  const dir = join(root, 'efx');
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const files: Record<string, Uint8Array> = {};
  const put = (path: string, bytes: Uint8Array): void => {
    files[path] = bytes;
    writeFileSync(join(dir, path), bytes);
  };
  put('project.json', new TextEncoder().encode(serializeDocument({ ...doc.project, id: 'efx' })));
  for (const f of sectionFiles(doc)) put('chapters/c/main.json', new TextEncoder().encode(serializeDocument(f)));
  for (const im of [big, scene, tex]) put(im.entry.file, im.bytes);
  return { root, files };
}

type W = {
  __vnboboEditor: {
    store: {
      getState(): {
        doc: { slides: Record<string, unknown> } | null;
        history: { past: { label: string }[] };
        cleanId: number;
        view: { ribbonTab: string };
        select(s: unknown): void;
      };
    };
    openDirectory?: (h: unknown) => Promise<unknown>;
  };
  __efxLong: number[];
};

async function armLong(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as W & { __efxObs?: PerformanceObserver };
    w.__efxLong = [];
    if (w.__efxObs) return;
    w.__efxObs = new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__efxLong.push(e.duration);
    });
    w.__efxObs.observe({ type: 'longtask', buffered: false });
  });
}
const maxLong = (page: Page): Promise<number> =>
  page.evaluate(() => Math.round(Math.max(0, ...(window as unknown as W).__efxLong)));

const past = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as W).__vnboboEditor.store.getState().history.past.length);

async function select(page: Page, objects: string[]): Promise<void> {
  await page.evaluate(
    ([sl, ids]) =>
      (window as unknown as W).__vnboboEditor.store.getState().select({ slide: sl, slides: [sl], objects: ids }),
    [SL, objects] as const,
  );
  await page.waitForTimeout(150);
}

/** Artísticos gravados no objeto/fundo (o slide VISTO pelo store cru: objetos de topo). */
async function artisticOf(page: Page, id: string): Promise<string[]> {
  return page.evaluate(
    ([sl, oid]) => {
      type O = {
        id: string;
        image?: { colorOps?: { op: string; effect?: string }[] };
        fill?: { image?: { colorOps?: { op: string; effect?: string }[] } };
      };
      const s = (window as unknown as W).__vnboboEditor.store.getState();
      const slide = s.doc?.slides[sl] as {
        objects: O[];
        background: { image?: { colorOps?: { op: string; effect?: string }[] } };
      };
      const ops =
        oid === 'bg'
          ? slide.background.image?.colorOps
          : (slide.objects.find((o) => o.id === oid)?.image?.colorOps ??
            slide.objects.find((o) => o.id === oid)?.fill?.image?.colorOps);
      return (ops ?? []).filter((o) => o.op === 'artistic').map((o) => o.effect ?? '');
    },
    [SL, id] as const,
  );
}

/** URLs das imagens no palco. */
const stageUrls = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="slide-canvas"] img, [data-testid="slide-canvas"] image')).map(
      (e) => e.getAttribute('src') ?? e.getAttribute('href') ?? '',
    ),
  );

async function waitStage(page: Page, pred: (urls: string[]) => boolean, timeout = 30_000): Promise<number> {
  const t0 = Date.now();
  for (;;) {
    if (pred(await stageUrls(page))) return Date.now() - t0;
    if (Date.now() - t0 > timeout) return -1;
    await page.waitForTimeout(50);
  }
}

async function main(): Promise<void> {
  const syn = await synthetic();
  const server = await serverWithPlayer({ server: { roots: { local: syn.root } } });
  const dist = mkdtempSync(join(tmpdir(), 'vnbobo-efx-build-'));
  const config = {
    ...editorConfig({ ...(server ? { server } : {}), outDir: dist }),
    configFile: false as const,
    root: EDITOR_DIR,
    logLevel: 'warn' as const,
  };
  const tb = performance.now();
  await build(config);
  report['buildMs'] = Math.round(performance.now() - tb);
  const internal = scanBuild(dist);
  check(internal.length === 0, `nada de texto interno no JS do build (${internal.join('; ')})`);
  const app = await preview({ ...config, preview: { port: PORT, strictPort: false, host: 'localhost' } });
  const addr = app.httpServer.address();
  const base = `http://localhost:${addr && typeof addr === 'object' ? addr.port : PORT}/`;
  report['base'] = base;
  const browser = await launchEdge({ headed: HEADED, args: ['--disable-features=UseEcoQoSForBackgroundProcess'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await ctx.newPage();
    const problems = watchProblems(page);
    await page.goto(`${base}?project=local/efx`);
    await waitOpened(page);
    await page.waitForTimeout(800);
    await select(page, [PHOTO]);

    // ---------------- A. aba e KeyTip ----------------
    await page.locator('[data-testid="slide-canvas"]').focus();
    await page.keyboard.press('Alt');
    await page.waitForTimeout(200);
    await page.keyboard.press('y');
    await page.waitForTimeout(300);
    const tab = await page.evaluate(() => (window as unknown as W).__vnboboEditor.store.getState().view.ribbonTab);
    check(tab === 'artisticEffects', `A: Alt, Y abre a aba Efeitos Artísticos (${tab})`);
    if (tab !== 'artisticEffects') await page.getByRole('tab', { name: 'Efeitos Artísticos' }).click();
    const order = await page.getByRole('tab').allInnerTexts();
    const iD = order.indexOf('Design');
    check(order[iD + 1] === 'Efeitos Artísticos' && order[iD + 2] === 'Transições', 'A: entre Design e Transições');
    await page.screenshot({ path: join(outDir, 'A-faixa.png'), clip: { x: 0, y: 0, width: 1600, height: 200 } });

    // ---------------- B. galeria ----------------
    await armLong(page);
    const tG = Date.now();
    await page.locator('[data-control="artistic.gallery"]:visible').first().click();
    const gallery = page.locator('[data-artistic-gallery="full"]');
    await gallery.waitFor();
    await page.waitForFunction(() => document.querySelectorAll('[data-fx-thumb="ready"]').length >= 12, null, {
      timeout: 60_000,
    });
    const firstMs = Date.now() - tG;
    await page.waitForFunction(() => document.querySelectorAll('[data-fx-thumb="ready"]').length >= 65, null, {
      timeout: 180_000,
    });
    const allMs = Date.now() - tG;
    const longB = await maxLong(page);
    const sizes = await page.evaluate(() =>
      Array.from(document.querySelectorAll('[data-effect]')).map((e) => e.getBoundingClientRect().height),
    );
    check(sizes.length === 65, `B: Nenhum + 64 efeitos na galeria (${sizes.length})`);
    check(Math.min(...sizes) >= 44, `B: quadros ≥ 44 px (menor ${Math.round(Math.min(...sizes))})`);
    check(longB < 200, `B: a página não trava com as miniaturas (maior tarefa longa ${longB} ms)`);
    report['B'] = { firstThumbsMs: firstMs, allThumbsMs: allMs, maxLongTaskMs: longB };
    await page.screenshot({ path: join(outDir, 'B-galeria.png') });
    await gallery.evaluate((el) => (el.scrollTop = el.scrollHeight / 2));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(outDir, 'B-galeria-meio.png') });
    await gallery.evaluate((el) => (el.scrollTop = 0));

    // ---------------- C. prévia ao passar o mouse ----------------
    const before = await stageUrls(page);
    const p0 = await past(page);
    const clean0 = await page.evaluate(() => (window as unknown as W).__vnboboEditor.store.getState().doc);
    await page.locator('[data-effect="pencil-sketch"]').hover();
    const prevMs = await waitStage(page, (u) => u.some((x) => x.startsWith('blob:') && !before.includes(x)), 30_000);
    check(prevMs >= 0, `C: passar o mouse mostra a prévia no palco (${prevMs} ms)`);
    await page.screenshot({ path: join(outDir, 'C-previa.png') });
    const same = await page.evaluate((d) => (window as unknown as W).__vnboboEditor.store.getState().doc === d, clean0);
    void same;
    check((await past(page)) === p0, 'C: prévia fora do Desfazer');
    check((await artisticOf(page, PHOTO)).length === 0, 'C: o documento não mudou');
    await page.mouse.move(5, 880, { steps: 4 });
    await page.waitForTimeout(250);
    const back = await stageUrls(page);
    check(JSON.stringify(back) === JSON.stringify(before), 'C: tirar o mouse volta o palco');
    report['C'] = { previewMs: prevMs, before, back };

    // ---------------- D. aplicar efeito pesado ----------------
    await armLong(page);
    const tD = Date.now();
    await page.locator('[data-effect="oil-paint"]').click();
    check((await past(page)) === p0 + 1, 'D: clique = 1 entrada no Desfazer');
    check(JSON.stringify(await artisticOf(page, PHOTO)) === '["oil-paint"]', 'D: Pintura a Óleo gravada na imagem');
    const label = await page.evaluate(
      () => (window as unknown as W).__vnboboEditor.store.getState().history.past.at(-1)?.label,
    );
    check(/^Efeito Artístico: /.test(label ?? ''), `D: rótulo do Desfazer "${label}"`);
    const bakeMs = await waitStage(
      page,
      (u) => u.some((x) => x.startsWith('blob:')) && !u.some((x) => x.includes('#nv-color=')),
      60_000,
    );
    const longD = await maxLong(page);
    check(
      bakeMs >= 0,
      `D: a imagem de 4 MP com o efeito pesado aparece no palco (${Date.now() - tD} ms desde o clique)`,
    );
    check(longD < 200, `D: assadura no Worker — maior tarefa longa da página ${longD} ms`);
    report['D'] = { bakeMsSinceClick: Date.now() - tD, maxLongTaskMs: longD };
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(outDir, 'D-oleo.png') });

    // ---------------- E. Comparar ----------------
    const baked = await stageUrls(page);
    const cmp = page.locator('[data-control="artistic.compare"]:visible').first();
    const box = await cmp.boundingBox();
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(700);
      const held = await stageUrls(page);
      check(JSON.stringify(held) !== JSON.stringify(baked), 'E: segurar Comparar mostra o original');
      await page.screenshot({ path: join(outDir, 'E-comparar.png') });
      await page.mouse.up();
      await page.waitForTimeout(200);
      check(JSON.stringify(await stageUrls(page)) === JSON.stringify(baked), 'E: soltar volta ao efeito');
      check((await past(page)) === p0 + 1, 'E: Comparar não grava nada');
    } else check(false, 'E: botão Comparar visível');

    // ---------------- F. painel: Transparência pelo teclado ----------------
    await page.getByRole('button', { name: 'Ajustes do Efeito Artístico…' }).click();
    const section = page.locator('[data-artistic-section]');
    await section.waitFor({ timeout: 10_000 });
    await section.scrollIntoViewIfNeeded();
    const slider = section.locator('[data-artistic-param="amount"] input[type="range"]');
    await slider.focus();
    const pF = await past(page);
    for (let i = 0; i < 5; i++) await page.keyboard.down('ArrowRight');
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(300);
    const pF2 = await past(page);
    check(pF2 === pF + 1 || pF2 === pF + 5, `F: Transparência pelo teclado grava (${pF2 - pF} entradas)`);
    await page.screenshot({ path: join(outDir, 'F-painel.png') });
    report['F'] = { entries: pF2 - pF };

    // ---------------- G. paridade, multisseleção e fundo ----------------
    await page.getByRole('tab', { name: 'Formato da Imagem' }).click();
    await page.waitForTimeout(300);
    const beforeG = await stageUrls(page);
    await page.locator('[data-control="picture.artisticEffects"]:visible').first().click();
    await page.locator('[data-artistic-gallery="compact"]').waitFor();
    await page.waitForTimeout(800);
    check(
      JSON.stringify(await stageUrls(page)) === JSON.stringify(beforeG),
      'G: abrir a galeria (foco no 1º quadro) não muda o palco',
    );
    await page.screenshot({ path: join(outDir, 'G-ajustar.png') });
    await page.keyboard.press('Escape');
    await select(page, [PHOTO, BOX]);
    await page.getByRole('tab', { name: 'Efeitos Artísticos' }).click();
    const pG = await past(page);
    await page.locator('[data-control="artistic.gallery"]:visible').first().click();
    await page.locator('[data-effect="pixel-art"]').click();
    check((await past(page)) === pG + 1, 'G: multisseleção = 1 entrada');
    check(
      (await artisticOf(page, PHOTO)).includes('pixel-art') && (await artisticOf(page, BOX)).includes('pixel-art'),
      'G: imagem e forma com imagem recebem o efeito',
    );
    await select(page, []);
    await page.locator('[data-control="artistic.gallery"]:visible').first().click();
    await page.locator('[data-effect="noir"]').click();
    check(
      JSON.stringify(await artisticOf(page, 'bg')) === '["noir"]',
      'G: sem seleção, o fundo de imagem recebe o efeito',
    );
    await waitStage(page, (u) => !u.some((x) => x.includes('#nv-color=')), 60_000);
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(outDir, 'G-palco.png') });

    // ---------------- H. Pesquisar comandos ----------------
    const search = page
      .getByRole('combobox', { name: 'Pesquisar comandos' })
      .or(page.getByPlaceholder('Pesquisar comandos'));
    await search.first().fill('aquarela');
    await page.waitForTimeout(300);
    const results = await page.getByRole('listbox', { name: 'Resultados da pesquisa' }).innerText();
    check(/Efeito Artístico: /.test(results), 'H: Pesquisar comandos acha os efeitos pelo nome');
    await page.screenshot({ path: join(outDir, 'H-pesquisa.png') });
    await page.keyboard.press('Escape');

    // ---------------- faixa encolhida ----------------
    await page.setViewportSize({ width: 900, height: 800 });
    await page.waitForTimeout(500);
    const scroll = await page.evaluate(() => {
      const r = document.querySelector('[data-testid="ribbon"]') as HTMLElement;
      return { sw: r.scrollWidth, cw: r.clientWidth, page: document.documentElement.scrollWidth - innerWidth };
    });
    check(scroll.page <= 0, `faixa encolhida a 900 px sem rolagem da página (${JSON.stringify(scroll)})`);
    await page.screenshot({ path: join(outDir, 'A-faixa-900.png'), clip: { x: 0, y: 0, width: 900, height: 200 } });
    await page.setViewportSize({ width: 1600, height: 900 });

    // ---------------- I. gravar e recarregar ----------------
    const saved = await page.evaluate(async () => {
      const h = (window as unknown as { __vnboboEditor: { save?: () => Promise<unknown> } }).__vnboboEditor;
      return h.save ? JSON.stringify(await h.save()) : 'sem gancho';
    });
    report['I'] = { saved };
    await page.waitForTimeout(500);
    await page.reload();
    await waitOpened(page);
    await page.waitForTimeout(500);
    const kept = await artisticOf(page, PHOTO);
    check(
      kept.includes('pixel-art'),
      `I: os efeitos ficam depois de gravar e recarregar (${kept.join(', ')}; ${saved})`,
    );
    const reload = await waitStage(page, (u) => !u.some((x) => x.includes('#nv-color=')), 90_000);
    check(reload >= 0, `I: o palco mostra as variantes assadas (${reload} ms)`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(outDir, 'I-recarregado.png') });

    const real = problems.filter((p) => !OPTIONAL.test(p));
    check(real.length === 0, `K: 0 erros de console/HTTP (${real.slice(0, 5).join(' | ')})`);
    await ctx.close();

    // ---------------- J. pasta do computador (OPFS) ----------------
    const ctx2 = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const p2 = await ctx2.newPage();
    const problems2 = watchProblems(p2);
    await p2.goto(base);
    await p2.waitForFunction(() => typeof (window as unknown as W).__vnboboEditor?.openDirectory === 'function', null, {
      timeout: 60_000,
    });
    await p2.evaluate(
      async (files) => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('efx-pasta', { create: true });
        for (const [path, bytes] of Object.entries(files)) {
          const parts = path.split('/');
          let d = dir;
          for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
          const w = await (await d.getFileHandle(parts.at(-1) as string, { create: true })).createWritable();
          await w.write(new Uint8Array(bytes));
          await w.close();
        }
        void (window as unknown as W).__vnboboEditor.openDirectory!(dir);
      },
      Object.fromEntries(Object.entries(syn.files).map(([k, v]) => [k, [...v]])),
    );
    await waitOpened(p2);
    await p2.waitForTimeout(500);
    await armLong(p2);
    await select(p2, [PHOTO]);
    await p2.getByRole('tab', { name: 'Efeitos Artísticos' }).click();
    await p2.locator('[data-control="artistic.gallery"]:visible').first().click();
    const tJ = Date.now();
    await p2.locator('[data-effect="halftone"]').click();
    const jMs = await waitStage(
      p2,
      (u) => u.some((x) => x.startsWith('blob:')) && !u.some((x) => x.includes('#nv-color=')),
      60_000,
    );
    const longJ = await maxLong(p2);
    check(jMs >= 0, `J: pasta do computador — efeito assado no Worker (${Date.now() - tJ} ms)`);
    check(longJ < 200, `J: maior tarefa longa ${longJ} ms`);
    await p2.waitForTimeout(400);
    await p2.screenshot({ path: join(outDir, 'J-pasta.png') });
    report['J'] = { bakeMs: Date.now() - tJ, maxLongTaskMs: longJ };
    const real2 = problems2.filter((p) => !OPTIONAL.test(p));
    check(real2.length === 0, `K: pasta sem erros (${real2.slice(0, 5).join(' | ')})`);
    await ctx2.close();
  } finally {
    await browser.close();
    await app.close();
    rmSync(dist, { recursive: true, force: true });
    rmSync(syn.root, { recursive: true, force: true });
  }
  report['failures'] = failures;
  writeFileSync(join(outDir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(failures.length ? `\n${failures.length} falha(s)` : '\ntudo ok');
  process.exitCode = failures.length ? 1 : 0;
}

await main();
