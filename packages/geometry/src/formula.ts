/**
 * Motor de fórmulas das guias OOXML (ECMA-376 Part 1, §20.1.9 — elemento `gd`, tipo
 * `ST_GeomGuideFormula`), usado pelos presets e pelo `custGeom`.
 *
 * Semântica (x, y, z = argumentos; ângulos em 1/60 000 de grau, como no XML):
 *
 * | operador | resultado                 | operador | resultado                  |
 * |----------|---------------------------|----------|----------------------------|
 * | `*\/`    | x · y / z                 | `max`    | max(x, y)                  |
 * | `+-`     | x + y − z                 | `min`    | min(x, y)                  |
 * | `+/`     | (x + y) / z               | `mod`    | √(x² + y² + z²)            |
 * | `?:`     | x > 0 ? y : z             | `pin`    | y < x ? x : y > z ? z : y  |
 * | `abs`    | \|x\|                     | `sat2`   | x · sin(atan2(z, y))       |
 * | `at2`    | atan2(y, x) (em 1/60 000°)| `sin`    | x · sin(y)                 |
 * | `cat2`   | x · cos(atan2(z, y))      | `sqrt`   | √x                         |
 * | `cos`    | x · cos(y)                | `tan`    | x · tan(y)                 |
 * | `val`    | x                         |          |                            |
 *
 * Decisões para casos que o padrão não define (formas degeneradas, ex. altura 0):
 * divisão por zero dá 0; `sqrt` de negativo dá 0; qualquer resultado não finito vira 0.
 * Assim uma forma de altura zero vira um caminho degenerado, nunca `NaN` no SVG.
 * Os cálculos são em ponto flutuante (sem truncar para EMU inteiro).
 */
import { GeometryFormulaError } from './errors.ts';
import type { OoxmlGuide, PresetValue } from './types.ts';

/** Número de argumentos de cada operador (os 17 do ECMA-376). */
export const FORMULA_ARITY: Readonly<Record<string, number>> = {
  '*/': 3,
  '+-': 3,
  '+/': 3,
  '?:': 3,
  abs: 1,
  at2: 2,
  cat2: 3,
  cos: 2,
  max: 2,
  min: 2,
  mod: 3,
  pin: 3,
  sat2: 3,
  sin: 2,
  sqrt: 1,
  tan: 2,
  val: 1,
};

/** 1/60 000 de grau → radianos. */
export const ANGLE_UNIT_TO_RAD = Math.PI / (180 * 60000);

/** Constantes angulares embutidas (1/60 000 de grau). */
const ANGLE_CONSTANTS: Readonly<Record<string, number>> = {
  cd2: 10800000,
  cd4: 5400000,
  cd8: 2700000,
  '3cd4': 16200000,
  '3cd8': 8100000,
  '5cd8': 13500000,
  '7cd8': 18900000,
};

/** Divisores das guias embutidas `wdN`, `hdN`, `ssdN`. */
const W_DIVISORS = [2, 3, 4, 5, 6, 8, 10, 12, 32] as const;
const H_DIVISORS = [2, 3, 4, 5, 6, 8, 10, 12, 32] as const;
const SS_DIVISORS = [2, 4, 6, 8, 16, 32] as const;

/**
 * Guias embutidas para uma forma `w × h` (mesma unidade de `w`/`h`): `w h l t r b hc vc ss ls`,
 * `wd2…wd32`, `hd2…hd32`, `ssd2…ssd32` e as constantes angulares `cd2 cd4 cd8 3cd4 3cd8 5cd8 7cd8`.
 * (O ECMA-376 lista um subconjunto destas; as extras não colidem com nada que o PowerPoint grave.)
 */
export function builtinGuides(w: number, h: number): Map<string, number> {
  const ss = Math.min(w, h);
  const env = new Map<string, number>([
    ['w', w],
    ['h', h],
    ['l', 0],
    ['t', 0],
    ['r', w],
    ['b', h],
    ['hc', w / 2],
    ['vc', h / 2],
    ['ss', ss],
    ['ls', Math.max(w, h)],
  ]);
  for (const d of W_DIVISORS) env.set(`wd${d}`, w / d);
  for (const d of H_DIVISORS) env.set(`hd${d}`, h / d);
  for (const d of SS_DIVISORS) env.set(`ssd${d}`, ss / d);
  for (const [k, v] of Object.entries(ANGLE_CONSTANTS)) env.set(k, v);
  return env;
}

/** Nomes de todas as guias embutidas. */
export const BUILTIN_GUIDE_NAMES: ReadonlySet<string> = new Set(builtinGuides(1, 1).keys());

const NUMBER_RE = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;

/** O texto é um literal numérico OOXML (`-8333`, `21600`)? */
export function isNumericToken(token: string): boolean {
  return NUMBER_RE.test(token);
}

/** Fórmula já separada em operador e argumentos (números ou nomes de guia). */
export interface CompiledFormula {
  readonly op: string;
  readonly args: readonly PresetValue[];
  /** Argumentos além da aridade, IGNORADOS (o próprio XML do ECMA-376 tem `+- xH 0 dxB 0`). */
  readonly extra: readonly string[];
  /** Texto original (para mensagens de erro). */
  readonly src: string;
}

