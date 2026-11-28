/**
 * Núcleo PURO da importação (F7, I1 — F7_DESENHO §11): a orquestração que roda IGUAL no Node (CLI, `import.ts`) e
 * num Web Worker do navegador (`worker.ts`, entrada `./core`). Nada de `node:*` aqui nem no que este módulo importa
 * (conferido pelo typecheck de pureza, `test/core-pure/`).
 *
 * O que muda de ambiente para ambiente entra por PARÂMETRO (`CoreImportOptions`):
 *   - fontes = `ByteSource` (Node: arquivo `'r'`; navegador: `blobByteSource(file)`, por fatias), abertas na vez
 *     de cada capítulo;
 *   - pasta de dados = `DataDirSource` (Node: a pasta; navegador: handle só leitura ou `<input webkitdirectory>`);
 *   - perfil = DADO (`MacroRuleProfile` já validado — o Worker não importa `BUILTIN_PROFILES`);
 *   - SHA-256 = `DigestProvider` (Node: `node:crypto`; navegador: `crypto.subtle` + reserva pura);
 *   - mídia em FLUXO para um `AssetSink` (o registro não guarda bytes; ≤ `MEDIA_RETAIN_LIMIT` em trânsito);
 *   - progresso por slide (`onProgress`) e cancelamento (`signal`, conferido a cada slide).
 *
 * Fluxo (ordem normativa, a mesma de antes da F7 — `CONTRACT.md` "Fluxo"):
 *   1. para cada fonte (capítulo): abrir pacote (somente leitura), tema, lista de slides,
 *      VBA (procedimentos, músicas), montar `FileContext`;
 *   2. para cada slide: `convertSlide` (shapes → texto → ações → timing/transição →
 *      regras de shape do perfil);
 *   3. passos de projeto agendados (`ImportContext.defer`, na ordem);
 *   4. música por zonas (`bgm` explícito onde ainda não houver), tabelas `.lab`, variáveis,
 *      faixas (`dataDir/Musicas`), módulos e fontes substitutas;
 *   5. limpeza (privacidade: alt text com caminho local — já na conversão —, rascunhos ocultos
 *      inalcançáveis fora salvo `keepDrafts`; assets sem uso), patches;
 *   5b. papéis de fala (`text.role` `dialogue`/`speaker`, F5/I01 — `roles/roles.ts`), DEPOIS dos patches
 *      (`roles/role-patches.ts`: o hash "com papel" dos patches do editor é reconhecido e o que o editor
 *      DESMARCOU continua sem papel);
 *   6. validar (`validateProject`/`validateSectionFile`/`checkProjectIntegrity`) — o
 *      importador NUNCA entrega um projeto inválido (lança `ImportValidationError`);
 *   7. (fora daqui) gravar: Node `writeProject`; navegador, os arquivos de `projectFiles` + os assets do sink.
 *
 * Dono: agente IMPORTER-CORE; F7: I1 (separado de `import.ts`, que ficou a entrada Node).
 */
import {
  DEFAULT_PLAYER_SETTINGS,
  FORMAT_ID,
  SYNTHETIC_SECTION_SLIDES,
  WARNING_CODES,
  checkProjectIntegrity,
  collectAssetIds,
  forEachAction,
  forEachObject,
  forEachReference,
  objectId as makeObjectId,
  parseObjectId,
  serializeDocument,
  slideId as makeSlideId,
  slugify,
  stableHash,
  uniqueSlug,
  validateProject,
  validateSectionFile,
  type AssetEntry,
  type AssetKind,
  type Chapter,
  type ChapterId,
  type ChapterImportStats,
  type FontUsage,
  type ImportReport,
  type ImportWarning,
  type Issue,
  type JsonObject,
  type JsonValue,
  type MacroUsage,
  type ModuleDecl,
  type ObjectId,
  type PatchFile,
  type PatchTarget,
  type Project,
  type Section,
  type SectionFile,
  type Slide,
  type SlideId,
  type SlideOrigin,
  type WeightReport,
} from '@vnbobo/format';
import { findSubstitution, substitutionsFor } from '@vnbobo/fonts';
import importerPackage from '../package.json' with { type: 'json' };
import {
  applyShapeRules,
  runLogicProjectPasses,
  vbaExportFiles,
  type DataFiles,
  type LogicPassInput,
} from './actions/actions.ts';
import type {
  AssetRegistry,
  AssetSink,
  DataDirSource,
  FileContext,
  FontCollector,
  ImportContext,
  ImportContextOptions,
  ImportSettings,
  ImportSourceSpec,
  MacroCollector,
  ProjectDraft,
  ProjectPass,
  SlideContext,
  WarningLocation,
  WarningSink,
} from './context.ts';
import {
  createAssetRegistry,
  type AssetStreamStats,
  type KnownBytes,
  type StreamingAssetRegistry,
} from './media/media.ts';
import { effectSoundObjects } from './media/effect-sound.ts';
import { JS_DIGEST, webDigest, type DigestProvider } from './media/sha256.ts';
import { IMPORT_GUARD, applyPatches, type PatchResult } from './patches.ts';
import { baseName, openPackageFromSource, type OoxmlPackage, type SlideEntry } from './pkg/package.ts';
import { NS, attr, child, descendants, parseXml, textContent, xmlHash, type XElement } from './pkg/xml.ts';
import type { ByteSource } from './pkg/zip-core.ts';
import { buildReport, renderReportHtml, type ReportExtra } from './report/report.ts';
import { guardRolePatches } from './roles/role-patches.ts';
import { markTextRoles } from './roles/roles.ts';
import {
  convertBackgroundOrigin,
  convertControls,
  convertShapeTree,
  hasLocalPath,
  preloadSlideMedia,
  warnMasterShapes,
} from './shapes/shapes.ts';
import { applyColorMapOverride, readTheme, type Theme } from './theme/theme.ts';
import { pruneTimeline } from './timing/prune.ts';
import { convertTiming, convertTransition, type MediaTimingInfo } from './timing/timing.ts';
import { resolveTransitionSound } from './timing/transition.ts';
import { listProcedures, readVbaProject, VbaReaderMissingError, type VbaProject } from './vba/vba.ts';

/** Versão do importador gravada em `project.import` e no relatório. */
export const IMPORTER_VERSION: string = importerPackage.version;

/** Medidas de uma execução (não vão para o projeto): mídia em fluxo, pasta de dados, tempos. */
export interface ImportRunStats {
  media: AssetStreamStats;
  /** Pasta de dados: arquivos listados, pré-lidos (hash pelo `crypto.subtle`) e o modo de leitura. */
  data?: { files: number; prehashed: number; prehashBytes: number; mode: 'sync' | 'preload' };
  /** SHA-256 usado (`node`, `subtle`, `js`). */
  digest: string;
  slides: number;
  /**
   * Onde o tempo foi (ms): esperando leituras das fontes (`reads` chamadas, `readBytes`), slides (conversão inteira,
   * leituras inclusive), pasta de dados (pré-leitura), passo de lógica (+ entrega da mídia da pasta) e o resto (limpeza,
   * patches, papéis, integridade, relatório, validação).
   */
  timing: {
    readMs: number;
    reads: number;
    readBytes: number;
    slidesMs: number;
    dataMs: number;
    logicMs: number;
    finishMs: number;
  };
}

