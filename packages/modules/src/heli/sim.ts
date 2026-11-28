/**
 * Simulação PURA do Heli (sem objetos: caixas e números), determinística com a mesma fonte de sorteio
 * (`ctx.rand` no jogo, `seededRand` nos testes). Dono: G3. Fonte: HeliCore (`local/extract/sub_ep1/
 * vba.txt`, `UpdateHelicore`/`SpawnarVelha`/`ArrumarVelhas`; relatório `vba_sub_minigames.md` §2.3).
 *
 * Um passo segue a ordem do `UpdateHelicore`: helicóptero → tiro → relógio → nascer velha → explosão →
 * velhas (andar, passar da borda = morte, acerto) → fim do tempo = vitória. Correções (DECISOES #10):
 * - o tiro DISPONÍVEL não está no mundo (no VBA ele ficava estacionado logo à esquerda da tela, visível,
 *   e matava a velha que nascesse na altura dele);
 * - depois de um acerto as outras velhas continuam andando no mesmo passo (o `GoTo VelhaSkip` as
 *   congelava por um quadro);
 * - a explosão some a `explosionFadePerS` de verdade (a fórmula do VBA somava a transparência duas
 *   vezes no teste e cortava a explosão pela metade);
 * - os limites de subir/descer são os do VBA, sem passar deles um passo (o VBA testava antes de mover).
 * Robustez (não é do VBA, que tinha o mesmo teste por quadro): o acerto é testado no FIM do passo; um passo
 * mais longo que `maxHeliStep` (quadro longo de um celular fraco — o runtime deixa chegar a 0,1 s) é feito em
 * pedaços iguais, e o tiro não atravessa a velha sem acertar. Nos quadros normais (até ~18 fps no slide real) nada
 * muda.
 */
import type { Rect } from '@vnbobo/format';
import { overlaps } from '../kit/collide.ts';
import { uniformInt, vbaRandomInt, type RandLike } from '../kit/rng.ts';
import { Countdown, Interval } from '../kit/timers.ts';
import type { HeliConfig } from './config.ts';

/** Geometria lida do slide (pt do palco). */
export interface HeliLayout {
  stage: { w: number; h: number };
  /** Tamanho do helicóptero (o grupo `Heli`). */
  heli: { w: number; h: number };
  /** Canto da boca (`Saida`) em relação ao canto do helicóptero. */
  muzzle: { dx: number; dy: number };
  /** Tamanho do tiro. */
  shot: { w: number; h: number };
  /** Caixa de nascimento de cada faixa (os moldes `Vó1..N`, na ordem). */
  lanes: readonly Rect[];
}

/** Entrada de um passo (ações, não teclas). */
export interface HeliInput {
  /** −1 sobe, +1 desce (o eixo `vertical` do runtime: teclado ou botões da tela). */
  vertical: number;
  /** Fogo segurado ou apertado neste quadro (o `GetKey` do VBA é "segurando"). */
  fire: boolean;
}

export interface HeliEnemy {
  readonly id: number;
  /** Faixa 1-based (o `RV` de `Vó<RV>`). */
  readonly lane: number;
  box: Rect;
}

/** O que mudou num passo (para a ligação com os objetos). */
export interface HeliEvents {
  fired: boolean;
  spawned: HeliEnemy[];
  /**
   * Velhas abatidas neste passo, na ordem (um tiro por vez: em geral 0 ou 1; um passo longo feito em pedaços
   * pode ter mais de uma, como teria em vários quadros curtos).
   */
  killed: HeliEnemy[];
  /** Velha que passou da borda (= morte). */
  escaped: HeliEnemy | null;
}

export type HeliOutcome = 'playing' | 'win' | 'lose';

/** Faixa sorteada (1..lanes): `uniform` (padrão) ou `vbaRound` (o `RandomInt` com `Round` do VBA). */
export function pickLane(rand: RandLike, choice: string, lanes: number): number {
  return choice === 'vbaRound' ? vbaRandomInt(rand, 1, lanes) : uniformInt(rand, 1, lanes);
}

