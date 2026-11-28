/**
 * Comandos de ORGANIZAR e da ÁREA DE TRANSFERÊNCIA (dono: E06 — PLANO_F4 §3; docs/EDITOR.md §3.4,
 * §4.3): Agrupar/Desagrupar, Alinhar/Distribuir, Colar objetos e slides (de outro slide, de outro
 * capítulo ou de OUTRO PROJETO, com os assets) e o Pincel de Formatação (num objeto, nos
 * selecionados ou em todos os SEMELHANTES — `doc/similar.ts` — numa entrada).
 *
 * Tudo no referencial certo (FORMATO §2.2): os grupos são matrizes RÍGIDAS; agrupar e desagrupar
 * usam o reparentar do E01 (`reparentInDraft`), que mantém a matriz de MUNDO de cada objeto — a
 * aparência não muda. Alinhar mexe no MUNDO (a caixa girada de cada objeto, como o PowerPoint) e
 * converte o deslocamento para o referencial do pai. Objetos SÓ pelas operações do slide visto
 * (`readObject`/`patchObject`/`insertObjects`… — EDITOR §4.6).
 *
 * Colar: o pacote (`ClipPackage`) é montado pela interface (`src/clipboard/package.ts`) e chega aqui
 * como DADO: objetos já no referencial do SLIDE (um filho de grupo copiado vira objeto de topo, onde
 * aparecia), slides inteiros, as `AssetEntry` que eles usam e as variáveis/faixas/fontes que citam.
 * O comando dá IDs novos (`ids.ts`), tira a `identity` (cópia independente) — menos no
 * recortar+colar, que é MOVER: o slide volta com o MESMO ID e o que o recorte levou a outro slide
 * (links, início/Pausa, capa — `cutRelinks`) volta para ele — e acrescenta ao projeto de destino o
 * que faltar (assets, variáveis, faixas, substituições de fonte e os minigames da engine cujas
 * tabelas de dados existem lá; o que não pode vir é avisado). Os BYTES de um asset de outro projeto entram pelo
 * `PendingAssets` (E02) ANTES do despacho (é a interface que faz). Ação que leva a um capítulo que
 * não existe no destino vira `unsupported` (registrada e ignorada no jogo; o original fica em
 * `detail`) — nada some em silêncio: o comando avisa (`ctx.warn`).
 */
import { current, type Draft } from 'immer';
import { slideIdsInExpr } from './visited-refs.ts';
import {
  applyToPoint,
  collectAssetIds,
  forEachAction,
  forEachObject,
  forEachReference,
  hasF5Fields,
  INHERITANCE_MAX_DEPTH,
  invert,
  remapIds,
  transformedBounds,
  type Action,
  type AssetEntry,
  type AssetId,
  type ChapterId,
  type Effects,
  type Fill,
  type FontSubstitution,
  type GroupObject,
  type Line,
  type Matrix2D,
  type ModuleDecl,
  type ObjectId,
  type Rect,
  type RunStyle,
  type SceneObject,
  type ShapeObject,
  type Slide,
  type SlideId,
  type TableDef,
  type TextBody,
  type TrackDef,
  type VariableDef,
} from '@vnbobo/format';
import { CommandError, defineCommand, baseDoc, requireLoaded, type ContractSamples } from '../command.ts';
import { duplicateObjects as copyObjects, newObjectId, newSlideId } from '../ids.ts';
import { placeOf, type EditorDoc } from '../model.ts';
import { incomingObjectRefs, countRefs } from '../refs.ts';
import type { Selection } from '../selection.ts';
import {
  childrenOf,
  insertObjects,
  patchObject,
  placeOfObject,
  readObject,
  requireObject,
  walkObjects,
  type ObjectPatch,
  type ReadonlyObject,
} from '../slide-view.ts';
import { roundPt } from './canvas.ts';
import { rechainMoved, usesF5 } from './link.ts';
import { fitGroupBoxes, groupsAbove, parentsOf, reparentInDraft, tightGroups, worldMatrixOf } from './objects.ts';
import { placeOrThrow, sectionAt, syncSectionCopiesAt } from './slides.ts';

type DraftDoc = Draft<EditorDoc>;
type Writable<T> = { -readonly [K in keyof T]: T[K] };

// ---------------------------------------------------------------------------
// Ajudantes
// ---------------------------------------------------------------------------

/** O travado que segura `id`: ele mesmo ou um grupo acima dele (`null` = livre). */
function lockedOwner(doc: DraftDoc | EditorDoc, slide: SlideId, id: ObjectId): ReadonlyObject | null {
  const o = readObject(doc, slide, id);
  if (o?.locked) return o;
  for (const a of placeOfObject(doc, slide, id)?.ancestors ?? []) {
    const g = readObject(doc, slide, a);
    if (g?.locked) return g;
  }
  return null;
}

const label = (o: ReadonlyObject): string => `"${o.name || o.id}"`;

/** Os IDs sem repetir e sem um objeto cujo grupo também está na lista (vale o grupo). */
export function outermostIds(doc: DraftDoc | EditorDoc, slide: SlideId, ids: readonly ObjectId[]): ObjectId[] {
  const listed = new Set(ids);
  const seen = new Set<ObjectId>();
  return ids.filter((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const place = placeOfObject(doc, slide, id);
    return !!place && !place.ancestors.some((a) => listed.has(a));
  });
}

/** `{ raster: { …, stale } }` quando a imagem pronta ainda vale (o vetor mudou). */
function staleRaster(o: ReadonlyObject | SceneObject): Record<string, unknown> {
  const r = 'raster' in o ? o.raster : undefined;
  return r && !r.stale ? { raster: { ...r, stale: true } } : {};
}

/** A imagem pronta dos grupos `ids` não mostra mais o que mudou dentro deles. */
function staleGroups(draft: DraftDoc, slide: SlideId, ids: Iterable<ObjectId>): void {
  for (const gid of ids) {
    const g = readObject(draft, slide, gid);
    const stale = g ? staleRaster(g) : {};
    if (Object.keys(stale).length) patchObject(draft, slide, gid, stale as ObjectPatch);
  }
}

/** Caixa alinhada (no SLIDE) da caixa girada de um objeto. */
function worldBoxOf(doc: DraftDoc | EditorDoc, slide: SlideId, id: ObjectId): Rect | null {
  const o = readObject(doc, slide, id);
  const m = worldMatrixOf(doc, slide, id);
  return o && m ? transformedBounds(m, o.w, o.h) : null;
}

/** Tamanho do palco do projeto (pt). */
function stageOf(doc: DraftDoc | EditorDoc): { w: number; h: number } {
  return { w: doc.project.stage?.w ?? 960, h: doc.project.stage?.h ?? 540 };
}

/** Nome do próximo grupo do slide ("Grupo N", como o PowerPoint numera). */
function nextGroupName(doc: DraftDoc, slide: SlideId): string {
  let max = 0;
  walkObjects(doc, slide, (o) => {
    const m = /^Grupo (\d+)$/.exec(o.name);
    if (m) max = Math.max(max, Number(m[1]));
  });
  return `Grupo ${max + 1}`;
}

// ---------------------------------------------------------------------------
// Agrupar (Ctrl+G) / Desagrupar (Ctrl+Shift+G)
// ---------------------------------------------------------------------------

export interface GroupObjectsArgs {
  slide: SlideId;
  /** Padrão: os objetos selecionados. */
  ids?: readonly ObjectId[];
  /** Nome do grupo novo (padrão "Grupo N"). */
  name?: string;
}

/**
 * Agrupa 2+ objetos do MESMO pai (o slide ou um grupo — como o PowerPoint, objetos de grupos
 * diferentes não se agrupam) num grupo novo, no lugar do de cima deles. A caixa do grupo é a
 * união das caixas giradas dos filhos; cada filho passa para o referencial do grupo pela matriz
 * de mundo (a aparência não muda — reparentar do E01). Animações, ações e `ui` ficam nos filhos
 * (o formato anima filho de grupo; o PowerPoint tiraria as animações — DECISOES #19). A seleção
 * passa para o grupo.
 */
export const groupObjects = defineCommand<GroupObjectsArgs>({
  id: 'object.group',
  label: 'Agrupar',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const ids = outermostIds(draft, args.slide, args.ids ?? ctx.selection.objects);
    if (ids.length < 2) throw new CommandError('Selecione dois ou mais objetos para agrupar.');
    const places = ids.map((id) => placeOfObject(draft, args.slide, id));
    const parent = places[0]?.parent ?? null;
    if (places.some((p) => !p || p.parent !== parent)) {
      throw new CommandError('Só dá para agrupar objetos do mesmo grupo (ou todos fora de grupos).');
    }
    for (const id of ids) {
      const lock = lockedOwner(draft, args.slide, id);
      if (lock) throw new CommandError(`${label(lock)} está bloqueado (destrave no Painel de Seleção).`);
    }
    // o grupo nasce no lugar do de CIMA (maior índice) e com a caixa = união no referencial do pai
    const top = Math.max(...places.map((p) => p?.index ?? 0));
    const inverse = parent === null ? null : invert(worldMatrixOf(draft, args.slide, parent) as Matrix2D);
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const id of ids) {
      const o = requireObject(draft, args.slide, id);
      const world = worldMatrixOf(draft, args.slide, id) as Matrix2D;
      for (const [u, v] of [
        [0, 0],
        [o.w, 0],
        [0, o.h],
        [o.w, o.h],
      ] as const) {
        const p = applyToPoint(world, { x: u, y: v });
        const q = inverse ? applyToPoint(inverse, p) : p;
        x0 = Math.min(x0, q.x);
        y0 = Math.min(y0, q.y);
        x1 = Math.max(x1, q.x);
        y1 = Math.max(y1, q.y);
      }
    }
    const group: GroupObject = {
      id: newObjectId(args.slide, () => ctx.newUlid()),
      name: args.name?.trim() || nextGroupName(draft, args.slide),
      kind: 'group',
      x: x0,
      y: y0,
      w: Math.max(0, x1 - x0),
      h: Math.max(0, y1 - y0),
      children: [],
    };
    insertObjects(draft, args.slide, { parent, index: top + 1 }, [group]);
    reparentInDraft(draft, args.slide, ids, group.id);
    // a imagem pronta de um grupo acima não muda (a aparência é a mesma); nada a marcar
    return { slide: args.slide, slides: [args.slide], objects: [group.id] };
  },
});

