/**
 * LABIRINTO DE HOVER — dá para passar com um DEDO de verdade? (puro; dono: G5). O bot (`bot.ts`) prova que
 * existe caminho; aqui se mede QUANTA precisão ele exige, numa GRADE do labirinto (o que o hover acerta em cada
 * nó: caminho, parede ou alvo — vinda da mesma sonda do bot):
 *
 * - `wallDistance`: distância (pt) de cada nó até a parede mais próxima (transformada de distância EXATA);
 * - `corridorBottleneck`: a maior folga r tal que existe caminho da zona de início ao alvo com tudo a ≥ r de
 *   parede (o caminho "mais largo"); a largura útil do corredor no gargalo é ~2r;
 * - `centreline`: o traçado de quem mira o MEIO do corredor (custo que foge da parede) até o centro do alvo;
 * - `dragSuccess`: Monte Carlo COM SEMENTE de um arrasto por esse traçado com um erro lateral suave (processo de
 *   Ornstein-Uhlenbeck no comprimento do arco: desvio-padrão `sigma`, correlação `corr`) — fração que chega ao
 *   alvo sem encostar em parede (a regra do runtime: o 1º objeto de hover em que o ponto entra);
 * - `erodeWalls`: a mesma grade com uma TOLERÂNCIA de toque (a parede só conta a mais de `t` pt da borda dela) —
 *   para medir propostas de entrada sem mudar o runtime.
 * Tudo em pt do palco; a conversão para px de tela é de quem chama (Android 800×360: 1 pt = 0,667 px).
 */
import type { Rect } from '@vnbobo/format';
import type { Point } from '../kit/collide.ts';
import type { RandLike } from '../kit/rng.ts';
import type { MazeProbe } from './bot.ts';
import { inZone } from './rules.ts';

/** Nó da grade: caminho livre, parede (hover que não é alvo) ou alvo. */
export const MAZE_CELL = { path: 0, wall: 1, goal: 2 } as const;

/** Grade do labirinto: nós em (c·step, r·step), `cols` × `rows`, `cells[r·cols + c]` ∈ `MAZE_CELL`. */
export interface MazeGrid {
  step: number;
  cols: number;
  rows: number;
  cells: Uint8Array;
}

/**
 * Amostra a sonda nos nós da grade do palco. `ignore` = objetos que contam como caminho (ex.: o que se MOVE —
 * o fantasma do 143 —, medido à parte).
 */
export function mazeGrid(
  stage: { w: number; h: number },
  step: number,
  probe: MazeProbe,
  isGoal: (id: string) => boolean,
  ignore: (id: string) => boolean = () => false,
): MazeGrid {
  const cols = Math.floor(stage.w / step) + 1;
  const rows = Math.floor(stage.h / step) + 1;
  const cells = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const id = probe(c * step, r * step);
      cells[r * cols + c] = id === null || ignore(id) ? MAZE_CELL.path : isGoal(id) ? MAZE_CELL.goal : MAZE_CELL.wall;
    }
  return { step, cols, rows, cells };
}

/** Nó mais próximo de um ponto (pt), ou -1 fora da grade. */
export function cellAt(g: MazeGrid, x: number, y: number): number {
  const c = Math.round(x / g.step);
  const r = Math.round(y / g.step);
  return c < 0 || r < 0 || c >= g.cols || r >= g.rows ? -1 : r * g.cols + c;
}

/** Tipo do nó mais próximo do ponto; fora da grade = caminho (o hover não acerta nada fora do palco). */
export function cellKind(g: MazeGrid, x: number, y: number): number {
  const i = cellAt(g, x, y);
  return i < 0 ? MAZE_CELL.path : (g.cells[i] as number);
}

const BIG = 1e12;

/**
 * Transformada de distância 1-D exata (Felzenszwalb & Huttenlocher), in place sobre `f` (distâncias ao
 * quadrado; "sem fonte" = `BIG`, finito, para a conta das parábolas não dar `NaN`).
 */
function edt1d(f: Float64Array, n: number, v: Int32Array, z: Float64Array, d: Float64Array): void {
  const s = (q: number, p: number): number => ((f[q] as number) + q * q - ((f[p] as number) + p * p)) / (2 * q - 2 * p);
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let x = s(q, v[k] as number);
    while (x <= (z[k] as number)) {
      k--;
      x = s(q, v[k] as number);
    }
    k++;
    v[k] = q;
    z[k] = x;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while ((z[k + 1] as number) < q) k++;
    const vk = v[k] as number;
    d[q] = (q - vk) * (q - vk) + (f[vk] as number);
  }
  for (let q = 0; q < n; q++) f[q] = d[q] as number;
}

