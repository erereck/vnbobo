/**
 * Estado de VISÃO do Mapa do Jogo (F6, L09) em `view.ext.map` — nunca na história (o mapa é só visão, pergunta 11
 * da F6). LEVE de propósito: este arquivo entra no JS principal (o comando `view.map` marca a hora da abertura);
 * o resto do mapa (Worker, `@xyflow/react`, a tela) fica no bloco preguiçoso de `MapView.tsx` — só tipos daqui.
 *
 * O resultado diz de QUAL documento é (`doc`) e de qual abertura (`epoch`): outro projeto não mostra nada velho e
 * editar com o mapa aberto (Ctrl+Z) refaz o grafo.
 */
import type { SlideId } from '@vnbobo/format';
import type { EditorDoc } from '../doc/model.ts';
import type { EditorState, EditorStore } from '../doc/store.ts';
import type { MapFilter, MapResult } from './model.ts';
import type { MapRunStats } from './runner.ts';

/** `view.ext[MAP_EXT]`. */
export const MAP_EXT = 'map';

export interface MapViewState {
  readonly status: 'idle' | 'loading' | 'running' | 'done' | 'failed';
  /** Abertura do projeto (store `epoch`) a que o estado pertence. */
  readonly epoch: number;
  /** Documento do resultado (a tela compara com o atual). */
  readonly doc: EditorDoc | null;
  readonly result: MapResult | null;
  readonly stats: MapRunStats | null;
  readonly filter: MapFilter;
  /** Bloco selecionado (o `id` do nó = 1º slide do bloco). */
  readonly selected: SlideId | null;
  /** Bloco aberto (os slides dele em fila embaixo do mapa). */
  readonly opened: SlideId | null;
  readonly message?: string;
  /** `performance.now()` do comando que abriu o mapa (para o "até o 1º desenho"). */
  readonly openedAt: number | null;
  /** Comando → 1º desenho do mapa (ms, medido DENTRO da página). */
  readonly firstDrawMs: number | null;
}

export const IDLE_MAP: MapViewState = {
  status: 'idle',
  epoch: -1,
  doc: null,
  result: null,
  stats: null,
  filter: { chapter: null, section: null, onlyFindings: false, side: false },
  selected: null,
  opened: null,
  openedAt: null,
  firstDrawMs: null,
};

/** Estado do mapa para o projeto ABERTO (outra abertura = `IDLE_MAP`, referência estável). */
export function mapView(state: Pick<EditorState, 'view' | 'epoch'>): MapViewState {
  const v = state.view.ext[MAP_EXT] as MapViewState | undefined;
  return v && v.epoch === state.epoch ? v : IDLE_MAP;
}

export function patchMap(store: EditorStore, patch: Partial<MapViewState>): MapViewState {
  const st = store.getState();
  const next: MapViewState = { ...mapView(st), ...patch, epoch: st.epoch };
  st.setViewExt(MAP_EXT, next);
  return next;
}
