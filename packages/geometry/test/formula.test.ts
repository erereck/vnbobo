import { describe, expect, it } from 'vitest';
import { evaluateGuides, GeometryFormulaError } from '../src/index.ts';
import { applyFormula, BUILTIN_GUIDE_NAMES, builtinGuides, compileFormula, FORMULA_ARITY } from '../src/formula.ts';

/** Avalia UMA fórmula com variáveis soltas (sem embutidas). */
function f(fmla: string, vars: Record<string, number> = {}): number {
  return evaluateGuides([{ name: 'out', fmla }], vars)['out'] as number;
}

const DEG = 60000; // 1 grau em unidades OOXML

describe('evaluateGuides — os 17 operadores do ECMA-376', () => {
  it('cobre exatamente os 17 operadores', () => {
    expect(Object.keys(FORMULA_ARITY).sort()).toEqual(
      [
        '*/',
        '+-',
        '+/',
        '?:',
        'abs',
        'at2',
        'cat2',
        'cos',
        'max',
        'min',
        'mod',
        'pin',
        'sat2',
        'sin',
        'sqrt',
        'tan',
        'val',
      ].sort(),
    );
  });

  it('*/ multiplica e divide (x·y/z), inclusive com negativos', () => {
    expect(f('*/ 100 16667 100000')).toBeCloseTo(16.667, 10);
    expect(f('*/ w adj 100000', { w: 200, adj: -20833 })).toBeCloseTo(-41.666, 10);
  });

  it('+- soma e subtrai (x + y − z)', () => {
    expect(f('+- 10 5 3')).toBe(12);
    expect(f('+- r 0 x1', { r: 100, x1: 25 })).toBe(75);
  });

  it('+/ soma e divide ((x + y)/z)', () => {
    expect(f('+/ 10 20 4')).toBe(7.5);
  });

  it('?: escolhe por x > 0 (zero e negativo caem no terceiro)', () => {
    expect(f('?: 1 10 20')).toBe(10);
    expect(f('?: 0 10 20')).toBe(20);
    expect(f('?: -5 10 20')).toBe(20);
    expect(f('?: 0.001 10 20')).toBe(10);
  });

  it('abs', () => {
    expect(f('abs -7.5')).toBe(7.5);
    expect(f('abs 3')).toBe(3);
  });

  it('at2 = atan2(y, x) em 1/60 000 de grau, nos 4 quadrantes', () => {
    expect(f('at2 1 0')).toBeCloseTo(0, 6);
    expect(f('at2 0 1')).toBeCloseTo(90 * DEG, 4);
    expect(f('at2 1 1')).toBeCloseTo(45 * DEG, 4);
    expect(f('at2 -1 1')).toBeCloseTo(135 * DEG, 4);
    expect(f('at2 -1 -1')).toBeCloseTo(-135 * DEG, 4);
    expect(f('at2 1 -1')).toBeCloseTo(-45 * DEG, 4);
    expect(f('at2 0 0')).toBe(0);
    // Caixa 100×50: ângulo da diagonal.
    expect(f('at2 w h', { w: 100, h: 50 })).toBeCloseTo((Math.atan2(50, 100) * 180 * DEG) / Math.PI, 4);
  });

  it('cat2 = x·cos(atan2(z, y)) e sat2 = x·sin(atan2(z, y))', () => {
    expect(f('cat2 10 3 4')).toBeCloseTo(6, 10);
    expect(f('sat2 10 3 4')).toBeCloseTo(8, 10);
    expect(f('cat2 10 -3 -4')).toBeCloseTo(-6, 10);
    expect(f('sat2 10 -3 -4')).toBeCloseTo(-8, 10);
    expect(f('sat2 5 0 0')).toBe(0);
  });

  it('cos / sin / tan = x · função(y), y em 1/60 000 de grau', () => {
    expect(f(`cos 10 ${60 * DEG}`)).toBeCloseTo(5, 10);
    expect(f(`sin 10 ${30 * DEG}`)).toBeCloseTo(5, 10);
    expect(f(`tan 10 ${45 * DEG}`)).toBeCloseTo(10, 10);
    expect(f('cos wd2 2700000', { wd2: 50 })).toBeCloseTo(50 * Math.SQRT1_2, 10);
    expect(f(`sin 1 ${-90 * DEG}`)).toBeCloseTo(-1, 12);
  });

  it('max / min', () => {
    expect(f('max 3 -9')).toBe(3);
    expect(f('min 3 -9')).toBe(-9);
  });

  it('mod = √(x² + y² + z²)', () => {
    expect(f('mod 3 4 0')).toBe(5);
    expect(f('mod 1 2 2')).toBe(3);
  });

  it('pin x y z: abaixo, dentro, acima e limites', () => {
    expect(f('pin 0 -5 100')).toBe(0);
    expect(f('pin 0 50 100')).toBe(50);
    expect(f('pin 0 150 100')).toBe(100);
    expect(f('pin 0 0 100')).toBe(0);
    expect(f('pin 0 100 100')).toBe(100);
    // y < x vence mesmo com limites invertidos (ordem do ECMA-376)
    expect(f('pin 10 5 0')).toBe(10);
  });

  it('sqrt (negativo → 0) e val', () => {
    expect(f('sqrt 16')).toBe(4);
    expect(f('sqrt -4')).toBe(0);
    expect(f('val -8333')).toBe(-8333);
    expect(f('val 12.5')).toBe(12.5);
  });

  it('divisão por zero dá 0 (forma degenerada não gera NaN)', () => {
    expect(f('*/ 5 7 0')).toBe(0);
    expect(f('+/ 5 7 0')).toBe(0);
    expect(f('*/ x1 y2 wd2', { x1: 0, y2: 3, wd2: 0 })).toBe(0);
  });

  it('resultado não finito vira 0', () => {
    expect(applyFormula('+-', [Infinity, 0, 0])).toBe(0);
    expect(applyFormula('*/', [Number.NaN, 1, 1])).toBe(0);
  });
});

