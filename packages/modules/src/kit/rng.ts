/**
 * Sorteios sobre o RNG do jogo (com semente — `ctx.rand`, que vai para o save) ou qualquer fonte com
 * `float()` em [0, 1). Puro e determinístico para uma mesma sequência.
 *
 * `uniformInt` é o PADRÃO (DECISOES #10: "RandomInt uniforme"). `vbaRandomInt` reproduz o `RandomInt`
 * do BetterVB — `Round(Rnd * (max - min) + min)`, arredondamento BANCÁRIO — em que os extremos têm
 * METADE da chance dos do meio (com 3 opções: 25/50/25 %). Use só na variante `original`.
 */
import { createRng } from '@vnbobo/runtime/core';

/** Fonte de aleatoriedade (o `ctx.rand` serve). */
export interface RandLike {
  /** Real em [0, 1). */
  float(): number;
}

/** Inteiro uniforme em [min, max] (inclusivo; aceita min > max trocando). */
export function uniformInt(r: RandLike, min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  if (hi < lo) throw new RangeError(`Intervalo vazio: [${min}, ${max}]`);
  return lo + Math.min(hi - lo, Math.floor(r.float() * (hi - lo + 1)));
}

/** Arredondamento do VBA (`Round`): meio vai para o PAR. */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x);
  const d = x - f;
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return f % 2 === 0 ? f : f + 1;
}

/**
 * `RandomInt(min, max)` do BetterVB (variante `original`): `Round(Rnd * (max - min) + min)`. Funciona
 * também com min > max (o Bird do ep2 sorteia `RandomInt(-20, -394)`).
 */
export function vbaRandomInt(r: RandLike, min: number, max: number): number {
  return roundHalfEven(r.float() * (max - min) + min);
}

/** Verdadeiro com probabilidade `p` (0..1). */
export function chance(r: RandLike, p: number): boolean {
  return r.float() < p;
}

/** Elemento uniforme (lança se vazio). Itens repetidos pesam mais (o deck do inimigo). */
export function pick<T>(r: RandLike, items: readonly T[]): T {
  if (!items.length) throw new RangeError('pick em lista vazia');
  return items[uniformInt(r, 0, items.length - 1)] as T;
}

/** Elemento com peso (pesos ≤ 0 nunca saem; lança se nenhum peso positivo). */
export function pickWeighted<T>(r: RandLike, items: readonly T[], weight: (item: T) => number): T {
  let total = 0;
  for (const it of items) total += Math.max(0, weight(it));
  if (total <= 0) throw new RangeError('pickWeighted sem peso positivo');
  let x = r.float() * total;
  for (const it of items) {
    const w = Math.max(0, weight(it));
    if (x < w) return it;
    x -= w;
  }
  return items.findLast((it) => weight(it) > 0) as T;
}

/** Cópia embaralhada (Fisher–Yates). */
export function shuffle<T>(r: RandLike, items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = uniformInt(r, 0, i);
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** Fonte com semente para TESTES e simulações puras (a mesma do runtime: `createRng`). */
export function seededRand(seed: string | number): RandLike & { int(min: number, max: number): number } {
  const rng = createRng(seed);
  return { float: () => rng.next(), int: (a, b) => rng.int(a, b) };
}
