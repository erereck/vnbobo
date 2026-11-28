/**
 * IMPORTER-LOGIC (T05) sobre os JOGOS REAIS (só na máquina do Erick: catálogo privado em
 * `local/games.json`; pulado se não existir). Originais abertos SOMENTE LEITURA.
 *
 * Mede os critérios de pronto da T05 (PLANO_F0) com a lógica da T05 isolada: os slides são
 * montados por um conversor MÍNIMO deste teste (nome, caixa, texto, grupos — o suficiente
 * para as regras), sem depender do IMPORTER-CORE. Números de referência:
 * `local/analise/relatorios/census_tabelas.md` (tabelas `actions`, `macros`) e
 * `import_feasibility.md` §4.2.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  EMU_PER_PT,
  checkProjectIntegrity,
  emptyProject,
  forEachAction,
  forEachObject,
  isNavigationAction,
  worldBounds,
  slideId as makeSlideId,
  objectId as makeObjectId,
  validateImportReport,
  validatePatchFile,
  validateSlide,
  type Action,
  type ChapterId,
  type JsonObject,
  type MacroRuleProfile,
  type PatchFile,
  type PatchTarget,
  type Rect,
  type SceneObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  NS,
  ZipReader,
  applyPatches,
  applyShapeRules,
  attr,
  attrNum,
  buildReport,
  child,
  children,
  convertHyperlink,
  elementsResolved,
  fileByteSource,
  listProcedures,
  macroSummary,
  objectPlainText,
  parseXml,
  path,
  readVbaProject,
  relsPartOf,
  resolvePartTarget,
  runLogicProjectPasses,
  slideShapes,
  txBodyText,
  vbaStringLiterals,
  xmlHash,
  type DataFiles,
  type FileContext,
  type ImportContext,
  type LogicPassResult,
  type OoxmlPackage,
  type ProjectDraft,
  type Relationship,
  type SlideContext,
  type SlideEntry,
  type VbaProject,
  type XElement,
} from '../src/index.ts';
import { loadProfile } from './fixtures/profiles/index.ts';
import { defaultTheme, fakeImportContext } from './support/context.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const CATALOG = join(ROOT, 'local/games.json');
/** Pasta do catálogo: o perfil de um jogo é um caminho relativo a ela (`profiles/<jogo>.json` — PLANO_F7 L1). */
const catalogDir = join(ROOT, 'local');

interface CatalogSource {
  chapter: ChapterId;
  file: string;
  renders: string;
}
interface CatalogGame {
  title: string;
  profile: string;
  dataDir?: string;
  sources: CatalogSource[];
}
const catalog: Record<string, CatalogGame> = existsSync(CATALOG)
  ? (Object.fromEntries(
      Object.entries(JSON.parse(readFileSync(CATALOG, 'utf8')) as Record<string, unknown>).filter(
        ([, g]) => typeof g === 'object' && g !== null && 'sources' in g,
      ),
    ) as Record<string, CatalogGame>)
  : {};
const HAS_ORIGINALS =
  Object.keys(catalog).length > 0 && Object.values(catalog).every((g) => g.sources.every((s) => existsSync(s.file)));

// ---------------------------------------------------------------------------
// Pacote somente leitura sobre o ZIP (sem o IMPORTER-CORE)
// ---------------------------------------------------------------------------

async function openReadOnly(file: string): Promise<{ pkg: OoxmlPackage; zip: ZipReader }> {
  const zip = await ZipReader.open(await fileByteSource(file));
  const relsOf = async (part: string): Promise<Map<string, Relationship>> => {
    const m = new Map<string, Relationship>();
    const rp = relsPartOf(part);
    if (!zip.has(rp)) return m;
    for (const r of children(parseXml(await zip.read(rp)), NS.pkgRels, 'Relationship')) {
      const external = attr(r, 'TargetMode') === 'External';
      const typeUri = attr(r, 'Type') ?? '';
      const target = attr(r, 'Target') ?? '';
      m.set(attr(r, 'Id') ?? '', {
        id: attr(r, 'Id') ?? '',
        typeUri,
        type: typeUri.split('/').pop() ?? '',
        target: external ? target : resolvePartTarget(part, target),
        external,
      });
    }
    return m;
  };
  const pres = parseXml(await zip.read('ppt/presentation.xml'));
  const prels = await relsOf('ppt/presentation.xml');
  const slides: SlideEntry[] = children(child(pres, NS.p, 'sldIdLst'), NS.p, 'sldId').map((e, i) => ({
    index: i + 1,
    sldId: Number(attr(e, 'id')),
    part: prels.get(attr(e, 'id', NS.r) ?? '')?.target ?? '',
    hidden: false,
  }));
  const pkg: OoxmlPackage = {
    fileName: file.split(/[\\/]/).pop() ?? file,
    bytes: 0,
    presentation: {
      slideSize: { cx: 12192000, cy: 6858000 },
      slides,
      sections: [],
      kiosk: true,
      loop: true,
      masterParts: [],
      embeddedFonts: [],
    },
    has: (p) => zip.has(p),
    listParts: () => zip.entries().map((e) => e.name),
    read: (p) => zip.read(p),
    xml: async (p) => parseXml(await zip.read(p)),
    rels: relsOf,
    contentType: () => undefined,
    close: () => zip.close(),
  };
  return { pkg, zip };
}

const DUMMY = parseXml(`<p:sldLayout xmlns:p="${NS.p}"/>`);

// ---------------------------------------------------------------------------
// Conversor MÍNIMO de shapes (só o que as regras de lógica leem)
// ---------------------------------------------------------------------------

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
function xfrmOf(el: XElement): { box: Box; ch?: Box } {
  const props =
    el.local === 'grpSp' ? child(el, NS.p, 'grpSpPr') : el.local === 'graphicFrame' ? el : child(el, NS.p, 'spPr');
  const x = el.local === 'graphicFrame' ? child(props, NS.p, 'xfrm') : child(props, NS.a, 'xfrm');
  const off = child(x, NS.a, 'off');
  const ext = child(x, NS.a, 'ext');
  const chOff = child(x, NS.a, 'chOff');
  const chExt = child(x, NS.a, 'chExt');
  const box = {
    x: attrNum(off, 'x', 0) ?? 0,
    y: attrNum(off, 'y', 0) ?? 0,
    w: attrNum(ext, 'cx', 0) ?? 0,
    h: attrNum(ext, 'cy', 0) ?? 0,
  };
  return chOff && chExt
    ? {
        box,
        ch: {
          x: attrNum(chOff, 'x', 0) ?? 0,
          y: attrNum(chOff, 'y', 0) ?? 0,
          w: attrNum(chExt, 'cx', 0) ?? 0,
          h: attrNum(chExt, 'cy', 0) ?? 0,
        },
      }
    : { box };
}

