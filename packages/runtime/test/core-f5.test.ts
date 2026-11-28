/**
 * F5 (P01) no núcleo PURO: a linhagem (`aliases`) e a identidade efetiva nos pontos que leem o mundo
 * (`baseVisible`, `visible()`/`textOf()`), o Morph regra 1 pela identidade efetiva (cópia desvinculada
 * e cópia de cópia) e o gerador SINTÉTICO de projetos de VN (válido, íntegro e resolvível).
 */
import {
  checkProjectIntegrity,
  compileExpr,
  createSlideResolver,
  effectiveIdentity,
  emptyPlayerProfile,
  emptyWorld,
  validateProject,
  validateSectionFile,
  type ImageObject,
  type ObjectId,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { baseVisible, createEvalContext, createRng, newGameState, planMorph, writeWorld } from '../src/core/index.ts';
import { makeProject, slideWith } from './core-support.ts';
import { genVnProject, independentResolve } from './f5-support.ts';

const sprite = (id: string, extra: Partial<ImageObject> = {}): ImageObject => ({
  id,
  name: id,
  kind: 'image',
  x: 10,
  y: 20,
  w: 100,
  h: 200,
  image: { asset: '0123456789abcdef' },
  ...extra,
});

describe('linhagem nos pontos que leem o mundo (núcleo)', () => {
  it('baseVisible segue o mundo gravado no ID do original (e no do original do original)', () => {
    const world = emptyWorld();
    const copy = sprite('ep1.s11/100', { aliases: ['ep1.s10/2'] });
    const copy2 = sprite('ep1.s12/100', { aliases: ['ep1.s11/100', 'ep1.s10/2'] });
    expect(baseVisible(copy, world)).toBe(true);
    writeWorld(world, 'ep1.s10/2', { visible: false }, 'ep1');
    expect(baseVisible(copy, world)).toBe(false);
    expect(baseVisible(copy2, world)).toBe(false);
    // o mundo gravado no ID da própria cópia vence o do original (regra do formato)
    writeWorld(world, 'ep1.s12/100', { visible: true }, 'ep1');
    expect(baseVisible(copy2, world)).toBe(true);
    // sem linhagem: a regra de antes da F5
    expect(baseVisible(sprite('ep1.s10/9'), world)).toBe(true);
  });

  it('visible()/textOf() acham a cópia desvinculada pelo ID do original (answersToId) e leem o mundo pela linhagem', () => {
    const project = makeProject();
    const state = newGameState(project, { chapter: 'ep1', seed: 's' });
    const label: SceneObject = {
      id: 'ep1.s11/101',
      name: 'Placa',
      kind: 'shape',
      x: 0,
      y: 0,
      w: 100,
      h: 40,
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
      hidden: true,
      aliases: ['ep1.s10/3'],
      text: {
        insets: { l: 0, t: 0, r: 0, b: 0 },
        anchor: 't',
        wrap: true,
        autofit: 'none',
        paragraphs: [{ runs: [{ text: 'base', font: 'X', size: 12, color: '#000000' }] }],
      },
    };
    const slide: Slide = slideWith('ep1.s11', [sprite('ep1.s11/100', { aliases: ['ep1.s10/2'] }), label]);
    const ctx = createEvalContext({
      state,
      rng: createRng('x'),
      tables: new Map(),
      profile: emptyPlayerProfile(project.id),
      slide,
    });
    const ev = (src: string): unknown => compileExpr(src).evaluate(ctx);
    // o original não está no palco: a cópia responde por ele
    expect(ev('visible("ep1.s10/2")')).toBe(true);
    expect(ev('visible("ep1.s10/3")')).toBe(false); // `hidden` da cópia
    expect(ev('textOf("ep1.s10/3")')).toBe('base');
    writeWorld(state.world, 'ep1.s10/2', { visible: false }, 'ep1');
    writeWorld(state.world, 'ep1.s10/3', { visible: true, text: 'mundo' }, 'ep1');
    expect(ev('visible("ep1.s10/2")')).toBe(false);
    expect(ev('visible("ep1.s10/3")')).toBe(true);
    expect(ev('textOf("ep1.s10/3")')).toBe('mundo');
    // pelo ID novo também
    expect(ev('visible("ep1.s11/100")')).toBe(false);
    // objeto fora do slide: o mundo por ID, como antes
    expect(ev('visible("ep1.s10/9")')).toBe(true);
  });
});

describe('Morph entre falas (critério (c) da P01)', () => {
  const gen = genVnProject(7, { lines: 400, bases: 4 });
  const resolver = createSlideResolver((id) => gen.byId.get(id));
  const resolved = (id: string): Slide => resolver.resolve(gen.project, id).slide;
  const visibleAll = (): boolean => true;

  it('entre falas irmãs só o sprite sobrescrito se move: o resto casa pelo MESMO ID com a mesma pose', () => {
    let checked = 0;
    let moved = 0;
    for (const step of gen.steps) {
      const raw = gen.byId.get(step) as Slide;
      const from = raw.inherits?.from as string;
      const a = resolved(from);
      const b = resolved(step);
      // só o PALCO (a vaga do balão segue a âncora da fala; sem fala, as vagas somem)
      const layoutIds = resolver.resolve(gen.project, step).layoutObjects;
      const stageOnly = (s: Slide): Slide => ({ ...s, objects: s.objects.filter((o) => !layoutIds.has(o.id)) });
      const plan = planMorph(stageOnly(a), stageOnly(b), visibleAll);
      const byId = new Map(a.objects.map((o) => [o.id, o] as const));
      for (const p of plan.pairs) {
        // tudo do palco casa pelo MESMO ID (regra 0); só o layout some (o passo não tem fala)
        expect(p.rule).toBe('sameId');
        const o = byId.get(p.from) as SceneObject;
        const n = b.objects.find((x) => x.id === p.to) as SceneObject;
        const over = raw.overrides?.[p.to];
        if (over?.x !== undefined && over.x !== o.x) {
          expect(n.x).toBe(over.x);
          moved++;
        } else
          expect({ x: n.x, y: n.y, w: n.w, h: n.h, rot: n.rot }).toEqual({
            x: o.x,
            y: o.y,
            w: o.w,
            h: o.h,
            rot: o.rot,
          });
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
    expect(moved).toBeGreaterThan(0);
  });

  it('a cópia desvinculada — e a cópia de cópia — casa com o original pela identidade EFETIVA (regra 1)', () => {
    expect(gen.unlinked.length).toBeGreaterThan(0);
    expect(gen.copyOfCopy.length).toBeGreaterThan(0);
    for (const id of [...gen.unlinked, ...gen.copyOfCopy]) {
      const copy = resolved(id);
      const root = (copy.objects.find((o) => (o.aliases?.length ?? 0) > 0) as SceneObject).aliases?.at(-1) as ObjectId;
      // o slide ANTERIOR que mostra o original (a base da família)
      const base = gen.bases.find((b) => root.startsWith(`${b}/`)) as string;
      const plan = planMorph(resolved(base), copy, visibleAll);
      const viaIdentity = plan.pairs.filter((p) => p.rule === 'identity');
      expect(viaIdentity.length).toBeGreaterThan(0);
      for (const p of viaIdentity) {
        const n = copy.objects.find((o) => o.id === p.to) as SceneObject;
        const o = resolved(base).objects.find((x) => x.id === p.from) as SceneObject;
        expect(effectiveIdentity(n)).toBe(effectiveIdentity(o));
      }
      // os sprites (sem `identity` própria em metade das cenas) não fazem esmaecer
      for (const o of copy.objects.filter((x) => x.kind === 'image' && x.aliases?.length))
        expect(plan.fadeIn).not.toContain(o.id);
    }
    // cópia de cópia: linhagem de 2 níveis
    const cc = resolved(gen.copyOfCopy[0] as string);
    expect(cc.objects.some((o) => (o.aliases?.length ?? 0) >= 2)).toBe(true);
  });

  it('sem `identity` nem `aliases` a regra 1 não casa nada que a 0 não tenha casado (jogos importados iguais)', () => {
    const a = slideWith('ep1.s10', [sprite('ep1.s10/2'), sprite('ep1.s10/3', { x: 300 })]);
    const b = slideWith('ep1.s11', [sprite('ep1.s11/2', { x: 999, image: { asset: 'fedcba9876543210' } })]);
    const plan = planMorph(a, b, () => true);
    expect(plan.pairs).toEqual([]);
    expect(plan.fadeIn).toEqual(['ep1.s11/2']);
  });
});

describe('gerador sintético de VN (apoio dos testes da P01)', () => {
  it('1.000 falas, 10 bases, NVL de 30: projeto válido, íntegro (sem erros) e toda a família resolve', () => {
    const gen = genVnProject(20261016);
    expect(gen.count.lines).toBeGreaterThanOrEqual(1000);
    expect(gen.bases.length).toBe(10);
    expect(gen.count.nvl).toBe(300);
    expect(validateProject(gen.project).ok).toBe(true);
    for (const s of gen.sections) {
      const r = validateSectionFile(s, { f5: 'accept' });
      expect(r.ok, r.ok ? '' : r.errors[0]?.message).toBe(true);
      // a guarda da F5 recusa quando ligada (`refuse` explícito; o padrão é `accept` desde o fechamento da F5)
      expect(validateSectionFile(s, { f5: 'refuse' }).ok).toBe(false);
      expect(validateSectionFile(s).ok).toBe(true);
    }
    const errors = checkProjectIntegrity(gen.project, gen.sections).filter((i) => i.severity === 'error');
    expect(errors, errors[0]?.message).toEqual([]);
    for (const id of gen.order) expect(independentResolve(gen.project, gen.byId, id).objects.length).toBeGreaterThan(0);
    // a base mora noutro pedaço/seção para parte das falas (a cadeia atravessa pedaços)
    const sectionOf = new Map<string, number>();
    gen.sections.forEach((s, i) => s.slides.forEach((x) => sectionOf.set(x.id, i)));
    const cross = gen.slides.filter((s) => s.inherits && sectionOf.get(s.inherits.from) !== sectionOf.get(s.id));
    expect(cross.length).toBeGreaterThan(20);
  });
});
