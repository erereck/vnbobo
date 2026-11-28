/**
 * W17 (erick-08) — slides acrescentados depois do último slide (o que termina o jogo ao tocar: Concluir o capítulo +
 * Finalizar apresentação) apareciam só como "nenhum caminho chega", um aviso igual por slide novo, sem apontar o
 * slide que encerra o jogo. Agora cada `flow.unreachable` de slide VISÍVEL leva a CAUSA (`VerifyIssue.cause`): o
 * slide alcançável logo antes da sequência (o lugar da correção), por que ele não segue e a sequência inteira — e a
 * mensagem (CLI, relatório) diz isso. Projetos SINTÉTICOS.
 */
import type { Action } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { verifyProject, type VerifyIssue } from '../src/index.ts';
import { build, button, go, next, slide, type ChapterSpec } from './build.ts';

function run(chapters: ChapterSpec[], extra: Parameters<typeof build>[1] = {}) {
  const b = build(chapters, extra);
  return verifyProject(b.project, b.sections, { now: () => new Date(0) });
}
const unreachable = (issues: readonly VerifyIssue[]): VerifyIssue[] =>
  issues.filter((i) => i.code === 'flow.unreachable');

/** Slide de fala: tocar em qualquer lugar roda `tapActions` (padrão: próximo). */
const talk = (id: string, tapActions?: Action[]) =>
  slide(id, { advance: { onClick: false, tapAnywhere: true, ...(tapActions ? { tapActions } : {}) } });

