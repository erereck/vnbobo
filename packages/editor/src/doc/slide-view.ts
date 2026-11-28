/**
 * "Slide visto" (docs/EDITOR.md §4.6 e §12.1): o slide como o editor o MOSTRA, SELECIONA e EDITA.
 *
 * - Slide sem campos da F5 (os jogos importados, os projetos da F4): é o próprio `doc.slides[id]`
 *   (MESMA referência — custo zero).
 * - Slide vinculado / com layout (FORMATO §5.3): é o slide RESOLVIDO (`ResolvedSlide.slide` de um
 *   `createSlideResolver` por projeto, cache pelas referências dos crus da cadeia — o Immer invalida
 *   sozinho; o resultado é estável para os seletores e CONGELADO). Objetos herdados COMPARTILHAM os IDs
 *   da base; os objetos do layout (`layout:<id>/<local>`) vêm por cima.
 * - Pseudo-slide `layout:<id>` (Slide Mestre, V05): os objetos do layout, editáveis pelas MESMAS
 *   operações (gravam em `project.layouts[i].objects`).
 *
 * Quem GRAVA campos de SLIDE (timeline, transição, avanço…) lê o CRU (`rawSlide`; a timeline crua com os
 * objetos vistos: `timelineSlide`) — o resolvido traz a máquina de escrever e as entradas SINTETIZADAS
 * pelo layout, que não podem ser assadas no cru.
 *
 * A API de ESCRITA é feita de OPERAÇÕES, nunca de rascunhos mutáveis:
 * - `readObject`/`placeOfObject`/`childrenOf`/`walkObjects`/`chainOf`: leitura do slide VISTO (o objeto
 *   devolvido é CONGELADO — escrita aninhada como `o.fill.color = …` lança erro);
 * - `patchObject`: troca só chaves de TOPO. Num objeto HERDADO ou do LAYOUT a escrita vai para
 *   `overrides` conforme o ALCANCE (`EditScope`: "Só nesta fala", "Daqui em diante", "Sequência toda",
 *   "Todas as falas com o layout X" — tabela do PLANO_F5 V02 / EDITOR §12.1); num objeto PRÓPRIO de um
 *   slide com dependentes (a base) o alcance decide a COMPENSAÇÃO nos dependentes; próprio de slide sem
 *   dependentes = direto, como na F4. A vaga `dialogue` (e as mensagens do chat, os parágrafos NVL)
 *   grava `line.runs` do slide DE ORIGEM da fala; a vaga `speaker`, `line.name`;
 * - `insertObjects`/`reorderObjectsIn`/`removeObjectsIn`: listas trocadas por INTEIRO (1 patch). Num
 *   vinculado as listas próprias continuam livres; reordenar herdados ou pôr filhos num grupo herdado só
 *   com "Sequência toda" (no slide que define) ou Desvinculando; excluir herdado = `removed` (aqui/daqui
 *   em diante) ou no slide que define, limpando sobrescritas e referências locais dos descendentes.
 *
 * O alcance vem de `opts.scope` ou do valor ATUAL do seletor (`setEditScope`, à vista na barra de status
 * e no Painel de Fala — PLANO_F5 regra 7). A ordem da faixa vale só para ESCOLHER onde gravar (trecho
 * contíguo); a resolução nunca olha ordem.
 *
 * REGRA (PLANO_F4 §1.10, PLANO_F5 regra 2; testes de contrato em `test/doc-contract.test.ts` e
 * `test/doc-link-contract.test.ts`): fora de `src/doc/` ninguém lê `slide.objects` CRU para desenhar,
 * selecionar ou editar — use `viewSlide`; nem `inherits`/`overrides`/`removed` (fora de `src/doc/`,
 * `src/link/` e `src/compact/`); comandos acham, editam e removem objetos SÓ por estas funções.
 */
import { current, freeze, isDraft, type Draft, type Immutable, type Patch as ImmerPatch } from 'immer';
import {
  buildDependentsIndex,
  chatMessageId,
  collectDescendants,
  createSlideResolver,
  hasF5Fields,
  InheritanceError,
  INHERITANCE_MAX_DEPTH,
  OVERRIDABLE_KEYS as FORMAT_OVERRIDABLE_KEYS,
  overrideApplies,
  STAGE_DEFAULT,
  type Character,
  type Fill,
  type LayoutDef,
  type LayoutId,
  type LayoutSlot,
  type LineRun,
  type ObjectId,
  type ObjectOverride,
  type Paragraph,
  type ResolveContext,
  type ResolvedLine,
  type ResolvedSlide,
  type Run,
  type RunStyle,
  type SceneObject,
  type Slide,
  type SlideId,
  type SlideInheritance,
  type SlideResolver,
  type TextBody,
} from '@vnbobo/format';
import { baseDoc, CommandError, requireLoaded } from './command.ts';
import { orderedSlideIds, type EditorDoc } from './model.ts';

type AnyDoc = EditorDoc | Draft<EditorDoc>;
type DraftDoc = Draft<EditorDoc>;

/** Objeto somente leitura (congelado). */
export type ReadonlyObject = Immutable<SceneObject>;

// ---------------------------------------------------------------------------
// Alcance da edição (F5 — PLANO_F5 V02, EDITOR §12.1)
// ---------------------------------------------------------------------------

/**
 * Alcance de uma edição num slide vinculado: `here` = Só nesta fala; `forward` = Daqui em diante;
 * `all` = Sequência toda; `layout` = Todas as falas com o layout (só vale para objetos do layout; nos
 * outros vale como `all`).
 */
export type EditScope = 'here' | 'forward' | 'all' | 'layout';

export const EDIT_SCOPES: readonly EditScope[] = ['here', 'forward', 'all', 'layout'];

/** Padrão quando o projeto nunca escolheu (PLANO_F5 §5, pergunta 2). */
export const DEFAULT_EDIT_SCOPE: EditScope = 'forward';

let ambientScope: EditScope = DEFAULT_EDIT_SCOPE;

/**
 * Valor ATUAL do seletor de alcance (a interface — `src/link/scope.ts` — chama quando o usuário escolhe
 * ou o projeto abre). Comandos que não passam `scope` usam este valor: as transações (arrastar com
 * prévia) e o desfazer não rodam os comandos de novo com outro valor (a história guarda patches).
 */
export function setEditScope(scope: EditScope): void {
  ambientScope = scope;
}

export function editScope(): EditScope {
  return ambientScope;
}

/** Opções de escrita (F5). */
export interface WriteOptions {
  /** Alcance (padrão: o do seletor, `editScope()`). */
  readonly scope?: EditScope;
}

// ---------------------------------------------------------------------------
// Pseudo-slide do layout (`layout:<id>` — Slide Mestre)
// ---------------------------------------------------------------------------

export const LAYOUT_SLIDE_PREFIX = 'layout:';

/** ID do pseudo-slide de um layout (os objetos dele são `layout:<id>/<local>`). */
export function layoutSlideId(layout: LayoutId): SlideId {
  return `${LAYOUT_SLIDE_PREFIX}${layout}`;
}

/** O layout de um pseudo-slide `layout:<id>` (`null` = slide comum). */
export function layoutOfSlide(id: SlideId | null | undefined): LayoutId | null {
  if (!id || !id.startsWith(LAYOUT_SLIDE_PREFIX)) return null;
  const rest = id.slice(LAYOUT_SLIDE_PREFIX.length);
  return rest && !rest.includes('/') ? rest : null;
}

function findLayout(project: { layouts?: readonly LayoutDef[] | undefined }, id: LayoutId): LayoutDef | undefined {
  return project.layouts?.find((l) => l.id === id);
}

const layoutSlides = new WeakMap<LayoutDef, Slide>();

/** Slide sintético com os objetos do layout (fundo nenhum, sem animação nem avanço). */
function layoutSlideOf(layout: LayoutDef): Slide {
  let s = layoutSlides.get(layout);
  if (!s) {
    const slide: Slide = {
      id: layoutSlideId(layout.id),
      name: layout.name,
      hidden: false,
      background: { type: 'none' },
      objects: (layout.objects ?? []) as SceneObject[],
      advance: { onClick: false },
    };
    s = freeze(slide, true) as Slide;
    if (Object.isFrozen(layout)) layoutSlides.set(layout, s);
  }
  return s;
}

// ---------------------------------------------------------------------------
// Resolução (um resolvedor por projeto; rascunhos com o estado ATUAL do comando)
// ---------------------------------------------------------------------------

const NO_CHARACTERS = Object.freeze([]) as unknown as readonly Character[];

interface ContextSource {
  stage?: { w: number; h: number } | undefined;
  characters?: readonly Character[] | undefined;
  layouts?: readonly LayoutDef[] | undefined;
}

function contextOf(p: ContextSource): ResolveContext {
  return {
    stage: p.stage ?? STAGE_DEFAULT,
    characters: p.characters ?? NO_CHARACTERS,
    layouts: p.layouts,
  };
}

interface DocResolver {
  doc: EditorDoc | null;
  readonly resolver: SlideResolver;
}

/**
 * Resolvedor por projeto (`project.id`). O `lookup` lê o documento da VEZ: cada entrada do cache é
 * conferida pelas referências dos crus da cadeia, então documentos diferentes do mesmo projeto (antes e
 * depois de um comando) nunca se misturam — só disputam o cache.
 */
const docResolvers = new Map<string, DocResolver>();

function resolverOf(doc: EditorDoc): SlideResolver {
  const key = doc.project.id;
  let e = docResolvers.get(key);
  if (!e) {
    if (docResolvers.size >= 4) docResolvers.clear();
    const entry: { doc: EditorDoc | null; resolver: SlideResolver | null } = { doc: null, resolver: null };
    entry.resolver = createSlideResolver((id) => entry.doc?.slides[id]);
    e = entry as DocResolver;
    docResolvers.set(key, e);
  }
  e.doc = doc;
  return e.resolver;
}

/**
 * Slide RESOLVIDO com a corrente (`inherited`), os objetos do layout, as falas e os avisos. `null` =
 * slide inexistente/não carregado, pseudo-slide de layout, ou cadeia que não fecha (base inexistente ou
 * ainda não carregada, ciclo, profundidade — `InheritanceError`). Slide sem F5 = o próprio cru.
 */
export function resolvedOf(doc: EditorDoc | null | undefined, id: SlideId | null | undefined): ResolvedSlide | null {
  if (!doc || !id || layoutOfSlide(id) !== null || !doc.slides[id]) return null;
  try {
    const r = resolverOf(doc).resolve(contextOf(doc.project), id);
    if (!Object.isFrozen(r.slide)) freeze(r.slide, true);
    return r;
  } catch (e) {
    if (e instanceof InheritanceError) return null;
    throw e;
  }
}

/** Valor de um nó do rascunho sem rascunhos dentro (o original congelado quando nada mudou). */
function snap<T>(value: T): T {
  return (isDraft(value) ? current(value as Draft<T>) : value) as T;
}

const draftResolvers = new WeakMap<object, SlideResolver>();

/** Resolvido com o estado ATUAL do comando (rascunho). */
function resolveDraft(draft: DraftDoc, id: SlideId): ResolvedSlide | null {
  if (!draft.slides[id]) return null;
  let r = draftResolvers.get(draft);
  if (!r) {
    r = createSlideResolver((sid) => {
      const s = draft.slides[sid];
      return s === undefined ? undefined : (snap(s) as Slide);
    });
    draftResolvers.set(draft, r);
  }
  const p = draft.project;
  try {
    return r.resolve(
      contextOf({
        stage: p.stage,
        characters: snap(p.characters) as readonly Character[],
        layouts: snap(p.layouts) as readonly LayoutDef[] | undefined,
      }),
      id,
    );
  } catch (e) {
    if (e instanceof InheritanceError) return null;
    throw e;
  }
}

/** Slide com campos da F5 (vinculado, com layout, fala, sobrescritas)? */
function isF5Raw(raw: Slide | Draft<Slide> | undefined): boolean {
  return !!raw && hasF5Fields(raw as Slide);
}

/** O cru sem os campos da F5 (só os objetos próprios) — quando a cadeia não fecha (base carregando). */
const ownOnly = new WeakMap<Slide, Slide>();

/** Lista de objetos igual (mesma referência ou mesmo conteúdo, na mesma ordem). */
function sameObjects(a: readonly SceneObject[], b: readonly SceneObject[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i] && JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false;
  }
  return true;
}

/** Dois resolvidos com o MESMO conteúdo (campo a campo; referência igual é igual). */
function sameView(a: Slide, b: Slide): boolean {
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  const x = a as unknown as Record<string, unknown>;
  const y = b as unknown as Record<string, unknown>;
  for (const k of ka) {
    if (x[k] === y[k]) continue;
    if (!(k in y)) return false;
    if (k === 'objects') {
      if (!sameObjects(a.objects, b.objects)) return false;
    } else if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) return false;
  }
  return true;
}

/** Resolvido → a referência ESTÁVEL que o visto devolve (ver `stableView`). */
const stableViews = new WeakMap<Slide, Slide>();
/** A última referência vista de cada slide, por projeto (como `docResolvers`). */
const lastViews = new Map<string, Map<SlideId, Slide>>();

/**
 * Referência ESTÁVEL do visto (desempenho das miniaturas — PLANO_F5 V02 (i)): uma resolução NOVA com o
 * mesmo conteúdo da última vista daquele slide devolve a referência de antes. "Só nesta fala" na base
 * com 200 dependentes grava 200 compensações (o cru muda, o palco não): sem isto, as miniaturas
 * visíveis (memo pelo slide) remontavam todas, iguais. Comparação só no erro do cache (uma vez por
 * resolvido: `stableViews`).
 */
