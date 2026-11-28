/**
 * Regra PURA da compra (`PauseCore.ComprarCarta` + `MundoCore.DarCarta(nome, Roubei:=True)`). Dono: G1.
 *
 * Ordem do VBA: (1) dinheiro ≥ preço E deck < máximo → `DarCarta`: repetida NÃO entra (aviso da piada) mas
 * o dinheiro sai mesmo assim (`chargeDuplicate`, de propósito no original); nova entra no fim do deck e o
 * dinheiro sai; (2) senão, sem dinheiro → aviso; (3) senão (deck cheio) → aviso. Nada muda nos avisos.
 */
import type { ShopItem } from '../battle/cards.ts';

export type BuyResult = 'bought' | 'duplicate' | 'noMoney' | 'deckFull';

export interface BuyOutcome {
  result: BuyResult;
  money: number;
  deck: string[];
  /** O dinheiro saiu (comprou ou repetida com `chargeDuplicate`). */
  charged: boolean;
}

export function buyCard(
  money: number,
  deck: readonly string[],
  item: ShopItem,
  rules: { max: number; chargeDuplicate: boolean },
): BuyOutcome {
  if (money >= item.price && deck.length < rules.max) {
    if (deck.includes(item.name)) {
      const charged = rules.chargeDuplicate;
      return { result: 'duplicate', money: charged ? money - item.price : money, deck: [...deck], charged };
    }
    return { result: 'bought', money: money - item.price, deck: [...deck, item.name], charged: true };
  }
  if (money < item.price) return { result: 'noMoney', money, deck: [...deck], charged: false };
  return { result: 'deckFull', money, deck: [...deck], charged: false };
}
