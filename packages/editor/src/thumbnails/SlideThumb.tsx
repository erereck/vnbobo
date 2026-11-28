/**
 * Miniatura de um slide: o slide de VERDADE (`@vnbobo/render`, modo `still`), montada pela fila
 * com orçamento por quadro (`queue.ts`) e reaproveitada pelo cache LRU (`thumb-cache.ts`) quando
 * a linha volta à tela ou a faixa muda de largura (a escala é só CSS). Imagens pedidas no tamanho
 * da miniatura (`scaledAssets`). Usada pela faixa de miniaturas, pela Classificação de Slides e
 * pelo `SlidePicker`.
 */
import type { Project, Slide } from '@vnbobo/format';
import { componentPreview } from '../components/preview.ts';
import { renderSlide, type SlideView } from '@vnbobo/render';
import { memo, useEffect, useRef } from 'react';
import { useEditorEnv } from '../app/env.tsx';
import type { EditorState } from '../doc/store.ts';
import { thumbnailQueue } from './queue.ts';
import { scaledAssets, thumbCache, type ThumbContext } from './thumb-cache.ts';

const LAYER_STYLE = { position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', pointerEvents: 'none' } as const;

export const SlideThumb = memo(function SlideThumb({
  slide,
  stage,
  fonts,
  width,
}: {
  slide: Slide;
  stage: Project['stage'];
  fonts: Project['fonts'];
  /** Largura da miniatura em px CSS. */
  width: number;
}) {
  const env = useEditorEnv();
  const host = useRef<HTMLDivElement>(null);
  const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
  // mesma referência para larguras parecidas (potências de 2): redimensionar a faixa não remonta
  const assets = env.assets ? scaledAssets(env.assets, (width * dpr) / stage.w) : null;
  useEffect(() => {
    const el = host.current;
    if (!el || !assets) return;
    const ctx: ThumbContext = { stage, fonts, assets };
    // W17 (AMIGO-06): as partes de componente com modelo como o jogo mostra ao começar (o mesmo do palco)
    const drawn = componentPreview(env.store.getState().doc, slide);
    let view: SlideView | null = thumbCache.take(drawn, ctx);
    let cancel = (): void => undefined;
    if (view) el.appendChild(view.root);
    else {
      // W17 (AMIGO-08): a miniatura do projeto ANTERIOR que ficou na fila não é desenhada depois que outro projeto
      // começou a abrir — as URLs das imagens já são as do projeto novo (404 no servidor e erro no console)
      const epoch = env.store.getState().epoch;
      cancel = thumbnailQueue.schedule(() => {
        if (env.store.getState().epoch !== epoch) return;
        view = renderSlide(el, drawn, { project: { stage, fonts }, assets, mode: 'still' });
      });
    }
    return () => {
      cancel();
      if (view) thumbCache.release(drawn, ctx, view);
    };
  }, [slide, stage, fonts, assets]);
  return (
    <div
      ref={host}
      style={{ ...LAYER_STYLE, width: stage.w, height: stage.h, transform: `scale(${width / stage.w})` }}
      data-thumb={slide.id}
    />
  );
});

const stageOf = (s: EditorState): Project['stage'] | null => s.doc?.project.stage ?? null;

/**
 * Prende o cache de miniaturas ao projeto ABERTO (ciclo de vida com limpeza total): abrir outro
 * projeto, reabrir ou Fechar descarta as miniaturas montadas do anterior — as guardadas na hora e
 * as que as linhas dele ainda devolverem ao desmontar (`ThumbCache.retainProject`). Sobreposição
 * invisível (montada sempre, `dialogs.overlay.tsx`): assina o store direto, sem renderizar nada.
 */
export function ThumbCacheJanitor(): null {
  const env = useEditorEnv();
  useEffect(() => {
    thumbCache.retainProject(stageOf(env.store.getState()));
    const unsubscribe = env.store.subscribe((s, prev) => {
      const stage = stageOf(s);
      if (stage !== stageOf(prev)) thumbCache.retainProject(stage);
    });
    return () => {
      unsubscribe();
      // o editor saiu da página: nada do projeto fica montado
      thumbCache.retainProject(null);
    };
  }, [env.store]);
  return null;
}