function stableView(project: string, id: SlideId, slide: Slide): Slide {
  const hit = stableViews.get(slide);
  if (hit) return hit;
  let last = lastViews.get(project);
  if (!last) {
    if (lastViews.size >= 4) lastViews.clear();
    last = new Map();
    lastViews.set(project, last);
  }
  const prev = last.get(id);
  const out = prev !== undefined && sameView(prev, slide) ? prev : slide;
  stableViews.set(slide, out);
  last.set(id, out);
  return out;
}

/**
 * Slide como aparece no palco, nas miniaturas e no Painel de Seleção. Sem F5 é a MESMA referência do
 * documento; vinculado/com layout = o RESOLVIDO (memoizado, estável, congelado). Base ainda não
 * carregada: os objetos próprios até a seção chegar.
 */
export function viewSlide(doc: EditorDoc | null | undefined, id: SlideId | null | undefined): Slide | null {
  if (!doc || !id) return null;
  const layout = layoutOfSlide(id);
  if (layout !== null) {
    const l = findLayout(doc.project, layout);
    return l ? layoutSlideOf(l) : null;
  }
  const raw = doc.slides[id];
  if (!raw) return null;
  if (!hasF5Fields(raw)) return raw;
  const r = resolvedOf(doc, id);
  if (r) return stableView(doc.project.id, id, r.slide);
  let f = ownOnly.get(raw);
  if (!f) {
    const { inherits: _i, line: _l, overrides: _o, removed: _r, layout: _y, ...rest } = raw;
    f = freeze({ ...rest }, true) as Slide;
    ownOnly.set(raw, f);
  }
  return f;
}

/**
 * Os campos do slide CRU (o que é gravado) — para quem GRAVA campos de slide (timeline, transição,
 * avanço, escolhas…). Pseudo-slide de layout: o slide sintético dos objetos do layout.
 */
export function rawSlide(doc: EditorDoc | null | undefined, id: SlideId | null | undefined): Slide | null {
  if (!doc || !id) return null;
  const layout = layoutOfSlide(id);
  if (layout !== null) {
    const l = findLayout(doc.project, layout);
    return l ? layoutSlideOf(l) : null;
  }
  return doc.slides[id] ?? null;
}

const timelineViews = new WeakMap<Slide, Slide>();

/**
 * O slide VISTO com a timeline CRUA: a lista do Painel de Animação, a seleção de animações e os comandos
 * de animação editam a timeline do próprio slide (a máquina de escrever e as entradas sintetizadas pelo
 * layout não entram — EDITOR §12.1) e acham os objetos herdados pelo ID. Sem F5 = o próprio slide.
 */
export function timelineSlide(doc: EditorDoc | null | undefined, id: SlideId | null | undefined): Slide | null {
  const view = viewSlide(doc, id);
  if (!view || !doc || !id) return view;
  const raw = rawSlide(doc, id);
  if (!raw || view === raw || view.timeline === raw.timeline) return view;
  let t = timelineViews.get(view);
  if (!t) {
    const { timeline: _t, ...rest } = view;
    t = freeze(raw.timeline ? { ...rest, timeline: raw.timeline } : rest, true) as Slide;
    timelineViews.set(view, t);
  }
  return t;
}

// ---------------------------------------------------------------------------
// Dependentes e herança
// ---------------------------------------------------------------------------

const depIndexes = new WeakMap<object, Map<SlideId, SlideId[]>>();

/** Dependentes DIRETOS de cada base (slides carregados), memoizado pela versão de `doc.slides`. */
function dependentsIndex(doc: EditorDoc): Map<SlideId, SlideId[]> {
  let m = depIndexes.get(doc.slides);
  if (!m) {
    m = buildDependentsIndex(Object.values(doc.slides));
    depIndexes.set(doc.slides, m);
  }
  return m;
}

/** Slides que herdam DIRETAMENTE de `id` (carregados). */
export function directDependentsOf(doc: EditorDoc, id: SlideId): SlideId[] {
  return [...(dependentsIndex(doc).get(id) ?? [])];
}

/**
 * Slides que dependem de `id` (vinculados a ele, direta ou indiretamente — `collectDescendants`), os
 * diretos primeiro. Só os carregados: confira `isFullyLoaded` antes de confiar num zero.
 */
export function dependentsOf(doc: EditorDoc, id: SlideId): SlideId[] {
  const index = dependentsIndex(doc);
  return index.size ? collectDescendants(index, id) : [];
}

/** `id` tem algum dependente (carregado)? */
export function hasDependents(doc: EditorDoc, id: SlideId): boolean {
  return (dependentsIndex(doc).get(id)?.length ?? 0) > 0;
}

/** De onde vem um objeto do slide visto (F5: slide VINCULADO ou com layout). */
export interface ObjectInheritance {
  /** Slide que DEFINE o objeto (a base, ou uma acima); objeto do layout: o pseudo-slide `layout:<id>`. */
  readonly base: SlideId;
  /** Este slide sobrescreve alguma chave do objeto (`overrides`). */
  readonly overridden: boolean;
  /** As chaves sobrescritas por ESTE slide (o "Restaurar herança" tira). */
  readonly keys?: readonly string[];
  /** Objeto do LAYOUT (com o nome, para a dica). */
  readonly layout?: { readonly id: LayoutId; readonly name: string };
}

/**
 * Herança de um objeto no slide visto (o Painel de Seleção desenha o ícone e a dica — EDITOR §12.1).
 * `null` = objeto do próprio slide (ou slide sem F5).
 */
export function inheritanceOf(doc: EditorDoc, slide: SlideId, id: ObjectId): ObjectInheritance | null {
  const raw = doc.slides[slide];
  if (!isF5Raw(raw)) return null;
  const r = resolvedOf(doc, slide);
  if (!r) return null;
  const inh = r.inherited.get(id);
  if (inh) return { base: inh.from, overridden: inh.overridden.length > 0, keys: inh.overridden };
  if (r.layout && r.layoutObjects.has(id)) {
    const keys = Object.keys(raw?.overrides?.[id] ?? {});
    return {
      base: layoutSlideId(r.layout.id),
      overridden: keys.length > 0,
      keys,
      layout: { id: r.layout.id, name: r.layout.name },
    };
  }
  return null;
}

/**
 * Os objetos PRÓPRIOS de um slide CRU (os que ele grava — num vinculado, só os que não vêm da base nem do
 * layout). Para os comandos de VÍNCULO (`commands/link.ts`), que decidem a família pelo cru; quem
 * desenha/seleciona/edita usa o slide visto.
 */
export function ownObjects(slide: Slide): readonly SceneObject[] {
  return slide.objects;
}

/** De onde vem um objeto do slide visto (o seletor de alcance diz o que vale para ele). */
export type ObjectOrigin = 'own' | 'inherited' | 'layout';

export interface ObjectLink {
  readonly origin: ObjectOrigin;
  /** `inherited`: o slide que define; `own`: o próprio slide; `layout`: `null`. */
  readonly definer: SlideId | null;
  readonly layout: LayoutDef | null;
  /** Papel da vaga do layout (o objeto é uma vaga ou uma mensagem do chat). */
  readonly slot: LayoutSlot['role'] | null;
  /** Quantos slides dependem (direta ou indiretamente) do slide da edição. */
  readonly dependents: number;
}

/** Origem de um objeto do slide visto (`null` = não está nele). */
export function objectLink(doc: EditorDoc, slide: SlideId, id: ObjectId): ObjectLink | null {
  if (!doc.slides[slide]) return null;
  const dependents = dependentsOf(doc, slide).length;
  const r = resolvedOf(doc, slide);
  if (!r) return null;
  const inh = r.inherited.get(id);
  if (inh) return { origin: 'inherited', definer: inh.from, layout: r.layout, slot: null, dependents };
  if (r.layout && r.layoutObjects.has(id)) {
    return { origin: 'layout', definer: null, layout: r.layout, slot: slotOf(r, id)?.role ?? null, dependents };
  }
  return findDeep(r.slide.objects, id)
    ? { origin: 'own', definer: slide, layout: r.layout, slot: null, dependents }
    : null;
}

/**
 * Chaves que a F5 aceita como sobrescrita num slide vinculado (`ObjectOverride` — a lista ÚNICA do
 * formato: `x`, `y`, `w`, `h`, `rot`, `flipH`, `flipV`, `hidden`, `text`, `image`, `fill`, `line`). O
 * painel Formatar usa para decidir: chave sobrescrevível → o alcance decide; outra (geometria, efeitos,
 * ações…) → "Sequência toda" (no slide que define) ou Desvincular.
 */
export const OVERRIDABLE_KEYS: ReadonlySet<string> = new Set<string>(FORMAT_OVERRIDABLE_KEYS);

export function overridable(prop: string): boolean {
  return OVERRIDABLE_KEYS.has(prop);
}

// ---------------------------------------------------------------------------
// Lugar de um objeto
// ---------------------------------------------------------------------------

/** Onde um objeto está no slide visto. */
export interface ObjectPlace {
  /** Grupo pai (`null` = raiz do slide). */
  readonly parent: ObjectId | null;
  /** Posição na lista do pai (ordem de desenho). */
  readonly index: number;
  /** Grupos acima, do topo para baixo. */
  readonly ancestors: readonly ObjectId[];
}

interface IndexedPlace extends ObjectPlace {
  /** Índices da raiz até o objeto (`[i, j, k]` = `objects[i].children[j].children[k]`). */
  readonly path: readonly number[];
}

/** Dono de uma lista de objetos: um slide ou um layout (`objects` pode faltar no layout). */
interface Holder {
  readonly objects?: readonly SceneObject[] | undefined;
}

/** Lugar de cada objeto de um dono CONGELADO (memoizado pela referência). */
const placeMemo = new WeakMap<object, Map<ObjectId, IndexedPlace>>();

function indexPlaces(objects: readonly SceneObject[]): Map<ObjectId, IndexedPlace> {
  const out = new Map<ObjectId, IndexedPlace>();
  const walk = (
    list: readonly SceneObject[],
    parent: ObjectId | null,
    ancestors: readonly ObjectId[],
    path: readonly number[],
  ): void => {
    list.forEach((o, index) => {
      const p = [...path, index];
      out.set(o.id, { parent, index, ancestors, path: p });
      if (o.kind === 'group') walk(o.children, o.id, [...ancestors, o.id], p);
    });
  };
  walk(objects, null, [], []);
  return out;
}

function placesOf(holder: Holder): Map<ObjectId, IndexedPlace> {
  if (!Object.isFrozen(holder)) return indexPlaces(holder.objects ?? []);
  let m = placeMemo.get(holder);
  if (!m) placeMemo.set(holder, (m = indexPlaces(holder.objects ?? [])));
  return m;
}

/** Nó de uma lista no rascunho: dono (slide, layout ou grupo), chave da lista e a lista. */
interface DraftList {
  owner: Record<string, unknown>;
  key: 'objects' | 'children';
  list: SceneObject[];
}

/** O dono CRU no rascunho: o slide (carregado) ou, no pseudo-slide, o layout. */
function draftHolder(draft: DraftDoc, slide: SlideId): Record<string, unknown> {
  const layout = layoutOfSlide(slide);
  if (layout !== null) {
    const list = draft.project.layouts ?? [];
    const i = list.findIndex((l) => l.id === layout);
    if (i < 0) throw new CommandError(`O layout ${layout} não existe.`);
    return list[i] as unknown as Record<string, unknown>;
  }
  requireLoaded(draft, slide);
  return draft.slides[slide] as unknown as Record<string, unknown>;
}

/** O dono CRU no documento de antes do comando (congelado: o índice de lugares vale para ele). */
function baseHolder(base: EditorDoc, slide: SlideId): Holder | undefined {
  const layout = layoutOfSlide(slide);
  if (layout !== null) return findLayout(base.project, layout);
  return base.slides[slide];
}

const listOf = (h: Record<string, unknown>): SceneObject[] => (h['objects'] ?? []) as SceneObject[];

/** Segue `path` no rascunho; confere o ID no fim (estrutura mudada no mesmo comando → null). */
function followPath(
  h: Record<string, unknown>,
  path: readonly number[],
  id: ObjectId,
): { at: DraftList; index: number } | null {
  let at: DraftList = { owner: h, key: 'objects', list: listOf(h) };
  for (let k = 0; k < path.length; k++) {
    const i = path[k] as number;
    const o = at.list[i];
    if (!o) return null;
    if (k === path.length - 1) return o.id === id ? { at, index: i } : null;
    if (o.kind !== 'group') return null;
    at = { owner: o as unknown as Record<string, unknown>, key: 'children', list: o.children };
  }
  return null;
}

interface Located {
  at: DraftList;
  index: number;
  object: SceneObject;
  place: IndexedPlace;
}

/**
 * Lugar de um objeto PRÓPRIO (cru) no RASCUNHO: pelo índice memoizado do dono ORIGINAL (só o caminho é
 * visitado, sem atravessar os proxies de todos os objetos) e, se o objeto nasceu/mudou de lugar NESTE
 * comando, procurando no rascunho.
 */
function locateDraft(draft: DraftDoc, slide: SlideId, id: ObjectId): Located {
  const h = draftHolder(draft, slide);
  const before = baseHolder(baseDoc(draft), slide);
  const known = before ? placesOf(before).get(id) : undefined;
  if (known) {
    const hit = followPath(h, known.path, id);
    if (hit) return { ...hit, object: hit.at.list[hit.index] as SceneObject, place: known };
  }
  const fresh = indexPlaces(listOf(h)).get(id);
  const hit = fresh ? followPath(h, fresh.path, id) : null;
  if (!fresh || !hit) throw new CommandError(`O objeto ${id} não está neste slide.`);
  return { ...hit, object: hit.at.list[hit.index] as SceneObject, place: fresh };
}