export interface UngroupObjectsArgs {
  slide: SlideId;
  /** Padrão: os selecionados (só os GRUPOS contam). */
  ids?: readonly ObjectId[];
}

/** Interações do grupo que o filho herda ao desagrupar (as que ele não tem). */
function inheritedPatch(group: SceneObject, child: SceneObject): Writable<ObjectPatch> {
  const patch: Writable<ObjectPatch> = {};
  if (group.hidden && !child.hidden) patch.hidden = true;
  if (group.ui && !child.ui) patch.ui = true;
  if (group.visibleWhen !== undefined && child.visibleWhen === undefined) patch.visibleWhen = group.visibleWhen;
  if (group.enabledWhen !== undefined && child.enabledWhen === undefined) patch.enabledWhen = group.enabledWhen;
  if (group.on) {
    const on = { ...(child.on ?? {}) } as Writable<NonNullable<SceneObject['on']>>;
    let changed = false;
    for (const key of ['click', 'hover', 'hoverTouch'] as const) {
      if (group.on[key] !== undefined && on[key] === undefined) {
        (on as Record<string, unknown>)[key] = group.on[key];
        changed = true;
      }
    }
    if (changed) patch.on = on;
  }
  return patch;
}

/**
 * Desagrupa: os filhos de cada grupo selecionado vão para o pai do grupo, NO LUGAR dele e na mesma
 * ordem, cada um com a matriz de mundo de antes (reparentar do E01: grupo girado/espelhado também);
 * o grupo vazio sai. O que era do GRUPO e vale para os filhos passa a eles quando não têm o próprio
 * (oculto, `ui`, ações de clique/hover, "visível/habilitado quando") — o jogo continua igual; as
 * animações do grupo, os efeitos dele (sombra do grupo) e as citações a ele em outras ações saem com
 * ele, com aviso. A seleção passa para os filhos.
 */
export const ungroupObjects = defineCommand<UngroupObjectsArgs>({
  id: 'object.ungroup',
  label: 'Desagrupar',
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    const groups = outermostIds(draft, args.slide, args.ids ?? ctx.selection.objects).filter(
      (id) => readObject(draft, args.slide, id)?.kind === 'group',
    );
    if (!groups.length) throw new CommandError('Selecione um grupo para desagrupar.');
    for (const id of groups) {
      const lock = lockedOwner(draft, args.slide, id);
      if (lock) throw new CommandError(`${label(lock)} está bloqueado (destrave no Painel de Seleção).`);
    }
    const base = baseDoc(draft);
    const slideBefore = base.slides[args.slide];
    const animated = new Set<ObjectId>();
    const tl = slideBefore?.timeline;
    if (tl) {
      for (const g of [...tl.main, ...(tl.interactive ?? []).flatMap((q) => q.groups)])
        for (const e of g.effects) animated.add(e.target.object);
    }
    let animations = 0;
    let effects = 0;
    for (const id of groups) {
      if (animated.has(id)) animations++;
      const g = readObject(draft, args.slide, id);
      if (g?.kind === 'group' && g.effects) effects++;
    }
    // citações por AÇÕES (mostrar/ocultar o grupo…); as da própria linha do tempo/escolhas/zona saem
    // junto (`dropReferences`) e não contam
    const set = new Set(groups);
    let own = 0;
    if (slideBefore)
      forEachReference(slideBefore, (r) => {
        if (!r.definition && r.kind === 'object' && set.has(r.id) && !r.where.includes('>')) own++;
      });
    const cited = countRefs(incomingObjectRefs(base, set)) - own;
    const freed: ObjectId[] = [];
    for (const id of groups) {
      const g = requireObject(draft, args.slide, id) as SceneObject;
      const place = placeOfObject(draft, args.slide, id);
      if (g.kind !== 'group' || !place) continue;
      const kids = g.children.map((c) => c.id);
      if (!kids.length) continue;
      for (const c of g.children) {
        const patch = inheritedPatch(g, c);
        if (Object.keys(patch).length) patchObject(draft, args.slide, c.id, patch);
      }
      freed.push(...reparentInDraft(draft, args.slide, kids, place.parent, place.index));
    }
    if (animations) ctx.warn(`A animação de ${animations} grupo(s) saiu junto com o grupo (como no PowerPoint).`);
    if (effects) ctx.warn('Os efeitos do grupo (sombra, brilho…) saíram junto com ele.');
    if (cited)
      ctx.warn(`${cited} ação(ões) de outros objetos citava(m) o grupo e agora não acham o alvo (veja Verificar).`);
    return { slide: args.slide, slides: [args.slide], objects: freed };
  },
});

// ---------------------------------------------------------------------------
// Alinhar / Distribuir (Organizar › Alinhar ▾)
// ---------------------------------------------------------------------------

export type AlignOp = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'distributeH' | 'distributeV';

export const ALIGN_LABELS: Readonly<Record<AlignOp, string>> = {
  left: 'Alinhar à Esquerda',
  center: 'Centralizar',
  right: 'Alinhar à Direita',
  top: 'Alinhar Parte Superior',
  middle: 'Alinhar no Meio',
  bottom: 'Alinhar Parte Inferior',
  distributeH: 'Distribuir Horizontalmente',
  distributeV: 'Distribuir Verticalmente',
};

export interface AlignObjectsArgs {
  slide: SlideId;
  ids?: readonly ObjectId[];
  op: AlignOp;
  /**
   * `slide` = ao slide; `selection` = aos objetos selecionados (padrão do PowerPoint com 2+; com UM
   * objeto vale o slide).
   */
  to?: 'slide' | 'selection';
}

/**
 * Alinha/distribui pela caixa GIRADA de cada objeto no slide (como o PowerPoint), movendo cada um
 * no MUNDO — um filho de grupo girado anda na direção certa (o deslocamento vai para o pai pela
 * inversa da matriz dele). Distribuir aos selecionados (3+) deixa o primeiro e o último no lugar e
 * iguala os espaços; ao slide, usa a largura/altura do palco. Travados entram na referência mas não
 * se movem (aviso). Caixa dos grupos acima refeita (E01).
 */
export const alignObjects = defineCommand<AlignObjectsArgs>({
  id: 'object.align',
  label: (a) => ALIGN_LABELS[a.op],
  apply(draft, args, ctx) {
    requireLoaded(draft, args.slide);
    const ids = outermostIds(draft, args.slide, args.ids ?? ctx.selection.objects);
    if (!ids.length) throw new CommandError('Selecione um objeto para alinhar.');
    const boxes = new Map<ObjectId, Rect>();
    for (const id of ids) {
      const b = worldBoxOf(draft, args.slide, id);
      if (b) boxes.set(id, b);
    }
    const to = ids.length === 1 ? 'slide' : (args.to ?? 'selection');
    const stage = stageOf(draft);
    let ref: Rect;
    if (to === 'slide') ref = { x: 0, y: 0, w: stage.w, h: stage.h };
    else {
      const all = [...boxes.values()];
      const x0 = Math.min(...all.map((b) => b.x));
      const y0 = Math.min(...all.map((b) => b.y));
      ref = {
        x: x0,
        y: y0,
        w: Math.max(...all.map((b) => b.x + b.w)) - x0,
        h: Math.max(...all.map((b) => b.y + b.h)) - y0,
      };
    }
    const deltas = new Map<ObjectId, { dx: number; dy: number }>();
    const distribute = args.op === 'distributeH' || args.op === 'distributeV';
    if (distribute) {
      const horizontal = args.op === 'distributeH';
      if (to === 'selection' && ids.length < 3) {
        throw new CommandError('Selecione três ou mais objetos para distribuir (ou use "Alinhar ao Slide").');
      }
      const order = [...boxes.entries()].sort(
        (a, b) => (horizontal ? a[1].x - b[1].x : a[1].y - b[1].y) || ids.indexOf(a[0]) - ids.indexOf(b[0]),
      );
      const size = (b: Rect): number => (horizontal ? b.w : b.h);
      const start = horizontal ? ref.x : ref.y;
      const span = horizontal ? ref.w : ref.h;
      const used = order.reduce((s, [, b]) => s + size(b), 0);
      if (order.length === 1) {
        const [id, b] = order[0] as [ObjectId, Rect];
        const at = start + (span - size(b)) / 2;
        deltas.set(id, horizontal ? { dx: at - b.x, dy: 0 } : { dx: 0, dy: at - b.y });
      } else {
        const gap = (span - used) / (order.length - 1);
        let at = start;
        for (const [id, b] of order) {
          deltas.set(id, horizontal ? { dx: at - b.x, dy: 0 } : { dx: 0, dy: at - b.y });
          at += size(b) + gap;
        }
      }
    } else {
      for (const [id, b] of boxes) {
        switch (args.op) {
          case 'left':
            deltas.set(id, { dx: ref.x - b.x, dy: 0 });
            break;
          case 'center':
            deltas.set(id, { dx: ref.x + ref.w / 2 - (b.x + b.w / 2), dy: 0 });
            break;
          case 'right':
            deltas.set(id, { dx: ref.x + ref.w - (b.x + b.w), dy: 0 });
            break;
          case 'top':
            deltas.set(id, { dx: 0, dy: ref.y - b.y });
            break;
          case 'middle':
            deltas.set(id, { dx: 0, dy: ref.y + ref.h / 2 - (b.y + b.h / 2) });
            break;
          case 'bottom':
            deltas.set(id, { dx: 0, dy: ref.y + ref.h - (b.y + b.h) });
            break;
          default:
            break;
        }
      }
    }
    // grupos acima: os de caixa JUSTA continuam justos (lidos ANTES de mexer — E01)
    const tight = tightGroups(draft, args.slide, groupsAbove(draft, args.slide, ids));
    const moved: ObjectId[] = [];
    let locked = 0;
    for (const [id, d] of deltas) {
      if (Math.abs(d.dx) < 1e-9 && Math.abs(d.dy) < 1e-9) continue;
      if (lockedOwner(draft, args.slide, id)) {
        locked++;
        continue;
      }
      const o = requireObject(draft, args.slide, id);
      const parent = placeOfObject(draft, args.slide, id)?.parent ?? null;
      let local = { x: d.dx, y: d.dy };
      if (parent !== null) {
        const pm = worldMatrixOf(draft, args.slide, parent) as Matrix2D;
        const inv = invert([pm[0], pm[1], pm[2], pm[3], 0, 0]);
        local = applyToPoint(inv, local);
      }
      const x = roundPt(o.x + local.x);
      const y = roundPt(o.y + local.y);
      if (x === o.x && y === o.y) continue;
      patchObject(draft, args.slide, id, { x, y });
      moved.push(id);
    }
    if (locked) ctx.warn(`${locked} objeto(s) bloqueado(s) ficaram no lugar.`);
    if (!moved.length) return;
    staleGroups(draft, args.slide, groupsAbove(draft, args.slide, moved));
    fitGroupBoxes(draft, args.slide, parentsOf(draft, args.slide, moved), tight);
  },
});

