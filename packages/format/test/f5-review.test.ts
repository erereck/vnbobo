/**
 * F5 — casos da REVISÃO ADVERSARIAL da V01 (W8), um por achado, com dados SINTÉTICOS: desvincular
 * o meio de uma cadeia (netos), linhagem (`aliases`) para o mundo, promover com `revived`/
 * `pickHeir`, guarda da F5 nos validadores, limite de saltos com cache, `raster` que deixa de
 * valer, âncora e vagas sem texto, NVL com página nova, cache sem slides comuns, efeitos do layout
 * (máquina de escrever com modelo, entradas), ajuste da fala (`fit`), alvos do mundo e preferências.
 */
import { describe, expect, it } from 'vitest';
import {
  answersToId,
  assertValidSectionFile,
  assertValidSlide,
  checkProjectIntegrity,
  collectWorldTargets,
  createSlideResolver,
  effectiveIdentity,
  effectiveOverrideOf,
  emptyProject,
  f5FieldIssues,
  findObject,
  pickHeir,
  promoteDependent,
  resolveSlide,
  unlinkSlide,
  validatePlayerProfile,
  validateProject,
  validateSectionFile,
  validateSlide,
  type Effect,
  type GroupObject,
  type LayoutDef,
  type LayoutEffect,
  type Project,
  type ResolvedSlide,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideLookup,
  type TextBody,
  type WorldState,
} from '../src/index.ts';
import { loadVn } from './fixture.ts';

const text = (t: string, size = 14): TextBody => ({
  insets: { l: 0, t: 0, r: 0, b: 0 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text: t, font: 'X', size, color: '#FFFFFF' }] }],
});
const shape = (id: string, x = 10, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name: id,
  kind: 'shape',
  x,
  y: 10,
  w: 50,
  h: 50,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#FF0000' },
  ...extra,
});
const slide = (id: string, objects: SceneObject[], extra: Partial<Slide> = {}): Slide => ({
  id,
  hidden: false,
  background: extra.inherits && !extra.inherits.ownBackground ? { type: 'none' } : { type: 'solid', color: '#000000' },
  objects,
  advance: { onClick: false },
  ...extra,
});
function world(slides: Slide[], extra: Partial<Project> = {}) {
  const map = new Map(slides.map((s) => [s.id, s] as const));
  const project = {
    ...emptyProject('p', 'P', 'c', (slides[0] as Slide).id),
    assets: {
      aaaaaaaaaaaaaaaa: {
        kind: 'image',
        mime: 'image/png',
        file: 'assets/a.png',
        bytes: 1,
        originalName: 'a.png',
        origin: [],
      },
    },
    ...extra,
  } as Project;
  project.chapters[0]!.sections = [{ id: 'm', title: 'm', file: 'chapters/c/m.json', slides: slides.map((s) => s.id) }];
  const section: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'm', slides };
  const lookup: SlideLookup = (id) => map.get(id);
  return { map, project, section, lookup };
}
const issues = (w: ReturnType<typeof world>): string[] =>
  checkProjectIntegrity(w.project, [w.section]).map((i) => `${i.severity}: ${i.message}`);
const x = (r: ResolvedSlide, id: string): number | undefined => findObject(r.slide.objects, id)?.object.x;
const fx = (r: ResolvedSlide): Effect[] => r.slide.timeline?.main.flatMap((g) => g.effects) ?? [];
const pulse = (object: string) => ({
  main: [
    {
      trigger: 'auto' as const,
      effects: [
        {
          target: { object },
          class: 'emph' as const,
          start: 'with' as const,
          delay: 0,
          behaviors: [{ type: 'anim' as const, attr: 'ppt_x', delay: 0, dur: 100, from: 0, to: 1 }],
        },
      ],
    },
  ],
});

