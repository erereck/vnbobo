/**
 * **Inventário** (dono: L08 — PLANO_F6 L08 (c); F6_DESENHO §D2.6 e §D6). PURO (sem DOM nem React).
 *
 * O formulário CRIA/EDITA a tabela de itens EMBUTIDA ("+ Item: nome, imagem" — Dados fica para quem quer) e a
 * variável lista com `itemTable` (o seletor de itens da L06 mostra a miniatura; "Dar item" sem aspas). Gera:
 * - **grade empacotada** (padrão): N casas; em cada uma a moldura (`slot-k`), a imagem do k-ésimo item da lista
 *   (`item-k`: `imageExpr = table("itens", at(Itens, k−1), "imagem")` — o MESMO "item N da lista" do Formatar da L06 —
 *   + `visibleWhen = len(Itens) > k−1`) e o nome dele (`name-k`). Tirar o 2º item empacota: o 3º passa a ser o 2º;
 * - **lugar fixo**: um objeto por item (`fixed-<chave>`, a imagem dele) com `visibleWhen = has(Itens, "<chave>")`;
 * - **Abrir pela mochila no HUD** (marcado por padrão): a grade mora num slide NOVO "Mochila" (oculto na sequência,
 *   sem o HUD por cima, com **Voltar** = `return`) e o botão **Mochila** vai para o HUD do capítulo (`call` — o HUD é
 *   criado na mesma entrada, se faltar). O slide e o botão são PARTES do componente.
 *
 * Relido ao reabrir: a lista e a tabela (das expressões das casas), os itens (da TABELA — lida sob demanda), as
 * quantidades (`params`: casas, colunas, modo), as cores (da moldura) e se a mochila está no HUD (o botão marcado).
 */
