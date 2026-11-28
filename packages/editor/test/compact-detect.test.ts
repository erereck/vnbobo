// @vitest-environment node
/**
 * V07a — detecção PURA da compactação (`src/compact/detect.ts`), projeto SINTÉTICO "como um importado"
 * (`compact-detect-support.ts`): sequências de slides com o mesmo palco viram vinculados (base + falas
 * irmãs + passos), a caixa de fala vira um LAYOUT com a fala em `line`, o falante vira personagem; o que
 * a fala não representa fica como objeto; o que o mundo alcança nunca é fundido; o palco resolvido de
 * cada slide proposto = o original (sanidade independente: `verifyProposal`).
 */
import {
  createSlideResolver,
  remapIds,
  serializeDocument,
  validateSlide,
  type Effect,
  type ImageObject,
  type ShapeObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyProposal,
  canonicalBytes,
  compareWithOriginal,
  detectCompaction,
  mergedWorldTargets,
  verifyProposal,
  sliceProposal,
  verifyProposalWorld,
  type CompactionProposal,
  type SlideCompaction,
} from '../src/compact/detect.ts';
import { createDoc } from '../src/doc/model.ts';
import {
  ASSET,
  CHAPTER,
  expectProposalSound,
  NARRATION_COLOR,
  SECTION,
  SPEAKERS,
  vnDoc,
  vnProject,
  vnSlide,
  type SlideSpec,
} from './compact-detect-support.ts';

const id = (n: number): SlideId => `${CHAPTER}.s${n}`;

/** A conversa de referência (slides 1..16; ver cada comentário). */
const SPECS: SlideSpec[] = [
  /* 1 */ { kind: 'beat' }, // abre a cena: base sem fala
  /* 2 */ { speaker: 'Ana', text: 'Oi, Beto.' },
  /* 3 */ { speaker: 'Beto', text: 'Oi, Ana.' },
  /* 4 */ { speaker: 'Ana', text: 'Andei um pouco.', a: { x: 340 } }, // o sprite A anda: sobrescrita x
  /* 5 */ { speaker: 'Ana', runs: [{ text: 'Isso é ' }, { text: 'sério', style: { italic: true } }, { text: '.' }] },
  /* 6 */ { speaker: 'Ana', text: 'Uma fala bem longa que foi encolhida à mão.', fontSize: 16, a: { x: 340 } },
  /* 7 */ { speaker: 'Ana', runs: [{ text: 'Outra ' }, { text: 'fonte', style: { font: 'Arimo' } }], a: { x: 340 } },
  /* 8 */ { speaker: null, text: 'Narração.', a: { x: 340 } },
  /* 9 */ { kind: 'beat', morph: true, a: { x: 340 }, b: { x: 600 } }, // passo de encenação com Morph
  /* 10 */ { speaker: 'Beto', text: 'Colado de novo.', renumber: true, a: { x: 340 }, b: { x: 600 } },
  /* 11 */ { speaker: 'Ana', text: 'Outra cena.', bg: 'bg2' }, // fundo novo: nova base
  /* 12 */ { speaker: 'Ana', text: 'Olha o C.', bg: 'bg2', c: {} }, // C é alvo do mundo (slide 13)
  /* 13 */ {
    speaker: 'Beto',
    text: 'Sumiu!',
    bg: 'bg2',
    c: {},
    onEnter: [{ do: 'hide', targets: [`${CHAPTER}.s12/5`] }],
  },
  /* 14 */ { kind: 'minigame' },
  /* 15 */ { speaker: 'Ana', text: 'Dois', secondParagraph: 'parágrafos.' }, // a fala não representa: base inalterada
  /* 16 */ { speaker: 'Ana', text: 'Depois do desafio.' },
];

function propose(
  specs = SPECS,
  opts: Parameters<typeof vnDoc>[1] = {},
): {
  doc: ReturnType<typeof vnDoc>;
  p: CompactionProposal;
  at: (n: number) => SlideCompaction | undefined;
} {
  const doc = vnDoc(specs, opts);
  const p = detectCompaction(doc);
  return { doc, p, at: (n) => p.slides.find((s) => s.id === id(n)) };
}