describe('desvincular o MEIO de uma cadeia (major 1)', () => {
  const B = slide('c.sB', [shape('c.sB/1', 10)]);
  const A = slide('c.sA', [], { inherits: { from: 'c.sB' }, overrides: { 'c.sB/1': { x: 100 } } });
  const D = slide('c.sD', [], { inherits: { from: 'c.sA' } });
  const G = slide('c.sG', [], {
    inherits: { from: 'c.sD' },
    overrides: { 'c.sB/1': { x: 300 } },
    timeline: pulse('c.sB/1'),
  });

  it('com TODOS os descendentes (`slides` ou `dependents`), o neto fica com a pose e a timeline dele', () => {
    const w = world([B, A, D, G]);
    for (const opts of [{ slides: [B, A, D, G] }, { dependents: [D, G] }]) {
      let n = 0;
      const u = unlinkSlide(w.project, 'c.sA', w.lookup, { newObjectId: () => `c.sA/U${n++}`, ...opts });
      expect(u.dependents.map((d) => d.id)).toEqual(['c.sD', 'c.sG']);
      const w2 = world([B, u.slide, ...u.dependents]);
      const g = resolveSlide(w2.project, 'c.sG', w2.lookup);
      expect(x(g, 'c.sA/U0')).toBe(300);
      expect(g.issues).toEqual([]);
      expect(issues(w2)).toEqual([]);
      // o neto só troca os IDs do palco (sem layout explícito, sem remoções a mais)
      const g2 = u.dependents[1] as Slide;
      expect(g2.layout).toBeUndefined();
      expect(g2.removed).toBeUndefined();
      expect(g2.timeline?.main[0]?.effects[0]?.target.object).toBe('c.sA/U0');
    }
  });

  it('com layout: o direto ganha o layout explícito e remove as cópias; o neto não (nada órfão)', () => {
    const L: LayoutDef = { id: 'l1', name: 'L1', objects: [shape('layout:l1/1', 0)] };
    const B1 = slide('c.sB', [shape('c.sB/1')], { layout: 'l1' });
    const G1 = slide('c.sG', [], {
      inherits: { from: 'c.sD' },
      overrides: { 'c.sB/1': { x: 300 }, 'layout:l1/1': { x: 9 } },
    });
    const w = world([B1, A, D, G1], { layouts: [L] });
    let n = 0;
    const u = unlinkSlide(w.project, 'c.sA', w.lookup, { newObjectId: () => `c.sA/U${n++}`, slides: [B1, A, D, G1] });
    const [d, g] = u.dependents as [Slide, Slide];
    expect(d.layout).toBe('l1');
    expect(d.removed).toEqual(['c.sA/U1']);
    expect(g.layout).toBeUndefined();
    expect(g.removed).toBeUndefined();
    expect(g.overrides).toEqual({ 'c.sA/U0': { x: 300 }, 'layout:l1/1': { x: 9 } });
    expect(issues(world([B1, u.slide, d, g], { layouts: [L] }))).toEqual([]);
  });

  it('um slide da lista que não descende é recusado', () => {
    const w = world([B, A, D, G]);
    expect(() => unlinkSlide(w.project, 'c.sA', w.lookup, { newObjectId: () => 'c.sA/U9', dependents: [B] })).toThrow(
      /não herda de c.sA/,
    );
  });
});