describe('W17 erick-08 — a causa dos slides inalcançáveis', () => {
  it('slides novos depois do slide que termina o jogo ao tocar: a causa aponta o slide que termina', () => {
    const r = run([
      {
        id: 'a',
        slides: [
          talk('a.s1'),
          talk('a.s2'),
          // o último slide importado: "Ao tocar em qualquer lugar" = Concluir o capítulo + Finalizar apresentação
          talk('a.s3', [{ do: 'completeChapter' }, { do: 'endShow' }]),
          // a seção acrescentada depois dele
          talk('a.s4'),
          talk('a.s5'),
          talk('a.s6', [{ do: 'endShow' }]),
        ],
      },
    ]);
    expect(r.summary.unreachable).toEqual(['a.s4', 'a.s5', 'a.s6']);
    const issues = unreachable(r.issues);
    expect(issues.map((i) => i.slideId)).toEqual(['a.s4', 'a.s5', 'a.s6']);
    for (const i of issues) {
      expect(i.cause).toMatchObject({ kind: 'endsGame', slideId: 'a.s3', chapter: 'a', run: ['a.s4', 'a.s5', 'a.s6'] });
      expect(i.cause?.exits).toEqual([expect.objectContaining({ to: 'endShow' })]);
      expect(i.message).toMatch(/a\.s3, o slide antes, termina o jogo \(endShow/);
      expect(i.message).toContain('não segue para os 3 slides a partir dele (a.s4, a.s5, a.s6)');
      expect(i.severity).toBe('warn');
    }
    // a MESMA causa (o mesmo objeto) em toda a sequência: quem mostra agrupa por ela
    expect(new Set(issues.map((i) => i.cause)).size).toBe(1);
  });

  it('o slide antes que sempre vai para outro lugar: `jumpsAway`, com os destinos', () => {
    const r = run([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [button('a.s1/2', [go('a.s3')])] }),
          slide('a.s2', { objects: [button('a.s2/2', [next])] }),
          slide('a.s3', { objects: [button('a.s3/2', [{ do: 'endShow' }])] }),
        ],
      },
    ]);
    const [i] = unreachable(r.issues);
    expect(i?.slideId).toBe('a.s2');
    expect(i?.cause).toMatchObject({ kind: 'jumpsAway', slideId: 'a.s1', run: ['a.s2'], to: ['a.s3'] });
    expect(i?.message).toContain('a.s1, o slide antes, sempre vai para a.s3 e não segue para ele');
  });

  it('o slide antes sem saída: `deadEnd`', () => {
    const r = run([{ id: 'a', slides: [slide('a.s1'), slide('a.s2')] }]);
    expect(unreachable(r.issues)[0]?.cause).toMatchObject({ kind: 'deadEnd', slideId: 'a.s1', run: ['a.s2'] });
    expect(r.summary.deadEnds).toEqual(['a.s1']);
  });

  it('a causa é por capítulo: o slide antes é o do MESMO capítulo (o "Próximo" não passa de um para o outro)', () => {
    const r = run([
      { id: 'a', slides: [talk('a.s1', [{ do: 'endShow' }]), talk('a.s2')] },
      { id: 'b', slides: [talk('b.s1', [go('b.s3')]), talk('b.s2'), talk('b.s3', [{ do: 'endShow' }])] },
    ]);
    expect(
      unreachable(r.issues).map((i) => `${i.slideId}|${i.cause?.kind}|${i.cause?.slideId}|${i.cause?.chapter}`),
    ).toEqual(['a.s2|endsGame|a.s1|a', 'b.s2|jumpsAway|b.s1|b']);
  });

  it('os ocultos ficam fora: o oculto sem caminho continua "rascunho?" (sem causa) e não quebra a sequência', () => {
    const r = run([
      {
        id: 'a',
        slides: [
          talk('a.s1', [{ do: 'endShow' }]),
          slide('a.s2', { hidden: true }),
          talk('a.s3'),
          talk('a.s4', [{ do: 'endShow' }]),
        ],
      },
    ]);
    const issues = unreachable(r.issues);
    expect(issues.map((i) => `${i.slideId}|${i.severity}|${i.cause?.slideId ?? '-'}`)).toEqual([
      'a.s2|info|-',
      'a.s3|warn|a.s1',
      'a.s4|warn|a.s1',
    ]);
    expect(issues[1]?.cause?.run).toEqual(['a.s3', 'a.s4']);
  });

  it('o começo de um capítulo antes do `start` dele (que é alcançável): sem causa que se aponte', () => {
    const r = run([{ id: 'a', start: 'a.s2', slides: [talk('a.s1'), talk('a.s2', [{ do: 'endShow' }])] }], {
      start: 'a.s2',
    });
    const [i] = unreachable(r.issues);
    expect(i?.slideId).toBe('a.s1');
    expect(i?.cause).toBeUndefined();
    expect(i?.message).toBe('slide inalcançável: nenhum caminho a partir das entradas leva a a.s1');
  });

  // correção final (verificador da W17): as saídas `dynamic` que CONTINUAM o jogo não são "termina o jogo"
  it('"Tentar de novo" (`retry`, volta ao checkpoint) como única saída: `jumpsDynamic`, não `endsGame`', () => {
    const r = run([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [button('a.s1/2', [{ do: 'retry' }])] }),
          talk('a.s2'),
          talk('a.s3', [{ do: 'endShow' }]),
        ],
      },
    ]);
    const issues = unreachable(r.issues);
    expect(issues.map((i) => i.slideId)).toEqual(['a.s2', 'a.s3']);
    expect(issues[0]?.cause).toMatchObject({ kind: 'jumpsDynamic', slideId: 'a.s1', run: ['a.s2', 'a.s3'] });
    expect(issues[0]?.cause?.to).toBeUndefined();
    expect(issues[0]?.cause?.exits).toEqual([{ via: 'retry', site: 'object.click', to: 'dynamic' }]);
    expect(issues[0]?.message).toContain(
      'a.s1, o slide antes, só vai para um lugar que o jogo decide na hora (retry em object.click) e não segue para os 2 slides',
    );
    expect(issues[0]?.message).not.toMatch(/termina o jogo/);
  });

  it('"Tentar de novo" + "Voltar ao título" no mesmo slide: `jumpsDynamic` (só o retry na frase)', () => {
    const r = run([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [button('a.s1/2', [{ do: 'retry' }]), button('a.s1/3', [{ do: 'menu', menu: 'title' }])],
          }),
          talk('a.s2', [{ do: 'endShow' }]),
        ],
      },
    ]);
    const [i] = unreachable(r.issues);
    expect(i?.cause?.kind).toBe('jumpsDynamic');
    expect(i?.cause?.exits.map((e) => `${e.via}>${e.to}`).sort()).toEqual(['menu>endShow', 'retry>dynamic']);
    expect(i?.message).toContain('decide na hora (retry em object.click) e não segue para ele');
  });

  it('o que termina o jogo continua `endsGame`: Fim de jogo sem slide, Carregar e o menu Carregar', () => {
    for (const end of [{ do: 'gameOver' }, { do: 'load' }, { do: 'menu', menu: 'load' }] as Action[]) {
      const r = run([
        { id: 'a', slides: [slide('a.s1', { objects: [button('a.s1/2', [end])] }), talk('a.s2', [{ do: 'endShow' }])] },
      ]);
      const [i] = unreachable(r.issues);
      expect(i?.cause?.kind, end.do).toBe('endsGame');
      expect(i?.message, end.do).toMatch(/termina o jogo \((gameOver|load|menu) em object\.click\)/);
    }
  });

  it('"Continuar" de um capítulo (`startChapter` continue): `jumpsAway` para o começo dele E o lugar do save', () => {
    const r = run([
      {
        id: 'a',
        slides: [
          slide('a.s1', { objects: [button('a.s1/2', [{ do: 'startChapter', chapter: 'b', mode: 'continue' }])] }),
          talk('a.s2', [{ do: 'endShow' }]),
        ],
      },
      { id: 'b', slides: [talk('b.s1', [{ do: 'endShow' }])] },
    ]);
    const [i] = unreachable(r.issues);
    expect(i?.slideId).toBe('a.s2');
    expect(i?.cause).toMatchObject({ kind: 'jumpsAway', slideId: 'a.s1', to: ['b.s1'] });
    expect(i?.message).toContain(
      'sempre vai para b.s1 ou para um lugar que o jogo decide na hora (startChapter em object.click) e não segue para ele',
    );
  });

  it('sem inalcançáveis nada muda (o jogo inteiro alcançável)', () => {
    const r = run([{ id: 'a', slides: [talk('a.s1'), talk('a.s2'), talk('a.s3', [{ do: 'endShow' }])] }]);
    expect(unreachable(r.issues)).toEqual([]);
  });
});
