/**
 * BOT do labirinto de hover (puro). Dono: G5. Responde "dá para ir da zona de início até o alvo ARRASTANDO,
 * sem encostar em parede?" e devolve o traçado — o critério medido da G5 (PLANO_F2) e o caminho que o roteiro
 * do Edge arrasta com toques de verdade.
 *
 * Quem diz o que há em cada ponto é a SONDA (`MazeProbe`): o objeto que o HOVER acerta ali (`null` = caminho
 * livre). Nos testes ela é o teste de toque NORMATIVO do render (`view.hitTest(x, y, { interaction: 'hover' })`
 * — retângulos girados, elipses, caminho invisível com alfa 0); no Edge, uma GRADE de 2 pt amostrada na página
 * com o mesmo teste de toque. O bot enxerga o que o runtime enxerga a cada quadro do arrasto.
 *
 * Busca em LARGURA numa grade de `step` pt (centros das células) a partir das células da zona de início que
 * são caminho; vizinhança de 4, e a reta entre dois centros vizinhos também é sondada (frestas nas emendas das
 * peças giradas). Objeto de hover no caminho: alvo (`isGoal`) = chegou; qualquer outro = parede (não
 * atravessa). Só sonda a borda da região alcançável. `clearance` (folga) exige caminho livre num círculo em
 * volta de cada ponto — o traçado para um dedo/mouse de verdade, que não acerta o ponto exato (arredondamento
 * de px, a escala do palco); 0 = o ponto exato (a regra).
 */
import type { Rect } from '@vnbobo/format';
import type { Point } from '../kit/collide.ts';
import { inZone } from './rules.ts';

/** O objeto que o hover acerta no ponto (pt do palco), ou `null` (caminho livre). */
export type MazeProbe = (x: number, y: number) => string | null;

export interface MazeSearch {
  stage: { w: number; h: number };
  /** Lado da célula (pt). Menor que a parede mais fina; 2–3 pt basta (os caminhos do SUB têm ~23 pt). */
  step: number;
  /** Zona de início (caixas em pt): o arrasto começa num ponto de caminho dentro dela. */
  start: readonly Rect[];
  probe: MazeProbe;
  /** O objeto sondado é um ALVO (chegar nele termina o caminho)? */
  isGoal: (id: string) => boolean;
  /** Limite de células visitadas (proteção). Padrão 200 000. */
  maxCells?: number;
  /**
   * Amostragem (pt) da reta ENTRE duas células vizinhas: todo ponto dela também precisa ser caminho (as
   * emendas entre peças giradas deixam frestas mais finas que a célula). Padrão `step / 2`.
   */
  edgeSample?: number;
  /** Folga (pt) em volta de cada ponto do traçado (`clearanceProbe`). Padrão 0 (o ponto exato). */
  clearance?: number;
  /** Para a busca quando achou caminho para este número de alvos distintos (padrão: explora tudo). */
  stopAfter?: number;
}

export interface MazePath {
  goal: string;
  /** Centros das células, do início (na zona) até a 1ª célula DENTRO do alvo. */
  points: Point[];
  /** Comprimento do traçado (pt). */
  length: number;
}

export interface MazeSolution {
  /** Caminho mais curto (em células) até cada alvo alcançável. */
  paths: Map<string, MazePath>;
  /** Células de caminho alcançáveis (centros). */
  cells: Point[];
  /** Objetos de hover que bordeiam a região alcançável e não são alvo (as paredes encostáveis). */
  walls: Set<string>;
  /** Células de início que são caminho. */
  startCells: number;
}

/** Oito direções do círculo da folga (unitárias). */
const RING: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [Math.SQRT1_2, Math.SQRT1_2],
  [Math.SQRT1_2, -Math.SQRT1_2],
  [-Math.SQRT1_2, Math.SQRT1_2],
  [-Math.SQRT1_2, -Math.SQRT1_2],
];

/**
 * Sonda com FOLGA: o ponto só é caminho se o círculo de raio `r` em volta dele (centro + 8 pontos) também é
 * — senão devolve a parede encostada. No centro, um alvo é devolvido como alvo (chegou); no círculo, alvo não
 * bloqueia (encostar no alvo é bom). `r <= 0` = a própria sonda.
 */
export function clearanceProbe(probe: MazeProbe, r: number, isGoal: (id: string) => boolean): MazeProbe {
  if (!(r > 0)) return probe;
  return (x, y) => {
    const c = probe(x, y);
    if (c !== null) return c;
    for (const [dx, dy] of RING) {
      const h = probe(x + dx * r, y + dy * r);
      if (h !== null && !isGoal(h)) return h;
    }
    return null;
  };
}

export function pathLength(points: readonly Point[]): number {
  let l = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    l += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return l;
}