/** `locateDraft` que devolve `null` em vez de recusar (objeto herdado, slide carregando…). */
function tryLocate(draft: DraftDoc, slide: SlideId, id: ObjectId): Located | null {
  try {
    return locateDraft(draft, slide, id);
  } catch (e) {
    if (e instanceof CommandError) return null;
    throw e;
  }
}

/** Lista de filhos de `parent` (null = raiz) no rascunho (objetos CRUS do dono). */
function draftListOf(draft: DraftDoc, slide: SlideId, parent: ObjectId | null): DraftList {
  const h = draftHolder(draft, slide);
  if (parent === null) return { owner: h, key: 'objects', list: listOf(h) };
  const g = locateDraft(draft, slide, parent).object;
  if (g.kind !== 'group') throw new CommandError('Só grupos têm objetos dentro.');
  return { owner: g as unknown as Record<string, unknown>, key: 'children', list: g.children };
}

/**
 * Estado ATUAL de um valor do rascunho, sem rascunhos dentro: `current` do Immer para rascunhos
 * (devolve o ORIGINAL congelado quando nada mudou — custo zero no caso comum) e cópia para
 * valores novos deste comando (que podem conter rascunhos).
 */
function snapshot(value: unknown): unknown {
  if (isDraft(value)) return current(value);
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
  if (Array.isArray(value)) return value.map(snapshot);
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = snapshot(v);
  return out;
}

/** Valor congelado do estado ATUAL de um nó do rascunho (escrita nele lança erro). */
function frozenNow<T>(value: T): Immutable<T> {
  return freeze(snapshot(value), true) as Immutable<T>;
}

/** Objeto (com os grupos acima) numa lista resolvida. */
function findWithAncestors(objects: readonly SceneObject[], id: ObjectId): SceneObject[] | null {
  for (const o of objects) {
    if (o.id === id) return [o];
    if (o.kind === 'group') {
      const inner = findWithAncestors(o.children, id);
      if (inner) return [o, ...inner];
    }
  }
  return null;
}

function findDeep(objects: readonly SceneObject[], id: ObjectId): SceneObject | null {
  return findWithAncestors(objects, id)?.at(-1) ?? null;
}

/** O slide do rascunho é vinculado/tem layout (as leituras passam pelo resolvido)? */
function linkedInDraft(draft: DraftDoc, slide: SlideId): boolean {
  if (layoutOfSlide(slide) !== null) return false;
  return isF5Raw(draft.slides[slide] as Slide | undefined);
}

// ---------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------

/**
 * Objeto do slide VISTO, somente leitura (congelado). Num rascunho, o estado atual DENTRO do
 * comando (também dos herdados e do layout). `null` se o objeto não está no slide (ou a seção não foi
 * carregada, fora de comando).
 */
export function readObject(doc: AnyDoc, slide: SlideId, id: ObjectId): ReadonlyObject | null {
  if (isDraft(doc)) {
    const d = doc as DraftDoc;
    const own = tryLocate(d, slide, id);
    if (own) return frozenNow(own.object);
    if (!linkedInDraft(d, slide)) return null;
    const r = resolveDraft(d, slide);
    const o = r ? findDeep(r.slide.objects, id) : null;
    return o ? (freeze(o, true) as ReadonlyObject) : null;
  }
  const view = viewSlide(doc as EditorDoc, slide);
  if (!view) return null;
  const place = placesOf(view).get(id);
  if (!place) return null;
  let list: readonly SceneObject[] = view.objects;
  let o: SceneObject | undefined;
  for (const i of place.path) {
    o = list[i];
    if (!o) return null;
    list = o.kind === 'group' ? o.children : [];
  }
  return (o as ReadonlyObject | undefined) ?? null;
}

/** Como `readObject`, mas recusa o comando (`CommandError`) se o objeto não está no slide. */
export function requireObject(doc: AnyDoc, slide: SlideId, id: ObjectId): ReadonlyObject {
  if (isDraft(doc) && !linkedInDraft(doc as DraftDoc, slide)) {
    return frozenNow(locateDraft(doc as DraftDoc, slide, id).object);
  }
  const o = readObject(doc, slide, id);
  if (!o) throw new CommandError(`O objeto ${id} não está neste slide.`);
  return o;
}

/** Lugar do objeto (pai, posição, grupos acima) no slide visto; `null` se não está nele. */
export function placeOfObject(doc: AnyDoc, slide: SlideId, id: ObjectId): ObjectPlace | null {
  if (isDraft(doc)) {
    const d = doc as DraftDoc;
    if (linkedInDraft(d, slide)) {
      const r = resolveDraft(d, slide);
      const p = r ? indexPlaces(r.slide.objects).get(id) : undefined;
      return p ? { parent: p.parent, index: p.index, ancestors: p.ancestors } : null;
    }
    const hit = tryLocate(d, slide, id);
    return hit ? { parent: hit.place.parent, index: hit.place.index, ancestors: hit.place.ancestors } : null;
  }
  const view = viewSlide(doc as EditorDoc, slide);
  const p = view ? placesOf(view).get(id) : undefined;
  return p ? { parent: p.parent, index: p.index, ancestors: p.ancestors } : null;
}

/** Filhos de `parent` (null = raiz do slide), somente leitura, na ordem de desenho. */
export function childrenOf(doc: AnyDoc, slide: SlideId, parent: ObjectId | null): readonly ReadonlyObject[] {
  if (isDraft(doc)) {
    const d = doc as DraftDoc;
    if (linkedInDraft(d, slide)) {
      const r = resolveDraft(d, slide);
      if (!r) return [];
      if (parent === null) return freeze(r.slide.objects, true) as readonly ReadonlyObject[];
      const g = findDeep(r.slide.objects, parent);
      return g && g.kind === 'group' ? (freeze(g.children, true) as readonly ReadonlyObject[]) : [];
    }
    return frozenNow(draftListOf(d, slide, parent).list);
  }
  const s = viewSlide(doc as EditorDoc, slide);
  if (!s) return [];
  if (parent === null) return s.objects as readonly ReadonlyObject[];
  const g = readObject(doc, slide, parent);
  return g && g.kind === 'group' ? g.children : [];
}

/**
 * Visita os objetos do slide VISTO, pai antes dos filhos (ordem de desenho em profundidade), com
 * o lugar de cada um. Somente leitura (congelado) — fora de `slide-view.ts` ninguém percorre
 * `.objects`/`.children` para editar (o slide visto inclui os objetos herdados e os do layout). Num
 * rascunho, o estado atual dentro do comando.
 */
export function walkObjects(doc: AnyDoc, slide: SlideId, fn: (o: ReadonlyObject, place: ObjectPlace) => void): void {
  const walk = (list: readonly ReadonlyObject[], parent: ObjectId | null, ancestors: readonly ObjectId[]): void => {
    list.forEach((o, index) => {
      fn(o, { parent, index, ancestors });
      if (o.kind === 'group') walk(o.children, o.id, [...ancestors, o.id]);
    });
  };
  walk(childrenOf(doc, slide, null), null, []);
}

/**
 * Cadeia `[grupo do topo, …, objeto]` (somente leitura) — a entrada de `worldMatrix` do formato.
 * `null` se o objeto não está no slide visto.
 */
export function chainOf(doc: AnyDoc, slide: SlideId, id: ObjectId): readonly ReadonlyObject[] | null {
  const place = placeOfObject(doc, slide, id);
  if (!place) return null;
  const chain: ReadonlyObject[] = [];
  for (const a of place.ancestors) {
    const g = readObject(doc, slide, a);
    if (!g) return null;
    chain.push(g);
  }
  const o = readObject(doc, slide, id);
  return o ? [...chain, o] : null;
}

// ---------------------------------------------------------------------------
// Escrita (só dentro de comandos)
// ---------------------------------------------------------------------------

/** Chaves de topo de um tipo de objeto que um comando pode trocar (`undefined` = remover). */
export type PatchOf<T> = { readonly [K in Exclude<keyof T, 'id' | 'kind' | 'children'>]?: T[K] | undefined };

/** Patch de um objeto do tipo `K` (padrão: as chaves comuns a todos). */
export type ObjectPatch<K extends SceneObject['kind'] = SceneObject['kind']> = PatchOf<
  Extract<SceneObject, { kind: K }>
>;

/** Escrita direta nas chaves de topo de um objeto CRU (o caminho da F4). */
function patchHolder(
  draft: DraftDoc,
  slide: SlideId,
  id: ObjectId,
  patch: Readonly<Record<string, unknown>>,
  kind?: SceneObject['kind'],
): boolean {
  const { object } = locateDraft(draft, slide, id);
  if (kind !== undefined && object.kind !== kind) {
    throw new CommandError(`O objeto ${object.name || id} não é do tipo esperado (${kind}).`);
  }
  const o = object as unknown as Record<string, unknown>;
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'id' || key === 'kind' || key === 'children') {
      throw new CommandError(`A chave "${key}" não se troca por patchObject.`);
    }
    if (value === undefined) {
      if (key in o) {
        delete o[key];
        changed = true;
      }
    } else if (o[key] !== value) {
      o[key] = value;
      changed = true;
    }
  }
  return changed;
}

/**
 * Troca chaves de TOPO de um objeto do slide VISTO (`undefined` = tirar a chave, como o importador
 * grava os padrões). Valores aninhados são substituídos INTEIROS (`{ fill: { ...o.fill, color } }`) —
 * nunca mutados no lugar. `kind` = recusa se o objeto for de outro tipo. Devolve `true` se algo mudou.
 *
 * Num slide vinculado/com layout (ou num slide com dependentes), a escrita segue o ALCANCE
 * (`opts.scope`, padrão o do seletor — tabela no topo do arquivo): chave sobrescrevível de objeto
 * herdado/do layout → `overrides` (com compensação nos dependentes diretos em "Só nesta fala"); outra
 * chave → só com "Sequência toda"/"Todas as falas com o layout" (recusa com a explicação).
 */
export function patchObject<K extends SceneObject['kind'] = SceneObject['kind']>(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  id: ObjectId,
  patch: ObjectPatch<K>,
  kind?: K,
  opts: WriteOptions = {},
): boolean {
  const p = patch as Readonly<Record<string, unknown>>;
  if (layoutOfSlide(slide) !== null || !needsLink(draft, slide)) return patchHolder(draft, slide, id, p, kind);
  return patchLinked(draft, slide, id, p, kind, opts.scope ?? ambientScope);
}

/** O slide precisa da lógica de vínculo (é vinculado/tem layout, ou outros herdam dele)? */
function needsLink(draft: DraftDoc, slide: SlideId): boolean {
  requireLoaded(draft, slide);
  return isF5Raw(draft.slides[slide] as Slide) || hasDependents(baseDoc(draft), slide);
}

function checkPatchKeys(patch: Readonly<Record<string, unknown>>): void {
  for (const key of Object.keys(patch)) {
    if (key === 'id' || key === 'kind' || key === 'children') {
      throw new CommandError(`A chave "${key}" não se troca por patchObject.`);
    }
  }
}

/** Tags do kit da Fala v0 (formato §6: `advance-button`; editor: `speaker-icon`). */
const KIT_TAGS: ReadonlySet<string> = new Set(['advance-button', 'speaker-icon']);

/** Chaves que são DADO de cada fala no kit da Fala v0: texto e cores/ícone do falante. */
const KIT_KEYS: ReadonlySet<string> = new Set(['text', 'fill', 'line', 'image', 'hidden', 'raster']);

/**
 * Objeto do KIT da Fala v0 (caixa/etiqueta com `text.role`, ▶, ícone do falante — EDITOR §12.0)? Num
 * vinculado sem layout o texto e o falante são de CADA fala: valem "Só nesta fala" qualquer que seja o
 * seletor (senão digitar na fala 3 com "Daqui em diante" reescreveria as falas seguintes).
 */
function isSpeechKit(o: SceneObject): boolean {
  if (o.kind === 'shape' && (o.text?.role === 'dialogue' || o.text?.role === 'speaker')) return true;
  return !!o.tags?.some((t) => KIT_TAGS.has(t));
}

function patchLinked(
  draft: DraftDoc,
  slide: SlideId,
  id: ObjectId,
  patch: Readonly<Record<string, unknown>>,
  kind: SceneObject['kind'] | undefined,
  scope: EditScope,
): boolean {
  checkPatchKeys(patch);
  const own = tryLocate(draft, slide, id);
  const r = own ? null : resolveDraft(draft, slide);
  const o = own ? own.object : r ? findDeep(r.slide.objects, id) : null;
  if (!o) throw new CommandError(`O objeto ${id} não está neste slide.`);
  if (kind !== undefined && o.kind !== kind) {
    throw new CommandError(`O objeto ${o.name || id} não é do tipo esperado (${kind}).`);
  }
  const write = (p: Readonly<Record<string, unknown>>, sc: EditScope): boolean => {
    if (own) return writeOwn(draft, slide, id, own.object, p, sc);
    const res = r as ResolvedSlide;
    const inh = res.inherited.get(id);
    if (inh) return writeInherited(draft, slide, id, o, inh.from, res, p, sc);
    if (res.layout && res.layoutObjects.has(id)) return writeLayoutObject(draft, slide, id, o, res, p, sc);
    throw new CommandError(`O objeto ${id} não está neste slide.`);
  };
  const layoutObj = !own && !!r?.layout && r.layoutObjects.has(id);
  if (!layoutObj && isSpeechKit(o)) {
    const kit = Object.keys(patch).filter((k) => KIT_KEYS.has(k));
    if (kit.length) {
      const rest = Object.keys(patch).filter((k) => !KIT_KEYS.has(k));
      let changed = write(pick(patch, kit), 'here');
      if (rest.length) changed = write(pick(patch, rest), scope) || changed;
      return changed;
    }
  }
  return write(patch, scope);
}

