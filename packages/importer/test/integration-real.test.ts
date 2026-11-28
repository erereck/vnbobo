/**
 * INTEGRAÇÃO do importador, de ponta a ponta, com os ORIGINAIS (SOMENTE LEITURA; pulado sem o
 * catálogo privado `local/games.json` ou sem os arquivos). Cada jogo do catálogo passa pelo
 * `importProject` real — perfil embutido, pasta `Data` (`dataDir`), patches privados de
 * `local/projects/<id>/patches` — sem gravar (`write: false`), e o resultado:
 *
 * 1. é VÁLIDO como será gravado: depois da serialização canônica (`serializeDocument`, o que o
 *    `writeProject` grava) passa em `validateProject` + `validateSectionFile` +
 *    `checkProjectIntegrity` (0 erros E 0 avisos) e `validateImportReport`;
 * 2. bate com o CENSO por capítulo (`local/analise/relatorios/census_tabelas.md`): slides,
 *    ocultos, seções, sp/pic/grpSp/cxnSp, caracteres e trechos, efeitos (com os 2 `p:timing` do
 *    ep2 em `mc:AlternateContent`), comportamentos por tipo, transições por tipo, cliques e hovers
 *    com macro (100 % classificados), macros resolvidas ≥ 84 / 93,5 / 96,3 % (ep1/ep2/ep3) e 100 %
 *    no launcher e no JANTAR, links mortos do original (58 ep1, 16 ep2) relatados;
 * 3. é RECONCILIADO com a conversão do CORE (perfil VAZIO, que é o censo — `core-import`): todo
 *    objeto que falta no projeto tem o PRÓPRIO `cleanup.removed` ou estava num rascunho
 *    (`privacy.draftDropped`); nenhum objeto a mais; texto, efeitos e transições = conversão − o
 *    que saiu com aviso. Nada some em silêncio (DIRECAO #15);
 * 4. é PRIVADO: nenhum caminho local nem caminho dos originais no projeto, nas seções, no
 *    relatório JSON nem no HTML (DIRECAO #27);
 * 5. o SUB inteiro importa em < 2 min sem conversão de mídia (PLANO_F0, T02).
 *
 * Se `local/projects/<id>/` já foi GRAVADO (`vnbobo import`/integração), o que está no disco também
 * é validado (0 erros, todos os assets presentes, relatório válido).
 *
 * Dono: integrador do importador (fim da onda 1).
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  checkProjectIntegrity,
  forEachObject,
  serializeDocument,
  validateImportReport,
  validatePatchFile,
  validateProject,
  validateSectionFile,
  type ImportReport,
  type MacroRuleProfile,
  type PatchFile,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  ImportValidationError,
  convertSlide,
  createFileContext,
  createImportContext,
  createSlideContext,
  importProject,
  macroSummary,
  openPackage,
  renderReportHtml,
  type ImportResult,
} from '../src/index.ts';
import { loadProfile } from './fixtures/profiles/index.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const CATALOG = join(ROOT, 'local/games.json');
/** Pasta do catálogo: o perfil de um jogo é um caminho relativo a ela (`profiles/<jogo>.json` — PLANO_F7 L1). */
const catalogDir = join(ROOT, 'local');

interface CatalogSource {
  chapter: string;
  title?: string;
  file: string;
}
interface CatalogGame {
  title: string;
  profile: string;
  dataDir?: string;
  sources: CatalogSource[];
}
const catalog: Record<string, CatalogGame> = Object.fromEntries(
  Object.entries<CatalogGame>(existsSync(CATALOG) ? JSON.parse(readFileSync(CATALOG, 'utf8')) : {}).filter(
    ([k, g]) => !k.startsWith('$') && Array.isArray(g?.sources),
  ),
);
const GAMES = Object.entries(catalog);
const HAS_ORIGINALS = GAMES.length > 0 && GAMES.every(([, g]) => g.sources.every((s) => existsSync(s.file)));

// ---------------------------------------------------------------------------------------------
// Censo por capítulo (census_tabelas.md; efeitos e comportamentos do ep2 com os 2 slides em
// `mc:AlternateContent` que o script do censo não via — VERIFICACAO §5)
// ---------------------------------------------------------------------------------------------