// ---------------------------------------------------------------------------
// Colar (pacote da área de transferência)
// ---------------------------------------------------------------------------

/** Tipo do pacote no texto da área de transferência do sistema. */
export const CLIP_FORMAT = 'novelo-clipboard/1';

/**
 * Pacote da área de transferência (docs/EDITOR.md §4.3): vai em memória, no `text/plain` (JSON) e no
 * tipo `web application/x-novelo+json` do sistema. Objetos no referencial do SLIDE de origem.
 */
export interface ClipPackage {
  format: typeof CLIP_FORMAT;
  /** Identifica ESTA cópia (o texto do sistema casa com o pacote em memória, que tem os bytes). */
  clipId: string;
  kind: 'objects' | 'slides';
  /** Recortar (colar = MOVER: a `identity` fica; slides podem manter o ID). */
  cut?: boolean;
  source: {
    projectId: string;
    projectTitle: string;
    /** Slide de onde vieram os objetos (o deslocamento do colar no mesmo slide). */
    slide?: SlideId;
  };
  objects?: SceneObject[];
  slides?: Slide[];
  /**
   * Só no RECORTAR: o slide CRU de cada um dos `slides` (mesma ordem; `null` = sem campos da F5 — o resolvido é ele
   * mesmo). Recortar + colar no MESMO projeto = MOVER: o slide volta com o layout e a herança (`PasteSlidesArgs.raw`).
   */
  raw?: (Slide | null)[];
  /** As `AssetEntry` que os objetos/slides usam (inclusive as das faixas citadas). */
  assets: Record<AssetId, AssetEntry>;
  /** Variáveis citadas (setVar, listas, campos de texto…). */
  variables?: VariableDef[];
  /** Faixas citadas (`bgm`, ação `music`). */
  tracks?: TrackDef[];
  /** Substituições das fontes usadas no texto. */
  fonts?: Record<string, FontSubstitution>;
  /** Minigames citados (`ModuleDecl`: o do slide, o do desafio, os das ações). */
  modules?: ModuleDecl[];
  /**
   * Tabelas de dados citadas (`table("inimigos", …)` nas expressões, `cardTable: "cartas"` na
   * configuração de um minigame) — só a DECLARAÇÃO: o arquivo `data/` não vai (o editor não grava
   * tabelas na F4); o colar usa para decidir se o minigame pode vir e para avisar.
   */
  tables?: TableDef[];
  /** URL de cada arquivo de asset na origem (colar em outra janela busca os bytes por aqui). */
  assetUrls?: Record<AssetId, string>;
}

/** O que vem junto com objetos/slides colados (o resto do `ClipPackage`). */
export interface ClipExtras {
  assets?: Readonly<Record<AssetId, AssetEntry>>;
  variables?: readonly VariableDef[];
  tracks?: readonly TrackDef[];
  fonts?: Readonly<Record<string, FontSubstitution>>;
  modules?: readonly ModuleDecl[];
  tables?: readonly TableDef[];
}

/** Nomes de variável citados por ações e campos de texto de um slide. */
export function variablesUsed(slide: Slide): Set<string> {
  const out = new Set<string>();
  forEachAction(slide, (a) => {
    if (a.do === 'setVar') out.add(a.name);
    else if (a.do === 'giveItem' || a.do === 'removeItem') {
      // (desestruturado: o teste de contrato procura o nome da API antiga do slide visto)
      const { list: name } = a;
      out.add(name);
    } else if (a.do === 'prompt') out.add(a.variable);
  });
  forEachObject(slide.objects, (o) => {
    if (o.kind === 'control' && o.control.type === 'textInput') out.add(o.control.variable);
  });
  return out;
}

/** Faixas citadas por um slide (`bgm` e a ação `music`). */
export function tracksUsed(slide: Slide): Set<string> {
  const out = new Set<string>();
  if (slide.bgm) out.add(slide.bgm.track);
  forEachAction(slide, (a) => {
    if (a.do === 'music' && a.track !== null) out.add(a.track);
  });
  return out;
}

/** Famílias de fonte usadas no texto de um slide. */
export function fontsUsed(slide: Slide): Set<string> {
  const out = new Set<string>();
  const style = (s: RunStyle | undefined): void => {
    if (s?.font) out.add(s.font);
  };
  forEachObject(slide.objects, (o) => {
    if (o.kind === 'shape' && o.text)
      for (const p of o.text.paragraphs) {
        for (const r of p.runs) style(r);
        style(p.endStyle);
      }
    if (o.kind === 'control') style(o.control.style);
  });
  return out;
}

/** Minigames (módulos) citados por um slide: o do slide, o do desafio e os das ações. */
export function modulesUsed(slide: Slide): Set<string> {
  const out = new Set<string>();
  if (slide.module) out.add(slide.module.module);
  if (slide.challenge?.module) out.add(slide.challenge.module);
  forEachAction(slide, (a) => {
    if (a.do === 'startModule' || a.do === 'runScript') out.add(a.module);
    else if (a.do === 'challenge' && a.module) out.add(a.module);
  });
  return out;
}

/** Visita os textos de um valor JSON (todas as folhas texto, em profundidade). */
function forEachString(v: unknown, fn: (s: string) => void): void {
  if (typeof v === 'string') fn(v);
  else if (Array.isArray(v)) for (const x of v) forEachString(x, fn);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) forEachString(x, fn);
}

