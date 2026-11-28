/**
 * Pontos de extensão do PALCO (docs/EDITOR.md §5.7): várias tarefas desenham e tratam o mouse no
 * palco sem editar os arquivos do E05.
 *
 * - **Camadas** (`src/canvas/layers/<área>.tsx` exportando `LAYER`): o que é desenhado por cima
 *   do slide — contorno e alças da seleção (E05), guias inteligentes (E06), contorno tracejado das
 *   áreas de toque (E11), editor de texto no lugar (E09), trajetórias de animação (E10). `svg` =
 *   dentro do SVG da camada de edição (coordenadas do palco em pt, traço sem escala); `html` =
 *   numa `div` do tamanho do palco já ESCALADA (o editor Tiptap do E09 mora aqui). A `div` da
 *   camada `html` não recebe o mouse (`pointer-events: none`); um elemento que precise dele
 *   (o editor de texto) põe `pointer-events: auto` E o atributo `data-canvas-interactive` — o
 *   palco então não repassa esses eventos à ferramenta ativa.
 * - **Ferramentas** (`src/canvas/tools/<área>.ts` exportando `TOOL`): quem recebe o ponteiro no
 *   palco conforme `view.tool` — `select` (E05), `crop` (E05), `insert:*`/`draw` (E08)…
 * - **Encaixe** (`src/canvas/snap*.ts` exportando `SNAP`, E06): a ferramenta `select` pergunta
 *   ao arrastar/redimensionar (Alt = sem encaixe) e põe as guias no gesto (`gesture.guides`), que
 *   a camada `layers/guides.tsx` desenha.
 * - **API** (`CanvasApi`/`useCanvas`): o `SlideView` montado (handles do render: `setVisual`
 *   para a prévia de arrasto e a timeline do Painel de Animação), `suspendRerender` (durante um
 *   gesto ou edição de texto o palco não remonta a cada comando), `screenToSlide`, a prévia de
 *   gesto (`preview`/`clearPreview`, que respeita o esmaecido de "Mostrar Objetos Ocultos") e o
 *   estado do gesto (`gesture`, lido por `useCanvasGesture`).
 *
 * Cada arquivo de camada/ferramenta tem o dono do NOME (PLANO_F4 §3): `layers/guides.tsx` é do
 * E06, `tools/insert.ts` do E08 etc. Mudança de INTERFACE aqui é anunciada no CONTRACT (as outras
 * tarefas dependem); acrescentar é livre.
 */
import { createContext, useContext, type ComponentType } from 'react';
import type { ObjectId, Point, Rect, Slide, SlideId } from '@vnbobo/format';
import type { SlideView, VisualState } from '@vnbobo/render';
import type { EditorEnv } from '../app/env.tsx';
import type { ViewState } from '../doc/store.ts';
import { NO_GESTURE, useGesture, type GestureState, type GestureStore, type SnapGuide } from './gesture.ts';

export interface CanvasLayerProps {
  slideId: SlideId;
  /** O slide VISTO (`viewSlide`). */
  slide: Slide;
  stage: { w: number; h: number };
  /** Escala tela/palco (px por pt). */
  scale: number;
  selected: readonly ObjectId[];
}

export interface CanvasLayerDef {
  readonly id: string;
  /** Ordem de desenho entre as camadas (maior = por cima). */
  readonly order: number;
  readonly kind: 'svg' | 'html';
  readonly component: ComponentType<CanvasLayerProps>;
}

/** Ponteiro em coordenadas do PALCO (pt). */
export interface CanvasPointer {
  x: number;
  y: number;
  button: number;
  shift: boolean;
  ctrl: boolean;
  alt: boolean;
  /**
   * Contagem de cliques do gesto (2 = duplo clique; 0 no `onHover`). Contada pelo PALCO
   * (`SlideCanvas`, `MULTI_CLICK`): no Edge o `detail` nativo dos eventos de ponteiro é sempre 0.
   */
  detail: number;
  /** `mouse`, `pen` ou `touch` (padrão `mouse`). */
  pointerType?: string;
}

export interface CanvasApi {
  readonly env: EditorEnv;
  readonly slideId: SlideId;
  readonly slide: Slide;
  readonly scale: number;
  /** O `SlideView` montado no palco (null enquanto monta). */
  view(): SlideView | null;
  /** Para de remontar o slide a cada comando até a função devolvida ser chamada. */
  suspendRerender(): () => void;
  /** Tela (clientX/Y) → palco (pt). */
  screenToSlide(clientX: number, clientY: number): Point;
  /** Estado do gesto em andamento (fora da história). Ausente = palco sem gestos (testes antigos). */
  readonly gesture?: GestureStore;
  /**
   * Prévia no slide MONTADO (sem comando nem re-render): `setVisual` nos handles, por cima do
   * esmaecido de "Mostrar Objetos Ocultos". Objetos fora do mapa voltam ao normal.
   */
  preview?(visuals: ReadonlyMap<ObjectId, Partial<VisualState>>): void;
  /** Tira toda prévia (objetos voltam à pose do documento). */
  clearPreview?(): void;
  /** Há uma camada com este ID? (o duplo clique só liga `editingText` com a camada `text` do E09). */
  hasLayer?(id: string): boolean;
  /** Põe o foco do teclado no palco. */
  focus?(): void;
}

