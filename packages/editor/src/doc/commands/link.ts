/**
 * Comandos do SLIDE VINCULADO (dono: V02 — docs/PLANO_F5.md, EDITOR §12.2; semântica em FORMATO §5.3) —
 * PURO. A semântica mora no formato (`unlinkSlide`, `promoteDependent`, `collectWorldTargets`,
 * `inheritanceChain`…): aqui só se decide ONDE gravar e se grava o CRU.
 *
 * - **Nova Fala vinculada** (`insertLinkedLine`, chamada pelo `speech.newLine` — mesmo ID, mesmo
 *   Ctrl+Enter): "o que você vê em cima". Fala ADV vinculada → irmã com a MESMA base (1 salto), com
 *   CÓPIA das sobrescritas/remoções do atual (inclusive as do layout) e do falante/nome/expressão/lado/
 *   âncora (texto vazio); slide sem fala (a base, um passo de encenação) ou com objetos próprios → herda
 *   DELE; NVL/chat → herda do atual (a página é a cadeia) e a fala seguinte da página passa a herdar da
 *   nova (inserir no meio nunca tira fala da página). Copia `bgm` explícito, `transition`, `advance` e o
 *   `kind` (não herdam). No limite de 64 saltos nasce CONGELADA (`unlinkSlide` modo `inheritance`; NVL/
 *   chat com página nova) e a barra avisa. Sem layout (Fala v0): quem chama passa as caixas a esvaziar
 *   (`overrides.text`) e os objetos do kit cujos efeitos da timeline vêm junto.
 * - **Novo passo de movimento** (`newStep`): vinculado SEM fala do atual (as vagas somem), Morph,
 *   "após as animações"; arrastar os sprites grava `overrides.x/y` pelo alcance.
 * - **Desvincular** (`unlink`): `unlinkSlide` com o documento inteiro (todos os descendentes no MESMO
 *   comando), IDs `<slide>/<ULID>` e a linhagem `aliases`; modo `inheritance` = "Desvincular só a
 *   herança".
 * - **Restaurar herança** (`restoreInheritance`): tira chaves da sobrescrita de um objeto nesta fala.
 * - **Duplicar como slide comum** (`duplicatePlain`): cópia congelada (Ctrl+D + Desvincular `all`).
 * - Para `slides.ts`: `promotionPlan`/`promoteBases` (excluir base com dependentes = `promoteDependent`
 *   + `redirects.slides[base] = herdeiro`), `familyCopies` (copiar uma sequência = UM mapa para a família)
 *   e `rechainMoved` (mover para dentro/fora de uma página NVL/chat re-encadeia ou recusa).
 *
 * Ordem das ondas (FORMATO §5.3.7, PLANO_F5 §1.3): antes da P01 no portão global, a Nova Fala só grava
 * vinculados num projeto que JÁ usa a F5 (`linkedLinesFor`) — o resto continua com a Nova Fala v0
 * (cópia). `LINKED_BY_DEFAULT` vira `true` quando a P01 entrar (item do arquiteto de plantão).
 */
import { isDraft, current, type Draft } from 'immer';
import {
  collectWorldTargets,
  FormatError,
  forEachObject,
  hasF5Fields,
  INHERITANCE_MAX_DEPTH,
  inheritanceChain,
  isLinkedSlide,
  promoteDependent,
  remapIds,
  remapIdsWhere,
  unlinkSlide,
  type ChapterId,
  type EffectGroup,
  type LayoutId,
  type ObjectId,
  type ObjectOverride,
  type Project,
  type SceneObject,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, type ApplyContext, type ContractSamples } from '../command.ts';
import { newObjectId, newSlideId } from '../ids.ts';
import { isFullyLoaded, orderedSlideIds, placeOf, sectionKey, type EditorDoc, type SlidePlace } from '../model.ts';
import type { Selection } from '../selection.ts';
import { dependentsOf, directDependentsOf, ownObjects, removeObjectsIn, resolvedOf } from '../slide-view.ts';

type DraftDoc = Draft<EditorDoc>;

/**
 * A Nova Fala grava VINCULADOS por padrão? Antes da P01 (runtime resolvendo) no portão global, não: nenhum
 * produtor gravava campo da F5 (FORMATO §5.3.7) e só projetos que já usavam a F5 (`usesF5`) ganhavam falas
 * vinculadas. **LIGADO pela V03** (W9, onda 2 — encaminhado pelo arquiteto de plantão: a P01 está no portão
 * global), junto com o Painel de Fala gravando `line`, o "Novela visual" com layout e o "Concluir migração
 * antes" da Nova Fala num projeto importado em migração (`speech/state.ts`).
 */
export const LINKED_BY_DEFAULT = true;

const usesMemo = new WeakMap<object, boolean>();

/** O projeto JÁ usa a F5 (algum slide carregado com campos da F5, ou layouts de jogo)? */
export function usesF5(doc: EditorDoc): boolean {
  if (doc.project.layouts?.length) return true;
  let v = usesMemo.get(doc.slides);
  if (v === undefined) {
    v = Object.values(doc.slides).some((s) => hasF5Fields(s));
    usesMemo.set(doc.slides, v);
  }
  return v;
}

/** A Nova Fala deste documento cria slides VINCULADOS (senão, a cópia da Fala v0)? */
export function linkedLinesFor(doc: EditorDoc): boolean {
  return LINKED_BY_DEFAULT || usesF5(doc);
}

// ---------------------------------------------------------------------------
// Ajudantes (lugares do documento ORIGINAL; rascunho só no que muda)
// ---------------------------------------------------------------------------

function placeIn(base: EditorDoc, id: SlideId): SlidePlace {
  const place = placeOf(base.project, id);
  if (!place) throw new CommandError(`O slide ${id} não existe.`);
  if (!base.loaded[sectionKey(place.chapter, place.section)] || !base.slides[id]) {
    throw new CommandError('Esta seção ainda está carregando. Tente de novo em instantes.');
  }
  return place;
}

function sectionOf(draft: DraftDoc, ci: number, si: number): Project['chapters'][number]['sections'][number] {
  const sec = draft.project.chapters[ci]?.sections[si];
  if (!sec) throw new CommandError('Seção inexistente.');
  return sec as Project['chapters'][number]['sections'][number];
}

/** Insere `id` na seção logo depois da posição `index`. */
function insertAfter(draft: DraftDoc, place: SlidePlace, id: SlideId): void {
  const sec = sectionOf(draft, place.ci, place.si);
  sec.slides = [...sec.slides.slice(0, place.index + 1), id, ...sec.slides.slice(place.index + 1)];
}

/** Slide do rascunho sem rascunhos dentro (o original quando nada mudou). */
function snapSlide(draft: DraftDoc, id: SlideId): Slide | undefined {
  const s = draft.slides[id];
  return s === undefined ? undefined : ((isDraft(s) ? current(s) : s) as Slide);
}

const lookupIn =
  (draft: DraftDoc) =>
  (id: SlideId): Slide | undefined =>
    snapSlide(draft, id);

/** Cópia profunda de JSON (as sobrescritas copiadas não compartilham nada com o atual). */
function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** Tipos que um slide novo herda do de referência (`system`/`minigame` não: tiram o autosave). */
const INHERITED_KINDS: ReadonlySet<NonNullable<Slide['kind']>> = new Set(['dialogue', 'exploration', 'cutscene']);

/** Layout efetivo de um slide (pela cadeia; `null` = nenhum). */
function layoutOfChain(lookup: (id: SlideId) => Slide | undefined, id: SlideId): LayoutId | null {
  let cur: SlideId | undefined = id;
  for (let n = 0; cur !== undefined && n <= INHERITANCE_MAX_DEPTH + 1; n++) {
    const s = lookup(cur);
    if (!s) return null;
    if (s.layout !== undefined) return s.layout;
    cur = s.inherits?.from;
  }
  return null;
}

function behaviorOf(project: Project, layout: LayoutId | null): string | null {
  if (layout === null) return null;
  const l = project.layouts?.find((x) => x.id === layout);
  return l ? (l.behavior ?? 'adv') : null;
}

