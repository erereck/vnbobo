/**
 * Simulação PURA do Bird (caixas e números, sem objetos), determinística com a mesma fonte de sorteio
 * (`ctx.rand` no jogo, `seededRand` nos testes). Dono: G4. Fonte: BirdCore (`local/extract/sub_ep2/
 * vba.txt`, `SetarBird`/`BirdLoop`; relatório `vba_sub_minigames.md` §2.4).
 *
 * Um passo segue a ordem do `BirdLoop`: (no 1º passo, o par que o VBA cria ANTES do laço) → submarino na
 * altura do dedo/mouse → nascer par (`Wait`) → cada par, do mais velho ao mais novo: andar ou sumir em
 * `despawnX`, depois colisão da caixa `Coll` com os canos (morte) e com a moeda (+1 uma vez; meta =
 * vitória). Diferenças do VBA (DECISOES #10/#19 — mesma regra, sem os defeitos):
 * - o submarino fica INTEIRO no palco (no VBA o cursor limitava a −h/2…540−h/2);
 * - o relógio dos pares desconta o excesso do passo (o `Wait` zerava, perdendo até um quadro por par);
 * - sumir um par não congela os outros naquele quadro (o `GoTo removeu` pulava o resto do laço);
 * - sorteio do topo UNIFORME (`vbaRound` só na variante `original`);
 * - no mouse, voltar da pausa não teleporta o submarino até o cursor (`MouseGrip`; o VBA nem pausava o laço).
 */
import type { Rect } from '@vnbobo/format';
import { clamp, contains, overlaps } from '../kit/collide.ts';
import { uniformInt, vbaRandomInt, type RandLike } from '../kit/rng.ts';
import type { BirdConfig } from './config.ts';

/** Geometria lida do slide (pt do palco). */
export interface BirdLayout {
  stage: { w: number; h: number };
  /** Caixa do submarino no slide (o x não muda; o y é o do começo). */
  sub: Rect;
  /** Caixa de colisão (`Coll`) com o canto RELATIVO ao canto do submarino. */
  hitbox: { dx: number; dy: number; w: number; h: number };
  /**
   * Molde do par (`Cano`): x de nascimento (o do molde, fora da tela), largura e as caixas das peças com o
   * canto RELATIVO ao canto do grupo.
   */
  pipe: { x: number; w: number; top: Rect; bottom: Rect; coin: Rect };
}

/** Entrada de um passo (já traduzida da entrada do jogo). */
export interface BirdInput {
  /** Altura-alvo do CENTRO do submarino (pt; `Bird.Top = GetCursorY - Bird.Height / 2`); `null` = fica. */
  targetY: number | null;
  /** Acelerador segurado (`GetKey(vbKeyShift)`). */
  boost: boolean;
}

/** Um par de canos vivo. */
export interface BirdPair {
  readonly id: number;
  /** Canto esquerdo do grupo (pt). */
  x: number;
  /** Topo do grupo (sorteado em `topRange`). */
  readonly y: number;
  /** A moeda ainda está no vão (some ao ser pega — `BolsaCano(i).Visible = False`). */
  coin: boolean;
}

/** O que mudou num passo (para a ligação com os objetos). */
export interface BirdEvents {
  spawned: BirdPair[];
  /** Pares que passaram de `despawnX` (destruir a cópia). */
  removed: BirdPair[];
  /** Pares cuja moeda foi pega neste passo. */
  coins: BirdPair[];
  /** Par cujo cano a caixa de colisão tocou (= morte). */
  hit: BirdPair | null;
}

export type BirdOutcome = 'playing' | 'win' | 'lose';

/** Topo do grupo sorteado em `topRange`: `uniform` (padrão) ou `vbaRound` (o `RandomInt` com `Round`). */
export function pickTop(rand: RandLike, cfg: Pick<BirdConfig, 'topRange' | 'topChoice'>): number {
  const a = cfg.topRange[0] ?? 0;
  const b = cfg.topRange[1] ?? a;
  return cfg.topChoice === 'vbaRound' ? vbaRandomInt(rand, a, b) : uniformInt(rand, a, b);
}

