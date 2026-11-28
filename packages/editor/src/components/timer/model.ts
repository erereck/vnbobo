/**
 * **Temporizador / QTE** (dono: L08 — PLANO_F6 L08 (b); F6_DESENHO §D3.2 e §D6). PURO (sem DOM nem React).
 *
 * Gera dados que o jogo já tem:
 * - o **"Avançar após N s para…"** do slide (o 1º temporizador — o MESMO que a L06 mostra em Transições e nas
 *   Configurações de Ação; "Próximo slide" é o `advance.afterMs` de sempre, o padrão dos QTE do JANTAR), contado no
 *   relógio do JOGO desde o fim da transição de entrada (a pausa congela);
 * - a **barra de tempo** (parte `bar`): um `control meter` com `max(0, D − slideTime())` / `D`, descendo até zero no
 *   mesmo relógio;
 * - o clique dos **alvos** (os objetos selecionados ao inserir): tocar antes de esgotar = sucesso (sair do slide
 *   cancela o temporizador). Os alvos são objetos comuns: depois, o clique deles muda pelo Link (Ctrl+K).
 *
 * Relido ao reabrir: o tempo e o destino saem do TEMPORIZADOR do slide (os dados — mudar pelo controle "Avançar
 * após" aparece aqui), as cores e "barra visível" saem da parte `bar`; `params` vazio.
 */
import type { Action, Color, ControlObject, MeterControl, ObjectId, Slide } from '@vnbobo/format';
import { advanceTimerOf, type AdvanceTargetArg } from '../../doc/commands/logic.ts';
import { rawSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import type { StateComponentOutput } from '../../doc/commands/hud.ts';
import type { ComponentContext } from '../form/def.ts';
import {
  destinationActions,
  destinationOf,
  partMark,
  partRef,
  plain,
  readParts,
  rootGroup,
  rootMark,
  solidColor,
  type Destination,
} from '../form/kit.ts';

export const TIMER_TYPE = 'timer';
export const TIMER_VERSION = 1;

export interface TimerValue {
  /** Duração (s), > 0. */
  seconds: number;
  /** Ao esgotar. */
  onTimeout: Destination;
  /** Alvos (componente NOVO: os objetos selecionados ao abrir). */
  targets: readonly ObjectId[];
  /** Ao tocar num alvo antes de esgotar (componente novo). */
  onTarget: Destination;
  /** Barra de tempo visível. */
  bar: boolean;
  fill: Color;
  track: Color;
}

/** O tempo da barra (ms) numa expressão: `max(0, 3000 - slideTime())`. */
export function timeBarExpr(ms: number): string {
  return `max(0, ${Math.round(ms)} - slideTime())`;
}

/** Destino do "Avançar após" de um slide (`null` = nenhum). */
export function timeoutOf(slide: Pick<Slide, 'timers' | 'advance'> | null | undefined): {
  ms: number;
  to: Destination;
} | null {
  if (!slide) return null;
  if (slide.advance?.afterMs !== undefined)
    return { ms: slide.advance.afterMs, to: { kind: 'link', target: { kind: 'next' } } };
  const t = advanceTimerOf(slide);
  return t ? { ms: t.afterMs, to: destinationOf(t.actions) } : null;
}

/** O "Avançar após N s para…" de um destino. */
export function advanceArg(ms: number, to: Destination): AdvanceTargetArg {
  if (to.kind === 'none') return { kind: 'none' };
  if (to.kind === 'link' && to.target.kind === 'next') return { kind: 'next', ms };
  if (to.kind === 'link' && to.target.kind === 'slide') return { kind: 'slide', ms, slide: to.target.slide };
  return { kind: 'actions', ms, actions: destinationActions(to) };
}

export function createTimer(ctx: ComponentContext): TimerValue {
  const cur = timeoutOf(rawSlide(ctx.doc, ctx.slide) as Slide | null);
  return {
    seconds: cur ? Math.round(cur.ms / 100) / 10 : 3,
    onTimeout: cur?.to ?? { kind: 'link', target: { kind: 'next' } },
    targets: [...ctx.selected],
    onTarget: { kind: 'none' },
    bar: true,
    fill: '#FFC000',
    track: '#404040',
  };
}

export function readTimer(ctx: ComponentContext, root: ReadonlyObject): TimerValue {
  const cur = timeoutOf(rawSlide(ctx.doc, ctx.slide) as Slide | null);
  const bar = plain(readParts(root).get('bar'));
  const meter = bar?.kind === 'control' && bar.control.type === 'meter' ? bar.control : null;
  return {
    seconds: cur ? Math.round(cur.ms / 100) / 10 : 3,
    onTimeout: cur?.to ?? { kind: 'none' },
    targets: [],
    onTarget: { kind: 'none' },
    bar: !bar?.hidden,
    fill: solidColor(meter?.fill) ?? '#FFC000',
    track: solidColor(meter?.track) ?? '#404040',
  };
}

export function timerProblem(_ctx: ComponentContext, v: TimerValue): string | null {
  if (!Number.isFinite(v.seconds) || v.seconds <= 0 || v.seconds > 600)
    return 'Duração: um número de segundos maior que zero (até 600).';
  if (v.onTimeout.kind === 'none') return 'Escolha o que acontece ao esgotar o tempo.';
  if (v.targets.length && v.onTarget.kind === 'none') return 'Escolha para onde vai quem toca no alvo a tempo.';
  return null;
}

export function generateTimer(ctx: ComponentContext, v: TimerValue, prev: ReadonlyObject | null): StateComponentOutput {
  const ms = Math.round(v.seconds * 1000);
  const old = plain(readParts(prev).get('bar'));
  const control: MeterControl = {
    type: 'meter',
    value: timeBarExpr(ms),
    max: String(ms),
    fill: { type: 'solid', color: v.fill },
    track: { type: 'solid', color: v.track },
    radius: 6,
  };
  const bar: ControlObject = {
    id: partRef('bar'),
    name: 'Barra de tempo',
    kind: 'control',
    x: 0,
    y: 0,
    w: old ? old.w : 400,
    h: old ? old.h : 24,
    control,
    component: partMark(TIMER_TYPE, TIMER_VERSION, 'bar'),
    ...(v.bar ? {} : { hidden: true }),
  };
  const click = destinationActions(v.onTarget) as Action[];
  return {
    root: rootGroup({
      name: 'Temporizador',
      mark: rootMark(TIMER_TYPE, TIMER_VERSION),
      at: { x: Math.round((ctx.stage.w - 400) / 2), y: 16 },
      prev,
      children: [bar],
    }),
    ...(v.targets.length && click.length ? { clicks: v.targets.map((object) => ({ object, click })) } : {}),
    state: { advance: advanceArg(ms, v.onTimeout) },
  };
}
