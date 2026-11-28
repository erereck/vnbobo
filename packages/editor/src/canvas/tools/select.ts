/**
 * Ferramenta SELECIONAR (padrão; dono: E05 — docs/EDITOR.md §3.4/§5). Como no PowerPoint:
 *
 * - clique seleciona (o grupo primeiro; 2º clique ENTRA no grupo; Shift/Ctrl soma/tira); clique
 *   no vazio limpa; botão direito seleciona o que está embaixo (para o menu de contexto);
 * - ARRASTAR um objeto move a seleção (Shift = só na horizontal/vertical, Ctrl = cópia, Alt =
 *   sem encaixe); arrastar no vazio = LAÇO (pega os objetos inteiros dentro; Shift/Ctrl soma);
 * - ALÇAS: 8 de tamanho (Shift = proporção nos cantos — imagens sempre, como o "Bloquear
 *   proporção" do PowerPoint —, Ctrl = a partir do centro; passar do lado oposto espelha) e a de
 *   rotação (Shift = passos de 15°). Com vários selecionados, todos acompanham a alça puxada,
 *   cada um no próprio referencial;
 * - LOSANGO amarelo (presets com ajuste — balão de fala, canto arredondado, ponta de seta…):
 *   arrastar muda o ajuste (`setAdjust`), com o contorno novo de prévia;
 * - objeto TRAVADO seleciona mas não se move nem mostra alças;
 * - duplo clique numa forma = editar o texto no lugar (`view.editingText`, gancho do E09 — só
 *   quando a camada `text` existe).
 *
 * Durante o gesto: prévia no slide montado (`api.preview` → `setVisual`) e no estado do gesto
 * (contorno/alças acompanham), com o re-render SUSPENSO; no fim, UM comando
 * (`transformOnCanvas`). Nada vai para o store do documento a cada movimento.
 */
import {
  applyToPoint,
  invert,
  multiply,
  objectMatrix,
  type Matrix2D,
  type ObjectId,
  type Placement,
  type Point,
  type SceneObject,
} from '@vnbobo/format';
import type { VisualState } from '@vnbobo/render';
import {
  groupScale,
  placementOf,
  roundPt,
  setAdjust,
  transformOnCanvas,
  type CanvasTransform,
} from '../../doc/commands/canvas.ts';
import { placementFromMatrix } from '../../doc/commands/objects.ts';
import { solveAdjust } from '../adjust.ts';
import {
  canvasExt,
  collectSnaps,
  SNAP_THRESHOLD_PX,
  type CanvasApi,
  type CanvasPointer,
  type CanvasSnapDef,
  type CanvasToolDef,
} from '../api.ts';
import { createGestureStore, IDLE_GESTURE, type GestureState, type GestureStore, type SnapGuide } from '../gesture.ts';
import { adjustAt, adjustLayout, handleAt, handleLayout, resizeCursor, ROTATE_CURSOR } from '../handles.ts';
import { paintedAt, STROKE_PICK_TOLERANCE_PT } from '../painted.ts';
import { addExclusive, objectsInRect, openGroups, outermost, pickLeaf, pickObject, type PickOptions } from '../pick.ts';
import {
  angleDelta,
  angleOf,
  HANDLE_POS,
  boundsOf,
  centerOf,
  constrainAxis,
  cornersOf,
  isCorner,
  linear,
  locate,
  moved,
  rectFrom,
  resizeByFactors,
  resizeFromPointer,
  rotated,
  toLocal,
  type HandleId,
  type Located,
} from '../transform.ts';

/** Movimento mínimo (px de tela) para um clique virar arrasto. */
export const DRAG_THRESHOLD_PX = 3;
/** Tolerância (px de tela) para pegar o contorno de formas finas. */
export const STROKE_PICK_PX = 4;

/**
 * Encaixes (`src/canvas/snap*.ts`, E06) lidos na 1ª vez que o gesto precisa, NÃO no carregamento: o `api.ts` importa
 * as camadas (que importam esta ferramenta) antes do glob dos encaixes, e ler no carregamento dava "Cannot access …
 * before initialization" com qualquer `snap*.ts` presente (pedido 1 do E06, aplicado pelo arquiteto na W6).
 */