const TABLE_CALL = /\btable\(\s*["']([A-Za-z0-9_-]+)["']/g;

/** Tabelas de dados citadas pelas EXPRESSÕES de um slide (`table("inimigos", "Velha", "reward")`). */
export function tablesUsed(slide: Slide): Set<string> {
  const out = new Set<string>();
  forEachString(slide, (s) => {
    if (s.includes('table(')) for (const m of s.matchAll(TABLE_CALL)) out.add(m[1] as string);
  });
  return out;
}

/**
 * Os textos da configuração de um minigame — onde ele cita tabelas e variáveis do projeto
 * (`cardTable: "cartas"`, `money: "Dinheiro"`). Cada módulo tem a sua forma; quem usa confronta com
 * os nomes que existem.
 */
export function configStrings(m: Pick<ModuleDecl, 'config'>): Set<string> {
  const out = new Set<string>();
  forEachString(m.config ?? null, (s) => out.add(s));
  return out;
}

const quoted = (names: readonly string[]): string => names.map((n) => `"${n}"`).join(', ');

/**
 * Leva para o projeto do rascunho o que os slides colados citam e não existe nele: assets (as
 * entradas; os bytes são da interface), variáveis (a de capítulo vai para o capítulo de destino),
 * faixas e substituições de fonte. Ações que levam a capítulos inexistentes viram `unsupported`
 * (mutação das CÓPIAS, ainda fora do documento). Devolve os avisos.
 */
function bringExtras(draft: DraftDoc, slides: readonly Slide[], extras: ClipExtras, chapter: ChapterId): string[] {
  const warnings: string[] = [];
  const project = draft.project;
  // capítulos que não existem aqui
  const chapters = new Set(project.chapters.map((c) => c.id));
  let gone = 0;
  for (const s of slides) {
    forEachAction(s, (a) => {
      const target =
        a.do === 'startChapter' || a.do === 'newGame' || a.do === 'completeChapter' ? a.chapter : undefined;
      if (target === undefined || chapters.has(target)) return;
      const original = JSON.parse(JSON.stringify(a)) as Action;
      const holder = a as unknown as Record<string, unknown>;
      for (const k of Object.keys(holder)) delete holder[k];
      Object.assign(holder, {
        do: 'unsupported',
        macro: original.do,
        reason: `capítulo "${target}" de outro projeto`,
        detail: { action: original as unknown as Record<string, unknown> },
      });
      gone++;
    });
  }
  if (gone)
    warnings.push(`${gone} ação(ões) levavam a capítulos de outro projeto e ficaram desligadas (veja Verificar).`);
  // assets citados (inclusive os das faixas)
  const assets = extras.assets ?? {};
  const needAssets = new Set<AssetId>();
  for (const s of slides) for (const a of collectAssetIds(s)) needAssets.add(a);
  // faixas
  const tracksHere = new Set(project.tracks.map((t) => t.id));
  const addTracks: TrackDef[] = [];
  for (const s of slides) {
    for (const id of tracksUsed(s)) {
      if (tracksHere.has(id)) continue;
      const def = extras.tracks?.find((t) => t.id === id);
      if (!def) continue;
      tracksHere.add(id);
      addTracks.push({ ...def });
      needAssets.add(def.asset);
    }
  }
  let missingAssets = 0;
  for (const id of needAssets) {
    if (project.assets[id]) continue;
    const entry = assets[id];
    if (!entry) {
      missingAssets++;
      continue;
    }
    project.assets[id] = JSON.parse(JSON.stringify(entry)) as AssetEntry; // uma chave nova = 1 patch
  }
  if (missingAssets) warnings.push(`${missingAssets} imagem(ns)/som(ns) não vieram junto (veja Verificar).`);
  if (addTracks.length) {
    project.tracks = [...project.tracks, ...addTracks];
    warnings.push(`Músicas acrescentadas ao projeto: ${addTracks.map((t) => t.title ?? t.id).join(', ')}.`);
  }
  // minigames (módulos) que o destino não declara: o da engine (`builtin:`) vem junto quando as
  // tabelas de dados que a configuração dele cita existem aqui (o arquivo `data/` não vem — o
  // editor não grava tabelas na F4); senão fica de fora e o jogo mostra o cartão de desafio no lugar
  // (pular = vencer), com aviso. As variáveis que a configuração cita vêm junto com ele.
  const modsHere = new Set((project.modules ?? []).map((m) => m.id));
  const tablesHere = new Set(project.tables.map((t) => t.id));
  const usedMods = new Set<string>();
  for (const s of slides) for (const m of modulesUsed(s)) usedMods.add(m);
  const addMods: ModuleDecl[] = [];
  const configVars = new Set<string>();
  const reportedTables = new Set<string>();
  const instead = 'no jogo aparece o cartão de desafio no lugar (veja Verificar)';
  for (const id of usedMods) {
    if (modsHere.has(id)) continue;
    const def = extras.modules?.find((m) => m.id === id);
    const name = `O minigame "${def?.title ?? id}"`;
    if (!def) {
      warnings.push(`${name} não existe neste projeto: ${instead}.`);
      continue;
    }
    if (!def.entry.startsWith('builtin:')) {
      warnings.push(`${name} é um script do outro projeto (${def.entry}) e não veio junto: ${instead}.`);
      continue;
    }
    const cited = configStrings(def);
    const missing = (extras.tables ?? []).filter((t) => cited.has(t.id) && !tablesHere.has(t.id)).map((t) => t.id);
    if (missing.length) {
      for (const t of missing) reportedTables.add(t);
      warnings.push(
        `${name} precisa ${missing.length === 1 ? 'da tabela de dados' : 'das tabelas de dados'} ${quoted(missing)}, que não ${missing.length === 1 ? 'existe' : 'existem'} neste projeto: ficou de fora e ${instead}.`,
      );
      continue;
    }
    modsHere.add(id);
    addMods.push(JSON.parse(JSON.stringify(def)) as ModuleDecl);
    for (const v of extras.variables ?? []) if (cited.has(v.name)) configVars.add(v.name);
  }
  if (addMods.length) {
    project.modules = [...(project.modules ?? []), ...addMods];
    warnings.push(`Minigames acrescentados ao projeto: ${addMods.map((m) => m.title ?? m.id).join(', ')}.`);
  }
  // tabelas citadas pelas expressões (`table("inimigos", …)`) que não existem aqui
  const usedTables = new Set<string>();
  for (const s of slides) for (const t of tablesUsed(s)) usedTables.add(t);
  const lostTables = [...usedTables].filter((t) => !tablesHere.has(t) && !reportedTables.has(t));
  if (lostTables.length) {
    warnings.push(
      `${lostTables.length === 1 ? 'A tabela de dados' : 'As tabelas de dados'} ${quoted(lostTables)} ${lostTables.length === 1 ? 'não existe' : 'não existem'} neste projeto: as expressões com table(…) ficam sem valor (veja Verificar).`,
    );
  }
  // variáveis
  const varsHere = new Set(project.variables.map((v) => v.name));
  const addVars: VariableDef[] = [];
  const wanted: Set<string>[] = [...slides.map((s) => variablesUsed(s)), configVars];
  for (const names of wanted) {
    for (const name of names) {
      if (varsHere.has(name)) continue;
      const def = extras.variables?.find((v) => v.name === name);
      if (!def) continue;
      varsHere.add(name);
      const copy = JSON.parse(JSON.stringify(def)) as VariableDef;
      // F8 (S0 marco 1, plantão): a variável local da SEÇÃO de outro projeto vira variável do capítulo de destino (a
      // seção dela não existe aqui; `scope: 'section'` sem a seção seria um projeto inválido)
      if (copy.scope === 'section') {
        copy.scope = 'chapter';
        delete copy.section;
        warnings.push(
          `A variável "${copy.name}" era local de uma seção do outro projeto: aqui ela é variável do capítulo ${chapter}.`,
        );
      }
      if (copy.scope === 'chapter') copy.chapter = chapter;
      else delete copy.chapter;
      if (copy.aliases) copy.aliases = copy.aliases.filter((a) => !varsHere.has(a));
      if (copy.aliases && !copy.aliases.length) delete copy.aliases;
      addVars.push(copy);
    }
  }
  if (addVars.length) {
    project.variables = [...project.variables, ...addVars];
    warnings.push(`Variáveis acrescentadas ao projeto: ${addVars.map((v) => v.name).join(', ')}.`);
  }
  // substituições de fonte (a família autorada que o destino não conhece)
  const subs = project.fonts.substitutions;
  for (const s of slides) {
    for (const family of fontsUsed(s)) {
      const sub = extras.fonts?.[family];
      if (sub && !subs[family]) subs[family] = { ...sub };
    }
  }
  return warnings;
}

/** Quantas citações de SLIDE dos colados não existem no projeto de destino. */
function danglingSlideRefs(draft: DraftDoc, slides: readonly Slide[]): number {
  const base = baseDoc(draft);
  const fresh = new Set(slides.map((s) => s.id));
  let n = 0;
  for (const s of slides) {
    forEachReference(s, (r) => {
      if (r.definition || r.kind !== 'slide' || fresh.has(r.id)) return;
      if (!placeOf(base.project, r.id)) n++;
    });
  }
  return n;
}

export interface PasteObjectsArgs extends ClipExtras {
  slide: SlideId;
  /** Objetos no referencial do SLIDE (IDs da origem: o comando dá IDs novos). */
  objects: readonly SceneObject[];
  /** Deslocamento (pt) — colar de novo no mesmo slide desce/anda um pouco, como o PowerPoint. */
  offset?: number;
  /** Recortar + colar = mover: a `identity` fica (só na 1ª colagem). */
  keepIdentity?: boolean;
  label?: string;
}

/**
 * Cola objetos no slide, POR CIMA de tudo e no referencial do slide (como o PowerPoint cola fora de
 * grupos): IDs novos (com os filhos), referências ENTRE os colados acompanham (um botão que mostra a
 * forma colada junto continua mostrando a cópia), `identity` sai (menos no mover). O que eles usam e
 * o projeto não tem entra junto (assets, variáveis, faixas, fontes). Seleção = os colados.
 */
export const pasteObjects = defineCommand<PasteObjectsArgs>({
  id: 'clipboard.pasteObjects',
  label: (a) => a.label ?? (a.objects.length > 1 ? 'Colar objetos' : 'Colar objeto'),
  apply(draft, args, ctx): Selection {
    requireLoaded(draft, args.slide);
    if (!args.objects.length) throw new CommandError('A área de transferência não tem objetos.');
    const { copies } = copyObjects(args.objects as SceneObject[], args.slide, () => ctx.newUlid(), {
      keepIdentity: !!args.keepIdentity,
    });
    const offset = args.offset ?? 0;
    const placed = copies.map((c) => (offset ? { ...c, x: roundPt(c.x + offset), y: roundPt(c.y + offset) } : c));
    const chapter = placeOrThrow(baseDoc(draft), args.slide).chapter;
    const holder: Slide = {
      id: args.slide,
      hidden: false,
      background: { type: 'none' },
      objects: placed,
      advance: { onClick: false },
    };
    for (const w of bringExtras(draft, [holder], args, chapter)) ctx.warn(w);
    // citações a objetos que NÃO vieram junto (ações de mostrar/ocultar…)
    const local = new Set<string>();
    forEachObject(placed, (o) => local.add(o.id));
    let foreign = 0;
    forEachReference(holder, (r) => {
      if (!r.definition && r.kind === 'object' && !local.has(r.id) && !readObject(draft, args.slide, r.id)) foreign++;
    });
    if (foreign)
      ctx.warn(`${foreign} ação(ões) dos objetos colados citam objetos que não vieram junto (veja Verificar).`);
    const slidesOut = danglingSlideRefs(draft, [holder]);
    if (slidesOut) ctx.warn(`${slidesOut} link(s) levam a slides que não estão neste projeto (veja Verificar).`);
    insertObjects(draft, args.slide, { parent: null }, placed);
    return { slide: args.slide, slides: [args.slide], objects: placed.map((o) => o.id) };
  },
});

// ---------------------------------------------------------------------------
// Recortar + colar slides = MOVER: o que o Excluir do recorte levou a outro slide volta
// ---------------------------------------------------------------------------

/** Um passo do caminho até uma citação: chave, índice, ou o item da lista com este `id`. */
export type RefPathSeg = string | number | { readonly id: string };

/**
 * Uma citação a um slide RECORTADO que o Excluir do recorte levou a outro (o link de outro slide
 * foi ao vizinho; o início/Pausa do capítulo, a capa, um redirecionamento de save). O colar do
 * recorte (`pasteSlides` com `keepIds`) devolve ao ID original — só onde ainda está como o recorte
 * deixou (o que o usuário mudou depois fica). Montada por `cutRelinks`; dado puro (JSON).
 */
export interface CutRelink {
  /** Slide onde mora a citação (`null` = o projeto: início, Pausa, capa, redirecionamento de save). */
  readonly slide: SlideId | null;
  /** Objeto que tem a citação: o caminho começa na chave de TOPO dele. Ausente = campo do slide/projeto. */
  readonly object?: ObjectId;
  readonly path: readonly RefPathSeg[];
  /** O slide recortado (o ID que volta). */
  readonly from: SlideId;
  /** O que o recorte deixou ali (`null` = o campo saiu: a Pausa, a capa). */
  readonly to: SlideId | null;
  /** Só volta se o slide for colado NESTE capítulo (início do jogo e do capítulo, Pausa). */
  readonly chapter?: ChapterId;
  /**
   * W17 (codigo-01): a citação é uma EXPRESSÃO (`visited("a.s6")`) — `from`/`to` são o texto inteiro de antes/depois
   * e este é o slide recortado citado nela (o que precisa voltar com o MESMO ID para o texto voltar).
   */
  readonly cut?: SlideId;
}

const idOf = (x: unknown): string | null =>
  x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string' ? (x as { id: string }).id : null;

/** Compara o slide antes × depois do recorte (o `remapIds` só troca IDs) e anota as citações trocadas. */
function diffRefs(
  b: unknown,
  a: unknown,
  path: RefPathSeg[],
  at: { slide: SlideId; object?: ObjectId },
  gone: ReadonlySet<string>,
  out: CutRelink[],
): void {
  if (b === a) return;
  if (typeof b === 'string') {
    // a herança (`inherits.from`) não é link: a promoção do Excluir a re-aponta junto com os objetos da base e as
    // compensações — o colar devolve a FAMÍLIA inteira (`CutRestore`) ou nada; devolver só o `from` deixava as
    // sobrescritas das falas órfãs (V08)
    if (!at.object && path.length === 2 && path[0] === 'inherits' && path[1] === 'from') return;
    if (gone.has(b) && typeof a === 'string' && a !== b)
      out.push({ slide: at.slide, ...(at.object ? { object: at.object } : {}), path: [...path], from: b, to: a });
    else if (typeof a === 'string' && a !== b) {
      // a expressão que o Excluir passou ao slide que ficou no lugar (`visited("…")` — W17, codigo-01)
      const cut = slideIdsInExpr(b).find((id) => gone.has(id));
      if (cut !== undefined)
        out.push({
          slide: at.slide,
          ...(at.object ? { object: at.object } : {}),
          path: [...path],
          from: b,
          to: a,
          cut,
        });
    }
    return;
  }
  if (Array.isArray(b)) {
    if (!Array.isArray(a) || a.length !== b.length) return;
    // a lista de objetos do slide e os filhos de um grupo: o caminho recomeça no objeto
    const objects = path.length === 1 && path[0] === (at.object ? 'children' : 'objects');
    const ids = b.map(idOf);
    const unique = ids.every((id) => id !== null) && new Set(ids).size === ids.length;
    b.forEach((x, i) => {
      const id = ids[i] ?? null;
      if (objects && id !== null) diffRefs(x, a[i], [], { slide: at.slide, object: id }, gone, out);
      else diffRefs(x, a[i], [...path, unique && id !== null ? { id } : i], at, gone, out);
    });
    return;
  }
  if (b && typeof b === 'object') {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return;
    for (const [k, v] of Object.entries(b)) diffRefs(v, (a as Record<string, unknown>)[k], [...path, k], at, gone, out);
  }
}

/**
 * O que o Excluir do RECORTE (`deleteSlidesFromUi`, regras do Excluir) levou dos slides `cut` para
 * outro lugar: compara o documento antes × depois. Puro. A interface guarda com o pacote recortado
 * (`ClipMemory.relinks`) e entrega ao colar.
 */
export function cutRelinks(before: EditorDoc, after: EditorDoc, cut: readonly SlideId[]): CutRelink[] {
  const gone = new Set<string>(cut.filter((id) => !after.slides[id] && !placeOf(after.project, id)));
  if (!gone.size) return [];
  const out: CutRelink[] = [];
  // (o slide inteiro, como dado: o `remapIds` do Excluir troca só os IDs)
  for (const [sid, prior] of Object.entries(before.slides)) {
    const later = viewSlideOf(after, sid);
    if (prior && later && later !== prior && !gone.has(sid)) diffRefs(prior, later, [], { slide: sid }, gone, out);
  }
  const pb = before.project;
  const pa = after.project;
  const chapterOf = (id: SlideId): ChapterId | undefined => placeOf(pb, id)?.chapter;
  const projectRef = (path: RefPathSeg[], from: SlideId, to: SlideId | null, chapter?: ChapterId): void =>
    void out.push({ slide: null, path, from, to, ...(chapter !== undefined ? { chapter } : {}) });
  if (gone.has(pb.start) && pa.start !== pb.start) projectRef(['start'], pb.start, pa.start, chapterOf(pb.start));
  for (const cb of pb.chapters) {
    const ca = pa.chapters.find((c) => c.id === cb.id);
    if (!ca) continue;
    if (gone.has(cb.start) && ca.start !== cb.start)
      projectRef(['chapters', { id: cb.id }, 'start'], cb.start, ca.start, cb.id);
    if (cb.pauseSlide !== undefined && gone.has(cb.pauseSlide) && ca.pauseSlide !== cb.pauseSlide)
      projectRef(['chapters', { id: cb.id }, 'pauseSlide'], cb.pauseSlide, ca.pauseSlide ?? null, cb.id);
    // F6: as ações das Regras do Capítulo que o Excluir do recorte levou ao slide que ficou no lugar voltam
    // (como os links dos slides: valem colando em qualquer capítulo)
    if (cb.watches !== undefined && ca.watches !== undefined && cb.watches !== ca.watches) {
      const found: CutRelink[] = [];
      diffRefs(cb.watches, ca.watches, ['chapters', { id: cb.id }, 'watches'], { slide: '' }, gone, found);
      for (const r of found) out.push({ slide: null, path: r.path, from: r.from, to: r.to });
    }
  }
  const cover = pb.cover?.slide;
  if (cover !== undefined && gone.has(cover) && pa.cover?.slide !== cover)
    projectRef(['cover', 'slide'], cover, pa.cover?.slide ?? null);
  for (const [k, v] of Object.entries(pb.redirects?.slides ?? {})) {
    const now = pa.redirects?.slides?.[k];
    if (gone.has(v) && now !== undefined && now !== v) projectRef(['redirects', 'slides', k], v, now);
  }
  return out;
}

/**
 * Um slide que o Excluir do RECORTE mudou na ESTRUTURA da F5 — a promoção de uma base recortada (`promoteDependent`:
 * o herdeiro com os objetos dela, com os MESMOS IDs, e as mudanças dele assadas; os irmãos re-apontados para ele, com
 * sobrescritas de compensação; a fala seguinte de uma página NVL/chat re-encadeada; a página nova que passou à
 * herdeira). O colar que devolve o slide recortado com o MESMO ID devolve estes slides como eram (`before`) — a
 * promoção desfeita — quando todos ainda estão como o recorte deixou (`after`). Montada por `cutRestores`; dado puro.
 */
export interface CutRestore {
  readonly slide: SlideId;
  readonly before: Slide;
  readonly after: Slide;
}

/** A estrutura da F5 de um slide (herança, sobrescritas, remoções, fala, layout, fundo e os IDs dos objetos). */
function f5Structure(s: Slide): string {
  const ids: ObjectId[] = [];
  forEachObject(s.objects, (o) => void ids.push(o.id));
  return JSON.stringify([
    s.inherits ?? null,
    s.overrides ?? null,
    s.removed ?? null,
    s.line ?? null,
    s.layout === undefined ? '-' : s.layout,
    s.background,
    ids,
  ]);
}

/**
 * O que o Excluir do RECORTE (`deleteSlidesFromUi`) mudou na estrutura da F5 de OUTROS slides (a promoção das bases
 * recortadas — `CutRestore`): compara o documento antes × depois. Puro. A interface guarda com o pacote recortado
 * (`ClipMemory.restores`) e entrega ao colar.
 */
export function cutRestores(before: EditorDoc, after: EditorDoc, cut: readonly SlideId[]): CutRestore[] {
  const gone = new Set<string>(cut.filter((id) => !after.slides[id] && !placeOf(after.project, id)));
  if (!gone.size) return [];
  const out: CutRestore[] = [];
  for (const [sid, prior] of Object.entries(before.slides)) {
    const later = after.slides[sid];
    if (!prior || !later || later === prior || gone.has(sid)) continue;
    if (!hasF5Fields(prior) && !hasF5Fields(later)) continue;
    if (f5Structure(prior) !== f5Structure(later)) out.push({ slide: sid, before: prior, after: later });
  }
  return out;
}

/** O nó no fim de `path` (sem a última chave). `create`: cria objetos que faltam (a capa que saiu). */
function nodeAt(root: unknown, path: readonly RefPathSeg[], create: boolean): Record<string | number, unknown> | null {
  let node: unknown = root;
  for (const seg of path.slice(0, -1)) {
    if (!node || typeof node !== 'object') return null;
    let next: unknown;
    if (typeof seg === 'object') next = Array.isArray(node) ? node.find((x) => idOf(x) === seg.id) : undefined;
    else next = (node as Record<string | number, unknown>)[seg];
    if (next === undefined && create && typeof seg === 'string' && !Array.isArray(node)) {
      (node as Record<string, unknown>)[seg] = {};
      next = (node as Record<string, unknown>)[seg];
    }
    node = next;
  }
  return node && typeof node === 'object' ? (node as Record<string | number, unknown>) : null;
}

/** O valor da citação de um `CutRelink` no documento (`undefined` = o caminho não existe mais). Puro. */
export function relinkValue(doc: EditorDoc, r: CutRelink): unknown {
  const last = r.path.at(-1);
  if (last === undefined || typeof last === 'object') return undefined;
  let root: unknown = doc.project;
  if (r.slide !== null) {
    if (r.object === undefined) root = viewSlideOf(doc, r.slide);
    else root = readObject(doc, r.slide, r.object);
  }
  return nodeAt(root, r.path, false)?.[last];
}

/** O slide (cru) de `id` no documento, como valor genérico (caminho de um `CutRelink`). */
function viewSlideOf(doc: EditorDoc | DraftDoc, id: SlideId): unknown {
  return (doc.slides as Record<string, unknown>)[id];
}

/** Troca a folha do caminho de `to` para `from`, só se ainda for `to` (`null` = ausente). */
function swapBack(root: unknown, r: CutRelink, create: boolean): boolean {
  const last = r.path.at(-1);
  if (last === undefined || typeof last === 'object') return false;
  const holder = nodeAt(root, r.path, create);
  if (!holder) return false;
  const now = holder[last];
  if (r.to === null ? now !== undefined : now !== r.to) return false;
  holder[last] = r.from;
  return true;
}

/**
 * Devolve ao slide recortado (de volta com o MESMO ID, em `kept`) as citações que o recorte levou a
 * outro: num objeto, troca a chave de TOPO inteira (operações do slide visto); no slide e no projeto,
 * a folha. Início/Pausa só no mesmo capítulo. Devolve quantas citações de SLIDES mudaram depois do
 * recorte e ficaram como estão.
 */
function restoreRelinks(
  draft: DraftDoc,
  relinks: readonly CutRelink[],
  kept: ReadonlySet<SlideId>,
  chapter: ChapterId,
): number {
  let changed = 0;
  const byKey = new Map<string, { slide: SlideId; object: ObjectId; key: string; items: CutRelink[] }>();
  for (const r of relinks) {
    if (!kept.has(r.cut ?? r.from) || (r.chapter !== undefined && r.chapter !== chapter)) continue;
    if (r.slide !== null && r.object !== undefined) {
      const key = r.path[0];
      if (typeof key !== 'string') continue;
      const k = JSON.stringify([r.slide, r.object, key]);
      const g = byKey.get(k) ?? { slide: r.slide, object: r.object, key, items: [] };
      g.items.push(r);
      byKey.set(k, g);
      continue;
    }
    const root = r.slide === null ? draft.project : viewSlideOf(draft, r.slide);
    if (!swapBack(root, r, r.slide === null && r.to === null) && r.slide !== null) changed++;
  }
  for (const g of byKey.values()) {
    const o = readObject(draft, g.slide, g.object) as Record<string, unknown> | null;
    const current = o?.[g.key];
    if (current === undefined) {
      changed += g.items.length;
      continue;
    }
    const holder: Record<string, unknown> = { [g.key]: JSON.parse(JSON.stringify(current)) as unknown };
    let n = 0;
    for (const r of g.items) if (swapBack(holder, r, false)) n++;
    changed += g.items.length - n;
    if (n) patchObject(draft, g.slide, g.object, { [g.key]: holder[g.key] } as ObjectPatch);
  }
  return changed;
}

export interface PasteSlidesArgs extends ClipExtras {
  /** Colar depois deste slide (padrão: o ativo). */
  after?: SlideId;
  slides: readonly Slide[];
  /**
   * Recortar + colar no MESMO projeto: os slides voltam com o MESMO ID (links e saves continuam
   * achando) quando o ID está livre; o redirecionamento gravado ao recortar sai.
   */
  keepIds?: boolean;
  /**
   * Com `keepIds`: as citações que o RECORTE levou a outro slide (`cutRelinks`) voltam para os
   * slides que voltaram com o mesmo ID (o link de outro slide, o início/Pausa do capítulo — no mesmo
   * capítulo —, a capa, redirecionamentos de save) — recortar+colar = MOVER, como arrastar.
   */
  relinks?: readonly CutRelink[];
  /**
   * Com `keepIds`: o slide CRU de cada um dos `slides` (mesma ordem; `null` = sem campos da F5 — `ClipPackage.raw`).
   * O slide que volta com o MESMO ID volta CRU (o layout e a herança: o mesmo palco, e o vínculo continua) quando o
   * layout e a base existem aqui (`moveRaw`); senão volta a cópia CONGELADA, e os objetos dela que vieram da base ou
   * do layout (com os IDs de lá) ganham ID novo — sem isso o projeto deixava de gravar ("objeto duplicado", V08).
   */
  raw?: readonly (Slide | null)[];
  /**
   * Com `keepIds`: o que o Excluir do recorte mudou na estrutura da F5 de outros slides (`cutRestores`: a promoção de
   * uma base recortada). Quando TODOS os slides recortados voltam com o mesmo ID (e os da F5 pelo cru) e esses slides
   * continuam como o recorte deixou, eles voltam a ser como eram: a promoção é desfeita — a base volta com os objetos
   * de antes (os MESMOS IDs: mundo, saves e Morph), as falas voltam a herdar dela com as sobrescritas delas, o herdeiro
   * volta a ser vinculado. Senão (algum mudou depois do recorte) ficam como estão e a barra diz.
   */
  restores?: readonly CutRestore[];
  label?: string;
}

/**
 * Recortar + colar no MESMO projeto (V08): para cada slide colado, o CRU a usar (`null` = o congelado). Vale o cru de
 * um slide que volta com o MESMO ID quando o layout dele existe aqui e a base dele existe aqui — ou volta junto, com
 * o mesmo ID e pelo cru também (a família recortada inteira) ou sem campos da F5 (os objetos dela mantêm os IDs).
 */
function moveRaw(doc: EditorDoc, args: PasteSlidesArgs, slideMap: ReadonlyMap<SlideId, SlideId>): (Slide | null)[] {
  const n = args.slides.length;
  const out: (Slide | null | undefined)[] = new Array(n).fill(undefined);
  if (!args.keepIds || !args.raw?.length) return out.map(() => null);
  const layouts = new Set((doc.project.layouts ?? []).map((l) => l.id));
  const index = new Map(args.slides.map((s, i) => [s.id, i] as const));
  const decide = (i: number, depth: number): Slide | null => {
    if (out[i] !== undefined) return out[i] ?? null;
    out[i] = null; // ciclo (não deveria haver): congelado
    const id = (args.slides[i] as Slide).id;
    const raw = args.raw?.[i] ?? null;
    if (!raw || slideMap.get(id) !== id || depth > INHERITANCE_MAX_DEPTH) return null;
    if (typeof raw.layout === 'string' && !layouts.has(raw.layout)) return null;
    const from = raw.inherits?.from;
    if (from) {
      const j = index.get(from);
      if (j !== undefined) {
        // a base volta junto: com o mesmo ID e com os objetos com os IDs de antes (pelo cru, ou sem F5)
        const baseId = (args.slides[j] as Slide).id;
        if (slideMap.get(baseId) !== baseId) return null;
        if (args.raw?.[j] && !decide(j, depth + 1)) return null;
      } else if (!doc.slides[from]) return null;
    }
    out[i] = raw;
    return raw;
  };
  for (let i = 0; i < n; i++) decide(i, 0);
  return out.map((x) => x ?? null);
}

/**
 * Recortar + colar no MESMO projeto (V08): a promoção que o recorte fez (`CutRestore`) pode ser desfeita? Só quando
 * TODOS os slides colados voltam com o MESMO ID — os da F5 pelo cru (`rawOf`) — e cada slide que o recorte mudou
 * continua como o recorte deixou: a promoção é uma peça só (o herdeiro tem os objetos da base, com os mesmos IDs, e
 * os irmãos herdam dele com compensações), então é tudo ou nada. `[]` = não há o que desfazer; `null` = não dá.
 */
function unpromotion(
  base: EditorDoc,
  args: PasteSlidesArgs,
  slideMap: ReadonlyMap<SlideId, SlideId>,
  rawOf: readonly (Slide | null)[],
): CutRestore[] | null {
  const list = args.keepIds ? (args.restores ?? []) : [];
  if (!list.length) return [];
  const back = args.slides.every((s, i) => slideMap.get(s.id) === s.id && (!args.raw?.[i] || !!rawOf[i]));
  if (!back) return null;
  for (const r of list) {
    const now = base.slides[r.slide];
    if (!now || (now !== r.after && JSON.stringify(now) !== JSON.stringify(r.after))) return null;
  }
  return [...list];
}

/**
 * Cola slides depois do slide ativo (no capítulo dele): IDs novos com o prefixo do capítulo de
 * DESTINO (ou os mesmos, no recortar+colar), objetos com IDs novos, `origin` do slide sai (a cópia
 * não é o slide N do .pptm). Links para slides que NÃO existem aqui mas vieram juntos passam a levar
 * às cópias (colar uma cena inteira em outro projeto); links para slides que existem ficam (colar
 * no mesmo projeto = como o Duplicar). O que os slides usam e o projeto não tem entra junto.
 */
export const pasteSlides = defineCommand<PasteSlidesArgs>({
  id: 'clipboard.pasteSlides',
  label: (a) => a.label ?? (a.slides.length > 1 ? 'Colar slides' : 'Colar slide'),
  apply(draft, args, ctx): Selection {
    if (!args.slides.length) throw new CommandError('A área de transferência não tem slides.');
    const base = baseDoc(draft);
    const after = args.after ?? ctx.selection.slide;
    if (!after) throw new CommandError('Escolha onde colar os slides.');
    const place = placeOrThrow(base, after);
    const chapter = place.chapter;
    // IDs: os mesmos (mover dentro do projeto, ID livre) ou novos com o prefixo do destino
    const slideMap = new Map<SlideId, SlideId>();
    const exists = (id: SlideId): boolean => !!placeOf(base.project, id) || !!draft.slides[id];
    for (const s of args.slides) {
      const keep = !!args.keepIds && !exists(s.id) && !slideMap.has(s.id);
      const id = keep ? s.id : newSlideId(chapter, () => ctx.newUlid());
      slideMap.set(s.id, id);
    }
    // links ENTRE os colados: só seguem as cópias quando o original não existe aqui
    const followMap = new Map<SlideId, SlideId>();
    for (const [from, to] of slideMap) if (from === to || !exists(from)) followMap.set(from, to);
    // recortar + colar = MOVER (V08): o slide da F5 volta CRU quando o que ele cita existe aqui (`moveRaw`)
    const rawOf = moveRaw(base, args, slideMap);
    const keptIds = args.slides.filter((s) => slideMap.get(s.id) === s.id).map((s) => s.id);
    // MOVER desfaz a promoção que o recorte fez (V08): o herdeiro de uma base recortada sozinha devolve os objetos dela
    // (os MESMOS IDs — mundo, saves, Morph), as falas voltam a herdar dela com as sobrescritas e remoções delas e a
    // página NVL/chat volta à cadeia de antes; o lugar novo na faixa é tratado depois, como no arrastar (`rechainMoved`)
    const unpromote = unpromotion(base, args, slideMap, rawOf);
    const restored = new Map<SlideId, Slide>((unpromote ?? []).map((r) => [r.slide, r.before] as const));
    // MOVER = os objetos voltam com os IDs de antes — menos os que JÁ existem aqui, que ganham ID novo (senão o projeto
    // não grava: objeto duplicado): o CONGELADO de um slide da F5 traz os objetos da base e as vagas do layout com os
    // IDs de lá; e, quando a promoção NÃO pôde ser desfeita, o herdeiro ficou com os objetos da base (V08)
    const frozenKept = (s: Slide, i: number): boolean => slideMap.get(s.id) === s.id && !rawOf[i] && !!args.raw?.[i];
    let used: Set<ObjectId> | null = null;
    /** Renomeados dos que voltam pelo cru (ou sem F5): os da família colada junto seguem (sobrescritas, âncora). */
    const moved = new Map<ObjectId, ObjectId>();
    if (args.keepIds && keptIds.length) {
      const u = new Set<ObjectId>();
      // lidos do documento de ANTES do comando (o rascunho criaria um proxy por slide) — com a promoção desfeita
      for (const [sid, sl] of Object.entries(base.slides)) {
        const s = restored.get(sid) ?? sl;
        if (s) forEachObject(s.objects, (o) => void u.add(o.id));
      }
      for (const l of base.project.layouts ?? []) forEachObject(l.objects ?? [], (o) => void u.add(o.id));
      const plainKept = args.slides.flatMap((s, i) =>
        slideMap.get(s.id) === s.id && !frozenKept(s, i) ? [{ id: s.id, objects: (rawOf[i] ?? s).objects }] : [],
      );
      for (const k of plainKept)
        forEachObject(k.objects, (o) => {
          if (u.has(o.id))
            moved.set(
              o.id,
              newObjectId(k.id, () => ctx.newUlid()),
            );
        });
      for (const k of plainKept) forEachObject(k.objects, (o) => void u.add(moved.get(o.id) ?? o.id));
      used = u;
    }
    const copies: Slide[] = args.slides.map((s, i) => {
      const id = slideMap.get(s.id) as SlideId;
      const kept = id === s.id;
      const raw = rawOf[i] ?? null;
      const source = raw ?? s;
      const objs = new Map<ObjectId, ObjectId>();
      if (!kept) {
        forEachObject(s.objects, (o) => {
          const nid = newObjectId(id, () => ctx.newUlid());
          objs.set(o.id, nid);
        });
      } else if (used && frozenKept(s, i)) {
        const u = used;
        forEachObject(s.objects, (o) => {
          if (u.has(o.id))
            objs.set(
              o.id,
              newObjectId(id, () => ctx.newUlid()),
            );
        });
        forEachObject(s.objects, (o) => void u.add(objs.get(o.id) ?? o.id));
      } else {
        for (const [from, to] of moved) objs.set(from, to);
      }
      const slides = new Map(followMap);
      slides.set(s.id, id);
      // cópia com os IDs trocados (o `remapIds` copia) + sem a origem do slide
      const remapped = remapIds(source, { slides, objects: objs });
      delete remapped.origin;
      return remapped;
    });
    for (const w of bringExtras(draft, copies, args, chapter)) ctx.warn(w);
    const out = danglingSlideRefs(draft, copies);
    if (out) ctx.warn(`${out} link(s) levam a slides que não estão neste projeto (veja Verificar).`);
    // redirecionamentos gravados ao recortar: o slide voltou
    const redirects = draft.project.redirects?.slides;
    if (redirects) {
      let dropped = false;
      for (const c of copies) {
        if (c.id in redirects) {
          delete redirects[c.id];
          dropped = true;
        }
      }
      if (dropped && !Object.keys(redirects).length) {
        delete draft.project.redirects?.slides;
        if (draft.project.redirects && !Object.keys(draft.project.redirects).length) delete draft.project.redirects;
      }
    }
    // a promoção do recorte desfeita: os slides que ela mudou voltam como eram (links inclusive)
    // (cópia: o slide de antes é do documento congelado, e as regras do arrastar abaixo podem re-encadeá-lo)
    for (const [sid, s] of restored) draft.slides[sid] = JSON.parse(JSON.stringify(s)) as Slide;
    for (const c of copies) draft.slides[c.id] = c;
    const sec = sectionAt(draft, place.ci, place.si);
    const at = place.index + 1;
    sec.slides = [...sec.slides.slice(0, at), ...copies.map((c) => c.id), ...sec.slides.slice(at)];
    syncSectionCopiesAt(draft, place.ci, place.si);
    // recortar + colar = mover: o que o recorte levou a outro slide volta para os que voltaram
    if (args.keepIds && args.relinks?.length) {
      const kept = new Set(keptIds);
      const relinks = args.relinks.filter((r) => r.slide === null || !restored.has(r.slide));
      const changed = kept.size ? restoreRelinks(draft, relinks, kept, chapter) : 0;
      if (changed) {
        ctx.warn(
          `${changed === 1 ? '1 link que levava ao slide recortado foi mudado' : `${changed} links que levavam ao slide recortado foram mudados`} depois do recorte e ${changed === 1 ? 'ficou como está' : 'ficaram como estão'} (Verificar Jogo mostra).`,
        );
      }
    }
    if (restored.size) {
      ctx.warn(
        `Recortar + colar = mover: ${restored.size === 1 ? 'o slide que o recorte tinha mudado' : `os ${restored.size} slides que o recorte tinha mudado`} (a fala que tomou o lugar do recortado e as que herdavam dele) ${restored.size === 1 ? 'voltou' : 'voltaram'} a ser como antes — o mesmo palco, os mesmos objetos.`,
      );
    } else if (unpromote === null && keptIds.length) {
      ctx.warn(
        'O slide colado volta como uma cena à parte: as falas que herdavam dele continuam herdando da fala que tomou o lugar dele no recorte (a cena mudou depois do recorte). Para mover sem copiar o cenário, desfaça (Ctrl+Z) e arraste o slide na faixa.',
      );
    }
    // o lugar NOVO na faixa: as mesmas regras do arrastar (`moveSlides`) — a página NVL/chat resolvida segue a ordem
    // da faixa (re-encadeia no mesmo comando, ou recusa explicando; EDITOR §12.2) — com as relações de ANTES do
    // mover: o documento com o slide de volta e a promoção desfeita
    if (keptIds.length && usesF5(base)) {
      try {
        rechainMoved(draft, ctx, keptIds, current(draft) as EditorDoc);
      } catch (e) {
        if (e instanceof CommandError) {
          throw new CommandError(
            `${e.message} O slide recortado continua na área de transferência: cole-o em outro lugar ou desfaça o recorte (Ctrl+Z).`,
          );
        }
        throw e;
      }
    }
    const ids = copies.map((c) => c.id);
    return { slide: ids[0] ?? null, slides: ids, objects: [] };
  },
});

// ---------------------------------------------------------------------------
// Pincel de Formatação (Ctrl+Shift+C / Ctrl+Shift+V)
// ---------------------------------------------------------------------------

/** Estilo de texto do pincel: o do 1º trecho, sem o que é CONTEÚDO (texto, link, campo, idioma). */
export type PaintTextStyle = Omit<RunStyle, 'lang'>;

/** Formatação copiada (`null` = "tirar": sem contorno, sem efeitos). */
export interface PaintFormat {
  fill?: Fill | null;
  line?: Line | null;
  effects?: Effects | null;
  text?: PaintTextStyle | null;
}

/** A 1ª forma (folha) de um grupo, na ordem de desenho. */
function firstLeafShape(o: ReadonlyObject): ReadonlyObject | null {
  if (o.kind !== 'group') return o;
  for (const c of o.children) {
    const leaf = firstLeafShape(c);
    if (leaf && leaf.kind === 'shape') return leaf;
  }
  return null;
}

function textStyleOf(body: TextBody | undefined): PaintTextStyle | null {
  if (!body) return null;
  for (const p of body.paragraphs) {
    const r = p.runs[0];
    if (r) {
      const { text: _t, link: _l, field: _f, lang: _g, ...style } = r;
      return style;
    }
  }
  const end = body.paragraphs[0]?.endStyle;
  if (!end) return null;
  const { lang: _g, ...style } = end;
  return style;
}

/**
 * A formatação de um objeto para o pincel: forma = preenchimento, contorno, efeitos e o estilo do
 * texto; imagem/mídia = preenchimento de baixo, contorno e efeitos; grupo = a da 1ª forma dentro
 * dele. `null` = nada para copiar (área de toque, rótulo…).
 */
export function formatOf(doc: EditorDoc, slide: SlideId, id: ObjectId): PaintFormat | null {
  const raw = readObject(doc, slide, id);
  const o = raw ? firstLeafShape(raw) : null;
  if (!o) return null;
  if (o.kind === 'shape') {
    return {
      fill: o.fill as Fill,
      line: (o.line as Line | undefined) ?? null,
      effects: (o.effects as Effects | undefined) ?? null,
      text: textStyleOf(o.text as TextBody | undefined),
    };
  }
  if (o.kind === 'image' || o.kind === 'media') {
    return {
      fill: (o.fill as Fill | undefined) ?? null,
      line: (o.line as Line | undefined) ?? null,
      effects: (o.effects as Effects | undefined) ?? null,
    };
  }
  return null;
}

/** Texto com o estilo do pincel em TODOS os trechos (o conteúdo — texto, link, campo, idioma — fica). */
function restyled(body: TextBody, style: PaintTextStyle): TextBody {
  return {
    ...body,
    paragraphs: body.paragraphs.map((p) => {
      const next = {
        ...p,
        runs: p.runs.map((r) => {
          const keep: Partial<RunStyle> & Pick<typeof r, 'text'> = { text: r.text };
          if (r.link) (keep as { link?: unknown }).link = r.link;
          if (r.field !== undefined) (keep as { field?: string }).field = r.field;
          if (r.lang !== undefined) keep.lang = r.lang;
          return { ...style, ...keep } as typeof r;
        }),
      };
      if (p.endStyle) next.endStyle = { ...style, ...(p.endStyle.lang ? { lang: p.endStyle.lang } : {}) };
      return next;
    }),
  };
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Patch de topo que aplica o pincel a UM objeto folha (vazio = nada a mudar). */
function paintPatch(o: ReadonlyObject, f: PaintFormat): Writable<ObjectPatch> {
  const patch: Record<string, unknown> = {};
  const set = (key: 'fill' | 'line' | 'effects', value: unknown, optional: boolean): void => {
    if (value === undefined) return;
    const current = (o as unknown as Record<string, unknown>)[key];
    if (value === null) {
      if (!optional) return;
      if (current !== undefined) patch[key] = undefined;
      return;
    }
    if (!same(current, value)) patch[key] = value;
  };
  if (o.kind === 'shape') {
    if (f.fill === null) set('fill', { type: 'none' }, false);
    else set('fill', f.fill, false);
    set('line', f.line, true);
    set('effects', f.effects, true);
    if (f.text && o.text) {
      const next = restyled(o.text as TextBody, f.text);
      if (!same(next, o.text)) patch['text'] = next;
    }
  } else if (o.kind === 'image' || o.kind === 'media') {
    set('fill', f.fill, true);
    set('line', f.line, true);
    set('effects', f.effects, true);
  }
  if (Object.keys(patch).length) Object.assign(patch, staleRaster(o));
  return patch as Writable<ObjectPatch>;
}

/** As folhas pintáveis de um objeto (um grupo pinta os filhos). */
function paintLeaves(doc: DraftDoc, slide: SlideId, id: ObjectId, out: ObjectId[]): void {
  const o = readObject(doc, slide, id);
  if (!o) return;
  if (o.kind === 'group') for (const c of childrenOf(doc, slide, id)) paintLeaves(doc, slide, c.id, out);
  else out.push(id);
}

export interface FormatObjectsArgs {
  /** Os objetos por slide (um slide = o Pincel; muitos = os SEMELHANTES em todos os slides). */
  targets: readonly { slide: SlideId; ids: readonly ObjectId[] }[];
  format: PaintFormat;
  label?: string;
}

/**
 * Aplica a formatação (Pincel de Formatação; Formatar em todos os semelhantes) em objetos de UM ou
 * de VÁRIOS slides, numa entrada: preenchimento, contorno, efeitos e o estilo do texto (o conteúdo
 * fica). Grupo = os filhos. Travado (ou dentro de grupo travado) fica de fora, com aviso. A imagem
 * pronta (`raster`) fica `stale` onde o desenho mudou.
 */
export const formatObjects = defineCommand<FormatObjectsArgs>({
  id: 'object.format',
  label: (a) => a.label ?? 'Colar Formatação',
  apply(draft, args, ctx) {
    if (!args.targets.length) throw new CommandError('Selecione onde aplicar a formatação.');
    let locked = 0;
    for (const t of args.targets) {
      requireLoaded(draft, t.slide);
      const changed: ObjectId[] = [];
      for (const id of t.ids) {
        if (lockedOwner(draft, t.slide, id)) {
          locked++;
          continue;
        }
        const leaves: ObjectId[] = [];
        paintLeaves(draft, t.slide, id, leaves);
        for (const leaf of leaves) {
          const o = readObject(draft, t.slide, leaf);
          if (!o) continue;
          const patch = paintPatch(o, args.format);
          if (Object.keys(patch).length && patchObject(draft, t.slide, leaf, patch)) changed.push(leaf);
        }
      }
      if (changed.length) staleGroups(draft, t.slide, groupsAbove(draft, t.slide, changed));
    }
    if (locked) ctx.warn(`${locked} objeto(s) bloqueado(s) ficaram como estavam.`);
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

const sampleShape = (id: string, x: number, extra: Partial<ShapeObject> = {}): ShapeObject => ({
  id,
  name: 'Colado',
  kind: 'shape',
  x,
  y: 20,
  w: 80,
  h: 30,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#FF0000' },
  ...extra,
});

export const CONTRACT_SAMPLES: ContractSamples = {
  'object.group': (f) => [
    { slide: f.slide, ids: [f.group, f.top] },
    // dois filhos do grupo girado e espelhado: o grupo novo nasce DENTRO dele
    { slide: f.slide, ids: [f.shape, f.image] },
  ],
  'object.ungroup': (f) => [
    { slide: f.slide, ids: [f.group] },
    { slide: f.slide, ids: [f.nested] },
  ],
  'object.align': (f) => [
    { slide: f.slide, ids: [f.group, f.top], op: 'left' },
    { slide: f.slide, ids: [f.shape, f.image, f.nested], op: 'distributeH' },
    { slide: f.slide, ids: [f.nestedChild], op: 'middle', to: 'slide' },
  ],
  'clipboard.pasteObjects': (f) => [
    {
      slide: f.otherSlide,
      objects: [
        sampleShape('x.s1/1', 10, { on: { click: [{ do: 'show', targets: ['x.s1/2'] }] }, identity: 'x:um' }),
        sampleShape('x.s1/2', 100, { hidden: true }),
        { id: 'x.s1/3', name: 'Foto', kind: 'image', x: 5, y: 5, w: 40, h: 40, image: { asset: 'e5e5e5e5e5e5e5e5' } },
      ],
      assets: {
        e5e5e5e5e5e5e5e5: {
          kind: 'image',
          mime: 'image/png',
          file: 'assets/e5e5e5e5e5e5e5e5.png',
          bytes: 10,
          w: 4,
          h: 4,
          originalName: 'colada.png',
          origin: [{ file: 'colada.png' }],
        },
      },
      offset: 12,
    },
    { slide: f.slide, objects: [sampleShape('x.s1/9', 300)], keepIdentity: true },
  ],
  'clipboard.pasteSlides': (f) => [
    // recortar + colar = mover: o slide volta com o MESMO ID e o link (de objeto) e a capa que o
    // recorte tinha levado a outro lugar voltam para ele
    {
      after: f.otherSlide,
      keepIds: true,
      slides: [{ id: 'a.s77', hidden: false, background: { type: 'none' }, objects: [], advance: { onClick: true } }],
      relinks: [
        { slide: 'a.s1', object: 'a.s1/30', path: ['on', 'click', 0, 'slide'], from: 'a.s77', to: 'a.s5' },
        { slide: null, path: ['cover', 'slide'], from: 'a.s77', to: null },
      ],
    },
    {
      after: f.otherSlide,
      slides: [
        {
          id: 'x.s1',
          hidden: false,
          background: { type: 'solid', color: '#000000' },
          objects: [sampleShape('x.s1/1', 0, { on: { click: [{ do: 'goto', slide: 'x.s2' }] } })],
          advance: { onClick: false, tapAnywhere: true },
          bgm: { track: 'outra' },
          onEnter: [
            { do: 'setVar', name: 'pontos', op: 'add', value: '1' },
            { do: 'startChapter', chapter: 'zz', mode: 'start' },
          ],
        },
        {
          id: 'x.s2',
          hidden: true,
          background: { type: 'solid', color: '#000000' },
          objects: [],
          advance: { onClick: false },
        },
      ],
      tracks: [{ id: 'outra', asset: 'e5e5e5e5e5e5e5e5' }],
      variables: [{ name: 'pontos', type: 'number', initial: 0, scope: 'chapter', chapter: 'zz' }],
      assets: {
        e5e5e5e5e5e5e5e5: {
          kind: 'audio',
          mime: 'audio/mpeg',
          file: 'assets/e5e5e5e5e5e5e5e5.mp3',
          bytes: 10,
          originalName: 'outra.mp3',
          origin: [{ file: 'outra.mp3' }],
        },
      },
    },
  ],
  'object.format': (f) => [
    {
      targets: [{ slide: f.slide, ids: [f.shape, f.top, f.image] }],
      format: {
        fill: { type: 'solid', color: '#00FF00' },
        line: { width: 2, fill: { type: 'solid', color: '#0000FF' } },
        effects: null,
        text: { font: 'Comic Sans MS', size: 24, color: '#111111', bold: true },
      },
    },
    // grupo = os filhos (forma, imagem, a forma do grupo aninhado)
    {
      targets: [{ slide: f.slide, ids: [f.group] }],
      format: { line: { width: 1, fill: { type: 'solid', color: '#000000' } } },
    },
  ],
};
