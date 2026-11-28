/**
 * `runFidelity`: a checagem de sanidade inteira de um projeto (DECISOES #19).
 *
 *   1. expectativas de cada slide importado (`expect.ts`) + camada de importação contra o XML
 *      original (`structural.ts`, quando há despejo em `local/extract/<chave>/raw`);
 *   2. captura no Edge (`capture.ts`), só do que mudou (`cache.ts`): repouso + timeline + eventos;
 *   3. pixels contra o render do PowerPoint (só ordenam): métrica oficial + baixa resolução;
 *   4. análise (`analyze.ts`), transições observadas no Edge por tipo (`transitions.ts`),
 *      conferências da onda 2 (`features.ts`);
 *   5. `fidelity.json` (`FidelitySummary`), `sanity.json` (detalhes) e `index.html` (offline).
 *
 * F5 (slide vinculado — FORMATO §5.3.7, P04): a checagem compara o slide RESOLVIDO (`resolveSections`:
 * um `createSlideResolver` para o projeto) — expectativas, camada de importação contra o XML original,
 * chave do cache (mudar a BASE invalida a captura de quem herda dela) e transições. Slide sem campos da
 * F5 resolve para o MESMO objeto: nos jogos importados nada muda (mesmas chaves, mesmo cache).
 */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import {
  createSlideResolver,
  ENGINE_ACCEPT,
  hasF5Fields,
  InheritanceError,
  validateProject,
  validateSectionFile,
  type ChapterId,
  type FidelitySummary,
  type ImportReport,
  type ImportWarning,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { analyzeSlide, knownApprox, slideScore, type SlideEvents } from './analyze.ts';
import { readCache, sha256, writeCache, type CacheEntry } from './cache.ts';
import { captureAll, launchEdge, type CaptureJob, type CaptureResult } from './capture.ts';
import { FIDELITY_DEFAULTS, PROBE_VERSION, SANITY_CONFIG, TRANSITION_VERSION } from './config.ts';
import { expectSlide, revealForProbe, type ExpectedSlide } from './expect.ts';
import { checkFeatures } from './features.ts';
import { openXmlDump, readXmlSlide, type XmlDump } from './ooxml.ts';
import { compareImages, compareLow, type LowMask } from './pixels.ts';
import type { TimelineArgs } from './probe-types.ts';
import { renderSanityHtml } from './report.ts';
import { compareWithXml, finding } from './structural.ts';
import { auditTransitions, transitionKey } from './transitions.ts';
import type { Finding, SanityReport, SlideSanity, TransitionAudit } from './types.ts';

export interface FidelityOptions {
  projectId: string;
  /** URL base do site (servidor estático de `local/dist/<id>/` ou da prévia), terminando em `/`. */
  baseUrl: string;
  /** Capítulo → pasta de renders (`local/renders/<key>`). */
  rendersByChapter: Record<string, string>;
  outDir: string;
  slides?: SlideId[];
  mode?: 'static' | 'end';
  threshold?: number;
  concurrency?: number;
  log?: (message: string) => void;
  // ---- aditivos (T12, checagem de sanidade) ----
  /** Projeto já carregado (a CLI passa o seu); senão `projectDir`. */
  project?: Project;
  sections?: SectionFile[];
  projectDir?: string;
  /** Capítulo → pasta do despejo do XML original (`local/extract/<key>/raw`): camada de importação. */
  xmlByChapter?: Record<string, string>;
  /** Relatório de importação (avisos por slide: removidos com aviso, aproximações conhecidas). */
  importReport?: ImportReport;
  /** Cache de capturas (padrão `<outDir>/cache`). */
  cacheDir?: string;
  /** Ignora o cache (captura tudo de novo). */
  noCache?: boolean;
  /** Observar as transições no Edge (uma amostra por tipo). Padrão `true`. */
  transitions?: boolean;
  now?: () => Date;
}

export interface SlideFidelity {
  slideId: SlideId;
  diff: number;
  diffPixels: number;
  shot: string;
  render: string;
  diffImage: string;
}

export interface FidelityRun {
  summary: FidelitySummary;
  slides: SlideFidelity[];
  htmlReport: string;
  /** Relatório completo da checagem de sanidade (`sanity.json`). */
  sanity: SanityReport;
}

/** Arquivos de saída na pasta do relatório (a execução parcial usa `*.parcial.*`). */
export function outputFiles(partial: boolean): { summary: string; sanity: string; html: string } {
  return partial
    ? { summary: 'fidelity.parcial.json', sanity: 'sanity.parcial.json', html: 'index.parcial.html' }
    : { summary: 'fidelity.json', sanity: 'sanity.json', html: 'index.html' };
}

/** Caminho do render do PowerPoint para um slide (`sNNNN.png`, NNNN = posição 1-based). */
export function renderFileName(originIndex: number): string {
  return `s${String(originIndex).padStart(4, '0')}.png`;
}

interface Item {
  slide: Slide;
  chapter: ChapterId;
  section: string;
  index: number;
  exp: ExpectedSlide;
  warnings: ImportWarning[];
  structural: Finding[];
  key: string;
  renderPath: string | null;
  renderId: string;
  entry: CacheEntry | null;
}

/**
 * Lê e valida `project.json` + seções de uma pasta (sem migrações: a CLI passa o seu carregado), com
 * `ENGINE_ACCEPT` (a constante da guarda — PLANO_F6 §1.1; fechamento da F6): os campos da F5 são aceitos
 * (`runFidelity` resolve antes de conferir) e os da lógica da F6 também (um projeto gravado pelo editor).
 */
export function loadProjectFolder(dir: string): { project: Project; sections: SectionFile[] } {
  const pv = validateProject(JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')), ENGINE_ACCEPT);
  if (!pv.ok) throw new Error(`project.json inválido: ${pv.errors[0]?.message ?? '?'}`);
  const sections: SectionFile[] = [];
  for (const c of pv.value.chapters)
    for (const s of c.sections) {
      const sv = validateSectionFile(JSON.parse(readFileSync(join(dir, s.file), 'utf8')), ENGINE_ACCEPT);
      if (!sv.ok) throw new Error(`${s.file} inválido: ${sv.errors[0]?.message ?? '?'}`);
      sections.push(sv.value);
    }
  return { project: pv.value, sections };
}

/**
 * Slides com campos da F5 nas seções CRUAS (W9, pedido 4 da V07a): a camada estrutural (casar por `origin.shapeId`
 * com o XML do original) não vale para eles — um slide compactado ou escrito no editor herda objetos com o `shapeId`
 * da base ou do modelo do layout.
 */
export function linkedSlideIds(sections: readonly SectionFile[]): Set<SlideId> {
  return new Set(sections.flatMap((sec) => sec.slides.filter(hasF5Fields).map((s) => s.id)));
}

/**
 * F5: as seções com o slide RESOLVIDO no lugar de cada slide (o que o player mostra), com UM resolvedor
 * para o projeto inteiro. Sem campos da F5 = o MESMO objeto (e a mesma seção). Cadeia que não fecha
 * (`InheritanceError`) → erro com os slides (a integridade do projeto já acusa: o build recusa).
 */
export function resolveSections(project: Project, sections: readonly SectionFile[]): SectionFile[] {
  const byId = new Map<SlideId, Slide>();
  for (const sec of sections) for (const s of sec.slides) byId.set(s.id, s);
  const resolver = createSlideResolver((id) => byId.get(id));
  const problems: string[] = [];
  const out = sections.map((sec) => {
    if (!sec.slides.some(hasF5Fields)) return sec;
    return {
      ...sec,
      slides: sec.slides.map((s) => {
        if (!hasF5Fields(s)) return s;
        try {
          return resolver.resolve(project, s.id).slide;
        } catch (e) {
          if (!(e instanceof InheritanceError)) throw e;
          problems.push(`${s.id}: ${e.message}`);
          return s;
        }
      }),
    };
  });
  if (problems.length)
    throw new Error(
      `runFidelity: herança que não fecha em ${problems.length} slide(s): ${problems.slice(0, 3).join('; ')}`,
    );
  return out;
}

const posix = (p: string): string => p.split('\\').join('/');

/** Janela mínima por grupo (ms) e alvos da sonda da timeline. */
export function timelineArgs(exp: ExpectedSlide, stage: { w: number; h: number }): TimelineArgs | null {
  const visual = exp.effects.filter(
    (e) => e.cls !== 'media' && e.cls !== 'verb' && e.partial !== 'background' && exp.byId.has(e.object),
  );
  if (!visual.length) return null;
  const windows: Record<string, number> = {};
  for (const e of exp.effects) {
    // repetição infinita: pelo menos uma volta inteira (a gangorra de 10 s girava só na 1ª fase)
    const end = Number.isFinite(e.end) ? e.end : e.start + Math.max(2000, e.iterMs);
    windows[e.group] = Math.max(windows[e.group] ?? 0, end);
  }
  const parts = new Map<string, 'letters' | 'paragraphs'>();
  for (const e of visual)
    if (e.partial === 'letters' || e.partial === 'words') parts.set(e.object, 'letters');
    else if (e.partial === 'paragraphs' && !parts.has(e.object)) parts.set(e.object, 'paragraphs');
  const t = SANITY_CONFIG.timeline;
  const targets = [...new Set(visual.map((e) => e.object))];
  return {
    stageW: stage.w,
    targets,
    reveal: revealForProbe(exp, targets),
    parts: [...parts].map(([id, kind]) => ({ id, kind })),
    windows,
    gapMs: t.groupGapMs,
    minStepMs: t.minStepMs,
    maxStepMs: t.maxStepMs,
    samplesPerGroup: t.samplesPerGroup,
    maxGroupMs: t.maxGroupMs,
    maxSamples: 1500,
  };
}

async function fetchText(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

function maskFromCache(p: NonNullable<CacheEntry['pixels']>, stage: { w: number; h: number }): LowMask {
  const { lowW: w, lowH: h } = SANITY_CONFIG.pixel;
  const cells = new Uint8Array(Buffer.from(p.mask, 'base64'));
  return { w, h, cells, cellW: stage.w / w, cellH: stage.h / h, diff: p.diffLow };
}

export async function runFidelity(opts: FidelityOptions): Promise<FidelityRun> {
  const t0 = Date.now();
  const log = opts.log ?? ((): void => undefined);
  const now = opts.now ?? ((): Date => new Date());
  const mode = opts.mode ?? FIDELITY_DEFAULTS.mode;
  const threshold = opts.threshold ?? FIDELITY_DEFAULTS.threshold;
  const outDir = opts.outDir;
  const cacheDir = opts.cacheDir ?? join(outDir, 'cache');
  mkdirSync(outDir, { recursive: true });
  const loaded =
    opts.project && opts.sections
      ? { project: opts.project, sections: opts.sections }
      : opts.projectDir
        ? loadProjectFolder(opts.projectDir)
        : null;
  if (!loaded) throw new Error('runFidelity: passe `project` + `sections` ou `projectDir`');
  const { project } = loaded;
  // F5: tudo daqui em diante confere o slide RESOLVIDO (o que o jogador vê)
  const sections = resolveSections(project, loaded.sections);
  // F5 (W9, pedido 4 da V07a): slide com campos da F5 (compactado pela V07 ou escrito no editor) não passa pela
  // camada ESTRUTURAL — ela casa objetos por `origin.shapeId` com o XML do original, e os objetos fundidos/herdados
  // levam o `shapeId` da base ou do modelo (objectMissing/objectExtra falsos). As outras camadas continuam.
  const linked = linkedSlideIds(loaded.sections);
  const stage = project.stage;
  const animatedAssets = new Set(
    Object.entries(project.assets)
      .filter(([, a]) => a.animated)
      .map(([id]) => id),
  );
  const warningsBySlide = new Map<string, ImportWarning[]>();
  for (const w of opts.importReport?.warnings ?? [])
    if (w.slideId) {
      const list = warningsBySlide.get(w.slideId) ?? [];
      list.push(w);
      warningsBySlide.set(w.slideId, list);
    }

  // ---- impressão digital do que é servido (chave do cache) ----
  const base = opts.baseUrl.endsWith('/') ? opts.baseUrl : `${opts.baseUrl}/`;
  const indexHtml = await fetchText(`${base}index.html`);
  if (indexHtml === null) throw new Error(`runFidelity: ${base}index.html não responde`);
  const buildText = (await fetchText(`${base}game/build.json`)) ?? '{}';
  let buildKey = '';
  try {
    const b = JSON.parse(buildText) as Record<string, unknown>;
    buildKey = sha256(JSON.stringify([b['images'], b['media'], b['fontsCss']]));
  } catch {
    buildKey = sha256(buildText);
  }
  const player = sha256(indexHtml).slice(0, 16);
  const projectKey = sha256(
    JSON.stringify([project.stage, project.fonts, project.variables ?? null, project.player, project.start]),
  );

  // ---- itens + camada de importação ----
  const dumps = new Map<string, XmlDump | null>();
  const noXml = new Set<ChapterId>();
  const noRenders = new Set<ChapterId>();
  const want = opts.slides ? new Set(opts.slides) : null;
  const items: Item[] = [];
  for (const sec of sections) {
    const xmlDir = opts.xmlByChapter?.[sec.chapter];
    if (!dumps.has(sec.chapter)) dumps.set(sec.chapter, xmlDir ? openXmlDump(xmlDir) : null);
    const dump = dumps.get(sec.chapter) ?? null;
    if (!dump) noXml.add(sec.chapter);
    const rendersDir = opts.rendersByChapter[sec.chapter];
    if (!rendersDir || !existsSync(rendersDir)) noRenders.add(sec.chapter);
    for (const slide of sec.slides) {
      if (want && !want.has(slide.id)) continue;
      const exp = expectSlide(slide, { stage, animatedAssets });
      const warnings = warningsBySlide.get(slide.id) ?? [];
      let structural: Finding[] = [];
      if (dump && slide.origin && !linked.has(slide.id)) {
        const xml = readXmlSlide(dump, slide.origin.sldId);
        structural = xml
          ? compareWithXml(slide, exp, xml, warnings)
          : [finding('import.slide', `slide sldId ${slide.origin.sldId} não existe no XML original`)];
      }
      const index = slide.origin?.index ?? 0;
      const renderPath = rendersDir && index > 0 ? join(rendersDir, renderFileName(index)) : null;
      let renderId = 'sem-render';
      if (renderPath && existsSync(renderPath)) {
        const st = statSync(renderPath);
        renderId = `${st.size}:${Math.round(st.mtimeMs)}`;
      }
      const key = sha256(
        JSON.stringify([
          PROBE_VERSION,
          player,
          buildKey,
          projectKey,
          mode,
          threshold,
          SANITY_CONFIG.pixel,
          renderId,
          slide,
        ]),
      );
      const cached = opts.noCache ? null : readCache(cacheDir, slide.id);
      items.push({
        slide,
        chapter: sec.chapter,
        section: sec.section,
        index,
        exp,
        warnings,
        structural,
        key,
        renderPath: renderPath && existsSync(renderPath) ? renderPath : null,
        renderId,
        entry: cached && cached.key === key ? cached : null,
      });
    }
  }
  // slides do original sem slide no projeto (rascunhos removidos com aviso não contam)
  const projectSldIds = new Map<string, Set<number>>();
  for (const sec of sections)
    for (const s of sec.slides)
      if (s.origin) {
        const set = projectSldIds.get(sec.chapter) ?? new Set<number>();
        set.add(s.origin.sldId);
        projectSldIds.set(sec.chapter, set);
      }

  // ---- captura (só o que mudou) ----
  const missing = items.filter((i) => !i.entry);
  log(
    `fidelidade ${opts.projectId}: ${items.length} slide(s), ${items.length - missing.length} do cache, ${missing.length} a capturar (player ${player})`,
  );
  let failed = 0;
  if (missing.length) {
    const byId = new Map(items.map((i) => [i.slide.id, i] as const));
    const jobs: CaptureJob[] = missing.map((i) => ({
      slideId: i.slide.id,
      mode,
      animatedAssets: i.exp.objects.filter((o) => o.animatedImage).length
        ? [
            ...new Set(
              i.exp.objects
                .filter((o) => o.animatedImage)
                .map((o) => assetOf(i.slide, o.id))
                .filter(Boolean),
            ),
          ]
        : [],
      timeline: timelineArgs(i.exp, stage),
    }));
    const browser = await launchEdge();
    let done = 0;
    const tCap = Date.now();
    try {
      await captureAll(browser, base, jobs, {
        concurrency: opts.concurrency ?? FIDELITY_DEFAULTS.concurrency,
        stage,
        log,
        onResult: async (r: CaptureResult) => {
          const item = byId.get(r.slideId) as Item;
          item.entry = await storeCapture(item, r, outDir, threshold, stage);
          writeCache(cacheDir, item.entry);
          if (r.events.stillError) failed++;
          done++;
          if (done % 100 === 0 || done === jobs.length)
            log(`  capturados ${done}/${jobs.length} (${((Date.now() - tCap) / done).toFixed(0)} ms/slide)`);
        },
      });
    } finally {
      await browser.close();
    }
  }

  // ---- transições observadas (uma amostra por tipo) ----
  let audits: TransitionAudit[] = [];
  if (opts.transitions !== false) {
    const cacheFile = join(cacheDir, `transitions-v${TRANSITION_VERSION}-${player}-${buildKey.slice(0, 8)}.json`);
    if (!opts.noCache && existsSync(cacheFile))
      audits = JSON.parse(readFileSync(cacheFile, 'utf8')) as TransitionAudit[];
    else {
      audits = await auditTransitions(base, project, sections, { log });
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(cacheFile, JSON.stringify(audits));
    }
  }
  // tipo com alguma amostra CONCLUSIVA diferente do esperado (amostra que não rodou não decide)
  const badTransitions = new Map<string, TransitionAudit>();
  for (const a of audits) if (!a.ok && a.observedKind !== 'erro') badTransitions.set(transitionKey(a), a);

  // ---- análise ----
  // fontes cuja substituta tem a mesma métrica (o texto quebra as linhas como no original)
  const sameLayoutFonts = new Set(
    Object.entries(project.fonts.substitutions)
      .filter(([, s]) => s.metricCompatible)
      .map(([name]) => name),
  );
  const pauseSlides = new Set(project.chapters.map((c) => c.pauseSlide).filter((x): x is string => !!x));
  const results: SlideSanity[] = [];
  for (const i of items) {
    const e = i.entry;
    const events: SlideEvents = e?.events ?? { console: [], requests: [], errors: [], stillError: 'sem captura' };
    const mask = e?.pixels ? maskFromCache(e.pixels, stage) : null;
    const analysis = analyzeSlide({
      exp: i.exp,
      stat: e?.stat ?? null,
      tl: e?.tl ?? null,
      events,
      mask,
      mode,
      stage,
      sameLayoutFonts,
    });
    const findings = [...i.structural, ...analysis.findings];
    const tk = i.slide.transition ? transitionKey(i.slide.transition) : null;
    const bad = tk ? badTransitions.get(tk) : undefined;
    if (bad)
      findings.push(
        finding(
          'transition.observed',
          `transição ${bad.type}${bad.dir ? ` ${bad.dir}` : ''}: o player executou ${bad.observedKind} (${bad.observedMs ?? '?'} ms) em vez de ${bad.expectedKind} (${bad.expectedMs} ms) na amostra ${bad.from} → ${bad.to}`,
        ),
      );
    const s: SlideSanity = {
      slideId: i.slide.id,
      chapter: i.chapter,
      section: i.section,
      index: i.index,
      hidden: i.slide.hidden,
      ...(e?.shot ? { shot: e.shot } : {}),
      ...(i.renderPath ? { render: posix(relative(outDir, i.renderPath)) } : {}),
      ...(e?.pixels ? { diffImage: e.pixels.diffImage } : {}),
      ...(e?.pixels
        ? { pixels: { diff: e.pixels.diff, diffPixels: e.pixels.diffPixels, diffLow: e.pixels.diffLow } }
        : {}),
      findings,
      known: pauseSlides.has(i.slide.id)
        ? [{ code: 'pauseSlide (sobreposição no jogo)', count: 1 }, ...knownApprox(i.warnings)]
        : knownApprox(i.warnings),
      score: slideScore(findings, e?.pixels?.diffLow),
      ...(e ? { timings: e.timings } : {}),
      ...(e && !missing.includes(i) ? { cached: true } : {}),
      effects: analysis.effects,
    };
    results.push(s);
  }
  // slides do XML sem slide no projeto (fora rascunhos com aviso)
  for (const [chapter, dump] of dumps) {
    if (!dump || want) continue;
    const have = projectSldIds.get(chapter) ?? new Set<number>();
    for (const [sldId, meta] of dump.slides) {
      if (have.has(sldId)) continue;
      const reported = (opts.importReport?.warnings ?? []).some(
        (w) => w.chapter === chapter && w.code.startsWith('privacy.') && w.slideId?.endsWith(`.s${sldId}`),
      );
      if (reported) continue;
      results.push({
        slideId: `${chapter}.s${sldId}`,
        chapter,
        section: '?',
        index: meta.index,
        hidden: false,
        findings: [
          finding('import.slide', `slide sldId ${sldId} (posição ${meta.index}) do original não está no projeto`),
        ],
        known: [],
        score: 1000,
      });
    }
  }
  results.sort((a, b) => b.score - a.score || a.chapter.localeCompare(b.chapter) || a.index - b.index);

  // ---- conferências da onda 2 ----
  const features = await checkFeatures({
    items: items.map((i) => ({ ...i, sanity: results.find((r) => r.slideId === i.slide.id) })),
    outDir,
    stage,
    audits,
    project,
  });

  // ---- saídas ----
  const withPixels = results.filter((r) => r.pixels);
  const summary: FidelitySummary = {
    generatedAt: now().toISOString(),
    mode,
    meanDiff: withPixels.length ? withPixels.reduce((s, r) => s + (r.pixels?.diff ?? 0), 0) / withPixels.length : 0,
    slides: withPixels.map((r) => ({
      slideId: r.slideId,
      diff: Math.round((r.pixels?.diff ?? 0) * 1e6) / 1e6,
      diffPixels: r.pixels?.diffPixels ?? 0,
    })),
  };
  const totals: SanityReport['totals'] = {
    bySeverity: { erro: 0, aviso: 0, info: 0 },
    byCategory: {},
    byCode: {},
    slidesWithFindings: 0,
  };
  for (const r of results) {
    const cats = new Set<string>();
    if (r.findings.some((f) => f.severity !== 'info')) totals.slidesWithFindings++;
    for (const f of r.findings) {
      totals.bySeverity[f.severity]++;
      totals.byCode[f.code] = (totals.byCode[f.code] ?? 0) + 1;
      const c = (totals.byCategory[f.category] ??= { erro: 0, aviso: 0, info: 0, slides: 0 });
      c[f.severity]++;
      if (!cats.has(f.category)) {
        cats.add(f.category);
        c.slides++;
      }
    }
  }
  const sanity: SanityReport = {
    format: 'novelo-sanity/1',
    run: {
      projectId: opts.projectId,
      generatedAt: summary.generatedAt,
      mode,
      baseUrl: base,
      player,
      durationMs: Date.now() - t0,
      slides: items.length,
      captured: missing.length,
      cached: items.length - missing.length,
      failed,
      noXml: [...noXml],
      noRenders: [...noRenders],
      chapters: project.chapters.map((c) => c.id).filter((c) => items.some((i) => i.chapter === c)),
    },
    summary,
    totals,
    slides: results,
    transitions: audits,
    features,
  };
  const slidesOut: SlideFidelity[] = results
    .filter((r) => r.pixels)
    .map((r) => ({
      slideId: r.slideId,
      diff: r.pixels?.diff ?? 0,
      diffPixels: r.pixels?.diffPixels ?? 0,
      shot: r.shot ?? '',
      render: r.render ?? '',
      diffImage: r.diffImage ?? '',
    }));
  const htmlReport = renderSanityHtml(sanity);
  // execução PARCIAL (`slides`) não sobrescreve o relatório completo: `*.parcial.*` (mesmas capturas)
  const files = outputFiles(!!opts.slides);
  writeFileSync(join(outDir, files.summary), `${JSON.stringify(summary, null, 1)}\n`);
  writeFileSync(join(outDir, files.sanity), JSON.stringify(sanity));
  writeFileSync(join(outDir, files.html), htmlReport);
  log(
    `fidelidade ${opts.projectId}: ${totals.bySeverity.erro} erro(s), ${totals.bySeverity.aviso} aviso(s), ${totals.bySeverity.info} info em ${items.length} slides; diferença média ${(summary.meanDiff * 100).toFixed(2)} % (${((Date.now() - t0) / 1000).toFixed(1)} s)`,
  );
  return { summary, slides: slidesOut, htmlReport, sanity };
}

/** Asset da imagem de um objeto (para congelar GIF/WebP). */
function assetOf(slide: Slide, id: string): string {
  let found = '';
  const walk = (list: Slide['objects']): void => {
    for (const o of list) {
      if (o.id === id && o.kind === 'image') found = o.image.asset;
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  return found;
}

/** Grava a captura (WebP para o relatório) e os pixels contra o render; devolve a entrada do cache. */
async function storeCapture(
  item: Item,
  r: CaptureResult,
  outDir: string,
  threshold: number,
  stage: { w: number; h: number },
): Promise<CacheEntry> {
  const name = item.index > 0 ? renderFileName(item.index).replace('.png', '') : item.slide.id;
  const entry: CacheEntry = {
    key: item.key,
    slideId: item.slide.id,
    shot: null,
    shotSha: null,
    stat: r.stat,
    tl: r.tl,
    events: r.events,
    timings: r.timings,
    ...(r.frozen ? { frozen: r.frozen } : {}),
  };
  if (!r.shot) return entry;
  const vp = FIDELITY_DEFAULTS.viewport;
  let png = r.shot;
  const meta = PNG.sync.read(Buffer.from(png));
  if (meta.width !== vp.w || meta.height !== vp.h) {
    const b = await sharp(Buffer.from(png)).resize(vp.w, vp.h, { fit: 'fill' }).png().toBuffer();
    png = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  }
  const shotRel = `shots/${item.chapter}/${name}.webp`;
  mkdirSync(dirname(join(outDir, shotRel)), { recursive: true });
  await sharp(Buffer.from(png)).webp({ quality: 85 }).toFile(join(outDir, shotRel));
  entry.shot = shotRel;
  entry.shotSha = sha256(png);
  if (item.renderPath) {
    const ref = new Uint8Array(readFileSync(item.renderPath));
    let refPng = ref;
    const rm = PNG.sync.read(Buffer.from(ref));
    if (rm.width !== vp.w || rm.height !== vp.h) {
      const b = await sharp(Buffer.from(ref)).resize(vp.w, vp.h, { fit: 'fill' }).png().toBuffer();
      refPng = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    }
    const full = compareImages(png, refPng, threshold);
    const low = await compareLow(png, refPng, stage);
    const diffRel = `diffs/${item.chapter}/${name}.png`;
    mkdirSync(dirname(join(outDir, diffRel)), { recursive: true });
    writeFileSync(join(outDir, diffRel), low.png);
    entry.pixels = {
      key: item.renderId,
      diff: full.diff,
      diffPixels: full.diffPixels,
      diffLow: low.diff,
      mask: Buffer.from(low.cells).toString('base64'),
      diffImage: diffRel,
    };
  }
  return entry;
}
