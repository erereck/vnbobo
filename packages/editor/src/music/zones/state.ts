/**
 * Estado de visão das ZONAS DE MÚSICA (V06): a janela "Nova Zona de Música" aberta (fora do documento:
 * `view.ext.musicZones`).
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorStore, ViewState } from '../../doc/store.ts';

export interface MusicZonesExt {
  /** Janela "Nova Zona de Música" aberta a partir deste slide. */
  newZone: SlideId | null;
}

export const MUSIC_ZONES_EXT = 'musicZones';
const DEFAULTS: MusicZonesExt = Object.freeze({ newZone: null });

export function musicZonesExt(view: Pick<ViewState, 'ext'>): MusicZonesExt {
  return (view.ext[MUSIC_ZONES_EXT] as MusicZonesExt | undefined) ?? DEFAULTS;
}

export function openNewZoneDialog(store: EditorStore, slide: SlideId): void {
  store.getState().setViewExt(MUSIC_ZONES_EXT, { ...musicZonesExt(store.getState().view), newZone: slide });
}

export function closeNewZoneDialog(store: EditorStore): void {
  const st = store.getState();
  if (musicZonesExt(st.view).newZone) st.setViewExt(MUSIC_ZONES_EXT, { ...musicZonesExt(st.view), newZone: null });
}
