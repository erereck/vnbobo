/**
 * Faixa ADAPTATIVA (como a do Office): quando a janela é estreita, os grupos ENCOLHEM em ETAPAS
 * antes de recolher — botões grandes viram pequenos (ícone + rótulo ao lado), pequenos viram só
 * ícone (o rótulo vai para a dica) e, só se ainda faltar largura, o grupo recolhe num botão
 * "Rótulo ▾" (com o ícone do grupo) que abre o grupo inteiro. Nada de rolagem horizontal; todos
 * os comandos continuam alcançáveis. Puro (testável sem DOM).
 */

/** Largura de um grupo recolhido (px). */
export const COLLAPSED_GROUP_W = 76;

/**
 * Etapa de um grupo: 0 = como desenhado; 1 = grandes viram pequenos; 2 = pequenos com ícone viram
 * só ícone; 3 = recolhido num botão.
 */
export type GroupStage = 0 | 1 | 2 | 3;

/** Ordem em que os grupos encolhem: maior `collapseFirst` antes; entre iguais, da direita. */
function shrinkOrder(n: number, priorities: readonly number[]): number[] {
  return Array.from({ length: n }, (_, i) => i).sort((a, b) => (priorities[b] ?? 0) - (priorities[a] ?? 0) || b - a);
}

/**
 * Etapa de cada grupo para caber em `available` (px). `widths[g]` = largura do grupo `g` nas
 * etapas 0, 1 e 2 (medidas numa cópia invisível) e, se medida, a do botão RECOLHIDO (4ª entrada;
 * sem ela, `collapsedW` — o botão real chega a ~95 px com um rótulo de duas linhas, e a estimativa
 * curta deixava a faixa de 800 px 12 px mais larga que a janela). Primeiro TODOS encolhem uma etapa
 * (na ordem de prioridade), depois a seguinte, e só então algum recolhe: um grupo só recolhe quando
 * encolher os outros não bastou. Etapa que não estreita o grupo é pulada.
 */
export function stagePlan(
  widths: readonly (readonly number[])[],
  available: number,
  collapsedW: number = COLLAPSED_GROUP_W,
  priorities: readonly number[] = [],
): GroupStage[] {
  const stage: GroupStage[] = widths.map(() => 0);
  const widthAt = (g: number, s: GroupStage): number => {
    const w = widths[g] ?? [];
    if (s === 3) {
      const measured = w[3] ?? 0;
      return Math.min(measured > 0 ? measured : collapsedW, w[0] ?? collapsedW);
    }
    return w[s] ?? w[s - 1] ?? w[0] ?? 0;
  };
  let total = widths.reduce((sum, _, g) => sum + widthAt(g, 0), 0);
  const order = shrinkOrder(widths.length, priorities);
  for (const s of [1, 2, 3] as const) {
    for (const g of order) {
      if (total <= available) return stage;
      const cur = widthAt(g, stage[g] as GroupStage);
      const next = widthAt(g, s);
      if (next < cur - 0.5) {
        stage[g] = s;
        total -= cur - next;
      }
    }
  }
  return stage;
}

/**
 * `true` = recolher o grupo `i` (versão de uma etapa só, mantida para quem já usa). Recolhe até a
 * soma caber em `available`: primeiro os de MAIOR prioridade (`priorities[i]`, padrão 0 —
 * `RibbonGroupDef.collapseFirst`), e entre iguais do último para o primeiro; grupos que já são
 * estreitos (≤ recolhido) ficam como estão.
 */
export function collapsePlan(
  widths: readonly number[],
  available: number,
  collapsedW: number = COLLAPSED_GROUP_W,
  priorities: readonly number[] = [],
): boolean[] {
  const out = widths.map(() => false);
  let total = widths.reduce((a, b) => a + b, 0);
  for (const i of shrinkOrder(widths.length, priorities)) {
    if (total <= available) break;
    const w = widths[i] ?? 0;
    if (w <= collapsedW) continue;
    out[i] = true;
    total -= w - collapsedW;
  }
  return out;
}