import {
  slugify,
  type Action,
  type AssetId,
  type Color,
  type ControlObject,
  type ImageObject,
  type JsonValue,
  type SceneObject,
  type ShapeObject,
  type SlideId,
  type TableColumn,
  type TableDef,
  type VariableDef,
} from '@vnbobo/format';
import { tableRows } from '@vnbobo/format';
import { NEW_SLIDE_REF } from '../../doc/commands/components.ts';
import type { StateComponentOutput } from '../../doc/commands/hud.ts';
import { tableIdProblem } from '../../doc/commands/data.ts';
import { rawSlide, viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import type { EditorDoc } from '../../doc/model.ts';
import type { ComponentContext } from '../form/def.ts';
import {
  button,
  COLORS,
  COMPONENT_FONT,
  fillColorOf,
  GAP_PT,
  MIN_TARGET_PT,
  paramOf,
  partMark,
  partRef,
  plain,
  readParts,
  rootGroup,
  rootMark,
  stringLiteral,
  suggestVariable,
  textStyle,
  variableChoiceProblem,
  type VariableChoice,
} from '../form/kit.ts';

export const INVENTORY_TYPE = 'inventory';
export const INVENTORY_VERSION = 1;

/** Colunas da tabela de itens (o seletor da L06 acha o nome e a imagem por elas). */
export const ITEM_COLUMNS: readonly TableColumn[] = [
  { name: 'nome', type: 'string' },
  { name: 'imagem', type: 'asset' },
];

export interface InventoryItem {
  /** Chave na tabela (o que `giveItem`/`has` gravam). Vazia = item novo (a chave sai do nome no OK). */
  key: string;
  name: string;
  image: AssetId | null;
}

export type InventoryMode = 'grid' | 'fixed';

export interface InventoryValue {
  /** A variável lista. */
  list: VariableChoice;
  /** A tabela de itens (ID). */
  table: string;
  items: InventoryItem[];
  /** Nº de casas (grade). */
  slots: number;
  columns: number;
  mode: InventoryMode;
  /** Tocar num item mostra o nome dele. */
  tapShowsName: boolean;
  /** Abrir pela mochila no HUD (slide Mochila + botão no HUD). */
  backpack: boolean;
  /** Cor da moldura das casas. */
  frame: Color;
  /** A tabela ainda não foi lida (reabrindo): os itens aparecem quando chegar. */
  loading?: boolean;
}

/** Lado da casa (pt) — ≥ 66 pt (44 px no 800 × 360). */
export const SLOT_PT = 96;
/**
 * W19 (autor-08): o nome do item em 19 pt (≥ 12 px no celular de referência 800 × 360, 0,67 px/pt — antes 13 pt = 8,7 px
 * e o próprio Verificar acusava "Texto pequeno no celular" em cada Mochila nova). 18 pt fica no limite (12,0 px).
 */
export const NAME_PT = 19;
/**
 * Altura reservada ao nome (pt): DUAS linhas de 19 pt (entrelinha `normal` do Carlito ≈ 1,22 → 46,4 pt; a etiqueta tem
 * `NAME_H − 2`). W19, correção final do autor-08: com 28 pt (uma linha) "Chave dourada" (118 pt em 19 pt; a casa tem
 * 96) quebrava e a 2ª linha caía por cima das casas da fileira de baixo. O espaço entre as fileiras acompanha.
 */
export const NAME_H = 50;
/** Largura média estimada de um caractere do nome (em fração do tamanho; Carlito negrito mede ~0,48 — folga para cima). */
const NAME_CHAR_EM = 0.5;

/**
 * O nome cabe na etiqueta (largura `SLOT_PT`, 2 linhas)? Estimativa (o modelo é PURO, sem medir): quebra nas palavras
 * como o navegador; uma palavra mais larga que a casa não quebra e passa para o lado.
 */
export function itemNameFits(name: string, size = NAME_PT): boolean {
  const per = size * NAME_CHAR_EM;
  const max = Math.floor(SLOT_PT / per);
  let lines = 1;
  let used = 0;
  for (const word of name.trim().split(/\s+/).filter(Boolean)) {
    if (word.length > max) return false;
    const need = used ? used + 1 + word.length : word.length;
    if (need <= max) used = need;
    else {
      lines++;
      used = word.length;
    }
  }
  return lines <= 2;
}

// ---------------------------------------------------------------------------------------------
// Expressões
// ---------------------------------------------------------------------------------------------

/** `table("itens", at(Itens, 0), "imagem")` (o "item N da lista" da L06, N = `index` + 1). */
export function itemFieldExpr(table: string, list: string, index: number, field: string): string {
  return `table(${stringLiteral(table)}, at(${list}, ${index}), ${stringLiteral(field)})`;
}

/** `len(Itens) > 0`. */
export function slotFilledExpr(list: string, index: number): string {
  return `len(${list}) > ${index}`;
}

/** `has(Itens, "chave")`. */
export function hasItemExpr(list: string, key: string): string {
  return `has(${list}, ${stringLiteral(key)})`;
}

/** Lista e tabela de uma expressão de casa (`table("itens", at(Itens, 0), "imagem")`), ou `null`. */
export function parseSlotExpr(expr: string | undefined): { table: string; list: string; index: number } | null {
  const m = /^table\("([^"\\]+)",\s*at\(([A-Za-z_][A-Za-z0-9_]*),\s*(\d+)\),\s*"[^"\\]+"\)$/.exec((expr ?? '').trim());
  return m ? { table: m[1] as string, list: m[2] as string, index: Number(m[3]) } : null;
}

