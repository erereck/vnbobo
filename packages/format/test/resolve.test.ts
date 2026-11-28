/**
 * F5 — resolvedor do slide vinculado e da camada de VN (`resolve.ts`, FORMATO §5.3), sobre a
 * fixture SINTÉTICA `fixtures/vn` (ADV, passo de encenação, cadeia, balão, NVL, chat) e a `minimal`
 * (projeto sem F5: nada muda). Dados sintéticos — nada dos jogos.
 */
import { describe, expect, it } from 'vitest';
import {
  BALLOON_GAP_PT,
  chatMessageId,
  characterImage,
  checkProjectIntegrity,
  createSlideResolver,
  findObject,
  hasF5Fields,
  InheritanceError,
  inheritanceChain,
  iterationUnits,
  remapIds,
  resolveSlide,
  validateProject,
  validateSectionFile,
  type Character,
  type Effect,
  type Project,
  type ResolvedSlide,
  type SceneObject,
  type SectionFile,
  type ShapeObject,
  type Slide,
  type SlideLookup,
} from '../src/index.ts';
import { loadMinimal, loadVn } from './fixture.ts';

function vn(): { project: Project; section: SectionFile; lookup: SlideLookup; slides: Map<string, Slide> } {
  const { project, section } = loadVn() as { project: Project; section: SectionFile };
  const slides = new Map(section.slides.map((s) => [s.id, s] as const));
  return { project, section, slides, lookup: (id) => slides.get(id) };
}

const obj = (r: ResolvedSlide, id: string): SceneObject => {
  const f = findObject(r.slide.objects, id);
  if (!f) throw new Error(`objeto ${id} não está no resolvido`);
  return f.object;
};
const shape = (r: ResolvedSlide, id: string): ShapeObject => obj(r, id) as ShapeObject;
const textOf = (o: ShapeObject): string[] => (o.text?.paragraphs ?? []).map((p) => p.runs.map((x) => x.text).join(''));
const effects = (r: ResolvedSlide): Effect[] => r.slide.timeline?.main.flatMap((g) => g.effects) ?? [];

describe('fixture vn: válida e íntegra', () => {
  it('valida e passa na integridade sem erros nem avisos', () => {
    const { project, section } = loadVn();
    expect(validateProject(project)).toMatchObject({ ok: true, warnings: [] });
    expect(validateSectionFile(section, { f5: 'accept' })).toMatchObject({ ok: true, warnings: [] });
    // padrão `accept` desde o fechamento da F5 (W9); a guarda só com `refuse` explícito (FORMATO §5.3.7)
    expect(validateSectionFile(section)).toMatchObject({ ok: true, warnings: [] });
    const guarded = validateSectionFile(section, { f5: 'refuse' });
    expect(guarded.ok).toBe(false);
    expect(!guarded.ok && guarded.errors.every((e) => /campos da F5/.test(e.message))).toBe(true);
    expect(checkProjectIntegrity(project as Project, [section as SectionFile])).toEqual([]);
  });
});

