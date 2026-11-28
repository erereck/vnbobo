/**
 * **Deck de cartas** (dono: L08 — PLANO_F6 L08; F6_DESENHO §D6). PURO (sem DOM nem React).
 *
 * Gera o que a engine JÁ tem: o minigame `builtin:deck` declarado no projeto (`ModuleDecl` + config — as chaves do
 * `shop/schema.ts`), a tabela das cartas (nome, imagem, descrição — a "tabela de cartas" do módulo) e um slide NOVO
 * "Deck" com os objetos pelos NOMES que o módulo procura: as miniaturas `Carta1..N` (com `Imagem`), o botão
 * **Gerenciar Cartas** (pelo texto), as cartas completas `Carta1b..Nb` (com `Imagem`/`Nome`/`Desc`), o escurecido
 * `Opaco`, o `Sair` do gerenciar, o `Painel` "apagar?" com **Sim** e **Cancelar**, o `Aviso` e o `Dinheiros` — mais o
 * botão **Fechar** (um Link comum: sai do slide). O módulo mostra as cartas da lista; "Gerenciar" deixa apagar uma
 * (até o mínimo).
 *
 * Relido ao reabrir: o minigame do slide → a config → a tabela (lida sob demanda) e as variáveis; `params` vazio.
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
import { freeModuleId, namedOrNew } from '../shop/model.ts';
import { CARD_PARTS, configPath, DECK_BUTTONS, DECK_FORM, DECK_NAMES, setConfigPath } from '../shop/schema.ts';

export const DECK_TYPE = 'deck';
export const DECK_VERSION = 1;

export interface DeckCard {
  name: string;
  image: AssetId | null;
  desc: string;
}

export interface DeckValue {
  moduleId: string;
  cardTable: string;
  cards: DeckCard[];
  /** A lista das cartas do jogador. */
  list: VariableChoice;
  /** Começar com estas cartas (variável NOVA): as N primeiras. */
  startCards: number;
  max: number;
  minDeck: number;
  money: VariableChoice;
  moneyFormat: string;
  /** Ao fechar o deck. */
  onExit: Destination;
  loading?: boolean;
}

export function createDeck(ctx: ComponentContext): DeckValue {
  const moduleId = freeModuleId(ctx.doc, 'deck');
  return {
    moduleId,
    cardTable: freeTableId(ctx.doc, 'cartas'),
    cards: [],
    list: namedOrNew(ctx.doc, 'Cartas'),
    startCards: 3,
    max: 7,
    minDeck: 1,
    money: namedOrNew(ctx.doc, 'Dinheiro'),
    moneyFormat: '{n} moedas',
    onExit: { kind: 'link', target: { kind: 'lastViewed' } },
  };
}

/** As cartas de uma tabela lida (`null` = ainda não lida). */
export function cardsOf(doc: EditorDoc, table: string): DeckCard[] | null {
  const def = doc.project.tables.find((t) => t.id === table);
  const data = doc.data[table];
  if (!def || data === undefined) return null;
  try {
    return tableRows(def, data).map(({ key, row }) => {
      const img = (row as Record<string, JsonValue>)['image'];
      const desc = (row as Record<string, JsonValue>)['Desc'];
      return {
        name: key,
        image: typeof img === 'string' && /^[0-9a-f]{16}$/.test(img) ? (img as AssetId) : null,
        desc: typeof desc === 'string' ? desc : '',
      };
    });
  } catch {
    return [];
  }
}

function deckDeclOf(doc: EditorDoc, slide: Slide | null): ModuleDecl | null {
  const id = slide?.module?.module;
  return (doc.project.modules ?? []).find((m) => m.id === id && m.entry === DECK_FORM.entry) ?? null;
}

