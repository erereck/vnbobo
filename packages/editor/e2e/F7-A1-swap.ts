/**
 * Roteiro da A1 (F7 — **Trocar por versões melhores…**) no MICROSOFT EDGE, BUILD DE PRODUÇÃO do editor com os
 * ganchos da A1 aplicados NA MEMÓRIA (`F7-A1-hooks.ts`: a sobreposição, os comandos e o menu da imagem — os pedidos
 * do CONTRACT; o leitor de `.pptx` do núcleo do importador já é do produto) — o fluxo inteiro "atrás do gancho", com o
 * decodificador do NAVEGADOR (`createImageBitmap`/canvas, `decode.ts`):
 *
 * A. **Projeto sintético** (artes geradas aqui; projeto do editor): botão direito na imagem (Shift+F10) → "Trocar por
 *    versões melhores…" → **Pasta de imagens…** (o seletor de pasta devolve uma pasta do OPFS — o nativo não é
 *    automatizável; confere que foi pedido SÓ PARA LEITURA) → grade → Aplicar → o palco mostra a nova; Ctrl+Z volta.
 * B. O mesmo pelo **Arquivo do PowerPoint…** (um `.pptx` sintético pelo seletor de arquivo de verdade).
 * C. **SUB** (cópia; `local/art-sources.json`; pula sem `local/`): o PowerPoint de artes pelo seletor de arquivo
 *    (SOMENTE LEITURA: sha256 + data antes = depois) → a proposta no Edge = a do Node (`local/.cache/a1/real.json`) →
 *    Aplicar num projeto "em migração" pede a escolha → **Concluir migração e trocar** (a pergunta de verdade) → as
 *    trocas no documento, o palco desenha, Ctrl+Z volta. Tempo da análise dentro da página e a maior tarefa longa.
 * D. 0 erros de console/HTTP (fora os arquivos opcionais da persistência).
 *
 * Uso: `node packages/editor/e2e/F7-A1-swap.ts [--headed]`. Saída: `local/.cache/editor/F7-A1/` (prints + JSON).
 *
 * Dono: A1 (F7).
 */
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Page } from 'playwright-core';
import { serializeDocument } from '@vnbobo/format';
import { build, preview, type InlineConfig } from 'vite';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { sectionFiles } from '../src/doc/model.ts';
import { editorConfig } from '../vite.config.ts';
import {
  artPng,
  derive,
  imageObject,
  imageProject,
  pptxWith,
  projectImage,
  slideWith,
  type ProjectImage,
} from '../test/art-swap-support.ts';
import { a1HooksPlugin } from './F7-A1-hooks.ts';
import {
  copyLocalProject,
  EDITOR_DIR,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  waitOpened,
  watchProblems,
} from './support.ts';

const HEADED = process.argv.includes('--headed');
const outDir = outDirFor('F7-A1');
const report: Record<string, unknown> = { startedAt: new Date().toISOString() };
const failures: string[] = [];
const OPTIONAL = /HTTP 404 .*(\.novelo-save\.json|editor\.json|patches\/editor\.json)$/;

function check(ok: boolean, what: string): void {
  console.log(`${ok ? 'ok  ' : 'FALHOU'} ${what}`);
  if (!ok) failures.push(what);
}

// ---------------------------------------------------------------------------
// Build com os ganchos
// ---------------------------------------------------------------------------

async function startHooked(
  server: ProjectServerOptions,
): Promise<{ base: string; close(): Promise<void>; buildMs: number; dist: string }> {
  const dist = mkdtempSync(join(tmpdir(), 'vnbobo-a1-editor-'));
  const base = editorConfig({ server, outDir: dist });
  const config: InlineConfig = {
    ...base,
    plugins: [a1HooksPlugin(), ...(base.plugins ?? [])],
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
  };
  const t0 = performance.now();
  await build(config);
  const buildMs = performance.now() - t0;
  const srv = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
  const addr = srv.httpServer.address();
  const port = addr && typeof addr === 'object' ? addr.port : 5176;
  return {
    base: `http://localhost:${port}/`,
    buildMs,
    dist,
    close: async () => {
      await srv.close();
      rmSync(dist, { recursive: true, force: true });
    },
  };
}

interface ZipChunk {
  file: string;
  bytes: number;
  gzip: number;
  inEntry: boolean;
}