describe('ADV: herança, sobrescritas, vagas, tinta e máquina de escrever', () => {
  it('base com layout: palco + layout por cima; a fala vai para as vagas', () => {
    const { project, lookup } = vn();
    const r = resolveSlide(project, 'cena.s1', lookup);
    expect(r.slide.objects.map((o) => o.id)).toEqual([
      'cena.s1/2',
      'cena.s1/3',
      'cena.s1/4',
      'layout:fala/1',
      'layout:fala/2',
      'layout:fala/3',
      'layout:fala/4',
      'layout:fala/5',
      'layout:fala/6',
    ]);
    expect(hasF5Fields(r.slide)).toBe(false); // o resolvido é um slide novelo/1 comum
    expect(r.behavior).toBe('adv');
    expect(r.layoutObjects.size).toBe(6);
    const text = shape(r, 'layout:fala/2');
    expect(textOf(text)).toEqual(['Oi, Beto!']);
    // estilo do MODELO da vaga (o texto gravado no layout), não da fala
    expect(text.text?.paragraphs[0]?.runs[0]).toMatchObject({ font: 'Comic Relief', size: 24, color: '#FFFFFF' });
    expect(text.text?.role).toBe('dialogue');
    // nome com a tinta no preenchimento; caixa com a tinta no contorno; ▶ com a tinta
    expect(textOf(shape(r, 'layout:fala/3'))).toEqual(['Ana']);
    expect(shape(r, 'layout:fala/3').fill).toEqual({ type: 'solid', color: '#D2486C' });
    expect(shape(r, 'layout:fala/1').line?.fill).toEqual({ type: 'solid', color: '#D2486C' });
    expect(shape(r, 'layout:fala/1').line?.width).toBe(3);
    expect(shape(r, 'layout:fala/6').fill).toEqual({ type: 'solid', color: '#D2486C' });
    // Ana fala da esquerda: retrato esquerdo visível, direito oculto
    expect(obj(r, 'layout:fala/4').hidden).toBeUndefined();
    expect(obj(r, 'layout:fala/5').hidden).toBe(true);
    expect(r.line).toMatchObject({ slide: 'cena.s1', speaker: 'ana', name: 'Ana', color: '#D2486C', side: 'left' });
  });

  it('máquina de escrever do layout: efeito por letra na vaga + ▶ depois do fim', () => {
    const { project, lookup } = vn();
    const r = resolveSlide(project, 'cena.s1', lookup);
    const [tw, adv] = effects(r);
    expect(tw).toMatchObject({
      target: { object: 'layout:fala/2' },
      class: 'entr',
      start: 'with',
      delay: 0,
      iterate: { type: 'letter', interval: { ms: 25 } },
    });
    expect(tw?.behaviors.map((b) => b.type)).toEqual(['set', 'animEffect']);
    // 8 letras ("Oi," + "Beto!"): a última começa em 7 × 25 e esmaece em 250 ms
    const letters = iterationUnits(shape(r, 'layout:fala/2').text?.paragraphs ?? [], 'letter').length;
    expect(letters).toBe(8);
    expect(adv).toMatchObject({ target: { object: 'layout:fala/6' }, class: 'entr', delay: 7 * 25 + 250 });
    // o slide cru não tinha timeline: a sintetizada é um grupo automático novo
    expect(r.slide.timeline?.main).toHaveLength(1);
    expect(r.slide.timeline?.main[0]?.trigger).toBe('auto');
  });

  it('vinculado: compartilha os IDs da base, herda fundo e layout, aplica a sobrescrita só nele', () => {
    const { project, lookup } = vn();
    const base = resolveSlide(project, 'cena.s1', lookup);
    const r = resolveSlide(project, 'cena.s2', lookup);
    expect(r.chain).toEqual(['cena.s2', 'cena.s1']);
    expect(r.slide.background).toEqual({ type: 'solid', color: '#335577' });
    expect(r.slide.objects.map((o) => o.id)).toEqual(base.slide.objects.map((o) => o.id));
    expect(obj(r, 'cena.s1/2').flipH).toBe(true);
    expect(obj(base, 'cena.s1/2').flipH).toBeUndefined();
    // a base não foi tocada (o cru continua igual)
    expect(lookup('cena.s1')?.objects[0]?.flipH).toBeUndefined();
    // Beto fala da direita (lado do personagem)
    expect(obj(r, 'layout:fala/4').hidden).toBe(true);
    expect(obj(r, 'layout:fala/5').hidden).toBeUndefined();
    expect(shape(r, 'layout:fala/3').fill).toEqual({ type: 'solid', color: '#2F6FDB' });
    // herdados: de onde vêm e o que este slide mudou
    expect(r.inherited.get('cena.s1/2')).toEqual({ from: 'cena.s1', overridden: ['flipH'] });
    expect(r.inherited.get('cena.s1/3')).toEqual({ from: 'cena.s1', overridden: [] });
    expect(r.inherited.has('layout:fala/1')).toBe(false); // do layout, não herdado
    // objetos sem mudança são a MESMA referência (compartilhamento)
    expect(obj(r, 'cena.s1/3')).toBe(obj(base, 'cena.s1/3'));
  });

  it('expressão escolhe o retrato; esconder só nesta fala', () => {
    const { project, lookup } = vn();
    const r = resolveSlide(project, 'cena.s3', lookup);
    expect(r.line?.portrait).toBe(characterImage(project.characters[0], 'feliz'));
    expect(obj(r, 'cena.s1/3').hidden).toBe(true);
    expect(obj(resolveSlide(project, 'cena.s2', lookup), 'cena.s1/3').hidden).toBeUndefined();
  });

  it('passo de encenação (sem fala): as vagas somem, sem máquina de escrever; vira base da fala seguinte', () => {
    const { project, lookup } = vn();
    const step = resolveSlide(project, 'cena.s4', lookup);
    expect(step.line).toBeNull();
    for (const id of [
      'layout:fala/1',
      'layout:fala/2',
      'layout:fala/3',
      'layout:fala/4',
      'layout:fala/5',
      'layout:fala/6',
    ])
      expect(obj(step, id).hidden).toBe(true);
    expect(step.slide.timeline).toBeUndefined();
    expect(obj(step, 'cena.s1/2').x).toBe(320);
    expect(step.slide.transition?.type).toBe('morph');
    const next = resolveSlide(project, 'cena.s5', lookup);
    expect(next.chain).toEqual(['cena.s5', 'cena.s4', 'cena.s1']);
    expect(obj(next, 'cena.s1/2').x).toBe(320); // a sobrescrita do passo passa adiante
    expect(next.inherited.get('cena.s1/2')).toEqual({ from: 'cena.s1', overridden: [] });
    expect(obj(next, 'layout:fala/2').hidden).toBeUndefined();
  });

  it('o que NÃO herda: timeline, transição, avanço, música, ações de entrada', () => {
    const { project, lookup } = vn();
    const r = resolveSlide(project, 'cena.s2', lookup);
    expect(r.slide.transition).toBeUndefined(); // a base tem fade; a fala vinculada não
    expect(r.slide.bgm).toBeUndefined(); // a base tem bgm null; ausente nunca herda
    expect(r.slide.advance).toEqual(lookup('cena.s2')?.advance);
    // o NPC herdado mantém a ação dele (num slide de fala só `ui` recebe toque)
    expect(obj(r, 'cena.s1/4').on?.click).toEqual([{ do: 'goto', slide: 'cena.s12' }]);
  });
});

