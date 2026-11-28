/**
 * **Loja** (dono: L08 — PLANO_F6 L08 (d); F6_DESENHO §D6). PURO (sem DOM nem React).
 *
 * Gera o que a engine JÁ tem: o minigame `builtin:shop` declarado no projeto (`ModuleDecl` com a config — as chaves do
 * `schema.ts`), as tabelas (a da loja: nome e preço; a dos itens: imagem — a "tabela de cartas" do módulo) e um slide
 * NOVO "Loja" com os objetos pelos NOMES que o módulo procura (`Compra1..N` com `Imagem`/`Nome`/`Valor` dentro,
 * `SairLoja`, `Aviso`, `Dinheiros`) e o `Slide.module` (Sair = Se vencer: volta para quem chamou). A regra da compra é
 * a do módulo: dinheiro ≥ preço e lista < máximo → compra; senão o aviso, e nada muda.
 *
 * Relido ao reabrir: o minigame do slide (`Slide.module`) → a config → as tabelas (lidas sob demanda) e as variáveis;
 * os textos dos avisos da config; `params` vazio.
 */
import type {
  Action,
  AssetId,
  Color,
  ImageObject,
  JsonObject,
  JsonValue,
  ModuleDecl,
  SceneObject,
  ShapeObject,
  Slide,
} from '@vnbobo/format';
import { tableRows } from '@vnbobo/format';
import { NEW_SLIDE_REF } from '../../doc/commands/components.ts';
import { subRef, type StateComponentOutput } from '../../doc/commands/hud.ts';
import type { EditorDoc } from '../../doc/model.ts';
import { rawSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import type { ComponentContext } from '../form/def.ts';
import {
  button,
  COLORS,
  destinationActions,
  destinationOf,
  GAP_PT,
  MIN_TARGET_PT,
  partMark,
  partRef,
  rootGroup,
  rootMark,
  textBody,
  textStyle,
  variableChoiceProblem,
  type Destination,
  type VariableChoice,
} from '../form/kit.ts';
import { freeTableId, slideAfterForNew } from '../inventory/model.ts';
import { CARD_PARTS, configPath, SHOP_FORM, SHOP_NAMES, setConfigPath } from './schema.ts';

export const SHOP_TYPE = 'shop';
export const SHOP_VERSION = 1;

export interface ShopItem {
  name: string;
  price: number;
  image: AssetId | null;
}

export interface ShopMessages {
  noMoney: string;
  full: string;
  duplicate: string;
  bought: string;
}

export interface ShopValue {
  /** ID do minigame no projeto (`loja`). */
  moduleId: string;
  /** Tabela da loja (nome e preço) e a dos itens (imagem). */
  table: string;
  itemTable: string;
  items: ShopItem[];
  money: VariableChoice;
  /** Dinheiro inicial de uma variável NOVA. */
  startMoney: number;
  /** A lista das compras. */
  list: VariableChoice;
  /** Máximo de itens na lista. */
  max: number;
  chargeDuplicate: boolean;
  /** `{n}` = o dinheiro (ex.: "{n} moedas"). */
  moneyFormat: string;
  messages: ShopMessages;
  /** Ao sair da loja. */
  onExit: Destination;
  /** As tabelas ainda não foram lidas (reabrindo). */
  loading?: boolean;
}

export const DEFAULT_MESSAGES: ShopMessages = {
  noMoney: 'Dinheiro insuficiente',
  full: 'Sua lista está cheia',
  duplicate: 'Você já tem esse item',
  bought: '{card} comprado!',
};

/**
 * A variável de NOME `name` (se existe) ou uma NOVA com esse nome — o dinheiro e a lista da loja não são "a 1ª
 * variável do tipo" (o Placar não é dinheiro; a mochila não é a lista das compras).
 */
export function namedOrNew(doc: EditorDoc, name: string): VariableChoice {
  return doc.project.variables.some((v) => v.name === name) ? { name, create: false } : { name, create: true };
}

/** ID livre de minigame (`loja`, `loja2`…). */
export function freeModuleId(doc: EditorDoc, base = 'loja'): string {
  const ids = new Set((doc.project.modules ?? []).map((m) => m.id));
  for (let n = 1; n < 1000; n++) {
    const id = n === 1 ? base : `${base}${n}`;
    if (!ids.has(id)) return id;
  }
  return `${base}_${Date.now()}`;
}

/** As linhas da tabela da loja + a imagem de cada item (da tabela dos itens). */
export function shopItemsOf(doc: EditorDoc, table: string, itemTable: string): ShopItem[] | null {
  const shop = doc.data[table];
  const items = doc.data[itemTable];
  if (shop === undefined || items === undefined) return null;
  const out: ShopItem[] = [];
  if (Array.isArray(shop))
    for (const row of shop) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      const r = row as Record<string, JsonValue>;
      if (typeof r['name'] !== 'string' || typeof r['price'] !== 'number') continue;
      const def = doc.project.tables.find((t) => t.id === itemTable);
      let image: AssetId | null = null;
      try {
        const hit = def ? tableRows(def, items).find((x) => x.key === r['name']) : undefined;
        const img = hit?.row['image'];
        if (typeof img === 'string' && /^[0-9a-f]{16}$/.test(img)) image = img as AssetId;
      } catch {
        image = null;
      }
      out.push({ name: r['name'], price: r['price'], image });
    }
  return out;
}

