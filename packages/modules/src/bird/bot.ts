/**
 * Bot do Bird (puro; testes e simulações de balanceamento). Dono: G4. Mira o CENTRO do vão do próximo
 * par (o primeiro cujo cano ainda não passou inteiro pela caixa de colisão), como um jogador que leva o
 * dedo até o buraco seguinte assim que passa pelo anterior. `maxSpeed` limita o quanto o "dedo" anda
 * por segundo (pt/s; `Infinity` = o salto do mouse do VBA).
 */
import type { BirdLayout, BirdPair } from './sim.ts';
import { pairGap, subHitbox } from './sim.ts';

/** O próximo par a atravessar (ou null). */
export function nextPair(pairs: readonly BirdPair[], subY: number, layout: BirdLayout): BirdPair | null {
  const hb = subHitbox(subY, layout);
  for (const p of pairs) if (p.x + layout.pipe.w > hb.x) return p;
  return null;
}

/** Centro do submarino que põe o centro da caixa de colisão no centro do vão do par. */
export function aimFor(pair: Pick<BirdPair, 'x' | 'y'>, layout: BirdLayout): number {
  const gap = pairGap(pair, layout);
  const gapCenter = (gap.top + gap.bottom) / 2;
  const hb = layout.hitbox;
  return gapCenter - (hb.dy + hb.h / 2) + layout.sub.h / 2;
}

/** Dedo virtual: devolve o novo centro-alvo andando no máximo `maxSpeed * dt` em direção ao vão. */
export function botTarget(
  state: { pairs: readonly BirdPair[]; subY: number },
  layout: BirdLayout,
  finger: number,
  dt: number,
  maxSpeed = Number.POSITIVE_INFINITY,
): number {
  const pair = nextPair(state.pairs, state.subY, layout);
  if (!pair) return finger;
  const want = aimFor(pair, layout);
  const step = maxSpeed * Math.max(0, dt);
  if (!(step < Math.abs(want - finger))) return want;
  return finger + Math.sign(want - finger) * step;
}
