// @vitest-environment node
/**
 * V07 (correção final) — COMPACTAR DE NOVO: seção a seção (o padrão da janela, "Esta seção", uma detecção nova no
 * documento de agora a cada vez), ou uma seção e depois o capítulo, REAPROVEITA os layouts e os personagens que o
 * projeto já tem (`adoptLayout`, `charactersInUse` em `src/compact/detect.ts`): a MESMA caixa fica num layout só
 * (mudar a caixa no Slide Mestre muda todas as falas) e nenhum personagem se repete. Projeto SINTÉTICO "como um
 * importado" da V07a (`compact-detect-support.ts`; nada dos jogos). Depois de cada roteiro: válido com a F5,
 * íntegro, o palco resolvido de TODO slide e o mundo sorteado = os do original (oráculos à parte), desfazer = o
 * original.
 */
import { type SceneObject, type Slide, type SlideId } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { renamableLayout, renameProposal, summarizePlans } from '../src/compact/apply.ts';
import { detectCompaction, sliceProposal, type CompactSectionRef } from '../src/compact/detect.ts';
import { runCompaction, undoCompaction, type SectionOutcome } from '../src/compact/run.ts';
import { type EditorDoc } from '../src/doc/model.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { CHAPTER, randomVnDoc, SECTION, SPEAKERS, vnDoc, type SlideSpec } from './compact-detect-support.ts';
import { compactStore, expectDocSound, expectStageEqual, expectWorldStable, mergedOfPlans } from './compact-support.ts';

const id = (n: number): SlideId => `${CHAPTER}.s${n}`;

/** Uma cena com a conversa (base sem fala + falas de Ana e Beto). */
const scene = (n: number, extra: Partial<SlideSpec> = {}): SlideSpec[] => [
  { kind: 'beat', ...extra },
  ...Array.from({ length: n }, (_, i): SlideSpec => ({
    speaker: i % 2 ? 'Beto' : 'Ana',
    text: `Fala ${i + 1}.`,
    ...extra,
  })),
];

const refsOf = (doc: EditorDoc): CompactSectionRef[] =>
  doc.project.chapters.flatMap((c) => c.sections.map((s) => ({ chapter: c.id, section: s.id })));

/** Uma compactação pelo store como a janela: detecção NOVA no documento de agora, as seções pedidas. */
async function compact(store: EditorStore, refs: readonly CompactSectionRef[], seed = 'again') {
  const full = detectCompaction(store.getState().doc as EditorDoc, { sections: refs });
  const out = await runCompaction(store, full, refs, { seed, yieldEach: () => Promise.resolve() });
  return { full, out };
}

/** Os oráculos à parte sobre o documento depois de todas as passadas; desfazer tudo = o original. */
function expectSoundAgainst(doc: EditorDoc, store: EditorStore, outcomes: SectionOutcome[], label: string): void {
  const after = store.getState().doc as EditorDoc;
  expectDocSound(after, label);
  const merged = mergedOfPlans(outcomes.filter((o) => o.status === 'applied').map((o) => o.plan));
  expect(expectStageEqual(doc, after, merged)).toBe(Object.keys(doc.slides).length);
  expectWorldStable(doc, after, merged, `${label}-mundo`, 40);
  // nada se repete: nomes de layout; personagens (nome e cor)
  const names = (after.project.layouts ?? []).map((l) => l.name);
  expect(new Set(names).size, `${label} nomes de layout`).toBe(names.length);
  const chars = after.project.characters.map((c) => `${c.name}|${c.color ?? ''}`);
  expect(new Set(chars).size, `${label} personagens`).toBe(chars.length);
  expect(undoCompaction(store, outcomes)).toBe(outcomes.filter((o) => o.status === 'applied').length);
  expect(store.getState().doc, `${label} desfeito`).toEqual(doc);
}

