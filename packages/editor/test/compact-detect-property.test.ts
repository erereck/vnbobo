// @vitest-environment node
/**
 * V07a — PROPRIEDADE (semente fixa): seções sorteadas "como importadas" (`randomVnSpecs`: cenas, falas e
 * passos; sprite que anda, vira, sai, entra por cima do kit; falante que troca; ênfase, fonte encolhida,
 * outra fonte, dois parágrafos; kit colado de novo; ações de MUNDO de outros slides por ID e identidade,
 * `visible()`; minigames no meio). Em TODA semente:
 * - a sanidade independente não acha diferença (`verifyProposal`: palco resolvido = original, e o Morph
 *   com os vizinhos casa os mesmos objetos);
 * - nenhum objeto FUNDIDO é alcançado pelo mundo (`mergedWorldTargets`);
 * - o projeto proposto é válido, íntegro e resolvível;
 * - com um MUNDO SORTEADO (estado por ID e por identidade nos objetos do original; os saves antigos com
 *   `redirects.objects` nas sementes com `redirects: 'merged'`), a visibilidade, o texto e a pose EFETIVOS de
 *   cada objeto = os do original;
 * - o roteiro da V07 (1 a 3 seções, uma parte por seção sobre o documento de AGORA, às vezes na ordem
 *   inversa) passa nas três réguas em toda parte e dá o MESMO documento que aplicar tudo de uma vez.
 * `V07A_SEEDS=<n>` = rodada longa (padrão 60 sementes no portão).
 */
import {
  collectWorldTargets,
  createSlideResolver,
  effectiveOverrideOf,
  forEachObject,
  type ObjectId,
  type SceneObject,
  type WorldOverride,
  type WorldState,
} from '@vnbobo/format';
import { createRng } from '@vnbobo/runtime/core';
import { describe, expect, it } from 'vitest';
import {
  applyProposal,
  detectCompaction,
  mergedWorldTargets,
  sliceProposal,
  verifyProposal,
  verifyProposalWorld,
} from '../src/compact/detect.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { expectProposalSound, randomVnDoc } from './compact-detect-support.ts';

const SEEDS = Number(process.env['V07A_SEEDS'] ?? 60);

function plain(o: SceneObject): string | undefined {
  return o.kind === 'shape' ? o.text?.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : undefined;
}

/** Mundo sorteado: entradas por ID para os alvos do mundo e por identidade. */
function randomWorld(doc: EditorDoc, seed: number): WorldState {
  const rng = createRng(`mundo-${seed}`);
  const targets = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  for (const s of Object.values(doc.slides)) collectWorldTargets(s, targets);
  const entry = (): WorldOverride => {
    const w: WorldOverride = {};
    if (rng.next() < 0.6) w.visible = rng.next() < 0.5;
    if (rng.next() < 0.4) {
      w.x = rng.int(0, 900);
      w.y = rng.int(0, 500);
    }
    if (rng.next() < 0.2) w.text = `mundo ${rng.int(0, 99)}`;
    return w;
  };
  const world: WorldState = { objects: {}, identities: {} };
  for (const id of targets.objects) if (rng.next() < 0.8) world.objects[id] = entry();
  for (const k of targets.identities) if (rng.next() < 0.8) world.identities[k] = entry();
  return world;
}

/** Estado efetivo (visível, texto, pose) de um objeto com o mundo aplicado. */
function effective(world: WorldState, o: SceneObject): unknown {
  const w = effectiveOverrideOf(world, o);
  return { visible: w?.visible ?? !o.hidden, text: w?.text ?? plain(o), x: w?.x ?? o.x, y: w?.y ?? o.y };
}

