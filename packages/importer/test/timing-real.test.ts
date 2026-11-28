/**
 * IMPORTER-TIMING (T04) — integração com os 6 ORIGINAIS (somente leitura; só na máquina do Erick).
 * Pulado se `local/games.json` ou algum original não existir. Nenhum conteúdo dos jogos entra no
 * repositório: o teste só CONTA e compara com o censo (`local/analise/relatorios/census_tabelas.md`).
 *
 * Abre cada pacote com o leitor de ZIP do arquiteto (`ZipReader`, só leitura) e um contexto mínimo
 * (o `openPackage` é do T02); o mapa `spid → ObjectId` sai da árvore de shapes de cada slide.
 *
 * Diferença ESPERADA em relação ao censo (medida e explicada): 2 slides do ep2 têm o `p:timing`
 * dentro de `mc:AlternateContent` (recurso `p14:bounceEnd`); o script do censo fazia
 * `sld.find('p:timing')` e não os viu. São +5 efeitos (+6 anim, +3 set, +2 animMotion) no ep2.
 * Sem esses 2 slides, as contagens batem EXATAMENTE com o censo (conferido abaixo).
 *
 * O 2º bloco importa o Salve inteiro (`importProject`, sem gravar) e confere a SEMÂNTICA: o atraso
 * que o PowerPoint gravou num efeito "após o anterior" depois de um typewriter = fim calculado com
 * os dados importados e a regra normativa do FORMATO §7.3 — EXATO, salvo a lista explícita de
 * divergências conhecidas na contagem de letras (o PowerPoint conta code points; a regra, grafemas;
 * ver `KNOWN_LETTER_DIVERGENCES`).
 * Dono: T04.
 */
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  countIterationUnits,
  forEachObject,
  objectId,
  slideId,
  validateSlide,
  type Behavior,
  type Effect,
  type ObjectId,
  type Paragraph,
  type SceneObject,
  type Slide,
  type Timeline,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { FileContext, SlideContext } from '../src/context.ts';
import { importProject } from '../src/import.ts';
import type { OoxmlPackage, Relationship } from '../src/pkg/package.ts';
import { NS, attr, child, children, elements, elementsResolved, parseXml, type XElement } from '../src/pkg/xml.ts';
import { ZipReader, fileByteSource, relsPartOf, resolvePartTarget } from '../src/pkg/zip.ts';
import { convertTiming, convertTransition } from '../src/timing/timing.ts';
import { findTransition, resolveTransitionSound } from '../src/timing/transition.ts';
import { loadProfile } from './fixtures/profiles/index.ts';
import { fakeImportContext } from './support/context.ts';

const ROOT = resolve(import.meta.dirname, '../../..');
const GAMES = join(ROOT, 'local', 'games.json');

interface Source {
  key: string;
  chapter: string;
  file: string;
}

function sources(): Source[] {
  if (!existsSync(GAMES)) return [];
  const games = JSON.parse(readFileSync(GAMES, 'utf8')) as Record<
    string,
    { sources?: { chapter: string; file: string; renders: string }[] }
  >;
  const out: Source[] = [];
  for (const id of ['subteste', 'salve', 'jantar'])
    for (const s of games[id]?.sources ?? []) out.push({ key: s.renders, chapter: s.chapter, file: s.file });
  return out;
}

const SOURCES = sources();
const AVAILABLE = SOURCES.length === 6 && SOURCES.every((s) => existsSync(s.file));