/** Busca em largura da zona de início até os alvos (ver o topo do arquivo). */
export function solveHoverMaze(s: MazeSearch): MazeSolution {
  const cols = Math.ceil(s.stage.w / s.step);
  const rows = Math.ceil(s.stage.h / s.step);
  const max = s.maxCells ?? 200_000;
  const edgeSteps = Math.max(1, Math.ceil(s.step / (s.edgeSample ?? s.step / 2)));
  const sonda = clearanceProbe(s.probe, s.clearance ?? 0, s.isGoal);
  const centre = (i: number): Point => ({ x: ((i % cols) + 0.5) * s.step, y: (Math.floor(i / cols) + 0.5) * s.step });
  const probed = new Map<number, string | null>();
  const probe = (i: number): string | null => {
    if (!probed.has(i)) {
      const p = centre(i);
      probed.set(i, sonda(p.x, p.y));
    }
    return probed.get(i) ?? null;
  };
  const parent = new Map<number, number>();
  const queue: number[] = [];
  let startCells = 0;
  // só as células cujo centro cai numa caixa da zona (sem varrer o palco inteiro)
  for (const z of s.start) {
    const c0 = Math.max(0, Math.floor(z.x / s.step));
    const c1 = Math.min(cols - 1, Math.floor((z.x + z.w) / s.step));
    const r0 = Math.max(0, Math.floor(z.y / s.step));
    const r1 = Math.min(rows - 1, Math.floor((z.y + z.h) / s.step));
    for (let r = r0; r <= r1; r++)
      for (let c = c0; c <= c1; c++) {
        const i = r * cols + c;
        const p = centre(i);
        if (parent.has(i) || !inZone(s.start, p.x, p.y) || probe(i) !== null) continue;
        parent.set(i, -1);
        queue.push(i);
        startCells++;
      }
  }
  const paths = new Map<string, MazePath>();
  const walls = new Set<string>();
  const cells: Point[] = [];
  const trace = (last: number, goalCell: number): Point[] => {
    const out: Point[] = [centre(goalCell)];
    for (let c = last; c !== -1; c = parent.get(c) ?? -1) out.unshift(centre(c));
    return out;
  };
  const done = (): boolean => s.stopAfter !== undefined && paths.size >= s.stopAfter;
  for (let head = 0; head < queue.length && cells.length < max && !done(); head++) {
    const cur = queue[head] as number;
    cells.push(centre(cur));
    const cx = cur % cols;
    const cy = Math.floor(cur / cols);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const n = ny * cols + nx;
      if (parent.has(n)) continue;
      const hit = probe(n);
      if (hit !== null && !s.isGoal(hit)) {
        walls.add(hit);
        continue;
      }
      // a reta entre os dois centros (sem as pontas) também precisa ser caminho — ou chegar no alvo
      const a = centre(cur);
      const b = centre(n);
      let mid: string | null = null;
      for (let k = 1; k < edgeSteps && mid === null; k++)
        mid = sonda(a.x + ((b.x - a.x) * k) / edgeSteps, a.y + ((b.y - a.y) * k) / edgeSteps);
      if (mid !== null && !s.isGoal(mid)) {
        walls.add(mid);
        continue;
      }
      const goal = mid ?? hit;
      if (goal !== null) {
        if (!paths.has(goal)) {
          const points = trace(cur, n);
          paths.set(goal, { goal, points, length: pathLength(points) });
        }
        continue;
      }
      parent.set(n, cur);
      queue.push(n);
    }
  }
  return { paths, cells, walls, startCells };
}

/** O 1º objeto que o hover acerta ao percorrer o traçado, amostrado a cada `sample` pt (o que o runtime dispara). */
export function firstHit(
  points: readonly Point[],
  probe: MazeProbe,
  sample = 1,
): { id: string; at: Point; index: number } | null {
  for (let i = 0; i < points.length; i++) {
    const b = points[i] as Point;
    const a = i === 0 ? b : (points[i - 1] as Point);
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / sample));
    for (let k = i === 0 ? n : 1; k <= n; k++) {
      const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
      const id = probe(p.x, p.y);
      if (id !== null) return { id, at: p, index: i };
    }
  }
  return null;
}

/** A reta de `a` a `b` é toda caminho (amostrada a cada `sample` pt, pontas incluídas)? */
export function segmentClear(a: Point, b: Point, probe: MazeProbe, sample = 1): boolean {
  return firstHit([a, b], probe, sample) === null;
}

/**
 * "Puxa o barbante": menos pontos, cada trecho reto todo em caminho (amostrado a cada `sample` pt). O último
 * ponto (dentro do alvo) é mantido; o trecho final só precisa estar livre ATÉ o alvo. De cada ponto, o mais
 * longe que ainda se enxerga é procurado em passos dobrados e depois por bisseção (O(log n) retas por ponto,
 * em vez de testar todos): todo trecho devolvido é conferido; só a otimalidade é aproximada.
 */
export function simplifyPath(points: readonly Point[], probe: MazeProbe, sample = 1): Point[] {
  if (points.length <= 2) return [...points];
  const last = points.length - 1;
  const clear = (i: number, j: number): boolean => segmentClear(points[i] as Point, points[j] as Point, probe, sample);
  const out: Point[] = [points[0] as Point];
  let i = 0;
  while (i < last - 1) {
    let lo = i + 1; // vizinho: conferido pela busca
    let step = 1;
    while (lo + step <= last - 1 && clear(i, lo + step)) {
      lo += step;
      step *= 2;
    }
    let hi = Math.min(lo + step, last);
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (clear(i, mid)) lo = mid;
      else hi = mid;
    }
    out.push(points[lo] as Point);
    i = lo;
  }
  out.push(points[last] as Point);
  return out;
}
