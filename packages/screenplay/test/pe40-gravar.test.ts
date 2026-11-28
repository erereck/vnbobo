/**
 * PE40 (ROTEIRO v0.7): `roteiro.json > capitulos[].gravar` (`true`/`false`) → `Chapter.saveable`. Sem a chave: nada
 * no projeto (os mesmos bytes; vale a regra do formato, `isChapterSaveable` — um `launcher` num jogo com título
 * desenhado não grava). Não booleano = aviso `roteiro.chave` com o caminho e nada no projeto. Roteiro SINTÉTICO.
 */
import { isChapterSaveable, serializeDocument, sha256Hex } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

type Ch = NonNullable<ScreenplayConfig['capitulos']>[number];
const compile = (story: Partial<Ch>, menu: Partial<Ch>): CompileResult =>
  compileScreenplay(
    miniInput(
      {
        'a.vnr': '@cena a\n@fundo fundo_a\n> A começa.\n',
        'm.vnr':
          '@cena m\n@fundo fundo_a\n#lista\n@botao "Voltar" em=40%,40%,20%,12% acao=menu:titulo\n@clique botoes\n',
      },
      {
        aliases: ['fundo_a'],
        config: {
          titulo: 'm',
          capitulos: [
            { id: 'a', cenas: ['a.vnr'], ...story },
            { id: 'm', tipo: 'launcher', cenas: ['m.vnr'], ...menu },
          ],
        } as ScreenplayConfig,
      },
    ),
  );
const chapter = (r: CompileResult, id: string) => r.project.chapters.find((c) => c.id === id);
const bytes = (r: CompileResult): string[] => [
  sha256Hex(serializeDocument(r.project as never)),
  ...r.sections.map((s) => sha256Hex(serializeDocument(s as never))),
];

describe('PE40 — capitulos[].gravar', () => {
  it('gravar false/true → Chapter.saveable; 0 erro de formato; a regra do formato lê o campo', () => {
    const r = compile({ gravar: true } as Partial<Ch>, { gravar: false } as Partial<Ch>);
    expect(errorsOf(r)).toEqual([]);
    expect(r.diagnostics.filter((d) => d.code === 'roteiro.chave')).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(chapter(r, 'a')?.saveable).toBe(true);
    expect(chapter(r, 'm')?.saveable).toBe(false);
    expect(isChapterSaveable(r.project, chapter(r, 'm'))).toBe(false);
    const on = compile({}, { gravar: true } as Partial<Ch>);
    expect(isChapterSaveable(on.project, chapter(on, 'm'))).toBe(true);
  });

  it('sem a chave: os mesmos bytes, e o launcher do jogo com título desenhado não grava pela regra padrão', () => {
    const r = compile({}, {});
    expect(chapter(r, 'm')).not.toHaveProperty('saveable');
    expect(chapter(r, 'a')).not.toHaveProperty('saveable');
    expect(isChapterSaveable(r.project, chapter(r, 'm'))).toBe(false);
    expect(isChapterSaveable(r.project, chapter(r, 'a'))).toBe(true);
    expect(bytes(compile({ gravar: null } as unknown as Partial<Ch>, {}))).toEqual(bytes(r));
  });

  it('não booleano = aviso roteiro.chave com o caminho; nada no projeto', () => {
    const r = compile({}, { gravar: 'nao' } as unknown as Partial<Ch>);
    expect(errorsOf(r)).toEqual([]);
    const w = r.diagnostics.filter((d) => d.code === 'roteiro.chave');
    expect(w).toHaveLength(1);
    expect(w[0]?.severity).toBe('warning');
    expect(w[0]?.message).toContain('capitulos.m.gravar: precisa ser true ou false');
    expect(chapter(r, 'm')).not.toHaveProperty('saveable');
    expect(bytes(r)).toEqual(bytes(compile({}, {})));
  });
});