let snaps: CanvasSnapDef[] | null = null;
const SNAPS = (): CanvasSnapDef[] => (snaps ??= collectSnaps());

interface Item {
  id: ObjectId;
  loc: Located;
}

type Session =
  | { kind: 'pending'; start: Point; ids: readonly ObjectId[]; click: (() => void) | null }
  | { kind: 'blocked' }
  | { kind: 'lasso'; start: Point; base: readonly ObjectId[] }
  | { kind: 'move'; start: Point; items: Item[]; release: () => void }
  | {
      kind: 'resize';
      handle: HandleId;
      grabbed: Item;
      /** Alça (local) − mouse (local) no início: a alça não "pula" para o mouse. */
      offset: Point;
      startHandle: Point;
      start: Point;
      items: Item[];
      release: () => void;
    }
  | { kind: 'rotate'; center: Point; a0: number; items: Item[]; release: () => void }
  | { kind: 'adjust'; item: Item; index: number; offset: Point; release: () => void };

const sessions = new WeakMap<object, Session>();
const fallbackGestures = new WeakMap<object, GestureStore>();

function gestureOf(api: CanvasApi): GestureStore {
  if (api.gesture) return api.gesture;
  let g = fallbackGestures.get(api.env.store);
  if (!g) fallbackGestures.set(api.env.store, (g = createGestureStore()));
  return g;
}

const keyOf = (api: CanvasApi): object => api.gesture ?? api.env.store;

/** Palco com um gesto em andamento (Esc cancela — `canvas.commands.ts`). */
let active: CanvasApi | null = null;

function begin(api: CanvasApi, s: Session): void {
  sessions.set(keyOf(api), s);
  active = api;
}

/** Há um gesto (arrastar, alça, laço) em andamento no palco? */
export function canvasGestureActive(): boolean {
  return active !== null && sessions.has(keyOf(active));
}

/** Cancela o gesto em andamento (Esc): a prévia sai e nada é gravado. */
export function cancelCanvasGesture(): boolean {
  if (!active || !sessions.has(keyOf(active))) return false;
  cancel(active);
  return true;
}

function setGesture(api: CanvasApi, patch: Partial<GestureState>): void {
  gestureOf(api).setState(patch);
}

/** Opções de clique do palco: ocultos com "Mostrar Objetos Ocultos"; geometria pintada. */
export function pickOptions(api: CanvasApi, enter: ObjectId | null): PickOptions {
  const tol = Math.max(STROKE_PICK_TOLERANCE_PT, STROKE_PICK_PX / api.scale);
  return {
    enter,
    includeHidden: api.env.store.getState().view.showHidden,
    painted: (o, x, y) => paintedAt(o, x, y, tol),
    strokeTolerance: tol,
  };
}

/**
 * Objeto no ponto NO NÍVEL da seleção (PowerPoint): com um só selecionado, o 2º clique entra no
 * grupo dele; com filhos de um grupo selecionados (um ou vários), o clique pega os irmãos deles
 * — Shift+clique num 3º filho soma o FILHO, arrastar um dos filhos arrasta os filhos.
 */
export function pickAt(api: CanvasApi, p: Point, selected: readonly ObjectId[]): ObjectId | null {
  const objects = api.slide.objects;
  return pickObject(objects, p.x, p.y, {
    ...pickOptions(api, selected.length === 1 ? (selected[0] ?? null) : null),
    open: openGroups(objects, selected),
  });
}

function isDescendant(objects: readonly SceneObject[], ancestor: ObjectId, id: ObjectId): boolean {
  const loc = locate(objects, id);
  return !!loc && loc.ancestors.some((a) => a.id === ancestor);
}

/** Travado: ele ou um grupo acima dele. */
const lockedLoc = (loc: Located): boolean => !!loc.object.locked || loc.ancestors.some((a) => a.locked);

/**
 * Os selecionados que o gesto mexe: sem um filho cujo grupo também está na lista (mexeria duas
 * vezes — `outermost`) e sem os travados (ele ou um grupo acima), que só são contados.
 */
