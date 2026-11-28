// @vitest-environment node
/**
 * V07 — APLICAR a compactação (`src/compact/apply.ts`, `src/compact/run.ts`, o comando `compact.section`), sobre o
 * projeto SINTÉTICO "como um importado" da V07a (`compact-detect-support.ts`; nada dos jogos):
 *
 * - o plano de UMA seção passa nas três réguas contra o original (palco + Morph, mundo sorteado, fundido alcançado
 *   pelo mundo); o que difere FICA DE FORA com o motivo (a base leva as falas dela) e o resto vai;
 * - o comando grava o plano numa entrada de desfazer por seção; desfazer devolve o documento IGUAL; plano de outro
 *   documento = recusa ("procure de novo");
 * - depois de cada seção: válido com a F5, íntegro, toda a família resolvível; no fim, o palco resolvido de TODO
 *   slide = o original e o estado efetivo com um mundo sorteado = o do original (oráculos à parte);
 * - `text.role` nas caixas que SOBRAM (a caixa como objeto, a base que fica como está) quando a importação não marcou;
 * - a confirmação: nomes dos layouts e das variantes (o palco não muda);
 * - propriedade com semente: seções sorteadas pelo store, passo a passo, = o roteiro puro; desfazer tudo = original.
 */
import {
  forEachObject,
  type ObjectOverride,
  type SceneObject,
  type ShapeObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyPlan,
  compactDocument,
  isEmptyPlan,
  planProblems,
  planSection,
  renamableCharacter,
  renameProposal,
  summarizePlans,
} from '../src/compact/apply.ts';
import { detectCompaction, type CompactionProposal, type SlideCompaction } from '../src/compact/detect.ts';
import { runCompaction, undoCompaction } from '../src/compact/run.ts';
import { COMPACT_STALE, compactSection } from '../src/doc/commands/compact.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { changedSince, createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { CHAPTER, randomVnDoc, SECTION, vnDoc, type SlideSpec } from './compact-detect-support.ts';
import { compactStore, expectDocSound, expectStageEqual, expectWorldStable, mergedOfPlans } from './compact-support.ts';

const id = (n: number): SlideId => `${CHAPTER}.s${n}`;
const REF = { chapter: CHAPTER, section: SECTION };
const now = (): (() => number) => {
  let t = 0;
  return () => (t += 1);
};

/** Uma conversa "importada" (slides 1..14): base sem fala, falas irmãs, passo com Morph, cena nova, desafio. */
const SPECS: SlideSpec[] = [
  /* 1 */ { kind: 'beat' },
  /* 2 */ { speaker: 'Ana', text: 'Bom dia.' },
  /* 3 */ { speaker: 'Beto', text: 'Bom dia, Ana.' },
  /* 4 */ { speaker: 'Ana', text: 'Vou ali.', a: { x: 340 } },
  /* 5 */ { speaker: 'Ana', runs: [{ text: 'Volto ' }, { text: 'já', style: { bold: false } }, { text: '.' }] },
  /* 6 */ { speaker: 'Ana', runs: [{ text: 'Outra ' }, { text: 'fonte', style: { font: 'Arimo' } }], a: { x: 340 } },
  /* 7 */ { speaker: null, text: 'Silêncio.', a: { x: 340 } },
  /* 8 */ { kind: 'beat', morph: true, a: { x: 340 }, b: { x: 600 } },
  /* 9 */ { speaker: 'Beto', text: 'Enfim.', a: { x: 340 }, b: { x: 600 } },
  /* 10 */ { speaker: 'Ana', text: 'Outro lugar.', bg: 'bg2' },
  /* 11 */ { speaker: 'Beto', text: 'Sim.', bg: 'bg2' },
  /* 12 */ { kind: 'minigame' },
  /* 13 */ { speaker: 'Ana', text: 'Um', secondParagraph: 'e dois.' },
  /* 14 */ { speaker: 'Ana', text: 'Depois do desafio.' },
];

function setup(specs = SPECS, extra: [string, SlideSpec[]][] = []) {
  const doc = vnDoc(specs, extra.length ? { extraSections: extra } : {});
  const full = detectCompaction(doc);
  return { doc, full };
}

const objectsOf = (s: Slide): SceneObject[] => {
  const out: SceneObject[] = [];
  forEachObject(s.objects, (o) => out.push(o));
  return out;
};

