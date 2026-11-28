/**
 * F5 — PROPRIEDADES do slide vinculado (FORMATO §5.3), com mundos SINTÉTICOS sorteados (semente
 * fixa, reproduzível). Três famílias de mundo: `plain` (só herança), `deco` (+ um layout de
 * decoração, sem vagas) e `vn` (+ layouts ADV/NVL/chat/balão/inline com vagas, máquina de escrever,
 * entradas, falas com personagens/expressões/lado/página nova/âncora/ajuste, `raster` e `identity`
 * nos objetos e um MUNDO sorteado — `world.objects`/`world.identities`).
 * 1. resolver(cadeia) = palco esperado (modelo ingênuo, escrito à parte, da regra normativa; nas
 *    vagas do `vn`, as invariantes de cada comportamento);
 * 2. o palco não depende da ordem/caminho em que os slides são resolvidos (nem do cache), inclusive
 *    o limite de saltos numa cadeia > 64;
 * 3. desvincular = congelar o resolvido: TODOS os slides do mundo (descendentes indiretos inclusive)
 *    ficam com o mesmo palco a menos dos IDs, a integridade não tem erro e o mundo do original (por
 *    ID e por identidade) chega à cópia — também numa 2ª desvinculação (cópia de cópia);
 * 4. excluir a base promovendo um dependente não muda o palco de ninguém, a menos dos objetos que
 *    voltam OCULTOS (`revived`, conferidos com os ocultos na comparação);
 * 5. "renomear" (remapear os IDs de uma família inteira — copiar uma sequência) preserva o palco.
 */
import { describe, expect, it } from 'vitest';
import {
  buildDependentsIndex,
  characterImage,
  chatMessageId,
  checkProjectIntegrity,
  collectDescendants,
  createSlideResolver,
  effectiveIdentity,
  effectiveOverrideOf,
  emptyProject,
  forEachObject,
  FormatError,
  INHERITANCE_MAX_DEPTH,
  InheritanceError,
  OVERRIDABLE_KEYS,
  pickHeir,
  promoteDependent,
  remapIds,
  resolveSlide,
  unlinkSlide,
  validateSlide,
  type Character,
  type DialogueLine,
  type Effect,
  type Fill,
  type LayoutDef,
  type LayoutEffect,
  type ObjectId,
  type ObjectOverride,
  type Project,
  type ResolvedSlide,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideId,
  type SlideLookup,
  type TextBody,
  type WorldOverride,
  type WorldState,
} from '../src/index.ts';

// ---------------------------------------------------------------------------
// Sorteio
// ---------------------------------------------------------------------------

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type R = () => number;
const int = (r: R, lo: number, hi: number): number => lo + Math.floor(r() * (hi - lo + 1));
const pick = <T>(r: R, xs: readonly T[]): T => xs[Math.floor(r() * xs.length)] as T;
const chance = (r: R, p: number): boolean => r() < p;
const IMG = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc'] as const;
const COLORS = ['#FF0000', '#00FF00', '#0000FF', '#FFFFFF'] as const;
const accept = { f5: 'accept' } as const;

const solid = (r: R): Fill => ({ type: 'solid', color: pick(r, COLORS) });
const body = (text: string, size = 12): TextBody => ({
  insets: { l: 0, t: 0, r: 0, b: 0 },
  anchor: 't' as const,
  wrap: true,
  autofit: 'none' as const,
  paragraphs: [{ runs: [{ text, font: 'X', size, color: '#000000' }] }],
});

class Ids {
  n = 100;
  next(slide: SlideId): ObjectId {
    return `${slide}/${this.n++}`;
  }
}

type Kind = 'plain' | 'deco' | 'vn';

function genObject(r: R, slide: SlideId, ids: Ids, kind: Kind, depth = 0): SceneObject {
  const base = {
    id: ids.next(slide),
    name: `o${int(r, 0, 9)}`,
    x: int(r, 0, 900),
    y: int(r, 0, 500),
    w: int(r, 1, 200),
    h: int(r, 1, 200),
    ...(kind === 'vn' && chance(r, 0.15) ? { identity: `c:o${ids.n}` } : {}),
  };
  const raster = (w: number, h: number) =>
    kind === 'vn' && chance(r, 0.2)
      ? {
          raster: {
            asset: pick(r, IMG),
            reason: 'decorativeFont' as const,
            ...(chance(r, 0.5) ? { box: { x: -2, y: -2, w: w + 4, h: h + 4 } } : {}),
          },
        }
      : {};
  const k = depth < 2 && chance(r, 0.2) ? 'group' : pick(r, ['shape', 'image', 'hotspot', 'shape'] as const);
  switch (k) {
    case 'group':
      return {
        ...base,
        kind: 'group',
        children: Array.from({ length: int(r, 1, 3) }, () => genObject(r, slide, ids, kind, depth + 1)),
        ...raster(base.w, base.h),
      };
    case 'image':
      return { ...base, kind: 'image', image: { asset: pick(r, IMG) }, ...(chance(r, 0.3) ? { flipH: true } : {}) };
    case 'hotspot':
      return { ...base, kind: 'hotspot', on: { click: [{ do: 'next' }] } };
    default:
      return {
        ...base,
        kind: 'shape',
        geometry: { preset: 'rect' },
        fill: solid(r),
        ...(chance(r, 0.5) ? { text: body(`t${int(r, 0, 99)}`) } : {}),
        ...(chance(r, 0.4) ? { line: { width: 1, fill: { type: 'solid', color: '#000000' } } } : {}),
        ...raster(base.w, base.h),
      };
  }
}

function genOverride(r: R): ObjectOverride {
  const ov: ObjectOverride = {};
  const n = int(r, 1, 3);
  for (let i = 0; i < n; i++) {
    const key = pick(r, OVERRIDABLE_KEYS);
    switch (key) {
      case 'x':
      case 'y':
        ov[key] = int(r, -50, 950);
        break;
      case 'w':
      case 'h':
        ov[key] = int(r, 0, 300);
        break;
      case 'rot':
        ov.rot = pick(r, [0, 90, 180, 45]);
        break;
      case 'flipH':
      case 'flipV':
      case 'hidden':
        ov[key] = chance(r, 0.5);
        break;
      case 'text':
        ov.text = chance(r, 0.2) ? null : body(`ov${int(r, 0, 99)}`);
        break;
      case 'image':
        ov.image = { asset: pick(r, IMG) };
        break;
      case 'fill':
        ov.fill = solid(r);
        break;
      case 'line':
        ov.line = chance(r, 0.3) ? null : { width: int(r, 1, 5), fill: { type: 'solid', color: pick(r, COLORS) } };
        break;
    }
  }
  return ov;
}