/** Lista de um `has(Itens, "chave")`, ou `null`. */
export function parseHasExpr(expr: string | undefined): { list: string; key: string } | null {
  const m = /^has\(([A-Za-z_][A-Za-z0-9_]*),\s*("(?:[^"\\]|\\.)*")\)$/.exec((expr ?? '').trim());
  if (!m) return null;
  try {
    return { list: m[1] as string, key: JSON.parse(m[2] as string) as string };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Tabela de itens
// ---------------------------------------------------------------------------------------------

/** Chaves para os itens novos (slug do nome, únicas). */
export function withKeys(items: readonly InventoryItem[]): InventoryItem[] {
  const taken = new Set(items.map((i) => i.key).filter(Boolean));
  return items.map((it) => {
    if (it.key) return it;
    const base = slugify(it.name || 'item', 30);
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base}-${n}`;
    taken.add(key);
    return { ...it, key };
  });
}

/** Os campos do nome e da imagem do item numa linha da tabela de itens. */
export interface ItemFields {
  readonly name: string;
  readonly image: string;
}

/** Os campos de uma tabela NOVA (as `ITEM_COLUMNS`). */
export const DEFAULT_ITEM_FIELDS: ItemFields = { name: 'nome', image: 'imagem' };

const HEX16 = /^[0-9a-f]{16}$/;
const NAME_FIELDS = ['nome', 'name', 'titulo', 'título', 'title', 'label', 'rotulo', 'rótulo'];
const IMAGE_FIELDS = ['imagem', 'image', 'img', 'icone', 'ícone', 'icon'];

function rowsOf(def: TableDef, data: JsonValue): { key: string; row: Record<string, JsonValue> }[] {
  try {
    return tableRows(def, data) as { key: string; row: Record<string, JsonValue> }[];
  } catch {
    return [];
  }
}

/**
 * O campo do nome e o da imagem de uma tabela de itens que JÁ existe — a MESMA regra do seletor de itens da L06
 * (`logic/items.ts`): a 1ª coluna `asset` (ou um campo comum com ID de asset) e a coluna de texto de nome comum (ou um
 * campo comum, ou a 1ª coluna de texto). Tabela nova (ou sem esses campos): `nome`/`imagem`. Adotar uma tabela feita em
 * Dados (`titulo`/`foto`) usa os campos DELA — não cria colunas repetidas.
 */
export function itemFieldsOf(def: TableDef | undefined, data: JsonValue | undefined): ItemFields {
  if (!def) return DEFAULT_ITEM_FIELDS;
  const rows = data === undefined ? [] : rowsOf(def, data);
  const cols = def.columns ?? [];
  const image =
    cols.find((c) => c.type === 'asset')?.name ??
    IMAGE_FIELDS.find((f) => rows.some((r) => typeof r.row[f] === 'string' && HEX16.test(r.row[f] as string)));
  const name =
    cols.find((c) => c.type === 'string' && NAME_FIELDS.includes(c.name.toLowerCase()))?.name ??
    NAME_FIELDS.find((f) => rows.some((r) => typeof r.row[f] === 'string')) ??
    cols.find((c) => c.type === 'string')?.name;
  return { name: name ?? DEFAULT_ITEM_FIELDS.name, image: image ?? DEFAULT_ITEM_FIELDS.image };
}

/** As colunas da tabela de itens com estes campos. */
export function itemColumns(fields: ItemFields): TableColumn[] {
  return [
    { name: fields.name, type: 'string' },
    { name: fields.image, type: 'asset' },
  ];
}

/** O JSON da tabela (objeto por chave: `{ chave: { nome, imagem } }`). */
export function itemTableValue(items: readonly InventoryItem[], fields: ItemFields = DEFAULT_ITEM_FIELDS): JsonValue {
  const out: Record<string, JsonValue> = {};
  for (const it of withKeys(items))
    out[it.key] = { [fields.name]: it.name, ...(it.image ? { [fields.image]: it.image } : {}) };
  return out;
}

/** Os itens de uma tabela lida (nome/imagem pelos campos de `itemFieldsOf`). */
export function itemsOfTable(def: TableDef | undefined, data: JsonValue | undefined): InventoryItem[] {
  if (!def || data === undefined) return [];
  const f = itemFieldsOf(def, data);
  return rowsOf(def, data).map(({ key, row }) => {
    const name = row[f.name];
    const image = row[f.image];
    return {
      key,
      name: typeof name === 'string' && name.trim() ? name : key,
      image: typeof image === 'string' && HEX16.test(image) ? (image as AssetId) : null,
    };
  });
}

/** ID livre para a tabela nova (`itens`, `itens2`…). */
export function freeTableId(doc: EditorDoc, base = 'itens'): string {
  for (let n = 1; n < 1000; n++) {
    const id = n === 1 ? base : `${base}${n}`;
    if (!tableIdProblem(doc.project, id)) return id;
  }
  return `${base}_${Date.now()}`;
}

// ---------------------------------------------------------------------------------------------
// create / read / problem
// ---------------------------------------------------------------------------------------------

export function createInventory(ctx: ComponentContext): InventoryValue {
  const list = suggestVariable(ctx.doc, ['list'], 'Itens', 'Itens', ctx.history);
  const def = list.create ? undefined : ctx.doc.project.variables.find((v) => v.name === list.name);
  const table = def?.itemTable ?? freeTableId(ctx.doc);
  const tdef = ctx.doc.project.tables.find((t) => t.id === table);
  return {
    list,
    table,
    items: itemsOfTable(tdef, ctx.doc.data[table]),
    slots: 8,
    columns: 4,
    mode: 'grid',
    tapShowsName: true,
    backpack: true,
    frame: COLORS.dark,
    ...(tdef && ctx.doc.data[table] === undefined ? { loading: true } : {}),
  };
}

/** A lista e a tabela relidas das partes (grade ou lugar fixo). */
function listAndTable(doc: EditorDoc, root: ReadonlyObject): { list: string; table: string } | null {
  for (const p of readParts(root).values()) {
    const o = plain(p);
    if (o?.kind === 'image') {
      const s = parseSlotExpr(o.imageExpr);
      if (s) return { list: s.list, table: s.table };
      const h = parseHasExpr(o.visibleWhen);
      if (h) {
        const v = doc.project.variables.find((x) => x.name === h.list);
        return { list: h.list, table: v?.itemTable ?? '' };
      }
    }
  }
  return null;
}

/** O botão da mochila no HUD do capítulo do slide (o deste componente), ou `null`. */
export function backpackButtonOf(doc: EditorDoc, slide: SlideId): ReadonlyObject | null {
  for (const c of doc.project.chapters) {
    if (!c.sections.some((s) => s.slides.includes(slide))) continue;
    const hud = c.hud ? rawSlide(doc, c.hud.slide) : null;
    for (const o of (hud?.objects ?? []) as readonly SceneObject[]) {
      if (o.component?.type !== INVENTORY_TYPE || o.component.part !== 'hud-button') continue;
      const call = o.on?.click?.find((a) => a.do === 'call');
      if (call && call.do === 'call' && call.slide === slide) return o as unknown as ReadonlyObject;
    }
  }
  return null;
}

export function readInventory(ctx: ComponentContext, root: ReadonlyObject): InventoryValue {
  const lt = listAndTable(ctx.doc, root);
  const list = lt?.list ?? '';
  const table = lt?.table || ctx.doc.project.variables.find((v) => v.name === list)?.itemTable || '';
  const tdef = ctx.doc.project.tables.find((t) => t.id === table);
  const data = table ? ctx.doc.data[table] : undefined;
  const parts = readParts(root);
  return {
    list: { name: list, create: false },
    table,
    items: itemsOfTable(tdef, data),
    slots: paramOf(root, 'slots', 8),
    columns: paramOf(root, 'columns', 4),
    mode: paramOf(root, 'mode', 'grid') === 'fixed' ? 'fixed' : 'grid',
    tapShowsName: [...parts.values()].some((p) => !!plain(p)?.on?.click?.some((a) => a.do === 'message')),
    backpack: backpackButtonOf(ctx.doc, ctx.slide) !== null,
    frame: fillColorOf(parts.get('slot-1')) ?? COLORS.dark,
    ...(tdef && data === undefined ? { loading: true } : {}),
  };
}

export function inventoryProblem(ctx: ComponentContext, v: InventoryValue): string | null {
  if (v.loading) return 'Carregando os itens…';
  const vp = variableChoiceProblem(ctx.doc, v.list);
  if (vp) return vp;
  if (!v.list.create) {
    const def = ctx.doc.project.variables.find((x) => x.name === v.list.name);
    if (def && def.type !== 'list') return `A variável "${v.list.name}" não é uma lista.`;
  }
  if (!v.items.length) return 'Crie pelo menos um item (+ Item).';
  const names = v.items.map((i) => i.name.trim());
  if (names.some((n) => !n)) return 'Todo item precisa de um nome.';
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) return `Item repetido: ${dup}.`;
  // cada item com a imagem dele: sem ela a casa mostraria a imagem de OUTRO item (achado do verificador da L08)
  const noImage = v.items.find((i) => !i.image);
  if (noImage) return `Escolha a imagem de "${noImage.name.trim()}" (Imagem…).`;
  if (v.mode === 'grid' && (!Number.isInteger(v.slots) || v.slots < 1 || v.slots > 40)) return 'Casas: de 1 a 40.';
  if (!Number.isInteger(v.columns) || v.columns < 1 || v.columns > 10) return 'Colunas: de 1 a 10.';
  if (!ctx.doc.project.tables.some((t) => t.id === v.table)) {
    const tp = tableIdProblem(ctx.doc.project, v.table);
    if (tp) return `Tabela de itens: ${tp}`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// generate
// ---------------------------------------------------------------------------------------------

/**
 * O slide DEPOIS do qual o slide novo de um componente (Mochila, Loja, Deck) entra: o ativo — ou, com o HUD no palco
 * (Editar HUD), o último slide da história do capítulo (o slide novo não pode cair na seção oculta do HUD).
 */
export function slideAfterForNew(doc: EditorDoc, slide: SlideId): SlideId {
  for (const c of doc.project.chapters) {
    if (!c.sections.some((s) => s.slides.includes(slide))) continue;
    if (c.hud?.slide !== slide) return slide;
    const story = c.sections.filter((s) => !s.slides.includes(slide)).flatMap((s) => s.slides);
    return story[story.length - 1] ?? slide;
  }
  return slide;
}

/** Caixa (pt) de um objeto de topo do HUD. */
interface Box4 {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Até quantos slides do capítulo a escolha do canto da Mochila olha (projetos grandes: o começo basta). */
const BACKPACK_SLIDES_MAX = 400;

/**
 * Os slides do capítulo (fora o do HUD e os ocultos — a própria Mochila, modelos) e as caixas do CONTEÚDO de cada um
 * (títulos, botões, sprites; o que cobre quase o palco inteiro é fundo e não conta).
 */
function chapterContent(ctx: ComponentContext): Box4[][] {
  const out: Box4[][] = [];
  const stageArea = ctx.stage.w * ctx.stage.h;
  for (const c of ctx.doc.project.chapters) {
    if (!c.sections.some((s) => s.slides.includes(ctx.slide))) continue;
    for (const s of c.sections) {
      for (const id of s.slides) {
        if (out.length >= BACKPACK_SLIDES_MAX) return out;
        if (id === c.hud?.slide) continue;
        const v = id in ctx.doc.slides ? viewSlide(ctx.doc, id) : null;
        if (!v || v.hidden) continue;
        const boxes: Box4[] = [];
        for (const o of v.objects as readonly SceneObject[]) {
          if (o.hidden) continue;
          const b = { x: o.x, y: o.y, w: Math.abs(o.w), h: Math.abs(o.h) };
          if (b.w * b.h >= stageArea * 0.4) continue; // fundo/moldura
          boxes.push(b);
        }
        out.push(boxes);
      }
    }
  }
  return out;
}

/**
 * Onde o botão Mochila entra no HUD: um canto LIVRE dos objetos do HUD (canto de cima à direita, de cima à esquerda,
 * de baixo à esquerda, de baixo à direita, depois embaixo dos de cima) — o HUD já pode ter o placar e a barra nos cantos
 * de cima (o botão por cima do contador o esconderia). O próprio botão de um Inventário não conta. W17 (AMIGO-05): dos
 * cantos livres do HUD, o que cobre CONTEÚDO de menos slides do capítulo (o botão ficava em cima do título de todos os
 * slides); `covers` = em quantos slides ele ainda fica por cima de algo.
 */
export function backpackPlace(ctx: ComponentContext): { box: Box4; covers: number } {
  const w = MIN_TARGET_PT + 80;
  const h = MIN_TARGET_PT;
  const W = ctx.stage.w;
  const H = ctx.stage.h;
  const taken: Box4[] = [];
  for (const c of ctx.doc.project.chapters) {
    if (!c.hud || !c.sections.some((s) => s.slides.includes(ctx.slide))) continue;
    const hud = rawSlide(ctx.doc, c.hud.slide);
    for (const o of (hud?.objects ?? []) as readonly SceneObject[])
      if (!(o.component?.type === INVENTORY_TYPE && o.component.part === 'hud-button'))
        taken.push({ x: o.x, y: o.y, w: Math.abs(o.w), h: Math.abs(o.h) });
  }
  const apart = (b: Box4, t: Box4): boolean =>
    b.x + b.w <= t.x || t.x + t.w <= b.x || b.y + b.h <= t.y || t.y + t.h <= b.y;
  const free = (b: Box4): boolean => taken.every((t) => apart(b, t));
  const spots: Box4[] = [
    { x: W - w - 16, y: 12, w, h },
    { x: 16, y: 12, w, h },
    { x: 16, y: H - h - 12, w, h },
    { x: W - w - 16, y: H - h - 12, w, h },
    { x: W - w - 16, y: 12 + h + 12, w, h },
    { x: 16, y: 12 + h + 12, w, h },
  ];
  const open = spots.filter(free);
  if (!open.length) return { box: spots[0] as Box4, covers: 0 };
  const content = chapterContent(ctx);
  const covers = (b: Box4): number => content.filter((boxes) => boxes.some((t) => !apart(b, t))).length;
  let best = open[0] as Box4;
  let bestN = covers(best);
  for (const b of open.slice(1)) {
    if (bestN === 0) break;
    const n = covers(b);
    if (n < bestN) {
      best = b;
      bestN = n;
    }
  }
  return { box: best, covers: bestN };
}

/** A caixa do botão Mochila (`backpackPlace`). */
export function backpackBox(ctx: ComponentContext): Box4 {
  return backpackPlace(ctx).box;
}

export function generateInventory(
  ctx: ComponentContext,
  v: InventoryValue,
  prev: ReadonlyObject | null,
): StateComponentOutput {
  const T = INVENTORY_TYPE;
  const V = INVENTORY_VERSION;
  const items = withKeys(v.items);
  const list = v.list.name.trim();
  const table = v.table;
  const base = (items.find((i) => i.image)?.image ?? '') as AssetId;
  // os campos da tabela (os DELA, se já existe — adotada de Dados; senão nome/imagem)
  const fields = itemFieldsOf(
    ctx.doc.project.tables.find((t) => t.id === table),
    ctx.doc.data[table],
  );
  const parts = readParts(prev);
  const n = v.mode === 'grid' ? v.slots : items.length;
  const cols = Math.max(1, Math.min(v.columns, n));
  const cell = SLOT_PT + GAP_PT;
  const children: SceneObject[] = [];
  const tapName = (index: number): Action[] =>
    v.tapShowsName
      ? [{ do: 'message', text: `{${itemFieldExpr(table, list, index, fields.name)}}`, style: 'toast' } as Action]
      : [];
  for (let k = 0; k < n; k++) {
    const x = (k % cols) * cell;
    const y = Math.floor(k / cols) * (cell + NAME_H);
    const frame: ShapeObject = {
      id: partRef(`slot-${k + 1}`),
      name: `Casa ${k + 1}`,
      kind: 'shape',
      x,
      y,
      w: SLOT_PT,
      h: SLOT_PT,
      geometry: { preset: 'roundRect', adjust: { adj: 12000 } },
      fill: { type: 'solid', color: `${v.frame}99` as Color },
      line: { width: 1.5, fill: { type: 'solid', color: '#FFFFFF' } },
      component: partMark(T, V, `slot-${k + 1}`),
    } as ShapeObject;
    children.push(frame);
    if (v.mode === 'grid') {
      const click = tapName(k);
      const img: ImageObject = {
        id: partRef(`item-${k + 1}`),
        name: `Item ${k + 1}`,
        kind: 'image',
        x: x + 8,
        y: y + 8,
        w: SLOT_PT - 16,
        h: SLOT_PT - 16,
        image: { asset: base },
        imageExpr: itemFieldExpr(table, list, k, fields.image),
        visibleWhen: slotFilledExpr(list, k),
        component: partMark(T, V, `item-${k + 1}`),
        ...(click.length ? { on: { click }, ui: true } : {}),
      };
      const label: ControlObject = {
        id: partRef(`name-${k + 1}`),
        name: `Nome do item ${k + 1}`,
        kind: 'control',
        x,
        y: y + SLOT_PT + 2,
        w: SLOT_PT,
        h: NAME_H - 2,
        control: {
          type: 'label',
          text: `{${itemFieldExpr(table, list, k, fields.name)}}`,
          style: { ...textStyle('#FFFFFF', NAME_PT, true), font: COMPONENT_FONT },
        },
        visibleWhen: slotFilledExpr(list, k),
        component: partMark(T, V, `name-${k + 1}`),
      } as ControlObject;
      const old = plain(parts.get(`name-${k + 1}`));
      if (old?.kind === 'control' && old.control.type === 'label' && old.control.style)
        (label.control as { style?: unknown }).style = old.control.style;
      children.push(img, label);
    } else {
      const it = items[k] as (typeof items)[number];
      const click = v.tapShowsName ? [{ do: 'message', text: it.name, style: 'toast' } as Action] : [];
      const img: ImageObject = {
        id: partRef(`fixed-${it.key}`),
        name: it.name,
        kind: 'image',
        x: x + 8,
        y: y + 8,
        w: SLOT_PT - 16,
        h: SLOT_PT - 16,
        image: { asset: (it.image ?? base) as AssetId },
        visibleWhen: hasItemExpr(list, it.key),
        component: partMark(T, V, `fixed-${it.key}`),
        ...(click.length ? { on: { click }, ui: true } : {}),
      };
      children.push(img);
    }
  }
  const isNew = !prev;
  const backpackSlide = isNew ? NEW_SLIDE_REF : ctx.slide;
  if (v.backpack) {
    const gridW = cols * cell - GAP_PT;
    children.push(
      button({
        part: 'back',
        type: T,
        version: V,
        name: 'Voltar',
        box: { x: Math.max(0, gridW - 140), y: -(MIN_TARGET_PT + 16), w: 140, h: MIN_TARGET_PT },
        text: 'Voltar',
        fill: COLORS.button,
        textColor: COLORS.buttonText,
        click: [{ do: 'return' }],
        prev: parts.get('back') ?? null,
      }),
    );
  }
  const gridW = cols * cell - GAP_PT;
  const gridH = Math.ceil(n / cols) * (cell + NAME_H);
  const top = Math.max(MIN_TARGET_PT + 40, Math.round((ctx.stage.h - gridH) / 2));
  const fit: string[] = [];
  // W19 (correção final do autor-08): o que a etiqueta de 2 linhas não comporta — a barra diz (o Verificar não mede)
  if (v.mode === 'grid') {
    const long = items.filter((i) => !itemNameFits(i.name)).map((i) => `"${i.name.trim()}"`);
    if (long.length)
      fit.push(
        `${long.length === 1 ? `O nome ${long[0]} não cabe` : `Os nomes ${long.join(', ')} não cabem`} embaixo da casa (2 linhas): no jogo, passa para o lado ou por cima da fileira de baixo. Use um nome mais curto.`,
      );
    if (top + gridH - GAP_PT > ctx.stage.h)
      fit.push(
        `A grade (${n} casas em ${cols} colunas) passa da altura do slide: os nomes da última fileira podem ficar de fora. Escolha mais colunas ou menos casas.`,
      );
  }
  const variables: VariableDef[] = v.list.create
    ? [
        {
          name: list,
          type: 'list',
          initial: [],
          scope: 'series',
          itemTable: table,
          ...(v.mode === 'grid' ? { max: v.slots } : {}),
          description: 'Itens do Inventário.',
        },
      ]
    : [];
  const place = v.backpack ? backpackPlace(ctx) : null;
  const warnings: string[] = [];
  // nenhum canto livre de conteúdo: o botão fica no que cobre menos, e a barra diz onde mexer
  if (isNew && v.backpack && place && place.covers > 0)
    warnings.push(
      `O botão Mochila do HUD fica por cima de objetos em ${place.covers === 1 ? '1 slide' : `${place.covers} slides`} do capítulo (não há canto livre): arraste-o em Jogo › HUD do Capítulo.`,
    );
  warnings.push(...fit);
  const hudButton = v.backpack
    ? {
        chapterOf: ctx.slide,
        object: button({
          part: 'hud-button',
          type: T,
          version: V,
          name: 'Mochila',
          box: (place as { box: Box4 }).box,
          text: 'Mochila',
          fill: COLORS.dark,
          textColor: COLORS.light,
          size: 20,
          click: [{ do: 'call', slide: backpackSlide }],
        }) as SceneObject,
      }
    : null;
  return {
    root: rootGroup({
      name: 'Inventário',
      mark: rootMark(T, V, { slots: v.slots, columns: v.columns, mode: v.mode }),
      at: {
        x: Math.round((ctx.stage.w - gridW) / 2),
        y: top,
      },
      prev,
      children,
    }),
    ...(isNew && v.backpack
      ? {
          newSlide: {
            after: slideAfterForNew(ctx.doc, ctx.slide),
            name: 'Mochila',
            hidden: true,
            background: { type: 'solid', color: '#26262E' },
          },
        }
      : {}),
    state: {
      tables: [
        {
          id: table,
          columns: itemColumns(fields),
          value: itemTableValue(items, fields),
          fields: [fields.name, fields.image],
          description: 'Itens do Inventário (criados no formulário do Inventário).',
        },
      ],
      ...(variables.length ? { variables } : {}),
      // W19 (autor-01): a lista que já existia sem "Itens de" passa a ter a tabela deste Inventário
      ...(!v.list.create && list ? { listTable: { name: list, table } } : {}),
      // a grade tem N casas: a capacidade da lista acompanha (8 → 4 não deixa itens invisíveis; 8 → 12 enche)
      ...(v.mode === 'grid' && list ? { listMax: { name: list, table, max: v.slots } } : {}),
      ...(v.backpack && isNew ? { slideHud: 'hide' as const } : {}),
      hudButton,
    },
    ...(warnings.length ? { warnings } : {}),
  };
}

/** A tabela/variável/itens do componente relidos de um slide (testes). */
export function inventoryKeys(v: InventoryValue): string[] {
  return withKeys(v.items).map((i) => i.key);
}
