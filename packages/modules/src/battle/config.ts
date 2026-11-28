/**
 * Balanceamento e ligação da BATALHA DE CARTAS (CartaCore). Dono: G1. Padrões = o jogo COM as correções
 * da DECISOES #10; `original` = o balanceamento do PowerPoint (o interruptor "original" — SÓ
 * balanceamento: limites, travas e o dano em dobro do "passar a vez" continuam corrigidos onde não são
 * número de balanceamento). As chaves que o perfil já grava (`subteste.json`, `params.modules`) têm o
 * mesmo nome aqui; as outras têm padrão e o perfil só as escreve se quiser mudar.
 *
 * Tabela VBA → chave: `packages/modules/CONTRACT.md`, seção G1.
 */
export type BattleConfig = {
  /** Tabela de inimigos (`{ hp, reward, deck[] }` por nome). */
  enemyTable: string;
  /** Tabela de cartas (`{ Tipo, Poder, Desc, image }` por nome). */
  cardTable: string;
  /** Tabela de ícones de tipo (`{ image }` por tipo). */
  typeTable: string;
  /** Variável com o deck do jogador (lista de nomes; série). */
  deckVar: string;
  /** Variável com a vida MÁXIMA do jogador (série). */
  maxHpVar: string;
  /** Slots da mão (`Carta1..N`). */
  handSize: number;
  /**
   * "Passar a vez": dano recebido × e cura. O VBA aplicava o dano duas vezes (= 2,25×) e mostrava "+5"
   * sem somar; corrigido = 1,25× e +5 (o que a carta "Passar Vez" promete).
   */
  passTurn: { damageMultiplier: number; heal: number };
  /** Vantagem de tipo: quem é forte causa ×2, quem é fraco ×0,5 (com `Int` do VBA = piso). */
  strongMultiplier: number;
  weakMultiplier: number;
  /**
   * As vantagens do `CalcularTipagem` como DADO: `[forte, fraco]` (11 pares; os cases duplicados do
   * VBA não mudam nada). Tipo fora da tabela (Normal, Especial, Cura…) = neutro.
   */
  typeChart: string[][];
  /** Tipo que CURA quem usou em vez de causar dano (os dois lados). */
  healType: string;
  /** Os dois a 0 no mesmo turno: o jogador fica com esta vida. */
  bothZeroLeavesPlayerAt: number;
  /** Escolha da carta do inimigo: `uniform` (corrigido) ou `vbaRound` (`RandomInt` com `Round`). */
  enemyCardChoice: string;
  /** Carta devolvida ao passar a vez: `uniform` (corrigido) ou `vbaRound`. */
  returnCardChoice: string;
  /** Duração do turno com as cartas na mesa e os toques bloqueados (s; `RemoverCartas`). */
  turnLockS: number;
  /** Quando as barras mudam dentro do turno (s; `Wait(0.85, "oioi")`). */
  barUpdateAtS: number;
  /**
   * Animação de cada turno = a que o PRÓPRIO slide de batalha tem na timeline (que só roda na entrada, com
   * os objetos ocultos): as cartas na mesa (`SuaCarta` da esquerda, `CartaDele` da direita) entram voando
   * em `flyS` (desacelerando) e esmaecem em `fadeS` (acelerando); os números (`AddRem`/`AddRemIni`) entram
   * girando em `deltaInS` a partir de `deltaAtS` e saem girando em `deltaOutS` a partir de `deltaOutAtS`.
   */
  turnAnim: { flyS: number; fadeS: number; deltaAtS: number; deltaInS: number; deltaOutAtS: number; deltaOutS: number };
  /** Animação do `Aviso` (timeline do slide): cai do topo em `inS`, sobe em `outS` a partir de `holdS`. */
  noticeAnim: { inS: number; holdS: number; outS: number };
  /**
   * Lado da barra de vida (`HP`) que fica PARADO, no referencial do objeto (o recorte gira junto com o
   * espelhamento): o `HP` do SUB é espelhado (`flipH`), então `right` aqui = esquerda na tela — a barra
   * esvazia da direita para a esquerda, como o `PictureOffsetX` do VBA.
   */
  hpAnchor: string;
  /** Os overlays de vitória/derrota só aceitam o toque depois disto (s; evita o toque duplo engolido). */
  overlayTapDelayS: number;
  /** Objetos lidos pelo NOME (a convenção do VBA). `lose`: o primeiro que existir (ep1 `5`, ep2/3 `4`). */
  names: {
    card: string;
    pass: string;
    hp: string;
    enemyPortrait: string;
    playerDelta: string;
    enemyDelta: string;
    playerCard: string;
    enemyCard: string;
    notice: string;
    lock: string;
    win: string;
    lose: string[];
  };
  /**
   * Overlay de vitória: o texto da recompensa é a caixa logo ABAIXO do rótulo (`rewardLabel`); o número
   * de dinheiro dela vira a recompensa REAL da tabela (o texto fixo do original divergia); sem número e
   * com recompensa > 0, ganha a linha `rewardLine`.
   */
  rewardLabel: string;
  rewardLine: string;
  /** Avisos (vazio = o texto do próprio objeto `Aviso` do slide, que já é a mensagem do original). */
  messages: { handFull: string };
  original: {
    passTurn: { damageMultiplier: number; heal: number };
    enemyCardChoice: string;
    returnCardChoice: string;
  };
};

export const BATTLE_DEFAULTS: BattleConfig = {
  enemyTable: 'inimigos',
  cardTable: 'cartas',
  typeTable: 'tipos',
  deckVar: 'cards',
  maxHpVar: 'Vida',
  handSize: 7,
  passTurn: { damageMultiplier: 1.25, heal: 5 },
  strongMultiplier: 2,
  weakMultiplier: 0.5,
  typeChart: [
    ['Agua', 'Fogo'],
    ['Agua', 'Terrestre'],
    ['Grama', 'Agua'],
    ['Eletrico', 'Agua'],
    ['Fogo', 'Grama'],
    ['Fogo', 'Gelo'],
    ['Terrestre', 'Fogo'],
    ['Grama', 'Terrestre'],
    ['Gelo', 'Grama'],
    ['Gelo', 'Terrestre'],
    ['Terrestre', 'Eletrico'],
  ],
  healType: 'Cura',
  bothZeroLeavesPlayerAt: 1,
  enemyCardChoice: 'uniform',
  returnCardChoice: 'uniform',
  turnLockS: 1.8,
  barUpdateAtS: 0.85,
  turnAnim: { flyS: 0.75, fadeS: 0.75, deltaAtS: 0.75, deltaInS: 0.75, deltaOutAtS: 2, deltaOutS: 0.75 },
  noticeAnim: { inS: 0.25, holdS: 1.5, outS: 0.25 },
  hpAnchor: 'right',
  overlayTapDelayS: 0.4,
  names: {
    card: 'Carta',
    pass: 'PassarVez',
    hp: 'HP',
    enemyPortrait: 'IniMagem',
    playerDelta: 'AddRem',
    enemyDelta: 'AddRemIni',
    playerCard: 'SuaCarta',
    enemyCard: 'CartaDele',
    notice: 'Aviso',
    lock: 'Bloqueio',
    win: 'Vitória',
    lose: ['5', '4'],
  },
  rewardLabel: 'Recompensas',
  rewardLine: '+{reward} C',
  messages: { handFull: '' },
  original: {
    passTurn: { damageMultiplier: 2.25, heal: 0 },
    enemyCardChoice: 'vbaRound',
    returnCardChoice: 'vbaRound',
  },
};
