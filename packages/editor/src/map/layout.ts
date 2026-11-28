/**
 * LAYOUT EM CAMADAS do Mapa do Jogo (F6, L09 — F6_DESENHO §D5.5) — PURO (sem DOM), sem dependência nova, testável
 * no Node e usado DENTRO do Worker do mapa (`map.worker.ts`). Determinístico: a mesma entrada (IDs na ordem do
 * projeto + arestas) dá sempre as mesmas posições.
 *
 * 1. **Condensação de ciclos**: componentes fortemente conexos (Tarjan, iterativo); dentro de um componente com
 *    mais de um bloco, a profundidade é a distância (busca em largura) a partir da ENTRADA dele: o INÍCIO do jogo ou
 *    de um capítulo (`entries`, o selo Início) que estiver nele; senão o 1º bloco, na ordem do projeto, que recebe uma
 *    aresta de fora; sem nenhuma, o 1º bloco do componente. (Sem a preferência pelo início, o JANTAR — a história
 *    inteira num ciclo de 147 blocos — começava no meio do mapa, com 38 blocos do mesmo ciclo acima do Início.)
 * 2. **Camadas pelo caminho mais longo** no grafo condensado (acíclico): camada do componente = maior (camada +
 *    altura) entre os anteriores; camada do bloco = a do componente + a profundidade dele. Toda aresta entre
 *    componentes diferentes DESCE.
 * 3. **Ordem por baricentro**: a ordem inicial de cada camada é a do projeto; varreduras alternadas (para baixo
 *    pelos anteriores, para cima pelos seguintes) ordenam pela média das posições (centralizadas) dos vizinhos já
 *    na outra direção; empate = a ordem anterior (ordenação estável).
 * 4. **Coordenadas sem sobreposição**: em cada camada, x desejado = média dos x dos anteriores (descendo) e depois
 *    dos seguintes (subindo); a ordem é mantida com a distância mínima `w + gapX` por REGRESSÃO ISOTÔNICA (pool
 *    adjacent violators — o x mais perto do desejado que respeita a ordem e a distância). Camadas separadas por
 *    `h + gapY`. Nenhuma caixa encosta em outra (conferido pelos testes).
 */

export interface LayoutEdge {
  readonly from: string;
  readonly to: string;
}

export interface LayoutOptions {
  /** Caixa do bloco (px do mapa). */
  readonly nodeW: number;
  readonly nodeH: number;
  /** Folga horizontal entre dois blocos da mesma camada. */
  readonly gapX: number;
  /** Folga vertical entre camadas (espaço para as setas e os rótulos). */
  readonly gapY: number;
  /** Pares de varreduras do baricentro (para baixo + para cima). */
  readonly sweeps: number;
}

export const DEFAULT_LAYOUT: LayoutOptions = { nodeW: 220, nodeH: 84, gapX: 36, gapY: 72, sweeps: 4 };

export interface MapLayout {
  /** Canto superior esquerdo de cada bloco. */
  readonly pos: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
  /** Camada (0 = em cima) de cada bloco. */
  readonly layer: Readonly<Record<string, number>>;
  /** Blocos de cada camada, da esquerda para a direita. */
  readonly layers: readonly (readonly string[])[];
  /** Tamanho total (px do mapa). */
  readonly width: number;
  readonly height: number;
  /** Componente (ciclo condensado) de cada bloco — o índice do componente na ordem topológica. */
  readonly component: Readonly<Record<string, number>>;
}

/** Componentes fortemente conexos (Tarjan iterativo). Devolve o índice do componente de cada vértice. */
function stronglyConnected(n: number, succ: readonly (readonly number[])[]): number[] {
  const index = new Array<number>(n).fill(-1);
  const low = new Array<number>(n).fill(0);
  const onStack = new Array<boolean>(n).fill(false);
  const comp = new Array<number>(n).fill(-1);
  const stack: number[] = [];
  let counter = 0;
  let comps = 0;
  for (let root = 0; root < n; root++) {
    if (index[root] !== -1) continue;
    // pilha de chamadas: [vértice, próximo filho a visitar]
    const calls: [number, number][] = [[root, 0]];
    index[root] = low[root] = counter++;
    stack.push(root);
    onStack[root] = true;
    while (calls.length) {
      const top = calls[calls.length - 1] as [number, number];
      const v = top[0];
      const list = succ[v] as readonly number[];
      if (top[1] < list.length) {
        const w = list[top[1]++] as number;
        if (index[w] === -1) {
          index[w] = low[w] = counter++;
          stack.push(w);
          onStack[w] = true;
          calls.push([w, 0]);
        } else if (onStack[w]) low[v] = Math.min(low[v] as number, index[w] as number);
        continue;
      }
      calls.pop();
      const parent = calls[calls.length - 1];
      if (parent) low[parent[0]] = Math.min(low[parent[0]] as number, low[v] as number);
      if (low[v] === index[v]) {
        for (;;) {
          const w = stack.pop() as number;
          onStack[w] = false;
          comp[w] = comps;
          if (w === v) break;
        }
        comps++;
      }
    }
  }
  return comp;
}

