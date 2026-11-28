/**
 * PE28 (ROTEIRO v0.6): `acao=retomar` → `resume` (fecha a pausa desenhada e volta ao MESMO slide do jogo). `acao=voltar`
 * num `@botao` de uma cena usada como `pausa` = aviso `roteiro.voltarNaPausa` (na pausa, `lastViewed` volta um slide do
 * jogo). Roteiro SINTÉTICO.
 */
import type { Action, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENES: Record<string, string> = {
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n> Um termina.\n',
  'pausa.vnr':
    '@cena pausa\n@fundo fundo_a\n@botao "Voltar ao jogo" em=30%,40%,30%,12% acao=retomar como=retomar\n@botao "Voltar" em=70%,40%,30%,12% acao=voltar como=voltar\n@clique botoes\n',
  'galeria.vnr':
    '@cena galeria\n@fundo fundo_a\n@botao "Voltar" em=50%,40%,30%,12% acao=voltar como=voltar_g\n@clique botoes\n',
};
const config = (pausa?: string): ScreenplayConfig => ({
  capitulos: [
    { id: 'cap1', cenas: ['um.vnr'], ...(pausa ? { pausa } : {}) },
    { id: 'extras', tipo: 'launcher', cenas: ['pausa.vnr', 'galeria.vnr'] },
  ],
});
const compile = (pausa?: string): CompileResult =>
  compileScreenplay(miniInput(SCENES, { aliases: ['fundo_a'], config: config(pausa) }));
const clickOf = (r: CompileResult, name: string): Action[] => {
  for (const s of r.sections.flatMap((x) => x.slides) as Slide[]) {
    const o = s.objects.find((x) => x.name === name);
    if (o?.on?.click) return o.on.click as Action[];
  }
  throw new Error(`botão ${name}`);
};
const warned = (r: CompileResult): string[] =>
  r.diagnostics.filter((d) => d.code === 'roteiro.voltarNaPausa').map((d) => `${d.at?.file}:${d.at?.line}`);

describe('PE28 — acao=retomar e o aviso de voltar na pausa', () => {
  it('retomar → [resume]; voltar na cena de pausa = um aviso (arquivo:linha); 0 erro', () => {
    const r = compile('pausa');
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(clickOf(r, 'retomar')).toEqual([{ do: 'resume' }]);
    expect(clickOf(r, 'voltar')).toEqual([{ do: 'lastViewed' }]);
    expect(warned(r)).toEqual(['pausa.vnr:4']);
    expect(r.project.chapters.find((c) => c.id === 'cap1')?.pauseSlide).toBeDefined();
  });

  it('a mesma cena sem ser pausa (e a galeria): sem aviso', () => {
    expect(warned(compile())).toEqual([]);
  });
});
