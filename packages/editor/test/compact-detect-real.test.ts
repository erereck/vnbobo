// @vitest-environment node
/**
 * V07a — detecção da compactação nos jogos REAIS (cópias dos JSON de `local/projects`, `skipIf`; nada dos
 * jogos no repositório). Mede o que o PLANO_F5 (V07) pede da detecção:
 * - SUB ep1: ≥ 90 % das falas do ESTILO A compactadas (a análise: 476 slides do ep1, 9–766, caixa
 *   "Dialogue"), essas falas ≥ 5× menores no JSON canônico;
 * - JANTAR: as caixas de posição idêntica viram UM layout (a análise: 795 em 801);
 * - os 3 jogos: 0 diferença no palco resolvido × original (TODOS os propostos, `verifyProposal` — com o
 *   Morph dos vizinhos), 0 objeto fundido alcançado pelo mundo, projeto proposto válido + íntegro +
 *   resolvível, e o mundo sorteado (100 slides) dando o mesmo estado efetivo;
 * - os 3 jogos (o SUB inteiro): o roteiro da V07 seção por seção — as TRÊS réguas vazias em toda parte, sobre
 *   o documento de agora, com e sem `redirects` — dá o mesmo documento que tudo de uma vez; o verificador sem
 *   achado novo; procurar de novo no compactado (medido);
 * - relatório por seção (antes/depois e os motivos de cada fala deixada de fora).
 */
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  collectWorldTargets,
  createSlideResolver,
  effectiveOverrideOf,
  forEachObject,
  type ObjectId,
  type Project,
  type SceneObject,
  type SectionFile,
  type WorldOverride,
  type WorldState,
} from '@vnbobo/format';
import { createRng } from '@vnbobo/runtime/core';
import { verifyProject } from '@vnbobo/verify';
import { afterAll, describe, expect, it } from 'vitest';
import {
  applyProposal,
  detectCompaction,
  mergedWorldTargets,
  sliceProposal,
  verifyProposal,
  verifyProposalWorld,
  type CompactionProposal,
} from '../src/compact/detect.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { expectProposalSound } from './compact-detect-support.ts';
import { LOCAL_PROJECTS } from './support.ts';

const temps: string[] = [];
afterAll(() => {
  for (const t of temps) rmSync(t, { recursive: true, force: true });
});

const has = (game: string): boolean => existsSync(join(LOCAL_PROJECTS, game, 'project.json'));

/** Cópia (só os JSON) do projeto real numa pasta temporária, aberta como documento do editor. */
function realDoc(game: string): EditorDoc {
  const dir = mkdtempSync(join(tmpdir(), `vnbobo-v07a-${game}-`));
  temps.push(dir);
  cpSync(join(LOCAL_PROJECTS, game, 'project.json'), join(dir, 'project.json'));
  cpSync(join(LOCAL_PROJECTS, game, 'chapters'), join(dir, 'chapters'), { recursive: true });
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const files = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, files);
}

function plain(o: SceneObject): string | undefined {
  return o.kind === 'shape' ? o.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : undefined;
}

