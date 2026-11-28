/**
 * Apoio dos testes da V07 (aplicar a compactação): oráculos INDEPENDENTES do documento depois (válido com a F5,
 * íntegro, toda a família resolvível; o palco e o estado efetivo com um MUNDO SORTEADO iguais aos do original) e o
 * store de teste. Os projetos sintéticos "como um importado" vêm de `compact-detect-support.ts` (V07a); nada dos
 * jogos aqui (CLAUDE.md #3).
 */
import {
  checkProjectIntegrity,
  collectWorldTargets,
  createSlideResolver,
  effectiveOverrideOf,
  forEachAction,
  forEachObject,
  remapIds,
  type Action,
  validateProject,
  validateSectionFile,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
  type WorldOverride,
  type WorldState,
} from '@vnbobo/format';
import { createRng } from '@vnbobo/runtime/core';
import { expect } from 'vitest';
import type { SectionPlan } from '../src/compact/apply.ts';
import { compareWithOriginal, touchReachPt } from '../src/compact/detect.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { seqUlid } from './support.ts';

export function compactStore(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid(), idle: null });
  store.getState().open(doc, doc.project.id);
  return store;
}

/** O que seria gravado é válido (projeto + seções com `{ f5: 'accept' }`), íntegro e TODO slide resolve. */
export function expectDocSound(doc: EditorDoc, label = ''): void {
  const pv = validateProject(doc.project);
  expect(pv.ok ? [] : pv.errors.slice(0, 5), `${label} projeto`).toEqual([]);
  const files = sectionFiles(doc);
  for (const f of files) {
    const r = validateSectionFile(f, { f5: 'accept' });
    expect(r.ok ? [] : r.errors.slice(0, 5), `${label} ${f.section}`).toEqual([]);
  }
  const errors = checkProjectIntegrity(doc.project, files).filter((i) => i.severity === 'error');
  expect(errors.slice(0, 5), `${label} integridade`).toEqual([]);
  const ctx = { stage: doc.project.stage, characters: doc.project.characters, layouts: doc.project.layouts };
  const resolver = createSlideResolver((id) => doc.slides[id]);
  for (const id of Object.keys(doc.slides)) expect(() => resolver.resolve(ctx, id), `${label} ${id}`).not.toThrow();
}

/** Mapa antigo → novo dos fundidos de todos os planos (os slides compactados). */
export function mergedOfPlans(plans: readonly SectionPlan[]): Map<SlideId, ReadonlyMap<ObjectId, ObjectId>> {
  const out = new Map<SlideId, ReadonlyMap<ObjectId, ObjectId>>();
  for (const p of plans) for (const s of p.part.slides) out.set(s.id, new Map(Object.entries(s.merged)));
  return out;
}

/**
 * O palco RESOLVIDO de TODO slide do documento depois = o original (`compareWithOriginal`, com os IDs pelo
 * `merged` de cada slide). Devolve quantos slides foram conferidos.
 */
export function expectStageEqual(
  before: EditorDoc,
  after: EditorDoc,
  merged: ReadonlyMap<SlideId, ReadonlyMap<ObjectId, ObjectId>>,
): number {
  const layoutIds = new Set<ObjectId>();
  for (const l of after.project.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutIds.add(o.id));
  const ctx = { stage: after.project.stage, characters: after.project.characters, layouts: after.project.layouts };
  const ctx0 = { stage: before.project.stage, characters: before.project.characters, layouts: before.project.layouts };
  const r1 = createSlideResolver((id) => after.slides[id]);
  const r0 = createSlideResolver((id) => before.slides[id]);
  // o que o mundo pode MOVER ou fazer crescer (`setPos`/`setText`, por ID ou identidade) se sobrepõe a tudo na
  // regra da ordem de desenho (esconder/mostrar não muda a caixa)
  const moving = new Set<ObjectId>();
  const movingIdentities = new Set<string>();
  const mover = (a: Action): void => {
    if (a.do !== 'setPos' && a.do !== 'setText') return;
    if (typeof a.target === 'string') moving.add(a.target);
    else movingIdentities.add(a.target.identity);
  };
  for (const s of Object.values(before.slides)) forEachAction(s, mover);
  for (const s of Object.values(before.slides))
    forEachObject(s.objects, (o) => {
      if (o.identity !== undefined && movingIdentities.has(o.identity)) moving.add(o.id);
    });
  let n = 0;
  for (const id of Object.keys(after.slides)) {
    const map = merged.get(id);
    const original = r0.resolve(ctx0, id).slide;
    const expected = remap(original, map);
    const diffs = compareWithOriginal(expected, r1.resolve(ctx, id).slide, {
      stage: ctx.stage,
      isLayoutObject: (x) => layoutIds.has(x),
      moving,
      touchReach: touchReachPt(before.project),
    });
    expect(diffs.map((d) => d.detail).slice(0, 3), id).toEqual([]);
    n++;
  }
  return n;
}

