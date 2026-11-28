/**
 * PE39 (ROTEIRO v0.7, correção declarada): a chave de um passo sem caixa leva a assinatura inteira (tipo do passo e
 * diretivas), então trocar `@espera` por `@clique botoes`, ou acrescentar um objeto à página, dava ID novo ao slide (e
 * um redirect). Agora, depois da busca exata no travamento, os passos sem chave herdam o ID de uma chave ÓRFÃ do
 * MESMO rótulo, 1:1 em ordem e só com contagens iguais; o travamento grava a chave nova com o ID herdado, sem
 * redirect. Nenhum ID que casa pela chave exata muda. Roteiro SINTÉTICO.
 */
import type { Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { inheritOrphanSteps, stepKeyLabel, type SceneIdLock } from '../src/ids.ts';
import { compileScreenplay, type CompileResult } from '../src/index.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const page = (label: string, next: string, step: string, extra = false): string[] => [
  `#${label}`,
  `@botao "Ir" em=40%,40%,20%,12% acao=ir:#${next} como=b_${label}`,
  ...(extra ? [`@objeto texto "Nota de ${label}" em=10%,10%,40%,10% como=nota_${label}`] : []),
  step,
];
const scene = (step: string, extra = false): string =>
  [
    '@cena telas',
    '@fundo fundo_a',
    ...page('um', 'dois', step, extra),
    ...page('dois', 'tres', step, extra),
    ...page('tres', 'um', step, extra),
  ].join('\n');
const compile = (text: string, locks?: Record<string, SceneIdLock>): CompileResult =>
  compileScreenplay(miniInput({ 'telas.vnr': text }, { aliases: ['fundo_a'], extra: locks ? { locks } : {} }));
const slides = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides) as Slide[];
const slideIds = (r: CompileResult): string[] => slides(r).map((s) => s.id);
const objectIds = (r: CompileResult): Map<string, string> =>
  new Map(slides(r).flatMap((s) => s.objects.map((o) => [`${s.id}:${o.name ?? ''}`, o.id] as const)));
const redirectCount = (r: CompileResult): number => Object.keys(r.project.redirects?.slides ?? {}).length;

describe('PE39 — IDs estáveis dos passos sem caixa', () => {
  it('repro: @espera → @clique botoes → + @objeto mantém os 3 IDs, 0 redirect novo, objetos antigos iguais', () => {
    const v1 = compile(scene('@espera 500'));
    expect(errorsOf(v1)).toEqual([]);
    const ids1 = slideIds(v1);
    expect(ids1).toHaveLength(3);

    const v2 = compile(scene('@clique botoes'), { ...v1.locks });
    expect(errorsOf(v2)).toEqual([]);
    expect(slideIds(v2)).toEqual(ids1);
    expect(redirectCount(v2)).toBe(0);
    expect(Object.keys(v2.locks['telas']?.passos ?? {}).every((k) => k.includes(',clique|'))).toBe(true);
    expect(Object.values(v2.locks['telas']?.passos ?? {})).toEqual(ids1);
    expect(v2.diagnostics.filter((d) => d.code === 'roteiro.idHerdado')).toHaveLength(3);

    const v3 = compile(scene('@clique botoes', true), { ...v2.locks });
    expect(errorsOf(v3)).toEqual([]);
    expect(formatProblems(v3.project, v3.sections)).toEqual([]);
    expect(slideIds(v3)).toEqual(ids1);
    expect(redirectCount(v3)).toBe(0);
    const before = objectIds(v2);
    const after = objectIds(v3);
    for (const [k, id] of before) expect(after.get(k)).toBe(id);
    expect(after.size).toBe(before.size + 3);

    // regenerar sem mudança: mesmos IDs, mesmo travamento, nada herdado
    const v4 = compile(scene('@clique botoes', true), { ...v3.locks });
    expect(slideIds(v4)).toEqual(ids1);
    expect(v4.locks).toEqual(v3.locks);
    expect(v4.diagnostics.filter((d) => d.code === 'roteiro.idHerdado')).toEqual([]);
  });

  it('2 passos novos com 1 órfã no rótulo = nenhum herda (ID novo e redirect, como antes)', () => {
    const v1 = compile(scene('@espera 500'));
    const two = scene('@espera 500').replace(
      '#dois\n@botao "Ir" em=40%,40%,20%,12% acao=ir:#tres como=b_dois\n@espera 500',
      '#dois\n@botao "Ir" em=40%,40%,20%,12% acao=ir:#tres como=b_dois\n@clique botoes\n@objeto texto "x" em=10%,10%,40%,10% como=x\n@clique botoes',
    );
    const v2 = compile(two, { ...v1.locks });
    expect(errorsOf(v2)).toEqual([]);
    const [a, b, c] = slideIds(v1);
    const ids2 = slideIds(v2);
    expect(ids2).toHaveLength(4);
    expect(ids2[0]).toBe(a);
    expect(ids2.slice(1, 3)).not.toContain(b);
    expect(ids2[3]).toBe(c);
    expect(v2.project.redirects?.slides?.[b as string]).toBe(ids2[0]);
    expect(v2.diagnostics.filter((d) => d.code === 'roteiro.idHerdado')).toEqual([]);
  });

  it('funções puras: rótulo da chave; herança só com contagens iguais e órfãs livres', () => {
    expect(stepKeyLabel('um|botao:b,espera|1')).toBe('um');
    expect(stepKeyLabel('|fundo:a,clique|1')).toBe('');
    expect(stepKeyLabel('@entrada')).toBeNull();
    const lock = { 'um|a,espera|1': 'S1', 'um|b,espera|1': 'S2', 'dois|c,espera|1': 'S3', 'tres|d,espera|1': 'S4' };
    const got = inheritOrphanSteps(
      lock,
      new Set(['tres|d,espera|1']),
      ['um|a,clique|1', 'um|b,clique|1', 'dois|c,clique|1', 'dois|x,clique|1'],
      new Set(['S4']),
    );
    expect([...got]).toEqual([
      ['um|a,clique|1', 'S1'],
      ['um|b,clique|1', 'S2'],
    ]);
    // a órfã com ID já em uso não conta
    expect(inheritOrphanSteps({ 'um|a,espera|1': 'S1' }, new Set(), ['um|a,clique|1'], new Set(['S1'])).size).toBe(0);
  });
});