/** O slide com a caixa e a etiqueta de outra cor (a mesma etiqueta: uma VARIANTE de cor do personagem). */
function recolored(doc: EditorDoc, ns: readonly number[], color: string): EditorDoc {
  const slides = { ...doc.slides };
  for (const n of ns) {
    const s = slides[id(n)] as Slide;
    const objects = s.objects.map((o): SceneObject => {
      if (o.kind !== 'shape') return o;
      const box = o.id === `${id(n)}/7`;
      return box || o.text?.role === 'speaker' ? { ...o, fill: { type: 'solid', color } } : o;
    });
    slides[id(n)] = { ...s, objects };
  }
  return { ...doc, slides };
}

describe('V07 — compactar de novo reaproveita layouts e personagens', () => {
  it('seção a seção (uma detecção nova por vez): UM layout para a caixa, personagens sem repetição', async () => {
    const doc = vnDoc(scene(5), {
      extraSections: [
        ['um', scene(6)],
        ['dois', scene(4, { bg: 'bg2' })],
      ],
    });
    const store = compactStore(doc);
    const outcomes: SectionOutcome[] = [];
    const passes = [];
    for (const ref of refsOf(doc)) {
      const r = await compact(store, [ref]);
      outcomes.push(...r.out);
      passes.push(r.full);
    }
    const after = store.getState().doc as EditorDoc;
    expect(after.project.layouts?.length).toBe(1);
    // a 1ª passada cria o layout; as outras o reaproveitam (nada novo a criar, nada a renomear)
    expect(passes[0]?.layouts.map((l) => l.existing ?? false)).toEqual([false]);
    for (const p of passes.slice(1)) {
      expect(p.layouts.length).toBe(1);
      expect(p.layouts[0]?.existing).toBe(true);
      expect(p.characters.every((c) => c.existing)).toBe(true);
      expect(renamableLayout(p, p.layouts[0]?.layout.id as string)).toBe(false);
    }
    expect(after.project.characters.map((c) => c.name).sort()).toEqual(['Ana', 'Beto']);
    // todas as falas no layout (efetivo: as vinculadas herdam o da base)
    const lines = Object.values(after.slides).filter((s) => s.line);
    expect(lines.length).toBe(15);
    expect(summarizePlans(outcomes.map((o) => o.plan)).excluded).toBe(0);
    expectSoundAgainst(doc, store, outcomes, 'seção a seção');
  });

  it('uma seção e depois o capítulo: o capítulo reaproveita o layout e os personagens da 1ª', async () => {
    const doc = vnDoc(scene(5), {
      extraSections: [
        ['um', scene(6)],
        ['dois', scene(4, { bg: 'bg2' })],
      ],
    });
    const store = compactStore(doc);
    const refs = refsOf(doc);
    const first = await compact(store, [refs[0] as CompactSectionRef]);
    const all = await compact(store, refs);
    expect(all.full.layouts.filter((l) => !l.existing)).toEqual([]);
    expect(all.full.characters.filter((c) => !c.existing)).toEqual([]);
    const after = store.getState().doc as EditorDoc;
    expect(after.project.layouts?.length).toBe(1);
    expect(after.project.characters.map((c) => c.name).sort()).toEqual(['Ana', 'Beto']);
    // o MESMO documento que o capítulo de uma vez (a caixa e os personagens do modelo da 1ª seção)
    const once = compactStore(doc);
    await compact(once, refs);
    expect(after.project.layouts?.map((l) => l.id)).toEqual(once.getState().doc?.project.layouts?.map((l) => l.id));
    expectSoundAgainst(doc, store, [...first.out, ...all.out], 'seção e capítulo');
  });

  it('a variante de cor da vez anterior é reaproveitada (também renomeada); uma NOVA pula o nome que já existe', async () => {
    const green = '#11AA11BF';
    const red = '#AA1111BF';
    // seção "um" (slides 1..8): Ana em 2, 4, 6 e 8 — a 8 VERDE (a variante "Ana (2)"); seção principal (9..16):
    // Ana em 10, 12, 14 e 16 — a 12 e a 16 verdes de novo
    const base = vnDoc(scene(7), { extraSections: [['um', scene(7)]] });
    const doc = recolored(base, [8, 12, 16], green);
    const store = compactStore(doc);
    const refs = refsOf(doc);
    const a = await compact(store, [refs[0] as CompactSectionRef]);
    const variant = a.full.characters.find((c) => c.variantOf !== undefined);
    expect(variant?.character).toMatchObject({ name: 'Ana (2)', color: green });
    // a pessoa renomeia a variante depois (janela Personagens): a próxima compactação ainda a reconhece pelas falas
    const d1 = store.getState().doc as EditorDoc;
    const renamed: EditorDoc = {
      ...d1,
      project: {
        ...d1.project,
        characters: d1.project.characters.map((c) =>
          c.id === variant?.character.id ? { ...c, name: 'Ana de verde' } : c,
        ),
      },
    };
    const store2 = compactStore(renamed);
    const b = await compact(store2, [refs[1] as CompactSectionRef]);
    expect(b.full.characters.filter((c) => !c.existing)).toEqual([]);
    const after = store2.getState().doc as EditorDoc;
    expect(after.project.characters.map((c) => c.name).sort()).toEqual(['Ana', 'Ana de verde', 'Beto']);
    const greenLines = Object.values(after.slides).filter((s) => s.line?.speaker === variant?.character.id);
    expect(greenLines.length).toBe(3);
    // as falas da variante mostram a etiqueta como estava ("Ana")
    expect(greenLines.every((s) => s.line?.name === 'Ana')).toBe(true);

    // sem renomear, uma variante NOVA (outra cor: a fala 14 vermelha) pula o "Ana (2)" que o projeto já tem
    const doc3 = recolored(recolored(base, [8, 12, 16], green), [14], red);
    const store3 = compactStore(doc3);
    const c1 = await compact(store3, [refs[0] as CompactSectionRef]);
    const c2 = await compact(store3, [refs[1] as CompactSectionRef]);
    const created = c2.full.characters.filter((c) => !c.existing).map((c) => [c.character.name, c.character.color]);
    expect(created).toEqual([['Ana (3)', red]]);
    expect((store3.getState().doc as EditorDoc).project.characters.map((c) => `${c.name} ${c.color}`).sort()).toEqual([
      `Ana ${SPEAKERS.Ana.color}`,
      `Ana (2) ${green}`,
      `Ana (3) ${red}`,
      `Beto ${SPEAKERS.Beto.color}`,
    ]);
    expectSoundAgainst(doc3, store3, [...c1.out, ...c2.out], 'variantes');
  });

  it('um layout que NÃO cobre o kit (sem o retrato) não é reaproveitado: as falas com retrato ganham um completo', async () => {
    const doc = vnDoc(scene(5, { icon: true }), { extraSections: [['um', scene(5)]] });
    const store = compactStore(doc);
    const refs = refsOf(doc);
    const a = await compact(store, [refs[0] as CompactSectionRef]);
    const b = await compact(store, [refs[1] as CompactSectionRef]);
    expect(a.full.layouts[0]?.layout.slots?.some((s) => s.role === 'portrait')).toBe(false);
    const fresh = b.full.layouts.filter((l) => !l.existing);
    expect(fresh.length).toBe(1);
    expect(fresh[0]?.layout.slots?.some((s) => s.role === 'portrait')).toBe(true);
    // nomes únicos: o 2º é "Caixa de fala 2", não outro "Caixa de fala 1"
    const after = store.getState().doc as EditorDoc;
    expect(after.project.layouts?.map((l) => l.name.replace(/ \(do slide \d+\)$/, ''))).toEqual([
      'Caixa de fala 1',
      'Caixa de fala 2',
    ]);
    // e de novo, com o layout com retrato no projeto: a 3ª passada (nada a compactar) não cria nada
    const c = detectCompaction(after, { sections: refs });
    expect(c.layouts.filter((l) => !l.existing)).toEqual([]);
    expectSoundAgainst(doc, store, [...a.out, ...b.out], 'cobertura');
  });

  it('menos de 3 falas perto de um layout que já existe passam a usá-lo (antes ficavam como objeto)', async () => {
    const doc = vnDoc(scene(2, { bg: 'bg2' }), { extraSections: [['um', scene(5)]] });
    const store = compactStore(doc);
    const refs = refsOf(doc);
    // sozinha, a seção de 2 falas não ganha layout
    expect(detectCompaction(doc, { sections: [refs[1] as CompactSectionRef] }).layouts).toEqual([]);
    const a = await compact(store, [refs[0] as CompactSectionRef]);
    const b = await compact(store, [refs[1] as CompactSectionRef]);
    expect(b.full.layouts.map((l) => [l.layout.id, l.existing])).toEqual([[a.full.layouts[0]?.layout.id, true]]);
    expect(b.full.slides.filter((s) => s.slide.line).length).toBe(2);
    expectSoundAgainst(doc, store, [...a.out, ...b.out], 'poucas falas');
  });

  it('o layout reaproveitado não se renomeia e, se sumir ou mudar antes de aplicar, a parte é recusada', async () => {
    const doc = vnDoc(scene(4), { extraSections: [['um', scene(4)]] });
    const store = compactStore(doc);
    const refs = refsOf(doc);
    await compact(store, [refs[0] as CompactSectionRef]);
    const now = store.getState().doc as EditorDoc;
    const p = detectCompaction(now, { sections: [refs[1] as CompactSectionRef] });
    const reused = p.layouts[0]?.layout;
    if (!reused) throw new Error('sem layout');
    expect(() => renameProposal(p, { layouts: { [reused.id]: 'Outro nome' } })).toThrow(/já existe/);
    const gone = { ...now.project, layouts: [] };
    expect(() => sliceProposal(p, [refs[1] as CompactSectionRef], gone)).toThrow(/procure as falas de novo/);
    const changed = { ...now.project, layouts: [{ ...reused, name: 'Mudou' }] };
    expect(() => sliceProposal(p, [refs[1] as CompactSectionRef], changed)).toThrow(/procure as falas de novo/);
    // a parte certa NÃO reordena nem regrava o layout do projeto
    const part = sliceProposal(p, [refs[1] as CompactSectionRef], now.project);
    expect(part.project.layouts).toBe(now.project.layouts);
  });
});