/** Caixas (pt do palco) das peças de um par. */
export function pairRects(
  pair: Pick<BirdPair, 'x' | 'y'>,
  layout: BirdLayout,
): { top: Rect; bottom: Rect; coin: Rect } {
  const at = (r: Rect): Rect => ({ x: pair.x + r.x, y: pair.y + r.y, w: r.w, h: r.h });
  return { top: at(layout.pipe.top), bottom: at(layout.pipe.bottom), coin: at(layout.pipe.coin) };
}

/** O vão do par: de baixo do cano de cima ao topo do cano de baixo (pt do palco). */
export function pairGap(pair: Pick<BirdPair, 'x' | 'y'>, layout: BirdLayout): { top: number; bottom: number } {
  const { top, bottom } = pairRects(pair, layout);
  return { top: top.y + top.h, bottom: bottom.y };
}

/** Caixa de colisão com o submarino com o canto em `subY` (`Coll.Top = Bird.Top + …`). */
export function subHitbox(subY: number, layout: BirdLayout): Rect {
  const hb = layout.hitbox;
  return { x: layout.sub.x + hb.dx, y: subY + hb.dy, w: hb.w, h: hb.h };
}

/** Ponteiro do jogo (pt do palco), como `ctx.input.pointer()` devolve. */
export interface BirdPointer {
  x: number;
  y: number;
  down: boolean;
  touch: boolean;
}

/**
 * Altura-alvo (`BirdInput.targetY`) pelo ponteiro: mouse SEMPRE (o cursor é o submarino, como no PC
 * original); dedo só ENQUANTO toca (soltar = fica) e FORA de `ignore` — o botão de pausa do slide com folga
 * (`pauseGuardPt`): o dedo que toca nele pausa sem levar o submarino até o canto. `null` = o submarino fica.
 */
export function steerTarget(p: BirdPointer | null, ignore: Rect | null): number | null {
  if (!p) return null;
  if (!p.touch) return p.y;
  if (!p.down || (ignore && contains(ignore, p))) return null;
  return p.y;
}

/**
 * O cursor passou a até `tolPt` da linha do CENTRO do submarino indo de `fromY` a `toY`? Um movimento
 * rápido entre dois quadros, que atravessa a linha, também conta.
 */
export function passesCenter(fromY: number, toY: number, subY: number, layout: BirdLayout, tolPt: number): boolean {
  const c = subY + layout.sub.h / 2;
  return Math.min(fromY, toY) - tolPt <= c && c <= Math.max(fromY, toY) + tolPt;
}

/**
 * O MOUSE segurando o submarino (PC). O cursor É o submarino (como no VBA) enquanto segura; a volta da
 * pausa SOLTA (`release`: o cursor andou pelo menu sem ele) e o submarino só volta a seguir o mouse quando
 * seguir o cursor o moveria no máximo `tolPt` — o cursor passa de novo pelo CENTRO dele, com folga `tolPt`, ou
 * está além da borda do palco com o submarino encostado nela (`update`; até lá o jogo espera). Pelo centro e
 * não por qualquer ponto do desenho: segurar põe o centro no cursor, e o salto fica ≤ `tolPt` (na faixa toda
 * chegaria a meia altura, 44 pt — mais que a sobra da caixa de colisão no vão, ~38 pt). Durante o jogo o
 * cursor está no centro do submarino (ou além da borda, com ele encostado), então soltar e segurar no mesmo
 * quadro não muda nada.
 */
export class MouseGrip {
  held = true;
  readonly tolPt: number;
  /** Última altura do cursor enquanto solto (para o cruzamento entre dois quadros). */
  private lastY: number | null = null;

  constructor(tolPt: number) {
    this.tolPt = Math.max(0, tolPt);
  }

  release(): void {
    this.held = false;
    this.lastY = null;
  }

