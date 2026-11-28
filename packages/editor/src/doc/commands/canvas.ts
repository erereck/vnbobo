/**
 * Comandos do PALCO (dono: E05 — PLANO_F4 §3): mover, redimensionar, girar e espelhar com as
 * alças/setas/menus, Ctrl+arrastar (cópia), cortar imagem e o losango de ajuste.
 *
 * A interface (`src/canvas/transform.ts`) faz as contas das matrizes (tela → referencial do PAI,
 * FORMATO §2.2) durante o gesto e despacha UM comando no fim (EDITOR §4.2: "arrastar não
 * coalesce"). Aqui, além de gravar posição/tamanho/rotação/espelho, o comando mantém as regras do
 * PowerPoint que dependem da árvore:
 *
 * - **Grupo redimensionado**: os filhos ESCALAM junto (x, w por `sx`; y, h por `sy`; rotação
 *   igual) — a MESMA convenção do importador para `chOff/chExt` (FORMATO §2.2: "a rotação do
 *   filho não muda com sx/sy"; grupos aninhados compõem a escala).
 * - **Caixa do grupo recalculada** (EDITOR §3.4): depois de mexer num filho, a caixa do grupo
 *   passa a ser a união das caixas GIRADAS dos filhos quando um filho saiu dela — ou quando ela
 *   já era justa antes (o PowerPoint mantém a caixa justa; caixa folgada vinda do import fica
 *   como está enquanto ninguém sai dela). Os filhos são deslocados para o novo referencial e o
 *   grupo é reposicionado de modo que a matriz de MUNDO de cada filho não muda (nem com o grupo
 *   girado/espelhado). A conta é a do E01 (`fitGroupBoxes`/`tightGroups` de
 *   `commands/objects.ts`), no MESMO comando — uma entrada da história.
 * - **`raster`** (imagem pronta): tamanho mudou ou filho mudou = `stale` (o render volta ao vetor
 *   até a ferramenta de rasterização refazer — FORMATO §6).
 * - **Travado** (`locked`): não se move nem muda de tamanho (o comando recusa; a interface nem
 *   tenta).
 *
 * Objetos SÓ pelas operações do slide visto (`readObject`/`patchObject`/`insertObjectsAfter`/
 * `childrenOf` — EDITOR §4.6): na F5 a escrita destas chaves (`x/y/w/h/rot/flipH/flipV/image`,
 * todas `overridable`) vai para o `overrides` do slide vinculado sem reescrever nada aqui.
 *
 * Escala com filhos girados segue o importador (aproximação também do PowerPoint para ângulos
 * que não são múltiplos de 90°). Valores gravados arredondados como o importador grava
 * (0,001 pt; 0,0001°).
 */
import type { Draft } from 'immer';
import {
  IDENTITY,
  multiply,
  normalizeDeg,
  objectMatrix,
  round,
  transformedBounds,
  type Geometry,
  type ImageRef,
  type Insets,
  type Matrix2D,
  type ObjectId,
  type Placement,
  type Rect,
  type SceneObject,
  type SlideId,
} from '@vnbobo/format';
import { CommandError, defineCommand, type ContractSamples } from '../command.ts';
import { duplicateObjects as copyObjects } from '../ids.ts';
import type { EditorDoc } from '../model.ts';
import {
  childrenOf,
  insertObjectsAfter,
  patchObject,
  placeOfObject,
  readObject,
  requireObject,
  type ObjectPatch,
  type ReadonlyObject,
} from '../slide-view.ts';
import { fitGroupBoxes, GROUP_TIGHT_TOLERANCE_PT, groupsAbove, parentsOf, tightGroups } from './objects.ts';

type DraftDoc = Draft<EditorDoc>;
type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** Casas decimais gravadas (as mesmas do importador). */
export const CANVAS_PRECISION = { pt: 3, deg: 4, fraction: 5 } as const;

/** Folga (pt) para dizer que a caixa de um grupo é "justa" (a mesma régua do E01). */
export const GROUP_FIT_TOLERANCE_PT = GROUP_TIGHT_TOLERANCE_PT;