export function createShop(ctx: ComponentContext): ShopValue {
  const moduleId = freeModuleId(ctx.doc);
  const table = freeTableId(ctx.doc, moduleId);
  return {
    moduleId,
    table,
    itemTable: freeTableId(ctx.doc, `${moduleId}_itens`),
    items: [],
    money: namedOrNew(ctx.doc, 'Dinheiro'),
    startMoney: 10,
    list: namedOrNew(ctx.doc, 'Compras'),
    max: 10,
    chargeDuplicate: false,
    moneyFormat: '{n} moedas',
    messages: { ...DEFAULT_MESSAGES },
    onExit: { kind: 'link', target: { kind: 'lastViewed' } },
  };
}

/** A config do minigame do slide da raiz (ou `null`). */
function shopDeclOf(doc: EditorDoc, slide: Slide | null): ModuleDecl | null {
  const id = slide?.module?.module;
  return (doc.project.modules ?? []).find((m) => m.id === id && m.entry === SHOP_FORM.entry) ?? null;
}

export function readShop(ctx: ComponentContext, _root: ReadonlyObject): ShopValue {
  const slide = rawSlide(ctx.doc, ctx.slide) as Slide | null;
  const decl = shopDeclOf(ctx.doc, slide);
  const c = (decl?.config ?? {}) as JsonObject;
  const str = (path: string[], d: string): string => {
    const v = configPath(c, path);
    return typeof v === 'string' ? v : d;
  };
  const table = str(['table'], 'loja');
  const itemTable = str(['cardTable'], 'cartas');
  const items = shopItemsOf(ctx.doc, table, itemTable);
  const max = configPath(c, ['max']);
  return {
    moduleId: decl?.id ?? 'loja',
    table,
    itemTable,
    items: items ?? [],
    money: { name: str(['money'], 'Dinheiro'), create: false },
    startMoney: 10,
    list: { name: str(['list'], 'cards'), create: false },
    max: typeof max === 'number' ? max : 7,
    chargeDuplicate: configPath(c, ['chargeDuplicate']) === true,
    moneyFormat: str(['moneyFormat'], '{n} C'),
    messages: {
      noMoney: str(['messages', 'noMoney'], DEFAULT_MESSAGES.noMoney),
      full: str(['messages', 'deckFull'], DEFAULT_MESSAGES.full),
      duplicate: str(['messages', 'duplicate'], DEFAULT_MESSAGES.duplicate),
      bought: str(['messages', 'bought'], DEFAULT_MESSAGES.bought),
    },
    onExit: destinationOf(slide?.module?.onWin),
    ...(items === null &&
    (ctx.doc.project.tables.some((t) => t.id === table) || ctx.doc.project.tables.some((t) => t.id === itemTable))
      ? { loading: true }
      : {}),
  };
}

