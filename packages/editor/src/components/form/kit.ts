/**
 * KIT dos geradores de componente (dono: L07 — PLANO_F6 L07 marco 1). PURO (sem DOM nem React): marcas, botões,
 * texto, cores, destinos, leitura das partes e o tamanho mínimo de toque. A L08 usa o mesmo kit.
 *
 * Leitura (o `read` dos componentes): textos e cores saem das PARTES (`plainText`, `fillColorOf`, `textColorOf`);
 * destinos saem das AÇÕES (`destinationOf` — o mesmo leitor da janela Link: `linkTargetOf`); variáveis saem das
 * expressões e ações. Nada disso mora em `params` (FORMATO §5.9.6).
 */
import {
  OOXML_DEFAULTS,
  type VariableType,
  type Action,
  type ChapterId,
  type Color,
  type ComponentMark,
  type ComponentParams,
  type Fill,
  type GroupObject,
  type ObjectId,
  type Paragraph,
  type RunStyle,
  type SceneObject,
  type ShapeObject,
  type SlideId,
  type TextBody,
  type VariableDef,
} from '@vnbobo/format';
import { preferredVariable, type VariableHistory } from '../../actions/default-variable.ts';
import { linkTargetOf, linkAction, type LinkTarget } from '../../doc/commands/actions.ts';
import { partRef, ROOT_REF } from '../../doc/commands/components.ts';
import { deepEqual } from '../../doc/commands/text.ts';
import { hudChapterOf } from '../../doc/f6.ts';
import { variableNameProblem } from '../../doc/commands/variables.ts';
import { placeOf, type EditorDoc } from '../../doc/model.ts';
import { viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';

export { partRef, ROOT_REF };

/**
 * Lado mínimo de um alvo de toque (pt) — o do PLANO_F6 L07 ("alvos ≥ 44 px no 800 × 360 (66 pt)"). No celular deitado
 * de 800 × 360 o palco 16:9 de 960 × 540 é limitado pela ALTURA: `min(800/960, 360/540)` = 0,667 px/pt, então 66 pt =
 * 44,0 px (sem folga: é o mínimo exato). `TOUCH_PX_PER_PT` é a conta (os testes e o roteiro conferem com ela).
 */
export const MIN_TARGET_PT = 66;
/** px de tela por pt do palco 960 × 540 no celular deitado de 800 × 360 (limitado pela altura). */
export const TOUCH_PX_PER_PT = Math.min(800 / 960, 360 / 540);
/** Espaço entre botões (pt). */
export const GAP_PT = 10;
/** Família do texto dos componentes (a substituta livre — Carlito — entra no projeto junto). */
export const COMPONENT_FONT = 'Calibri';

/** Cores padrão (as do Office: Ênfase 1, texto branco na forma preenchida). */
export const COLORS = {
  button: '#4472C4',
  buttonText: '#FFFFFF',
  dark: '#1F2A44',
  light: '#FFFFFF',
  disabled: '#808080',
  danger: '#C00000',
} as const;

/** Paleta das caixas de cor dos formulários (tema do Office + alguns tons de jogo). */
export const SWATCHES: readonly Color[] = [
  '#4472C4',
  '#ED7D31',
  '#A5A5A5',
  '#FFC000',
  '#5B9BD5',
  '#70AD47',
  '#C00000',
  '#7030A0',
  '#1F2A44',
  '#000000',
  '#FFFFFF',
  '#F2F2F2',
];

// ---------------------------------------------------------------------------------------------
// Marcas
// ---------------------------------------------------------------------------------------------

/** Marca da RAIZ (`params` só com o que não dá para ler das partes). */
export function rootMark(type: string, version: number, params?: ComponentParams): ComponentMark {
  return params && Object.keys(params).length ? { type, version, params } : { type, version };
}

/** Marca de uma PARTE (`type`/`version` repetidos da raiz — FORMATO §5.9.6). */
export function partMark(type: string, version: number, part: string): ComponentMark {
  return { type, version, part };
}

/** As partes de uma raiz relida, por nome (cópia leve; ordem dos filhos). */
export function readParts(root: ReadonlyObject | null | undefined): Map<string, ReadonlyObject> {
  const out = new Map<string, ReadonlyObject>();
  if (!root || root.kind !== 'group') return out;
  for (const c of root.children) {
    const p = c.component?.part;
    if (p !== undefined && !out.has(p)) out.set(p, c as ReadonlyObject);
  }
  return out;
}

/**
 * Parâmetro da raiz (`params[key]`) ou o padrão (do MESMO tipo; o tipo devolvido é o largo — `string`, não o literal
 * do padrão: `paramOf(raiz, 'layout', 'list') === 'grid'` compila).
 */
export function paramOf(root: ReadonlyObject, key: string, fallback: string): string;
export function paramOf(root: ReadonlyObject, key: string, fallback: number): number;
export function paramOf(root: ReadonlyObject, key: string, fallback: boolean): boolean;
export function paramOf(
  root: ReadonlyObject,
  key: string,
  fallback: string | number | boolean,
): string | number | boolean {
  const v = root.component?.params?.[key];
  return typeof v === typeof fallback ? (v as string | number | boolean) : fallback;
}

// ---------------------------------------------------------------------------------------------
// Texto e cor
// ---------------------------------------------------------------------------------------------

/** Estilo de texto padrão de um componente. */
export function textStyle(color: Color, size = 24, bold = false): RunStyle {
  return { font: COMPONENT_FONT, size, color, ...(bold ? { bold: true } : {}) };
}

/** O 1º estilo de trecho do texto (ou o do fim do parágrafo), sem o texto. */
export function firstRunStyle(o: ReadonlyObject | null | undefined): RunStyle | null {
  if (!o || o.kind !== 'shape' || !o.text) return null;
  for (const p of o.text.paragraphs) {
    const r = p.runs[0];
    if (r) {
      const {
        text: _t,
        link: _l,
        field: _f,
        ...style
      } = r as unknown as RunStyle & {
        text: string;
        link?: unknown;
        field?: string;
      };
      void _t;
      void _l;
      void _f;
      return style as RunStyle;
    }
    if (p.endStyle) return p.endStyle as RunStyle;
  }
  return null;
}

/**
 * Corpo de texto centrado (um parágrafo por linha) com o estilo `style`. Com `prev` (a parte que já existe), mantém
 * as margens, a âncora, o alinhamento e o estilo do 1º trecho dela (fonte, tamanho, negrito, sublinhado… — o que o
 * formulário NÃO controla), mas a COR é sempre a de `style` (a do formulário): assim o gerador com os valores relidos
 * (`base`) e o com os do formulário (`next`) só diferem na cor quando o autor muda "Cor do texto" no formulário — e a
 * mescla em 3 vias do texto (`components.apply`) escreve só o que mudou: a cor mudada à mão numa parte fica quando o
 * formulário muda só o texto dela, e o texto mudado no palco fica quando o formulário muda só a cor.
 */
export function textBody(text: string, style: RunStyle, prev?: ReadonlyObject | null): TextBody {
  const prevBody = prev?.kind === 'shape' ? prev.text : undefined;
  const kept = firstRunStyle(prev);
  const run: RunStyle = kept ? { ...kept, color: style.color } : style;
  const align = prevBody?.paragraphs[0]?.align ?? 'ctr';
  const lines = text.split('\n');
  const paragraphs: Paragraph[] = lines.map((line) =>
    line ? { align, runs: [{ ...run, text: line }] } : { align, runs: [], endStyle: { ...run } },
  );
  return {
    insets: prevBody ? { ...prevBody.insets } : { ...OOXML_DEFAULTS.textInsets },
    anchor: prevBody?.anchor ?? 'ctr',
    wrap: prevBody?.wrap ?? true,
    autofit: prevBody?.autofit ?? 'none',
    paragraphs,
  };
}

/** O texto de uma forma (parágrafos com quebra de linha). */
export function plainText(o: ReadonlyObject | null | undefined): string {
  const s = plain(o);
  if (!s || s.kind !== 'shape' || !s.text) return '';
  return s.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

/**
 * O objeto somente leitura visto como o tipo do formato (SÓ para LER): o `Immutable<SceneObject>` do editor estoura a
 * inferência do TypeScript (TS2589) em `map`/`filter` sobre listas aninhadas.
 */
export function plain(o: ReadonlyObject | null | undefined): SceneObject | null {
  return (o ?? null) as unknown as SceneObject | null;
}

/** Cor de um preenchimento sólido (sem o alfa), ou `null`. */
export function solidColor(fill: Fill | undefined | null): Color | null {
  return fill?.type === 'solid' ? (fill.color.slice(0, 7).toUpperCase() as Color) : null;
}

/** Cor do preenchimento de uma parte (forma), ou `null`. */
export function fillColorOf(o: ReadonlyObject | null | undefined): Color | null {
  return o && (o.kind === 'shape' || o.kind === 'image') ? solidColor(o.fill as Fill | undefined) : null;
}

/** Cor do texto de uma parte (forma: 1º trecho; controle: `style.color`), ou `null`. */
export function textColorOf(o: ReadonlyObject | null | undefined): Color | null {
  if (!o) return null;
  if (o.kind === 'control') return (o.control.style?.color?.slice(0, 7).toUpperCase() as Color | undefined) ?? null;
  const s = firstRunStyle(o);
  return s ? (s.color.slice(0, 7).toUpperCase() as Color) : null;
}

/** Cor `#RRGGBB` válida? */
export function isColor(c: string): c is Color {
  return /^#[0-9A-Fa-f]{6}$/.test(c);
}

// ---------------------------------------------------------------------------------------------
// Formas
// ---------------------------------------------------------------------------------------------

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ButtonSpec {
  part: string;
  type: string;
  version: number;
  name: string;
  box: Box;
  text: string;
  fill: Color;
  textColor: Color;
  size?: number;
  bold?: boolean;
  preset?: string;
  click?: readonly Action[];
  /** A forma que já existe (estilo do texto mantido). */
  prev?: ReadonlyObject | null;
  extra?: Partial<ShapeObject>;
}

/** Botão (forma com texto) marcado como parte, com `ui` (recebe o toque mesmo num slide de fala — §11.4). */
export function button(b: ButtonSpec): ShapeObject {
  const shape: ShapeObject = {
    id: partRef(b.part),
    name: b.name,
    kind: 'shape',
    ...round(b.box),
    geometry: { preset: b.preset ?? 'roundRect' },
    fill: { type: 'solid', color: b.fill },
    text: textBody(b.text, textStyle(b.textColor, b.size ?? 24, b.bold), b.prev),
    component: partMark(b.type, b.version, b.part),
    ...(b.extra ?? {}),
  };
  if (b.click?.length) {
    shape.on = { click: [...b.click] };
    shape.ui = true;
  }
  return shape;
}

/** Arredonda uma caixa a 0,1 pt (como os comandos do palco). */
export function round(b: Box): Box {
  const r = (n: number): number => Math.round(n * 10) / 10;
  return { x: r(b.x), y: r(b.y), w: r(b.w), h: r(b.h) };
}

/** Caixa que envolve os filhos (coordenadas locais). */
export function boundsOf(children: readonly SceneObject[]): Box {
  if (!children.length) return { x: 0, y: 0, w: 1, h: 1 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of children) {
    x0 = Math.min(x0, c.x);
    y0 = Math.min(y0, c.y);
    x1 = Math.max(x1, c.x + c.w);
    y1 = Math.max(y1, c.y + c.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * A raiz (grupo) com as partes em coordenadas LOCAIS (o gerador desenha a partir de 0,0). Posição: a da raiz anterior
 * (regenerar não move o componente), senão `at`.
 */
export function rootGroup(spec: {
  name: string;
  mark: ComponentMark;
  at: { x: number; y: number };
  prev: ReadonlyObject | null;
  children: SceneObject[];
}): GroupObject {
  const b = boundsOf(spec.children);
  const children = spec.children.map((c) => ({
    ...c,
    x: round({ ...c, x: c.x - b.x }).x,
    y: round({ ...c, y: c.y - b.y }).y,
  }));
  const x = spec.prev ? spec.prev.x : spec.at.x;
  const y = spec.prev ? spec.prev.y : spec.at.y;
  return {
    id: ROOT_REF,
    name: spec.prev?.name ?? spec.name,
    kind: 'group',
    ...round({ x, y, w: b.w, h: b.h }),
    component: spec.mark,
    children,
  };
}

/** Posição para centralizar uma caixa `w × h` no palco. */
export function centeredAt(stage: { w: number; h: number }, w: number, h: number): { x: number; y: number } {
  return { x: Math.round(((stage.w - w) / 2) * 10) / 10, y: Math.round(((stage.h - h) / 2) * 10) / 10 };
}

/** As duas caixas se cruzam (com área)? */
function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/**
 * Um lugar LIVRE para uma caixa `w × h` no slide: o 1º de `candidates` (cantos de cima à esquerda, pt) que não cobre
 * nenhum objeto de topo do slide. Fundos e molduras (objetos com metade do palco ou mais) não contam. Sem lugar livre,
 * o 1º candidato e os NOMES dos objetos que ele cobre (para o aviso).
 */
export function freeSpot(
  ctx: { readonly doc: EditorDoc; readonly slide: SlideId; readonly stage: { readonly w: number; readonly h: number } },
  w: number,
  h: number,
  candidates: readonly { x: number; y: number }[],
): { at: { x: number; y: number }; covers: string[] } {
  const area = ctx.stage.w * ctx.stage.h;
  const objects = (viewSlide(ctx.doc, ctx.slide)?.objects ?? []) as readonly SceneObject[];
  const obstacles = objects.filter((o) => o.w * o.h < area / 2);
  const covered = (at: { x: number; y: number }): string[] =>
    obstacles.filter((o) => overlaps({ x: at.x, y: at.y, w, h }, o)).map((o) => o.name);
  const fallback = candidates[0] ?? { x: 0, y: 0 };
  for (const c of candidates) {
    const inside = c.x >= 0 && c.y >= 0 && c.x + w <= ctx.stage.w && c.y + h <= ctx.stage.h;
    if (inside && !covered(c).length) return { at: c, covers: [] };
  }
  return { at: fallback, covers: covered(fallback) };
}

// ---------------------------------------------------------------------------------------------
// Destinos ("ir para [slide ▾]" ou "fazer ações…")
// ---------------------------------------------------------------------------------------------

/** Para onde um botão leva: um slide, um destino relativo, nada, ou uma lista de ações qualquer. */
export type Destination =
  { kind: 'link'; target: LinkTarget } | { kind: 'none' } | { kind: 'actions'; actions: Action[] };

/** As ações de um destino. */
export function destinationActions(d: Destination): Action[] {
  if (d.kind === 'none') return [];
  if (d.kind === 'link') return [linkAction(d.target)];
  return [...d.actions];
}

/** O destino de uma lista de ações (o leitor da janela Link; o que ela não reconhece = "ações"). */
export function destinationOf(list: readonly Action[] | undefined): Destination {
  if (!list?.length) return { kind: 'none' };
  const t = linkTargetOf(list);
  if (t && list.length === 1) return { kind: 'link', target: t };
  return { kind: 'actions', actions: list.map((a) => structuredClone(a) as Action) };
}

/** Mesmo destino? */
export function sameDestination(a: Destination, b: Destination): boolean {
  return deepEqual(destinationActions(a), destinationActions(b));
}

// ---------------------------------------------------------------------------------------------
// Projeto
// ---------------------------------------------------------------------------------------------

/** Capítulo de um slide. */
export function chapterOf(doc: EditorDoc, slide: SlideId): ChapterId | null {
  return placeOf(doc.project, slide)?.chapter ?? null;
}

/** Nome livre de variável a partir de `base` (`Teclado_digitado`, `Teclado_digitado2`…). */
export function freeVariableName(doc: EditorDoc, base: string, taken: ReadonlySet<string> = new Set()): string {
  for (let n = 1; n < 1000; n++) {
    const name = n === 1 ? base : `${base}${n}`;
    if (!taken.has(name) && !variableNameProblem(doc.project, name)) return name;
  }
  return `${base}_${Date.now()}`;
}

/** Nome livre de objeto no slide (`<base> <n>`, como o PowerPoint numera). */
export function freeObjectName(names: ReadonlySet<string>, base: string): string {
  for (let n = 1; ; n++) if (!names.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** Os nomes dos objetos de uma lista (com os filhos). */
export function objectNames(objects: readonly ReadonlyObject[]): Set<string> {
  const out = new Set<string>();
  const walk = (list: readonly ReadonlyObject[]): void => {
    for (const o of list) {
      out.add(o.name);
      if (o.kind === 'group') walk(o.children as readonly ReadonlyObject[]);
    }
  };
  walk(objects);
  return out;
}

/** Objetos (ids) de uma raiz e das partes dela. */
export function subtreeIdsOf(o: ReadonlyObject): ObjectId[] {
  const out: ObjectId[] = [o.id];
  if (o.kind === 'group') for (const c of o.children) out.push(...subtreeIdsOf(c as ReadonlyObject));
  return out;
}

/** Literal de texto da linguagem de expressões ("1234" com as aspas escapadas). */
export function stringLiteral(s: string): string {
  return JSON.stringify(s);
}

/** O texto de um literal de texto da linguagem (`"1234"` → `1234`), ou `null`. */
export function literalText(src: string): string | null {
  const t = src.trim();
  if (!/^"(?:[^"\\]|\\.)*"$/.test(t)) return null;
  try {
    return JSON.parse(t) as string;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Variável do componente: uma que existe ou uma NOVA
// ---------------------------------------------------------------------------------------------

/** A variável do componente: uma que existe ou uma NOVA (criada no OK). */
export interface VariableChoice {
  name: string;
  /** Criar no OK (com este tipo). */
  create: boolean;
}

/** Problema da variável escolhida (nova com nome inválido; existente que sumiu). */
export function variableChoiceProblem(doc: EditorDoc, v: VariableChoice): string | null {
  if (v.create) return variableNameProblem(doc.project, v.name);
  if (!v.name) return 'Escolha a variável (ou crie uma em "Nova variável…").';
  return doc.project.variables.some((x) => x.name === v.name) ? null : `A variável "${v.name}" não existe.`;
}

/**
 * A variável sugerida: a de nome `preferred`, senão a PADRÃO dos tipos (L11 — `actions/default-variable.ts`: a mais
 * recente na `history`, senão a mais usada, senão a criada por último; antes era a 1ª), senão uma NOVA com o nome
 * sugerido. W19 (autor-09): com `slide`, só as que VALEM no capítulo dele (do jogo todo ou do próprio capítulo) — antes
 * o Contador do HUD de "O Retorno" vinha com "Placar", que vale só no Capítulo 1; sem nenhuma que valha, como antes.
 */
export function suggestVariable(
  doc: EditorDoc,
  types: readonly VariableType[],
  suggest: string,
  preferred?: string,
  history?: VariableHistory | null,
  slide?: SlideId,
): VariableChoice {
  const chapter = slide ? variableChapterOf(doc, slide) : null;
  const valid = (v: VariableDef): boolean => v.scope !== 'chapter' || chapter === null || v.chapter === chapter;
  const all = doc.project.variables.filter((v) => types.includes(v.type));
  const here = all.filter(valid);
  const only = here.length ? valid : undefined;
  const vars = here.length ? here : all;
  const hit = vars.find((v) => v.name === preferred) ?? preferredVariable(doc, types, history, only);
  return hit ? { name: hit.name, create: false } : { name: suggest, create: true };
}

/** O capítulo de um slide do jogo ou do HUD de um capítulo (`null` = nenhum: layout, slide que não existe). */
export function variableChapterOf(doc: EditorDoc, slide: SlideId): ChapterId | null {
  return placeOf(doc.project, slide)?.chapter ?? hudChapterOf(doc.project, slide)?.id ?? null;
}
