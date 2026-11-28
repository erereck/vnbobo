/**
 * Camada INVISÍVEL do palco da aba Efeitos Artísticos: registra o `SlideView` montado para a prévia ao passar o mouse
 * e o Comparar (`stage-preview.ts`). Ligada pelo ponto de extensão das camadas (`canvas/layers/artistic.tsx`, uma
 * linha). Remontar o slide (comando, troca de slide) tira a prévia — o palco já mostra o documento.
 */
import { useEffect } from 'react';
import { useCanvas, type CanvasLayerDef } from '../canvas/api.ts';
import { registerStage, resetStagePreview } from './stage-preview.ts';

function ArtisticStageLayer() {
  const { api, viewVersion } = useCanvas();
  const slide = api?.slideId ?? null;
  const view = api?.view;
  useEffect(() => {
    if (!slide || !view) return;
    resetStagePreview();
    registerStage({ slide, view });
    return () => registerStage(null);
  }, [slide, view, viewVersion]);
  return null;
}

export const ARTISTIC_LAYER: CanvasLayerDef = {
  id: 'artistic',
  order: 1,
  kind: 'html',
  component: ArtisticStageLayer,
};