/** Censo (`census_tabelas.md`), na ordem sub_main, sub_ep1, sub_ep2, sub_ep3, salve, jantar. */
const KEYS = ['sub_main', 'sub_ep1', 'sub_ep2', 'sub_ep3', 'salve', 'jantar'] as const;
const CENSUS = {
  effects: [52, 1116, 1054, 190, 1723, 80],
  iterate: [0, 527, 689, 154, 714, 0], // 1 290 + 711 + 34 + 34 + 12 + 3, por arquivo
  behaviors: { anim: 5939, set: 4041, animEffect: 1986, animRot: 213, animMotion: 60, cmd: 35, animScale: 18 },
  classes: { entr: 3797, exit: 244, emph: 79, path: 60, media: 35 },
  transitions: {
    fade: 2017,
    morph: 251,
    flash: 49,
    push: 13,
    circle: 4,
    wipe: 2,
    split: 2,
    cover: 1,
    dissolve: 1,
    other: 71, // honeycomb 21, ripple 12, prstTrans 11, flythrough 5, glitter 3, prism 3, + 11 tipos raros
    none: 1929,
  },
  advClick0: 4334,
  advTm: 817,
  interactive: 4,
  mediaNodes: 31, // 27 áudio + 4 vídeo
};
/** O que os 2 slides com `p:timing` em `mc:AlternateContent` (ep2) acrescentam. */
const AC_DELTA = { effects: 5, anim: 6, set: 3, animMotion: 2, entr: 3, path: 2 };

/** Pacote mínimo sobre o ZIP (só o que o timing usa); `openPackage` é do T02. */
async function openMinimal(path: string): Promise<{ pkg: OoxmlPackage; zip: ZipReader }> {
  const zip = await ZipReader.open(await fileByteSource(path));
  const relsCache = new Map<string, Map<string, Relationship>>();
  const rels = async (part: string): Promise<Map<string, Relationship>> => {
    const cached = relsCache.get(part);
    if (cached) return cached;
    const rp = relsPartOf(part);
    const map = new Map<string, Relationship>();
    if (zip.has(rp))
      for (const r of children(parseXml(await zip.read(rp)), NS.pkgRels, 'Relationship')) {
        const external = attr(r, 'TargetMode') === 'External';
        const typeUri = attr(r, 'Type') ?? '';
        const target = attr(r, 'Target') ?? '';
        map.set(attr(r, 'Id') ?? '', {
          id: attr(r, 'Id') ?? '',
          typeUri,
          type: typeUri.split('/').pop() ?? '',
          target: external ? target : resolvePartTarget(part, target),
          external,
        });
      }
    relsCache.set(part, map);
    return map;
  };
  const pres = parseXml(await zip.read('ppt/presentation.xml'));
  const prels = await rels('ppt/presentation.xml');
  const presProps = zip.has('ppt/presProps.xml') ? parseXml(await zip.read('ppt/presProps.xml')) : undefined;
  const slides = children(child(pres, NS.p, 'sldIdLst'), NS.p, 'sldId').map((s, i) => ({
    index: i + 1,
    sldId: Number(attr(s, 'id')),
    part: prels.get(attr(s, 'id', NS.r) ?? '')?.target ?? '',
    hidden: false,
  }));
  const pkg: OoxmlPackage = {
    fileName: path.split(/[\\/]/).pop() ?? '',
    bytes: 0,
    presentation: {
      slideSize: { cx: 12192000, cy: 6858000 },
      slides,
      sections: [],
      kiosk: !!child(child(presProps, NS.p, 'showPr'), NS.p, 'kiosk'),
      loop: true,
      masterParts: [],
      embeddedFonts: [],
    },
    has: (p) => zip.has(p),
    listParts: () => zip.entries().map((e) => e.name),
    read: (p) => zip.read(p),
    xml: async (p) => parseXml(await zip.read(p)),
    rels,
    contentType: () => undefined,
    close: () => zip.close(),
  };
  return { pkg, zip };
}

const SHAPE_ELEMENTS = new Set(['sp', 'pic', 'grpSp', 'cxnSp', 'graphicFrame', 'contentPart']);

/** IDs (`cNvPr id`) de todos os shapes da árvore, inclusive dentro de grupos e AlternateContent. */
function collectShapeIds(tree: XElement, out: Set<number>): Set<number> {
  for (const el of elementsResolved(tree)) {
    if (el.uri !== NS.p || !SHAPE_ELEMENTS.has(el.local)) continue;
    const nv = elements(el).find((e) => e.local.startsWith('nv'));
    const id = Number(attr(child(nv, NS.p, 'cNvPr'), 'id'));
    if (Number.isFinite(id)) out.add(id);
    if (el.local === 'grpSp') collectShapeIds(el, out);
  }
  return out;
}