export function readDeck(ctx: ComponentContext, _root: ReadonlyObject): DeckValue {
  const slide = rawSlide(ctx.doc, ctx.slide) as Slide | null;
  const decl = deckDeclOf(ctx.doc, slide);
  const c = (decl?.config ?? {}) as JsonObject;
  const str = (path: string[], d: string): string => {
    const v = configPath(c, path);
    return typeof v === 'string' ? v : d;
  };
  const num = (path: string[], d: number): number => {
    const v = configPath(c, path);
    return typeof v === 'number' ? v : d;
  };
  const cardTable = str(['cardTable'], 'cartas');
  const cards = cardsOf(ctx.doc, cardTable);
  return {
    moduleId: decl?.id ?? 'deck',
    cardTable,
    cards: cards ?? [],
    list: { name: str(['list'], 'cards'), create: false },
    startCards: 0,
    max: num(['max'], 7),
    minDeck: num(['minDeck'], 1),
    money: { name: str(['money'], 'Dinheiro'), create: false },
    moneyFormat: str(['moneyFormat'], '{n} C'),
    onExit: destinationOf(
      ((slide?.objects ?? []) as readonly SceneObject[])
        .flatMap((o) => (o.kind === 'group' ? o.children : [o]))
        .find((o) => o.component?.type === DECK_TYPE && o.component.part === 'exit')?.on?.click,
    ),
    ...(cards === null && ctx.doc.project.tables.some((t) => t.id === cardTable) ? { loading: true } : {}),
  };
}

export function deckProblem(ctx: ComponentContext, v: DeckValue): string | null {
  if (v.loading) return 'Carregando as cartas…';
  const lp = variableChoiceProblem(ctx.doc, v.list);
  if (lp) return `Cartas do jogador: ${lp}`;
  const mp = variableChoiceProblem(ctx.doc, v.money);
  if (mp) return `Dinheiro: ${mp}`;
  if (!v.cards.length) return 'Crie pelo menos uma carta (+ Carta).';
  const names = v.cards.map((c) => c.name.trim());
  if (names.some((n) => !n)) return 'Toda carta precisa de um nome.';
  const dup = names.find((n, i) => names.indexOf(n) !== i);
  if (dup) return `Carta repetida: ${dup}.`;
  if (v.cards.some((c) => !c.image)) return 'Escolha a imagem de cada carta (Imagem…).';
  if (!Number.isInteger(v.max) || v.max < 1 || v.max > 10) return 'Máximo: de 1 a 10 cartas.';
  if (!Number.isInteger(v.minDeck) || v.minDeck < 0 || v.minDeck > v.max) return 'Mínimo: de 0 até o máximo.';
  return null;
}

export function deckConfig(v: DeckValue): JsonObject {
  const values: Record<string, unknown> = {
    max: v.max,
    list: v.list.name,
    cardTable: v.cardTable,
    typeTable: v.cardTable,
    money: v.money.name,
    moneyFormat: v.moneyFormat,
    minDeck: v.minDeck,
    shopTable: v.cardTable,
    chargeDuplicate: false,
    'messages.minDeck': 'O deck precisa de pelo menos {n} carta(s)',
    'messages.deleted': '{card} saiu do deck',
    'messages.noMoney': 'Dinheiro insuficiente',
    'messages.deckFull': 'Seu deck está cheio',
    'messages.bought': '{card} entrou no deck',
  };
  let c: Record<string, unknown> = {};
  for (const k of DECK_FORM.keys) c = setConfigPath(c, k.path, values[k.path.join('.')]);
  return c as JsonObject;
}

function text(
  id: string,
  name: string,
  box: { x: number; y: number; w: number; h: number },
  t: string,
  size: number,
  color: Color,
): ShapeObject {
  return {
    id,
    name,
    kind: 'shape',
    ...box,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    text: textBody(t, textStyle(color, size, true)),
  };
}

