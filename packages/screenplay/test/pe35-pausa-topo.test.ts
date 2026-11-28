/**
 * PE35 (ROTEIRO v0.6): `roteiro.json > pausa` no TOPO → a pausa desenhada padrão dos capítulos `story` sem pausa
 * própria (`"pausa": null` no capítulo = a nativa; `launcher` não herda). Com a integridade do formato aceitando a pausa
 * de um `launcher` comum, o Verificar não avisa mais "está em outro capítulo". Roteiro SINTÉTICO.
 */
import { checkProjectIntegrity } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENES: Record<string, string> = {
  'a.vnr': '@cena a\n@fundo fundo_a\n> A.\n',
  'b.vnr': '@cena b\n@fundo fundo_a\n> B.\n',
  'c.vnr': '@cena c\n@fundo fundo_a\n> C.\n',
  'pausa.vnr':
    '@cena pausa\n@fundo fundo_a\n@botao "Continuar" em=50%,40%,30%,12% acao=retomar como=retomar\n@botao "Voltar" em=50%,60%,30%,12% acao=voltar como=voltar\n@clique botoes\n',
};
type Chap = NonNullable<ScreenplayConfig['capitulos']>[number];
const config = (
  top: Partial<ScreenplayConfig>,
  own: Partial<Record<'a' | 'b' | 'c', Partial<Chap>>> = {},
): ScreenplayConfig =>
  ({
    ...top,
    capitulos: [
      { id: 'c1', cenas: ['a.vnr'], ...own.a },
      { id: 'c2', cenas: ['b.vnr'], ...own.b },
      { id: 'c3', cenas: ['c.vnr'], ...own.c },
      { id: 'telas', tipo: 'launcher', cenas: ['pausa.vnr'] },
    ],
  }) as ScreenplayConfig;
const compile = (
  top: Partial<ScreenplayConfig>,
  own: Partial<Record<'a' | 'b' | 'c', Partial<Chap>>> = {},
): CompileResult => compileScreenplay(miniInput(SCENES, { aliases: ['fundo_a'], config: config(top, own) }));
const pauses = (r: CompileResult): Record<string, string | undefined> =>
  Object.fromEntries(r.project.chapters.map((c) => [c.id, c.pauseSlide]));
/**
 * O aviso "slide de pausa … está em outro capítulo" é da INTEGRIDADE do formato (o `verifyProject` não o repete,
 * `verify/src/vn.ts`): por isso as duas fontes — a integridade (onde o aviso mora) e o Verificar (nada a mais).
 */
const pauseIssues = (r: CompileResult): string[] => [
  ...checkProjectIntegrity(r.project, r.sections)
    .filter((i) => /slide de pausa/.test(i.message))
    .map((i) => i.message),
  ...verifyProject(r.project, r.sections)
    .issues.filter((i) => /slide de pausa/.test(i.message))
    .map((i) => i.message),
];

describe('PE35 — uma pausa desenhada para vários capítulos', () => {
  it('pausa no topo → os 3 story com o mesmo pauseSlide, o launcher sem; 0 aviso de pausa no Verificar', () => {
    const r = compile({ pausa: 'pausa' });
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const first = r.sections.find((s) => s.chapter === 'telas')?.slides[0]?.id;
    expect(pauses(r)).toEqual({ c1: first, c2: first, c3: first, telas: undefined });
    expect(pauseIssues(r)).toEqual([]);
    // o aviso de voltar na pausa vale também para a pausa do topo (PE28)
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.voltarNaPausa').map((d) => d.at?.line)).toEqual([4]);
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.chave')).toEqual([]);
  });

  it('contraprova: pausa no topo = cena de um story → a integridade avisa "outro capítulo" nos outros dois', () => {
    const r = compile({ pausa: 'b' });
    expect(errorsOf(r)).toEqual([]);
    const issues = pauseIssues(r);
    expect(issues).toHaveLength(2);
    expect(issues.every((m) => /está em outro capítulo/.test(m))).toBe(true);
  });

  it('pausa própria vence; "pausa": null = a nativa', () => {
    const r = compile({ pausa: 'pausa' }, { b: { pausa: null }, c: { pausa: 'c' } });
    const first = r.sections.find((s) => s.chapter === 'telas')?.slides[0]?.id;
    const cFirst = r.sections.find((s) => s.chapter === 'c3')?.slides[0]?.id;
    expect(pauses(r)).toEqual({ c1: first, c2: undefined, c3: cFirst, telas: undefined });
  });

  it('cena desconhecida no topo: um aviso roteiro.pausa, nenhum erro, pausa nativa', () => {
    const r = compile({ pausa: 'sumiu' });
    expect(errorsOf(r)).toEqual([]);
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.pausa').map((d) => d.severity)).toEqual(['warning']);
    expect(Object.values(pauses(r)).every((p) => p === undefined)).toBe(true);
    const bad = compile({ pausa: 7 as unknown as string });
    expect(bad.diagnostics.filter((d) => d.code === 'roteiro.pausa')).toHaveLength(1);
  });

  it('sem a chave no topo: como antes (os mesmos bytes)', () => {
    const r = compile({});
    expect(Object.values(pauses(r)).every((p) => p === undefined)).toBe(true);
    const own = compile({}, { a: { pausa: 'pausa' } });
    expect(pauses(own)['c1']).toBeDefined();
    expect(pauses(own)['c2']).toBeUndefined();
  });
});
