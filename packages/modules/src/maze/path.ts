/**
 * Planejador de rota PURO sobre a união das caixas seguras (busca em grade, passando pelo MEIO do
 * caminho). Dono: G2. Serve ao bot dos testes (prova de que cada sala é jogável) e ao roteiro do Edge
 * (arrasto de verdade); também é a base de uma checagem "sala resolvível" para o verificador/editor.
 *
 * Grade de `cell` pt; uma célula é livre se o seu centro tem FOLGA ≥ `clearance` (o quadrado de lado
 * 2·folga em volta está no caminho, conferido em 9 pontos). Tenta folgas decrescentes até achar rota.
 * Caixas a evitar (encontros armados) só são atravessadas se não houver outro jeito.
 */
import type { Rect } from '@vnbobo/format';
import { contains, type Point } from '../kit/collide.ts';
import { onPath } from './rules.ts';

export interface RouteOptions {
  /** Lado da célula (pt). Padrão 4. */
  cell?: number;
  /** Folgas tentadas, em ordem (pt). Padrão [12, 8, 5, 3, 1.5, 0]. */
  clearances?: readonly number[];
  /** Palco (limita a grade). Padrão 960×540. */
  stage?: { w: number; h: number };
}

export interface Route {
  /** Pontos da rota (o 1º é `from`; o último está dentro do alvo). Segmentos retos ficam no caminho. */
  points: Point[];
  /** Folga usada (pt). */
  clearance: number;
  /** A rota precisou atravessar alguma caixa de `avoid`. */
  crossedAvoid: boolean;
}

/** Planejador de UMA sala: as grades de folga são calculadas uma vez por folga (rotas baratas depois). */
export interface RoutePlanner {
  /**
   * Rota de `from` até um ponto DENTRO de `goal` (e no caminho), ou `null` se não houver. Começa
   * exatamente em `from` e termina no centro de uma célula do alvo. `avoid` (encontros armados,
   * outros portais) só é atravessado se não houver outro jeito.
   */
  route(from: Point, goal: Rect, avoid?: readonly Rect[]): Route | null;
}

const hasClearance = (p: Point, safe: readonly Rect[], c: number): boolean => {
  if (!onPath(p, safe)) return false;
  if (c <= 0) return true;
  for (const dx of [-c, 0, c])
    for (const dy of [-c, 0, c]) if ((dx || dy) && !onPath({ x: p.x + dx, y: p.y + dy }, safe)) return false;
  return true;
};

/** O segmento reto fica no caminho (amostras a cada `step` pt)? */
export function segmentOnPath(a: Point, b: Point, safe: readonly Rect[], step = 1): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  for (let i = 0; i <= n; i++)
    if (!onPath({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }, safe)) return false;
  return true;
}

const NEIGHBORS = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

