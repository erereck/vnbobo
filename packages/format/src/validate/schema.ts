/**
 * Mini-biblioteca de validação em tempo de execução (sem dependências).
 *
 * Cada `Validator<T>` carrega um tipo fantasma INVARIANTE: `object<Slide>({...})` só
 * compila se o formato descrever EXATAMENTE os campos de `Slide` com validadores do tipo
 * certo (opcionais via `optional()`). Assim tipos TS e validador nunca divergem.
 */
import type { JsonObject, JsonValue } from '../types/common.ts';

export interface Issue {
  /** Caminho no JSON, ex. `$.slides[3].objects[0].fill.color`. */
  path: string;
  message: string;
  severity: 'error' | 'warning';
  /**
   * F8: código ESTÁVEL de alguns problemas da integridade (`INTEGRITY_CODES`: `title.notLauncher`, `theme.font`,
   * `theme.lowContrast`), para o editor/verificador darem título e ajuda. Ausente = sem código (os de antes).
   */
  code?: string;
}

export interface Validator<T> {
  /** Descrição curta para mensagens (pt-BR). */
  readonly desc: string;
  check(value: unknown, path: string, issues: Issue[]): void;
  /** Fantasma invariante (nunca existe em runtime). */
  readonly _type?: (t: T) => T;
}

function mk<T>(desc: string, check: (value: unknown, path: string, issues: Issue[]) => void): Validator<T> {
  return { desc, check };
}

function err(issues: Issue[], path: string, message: string): void {
  issues.push({ path, message, severity: 'error' });
}

function typeOf(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  return typeof v;
}

export function string(opts: { pattern?: RegExp; min?: number; max?: number; desc?: string } = {}): Validator<string> {
  const desc = opts.desc ?? 'texto';
  return mk(desc, (v, path, issues) => {
    if (typeof v !== 'string') return err(issues, path, `esperado ${desc}, veio ${typeOf(v)}`);
    if (opts.min !== undefined && v.length < opts.min) err(issues, path, `${desc} curto demais (mín. ${opts.min})`);
    if (opts.max !== undefined && v.length > opts.max) err(issues, path, `${desc} longo demais (máx. ${opts.max})`);
    if (opts.pattern && !opts.pattern.test(v)) err(issues, path, `${desc} inválido: ${JSON.stringify(v)}`);
  });
}

export function number(opts: { min?: number; max?: number; int?: boolean; desc?: string } = {}): Validator<number> {
  const desc = opts.desc ?? 'número';
  return mk(desc, (v, path, issues) => {
    if (typeof v !== 'number' || !Number.isFinite(v))
      return err(issues, path, `esperado ${desc} finito, veio ${typeOf(v)}`);
    if (opts.int && !Number.isInteger(v)) err(issues, path, `esperado inteiro, veio ${v}`);
    if (opts.min !== undefined && v < opts.min) err(issues, path, `${desc} ${v} < mínimo ${opts.min}`);
    if (opts.max !== undefined && v > opts.max) err(issues, path, `${desc} ${v} > máximo ${opts.max}`);
  });
}

export function boolean(): Validator<boolean> {
  return mk('booleano', (v, path, issues) => {
    if (typeof v !== 'boolean') err(issues, path, `esperado booleano, veio ${typeOf(v)}`);
  });
}

export function literal<const T extends readonly (string | number | boolean)[]>(...values: T): Validator<T[number]> {
  const desc = values.map((x) => JSON.stringify(x)).join(' | ');
  return mk(desc, (v, path, issues) => {
    if (!values.includes(v as T[number])) err(issues, path, `esperado ${desc}, veio ${JSON.stringify(v)}`);
  });
}

export function nullValue(): Validator<null> {
  return mk('null', (v, path, issues) => {
    if (v !== null) err(issues, path, `esperado null, veio ${typeOf(v)}`);
  });
}

export function array<T>(item: Validator<T>, opts: { min?: number; max?: number } = {}): Validator<T[]> {
  return mk(`lista de ${item.desc}`, (v, path, issues) => {
    if (!Array.isArray(v)) return err(issues, path, `esperado lista, veio ${typeOf(v)}`);
    if (opts.min !== undefined && v.length < opts.min) err(issues, path, `lista com menos de ${opts.min} itens`);
    if (opts.max !== undefined && v.length > opts.max) err(issues, path, `lista com mais de ${opts.max} itens`);
    v.forEach((x, i) => item.check(x, `${path}[${i}]`, issues));
  });
}

