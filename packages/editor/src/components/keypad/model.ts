/**
 * **Teclado de senha** (dono: L07 — F6_DESENHO §D6): o cofre, a porta com código, o PC falso. PURO.
 *
 * Dois jeitos (os dois só com o que o formato e o player já têm):
 * - **desenhado** (padrão): um grupo com o VISOR e as teclas 0–9, **C** (limpar) ou **⌫** e **OK**. O digitado vai para uma
 *   variável de TEXTO do capítulo (`Teclado_digitado`, com descrição); cada tecla = `setVar v = v + "1"` só quando
 *   `len(v) < N` (o `when` da ação); o visor = Rótulo de Variável `{v}` ou N pontos com `visibleWhen len(v) >= k`
 *   ("•"); OK = `if v == "1234"` → limpa e vai para o destino, senão "Senha errada" + limpa. O "Ao entrar" do slide
 *   limpa (voltar ao slide não mostra o que ficou digitado). Num slide de fala, tocar fora do teclado não avança.
 * - **teclado do celular**: um botão "Digitar a senha" com o `prompt { numeric, password }` (o campo nativo do
 *   celular) e o mesmo `if`.
 *
 * Partes: `display-bg`, `display` ou `dot-<k>`, `key-<d>`, `clear` ou `backspace`, `ok` (desenhado) ou `button` (celular). Relido:
 * a variável e a SENHA saem do `if` do OK (renomear a variável troca), os destinos saem das listas `then`/`else`, as
 * cores das teclas (a cor da MAIORIA — a tecla pintada à mão não vira a cor de todas), o texto do botão; `params` só
 * o número de dígitos e o jeito.
 *
 * **Tecla de apagar** (F7, W15 — pedido 3 da L07): **C** limpa tudo (o padrão, como antes) ou **⌫** apaga o ÚLTIMO
 * dígito — `setVar v = left(v, len(v) - 1)` só quando `len(v) > 0` (a função `left` entrou no formato na W15; antes
 * dela só havia o C). A tecla fica no mesmo lugar (embaixo, à esquerda do 0): o desenho não muda de tamanho. Relida
 * pela parte (`backspace` = ⌫).
 */
import type { Action, Color, IfAction, MessageAction, PromptAction, SceneObject, ShapeObject } from '@vnbobo/format';
import type { ComponentVariable } from '../../doc/commands/components.ts';
import { variableNameProblem } from '../../doc/commands/variables.ts';
import type { ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  button,
  centeredAt,
  chapterOf,
  COLORS,
  destinationActions,
  destinationOf,
  fillColorOf,
  freeVariableName,
  GAP_PT,
  literalText,
  MIN_TARGET_PT,
  paramOf,
  partMark,
  partRef,
  plain,
  plainText,
  readParts,
  rootGroup,
  rootMark,
  stringLiteral,
  textColorOf,
  type Destination,
  type VariableChoice,
} from '../form/kit.ts';

export const KEYPAD_TYPE = 'keypad';
export const KEYPAD_VERSION = 1;
export const KEYPAD_MIN_DIGITS = 3;
export const KEYPAD_MAX_DIGITS = 8;
export const DEFAULT_ERROR_TEXT = 'Senha errada';

/** Ao errar: mostrar a mensagem e limpar, só limpar, ou uma lista de ações qualquer. */
export type KeypadError =
  { kind: 'message'; text: string } | { kind: 'clear' } | { kind: 'actions'; actions: Action[] };

export interface KeypadValue {
  /** Número de dígitos (3–8). */
  digits: number;
  /** A senha certa (só dígitos). */
  password: string;
  mode: 'drawn' | 'phone';
  /** Visor com "•" em vez dos dígitos (e o campo do celular como senha). */
  mask: boolean;
  /** Ao acertar: ir para [slide ▾] (ou "Mais ações…"). */
  onSuccess: Destination;
  onError: KeypadError;
  /** A variável de TEXTO com o digitado (nova = do capítulo). */
  variable: VariableChoice;
  /** Cor das teclas e do texto delas. */
  fill: Color;
  textColor: Color;
  /** Texto do botão (teclado do celular). */
  buttonText: string;
  /** A tecla de apagar (desenhado): `clear` = C (limpa tudo, o padrão); `backspace` = ⌫ (o último dígito; W15). */
  erase: KeypadErase;
}