interface ChapterCensus {
  slides: number;
  hidden: number;
  /** Seções do PowerPoint (0 = arquivo sem seções → seções sintéticas). */
  sections: number;
  elements: { sp: number; pic: number; grpSp: number; cxnSp: number };
  chars: number;
  runs: number;
  effects: number;
  behaviors: Record<string, number>;
  /** Transições pelo `type` do formato (as exóticas viram `other`); `none` = corte. */
  transitions: Record<string, number>;
  clickMacros: number;
  hoverMacros: number;
  /**
   * Mínimo de usos de macro (clique + hover) resolvidos: a categoria (a) da viabilidade
   * (`import_feasibility.md`: ep1 1.494 = 84,0 %, ep2 1.559 = 93,5 %, ep3 474 = 96,3 %); `Infinity` = todos.
   */
  minResolved: number;
  /** Macros inexistentes no VBA (links mortos do original). */
  missingMacros: number;
  /** `advClick=0`, `advTm`, `interactiveSeq`, efeitos com `iterate` (tabelas advance, seq, anim_iterate). */
  timing: Timing;
}

interface Timing {
  advClick0: number;
  advTm: number;
  interactive: number;
  iterate: number;
}
const tm = (advClick0: number, advTm: number, interactive: number, iterate: number): Timing => ({
  advClick0,
  advTm,
  interactive,
  iterate,
});

const b = (
  anim: number,
  set: number,
  animEffect: number,
  animRot: number,
  animMotion: number,
  cmd: number,
  animScale: number,
) =>
  Object.fromEntries(
    Object.entries({ anim, set, animEffect, animRot, animMotion, cmd, animScale }).filter(([, n]) => n > 0),
  );

const CENSUS: Record<string, ChapterCensus> = {
  menu: {
    slides: 5,
    hidden: 0,
    sections: 0,
    elements: { sp: 39, pic: 15, grpSp: 6, cxnSp: 0 },
    chars: 603,
    runs: 25,
    effects: 52,
    behaviors: b(62, 45, 12, 0, 4, 3, 0),
    transitions: { fade: 3, none: 2 },
    clickMacros: 10,
    hoverMacros: 0,
    minResolved: Infinity,
    missingMacros: 0,
    timing: tm(3, 2, 1, 0),
  },
  ep1: {
    slides: 1071,
    hidden: 49,
    sections: 8,
    elements: { sp: 7352, pic: 3876, grpSp: 972, cxnSp: 88 },
    chars: 68560,
    runs: 3774,
    effects: 1116,
    behaviors: b(2038, 1074, 174, 87, 7, 8, 0),
    transitions: { fade: 698, none: 222, morph: 108, flash: 2, other: 34, push: 3, wipe: 1, circle: 1, split: 2 },
    clickMacros: 1723,
    hoverMacros: 56,
    minResolved: 1494,
    missingMacros: 58,
    timing: tm(1071, 268, 0, 527),
  },
  ep2: {
    slides: 1125,
    hidden: 4,
    sections: 8,
    elements: { sp: 6831, pic: 6722, grpSp: 1415, cxnSp: 1 },
    chars: 49752,
    runs: 3135,
    effects: 1054 + 5,
    behaviors: b(1836 + 6, 1031 + 3, 178, 19, 12 + 2, 3, 17),
    transitions: { fade: 851, none: 141, morph: 103, flash: 7, other: 17, push: 4, cover: 1, dissolve: 1 },
    clickMacros: 1651,
    hoverMacros: 16,
    minResolved: 1559,
    missingMacros: 16,
    timing: tm(1123, 242, 1, 689),
  },
  ep3: {
    slides: 272,
    hidden: 6,
    sections: 2,
    elements: { sp: 1677, pic: 2034, grpSp: 272, cxnSp: 0 },
    chars: 11658,
    runs: 786,
    effects: 190,
    behaviors: b(349, 186, 14, 0, 2, 1, 1),
    transitions: { fade: 176, none: 56, morph: 37, other: 2, push: 1 },
    clickMacros: 492,
    hoverMacros: 0,
    minResolved: 474,
    missingMacros: 0,
    timing: tm(270, 70, 0, 154),
  },
  salve: {
    slides: 821,
    hidden: 4,
    sections: 11,
    elements: { sp: 5136, pic: 2323, grpSp: 136, cxnSp: 0 },
    chars: 54907,
    runs: 4355,
    effects: 1723,
    behaviors: b(1654, 1705, 1608, 12, 5, 5, 0),
    transitions: { fade: 101, none: 708, morph: 3, other: 7, push: 2 },
    clickMacros: 0,
    hoverMacros: 0,
    minResolved: Infinity,
    missingMacros: 0,
    timing: tm(821, 86, 2, 714),
  },
  cap1: {
    slides: 1046,
    hidden: 4,
    sections: 0,
    elements: { sp: 3535, pic: 6654, grpSp: 152, cxnSp: 0 },
    chars: 49416,
    runs: 3465,
    effects: 80,
    behaviors: b(0, 0, 0, 95, 30, 15, 0),
    transitions: { fade: 188, none: 800, flash: 40, other: 11, push: 3, circle: 3, wipe: 1 },
    clickMacros: 8,
    hoverMacros: 0,
    minResolved: Infinity,
    missingMacros: 0,
    timing: tm(1046, 149, 0, 0),
  },
};

