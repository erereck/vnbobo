/**
 * ESQUEMA dos formulários de **Loja** e **Deck de cartas** (dono: L08 — PLANO_F6 L08; F6_DESENHO §D6). PURO.
 *
 * Contorno do pedido `BuiltinModule.form` ao arquiteto dos minigames (ADIADO — PLANO_F6 §2, "Entrada da onda 2"): o
 * registro de `@vnbobo/modules` não exporta as configurações; este arquivo é uma CÓPIA das chaves que os formulários
 * escrevem e dos NOMES dos objetos que os módulos `shop`/`deck` procuram no slide (`names` das configs, mais os filhos
 * que `battle/cards.ts` `paintCard` pinta e os botões que o deck acha pelo TEXTO), conferida por teste contra
 * `SHOP_DEFAULTS`/`DECK_DEFAULTS` (`test/components-state.test.ts`, "o esquema de Loja/Deck confere com os padrões dos
 * minigames" — o molde de `data/module-vars.ts`). Mudou
 * um nome lá = o teste fica vermelho aqui.
 */

/** Uma chave de configuração que o formulário escreve (o resto fica no padrão do módulo). */
export interface ModuleFormKey {
  /** Caminho na config (`['messages', 'noMoney']`). */
  readonly path: readonly string[];
  readonly type: 'string' | 'number' | 'boolean';
  /** O que é (pt-BR). */
  readonly label: string;
}

/** Um objeto que o módulo procura pelo NOME. */
export interface ModuleFormObject {
  readonly name: string;
  /** O papel (pt-BR). */
  readonly role: string;
  /** `Compra1..N`, `Carta1..N`: o nome ganha o número. */
  readonly numbered?: boolean;
  /** O módulo não funciona sem ele (`requireObjects`/`ctx.obj`). */
  readonly required?: boolean;
  /** Filhos procurados DENTRO dele pelo nome (`findDeep`). */
  readonly children?: readonly string[];
}

export interface ModuleFormSchema {
  /** `builtin:<nome>`. */
  readonly entry: string;
  readonly keys: readonly ModuleFormKey[];
  readonly objects: readonly ModuleFormObject[];
  /** Botões achados pelo TEXTO da forma. */
  readonly buttons?: readonly { readonly path: readonly string[]; readonly text: string; readonly role: string }[];
}

/** Filhos de uma carta que `paintCard` pinta (`battle/cards.ts`). */
export const CARD_PARTS = { image: 'Imagem', name: 'Nome', desc: 'Desc', type: 'Tipo' } as const;

/** Nomes dos objetos da LOJA (`SHOP_DEFAULTS.names`). */
export const SHOP_NAMES = {
  item: 'Compra',
  price: 'Valor',
  back: 'SairLoja',
  dim: 'Opaco',
  shade: 'OpacoLoja',
  notice: 'Aviso',
  money: 'Dinheiros',
} as const;

/** Nomes dos objetos do DECK (`DECK_DEFAULTS.names`) e os textos dos botões (`DECK_DEFAULTS.buttons`). */
export const DECK_NAMES = {
  thumb: 'Carta',
  fullSuffix: 'b',
  dim: 'Opaco',
  back: 'Sair',
  panel: 'Painel',
  notice: 'Aviso',
  money: 'Dinheiros',
} as const;
export const DECK_BUTTONS = { manage: 'Gerenciar Cartas', shop: 'Loja de Cartas', yes: 'Sim', no: 'Cancelar' } as const;

