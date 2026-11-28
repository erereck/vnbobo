/**
 * Ferramenta DESENHAR (dono: E08 — Desenhar › Desenhar Forma Livre e Inserir › Formas › Linhas ›
 * Forma Livre: Forma / Rabisco; vira `custom` geometry):
 *
 * - **Rabisco** (`scribble`, e a caneta da aba Desenhar): apertar, arrastar e soltar = um traço; se
 *   o fim volta perto do começo (8 px de tela) a forma fecha e é preenchida, senão é só contorno.
 * - **Forma** (`freeform`), como o PowerPoint: cada clique põe um vértice (a linha elástica segue o
 *   mouse), arrastar com o botão apertado desenha à mão livre; clicar perto do 1º ponto FECHA,
 *   duplo clique ou Enter termina aberta, Esc cancela (`insert.overlay.tsx`).
 *
 * Um objeto = UM comando no fim (`insertShape` com o caminho já simplificado — `freeformShape`);
 * nada vai para a história durante o desenho. Depois volta para a Selecionar com a forma selecionada.
 */
import type { Point, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import { BASE_NAMES, freeformShape, insertShape } from '../../doc/commands/insert.ts';
import type { EditorStore } from '../../doc/store.ts';
import { clearPreview, previewStroke } from '../../insert/preview.ts';
import { disarm, insertModeOf } from '../../insert/tool.ts';
import type { CanvasApi, CanvasPointer, CanvasToolDef } from '../api.ts';

/** Distância (px de tela) para "voltou ao começo" (fecha a forma). */
export const CLOSE_DISTANCE_PX = 8;
/** Passo mínimo (px de tela) entre pontos de um traço à mão livre. */
const STEP_PX = 1.5;

interface Session {
  mode: 'freeform' | 'scribble';
  slide: SlideId;
  scale: number;
  points: Point[];
  /** Botão apertado (mão livre). */
  pressed: boolean;
}

const sessions = new WeakMap<EditorStore, Session>();

const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

function push(s: Session, p: Point): void {
  const last = s.points[s.points.length - 1];
  if (!last || dist(last, p) * s.scale >= STEP_PX) s.points.push({ x: p.x, y: p.y });
}

/** Cria a forma desenhada (`closed` = fechada e preenchida) e volta para a Selecionar. */
function finish(env: EditorEnv, s: Session, closed: boolean): void {
  sessions.delete(env.store);
  clearPreview();
  const shape = freeformShape(s.points, closed);
  disarm(env);
  if (!shape) return;
  const baseName = s.mode === 'scribble' && !closed ? BASE_NAMES.scribble : BASE_NAMES.freeform;
  if (env.store.getState().dispatch(insertShape, { slide: s.slide, ...shape, baseName })) {
    env.store.getState().setView({ focus: 'canvas' });
  }
}

/** Há uma Forma Livre sendo desenhada? (Enter/Esc do `insert.overlay.tsx`) */
export function drawing(store: EditorStore): boolean {
  return sessions.has(store);
}

/** Enter: termina a Forma Livre aberta (ou fechada, se o último ponto voltou ao começo). */
export function finishDrawing(env: EditorEnv): boolean {
  const s = sessions.get(env.store);
  if (!s) return false;
  const first = s.points[0];
  const last = s.points[s.points.length - 1];
  const closed = !!first && !!last && s.points.length > 3 && dist(first, last) * s.scale <= CLOSE_DISTANCE_PX;
  finish(env, s, closed);
  return true;
}

/** Esc: descarta o desenho em andamento (a ferramenta continua armada até outro Esc). */
export function cancelDrawing(store: EditorStore): boolean {
  if (!sessions.delete(store)) return false;
  clearPreview();
  return true;
}

function nearFirst(s: Session, p: Point): boolean {
  const first = s.points[0];
  return !!first && s.points.length >= 3 && dist(first, p) * s.scale <= CLOSE_DISTANCE_PX;
}

export const TOOL: CanvasToolDef = {
  id: 'draw',
  cursor: 'crosshair',
  onPointerDown(p: CanvasPointer, api: CanvasApi) {
    const env = api.env;
    const mode = insertModeOf(env.store.getState().view);
    if (!mode || mode.kind !== 'draw') {
      disarm(env);
      return;
    }
    if (p.button !== 0) {
      cancelDrawing(env.store);
      disarm(env);
      return;
    }
    let s = sessions.get(env.store);
    if (s && s.slide !== api.slideId) {
      cancelDrawing(env.store);
      s = undefined;
    }
    if (!s) {
      s = { mode: mode.mode, slide: api.slideId, scale: api.scale, points: [{ x: p.x, y: p.y }], pressed: true };
      sessions.set(env.store, s);
      previewStroke(s.points);
      return;
    }
    s.pressed = true;
    s.scale = api.scale;
    if (s.mode === 'freeform') {
      if (nearFirst(s, p)) return finish(env, s, true);
      // duplo clique: o 1º clique já pôs o vértice
      if (p.detail >= 2) return finish(env, s, false);
      push(s, p);
      previewStroke(s.points);
    }
  },
  onPointerMove(p, api) {
    const s = sessions.get(api.env.store);
    if (!s || !s.pressed) return;
    push(s, p);
    previewStroke(s.points);
  },
  onHover(p, api) {
    const s = sessions.get(api.env.store);
    if (s?.mode === 'freeform') previewStroke(s.points, p);
  },
  onPointerUp(p, api) {
    const s = sessions.get(api.env.store);
    if (!s) return;
    s.pressed = false;
    if (s.mode === 'scribble') {
      push(s, p);
      const first = s.points[0];
      const closed = !!first && s.points.length > 3 && dist(first, p) * s.scale <= CLOSE_DISTANCE_PX;
      finish(api.env, s, closed);
    }
  },
  onCancel(api) {
    cancelDrawing(api.env.store);
  },
};