type TupleValidators<T extends readonly unknown[]> = { [K in keyof T]: Validator<T[K]> };

export function tuple<T extends readonly unknown[]>(...items: TupleValidators<T>): Validator<T> {
  const vs = items as readonly Validator<unknown>[];
  return mk(`tupla[${vs.length}]`, (v, path, issues) => {
    if (!Array.isArray(v)) return err(issues, path, `esperado tupla, veio ${typeOf(v)}`);
    if (v.length !== vs.length) return err(issues, path, `esperado ${vs.length} itens, veio ${v.length}`);
    vs.forEach((iv, i) => iv.check(v[i], `${path}[${i}]`, issues));
  });
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function record<T>(value: Validator<T>, key?: Validator<string>): Validator<Record<string, T>> {
  return mk(`mapa de ${value.desc}`, (v, path, issues) => {
    if (!isPlainObject(v)) return err(issues, path, `esperado objeto, veio ${typeOf(v)}`);
    for (const [k, x] of Object.entries(v)) {
      const p = `${path}[${JSON.stringify(k)}]`;
      key?.check(k, p, issues);
      value.check(x, p, issues);
    }
  });
}

/** Formato de objeto: cada chave de T (inclusive opcionais) com validador do tipo exato. */
export type Shape<T> = { [K in keyof T]-?: Validator<T[K]> };

const OPTIONAL = Symbol('optional');
type MaybeOptional = Validator<unknown> & { [OPTIONAL]?: true };

export function optional<T>(inner: Validator<T>): Validator<T | undefined> {
  const out = mk<T | undefined>(`${inner.desc}?`, (v, path, issues) => {
    if (v !== undefined) inner.check(v, path, issues);
  }) as Validator<T | undefined> & { [OPTIONAL]?: true };
  out[OPTIONAL] = true;
  return out;
}

export function nullable<T>(inner: Validator<T>): Validator<T | null> {
  return mk(`${inner.desc} | null`, (v, path, issues) => {
    if (v !== null) inner.check(v, path, issues);
  });
}

export interface ObjectOptions {
  /** O que fazer com chaves desconhecidas. Padrão `warn` (pega erros de digitação sem quebrar compatibilidade). */
  unknownKeys?: 'warn' | 'error' | 'ignore';
}

export function object<T>(desc: string, shape: Shape<T>, opts: ObjectOptions = {}): Validator<T> {
  const entries = Object.entries(shape) as [string, MaybeOptional][];
  const known = new Set(entries.map(([k]) => k));
  const unknownKeys = opts.unknownKeys ?? 'warn';
  return mk(desc, (v, path, issues) => {
    if (!isPlainObject(v)) return err(issues, path, `esperado ${desc} (objeto), veio ${typeOf(v)}`);
    for (const [k, val] of entries) {
      const has = Object.hasOwn(v, k);
      if (!has || v[k] === undefined) {
        if (!val[OPTIONAL]) err(issues, `${path}.${k}`, `campo obrigatório ausente em ${desc}`);
        continue;
      }
      val.check(v[k], `${path}.${k}`, issues);
    }
    if (unknownKeys !== 'ignore') {
      for (const k of Object.keys(v)) {
        if (!known.has(k)) {
          issues.push({
            path: `${path}.${k}`,
            message: `campo desconhecido em ${desc}`,
            severity: unknownKeys === 'error' ? 'error' : 'warning',
          });
        }
      }
    }
  });
}

function isValidator(x: unknown): x is Validator<unknown> {
  return typeof x === 'object' && x !== null && typeof (x as Validator<unknown>).check === 'function';
}

/**
 * União discriminada por um campo literal (`type`, `kind`, `do`, `op`).
 * O mapa precisa cobrir TODAS as variantes (exaustividade verificada pelo compilador).
 * Cada valor pode ser um `Shape` (vira `object()` tipado pela variante — preferível) ou
 * um `Validator` pronto (quando precisa de `refine`).
 */
export function tagged<T extends Record<K, string>, K extends string>(
  desc: string,
  key: K,
  map: { [V in T[K]]: Shape<Extract<T, Record<K, V>>> | Validator<Extract<T, Record<K, V>>> },
): Validator<T> {
  const table: Record<string, Validator<unknown>> = {};
  for (const [tag, def] of Object.entries(map as Record<string, unknown>)) {
    table[tag] = isValidator(def) ? def : object<unknown>(`${desc} "${tag}"`, def as Shape<unknown>);
  }
  const allowed = Object.keys(table);
  return mk(desc, (v, path, issues) => {
    if (!isPlainObject(v)) return err(issues, path, `esperado ${desc} (objeto), veio ${typeOf(v)}`);
    const tag = v[key];
    if (typeof tag !== 'string' || !Object.hasOwn(table, tag)) {
      return err(
        issues,
        `${path}.${key}`,
        `${desc}: "${key}" deve ser um de ${allowed.join(', ')}; veio ${JSON.stringify(tag)}`,
      );
    }
    (table[tag] as Validator<unknown>).check(v, path, issues);
  });
}

/** União de 2 a 4 alternativas não discriminadas: passa se UMA passar sem erros. */
export function union<A, B>(desc: string, a: Validator<A>, b: Validator<B>): Validator<A | B>;
export function union<A, B, C>(desc: string, a: Validator<A>, b: Validator<B>, c: Validator<C>): Validator<A | B | C>;
export function union<A, B, C, D>(
  desc: string,
  a: Validator<A>,
  b: Validator<B>,
  c: Validator<C>,
  d: Validator<D>,
): Validator<A | B | C | D>;
export function union(desc: string, ...options: Validator<unknown>[]): Validator<unknown> {
  return mk(desc, (v, path, issues) => {
    let best: Issue[] | null = null;
    for (const o of options) {
      const local: Issue[] = [];
      o.check(v, path, local);
      if (!local.some((i) => i.severity === 'error')) {
        issues.push(...local);
        return;
      }
      if (!best || local.length < best.length) best = local;
    }
    err(issues, path, `não corresponde a ${desc}`);
    if (best) issues.push(...best.map((i) => ({ ...i, message: `(alternativa mais próxima) ${i.message}` })));
  });
}

/** Validador recursivo. `desc` é fixo para não forçar a avaliação antes da hora. */
export function lazy<T>(desc: string, f: () => Validator<T>): Validator<T> {
  let cached: Validator<T> | null = null;
  const get = (): Validator<T> => (cached ??= f());
  return { desc, check: (v, path, issues) => get().check(v, path, issues) };
}

/** Acrescenta uma checagem semântica (retorne mensagem de erro ou `null`). */
export function refine<T>(
  inner: Validator<T>,
  check: (v: T) => string | null,
  severity: Issue['severity'] = 'error',
): Validator<T> {
  return mk(inner.desc, (v, path, issues) => {
    const before = issues.filter((i) => i.severity === 'error').length;
    inner.check(v, path, issues);
    if (issues.filter((i) => i.severity === 'error').length !== before) return;
    const msg = check(v as T);
    if (msg) issues.push({ path, message: msg, severity });
  });
}

/** Validador escrito à mão (para formatos não expressáveis pelos combinadores). */
export function custom<T>(desc: string, check: (value: unknown, path: string, issues: Issue[]) => void): Validator<T> {
  return mk(desc, check);
}

function checkJson(v: unknown, path: string, issues: Issue[], depth: number): void {
  if (depth > 64) return err(issues, path, 'JSON aninhado demais');
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) err(issues, path, 'número não finito');
    return;
  }
  if (Array.isArray(v)) return v.forEach((x, i) => checkJson(x, `${path}[${i}]`, issues, depth + 1));
  if (isPlainObject(v)) {
    for (const [k, x] of Object.entries(v)) checkJson(x, `${path}.${k}`, issues, depth + 1);
    return;
  }
  err(issues, path, `não é JSON (${typeOf(v)})`);
}

export function json(): Validator<JsonValue> {
  return mk('JSON', (v, path, issues) => checkJson(v, path, issues, 0));
}

export function jsonObject(): Validator<JsonObject> {
  return mk('objeto JSON', (v, path, issues) => {
    if (!isPlainObject(v)) return err(issues, path, `esperado objeto, veio ${typeOf(v)}`);
    checkJson(v, path, issues, 0);
  });
}

export type ValidationResult<T> =
  { ok: true; value: T; warnings: Issue[] } | { ok: false; errors: Issue[]; warnings: Issue[] };

/** Roda um validador e separa erros de avisos. */
export function run<T>(validator: Validator<T>, value: unknown, root = '$'): ValidationResult<T> {
  const issues: Issue[] = [];
  validator.check(value, root, issues);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  return errors.length ? { ok: false, errors, warnings } : { ok: true, value: value as T, warnings };
}
