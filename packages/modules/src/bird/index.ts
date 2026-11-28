/**
 * BIRD (ep2, slide 573 — BirdCore): o submarino segue a ALTURA do dedo/mouse, passa pelos vãos dos canos
 * e pega as moedas até a meta. DECISOES #8 (o dedo controla a altura) e #18c (tocar no submarino NÃO
 * reinicia — no perfil, `dropClick` dos slides 574–577/619–623). Dono: G4 (`docs/PLANO_F2.md`).
 *
 * Simulação em `sim.ts` (pura); aqui só a ligação com os objetos do slide, pelo NOME (`config.names`):
 * `Sub` (o x fica, o y segue), `Coll` (caixa de colisão, presa ao submarino), `Cano` (grupo-molde com
 * `$1`/`$2`/`Coin`, clonado com a etiqueta `cano`; a moeda é filha da CÓPIA), `Pontos` (placar) e o
 * overlay de morte `4`. Entrada: no mouse, a altura do cursor SEMPRE (como no PC original; depois da pausa,
 * só quando o cursor volta ao submarino — o jogo espera); no toque, a do dedo ENQUANTO ele está na tela
 * (soltar = o submarino fica), menos em cima do botão de pausa do slide (`Pontos`, com folga — tocar nele
 * pausa sem levar o submarino ao canto); acelerador = ação `boost` (Shift, por `Project.input.bindings` — sem
 * a ligação não há acelerador; no toque não há). Resultado: meta → `go.win()`; cano → overlay `4` → toque
 * (ou confirmar; o toque que fecha a pausa não conta) → `go.lose()`. O módulo não navega.
 */
import type { ModuleContext, ObjectApi } from '@vnbobo/runtime/core';
import { inset } from '../kit/collide.ts';
import { configFor } from '../kit/config.ts';
import { defineGame, type GameController } from '../kit/define.ts';
import { createCounter } from '../kit/hud.ts';
import { ACTION } from '../kit/input.ts';
import { MissingObjectsError, createSpawner, findDeep, requireObjects } from '../kit/sprites.ts';
import type { BuiltinModule } from '../types.ts';
import { BIRD_DEFAULTS, type BirdConfig } from './config.ts';
import { BirdSim, MouseGrip, steerTarget, type BirdLayout, type BirdPair } from './sim.ts';

/** Etiqueta das cópias do par de canos (o `BolsaCano` do VBA). */
export const BIRD_PIPE_TAG = 'cano';

/** Tela de morte: quando morreu (relógio do jogo), se já aceita toque e se há um toque esperando o quadro seguinte. */
interface DeadState {
  at: number;
  armed: boolean;
  tapPending: boolean;
}

export interface BirdObjects {
  sub: ObjectApi;
  /** `Coll` (null = a caixa do próprio submarino). */
  hitbox: ObjectApi | null;
  pipes: ObjectApi;
  score: ObjectApi | null;
  /** Botão de pausa do slide (`names.pause`; no SUB é o próprio placar). */
  pause: ObjectApi | null;
  death: ObjectApi | null;
}

/** Lê a geometria do slide (caixas BASE, antes de o módulo mexer). */
export function birdLayout(ctx: ModuleContext, cfg: BirdConfig): { layout: BirdLayout; objects: BirdObjects } {
  const n = cfg.names;
  const req = requireObjects(ctx, 'bird', [n.sub, n.pipes]);
  const sub = req[n.sub] as ObjectApi;
  const pipes = req[n.pipes] as ObjectApi;
  const parts = { top: findDeep(pipes, n.top), bottom: findDeep(pipes, n.bottom), coin: findDeep(pipes, n.coin) };
  const missing = (['top', 'bottom', 'coin'] as const).filter((k) => !parts[k]).map((k) => `${n.pipes}/${n[k]}`);
  if (missing.length) throw new MissingObjectsError('bird', missing);
  const hitbox = ctx.find(n.hitbox);
  const sb = sub.bounds();
  const hb = hitbox?.bounds() ?? sb;
  const pb = pipes.bounds();
  const rel = (o: ObjectApi): { x: number; y: number; w: number; h: number } => {
    const b = o.bounds();
    return { x: b.x - pb.x, y: b.y - pb.y, w: b.w, h: b.h };
  };
  return {
    layout: {
      stage: { ...ctx.stage },
      sub: sb,
      hitbox: { dx: hb.x - sb.x, dy: hb.y - sb.y, w: hb.w, h: hb.h },
      pipe: {
        x: pb.x,
        w: pb.w,
        top: rel(parts.top as ObjectApi),
        bottom: rel(parts.bottom as ObjectApi),
        coin: rel(parts.coin as ObjectApi),
      },
    },
    objects: { sub, hitbox, pipes, score: ctx.find(n.score), pause: ctx.find(n.pause), death: ctx.find(n.death) },
  };
}

