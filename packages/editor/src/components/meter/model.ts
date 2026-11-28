/**
 * **Barra** (dono: L08 — PLANO_F6 L08; F6_DESENHO §D2.4 e §D6): vida, energia, progresso — o `control meter` da F6
 * (fração = `clamp((valor − mín) / (máx − mín), 0, 1)`, desenhada pelo MESMO render do jogo), ligado a uma variável.
 * PURO (sem DOM nem React).
 *
 * A raiz é o próprio controle (um objeto só — no palco e no HUD a pessoa seleciona "a barra"). Relido do controle:
 * a variável (a expressão do valor), o máximo e o mínimo, a direção, as cores, os segmentos (corações), o texto por
 * cima e o raio — nada em `params` (FORMATO §5.9.6). Uma variável NOVA nasce com o valor inicial = o máximo (a barra
 * de vida começa cheia).
 */
import type { Color, ControlObject, MeterControl, VariableDef } from '@vnbobo/format';
import { exprProblem, templateVariablesProblem } from '../../actions/condition.ts';
import type { ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  COMPONENT_FONT,
  plain,
  rootMark,
  ROOT_REF,
  solidColor,
  variableChoiceProblem,
  type VariableChoice,
} from '../form/kit.ts';

export const METER_TYPE = 'meter';
export const METER_VERSION = 1;

export type MeterDirection = NonNullable<MeterControl['direction']>;

export interface MeterValue {
  /** A variável do valor (número). */
  variable: VariableChoice;
  /** Máximo: número ou variável (expressão do jogo). */
  max: string;
  /** Mínimo (padrão "0"). */
  min: string;
  direction: MeterDirection;
  /** Segmentos (corações, pílulas); 0 = contínua. */
  segments: number;
  fill: Color;
  track: Color;
  /** Texto por cima (`{Vida}/100`); vazio = nenhum. */
  label: string;
  /** Cantos (pt). */
  radius: number;
}

/** Tamanho padrão (pt): deitada 300 × 36; em pé 36 × 200. */
export const METER_SIZE = { long: 300, short: 36 } as const;

/** Nome de variável simples (`Vida`) ou `null` (expressão). */
export function variableOfExpr(expr: string): string | null {
  const t = expr.trim();
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(t) ? t : null;
}

