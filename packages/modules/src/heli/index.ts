/**
 * HELI (ep1, slide 470 — HeliCore): sobreviver ao "Timerzão" atirando nas velhas que atravessam 5 faixas;
 * uma que passa da borda = morte. Dono: G3 (`docs/PLANO_F2.md`).
 *
 * Simulação em `sim.ts` (pura); aqui só a ligação com os objetos do slide, pelo NOME (`config.names`):
 * `Heli` (grupo, com a boca `Saida`), `Tiro`, `Vó1..5` (moldes das faixas, clonados com a etiqueta
 * `velha`), `Timerzão`, `Explo` e o overlay de morte `5`. Controles: no toque, ↑ ↓ | Fogo na tela
 * (`showControls(ctx, 'upDownFire')` — DECISOES #8); no PC, setas/WASD e Espaço/Enter/Z/E (as ações
 * `up`/`down`/`confirm` do runtime — as teclas do VBA). Resultado: tempo esgotado → `go.win()`; velha
 * passou → overlay `5` (no toque, ↑ ↓ somem e o Fogo vira "Continuar") → toque ou confirmar, depois de
 * `deathConfirmDelayS` → `go.lose()`.
 * O módulo não navega.
 */
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { configFor } from '../kit/config.ts';
import { defineGame, type GameController } from '../kit/define.ts';
import { ACTION, CONTROL_PRESETS, showControls } from '../kit/input.ts';
import { MissingObjectsError, createSpawner, findDeep, requireObjects } from '../kit/sprites.ts';
import { countdownText } from '../kit/timers.ts';
import type { BuiltinModule } from '../types.ts';
import { HELI_DEFAULTS, type HeliConfig } from './config.ts';
import { HeliSim, type HeliEnemy, type HeliLayout } from './sim.ts';

/** Etiqueta das cópias das velhas (o `$velha` do VBA). */
export const HELI_ENEMY_TAG = 'velha';

/** Valores aceitos de `config.laneChoice` (`pickLane`). */
const LANE_CHOICES: readonly string[] = ['uniform', 'vbaRound'];

/** Lê a geometria do slide (caixas BASE, antes de o módulo mexer). */
export function heliLayout(ctx: ModuleContext, cfg: HeliConfig): { layout: HeliLayout; objects: HeliObjects } {
  const n = cfg.names;
  const laneNames = Array.from({ length: Math.max(1, Math.floor(n.lanes)) }, (_, i) => `${n.lanePrefix}${i + 1}`);
  const req = requireObjects(ctx, 'heli', [n.heli, n.shot, ...laneNames]);
  const get = (name: string): ObjectApi => req[name] as ObjectApi;
  const heli = get(n.heli);
  const muzzle = findDeep(heli, n.muzzle) ?? ctx.find(n.muzzle);
  if (!muzzle) throw new MissingObjectsError('heli', [n.muzzle]);
  const hb = heli.bounds();
  const mb = muzzle.bounds();
  const shot = get(n.shot);
  const lanes = laneNames.map(get);
  return {
    layout: {
      stage: { ...ctx.stage },
      heli: { w: hb.w, h: hb.h },
      muzzle: { dx: mb.x - hb.x, dy: mb.y - hb.y },
      shot: { w: shot.w, h: shot.h },
      lanes: lanes.map((o) => o.bounds()),
    },
    objects: {
      heli,
      shot,
      lanes,
      timer: ctx.find(n.timer),
      explosion: ctx.find(n.explosion),
      death: ctx.find(n.death),
    },
  };
}

export interface HeliObjects {
  heli: ObjectApi;
  shot: ObjectApi;
  lanes: ObjectApi[];
  timer: ObjectApi | null;
  explosion: ObjectApi | null;
  death: ObjectApi | null;
}

