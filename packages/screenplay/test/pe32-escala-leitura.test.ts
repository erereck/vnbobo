/**
 * PE32 (ROTEIRO v0.6): `palco*.json > estilos.<nome>.escalaLeitura: true` → `TextBody.readingScale` nos `@objeto texto`
 * desse estilo (o render aumenta a letra com o tamanho do texto do jogador e reajusta na caixa). Só nos `@objeto
 * texto`: o `@botao` é interface. Sem a chave, os mesmos bytes. Roteiro SINTÉTICO.
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type StageConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENE =
  '@cena um\n@fundo fundo_a\n@objeto texto "Página do caderno" em=50%,50%,30%,10% estilo=caderno como=caderno\n@objeto texto "Aviso no quadro" em=50%,20%,30%,10% estilo=quadro como=quadro\n@botao "Seguir" em=50%,80%,20%,10% acao=ir:#fim estilo=caderno como=seguir\n@clique\n#fim\n@objeto texto "Outra página" em=50%,50%,30%,10% estilo=caderno como=caderno2\n> Fim.\n';

const stage = (escala: boolean): StageConfig => ({
  estilos: {
    caderno: { fonte: 'Arimo', tamanho: 20, cor: '#2B2B2B', ...(escala ? { escalaLeitura: true } : {}) },
    quadro: { fonte: 'Arimo', tamanho: 20, cor: '#FFFFFF' },
  },
});
const compile = (escala: boolean): CompileResult =>
  compileScreenplay(miniInput({ 'um.vnr': SCENE }, { aliases: ['fundo_a'], extra: { stage: [stage(escala)] } }));
const objects = (r: CompileResult): SceneObject[] =>
  (r.sections.flatMap((s) => s.slides) as Slide[]).flatMap((s) => s.objects);
const scaled = (r: CompileResult): string[] =>
  objects(r)
    .filter((o) => (o as { text?: { readingScale?: boolean } }).text?.readingScale === true)
    .map((o) => o.name);

describe('PE32 — escalaLeitura no estilo do palco', () => {
  it('readingScale só nos @objeto texto do estilo (não no botão nem no outro estilo); formato válido', () => {
    const r = compile(true);
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(scaled(r).sort()).toEqual(['caderno', 'caderno2']);
  });

  it('sem a chave: nenhum readingScale e os mesmos bytes do estilo sem ela', () => {
    const a = compile(false);
    expect(scaled(a)).toEqual([]);
    const b = compileScreenplay(
      miniInput(
        { 'um.vnr': SCENE },
        {
          aliases: ['fundo_a'],
          extra: {
            stage: [
              {
                estilos: {
                  ...stage(false).estilos,
                  caderno: { ...stage(false).estilos!['caderno'], escalaLeitura: false },
                },
              },
            ],
          },
        },
      ),
    );
    expect(JSON.stringify(b.sections)).toBe(JSON.stringify(a.sections));
  });
});
