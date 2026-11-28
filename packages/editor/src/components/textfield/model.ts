/**
 * **Campo de Texto** (dono: L07 — F6_DESENHO §D6): o jogador digita (nome, senha, resposta) e o valor vai para uma
 * variável — o `control textInput` que existe desde o E11, com o estilo completo (cor, tamanho, negrito, itálico,
 * sublinhado — o itálico/sublinhado no `<input>` é do render, L02) e o "Ao confirmar". PURO.
 *
 * A raiz É o controle (sem grupo): marca `{ type: 'textfield', version: 1 }`. Um Campo de Texto do E11 (sem marca)
 * selecionado vira o componente no lugar (a mesma caixa). Relido do controle: a variável, a dica, o máximo, número,
 * senha, o "Ao confirmar" e o estilo.
 */
import type { Color, ControlObject, ControlSpec, RunStyle } from '@vnbobo/format';
import { readObject, type ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  COMPONENT_FONT,
  destinationActions,
  destinationOf,
  plain,
  round,
  rootMark,
  ROOT_REF,
  suggestVariable,
  variableChoiceProblem,
  type Destination,
  type VariableChoice,
} from '../form/kit.ts';

/** O `control textInput` do formato. */
type TextInputControl = Extract<ControlSpec, { type: 'textInput' }>;

export const TEXTFIELD_TYPE = 'textfield';
export const TEXTFIELD_VERSION = 1;

export interface TextFieldValue {
  variable: VariableChoice;
  /** Tipo da variável NOVA. */
  newType: 'string' | 'number';
  placeholder: string;
  /** 0 = sem limite. */
  maxLength: number;
  numeric: boolean;
  password: boolean;
  /** "Ao confirmar" (Enter / Concluir no teclado do celular). */
  onSubmit: Destination;
  textColor: Color;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
}

/** O Campo de Texto do E11 selecionado (sem marca) que vira o componente, ou `null`. */
export function textFieldTarget(ctx: ComponentContext): string | null {
  if (ctx.selected.length !== 1) return null;
  const id = ctx.selected[0] as string;
  const o = plain(readObject(ctx.doc, ctx.slide, id));
  return o?.kind === 'control' && o.control.type === 'textInput' && !o.component ? id : null;
}

function fromControl(c: TextInputControl): Omit<TextFieldValue, 'variable' | 'newType'> {
  const s = c.style;
  return {
    placeholder: c.placeholder ?? '',
    maxLength: c.maxLength ?? 0,
    numeric: c.numeric === true,
    password: c.password === true,
    onSubmit: destinationOf(c.onSubmit),
    textColor: (s?.color?.slice(0, 7).toUpperCase() as Color | undefined) ?? '#000000',
    size: s?.size ?? 20,
    bold: s?.bold === true,
    italic: s?.italic === true,
    underline: s?.underline !== undefined,
  };
}

export function createTextField(ctx: ComponentContext): TextFieldValue {
  const target = textFieldTarget(ctx);
  const t = plain(target ? readObject(ctx.doc, ctx.slide, target) : null);
  if (t?.kind === 'control' && t.control.type === 'textInput')
    return { variable: { name: t.control.variable, create: false }, newType: 'string', ...fromControl(t.control) };
  return {
    variable: suggestVariable(ctx.doc, ['string', 'number'], 'Nome', 'Nome', ctx.history, ctx.slide),
    newType: 'string',
    placeholder: 'Digite aqui',
    maxLength: 0,
    numeric: false,
    password: false,
    onSubmit: { kind: 'none' },
    textColor: '#000000',
    size: 20,
    bold: false,
    italic: false,
    underline: false,
  };
}

export function readTextField(_ctx: ComponentContext, root: ReadonlyObject): TextFieldValue {
  const o = plain(root);
  if (o?.kind !== 'control' || o.control.type !== 'textInput') return createTextField(_ctx);
  return { variable: { name: o.control.variable, create: false }, newType: 'string', ...fromControl(o.control) };
}

export function textFieldProblem(ctx: ComponentContext, v: TextFieldValue): string | null {
  const vp = variableChoiceProblem(ctx.doc, v.variable);
  if (vp) return vp;
  if (v.maxLength < 0 || !Number.isInteger(v.maxLength)) return 'O máximo de letras é um número inteiro.';
  return null;
}

export function generateTextField(
  ctx: ComponentContext,
  v: TextFieldValue,
  prev: ReadonlyObject | null,
): ComponentOutput {
  const p = plain(prev);
  const prevStyle = p?.kind === 'control' ? (p.control.style as RunStyle | undefined) : undefined;
  const style: RunStyle = { ...(prevStyle ?? { font: COMPONENT_FONT, size: v.size, color: v.textColor }) };
  style.size = v.size;
  style.color = v.textColor;
  if (v.bold) style.bold = true;
  else delete style.bold;
  if (v.italic) style.italic = true;
  else delete style.italic;
  if (v.underline) style.underline = style.underline ?? 'sng';
  else delete style.underline;
  const control: TextInputControl = { type: 'textInput', variable: v.variable.name, style };
  if (v.placeholder.trim()) control.placeholder = v.placeholder;
  if (v.maxLength > 0) control.maxLength = v.maxLength;
  if (v.numeric) control.numeric = true;
  if (v.password) control.password = true;
  const submit = destinationActions(v.onSubmit);
  if (submit.length) control.onSubmit = submit;
  const box = p
    ? { x: p.x, y: p.y, w: p.w, h: p.h }
    : round({ x: (ctx.stage.w - 320) / 2, y: ctx.stage.h / 2 - 33, w: 320, h: 66 });
  const root: ControlObject = {
    ...(p ? (p as ControlObject) : {}),
    id: ROOT_REF,
    name: p?.name ?? 'Campo de Texto',
    kind: 'control',
    ...box,
    control,
    component: rootMark(TEXTFIELD_TYPE, TEXTFIELD_VERSION),
  };
  const variables = v.variable.create
    ? [
        {
          name: v.variable.name,
          type: v.newType,
          scope: 'series' as const,
          description: 'Digitada pelo jogador (Campo de Texto).',
        },
      ]
    : [];
  return { root, ...(variables.length ? { variables } : {}) };
}
