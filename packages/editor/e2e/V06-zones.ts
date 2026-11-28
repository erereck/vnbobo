/**
 * Cenário da V06 (ZONAS DE MÚSICA — docs/PLANO_F5.md, V06) no MICROSOFT EDGE, sobre o BUILD DE PRODUÇÃO
 * (`e2e/support.ts`), com o Edge em primeiro plano (`FOREGROUND_ARGS`), numa CÓPIA do SUB importado (2.473 slides; os
 * JSON numa pasta temporária, as imagens lidas do original pelo servidor, somente leitura). Medido DENTRO da página,
 * mediana de N execuções (cada uma num contexto novo do navegador) e a CARGA da máquina registrada (outros agentes
 * rodam em paralelo — as metas valem para máquina ociosa).
 *
 * A. as zonas DESENHADAS na faixa (rolando a faixa inteira) = as faixas calculadas dos `bgm` lidos do disco por um
 *    código independente: mesma contagem, 0 diferença de limites (zonas e silêncios);
 * B. **arrastar a borda** de uma zona de 30 para 40 slides com o MOUSE de verdade (rolagem automática perto da borda da
 *    faixa; a prévia diz "40 slides (+10)"): 1 entrada na história, 10 slides com `bgm` (todos da faixa da zona), só
 *    as seções deles mudadas; Ctrl+B grava só esses arquivos de seção (o `project.json` não muda) e o disco continua
 *    válido e íntegro. O preparo (a zona com 30) é pelo menu: botão direito no 31º slide › Parar Música Aqui, e Ctrl+B;
 * C. **reordenar** (Ctrl+↓ na faixa, duas vezes, no último slide da zona): nenhum slide muda de `bgm`, e as zonas
 *    desenhadas = as recalculadas do documento;
 * D. **Nova Zona de Música a Partir Daqui…** pelo menu num slide sem música própria: a janela, a faixa escolhida, OK =
 *    1 entrada; Ctrl+Z desfaz;
 * E. **rolar a faixa de 1.071 slides** (o ep1; os outros capítulos com as seções recolhidas) COM as zonas: p95 do
 *    quadro (meta ≤ 20 ms), e a mesma rolagem com a camada escondida por CSS (referência do custo de desenho);
 * F. 0 erros de console/HTTP (fora os arquivos opcionais da persistência) e nada de texto interno no JS do build.
 *
 * Uso: `node packages/editor/e2e/V06-zones.ts [--runs 3] [--headed]`. Saída: `local/.cache/editor/V06/V06.json`.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Browser, Page } from 'playwright-core';
import { build, preview, type Plugin } from 'vite';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import type { ProjectServerOptions } from '../dev/project-server.ts';
import { editorConfig } from '../vite.config.ts';
import { checkDisk, machineLoad, median, OPTIONAL_404, round1, st, waitSaved } from './E14-lib.ts';
import {
  copyLocalProject,
  EDITOR_DIR,
  FOREGROUND_ARGS,
  launchEdge,
  outDirFor,
  REPO_ROOT,
  scanBuild,
  waitOpened,
  watchProblems,
  type EditorServer,
} from './support.ts';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const RUNS = args.indexOf('--runs') >= 0 ? Number(args[args.indexOf('--runs') + 1]) : 3;
const OUT = outDirFor('V06');
const GOALS = { scrollP95: 20 } as const;

const report: Record<string, unknown> = { startedAt: new Date().toISOString(), goals: GOALS };
const problems: string[] = [];
const check = (ok: boolean, what: string, detail?: unknown): boolean => {
  if (!ok) problems.push(`${what}${detail === undefined ? '' : ` — ${JSON.stringify(detail).slice(0, 600)}`}`);
  console.log(
    `${ok ? 'ok    ' : 'FALHOU'} ${what}${!ok && detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ''}`,
  );
  return ok;
};

if (!existsSync(join(REPO_ROOT, 'local', 'projects', 'subteste', 'project.json'))) {
  console.log('pulado: sem local/projects/subteste');
  process.exit(0);
}

// ---------------------------------------------------------------------------
// Gabarito independente (do disco, sem o código do editor)
// ---------------------------------------------------------------------------

type Run = [chapter: string, kind: 'track' | 'silence', track: string | null, first: string, last: string];

interface Disk {
  project: Project;
  slides: Map<string, Slide>;
  files: Map<string, string>;
}

function readDisk(dir: string): Disk {
  const projectText = readFileSync(join(dir, 'project.json'), 'utf8');
  const project = JSON.parse(projectText) as Project;
  const slides = new Map<string, Slide>();
  const files = new Map<string, string>([['project.json', projectText]]);
  for (const c of project.chapters) {
    for (const s of c.sections) {
      const text = readFileSync(join(dir, s.file), 'utf8');
      files.set(s.file, text);
      for (const sl of (JSON.parse(text) as SectionFile).slides) slides.set(sl.id, sl);
    }
  }
  return { project, slides, files };
}

function goldRuns(d: Disk): Run[] {
  const out: Run[] = [];
  for (const c of d.project.chapters) {
    let cur: { key: string; first: string; last: string } | null = null;
    const flush = (): void => {
      if (!cur) return;
      if (cur.key === 'null') out.push([c.id, 'silence', null, cur.first, cur.last]);
      else if (cur.key.startsWith('t:')) out.push([c.id, 'track', cur.key.slice(2), cur.first, cur.last]);
    };
    for (const id of c.sections.flatMap((s) => s.slides)) {
      const b = d.slides.get(id)?.bgm;
      const key = b === undefined ? 'none' : b === null ? 'null' : `t:${b.track}`;
      if (cur && cur.key === key) cur.last = id;
      else {
        flush();
        cur = { key, first: id, last: id };
      }
    }
    flush();
  }
  return out;
}

const runKey = (r: Run): string => r.join('|');

// ---------------------------------------------------------------------------
// Na página
// ---------------------------------------------------------------------------

/** Rola a faixa inteira e junta as barras desenhadas (a faixa é virtualizada: só a janela existe no DOM). */
async function drawnRuns(page: Page): Promise<Run[]> {
  return page.evaluate(async () => {
    const el = document.querySelector<HTMLElement>('[data-testid="thumbnails"]')!;
    const frame = (): Promise<void> =>
      new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    const seen = new Map<string, [string, 'track' | 'silence', string | null, string, string]>();
    el.scrollTop = 0;
    await frame();
    for (;;) {
      for (const z of el.querySelectorAll<HTMLElement>('[data-music-zone]')) {
        const d = z.dataset;
        const r: [string, 'track' | 'silence', string | null, string, string] = [
          d['zoneChapter']!,
          d['musicZone'] as 'track' | 'silence',
          d['zoneTrack'] || null,
          d['zoneFirst']!,
          d['zoneLast']!,
        ];
        seen.set(r.join('|'), r);
      }
      if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) break;
      el.scrollTop += Math.max(200, Math.floor(el.clientHeight * 0.8));
      await frame();
    }
    el.scrollTop = 0;
    return [...seen.values()];
  });
}

