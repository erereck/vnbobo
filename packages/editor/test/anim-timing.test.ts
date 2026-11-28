// @vitest-environment node
/**
 * E10 — TEMPOS do Painel de Animação (`src/animation/timing.ts`): Atraso RELATIVO ↔ `delay` ABSOLUTO.
 *
 * - sintético: a regra dos aglomerados ("Após o Anterior" começa no fim do aglomerado de antes,
 *   inclusive depois de um typewriter — a conta do FORMATO §7.3), ida e volta, reagrupar por "Ao
 *   Clicar";
 * - real (`skipIf`, cópia): `relayoutGroup` com os Atrasos lidos do XML do PowerPoint
 *   (`local/extract/sub_ep3/raw`, o `p:cond delay` de cada efeito) reproduz os `delay` absolutos que o
 *   importador somou, em TODOS os grupos do ep3; e a ida e volta absoluto → relativo → absoluto é exata
 *   em todos os grupos dos 3 jogos.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Effect, EffectGroup, Project, SectionFile, ShapeObject, Slide } from '@vnbobo/format';
import { afterAll, describe, expect, it } from 'vitest';
import {
  fromItems,
  relativeDelays,
  relayoutGroup,
  sequenceTimings,
  spanFor,
  toItems,
} from '../src/animation/timing.ts';
import { LOCAL_PROJECTS, REPO_ROOT } from './support.ts';

const fade = (id: string, start: Effect['start'], delay: number, dur = 500): Effect => ({
  target: { object: id },
  class: 'entr',
  presetId: 10,
  presetSubtype: 0,
  start,
  delay,
  behaviors: [
    { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
    { type: 'animEffect', filter: 'fade', transition: 'in', delay: 0, dur },
  ],
});

const text = (id: string, t: string): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x: 0,
  y: 0,
  w: 100,
  h: 50,
  geometry: { preset: 'rect' },
  fill: { type: 'none' },
  text: {
    insets: { l: 0, t: 0, r: 0, b: 0 },
    anchor: 't',
    wrap: true,
    autofit: 'none',
    paragraphs: [{ runs: [{ text: t, font: 'Arial', size: 20, color: '#000000' }] }],
  },
});

/** O typewriter do SUB: Zoom por letra, 250 ms por letra, 10 %. */
const typewriter = (id: string, start: Effect['start'], delay: number, dur = 250): Effect => ({
  target: { object: id },
  class: 'entr',
  presetId: 23,
  presetSubtype: 16,
  start,
  delay,
  iterate: { type: 'letter', interval: { fraction: 0.1 } },
  behaviors: [
    { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
    {
      type: 'anim',
      attr: 'ppt_w',
      calc: 'lin',
      valueType: 'num',
      delay: 0,
      dur,
      fill: 'hold',
      keyframes: [
        { t: 0, value: 0 },
        { t: 1, value: '#ppt_w' },
      ],
    },
  ],
});

function slideWith(objects: Slide['objects'], groups: EffectGroup[]): Slide {
  return {
    id: 's.s1',
    hidden: false,
    background: { type: 'solid', color: '#FFFFFF' },
    objects,
    advance: { onClick: false },
    timeline: { main: groups },
  };
}

describe('Atraso relativo ↔ absoluto (regra dos aglomerados)', () => {
  it('"Após o Anterior" depois de um typewriter começa no fim calculado (FORMATO §7.3: 28 letras → 925 ms)', () => {
    // 28 letras não brancas (os espaços não contam), 250 ms, 10 % → a última começa em 675 e acaba em 925
    const fala = text('s.s1/2', 'abcdefghij klmnopqrst uvwxyzab');
    const slide = slideWith([fala, text('s.s1/3', 'x')], []);
    const span = spanFor(slide);
    const g: EffectGroup = {
      trigger: 'auto',
      effects: [typewriter('s.s1/2', 'with', 0), fade('s.s1/3', 'after', 0)],
    };
    expect(span(g.effects[0] as Effect)).toBe(925);
    const out = relayoutGroup(g, [0, 0], span);
    expect(out.effects.map((e) => e.delay)).toEqual([0, 925]);
    // com Atraso de 250 no 2º: 1.175; e o relativo lido de volta é 250
    const out2 = relayoutGroup(g, [0, 250], span);
    expect(out2.effects[1]?.delay).toBe(1175);
    expect(relativeDelays(out2.effects, span)).toEqual([0, 250]);
  });

  it('"Com o Anterior" entra no aglomerado de quem vem antes; o fim do aglomerado é o maior fim', () => {
    const slide = slideWith([text('a', 'x'), text('b', 'x'), text('c', 'x'), text('d', 'x')], []);
    const span = spanFor(slide);
    const g: EffectGroup = {
      trigger: 'auto',
      effects: [
        fade('a', 'with', 0, 500),
        fade('b', 'after', 0, 300),
        fade('c', 'with', 0, 1000),
        fade('d', 'after', 0, 100),
      ],
    };
    // a: 0–500 · b: 500–800 (após a) · c: com b, 500–1500 · d: após o aglomerado b+c = 1500
    const out = relayoutGroup(g, [0, 0, 0, 0], span);
    expect(out.effects.map((e) => e.delay)).toEqual([0, 500, 500, 1500]);
    // atrasos: c com +200 → 700–1700; d após = 1700
    const out2 = relayoutGroup(g, [0, 0, 200, 0], span);
    expect(out2.effects.map((e) => e.delay)).toEqual([0, 500, 700, 1700]);
    expect(relativeDelays(out2.effects, span)).toEqual([0, 0, 200, 0]);
  });

  it('ida e volta é identidade (efeito que não muda = mesmo objeto)', () => {
    const slide = slideWith([text('a', 'x'), text('b', 'x')], []);
    const span = spanFor(slide);
    const g: EffectGroup = { trigger: 'auto', effects: [fade('a', 'with', 250), fade('b', 'after', 900)] };
    const back = relayoutGroup(g, relativeDelays(g.effects, span), span);
    expect(back).toBe(g);
  });

  it('reagrupar: "Ao Clicar" abre um grupo click; voltar para "Com o Anterior" junta ao anterior', () => {
    const slide = slideWith([text('a', 'x'), text('b', 'x'), text('c', 'x')], []);
    const span = spanFor(slide);
    const groups: EffectGroup[] = [
      { trigger: 'auto', effects: [fade('a', 'with', 0), fade('b', 'after', 500), fade('c', 'after', 1000)] },
    ];
    const items = toItems(groups, span, false);
    expect(fromItems(items, span, false)).toEqual(groups);
    const clicked = items.map((it, i) => (i === 1 ? { ...it, effect: { ...it.effect, start: 'click' as const } } : it));
    const split = fromItems(clicked, span, false);
    expect(split.map((g) => g.trigger)).toEqual(['auto', 'click']);
    expect(split[1]?.effects.map((e) => [e.start, e.delay])).toEqual([
      ['click', 0],
      ['after', 500],
    ]);
    const merged = fromItems(
      toItems(split, span, false).map((it) => ({
        ...it,
        effect: { ...it.effect, start: it.effect.start === 'click' ? ('with' as const) : it.effect.start },
      })),
      span,
      false,
    );
    expect(merged.map((g) => g.trigger)).toEqual(['auto']);
    expect(merged[0]?.effects.map((e) => e.delay)).toEqual([0, 0, 500]);
  });

  it('numa sequência interativa todo grupo é um clique no gatilho', () => {
    const slide = slideWith([text('a', 'x')], []);
    const span = spanFor(slide);
    const groups = fromItems(toItems([{ trigger: 'click', effects: [fade('a', 'with', 0)] }], span, true), span, true);
    expect(groups).toEqual([{ trigger: 'click', effects: [fade('a', 'click', 0)] }]);
  });

  it('tempos do painel: grupos em fila (um clique depois do outro)', () => {
    const slide = slideWith([text('a', 'x'), text('b', 'x')], []);
    const span = spanFor(slide);
    const t = sequenceTimings(
      [
        { trigger: 'auto', effects: [fade('a', 'with', 0, 400)] },
        { trigger: 'click', effects: [fade('b', 'click', 100, 300)] },
      ],
      -1,
      span,
    );
    expect(t.map((x) => [x.start, x.end, x.rel])).toEqual([
      [0, 400, 0],
      [500, 800, 100],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Real: ep3 contra o XML do PowerPoint; ida e volta nos 3 jogos
// ---------------------------------------------------------------------------

const GAMES = ['subteste', 'salve', 'jantar'] as const;
const HAS_GAMES = GAMES.every((g) => existsSync(join(LOCAL_PROJECTS, g, 'project.json')));
const rawDir = (key: string): string => join(REPO_ROOT, 'local', 'extract', key, 'raw');
/** Os 6 originais (capítulo importado → dump do XML em `local/extract/<key>/raw`). */
const ORIGINALS = [
  { game: 'subteste', chapter: 'ep3', key: 'sub_ep3' },
  { game: 'subteste', chapter: 'menu', key: 'sub_main' },
  { game: 'subteste', chapter: 'ep1', key: 'sub_ep1' },
  { game: 'subteste', chapter: 'ep2', key: 'sub_ep2' },
  { game: 'salve', chapter: 'salve', key: 'salve' },
  { game: 'jantar', chapter: 'cap1', key: 'jantar' },
] as const;
const HAS_XML = HAS_GAMES && ORIGINALS.every((o) => existsSync(join(rawDir(o.key), 'ppt__presentation.xml')));
/**
 * Divergências CONHECIDAS na contagem de letras (FORMATO §7.3: o PowerPoint conta code points, a regra
 * conta grafemas; o efeito "após o anterior" seguinte começa até 300 ms antes — medido pelo T04).
 */
const KNOWN_LETTER_DIVERGENCES: ReadonlySet<string> = new Set(['salve.s456', 'ep2.s1714']);

let tmp: string | null = null;
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function copyGame(game: string): { project: Project; slides: Slide[] } {
  if (!tmp) tmp = mkdtempSync(join(tmpdir(), 'vnbobo-e10-timing-'));
  const dir = join(tmp, game);
  if (!existsSync(dir)) {
    cpSync(join(LOCAL_PROJECTS, game, 'project.json'), join(dir, 'project.json'));
    cpSync(join(LOCAL_PROJECTS, game, 'chapters'), join(dir, 'chapters'), { recursive: true });
  }
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const slides = project.chapters.flatMap((c) =>
    c.sections.flatMap((s) => (JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile).slides),
  );
  return { project, slides };
}

/** sldId → atrasos relativos de cada efeito (`cTn id` → `p:cond delay`) e o `nodeType`. */
function xmlDelays(key: string): Map<number, Map<number, { delay: number; node: string }>> {
  const RAW = rawDir(key);
  const pres = readFileSync(join(RAW, 'ppt__presentation.xml'), 'utf8');
  const rels = readFileSync(join(RAW, 'ppt___rels__presentation.xml.rels'), 'utf8');
  const target = new Map<string, string>();
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0])?.[1];
    const t = /Target="([^"]+)"/.exec(m[0])?.[1];
    if (id && t) target.set(id, t);
  }
  const out = new Map<number, Map<number, { delay: number; node: string }>>();
  const files = new Set(readdirSync(RAW));
  for (const m of pres.matchAll(/<p:sldId id="(\d+)" r:id="([^"]+)"\/>/g)) {
    const part = target.get(m[2] as string);
    if (!part) continue;
    const file = `ppt__${part.replaceAll('/', '__')}`;
    if (!files.has(file)) continue;
    const xml = readFileSync(join(RAW, file), 'utf8');
    const map = new Map<number, { delay: number; node: string }>();
    for (const e of xml.matchAll(/<p:cTn id="(\d+)"([^>]*)><p:stCondLst><p:cond delay="([^"]+)"/g)) {
      const attrs = e[2] as string;
      const node = /nodeType="([^"]+)"/.exec(attrs)?.[1] ?? '';
      if (!/presetClass=/.test(attrs) && !/^(click|with|after)Effect$/.test(node)) continue;
      map.set(Number(e[1]), { delay: Number(e[3]), node });
    }
    out.set(Number(m[1]), map);
  }
  return out;
}