describe('linhagem das cópias (`aliases`) para o mundo e o Morph (major 2, minor 6)', () => {
  it('identity do importador: a cópia fica com ela E com a linhagem; o mundo por ID do original chega', () => {
    const B = slide('c.sB', [shape('c.sB/1', 10, { identity: 'c:Porta' })]);
    const A = slide('c.sA', [], { inherits: { from: 'c.sB' } });
    const w = world([B, A]);
    const u = unlinkSlide(w.project, 'c.sA', w.lookup, { newObjectId: () => 'c.sA/U0' });
    const copy = u.slide.objects[0] as SceneObject;
    expect(copy.identity).toBe('c:Porta');
    expect(copy.aliases).toEqual(['c.sB/1']);
    const ws: WorldState = { objects: { 'c.sB/1': { visible: false } }, identities: { 'c:Porta': { text: 'aberta' } } };
    expect(effectiveOverrideOf(ws, copy)).toEqual({ text: 'aberta', visible: false });
    expect(effectiveIdentity(copy)).toBe(effectiveIdentity(B.objects[0] as SceneObject));
  });

  it('cópia de cópia: o mundo gravado pelo ID da 1ª cópia (e do original) chega à 2ª', () => {
    const B = slide('c.sB', [shape('c.sB/1', 10)]);
    const A = slide('c.sA', [], { inherits: { from: 'c.sB' } });
    const w = world([B, A]);
    const u1 = unlinkSlide(w.project, 'c.sA', w.lookup, { newObjectId: () => 'c.sA/U0' });
    const C = slide('c.sC', [], { inherits: { from: 'c.sA' } });
    const w2 = world([B, u1.slide, C]);
    const u2 = unlinkSlide(w2.project, 'c.sC', w2.lookup, { newObjectId: () => 'c.sC/U0' });
    const copy2 = u2.slide.objects[0] as SceneObject;
    expect(copy2.aliases).toEqual(['c.sA/U0', 'c.sB/1']);
    expect(copy2.identity).toBeUndefined();
    const ws: WorldState = {
      objects: { 'c.sA/U0': { visible: false }, 'c.sB/1': { x: 5, visible: true } },
      identities: {},
    };
    expect(effectiveOverrideOf(ws, copy2)).toEqual({ x: 5, visible: false }); // o mais próximo vence
    expect(effectiveIdentity(copy2)).toBe('c.sB/1');
    expect(answersToId(copy2, 'c.sA/U0') && answersToId(copy2, 'c.sB/1')).toBe(true);
  });

  it('desvincular tudo e apagar a base: a ação de mundo no ID original continua válida (pela linhagem)', () => {
    const B = slide('c.sB', [shape('c.sB/1', 10)]);
    const A = slide('c.sA', [shape('c.sA/2', 0, { on: { click: [{ do: 'hide', targets: ['c.sB/1'] }] } })], {
      inherits: { from: 'c.sB' },
    });
    const w = world([B, A]);
    const u = unlinkSlide(w.project, 'c.sA', w.lookup, { newObjectId: () => 'c.sA/U0' });
    expect(issues(world([u.slide]))).toEqual([]);
    // sem a linhagem, seria objeto inexistente
    const lost = { ...u.slide, objects: u.slide.objects.map(({ aliases: _a, ...o }) => o as SceneObject) };
    expect(issues(world([lost])).join('\n')).toMatch(/objeto inexistente: c.sB\/1/);
  });

  it('`aliases` valida (lista de ObjectIds, não vazia)', () => {
    const ok = slide('c.s1', [shape('c.s1/1', 0, { aliases: ['c.s0/1'] })]);
    expect(validateSlide(ok).ok).toBe(true);
    expect(validateSlide(slide('c.s1', [shape('c.s1/1', 0, { aliases: [] })])).ok).toBe(false);
  });
});

describe('promover: removido vira OCULTO e volta em `revived`; `pickHeir` (major 3)', () => {
  const B = slide('c.sB', [shape('c.sB/1', 10, { hidden: true }), shape('c.sB/2', 20)]);
  const H = slide('c.sH', [], { inherits: { from: 'c.sB' }, removed: ['c.sB/1'] });
  const S = slide('c.sS', [], { inherits: { from: 'c.sB' } });
  const K = slide('c.sK', [], { inherits: { from: 'c.sH' } });

  it('herdeiro que removia: `revived` lista o que volta (oculto) nele e na família dele', () => {
    const w = world([B, H, S, K]);
    const p = promoteDependent(w.project, w.lookup, 'c.sB', 'c.sH', ['c.sH', 'c.sS']);
    expect(p.revived).toEqual(['c.sB/1']);
    const w2 = world([p.heir, ...p.siblings, K]);
    const k = resolveSlide(w2.project, 'c.sK', w2.lookup);
    expect(findObject(k.slide.objects, 'c.sB/1')?.object.hidden).toBe(true);
  });

  it('`pickHeir` prefere o dependente que não remove nada — e aí nada volta', () => {
    const w = world([B, H, S, K]);
    expect(pickHeir(w.lookup, 'c.sB', ['c.sH', 'c.sS'])).toBe('c.sS');
    const p = promoteDependent(w.project, w.lookup, 'c.sB', 'c.sS', ['c.sH', 'c.sS']);
    expect(p.revived).toEqual([]);
    expect(pickHeir(w.lookup, 'c.sB', ['c.sK'])).toBeUndefined(); // não é dependente direto
  });
});

