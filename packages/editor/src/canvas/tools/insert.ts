/**
 * Ferramenta INSERIR (dono: E08 — docs/EDITOR.md §3.2, §5.7): com uma forma da galeria, a Caixa de
 * Texto ou uma inserção de outra tarefa armada (`view.tool = 'insert'`, detalhe em
 * `view.ext.insert` — `src/insert/tool.ts`), ARRASTAR no palco desenha a caixa (prévia do contorno;
 * Shift = quadrado/linha a 45°, Ctrl = a partir do centro) e soltar cria o objeto com UM comando;
 * CLICAR sem arrastar cria no tamanho padrão (1 polegada; caixa de texto de uma linha) com o canto
 * no ponto. Depois volta para a Selecionar, com o objeto novo selecionado — a caixa de texto já
 * entra na edição. Toque (Android) funciona igual (o ponteiro é o mesmo).
 */
import type { Point, Rect } from '@vnbobo/format';
import {
  CLICK_SHAPE_PT,
  CLICK_TEXTBOX,
  dragBox,
  insertShape,
  lineBox,
  type InsertShapeArgs,
} from '../../doc/commands/insert.ts';
import { clearPreview, previewShape } from '../../insert/preview.ts';
import { customInsertOf, disarm, insertModeOf, type InsertMode } from '../../insert/tool.ts';
import { beginTextEdit } from '../../text/active.ts';
import type { CanvasApi, CanvasPointer, CanvasToolDef } from '../api.ts';
import { DRAG_THRESHOLD_PX } from './select.ts';

interface Session {
  start: Point;
  mode: InsertMode;
}

const sessions = new WeakMap<object, Session>();
const keyOf = (api: CanvasApi): object => api.env.store;

const isLine = (m: InsertMode): boolean => m.kind === 'shape' && (m.style === 'line' || m.style === 'arrow');

/** O que soltar em `p` cria (caixa + espelhos), ou `null` se ainda é um clique. */
function gestureBox(
  s: Session,
  p: CanvasPointer,
  scale: number,
): { box: Rect; flipH?: boolean; flipV?: boolean } | null {
  const moved = Math.hypot(p.x - s.start.x, p.y - s.start.y) * scale >= DRAG_THRESHOLD_PX;
  if (!moved) return null;
  if (isLine(s.mode)) return lineBox(s.start, p, p.shift);
  return { box: dragBox(s.start, p, { square: p.shift, fromCenter: p.ctrl }) };
}

/** Caixa do CLIQUE sem arrastar (canto no ponto, como o PowerPoint). */
function clickBox(mode: InsertMode, at: Point, api: CanvasApi): Rect {
  if (mode.kind === 'textbox') return { x: at.x, y: at.y, ...CLICK_TEXTBOX };
  if (mode.kind === 'custom') {
    const size = customInsertOf(api.env.store)?.clickSize ?? { w: 96, h: 48 };
    return { x: at.x, y: at.y, ...size };
  }
  if (isLine(mode)) return { x: at.x, y: at.y, w: CLICK_SHAPE_PT, h: 0 };
  return { x: at.x, y: at.y, w: CLICK_SHAPE_PT, h: CLICK_SHAPE_PT };
}

/** Cria o objeto do modo armado e volta para a Selecionar. */
function create(api: CanvasApi, mode: InsertMode, shape: { box: Rect; flipH?: boolean; flipV?: boolean }): void {
  const env = api.env;
  const st = env.store.getState();
  if (mode.kind === 'custom') {
    const spec = customInsertOf(env.store);
    disarm(env);
    spec?.create(env, shape.box);
    return;
  }
  disarm(env);
  if (mode.kind === 'draw') return;
  const args: InsertShapeArgs =
    mode.kind === 'textbox'
      ? {
          slide: api.slideId,
          geometry: { preset: 'rect' },
          box: { ...shape.box, h: Math.max(shape.box.h, CLICK_TEXTBOX.h) },
          style: 'textbox',
        }
      : {
          slide: api.slideId,
          geometry: { preset: mode.preset },
          box: shape.box,
          baseName: mode.name,
          ...(mode.style ? { style: mode.style } : {}),
          ...(shape.flipH ? { flipH: true } : {}),
          ...(shape.flipV ? { flipV: true } : {}),
        };
  if (!st.dispatch(insertShape, args)) return;
  const id = env.store.getState().selection.objects[0];
  env.store.getState().setView({ focus: 'canvas' });
  api.focus?.();
  if (mode.kind === 'textbox' && id) beginTextEdit(env.store, id, { mode: 'end' });
}

function preview(mode: InsertMode, shape: { box: Rect; flipH?: boolean; flipV?: boolean }): void {
  const geometry = mode.kind === 'shape' ? { preset: mode.preset } : { preset: 'rect' };
  previewShape(geometry, shape.box, shape);
}

export const TOOL: CanvasToolDef = {
  id: 'insert',
  cursor: 'crosshair',
  onPointerDown(p, api) {
    const mode = insertModeOf(api.env.store.getState().view);
    if (!mode || mode.kind === 'draw') {
      disarm(api.env);
      return;
    }
    // botão direito cancela a ferramenta (o menu de contexto vem depois, da Selecionar)
    if (p.button !== 0) {
      disarm(api.env);
      return;
    }
    sessions.set(keyOf(api), { start: { x: p.x, y: p.y }, mode });
  },
  onPointerMove(p, api) {
    const s = sessions.get(keyOf(api));
    if (!s) return;
    const shape = gestureBox(s, p, api.scale);
    if (shape) preview(s.mode, shape);
    else clearPreview();
  },
  onPointerUp(p, api) {
    const s = sessions.get(keyOf(api));
    sessions.delete(keyOf(api));
    clearPreview();
    if (!s) return;
    const shape = gestureBox(s, p, api.scale) ?? { box: clickBox(s.mode, s.start, api) };
    create(api, s.mode, shape);
  },
  onCancel(api) {
    sessions.delete(keyOf(api));
    clearPreview();
  },
};