/** Mundo sorteado nos alvos do mundo (ID e identidade) → estado efetivo igual em `n` slides sorteados. */
function expectWorldStable(doc: EditorDoc, p: CompactionProposal, seed: string, n = 100): number {
  const rng = createRng(seed);
  const targets = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  for (const s of Object.values(doc.slides)) collectWorldTargets(s, targets);
  const entry = (): WorldOverride => ({
    visible: rng.next() < 0.5,
    x: rng.int(0, 900),
    y: rng.int(0, 500),
    ...(rng.next() < 0.3 ? { text: `mundo ${rng.int(0, 99)}` } : {}),
  });
  const world: WorldState = { objects: {}, identities: {} };
  for (const id of targets.objects) world.objects[id] = entry();
  for (const k of targets.identities) world.identities[k] = entry();
  const old: WorldState = { objects: {}, identities: world.identities };
  for (const [k, v] of Object.entries(world.objects)) old.objects[p.redirects[k] ?? k] = v;
  const after = { ...doc, project: p.project, slides: { ...doc.slides } };
  for (const s of p.slides) after.slides[s.id] = s.slide;
  const ctx = { stage: p.project.stage, characters: p.project.characters, layouts: p.project.layouts };
  const resolver = createSlideResolver((id) => after.slides[id]);
  const eff = (w: WorldState, o: SceneObject): unknown => {
    const x = effectiveOverrideOf(w, o);
    return { visible: x?.visible ?? !o.hidden, text: x?.text ?? plain(o), x: x?.x ?? o.x, y: x?.y ?? o.y };
  };
  let checked = 0;
  for (let i = 0; i < n && p.slides.length; i++) {
    const s = p.slides[rng.int(0, p.slides.length - 1)];
    if (!s) continue;
    const now = new Map<ObjectId, SceneObject>();
    forEachObject(resolver.resolve(ctx, s.id).slide.objects, (o) => now.set(o.id, o));
    forEachObject(doc.slides[s.id]?.objects ?? [], (o) => {
      const neu = now.get(s.merged[o.id] ?? o.id) as SceneObject;
      expect(eff(world, neu), `${s.id} ${o.id}`).toEqual(eff(world, o));
      expect(eff(old, neu), `${s.id} ${o.id} (save antigo)`).toEqual(eff(world, o));
      checked++;
    });
  }
  return checked;
}

function report(game: string, p: CompactionProposal, ms: number): void {
  const before = p.sections.reduce((n, r) => n + r.bytes.before, 0);
  const after = p.sections.reduce((n, r) => n + r.bytes.after, 0);
  console.log(
    `[V07a] ${game}: detecção ${ms.toFixed(0)} ms; ${p.slides.length} propostos; ${p.layouts.length} layouts (${p.layouts
      .map((l) => l.slides)
      .join(
        '/',
      )}); ${p.characters.length} personagens; seções ${(before / 1024).toFixed(0)} K → ${(after / 1024).toFixed(0)} K (${(before / after).toFixed(1)}×); redirects ${Object.keys(p.redirects).length}`,
  );
  for (const r of p.sections)
    console.log(
      `[V07a]   ${r.chapter}/${r.section}: ${r.slides} slides, ${r.speech} falas, ${r.compacted} compactadas (${r.dependents} vinculadas, ${r.layoutBases} bases e ${r.layoutSingles} sozinhas no layout, ${r.objectMode} caixa como objeto), ${r.steps} passos, ${r.sequences} sequências, ${r.leftOut.length} de fora, ${r.protected} protegidos; ${(r.bytes.before / 1024).toFixed(0)} K → ${(r.bytes.after / 1024).toFixed(0)} K`,
    );
}

function run(game: string, chapter?: string): { doc: EditorDoc; p: CompactionProposal } {
  const doc = realDoc(game);
  const sections = doc.project.chapters
    .filter((c) => !chapter || c.id === chapter)
    .flatMap((c) => c.sections.map((s) => ({ chapter: c.id, section: s.id })));
  const t0 = performance.now();
  const p = detectCompaction(doc, { sections });
  report(game, p, performance.now() - t0);
  return { doc, p };
}

function expectSane(doc: EditorDoc, p: CompactionProposal, seed: string): void {
  expect(verifyProposal(doc, p)).toEqual([]);
  expect(mergedWorldTargets(doc, p)).toEqual([]);
  expectProposalSound(doc, p);
  // a régua da V07 com TODOS os propostos e, à parte, o oráculo independente em 100 slides sorteados
  const t0 = performance.now();
  expect(verifyProposalWorld(doc, p, { seed })).toEqual([]);
  console.log(`[V07a]   verifyProposalWorld: ${p.slides.length} slides em ${(performance.now() - t0).toFixed(0)} ms`);
  const checked = expectWorldStable(doc, p, seed);
  console.log(`[V07a]   mundo sorteado: ${checked} objetos conferidos (100 slides)`);
}

