/**
 * Fila de montagem das miniaturas: `renderSlide` custa 14–35 ms num slide grande (T08), então
 * montar 15 de uma vez travaria a rolagem. A fila monta no máximo `budgetMs` por quadro, os
 * pedidos mais recentes (o que está na tela agora) primeiro; pedidos de linhas que saíram da
 * tela são cancelados.
 *
 * W9 (fim da onda 2, pedido 6 da V09): enquanto a lista ROLA a fila fica SEGURA (`hold`, renovado a cada
 * evento de rolagem da faixa e da Classificação): um slide pesado (menu/minigame do SUB: até 30 ms) montado
 * dentro do quadro custava um quadro a cada miniatura nova — com os blocos recolhidos a faixa do ep1 rolava a
 * 33 ms de p95 com a máquina carregada (com ou sem a camada). Segura, 16,8–16,9 ms (protótipo medido pela V09);
 * as miniaturas novas aparecem quando a rolagem para (a faixa mostra o indicador de carregando até lá).
 */
export interface RenderQueue {
  schedule(job: () => void): () => void;
  /**
   * Não monta nada pelos próximos `ms` (a partir de agora; chamadas seguidas estendem). Os pedidos ficam na fila
   * e rodam sozinhos depois (os mais recentes primeiro, como sempre).
   */
  hold(ms: number): void;
  /** Pendentes (testes, barra de status). */
  readonly size: number;
}

/** Quanto a fila espera depois do ÚLTIMO evento de rolagem (ms) — o do protótipo medido (V09, pedido 6). */
export const SCROLL_HOLD_MS = 120;

export function createRenderQueue(
  opts: { budgetMs?: number; frame?: (cb: () => void) => void; now?: () => number } = {},
): RenderQueue {
  const budget = opts.budgetMs ?? 12;
  const frame =
    opts.frame ??
    ((cb: () => void) =>
      typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => cb()) : setTimeout(cb, 16));
  const now = opts.now ?? (() => performance.now());
  const jobs: (() => void)[] = [];
  let scheduled = false;
  let heldUntil = Number.NEGATIVE_INFINITY;

  const run = (): void => {
    scheduled = false;
    // segura (a lista está rolando): tenta de novo no próximo quadro, sem montar nada neste
    if (jobs.length && now() < heldUntil) {
      kick();
      return;
    }
    const start = now();
    while (jobs.length && now() - start < budget) {
      const job = jobs.pop() as () => void;
      try {
        job();
      } catch (e) {
        console.error('[vnbobo-editor] miniatura falhou', e);
      }
    }
    if (jobs.length) kick();
  };
  const kick = (): void => {
    if (scheduled) return;
    scheduled = true;
    frame(run);
  };

  return {
    schedule(job) {
      jobs.push(job);
      kick();
      return () => {
        const i = jobs.indexOf(job);
        if (i >= 0) jobs.splice(i, 1);
      };
    },
    hold(ms) {
      heldUntil = Math.max(heldUntil, now() + ms);
    },
    get size() {
      return jobs.length;
    },
  };
}

/** Fila única do editor (palco e miniaturas dividem o mesmo orçamento). */
export const thumbnailQueue = createRenderQueue();