export const roundPt = (n: number): number => round(n, CANVAS_PRECISION.pt);

/** Ângulo em [0, 360), arredondado. */
export function roundDeg(n: number): number {
  const r = round(normalizeDeg(n), CANVAS_PRECISION.deg);
  return r >= 360 ? 0 : r;
}

// ---------------------------------------------------------------------------
// Contas puras (também usadas pela interface e pelos testes)
// ---------------------------------------------------------------------------

/** O que o palco manda gravar para um objeto (referencial do pai; ausente = mantém). */
export interface CanvasTransform {
  id: ObjectId;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
}

/** União (referencial do grupo) das caixas GIRADAS dos filhos; `null` sem filhos. */
export function childrenUnion(children: readonly Placement[]): Rect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const c of children) {
    const b = transformedBounds(objectMatrix(c), c.w, c.h);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.w);
    y1 = Math.max(y1, b.y + b.h);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** A caixa `0..w × 0..h` coincide com a união (dentro da folga)? */
export function isTight(u: Rect, w: number, h: number, tol = GROUP_FIT_TOLERANCE_PT): boolean {
  return (
    Math.abs(u.x) <= tol && Math.abs(u.y) <= tol && Math.abs(u.x + u.w - w) <= tol && Math.abs(u.y + u.h - h) <= tol
  );
}

/** Fatores de escala de um grupo que mudou de tamanho (lado 0 = sem escala naquele eixo). */
export function groupScale(from: { w: number; h: number }, to: { w: number; h: number }): { sx: number; sy: number } {
  return { sx: from.w > 0 ? to.w / from.w : 1, sy: from.h > 0 ? to.h / from.h : 1 };
}

/** `{ raster: { …, stale: true } }` se o objeto tem imagem pronta ainda válida; senão `{}`. */
function staleRaster(o: ReadonlyObject | SceneObject): Record<string, unknown> {
  const r = 'raster' in o ? o.raster : undefined;
  return r && !r.stale ? { raster: { ...r, stale: true } } : {};
}

/** Cópia de uma subárvore com x/w escalados por `sx` e y/h por `sy` (convenção do importador). */
export function scaledCopy(o: SceneObject, sx: number, sy: number): SceneObject {
  const base = {
    ...o,
    x: roundPt(o.x * sx),
    y: roundPt(o.y * sy),
    w: roundPt(o.w * sx),
    h: roundPt(o.h * sy),
    ...staleRaster(o),
  } as SceneObject;
  return base.kind === 'group' ? { ...base, children: base.children.map((c) => scaledCopy(c, sx, sy)) } : base;
}

/** Aplica um `CanvasTransform` a uma colocação (valores arredondados; padrões saem). */
export function applyTransform(o: Placement, t: Omit<CanvasTransform, 'id'>): Placement {
  const next: Placement = {
    x: t.x !== undefined ? roundPt(t.x) : o.x,
    y: t.y !== undefined ? roundPt(t.y) : o.y,
    w: t.w !== undefined ? roundPt(Math.max(0, t.w)) : o.w,
    h: t.h !== undefined ? roundPt(Math.max(0, t.h)) : o.h,
  };
  const rot = t.rot !== undefined ? roundDeg(t.rot) : (o.rot ?? 0);
  if (rot) next.rot = rot;
  if (t.flipH ?? o.flipH ?? false) next.flipH = true;
  if (t.flipV ?? o.flipV ?? false) next.flipV = true;
  return next;
}

/** Patch de topo (`undefined` = tirar a chave) que leva `o` até `p`. */
function placementPatch(o: ReadonlyObject, p: Placement): Writable<ObjectPatch> {
  const patch: Writable<ObjectPatch> = {};
  if (o.x !== p.x) patch.x = p.x;
  if (o.y !== p.y) patch.y = p.y;
  if (o.w !== p.w) patch.w = p.w;
  if (o.h !== p.h) patch.h = p.h;
  if ((o.rot ?? 0) !== (p.rot ?? 0) || (o.rot !== undefined && !p.rot)) patch.rot = p.rot || undefined;
  if ((o.flipH ?? false) !== (p.flipH ?? false)) patch.flipH = p.flipH ? true : undefined;
  if ((o.flipV ?? false) !== (p.flipV ?? false)) patch.flipV = p.flipV ? true : undefined;
  return patch;
}

