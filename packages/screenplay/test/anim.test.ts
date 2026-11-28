/**
 * `anim=` com deslocamento (ROTEIRO.md §9.4, v0.1): um `move` marcado `deslocamento: true`, nas diretivas que PÕEM o
 * objeto (`@entra`, `@fx`, `@objeto`) e sem repetição, é uma CHEGADA (vem de -deslocamento até o lugar do palco
 * estático); no `@sai` é uma PARTIDA que termina escondida; sem a marca (ou com repetição) é a ênfase da v0, intacta.
 * E as animações padrão novas da v0.1.
 * Roteiros mínimos inventados, em memória.
 */
import type { Behavior, Effect, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, formatDiagnostic, type CompileResult } from '../src/index.ts';
import { DEFAULT_ANIMS } from '../src/constants.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra', 'efeito_x'];
const compile = (text: string): CompileResult => compileScreenplay(miniInput({ 'a.vnr': text }, { aliases: ALIASES }));
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const ok = (r: CompileResult): void => {
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
};
/** O efeito (único) de um slide. */
const effectOf = (s: Slide | undefined): Effect => {
  const effs = s?.timeline?.main.flatMap((g) => g.effects) ?? [];
  expect(effs).toHaveLength(1);
  return effs[0] as Effect;
};
const motion = (e: Effect): string | undefined =>
  (e.behaviors.find((b) => b.type === 'animMotion') as Extract<Behavior, { type: 'animMotion' }> | undefined)?.path;
const types = (e: Effect): string[] =>
  e.behaviors.map((b) =>
    b.type === 'set' ? `set:${String(b.to)}@${b.delay}` : b.type === 'animEffect' ? `fade-${b.transition}` : b.type,
  );

describe('anim= com papel: chegada, partida e ênfase (ROTEIRO.md §9.4, v0.1)', () => {
  it('as animações padrão da v0.1 existem (e as da v0 continuam iguais)', () => {
    expect(Object.keys(DEFAULT_ANIMS)).toEqual([
      'surgir',
      'sumir',
      'pulsar',
      'flutuar',
      'piscar',
      'tremular',
      'girar',
      'subir',
      'descer',
      'deslizar-esquerda',
      'deslizar-direita',
    ]);
    const r = compile(
      '@cena a\n@fundo fundo_a\n' +
        ['piscar', 'tremular', 'girar', 'subir', 'descer', 'deslizar-esquerda', 'deslizar-direita']
          .map((a, i) => `@fx efeito_x como=f${i} em=${10 + i * 10}%,50% anim=${a}\n> passo ${i}`)
          .join('\n'),
    );
    ok(r);
    expect(slidesOf(r)).toHaveLength(7);
  });

  it('chegada: @fx … anim=subir vem de baixo até o lugar (entrada, visível desde o início do movimento)', () => {
    const r = compile('@cena a\n@fundo fundo_a\n@fx efeito_x em=50%,50% anim=subir\n> sobe');
    ok(r);
    const e = effectOf(slidesOf(r)[0]);
    expect(e.class).toBe('entr');
    expect(e.fill).toBe('hold');
    // dy = -40 pt num palco de 540 → começa 40 pt ABAIXO (+0,074074) e termina no lugar (0 0)
    expect(motion(e)).toBe('M 0 0.074074 L 0 0');
    expect(types(e)).toEqual(['set:visible@0', 'animMotion']);
  });

  it('chegada no @entra: deslizar-esquerda chega vindo da direita; com esmaecer junto, um só "visível"', () => {
    const r = compileScreenplay(
      miniInput(
        { 'a.vnr': '@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda anim=chega\n> chegou' },
        {
          aliases: ALIASES,
          extra: {
            stage: [
              {
                anim: {
                  chega: [
                    { primitiva: 'fade', de: 0, para: 1, ms: 300 },
                    { primitiva: 'move', dx: -96, ms: 300, deslocamento: true },
                  ],
                },
              },
            ],
          },
        },
      ),
    );
    ok(r);
    const e = effectOf(slidesOf(r)[0]);
    expect(e.class).toBe('entr');
    expect(motion(e)).toBe('M 0.1 0 L 0 0');
    expect(types(e)).toEqual(['set:visible@0', 'fade-in', 'animMotion']);
    const r2 = compile('@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda anim=deslizar-esquerda\n> chegou');
    ok(r2);
    expect(motion(effectOf(slidesOf(r2)[0]))).toBe('M 0.166667 0 L 0 0');
  });

  it('partida: @sai … anim=deslizar-direita parte do lugar, esmaece junto e termina ESCONDIDA', () => {
    const r = compile(
      '@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda\n> está\n@sai ANA anim=deslizar-direita\n> saiu',
    );
    ok(r);
    const e = effectOf(slidesOf(r)[1]);
    expect(e.class).toBe('exit');
    expect(e.fill).toBe('hold');
    expect(motion(e)).toBe('M 0 0 L 0.166667 0');
    expect(types(e)).toEqual(['animMotion', 'fade-out', 'set:hidden@500']);
  });

  it('partida com esmaecer próprio (sumir) não ganha um 2º esmaecer', () => {
    const r = compile(
      '@cena a\n@fundo fundo_a\n@entra ANA expr=neutra em=esquerda\n> está\n@sai ANA anim=sumir\n> saiu',
    );
    ok(r);
    expect(types(effectOf(slidesOf(r)[1]))).toEqual(['fade-out', 'set:hidden@300']);
  });

  it('v0 intacta: um move SEM a marca deslocamento continua ênfase relativa no @fx e no @sai (nada acrescentado)', () => {
    const r = compileScreenplay(
      miniInput(
        {
          'a.vnr': '@cena a\n@fundo fundo_a\n@fx efeito_x como=a em=50%,50% anim=anda\n> um\n@sai a anim=anda\n> dois',
        },
        { aliases: ALIASES, extra: { stage: [{ anim: { anda: [{ primitiva: 'move', dx: 96, ms: 300 }] } }] } },
      ),
    );
    ok(r);
    const [a, b] = slidesOf(r).map(effectOf) as [Effect, Effect];
    for (const e of [a, b]) {
      expect(e.class).toBe('emph');
      expect(motion(e)).toBe('M 0 0 L 0.1 0');
      expect(types(e)).toEqual(['animMotion']);
    }
  });

  it('ênfase: deslocamento com repetição (flutuar) e as ênfases curtas não mudam o lugar nem a visibilidade', () => {
    const r = compile(
      '@cena a\n@fundo fundo_a\n@fx efeito_x como=a em=50%,50% anim=flutuar\n> um\n@fx efeito_x como=b em=20%,50% anim=piscar\n> dois\n@fx efeito_x como=c em=80%,50% anim=tremular\n> três',
    );
    ok(r);
    const [a, b, c] = slidesOf(r).map(effectOf) as [Effect, Effect, Effect];
    expect(a.class).toBe('emph');
    expect(motion(a)).toBe('M 0 0 L 0 -0.022222');
    expect(b.class).toBe('emph');
    expect(types(b)).toEqual(['anim']);
    expect(c.class).toBe('emph');
    expect(types(c)).toEqual(['animRot']);
  });
});