export function createPlanner(safe: readonly Rect[], opts: RouteOptions = {}): RoutePlanner {
  const cell = opts.cell ?? 4;
  const stage = opts.stage ?? { w: 960, h: 540 };
  const cols = Math.ceil(stage.w / cell);
  const rows = Math.ceil(stage.h / cell);
  const clearances = opts.clearances ?? [12, 8, 5, 3, 1.5, 0];
  const center = (i: number): Point => ({ x: (i % cols) * cell + cell / 2, y: Math.floor(i / cols) * cell + cell / 2 });
  const indexOf = (p: Point): number => {
    const c = Math.min(cols - 1, Math.max(0, Math.floor(p.x / cell)));
    const r = Math.min(rows - 1, Math.max(0, Math.floor(p.y / cell)));
    return r * cols + c;
  };
  const grids = new Map<number, Uint8Array>();
  const gridFor = (clearance: number): Uint8Array => {
    let g = grids.get(clearance);
    if (!g) {
      g = new Uint8Array(cols * rows);
      for (let i = 0; i < g.length; i++) if (hasClearance(center(i), safe, clearance)) g[i] = 1;
      grids.set(clearance, g);
    }
    return g;
  };
  const search = (from: Point, goal: Rect, free: Uint8Array): number[] | null => {
    const startCells: number[] = [];
    const fi = indexOf(from);
    const fr = Math.floor(fi / cols);
    const fc = fi % cols;
    for (let dr = -3; dr <= 3; dr++)
      for (let dc = -3; dc <= 3; dc++) {
        const r = fr + dr;
        const c = fc + dc;
        if (r < 0 || c < 0 || r >= rows || c >= cols) continue;
        const i = r * cols + c;
        if (free[i] && segmentOnPath(from, center(i), safe)) startCells.push(i);
      }
    if (!startCells.length) return null;
    const prev = new Int32Array(cols * rows).fill(-2);
    const queue: number[] = [];
    for (const s of startCells) {
      prev[s] = -1;
      queue.push(s);
    }
    for (let qi = 0; qi < queue.length; qi++) {
      const i = queue[qi] as number;
      if (contains(goal, center(i))) {
        const cells: number[] = [];
        for (let k = i; k >= 0; k = prev[k] as number) cells.push(k);
        return cells.reverse();
      }
      const r = Math.floor(i / cols);
      const c = i % cols;
      for (const [dr, dc] of NEIGHBORS) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nc < 0 || nr >= rows || nc >= cols) continue;
        const j = nr * cols + nc;
        if (!free[j] || prev[j] !== -2) continue;
        // diagonal só se as duas vizinhas ortogonais também estão livres (não corta quina)
        if (dr && dc && !(free[r * cols + nc] && free[nr * cols + c])) continue;
        prev[j] = i;
        queue.push(j);
      }
    }
    return null;
  };
  return {
    route(from, goal, avoid = []) {
      for (const clearance of clearances) {
        const base = gridFor(clearance);
        for (const allowAvoid of avoid.length ? [false, true] : [true]) {
          let free = base;
          if (!allowAvoid) {
            // meia célula de margem: o trecho reto entre dois centros vizinhos também fica fora da caixa
            const blocked = avoid.map((r) => ({ x: r.x - cell / 2, y: r.y - cell / 2, w: r.w + cell, h: r.h + cell }));
            free = base.slice();
            for (let i = 0; i < free.length; i++)
              if (free[i] && blocked.some((r) => contains(r, center(i)))) free[i] = 0;
          }
          const cells = search(from, goal, free);
          if (!cells) continue;
          const raw = [{ ...from }, ...cells.map(center)];
          return {
            points: simplify(raw, safe, clearance, allowAvoid ? [] : avoid),
            clearance,
            crossedAvoid: allowAvoid && avoid.length > 0,
          };
        }
      }
      return null;
    },
  };
}

/** Atalho de uma rota só. */
export function planRoute(
  safe: readonly Rect[],
  from: Point,
  goal: Rect,
  opts: RouteOptions & { avoid?: readonly Rect[] } = {},
): Route | null {
  return createPlanner(safe, opts).route(from, goal, opts.avoid ?? []);
}

/**
 * Corta pontos intermediários enquanto o segmento reto continua no caminho (com metade da folga) e fora das
 * caixas a evitar (sem isso o atalho cortava o encontro que a busca tinha contornado).
 */
function simplify(points: readonly Point[], safe: readonly Rect[], clearance: number, avoid: readonly Rect[]): Point[] {
  if (points.length <= 2) return [...points];
  const ok = (a: Point, b: Point): boolean => {
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let i = 0; i <= n; i++) {
      const p = { x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n };
      if (!hasClearance(p, safe, clearance / 2) || avoid.some((r) => contains(r, p))) return false;
    }
    return true;
  };
  const out: Point[] = [points[0] as Point];
  let i = 0;
  while (i < points.length - 1) {
    let j = points.length - 1;
    while (j > i + 1 && !ok(points[i] as Point, points[j] as Point)) j--;
    out.push(points[j] as Point);
    i = j;
  }
  return out;
}

/** Pontos ao longo de uma rota a cada `step` pt (para conduzir o arrasto quadro a quadro). */
export function walkRoute(points: readonly Point[], step: number): Point[] {
  const out: Point[] = [];
  for (let k = 1; k < points.length; k++) {
    const a = points[k - 1] as Point;
    const b = points[k] as Point;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let i = 1; i <= n; i++) out.push({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n });
  }
  return out;
}
