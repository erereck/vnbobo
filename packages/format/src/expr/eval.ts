/**
 * Avaliador da linguagem de expressões. Puro e determinístico: aleatoriedade e
 * variáveis vêm do contexto (o runtime fornece RNG com semente).
 *
 * REGRAS DE TIPO
 * - Aritmética (`- * / % ^`) só com números; `+` soma números OU concatena se um lado for
 *   string (números formatados por `formatValue`). Divisão por zero → erro.
 * - `==`/`!=`: igualdade estrita, profunda para listas; tipos diferentes → diferentes.
 * - `< <= > >=`: números com números ou strings com strings; senão erro.
 * - Falsos: `false`, `null`, `0`, `NaN`, `""`, `[]`. Todo o resto é verdadeiro.
 * - `and`/`or` curto-circuitam e devolvem BOOLEANO.
 * - Erros lançam `ExprEvalError`; quem chama decide (o runtime registra e usa `null`/`false`).
 *
 * FUNÇÕES EMBUTIDAS (não podem ser sobrescritas pelo contexto)
 *   matemática: abs ceil floor round trunc sign sqrt exp ln log10 sin cos tan asin acos atan
 *               atan2(y,x) sinh cosh tanh deg(rad) rad(deg) min(...) max(...) clamp(x,lo,hi)
 *   aleatório:  rand(x) → real em [0,x) (PowerPoint)  |  rand(a,b) → inteiro uniforme em [a,b]
 *   conversão:  int(x) num(x) str(x) bool(x)
 *   texto:      len(s) lower(s) upper(s) trim(s) contains(s,sub) startsWith(s,p) endsWith(s,p)
 *   listas:     len(l) has(l,item) count(l) indexOf(l,item) at(l,i) (contains também aceita lista)
 * Constantes: `pi`, `e`.
 * Funções do contexto (`EvalContext.functions`), ex. no runtime: `visited("ep1.s262")`,
 * `table("cartas","CartaA","dano")`, `chapter()`.
 */
import { EXPR_LIMITS, ExprEvalError, type ExprAst, type ExprValue } from './ast.ts';
import { parseExpr } from './parser.ts';

export interface EvalContext {
  /** Valor de uma variável/identificador; `undefined` = desconhecido (erro). */
  get(name: string): ExprValue | undefined;
  /** Funções extras do ambiente (não sobrescrevem as embutidas). */
  functions?: Readonly<Record<string, (...args: ExprValue[]) => ExprValue>>;
  /** Fonte de aleatoriedade em [0,1) — OBRIGATÓRIA se a expressão usar `rand`. */
  random?: () => number;
}

export function isTruthy(v: ExprValue): boolean {
  if (v === null || v === false) return false;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (typeof v === 'string') return v.length > 0;
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

/** Acima disto `v * 1e9` passa de 2^53 e o arredondamento por multiplicação inventa casas. */
const SCALED_SAFE = Number.MAX_SAFE_INTEGER / 1e9;

/**
 * Formata um valor para texto (interpolação, `str()`, concatenação). Número: até 9 casas (esconde o ruído do
 * binário: `0.1 + 0.2` → `"0.3"`), sem `-0`.
 * W17 (codigo-10): o inteiro sai ele mesmo e, com |v| ≥ 2^53/1e9 (~9 milhões), as 9 casas saem do valor decimal
 * EXATO (`toFixed`) — multiplicar por 1e9 passava de 2^53 e inventava casas (`9876543210` → `"9876543209.999998"`,
 * `1915206709.25` → `"1915206709.2499998"`). Abaixo disso a conta é a de antes (o mesmo texto, dígito a dígito).
 */
export function formatValue(v: ExprValue): string {
  if (v === null) return '';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return String(v);
    // Todo número ≥ 2^53 é inteiro: o `toFixed` só vê |v| < 2^53 (< 1e21, notação fixa).
    const r = Number.isInteger(v) ? v : Math.abs(v) < SCALED_SAFE ? Math.round(v * 1e9) / 1e9 : Number(v.toFixed(9));
    return String(Object.is(r, -0) ? 0 : r);
  }
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return v;
  return v.map(formatValue).join(', ');
}

export function valuesEqual(a: ExprValue, b: ExprValue): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => valuesEqual(x, b[i] as ExprValue));
  }
  return a === b;
}