export interface CanvasToolDef {
  readonly id: string;
  readonly cursor?: string;
  onPointerDown(p: CanvasPointer, api: CanvasApi): void;
  onPointerMove?(p: CanvasPointer, api: CanvasApi): void;
  onPointerUp?(p: CanvasPointer, api: CanvasApi): void;
  /** O gesto foi interrompido (captura perdida, Esc, troca de ferramenta): desfazer a prévia. */
  onCancel?(api: CanvasApi): void;
  /** Mouse parado sobre o palco sem botão (cursor das alças). */
  onHover?(p: CanvasPointer, api: CanvasApi): void;
}

/** Contexto React do palco (camadas `html`/`svg` leem o `SlideView` e a API daqui). */
export interface CanvasContextValue {
  api: CanvasApi | null;
  /** Muda a cada montagem do slide (para camadas que dependem do `SlideView`). */
  viewVersion: number;
  /** Estado do gesto (o mesmo de `api.gesture`). */
  gesture?: GestureStore;
}

export const CanvasContext = createContext<CanvasContextValue>({ api: null, viewVersion: 0 });

export function useCanvas(): CanvasContextValue {
  return useContext(CanvasContext);
}

/** Lê o gesto do palco (prévia, laço, guias, corte) com um seletor de valor estável. */
export function useCanvasGesture<T>(selector: (g: GestureState) => T): T {
  const { gesture } = useContext(CanvasContext);
  return useGesture(gesture ?? NO_GESTURE, selector);
}

/** Atributo de um elemento de camada `html` que recebe o mouse sozinho (o editor de texto). */
export const CANVAS_INTERACTIVE_ATTR = 'data-canvas-interactive';

// ---------------------------------------------------------------------------
// Encaixe (guias inteligentes, E06)
// ---------------------------------------------------------------------------

/** Pergunta de encaixe ao MOVER: o conjunto inteiro, na posição proposta. */
export interface SnapMoveContext {
  slide: Slide;
  stage: { w: number; h: number };
  /** Objetos sendo movidos (as referências são os OUTROS). */
  moving: ReadonlySet<ObjectId>;
  /** Caixa (pt do palco) do conjunto na posição proposta. */
  bounds: Rect;
  /** Deslocamento proposto (pt do palco). */
  delta: Point;
  /** Limiar de encaixe em pt (px de tela ÷ escala). */
  thresholdPt: number;
}

/** Pergunta de encaixe de um PONTO (alça puxada ao redimensionar). */
export interface SnapPointContext {
  slide: Slide;
  stage: { w: number; h: number };
  moving: ReadonlySet<ObjectId>;
  /** Ponto proposto (pt do palco). */
  point: Point;
  /** Eixos que podem encaixar (alça de lado só move um). */
  axes: { x: boolean; y: boolean };
  thresholdPt: number;
}

export interface CanvasSnapDef {
  readonly id: string;
  /** Deslocamento corrigido + guias, ou `null` (sem encaixe). */
  snapMove?(ctx: SnapMoveContext): { delta: Point; guides: readonly SnapGuide[] } | null;
  snapPoint?(ctx: SnapPointContext): { point: Point; guides: readonly SnapGuide[] } | null;
}

/** Limiar de encaixe (px de TELA), como as guias do PowerPoint. */
export const SNAP_THRESHOLD_PX = 6;

// ---------------------------------------------------------------------------
// Estado de visão do palco (`view.ext.canvas`)
// ---------------------------------------------------------------------------

export interface CanvasViewExt {
  /** Página Inicial › Selecionar ▾ › Selecionar Objetos: arrastar sempre faz laço (até Esc). */
  marqueeOnly: boolean;
}

export const CANVAS_EXT_DEFAULTS: CanvasViewExt = Object.freeze({ marqueeOnly: false });

export function canvasExt(view: Pick<ViewState, 'ext'>): CanvasViewExt {
  return (view.ext['canvas'] as CanvasViewExt | undefined) ?? CANVAS_EXT_DEFAULTS;
}

export function setCanvasExt(env: EditorEnv, patch: Partial<CanvasViewExt>): void {
  const s = env.store.getState();
  s.setViewExt('canvas', { ...canvasExt(s.view), ...patch });
}

// ---------------------------------------------------------------------------
// Registros
// ---------------------------------------------------------------------------

/** Camadas e ferramentas recolhidas das pastas (ordenadas). */
export function collectLayers(): CanvasLayerDef[] {
  const modules = import.meta.glob<{ LAYER: CanvasLayerDef }>('./layers/*.tsx', { eager: true });
  return Object.values(modules)
    .map((m) => m.LAYER)
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}

export function collectTools(): Map<string, CanvasToolDef> {
  const modules = import.meta.glob<{ TOOL: CanvasToolDef }>('./tools/*.ts', { eager: true });
  return new Map(Object.values(modules).map((m) => [m.TOOL.id, m.TOOL] as const));
}

/** Encaixes recolhidos de `./snap*.ts` (`SNAP`), o 1º que responder vence. */
export function collectSnaps(): CanvasSnapDef[] {
  const modules = import.meta.glob<{ SNAP?: CanvasSnapDef }>('./snap*.ts', { eager: true });
  return Object.keys(modules)
    .sort()
    .flatMap((k) => {
      const snap = modules[k]?.SNAP;
      return snap ? [snap] : [];
    });
}