/** As faixas recalculadas do DOCUMENTO aberto (mesmo código independente, dentro da página). */
function docRuns(page: Page): Promise<Run[]> {
  return st<Run[]>(
    page,
    `(s) => {
      const out = [];
      for (const c of s.doc.project.chapters) {
        let cur = null;
        const flush = () => {
          if (!cur) return;
          if (cur.key === 'null') out.push([c.id, 'silence', null, cur.first, cur.last]);
          else if (cur.key.startsWith('t:')) out.push([c.id, 'track', cur.key.slice(2), cur.first, cur.last]);
        };
        for (const id of c.sections.flatMap((x) => x.slides)) {
          const b = s.doc.slides[id]?.bgm;
          const key = b === undefined ? 'none' : b === null ? 'null' : 't:' + b.track;
          if (cur && cur.key === key) cur.last = id;
          else { flush(); cur = { key, first: id, last: id }; }
        }
        flush();
      }
      return out;
    }`,
  );
}

/** Seleciona um slide pelo store (a faixa rola até ele) e espera a linha aparecer. */
async function revealSlide(page: Page, id: string): Promise<void> {
  await st(
    page,
    '(s, id) => { s.select({ slide: id, slides: [id], objects: [] }); s.setView({ focus: "slides" }); }',
    id,
  );
  await page.waitForSelector(`[data-testid="thumbnails"] [data-slide="${id}"][role="option"]`, { timeout: 10_000 });
  // no meio da faixa (como a pessoa rolaria com a roda), longe da rolagem automática das beiras
  await page.evaluate((id) => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="thumbnails"] [role="option"]'))
      if (el.dataset['slide'] === id) el.scrollIntoView({ block: 'center' });
  }, id);
  await page.waitForTimeout(300);
}