// ---------------------------------------------------------------------------------------------
// Contagens
// ---------------------------------------------------------------------------------------------

interface ObjectInfo {
  element: string;
  chars: number;
  runs: number;
}
interface Counts {
  slides: number;
  hidden: number;
  elements: Record<string, number>;
  chars: number;
  runs: number;
  effects: number;
  behaviors: Record<string, number>;
  transitions: Record<string, number>;
  objects: Map<string, ObjectInfo>;
  timing: Timing;
  /** Por slide: efeitos, tipo de transição e tempos (para descontar rascunhos). */
  perSlide: Map<string, { effects: number; transition: string; timing: Timing }>;
}

const inc = (r: Record<string, number>, k: string, n = 1): void => void (r[k] = (r[k] ?? 0) + n);
const TIMING_KEYS = ['advClick0', 'advTm', 'interactive', 'iterate'] as const;
const codePoints = (s: string): number => [...s].length;

function newCounts(): Counts {
  return {
    slides: 0,
    hidden: 0,
    elements: {},
    chars: 0,
    runs: 0,
    effects: 0,
    behaviors: {},
    transitions: {},
    objects: new Map(),
    timing: tm(0, 0, 0, 0),
    perSlide: new Map(),
  };
}

/** Conta como o `text-real`: trecho só de `\n` (a:br) não conta; caracteres em code points sem `\n`. */
function countSlide(c: Counts, s: Slide): void {
  c.slides++;
  if (s.hidden) c.hidden++;
  forEachObject(s.objects, (o) => {
    const element = o.origin?.element ?? '?';
    inc(c.elements, element);
    let chars = 0;
    let runs = 0;
    if (o.kind === 'shape' && o.text)
      for (const p of o.text.paragraphs)
        for (const r of p.runs) {
          if (/^\n+$/.test(r.text)) continue;
          runs++;
          chars += codePoints(r.text.replace(/\n/g, ''));
        }
    c.chars += chars;
    c.runs += runs;
    c.objects.set(o.id, { element, chars, runs });
  });
  let effects = 0;
  const timing = tm(s.advance.onClick === false ? 1 : 0, s.advance.afterMs !== undefined ? 1 : 0, 0, 0);
  const tl = s.timeline;
  if (tl) {
    timing.interactive = tl.interactive?.length ?? 0;
    for (const g of [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)])
      for (const e of g.effects) {
        effects++;
        if (e.iterate) timing.iterate++;
        for (const bh of e.behaviors) inc(c.behaviors, bh.type);
      }
  }
  c.effects += effects;
  for (const k of TIMING_KEYS) c.timing[k] += timing[k];
  const transition = s.transition?.type ?? 'none';
  inc(c.transitions, transition);
  c.perSlide.set(s.id, { effects, transition, timing });
}

