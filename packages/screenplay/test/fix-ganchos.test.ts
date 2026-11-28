/**
 * F8.03a-fix — os ganchos de extensão pedidos para a vitrine (F8.03d) e o padrão legível do texto:
 *   - gancho (a), PE07: `registerChoiceHook` + `CompileContext.placeMenu` posicionam as opções do `@escolha`;
 *   - gancho (b), PE08: `estatura` do `elenco.json` somada à linha dos olhos da vaga, na entrada e na troca de imagem;
 *   - PE09: `@objeto texto` sem estilo (ou com estilo desconhecido) legível sobre fundo escuro E claro (contraste
 *     ≥ 4,5:1 pela `contrastRatio` do formato); o estilo do `palco*.json` sai igual.
 * Roteiros SINTÉTICOS (ANA, CAIO, `parque`).
 */
import { contrastRatio, type SceneObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  catalogAccess,
  compileScreenplay,
  createRegistry,
  eyeLineY,
  type CompileResult,
  type ScreenplayCast,
  type ScreenplayCatalog,
  type StageConfig,
} from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra', 'caio_neutro'];
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const shapes = (s: Slide): (SceneObject & { kind: 'shape' })[] =>
  s.objects.filter((o): o is SceneObject & { kind: 'shape' } => o.kind === 'shape');

describe('F8.03a-fix — gancho (a): posição do menu (PE07)', () => {
  const SCRIPT = `@cena parque
@fundo fundo_a
> Para onde?
@escolha lado=direita
  * Gruta. -> #gruta
  * Mirante. -> #mirante
#gruta
> Gruta.
@junta
#mirante
> Mirante.
`;
  it('sem gancho: igual ao núcleo (faixa do meio, 60 % da largura, centrado)', () => {
    const reg = createRegistry();
    reg.registerAttribute({ on: 'escolha', key: 'lado', compile: () => undefined });
    const r = compileScreenplay(miniInput({ 'parque.vnr': SCRIPT }, { aliases: ALIASES, extra: { registry: reg } }));
    expect(errorsOf(r)).toEqual([]);
    const menu = slidesOf(r).find((s) => s.choices) as Slide;
    const opts = shapes(menu).filter((o) => menu.choices?.items.includes(o.id));
    expect(opts).toHaveLength(2);
    for (const o of opts) {
      expect(o.w).toBeCloseTo(r.project.stage.w * 0.6, 3);
      expect(o.x + o.w / 2).toBeCloseTo(r.project.stage.w / 2, 3);
    }
  });

  it('o gancho de toda escolha dá o padrão; o atributo da linha vence; tudo dentro do palco', () => {
    const reg = createRegistry();
    const calls: string[] = [];
    reg.registerChoiceHook({
      owner: 'teste',
      compile(ctx) {
        calls.push(`hook@${ctx.at.line}`);
        ctx.placeMenu({ top: 0.05, bottom: 0.35, width: 0.4 });
      },
    });
    reg.registerAttribute({
      on: 'escolha',
      key: 'lado',
      owner: 'teste',
      compile(ctx, value) {
        calls.push(`lado=${value}`);
        ctx.placeMenu({ align: value === 'direita' ? 'direita' : 'esquerda' });
      },
    });
    const r = compileScreenplay(miniInput({ 'parque.vnr': SCRIPT }, { aliases: ALIASES, extra: { registry: reg } }));
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(calls).toEqual(['hook@4', 'lado=direita']);
    const { w: W, h: H } = r.project.stage;
    const menu = slidesOf(r).find((s) => s.choices) as Slide;
    const opts = shapes(menu).filter((o) => menu.choices?.items.includes(o.id));
    for (const o of opts) {
      expect(o.w).toBeCloseTo(W * 0.4, 3);
      expect(o.x + o.w).toBeCloseTo(W - W * 0.04, 3); // alinhado à direita com a margem
      expect(o.y).toBeGreaterThanOrEqual(H * 0.05 - 1e-6);
      expect(o.y + o.h).toBeLessThanOrEqual(H * 0.35 + 1e-6);
    }
  });
});