export interface ImportResult {
  project: Project;
  sections: SectionFile[];
  report: ImportReport;
  /** Conteúdo das tabelas (`data/<arquivo>`), por caminho relativo à pasta do projeto. */
  data?: Record<string, JsonValue>;
  /** VBA original de referência; `file` = `import/vba/<capítulo>/<módulo>.bas` (relativo à pasta). */
  vba?: { chapter: ChapterId; module: string; file: string; code: string }[];
  /** (F7, I1) Medidas da execução (fluxo de mídia, pasta de dados). Fora do projeto e do relatório. */
  stats?: ImportRunStats;
}

/** Projeto inválido: NUNCA é gravado. `result` traz o rascunho para diagnóstico. */
export class ImportValidationError extends Error {
  override readonly name = 'ImportValidationError';
  readonly issues: readonly Issue[];
  readonly result: ImportResult;
  constructor(issues: readonly Issue[], result: ImportResult) {
    const head = issues
      .slice(0, 20)
      .map((i) => `  ${i.path}: ${i.message}`)
      .join('\n');
    super(`Projeto importado inválido (${issues.length} erro(s)):\n${head}${issues.length > 20 ? '\n  …' : ''}`);
    this.issues = issues;
    this.result = result;
  }
}

/** Importação cancelada (`signal.aborted`): nada é entregue; o hospedeiro descarta o que o sink recebeu. */
export class ImportCancelledError extends Error {
  override readonly name = 'ImportCancelledError';
  constructor() {
    super('importação cancelada');
  }
}

// ---------------------------------------------------------------------------
// Contextos
// ---------------------------------------------------------------------------

function createWarningSink(): WarningSink & { list: ImportWarning[] } {
  const list: ImportWarning[] = [];
  return {
    list,
    add(code, message, where = {}) {
      list.push({ code, severity: WARNING_CODES[code].severity, message, ...where });
    },
  };
}

function createFontCollector(): FontCollector {
  const map = new Map<string, FontUsage & { slideSet: Set<SlideId> }>();
  return {
    note(family, chars, slide) {
      const u = map.get(family) ?? { family, chars: 0, runs: 0, slides: 0, slideSet: new Set<SlideId>() };
      u.chars += chars;
      u.runs += 1;
      u.slideSet.add(slide);
      u.slides = u.slideSet.size;
      map.set(family, u);
    },
    // `FontCollector.has` (arquiteto, fim da onda 1 — Pedido 6 do T03).
    has: (family) => map.has(family),
    usage() {
      return [...map.values()].map(({ slideSet, ...u }) => {
        void slideSet;
        const s = findSubstitution(u.family);
        const out: FontUsage = { ...u };
        if (s) {
          out.substitute = s.family;
          out.metricCompatible = s.metricCompatible;
          if (s.decorative) out.decorative = true;
        }
        return out;
      });
    },
  };
}

function createMacroCollector(): MacroCollector {
  const map = new Map<string, MacroUsage>();
  return {
    note(u) {
      const key = `${u.chapter}|${u.trigger}|${u.macro}`;
      const { resolved, rule, ...rest } = u;
      const cur = map.get(key) ?? { ...rest, count: 0, resolved: 0, rules: [] };
      cur.count++;
      if (resolved) cur.resolved++;
      if (rule && !cur.rules.includes(rule)) cur.rules.push(rule);
      // `MacroUsage.byRule` (arquiteto, fim da onda 1 — Pedido 7 do T05): usos resolvidos por regra.
      if (resolved && rule) cur.byRule = { ...cur.byRule, [rule]: (cur.byRule?.[rule] ?? 0) + 1 };
      map.set(key, cur);
    },
    list: () => [...map.values()],
  };
}

/**
 * Contexto de importação (avisos, assets, fontes, macros, passos agendados). O registro de assets é feito por
 * `makeAssets` (com o coletor de avisos do contexto): a entrada Node e o núcleo escolhem digest, sink e `keepBytes`.
 */
export function createImportContextWith(
  options: ImportContextOptions,
  makeAssets: (warnings: WarningSink) => AssetRegistry,
): ImportContext {
  const warnings = createWarningSink();
  const deferred: { label: string; pass: ProjectPass }[] = [];
  return {
    options,
    warnings,
    assets: makeAssets(warnings),
    fonts: createFontCollector(),
    macros: createMacroCollector(),
    unresolved: [],
    defer(label, pass) {
      deferred.push({ label, pass });
    },
    deferred,
  };
}

const themeCache = new WeakMap<OoxmlPackage, Map<string, Theme>>();

async function themeOf(pkg: OoxmlPackage, masterPart: string): Promise<Theme> {
  let m = themeCache.get(pkg);
  if (!m) themeCache.set(pkg, (m = new Map()));
  const hit = m.get(masterPart);
  if (hit) return hit;
  const masterXml = await pkg.xml(masterPart);
  const themePart = [...(await pkg.rels(masterPart)).values()].find((r) => r.type === 'theme' && !r.external)?.target;
  const hasTheme = !!themePart && pkg.has(themePart);
  const themeXml = hasTheme ? await pkg.xml(themePart) : parseXml('<a:theme xmlns:a="' + NS.a + '"/>');
  const theme = readTheme(themeXml, masterXml);
  // `a:blipFill` nos estilos do tema cita as relações da PARTE do tema.
  if (hasTheme) theme.rels = await pkg.rels(themePart);
  m.set(masterPart, theme);
  return theme;
}

/** Monta o `FileContext` de um pacote aberto (tema do mestre principal, VBA, numeração). */
export async function createFileContext(
  ctx: ImportContext,
  source: ImportSourceSpec,
  pkg: OoxmlPackage,
): Promise<FileContext> {
  const pres = pkg.presentation;
  const masterPart = pres.masterParts[0];
  const theme = masterPart
    ? await themeOf(pkg, masterPart)
    : readTheme(parseXml(`<a:theme xmlns:a="${NS.a}"/>`), parseXml(`<p:sldMaster xmlns:p="${NS.p}"/>`));
  const presPart = 'ppt/presentation.xml';
  const vbaPart =
    [...(pkg.has(presPart) ? (await pkg.rels(presPart)).values() : [])].find((r) => r.type === 'vbaProject')?.target ??
    'ppt/vbaProject.bin';
  let vba: VbaProject | null = null;
  if (pkg.has(vbaPart)) {
    const bin = await pkg.read(vbaPart);
    try {
      vba = readVbaProject(bin);
    } catch (e) {
      // W16 (pedido 7 da I2): leitor de CFB ausente = AMBIENTE quebrado — falha alto (nunca um projeto sem o VBA)
      if (e instanceof VbaReaderMissingError) throw e;
      ctx.warnings.add('vba.parse', `VBA de ${pkg.fileName} não pôde ser lido: ${(e as Error).message}`, {
        chapter: source.chapter,
      });
    }
  }
  const vbaProcedures = vba ? listProcedures(vba) : new Set<string>();
  const byIndex = new Map(pres.slides.map((e) => [e.index, e]));
  const byPart = new Map(pres.slides.map((e) => [e.part, e]));
  const idOf = (e: SlideEntry): SlideId => makeSlideId(source.chapter, e.sldId);
  return {
    ctx,
    chapter: source.chapter,
    source,
    pkg,
    theme,
    slides: pres.slides,
    slideIdByIndex: (n) => {
      const e = byIndex.get(n);
      return e ? idOf(e) : null;
    },
    slideIdByPart: (part) => {
      const e = byPart.get(part);
      return e ? idOf(e) : null;
    },
    vba,
    vbaProcedures,
  };
}

