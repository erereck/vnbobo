/**
 * Simulação PURA da cirurgia (caixas e números, sem objetos nem hospedeiro), determinística. Dono: G6.
 * Fonte: `Core.Gameplay` do Salve (`local/extract/salve/vba.txt`; relatório `salve.md` §6), na MESMA
 * ordem do laço do VBA, com as correções da DECISOES #10:
 *
 * 1. cursor anda `cursorSpeed` × dt por eixo (setas/WASD; as duas teclas de um eixo se anulam; na
 *    diagonal os dois eixos andam, como no VBA) e fica PRESO no palco (o VBA deixava sair da tela);
 * 2. passar por cima (`InCollision`, caixa estrita) SELECIONA; percorre as opções na ordem do slide e
 *    a última sobreposta vence (`If ... Fill = preto Then Selecionar`); a seleção PERSISTE ao sair;
 * 3. obstáculos `&N`: vai-e-volta horizontal a `obstacleSpeed`, começando no `*N` na direção do texto
 *    (`>` = direita, qualquer outro = esquerda) e invertendo a cada `obstacleFlipMs` — aqui como função
 *    EXATA do tempo de jogo (onda triangular), sem o atraso de um quadro por volta do `Wait`; encostar
 *    no cursor = morte;
 * 4. confirmar: na `#1` vence, em outra morre; SEM seleção → `noSelectionRule` (o VBA lançava
 *    "-1 is not a valid index" e o jogador ficava preso — DECISOES #10);
 * 5. tempo `timeLimitMs` esgotado = morte (comparado com folga de 1e-9 s contra o erro de soma do dt).
 *
 * O primeiro resultado do quadro vale (o VBA, no quadro em que confirmava a certa E o tempo acabava,
 * chamava `GoToSlide` duas vezes e o último — a morte — vencia; aqui vale a vitória).
 */
import type { Rect } from '@vnbobo/format';
import { clamp, overlaps } from '../kit/collide.ts';
import type { SurgeryConfig } from './config.ts';

/** O que fazer ao confirmar sem seleção (o `crash` do VBA não existe aqui). */
export type NoSelectionRule = 'ignore' | 'lose';

/** Números da regra (vindos de `SurgeryConfig` + `params`). */
export interface SurgeryRules {
  timeLimitMs: number;
  cursorSpeed: number;
  obstacleSpeed: number;
  obstacleFlipMs: number;
  confirmWithoutSelection: NoSelectionRule;
}

export interface SurgeryOption {
  box: Rect;
  right: boolean;
}

export interface SurgeryObstacle {
  /** Caixa AGORA (pt do palco). */
  box: Rect;
  /** `x` no início (o do `*N`). */
  startX: number;
  /** Direção inicial (+1 = direita, texto `>`). */
  dir0: 1 | -1;
  /** Direção agora. */
  dir: 1 | -1;
}

export type SurgeryOutcome = 'playing' | 'win' | 'lose';
export type SurgeryCause = 'right' | 'wrong' | 'timeout' | 'obstacle' | 'noSelection';

export interface SurgeryWorld {
  stage: { w: number; h: number };
  cursor: Rect;
  options: readonly SurgeryOption[];
  /** Índice da opção selecionada (persiste depois de sair de cima), ou -1. */
  selected: number;
  obstacles: readonly SurgeryObstacle[];
  /** Segundos de JOGO desde o início. */
  t: number;
  outcome: SurgeryOutcome;
  cause: SurgeryCause | null;
  /** Quantas confirmações sem seleção foram ignoradas (o módulo avisa na 1ª). */
  ignoredConfirms: number;
}

export interface SurgeryInput {
  /** -1..1 (esquerda/direita). */
  dx: number;
  /** -1..1 (cima/baixo). */
  dy: number;
  /** Confirmar NESTE quadro (borda: Enter/Espaço/Z/E, botão OK, clique do mouse). */
  confirm: boolean;
}

/** Geometria inicial lida do slide. */
export interface SurgerySetup {
  stage: { w: number; h: number };
  /** Caixa do cursor JÁ na posição inicial (`cursorStart`). */
  cursor: Rect;
  options: readonly SurgeryOption[];
  /** Caixa do obstáculo JÁ no `*N` + direção inicial. */
  obstacles: readonly { box: Rect; dir0: 1 | -1 }[];
}

/** Folga da comparação do tempo (s): o dt somado 300 vezes não fecha exatamente em 5. */
const TIME_EPS = 1e-9;

/**
 * Regra para "confirmar sem seleção" a partir da config (`crash` e desconhecidos = `ignore`, com aviso
 * — DECISOES #10: o travamento era bug, a variante `original` é SÓ balanceamento).
 */
export function noSelectionRule(value: string): { rule: NoSelectionRule; warning: string | null } {
  if (value === 'ignore' || value === 'lose') return { rule: value, warning: null };
  return {
    rule: 'ignore',
    warning: `confirmWithoutSelection "${value}" não é suportado (o travamento do VBA era bug — DECISOES #10): usando "ignore"`,
  };
}

/**
 * Regras a partir da config e dos `params` do slide (`params.timeLimitMs` > 0 vale sobre a config).
 * `warn` recebe os avisos (o módulo manda para `ctx.log`).
 */
