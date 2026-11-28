/**
 * LOJA de cartas (PauseCore `AbrirLoja`/`ComprarCarta`, `MundoCore.DarCarta`). Dono: G1. Chaves com o
 * mesmo nome do perfil (`subteste.json`: `table`, `money`). A loja roda como MODO do módulo `deck` na
 * pausa (um módulo só na sobreposição — `deck/config.ts` repassa estas chaves) ou sozinha (`shop`).
 */
export type ShopConfig = {
  /** Tabela da loja (`[{ name, price }]`). */
  table: string;
  /** Variável do dinheiro (série). */
  money: string;
  /** Variável com o deck e o máximo. */
  list: string;
  max: number;
  /** Tabela de cartas (imagem, tipo, descrição) e de ícones de tipo. */
  cardTable: string;
  typeTable: string;
  /** Comprar carta repetida cobra mesmo assim (o VBA fazia de propósito, com a piada). */
  chargeDuplicate: boolean;
  /** HUD de dinheiro (`Dinheiros`): `{n}` = valor (o VBA: `Stats("Dinheiro") & " C"`). */
  moneyFormat: string;
  /**
   * Alvo mínimo dos toques do módulo (⏴ `SairLoja` de 42 pt), em px CSS na tela de REFERÊNCIA `refScreen` (o
   * celular em paisagem): 44 px a 800×360 = 66 pt do palco de 960×540. Mesma regra da ampliação do player
   * (`minTouchPx`): menor cresce até o mínimo, o mais próximo vence (`battle/touch.ts`).
   */
  minTouchPx: number;
  refScreen: { w: number; h: number };
  /** Animação do `Aviso` (timeline da pausa): cai do topo em `inS`, sobe em `outS` a partir de `holdS`. */
  noticeAnim: { inS: number; holdS: number; outS: number };
  /** Objetos pelo nome: `Compra1..N`, o preço dentro de cada um (`Valor`), voltar, escurecidos, aviso, HUD. */
  names: { item: string; price: string; back: string; dim: string; shade: string; notice: string; money: string };
  /** Avisos (textos neutros; o perfil pode trocar pelos do original). `{card}` = nome da carta. */
  messages: { noMoney: string; deckFull: string; duplicate: string; duplicateCharged: string; bought: string };
};

export const SHOP_DEFAULTS: ShopConfig = {
  table: 'loja',
  money: 'Dinheiro',
  list: 'cards',
  max: 7,
  cardTable: 'cartas',
  typeTable: 'tipos',
  chargeDuplicate: true,
  moneyFormat: '{n} C',
  noticeAnim: { inS: 0.25, holdS: 1.5, outS: 0.25 },
  minTouchPx: 44,
  refScreen: { w: 800, h: 360 },
  names: {
    item: 'Compra',
    price: 'Valor',
    back: 'SairLoja',
    dim: 'Opaco',
    shade: 'OpacoLoja',
    notice: 'Aviso',
    money: 'Dinheiros',
  },
  messages: {
    noMoney: 'Dinheiro insuficiente',
    deckFull: 'Seu deck está cheio',
    duplicate: 'Você já tem essa carta',
    duplicateCharged: 'Você já tem essa carta (e pagou mesmo assim)',
    bought: '{card} entrou no deck',
  },
};
