import { describe, expect, it } from 'vitest';
import {
  calledFunctions,
  compileExpr,
  contextFromRecord,
  evalExpr,
  ExprEvalError,
  ExprSyntaxError,
  freeIdentifiers,
  interpolate,
  isTruthy,
  parseExpr,
  tryParseExpr,
  type EvalContext,
} from '../src/index.ts';

const ctx = (
  vars: Record<string, number | string | boolean | null | string[]> = {},
  random?: () => number,
): EvalContext => contextFromRecord(vars, random ? { random } : {});

describe('expressões: sintaxe', () => {
  it.each([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['2 ^ 3 ^ 2', 512],
    ['-2 ^ 2', -4],
    ['10 % 4', 2],
    ['1 < 2 and 2 < 3', true],
    ['not 1 == 2', true],
    ['!false || false', true],
    ['true ? 1 : 2', 1],
    ['null == null', true],
    ['"a" + 1', 'a1'],
    ["'it\\'s'", "it's"],
    ['[1, 2] == [1, 2]', true],
    ['1e3 + .5', 1000.5],
  ])('%s → %j', (src, expected) => {
    expect(evalExpr(src, ctx())).toEqual(expected);
  });

  it('rejeita "=" simples, comparações encadeadas, lixo no fim e string aberta', () => {
    for (const src of ['a = 1', '1 < 2 < 3', '1 2', '"abc', '', '#1', 'and']) {
      expect(() => parseExpr(src), src).toThrow(ExprSyntaxError);
    }
    expect(tryParseExpr('1 +').ok).toBe(false);
  });

  it('nunca usa eval/Function (expressões maliciosas são só texto)', () => {
    expect(() => evalExpr('constructor.constructor("return 1")()', ctx())).toThrow();
    expect(() => parseExpr('a.b')).toThrow(ExprSyntaxError);
  });
});

describe('expressões: avaliação', () => {
  it('fórmulas do PowerPoint: #ppt_x, #ppt_w, $', () => {
    const c = ctx({ ppt_x: 0.5, ppt_w: 0.2, $: 0.25 });
    expect(evalExpr('#ppt_x-#ppt_w/2', c)).toBeCloseTo(0.4);
    expect(evalExpr('0-#ppt_w/2', c)).toBeCloseTo(-0.1);
    expect(evalExpr('#ppt_y+sin(6.28*$)*0', ctx({ ppt_y: 0.3, $: 0.1 }))).toBeCloseTo(0.3);
    expect(evalExpr('pi', c)).toBeCloseTo(Math.PI);
  });

  it('variáveis de jogo, listas e funções', () => {
    const c = ctx({ money: 250, cards: ['CartaA', 'CartaB'] });
    expect(evalExpr('money >= 200 && has(cards, "CartaA")', c)).toBe(true);
    expect(evalExpr('count(cards) < 7', c)).toBe(true);
    expect(evalExpr('clamp(money, 0, 100)', c)).toBe(100);
    expect(evalExpr('int("42") + num("1,5")', c)).toBe(43.5);
    expect(evalExpr('upper(at(cards, -1))', c)).toBe('CARTAB');
  });

  it('rand usa o RNG do contexto (determinístico) e exige RNG', () => {
    expect(
      evalExpr(
        'rand(1, 6)',
        ctx({}, () => 0),
      ),
    ).toBe(1);
    expect(
      evalExpr(
        'rand(1, 6)',
        ctx({}, () => 0.9999),
      ),
    ).toBe(6);
    expect(
      evalExpr(
        'rand(10)',
        ctx({}, () => 0.5),
      ),
    ).toBe(5);
    expect(() => evalExpr('rand(1, 6)', ctx())).toThrow(ExprEvalError);
  });

  it('distribuição de rand(a,b) é uniforme (corrige o RandomInt do VBA)', () => {
    let seed = 1;
    const lcg = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
    const counts = [0, 0, 0, 0, 0, 0];
    const c = ctx({}, lcg);
    const f = compileExpr('rand(1, 6)');
    for (let i = 0; i < 60000; i++) (counts[(f.evaluate(c) as number) - 1] as number)++;
    for (const n of counts) expect(Math.abs(n - 10000)).toBeLessThan(500);
  });

  it('erros de tipo e variável desconhecida', () => {
    expect(() => evalExpr('1 - "a"', ctx())).toThrow(ExprEvalError);
    expect(() => evalExpr('x + 1', ctx())).toThrow(/desconhecida/);
    expect(() => evalExpr('1 / 0', ctx())).toThrow(/zero/);
    expect(() => evalExpr('"a" < 1', ctx())).toThrow(ExprEvalError);
    expect(() => evalExpr('nada(1)', ctx())).toThrow(/Função desconhecida/);
  });

  it('funções do contexto não sobrescrevem as embutidas', () => {
    const c: EvalContext = { get: () => undefined, functions: { abs: () => 999, visited: (id) => id === 'ep1.s262' } };
    expect(evalExpr('abs(-1)', c)).toBe(1);
    expect(evalExpr('visited("ep1.s262")', c)).toBe(true);
  });

  it('veracidade', () => {
    expect([0, '', null, false, []].map((v) => isTruthy(v))).toEqual([false, false, false, false, false]);
    expect([1, 'a', true, [0]].map((v) => isTruthy(v))).toEqual([true, true, true, true]);
  });

  it('análise estática: identificadores livres e funções', () => {
    const ast = parseExpr('money >= price(item) and has(cards, item) or pi > e');
    expect(freeIdentifiers(ast).sort()).toEqual(['cards', 'item', 'money']);
    expect(calledFunctions(ast).sort()).toEqual(['has', 'price']);
  });
});

describe('templates', () => {
  it('interpola e escapa chaves', () => {
    expect(interpolate('{money} C', ctx({ money: 50 }))).toBe('50 C');
    expect(interpolate('{{literal}} {1+1}', ctx())).toBe('{literal} 2');
    expect(interpolate('{0.1 + 0.2}', ctx())).toBe('0.3');
    expect(() => interpolate('sem fechar {', ctx())).toThrow(ExprSyntaxError);
  });
});
