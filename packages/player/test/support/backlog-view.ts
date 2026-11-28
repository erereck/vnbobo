/**
 * Apoio dos e2e do histórico (F5, P02): a fala MAIS NOVA do histórico aberto está à vista? O último
 * `.nvp-backlog-item` inteiro dentro da área visível da lista, quanto falta rolar até o fim (px), quantos itens e o
 * texto do último. Mede no Edge (o happy-dom não tem layout).
 */
import type { Page } from 'playwright-core';

export interface NewestInView {
  visible: boolean;
  gapToBottom: number;
  items: number;
  text: string;
}

export async function newestInView(page: Page): Promise<NewestInView> {
  return page.evaluate(() => {
    const list = document.querySelector<HTMLElement>('.nvp-backlog-list');
    const items = document.querySelectorAll<HTMLElement>('.nvp-backlog-item');
    const last = items[items.length - 1];
    if (!list || !last) return { visible: false, gapToBottom: Number.NaN, items: items.length, text: '' };
    const l = list.getBoundingClientRect();
    const r = last.getBoundingClientRect();
    return {
      visible: r.height > 0 && r.top >= l.top - 1 && r.bottom <= l.bottom + 1,
      gapToBottom: Math.round(list.scrollHeight - list.scrollTop - list.clientHeight),
      items: items.length,
      text: last.querySelector('.nvp-backlog-text')?.textContent ?? '',
    };
  });
}
