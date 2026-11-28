/**
 * PE30 (ROTEIRO v0.6): o ALCANCE da revisita no botão — `acao=revisitar:<cena>:cena` → `until: 'section'`,
 * `:capitulo` → `until: 'chapter'`; `revisitar:<cena>` sozinho: igual a antes (sem `until`). Na granularidade
 * `capitulo` a cena não é uma seção: `:cena` vira `'chapter'` com o aviso `roteiro.revisita`. Alcance desconhecido =
 * erro `roteiro.botao`. Roteiro SINTÉTICO.
 */
import type { Action, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { parseRevisit } from '../src/button-actions.ts';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const scenes = (third = 'revisitar:dois:capitulo'): Record<string, string> => ({
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n',
  'dois.vnr': '@cena dois\n@fundo fundo_a\n> Dois começa.\n',
  'tres.vnr': '@cena tres\n@fundo fundo_a\n> Tres começa.\n',
  'menu.vnr': [
    '@cena menu',
    '@fundo fundo_a',
    '@botao "A" em=20%,40%,20%,12% acao=revisitar:dois como=a',
    '@botao "B" em=50%,40%,20%,12% acao=revisitar:dois:cena como=b',
    `@botao "C" em=80%,40%,20%,12% acao=${third} como=c`,
    '@clique botoes',
  ].join('\n'),
});
const config = (top: Partial<ScreenplayConfig> = {}): ScreenplayConfig => ({
  capitulos: [
    { id: 'cap1', cenas: ['um.vnr', 'dois.vnr', 'tres.vnr'] },
    { id: 'extras', tipo: 'launcher', cenas: ['menu.vnr'] },
  ],
  ...top,
});
const compile = (top: Partial<ScreenplayConfig> = {}, third?: string): CompileResult =>
  compileScreenplay(miniInput(scenes(third), { aliases: ['fundo_a'], config: config(top) }));
const clickOf = (r: CompileResult, name: string): Action[] => {
  for (const s of r.sections.flatMap((x) => x.slides) as Slide[]) {
    const o = s.objects.find((x) => x.name === name);
    if (o?.on?.click) return o.on.click as Action[];
  }
  throw new Error(`botão ${name}`);
};
const firstOf = (r: CompileResult, text: string): string =>
  r.sections.flatMap((s) => s.slides).find((s) => s.line?.runs.map((x) => x.text).join('') === text)?.id ?? '?';

describe('PE30 — revisitar com alcance', () => {
  it('sem alcance (como antes), :cena → section, :capitulo → chapter; 0 erro', () => {
    const r = compile();
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const at = firstOf(r, 'Dois começa.');
    const base = { do: 'startChapter', chapter: 'cap1', mode: 'replay', at };
    expect(clickOf(r, 'a')).toEqual([base]);
    expect(clickOf(r, 'b')).toEqual([{ ...base, until: 'section' }]);
    expect(clickOf(r, 'c')).toEqual([{ ...base, until: 'chapter' }]);
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.revisita')).toEqual([]);
  });

  it('granularidade capitulo: :cena vira chapter com aviso roteiro.revisita (uma vez)', () => {
    const r = compile({ granularidade: 'capitulo' });
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect((clickOf(r, 'b')[0] as { until?: string }).until).toBe('chapter');
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.revisita').map((d) => d.at?.line)).toEqual([4]);
  });

  it('alcance desconhecido = erro roteiro.botao; cena desconhecida = o erro de antes', () => {
    const r = compile({}, 'revisitar:dois:sempre');
    expect(errorsOf(r).map((d) => d.code)).toEqual(['roteiro.botao']);
    expect(errorsOf(r)[0]?.message).toContain('alcance desconhecido');
    const s = compile({}, 'revisitar:nada:cena');
    expect(errorsOf(s).map((d) => d.message)).toEqual(['acao=revisitar:nada: cena desconhecida']);
  });

  it('parseRevisit', () => {
    expect(parseRevisit('revisitar:um')).toEqual({ scene: 'um' });
    expect(parseRevisit('revisitar:um:cena')).toEqual({ scene: 'um', until: 'cena' });
    expect(parseRevisit('ir:um')).toBeNull();
  });
});