const EMPTY_LAYOUT = (): XElement =>
  parseXml(`<p:sldLayout xmlns:p="${NS.p}"><p:cSld><p:spTree/></p:cSld></p:sldLayout>`);
const EMPTY_MASTER = (): XElement =>
  parseXml(`<p:sldMaster xmlns:p="${NS.p}"><p:cSld><p:spTree/></p:cSld></p:sldMaster>`);

/** Monta o `SlideContext` de uma entrada (slide, layout, mestre, tema com `clrMapOvr`). */
export async function createSlideContext(file: FileContext, entry: SlideEntry): Promise<SlideContext> {
  const pkg = file.pkg;
  const xml = await pkg.xml(entry.part);
  const rels = await pkg.rels(entry.part);
  const layoutPart = [...rels.values()].find((r) => r.type === 'slideLayout' && !r.external)?.target;
  const layoutXml = layoutPart && pkg.has(layoutPart) ? await pkg.xml(layoutPart) : EMPTY_LAYOUT();
  const layoutRels = layoutPart ? await pkg.rels(layoutPart) : new Map();
  const masterPart =
    [...layoutRels.values()].find((r) => r.type === 'slideMaster' && !r.external)?.target ??
    file.pkg.presentation.masterParts[0];
  const masterXml = masterPart && pkg.has(masterPart) ? await pkg.xml(masterPart) : EMPTY_MASTER();
  const masterRels = masterPart ? await pkg.rels(masterPart) : new Map();
  let theme = masterPart && pkg.has(masterPart) ? await themeOf(pkg, masterPart) : file.theme;
  theme = applyColorMapOverride(theme, child(layoutXml, NS.p, 'clrMapOvr'));
  theme = applyColorMapOverride(theme, child(xml, NS.p, 'clrMapOvr'));
  const sid = makeSlideId(file.chapter, entry.sldId);
  return {
    file,
    entry,
    slideId: sid,
    xml,
    rels,
    layout: { part: layoutPart ?? '', xml: layoutXml, rels: layoutRels },
    master: { part: masterPart ?? '', xml: masterXml, rels: masterRels },
    theme,
    objectId: (shapeId) => makeObjectId(sid, shapeId),
    warn: (code, message, where = {}) =>
      file.ctx.warnings.add(code, message, { chapter: file.chapter, slideId: sid, ...where }),
  };
}

// ---------------------------------------------------------------------------
// Slide
// ---------------------------------------------------------------------------

/** IDs de objeto duplicados no slide (shape IDs repetidos no XML) ganham ID novo determinístico. */
function dedupeObjectIds(objects: Slide['objects'], sctx: SlideContext): void {
  const seen = new Set<ObjectId>();
  let max = 0;
  forEachObject(objects, (o) => {
    const n = parseObjectId(o.id)?.shapeId ?? 0;
    if (n > max) max = n;
  });
  forEachObject(objects, (o) => {
    if (seen.has(o.id)) {
      const old = o.id;
      o.id = sctx.objectId(++max);
      sctx.file.ctx.options.log?.(`aviso: ID de shape repetido ${old} → ${o.id}`);
    }
    seen.add(o.id);
  });
}

function mergeMediaTiming(objects: Slide['objects'], media: readonly MediaTimingInfo[]): void {
  if (!media.length) return;
  const byId = new Map(media.map((m) => [m.object, m]));
  forEachObject(objects, (o) => {
    const m = o.kind === 'media' ? byId.get(o.id) : undefined;
    if (!m || o.kind !== 'media') return;
    const { object, ...props } = m;
    void object;
    for (const [k, v] of Object.entries(props))
      if (v !== undefined) (o.media as unknown as Record<string, unknown>)[k] = v;
  });
}

/** Texto das anotações do slide (`notesSlide`, espaço reservado `body`). */
async function notesOf(sctx: SlideContext): Promise<string | undefined> {
  const rel = [...sctx.rels.values()].find((r) => r.type === 'notesSlide' && !r.external);
  if (!rel || !sctx.file.pkg.has(rel.target)) return undefined;
  const xml = await sctx.file.pkg.xml(rel.target);
  const bodies = descendants(xml, NS.p, 'sp').filter((sp) => {
    const ph = descendants(sp, NS.p, 'ph')[0];
    return ph && (attr(ph, 'type') ?? 'body') === 'body';
  });
  const text = bodies
    .map((sp) =>
      descendants(sp, NS.a, 'p')
        .map((p) => descendants(p, NS.a, 't').map(textContent).join(''))
        .join('\n'),
    )
    .join('\n')
    .trim();
  if (!text) return undefined;
  if (hasLocalPath(text)) {
    sctx.warn('privacy.altText', 'anotações do slide com caminho local removidas');
    return undefined;
  }
  return text;
}

/** Converte UM slide (usado por `importProject` e pelos testes de cada módulo). */
export async function convertSlide(sctx: SlideContext): Promise<Slide> {
  const ctx = sctx.file.ctx;
  await preloadSlideMedia(sctx);
  const spTree = child(child(sctx.xml, NS.p, 'cSld'), NS.p, 'spTree');
  const objects = spTree ? convertShapeTree(spTree, { slide: sctx, ancestors: [] }) : [];
  objects.push(...(await convertControls(sctx)));
  warnMasterShapes(sctx);
  dedupeObjectIds(objects, sctx);
  const bg = convertBackgroundOrigin(sctx);

  const spid = new Map<number, ObjectId>();
  forEachObject(objects, (o) => {
    const s = o.origin?.shapeId;
    if (s !== undefined && !spid.has(s)) spid.set(s, o.id);
  });
  // W19 (PPTX-04): o "Som" das Opções de Efeito vira um objeto de áudio fora do palco, tocado pelo efeito
  const sounds = effectSoundObjects(sctx, objects);
  const timing = convertTiming(sctx, spid, { effectSound: sounds.hook });
  objects.push(...sounds.objects);
  mergeMediaTiming(objects, timing.media);
  let tr = convertTransition(sctx);
  // Som de transição: ler bytes é assíncrono, então o T04 deixa pendente para o orquestrador.
  if (tr.pendingSound) tr = await resolveTransitionSound(sctx, tr);

  const origin: SlideOrigin = { file: sctx.file.pkg.fileName, index: sctx.entry.index, sldId: sctx.entry.sldId };
  if (sctx.layout.part) origin.layout = baseName(sctx.layout.part);
  if (sctx.entry.section !== undefined) origin.section = sctx.entry.section;
  const raw = { ...bg.raw, ...(tr.raw ?? {}) };
  if (Object.keys(raw).length) origin.raw = raw;
  let slide: Slide = {
    id: sctx.slideId,
    origin,
    hidden: sctx.entry.hidden,
    background: bg.fill,
    objects,
    advance: tr.advance,
  };
  if (timing.timeline) slide.timeline = timing.timeline;
  if (tr.transition) slide.transition = tr.transition;
  const notes = await notesOf(sctx);
  if (notes) slide.notes = notes;
  slide = applyShapeRules(slide, ctx.options.profile.shapes, sctx);
  pruneDanglingTimeline(slide, ctx);
  return slide;
}

/**
 * Regras do perfil e passos de projeto REMOVEM objetos depois do timing: efeitos/gatilhos cujo
 * alvo sumiu saem (`pruneTimeline` do T04) e o que saiu é relatado (`cleanup.removed`). Sem
 * isso o `checkProjectIntegrity` recusaria o slide ("alvo de efeito fora do slide").
 */
