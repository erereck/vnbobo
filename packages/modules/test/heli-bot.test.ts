/**
 * HELI — BOT no hospedeiro FALSO (G3): o critério "bot vence 100/100 sementes; jogador parado perde em
 * < 10 s" (`docs/PLANO_F2.md` §G3), no slide SINTÉTICO, nas duas variantes do sorteio. O mesmo bot contra
 * o slide REAL está em `heli-real.test.ts`. Mais o bot na simulação PURA com quadros longos (celular lento).
 */
import { describe, expect, it } from 'vitest';
import { heliBot } from '../src/heli/bot.ts';
import { HELI_DEFAULTS } from '../src/heli/config.ts';
import { MODULE } from '../src/heli/index.ts';
import { HeliSim, type HeliLayout } from '../src/heli/sim.ts';
import { readConfig, seededRand } from '../src/index.ts';
import { startFakeModule } from '../src/testing/index.ts';
import { heliSlideObjects, layoutOf, playBot } from './heli-support.ts';

const SEEDS = Array.from({ length: 100 }, (_, i) => i + 1);

/**
 * Tempo-limite de CADA teste daqui (100 partidas cada). Com a máquina dividida com outros portões o padrão de 5 s
 * do Vitest não basta: no portão de 15/10 01:15 o "celular lento" (0,5–1,9 s com a máquina livre) levou 6,3 s e
 * estourou, e o arquivo todo levou 169 s (~80 s por variante do bot, que leva 7–9 s livre).
 */
const TIMEOUT_MS = 300_000;

describe('heli: bot no falso (slide sintético)', () => {
  it.each(['fixed', 'original'] as const)(
    'variante %s: o bot vence 100/100 sementes',
    (variant) => {
      const config = variant === 'original' ? { variant: 'original' } : {};
      const cfg = readConfig(config, HELI_DEFAULTS).config;
      const objects = heliSlideObjects();
      const layout = layoutOf({ objects }, cfg);
      const runs = SEEDS.map((seed) => playBot(startFakeModule(MODULE.module, { objects, seed, config }), layout, cfg));
      const lost = runs
        .filter((r) => r.outcome !== 'win')
        .map((r, i) => `semente ${SEEDS[i]}: ${r.outcome} em ${r.time.toFixed(1)} s`);
      expect(lost).toEqual([]);
      for (const r of runs) {
        expect(r.errors).toEqual([]);
        expect(Math.abs(r.time - 90)).toBeLessThanOrEqual(1 / 60 + 1e-6);
      }
      const kills = runs.map((r) => r.kills);
      console.info(
        `heli bot (${variant}): 100/100 vitórias; abatidas ${Math.min(...kills)}–${Math.max(...kills)} ` +
          `(média ${(kills.reduce((a, b) => a + b, 0) / kills.length).toFixed(1)}); ` +
          `máx. na tela ${Math.max(...runs.map((r) => r.maxOnScreen))}; ` +
          `quadros atirando em movimento ${Math.min(...runs.map((r) => r.fireWhileMoving))}+`,
      );
    },
    TIMEOUT_MS,
  );

  it(
    'jogador parado perde em < 10 s (todas as 100 sementes); a tela de morte só aceita o toque após o atraso',
    () => {
      const objects = heliSlideObjects();
      const layout = layoutOf({ objects });
      const times = SEEDS.map((seed) => {
        const r = playBot(startFakeModule(MODULE.module, { objects, seed }), layout, HELI_DEFAULTS, { idle: true });
        expect(r.outcome).toBe('lose');
        // o bot toca assim que passa o atraso; o toque vale no quadro seguinte
        const wait = r.time - (r.deathAt ?? NaN);
        expect(wait).toBeGreaterThanOrEqual(HELI_DEFAULTS.deathConfirmDelayS);
        expect(wait).toBeLessThanOrEqual(HELI_DEFAULTS.deathConfirmDelayS + 2 / 60 + 1e-6);
        return r.deathAt ?? NaN;
      });
      expect(Math.max(...times)).toBeLessThan(10);
      console.info(`heli parado: derrota em ${Math.min(...times).toFixed(2)}–${Math.max(...times).toFixed(2)} s`);
    },
    TIMEOUT_MS,
  );

  it(
    'celular lento: quadros de 85–100 ms (o teto do runtime) com velhas estreitas — o bot na simulação pura vence 100/100',
    () => {
      // velhas de 40 pt: a janela de acerto (tiro 40 + velha 40 = 80 pt) é menor que a aproximação num quadro de
      // 0,1 s (100 pt) — sem os pedaços de passo (`maxHeliStep`) tiros atravessavam: 95/100 (medido 14/10)
      const base = layoutOf({ objects: heliSlideObjects() });
      const layout: HeliLayout = { ...base, lanes: base.lanes.map((b) => ({ ...b, w: 40 })) };
      const cfg = HELI_DEFAULTS;
      const lost: string[] = [];
      let kills = 0;
      for (const seed of SEEDS) {
        const sim = new HeliSim(layout, cfg, seededRand(seed));
        const jitter = seededRand(`quadros-${seed}`);
        while (sim.outcome === 'playing') {
          const dt = 0.085 + 0.015 * jitter.float();
          const view = { heli: sim.heli, shot: sim.shot, enemies: sim.enemies.map((e) => e.box) };
          const move = cfg.playerSpeed * dt;
          sim.step(heliBot(view, layout, cfg, { deadZone: move, fireTolerance: move + 18 }), dt);
        }
        if (sim.outcome !== 'win') lost.push(`semente ${seed}: ${sim.outcome} em ${sim.elapsed.toFixed(1)} s`);
        kills += sim.kills;
      }
      expect(lost).toEqual([]);
      console.info(`heli a ~10 fps (velhas estreitas): 100/100 vitórias; média ${(kills / 100).toFixed(1)} abatidas`);
    },
    TIMEOUT_MS,
  );
});