/** Distância (pt) de cada nó até o nó mais próximo que satisfaz `source` (euclidiana exata na grade). */
export function distanceTo(g: MazeGrid, source: (kind: number) => boolean): Float64Array {
  const out = new Float64Array(g.cols * g.rows);
  for (let i = 0; i < out.length; i++) out[i] = source(g.cells[i] as number) ? 0 : BIG;
  const n = Math.max(g.cols, g.rows);
  const f = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  const d = new Float64Array(n);
  for (let r = 0; r < g.rows; r++) {
    for (let c = 0; c < g.cols; c++) f[c] = out[r * g.cols + c] as number;
    edt1d(f, g.cols, v, z, d);
    for (let c = 0; c < g.cols; c++) out[r * g.cols + c] = f[c] as number;
  }
  for (let c = 0; c < g.cols; c++) {
    for (let r = 0; r < g.rows; r++) f[r] = out[r * g.cols + c] as number;
    edt1d(f, g.rows, v, z, d);
    for (let r = 0; r < g.rows; r++) out[r * g.cols + c] = f[r] as number;
  }
  for (let i = 0; i < out.length; i++)
    out[i] = (out[i] as number) >= BIG ? Infinity : Math.sqrt(out[i] as number) * g.step;
  return out;
}

/** Distância (pt) de cada nó até a PAREDE mais próxima. */
export function wallDistance(g: MazeGrid): Float64Array {
  return distanceTo(g, (k) => k === MAZE_CELL.wall);
}

/** Nós de CAMINHO dentro da zona de início (bordas incluídas — a regra do runtime). */
export function startCells(g: MazeGrid, zone: readonly Rect[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < g.cells.length; i++)
    if (g.cells[i] === MAZE_CELL.path && inZone(zone, (i % g.cols) * g.step, Math.floor(i / g.cols) * g.step))
      out.push(i);
  return out;
}

/** Fila de prioridade mínima (heap binário) de pares (chave, nó). */
class MinHeap {
  private readonly keys: number[] = [];
  private readonly ids: number[] = [];
  get size(): number {
    return this.keys.length;
  }
  push(key: number, id: number): void {
    const { keys, ids } = this;
    keys.push(key);
    ids.push(id);
    let j = keys.length - 1;
    while (j > 0) {
      const p = (j - 1) >> 1;
      if ((keys[p] as number) <= key) break;
      keys[j] = keys[p] as number;
      ids[j] = ids[p] as number;
      j = p;
    }
    keys[j] = key;
    ids[j] = id;
  }
  /** Remove o menor; devolve [chave, nó]. */
  pop(): [number, number] {
    const { keys, ids } = this;
    const top: [number, number] = [keys[0] as number, ids[0] as number];
    const k = keys.pop() as number;
    const id = ids.pop() as number;
    const n = keys.length;
    if (n > 0) {
      let j = 0;
      for (;;) {
        const l = 2 * j + 1;
        if (l >= n) break;
        const r = l + 1;
        const m = r < n && (keys[r] as number) < (keys[l] as number) ? r : l;
        if ((keys[m] as number) >= k) break;
        keys[j] = keys[m] as number;
        ids[j] = ids[m] as number;
        j = m;
      }
      keys[j] = k;
      ids[j] = id;
    }
    return top;
  }
}

/** Vizinhança de 8 (dc, dr, comprimento em células). */
const N8: readonly (readonly [number, number, number])[] = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

function forNeighbours(g: MazeGrid, i: number, fn: (j: number, len: number) => void): void {
  const c = i % g.cols;
  const r = Math.floor(i / g.cols);
  for (const [dc, dr, len] of N8) {
    const cc = c + dc;
    const rr = r + dr;
    if (cc < 0 || rr < 0 || cc >= g.cols || rr >= g.rows) continue;
    const j = rr * g.cols + cc;
    if (g.cells[j] !== MAZE_CELL.wall) fn(j, len);
  }
}

/**
 * Folga do GARGALO (pt): o maior r tal que existe caminho de um nó de início até um nó do alvo passando só por
 * nós a ≥ r de parede (Dijkstra de "caminho mais largo"). 0 = não há caminho.
 */
export function corridorBottleneck(g: MazeGrid, dist: Float64Array, starts: readonly number[]): number {
  const best = new Float64Array(g.cells.length).fill(-1);
  const heap = new MinHeap();
  for (const s of starts) {
    best[s] = dist[s] as number;
    heap.push(-(dist[s] as number), s);
  }
  while (heap.size) {
    const [k, i] = heap.pop();
    const w = -k;
    if (w < (best[i] as number)) continue;
    if (g.cells[i] === MAZE_CELL.goal) return w;
    forNeighbours(g, i, (j) => {
      const nw = g.cells[j] === MAZE_CELL.goal ? w : Math.min(w, dist[j] as number);
      if (nw > (best[j] as number)) {
        best[j] = nw;
        heap.push(-nw, j);
      }
    });
  }
  return 0;
}

