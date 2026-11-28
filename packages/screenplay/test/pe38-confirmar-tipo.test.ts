/**
 * PE38 (ROTEIRO v0.7): `confirmar=novo_jogo|titulo|capitulos` em QUALQUER `@botao` → `Interactions.confirm`
 * (`'newGame'|'title'|'chapters'`): a pergunta nativa vem no toque, antes de qualquer ação do clique — para o botão
 * que começa o jogo por OUTRA cena (um aviso que termina em `novo_jogo`). Com `confirmar=` a ação fica sem o seu
 * `confirm`. Valor desconhecido = erro `roteiro.botao` com o "quis dizer"; posicional e `=` juntos = aviso, vale o `=`.
 * Roteiro SINTÉTICO.
 */
import type { Action, Interactions, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { parseConfirmKind } from '../src/button-actions.ts';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const CONFIG: ScreenplayConfig = {
  titulo: 'menu',
  capitulos: [
    { id: 'cap1', cenas: ['um.vnr'] },
    { id: 'telas', tipo: 'launcher', cenas: ['menu.vnr', 'aviso.vnr'] },
  ],
} as ScreenplayConfig;
const AVISO = [
  '@cena aviso',
  '@fundo fundo_a',
  '#inicio',
  '@objeto texto "Este jogo tem cenas fortes." em=10%,10%,80%,20% como=nota',
  '@botao "Começar" em=40%,70%,20%,12% acao=novo_jogo como=comecar',
  '@clique botoes',
].join('\n');
const menu = (botoes: string[]): string => ['@cena menu', '@fundo fundo_a', ...botoes, '@clique botoes'].join('\n');
const compile = (botoes: string[]): CompileResult =>
  compileScreenplay(
    miniInput(
      { 'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n', 'menu.vnr': menu(botoes), 'aviso.vnr': AVISO },
      { aliases: ['fundo_a'], config: CONFIG },
    ),
  );
const onOf = (r: CompileResult, name: string): Interactions => {
  for (const s of r.sections.flatMap((x) => x.slides) as Slide[]) {
    const o = s.objects.find((x) => x.name === name);
    if (o?.on) return o.on;
  }
  throw new Error(`botão ${name}`);
};
const botaoDiags = (r: CompileResult): string[] =>
  r.diagnostics.filter((d) => d.code === 'roteiro.botao').map((d) => `${d.severity}: ${d.message}`);

describe('PE38 — confirmar=<tipo> em qualquer @botao', () => {
  it('repro: ir:aviso#inicio confirmar=novo_jogo → on.confirm newGame, 0 aviso roteiro.botao, 0 erro de formato', () => {
    const r = compile([
      '@botao "Novo" em=40%,40%,20%,12% acao=ir:aviso#inicio confirmar=novo_jogo como=novo se hasSave()',
    ]);
    expect(errorsOf(r)).toEqual([]);
    expect(botaoDiags(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const on = onOf(r, 'novo');
    expect(on.confirm).toBe('newGame');
    expect((on.click as Action[]).some((a) => 'confirm' in a)).toBe(false);
    expect((on.click as Action[]).at(-1)?.do).toBe('goto');
    // o botão do aviso continua sem pergunta (a pergunta veio no toque do título)
    expect(onOf(r, 'comecar')).toEqual({ click: [{ do: 'newGame' }] });
  });

  it('titulo e capitulos; com a ação que já confirmava, a pergunta vai para o objeto (uma só)', () => {
    const r = compile([
      '@botao "T" em=10%,40%,20%,12% acao=menu:titulo confirmar=titulo como=t',
      '@botao "C" em=40%,40%,20%,12% acao=menu:capitulos confirmar=capitulos como=c',
      '@botao "N" em=70%,40%,20%,12% acao=novo_jogo confirmar=novo_jogo como=n',
    ]);
    expect(errorsOf(r)).toEqual([]);
    expect(botaoDiags(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(onOf(r, 't')).toEqual({ click: [{ do: 'menu', menu: 'title' }], confirm: 'title' });
    expect(onOf(r, 'c')).toEqual({ click: [{ do: 'menu', menu: 'chapters' }], confirm: 'chapters' });
    expect(onOf(r, 'n')).toEqual({ click: [{ do: 'newGame' }], confirm: 'newGame' });
  });

  it('valor desconhecido = erro roteiro.botao com o quis-dizer; posicional e = juntos = aviso, vale o =', () => {
    const bad = compile(['@botao "N" em=40%,40%,20%,12% acao=ir:aviso#inicio confirmar=novojogo como=n']);
    const errs = errorsOf(bad).filter((d) => d.code === 'roteiro.botao');
    expect(errs).toHaveLength(1);
    expect(errs[0]?.message).toContain('quis dizer novo_jogo?');
    expect(errs[0]?.at?.line).toBe(3);
    expect(errorsOf(compile(['@botao "N" em=40%,40%,20%,12% acao=voltar confirmar=toString como=n']))).toHaveLength(1);

    const both = compile(['@botao "N" confirmar em=40%,40%,20%,12% acao=novo_jogo confirmar=titulo como=n']);
    expect(errorsOf(both)).toEqual([]);
    expect(botaoDiags(both)).toEqual([
      'warning: "confirmar" e "confirmar=titulo" juntos: vale o confirmar=titulo (uma pergunta só)',
    ]);
    expect(onOf(both, 'n')).toEqual({ click: [{ do: 'newGame' }], confirm: 'title' });
  });

  it('o confirmar posicional da v0.6 continua igual (sem on.confirm)', () => {
    const r = compile(['@botao "N" confirmar em=40%,40%,20%,12% acao=novo_jogo como=n']);
    expect(onOf(r, 'n')).toEqual({ click: [{ do: 'newGame', confirm: true }] });
    expect(parseConfirmKind('capitulos')).toBe('chapters');
    expect(parseConfirmKind('constructor')).toBeNull();
  });
});