/** Limites do canto de cima do helicóptero (VBA: sobe enquanto `Top + H/1.2 > 0`; desce enquanto `Top + H < SlideHeight`). */
export function heliRange(layout: HeliLayout, cfg: HeliConfig): { minY: number; maxY: number } {
  return { minY: -layout.heli.h * cfg.heliOverTop, maxY: layout.stage.h - layout.heli.h };
}

/** Caixa do tiro saindo de um helicóptero com o canto em `heli`. */
export function shotSpawn(heli: { x: number; y: number }, layout: HeliLayout, cfg: HeliConfig): Rect {
  return {
    x: heli.x + layout.muzzle.dx + cfg.shotFromMuzzle.x,
    y: heli.y + layout.muzzle.dy + cfg.shotFromMuzzle.y,
    w: layout.shot.w,
    h: layout.shot.h,
  };
}

/** Teto de pedaços por passo (só contra `dt` absurdo; o runtime entrega no máximo 0,1 s). */
const MAX_SUBSTEPS = 10_000;

/**
 * Maior passo (s) em que o tiro não "atravessa" uma velha: o acerto é testado no fim do passo, então o
 * deslocamento RELATIVO tiro × velha num passo tem de ficar abaixo da janela de sobreposição (em X, a largura do
 * tiro + a da velha mais estreita; em Y, as alturas). Metade dela: toda passagem cai DUAS vezes dentro da janela.
 * Slide real (o hospedeiro devolve a caixa GIRADA da velha, 67,1 × 80,9 pt): (40,4 + 67,1) pt / (800 + 200) pt/s
 * / 2 ≈ 0,054 s — nessa geometria nem o passo de 0,1 s atravessaria (aproximação de 100 pt < janela de 107,5 pt);
 * os pedaços são robustez para velhas mais estreitas. `Infinity` = sem limite (nada se aproxima).
 */
export function maxHeliStep(layout: HeliLayout, cfg: HeliConfig): number {
  const minW = Math.min(...layout.lanes.map((b) => b.w));
  const minH = Math.min(...layout.lanes.map((b) => b.h));
  const vx = Math.abs(cfg.shotSpeedX - cfg.enemySpeed);
  const vy = Math.abs(cfg.shotSpeedY);
  const limit = Math.min(
    vx > 0 ? (layout.shot.w + minW) / vx : Infinity,
    vy > 0 ? (layout.shot.h + minH) / vy : Infinity,
  );
  return limit > 0 ? limit / 2 : Infinity;
}

/** Tiro fora da tela (volta a ficar disponível): `Left + Width < 0 Or Top - Height > SlideHeight`. */
export function shotGone(shot: Rect, stage: { w: number; h: number }): boolean {
  return shot.x + shot.w < 0 || shot.y - shot.h > stage.h;
}

export class HeliSim {
  readonly layout: HeliLayout;
  readonly cfg: HeliConfig;
  /** O "Timerzão". */
  readonly clock: Countdown;
  /** Canto de cima à esquerda do helicóptero. */
  readonly heli: { x: number; y: number };
  /** Tiro em voo; `null` = disponível. */
  shot: Rect | null = null;
  enemies: HeliEnemy[] = [];
  /** Explosão: centro e opacidade (1 → 0); `null` = apagada. */
  explosion: { x: number; y: number; opacity: number } | null = null;
  outcome: HeliOutcome = 'playing';
  /** Segundos de jogo simulados. */
  elapsed = 0;
  /** Velhas abatidas / que nasceram (relatório do bot). */
  kills = 0;
  spawns = 0;
  private readonly rand: RandLike;
  private readonly spawnTimer: Interval;
  private readonly range: { minY: number; maxY: number };
  /** `maxHeliStep` desta geometria. */
  private readonly maxStep: number;
  private nextId = 1;

