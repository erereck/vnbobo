/**
 * PE14 (F8, depois do fechamento): `aoTerminar` — o que acontece quando um capítulo de HISTÓRIA termina, dito no
 * `roteiro.json` (no capítulo, ou o padrão do projeto no topo). `"proximo"`/`"<capítulo>"` = no fim,
 * `[completeChapter, goto <começo do destino>]` — o mesmo "Seguir para o próximo capítulo" do editor (W19); sem a
 * chave, o fim de antes (`[completeChapter, next]` → tela de título). Roteiro SINTÉTICO de 3 capítulos + 1 launcher.
 */
import type { Action, Slide } from '@vnbobo/format';
import { verifyProject } from '@vnbobo/verify';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileInput, type CompileResult, type ScreenplayConfig } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENES: Record<string, string> = {
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n> Um termina.\n',
  'dois.vnr': '@cena dois\n@fundo fundo_a\n> Dois começa.\n> Dois termina.\n',
  // o capítulo 3 começa por um @se: o começo dele é o slide de ENTRADA (F8.03a-fix, rodada 3)
  'tres.vnr':
    '@cena tres\n@fundo fundo_a\n@se luz\n> Tres com luz.\n@senao\n> Tres no escuro.\n@fim\n> Tres termina.\n',
  'extra.vnr': '@cena extra\n@fundo fundo_a\n> Extra inventado.\n',
};

type Chap = NonNullable<ScreenplayConfig['capitulos']>[number];
const base = (over: Partial<Record<'cap1' | 'cap2' | 'cap3' | 'extras', Partial<Chap>>> = {}): Chap[] => [
  { id: 'cap1', cenas: ['um.vnr'], ...over.cap1 },
  { id: 'extras', tipo: 'launcher', cenas: ['extra.vnr'], ...over.extras },
  { id: 'cap2', cenas: ['dois.vnr'], unlockWhen: 'completed("cap1")', ...over.cap2 },
  { id: 'cap3', cenas: ['tres.vnr'], unlockWhen: 'completed("cap2")', ...over.cap3 },
];
const config = (top: Partial<ScreenplayConfig> = {}, chapters = base()): ScreenplayConfig => ({
  variaveis: [{ name: 'luz', type: 'boolean', initial: false, scope: 'series' }],
  capitulos: chapters,
  ...top,
});

const compile = (c: ScreenplayConfig, extra: Partial<CompileInput> = {}): CompileResult =>
  compileScreenplay(miniInput(SCENES, { aliases: ['fundo_a'], config: c, extra }));

const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const textOf = (s: Slide | undefined): string => s?.line?.runs.map((x) => x.text).join('') ?? '';
const tap = (r: CompileResult, text: string): readonly Action[] =>
  slidesOf(r).find((s) => textOf(s) === text)?.advance.tapActions ?? [{ do: 'next' }];
const show = (a: readonly Action[]): string[] =>
  a.map((x) => (x.do === 'goto' ? `goto:${(x as { slide: string }).slide}` : x.do));
const startOf = (r: CompileResult, id: string): string => r.project.chapters.find((c) => c.id === id)?.start ?? '?';
const endsAtTitle = (r: CompileResult): string[] =>
  verifyProject(r.project, r.sections)
    .issues.filter((i) => i.code === 'chapter.endsAtTitle')
    .map((i) => i.message.match(/capítulo (\S+)/)?.[1] ?? '?');
const pe14 = (r: CompileResult): string[] =>
  r.diagnostics.filter((d) => d.code === 'roteiro.aoTerminar').map((d) => `${d.severity}: ${d.message}`);