describe('V07 — o plano de uma seção (as três réguas contra o original)', () => {
  it('a seção inteira passa: nada de fora, válido com a F5, íntegro, palco e mundo iguais ao original', () => {
    const { doc, full } = setup();
    const plan = planSection(doc, full, REF, { now: now() });
    expect(plan.error).toBeUndefined();
    expect(plan.excluded).toEqual([]);
    expect(plan.rounds).toBe(1);
    expect(plan.part.slides.length).toBe(full.slides.length);
    expect(planProblems(plan)).toEqual([]);
    expect(plan.bytes.after).toBeLessThan(plan.bytes.before);
    expect(plan.ms).toBeGreaterThan(0);
    // os slides gravados = os da proposta (aqui a importação já marcou os papéis: nada além)
    expect(Object.keys(plan.slides).sort()).toEqual(full.slides.map((s) => s.id).sort());
    for (const s of full.slides) expect(plan.slides[s.id]).toEqual(s.slide);
    const after = applyPlan(doc, plan);
    expectDocSound(after, 'plano');
    const merged = mergedOfPlans([plan]);
    expect(expectStageEqual(doc, after, merged)).toBe(Object.keys(doc.slides).length);
    expect(expectWorldStable(doc, after, merged, 'v07-plano', 40)).toBeGreaterThan(100);
    expect(isEmptyPlan(plan)).toBe(false);
  });

  it('um slide que difere do original FICA DE FORA com o motivo; o resto da seção vai', () => {
    const { doc, full } = setup();
    // a proposta adulterada: a fala 4 com o sprite A noutro lugar (o palco mudaria)
    const four = full.slides.find((s) => s.id === id(4)) as SlideCompaction;
    const sprite = Object.keys(four.slide.overrides ?? {})[0] as string;
    const tampered: CompactionProposal = {
      ...full,
      slides: full.slides.map((s) =>
        s.id === id(4)
          ? {
              ...s,
              slide: {
                ...s.slide,
                overrides: {
                  ...s.slide.overrides,
                  [sprite]: { ...s.slide.overrides?.[sprite], x: 10 } as ObjectOverride,
                },
              },
            }
          : s,
      ),
    };
    const plan = planSection(doc, tampered, REF);
    expect(plan.excluded.map((x) => [x.slide, x.code])).toEqual([[id(4), 'stage']]);
    expect(plan.excluded[0]?.why).toMatch(/palco mudaria/);
    expect(plan.part.slides.map((s) => s.id)).not.toContain(id(4));
    expect(plan.part.slides.length).toBe(full.slides.length - 1);
    const after = applyPlan(doc, plan);
    expect(after.slides[id(4)]).toBe(doc.slides[id(4)]); // como estava no original
    expectDocSound(after, 'de fora');
    expectStageEqual(doc, after, mergedOfPlans([plan]));
  });

  it('uma BASE de fora leva as falas que herdam dela (sem ela, o palco não se reproduz)', () => {
    const { doc, full } = setup();
    const base = full.slides.find((s) => s.role === 'base' && full.slides.some((d) => d.base === s.id));
    expect(base).toBeDefined();
    const b = base as SlideCompaction;
    const tampered: CompactionProposal = {
      ...full,
      slides: full.slides.map((s) =>
        s.id === b.id ? { ...s, slide: { ...s.slide, background: { type: 'solid', color: '#123456' } } } : s,
      ),
    };
    const plan = planSection(doc, tampered, REF);
    const dependents = full.slides.filter((s) => s.base === b.id).map((s) => s.id);
    expect(plan.excluded.find((x) => x.slide === b.id)?.code).toBe('stage');
    for (const d of dependents) expect(plan.excluded.find((x) => x.slide === d)?.code, d).toBe('base');
    const after = applyPlan(doc, plan);
    expectDocSound(after, 'base de fora');
    expectStageEqual(doc, after, mergedOfPlans([plan]));
  });

  it('o mundo passou a alcançar um objeto que a proposta fundia: a fala fica de fora (o resto vai)', () => {
    const { doc, full } = setup();
    // depois da detecção, o desafio passou a esconder o sprite A da fala 3 (fundido no da base pela proposta)
    const three = full.slides.find((s) => s.id === id(3)) as SlideCompaction;
    const fused = Object.keys(three.merged).find((k) => k.endsWith('/3')) as string;
    expect(fused).toBeDefined();
    const game = doc.slides[id(12)] as Slide;
    const changed: EditorDoc = {
      ...doc,
      slides: { ...doc.slides, [id(12)]: { ...game, onEnter: [{ do: 'hide', targets: [fused] }] } },
    };
    const plan = planSection(changed, full, REF);
    const out = plan.excluded.find((x) => x.slide === id(3));
    expect(['world', 'merged']).toContain(out?.code);
    expect(plan.part.slides.some((s) => s.id === id(3))).toBe(false);
    const after = applyPlan(changed, plan);
    expectDocSound(after, 'mundo');
    expectStageEqual(changed, after, mergedOfPlans([plan]));
    expect(expectWorldStable(changed, after, mergedOfPlans([plan]), 'v07-mundo', 60)).toBeGreaterThan(0);
  });

  it('nada a compactar (o desafio sozinho) = plano vazio', () => {
    const { doc, full } = setup([{ kind: 'minigame' }, { kind: 'minigame' }]);
    const plan = planSection(doc, full, REF);
    expect(isEmptyPlan(plan)).toBe(true);
    expect(plan.part.slides).toEqual([]);
  });
});