function miniObjects(
  container: XElement,
  sctx: SlideContext,
  links: Map<number, { click?: Action[]; hover?: Action[] }>,
  parent?: { box: Box; ch: Box },
): SceneObject[] {
  const out: SceneObject[] = [];
  for (const el of elementsResolved(container)) {
    if (el.uri !== NS.p || !['sp', 'pic', 'cxnSp', 'grpSp', 'graphicFrame'].includes(el.local)) continue;
    const nv = el.children.find((c): c is XElement => c.kind === 'element' && c.local.startsWith('nv'));
    const cNvPr = child(nv, NS.p, 'cNvPr');
    const shapeId = Number(attr(cNvPr, 'id'));
    const { box, ch } = xfrmOf(el);
    let b = box;
    if (parent) {
      const sx = parent.ch.w ? parent.box.w / parent.ch.w : 1;
      const sy = parent.ch.h ? parent.box.h / parent.ch.h : 1;
      b = { x: (box.x - parent.ch.x) * sx, y: (box.y - parent.ch.y) * sy, w: box.w * sx, h: box.h * sy };
    }
    const base = {
      id: sctx.objectId(shapeId),
      name: attr(cNvPr, 'name') ?? '',
      x: b.x / EMU_PER_PT,
      y: b.y / EMU_PER_PT,
      w: b.w / EMU_PER_PT,
      h: b.h / EMU_PER_PT,
      ...(attr(cNvPr, 'hidden') === '1' ? { hidden: true } : {}),
      origin: { shapeId, name: attr(cNvPr, 'name') ?? '' },
    };
    const l = links.get(shapeId);
    const on =
      l && (l.click || l.hover)
        ? { on: { ...(l.click ? { click: l.click } : {}), ...(l.hover ? { hover: l.hover } : {}) } }
        : {};
    if (el.local === 'grpSp') {
      out.push({ ...base, ...on, kind: 'group', children: miniObjects(el, sctx, links, { box, ch: ch ?? box }) });
      continue;
    }
    const txt = txBodyText(child(el, NS.p, 'txBody'));
    out.push({
      ...base,
      ...on,
      kind: 'shape',
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      ...(child(el, NS.p, 'txBody')
        ? {
            text: {
              insets: { l: 0, t: 0, r: 0, b: 0 },
              anchor: 't' as const,
              wrap: true,
              autofit: 'none' as const,
              paragraphs: txt
                .split('\n')
                .map((t) => ({ runs: [{ text: t, font: 'Arial', size: 18, color: '#000000' }] })),
            },
          }
        : {}),
    } as SceneObject);
  }
  return out;
}

/**
 * Avanço do slide pela transição (`advTm` = avança sozinho; `advClick="0"` = sem clique) — o que o passo dos
 * labirintos (G8) lê para achar a ENTRADA da rede (a prévia que avança sozinha para a 1ª sala). Sem a timeline.
 */
function miniAdvance(xml: XElement): Slide['advance'] {
  const tr = elementsResolved(xml).find((e) => e.uri === NS.p && e.local === 'transition');
  const tm = attrNum(tr, 'advTm', 0);
  return { onClick: false, ...(tr && attr(tr, 'advTm') !== undefined && tm !== undefined ? { afterMs: tm } : {}) };
}

// ---------------------------------------------------------------------------
// Importação da lógica de um jogo inteiro
// ---------------------------------------------------------------------------

interface ChapterStats {
  clickMacros: number;
  hoverMacros: number;
  unknown: number;
  resolved: number;
  missing: number;
  passarDlg: number;
  passarDlgAdvance: number;
  slidesWithDlg: number;
  slidesWithDlgTap: number;
  /** Slides com fala VISÍVEL (Dialogue/DF/OF no SUB, Caixa no Salve) e quantos viraram tocar-em-qualquer-lugar. */
  speechSlides: number;
  speechTap: number;
  vbaModules: number;
}

interface GameRun {
  ctx: ImportContext;
  draft: ProjectDraft;
  stats: Record<ChapterId, ChapterStats>;
  vba: Record<ChapterId, VbaProject | null>;
  patchStatus: string[];
  /**
   * Patches SÓ DE LAYOUT (caixa/fonte de texto — os `g7-acabamento` da G7, W4/W5) ou de APARÊNCIA (preenchimento e
   * visibilidade — o estado sujo salvo nos arquivos: as cirurgias da G6, os retratos/barras das batalhas e a explosão
   * do Heli da G8, W6): testam a geometria/pintura do importador COMPLETO (medida do texto, regras de forma,
   * preenchimentos), que o conversor mínimo deste teste não reproduz; são conferidos no `integration-real`
   * (`importProject` real). Os outros (DECISOES #10, G5, cartões) têm de aplicar AQUI.
   */
  layoutPatches: Set<string>;
  /** (G8) Labirintos estruturados pelo passo de projeto (`params.mazes`). */
  mazes: LogicPassResult['mazes'];
  /** Slides de fala sem tocar-em-qualquer-lugar (deve ficar vazio). */
  speechWithoutTap: string[];
  /** Shapes REMOVIDOS por regra que estavam visíveis na tela com texto (deve ficar vazio). */
  removedVisibleText: string[];
  /** Conteúdo das tabelas (`data/<id>.json`) depois dos patches. */
  tables: Record<string, unknown>;
  ms: number;
}

function localDataFiles(dir: string): DataFiles {
  const rootDir = resolve(dir);
  const list = readdirSync(rootDir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(rootDir, join(d.parentPath, d.name)).replace(/\\/g, '/'));
  return { list: () => list, read: (p) => new Uint8Array(readFileSync(join(rootDir, p))) };
}