describe('evaluateGuides — ordem, embutidas e erros', () => {
  it('avalia em ordem e devolve o ambiente completo', () => {
    const env = evaluateGuides(
      [
        { name: 'a', fmla: 'pin 0 adj 50000' },
        { name: 'x1', fmla: '*/ ss a 100000' },
        { name: 'x2', fmla: '+- r 0 x1' },
      ],
      { w: 200, h: 100, adj: 16667 },
    );
    expect(env['a']).toBe(16667);
    expect(env['x1']).toBeCloseTo(16.667, 10);
    expect(env['x2']).toBeCloseTo(183.333, 10);
    expect(env['ss']).toBe(100);
    expect(env['adj']).toBe(16667);
  });

  it('embutidas derivadas de w/h (valores conferidos um a um)', () => {
    const e = evaluateGuides([], { w: 120, h: 60 });
    expect(e).toMatchObject({
      w: 120,
      h: 60,
      l: 0,
      t: 0,
      r: 120,
      b: 60,
      hc: 60,
      vc: 30,
      ss: 60,
      ls: 120,
      wd2: 60,
      wd3: 40,
      wd4: 30,
      wd5: 24,
      wd6: 20,
      wd8: 15,
      wd10: 12,
      wd12: 10,
      wd32: 3.75,
      hd2: 30,
      hd3: 20,
      hd4: 15,
      hd5: 12,
      hd6: 10,
      hd8: 7.5,
      hd10: 6,
      ssd2: 30,
      ssd4: 15,
      ssd6: 10,
      ssd8: 7.5,
      ssd16: 3.75,
      ssd32: 1.875,
      cd2: 10800000,
      cd4: 5400000,
      cd8: 2700000,
      '3cd4': 16200000,
      '3cd8': 8100000,
      '5cd8': 13500000,
      '7cd8': 18900000,
    });
    expect(BUILTIN_GUIDE_NAMES.size).toBe(builtinGuides(1, 1).size);
  });

  it('sem w/h não há embutidas; vars podem sobrepor embutidas', () => {
    expect(evaluateGuides([{ name: 'k', fmla: '+- a 1 0' }], { a: 2 })).toEqual({ a: 2, k: 3 });
    expect(evaluateGuides([], { w: 10, h: 20, ss: 99 })['ss']).toBe(99);
  });

  it('guia repetida sobrescreve (o parallelogram do padrão define `il` duas vezes)', () => {
    const e = evaluateGuides(
      [
        { name: 'il', fmla: 'val 1' },
        { name: 'il', fmla: '+- il 1 0' },
      ],
      {},
    );
    expect(e['il']).toBe(2);
  });

  it('guia desconhecida ou definida DEPOIS → GeometryFormulaError', () => {
    expect(() => f('+- nada 0 0')).toThrow(GeometryFormulaError);
    expect(() =>
      evaluateGuides(
        [
          { name: 'a', fmla: '+- b 0 0' },
          { name: 'b', fmla: 'val 1' },
        ],
        {},
      ),
    ).toThrow(/guia desconhecida "b"/);
  });

  it('nomes do protótipo de Object não vazam como guias', () => {
    expect(() => f('+- toString 0 0')).toThrow(GeometryFormulaError);
    expect(() => f('+- constructor 0 0')).toThrow(GeometryFormulaError);
  });

  it('operador desconhecido e argumentos de menos → erro; de mais → ignorados', () => {
    expect(() => f('pow 2 3')).toThrow(/operador de fórmula desconhecido/);
    expect(() => f('*/ 1 2')).toThrow(/espera 3/);
    expect(() => f('')).toThrow(GeometryFormulaError);
    // O próprio presetShapeDefinitions.xml tem "+- xH 0 dxB 0".
    expect(f('+- 10 0 4 0')).toBe(6);
    expect(compileFormula('+- xH 0 dxB 0').extra).toEqual(['0']);
  });

  it('espaços repetidos são tolerados ("+- x2  0 dx1" no leftArrow do padrão)', () => {
    expect(f('+- 10  0   4')).toBe(6);
  });

  it('literais: inteiros, negativos e decimais', () => {
    expect(compileFormula('+- -5 .5 1e2').args).toEqual([-5, 0.5, 100]);
  });
});
