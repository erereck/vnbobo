/**
 * Comandos de OBJETO (palco, Painel de Seleção, Organizar, Formatar › Tamanho e Posição).
 * Coordenadas SEMPRE no referencial do PAI (FORMATO §2.2): o palco converte do slide para o
 * referencial do grupo antes de despachar.
 *
 * Objetos são lidos, editados, inseridos, reordenados e removidos SÓ pelas operações de
 * `slide-view.ts` (`readObject`, `patchObject`, `insertObjects…`, `reorderObjectsIn`,
 * `removeObjectsIn`, `walkObjects`, `chainOf`): na F5 um objeto pode ser HERDADO da base e a
 * escrita vai para `overrides` (docs/EDITOR.md §4.6). Nada de mutar um objeto lido nem de
 * `splice` em listas do rascunho.
 *
 * GRUPOS (FORMATO §2.2): a caixa de um grupo é a união das caixas JÁ GIRADAS dos filhos, no
 * referencial do grupo (os filhos não escalam com o grupo). Como no PowerPoint, todo comando
 * daqui que muda a posição, o tamanho ou a lista de filhos de um grupo RECALCULA a caixa dele
 * (e dos grupos acima) mantendo a matriz de MUNDO de cada filho (`fitGroupBoxes`); grupo que
 * fica vazio sai junto (com as animações dele). Outras tarefas que mexem em filhos de grupo
 * dentro dos SEUS comandos (texto que cresce, colar dentro de um grupo…) chamam
 * `fitGroupBoxes`/`fitAndPrune` no mesmo comando.
 */
