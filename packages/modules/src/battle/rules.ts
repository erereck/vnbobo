/**
 * Regras PURAS da batalha de cartas (simulação separada da renderização — regra do Erick). Dono: G1.
 * Fonte: `CartaCore.EscolherCarta`/`PassarVez`/`CalcularTipagem`/`SetDano` (`local/extract/sub_ep1/vba.txt`;
 * relatório `vba_sub_minigames.md` §2.1) com as correções da DECISOES #10. Só números, nomes e `RandLike`:
 * nada de objetos — a visão (`index.ts`) lê o estado e o resultado do turno daqui.
 *
 * Ordem dos sorteios = a do VBA: jogar = 1 sorteio (a carta do inimigo); passar = a carta devolvida (se
 * houver usada) e depois a do inimigo. Mesma semente = mesma luta.
 */
import { uniformInt, vbaRandomInt, type RandLike } from '../kit/rng.ts';
import type { CardDef, CardTable, EnemyDef } from './cards.ts';
import type { BattleConfig } from './config.ts';

/** O que as regras leem da configuração (já com a variante aplicada pelo `configFor`). */
export type BattleRules = Pick<
  BattleConfig,
  | 'passTurn'
  | 'strongMultiplier'
  | 'weakMultiplier'
  | 'typeChart'
  | 'healType'
  | 'bothZeroLeavesPlayerAt'
  | 'enemyCardChoice'
  | 'returnCardChoice'
>;

/** Estado da luta (só números: a visão lê daqui). */
export interface BattleState {
  playerHp: number;
  playerMax: number;
  enemyHp: number;
  enemyMax: number;
  /** Mão (nomes, na ordem do deck = slots `Carta1..N`); `used[i]` = já jogada (fora da mão). */
  hand: string[];
  used: boolean[];
  /**
   * Slots usados na ORDEM em que saíram da mão (a `CartasUsadas` do VBA: `Add` no fim ao jogar, `Remove`
   * desloca ao devolver). O sorteio da devolução é sobre ESTA lista — no `original` (`vbaRound`) os extremos
   * dela têm metade da chance, como no PowerPoint. Slot usado que falte aqui entra no fim, na ordem dos slots.
   */
  usedOrder: number[];
  /** Turnos resolvidos (jogar ou passar). */
  turn: number;
}

/** Resultado de um turno (o que a visão anima). */
export interface TurnResult {
  kind: 'play' | 'pass';
  /** Slot jogado (ou null ao passar). */
  slot: number | null;
  playerCard: string | null;
  enemyCard: string;
  /** Dano/cura aplicados em cada lado (≥ 0; "-dano" e "+cura" nos números da tela). */
  playerDamage: number;
  playerHeal: number;
  enemyDamage: number;
  enemyHeal: number;
  /** Slot que voltou para a mão ao passar a vez (ou null). */
  returned: number | null;
  /** Passou a vez sem carta usada para devolver (o aviso "deck cheio" do VBA). */
  handFull: boolean;
  outcome: 'continue' | 'win' | 'lose';
}

/** `Int` do VBA para os valores positivos do jogo (com folga de ponto flutuante: 9 × 1,25 …). */
const vbaInt = (x: number): number => Math.floor(x + 1e-9);

/** Começo da luta: vida cheia dos dois lados, mão inteira. */
export function startBattle(hand: readonly string[], playerMax: number, enemy: EnemyDef): BattleState {
  return {
    playerHp: playerMax,
    playerMax,
    enemyHp: enemy.hp,
    enemyMax: enemy.hp,
    hand: [...hand],
    used: hand.map(() => false),
    usedOrder: [],
    turn: 0,
  };
}

/** Os slots usados na ordem de uso (`usedOrder` conferido com `used`: sem repetidos nem slots de volta à mão). */
function usedInOrder(s: BattleState): number[] {
  const out: number[] = [];
  for (const i of s.usedOrder) if (s.used[i] && !out.includes(i)) out.push(i);
  s.used.forEach((u, i) => {
    if (u && !out.includes(i)) out.push(i);
  });
  return out;
}

