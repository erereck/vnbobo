/**
 * Apoio dos testes da CIRURGIA (G6): slide SINTÉTICO (nada dos jogos — CLAUDE.md #3), mundo da simulação
 * a partir de um slide (pelo mesmo `readSurgerySetup` do módulo, num hospedeiro falso de sonda) e o
 * executor do BOT no hospedeiro falso (plano → teclas segura/solta quadro a quadro → confirmar).
 */
import type { JsonObject, Slide } from '@vnbobo/format';
import { defineModule } from '@vnbobo/runtime/core';
import { readConfig, type RandLike } from '../src/index.ts';
import { planSurgery, type PlanOptions, type SurgeryMove } from '../src/surgery/bot.ts';
import { SURGERY_DEFAULTS, type SurgeryConfig } from '../src/surgery/config.ts';
import { MODULE, readSurgerySetup } from '../src/surgery/index.ts';
import { createSurgery, surgeryRules, type SurgeryRules, type SurgeryWorld } from '../src/surgery/sim.ts';
import { startFakeModule, type FakeHost, type FakeObjectSpec } from '../src/testing/index.ts';

/** Slide sintético: 3 opções (a certa em cima à esquerda), um obstáculo `>` na faixa do meio, a barra. */
export function syntheticObjects(
  opts: { obstacles?: { name: string; x: number; y: number; text: string; markerX: number }[] } = {},
): FakeObjectSpec[] {
  const out: FakeObjectSpec[] = [
    { name: 'Fundo', x: 0, y: 0, w: 960, h: 540 },
    { name: '#1', x: 60, y: 100, w: 260, h: 60, text: 'Certa' },
    { name: '#0', x: 640, y: 100, w: 260, h: 60, text: 'Errada A' },
    { name: '#0', x: 60, y: 380, w: 260, h: 60, text: 'Errada B' },
    { name: 'Cursor', x: 700, y: 300, w: 40, h: 48 },
    { name: 'Morte', x: 0, y: 0, w: 960, h: 14, text: '999' },
  ];
  for (const o of opts.obstacles ?? []) {
    out.push({ name: o.name, x: o.x, y: o.y, w: 56, h: 56, text: o.text });
    out.push({ name: `*${o.name.slice(1)}`, x: o.markerX, y: o.y, w: 56, h: 56, hidden: true });
  }
  return out;
}

/** O obstáculo padrão dos testes: começa em x=300 andando para a direita, na faixa y 240–296. */
export const ONE_OBSTACLE = [{ name: '&1', x: 500, y: 240, text: '>', markerX: 300 }];

/** Config efetiva (como o módulo lê) e as regras. */
export function rulesFor(
  config: JsonObject = {},
  params: JsonObject = {},
): { cfg: SurgeryConfig; rules: SurgeryRules } {
  const cfg = readConfig(config, SURGERY_DEFAULTS).config;
  return { cfg, rules: surgeryRules(cfg, params) };
}

/** Mundo inicial lido do slide (sintético ou real) pelo MESMO código do módulo. */
export function worldOf(src: { objects?: FakeObjectSpec[]; slide?: Slide }, cfg: SurgeryConfig): SurgeryWorld {
  const probe = startFakeModule(defineModule({ id: 'probe' }), src);
  return createSurgery(readSurgerySetup(probe.ctx, cfg).setup);
}

const KEYS = { up: 'up', down: 'down', left: 'left', right: 'right' } as const;

/** Segura as teclas do movimento (solta as outras). */
function holdMove(host: FakeHost, mv: SurgeryMove, held: Set<string>): void {
  const want = new Set<string>();
  if (mv.dx < 0) want.add(KEYS.left);
  if (mv.dx > 0) want.add(KEYS.right);
  if (mv.dy < 0) want.add(KEYS.up);
  if (mv.dy > 0) want.add(KEYS.down);
  for (const k of [...held]) if (!want.has(k)) (host.release(k), held.delete(k));
  for (const k of want) if (!held.has(k)) (host.press(k), held.add(k));
}

