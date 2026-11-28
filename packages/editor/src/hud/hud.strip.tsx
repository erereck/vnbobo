/**
 * O HUD DO CAPÍTULO na FAIXA DE MINIATURAS (dono: L08 — docs/PLANO_F6.md L08 (h); F6_DESENHO §D5.6, §D5.7; ponto de
 * extensão `STRIP_LAYERS` da W9):
 *
 * - **o HUD por cima das miniaturas**: cada miniatura de um slide em que o HUD aparece (a regra do jogo — `hudOver`)
 *   ganha o HUD desenhado pelo MESMO render (sobreposição, valores iniciais — `hud/render.ts`), no lugar exato da
 *   imagem do slide dentro da moldura. Só as linhas montadas (`from`–`to`); a montagem passa pela MESMA fila com
 *   orçamento por quadro das miniaturas (`thumbnailQueue` — segura enquanto a faixa rola);
 * - **selos** (faixa e Classificação de Slides): "HUD" no próprio slide do HUD, "sem HUD" onde o autor ocultou o HUD
 *   do capítulo, "HUD" num minigame em que o autor mandou mostrar — com a frase na dica e no leitor de tela.
 */
import type { Slide, SlideId } from '@vnbobo/format';
import { renderSlide, type SlideView } from '@vnbobo/render';
import { memo, useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useEditor, useEditorEnv } from '../app/env.tsx';
import type { EditorDoc } from '../doc/model.ts';
import { viewSlide } from '../doc/slide-view.ts';
import type { StripBadge, StripLayerDef, StripLayerProps } from '../thumbnails/ext.ts';
import { thumbnailQueue } from '../thumbnails/queue.ts';
import { disposeView } from '../thumbnails/thumb-cache.ts';
import { scaledAssets } from '../thumbnails/thumb-cache.ts';
import { HUD_HIDE_LABEL, HUD_SHOW_LABEL, hudHiddenOn, hudOver, isHudSlide, isModuleSlide } from './model.ts';
import { hudRenderContext } from './render.ts';

/** Onde a imagem do slide fica dentro da linha (px): a moldura tem 1 px de borda e a linha 6 px de margem em cima. */
export const STRIP_FRAME_INSET = { top: 7, left: 1 } as const;

/** O HUD desenhado por cima de UMA miniatura (montado pela fila; desmontado quando a linha sai). */
const HudThumb = memo(function HudThumb({
  doc,
  hud,
  under,
  width,
  hidden,
}: {
  doc: EditorDoc;
  hud: Slide;
  under: SlideId;
  width: number;
  hidden: boolean;
}) {
  const env = useEditorEnv();
  const host = useRef<HTMLDivElement>(null);
  const stage = doc.project.stage;
  const variables = doc.project.variables;
  const data = doc.data;
  const docRef = useRef(doc);
  docRef.current = doc;
  const dpr = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const assets = env.assets ? scaledAssets(env.assets, (width * dpr) / stage.w) : null;
  useEffect(() => {
    const el = host.current;
    if (!el || !assets) return;
    let view: SlideView | null = null;
    // (W17, AMIGO-08: outro projeto começou a abrir — as URLs já são as dele)
    const epoch = env.store.getState().epoch;
    const cancel = thumbnailQueue.schedule(() => {
      if (env.store.getState().epoch !== epoch) return;
      view = renderSlide(el, hud, hudRenderContext(docRef.current, under, hud, assets, 'still'));
    });
    return () => {
      cancel();
      if (view) disposeView(view);
    };
  }, [hud, under, assets, variables, data, stage]);
  return (
    <div
      ref={host}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: stage.w,
        height: stage.h,
        transformOrigin: '0 0',
        transform: `scale(${width / stage.w})`,
        pointerEvents: 'none',
        ...(hidden ? { opacity: 0.5 } : {}),
      }}
      data-hud-thumb={under}
    />
  );
});

/** A camada: o HUD por cima de cada miniatura montada que o mostra. */
function HudOverThumbs({ doc, rows, offsets, from, to, frame }: StripLayerProps) {
  if (!doc.project.chapters.some((c) => c.hud)) return null;
  const out: ReactNode[] = [];
  for (let i = from; i < to; i++) {
    const row = rows[i];
    if (!row || row.kind !== 'slide') continue;
    const over = hudOver(doc, row.slide);
    if (!over) continue;
    const thumbH = row.height - 14 - (row.named ? 19 : 0);
    const top = (offsets[i] ?? 0) + STRIP_FRAME_INSET.top;
    out.push(
      <div
        key={row.key}
        style={{
          position: 'absolute',
          left: frame.x + STRIP_FRAME_INSET.left,
          top,
          width: frame.width,
          height: thumbH,
          overflow: 'hidden',
          pointerEvents: 'none',
        }}
        data-hud-over={row.slide}
      >
        <HudThumb
          doc={doc}
          hud={over.hud}
          under={row.slide}
          width={frame.width}
          hidden={!!viewSlide(doc, row.slide)?.hidden}
        />
      </div>,
    );
  }
  return <>{out}</>;
}

/** Selo de um slide (`null` = nenhum). */
export function hudBadge(doc: EditorDoc, slide: SlideId): StripBadge | null {
  if (isHudSlide(doc.project, slide))
    return {
      label: 'HUD',
      tip: 'Este é o HUD do capítulo: ele aparece por cima de todos os slides do capítulo (edite em Jogo › HUD do Capítulo).',
      tone: 'brand',
    };
  const hidden = hudHiddenOn(doc, slide);
  if (hidden === null) return null;
  const s = viewSlide(doc, slide);
  if (!s) return null;
  if (isModuleSlide(s)) return hidden ? null : { label: 'HUD', tip: HUD_SHOW_LABEL, tone: 'neutral' };
  return hidden ? { label: 'sem HUD', tip: HUD_HIDE_LABEL, tone: 'neutral' } : null;
}

function useHudBadges(): ((slide: SlideId) => StripBadge | null) | null {
  const doc = useEditor((s) => s.doc);
  const any = !!doc?.project.chapters.some((c) => c.hud);
  const fn = useCallback((slide: SlideId): StripBadge | null => (doc ? hudBadge(doc, slide) : null), [doc]);
  return doc && any ? fn : null;
}

export const STRIP_LAYERS: readonly StripLayerDef[] = [
  { id: 'hud.thumbs', order: 45, placement: 'above', component: HudOverThumbs, useBadges: useHudBadges },
];