// compila 1–3 vezes por teste: folga para a máquina carregada (a 1ª compilação do arquivo é a mais lenta)
describe('PE14 — aoTerminar: o fim do capítulo story no roteiro.json', { timeout: 60_000 }, () => {
  it('sem a chave: nada muda (o padrão da engine é "titulo") e o Verificar acusa chapter.endsAtTitle', () => {
    const r = compile(config());
    expect(errorsOf(r)).toEqual([]);
    expect(show(tap(r, 'Um termina.'))).toEqual(['completeChapter', 'next']);
    expect(show(tap(r, 'Dois termina.'))).toEqual(['completeChapter', 'next']);
    expect(endsAtTitle(r)).toEqual(['cap1', 'cap2']);
    expect(pe14(r)).toEqual([]);
  });

  it('padrão do projeto "proximo": cada fim segue ao começo do próximo story (pula o launcher); o último volta ao título', () => {
    const r = compile(config({ aoTerminar: 'proximo' }));
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(show(tap(r, 'Um termina.'))).toEqual(['completeChapter', `goto:${startOf(r, 'cap2')}`]);
    // o começo do cap3 é o slide de ENTRADA (o @se decide): o goto vai a ele, não à 1ª caixa
    const entry = slidesOf(r).find((s) => s.id === startOf(r, 'cap3'));
    expect(textOf(entry)).toBe('');
    expect(entry?.onEnter?.some((a) => a.do === 'if')).toBe(true);
    expect(show(tap(r, 'Dois termina.'))).toEqual(['completeChapter', `goto:${startOf(r, 'cap3')}`]);
    // o último story: o fim de sempre, com uma NOTA (padrão, não pedido do capítulo)
    expect(show(tap(r, 'Tres termina.'))).toEqual(['completeChapter', 'next']);
    expect(pe14(r)).toEqual([
      'info: capítulo cap3 é o último capítulo story do projeto gerado: aoTerminar "proximo" não tem para onde seguir — o fim volta à tela de título',
    ]);
    // o launcher não conclui nem segue
    expect(show(tap(r, 'Extra inventado.'))).toEqual(['next']);
    // um completeChapter só por fim
    for (const t of ['Um termina.', 'Dois termina.', 'Tres termina.'])
      expect(tap(r, t).filter((a) => a.do === 'completeChapter')).toHaveLength(1);
    expect(endsAtTitle(r)).toEqual([]);
    const issues = verifyProject(r.project, r.sections).issues;
    expect(issues.filter((i) => i.severity === 'error').map((i) => i.code)).toEqual([]);
  });

  it('por capítulo: o ID de um capítulo e "titulo" valem sobre o padrão do topo', () => {
    const r = compile(
      config({ aoTerminar: 'proximo' }, base({ cap1: { aoTerminar: 'cap3' }, cap2: { aoTerminar: 'titulo' } })),
    );
    expect(errorsOf(r)).toEqual([]);
    expect(show(tap(r, 'Um termina.'))).toEqual(['completeChapter', `goto:${startOf(r, 'cap3')}`]);
    expect(show(tap(r, 'Dois termina.'))).toEqual(['completeChapter', 'next']);
  });

  it('sem o padrão no topo, só o capítulo que pede segue', () => {
    const r = compile(config({}, base({ cap1: { aoTerminar: 'proximo' } })));
    expect(show(tap(r, 'Um termina.'))).toEqual(['completeChapter', `goto:${startOf(r, 'cap2')}`]);
    expect(show(tap(r, 'Dois termina.'))).toEqual(['completeChapter', 'next']);
    expect(endsAtTitle(r)).toEqual(['cap2']);
  });

  it('nunca em silêncio: "proximo" no último story, destino inexistente, launcher e ID no topo = aviso', () => {
    const r = compile(
      config(
        { aoTerminar: 'cap2' },
        base({ cap1: { aoTerminar: 'nada' }, cap3: { aoTerminar: 'proximo' }, extras: { aoTerminar: 'cap1' } }),
      ),
    );
    expect(errorsOf(r)).toEqual([]);
    expect(pe14(r)).toEqual([
      'warning: aoTerminar "cap2" no topo do roteiro.json: o padrão do projeto é "titulo" ou "proximo" (o ID de um capítulo vai no capítulo) — ignorado, fica "titulo"',
      'warning: capítulo cap1: aoTerminar "nada" não é "titulo", "proximo" nem um capítulo do projeto gerado (gerar: false, fora do escopo ou inexistente) — o fim volta à tela de título',
      'warning: capítulo extras é launcher: aoTerminar "cap1" ignorado (só o fim de um capítulo story segue para outro)',
      'warning: capítulo cap3 é o último capítulo story do projeto gerado: aoTerminar "proximo" não tem para onde seguir — o fim volta à tela de título',
    ]);
    for (const t of ['Um termina.', 'Dois termina.', 'Tres termina.'])
      expect(show(tap(r, t))).toEqual(['completeChapter', 'next']);
    expect(show(tap(r, 'Extra inventado.'))).toEqual(['next']);
  });

  it('"proximo" pula o story fora do projeto gerado (gerar: false) com nota; tipo errado = aviso', () => {
    const r = compile(
      config({}, base({ cap1: { aoTerminar: 'proximo' }, cap2: { gerar: false, aoTerminar: 3 as never } })),
    );
    expect(show(tap(r, 'Um termina.'))).toEqual(['completeChapter', `goto:${startOf(r, 'cap3')}`]);
    expect(pe14(r)).toEqual([
      'warning: aoTerminar inválido (capítulo cap2): 3 — use "titulo", "proximo" ou o ID de um capítulo; ignorado',
      'info: capítulo cap1: aoTerminar "proximo" segue para cap3 — cap2 fora do projeto gerado',
    ]);
  });

  it('IDs estáveis: ligar o aoTerminar não muda nenhum ID de slide nem de objeto (com e sem travamento)', () => {
    const ids = (r: CompileResult): string[] =>
      slidesOf(r).flatMap((s) => [s.id, ...(s.objects ?? []).map((o) => `${s.id}/${o.id}`)]);
    const before = compile(config());
    const fresh = compile(config({ aoTerminar: 'proximo' }));
    const locked = compile(config({ aoTerminar: 'proximo' }), { locks: before.locks });
    expect(ids(fresh)).toEqual(ids(before));
    expect(ids(locked)).toEqual(ids(before));
    expect(locked.newIds).toEqual([]);
    expect(r2(before)).toEqual(r2(locked));
  });
});

/** Os capítulos (ID, começo, travamento) — iguais com e sem a chave. */
const r2 = (r: CompileResult): string[] => r.project.chapters.map((c) => `${c.id}:${c.start}:${c.unlockWhen ?? ''}`);