/** O que o formulário da Loja escreve na config do `builtin:shop` e os objetos do slide. */
export const SHOP_FORM: ModuleFormSchema = {
  entry: 'builtin:shop',
  keys: [
    { path: ['table'], type: 'string', label: 'tabela da loja (nome e preço)' },
    { path: ['money'], type: 'string', label: 'variável do dinheiro' },
    { path: ['list'], type: 'string', label: 'lista das compras' },
    { path: ['max'], type: 'number', label: 'máximo de itens' },
    { path: ['cardTable'], type: 'string', label: 'tabela dos itens (imagem)' },
    { path: ['typeTable'], type: 'string', label: 'tabela dos ícones' },
    { path: ['chargeDuplicate'], type: 'boolean', label: 'cobra item repetido' },
    { path: ['moneyFormat'], type: 'string', label: 'texto do dinheiro' },
    { path: ['messages', 'noMoney'], type: 'string', label: 'aviso: dinheiro insuficiente' },
    { path: ['messages', 'deckFull'], type: 'string', label: 'aviso: cheio' },
    { path: ['messages', 'duplicate'], type: 'string', label: 'aviso: já tem' },
    { path: ['messages', 'duplicateCharged'], type: 'string', label: 'aviso: já tem (cobrado)' },
    { path: ['messages', 'bought'], type: 'string', label: 'aviso: comprou' },
  ],
  objects: [
    {
      name: SHOP_NAMES.item,
      role: 'item à venda',
      numbered: true,
      children: [CARD_PARTS.image, CARD_PARTS.name, SHOP_NAMES.price],
    },
    { name: SHOP_NAMES.back, role: 'sair da loja', required: true },
    { name: SHOP_NAMES.notice, role: 'aviso' },
    { name: SHOP_NAMES.money, role: 'dinheiro na tela' },
  ],
};

/** O que o formulário do Deck escreve na config do `builtin:deck` e os objetos do slide. */
export const DECK_FORM: ModuleFormSchema = {
  entry: 'builtin:deck',
  keys: [
    { path: ['max'], type: 'number', label: 'tamanho máximo do deck' },
    { path: ['list'], type: 'string', label: 'lista das cartas' },
    { path: ['cardTable'], type: 'string', label: 'tabela das cartas' },
    { path: ['typeTable'], type: 'string', label: 'tabela dos ícones de tipo' },
    { path: ['money'], type: 'string', label: 'variável do dinheiro' },
    { path: ['moneyFormat'], type: 'string', label: 'texto do dinheiro' },
    { path: ['minDeck'], type: 'number', label: 'menor deck' },
    { path: ['shopTable'], type: 'string', label: 'tabela da loja' },
    { path: ['chargeDuplicate'], type: 'boolean', label: 'cobra carta repetida' },
    { path: ['messages', 'minDeck'], type: 'string', label: 'aviso: deck mínimo' },
    { path: ['messages', 'deleted'], type: 'string', label: 'aviso: carta saiu' },
    { path: ['messages', 'noMoney'], type: 'string', label: 'aviso: dinheiro insuficiente' },
    { path: ['messages', 'deckFull'], type: 'string', label: 'aviso: deck cheio' },
    { path: ['messages', 'bought'], type: 'string', label: 'aviso: comprou' },
  ],
  objects: [
    {
      name: DECK_NAMES.thumb,
      role: 'miniatura da carta',
      numbered: true,
      required: true,
      children: [CARD_PARTS.image],
    },
    {
      name: `${DECK_NAMES.thumb}#${DECK_NAMES.fullSuffix}`,
      role: 'carta completa (gerenciar)',
      numbered: true,
      children: [CARD_PARTS.image, CARD_PARTS.name, CARD_PARTS.desc],
    },
    { name: DECK_NAMES.dim, role: 'escurecido do gerenciar' },
    { name: DECK_NAMES.back, role: 'voltar do gerenciar' },
    { name: DECK_NAMES.panel, role: 'painel "apagar?"' },
    { name: DECK_NAMES.notice, role: 'aviso' },
    { name: DECK_NAMES.money, role: 'dinheiro na tela' },
  ],
  buttons: [
    { path: ['buttons', 'manage'], text: DECK_BUTTONS.manage, role: 'abre o gerenciar' },
    { path: ['buttons', 'shop'], text: DECK_BUTTONS.shop, role: 'abre a loja' },
    { path: ['buttons', 'yes'], text: DECK_BUTTONS.yes, role: 'confirma apagar (no painel)' },
    { path: ['buttons', 'no'], text: DECK_BUTTONS.no, role: 'cancela apagar (no painel)' },
  ],
};

/** Escreve `value` no caminho de uma config (cópia). */
export function setConfigPath(
  config: Record<string, unknown>,
  path: readonly string[],
  value: unknown,
): Record<string, unknown> {
  const out = { ...config };
  const [k, ...rest] = path;
  if (k === undefined) return out;
  if (!rest.length) out[k] = value;
  else out[k] = setConfigPath((out[k] as Record<string, unknown> | undefined) ?? {}, rest, value);
  return out;
}

/** Lê o valor num caminho de config (`undefined` = falta). */
export function configPath(config: unknown, path: readonly string[]): unknown {
  let cur: unknown = config;
  for (const k of path) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}