/** Multiplicador de tipo do ATACANTE contra o DEFENSOR (×forte, ×fraco ou ×1). */
export function typeMultiplier(attacker: string, defender: string, rules: BattleRules): number {
  for (const pair of rules.typeChart) {
    if (pair[0] === attacker && pair[1] === defender) return rules.strongMultiplier;
    if (pair[0] === defender && pair[1] === attacker) return rules.weakMultiplier;
  }
  return 1;
}

/**
 * Poderes depois da tabela de tipos (`CalcularTipagem` + `SetDano`): o forte ×2 e o fraco ×0,5, cada um
 * com `Int`. Vale também para a carta de cura (o VBA calcula antes de ver se é Cura; com a tabela padrão a
 * Cura é neutra).
 */
export function typedPowers(a: CardDef, b: CardDef, rules: BattleRules): [number, number] {
  return [
    vbaInt(a.power * typeMultiplier(a.type, b.type, rules)),
    vbaInt(b.power * typeMultiplier(b.type, a.type, rules)),
  ];
}

/**
 * Índice da carta do inimigo no deck dele, COM reposição (repetidos pesam mais). `uniform` (padrão,
 * DECISOES #10) ou `vbaRound` = `IniInv(RandomInt(2, n + 1))` do VBA (o `.lab` guardava HP e recompensa
 * nos índices 0 e 1): os extremos têm metade da chance (deck de 3 → 25/50/25 %).
 */
export function chooseEnemyCard(deck: readonly string[], rules: BattleRules, rand: RandLike): number {
  if (!deck.length) throw new RangeError('inimigo sem cartas');
  return rules.enemyCardChoice === 'vbaRound'
    ? vbaRandomInt(rand, 2, deck.length + 1) - 2
    : uniformInt(rand, 0, deck.length - 1);
}

/**
 * Qual das cartas usadas volta ao passar a vez: índice na lista de usadas EM ORDEM DE USO
 * (`CartasUsadas(RandomInt(0, n - 1))`).
 */
export function chooseReturned(count: number, rules: BattleRules, rand: RandLike): number {
  return rules.returnCardChoice === 'vbaRound' ? vbaRandomInt(rand, 0, count - 1) : uniformInt(rand, 0, count - 1);
}

function cardOf(cards: CardTable, name: string): CardDef {
  const c = cards.get(name);
  if (!c) throw new RangeError(`carta desconhecida: "${name}"`);
  return c;
}

const clampHp = (v: number, max: number): number => (v < 0 ? 0 : v > max ? max : v);

function outcomeOf(s: BattleState): TurnResult['outcome'] {
  if (s.playerHp <= 0) return 'lose';
  if (s.enemyHp <= 0) return 'win';
  return 'continue';
}

/**
 * Um turno. `choice` = slot da mão (carta ainda não usada) ou `'pass'`.
 *
 * Jogar (`EscolherCarta`): resolução SIMULTÂNEA; a Cura cura quem usou (os dois lados); limites 0..máximo;
 * os dois a 0 → o jogador fica com `bothZeroLeavesPlayerAt`.
 *
 * Passar (`PassarVez`): devolve UMA carta usada sorteada (ou `handFull`), o inimigo joga; dano recebido =
 * `Int(poder × passTurn.damageMultiplier)` e cura `passTurn.heal` (corrigido 1,25× e +5; o VBA aplicava
 * o dano duas vezes — 2,25× = `original` — e não somava os 5). A cura do inimigo também fica no máximo
 * (o VBA esquecia o limite só aqui: limite é correção, não balanceamento).
 */
