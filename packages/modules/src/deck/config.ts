/**
 * Deck do jogador na PAUSA (PauseCore/`Slide4.cls`: miniaturas, "Gerenciar Cartas", apagar carta) com a
 * LOJA como modo (`shop/`). Dono: G1. Chaves com o mesmo nome do perfil (`subteste.json`: `max`, `list`);
 * as da loja têm o prefixo `shop` (o perfil declara a loja em `shop`, mas a sobreposição roda só o
 * módulo `deck` — decisão na seção G1 do CONTRACT).
 */
export type DeckConfig = {
  /** Tamanho máximo do deck. */
  max: number;
  /** Variável com o deck (lista de nomes; série). */
  list: string;
  /** Tabela de cartas (imagem, tipo, descrição) e de ícones de tipo. */
  cardTable: string;
  typeTable: string;
  /** Variável do dinheiro (HUD da pausa). */
  money: string;
  /** HUD de dinheiro (`Dinheiros`): `{n}` = valor. */
  moneyFormat: string;
  /**
   * Menor deck que "apagar" deixa (o original deixava zerar e a batalha seguinte ficava sem mão — decisão
   * padrão: não deixar; PLANO_F2 §4, pergunta 1).
   */
  minDeck: number;
  /** Loja (modo do deck): tabela, cobra a repetida. */
  shopTable: string;
  chargeDuplicate: boolean;
  /**
   * Alvo mínimo dos toques do módulo (botões da pausa de 32 pt, ⏴, "Sim"/"Cancelar"), em px CSS na tela de
   * REFERÊNCIA `refScreen` (o celular em paisagem): 44 px a 800×360 = 66 pt do palco de 960×540. Mesma regra
   * da ampliação do player (`minTouchPx`): menor cresce até o mínimo, o mais próximo vence (`battle/touch.ts`).
   */
  minTouchPx: number;
  refScreen: { w: number; h: number };
  /** Animação do `Aviso` (timeline da pausa): cai do topo em `inS`, sobe em `outS` a partir de `holdS`. */
  noticeAnim: { inS: number; holdS: number; outS: number };
  /**
   * Objetos pelo nome: miniaturas `Carta1..N`, cartas completas `Carta1b..Nb` (`fullSuffix`), escurecido
   * (`Opaco`), voltar (`Sair`), painel "apagar?" (`Painel`), aviso, HUD; os da loja no `shop/config.ts`.
   */
  names: {
    thumb: string;
    fullSuffix: string;
    dim: string;
    back: string;
    panel: string;
    notice: string;
    money: string;
  };
  /**
   * Botões pelo TEXTO (os nomes são genéricos: "Retângulo 6"…): menu da pausa e o painel. `runtime` = os
   * botões do PLAYER no mesmo menu (ações próprias: salvar, sair, retomar) — concorrentes na ampliação do
   * toque: o toque mais perto deles é deles e o módulo não faz nada (sem toque duplo).
   */
  buttons: { manage: string; shop: string; yes: string; no: string; runtime: string[] };
  /** Avisos (textos neutros; o perfil pode trocar). `{card}` = nome da carta, `{n}` = `minDeck`. */
  messages: {
    minDeck: string;
    deleted: string;
    noMoney: string;
    deckFull: string;
    duplicate: string;
    duplicateCharged: string;
    bought: string;
  };
};

export const DECK_DEFAULTS: DeckConfig = {
  max: 7,
  list: 'cards',
  cardTable: 'cartas',
  typeTable: 'tipos',
  money: 'Dinheiro',
  moneyFormat: '{n} C',
  minDeck: 1,
  shopTable: 'loja',
  chargeDuplicate: true,
  noticeAnim: { inS: 0.25, holdS: 1.5, outS: 0.25 },
  minTouchPx: 44,
  refScreen: { w: 800, h: 360 },
  names: {
    thumb: 'Carta',
    fullSuffix: 'b',
    dim: 'Opaco',
    back: 'Sair',
    panel: 'Painel',
    notice: 'Aviso',
    money: 'Dinheiros',
  },
  buttons: {
    manage: 'Gerenciar Cartas',
    shop: 'Loja de Cartas',
    yes: 'Sim',
    no: 'Cancelar',
    runtime: ['Salvar', 'Voltar ao menu', '⏵'],
  },
  messages: {
    minDeck: 'O deck precisa de pelo menos {n} carta(s)',
    deleted: '{card} saiu do deck',
    noMoney: 'Dinheiro insuficiente',
    deckFull: 'Seu deck está cheio',
    duplicate: 'Você já tem essa carta',
    duplicateCharged: 'Você já tem essa carta (e pagou mesmo assim)',
    bought: '{card} entrou no deck',
  },
};
