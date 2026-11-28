/**
 * Seleção por clique no palco (puro; docs/EDITOR.md §5.4). NÃO é o teste de toque do jogo
 * (`SlideView.hitTest` procura INTERAÇÃO e devolve null sem ela): no editor qualquer objeto
 * visível é selecionável. Regra do PowerPoint: o 1º clique pega o objeto de NÍVEL MAIS ALTO
 * (o grupo); clicar de novo dentro do grupo selecionado entra nele (`enter`).
 *
 * Área: a caixa do objeto transformada (rotação/espelho/grupos — FORMATO §2.2) e, com
 * `painted`, a GEOMETRIA PINTADA (`painted.ts`: o miolo vazio de uma forma sem preenchimento não
 * pega; fora da elipse não pega). Sem `painted` (ou quando ele não sabe dizer), a caixa.
 */
import {
  applyToPoint,
  invert,
  IDENTITY,
  multiply,
  objectMatrix,
  transformedBounds,
  type Matrix2D,
  type ObjectId,
  type Rect,
  type SceneObject,
} from '@vnbobo/format';

/** Área pintada no ponto local (pré-espelho) do objeto; `null` = decidir pela caixa. */
export type PaintedTest = (o: SceneObject, x: number, y: number) => boolean | null;

export interface PickOptions {
  /** Grupo já selecionado: o clique procura DENTRO dele (2º clique do PowerPoint). */
  enter?: ObjectId | null;
  /**
   * Grupos "abertos" (`openGroups` da seleção): grupos que contêm algum objeto selecionado. O
   * clique procura no nível dos selecionados — com dois filhos de um grupo selecionados, clicar
   * num terceiro filho pega o FILHO, não o grupo (PowerPoint).
   */
  open?: ReadonlySet<ObjectId>;
  /** Incluir objetos ocultos (`hidden`) — "Mostrar ocultos" (padrão false). */
  includeHidden?: boolean;
  /** Ignorar travados (padrão false: travado seleciona, mas não move). */
  skipLocked?: boolean;
  /** Refinamento pela geometria pintada (`painted.ts`). */
  painted?: PaintedTest;
  /** Tolerância (pt) para pegar o contorno — a mesma passada ao `painted` (alarga a caixa). */
  strokeTolerance?: number;
}

/** Folga (pt) da caixa para linhas/formas finas (w ou h = 0). */
export const PICK_BOX_TOLERANCE_PT = 2;

function inside(m: Matrix2D, o: SceneObject, x: number, y: number, opts: PickOptions): boolean {
  let inv: Matrix2D;
  try {
    inv = invert(m);
  } catch {
    return false;
  }
  const p = applyToPoint(inv, { x, y });
  // o contorno grosso passa da caixa (metade da espessura para fora), e a tolerância do traço também
  const line = 'line' in o && o.line ? Math.max(o.line.width / 2, opts.strokeTolerance ?? 0) : 0;
  const tol = Math.max(PICK_BOX_TOLERANCE_PT, line);
  if (!(p.x >= -tol && p.y >= -tol && p.x <= o.w + tol && p.y <= o.h + tol)) return false;
  const painted = opts.painted?.(o, p.x, p.y);
  return painted ?? true;
}

function hitsSubtree(o: SceneObject, parent: Matrix2D, x: number, y: number, opts: PickOptions): boolean {
  if (o.hidden && !opts.includeHidden) return false;
  const m = multiply(parent, objectMatrix(o));
  if (o.kind === 'group') {
    // grupo com imagem pronta válida é pintado inteiro (como no render)
    if (o.raster && !o.raster.stale && opts.painted) return inside(m, o, x, y, opts);
    return o.children.some((c) => hitsSubtree(c, m, x, y, opts));
  }
  return inside(m, o, x, y, opts);
}

/** Objeto de cima no ponto (pt do palco), no nível certo. */
export function pickObject(
  objects: readonly SceneObject[],
  x: number,
  y: number,
  opts: PickOptions = {},
  parent: Matrix2D = IDENTITY,
): ObjectId | null {
  for (let i = objects.length - 1; i >= 0; i--) {
    const o = objects[i] as SceneObject;
    if (opts.skipLocked && o.locked) continue;
    if (!hitsSubtree(o, parent, x, y, opts)) continue;
    if (o.kind === 'group' && opts.enter && containsId(o, opts.enter)) {
      const m = multiply(parent, objectMatrix(o));
      // 2º clique no grupo selecionado: o filho no ponto; seleção mais funda: continua descendo
      const inner =
        o.id === opts.enter
          ? pickObject(o.children, x, y, { ...opts, enter: null }, m)
          : pickObject(o.children, x, y, opts, m);
      return inner ?? o.id;
    }
    if (o.kind === 'group' && opts.open?.has(o.id)) {
      // grupo com algum selecionado DENTRO: o clique fica no nível dos selecionados
      return pickObject(o.children, x, y, opts, multiply(parent, objectMatrix(o))) ?? o.id;
    }
    return o.id;
  }
  return null;
}