export interface CentrelineOptions {
  /**
   * Quanto o traçado foge da parede: custo de cada passo = comprimento × (1 + (`clearanceWeight` / folga)⁴).
   * Padrão 30 pt (o traçado fica no meio de corredores de até ~60 pt).
   */
  clearanceWeight?: number;
  /** Média móvel (nós de cada lado) antes de reamostrar. Padrão 2. */
  smooth?: number;
  /** Reamostragem do traçado (pt). Padrão 1. */
  sample?: number;
}

/**
 * Traçado de quem mira o MEIO do corredor: da zona de início até o 1º nó do alvo (Dijkstra com custo que foge
 * da parede), suavizado, continuando até o CENTRO do alvo (o dedo mira o alvo, não a borda dele). `null` = sem
 * caminho.
 */
export function centreline(
  g: MazeGrid,
  dist: Float64Array,
  starts: readonly number[],
  opts: CentrelineOptions = {},
): Point[] | null {
  const C = opts.clearanceWeight ?? 30;
  const cost = new Float64Array(g.cells.length).fill(Infinity);
  const prev = new Int32Array(g.cells.length).fill(-1);
  const heap = new MinHeap();
  for (const s of starts) {
    cost[s] = 0;
    heap.push(0, s);
  }
  let end = -1;
  while (heap.size) {
    const [k, i] = heap.pop();
    if (k > (cost[i] as number)) continue;
    if (g.cells[i] === MAZE_CELL.goal) {
      end = i;
      break;
    }
    forNeighbours(g, i, (j, len) => {
      const clr = Math.max(g.step / 4, dist[j] as number);
      const nk = k + len * g.step * (1 + (C / clr) ** 4);
      if (nk < (cost[j] as number)) {
        cost[j] = nk;
        prev[j] = i;
        heap.push(nk, j);
      }
    });
  }
  if (end < 0) return null;
  const raw: Point[] = [];
  for (let i = end; i >= 0; i = prev[i] as number)
    raw.push({ x: (i % g.cols) * g.step, y: Math.floor(i / g.cols) * g.step });
  raw.reverse();
  // centro do alvo (os nós do alvo ligados ao nó de chegada)
  const goal = goalCentre(g, end);
  raw.push(goal);
  return smoothResample(raw, opts.smooth ?? 2, opts.sample ?? 1);
}

/** Centro (média dos nós) da região de alvo ligada ao nó `from` (vizinhança de 4). */
function goalCentre(g: MazeGrid, from: number): Point {
  const seen = new Set<number>([from]);
  const queue = [from];
  let sx = 0;
  let sy = 0;
  for (let h = 0; h < queue.length; h++) {
    const i = queue[h] as number;
    const c = i % g.cols;
    const r = Math.floor(i / g.cols);
    sx += c;
    sy += r;
    for (const [dc, dr] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const cc = c + dc;
      const rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= g.cols || rr >= g.rows) continue;
      const j = rr * g.cols + cc;
      if (!seen.has(j) && g.cells[j] === MAZE_CELL.goal) {
        seen.add(j);
        queue.push(j);
      }
    }
  }
  return { x: (sx / queue.length) * g.step, y: (sy / queue.length) * g.step };
}

function smoothResample(pts: readonly Point[], win: number, sample: number): Point[] {
  const sm = pts.map((p, i) => {
    if (i === 0 || i === pts.length - 1) return p;
    let x = 0;
    let y = 0;
    let n = 0;
    for (let k = Math.max(0, i - win); k <= Math.min(pts.length - 1, i + win); k++) {
      x += (pts[k] as Point).x;
      y += (pts[k] as Point).y;
      n++;
    }
    return { x: x / n, y: y / n };
  });
  const out: Point[] = [sm[0] as Point];
  for (let i = 1; i < sm.length; i++) {
    const a = sm[i - 1] as Point;
    const b = sm[i] as Point;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / sample));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

/** Menor folga (pt) ao longo do traçado, antes de entrar no alvo. */
export function pathClearance(g: MazeGrid, dist: Float64Array, path: readonly Point[]): number {
  let min = Infinity;
  for (const p of path) {
    const i = cellAt(g, p.x, p.y);
    if (i < 0) continue;
    if (g.cells[i] === MAZE_CELL.goal) break;
    min = Math.min(min, dist[i] as number);
  }
  return min;
}

/** Erro lateral do dedo: desvio-padrão e correlação (pt de arco) do processo de Ornstein-Uhlenbeck. */
export interface DragNoise {
  sigma: number;
  /** Comprimento de correlação (pt). Padrão 30. */
  corr?: number;
}