function itemsOf(api: CanvasApi, ids: readonly ObjectId[]): { items: Item[]; locked: number } {
  const items: Item[] = [];
  let locked = 0;
  for (const id of outermost(api.slide.objects, ids)) {
    const loc = locate(api.slide.objects, id);
    if (!loc) continue;
    if (lockedLoc(loc)) locked++;
    else items.push({ id, loc });
  }
  return { items, locked };
}

const dist = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

// ---------------------------------------------------------------------------
// Começo dos gestos
// ---------------------------------------------------------------------------

function blockedByLock(api: CanvasApi): void {
  api.env.store
    .getState()
    .notify('info', 'Objeto bloqueado: destrave no Painel de Seleção para mover ou redimensionar.');
}

function startMove(api: CanvasApi, ids: readonly ObjectId[], start: Point): Session {
  const { items, locked } = itemsOf(api, ids);
  if (!items.length) {
    if (locked) blockedByLock(api);
    return { kind: 'blocked' };
  }
  return { kind: 'move', start, items, release: api.suspendRerender() };
}

function startResize(api: CanvasApi, grabbed: Item, handle: HandleId, p: Point): Session {
  const ids = api.env.store.getState().selection.objects;
  const { items } = itemsOf(api, ids);
  const o = grabbed.loc.object;
  const local = toLocal(grabbed.loc.world, p) ?? { x: 0, y: 0 };
  const hx = HANDLE_POS[handle][0] * o.w;
  const hy = HANDLE_POS[handle][1] * o.h;
  const startHandle = applyToPoint(grabbed.loc.world, { x: hx, y: hy });
  setGesture(api, { kind: 'resize', cursor: resizeCursor(grabbed.loc.world, o, handle) });
  return {
    kind: 'resize',
    handle,
    grabbed,
    offset: { x: hx - local.x, y: hy - local.y },
    startHandle,
    start: p,
    items: items.some((i) => i.id === grabbed.id) ? items : [grabbed, ...items],
    release: api.suspendRerender(),
  };
}

function startRotate(api: CanvasApi, grabbed: Item, p: Point): Session {
  const { items } = itemsOf(api, api.env.store.getState().selection.objects);
  const center = centerOf(grabbed.loc.world, grabbed.loc.object);
  setGesture(api, { kind: 'rotate', cursor: ROTATE_CURSOR });
  return {
    kind: 'rotate',
    center,
    a0: angleOf(center, p),
    items: items.some((i) => i.id === grabbed.id) ? items : [grabbed, ...items],
    release: api.suspendRerender(),
  };
}

/** Losango sob o mouse (só com UM objeto selecionado, como no PowerPoint). */
function adjustHit(api: CanvasApi, item: Item, p: Point): { index: number; local: Point } | null {
  const layout = adjustLayout(item.loc.world, item.loc.object);
  const index = adjustAt(layout, p, api.scale);
  const a = index === null ? undefined : layout.find((l) => l.index === index);
  return a ? { index: a.index, local: a.local } : null;
}

function startAdjust(api: CanvasApi, item: Item, hit: { index: number; local: Point }, p: Point): Session {
  const local = toLocal(item.loc.world, p) ?? hit.local;
  setGesture(api, { kind: 'adjust', cursor: 'pointer' });
  return {
    kind: 'adjust',
    item,
    index: hit.index,
    offset: { x: hit.local.x - local.x, y: hit.local.y - local.y },
    release: api.suspendRerender(),
  };
}

function adjustResult(s: Extract<Session, { kind: 'adjust' }>, p: Point): Record<string, number> {
  const o = s.item.loc.object;
  const q = toLocal(s.item.loc.world, p) ?? { x: 0, y: 0 };
  const geometry = 'geometry' in o ? o.geometry : undefined;
  return solveAdjust(geometry, o.w, o.h, s.index, { x: q.x + s.offset.x, y: q.y + s.offset.y });
}

/**
 * Duplo clique numa forma (também dentro de grupos aninhados): seleciona a FOLHA no ponto. Quem
 * entra na edição de texto é a camada `text` do E09 (o `dblclick` que vem logo depois, com o
 * cursor no ponto clicado — `beginTextEdit`); sem essa camada o duplo clique é um clique comum.
 */
