/**
 * Resolvedor do SLIDE VINCULADO e da camada de visual novel (F5 — FORMATO §5.3). PURO e
 * determinístico: o palco de um slide depende só da cadeia de herança (`Slide.inherits`), do
 * layout (`Project.layouts`) e dos personagens (`Project.characters`) — nunca do caminho do
 * jogador. Save, "voltar fala", saltos para o meio de uma sequência, a pré-carga e a prévia do
 * editor dão o mesmo palco. O estado do MUNDO (ações `show`/`hide`/`setText`…) continua sendo
 * aplicado depois, por quem monta o slide (render/runtime), como em qualquer slide.
 *
 * Quem consome slides (render, runtime, verificador, editor ao desenhar, fidelidade) usa
 * `ResolvedSlide.slide`: um slide `novelo/1` comum, SEM nenhum campo da F5 (herança, layout e fala
 * já aplicados). Um slide sem campos da F5 resolve para O MESMO objeto (referência igual): os jogos
 * importados não pagam nada.
 *
 * Regras normativas (a tabela completa está em FORMATO §5.3):
 * 1. Cadeia: `inherits.from` por ID; sem ciclos; no máximo `INHERITANCE_MAX_DEPTH` saltos.
 * 2. Palco = palco resolvido da base − `removed` (com os descendentes) + `overrides` (por chave,
 *    valor inteiro) + os objetos PRÓPRIOS por cima. Objetos herdados COMPARTILHAM o ID da base: o
 *    Morph casa pela regra 0 e o mundo (`world.objects[id]`) vale em toda a cadeia. Um objeto
 *    herdado mantém tudo o que é dele — ações, links de trecho, `ui`, `identity`, `visibleWhen`
 *    (num slide de fala, só `ui` recebe toque: o cenário herdado não "rouba" o avanço).
 * 3. Fundo herda (salvo `ownBackground`); layout herda (salvo `layout` próprio; `null` = nenhum).
 *    `timeline`, `transition`, `advance`, `bgm`, `onEnter`/`onExit`, `input`, `module`/
 *    `challenge`, `choices`, `touch` e `line` são do próprio slide (a timeline pode animar objetos
 *    herdados pelo ID deles).
 * 4. Layout: os objetos do layout vão POR CIMA do palco, com os mesmos IDs em todo slide que o usa;
 *    `overrides`/`removed` também valem para eles (e passam para quem herda). As vagas recebem a
 *    fala: texto (`dialogue`), nome (`speaker`), retrato (`portrait`), tinta da cor do falante
 *    (`tint`), indicador de avanço (`advance`: some onde tocar não avança — `tapAdvances`, com as
 *    regras do toque do projeto em `ResolveContext.player`); sem fala, as vagas somem. Comportamentos: `adv`,
 *    `nvl`/`chat` (falas da página acumuladas pela CADEIA), `balloon` (posição pelo `anchor`),
 *    `inline` ("Nome: fala"). Máquina de escrever do layout = efeito por letra sintetizado.
 */
import {
  BALLOON_GAP_PT,
  CHAT_GAP_PT,
  INHERITANCE_MAX_DEPTH,
  LINE_FALLBACK_STYLE,
  OVERRIDABLE_KEYS,
  TYPEWRITER_FADE_MS,
} from './constants.ts';
import { FormatError } from './errors.ts';
import { fnv1a64 } from './hash.ts';
import { layoutObjectId } from './ids.ts';
import { iterationUnits } from './rules.ts';
import { worldBounds } from './transform.ts';
import type { AssetId, CharacterId, Color, Insets, LayoutId, ObjectId, Rect, SlideId } from './types/common.ts';
import type { SceneObject } from './types/objects.ts';
import type { Fill, ImageRef } from './types/paint.ts';
import type {
  AssetEntry,
  Character,
  LayoutBehavior,
  LayoutDef,
  LayoutEffect,
  LayoutSlot,
  PlayerSettings,
} from './types/project.ts';
import type { DialogueLine, LineFit, LineRun, ObjectOverride, Slide } from './types/slide.ts';
import type { Paragraph, Run, RunStyle, TextBody } from './types/text.ts';
import type { Behavior, Effect, EffectTarget, Timeline } from './types/timeline.ts';
import { forEachObject, remapIdsWhere } from './walk.ts';

// ---------------------------------------------------------------------------
// Tipos públicos
// ---------------------------------------------------------------------------

/** Slide CRU pelo ID (`undefined` = inexistente ou ainda não carregado). */
export type SlideLookup = (id: SlideId) => Slide | undefined;

/**
 * As configurações do player que decidem se o TOQUE avança (`PlayerSettings`): `dialogueTapAdvance` desligado tira o
 * `tapAnywhere` de todas as falas; `kiosk` faz o clique genérico (`Advance.onClick`) não avançar. Ausente = ligado e
 * fora do quiosque (o que o slide diz).
 */
export type TapSettings = Partial<Pick<PlayerSettings, 'dialogueTapAdvance' | 'kiosk'>>;

/** O que o resolvedor lê do projeto (um `Project` serve). */
export interface ResolveContext {
  stage: { w: number; h: number };
  characters: readonly Character[];
  layouts?: readonly LayoutDef[] | undefined;
  /**
   * W18 (celular-06, correção final): as regras do toque do PROJETO. Só a vaga `advance` (o ▶) lê — ela some onde
   * tocar não avança, pela regra EFETIVA (`tapAdvances(slide, player)`, a mesma do runtime e do verificador). Quem
   * joga (runtime, verificador, build) passa o `Project` e ela vem junto; sem ela vale só o que o slide diz (o palco
   * do editor e o `unlinkSlide`, que congela o que é do slide — nunca uma configuração do jogo).
   */
  player?: TapSettings | undefined;
  /**
   * Depois da F8 (PE29): as dimensões (e o foco) das imagens, para o encaixe `contain`/`cover` da vaga `portrait`
   * (`LayoutSlot.fit`). O `Project` serve (o runtime passa o projeto inteiro). Ausente, ou sem `w`/`h` da imagem =
   * a vaga estica a imagem, como antes.
   */
  assets?: Readonly<Record<AssetId, Pick<AssetEntry, 'w' | 'h' | 'focus'>>> | undefined;
}

/** Problema na cadeia de herança que impede resolver. */
export type InheritanceProblem = 'missing' | 'cycle' | 'depth';

/**
 * A cadeia não pôde ser resolvida: base inexistente (ou não carregada — o runtime pré-carrega a
 * cadeia com `inheritanceChain` antes), ciclo ou profundidade acima de `INHERITANCE_MAX_DEPTH`.
 * Um projeto que passou na integridade nunca dá `cycle`/`depth`.
 */
export class InheritanceError extends FormatError {
  readonly problem: InheritanceProblem;
  /** O slide que falta (`missing`) ou onde o problema apareceu. */
  readonly slide: SlideId;
  readonly chain: readonly SlideId[];
  constructor(problem: InheritanceProblem, slide: SlideId, chain: readonly SlideId[]) {
    const what =
      problem === 'missing'
        ? `slide-base inexistente ou não carregado: ${slide}`
        : problem === 'cycle'
          ? `herança em ciclo: ${[...chain, slide].join(' → ')}`
          : `cadeia de herança com mais de ${INHERITANCE_MAX_DEPTH} saltos (a partir de ${chain[0] ?? slide})`;
    super(what);
    this.problem = problem;
    this.slide = slide;
    this.chain = chain;
  }
}

/** Fala resolvida (para o palco e para o histórico/backlog do player). */
export interface ResolvedLine {
  /** Slide em que a fala está. */
  slide: SlideId;
  speaker?: CharacterId;
  /** O personagem encontrado (ausente = narração ou personagem que não existe mais). */
  character?: Character;
  /** Nome mostrado: `line.name` ou o nome do personagem. */
  name?: string;
  /** Cor do falante (`Character.color`). */
  color?: Color;
  side: 'left' | 'right';
  expression?: string;
  /**
   * Retrato: `DialogueLine.portrait` quando é um asset (F8); ausente quando ele é `null` (placa sem retrato); senão
   * `characterImage` pela expressão.
   */
  portrait?: AssetId;
  runs: readonly LineRun[];
  /** Texto puro (trechos juntos). */
  text: string;
  /** NVL/chat: começa página nova. */
  clear: boolean;
  /** Ajuste gravado da fala na vaga (`DialogueLine.fit`). */
  fit?: LineFit;
}

/** Objeto do slide resolvido que veio de outro slide (a "corrente" do Painel de Seleção). */
export interface InheritedObject {
  /** Slide em que o objeto é DEFINIDO (a base, ou uma base acima). */
  from: SlideId;
  /** Chaves sobrescritas por ESTE slide (vazio = igual ao que vem da base). */
  overridden: readonly string[];
}

export type ResolveIssueCode =
  | 'layout.missing'
  | 'override.orphan'
  | 'override.notApplicable'
  | 'removed.orphan'
  | 'speaker.missing'
  | 'anchor.missing'
  | 'line.noPlace'
  /** A vaga do LAYOUT não tem texto modelo (a integridade avisa uma vez, no layout). */
  | 'slot.noText'
  /** O modelo da vaga existe no layout, mas uma sobrescrita da cadeia tirou o texto dele. */
  | 'slot.textRemoved';

/** Problema não fatal da resolução (o resolvedor contorna; a integridade transforma em aviso). */
export interface ResolveIssue {
  code: ResolveIssueCode;
  message: string;
  object?: ObjectId;
}

export interface ResolvedSlide {
  /**
   * O slide pronto para render/runtime/verificador: `novelo/1` comum, sem campos da F5. Sem
   * herança, layout e fala, é o MESMO objeto cru.
   */
  slide: Slide;
  /** Cadeia: `[id, base, base da base, …]`. */
  chain: readonly SlideId[];
  /** Layout aplicado (pela cadeia), ou `null`. */
  layout: LayoutDef | null;
  behavior: LayoutBehavior | null;
  /** A fala DESTE slide (`null` = sem fala). */
  line: ResolvedLine | null;
  /** Falas visíveis no palco, da mais antiga para a atual (NVL/chat acumulam; ADV = `[line]`). */
  lines: readonly ResolvedLine[];
  /** Objetos herdados (palco), por ID — inclusive filhos de grupos herdados. */
  inherited: ReadonlyMap<ObjectId, InheritedObject>;
  /** IDs dos objetos que vieram do layout (inclusive as mensagens do chat). */
  layoutObjects: ReadonlySet<ObjectId>;
  issues: readonly ResolveIssue[];
}

