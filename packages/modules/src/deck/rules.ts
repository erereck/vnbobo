/**
 * Regra PURA de apagar carta do deck (`ApagarCarta` do PauseCore). Dono: G1.
 *
 * O VBA removia a 1ª carta com o NOME tocado e deixava o deck zerar (a batalha seguinte ficava sem mão).
 * Aqui: remove pelo SLOT tocado (o deck não tem repetidas — `DarCarta` e a loja impedem —, então dá no
 * mesmo) e NÃO deixa o deck ficar com menos de `minDeck` cartas (decisão padrão, PLANO_F2 §4).
 */
export type RemoveResult =
  { removed: true; card: string; deck: string[] } | { removed: false; reason: 'min' | 'slot'; deck: string[] };

export function removeCard(deck: readonly string[], slot: number, minDeck: number): RemoveResult {
  if (!Number.isInteger(slot) || slot < 0 || slot >= deck.length)
    return { removed: false, reason: 'slot', deck: [...deck] };
  if (deck.length - 1 < minDeck) return { removed: false, reason: 'min', deck: [...deck] };
  const out = [...deck];
  const [card] = out.splice(slot, 1);
  return { removed: true, card: card as string, deck: out };
}