describe(`V07a — propriedade com ${SEEDS} seções sorteadas`, { timeout: 600_000 }, () => {
  it('sanidade, regra do mundo, validade e mundo sorteado em toda semente', () => {
    let slides = 0;
    let compacted = 0;
    let linked = 0;
    let protectedN = 0;
    let checked = 0;
    let withCue = 0;
    let withPortrait = 0;
    let parts = 0;
    let again = 0;
    let againSeeds = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      // 1 a 3 seções seguidas; `redirects` dos fundidos nas sementes ímpares (o padrão é sem)
      const doc = randomVnDoc(seed, 40, 1 + (seed % 3));
      const redirects = seed % 2 ? 'merged' : 'none';
      // o gerador produz um projeto "importado" válido e íntegro (a régua é ele)
      expectProposalSound(doc, { ...detectCompaction(doc, { sections: [] }), slides: [] });
      const p = detectCompaction(doc, { redirects });
      expect(verifyProposal(doc, p), `semente ${seed}`).toEqual([]);
      expect(mergedWorldTargets(doc, p), `semente ${seed}`).toEqual([]);
      // a régua da V07 (`verifyProposalWorld`) e, abaixo, o mesmo critério escrito à parte (oráculo independente)
      expect(verifyProposalWorld(doc, p, { seed: `mundo-${seed}` }), `semente ${seed}`).toEqual([]);
      const after = expectProposalSound(doc, p);
      slides += Object.keys(doc.slides).length;
      compacted += p.slides.length;
      linked += p.slides.filter((s) => s.role === 'dependent').length;
      protectedN += p.slides.reduce((n, s) => n + s.counts.protected, 0);
      withCue += p.layouts.filter((l) => l.layout.entrances?.some((x) => x.after === 'text')).length;
      withPortrait += p.layouts.filter((l) => l.layout.slots?.some((x) => x.role === 'portrait')).length;
      // mundo sorteado: o do jogo (alvos do mundo por ID e identidade) e o de um save antigo (com redirects)
      const world = randomWorld(doc, seed);
      const redirected: WorldState = { objects: {}, identities: world.identities };
      for (const [k, v] of Object.entries(world.objects)) redirected.objects[p.redirects[k] ?? k] = v;
      const ctx = { stage: after.project.stage, characters: after.project.characters, layouts: after.project.layouts };
      const resolver = createSlideResolver((id) => after.slides[id]);
      for (const s of p.slides) {
        const now = new Map<ObjectId, SceneObject>();
        forEachObject(resolver.resolve(ctx, s.id).slide.objects, (o) => now.set(o.id, o));
        forEachObject(doc.slides[s.id]?.objects ?? [], (o) => {
          const neu = now.get(s.merged[o.id] ?? o.id) as SceneObject;
          // as vagas do layout mostram a fala (texto/estilo vêm da `line`); o resto é o mesmo objeto
          const a = effective(world, o) as Record<string, unknown>;
          const b = effective(world, neu) as Record<string, unknown>;
          const c = effective(redirected, neu) as Record<string, unknown>;
          expect(b, `semente ${seed}: ${s.id} ${o.id}`).toEqual(a);
          expect(c, `semente ${seed}: ${s.id} ${o.id} (save antigo)`).toEqual(a);
          checked++;
        });
      }
      // o roteiro da V07: uma parte por seção (na ordem inversa a cada 4 sementes), as TRÊS réguas no documento de
      // AGORA; no fim, o mesmo documento de aplicar tudo de uma vez (slides e projeto, ordem inclusive)
      const refs = p.sections.map((r) => ({ chapter: r.chapter, section: r.section }));
      if (seed % 4 === 3) refs.reverse();
      let now = doc;
      for (const ref of refs) {
        const part = sliceProposal(p, [ref], now.project);
        const at = `semente ${seed}, ${ref.section}`;
        expect(verifyProposal(now, part), at).toEqual([]);
        expect(verifyProposalWorld(now, part, { seed: `parte-${seed}` }), at).toEqual([]);
        expect(mergedWorldTargets(now, part), at).toEqual([]);
        now = applyProposal(now, part);
        parts++;
      }
      expect(now.slides, `semente ${seed}`).toEqual(after.slides);
      expect(now.project, `semente ${seed}`).toEqual(after.project);
      // procurar de novo no compactado (não é exigido vazio: ver o CONTRACT; medido)
      const q = detectCompaction(now);
      expect(verifyProposal(now, q), `semente ${seed} (2ª passada)`).toEqual([]);
      expect(mergedWorldTargets(now, q), `semente ${seed} (2ª passada)`).toEqual([]);
      again += q.slides.length;
      if (q.slides.length) againSeeds++;
    }
    console.log(
      `[V07a] propriedade: ${SEEDS} sementes, ${slides} slides, ${compacted} propostos (${linked} vinculados), ${protectedN} objetos protegidos pelo mundo, ${checked} objetos conferidos com mundo sorteado; layouts com o sinal do fim do texto ${withCue}, com vaga de retrato ${withPortrait}; ${parts} partes aplicadas seção a seção; procurar de novo: ${again} propostos em ${againSeeds} sementes`,
    );
    expect(linked).toBeGreaterThan(slides / 3);
  });
});