function createBird(ctx: ModuleContext): GameController {
  const { config: cfg, variant } = configFor(ctx, BIRD_DEFAULTS);
  const { layout, objects: o } = birdLayout(ctx, cfg);
  const sim = new BirdSim(layout, cfg, ctx.rand);
  ctx.log(
    `bird: ${variant === 'original' ? 'variante original' : 'corrigido'}, topo ${cfg.topChoice}, meta ${cfg.goal}`,
  );
  if (!o.hitbox) ctx.log(`bird: o slide não tem "${cfg.names.hitbox}" (colisão pela caixa do submarino)`);
  if (!o.score) ctx.log(`bird: o slide não tem "${cfg.names.score}" (segue sem placar)`);
  if (!o.death) ctx.log(`bird: o slide não tem "${cfg.names.death}" (a morte encerra direto)`);

  // estado inicial (o `SetarBird`: o arquivo foi salvo no meio de uma partida — placar "30", canos)
  if (o.death) o.death.visible = false;
  const score = o.score ? createCounter(o.score) : null;
  score?.set(0);
  const spawner = createSpawner(ctx, o.pipes, BIRD_PIPE_TAG);
  /** Zona do botão de pausa (pt, com a folga) onde o DEDO não guia o submarino. */
  const pauseZone = o.pause && cfg.pauseGuardPt >= 0 ? inset(o.pause.bounds(), -cfg.pauseGuardPt) : null;
  /** Cópia de cada par vivo, pelo ID da simulação. */
  const clones = new Map<number, ObjectApi>();
  let lastSubY = Number.NaN;
  let hinted = false;
  let mouseHinted = false;
  let dead: DeadState | null = null;
  /** Mouse segurando o submarino (solta na volta da pausa; ver `mouseMode`). */
  const grip = new MouseGrip(cfg.regrabTolPt);
  let ticks = 0;
  let lastResumeTick = Number.NEGATIVE_INFINITY;
  let waitHinted = false;

  /**
   * No MOUSE, a volta da pausa solta o submarino e o jogo ESPERA o cursor voltar ao centro dele (`wait`: nada
   * anda). A API não avisa a volta (pedido 6 ao arquiteto); daqui ela se vê por Esc/P (`pauseAction` apertada
   * num quadro do jogo — pausando, o módulo nem roda) ou pelo relógio recomeçado (`dt` 0 depois do 1º quadro: o
   * runtime zera o relógio do laço em TODA volta; pelo menu do player, é o 1º quadro depois dela). Dois sinais
   * seguidos (Esc e o `dt` 0 do quadro seguinte) valem um. O CLIQUE no "Continuar" do slide de pausa chega no
   * quadro em que a pausa fecha, ainda com `dt` > 0, mas um clique comum no jogo é igual a ele: no quadro de um
   * clique o submarino só FICA (`hold`; os canos andam) e o quadro seguinte decide — `dt` 0 era a volta (solta),
   * senão ele segue o cursor de novo (um quadro de atraso; sem isso, clicar com o mouse andando rápido, com o
   * submarino um quadro atrás do cursor, fazia o jogo esperar à toa — W5).
   */
  const mouseMode = (p: { y: number; touch: boolean } | null, dt: number): 'follow' | 'hold' | 'wait' => {
    const n = ticks++;
    if (!p || p.touch) return 'follow';
    if (n > 0 && (dt === 0 || ctx.input.pressed(cfg.pauseAction))) {
      if (n - lastResumeTick > 1) {
        grip.release();
        waitHinted = false;
      }
      lastResumeTick = n;
    }
    if (grip.update(p.y, sim.subY, layout)) return n > 0 && ctx.input.taps().length > 0 ? 'hold' : 'follow';
    if (!waitHinted) {
      waitHinted = true;
      ctx.log('bird: volta da pausa com o mouse longe do submarino — o jogo espera o cursor voltar a ele');
      if (cfg.mouseRegrabHint) ctx.ui.toast(cfg.mouseRegrabHint);
    }
    return 'wait';
  };

  const spawn = (p: BirdPair): void => {
    clones.set(p.id, spawner.spawn({ x: p.x, y: p.y }));
  };
  const remove = (p: BirdPair): void => {
    const c = clones.get(p.id);
    if (c) spawner.remove(c);
    clones.delete(p.id);
  };
  const hideCoin = (p: BirdPair): void => {
    const c = clones.get(p.id);
    const coin = c ? findDeep(c, cfg.names.coin) : null;
    if (coin) coin.visible = false;
  };

  const render = (): void => {
    if (sim.subY !== lastSubY) {
      lastSubY = sim.subY;
      o.sub.y = sim.subY;
      if (o.hitbox) o.hitbox.y = sim.hitbox.y;
    }
    for (const p of sim.pairs) {
      const c = clones.get(p.id);
      if (c) c.x = p.x;
    }
    score?.set(sim.score);
  };

  const die = (): void => {
    dead = { at: ctx.elapsed(), armed: false, tapPending: false };
    // as cópias ficam ACIMA do overlay (sem ordem de desenho na API): quase transparentes, como se estivessem
    // por baixo dele, sem cobrir o texto
    for (const c of clones.values()) c.opacity = cfg.deathPipeOpacity;
    if (o.death) o.death.visible = true;
    else ctx.go.lose();
  };

  /**
   * Morte: o dedo/botão que guiava precisa soltar (e passar o tempo) antes de um toque contar. O toque vale
   * no quadro SEGUINTE, se ele não for o da volta da pausa (`dt` 0 — o runtime recomeça o relógio): o clique
   * no "Continuar" do slide de pausa (no SUB, no lugar do placar) chega ao módulo como toque no quadro em
   * que a pausa fecha e, sem isso, pulava a tela de morte (revisão da G4). Confirmar (teclado) vale na hora.
   */
  const tickDead = (d: DeadState, dt: number): void => {
    const p = ctx.input.pointer();
    const tapped = ctx.input.taps().length > 0;
    if (!d.armed) {
      if (ctx.elapsed() - d.at >= cfg.deathConfirmDelayS && !p?.down && !tapped) d.armed = true;
      return;
    }
    if (d.tapPending) {
      d.tapPending = false;
      if (dt > 0) {
        ctx.go.lose();
        return;
      }
      ctx.log('bird: o toque que fechou a pausa não confirma a tela de morte');
    }
    if (ctx.input.pressed(ACTION.confirm)) ctx.go.lose();
    else if (tapped) d.tapPending = true;
  };

  return {
    tick(dt) {
      if (dead) {
        tickDead(dead, dt);
        return;
      }
      const p = ctx.input.pointer();
      if (p?.touch && !hinted) {
        hinted = true;
        if (cfg.touchHint) ctx.ui.toast(cfg.touchHint);
      }
      if (p && !p.touch && !mouseHinted) {
        mouseHinted = true;
        if (cfg.mouseHint) ctx.ui.toast(cfg.mouseHint);
      }
      // mouse: sempre (o cursor é o submarino, como no PC) — menos esperando o cursor depois da pausa e no
      // quadro de um clique; dedo: só enquanto toca e fora da pausa
      const mode = mouseMode(p, dt);
      if (mode !== 'wait') {
        const targetY = mode === 'hold' ? null : steerTarget(p, pauseZone);
        const boost = ctx.input.held(cfg.boostAction);
        const ev = sim.step({ targetY, boost }, dt);
        for (const pair of ev.removed) remove(pair);
        for (const pair of ev.spawned) spawn(pair);
        for (const pair of ev.coins) hideCoin(pair);
        render();
      }
      if (sim.outcome === 'win') ctx.go.win();
      else if (sim.outcome === 'lose') die();
    },
    devWin() {
      sim.devWin();
      score?.set(sim.score);
    },
  };
}

export const MODULE: BuiltinModule = {
  name: 'bird',
  title: 'Submarino',
  // pronto (critério da G4 MEDIDO no Edge — seção G4 do CONTRACT): o player publicado usa
  status: 'ready',
  owner: 'G4',
  module: defineGame({ id: 'bird', title: 'Submarino', create: createBird }),
};