/** A tecla de apagar do teclado desenhado (W15). */
export type KeypadErase = 'clear' | 'backspace';

const OK_FILL: Color = '#70AD47';
const CLEAR_FILL: Color = '#A5A5A5';
const DISPLAY_FILL: Color = '#1F2A44';
const DISPLAY_TEXT: Color = '#FFFFFF';
const DISPLAY_H = 56;
const KEY_ROWS: readonly (readonly string[])[] = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['erase', '0', 'ok'],
];

/** `setVar v = ""`. */
export function clearAction(v: string): Action {
  return { do: 'setVar', name: v, op: 'set', value: '""' };
}

/** O ⌫ (W15): `setVar v = left(v, len(v) - 1)` só com algo digitado (sem mudar a variável à toa). */
export function backspaceAction(v: string): Action {
  return { do: 'setVar', name: v, op: 'set', value: `left(${v}, len(${v}) - 1)`, when: `len(${v}) > 0` };
}

/** A tecla de um dígito: `setVar v = v + "d"` só com menos de N dígitos. */
export function digitAction(v: string, d: string, digits: number): Action {
  return { do: 'setVar', name: v, op: 'set', value: `${v} + ${stringLiteral(d)}`, when: `len(${v}) < ${digits}` };
}

/** As ações de "ao errar". */
function errorActions(v: string, e: KeypadError): Action[] {
  if (e.kind === 'actions') return e.actions.map((a) => structuredClone(a) as Action);
  const clear = clearAction(v);
  if (e.kind === 'clear') return [clear];
  const msg: MessageAction = { do: 'message', text: e.text.trim() || DEFAULT_ERROR_TEXT, style: 'toast' };
  return [msg, clear];
}

/** A conferência: `if v == "1234"` → limpa + sucesso, senão o erro. */
export function checkAction(value: KeypadValue): IfAction {
  const v = value.variable.name;
  return {
    do: 'if',
    cond: `${v} == ${stringLiteral(value.password)}`,
    then: [clearAction(v), ...destinationActions(value.onSuccess)],
    else: errorActions(v, value.onError),
  };
}

export function createKeypad(ctx: ComponentContext): KeypadValue {
  return {
    digits: 4,
    password: '',
    mode: 'drawn',
    mask: false,
    onSuccess: { kind: 'none' },
    onError: { kind: 'message', text: DEFAULT_ERROR_TEXT },
    variable: { name: freeVariableName(ctx.doc, 'Teclado_digitado'), create: true },
    fill: COLORS.button,
    textColor: COLORS.buttonText,
    buttonText: 'Digitar a senha',
    erase: 'clear',
  };
}

/** A conferência gravada (o `if` do OK ou do `prompt`). */
function findCheck(list: readonly Action[] | undefined): IfAction | null {
  for (const a of list ?? []) {
    if (a.do === 'if') return a;
    if (a.do === 'prompt') return findCheck((a as PromptAction).then);
  }
  return null;
}

/** `v == "1234"` → `{ v, password }` (ou `null`). */
export function parseCheck(cond: string): { variable: string; password: string } | null {
  const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*==\s*("(?:[^"\\]|\\.)*")\s*$/.exec(cond);
  if (!m) return null;
  const password = literalText(m[2] as string);
  return password === null ? null : { variable: m[1] as string, password };
}

/** "Ao errar" relido de uma lista `else`. */
function readError(v: string, list: readonly Action[] | undefined): KeypadError {
  const l = list ?? [];
  const isClear = (a: Action | undefined): boolean =>
    !!a && a.do === 'setVar' && a.name === v && a.op === 'set' && a.value.trim() === '""' && a.when === undefined;
  if (l.length === 1 && isClear(l[0])) return { kind: 'clear' };
  const m = l[0];
  if (
    l.length === 2 &&
    m?.do === 'message' &&
    (m.style ?? 'toast') === 'toast' &&
    m.ms === undefined &&
    m.when === undefined &&
    isClear(l[1])
  )
    return { kind: 'message', text: m.text };
  return { kind: 'actions', actions: l.map((a) => structuredClone(a) as Action) };
}

