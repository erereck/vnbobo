/**
 * **Escolha** (dono: L07 — F6_DESENHO §D6): as opções de uma cena ("Ir ao parque", "Ficar em casa"), cada uma com o
 * TEXTO, o DESTINO ("ir para [slide ▾]" ou "Mais ações…"), "Disponível se…" (`enabledWhen` — aparece cinza e não
 * responde) e "Mostrar se…" (`visibleWhen`). PURO.
 *
 * Gera SÓ o que o formato e o player já têm: formas com `on.click` + `ui` (botões), `Slide.choices` na ordem visual (o
 * `setChoices` do E11 — ↑/↓/Enter no teclado, o slide de fala vira menu), `enabledWhen`/`visibleWhen` e
 * `choices.disabledColor`. Partes: `option-<n>` (o número fica com a opção: tirar a 2ª de 3 não troca o estilo da 3ª).
 * Relido das partes: o TEXTO de cada opção (mudado no palco aparece no formulário), o destino (o Link/Ctrl+K), as
 * condições (renomear a variável troca o nome nelas) e as CORES; `params` só a disposição.
 *
 * A Escolha NOVA nasce num lugar LIVRE do slide (`choicePlace`: embaixo no centro, no meio, em cima, nos cantos de
 * baixo, nos lados); sem lugar livre, embaixo no centro com o aviso do que ela cobre. As escolhas que o slide já tinha
 * (botões do autor, outra Escolha) continuam no menu junto com as dela (`components.apply`).
 */
import type { Color, ObjectId, SceneObject } from '@vnbobo/format';
import { exprProblem } from '../../actions/condition.ts';
import type { EditorDoc } from '../../doc/model.ts';
import { viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext, ComponentOutput } from '../form/def.ts';
import {
  button,
  centeredAt,
  COLORS,
  destinationActions,
  destinationOf,
  fillColorOf,
  freeSpot,
  GAP_PT,
  MIN_TARGET_PT,
  paramOf,
  partRef,
  plain,
  plainText,
  readParts,
  rootGroup,
  rootMark,
  textColorOf,
  type Destination,
} from '../form/kit.ts';

export const CHOICE_TYPE = 'choice';
export const CHOICE_VERSION = 1;

/** Máximo de opções (uma tela de celular deitado comporta ~5 botões de 66 pt em lista). */
export const CHOICE_MAX_OPTIONS = 8;

export interface ChoiceOption {
  /** Nome da parte (`option-3`) — fica com a opção ao reordenar/tirar outras. */
  part: string;
  text: string;
  dest: Destination;
  /** "Disponível se…" (`enabledWhen`); ausente = sempre. */
  enabledWhen?: string;
  /** "Mostrar se…" (`visibleWhen`); ausente = sempre. */
  visibleWhen?: string;
}

export interface ChoiceValue {
  options: ChoiceOption[];
  layout: 'list' | 'grid';
  fill: Color;
  textColor: Color;
  /** Cor da opção indisponível (`choices.disabledColor`); `null` = o cinza padrão do player. */
  disabledColor: Color | null;
  /** ↑ na primeira vai à última (`choices.wrap`, padrão sim). */
  wrap: boolean;
}

/** Nome da próxima parte livre (`option-<n>`). */
export function nextOptionPart(options: readonly Pick<ChoiceOption, 'part'>[]): string {
  let n = options.length + 1;
  const taken = new Set(options.map((o) => o.part));
  for (let i = 1; i <= n; i++) if (!taken.has(`option-${i}`)) return `option-${i}`;
  while (taken.has(`option-${n}`)) n++;
  return `option-${n}`;
}

/** Uma opção nova (texto padrão "Opção N", sem destino). */
export function newOption(options: readonly ChoiceOption[]): ChoiceOption {
  return { part: nextOptionPart(options), text: `Opção ${options.length + 1}`, dest: { kind: 'none' } };
}

export function createChoice(_ctx: ComponentContext): ChoiceValue {
  const first = newOption([]);
  const second = newOption([first]);
  return {
    options: [first, second],
    layout: 'list',
    fill: COLORS.button,
    textColor: COLORS.buttonText,
    disabledColor: null,
    wrap: true,
  };
}