const ACCUMULATING: ReadonlySet<string> = new Set(['nvl', 'chat']);

/** Saltos da cadeia de `id` (0 = não herda). */
function hopsOf(lookup: (id: SlideId) => Slide | undefined, id: SlideId): number {
  const c = inheritanceChain(id, lookup);
  // `tooDeep`: a cadeia passou do limite (o percurso para antes de contar tudo)
  return c.tooDeep ? INHERITANCE_MAX_DEPTH + 1 : Math.max(0, c.ids.length - 1);
}

/** Onde uma referência a objeto é LOCAL (segue a cópia congelada) — a mesma regra do `unlinkSlide`. */
const LOCAL_REF = (where: string): boolean =>
  where.startsWith('timeline.') ||
  where === 'choices.items' ||
  where === 'touch.startZone' ||
  where === 'line.anchor' ||
  where.endsWith('>media');

/**
 * Congela `id` no MESMO comando (`unlinkSlide` modo `inheritance`: mantém layout e fala) — o limite de
 * saltos. Em NVL/chat a fala começa uma página nova (senão as de cima sumiriam).
 */
function freezeAtLimit(draft: DraftDoc, ctx: ApplyContext, id: SlideId, accumulating: boolean): void {
  // a fala nova (65 saltos) não resolve: congela-se o que ela HERDARIA — a base dela (64 saltos)
  // congelada só na herança (`unlinkSlide` modo `inheritance`), numa página nova em NVL/chat
  const n = snapSlide(draft, id) as Slide;
  const from = n.inherits?.from as SlideId;
  const fromRaw = snapSlide(draft, from) as Slide;
  // (a base pode ser um passo sem fala no meio da página: a fala vazia só evita a recusa do formato —
  // a fala da nova é a dela)
  const scratch: Slide =
    fromRaw.line || accumulating ? { ...fromRaw, line: { ...(fromRaw.line ?? { runs: [] }), clear: true } } : fromRaw;
  const lookup = (x: SlideId): Slide | undefined => (x === from ? scratch : snapSlide(draft, x));
  const ulid = (): string => ctx.newUlid();
  const res = unlinkSlide(baseDoc(draft).project, from, lookup, {
    mode: 'inheritance',
    dependents: [],
    newObjectId: () => newObjectId(id, ulid),
  });
  // os objetos PRÓPRIOS da base ficaram com os IDs dela: na fala nova, cópias com a linhagem
  const ownMap = new Map<ObjectId, ObjectId>();
  forEachObject(ownObjects(fromRaw), (o) => ownMap.set(o.id, newObjectId(id, ulid)));
  const ids = new Map<ObjectId, ObjectId>([...res.ids, ...ownMap]);
  const renamed = (list: readonly SceneObject[]): SceneObject[] =>
    list.map((o) => {
      const nid = ownMap.get(o.id);
      let next: SceneObject = nid ? ({ ...o, id: nid, aliases: [o.id, ...(o.aliases ?? [])] } as SceneObject) : o;
      if (next.kind === 'group') next = { ...next, children: renamed(next.children) };
      return next;
    });
  const objects = renamed(res.slide.objects);
  // as sobrescritas da própria fala nova: nos objetos que viraram dela, ASSADAS; nas do layout, ficam
  const layoutOv: Record<ObjectId, ObjectOverride> = { ...(res.slide.overrides ?? {}) };
  const bake = new Map<ObjectId, ObjectOverride>();
  for (const [old, ov] of Object.entries(n.overrides ?? {})) {
    const nid = ids.get(old);
    if (nid) bake.set(nid, ov);
    else layoutOv[old] = { ...layoutOv[old], ...ov };
  }
  const baked = (list: readonly SceneObject[]): SceneObject[] =>
    list.map((o) => {
      let next = o;
      const ov = bake.get(o.id);
      if (ov) {
        const copy = { ...o } as Record<string, unknown>;
        for (const [k, v] of Object.entries(ov)) {
          if (v === null) delete copy[k];
          else copy[k] = v;
        }
        next = copy as unknown as SceneObject;
      }
      if (next.kind === 'group') next = { ...next, children: baked(next.children) };
      return next;
    });
  const { inherits: _i, overrides: _o, removed: _r, layout: _l, background: _b, objects: _ob, ...own } = n;
  const frozen: Slide = { ...own, background: res.slide.background, objects: baked(objects) };
  const layout = n.layout !== undefined ? n.layout : res.slide.layout;
  if (layout !== undefined) frozen.layout = layout;
  if (Object.keys(layoutOv).length) frozen.overrides = layoutOv;
  if (res.slide.removed?.length) frozen.removed = [...res.slide.removed];
  if (frozen.line && accumulating) frozen.line = { ...frozen.line, clear: true };
  // as referências LOCAIS da fala nova (a timeline do kit, a âncora) seguem as cópias
  draft.slides[id] = remapIdsWhere(frozen, { objects: ids }, (w) => LOCAL_REF(w));
  ctx.warn(
    `A cadeia de falas chegou a ${INHERITANCE_MAX_DEPTH} saltos: a fala nova nasceu congelada (independente) e vira a base das seguintes` +
      (accumulating ? ', começando uma página nova.' : '.'),
  );
}

/**
 * Filhos de `x` no RASCUNHO, sabendo só quem foi re-apontado (`moves`: filho → pai novo) — sem varrer o
 * documento (os outros vêm do índice do documento de antes).
 */
function draftChildren(draft: DraftDoc, base: EditorDoc, moves: ReadonlyMap<SlideId, SlideId>, x: SlideId): SlideId[] {
  // (um filho de antes pode ter sido re-apontado ou congelado neste comando: vale o pai no rascunho)
  const out = directDependentsOf(base, x).filter((c) => snapSlide(draft, c)?.inherits?.from === x);
  for (const [c, p] of moves) if (p === x && !out.includes(c) && snapSlide(draft, c)?.inherits?.from === x) out.push(c);
  return out;
}

/** `x` e todos os que herdam dele no rascunho (ordem: pais antes dos filhos). */
function draftSubtree(draft: DraftDoc, base: EditorDoc, moves: ReadonlyMap<SlideId, SlideId>, x: SlideId): SlideId[] {
  const out: SlideId[] = [];
  const seen = new Set<SlideId>();
  const todo = [x];
  while (todo.length) {
    const y = todo.shift() as SlideId;
    if (seen.has(y)) continue;
    seen.add(y);
    out.push(y);
    todo.push(...draftChildren(draft, base, moves, y));
  }
  return out;
}

/**
 * Re-apontar falas de uma página NVL/chat (Nova Fala no meio, mover para dentro, Duplicar fala) aumenta
 * a profundidade de TODO o rabo da página: o que passaria de 64 saltos não resolveria (palco vazio,
 * integridade com erro, gravação recusada). No MESMO comando, congela (`unlinkSlide` modo
 * `inheritance`, com página nova) a fala mais funda que ainda resolve em cada ramo que passaria — ela
 * vira a base das seguintes — e a barra diz qual. Sem fala para congelar (só passos) = recusa explicada.
 */