export function shopProblem(ctx: ComponentContext, v: ShopValue): string | null {
  if (v.loading) return 'Carregando os itens…';
  const mp = variableChoiceProblem(ctx.doc, v.money);
  if (mp) return `Dinheiro: ${mp}`;
  const lp = variableChoiceProblem(ctx.doc, v.list);
  if (lp) return `Compras: ${lp}`;
  if (!v.items.length) return 'Crie pelo menos um item à venda (+ Item).';
  const names = v.items.map((i) => i.name.trim());
  if (names.some((n) => !n)) return 'Todo item precisa de um nome.';
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) return `Item repetido: ${dup}.`;
  if (v.items.some((i) => !Number.isFinite(i.price) || i.price < 0)) return 'Preço: um número ≥ 0.';
  if (v.items.some((i) => !i.image)) return 'Escolha a imagem de cada item (Imagem…).';
  if (!Number.isInteger(v.max) || v.max < 1 || v.max > 99) return 'Máximo: um número inteiro de 1 a 99.';
  if (v.items.length > 8) return 'A loja mostra até 8 itens.';
  return null;
}

/** A config do `builtin:shop` (só as chaves do esquema). */
export function shopConfig(v: ShopValue): JsonObject {
  let c: Record<string, unknown> = {};
  const values: Record<string, unknown> = {
    table: v.table,
    money: v.money.name,
    list: v.list.name,
    max: v.max,
    cardTable: v.itemTable,
    typeTable: v.itemTable,
    chargeDuplicate: v.chargeDuplicate,
    moneyFormat: v.moneyFormat,
    'messages.noMoney': v.messages.noMoney,
    'messages.deckFull': v.messages.full,
    'messages.duplicate': v.messages.duplicate,
    'messages.duplicateCharged': v.messages.duplicate,
    'messages.bought': v.messages.bought,
  };
  for (const k of SHOP_FORM.keys) c = setConfigPath(c, k.path, values[k.path.join('.')]);
  return c as JsonObject;
}

/** Caixa de texto simples (forma sem fundo). */
function label(
  id: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  text: string,
  size: number,
  color: Color,
): ShapeObject {
  return {
    id,
    name,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    text: textBody(text, textStyle(color, size, true)),
  };
}