function createHeli(ctx: ModuleContext): GameController {
  const { config: cfg, variant } = configFor(ctx, HELI_DEFAULTS);
  const { layout, objects: o } = heliLayout(ctx, cfg);
  const sim = new HeliSim(layout, cfg, ctx.rand);
  ctx.log(`heli: ${variant === 'original' ? 'variante original' : 'corrigido'}, faixas ${cfg.laneChoice}`);
  if (!LANE_CHOICES.includes(cfg.laneChoice))
    ctx.log(`heli: config laneChoice "${cfg.laneChoice}" desconhecido (usando uniform)`);
  for (const w of [
    o.timer ? null : cfg.names.timer,
    o.explosion ? null : cfg.names.explosion,
    o.death ? null : cfg.names.death,
  ])
    if (w) ctx.log(`heli: o slide não tem "${w}" (segue sem)`);

  // estado inicial (o `ArrumarVelhas`: o arquivo foi salvo no meio de uma partida)
  o.heli.x = sim.heli.x;
  o.heli.y = sim.heli.y;
  o.shot.visible = false;
  if (o.explosion) o.explosion.visible = false;
  if (o.death) o.death.visible = false;
  const showTime = o.timer ? countdownText(o.timer, sim.clock) : (): void => undefined;

  // um gerador por molde (`Vó<faixa>`); a cópia de cada velha guardada pelo ID da simulação
  const spawners = o.lanes.map((t) => createSpawner(ctx, t, HELI_ENEMY_TAG));
  const clones = new Map<number, { obj: ObjectApi; lane: number }>();

  showControls(ctx, 'upDownFire');

  let lastHeliY = sim.heli.y;
  let shotVisible = false;
  let exploVisible = false;
  let dead: { at: number } | null = null;

  const spawn = (e: HeliEnemy): void => {
    const s = spawners[e.lane - 1];
    if (!s) return;
    clones.set(e.id, { obj: s.spawn({ x: e.box.x, y: e.box.y }), lane: e.lane });
  };
  const remove = (e: HeliEnemy): void => {
    const c = clones.get(e.id);
    if (!c) return;
    spawners[c.lane - 1]?.remove(c.obj);
    clones.delete(e.id);
  };

  const render = (): void => {
    if (sim.heli.y !== lastHeliY) {
      o.heli.y = sim.heli.y;
      lastHeliY = sim.heli.y;
    }
    if (sim.shot) {
      o.shot.x = sim.shot.x;
      o.shot.y = sim.shot.y;
    }
    if (!!sim.shot !== shotVisible) {
      shotVisible = !!sim.shot;
      o.shot.visible = shotVisible;
    }
    for (const e of sim.enemies) {
      const c = clones.get(e.id);
      if (c) c.obj.x = e.box.x;
    }
    if (o.explosion) {
      const ex = sim.explosion;
      if (ex) {
        o.explosion.x = ex.x - o.explosion.w / 2;
        o.explosion.y = ex.y - o.explosion.h / 2;
        o.explosion.opacity = Math.max(0, Math.min(1, ex.opacity));
      }
      if (!!ex !== exploVisible) {
        exploVisible = !!ex;
        o.explosion.visible = exploVisible;
      }
    }
    showTime();
  };

  const die = (): void => {
    dead = { at: ctx.elapsed() };
    for (const { obj } of clones.values()) obj.opacity = cfg.deathDimEnemies;
    if (!o.death) {
      ctx.go.lose();
      return;
    }
    o.death.visible = true;
    // no toque: ↑ ↓ somem e o Fogo vira "Continuar" no mesmo canto — `row` (botão com a largura do texto; o
    // redondo de 64 px do `split` corta a palavra), ancorado embaixo à direita como o Fogo: o centro dele cai dentro
    ctx.controls({ [ACTION.confirm]: cfg.deathControlLabel }, CONTROL_PRESETS.fire.opts);
  };

  return {
    tick(dt) {
      if (dead) {
        // toque no palco e confirmar só valem depois do atraso: quem martelava o Fogo (no botão ou, sem faixa
        // lateral, no palco ao lado dele — 16:9) não pula a tela de morte sem vê-la
        const waited = ctx.elapsed() - dead.at >= cfg.deathConfirmDelayS;
        if (waited && (ctx.input.taps().length > 0 || ctx.input.pressed(ACTION.confirm))) ctx.go.lose();
        return;
      }
      const input = {
        vertical: ctx.input.axis('vertical'),
        fire: ctx.input.held(ACTION.fire) || ctx.input.pressed(ACTION.fire),
      };
      const ev = sim.step(input, dt);
      for (const e of ev.spawned) spawn(e);
      for (const e of ev.killed) remove(e);
      render();
      if (sim.outcome === 'lose') die();
      else if (sim.outcome === 'win') ctx.go.win();
    },
    devWin() {
      sim.clock.update(sim.clock.left);
      showTime();
    },
  };
}

export const MODULE: BuiltinModule = {
  name: 'heli',
  title: 'Helicóptero',
  // `ready` (13/10/2026): critério da G3 medido — testes puros/falso/slide real + Edge Android (toque, multitoque,
  // CPU 4×) e PC; números na seção G3 do CONTRACT
  status: 'ready',
  owner: 'G3',
  options: [
    {
      key: 'variant',
      label: 'Helicóptero com o sorteio original',
      kind: 'toggle',
      on: 'original',
      help: 'As velhas saem menos nas faixas de cima e de baixo, como no PowerPoint.',
    },
  ],
  module: defineGame({ id: 'heli', title: 'Helicóptero', create: createHeli }),
};