describe('balão, NVL e chat', () => {
  it('balão: vai para cima do objeto apontado e o rabicho aponta para ele', () => {
    const { project, lookup } = vn();
    const r = resolveSlide(project, 'cena.s6', lookup);
    expect(r.behavior).toBe('balloon');
    const b = shape(r, 'layout:balao/1');
    // Ana: caixa (200, 150, 160 × 300) → centro 280; balão 240 × 90
    expect(b.x).toBe(280 - 120);
    expect(b.y).toBe(150 - 90 - BALLOON_GAP_PT);
    expect('preset' in b.geometry && b.geometry.adjust).toEqual({
      adj1: 0,
      adj2: Math.round(((150 - (b.y + 45)) / 90) * 100000),
    });
    expect(textOf(b)).toEqual(['Psiu!']);
    // o layout do balão é deste slide: o de fala (herdado) não aparece
    expect(r.slide.objects.some((o) => o.id.startsWith('layout:fala/'))).toBe(false);
  });

  it('NVL: as falas da PÁGINA (a cadeia) se acumulam, "Nome: fala"; a letra só na nova', () => {
    const { project, lookup } = vn();
    const p1 = resolveSlide(project, 'cena.s7', lookup);
    expect(textOf(shape(p1, 'layout:nvl/1'))).toEqual(['Era uma vez uma cidade.']);
    const p2 = resolveSlide(project, 'cena.s8', lookup);
    expect(textOf(shape(p2, 'layout:nvl/1'))).toEqual(['Era uma vez uma cidade.', 'Ana: Eu lembro.']);
    expect(shape(p2, 'layout:nvl/1').text?.paragraphs[1]?.runs[0]).toMatchObject({ bold: true, color: '#D2486C' });
    expect(p2.lines.map((l) => l.slide)).toEqual(['cena.s7', 'cena.s8']);
    expect(effects(p2)[0]).toMatchObject({ target: { object: 'layout:nvl/1', paragraphs: [1, 1] } });
    // `clear`: página nova
    const p3 = resolveSlide(project, 'cena.s9', lookup);
    expect(textOf(shape(p3, 'layout:nvl/1'))).toEqual(['Anos depois…']);
    expect(p3.lines).toHaveLength(1);
    // herdou o fundo preto da 1ª página
    expect(p3.slide.background).toEqual({ type: 'solid', color: '#000000' });
  });

  it('chat: uma mensagem por fala da página, empilhadas, a do lado direito espelhada; IDs estáveis', () => {
    const { project, lookup } = vn();
    const a = resolveSlide(project, 'cena.s10', lookup);
    const b = resolveSlide(project, 'cena.s11', lookup);
    const m1 = chatMessageId('chat', 'layout:chat/2', 'cena.s10');
    const m2 = chatMessageId('chat', 'layout:chat/2', 'cena.s11');
    expect(m1).not.toBe(m2);
    expect(a.slide.objects.map((o) => o.id)).toEqual(['layout:chat/1', m1]);
    expect(b.slide.objects.map((o) => o.id)).toEqual(['layout:chat/1', m1, m2]);
    const old = shape(b, m1);
    const neu = shape(b, m2);
    expect(neu.y).toBe(420);
    expect(old.y).toBe(420 - (60 + 8)); // sobe uma mensagem (o Morph casa pelo mesmo ID)
    expect(shape(a, m1).y).toBe(420);
    // Beto é do lado direito: espelhado DENTRO da área (340..620)
    expect(neu.x).toBe(340 + 280 - (350 - 340) - 200);
    expect(neu.flipH).toBe(true);
    expect(old.x).toBe(350);
    // tinta por mensagem
    expect(old.fill).toEqual({ type: 'solid', color: '#D2486C' });
    expect(neu.fill).toEqual({ type: 'solid', color: '#2F6FDB' });
    expect(textOf(neu)).toEqual(['Chegando!']);
    expect(effects(b)).toHaveLength(0); // o layout de chat da fixture não tem máquina de escrever
  });
});

