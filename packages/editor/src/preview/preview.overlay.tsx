/**
 * Sobreposições da Apresentação de Slides (E12): a prévia F5 (tela cheia, por cima de tudo) e a
 * janela "Jogar no Celular" (não modal, no canto — dá para editar com ela aberta).
 */
import type { OverlayDef } from '../app/extensions.tsx';
import { PhonePanelOverlay } from './PhonePanel.tsx';
import { PreviewOverlay } from './PreviewWindow.tsx';

export const OVERLAYS: readonly OverlayDef[] = [
  { id: 'preview.phone', order: 950, component: PhonePanelOverlay },
  { id: 'preview.player', order: 1100, component: PreviewOverlay },
];