describe('V07 — propriedade: seção a seção, uma detecção nova por vez', { timeout: 900_000 }, () => {
  const SEEDS = Number(process.env['V07_AGAIN_SEEDS'] ?? 12);
  it(`${SEEDS} projetos sorteados: válido, íntegro, palco e mundo = original, nada repetido, desfazer = original`, async () => {
    let layoutsOnce = 0;
    let layoutsAgain = 0;
    let compacted = 0;
    for (let seed = 1; seed <= SEEDS; seed++) {
      const doc = randomVnDoc(100 + seed, 36, 2 + (seed % 3));
      const store = compactStore(doc);
      const outcomes: SectionOutcome[] = [];
      for (const ref of refsOf(doc)) outcomes.push(...(await compact(store, [ref], `a${seed}`)).out);
      const after = store.getState().doc as EditorDoc;
      layoutsAgain += after.project.layouts?.length ?? 0;
      layoutsOnce += detectCompaction(doc).layouts.length;
      compacted += outcomes.reduce((n, o) => n + (o.status === 'applied' ? o.plan.part.slides.length : 0), 0);
      expectSoundAgainst(doc, store, outcomes, `semente ${seed}`);
    }
    console.log(
      `[V07] compactar de novo (propriedade): ${SEEDS} sementes, ${compacted} slides compactados seção a seção; layouts: ${layoutsAgain} seção a seção × ${layoutsOnce} de uma vez`,
    );
    expect(compacted).toBeGreaterThan(0);
  });
});

// o slide principal da seção padrão (para quem lê o teste): `SECTION` é a última seção do capítulo
void SECTION;
