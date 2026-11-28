/**
 * Alcançabilidade de MUITAS origens de uma vez (regiões de `call`): componentes fortemente
 * conexas (Tarjan iterativo) + programação dinâmica com conjuntos de bits na condensação.
 * Custo O(V + E · V/32), em vez de uma busca por chamado (O(chamados · E)).
 */
import type { SlideId } from '@vnbobo/format';

export class ReachIndex {
  readonly #pos: ReadonlyMap<SlideId, number>;
  readonly #ids: readonly SlideId[];
  readonly #comp: Int32Array;
  readonly #reach: Uint32Array[];

  /** `ids` na ordem do projeto; `adj[i]` = vizinhos (índices) de `ids[i]`. */
  constructor(ids: readonly SlideId[], pos: ReadonlyMap<SlideId, number>, adj: readonly (readonly number[])[]) {
    this.#ids = ids;
    this.#pos = pos;
    const n = ids.length;
    const words = Math.max(1, Math.ceil(n / 32));
    const { comp, count } = tarjan(n, adj);
    this.#comp = comp;
    // Tarjan numera as componentes em ordem topológica REVERSA: sucessores antes
    const members: number[][] = Array.from({ length: count }, () => []);
    for (let v = 0; v < n; v++) members[comp[v] as number]?.push(v);
    this.#reach = new Array<Uint32Array>(count);
    for (let c = 0; c < count; c++) {
      const bits = new Uint32Array(words);
      for (const v of members[c] ?? []) {
        bits[v >>> 5] = (bits[v >>> 5] as number) | (1 << (v & 31));
        for (const w of adj[v] ?? []) {
          const cw = comp[w] as number;
          if (cw === c) continue;
          const other = this.#reach[cw] as Uint32Array;
          for (let k = 0; k < words; k++) bits[k] = (bits[k] as number) | (other[k] as number);
        }
      }
      this.#reach[c] = bits;
    }
  }

  #bits(from: SlideId): Uint32Array | undefined {
    const i = this.#pos.get(from);
    return i === undefined ? undefined : this.#reach[this.#comp[i] as number];
  }

  /** `to` é alcançável de `from` (inclusive `from === to`)? */
  has(from: SlideId, to: SlideId): boolean {
    const bits = this.#bits(from);
    const j = this.#pos.get(to);
    if (!bits || j === undefined) return false;
    return (((bits[j >>> 5] as number) >>> (j & 31)) & 1) === 1;
  }

  /** Alcançáveis de `from`, na ordem do projeto. */
  members(from: SlideId): SlideId[] {
    const out: SlideId[] = [];
    this.#scan(from, (id) => {
      out.push(id);
      return false;
    });
    return out;
  }

  /** Primeiro alcançável (ordem do projeto) que satisfaz `pred`. */
  find(from: SlideId, pred: (id: SlideId) => boolean): SlideId | undefined {
    let found: SlideId | undefined;
    this.#scan(from, (id) => {
      if (!pred(id)) return false;
      found = id;
      return true;
    });
    return found;
  }

  #scan(from: SlideId, visit: (id: SlideId) => boolean): void {
    const bits = this.#bits(from);
    if (!bits) return;
    for (let k = 0; k < bits.length; k++) {
      let word = bits[k] as number;
      while (word !== 0) {
        const low = word & -word;
        const j = k * 32 + (31 - Math.clz32(low));
        word ^= low;
        if (visit(this.#ids[j] as SlideId)) return;
      }
    }
  }
}

/** Componentes fortemente conexas (Tarjan, sem recursão). */
function tarjan(n: number, adj: readonly (readonly number[])[]): { comp: Int32Array; count: number } {
  const index = new Int32Array(n).fill(-1);
  const low = new Int32Array(n);
  const onStack = new Uint8Array(n);
  const comp = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  let next = 0;
  let count = 0;
  for (let s = 0; s < n; s++) {
    if (index[s] !== -1) continue;
    const work: number[] = [s];
    const iter: number[] = [0];
    index[s] = low[s] = next++;
    stack.push(s);
    onStack[s] = 1;
    while (work.length > 0) {
      const top = work.length - 1;
      const v = work[top] as number;
      const nbrs = adj[v] ?? [];
      const i = iter[top] as number;
      if (i < nbrs.length) {
        iter[top] = i + 1;
        const w = nbrs[i] as number;
        if (index[w] === -1) {
          index[w] = low[w] = next++;
          stack.push(w);
          onStack[w] = 1;
          work.push(w);
          iter.push(0);
        } else if (onStack[w] === 1) low[v] = Math.min(low[v] as number, index[w] as number);
        continue;
      }
      work.pop();
      iter.pop();
      if (work.length > 0) {
        const u = work[work.length - 1] as number;
        low[u] = Math.min(low[u] as number, low[v] as number);
      }
      if (low[v] === index[v]) {
        let w: number;
        do {
          w = stack.pop() as number;
          onStack[w] = 0;
          comp[w] = count;
        } while (w !== v);
        count++;
      }
    }
  }
  return { comp, count };
}