const allIds = (objects: readonly SceneObject[]): ObjectId[] => {
  const out: ObjectId[] = [];
  forEachObject(objects, (o) => out.push(o.id));
  return out;
};

// --- layouts e personagens do mundo `vn` (SINTÉTICOS) ---------------------------------

const FADE: LayoutEffect = {
  class: 'entr',
  presetId: 10,
  behaviors: [
    { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
    { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 250 },
  ],
};
const GROW: LayoutEffect = {
  class: 'entr',
  presetId: 53,
  behaviors: [
    { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
    { type: 'anim', attr: 'style.opacity', delay: 0, dur: 100, from: 0, to: 1 },
  ],
};
const shapeL = (id: ObjectId, x: number, y: number, w: number, h: number, extra: Partial<ShapeObject> = {}) =>
  ({
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#202020' },
    ...extra,
  }) as ShapeObject;
const white = (text: string, size = 14): TextBody => ({
  ...body(text, size),
  insets: { l: 4, t: 4, r: 4, b: 4 },
  paragraphs: [{ runs: [{ text, font: 'X', size, color: '#FFFFFF' }] }],
});

const DECO: LayoutDef = {
  id: 'deco',
  name: 'Decoração',
  objects: [
    shapeL('layout:deco/1', 0, 400, 960, 140, { fill: { type: 'solid', color: '#000000' } }),
    { id: 'layout:deco/2', name: 'Selo', kind: 'image', x: 10, y: 10, w: 50, h: 50, image: { asset: IMG[0] } },
  ],
};
const DECO_IDS = ['layout:deco/1', 'layout:deco/2'];

const VN_LAYOUTS: LayoutDef[] = [
  {
    id: 'adv',
    name: 'ADV',
    behavior: 'adv',
    objects: [
      shapeL('layout:adv/1', 20, 380, 920, 140, { line: { width: 2, fill: { type: 'solid', color: '#FFFFFF' } } }),
      shapeL('layout:adv/2', 40, 400, 880, 100, { fill: { type: 'none' }, text: white('Modelo') }),
      shapeL('layout:adv/3', 40, 340, 200, 40, { text: white('Nome', 16) }),
      { id: 'layout:adv/4', name: 'Retrato', kind: 'image', x: 20, y: 200, w: 120, h: 160, image: { asset: IMG[0] } },
      shapeL('layout:adv/5', 900, 490, 20, 20),
    ],
    slots: [
      { role: 'box', object: 'layout:adv/1', tint: 'line' },
      { role: 'dialogue', object: 'layout:adv/2' },
      { role: 'speaker', object: 'layout:adv/3', tint: 'text' },
      { role: 'portrait', object: 'layout:adv/4' },
      { role: 'advance', object: 'layout:adv/5' },
    ],
    typewriter: { letterMs: 30 },
    entrances: [
      { object: 'layout:adv/4', effect: FADE },
      { object: 'layout:adv/5', effect: FADE, after: 'text', delayMs: 100 },
    ],
  },
  {
    id: 'nvl',
    name: 'NVL',
    behavior: 'nvl',
    objects: [shapeL('layout:nvl/1', 40, 40, 880, 460, { text: white('Modelo') })],
    slots: [{ role: 'dialogue', object: 'layout:nvl/1' }],
    typewriter: { letterMs: 20, custom: GROW },
  },
  {
    id: 'chat',
    name: 'Chat',
    behavior: 'chat',
    objects: [shapeL('layout:chat/1', 300, 440, 300, 60, { text: white('msg') })],
    slots: [{ role: 'dialogue', object: 'layout:chat/1', tint: 'fill' }],
    area: { x: 280, y: 20, w: 400, h: 500 },
    gap: 6,
    typewriter: { letterMs: 10, effect: 'fade' },
  },
  {
    id: 'balao',
    name: 'Balão',
    behavior: 'balloon',
    objects: [
      shapeL('layout:balao/1', 100, 100, 200, 80, { text: white('balão'), geometry: { preset: 'wedgeRectCallout' } }),
    ],
    slots: [{ role: 'dialogue', object: 'layout:balao/1' }],
  },
  {
    id: 'inline',
    name: 'Inline',
    behavior: 'inline',
    objects: [shapeL('layout:inline/1', 40, 420, 880, 100, { text: white('x') })],
    slots: [{ role: 'dialogue', object: 'layout:inline/1' }],
    typewriter: { letterMs: 25 },
  },
];
const VN_LAYOUT_IDS = VN_LAYOUTS.map((l) => l.id);
const LAYOUT_OBJECT_IDS = [...DECO_IDS, ...VN_LAYOUTS.flatMap((l) => (l.objects ?? []).map((o) => o.id))];

const CHARS: Character[] = [
  {
    id: 'ana',
    name: 'Ana',
    color: '#FF8800',
    icon: IMG[1],
    sprites: { feliz: IMG[2], 'ep2/bravo': IMG[0], ep2: IMG[1] },
    side: 'left',
  },
  { id: 'beto', name: 'Beto', color: '#0088FF', side: 'right' },
];

function genLine(r: R, n: number, stageIds: readonly ObjectId[]): DialogueLine {
  const line: DialogueLine = { runs: [{ text: `fala ${n}`, ...(chance(r, 0.2) ? { bold: true } : {}) }] };
  if (chance(r, 0.3)) line.runs.push({ text: ' e mais', italic: true });
  const speaker = pick(r, ['ana', 'beto', undefined] as const);
  if (speaker) line.speaker = speaker;
  if (chance(r, 0.15)) line.name = '???';
  if (chance(r, 0.3)) line.expression = pick(r, ['feliz', 'ep2/bravo', 'ep2/feliz', 'nada']);
  if (chance(r, 0.2)) line.side = pick(r, ['left', 'right'] as const);
  if (chance(r, 0.15)) line.clear = true;
  if (stageIds.length && chance(r, 0.3)) line.anchor = pick(r, stageIds);
  if (chance(r, 0.15)) line.fit = { fontScale: 0.8, ...(chance(r, 0.5) ? { lineSpaceReduction: 0.1 } : {}) };
  return line;
}

interface World {
  kind: Kind;
  project: Project;
  slides: Map<SlideId, Slide>;
  order: SlideId[];
  lookup: SlideLookup;
  world: WorldState;
}

/**
 * Mundo sorteado: algumas raízes; cada slide novo herda de um anterior (cadeias e irmãos) com
 * sobrescritas, remoções e objetos próprios sorteados. `deco`: um layout de decoração (sem vagas)
 * em algumas raízes, com sobrescritas dele na cadeia. `vn`: layouts com vagas e falas.
 */
function genWorld(seed: number, n: number, kind: Kind = 'plain'): World {
  const r = mulberry32(seed);
  const ids = new Ids();
  const slides = new Map<SlideId, Slide>();
  const order: SlideId[] = [];
  const get: SlideLookup = (x) => slides.get(x);
  const layoutIds = kind === 'vn' ? ['deco', ...VN_LAYOUT_IDS] : kind === 'deco' ? ['deco'] : [];
  for (let i = 1; i <= n; i++) {
    const id = `c.s${i}`;
    const linked = i > 1 && chance(r, 0.75);
    const own = Array.from({ length: linked ? int(r, 0, 2) : int(r, 1, 4) }, () => genObject(r, id, ids, kind));
    const s: Slide = { id, hidden: false, background: { type: 'none' }, objects: own, advance: { onClick: false } };
    let stageIds: ObjectId[] = allIds(own);
    if (linked) {
      const from = pick(r, order);
      const fromIds = allIds(naiveStage(get, from));
      s.inherits = chance(r, 0.15) ? { from, ownBackground: true } : { from };
      if (s.inherits.ownBackground) s.background = solid(r);
      const overrides: Record<ObjectId, ObjectOverride> = {};
      const removed: ObjectId[] = [];
      for (const oid of fromIds) {
        if (chance(r, 0.25)) overrides[oid] = genOverride(r);
        else if (chance(r, 0.08)) removed.push(oid);
      }
      if (kind !== 'plain')
        for (const lid of chance(r, 0.5) ? LAYOUT_OBJECT_IDS : DECO_IDS)
          if (chance(r, kind === 'vn' ? 0.06 : 0.2))
            overrides[lid] = { x: int(r, 0, 900), ...(chance(r, 0.3) ? { hidden: chance(r, 0.5) } : {}) };
      if (Object.keys(overrides).length) s.overrides = overrides;
      if (removed.length) s.removed = removed;
      // timeline própria pode animar objeto herdado (pelo ID dele)
      const gone = new Set<ObjectId>();
      forEachObject(naiveStage(get, from), (o, anc) => {
        if (removed.includes(o.id) || anc.some((a) => removed.includes(a.id))) gone.add(o.id);
      });
      stageIds = [...fromIds.filter((x) => !gone.has(x)), ...stageIds];
      const anim = fromIds.find((x) => !removed.includes(x) && !gone.has(x));
      if (anim && chance(r, 0.3))
        s.timeline = {
          main: [
            {
              trigger: 'auto',
              effects: [
                {
                  target: { object: anim },
                  class: 'emph',
                  start: 'with',
                  delay: 0,
                  behaviors: [{ type: 'anim', attr: 'ppt_x', delay: 0, dur: 100, from: 0, to: 1 }],
                },
              ],
            },
          ],
        };
      if (layoutIds.length && chance(r, 0.1)) s.layout = chance(r, 0.4) ? null : pick(r, layoutIds);
    } else {
      s.background = solid(r);
      if (layoutIds.length && chance(r, 0.6)) s.layout = pick(r, layoutIds);
    }
    if (kind === 'vn' && chance(r, linked ? 0.6 : 0.5)) s.line = genLine(r, i, stageIds);
    slides.set(id, s);
    order.push(id);
  }
  const project = {
    ...emptyProject('p', 'P', 'c', 'c.s1'),
    characters: kind === 'vn' ? CHARS : [],
    ...(kind === 'deco' ? { layouts: [DECO] } : kind === 'vn' ? { layouts: [DECO, ...VN_LAYOUTS] } : {}),
  } as Project;
  // mundo sorteado: estado por ID (objetos do palco) e por identidade
  const world: WorldState = { objects: {}, identities: {} };
  const ov = (): WorldOverride => {
    const o: WorldOverride = {};
    if (chance(r, 0.6)) o.visible = chance(r, 0.5);
    if (chance(r, 0.4)) o.x = int(r, 0, 900);
    if (chance(r, 0.3)) o.text = `w${int(r, 0, 9)}`;
    return o;
  };
  for (const s of slides.values())
    forEachObject(s.objects, (o) => {
      if (chance(r, 0.3)) world.objects[o.id] = ov();
      if (o.identity && chance(r, 0.5)) world.identities[o.identity] = ov();
    });
  return { kind, project, slides, order, lookup: (x) => slides.get(x), world };
}

// ---------------------------------------------------------------------------
// Modelo ingênuo (oráculo) da regra normativa
// ---------------------------------------------------------------------------

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function applies(kind: SceneObject['kind'], key: string): boolean {
  if (['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV', 'hidden'].includes(key)) return true;
  if (key === 'text') return kind === 'shape';
  if (key === 'image') return kind === 'image';
  if (key === 'fill' || key === 'line') return ['shape', 'image', 'media'].includes(kind);
  return false;
}

/** Remove/sobrescreve; o `raster` fica `stale` quando a aparência muda (ou o tamanho de um raster com caixa). */
function patchNaive(
  list: SceneObject[],
  overrides: Record<string, ObjectOverride>,
  removed: Set<string>,
): { list: SceneObject[]; changed: boolean } {
  let changed = false;
  const out: SceneObject[] = [];
  for (const o of list) {
    if (removed.has(o.id)) {
      changed = true;
      continue;
    }
    const m = o as unknown as Record<string, unknown>;
    const raster = m['raster'] as { stale?: boolean; box?: unknown } | undefined;
    if (o.kind === 'group') {
      const k = patchNaive(o.children, overrides, removed);
      o.children = k.list;
      if (k.changed) {
        changed = true;
        if (raster) raster.stale = true;
      }
    }
    const ov = overrides[o.id];
    if (ov) {
      changed = true;
      for (const [k, v] of Object.entries(ov)) {
        if (!applies(o.kind, k)) continue;
        if (v === null) delete m[k];
        else m[k] = clone(v);
      }
      const looks = Object.keys(ov).some((k) => ['text', 'fill', 'line', 'image'].includes(k) && applies(o.kind, k));
      if (raster && (looks || (raster.box !== undefined && ('w' in ov || 'h' in ov)))) raster.stale = true;
    }
    out.push(o);
  }
  return { list: out, changed };
}

function naiveStage(get: SlideLookup, id: SlideId): SceneObject[] {
  const s = get(id) as Slide;
  if (!s.inherits) return clone(s.objects);
  const base = naiveStage(get, s.inherits.from);
  return [...patchNaive(base, s.overrides ?? {}, new Set(s.removed ?? [])).list, ...clone(s.objects)];
}

function naiveBackground(get: SlideLookup, id: SlideId): Fill {
  const s = get(id) as Slide;
  return s.inherits && !s.inherits.ownBackground ? naiveBackground(get, s.inherits.from) : s.background;
}

function naiveLayout(
  get: SlideLookup,
  id: SlideId,
): { layout: string | null; ov: Record<string, ObjectOverride>; removed: Set<string> } {
  const s = get(id) as Slide;
  const up = s.inherits ? naiveLayout(get, s.inherits.from) : { layout: null, ov: {}, removed: new Set<string>() };
  const layout = s.layout !== undefined ? s.layout : up.layout;
  // as sobrescritas do layout só descem enquanto o layout é o mesmo
  const sameLayout = up.layout === layout;
  const ov: Record<string, ObjectOverride> = sameLayout ? { ...up.ov } : {};
  for (const [k, v] of Object.entries(s.overrides ?? {})) if (k.startsWith('layout:')) ov[k] = { ...ov[k], ...v };
  const removed = new Set([
    ...(sameLayout ? up.removed : []),
    ...(s.removed ?? []).filter((x) => x.startsWith('layout:')),
  ]);
  return { layout, ov, removed };
}

function naiveObjects(get: SlideLookup, id: SlideId, layouts: readonly LayoutDef[]): SceneObject[] {
  const stage = naiveStage(get, id);
  const l = naiveLayout(get, id);
  const def = layouts.find((x) => x.id === l.layout);
  return def ? [...stage, ...patchNaive(clone(def.objects ?? []), l.ov, l.removed).list] : stage;
}

/** A página (NVL/chat) ou a fala (ADV…) que o slide mostra, pelo modelo: IDs dos slides das falas. */
function naivePage(get: SlideLookup, id: SlideId, layouts: readonly LayoutDef[]): SlideId[] {
  const L = naiveLayout(get, id).layout;
  const def = layouts.find((x) => x.id === L);
  const own = (get(id) as Slide).line ? [id] : [];
  if (!def || !['nvl', 'chat'].includes(def.behavior ?? 'adv')) return own;
  const out: SlideId[] = [];
  for (let cur: SlideId | undefined = id; cur !== undefined;) {
    const s = get(cur) as Slide;
    if (s.line) {
      out.unshift(cur);
      if (s.line.clear) break;
    }
    const parent: SlideId | undefined = s.inherits?.from;
    if (parent === undefined || naiveLayout(get, parent).layout !== L) break;
    cur = parent;
  }
  return out;
}

const texts = (o: SceneObject | undefined): string[] =>
  o?.kind === 'shape' ? (o.text?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join('')) : [];

/** As invariantes das vagas no mundo `vn` (o "oráculo" das vagas: o que cada comportamento promete). */
function checkSlots(w: World, id: SlideId, r: ResolvedSlide): void {
  const layouts = w.project.layouts ?? [];
  const def = layouts.find((l) => l.id === naiveLayout(w.lookup, id).layout);
  expect(
    r.lines.map((l) => l.slide),
    `${id}: página`,
  ).toEqual(naivePage(w.lookup, id, layouts));
  expect(r.line?.slide, `${id}: fala`).toBe((w.slides.get(id) as Slide).line ? id : undefined);
  if (!def?.slots) return;
  const behavior = def.behavior ?? 'adv';
  const objs = new Map<ObjectId, SceneObject>();
  for (const o of r.slide.objects) if (r.layoutObjects.has(o.id)) objs.set(o.id, o);
  const showing = r.line !== null || (['nvl', 'chat'].includes(behavior) && r.lines.length > 0);
  const label = (l: { name?: string; text: string }) => `${l.name !== undefined ? `${l.name}: ` : ''}${l.text}`;
  const fx: Effect[] = r.slide.timeline?.main.flatMap((g) => g.effects) ?? [];
  for (const slot of def.slots) {
    if (behavior === 'chat' && slot.role === 'dialogue') {
      // mensagens: a mais nova sempre está; cada uma com o texto da sua fala
      const present = r.lines.filter((l) => objs.has(chatMessageId(def.id, slot.object, l.slide)));
      if (r.lines.length) expect(present.at(-1)?.slide, `${id}: mensagem nova`).toBe(r.lines.at(-1)?.slide);
      for (const l of present) expect(texts(objs.get(chatMessageId(def.id, slot.object, l.slide)))).toEqual([l.text]);
      continue;
    }
    const o = objs.get(slot.object);
    if (!o) continue; // removido na cadeia
    if (!showing) {
      expect(o.hidden, `${id}: ${slot.object} sem fala`).toBe(true);
      continue;
    }
    switch (slot.role) {
      case 'dialogue':
        if (behavior === 'nvl') expect(texts(o), `${id}: NVL`).toEqual(r.lines.map(label));
        else if (r.line) expect(texts(o), `${id}: fala`).toEqual([behavior === 'inline' ? label(r.line) : r.line.text]);
        break;
      case 'speaker':
        if (!r.line || r.line.name === undefined) expect(o.hidden, `${id}: nome`).toBe(true);
        else if (!o.hidden) expect(texts(o)).toEqual([r.line.name]);
        break;
      case 'portrait': {
        const img = r.line ? characterImage(r.line.character, r.line.expression) : undefined;
        if (!img) expect(o.hidden, `${id}: retrato`).toBe(true);
        else if (o.kind === 'image' && !o.hidden) expect(o.image.asset).toBe(img);
        // W9: na forma só a imagem troca (o quadro do modelo fica) e o texto alternativo é o nome mostrado
        else if (o.kind === 'shape' && !o.hidden && slot.tint !== 'fill')
          expect(o.fill?.type === 'image' && o.fill.image.asset).toBe(img);
        if (img && !o.hidden && r.line?.name !== undefined) expect(o.alt, `${id}: alt do retrato`).toBeDefined();
        break;
      }
      default:
        break;
    }
  }
  // máquina de escrever: uma só, por letra, no texto NOVO (a mensagem nova no chat)
  const tw = fx.filter((e) => e.iterate?.type === 'letter');
  if (!r.line || !def.typewriter) expect(tw, `${id}: sem fala, sem máquina`).toHaveLength(0);
  else expect(tw.length, `${id}: máquina`).toBeLessThanOrEqual(1);
}

/** Normaliza para comparar palcos: chaves com o valor padrão; `dropHidden` tira os ocultos. */
function normalized(objects: readonly SceneObject[], drop: (o: SceneObject) => boolean = (o) => !!o.hidden): unknown {
  const walk = (list: readonly SceneObject[]): unknown[] =>
    list
      .filter((o) => !drop(o))
      .map((o) => {
        const c = clone(o) as unknown as Record<string, unknown>;
        for (const [k, d] of [
          ['rot', 0],
          ['flipH', false],
          ['flipV', false],
          ['hidden', false],
        ] as const)
          if (c[k] === d) delete c[k];
        // preenchimento "nenhum" numa imagem/mídia = sem preenchimento (o que a compensação grava)
        if ((o.kind === 'image' || o.kind === 'media') && o.fill?.type === 'none') delete c['fill'];
        if (o.kind === 'group') c['children'] = walk(o.children);
        return c;
      });
  return walk(objects);
}

function asProject(w: World, slides: Iterable<Slide>): { project: Project; section: SectionFile } {
  const list = [...slides];
  const section: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides: list };
  const project: Project = {
    ...w.project,
    start: list[0]?.id ?? 'c.s1',
    chapters: [
      {
        id: 'c',
        title: 'C',
        start: list[0]?.id ?? 'c.s1',
        sections: [{ id: 'main', title: 'M', file: 'chapters/c/main.json', slides: list.map((s) => s.id) }],
      },
    ],
    assets: Object.fromEntries(
      IMG.map((a) => [
        a,
        {
          kind: 'image' as const,
          mime: 'image/png',
          file: `assets/${a}.png`,
          bytes: 1,
          originalName: 'x.png',
          origin: [],
        },
      ]),
    ),
  };
  return { project, section };
}

const integrityErrors = (w: World, slides: Iterable<Slide>): string[] => {
  const { project, section } = asProject(w, slides);
  return checkProjectIntegrity(project, [section])
    .filter((i) => i.severity === 'error')
    .map((i) => `${i.path}: ${i.message}`);
};

// `F5_SEEDS=2000 npx vitest run --project format test/f5-properties.test.ts` para uma rodada longa
const SEEDS = Array.from({ length: Number(process.env['F5_SEEDS'] ?? 60) }, (_, i) => 1000 + i * 7919);
const KINDS: readonly Kind[] = ['plain', 'deco', 'vn'];
const kindOf = (seed: number): Kind => KINDS[seed % 3] as Kind;

describe('propriedade 1: resolver(cadeia) = palco esperado', () => {
  it.each(SEEDS)('mundo %i', (seed) => {
    const w = genWorld(seed, 14, kindOf(seed));
    const layouts = w.project.layouts ?? [];
    for (const id of w.order) {
      const r = resolveSlide(w.project, id, w.lookup);
      const naive = naiveObjects(w.lookup, id, layouts);
      if (w.kind === 'vn') {
        // o palco (fora do layout) = o modelo; as vagas = as invariantes do comportamento
        const stage = r.slide.objects.filter((o) => !r.layoutObjects.has(o.id));
        expect(stage, id).toEqual(naiveStage(w.lookup, id));
        checkSlots(w, id, r);
      } else expect(r.slide.objects, id).toEqual(naive);
      expect(r.slide.background, id).toEqual(naiveBackground(w.lookup, id));
      // todo resolvido é um slide novelo/1 válido e SEM campos da F5 (passa até com a guarda ligada)
      const v = validateSlide(r.slide, { f5: 'refuse' });
      expect(v.ok, `${id}: ${JSON.stringify(!v.ok && v.errors)}`).toBe(true);
      for (const k of ['inherits', 'line', 'overrides', 'removed', 'layout'])
        expect(k in r.slide, `${id}.${k}`).toBe(false);
      // os crus continuam válidos (o gerador só produz o que o formato aceita)
      const raw = validateSlide(w.slides.get(id), accept);
      expect(raw.ok, `${id}: ${JSON.stringify(!raw.ok && raw.errors)}`).toBe(true);
    }
    expect(integrityErrors(w, w.slides.values()), `integridade do mundo ${seed}`).toEqual([]);
  });
});

describe('propriedade 2: o palco não depende do caminho (ordem de resolução, cache)', () => {
  it.each(SEEDS.filter((_, i) => i % 3 === 0))('mundo %i', (seed) => {
    const w = genWorld(seed, 16, pick(mulberry32(seed), KINDS));
    const r = mulberry32(seed ^ 0xabcdef);
    const fresh = new Map(w.order.map((id) => [id, resolveSlide(w.project, id, w.lookup)] as const));
    const shuffled = [...w.order].sort(() => r() - 0.5);
    const cached = createSlideResolver(w.lookup);
    for (const id of shuffled) expect(cached.resolve(w.project, id), id).toEqual(fresh.get(id));
    // de novo, em outra ordem, com o cache quente: mesmas referências
    for (const id of [...shuffled].reverse()) expect(cached.resolve(w.project, id)).toBe(cached.resolve(w.project, id));
  });

  it.each(SEEDS.filter((_, i) => i % 6 === 0))(
    'cadeia > 64 saltos, mundo %i: o limite vale igual a frio e com cache',
    (seed) => {
      const r = mulberry32(seed);
      const n = int(r, INHERITANCE_MAX_DEPTH - 4, INHERITANCE_MAX_DEPTH + 20);
      const slides = new Map<SlideId, Slide>();
      slides.set('c.s0', {
        id: 'c.s0',
        hidden: false,
        background: { type: 'none' },
        objects: [],
        advance: { onClick: false },
      });
      for (let i = 1; i <= n; i++)
        slides.set(`c.s${i}`, {
          id: `c.s${i}`,
          hidden: false,
          inherits: { from: `c.s${i - 1}` },
          background: { type: 'none' },
          objects: [],
          advance: { onClick: false },
        });
      const project = { ...emptyProject('p', 'P', 'c', 'c.s0'), characters: [] } as Project;
      const lookup: SlideLookup = (x) => slides.get(x);
      const outcome = (f: () => unknown): string => {
        try {
          f();
          return 'ok';
        } catch (e) {
          return e instanceof InheritanceError ? e.problem : String(e);
        }
      };
      const cold = new Map([...slides.keys()].map((id) => [id, outcome(() => resolveSlide(project, id, lookup))]));
      const res = createSlideResolver(lookup);
      const warmUp = [...slides.keys()].sort(() => r() - 0.5).slice(0, int(r, 1, 10));
      for (const id of warmUp) outcome(() => res.resolve(project, id));
      for (const id of [...slides.keys()].sort(() => r() - 0.5))
        expect(
          outcome(() => res.resolve(project, id)),
          `${id} depois de ${warmUp.join(',')}`,
        ).toBe(cold.get(id));
    },
  );
});

/** Desfaz os IDs novos (e a linhagem acrescentada) para comparar com o antes. */
function unmapper(ids: ReadonlyMap<ObjectId, ObjectId>): (list: readonly SceneObject[]) => SceneObject[] {
  const back = new Map([...ids].map(([a, b]) => [b, a] as const));
  const unmap = (list: readonly SceneObject[]): SceneObject[] =>
    list.map((o) => {
      const old = back.get(o.id);
      const c = { ...o } as SceneObject;
      if (old !== undefined) {
        c.id = old;
        const rest = (c.aliases ?? []).slice(1);
        if (rest.length) c.aliases = rest;
        else delete c.aliases;
      }
      if (c.kind === 'group') c.children = unmap(c.children);
      return c;
    });
  return unmap;
}

const unmapTimeline = (ids: ReadonlyMap<ObjectId, ObjectId>, s: Slide): unknown =>
  remapIds({ ...s, objects: [] }, { objects: new Map([...ids].map(([a, b]) => [b, a] as const)) }).timeline;

const unlinkStats = { total: 0, refused: 0, double: 0 };

/**
 * Desvincula `id` em `slides` com TODOS os descendentes e confere: todo slide do mundo com o mesmo
 * palco (a menos dos IDs), integridade sem erro, mundo e identidade efetiva das cópias = as do
 * original. Devolve o mundo novo (ou `null` se a operação foi recusada pelo caso documentado).
 */
function checkUnlink(
  w: World,
  slides: Map<SlideId, Slide>,
  id: SlideId,
  mode: 'all' | 'inheritance',
  tag: string,
): Map<SlideId, Slide> | null {
  const lookup: SlideLookup = (x) => slides.get(x);
  const index = buildDependentsIndex(slides.values());
  const deps = collectDescendants(index, id).map((x) => slides.get(x) as Slide);
  const before = new Map([...slides.keys()].map((x) => [x, resolveSlide(w.project, x, lookup)] as const));
  const r = before.get(id) as ResolvedSlide;
  let n = 0;
  let u: ReturnType<typeof unlinkSlide>;
  unlinkStats.total++;
  try {
    u = unlinkSlide(w.project, id, lookup, { newObjectId: () => `${id}/9${n++}`, dependents: deps, mode });
  } catch (e) {
    // só as recusas documentadas: falas acumuladas (NVL/chat) que sumiriam
    expect(e, tag).toBeInstanceOf(FormatError);
    expect(String(e), tag).toMatch(/acumula|acumulada/);
    expect(r.behavior === 'nvl' || r.behavior === 'chat', tag).toBe(true);
    unlinkStats.refused++;
    return null;
  }
  expect(u.slide.inherits, tag).toBeUndefined();
  expect(validateSlide(u.slide, accept).ok, tag).toBe(true);
  const after = new Map(slides);
  after.set(id, u.slide);
  u.dependents.forEach((d) => after.set(d.id, d));
  const look: SlideLookup = (x) => after.get(x);
  const unmap = unmapper(u.ids);
  for (const x of after.keys()) {
    const was = before.get(x) as ResolvedSlide;
    const now = resolveSlide(w.project, x, look);
    expect(unmap(now.slide.objects), `${tag}: ${x}`).toEqual(was.slide.objects);
    expect(now.slide.background, `${tag}: ${x} fundo`).toEqual(was.slide.background);
    expect(unmapTimeline(u.ids, now.slide), `${tag}: ${x} timeline`).toEqual(
      remapIds({ ...was.slide, objects: [] }, {}).timeline,
    );
  }
  expect(integrityErrors(w, after.values()), tag).toEqual([]);
  // o mundo do original (por ID — o que as ações por ID gravam — e por identidade) chega à cópia;
  // a identidade efetiva (Morph regra 1) é a mesma
  const orig = new Map<ObjectId, SceneObject>();
  forEachObject(r.slide.objects, (o) => orig.set(o.id, o));
  const back = new Map([...u.ids].map(([a, b]) => [b, a] as const));
  forEachObject(u.slide.objects, (o) => {
    const old = back.get(o.id);
    if (old === undefined) return;
    const was = orig.get(old) as SceneObject;
    expect(effectiveIdentity(o), `${tag}: ${o.id}`).toBe(effectiveIdentity(was));
    expect(effectiveOverrideOf(w.world, o), `${tag}: mundo de ${o.id}`).toEqual(effectiveOverrideOf(w.world, was));
  });
  return after;
}

describe('propriedade 3: desvincular = congelar o resolvido (o mundo inteiro, descendentes indiretos inclusive)', () => {
  it.each(SEEDS.filter((_, i) => i % 2 === 0))('mundo %i', (seed) => {
    const w = genWorld(seed, 12, kindOf(seed));
    const r = mulberry32(seed ^ 0x5eed);
    for (const id of w.order) {
      const mode = chance(r, 0.25) ? 'inheritance' : 'all';
      const after = checkUnlink(w, w.slides, id, mode, `${seed}/${id}/${mode}`);
      if (!after) continue;
      // 2ª desvinculação: um dependente direto do congelado (que herda as CÓPIAS, com linhagem)
      const child = [...after.values()].find((s) => s.inherits?.from === id);
      if (child) {
        unlinkStats.double++;
        checkUnlink(w, after, child.id, 'all', `${seed}/${id}→${child.id}`);
      }
    }
  });

  it('resumo: quase nunca recusa (só NVL/chat que perderiam falas acumuladas) e a 2ª desvinculação roda', () => {
    expect(unlinkStats.total).toBeGreaterThan(0);
    if (process.env['F5_SEEDS'])
      console.info(`desvincular: ${unlinkStats.total}, recusados: ${unlinkStats.refused}, 2ª: ${unlinkStats.double}`);
    expect(unlinkStats.double).toBeGreaterThan(0);
    expect(unlinkStats.refused / unlinkStats.total).toBeLessThan(0.2);
  });
});

const promoteStats = { total: 0, refused: 0, revived: 0, staleOutside: 0 };

describe('propriedade 4: excluir a base promovendo um dependente não muda o palco de ninguém', () => {
  it.each(SEEDS)('mundo %i', (seed) => {
    const w = genWorld(seed, 14, kindOf(seed + 1));
    const deps = buildDependentsIndex(w.order.map((id) => w.slides.get(id) as Slide));
    let tested = 0;
    for (const [base, ds] of deps) {
      const heir = (seed % 2 ? pickHeir(w.lookup, base, ds) : ds[0]) as SlideId;
      let res: ReturnType<typeof promoteDependent>;
      promoteStats.total++;
      try {
        res = promoteDependent(w.project, w.lookup, base, heir, ds);
      } catch (e) {
        // único caso sem volta (documentado): um objeto removido numa base de cima voltaria a valer
        expect(String(e)).toMatch(/não dá para promover/);
        promoteStats.refused++;
        continue;
      }
      const after = new Map(w.slides);
      after.delete(base);
      after.set(heir, res.heir);
      for (const s of res.siblings) after.set(s.id, s);
      const look: SlideLookup = (x) => after.get(x);
      const H = w.slides.get(heir) as Slide;
      if (!H.removed?.length) expect(res.revived, `${base}→${heir}: nada removido, nada volta`).toEqual([]);
      if (res.revived.length) promoteStats.revived++;
      const revived = new Set(res.revived);
      // a família do herdeiro ANTES (depois da promoção os irmãos também herdam dele)
      const heirFamily = new Set([heir, ...collectDescendants(deps, heir)]);
      for (const id of after.keys()) {
        const was = resolveSlide(w.project, id, w.lookup);
        const now = resolveSlide(w.project, id, look);
        const tag = `${base}→${heir}: ${id}`;
        // com os OCULTOS: só os `revived` (ausentes antes, ocultos agora) podem aparecer — e só no herdeiro e família
        const wasIds = new Set<ObjectId>();
        forEachObject(was.slide.objects, (o) => wasIds.add(o.id));
        const appeared: ObjectId[] = [];
        const accumulating = was.behavior === 'nvl' || was.behavior === 'chat';
        forEachObject(now.slide.objects, (o) => {
          if (!wasIds.has(o.id) && !(accumulating && now.layoutObjects.has(o.id))) appeared.push(o.id);
        });
        for (const x of appeared) {
          expect(revived.has(x) && heirFamily.has(id), `${tag}: ${x} apareceu`).toBe(true);
          expect(findHidden(now.slide.objects, x), `${tag}: ${x} oculto`).toBe(true);
        }
        const drop = (o: SceneObject) => !wasIds.has(o.id) || (accumulating && was.layoutObjects.has(o.id));
        const dropWas = (o: SceneObject) => accumulating && was.layoutObjects.has(o.id);
        // limitações registradas (FORMATO §5.3.5): em NVL/chat a página muda (a fala da base sai) — compara o
        // palco; FORA da família do herdeiro, um raster que a mudança do herdeiro tornou `stale` fica `stale`
        // (o vetor, igual, é desenhado no lugar da imagem pronta) — só esse campo, e só de falso para verdadeiro
        const wasStale = new Map<ObjectId, boolean>();
        forEachObject(was.slide.objects, (o) => {
          if ((o.kind === 'shape' || o.kind === 'group') && o.raster) wasStale.set(o.id, !!o.raster.stale);
        });
        const relaxed = heirFamily.has(id) ? now.slide.objects : relaxStale(now.slide.objects, wasStale);
        if (relaxed !== now.slide.objects) promoteStats.staleOutside++;
        expect(normalized(relaxed, drop), tag).toEqual(normalized(was.slide.objects, dropWas));
        expect(now.slide.background, `${tag} fundo`).toEqual(was.slide.background);
      }
      for (const s of [res.heir, ...res.siblings]) {
        const v = validateSlide(s, accept);
        expect(v.ok, `${s.id}: ${JSON.stringify(!v.ok && v.errors)}`).toBe(true);
      }
      // nada fica órfão: a integridade do mundo novo não tem erros
      expect(integrityErrors(w, after.values()), `${base}→${heir}`).toEqual([]);
      tested++;
      if (tested >= 3) break;
    }
  });
});

/** Cópia em que o `raster.stale` que era falso antes volta a falso (a MESMA lista se nada muda). */
function relaxStale(objects: readonly SceneObject[], wasStale: ReadonlyMap<ObjectId, boolean>): readonly SceneObject[] {
  let changed = false;
  const walk = (list: readonly SceneObject[]): SceneObject[] =>
    list.map((o) => {
      let c = o;
      if ((c.kind === 'shape' || c.kind === 'group') && c.raster?.stale && wasStale.get(c.id) === false) {
        const { stale: _s, ...raster } = c.raster;
        c = { ...c, raster } as SceneObject;
        changed = true;
      }
      if (c.kind === 'group') c = { ...c, children: walk(c.children) };
      return c;
    });
  const out = walk(objects);
  return changed ? out : objects;
}

function findHidden(objects: readonly SceneObject[], id: ObjectId): boolean {
  let hidden = false;
  forEachObject(objects, (o, anc) => {
    if (o.id === id) hidden = !!o.hidden || anc.some((a) => a.hidden);
  });
  return hidden;
}

describe('propriedade 4 (resumo)', () => {
  it('a promoção quase nunca é recusada (só remoção de layout numa base de cima com o layout trocado no meio)', () => {
    expect(promoteStats.total).toBeGreaterThan(0);
    if (process.env['F5_SEEDS'])
      console.info(
        `promoções: ${promoteStats.total}, recusadas: ${promoteStats.refused}, com revived: ${promoteStats.revived}, raster stale fora da família: ${promoteStats.staleOutside}`,
      );
    expect(promoteStats.refused / promoteStats.total).toBeLessThan(0.05);
  });
});

describe('propriedade 5: copiar uma sequência (remapear todos os IDs da família) preserva o palco', () => {
  it.each(SEEDS.filter((_, i) => i % 3 === 0))('mundo %i', (seed) => {
    const w = genWorld(seed, 12, pick(mulberry32(seed + 7), KINDS));
    const slideMap = new Map(w.order.map((id, i) => [id, `k.s${i + 1}`] as const));
    const objMap = new Map<ObjectId, ObjectId>();
    let n = 1;
    for (const id of w.order)
      forEachObject((w.slides.get(id) as Slide).objects, (o) =>
        objMap.set(o.id, `${slideMap.get(id) as string}/${n++}`),
      );
    // as mensagens do chat têm ID derivado do slide: o "antes" remapeado usa o derivado do slide novo
    const msgMap = new Map(objMap);
    for (const l of w.project.layouts ?? [])
      if (l.behavior === 'chat')
        for (const slot of l.slots ?? [])
          for (const id of w.order)
            msgMap.set(
              chatMessageId(l.id, slot.object, id),
              chatMessageId(l.id, slot.object, slideMap.get(id) as SlideId),
            );
    const copy = new Map<SlideId, Slide>();
    for (const id of w.order) {
      const c = remapIds(w.slides.get(id) as Slide, { slides: slideMap, objects: objMap });
      copy.set(c.id, c);
    }
    for (const id of w.order) {
      const was = resolveSlide(w.project, id, w.lookup).slide;
      const now = resolveSlide(w.project, slideMap.get(id) as SlideId, (x) => copy.get(x)).slide;
      const mapped = remapIds(was, { slides: slideMap, objects: msgMap });
      expect(now.objects, id).toEqual(mapped.objects);
      expect(now.timeline, id).toEqual(mapped.timeline);
    }
  });
});

// ---------------------------------------------------------------------------
// Desempenho (números no CONTRACT do formato; `F5_PERF=1` imprime)
// ---------------------------------------------------------------------------

const ADV_LAYOUT = VN_LAYOUTS[0] as LayoutDef;
const NVL_LAYOUT = VN_LAYOUTS[1] as LayoutDef;
const perf = (label: string, ms: number): void => {
  if (process.env['F5_PERF']) console.info(`${label}: ${ms.toFixed(1)} ms`);
};

describe('desempenho', () => {
  const base: Slide = {
    id: 'c.s1',
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects: Array.from({ length: 50 }, (_, i) => shapeL(`c.s1/${i + 2}`, i, i, 10, 10)),
    advance: { onClick: false },
    layout: 'adv',
  };
  const project = {
    ...emptyProject('p', 'P', 'c', 'c.s1'),
    characters: CHARS,
    layouts: [ADV_LAYOUT, NVL_LAYOUT],
  } as Project;

  it('1.000 falas ADV (layout com vagas, máquina de escrever e entradas) sobre uma base de 50 objetos', () => {
    const slides = new Map<SlideId, Slide>([[base.id, base]]);
    for (let i = 2; i <= 1001; i++)
      slides.set(`c.s${i}`, {
        id: `c.s${i}`,
        hidden: false,
        inherits: { from: 'c.s1' },
        background: { type: 'none' },
        objects: [],
        advance: { onClick: false, tapAnywhere: true },
        overrides: { [`c.s1/${(i % 50) + 2}`]: { x: i } },
        line: { speaker: i % 2 ? 'ana' : 'beto', runs: [{ text: `Fala número ${i}, com umas palavras a mais.` }] },
      });
    const res = createSlideResolver((x) => slides.get(x));
    const t0 = performance.now();
    for (const id of slides.keys()) res.resolve(project, id);
    const cold = performance.now() - t0;
    const t1 = performance.now();
    for (const id of slides.keys()) res.resolve(project, id);
    const warm = performance.now() - t1;
    const { project: p, section } = asProject({ project } as World, slides.values());
    const t2 = performance.now();
    const issues = checkProjectIntegrity(p, [section]);
    const integrity = performance.now() - t2;
    perf('1.000 ADV a frio', cold);
    perf('1.000 ADV com cache', warm);
    perf('integridade de 1.001 slides', integrity);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(cold).toBeLessThan(3000); // folgado para o portão sob carga (números no CONTRACT)
    expect(warm).toBeLessThan(cold + 1);
  });

  it('16 páginas NVL de 64 falas: o resolvedor faz cada moldura uma vez; `resolveSlide` por slide é O(profundidade)', () => {
    const slides = new Map<SlideId, Slide>();
    for (let p = 0; p < 16; p++)
      for (let i = 0; i < INHERITANCE_MAX_DEPTH; i++) {
        const id = `c.s${p * 100 + i + 1}`;
        slides.set(id, {
          id,
          hidden: false,
          background: i ? { type: 'none' } : { type: 'solid', color: '#000000' },
          objects: [],
          advance: { onClick: false, tapAnywhere: true },
          ...(i ? { inherits: { from: `c.s${p * 100 + i}` } } : { layout: 'nvl' }),
          line: { runs: [{ text: `Parágrafo ${i} da página ${p}.` }] },
        });
      }
    const lookup: SlideLookup = (x) => slides.get(x);
    const res = createSlideResolver(lookup);
    const t0 = performance.now();
    for (const id of slides.keys()) res.resolve(project, id);
    const batched = performance.now() - t0;
    const t1 = performance.now();
    for (const id of slides.keys()) resolveSlide(project, id, lookup);
    const single = performance.now() - t1;
    perf('1.024 NVL (cadeias de 64) com o resolvedor', batched);
    perf('1.024 NVL com resolveSlide por slide', single);
    expect(res.resolve(project, 'c.s64').lines).toHaveLength(INHERITANCE_MAX_DEPTH);
    expect(batched).toBeLessThan(3000);
  });

  it('slides SEM F5 não ocupam o cache (o player despeja pedaços); `forget` esquece', () => {
    const plain = Array.from({ length: 1000 }, (_, i) => ({
      id: `c.s${i + 1}`,
      hidden: false,
      background: { type: 'none' as const },
      objects: [],
      advance: { onClick: false },
    }));
    const map = new Map(plain.map((s) => [s.id, s as Slide] as const));
    const res = createSlideResolver((x) => map.get(x));
    for (const s of plain) expect(res.resolve(project, s.id).slide).toBe(s);
    expect(res.size).toBe(0);
    expect(res.resolve(project, 'c.s1')).toBe(res.resolve(project, 'c.s1')); // estável mesmo fora do Map
    map.set('c.s2000', {
      id: 'c.s2000',
      hidden: false,
      inherits: { from: 'c.s1' },
      background: { type: 'none' },
      objects: [],
      advance: { onClick: false },
    });
    res.resolve(project, 'c.s2000');
    expect(res.size).toBe(2); // o vinculado e a base dele
    res.forget(['c.s1', 'c.s2000']);
    expect(res.size).toBe(0);
  });
});