export function pruneDanglingTimeline(slide: Slide, ctx: ImportContext): void {
  if (!slide.timeline) return;
  const ids = new Set<ObjectId>();
  forEachObject(slide.objects, (o) => ids.add(o.id));
  const res = pruneTimeline(slide.timeline, (id) => ids.has(id));
  const n = res.removed.effects + res.removed.behaviors + res.removed.sequences + res.removed.build;
  if (!n) return;
  if (res.timeline) slide.timeline = res.timeline;
  else delete slide.timeline;
  ctx.warnings.add('cleanup.removed', `animações de objetos removidos descartadas (${n})`, {
    slideId: slide.id,
    data: { ...res.removed },
  });
}

/** Slide vazio (XML ilegível): mantém a numeração e o ID; o aviso diz o porquê. */
function brokenSlide(file: FileContext, entry: SlideEntry, error: unknown): Slide {
  const id = makeSlideId(file.chapter, entry.sldId);
  file.ctx.warnings.add(
    'pkg.xmlError',
    `slide ${entry.index} (${entry.part}) não convertido: ${(error as Error).message}`,
    {
      chapter: file.chapter,
      slideId: id,
    },
  );
  const origin: SlideOrigin = { file: file.pkg.fileName, index: entry.index, sldId: entry.sldId };
  if (entry.section !== undefined) origin.section = entry.section;
  return {
    id,
    origin,
    hidden: entry.hidden,
    background: { type: 'solid', color: '#000000' },
    objects: [],
    advance: { onClick: false },
  };
}

// ---------------------------------------------------------------------------
// Pasta `Data` (SUB TESTE): leitura SOMENTE, para os passos de lógica (T05)
// ---------------------------------------------------------------------------

/** A pasta de dados pronta para os passos SÍNCRONOS da lógica (`DataFiles`) + o que o registro sabe dos bytes. */
export interface PreparedDataFiles {
  files: DataFiles;
  known: (bytes: Uint8Array) => KnownBytes | undefined;
  stats: NonNullable<ImportRunStats['data']>;
}

function throwIfAborted(signal: CoreImportOptions['signal']): void {
  if (signal?.aborted) throw new ImportCancelledError();
}

/**
 * `DataDirSource` (assíncrona) → `DataFiles` (síncrona, o que `runLogicProjectPasses` lê). Com `readSync` (Node,
 * Worker): cada arquivo é lido quando o passo pede e os bytes ficam MARCADOS (releitura para o sink; hash da
 * pré-leitura quando o digest é assíncrono — `crypto.subtle` uma vez por arquivo, fora do passo síncrono). Sem
 * `readSync`: a pasta inteira é lida antes (reserva).
 */
export async function dataFilesFrom(
  src: DataDirSource,
  digest: DigestProvider,
  signal?: CoreImportOptions['signal'],
): Promise<PreparedDataFiles> {
  const list = [...(await src.list())];
  const tags = new WeakMap<Uint8Array, KnownBytes>();
  if (src.readSync) {
    const readSync = src.readSync.bind(src);
    const digests = new Map<string, string>();
    let prehashBytes = 0;
    if (digest.async) {
      for (const path of list) {
        throwIfAborted(signal);
        const b = await src.read(path);
        if (!b) continue;
        prehashBytes += b.length;
        digests.set(path, await digest.async(b));
      }
    }
    return {
      files: {
        list: () => list,
        read(path) {
          const b = readSync(path);
          if (b) {
            const hex = digests.get(path);
            tags.set(b, { ...(hex ? { digest: hex } : {}), reread: () => src.read(path) });
          }
          return b;
        },
      },
      known: (b) => tags.get(b),
      stats: { files: list.length, prehashed: digests.size, prehashBytes, mode: 'sync' },
    };
  }
  const cache = new Map<string, Uint8Array>();
  for (const path of list) {
    throwIfAborted(signal);
    const b = await src.read(path);
    if (b) cache.set(path, b);
  }
  return {
    files: { list: () => list, read: (path) => cache.get(path) },
    known: () => undefined,
    stats: { files: list.length, prehashed: 0, prehashBytes: 0, mode: 'preload' },
  };
}

// ---------------------------------------------------------------------------
// Projeto
// ---------------------------------------------------------------------------

interface ConvertedFile {
  file: FileContext;
  slides: Slide[];
}