/** Uma carta (grupo) com fundo, imagem e — na completa — nome e descrição. */
function card(
  part: string,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  c: DeckCard | undefined,
  full: boolean,
  hidden: boolean,
): SceneObject {
  const img: ImageObject = {
    id: subRef(part, CARD_PARTS.image),
    name: CARD_PARTS.image,
    kind: 'image',
    x: 6,
    y: 6,
    w: w - 12,
    h: full ? h * 0.6 : h - 12,
    image: { asset: (c?.image ?? '') as AssetId },
  };
  const children: SceneObject[] = [
    {
      id: subRef(part, 'Fundo'),
      name: 'Fundo',
      kind: 'shape',
      x: 0,
      y: 0,
      w,
      h,
      geometry: { preset: 'roundRect', adjust: { adj: 8000 } },
      fill: { type: 'solid', color: '#F2F2F2' },
    },
    img,
  ];
  if (full) {
    children.push(
      text(
        subRef(part, CARD_PARTS.name),
        CARD_PARTS.name,
        { x: 0, y: h * 0.62, w, h: 30 },
        c?.name ?? '',
        16,
        '#1F2A44',
      ),
      text(
        subRef(part, CARD_PARTS.desc),
        CARD_PARTS.desc,
        { x: 4, y: h * 0.62 + 30, w: w - 8, h: h * 0.38 - 34 },
        c?.desc ?? '',
        11,
        '#1F2A44',
      ),
    );
  }
  return {
    id: partRef(part),
    name,
    kind: 'group',
    x,
    y,
    w,
    h,
    component: partMark(DECK_TYPE, DECK_VERSION, part),
    ...(hidden ? { hidden: true } : {}),
    children,
  } as SceneObject;
}

/** Botão comum do painel (achado pelo TEXTO pelo módulo — sem marca de parte). */
function panelButton(id: string, name: string, x: number, label: string, fill: Color): ShapeObject {
  const b = button({
    part: name,
    type: DECK_TYPE,
    version: DECK_VERSION,
    name,
    box: { x, y: 90, w: 130, h: MIN_TARGET_PT },
    text: label,
    fill,
    textColor: COLORS.buttonText,
  });
  const { component: _c, ...rest } = b;
  void _c;
  return { ...rest, id };
}