// --- valores vistos pela cadeia --------------------------------------------------

/** De onde vem o valor de um objeto ao longo da cadeia. */
type Origin =
  | {
      readonly kind: 'stage';
      /** Slide que DEFINE o objeto (dono do objeto cru). */
      readonly definer: SlideId;
      readonly id: ObjectId;
      /** O objeto e os grupos acima (um `removed` de qualquer um tira o objeto). */
      readonly hide: ReadonlySet<ObjectId>;
    }
  | {
      readonly kind: 'layout';
      readonly layout: LayoutId;
      readonly id: ObjectId;
      readonly hide: ReadonlySet<ObjectId>;
    };

const ABSENT: unique symbol = Symbol('ausente');
const REMOVE: unique symbol = Symbol('tirar');

const MAX_CLIMB = 80;

function rawIn(draft: DraftDoc, id: SlideId): Slide | undefined {
  return draft.slides[id] as Slide | undefined;
}

/** Layout efetivo de um slide do rascunho (o próprio `layout`, senão o da base; `null` = nenhum). */
function layoutAt(draft: DraftDoc, sid: SlideId): LayoutId | null {
  let cur: SlideId | undefined = sid;
  for (let n = 0; cur !== undefined && n < MAX_CLIMB; n++) {
    const raw = rawIn(draft, cur);
    if (!raw) return null;
    if (raw.layout !== undefined) return raw.layout;
    cur = raw.inherits?.from;
  }
  return null;
}

/** Valor de uma chave de topo de um objeto (cópia sem rascunhos). */
function propOf(o: SceneObject | undefined, key: string): unknown {
  return o ? snap((o as unknown as Record<string, unknown>)[key]) : undefined;
}

function definerValue(draft: DraftDoc, definer: SlideId, id: ObjectId, key: string): unknown {
  const hit = tryLocate(draft, definer, id);
  return hit ? propOf(hit.object, key) : undefined;
}

function layoutValue(draft: DraftDoc, layout: LayoutId, id: ObjectId, key: string): unknown {
  const hit = tryLocate(draft, layoutSlideId(layout), id);
  return hit ? propOf(hit.object, key) : undefined;
}

/**
 * O valor de `key` que o slide `t` mostra no objeto (pela cadeia: a 1ª sobrescrita, senão o objeto
 * cru de quem define / do layout). `skipSelf` = o que ele mostraria sem a própria sobrescrita.
 * `ABSENT` = o objeto não está em `t` (removido na cadeia).
 */
function valueSeen(draft: DraftDoc, t: SlideId, origin: Origin, key: string, skipSelf = false): unknown {
  let cur: SlideId | undefined = t;
  let first = true;
  for (let n = 0; cur !== undefined && n < MAX_CLIMB; n++) {
    const raw = rawIn(draft, cur);
    if (!raw) return ABSENT;
    if (origin.kind === 'stage' && cur === origin.definer) return definerValue(draft, cur, origin.id, key);
    if (raw.removed?.some((x) => origin.hide.has(x))) return ABSENT;
    if (!(first && skipSelf)) {
      const v = (raw.overrides?.[origin.id] as Record<string, unknown> | undefined)?.[key];
      if (v !== undefined) return snap(v);
    }
    first = false;
    const parent = raw.inherits?.from;
    if (origin.kind === 'layout' && (parent === undefined || layoutAt(draft, parent) !== origin.layout)) {
      return layoutValue(draft, origin.layout, origin.id, key);
    }
    cur = parent;
  }
  return ABSENT;
}

/** Valor normalizado para comparar (ausente = o padrão do formato). */
function norm(key: string, v: unknown): unknown {
  if (v !== undefined && v !== null) return v;
  switch (key) {
    case 'rot':
      return 0;
    case 'flipH':
    case 'flipV':
    case 'hidden':
      return false;
    default:
      return null;
  }
}

function same(key: string, a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return JSON.stringify(norm(key, a)) === JSON.stringify(norm(key, b));
}

/** Valor a gravar numa sobrescrita (`undefined` = o padrão explícito: 0, false ou `null`). */
function overrideValue(key: string, v: unknown): unknown {
  if (v !== undefined) return v;
  return norm(key, undefined);
}

/** Grava (ou tira, `REMOVE`) uma chave da sobrescrita de `id` no slide `t`. Devolve se mudou. */
function putOverride(draft: DraftDoc, t: SlideId, id: ObjectId, key: string, value: unknown): boolean {
  const s = draft.slides[t] as Draft<Slide>;
  const all = s.overrides as Record<ObjectId, Record<string, unknown>> | undefined;
  const cur = all?.[id];
  if (value === REMOVE) {
    if (!cur || cur[key] === undefined) return false;
    const next = { ...(snap(cur) as Record<string, unknown>) };
    delete next[key];
    if (Object.keys(next).length) (all as Record<ObjectId, unknown>)[id] = next;
    else {
      delete (all as Record<ObjectId, unknown>)[id];
      if (!Object.keys(all as object).length) delete s.overrides;
    }
    return true;
  }
  if (cur && cur[key] !== undefined && same(key, cur[key], value)) return false;
  const next = { ...(cur ? (snap(cur) as Record<string, unknown>) : {}), [key]: value };
  if (all) (all as Record<ObjectId, unknown>)[id] = next;
  else s.overrides = { [id]: next } as unknown as Draft<Record<ObjectId, ObjectOverride>>;
  return true;
}

/**
 * Garante que `t` MOSTRA `value` em `key`: nada se já mostra; tira a sobrescrita própria se o que vem
 * de cima já é `value`; senão grava a sobrescrita. Devolve se mudou.
 */
function ensureSees(draft: DraftDoc, t: SlideId, origin: Origin, key: string, value: unknown): boolean {
  const seen = valueSeen(draft, t, origin, key);
  if (seen === ABSENT || same(key, seen, value)) return false;
  const above = valueSeen(draft, t, origin, key, true);
  const own = (rawIn(draft, t)?.overrides?.[origin.id] as Record<string, unknown> | undefined)?.[key] !== undefined;
  if (own && above !== ABSENT && same(key, above, value)) return putOverride(draft, t, origin.id, key, REMOVE);
  return putOverride(draft, t, origin.id, key, overrideValue(key, value));
}

/**
 * "Sequência toda": `t` tinha a sobrescrita de `key` IGUAL a algum dos `olds` — uma cópia da Nova Fala,
 * a compensação de um "Só nesta fala" de cima, um "Daqui em diante" de antes: ele SEGUIA a sequência e
 * passa a mostrar o valor NOVO. Tira a sobrescrita quando o que vem de cima já é o novo; senão (numa
 * CADEIA, um ancestral tem valor próprio diferente — só tirar exporia esse valor) grava o novo. As
 * sobrescritas diferentes dos `olds` ficam (valor próprio; a barra lista). Devolve se mudou.
 */
function followNew(
  draft: DraftDoc,
  t: SlideId,
  origin: Origin,
  key: string,
  olds: readonly unknown[],
  value: unknown,
): boolean {
  const v = (rawIn(draft, t)?.overrides?.[origin.id] as Record<string, unknown> | undefined)?.[key];
  if (v === undefined || !olds.some((o) => o !== ABSENT && same(key, snap(v), o))) return false;
  return ensureSees(draft, t, origin, key, value);
}

/**
 * Passo de movimento (slide sem fala com Morph — o "Novo passo de movimento") com valor PRÓPRIO de `key`
 * diferente do que a fala editada mostrava: é a pose do passo (o Morph anda até ela). "Daqui em diante"
 * PARA nele — o passo e o que vem dele ficam como estavam (a barra lista).
 */
function ownStepValue(draft: DraftDoc, t: SlideId, origin: Origin, key: string, oldS: unknown): boolean {
  const raw = rawIn(draft, t);
  if (!raw || raw.line !== undefined || raw.transition?.type !== 'morph') return false;
  const v = (raw.overrides?.[origin.id] as Record<string, unknown> | undefined)?.[key];
  return v !== undefined && (oldS === ABSENT || !same(key, snap(v), oldS));
}

/**
 * "Daqui em diante": grava `value` (por chave) nos slides do trecho, ancestrais primeiro, PARANDO num
 * passo de movimento com pose própria (`ownStepValue`) e no que herda dele — menos numa VAGA do layout
 * (`steps = false`: ela some sozinha no passo, não tem pose). `s` (a fala editada) sempre recebe.
 * Devolve se mudou.
 */
function forwardWrite(
  draft: DraftDoc,
  s: SlideId,
  run: readonly SlideId[],
  origin: Origin,
  keys: readonly string[],
  value: (key: string) => unknown,
  oldS: (key: string) => unknown,
  steps = true,
): boolean {
  let changed = false;
  const order = byDepth(draft, run);
  for (const k of keys) {
    const stopped = new Set<SlideId>();
    const old = oldS(k);
    for (const t of order) {
      if (t !== s && steps) {
        const parent = rawIn(draft, t)?.inherits?.from;
        if ((parent !== undefined && stopped.has(parent)) || ownStepValue(draft, t, origin, k, old)) {
          stopped.add(t);
          continue;
        }
      }
      changed = ensureSees(draft, t, origin, k, value(k)) || changed;
    }
  }
  return changed;
}

/** Profundidade da cadeia (saltos até a raiz). */
function depthOf(draft: DraftDoc, t: SlideId): number {
  let n = 0;
  for (let cur = rawIn(draft, t)?.inherits?.from; cur !== undefined && n < MAX_CLIMB; n++) {
    cur = rawIn(draft, cur)?.inherits?.from;
  }
  return n;
}

/** Ancestrais primeiro (quem grava antes faz os de baixo já verem o valor). */
function byDepth(draft: DraftDoc, list: readonly SlideId[]): SlideId[] {
  const d = new Map(list.map((t) => [t, depthOf(draft, t)] as const));
  return [...list].sort((a, b) => (d.get(a) as number) - (d.get(b) as number));
}

// --- ordem da faixa (só para escolher onde gravar) ------------------------------

const stripMemo = new WeakMap<object, { order: SlideId[]; pos: Map<SlideId, number> }>();

function stripOf(project: EditorDoc['project']): { order: SlideId[]; pos: Map<SlideId, number> } {
  let s = stripMemo.get(project.chapters);
  if (!s) {
    const order = orderedSlideIds(project);
    s = { order, pos: new Map(order.map((id, i) => [id, i] as const)) };
    stripMemo.set(project.chapters, s);
  }
  return s;
}

/** O trecho CONTÍGUO da faixa a partir de `s` (inclusive) com slides de `members`. */
function runForward(base: EditorDoc, s: SlideId, members: ReadonlySet<SlideId>): SlideId[] {
  const { order, pos } = stripOf(base.project);
  const at = pos.get(s);
  if (at === undefined) return [s];
  const out: SlideId[] = [];
  for (let i = at; i < order.length && members.has(order[i] as SlideId); i++) out.push(order[i] as SlideId);
  return out.length ? out : [s];
}

/** O trecho CONTÍGUO da faixa em volta de `s` (para trás e para a frente) com slides de `members`. */
function runAround(base: EditorDoc, s: SlideId, members: ReadonlySet<SlideId>): SlideId[] {
  const { order, pos } = stripOf(base.project);
  const at = pos.get(s);
  if (at === undefined) return [s];
  let a = at;
  while (a > 0 && members.has(order[a - 1] as SlideId)) a--;
  return [...order.slice(a, at), ...runForward(base, s, members)];
}

// --- objeto PRÓPRIO -------------------------------------------------------------

const isOverridableFor = (kind: SceneObject['kind'], key: string): boolean =>
  OVERRIDABLE_KEYS.has(key) && overrideApplies(kind, key);

function stageOrigin(definer: SlideId, id: ObjectId, ancestors: readonly ObjectId[]): Origin {
  return { kind: 'stage', definer, id, hide: new Set([id, ...ancestors]) };
}

/**
 * Objeto PRÓPRIO de `s`. Sem dependentes: direto. Com dependentes (`s` é a base): a escrita é no
 * objeto e o alcance decide quem continua vendo o valor de antes — "Só nesta fala" = compensação nos
 * dependentes diretos; "Daqui em diante" = compensação nos que vêm ANTES na faixa e o valor novo no
 * trecho contíguo depois (as cópias da Nova Fala acompanham); "Sequência toda" = todos veem (limpa, no
 * trecho, as sobrescritas iguais ao valor de antes). Chave não sobrescrevível: muda para todos.
 */