export interface BotRun {
  outcome: string | null;
  /** Tempo de jogo no fim (s). */
  time: number;
  planned: boolean;
  /** Tempo previsto pelo plano (s). */
  arriveAt: number | null;
  errors: readonly string[];
}

/**
 * Joga UMA cirurgia no falso: planeja sobre o mundo lido do slide e executa o plano com teclas, em
 * quadros de `frame` s (o passo do plano é múltiplo do quadro). Sem plano, fica parado.
 */
export function playBot(
  src: { objects?: FakeObjectSpec[]; slide?: Slide },
  opts: { config?: JsonObject; params?: JsonObject; plan?: PlanOptions; frame?: number } = {},
): BotRun {
  const { cfg, rules } = rulesFor(opts.config, opts.params);
  const frame = opts.frame ?? 1 / 60;
  const planDt = opts.plan?.dt ?? 1 / 30;
  const per = Math.max(1, Math.round(planDt / frame));
  const plan = planSurgery(worldOf(src, cfg), rules, { ...opts.plan, dt: per * frame });
  const host = startFakeModule(MODULE.module, {
    ...src,
    ...(opts.config ? { config: opts.config } : {}),
    ...(opts.params ? { params: opts.params } : {}),
  });
  const held = new Set<string>();
  if (plan) {
    for (const mv of plan.moves) {
      holdMove(host, mv, held);
      for (let i = 0; i < per && !host.ended; i++) host.frame(frame);
      if (host.ended) break;
    }
    holdMove(host, { dx: 0, dy: 0 }, held);
    if (!host.ended) host.tapAction('confirm');
  }
  host.runUntil(() => host.ended, 10, frame);
  return {
    outcome: host.outcome,
    time: host.time,
    planned: !!plan,
    arriveAt: plan?.arriveAt ?? null,
    errors: host.errors,
  };
}

/** Layout sintético SORTEADO (opções que não se tocam, obstáculos fora do início do cursor). */
export function randomObjects(r: RandLike & { int(min: number, max: number): number }): FakeObjectSpec[] {
  const boxes: { x: number; y: number; w: number; h: number }[] = [];
  const cursorStart = { x: 459, y: 459, w: 40, h: 48 };
  const free = (b: { x: number; y: number; w: number; h: number }, pad: number): boolean =>
    [...boxes, cursorStart].every(
      (o) => b.x + b.w + pad <= o.x || o.x + o.w + pad <= b.x || b.y + b.h + pad <= o.y || o.y + o.h + pad <= b.y,
    );
  const out: FakeObjectSpec[] = [{ name: 'Cursor', x: r.int(0, 900), y: r.int(20, 480), w: 40, h: 48 }];
  const n = r.int(2, 4);
  const right = r.int(0, n - 1);
  for (let i = 0; i < n; i++) {
    for (let tries = 0; tries < 200; tries++) {
      const b = { x: r.int(0, 960 - 260), y: r.int(20, 540 - 60), w: 260, h: 60 };
      if (!free(b, 10)) continue;
      boxes.push(b);
      out.push({ name: i === right ? '#1' : '#0', ...b });
      break;
    }
  }
  if (!out.some((o) => o.name === '#1')) out.push({ name: '#1', x: 60, y: 30, w: 260, h: 60 });
  // obstáculos cuja VARREDURA (vai-e-volta de 200 pt) não cobre nenhuma opção nem o início do cursor
  const k = r.int(0, 2);
  for (let i = 1; i <= k; i++) {
    for (let tries = 0; tries < 200; tries++) {
      const y = r.int(20, 540 - 56);
      const x = r.int(0, 960 - 56);
      const right = r.float() < 0.5;
      const sweep = { x: right ? x : x - 200, y, w: 256, h: 56 };
      if (!free(sweep, 4)) continue;
      boxes.push(sweep);
      out.push({ name: `&${i}`, x, y, w: 56, h: 56, text: right ? '>' : '<' });
      out.push({ name: `*${i}`, x, y, w: 56, h: 56, hidden: true });
      break;
    }
  }
  out.push({ name: 'Morte', x: 0, y: 0, w: 960, h: 14 });
  return out;
}

export { MODULE };