/** A cor que mais aparece (empate = a primeira). */
function majority(colors: readonly (Color | null)[]): Color | null {
  const count = new Map<Color, number>();
  for (const c of colors) if (c) count.set(c, (count.get(c) ?? 0) + 1);
  let best: Color | null = null;
  let n = 0;
  for (const [c, k] of count) if (k > n) [best, n] = [c, k];
  return best;
}

export function readKeypad(ctx: ComponentContext, root: ReadonlyObject): KeypadValue {
  const parts = readParts(root);
  const mode = parts.has('button') ? 'phone' : 'drawn';
  const owner = mode === 'phone' ? parts.get('button') : parts.get('ok');
  const click = (plain(owner)?.on?.click ?? []) as Action[];
  const check = findCheck(click);
  const parsed = check ? parseCheck(check.cond) : null;
  const v = parsed?.variable ?? '';
  const then = [...(check?.then ?? [])];
  const first = then[0];
  if (first?.do === 'setVar' && first.name === v && first.value.trim() === '""') then.shift();
  const prompt = mode === 'phone' ? (click.find((a) => a.do === 'prompt') as PromptAction | undefined) : undefined;
  const keys = [...parts].filter(([name]) => /^key-\d$/.test(name)).map(([, o]) => o);
  const digits = paramOf(root, 'digits', parsed?.password.length ?? 4);
  return {
    digits,
    password: parsed?.password ?? '',
    mode,
    mask: mode === 'phone' ? prompt?.password === true : parts.has('dot-1'),
    onSuccess: destinationOf(then),
    onError: readError(v, check?.else),
    variable: { name: v, create: false },
    fill: majority(keys.map(fillColorOf)) ?? fillColorOf(parts.get('button')) ?? COLORS.button,
    textColor: majority(keys.map(textColorOf)) ?? textColorOf(parts.get('button')) ?? COLORS.buttonText,
    buttonText: plainText(parts.get('button')) || 'Digitar a senha',
    erase: parts.has('backspace') ? 'backspace' : 'clear',
  };
}

export function keypadProblem(ctx: ComponentContext, v: KeypadValue): string | null {
  if (v.variable.create) {
    const p = variableNameProblem(ctx.doc.project, v.variable.name);
    if (p) return p;
  } else {
    const def = ctx.doc.project.variables.find((x) => x.name === v.variable.name);
    if (!def) return `A variável "${v.variable.name}" não existe.`;
    if (def.type !== 'string') return `A variável "${v.variable.name}" precisa ser de Texto.`;
  }
  if (!Number.isInteger(v.digits) || v.digits < KEYPAD_MIN_DIGITS || v.digits > KEYPAD_MAX_DIGITS)
    return `De ${KEYPAD_MIN_DIGITS} a ${KEYPAD_MAX_DIGITS} dígitos.`;
  if (!/^\d+$/.test(v.password)) return 'Escreva a senha (só números).';
  if (v.password.length !== v.digits) return `A senha precisa ter ${v.digits} dígitos.`;
  if (v.mode === 'phone' && !v.buttonText.trim()) return 'Escreva o texto do botão.';
  return null;
}

/** Uma forma simples (visor, pontos) marcada como parte. */
function partShape(
  part: string,
  name: string,
  box: { x: number; y: number; w: number; h: number },
  preset: string,
  color: Color,
  extra: Partial<ShapeObject> = {},
): ShapeObject {
  return {
    id: partRef(part),
    name,
    kind: 'shape',
    ...box,
    geometry: { preset },
    fill: { type: 'solid', color },
    component: partMark(KEYPAD_TYPE, KEYPAD_VERSION, part),
    ...extra,
  };
}