function writeOwn(
  draft: DraftDoc,
  s: SlideId,
  id: ObjectId,
  object: SceneObject,
  patch: Readonly<Record<string, unknown>>,
  scope: EditScope,
): boolean {
  const base = baseDoc(draft);
  const deps = dependentsOf(base, s);
  if (!deps.length) return patchHolder(draft, s, id, patch);
  const keys = Object.keys(patch).filter((k) => isOverridableFor(object.kind, k));
  const origin = stageOrigin(s, id, tryLocate(draft, s, id)?.place.ancestors ?? []);
  const family = new Set([s, ...deps]);
  const { pos } = stripOf(base.project);
  const here = pos.get(s) ?? -1;
  let compensate: SlideId[] = [];
  let ensureNew: SlideId[] = [];
  let clean: SlideId[] = [];
  if (scope === 'here') compensate = directDependentsOf(base, s);
  else if (scope === 'forward') {
    compensate = deps.filter((t) => (pos.get(t) ?? Infinity) < here);
    ensureNew = runForward(base, s, family).filter((t) => t !== s);
  } else clean = runAround(base, s, family).filter((t) => t !== s);
  const before = new Map<SlideId, Map<string, unknown>>();
  for (const t of compensate) before.set(t, new Map(keys.map((k) => [k, valueSeen(draft, t, origin, k)] as const)));
  const old = new Map(keys.map((k) => [k, propOf(object, k)] as const));
  let changed = patchHolder(draft, s, id, patch);
  if (!changed) return false;
  for (const t of byDepth(draft, compensate)) {
    for (const k of keys) {
      const v = before.get(t)?.get(k);
      if (v !== ABSENT) changed = ensureSees(draft, t, origin, k, v) || changed;
    }
  }
  const now = (k: string): unknown => definerValue(draft, s, id, k);
  if (ensureNew.length) forwardWrite(draft, s, ensureNew, origin, keys, now, (k) => old.get(k));
  for (const t of byDepth(draft, clean)) for (const k of keys) followNew(draft, t, origin, k, [old.get(k)], now(k));
  return changed;
}

// --- objeto HERDADO ---------------------------------------------------------------

/** Chaves que sempre vão para quem define (não são de aparência por fala). */
const AT_DEFINER: ReadonlySet<string> = new Set(['name', 'locked', 'tags']);

/** Rótulos das chaves não sobrescrevíveis (mensagem da recusa). */
const KEY_LABELS: Readonly<Record<string, string>> = {
  geometry: 'a forma',
  effects: 'os efeitos',
  on: 'as ações',
  ui: '"recebe o toque"',
  tags: 'as marcas',
  identity: 'a identidade',
  visibleWhen: '"visível quando"',
  enabledWhen: '"habilitado quando"',
  hit: 'a área de toque',
  crop: 'o corte',
  media: 'a mídia',
  control: 'o controle',
  opacity: 'a transparência',
};

function nonOverridableError(keys: readonly string[], layout: LayoutDef | null): CommandError {
  const what = keys.map((k) => KEY_LABELS[k] ?? `"${k}"`).join(', ');
  const cap = what.charAt(0).toUpperCase() + what.slice(1);
  return new CommandError(
    layout
      ? `${cap} de um objeto do layout "${layout.name}" não muda(m) só nesta fala: escolha Aplicar a › Todas as falas com o layout ${layout.name} (ou Desvincule esta fala).`
      : `${cap} de um objeto herdado não muda(m) só nesta fala: escolha Aplicar a › Sequência toda (muda no slide-base) ou Desvincule esta fala.`,
  );
}

/** Separa as chaves do patch: sobrescrevíveis, as que vão a quem define e as outras. */
function splitKeys(
  kind: SceneObject['kind'],
  patch: Readonly<Record<string, unknown>>,
): { over: string[]; definer: string[]; other: string[] } {
  const over: string[] = [];
  const definer: string[] = [];
  const other: string[] = [];
  for (const k of Object.keys(patch)) {
    // a imagem pronta (`raster.stale`) o resolvedor marca sozinho quando a aparência é sobrescrita
    if (k === 'raster') continue;
    if (isOverridableFor(kind, k)) over.push(k);
    else if (AT_DEFINER.has(k)) definer.push(k);
    else other.push(k);
  }
  return { over, definer, other };
}

function pick(patch: Readonly<Record<string, unknown>>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = patch[k];
  return out;
}

function writeInherited(
  draft: DraftDoc,
  s: SlideId,
  id: ObjectId,
  object: SceneObject,
  definer: SlideId,
  r: ResolvedSlide,
  patch: Readonly<Record<string, unknown>>,
  scope: EditScope,
): boolean {
  const { over, definer: atDefiner, other } = splitKeys(object.kind, patch);
  const toBase = scope === 'all' || scope === 'layout';
  if (other.length && !toBase) throw nonOverridableError(other, null);
  const base = baseDoc(draft);
  const ancestors = (findWithAncestors(r.slide.objects, id) ?? []).slice(0, -1).map((o) => o.id);
  const origin = stageOrigin(definer, id, ancestors);
  const family = new Set([definer, ...dependentsOf(base, definer)]);
  let changed = false;
  if (atDefiner.length) changed = patchHolder(draft, definer, id, pick(patch, atDefiner)) || changed;
  if (toBase) {
    const keys = [...over, ...other];
    if (!keys.length) return changed;
    const oldS = new Map(over.map((k) => [k, valueSeen(draft, s, origin, k)] as const));
    const oldD = new Map(over.map((k) => [k, definerValue(draft, definer, id, k)] as const));
    const rawPatch = pick(patch, keys);
    if ('raster' in patch) rawPatch['raster'] = patch['raster'];
    changed = patchHolder(draft, definer, id, rawPatch) || changed;
    const now = (k: string): unknown => definerValue(draft, definer, id, k);
    for (const t of byDepth(draft, runAround(base, s, family))) {
      if (t === definer) continue;
      for (const k of over) changed = followNew(draft, t, origin, k, [oldS.get(k), oldD.get(k)], now(k)) || changed;
    }
    // a fala editada mostra o valor digitado (um ancestral FORA do trecho com o valor de antes não esconde)
    for (const k of over) changed = ensureSees(draft, s, origin, k, now(k)) || changed;
    return changed;
  }
  if (!over.length) return changed;
  if (scope === 'here') {
    const deps = directDependentsOf(base, s);
    const before = new Map(deps.map((t) => [t, new Map(over.map((k) => [k, valueSeen(draft, t, origin, k)]))]));
    for (const k of over) changed = ensureSees(draft, s, origin, k, patch[k]) || changed;
    for (const t of byDepth(draft, deps)) {
      for (const k of over) {
        const v = before.get(t)?.get(k);
        if (v !== ABSENT) changed = ensureSees(draft, t, origin, k, v) || changed;
      }
    }
    return changed;
  }
  // Daqui em diante: o trecho contíguo da família de quem define, a partir daqui (para num passo de
  // movimento com pose própria — o Morph dele continua andando)
  const oldS = new Map(over.map((k) => [k, valueSeen(draft, s, origin, k)] as const));
  const run = runForward(base, s, family);
  return (
    forwardWrite(
      draft,
      s,
      run,
      origin,
      over,
      (k) => patch[k],
      (k) => oldS.get(k),
    ) || changed
  );
}

// --- objeto do LAYOUT -------------------------------------------------------------

/**
 * W19 (REG3-03): a vaga de FALA ou de NOME do layout que `id` é em `slide` (`null` = não é). O texto dela vira
 * `line.runs`/`line.name` da fala (`writeSlotText`) — sem parágrafo: marcadores, numeração, alinhamento e espaçamento
 * digitados ali sumiam ao sair, sem aviso. Quem formata parágrafo pergunta aqui antes.
 */
export function lineSlotRole(
  doc: EditorDoc | null | undefined,
  slide: SlideId,
  id: ObjectId,
): 'dialogue' | 'speaker' | null {
  if (!doc || layoutOfSlide(slide) !== null) return null;
  const raw = doc.slides[slide] as Slide | undefined;
  if (!raw || !isF5Raw(raw)) return null;
  // memória por documento (os botões da faixa perguntam a cada mudança da loja)
  let memo = LINE_SLOTS.get(doc);
  if (!memo) LINE_SLOTS.set(doc, (memo = new Map()));
  const key = `${slide}\u0000${id}`;
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  const r = resolvedOf(doc, slide);
  let out: 'dialogue' | 'speaker' | null = null;
  if (r?.layout && r.layoutObjects.has(id) && !findDeep(raw.objects, id)) {
    const role = slotOf(r, id)?.role;
    if (role === 'dialogue' || role === 'speaker') out = role;
  }
  memo.set(key, out);
  return out;
}

const LINE_SLOTS = new WeakMap<EditorDoc, Map<string, 'dialogue' | 'speaker' | null>>();

function slotOf(r: ResolvedSlide, id: ObjectId): LayoutSlot | null {
  const layout = r.layout;
  if (!layout) return null;
  const direct = layout.slots?.find((s) => s.object === id);
  if (direct) return direct;
  // mensagem do chat: cópia da vaga `dialogue`
  const dialogue = layout.slots?.find((s) => s.role === 'dialogue');
  if (!dialogue) return null;
  return r.lines.some((l) => chatMessageId(layout.id, dialogue.object, l.slide) === id) ? dialogue : null;
}

/** O 1º slide da cadeia de `s` com o layout `x` (a RAIZ da cena). */
function layoutRoot(draft: DraftDoc, s: SlideId, x: LayoutId): SlideId {
  let cur = s;
  for (let n = 0; n < MAX_CLIMB; n++) {
    const parent = rawIn(draft, cur)?.inherits?.from;
    if (parent === undefined || layoutAt(draft, parent) !== x) return cur;
    cur = parent;
  }
  return cur;
}

/** A cena: a raiz + os descendentes que continuam no mesmo layout (as sobrescritas descem por eles). */
function layoutFamily(draft: DraftDoc, base: EditorDoc, root: SlideId, x: LayoutId): Set<SlideId> {
  const out = new Set<SlideId>([root]);
  for (const t of dependentsOf(base, root)) {
    if (layoutAt(draft, t) === x && layoutRoot(draft, t, x) === root) out.add(t);
  }
  return out;
}

const SLOT_LABELS: Readonly<Record<LayoutSlot['role'], string>> = {
  dialogue: 'da fala',
  speaker: 'do nome',
  portrait: 'do retrato',
  box: 'da caixa',
  advance: 'do ▶',
};

/** Por que o resolvedor esconde a vaga nesta fala (`null` = não esconde). */
function slotHiddenReason(r: ResolvedSlide, slot: LayoutSlot): string | null {
  const line = r.line;
  if (!line) {
    const page = (r.behavior === 'nvl' || r.behavior === 'chat') && r.lines.length > 0;
    if (page && (slot.role === 'dialogue' || slot.role === 'box')) return null;
    return page
      ? 'num slide sem fala nova, o nome, o retrato e o ▶ somem'
      : 'sem fala, as vagas do layout somem (passo de encenação)';
  }
  if (slot.side && slot.side !== line.side && !(slot.role === 'dialogue' && r.behavior === 'chat')) {
    return `a vaga é do lado ${slot.side === 'left' ? 'esquerdo' : 'direito'} e a fala é do outro lado (troque o lado da fala)`;
  }
  if (slot.role === 'speaker') {
    if (r.behavior === 'inline') return 'neste layout o nome vai dentro do texto da fala';
    if (line.name === undefined) return 'a fala não tem nome (narração)';
  }
  if (slot.role === 'portrait' && !line.portrait) {
    return 'o personagem não tem imagem para esta expressão (Jogo › Personagens)';
  }
  return null;
}

/**
 * "Nada é ignorado em silêncio": recusa a sobrescrita que o RESOLVEDOR passaria por cima na vaga — a
 * propriedade que recebe a cor de quem fala (`tint`) e o "mostrar" de uma vaga que some sozinha nesta
 * fala (sem nome, do outro lado, sem retrato…), com o porquê.
 */
function refuseIgnored(
  r: ResolvedSlide,
  slot: LayoutSlot,
  object: SceneObject,
  patch: Readonly<Record<string, unknown>>,
  layout: LayoutDef,
): void {
  const what = `${SLOT_LABELS[slot.role]} do layout "${layout.name}"`;
  const color = r.line?.color;
  const tint = slot.tint;
  if (color !== undefined && (tint === 'fill' || tint === 'line') && tint in patch) {
    const o = object as unknown as Record<string, unknown>;
    // contorno: a COR vem do falante; espessura e traço continuam valendo
    const strip = (v: unknown): string =>
      JSON.stringify(tint === 'line' && v && typeof v === 'object' ? { ...(v as object), fill: null } : null);
    if (tint === 'fill' || strip(patch[tint]) === strip(o[tint])) {
      const who = r.line?.character?.name ?? 'quem fala';
      throw new CommandError(
        `A cor ${tint === 'fill' ? 'de preenchimento' : 'do contorno'} ${what} vem da cor de ${who} (Jogo › Personagens): ela não muda por aqui. O modelo de todas as falas: Aplicar a › Todas as falas com o layout ${layout.name}.`,
      );
    }
  }
  if ('hidden' in patch && !patch['hidden'] && object.hidden === true) {
    const why = slotHiddenReason(r, slot);
    if (why) throw new CommandError(`A vaga ${what} some sozinha nesta fala: ${why}.`);
  }
}

