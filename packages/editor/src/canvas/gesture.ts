/**
 * Estado de um GESTO no palco (arrastar, alça, girar, laço, cortar, losango) — fora do store do
 * documento e fora da história (docs/EDITOR.md §4.2/§5.5): a cada movimento do mouse só isto muda
 * (e os `setVisual` do render), nada de comando nem de re-render do slide. As camadas leem por
 * `useCanvasGesture` (contorno e alças acompanham a prévia; as guias do E06 desenham `guides`).
 * No fim do gesto a ferramenta despacha UM comando e volta para `IDLE_GESTURE`.
 */
import type { Insets, ObjectId, Placement, Rect } from '@vnbobo/format';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';

/** Linha de guia (pt do palco) — guias inteligentes do E06 (`layers/guides.tsx`). */
export interface SnapGuide {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** `edge` (borda), `center` (centro) ou `spacing` (espaçamento igual) — só para o desenho. */
  kind?: 'edge' | 'center' | 'spacing';
}

/** Prévia do modo Cortar: corte e caixa (referencial do pai) do objeto em corte. */
export interface CropPreview {
  id: ObjectId;
  crop: Insets;
  box: Placement;
}

export type GestureKind = 'idle' | 'pending' | 'move' | 'resize' | 'rotate' | 'lasso' | 'crop' | 'adjust';

export interface GestureState {
  kind: GestureKind;
  /** Colocações de PRÉVIA (referencial do pai) dos objetos mexidos. */
  preview: ReadonlyMap<ObjectId, Placement> | null;
  /** Ctrl+arrastar: a prévia mostra as CÓPIAS (os originais ficam no lugar). */
  copy: boolean;
  /** Laço (pt do palco). */
  lasso: Rect | null;
  /** Guias inteligentes do momento (E06). */
  guides: readonly SnapGuide[];
  /** Modo Cortar: prévia do corte. */
  crop: CropPreview | null;
  /** Losango: ajustes de prévia. */
  adjust: { id: ObjectId; adjust: Readonly<Record<string, number>> } | null;
  /** Cursor do palco (alça sob o mouse, arrastando…); `null` = o da ferramenta. */
  cursor: string | null;
}

export const IDLE_GESTURE: GestureState = Object.freeze({
  kind: 'idle',
  preview: null,
  copy: false,
  lasso: null,
  guides: [],
  crop: null,
  adjust: null,
  cursor: null,
}) as GestureState;

export type GestureStore = StoreApi<GestureState>;

export function createGestureStore(): GestureStore {
  return createStore<GestureState>()(() => IDLE_GESTURE);
}

/** Store de reserva (camadas fora do palco, testes): sempre ocioso. */
export const NO_GESTURE: GestureStore = createGestureStore();

/** Lê o gesto atual com um seletor (valores estáveis, como nos seletores do editor). */
export function useGesture<T>(store: GestureStore, selector: (g: GestureState) => T): T {
  return useStore(store, selector);
}
