/**
 * BOT do Heli (puro): decide subir/descer/atirar olhando só o que está na tela (caixas em pt). Dono: G3.
 * Usado pelo teste no hospedeiro FALSO (`test/heli.test.ts`, 100 sementes), pelo roteiro do Edge
 * (toques de verdade nos botões / teclado) e pode servir ao playthrough da série (G8 passo 3).
 *
 * Estratégia: mira na velha mais URGENTE (a que passa da borda primeiro) — a não ser que haja folga, aí
 * na mais PERTO do helicóptero; ignora a que o tiro em voo já vai acertar; posiciona a boca para o
 * centro do tiro encontrar o centro da velha (contando a queda do tiro) e atira quando alinhado.
 */
import type { Rect } from '@vnbobo/format';
import type { HeliConfig } from './config.ts';
import { heliRange, shotGone, shotSpawn, type HeliLayout } from './sim.ts';
import { overlaps } from '../kit/collide.ts';

export interface HeliView {
  /** Canto do helicóptero. */
  heli: { x: number; y: number };
  /** Tiro em voo (`null` = disponível). */
  shot: Rect | null;
  /** Velhas na tela (e as que ainda vão entrar pela esquerda). */
  enemies: readonly Rect[];
}

export interface HeliBotDecision {
  /** −1 sobe, 0 parado, +1 desce. */
  vertical: -1 | 0 | 1;
  fire: boolean;
  /** Canto Y desejado do helicóptero (diagnóstico). */
  targetY: number | null;
}

export interface HeliBotOptions {
  /** Distância (pt) em que o helicóptero para de se mover (evita tremer). */
  deadZone?: number;
  /** Atira quando o canto está a até tanto (pt) do alvo. */
  fireTolerance?: number;
  /** Folga (s) a partir da qual o bot prefere a velha mais perto à mais urgente. */
  slackS?: number;
}

/** Instante (s) em que o centro do tiro cruza o centro da velha, se atirasse agora. */
function meetTime(shot0: Rect, e: Rect, cfg: HeliConfig): number {
  const closing = cfg.enemySpeed - cfg.shotSpeedX; // pt/s (velha → direita, tiro → esquerda)
  return Math.max(0, (shot0.x + shot0.w / 2 - (e.x + e.w / 2)) / closing);
}

/** A velha que o tiro em voo vai acertar (simulação simples do voo), ou -1. */
function doomed(shot: Rect | null, enemies: readonly Rect[], layout: HeliLayout, cfg: HeliConfig): number {
  if (!shot) return -1;
  const s = { ...shot };
  const es = enemies.map((e) => ({ ...e }));
  const dt = 1 / 120;
  for (let t = 0; t < 2; t += dt) {
    s.x += cfg.shotSpeedX * dt;
    s.y += cfg.shotSpeedY * dt;
    if (shotGone(s, layout.stage)) return -1;
    for (const e of es) e.x += cfg.enemySpeed * dt;
    const i = es.findIndex((e) => overlaps(e, s));
    if (i >= 0) return i;
  }
  return -1;
}

export function heliBot(
  view: HeliView,
  layout: HeliLayout,
  cfg: HeliConfig,
  opts: HeliBotOptions = {},
): HeliBotDecision {
  const dead = opts.deadZone ?? 3;
  const fireTol = opts.fireTolerance ?? 18;
  const slack = opts.slackS ?? 2.2;
  const { minY, maxY } = heliRange(layout, cfg);
  const skip = doomed(view.shot, view.enemies, layout, cfg);
  let best: { y: number; urgency: number; travel: number } | null = null;
  const cands: { y: number; urgency: number; travel: number }[] = [];
  for (let i = 0; i < view.enemies.length; i++) {
    if (i === skip) continue;
    const e = view.enemies[i] as Rect;
    const shot0 = shotSpawn(view.heli, layout, cfg);
    const t = meetTime(shot0, e, cfg);
    // canto Y do helicóptero que põe o centro do tiro no centro da velha no encontro
    const wantShotTop = e.y + e.h / 2 - layout.shot.h / 2 - cfg.shotSpeedY * t;
    const y = Math.max(minY, Math.min(maxY, wantShotTop - layout.muzzle.dy - cfg.shotFromMuzzle.y));
    const urgency = (layout.stage.w - e.x) / cfg.enemySpeed;
    const travel = Math.abs(y - view.heli.y) / cfg.playerSpeed;
    cands.push({ y, urgency, travel });
  }
  if (cands.length) {
    const urgent = cands.reduce((a, b) => (b.urgency < a.urgency ? b : a));
    const near = cands.reduce((a, b) => (b.travel < a.travel ? b : a));
    // folga do mais urgente se o bot fosse primeiro no mais perto (ir, atirar, ir até o urgente)
    const detour = near.travel + Math.abs(near.y - urgent.y) / cfg.playerSpeed + 0.4;
    best = urgent.urgency - detour > slack ? near : urgent;
  }
  if (!best) return { vertical: 0, fire: false, targetY: null };
  const d = best.y - view.heli.y;
  const vertical: -1 | 0 | 1 = Math.abs(d) <= dead ? 0 : d < 0 ? -1 : 1;
  return { vertical, fire: !view.shot && Math.abs(d) <= fireTol, targetY: best.y };
}
