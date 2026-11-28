/**
 * ROTEIRO v0.4, lote A (metade 1): PE17 (redeclaração de instância com outra condição = erro `roteiro.instancia`),
 * PE19 (`camada=` numa redeclaração = aviso `roteiro.camada`), PE21 (`@expr` antes do `@junta` = aviso
 * `roteiro.semEfeito`, sem o respiro) e a nota do PE14 (`aoTerminar` para o próprio capítulo ou para um launcher).
 * Roteiros SINTÉTICOS (cenas, nomes e textos inventados), em memória.
 */
import type { Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, formatDiagnostic, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const ALIASES = ['fundo_a', 'ana_neutra', 'ana_sorriso', 'caio_serio', 'efeito_x'];
const compile = (text: string, config?: ScreenplayConfig): CompileResult =>
  compileScreenplay(miniInput({ 'a.vnr': text }, { aliases: ALIASES, ...(config ? { config } : {}) }));
const lines = (...l: string[]): string => ['@cena a', '@fundo fundo_a', ...l].join('\n');
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const codes = (r: CompileResult, code: string): string[] =>
  r.diagnostics.filter((d) => d.code === code).map((d) => `${d.severity}@${d.at?.line ?? '?'}`);
const ok = (r: CompileResult): void => {
  expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
  expect(formatProblems(r.project, r.sections)).toEqual([]);
};

describe('ROTEIRO v0.4 — lote A', { timeout: 60_000 }, () => {
  it('PE17: redeclarar a MESMA instância com outro "se" é erro roteiro.instancia (antes: valia a última, calada)', () => {
    const r = compile(
      lines(
        '@objeto texto "A" em=50%,50%,7%,5% como=n',
        '> um.',
        '@objeto texto "A" em=30%,70%,7%,5% como=n se flag(x)',
        '@objeto texto "A" em=30%,20%,7%,5% como=n se !flag(x)',
        '> dois.',
      ),
    );
    expect(codes(r, 'roteiro.instancia')).toEqual(['error@5', 'error@6']);
    const msg = errorsOf(r)[0]?.message ?? '';
    expect(msg).toContain('use outro como=');
    expect(msg).toContain('se flag(x)');
  });

  it('PE17/PE19: antes de a identidade aparecer num slide, redeclarar troca o item de verdade (sem erro nem aviso)', () => {
    // a camada nova vale (CAIO fica abaixo de ANA), como na v0.3
    const r = compile(
      lines(
        '@entra ANA expr=neutra em=centro',
        '@entra ANA expr=neutra em=centro camada=insertos',
        '@entra CAIO expr=serio em=direita',
        '> um.',
      ),
    );
    ok(r);
    expect(codes(r, 'roteiro.camada')).toEqual([]);
    const names = (slidesOf(r)[0] as Slide).objects.map((o) => o.name).filter((n) => n === 'ANA' || n === 'CAIO');
    expect(names).toEqual(['CAIO', 'ANA']);
    // duas DIRETIVAS da mesma instância com "se" diferentes antes do slide: o slide só teria a última = erro
    expect(
      codes(
        compile(
          lines(
            '@objeto texto "A" em=30%,70%,7%,5% como=n se flag(x)',
            '@objeto texto "A" em=30%,20%,7%,5% como=n se !flag(x)',
            '> um.',
          ),
        ),
        'roteiro.instancia',
      ),
    ).toEqual(['error@4']);
  });

  it('PE17/PE19: o que vem do @continua não é a 1ª declaração — redeclarar antes do 1º slide da cena vale', () => {
    const r = compileScreenplay(
      miniInput(
        {
          'a.vnr': lines(
            '@entra ANA expr=neutra em=centro',
            '@entra CAIO expr=serio em=direita',
            '@objeto texto "P" em=5%,5%,10%,5% como=pp se flag(a)',
            '> um.',
          ),
          'b.vnr': [
            '@cena b',
            '@continua',
            '@entra ANA em=centro camada=insertos',
            '@objeto texto "P" em=5%,5%,10%,5% como=pp',
            '> dois.',
          ].join('\n'),
        },
        { aliases: ALIASES, config: { capitulos: [{ id: 'cap1', cenas: ['a.vnr', 'b.vnr'] }] } as ScreenplayConfig },
      ),
    );
    ok(r);
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.camada' || d.code === 'roteiro.instancia')).toEqual([]);
    const b = slidesOf(r).at(-1) as Slide;
    const objs = b.objects.filter((o) => ['ANA', 'CAIO', 'pp'].includes(o.name ?? ''));
    expect(objs.map((o) => [o.name, o.visibleWhen ?? null])).toEqual([
      ['CAIO', null],
      ['ANA', null],
      ['pp', null],
    ]);
  });

  it('PE17: o contorno (um como= por variante) compila com visibleWhen em cada objeto', () => {
    const r = compile(
      lines(
        '@objeto texto "A" em=30%,70%,7%,5% como=n1 se flag(x)',
        '@objeto texto "A" em=30%,20%,7%,5% como=n2 se !flag(x)',
        '> um.',
      ),
    );
    ok(r);
    const objs = (slidesOf(r)[0] as Slide).objects.filter((o) => o.name === 'n1' || o.name === 'n2');
    expect(objs.map((o) => [o.name, o.visibleWhen])).toEqual([
      ['n1', 'flag("x")'],
      ['n2', '!flag("x")'],
    ]);
  });

  it('PE17: redeclarar com a MESMA condição (ou sem nenhuma) continua valendo, sem erro', () => {
    ok(
      compile(
        lines(
          '@objeto texto "A" em=50%,50%,7%,5% como=n se flag(x)',
          '> um.',
          '@objeto texto "B" em=30%,70%,7%,5% como=n se flag(x)',
          '@fx efeito_x em=50%,50%',
          '> dois.',
          '@fx efeito_x em=20%,50%',
          '> três.',
        ),
      ),
    );
  });

  it('PE17: num trecho novo (#rotulo palco=limpo) a instância pode ter outra condição', () => {
    const r = compile(
      lines(
        '@objeto imagem efeito_x em=50%,50% como=m se flag(x)',
        '> um.',
        '-> #b',
        '#b palco=limpo',
        '@fundo fundo_a',
        '@objeto imagem efeito_x em=50%,50% como=m',
        '> dois.',
      ),
    );
    ok(r);
    expect(codes(r, 'roteiro.instancia')).toEqual([]);
  });

  it('PE19: camada= numa nova @entra de quem já está no trecho = aviso roteiro.camada; sem camada= ou igual, nada', () => {
    const r = compile(
      lines(
        '@entra ANA expr=neutra em=centro',
        '@entra CAIO expr=serio em=esquerda',
        '> um.',
        '@entra ANA em=centro camada=insertos',
        '> dois.',
      ),
    );
    ok(r);
    expect(codes(r, 'roteiro.camada')).toEqual(['warning@6']);
    expect(r.diagnostics.find((d) => d.code === 'roteiro.camada')?.message).toContain('declare-a na 1ª entrada');
    const quiet = compile(
      lines(
        '@entra ANA expr=neutra em=centro camada=insertos',
        '> um.',
        '@entra ANA em=esquerda camada=insertos',
        '> dois.',
        '@entra ANA em=centro',
        '> três.',
      ),
    );
    ok(quiet);
    expect(codes(quiet, 'roteiro.camada')).toEqual([]);
  });

  const ESCOLHA = (fim: string, last = '@expr ANA sorriso'): string =>
    lines(
      '@entra ANA expr=neutra em=centro',
      '> pergunta.',
      '@escolha',
      '  * Ir. -> #x',
      '  * Ficar. -> #y',
      '#x',
      '> foi.',
      last,
      fim,
      '#y',
      '> ficou.',
      fim,
      '> depois.',
    );

  it('PE21: @expr depois da última caixa do ramo, antes do @junta = aviso roteiro.semEfeito e NENHUM slide', () => {
    const r = compile(ESCOLHA('@junta'));
    ok(r);
    expect(codes(r, 'roteiro.semEfeito')).toEqual(['warning@10']);
    // só as caixas: nenhum respiro (antes da v0.4, um slide sem caixa que esperava o toque)
    expect(slidesOf(r).map((s) => s.line?.runs.map((x) => x.text).join('') ?? '(sem caixa)')).toEqual([
      'pergunta.',
      'foi.',
      'ficou.',
      'depois.',
    ]);
  });

  it('PE21: com @junta manter, ou com algo além da @expr (uma @entra), o comportamento é o de antes', () => {
    const manter = compile(ESCOLHA('@junta manter'));
    ok(manter);
    expect(codes(manter, 'roteiro.semEfeito')).toEqual([]);
    expect(slidesOf(manter)).toHaveLength(4);
    const entra = compile(ESCOLHA('@junta', '@entra CAIO expr=serio em=esquerda'));
    ok(entra);
    expect(codes(entra, 'roteiro.semEfeito')).toEqual([]);
    expect(slidesOf(entra).filter((s) => !s.line)).toHaveLength(1); // o respiro da entrada continua
  });

  it('PE14 (nota): aoTerminar para o próprio capítulo ou para um launcher ganha nota roteiro.aoTerminar', () => {
    const scenes = {
      'um.vnr': '@cena um\n@fundo fundo_a\n> Um.\n',
      'extra.vnr': '@cena extra\n@fundo fundo_a\n> Extra.\n',
    };
    const run = (aoTerminar: string): string[] =>
      compileScreenplay(
        miniInput(scenes, {
          aliases: ['fundo_a'],
          config: {
            capitulos: [
              { id: 'cap1', cenas: ['um.vnr'], aoTerminar },
              { id: 'extras', tipo: 'launcher', cenas: ['extra.vnr'] },
            ],
          },
        }),
      )
        .diagnostics.filter((d) => d.code === 'roteiro.aoTerminar')
        .map((d) => `${d.severity}: ${d.message}`);
    expect(run('cap1')).toEqual([
      'info: capítulo cap1: aoTerminar aponta para o próprio capítulo — o fim recomeça o capítulo (um laço sem saída para o título)',
    ]);
    expect(run('extras')[0]).toMatch(/^info: capítulo cap1: aoTerminar segue para extras, um launcher/);
    expect(run('titulo')).toEqual([]);
  });
});