function doubleClick(api: CanvasApi, p: CanvasPointer): boolean {
  if (!api.hasLayer?.('text')) return false;
  const leaf = pickLeaf(api.slide.objects, p.x, p.y, pickOptions(api, null));
  const loc = leaf ? locate(api.slide.objects, leaf) : null;
  if (!leaf || !loc || loc.object.kind !== 'shape' || loc.object.locked) return false;
  const st = api.env.store.getState();
  if (st.selection.objects.length !== 1 || st.selection.objects[0] !== leaf) st.select({ objects: [leaf] });
  return true;
}

// ---------------------------------------------------------------------------
// Prévia
// ---------------------------------------------------------------------------

function snapMove(api: CanvasApi, items: Item[], d: Point, alt: boolean): { d: Point; guides: readonly SnapGuide[] } {
  if (alt || !SNAPS().length) return { d, guides: [] };
  const pts = items.flatMap((i) => cornersOf(i.loc.world, i.loc.object.w, i.loc.object.h));
  const b0 = boundsOf(pts);
  const ctx = {
    slide: api.slide,
    stage: {
      w: api.env.store.getState().doc?.project.stage?.w ?? 960,
      h: api.env.store.getState().doc?.project.stage?.h ?? 540,
    },
    moving: new Set(items.map((i) => i.id)),
    bounds: { ...b0, x: b0.x + d.x, y: b0.y + d.y },
    delta: d,
    thresholdPt: SNAP_THRESHOLD_PX / api.scale,
  };
  for (const s of SNAPS()) {
    const r = s.snapMove?.(ctx);
    if (r) return { d: r.delta, guides: r.guides };
  }
  return { d, guides: [] };
}

function moveResult(api: CanvasApi, s: Extract<Session, { kind: 'move' }>, p: CanvasPointer) {
  let d = { x: p.x - s.start.x, y: p.y - s.start.y };
  if (p.shift) d = constrainAxis(d);
  const snapped = snapMove(api, s.items, d, p.alt);
  d = snapped.d;
  const preview = new Map<ObjectId, Placement>();
  for (const i of s.items) preview.set(i.id, { ...placementOf(i.loc.object), ...moved(i.loc.object, i.loc.parent, d) });
  return { d, preview, copy: p.ctrl, guides: snapped.guides };
}

function resizeResult(api: CanvasApi, s: Extract<Session, { kind: 'resize' }>, p: CanvasPointer) {
  const o = s.grabbed.loc.object;
  let guides: readonly SnapGuide[] = [];
  let hp = { x: s.startHandle.x + (p.x - s.start.x), y: s.startHandle.y + (p.y - s.start.y) };
  if (!p.alt && SNAPS().length) {
    const st = api.env.store.getState();
    const [hx, hy] = [
      s.handle.includes('w') || s.handle.includes('e'),
      s.handle.includes('n') || s.handle.includes('s'),
    ];
    const m = s.grabbed.loc.world;
    const aligned = Math.abs(m[1]) < 1e-9 && Math.abs(m[2]) < 1e-9;
    if (aligned) {
      for (const snap of SNAPS()) {
        const r = snap.snapPoint?.({
          slide: api.slide,
          stage: { w: st.doc?.project.stage?.w ?? 960, h: st.doc?.project.stage?.h ?? 540 },
          moving: new Set(s.items.map((i) => i.id)),
          point: hp,
          axes: { x: hx, y: hy },
          thresholdPt: SNAP_THRESHOLD_PX / api.scale,
        });
        if (r) {
          hp = r.point;
          guides = r.guides;
          break;
        }
      }
    }
  }
  const local = toLocal(s.grabbed.loc.world, hp) ?? { x: 0, y: 0 };
  const proportional = p.shift || (o.kind === 'image' && isCorner(s.handle));
  const r = resizeFromPointer(o, s.handle, local, { proportional, fromCenter: p.ctrl });
  const preview = new Map<ObjectId, Placement>();
  for (const i of s.items) {
    preview.set(
      i.id,
      i.id === s.grabbed.id ? r.placement : resizeByFactors(i.loc.object, s.handle, r.fx, r.fy, p.ctrl),
    );
  }
  return { preview, guides };
}