/** Número da parte (`option-12` → 12) para ordenar. */
function partNumber(part: string): number {
  const m = /^option-(\d+)$/.exec(part);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export function readChoice(ctx: ComponentContext, root: ReadonlyObject): ChoiceValue {
  const parts = readParts(root);
  const slide = viewSlide(ctx.doc, ctx.slide);
  const order = slide?.choices?.items ?? [];
  const entries = [...parts].filter(([name]) => name.startsWith('option-'));
  // a ordem do menu (a visual, gravada em `choices.items`); o que não está nele, pelo número da parte
  const rank = (id: ObjectId, part: string): number => {
    const i = order.indexOf(id);
    return i >= 0 ? i : 1000 + partNumber(part);
  };
  entries.sort(([pa, a], [pb, b]) => rank(a.id, pa) - rank(b.id, pb));
  const options = entries.map(([part, o]): ChoiceOption => {
    const p = plain(o) as SceneObject;
    const opt: ChoiceOption = { part, text: plainText(o), dest: destinationOf(p.on?.click) };
    if (p.enabledWhen !== undefined) opt.enabledWhen = p.enabledWhen;
    if (p.visibleWhen !== undefined) opt.visibleWhen = p.visibleWhen;
    return opt;
  });
  const first = entries[0]?.[1];
  return {
    options,
    layout: paramOf(root, 'layout', 'list') === 'grid' ? 'grid' : 'list',
    fill: fillColorOf(first) ?? COLORS.button,
    textColor: textColorOf(first) ?? COLORS.buttonText,
    disabledColor: (slide?.choices?.disabledColor?.slice(0, 7).toUpperCase() as Color | undefined) ?? null,
    wrap: slide?.choices?.wrap !== false,
  };
}

/** Problema de uma condição do formulário (o mesmo conferidor dos comandos), ou `null`. */
function conditionProblem(doc: EditorDoc, text: string | undefined): string | null {
  if (text === undefined) return null;
  return exprProblem(text, doc.project.variables);
}

export function choiceProblem(ctx: ComponentContext, v: ChoiceValue): string | null {
  if (v.options.length < 1) return 'A escolha precisa de pelo menos uma opção.';
  if (v.options.length > CHOICE_MAX_OPTIONS) return `No máximo ${CHOICE_MAX_OPTIONS} opções.`;
  for (const [i, o] of v.options.entries()) {
    if (!o.text.trim()) return `Escreva o texto da opção ${i + 1}.`;
    const e = conditionProblem(ctx.doc, o.enabledWhen);
    if (e) return `Opção ${i + 1}, "Disponível se": ${e}`;
    const s = conditionProblem(ctx.doc, o.visibleWhen);
    if (s) return `Opção ${i + 1}, "Mostrar se": ${s}`;
  }
  return null;
}

/** Largura de um botão para o texto mais longo (pt), entre 200 e 560. */
function optionWidth(v: ChoiceValue): number {
  const longest = Math.max(...v.options.map((o) => Math.max(...o.text.split('\n').map((l) => l.length))), 8);
  return Math.min(560, Math.max(200, Math.round(longest * 12 + 40)));
}

export function generateChoice(ctx: ComponentContext, v: ChoiceValue, prev: ReadonlyObject | null): ComponentOutput {
  const parts = readParts(prev);
  const T = CHOICE_TYPE;
  const V = CHOICE_VERSION;
  const cols = v.layout === 'grid' ? 2 : 1;
  const w = cols === 2 ? Math.min(optionWidth(v), Math.floor((ctx.stage.w - 40 - GAP_PT) / 2)) : optionWidth(v);
  const h = MIN_TARGET_PT;
  const children: SceneObject[] = v.options.map((o, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const shape = button({
      part: o.part,
      type: T,
      version: V,
      name: `Opção ${i + 1}`,
      box: { x: col * (w + GAP_PT), y: row * (h + GAP_PT), w, h },
      text: o.text,
      fill: v.fill,
      textColor: v.textColor,
      size: 24,
      click: destinationActions(o.dest),
      prev: parts.get(o.part) ?? null,
    });
    // a opção sem destino ainda é uma escolha (o menu precisa do `ui`): o aviso de "sem ação" é do setChoices
    shape.ui = true;
    if (o.enabledWhen !== undefined) shape.enabledWhen = o.enabledWhen;
    if (o.visibleWhen !== undefined) shape.visibleWhen = o.visibleWhen;
    return shape;
  });
  const rows = Math.ceil(v.options.length / cols);
  const totalW = cols * w + (cols - 1) * GAP_PT;
  const totalH = rows * h + (rows - 1) * GAP_PT;
  const choices: NonNullable<ComponentOutput['choices']> = { items: v.options.map((o) => partRef(o.part)) };
  if (!v.wrap) choices.wrap = false;
  if (v.disabledColor) choices.disabledColor = v.disabledColor;
  // a Escolha NOVA nasce num lugar livre (embaixo no centro, senão no meio, em cima, nos cantos de baixo, nos lados);
  // sem lugar livre, embaixo no centro e o aviso (regenerar não move: `rootGroup` usa a posição da raiz anterior)
  const place = prev ? null : choicePlace(ctx, totalW, totalH);
  return {
    root: rootGroup({
      name: 'Escolha',
      mark: rootMark(T, V, { layout: v.layout }),
      at: place?.at ?? { x: 0, y: 0 },
      prev,
      children,
    }),
    choices,
    ...(place?.covers.length ? { warnings: [coverWarning(place.covers)] } : {}),
  };
}

/** Onde a Escolha nova entra (o 1º lugar livre do slide) e o que ela cobre, se não houver lugar livre. */
export function choicePlace(
  ctx: ComponentContext,
  w: number,
  h: number,
): { at: { x: number; y: number }; covers: string[] } {
  const r = (n: number): number => Math.round(n * 10) / 10;
  const center = centeredAt(ctx.stage, w, h);
  const bottom = r(Math.max(20, ctx.stage.h - h - 40));
  const right = r(ctx.stage.w - w - 40);
  return freeSpot(ctx, w, h, [
    { x: center.x, y: bottom },
    center,
    { x: center.x, y: 40 },
    { x: right, y: bottom },
    { x: 40, y: bottom },
    { x: right, y: center.y },
    { x: 40, y: center.y },
  ]);
}

/** O aviso de quando a Escolha nova cobre objetos do slide. */
function coverWarning(names: readonly string[]): string {
  const first = `"${names[0] ?? ''}"`;
  const who = names.length === 1 ? first : `${first} e mais ${names.length - 1} objeto${names.length > 2 ? 's' : ''}`;
  return `A escolha ficou por cima de ${who} (não há lugar livre no slide): arraste-a para onde quiser.`;
}
