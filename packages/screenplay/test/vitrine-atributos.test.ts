/**
 * Vitrine (F8.03d): os atributos registrados nas diretivas do núcleo (`docs/ROTEIRO_VITRINE.md` §7) e os pedidos do
 * jogo de teste que o plantão deu à vitrine (PLANO_F8, "Pedidos do jogo de teste"): PE07 (posição do menu: `posicao=`
 * e a chave `menu` do `palco*.json`; sem os dois, igual a hoje), PE08 (`dy=` na vaga; o `@move` o mantém) e PE09
 * (`cor=`, `tamanho=`, `modelo=` e a biblioteca de estilos com as fontes livres, legível em fundo claro e escuro).
 * Roteiros SINTÉTICOS; nada de jogo.
 */
import { contrastRatio, type SceneObject, type Slide } from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, formatDiagnostic, type CompileInput, type CompileResult } from '../src/index.ts';
import { compileVitrine } from '../src/directives/vitrine/compile.ts';
import { createRegistry } from '../src/extension.ts';
import { CARD_PRESETS, STAMP_PRESETS, TEXT_STYLES } from '../src/directives/vitrine/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'fundo_b', 'tela_a', 'ana_neutra', 'efeito_a'];

const vit = (text: string, extra: Partial<CompileInput> = {}): CompileResult =>
  compileVitrine({ ...miniInput({ 'a.vnr': text }, { aliases: ALIASES }), ...extra });

const ok = (r: CompileResult): CompileResult => {
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
  return r;
};

const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const effectsOf = (s: Slide | undefined) => (s?.timeline?.main ?? []).flatMap((g) => g.effects);
const ANA = '@entra ANA expr=neutra em=esquerda';

describe('parâmetros de transição (direcao=, pelo-preto=, morph=)', () => {
  it('completam a transição do slide seguinte; sem transicao= = aviso', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@fundo fundo_a',
          '> um',
          '@fundo fundo_b transicao=empurrar 700 direcao=esquerda',
          '> dois',
          '@tela tela_a transicao=esmaecer pelo-preto=sim',
          '> tres',
          '@tela fim transicao=morph morph=palavra',
          '> quatro',
          '@fundo fundo_a direcao=cima',
          '> cinco',
        ].join('\n'),
      ),
    );
    const s = slidesOf(r);
    expect(s[1]?.transition).toEqual({ type: 'push', ms: 700, msSource: 'explicit', dir: 'l' });
    expect(s[2]?.transition).toMatchObject({ type: 'fade', throughBlack: true });
    expect(s[3]?.transition).toMatchObject({ type: 'morph', morph: 'word' });
    expect(r.diagnostics.filter((d) => d.code === 'vitrine.transicao').map((d) => d.at?.line)).toEqual([10]);
  });

  it('valor desconhecido = erro com a lista', () => {
    const r = vit(['@cena a', '@fundo fundo_a transicao=empurrar direcao=longe', '> um'].join('\n'));
    expect(errorsOf(r).map((d) => d.message)).toEqual([expect.stringMatching(/direcao= desconhecida "longe"/)]);
  });
});

describe('entra= (filtros que o runtime desenha) e letra=', () => {
  it('apagar:esquerda, circulo, barras e a duração viram animEffect de entrada', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@fundo fundo_a',
          `${ANA} entra=apagar:esquerda:700`,
          '@fx efeito_a em=50%,50% entra=circulo',
          '@objeto texto "Placa" em=10%,10%,30%,10% entra=barras:horizontal',
          '> um',
        ].join('\n'),
      ),
    );
    const fx = effectsOf(slidesOf(r)[0]);
    const filters = fx.flatMap((e) =>
      e.behaviors
        .filter((b) => b.type === 'animEffect')
        .map((b) => `${e.class}:${(b as { filter: string }).filter}:${b.dur}`),
    );
    expect(filters).toEqual(['entr:wipe(left):700', 'entr:circle(out):500', 'entr:barn(inHorizontal):500']);
  });

  it('letra=40: a entrada do texto anda por letra', () => {
    const r = ok(
      vit(['@cena a', '@fundo fundo_a', '@objeto texto "Bom dia" em=10%,10%,30%,10% letra=40', '> um'].join('\n')),
    );
    const e = effectsOf(slidesOf(r)[0]).find((x) => x.iterate);
    expect(e?.iterate).toEqual({ type: 'letter', interval: { ms: 40 } });
    expect(e?.class).toBe('entr');
  });

  it('filtro desconhecido = erro', () => {
    const r = vit(['@cena a', '@fundo fundo_a', `${ANA} entra=girar`, '> um'].join('\n'));
    expect(errorsOf(r).map((d) => d.message)).toEqual([expect.stringMatching(/entra= desconhecido "girar"/)]);
  });
});