describe('guarda da F5 nos validadores (major 4; padrão `accept` desde o fechamento da F5, W9)', () => {
  it('com `refuse` explícito, slide e seção recusam com mensagem clara; o resolvido e a seção sem F5 passam', () => {
    const { project, section } = loadVn() as { project: Project; section: SectionFile };
    const refuse = { f5: 'refuse' } as const;
    const linked = section.slides.find((s) => s.id === 'cena.s2') as Slide;
    expect(f5FieldIssues(linked)[0]?.message).toMatch(/campos da F5 \(inherits, line, overrides\)/);
    expect(validateSlide(linked, refuse).ok).toBe(false);
    expect(() => assertValidSlide(linked, refuse)).toThrow(/inválido/);
    expect(validateSectionFile(section, refuse).ok).toBe(false);
    expect(() => assertValidSectionFile(section, refuse)).toThrow(/inválido/);
    const lookup: SlideLookup = (id) => section.slides.find((s) => s.id === id);
    // o resolvido é um slide `novelo/1` comum: passa até com a guarda ligada
    expect(validateSlide(resolveSlide(project, 'cena.s2', lookup).slide, refuse).ok).toBe(true);
    // o projeto (layouts e personagens) não tem guarda: era aceito antes da F5 e é inerte sem slide vinculado
    expect(validateProject(project).ok).toBe(true);
    // seção sem nada da F5 (os jogos importados): nada muda, nem com a guarda
    expect(f5FieldIssues(slide('c.s1', []))).toEqual([]);
    expect(validateSectionFile({ ...section, slides: [slide('cena.s1', [])] }, refuse).ok).toBe(true);
  });

  it('PADRÃO = `accept` (todos os consumidores resolvem): o mesmo que `{ f5: "accept" }` nos 4 pontos de entrada', () => {
    const { section } = loadVn() as { section: SectionFile };
    const linked = section.slides.find((s) => s.id === 'cena.s2') as Slide;
    expect(validateSlide(linked)).toEqual(validateSlide(linked, { f5: 'accept' }));
    expect(validateSlide(linked).ok).toBe(true);
    expect(validateSectionFile(section)).toEqual(validateSectionFile(section, { f5: 'accept' }));
    expect(validateSectionFile(section)).toMatchObject({ ok: true, warnings: [] });
    expect(assertValidSlide(linked).id).toBe('cena.s2');
    expect(assertValidSectionFile(section).slides).toHaveLength(12);
    // a guarda continua um erro por slide da F5, no caminho dele, só com `refuse`
    const r = validateSectionFile(section, { f5: 'refuse' });
    const withF5 = section.slides.filter((s) => f5FieldIssues(s).length > 0).length;
    expect(withF5).toBeGreaterThan(0);
    expect(!r.ok && r.errors.filter((e) => /campos da F5/.test(e.message)).length).toBe(withF5);
    expect(!r.ok && r.errors.every((e) => /^\$\.slides\[\d+\]$/.test(e.path))).toBe(true);
    // as outras regras do slide valem com ou sem guarda (o padrão nunca afrouxa a validação de verdade)
    const bad = { ...linked, inherits: { from: linked.id } };
    expect(validateSlide(bad).ok).toBe(false);
    expect(validateSlide(bad, { f5: 'accept' }).ok).toBe(false);
  });
});

describe('cache: limite de saltos, slides comuns, `forget` (minors 7 e 11)', () => {
  const chain = (n: number): Map<string, Slide> => {
    const m = new Map<string, Slide>([['c.s0', slide('c.s0', [shape('c.s0/1')])]]);
    for (let i = 1; i <= n; i++) m.set(`c.s${i}`, slide(`c.s${i}`, [], { inherits: { from: `c.s${i - 1}` } }));
    return m;
  };
  it('o limite de 64 saltos vale igual com a fala 40 já em cache', () => {
    const m = chain(80);
    const project = emptyProject('p', 'P', 'c', 'c.s0');
    expect(() => resolveSlide(project, 'c.s80', (id) => m.get(id))).toThrow(/mais de 64 saltos/);
    const res = createSlideResolver((id) => m.get(id));
    res.resolve(project, 'c.s40');
    expect(() => res.resolve(project, 'c.s80')).toThrow(/mais de 64 saltos/);
    expect(res.resolve(project, 'c.s64').chain).toHaveLength(65);
  });
});