function rotateResult(s: Extract<Session, { kind: 'rotate' }>, p: CanvasPointer) {
  const delta = angleDelta(s.a0, angleOf(s.center, p));
  const preview = new Map<ObjectId, Placement>();
  for (const i of s.items) {
    const o = i.loc.object;
    const rot = rotated(o, i.loc.parent, delta, p.shift);
    const next = placementOf(o);
    if (rot) next.rot = rot;
    else delete next.rot;
    preview.set(i.id, next);
  }
  return { preview };
}

/** `setVisual` que leva `o` (no pai de matriz `parent`, como está montado) até a colocação `p`. */
function visualTo(o: Placement, parent: Matrix2D, p: Placement): Partial<VisualState> {
  const c0 = applyToPoint(objectMatrix(o), { x: o.w / 2, y: o.h / 2 });
  const c1 = { x: p.x + p.w / 2, y: p.y + p.h / 2 };
  const t = applyToPoint(linear(parent), { x: c1.x - c0.x, y: c1.y - c0.y });
  const sign = (a: boolean | undefined, b: boolean | undefined): number => ((a ?? false) === (b ?? false) ? 1 : -1);
  return {
    tx: t.x,
    ty: t.y,
    sx: (o.w > 0 ? p.w / o.w : 1) * sign(o.flipH, p.flipH),
    sy: (o.h > 0 ? p.h / o.h : 1) * sign(o.flipV, p.flipV),
    rot: (p.rot ?? 0) - (o.rot ?? 0),
  };
}

/** `setVisual` que leva o objeto montado da pose do documento até a prévia `p`. */
export function previewVisual(loc: Located, p: Placement): Partial<VisualState> {
  return visualTo(loc.object, loc.parent, p);
}

/** Teto de folhas da prévia EXATA de um grupo redimensionado (acima dele, a escala do grupo inteiro). */
export const EXACT_GROUP_PREVIEW_MAX_LEAVES = 64;

/**
 * Prévia de um GRUPO redimensionado igual ao que vai ser gravado. O comando escala x/w e y/h de
 * cada descendente e mantém a rotação deles (convenção do importador, `scaledCopy`); um
 * `setVisual` não uniforme no grupo inteiro DEFORMARIA um filho girado (o paralelogramo que pula
 * ~1,8 px ao soltar — revisão do E05). Aqui o grupo (e os grupos aninhados) ficam parados e cada
 * FOLHA vai da pose do documento até a pose gravada, no referencial do pai como está montado (os
 * grupos são matrizes RÍGIDAS — FORMATO §2.2 —, então a pose gravada vira uma colocação comum).
 *
 * `null` = a escala do grupo inteiro já é exata (proporcional, ou nenhum descendente girado fora
 * de 0°/180° — a caixa escalada continua um retângulo alinhado), o grupo (ou um aninhado) é pintado
 * pela imagem pronta (`raster` válido) ou tem folhas demais (`EXACT_GROUP_PREVIEW_MAX_LEAVES`: o custo de
 * pintura de dezenas de `setVisual` por quadro — a prévia volta à aproximação).
 */