function asRecord(v: JsonValue | undefined): Record<string, JsonValue> {
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

function buildChapter(
  conv: ConvertedFile,
  profileParams: JsonObject | undefined,
): { chapter: Chapter; files: SectionFile[] } {
  const { file, slides } = conv;
  const pres = file.pkg.presentation;
  const groups: { name: string; slides: Slide[] }[] = [];
  if (pres.sections.length) {
    // Agrupa pelo ÍNDICE da seção, não pelo nome: o PowerPoint aceita nomes repetidos, e fundi-los
    // reordenaria os slides (next/prev). O slug vem de `uniqueSlug` (colisões resolvidas abaixo).
    // (Entrada sem `sectionIndex` — pacote montado à mão — cai na 1ª seção com aquele nome.)
    const indexOfName = (name: string | undefined): number | undefined => {
      const i = name === undefined ? -1 : pres.sections.findIndex((x) => x.name === name);
      return i >= 0 ? i : undefined;
    };
    const sectionIndexOf = new Map(
      file.slides.map(
        (e) => [makeSlideId(file.chapter, e.sldId) as string, e.sectionIndex ?? indexOfName(e.section)] as const,
      ),
    );
    const bySection = pres.sections.map((s) => ({ name: s.name, slides: [] as Slide[] }));
    const loose: Slide[] = [];
    for (const s of slides) {
      const i = sectionIndexOf.get(s.id);
      const list = i !== undefined ? bySection[i]?.slides : undefined;
      if (list) list.push(s);
      else loose.push(s);
    }
    groups.push(...bySection);
    if (loose.length) groups.push({ name: 'Sem seção', slides: loose });
  } else {
    for (let i = 0; i < slides.length; i += SYNTHETIC_SECTION_SLIDES) {
      groups.push({ name: `Parte ${groups.length + 1}`, slides: slides.slice(i, i + SYNTHETIC_SECTION_SLIDES) });
    }
  }
  const taken = new Set<string>();
  const sections: Section[] = [];
  const files: SectionFile[] = [];
  for (const g of groups) {
    if (!g.slides.length) continue;
    const id = uniqueSlug(slugify(g.name), taken);
    taken.add(id);
    const sec: Section = {
      id,
      title: g.name,
      file: `chapters/${file.chapter}/${id}.json`,
      slides: g.slides.map((s) => s.id),
    };
    const hidden = g.slides.filter((s) => s.hidden).map((s) => s.id);
    if (hidden.length) sec.hidden = hidden;
    sections.push(sec);
    files.push({ format: FORMAT_ID, chapter: file.chapter, section: id, slides: g.slides });
  }
  const ordered = files.flatMap((f) => f.slides);
  const start = (ordered.find((s) => !s.hidden) ?? ordered[0])?.id ?? makeSlideId(file.chapter, 0);
  const chapter: Chapter = { id: file.chapter, title: file.source.title ?? file.chapter, start, sections };
  const kind = asRecord(profileParams?.['chapterKind'])[file.chapter];
  if (kind === 'launcher' || kind === 'story') chapter.kind = kind;
  const onEnd = asRecord(profileParams?.['onEnd']);
  const end = onEnd[file.chapter] ?? onEnd['*'];
  if (end === 'endShow' || end === 'loop') chapter.onEnd = end;
  return { chapter, files };
}

/** Módulos usados por slides/ações → `builtin:<id>` (os módulos da engine; F2b). */
function declareModules(draft: ProjectDraft): void {
  const used = new Set<string>();
  for (const f of draft.sections)
    for (const s of f.slides) {
      if (s.module) used.add(s.module.module);
      if (s.challenge?.module) used.add(s.challenge.module);
      forEachAction(s, (a) => {
        if (a.do === 'startModule' || a.do === 'runScript') used.add(a.module);
        if (a.do === 'challenge' && a.module) used.add(a.module);
      });
    }
  const decl: ModuleDecl[] = draft.project.modules ?? [];
  for (const id of [...used].sort()) if (!decl.some((m) => m.id === id)) decl.push({ id, entry: `builtin:${id}` });
  if (decl.length) draft.project.modules = decl;
}

/** Fontes autoradas → substitutas livres (`@vnbobo/fonts`); desconhecidas/decorativas avisam. */
function declareFonts(draft: ProjectDraft, ctx: ImportContext): void {
  const usage = ctx.fonts.usage();
  const { substitutions, unknown } = substitutionsFor(usage.map((u) => u.family));
  draft.project.fonts.substitutions = { ...substitutions, ...draft.project.fonts.substitutions };
  // `text.decorativeFont` é avisado por objeto pelo texto (T03); aqui, um aviso por família.
  for (const [family, s] of Object.entries(substitutions)) {
    if (!s.decorative && s.family.toLowerCase() !== family.toLowerCase())
      ctx.warnings.add('text.fontSubstituted', `${family} → ${s.family}`, { data: { family, substitute: s.family } });
  }
  for (const family of unknown)
    ctx.warnings.add('text.fontUnknown', `${family}: sem substituta definida`, { data: { family } });
}

/**
 * Rascunhos: slides OCULTOS que nada alcança (nenhuma referência e nenhum vizinho oculto
 * alcançável por `next`/`prev`). Conservador: um capítulo com macro não resolvida (referência
 * não resolvida, ação `unsupported` ou macro sem ação) mantém todos — a macro ou o VBA pode
 * saltar para qualquer slide.
 */
export function dropUnreachableDrafts(draft: ProjectDraft, ctx: ImportContext): number {
  const referenced = new Set<SlideId>([draft.project.start]);
  for (const c of draft.project.chapters) {
    referenced.add(c.start);
    if (c.pauseSlide) referenced.add(c.pauseSlide);
  }
  const uncertain = new Set<ChapterId>();
  for (const u of ctx.unresolved) uncertain.add(u.chapter);
  for (const f of draft.sections)
    for (const s of f.slides) {
      forEachReference(s, (r) => {
        if (r.kind === 'slide' && !r.definition) referenced.add(r.id);
      });
      forEachAction(s, (a) => {
        if (a.do === 'unsupported') uncertain.add(f.chapter);
      });
      forEachObject(s.objects, (o) => {
        if ((o.origin?.macro && !o.on?.click) || (o.origin?.hoverMacro && !o.on?.hover)) uncertain.add(f.chapter);
      });
    }
  let dropped = 0;
  for (const chapter of draft.project.chapters) {
    if (uncertain.has(chapter.id)) continue;
    const files = draft.sections.filter((f) => f.chapter === chapter.id);
    const ordered = files.flatMap((f) => f.slides);
    const reach = ordered.map((s) => !s.hidden || referenced.has(s.id));
    for (let changed = true; changed;) {
      changed = false;
      ordered.forEach((s, i) => {
        if (reach[i] || !s.hidden) return;
        const near = [i - 1, i + 1].some((j) => ordered[j]?.hidden && reach[j]);
        if (near) changed = reach[i] = true;
      });
    }
    const drop = new Set(ordered.filter((_s, i) => !reach[i]).map((s) => s.id));
    if (!drop.size) continue;
    for (const id of drop)
      ctx.warnings.add('privacy.draftDropped', `slide oculto inalcançável ${id} removido`, {
        chapter: chapter.id,
        slideId: id,
      });
    dropped += drop.size;
    for (const f of files) f.slides = f.slides.filter((s) => !drop.has(s.id));
    for (const sec of chapter.sections) {
      sec.slides = sec.slides.filter((id) => !drop.has(id));
      if (sec.hidden) {
        sec.hidden = sec.hidden.filter((id) => !drop.has(id));
        if (!sec.hidden.length) delete sec.hidden;
      }
    }
    const emptyIds = new Set(chapter.sections.filter((s) => !s.slides.length).map((s) => s.id));
    chapter.sections = chapter.sections.filter((s) => !emptyIds.has(s.id));
    draft.sections = draft.sections.filter((f) => !(f.chapter === chapter.id && emptyIds.has(f.section)));
  }
  return dropped;
}

/**
 * Assets sem referência saem (rascunhos removidos, shapes técnicos, pré-visualização WMF de
 * controle). Referências: slides (`collectAssetIds`), e QUALQUER string igual a um `AssetId` no
 * resto do projeto (faixas, personagens, fontes…) e no conteúdo das tabelas (`data/*.json` cita
 * assets pelo ID literal, ex. `"image": "<id>"`). Só `setImage.assetExpr` (ID calculado em
 * runtime) desliga a poda.
 */
export function pruneAssets(draft: ProjectDraft, tables: Readonly<Record<string, JsonValue>> = {}): number {
  const assets = draft.project.assets;
  const used = new Set<string>();
  const noteStrings = (v: unknown): void => {
    if (typeof v === 'string') {
      if (Object.hasOwn(assets, v)) used.add(v);
    } else if (Array.isArray(v)) for (const x of v) noteStrings(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) noteStrings(x);
  };
  const { assets: _declared, ...rest } = draft.project;
  void _declared;
  noteStrings(rest);
  noteStrings(tables);
  let dynamic = false;
  for (const f of draft.sections)
    for (const s of f.slides) {
      for (const id of collectAssetIds(s)) used.add(id);
      forEachAction(s, (a) => {
        if (a.do === 'setImage' && a.assetExpr) dynamic = true;
      });
    }
  if (dynamic) return 0;
  let n = 0;
  for (const id of Object.keys(assets)) {
    if (!used.has(id)) {
      delete assets[id];
      n++;
    }
  }
  return n;
}

/** Avisos de integridade que são referência a algo inexistente (slide, objeto, identidade). */
const DANGLING_RE = /inexistente|nenhum objeto com identidade/;

/**
 * Os AVISOS de `checkProjectIntegrity` vão para o relatório (nada some em silêncio) com o código
 * próprio `project.integrity` (severidade `warn`; antes `action.deadLink`, que no catálogo é
 * `error`, e `action.badParameter`) e o caminho em `data.path`. Com `only`, as referências a
 * slides/objetos/capítulos não importados (rebaixadas a aviso) dizem isso na mensagem.
 */
function reportIntegrityWarnings(
  issues: readonly Issue[],
  ctx: ImportContext,
  sections: readonly SectionFile[],
  partial: boolean,
): void {
  const chapterOf = new Map<SlideId, ChapterId>();
  for (const f of sections) for (const s of f.slides) chapterOf.set(s.id, f.chapter);
  // W19 (fechamento): o formato que o navegador não mostra/toca não é mais aviso da integridade (é o
  // `asset.unsupportedFormat` do verificador); a importação o avisa no objeto (`media.unsupportedFormat`, `image.vector`)
  for (const i of issues) {
    if (i.severity !== 'warning') continue;
    const where: WarningLocation = { data: { path: i.path } };
    const slide = /^slide (\S+)/.exec(i.path)?.[1];
    const chapter = slide !== undefined ? chapterOf.get(slide) : undefined;
    if (slide !== undefined && chapter !== undefined) {
      where.chapter = chapter;
      where.slideId = slide;
    }
    const object = /\(([^()\s]+)\)$/.exec(i.path)?.[1];
    if (object) where.objectId = object;
    const dangling = DANGLING_RE.test(i.message);
    const prefix = dangling && partial ? 'referência fora da importação parcial (only)' : 'integridade';
    ctx.warnings.add('project.integrity', `${prefix}: ${i.message}`, where);
  }
}

function countEffects(s: Slide): number {
  const tl = s.timeline;
  if (!tl) return 0;
  return [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)].reduce((n, g) => n + g.effects.length, 0);
}