/** Folha mais funda no ponto (duplo clique: o texto de uma forma dentro de um grupo). */
export function pickLeaf(
  objects: readonly SceneObject[],
  x: number,
  y: number,
  opts: PickOptions = {},
): ObjectId | null {
  let id = pickObject(objects, x, y, opts);
  for (let guard = 0; id && guard < 32; guard++) {
    const deeper = pickObject(objects, x, y, { ...opts, enter: id });
    if (!deeper || deeper === id) break;
    id = deeper;
  }
  return id;
}

function containsId(o: SceneObject, id: ObjectId): boolean {
  if (o.id === id) return true;
  return o.kind === 'group' && o.children.some((c) => containsId(c, id));
}

/** Objeto + matriz no slide (pt) pelo ID, ou null. */
export function locateObject(
  objects: readonly SceneObject[],
  id: ObjectId,
  parent: Matrix2D = IDENTITY,
): { object: SceneObject; matrix: Matrix2D } | null {
  for (const o of objects) {
    const m = multiply(parent, objectMatrix(o));
    if (o.id === id) return { object: o, matrix: m };
    if (o.kind === 'group') {
      const inner = locateObject(o.children, id, m);
      if (inner) return inner;
    }
  }
  return null;
}

/** Os 4 cantos (pt do palco) de um objeto, para desenhar a caixa de seleção girada. */
export function objectCorners(objects: readonly SceneObject[], id: ObjectId): { x: number; y: number }[] | null {
  const hit = locateObject(objects, id);
  if (!hit) return null;
  const { w, h } = hit.object;
  return [
    applyToPoint(hit.matrix, { x: 0, y: 0 }),
    applyToPoint(hit.matrix, { x: w, y: 0 }),
    applyToPoint(hit.matrix, { x: w, y: h }),
    applyToPoint(hit.matrix, { x: 0, y: h }),
  ];
}

/** Caixa alinhada (pt do palco) de um objeto. */
export function objectBounds(objects: readonly SceneObject[], id: ObjectId): Rect | null {
  const hit = locateObject(objects, id);
  return hit ? transformedBounds(hit.matrix, hit.object.w, hit.object.h) : null;
}

// ---------------------------------------------------------------------------
// Níveis da seleção: um objeto e um grupo acima dele nunca juntos
// ---------------------------------------------------------------------------

/** Os grupos ACIMA de cada id (pais e avós) — uma passada pela árvore. */
export function openGroups(objects: readonly SceneObject[], ids: Iterable<ObjectId>): Set<ObjectId> {
  const want = new Set(ids);
  const out = new Set<ObjectId>();
  if (!want.size) return out;
  const walk = (list: readonly SceneObject[], above: readonly ObjectId[]): void => {
    for (const o of list) {
      if (want.has(o.id)) for (const a of above) out.add(a);
      if (o.kind === 'group') walk(o.children, [...above, o.id]);
    }
  };
  walk(objects, []);
  return out;
}

/**
 * Os ids sem repetição e sem os que têm um ANCESTRAL na lista (fica o grupo — a regra do
 * intervalo do Painel de Seleção): mover/girar o grupo e um filho dele juntos mexeria o filho
 * duas vezes. A ordem é mantida.
 */
export function outermost(objects: readonly SceneObject[], ids: readonly ObjectId[]): ObjectId[] {
  const set = new Set(ids);
  const inner = new Set<ObjectId>();
  const walk = (list: readonly SceneObject[], covered: boolean): void => {
    for (const o of list) {
      if (covered && set.has(o.id)) inner.add(o.id);
      if (o.kind === 'group') walk(o.children, covered || set.has(o.id));
    }
  };
  walk(objects, false);
  return [...set].filter((id) => !inner.has(id));
}

/**
 * Seleção depois de SOMAR `id` (Shift/Ctrl+clique): saem os ancestrais e os descendentes dele
 * (a mesma regra do Painel de Seleção, `addExclusive` do E07).
 */
export function addExclusive(objects: readonly SceneObject[], current: readonly ObjectId[], id: ObjectId): ObjectId[] {
  const above = openGroups(objects, [id]);
  const below = new Set<ObjectId>();
  const collect = (o: SceneObject): void => {
    if (o.kind !== 'group') return;
    for (const c of o.children) {
      below.add(c.id);
      collect(c);
    }
  };
  const hit = locateObject(objects, id);
  if (hit) collect(hit.object);
  const out = current.filter((x) => x !== id && !above.has(x) && !below.has(x));
  out.push(id);
  return out;
}

/**
 * Laço (arrastar no vazio): objetos de TOPO cuja caixa girada cabe INTEIRA no retângulo, na
 * ordem de desenho (como o PowerPoint). Ocultos só com "Mostrar Objetos Ocultos".
 */
export function objectsInRect(
  objects: readonly SceneObject[],
  r: Rect,
  opts: Pick<PickOptions, 'includeHidden'> = {},
): ObjectId[] {
  const out: ObjectId[] = [];
  for (const o of objects) {
    if (o.hidden && !opts.includeHidden) continue;
    const b = transformedBounds(objectMatrix(o), o.w, o.h);
    if (b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h) out.push(o.id);
  }
  return out;
}
