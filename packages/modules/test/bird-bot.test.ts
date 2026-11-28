/**
 * BIRD — bots (G4; critério de `docs/PLANO_F2.md` §G4): no hospedeiro FALSO, pela entrada do jogo (o
 * ponteiro), um bot que mira o centro do vão do próximo par faz a meta em 100/100 sementes, e o jogador
 * parado perde. Na simulação pura, o balanceamento MEDIDO (tempo de partida, dedo com velocidade limitada,
 * as duas variantes) — números registrados na seção G4 do CONTRACT.
 */
import { describe, expect, it } from 'vitest';
import { botTarget } from '../src/bird/bot.ts';
import { MODULE } from '../src/bird/index.ts';
import { BirdSim } from '../src/bird/sim.ts';
import { seededRand } from '../src/index.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { LAYOUT, birdSlideObjects, cfgWith, playBot, runSimBot } from './bird-support.ts';

const SEEDS = Array.from({ length: 100 }, (_, i) => i + 1);

describe('bird: bot no hospedeiro falso (slide sintético)', () => {
  it('mouse (salto do cursor, como no PC original): meta de 30 em 100/100 sementes', () => {
    const times: number[] = [];
    for (const seed of SEEDS) {
      const host = startFakeModule(MODULE.module, { objects: birdSlideObjects(), seed });
      playBot(host, LAYOUT, { step: 1 / 30 });
      expect(host.outcome, `semente ${seed}`).toBe('win');
      expect(host.errors).toEqual([]);
      times.push(host.time);
    }
    // 1º par chega em ~4,9 s; depois uma moeda a cada 2,25 s: 4,9 + 29 × 2,25 ≈ 70 s
    expect(Math.min(...times)).toBeGreaterThan(65);
    expect(Math.max(...times)).toBeLessThan(75);
  }, 120_000);

  it('dedo segurando, a no máximo 400 pt/s (um jogador de verdade): meta em 100/100 sementes', () => {
    for (const seed of SEEDS) {
      const host = startFakeModule(MODULE.module, { objects: birdSlideObjects(), seed });
      playBot(host, LAYOUT, { touch: true, maxSpeed: 400, step: 1 / 30 });
      expect(host.outcome, `semente ${seed}`).toBe('win');
    }
  }, 120_000);

  it('parado (o cursor no lugar do submarino): perde em 100/100 sementes, cedo', () => {
    const times: number[] = [];
    for (const seed of SEEDS) {
      const host = startFakeModule(MODULE.module, { objects: birdSlideObjects(), seed });
      host.pointer(900, LAYOUT.sub.y + LAYOUT.sub.h / 2, false, false);
      host.runUntil(() => host.state('4').visible, 120, 1 / 30);
      expect(host.state('4').visible, `semente ${seed}`).toBe(true);
      times.push(host.time);
      host.advance(1);
      host.tap(480, 270);
      host.advance(2 / 60); // o toque vale no quadro seguinte (se ele não for o da volta da pausa)
      expect(host.outcome).toBe('lose');
    }
    times.sort((a, b) => a - b);
    // o 1º par chega à caixa em ~4,6 s; parado, atravessa um vão com ~20 % de chance
    expect(times[0]).toBeGreaterThan(4);
    expect(times[Math.floor(times.length / 2)]).toBeLessThan(15);
  }, 60_000);
});

describe('bird: balanceamento medido na simulação pura (250 sementes por medida)', () => {
  /**
   * 250 sementes por medida no portão (≈ 15 s com a máquina cheia de agentes; com 1 000 eram 46 + 18 s e o
   * portão global ficava a um passo do tempo-limite). Os números de 1 000 sementes registrados no CONTRACT
   * saem do roteiro privado `local/.cache/G4-bird/measure.ts` (mesmas funções).
   */
  const N = 250;
  const measure = (
    opts: { maxSpeed?: number; topChoice?: string; boost?: boolean } = {},
  ): { wins: number; meanS: number } => {
    let wins = 0;
    let total = 0;
    for (let seed = 1; seed <= N; seed++) {
      const sim = new BirdSim(LAYOUT, cfgWith({ topChoice: opts.topChoice ?? 'uniform' }), seededRand(seed));
      runSimBot(sim, (f) => botTarget(sim, LAYOUT, f, 1 / 60, opts.maxSpeed), { boost: opts.boost ?? false });
      if (sim.outcome === 'win') wins++;
      total += sim.time;
    }
    return { wins, meanS: total / N };
  };

  it('bot instantâneo: 100 % nas duas variantes; ~70 s por partida (≈ 37 s com o acelerador)', () => {
    const fixed = measure();
    const orig = measure({ topChoice: 'vbaRound' });
    const boost = measure({ boost: true });
    expect(fixed.wins).toBe(N);
    expect(orig.wins).toBe(N);
    expect(boost.wins).toBe(N);
    expect(fixed.meanS).toBeGreaterThan(68);
    expect(fixed.meanS).toBeLessThan(72);
    expect(boost.meanS).toBeGreaterThan(36);
    expect(boost.meanS).toBeLessThan(40);
  }, 120_000);

  it('dedo lento: a 300 pt/s ainda vence sempre; a 150 pt/s já perde às vezes (o jogo exige mexer)', () => {
    expect(measure({ maxSpeed: 300 }).wins).toBe(N);
    const slow = measure({ maxSpeed: 150 });
    expect(slow.wins).toBeLessThan(N);
    expect(slow.wins).toBeGreaterThan(0);
  }, 120_000);
});