async function runGame(id: string, game: CatalogGame): Promise<GameRun> {
  const t0 = performance.now();
  const profile: MacroRuleProfile = loadProfile(game.profile, catalogDir);
  const ctx = fakeImportContext({ profile, projectId: id });
  const stats: Record<ChapterId, ChapterStats> = {};
  const vbaByChapter: Record<ChapterId, VbaProject | null> = {};
  const sections: SectionFile[] = [];
  const files: FileContext[] = [];
  const hashes = new Map<string, string>();
  const speechWithoutTap: string[] = [];
  const speechIds: { st: ChapterStats; sid: string; index: number }[] = [];
  const removedVisibleText: string[] = [];

  for (const src of game.sources) {
    const { pkg } = await openReadOnly(src.file);
    const vba = pkg.has('ppt/vbaProject.bin') ? readVbaProject(await pkg.read('ppt/vbaProject.bin')) : null;
    vbaByChapter[src.chapter] = vba;
    const entries = pkg.presentation.slides;
    const file: FileContext = {
      ctx,
      chapter: src.chapter,
      source: { chapter: src.chapter, file: pkg.fileName },
      pkg,
      theme: defaultTheme(),
      slides: entries,
      slideIdByIndex: (n) => {
        const e = entries[n - 1];
        return e ? makeSlideId(src.chapter, e.sldId) : null;
      },
      slideIdByPart: (part) => {
        const e = entries.find((x) => x.part === part);
        return e ? makeSlideId(src.chapter, e.sldId) : null;
      },
      vba,
      vbaProcedures: vba ? listProcedures(vba) : new Set(),
    };
    files.push(file);
    const st: ChapterStats = {
      clickMacros: 0,
      hoverMacros: 0,
      unknown: 0,
      resolved: 0,
      missing: 0,
      passarDlg: 0,
      passarDlgAdvance: 0,
      slidesWithDlg: 0,
      slidesWithDlgTap: 0,
      speechSlides: 0,
      speechTap: 0,
      vbaModules: vba?.modules.length ?? 0,
    };
    stats[src.chapter] = st;
    const slides: Slide[] = [];
    for (const entry of entries) {
      const xml = await pkg.xml(entry.part);
      const sid = makeSlideId(src.chapter, entry.sldId);
      const sctx: SlideContext = {
        file,
        entry,
        slideId: sid,
        xml,
        rels: await pkg.rels(entry.part),
        layout: { part: 'ppt/slideLayouts/slideLayout1.xml', xml: DUMMY, rels: new Map() },
        master: { part: 'ppt/slideMasters/slideMaster1.xml', xml: DUMMY, rels: new Map() },
        theme: file.theme,
        objectId: (n) => makeObjectId(sid, n),
        warn: (code, message, where = {}) =>
          ctx.warnings.add(code, message, { chapter: src.chapter, slideId: sid, ...where }),
      };
      hashes.set(`slide:${sid}`, xmlHash(xml));
      const links = new Map<number, { click?: Action[]; hover?: Action[] }>();
      let hasDlg = false;
      for (const s of slideShapes(sctx)) {
        hashes.set(`object:${s.info.objectId}`, xmlHash(s.el));
        const sc = { slide: sctx, ancestors: s.ancestors };
        const entryLinks: { click?: Action[]; hover?: Action[] } = {};
        for (const trigger of ['click', 'hover'] as const) {
          const h = trigger === 'click' ? s.hlinkClick : s.hlinkHover;
          if (!h) continue;
          const isMacro = /^ppaction:\/\/macro/i.test(attr(h, 'action') ?? '');
          const before = ctx.macros.list().reduce((n, m) => n + m.count, 0);
          const a = convertHyperlink(h, trigger, s.info, sc);
          if (a) entryLinks[trigger] = a;
          if (!isMacro) continue;
          const after = ctx.macros.list();
          expect(after.reduce((n, m) => n + m.count, 0)).toBe(before + 1);
          if (trigger === 'click') st.clickMacros++;
          else st.hoverMacros++;
          if (/name=PassarDlg$/.test(attr(h, 'action') ?? '')) {
            st.passarDlg++;
            hasDlg = true;
          }
        }
        if (entryLinks.click || entryLinks.hover) links.set(s.info.shapeId, entryLinks);
      }
      const slide: Slide = {
        id: sid,
        origin: { file: pkg.fileName, index: entry.index, sldId: entry.sldId },
        hidden: attr(xml, 'show') === '0',
        background: { type: 'none' },
        objects: miniObjects(path(xml, [NS.p, 'cSld'], [NS.p, 'spTree']) as XElement, sctx, links),
        advance: miniAdvance(xml),
      };
      const out = applyShapeRules(slide, profile.shapes, sctx);
      // Fala visível → tocar em qualquer lugar; nada visível com texto pode sumir por regra `remove`.
      const kept = new Set<string>();
      forEachObject(out.objects, (o) => kept.add(o.id));
      let speech = false;
      forEachObject(slide.objects, (o, anc) => {
        const text = objectPlainText(o).trim();
        const visible = !o.hidden && anc.every((a) => !a.hidden);
        if (!visible || !text) return;
        if (SPEECH_RE.test(o.name)) speech = true;
        const b = worldBounds([...anc, o]);
        const onStage = b.w > 1 && b.h > 1 && b.x < 960 && b.y < 540 && b.x + b.w > 0 && b.y + b.h > 0;
        if (!kept.has(o.id) && onStage) removedVisibleText.push(`${sid} (${entry.index}) ${o.name}`);
      });
      if (speech) {
        st.speechSlides++;
        speechIds.push({ st, sid, index: entry.index });
      }
      if (hasDlg) {
        st.slidesWithDlg++;
        if (out.advance.tapAnywhere) st.slidesWithDlgTap++;
        forEachObject(out.objects, (o) => {
          if (o.tags?.includes('advance-button') && o.origin?.shapeId !== undefined) {
            const x = slideShapes(sctx).find((s) => s.info.shapeId === o.origin?.shapeId);
            if (/name=PassarDlg$/.test(attr(x?.hlinkClick, 'action') ?? '')) st.passarDlgAdvance++;
          }
        });
      }
      slides.push(out);
    }
    sections.push({ format: 'novelo/1', chapter: src.chapter, section: 'main', slides });
  }

  // Rascunho do projeto (um capítulo por arquivo, uma seção por capítulo).
  const first = sections[0]?.slides.find((s) => !s.hidden) ?? sections[0]?.slides[0];
  const project = emptyProject(id, game.title, game.sources[0]?.chapter ?? 'x', first?.id ?? '');
  project.chapters = sections.map((s) => ({
    id: s.chapter,
    title: s.chapter,
    start: (s.slides.find((x) => !x.hidden) ?? s.slides[0])?.id ?? '',
    sections: [
      {
        id: 'main',
        title: 'main',
        file: `chapters/${s.chapter}/main.json`,
        slides: s.slides.map((x) => x.id),
        hidden: s.slides.filter((x) => x.hidden).map((x) => x.id),
      },
    ],
  }));
  const draft: ProjectDraft = { project, sections };
  for (const d of ctx.deferred) d.pass(draft, ctx);
  const logic = runLogicProjectPasses(draft, ctx, {
    files,
    ...(game.dataDir && existsSync(game.dataDir) ? { data: localDataFiles(game.dataDir) } : {}),
  });

  // Patches da DECISOES #10 (privados, em local/projects/<id>/patches).
  const patchDir = join(ROOT, 'local/projects', id, 'patches');
  const patchFiles: PatchFile[] = existsSync(patchDir)
    ? readdirSync(patchDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => JSON.parse(readFileSync(join(patchDir, f), 'utf8')) as PatchFile)
    : [];
  for (const pf of patchFiles) expect(validatePatchFile(pf).ok).toBe(true);
  const sourceHashOf = (t: PatchTarget): string | undefined =>
    t.kind === 'table' ? logic.tableHashes[t.id] : t.kind === 'project' ? undefined : hashes.get(`${t.kind}:${t.id}`);
  const patchResults = applyPatches(draft, patchFiles, sourceHashOf, ctx, { tables: logic.tables });
  // Fala → tocar em qualquer lugar, no projeto FINAL (depois dos patches da DECISOES #10, ex. a seta do 104).
  const finalById = new Map(draft.sections.flatMap((x) => x.slides).map((x) => [x.id, x]));
  for (const { st, sid, index } of speechIds) {
    if (finalById.get(sid)?.advance.tapAnywhere) st.speechTap++;
    else speechWithoutTap.push(`${sid} (${index})`);
  }

  for (const f of files) await f.pkg.close();
  return {
    ctx,
    draft,
    stats,
    vba: vbaByChapter,
    patchStatus: patchResults.map((r) => `${r.id}:${r.status}`),
    layoutPatches: new Set(
      patchFiles
        .flatMap((pf) => pf.patches)
        .filter((p) =>
          p.ops.every(
            (o) =>
              /^\/(x|y|w|h|hidden)$/.test(o.path) ||
              /^\/fill(\/|$)/.test(o.path) ||
              // W7 (arquiteto de plantão): caixa de texto — autoajuste, margens e espaçamento das 249 caixas Desc das
              // cartas (`w7-cartas-desc.json`); o conversor mínimo não reproduz a caixa, o `integration-real` confere
              /^\/text\/(autofit|lineSpaceReduction|fontScale|insets(\/[tblr])?)$/.test(o.path) ||
              (o.op === 'test' && o.path === '/name') ||
              (/^\/text\/paragraphs\/\d+\/runs\/\d+\/(text|size)$/.test(o.path) &&
                (o.op === 'test' || o.path.endsWith('/size'))),
          ),
        )
        .map((p) => p.id),
    ),
    mazes: logic.mazes,
    speechWithoutTap,
    removedVisibleText,
    tables: logic.tables,
    ms: performance.now() - t0,
  };
}