function typeName(v: ExprValue): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'lista';
  return typeof v === 'number' ? 'número' : typeof v === 'string' ? 'texto' : 'booleano';
}

function num(v: ExprValue, fn: string): number {
  if (typeof v !== 'number') throw new ExprEvalError(`${fn}: esperado número, veio ${typeName(v)}`);
  return v;
}

function str(v: ExprValue, fn: string): string {
  if (typeof v !== 'string') throw new ExprEvalError(`${fn}: esperado texto, veio ${typeName(v)}`);
  return v;
}

function list(v: ExprValue, fn: string): readonly ExprValue[] {
  if (!Array.isArray(v)) throw new ExprEvalError(`${fn}: esperado lista, veio ${typeName(v)}`);
  return v;
}

function arity(name: string, args: readonly ExprValue[], min: number, max = min): void {
  if (args.length < min || args.length > max) {
    throw new ExprEvalError(
      `${name}: esperado ${min === max ? min : `${min}..${max}`} argumento(s), veio ${args.length}`,
    );
  }
}

type Builtin = (args: readonly ExprValue[], ctx: EvalContext) => ExprValue;

function math1(name: string, f: (x: number) => number): Builtin {
  return (a) => {
    arity(name, a, 1);
    return f(num(a[0] as ExprValue, name));
  };
}