interface Tally {
  effects: number;
  effectsNoAc: number;
  iterate: number;
  behaviors: Record<string, number>;
  classes: Record<string, number>;
  transitions: Record<string, number>;
  msSource: Record<string, number>;
  advClick0: number;
  advTm: number;
  interactive: number;
  tmFilter: number;
  mediaNodes: number;
  build: number;
  raw: Record<string, number>;
  sounds: number;
  warnings: Record<string, number>;
  invalid: string[];
  ms: number;
  /** Transições com `p14:dur` (`<tipo>:<dur>`) e sem ele (`<tipo>:<spd>`, `spd` ausente = `fast`). */
  durExplicit: Record<string, number>;
  durMissing: Record<string, number>;
  /** `p14:dur` explícito cujo `spd` gravado (ausente = `fast`) não é a faixa da duração. */
  spdBucketMismatch: string[];
}

const inc = (r: Record<string, number>, k: string, by = 1): void => {
  r[k] = (r[k] ?? 0) + by;
};

/**
 * Faixa de `spd` de uma duração, como o PowerPoint grava junto do `p14:dur` (medido: ≤ 350 →
 * sem `spd` = `fast`; 700 → `med`; ≥ 800 → `slow`): o MENOR valor nominal ≥ a duração, senão `slow`.
 */
const spdBucket = (ms: number): 'fast' | 'med' | 'slow' => (ms <= 500 ? 'fast' : ms <= 750 ? 'med' : 'slow');