/**
 * Separa e valida uma fórmula (`"+- w 0 adj"`). Lança `GeometryFormulaError` para operador
 * desconhecido ou argumentos de menos. Argumentos A MAIS são ignorados, como fazem o
 * PowerPoint e as outras implementações: o `presetShapeDefinitions.xml` oficial traz
 * `+- xH 0 dxB 0` (4 argumentos) nas setas circulares.
 */
export function compileFormula(fmla: string): CompiledFormula {
  const tokens = fmla.trim().split(/\s+/);
  const op = tokens[0] ?? '';
  const arity = Object.hasOwn(FORMULA_ARITY, op) ? FORMULA_ARITY[op] : undefined;
  if (arity === undefined) throw new GeometryFormulaError('operador de fórmula desconhecido', fmla);
  if (tokens.length - 1 < arity) {
    throw new GeometryFormulaError(`operador "${op}" espera ${arity} argumento(s)`, fmla);
  }
  const args = tokens.slice(1, 1 + arity).map((t) => (isNumericToken(t) ? Number(t) : t));
  return { op, args, extra: tokens.slice(1 + arity), src: fmla };
}

/** Valor de um argumento/coordenada: literal ou guia já definida. Lança `GeometryFormulaError`. */
export function resolveValue(value: PresetValue, env: ReadonlyMap<string, number>, context?: string): number {
  if (typeof value === 'number') return value;
  if (isNumericToken(value)) return Number(value);
  const v = env.get(value);
  if (v === undefined) throw new GeometryFormulaError(`guia desconhecida "${value}"`, context ?? value);
  return v;
}

function div(n: number, d: number): number {
  return d === 0 ? 0 : n / d;
}

/** Aplica um operador a argumentos numéricos (sem validação de aridade). */
export function applyFormula(op: string, a: readonly number[]): number {
  const x = a[0] ?? 0;
  const y = a[1] ?? 0;
  const z = a[2] ?? 0;
  let v: number;
  switch (op) {
    case '*/':
      v = div(x * y, z);
      break;
    case '+-':
      v = x + y - z;
      break;
    case '+/':
      v = div(x + y, z);
      break;
    case '?:':
      v = x > 0 ? y : z;
      break;
    case 'abs':
      v = Math.abs(x);
      break;
    case 'at2':
      v = Math.atan2(y, x) / ANGLE_UNIT_TO_RAD;
      break;
    case 'cat2':
      v = x * Math.cos(Math.atan2(z, y));
      break;
    case 'cos':
      v = x * Math.cos(y * ANGLE_UNIT_TO_RAD);
      break;
    case 'max':
      v = Math.max(x, y);
      break;
    case 'min':
      v = Math.min(x, y);
      break;
    case 'mod':
      v = Math.sqrt(x * x + y * y + z * z);
      break;
    case 'pin':
      v = y < x ? x : y > z ? z : y;
      break;
    case 'sat2':
      v = x * Math.sin(Math.atan2(z, y));
      break;
    case 'sin':
      v = x * Math.sin(y * ANGLE_UNIT_TO_RAD);
      break;
    case 'sqrt':
      v = Math.sqrt(Math.max(0, x));
      break;
    case 'tan':
      v = x * Math.tan(y * ANGLE_UNIT_TO_RAD);
      break;
    case 'val':
      v = x;
      break;
    default:
      throw new GeometryFormulaError('operador de fórmula desconhecido', op);
  }
  return Number.isFinite(v) ? v : 0;
}

/** Avalia uma fórmula compilada no ambiente dado. */
export function evaluateFormula(f: CompiledFormula, env: ReadonlyMap<string, number>): number {
  return applyFormula(
    f.op,
    f.args.map((arg) => resolveValue(arg, env, f.src)),
  );
}

/**
 * Avalia uma lista de guias (operadores mul-div, `+-`, `+/`, `?:`, `abs`, `at2`, `cat2`, `cos`,
 * `max`, `min`, `mod`, `pin`, `sat2`, `sin`, `sqrt`, `tan`, `val`) na ordem, com as
 * variáveis embutidas (`w`, `h`, `l`, `t`, `r`, `b`, `hc`, `vc`, `ss`, `ls`, `wd2`…`hd10`,
 * `cd2`, `cd4`, `3cd4`, `cd8`, `3cd8`, `5cd8`, `7cd8`). Ângulos em 1/60 000 de grau, como no XML.
 *
 * As embutidas são derivadas de `vars.w`/`vars.h` (quando os dois existem); `vars` pode
 * sobrepor qualquer nome. Uma guia só enxerga as embutidas, `vars` e as guias ANTERIORES
 * (a mesma ordem do PowerPoint); repetir um nome sobrescreve o valor anterior.
 * Devolve o ambiente completo (embutidas + `vars` + guias). Lança `GeometryFormulaError`.
 */
export function evaluateGuides(
  guides: readonly OoxmlGuide[],
  vars: Readonly<Record<string, number>>,
): Record<string, number> {
  const w = vars['w'];
  const h = vars['h'];
  const env = typeof w === 'number' && typeof h === 'number' ? builtinGuides(w, h) : new Map<string, number>();
  for (const [k, v] of Object.entries(vars)) env.set(k, v);
  for (const g of guides) env.set(g.name, evaluateFormula(compileFormula(g.fmla), env));
  return Object.fromEntries(env);
}