export function generateKeypad(
  ctx: ComponentContext,
  value: KeypadValue,
  prev: ReadonlyObject | null,
): ComponentOutput {
  const parts = readParts(prev);
  const T = KEYPAD_TYPE;
  const V = KEYPAD_VERSION;
  const v = value.variable.name;
  const N = value.digits;
  const children: SceneObject[] = [];
  const K = MIN_TARGET_PT;
  const width = 3 * K + 2 * GAP_PT;
  if (value.mode === 'phone') {
    const prompt: PromptAction = {
      do: 'prompt',
      variable: v,
      title: 'Senha',
      numeric: true,
      maxLength: N,
      then: [checkAction(value)],
    };
    if (value.mask) prompt.password = true;
    children.push(
      button({
        part: 'button',
        type: T,
        version: V,
        name: 'Digitar a senha',
        box: { x: 0, y: 0, w: 260, h: K },
        text: value.buttonText,
        fill: value.fill,
        textColor: value.textColor,
        size: 24,
        click: [prompt],
        prev: parts.get('button') ?? null,
      }),
    );
  } else {
    children.push(partShape('display-bg', 'Visor', { x: 0, y: 0, w: width, h: DISPLAY_H }, 'roundRect', DISPLAY_FILL));
    if (value.mask) {
      const dot = 16;
      const step = Math.min(30, (width - 24) / N);
      const x0 = (width - step * (N - 1) - dot) / 2;
      for (let k = 1; k <= N; k++)
        children.push(
          partShape(
            `dot-${k}`,
            `Ponto ${k}`,
            { x: Math.round((x0 + (k - 1) * step) * 10) / 10, y: (DISPLAY_H - dot) / 2, w: dot, h: dot },
            'ellipse',
            DISPLAY_TEXT,
            { visibleWhen: `len(${v}) >= ${k}` },
          ),
        );
    } else {
      const prevDisplay = plain(parts.get('display'));
      const prevStyle = prevDisplay?.kind === 'control' ? prevDisplay.control.style : undefined;
      children.push({
        id: partRef('display'),
        name: 'Dígitos',
        kind: 'control',
        x: 8,
        y: 6,
        w: width - 16,
        h: DISPLAY_H - 12,
        control: {
          type: 'label',
          text: `{${v}}`,
          style: prevStyle ? { ...prevStyle } : { font: 'Calibri', size: 32, color: DISPLAY_TEXT, bold: true },
        },
        component: partMark(T, V, 'display'),
      });
    }
    for (const [r, row] of KEY_ROWS.entries()) {
      for (const [c, key] of row.entries()) {
        const box = { x: c * (K + GAP_PT), y: DISPLAY_H + GAP_PT + r * (K + GAP_PT), w: K, h: K };
        // a tecla de apagar: C (limpa tudo) ou ⌫ (o último dígito — W15), no mesmo lugar
        const k = key === 'erase' ? (value.erase === 'backspace' ? 'backspace' : 'clear') : key;
        const part = k === 'clear' || k === 'backspace' || k === 'ok' ? k : `key-${k}`;
        const click: Action[] =
          k === 'clear'
            ? [clearAction(v)]
            : k === 'backspace'
              ? [backspaceAction(v)]
              : k === 'ok'
                ? [checkAction(value)]
                : [digitAction(v, k, N)];
        const label =
          k === 'clear' ? 'Limpar' : k === 'backspace' ? 'Apagar o último' : k === 'ok' ? 'OK' : `Tecla ${k}`;
        children.push(
          button({
            part,
            type: T,
            version: V,
            name: label,
            box,
            text: k === 'clear' ? 'C' : k === 'backspace' ? '⌫' : k === 'ok' ? 'OK' : k,
            fill: k === 'clear' || k === 'backspace' ? CLEAR_FILL : k === 'ok' ? OK_FILL : value.fill,
            textColor: value.textColor,
            size: 28,
            bold: true,
            click,
            prev: parts.get(part) ?? null,
          }),
        );
      }
    }
  }
  const variables: ComponentVariable[] = [];
  if (value.variable.create) {
    const chapter = chapterOf(ctx.doc, ctx.slide);
    variables.push({
      name: v,
      type: 'string',
      scope: chapter ? 'chapter' : 'series',
      ...(chapter ? { chapter } : {}),
      description: 'Teclado de senha: o que o jogador digitou (limpo ao acertar, ao errar e ao entrar no slide).',
    });
  }
  const totalH = value.mode === 'phone' ? K : DISPLAY_H + GAP_PT + 4 * K + 3 * GAP_PT;
  const totalW = value.mode === 'phone' ? 260 : width;
  return {
    root: rootGroup({
      name: 'Teclado de senha',
      mark: rootMark(T, V, { digits: N, mode: value.mode }),
      at: centeredAt(ctx.stage, totalW, totalH),
      prev,
      children,
    }),
    ...(variables.length ? { variables } : {}),
    enterActions: [{ slide: ctx.slide, actions: [clearAction(v)] }],
    kiosk: true,
  };
}