export function generateDeck(ctx: ComponentContext, v: DeckValue, prev: ReadonlyObject | null): StateComponentOutput {
  const T = DECK_TYPE;
  const V = DECK_VERSION;
  const W = ctx.stage.w;
  const H = ctx.stage.h;
  const n = v.max;
  const tw = Math.min(110, Math.floor((W - 80 - (n - 1) * GAP_PT) / n));
  const th = Math.round(tw * 1.4);
  // casa sem carta: a imagem de uma carta qualquer (o módulo esconde a casa vazia; o formato pede uma imagem)
  const blank: DeckCard = { name: '', image: v.cards.find((c) => c.image)?.image ?? null, desc: '' };
  const children: SceneObject[] = [];
  const title = text(partRef('title'), 'Título do deck', { x: 40, y: 20, w: 400, h: 50 }, 'Seu deck', 32, '#FFFFFF');
  title.component = partMark(T, V, 'title');
  children.push(title);
  const money = text(
    partRef('money'),
    DECK_NAMES.money,
    { x: W - 300, y: 24, w: 260, h: 40 },
    v.moneyFormat.replaceAll('{n}', '0'),
    22,
    '#FFC000',
  );
  money.component = partMark(T, V, 'money');
  children.push(money);
  for (let k = 1; k <= n; k++)
    children.push(
      card(
        `thumb-${k}`,
        `${DECK_NAMES.thumb}${k}`,
        40 + (k - 1) * (tw + GAP_PT),
        100,
        tw,
        th,
        v.cards[k - 1] ?? blank,
        false,
        false,
      ),
    );
  children.push(
    button({
      part: 'manage',
      type: T,
      version: V,
      name: 'Gerenciar',
      box: { x: 40, y: 120 + th, w: 260, h: MIN_TARGET_PT },
      text: DECK_BUTTONS.manage,
      fill: COLORS.button,
      textColor: COLORS.buttonText,
    }),
  );
  const exitClick = destinationActions(v.onExit) as Action[];
  children.push(
    button({
      part: 'exit',
      type: T,
      version: V,
      name: 'Fechar deck',
      box: { x: W - 200, y: H - MIN_TARGET_PT - 20, w: 160, h: MIN_TARGET_PT },
      text: 'Fechar',
      fill: COLORS.dark,
      textColor: COLORS.light,
      click: exitClick,
    }),
  );
  const dim: ShapeObject = {
    id: partRef('dim'),
    name: DECK_NAMES.dim,
    kind: 'shape',
    x: 0,
    y: 0,
    w: W,
    h: H,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#000000B3' as Color },
    hidden: true,
    component: partMark(T, V, 'dim'),
  };
  children.push(dim);
  const fw = Math.min(170, Math.floor((W - 80 - (n - 1) * GAP_PT) / n));
  const fh = Math.round(fw * 1.45);
  for (let k = 1; k <= n; k++)
    children.push(
      card(
        `full-${k}`,
        `${DECK_NAMES.thumb}${k}${DECK_NAMES.fullSuffix}`,
        40 + (k - 1) * (fw + GAP_PT),
        110,
        fw,
        fh,
        v.cards[k - 1] ?? blank,
        true,
        true,
      ),
    );
  children.push(
    button({
      part: 'back',
      type: T,
      version: V,
      name: DECK_NAMES.back,
      box: { x: 40, y: 20, w: 140, h: MIN_TARGET_PT },
      text: 'Voltar',
      fill: COLORS.button,
      textColor: COLORS.buttonText,
      extra: { hidden: true },
    }),
  );
  const panel: SceneObject = {
    id: partRef('panel'),
    name: DECK_NAMES.panel,
    kind: 'group',
    x: (W - 320) / 2,
    y: (H - 170) / 2,
    w: 320,
    h: 170,
    hidden: true,
    component: partMark(T, V, 'panel'),
    children: [
      {
        id: subRef('panel', 'Fundo'),
        name: 'Fundo',
        kind: 'shape',
        x: 0,
        y: 0,
        w: 320,
        h: 170,
        geometry: { preset: 'roundRect' },
        fill: { type: 'solid', color: COLORS.dark },
      },
      text(
        subRef('panel', 'Pergunta'),
        'Pergunta',
        { x: 10, y: 10, w: 300, h: 60 },
        'Tirar esta carta do deck?',
        20,
        '#FFFFFF',
      ),
      panelButton(subRef('panel', 'Sim'), 'Sim', 20, DECK_BUTTONS.yes, COLORS.danger),
      panelButton(subRef('panel', 'Cancelar'), 'Cancelar', 170, DECK_BUTTONS.no, COLORS.button),
    ],
  } as SceneObject;
  children.push(panel);
  const notice = text(partRef('notice'), DECK_NAMES.notice, { x: 40, y: H - 70, w: W - 300, h: 44 }, '', 22, '#FFFFFF');
  notice.component = partMark(T, V, 'notice');
  children.push(notice);
  const isNew = !prev;
  const variables = [
    ...(v.list.create
      ? [
          {
            name: v.list.name,
            type: 'list' as const,
            initial: v.cards.slice(0, Math.max(0, Math.min(v.startCards, v.max))).map((c) => c.name),
            scope: 'series' as const,
            max: v.max,
            description: 'Cartas do jogador (Deck).',
          },
        ]
      : []),
    ...(v.money.create
      ? [
          {
            name: v.money.name,
            type: 'number' as const,
            initial: 0,
            scope: 'series' as const,
            description: 'Dinheiro (Deck).',
          },
        ]
      : []),
  ];
  return {
    root: rootGroup({ name: 'Deck', mark: rootMark(T, V), at: { x: 0, y: 0 }, prev, children }),
    ...(isNew
      ? {
          newSlide: {
            after: slideAfterForNew(ctx.doc, ctx.slide),
            name: 'Deck',
            hidden: true,
            background: { type: 'solid', color: '#26262E' },
          },
        }
      : {}),
    ...(variables.length ? { variables } : {}),
    state: {
      tables: [
        {
          id: v.cardTable,
          columns: [
            { name: 'Tipo', type: 'string' },
            { name: 'Poder', type: 'number' },
            { name: 'Desc', type: 'string' },
            { name: 'image', type: 'asset' },
          ],
          value: Object.fromEntries(
            v.cards.map((c) => [
              c.name,
              { Tipo: 'carta', Poder: 0, Desc: c.desc, ...(c.image ? { image: c.image } : {}) },
            ]),
          ),
          // numa linha que já existe só a descrição e a imagem são do formulário (Tipo/Poder e colunas de Dados ficam)
          fields: ['Desc', 'image'],
          description: 'Deck: as cartas (imagem e descrição).',
        },
      ],
      moduleDecl: { id: v.moduleId, entry: DECK_FORM.entry, title: 'Deck', config: deckConfig(v) },
      module: { module: v.moduleId },
      ...(isNew ? { slideHud: 'hide' as const } : {}),
    },
  };
}