  constructor(layout: HeliLayout, cfg: HeliConfig, rand: RandLike, start: { x: number; y: number } = cfg.heliStart) {
    if (!layout.lanes.length) throw new RangeError('heli: nenhuma faixa');
    this.layout = layout;
    this.cfg = cfg;
    this.rand = rand;
    this.clock = new Countdown(cfg.durationS);
    this.spawnTimer = new Interval(cfg.spawnEveryS);
    this.range = heliRange(layout, cfg);
    this.maxStep = maxHeliStep(layout, cfg);
    this.heli = { x: start.x, y: Math.min(this.range.maxY, Math.max(this.range.minY, start.y)) };
  }

  /**
   * Um passo de `dt` s (a mesma entrada vale o passo todo). Mais longo que `maxHeliStep`: feito em pedaços
   * iguais (= vários quadros curtos). Depois do fim (`outcome` ≠ `playing`) não muda mais nada.
   */
  step(input: HeliInput, dt: number): HeliEvents {
    const ev: HeliEvents = { fired: false, spawned: [], killed: [], escaped: null };
    if (this.outcome !== 'playing' || !(dt > 0)) return ev;
    const n = Math.min(MAX_SUBSTEPS, Math.max(1, Math.ceil(dt / this.maxStep - 1e-9)));
    for (let i = 0; i < n && this.outcome === 'playing'; i++) this.advance(input, n === 1 ? dt : dt / n, ev);
    return ev;
  }

  /** Um pedaço de passo, na ordem do `UpdateHelicore`; junta o que mudou em `ev`. */
  private advance(input: HeliInput, dt: number, ev: HeliEvents): void {
    const cfg = this.cfg;
    const stage = this.layout.stage;
    this.elapsed += dt;

    // helicóptero (os dois sentidos testados à parte, como o VBA: segurar os dois = parado)
    const v = Math.max(-1, Math.min(1, input.vertical || 0));
    if (v < 0 && this.heli.y > this.range.minY)
      this.heli.y = Math.max(this.range.minY, this.heli.y + v * cfg.playerSpeed * dt);
    if (v > 0 && this.heli.y < this.range.maxY)
      this.heli.y = Math.min(this.range.maxY, this.heli.y + v * cfg.playerSpeed * dt);

    // tiro: sai da boca se disponível; senão anda e volta a ficar disponível ao sair da tela
    if (!this.shot) {
      if (input.fire) {
        this.shot = shotSpawn(this.heli, this.layout, cfg);
        ev.fired = true;
      }
    } else {
      this.shot.x += cfg.shotSpeedX * dt;
      this.shot.y += cfg.shotSpeedY * dt;
      if (shotGone(this.shot, stage)) this.shot = null;
    }

    this.clock.update(dt);

    for (let n = this.spawnTimer.update(dt); n > 0; n--) {
      const lane = pickLane(this.rand, cfg.laneChoice, this.layout.lanes.length);
      const b = this.layout.lanes[lane - 1] as Rect;
      const e: HeliEnemy = { id: this.nextId++, lane, box: { ...b } };
      this.enemies.push(e);
      ev.spawned.push(e);
      this.spawns++;
    }

    if (this.explosion) {
      this.explosion.opacity -= cfg.explosionFadePerS * dt;
      if (this.explosion.opacity <= 0) this.explosion = null;
    }

    for (const e of this.enemies) {
      e.box.x += cfg.enemySpeed * dt;
      if (e.box.x > stage.w) {
        ev.escaped = e;
        this.outcome = 'lose';
        return;
      }
    }
    if (this.shot) {
      const i = this.enemies.findIndex((e) => overlaps(e.box, this.shot as Rect));
      if (i >= 0) {
        const e = this.enemies[i] as HeliEnemy;
        this.enemies.splice(i, 1);
        this.explosion = { x: e.box.x + e.box.w / 2, y: e.box.y + e.box.h / 2, opacity: 1 };
        this.shot = null;
        ev.killed.push(e);
        this.kills++;
      }
    }

    if (this.clock.left <= 1e-9) this.outcome = 'win';
  }
}