const runs = new Map<string, GameRun>();
async function run(id: string): Promise<GameRun> {
  let r = runs.get(id);
  if (!r) {
    r = await runGame(id, catalog[id] as CatalogGame);
    runs.set(id, r);
  }
  return r;
}

/** Shapes de FALA (o texto do diálogo): SUB `Dialogue` e o par `DF`/`OF` do arco 771–858 do ep1; Salve `Caixa`. */
const SPEECH_RE = /^(Dialogue|DF|OF|Caixa)$/;
/** Slides do SUB com fala visível (medido no XML original: ep1 519 + ep2 642 + ep3 154). */
const SPEECH_SLIDES_SUB = 1315;

const pctOf = (a: number, b: number): number => (b ? Math.round((1000 * a) / b) / 10 : 100);

// ---------------------------------------------------------------------------

describe.skipIf(!HAS_ORIGINALS)('T05 nos originais (somente leitura)', () => {
  const TIMEOUT = 600_000;

  it(
    'SUB TESTE(): 100% das macros classificadas, (a) resolvida ≥ censo, links mortos, avanço de fala, música, dados, patches',
    async () => {
      const r = await run('subteste');
      const macros = macroSummary(r.ctx.macros.list());
      const byCh = Object.fromEntries(macros.map((m) => [m.chapter, m]));
      const missingByCh: Record<string, number> = {};
      for (const w of r.ctx.warnings.list)
        if (w.code === 'action.macroMissing') missingByCh[w.chapter ?? ''] = (missingByCh[w.chapter ?? ''] ?? 0) + 1;
      const table = Object.entries(r.stats).map(([ch, s]) => ({
        ch,
        click: s.clickMacros,
        hover: s.hoverMacros,
        total: byCh[ch]?.total,
        resolvidas: byCh[ch]?.resolved,
        pct: pctOf(byCh[ch]?.resolved ?? 0, byCh[ch]?.total ?? 0),
        pendentes: byCh[ch]?.pending,
        inexistentes: byCh[ch]?.missing,
        porCategoria: JSON.stringify(byCh[ch]?.byCategory),
        passarDlg: s.passarDlg,
        dlgAvanco: s.passarDlgAdvance,
        slidesDlg: `${s.slidesWithDlgTap}/${s.slidesWithDlg}`,
        vbaMods: s.vbaModules,
      }));
      console.info(`[T05] subteste (${Math.round(r.ms)} ms)\n${JSON.stringify(table, null, 1)}`);

      // Censo (tabela actions): CLICK shape macro 10 / 1723 / 1651 / 492; HOVER 56 / 16.
      expect(Object.values(r.stats).map((s) => s.clickMacros)).toEqual([10, 1723, 1651, 492]);
      expect(Object.values(r.stats).map((s) => s.hoverMacros)).toEqual([0, 56, 16, 0]);
      // 100% classificados: nenhuma macro sem regra (categoria unknown).
      expect(r.ctx.macros.list().filter((m) => m.category === 'unknown')).toEqual([]);
      expect(r.ctx.warnings.list.filter((w) => w.code === 'action.macroUnresolved')).toEqual([]);
      // Categoria (a) da viabilidade resolvida (cliques + hovers).
      expect(pctOf(byCh['ep1']?.resolved ?? 0, byCh['ep1']?.total ?? 1)).toBeGreaterThanOrEqual(84.0);
      expect(pctOf(byCh['ep2']?.resolved ?? 0, byCh['ep2']?.total ?? 1)).toBeGreaterThanOrEqual(93.5);
      expect(pctOf(byCh['ep3']?.resolved ?? 0, byCh['ep3']?.total ?? 1)).toBeGreaterThanOrEqual(96.3);
      expect(byCh['menu']?.resolved).toBe(byCh['menu']?.total);
      // Links mortos do original: 58 no ep1 (56 hovers Slide2.PassarCarta + 2 VaiPro105), 16 no ep2.
      expect(missingByCh).toEqual({ ep1: 58, ep2: 16 });
      // 2.405 PassarDlg → botões de avanço; todo slide com PassarDlg vira tocar-em-qualquer-lugar.
      const dlg = Object.values(r.stats).reduce((n, s) => n + s.passarDlg, 0);
      const dlgAdv = Object.values(r.stats).reduce((n, s) => n + s.passarDlgAdvance, 0);
      expect(dlg).toBe(2405);
      expect(dlgAdv).toBe(2405);
      for (const s of Object.values(r.stats)) expect(s.slidesWithDlgTap).toBe(s.slidesWithDlg);
      // TODA fala visível (Dialogue/DF/OF) vira tocar-em-qualquer-lugar — inclusive as setas de fala com link NATIVO
      // do prólogo do ep1 e a do Novo Jogo (DECISOES #8, DIRECAO #18).
      const falas = Object.fromEntries(
        Object.entries(r.stats).map(([c, s]) => [c, `${s.speechTap}/${s.speechSlides}`]),
      );
      console.info(`[T05] falas visíveis tocar-em-qualquer-lugar: ${JSON.stringify(falas)}`);
      expect(r.speechWithoutTap).toEqual([]);
      expect(Object.values(r.stats).reduce((n, s) => n + s.speechSlides, 0)).toBe(SPEECH_SLIDES_SUB);
      // Nenhum shape VISÍVEL com texto some por regra (o par DF/OF É a fala do arco 771–858 do ep1).
      expect(r.removedVisibleText).toEqual([]);
      const dfof = r.draft.sections
        .flatMap((s) => s.slides)
        .map((s) => s.objects.filter((o) => o.name === 'DF' || o.name === 'OF').length)
        .filter((n) => n > 0);
      expect([dfof.length, dfof.reduce((a, b) => a + b, 0)]).toEqual([48, 80]); // 37 DF + 43 OF, todos no ep1
      // VBA lido dos 4 arquivos.
      expect(Object.values(r.stats).map((s) => s.vbaModules)).toEqual([5, 17, 18, 18]);

      // Pausa, game over, batalhas (desafios com recompensa + checkpoint), labirinto, minigames.
      const ch = Object.fromEntries(r.draft.project.chapters.map((c) => [c.id, c]));
      expect([ch['ep1']?.pauseSlide, ch['ep2']?.pauseSlide, ch['ep3']?.pauseSlide].every(Boolean)).toBe(true);
      expect(ch['menu']?.kind).toBe('launcher');
      const all = r.draft.sections.flatMap((s) => s.slides);
      const battles = all.filter((s) => s.challenge?.module === 'battle');
      expect(battles).toHaveLength(17); // 13 no ep1 + 4 no ep2
      for (const b of battles) {
        expect(b.challenge?.checkpoint).toBeDefined();
        expect(JSON.stringify(b.challenge?.onWin)).toContain('table(\\"inimigos\\"');
        // Estado da última partida do autor (dano, cartas jogadas) começa oculto, como no CartaCore.PreSetarSld.
        const state = b.objects.filter((o) => /^(AddRem|AddRemIni|SuaCarta|CartaDele)$/.test(o.name));
        expect(state.map((o) => o.hidden)).toEqual([true, true, true, true]);
      }
      // Mensagens e códigos lidos do VBA ($vba/$vbaq) resolveram (nada de placeholder cru nem unsupported).
      expect(r.ctx.warnings.list.filter((w) => /\$vbaq?\(/.test(w.message))).toEqual([]);
      const messages: string[] = [];
      const conds: string[] = [];
      for (const s of all)
        forEachAction(s, (a) => {
          if (a.do === 'message') messages.push(a.text);
          if (a.do === 'if') conds.push(a.cond);
        });
      expect(messages.length).toBeGreaterThan(0);
      expect(messages.filter((m) => !m.trim() || m.includes('$'))).toEqual([]);
      expect(conds.filter((c) => c.includes('$'))).toEqual([]);
      expect(all.filter((s) => s.challenge?.module === 'maze').length).toBeGreaterThan(0);
      expect(all.filter((s) => s.challenge?.module === 'heli')).toHaveLength(1);
      expect(all.filter((s) => s.challenge?.module === 'bird')).toHaveLength(1);

      // Música: bgm explícito nas zonas; todas as faixas declaradas; nenhuma referência pendurada.
      const tracks = new Set(r.draft.project.tracks.map((t) => t.id));
      const withBgm = all.filter((s) => s.bgm).length;
      console.info(
        `[T05] faixas ${tracks.size}; slides com bgm ${withBgm}; silêncio ${all.filter((s) => s.bgm === null).length}`,
      );
      for (const s of all) if (s.bgm) expect(tracks.has(s.bgm.track)).toBe(true);
      // A faixa do game over (nome no perfil, não aqui) existe e toca nos slides de game over.
      const subParams = loadProfile('subteste').params ?? {};
      const gameOverTrack = (subParams['music'] as JsonObject | undefined)?.['gameOverTrack'];
      expect(typeof gameOverTrack).toBe('string');
      expect(tracks.has(gameOverTrack as string)).toBe(true);
      const gameOverSlides = Object.entries(subParams['gameOverSlideByChapter'] as Record<string, number>);
      expect(gameOverSlides).toHaveLength(3);
      for (const [c, n] of gameOverSlides) {
        const go = all.find((s) => s.id.startsWith(`${c}.`) && s.origin?.index === n);
        expect(go?.bgm?.track).toBe(gameOverTrack);
      }
      expect(withBgm).toBeGreaterThan(1500);

      // Dados: tabelas e iniciais de Data/Default.
      expect(r.draft.project.tables.map((t) => t.id)).toEqual(['cartas', 'inimigos', 'loja', 'tipos']);
      expect(r.draft.project.variables.find((v) => v.name === 'Dinheiro')?.initial).toBe(0);
      expect(r.draft.project.variables.find((v) => v.name === 'cards')?.initial).toHaveLength(2);
      // Cartas com imagem (os 3 nomes divergentes por nome aproximado, com aviso — DECISOES #10) e ícones dos tipos.
      const cartas = r.tables['cartas'] as Record<
        string,
        { image?: string; Tipo: string; Desc: string; Poder: number }
      >;
      const tipos = r.tables['tipos'] as Record<string, { image: string }>;
      const semImagem = Object.entries(cartas).filter(([, c]) => !c.image);
      console.info(
        `[T05] cartas ${Object.keys(cartas).length} (sem imagem ${semImagem.length}), tipos ${Object.keys(tipos).length}`,
      );
      expect(Object.keys(cartas)).toHaveLength(66);
      expect(semImagem).toEqual([]);
      for (const c of Object.values(cartas)) expect(r.ctx.assets.get(c.image as string)?.kind).toBe('image');
      for (const c of Object.values(cartas)) expect(tipos[c.Tipo]).toBeDefined();
      expect(r.ctx.warnings.list.filter((w) => w.code === 'image.missing')).toEqual([]);
      // Nada decidido em silêncio (DIRECAO #15): cada imagem por nome aproximado vira `data.imageApprox`.
      const approx = r.ctx.warnings.list.filter((w) => w.code === 'data.imageApprox');
      expect(approx.map((w) => w.data?.['table'])).toEqual(['cartas', 'cartas', 'cartas']);
      expect(approx.every((w) => w.data?.['via'] === 'approx' && /^Cartas\//.test(String(w.data?.['file'])))).toBe(
        true,
      );
      // Descrições corrigidas pelos patches privados (o texto mostra o Poder que vale).
      for (const c of Object.values(cartas)) {
        const m = /poder (\d+)/.exec(c.Desc);
        if (m) expect(Number(m[1])).toBe(c.Poder);
      }
      // DECISOES #18c: o submarino só inicia o Bird no 572; nos outros slides o clique saiu.
      const subs = all.flatMap((s) =>
        s.objects.filter((o) => o.name === 'Sub' && s.id.startsWith('ep2.')).map((o) => ({ s, o })),
      );
      const subClicks = subs.filter(({ o }) => o.on?.click).map(({ s }) => s.origin?.index);
      console.info(`[T05] ep2 "Sub": ${subs.length} objetos, com clique nos slides ${subClicks.join(',')}`);
      expect(subClicks).toEqual([572]);
      // Cada clique tirado pelo perfil vira `action.dropped` (não `cleanup.removed`): ep2 574–577 e 619–623
      // (`dropClick`) e — G8 — os overlays que o módulo controla (abaixo, "módulos").
      const dropped = r.ctx.warnings.list.filter((w) => w.code === 'action.dropped');
      const droppedAt = dropped
        .filter((w) => /dropClick/.test(w.message))
        .map((w) => all.find((s) => s.id === w.slideId)?.origin?.index);
      expect(droppedAt).toEqual([574, 575, 576, 577, 619, 620, 621, 622, 623]);
      expect(dropped.filter((w) => !/dropClick|o módulo controla o objeto/.test(w.message))).toEqual([]);
      // Labirinto de hover do ep3: zona de início do arrasto em 5 slides.
      const zones = all.filter((s) => s.touch?.startZone).map((s) => s.origin?.index);
      expect(zones).toEqual([141, 142, 143, 145, 146]);
      expectHoverGoals(all, 6);
      // Categoria por MACRO (o relatório agrega por macro): PassarSldPC é navegação.
      expect(r.ctx.macros.list().find((m) => m.chapter === 'ep3' && m.macro === 'PassarSldPC')?.category).toBe('nav');
      // Patches da DECISOES #10 aplicados (arquivo privado em local/projects/subteste/patches).
      if (existsSync(join(ROOT, 'local/projects/subteste/patches'))) expect(r.patchStatus.length).toBeGreaterThan(0);
      // (os de layout da G7 são conferidos no `integration-real` — ver `GameRun.layoutPatches`; W5, arquiteto)
      expect(
        r.patchStatus.filter((p) => !p.endsWith(':applied') && !r.layoutPatches.has(p.slice(0, p.lastIndexOf(':')))),
      ).toEqual([]);
      console.info(`[T05] patches: ${r.patchStatus.join(', ')}`);

      // Todo slide é válido; integridade sem erros (salvo mídia: o conversor mínimo não cria MediaObject).
      const invalid = all.flatMap((s) => {
        const v = validateSlide(s);
        return v.ok
          ? []
          : [
              `${s.id}: ${v.errors
                .slice(0, 3)
                .map((e) => e.path + ' ' + e.message)
                .join('; ')}`,
            ];
      });
      expect(invalid.slice(0, 5)).toEqual([]);
      r.draft.project.assets = r.ctx.assets.entries();
      const errors = checkProjectIntegrity(r.draft.project, r.draft.sections).filter(
        (i) => i.severity === 'error' && !/não é mídia/.test(i.message),
      );
      expect(errors).toEqual([]);

      // Relatório válido.
      const report = buildReport(r.ctx, {
        sources: [],
        chapters: [],
        durationMs: r.ms,
        vba: Object.entries(r.vba).flatMap(([c, v]) =>
          v
            ? v.modules.map((m) => ({
                chapter: c,
                module: m.name,
                lines: m.code.split('\n').length,
                file: `import/vba/${c}/${m.name}.bas`,
              }))
            : [],
        ),
      });
      expect(validateImportReport(report).ok).toBe(true);
    },
    TIMEOUT,
  );

  it(
    'SUB TESTE() — módulos (G8): slides de módulo com params válidos, overlays sem navegação própria, casa assombrada no onWin, labirintos estruturados, deck na pausa, textos de cartão sem jargão',
    async () => {
      const r = await run('subteste');
      const all = r.draft.sections.flatMap((s) => s.slides);
      const project = r.draft.project;
      const declared = new Set((project.modules ?? []).map((m) => m.id));
      const at = (ch: string, n: number): Slide | undefined =>
        all.find((s) => s.id.startsWith(`${ch}.`) && s.origin?.index === n);
      const flatObjs = (s: Slide): SceneObject[] => {
        const out: SceneObject[] = [];
        forEachObject(s.objects, (o) => out.push(o));
        return out;
      };

      // Todo slide de módulo cita um módulo DECLARADO; params dos que o módulo exige.
      const moduleSlides = all.filter((s) => (s.module ?? s.challenge)?.module);
      const byModule: Record<string, number> = {};
      for (const s of moduleSlides) {
        const ids = [s.module?.module, s.challenge?.module].filter((x): x is string => !!x);
        for (const id of ids) expect(declared.has(id), `${s.id}: módulo ${id} não declarado`).toBe(true);
        const id = s.module?.module ?? (s.challenge?.module as string);
        byModule[id] = (byModule[id] ?? 0) + 1;
      }
      console.info(
        `[G8] slides de módulo por módulo: ${JSON.stringify(byModule)}; labirintos ${JSON.stringify(r.mazes)}`,
      );
      expect(byModule).toEqual({ deck: 3, battle: 17, heli: 1, maze: 20, bird: 1 });
      const inimigos = r.tables['inimigos'] as Record<string, unknown>;
      for (const s of all.filter((x) => x.challenge?.module === 'battle')) {
        const enemy = s.challenge?.params?.['enemy'];
        expect(typeof enemy === 'string' && enemy in inimigos, `${s.id}: inimigo fora da tabela`).toBe(true);
      }

      // Objetos que o módulo controla (overlays de vitória/morte) SEM ação própria de navegação; a pausa do Bird
      // (o placar) fica.
      const controlled = /^(Vitória|[45])$/;
      const leftovers: string[] = [];
      for (const s of all.filter((x) => ['battle', 'heli', 'bird'].includes(x.challenge?.module ?? ''))) {
        forEachObject(s.objects, (o, anc) => {
          if (![...anc, o].some((x) => controlled.test(x.name))) return;
          if (o.on?.click?.some(isNavigationAction)) leftovers.push(`${s.id} ${o.name}`);
        });
      }
      expect(leftovers).toEqual([]);
      const bird = all.find((s) => s.challenge?.module === 'bird') as Slide;
      expect(flatObjs(bird).find((o) => o.name === 'Pontos')?.on?.click).toEqual([{ do: 'pause' }]);

      // Vitória → navegação do pegador: 4 batalhas (casa assombrada e a de antes dela) escondem o inimigo derrotado
      // e vão ao destino do Assassinar (o slide seguinte na ordem do capítulo); nenhuma vitória termina o jogo.
      const battles = all.filter((s) => s.challenge?.module === 'battle');
      const hides = battles.filter((s) => s.challenge?.onWin.some((a) => a.do === 'hide'));
      expect(hides).toHaveLength(4);
      for (const s of hides) {
        const win = s.challenge?.onWin ?? [];
        expect(win.map((a) => a.do)).toEqual(['setVar', 'hide', 'goto']);
      }
      for (const s of hides) expect((s.challenge?.onWin.at(-1) as { slide?: string }).slide).toBe(nextOf(all, s));
      for (const s of battles) expect(s.challenge?.onWin.some((a) => a.do === 'endShow')).toBe(false);
      // as identidades escondidas existem (a verificação da casa assombrada as lê no 246/261/268)
      const identities = new Set<string>();
      for (const s of all) forEachObject(s.objects, (o) => o.identity && identities.add(o.identity));
      for (const s of hides)
        for (const a of s.challenge?.onWin ?? [])
          if (a.do === 'hide')
            for (const t of a.targets)
              expect(typeof t === 'object' && identities.has(t.identity), JSON.stringify(t)).toBe(true);

      // Labirintos: as 12 salas da rede do ep1 e as 8 sorteadas do ep2 são slides de MÓDULO (com o cartão de
      // reserva sem outcomes); as setas do mapa gravam o destino e sorteiam as salas; nenhuma ação `challenge` sobra.
      expect(r.mazes).toEqual([
        { chapter: 'ep1', variant: 'network', rooms: 12, keys: 3, battles: 3, portals: 22, entries: 1, dests: 0 },
        { chapter: 'ep2', variant: 'random', rooms: 8, keys: 0, battles: 3, portals: 0, entries: 0, dests: 12 },
      ]);
      for (const s of all.filter((x) => x.module?.module === 'maze')) {
        expect(s.challenge?.outcomes, s.id).toBeUndefined();
        expect(s.challenge?.onWin, s.id).toEqual(s.module?.onWin);
        expect(s.module?.onLose).toEqual([{ do: 'retry' }]);
        for (const [name, list] of Object.entries(s.module?.outcomes ?? {}))
          expect(
            list.map((a) => a.do),
            `${s.id} ${name}`,
          ).toEqual([name.startsWith('portal-') ? 'goto' : 'call']);
      }
      let arrows = 0;
      let mazeChallenges = 0;
      for (const s of all)
        forEachAction(s, (a, site) => {
          if (a.do === 'challenge' && a.module === 'maze') mazeChallenges++;
          if (a.do === 'randomGoto' && site.where === 'object.click') arrows++;
        });
      expect([arrows, mazeChallenges]).toEqual([22, 0]);
      expect(at('ep1', 817)?.onEnter).toEqual([
        { do: 'setVar', name: 'maze_spawn', op: 'set', value: '1' },
        { do: 'setVar', name: 'maze_return', op: 'set', value: '[]' },
      ]);

      // Deck (com a loja como modo) na pausa dos 3 episódios; os botões do módulo continuam `unsupported`.
      for (const ch of project.chapters.filter((c) => c.pauseSlide)) {
        const pause = all.find((s) => s.id === ch.pauseSlide) as Slide;
        expect(pause.module, ch.id).toEqual({ module: 'deck' });
      }
      // Ligação do acelerador do Bird (Shift).
      expect(project.input?.bindings['boost']?.keys).toEqual(['ShiftLeft', 'ShiftRight']);
      // Cartões do modo história com texto de JOGADOR (achado 8 da F0).
      expectCardText(all, (s) => !!s.challenge);
    },
    TIMEOUT,
  );

  it(
    'Salve: 712 falas, 9 menus de escolha em ordem visual, ~106 G/GT, 13 cirurgias; VBA lido',
    async () => {
      const r = await run('salve');
      const all = r.draft.sections.flatMap((s) => s.slides);
      const caixa = all.filter((s) => s.kind === 'dialogue' && s.advance.tapAnywhere);
      const menus = all.filter((s) => s.tags?.includes('choice-menu') && s.choices);
      const chart = all.filter((s) => s.input?.['chart']?.[0]?.do === 'call');
      const hints = all.filter((s) => {
        let found = false;
        forEachObject(s.objects, (o) => {
          if (o.tags?.includes('hint-chart')) found = true;
        });
        return found;
      });
      const surgery = all.filter((s) => s.challenge?.module === 'surgery');
      console.info(
        `[T05] salve (${Math.round(r.ms)} ms): falas ${caixa.length}, menus ${menus.length}, ficha (GT) ${chart.length}, dica G ${hints.length}, cirurgias ${surgery.length}, módulos VBA ${r.stats['salve']?.vbaModules}; patches ${r.patchStatus.join(', ')}`,
      );
      expect(caixa).toHaveLength(712);
      expect(menus).toHaveLength(9);
      // Ficha (tecla G) só com o G presente (Core.TemG): o GT do menu do 413 sozinho não abre a ficha.
      expect(chart).toHaveLength(106);
      expect(hints).toHaveLength(106);
      for (const s of chart) expect(hints).toContain(s);
      expect(r.speechWithoutTap).toEqual([]);
      expect(r.stats['salve']?.speechSlides).toBeGreaterThan(600);
      expect(r.removedVisibleText).toEqual([]);
      expect(surgery).toHaveLength(13);
      for (const s of surgery) expect(s.challenge?.onLose[0]).toMatchObject({ do: 'goto' });
      // Ordem visual: cada item está abaixo (ou à direita) do anterior.
      for (const s of menus) {
        const ys = (s.choices?.items ?? []).map((id) => s.objects.find((o) => o.id === id)?.y ?? 0);
        expect([...ys].sort((a, b) => a - b)).toEqual(ys);
      }
      expect(r.stats['salve']?.vbaModules).toBe(12);
      expect(r.ctx.warnings.list.filter((w) => w.code === 'action.macroUnresolved')).toEqual([]);
      // (os de aparência — cirurgias da G6, menus da G8 — são conferidos no `integration-real`)
      expect(
        r.patchStatus.filter((p) => !p.endsWith(':applied') && !r.layoutPatches.has(p.slice(0, p.lastIndexOf(':')))),
      ).toEqual([]);
      // G8: cirurgia sem a variante `crash` (a `original` é só balanceamento — o índice −1 é bug, DECISOES #10)
      const surgeryCfg = r.draft.project.modules?.find((m) => m.id === 'surgery')?.config ?? {};
      expect(surgeryCfg['original']).toBeUndefined();
      expectCardText(all, (s) => s.challenge?.module === 'surgery');
      const invalid = all.flatMap((s) => {
        const v = validateSlide(s);
        return v.ok
          ? []
          : [
              `${s.id}: ${v.errors
                .slice(0, 3)
                .map((e) => e.path + ' ' + e.message)
                .join('; ')}`,
            ];
      });
      expect(invalid.slice(0, 5)).toEqual([]);
      const errors = checkProjectIntegrity(r.draft.project, r.draft.sections).filter(
        (i) => i.severity === 'error' && !/não é mídia/.test(i.message),
      );
      expect(errors).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'VBA extraído dos 6 arquivos = dumps de referência (local/extract/<key>/vba.txt), módulo a módulo',
    async () => {
      let same = 0;
      let total = 0;
      for (const game of Object.values(catalog))
        for (const src of game.sources) {
          const dump = join(ROOT, 'local/extract', src.renders, 'vba.txt');
          const { pkg } = await openReadOnly(src.file);
          const vba = readVbaProject(await pkg.read('ppt/vbaProject.bin'));
          await pkg.close();
          if (!existsSync(dump)) continue;
          const parts = readFileSync(dump, 'utf8').split(/^'''''''' MODULE (?:.+?) \(VBA\/(.+?)\)\r*\n/m);
          const ref = new Map<string, string>();
          for (let i = 1; i < parts.length; i += 2) ref.set(parts[i] as string, parts[i + 1] as string);
          const norm = (s: string): string => s.replace(/\r+\n/g, '\n').replace(/\s+$/, '');
          for (const m of vba.modules) {
            total++;
            if (norm(ref.get(m.name) ?? '') === norm(m.code)) same++;
          }
          expect(vba.modules.length).toBe(ref.size);
        }
      console.info(`[T05] VBA: ${same}/${total} módulos idênticos aos dumps`);
      expect(total).toBe(71);
      expect(same).toBe(total);
    },
    TIMEOUT,
  );

  it(
    'JANTAR: 8 macros (100%), seta de fala vira tocar-em-qualquer-lugar, VBA lido',
    async () => {
      const r = await run('jantar');
      const m = macroSummary(r.ctx.macros.list());
      const all = r.draft.sections.flatMap((s) => s.slides);
      const tap = all.filter((s) => s.advance.tapAnywhere).length;
      console.info(
        `[T05] jantar (${Math.round(r.ms)} ms): macros ${JSON.stringify(m)}; slides tocar-em-qualquer-lugar ${tap}`,
      );
      expect(m).toEqual([
        { chapter: 'cap1', total: 8, resolved: 8, pending: 0, missing: 0, byCategory: { system: 7, nav: 1 } },
      ]);
      expect(r.stats['cap1']?.vbaModules).toBe(1);
      expect(tap).toBeGreaterThan(700);
      expect(r.draft.project.chapters[0]?.onEnd).toBe('loop');
      // Labirintos de hover: zona de início do arrasto (DIRECAO #22).
      const at = (n: number): Slide | undefined => all.find((s) => s.origin?.index === n);
      expect(at(215)?.touch).toEqual({ startZone: { x: 704, y: 74, w: 82, h: 76 } });
      expect(at(525)?.touch?.startZone).toBe(at(525)?.objects.find((o) => o.name === 'Imagem 7')?.id);
      expect(all.filter((s) => s.touch).map((s) => s.origin?.index)).toEqual([215, 525]);
      expectHoverGoals(all, 2);
      // Patch privado da G8 (correção final W6, `local/projects/jantar/patches`): a fala 214 só avança pelo ▶, que
      // fica em cima da zona de início do 215 (no PC o 1º ponto do labirinto é varrido desde o clique — G7b).
      if (r.patchStatus.some((p) => p.startsWith('g8-jantar-214-seta-do-labirinto:'))) {
        expect(r.patchStatus.filter((p) => !p.endsWith(':applied'))).toEqual([]);
        expect(at(214)?.advance).toEqual({ onClick: false, tapAnywhere: false });
        const arrow = at(214)?.objects.find((o) => o.tags?.includes('advance-button'));
        expect(arrow?.on?.click).toEqual([{ do: 'next' }]);
        const z = at(215)?.touch?.startZone as Rect;
        const c = arrow ? { x: arrow.x + arrow.w / 2, y: arrow.y + arrow.h / 2 } : { x: -1, y: -1 };
        expect(c.x >= z.x && c.x <= z.x + z.w && c.y >= z.y && c.y <= z.y + z.h).toBe(true);
      }
      expect(r.removedVisibleText).toEqual([]);
      const invalid = all.flatMap((s) => {
        const v = validateSlide(s);
        return v.ok
          ? []
          : [
              `${s.id}: ${v.errors
                .slice(0, 3)
                .map((e) => e.path + ' ' + e.message)
                .join('; ')}`,
            ];
      });
      expect(invalid.slice(0, 5)).toEqual([]);
    },
    TIMEOUT,
  );

  it(
    'privacidade: nenhum conteúdo real dos 3 jogos (tabelas, faixas, literais do VBA, textos dos slides) nos arquivos do T05',
    async () => {
      const real = await realContent();
      const files = t05RepoFiles();
      const hits: string[] = [];
      for (const f of files) {
        const words = new Set(f.text.split(/[^\p{L}\p{N}_]+/u));
        for (const [c, where] of real) {
          const single = /^[\p{L}\p{N}_]+$/u.test(c);
          if (single ? !words.has(c) : !f.text.includes(c)) continue;
          if (single || tokenRe(c).test(f.text)) hits.push(`${f.name}: ${JSON.stringify(c)} (${where})`);
        }
      }
      console.info(`[T05] privacidade: ${real.size} textos reais conferidos em ${files.length} arquivos do T05`);
      expect(real.size).toBeGreaterThan(3000);
      expect(hits).toEqual([]);
    },
    TIMEOUT,
  );
});

// ---------------------------------------------------------------------------
// Privacidade (CLAUDE.md #2/#3, DIRECAO #27): os arquivos do T05 no repositório não citam
// conteúdo dos jogos. Os perfis JSON ficam de fora (identificadores estruturais que as regras
// casam — nomes de shape/macro, rótulos de menu — e títulos de desafio: Pedido 4 da seção T05);
// pelo mesmo motivo, o que aparece num perfil não conta como conteúdo nos outros arquivos. Do VBA,
// só as FRASES (literais com espaço: mensagens, falas): literais de uma palavra são identificadores
// do código (nomes de shape, chaves de JSON, palavras do BetterVB), da mesma classe do Pedido 4.
// ---------------------------------------------------------------------------

const escRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const tokenRe = (s: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}_])${escRe(s)}(?![\\p{L}\\p{N}_])`, 'u');

/** Arquivos do T05 (fonte e testes) + a seção T05 do CONTRACT. */
function t05RepoFiles(): { name: string; text: string }[] {
  const pkg = resolve(import.meta.dirname, '..');
  const out: { name: string; text: string }[] = [];
  const add = (p: string): void => {
    out.push({ name: relative(pkg, p).replace(/\\/g, '/'), text: readFileSync(p, 'utf8') });
  };
  for (const dir of ['src/actions', 'src/vba', 'src/report'])
    for (const d of readdirSync(join(pkg, dir), { recursive: true, withFileTypes: true }))
      if (d.isFile()) add(join(d.parentPath, d.name));
  add(join(pkg, 'src/patches.ts'));
  add(join(pkg, 'src/profiles/index.ts'));
  for (const f of readdirSync(join(pkg, 'test'))) if (/^logic-.*\.test\.ts$/.test(f)) add(join(pkg, 'test', f));
  const contract = readFileSync(join(pkg, 'CONTRACT.md'), 'utf8');
  const start = contract.indexOf('\n## T05');
  const end = contract.indexOf('\n## ', start + 1);
  out.push({ name: 'CONTRACT.md#T05', text: contract.slice(start, end < 0 ? undefined : end) });
  return out;
}

/** Textos reais dos 3 jogos (texto → de onde veio), menos o que os perfis já citam. */
async function realContent(): Promise<Map<string, string>> {
  const profiles = (['subteste', 'salve', 'generic'] as const).map((p) => JSON.stringify(loadProfile(p)));
  const inProfile = (s: string): boolean => profiles.some((p) => p.includes(JSON.stringify(s).slice(1, -1)));
  const out = new Map<string, string>();
  const note = (s: string, where: string, min: number): void => {
    const t = s.trim();
    if (t.length < min || !/\p{L}/u.test(t) || out.has(t) || inProfile(t)) return;
    out.set(t, where);
  };
  const strings = (v: unknown, where: string): void => {
    if (typeof v === 'string') note(v, where, 10);
    else if (Array.isArray(v)) for (const x of v) strings(x, where);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, where);
  };
  for (const id of Object.keys(catalog)) {
    const r = await run(id);
    for (const [t, rows] of Object.entries(r.tables)) {
      const names = Array.isArray(rows)
        ? rows.map((x) => (x && typeof x === 'object' ? (x as Record<string, unknown>)['name'] : undefined))
        : Object.keys(rows as object);
      for (const n of names) if (typeof n === 'string') note(n, `${id}: tabela ${t}`, 4);
      strings(rows, `${id}: valor da tabela ${t}`);
    }
    for (const tr of r.draft.project.tracks) note(tr.id, `${id}: faixa`, 4);
    for (const [ch, vba] of Object.entries(r.vba))
      for (const m of vba?.modules ?? [])
        for (const s of vbaStringLiterals(m.code)) if (/\s/.test(s.trim())) note(s, `${id}: VBA ${ch}`, 10);
    for (const sec of r.draft.sections)
      for (const s of sec.slides)
        forEachObject(s.objects, (o) => {
          for (const line of objectPlainText(o).split(/\r?\n/)) note(line, `${id}: texto de ${s.id}`, 10);
        });
  }
  return out;
}

// ---------------------------------------------------------------------------
// G8 (F2b): conferências dos perfis dos módulos sobre o projeto gerado
// ---------------------------------------------------------------------------

/** Slide seguinte na ordem do capítulo (o destino de `next`). */
function nextOf(all: readonly Slide[], s: Slide): string | undefined {
  const n = all[all.indexOf(s) + 1];
  return n && n.id.split('.')[0] === s.id.split('.')[0] ? n.id : undefined;
}

/**
 * Palavras de DESENVOLVEDOR proibidas nos cartões do modo história (achado 8 da aceitação da F0: o cartão mostrava
 * números de slide e nomes internos): termos do formato/código, números de slide em faixa, placeholders e NOMES
 * INTERNOS com dígito colado (as chaves das tabelas — a chave de um inimigo de labirinto, por exemplo).
 */
const CARD_JARGON =
  /\b(módulo|module|slides?|params?|outcomes?|checkpoint|goto|onWin|onLose|VBA|macro|F\d[ab]?|salas? \d+|\d+\s*[–-]\s*\d+)\b|\$|\p{L}\d/iu;

/** Títulos e descrições de TODO cartão (desafio do slide e ações `challenge`) dos slides escolhidos, sem jargão. */
function expectCardText(all: readonly Slide[], pick: (s: Slide) => boolean): void {
  const bad: string[] = [];
  let n = 0;
  for (const s of all) {
    if (!pick(s)) continue;
    const texts: (string | undefined)[] = [s.challenge?.title, s.challenge?.description];
    forEachAction(s, (a) => {
      if (a.do === 'challenge') texts.push(a.title, a.description);
    });
    for (const t of texts) {
      if (!t) continue;
      n++;
      if (CARD_JARGON.test(t)) bad.push(`${s.id}: ${t}`);
    }
  }
  expect(n).toBeGreaterThan(0);
  expect(bad).toEqual([]);
}

/** Alvos de labirinto de hover (`hoverGoals`): hover por arrasto que navega, SEM o clique do original. */
function expectHoverGoals(all: readonly Slide[], n: number): void {
  const goals: string[] = [];
  for (const s of all) {
    if (s.touch?.startZone === undefined) continue;
    forEachObject(s.objects, (o) => {
      if (o.on?.hoverTouch !== 'drag' || !o.on.hover?.some(isNavigationAction)) return;
      expect(o.on.click, `${s.id} ${o.name}`).toBeUndefined();
      expect(o.ui, `${s.id} ${o.name}`).toBeUndefined();
      goals.push(`${s.id}/${o.name}`);
    });
  }
  expect(goals).toHaveLength(n);
}