function writeLayoutObject(
  draft: DraftDoc,
  s: SlideId,
  id: ObjectId,
  object: SceneObject,
  r: ResolvedSlide,
  patch: Readonly<Record<string, unknown>>,
  scope: EditScope,
): boolean {
  const layout = r.layout as LayoutDef;
  const slot = slotOf(r, id);
  let rest = patch;
  let changed = false;
  if (slot && 'text' in patch && (slot.role === 'dialogue' || slot.role === 'speaker')) {
    changed = writeSlotText(draft, r, slot, id, object, patch['text'] as TextBody | undefined);
    const { text: _t, raster: _r, h: _h, ...others } = patch;
    rest = others;
  }
  // mensagem do chat: as outras chaves valem para a vaga-modelo
  const target = slot && slot.object !== id ? slot.object : id;
  const keys = Object.keys(rest);
  if (!keys.length) return changed;
  if (scope === 'layout') return patchHolder(draft, layoutSlideId(layout.id), target, rest) || changed;
  const { over, definer: atDefiner, other } = splitKeys(object.kind, rest);
  if (other.length) throw nonOverridableError(other, layout);
  const origin: Origin = { kind: 'layout', layout: layout.id, id: target, hide: new Set([target]) };
  if (slot) refuseIgnored(r, slot, object, pick(rest, over), layout);
  if (atDefiner.length)
    changed = patchHolder(draft, layoutSlideId(layout.id), target, pick(rest, atDefiner)) || changed;
  if (!over.length) return changed;
  const base = baseDoc(draft);
  const root = layoutRoot(draft, s, layout.id);
  const family = layoutFamily(draft, base, root, layout.id);
  if (scope === 'here') {
    const deps = directDependentsOf(base, s).filter((t) => family.has(t));
    const before = new Map(deps.map((t) => [t, new Map(over.map((k) => [k, valueSeen(draft, t, origin, k)]))]));
    for (const k of over) changed = ensureSees(draft, s, origin, k, rest[k]) || changed;
    for (const t of byDepth(draft, deps)) {
      for (const k of over) {
        const v = before.get(t)?.get(k);
        if (v !== ABSENT) changed = ensureSees(draft, t, origin, k, v) || changed;
      }
    }
    return changed;
  }
  const oldS = new Map(over.map((k) => [k, valueSeen(draft, s, origin, k)] as const));
  if (scope === 'forward') {
    const run = runForward(base, s, family);
    return (
      forwardWrite(
        draft,
        s,
        run,
        origin,
        over,
        (k) => rest[k],
        (k) => oldS.get(k),
        !slot,
      ) || changed
    );
  }
  // Sequência toda: sobrescrita na RAIZ da cena (só aquela cena muda) + as cópias iguais seguem o novo
  const oldRoot = new Map(over.map((k) => [k, valueSeen(draft, root, origin, k)] as const));
  for (const k of over) changed = ensureSees(draft, root, origin, k, rest[k]) || changed;
  for (const t of byDepth(draft, runAround(base, s, family))) {
    if (t === root) continue;
    for (const k of over) changed = followNew(draft, t, origin, k, [oldS.get(k), oldRoot.get(k)], rest[k]) || changed;
  }
  for (const k of over) changed = ensureSees(draft, s, origin, k, rest[k]) || changed;
  return changed;
}

// --- vagas de texto: a fala é DADO do slide de origem ---------------------------

/** Texto puro de um corpo. */
function plainText(body: TextBody | undefined): string {
  return (body?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

function sameEmphasis(a: LineRun, b: LineRun): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.color === b.color &&
    a.highlight === b.highlight
  );
}

/**
 * Trechos de fala a partir dos trechos de texto do palco: só texto e ÊNFASE — o que difere do estilo
 * do MODELO da vaga (`style`) e da tinta do falante (`tint`) vira `bold`/`italic`/…/`color`; o resto
 * (fonte, tamanho, cor-base) continua do layout. `prefix` ("Nome: " do NVL/inline) sai do começo.
 */
export function lineRunsFromText(
  runs: readonly Run[],
  style: RunStyle | undefined,
  tint?: string,
  prefix?: string,
): LineRun[] {
  let skip =
    prefix &&
    runs
      .map((r) => r.text)
      .join('')
      .startsWith(prefix)
      ? prefix.length
      : 0;
  const out: LineRun[] = [];
  for (const r of runs) {
    let text = r.text;
    if (skip > 0) {
      const cut = Math.min(skip, text.length);
      text = text.slice(cut);
      skip -= cut;
    }
    text = text.replace(/[\r\v]/g, '\n');
    if (!text) continue;
    const lr: LineRun = { text };
    if (!!r.bold !== !!style?.bold) lr.bold = !!r.bold;
    if (!!r.italic !== !!style?.italic) lr.italic = !!r.italic;
    if (r.underline && r.underline !== style?.underline) lr.underline = r.underline;
    if (r.strike && r.strike !== style?.strike) lr.strike = r.strike;
    const baseColor = (tint ?? style?.color)?.toUpperCase();
    if (r.color && r.color.toUpperCase() !== baseColor) lr.color = r.color;
    if (r.highlight && r.highlight !== style?.highlight) lr.highlight = r.highlight;
    const prev = out[out.length - 1];
    if (prev && sameEmphasis(prev, lr)) prev.text += lr.text;
    else out.push(lr);
  }
  return out;
}

/** Estilo-base de um parágrafo da vaga (o resolvedor põe o do modelo no estilo de fim). */
function paragraphStyle(p: Paragraph | undefined): RunStyle | undefined {
  return p?.endStyle ?? (p?.runs[0] as RunStyle | undefined);
}

/** Grava `line.runs` (ou `line.name`) no slide de ORIGEM da fala. */
function setLineField(draft: DraftDoc, slide: SlideId, field: 'runs' | 'name', value: unknown): boolean {
  const s = draft.slides[slide] as Draft<Slide> | undefined;
  const line = s?.line as unknown as Record<string, unknown> | undefined;
  if (!line) throw new CommandError('Este slide não tem fala (é um passo de encenação): use Nova Fala para escrever.');
  if (value === undefined) {
    if (line[field] === undefined) return false;
    delete line[field];
    return true;
  }
  if (JSON.stringify(snap(line[field])) === JSON.stringify(value)) return false;
  line[field] = value;
  return true;
}

/**
 * Texto digitado numa VAGA do layout (edição no lugar, E09): a vaga `dialogue` grava `line.runs` do
 * slide de origem de cada fala (ADV: este; NVL: o parágrafo i = a fala i da página; chat: a da
 * mensagem) — nunca `overrides.text` da vaga, que o resolvedor descarta; a vaga `speaker` grava
 * `line.name` (o nome do personagem = sem `name`).
 */
function writeSlotText(
  draft: DraftDoc,
  r: ResolvedSlide,
  slot: LayoutSlot,
  id: ObjectId,
  shown: SceneObject,
  body: TextBody | undefined,
): boolean {
  const before = shown.kind === 'shape' ? shown.text : undefined;
  const tintOf = (l: ResolvedLine | null | undefined): string | undefined =>
    slot.tint === 'text' ? l?.color : undefined;
  if (slot.role === 'speaker') {
    const line = r.line;
    if (!line) throw new CommandError('Este slide não tem fala: o nome aparece só com uma fala.');
    const name = plainText(body).trim();
    return setLineField(draft, line.slide, 'name', name && name !== line.character?.name ? name : undefined);
  }
  const paragraphs = body?.paragraphs ?? [];
  const behavior = r.behavior ?? 'adv';
  if (behavior === 'chat') {
    const layout = r.layout as LayoutDef;
    const line = r.lines.find((l) => chatMessageId(layout.id, slot.object, l.slide) === id) ?? r.line;
    if (!line) throw new CommandError('Esta mensagem não tem fala.');
    const style = paragraphStyle(before?.paragraphs[0]);
    const runs = paragraphs.flatMap((p, i) => [
      ...(i ? [{ text: '\n' }] : []),
      ...lineRunsFromText(p.runs, style, tintOf(line)),
    ]);
    return setLineField(draft, line.slide, 'runs', mergeRuns(runs));
  }
  if (behavior === 'nvl') {
    const lines = r.lines;
    if (!lines.length) throw new CommandError('Esta página não tem fala.');
    let changed = false;
    lines.forEach((l, i) => {
      const last = i === lines.length - 1;
      // parágrafos a mais (Enter no meio) entram na ÚLTIMA fala da página, como quebra de linha
      const mine = last ? paragraphs.slice(i) : paragraphs.slice(i, i + 1);
      const style = paragraphStyle(before?.paragraphs[i]);
      const prefix = l.name !== undefined ? `${l.name}: ` : undefined;
      const runs = mine.flatMap((p, k) => [
        ...(k ? [{ text: '\n' }] : []),
        ...lineRunsFromText(p.runs, style, tintOf(l), k === 0 ? prefix : undefined),
      ]);
      changed = setLineField(draft, l.slide, 'runs', mergeRuns(runs)) || changed;
    });
    return changed;
  }
  const line = r.line;
  if (!line) throw new CommandError('Este slide não tem fala (é um passo de encenação): use Nova Fala para escrever.');
  const style = paragraphStyle(before?.paragraphs[0]);
  const prefix = behavior === 'inline' && line.name !== undefined ? `${line.name}: ` : undefined;
  const runs = paragraphs.flatMap((p, k) => [
    ...(k ? [{ text: '\n' }] : []),
    ...lineRunsFromText(p.runs, style, tintOf(line), k === 0 ? prefix : undefined),
  ]);
  return setLineField(draft, line.slide, 'runs', mergeRuns(runs));
}

