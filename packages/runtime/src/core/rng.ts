/**
 * RNG com semente (regra do projeto: todo sorteio é reprodutível).
 * sfc32 + semente por hash cyrb128. Estado serializável (vai para o save).
 * `int(a, b)` é UNIFORME — corrige o `RandomInt` do VBA, que usava `Round`.
 */

export interface Rng {
  /** Real em [0, 1). */
  next(): number;
  /** Inteiro uniforme em [min, max] (inclusivo). */
  int(min: number, max: number): number;
  /** Elemento aleatório (lança se vazio). */
  pick<T>(items: readonly T[]): T;
  /** Estado serializado (`hhhhhhhh-hhhhhhhh-hhhhhhhh-hhhhhhhh`). */
  state(): string;
}

function cyrb128(str: string): [number, number, number, number] {
  let h1 = 1779033703;
  let h2 = 3144134277;
  let h3 = 1013904242;
  let h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

function fromWords(words: [number, number, number, number]): Rng {
  let [a, b, c, d] = words;
  const next = (): number => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  return {
    next,
    int(min, max) {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      if (hi < lo) throw new RangeError(`Intervalo vazio: [${min}, ${max}]`);
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    pick(items) {
      if (items.length === 0) throw new RangeError('pick em lista vazia');
      return items[Math.floor(next() * items.length)] as (typeof items)[number];
    },
    state() {
      return [a, b, c, d].map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('-');
    },
  };
}

/** Cria um RNG a partir de uma semente qualquer (texto ou número). */
export function createRng(seed: string | number): Rng {
  const rng = fromWords(cyrb128(String(seed)));
  // descarta os primeiros valores (aquecimento do sfc32)
  for (let i = 0; i < 15; i++) rng.next();
  return rng;
}

/** Restaura um RNG a partir de `Rng.state()`. */
export function restoreRng(state: string): Rng {
  const parts = state.split('-').map((h) => Number.parseInt(h, 16));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) throw new Error(`Estado de RNG inválido: ${state}`);
  return fromWords(parts as [number, number, number, number]);
}