/** Pedaços JS de um build: o de ENTRADA (o `<script>` do `index.html`) e o do leitor de ZIP (pelo texto do erro dele). */
function bundleInfo(dist: string): { entryGzip: number; zip: ZipChunk | null } {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const entry = /<script[^>]+src="\.\/assets\/([^"]+\.js)"/.exec(html)?.[1] ?? '';
  const dir = join(dist, 'assets');
  let entryGzip = 0;
  let zip: ZipChunk | null = null;
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    const buf = readFileSync(join(dir, f));
    if (f === entry) entryGzip = gzipSync(buf, { level: 9 }).byteLength;
    if (buf.includes('EOCD não encontrado')) {
      zip = { file: f, bytes: buf.byteLength, gzip: gzipSync(buf, { level: 9 }).byteLength, inEntry: f === entry };
    }
  }
  return { entryGzip, zip };
}

/** O build de hoje (SEM os ganchos — a A1 ainda não entra no app): a base do peso que os ganchos acrescentam. */
async function plainEntryGzip(server: ProjectServerOptions): Promise<number> {
  const dist = mkdtempSync(join(tmpdir(), 'vnbobo-a1-plain-'));
  try {
    await build({ ...editorConfig({ server, outDir: dist }), configFile: false, root: EDITOR_DIR, logLevel: 'warn' });
    return bundleInfo(dist).entryGzip;
  } finally {
    rmSync(dist, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Projeto sintético
// ---------------------------------------------------------------------------

interface Synthetic {
  root: string;
  small: ProjectImage;
  folder: Record<string, Uint8Array>;
  pptxPath: string;
}

async function synthetic(): Promise<Synthetic> {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-a1-proj-'));
  const big = await artPng(71, 900, 1200, { transparent: true });
  const scene = await artPng(72, 1600, 900);
  const small = await projectImage(await derive(big, { side: 210 }), 'heroi.png');
  const bg = await projectImage(await derive(scene, { side: 640, format: 'jpeg', quality: 70 }), 'praia.jpg');
  const doc = imageProject(
    [small, bg],
    [
      slideWith('c.s1', [imageObject('c.s1/1', small.id, 380, 120, 210, 280)], {
        type: 'image',
        image: { asset: bg.id },
        mode: 'stretch',
      } as never),
    ],
  );
  const dir = join(root, 'artes');
  mkdirSync(join(dir, 'chapters', 'c'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'project.json'), serializeDocument({ ...doc.project, id: 'artes' }));
  for (const f of sectionFiles(doc)) writeFileSync(join(dir, 'chapters', 'c', 'main.json'), serializeDocument(f));
  for (const im of [small, bg]) writeFileSync(join(dir, im.entry.file), im.bytes);
  const pptxPath = join(root, 'Artes.pptx');
  writeFileSync(
    pptxPath,
    pptxWith({ 'image1.png': big, 'image2.png': scene, 'image3.png': await artPng(73, 700, 700) }),
  );
  return { root, small, folder: { 'personagens/heroi.png': big, 'fundos/praia.png': scene }, pptxPath };
}

// ---------------------------------------------------------------------------
// Na página
// ---------------------------------------------------------------------------

/** Estado do store que o roteiro confere (pelo gancho de teste do app). */
async function storeInfo(
  page: Page,
  objs: readonly [string, string][],
): Promise<{ assets: string[]; past: number; shown: string[] }> {
  return page.evaluate((list) => {
    type S = {
      doc: {
        project: { assets: Record<string, unknown> };
        slides: Record<
          string,
          { objects: { id: string; image?: { asset: string } }[]; background?: { image?: { asset: string } } }
        >;
      } | null;
      history: { past: unknown[] };
    };
    const s = (window as unknown as { __vnboboEditor: { store: { getState(): S } } }).__vnboboEditor.store.getState();
    const shown = list.map(([slide, id]) => {
      const sl = s.doc?.slides[slide];
      if (id === 'bg') return sl?.background?.image?.asset ?? '';
      return sl?.objects.find((o) => o.id === id)?.image?.asset ?? '';
    });
    return { assets: Object.keys(s.doc?.project.assets ?? {}), past: s.history.past.length, shown };
  }, objs);
}

/** Abre a janela pelo menu da imagem (Shift+F10 com a imagem selecionada) — o caminho do menu de contexto. */
async function openFromImageMenu(page: Page, slide: string, object: string): Promise<boolean> {
  await page.evaluate(
    ([sl, id]) => {
      type St = { getState(): { select(s: unknown): void } };
      (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store
        .getState()
        .select({ slide: sl, slides: [sl], objects: [id] });
    },
    [slide, object] as const,
  );
  await page.locator('[data-testid="slide-canvas"]').focus();
  await page.keyboard.press('Shift+F10');
  const item = page.getByRole('menuitem', { name: 'Trocar por versões melhores…' });
  try {
    await item.waitFor({ timeout: 5000 });
  } catch {
    return false;
  }
  await item.click();
  await page.getByRole('dialog', { name: 'Trocar por versões melhores' }).waitFor();
  return true;
}

async function waitState(page: Page, state: string, timeout = 300_000): Promise<void> {
  await page.locator(`[data-art-swap-state="${state}"]`).first().waitFor({ timeout });
}

/** Mede a análise DENTRO da página: do clique ao estado "review", e a maior tarefa longa no meio. */
async function armTiming(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __a1: { t0: number; long: number[]; done?: number } };
    w.__a1 = { t0: 0, long: [] };
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) w.__a1.long.push(e.duration);
    }).observe({ type: 'longtask', buffered: false });
    document.addEventListener('click', () => (w.__a1.t0 ||= performance.now()), { capture: true, once: true });
    const mo = new MutationObserver(() => {
      if (!w.__a1.done && document.querySelector('[data-art-swap-state="review"]')) {
        w.__a1.done = performance.now();
        mo.disconnect();
      }
    });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true });
  });
}