  /** Cursor em `y` (pt) neste quadro: segura de novo se o salto até ele é ≤ `tolPt` ou se ele cruzou o centro. */
  update(y: number, subY: number, layout: BirdLayout): boolean {
    if (!this.held) {
      this.held =
        Math.abs(subTopFor(y, layout) - subY) <= this.tolPt ||
        passesCenter(this.lastY ?? y, y, subY, layout, this.tolPt);
      this.lastY = this.held ? null : y;
    }
    return this.held;
  }
}

/** Topo do submarino para um centro-alvo, com o submarino inteiro no palco. */
export function subTopFor(targetY: number, layout: BirdLayout): number {
  return clamp(targetY - layout.sub.h / 2, 0, Math.max(0, layout.stage.h - layout.sub.h));
}

export class BirdSim {
  readonly layout: BirdLayout;
  readonly cfg: BirdConfig;
  private readonly rand: RandLike;
  /** Topo do submarino (pt). */
  subY: number;
  /** Pares vivos, do mais velho ao mais novo. */
  pairs: BirdPair[] = [];
  score = 0;
  outcome: BirdOutcome = 'playing';
  /** Segundos simulados. */
  time = 0;
  /** Pares criados desde o começo. */
  spawns = 0;
  private started = false;
  private sinceSpawn = 0;
  private nextId = 1;

  constructor(layout: BirdLayout, cfg: BirdConfig, rand: RandLike) {
    this.layout = layout;
    this.cfg = cfg;
    this.rand = rand;
    this.subY = clamp(layout.sub.y, 0, Math.max(0, layout.stage.h - layout.sub.h));
  }

  /** Caixa de colisão atual. */
  get hitbox(): Rect {
    return subHitbox(this.subY, this.layout);
  }

  private spawn(out: BirdEvents): void {
    const pair: BirdPair = { id: this.nextId++, x: this.layout.pipe.x, y: pickTop(this.rand, this.cfg), coin: true };
    this.pairs.push(pair);
    this.spawns++;
    out.spawned.push(pair);
  }

  step(input: BirdInput, dt: number): BirdEvents {
    const ev: BirdEvents = { spawned: [], removed: [], coins: [], hit: null };
    if (this.outcome !== 'playing') return ev;
    const step = Math.max(0, dt);
    this.time += step;
    if (!this.started) {
      this.started = true;
      this.spawn(ev);
    }
    if (input.targetY !== null && Number.isFinite(input.targetY)) this.subY = subTopFor(input.targetY, this.layout);

    const cfg = this.cfg;
    const period = input.boost ? cfg.boostSpawnEveryS : cfg.spawnEveryS;
    this.sinceSpawn += step;
    if (period > 0 && this.sinceSpawn >= period) {
      this.spawn(ev);
      this.sinceSpawn = Math.min(this.sinceSpawn - period, period);
    }

    const speed = input.boost ? cfg.boostSpeed : cfg.speed;
    const hb = this.hitbox;
    const keep: BirdPair[] = [];
    for (const pair of this.pairs) {
      if (pair.x > cfg.despawnX) pair.x -= speed * step;
      else {
        ev.removed.push(pair);
        continue;
      }
      keep.push(pair);
      if (this.outcome !== 'playing') continue;
      const r = pairRects(pair, this.layout);
      if (overlaps(hb, r.top) || overlaps(hb, r.bottom)) {
        ev.hit = pair;
        this.outcome = 'lose';
        continue;
      }
      if (pair.coin && overlaps(hb, r.coin)) {
        pair.coin = false;
        this.score++;
        ev.coins.push(pair);
        if (this.score >= cfg.goal) this.outcome = 'win';
      }
    }
    this.pairs = keep;
    return ev;
  }

  /** Modo dev ("vencer minigame"): placar na meta. */
  devWin(): void {
    this.score = Math.max(this.score, this.cfg.goal);
    this.outcome = 'win';
  }
}