describe('V07 — o comando (uma entrada de desfazer por seção)', () => {
  it('grava o plano numa entrada; só a seção e o project.json mudam; desfazer devolve o documento IGUAL', () => {
    const { doc, full } = setup();
    const store = compactStore(doc);
    const plan = planSection(doc, full, REF);
    expect(store.getState().dispatch(compactSection, { plan })).toBe(true);
    const s = store.getState();
    expect(s.history.past.length).toBe(1);
    expect(s.history.past[0]?.label).toBe(`Compactar falas — ${SECTION}`);
    expect(s.doc?.slides).toEqual(applyPlan(doc, plan).slides);
    expect(s.doc?.project.layouts?.length).toBe(full.layouts.length);
    expect(s.doc?.project.characters.map((c) => c.id)).toEqual(full.project.characters.map((c) => c.id));
    const ch = changedSince(doc, s.doc as EditorDoc);
    expect(ch.project).toBe(true);
    expect(ch.sections).toEqual([`${CHAPTER}/${SECTION}`]);
    expectDocSound(s.doc as EditorDoc, 'comando');
    expect(store.getState().undo()).toBe(true);
    expect(store.getState().doc).toEqual(doc);
    for (const k of Object.keys(doc.slides)) expect(store.getState().doc?.slides[k]).toBe(doc.slides[k]);
    expect(store.getState().redo()).toBe(true);
    expect(store.getState().doc?.slides).toEqual(applyPlan(doc, plan).slides);
  });

  it('plano de OUTRO documento (editado depois da conferência) = recusa, "procure de novo"', () => {
    const { doc, full } = setup();
    const store = compactStore(doc);
    const plan = planSection(doc, full, REF);
    expect(store.getState().dispatch(setSlideNotes, { slide: id(2), notes: 'Outra anotação' })).toBe(true);
    expect(store.getState().dispatch(compactSection, { plan })).toBe(false);
    expect(store.getState().messages.at(-1)?.text).toBe(COMPACT_STALE);
    expect(store.getState().history.past.length).toBe(1);
  });

  it('seção a seção pelo store = o roteiro puro; uma entrada por seção; desfazer todas = o original', async () => {
    const extra: [string, SlideSpec[]][] = [
      ['abertura', SPECS.slice(0, 7)],
      ['meio', SPECS.slice(7, 11)],
    ];
    const { doc, full } = setup(SPECS.slice(11), extra);
    const refs = doc.project.chapters[0]?.sections.map((s) => ({ chapter: CHAPTER, section: s.id })) ?? [];
    expect(refs.length).toBe(3);
    const store = compactStore(doc);
    const progress: number[] = [];
    const out = await runCompaction(store, full, refs, {
      onProgress: (done) => progress.push(done),
      yieldEach: () => Promise.resolve(),
    });
    expect(progress).toEqual([0, 1, 2, 3]);
    const applied = out.filter((o) => o.status === 'applied');
    expect(applied.length).toBe(out.filter((o) => !isEmptyPlan(o.plan)).length);
    expect(store.getState().history.past.length).toBe(applied.length);
    const pure = compactDocument(doc, { sections: refs });
    expect(store.getState().doc?.slides).toEqual(pure.doc.slides);
    expect(store.getState().doc?.project).toEqual(pure.doc.project);
    // o resultado inteiro = aplicar a proposta de uma vez (a ordem dos layouts/personagens inclusive)
    expect(store.getState().doc?.project.layouts).toEqual(full.project.layouts);
    expectDocSound(store.getState().doc as EditorDoc, 'roteiro');
    const merged = mergedOfPlans(out.map((o) => o.plan));
    expectStageEqual(doc, store.getState().doc as EditorDoc, merged);
    const sum = summarizePlans(out.map((o) => o.plan));
    expect(sum.slides).toBe(full.slides.length);
    expect(sum.excluded).toBe(0);
    expect(sum.layouts).toBe(full.layouts.length);
    expect(sum.bytes.after).toBeLessThan(sum.bytes.before);
    expect(undoCompaction(store, out)).toBe(applied.length);
    expect(store.getState().doc).toEqual(doc);
  });

  it('desfazer a compactação para numa edição feita depois (ela fica)', async () => {
    const { doc, full } = setup();
    const store = compactStore(doc);
    const out = await runCompaction(store, full, [REF], { yieldEach: () => Promise.resolve() });
    expect(store.getState().dispatch(setSlideNotes, { slide: id(1), notes: 'Depois' })).toBe(true);
    expect(undoCompaction(store, out)).toBe(0);
    expect(store.getState().doc?.slides[id(1)]?.notes).toBe('Depois');
  });
});