export function surgeryRules(
  cfg: SurgeryConfig,
  params: { readonly [key: string]: unknown } = {},
  warn: (message: string) => void = () => undefined,
): SurgeryRules {
  const ns = noSelectionRule(cfg.confirmWithoutSelection);
  if (ns.warning) warn(ns.warning);
  let timeLimitMs = cfg.timeLimitMs;
  const p = params['timeLimitMs'];
  if (p !== undefined) {
    if (typeof p === 'number' && Number.isFinite(p) && p > 0) timeLimitMs = p;
    else warn(`params.timeLimitMs inválido (${JSON.stringify(p)}): usando ${cfg.timeLimitMs} ms`);
  }
  return {
    timeLimitMs,
    cursorSpeed: cfg.cursorSpeed,
    obstacleSpeed: cfg.obstacleSpeed,
    obstacleFlipMs: cfg.obstacleFlipMs,
    confirmWithoutSelection: ns.rule,
  };
}

export function createSurgery(setup: SurgerySetup): SurgeryWorld {
  return {
    stage: { ...setup.stage },
    cursor: { ...setup.cursor },
    options: setup.options.map((o) => ({ box: { ...o.box }, right: o.right })),
    selected: -1,
    obstacles: setup.obstacles.map((o) => ({ box: { ...o.box }, startX: o.box.x, dir0: o.dir0, dir: o.dir0 })),
    t: 0,
    outcome: 'playing',
    cause: null,
    ignoredConfirms: 0,
  };
}

/**
 * Posição de um obstáculo no tempo `t` (s): onda triangular — anda `speed` na direção inicial por
 * `flip` s, volta pelo mesmo caminho, e assim por diante (o `Wait(1, i & "spd")` do VBA).
 */
export function obstacleAt(
  o: Pick<SurgeryObstacle, 'startX' | 'dir0'>,
  t: number,
  rules: Pick<SurgeryRules, 'obstacleSpeed' | 'obstacleFlipMs'>,
): { x: number; dir: 1 | -1 } {
  const T = rules.obstacleFlipMs / 1000;
  if (!(T > 0) || !(t > 0)) return { x: o.startX, dir: o.dir0 };
  const phase = t % (2 * T);
  const out = phase < T;
  const offset = out ? phase : 2 * T - phase;
  return { x: o.startX + o.dir0 * rules.obstacleSpeed * offset, dir: out ? o.dir0 : (-o.dir0 as 1 | -1) };
}

/** Índice da ÚLTIMA opção (na ordem do slide) sobreposta pela caixa, ou -1 (regra de seleção do VBA). */
export function lastOverlapped(options: readonly SurgeryOption[], box: Rect): number {
  let found = -1;
  for (let i = 0; i < options.length; i++) if (overlaps(box, (options[i] as SurgeryOption).box)) found = i;
  return found;
}

/** Cursor preso no palco. */
export function clampToStage(box: Rect, stage: { w: number; h: number }): Rect {
  return {
    x: clamp(box.x, 0, Math.max(0, stage.w - box.w)),
    y: clamp(box.y, 0, Math.max(0, stage.h - box.h)),
    w: box.w,
    h: box.h,
  };
}

/** Um quadro (`dt` em s). Devolve um mundo NOVO (o anterior não muda). Depois do resultado, não muda mais. */
export function stepSurgery(world: SurgeryWorld, input: SurgeryInput, dt: number, rules: SurgeryRules): SurgeryWorld {
  if (world.outcome !== 'playing') return world;
  const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
  const t = world.t + step;
  const sign = (v: number): number => (Number.isFinite(v) ? clamp(v, -1, 1) : 0);
  // 1. cursor
  const cursor = clampToStage(
    {
      x: world.cursor.x + sign(input.dx) * rules.cursorSpeed * step,
      y: world.cursor.y + sign(input.dy) * rules.cursorSpeed * step,
      w: world.cursor.w,
      h: world.cursor.h,
    },
    world.stage,
  );
  // 2. seleção (a última sobreposta; persiste)
  const over = lastOverlapped(world.options, cursor);
  const selected = over >= 0 ? over : world.selected;
  // 3. obstáculos
  const obstacles = world.obstacles.map((o) => {
    const p = obstacleAt(o, t, rules);
    return { ...o, box: { ...o.box, x: p.x }, dir: p.dir };
  });
  const next: SurgeryWorld = { ...world, cursor, selected, obstacles, t };
  const end = (outcome: 'win' | 'lose', cause: SurgeryCause): SurgeryWorld => ({ ...next, outcome, cause });
  if (obstacles.some((o) => overlaps(o.box, cursor))) return end('lose', 'obstacle');
  // 4. confirmar
  if (input.confirm) {
    if (selected < 0) {
      if (rules.confirmWithoutSelection === 'lose') return end('lose', 'noSelection');
      next.ignoredConfirms = world.ignoredConfirms + 1;
    } else return (world.options[selected] as SurgeryOption).right ? end('win', 'right') : end('lose', 'wrong');
  }
  // 5. tempo
  if (t >= rules.timeLimitMs / 1000 - TIME_EPS) return end('lose', 'timeout');
  return next;
}

/** Segundos que faltam (≥ 0). */
export function timeLeft(world: SurgeryWorld, rules: Pick<SurgeryRules, 'timeLimitMs'>): number {
  const left = rules.timeLimitMs / 1000 - world.t;
  return left > TIME_EPS ? left : 0;
}

/**
 * Modo dev ("vencer minigame"): o cursor vai para o centro da 1ª opção certa e ela fica selecionada.
 * Sem opção certa, devolve o mesmo mundo.
 */
export function selectRight(world: SurgeryWorld): SurgeryWorld {
  const i = world.options.findIndex((o) => o.right);
  if (i < 0) return world;
  const b = (world.options[i] as SurgeryOption).box;
  const cursor = clampToStage(
    {
      x: b.x + b.w / 2 - world.cursor.w / 2,
      y: b.y + b.h / 2 - world.cursor.h / 2,
      w: world.cursor.w,
      h: world.cursor.h,
    },
    world.stage,
  );
  return { ...world, cursor, selected: i };
}