function limitTail(
  draft: DraftDoc,
  ctx: ApplyContext,
  moves: ReadonlyMap<SlideId, SlideId>,
  before: EditorDoc = baseDoc(draft),
): void {
  if (!moves.size) return;
  const base = before;
  const lookup = lookupIn(draft);
  const frozen: SlideId[] = [];
  for (let round = 0; round < 8; round++) {
    // o 1º slide além do limite (busca em largura a partir de cada re-apontado, profundidade no rascunho)
    let over: { id: SlideId; parent: SlideId } | null = null;
    for (const root of moves.keys()) {
      if (!lookup(root)) continue;
      const d0 = hopsOf(lookup, root);
      const todo: [SlideId, number][] = [[root, d0]];
      const seen = new Set<SlideId>();
      while (todo.length && !over) {
        const [x, d] = todo.shift() as [SlideId, number];
        if (seen.has(x)) continue;
        seen.add(x);
        if (d > INHERITANCE_MAX_DEPTH) {
          over = { id: x, parent: lookup(x)?.inherits?.from as SlideId };
          break;
        }
        for (const c of draftChildren(draft, base, moves, x)) todo.push([c, d + 1]);
      }
      if (over) break;
    }
    if (!over) break;
    // a fala (com `line`) mais funda acima do que passou — um passo sem fala não começa página
    let cut: SlideId | undefined = over.parent;
    while (cut !== undefined && !lookup(cut)?.line) cut = lookup(cut)?.inherits?.from;
    if (cut === undefined || lookup(cut)?.inherits === undefined) {
      throw new CommandError(
        `A página de falas passaria de ${INHERITANCE_MAX_DEPTH} saltos e não há fala para começar uma página nova: comece uma página nova numa fala mais abaixo (ou desvincule).`,
      );
    }
    freezePageAt(draft, ctx, base, moves, cut);
    frozen.push(cut);
  }
  if (!frozen.length) return;
  // números de slide no capítulo (contando ocultos), na ordem NOVA da faixa
  const nums = new Map<SlideId, number>();
  for (const c of (current(draft.project) as Project).chapters) {
    let n = 0;
    for (const s of c.sections) for (const id of s.slides) nums.set(id, ++n);
  }
  const where = frozen.map((id) => nums.get(id)).filter((n): n is number => n !== undefined);
  ctx.warn(
    `A página de falas passou de ${INHERITANCE_MAX_DEPTH} saltos: ${where.length === 1 ? `a fala do slide ${where[0]} foi congelada e começa` : `as falas dos slides ${where.join(', ')} foram congeladas e começam`} uma página nova (vira a base das seguintes; Ctrl+Z desfaz).`,
  );
}

/** Congela `cut` só na herança, numa página nova, com os descendentes do rascunho acompanhando. */
function freezePageAt(
  draft: DraftDoc,
  ctx: ApplyContext,
  base: EditorDoc,
  moves: ReadonlyMap<SlideId, SlideId>,
  cut: SlideId,
): void {
  const raw = snapSlide(draft, cut) as Slide;
  const scratch: Slide = raw.line ? { ...raw, line: { ...raw.line, clear: true } } : raw;
  const lookup = (x: SlideId): Slide | undefined => (x === cut ? scratch : snapSlide(draft, x));
  const dependents = draftSubtree(draft, base, moves, cut)
    .slice(1)
    .map((x) => snapSlide(draft, x) as Slide);
  let res;
  try {
    res = unlinkSlide(base.project, cut, lookup, {
      mode: 'inheritance',
      dependents,
      newObjectId: () => newObjectId(cut, () => ctx.newUlid()),
    });
  } catch (e) {
    if (e instanceof FormatError) throw new CommandError(`Não dá para começar uma página nova aqui: ${e.message}.`);
    throw e;
  }
  draft.slides[cut] = res.slide;
  for (const d of res.dependents) draft.slides[d.id] = d;
}

// ---------------------------------------------------------------------------
// Nova Fala vinculada
// ---------------------------------------------------------------------------

export interface LinkedLineOptions {
  /** Fala v0 (sem layout): caixas a ESVAZIAR na fala nova (corpo vazio com o estilo do texto antigo). */
  readonly emptyBoxes?: ReadonlyMap<ObjectId, TextBody>;
  /** Fala v0: objetos do kit de fala (caixa, nome, ▶) cujos efeitos da timeline do atual vêm junto. */
  readonly kitTargets?: ReadonlySet<ObjectId>;
}

export interface LinkedLineResult {
  readonly id: SlideId;
  /** De quem a fala nova herda. */
  readonly from: SlideId;
}