describe('raster deixa de valer com qualquer mudança de aparência (minor 8)', () => {
  it('fill numa forma, texto num FILHO de grupo, tinta e retrato do layout', () => {
    const raster = { asset: 'aaaaaaaaaaaaaaaa', reason: 'decorativeFont' as const };
    const group: GroupObject = {
      id: 'c.sB/2',
      name: 'g',
      kind: 'group',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
      raster,
      children: [shape('c.sB/3', 0, { text: text('A') })],
    };
    const B = slide('c.sB', [shape('c.sB/1', 10, { raster }), group, shape('c.sB/4', 0, { raster })]);
    const A = slide('c.sA', [], {
      inherits: { from: 'c.sB' },
      overrides: {
        'c.sB/1': { fill: { type: 'solid', color: '#00FF00' } },
        'c.sB/3': { text: text('B') },
        'c.sB/4': { x: 99 }, // só pose: o raster continua valendo
      },
    });
    const w = world([B, A]);
    const r = resolveSlide(w.project, 'c.sA', w.lookup);
    const get = (id: string) => findObject(r.slide.objects, id)?.object as ShapeObject | GroupObject;
    expect(get('c.sB/1').raster?.stale).toBe(true);
    expect(get('c.sB/2').raster?.stale).toBe(true);
    expect(get('c.sB/4').raster?.stale).toBeUndefined();
    // tamanho: só quando o raster tem caixa própria (não escala)
    const boxed = slide('c.sB', [shape('c.sB/1', 10, { raster: { ...raster, box: { x: 0, y: 0, w: 60, h: 60 } } })]);
    const sized = slide('c.sA', [], { inherits: { from: 'c.sB' }, overrides: { 'c.sB/1': { w: 80 } } });
    const w2 = world([boxed, sized]);
    expect(
      (findObject(resolveSlide(w2.project, 'c.sA', w2.lookup).slide.objects, 'c.sB/1')?.object as ShapeObject).raster
        ?.stale,
    ).toBe(true);
    // vaga do layout com raster: a tinta do falante também invalida
    const L: LayoutDef = {
      id: 'l',
      name: 'L',
      objects: [shape('layout:l/1', 0, { raster, text: text('modelo') }), shape('layout:l/2', 0, { raster })],
      slots: [
        { role: 'dialogue', object: 'layout:l/1' },
        { role: 'box', object: 'layout:l/2', tint: 'fill' },
      ],
    };
    const s = slide('c.s1', [], { layout: 'l', line: { speaker: 'ana', runs: [{ text: 'oi' }] } });
    const w3 = world([s], { layouts: [L], characters: [{ id: 'ana', name: 'Ana', color: '#123456' }] });
    const r3 = resolveSlide(w3.project, 'c.s1', w3.lookup);
    for (const id of ['layout:l/1', 'layout:l/2'])
      expect((findObject(r3.slide.objects, id)?.object as ShapeObject).raster?.stale, id).toBe(true);
  });
});

describe('âncora e vagas sem texto (minor 9)', () => {
  it('âncora num objeto do LAYOUT não vale (aviso); sobrescrita que tira o texto da vaga avisa no slide', () => {
    const { project, section } = loadVn() as { project: Project; section: SectionFile };
    const slides = section.slides.map((s) =>
      s.id === 'cena.s6' ? { ...s, line: { ...(s.line as NonNullable<Slide['line']>), anchor: 'layout:balao/1' } } : s,
    );
    const w = checkProjectIntegrity(project, [{ ...section, slides }]).map((i) => i.message);
    expect(w.join('\n')).toMatch(/âncora da fala não está no palco.*layout:balao\/1/);
    const noText = section.slides.map((s) =>
      s.id === 'cena.s3' ? { ...s, overrides: { ...s.overrides, 'layout:fala/2': { text: null } } } : s,
    );
    const v = checkProjectIntegrity(project, [{ ...section, slides: noText }]).map((i) => `${i.path}: ${i.message}`);
    expect(v.join('\n')).toMatch(/slide cena.s3: uma sobrescrita tirou o texto modelo da vaga de fala: layout:fala\/2/);
    expect(v.filter((m) => /texto modelo/.test(m))).toHaveLength(1); // só o slide que tirou
  });
});

