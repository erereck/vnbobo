/**
 * Apoio dos testes do BIRD (G4): slide SINTÉTICO com a convenção de nomes do VBA (`Sub`, `Coll`,
 * `Cano{$1,$2,Coin}`, `4`, `Pontos`) e números redondos no espírito do slide (palco 960 × 540; nada do
 * conteúdo real — os slides de verdade estão em `bird-real.test.ts`, `skipIf`).
 */
import type { JsonObject } from '@vnbobo/format';
import { BIRD_DEFAULTS, type BirdConfig } from '../src/bird/config.ts';
import { aimFor, nextPair } from '../src/bird/bot.ts';
import type { BirdLayout, BirdSim } from '../src/bird/sim.ts';
import type { FakeHost, FakeObjectSpec } from '../src/testing/index.ts';

/** Submarino à esquerda; a caixa de colisão é o "nariz" (direita, embaixo), como o `Coll` do original. */
export const SUB = { x: 120, y: 320, w: 140, h: 88 };
export const COLL = { x: 206, y: 345, w: 54, h: 63 };
/** Molde fora da tela, à direita; vão de 140 pt entre os canos; moeda (transparente) no vão. */
export const CANO = { x: 980, y: -20, w: 54, h: 960 };
export const TOP = { x: 980, y: -20, w: 54, h: 410 };
export const BOTTOM = { x: 980, y: 530, w: 54, h: 410 };
export const COIN = { x: 998, y: 440, w: 26, h: 28 };

/** `deathVisible`: o overlay `4` salvo VISÍVEL (o arquivo do original foi salvo no meio de uma partida). */
export function birdSlideObjects(opts: { without?: string[]; deathVisible?: boolean } = {}): FakeObjectSpec[] {
  const all: FakeObjectSpec[] = [
    { name: 'Sub', ...SUB },
    { name: 'Coll', ...COLL },
    {
      name: 'Cano',
      ...CANO,
      children: [
        { name: '$1', ...TOP },
        { name: '$2', ...BOTTOM },
        { name: 'Coin', ...COIN },
      ],
    },
    { name: '4', x: 0, y: 0, w: 960, h: 540, hidden: !opts.deathVisible, text: 'VOCÊ MORREU' },
    { name: 'Pontos', x: 32, y: 28, w: 42, h: 42, text: '30' },
  ];
  const without = new Set(opts.without ?? []);
  const strip = (list: FakeObjectSpec[]): FakeObjectSpec[] =>
    list.filter((o) => !without.has(o.name)).map((o) => (o.children ? { ...o, children: strip(o.children) } : o));
  return strip(all);
}

/** A mesma geometria como `BirdLayout` (para a simulação pura). */
export const LAYOUT: BirdLayout = {
  stage: { w: 960, h: 540 },
  sub: { ...SUB },
  hitbox: { dx: COLL.x - SUB.x, dy: COLL.y - SUB.y, w: COLL.w, h: COLL.h },
  pipe: {
    x: CANO.x,
    w: CANO.w,
    top: { x: TOP.x - CANO.x, y: TOP.y - CANO.y, w: TOP.w, h: TOP.h },
    bottom: { x: BOTTOM.x - CANO.x, y: BOTTOM.y - CANO.y, w: BOTTOM.w, h: BOTTOM.h },
    coin: { x: COIN.x - CANO.x, y: COIN.y - CANO.y, w: COIN.w, h: COIN.h },
  },
};

export const cfgWith = (over: Partial<BirdConfig> = {}): BirdConfig => ({ ...BIRD_DEFAULTS, ...over });

/**
 * Bot pela ENTRADA do jogo no hospedeiro falso: lê as cópias dos canos e a caixa `Coll` pelos objetos
 * (como o jogador vê a tela) e manda o ponteiro (mouse, ou dedo segurando) para o centro do vão do próximo
 * par. `maxSpeed` limita o dedo (pt/s).
 */
export function playBot(
  host: FakeHost,
  layout: BirdLayout,
  opts: { touch?: boolean; maxSpeed?: number; maxSeconds?: number; step?: number } = {},
): void {
  const touch = opts.touch ?? false;
  const step = opts.step ?? 1 / 60;
  const maxSpeed = opts.maxSpeed ?? Number.POSITIVE_INFINITY;
  let finger = layout.sub.y + layout.sub.h / 2;
  host.pointer(900, finger, touch, touch);
  host.runUntil(
    () => {
      // o que está na tela: pares pelas cópias (canto do grupo = canto do $1) e o submarino
      const sub = host.ctx.obj('Sub').bounds();
      const pairs = host.clones('cano').map((c, i) => ({ id: i, x: c.bounds().x, y: c.bounds().y, coin: true }));
      const pair = nextPair(pairs, sub.y, layout);
      if (pair) {
        const want = aimFor(pair, layout);
        const d = maxSpeed * step;
        finger = d >= Math.abs(want - finger) ? want : finger + Math.sign(want - finger) * d;
      }
      host.pointer(900, finger, touch, touch);
      return false;
    },
    opts.maxSeconds ?? 120,
    step,
  );
}

/** Roda a simulação pura com o bot até o fim (ou `maxSeconds`). */
export function runSimBot(
  sim: BirdSim,
  botTarget: (finger: number) => number,
  opts: { maxSeconds?: number; dt?: number; boost?: boolean } = {},
): void {
  const dt = opts.dt ?? 1 / 60;
  let finger = sim.layout.sub.y + sim.layout.sub.h / 2;
  for (let t = 0; t < (opts.maxSeconds ?? 120) && sim.outcome === 'playing'; t += dt) {
    finger = botTarget(finger);
    sim.step({ targetY: finger, boost: opts.boost ?? false }, dt);
  }
}

/** Config do projeto como o jogo passa (sem objetos aninhados que o kit não conhece). */
export const asConfig = (c: Partial<BirdConfig>): JsonObject => c as unknown as JsonObject;