/** O avanço de uma fala: tocar em qualquer lugar = próximo (o das falas dos modelos). */
const LINE_ADVANCE: Slide['advance'] = { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' }] };

/** O slide espera um gesto do jogador (toque/clique) para avançar? (o passo de movimento sai sozinho) */
const waitsForTap = (a: Slide['advance']): boolean => a.tapAnywhere === true || a.onClick === true;

/**
 * A fala que espera o toque mais perto subindo pela cadeia de `src`: com layout, um slide com `line`; na Fala v0 (sem
 * `line`), o slide de cima que espera o toque (a fala da caixa de onde o passo saiu).
 */
function lineSlideAbove(doc: EditorDoc, src: SlideId, v0: boolean): Slide | null {
  let cur: SlideId | undefined = src;
  for (let n = 0; cur && n <= INHERITANCE_MAX_DEPTH; n++) {
    const s: Slide | undefined = doc.slides[cur];
    if (!s) return null;
    if ((s.line || (v0 && cur !== src)) && waitsForTap(s.advance)) return s;
    cur = s.inherits?.from;
  }
  return null;
}

/**
 * O slide é um PASSO DE MOVIMENTO (avança sozinho, sem fala)? Com layout: sem `line` e sem a caixa da Fala v0 — as
 * vagas somem, nada a ler. Na Fala v0 a caixa herdada continua no passo: só o que o "Novo passo de movimento" cria
 * (vinculado, sem `line`, `cutscene` com Morph). Uma FALA que avança sozinha (o fade de 2 s de um importado, o botão
 * ▶) não é passo: a Nova Fala copia o avanço e a transição dela (EDITOR §12.2).
 */
function isMotionStep(cur: Slide, v0: boolean): boolean {
  if (cur.line !== undefined || waitsForTap(cur.advance)) return false;
  if (!v0) return true;
  return isLinkedSlide(cur) && cur.kind === 'cutscene' && cur.transition?.type === 'morph';
}

/**
 * A Nova Fala copia a transição de `cur`? (W18, avancado-04) NÃO quando ela é a ENTRADA DA CENA, não um efeito de cada
 * fala: a Transformação (Morph — a fala nova é o MESMO quadro, o Morph só segurava o texto: ~2 s parada a cada fala) e
 * a transição do slide-BASE de uma cena com layout (a entrada da cena; o Ctrl+M também não copia). A Fala v0 dos
 * importados (fade entre falas, sem layout) e as falas vinculadas continuam copiando (EDITOR §12.2).
 */
function copiesTransition(cur: Slide): boolean {
  if (!cur.transition || cur.transition.type === 'morph') return false;
  return isLinkedSlide(cur) || cur.layout === undefined || cur.layout === null;
}

/** Tipo da marca de componente da Escolha (`components/choice/model.ts` — `CHOICE_TYPE`; o doc não importa a interface). */
const CHOICE_COMPONENT = 'choice';

/**
 * Os objetos PRÓPRIOS (na raiz) que fazem de `cur` um MENU: a raiz de uma Escolha e o que contém um item de
 * `choices` (os botões do autor). A Nova Fala depois do menu não os herda (W17, erick-03).
 */
function menuObjectsOf(cur: Slide): Set<ObjectId> {
  const out = new Set<ObjectId>();
  const items = new Set<ObjectId>(cur.choices?.items ?? []);
  for (const o of ownObjects(cur)) {
    if (o.component?.type === CHOICE_COMPONENT && o.component.part === undefined) {
      out.add(o.id);
      continue;
    }
    if (!items.size) continue;
    let hit = false;
    forEachObject([o], (x) => {
      if (items.has(x.id)) hit = true;
    });
    if (hit) out.add(o.id);
  }
  return out;
}

/** Efeitos da timeline CRUA de `src` que miram o kit de fala (grupos automáticos; nada mais). */
function kitTimeline(src: Slide, kit: ReadonlySet<ObjectId>): Slide['timeline'] {
  const main: EffectGroup[] = [];
  for (const g of src.timeline?.main ?? []) {
    const effects = g.effects.filter((e) => kit.has(e.target.object));
    if (effects.length) main.push({ ...g, effects: clone(effects) });
  }
  return main.length ? { main } : undefined;
}

/**
 * Cria a fala VINCULADA logo depois de `src` (no rascunho) e devolve o ID. O núcleo da Nova Fala da F5
 * (regras no topo do arquivo); `speech.newLine` decide a fala v0 (caixas) e chama.
 */
export function insertLinkedLine(
  draft: DraftDoc,
  ctx: ApplyContext,
  src: SlideId,
  opts: LinkedLineOptions = {},
): LinkedLineResult {
  const base = baseDoc(draft);
  const place = placeIn(base, src);
  const cur = base.slides[src] as Slide;
  const r = resolvedOf(base, src);
  if (!r) throw new CommandError('A base desta fala ainda está carregando. Tente de novo em instantes.');
  const accumulating = r.behavior !== null && ACCUMULATING.has(r.behavior);
  const v0 = (opts.emptyBoxes?.size ?? 0) > 0;
  const hasLine = cur.line !== undefined || v0;
  // W17 (erick-03): a PERGUNTA (a Escolha, os botões de `choices`) é do slide do menu, não da conversa — a fala
  // seguinte não herda os botões (repetidos e funcionando) nem o avanço de menu (sem "tocar em qualquer lugar")
  const menu = menuObjectsOf(cur);
  const own = ownObjects(cur).filter((o) => !menu.has(o.id));
  // irmã da MESMA base só quando o atual é uma fala vinculada sem objetos próprios ("o que você vê")
  const sister = !accumulating && isLinkedSlide(cur) && hasLine && own.length === 0;
  const from = sister ? (cur.inherits?.from as SlideId) : src;
  const chapter = base.project.chapters[place.ci]?.id as ChapterId;
  const id = newSlideId(chapter, () => ctx.newUlid());
  const slide: Slide = {
    id,
    hidden: false,
    background: { type: 'none' },
    objects: [],
    advance: clone(cur.advance),
    inherits: { from },
  };
  if (sister && cur.inherits?.ownBackground) {
    slide.inherits = { from, ownBackground: true };
    slide.background = clone(cur.background);
  }
  if (cur.transition && copiesTransition(cur)) slide.transition = clone(cur.transition);
  if (cur.bgm !== undefined) slide.bgm = clone(cur.bgm);
  if (cur.kind && INHERITED_KINDS.has(cur.kind)) slide.kind = cur.kind;
  if (sister) {
    if (cur.overrides) slide.overrides = clone(cur.overrides);
    if (cur.removed) slide.removed = [...cur.removed];
    if (cur.layout !== undefined) slide.layout = cur.layout;
  } else if (menu.size > 0 && from === src) {
    // herda do menu (ele tem outros objetos próprios: um sprite novo continua): a pergunta sai da fala nova
    slide.removed = [...menu];
  }
  if (menu.size > 0 && !waitsForTap(slide.advance)) {
    const above = lineSlideAbove(base, src, v0);
    slide.advance = above && waitsForTap(above.advance) ? clone(above.advance) : clone(LINE_ADVANCE);
  }
  const dialogueSlot = r.layout?.slots?.some((s) => s.role === 'dialogue') ?? false;
  if (cur.line) {
    const { speaker, name, expression, side, anchor } = cur.line;
    slide.line = { runs: [] };
    if (speaker !== undefined) slide.line.speaker = speaker;
    if (name !== undefined) slide.line.name = name;
    if (expression !== undefined) slide.line.expression = expression;
    if (side !== undefined) slide.line.side = side;
    if (anchor !== undefined) slide.line.anchor = anchor;
  } else if (!v0 && dialogueSlot) slide.line = { runs: [] };
  if (v0) {
    const ov: Record<ObjectId, ObjectOverride> = { ...(slide.overrides ?? {}) };
    for (const [box, body] of opts.emptyBoxes as ReadonlyMap<ObjectId, TextBody>) {
      ov[box] = { ...ov[box], text: clone(body) };
    }
    slide.overrides = ov;
  }
  if (opts.kitTargets?.size && !r.layout?.typewriter) {
    const tl = kitTimeline(cur, opts.kitTargets);
    if (tl) slide.timeline = tl;
  }
  // a fala nova ESPERA o toque: depois de um passo de movimento (avança sozinho, "após as animações", com Morph) a
  // cópia do avanço e da transição dele fazia a fala — e todas as Novas Falas e o colar a partir dela — passar
  // sozinha sem o jogador ler (V08: 30 falas coladas depois de um passo viravam passos); vale o da fala de cima.
  // Só depois de um PASSO: a Nova Fala a partir de uma fala que avança sozinha (o fade de um importado na Fala v0, o
  // botão ▶) copia o avanço e a transição dela, como sempre (correção final da V08)
  if ((slide.line || v0) && isMotionStep(cur, v0)) {
    const above = lineSlideAbove(base, src, v0);
    slide.advance = above && waitsForTap(above.advance) ? clone(above.advance) : clone(LINE_ADVANCE);
    if (above?.transition && copiesTransition(above)) slide.transition = clone(above.transition);
    else delete slide.transition;
  }
  draft.slides[id] = slide;
  insertAfter(draft, place, id);
  // NVL/chat: a fala seguinte da PÁGINA passa a herdar da nova (inserir no meio não tira ninguém)
  const moves = accumulating ? repointFollowers(draft, base, src, id) : new Map<SlideId, SlideId>();
  // o palco herdado é o estado GRAVADO: o que a timeline do slide de cima faz SAIR continua no palco —
  // a barra oferece tirar (`src/link/exit-offer.ts` + `removeExited`, depois do comando)
  if (hopsOf(lookupIn(draft), id) > INHERITANCE_MAX_DEPTH) freezeAtLimit(draft, ctx, id, accumulating);
  // o rabo da página ficou 1 salto mais fundo: nada pode passar do limite
  limitTail(draft, ctx, moves);
  return { id, from };
}

/**
 * NVL/chat: as falas que seguiam `src` na PÁGINA (dependentes diretos depois dele na faixa, no mesmo
 * layout) passam a herdar de `to` — a fala inserida logo depois de `src`. Devolve filho → pai novo.
 */
function repointFollowers(draft: DraftDoc, base: EditorDoc, src: SlideId, to: SlideId): Map<SlideId, SlideId> {
  const moves = new Map<SlideId, SlideId>();
  const layout = layoutOfChain((x) => base.slides[x], src);
  const pos = new Map(orderedSlideIds(base.project).map((x, i) => [x, i] as const));
  const here = pos.get(src) ?? -1;
  for (const d of directDependentsOf(base, src)) {
    const ds = base.slides[d] as Slide;
    if ((pos.get(d) ?? -1) <= here) continue;
    if (layoutOfChain((x) => base.slides[x], d) !== layout) continue;
    (draft.slides[d] as Draft<Slide>).inherits = {
      ...clone(ds.inherits as NonNullable<Slide['inherits']>),
      from: to,
    };
    moves.set(d, to);
  }
  return moves;
}

// ---------------------------------------------------------------------------
// Novo passo de movimento
// ---------------------------------------------------------------------------

/** Duração padrão do Morph de um passo de movimento (ms). */
export const STEP_MORPH_MS = 1000;

export interface NewStepArgs {
  /** O slide de partida (padrão: o ativo) — a pose dele é o ponto de partida. */
  after?: SlideId;
}

/**
 * **Novo passo de movimento**: vinculado SEM fala do atual (herda dele: a pose de partida é a dele),
 * com Morph e "após as animações" (avança sozinho). As vagas do layout somem sozinhas (sem `line`);
 * arrastar os sprites grava `overrides.x/y` (com o alcance escolhido).
 */
export const newStep = defineCommand<NewStepArgs>({
  id: 'link.newStep',
  label: 'Novo passo de movimento',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const src = args.after ?? ctx.selection.slide;
    if (!src) throw new CommandError('Selecione o slide de partida.');
    const place = placeIn(base, src);
    const cur = base.slides[src] as Slide;
    if (!resolvedOf(base, src)) throw new CommandError('A base deste slide ainda está carregando.');
    const chapter = base.project.chapters[place.ci]?.id as ChapterId;
    const id = newSlideId(chapter, () => ctx.newUlid());
    const slide: Slide = {
      id,
      hidden: false,
      kind: 'cutscene',
      background: { type: 'none' },
      objects: [],
      inherits: { from: src },
      transition: { type: 'morph', ms: STEP_MORPH_MS, msSource: 'explicit' },
      advance: { onClick: false, afterMs: 0 },
    };
    if (cur.bgm !== undefined) slide.bgm = clone(cur.bgm);
    draft.slides[id] = slide;
    insertAfter(draft, place, id);
    if (hopsOf(lookupIn(draft), id) > INHERITANCE_MAX_DEPTH) freezeAtLimit(draft, ctx, id, false);
    return { slide: id, slides: [id], objects: [] } satisfies Selection;
  },
});

