/**
 * Montagem do slide no palco do editor com o MESMO @vnbobo/render do player (DIRECAO #23).
 * "Buffer duplo": o slide novo é montado transparente, espera `ready()` (imagens e fontes, com
 * limite de tempo) e só então substitui o antigo — trocar de slide ou editar não pisca preto.
 * Um pedido mais novo cancela o anterior (rolar rápido pelas miniaturas).
 */
import type { Slide } from '@vnbobo/format';
import { disposeView } from '../thumbnails/thumb-cache.ts';
import { renderSlide, type RenderContext, type SlideView } from '@vnbobo/render';

export interface SlideHost {
  /** Monta e troca; `null` se outro `show` chegou antes deste terminar. */
  show(slide: Slide): Promise<SlideView | null>;
  readonly view: SlideView | null;
  dispose(): void;
}

export const SLIDE_HOST_DEFAULTS = {
  /** Espera máxima por imagens/fontes antes de mostrar assim mesmo. */
  readyTimeoutMs: 1500,
} as const;

export function createSlideHost(
  container: HTMLElement,
  ctx: RenderContext,
  opts: { readyTimeoutMs?: number } = {},
): SlideHost {
  let current: SlideView | null = null;
  let token = 0;
  const timeout = opts.readyTimeoutMs ?? SLIDE_HOST_DEFAULTS.readyTimeoutMs;
  if (!container.style.position) container.style.position = 'relative';
  return {
    get view() {
      return current;
    },
    async show(slide) {
      const mine = ++token;
      const next = renderSlide(container, slide, ctx);
      const root = next.root;
      root.style.position = 'absolute';
      root.style.left = '0';
      root.style.top = '0';
      // opacidade (não `visibility`: um filho com `visibility: visible` furaria o pai)
      root.style.opacity = '0';
      await Promise.race([next.ready(), new Promise<void>((done) => setTimeout(done, timeout))]);
      if (mine !== token) {
        disposeView(next);
        return null;
      }
      root.style.opacity = '';
      if (current) disposeView(current);
      current = next;
      return next;
    },
    dispose() {
      token++;
      if (current) disposeView(current);
      current = null;
    },
  };
}