/** O número de uma expressão literal (`"100"` → 100), ou `null`. */
export function numberOf(expr: string): number | null {
  const t = expr.trim();
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * A variável sugerida para a barra: a `Vida` (número) se existe, senão uma NOVA (`Vida`, ou `Vida2`… se o nome já é de
 * outra variável) — nunca "a 1ª variável número": a barra de vida nascia ligada ao PLACAR (máximo 100, vazia) num
 * projeto só com Placar (achado do verificador da L08; a Loja já fazia assim — `namedOrNew`).
 */
export function suggestMeterVariable(doc: ComponentContext['doc']): VariableChoice {
  const vars = doc.project.variables;
  if (vars.some((v) => v.name === 'Vida' && v.type === 'number')) return { name: 'Vida', create: false };
  for (let n = 1; ; n++) {
    const name = n === 1 ? 'Vida' : `Vida${n}`;
    if (!vars.some((v) => v.name === name)) return { name, create: true };
  }
}

export function createMeter(ctx: ComponentContext): MeterValue {
  return {
    variable: suggestMeterVariable(ctx.doc),
    max: '100',
    min: '0',
    direction: 'right',
    segments: 0,
    fill: '#C00000',
    track: '#404040',
    label: '',
    radius: 8,
  };
}

/** O controle `meter` de uma raiz (ou `null`). */
export function meterOf(root: ReadonlyObject | null | undefined): MeterControl | null {
  const o = plain(root);
  return o?.kind === 'control' && o.control.type === 'meter' ? o.control : null;
}

export function readMeter(ctx: ComponentContext, root: ReadonlyObject): MeterValue {
  const m = meterOf(root);
  const fallback = createMeter(ctx);
  if (!m) return fallback;
  const name = variableOfExpr(m.value);
  return {
    variable: { name: name ?? m.value, create: false },
    max: m.max,
    min: m.min ?? '0',
    direction: m.direction ?? 'right',
    segments: m.segments ?? 0,
    fill: solidColor(m.fill) ?? fallback.fill,
    track: solidColor(m.track) ?? fallback.track,
    label: m.label ?? '',
    radius: m.radius ?? 0,
  };
}

/** As variáveis conhecidas + a nova do formulário (para conferir as expressões antes de existir). */
function knownVars(ctx: ComponentContext, v: VariableChoice): readonly Pick<VariableDef, 'name'>[] {
  return v.create ? [...ctx.doc.project.variables, { name: v.name }] : ctx.doc.project.variables;
}

export function meterProblem(ctx: ComponentContext, v: MeterValue): string | null {
  const vp = variableOfExpr(v.variable.name) || v.variable.create ? variableChoiceProblem(ctx.doc, v.variable) : null;
  if (vp) return vp;
  const known = knownVars(ctx, v.variable);
  const value = v.variable.create || variableOfExpr(v.variable.name) ? null : exprProblem(v.variable.name, known);
  if (value) return `Valor: ${value}`;
  const max = exprProblem(v.max, known);
  if (max) return `Máximo: ${max === 'Escreva uma condição.' ? 'escreva o máximo (um número ou uma variável).' : max}`;
  if (v.min.trim()) {
    const min = exprProblem(v.min, known);
    if (min) return `Mínimo: ${min}`;
  }
  const a = numberOf(v.max);
  const b = numberOf(v.min.trim() ? v.min : '0');
  if (a !== null && b !== null && a <= b) return 'O máximo precisa ser maior que o mínimo.';
  if (!Number.isInteger(v.segments) || v.segments < 0 || v.segments > 50)
    return 'Segmentos: um número inteiro de 0 (barra contínua) a 50.';
  if (v.label.trim()) {
    const tp = templateVariablesProblem(v.label, known);
    if (tp) return `Texto por cima: ${tp}`;
  }
  return null;
}

/** O controle `meter` da raiz. */
export function meterControl(v: MeterValue, prev: MeterControl | null): MeterControl {
  const out: MeterControl = {
    type: 'meter',
    value: v.variable.name.trim(),
    max: v.max.trim(),
    fill: { type: 'solid', color: v.fill },
    track: { type: 'solid', color: v.track },
  };
  if (v.min.trim() && v.min.trim() !== '0') out.min = v.min.trim();
  if (v.direction !== 'right') out.direction = v.direction;
  if (v.radius > 0) out.radius = v.radius;
  if (v.segments > 0) out.segments = v.segments;
  if (v.label.trim()) {
    out.label = v.label;
    out.style = prev?.style ?? { font: COMPONENT_FONT, size: 18, color: '#FFFFFF', bold: true };
  }
  return out;
}

export function generateMeter(ctx: ComponentContext, v: MeterValue, prev: ReadonlyObject | null): ComponentOutput {
  const vertical = v.direction === 'up' || v.direction === 'down';
  const w = vertical ? METER_SIZE.short : METER_SIZE.long;
  const h = vertical ? METER_SIZE.long : METER_SIZE.short;
  const root: ControlObject = {
    id: ROOT_REF,
    name: prev?.name ?? 'Barra',
    kind: 'control',
    x: prev ? prev.x : 20,
    y: prev ? prev.y : 20,
    w: prev ? prev.w : w,
    h: prev ? prev.h : h,
    control: meterControl(v, meterOf(prev)),
    component: rootMark(METER_TYPE, METER_VERSION),
  };
  const initial = numberOf(v.max) ?? 0;
  return {
    root,
    ...(v.variable.create
      ? {
          variables: [
            {
              name: v.variable.name,
              type: 'number' as const,
              initial,
              scope: 'series' as const,
              description: 'Mostrada pela Barra.',
            },
          ],
        }
      : {}),
  };
}