async function measure(src: Source): Promise<Tally> {
  const t0 = performance.now();
  const ctx = fakeImportContext();
  const { pkg } = await openMinimal(src.file);
  const tally: Tally = {
    effects: 0,
    effectsNoAc: 0,
    iterate: 0,
    behaviors: {},
    classes: {},
    transitions: {},
    msSource: {},
    advClick0: 0,
    advTm: 0,
    interactive: 0,
    tmFilter: 0,
    mediaNodes: 0,
    build: 0,
    raw: {},
    sounds: 0,
    warnings: {},
    invalid: [],
    ms: 0,
    durExplicit: {},
    durMissing: {},
    spdBucketMismatch: [],
  };
  const file = { ctx, chapter: src.chapter, pkg, slides: pkg.presentation.slides } as unknown as FileContext;
  try {
    for (const entry of pkg.presentation.slides) {
      const sid = slideId(src.chapter, entry.sldId);
      const xml = await pkg.xml(entry.part);
      const sctx = {
        file,
        entry,
        slideId: sid,
        xml,
        rels: await pkg.rels(entry.part),
        objectId: (n: number) => objectId(sid, n),
        warn: (code, message, where = {}) =>
          ctx.warnings.add(code, message, { chapter: src.chapter, slideId: sid, ...where }),
      } as SlideContext;
      const tree = child(child(xml, NS.p, 'cSld'), NS.p, 'spTree');
      const ids = tree ? collectShapeIds(tree, new Set()) : new Set<number>();
      const map = new Map<number, ObjectId>([...ids].map((n) => [n, objectId(sid, n)]));

      const { timeline, media } = convertTiming(sctx, map);
      let tr = convertTransition(sctx);
      for (const k of Object.keys(tr.raw ?? {})) inc(tally.raw, k);
      if (tr.pendingSound) {
        tr = await resolveTransitionSound(sctx, tr);
        if (tr.transition?.sound && ctx.assets.get(tr.transition.sound.asset)) tally.sounds++;
      }

      const groups = timeline ? [...timeline.main, ...(timeline.interactive ?? []).flatMap((q) => q.groups)] : [];
      const effects = groups.flatMap((g) => g.effects);
      tally.effects += effects.length;
      if (child(xml, NS.p, 'timing')) tally.effectsNoAc += effects.length;
      tally.iterate += effects.filter((e) => e.iterate).length;
      tally.interactive += timeline?.interactive?.length ?? 0;
      tally.mediaNodes += media.length;
      tally.build += Object.keys(timeline?.build ?? {}).length;
      for (const e of effects) {
        inc(tally.classes, e.class);
        for (const b of e.behaviors) {
          inc(tally.behaviors, b.type);
          if (b.tmFilter) tally.tmFilter++;
        }
        if (e.tmFilter) tally.tmFilter++;
      }
      inc(tally.transitions, tr.transition?.type ?? 'none');
      if (tr.transition) inc(tally.msSource, `${tr.transition.type}:${tr.transition.msSource ?? 'explicit'}`);
      // Duração gravada pelo PowerPoint (Pedido 9 da seção T04): `p14:dur` × `spd`, direto do XML.
      const trEl = tr.transition ? findTransition(xml) : undefined;
      if (trEl && tr.transition) {
        const dur = attr(trEl, 'dur', NS.p14);
        const spd = attr(trEl, 'spd') ?? 'fast';
        if (dur === undefined) inc(tally.durMissing, `${tr.transition.type}:${spd}`);
        else {
          inc(tally.durExplicit, `${tr.transition.type}:${dur}`);
          if (spd !== spdBucket(Number(dur))) tally.spdBucketMismatch.push(`${sid}: dur=${dur} spd=${spd}`);
        }
      }
      if (!tr.advance.onClick) tally.advClick0++;
      if (tr.advance.afterMs !== undefined) tally.advTm++;

      // O slide montado com o resultado passa no validador do formato.
      const refs = new Set<ObjectId>();
      for (const e of effects) {
        refs.add(e.target.object);
        for (const b of e.behaviors as Behavior[]) if (b.target) refs.add(b.target.object);
      }
      for (const q of timeline?.interactive ?? []) refs.add(q.trigger);
      for (const k of Object.keys(timeline?.build ?? {})) refs.add(k);
      const slide: Slide = {
        id: sid,
        hidden: false,
        background: { type: 'none' },
        objects: [...refs].map((oid) => ({ id: oid, name: oid, kind: 'hotspot' as const, x: 0, y: 0, w: 1, h: 1 })),
        ...(timeline ? { timeline: timeline as Timeline } : {}),
        ...(tr.transition ? { transition: tr.transition } : {}),
        advance: tr.advance,
      };
      const v = validateSlide(slide);
      if (!v.ok) tally.invalid.push(`${sid}: ${v.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`);
    }
  } finally {
    await pkg.close();
  }
  for (const w of ctx.warnings.list) inc(tally.warnings, w.code);
  tally.ms = Math.round(performance.now() - t0);
  return tally;
}