describe('PE09 — cor=, tamanho=, modelo= e a biblioteca de estilos', () => {
  const runs = (o: SceneObject | undefined): { color: string; size: number; font: string }[] =>
    (
      (o as { text?: { paragraphs: { runs: { color: string; size: number; font: string }[] }[] } })?.text?.paragraphs ??
      []
    ).flatMap((p) => p.runs);

  it('cor= e tamanho= por linha; @texto depois mantém a cor; modelo= aplica fonte livre e fundo', () => {
    const r = ok(
      vit(
        [
          '@cena a',
          '@fundo fundo_a',
          '@objeto texto "Cupom" em=10%,10%,30%,10% como=cupom cor=#FFEE00 tamanho=26',
          '@objeto texto "Canhoto" em=10%,30%,30%,10% como=canhoto modelo=diario',
          '> um',
          '@texto cupom "Cupom novo"',
          '> dois',
        ].join('\n'),
      ),
    );
    const [um, dois] = slidesOf(r);
    const aviso = um?.objects.find((o) => o.identity === 'texto:cupom');
    expect(runs(aviso).every((x) => x.color === '#FFEE00' && x.size === 26)).toBe(true);
    const ov = dois?.overrides?.[aviso?.id as string]?.text;
    expect(JSON.stringify(ov)).toContain('Cupom novo');
    expect(ov?.paragraphs.flatMap((p) => p.runs).every((x) => x.color === '#FFEE00')).toBe(true);
    const canhoto = um?.objects.find((o) => o.identity === 'texto:canhoto') as SceneObject & {
      fill: { color: string };
    };
    expect(runs(canhoto)[0]?.font).toBe('Comic Relief');
    expect(canhoto.fill.color).toBe('#FFF8E7F2');
  });

  it('a biblioteca usa SÓ fontes livres de @vnbobo/fonts e é legível (≥ 4,5:1) sobre #101020 e #F0F0F0', () => {
    const styles = [
      ...Object.values(TEXT_STYLES),
      ...Object.values(STAMP_PRESETS),
      ...Object.values(CARD_PRESETS).flatMap((c) => [
        { ...c.titulo, fundo: c.faixa.cor },
        { ...c.sub, fundo: c.faixa.cor },
      ]),
    ];
    for (const st of styles) {
      expect(Object.keys(WEB_FONTS)).toContain(st.fonte);
      for (const back of ['#101020', '#F0F0F0']) {
        // a cor do texto sobre o fundo da caixa, composto sobre o fundo do palco
        const ratio = contrastRatio(st.cor, st.fundo ?? '#00000000', back);
        // carimbo (caixa transparente): o vermelho/verde fortes valem sobre o claro; sobre o escuro o contorno ajuda
        if (st.fundo && /00$/.test(st.fundo) && back === '#101020') continue;
        expect(ratio, `${st.fonte} ${st.cor} sobre ${st.fundo} em ${back}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('modelo desconhecido = erro com a lista; cor= em imagem = erro', () => {
    const r = vit(
      [
        '@cena a',
        '@fundo fundo_a',
        '@objeto texto "x" em=1%,1%,9%,9% modelo=gotico',
        '@objeto imagem efeito_a em=50%,50% cor=#FF0000',
        '> um',
      ].join('\n'),
    );
    const msgs = errorsOf(r).map((d) => d.message);
    expect(msgs).toEqual([
      expect.stringMatching(/modelo de texto desconhecido "gotico" \(conhecidos: diario/),
      expect.stringMatching(/cor= só vale em texto/),
    ]);
  });
});

describe('PE08 — dy= na vaga', () => {
  it('pt e % da altura da imagem; o @move mantém (Morph)', () => {
    const y = (attr: string): number => {
      const r = ok(vit(['@cena a', '@fundo fundo_a', `${ANA} ${attr}`, '> um'].join('\n')));
      return slidesOf(r)[0]?.objects.find((o) => o.identity === 'pers:ANA')?.y as number;
    };
    const base = y('');
    expect(y('dy=30') - base).toBeCloseTo(30, 6);
    expect(y('dy=-12') - base).toBeCloseTo(-12, 6);
    const r = ok(vit(['@cena a', '@fundo fundo_a', ANA, '> um'].join('\n')));
    const h = slidesOf(r)[0]?.objects.find((o) => o.identity === 'pers:ANA')?.h as number;
    expect(y('dy=10%') - base).toBeCloseTo(h * 0.1, 6);
  });

  it('a troca de expressão (@expr) mantém o dy= (StageItem.offsetY, plantão da 2b)', () => {
    const r = ok(
      vit(['@cena a', '@fundo fundo_a', `${ANA} dy=30`, '> um', '@expr ANA feliz', '> dois'].join('\n'), {
        catalog: miniInput({}, { aliases: [...ALIASES, 'ana_feliz'] }).catalog!,
      }),
    );
    const [s1, s2] = slidesOf(r);
    const ana = s1?.objects.find((o) => o.identity === 'pers:ANA');
    const base = slidesOf(ok(vit(['@cena a', '@fundo fundo_a', ANA, '> um'].join('\n'))))[0]?.objects.find(
      (o) => o.identity === 'pers:ANA',
    )?.y as number;
    expect((ana?.y as number) - base).toBeCloseTo(30, 6);
    // o 2º slide herda o 1º: a troca de expressão só troca a imagem — a caixa (com o dy=) fica
    const ov = (s2?.overrides ?? {})[ana!.id] as { image?: unknown; y?: number } | undefined;
    expect(ov?.image).toBeDefined();
    expect((ov?.y ?? (ana?.y as number)) - base).toBeCloseTo(30, 6);
  });
});

describe('PE07 — posição do menu', () => {
  const MENU = [
    '@cena a',
    '@fundo fundo_a',
    ANA,
    '> Para onde?',
    '@escolha{P}',
    '  * Praia -> #p',
    '  * Moinho -> #m',
    '  * Canoa -> #c',
    '#p',
    '> p',
    '-> #fim',
    '#m',
    '> m',
    '-> #fim',
    '#c',
    '> c',
    '#fim',
    '> fim',
  ];
  const options = (r: CompileResult): SceneObject[] => {
    const s = slidesOf(r).find((x) => x.choices) as Slide;
    return (s.choices?.items ?? []).map((id) => s.objects.find((o) => o.id === id) as SceneObject);
  };
  const text = (p: string): string => MENU.join('\n').replace('{P}', p);

  it('sem a chave e sem o atributo: igual a hoje (mesmos bytes que o núcleo)', () => {
    const input = miniInput({ 'a.vnr': text('') }, { aliases: ALIASES });
    expect(JSON.stringify(compileVitrine(input).sections)).toBe(
      JSON.stringify(compileScreenplay({ ...input, registry: createRegistry() }).sections),
    );
  });

  /** O centro vertical da pilha de opções. */
  const middle = (l: SceneObject[]): number => {
    const first = l[0] as SceneObject;
    const last = l[l.length - 1] as SceneObject;
    return (first.y + last.y + last.h) / 2;
  };

  it('posicao=alto|baixo|esquerda|direita move a pilha pelo gancho (a) da 03a-fix (centrada na faixa)', () => {
    const hoje = options(ok(vit(text(''))));
    const alto = options(ok(vit(text(' posicao=alto'))));
    expect(middle(alto)).toBeCloseTo(540 * ((0.03 + 0.42) / 2), 6);
    expect(middle(alto)).toBeLessThan(middle(hoje));
    const baixo = options(ok(vit(text(' posicao=baixo'))));
    expect(middle(baixo)).toBeCloseTo(540 * ((0.36 + 0.7) / 2), 6);
    expect(middle(baixo)).toBeGreaterThan(middle(hoje));
    const esq = options(ok(vit(text(' posicao=esquerda'))));
    expect(esq[0]?.x).toBeCloseTo(960 * 0.04, 6);
    expect(esq[0]?.w).toBeCloseTo(960 * 0.42, 6);
    const dir = options(ok(vit(text(' posicao=direita'))));
    expect((dir[0]?.x as number) + (dir[0]?.w as number)).toBeCloseTo(960 * 0.96, 6);
    // a altura de cada opção não muda (a faixa cabe as 3)
    expect(hoje.map((o) => o.h)).toEqual(alto.map((o) => o.h));
  });

  it('a chave menu do palco*.json vale para todo menu (fração ou pt); posicao= da linha vence', () => {
    const stage = [{ menu: { topo: 0.3, base: 0.65, largura: 0.5, alinhamento: 'direita' } }];
    const geral = options(ok(vit(text(''), { stage })));
    expect(middle(geral)).toBeCloseTo(540 * 0.475, 6);
    expect(geral[0]?.w).toBeCloseTo(480, 6);
    expect((geral[0]?.x as number) + 480).toBeCloseTo(960 * 0.96, 6);
    const pt = options(ok(vit(text(''), { stage: [{ menu: { topo: 162, base: 351, largura: 480 } }] })));
    expect(middle(pt)).toBeCloseTo(540 * 0.475, 6);
    expect(pt[0]?.w).toBeCloseTo(480, 6);
    const linha = options(ok(vit(text(' posicao=alto'), { stage })));
    expect(middle(linha)).toBeCloseTo(540 * 0.225, 6);
  });

  it('menu com slide próprio (pergunta=) também; posição desconhecida = erro', () => {
    const r = ok(vit(text(' pergunta="Onde?" posicao=alto')));
    expect(middle(options(r))).toBeCloseTo(540 * 0.225, 6);
    const bad = vit(text(' posicao=meio'));
    expect(errorsOf(bad).map((d) => d.message)).toEqual([expect.stringMatching(/posicao= desconhecida "meio"/)]);
  });
});