describe('NVL: dependente com página nova não é recusado (minor 10)', () => {
  it('desvincular a fala 2 de uma página com a 3 começando outra página', () => {
    const { project } = loadVn() as { project: Project };
    const A = slide('cena.s1', [], { layout: 'nvl', line: { runs: [{ text: 'a' }] } });
    const B = slide('cena.s2', [], { inherits: { from: 'cena.s1' }, line: { runs: [{ text: 'b' }] } });
    const C = slide('cena.s3', [], {
      inherits: { from: 'cena.s2' },
      line: { runs: [{ text: 'nova página' }], clear: true },
    });
    const D = slide('cena.s4', [], { inherits: { from: 'cena.s2' }, line: { runs: [{ text: 'continua' }] } });
    const map = new Map([A, B, C].map((s) => [s.id, s] as const));
    const u = unlinkSlide(project, 'cena.s2', (id) => map.get(id), { newObjectId: () => 'cena.s2/Z', dependents: [C] });
    const after = new Map(map);
    after.set('cena.s2', u.slide);
    for (const d of u.dependents) after.set(d.id, d);
    expect(resolveSlide(project, 'cena.s3', (id) => after.get(id)).lines.map((l) => l.text)).toEqual(['nova página']);
    // quem ACUMULA continua recusado
    map.set('cena.s4', D);
    expect(() =>
      unlinkSlide(project, 'cena.s2', (id) => map.get(id), { newObjectId: () => 'cena.s2/Z', dependents: [C, D] }),
    ).toThrow(/cena.s4 acumula as falas/);
  });
});

describe('efeitos do layout: máquina de escrever com modelo e entradas (major da V05)', () => {
  const EXPAND: LayoutEffect = {
    class: 'entr',
    presetId: 55,
    behaviors: [
      { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
      { type: 'anim', attr: 'style.opacity', delay: 0, dur: 250, from: 0, to: 1 },
    ],
  };
  const FADE500: LayoutEffect = {
    class: 'entr',
    presetId: 10,
    behaviors: [
      { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
      { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 500 },
    ],
  };
  const L: LayoutDef = {
    id: 'salve',
    name: 'Estilo com retrato',
    objects: [
      shape('layout:salve/1', 0, { text: text('modelo') }),
      shape('layout:salve/2', 0, { text: text('Nome') }),
      {
        id: 'layout:salve/3',
        name: 'Retrato',
        kind: 'image',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        image: { asset: 'aaaaaaaaaaaaaaaa' },
      },
      shape('layout:salve/4', 0),
    ],
    slots: [
      { role: 'dialogue', object: 'layout:salve/1' },
      { role: 'speaker', object: 'layout:salve/2' },
      { role: 'portrait', object: 'layout:salve/3' },
      { role: 'advance', object: 'layout:salve/4' },
    ],
    typewriter: { letterMs: 25, custom: EXPAND },
    entrances: [
      { object: 'layout:salve/3', effect: FADE500 },
      { object: 'layout:salve/2', effect: FADE500, delayMs: 250 },
      { object: 'layout:salve/4', effect: FADE500, after: 'text', delayMs: 100 },
    ],
  };
  const chars = [{ id: 'ana', name: 'Ana', icon: 'aaaaaaaaaaaaaaaa' }];

  // W18 (celular-06): o ▶ só fica onde tocar avança — as falas destes casos são de TOQUE (`tapAnywhere`), como as do editor
  const TAP: Partial<Slide> = { advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] } };

  it('cascata, letra com o modelo, ▶ depois do texto (sem o "aparecer" padrão)', () => {
    const s = slide('c.s1', [], { ...TAP, layout: 'salve', line: { speaker: 'ana', runs: [{ text: 'abc d' }] } });
    const w = world([s], { layouts: [L], characters: chars });
    expect(issues(w)).toEqual([]);
    const e = fx(resolveSlide(w.project, 'c.s1', w.lookup));
    expect(e.map((x) => `${x.target.object}@${x.delay}`)).toEqual([
      'layout:salve/3@0',
      'layout:salve/2@250',
      'layout:salve/1@0',
      // 4 letras: a última começa em 3 × 25 e dura 250 → 325; o ▶ entra 100 depois
      'layout:salve/4@425',
    ]);
    const typer = e[2] as Effect;
    expect(typer.presetId).toBe(55);
    expect(typer.iterate).toEqual({ type: 'letter', interval: { ms: 25 } });
    expect(e.some((x) => x.presetId === 1)).toBe(false);
  });

  it('sem nome a entrada do nome não entra; sem fala nenhuma entrada; NVL anima só o parágrafo novo', () => {
    const s = slide('c.s1', [], { ...TAP, layout: 'salve', line: { runs: [{ text: 'narração' }] } });
    const step = slide('c.s2', [], { inherits: { from: 'c.s1' } });
    const w = world([s, step], { layouts: [L], characters: chars });
    expect(fx(resolveSlide(w.project, 'c.s1', w.lookup)).map((x) => x.target.object)).toEqual([
      'layout:salve/1',
      'layout:salve/4',
    ]);
    expect(fx(resolveSlide(w.project, 'c.s2', w.lookup))).toEqual([]);
    const N: LayoutDef = {
      id: 'n',
      name: 'N',
      behavior: 'nvl',
      objects: [shape('layout:n/1', 0, { text: text('m') })],
      slots: [{ role: 'dialogue', object: 'layout:n/1' }],
      entrances: [{ object: 'layout:n/1', effect: FADE500 }],
    };
    const p1 = slide('c.s1', [], { layout: 'n', line: { runs: [{ text: 'um' }] } });
    const p2 = slide('c.s2', [], { inherits: { from: 'c.s1' }, line: { runs: [{ text: 'dois' }] } });
    const w2 = world([p1, p2], { layouts: [N] });
    expect(fx(resolveSlide(w2.project, 'c.s2', w2.lookup))[0]?.target).toEqual({
      object: 'layout:n/1',
      paragraphs: [1, 1],
    });
  });

  it('integridade: entrada de objeto fora do topo do layout é erro', () => {
    const bad: LayoutDef = { ...L, entrances: [{ object: 'layout:salve/99', effect: FADE500 }] };
    const w = world([slide('c.s1', [])], { layouts: [bad], characters: chars });
    expect(issues(w).join('\n')).toMatch(/entrada de objeto que não está no TOPO do layout: layout:salve\/99/);
  });
});