/** Colocação (cópia simples) de um objeto. */
export function placementOf(o: Placement): Placement {
  const p: Placement = { x: o.x, y: o.y, w: o.w, h: o.h };
  if (o.rot) p.rot = o.rot;
  if (o.flipH) p.flipH = true;
  if (o.flipV) p.flipV = true;
  return p;
}

// ---------------------------------------------------------------------------
// Operações sobre o rascunho
// ---------------------------------------------------------------------------

/** Escala os descendentes de um grupo (no rascunho), filho a filho, só chaves de topo. */
function scaleChildren(draft: DraftDoc, slide: SlideId, groupId: ObjectId, sx: number, sy: number): void {
  if (sx === 1 && sy === 1) return;
  for (const c of childrenOf(draft, slide, groupId)) {
    patchObject(draft, slide, c.id, {
      x: roundPt(c.x * sx),
      y: roundPt(c.y * sy),
      w: roundPt(c.w * sx),
      h: roundPt(c.h * sy),
      ...staleRaster(c),
    } as ObjectPatch);
    if (c.kind === 'group') scaleChildren(draft, slide, c.id, sx, sy);
  }
}

function lockedError(o: ReadonlyObject): CommandError {
  return new CommandError(`"${o.name || o.id}" está bloqueado (destrave no Painel de Seleção).`);
}

/** O objeto travado que segura `id`: ele mesmo ou um grupo acima dele (`null` = livre). */
function lockedOwner(draft: DraftDoc, slide: SlideId, id: ObjectId): ReadonlyObject | null {
  const o = readObject(draft, slide, id);
  if (o?.locked) return o;
  for (const a of placeOfObject(draft, slide, id)?.ancestors ?? []) {
    const g = readObject(draft, slide, a);
    if (g?.locked) return g;
  }
  return null;
}

/** A imagem pronta dos grupos `ids` não mostra mais o que mudou dentro deles: `stale`. */
function staleGroups(draft: DraftDoc, slide: SlideId, ids: Iterable<ObjectId>): void {
  for (const gid of ids) {
    const g = readObject(draft, slide, gid);
    const stale = g ? staleRaster(g) : {};
    if (Object.keys(stale).length) patchObject(draft, slide, gid, stale as ObjectPatch);
  }
}

// ---------------------------------------------------------------------------
// Comando: transformar (mover/redimensionar/girar/espelhar) — e Ctrl+arrastar = cópia
// ---------------------------------------------------------------------------

export interface TransformOnCanvasArgs {
  slide: SlideId;
  items: readonly CanvasTransform[];
  /**
   * Ctrl+arrastar (como no PowerPoint): os ORIGINAIS ficam; cópias independentes (IDs novos, sem
   * `identity` — `ids.ts`) entram logo acima de cada original, já com a transformação. A seleção
   * passa para as cópias.
   */
  copy?: boolean;
  /** Rótulo da história ("Mover objeto", "Redimensionar", "Girar"…). */
  label?: string;
}

/**
 * Itens que o comando aplica: sem repetição (vale o 1º) e sem um objeto cujo grupo também está
 * na lista — o grupo leva o filho junto, e aplicar os dois mexeria o filho duas vezes (vale o
 * GRUPO, a mesma regra da seleção — `canvas/pick.ts` `outermost`).
 */
function outermostItems(draft: DraftDoc, slide: SlideId, items: readonly CanvasTransform[]): CanvasTransform[] {
  const listed = new Set(items.map((t) => t.id));
  const seen = new Set<ObjectId>();
  return items.filter((t) => {
    if (seen.has(t.id)) return false;
    seen.add(t.id);
    return !(placeOfObject(draft, slide, t.id)?.ancestors ?? []).some((a) => listed.has(a));
  });
}