/** Normal padrão (Box-Muller) do sorteio com semente. */
function gauss(r: RandLike): number {
  const u = Math.max(1e-12, r.float());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r.float());
}

/**
 * UM arrasto pelo traçado (amostrado como veio — `centreline` reamostra a 1 pt) com erro lateral: o 1º nó que
 * não é caminho decide (`goal` | `wall`); acabou o traçado sem alvo = `end`.
 */
export function noisyDrag(g: MazeGrid, path: readonly Point[], noise: DragNoise, r: RandLike): 'goal' | 'wall' | 'end' {
  const corr = noise.corr ?? 30;
  let off = noise.sigma > 0 ? gauss(r) * noise.sigma : 0;
  for (let i = 0; i < path.length; i++) {
    const p = path[i] as Point;
    const q = path[Math.min(path.length - 1, i + 1)] as Point;
    const o = path[Math.max(0, i - 1)] as Point;
    let tx = q.x - o.x;
    let ty = q.y - o.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    const k = cellKind(g, p.x - ty * off, p.y + tx * off);
    if (k === MAZE_CELL.wall) return 'wall';
    if (k === MAZE_CELL.goal) return 'goal';
    if (noise.sigma > 0 && i + 1 < path.length) {
      const ds = Math.hypot(q.x - p.x, q.y - p.y);
      const a = Math.exp(-ds / corr);
      off = a * off + Math.sqrt(1 - a * a) * noise.sigma * gauss(r);
    }
  }
  return 'end';
}

/**
 * O TRAJETO inteiro de um arrasto com erro lateral — o MESMO processo e a MESMA ordem de sorteios de `noisyDrag`
 * (mesma semente = mesmos desvios até onde `noisyDrag` parou): cada ponto do traçado deslocado na normal. Não
 * para em parede: é o que o roteiro do Edge ENVIA (pelo cursor de toque, `cursor.ts`) para comparar o runtime
 * de verdade com a previsão da grade (`traceVerdict`).
 */
export function noisyTrace(path: readonly Point[], noise: DragNoise, r: RandLike): Point[] {
  const corr = noise.corr ?? 30;
  let off = noise.sigma > 0 ? gauss(r) * noise.sigma : 0;
  const out: Point[] = [];
  for (let i = 0; i < path.length; i++) {
    const p = path[i] as Point;
    const q = path[Math.min(path.length - 1, i + 1)] as Point;
    const o = path[Math.max(0, i - 1)] as Point;
    let tx = q.x - o.x;
    let ty = q.y - o.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    out.push({ x: p.x - ty * off, y: p.y + tx * off });
    if (noise.sigma > 0 && i + 1 < path.length) {
      const ds = Math.hypot(q.x - p.x, q.y - p.y);
      const a = Math.exp(-ds / corr);
      off = a * off + Math.sqrt(1 - a * a) * noise.sigma * gauss(r);
    }
  }
  return out;
}

/** Previsão da grade para um trajeto: o 1º nó que não é caminho decide (`goal` | `wall`); sem nenhum = `end`. */
export function traceVerdict(g: MazeGrid, trace: readonly Point[]): 'goal' | 'wall' | 'end' {
  for (const p of trace) {
    const k = cellKind(g, p.x, p.y);
    if (k === MAZE_CELL.wall) return 'wall';
    if (k === MAZE_CELL.goal) return 'goal';
  }
  return 'end';
}

/** Fração de `trials` arrastos com erro que chegam ao alvo (sorteio com semente: mesma semente = mesmo número). */
export function dragSuccess(
  g: MazeGrid,
  path: readonly Point[],
  noise: DragNoise,
  trials: number,
  r: RandLike,
): number {
  let ok = 0;
  for (let t = 0; t < trials; t++) if (noisyDrag(g, path, noise, r) === 'goal') ok++;
  return trials > 0 ? ok / trials : 0;
}

/**
 * TOLERÂNCIA de toque (proposta medida, não é regra do runtime): a parede só conta a mais de `t` pt da borda
 * dela (os nós de parede a ≤ `t` de um nó que não é parede viram caminho). Paredes com espessura ≤ ~2t SOMEM
 * (atalhos novos) — por isso a medida vem junto do comprimento do traçado.
 */
export function erodeWalls(g: MazeGrid, t: number): MazeGrid {
  if (!(t > 0)) return g;
  const d = distanceTo(g, (k) => k !== MAZE_CELL.wall);
  const cells = new Uint8Array(g.cells);
  for (let i = 0; i < cells.length; i++)
    if (cells[i] === MAZE_CELL.wall && (d[i] as number) <= t) cells[i] = MAZE_CELL.path;
  return { ...g, cells };
}