describe('projeto sem F5 e cache', () => {
  it('slide sem campos da F5 resolve para O MESMO objeto (os jogos importados não pagam nada)', () => {
    const { project, section } = loadMinimal() as { project: Project; section: SectionFile };
    const slides = new Map(section.slides.map((s) => [s.id, s] as const));
    for (const s of section.slides) {
      const r = resolveSlide(project, s.id, (id) => slides.get(id));
      expect(r.slide).toBe(s);
      expect(r).toMatchObject({ chain: [s.id], layout: null, line: null, lines: [], issues: [] });
    }
  });

  it('cache por versão: mesma referência enquanto a cadeia não muda; troca da base invalida os dependentes', () => {
    const { project, slides } = vn();
    const lookup: SlideLookup = (id) => slides.get(id);
    const res = createSlideResolver(lookup);
    const a = res.resolve(project, 'cena.s5');
    expect(res.resolve(project, 'cena.s5')).toBe(a);
    const other = res.resolve(project, 'cena.s12');
    expect(res.size).toBe(3); // s5, s4, s1 — o s12 (sem F5, ninguém herda) não ocupa o cache
    // "edição" imutável da base: novo objeto no lugar
    const s1 = slides.get('cena.s1') as Slide;
    slides.set('cena.s1', { ...s1, background: { type: 'solid', color: '#FF0000' } });
    const b = res.resolve(project, 'cena.s5');
    expect(b).not.toBe(a);
    expect(b.slide.background).toEqual({ type: 'solid', color: '#FF0000' });
    expect(res.resolve(project, 'cena.s12')).toBe(other); // fora da cadeia: continua no cache
    // contexto novo (personagens trocados) limpa
    const chars: Character[] = project.characters.map((c) => (c.id === 'beto' ? { ...c, name: 'Roberto' } : c));
    const c = res.resolve({ ...project, characters: chars }, 'cena.s5');
    expect(textOf(shape(c, 'layout:fala/3'))).toEqual(['Roberto']);
  });

  it('cadeia quebrada: erro tipado (base que falta é a que o runtime busca antes)', () => {
    const { project, slides } = vn();
    const partial: SlideLookup = (id) => (id === 'cena.s1' ? undefined : slides.get(id));
    expect(inheritanceChain('cena.s5', partial)).toEqual({ ids: ['cena.s5', 'cena.s4'], missing: 'cena.s1' });
    try {
      resolveSlide(project, 'cena.s5', partial);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(InheritanceError);
      expect((e as InheritanceError).problem).toBe('missing');
      expect((e as InheritanceError).slide).toBe('cena.s1');
    }
    const cyc = new Map(slides);
    cyc.set('cena.s1', {
      ...(slides.get('cena.s1') as Slide),
      inherits: { from: 'cena.s5' },
      background: { type: 'none' },
    });
    expect(inheritanceChain('cena.s5', (id) => cyc.get(id)).cycle).toBe(true);
    expect(() => resolveSlide(project, 'cena.s5', (id) => cyc.get(id))).toThrow(/ciclo/);
  });

  it('renomear a base: o nome não muda nada; trocar o ID do slide-base leva os dependentes junto; excluir sem promover é erro', () => {
    const { project, section, slides } = vn();
    const deps = ['cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6'];
    const before = new Map(deps.map((id) => [id, resolveSlide(project, id, (x) => slides.get(x)).slide] as const));
    // 1) renomear (Painel/miniatura) = `name`: a herança é por ID, nada muda
    const named = new Map(slides);
    named.set('cena.s1', { ...(slides.get('cena.s1') as Slide), name: 'Outro nome' });
    for (const id of deps)
      expect(resolveSlide(project, id, (x) => named.get(x)).slide.objects).toEqual(before.get(id)?.objects);
    // 2) trocar o ID do slide (Salvar como / copiar): remapIds só com o mapa de SLIDES em todos os slides
    //    (IDs de objeto são opacos e ficam) — inherits.from acompanha, o palco é o mesmo
    const map = { slides: new Map([['cena.s1', 'cena.base']]) };
    const moved = new Map([...slides.values()].map((s) => remapIds(s, map)).map((s) => [s.id, s] as const));
    expect(moved.get('cena.s2')?.inherits?.from).toBe('cena.base');
    for (const id of deps)
      expect(resolveSlide(project, id, (x) => moved.get(x)).slide.objects, id).toEqual(before.get(id)?.objects);
    // 3) excluir a base sem promover: a família toda (diretos E indiretos) fica sem palco (erro; aviso com danglingSeverity)
    const cut = { ...section, slides: section.slides.filter((s) => s.id !== 'cena.s1') };
    const p2 = {
      ...project,
      chapters: project.chapters.map((c) => ({
        ...c,
        start: 'cena.s2',
        sections: c.sections.map((s) => ({ ...s, slides: s.slides.filter((x) => x !== 'cena.s1') })),
      })),
    };
    const issues = checkProjectIntegrity(p2, [cut]);
    const missing = issues.filter((i) => /slide-base inexistente: cena\.s1/.test(i.message));
    expect(missing.map((i) => i.path.split('.inherits')[0]).sort()).toEqual(
      ['slide cena.s2', 'slide cena.s3', 'slide cena.s4', 'slide cena.s5', 'slide cena.s6'].sort(),
    );
    expect(missing.every((i) => i.severity === 'error')).toBe(true);
    expect(
      checkProjectIntegrity(p2, [cut], { danglingSeverity: 'warning' })
        .filter((i) => /slide-base inexistente/.test(i.message))
        .every((i) => i.severity === 'warning'),
    ).toBe(true);
  });

  it('characterImage: expressão exata → arco → ícone', () => {
    const c: Character = {
      id: 'x',
      name: 'X',
      icon: 'aaaaaaaaaaaaaaaa',
      sprites: { ep2: 'bbbbbbbbbbbbbbbb', 'ep2/bravo': 'cccccccccccccccc' },
    };
    expect(characterImage(c, 'ep2/bravo')).toBe('cccccccccccccccc');
    expect(characterImage(c, 'ep2/feliz')).toBe('bbbbbbbbbbbbbbbb');
    expect(characterImage(c, 'ep2/feliz/olhos')).toBe('bbbbbbbbbbbbbbbb');
    expect(characterImage(c, 'ep3')).toBe('aaaaaaaaaaaaaaaa');
    expect(characterImage(c)).toBe('aaaaaaaaaaaaaaaa');
    expect(characterImage(undefined, 'x')).toBeUndefined();
  });
});
