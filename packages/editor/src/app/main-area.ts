/**
 * O retângulo da ÁREA PRINCIPAL da janela (miniaturas + palco + painel, entre a faixa de opções e a barra de
 * status) — onde a Classificação de Slides e os modos de exibição das tarefas (`VIEW_MODES`, F6) se desenham por
 * cima, sem o Shell precisar saber deles. `epoch` muda quando a janela pode ter sido REMONTADA (uma janela modal —
 * o Backstage tira o Shell e o põe de volta): mede de novo e observa os elementos NOVOS.
 */
import { useLayoutEffect, useState } from 'react';

export interface MainArea {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
}

export function useMainArea(epoch: unknown): MainArea | null {
  const [area, setArea] = useState<MainArea | null>(null);
  useLayoutEffect(() => {
    const measure = (): void => {
      const thumbs = document.querySelector<HTMLElement>('[data-testid="thumbnails"]');
      const shell = document.querySelector<HTMLElement>('[data-testid="editor-shell"]');
      const status = document.querySelector<HTMLElement>('[data-testid="status-bar"]');
      if (!thumbs || !shell) {
        setArea(null);
        return;
      }
      const s = shell.getBoundingClientRect();
      const top = thumbs.getBoundingClientRect().top;
      const bottom = status ? status.getBoundingClientRect().top : s.bottom;
      const next = { top, left: s.left, width: s.width, height: Math.max(0, bottom - top) };
      setArea((a) =>
        a && a.top === next.top && a.left === next.left && a.width === next.width && a.height === next.height
          ? a
          : next,
      );
    };
    measure();
    window.addEventListener('resize', measure);
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    for (const sel of ['[data-testid="editor-shell"]', '[data-testid="thumbnails"]']) {
      const el = document.querySelector(sel);
      if (el) ro?.observe(el);
    }
    return () => {
      window.removeEventListener('resize', measure);
      ro?.disconnect();
    };
  }, [epoch]);
  return area;
}