describe.skipIf(!AVAILABLE)('IMPORTER-TIMING com os 6 originais (contagens × censo)', () => {
  it('efeitos, comportamentos, iterate, transições, avanço, sequências interativas e tmFilter', async () => {
    const tallies: Tally[] = [];
    for (const key of KEYS) {
      const src = SOURCES.find((s) => s.key === key);
      expect(src, key).toBeDefined();
      tallies.push(await measure(src!));
    }
    const sum = (f: (t: Tally) => number): number => tallies.reduce((n, t) => n + f(t), 0);
    const merge = (f: (t: Tally) => Record<string, number>): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const t of tallies) for (const [k, v] of Object.entries(f(t))) inc(out, k, v);
      return out;
    };
    const behaviors = merge((t) => t.behaviors);
    const classes = merge((t) => t.classes);
    const transitions = merge((t) => t.transitions);
    const msSource = merge((t) => t.msSource);
    const warnings = merge((t) => t.warnings);
    const raw = merge((t) => t.raw);
    const durExplicit = merge((t) => t.durExplicit);
    const durMissing = merge((t) => t.durMissing);

    // Relatório medido (vai para o CONTRACT.md / relatório da tarefa).
    console.log(
      JSON.stringify(
        {
          perFile: Object.fromEntries(
            KEYS.map((k, i) => {
              const t = tallies[i]!;
              return [k, { effects: t.effects, effectsNoAc: t.effectsNoAc, iterate: t.iterate, ms: t.ms }];
            }),
          ),
          behaviors,
          classes,
          transitions,
          msSource,
          advClick0: sum((t) => t.advClick0),
          advTm: sum((t) => t.advTm),
          interactive: sum((t) => t.interactive),
          tmFilter: sum((t) => t.tmFilter),
          mediaNodes: sum((t) => t.mediaNodes),
          build: sum((t) => t.build),
          raw,
          sounds: sum((t) => t.sounds),
          warnings,
          durExplicit,
          durMissing,
        },
        null,
        1,
      ),
    );

    expect(tallies.flatMap((t) => t.invalid)).toEqual([]);
    // Efeitos: = censo nos slides com `p:timing` direto; + os 2 slides em AlternateContent (ep2).
    expect(tallies.map((t) => t.effectsNoAc)).toEqual(CENSUS.effects);
    expect(tallies.map((t) => t.effects)).toEqual(CENSUS.effects.map((n, i) => n + (i === 2 ? AC_DELTA.effects : 0)));
    expect(sum((t) => t.effects)).toBe(4215 + AC_DELTA.effects);
    expect(tallies.map((t) => t.iterate)).toEqual(CENSUS.iterate);
    expect(behaviors).toEqual({
      ...CENSUS.behaviors,
      anim: CENSUS.behaviors.anim + AC_DELTA.anim,
      set: CENSUS.behaviors.set + AC_DELTA.set,
      animMotion: CENSUS.behaviors.animMotion + AC_DELTA.animMotion,
    });
    expect(classes).toEqual({
      ...CENSUS.classes,
      entr: CENSUS.classes.entr + AC_DELTA.entr,
      path: CENSUS.classes.path + AC_DELTA.path,
    });
    expect(transitions).toEqual(CENSUS.transitions);
    // Sem `p14:dur`: 185 Morph (typeDefault) e 180 fade (speed: 138 slow + 40 fast + 2 med).
    // A precedência normativa de `Transition` dá 2 s às 185 Morph; os números abaixo indicam que o
    // PowerPoint usa o `spd` (Pedido 9 da seção T04 do CONTRACT): se a regra mudar, estas linhas mudam.
    expect(msSource['morph:typeDefault']).toBe(185);
    expect(msSource['morph:explicit']).toBe(66);
    expect(msSource['fade:speed']).toBe(180);
    // Evidência do Pedido 9, direto do XML: (1) dos 1 985 `p14:dur` explícitos, NENHUM vale 500, 750
    // ou 1 000 (os valores nominais do `spd`), embora 700 (o padrão do Esmaecer) apareça 150 vezes;
    // (2) o `spd` gravado é sempre a faixa da duração (`spdBucket`); (3) o Morph de 2 s (o "padrão do
    // tipo") é gravado EXPLÍCITO 23 vezes. Leitura: o PowerPoint omite `p14:dur` quando a duração é
    // exatamente a do `spd`, em qualquer tipo.
    const byDur = (ms: number): number =>
      Object.entries(durExplicit).reduce((n, [k, v]) => n + (k.endsWith(`:${ms}`) ? v : 0), 0);
    expect(Object.values(durExplicit).reduce((a, b) => a + b, 0)).toBe(1985);
    expect([500, 750, 1000].map(byDur)).toEqual([0, 0, 0]);
    expect(byDur(700)).toBe(150);
    expect(tallies.flatMap((t) => t.spdBucketMismatch)).toEqual([]);
    expect(durExplicit['morph:2000']).toBe(23);
    expect(durMissing).toMatchObject({
      'morph:fast': 108,
      'morph:slow': 55,
      'morph:med': 22,
      'fade:slow': 138,
      'fade:fast': 40,
      'fade:med': 2,
    });
    expect(sum((t) => t.advClick0)).toBe(CENSUS.advClick0);
    expect(sum((t) => t.advTm)).toBe(CENSUS.advTm);
    expect(sum((t) => t.interactive)).toBe(CENSUS.interactive);
    expect(sum((t) => t.tmFilter)).toBe(12);
    expect(sum((t) => t.mediaNodes)).toBe(CENSUS.mediaNodes);
    // O único som de transição dos 6 jogos (ep2) vira asset; 3 263 bldP = 3 178 objetos (grpId repetido).
    expect(sum((t) => t.sounds)).toBe(1);
    expect(sum((t) => t.build)).toBe(3178);
    // Avisos esperados: 71 transições exóticas, 1 grupo "ao clicar", 1 filtro wedge, 1 som e as 9
    // aproximações de p14:bounceEnd dos 2 slides em AlternateContent.
    expect(warnings).toEqual({
      'transition.approx': 71,
      'transition.sound': 1,
      'anim.clickInKiosk': 1,
      'anim.filterApprox': 1,
      'anim.approx': 9,
    });
    // Nenhum efeito/comportamento descartado nem `unsupported` nos jogos reais.
    expect(behaviors['unsupported']).toBeUndefined();
  }, 120_000);
});