/**
 * "Verificador sem achado novo" (o critério da V07, medido já aqui): os achados do `@vnbobo/verify` no projeto
 * compactado, por gravidade e código, nunca SOBEM em relação ao original (os que descem — o ▶ do layout por cima
 * desimpede a ampliação do toque, por exemplo — ficam registrados no log).
 */
function expectVerifierNoNew(doc: EditorDoc, p: CompactionProposal, label: string): void {
  const count = (d: EditorDoc): Map<string, number> => {
    const m = new Map<string, number>();
    for (const i of verifyProject(d.project, sectionFiles(d)).issues) {
      const k = `${i.severity}:${i.code}`;
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  };
  const a = count(doc);
  const b = count(applyProposal(doc, p));
  const changed = [...new Set([...a.keys(), ...b.keys()])]
    .filter((k) => a.get(k) !== b.get(k))
    .map((k) => `${k} ${a.get(k) ?? 0}→${b.get(k) ?? 0}`);
  console.log(`[V07a]   verificador (${label}): ${changed.length ? changed.join(', ') : 'igual'}`);
  expect([...b].filter(([k, n]) => n > (a.get(k) ?? 0))).toEqual([]);
}

/**
 * O roteiro da V07 (CONTRACT, "Para a V07", passo 3): uma parte por seção sobre o documento de AGORA, as TRÊS
 * réguas vazias em TODA parte (`verifyProposal`, `verifyProposalWorld`, `mergedWorldTargets` — a 3ª recusava as
 * seções seguintes à 1ª pelos `redirects` dela), e no fim o MESMO documento (slides e projeto, ordem dos
 * personagens e layouts inclusive) que aplicar tudo de uma vez. Com `redirects: 'merged'` (o caso que falhava)
 * e com o padrão. Devolve o que a 2ª passada (procurar de novo no compactado) ainda propõe: quantas falas, e
 * quantos layouts e personagens NOVOS (desde a correção final da V07 ela REAPROVEITA os layouts e personagens da
 * 1ª — as falas que acha passam a usar um layout que já existe).
 */
function expectSliced(
  doc: EditorDoc,
  p: CompactionProposal,
  label: string,
): { again: number; newLayouts: number; newCharacters: number } {
  const sections = p.sections.map((r) => ({ chapter: r.chapter, section: r.section }));
  const merged = detectCompaction(doc, { sections, redirects: 'merged' });
  expect(merged.slides).toEqual(p.slides);
  expect(Object.keys(merged.redirects).length).toBeGreaterThan(0);
  let again = 0;
  let newLayouts = 0;
  let newCharacters = 0;
  for (const proposal of [merged, p]) {
    const t0 = performance.now();
    const whole = applyProposal(doc, proposal);
    let now = doc;
    for (const r of sections) {
      const part = sliceProposal(proposal, [r], now.project);
      const at = `${label} ${r.chapter}/${r.section}`;
      expect(verifyProposal(now, part), at).toEqual([]);
      expect(verifyProposalWorld(now, part, { seed: at }), at).toEqual([]);
      expect(mergedWorldTargets(now, part), at).toEqual([]);
      now = applyProposal(now, part);
    }
    expect(now.slides).toEqual(whole.slides);
    expect(now.project).toEqual(whole.project);
    expect(now.project.characters.map((c) => c.id)).toEqual(whole.project.characters.map((c) => c.id));
    const q = detectCompaction(now, { sections });
    expect(verifyProposal(now, q)).toEqual([]);
    expect(mergedWorldTargets(now, q)).toEqual([]);
    again = q.slides.length;
    newLayouts = q.layouts.filter((l) => !l.existing).length;
    newCharacters = q.characters.filter((c) => !c.existing).length;
    // nada se repete no projeto depois da 2ª passada (nomes de layout e personagens)
    const after = applyProposal(now, q);
    const names = (after.project.layouts ?? []).map((l) => l.name);
    expect(new Set(names).size, `${label} nomes de layout`).toBe(names.length);
    const chars = after.project.characters.map((c) => `${c.name}|${c.color ?? ''}`);
    expect(new Set(chars).size, `${label} personagens`).toBe(chars.length);
    console.log(
      `[V07a]   seção por seção (${proposal === merged ? "redirects: 'merged'" : 'padrão'}): ${sections.length} partes, 3 réguas vazias em todas, = tudo de uma vez, em ${(performance.now() - t0).toFixed(0)} ms; procurar de novo: ${q.slides.length}, ${newLayouts} layouts e ${newCharacters} personagens novos (${q.slides
        .slice(0, 4)
        .map((s) => `${s.id} ${s.mode}`)
        .join(', ')})`,
    );
  }
  return { again, newLayouts, newCharacters };
}

describe.skipIf(!has('subteste'))('V07a — SUB TESTE() real (cópia), ep1', { timeout: 600_000 }, () => {
  it('≥ 90 % das falas do estilo A compactadas, ≥ 5× menores; 0 diferença; 0 fundido com mundo', () => {
    const { doc, p } = run('subteste', 'ep1');
    const styleA = Object.values(doc.slides).filter(
      (s) =>
        s.id.startsWith('ep1.') &&
        (s.origin?.index ?? 0) >= 9 &&
        (s.origin?.index ?? 0) <= 766 &&
        s.objects.some((o) => o.name === 'Dialogue' && o.kind === 'shape' && o.text?.role === 'dialogue'),
    );
    const byId = new Map(p.slides.map((s) => [s.id, s]));
    const done = styleA.filter((s) => byId.has(s.id));
    const b0 = done.reduce((n, s) => n + (byId.get(s.id)?.bytes.before ?? 0), 0);
    const b1 = done.reduce((n, s) => n + (byId.get(s.id)?.bytes.after ?? 0), 0);
    console.log(
      `[V07a]   estilo A: ${styleA.length} falas, ${done.length} compactadas (${((100 * done.length) / styleA.length).toFixed(1)} %), ${(b0 / 1024).toFixed(0)} K → ${(b1 / 1024).toFixed(0)} K (${(b0 / b1).toFixed(1)}×)`,
    );
    expect(styleA.length).toBeGreaterThan(400);
    expect(done.length / styleA.length).toBeGreaterThanOrEqual(0.9);
    expect(b0 / b1).toBeGreaterThanOrEqual(5);
    expectSane(doc, p, 'sub-ep1');
    expect(p.redirects).toEqual({});
    expectSliced(doc, p, 'sub-ep1');
  });

  it('o jogo INTEIRO: 0 diferença, 0 fundido com mundo, o roteiro da V07 seção por seção; procurar de novo reaproveita', () => {
    const { doc, p } = run('subteste');
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(mergedWorldTargets(doc, p)).toEqual([]);
    expectVerifierNoNew(doc, p, 'sub');
    // procurar de novo: só falas que passam a usar um layout que JÁ existe (uma caixa a até a folga da do layout,
    // que na 1ª passada ficou num grupo de menos de 3 falas) — nenhum layout nem personagem novo
    const again = expectSliced(doc, p, 'sub');
    expect(again.newLayouts).toBe(0);
    expect(again.newCharacters).toBe(0);
    expect(again.again).toBeLessThanOrEqual(Math.ceil(p.slides.length / 100));
  });
});

describe.skipIf(!has('jantar'))('V07a — JANTAR real (cópia)', { timeout: 600_000 }, () => {
  it('as caixas de posição idêntica viram UM layout; 0 diferença; 0 fundido com mundo', () => {
    const { doc, p } = run('jantar');
    const main = [...p.layouts].sort((a, b) => b.slides - a.slides)[0];
    expect(main?.slides).toBeGreaterThanOrEqual(700);
    // a caixa do layout está no lugar da análise (@(23,0 %, 9,2 %) 54,0 % × 20,7 %)
    const slot = main?.layout.slots?.find((s) => s.role === 'dialogue');
    const box = main?.layout.objects?.find((o) => o.id === slot?.object);
    expect(Math.round(((box?.x ?? 0) / doc.project.stage.w) * 1000) / 10).toBe(23);
    expect(Math.round(((box?.w ?? 0) / doc.project.stage.w) * 1000) / 10).toBe(54);
    // as caixas de fala NO MESMO LUGAR da do layout: quantas foram para ele, para outro layout, ou ficaram
    const byId = new Map(p.slides.map((s) => [s.id, s]));
    const same = (a: number, b: number | undefined): boolean => Math.abs(a - (b ?? NaN)) < 0.5;
    let total = 0;
    let inMain = 0;
    let inOther = 0;
    for (const s of Object.values(doc.slides)) {
      const d = s.objects.find((o) => o.kind === 'shape' && o.text?.role === 'dialogue');
      if (!d || !same(d.x, box?.x) || !same(d.y, box?.y) || !same(d.w, box?.w) || !same(d.h, box?.h)) continue;
      total++;
      const layout = byId.get(s.id)?.layout;
      if (layout === main?.layout.id) inMain++;
      else if (layout !== undefined) inOther++;
    }
    console.log(
      `[V07a]   caixas no lugar da do layout principal: ${total}; no layout principal ${inMain} (${((100 * inMain) / total).toFixed(1)} %), em outro layout ${inOther}, como objeto ou de fora ${total - inMain - inOther}`,
    );
    expect(inMain / total).toBeGreaterThanOrEqual(0.9);
    // o ícone do falante virou VAGA DE RETRATO (trocar o falante troca o retrato) e os personagens têm o ícone
    expect(main?.layout.slots?.some((s) => s.role === 'portrait')).toBe(true);
    expect(p.characters.filter((c) => c.character.icon !== undefined).length).toBeGreaterThan(5);
    expectSane(doc, p, 'jantar');
    expectVerifierNoNew(doc, p, 'jantar');
    // a 2ª passada ainda acha poucas (≤ 1 %: falas que um grupo deixou de fora por uma peça do kit diferente do
    // modelo — CONTRACT, desvio 13)
    const again = expectSliced(doc, p, 'jantar');
    expect(again.again).toBeLessThanOrEqual(Math.ceil(p.slides.length / 100));
    // um grupo dessas (a peça do kit que o layout da 1ª não tem) ainda ganha um layout próprio — com nome único
    // (conferido em `expectSliced`); nenhum personagem novo (os da 1ª passada são reaproveitados)
    expect(again.newLayouts).toBeLessThanOrEqual(1);
    expect(again.newCharacters).toBe(0);
  });
});

describe.skipIf(!has('salve'))('V07a — Salve a Pátria real (cópia)', { timeout: 600_000 }, () => {
  it('0 diferença; 0 fundido com mundo; o layout da caixa padrão (com a máquina de escrever e o Z)', () => {
    const { doc, p } = run('salve');
    const main = [...p.layouts].sort((a, b) => b.slides - a.slides)[0];
    expect(main?.slides).toBeGreaterThanOrEqual(400);
    // a análise (salve.md §5): "Expandir" por letra de 250 ms a 10 % (25 ms por letra) e o Z esmaecendo 500 ms
    // depois do texto — no layout, como máquina de escrever e entrada `after: 'text'`
    const tw = main?.layout.typewriter;
    const z = main?.layout.entrances?.find((x) => x.after === 'text');
    const zMs = Math.max(...(z?.effect.behaviors ?? []).map((b) => b.delay + (typeof b.dur === 'number' ? b.dur : 0)));
    console.log(
      `[V07a]   salve, layout principal: máquina de escrever ${tw?.letterMs} ms por letra (efeito ${tw?.custom?.presetId}); Z: efeito ${z?.effect.presetId}, ${zMs} ms, ${z?.delayMs ?? 0} ms depois do texto`,
    );
    expect(tw?.letterMs).toBe(25);
    expect(z?.effect.class).toBe('entr');
    expect(zMs).toBe(500);
    expectSane(doc, p, 'salve');
    expectVerifierNoNew(doc, p, 'salve');
    expect(expectSliced(doc, p, 'salve')).toEqual({ again: 0, newLayouts: 0, newCharacters: 0 });
  });
});