/**
 * Posições mais perto de `desired` com `x[i+1] ≥ x[i] + sep` (ordem mantida): regressão isotônica de
 * `desired[i] − i·sep` (pool adjacent violators), somando `i·sep` de volta.
 */
export function placeInOrder(desired: readonly number[], sep: number): number[] {
  const blocks: { sum: number; count: number }[] = [];
  for (let i = 0; i < desired.length; i++) {
    blocks.push({ sum: (desired[i] as number) - i * sep, count: 1 });
    while (blocks.length >= 2) {
      const b = blocks[blocks.length - 1] as { sum: number; count: number };
      const a = blocks[blocks.length - 2] as { sum: number; count: number };
      if (a.sum / a.count <= b.sum / b.count) break;
      a.sum += b.sum;
      a.count += b.count;
      blocks.pop();
    }
  }
  const out: number[] = [];
  for (const b of blocks) {
    const v = b.sum / b.count;
    for (let k = 0; k < b.count; k++) out.push(v + out.length * sep);
  }
  return out;
}

const mean = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length;

/**
 * Layout em camadas (ver o topo do arquivo). `ids` na ordem do projeto; arestas para fora de `ids` são ignoradas;
 * `entries` = os blocos onde o jogo ou um capítulo começa (a raiz preferida do ciclo que os contém).
 */