// ---------------------------------------------------------------------------
// Typewriter importado × tempos que o PRÓPRIO PowerPoint gravou
// ---------------------------------------------------------------------------

/**
 * Oráculo de FORMATO §7.3 (a referência implementada é `effectNaturalDuration` do runtime, que o
 * importador não importa): D = max(delay + dur × repeat × (autoReverse ? 2 : 1)); `repeat`
 * indefinido conta 1, `dur` indefinido conta 0.
 */
function naturalDuration(behaviors: readonly Behavior[]): number {
  let d = 0;
  for (const b of behaviors) {
    const dur = b.dur === 'indefinite' ? 0 : b.dur;
    const reps = typeof b.repeat === 'number' ? b.repeat : 1;
    d = Math.max(d, b.delay + dur * reps * (b.autoReverse ? 2 : 1));
  }
  return d;
}

/**
 * Como contar as LETRAS de um typewriter: `normative` = FORMATO §7.3 (grafemas não-brancos,
 * `countIterationUnits`); `codePoints` = o que o PowerPoint faz (code points não-brancos: o
 * seletor de variação U+FE0F de um emoji conta como letra; UTF-16 não — U+1F501 conta 1).
 */
type LetterRule = 'normative' | 'codePoints';

function letterCount(paragraphs: readonly Paragraph[], rule: LetterRule): number {
  if (rule === 'normative') return countIterationUnits(paragraphs, 'letter');
  return paragraphs.reduce(
    (n, p) => n + [...p.runs.map((r) => r.text).join('')].filter((c) => !/\s/u.test(c)).length,
    0,
  );
}

/** Duração total de um efeito pela regra normativa (iterate: início da parte i = i × intervalo). */
function effectSpan(e: Effect, objects: ReadonlyMap<ObjectId, SceneObject>, rule: LetterRule): number {
  const d = naturalDuration(e.behaviors);
  if (!e.iterate || e.iterate.type === 'element') return d;
  const o = objects.get(e.target.object);
  let paragraphs = o && o.kind === 'shape' ? (o.text?.paragraphs ?? []) : [];
  if (e.target.paragraphs) paragraphs = paragraphs.slice(e.target.paragraphs[0], e.target.paragraphs[1] + 1);
  const n = e.iterate.type === 'letter' ? letterCount(paragraphs, rule) : countIterationUnits(paragraphs, 'word');
  const interval = 'ms' in e.iterate.interval ? e.iterate.interval.ms : e.iterate.interval.fraction * d;
  return Math.max(0, n - 1) * interval + d;
}

