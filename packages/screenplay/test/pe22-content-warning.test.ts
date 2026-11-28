/**
 * PE22 (ROTEIRO v0.5): `capitulos[].contentWarning` → `Chapter.contentWarning` (o aviso de conteúdo da F8.15, que
 * antes nunca chegava a um jogo feito pelo roteiro) e o aviso `roteiro.chave` de chave DESCONHECIDA no `roteiro.json`
 * (topo, `projeto`, `arquivos`, cada capítulo), com o caminho e o "quis dizer". Roteiro SINTÉTICO (conteúdo inventado).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_CONTENT_WARNING,
  CONFIG_UNKNOWN_KEY,
  checkConfigKeys,
  compileScreenplay,
  NO_F8_FEATURES,
  type CompileInput,
  type CompileResult,
  type ScreenplayConfig,
  type ScreenplayDiagnostic,
} from '../src/index.ts';
import { suggestKey } from '../src/config-keys.ts';
import { compileConformidade, errorsOf, formatProblems, miniInput } from './support.ts';

const SCENES: Record<string, string> = {
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n> Um termina.\n',
  'dois.vnr': '@cena dois\n@fundo fundo_a\n> Dois começa.\n> Dois termina.\n',
  'extra.vnr': '@cena extra\n@fundo fundo_a\n> Extra inventado.\n',
};
const AVISO = 'Este capítulo tem trovões inventados.';

type Chap = NonNullable<ScreenplayConfig['capitulos']>[number];
const config = (chapters: readonly Record<string, unknown>[], top: Record<string, unknown> = {}): ScreenplayConfig =>
  ({ capitulos: chapters, ...top }) as unknown as ScreenplayConfig;
const two = (c2: Record<string, unknown> = {}): Record<string, unknown>[] => [
  { id: 'c1', titulo: 'Um', cenas: ['um.vnr'] },
  { id: 'c2', titulo: 'Dois', cenas: ['dois.vnr'], ...c2 },
];
const compile = (c: ScreenplayConfig, extra: Partial<CompileInput> = {}): CompileResult =>
  compileScreenplay(miniInput(SCENES, { aliases: ['fundo_a'], config: c, extra }));
const of = (r: { diagnostics: readonly ScreenplayDiagnostic[] }, code: string): string[] =>
  r.diagnostics.filter((d) => d.code === code).map((d) => `${d.severity}: ${d.message}`);
const keysOf = (raw: unknown): string[] => {
  const out: ScreenplayDiagnostic[] = [];
  checkConfigKeys(raw, (d) => out.push(d));
  return out.map((d) => d.message);
};

describe('PE22 — aviso de conteúdo e chaves desconhecidas no roteiro.json', { timeout: 60_000 }, () => {
  it('2 capítulos, um com contentWarning: o campo só nele, projeto válido, 0 aviso; os IDs não mudam', () => {
    const r = compile(config(two({ contentWarning: `  ${AVISO} ` })));
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(r.project.chapters.map((c) => [c.id, c.contentWarning ?? null])).toEqual([
      ['c1', null],
      ['c2', AVISO],
    ]);
    expect(r.diagnostics.filter((d) => d.severity !== 'info' && d.code !== 'dados.cenaFora')).toEqual([]);
    // sem a chave: o mesmo projeto, salvo o campo (IDs, seções e slides iguais)
    const plain = compile(config(two()));
    expect(plain.project.chapters.some((c) => 'contentWarning' in c)).toBe(false);
    const { contentWarning: _cw, ...rest } = r.project.chapters[1]!;
    expect({ ...r.project, chapters: [r.project.chapters[0], rest] }).toEqual(plain.project);
    expect(r.sections).toEqual(plain.sections);
  });

  it('vazio ou tipo errado = aviso roteiro.contentWarning com o caminho, e nada no projeto', () => {
    for (const [v, why] of [
      ['   ', 'texto vazio'],
      [42, 'precisa ser texto (veio 42)'],
      [['x'], 'precisa ser texto (veio ["x"])'],
    ] as const) {
      const r = compile(config(two({ contentWarning: v })));
      expect(errorsOf(r)).toEqual([]);
      expect(r.project.chapters.some((c) => 'contentWarning' in c)).toBe(false);
      expect(of(r, CONFIG_CONTENT_WARNING)).toEqual([
        `warning: capitulos.c2.contentWarning: ${why} — ignorado, o capítulo fica sem aviso de conteúdo`,
      ]);
    }
    // null = sem aviso, calado (como ausente)
    expect(of(compile(config(two({ contentWarning: null }))), CONFIG_CONTENT_WARNING)).toEqual([]);
  });

  it('num launcher também vai ao projeto (o player mostra na 1ª entrada em qualquer slide do capítulo)', () => {
    const r = compile(
      config([...two(), { id: 'extras', tipo: 'launcher', cenas: ['extra.vnr'], contentWarning: AVISO }]),
    );
    expect(errorsOf(r)).toEqual([]);
    expect(r.project.chapters.find((c) => c.id === 'extras')?.contentWarning).toBe(AVISO);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
  });

  it('formato sem o campo: nota "ainda sem efeito" (roteiro.f8) e nada no projeto', () => {
    const r = compile(config(two({ contentWarning: AVISO })), { features: NO_F8_FEATURES });
    expect(r.project.chapters.some((c) => 'contentWarning' in c)).toBe(false);
    expect(of(r, 'roteiro.f8')).toContain(
      'info: capítulo c2: contentWarning ainda sem efeito (Chapter.contentWarning, F8.15)',
    );
  });

  it('chave errada = aviso roteiro.chave com o caminho e o "quis dizer" (e o campo não vai)', () => {
    const r = compile(
      config(
        [
          { id: 'c1', cenas: ['um.vnr'], titlo: 'Um' },
          { id: 'c3', cenas: ['dois.vnr'], contentWarnig: AVISO },
        ],
        { inico: 'c1', projeto: { id: 'p', Titulo: 'P' }, arquivos: { elencoo: 'e.json' }, extrasDoJogo: 1 },
      ),
    );
    expect(r.project.chapters.some((c) => 'contentWarning' in c)).toBe(false);
    expect(of(r, CONFIG_UNKNOWN_KEY)).toEqual([
      'warning: inico: chave desconhecida — quis dizer inicio?',
      'warning: extrasDoJogo: chave desconhecida (ignorada; para um comentário, comece a chave com "_")',
      'warning: projeto.Titulo: chave desconhecida — quis dizer titulo?',
      'warning: arquivos.elencoo: chave desconhecida — quis dizer elenco?',
      'warning: capitulos.c1.titlo: chave desconhecida — quis dizer titulo?',
      'warning: capitulos.c3.contentWarnig: chave desconhecida — quis dizer contentWarning?',
    ]);
    // capítulo sem ID de texto: o caminho é o índice
    expect(keysOf({ capitulos: [{ id: 'a', cenas: [] }, { cena: [] }] })).toEqual([
      'capitulos[1].cena: chave desconhecida — quis dizer cenas?',
    ]);
  });

  it('NUNCA avisa chave válida documentada (§9.1) nem comentário ("_…", "$…")', () => {
    const every = {
      $schema: 'x',
      _leia: 'comentário',
      formato: 'roteiro/0',
      sintaxe: 'ROTEIRO v0',
      projeto: { id: 'p', titulo: 'P', _nota: 1 },
      granularidade: 'cena',
      arquivos: { raiz: '.', elenco: 'e.json', catalogo: 'c.json', palco: ['p.json'], regras: 'r.json' },
      marcarVistos: { tela: 'galeria.{alias}', qualquer: 'x' },
      desbloqueios: { extra: 'extra.{id}' },
      inventario: 'itens',
      variaveis: [{ name: 'v', type: 'number', initial: 0, scope: 'series', description: 'livre' }],
      opcoes: [{ id: 'o', label: 'O', default: false }],
      inicio: 'c1',
      aoTerminar: 'titulo',
      convencoes: { limiteCaixa: 200, vocabulario: ['livre'] },
      capitulos: [
        {
          id: 'c1',
          titulo: 'Um',
          tituloBloqueado: 'Capítulo 1',
          tipo: 'story',
          gerar: true,
          unlockWhen: null,
          pausa: null,
          aoTerminar: 'titulo',
          contentWarning: AVISO,
          cenas: [],
          _obs: 'comentário',
        },
      ],
    };
    expect(keysOf(every)).toEqual([]);
    expect(keysOf(undefined)).toEqual([]);
    expect(keysOf([])).toEqual([]);
  });

  it('"quis dizer" só quando é perto: até 1 erro em chave curta, 2 em chave de 6+ letras', () => {
    const known = ['id', 'titulo', 'contentWarning', 'cenas'];
    expect(suggestKey('ID', known)).toBe('id');
    expect(suggestKey('xy', known)).toBeUndefined();
    expect(suggestKey('cnteudo', known)).toBeUndefined();
    expect(suggestKey('contentwarnings', known)).toBe('contentWarning');
    expect(suggestKey('ttiulo', known)).toBe('titulo');
  });

  it('roteiros SINTÉTICOS do repositório (conformidade e aceitação): 0 aviso novo', () => {
    const conf = compileConformidade();
    expect(of(conf, CONFIG_UNKNOWN_KEY)).toEqual([]);
    expect(of(conf, CONFIG_CONTENT_WARNING)).toEqual([]);
    const ac = JSON.parse(
      readFileSync(join(import.meta.dirname, 'fixtures', 'aceitacao', 'roteiro.json'), 'utf8'),
    ) as unknown;
    expect(keysOf(ac)).toEqual([]);
  });
});

// o tipo do capítulo lido aceita a chave (checagem de tipos)
const _typed: Chap = { id: 'x', cenas: [], contentWarning: AVISO };
void _typed;
