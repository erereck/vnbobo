/**
 * `vnbobo snapshot` e `vnbobo revisao` (F8.13a, F8_DESENHO §4) — o corpo dos dois comandos, testável sem o terminal.
 *
 * - `snapshotSlides`: cada slide pedido em PNG pelo MESMO render do player (`?still=` no Edge), no tamanho pedido
 *   (1280×720; `--celular` 800×360), na entrada assentada ou no instante `--t`. Sem cache: é a prova.
 * - `reviewSheet`: a folha de revisão de um capítulo — `index.html` (uma linha por caixa, ao lado da miniatura do quadro
 *   ativo e do resumo do palco, com filtros), `revisao.json` (as mesmas linhas, para ferramentas) e `miniaturas/`.
 *   Miniaturas em cache por chave do slide resolvido (`model.ts`) em `<cache>/revisao/`: com tudo no cache, nem o
 *   servidor nem o Edge são abertos.
 */
import {
  copyFileSync,
  linkSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import type { ChapterId, SlideId } from '@vnbobo/format';
import { loadProjectDir, UsageError } from '../../config.ts';
import type { ProjectLocation } from '../../project-dir.ts';
import type { CliIO } from '../../types.ts';
import { playerIdentity, StillSession, type ShotJob, type Viewport } from './capture.ts';
import { SHEET_CONFIG } from './config.ts';
import { renderSheetHtml, type SheetRow } from './html.ts';
import { chapterBoxes, requireChapter, type SheetBox } from './model.ts';
import type { ProbeItem } from './page.ts';
import { summarizeStage } from './stage.ts';

const secs = (ms: number): string => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

/** Nome de arquivo seguro para um ID de slide. */
export const slideFileName = (id: SlideId): string => `${id.replace(/[\\/:*?"<>|]/g, '_')}.png`;

/** Grava pelo lado (temporário + renomear): uma execução interrompida não deixa arquivo pela metade. */
function writeAtomic(path: string, data: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

// ---------------------------------------------------------------------------
// vnbobo snapshot
// ---------------------------------------------------------------------------

export interface SnapshotOptions {
  loc: ProjectLocation;
  slides: readonly SlideId[];
  /** `null` = entrada assentada. */
  t: number | null;
  viewport: Viewport;
  /** Um slide: o arquivo; vários: a pasta (`<slide>.png`). */
  out: string;
  single: boolean;
  io: CliIO;
  concurrency?: number;
}

export interface SnapshotResult {
  files: string[];
  failed: { slide: SlideId; error: string }[];
  ms: number;
}

export async function snapshotSlides(opts: SnapshotOptions): Promise<SnapshotResult> {
  const t0 = performance.now();
  const { loc, io } = opts;
  const loaded = loadProjectDir(loc.dir);
  const known = new Set<SlideId>();
  for (const sec of loaded.sections) for (const s of sec.slides) known.add(s.id);
  const missing = opts.slides.filter((s) => !known.has(s));
  if (missing.length) throw new UsageError(`slide(s) inexistente(s) no projeto: ${missing.join(', ')}`);
  const player = await playerIdentity(loc.paths, (m) => io.out(m));
  const session = await StillSession.open({
    id: loc.id,
    paths: loc.paths,
    playerDir: player.dir,
    viewport: opts.viewport,
    stage: loaded.project.stage,
  });
  const files: string[] = [];
  const failed: SnapshotResult['failed'] = [];
  try {
    const jobs: ShotJob[] = opts.slides.map((slide) => ({ slide, t: opts.t }));
    await session.shootAll(
      jobs,
      (r) => {
        if (!r.png) {
          failed.push({ slide: r.slide, error: r.error ?? 'sem imagem' });
          return;
        }
        const file = opts.single ? opts.out : join(opts.out, slideFileName(r.slide));
        writeAtomic(file, r.png);
        files.push(file);
        for (const e of r.errors) io.out(`  ${r.slide}: ${e}`);
      },
      opts.concurrency,
    );
  } finally {
    await session.close();
  }
  return { files, failed, ms: performance.now() - t0 };
}

// ---------------------------------------------------------------------------
// vnbobo revisao
// ---------------------------------------------------------------------------

export interface ReviewOptions {
  loc: ProjectLocation;
  chapter: ChapterId;
  /** Pasta da folha. */
  out: string;
  io: CliIO;
  concurrency?: number;
}

export interface ReviewResult {
  html: string;
  json: string;
  boxes: number;
  /** Miniaturas distintas. */
  thumbs: number;
  captured: number;
  cached: number;
  failed: number;
  /** O Edge foi aberto (algo faltava no cache). */
  browser: boolean;
  ms: number;
  timings: Record<string, number>;
  /** Avisos da folha (também no topo do `index.html`), ex.: capítulo com slides mas sem caixa de fala. */
  warnings: string[];
}

/**
 * O aviso da folha vazia: a folha lista as caixas de fala (`Slide.line`); projetos importados do PowerPoint guardam a
 * fala em caixas de texto e não têm `line` — o capítulo tem slides mas a folha sai sem linha nenhuma.
 */
export function emptySheetWarning(chapter: string, slides: number, boxes: number): string | null {
  if (boxes > 0 || slides === 0) return null;
  return `o capítulo ${chapter} tem ${slides} slide(s) mas nenhuma caixa de fala (Slide.line) — comum em projetos importados do PowerPoint, em que a fala fica em caixas de texto; a folha sai vazia. Para ver os quadros, use: vnbobo snapshot --capitulo ${chapter}`;
}

/** A sonda do palco de uma miniatura (no índice do cache). */
interface CachedProbe {
  items: ProbeItem[];
  errors: string[];
}

/**
 * O índice do cache (`<cache>/revisao/sondas.json`): chave → sonda. UM arquivo lido e gravado uma vez por execução (no
 * Windows, abrir e renomear centenas de arquivos pequenos custa mais que a captura); as miniaturas ficam ao lado,
 * `<chave>.jpg`. Duas execuções ao mesmo tempo no mesmo cache: a última grava o índice — a outra só perde o atalho.
 */
interface ProbeIndex {
  v: number;
  sondas: Record<string, CachedProbe>;
}

function readIndex(file: string): ProbeIndex {
  try {
    const j = JSON.parse(readFileSync(file, 'utf8')) as ProbeIndex;
    if (j.v === SHEET_CONFIG.version && j.sondas && typeof j.sondas === 'object') return j;
  } catch {
    // sem índice ou ilegível: tudo é captura nova
  }
  return { v: SHEET_CONFIG.version, sondas: {} };
}

const THUMB_NAME = /^[0-9a-f]{32}\.jpg$/;

/** A miniatura do cache na pasta da folha: link físico (instantâneo no mesmo disco) ou, se não der, cópia. */
function placeThumb(src: string, dest: string): void {
  rmSync(dest, { force: true });
  try {
    linkSync(src, dest);
  } catch {
    copyFileSync(src, dest);
  }
}

export async function reviewSheet(opts: ReviewOptions): Promise<ReviewResult> {
  const t0 = performance.now();
  const timings: Record<string, number> = {};
  const lap = (k: string, since: number): number => {
    const now = performance.now();
    timings[k] = Math.round(now - since);
    return now;
  };
  const { loc, io } = opts;
  const loaded = loadProjectDir(loc.dir);
  const { project } = loaded;
  requireChapter(project, opts.chapter);
  let t = lap('ler', t0);
  const player = await playerIdentity(loc.paths, (m) => io.out(m));
  t = lap('player', t);
  const vp = { w: SHEET_CONFIG.thumb.w, h: SHEET_CONFIG.thumb.h };
  const boxes = chapterBoxes(loaded, opts.chapter, { playerId: player.id, viewport: vp, t: null });
  t = lap('chaves', t);
  let chapterSlides = 0;
  for (const sec of loaded.sections) if (sec.chapter === opts.chapter) chapterSlides += sec.slides.length;
  const warnings: string[] = [];
  const empty = emptySheetWarning(opts.chapter, chapterSlides, boxes.length);
  if (empty) {
    warnings.push(empty);
    io.err(`aviso: ${empty}`);
  }

  const cacheDir = join(loc.paths.cache, 'revisao');
  const jpgOf = (k: string): string => join(cacheDir, `${k}.jpg`);
  const indexFile = join(cacheDir, 'sondas.json');
  const index = readIndex(indexFile);
  const probes = new Map<string, CachedProbe | { failed: string; errors: string[] }>();
  const firstBox = new Map<string, SheetBox>();
  for (const b of boxes) if (!firstBox.has(b.key)) firstBox.set(b.key, b);
  const need: SheetBox[] = [];
  for (const [k, b] of firstBox) {
    const c = index.sondas[k];
    if (c && Array.isArray(c.items) && existsSync(jpgOf(k))) probes.set(k, c);
    else need.push(b);
  }
  const cached = probes.size;
  let captured = 0;
  let failed = 0;
  if (need.length) {
    io.out(`  capturando ${need.length} miniatura(s) no Edge (${cached} do cache)…`);
    const session = await StillSession.open({
      id: loc.id,
      paths: loc.paths,
      playerDir: player.dir,
      viewport: vp,
      stage: project.stage,
    });
    t = lap('abrir', t);
    mkdirSync(cacheDir, { recursive: true });
    try {
      const byKey = new Map(need.map((b) => [b.slide, b.key] as const));
      const sum = { still: 0, shot: 0, probe: 0 };
      await session.shootAll(
        need.map((b) => ({
          slide: b.slide,
          t: null,
          probe: true,
          jpeg: SHEET_CONFIG.thumb.quality,
          hide: [...b.layoutObjects],
        })),
        async (r) => {
          const key = byKey.get(r.slide) as string;
          sum.still += r.ms.still;
          sum.shot += r.ms.shot;
          sum.probe += r.ms.probe;
          if (!r.png || !r.probe?.ok) {
            failed++;
            probes.set(key, { failed: r.error ?? r.probe?.error ?? 'sem imagem', errors: r.errors });
            return;
          }
          // JPEG codificado pelo próprio Edge; só vale com a entrada no índice (gravado no fim)
          writeFileSync(jpgOf(key), r.png);
          const entry: CachedProbe = { items: r.probe.items, errors: r.errors };
          index.sondas[key] = entry;
          probes.set(key, entry);
          captured++;
        },
        opts.concurrency,
      );
      // soma por slide (as páginas trabalham em paralelo): onde o tempo da captura vai
      for (const [k, v] of Object.entries(sum)) timings[`soma ${k}`] = Math.round(v);
    } finally {
      await session.close();
      if (captured) writeAtomic(indexFile, JSON.stringify(index));
    }
    t = lap('capturar', t);
  }

  // a folha
  const thumbsDir = join(opts.out, 'miniaturas');
  mkdirSync(thumbsDir, { recursive: true });
  const used = new Set<string>();
  const present = new Set(readdirSync(thumbsDir));
  const rows: SheetRow[] = boxes.map((b) => {
    const p = probes.get(b.key);
    const ok = p && !('failed' in p);
    let thumb: string | null = null;
    if (ok) {
      const name = `${b.key}.jpg`;
      const dest = join(thumbsDir, name);
      if (!used.has(name)) {
        used.add(name);
        const src = jpgOf(b.key);
        // o nome É a chave do conteúdo: já estar lá = a mesma imagem
        if (!present.has(name)) placeThumb(src, dest);
      }
      thumb = `miniaturas/${name}`;
    }
    return {
      n: b.n,
      slide: b.slide,
      section: b.section,
      sectionTitle: b.sectionTitle,
      sectionFile: b.sectionFile,
      inSection: b.inSection,
      speaker: b.speaker,
      speakerName: b.speakerName,
      text: b.text,
      ...(b.origin ? { origin: b.origin } : {}),
      ...(b.notes ? { notes: b.notes } : {}),
      thumb,
      stage: ok ? summarizeStage(project, b, (p as CachedProbe).items) : null,
      errors: p ? ('failed' in p ? [`captura falhou: ${p.failed}`, ...p.errors] : p.errors) : [],
    };
  });
  // miniaturas de folhas anteriores que esta não usa mais (só os nomes que esta folha grava)
  for (const f of readdirSync(thumbsDir)) if (THUMB_NAME.test(f) && !used.has(f)) rmSync(join(thumbsDir, f));
  const ch = project.chapters.find((c) => c.id === opts.chapter);
  const html = join(opts.out, 'index.html');
  writeAtomic(
    html,
    renderSheetHtml(
      {
        projectTitle: project.title,
        chapterId: opts.chapter,
        chapterTitle: ch?.title ?? opts.chapter,
        captured,
        cached,
        failed,
        warnings,
      },
      rows,
    ),
  );
  const json = join(opts.out, 'revisao.json');
  writeAtomic(
    json,
    `${JSON.stringify({ formato: 'vnbobo-revisao/1', capitulo: opts.chapter, caixas: rows }, null, 1)}\n`,
  );
  lap('folha', t);
  return {
    html,
    json,
    boxes: boxes.length,
    thumbs: firstBox.size,
    captured,
    cached,
    failed,
    browser: need.length > 0,
    ms: performance.now() - t0,
    timings,
    warnings,
  };
}

/** Linhas do resumo no terminal. */
export function reviewSummaryLines(r: ReviewResult, shown: string): string[] {
  const parts = Object.entries(r.timings)
    .map(([k, v]) => `${k} ${v} ms`)
    .join(', ');
  return [
    `Folha de revisão: ${r.boxes} caixa(s), ${r.thumbs} miniatura(s) (${r.captured} capturada(s), ${r.cached} do cache${r.failed ? `, ${r.failed} falharam` : ''}) em ${secs(r.ms)} (${parts})`,
    `  ${shown} (abre offline)`,
  ];
}
