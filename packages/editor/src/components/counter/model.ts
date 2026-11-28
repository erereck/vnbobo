/**
 * **Contador** (dono: L07 — F6_DESENHO §D6): o placar/as fichas/o dinheiro na tela — um `control label` ("{Placar}
 * pts", existe desde o E11) dentro de um grupo com fundo (pílula), só o número, ou ícone + número. PURO.
 *
 * Partes: `background` (forma, estilos pílula e ícone), `icon` (estrela/coração/moeda, estilo ícone) e `value` (o
 * rótulo). Relido das partes: o TEXTO do rótulo (com a variável — renomear a variável troca o modelo, e o formulário
 * mostra o nome novo), as CORES (fundo, texto) e o tamanho; `params` só o estilo.
 */
import type { Color, ControlObject, RunStyle, SceneObject, ShapeObject } from '@vnbobo/format';
import { templateVariablesProblem } from '../../actions/condition.ts';
import { CONTROL_TEXT_STYLE } from '../../doc/commands/actions.ts';
import type { ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  COLORS,
  COMPONENT_FONT,
  fillColorOf,
  paramOf,
  partMark,
  partRef,
  readParts,
  rootGroup,
  rootMark,
  suggestVariable,
  textColorOf,
  variableChoiceProblem,
  type VariableChoice,
} from '../form/kit.ts';

export const COUNTER_TYPE = 'counter';
export const COUNTER_VERSION = 1;

export type CounterStyle = 'pill' | 'number' | 'icon';
export type CounterIcon = 'star' | 'heart' | 'coin';

export interface CounterValue {
  /** A variável mostrada (o modelo cita `{nome}`). */
  variable: VariableChoice;
  /** O texto do rótulo ("{Placar}", "{Placar} pts", "Fichas: {Fichas}"). */
  template: string;
  style: CounterStyle;
  icon: CounterIcon;
  /** Fundo (pílula/ícone). */
  fill: Color;
  textColor: Color;
  /** Tamanho do número (pt). */
  size: number;
}

const ICON_PRESET: Readonly<Record<CounterIcon, string>> = { star: 'star5', heart: 'heart', coin: 'ellipse' };
const ICON_COLOR: Readonly<Record<CounterIcon, Color>> = { star: '#FFC000', heart: '#C00000', coin: '#FFC000' };

/** O 1º nome de variável citado num modelo (`{Placar} pts` → `Placar`). */
export function templateVariable(template: string): string | null {
  return /\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/.exec(template)?.[1] ?? null;
}

/** Troca a variável do modelo (`{Antiga}` → `{Nova}`); sem nenhuma, o modelo vira `{Nova}`. */
export function withTemplateVariable(template: string, from: string | null, to: string): string {
  if (from && template.includes(`{${from}}`)) return template.split(`{${from}}`).join(`{${to}}`);
  return template.trim() ? template : `{${to}}`;
}

export function createCounter(ctx: ComponentContext): CounterValue {
  const variable = suggestVariable(ctx.doc, ['number'], 'Placar', 'Placar', ctx.history, ctx.slide);
  return {
    variable,
    template: `{${variable.name}}`,
    style: 'pill',
    icon: 'star',
    fill: COLORS.dark,
    textColor: COLORS.light,
    size: 28,
  };
}

export function readCounter(ctx: ComponentContext, root: ReadonlyObject): CounterValue {
  const parts = readParts(root);
  const value = parts.get('value');
  const template = value?.kind === 'control' && value.control.type === 'label' ? value.control.text : '';
  const name = templateVariable(template) ?? '';
  const icon = parts.get('icon');
  const preset = icon?.kind === 'shape' && 'preset' in icon.geometry ? icon.geometry.preset : 'star5';
  const size = value?.kind === 'control' ? (value.control.style?.size ?? 28) : 28;
  return {
    variable: { name, create: false },
    template,
    style: paramOf(root, 'style', 'pill') as CounterStyle,
    icon: preset === 'heart' ? 'heart' : preset === 'ellipse' ? 'coin' : 'star',
    fill: fillColorOf(parts.get('background')) ?? COLORS.dark,
    textColor: textColorOf(value) ?? COLORS.light,
    size,
  };
}

export function counterProblem(ctx: ComponentContext, v: CounterValue): string | null {
  const vp = variableChoiceProblem(ctx.doc, v.variable);
  if (vp) return vp;
  if (!v.template.trim()) return 'Escreva o texto do contador (ex.: {Placar} pts).';
  const known = v.variable.create
    ? [...ctx.doc.project.variables, { name: v.variable.name }]
    : ctx.doc.project.variables;
  const tp = templateVariablesProblem(v.template, known);
  return tp ? `Texto do contador: ${tp}` : null;
}

export function generateCounter(ctx: ComponentContext, v: CounterValue, prev: ReadonlyObject | null): ComponentOutput {
  const parts = readParts(prev);
  const T = COUNTER_TYPE;
  const V = COUNTER_VERSION;
  const h = Math.max(50, Math.round(v.size * 1.8));
  const textW = Math.max(90, Math.round(v.size * 0.62 * Math.max(3, v.template.replace(/\{[^}]*\}/g, '000').length)));
  const iconW = v.style === 'icon' ? h - 8 : 0;
  const pad = v.style === 'number' ? 0 : 14;
  const w = pad * 2 + iconW + (iconW ? 8 : 0) + textW;
  const children: SceneObject[] = [];
  if (v.style !== 'number') {
    const bg: ShapeObject = {
      id: partRef('background'),
      name: 'Fundo do contador',
      kind: 'shape',
      x: 0,
      y: 0,
      w,
      h,
      geometry: { preset: 'roundRect', adjust: { adj: 50000 } },
      fill: { type: 'solid', color: v.fill },
      component: partMark(T, V, 'background'),
    };
    children.push(bg);
  }
  if (v.style === 'icon') {
    const icon: ShapeObject = {
      id: partRef('icon'),
      name: 'Ícone do contador',
      kind: 'shape',
      x: pad,
      y: 4,
      w: iconW,
      h: h - 8,
      geometry: { preset: ICON_PRESET[v.icon] },
      fill: { type: 'solid', color: ICON_COLOR[v.icon] },
      component: partMark(T, V, 'icon'),
    };
    children.push(icon);
  }
  const prevValue = parts.get('value');
  const prevStyle = prevValue?.kind === 'control' ? (prevValue.control.style as RunStyle | undefined) : undefined;
  const value: ControlObject = {
    id: partRef('value'),
    name: 'Valor do contador',
    kind: 'control',
    x: pad + iconW + (iconW ? 8 : 0),
    y: Math.round((h - v.size * 1.3) / 2),
    w: textW,
    h: Math.round(v.size * 1.3),
    control: {
      type: 'label',
      text: v.template,
      style: {
        ...(prevStyle ?? { ...CONTROL_TEXT_STYLE, font: COMPONENT_FONT, bold: true }),
        size: v.size,
        color: v.textColor,
      },
    },
    component: partMark(T, V, 'value'),
  };
  children.push(value);
  const variables = v.variable.create
    ? [
        {
          name: v.variable.name,
          type: 'number' as const,
          scope: 'series' as const,
          description: 'Mostrada pelo Contador.',
        },
      ]
    : [];
  return {
    root: rootGroup({
      name: 'Contador',
      mark: rootMark(T, V, { style: v.style }),
      at: { x: ctx.stage.w - w - 20, y: 20 },
      prev,
      children,
    }),
    ...(variables.length ? { variables } : {}),
  };
}