describe('V07 — `text.role` nas caixas que sobram', () => {
  /** A importação ANTES da I01: só o slide 2 tem os papéis (o "semelhante" acha os outros por ele). */
  function withoutRoles(doc: EditorDoc, keep: SlideId): EditorDoc {
    const slides: Record<SlideId, Slide> = { ...doc.slides };
    for (const [sid, s] of Object.entries(doc.slides)) {
      if (sid === keep) continue;
      const strip = (list: readonly SceneObject[]): SceneObject[] =>
        list.map((o) => {
          if (o.kind === 'group') return { ...o, children: strip(o.children) };
          if (o.kind !== 'shape' || !o.text?.role) return o;
          const { role: _r, ...text } = o.text;
          return { ...o, text } as ShapeObject;
        });
      slides[sid] = { ...s, objects: strip(s.objects) };
    }
    return createDoc(doc.project, sectionFiles({ ...doc, slides }));
  }

  it('a caixa que fica como objeto e a base que fica como está ganham o papel; o palco não muda', () => {
    const doc = withoutRoles(vnDoc(SPECS), id(2));
    const full = detectCompaction(doc);
    const plan = planSection(doc, full, REF);
    expect(plan.excluded).toEqual([]);
    expect(plan.roles.dialogue).toBeGreaterThan(0);
    expect(plan.roles.speaker).toBeGreaterThan(0);
    const after = applyPlan(doc, plan);
    expectDocSound(after, 'papéis');
    expectStageEqual(doc, after, mergedOfPlans([plan]));
    // a fala 6 (outra fonte: a caixa ficou como objeto) e a 13 (dois parágrafos: a base fica como está)
    const roleIn = (sid: SlideId, role: string): number =>
      objectsOf(viewSlide(after, sid) as Slide).filter((o) => o.kind === 'shape' && o.text?.role === role).length;
    expect(roleIn(id(6), 'dialogue')).toBe(1);
    expect(roleIn(id(13), 'dialogue')).toBe(1);
    expect(roleIn(id(13), 'speaker')).toBe(1);
    // as vagas do layout já têm o papel pelo resolvedor
    expect(roleIn(id(3), 'dialogue')).toBe(1);
    // o slide que só ganha o papel (fora da proposta) também é gravado — e conta
    expect(Object.keys(plan.slides).length).toBe(plan.part.slides.length + plan.roles.slides);
    // e a 2ª vez não marca nada (já marcados)
    const again = planSection(after, detectCompaction(after), REF);
    expect(again.roles).toEqual({ dialogue: 0, speaker: 0, slides: 0 });
  });
});