function remap(slide: Slide, map: ReadonlyMap<ObjectId, ObjectId> | undefined): Slide {
  // as referências locais (timeline, `build`, ações) seguem pelo `remapIds` do formato, como na detecção
  return map?.size ? remapIds(slide, { objects: map }) : slide;
}

function plain(o: SceneObject): string | undefined {
  return o.kind === 'shape' ? o.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : undefined;
}

/**
 * Oráculo do MUNDO, escrito à parte (não usa a régua da detecção): um mundo sorteado (visível, pose, texto) para
 * cada alvo do mundo do original (ID e identidade); em `n` slides sorteados do documento, o estado EFETIVO de cada
 * objeto do original (`effectiveOverrideOf`) = o do objeto que ficou no lugar dele no resolvido. Devolve quantos
 * objetos foram conferidos.
 */
export function expectWorldStable(
  before: EditorDoc,
  after: EditorDoc,
  merged: ReadonlyMap<SlideId, ReadonlyMap<ObjectId, ObjectId>>,
  seed: string,
  n = 100,
): number {
  const rng = createRng(seed);
  const targets = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  for (const s of Object.values(before.slides)) collectWorldTargets(s, targets);
  const entry = (): WorldOverride => ({
    visible: rng.next() < 0.5,
    x: rng.int(0, 900),
    y: rng.int(0, 500),
    ...(rng.next() < 0.3 ? { text: `mundo ${rng.int(0, 99)}` } : {}),
  });
  const world: WorldState = { objects: {}, identities: {} };
  for (const id of [...targets.objects].sort()) world.objects[id] = entry();
  for (const k of [...targets.identities].sort()) world.identities[k] = entry();
  const ctx = { stage: after.project.stage, characters: after.project.characters, layouts: after.project.layouts };
  const ctx0 = { stage: before.project.stage, characters: before.project.characters, layouts: before.project.layouts };
  const r1 = createSlideResolver((id) => after.slides[id]);
  const r0 = createSlideResolver((id) => before.slides[id]);
  const eff = (o: SceneObject): unknown => {
    const x = effectiveOverrideOf(world, o);
    return { visible: x?.visible ?? !o.hidden, text: x?.text ?? plain(o), x: x?.x ?? o.x, y: x?.y ?? o.y };
  };
  const ids = Object.keys(after.slides).sort();
  let checked = 0;
  for (let i = 0; i < n && ids.length; i++) {
    const id = ids[rng.int(0, ids.length - 1)] as SlideId;
    const map = merged.get(id);
    const now = new Map<ObjectId, SceneObject>();
    forEachObject(r1.resolve(ctx, id).slide.objects, (o) => now.set(o.id, o));
    forEachObject(r0.resolve(ctx0, id).slide.objects, (o) => {
      const neu = now.get(map?.get(o.id) ?? o.id);
      expect(neu, `${id} ${o.id} sumiu`).toBeDefined();
      expect(eff(neu as SceneObject), `${id} ${o.id}`).toEqual(eff(o));
      checked++;
    });
  }
  return checked;
}