/** Peso dos assets do projeto (após dedupe e poda): `dedupedBytes` = cópias evitadas pelo hash. */
function weightOfAssets(assets: Record<string, AssetEntry>, sourceBytes: number): WeightReport {
  const byKind: Partial<Record<AssetKind, { count: number; bytes: number }>> = {};
  let mediaBytes = 0;
  let dedupedBytes = 0;
  for (const a of Object.values(assets)) {
    mediaBytes += a.bytes;
    dedupedBytes += a.bytes * Math.max(0, a.origin.length - 1);
    const k = (byKind[a.kind] ??= { count: 0, bytes: 0 });
    k.count++;
    k.bytes += a.bytes;
  }
  return { sourceBytes, mediaBytes, dedupedBytes, byKind };
}

interface PatchTargets {
  slides: Set<SlideId>;
  objects: Set<ObjectId>;
}

function collectPatchTargets(files: readonly PatchFile[] | undefined): PatchTargets {
  const t: PatchTargets = { slides: new Set(), objects: new Set() };
  for (const f of files ?? [])
    for (const p of f.patches) {
      if (p.target.kind === 'slide') t.slides.add(p.target.id);
      if (p.target.kind === 'object') t.objects.add(p.target.id);
    }
  return t;
}

/** Hash do XML de origem dos alvos de patch deste slide (slide inteiro e/ou subárvore do shape). */
function hashPatchSources(sctx: SlideContext, targets: PatchTargets, out: Map<string, string>): void {
  if (targets.slides.has(sctx.slideId)) out.set(`slide:${sctx.slideId}`, xmlHash(sctx.xml));
  for (const id of targets.objects) {
    const p = parseObjectId(id);
    if (p?.slide !== sctx.slideId || p.shapeId === undefined) continue;
    const cNvPr = descendants(sctx.xml, NS.p, 'cNvPr').find((c) => attr(c, 'id') === String(p.shapeId));
    const shape = cNvPr?.parent?.parent;
    if (shape) out.set(`object:${id}`, xmlHash(shape));
  }
}

/** Ganchos opcionais (testes, CLI): observar o contexto antes da conversão. */
export interface ImportHooks {
  /** Chamado logo depois de criar o `ImportContext` (ex. agendar passos com `ctx.defer`). */
  onContext?: (ctx: ImportContext) => void;
}

/** Uma fonte (= um capítulo) para o núcleo. */
export interface CoreImportSource {
  chapter: ChapterId;
  title?: string;
  /** Nome do arquivo SEM caminho (`origin.file`, `import.sources[].file`). */
  name: string;
  /**
   * Bytes do .pptx/.pptm/.ppsm (só leitura): a fonte, ou quem a abre na vez do capítulo (Node: `fileByteSource`
   * — um capítulo fora de `only` nunca é aberto). O núcleo FECHA o que abriu.
   */
  bytes: ByteSource | (() => Promise<ByteSource>);
  /** Só para mensagens (a entrada Node passa o caminho, como sempre). Padrão: `name`. */
  file?: string;
}

/** Progresso por slide (`onProgress`). `slide` conta de 1 até `of` dentro do capítulo. */
export interface ImportProgress {
  chapter: ChapterId;
  slide: number;
  of: number;
}

/** Opções do núcleo puro (`importProjectCore`; no Worker, `importProject` de `./core`). */
export interface CoreImportOptions extends Omit<ImportSettings, 'sources'> {
  sources: CoreImportSource[];
  /** Pasta de dados do jogo (tabelas `.lab`, músicas), só leitura. */
  dataDir?: DataDirSource;
  /** Mídia em FLUXO (cada asset novo; os bytes passam a ser do escritor). Sem sink = só converte. */
  sink?: AssetSink;
  /** SHA-256 (padrão: `crypto.subtle` + reserva pura, se houver; senão só a reserva). */
  digest?: DigestProvider;
  /** Cancelamento (um `AbortSignal` serve): conferido a cada slide; lança `ImportCancelledError`. */
  signal?: { readonly aborted: boolean };
  onProgress?: (p: ImportProgress) => void;
  /** Teto de bytes em trânsito no sink (padrão `MEDIA_RETAIN_LIMIT`, 64 MiB). */
  retainLimit?: number;
  /**
   * W16 (`start.have`): o que o destino JÁ TEM (`<id>.<ext>` → bytes): esses assets não vão ao `sink` nem são relidos
   * da pasta de dados (`ImportRunStats.media.have`). Só com `sink`; o projeto sai IGUAL.
   */
  have?: ReadonlyMap<string, number>;
}

function sourceOf(bytes: CoreImportSource['bytes']): Promise<ByteSource> {
  return typeof bytes === 'function' ? bytes() : Promise.resolve(bytes);
}

/** A fonte com o tempo de espera das leituras contado (medida; não muda os bytes). */
function timedSource(src: ByteSource, t: ImportRunStats['timing']): ByteSource {
  return {
    size: src.size,
    async read(offset, length) {
      const t0 = performance.now();
      try {
        return await src.read(offset, length);
      } finally {
        t.readMs += performance.now() - t0;
        t.reads++;
        t.readBytes += length;
      }
    },
    close: () => src.close(),
  };
}

/**
 * Importa as fontes e monta o projeto `novelo/1` (valida sempre; NÃO grava — quem grava é o chamador, com
 * `projectFiles` + o que o `sink` recebeu). Capítulos ausentes de `options.only` (quando informado) não são
 * importados; com `only`, referências a slides/objetos não importados e a capítulos das fontes deixados de fora são
 * AVISOS no relatório (`project.integrity`), não erros.
 */
