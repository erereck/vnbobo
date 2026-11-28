/**
 * Ferramenta CORTAR (Formato da Imagem › Cortar; dono: E05). Com `view.cropping` = uma imagem:
 * as 8 alças pretas mudam a parte visível (a imagem inteira fica parada, esmaecida em volta —
 * `layers/crop.tsx`), arrastar DENTRO da imagem desliza a imagem sob a caixa, e clicar FORA (ou
 * Esc/Enter) termina o corte e volta à ferramenta Selecionar (o clique vale para ela, como no
 * PowerPoint). Cada gesto = UM comando `cropImage` (corte + caixa numa entrada).
 */
import type { Insets, ObjectId, Point } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import { cropImage, placementOf } from '../../doc/commands/canvas.ts';
import type { CanvasApi, CanvasToolDef } from '../api.ts';
import { cropByHandle, cropByPan, fullFrame, NO_CROP } from '../crop.ts';
import { IDLE_GESTURE } from '../gesture.ts';
import { handleAt, handleLayout, resizeCursor } from '../handles.ts';
import { HANDLE_POS, locate, toLocal, type HandleId, type Located } from '../transform.ts';
import { DRAG_THRESHOLD_PX, TOOL as SELECT } from './select.ts';

type Session =
  | {
      kind: 'handle';
      id: ObjectId;
      loc: Located;
      crop: Insets;
      handle: HandleId;
      offset: Point;
      start: Point;
      release: () => void;
    }
  | { kind: 'pan'; id: ObjectId; loc: Located; crop: Insets; start: Point; release: () => void };

const sessions = new WeakMap<object, Session>();
const keyOf = (api: CanvasApi): object => api.gesture ?? api.env.store;

/** Entra no modo Cortar com a imagem `id` (Formato da Imagem › Cortar). */
export function startCropMode(env: EditorEnv, id: ObjectId): void {
  const st = env.store.getState();
  st.select({ objects: [id] });
  st.setView({ cropping: id, tool: 'crop', focus: 'canvas' });
}

/** Sai do modo Cortar (Esc, Enter, clique fora, o botão de novo). */
export function exitCropMode(env: EditorEnv): void {
  const st = env.store.getState();
  if (st.view.cropping !== null || st.view.tool === 'crop') st.setView({ cropping: null, tool: 'select' });
}

function target(api: CanvasApi): { id: ObjectId; loc: Located; crop: Insets } | null {
  const id = api.env.store.getState().view.cropping;
  const loc = id ? locate(api.slide.objects, id) : null;
  // travada (ela ou um grupo acima): não corta — o clique vale para a Selecionar
  if (!id || !loc || loc.object.kind !== 'image' || loc.object.locked || loc.ancestors.some((a) => a.locked)) {
    return null;
  }
  return { id, loc, crop: loc.object.image.crop ?? NO_CROP };
}

function preview(s: Session, p: Point) {
  const o = s.loc.object;
  const q = toLocal(s.loc.world, p) ?? { x: 0, y: 0 };
  if (s.kind === 'handle') {
    return cropByHandle(o, s.crop, s.handle, { x: q.x + s.offset.x, y: q.y + s.offset.y });
  }
  const q0 = toLocal(s.loc.world, s.start) ?? q;
  return { crop: cropByPan(o, s.crop, { x: q.x - q0.x, y: q.y - q0.y }), box: placementOf(o) };
}

export const TOOL: CanvasToolDef = {
  id: 'crop',
  onPointerDown(p, api) {
    const t = target(api);
    if (!t) {
      exitCropMode(api.env);
      SELECT.onPointerDown(p, api);
      return;
    }
    if (p.button !== 0) return;
    const o = t.loc.object;
    const hit = handleAt(handleLayout(t.loc.world, o, api.scale, { rotatable: false }), p, api.scale, p);
    if (hit && hit !== 'rotate') {
      const q = toLocal(t.loc.world, p) ?? { x: 0, y: 0 };
      const [hx, hy] = HANDLE_POS[hit];
      sessions.set(keyOf(api), {
        kind: 'handle',
        ...t,
        handle: hit,
        offset: { x: hx * o.w - q.x, y: hy * o.h - q.y },
        start: p,
        release: api.suspendRerender(),
      });
      api.gesture?.setState({ kind: 'crop', cursor: resizeCursor(t.loc.world, o, hit) });
      return;
    }
    const q = toLocal(t.loc.world, p);
    const f = fullFrame(o, t.crop);
    if (q && q.x >= f.x && q.y >= f.y && q.x <= f.x + f.w && q.y <= f.y + f.h) {
      sessions.set(keyOf(api), { kind: 'pan', ...t, start: p, release: api.suspendRerender() });
      api.gesture?.setState({ kind: 'crop', cursor: 'move' });
      return;
    }
    // clique fora da imagem: termina o corte e o clique vale para Selecionar
    exitCropMode(api.env);
    SELECT.onPointerDown(p, api);
  },
  onPointerMove(p, api) {
    const s = sessions.get(keyOf(api));
    if (!s) return;
    const r = preview(s, p);
    api.gesture?.setState({ kind: 'crop', crop: { id: s.id, crop: r.crop, box: r.box } });
  },
  onPointerUp(p, api) {
    const s = sessions.get(keyOf(api));
    if (!s) return;
    sessions.delete(keyOf(api));
    // clique sem arrastar (abaixo do limiar da Selecionar): nada a gravar
    const moved = Math.hypot(p.x - s.start.x, p.y - s.start.y) * api.scale >= DRAG_THRESHOLD_PX;
    if (moved) {
      const r = preview(s, p);
      api.env.store.getState().dispatch(cropImage, { slide: api.slideId, id: s.id, crop: r.crop, box: r.box });
    }
    s.release();
    api.gesture?.setState(IDLE_GESTURE);
  },
  onCancel(api) {
    const s = sessions.get(keyOf(api));
    sessions.delete(keyOf(api));
    s?.release();
    api.gesture?.setState(IDLE_GESTURE);
  },
  onHover(p, api) {
    const t = target(api);
    let cursor: string | null = null;
    if (t) {
      const hit = handleAt(handleLayout(t.loc.world, t.loc.object, api.scale, { rotatable: false }), p, api.scale, p);
      if (hit && hit !== 'rotate') cursor = resizeCursor(t.loc.world, t.loc.object, hit);
      else {
        const q = toLocal(t.loc.world, p);
        const f = fullFrame(t.loc.object, t.crop);
        if (q && q.x >= f.x && q.y >= f.y && q.x <= f.x + f.w && q.y <= f.y + f.h) cursor = 'move';
      }
    }
    if (api.gesture && api.gesture.getState().cursor !== cursor) api.gesture.setState({ cursor });
  },
};
