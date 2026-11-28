/**
 * PE26 (ROTEIRO v0.6): `@clique botoes` — o passo sem caixa de uma tela desenhada só sai pelos `@botao` (sem "tocar em
 * qualquer lugar", que avançaria em silêncio: `flow.tapAnywhereMenu` do Verificar). `@clique` sozinho: igual a antes,
 * com os MESMOS IDs. Sem nenhum `@botao` com ação no passo = aviso `roteiro.semSaida`. Roteiros SINTÉTICOS.
 */
import type { Slide } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const page = (clique: string, botoes = true): string =>
  [
    '@cena tela',
    '@fundo fundo_a',
    '> antes',
    '@objeto texto "Escolha um caminho" em=10%,10%,80%,20% como=aviso',
    ...(botoes
      ? [
          '@botao "Ir" em=30%,60%,30%,12% acao=ir:#fim como=ir',
          '@botao "Outro" em=70%,60%,30%,12% acao=ir:#outro como=outro',
        ]
      : []),
    clique,
    '#fim',
    '> depois',
    '#outro',
    '> outro',
  ].join('\n') + '\n';
const compile = (text: string): CompileResult =>
  compileScreenplay(miniInput({ 'tela.vnr': text }, { aliases: ['fundo_a'] }));
const stepOf = (r: CompileResult): Slide => r.sections.flatMap((s) => s.slides).find((s) => !s.line) as Slide;
/** `flow.tapAnywhereMenu` NA página (os botões seguem no palco das falas seguintes, que não são do pedido). */
const tapAnywhereMenu = (r: CompileResult): number =>
  verifyProject(r.project, r.sections).issues.filter(
    (i) => i.code === 'flow.tapAnywhereMenu' && i.slideId === stepOf(r).id,
  ).length;
const semSaida = (r: CompileResult): string[] =>
  r.diagnostics.filter((d) => d.code === 'roteiro.semSaida').map((d) => `${d.severity}:${d.at?.line ?? '?'}`);

describe('PE26 — @clique botoes', () => {
  it('@clique: toque em qualquer lugar (como antes) e o Verificar acusa', () => {
    const r = compile(page('@clique'));
    expect(errorsOf(r)).toEqual([]);
    expect(stepOf(r).advance).toEqual({ onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] });
    expect(tapAnywhereMenu(r)).toBeGreaterThanOrEqual(1);
  });

  it('@clique botoes: advance { onClick: false }, 0 flow.tapAnywhereMenu, mesmos IDs do @clique', () => {
    const before = compile(page('@clique'));
    const r = compile(page('@clique botoes'));
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(stepOf(r).advance).toEqual({ onClick: false });
    expect(tapAnywhereMenu(r)).toBe(0);
    expect(semSaida(r)).toEqual([]);
    const ids = (x: CompileResult): string[] => x.sections.flatMap((s) => s.slides.map((sl) => sl.id));
    expect(ids(r)).toEqual(ids(before));
  });

  it('sem @botao com ação no passo: aviso roteiro.semSaida (arquivo:linha)', () => {
    const r = compile(page('@clique botoes', false));
    expect(semSaida(r)).toEqual(['warning:5']);
    expect(stepOf(r).advance).toEqual({ onClick: false });
  });

  it('argumento desconhecido: aviso roteiro.clique, o passo como @clique', () => {
    const r = compile(page('@clique botao'));
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.clique').map((d) => d.severity)).toEqual(['warning']);
    expect(stepOf(r).advance).toEqual({ onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] });
  });
});