/**
 * Grava a transformação feita no palco, numa entrada da história. Grupo redimensionado escala os
 * filhos; filho mexido recalcula a caixa dos grupos acima (preservando a matriz de mundo);
 * imagem pronta fica `stale` quando o tamanho muda. Objeto travado (ou dentro de um grupo
 * travado) é recusado; grupo com filhos levado a largura/altura 0 também (escalar por 0 não volta).
 */
export const transformOnCanvas = defineCommand<TransformOnCanvasArgs>({
  id: 'canvas.transform',
  label: (a) => a.label ?? (a.copy ? 'Copiar objeto' : a.items.length > 1 ? 'Mover objetos' : 'Mover objeto'),
  apply(draft, rawArgs, ctx) {
    if (!rawArgs.items.length) throw new CommandError('Selecione um objeto.');
    const args = { ...rawArgs, items: outermostItems(draft, rawArgs.slide, rawArgs.items) };
    const ids = args.items.map((t) => t.id);
    for (const id of ids) {
      requireObject(draft, args.slide, id);
      const lock = lockedOwner(draft, args.slide, id);
      if (lock) throw lockedError(lock);
    }
    // grupos acima: os de caixa JUSTA continuam justos (lidos ANTES de mexer — E01)
    const above = groupsAbove(draft, args.slide, ids);
    const tight = tightGroups(draft, args.slide, above);
    const touched: ObjectId[] = [];
    const created: ObjectId[] = [];
    const copies: { after: ObjectId; objects: SceneObject[] }[] = [];
    for (const t of args.items) {
      const o = requireObject(draft, args.slide, t.id);
      const next = applyTransform(o, t);
      const { sx, sy } = groupScale(o, next);
      const resized = next.w !== o.w || next.h !== o.h;
      if (o.kind === 'group' && o.children.length && ((o.w > 0 && next.w === 0) || (o.h > 0 && next.h === 0))) {
        throw new CommandError(`"${o.name || o.id}": um grupo não pode ficar com largura ou altura zero.`);
      }
      if (args.copy) {
        const made = copyObjects([o as SceneObject], args.slide, () => ctx.newUlid()).copies[0] as SceneObject;
        const { rot: _rot, flipH: _flipH, flipV: _flipV, ...plain } = made;
        let copy = { ...plain, ...next, ...(resized ? staleRaster(made) : {}) } as SceneObject;
        if (copy.kind === 'group' && (sx !== 1 || sy !== 1)) {
          copy = { ...copy, children: copy.children.map((c) => scaledCopy(c, sx, sy)) };
        }
        copies.push({ after: t.id, objects: [copy] });
        created.push(copy.id);
        continue;
      }
      const patch = placementPatch(o, next);
      if (!Object.keys(patch).length) continue;
      if (o.kind === 'group' && resized) scaleChildren(draft, args.slide, t.id, sx, sy);
      patchObject(draft, args.slide, t.id, { ...patch, ...(resized ? staleRaster(o) : {}) } as ObjectPatch);
      touched.push(t.id);
    }
    if (copies.length) insertObjectsAfter(draft, args.slide, copies);
    const changed = [...touched, ...created];
    if (!changed.length) return undefined;
    // a imagem pronta de um grupo acima não mostra mais o que mudou dentro dele
    staleGroups(draft, args.slide, groupsAbove(draft, args.slide, changed));
    fitGroupBoxes(draft, args.slide, parentsOf(draft, args.slide, changed), tight);
    return args.copy ? { slide: args.slide, slides: [args.slide], objects: created } : undefined;
  },
});

// ---------------------------------------------------------------------------
// Cortar imagem (Formato da Imagem › Cortar)
// ---------------------------------------------------------------------------

export interface CropImageArgs {
  slide: SlideId;
  id: ObjectId;
  /** Frações cortadas de cada lado da imagem ORIGINAL (FORMATO §6.1; negativo = encolher). */
  crop: Insets;
  /** Caixa nova do objeto (referencial do pai): o pedaço visível. */
  box: { x: number; y: number; w: number; h: number };
}