describe('V07a — detecção da compactação (sintético)', () => {
  it('a conversa vira sequências vinculadas; tudo válido, íntegro, resolvível e IGUAL ao original', () => {
    const { doc, p } = propose();
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(mergedWorldTargets(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    for (const s of p.slides) expect(validateSlide(s.slide, { f5: 'accept' }).ok).toBe(true);
    expect(p.sequences.map((s) => [s.base, s.slides.length])).toEqual([
      [id(1), 10],
      [id(11), 3],
      [id(15), 2],
    ]);
  });

  it('base sem fala, falas IRMÃS (1 salto) no layout, passo, cópia colada de novo', () => {
    const { p, at } = propose();
    expect(at(1)).toBeUndefined(); // a base sem fala fica como está
    for (const n of [2, 3, 4, 5, 6, 8, 10]) {
      expect(at(n)?.role, `slide ${n}`).toBe('dependent');
      expect(at(n)?.mode, `slide ${n}`).toBe('layout');
      expect(at(n)?.slide.inherits?.from, `slide ${n}`).toBe(id(1));
      expect(at(n)?.slide.layout, `slide ${n}`).toBe('fala');
    }
    expect(at(9)).toMatchObject({ role: 'dependent', mode: 'step', base: id(1) });
    expect(at(9)?.slide.line).toBeUndefined();
    // a fala de topo do palco (fundo, sprites) é herdada; a faixa é do palco da fala (própria)
    expect(at(2)?.counts.inherited).toBe(3);
    // colado de novo (IDs e nomes automáticos novos): funde igual
    expect(Object.keys(at(10)?.merged ?? {})).toContain(`${id(10)}/103`);
    expect(p.sections[0]?.dependents).toBeGreaterThanOrEqual(9);
  });

  it('a fala sai da caixa: trechos com ênfase, falante, narração; a fonte encolhida à mão vira `fit`', () => {
    const { at } = propose();
    expect(at(2)?.slide.line).toEqual({ runs: [{ text: 'Oi, Beto.' }], speaker: 'ana' });
    expect(at(3)?.slide.line?.speaker).toBe('beto');
    expect(at(5)?.slide.line?.runs).toEqual([{ text: 'Isso é ' }, { text: 'sério', italic: true }, { text: '.' }]);
    expect(at(6)?.slide.line?.fit).toEqual({ fontScale: 0.8 });
    expect(at(8)?.slide.line).toEqual({ runs: [{ text: 'Narração.' }] });
  });

  it('o que a fala NÃO representa fica como objeto (com o motivo), nada se perde', () => {
    const { p, at } = propose();
    const seven = at(7) as SlideCompaction;
    expect(seven.mode).toBe('objects');
    // a base (sem fala) não tem layout: a caixa é objeto PRÓPRIO, sem `line`
    expect(seven.slide.layout ?? null).toBeNull();
    expect(seven.slide.line).toBeUndefined();
    expect(seven.slide.objects.map((o) => o.id)).toContain(`${id(7)}/9`);
    expect(seven.notes.join(' ')).toMatch(/fonte/);
    // dois parágrafos: a base fica como está, e o slide seguinte herda dela
    expect(at(15)).toBeUndefined();
    expect(at(16)?.slide.inherits?.from).toBe(id(15));
    expect(at(16)?.mode).toBe('layout');
    expect(p.sections[0]?.unchangedBases).toBe(1);
  });

  it('o sprite que anda vira sobrescrita (só a chave que difere), na fala e no passo', () => {
    const { at } = propose();
    expect(at(4)?.slide.overrides?.[`${id(1)}/3`]).toEqual({ x: 340 });
    expect(at(9)?.slide.overrides).toEqual({ [`${id(1)}/3`]: { x: 340 }, [`${id(1)}/4`]: { x: 600 } });
  });

  it('REGRA DO MUNDO: o objeto alvo de uma ação de mundo (de outro slide) fica PRÓPRIO, nunca fundido', () => {
    const { doc, p, at } = propose();
    const twelve = at(12) as SlideCompaction;
    expect(twelve.counts.protected).toBe(1);
    expect(twelve.slide.objects.map((o) => o.id)).toContain(`${id(12)}/5`);
    expect(Object.keys(twelve.merged)).not.toContain(`${id(12)}/5`);
    expect(mergedWorldTargets(doc, p)).toEqual([]);
    // padrão: nada em `redirects.objects` (nenhum save do conteúdo de agora tem estado num fundido)
    expect(p.redirects).toEqual({});
    expect(p.project.redirects).toBeUndefined();
    // `redirects: 'merged'`: os fundidos vão para `redirects.objects` — o alvo do mundo, nunca
    const merged = detectCompaction(doc, { redirects: 'merged' });
    expect(merged.slides).toEqual(p.slides);
    expect(Object.values(merged.redirects)).not.toContain(`${id(12)}/5`);
    expect(Object.keys(merged.redirects)).not.toContain(`${id(12)}/5`);
    expect(merged.project.redirects?.objects?.[`${id(2)}/3`]).toBe(`${id(1)}/3`);
    expect(merged.project.redirects?.objects?.[`${id(2)}/9`]).toBe('layout:fala/9');
    expect(mergedWorldTargets(doc, merged)).toEqual([]);
  });

  it('REGRA DO MUNDO pelos `redirects`: o destino de um redirecionamento cuja chave o mundo alcança fica PRÓPRIO', () => {
    // um save antigo gravou estado em "cap.s99/1" (alvo de uma ação de mundo que ainda existe) e o projeto o
    // redireciona para o sprite A do slide 2: o estado cai nele, então ele não pode virar o da base
    const { project, files } = vnProject(SPECS);
    project.redirects = { objects: { [`${CHAPTER}.s99/1`]: `${id(2)}/3` } };
    const reached = (files[0]?.slides ?? []).map((s) =>
      s.id === id(16) ? { ...s, onEnter: [{ do: 'hide' as const, targets: [`${CHAPTER}.s99/1`] }] } : s,
    );
    const doc = createDoc(project, [{ ...(files[0] as (typeof files)[0]), slides: reached }]);
    const p = detectCompaction(doc);
    const two = p.slides.find((s) => s.id === id(2));
    expect(two?.slide.objects.map((o) => o.id)).toContain(`${id(2)}/3`);
    expect(Object.keys(two?.merged ?? {})).not.toContain(`${id(2)}/3`);
    expect(mergedWorldTargets(doc, p)).toEqual([]);
    expect(verifyProposalWorld(doc, p)).toEqual([]);
    // a chave que o mundo NÃO alcança (o que a própria compactação grava): o destino funde normalmente
    const free = createDoc(project, files);
    const q = detectCompaction(free);
    expect(q.slides.find((s) => s.id === id(2))?.merged[`${id(2)}/3`]).toBe(`${id(1)}/3`);
    expect(mergedWorldTargets(free, q)).toEqual([]);
  });

  it('o layout do kit: vagas por papel, tinta da cor do falante, máquina de escrever tirada da timeline', () => {
    const { p, at } = propose();
    expect(p.layouts).toHaveLength(1);
    const l = p.layouts[0]?.layout;
    expect(l?.slots).toEqual([
      { role: 'dialogue', object: 'layout:fala/9' },
      { role: 'speaker', object: 'layout:fala/8', tint: 'fill' },
      { role: 'box', object: 'layout:fala/7', tint: 'fill' },
      // com máquina de escrever, o ▶ (visível desde o começo no original) fica como vaga "caixa"
      { role: 'box', object: 'layout:fala/10' },
    ]);
    // "Zoom" por letra de 100 ms a 10 % = 10 ms por letra
    expect(l?.typewriter?.letterMs).toBe(10);
    expect(l?.typewriter?.custom).toMatchObject({ class: 'entr', presetId: 23, presetSubtype: 16 });
    // a timeline própria das falas não leva mais a máquina de escrever (o layout sintetiza)
    expect(at(2)?.slide.timeline?.main ?? []).toEqual([]);
    expect(p.characters.map((c) => [c.character.name, c.character.color, c.existing])).toEqual([
      ['Ana', SPEAKERS.Ana.color, false],
      ['Beto', SPEAKERS.Beto.color, false],
    ]);
    // a narração não tinge: a cor da caixa vira sobrescrita (o modelo é a cor de um falante)
    expect(at(8)?.slide.overrides?.['layout:fala/7']).toEqual({ fill: { type: 'solid', color: NARRATION_COLOR } });
  });

  it('personagem que já existe (mesmo nome e cor) é USADO; o mesmo nome com outra cor vira variante', () => {
    const existing = { id: 'ana', name: 'Ana', color: SPEAKERS.Ana.color };
    const { p } = propose(SPECS, { characters: [existing] });
    expect(p.characters.find((c) => c.character.id === 'ana')?.existing).toBe(true);
    expect(p.project.characters.filter((c) => c.id === 'ana')).toHaveLength(1);
    const odd = propose([
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a' },
      { speaker: 'Ana', text: 'b' },
      { speaker: 'Ana', text: 'c' },
    ]);
    expect(odd.p.characters.map((c) => c.character.id)).toEqual(['ana']);
  });

  it('é PURO: o documento não muda; exige o projeto inteiro carregado', () => {
    const doc = vnDoc(SPECS);
    const before = serializeDocument({ project: doc.project, slides: doc.slides });
    detectCompaction(doc);
    expect(serializeDocument({ project: doc.project, slides: doc.slides })).toBe(before);
    const { project } = vnProject(SPECS);
    expect(() => detectCompaction(createDoc(project))).toThrow(/projeto inteiro/);
  });

  it('seção menor: bytes da proposta (JSON canônico) e o contador exato', () => {
    const { doc, p } = propose();
    const r = p.sections[0];
    expect(r?.bytes.after).toBeLessThan((r?.bytes.before ?? 0) / 2);
    for (const s of [...Object.values(doc.slides), ...p.slides.map((x) => x.slide)])
      expect(canonicalBytes(s)).toBe(new TextEncoder().encode(serializeDocument(s)).length);
  });

  it('retrato: o ícone do falante vira vaga de retrato e o personagem ganha o ícone', () => {
    const specs: SlideSpec[] = [
      { speaker: 'Ana', text: 'a', icon: true },
      { speaker: 'Beto', text: 'b', icon: true },
      { speaker: 'Ana', text: 'c', icon: true },
      { speaker: 'Beto', text: 'd', icon: true },
    ];
    const { doc, p } = propose(specs);
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(p.layouts[0]?.layout.slots?.find((s) => s.role === 'portrait')).toBeDefined();
    expect(p.characters.map((c) => [c.character.id, c.character.icon])).toEqual([
      ['ana', SPEAKERS.Ana.icon],
      ['beto', SPEAKERS.Beto.icon],
    ]);
  });

  it('retrato: um ícone RECORTADO entre 10 não tira a vaga de retrato; ele fica no palco do slide dele', () => {
    const specs: SlideSpec[] = Array.from({ length: 10 }, (_, i) => ({
      speaker: i % 2 ? 'Beto' : 'Ana',
      text: `fala ${i + 1}`,
      icon: true,
    }));
    const { project, files } = vnProject(specs);
    const five = files[0]?.slides[4] as Slide;
    const icon = five.objects.find((o) => o.id === `${five.id}/13`) as ImageObject;
    icon.image = { ...icon.image, crop: { l: 0.1, t: 0, r: 0, b: 0 } };
    const doc = createDoc(project, files);
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(verifyProposalWorld(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    expect(p.layouts[0]?.layout.slots?.some((s) => s.role === 'portrait')).toBe(true);
    // o recortado não vai para a vaga (ela mostraria a imagem inteira do personagem)
    expect(Object.keys(p.slides.find((s) => s.id === id(5))?.merged ?? {})).not.toContain(`${id(5)}/13`);
    // os outros 9: o retrato é a vaga (o ícone do personagem), sem objeto próprio nem sobrescrita de imagem
    for (const n of [1, 2, 3, 4, 6, 7, 8, 9, 10]) {
      const s = p.slides.find((x) => x.id === id(n));
      expect(s?.merged[`${id(n)}/13`], `slide ${n}`).toMatch(/^layout:/);
      expect(
        Object.values(s?.slide.overrides ?? {}).some((o) => o.image !== undefined),
        `slide ${n}`,
      ).toBe(false);
    }
  });

  it('caixa usada em menos de 3 falas não ganha layout (fica como objeto) e menus/minigames ficam de fora', () => {
    const { doc, p } = propose([
      { speaker: 'Ana', text: 'só' },
      { speaker: 'Ana', text: 'duas' },
      { kind: 'minigame' },
    ]);
    expect(p.layouts).toEqual([]);
    expect(verifyProposal(doc, p)).toEqual([]);
    const two = p.slides.find((s) => s.id === id(2));
    expect(two?.mode).toBe('objects');
    expect(two?.notes.join(' ')).toMatch(/menos de 3/);
    expect(p.slides.find((s) => s.id === id(3))).toBeUndefined();
  });

  it('objeto do palco por CIMA da caixa (e sobreposto): a caixa não pode ir para o layout (sempre por cima)', () => {
    const { doc, p } = propose([
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a' },
      { speaker: 'Ana', text: 'b', c: { x: 400, y: 380 }, cOnTop: true },
      { speaker: 'Ana', text: 'c' },
    ]);
    expect(verifyProposal(doc, p)).toEqual([]);
    const three = p.slides.find((s) => s.id === id(3));
    expect(three?.mode).toBe('objects');
    expect(three?.notes.join(' ')).toMatch(/ordem de desenho/);
  });
});

describe('V07a — compareWithOriginal (a sanidade)', () => {
  const base = vnSlide('x.s1', { speaker: 'Ana', text: 'Oi.' });
  const opts = { stage: { w: 960, h: 540 }, isLayoutObject: (o: string) => o.startsWith('layout:') };
  const objs = (s: Slide, f: (o: Slide['objects']) => Slide['objects']): Slide => ({ ...s, objects: f(s.objects) });

  it('igual = sem diferença; objeto movido, sumido ou a mais = diferença', () => {
    expect(compareWithOriginal(base, base, opts)).toEqual([]);
    const moved = objs(base, (o) => o.map((x, i) => (i === 1 ? { ...x, x: x.x + 1 } : x)));
    expect(compareWithOriginal(base, moved, opts).map((d) => d.kind)).toEqual(['object']);
    const gone = objs(base, (o) => o.slice(1));
    expect(compareWithOriginal(base, gone, opts).map((d) => d.kind)).toContain('missing');
  });

  it('ordem de desenho: trocar dois que NÃO se sobrepõem vale; dois que se sobrepõem, não', () => {
    // sprite A (300..390) e sprite B (560..650) não se tocam
    const swapped = objs(base, (o) => [o[0], o[2], o[1], ...o.slice(3)] as Slide['objects']);
    expect(compareWithOriginal(base, swapped, opts)).toEqual([]);
    // fundo (tela cheia) × sprite: se sobrepõem
    const bad = objs(base, (o) => [o[1], o[0], ...o.slice(2)] as Slide['objects']);
    expect(compareWithOriginal(base, bad, opts).map((d) => d.kind)).toEqual(['order']);
  });

  it('efeitos: `id`/`start` e o intervalo em fração × ms não contam; o atraso conta', () => {
    const eff = base.timeline?.main[0]?.effects[0] as Effect;
    const asMs: Effect = { ...eff, start: 'after', iterate: { type: 'letter', interval: { ms: 10 } } };
    delete asMs.id;
    const t = (e: Effect): Slide => ({
      ...base,
      timeline: { ...base.timeline, main: [{ trigger: 'auto', effects: [e] }] },
    });
    expect(compareWithOriginal(base, t(asMs), opts)).toEqual([]);
    expect(compareWithOriginal(base, t({ ...asMs, delay: 5 }), opts).map((d) => d.kind)).toEqual(['timeline']);
  });

  it('texto: trechos vizinhos iguais, `endStyle` de parágrafo com texto e o tamanho EFETIVO da fonte', () => {
    const dlg = base.objects.find((o) => o.name === 'Fala') as ShapeObject;
    const p0 = dlg.text?.paragraphs[0];
    const run = p0?.runs[0];
    if (!dlg.text || !p0 || !run) throw new Error('fixture');
    const split = { ...run, text: 'O' };
    const rest = { ...run, text: 'i.' };
    const variant = (text: ShapeObject['text']): Slide =>
      objs(base, (o) => o.map((x) => (x.id === dlg.id ? { ...x, text } : x)) as Slide['objects']);
    const same = variant({ ...dlg.text, paragraphs: [{ ...p0, runs: [split, rest], endStyle: { ...run, size: 99 } }] });
    expect(compareWithOriginal(base, same, opts)).toEqual([]);
    const scaled = variant({
      ...dlg.text,
      autofit: 'normal',
      fontScale: 0.5,
      paragraphs: [{ ...p0, runs: [{ ...run, size: run.size * 2 }] }],
    });
    expect(compareWithOriginal(base, scaled, opts)).toEqual([]);
    const bigger = variant({ ...dlg.text, paragraphs: [{ ...p0, runs: [{ ...run, size: run.size + 1 }] }] });
    expect(compareWithOriginal(base, bigger, opts).map((d) => d.kind)).toEqual(['object']);
  });

  it('objeto de layout: nome, origem e texto alternativo não contam; vaga OCULTA que o original não tem não conta', () => {
    const dlg = base.objects.find((o) => o.name === 'Fala') as ShapeObject;
    const asLayout = remapIds(base, { objects: new Map([[dlg.id, 'layout:fala/9']]) });
    const renamed = objs(
      asLayout,
      (o) =>
        [
          ...o.map((x) => (x.id === 'layout:fala/9' ? { ...x, name: 'Texto do layout', alt: 'x' } : x)),
          { ...(o[1] as ImageObject), id: 'layout:fala/50', hidden: true },
        ] as Slide['objects'],
    );
    expect(compareWithOriginal(asLayout, renamed, opts)).toEqual([]);
  });

  it('nomes AUTOMÁTICOS do PowerPoint ("Imagem 7" × "Imagem 107") contam como o mesmo nome', () => {
    const a = objs(base, (o) => o.map((x, i) => (i === 1 ? { ...x, name: 'Imagem 107' } : x)));
    expect(compareWithOriginal(base, a, opts)).toEqual([]);
    const given = objs(base, (o) => o.map((x, i) => (i === 1 ? { ...x, name: 'Herói' } : x)));
    expect(compareWithOriginal(base, given, opts).map((d) => d.kind)).toEqual(['object']);
  });
});

describe('V07a — Morph com os vizinhos', () => {
  it('passo com Morph entre falas: o mesmo casamento de objetos do original (conferido pelo planMorph)', () => {
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a' },
      { kind: 'beat', morph: true, a: { x: 200 } },
      { speaker: 'Ana', text: 'b', a: { x: 200 }, morph: true },
      { speaker: 'Beto', text: 'c', a: { x: 200 } },
    ];
    const doc = vnDoc(specs);
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    const after = applyProposal(doc, p);
    const ctx = { stage: after.project.stage, characters: after.project.characters, layouts: after.project.layouts };
    const r = createSlideResolver((x) => after.slides[x]);
    // o sprite A é o MESMO objeto (ID da base) na fala e no passo: o Morph o anda (regra 0)
    const ids = (n: number): string[] =>
      r
        .resolve(ctx, id(n))
        .slide.objects.filter((o) => !o.hidden)
        .map((o) => o.id);
    expect(ids(3)).toContain(`${id(1)}/3`);
    expect(ids(4)).toContain(`${id(1)}/3`);
  });
});

describe('V07a — Morph atravessando seções (a navegação sequencial atravessa seções)', () => {
  // seção "antes": 1 fala (cap.s1, sprite B com identidade); seção principal: a 1ª fala (cap.s2) entra
  // com Morph vindo de cap.s1
  const opts = { extraSections: [['antes', [{ speaker: 'Ana', text: 'antes', bIdentity: 'cap:B' }]]] } as Parameters<
    typeof vnDoc
  >[1];
  const specs: SlideSpec[] = [
    { speaker: 'Ana', text: 'a', morph: true },
    { speaker: 'Beto', text: 'b' },
    { speaker: 'Ana', text: 'c' },
  ];

  it('a 1ª fala da seção entra com Morph vindo da seção anterior: a caixa NÃO vai para o layout', () => {
    // no original as caixas de textos diferentes não casam no Morph (some uma, aparece a outra); no layout
    // elas teriam o MESMO ID e o Morph as casaria — a detecção confere o vizinho da OUTRA seção e recua
    const doc = vnDoc(specs, opts);
    const p = detectCompaction(doc);
    expect(p.slides.find((s) => s.id === id(2))?.mode).not.toBe('layout');
    expect(p.slides.find((s) => s.id === id(3))?.mode).toBe('layout');
    expect(verifyProposal(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    // só a seção principal (a anterior fica como está): agora a caixa pode ir para o layout
    const only = detectCompaction(doc, { sections: [{ chapter: CHAPTER, section: SECTION }] });
    expect(only.slides.find((s) => s.id === id(2))?.mode).toBe('layout');
    expect(verifyProposal(doc, only)).toEqual([]);
  });

  it('verifyProposal confere o par de vizinhos de seções diferentes (uma proposta adulterada é acusada)', () => {
    const doc = vnDoc(specs, opts);
    const p = detectCompaction(doc, { sections: [{ chapter: CHAPTER, section: SECTION }] });
    // adultera: o sprite A de cap.s2 ganha a identidade do sprite B de cap.s1 → o Morph casaria s1/4 → s2/3
    const tampered: CompactionProposal = {
      ...p,
      slides: p.slides.map((s) =>
        s.id !== id(2)
          ? s
          : {
              ...s,
              slide: {
                ...s.slide,
                objects: s.slide.objects.map((o) => (o.id === `${id(2)}/3` ? { ...o, identity: 'cap:B' } : o)),
              },
            },
      ),
    };
    const hit = verifyProposal(doc, tampered).find((x) => x.slide === id(2));
    expect(hit?.diffs.map((d) => d.kind)).toContain('morph');
  });
});

describe('V07a — verifyProposalWorld (mundo sorteado, a régua da V07 antes de aplicar)', () => {
  it('a proposta da conversa: o estado efetivo de cada objeto com o mundo sorteado = o do original', () => {
    const doc = vnDoc(SPECS);
    const p = detectCompaction(doc);
    for (const seed of ['a', 'b', 'c']) expect(verifyProposalWorld(doc, p, { seed })).toEqual([]);
    expect(verifyProposalWorld(doc, p, { seed: 'd', samples: 5 })).toEqual([]);
  });

  it('acusa a pose perdida (sobrescrita apagada) e o save antigo com redirecionamento errado', () => {
    const doc = vnDoc(SPECS);
    const p = detectCompaction(doc);
    const noPose: CompactionProposal = {
      ...p,
      slides: p.slides.map((s) => {
        if (s.id !== id(4)) return s;
        const { overrides: _o, ...slide } = s.slide;
        return { ...s, slide };
      }),
    };
    const pose = verifyProposalWorld(doc, noPose).find((x) => x.slide === id(4));
    expect(pose?.diffs.some((d) => d.kind === 'world' && d.keys?.includes('x'))).toBe(true);
    // o alvo do mundo (cap.s12/5) redirecionado para outro objeto: o save antigo perde o estado dele
    const wrong: CompactionProposal = { ...p, redirects: { ...p.redirects, [`${id(12)}/5`]: `${id(11)}/3` } };
    const save = verifyProposalWorld(doc, wrong, { seed: 'x' });
    expect(save.flatMap((x) => x.diffs.map((d) => d.detail)).join(' ')).toMatch(/save antigo/);
  });
});

describe('V07a — sliceProposal (a V07 aplica uma entrada por seção)', () => {
  const ana = (text: string, extra: SlideSpec = {}): SlideSpec => ({ speaker: 'Ana', text, ...extra });
  const beto = (text: string, extra: SlideSpec = {}): SlideSpec => ({ speaker: 'Beto', text, ...extra });
  const opts = {
    extraSections: [
      ['um', [{ kind: 'beat' }, ana('a'), beto('b'), ana('c', { a: { x: 320 } })]],
      ['dois', [beto('d', { bg: 'bg2' }), ana('e', { bg: 'bg2' }), beto('f', { bg: 'bg2', morph: true })]],
    ],
  } as Parameters<typeof vnDoc>[1];
  const specs: SlideSpec[] = [ana('g', { morph: true }), beto('h'), ana('i'), { kind: 'beat', morph: true }];

  it.each([
    ['padrão (sem redirects)', 'none', false],
    ['redirects dos fundidos', 'merged', false],
    ['seções na ordem INVERSA', 'merged', true],
  ] as const)(
    'o roteiro da V07 seção por seção (%s): cada parte passa nas 3 réguas no documento de AGORA; no fim = tudo de uma vez',
    (_, redirects, reverse) => {
      const doc = vnDoc(specs, opts);
      const full = detectCompaction(doc, { redirects });
      const whole = applyProposal(doc, full);
      let now = doc;
      const sections = [...(doc.project.chapters[0]?.sections ?? [])];
      if (reverse) sections.reverse();
      for (const sec of sections) {
        const part = sliceProposal(full, [{ chapter: CHAPTER, section: sec.id }], now.project);
        expect(part.slides.every((s) => s.section === sec.id)).toBe(true);
        expect(
          part.sequences.every(
            (q, i) =>
              part.slides.filter((s) => s.sequence === i).length ===
              q.slides.length - (part.slides.some((s) => s.id === q.base) ? 0 : 1),
          ),
        ).toBe(true);
        // as TRÊS réguas do passo 3 de "Para a V07" (a 3ª era o falso positivo: os `redirects` de uma seção já
        // aplicada apontam para os objetos do layout que as seguintes também usam)
        expect(verifyProposal(now, part), sec.id).toEqual([]);
        expect(verifyProposalWorld(now, part), sec.id).toEqual([]);
        expect(mergedWorldTargets(now, part), sec.id).toEqual([]);
        expectProposalSound(now, part);
        now = applyProposal(now, part);
      }
      expect(now.slides).toEqual(whole.slides);
      // o PROJETO inteiro igual — a ordem dos layouts e dos personagens inclusive
      expect(now.project).toEqual(whole.project);
      expect(now.project.characters.map((c) => c.id)).toEqual(whole.project.characters.map((c) => c.id));
      const n = Object.keys(now.project.redirects?.objects ?? {}).length;
      if (redirects === 'merged') expect(n).toBeGreaterThan(20);
      else expect(n).toBe(0);
      // procurar de novo no documento compactado: nada a propor (os vinculados e as bases ficam de fora)
      const again = detectCompaction(now);
      expect(again.slides).toEqual([]);
      expect(again.sections.flatMap((r) => r.leftOut.map((l) => l.code))).toContain('alreadyLinked');
    },
  );

  it('a parte de uma seção leva só os layouts/personagens que ela usa; layout mudado no meio = recusa', () => {
    const doc = vnDoc(specs, opts);
    const full = detectCompaction(doc, { redirects: 'merged' });
    const first = sliceProposal(full, [{ chapter: CHAPTER, section: 'um' }], doc.project);
    expect(first.slides.length).toBeGreaterThan(0);
    for (const s of first.slides)
      expect(Object.keys(first.redirects)).toEqual(expect.arrayContaining(Object.keys(s.merged)));
    const layout = first.project.layouts?.[0];
    if (!layout) throw new Error('sem layout');
    const changed = { ...first.project, layouts: [{ ...layout, name: 'Outro nome' }] };
    expect(() => sliceProposal(full, [{ chapter: CHAPTER, section: SECTION }], changed)).toThrow(
      /procure as falas de novo/,
    );
  });
});

describe('V07a — o sinal que entra no fim do texto (o "Z") vira entrada do layout', () => {
  it('o Z de cada fala vira UM objeto do layout com entrada `after: "text"`; a timeline das falas fica sem ele', () => {
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'Oi.', cue: 0 },
      { speaker: 'Beto', text: 'Uma fala mais comprida.', cue: 0 },
      { speaker: 'Ana', text: 'Tchau!', cue: 0 },
    ];
    const doc = vnDoc(specs);
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(verifyProposalWorld(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    const l = p.layouts[0]?.layout;
    expect(l?.entrances).toEqual([
      { object: 'layout:fala/14', after: 'text', effect: expect.objectContaining({ class: 'entr', presetId: 10 }) },
    ]);
    expect(l?.slots).toContainEqual({ role: 'advance', object: 'layout:fala/14' });
    for (const n of [2, 3, 4]) {
      const s = p.slides.find((x) => x.id === id(n));
      expect(s?.merged[`${id(n)}/14`], `slide ${n}`).toBe('layout:fala/14');
      expect(s?.slide.timeline?.main ?? [], `slide ${n}`).toEqual([]);
    }
  });

  it('o atraso depois do texto vai para a entrada; o Z com OUTRO tempo fica no palco do slide dele', () => {
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a', cue: 200 },
      { speaker: 'Beto', text: 'bb', cue: 200 },
      { speaker: 'Ana', text: 'ccc', cue: 50 },
      { speaker: 'Beto', text: 'dddd', cue: 200 },
    ];
    const doc = vnDoc(specs);
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    expect(p.layouts[0]?.layout.entrances?.[0]).toMatchObject({ after: 'text', delayMs: 200 });
    const odd = p.slides.find((x) => x.id === id(4));
    expect(odd?.mode).toBe('layout');
    expect(Object.keys(odd?.merged ?? {})).not.toContain(`${id(4)}/14`);
    // o Z dele continua com a entrada própria, e o do layout SAI desta fala (dependente: `removed` — numa base,
    // que pode ter dependentes com ele, ficaria oculto por sobrescrita)
    expect(odd?.slide.timeline?.main[0]?.effects.some((e) => e.target.object === `${id(4)}/14`)).toBe(true);
    expect(odd?.role).toBe('dependent');
    expect(odd?.slide.removed).toContain('layout:fala/14');
    expect(odd?.slide.overrides?.['layout:fala/14']).toBeUndefined();
  });
});

describe('V07a — revisão (W9): Morph do runtime, retrato, fonte maior, variantes, procurar de novo', () => {
  /** Documento a partir das especificações, com uma edição dos slides "importados" antes de abrir. */
  function edited(specs: SlideSpec[], edit: (s: Slide) => Slide): ReturnType<typeof createDoc> {
    const { project, files } = vnProject(specs);
    return createDoc(
      project,
      files.map((f) => ({ ...f, slides: f.slides.map(edit) })),
    );
  }
  const hideA =
    (n: number) =>
    (s: Slide): Slide =>
      s.id !== id(n)
        ? s
        : { ...s, objects: s.objects.map((o) => (o.id === `${id(n)}/3` ? { ...o, hidden: true } : o)) };

  it('Morph: um objeto que existe no anterior vale pela visibilidade de LÁ (runtime) — o herdado oculto por sobrescrita não é fundido', () => {
    // a 3ª fala (a MESMA da 2ª: caixa, nome e texto casam no Morph) entra com Morph e esconde o sprite A
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a' },
      { speaker: 'Ana', text: 'a', morph: true },
      { speaker: 'Beto', text: 'c' },
    ];
    const doc = edited(specs, hideA(3));
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    const three = p.slides.find((s) => s.id === id(3));
    // no original o A da 2ª fala SOME no Morph (o da 3ª está oculto: o runtime não o vê); fundido, o runtime o
    // casaria consigo mesmo (o ID existe na 2ª, visível) — fica PRÓPRIO (oculto), a fala vai para o layout
    expect(three?.mode).toBe('layout');
    expect(Object.keys(three?.merged ?? {})).not.toContain(`${id(3)}/3`);
    expect(three?.slide.objects.map((o) => o.id)).toContain(`${id(3)}/3`);
    // sem Morph o A funde (oculto por sobrescrita); a MESMA proposta com o Morph é acusada pelo verifyProposal
    const fade = edited(specs, (s) => {
      const h = hideA(3)(s);
      return h.id === id(3) ? { ...h, transition: { type: 'fade', ms: 100 } } : h;
    });
    const q = detectCompaction(fade);
    const fused = q.slides.find((s) => s.id === id(3));
    expect(fused?.slide.overrides?.[`${id(1)}/3`]).toEqual({ hidden: true });
    const tampered: CompactionProposal = {
      ...q,
      slides: q.slides.map((s) =>
        s.id !== id(3) ? s : { ...s, slide: { ...s.slide, transition: { type: 'morph', ms: 1000, morph: 'object' } } },
      ),
    };
    const hit = verifyProposal(doc, tampered).find((x) => x.slide === id(3));
    expect(hit?.diffs.map((d) => d.detail).join(' ')).toMatch(new RegExp(`Morph .*${id(1)}/3`));
  });

  it.each([
    ['a base é de quem não tem ícone', 'Beto', [false, true, false, true, true]],
    ['a base tem ícone', 'Ana', [true, false, true, false, true]],
  ] as const)(
    'retrato: a vaga fica EXPLÍCITA na fala de quem não tem ícone — oculta na base, removida no dependente (%s)',
    (_, first, want) => {
      const other = first === 'Ana' ? 'Beto' : 'Ana';
      const line = (who: 'Ana' | 'Beto', text: string): SlideSpec => ({ speaker: who, text, icon: who === 'Ana' });
      const specs: SlideSpec[] = [
        line(first, 'base'),
        line(other, 'a'),
        line(first, 'b'),
        line(other, 'c'),
        line('Ana', 'd'),
      ];
      const doc = vnDoc(specs);
      const p = detectCompaction(doc);
      expect(verifyProposal(doc, p)).toEqual([]);
      expectProposalSound(doc, p);
      const slot = p.layouts[0]?.layout.slots?.find((s) => s.role === 'portrait')?.object as string;
      expect(slot).toBeDefined();
      expect(p.characters.find((c) => c.character.id === 'beto')?.character.icon).toBeUndefined();
      const at = (n: number): SlideCompaction | undefined => p.slides.find((s) => s.id === id(n));
      if (first === 'Beto') {
        expect(at(1)?.slide.overrides?.[slot]).toEqual({ hidden: true });
        // o dependente do Beto herda o "oculto" da base; o da Ana o desfaz
        expect(at(3)?.slide.overrides?.[slot]).toBeUndefined();
        expect(at(2)?.slide.overrides?.[slot]).toEqual({ hidden: false });
      } else {
        expect(at(1)?.slide.overrides?.[slot]).toBeUndefined();
        expect(at(2)?.slide.removed).toContain(slot);
        expect(at(4)?.slide.removed).toContain(slot);
      }
      // a sonda do verificador (`vn.portraitMissing`): todo personagem COM ícone — a vaga continua sem aparecer
      // nas falas do Beto (o autor "tirou o retrato") e aparece nas da Ana
      const after = applyProposal(doc, p);
      const probe = {
        stage: after.project.stage,
        layouts: after.project.layouts,
        characters: after.project.characters.map((c) => {
          const { sprites: _s, ...rest } = c;
          return { ...rest, icon: ASSET.iconBeto };
        }),
      };
      const r = createSlideResolver((x) => after.slides[x]);
      const shown = (n: number): boolean => {
        const o = r.resolve(probe, id(n)).slide.objects.find((x) => x.id === slot);
        return !!o && !o.hidden;
      };
      expect([1, 2, 3, 4, 5].map(shown)).toEqual(want);
    },
  );

  it('falas com a fonte MAIOR que a do grupo (≥ 3) ganham um layout próprio (antes ficavam de fora)', () => {
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a' },
      { speaker: 'Beto', text: 'b' },
      { speaker: 'Ana', text: 'c' },
      { speaker: 'Beto', text: 'd', fontSize: 28 },
      { speaker: 'Ana', text: 'e', fontSize: 28 },
      { speaker: 'Beto', text: 'f', fontSize: 28 },
      { speaker: 'Ana', text: 'g', fontSize: 16 },
    ];
    const doc = vnDoc(specs);
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    expect(p.layouts.map((l) => l.slides)).toEqual([4, 3]);
    const layoutOf = (n: number): string | undefined => p.slides.find((s) => s.id === id(n))?.layout;
    expect([2, 3, 4, 8].map(layoutOf)).toEqual(['fala', 'fala', 'fala', 'fala']);
    expect([5, 6, 7].map(layoutOf)).toEqual(['fala-2', 'fala-2', 'fala-2']);
    expect(p.slides.find((s) => s.id === id(8))?.slide.line?.fit).toEqual({ fontScale: 0.8 });
    expect(p.sections[0]?.leftOut).toEqual([]);
    // procurar de novo no compactado: nada a propor
    expect(detectCompaction(applyProposal(doc, p)).slides).toEqual([]);
  });

  it('variantes de cor renumeradas SEM BURACOS e com `variantOf` (a de que nenhuma fala ficou não deixa número vago)', () => {
    const color =
      (n: number, c: string) =>
      (s: Slide): Slide =>
        s.id !== id(n)
          ? s
          : {
              ...s,
              objects: s.objects.map((o) =>
                (o.id === `${id(n)}/7` || o.id === `${id(n)}/8`) && o.kind === 'shape'
                  ? { ...o, fill: { type: 'solid', color: c } }
                  : o,
              ),
            };
    const green = '#11AA11BF';
    const red = '#AA1111BF';
    const long = 'Uma fala comprida o bastante para o estilo dominar';
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      { speaker: 'Ana', text: 'a' },
      { speaker: 'Ana', text: 'b' },
      { speaker: 'Ana', text: 'c' },
      // verde (2 falas): o trecho com outra fonte não vai para a fala — a caixa fica como objeto, sem falante
      { speaker: 'Ana', runs: [{ text: long }, { text: ' x', style: { font: 'Arimo' } }] },
      { speaker: 'Ana', runs: [{ text: long }, { text: ' y', style: { font: 'Arimo' } }] },
      // vermelho (1 fala)
      { speaker: 'Ana', text: 'f' },
    ];
    const doc = edited(specs, (s) => color(7, red)(color(6, green)(color(5, green)(s))));
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expectProposalSound(doc, p);
    expect([5, 6].map((n) => p.slides.find((s) => s.id === id(n))?.mode)).toEqual(['objects', 'objects']);
    expect(p.characters.map((c) => [c.character.name, c.character.color, c.variantOf])).toEqual([
      ['Ana', SPEAKERS.Ana.color, undefined],
      ['Ana (2)', red, 'ana'],
    ]);
    // a fala da variante mostra a etiqueta como estava ("Ana")
    expect(p.slides.find((s) => s.id === id(7))?.slide.line?.name).toBe('Ana');
  });

  it('procurar de novo no compactado: um slide já vinculado CORTA a sequência (nada liga falas que não são vizinhas)', () => {
    const specs: SlideSpec[] = [
      // fica como está (dois parágrafos), com um palco só dele
      { speaker: 'Ana', text: 'x', secondParagraph: 'y', a: null, b: null, c: {} },
      { speaker: 'Ana', text: 'a', bg: 'bg2' },
      { speaker: 'Beto', text: 'b', bg: 'bg2' },
      { speaker: 'Ana', text: 'c', bg: 'bg2' },
      { speaker: 'Beto', text: 'd', bg: 'bg2' },
      // o mesmo palco do 1º, mas não é vizinho dele
      { kind: 'beat', a: null, b: null, c: {} },
    ];
    const doc = vnDoc(specs);
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    expect(p.slides.find((s) => s.id === id(6))).toBeUndefined();
    const again = detectCompaction(applyProposal(doc, p));
    expect(again.slides).toEqual([]);
  });

  it('relatório: o que a fusão troca sem mudar o palco (texto alternativo, nome automático, origem)', () => {
    // o ícone de cada fala com o texto alternativo do arquivo (como o importador grava): na vaga de retrato
    // (que é de todos) ele não vai — e o relatório conta
    const specs: SlideSpec[] = [
      { kind: 'beat' },
      ...(['a', 'b', 'c', 'd'] as const).map((t, i): SlideSpec => ({
        speaker: i % 2 ? 'Beto' : 'Ana',
        text: t,
        icon: true,
        ...(i === 3 ? { renumber: true } : {}),
      })),
    ];
    const doc = edited(specs, (s) => ({
      ...s,
      objects: s.objects.map((o) => (o.kind === 'image' && o.w === 60 ? { ...o, alt: 'Ícone.png' } : o)),
    }));
    const p = detectCompaction(doc);
    expect(verifyProposal(doc, p)).toEqual([]);
    const slot = p.layouts[0]?.layout.slots?.find((s) => s.role === 'portrait')?.object;
    const three = p.slides.find((s) => s.id === id(3));
    expect(three?.merged[`${id(3)}/13`]).toBe(slot);
    expect(three?.lost).toEqual({ alt: 1, name: 0, origin: 0 });
    // colado de novo (nomes automáticos e `shapeId` com outros números): os fundidos ficam com o nome e a
    // origem da base ou do modelo
    expect(p.slides.find((s) => s.id === id(5))?.lost).toEqual({ alt: 1, name: 9, origin: 10 });
    const r = p.sections[0];
    expect(r?.lost.alt).toBe(4);
    expect(r?.lost.origin).toBe(p.slides.reduce((n, s) => n + s.lost.origin, 0));
  });
});
