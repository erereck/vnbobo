/**
 * Página de TESTE do fechamento da W18 no Edge: o `@vnbobo/render` num build de PRODUÇÃO (vite) monta um slide
 * SINTÉTICO mandado pelo teste e mede, por `Range`, onde cada GLIFO do texto cai — antes e depois de dividir o texto
 * em partes (`textParts`, o que a máquina de escrever e os efeitos por letra fazem) — e onde cai o glifo do marcador.
 * `runtime/test/e2e-w18-text.test.ts`.
 */
import type { ObjectId, Slide } from '@vnbobo/format';
import { renderSlide, type SlideView } from '@vnbobo/render';

export interface GlyphMeasure {
  /** Borda esquerda da área de texto (`.nv-text`), px. */
  area: number;
  /** Borda esquerda do glifo de cada marcador (`.nv-bu`), px, na ordem dos parágrafos com marcador. */
  bullets: number[];
  /** Glifos do texto (sem o marcador e sem espaços): letra, esquerda e topo, px. */
  glyphs: { c: string; x: number; y: number }[];
}

declare global {
  interface Window {
    __w18text: {
      mount(slide: Slide): void;
      measure(id: string): GlyphMeasure;
      split(id: string): boolean;
    };
  }
}

let view: SlideView | null = null;

const rectOf = (node: Node, start?: number, end?: number): DOMRect => {
  const rg = document.createRange();
  if (start === undefined) rg.selectNodeContents(node);
  else {
    rg.setStart(node, start);
    rg.setEnd(node, end ?? start + 1);
  }
  return rg.getBoundingClientRect();
};

window.__w18text = {
  mount(slide) {
    const host = document.getElementById('host') as HTMLElement;
    view?.dispose();
    view = renderSlide(host, slide, {
      project: { stage: { w: 960, h: 540 }, fonts: { substitutions: {} } },
      assets: { imageUrl: () => '', mediaUrl: () => '' },
      mode: 'player',
    });
  },
  measure(id) {
    const h = view?.get(id as ObjectId);
    if (!h) throw new Error(`objeto ${id} não montado`);
    const text = h.el.querySelector('.nv-text') as HTMLElement;
    const glyphs: GlyphMeasure['glyphs'] = [];
    const walker = document.createTreeWalker(h.el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      if (n.parentElement?.closest('.nv-bu')) continue;
      for (let i = 0; i < n.data.length; i++) {
        if (/\s/.test(n.data[i] as string)) continue;
        const r = rectOf(n, i);
        glyphs.push({ c: n.data[i] as string, x: r.left, y: r.top });
      }
    }
    return {
      area: text.getBoundingClientRect().left,
      bullets: [...h.el.querySelectorAll('.nv-bu')].map((bu) => rectOf(bu).left),
      glyphs,
    };
  },
  split(id) {
    const h = view?.get(id as ObjectId);
    return !!h?.textParts();
  },
};