describe.skipIf(!HAS_XML)('jogos reais (cópia) contra o XML do PowerPoint', { timeout: 300_000 }, () => {
  for (const o of ORIGINALS) {
    const title =
      o.chapter === 'ep3'
        ? 'relayoutGroup com os Atrasos do XML reproduz os delay gravados em TODOS os grupos do ep3'
        : `${o.game}/${o.chapter}: relayoutGroup com os Atrasos do XML reproduz os delay gravados`;
    it(title, () => {
      const { project, slides } = copyGame(o.game);
      const inChapter = new Set(
        project.chapters.find((c) => c.id === o.chapter)?.sections.flatMap((s) => s.slides) ?? [],
      );
      const xml = xmlDelays(o.key);
      const stats = {
        groups: 0,
        effects: 0,
        after: 0,
        offsetGroups: 0,
        missing: 0,
        known: 0,
        mismatches: [] as string[],
      };
      for (const slide of slides) {
        if (!inChapter.has(slide.id) || !slide.timeline) continue;
        const sld = slide.origin?.sldId;
        const map = sld !== undefined ? xml.get(sld) : undefined;
        expect(map, `XML de ${slide.id}`).toBeDefined();
        const span = spanFor(slide);
        const groups = [...slide.timeline.main, ...(slide.timeline.interactive ?? []).flatMap((q) => q.groups)];
        for (const g of groups) {
          stats.groups++;
          const rel = g.effects.map((e) => {
            const x = e.id !== undefined ? map?.get(e.id) : undefined;
            if (!x) stats.missing++;
            return x?.delay ?? 0;
          });
          // início do 1º aglomerado (o `p:cond` do grupo/sub-par) — o resto sai da regra
          const offset = (g.effects[0]?.delay ?? 0) - (rel[0] ?? 0);
          if (offset) stats.offsetGroups++;
          let first = true;
          const shifted = g.effects.map((e, i) => {
            if (i > 0 && e.start !== 'with') first = false;
            return first ? (rel[i] as number) + offset : (rel[i] as number);
          });
          const out = relayoutGroup(g, shifted, span);
          g.effects.forEach((e, i) => {
            stats.effects++;
            if (e.start === 'after') stats.after++;
            const got = out.effects[i]?.delay ?? NaN;
            if (Math.abs(got - e.delay) <= 0.5) return;
            if (KNOWN_LETTER_DIVERGENCES.has(slide.id)) stats.known++;
            else stats.mismatches.push(`${slide.id} #${e.id}: ${got} ≠ ${e.delay}`);
          });
        }
      }
      console.log(
        `[E10] ${o.key} × XML: ${stats.groups} grupos, ${stats.effects} efeitos (${stats.after} "após o anterior"), ` +
          `${stats.offsetGroups} grupos com início ≠ 0, ${stats.missing} sem cTn no XML, ` +
          `${stats.known} divergências conhecidas (letras), ${stats.mismatches.length} divergências`,
      );
      expect(stats.missing).toBe(0);
      expect(stats.mismatches).toEqual([]);
    });
  }
});

describe.skipIf(!HAS_GAMES)(
  '3 jogos reais (cópia): absoluto → relativo → absoluto é exato',
  { timeout: 300_000 },
  () => {
    for (const game of GAMES) {
      it(`${game}: todos os grupos`, () => {
        const { slides } = copyGame(game);
        let groups = 0;
        let negative = 0;
        const bad: string[] = [];
        for (const slide of slides) {
          if (!slide.timeline) continue;
          const span = spanFor(slide);
          for (const g of [...slide.timeline.main, ...(slide.timeline.interactive ?? []).flatMap((q) => q.groups)]) {
            groups++;
            const rel = relativeDelays(g.effects, span);
            if (rel.some((r) => r < 0)) negative++;
            if (relayoutGroup(g, rel, span) !== g) bad.push(slide.id);
          }
        }
        console.log(
          `[E10] ${game}: ${groups} grupos, ida e volta exata; ${negative} com Atraso relativo negativo (dado incoerente)`,
        );
        expect(bad).toEqual([]);
      });
    }
  },
);