describe('F8.03a-fix — gancho (b): estatura do elenco (PE08)', () => {
  const cast = (estatura?: unknown): ScreenplayCast =>
    ({
      personagens: {
        ANA: { nome: 'Ana', sprites: { neutra: 'ana_neutra' } },
        CAIO: { nome: 'Caio', sprites: { neutro: 'caio_neutro' }, ...(estatura !== undefined ? { estatura } : {}) },
      },
    }) as unknown as ScreenplayCast;
  const SCRIPT = `@cena parque
@fundo fundo_a
@entra ANA expr=neutra em=esquerda
@entra CAIO expr=neutro em=direita
> Oi.
@expr CAIO neutro
CAIO: Oi de novo.
`;
  const eyes = (r: CompileResult, alias: string, catalog: ScreenplayCatalog): number[] => {
    const img = catalogAccess(catalog).get(alias);
    if (!img) throw new Error(alias);
    return slidesOf(r).flatMap((s) =>
      s.objects
        .filter((o) => o.kind === 'image' && o.name.toLowerCase().startsWith(alias.split('_')[0] as string))
        .map((o) => eyeLineY(img, o)),
    );
  };

  it('sem estatura: os dois na mesma linha dos olhos; com estatura 40, o CAIO desce 40 pt e a ANA não muda', () => {
    const base = miniInput({ 'parque.vnr': SCRIPT }, { aliases: ALIASES });
    const r0 = compileScreenplay({ ...base, cast: cast() });
    const r1 = compileScreenplay({ ...base, cast: cast(40) });
    for (const r of [r0, r1]) {
      expect(errorsOf(r)).toEqual([]);
      expect(formatProblems(r.project, r.sections)).toEqual([]);
    }
    const cat = base.catalog as ScreenplayCatalog;
    const ana0 = eyes(r0, 'ana_neutra', cat);
    const caio0 = eyes(r0, 'caio_neutro', cat);
    const caio1 = eyes(r1, 'caio_neutro', cat);
    expect(ana0.length).toBeGreaterThan(0);
    expect(caio0[0]).toBeCloseTo(ana0[0] as number, 3);
    // a escala do palco do projeto (palco padrão 960 × 540 → o mesmo pt)
    expect(caio1.length).toBeGreaterThanOrEqual(1);
    for (const y of caio1) expect(y - (caio0[0] as number)).toBeCloseTo(40 * (r1.project.stage.h / 540), 3);
    expect(eyes(r1, 'ana_neutra', cat)).toEqual(ana0);
  });

  it('estatura que não é número: aviso dados.estatura e ignorada', () => {
    const base = miniInput({ 'parque.vnr': SCRIPT }, { aliases: ALIASES });
    const r = compileScreenplay({ ...base, cast: cast('alta') });
    expect(r.diagnostics.some((d) => d.code === 'dados.estatura' && d.severity === 'warning')).toBe(true);
    expect(errorsOf(r)).toEqual([]);
  });
});

describe('F8.03a-fix — PE09: o texto padrão se lê sobre qualquer fundo', () => {
  const script = (cor: string, estilo = ''): string => `@cena parque
@fundo cor=${cor}
@objeto texto "Capítulo um" em=50%,44%,64%,12%${estilo}
> Começo.
`;
  const textObj = (r: CompileResult): SceneObject & { kind: 'shape' } => {
    const o = slidesOf(r)
      .flatMap(shapes)
      .find((x) => x.text?.paragraphs.some((p) => p.runs.some((run) => run.text === 'Capítulo um')));
    if (!o) throw new Error('sem o objeto de texto');
    return o;
  };
  const ratioOn = (o: SceneObject & { kind: 'shape' }, bg: string): number => {
    const color = o.text?.paragraphs[0]?.runs[0]?.color as string;
    const fill = o.fill.type === 'solid' ? o.fill.color : bg;
    return contrastRatio(color, fill, bg);
  };

  for (const [bg, label] of [
    ['#101020', 'escuro'],
    ['#F0F0F0', 'claro'],
  ] as const)
    for (const estilo of ['', ' estilo=inexistente'])
      it(`fundo ${label}${estilo ? ', estilo desconhecido' : ''}: contraste ≥ 4,5:1`, () => {
        const r = compileScreenplay(miniInput({ 'parque.vnr': script(bg, estilo) }, { aliases: ALIASES }));
        expect(errorsOf(r)).toEqual([]);
        expect(formatProblems(r.project, r.sections)).toEqual([]);
        if (estilo) expect(r.diagnostics.some((d) => d.code === 'roteiro.estilo')).toBe(true);
        expect(ratioOn(textObj(r), bg)).toBeGreaterThanOrEqual(4.5);
      });

  it('o estilo definido no palco*.json sai igual (cor, tamanho e sem faixa)', () => {
    const stage: StageConfig = { estilos: { titulo: { tamanho: 30, cor: '#204060', alinhamento: 'esquerda' } } };
    const r = compileScreenplay(
      miniInput({ 'parque.vnr': script('#F0F0F0', ' estilo=titulo') }, { aliases: ALIASES, extra: { stage: [stage] } }),
    );
    expect(errorsOf(r)).toEqual([]);
    const o = textObj(r);
    expect(o.fill).toEqual({ type: 'none' });
    expect(o.text?.paragraphs[0]?.runs[0]?.color).toBe('#204060');
    expect(o.text?.paragraphs[0]?.runs[0]?.size).toBe(30);
    expect(o.text?.paragraphs[0]?.align).toBe('l');
  });
});