async function readTiming(page: Page): Promise<{ ms: number; maxLongTask: number; longTasks: number }> {
  return page.evaluate(() => {
    const w = window as unknown as { __a1: { t0: number; long: number[]; done?: number } };
    return {
      ms: (w.__a1.done ?? 0) - w.__a1.t0,
      maxLongTask: Math.max(0, ...w.__a1.long),
      longTasks: w.__a1.long.length,
    };
  });
}

const rowsInfo = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-art-swap-row]')].map((r) => ({
      id: r.dataset['artSwapRow'] as string,
      checked: (r.querySelector('input[type="checkbox"]') as HTMLInputElement | null)?.checked ?? false,
      text: r.textContent ?? '',
    })),
  );

// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const syn = await synthetic();
  const sub =
    existsSync(join(REPO_ROOT, 'local', 'art-sources.json')) &&
    existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste'))
      ? copyLocalProject('subteste')
      : null;
  const art = sub
    ? ((
        JSON.parse(readFileSync(join(REPO_ROOT, 'local', 'art-sources.json'), 'utf8')) as Record<
          string,
          { file: string }
        >
      )['subteste']?.file ?? null)
    : null;
  // uma raiz `local` só: a cópia do SUB (as imagens vêm do original, só leitura, pelo `assetRoots`) e o sintético
  // como `local/artes` (com as imagens dele na própria pasta)
  const server: ProjectServerOptions = sub
    ? { roots: { local: join(sub.dir, '..') }, assetRoots: { local: join(REPO_ROOT, 'local', 'projects') } }
    : { roots: { local: syn.root } };
  if (sub) cpSync(join(syn.root, 'artes'), join(sub.dir, '..', 'artes'), { recursive: true });
  const app = await startHooked(server);
  report['buildMs'] = Math.round(app.buildMs);
  report['internalText'] = scanBuild(app.dist);
  check((report['internalText'] as string[]).length === 0, 'nada de texto interno no JS do build');
  const hooked = bundleInfo(app.dist);
  const plain = await plainEntryGzip(server);
  report['bundle'] = {
    entryGzip: hooked.entryGzip,
    plainEntryGzip: plain,
    a1EntryGzip: hooked.entryGzip - plain,
    zipChunk: hooked.zip,
  };
  check(
    !!hooked.zip && !hooked.zip.inEntry,
    `o leitor de .pptx num pedaço à parte, carregado sob demanda (${hooked.zip?.file} ${hooked.zip?.gzip} B gzip)`,
  );
  const browser = await launchEdge({ headed: HEADED });
  try {
    // ---------------- A. sintético, pasta (OPFS) ----------------
    const page = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
    const problems = watchProblems(page);
    await page.goto(`${app.base}?project=local/artes`);
    await waitOpened(page);
    const objs: [string, string][] = [
      ['c.s1', 'c.s1/1'],
      ['c.s1', 'bg'],
    ];
    const before = await storeInfo(page, objs);
    check(
      await openFromImageMenu(page, 'c.s1', 'c.s1/1'),
      'A: menu da imagem → "Trocar por versões melhores…" abre a janela',
    );
    // a pasta: o seletor devolve uma pasta do OPFS com as artes (gravada pelo roteiro) — e registra o modo pedido
    await page.evaluate(
      async (files) => {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle('artes-a1', { create: true });
        for (const [path, bytes] of Object.entries(files)) {
          const parts = path.split('/');
          let d = dir;
          for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
          const fh = await d.getFileHandle(parts.at(-1) as string, { create: true });
          const wr = await fh.createWritable();
          await wr.write(new Uint8Array(bytes));
          await wr.close();
        }
        const w = window as unknown as { __a1Picker: unknown[]; showDirectoryPicker: (o: unknown) => Promise<unknown> };
        w.__a1Picker = [];
        w.showDirectoryPicker = async (o: unknown) => {
          w.__a1Picker.push(o);
          return dir;
        };
      },
      Object.fromEntries(Object.entries(syn.folder).map(([k, v]) => [k, [...v]])),
    );
    await armTiming(page);
    await page.getByTestId('art-swap-folder').click();
    await waitState(page, 'review', 60_000);
    const tA = await readTiming(page);
    const picker = await page.evaluate(() => (window as unknown as { __a1Picker: { mode?: string }[] }).__a1Picker);
    check(picker.length === 1 && picker[0]?.mode === 'read', 'A: a pasta é pedida SÓ PARA LEITURA (mode: read)');
    const rowsA = await rowsInfo(page);
    check(rowsA.length === 2 && rowsA.every((r) => r.checked), `A: 2 pares, os 2 marcados (${rowsA.length})`);
    await page.screenshot({ path: join(outDir, 'A-grade.png') });
    await page.getByTestId('art-swap-apply').click();
    await waitState(page, 'done', 60_000);
    const afterA = await storeInfo(page, objs);
    check(afterA.past === before.past + 1, 'A: Aplicar = 1 entrada de desfazer');
    check(
      afterA.shown.every((a, i) => a && a !== before.shown[i]),
      'A: o objeto e o fundo mostram as imagens novas',
    );
    await page.getByRole('button', { name: 'Fechar' }).click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(outDir, 'A-palco.png') });
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(200);
    const undoneA = await storeInfo(page, objs);
    check(undoneA.shown.join() === before.shown.join(), 'A: Ctrl+Z volta as imagens antigas');
    report['A'] = { analysisMs: Math.round(tA.ms), maxLongTaskMs: Math.round(tA.maxLongTask), rows: rowsA.length };

    // ---------------- B. sintético, arquivo do PowerPoint ----------------
    check(await openFromImageMenu(page, 'c.s1', 'c.s1/1'), 'B: a janela abre de novo');
    await armTiming(page);
    const chooser = page.waitForEvent('filechooser');
    await page.getByTestId('art-swap-pptx').click();
    await (await chooser).setFiles(syn.pptxPath);
    await waitState(page, 'review', 60_000);
    const tB = await readTiming(page);
    const rowsB = await rowsInfo(page);
    check(
      rowsB.length === 2 && rowsB.every((r) => r.checked) && rowsB.some((r) => r.text.includes('image1.png')),
      `B: o .pptx sintético dá os mesmos 2 pares (${rowsB.length})`,
    );
    await page.getByRole('button', { name: 'Cancelar' }).click();
    report['B'] = { analysisMs: Math.round(tB.ms), rows: rowsB.length };
    const realProblems = problems.filter((p) => !OPTIONAL.test(p));
    check(realProblems.length === 0, `A/B: 0 erros de console/HTTP (${realProblems.join(' | ')})`);
    await page.context().close();

    // ---------------- C. SUB (cópia) × PowerPoint de artes ----------------
    if (sub && art && existsSync(art)) {
      const fp = (p: string): string =>
        `${createHash('sha256').update(readFileSync(p)).digest('hex')}@${statSync(p).mtimeMs}`;
      const original = fp(art);
      const p2 = await (await browser.newContext({ viewport: { width: 1366, height: 768 } })).newPage();
      const problems2 = watchProblems(p2);
      await p2.goto(`${app.base}?project=local/subteste`);
      await waitOpened(p2);
      // a janela pelo estado de visão (a mesma do comando; o slide inicial não precisa ter imagem)
      await p2.evaluate(() => {
        type St = { getState(): { setViewExt(k: string, v: unknown): void } };
        (window as unknown as { __vnboboEditor: { store: St } }).__vnboboEditor.store
          .getState()
          .setViewExt('artSwapDialog', { open: true });
      });
      await p2.getByRole('dialog', { name: 'Trocar por versões melhores' }).waitFor();
      await armTiming(p2);
      const ch = p2.waitForEvent('filechooser');
      await p2.getByTestId('art-swap-pptx').click();
      await (await ch).setFiles(art);
      await waitState(p2, 'review', 600_000);
      const tC = await readTiming(p2);
      const rowsC = await rowsInfo(p2);
      const node = existsSync(join(REPO_ROOT, 'local', '.cache', 'a1', 'real.json'))
        ? (JSON.parse(readFileSync(join(REPO_ROOT, 'local', '.cache', 'a1', 'real.json'), 'utf8')) as {
            stats: { pairs: number; marked: number };
            rows?: { current: string; marked: boolean }[];
          })
        : null;
      const marked = rowsC.filter((r) => r.checked).length;
      check(
        !!node && rowsC.length === node.stats.pairs && marked === node.stats.marked,
        `C: a proposta no Edge = a do Node (pares ${rowsC.length}/${node?.stats.pairs}, marcados ${marked}/${node?.stats.marked})`,
      );
      // linha a linha: a mesma imagem do projeto, com a mesma marcação (o decodificador do Edge × o `sharp`)
      const edgeRows = new Set(rowsC.map((r) => `${r.id}:${r.checked ? 'M' : '-'}`));
      const nodeRows = new Set((node?.rows ?? []).map((r) => `${r.current}:${r.marked ? 'M' : '-'}`));
      const onlyEdge = [...edgeRows].filter((k) => !nodeRows.has(k));
      const onlyNode = [...nodeRows].filter((k) => !edgeRows.has(k));
      check(
        !!node?.rows && onlyEdge.length === 0 && onlyNode.length === 0,
        `C: linha a linha, Edge = Node (${edgeRows.size} linhas; só no Edge ${onlyEdge.length}, só no Node ${onlyNode.length})`,
      );
      await p2.screenshot({ path: join(outDir, 'C-grade.png') });
      const before2 = await p2.evaluate(
        () =>
          (
            window as unknown as { __vnboboEditor: { store: { getState(): { history: { past: unknown[] } } } } }
          ).__vnboboEditor.store.getState().history.past.length,
      );
      await p2.getByTestId('art-swap-apply').click();
      await p2.getByTestId('art-swap-conclude').waitFor({ timeout: 120_000 });
      check(true, 'C: projeto "em migração": Aplicar pede a escolha antes de gravar');
      await p2.getByTestId('art-swap-conclude').click();
      await p2.getByTestId('conclude-confirm').click();
      await waitState(p2, 'done', 300_000);
      const swapped = await p2.evaluate(() => {
        const s = (
          window as unknown as { __vnboboEditor: { store: { getState(): { history: { past: { label: string }[] } } } } }
        ).__vnboboEditor.store.getState();
        return { past: s.history.past.length, label: s.history.past.at(-1)?.label ?? '' };
      });
      check(
        swapped.past === before2 + 1 && swapped.label === 'Trocar por versões melhores',
        'C: a troca entrou numa entrada de desfazer',
      );
      check(
        existsSync(join(sub.dir, 'editor.json')) &&
          JSON.parse(readFileSync(join(sub.dir, 'editor.json'), 'utf8')).state === 'owned',
        'C: a migração foi concluída NA CÓPIA',
      );
      await p2.getByRole('button', { name: 'Fechar' }).click();
      await p2.waitForTimeout(800);
      await p2.screenshot({ path: join(outDir, 'C-palco.png') });
      check(fp(art) === original, 'C: o PowerPoint de artes intacto (sha256 + data de modificação)');
      const realProblems2 = problems2.filter((p) => !OPTIONAL.test(p));
      check(realProblems2.length === 0, `C: 0 erros de console/HTTP (${realProblems2.slice(0, 5).join(' | ')})`);
      report['C'] = {
        analysisMs: Math.round(tC.ms),
        maxLongTaskMs: Math.round(tC.maxLongTask),
        longTasks: tC.longTasks,
        pairs: rowsC.length,
        marked,
        sameRowsAsNode: onlyEdge.length === 0 && onlyNode.length === 0,
      };
      await p2.context().close();
    } else console.log('C: sem local/ (SUB ou art-sources.json) — pulado');
  } finally {
    await browser.close();
    await app.close();
    rmSync(syn.root, { recursive: true, force: true });
    sub?.cleanup();
  }
  report['failures'] = failures;
  writeFileSync(join(outDir, 'F7-A1.json'), JSON.stringify(report, null, 1));
  console.log(JSON.stringify(report, null, 1));
  if (failures.length) process.exitCode = 1;
}

await main();
