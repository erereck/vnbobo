/**
 * PE25 (ROTEIRO v0.6, CORREÇÃO declarada): o prelúdio de um slide (as ações logo antes dele que viram `onEnter`) para
 * no alvo de um desvio (`elseAt` de `@se`, `to` de um salto, rótulo). Até a v0.5 a volta atravessava o `@se`: o corpo
 * de um `@se` sem `@senao` ia para o `onEnter` do slide seguinte, SEM a condição. Roteiros SINTÉTICOS.
 */
import type { Action, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileScreenplay, type CompileResult } from '../src/index.ts';
import { branchTargets, preludeStart } from '../src/prelude.ts';
import type { Instr } from '../src/scene.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const compile = (text: string): CompileResult =>
  compileScreenplay(miniInput({ 'tela.vnr': text }, { aliases: ['fundo_a'] }));
const slidesOf = (r: CompileResult): Slide[] => r.sections.flatMap((s) => s.slides);
const textOf = (s: Slide | undefined): string => s?.line?.runs.map((x) => x.text).join('') ?? '';
const byText = (r: CompileResult, t: string): Slide => {
  const s = slidesOf(r).find((x) => textOf(x) === t);
  expect(s, `slide "${t}"`).toBeDefined();
  return s as Slide;
};
/** Projeção curta: `flag:b`, `next`, `goto`, `if(cond)[…|…]`. */
const show = (acts: readonly Action[] | undefined): string[] =>
  (acts ?? []).map((a) => {
    if (a.do === 'setFlag') return `flag:${a.name}`;
    if (a.do === 'if') return `if(${a.cond})[${show(a.then).join(',')}|${show(a.else).join(',')}]`;
    return a.do;
  });

describe('PE25 — o prelúdio para no alvo de um desvio', () => {
  it('repro do pedido: @se sem @senao antes de uma ação e de uma caixa', () => {
    const r = compile('@cena tela\n@fundo fundo_a\n> antes\n#r\n@se flag("a")\n@flag b\n@fim\n@flag c\n> texto\n');
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    // antes (v0.5): onEnter de "texto" = [flag:b, flag:c] e o toque de "antes" = if → [next] / [next]
    expect(show(byText(r, 'texto').onEnter)).toEqual(['flag:c']);
    expect(show(byText(r, 'antes').advance.tapActions)).toEqual(['if(flag("a"))[flag:b,next|next]']);
  });

  it('o próprio slide é o alvo do @se: nenhuma ação vira onEnter', () => {
    const r = compile('@cena tela\n@fundo fundo_a\n> antes\n@se flag("a")\n@flag b\n@fim\n> texto\n');
    expect(errorsOf(r)).toEqual([]);
    expect(byText(r, 'texto').onEnter).toBeUndefined();
    expect(show(byText(r, 'antes').advance.tapActions)).toEqual(['if(flag("a"))[flag:b,next|next]']);
  });

  it('@se/@senao: o corpo do último ramo não vaza para a junção', () => {
    const r = compile(
      '@cena tela\n@fundo fundo_a\n> antes\n@se flag("a")\n@flag b\n@senao\n@flag d\n@fim\n@flag c\n> texto\n',
    );
    expect(errorsOf(r)).toEqual([]);
    expect(show(byText(r, 'texto').onEnter)).toEqual(['flag:c']);
    expect(show(byText(r, 'antes').advance.tapActions)).toEqual(['if(flag("a"))[flag:b,next|flag:d,next]']);
  });

  it('a "família": ações de ENTRADA de uma página separadas por @se/@fim, cada uma sob a sua condição', () => {
    const r = compile(
      [
        '@cena tela',
        '@fundo fundo_a',
        '> antes',
        '@se flag("a")',
        '@flag x',
        '@fim',
        '@se flag("b")',
        '@flag y',
        '@fim',
        '@flag z',
        '@objeto texto "Página" em=10%,10%,80%,20% como=pag',
        '@clique',
        '> depois',
      ].join('\n') + '\n',
    );
    expect(errorsOf(r)).toEqual([]);
    // o passo da página (o slide sem caixa entre as duas falas)
    const page = slidesOf(r).find((s) => !s.line) as Slide;
    expect(page).toBeDefined();
    expect(show(page.onEnter)).toEqual(['flag:z']);
    expect(show(byText(r, 'antes').advance.tapActions)).toEqual([
      'if(flag("a"))[flag:x,if(flag("b"))[flag:y,next|next]|if(flag("b"))[flag:y,next|next]]',
    ]);
  });

  it('sem desvio: o prelúdio é o de antes (ações seguidas antes da caixa)', () => {
    const r = compile('@cena tela\n@fundo fundo_a\n> antes\n@flag b\n@flag c\n> texto\n');
    expect(show(byText(r, 'texto').onEnter)).toEqual(['flag:b', 'flag:c']);
    expect(show(byText(r, 'antes').advance.tapActions)).toEqual(['next']);
  });

  it('preludeStart: para depois de incluir o alvo; o slide alvo não tem prelúdio', () => {
    const act = { op: 'act', make: () => [], at: { file: 'x', line: 1, column: 1 } } as unknown as Instr;
    const instrs: Instr[] = [
      { op: 'slide', slide: 0 },
      { op: 'if', cond: 'a', at: { file: 'x', line: 1, column: 1 } as never, elseAt: 3 },
      act,
      act,
      { op: 'slide', slide: 1 },
    ];
    const t = branchTargets(instrs);
    expect([...t]).toEqual([3]);
    expect(preludeStart(instrs, 4, t)).toBe(3);
    expect(preludeStart(instrs, 4, new Set())).toBe(2);
    expect(preludeStart(instrs, 3, new Set([3]))).toBe(3);
  });
});
