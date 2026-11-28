/**
 * Apoio dos testes do Heli (G3, dona): slide SINTÉTICO com a convenção de nomes do VBA e o motorista do
 * bot no hospedeiro FALSO — lê só o que está na tela (caixas dos objetos e das cópias) e aperta AÇÕES,
 * como o jogador no teclado ou nos botões da tela.
 */
import type { Rect, Slide } from '@vnbobo/format';
import type { ObjectApi } from '@vnbobo/runtime/core';
import { heliBot, type HeliBotOptions } from '../src/heli/bot.ts';
import { HELI_DEFAULTS, type HeliConfig } from '../src/heli/config.ts';
import { HELI_ENEMY_TAG, heliLayout } from '../src/heli/index.ts';
import type { HeliLayout } from '../src/heli/sim.ts';
import { defineGame } from '../src/index.ts';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';

/** Faixas sintéticas no espírito do slide (palco 960 × 540, ~99 pt entre faixas). */
export const SYNTH_LANES: Rect[] = [0, 1, 2, 3, 4].map((i) => ({ x: -90, y: 40 + 99 * i, w: 66, h: 80 }));

/** Slide sintético para o falso (caixas em pt do palco, também as dos filhos). */
export function heliSlideObjects(): FakeObjectSpec[] {
  return [
    ...SYNTH_LANES.map((b, i) => ({ name: `Vó${i + 1}`, ...b })),
    {
      name: 'Heli',
      x: 770,
      y: 200,
      w: 180,
      h: 120,
      children: [
        { name: 'Saida', x: 810, y: 296, w: 7, h: 4 },
        { name: 'Base', x: 770, y: 200, w: 180, h: 120 },
      ],
    },
    { name: 'Tiro', x: -100, y: 254, w: 40, h: 40 },
    { name: 'Timerzão', x: 440, y: 4, w: 78, h: 29, text: '0s' },
    { name: 'Explo', x: 210, y: 216, w: 125, h: 125 },
    { name: '5', x: 0, y: 0, w: 960, h: 540, hidden: true, text: 'morreu' },
  ];
}

/** O layout que o módulo lê (numa execução-sonda, antes de ele mexer em nada). */
export function layoutOf(
  source: { objects?: readonly FakeObjectSpec[]; slide?: Slide },
  cfg: HeliConfig = HELI_DEFAULTS,
): HeliLayout {
  let out: HeliLayout | null = null;
  startFakeModule(
    defineGame({
      id: 'probe',
      create(ctx) {
        out = heliLayout(ctx, cfg).layout;
        return {};
      },
    }),
    source,
  );
  if (!out) throw new Error('layout não lido');
  return out;
}

export interface BotRun {
  outcome: string | null;
  time: number;
  /** Quando o overlay de morte apareceu (s de jogo; `null` = não morreu). */
  deathAt: number | null;
  /** Velhas que sumiram sem passar da borda (abatidas). */
  kills: number;
  /** Quadros com Fogo apertado enquanto ↑ ou ↓ estava segurado. */
  fireWhileMoving: number;
  /** Máximo de velhas DENTRO do palco ao mesmo tempo. */
  maxOnScreen: number;
  errors: readonly string[];
}

/**
 * Joga até o fim: a cada quadro lê as caixas, decide (`heliBot`) e aperta/solta `up`/`down`/`confirm`;
 * na morte, toca no overlay depois de `deathConfirmDelayS` (antes o toque não vale). `idle` = o jogador parado
 * (não aperta nada).
 */
export function playBot(
  host: FakeHost,
  layout: HeliLayout,
  cfg: HeliConfig,
  opts: { idle?: boolean; maxSeconds?: number; bot?: HeliBotOptions } = {},
): BotRun {
  const held = { up: false, down: false, confirm: false };
  const set = (a: keyof typeof held, on: boolean): void => {
    if (held[a] === on) return;
    held[a] = on;
    if (on) host.press(a);
    else host.release(a);
  };
  const heli = host.ctx.obj(cfg.names.heli);
  const shot = host.ctx.obj(cfg.names.shot);
  const death = host.ctx.find(cfg.names.death);
  let alive = new Set<ObjectApi>();
  let kills = 0;
  let fireWhileMoving = 0;
  let maxOnScreen = 0;
  let tapped = false;
  let deathAt: number | null = null;
  const limit = opts.maxSeconds ?? cfg.durationS + 15;
  while (!host.ended && host.time < limit) {
    const clones = host.clones(HELI_ENEMY_TAG);
    const enemies = clones.map((c) => c.bounds());
    maxOnScreen = Math.max(maxOnScreen, enemies.filter((e) => e.x + e.w > 0 && e.x < layout.stage.w).length);
    if (death?.visible) {
      deathAt ??= host.time;
      if (!tapped && host.time - deathAt >= cfg.deathConfirmDelayS) {
        host.tap(480, 270, true);
        tapped = true;
      }
    } else if (!opts.idle) {
      const d = heliBot(
        { heli: { x: heli.x, y: heli.y }, shot: shot.visible ? shot.bounds() : null, enemies },
        layout,
        cfg,
        opts.bot,
      );
      set('up', d.vertical < 0);
      set('down', d.vertical > 0);
      set('confirm', d.fire);
      if (d.fire && d.vertical !== 0) fireWhileMoving++;
    }
    host.frame();
    const now = new Set(host.clones(HELI_ENEMY_TAG));
    for (const c of alive) if (!now.has(c) && !host.ended) kills++;
    alive = now;
  }
  return { outcome: host.outcome, time: host.time, deathAt, kills, fireWhileMoving, maxOnScreen, errors: host.errors };
}
