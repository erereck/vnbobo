/**
 * BOT da cirurgia (testes no falso, roteiro do Edge, prova de que todo slide é jogável). PURO. Dono: G6.
 *
 * Planejador em ESPAÇO-TEMPO: busca em largura por camadas de tempo (`dt`), com as 9 (ou 5) direções
 * do direcional, sobre a MESMA simulação (`sim.ts`): cursor preso no palco, obstáculos como função
 * exata do tempo (aumentados por `margin` para tolerar a diferença entre o plano e a execução), alvo =
 * a última opção sobreposta ser CERTA (a regra de seleção do VBA) antes do limite de tempo (menos
 * `reserveS`). Devolve o caminho mais curto em passos (o primeiro a chegar) ou `null`.
 */
import type { Rect } from '@vnbobo/format';
import { clamp, overlaps } from '../kit/collide.ts';
import { lastOverlapped, obstacleAt, type SurgeryRules, type SurgeryWorld } from './sim.ts';

export interface SurgeryMove {
  dx: -1 | 0 | 1;
  dy: -1 | 0 | 1;
}

export interface PlanOptions {
  /** Passo do plano (s). Padrão 1/30. */
  dt?: number;
  /** Folga em volta dos obstáculos (pt). Padrão 8. */
  margin?: number;
  /** 8 direções (padrão) ou só as 4 + parado. */
  diagonal?: boolean;
  /** Reserva antes do limite de tempo (s). Padrão 0,25. */
  reserveS?: number;
  /**
   * Quanto o cursor precisa ENTRAR na opção certa (pt) para contar como chegada. Padrão 4 — encostar
   * na borda não seleciona (sobreposição estrita), e o erro de soma do dt decide o lado.
   */
  goalDepth?: number;
}

export interface SurgeryPlan {
  /** Um movimento por passo (`dt`); depois do último, confirmar. */
  moves: SurgeryMove[];
  dt: number;
  /** Opção alvo (índice em `world.options`). */
  target: number;
  /** Tempo de jogo previsto ao confirmar (s, desde o início da cirurgia). */
  arriveAt: number;
}

const MOVES_8: readonly SurgeryMove[] = [
  { dx: 0, dy: 0 },
  { dx: 0, dy: -1 },
  { dx: 0, dy: 1 },
  { dx: -1, dy: 0 },
  { dx: 1, dy: 0 },
  { dx: -1, dy: -1 },
  { dx: 1, dy: -1 },
  { dx: -1, dy: 1 },
  { dx: 1, dy: 1 },
];
const MOVES_4 = MOVES_8.slice(0, 5);

const grow = (r: Rect, m: number): Rect => ({ x: r.x - m, y: r.y - m, w: r.w + 2 * m, h: r.h + 2 * m });

interface Node {
  x: number;
  y: number;
  parent: number;
  move: number;
}

/** O alvo já está selecionado/alcançado agora? (então é só confirmar). */
export function onRightOption(world: SurgeryWorld): boolean {
  const i = lastOverlapped(world.options, world.cursor);
  return i >= 0 && !!world.options[i]?.right;
}

export function planSurgery(world: SurgeryWorld, rules: SurgeryRules, opts: PlanOptions = {}): SurgeryPlan | null {
  const dt = opts.dt ?? 1 / 30;
  const margin = opts.margin ?? 8;
  const moves = opts.diagonal === false ? MOVES_4 : MOVES_8;
  const reserve = opts.reserveS ?? 0.25;
  const depth = opts.goalDepth ?? 4;
  const { w, h } = world.cursor;
  const maxX = Math.max(0, world.stage.w - w);
  const maxY = Math.max(0, world.stage.h - h);
  const stepPt = rules.cursorSpeed * dt;
  const q = Math.max(1, stepPt / 2);
  const deadline = rules.timeLimitMs / 1000 - reserve;
  const isGoal = (x: number, y: number): number => {
    const box = { x, y, w, h };
    const i = lastOverlapped(world.options, box);
    const opt = world.options[i];
    return opt?.right && overlaps(grow(opt.box, -depth), box) ? i : -1;
  };
  const here = isGoal(world.cursor.x, world.cursor.y);
  if (here >= 0) return { moves: [], dt, target: here, arriveAt: world.t };
  // faixa varrida por cada obstáculo (com folga): fora delas, chegar mais cedo DOMINA chegar mais tarde
  // (dá para esperar parado ali sem perigo) → visitados globais; dentro, só por camada de tempo
  const reach = rules.obstacleSpeed * (rules.obstacleFlipMs / 1000);
  const sweeps = world.obstacles.map((o) => {
    const a = Math.min(o.startX, o.startX + o.dir0 * reach);
    return grow({ x: a, y: o.box.y, w: Math.abs(reach) + o.box.w, h: o.box.h }, margin);
  });
  const settled = new Set<number>();
  const nodes: Node[] = [{ x: world.cursor.x, y: world.cursor.y, parent: -1, move: -1 }];
  let layer = [0];
  for (let k = 1; world.t + k * dt <= deadline; k++) {
    const t = world.t + k * dt;
    const blocks = world.obstacles.map((o) => {
      const p = obstacleAt(o, t, rules);
      return grow({ ...o.box, x: p.x }, margin);
    });
    const seen = new Set<number>();
    const next: number[] = [];
    for (const ni of layer) {
      const n = nodes[ni] as Node;
      for (let m = 0; m < moves.length; m++) {
        const mv = moves[m] as SurgeryMove;
        const x = clamp(n.x + mv.dx * stepPt, 0, maxX);
        const y = clamp(n.y + mv.dy * stepPt, 0, maxY);
        const box = { x, y, w, h };
        if (blocks.some((b) => overlaps(b, box))) continue;
        const key = Math.round(x / q) * 100_003 + Math.round(y / q);
        if (seen.has(key) || settled.has(key)) continue;
        seen.add(key);
        if (!sweeps.some((b) => overlaps(b, box))) settled.add(key);
        nodes.push({ x, y, parent: ni, move: m });
        const id = nodes.length - 1;
        const goal = isGoal(x, y);
        if (goal >= 0) {
          const path: SurgeryMove[] = [];
          for (let c = id; c > 0; c = (nodes[c] as Node).parent)
            path.push(moves[(nodes[c] as Node).move] as SurgeryMove);
          path.reverse();
          return { moves: path, dt, target: goal, arriveAt: t };
        }
        next.push(id);
      }
    }
    if (!next.length) return null;
    layer = next;
  }
  return null;
}