export function groupResizeVisuals(loc: Located, p: Placement): Map<ObjectId, Partial<VisualState>> | null {
  const g = loc.object;
  if (g.kind !== 'group' || !g.children.length || (g.raster && !g.raster.stale)) return null;
  const { sx, sy } = groupScale(g, p);
  if (Math.abs(sx - sy) < 1e-9) return null;
  let leaves = 0;
  let turned = false;
  let painted = false; // grupo aninhado pintado pela imagem pronta: as folhas dele não aparecem
  const scan = (list: readonly SceneObject[]): void => {
    for (const c of list) {
      if ((c.rot ?? 0) % 180 !== 0) turned = true;
      if (c.kind !== 'group') leaves++;
      else if (c.raster && !c.raster.stale) painted = true;
      else scan(c.children);
    }
  };
  scan(g.children);
  if (!turned || painted || leaves > EXACT_GROUP_PREVIEW_MAX_LEAVES) return null;
  const out = new Map<ObjectId, Partial<VisualState>>();
  const walk = (list: readonly SceneObject[], oldParent: Matrix2D, newParent: Matrix2D): void => {
    let inv: Matrix2D;
    try {
      inv = invert(oldParent);
    } catch {
      return;
    }
    for (const c of list) {
      const s = {
        ...placementOf(c),
        x: roundPt(c.x * sx),
        y: roundPt(c.y * sy),
        w: roundPt(c.w * sx),
        h: roundPt(c.h * sy),
      };
      const next = multiply(newParent, objectMatrix(s));
      if (c.kind === 'group') {
        walk(c.children, multiply(oldParent, objectMatrix(c)), next);
        continue;
      }
      // a pose gravada no referencial do pai MONTADO (que não se mexe na prévia)
      const lp = placementFromMatrix(multiply(inv, next), s.w, s.h, c);
      const target: Placement = { x: lp.x, y: lp.y, w: s.w, h: s.h };
      if (lp.rot) target.rot = lp.rot;
      if (lp.flipH) target.flipH = true;
      if (lp.flipV) target.flipV = true;
      out.set(c.id, visualTo(c, oldParent, target));
    }
  };
  walk(g.children, loc.world, multiply(loc.parent, objectMatrix(p)));
  return out;
}

function showPreview(api: CanvasApi, items: Item[], preview: ReadonlyMap<ObjectId, Placement>, copy: boolean): void {
  if (copy) {
    api.clearPreview?.();
    return;
  }
  const visuals = new Map<ObjectId, Partial<VisualState>>();
  for (const i of items) {
    const p = preview.get(i.id);
    if (!p) continue;
    const o = i.loc.object;
    const exact = o.kind === 'group' && (p.w !== o.w || p.h !== o.h) ? groupResizeVisuals(i.loc, p) : null;
    if (exact) for (const [id, v] of exact) visuals.set(id, v);
    else visuals.set(i.id, previewVisual(i.loc, p));
  }
  api.preview?.(visuals);
}

function transformsOf(items: Item[], preview: ReadonlyMap<ObjectId, Placement>): CanvasTransform[] {
  const out: CanvasTransform[] = [];
  for (const i of items) {
    const p = preview.get(i.id);
    if (!p) continue;
    out.push({ id: i.id, x: p.x, y: p.y, w: p.w, h: p.h, rot: p.rot ?? 0, flipH: !!p.flipH, flipV: !!p.flipV });
  }
  return out;
}

function end(api: CanvasApi): void {
  sessions.delete(keyOf(api));
  if (active === api) active = null;
  setGesture(api, IDLE_GESTURE);
}

function finish(api: CanvasApi, s: { release: () => void }, cmd: () => boolean): void {
  const ok = cmd();
  s.release();
  // comando recusado/sem efeito: o slide não remonta — a prévia sai na mão
  if (!ok) api.clearPreview?.();
  end(api);
}

// ---------------------------------------------------------------------------
// A ferramenta
// ---------------------------------------------------------------------------

function cancel(api: CanvasApi): void {
  const s = sessions.get(keyOf(api));
  if (s && 'release' in s) {
    api.clearPreview?.();
    s.release();
  }
  end(api);
}