/**
 * **Tirar da fala** o que a animação do slide de cima faz SAIR (a oferta da barra depois da Nova Fala /
 * do Novo passo — `src/link/exit-offer.ts`): `removed` a partir da fala nova ("Daqui em diante" — o
 * trecho contíguo dela), porque o palco herdado é o estado GRAVADO (animações não herdam).
 */
export const removeExited = defineCommand<{ slide: SlideId; ids: readonly ObjectId[] }>({
  id: 'link.removeExited',
  label: 'Tirar da fala',
  apply(draft, args) {
    placeIn(baseDoc(draft), args.slide);
    const gone = removeObjectsIn(draft, args.slide, new Set(args.ids), { scope: 'forward' });
    if (!gone.length) throw new CommandError('Nada a tirar: esses objetos já não estão nesta fala.');
    return { slide: args.slide, slides: [args.slide], objects: [] } satisfies Selection;
  },
});

// ---------------------------------------------------------------------------
// Desvincular
// ---------------------------------------------------------------------------

export interface UnlinkArgs {
  /** Padrão: o slide ativo. */
  slide?: SlideId;
  /** `all` (padrão, "cópia comum") ou `inheritance` ("Desvincular só a herança": mantém layout e fala). */
  mode?: 'all' | 'inheritance';
}

/** `unlinkSlide` do formato sobre o documento INTEIRO, gravado no rascunho. Devolve os descendentes. */
function applyUnlink(draft: DraftDoc, ctx: ApplyContext, id: SlideId, mode: 'all' | 'inheritance'): number {
  const base = baseDoc(draft);
  if (!isFullyLoaded(base)) {
    throw new CommandError(
      'Espere o projeto terminar de carregar para desvincular (os slides que herdam deste precisam estar lidos).',
    );
  }
  const all = Object.keys(draft.slides).map((k) => snapSlide(draft, k) as Slide);
  let res;
  try {
    res = unlinkSlide(baseDoc(draft).project, id, lookupIn(draft), {
      mode,
      slides: all,
      newObjectId: () => newObjectId(id, () => ctx.newUlid()),
    });
  } catch (e) {
    if (e instanceof FormatError) throw new CommandError(`Não dá para desvincular: ${e.message}.`);
    throw e;
  }
  draft.slides[id] = res.slide;
  for (const d of res.dependents) draft.slides[d.id] = d;
  return res.dependents.length;
}

/**
 * **Desvincular** (`unlinkSlide`): o slide vira independente com o MESMO palco (cópias com IDs novos e
 * a linhagem `aliases` — o mundo gravado no original e o Morph continuam casando). Todos os descendentes
 * (netos inclusive) recebem os IDs novos no MESMO comando.
 */
export const unlink = defineCommand<UnlinkArgs>({
  id: 'link.unlink',
  label: (a) => (a.mode === 'inheritance' ? 'Desvincular só a herança' : 'Desvincular'),
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const id = args.slide ?? ctx.selection.slide;
    if (!id) throw new CommandError('Selecione o slide a desvincular.');
    placeIn(base, id);
    const raw = base.slides[id] as Slide;
    const mode = args.mode ?? 'all';
    if (!hasF5Fields(raw) || (mode === 'inheritance' && !raw.inherits)) {
      throw new CommandError('Este slide não é vinculado: não há o que desvincular.');
    }
    const n = applyUnlink(draft, ctx, id, mode);
    if (n) {
      ctx.warn(
        `${plural(n, 'slide que herdava', 'slides que herdavam')} deste ${n === 1 ? 'passou' : 'passaram'} a herdar da cópia (o palco não muda; Ctrl+Z desfaz).`,
      );
    }
    return { slide: id, slides: [id], objects: [] } satisfies Selection;
  },
});

// ---------------------------------------------------------------------------
// Restaurar herança
// ---------------------------------------------------------------------------

export interface RestoreArgs {
  slide: SlideId;
  id: ObjectId;
  /** Chaves a restaurar (padrão: todas as sobrescritas deste objeto nesta fala). */
  keys?: readonly string[];
}

/** **Restaurar herança**: tira chaves da sobrescrita do objeto nesta fala (volta a valer o que vem de cima). */
export const restoreInheritance = defineCommand<RestoreArgs>({
  id: 'link.restore',
  label: 'Restaurar herança',
  apply(draft, args) {
    placeIn(baseDoc(draft), args.slide);
    const s = draft.slides[args.slide] as Draft<Slide>;
    const all = s.overrides as Record<ObjectId, Record<string, unknown>> | undefined;
    const ov = all?.[args.id];
    if (!all || !ov) throw new CommandError('Nada a restaurar: esta fala não muda este objeto.');
    const keys = args.keys ?? Object.keys(ov);
    const next = { ...(isDraft(ov) ? current(ov) : ov) };
    let n = 0;
    for (const k of keys) {
      if (next[k] === undefined) continue;
      delete next[k];
      n++;
    }
    if (!n) throw new CommandError('Nada a restaurar: esta fala não muda essa propriedade.');
    if (Object.keys(next).length) all[args.id] = next;
    else {
      delete all[args.id];
      if (!Object.keys(all).length) delete s.overrides;
    }
  },
});

// ---------------------------------------------------------------------------
// Duplicar como slide comum
// ---------------------------------------------------------------------------

/**
 * **Duplicar como slide comum**: cópia CONGELADA logo depois (o Ctrl+D de um vinculado é a "Duplicar fala"
 * — irmã que continua vinculada). A cópia resolve para o mesmo palco e não herda de ninguém.
 */
export const duplicatePlain = defineCommand<{ slide?: SlideId }>({
  id: 'link.duplicatePlain',
  label: 'Duplicar como slide comum',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const src = args.slide ?? ctx.selection.slide;
    if (!src) throw new CommandError('Selecione o slide a duplicar.');
    const place = placeIn(base, src);
    const raw = base.slides[src] as Slide;
    if (!resolvedOf(base, src)) throw new CommandError('A base deste slide ainda está carregando.');
    const chapter = base.project.chapters[place.ci]?.id as ChapterId;
    const id = newSlideId(chapter, () => ctx.newUlid());
    // a cópia vinculada (irmã) e, no mesmo comando, congelada
    const own = new Map<ObjectId, ObjectId>();
    forEachObject(ownObjects(raw), (o) =>
      own.set(
        o.id,
        newObjectId(id, () => ctx.newUlid()),
      ),
    );
    const copy = remapIds(raw, { slides: new Map([[src, id]]), objects: own });
    delete copy.origin;
    copy.id = id;
    draft.slides[id] = copy;
    insertAfter(draft, place, id);
    if (hasF5Fields(copy)) {
      const res = unlinkSlide(base.project, id, lookupIn(draft), {
        mode: 'all',
        dependents: [],
        newObjectId: () => newObjectId(id, () => ctx.newUlid()),
      });
      draft.slides[id] = res.slide;
    }
    return { slide: id, slides: [id], objects: [] } satisfies Selection;
  },
});

// ---------------------------------------------------------------------------
// Duplicar fala numa página NVL/chat (para `duplicateSlides`)
// ---------------------------------------------------------------------------

/** Layout NVL/chat efetivo de `id` no documento (`null` = não acumula). */
function pageLayoutOf(doc: EditorDoc, id: SlideId): LayoutId | null {
  const l = layoutOfChain((x) => doc.slides[x], id);
  return l !== null && ACCUMULATING.has(behaviorOf(doc.project, l) ?? '') ? l : null;
}