export function playTurn(
  state: BattleState,
  choice: number | 'pass',
  enemy: EnemyDef,
  cards: CardTable,
  rules: BattleRules,
  rand: RandLike,
): { state: BattleState; result: TurnResult } {
  const next: BattleState = {
    ...state,
    hand: [...state.hand],
    used: [...state.used],
    usedOrder: usedInOrder(state),
    turn: state.turn + 1,
  };
  const r: TurnResult = {
    kind: choice === 'pass' ? 'pass' : 'play',
    slot: null,
    playerCard: null,
    enemyCard: '',
    playerDamage: 0,
    playerHeal: 0,
    enemyDamage: 0,
    enemyHeal: 0,
    returned: null,
    handFull: false,
    outcome: 'continue',
  };

  if (choice === 'pass') {
    if (next.usedOrder.length) {
      const k = chooseReturned(next.usedOrder.length, rules, rand);
      const [slot] = next.usedOrder.splice(k, 1) as [number];
      next.used[slot] = false;
      r.returned = slot;
    } else r.handFull = true;
    const b = cardOf(cards, enemy.deck[chooseEnemyCard(enemy.deck, rules, rand)] as string);
    r.enemyCard = b.name;
    if (b.type === rules.healType) r.enemyHeal = b.power;
    else r.playerDamage = vbaInt(b.power * rules.passTurn.damageMultiplier);
    r.playerHeal = Math.max(0, rules.passTurn.heal);
    next.playerHp = clampHp(next.playerHp - r.playerDamage + r.playerHeal, next.playerMax);
    next.enemyHp = clampHp(next.enemyHp + r.enemyHeal, next.enemyMax);
  } else {
    if (!Number.isInteger(choice) || choice < 0 || choice >= next.hand.length)
      throw new RangeError(`slot fora da mão: ${choice}`);
    if (next.used[choice]) throw new RangeError(`carta já usada: slot ${choice}`);
    const a = cardOf(cards, next.hand[choice] as string);
    next.used[choice] = true;
    next.usedOrder.push(choice);
    r.slot = choice;
    r.playerCard = a.name;
    const b = cardOf(cards, enemy.deck[chooseEnemyCard(enemy.deck, rules, rand)] as string);
    r.enemyCard = b.name;
    const [pa, pb] = typedPowers(a, b, rules);
    if (a.type === rules.healType) r.playerHeal = pa;
    else r.enemyDamage = pa;
    if (b.type === rules.healType) r.enemyHeal = pb;
    else r.playerDamage = pb;
    let p = next.playerHp + r.playerHeal - r.playerDamage;
    let e = next.enemyHp + r.enemyHeal - r.enemyDamage;
    if (p < 0) p = 0;
    if (e < 0) e = 0;
    if (p === 0 && e === 0) p = rules.bothZeroLeavesPlayerAt;
    next.playerHp = Math.min(p, next.playerMax);
    next.enemyHp = Math.min(e, next.enemyMax);
  }
  r.outcome = outcomeOf(next);
  return { state: next, result: r };
}

/**
 * Dano MÉDIO que a carta causa no inimigo (média sobre o deck dele, repetidos pesando mais; carta de cura
 * = 0). É a métrica do bot de balanceamento ("joga a carta de maior dano esperado").
 */
export function expectedDamage(card: CardDef, enemy: EnemyDef, cards: CardTable, rules: BattleRules): number {
  if (card.type === rules.healType || !enemy.deck.length) return 0;
  let sum = 0;
  for (const name of enemy.deck) sum += typedPowers(card, cardOf(cards, name), rules)[0];
  return sum / enemy.deck.length;
}

/** Escolha do bot: a carta da mão de maior dano esperado (empate = a primeira); sem carta na mão = passar. */
export function botChoice(state: BattleState, enemy: EnemyDef, cards: CardTable, rules: BattleRules): number | 'pass' {
  let best: number | 'pass' = 'pass';
  let bestDamage = -1;
  state.hand.forEach((name, i) => {
    if (state.used[i]) return;
    const d = expectedDamage(cardOf(cards, name), enemy, cards, rules);
    if (d > bestDamage) {
      bestDamage = d;
      best = i;
    }
  });
  return best;
}

/** Número de dinheiro num texto de recompensa ("50 Credits", "+ 69 dinheiros"). */
const MONEY_RE = /(\d+)(\s*)(credits?|dinheiros?)\b/iu;

/**
 * Texto da recompensa do overlay de vitória com a recompensa REAL: o número de dinheiro vira `reward`
 * (mantendo a palavra); sem número e com recompensa > 0, ganha a linha `line` (`{reward}` trocado). As
 * outras linhas (as piadas do original) ficam.
 */
export function rewardText(text: string, reward: number, line: string): string {
  if (MONEY_RE.test(text))
    return text.replace(MONEY_RE, (_m, _n: string, sp: string, word: string) => `${reward}${sp}${word}`);
  if (reward <= 0) return text;
  const add = line.replaceAll('{reward}', String(reward));
  return text.trim() ? `${text}\n${add}` : add;
}