/** Conversão de TODOS os slides de um original com o perfil VAZIO (= o que o CORE vê = censo). */
async function convertBare(source: CatalogSource, game: CatalogGame): Promise<Counts> {
  const real = loadProfile(game.profile, catalogDir);
  const bare: MacroRuleProfile = { ...real, macros: [], shapes: [], params: {} };
  const ctx = createImportContext({
    projectId: 'integracao',
    title: 'integracao',
    sources: [source],
    outDir: join(ROOT, 'local/.cache/nao-gravado'),
    profile: bare,
    write: false,
  });
  const pkg = await openPackage(source.file);
  const counts = newCounts();
  try {
    const file = await createFileContext(ctx, source, pkg);
    for (const entry of pkg.presentation.slides)
      countSlide(counts, await convertSlide(await createSlideContext(file, entry)));
  } finally {
    await pkg.close();
  }
  return counts;
}

/** Patches privados do jogo (DECISOES #10), validados. */
function loadPatches(id: string): PatchFile[] {
  const dir = join(ROOT, 'local/projects', id, 'patches');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const v = validatePatchFile(JSON.parse(readFileSync(join(dir, f), 'utf8')));
      expect(v.ok, `patch ${f}`).toBe(true);
      return (v as { value: PatchFile }).value;
    });
}

/**
 * O que os patches APLICADOS mexem (W5, arquiteto de plantão): patch é correção DELIBERADA (DECISOES #10, acabamento
 * da G7, dados da G5) e pode reescrever texto, inserir ou tirar objetos — o "o perfil não reescreve texto" da
 * reconciliação vale para o PERFIL, não para os patches. Alvo objeto = ele e a subárvore (no projeto final); alvo
 * slide = o slide inteiro. A reconciliação usa a conversão do CORE (= censo) no lugar do final só nesses objetos.
 */
function patchedScope(patches: PatchFile[], report: ImportReport, sections: SectionFile[]): (oid: string) => boolean {
  const applied = new Set((report.patches ?? []).filter((p) => p.status === 'applied').map((p) => p.id));
  const targets = new Set<string>();
  const slides = new Set<string>();
  for (const f of patches)
    for (const p of f.patches) {
      if (!applied.has(p.id)) continue;
      if (p.target.kind === 'object') targets.add(p.target.id);
      else if (p.target.kind === 'slide') slides.add(p.target.id);
    }
  const objects = new Set<string>();
  const walk = (list: readonly { id: string; children?: readonly unknown[] }[], inside: boolean): void => {
    for (const o of list) {
      const hit = inside || targets.has(o.id);
      if (hit) objects.add(o.id);
      if (Array.isArray(o.children)) walk(o.children as { id: string; children?: readonly unknown[] }[], hit);
    }
  };
  for (const f of sections) for (const s of f.slides) walk(s.objects, false);
  for (const id of targets) objects.add(id);
  return (oid) => objects.has(oid) || slides.has(oid.slice(0, oid.indexOf('/')));
}