/** `src` faz parte de uma página de VÁRIAS falas (acumula a de cima ou tem seguintes na página)? */
function inMultiPage(doc: EditorDoc, src: SlideId): boolean {
  const raw = doc.slides[src];
  if (!raw || !hasF5Fields(raw)) return false;
  const layout = pageLayoutOf(doc, src);
  if (layout === null) return false;
  const parent = raw.inherits?.from;
  if (parent !== undefined && raw.line?.clear !== true && pageLayoutOf(doc, parent) === layout) return true;
  return directDependentsOf(doc, src).some((d) => pageLayoutOf(doc, d) === layout);
}

/**
 * **Duplicar fala** (Ctrl+D) de uma fala no MEIO de uma página NVL/chat = inserir como a Nova Fala: a
 * cópia HERDA do original (continua a página logo depois dele, com a mesma fala) e a fala seguinte da
 * página passa a herdar da cópia — a página resolvida segue a ordem da faixa (uma irmã do mesmo pai
 * pularia o original, e a seguinte pularia a cópia). O que a cópia veria igual vem por herança (objetos,
 * sobrescritas, remoções, fundo); os campos próprios (fala, animações, transição, avanço…) são copiados.
 * Com o mesmo cuidado de profundidade da Nova Fala. `null` = a fala não está numa página de várias
 * falas (vale a cópia de sempre).
 */
export function duplicateInPage(draft: DraftDoc, ctx: ApplyContext, src: SlideId): SlideId | null {
  const base = baseDoc(draft);
  if (!inMultiPage(base, src)) return null;
  const place = placeIn(base, src);
  if (!resolvedOf(base, src))
    throw new CommandError('A base desta fala ainda está carregando. Tente de novo em instantes.');
  const raw = base.slides[src] as Slide;
  const chapter = base.project.chapters[place.ci]?.id as ChapterId;
  const id = newSlideId(chapter, () => ctx.newUlid());
  const {
    id: _id,
    objects: _objects,
    overrides: _overrides,
    removed: _removed,
    layout: _layout,
    inherits: _inherits,
    background: _background,
    origin: _origin,
    ...own
  } = raw;
  const copy: Slide = { ...clone(own), id, background: { type: 'none' }, objects: [], inherits: { from: src } };
  // a cópia CONTINUA a página do original (se ele a começava, ela não começa outra)
  if (copy.line?.clear !== undefined) {
    const { clear: _clear, ...line } = copy.line;
    copy.line = line;
  }
  draft.slides[id] = copy;
  insertAfter(draft, place, id);
  const moves = repointFollowers(draft, base, src, id);
  if (hopsOf(lookupIn(draft), id) > INHERITANCE_MAX_DEPTH) freezeAtLimit(draft, ctx, id, true);
  limitTail(draft, ctx, moves);
  ctx.warn(
    'Fala duplicada numa página NVL/chat: a cópia continua a página logo depois da original (herda dela' +
      (moves.size ? '; a fala seguinte passou a herdar da cópia' : '') +
      '). Ctrl+Z desfaz.',
  );
  return id;
}

/**
 * Duplicar VÁRIAS falas de uma vez (família copiada com UM mapa), ou uma fala levada para OUTRO lugar
 * (`to`): recusa quando uma cópia acumularia a página de uma fala que ficou de fora, longe dela na faixa
 * — a página dela pularia os slides do meio. Uma por vez (Ctrl+D) ou a página inteira (desde a fala que a
 * começa) passam.
 */
export function checkPageCopies(base: EditorDoc, copies: readonly Slide[], above: SlideId | undefined): void {
  const mine = new Map(copies.map((c, i) => [c.id, i] as const));
  copies.forEach((c, i) => {
    const p = c.inherits?.from;
    if (p === undefined || mine.has(p) || c.line?.clear === true) return;
    const layout = layoutOfChain((x) => base.slides[x] ?? copies.find((y) => y.id === x), c.id);
    if (layout === null || !ACCUMULATING.has(behaviorOf(base.project, layout) ?? '')) return;
    if (pageLayoutOf(base, p) !== layout) return;
    // a 1ª cópia logo depois do pai continua a página dele em ordem
    if (i === 0 && above === p) return;
    throw new CommandError(
      'Duplicar falas do meio de uma página NVL/chat assim embaralharia a página (ela pularia slides): duplique uma fala por vez (Ctrl+D, a cópia fica logo depois dela) ou a página inteira, desde a fala que a começa.',
    );
  });
}

// ---------------------------------------------------------------------------
// Excluir uma base com dependentes (para `deleteSlides`)
// ---------------------------------------------------------------------------

export interface PromotionStep {
  /** A base que sai. */
  readonly base: SlideId;
  /** O dependente direto que toma o lugar dela (mesmos IDs dos objetos). */
  readonly heir: SlideId;
  /** Os dependentes diretos (inclusive o herdeiro) no momento da promoção. */
  readonly dependents: readonly SlideId[];
}

/**
 * Herdeiros de cada slide excluído que tem dependentes que FICAM (puro, sobre o documento de antes):
 * dos mais fundos para cima (uma base excluída abaixo de outra excluída passa os dependentes para a de
 * cima antes). Herdeiro = o pedido em `heirs` (se for um dependente direto que fica), senão o 1º na
 * ordem da faixa que não remove nada (`pickHeir`), senão o que remove menos.
 */
export function promotionPlan(
  doc: EditorDoc,
  ids: readonly SlideId[],
  heirs: Readonly<Record<SlideId, SlideId>> = {},
): PromotionStep[] {
  const gone = new Set(ids);
  if (!ids.some((id) => dependentsOf(doc, id).length)) return [];
  const parent = new Map<SlideId, SlideId>();
  for (const s of Object.values(doc.slides)) if (s.inherits) parent.set(s.id, s.inherits.from);
  const pos = new Map(orderedSlideIds(doc.project).map((x, i) => [x, i] as const));
  const depth = (id: SlideId): number => {
    let n = 0;
    for (let cur = parent.get(id); cur !== undefined && n <= INHERITANCE_MAX_DEPTH + 1; n++) cur = parent.get(cur);
    return n;
  };
  const steps: PromotionStep[] = [];
  for (const b of [...ids].sort((a, c) => depth(c) - depth(a))) {
    const direct = [...parent].filter(([, p]) => p === b).map(([c]) => c);
    const staying = direct.filter((d) => !gone.has(d)).sort((a, c) => (pos.get(a) ?? 0) - (pos.get(c) ?? 0));
    if (!staying.length) continue;
    const asked = heirs[b];
    let heir = asked !== undefined && staying.includes(asked) ? asked : undefined;
    if (heir === undefined) {
      let best = Infinity;
      for (const d of staying) {
        const n = doc.slides[d]?.removed?.length ?? 0;
        if (n < best) {
          best = n;
          heir = d;
        }
        if (n === 0) break;
      }
    }
    const h = heir as SlideId;
    steps.push({ base: b, heir: h, dependents: direct });
    const up = parent.get(b);
    if (up !== undefined) parent.set(h, up);
    else parent.delete(h);
    for (const d of direct) if (d !== h) parent.set(d, h);
  }
  return steps;
}

export interface PromotionPreview extends PromotionStep {
  /** Objetos que o herdeiro tinha REMOVIDO e voltam OCULTOS nele (oculto ≠ ausente). */
  readonly revived: readonly ObjectId[];
  /** Dos `revived`, os que o MUNDO alcança (ações, `visible`/`textOf`) — a interface avisa ou troca de herdeiro. */
  readonly worldRevived: readonly ObjectId[];
}

/** Os alvos do mundo de todos os slides carregados (por ID e por identidade). */
function worldTargets(doc: EditorDoc): { objects: Set<ObjectId>; identities: Set<string> } {
  const out = { objects: new Set<ObjectId>(), identities: new Set<string>() };
  for (const s of Object.values(doc.slides)) collectWorldTargets(s, out);
  return out;
}