const fraction = (n: number): number => round(n, CANVAS_PRECISION.fraction);

/** O corte gravado, arredondado como o comando grava (`null` = sem corte ou tudo 0). */
function cropValues(c: Insets | undefined): Insets | null {
  if (!c) return null;
  const r = { l: fraction(c.l), t: fraction(c.t), r: fraction(c.r), b: fraction(c.b) };
  return r.l === 0 && r.t === 0 && r.r === 0 && r.b === 0 ? null : r;
}

/**
 * Corta a imagem: grava `image.crop` (frações; tudo 0 = sem corte, a chave sai) e a caixa nova
 * (o pedaço visível) numa entrada. Rotação e espelho não mudam (o corte é no referencial da
 * imagem, antes do espelho, como no render). Como o `canvas.transform`: a caixa de um grupo
 * acima é refeita quando a imagem sai dela (corte negativo, descortar), sem mudar o mundo dos
 * irmãos, e a imagem pronta dos grupos acima fica `stale`. Corte igual ao gravado (os 4 valores,
 * não a ordem das chaves) não vira `image` novo.
 */
export const cropImage = defineCommand<CropImageArgs>({
  id: 'picture.crop',
  label: 'Cortar imagem',
  apply(draft, args) {
    const o = requireObject(draft, args.slide, args.id);
    if (o.kind !== 'image') throw new CommandError('Só imagens podem ser cortadas.');
    const lock = lockedOwner(draft, args.slide, args.id);
    if (lock) throw lockedError(lock);
    const c = {
      l: fraction(args.crop.l),
      t: fraction(args.crop.t),
      r: fraction(args.crop.r),
      b: fraction(args.crop.b),
    };
    if (c.l + c.r >= 1 || c.t + c.b >= 1) throw new CommandError('O corte não pode esconder a imagem inteira.');
    const none = c.l === 0 && c.t === 0 && c.r === 0 && c.b === 0;
    const { crop: _old, ...rest } = o.image;
    const image = (none ? rest : { ...rest, crop: c }) as ImageRef;
    const old = cropValues(o.image.crop);
    const sameCrop = none
      ? old === null
      : old !== null && old.l === c.l && old.t === c.t && old.r === c.r && old.b === c.b;
    const patch: Writable<ObjectPatch<'image'>> = placementPatch(o, applyTransform(o, args.box));
    if (!sameCrop) patch.image = image;
    if (!Object.keys(patch).length) return;
    // grupos acima: os de caixa JUSTA continuam justos (lidos ANTES de mexer — E01)
    const above = groupsAbove(draft, args.slide, [args.id]);
    const tight = tightGroups(draft, args.slide, above);
    patchObject(draft, args.slide, args.id, patch, 'image');
    staleGroups(draft, args.slide, above);
    fitGroupBoxes(draft, args.slide, parentsOf(draft, args.slide, [args.id]), tight);
  },
});

// ---------------------------------------------------------------------------
// Losango de ajuste (presets com `adjust`)
// ---------------------------------------------------------------------------

export interface SetAdjustArgs {
  slide: SlideId;
  id: ObjectId;
  /** Ajustes novos (unidades OOXML do preset; os não citados ficam). */
  adjust: Readonly<Record<string, number>>;
}

/**
 * Muda os ajustes do preset (o losango amarelo do PowerPoint), numa entrada. A geometria muda: a
 * imagem pronta da forma e a dos grupos acima ficam `stale` (a caixa não muda).
 */