export function generateShop(ctx: ComponentContext, v: ShopValue, prev: ReadonlyObject | null): StateComponentOutput {
  const T = SHOP_TYPE;
  const V = SHOP_VERSION;
  const W = 190;
  const H = 230;
  const children: SceneObject[] = [];
  const cols = Math.min(4, Math.max(1, v.items.length));
  const title = label(
    partRef('title'),
    'Título da loja',
    0,
    0,
    cols * (W + GAP_PT) - GAP_PT,
    50,
    'Loja',
    32,
    '#FFFFFF',
  );
  title.component = partMark(T, V, 'title');
  children.push(title);
  const money = label(
    partRef('money'),
    SHOP_NAMES.money,
    0,
    52,
    260,
    36,
    v.moneyFormat.replaceAll('{n}', String(v.startMoney)),
    22,
    '#FFC000',
  );
  money.component = partMark(T, V, 'money');
  children.push(money);
  v.items.forEach((it, i) => {
    const part = `slot-${i + 1}`;
    const x = (i % cols) * (W + GAP_PT);
    const y = 100 + Math.floor(i / cols) * (H + GAP_PT);
    const img: ImageObject = {
      id: subRef(part, CARD_PARTS.image),
      name: CARD_PARTS.image,
      kind: 'image',
      x: 15,
      y: 10,
      w: W - 30,
      h: 130,
      image: { asset: (it.image ?? '') as AssetId },
    };
    const slot: SceneObject = {
      id: partRef(part),
      name: `${SHOP_NAMES.item}${i + 1}`,
      kind: 'group',
      x,
      y,
      w: W,
      h: H,
      component: partMark(T, V, part),
      children: [
        {
          id: subRef(part, 'Fundo'),
          name: 'Fundo',
          kind: 'shape',
          x: 0,
          y: 0,
          w: W,
          h: H,
          geometry: { preset: 'roundRect', adjust: { adj: 8000 } },
          fill: { type: 'solid', color: COLORS.dark },
        },
        img,
        label(subRef(part, CARD_PARTS.name), CARD_PARTS.name, 0, 142, W, 40, it.name, 18, '#FFFFFF'),
        label(subRef(part, SHOP_NAMES.price), SHOP_NAMES.price, 0, 184, W, 40, String(it.price), 20, '#FFC000'),
      ],
    } as SceneObject;
    children.push(slot);
  });
  const gridW = cols * (W + GAP_PT) - GAP_PT;
  children.push(
    button({
      part: 'back',
      type: T,
      version: V,
      name: SHOP_NAMES.back,
      box: { x: gridW - 160, y: 0, w: 160, h: MIN_TARGET_PT },
      text: 'Sair',
      fill: COLORS.button,
      textColor: COLORS.buttonText,
    }),
  );
  const notice = label(
    partRef('notice'),
    SHOP_NAMES.notice,
    0,
    100 + Math.ceil(v.items.length / cols) * (H + GAP_PT),
    gridW,
    44,
    '',
    22,
    '#FFFFFF',
  );
  notice.component = partMark(T, V, 'notice');
  children.push(notice);
  const isNew = !prev;
  const variables = [
    ...(v.money.create
      ? [
          {
            name: v.money.name,
            type: 'number' as const,
            initial: v.startMoney,
            scope: 'series' as const,
            description: 'Dinheiro (Loja).',
          },
        ]
      : []),
    ...(v.list.create
      ? [
          {
            name: v.list.name,
            type: 'list' as const,
            initial: [],
            scope: 'series' as const,
            max: v.max,
            description: 'Compras da Loja.',
          },
        ]
      : []),
  ];
  const onWin = destinationActions(v.onExit) as Action[];
  return {
    root: rootGroup({
      name: 'Loja',
      mark: rootMark(T, V),
      at: { x: Math.round((ctx.stage.w - gridW) / 2), y: 20 },
      prev,
      children,
    }),
    ...(isNew
      ? {
          newSlide: {
            after: slideAfterForNew(ctx.doc, ctx.slide),
            name: 'Loja',
            hidden: true,
            background: { type: 'solid', color: '#26262E' },
          },
        }
      : {}),
    ...(variables.length ? { variables } : {}),
    state: {
      tables: [
        {
          id: v.table,
          shape: 'list',
          key: 'name',
          value: v.items.map((i) => ({ name: i.name, price: i.price })),
          description: 'Loja: nome e preço de cada item.',
        },
        {
          id: v.itemTable,
          columns: [
            { name: 'Tipo', type: 'string' },
            { name: 'Poder', type: 'number' },
            { name: 'Desc', type: 'string' },
            { name: 'image', type: 'asset' },
          ],
          value: Object.fromEntries(
            v.items.map((i) => [i.name, { Tipo: 'item', Poder: 0, Desc: '', ...(i.image ? { image: i.image } : {}) }]),
          ),
          // numa linha que já existe só a imagem é do formulário (Tipo/Poder/Desc e colunas feitas em Dados ficam)
          fields: ['image'],
          description: 'Loja: a imagem de cada item.',
        },
      ],
      moduleDecl: { id: v.moduleId, entry: SHOP_FORM.entry, title: 'Loja', config: shopConfig(v) },
      module: { module: v.moduleId, ...(onWin.length ? { onWin } : {}) },
      slideHud: isNew ? 'hide' : undefined,
    },
  } as StateComponentOutput;
}

export { NEW_SLIDE_REF };