describe('ajuste da fala (`DialogueLine.fit`) — fala longa sem transbordar (major da V03)', () => {
  it('a vaga recebe o ajuste da fala; o estilo continua o do layout', () => {
    const { project, section } = loadVn() as { project: Project; section: SectionFile };
    const slides = section.slides.map((s) =>
      s.id === 'cena.s2' ? { ...s, line: { ...(s.line as NonNullable<Slide['line']>), fit: { fontScale: 0.7 } } } : s,
    );
    const lookup: SlideLookup = (id) => slides.find((s) => s.id === id);
    const box = findObject(resolveSlide(project, 'cena.s2', lookup).slide.objects, 'layout:fala/2')
      ?.object as ShapeObject;
    expect(box.text).toMatchObject({ autofit: 'normal', fontScale: 0.7 });
    const plain = findObject(resolveSlide(project, 'cena.s3', lookup).slide.objects, 'layout:fala/2')
      ?.object as ShapeObject;
    expect(plain.text?.fontScale).toBeUndefined();
    expect(validateSlide(slides[1], { f5: 'accept' }).ok).toBe(true);
    expect(validateSlide({ ...slides[1], line: { runs: [], fit: { fontScale: 0 } } }, { f5: 'accept' }).ok).toBe(false);
  });
});

describe('alvos do mundo (`collectWorldTargets`) — promover e compactar (major da V07)', () => {
  it('ações por ID e por identidade, visible()/textOf() em condições, valores e modelos de texto', () => {
    const s = slide('c.s1', [
      shape('c.s1/1', 0, {
        on: {
          click: [
            { do: 'hide', targets: ['c.s0/1', { identity: 'c:Porta' }] },
            {
              do: 'if',
              cond: 'visible("c.s0/2") and textOf("c:Placa") == "x"',
              then: [{ do: 'setPos', target: 'c.s0/3', x: '1' }],
            },
            { do: 'setText', target: 'c.s0/4', text: 'tem {textOf("c.s0/5")}' },
          ],
        },
        visibleWhen: 'visible("c.s0/6")',
      }),
    ]);
    const t = collectWorldTargets(s);
    expect([...t.objects].sort()).toEqual(['c.s0/1', 'c.s0/2', 'c.s0/3', 'c.s0/4', 'c.s0/5', 'c.s0/6']);
    expect([...t.identities].sort()).toEqual(['c:Placa', 'c:Porta']);
  });
});

describe('preferências do jogador da F5 (auto, pular)', () => {
  it('autoDelayMs, autoPerLetterMs e skipUnread validam sem mudar a versão do perfil', () => {
    const profile = {
      formatVersion: 1,
      projectId: 'p',
      prefs: { autoDelayMs: 800, autoPerLetterMs: 30, skipUnread: false },
      flags: {},
      completedChapters: [],
      seen: [],
    };
    const r = validatePlayerProfile(profile);
    expect(r.ok && r.warnings).toEqual([]);
    expect(validatePlayerProfile({ ...profile, prefs: { autoDelayMs: -1 } }).ok).toBe(false);
  });
});
