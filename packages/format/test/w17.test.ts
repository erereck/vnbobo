/**
 * W17 (caça a bugs pelo uso real — conserto do grupo pipeline, 23/10/2026). Dados SINTÉTICOS.
 *
 * - codigo-10: `formatValue` (interpolação `{x}`, `str()`, concatenação) arredondava a 9 casas multiplicando por 1e9;
 *   acima de ~4 bilhões o produto passava de 2^53 e INTEIROS saíam com casas falsas
 *   (`9876543210` → `"9876543209.999998"`; medido: 36 % dos inteiros em [4e9, 1e10)).
 */
import { describe, expect, it } from 'vitest';
import { contextFromRecord, evalExpr, formatValue, interpolate } from '../src/index.ts';

/** LCG com semente (determinístico; o formato não depende do RNG do runtime). */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('W17 codigo-10 — formatValue com números grandes', () => {
  it('inteiros grandes saem inteiros (os casos do achado)', () => {
    expect(formatValue(9876543210)).toBe('9876543210');
    expect(formatValue(6607676353)).toBe('6607676353');
    expect(formatValue(-9876543210)).toBe('-9876543210');
    expect(interpolate('Pontos: {p}', contextFromRecord({ p: 6607676353 }))).toBe('Pontos: 6607676353');
    expect(interpolate('{p + 1}', contextFromRecord({ p: 52682507255 }))).toBe('52682507256');
    expect(evalExpr('str(9876543210)', contextFromRecord({}))).toBe('9876543210');
    expect(evalExpr('"R$ " + 9876543210', contextFromRecord({}))).toBe('R$ 9876543210');
  });

  it('acima de 2^53 o número é o do JavaScript (sem casas inventadas)', () => {
    for (const v of [2 ** 53, 2 ** 53 + 2, 1e17, 123456789012345680000, 1e21, -1e300]) {
      expect(formatValue(v)).toBe(String(v));
    }
  });

  it('propriedade: todo inteiro sorteado de 4e9 a 1e15 sai igual a String(v)', () => {
    const rnd = lcg(17);
    for (const [lo, hi] of [
      [4e9, 1e10],
      [1e10, 1e11],
      [1e11, 1e12],
      [1e12, 1e15],
    ] as const) {
      for (let i = 0; i < 20000; i++) {
        const v = Math.floor(lo + rnd() * (hi - lo));
        if (formatValue(v) !== String(v)) expect(formatValue(v)).toBe(String(v));
      }
    }
  });

  it('as 9 casas continuam escondendo o ruído do binário (o de antes)', () => {
    expect(formatValue(0.1 + 0.2)).toBe('0.3');
    expect(formatValue(1.1 * 3)).toBe('3.3');
    expect(formatValue(1 / 3)).toBe('0.333333333');
    expect(formatValue(2 / 3)).toBe('0.666666667');
    expect(formatValue(-2 / 3)).toBe('-0.666666667');
    expect(formatValue(12.5)).toBe('12.5');
    expect(formatValue(1.0000000004)).toBe('1');
    expect(formatValue(1.23e-7)).toBe('1.23e-7');
    expect(formatValue(50)).toBe('50');
  });

  it('decimais com parte inteira grande também saem certas', () => {
    expect(formatValue(4000000000.25)).toBe('4000000000.25');
    expect(formatValue(9876543210.5)).toBe('9876543210.5');
    expect(formatValue(1234567890123.75)).toBe('1234567890123.75');
    expect(formatValue(-9876543210.5)).toBe('-9876543210.5');
    // antes: "1915206709.2499998" (25 % dos x.25 entre 1e7 e 4e9)
    expect(formatValue(1915206709.25)).toBe('1915206709.25');
    const rnd = lcg(25);
    for (let i = 0; i < 20000; i++) {
      const v = Math.floor(1e7 + rnd() * 4e9) + 0.25;
      if (formatValue(v) !== String(v)) expect(formatValue(v)).toBe(String(v));
    }
  });

  it('abaixo de ~9 milhões a conta é a de antes, dígito a dígito', () => {
    const before = (v: number): string => {
      const r = Math.round(v * 1e9) / 1e9;
      return String(Object.is(r, -0) ? 0 : r);
    };
    const rnd = lcg(9);
    for (let i = 0; i < 50000; i++) {
      const v = (rnd() - 0.5) * 2 * 9e6;
      if (formatValue(v) !== before(v)) expect(formatValue(v)).toBe(before(v));
    }
  });

  it('sem -0 (o de antes)', () => {
    expect(formatValue(-0)).toBe('0');
    expect(formatValue(-1e-10)).toBe('0');
    expect(formatValue(1e-10)).toBe('0');
  });

  it('centavos (jogo de dinheiro) saem como String(v)', () => {
    for (let c = 0; c < 2_000_000; c += 7) {
      const v = c / 100;
      if (formatValue(v) !== String(v)) expect(formatValue(v)).toBe(String(v));
    }
  });
});