export async function importProjectCore(options: CoreImportOptions, hooks: ImportHooks = {}): Promise<ImportResult> {
  const started = performance.now();
  const log = options.log ?? ((): void => {});
  const signal = options.signal;
  const digest = options.digest ?? webDigest() ?? JS_DIGEST;
  const {
    sources: coreSources,
    dataDir,
    sink,
    digest: _digest,
    signal: _signal,
    onProgress,
    retainLimit,
    have,
    ...rest
  } = options;
  void _digest;
  void _signal;
  const settings: ImportSettings = {
    ...rest,
    sources: coreSources.map((s) => ({
      chapter: s.chapter,
      ...(s.title !== undefined ? { title: s.title } : {}),
      file: s.file ?? s.name,
    })),
  };
  // bytes da pasta de dados marcados por `dataFilesFrom` (hash pronto, releitura) — ligado no passo de lógica
  let known: ((b: Uint8Array) => KnownBytes | undefined) | undefined;
  let assets!: StreamingAssetRegistry;
  const ctx = createImportContextWith(
    settings,
    (warnings) =>
      (assets = createAssetRegistry(warnings, {
        digest,
        keepBytes: false,
        ...(sink ? { sink } : {}),
        ...(retainLimit !== undefined ? { retainLimit } : {}),
        ...(have ? { have } : {}),
        known: (b) => known?.(b),
      })),
  );
  hooks.onContext?.(ctx);
  const patchTargets = collectPatchTargets(options.patches);
  const sourceHashes = new Map<string, string>();
  const packages: OoxmlPackage[] = [];
  const converted: ConvertedFile[] = [];
  let slideCount = 0;
  let dataStats: ImportRunStats['data'];
  const timing: ImportRunStats['timing'] = {
    readMs: 0,
    reads: 0,
    readBytes: 0,
    slidesMs: 0,
    dataMs: 0,
    logicMs: 0,
    finishMs: 0,
  };
  try {
    for (const [i, source] of coreSources.entries()) {
      const spec = settings.sources[i] as ImportSourceSpec;
      const only = options.only;
      if (only && !(source.chapter in only)) {
        log(`${source.chapter}: fora de --only, ignorado`);
        continue;
      }
      throwIfAborted(signal);
      const t0 = performance.now();
      const pkg = await openPackageFromSource(timedSource(await sourceOf(source.bytes), timing), source.name);
      packages.push(pkg);
      const file = await createFileContext(ctx, spec, pkg);
      const wanted = only?.[source.chapter];
      const entries = wanted
        ? pkg.presentation.slides.filter((e) => wanted.includes(e.index))
        : pkg.presentation.slides;
      const slides: Slide[] = [];
      for (const entry of entries) {
        throwIfAborted(signal);
        let sctx: SlideContext;
        try {
          sctx = await createSlideContext(file, entry);
        } catch (e) {
          slides.push(brokenSlide(file, entry, e));
          onProgress?.({ chapter: source.chapter, slide: slides.length, of: entries.length });
          continue;
        }
        try {
          slides.push(await convertSlide(sctx));
        } catch (e) {
          throw new Error(
            `${pkg.fileName}: falha ao converter o slide ${entry.index} (sldId ${entry.sldId}): ${(e as Error).message}`,
            { cause: e },
          );
        }
        hashPatchSources(sctx, patchTargets, sourceHashes);
        onProgress?.({ chapter: source.chapter, slide: slides.length, of: entries.length });
      }
      slideCount += slides.length;
      timing.slidesMs += performance.now() - t0;
      if (!slides.length) {
        log(`${source.chapter}: nenhum slide selecionado — capítulo ignorado`);
        continue;
      }
      converted.push({ file, slides });
      log(`${source.chapter}: ${slides.length} slides convertidos em ${Math.round(performance.now() - t0)} ms`);
    }
    if (!converted.length) throw new Error('nenhum capítulo importado (verifique sources/only)');

    // --- rascunho do projeto ----------------------------------------------------------
    const params = options.profile.params;
    const chapters: Chapter[] = [];
    const sections: SectionFile[] = [];
    for (const conv of converted) {
      const built = buildChapter(conv, params);
      chapters.push(built.chapter);
      sections.push(...built.files);
    }
    const first = chapters.find((c) => c.kind === 'launcher') ?? chapters[0];
    const firstPres = converted[0]?.file.pkg.presentation;
    const project: Project = {
      format: FORMAT_ID,
      id: options.projectId,
      title: options.title,
      locale: 'pt-BR',
      stage: {
        w: Math.round((firstPres?.slideSize.cx ?? 12192000) / 12700),
        h: Math.round((firstPres?.slideSize.cy ?? 6858000) / 12700),
      },
      start: first?.start ?? '',
      chapters,
      variables: [],
      tables: [],
      tracks: [],
      characters: [],
      fonts: { substitutions: {} },
      player: { ...DEFAULT_PLAYER_SETTINGS, kiosk: converted.every((c) => c.file.pkg.presentation.kiosk) },
      // Registro VIVO durante os passos (eles veem assets novos); vira cópia podada no fim.
      assets: ctx.assets.entries(),
      import: {
        profile: options.profile.id,
        importerVersion: IMPORTER_VERSION,
        sources: converted.map((c) => ({
          chapter: c.file.chapter,
          file: c.file.pkg.fileName,
          bytes: c.file.pkg.bytes,
        })),
      },
      contentVersion: 1,
    };
    const draft: ProjectDraft = { project, sections };

    // --- 3. passos agendados (na ordem; um passo pode agendar outro) -------------------------
    for (let i = 0; i < ctx.deferred.length; i++) {
      const step = ctx.deferred[i] as { label: string; pass: ProjectPass };
      step.pass(draft, ctx);
    }
    // --- 4. lógica do projeto (T05): perfil, zonas de música + faixas, tabelas .lab --------------
    const logicInput: LogicPassInput = { files: converted.map((c) => c.file) };
    const tData = performance.now();
    if (dataDir) {
      throwIfAborted(signal);
      const prepared = await dataFilesFrom(dataDir, digest, signal);
      known = prepared.known;
      dataStats = prepared.stats;
      logicInput.data = prepared.files;
    }
    const tLogic = performance.now();
    timing.dataMs = tLogic - tData;
    const logic = runLogicProjectPasses(draft, ctx, logicInput);
    if (logic.music.slidesWithBgm || logic.music.tracks)
      log(
        `música: bgm em ${logic.music.slidesWithBgm} slides, ${logic.music.tracks} faixas, ${logic.music.missingTracks.length} ausentes`,
      );
    // mídia registrada no passo síncrono (músicas, imagens de `Data/`) → sink, por releitura, com contrapressão
    await assets.flush();
    known = undefined;
    const tFinish = performance.now();
    timing.logicMs = tFinish - tLogic;
    declareModules(draft);
    declareFonts(draft, ctx);
    // --- 5. limpeza e patches ----------------------------------------------------------------
    const dropped = options.keepDrafts || options.only ? 0 : dropUnreachableDrafts(draft, ctx);
    if (dropped) log(`rascunhos ocultos inalcançáveis removidos: ${dropped}`);
    let patchResults: PatchResult[] = [];
    let unmarked: ReadonlySet<ObjectId> = new Set();
    if (options.patches?.length) {
      const sourceHashOf = (t: PatchTarget): string | undefined => {
        switch (t.kind) {
          case 'slide':
            return sourceHashes.get(`slide:${t.id}`);
          case 'object':
            return sourceHashes.get(`object:${t.id}`);
          case 'table':
            return logic.tableHashes[t.id];
          case 'project':
            // O projeto sempre existe e não tem XML de origem: hash fixo por projeto.
            return stableHash({ project: options.projectId });
        }
      };
      // I01: o patch do editor traz o hash do objeto COM papel de fala (o carregado); ver role-patches.ts
      const guard = guardRolePatches(draft, options.patches, ctx);
      patchResults = applyPatches(draft, guard.files, sourceHashOf, ctx, { tables: logic.tables });
      unmarked = guard.unmarked(draft, patchResults);
    }
    // --- 5b. papéis de fala (F5, I01): depois dos patches (eles testam o JSON convertido, sem `role`);
    // o que o editor desmarcou fica sem papel
    const roles = markTextRoles(draft, ctx, { exclude: unmarked });
    if (roles.dialogue || roles.speaker || roles.unmarked)
      log(
        `papéis de fala: ${roles.dialogue} caixa(s) e ${roles.speaker} nome(s) (${roles.similar.dialogue + roles.similar.speaker} pelo semelhante, ${roles.carried.dialogue + roles.carried.speaker} pela continuação)${roles.ambiguous ? `, ${roles.ambiguous} ambígua(s)` : ''}${roles.unmarked ? `, ${roles.unmarked} desmarcada(s) no editor (ficam sem papel)` : ''}`,
      );
    draft.project.assets = structuredClone(ctx.assets.entries());
    const pruned = pruneAssets(draft, logic.tables);
    if (pruned) log(`assets sem uso removidos do projeto: ${pruned}`);

    // --- integridade ANTES do relatório: os AVISOS (ex. referências pendentes com `only`)
    // entram nele; os ERROS barram a gravação mais abaixo. ------------------------------------
    const finalSections = draft.sections;
    // Com `only`, capítulos das fontes que ficaram de fora também são referências pendentes
    // esperadas (ex. o launcher chama `startChapter ep1`): aviso, como os slides não importados.
    const imported = new Set(converted.map((c) => c.file.chapter));
    const leftOut = new Set(options.only ? coreSources.map((s) => s.chapter).filter((c) => !imported.has(c)) : []);
    const integrity = checkProjectIntegrity(draft.project, finalSections, {
      danglingSeverity: options.only ? 'warning' : 'error',
    }).map((i) =>
      i.severity === 'error' && leftOut.has(/^capítulo inexistente: (.+)$/.exec(i.message)?.[1] ?? '')
        ? { ...i, severity: 'warning' as const }
        : i,
    );
    reportIntegrityWarnings(integrity, ctx, finalSections, !!options.only);

    // --- relatório ------------------------------------------------------------------------
    const chapterStats: ChapterImportStats[] = draft.project.chapters.map((c) => {
      const conv = converted.find((x) => x.file.chapter === c.id);
      const slides = finalSections.filter((f) => f.chapter === c.id).flatMap((f) => f.slides);
      const warned = new Set(ctx.warnings.list.filter((w) => w.chapter === c.id && w.slideId).map((w) => w.slideId));
      let objects = 0;
      for (const s of slides) forEachObject(s.objects, () => objects++);
      return {
        id: c.id,
        file: conv?.file.pkg.fileName ?? '',
        slides: slides.length,
        hidden: slides.filter((s) => s.hidden).length,
        objects,
        effects: slides.reduce((n, s) => n + countEffects(s), 0),
        warnings: ctx.warnings.list.filter((w) => w.chapter === c.id).length,
        slidesWithoutWarnings: slides.filter((s) => !warned.has(s.id)).length,
      };
    });
    const sourceStats = converted.map((c) => {
      const stats = chapterStats.find((s) => s.id === c.file.chapter);
      let mediaBytes = 0;
      for (const a of Object.values(draft.project.assets))
        if (a.origin.some((o) => o.file === c.file.pkg.fileName)) mediaBytes += a.bytes;
      return {
        chapter: c.file.chapter,
        file: c.file.pkg.fileName,
        bytes: c.file.pkg.bytes,
        slides: stats?.slides ?? 0,
        hidden: stats?.hidden ?? 0,
        mediaBytes,
      };
    });
    const vba = converted.flatMap((c) => (c.file.vba ? vbaExportFiles(c.file.chapter, c.file.vba) : []));
    const sourceBytes = converted.reduce((n, c) => n + c.file.pkg.bytes, 0);
    const extra: ReportExtra = {
      sources: sourceStats,
      chapters: chapterStats,
      durationMs: Math.round(performance.now() - started),
      // Peso do projeto FINAL (assets podados), não de tudo o que passou pelo registro.
      weight: weightOfAssets(draft.project.assets, sourceBytes),
    };
    if (vba.length) extra.vba = vba.map((v) => v.entry);
    if (patchResults.length) extra.patches = patchResults;
    const report = buildReport(ctx, extra);

    const result: ImportResult = { project: draft.project, sections: finalSections, report };
    const data: Record<string, JsonValue> = {};
    for (const t of draft.project.tables) {
      const content = logic.tables[t.id];
      if (content !== undefined) data[t.file] = content;
    }
    if (Object.keys(data).length) result.data = data;
    if (vba.length)
      result.vba = vba.map((v) => ({ chapter: v.entry.chapter, module: v.entry.module, file: v.path, code: v.text }));
    // tudo o que o sink recebeu foi confirmado pelo escritor antes de entregar o resultado
    await assets.flush();
    timing.finishMs = performance.now() - tFinish;
    const round = (n: number): number => Math.round(n);
    result.stats = {
      media: {
        ...assets.stats,
        digests: { ...assets.stats.digests },
        digestMs: round(assets.stats.digestMs),
        waitMs: round(assets.stats.waitMs),
      },
      ...(dataStats ? { data: dataStats } : {}),
      digest: digest.kind,
      slides: slideCount,
      timing: {
        ...timing,
        readMs: round(timing.readMs),
        slidesMs: round(timing.slidesMs),
        dataMs: round(timing.dataMs),
        logicMs: round(timing.logicMs),
        finishMs: round(timing.finishMs),
      },
    };

    // --- 6. validação -----------------------------------------------------------------------
    const issues: Issue[] = [];
    // a guarda do que se valida depois dos patches: F6 = `ENGINE_ACCEPT`, F5 recusada (`IMPORT_GUARD`)
    const pv = validateProject(draft.project, IMPORT_GUARD);
    if (!pv.ok) issues.push(...pv.errors);
    for (const f of finalSections) {
      const sv = validateSectionFile(f, IMPORT_GUARD);
      if (!sv.ok) issues.push(...sv.errors.map((i) => ({ ...i, path: `${f.chapter}/${f.section}${i.path.slice(1)}` })));
    }
    issues.push(...integrity.filter((i) => i.severity === 'error'));
    if (issues.length) throw new ImportValidationError(issues, result);
    return result;
  } finally {
    for (const p of packages) await p.close();
  }
}