export const BUILTIN_FUNCTIONS: Readonly<Record<string, Builtin>> = {
  abs: math1('abs', Math.abs),
  ceil: math1('ceil', Math.ceil),
  floor: math1('floor', Math.floor),
  round: math1('round', Math.round),
  trunc: math1('trunc', Math.trunc),
  sign: math1('sign', Math.sign),
  sqrt: math1('sqrt', Math.sqrt),
  exp: math1('exp', Math.exp),
  ln: math1('ln', Math.log),
  log10: math1('log10', Math.log10),
  sin: math1('sin', Math.sin),
  cos: math1('cos', Math.cos),
  tan: math1('tan', Math.tan),
  asin: math1('asin', Math.asin),
  acos: math1('acos', Math.acos),
  atan: math1('atan', Math.atan),
  sinh: math1('sinh', Math.sinh),
  cosh: math1('cosh', Math.cosh),
  tanh: math1('tanh', Math.tanh),
  deg: math1('deg', (x) => (x * 180) / Math.PI),
  rad: math1('rad', (x) => (x * Math.PI) / 180),
  atan2: (a) => {
    arity('atan2', a, 2);
    return Math.atan2(num(a[0] as ExprValue, 'atan2'), num(a[1] as ExprValue, 'atan2'));
  },
  min: (a) => {
    if (a.length === 0) throw new ExprEvalError('min: sem argumentos');
    return Math.min(...a.map((x) => num(x, 'min')));
  },
  max: (a) => {
    if (a.length === 0) throw new ExprEvalError('max: sem argumentos');
    return Math.max(...a.map((x) => num(x, 'max')));
  },
  clamp: (a) => {
    arity('clamp', a, 3);
    const [x, lo, hi] = a.map((v) => num(v, 'clamp')) as [number, number, number];
    return Math.min(hi, Math.max(lo, x));
  },
  rand: (a, ctx) => {
    arity('rand', a, 1, 2);
    if (!ctx.random) throw new ExprEvalError('rand: contexto sem RNG (o runtime deve fornecer um com semente)');
    if (a.length === 1) return ctx.random() * num(a[0] as ExprValue, 'rand');
    const lo = Math.ceil(num(a[0] as ExprValue, 'rand'));
    const hi = Math.floor(num(a[1] as ExprValue, 'rand'));
    if (hi < lo) throw new ExprEvalError('rand: intervalo vazio');
    return lo + Math.floor(ctx.random() * (hi - lo + 1));
  },
  int: (a) => {
    arity('int', a, 1);
    const v = a[0] as ExprValue;
    if (typeof v === 'number') return Math.trunc(v);
    if (typeof v === 'string') {
      const n = Number.parseInt(v.trim(), 10);
      return Number.isNaN(n) ? null : n;
    }
    if (typeof v === 'boolean') return v ? 1 : 0;
    return null;
  },
  num: (a) => {
    arity('num', a, 1);
    const v = a[0] as ExprValue;
    if (typeof v === 'number') return v;
    if (typeof v === 'string') {
      const t = v.trim().replace(',', '.');
      const n = t === '' ? Number.NaN : Number(t);
      return Number.isNaN(n) ? null : n;
    }
    if (typeof v === 'boolean') return v ? 1 : 0;
    return null;
  },
  str: (a) => {
    arity('str', a, 1);
    return formatValue(a[0] as ExprValue);
  },
  bool: (a) => {
    arity('bool', a, 1);
    return isTruthy(a[0] as ExprValue);
  },
  len: (a) => {
    arity('len', a, 1);
    const v = a[0] as ExprValue;
    if (typeof v === 'string' || Array.isArray(v)) return v.length;
    throw new ExprEvalError(`len: esperado texto ou lista, veio ${typeName(v)}`);
  },
  lower: (a) => {
    arity('lower', a, 1);
    return str(a[0] as ExprValue, 'lower').toLowerCase();
  },
  upper: (a) => {
    arity('upper', a, 1);
    return str(a[0] as ExprValue, 'upper').toUpperCase();
  },
  trim: (a) => {
    arity('trim', a, 1);
    return str(a[0] as ExprValue, 'trim').trim();
  },
  contains: (a) => {
    arity('contains', a, 2);
    const h = a[0] as ExprValue;
    if (Array.isArray(h)) return h.some((x) => valuesEqual(x, a[1] as ExprValue));
    return str(h, 'contains').includes(str(a[1] as ExprValue, 'contains'));
  },
  startsWith: (a) => {
    arity('startsWith', a, 2);
    return str(a[0] as ExprValue, 'startsWith').startsWith(str(a[1] as ExprValue, 'startsWith'));
  },
  endsWith: (a) => {
    arity('endsWith', a, 2);
    return str(a[0] as ExprValue, 'endsWith').endsWith(str(a[1] as ExprValue, 'endsWith'));
  },
  has: (a) => {
    arity('has', a, 2);
    return list(a[0] as ExprValue, 'has').some((x) => valuesEqual(x, a[1] as ExprValue));
  },
  count: (a) => {
    arity('count', a, 1);
    return list(a[0] as ExprValue, 'count').length;
  },
  indexOf: (a) => {
    arity('indexOf', a, 2);
    return list(a[0] as ExprValue, 'indexOf').findIndex((x) => valuesEqual(x, a[1] as ExprValue));
  },
  at: (a) => {
    arity('at', a, 2);
    const l = list(a[0] as ExprValue, 'at');
    const i = Math.trunc(num(a[1] as ExprValue, 'at'));
    return l[i < 0 ? l.length + i : i] ?? null;
  },
  // F7 (W15 — pedido 3 da L07): o ⌫ de um dígito do Teclado de senha (`left(v, len(v) - 1)`). Texto: as mesmas
  // unidades do `len` (UTF-16); lista: os itens.
  left: (a) => {
    arity('left', a, 2);
    const v = a[0] as ExprValue;
    const n = Math.max(0, Math.trunc(num(a[1] as ExprValue, 'left')) || 0);
    if (typeof v === 'string' || Array.isArray(v)) return v.slice(0, n);
    throw new ExprEvalError(`left: esperado texto ou lista, veio ${typeName(v)}`);
  },
  slice: (a) => {
    arity('slice', a, 2, 3);
    const v = a[0] as ExprValue;
    const start = Math.trunc(num(a[1] as ExprValue, 'slice')) || 0;
    const end = a.length > 2 ? Math.trunc(num(a[2] as ExprValue, 'slice')) || 0 : undefined;
    if (typeof v === 'string' || Array.isArray(v)) return v.slice(start, end);
    throw new ExprEvalError(`slice: esperado texto ou lista, veio ${typeName(v)}`);
  },
  // F8 (S0 marco 1; FORMATO §9): os itens da lista como texto (`formatValue` de cada um), com o separador
  join: (a) => {
    arity('join', a, 2);
    const l = list(a[0] as ExprValue, 'join');
    const sep = str(a[1] as ExprValue, 'join');
    return l.map(formatValue).join(sep);
  },
};

export const BUILTIN_CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E };

