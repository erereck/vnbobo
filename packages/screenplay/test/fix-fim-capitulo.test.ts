/**
 * F8 — fechamento (plantão, 28/10/2026), pedido da aceitação: o FIM de um capítulo de história emite `completeChapter`
 * antes de sair (o `unlockWhen: completed("…")` do capítulo seguinte abre num projeto gerado — antes, só por patch do
 * editor). Um `launcher` não conclui nada. Roteiros SINTÉTICOS (cenas inventadas).
 */
import type { Action, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const UM = `@cena um
@fundo fundo_a
> Primeira fala inventada.
> Segunda fala inventada.
`;
const DOIS = `@cena dois
@fundo fundo_a
> Fala do outro capítulo.
`;
const EXTRA = `@cena extra
@fundo fundo_a
> Fala do extra.
`;

const config: ScreenplayConfig = {
  capitulos: [
    { id: 'capa', cenas: ['um.vnr'] },
    { id: 'capb', cenas: ['dois.vnr'], unlockWhen: 'completed("capa")' },
    { id: 'extras', tipo: 'launcher', cenas: ['extra.vnr'] },
  ],
};

const compile = (): CompileResult =>
  compileScreenplay(
    miniInput({ 'um.vnr': UM, 'dois.vnr': DOIS, 'extra.vnr': EXTRA }, { aliases: ['fundo_a'], config }),
  );

const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const textOf = (s: Slide | undefined): string => s?.line?.runs.map((x) => x.text).join('') ?? '';
const tapOf = (r: CompileResult, text: string): readonly Action[] =>
  slidesOf(r).find((s) => textOf(s) === text)?.advance.tapActions ?? [{ do: 'next' }];

describe('F8 fechamento — fim de capítulo do roteiro conclui o capítulo', () => {
  it('a última fala de um capítulo story conclui o capítulo; a do meio e a do launcher não', () => {
    const r = compile();
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(tapOf(r, 'Segunda fala inventada.').map((a) => a.do)).toEqual(['completeChapter', 'next']);
    expect(tapOf(r, 'Fala do outro capítulo.').map((a) => a.do)).toEqual(['completeChapter', 'next']);
    expect(tapOf(r, 'Primeira fala inventada.').some((a) => a.do === 'completeChapter')).toBe(false);
    expect(tapOf(r, 'Fala do extra.').some((a) => a.do === 'completeChapter')).toBe(false);
    // o capítulo concluído é o do slide (a ação sem `chapter` = o capítulo atual)
    const done = tapOf(r, 'Segunda fala inventada.')[0] as { do: string; chapter?: string };
    expect(done.chapter).toBeUndefined();
  });
});