const rowBox = (page: Page, id: string) =>
  page.evaluate((id) => {
    for (const el of document.querySelectorAll<HTMLElement>('[data-testid="thumbnails"] [role="option"]')) {
      if (el.dataset['slide'] !== id) continue;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, height: r.height };
    }
    return null;
  }, id);

const paneBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector('[data-testid="thumbnails"]')!.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  });

/** Clica num item do menu de contexto aberto. */
async function menuItem(page: Page, name: string): Promise<void> {
  await page.getByRole('menuitem', { name }).first().click();
}

// ---------------------------------------------------------------------------
// Rodada funcional (A–D)
// ---------------------------------------------------------------------------

async function functional(browser: Browser, base: string, dir: string): Promise<void> {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${base}?project=local/subteste&chapter=ep1`);
  const opened = await waitOpened(page);
  check(opened.ok, 'abrir a cópia do SUB', opened.errors);
  await page.waitForTimeout(1500);

  // A. desenhadas = calculadas do disco
  const disk0 = readDisk(dir);
  const gold = goldRuns(disk0);
  const drawn = await drawnRuns(page);
  const g = new Set(gold.map(runKey));
  const dset = new Set(drawn.map(runKey));
  const missing = gold.filter((r) => !dset.has(runKey(r)));
  const extra = drawn.filter((r) => !g.has(runKey(r)));
  const zonesGold = gold.filter((r) => r[1] === 'track').length;
  const zonesDrawn = drawn.filter((r) => r[1] === 'track').length;
  report['A'] = {
    gold: gold.length,
    drawn: drawn.length,
    zonesGold,
    zonesDrawn,
    missing: missing.length,
    extra: extra.length,
  };
  check(
    missing.length === 0 && extra.length === 0 && zonesGold === zonesDrawn,
    `A: zonas desenhadas = calculadas do disco (${zonesDrawn} zonas + ${drawn.length - zonesDrawn} silêncios; 0 diferença de limites)`,
    { missing: missing.slice(0, 5), extra: extra.slice(0, 5) },
  );

  // B. preparo: a 1ª zona do ep1 com ≥ 40 slides fica com 30 (botão direito no 31º › Parar Música Aqui)
  const ep1 = disk0.project.chapters.find((c) => c.id === 'ep1')!;
  const ids = ep1.sections.flatMap((s) => s.slides);
  const zone = gold.find((r) => {
    if (r[0] !== 'ep1' || r[1] !== 'track') return false;
    return ids.indexOf(r[4]) - ids.indexOf(r[3]) + 1 >= 40;
  })!;
  const z0 = ids.indexOf(zone[3]);
  const track = zone[2]!;
  await revealSlide(page, ids[z0 + 30]!);
  await page
    .locator(`[data-testid="thumbnails"] [data-slide="${ids[z0 + 30]}"][role="option"]`)
    .click({ button: 'right' });
  await menuItem(page, 'Parar Música Aqui');
  const count = (id: string) =>
    st<number>(
      page,
      `(s, id) => {
        const ids = s.doc.project.chapters.flatMap((c) => c.sections.flatMap((x) => x.slides));
        const k = (x) => { const b = s.doc.slides[x]?.bgm; return b === undefined ? '-' : b === null ? '.' : b.track; };
        let i = ids.indexOf(id); const key = k(id); let n = 0;
        while (i < ids.length && k(ids[i]) === key) { n++; i++; }
        return n;
      }`,
      id,
    );
  check((await count(zone[3])) === 30, 'B: preparo pelo menu — a zona fica com 30 slides', await count(zone[3]));
  await page.keyboard.press('Control+b');
  check(await waitSaved(page), 'B: preparo gravado (Ctrl+B)');
  const disk1 = readDisk(dir);
  const entries0 = await st<number>(page, '(s) => s.history.past.length');

  // B. o arrastar de verdade: a borda de baixo da zona, de 30 para 40 slides
  await revealSlide(page, ids[z0 + 29]!);
  const handleSel = `[data-testid="thumbnails"] [data-zone-edge="end"][data-zone-first="${zone[3]}"]`;
  const h = await page.locator(handleSel).boundingBox();
  check(!!h, 'B: a borda de baixo da zona está na faixa');
  const pane = await paneBox(page);
  const target = ids[z0 + 39]!;
  let label = '';
  if (h) {
    const x = h.x + 6;
    await page.mouse.move(x, h.y + h.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, h.y + h.height / 2 + 20, { steps: 3 });
    // perto da borda de baixo da faixa: a rolagem automática anda até o 40º slide aparecer com folga
    await page.mouse.move(x, pane.bottom - 6, { steps: 8 });
    const t0 = Date.now();
    let box = await rowBox(page, target);
    while ((!box || box.bottom > pane.bottom - 70) && Date.now() - t0 < 20_000) {
      await page.waitForTimeout(30);
      box = await rowBox(page, target);
    }
    // sai da beira (a rolagem para) e vai para a metade de baixo do 40º slide
    let y = pane.bottom - 6;
    for (let k = 0; k < 3; k++) {
      box = await rowBox(page, target);
      if (box) {
        y = box.top + box.height * 0.75;
        await page.mouse.move(x, y, { steps: 4 });
      }
      await page.waitForTimeout(150);
    }
    // e ajusta OLHANDO A PRÉVIA, como a pessoa faria (com a máquina disputada o último quadro da rolagem automática
    // pode andar depois da medida); cada passo fica no relatório
    const trace: { label: string; y: number; row: unknown }[] = [];
    for (let k = 0; k < 8; k++) {
      label = (await page.locator('[data-testid="zone-drag-label"]').textContent()) ?? '';
      trace.push({ label, y: Math.round(y), row: await rowBox(page, target) });
      if (label.startsWith('40 slides')) break;
      const n = Number(/^(\d+)/.exec(label)?.[1] ?? 0);
      y += n < 40 ? 24 : -24;
      await page.mouse.move(x, y, { steps: 2 });
      await page.waitForTimeout(200);
    }
    report['Btrace'] = trace;
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  check(label === '40 slides (+10)', 'B: a prévia do arrastar diz "40 slides (+10)"', label);
  const after = await st<{
    entries: number;
    changed: { id: string; track: string | null; section: string }[];
    message: string;
  }>(
    page,
    `(s) => {
      const changed = [];
      for (const c of s.doc.project.chapters) for (const sec of c.sections) for (const id of sec.slides) {
        if (s.doc.slides[id] !== s.savedDoc.slides[id]) changed.push({ id, track: s.doc.slides[id].bgm?.track ?? null, section: c.id + '/' + sec.id });
      }
      return { entries: s.history.past.length, changed, message: s.messages.map((m) => m.text).join(' | ') };
    }`,
  );
  const sections = [...new Set(after.changed.map((c) => c.section))].sort();
  report['B'] = {
    zone: { first: zone[3], track },
    entries: after.entries - entries0,
    changed: after.changed.length,
    sections,
    message: after.message,
  };
  check(after.entries - entries0 === 1, 'B: arrastar a borda = 1 entrada na história', after.entries - entries0);
  check(
    after.changed.length === 10 && after.changed.every((c) => c.track === track),
    'B: 10 slides com bgm (todos da faixa da zona)',
    after.changed,
  );
  check((await count(zone[3])) === 40, 'B: a zona tem 40 slides', await count(zone[3]));
  check(/30 → 40 slides/.test(after.message), 'B: a barra de mensagens diz "30 → 40 slides"', after.message);
  // Ctrl+B: só as seções dos 10 slides vão para o disco
  await page.keyboard.press('Control+b');
  check(await waitSaved(page), 'B: Ctrl+B gravou');
  const disk2 = readDisk(dir);
  const files = [...disk2.files.keys()].filter((f) => disk2.files.get(f) !== disk1.files.get(f));
  const expected = sections.map((k) => {
    const [c, s] = k.split('/');
    return disk2.project.chapters.find((x) => x.id === c)!.sections.find((x) => x.id === s)!.file;
  });
  report['B'] = { ...(report['B'] as object), filesWritten: files };
  check(
    JSON.stringify([...files].sort()) === JSON.stringify([...expected].sort()) && !files.includes('project.json'),
    `B: Ctrl+B grava só ${expected.length} arquivo(s) de seção (o project.json não muda)`,
    { files, expected },
  );
  // (a cópia não leva a pasta assets/ — o servidor lê as imagens do original —: "asset.missing" do verify é dela)
  const dc = checkDisk(dir);
  const diskErrors = dc.errors.filter((e) => !e.startsWith('asset.missing'));
  check(diskErrors.length === 0, 'B: disco válido e íntegro depois de gravar', diskErrors.slice(0, 5));

  // C. reordenar (Ctrl+↓ duas vezes no último slide da zona): nenhum bgm muda; zonas desenhadas = recalculadas
  const bgmBefore = await st<Record<string, string>>(
    page,
    '(s) => Object.fromEntries(Object.values(s.doc.slides).map((x) => [x.id, JSON.stringify(x.bgm ?? "-")]))',
  );
  const last = ids[z0 + 39]!;
  await revealSlide(page, last);
  await page.locator(`[data-testid="thumbnails"] [data-slide="${last}"][role="option"]`).click();
  await page.keyboard.press('Control+ArrowDown');
  await page.keyboard.press('Control+ArrowDown');
  await page.waitForTimeout(400);
  const bgmAfter = await st<Record<string, string>>(
    page,
    '(s) => Object.fromEntries(Object.values(s.doc.slides).map((x) => [x.id, JSON.stringify(x.bgm ?? "-")]))',
  );
  const order = await st<string[]>(
    page,
    '(s) => s.doc.project.chapters.find((c) => c.id === "ep1").sections.flatMap((x) => x.slides)',
  );
  const diffs = Object.keys(bgmBefore).filter((k) => bgmBefore[k] !== bgmAfter[k]);
  check(order.indexOf(last) === z0 + 41, 'C: Ctrl+↓ duas vezes moveu o slide 2 posições', order.indexOf(last) - z0);
  check(diffs.length === 0, 'C: reordenar não muda o bgm de nenhum slide', diffs.slice(0, 5));
  const drawn2 = await drawnRuns(page);
  const gold2 = await docRuns(page);
  const same2 = JSON.stringify(drawn2.map(runKey).sort()) === JSON.stringify(gold2.map(runKey).sort());
  check(same2, `C: zonas desenhadas = recalculadas do documento (${drawn2.length} trechos)`);
  report['C'] = { moved: last, bgmDiffs: diffs.length, runs: drawn2.length };

  // D. Nova Zona pelo menu num slide sem música própria do ep1
  const blank = ids.find((id, i) => i > 0 && disk2.slides.get(id)?.bgm === undefined)!;
  await revealSlide(page, blank);
  const entriesD = await st<number>(page, '(s) => s.history.past.length');
  await page.locator(`[data-testid="thumbnails"] [data-slide="${blank}"][role="option"]`).click({ button: 'right' });
  await menuItem(page, 'Nova Zona de Música a Partir Daqui…');
  const dialog = page.getByRole('dialog', { name: 'Nova Zona de Música' });
  await dialog.waitFor({ timeout: 10_000 });
  const options = await page
    .locator('[data-testid="zone-track"] option')
    .evaluateAll((os) => os.map((o) => (o as HTMLOptionElement).value));
  const chosen = options[1] ?? options[0]!;
  await page.locator('[data-testid="zone-track"]').selectOption(chosen);
  await dialog.getByRole('button', { name: 'OK' }).click();
  await page.waitForTimeout(300);
  const d = await st<{ entries: number; bgm: unknown }>(
    page,
    '(s, id) => ({ entries: s.history.past.length, bgm: s.doc.slides[id].bgm ?? null })',
    blank,
  );
  check(
    d.entries - entriesD === 1 && (d.bgm as { track?: string } | null)?.track === chosen,
    'D: Nova Zona pelo menu = 1 entrada com a faixa escolhida',
    d,
  );
  await page.keyboard.press('Control+z');
  await page.waitForTimeout(300);
  const undone = await st<unknown>(page, '(s, id) => s.doc.slides[id].bgm ?? null', blank);
  check(undone === null, 'D: Ctrl+Z desfaz a zona nova', undone);
  report['D'] = { slide: blank, track: chosen };

  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  check(bad.length === 0, 'F: 0 erros de console/HTTP na rodada funcional', bad.slice(0, 5));
  await page.screenshot({ path: join(OUT, 'V06-faixa.png') });
  await ctx.close();
}

// ---------------------------------------------------------------------------
// E. rolar a faixa de 1.071 slides (ep1): build COM as zonas × build SEM a camada (A/B)
// ---------------------------------------------------------------------------

/**
 * O MESMO build do `startEditor({ build: true })` (configuração do pacote, `vite build` + `vite preview`), com um
 * plugin SÓ DESTE ROTEIRO que, na variante "sem a camada", troca o módulo das zonas por uma lista vazia — a
 * referência exata do custo das zonas (calha, barras, bordas, selos). Nada muda no produto.
 */
async function startVariant(serverOpts: ProjectServerOptions, withoutZones: boolean): Promise<EditorServer> {
  const outDir = mkdtempSync(join(tmpdir(), 'vnbobo-editor-build-'));
  const base = editorConfig({ server: serverOpts, outDir });
  const stub: Plugin = {
    name: 'v06-sem-zonas',
    enforce: 'pre',
    load(id) {
      return id.replaceAll('\\', '/').endsWith('/src/music/zones/zones.strip.tsx')
        ? 'export const STRIP_LAYERS = [];'
        : null;
    },
  };
  const config = {
    ...base,
    plugins: [...(base.plugins ?? []), ...(withoutZones ? [stub] : [])],
    configFile: false as const,
    root: EDITOR_DIR,
    logLevel: 'warn' as const,
  };
  const t0 = performance.now();
  await build(config);
  const buildMs = performance.now() - t0;
  const srv = await preview({ ...config, preview: { port: 0, strictPort: false, host: 'localhost' } });
  const address = srv.httpServer.address();
  const port = address && typeof address === 'object' ? address.port : 5176;
  return {
    base: `http://localhost:${port}/`,
    mode: 'build',
    buildMs,
    outDir,
    close: async () => {
      await srv.close();
      rmSync(outDir, { recursive: true, force: true });
    },
  };
}

