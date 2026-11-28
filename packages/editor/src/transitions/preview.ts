/**
 * Transições › **Visualizar** (dono: E10): toca a transição de ENTRADA do slide no PALCO com o MESMO
 * `runTransition` do jogo (`@vnbobo/runtime`), vindo do slide anterior (o `prev` da navegação: o
 * visível antes dele; no 1º slide do capítulo, do nada). O slide anterior é montado com o mesmo
 * `@vnbobo/render` POR BAIXO do slide do palco (mesmo contêiner, como o jogo faz) e sai no fim; o
 * Transformar usa o `planMorph` do runtime. Pedido por `view.ext.transition.preview` (`view.ts`); quem
 * toca é a camada `canvas/layers/motion.tsx` (tem o `SlideView` do palco).
 */
import { resolveSequential, type ObjectId, type Slide, type SlideId } from '@vnbobo/format';
import { renderSlide, type AssetResolver, type SlideView } from '@vnbobo/render';
import { planMorph, runTransition } from '@vnbobo/runtime';
import { docIndex, type EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';

/** De onde se chega ao slide pelo "anterior" (o visível antes; `null` no começo do capítulo). */
export function previousSlide(doc: EditorDoc, id: SlideId): Slide | null {
  const prev = resolveSequential(docIndex(doc.project), id, 'prev');
  return prev && prev !== id ? viewSlide(doc, prev) : null;
}

const visibleIn = (slide: Slide) => {
  const hidden = new Set<ObjectId>(slide.objects.filter((o) => o.hidden === true).map((o) => o.id));
  return (id: ObjectId): boolean => !hidden.has(id);
};

/**
 * Toca a transição do slide montado (`to`) vindo de `from` (montado aqui, por baixo, e descartado
 * no fim). `signal` abortado = completa na hora.
 */
export async function playTransition(
  to: SlideView,
  from: Slide | null,
  ctx: { stage: { w: number; h: number }; fonts: EditorDoc['project']['fonts']; assets: AssetResolver },
  signal?: AbortSignal,
): Promise<void> {
  const transition = to.slide.transition;
  if (!transition) return;
  const container = to.root.parentElement;
  let fromView: SlideView | null = null;
  try {
    if (from && container) {
      fromView = renderSlide(container, from, {
        project: { stage: ctx.stage, fonts: ctx.fonts },
        assets: ctx.assets,
        mode: 'editor',
      });
      const r = fromView.root;
      r.style.position = 'absolute';
      r.style.left = '0';
      r.style.top = '0';
      container.insertBefore(r, to.root);
      await Promise.race([fromView.ready(), new Promise<void>((done) => setTimeout(done, 1500))]);
    }
    if (signal?.aborted) return;
    const visibleFrom = from ? visibleIn(from) : () => true;
    const visibleTo = visibleIn(to.slide);
    const morph =
      transition.type === 'morph' && from
        ? planMorph(from, to.slide, (id) => visibleFrom(id) && visibleTo(id))
        : undefined;
    await runTransition(fromView, to, transition, {
      ...(morph ? { morph } : {}),
      reduceFlashes: false,
      ...(signal ? { signal } : {}),
    });
  } finally {
    fromView?.dispose();
  }
}