export function layoutMap(
  ids: readonly string[],
  edges: readonly LayoutEdge[],
  options: Partial<LayoutOptions> = {},
  entries: ReadonlySet<string> = new Set(),
): MapLayout {
  const o: LayoutOptions = { ...DEFAULT_LAYOUT, ...options };
  const n = ids.length;
  const at = new Map<string, number>(ids.map((id, i) => [id, i] as const));
  // vizinhos sem repetição nem laço, em ordem de projeto (determinismo)
  const succSet: Set<number>[] = Array.from({ length: n }, () => new Set());
  const predSet: Set<number>[] = Array.from({ length: n }, () => new Set());
  for (const e of edges) {
    const a = at.get(e.from);
    const b = at.get(e.to);
    if (a === undefined || b === undefined || a === b) continue;
    (succSet[a] as Set<number>).add(b);
    (predSet[b] as Set<number>).add(a);
  }
  const succ = succSet.map((s) => [...s].sort((x, y) => x - y));
  const pred = predSet.map((s) => [...s].sort((x, y) => x - y));

  // --- 1. componentes e profundidade dentro de cada um ------------------------------------------------
  const comp = stronglyConnected(n, succ);
  const members = new Map<number, number[]>();
  for (let v = 0; v < n; v++) {
    const list = members.get(comp[v] as number) ?? [];
    list.push(v);
    members.set(comp[v] as number, list);
  }
  const depth = new Array<number>(n).fill(0);
  const height = new Map<number, number>();
  for (const [c, list] of members) {
    if (list.length === 1) {
      height.set(c, 1);
      continue;
    }
    // `list` já está em ordem de projeto (vértices visitados em ordem crescente)
    const entry =
      list.find((v) => entries.has(ids[v] as string)) ??
      list.find((v) => (pred[v] as number[]).some((p) => comp[p] !== c)) ??
      (list[0] as number);
    const seen = new Set<number>([entry]);
    const queue = [entry];
    depth[entry] = 0;
    let max = 0;
    for (let qi = 0; qi < queue.length; qi++) {
      const v = queue[qi] as number;
      for (const w of succ[v] as number[]) {
        if (comp[w] !== c || seen.has(w)) continue;
        seen.add(w);
        depth[w] = (depth[v] as number) + 1;
        max = Math.max(max, depth[w] as number);
        queue.push(w);
      }
    }
    height.set(c, max + 1);
  }

  // --- 2. camadas pelo caminho mais longo no grafo condensado (Kahn com prioridade = 1º vértice) ---------
  const compSucc = new Map<number, Set<number>>();
  const indeg = new Map<number, number>();
  for (const c of members.keys()) {
    compSucc.set(c, new Set());
    indeg.set(c, 0);
  }
  for (let v = 0; v < n; v++)
    for (const w of succ[v] as number[]) {
      const a = comp[v] as number;
      const b = comp[w] as number;
      if (a === b || (compSucc.get(a) as Set<number>).has(b)) continue;
      (compSucc.get(a) as Set<number>).add(b);
      indeg.set(b, (indeg.get(b) as number) + 1);
    }
  const firstOf = (c: number): number => (members.get(c) as number[])[0] as number;
  const ready = [...members.keys()].filter((c) => indeg.get(c) === 0).sort((a, b) => firstOf(a) - firstOf(b));
  const compLayer = new Map<number, number>();
  for (const c of members.keys()) compLayer.set(c, 0);
  const topo: number[] = [];
  while (ready.length) {
    const c = ready.shift() as number;
    topo.push(c);
    const base = (compLayer.get(c) as number) + (height.get(c) as number);
    const next: number[] = [];
    for (const d of compSucc.get(c) as Set<number>) {
      compLayer.set(d, Math.max(compLayer.get(d) as number, base));
      const k = (indeg.get(d) as number) - 1;
      indeg.set(d, k);
      if (k === 0) next.push(d);
    }
    if (next.length) {
      ready.push(...next);
      ready.sort((a, b) => firstOf(a) - firstOf(b));
    }
  }
  const topoIndex = new Map<number, number>(topo.map((c, i) => [c, i] as const));
  const layerOf = new Array<number>(n);
  let layerCount = 0;
  for (let v = 0; v < n; v++) {
    layerOf[v] = (compLayer.get(comp[v] as number) as number) + (depth[v] as number);
    layerCount = Math.max(layerCount, (layerOf[v] as number) + 1);
  }

  // --- 3. ordem por baricentro ----------------------------------------------------------------------
  const layers: number[][] = Array.from({ length: layerCount }, () => []);
  for (let v = 0; v < n; v++) (layers[layerOf[v] as number] as number[]).push(v);
  const slot = new Array<number>(n).fill(0); // posição centralizada na camada
  const renumber = (L: number[]): void => {
    const mid = (L.length - 1) / 2;
    L.forEach((v, i) => (slot[v] = i - mid));
  };
  layers.forEach(renumber);
  const reorder = (L: number[], neighbors: readonly (readonly number[])[], above: boolean): void => {
    const lv = layerOf[L[0] as number] as number;
    const key = new Map<number, number>();
    for (const v of L) {
      const ns = (neighbors[v] as number[]).filter((w) =>
        above ? (layerOf[w] as number) < lv : (layerOf[w] as number) > lv,
      );
      key.set(v, ns.length ? mean(ns.map((w) => slot[w] as number)) : (slot[v] as number));
    }
    const before = new Map<number, number>(L.map((v, i) => [v, i] as const));
    L.sort(
      (a, b) =>
        (key.get(a) as number) - (key.get(b) as number) || (before.get(a) as number) - (before.get(b) as number),
    );
    renumber(L);
  };
  for (let s = 0; s < o.sweeps; s++) {
    for (let l = 1; l < layerCount; l++) reorder(layers[l] as number[], pred, true);
    for (let l = layerCount - 2; l >= 0; l--) reorder(layers[l] as number[], succ, false);
  }
  for (let l = 1; l < layerCount; l++) reorder(layers[l] as number[], pred, true);

  // --- 4. coordenadas -------------------------------------------------------------------------------
  const sep = o.nodeW + o.gapX;
  const x = new Array<number>(n).fill(0);
  const place = (L: number[], neighbors: readonly (readonly number[])[], above: boolean, blend: number): void => {
    const lv = layerOf[L[0] as number] as number;
    const desired = L.map((v) => {
      const ns = (neighbors[v] as number[]).filter((w) =>
        above ? (layerOf[w] as number) < lv : (layerOf[w] as number) > lv,
      );
      const free = (slot[v] as number) * sep;
      const want = ns.length ? mean(ns.map((w) => x[w] as number)) : blend < 1 ? (x[v] as number) : free;
      return blend * want + (1 - blend) * (x[v] as number);
    });
    const placed = placeInOrder(desired, sep);
    L.forEach((v, i) => (x[v] = placed[i] as number));
  };
  // primeira descida: sem vizinho acima = a vaga centralizada
  for (let l = 0; l < layerCount; l++) place(layers[l] as number[], pred, true, 1);
  // subida: puxa cada bloco para o meio dos seguintes (metade do caminho), sem desfazer a ordem
  for (let l = layerCount - 2; l >= 0; l--) place(layers[l] as number[], succ, false, 0.5);
  // descida final: os seguintes se acomodam embaixo dos anteriores já ajustados
  for (let l = 1; l < layerCount; l++) place(layers[l] as number[], pred, true, 0.5);

  let minX = Infinity;
  let maxX = -Infinity;
  for (let v = 0; v < n; v++) {
    minX = Math.min(minX, x[v] as number);
    maxX = Math.max(maxX, x[v] as number);
  }
  if (!n) minX = maxX = 0;
  const pos: Record<string, { x: number; y: number }> = {};
  const layer: Record<string, number> = {};
  const component: Record<string, number> = {};
  for (let v = 0; v < n; v++) {
    const id = ids[v] as string;
    // inteiros: o mesmo layout em qualquer máquina (nada de 0,1 + 0,2 na comparação)
    pos[id] = { x: Math.round((x[v] as number) - minX), y: (layerOf[v] as number) * (o.nodeH + o.gapY) };
    layer[id] = layerOf[v] as number;
    component[id] = topoIndex.get(comp[v] as number) as number;
  }
  return {
    pos,
    layer,
    layers: layers.map((L) => L.map((v) => ids[v] as string)),
    width: n ? Math.round(maxX - minX) + o.nodeW : 0,
    height: layerCount ? layerCount * (o.nodeH + o.gapY) - o.gapY : 0,
    component,
  };
}