interface FrameStats {
  p95: number;
  max: number;
  frames: number;
}

interface ScrollResult {
  variant: string;
  loadBefore: number;
  loadAfter: number;
  slideRows: number;
  zonesMounted: number;
  /** A faixa inteira em ~600 quadros (o método do E14: ~190 px por quadro). */
  flick: FrameStats;
  /** No ritmo da roda do mouse: 120 px a cada 2 quadros (~3.600 px/s), a faixa inteira. */
  wheel: FrameStats;
  problems: string[];
}

async function scrollRun(browser: Browser, base: string, variant: string): Promise<ScrollResult> {
  const loadBefore = await machineLoad();
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await ctx.newPage();
  const seen = watchProblems(page);
  page.on('dialog', (d) => void d.accept());
  await page.goto(`${base}?project=local/subteste&chapter=ep1`);
  await waitOpened(page);
  // só o ep1 aberto na faixa: as seções dos outros capítulos recolhidas
  await st(
    page,
    `(s) => s.setView({ collapsed: s.doc.project.chapters.filter((c) => c.id !== 'ep1').flatMap((c) => c.sections.map((x) => c.id + '/' + x.id)) })`,
  );
  await page.waitForTimeout(1500);
  const measure = (mode: 'flick' | 'wheel') =>
    page.evaluate(async (mode) => {
      const el = document.querySelector<HTMLElement>('[data-testid="thumbnails"]')!;
      el.scrollTop = 0;
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      await new Promise((r) => setTimeout(r, 300));
      const frames: number[] = [];
      let last = performance.now();
      const step = mode === 'flick' ? Math.max(100, Math.round(el.scrollHeight / 600)) : 120;
      let zones = 0;
      let n = 0;
      await new Promise<void>((done) => {
        const tick = (t: number): void => {
          frames.push(t - last);
          last = t;
          zones = Math.max(zones, el.querySelectorAll('[data-music-zone]').length);
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 2) return done();
          if (mode === 'flick' || n++ % 2 === 0) el.scrollTop += step;
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      el.scrollTop = 0;
      const s = frames.slice(2).sort((a, b) => a - b);
      return { p95: s[Math.ceil(s.length * 0.95) - 1] ?? 0, max: s[s.length - 1] ?? 0, frames: s.length, zones };
    }, mode);
  const slideRows = await st<number>(
    page,
    `(s) => s.doc.project.chapters.find((c) => c.id === 'ep1').sections.reduce((n, x) => n + x.slides.length, 0)`,
  );
  const f = await measure('flick');
  await page.waitForTimeout(500);
  const w = await measure('wheel');
  const loadAfter = await machineLoad();
  const bad = seen.filter((p) => !OPTIONAL_404.test(p));
  await ctx.close();
  const stats = (x: { p95: number; max: number; frames: number }): FrameStats => ({
    p95: round1(x.p95),
    max: round1(x.max),
    frames: x.frames,
  });
  return {
    variant,
    loadBefore,
    loadAfter,
    slideRows,
    zonesMounted: Math.max(f.zones, w.zones),
    flick: stats(f),
    wheel: stats(w),
    problems: bad,
  };
}

// ---------------------------------------------------------------------------

const copy = copyLocalProject('subteste');
const withZones = await startVariant(copy.server, false);
const without = await startVariant(copy.server, true);
const browser = await launchEdge({ headed: HEADED, args: FOREGROUND_ARGS });
try {
  report['buildMs'] = { withZones: Math.round(withZones.buildMs ?? 0), without: Math.round(without.buildMs ?? 0) };
  const internal = scanBuild(withZones.outDir!);
  check(internal.length === 0, 'F: nada de texto interno no JS do build', internal);
  await functional(browser, withZones.base, copy.dir);
  const runs: ScrollResult[] = [];
  for (let r = 0; r < RUNS; r++) {
    // alterna a ordem a cada rodada (a carga da máquina muda com o tempo)
    const order = r % 2 === 0 ? [withZones, without] : [without, withZones];
    for (const srv of order) {
      const name = srv === withZones ? 'com as zonas' : 'sem a camada';
      const res = await scrollRun(browser, srv.base, name);
      runs.push(res);
      console.log(
        `   rolagem ${r + 1}/${RUNS} ${name}: ${res.slideRows} slides — roda p95 ${res.wheel.p95} ms (máx ${res.wheel.max}), arrasto rápido p95 ${res.flick.p95} ms; carga ${res.loadBefore}→${res.loadAfter} %`,
      );
    }
  }
  const of = (name: string, k: 'flick' | 'wheel') =>
    median(runs.filter((x) => x.variant === name).map((x) => x[k].p95));
  const summary = {
    wheel: { withZones: of('com as zonas', 'wheel'), without: of('sem a camada', 'wheel') },
    flick: { withZones: of('com as zonas', 'flick'), without: of('sem a camada', 'flick') },
  };
  report['E'] = { runs, summary };
  check(
    runs.every((x) => x.slideRows === 1071),
    'E: a faixa do ep1 tem 1.071 slides',
    runs.map((x) => x.slideRows),
  );
  check(
    runs.filter((x) => x.variant === 'com as zonas').every((x) => x.zonesMounted > 0) &&
      runs.filter((x) => x.variant === 'sem a camada').every((x) => x.zonesMounted === 0),
    'E: zonas montadas só no build com a camada',
    runs.map((x) => [x.variant, x.zonesMounted]),
  );
  check(
    summary.wheel.withZones <= GOALS.scrollP95,
    `E: rolar a faixa de 1.071 slides com as zonas no ritmo da roda — p95 do quadro ${summary.wheel.withZones} ms (meta ≤ ${GOALS.scrollP95}; sem a camada ${summary.wheel.without} ms; mediana de ${RUNS})`,
  );
  check(
    summary.flick.withZones - summary.flick.without <= 2,
    `E: no arrasto rápido (método do E14) as zonas custam ≤ 2 ms de p95: ${summary.flick.withZones} ms com × ${summary.flick.without} ms sem (a base da faixa é das miniaturas)`,
  );
  check(
    runs.every((x) => x.problems.length === 0),
    'F: 0 erros de console/HTTP nas rodadas de rolagem',
    runs.flatMap((x) => x.problems).slice(0, 5),
  );
} catch (e) {
  check(false, 'cenário interrompido', String((e as Error).stack ?? e));
} finally {
  await browser.close();
  await withZones.close();
  await without.close();
  copy.cleanup();
}
report['problems'] = problems;
report['ok'] = problems.length === 0;
writeFileSync(join(OUT, 'V06.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(problems.length ? `\nV06: ${problems.length} problema(s)` : '\nV06: tudo ok');
process.exit(problems.length ? 1 : 0);