import type { Draft } from 'immer';
import {
  applyToPoint,
  determinant,
  invert,
  multiply,
  normalizeDeg,
  objectMatrix,
  transformedBounds,
  worldMatrix,
  IDENTITY,
  type Matrix2D,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
  type Timeline,
} from '@vnbobo/format';
import { CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { duplicateObjects as copyObjects } from '../ids.ts';
import type { EditorDoc } from '../model.ts';
import {
  chainOf,
  childrenOf,
  fixedOrderOf,
  insertObjects,
  insertObjectsAfter,
  placeOfObject,
  patchObject,
  orderEdgeText,
  orderRefusalText,
  readObject,
  removeObjectsIn,
  reorderObjectsIn,
  requireObject,
  walkObjects,
  type ObjectPatch,
  type ReadonlyObject,
} from '../slide-view.ts';

type DraftDoc = Draft<EditorDoc>;

function slideOf(draft: DraftDoc, id: SlideId): Draft<Slide> {
  requireLoaded(draft, id);
  return draft.slides[id] as Draft<Slide>;
}

/** Abaixo disto (pt, graus) dois valores de posição são "iguais" (ruído de ponto flutuante). */
const EPS = 1e-6;

/**
 * Arredonda a 1e-9 (tira o ruído das contas de matriz: `100.00000000000001` → `100`). O erro
 * na matriz de mundo fica < 1e-8 — a régua do E06 é 1e-6.
 */
function clean(v: number): number {
  const r = Math.round(v * 1e9) / 1e9;
  return r === 0 ? 0 : r;
}

// ---------------------------------------------------------------------------
// Matriz de mundo, decomposição e caixa dos grupos
// ---------------------------------------------------------------------------

/** Matriz no slide (caixa 0..w × 0..h → slide) de um objeto do slide visto; `null` se não está nele. */
export function worldMatrixOf(doc: EditorDoc | DraftDoc, slide: SlideId, id: ObjectId): Matrix2D | null {
  const chain = chainOf(doc, slide, id);
  return chain ? worldMatrix(chain) : null;
}

/** Posição local que reproduz uma matriz rígida (rotação + espelho + translação). */
export interface LocalPlacement {
  x: number;
  y: number;
  /** Graus em [0, 360); 0 = sem rotação. */
  rot: number;
  flipH: boolean;
  flipV: boolean;
}

/**
 * Decompõe `m` (caixa 0..w × 0..h → referencial do pai) em `x, y, rot, flipH, flipV`
 * (`objectMatrix` do formato devolve `m`). A matriz precisa ser RÍGIDA (os grupos não escalam
 * os filhos — FORMATO §2.2). Mantém os espelhos de `prefer` quando a paridade bate (o texto
 * contra-espelha pela paridade, e um objeto com flipH+flipV continua assim); quando a paridade
 * muda (o objeto entrou/saiu de um grupo espelhado), troca o `flipH`.
 */
export function placementFromMatrix(
  m: Matrix2D,
  w: number,
  h: number,
  prefer: { flipH?: boolean | undefined; flipV?: boolean | undefined } = {},
): LocalPlacement {
  let flipH = prefer.flipH === true;
  const flipV = prefer.flipV === true;
  if (determinant(m) < 0 !== (flipH !== flipV)) flipH = !flipH;
  const sx = flipH ? -1 : 1;
  // linear = R(rot) · S(sx, sy)  ⇒  R(rot) = linear · S(sx, sy): a 1ª coluna vezes sx
  const cos = m[0] * sx;
  const sin = m[1] * sx;
  let rot = clean(normalizeDeg((Math.atan2(sin, cos) * 180) / Math.PI));
  if (rot >= 360 || Math.abs(rot) < 1e-9 || Math.abs(rot - 360) < 1e-9) rot = 0;
  const c = applyToPoint(m, { x: w / 2, y: h / 2 });
  return { x: clean(c.x - w / 2), y: clean(c.y - h / 2), rot, flipH, flipV };
}

/** Chaves de posição de um patch a partir de uma `LocalPlacement` (padrões saem do JSON). */
function placementPatch(p: LocalPlacement): ObjectPatch {
  return {
    x: p.x,
    y: p.y,
    rot: p.rot === 0 ? undefined : p.rot,
    flipH: p.flipH ? true : undefined,
    flipV: p.flipV ? true : undefined,
  };
}

/**
 * Folga (pt) abaixo da qual a caixa de um grupo "é" a união dos filhos (a mesma régua do E05 em
 * `canvas.ts`). Caixa FOLGADA vinda da importação fica como está enquanto nenhum filho sai dela
 * (mudar a caixa muda o centro de giro do grupo e de animações de ênfase nele — DECISOES #19:
 * a mesma animação no mesmo objeto); caixa JUSTA continua justa (como o PowerPoint).
 */
export const GROUP_TIGHT_TOLERANCE_PT = 0.05;

/** União das caixas JÁ GIRADAS dos filhos, no referencial do grupo (`null` = sem filhos). */
function childrenUnion(g: ReadonlyObject): { x0: number; y0: number; x1: number; y1: number } | null {
  if (g.kind !== 'group' || !g.children.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of g.children) {
    const b = transformedBounds(objectMatrix(c), c.w, c.h);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return { x0, y0, x1, y1 };
}

/** Os grupos ACIMA de cada objeto (pais e avós). */
export function groupsAbove(draft: DraftDoc | EditorDoc, slide: SlideId, ids: Iterable<ObjectId>): Set<ObjectId> {
  const out = new Set<ObjectId>();
  for (const id of ids) for (const a of placeOfObject(draft, slide, id)?.ancestors ?? []) out.add(a);
  return out;
}

/** Os PAIS (grupos) de cada objeto. */
export function parentsOf(draft: DraftDoc | EditorDoc, slide: SlideId, ids: Iterable<ObjectId>): Set<ObjectId> {
  const out = new Set<ObjectId>();
  for (const id of ids) {
    const p = placeOfObject(draft, slide, id)?.parent;
    if (p) out.add(p);
  }
  return out;
}

/**
 * Dos grupos dados, os de caixa JUSTA agora (= a união dos filhos, ±0,05 pt). Chame ANTES de
 * mexer: `fitGroupBoxes` mantém justos os que eram justos e só mexe nos folgados quando um filho
 * sai da caixa.
 */
export function tightGroups(draft: DraftDoc | EditorDoc, slide: SlideId, groups: Iterable<ObjectId>): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const tol = GROUP_TIGHT_TOLERANCE_PT;
  for (const id of groups) {
    const g = readObject(draft, slide, id);
    if (g?.kind !== 'group') continue;
    const u = childrenUnion(g);
    // grupo VAZIO (recém-criado por Agrupar, ou esvaziado) fica justo com o que entrar nele
    if (!u) {
      out.add(id);
      continue;
    }
    if (Math.abs(u.x0) <= tol && Math.abs(u.y0) <= tol && Math.abs(u.x1 - g.w) <= tol && Math.abs(u.y1 - g.h) <= tol) {
      out.add(id);
    }
  }
  return out;
}

/**
 * Ajusta a caixa de UM grupo à união das caixas giradas dos filhos — se `force` (era justa ou
 * o pedido é explícito) ou se algum filho saiu da caixa. O grupo vai para a caixa nova e os
 * filhos são deslocados ao contrário: a matriz de MUNDO de cada filho não muda (nem com o grupo
 * girado/espelhado — o centro novo é a matriz do grupo × o centro da união). Devolve `empty`
 * (grupo sem filhos), `true` (mudou) ou `false`.
 */
function fitGroup(draft: DraftDoc, slide: SlideId, id: ObjectId, force: boolean): 'empty' | boolean {
  const g = readObject(draft, slide, id);
  if (!g || g.kind !== 'group') return false;
  const u = childrenUnion(g);
  if (!u) return 'empty';
  const tol = GROUP_TIGHT_TOLERANCE_PT;
  const outside = u.x0 < -tol || u.y0 < -tol || u.x1 > g.w + tol || u.y1 > g.h + tol;
  if (!force && !outside) return false;
  const ux = Math.abs(u.x0) < EPS ? 0 : u.x0;
  const uy = Math.abs(u.y0) < EPS ? 0 : u.y0;
  const uw = Math.abs(u.x1 - u.x0 - g.w) < EPS ? g.w : u.x1 - u.x0;
  const uh = Math.abs(u.y1 - u.y0 - g.h) < EPS ? g.h : u.y1 - u.y0;
  if (ux === 0 && uy === 0 && uw === g.w && uh === g.h) return false;
  const center = applyToPoint(objectMatrix(g), { x: ux + uw / 2, y: uy + uh / 2 });
  patchObject(draft, slide, id, {
    x: clean(center.x - uw / 2),
    y: clean(center.y - uh / 2),
    w: clean(uw),
    h: clean(uh),
  });
  if (ux !== 0 || uy !== 0) {
    for (const c of g.children) patchObject(draft, slide, c.id, { x: clean(c.x - ux), y: clean(c.y - uy) });
  }
  return true;
}

/**
 * Ajusta a caixa dos grupos `ids` (os que não são grupo são ignorados) e de TODOS os grupos
 * acima deles, do mais fundo para o topo. `tight`: os grupos que eram justos ANTES da mudança
 * (`tightGroups`), ou `'all'` para deixar todos justos. Devolve os grupos que ficaram VAZIOS
 * (não removidos — veja `fitAndPrune`).
 */
export function fitGroupBoxes(
  draft: DraftDoc,
  slide: SlideId,
  ids: Iterable<ObjectId>,
  tight: ReadonlySet<ObjectId> | 'all',
): ObjectId[] {
  const depth = new Map<ObjectId, number>();
  for (const id of ids) {
    const place = placeOfObject(draft, slide, id);
    if (!place) continue;
    if (readObject(draft, slide, id)?.kind === 'group') depth.set(id, place.ancestors.length);
    place.ancestors.forEach((a, i) => depth.set(a, i));
  }
  const empty: ObjectId[] = [];
  for (const [id] of [...depth].sort((a, b) => b[1] - a[1])) {
    if (fitGroup(draft, slide, id, tight === 'all' || tight.has(id)) === 'empty') empty.push(id);
  }
  return empty;
}

/**
 * `fitGroupBoxes` + remove os grupos que ficaram VAZIOS (como o PowerPoint: um grupo sem
 * filhos some), com as animações/gatilhos que apontavam para eles, e reajusta os grupos acima
 * deles. Devolve os IDs removidos.
 */
export function fitAndPrune(
  draft: DraftDoc,
  slide: SlideId,
  groups: Iterable<ObjectId>,
  tight: ReadonlySet<ObjectId> | 'all',
): ObjectId[] {
  const removed: ObjectId[] = [];
  let pending = new Set(groups);
  while (pending.size) {
    const empty = fitGroupBoxes(draft, slide, pending, tight);
    if (!empty.length) break;
    const parents = parentsOf(draft, slide, empty);
    const gone = removeObjectsIn(draft, slide, new Set(empty));
    removed.push(...gone);
    pending = new Set([...parents].filter((p) => !gone.includes(p)));
  }
  if (removed.length) {
    const set = new Set(removed);
    dropReferences(slideOf(draft, slide), set);
    dropObjectRedirects(draft, set);
  }
  return removed;
}

/**
 * Tira de `project.redirects.objects` os redirecionamentos para objetos que SAÍRAM (o save que
 * cita o objeto antigo não tem mais para onde ir; deixar o destino inexistente faz a integridade
 * ESTRITA — a do `vnbobo build` — recusar publicar). Devolve quantos saíram. Barato: o mapa
 * costuma estar vazio.
 */
export function dropObjectRedirects(draft: DraftDoc, removed: ReadonlySet<ObjectId>): number {
  const redirects = draft.project.redirects;
  const map = redirects?.objects;
  if (!redirects || !map || !removed.size) return 0;
  const gone = Object.entries(map).filter(([, to]) => removed.has(to));
  if (!gone.length) return 0;
  if (gone.length === Object.keys(map).length) delete redirects.objects;
  else for (const [from] of gone) delete map[from];
  if (!Object.keys(redirects).length) delete draft.project.redirects;
  return gone.length;
}

// ---------------------------------------------------------------------------
// Mover / redimensionar / girar / espelhar
// ---------------------------------------------------------------------------

export interface ObjectTransform {
  id: ObjectId;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export interface TransformObjectsArgs {
  slide: SlideId;
  items: readonly ObjectTransform[];
  /** Rótulo da história (padrão "Mover objeto"). */
  label?: string;
  /**
   * Recalcular a caixa dos grupos acima dos objetos (padrão true — como o PowerPoint quando um
   * filho sai da caixa do grupo). `false` só para quem mantém a invariante por conta própria.
   */
  fitGroups?: boolean;
}

/**
 * Aplica posição/tamanho/rotação/espelho (referencial do pai). Largura/altura < 0 viram 0;
 * rotação normalizada em [0, 360); padrões (`rot` 0, `flip*` false) saem do JSON, como o
 * importador grava. A caixa dos grupos acima é recalculada (matriz de mundo dos outros filhos
 * mantida).
 */
export const transformObjects = defineCommand<TransformObjectsArgs>({
  id: 'object.transform',
  label: (a) => a.label ?? (a.items.length > 1 ? 'Mover objetos' : 'Mover objeto'),
  apply(draft, args) {
    const moved: ObjectId[] = [];
    const fit = args.fitGroups !== false;
    const tight = fit
      ? tightGroups(
          draft,
          args.slide,
          groupsAbove(
            draft,
            args.slide,
            args.items.map((t) => t.id),
          ),
        )
      : new Set<ObjectId>();
    for (const t of args.items) {
      const o = requireObject(draft, args.slide, t.id);
      const patch: { -readonly [K in keyof ObjectPatch]: ObjectPatch[K] } = {};
      if (t.x !== undefined && o.x !== t.x) patch.x = t.x;
      if (t.y !== undefined && o.y !== t.y) patch.y = t.y;
      if (t.w !== undefined && o.w !== Math.max(0, t.w)) patch.w = Math.max(0, t.w);
      if (t.h !== undefined && o.h !== Math.max(0, t.h)) patch.h = Math.max(0, t.h);
      if (t.rot !== undefined) {
        const rot = normalizeDeg(t.rot);
        if (rot === 0) {
          if (o.rot !== undefined) patch.rot = undefined;
        } else if (o.rot !== rot) patch.rot = rot;
      }
      for (const key of ['flipH', 'flipV'] as const) {
        const v = t[key];
        if (v === undefined) continue;
        if (v) {
          if (o[key] !== true) patch[key] = true;
        } else if (o[key] !== undefined) patch[key] = undefined;
      }
      if (Object.keys(patch).length && patchObject(draft, args.slide, t.id, patch)) moved.push(t.id);
    }
    if (moved.length && fit) fitGroupBoxes(draft, args.slide, parentsOf(draft, args.slide, moved), tight);
  },
});

// ---------------------------------------------------------------------------
// Entrar/sair de grupo (Painel de Seleção, Agrupar/Desagrupar, colar dentro de um grupo)
// ---------------------------------------------------------------------------

/** Ordem de desenho em profundidade (pai antes dos filhos) — para manter a ordem relativa. */
function drawOrder(draft: DraftDoc, slide: SlideId): Map<ObjectId, number> {
  const order = new Map<ObjectId, number>();
  walkObjects(draft, slide, (o) => order.set(o.id, order.size));
  return order;
}

/**
 * Move objetos para outro pai (um grupo ou a raiz do slide, `null`) na posição `index` —
 * contada na lista do destino ANTES de tirar os movidos (= o indicador de soltar; padrão: no
 * fim, por cima de tudo) — mantendo a MATRIZ DE MUNDO de cada um (FORMATO §2.2: a posição local
 * é recalculada pela matriz inversa do novo pai; nada muda na tela). Mantém a ordem relativa
 * dos movidos; um objeto cujo grupo também se move vai junto com o grupo. Recalcula a caixa do
 * pai antigo e do novo (e dos grupos acima); grupo que ficou vazio sai. Para usar DENTRO de
 * outro comando (Agrupar/Desagrupar do E06, arrastar no Painel de Seleção do E07): uma entrada só.
 * Devolve os IDs movidos (na ordem final).
 */
export function reparentInDraft(
  draft: DraftDoc,
  slide: SlideId,
  ids: readonly ObjectId[],
  parent: ObjectId | null,
  index?: number,
): ObjectId[] {
  requireLoaded(draft, slide);
  const wanted = new Set(ids);
  for (const id of wanted)
    if (!placeOfObject(draft, slide, id)) throw new CommandError(`O objeto ${id} não está neste slide.`);
  if (parent !== null) {
    const target = readObject(draft, slide, parent);
    if (!target) throw new CommandError(`O grupo ${parent} não está neste slide.`);
    if (target.kind !== 'group') throw new CommandError('Só dá para pôr objetos dentro de um grupo.');
    const above = placeOfObject(draft, slide, parent)?.ancestors ?? [];
    if (wanted.has(parent) || above.some((a) => wanted.has(a))) {
      throw new CommandError('Um grupo não pode entrar nele mesmo.');
    }
  }
  // quem tem um grupo acima que também se move vai junto com ele
  const order = drawOrder(draft, slide);
  const moving = [...wanted]
    .filter((id) => !(placeOfObject(draft, slide, id)?.ancestors ?? []).some((a) => wanted.has(a)))
    .sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
  if (!moving.length) return [];
  const movingSet = new Set(moving);
  // mesmo pai e só a posição muda = reordenar (nada de conta de matriz: zero ruído)
  const samePlace = moving.every((id) => placeOfObject(draft, slide, id)?.parent === parent);
  const targetBefore = childrenOf(draft, slide, parent).map((o) => o.id);
  const at = Math.max(0, Math.min(index ?? targetBefore.length, targetBefore.length));
  const pos = targetBefore.slice(0, at).filter((id) => !movingSet.has(id)).length;
  if (samePlace) {
    const rest = targetBefore.filter((id) => !movingSet.has(id));
    reorderObjectsIn(draft, slide, parent, [...rest.slice(0, pos), ...moving, ...rest.slice(pos)]);
    return moving;
  }
  // 1) o mundo de cada objeto e o objeto (congelado) ANTES de mexer; quais grupos eram justos
  const before = moving.map((id) => ({
    object: requireObject(draft, slide, id),
    world: worldMatrixOf(draft, slide, id) as Matrix2D,
    parent: placeOfObject(draft, slide, id)?.parent ?? null,
  }));
  const touched = groupsAbove(draft, slide, moving);
  if (parent !== null) {
    touched.add(parent);
    for (const a of placeOfObject(draft, slide, parent)?.ancestors ?? []) touched.add(a);
  }
  const tight = tightGroups(draft, slide, touched);
  // 2) tira dos pais antigos (listas inteiras) e reajusta a caixa deles (sem remover vazios
  //    ainda: o destino pode ser um deles)
  removeObjectsIn(draft, slide, movingSet);
  const oldParents = new Set(before.flatMap((b) => (b.parent ? [b.parent] : [])));
  fitGroupBoxes(draft, slide, oldParents, tight);
  // 3) matriz do destino DEPOIS do reajuste; posição local = inversa do destino · mundo
  const inverse = parent === null ? IDENTITY : invert(worldMatrixOf(draft, slide, parent) as Matrix2D);
  const placed = before.map(({ object, world }) => {
    const p = placementFromMatrix(multiply(inverse, world), object.w, object.h, object);
    const copy = { ...(object as SceneObject) } as Record<string, unknown>;
    for (const [k, v] of Object.entries(placementPatch(p))) {
      if (v === undefined) delete copy[k];
      else copy[k] = v;
    }
    return copy as unknown as SceneObject;
  });
  insertObjects(draft, slide, { parent, index: pos }, placed);
  // 4) caixa do destino (e acima); grupos antigos que ficaram vazios saem
  if (parent !== null) fitGroupBoxes(draft, slide, [parent], tight);
  fitAndPrune(
    draft,
    slide,
    [...oldParents].filter((g) => g !== parent),
    tight,
  );
  return moving;
}

export interface ReparentObjectsArgs {
  slide: SlideId;
  /** Padrão: os objetos selecionados. */
  ids?: readonly ObjectId[];
  /** Grupo de destino (`null` = raiz do slide). */
  parent: ObjectId | null;
  /** Posição na lista do destino ANTES de tirar os movidos (padrão: no fim = por cima). */
  index?: number;
  label?: string;
}

/** Comando de `reparentInDraft` (arrastar no Painel de Seleção para dentro/fora de um grupo). */
export const reparentObjects = defineCommand<ReparentObjectsArgs>({
  id: 'object.reparent',
  label: (a) => a.label ?? (a.parent === null ? 'Tirar do grupo' : 'Mover para o grupo'),
  apply(draft, args, ctx) {
    const ids = args.ids ?? ctx.selection.objects;
    if (!ids.length) throw new CommandError('Selecione um objeto para mover.');
    const moved = reparentInDraft(draft, args.slide, ids, args.parent, args.index);
    return { slide: args.slide, slides: [args.slide], objects: moved };
  },
});

/**
 * Deixa JUSTA a caixa dos grupos (e dos de cima) — para consertar uma caixa folgada vinda da
 * importação ou mexida por fora dos comandos daqui. Grupo vazio sai.
 */
export const fitGroups = defineCommand<{ slide: SlideId; ids: readonly ObjectId[] }>({
  id: 'object.fitGroups',
  label: 'Ajustar a caixa do grupo',
  apply(draft, args) {
    fitAndPrune(draft, args.slide, args.ids, 'all');
  },
});

// ---------------------------------------------------------------------------
// Excluir objetos (Delete no palco/Painel de Seleção)
// ---------------------------------------------------------------------------

/** Tira da timeline/escolhas/zona de toque tudo o que aponta para objetos que saíram. */
export function dropReferences(slide: Draft<Slide>, removed: ReadonlySet<ObjectId>): void {
  const tl = slide.timeline as Draft<Timeline> | undefined;
  if (tl) {
    const cleanGroups = (groups: Timeline['main']): Timeline['main'] => {
      const out: Timeline['main'] = [];
      for (const g of groups) {
        const effects = g.effects.filter((e) => !removed.has(e.target.object));
        if (effects.length !== g.effects.length) g.effects = effects;
        for (const e of g.effects) {
          const behaviors = e.behaviors.filter((b) => !b.target || !removed.has(b.target.object));
          if (behaviors.length !== e.behaviors.length) e.behaviors = behaviors;
        }
        if (g.effects.length) out.push(g);
      }
      return out;
    };
    const main = cleanGroups(tl.main as Timeline['main']);
    if (main.length !== tl.main.length) tl.main = main;
    if (tl.interactive) {
      const seqs = tl.interactive.filter((q) => !removed.has(q.trigger));
      for (const q of seqs) {
        const groups = cleanGroups(q.groups as Timeline['main']);
        if (groups.length !== q.groups.length) q.groups = groups;
      }
      if (seqs.length !== tl.interactive.length) tl.interactive = seqs;
      if (!tl.interactive.length) delete tl.interactive;
    }
    if (tl.build) {
      for (const key of Object.keys(tl.build)) if (removed.has(key)) delete tl.build[key];
      if (!Object.keys(tl.build).length) delete tl.build;
    }
    if (!tl.main.length && !tl.interactive && !tl.build) delete slide.timeline;
  }
  if (slide.choices) {
    const items = slide.choices.items.filter((i) => !removed.has(i));
    if (!items.length) delete slide.choices;
    else if (items.length !== slide.choices.items.length) slide.choices.items = items;
  }
  const zone = slide.touch?.startZone;
  if (slide.touch && zone !== undefined) {
    if (typeof zone === 'string') {
      if (removed.has(zone)) delete slide.touch.startZone;
    } else if (Array.isArray(zone)) {
      const kept = zone.filter((z) => !removed.has(z));
      if (!kept.length) delete slide.touch.startZone;
      else if (kept.length !== zone.length) slide.touch.startZone = kept;
    }
    if (slide.touch.startZone === undefined) delete slide.touch;
  }
}

/**
 * Exclui objetos (e os filhos). As animações deles saem junto (como no PowerPoint), e também
 * gatilhos, itens de escolha e zona de toque que apontavam para eles. Ações de OUTROS objetos
 * que os citam (mostrar/ocultar…) ficam: a interface avisa quantas (`incomingObjectRefs`) e o
 * Verificar as lista; na gravação são AVISO, não erro (docs/EDITOR.md §8.3). A caixa dos grupos
 * de onde saíram é recalculada; grupo que ficou vazio sai junto.
 */
export const deleteObjects = defineCommand<{ slide: SlideId; ids?: readonly ObjectId[] }>({
  id: 'object.delete',
  label: (a) => ((a.ids?.length ?? 1) > 1 ? 'Excluir objetos' : 'Excluir objeto'),
  apply(draft, args, ctx) {
    const ids = new Set(args.ids ?? ctx.selection.objects);
    if (!ids.size) throw new CommandError('Selecione um objeto para excluir.');
    const parents = parentsOf(draft, args.slide, ids);
    const tight = tightGroups(draft, args.slide, groupsAbove(draft, args.slide, ids));
    const removed = new Set(removeObjectsIn(draft, args.slide, ids));
    if (!removed.size) throw new CommandError('Os objetos não estão neste slide.');
    dropReferences(slideOf(draft, args.slide), removed);
    dropObjectRedirects(draft, removed);
    fitAndPrune(
      draft,
      args.slide,
      [...parents].filter((p) => !removed.has(p)),
      tight,
    );
    return { slide: args.slide, slides: [args.slide], objects: [] };
  },
});

// ---------------------------------------------------------------------------
// Organizar: Trazer para a Frente / Enviar para Trás / Avançar / Recuar
// ---------------------------------------------------------------------------

export type ReorderOp = 'front' | 'back' | 'forward' | 'backward';

/** Reordena DENTRO do pai de cada objeto (como o PowerPoint). Ordem do array = ordem de desenho. */
export function reorderList<T extends { id: string }>(
  list: readonly T[],
  ids: ReadonlySet<string>,
  op: ReorderOp,
): T[] {
  const out = [...list];
  if (op === 'front' || op === 'back') {
    const picked = out.filter((o) => ids.has(o.id));
    const rest = out.filter((o) => !ids.has(o.id));
    return op === 'front' ? [...rest, ...picked] : [...picked, ...rest];
  }
  if (op === 'forward') {
    for (let i = out.length - 2; i >= 0; i--) {
      if (ids.has((out[i] as T).id) && !ids.has((out[i + 1] as T).id)) {
        [out[i], out[i + 1]] = [out[i + 1] as T, out[i] as T];
      }
    }
  } else {
    for (let i = 1; i < out.length; i++) {
      if (ids.has((out[i] as T).id) && !ids.has((out[i - 1] as T).id)) {
        [out[i], out[i - 1]] = [out[i - 1] as T, out[i] as T];
      }
    }
  }
  return out;
}

const REORDER_LABEL: Record<ReorderOp, string> = {
  front: 'Trazer para a Frente',
  back: 'Enviar para Trás',
  forward: 'Avançar',
  backward: 'Recuar',
};

export const reorderObjects = defineCommand<{ slide: SlideId; ids?: readonly ObjectId[]; op: ReorderOp }>({
  id: 'object.reorder',
  label: (a) => REORDER_LABEL[a.op],
  apply(draft, args, ctx) {
    requireLoaded(draft, args.slide);
    const ids = new Set(args.ids ?? ctx.selection.objects);
    // pais dos objetos (objeto fora do slide — seleção velha — é ignorado)
    const parents = new Set<ObjectId | null>();
    for (const id of ids) {
      const place = placeOfObject(draft, args.slide, id);
      if (place) parents.add(place.parent);
    }
    // W18, correção final: nada mudou e o que segurou foi o que não muda de ordem = a frase (antes o clique ficava mudo)
    let changed = false;
    let stuck: string | null = null;
    for (const parent of parents) {
      const list = childrenOf(draft, args.slide, parent);
      // W18 (avancado-02): num slide vinculado ou com layout (também o slide-BASE da cena), herdados e vagas do
      // layout não mudam de ordem — a ordem é calculada só entre os PRÓPRIOS ("Trazer para a Frente" = por cima dos
      // próprios; as vagas continuam por cima, por desenho). Antes o objeto ia para depois das vagas e a ordem era
      // recusada: o que ia para trás nunca mais voltava à frente
      const fixed = fixedOrderOf(draft, args.slide, parent);
      let next: readonly (typeof list)[number][];
      if (fixed.size) {
        const blocked = list.filter((o) => ids.has(o.id) && fixed.has(o.id));
        if (blocked.length) {
          const text = orderRefusalText(draft, args.slide, new Set(blocked.map((o) => fixed.get(o.id) ?? 'layout')));
          if (blocked.length === list.filter((o) => ids.has(o.id)).length) throw new CommandError(text);
          ctx.warn(text);
          stuck ??= text;
        }
        const mine = list.filter((o) => !fixed.has(o.id));
        const own = reorderList(mine, ids, args.op);
        if (own.every((o, i) => o.id === mine[i]?.id)) {
          const edge = fixedEdge(list, ids, fixed, args.op);
          if (edge) stuck = orderEdgeText(draft, args.slide, edge.kind, edge.several);
        }
        let k = 0;
        next = list.map((o) => (fixed.has(o.id) ? o : (own[k++] as (typeof list)[number])));
      } else next = reorderList(list, ids, args.op);
      if (next.some((o, i) => o.id !== list[i]?.id)) changed = true;
      reorderObjectsIn(
        draft,
        args.slide,
        parent,
        next.map((o) => o.id),
      );
    }
    if (!changed && stuck) throw new CommandError(stuck);
  },
});

/**
 * W18, correção final (avancado-02): a ordem entre os PRÓPRIOS não mudou — o que está logo depois do de cima dos
 * selecionados (Frente/Avançar) ou logo antes do de baixo (Trás/Recuar) e não muda de ordem (`fixedOrderOf`)? É quem
 * segurou o objeto: as vagas do layout por cima, os herdados por baixo. `null` = nada segurou (já estava no fim da
 * pilha toda — como no PowerPoint, sem mensagem).
 */
function fixedEdge(
  list: readonly { id: ObjectId }[],
  ids: ReadonlySet<ObjectId>,
  fixed: ReadonlyMap<ObjectId, 'inherited' | 'layout'>,
  op: ReorderOp,
): { kind: 'inherited' | 'layout'; several: boolean } | null {
  const at: number[] = [];
  list.forEach((o, i) => {
    if (ids.has(o.id) && !fixed.has(o.id)) at.push(i);
  });
  if (!at.length) return null;
  const up = op === 'front' || op === 'forward';
  const near = list[up ? Math.max(...at) + 1 : Math.min(...at) - 1];
  const kind = near ? fixed.get(near.id) : undefined;
  return kind ? { kind, several: at.length > 1 } : null;
}

// ---------------------------------------------------------------------------
// Painel de Seleção: renomear, mostrar/ocultar, travar
// ---------------------------------------------------------------------------

export const renameObject = defineCommand<{ slide: SlideId; id: ObjectId; name: string }>({
  id: 'object.rename',
  label: 'Renomear objeto',
  apply(draft, args) {
    const name = args.name.trim();
    if (!name) throw new CommandError('O nome não pode ficar vazio.');
    patchObject(draft, args.slide, args.id, { name });
  },
});

export const setObjectsHidden = defineCommand<{ slide: SlideId; ids: readonly ObjectId[]; hidden: boolean }>({
  id: 'object.setHidden',
  label: (a) => (a.hidden ? 'Ocultar objeto' : 'Mostrar objeto'),
  apply(draft, args) {
    for (const id of args.ids) patchObject(draft, args.slide, id, { hidden: args.hidden ? true : undefined });
  },
});

export const setObjectsLocked = defineCommand<{ slide: SlideId; ids: readonly ObjectId[]; locked: boolean }>({
  id: 'object.setLocked',
  label: (a) => (a.locked ? 'Bloquear objeto' : 'Desbloquear objeto'),
  apply(draft, args) {
    for (const id of args.ids) patchObject(draft, args.slide, id, { locked: args.locked ? true : undefined });
  },
});

// ---------------------------------------------------------------------------
// Duplicar objetos (Ctrl+D no palco)
// ---------------------------------------------------------------------------

/** Deslocamento da cópia (pt), para ela não ficar exatamente em cima do original. */
export const DUPLICATE_OFFSET_PT = 12;

/**
 * Cópias com IDs novos, logo ACIMA de cada original no mesmo pai e deslocadas
 * `DUPLICATE_OFFSET_PT`. A seleção passa para as cópias. A cópia é INDEPENDENTE, como no
 * PowerPoint: perde a `identity` (dela e dos filhos) — senão ações `{ identity }` e o estado do
 * mundo atingiriam original e cópia, e o Morph ficaria ambíguo. Duplicar o SLIDE mantém a
 * identidade (é o "mesmo" objeto em outro slide). Cópia de um filho de grupo aumenta a caixa do
 * grupo se sair dela.
 */
export const duplicateObjects = defineCommand<{ slide: SlideId; ids?: readonly ObjectId[]; offset?: number }>({
  id: 'object.duplicate',
  label: (a) => ((a.ids?.length ?? 1) > 1 ? 'Duplicar objetos' : 'Duplicar objeto'),
  apply(draft, args, ctx) {
    const ids = args.ids ?? ctx.selection.objects;
    if (!ids.length) throw new CommandError('Selecione um objeto para duplicar.');
    const offset = args.offset ?? DUPLICATE_OFFSET_PT;
    const tight = tightGroups(draft, args.slide, groupsAbove(draft, args.slide, ids));
    const created: ObjectId[] = [];
    const items: { after: ObjectId; objects: SceneObject[] }[] = [];
    for (const id of ids) {
      const source = requireObject(draft, args.slide, id) as SceneObject;
      const { copies } = copyObjects([source], args.slide, () => ctx.newUlid());
      const copy = copies[0] as SceneObject;
      copy.x += offset;
      copy.y += offset;
      items.push({ after: id, objects: [copy] });
      created.push(copy.id);
    }
    insertObjectsAfter(draft, args.slide, items);
    if (offset !== 0) fitGroupBoxes(draft, args.slide, parentsOf(draft, args.slide, created), tight);
    return { slide: args.slide, slides: [args.slide], objects: created };
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'object.transform': (f) => [
    { slide: f.slide, items: [{ id: f.shape, x: 3, y: -7, w: 33, rot: 30, flipV: true }] },
    { slide: f.slide, items: [{ id: f.nestedChild, x: 500, h: 1 }] },
    { slide: f.slide, items: [{ id: f.group, x: 10, rot: 0 }] },
  ],
  'object.reparent': (f) => [
    { slide: f.slide, ids: [f.shape], parent: null },
    { slide: f.slide, ids: [f.top], parent: f.nested, index: 0 },
    { slide: f.slide, ids: [f.nestedChild, f.image], parent: f.group },
    { slide: f.slide, ids: [f.nested], parent: null, index: 0 },
  ],
  'object.fitGroups': (f) => [{ slide: f.slide, ids: [f.nestedChild, f.group] }],
  'object.delete': (f) => [
    { slide: f.slide, ids: [f.shape] },
    { slide: f.slide, ids: [f.nestedChild] },
  ],
  'object.reorder': (f) => [
    { slide: f.slide, ids: [f.shape], op: 'front' },
    { slide: f.slide, ids: [f.image, f.hotspot], op: 'backward' },
  ],
  'object.rename': (f) => [{ slide: f.slide, id: f.nestedChild, name: 'Outro nome' }],
  'object.setHidden': (f) => [{ slide: f.slide, ids: [f.shape, f.nested], hidden: true }],
  'object.setLocked': (f) => [{ slide: f.slide, ids: [f.image], locked: true }],
  'object.duplicate': (f) => [
    { slide: f.slide, ids: [f.shape] },
    { slide: f.slide, ids: [f.nested, f.top] },
  ],
};
