/**
 * Caches de expressões e modelos (as listas de ações e as condições rodam muitas vezes) e as conversões JSON ↔
 * `ExprValue` do núcleo. PURO. Extraído de `actions.ts` na F8 (S1, extração mecânica — nada mudou): o intérprete
 * (`actions.ts`) e o contexto de expressões (`eval-functions.ts`) usam o MESMO cache. Interno (fora do barril
 * `core/index.ts`); dono: o arquiteto de plantão.
 */
import {
  compileExpr,
  parseTemplate,
  renderTemplate,
  type CompiledExpr,
  type EvalContext,
  type ExprValue,
  type JsonValue,
  type TemplatePart,
} from '@vnbobo/format';

const CACHE_LIMIT = 4096;
const exprCache = new Map<string, CompiledExpr>();
const templateCache = new Map<string, TemplatePart[]>();

function cached<T>(cache: Map<string, T>, key: string, make: (k: string) => T): T {
  let v = cache.get(key);
  if (v === undefined) {
    v = make(key);
    if (cache.size >= CACHE_LIMIT) cache.clear();
    cache.set(key, v);
  }
  return v;
}

/** Avalia `src` no contexto (a expressão compilada fica no cache). */
export function evaluate(src: string, ctx: EvalContext): ExprValue {
  return cached(exprCache, src, compileExpr).evaluate(ctx);
}

/** Interpola o modelo `{…}` no contexto (o modelo analisado fica no cache). */
export function interpolateCached(src: string, ctx: EvalContext): string {
  return renderTemplate(cached(templateCache, src, parseTemplate), ctx);
}

/** `ExprValue` → JSON (listas viram arrays mutáveis). */
export function toJson(v: ExprValue): JsonValue {
  return Array.isArray(v) ? (v as readonly ExprValue[]).map(toJson) : (v as JsonValue);
}

/** JSON → `ExprValue` (objetos não existem na linguagem: viram `null`). */
export function toExpr(v: JsonValue | undefined): ExprValue {
  if (v === undefined || v === null) return null;
  if (Array.isArray(v)) return v.map(toExpr);
  if (typeof v === 'object') return null;
  return v;
}
