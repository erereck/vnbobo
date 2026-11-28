/** A janela **Dados** como sobreposição do editor (aberta pelo `game.data` — `src/data/view.ts`). */
import type { OverlayDef } from '../app/extensions.tsx';
import { useEditor } from '../app/env.tsx';
import { DataWindow } from './DataWindow.tsx';
import { dataExt, DATA_MODAL } from './view.ts';

function DataOverlay() {
  const open = useEditor((s) => !!s.doc && dataExt(s.view).open === true);
  return open ? <DataWindow /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: DATA_MODAL, order: 44, component: DataOverlay }];