/**
 * O que a exclusão faria com as bases (para a janela de "excluir a base": avisar quando um objeto que o
 * mundo alcança volta oculto no herdeiro, e oferecer outro herdeiro ou cancelar). Puro; `[]` = nenhuma
 * base com dependentes que ficam.
 */
export function promotionPreview(
  doc: EditorDoc,
  ids: readonly SlideId[],
  heirs: Readonly<Record<SlideId, SlideId>> = {},
): PromotionPreview[] {
  const steps = promotionPlan(doc, ids, heirs);
  if (!steps.length) return [];
  const slides = new Map(Object.entries(doc.slides));
  const lookup = (id: SlideId): Slide | undefined => slides.get(id);
  const world = worldTargets(doc);
  const out: PromotionPreview[] = [];
  for (const st of steps) {
    try {
      const r = promoteDependent(doc.project, lookup, st.base, st.heir, st.dependents);
      slides.set(st.heir, r.heir);
      for (const s of r.siblings) slides.set(s.id, s);
      const worldRevived = r.revived.filter((id) => {
        if (world.objects.has(id)) return true;
        const o = findObjectIn(r.heir, id);
        return !!o?.identity && world.identities.has(o.identity);
      });
      out.push({ ...st, revived: r.revived, worldRevived });
    } catch {
      out.push({ ...st, revived: [], worldRevived: [] });
    }
  }
  return out;
}

function findObjectIn(slide: Slide, id: ObjectId): { identity?: string } | null {
  let hit: { identity?: string } | null = null;
  forEachObject(slide.objects, (o) => {
    if (o.id === id) hit = o;
  });
  return hit;
}

/**
 * Promove os herdeiros no rascunho (`promoteDependent`, dos mais fundos para cima) — depois disso as
 * bases excluídas não têm mais dependentes. Recusa (`CommandError`) o caso sem volta do formato.
 * Devolve base → herdeiro e os objetos que voltaram ocultos.
 */
export function promoteBases(
  draft: DraftDoc,
  ctx: ApplyContext,
  steps: readonly PromotionStep[],
): Map<SlideId, SlideId> {
  const out = new Map<SlideId, SlideId>();
  if (!steps.length) return out;
  const base = baseDoc(draft);
  const world = worldTargets(base);
  let pageSteps = 0;
  let cleared = 0;
  for (const st of steps) {
    // NVL/chat: a fala excluída sai da página dos seguintes (FORMATO §5.3.5, exceção 2); se ela COMEÇAVA
    // a página (`clear`), a herdeira começa no lugar dela — senão a página de cima passaria a acumular
    const lookup = lookupIn(draft);
    const raw = lookup(st.base) as Slide;
    const layout = layoutOfChain(lookup, st.base);
    const page = ACCUMULATING.has(behaviorOf(base.project, layout) ?? '') && raw.line !== undefined;
    let r;
    try {
      r = promoteDependent(base.project, lookup, st.base, st.heir, st.dependents);
    } catch (e) {
      if (e instanceof FormatError) throw new CommandError(`Não dá para excluir a base: ${e.message}.`);
      throw e;
    }
    draft.slides[st.heir] = r.heir;
    for (const s of r.siblings) draft.slides[s.id] = s;
    out.set(st.base, st.heir);
    if (page) pageSteps++;
    if (page && raw.line?.clear === true) {
      cleared += passClear(
        draft,
        base,
        st.heir,
        r.siblings.map((s) => s.id),
        layout as LayoutId,
      );
    }
    const worldHit = r.revived.filter((id) => world.objects.has(id));
    if (worldHit.length) {
      ctx.warn(
        `${plural(worldHit.length, 'objeto que a fala herdeira tinha removido voltou', 'objetos que a fala herdeira tinha removido voltaram')} OCULTO(S) nela e uma ação do jogo pode mostrá-lo(s) (${worldHit.join(', ')}) — confira no Verificar (Ctrl+Z desfaz).`,
      );
    }
  }
  const n = steps.reduce((acc, s) => acc + s.dependents.length, 0);
  const who = `${plural(n, 'fala que herdava', 'falas que herdavam')} do slide excluído`;
  const saves = 'saves que estavam nela abrem na herdeira; Ctrl+Z desfaz';
  if (pageSteps) {
    ctx.warn(
      `${who} ${n === 1 ? 'continua' : 'continuam'} com o mesmo cenário, mas a fala excluída SAI da página NVL/chat das seguintes` +
        (cleared ? ' (a fala seguinte começa a página no lugar dela)' : '') +
        ` — a seguinte tomou o lugar da base (${saves}).`,
    );
  } else {
    ctx.warn(
      `${who} ${n === 1 ? 'continua' : 'continuam'} com o mesmo palco: a fala seguinte tomou o lugar da base (${saves}).`,
    );
  }
  return out;
}

/**
 * A base excluída COMEÇAVA a página (`line.clear`): a 1ª fala de cada ramo da herdeira (ela mesma, ou as
 * de baixo quando a herdeira é um passo sem fala) passa a começar a página. Devolve quantas mudaram.
 */
function passClear(
  draft: DraftDoc,
  base: EditorDoc,
  heir: SlideId,
  siblings: readonly SlideId[],
  layout: LayoutId,
): number {
  const lookup = lookupIn(draft);
  let n = 0;
  const todo: SlideId[] = [heir];
  const seen = new Set<SlideId>();
  while (todo.length) {
    const x = todo.pop() as SlideId;
    if (seen.has(x)) continue;
    seen.add(x);
    if (layoutOfChain(lookup, x) !== layout) continue;
    const s = lookup(x) as Slide;
    if (s.line) {
      if (s.line.clear !== true) {
        (draft.slides[x] as Draft<Slide>).line = { ...clone(s.line), clear: true };
        n++;
      }
      continue;
    }
    todo.push(...directDependentsOf(base, x), ...(x === heir ? siblings : []));
  }
  return n;
}

// ---------------------------------------------------------------------------
// Copiar uma sequência (para `duplicateSlides`)
// ---------------------------------------------------------------------------

/** Onde uma referência a objeto acompanha a FAMÍLIA copiada (herança e referências locais). */
function familyRef(where: string): boolean {
  return (
    where === 'inherits.from' ||
    where === 'overrides' ||
    where === 'removed' ||
    where === 'line.anchor' ||
    where.startsWith('timeline.') ||
    where === 'choices.items' ||
    where === 'touch.startZone' ||
    where.endsWith('>media')
  );
}

/**
 * Cópias de slides com UM mapa para a família (`remapIds`): cada cópia tem IDs novos (slide e objetos
 * próprios); `inherits.from`, as chaves de `overrides`, `removed`, a âncora e as referências locais que
 * apontam para slides/objetos de OUTRO slide copiado passam a apontar para as cópias — copiar a base com
 * as falas mantém o palco resolvido (a menos dos IDs). Links de navegação para outros slides continuam
 * nos originais (como o Ctrl+D do PowerPoint).
 */
export function familyCopies(slides: readonly Slide[], nextSlideId: () => SlideId, newUlid: () => string): Slide[] {
  const slideMap = new Map<SlideId, SlideId>();
  const objMap = new Map<ObjectId, ObjectId>();
  // mesma ordem de IDs do Ctrl+D de sempre: o slide e logo os objetos dele
  const own = slides.map((s) => {
    const id = nextSlideId();
    slideMap.set(s.id, id);
    const objects = new Map<ObjectId, ObjectId>();
    forEachObject(ownObjects(s), (o) => objects.set(o.id, newObjectId(id, newUlid)));
    for (const [a, b] of objects) objMap.set(a, b);
    const copy = remapIds(s, { slides: new Map([[s.id, id]]), objects });
    delete copy.origin;
    return copy;
  });
  if (!slides.some((s) => hasF5Fields(s))) return own;
  return own.map((s) => remapIdsWhere(s, { slides: slideMap, objects: objMap }, familyRef));
}

// ---------------------------------------------------------------------------
// Mover com vínculo (para `moveSlides`): páginas NVL/chat seguem a ordem da faixa
// ---------------------------------------------------------------------------