/** Resolvedor com cache. */
export interface SlideResolver {
  /**
   * Slide resolvido. Cache por VERSÃO: uma entrada vale enquanto os slides crus da cadeia (por
   * REFERÊNCIA, via `lookup`) e o contexto (`stage`, `characters`, `layouts`, por referência; as regras
   * do toque de `player`, por valor) forem os mesmos — documentos imutáveis (editor com Immer, pedaços
   * do player) invalidam sozinhos.
   * Quem MUTA um slide no lugar chama `clear()`. Um slide SEM campos da F5 que ninguém herda não
   * ocupa o cache (resultado guardado por referência fraca ao cru: nada fica preso na memória).
   * O limite de saltos e os ciclos são conferidos também no acerto de cache: o resultado nunca
   * depende da ordem em que os slides foram resolvidos.
   */
  resolve(ctx: ResolveContext, id: SlideId): ResolvedSlide;
  /**
   * Esquece as entradas destes slides (o player chama ao despejar um pedaço: os quadros guardam o
   * slide cru). Quem herda deles é recalculado na próxima vez.
   */
  forget(ids: Iterable<SlideId>): void;
  clear(): void;
  /** Entradas no cache (diagnóstico/testes). */
  readonly size: number;
}

// ---------------------------------------------------------------------------
// Utilitários públicos
// ---------------------------------------------------------------------------

/** O slide tem algum campo da F5 (herança, fala, sobrescritas, remoções, layout)? */
export function hasF5Fields(slide: Slide): boolean {
  return (
    slide.inherits !== undefined ||
    slide.line !== undefined ||
    slide.overrides !== undefined ||
    slide.removed !== undefined ||
    slide.layout !== undefined
  );
}

/** Slide VINCULADO (herda de outro). */
export function isLinkedSlide(slide: Slide): boolean {
  return slide.inherits !== undefined;
}

/** A chave de sobrescrita vale para este tipo de objeto? (O resolvedor ignora as outras.) */
export function overrideApplies(kind: SceneObject['kind'], key: string): boolean {
  switch (key) {
    case 'x':
    case 'y':
    case 'w':
    case 'h':
    case 'rot':
    case 'flipH':
    case 'flipV':
    case 'hidden':
      return true;
    case 'text':
      return kind === 'shape';
    case 'image':
      return kind === 'image';
    case 'fill':
    case 'line':
      return kind === 'shape' || kind === 'image' || kind === 'media';
    default:
      return false;
  }
}

/**
 * Imagem do personagem para uma chave de arco/expressão (`DialogueLine.expression`): a chave
 * exata; senão a do ARCO (o prefixo antes da última `/`, repetidamente: `a/b/c` → `a/b` → `a`);
 * senão o `icon`.
 */
export function characterImage(c: Character | undefined, key?: string): AssetId | undefined {
  if (!c) return undefined;
  let k = key;
  while (k) {
    const a = c.sprites?.[k];
    if (a) return a;
    const i = k.lastIndexOf('/');
    if (i <= 0) break;
    k = k.slice(0, i);
  }
  return c.icon;
}

/** Texto puro de uma fala. */
export function lineText(line: Pick<DialogueLine, 'runs'>): string {
  return line.runs.map((r) => r.text).join('');
}

/** Cadeia de herança a partir de `id`: `ids[0] = id`. Para no 1º problema (sem lançar). */
export interface InheritanceChain {
  ids: SlideId[];
  /** Slide da cadeia que o `lookup` não tem (o runtime busca e tenta de novo). */
  missing?: SlideId;
  cycle?: boolean;
  tooDeep?: boolean;
}

export function inheritanceChain(id: SlideId, lookup: SlideLookup): InheritanceChain {
  const ids: SlideId[] = [];
  const seen = new Set<SlideId>();
  let cur: SlideId | undefined = id;
  while (cur !== undefined) {
    if (seen.has(cur)) return { ids, cycle: true };
    if (ids.length > INHERITANCE_MAX_DEPTH) return { ids, tooDeep: true };
    const s = lookup(cur);
    if (!s) return { ids, missing: cur };
    seen.add(cur);
    ids.push(cur);
    cur = s.inherits?.from;
  }
  return { ids };
}

/** Dependentes DIRETOS de cada base (na ordem em que os slides vêm). */
export function buildDependentsIndex(slides: Iterable<Slide>): Map<SlideId, SlideId[]> {
  const out = new Map<SlideId, SlideId[]>();
  for (const s of slides) {
    const from = s.inherits?.from;
    if (from === undefined) continue;
    const list = out.get(from);
    if (list) list.push(s.id);
    else out.set(from, [s.id]);
  }
  return out;
}

/**
 * TODOS os slides que herdam de `id`, direta ou indiretamente (fecho do `buildDependentsIndex`), em
 * largura: os diretos primeiro, na ordem do índice. Sem repetição (e sem laço, mesmo num documento
 * com ciclo). É o que `unlinkSlide` precisa em `dependents`.
 */