// ---------------------------------------------------------------------------
// Arquivos do projeto (o que se grava além dos assets) — um só lugar para Node e Worker
// ---------------------------------------------------------------------------

/** Um arquivo de texto da pasta do projeto (caminho relativo, com `/`). */
export interface ProjectTextFile {
  path: string;
  text: string;
}

/**
 * Os arquivos GERADOS da pasta do projeto, na ordem em que a entrada Node grava: `project.json`, seções, tabelas
 * (`data/*.json`), `import/report.{json,html}`, `import/vba/**`. Os assets (`assets/<id>.<ext>`) vêm do sink.
 */
export function projectFiles(result: ImportResult): ProjectTextFile[] {
  const out: ProjectTextFile[] = [{ path: 'project.json', text: serializeDocument(result.project) }];
  const declared = new Map<string, string>();
  for (const c of result.project.chapters) for (const s of c.sections) declared.set(`${c.id}/${s.id}`, s.file);
  for (const f of result.sections) {
    const file = declared.get(`${f.chapter}/${f.section}`) ?? `chapters/${f.chapter}/${f.section}.json`;
    out.push({ path: file, text: serializeDocument(f) });
  }
  for (const [file, data] of Object.entries(result.data ?? {})) out.push({ path: file, text: serializeDocument(data) });
  out.push({ path: 'import/report.json', text: serializeDocument(result.report) });
  out.push({ path: 'import/report.html', text: renderReportHtml(result.report) });
  for (const v of result.vba ?? []) out.push({ path: v.file, text: v.code.replace(/\r\n?/g, '\n') });
  return out;
}