describe('V07 — a confirmação (nomes dos layouts e das variantes)', () => {
  it('renomear o layout e uma variante não muda o palco; o principal e o existente não se renomeiam', () => {
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'Um.' },
      { speaker: 'Beto', text: 'Dois.' },
      { speaker: 'Ana', text: 'Três.' },
      { speaker: 'Beto', text: 'Quatro.' },
    ];
    const doc = vnDoc(specs);
    const full = detectCompaction(doc);
    const layout = full.layouts[0]?.layout.id as string;
    const main = full.characters.find((c) => !c.existing && c.variantOf === undefined)?.character.id as string;
    expect(renamableCharacter(full, main)).toBe(false);
    expect(() => renameProposal(full, { characters: { [main]: 'Outra' } })).toThrow(/não pode ser renomeado/);
    const named = renameProposal(full, { layouts: { [layout]: '  Caixa da conversa ' } });
    expect(named.project.layouts?.find((l) => l.id === layout)?.name).toBe('Caixa da conversa');
    expect(named.layouts[0]?.layout.name).toBe('Caixa da conversa');
    expect(renameProposal(full, { layouts: { [layout]: '   ' } })).toBe(full);
    const plan = planSection(doc, named, REF);
    expect(plan.excluded).toEqual([]);
    const after = applyPlan(doc, plan);
    expect(after.project.layouts?.[0]?.name).toBe('Caixa da conversa');
    expectStageEqual(doc, after, mergedOfPlans([plan]));
  });

  it('a variante de cor ("Ana (2)") pode ser renomeada; as falas dela continuam mostrando a etiqueta', () => {
    const doc0 = vnDoc([
      { kind: 'beat' },
      { speaker: 'Ana', text: 'Um.' },
      { speaker: 'Ana', text: 'Dois.' },
      { speaker: 'Ana', text: 'Três.' },
    ]);
    // a 3ª fala com a etiqueta de outra cor (o mesmo nome)
    const s4 = doc0.slides[id(4)] as Slide;
    const recolor = (list: readonly SceneObject[]): SceneObject[] =>
      list.map((o) =>
        o.kind === 'shape' && o.text?.role === 'speaker' ? { ...o, fill: { type: 'solid', color: '#11AA11' } } : o,
      );
    const doc = { ...doc0, slides: { ...doc0.slides, [id(4)]: { ...s4, objects: recolor(s4.objects) } } };
    const full = detectCompaction(doc);
    const variant = full.characters.find((c) => c.variantOf !== undefined);
    if (!variant) return; // o detector pode deixar a fala de fora (outro kit): nada a confirmar
    expect(renamableCharacter(full, variant.character.id)).toBe(true);
    const named = renameProposal(full, { characters: { [variant.character.id]: 'Ana (verde)' } });
    const plan = planSection(doc, named, REF);
    const after = applyPlan(doc, plan);
    expect(after.project.characters.find((c) => c.id === variant.character.id)?.name).toBe('Ana (verde)');
    expectStageEqual(doc, after, mergedOfPlans([plan]));
  });
});

describe('V07 — propriedade (seções sorteadas pelo store)', { timeout: 900_000 }, () => {
  const SEEDS = Number(process.env['V07_SEEDS'] ?? 24);
  it(`${SEEDS} projetos sorteados: cada seção válida + íntegra + resolvível; = o roteiro puro; desfazer = original`, async () => {
    let slides = 0;
    let compacted = 0;
    let excluded = 0;
    let objects = 0;
    let rounds = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const doc = randomVnDoc(seed, 36, 1 + (seed % 3));
      const refs = doc.project.chapters.flatMap((c) => c.sections.map((s) => ({ chapter: c.id, section: s.id })));
      const full = detectCompaction(doc);
      const store = compactStore(doc);
      const out = await runCompaction(store, full, refs, {
        seed: `p${seed}`,
        yieldEach: () => Promise.resolve(),
        onProgress: () => {
          const d = store.getState().doc as EditorDoc;
          expectDocSound(d, `semente ${seed}`);
        },
      });
      const after = store.getState().doc as EditorDoc;
      expectDocSound(after, `semente ${seed} (fim)`);
      const pure = compactDocument(doc, { sections: refs, seed: `p${seed}` });
      expect(after.slides, `semente ${seed}`).toEqual(pure.doc.slides);
      expect(after.project, `semente ${seed}`).toEqual(pure.doc.project);
      const merged = mergedOfPlans(out.map((o) => o.plan));
      expectStageEqual(doc, after, merged);
      objects += expectWorldStable(doc, after, merged, `w${seed}`, 30);
      slides += Object.keys(doc.slides).length;
      compacted += out.reduce((n, o) => n + o.plan.part.slides.length, 0);
      excluded += out.reduce((n, o) => n + o.plan.excluded.length, 0);
      rounds = Math.max(rounds, ...out.map((o) => o.plan.rounds));
      expect(undoCompaction(store, out)).toBe(out.filter((o) => o.status === 'applied').length);
      expect(store.getState().doc, `semente ${seed} (desfeito)`).toEqual(doc);
    }
    console.log(
      `[V07] propriedade: ${SEEDS} sementes, ${slides} slides, ${compacted} compactados, ${excluded} deixados de fora pela conferência, ${objects} objetos com o mundo sorteado, até ${rounds} rodadas`,
    );
    expect(compacted).toBeGreaterThan(slides / 3);
  });
});