export const setAdjust = defineCommand<SetAdjustArgs>({
  id: 'shape.adjust',
  label: 'Ajustar forma',
  apply(draft, args) {
    const o = requireObject(draft, args.slide, args.id);
    const geometry = 'geometry' in o ? (o.geometry as Geometry | undefined) : undefined;
    if (!geometry || !('preset' in geometry)) throw new CommandError('Esta forma não tem ajustes.');
    const lock = lockedOwner(draft, args.slide, args.id);
    if (lock) throw lockedError(lock);
    const adjust: Record<string, number> = { ...geometry.adjust };
    let changed = false;
    for (const [k, v] of Object.entries(args.adjust)) {
      const n = Math.round(v);
      if (adjust[k] !== n) changed = true;
      adjust[k] = n;
    }
    if (!changed) return;
    patchObject(draft, args.slide, args.id, { geometry: { ...geometry, adjust }, ...staleRaster(o) } as ObjectPatch);
    staleGroups(draft, args.slide, groupsAbove(draft, args.slide, [args.id]));
  },
});

// ---------------------------------------------------------------------------
// Leitura para testes e para a interface
// ---------------------------------------------------------------------------

/** Matriz do PAI de `id` no slide (produto das matrizes dos grupos acima). */
export function parentMatrixIn(doc: EditorDoc | DraftDoc, slide: SlideId, id: ObjectId): Matrix2D {
  let m: Matrix2D = IDENTITY;
  for (const a of placeOfObject(doc, slide, id)?.ancestors ?? []) {
    const g = readObject(doc, slide, a);
    if (g) m = multiply(m, objectMatrix(g));
  }
  return m;
}

/** Matriz de MUNDO (no slide) de `id`, ou `null` se não está no slide. */
export function worldMatrixIn(doc: EditorDoc, slide: SlideId, id: ObjectId): Matrix2D | null {
  const o = readObject(doc, slide, id);
  return o ? multiply(parentMatrixIn(doc, slide, id), objectMatrix(o)) : null;
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts — pedido 2 do E01)
// ---------------------------------------------------------------------------

/**
 * O projeto sintético tem um GRUPO girado (30°) e espelhado com caixa FOLGADA, um grupo aninhado
 * girado e espelhado, uma imagem dentro do grupo e uma forma de topo: cada amostra força um
 * caminho do comando (caixa do grupo recalculada, filhos escalados, cópias inseridas na lista).
 */
export const CONTRACT_SAMPLES: ContractSamples = {
  'canvas.transform': (f) => [
    // filho do grupo girado/espelhado sai da caixa (que é refeita, sem mudar o mundo dos irmãos),
    // muda de tamanho, gira e espelha
    { slide: f.slide, items: [{ id: f.shape, x: -20, y: -15, w: 70, h: 45, rot: 20, flipH: true }] },
    // o grupo redimensionado e girado: filhos (e o grupo aninhado) escalam junto
    { slide: f.slide, items: [{ id: f.group, w: 260, h: 55, rot: 300 }], label: 'Redimensionar' },
    // filho do grupo ANINHADO: as caixas dos dois grupos acima
    { slide: f.slide, items: [{ id: f.nestedChild, x: -30, y: 10, rot: 90 }] },
    // Ctrl+arrastar: cópias (um grupo aninhado e a forma de topo com link) acima dos originais
    {
      slide: f.slide,
      items: [
        { id: f.nested, x: 70, y: 40 },
        { id: f.top, x: 600, y: 320 },
      ],
      copy: true,
    },
  ],
  'picture.crop': (f) => [
    { slide: f.slide, id: f.image, crop: { l: 0.1, t: 0, r: 0.2, b: 0.05 }, box: { x: 66, y: 0, w: 42, h: 38 } },
    // corte negativo (a imagem encolhe dentro da caixa — FORMATO §6.1)
    { slide: f.slide, id: f.image, crop: { l: -0.1, t: 0, r: 0, b: 0 }, box: { x: 54, y: 0, w: 66, h: 40 } },
  ],
  // as formas do projeto sintético são `rect` (sem losango na interface): o comando não confere os
  // nomes do preset — aqui vale a forma do patch (a chave de topo `geometry` inteira) e a validade
  'shape.adjust': (f) => [
    { slide: f.slide, id: f.nestedChild, adjust: { adj: 25000 } },
    { slide: f.slide, id: f.top, adjust: { adj1: 18750.4, adj2: 50000 } },
  ],
};
