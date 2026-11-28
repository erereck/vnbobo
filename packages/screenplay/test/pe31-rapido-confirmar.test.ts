/**
 * PE31 (ROTEIRO v0.6, a parte do roteiro): `acao=menu:salvar_rapido` → `save { slot: 'quick' }`,
 * `acao=menu:carregar_rapido` → `load { slot: 'quick' }`; o atributo posicional `confirmar` no `@botao` (só com
 * `menu:titulo`, `menu:capitulos` e `novo_jogo`) → `confirm: true`; com outra ação = aviso `roteiro.botao` (ignorado).
 * Roteiro SINTÉTICO.
 */
import type { Action, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { withConfirm } from '../src/button-actions.ts';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const MENU = [
  '@cena pausa',
  '@fundo fundo_a',
  '@botao "Gravar" em=20%,30%,20%,12% acao=menu:salvar_rapido como=gravar',
  '@botao "Ler" em=50%,30%,20%,12% acao=menu:carregar_rapido como=ler',
  '@botao "Título" confirmar em=80%,30%,20%,12% acao=menu:titulo como=titulo',
  '@botao "Capítulos" em=20%,60%,20%,12% acao=menu:capitulos confirmar como=capitulos',
  '@botao "Novo" confirmar em=50%,60%,20%,12% acao=novo_jogo como=novo',
  '@botao "Voltar" confirmar em=80%,60%,20%,12% acao=voltar como=voltar',
  '@botao "Título sem" em=50%,85%,20%,12% acao=menu:titulo como=titulo_sem',
  '@clique botoes',
].join('\n');
const CONFIG: ScreenplayConfig = {
  capitulos: [
    { id: 'cap1', cenas: ['um.vnr'] },
    { id: 'extras', tipo: 'launcher', cenas: ['pausa.vnr'] },
  ],
};
const compile = (menu = MENU): CompileResult =>
  compileScreenplay(
    miniInput(
      { 'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n', 'pausa.vnr': menu },
      { aliases: ['fundo_a'], config: CONFIG },
    ),
  );
const clickOf = (r: CompileResult, name: string): Action[] => {
  for (const s of r.sections.flatMap((x) => x.slides) as Slide[]) {
    const o = s.objects.find((x) => x.name === name);
    if (o?.on?.click) return o.on.click as Action[];
  }
  throw new Error(`botão ${name}`);
};

describe('PE31 — gravação rápida e confirmar no roteiro', () => {
  it('salvar_rapido/carregar_rapido → save/load quick; confirmar → confirm: true; 0 erro de formato', () => {
    const r = compile();
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(clickOf(r, 'gravar')).toEqual([{ do: 'save', slot: 'quick' }]);
    expect(clickOf(r, 'ler')).toEqual([{ do: 'load', slot: 'quick' }]);
    expect(clickOf(r, 'titulo')).toEqual([{ do: 'menu', menu: 'title', confirm: true }]);
    expect(clickOf(r, 'capitulos')).toEqual([{ do: 'menu', menu: 'chapters', confirm: true }]);
    expect(clickOf(r, 'novo')).toEqual([{ do: 'newGame', confirm: true }]);
    expect(clickOf(r, 'titulo_sem')).toEqual([{ do: 'menu', menu: 'title' }]);
  });

  it('confirmar com outra ação: aviso roteiro.botao (uma vez, na linha) e a ação sem confirm', () => {
    const r = compile();
    expect(clickOf(r, 'voltar')).toEqual([{ do: 'lastViewed' }]);
    const w = r.diagnostics.filter((d) => d.code === 'roteiro.botao');
    expect(w.map((d) => `${d.severity}:${d.at?.line}`)).toEqual(['warning:8']);
    expect(w[0]?.message).toContain('confirmar sem efeito');
  });

  it('menu desconhecido continua erro (e lista os rápidos)', () => {
    const r = compile('@cena pausa\n@fundo fundo_a\n@botao "X" em=50%,50% acao=menu:rapido como=x\n@clique botoes\n');
    expect(errorsOf(r).map((d) => d.code)).toEqual(['roteiro.botao']);
    expect(errorsOf(r)[0]?.message).toContain('salvar_rapido');
  });

  it('withConfirm só nas saídas que perdem o não salvo', () => {
    expect(withConfirm([{ do: 'menu', menu: 'save' }])).toBeNull();
    expect(withConfirm([{ do: 'newGame' }])).toEqual([{ do: 'newGame', confirm: true }]);
    expect(withConfirm([])).toBeNull();
  });
});