export const TOOL: CanvasToolDef = {
  id: 'select',
  onPointerDown(p, api) {
    if (sessions.has(keyOf(api))) cancel(api);
    const st = api.env.store.getState();
    if (st.view.editingText) {
      // clique fora do texto em edição: sai da edição (o E09 descarrega no flush)
      st.flushPending();
      st.setView({ editingText: null });
    }
    if (st.view.focus !== 'canvas') st.setView({ focus: 'canvas' });
    api.focus?.();
    if (p.button === 1) return;
    const objects = api.slide.objects;
    const selected = st.selection.objects;
    const marquee = canvasExt(st.view).marqueeOnly;
    const mod = p.shift || p.ctrl;
    // 1) losango de ajuste (um objeto só), depois as alças (rotação primeiro: fica fora da caixa)
    if (p.button === 0 && !marquee && selected.length === 1) {
      const id = selected[0] as ObjectId;
      const loc = locate(objects, id);
      if (loc && !lockedLoc(loc)) {
        const hit = adjustHit(api, { id, loc }, p);
        if (hit) return void begin(api, startAdjust(api, { id, loc }, hit, p));
      }
    }
    if (p.button === 0 && !marquee) {
      for (const id of outermost(objects, selected)) {
        const loc = locate(objects, id);
        if (!loc || lockedLoc(loc)) continue;
        const hit = handleAt(handleLayout(loc.world, loc.object, api.scale), p, api.scale, p);
        if (hit === 'rotate') return void begin(api, startRotate(api, { id, loc }, p));
        if (hit) return void begin(api, startResize(api, { id, loc }, hit, p));
      }
    }
    // 2) "Selecionar Objetos": arrastar sempre faz laço
    if (marquee && p.button === 0) {
      if (!mod) st.select({ objects: [] });
      begin(api, { kind: 'lasso', start: p, base: mod ? selected : [] });
      return;
    }
    // 3) duplo clique = editar texto (E09)
    if (p.detail >= 2 && p.button === 0 && !mod && doubleClick(api, p)) return;
    // 4) clique num objeto ou no vazio
    const hit = pickAt(api, p, selected);
    if (!hit) {
      if (!mod) st.select({ objects: [] });
      if (p.button === 0) begin(api, { kind: 'lasso', start: p, base: mod ? selected : [] });
      return;
    }
    if (p.button !== 0) {
      // botão direito: o menu de contexto é do que está embaixo
      if (!selected.includes(hit)) st.select({ objects: [hit] });
      return;
    }
    let ids: readonly ObjectId[];
    let click: (() => void) | null = null;
    if (selected.includes(hit)) {
      ids = selected;
      if (mod) click = () => st.select({ objects: selected.filter((x) => x !== hit) });
      else if (selected.length > 1) click = () => st.select({ objects: [hit] });
    } else if (selected.some((s) => isDescendant(objects, s, hit))) {
      // 2º clique dentro do grupo selecionado: arrastar move o GRUPO; soltar sem arrastar entra nele
      ids = selected;
      click = () => st.select({ objects: [hit] });
    } else {
      // somar tira o grupo-pai e os filhos do clicado: nunca um objeto junto com um grupo acima dele
      ids = mod ? addExclusive(objects, selected, hit) : [hit];
      st.select({ objects: ids });
    }
    begin(api, { kind: 'pending', start: p, ids, click });
  },

  onPointerMove(p, api) {
    const key = keyOf(api);
    let s = sessions.get(key);
    if (!s) return;
    if (s.kind === 'pending') {
      if (dist(p, s.start) * api.scale < DRAG_THRESHOLD_PX) return;
      s = startMove(api, s.ids, s.start);
      begin(api, s);
    }
    switch (s.kind) {
      case 'move': {
        const r = moveResult(api, s, p);
        showPreview(api, s.items, r.preview, r.copy);
        setGesture(api, {
          kind: 'move',
          preview: r.preview,
          copy: r.copy,
          guides: r.guides,
          cursor: r.copy ? 'copy' : 'move',
        });
        return;
      }
      case 'resize': {
        const r = resizeResult(api, s, p);
        showPreview(api, s.items, r.preview, false);
        setGesture(api, { kind: 'resize', preview: r.preview, guides: r.guides });
        return;
      }
      case 'rotate': {
        const r = rotateResult(s, p);
        showPreview(api, s.items, r.preview, false);
        setGesture(api, { kind: 'rotate', preview: r.preview });
        return;
      }
      case 'lasso':
        setGesture(api, { kind: 'lasso', lasso: rectFrom(s.start, p) });
        return;
      case 'adjust': {
        const o = s.item.loc.object;
        const geometry = 'geometry' in o ? o.geometry : undefined;
        const base = geometry && 'preset' in geometry ? (geometry.adjust ?? {}) : {};
        setGesture(api, { kind: 'adjust', adjust: { id: s.item.id, adjust: { ...base, ...adjustResult(s, p) } } });
        return;
      }
      default:
        return;
    }
  },

  onPointerUp(p, api) {
    const s = sessions.get(keyOf(api));
    if (!s) return;
    const st = api.env.store.getState();
    const slide = api.slideId;
    switch (s.kind) {
      case 'pending':
        s.click?.();
        end(api);
        return;
      case 'move': {
        const r = moveResult(api, s, p);
        if (r.d.x === 0 && r.d.y === 0) return finish(api, s, () => false);
        const label = r.copy ? (s.items.length > 1 ? 'Copiar objetos' : 'Copiar objeto') : undefined;
        return finish(api, s, () =>
          st.dispatch(transformOnCanvas, {
            slide,
            items: s.items.map((i) => {
              const q = r.preview.get(i.id) as Placement;
              return { id: i.id, x: q.x, y: q.y };
            }),
            ...(r.copy ? { copy: true } : {}),
            ...(label ? { label } : {}),
          }),
        );
      }
      case 'resize': {
        const r = resizeResult(api, s, p);
        return finish(api, s, () =>
          st.dispatch(transformOnCanvas, { slide, items: transformsOf(s.items, r.preview), label: 'Redimensionar' }),
        );
      }
      case 'rotate': {
        const r = rotateResult(s, p);
        return finish(api, s, () =>
          st.dispatch(transformOnCanvas, { slide, items: transformsOf(s.items, r.preview), label: 'Girar' }),
        );
      }
      case 'adjust': {
        const adjust = adjustResult(s, p);
        return finish(
          api,
          s,
          () => Object.keys(adjust).length > 0 && st.dispatch(setAdjust, { slide, id: s.item.id, adjust }),
        );
      }
      case 'lasso': {
        const rect = rectFrom(s.start, p);
        if (rect.w * api.scale >= DRAG_THRESHOLD_PX || rect.h * api.scale >= DRAG_THRESHOLD_PX) {
          const inside = objectsInRect(api.slide.objects, rect, { includeHidden: st.view.showHidden });
          // Shift+laço em volta do grupo de um filho selecionado: fica o grupo
          st.select({ objects: outermost(api.slide.objects, [...s.base, ...inside]) });
        }
        end(api);
        return;
      }
      default:
        end(api);
    }
  },

  onCancel: cancel,

  onHover(p, api) {
    if (sessions.has(keyOf(api))) return;
    const st = api.env.store.getState();
    let cursor: string | null = null;
    if (!canvasExt(st.view).marqueeOnly) {
      const sel = st.selection.objects;
      const only = sel.length === 1 ? sel[0] : undefined;
      const one = only ? locate(api.slide.objects, only) : null;
      if (one && !lockedLoc(one) && only && adjustHit(api, { id: only, loc: one }, p)) cursor = 'pointer';
      for (const id of cursor ? [] : outermost(api.slide.objects, sel)) {
        const loc = locate(api.slide.objects, id);
        if (!loc || lockedLoc(loc)) continue;
        const hit = handleAt(handleLayout(loc.world, loc.object, api.scale), p, api.scale, p);
        if (hit === 'rotate') cursor = ROTATE_CURSOR;
        else if (hit) cursor = resizeCursor(loc.world, loc.object, hit);
        if (cursor) break;
      }
      if (!cursor && sel.length) {
        // o objeto que o clique pegaria: selecionado (ou dentro de um grupo selecionado) = mover
        const hit = pickAt(api, p, sel);
        const loc = hit ? locate(api.slide.objects, hit) : null;
        if (hit && loc && !lockedLoc(loc) && sel.some((s) => s === hit || isDescendant(api.slide.objects, s, hit)))
          cursor = 'move';
      }
    } else cursor = 'crosshair';
    if (gestureOf(api).getState().cursor !== cursor) setGesture(api, { cursor });
  },
};

/** Matriz no slide de uma colocação de prévia (pai × colocação) — camadas. */
export const previewWorld = (loc: Located, p: Placement) => multiply(loc.parent, objectMatrix(p));