function mergeRuns(runs: readonly LineRun[]): LineRun[] {
  const out: LineRun[] = [];
  for (const r of runs) {
    if (!r.text) continue;
    const prev = out[out.length - 1];
    if (prev && sameEmphasis(prev, r)) prev.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

// --- plano de fundo (campo do SLIDE que herda — FORMATO §5.3.1) ---------------------

/** O slide de onde vem o fundo que `t` mostra (ele mesmo, se não herda ou tem `ownBackground`). */
function backgroundOwner(draft: DraftDoc, t: SlideId): SlideId {
  let cur = t;
  for (let n = 0; n < MAX_CLIMB; n++) {
    const inh = rawIn(draft, cur)?.inherits;
    if (!inh || inh.ownBackground) return cur;
    cur = inh.from;
  }
  return cur;
}

function backgroundSeen(draft: DraftDoc, t: SlideId): Fill | undefined {
  return snap(rawIn(draft, backgroundOwner(draft, t))?.background) as Fill | undefined;
}

const sameFill = (a: Fill | undefined, b: Fill | undefined): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * `t` passa a MOSTRAR `fill`: nada se já mostra; num vinculado, volta a herdar quando o de cima já é `fill`
 * (tira `ownBackground` e grava o marcador `none`), senão grava o fundo próprio (`ownBackground: true`).
 */
function ensureBackground(draft: DraftDoc, t: SlideId, fill: Fill): boolean {
  const s = draft.slides[t] as Draft<Slide> | undefined;
  if (!s || sameFill(backgroundSeen(draft, t), fill)) return false;
  const inh = snap(s.inherits) as SlideInheritance | undefined;
  if (!inh) {
    s.background = fill as Draft<Fill>;
    return true;
  }
  if (sameFill(backgroundSeen(draft, inh.from), fill)) {
    s.inherits = { from: inh.from } as Draft<SlideInheritance>;
    s.background = { type: 'none' } as Draft<Fill>;
    return true;
  }
  s.inherits = { from: inh.from, ownBackground: true } as Draft<SlideInheritance>;
  s.background = fill as Draft<Fill>;
  return true;
}

/**
 * **Plano de fundo** de um slide (Design › Formatar Plano de Fundo, Definir como Plano de Fundo) com o
 * ALCANCE — o fundo é campo do slide que HERDA (FORMATO §5.3.1: num vinculado o cru grava o marcador `none`,
 * a menos de `inherits.ownBackground`; gravar outro fundo sem ele seria "fundo gravado e ignorado", que o
 * validador recusa). Slide sem herança e sem dependentes: direto, como na F4.
 * - **Só nesta fala**: este slide (fundo próprio, se herda) + COMPENSAÇÃO nos dependentes diretos que herdavam
 *   o fundo dele (continuam vendo o de antes);
 * - **Daqui em diante**: este e o trecho contíguo da família de quem define o fundo; se ESTE define (a base),
 *   compensação nos dependentes que vêm ANTES na faixa;
 * - **Sequência toda** / **Todas as falas com o layout**: no slide que DEFINE o fundo (o 1º de cima sem fundo
 *   próprio), e no trecho os fundos próprios iguais ao de antes voltam a herdar (as cópias).
 * Devolve se algo mudou.
 */
export function writeBackground(draft: Draft<EditorDoc>, slide: SlideId, fill: Fill, opts: WriteOptions = {}): boolean {
  requireLoaded(draft, slide);
  const base = baseDoc(draft);
  const raw = rawIn(draft, slide) as Slide;
  if (!raw.inherits && !hasDependents(base, slide)) {
    if (sameFill(snap(raw.background) as Fill, fill)) return false;
    (draft.slides[slide] as Draft<Slide>).background = fill as Draft<Fill>;
    return true;
  }
  const scope = opts.scope ?? ambientScope;
  const owner = backgroundOwner(draft, slide);
  const family = new Set([owner, ...dependentsOf(base, owner)]);
  /** Os que herdam o fundo de `s` (sem fundo próprio) — quem uma mudança em `s` alcança. */
  const inheritsFrom = (s: SlideId, list: readonly SlideId[]): SlideId[] =>
    list.filter((t) => backgroundOwner(draft, t) === backgroundOwner(draft, s));
  if (scope === 'all' || scope === 'layout') {
    const old = backgroundSeen(draft, owner);
    let changed = ensureBackground(draft, owner, fill);
    for (const t of runAround(base, slide, family)) {
      if (t === owner) continue;
      const s = rawIn(draft, t);
      if (s?.inherits?.ownBackground && sameFill(snap(s.background) as Fill, old))
        changed = ensureBackground(draft, t, fill) || changed;
    }
    return changed;
  }
  const compensate =
    scope === 'here'
      ? inheritsFrom(slide, directDependentsOf(base, slide))
      : slide === owner
        ? (() => {
            const { pos } = stripOf(base.project);
            const here = pos.get(slide) ?? -1;
            return inheritsFrom(slide, dependentsOf(base, slide)).filter((t) => (pos.get(t) ?? Infinity) < here);
          })()
        : [];
  const before = new Map(compensate.map((t) => [t, backgroundSeen(draft, t)] as const));
  let changed = ensureBackground(draft, slide, fill);
  if (scope === 'forward') {
    // o trecho é o da família de quem define o fundo HERDADO: um fundo PRÓPRIO deste slide (de um "Daqui em diante"
    // de antes) não encolhe a família — as seguintes guardam a cópia dele e continuam no trecho (V08: Formatar Plano
    // de Fundo grava o tipo e depois a cor; a cor só chegava a este slide, as seguintes ficavam na cor do 1º clique)
    const from = raw.inherits?.ownBackground ? raw.inherits.from : null;
    const definer = from ? backgroundOwner(draft, from) : owner;
    const run = definer === owner ? family : new Set([definer, ...dependentsOf(base, definer)]);
    for (const t of byDepth(draft, runForward(base, slide, run))) changed = ensureBackground(draft, t, fill) || changed;
  }
  for (const t of byDepth(draft, compensate)) {
    const v = before.get(t);
    if (v) changed = ensureBackground(draft, t, v) || changed;
  }
  return changed;
}

// --- listas -------------------------------------------------------------------------

/** Quantos objetos de topo do resolvido vêm ANTES dos próprios (os herdados). */
function inheritedTopCount(r: ResolvedSlide, ownCount: number): number {
  const layoutTop = r.slide.objects.filter((o) => r.layoutObjects.has(o.id)).length;
  return Math.max(0, r.slide.objects.length - ownCount - layoutTop);
}

const GROUP_REFUSAL =
  'Este grupo vem de outro slide (herdado): para mexer nos objetos dele, escolha Aplicar a › Sequência toda (muda no slide-base) ou Desvincule esta fala.';

/** Grupo herdado: a lista dele no slide que define (só com "Sequência toda"). */
function foreignGroupList(draft: DraftDoc, slide: SlideId, parent: ObjectId, scope: EditScope): DraftList {
  const r = resolveDraft(draft, slide);
  const inh = r?.inherited.get(parent);
  if (!inh || (scope !== 'all' && scope !== 'layout')) throw new CommandError(GROUP_REFUSAL);
  return draftListOf(draft, inh.from, parent);
}

/**
 * Insere objetos (já com IDs novos — `ids.ts`) em `parent` (null = raiz do slide) na posição
 * `index` do slide VISTO (padrão: no fim = por cima de tudo). A lista é trocada INTEIRA (1 patch).
 * Num vinculado, a raiz é a lista PRÓPRIA (os herdados ficam embaixo, o layout em cima).
 */
export function insertObjects(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  at: { parent: ObjectId | null; index?: number },
  objects: readonly SceneObject[],
  opts: WriteOptions = {},
): void {
  if (!objects.length) return;
  if (!linkedInDraft(draft, slide)) {
    const { owner, key, list } = draftListOf(draft, slide, at.parent);
    const i = Math.max(0, Math.min(at.index ?? list.length, list.length));
    owner[key] = [...list.slice(0, i), ...objects, ...list.slice(i)];
    return;
  }
  if (at.parent !== null && !tryLocate(draft, slide, at.parent)) {
    const { owner, key, list } = foreignGroupList(draft, slide, at.parent, opts.scope ?? ambientScope);
    owner[key] = [...list, ...objects];
    return;
  }
  const { owner, key, list } = draftListOf(draft, slide, at.parent);
  let i = at.index ?? list.length;
  if (at.parent === null && at.index !== undefined) {
    const r = resolveDraft(draft, slide);
    if (r) i = at.index - inheritedTopCount(r, list.length);
  }
  i = Math.max(0, Math.min(i, list.length));
  owner[key] = [...list.slice(0, i), ...objects, ...list.slice(i)];
}

/**
 * Insere cada grupo de objetos logo DEPOIS (por cima) do objeto `after` no mesmo pai — o lugar das
 * cópias do Ctrl+D. Uma troca de lista por pai. Num vinculado, a cópia de um herdado vai para o
 * começo da lista própria (logo acima dos herdados) e a de um objeto do layout, para o fim.
 */
export function insertObjectsAfter(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  items: readonly { after: ObjectId; objects: readonly SceneObject[] }[],
): void {
  const byParent = new Map<ObjectId | null, Map<number, SceneObject[]>>();
  const bottom: SceneObject[] = [];
  const top: SceneObject[] = [];
  const linked = linkedInDraft(draft, slide);
  const r = linked ? resolveDraft(draft, slide) : null;
  for (const it of items) {
    const own = linked ? tryLocate(draft, slide, it.after) : locateDraft(draft, slide, it.after);
    if (!own) {
      (r?.layoutObjects.has(it.after) ? top : bottom).push(...it.objects);
      continue;
    }
    let m = byParent.get(own.place.parent);
    if (!m) byParent.set(own.place.parent, (m = new Map()));
    m.set(own.place.index, [...(m.get(own.place.index) ?? []), ...it.objects]);
  }
  if ((bottom.length || top.length) && !byParent.has(null)) byParent.set(null, new Map());
  for (const [parent, at] of byParent) {
    const { owner, key, list } = draftListOf(draft, slide, parent);
    const placed = list.flatMap((o, i) => [o, ...(at.get(i) ?? [])]);
    owner[key] = parent === null ? [...bottom, ...placed, ...top] : placed;
  }
}

/**
 * Nova ordem dos filhos de `parent` (null = raiz): os MESMOS IDs do slide VISTO em outra ordem (ordem
 * do array = ordem de desenho). Troca a lista inteira (1 patch). Devolve `true` se mudou. Num
 * vinculado só a ordem dos objetos PRÓPRIOS muda (herdados embaixo, layout em cima, na mesma ordem);
 * reordenar herdados é no slide que os define.
 */
export function reorderObjectsIn(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  parent: ObjectId | null,
  order: readonly ObjectId[],
  opts: WriteOptions = {},
): boolean {
  if (linkedInDraft(draft, slide) && (parent === null || !tryLocate(draft, slide, parent))) {
    if (parent !== null) {
      const { owner, key, list } = foreignGroupList(draft, slide, parent, opts.scope ?? ambientScope);
      return reorderList(owner, key, list, order);
    }
    const r = resolveDraft(draft, slide);
    const shown = (r?.slide.objects ?? []).map((o) => o.id);
    if (
      order.length !== shown.length ||
      new Set(order).size !== order.length ||
      order.some((x) => !shown.includes(x))
    ) {
      throw new CommandError('A nova ordem precisa ter exatamente os mesmos objetos.');
    }
    const { owner, key, list } = draftListOf(draft, slide, null);
    const ownIds = new Set(list.map((o) => o.id));
    const kindOf = (x: ObjectId): number => (ownIds.has(x) ? 1 : r?.layoutObjects.has(x) ? 2 : 0);
    const only = (ids: readonly ObjectId[], k: number): string => ids.filter((x) => kindOf(x) === k).join('\n');
    // W18 (avancado-02): a frase diz O QUE não muda de ordem — herdados (só numa fala vinculada) ou as vagas do
    // layout (também no slide-BASE com layout, que não é vinculado)
    const bad = new Set<'inherited' | 'layout'>();
    order.forEach((x, i) => {
      const prev = i === 0 ? null : (order[i - 1] as ObjectId);
      if (prev !== null && kindOf(prev) > kindOf(x))
        bad.add(kindOf(prev) === 2 || kindOf(x) === 2 ? 'layout' : 'inherited');
    });
    if (only(order, 0) !== only(shown, 0)) bad.add('inherited');
    if (only(order, 2) !== only(shown, 2)) bad.add('layout');
    if (bad.size) throw new CommandError(orderRefusalText(draft, slide, bad));
    return reorderList(
      owner,
      key,
      list,
      order.filter((x) => ownIds.has(x)),
    );
  }
  const { owner, key, list } = draftListOf(draft, slide, parent);
  return reorderList(owner, key, list, order);
}

/**
 * W18 (avancado-02): na RAIZ de um slide vinculado ou com layout (também o slide-BASE de uma cena, que não herda de
 * ninguém), os objetos do slide VISTO que NÃO mudam de ordem ali, com a origem: os herdados (embaixo, na ordem do
 * slide que os define) e os do layout (as vagas, sempre por cima). Vazio = todos mudam (slide comum, grupo próprio,
 * grupo herdado com "Sequência toda"). Para Trazer para a Frente / Avançar… reordenarem só entre os PRÓPRIOS.
 */
export function fixedOrderOf(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  parent: ObjectId | null,
): ReadonlyMap<ObjectId, 'inherited' | 'layout'> {
  const out = new Map<ObjectId, 'inherited' | 'layout'>();
  if (parent !== null || !linkedInDraft(draft, slide)) return out;
  const r = resolveDraft(draft, slide);
  if (!r) return out;
  const own = new Set(draftListOf(draft, slide, null).list.map((o) => o.id));
  for (const o of r.slide.objects) {
    if (own.has(o.id)) continue;
    out.set(o.id, r.layoutObjects.has(o.id) ? 'layout' : 'inherited');
  }
  return out;
}

/** A frase da recusa de reordenar objetos que não mudam de ordem neste slide (`fixedOrderOf`). */
export function orderRefusalText(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  kinds: ReadonlySet<'inherited' | 'layout'>,
): string {
  const linked = !!(draft.slides[slide] as Slide | undefined)?.inherits;
  if (kinds.has('inherited') && linked) {
    return 'Objetos herdados não mudam de ordem numa fala vinculada: reordene no slide-base ou Desvincule esta fala.';
  }
  const layout = resolveDraft(draft, slide)?.layout;
  const name = layout ? ` "${layout.name}"` : '';
  return `Os objetos do layout${name} ficam sempre por cima dos objetos do slide: para mudar a ordem deles, use Exibir › Slide Mestre.`;
}

/**
 * W18, correção final (avancado-02): a frase de quando Trazer para a Frente/Avançar (Enviar para Trás/Recuar) não muda
 * NADA porque o objeto PRÓPRIO já encosta no que não muda de ordem (`fixedOrderOf`): as vagas do layout por cima, os
 * herdados por baixo. Antes o clique ficava mudo (o único próprio de uma fala vinculada; o de cima no slide-base).
 */
export function orderEdgeText(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  kind: 'inherited' | 'layout',
  several: boolean,
): string {
  const already = several ? 'Já estão' : 'Já está';
  if (kind === 'inherited') {
    return `${already} atrás dos objetos desta fala: os objetos herdados do slide-base ficam sempre embaixo (para pôr um objeto atrás deles, reordene no slide-base ou Desvincule esta fala).`;
  }
  const layout = resolveDraft(draft, slide)?.layout;
  const name = layout ? ` "${layout.name}"` : '';
  return `${already} na frente dos objetos do slide: os objetos do layout${name} ficam sempre por cima (para mudar a ordem deles, use Exibir › Slide Mestre).`;
}

function reorderList(
  owner: Record<string, unknown>,
  key: 'objects' | 'children',
  list: SceneObject[],
  order: readonly ObjectId[],
): boolean {
  const byId = new Map(list.map((o) => [o.id, o] as const));
  if (order.length !== list.length || order.some((id) => !byId.has(id)) || new Set(order).size !== order.length) {
    throw new CommandError('A nova ordem precisa ter exatamente os mesmos objetos.');
  }
  if (order.every((id, i) => list[i]?.id === id)) return false;
  owner[key] = order.map((id) => byId.get(id) as SceneObject);
  return true;
}

/** Remove objetos de uma lista CRUA (o caminho da F4). */
function removeRaw(draft: DraftDoc, slide: SlideId, ids: ReadonlySet<ObjectId>): ObjectId[] {
  const found: { id: ObjectId; place: ObjectPlace; object: SceneObject }[] = [];
  for (const id of ids) {
    const hit = tryLocate(draft, slide, id);
    if (hit) found.push({ id, place: hit.place, object: hit.object });
  }
  const set = new Set(found.map((f) => f.id));
  // um objeto dentro de um grupo que também sai já vai junto com o grupo
  const roots = found.filter((f) => !f.place.ancestors.some((a) => set.has(a)));
  const removed: ObjectId[] = [];
  const collect = (o: Immutable<SceneObject> | SceneObject): void => {
    removed.push(o.id);
    if (o.kind === 'group') for (const c of o.children) collect(c);
  };
  for (const r of roots) collect(r.object);
  const parents = new Set(roots.map((r) => r.place.parent));
  for (const parent of parents) {
    const { owner, key, list } = draftListOf(draft, slide, parent);
    owner[key] = list.filter((o) => !set.has(o.id));
  }
  return removed;
}

/**
 * Tira de um slide as referências LOCAIS a objetos que deixaram de existir nele (efeitos e gatilhos da
 * timeline, itens de escolha, zona de toque, âncora da fala) e as sobrescritas deles. Com
 * `entries`, também as remoções (`removed`) — objeto que não existe mais na cadeia.
 */
function dropLocalRefs(draft: DraftDoc, sid: SlideId, gone: ReadonlySet<ObjectId>, entries: boolean): void {
  const s = draft.slides[sid] as Draft<Slide> | undefined;
  if (!s || !gone.size) return;
  if (s.overrides) {
    const all = s.overrides as Record<ObjectId, unknown>;
    for (const id of Object.keys(all)) if (gone.has(id)) delete all[id];
    if (!Object.keys(all).length) delete s.overrides;
  }
  if (entries && s.removed?.some((x) => gone.has(x))) {
    const kept = s.removed.filter((x) => !gone.has(x));
    if (kept.length) s.removed = kept;
    else delete s.removed;
  }
  if (s.line?.anchor !== undefined && gone.has(s.line.anchor)) delete s.line.anchor;
  const tl = s.timeline;
  if (tl) {
    interface LooseGroup {
      effects: { target: { object: string }; behaviors: { target?: { object: string } }[] }[];
    }
    const cleanGroups = (groups: LooseGroup[]): LooseGroup[] => {
      const out: LooseGroup[] = [];
      for (const g of groups) {
        const effects = g.effects.filter((e) => !gone.has(e.target.object));
        if (effects.length !== g.effects.length) g.effects = effects;
        for (const e of g.effects) {
          const behaviors = e.behaviors.filter((b) => !b.target || !gone.has(b.target.object));
          if (behaviors.length !== e.behaviors.length) e.behaviors = behaviors;
        }
        if (g.effects.length) out.push(g);
      }
      return out;
    };
    const main = cleanGroups(tl.main as unknown as LooseGroup[]);
    if (main.length !== tl.main.length) tl.main = main as unknown as typeof tl.main;
    if (tl.interactive) {
      const seqs = tl.interactive.filter((q) => !gone.has(q.trigger));
      for (const q of seqs) {
        const groups = cleanGroups(q.groups as unknown as LooseGroup[]);
        if (groups.length !== q.groups.length) q.groups = groups as unknown as typeof q.groups;
      }
      if (seqs.length !== tl.interactive.length) tl.interactive = seqs;
      if (!tl.interactive.length) delete tl.interactive;
    }
    if (tl.build) {
      for (const k of Object.keys(tl.build)) if (gone.has(k)) delete tl.build[k];
      if (!Object.keys(tl.build).length) delete tl.build;
    }
    if (!tl.main.length && !tl.interactive && !tl.build) delete s.timeline;
  }
  if (s.choices) {
    const items = s.choices.items.filter((i) => !gone.has(i));
    if (!items.length) delete s.choices;
    else if (items.length !== s.choices.items.length) s.choices.items = items;
  }
  const zone = s.touch?.startZone;
  if (s.touch && zone !== undefined) {
    if (typeof zone === 'string') {
      if (gone.has(zone)) delete s.touch.startZone;
    } else if (Array.isArray(zone)) {
      const kept = zone.filter((z) => !gone.has(z));
      if (!kept.length) delete s.touch.startZone;
      else if (kept.length !== zone.length) s.touch.startZone = kept;
    }
    if (s.touch.startZone === undefined) delete s.touch;
  }
}

function subtreeOf(o: SceneObject): ObjectId[] {
  const out: ObjectId[] = [];
  const walk = (x: SceneObject): void => {
    out.push(x.id);
    if (x.kind === 'group') for (const c of x.children) walk(c);
  };
  walk(o);
  return out;
}

/**
 * `removed` de `id` em `t`: as remoções e sobrescritas dos objetos ABAIXO dele (`subtree`, filhos de um
 * grupo) saem junto — o grupo removido leva os filhos e elas ficariam órfãs.
 */
function addRemoved(draft: DraftDoc, t: SlideId, id: ObjectId, subtree: readonly ObjectId[] = []): boolean {
  const s = draft.slides[t] as Draft<Slide>;
  const below = new Set(subtree.filter((x) => x !== id));
  const list = (s.removed ?? []).filter((x) => !below.has(x));
  if (below.size) dropLocalRefs(draft, t, below, false);
  if (list.includes(id) && list.length === (s.removed ?? []).length) return false;
  s.removed = list.includes(id) ? list : [...list, id];
  return true;
}

/** O objeto ainda está em `t` (nenhuma remoção na cadeia de `t` até quem define)? */
function presentAt(draft: DraftDoc, t: SlideId, origin: Origin): boolean {
  return valueSeen(draft, t, origin, 'x') !== ABSENT;
}

/**
 * Remove objetos (e os filhos) do slide VISTO, trocando cada lista afetada por INTEIRO; devolve os
 * IDs removidos (com os filhos). IDs que não estão no slide são ignorados. Num vinculado: objeto
 * PRÓPRIO sai da lista (e as sobrescritas/referências dele nos dependentes saem junto); HERDADO ou do
 * LAYOUT conforme o alcance — "Só nesta fala" = `removed` aqui (com dependentes: oculto só aqui, eles
 * continuam com o objeto); "Daqui em diante" = `removed` no trecho contíguo; "Sequência toda" = sai do
 * slide que define (layout: da raiz da cena), limpando sobrescritas, remoções e referências locais de
 * TODOS os descendentes no MESMO comando.
 */
export function removeObjectsIn(
  draft: Draft<EditorDoc>,
  slide: SlideId,
  ids: ReadonlySet<ObjectId>,
  opts: WriteOptions = {},
): ObjectId[] {
  if (layoutOfSlide(slide) !== null) return removeRaw(draft, slide, ids);
  requireLoaded(draft, slide);
  if (!needsLink(draft, slide)) return removeRaw(draft, slide, ids);
  const base = baseDoc(draft);
  const scope = opts.scope ?? ambientScope;
  const r = linkedInDraft(draft, slide) ? resolveDraft(draft, slide) : null;
  const own = new Set<ObjectId>();
  const foreign: ObjectId[] = [];
  for (const id of ids) {
    if (tryLocate(draft, slide, id)) own.add(id);
    else if (r && findDeep(r.slide.objects, id)) foreign.push(id);
  }
  const removed = own.size ? removeRaw(draft, slide, own) : [];
  if (removed.length) {
    const gone = new Set(removed);
    for (const t of dependentsOf(base, slide)) dropLocalRefs(draft, t, gone, true);
  }
  for (const id of foreign) {
    if (!r || removed.includes(id)) continue;
    const chain = findWithAncestors(r.slide.objects, id) ?? [];
    const object = chain.at(-1) as SceneObject;
    if (chain.slice(0, -1).some((g) => foreign.includes(g.id))) continue; // sai junto com o grupo
    const subtree = subtreeOf(object);
    const gone = new Set(subtree);
    const inh = r.inherited.get(id);
    let origin: Origin;
    let family: Set<SlideId>;
    let root: SlideId;
    if (inh) {
      origin = stageOrigin(
        inh.from,
        id,
        chain.slice(0, -1).map((g) => g.id),
      );
      family = new Set([inh.from, ...dependentsOf(base, inh.from)]);
      root = inh.from;
    } else if (r.layout && r.layoutObjects.has(id)) {
      const slot = slotOf(r, id);
      if (slot?.role === 'dialogue') {
        throw new CommandError(
          'Esta é a vaga da fala do layout: para esconder só nesta fala use Ocultar; o layout se muda no Slide Mestre.',
        );
      }
      if (scope === 'layout') throw new CommandError('Objetos do layout saem do layout no Slide Mestre.');
      origin = { kind: 'layout', layout: r.layout.id, id, hide: new Set([id]) };
      root = layoutRoot(draft, slide, r.layout.id);
      family = layoutFamily(draft, base, root, r.layout.id);
    } else continue;
    // os filhos como estão no objeto CRU (quem define / o layout): um filho já removido aqui não aparece
    // no resolvido, mas a remoção dele ficaria órfã quando o grupo sai
    const definedAt = inh ? inh.from : layoutSlideId((r.layout as LayoutDef).id);
    const rawObj = tryLocate(draft, definedAt, id)?.object;
    for (const x of rawObj ? subtreeOf(rawObj) : []) if (!subtree.includes(x)) subtree.push(x);
    if (scope === 'here') {
      const deps = directDependentsOf(base, slide).filter((t) => family.has(t) && presentAt(draft, t, origin));
      if (deps.length) {
        // tirar daqui tiraria dos que herdam desta fala: fica OCULTO só aqui
        const before = new Map(deps.map((t) => [t, valueSeen(draft, t, origin, 'hidden')] as const));
        ensureSees(draft, slide, origin, 'hidden', true);
        for (const t of byDepth(draft, deps)) ensureSees(draft, t, origin, 'hidden', before.get(t));
      } else {
        addRemoved(draft, slide, id, subtree);
        dropLocalRefs(draft, slide, gone, false);
      }
    } else if (scope === 'forward') {
      // o slide que DEFINE o objeto não o remove (é dele); a raiz de uma cena do layout, sim
      const definer = origin.kind === 'stage' ? root : null;
      for (const t of byDepth(draft, runForward(base, slide, family))) {
        if (t !== definer && presentAt(draft, t, origin)) addRemoved(draft, t, id, subtree);
      }
      for (const t of family) if (t !== definer && !presentAt(draft, t, origin)) dropLocalRefs(draft, t, gone, false);
    } else if (origin.kind === 'stage') {
      removeRaw(draft, root, new Set([id]));
      for (const t of family) if (t !== root) dropLocalRefs(draft, t, gone, true);
    } else {
      // objeto do layout, "Sequência toda": sai da cena inteira (remoção na raiz)
      addRemoved(draft, root, id, subtree);
      for (const t of family) dropLocalRefs(draft, t, gone, false);
    }
    removed.push(...subtree);
  }
  return removed;
}

// ---------------------------------------------------------------------------
// O objeto pela CADEIA CRUA (o caminho rápido da frase do alcance — `src/link/reach.ts`)
// ---------------------------------------------------------------------------

type ObjectList = readonly SceneObject[] | undefined;

/** O objeto no caminho de índices `objects[i].children[j]…` (e quantos passos do caminho ele usou). */
function objectAtPath(
  objects: ObjectList,
  path: readonly (string | number)[],
): { o: SceneObject; used: number } | null {
  if (typeof path[0] !== 'number') return null;
  let o: SceneObject | undefined = objects?.[path[0]];
  let k = 1;
  while (o && path[k] === 'children' && typeof path[k + 1] === 'number') {
    o = o.kind === 'group' ? o.children[path[k + 1] as number] : undefined;
    k += 2;
  }
  return o ? { o, used: k } : null;
}

/**
 * Objetos que um patch de slide toca (`null` = outra mudança — fundo, fala, lista de objetos que
 * cresce, encolhe ou muda de ordem…: o caminho rápido não vale para a entrada).
 */
export function objectsTouchedBy(before: EditorDoc, after: EditorDoc, p: ImmerPatch): ObjectId[] | null {
  const sid = p.path[1] as SlideId;
  const a = before.slides[sid];
  const b = after.slides[sid];
  if (!a || !b) return null;
  const rest = p.path.slice(3);
  switch (p.path[2]) {
    case 'objects': {
      // só a troca de chaves de UM objeto que existe antes e depois, no mesmo lugar
      const x = objectAtPath(a.objects, rest);
      const y = objectAtPath(b.objects, rest);
      if (!x || !y || x.o.id !== y.o.id || x.used !== y.used) return null;
      const key = rest[x.used];
      if (key === undefined ? p.op !== 'replace' : key === 'children' || key === 'id' || key === 'kind') return null;
      return [x.o.id];
    }
    case 'overrides':
      if (typeof rest[0] === 'string') return [rest[0]];
      return [...new Set([...Object.keys(a.overrides ?? {}), ...Object.keys(b.overrides ?? {})])];
    case 'removed':
      return [...new Set([...(a.removed ?? []), ...(b.removed ?? [])])];
    default:
      return null;
  }
}

/** O objeto `id` (procurado também dentro dos grupos) e os grupos acima dele. */
function findWithGroups(
  objects: readonly SceneObject[],
  id: ObjectId,
): { o: SceneObject; groups: SceneObject[] } | null {
  for (const o of objects) {
    if (o.id === id) return { o, groups: [] };
    if (o.kind === 'group') {
      const hit = findWithGroups(o.children, id);
      if (hit) return { o: hit.o, groups: [o, ...hit.groups] };
    }
  }
  return null;
}

const hasRaster = (o: SceneObject): boolean => !!(o as { raster?: unknown }).raster;
const GONE = '∅';

/**
 * O objeto `t` como o slide `d` o mostra, pela cadeia CRUA: o objeto de quem DEFINE; nada se uma
 * remoção da cadeia tira ele (ou um grupo acima); com as sobrescritas da cadeia (a mais perto vence; só
 * as chaves que valem para o tipo — o `applyOverride` do formato). `null` = o resolvedor faz mais que
 * isso aqui (objeto do layout, `raster`, cadeia incompleta): compare o resolvido.
 */
export function chainObjectKey(doc: EditorDoc, d: SlideId, t: ObjectId): string | null {
  const levels: Slide[] = [];
  let def: { o: SceneObject; groups: SceneObject[] } | null = null;
  let cur: SlideId | undefined = d;
  for (let n = 0; cur !== undefined && n <= INHERITANCE_MAX_DEPTH + 1; n++) {
    const s: Slide | undefined = doc.slides[cur];
    if (!s) return null;
    def = findWithGroups(s.objects, t);
    if (def) break;
    levels.push(s);
    cur = s.inherits?.from;
  }
  if (!def || hasRaster(def.o) || def.groups.some(hasRaster)) return null;
  const hide = new Set<ObjectId>([t, ...def.groups.map((g) => g.id)]);
  const merged: Record<string, unknown> = {};
  for (const s of levels) {
    if (s.removed?.some((x) => hide.has(x))) return GONE;
    const ov = s.overrides?.[t] as Record<string, unknown> | undefined;
    if (ov) for (const [k, v] of Object.entries(ov)) if (!(k in merged)) merged[k] = v;
  }
  const copy = { ...def.o } as Record<string, unknown>;
  for (const key of FORMAT_OVERRIDABLE_KEYS) {
    const v = merged[key];
    if (v === undefined || !overrideApplies(def.o.kind, key)) continue;
    if (v === null) delete copy[key];
    else copy[key] = v;
  }
  return JSON.stringify(copy);
}
