// @vitest-environment node
/**
 * V07 — a compactação APLICADA nos jogos REAIS (cópias dos JSON de `local/projects` numa pasta temporária,
 * `skipIf`; nada dos jogos no repositório), pelo MESMO caminho da janela: `runCompaction` (seção a seção, cada uma
 * conferida contra o original no documento de agora e gravada pelo comando `compact.section` — uma entrada de
 * desfazer por seção). Mede os critérios do PLANO_F5 (V07):
 *
 * - SUB ep1: ≥ 90 % das falas do estilo A compactadas, essas falas ≥ 5× menores no JSON canônico;
 * - os 3 jogos: **0 diferença** no palco resolvido × original em TODOS os slides (oráculo à parte), **0 objeto
 *   fundido com referência de mundo** (contado com `collectWorldTargets`), válido com a F5 + íntegro + toda a
 *   família resolvível, verificador sem achado novo (por gravidade e código), mundo sorteado em 100 slides com o
 *   mesmo estado efetivo, desfazer = o documento IGUAL;
 * - JANTAR: as caixas de posição idêntica viram UM layout;
 * - o relatório por seção (antes/depois e os motivos de cada slide deixado de fora).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  collectWorldTargets,
  forEachObject,
  type ObjectId,
  type Project,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { afterAll, describe, expect, it } from 'vitest';
import { summarizePlans } from '../src/compact/apply.ts';
import { detectCompaction } from '../src/compact/detect.ts';
import { runCompaction, undoCompaction, type SectionOutcome } from '../src/compact/run.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { compactStore, expectDocSound, expectStageEqual, expectWorldStable, mergedOfPlans } from './compact-support.ts';
import { LOCAL_PROJECTS } from './support.ts';

const temps: string[] = [];
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});

const has = (game: string): boolean => existsSync(join(LOCAL_PROJECTS, game, 'project.json'));

/** Cópia (só os JSON) do projeto real numa pasta temporária, aberta como documento do editor. */
function realDoc(game: string): EditorDoc {
  const dir = mkdtempSync(join(tmpdir(), `vnbobo-v07-${game}-`));
  temps.push(dir);
  cpSync(join(LOCAL_PROJECTS, game, 'project.json'), join(dir, 'project.json'));
  cpSync(join(LOCAL_PROJECTS, game, 'chapters'), join(dir, 'chapters'), { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

interface Applied {
  doc: EditorDoc;
  after: EditorDoc;
  outcomes: SectionOutcome[];
}

/** O roteiro da janela pelo store, nas seções de um capítulo (ou do jogo inteiro); mede e relata por seção. */
async function apply(game: string, chapter?: string): Promise<Applied> {
  const doc = realDoc(game);
  const refs = doc.project.chapters
    .filter((c) => !chapter || c.id === chapter)
    .flatMap((c) => c.sections.map((s) => ({ chapter: c.id, section: s.id })));
  const store = compactStore(doc);
  const t0 = performance.now();
  const full = detectCompaction(doc, { sections: refs });
  const t1 = performance.now();
  const outcomes = await runCompaction(store, full, refs, { now: () => performance.now(), seed: `v07-${game}` });
  const t2 = performance.now();
  const after = store.getState().doc as EditorDoc;
  const sum = summarizePlans(outcomes.map((o) => o.plan));
  console.log(
    `[V07] ${game}${chapter ? ` ${chapter}` : ''}: detecção ${(t1 - t0).toFixed(0)} ms; conferir + gravar ${refs.length} seções pelo store ${(t2 - t1).toFixed(0)} ms (${store.getState().history.past.length} entradas de desfazer); ${sum.slides} slides compactados (${sum.linked} vinculados), ${sum.excluded} deixados de fora, ${sum.layouts} layouts, ${sum.characters} personagens, ${sum.roles} papéis; seções ${(sum.bytes.before / 1024).toFixed(0)} K → ${(sum.bytes.after / 1024).toFixed(0)} K (${(sum.bytes.before / Math.max(1, sum.bytes.after)).toFixed(1)}×)`,
  );
  for (const o of outcomes) {
    const r = full.sections.find((x) => x.chapter === o.ref.chapter && x.section === o.ref.section);
    console.log(
      `[V07]   ${o.ref.chapter}/${o.ref.section}: ${o.status}, ${r?.speech ?? 0} falas, ${o.plan.part.slides.length} compactados, ${o.plan.excluded.length} de fora pela conferência (${o.plan.rounds} rodada(s), ${o.plan.ms.toFixed(0)} ms), ${r?.leftOut.length ?? 0} deixados de fora pela detecção; ${(o.plan.bytes.before / 1024).toFixed(0)} K → ${(o.plan.bytes.after / 1024).toFixed(0)} K`,
    );
    for (const x of o.plan.excluded.slice(0, 3)) console.log(`[V07]     de fora: ${x.slide} (${x.code}) ${x.why}`);
    for (const x of (r?.leftOut ?? []).slice(0, 2)) console.log(`[V07]     detecção: ${x.slide} ${x.detail}`);
  }
  // o mesmo resultado pelo store e pelo roteiro puro já é conferido no sintético; aqui: desfazer = igual
  const t3 = performance.now();
  expect(undoCompaction(store, outcomes)).toBe(outcomes.filter((o) => o.status === 'applied').length);
  console.log(`[V07]   desfazer tudo: ${(performance.now() - t3).toFixed(0)} ms`);
  expect(store.getState().doc).toEqual(doc);
  return { doc, after, outcomes };
}

/** Nenhum objeto FUNDIDO (lado antigo nem novo) é alvo do mundo — contado à parte com `collectWorldTargets`. */
function expectNoWorldMerge(a: Applied): number {
  const targets = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  for (const s of Object.values(a.doc.slides)) collectWorldTargets(s, targets);
  for (const s of Object.values(a.after.slides)) collectWorldTargets(s, targets);
  const identity = new Map<ObjectId, string>();
  for (const d of [a.doc, a.after])
    for (const s of Object.values(d.slides))
      forEachObject(s.objects, (o) => {
        if (o.identity !== undefined) identity.set(o.id, o.identity);
      });
  let fused = 0;
  const bad: string[] = [];
  for (const o of a.outcomes)
    if (o.status === 'applied')
      for (const s of o.plan.part.slides)
        for (const [from, to] of Object.entries(s.merged)) {
          fused++;
          for (const id of [from, to]) {
            const k = identity.get(id);
            if (targets.objects.has(id) || (k !== undefined && targets.identities.has(k))) bad.push(`${s.id}: ${id}`);
          }
        }
  expect(bad.slice(0, 5)).toEqual([]);
  return fused;
}

/** "Verificador sem achado novo": por gravidade e código, nenhum sobe (os que descem ficam no log). */
function expectVerifierNoNew(a: Applied, label: string): void {
  const count = (d: EditorDoc): Map<string, number> => {
    const m = new Map<string, number>();
    for (const i of verifyProject(d.project, sectionFiles(d)).issues) {
      const k = `${i.severity}:${i.code}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const x = count(a.doc);
  const y = count(a.after);
  const changed = [...new Set([...x.keys(), ...y.keys()])]
    .filter((k) => x.get(k) !== y.get(k))
    .map((k) => `${k} ${x.get(k) ?? 0}→${y.get(k) ?? 0}`);
  console.log(`[V07]   verificador (${label}): ${changed.length ? changed.join(', ') : 'igual'}`);
  expect([...y].filter(([k, n]) => n > (x.get(k) ?? 0))).toEqual([]);
}

function expectSound(a: Applied, label: string): void {
  expectDocSound(a.after, label);
  const merged = mergedOfPlans(a.outcomes.filter((o) => o.status === 'applied').map((o) => o.plan));
  const t0 = performance.now();
  const n = expectStageEqual(a.doc, a.after, merged);
  console.log(
    `[V07]   palco resolvido × original: ${n} slides conferidos, 0 diferença (${(performance.now() - t0).toFixed(0)} ms)`,
  );
  const objects = expectWorldStable(a.doc, a.after, merged, `v07-${label}`, 100);
  console.log(`[V07]   mundo sorteado: ${objects} objetos conferidos em 100 slides`);
  console.log(`[V07]   fundidos: ${expectNoWorldMerge(a)}, 0 com referência de mundo`);
}

const bytes = (s: Slide | undefined): number => (s ? JSON.stringify(s, null, 2).length : 0);

describe.skipIf(!has('subteste'))('V07 — SUB TESTE() real (cópia), ep1', { timeout: 900_000 }, () => {
  it('≥ 90 % do estilo A compactado, ≥ 5× menor; 0 diferença; 0 fundido com mundo; verificador; desfazer', async () => {
    const a = await apply('subteste', 'ep1');
    const styleA = Object.values(a.doc.slides).filter(
      (s) =>
        s.id.startsWith('ep1.') &&
        (s.origin?.index ?? 0) >= 9 &&
        (s.origin?.index ?? 0) <= 766 &&
        s.objects.some((o) => o.name === 'Dialogue' && o.kind === 'shape' && o.text?.role === 'dialogue'),
    );
    const done = new Set(
      a.outcomes.filter((o) => o.status === 'applied').flatMap((o) => o.plan.part.slides.map((s) => s.id)),
    );
    const mine = styleA.filter((s) => done.has(s.id));
    const b0 = mine.reduce((n, s) => n + bytes(s), 0);
    const b1 = mine.reduce((n, s) => n + bytes(a.after.slides[s.id]), 0);
    console.log(
      `[V07]   estilo A: ${styleA.length} falas, ${mine.length} compactadas (${((100 * mine.length) / styleA.length).toFixed(1)} %), ${(b0 / 1024).toFixed(0)} K → ${(b1 / 1024).toFixed(0)} K (${(b0 / b1).toFixed(1)}×)`,
    );
    expect(styleA.length).toBeGreaterThan(400);
    expect(mine.length / styleA.length).toBeGreaterThanOrEqual(0.9);
    expect(b0 / b1).toBeGreaterThanOrEqual(5);
    expectSound(a, 'sub-ep1');
    expectVerifierNoNew(a, 'sub-ep1');
  });
});

describe.skipIf(!has('jantar'))('V07 — JANTAR real (cópia)', { timeout: 900_000 }, () => {
  it('as caixas de posição idêntica viram UM layout; 0 diferença; 0 fundido com mundo; verificador; desfazer', async () => {
    const a = await apply('jantar');
    const layouts = a.after.project.layouts ?? [];
    // o layout EFETIVO de cada slide compactado (os vinculados herdam o da base)
    const applied = a.outcomes.filter((o) => o.status === 'applied').flatMap((o) => o.plan.part.slides);
    const byLayout = new Map<string, number>();
    for (const s of applied) if (s.layout) byLayout.set(s.layout, (byLayout.get(s.layout) ?? 0) + 1);
    const main = [...byLayout].sort((x, y) => y[1] - x[1])[0];
    const def = layouts.find((l) => l.id === main?.[0]);
    const slot = def?.slots?.find((s) => s.role === 'dialogue');
    const box = def?.objects?.find((o) => o.id === slot?.object);
    const same = (x: number, y: number | undefined): boolean => Math.abs(x - (y ?? NaN)) < 0.5;
    const layoutOf = new Map(applied.map((s) => [s.id, s.layout]));
    let total = 0;
    let inMain = 0;
    let inOther = 0;
    for (const s of Object.values(a.doc.slides)) {
      const d = s.objects.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
      if (!d || !same(d.x, box?.x) || !same(d.y, box?.y) || !same(d.w, box?.w) || !same(d.h, box?.h)) continue;
      total++;
      const l = layoutOf.get(s.id);
      if (l === def?.id) inMain++;
      else if (l !== undefined) inOther++;
    }
    console.log(
      `[V07]   layouts ${layouts.length} (${[...byLayout].map(([k, n]) => `${k}: ${n}`).join(', ')}); caixas no lugar da do layout principal: ${total}; nele ${inMain} (${((100 * inMain) / total).toFixed(1)} %), em outro layout ${inOther}, como objeto ou de fora ${total - inMain - inOther}`,
    );
    expect(inMain / total).toBeGreaterThanOrEqual(0.9);
    expect(def?.slots?.some((s) => s.role === 'portrait')).toBe(true);
    expectSound(a, 'jantar');
    expectVerifierNoNew(a, 'jantar');
  });
});

describe.skipIf(!has('salve'))('V07 — Salve a Pátria real (cópia)', { timeout: 900_000 }, () => {
  it('0 diferença; 0 fundido com mundo; verificador; desfazer', async () => {
    const a = await apply('salve');
    expect(summarizePlans(a.outcomes.map((o) => o.plan)).slides).toBeGreaterThan(500);
    expectSound(a, 'salve');
    expectVerifierNoNew(a, 'salve');
  });
});

/**
 * COMPACTAR DE NOVO pelo store, como a janela (correção final da V07): cada passada é uma detecção NOVA no documento
 * de agora — `sections`: seção a seção ("Esta seção", o padrão da janela); `first-then-chapter`: a 1ª seção de cada
 * capítulo e depois o capítulo inteiro. Desfazer tudo = o original.
 */
async function applyAgain(game: string, flow: 'sections' | 'first-then-chapter', chapter?: string): Promise<Applied> {
  const doc = realDoc(game);
  const store = compactStore(doc);
  const outcomes: SectionOutcome[] = [];
  const t0 = performance.now();
  let passes = 0;
  for (const c of doc.project.chapters.filter((x) => !chapter || x.id === chapter)) {
    const refs = c.sections.map((s) => ({ chapter: c.id, section: s.id }));
    const plan = flow === 'sections' ? refs.map((r) => [r]) : [refs.slice(0, 1), refs];
    for (const p of plan) {
      const full = detectCompaction(store.getState().doc as EditorDoc, { sections: p });
      outcomes.push(...(await runCompaction(store, full, p, { seed: `v07-again-${game}` })));
      passes++;
    }
  }
  const after = store.getState().doc as EditorDoc;
  const sum = summarizePlans(outcomes.map((o) => o.plan));
  console.log(
    `[V07] de novo ${game}${chapter ? ` ${chapter}` : ''} (${flow}): ${passes} passadas em ${(performance.now() - t0).toFixed(0)} ms; ${sum.slides} slides compactados (${sum.linked} vinculados), ${sum.excluded} de fora; ${(after.project.layouts ?? []).length} layouts, ${after.project.characters.length - doc.project.characters.length} personagens novos`,
  );
  expect(undoCompaction(store, outcomes)).toBe(outcomes.filter((o) => o.status === 'applied').length);
  expect(store.getState().doc).toEqual(doc);
  return { doc, after, outcomes };
}

/** Nada repetido no projeto: nomes de layout; personagens (nome e cor). */
function expectNoRepeats(a: Applied): void {
  const names = (a.after.project.layouts ?? []).map((l) => l.name);
  expect(names.length - new Set(names).size).toBe(0);
  const chars = a.after.project.characters.map((c) => `${c.name}|${c.color ?? ''}`);
  expect(chars.filter((c, i) => chars.indexOf(c) !== i)).toEqual([]);
}

/** As falas compactadas com a caixa no lugar EXATO da do layout principal: no principal, noutro layout. */
function sameBox(a: Applied): { total: number; inMain: number; inOther: number; main: string } {
  const effective = (id: string): string | null => {
    let s = a.after.slides[id];
    if (!s?.line) return null;
    for (let n = 0; s && s.layout === undefined && s.inherits && n < 70; n++) s = a.after.slides[s.inherits.from];
    return s?.layout ?? null;
  };
  const use = new Map<string, number>();
  for (const id of Object.keys(a.after.slides)) {
    const l = effective(id);
    if (l) use.set(l, (use.get(l) ?? 0) + 1);
  }
  const main = [...use].sort((x, y) => y[1] - x[1])[0]?.[0] as string;
  const def = a.after.project.layouts?.find((l) => l.id === main);
  const box = def?.objects?.find((o) => o.id === def.slots?.find((s) => s.role === 'dialogue')?.object);
  const same = (x: number, y: number | undefined): boolean => Math.abs(x - (y ?? NaN)) < 0.5;
  let total = 0;
  let inMain = 0;
  let inOther = 0;
  for (const s of Object.values(a.doc.slides)) {
    const d = s.objects.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
    if (!d || !same(d.x, box?.x) || !same(d.y, box?.y) || !same(d.w, box?.w) || !same(d.h, box?.h)) continue;
    total++;
    const l = effective(s.id);
    if (l === main) inMain++;
    else if (l !== null) inOther++;
  }
  return { total, inMain, inOther, main };
}

describe.skipIf(!has('jantar'))('V07 — compactar de novo: JANTAR real (cópia)', { timeout: 900_000 }, () => {
  it('a Parte 1 e depois o capítulo, e seção a seção: a caixa num layout só, 0 personagem repetido; 0 diferença', async () => {
    for (const flow of ['first-then-chapter', 'sections'] as const) {
      const a = await applyAgain('jantar', flow);
      const b = sameBox(a);
      console.log(
        `[V07]   ${flow}: caixas no lugar da do layout principal (${b.main}): ${b.total}; nele ${b.inMain} (${((100 * b.inMain) / b.total).toFixed(1)} %), em outro layout ${b.inOther}`,
      );
      // antes da correção: seção a seção = 12 layouts para a mesma caixa; a Parte 1 e depois o capítulo = 56 + 651
      expect(b.inMain / b.total).toBeGreaterThanOrEqual(0.85);
      expect(b.inOther).toBeLessThanOrEqual(Math.ceil(b.total / 100));
      expect((a.after.project.layouts ?? []).length).toBeLessThanOrEqual(3);
      expectNoRepeats(a);
      expectSound(a, `jantar-${flow}`);
    }
  });
});

describe.skipIf(!has('salve'))('V07 — compactar de novo: Salve a Pátria real (cópia)', { timeout: 900_000 }, () => {
  it('seção a seção: sem layout nem personagem repetido; 0 diferença; desfazer = original', async () => {
    const a = await applyAgain('salve', 'sections');
    // antes da correção: 19 layouts (12 pelo capítulo de uma vez)
    expect((a.after.project.layouts ?? []).length).toBeLessThanOrEqual(12);
    expectNoRepeats(a);
    expectSound(a, 'salve-sections');
  });
});