export function collectDescendants(index: ReadonlyMap<SlideId, readonly SlideId[]>, id: SlideId): SlideId[] {
  const out: SlideId[] = [];
  const seen = new Set<SlideId>([id]);
  for (let i = -1; i < out.length; i++) {
    for (const d of index.get(i < 0 ? id : (out[i] as SlideId)) ?? []) {
      if (seen.has(d)) continue;
      seen.add(d);
      out.push(d);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Moldura interna (o palco de um slide, antes do layout)
// ---------------------------------------------------------------------------

interface Frame {
  readonly raw: Slide;
  /** Slides crus da cadeia, na ordem (validação do cache por referência). */
  readonly rawChain: readonly Slide[];
  readonly chain: readonly SlideId[];
  readonly parent: Frame | null;
  /** Palco resolvido (sem os objetos do layout). */
  readonly stage: readonly SceneObject[];
  readonly background: Fill;
  readonly layoutId: LayoutId | null;
  /** Sobrescritas/remoções acumuladas na cadeia para objetos do LAYOUT. */
  readonly layoutOverrides: ReadonlyMap<ObjectId, ObjectOverride>;
  readonly layoutRemoved: ReadonlySet<ObjectId>;
  /** Falas acumuladas da página (NVL/chat) ou `[fala]`. */
  readonly acc: readonly ResolvedLine[];
  readonly line: ResolvedLine | null;
  readonly issues: ResolveIssue[];
  /** Slide em que cada objeto do palco é definido (preguiçoso). */
  defined(): ReadonlyMap<ObjectId, SlideId>;
  result?: ResolvedSlide;
}

const EMPTY_MAP: ReadonlyMap<string, never> = new Map<string, never>();
const EMPTY_SET: ReadonlySet<string> = new Set<string>();
const ACCUMULATING: ReadonlySet<LayoutBehavior> = new Set(['nvl', 'chat']);

function behaviorOf(layout: LayoutDef | null): LayoutBehavior | null {
  return layout ? (layout.behavior ?? 'adv') : null;
}

function findLayout(ctx: ResolveContext, id: LayoutId | null): LayoutDef | null {
  if (id === null) return null;
  return ctx.layouts?.find((l) => l.id === id) ?? null;
}

function resolveLine(ctx: ResolveContext, slide: SlideId, line: DialogueLine): ResolvedLine {
  const character = line.speaker !== undefined ? ctx.characters.find((c) => c.id === line.speaker) : undefined;
  const name = line.name ?? character?.name;
  // F8: `line.portrait` — `null` = placa sem retrato; um asset = este retrato (vence a expressão e o ícone)
  const portrait = line.portrait === null ? undefined : (line.portrait ?? characterImage(character, line.expression));
  const out: ResolvedLine = {
    slide,
    side: line.side ?? character?.side ?? 'left',
    runs: line.runs,
    text: lineText(line),
    clear: line.clear === true,
  };
  if (line.speaker !== undefined) out.speaker = line.speaker;
  if (character) out.character = character;
  if (name !== undefined) out.name = name;
  if (character?.color !== undefined) out.color = character.color;
  if (line.expression !== undefined) out.expression = line.expression;
  if (portrait !== undefined) out.portrait = portrait;
  if (line.fit !== undefined) out.fit = line.fit;
  return out;
}

/**
 * Cópia com o `raster` marcado `stale` (a imagem pronta não mostra mais o vetor: o render volta a
 * desenhar o vetor), ou o mesmo objeto se não houver raster válido.
 */
function staled(o: SceneObject): SceneObject {
  if ((o.kind === 'shape' || o.kind === 'group') && o.raster && !o.raster.stale)
    return { ...o, raster: { ...o.raster, stale: true } } as SceneObject;
  return o;
}

/** Chaves que mudam a APARÊNCIA desenhada (o raster deixa de valer). */
const APPEARANCE_KEYS = ['text', 'fill', 'line', 'image'] as const;

/** Aplica uma sobrescrita (cópia rasa; só as chaves que valem para o tipo). */
function applyOverride(o: SceneObject, ov: ObjectOverride): SceneObject {
  const copy = { ...o } as Record<string, unknown>;
  for (const key of OVERRIDABLE_KEYS) {
    const v = ov[key];
    if (v === undefined || !overrideApplies(o.kind, key)) continue;
    if (v === null) delete copy[key];
    else copy[key] = v;
  }
  // o raster substitui geometria + pintura + texto: muda a aparência (ou o tamanho de um raster
  // com caixa própria, que não escala) → `stale`
  const raster = o.kind === 'shape' || o.kind === 'group' ? o.raster : undefined;
  if (raster && !raster.stale) {
    const looks = APPEARANCE_KEYS.some((k) => ov[k] !== undefined && overrideApplies(o.kind, k));
    const resized = raster.box !== undefined && (ov.w !== undefined || ov.h !== undefined);
    if (looks || resized) copy['raster'] = { ...raster, stale: true };
  }
  return copy as unknown as SceneObject;
}

interface Patch {
  override(id: ObjectId): ObjectOverride | undefined;
  removed(id: ObjectId): boolean;
  /** Chaves usadas (para achar órfãs). */
  used: Set<ObjectId>;
}

/** Palco com remoções e sobrescritas; devolve a MESMA lista quando nada muda (compartilhamento). */
function patchObjects(objects: readonly SceneObject[], patch: Patch): readonly SceneObject[] {
  let out: SceneObject[] | null = null;
  objects.forEach((o, i) => {
    let next: SceneObject | null = o;
    if (patch.removed(o.id)) {
      patch.used.add(o.id);
      next = null;
    } else {
      if (o.kind === 'group') {
        const kids = patchObjects(o.children, patch);
        // um filho mudou (ou saiu): o raster do grupo inteiro deixa de valer
        if (kids !== o.children) next = staled({ ...o, children: kids as SceneObject[] });
      }
      const ov = patch.override(o.id);
      if (ov) {
        patch.used.add(o.id);
        next = applyOverride(next, ov);
      }
    }
    if (next !== o && out === null) out = objects.slice(0, i);
    if (out !== null && next !== null) out.push(next);
  });
  return out ?? objects;
}

function idsOf(objects: readonly SceneObject[]): Set<ObjectId> {
  const s = new Set<ObjectId>();
  forEachObject(objects, (o) => s.add(o.id));
  return s;
}

function computeFrame(ctx: ResolveContext, raw: Slide, parent: Frame | null, rawChain: readonly Slide[]): Frame {
  if (!parent && !hasF5Fields(raw)) return plainFrame(raw, rawChain);
  const issues: ResolveIssue[] = [];
  const own = raw.overrides ?? {};
  const removedOwn = new Set(raw.removed ?? []);
  let stage: readonly SceneObject[];
  let background: Fill;
  let layoutId: LayoutId | null;
  const layoutOverrides = new Map<ObjectId, ObjectOverride>();
  const layoutRemoved = new Set<ObjectId>();
  const used = new Set<ObjectId>();
  if (parent) {
    const inStage = parent.defined();
    const patched = patchObjects(parent.stage, {
      override: (id) => own[id],
      removed: (id) => removedOwn.has(id),
      used,
    });
    stage = raw.objects.length ? [...patched, ...raw.objects] : patched;
    background = raw.inherits?.ownBackground ? raw.background : parent.background;
    layoutId = raw.layout !== undefined ? raw.layout : parent.layoutId;
    // as sobrescritas do layout descem pela cadeia enquanto o layout é o MESMO (trocou, recomeça)
    if (parent.layoutId === layoutId) {
      for (const [id, ov] of parent.layoutOverrides) layoutOverrides.set(id, ov);
      for (const id of parent.layoutRemoved) layoutRemoved.add(id);
    }
    for (const [id, ov] of Object.entries(own))
      if (!inStage.has(id)) layoutOverrides.set(id, { ...layoutOverrides.get(id), ...ov });
    for (const id of removedOwn) if (!inStage.has(id)) layoutRemoved.add(id);
  } else {
    stage = raw.objects;
    background = raw.background;
    layoutId = raw.layout ?? null;
    for (const [id, ov] of Object.entries(own)) layoutOverrides.set(id, { ...layoutOverrides.get(id), ...ov });
    for (const id of removedOwn) layoutRemoved.add(id);
  }
  const line = raw.line ? resolveLine(ctx, raw.id, raw.line) : null;
  if (line?.speaker !== undefined && !line.character)
    issues.push({ code: 'speaker.missing', message: `personagem inexistente na fala: ${line.speaker}` });
  // a âncora do balão aponta para o PALCO (herdados + próprios; nunca um objeto do layout)
  const anchor = raw.line?.anchor;
  if (anchor !== undefined && !findWithAncestors(stage, anchor))
    issues.push({
      code: 'anchor.missing',
      message: `a âncora da fala não está no palco (objetos do layout não valem): ${anchor}`,
      object: anchor,
    });
  const layout = findLayout(ctx, layoutId);
  if (layoutId !== null && !layout)
    issues.push({ code: 'layout.missing', message: `layout inexistente: ${layoutId} (o slide fica sem layout)` });
  let acc: readonly ResolvedLine[];
  if (layout && ACCUMULATING.has(behaviorOf(layout) as LayoutBehavior)) {
    const base = parent && parent.layoutId === layoutId ? parent.acc : [];
    acc = line ? (line.clear ? [line] : [...base, line]) : base;
  } else acc = line ? [line] : [];
  // órfãs (só as chaves DESTE slide): nem no palco herdado nem no layout em uso
  const layoutIds = layout ? idsOf(layout.objects ?? []) : EMPTY_SET;
  const ownIds = idsOf(raw.objects);
  for (const id of Object.keys(own))
    if (!used.has(id) && !layoutIds.has(id) && !ownIds.has(id))
      issues.push({
        code: 'override.orphan',
        message: `sobrescrita de objeto que não está na base nem no layout: ${id}`,
        object: id,
      });
  for (const id of removedOwn)
    if (!used.has(id) && !layoutIds.has(id) && !ownIds.has(id))
      issues.push({
        code: 'removed.orphan',
        message: `remoção de objeto que não está na base nem no layout: ${id}`,
        object: id,
      });
  let definedMemo: Map<ObjectId, SlideId> | null = null;
  const frame: Frame = {
    raw,
    rawChain,
    chain: rawChain.map((s) => s.id),
    parent,
    stage,
    background,
    layoutId,
    layoutOverrides,
    layoutRemoved,
    acc,
    line,
    issues,
    defined() {
      if (definedMemo) return definedMemo;
      const up = parent?.defined();
      const m = new Map<ObjectId, SlideId>();
      forEachObject(stage, (o) => m.set(o.id, ownIds.has(o.id) ? raw.id : (up?.get(o.id) ?? raw.id)));
      definedMemo = m;
      return m;
    },
  };
  return frame;
}

/** Moldura de um slide SEM nada da F5 (o caso dos jogos importados): nada é copiado. */
function plainFrame(raw: Slide, rawChain: readonly Slide[]): Frame {
  let definedMemo: Map<ObjectId, SlideId> | null = null;
  return {
    raw,
    rawChain,
    chain: [raw.id],
    parent: null,
    stage: raw.objects,
    background: raw.background,
    layoutId: null,
    layoutOverrides: EMPTY_MAP,
    layoutRemoved: EMPTY_SET,
    acc: [],
    line: null,
    issues: [],
    defined() {
      if (definedMemo) return definedMemo;
      const m = new Map<ObjectId, SlideId>();
      forEachObject(raw.objects, (o) => m.set(o.id, raw.id));
      definedMemo = m;
      return m;
    },
  };
}

// ---------------------------------------------------------------------------
// Layout: vagas, comportamentos e máquina de escrever
// ---------------------------------------------------------------------------

const CALLOUT_PRESETS: ReadonlySet<string> = new Set([
  'wedgeRectCallout',
  'wedgeRoundRectCallout',
  'wedgeEllipseCallout',
  'cloudCallout',
]);

/** Alfabeto do ULID (Crockford): os IDs derivados passam no `OBJECT_ID_RE`. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * ID determinístico da mensagem de chat vinda do slide `slide` (cópia da vaga `template` do layout):
 * `layout:<layout>/<26 caracteres>`. O mesmo em todos os slides da página — o Morph desliza as
 * mensagens antigas para cima quando chega uma nova.
 */
export function chatMessageId(layout: LayoutId, template: ObjectId, slide: SlideId): ObjectId {
  let n = BigInt(`0x${fnv1a64(`${template}|${slide}`)}${fnv1a64(`${slide}|${template}`)}`);
  let local = '';
  for (let i = 0; i < 26; i++) {
    local = (CROCKFORD[Number(n % 32n)] as string) + local;
    n /= 32n;
  }
  return layoutObjectId(layout, local);
}

function runStyleOf(r: Run): RunStyle {
  const { text: _t, link: _l, field: _f, ...style } = r;
  return style;
}

interface TextTemplate {
  body: TextBody;
  para: Omit<Paragraph, 'runs' | 'endStyle'>;
  style: RunStyle;
  /** O modelo tinha estilo (senão: `LINE_FALLBACK_STYLE`). */
  styled: boolean;
}

function textTemplate(o: SceneObject): TextTemplate | null {
  if (o.kind !== 'shape' || !o.text) return null;
  const p0 = o.text.paragraphs[0];
  const run0 = p0?.runs[0];
  const style = run0 ? runStyleOf(run0) : (p0?.endStyle ?? LINE_FALLBACK_STYLE);
  const para: Omit<Paragraph, 'runs' | 'endStyle'> = {};
  if (p0) {
    const { runs: _r, endStyle: _e, ...rest } = p0;
    Object.assign(para, rest);
  }
  return { body: o.text, para, style, styled: !!(run0 ?? p0?.endStyle) };
}

function lineRuns(runs: readonly LineRun[], style: RunStyle, tint: Color | undefined): Run[] {
  return runs.map((r) => {
    const out: Run = { ...style, text: r.text };
    if (tint !== undefined) out.color = tint;
    if (r.bold !== undefined) out.bold = r.bold;
    if (r.italic !== undefined) out.italic = r.italic;
    if (r.underline !== undefined) out.underline = r.underline;
    if (r.strike !== undefined) out.strike = r.strike;
    if (r.color !== undefined) out.color = r.color;
    if (r.highlight !== undefined) out.highlight = r.highlight;
    return out;
  });
}

function lineParagraph(t: TextTemplate, line: ResolvedLine, prefix: boolean, tintText: boolean): Paragraph {
  const runs: Run[] = [];
  if (prefix && line.name !== undefined)
    runs.push({ ...t.style, text: `${line.name}: `, bold: true, color: line.color ?? t.style.color });
  runs.push(...lineRuns(line.runs, t.style, tintText ? line.color : undefined));
  return { ...t.para, runs, endStyle: t.style };
}

function withText(o: SceneObject, body: TextBody): SceneObject {
  if (o.kind !== 'shape') return o;
  return staled({ ...o, text: body });
}

/** Corpo do modelo com o ajuste gravado da fala (`DialogueLine.fit`), como um `normAutofit`. */
function fitted(body: TextBody, fit: LineFit | undefined): TextBody {
  if (!fit) return body;
  const { lineSpaceReduction: _l, fontScale: _f, ...rest } = body;
  const out: TextBody = { ...rest, autofit: 'normal', fontScale: fit.fontScale };
  if (fit.lineSpaceReduction !== undefined) out.lineSpaceReduction = fit.lineSpaceReduction;
  return out;
}

function solid(color: Color): Fill {
  return { type: 'solid', color };
}

function tinted(o: SceneObject, mode: LayoutSlot['tint'], color: Color | undefined): SceneObject {
  if (!mode || color === undefined) return o;
  if (mode === 'fill') {
    if (o.kind === 'shape' || o.kind === 'image' || o.kind === 'media') return staled({ ...o, fill: solid(color) });
    return o;
  }
  if (mode === 'line') {
    if ((o.kind === 'shape' || o.kind === 'image' || o.kind === 'media') && o.line)
      return staled({ ...o, line: { ...o.line, fill: { type: 'solid', color } } });
    return o;
  }
  // 'text': todos os trechos (a vaga `dialogue` já aplicou por fala)
  if (o.kind === 'shape' && o.text) {
    const body: TextBody = {
      ...o.text,
      paragraphs: o.text.paragraphs.map((p) => ({ ...p, runs: p.runs.map((r) => ({ ...r, color })) })),
    };
    return staled({ ...o, text: body });
  }
  return o;
}

function hide(o: SceneObject): SceneObject {
  return o.hidden ? o : { ...o, hidden: true };
}

/**
 * W18 (celular-06): tocar no palco AVANÇA este slide, pelo que o próprio slide diz (`advance` e `choices` não herdam —
 * §5.3.1)? É o que o ▶ da vaga `advance` promete; onde não avança, a vaga some (e não ganha o "aparecer" no fim do
 * texto). Regras do toque (`Advance`, `ChoiceMenu`): com `tapAnywhere`, o toque avança SALVO com `choices` (aí ele é
 * das escolhas — o `confirm` ativa o item e nunca roda `tapActions`); sem `tapAnywhere` (o menu do editor: Escolhas ou
 * 2 botões com destinos diferentes desligam o `tapAnywhere`), só o clique genérico (`onClick`) avança — e só fora do
 * quiosque. Com `player` (as configurações do projeto — W18, correção final) a regra é a EFETIVA, a mesma do runtime
 * (`tapAnywhere()` e o clique no fundo) e do verificador: o `tapAnywhere` só vale com `dialogueTapAdvance` ligado; sem
 * ele, o `onClick` só avança fora do quiosque. Sem `player`, o `tapAnywhere` vale e o `onClick` conta (o ▶ fica). O
 * minigame (`module`/`challenge`) NÃO entra aqui: enquanto ele roda o toque é dele, mas volta a avançar quando ele
 * termina sem navegar (W17) — o momento é do runtime. Também não entram a sobreposição e o HUD (o runtime nunca dá
 * `tapAnywhere` a eles) nem o "Só deixar avançar quando…" (`advance.when`, que muda durante o jogo — W19, REG3-02: o
 * runtime esconde o ▶ enquanto ela está falsa e o toque segurado faz os botões `ui` pulsarem).
 */
export function tapAdvances(slide: Pick<Slide, 'advance' | 'choices'>, player?: TapSettings): boolean {
  if (slide.advance.tapAnywhere === true && player?.dialogueTapAdvance !== false) return slide.choices === undefined;
  return slide.advance.onClick === true && player?.kiosk !== true;
}

/** Chave das regras do toque para o cache do resolvedor (por VALOR: só o que muda `tapAdvances`). */
function tapKey(player: TapSettings | undefined): number {
  return (player?.dialogueTapAdvance === false ? 1 : 0) | (player?.kiosk === true ? 2 : 0);
}

/**
 * A imagem do retrato na vaga. Troca SÓ a imagem: o resto do MODELO fica (W9, pedido 1 da V07a) —
 * numa imagem, `alpha`/`colorOps` (estilo); numa forma com preenchimento de imagem, `mode`,
 * `stretchInsets`, `tile` e `rotateWithShape` (o quadro do retrato). O que é da imagem DO MODELO
 * (`crop`, a versão `svg`) não vale para outra imagem e sai. Forma sem preenchimento de imagem no
 * modelo = imagem esticada, como antes.
 */
function withImage(o: SceneObject, asset: AssetId): SceneObject {
  const ref = (model: ImageRef): ImageRef => {
    const out: ImageRef = { asset };
    if (model.alpha !== undefined) out.alpha = model.alpha;
    if (model.colorOps !== undefined) out.colorOps = model.colorOps;
    return out;
  };
  if (o.kind === 'image') return { ...o, image: ref(o.image) };
  if (o.kind === 'shape') {
    const fill: Fill =
      o.fill?.type === 'image'
        ? { ...o.fill, image: ref(o.fill.image) }
        : { type: 'image', image: { asset }, mode: 'stretch' };
    return staled({ ...o, fill });
  }
  return o;
}

/**
 * Depois da F8 (PE29): o recorte (`ImageRef.crop`, frações da imagem) que ENCAIXA uma imagem `img` (px) numa caixa
 * `box` (pt) sem distorcer. `contain`: a imagem inteira, centrada (recorte NEGATIVO = sobra transparente);
 * `cover`: cobre a caixa, o recorte centrado no `focus` (frações 0..1; ausente = o centro) e preso às bordas da
 * imagem. Medida inválida (zero, negativa, não finita) = `null` (estica, como antes).
 */
export function portraitFitCrop(
  fit: 'contain' | 'cover',
  box: { readonly w: number; readonly h: number },
  img: { readonly w: number; readonly h: number },
  focus?: { readonly x: number; readonly y: number },
): Insets | null {
  const ok = (v: number): boolean => Number.isFinite(v) && v > 0;
  if (!ok(box.w) || !ok(box.h) || !ok(img.w) || !ok(img.h)) return null;
  const scale = fit === 'contain' ? Math.min(box.w / img.w, box.h / img.h) : Math.max(box.w / img.w, box.h / img.h);
  // fração VISÍVEL da imagem em cada eixo (>1 = sobra em `contain`; ≤1 = corte em `cover`)
  const fw = box.w / (img.w * scale);
  const fh = box.h / (img.h * scale);
  const axis = (f: number, c: number | undefined): [number, number] => {
    if (f >= 1) {
      const pad = (1 - f) / 2; // negativo: encolhe dentro do quadro, centrada
      return [pad, pad];
    }
    const center = c !== undefined && Number.isFinite(c) ? Math.min(1, Math.max(0, c)) : 0.5;
    const a = Math.min(1 - f, Math.max(0, center - f / 2));
    return [a, 1 - f - a];
  };
  const [l, r] = axis(fw, focus?.x);
  const [t, b] = axis(fh, focus?.y);
  const round = (v: number): number => Math.round(v * 1e6) / 1e6 + 0; // sem -0
  return { l: round(l), t: round(t), r: round(r), b: round(b) };
}

/** PE29: aplica o encaixe à imagem do retrato (objeto imagem ou forma com preenchimento de imagem). */
function withPortraitFit(
  o: SceneObject,
  fit: LayoutSlot['fit'],
  asset: Pick<AssetEntry, 'w' | 'h' | 'focus'> | undefined,
): SceneObject {
  if (fit === undefined || asset?.w === undefined || asset.h === undefined) return o;
  const crop = portraitFitCrop(fit, { w: o.w, h: o.h }, { w: asset.w, h: asset.h }, asset.focus);
  if (!crop) return o;
  if (o.kind === 'image') return { ...o, image: { ...o.image, crop } };
  if (o.kind === 'shape' && o.fill?.type === 'image') {
    const { stretchInsets: _drop, ...fill } = o.fill;
    void _drop;
    return { ...o, fill: { ...fill, mode: 'stretch', image: { ...fill.image, crop } } };
  }
  return o;
}

/**
 * Texto alternativo da vaga de retrato: o do modelo, ou o NOME MOSTRADO da fala (W9, pedido 2 da
 * V07a: o render usa `alt` como rótulo de acessibilidade). É o nome que o jogador vê — "???" continua
 * "???" (o retrato não revela quem fala antes da hora).
 */
function withAlt(o: SceneObject, name: string | undefined): SceneObject {
  if (name === undefined || o.alt !== undefined) return o;
  return { ...o, alt: name };
}

/** Objeto e grupos acima, no palco resolvido. */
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

const clamp = (v: number, lo: number, hi: number): number => Math.min(Math.max(v, lo), Math.max(lo, hi));

function appearEffect(object: ObjectId, delay: number): Effect {
  return {
    target: { object },
    class: 'entr',
    presetId: 1,
    presetSubtype: 0,
    start: 'with',
    delay,
    behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
  };
}

/**
 * Duração NATURAL de um efeito (a mesma definição do `iterate` em fração, FORMATO §7.3): o maior
 * `delay + dur × repetições × (ida e volta ? 2 : 1)` dos comportamentos, vezes as repetições do
 * efeito. `indefinite` conta como 1 repetição; `dur` indefinido conta como 0.
 */
function naturalMs(e: Pick<Effect, 'behaviors' | 'repeat' | 'autoReverse'>): number {
  const times = (r: number | 'indefinite' | undefined): number => (typeof r === 'number' ? r : 1);
  let max = 0;
  for (const b of e.behaviors) {
    const dur = typeof b.dur === 'number' ? b.dur : 0;
    max = Math.max(max, b.delay + dur * times(b.repeat) * (b.autoReverse ? 2 : 1));
  }
  return max * times(e.repeat) * (e.autoReverse ? 2 : 1);
}

/** Efeito completo a partir do modelo do layout (alvo e tempo postos pelo resolvedor). */
function fromTemplate(t: LayoutEffect, target: EffectTarget, delay: number, iterate?: Effect['iterate']): Effect {
  const out: Effect = { ...t, target, start: 'with', delay };
  if (iterate) out.iterate = iterate;
  return out;
}

interface LayoutInstance {
  objects: SceneObject[];
  ids: Set<ObjectId>;
  effects: Effect[];
}

function instantiateLayout(
  ctx: ResolveContext,
  layout: LayoutDef,
  frame: Frame,
  issues: ResolveIssue[],
): LayoutInstance {
  const behavior = layout.behavior ?? 'adv';
  const used = new Set<ObjectId>();
  const rawTop = new Map((layout.objects ?? []).map((o) => [o.id, o] as const));
  const objects = [
    ...patchObjects(layout.objects ?? [], {
      override: (id) => frame.layoutOverrides.get(id),
      removed: (id) => frame.layoutRemoved.has(id),
      used,
    }),
  ];
  const line = frame.line;
  const lines = frame.acc;
  const slots = layout.slots ?? [];
  const index = new Map<ObjectId, number>();
  objects.forEach((o, i) => index.set(o.id, i));
  const at = (id: ObjectId): SceneObject | undefined => {
    const i = index.get(id);
    return i === undefined ? undefined : objects[i];
  };
  const set = (id: ObjectId, o: SceneObject): void => {
    const i = index.get(id);
    if (i !== undefined) objects[i] = o;
  };
  /** A vaga ficou sem texto modelo: culpa do LAYOUT (`slot.noText`) ou de uma sobrescrita da cadeia. */
  const noText = (o: SceneObject, what: string): void => {
    const raw = rawTop.get(o.id);
    const rawT = raw ? textTemplate(raw) : null;
    const bySlide = rawT !== null && rawT.styled;
    issues.push({
      code: bySlide ? 'slot.textRemoved' : 'slot.noText',
      message: bySlide
        ? `uma sobrescrita tirou o texto modelo da vaga de ${what}: ${o.id} (a fala usa o estilo padrão ou some)`
        : `vaga de ${what} sem texto modelo: ${o.id}`,
      object: o.id,
    });
  };
  const side = line?.side ?? 'left';
  const showing = line !== null || (ACCUMULATING.has(behavior) && lines.length > 0);
  const tw = layout.typewriter;
  /** Onde o texto da fala NOVA está (alvo da máquina de escrever e da entrada da vaga `dialogue`). */
  let textTarget: { object: ObjectId; paragraph?: number; units: number } | null = null;
  let chat: { template: SceneObject; messages: SceneObject[] } | null = null;
  let hasDialogue = false;

  for (const slot of slots) {
    const o = at(slot.object);
    if (!o) continue; // vaga para objeto inexistente, removido ou dentro de grupo (a integridade recusa)
    if (slot.role === 'dialogue') hasDialogue = true;
    const isDialogue = slot.role === 'dialogue';
    // sem fala nenhuma, as vagas somem; numa página NVL/chat sem fala NOVA, ficam o texto e a caixa
    if (!showing || (!line && slot.role !== 'dialogue' && slot.role !== 'box')) {
      set(slot.object, hide(o));
      continue;
    }
    if (slot.side && slot.side !== side && !(isDialogue && behavior === 'chat')) {
      set(slot.object, hide(o));
      continue;
    }
    const color = line?.color;
    switch (slot.role) {
      case 'dialogue': {
        const t = textTemplate(o);
        if (!t) {
          noText(o, 'fala');
          break;
        }
        if (!t.styled) noText(o, 'fala');
        const tintText = slot.tint === 'text';
        if (behavior === 'chat') {
          const area: Rect = layout.area ?? { x: 0, y: 0, w: ctx.stage.w, h: ctx.stage.h };
          const gap = layout.gap ?? CHAT_GAP_PT;
          const msgs: SceneObject[] = [];
          for (let k = lines.length - 1, n = 0; k >= 0; k--, n++) {
            const msg = lines[k] as ResolvedLine;
            const y = o.y - n * (o.h + gap);
            if (y < area.y) break;
            let m: SceneObject = withText(
              { ...o, id: chatMessageId(layout.id, o.id, msg.slide), y },
              { ...fitted(t.body, msg.fit), paragraphs: [lineParagraph(t, msg, false, tintText)], role: 'dialogue' },
            );
            if (msg.side === 'right') m = { ...m, x: area.x + area.w - (o.x - area.x) - o.w, flipH: !o.flipH };
            if (slot.tint !== 'text') m = tinted(m, slot.tint, msg.color);
            msgs.unshift(m);
          }
          chat = { template: o, messages: msgs };
          if (line && msgs.length) {
            const newest = msgs[msgs.length - 1] as SceneObject;
            const units =
              newest.kind === 'shape' && newest.text ? iterationUnits(newest.text.paragraphs, 'letter').length : 0;
            textTarget = { object: newest.id, units };
          }
          break;
        }
        const paragraphs =
          behavior === 'nvl'
            ? lines.map((l) => lineParagraph(t, l, true, tintText))
            : line
              ? [lineParagraph(t, line, behavior === 'inline', tintText)]
              : [];
        // NVL: o ajuste da fala mais nova da página (um passo sem fala mantém o da anterior)
        const fit = behavior === 'nvl' ? lines[lines.length - 1]?.fit : line?.fit;
        let next = withText(o, { ...fitted(t.body, fit), paragraphs, role: 'dialogue' });
        if (slot.tint !== 'text') next = tinted(next, slot.tint, color);
        if (behavior === 'balloon' && line && frame.raw.line?.anchor !== undefined) {
          // âncora fora do palco: `anchor.missing` já foi registrado na moldura; o balão fica no lugar
          const found = findWithAncestors(frame.stage, frame.raw.line.anchor);
          if (found) {
            const b = worldBounds(found);
            const cx = b.x + b.w / 2;
            const x = clamp(cx - next.w / 2, 0, ctx.stage.w - next.w);
            const y = clamp(b.y - next.h - BALLOON_GAP_PT, 0, ctx.stage.h - next.h);
            next = { ...next, x, y };
            if (next.kind === 'shape' && 'preset' in next.geometry && CALLOUT_PRESETS.has(next.geometry.preset)) {
              const adj1 = Math.round(((cx - (x + next.w / 2)) / Math.max(next.w, 1)) * 100000);
              const adj2 = Math.round(((b.y - (y + next.h / 2)) / Math.max(next.h, 1)) * 100000);
              next = staled({
                ...next,
                geometry: { ...next.geometry, adjust: { ...next.geometry.adjust, adj1, adj2 } },
              });
            }
          }
        }
        set(o.id, next);
        if (line && next.kind === 'shape' && next.text) {
          const last = next.text.paragraphs.length - 1;
          const paragraph = behavior === 'nvl' ? last : undefined;
          const ps = paragraph === undefined ? next.text.paragraphs : next.text.paragraphs.slice(last);
          const units = iterationUnits(ps, 'letter').length;
          textTarget = paragraph === undefined ? { object: o.id, units } : { object: o.id, paragraph, units };
        }
        break;
      }
      case 'speaker': {
        if (behavior === 'inline' || !line || line.name === undefined) {
          set(o.id, hide(o));
          break;
        }
        const t = textTemplate(o);
        if (!t) {
          noText(o, 'nome');
          break;
        }
        const run: Run = { ...t.style, text: line.name };
        if (slot.tint === 'text' && color !== undefined) run.color = color;
        let next = withText(o, {
          ...t.body,
          paragraphs: [{ ...t.para, runs: [run], endStyle: t.style }],
          role: 'speaker',
        });
        if (slot.tint !== 'text') next = tinted(next, slot.tint, color);
        set(o.id, next);
        break;
      }
      case 'portrait': {
        if (!line?.portrait) {
          set(o.id, hide(o));
          break;
        }
        // depois da F8 (PE29): o encaixe sem distorcer (`contain`/`cover`), pelas dimensões da imagem
        const fitted = withPortraitFit(withImage(o, line.portrait), slot.fit, ctx.assets?.[line.portrait]);
        set(o.id, withAlt(tinted(fitted, slot.tint === 'text' ? undefined : slot.tint, color), line.name));
        break;
      }
      case 'advance':
        // W18 (celular-06): o ▶ diz "toque para continuar" — some onde tocar NÃO avança (sem efeito de aparecer),
        // pela regra efetiva do projeto (`ctx.player`: "Tocar na tela avança a fala" desligado, quiosque)
        if (!tapAdvances(frame.raw, ctx.player) && !o.on?.click?.length) {
          set(o.id, hide(o));
          break;
        }
        set(o.id, tinted(o, slot.tint, color));
        break;
      case 'box':
        set(o.id, tinted(o, slot.tint, color));
        break;
    }
  }
  if (line && !hasDialogue)
    issues.push({ code: 'line.noPlace', message: 'a fala não aparece: o layout não tem vaga "dialogue"' });

  // chat: as mensagens entram no lugar da vaga-modelo
  let finalObjects: SceneObject[] = objects;
  if (chat) {
    const tpl = (chat as { template: SceneObject; messages: SceneObject[] }).template;
    const msgs = (chat as { template: SceneObject; messages: SceneObject[] }).messages;
    finalObjects = objects.flatMap((o) => (o.id === tpl.id ? msgs : [o]));
  }
  const effects = line ? layoutEffects(layout, finalObjects, textTarget, behavior) : [];
  return { objects: finalObjects, ids: idsOf(finalObjects), effects };
}

/**
 * Efeitos sintetizados do layout para a fala NOVA (FORMATO §5.3.3), no 1º grupo automático:
 * entradas `after: 'start'` → máquina de escrever (por letra, no texto novo) → o "aparecer" do ▶
 * no fim do texto (salvo se ele tiver entrada própria) → entradas `after: 'text'`. Objeto ausente
 * ou oculto no resolvido não recebe efeito.
 */
function layoutEffects(
  layout: LayoutDef,
  objects: readonly SceneObject[],
  text: { object: ObjectId; paragraph?: number; units: number } | null,
  behavior: LayoutBehavior,
): Effect[] {
  const visible = new Map(objects.filter((o) => !o.hidden).map((o) => [o.id, o] as const));
  const dialogueSlot = (layout.slots ?? []).find((s) => s.role === 'dialogue')?.object;
  const targetOf = (id: ObjectId): EffectTarget | null => {
    if (id === dialogueSlot && text) {
      // a vaga de fala: no NVL, só o parágrafo novo; no chat, a mensagem nova
      if (behavior === 'chat') return { object: text.object };
      return text.paragraph === undefined
        ? { object: text.object }
        : { object: text.object, paragraphs: [text.paragraph, text.paragraph] };
    }
    return visible.has(id) ? { object: id } : null;
  };
  const out: Effect[] = [];
  const entrances = layout.entrances ?? [];
  for (const e of entrances) {
    if (e.after === 'text') continue;
    const target = targetOf(e.object);
    if (target) out.push(fromTemplate(e.effect, target, e.delayMs ?? 0));
  }
  // máquina de escrever
  const tw = layout.typewriter;
  let textEnd = 0;
  if (tw && text && text.units > 0) {
    const delay = tw.delayMs ?? 0;
    const target: EffectTarget =
      text.paragraph === undefined
        ? { object: text.object }
        : { object: text.object, paragraphs: [text.paragraph, text.paragraph] };
    const iterate: NonNullable<Effect['iterate']> = { type: 'letter', interval: { ms: tw.letterMs } };
    let letterMs: number;
    if (tw.custom) {
      out.push(fromTemplate(tw.custom, target, delay, iterate));
      letterMs = naturalMs(tw.custom);
    } else {
      const fade = tw.effect === 'fade';
      const fadeMs = tw.fadeMs ?? TYPEWRITER_FADE_MS;
      const behaviors: Behavior[] = [
        { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
      ];
      if (fade) behaviors.push({ type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: fadeMs });
      out.push({
        target,
        class: 'entr',
        presetId: fade ? 10 : 1,
        presetSubtype: 0,
        start: 'with',
        delay,
        iterate,
        behaviors,
      });
      letterMs = fade ? fadeMs : 1;
    }
    textEnd = delay + (text.units - 1) * tw.letterMs + letterMs;
    const own = new Set(entrances.map((e) => e.object));
    for (const slot of layout.slots ?? []) {
      if (slot.role !== 'advance' || own.has(slot.object)) continue;
      if (visible.has(slot.object)) out.push(appearEffect(slot.object, textEnd));
    }
  }
  for (const e of entrances) {
    if (e.after !== 'text') continue;
    const target = targetOf(e.object);
    if (target) out.push(fromTemplate(e.effect, target, textEnd + (e.delayMs ?? 0)));
  }
  return out;
}

function withEffects(own: Timeline | undefined, effects: readonly Effect[]): Timeline | undefined {
  if (!effects.length) return own;
  const main = own?.main ?? [];
  const first = main[0];
  const nextMain =
    first?.trigger === 'auto'
      ? [{ ...first, effects: [...effects, ...first.effects] }, ...main.slice(1)]
      : [{ trigger: 'auto' as const, effects: [...effects] }, ...main];
  return { ...own, main: nextMain };
}

function plainSlide(raw: Slide): Slide {
  const { inherits: _i, line: _l, overrides: _o, removed: _r, layout: _y, ...rest } = raw;
  return rest;
}

/** Resultado de um slide sem nada da F5: o próprio cru (nenhuma cópia). */
function plainResult(raw: Slide): ResolvedSlide {
  return {
    slide: raw,
    chain: [raw.id],
    layout: null,
    behavior: null,
    line: null,
    lines: [],
    inherited: EMPTY_MAP,
    layoutObjects: EMPTY_SET,
    issues: [],
  };
}

function buildResult(ctx: ResolveContext, frame: Frame): ResolvedSlide {
  const raw = frame.raw;
  if (!hasF5Fields(raw)) return plainResult(raw);
  const issues = [...frame.issues];
  const layout = findLayout(ctx, frame.layoutId);
  const inst = layout ? instantiateLayout(ctx, layout, frame, issues) : null;
  if (!layout && frame.line)
    issues.push({ code: 'line.noPlace', message: 'a fala não aparece: o slide não tem layout' });
  // chaves de sobrescrita que não valem para o tipo do objeto (só as deste slide)
  const byId = new Map<ObjectId, SceneObject>();
  forEachObject(frame.stage, (o) => byId.set(o.id, o));
  if (inst) forEachObject(inst.objects, (o) => byId.set(o.id, o));
  for (const [id, ov] of Object.entries(raw.overrides ?? {})) {
    const o = byId.get(id);
    if (!o) continue;
    const bad = Object.keys(ov).filter((k) => !overrideApplies(o.kind, k));
    if (bad.length)
      issues.push({
        code: 'override.notApplicable',
        message: `sobrescrita que não vale para ${o.kind} (ignorada): ${bad.join(', ')} em ${id}`,
        object: id,
      });
  }
  const slide: Slide = {
    ...plainSlide(raw),
    background: frame.background,
    objects: [...frame.stage, ...(inst?.objects ?? [])],
  };
  const timeline = withEffects(raw.timeline, inst?.effects ?? []);
  if (timeline) slide.timeline = timeline;
  const inherited = new Map<ObjectId, InheritedObject>();
  if (frame.parent) {
    const defined = frame.defined();
    const own = raw.overrides ?? {};
    for (const [id, from] of defined)
      if (from !== raw.id) inherited.set(id, { from, overridden: Object.keys(own[id] ?? {}) });
  }
  return {
    slide,
    chain: frame.chain,
    layout,
    behavior: behaviorOf(layout),
    line: frame.line,
    lines: inst ? frame.acc : frame.line ? [frame.line] : [],
    inherited,
    layoutObjects: inst?.ids ?? EMPTY_SET,
    issues,
  };
}

// ---------------------------------------------------------------------------
// Resolvedor (com cache) e `resolveSlide`
// ---------------------------------------------------------------------------

export function createSlideResolver(lookup: SlideLookup): SlideResolver {
  const frames = new Map<SlideId, Frame>();
  // slides sem F5 pedidos diretamente: resultado preso ao CRU por referência fraca (o pedaço que o
  // player despeja leva junto; nada fica no Map)
  let plain = new WeakMap<Slide, ResolvedSlide>();
  let ctxKey: { stageW: number; stageH: number; characters: unknown; layouts: unknown; tap: number } | null = null;

  const valid = (f: Frame): boolean => {
    for (const s of f.rawChain) if (lookup(s.id) !== s) return false;
    return true;
  };

  const frameOf = (ctx: ResolveContext, id: SlideId, path: SlideId[]): Frame => {
    const cached = frames.get(id);
    if (cached && valid(cached)) {
      // o acerto de cache confere o MESMO que a resolução a frio (nunca depende da ordem)
      if (path.length && cached.chain.some((c) => path.includes(c))) throw new InheritanceError('cycle', id, path);
      if (path.length + cached.chain.length - 1 > INHERITANCE_MAX_DEPTH) throw new InheritanceError('depth', id, path);
      return cached;
    }
    if (path.includes(id)) throw new InheritanceError('cycle', id, path);
    if (path.length > INHERITANCE_MAX_DEPTH) throw new InheritanceError('depth', id, path);
    const raw = lookup(id);
    if (!raw) throw new InheritanceError('missing', id, path);
    const from = raw.inherits?.from;
    const parent = from !== undefined ? frameOf(ctx, from, [...path, id]) : null;
    const frame = computeFrame(ctx, raw, parent, parent ? [raw, ...parent.rawChain] : [raw]);
    frames.set(id, frame);
    return frame;
  };

  return {
    resolve(ctx, id) {
      const key = {
        stageW: ctx.stage.w,
        stageH: ctx.stage.h,
        characters: ctx.characters,
        layouts: ctx.layouts,
        tap: tapKey(ctx.player),
      };
      if (
        !ctxKey ||
        ctxKey.stageW !== key.stageW ||
        ctxKey.stageH !== key.stageH ||
        ctxKey.characters !== key.characters ||
        ctxKey.layouts !== key.layouts ||
        ctxKey.tap !== key.tap
      ) {
        frames.clear();
        ctxKey = key;
      }
      const raw = lookup(id);
      if (raw && !hasF5Fields(raw)) {
        let r = plain.get(raw);
        if (!r) {
          r = plainResult(raw);
          plain.set(raw, r);
        }
        return r;
      }
      const frame = frameOf(ctx, id, []);
      frame.result ??= buildResult(ctx, frame);
      return frame.result;
    },
    forget(ids) {
      for (const id of ids) frames.delete(id);
    },
    clear() {
      frames.clear();
      plain = new WeakMap();
      ctxKey = null;
    },
    get size() {
      return frames.size;
    },
  };
}

/**
 * Slide resolvido (sem cache entre chamadas; as bases da cadeia são resolvidas uma vez só dentro
 * da chamada). Lança `InheritanceError` se a cadeia não fecha (base inexistente/não carregada,
 * ciclo, profundidade). Custa O(profundidade da cadeia) por chamada — uma página NVL de 64 falas
 * refaz as 64 molduras a cada slide. Consumidor em LOTE (player, verificador, build, miniaturas)
 * usa `createSlideResolver` (cada moldura uma vez só).
 */
export function resolveSlide(ctx: ResolveContext, id: SlideId, lookup: SlideLookup): ResolvedSlide {
  return createSlideResolver(lookup).resolve(ctx, id);
}

// ---------------------------------------------------------------------------
// Desvincular e promover (operações puras que o editor aplica com comandos)
// ---------------------------------------------------------------------------

export interface UnlinkOptions {
  /**
   * ID novo para cada objeto congelado (herdado ou do layout) — o editor passa `<slide>/<ULID>`.
   * Chamado uma vez por objeto, em ordem de desenho (pai antes dos filhos).
   */
  newObjectId(old: ObjectId): ObjectId;
  /**
   * `all` (padrão) — "cópia comum": congela a herança E o layout (a fala vira o texto da caixa, com
   * `text.role`; `line`/`layout` saem). `inheritance` — congela só a herança: `layout` (explícito) e
   * `line` ficam e as sobrescritas do layout acumuladas na cadeia vêm junto; recusado (lança) num
   * layout NVL/chat com falas acumuladas de slides acima (elas sumiriam).
   */
  mode?: 'all' | 'inheritance';
  /**
   * TODOS os slides que herdam deste, DIRETA OU INDIRETAMENTE (`collectDescendants` sobre o
   * `buildDependentsIndex` — o `dependentsOf` transitivo do editor). Voltam em
   * `UnlinkResult.dependents` com os IDs novos do PALCO nas chaves de `overrides`/`removed` e nas
   * referências locais (todos); nos DIRETOS, no modo `all`, também sem as cópias do layout e com o
   * layout explícito. Faltar um descendente deixa as sobrescritas dele órfãs (a integridade acusa).
   * Um slide da lista que não descende deste é recusado (lança).
   */
  dependents?: readonly Slide[];
  /**
   * Alternativa à lista: o documento inteiro (ou tudo o que pode herdar deste slide). Os
   * descendentes são achados aqui (`buildDependentsIndex` + `collectDescendants`) e somados a
   * `dependents` — o jeito à prova de esquecer um neto.
   */
  slides?: Iterable<Slide>;
}

export interface UnlinkResult {
  slide: Slide;
  /** ID antigo → ID novo dos objetos congelados. */
  ids: ReadonlyMap<ObjectId, ObjectId>;
  /** `UnlinkOptions.dependents` (mesma ordem) e depois os achados em `slides`, com os IDs novos. */
  dependents: Slide[];
}

/** Onde uma referência a objeto é LOCAL (segue a cópia): timeline, escolhas, zona, mídia, âncora. */
function isLocalRef(where: string): boolean {
  return (
    where.startsWith('timeline.') ||
    where === 'choices.items' ||
    where === 'touch.startZone' ||
    where === 'line.anchor' ||
    where.endsWith('>media')
  );
}

function freezeObjects(
  objects: readonly SceneObject[],
  keep: (id: ObjectId) => boolean,
  newId: (old: ObjectId) => ObjectId,
  ids: Map<ObjectId, ObjectId>,
): SceneObject[] {
  return objects.map((o) => {
    let next: SceneObject = o;
    if (!keep(o.id)) {
      const id = newId(o.id);
      ids.set(o.id, id);
      // linhagem: o mundo gravado por ID no original (e no original dele) vale para a cópia
      next = { ...o, id, aliases: [o.id, ...(o.aliases ?? [])] };
    }
    if (next.kind === 'group') {
      const kids = freezeObjects(next.children, keep, newId, ids);
      next = { ...next, children: kids };
    }
    return next;
  });
}

/**
 * DESVINCULAR = congelar o RESOLVIDO: o slide passa a ser independente e resolve para o mesmo
 * palco (a menos dos IDs). Cada objeto herdado/do layout vira cópia com ID novo e `aliases` =
 * `[ID do original, ...aliases do original]` (a `identity`, se houver, fica a mesma): o Morph casa
 * pela identidade efetiva (`effectiveIdentity`: a raiz da linhagem) e o mundo gravado por ID no
 * original continua chegando à cópia (`effectiveOverride`). Referências LOCAIS do slide (timeline,
 * escolhas, zona de toque, mídia, âncora) seguem a cópia; as de MUNDO (`show`/`hide`/`setText`/
 * `setImage`/`setPos` por ID) ficam no ID original, que continua valendo para a cópia pela linhagem
 * (`answersToId`). Os descendentes (`dependents`, TODOS) acompanham no mesmo resultado.
 * O congelado é o palco do SLIDE (o que o editor desenha): as regras do toque do projeto
 * (`ResolveContext.player`) não entram — uma configuração do jogo nunca vira objeto oculto gravado.
 */
export function unlinkSlide(ctx: ResolveContext, id: SlideId, lookup: SlideLookup, opts: UnlinkOptions): UnlinkResult {
  const resolver = createSlideResolver(lookup);
  const r = resolver.resolve(ctx.player === undefined ? ctx : { ...ctx, player: undefined }, id);
  const raw = lookup(id) as Slide;
  const mode = opts.mode ?? 'all';
  const ownIds = idsOf(raw.objects);
  const ids = new Map<ObjectId, ObjectId>();
  let slide: Slide;
  if (mode === 'all') {
    const objects = freezeObjects(r.slide.objects, (x) => ownIds.has(x), opts.newObjectId, ids);
    slide = remapIdsWhere({ ...r.slide, objects }, { objects: ids }, isLocalRef);
  } else {
    if (r.behavior !== null && ACCUMULATING.has(r.behavior) && r.lines.length > (r.line ? 1 : 0))
      throw new FormatError(
        `desvincular só a herança de ${id} apagaria ${r.lines.length - (r.line ? 1 : 0)} fala(s) acumulada(s) da página: congele tudo`,
      );
    // só a herança: o palco (sem o layout), com o layout explícito e as sobrescritas dele
    const stage = r.slide.objects.filter((o) => !r.layoutObjects.has(o.id));
    const objects = freezeObjects(stage, (x) => ownIds.has(x), opts.newObjectId, ids);
    const chainLayout = layoutStateOf(ctx, id, lookup);
    const out: Slide = { ...plainSlide(raw), background: r.slide.background, objects };
    if (raw.line) out.line = raw.line;
    if (chainLayout.layoutId !== null) {
      out.layout = chainLayout.layoutId;
      if (chainLayout.overrides.size) out.overrides = Object.fromEntries(chainLayout.overrides);
      if (chainLayout.removed.size) out.removed = [...chainLayout.removed];
    }
    slide = remapIdsWhere(out, { objects: ids }, isLocalRef);
  }
  // Quem herda deste slide (direta ou indiretamente) passa a ver os IDs novos do PALCO
  // (sobrescritas, remoções e referências locais). No modo `all` as cópias do layout viraram
  // objetos comuns deste slide: os DIRETOS as removem e continuam com o layout deles (explícito),
  // com as sobrescritas do layout da cadeia; os indiretos herdam isso dos diretos.
  const stageIds = new Map([...ids].filter(([old]) => !r.layoutObjects.has(old)));
  const topLayout = new Set(r.slide.objects.filter((o) => r.layoutObjects.has(o.id)).map((o) => o.id));
  const copies = [...ids].filter(([old]) => topLayout.has(old)).map(([, neu]) => neu);
  const chain = mode === 'all' ? layoutStateOf(ctx, id, lookup) : null;
  const given = new Map((opts.dependents ?? []).map((d) => [d.id, d] as const));
  if (opts.slides) {
    const all = new Map<SlideId, Slide>();
    for (const sl of opts.slides) all.set(sl.id, sl);
    for (const d of collectDescendants(buildDependentsIndex(all.values()), id))
      if (!given.has(d)) given.set(d, all.get(d) as Slide);
  }
  const descends = (d: Slide): boolean => {
    const seen = new Set<SlideId>();
    for (let cur = d.inherits?.from; cur !== undefined && !seen.has(cur);) {
      if (cur === id) return true;
      seen.add(cur);
      cur = (given.get(cur) ?? lookup(cur))?.inherits?.from;
    }
    return false;
  };
  const remapStage = (d: Slide): Slide =>
    remapIdsWhere(d, { objects: stageIds }, (w) => isLocalRef(w) || w === 'overrides' || w === 'removed');
  const dependents = [...given.values()].map((d) => {
    if (d.inherits?.from !== id) {
      if (!descends(d)) throw new FormatError(`${d.id} não herda de ${id} (nem indiretamente)`);
      return remapStage(d);
    }
    const out = remapStage(d);
    // sem layout na cadeia não há cópia de layout nem layout a tornar explícito
    if (!chain || chain.layoutId === null) return out;
    const layoutId = d.layout !== undefined ? d.layout : chain.layoutId;
    // quem ACUMULA a página (NVL/chat, sem página nova) perderia as falas de cima: recusa
    if (layoutId === chain.layoutId && r.behavior !== null && ACCUMULATING.has(r.behavior) && d.line?.clear !== true)
      throw new FormatError(
        `${d.id} acumula as falas de ${id} (${r.behavior}): desvincule a página inteira ou comece outra página (clear)`,
      );
    if (d.layout === undefined && chain.layoutId !== null) out.layout = chain.layoutId;
    if (layoutId === chain.layoutId) {
      const ov: Record<ObjectId, ObjectOverride> = { ...out.overrides };
      for (const [k, v] of chain.overrides) ov[k] = { ...v, ...out.overrides?.[k] };
      if (Object.keys(ov).length) out.overrides = ov;
    }
    const removed = new Set([...(out.removed ?? []), ...copies, ...(layoutId === chain.layoutId ? chain.removed : [])]);
    if (removed.size) out.removed = [...removed];
    return out;
  });
  return { slide, ids, dependents };
}

/** Estado do layout acumulado na cadeia (layout efetivo + sobrescritas/remoções dos objetos dele). */
function layoutStateOf(
  ctx: ResolveContext,
  id: SlideId,
  lookup: SlideLookup,
): { layoutId: LayoutId | null; overrides: ReadonlyMap<ObjectId, ObjectOverride>; removed: ReadonlySet<ObjectId> } {
  const f = frameFor(ctx, id, lookup);
  return { layoutId: f.layoutId, overrides: f.layoutOverrides, removed: f.layoutRemoved };
}

/** Moldura de um slide (sem cache externo). */
function frameFor(ctx: ResolveContext, id: SlideId, lookup: SlideLookup, path: SlideId[] = []): Frame {
  if (path.includes(id)) throw new InheritanceError('cycle', id, path);
  if (path.length > INHERITANCE_MAX_DEPTH) throw new InheritanceError('depth', id, path);
  const raw = lookup(id);
  if (!raw) throw new InheritanceError('missing', id, path);
  const from = raw.inherits?.from;
  const parent = from !== undefined ? frameFor(ctx, from, lookup, [...path, id]) : null;
  return computeFrame(ctx, raw, parent, parent ? [raw, ...parent.rawChain] : [raw]);
}

export interface PromoteResult {
  /** O herdeiro, que passa a ocupar o lugar da base (com os IDs dos objetos dela). */
  heir: Slide;
  /** Os outros dependentes diretos da base, agora vinculados ao herdeiro (com compensações). */
  siblings: Slide[];
  /**
   * Objetos que o herdeiro tinha REMOVIDO e que agora existem nele OCULTOS (e em quem herda dele):
   * os irmãos precisam deles. Oculto ≠ ausente — um `show` do mundo, `visible("id")`, o Morph e o
   * toque passam a vê-los. Vazio = a promoção não muda nada para ninguém; senão o editor confere
   * se algum é alvo do mundo (`collectWorldTargets`) e avisa ou escolhe outro herdeiro (`pickHeir`).
   */
  revived: ObjectId[];
}

/**
 * Herdeiro sugerido para excluir `baseId`: o 1º dependente DIRETO (na ordem dada — a da faixa) que
 * não remove nada (`PromoteResult.revived` vazio); senão o que remove menos. `undefined` = a base não
 * tem dependente direto na lista.
 */
export function pickHeir(lookup: SlideLookup, baseId: SlideId, dependents: readonly SlideId[]): SlideId | undefined {
  let best: SlideId | undefined;
  let bestRemoved = Infinity;
  for (const id of dependents) {
    const d = lookup(id);
    if (d?.inherits?.from !== baseId) continue;
    const n = d.removed?.length ?? 0;
    if (n === 0) return id;
    if (n < bestRemoved) {
      best = id;
      bestRemoved = n;
    }
  }
  return best;
}

type OverrideKey = (typeof OVERRIDABLE_KEYS)[number];

function propOf(o: SceneObject, key: OverrideKey): unknown {
  return (o as unknown as Record<string, unknown>)[key];
}

/** Valor que "desfaz" uma chave ausente na sobrescrita (padrões do formato). */
function defaultFor(o: SceneObject, key: OverrideKey): ObjectOverride[OverrideKey] {
  switch (key) {
    case 'rot':
      return 0;
    case 'flipH':
    case 'flipV':
    case 'hidden':
      return false;
    case 'text':
    case 'line':
      return null;
    case 'fill':
      return { type: 'none' };
    default:
      return propOf(o, key) as ObjectOverride[OverrideKey];
  }
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function mapObjects(objects: readonly SceneObject[]): Map<ObjectId, SceneObject> {
  const m = new Map<ObjectId, SceneObject>();
  forEachObject(objects, (o) => m.set(o.id, o));
  return m;
}

/** Objetos com as sobrescritas do herdeiro ASSADAS; remoções viram `hidden: true` (os irmãos podem desfazer). */
function bake(
  objects: readonly SceneObject[],
  ov: Readonly<Record<ObjectId, ObjectOverride>>,
  removed: ReadonlySet<ObjectId>,
): SceneObject[] {
  return objects.map((o) => {
    let next: SceneObject = o;
    if (next.kind === 'group') {
      const kids = bake(next.children, ov, removed);
      const before = next.children;
      // um filho mudou (ou ficou oculto): o raster do grupo deixa de valer, como no resolvido
      if (kids.some((k, i) => k !== before[i])) next = staled({ ...next, children: kids });
    }
    const own = ov[o.id];
    if (own) next = applyOverride(next, own);
    if (removed.has(o.id)) next = { ...next, hidden: true };
    return next;
  });
}

/**
 * EXCLUIR UM SLIDE-BASE com dependentes sem perder nada: o HERDEIRO (um dependente direto) toma o
 * lugar da base — fica com os objetos dela (MESMOS IDs: Morph, mundo e saves continuam valendo) e
 * com as mudanças dele assadas — e os outros dependentes diretos passam a herdar do herdeiro, com
 * sobrescritas de COMPENSAÇÃO para continuarem iguais. Depois de gravar o resultado e apagar a base
 * (com `redirects.slides[base] = herdeiro`), todo slide restante resolve para o mesmo palco — a
 * menos dos objetos que o herdeiro tinha REMOVIDO: eles passam a existir nele OCULTOS (os irmãos
 * precisam deles) e voltam em `revived` (oculto ≠ ausente: o mundo pode mostrá-los; prefira
 * `pickHeir`). Limitações registradas: em NVL/chat, a fala da base apagada sai da página de todos os
 * seguintes (é "apagar a fala") e a do herdeiro passa a contar na página dos irmãos (uma página NVL
 * é uma cadeia — o caso normal não tem irmãos).
 */
export function promoteDependent(
  ctx: ResolveContext,
  lookup: SlideLookup,
  baseId: SlideId,
  heirId: SlideId,
  dependents: readonly SlideId[],
): PromoteResult {
  const B = lookup(baseId);
  const H = lookup(heirId);
  if (!B) throw new InheritanceError('missing', baseId, []);
  if (!H) throw new InheritanceError('missing', heirId, []);
  if (H.inherits?.from !== baseId) throw new FormatError(`${heirId} não herda de ${baseId}`);
  const P = B.inherits?.from;
  const fB = frameFor(ctx, baseId, lookup);
  const fH = frameFor(ctx, heirId, lookup);
  const fP = P !== undefined ? frameFor(ctx, P, lookup) : null;
  const inP = fP ? fP.defined() : (EMPTY_MAP as ReadonlyMap<ObjectId, never>);
  const bOwn = idsOf(B.objects);
  const hOv = H.overrides ?? {};
  const hRemoved = new Set(H.removed ?? []);
  const bOv = B.overrides ?? {};

  // --- o herdeiro -------------------------------------------------------------------
  // Chaves que continuam valendo: as do palco da base de cima (P) e as de objetos de layout; as de
  // objetos próprios da base são ASSADAS; órfãs saem. As do layout de B só entram se chegavam a H
  // (mesmo layout: FORMATO §5.3, as sobrescritas do layout descem enquanto o layout é o mesmo).
  const layoutObjIds = new Set<ObjectId>();
  for (const l of ctx.layouts ?? []) forEachObject(l.objects ?? [], (o) => layoutObjIds.add(o.id));
  const bRemoved = new Set(B.removed ?? []);
  const sameRun = fB.layoutId === fH.layoutId;
  const stageP = (id: ObjectId): boolean => inP.has(id) && !bRemoved.has(id);
  const heirOv: Record<ObjectId, ObjectOverride> = {};
  const put = (id: ObjectId, ov: ObjectOverride): void => {
    heirOv[id] = { ...heirOv[id], ...ov };
  };
  for (const [id, ov] of Object.entries(bOv))
    if (stageP(id) || (sameRun && !inP.has(id) && layoutObjIds.has(id))) put(id, ov);
  for (const [id, ov] of Object.entries(hOv)) if (!bOwn.has(id) && (stageP(id) || layoutObjIds.has(id))) put(id, ov);
  for (const id of hRemoved) if (!bOwn.has(id) && (stageP(id) || layoutObjIds.has(id))) put(id, { hidden: true });
  const { inherits: _hi, overrides: _ho, removed: _hr, layout: _hl, ...hRest } = H;
  const heir: Slide = {
    ...hRest,
    objects: [...bake(B.objects, hOv, new Set([...hRemoved].filter((x) => bOwn.has(x)))), ...H.objects],
    background: fH.background,
  };
  if (P !== undefined) {
    const own = B.inherits?.ownBackground === true || H.inherits?.ownBackground === true;
    heir.inherits = own ? { from: P, ownBackground: true } : { from: P };
    if (!own) heir.background = { type: 'none' };
    if (fH.layoutId !== (fP?.layoutId ?? null)) heir.layout = fH.layoutId;
  } else if (fH.layoutId !== null) heir.layout = fH.layoutId;
  const patchable = heir.inherits !== undefined || (heir.layout !== undefined && heir.layout !== null);
  const heirRemoved = [...bRemoved].filter((x) => inP.has(x) || (sameRun && layoutObjIds.has(x)));
  const setPatch = (ov: Record<ObjectId, ObjectOverride>, removed: readonly ObjectId[]): void => {
    if (patchable && Object.keys(ov).length) heir.overrides = ov;
    else delete heir.overrides;
    if (patchable && removed.length) heir.removed = [...removed];
    else delete heir.removed;
  };
  setPatch(heirOv, heirRemoved);

  /** Objetos do layout como `f` os mostra (as sobrescritas só descem se o layout é o mesmo). */
  const layoutObjsAt = (f: Frame, layout: LayoutDef): Map<ObjectId, SceneObject> => {
    const same = f.layoutId === layout.id;
    return mapObjects(
      patchObjects(layout.objects ?? [], {
        override: (id) => (same ? f.layoutOverrides.get(id) : undefined),
        removed: (id) => same && f.layoutRemoved.has(id),
        used: new Set(),
      }),
    );
  };
  /**
   * Compensa as diferenças `antes` → `depois` (sobrescritas com o valor de antes; objeto que
   * passou a aparecer volta a ser removido). Objeto que SUMIU não tem volta: recusa.
   */
  const compensate = (
    before: Map<ObjectId, SceneObject>,
    now: Map<ObjectId, SceneObject>,
    roots: readonly SceneObject[],
    keep: Readonly<Record<ObjectId, ObjectOverride>>,
    removedHere: ReadonlySet<ObjectId>,
    who: SlideId,
  ): { ov: Record<ObjectId, ObjectOverride>; removed: ObjectId[] } => {
    const gone = new Set<ObjectId>();
    forEachObject(roots, (o, anc) => {
      if (removedHere.has(o.id) || anc.some((x) => removedHere.has(x.id))) gone.add(o.id);
    });
    const ov: Record<ObjectId, ObjectOverride> = {};
    const removed: ObjectId[] = [];
    for (const [oid, was] of before) {
      if (gone.has(oid)) continue;
      const is = now.get(oid);
      if (!is)
        throw new FormatError(
          `não dá para promover ${heirId} no lugar de ${baseId}: ${oid} sumiria de ${who} (removido numa base de cima)`,
        );
      for (const key of OVERRIDABLE_KEYS) {
        if (!overrideApplies(was.kind, key) || keep[oid]?.[key] !== undefined) continue;
        const vb = propOf(was, key);
        if (same(vb, propOf(is, key))) continue;
        (ov[oid] ??= {} as ObjectOverride)[key] = (vb === undefined ? defaultFor(was, key) : vb) as never;
      }
    }
    for (const oid of now.keys()) if (!before.has(oid) && !gone.has(oid)) removed.push(oid);
    return { ov, removed };
  };

  let after: SlideLookup = (x) => (x === heirId ? heir : x === baseId ? undefined : lookup(x));
  let fH2 = frameFor(ctx, heirId, after);
  const hLayout = findLayout(ctx, fH.layoutId);
  if (hLayout) {
    // o próprio herdeiro: o layout como ele mostrava (antes) × como mostra agora
    const c = compensate(layoutObjsAt(fH, hLayout), layoutObjsAt(fH2, hLayout), [], {}, new Set(), heirId);
    if (Object.keys(c.ov).length || c.removed.length) {
      const ov = { ...heirOv };
      for (const [oid, x] of Object.entries(c.ov)) ov[oid] = { ...x, ...ov[oid] };
      setPatch(ov, [...new Set([...heirRemoved, ...c.removed])]);
      after = (x) => (x === heirId ? heir : x === baseId ? undefined : lookup(x));
      fH2 = frameFor(ctx, heirId, after);
    }
  }

  // --- os irmãos (compensação) --------------------------------------------------------
  const beforeObjs = mapObjects(fB.stage);
  const afterObjs = mapObjects(fH2.stage);
  const siblings: Slide[] = [];
  for (const did of dependents) {
    if (did === heirId) continue;
    const D = lookup(did);
    if (!D || D.inherits?.from !== baseId) continue;
    const dOv = D.overrides ?? {};
    const dRemoved = new Set(D.removed ?? []);
    const stage = compensate(beforeObjs, afterObjs, fB.stage, dOv, dRemoved, did);
    const dLayoutId = D.layout !== undefined ? D.layout : fB.layoutId;
    const dLayout = findLayout(ctx, dLayoutId);
    const lay = dLayout
      ? compensate(layoutObjsAt(fB, dLayout), layoutObjsAt(fH2, dLayout), dLayout.objects ?? [], dOv, dRemoved, did)
      : { ov: {}, removed: [] };
    const extra = H.objects.map((o) => o.id).filter((x) => !dRemoved.has(x));
    const next: Slide = { ...D, inherits: { from: heirId } };
    const dOwnBg = D.inherits?.ownBackground === true;
    if (dOwnBg) next.inherits = { from: heirId, ownBackground: true };
    else if (!same(fB.background, fH2.background)) {
      next.inherits = { from: heirId, ownBackground: true };
      next.background = fB.background;
    }
    if (D.layout === undefined && fB.layoutId !== fH2.layoutId) next.layout = fB.layoutId;
    const mergedOv: Record<ObjectId, ObjectOverride> = { ...dOv };
    for (const [oid, ov] of Object.entries({ ...stage.ov, ...lay.ov })) mergedOv[oid] = { ...ov, ...dOv[oid] };
    if (Object.keys(mergedOv).length) next.overrides = mergedOv;
    else delete next.overrides;
    const removed = [...new Set([...dRemoved, ...extra, ...stage.removed, ...lay.removed])];
    if (removed.length) next.removed = removed;
    else delete next.removed;
    siblings.push(next);
  }
  // o que o herdeiro não tinha (removera) e agora tem, oculto
  const present = (f: Frame): Set<ObjectId> => {
    const set = idsOf(f.stage);
    if (hLayout) for (const oid of layoutObjsAt(f, hLayout).keys()) set.add(oid);
    return set;
  };
  const was = present(fH);
  const revived = [...present(fH2)].filter((x) => !was.has(x));
  return { heir, siblings, revived };
}

/** Bordas de um objeto do palco resolvido (pt do palco), ou `null`. Útil para o editor e o balão. */
export function stageBounds(objects: readonly SceneObject[], id: ObjectId): Rect | null {
  const found = findWithAncestors(objects, id);
  return found ? worldBounds(found) : null;
}