/** Caminho local (unidade + Users, `/Users/x/`, `/home/x/`). */
const LOCAL_PATH_RE =
  /(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]{1,2}(?:Users|Documents and Settings)[\\/]|\/(?:Users|home)\/[^/"\s]+\//;

function privacyHits(text: string, game: CatalogGame): string[] {
  const needles = [
    ...game.sources.flatMap((s) => [s.file, s.file.replace(/\//g, '\\'), s.file.replace(/\//g, '\\\\')]),
    ...(game.dataDir ? [game.dataDir, game.dataDir.replace(/\//g, '\\'), game.dataDir.replace(/\//g, '\\\\')] : []),
  ];
  const hits = needles.filter((n) => text.includes(n));
  const m = LOCAL_PATH_RE.exec(text);
  // Só a posição: a mensagem do teste não pode repetir o caminho privado.
  if (m) hits.push(`caminho local na posição ${m.index}`);
  return hits;
}

const pct = (a: number, total: number): number => (total ? Math.round((10000 * a) / total) / 100 : 100);

// ---------------------------------------------------------------------------------------------

describe.skipIf(!HAS_ORIGINALS)('integração: importação de ponta a ponta dos originais (somente leitura)', () => {
  it.each(GAMES.map(([id, game]): [string, CatalogGame] => [id, game]))(
    '%s: importProject real (perfil + Data + patches) → válido serializado, = censo, reconciliado, privado',
    async (id, game) => {
      const profile = loadProfile(game.profile, catalogDir);
      const patches = loadPatches(id);
      const t0 = performance.now();
      let r: ImportResult;
      try {
        r = await importProject({
          projectId: id,
          title: game.title,
          sources: game.sources.map((s) => ({
            chapter: s.chapter,
            ...(s.title ? { title: s.title } : {}),
            file: s.file,
          })),
          outDir: join(ROOT, 'local/.cache/nao-gravado', id),
          profile,
          ...(game.dataDir ? { dataDir: game.dataDir } : {}),
          patches,
          write: false,
        });
      } catch (e) {
        if (!(e instanceof ImportValidationError)) throw e;
        throw new Error(
          `${id}: projeto inválido\n${e.issues
            .slice(0, 20)
            .map((i) => `${i.path}: ${i.message}`)
            .join('\n')}`,
        );
      }
      const ms = performance.now() - t0;

      // 1. Válido como será gravado (serialização canônica → JSON → validação), sem avisos de integridade.
      const project = JSON.parse(serializeDocument(r.project)) as Project;
      const sections = r.sections.map((f) => JSON.parse(serializeDocument(f)) as SectionFile);
      const vp = validateProject(project);
      expect(vp.ok ? [] : vp.errors.slice(0, 5), `${id} validateProject`).toEqual([]);
      for (const f of sections) {
        const vs = validateSectionFile(f);
        expect(vs.ok ? [] : vs.errors.slice(0, 5), `${id} ${f.chapter}/${f.section}`).toEqual([]);
      }
      expect(checkProjectIntegrity(project, sections).map((i) => `${i.severity} ${i.path}: ${i.message}`)).toEqual([]);
      const report = JSON.parse(serializeDocument(r.report)) as ImportReport;
      expect(validateImportReport(report).ok).toBe(true);
      expect(report.warnings.filter((w) => w.code === 'project.integrity')).toEqual([]);
      // Patches da DECISOES #10: todos aplicados (nenhum perdeu o alvo nem falhou no `test`).
      expect((report.patches ?? []).filter((p) => p.status !== 'applied')).toEqual([]);
      expect((report.patches ?? []).length).toBe(patches.reduce((n, f) => n + f.patches.length, 0));
      // VBA de referência de cada capítulo com `vbaProject.bin` (SUB e Salve; o JANTAR também tem).
      expect(new Set(report.vba?.map((v) => v.chapter))).toEqual(new Set(game.sources.map((s) => s.chapter)));

      // 4. Privacidade: nada de caminho local no que seria gravado.
      for (const [what, text] of [
        ['project.json', serializeDocument(r.project)],
        ['seções', r.sections.map((f) => serializeDocument(f)).join('\n')],
        ['report.json', serializeDocument(r.report)],
        ['report.html', renderReportHtml(r.report)],
      ] as const)
        expect(privacyHits(text, game), `${id} ${what}`).toEqual([]);

      // 2 + 3. Censo e reconciliação, por capítulo.
      const macros = macroSummary(report.macros);
      const removedIds = new Set(
        report.warnings.filter((w) => w.code === 'cleanup.removed' && w.objectId).map((w) => w.objectId as string),
      );
      const draftSlides = new Set(
        report.warnings.filter((w) => w.code === 'privacy.draftDropped').map((w) => w.slideId as string),
      );
      const patched = patchedScope(patches, report, sections);
      const lines: string[] = [];
      for (const src of game.sources) {
        const ch = src.chapter;
        const census = CENSUS[ch];
        expect(census, `capítulo ${ch} sem censo neste teste`).toBeDefined();
        if (!census) continue;
        const chapter = project.chapters.find((c) => c.id === ch);
        expect(chapter, `${id}: capítulo ${ch}`).toBeDefined();
        const final = newCounts();
        for (const f of sections.filter((x) => x.chapter === ch)) for (const s of f.slides) countSlide(final, s);
        const bare = await convertBare(src, game);

        // Conversão do CORE = censo (redundante com core/text/timing-real, mas é a BASE da reconciliação).
        expect([ch, bare.slides, bare.hidden]).toEqual([ch, census.slides, census.hidden]);
        expect([ch, bare.elements['sp'] ?? 0, bare.elements['pic'] ?? 0, bare.elements['grpSp'] ?? 0]).toEqual([
          ch,
          census.elements.sp,
          census.elements.pic,
          census.elements.grpSp,
        ]);
        expect([ch, bare.elements['cxnSp'] ?? 0, bare.chars, bare.runs]).toEqual([
          ch,
          census.elements.cxnSp,
          census.chars,
          census.runs,
        ]);
        expect([ch, bare.effects, bare.behaviors]).toEqual([ch, census.effects, census.behaviors]);
        expect([ch, bare.transitions]).toEqual([ch, census.transitions]);
        expect([ch, bare.timing]).toEqual([ch, census.timing]);

        // Slides: o projeto = censo − rascunhos (todos ocultos, cada um com `privacy.draftDropped`).
        const drafts = [...bare.perSlide.keys()].filter((sid) => draftSlides.has(sid));
        expect([ch, final.slides, final.hidden]).toEqual([
          ch,
          census.slides - drafts.length,
          census.hidden - drafts.length,
        ]);
        expect(chapter?.sections.length).toBe(census.sections || Math.ceil(final.slides / 100));

        // Objetos: cada um que falta tem `cleanup.removed` próprio, estava num rascunho ou saiu por patch; nenhum a
        // mais, salvo os que um patch inseriu (ex.: o gêmeo do interruptor da G5).
        const slideOf = (oid: string): string => oid.slice(0, oid.indexOf('/'));
        const missing = [...bare.objects.keys()].filter((oid) => !final.objects.has(oid));
        const unexplained = missing.filter(
          (oid) => !removedIds.has(oid) && !draftSlides.has(slideOf(oid)) && !patched(oid),
        );
        expect([ch, unexplained.slice(0, 10)]).toEqual([ch, []]);
        const extra = [...final.objects.keys()].filter((oid) => !bare.objects.has(oid));
        expect([ch, extra.filter((oid) => !patched(oid)).slice(0, 10)]).toEqual([ch, []]);
        for (const [oid, o] of final.objects)
          if (bare.objects.has(oid)) expect(bare.objects.get(oid)?.element, oid).toBe(o.element);
        const removedEls: Record<string, number> = {};
        for (const oid of missing) inc(removedEls, bare.objects.get(oid)?.element ?? '?');
        const insertedEls: Record<string, number> = {};
        for (const oid of extra) inc(insertedEls, final.objects.get(oid)?.element ?? '?');
        for (const el of ['sp', 'pic', 'grpSp', 'cxnSp'] as const)
          expect([ch, el, (final.elements[el] ?? 0) + (removedEls[el] ?? 0) - (insertedEls[el] ?? 0)]).toEqual([
            ch,
            el,
            census.elements[el],
          ]);

        // Texto: o projeto + o texto dos objetos removidos = censo (o perfil não reescreve texto). Nos objetos que um
        // patch mexeu, vale o texto da conversão do CORE (o patch reescreve de propósito — `patchedScope`).
        const sum = (k: 'chars' | 'runs'): number =>
          missing.reduce((n, oid) => n + (bare.objects.get(oid)?.[k] ?? 0), 0);
        const patchDelta = (k: 'chars' | 'runs'): number => {
          let d = 0;
          for (const [oid, o] of final.objects) if (patched(oid)) d += (bare.objects.get(oid)?.[k] ?? 0) - o[k];
          return d;
        };
        expect([
          ch,
          final.chars + sum('chars') + patchDelta('chars'),
          final.runs + sum('runs') + patchDelta('runs'),
        ]).toEqual([ch, census.chars, census.runs]);

        // Efeitos: o projeto + os podados com aviso (`cleanup.removed` data.timeline / data) + os dos rascunhos = censo.
        let prunedEffects = 0;
        for (const w of report.warnings)
          if (w.code === 'cleanup.removed' && w.chapter === ch) {
            const d = (w.data ?? {}) as { effects?: number; timeline?: { effects?: number } };
            prunedEffects += d.timeline?.effects ?? d.effects ?? 0;
          }
        const draftEffects = drafts.reduce((n, sid) => n + (bare.perSlide.get(sid)?.effects ?? 0), 0);
        expect([ch, final.effects + prunedEffects + draftEffects]).toEqual([ch, census.effects]);
        for (const [type, n] of Object.entries(final.behaviors))
          expect(n, `${ch} ${type}`).toBeLessThanOrEqual(census.behaviors[type] ?? 0);

        // Transições: = censo − as dos rascunhos.
        const expectedTr = { ...census.transitions };
        for (const sid of drafts) inc(expectedTr, bare.perSlide.get(sid)?.transition ?? 'none', -1);
        expect([ch, final.transitions]).toEqual([
          ch,
          Object.fromEntries(Object.entries(expectedTr).filter(([, n]) => n > 0)),
        ]);

        // Avanço, sequências interativas e typewriters: = censo − os dos rascunhos (o perfil não mexe neles).
        const expectedTiming = { ...census.timing };
        for (const sid of drafts)
          for (const k of TIMING_KEYS) expectedTiming[k] -= bare.perSlide.get(sid)?.timing[k] ?? 0;
        expect([ch, final.timing]).toEqual([ch, expectedTiming]);

        // Macros: cliques/hovers = censo, 100 % classificados, resolvidas ≥ critério, links mortos relatados.
        const used = report.macros.filter((m) => m.chapter === ch);
        const clicks = used.filter((m) => m.trigger === 'click').reduce((n, m) => n + m.count, 0);
        const hovers = used.filter((m) => m.trigger === 'hover').reduce((n, m) => n + m.count, 0);
        expect([ch, clicks, hovers]).toEqual([ch, census.clickMacros, census.hoverMacros]);
        expect(used.filter((m) => m.category === 'unknown')).toEqual([]);
        const sm = macros.find((m) => m.chapter === ch);
        const resolvedPct = pct(sm?.resolved ?? 0, sm?.total ?? 0);
        expect(sm?.resolved ?? 0, `${ch} macros resolvidas`).toBeGreaterThanOrEqual(
          Math.min(census.minResolved, census.clickMacros + census.hoverMacros),
        );
        expect([ch, sm?.missing ?? 0]).toEqual([ch, census.missingMacros]);
        const deadLinks = report.warnings.filter((w) => w.code === 'action.macroMissing' && w.chapter === ch).length;
        expect([ch, deadLinks]).toEqual([ch, census.missingMacros]);

        lines.push(
          `${ch}: ${final.slides} slides (${drafts.length} rascunhos), ${final.objects.size} objetos (${missing.length} removidos com aviso), ` +
            `${final.chars} caracteres, ${final.effects} efeitos, macros ${sm?.resolved ?? 0}/${sm?.total ?? 0} (${resolvedPct} %), links mortos ${deadLinks}`,
        );
      }
      expect(report.warnings.filter((w) => w.code === 'action.macroUnresolved')).toEqual([]);
      console.info(`[integração] ${id}: importProject ${Math.round(ms)} ms\n  ${lines.join('\n  ')}`);
      // 5. O SUB inteiro (o maior) importa em < 2 min sem conversão de mídia.
      expect(ms).toBeLessThan(120_000);

      // O que já foi GRAVADO em local/projects/<id>/ (se houver) também valida, com todos os assets.
      const dir = join(ROOT, 'local/projects', id);
      if (existsSync(join(dir, 'project.json'))) {
        const disk = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
        expect(validateProject(disk).ok, `${id}: project.json gravado (reimporte se o formato mudou)`).toBe(true);
        const files = disk.chapters.flatMap((c) =>
          c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
        );
        for (const f of files) expect(validateSectionFile(f).ok, `${id}: ${f.chapter}/${f.section} gravado`).toBe(true);
        expect(checkProjectIntegrity(disk, files).filter((i) => i.severity === 'error')).toEqual([]);
        expect(
          Object.values(disk.assets)
            .filter((a) => !existsSync(join(dir, a.file)))
            .map((a) => a.file),
        ).toEqual([]);
        expect(validateImportReport(JSON.parse(readFileSync(join(dir, 'import/report.json'), 'utf8'))).ok).toBe(true);
        expect(existsSync(join(dir, 'import/report.html'))).toBe(true);
      }
    },
    600_000,
  );
});