function arith(op: string, l: ExprValue, r: ExprValue): ExprValue {
  if (op === '+') {
    if (typeof l === 'string' || typeof r === 'string') {
      const s = formatValue(l) + formatValue(r);
      if (s.length > EXPR_LIMITS.maxStringLength) throw new ExprEvalError('Texto grande demais');
      return s;
    }
  }
  const a = num(l, op);
  const b = num(r, op);
  switch (op) {
    case '+':
      return a + b;
    case '-':
      return a - b;
    case '*':
      return a * b;
    case '/':
      if (b === 0) throw new ExprEvalError('Divisão por zero');
      return a / b;
    case '%':
      if (b === 0) throw new ExprEvalError('Divisão por zero');
      return a % b;
    case '^':
      return a ** b;
    default:
      throw new ExprEvalError(`Operador desconhecido ${op}`);
  }
}

function compare(op: string, l: ExprValue, r: ExprValue): boolean {
  if (typeof l === 'number' && typeof r === 'number') {
    return op === '<' ? l < r : op === '<=' ? l <= r : op === '>' ? l > r : l >= r;
  }
  if (typeof l === 'string' && typeof r === 'string') {
    return op === '<' ? l < r : op === '<=' ? l <= r : op === '>' ? l > r : l >= r;
  }
  throw new ExprEvalError(`Não dá para comparar ${typeName(l)} com ${typeName(r)}`);
}

export function evaluateAst(ast: ExprAst, ctx: EvalContext): ExprValue {
  switch (ast.k) {
    case 'num':
      return ast.v;
    case 'str':
      return ast.v;
    case 'bool':
      return ast.v;
    case 'null':
      return null;
    case 'list': {
      if (ast.items.length > EXPR_LIMITS.maxListLength) throw new ExprEvalError('Lista grande demais');
      return ast.items.map((i) => evaluateAst(i, ctx));
    }
    case 'id': {
      const v = ctx.get(ast.name);
      if (v !== undefined) return v;
      const c = BUILTIN_CONSTANTS[ast.name];
      if (c !== undefined) return c;
      throw new ExprEvalError(`Variável desconhecida "${ast.name}"`);
    }
    case 'call': {
      const args = ast.args.map((a) => evaluateAst(a, ctx));
      const b = BUILTIN_FUNCTIONS[ast.name];
      if (b) return b(args, ctx);
      const f = ctx.functions?.[ast.name];
      if (f) return f(...args);
      throw new ExprEvalError(`Função desconhecida "${ast.name}"`);
    }
    case 'un': {
      const v = evaluateAst(ast.arg, ctx);
      if (ast.op === '!') return !isTruthy(v);
      const n = num(v, ast.op);
      return ast.op === '-' ? -n : n;
    }
    case 'and':
      return isTruthy(evaluateAst(ast.l, ctx)) && isTruthy(evaluateAst(ast.r, ctx));
    case 'or':
      return isTruthy(evaluateAst(ast.l, ctx)) || isTruthy(evaluateAst(ast.r, ctx));
    case 'cond':
      return isTruthy(evaluateAst(ast.c, ctx)) ? evaluateAst(ast.t, ctx) : evaluateAst(ast.f, ctx);
    case 'bin': {
      const l = evaluateAst(ast.l, ctx);
      const r = evaluateAst(ast.r, ctx);
      switch (ast.op) {
        case '==':
          return valuesEqual(l, r);
        case '!=':
          return !valuesEqual(l, r);
        case '<':
        case '<=':
        case '>':
        case '>=':
          return compare(ast.op, l, r);
        default:
          return arith(ast.op, l, r);
      }
    }
  }
}

/** Expressão compilada (analisada uma vez, avaliada muitas — ex. a cada quadro de animação). */
export interface CompiledExpr {
  readonly source: string;
  readonly ast: ExprAst;
  evaluate(ctx: EvalContext): ExprValue;
}

export function compileExpr(source: string): CompiledExpr {
  const ast = parseExpr(source);
  return { source, ast, evaluate: (ctx) => evaluateAst(ast, ctx) };
}

/** Atalho: analisa e avalia. Lança `ExprSyntaxError` ou `ExprEvalError`. */
export function evalExpr(source: string, ctx: EvalContext): ExprValue {
  return evaluateAst(parseExpr(source), ctx);
}

/** Contexto simples a partir de um objeto de variáveis (testes, ferramentas). */
export function contextFromRecord(
  vars: Readonly<Record<string, ExprValue>>,
  extra: Omit<EvalContext, 'get'> = {},
): EvalContext {
  return { ...extra, get: (name) => (Object.hasOwn(vars, name) ? vars[name] : undefined) };
}