/**
 * Re-encadeia as páginas NVL/chat depois de mover `moved` (o rascunho já tem a ordem nova): uma fala que
 * SAIU do lugar deixa as seguintes da página herdando da anterior a ela; a que ENTROU entre duas falas
 * de uma página passa a herdar da de cima e a de baixo, dela; a que saiu para fora de qualquer página
 * começa página nova (`clear`). Recusa (`CommandError`, nada aplicado) o que mudaria o palco de outra
 * família (o slide é base de outros, ou tem objetos/sobrescritas que as seguintes herdam). Mover uma
 * fala ADV não muda a base dela (a herança é por ID) — nem para o meio de uma página: ela fica entre as
 * falas da página sem fazer parte dela, e a barra diz. O rabo de uma página que ficou mais funda não
 * passa do limite de saltos (`limitTail`).
 *
 * `before` = as relações de herança de ANTES do mover (padrão: o documento de antes do comando). O colar do recorte
 * (`pasteSlides` com `keepIds`, V08) passa o documento com o slide de volta e a promoção do recorte desfeita — no
 * documento de antes do colar o slide recortado não existe.
 */
export function rechainMoved(
  draft: DraftDoc,
  ctx: ApplyContext,
  moved: readonly SlideId[],
  before: EditorDoc = baseDoc(draft),
): void {
  const base = before;
  const project = baseDoc(draft).project;
  const lookup = lookupIn(draft);
  const pageLayout = (id: SlideId): LayoutId | null => {
    const l = layoutOfChain(lookup, id);
    return l !== null && ACCUMULATING.has(behaviorOf(project, l) ?? '') ? l : null;
  };
  /** `id` acumula a página de `parent` (mesmo layout NVL/chat)? */
  const follows = (id: SlideId, parent: SlideId | undefined): boolean => {
    if (parent === undefined || lookup(id)?.inherits?.from !== parent) return false;
    const l = pageLayout(id);
    return l !== null && pageLayout(parent) === l;
  };
  const sectionsNow = (current(draft.project) as Project).chapters;
  const order = sectionsNow.flatMap((c) => c.sections.flatMap((s) => s.slides));
  const pos = new Map(order.map((x, i) => [x, i] as const));
  const neighbor = (id: SlideId, step: 1 | -1): SlideId | undefined => {
    const i = pos.get(id);
    return i === undefined ? undefined : order[i + step];
  };
  const setFrom = (id: SlideId, from: SlideId): void => {
    // ciclo? (`from` descendo de `id`)
    for (let cur: SlideId | undefined = from, n = 0; cur !== undefined && n <= INHERITANCE_MAX_DEPTH + 1; n++) {
      if (cur === id) throw new CommandError('Mover assim faria uma fala herdar dela mesma: mova a página inteira.');
      cur = lookup(cur)?.inherits?.from;
    }
    const s = draft.slides[id] as Draft<Slide>;
    s.inherits = { ...(s.inherits ? clone(lookup(id)?.inherits as NonNullable<Slide['inherits']>) : {}), from };
    moves.set(id, from);
  };
  const simple = (s: Slide): boolean => !ownObjects(s).length && !s.overrides && !s.removed;
  /**
   * A seguinte que herda de `m` COMEÇA outra página (página nova ou outro layout): quem arrastou a página
   * inteira (o bloco dela, V09) precisa ouvir que é a CENA que vai junto — "mova a página" confundia (W9).
   */
  const nextPage = (d: SlideId): boolean => {
    const next = lookup(d);
    return next?.line?.clear === true || next?.layout !== undefined;
  };
  const NEXT_PAGES =
    'As páginas seguintes desta cena herdam desta: mova a cena inteira (todas as páginas) ou desvincule.';
  const movedSet = new Set(moved);
  const moves = new Map<SlideId, SlideId>();
  let rechained = 0;
  let outsiders = 0;
  const baseLookup = (id: SlideId): Slide | undefined => base.slides[id];
  for (const m of moved) {
    const raw = lookup(m);
    if (!raw) continue;
    const parent = raw.inherits?.from;
    const member = follows(m, parent);
    const above = neighbor(m, -1);
    const below = neighbor(m, 1);
    // dependentes que NÃO são da página de `m` (outra família) — pelas relações de ANTES do comando
    const others = directDependentsOf(base, m).filter((d) => {
      if (baseLookup(d)?.inherits?.from !== m) return false;
      const l = layoutOfChain(baseLookup, d);
      return !(l !== null && ACCUMULATING.has(behaviorOf(project, l) ?? '') && layoutOfChain(baseLookup, m) === l);
    });
    // 1. as seguintes da página que ficaram para trás passam a herdar da anterior a `m`
    for (const d of directDependentsOf(base, m)) {
      if (!follows(d, m) || movedSet.has(d) || below === d) continue;
      if (!member || parent === undefined) {
        throw new CommandError(
          nextPage(d) ? NEXT_PAGES : 'Esta fala é a base da página NVL/chat: mova a página inteira (ou desvincule).',
        );
      }
      if (!simple(raw) || raw.layout !== undefined) {
        throw new CommandError(
          nextPage(d)
            ? NEXT_PAGES
            : 'Esta fala tem objetos ou mudanças próprias que as falas seguintes da página herdam: mova a página inteira (ou desvincule).',
        );
      }
      setFrom(d, parent);
      rechained++;
    }
    // 2. `m` no lugar novo
    const abovePage = above !== undefined ? pageLayout(above) : null;
    // só uma fala da PÁGINA (NVL/chat) entra noutra; uma fala ADV fica com a base dela
    const joins = above !== undefined && abovePage !== null && member && pageLayout(m) === abovePage;
    if (!joins && !member && raw.line !== undefined && below !== undefined && follows(below, above)) outsiders++;
    if (joins && above !== parent) {
      if (others.length) {
        throw new CommandError(
          `Este slide é a base de outra família (${plural(others.length, 'slide herda', 'slides herdam')} dele): mova a família junto ou desvincule.`,
        );
      }
      setFrom(m, above as SlideId);
      rechained++;
    } else if (!joins && member && above !== parent) {
      // saiu de qualquer página: começa a dele (as falas de cima não aparecem fora de ordem)
      const s = draft.slides[m] as Draft<Slide>;
      if (s.line && !s.line.clear) {
        s.line.clear = true;
        rechained++;
      }
    }
    // 3. entrou no MEIO de uma página: a de baixo passa a herdar dela
    if (joins && below !== undefined && !movedSet.has(below) && follows(below, above)) {
      setFrom(below, m);
      rechained++;
    }
  }
  if (rechained) {
    ctx.warn(
      'As páginas de falas acumuladas (NVL/chat) foram re-encadeadas para seguir a ordem da faixa (Ctrl+Z desfaz).',
    );
  }
  if (outsiders) {
    ctx.warn(
      `${outsiders === 1 ? 'A fala movida continua' : 'As falas movidas continuam'} com a base de antes (mover não troca a herança de uma fala ADV): ${outsiders === 1 ? 'ela fica' : 'elas ficam'} entre falas de uma página NVL/chat sem fazer parte dela.`,
    );
  }
  // o rabo de uma página que ficou mais funda não passa do limite
  limitTail(draft, ctx, moves, base);
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts): o projeto sintético do contrato não tem
// slide vinculado (os comandos daqui recusam ou não se aplicam) — cobertos em test/doc-link*.test.ts
// com a fixture `vn` e o gerador sintético de falas.
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  // grava um vinculado: a guarda do contrato (sem `{ f5: 'accept' }`) recusaria — test/doc-link*.test.ts
  'link.newStep': 'skip',
  // o slide do contrato não é vinculado: recusa — test/doc-link*.test.ts
  'link.unlink': 'skip',
  'link.restore': 'skip',
  'link.removeExited': 'skip',
  // slide comum: a cópia é igual ao Ctrl+D (coberto aqui sem campo da F5)
  'link.duplicatePlain': (f) => [{ slide: f.slide }],
};