/**
 * Divergências CONHECIDAS entre a regra normativa de LETRA (grafemas) e o PowerPoint (code
 * points), por `<slide> cTn <id do efeito "após o anterior">`. Medido: no salve.s456 o typewriter
 * anterior tem 21 grafemas = 33 code points (emoji com U+FE0F), 25 ms por letra → o PowerPoint
 * gravou o efeito seguinte (sem atraso próprio) (33 − 21) × 25 = 300 ms depois do fim normativo.
 * O Pedido 7 da seção T04 do CONTRACT pede ao arquiteto a decisão da regra; se ela passar a code
 * points, esta lista esvazia (o teste continua verde). Qualquer divergência NOVA falha.
 */
const KNOWN_LETTER_DIVERGENCES: ReadonlySet<string> = new Set(['salve.s456 cTn 11']);

const SALVE = existsSync(GAMES)
  ? (JSON.parse(readFileSync(GAMES, 'utf8')) as Record<string, { title?: string; sources?: { file: string }[] }>)[
      'salve'
    ]
  : undefined;
const SALVE_FILE = SALVE?.sources?.[0]?.file;

describe.skipIf(!SALVE_FILE || !existsSync(SALVE_FILE))(
  'typewriter importado × tempos gravados pelo PowerPoint',
  () => {
    // No Salve, as falas "Expandir" por letra são seguidas por um efeito "após o anterior": o atraso
    // desse efeito é o fim do typewriter CALCULADO PELO POWERPOINT. Com os dados importados (atraso
    // absoluto + iterate do T04, letras do texto do T03) e a regra normativa (FORMATO §7.3), o fim
    // calculado tem de bater EXATAMENTE — salvo as divergências conhecidas de contagem de letras
    // (`KNOWN_LETTER_DIVERGENCES`), que contando code points também batem.
    it('efeito "após o anterior" depois de um typewriter começa no fim calculado pela regra normativa', async () => {
      const r = await importProject({
        projectId: 'salve',
        title: SALVE?.title ?? 'salve',
        sources: [{ chapter: 'salve', file: SALVE_FILE as string }],
        outDir: join(tmpdir(), 'vnbobo-t04-nao-grava'),
        profile: loadProfile('salve'),
        write: false,
      });
      let afterTypewriter = 0;
      const exact: Record<LetterRule, number> = { normative: 0, codePoints: 0 };
      const mismatch: Record<LetterRule, Map<string, number>> = { normative: new Map(), codePoints: new Map() };
      for (const s of r.sections.flatMap((f) => f.slides)) {
        const objects = new Map<ObjectId, SceneObject>();
        forEachObject(s.objects, (o) => objects.set(o.id, o));
        for (const g of [...(s.timeline?.main ?? []), ...(s.timeline?.interactive ?? []).flatMap((q) => q.groups)])
          for (const rule of ['normative', 'codePoints'] as const) {
            let end = 0;
            let typewriter = false;
            for (const e of g.effects) {
              if (e.start === 'after' && typewriter) {
                if (rule === 'normative') afterTypewriter++;
                if (Math.abs(e.delay - end) < 1) exact[rule]++;
                else mismatch[rule].set(`${s.id} cTn ${e.id ?? '?'}`, Math.round(e.delay - end));
              }
              if (e.repeat === 'indefinite' || e.behaviors.some((b) => b.repeat === 'indefinite')) break;
              if (e.iterate && e.iterate.type !== 'element') typewriter = true;
              end = Math.max(end, e.delay + effectSpan(e, objects, rule));
            }
          }
      }
      const normative = Object.fromEntries(mismatch.normative);
      console.log(JSON.stringify({ afterTypewriter, exact, normative }));
      expect(afterTypewriter).toBeGreaterThan(600);
      // Regra normativa: só as divergências conhecidas (medidas: salve.s456 cTn 11, +300 ms).
      expect(Object.keys(normative).filter((k) => !KNOWN_LETTER_DIVERGENCES.has(k))).toEqual([]);
      // Contando code points (o que o PowerPoint faz), TODOS batem — inclusive as conhecidas.
      expect(Object.fromEntries(mismatch.codePoints)).toEqual({});
      expect(exact.codePoints).toBe(afterTypewriter);
      expect(exact.normative + mismatch.normative.size).toBe(afterTypewriter);
    }, 120_000);
  },
);
