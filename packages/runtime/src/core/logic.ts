/**
 * Lógica da F6 no NÚCLEO (puro: sem DOM nem Node; testável no Node) — FORMATO §5.9 (normativo) e
 * `docs/F6_DESENHO.md` §D3. Dono: L02. O jogo do navegador (`dom/game-runtime.ts`) só liga isto ao relógio,
 * às listas e à navegação.
 *
 * REGRAS (`Watch`; na interface "Regras do Slide" / "Regras do Capítulo"):
 * 1. Mudanças por DIFERENÇA, nunca por instrumentação das escritas: `ChangeTracker` compara um instantâneo
 *    RASO de `state.vars` (valores TROCADOS, nunca mutados — o modo dev congela as listas para provar) e
 *    três versões: a do MUNDO (`worldVersion`, que `writeWorld` soma), a dos VISITADOS (referência +
 *    tamanho) e a do PERFIL (`setFlag`/`completeChapter` — o jogo soma). Toda escrita conta, de onde vier
 *    (ações, campo de texto, `ctx.vars.set`, `setVar` do modo dev, correções do save).
 * 2. Pontos de avaliação (`LogicHooks` no intérprete + `LogicSession` no jogo): (i) FIM de cada lista de
 *    nível mais alto — as ações da regra são ACRESCENTADAS ao fim da lista que terminou (o MESMO acumulador
 *    de navegação: "vale a última", com aviso); (ii) ANTES de cada suspensão (`wait`, `message` modal,
 *    `prompt`, `save`, `runScript`, `startModule`, `challenge`) — a regra roda como lista PRÓPRIA e, se ela
 *    navegar, a lista suspensa é ABORTADA; (iii) no ABORTO da lista: as mudanças NÃO se perdem — ficam no
 *    conjunto global e a entrada seguinte as consome (quem abortou a lista é uma navegação em andamento:
 *    uma regra que navegasse ali seria descartada); (iv) fim de cada quadro de módulo que mudou variável
 *    (e, pelo mesmo caminho, a escrita do campo de texto e o `setVar` do modo dev); (v) a ENTRADA do slide,
 *    depois da linha de base.
 * 3. O conjunto de mudanças é GLOBAL (um por partida) e o 1º ponto que vier o consome: duas listas em
 *    paralelo não perdem nem repetem disparo. Durante uma navegação (transição) a avaliação espera a
 *    entrada (o ponto (v) consome).
 * 4. Candidatas = regras cujas DEPENDÊNCIAS cruzam as mudanças (`vars`; senão as variáveis livres do
 *    `when`; `visible()`/`textOf()` = mundo + qualquer variável + posição — a base do objeto pode ter
 *    `visibleWhen`; `visited()` = visitados; F8.14: `here()`/`times()`/`chosen()` = passagem (`passage.ts#passageVersion`);
 *    `flag()`/`completed()` = perfil; F8.04: `hasSave()` = o índice de saves (`LogicSessionEnv.hasSave`; sem ele,
 *    sempre candidata — como antes); `slide()`/`chapter()` = posição). Ordem: as do CAPÍTULO (na ordem do array) e depois as do SLIDE.
 * 5. Disparo: com `vars` = algum valor mudou (`valuesEqual` falso) E `when` (se houver) verdadeira; só
 *    `when` = SUBIDA (falsa na última avaliação → verdadeira agora); não repete enquanto continua verdadeira.
 *    `when` que FALHA ao avaliar conta como falsa (registrada 1× por regra).
 * 6. Cascata: as mudanças feitas pelas regras são reavaliadas (`Cascade`: rodadas compartilhadas também
 *    pelas suspensões DENTRO das ações das regras) até `RUNTIME_CONFIG.watchCascadeLimit` rodadas; cada regra
 *    dispara no máximo 1× por cascata; estourou = para e registra ERRO.
 * 7. Linha de base SEM disparo: regras do SLIDE na entrada (antes do `onEnter`, que PODE disparar); do
 *    CAPÍTULO em `startChapter`, `newGame`, `load`, `retry`, no começo e no 1º slide de outro capítulo
 *    (`fresh`: descarta as mudanças pendentes). Carregar um save NÃO dispara. No ponto (v) a 1ª rodada só
 *    olha as regras do CAPÍTULO (as do slide acabaram de ganhar a linha de base); a cascata, todas.
 * 8. Na sobreposição de pausa as regras do capítulo e do slide de baixo rodam (navegação de uma regra ali
 *    fecha a pausa — é o jogo quem aplica). O slide do HUD e o `pauseSlide` não têm regras próprias.
 *
 * TEMPORIZADORES (`SlideTimer`, `TimerRunner`): relógio do JOGO desde o fim da transição de entrada (o mesmo
 * instante do `advance.afterMs`); `repeat` reagenda a partir do disparo AGENDADO e NÃO dispara enquanto a
 * lista anterior DELE ainda roda; sem `repeat`, uma vez. `when` é avaliada a cada disparo pelo jogo (falsa =
 * esse disparo não roda). Sair do slide cancela (o jogo descarta o `TimerRunner`).
 *
 * "MOSTRAR NA SEQUÊNCIA SÓ QUANDO…" (`showWhen`, cópia em `Section.conditional`): `sequenceSkip` dá o
 * predicado `skip` do `resolveSequential` (format) avaliando a cópia no estado ATUAL; condição que falha =
 * registrada e o slide NÃO é pulado (`conditionalSkip`).
 */
import {
  calledFunctions,
  compileExpr,
  conditionalSkip,
  freeIdentifiers,
  isTruthy,
  type Action,
  type Chapter,
  type CompiledExpr,
  type EvalContext,
  type ExprSource,
  type ExprValue,
  type JsonObject,
  type JsonValue,
  type PassageState,
  type Project,
  type ProjectIndex,
  type Slide,
  type SlideId,
  type SlideTimer,
  type Watch,
  type WorldState,
} from '@vnbobo/format';
import { RUNTIME_CONFIG } from './config.ts';
import { passageVersion } from './passage.ts';
import type { GameState } from './state.ts';
import { worldVersion } from './state.ts';

// ---------------------------------------------------------------------------
// Mudanças por diferença
// ---------------------------------------------------------------------------

/** O que mudou desde o último ponto de avaliação. */
export interface ChangeSet {
  /** Variáveis cujo valor mudou (`valuesEqual` falso). */
  readonly vars: ReadonlySet<string>;
  /** Mundo (`show`/`hide`/`setText`/`setImage`/`setPos`) ou um mundo novo. */
  readonly world: boolean;
  /** Visitados (`visited()`). */
  readonly visited: boolean;
  /** Perfil do jogador (`flag()`/`completed()`). */
  readonly profile: boolean;
  /** Slide/capítulo atual (`slide()`/`chapter()`). */
  readonly position: boolean;
  /** F8.14: a passagem (`here()`/`times()`/`chosen()`) — entrada contada, escolha, passagem nova ou restaurada. */
  readonly passage?: boolean;
  /** F8.04: o valor de `hasSave()` mudou (o 1º save gravado, o último apagado). */
  readonly saves?: boolean;
}

export const NO_CHANGES: ChangeSet = Object.freeze({
  vars: new Set<string>(),
  world: false,
  visited: false,
  profile: false,
  position: false,
  passage: false,
  saves: false,
});

export function hasChanges(c: ChangeSet): boolean {
  return c.vars.size > 0 || c.world || c.visited || c.profile || c.position || c.passage === true || c.saves === true;
}

/** Versões que moram fora do estado (o jogo soma a do perfil a cada `setFlag`/`completeChapter`). */
export interface LogicVersions {
  profile: number;
  /** F8.04: o valor de `hasSave()` agora (ausente = o jogo não informa: a dependência não é rastreada). */
  saves?: boolean;
}

interface Snapshot {
  vars: Record<string, JsonValue>;
  world: WorldState;
  worldVersion: number;
  visited: readonly SlideId[];
  visitedLength: number;
  profile: number;
  slide: SlideId;
  chapter: string;
  /** F8.14: a passagem (objeto + versão — `passageVersion`). */
  passage: PassageState | null;
  passageVersion: number;
  /** F8.04: `hasSave()` (`LogicVersions.saves`). */
  saves: boolean | undefined;
}

/** Igualdade de JSON (listas e objetos por valor). */
export function jsonEqual(a: JsonValue | undefined, b: JsonValue | undefined): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!jsonEqual(a[i], b[i])) return false;
    return true;
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a);
    const kb = Object.keys(b as JsonObject);
    if (ka.length !== kb.length) return false;
    for (const k of ka) if (!jsonEqual((a as JsonObject)[k], (b as JsonObject)[k])) return false;
    return true;
  }
  return false;
}

/**
 * Instantâneo + diferença do estado (regra 1 do topo). `take` CONSOME: devolve o que mudou desde o último
 * instantâneo e passa a valer o de agora. Sem instantâneo (começo, `invalidate`) = nada mudou.
 */
export class ChangeTracker {
  private snap: Snapshot | null = null;
  /** Modo dev: congela as listas guardadas nas variáveis (uma mutação no lugar lança — prova a regra 1). */
  freeze = false;

  /** Linha de base: o estado de agora, sem mudanças pendentes. */
  reset(state: GameState, v: LogicVersions): void {
    this.snap = this.capture(state, v);
  }

  /** Esquece o instantâneo (o próximo `take` só captura). Custo zero enquanto nenhuma regra vale. */
  invalidate(): void {
    this.snap = null;
  }

  get valid(): boolean {
    return this.snap !== null;
  }

  /** O que mudou desde o último instantâneo — e o de agora passa a valer (consome). */
  take(state: GameState, v: LogicVersions): ChangeSet {
    const prev = this.snap;
    const cur = this.capture(state, v);
    this.snap = cur;
    return prev ? diffSnapshots(prev, cur) : NO_CHANGES;
  }

  /** O que mudou, SEM consumir. */
  peek(state: GameState, v: LogicVersions): ChangeSet {
    return this.snap ? diffSnapshots(this.snap, this.capture(state, v, false)) : NO_CHANGES;
  }

  private capture(state: GameState, v: LogicVersions, freeze = this.freeze): Snapshot {
    const vars = { ...state.vars };
    if (freeze)
      for (const val of Object.values(vars)) if (Array.isArray(val) && !Object.isFrozen(val)) Object.freeze(val);
    const pv = passageVersion(state);
    return {
      vars,
      world: state.world,
      worldVersion: worldVersion(state.world),
      visited: state.visited,
      visitedLength: state.visited.length,
      profile: v.profile,
      slide: state.slideId,
      chapter: state.chapterId,
      passage: pv.ref,
      passageVersion: pv.version,
      saves: v.saves,
    };
  }
}

function diffSnapshots(a: Snapshot, b: Snapshot): ChangeSet {
  let vars: Set<string> | null = null;
  for (const k of Object.keys(b.vars)) {
    const x = a.vars[k];
    const y = b.vars[k];
    if (x !== y && !jsonEqual(x, y)) (vars ??= new Set()).add(k);
  }
  for (const k of Object.keys(a.vars)) if (!Object.hasOwn(b.vars, k)) (vars ??= new Set()).add(k);
  const world = a.world !== b.world || a.worldVersion !== b.worldVersion;
  const visited = a.visited !== b.visited || a.visitedLength !== b.visitedLength;
  const profile = a.profile !== b.profile;
  const position = a.slide !== b.slide || a.chapter !== b.chapter;
  const passage = a.passage !== b.passage || a.passageVersion !== b.passageVersion;
  const saves = a.saves !== b.saves;
  if (!vars && !world && !visited && !profile && !position && !passage && !saves) return NO_CHANGES;
  return { vars: vars ?? NO_CHANGES.vars, world, visited, profile, position, passage, saves };
}

// ---------------------------------------------------------------------------
// Dependências e regras ativas
// ---------------------------------------------------------------------------

/** Do que uma regra depende (regra 4 do topo). */
export interface WatchDeps {
  readonly vars: ReadonlySet<string>;
  /** Qualquer variável (`visible()`/`textOf()`: a base do objeto pode ter `visibleWhen`). */
  readonly anyVar: boolean;
  readonly world: boolean;
  readonly visited: boolean;
  readonly profile: boolean;
  readonly position: boolean;
  /** F8.14: `here()`/`times()`/`chosen()` (a passagem). */
  readonly passage?: boolean;
  /** F8.04: `hasSave()` (o índice de saves). */
  readonly saves?: boolean;
  /** Função desconhecida (ou expressão inválida): sempre candidata. */
  readonly always: boolean;
}

const NEVER: WatchDeps = Object.freeze({
  vars: new Set<string>(),
  anyVar: false,
  world: false,
  visited: false,
  profile: false,
  position: false,
  passage: false,
  saves: false,
  always: false,
});

/** Funções sem dependência de estado que muda (embutidas e `table` — tabelas são só leitura). */
const STATIC_FUNCTIONS = new Set(['table']);

const depsMemo = new WeakMap<Watch, WatchDeps>();

/** Dependências de uma expressão (para `Watch.when` e `Advance.when`). */
export function exprDeps(source: ExprSource): WatchDeps {
  let ast;
  try {
    ast = compiled(source).ast;
  } catch {
    return { ...NEVER, always: true };
  }
  const vars = new Set(freeIdentifiers(ast));
  let anyVar = false;
  let world = false;
  let visited = false;
  let profile = false;
  let position = false;
  let passage = false;
  let saves = false;
  let always = false;
  for (const fn of calledFunctions(ast)) {
    switch (fn) {
      case 'visible':
      case 'textOf':
        world = true;
        anyVar = true;
        position = true;
        break;
      case 'visited':
        visited = true;
        break;
      case 'flag':
      case 'completed':
        profile = true;
        break;
      case 'slide':
      case 'chapter':
        position = true;
        break;
      // F8.14: as funções de passagem dependem só dela (`passageVersion` muda a cada entrada contada e escolha)
      case 'here':
      case 'times':
      case 'chosen':
        passage = true;
        break;
      // F8.04: `hasSave()` depende só do índice de saves (o 1º gravado, o último apagado — `LogicVersions.saves`)
      case 'hasSave':
        saves = true;
        break;
      case 'slideTime':
      case 'rand':
        // fora do contexto `trigger` (o validador recusa): sempre candidata, para nunca "travar" calada
        always = true;
        break;
      default:
        if (!STATIC_FUNCTIONS.has(fn) && !BUILTIN_PURE.test(fn)) always = true;
    }
  }
  return { vars, anyVar, world, visited, profile, position, passage, saves, always };
}

/** Funções embutidas puras da linguagem (`expr/eval.ts`): não dependem de estado (W15: + `left`/`slice`; F8: + `join`). */
const BUILTIN_PURE =
  /^(abs|ceil|floor|round|trunc|sign|sqrt|exp|ln|log10|sin|cos|tan|asin|acos|atan|sinh|cosh|tanh|deg|rad|atan2|min|max|clamp|int|num|str|bool|len|lower|upper|trim|contains|startsWith|endsWith|has|count|indexOf|at|left|slice|join)$/;

/** Dependências de uma regra: `vars` (se houver) — senão as do `when`. */
export function watchDeps(w: Watch): WatchDeps {
  let d = depsMemo.get(w);
  if (!d) {
    if (w.vars && w.vars.length) d = { ...NEVER, vars: new Set(w.vars) };
    else if (w.when !== undefined) d = exprDeps(w.when);
    else d = NEVER;
    depsMemo.set(w, d);
  }
  return d;
}

/** As mudanças cruzam as dependências? */
export function crosses(d: WatchDeps, c: ChangeSet): boolean {
  if (d.always) return hasChanges(c);
  if (d.anyVar && c.vars.size > 0) return true;
  if (d.world && c.world) return true;
  if (d.visited && c.visited) return true;
  if (d.profile && c.profile) return true;
  if (d.position && c.position) return true;
  if (d.passage === true && c.passage === true) return true;
  if (d.saves === true && c.saves === true) return true;
  if (c.vars.size > 0) for (const v of d.vars) if (c.vars.has(v)) return true;
  return false;
}

/** Uma regra que vale agora (do capítulo ou do slide). */
export interface ActiveWatch {
  /** `chapter:<capítulo>:<id>` / `slide:<slide>:<id>` (último valor, cascata). */
  readonly key: string;
  readonly owner: 'chapter' | 'slide';
  /** Capítulo ou slide dono. */
  readonly ownerId: string;
  readonly watch: Watch;
  readonly deps: WatchDeps;
  /** Site das ações (`chapter.watch:<id>` / `slide.watch:<id>`). */
  readonly site: string;
}

const chapterWatchMemo = new WeakMap<readonly Watch[], ActiveWatch[]>();
const slideWatchMemo = new WeakMap<readonly Watch[], { slide: SlideId; list: ActiveWatch[] }>();

function wrapWatches(owner: 'chapter' | 'slide', ownerId: string, watches: readonly Watch[]): ActiveWatch[] {
  return watches.map((w) => ({
    key: `${owner}:${ownerId}:${w.id}`,
    owner,
    ownerId,
    watch: w,
    deps: watchDeps(w),
    site: `${owner}.watch:${w.id}`,
  }));
}

/** Regras do capítulo (na ordem do array). Memorizadas pelo array. */
export function chapterWatches(chapter: Pick<Chapter, 'id' | 'watches'> | undefined): readonly ActiveWatch[] {
  const list = chapter?.watches;
  if (!chapter || !list || !list.length) return [];
  let out = chapterWatchMemo.get(list);
  if (!out) {
    out = wrapWatches('chapter', chapter.id, list);
    chapterWatchMemo.set(list, out);
  }
  return out;
}

/** Regras do slide (na ordem do array). Memorizadas pelo array. */
export function slideWatches(slide: Pick<Slide, 'id' | 'watches'> | null | undefined): readonly ActiveWatch[] {
  const list = slide?.watches;
  if (!slide || !list || !list.length) return [];
  let memo = slideWatchMemo.get(list);
  if (!memo || memo.slide !== slide.id) {
    memo = { slide: slide.id, list: wrapWatches('slide', slide.id, list) };
    slideWatchMemo.set(list, memo);
  }
  return memo.list;
}

// ---------------------------------------------------------------------------
// Expressões (cache próprio: as condições rodam a cada ponto)
// ---------------------------------------------------------------------------

const CACHE_LIMIT = 4096;
const exprCache = new Map<string, CompiledExpr | Error>();

function compiled(source: ExprSource): CompiledExpr {
  let c = exprCache.get(source);
  if (c === undefined) {
    try {
      c = compileExpr(source);
    } catch (e) {
      c = e instanceof Error ? e : new Error(String(e));
    }
    if (exprCache.size >= CACHE_LIMIT) exprCache.clear();
    exprCache.set(source, c);
  }
  if (c instanceof Error) throw c;
  return c;
}

/** Avalia uma condição (lança se for inválida ou falhar). */
export function testCondition(source: ExprSource, ctx: EvalContext): boolean {
  return isTruthy(compiled(source).evaluate(ctx));
}

/** Valores AGORA das variáveis livres de uma expressão (o "agora 2" do painel F2). */
export function conditionNow(source: ExprSource, ctx: EvalContext): JsonObject {
  const out: JsonObject = {};
  let ids = idsCache.get(source);
  if (ids === undefined) {
    try {
      ids = freeIdentifiers(compiled(source).ast);
    } catch {
      ids = [];
    }
    if (idsCache.size >= CACHE_LIMIT) idsCache.clear();
    idsCache.set(source, ids);
  }
  for (const id of ids) {
    const v = ctx.get(id);
    if (v !== undefined) out[id] = toJson(v);
  }
  return out;
}

/** Variáveis livres de cada condição (o "agora" do evento sai a cada avaliação falsa). */
const idsCache = new Map<string, readonly string[]>();

function toJson(v: ExprValue): JsonValue {
  return Array.isArray(v) ? (v as readonly ExprValue[]).map(toJson) : (v as JsonValue);
}

// ---------------------------------------------------------------------------
// Pontos de avaliação no intérprete (`ActionContext.logic`)
// ---------------------------------------------------------------------------

/**
 * Uma CASCATA de regras (regra 6 do topo). Compartilhada pelos pontos de avaliação que acontecem DENTRO das
 * ações das regras (as suspensões delas e o fim das listas próprias): as rodadas somam e cada regra dispara
 * no máximo 1× nela.
 */
export interface Cascade {
  readonly fired: Set<string>;
  rounds: number;
  /** Já registrou o estouro (um erro por cascata). */
  overflowed: boolean;
}

export function newCascade(): Cascade {
  return { fired: new Set(), rounds: 0, overflowed: false };
}

/**
 * Os pontos de avaliação vistos pelo intérprete (`runActions`). Ausente = sem lógica da F6 (custo zero para
 * os jogos sem regras).
 */
export interface LogicHooks {
  /**
   * Ponto (i): fim da lista de nível mais alto. `append` roda as ações de uma regra NO FIM da lista (o MESMO
   * acumulador de navegação), dentro da cascata dada.
   */
  listEnd(
    cascade: Cascade | null,
    append: (actions: readonly Action[], site: string, cascade: Cascade) => Promise<void>,
  ): Promise<void>;
  /** Ponto (ii): antes de uma suspensão. `true` = uma regra navegou: a lista suspensa é ABORTADA. */
  beforeSuspend(cascade: Cascade | null): Promise<boolean>;
  /** Ponto (iii): a lista foi abortada (as mudanças ficam pendentes para a entrada seguinte). */
  aborted(cascade: Cascade | null): void;
}

// ---------------------------------------------------------------------------
// Sessão (o orquestrador puro dos pontos de avaliação)
// ---------------------------------------------------------------------------

/** Evento de lógica (o jogo o publica como `GameEvent 'trigger'`; o painel F2 e o Console leem). */
export interface LogicEvent {
  /** ID da regra/temporizador; `advance` = "Só deixar avançar quando…". */
  id: string;
  kind: 'watch' | 'timer' | 'advance';
  owner: 'chapter' | 'slide';
  /** Capítulo ou slide dono. */
  ownerId: string;
  /** `true` = disparou agora; `false` = avaliada FALSA (o que ela espera em `waiting`/`now`). */
  fired: boolean;
  waiting?: ExprSource;
  now?: JsonObject;
}

/** Navegação pedida por uma regra numa lista PRÓPRIA (o jogo aplica — o mesmo tipo do intérprete). */
export type RuleNavigation = unknown;

/** O que a sessão pede ao jogo (no navegador: `GameRuntime`; nos testes: um falso). */
export interface LogicSessionEnv<Nav = RuleNavigation> {
  /** O projeto ATUAL (uma versão nova publicada no meio do jogo troca — R1 da F7). */
  project(): Pick<Project, 'chapters'>;
  /** Estado VIVO. */
  state(): GameState;
  /** Slide atual (o de BAIXO, com a pausa aberta) — o dono das Regras do Slide; `null` = nenhum. */
  slide(): Slide | null;
  /** Contexto de expressões do slide atual. */
  evalContext(): EvalContext;
  /** Versão do perfil (o jogo soma em `setFlag`/`completeChapter`). */
  profileVersion(): number;
  /**
   * F8.04: `hasSave()` agora (o índice SÍNCRONO de saves — `dom/saves.ts`). Ausente = a dependência de `hasSave()` não
   * é rastreada e a regra que a usa é candidata a QUALQUER mudança (o comportamento de antes, nunca "trava" calada).
   */
  hasSave?(): boolean;
  /** Uma navegação está em andamento (a avaliação espera a entrada — ponto (v)). */
  busy(): boolean;
  /**
   * Roda as ações de UMA regra como lista de NÍVEL MAIS ALTO própria (acumulador próprio), dentro da cascata:
   * devolve a navegação pedida, SEM aplicar.
   */
  runOwn(actions: readonly Action[], site: string, cascade: Cascade): Promise<Nav | null>;
  /** Aplica a navegação pedida pelas regras de um ponto (ii)–(v). */
  navigate(nav: Nav): Promise<void>;
  log(level: 'debug' | 'info' | 'warn' | 'error', message: string, data?: JsonObject): void;
  emit?(e: LogicEvent): void;
  /**
   * Modo de depuração (o modo dev do jogo: a prévia do editor, `?dev=1`): só com ele sai o evento "esperando" de
   * cada regra avaliada FALSA (o painel F2 e o Console) — no jogo publicado ele custaria um evento por regra a cada
   * mudança. Os disparos (`fired`) e o "Só deixar avançar quando…" segurando o avanço saem sempre.
   */
  debug?: boolean;
  /** Rodadas máximas de uma cascata (padrão `RUNTIME_CONFIG.watchCascadeLimit`). */
  cascadeLimit?: number;
}

/**
 * Os pontos de avaliação das regras (FORMATO §5.9.2) — o MESMO código no jogo e nos testes do núcleo. O jogo
 * passa `hooks` ao intérprete (`ActionContext.logic`) só enquanto houver regra valendo (`active`).
 */
export class LogicSession<Nav = RuleNavigation> {
  readonly tracker = new ChangeTracker();
  /** Último valor do `when` de cada regra (subida). */
  private readonly last = new Map<string, boolean>();
  /** Regras/condições que falharam ao avaliar (registro 1×). */
  private readonly failed = new Set<string>();
  readonly hooks: LogicHooks;
  private readonly env: LogicSessionEnv<Nav>;

  constructor(env: LogicSessionEnv<Nav>) {
    this.env = env;
    this.hooks = {
      listEnd: (cascade, append) => this.listEnd(cascade, append),
      beforeSuspend: (cascade) => this.ownPoint(cascade ?? newCascade()),
      aborted: () => undefined,
    };
  }

  private versions(): LogicVersions {
    const v: LogicVersions = { profile: this.env.profileVersion() };
    if (this.env.hasSave) v.saves = this.env.hasSave();
    return v;
  }

  /** As dependências da regra; `hasSave()` sem o índice informado (`env.hasSave`) = sempre candidata. */
  private depsOf(w: ActiveWatch): WatchDeps {
    return w.deps.saves === true && !this.env.hasSave ? { ...w.deps, always: true } : w.deps;
  }

  private chapter(): Chapter | undefined {
    const id = this.env.state().chapterId;
    return this.env.project().chapters.find((c) => c.id === id);
  }

  /** Regras valendo agora, na ordem (capítulo → slide). */
  watches(): readonly ActiveWatch[] {
    const ch = chapterWatches(this.chapter());
    const sl = slideWatches(this.env.slide());
    if (!sl.length) return ch;
    if (!ch.length) return sl;
    // a lista capítulo → slide é a mesma enquanto os dois arrays não mudam (avaliada a cada ponto)
    const m = this.joined;
    if (m && m.ch === ch && m.sl === sl) return m.list;
    const list = [...ch, ...sl];
    this.joined = { ch, sl, list };
    return list;
  }

  private joined: { ch: readonly ActiveWatch[]; sl: readonly ActiveWatch[]; list: readonly ActiveWatch[] } | null =
    null;

  /** Alguma regra vale agora? (sem regra: os ganchos nem entram no intérprete) */
  get active(): boolean {
    return chapterWatches(this.chapter()).length > 0 || slideWatches(this.env.slide()).length > 0;
  }

  // ---- avaliação ----

  /** `when` no estado atual; falha = falsa (registrada 1×). */
  private test(key: string, source: ExprSource): boolean {
    try {
      return testCondition(source, this.env.evalContext());
    } catch (e) {
      if (!this.failed.has(key)) {
        this.failed.add(key);
        this.env.log('warn', `condição da regra ${key} falhou (tratada como falsa): ${errorText(e)}`, {
          rule: key,
          when: source,
        });
      }
      return false;
    }
  }

  /** Linha de base de uma lista de regras: o `when` de agora vira o "último valor" (sem disparo). */
  private baselineOf(list: readonly ActiveWatch[]): void {
    for (const w of list) if (w.watch.when !== undefined) this.last.set(w.key, this.test(w.key, w.watch.when));
  }

  /** Regras que disparam com estas mudanças (decisão SÍNCRONA — regra 5 do topo). */
  private select(
    list: readonly ActiveWatch[],
    changes: ChangeSet,
    cascade: Cascade,
    only?: 'chapter',
  ): { fire: ActiveWatch[]; waiting: ActiveWatch[] } {
    const fire: ActiveWatch[] = [];
    const waiting: ActiveWatch[] = [];
    for (const w of list) {
      if (only && w.owner !== only) continue;
      if (!crosses(this.depsOf(w), changes)) continue;
      const when = w.watch.when;
      if (w.watch.vars && w.watch.vars.length) {
        const ok = when === undefined ? true : this.test(w.key, when);
        if (when !== undefined) this.last.set(w.key, ok);
        if (ok) {
          if (!cascade.fired.has(w.key)) fire.push(w);
        } else waiting.push(w);
      } else if (when !== undefined) {
        const now = this.test(w.key, when);
        const before = this.last.get(w.key) ?? false;
        this.last.set(w.key, now);
        if (now && !before) {
          if (!cascade.fired.has(w.key)) fire.push(w);
        } else if (!now) waiting.push(w);
      }
    }
    return { fire, waiting };
  }

  private emitWaiting(list: readonly ActiveWatch[]): void {
    const emit = this.env.emit;
    if (!emit || !this.env.debug || !list.length) return;
    const ctx = this.env.evalContext();
    for (const w of list) {
      const e: LogicEvent = { id: w.watch.id, kind: 'watch', owner: w.owner, ownerId: w.ownerId, fired: false };
      if (w.watch.when !== undefined) {
        e.waiting = w.watch.when;
        e.now = conditionNow(w.watch.when, ctx);
      }
      emit(e);
    }
  }

  /**
   * O laço da cascata (regra 6): consome as mudanças, decide quem dispara, roda (`exec`) e repete com as
   * mudanças das regras. `only` vale só para a 1ª rodada (o ponto (v)). `true` = `exec` mandou parar.
   */
  private async cascade(
    cascade: Cascade,
    exec: (fire: readonly ActiveWatch[]) => Promise<boolean>,
    only?: 'chapter',
  ): Promise<boolean> {
    const limit = this.env.cascadeLimit ?? RUNTIME_CONFIG.watchCascadeLimit;
    let first = true;
    for (;;) {
      const changes = this.tracker.take(this.env.state(), this.versions());
      if (!hasChanges(changes)) return false;
      const sel = this.select(this.watches(), changes, cascade, first ? only : undefined);
      first = false;
      this.emitWaiting(sel.waiting);
      if (!sel.fire.length) return false;
      if (cascade.rounds >= limit) {
        if (!cascade.overflowed) {
          cascade.overflowed = true;
          this.env.log(
            'error',
            `cascata de regras passou de ${limit} rodadas: parou (${sel.fire.map((w) => w.key).join(', ')} não dispararam)`,
            { rules: sel.fire.map((w) => w.key) },
          );
        }
        return false;
      }
      cascade.rounds++;
      for (const w of sel.fire) {
        cascade.fired.add(w.key);
        this.env.emit?.({ id: w.watch.id, kind: 'watch', owner: w.owner, ownerId: w.ownerId, fired: true });
      }
      if (await exec(sel.fire)) return true;
    }
  }

  /** Ponto (i): as ações das regras no FIM da lista (o mesmo acumulador). */
  private async listEnd(
    cascade: Cascade | null,
    append: (actions: readonly Action[], site: string, cascade: Cascade) => Promise<void>,
  ): Promise<void> {
    if (this.env.busy() || !this.active) return;
    const c = cascade ?? newCascade();
    await this.cascade(c, async (fire) => {
      for (const w of fire) await append(w.watch.actions, w.site, c);
      return false;
    });
  }

  /**
   * Pontos (ii), (iv), (v) e os extras: as regras rodam como listas PRÓPRIAS (cada uma com o seu
   * acumulador); a navegação pedida (vale a última, com aviso) é aplicada no fim. `true` = navegou.
   */
  private async ownPoint(cascade: Cascade, only?: 'chapter'): Promise<boolean> {
    if (this.env.busy() || !this.active) return false;
    let nav: Nav | null = null;
    await this.cascade(
      cascade,
      async (fire) => {
        for (const w of fire) {
          const r = await this.env.runOwn(w.watch.actions, w.site, cascade);
          if (r !== null) {
            if (nav !== null)
              this.env.log('warn', `mais de uma regra navegou no mesmo ponto: vale a última (${w.key})`);
            nav = r;
          }
        }
        return false;
      },
      only,
    );
    if (nav === null) return false;
    await this.env.navigate(nav);
    return true;
  }

  // ---- ciclo do slide ----

  /**
   * Entrada de um slide (depois de `enterSlide`, ANTES do `onEnter`). `fresh` = `newGame`/`startChapter`/
   * `load`/`retry`/começo/outro capítulo: linha de base de TODAS as regras e as mudanças pendentes são
   * descartadas (carregar não dispara). Senão: linha de base das regras do SLIDE e o ponto (v) — a 1ª rodada só
   * com as do capítulo. `true` = uma regra navegou.
   */
  async enter(fresh: boolean): Promise<boolean> {
    // as regras do slide anterior saem (o último valor delas não vale mais)
    for (const k of [...this.last.keys()]) if (k.startsWith('slide:')) this.last.delete(k);
    if (!this.active) {
      this.tracker.invalidate();
      return false;
    }
    if (fresh) {
      this.last.clear();
      this.tracker.reset(this.env.state(), this.versions());
      this.baselineOf(this.watches());
      return false;
    }
    this.baselineOf(slideWatches(this.env.slide()));
    if (!this.tracker.valid) {
      // a lógica acabou de passar a valer (vinha de slides sem regras): o ponto (v) não tem o que olhar
      this.tracker.reset(this.env.state(), this.versions());
      return false;
    }
    return this.ownPoint(newCascade(), 'chapter');
  }

  /**
   * W17 (codigo-08): linha de base de TODAS as regras SEM ser uma entrada — a troca de versão no meio da partida
   * (`Game.adoptProject`) segue as regras do carregar, e carregar não dispara. Sem isto o rastreador via a variável
   * RENOMEADA (`ouro` → `moedas`, `aliases`) "aparecer" no ponto seguinte e a regra "Quando moedas mudar" disparava
   * sem o jogador mexer em nada.
   */
  rebaseline(): void {
    if (!this.active) {
      this.tracker.invalidate();
      return;
    }
    this.last.clear();
    this.tracker.reset(this.env.state(), this.versions());
    this.baselineOf(this.watches());
  }

  /**
   * Ponto (iv) e as escritas fora de lista (campo de texto sem ação, `setVar` do modo dev): avalia as
   * mudanças pendentes como listas próprias. `true` = uma regra navegou.
   */
  changed(cascade?: Cascade): Promise<boolean> {
    return this.ownPoint(cascade ?? newCascade());
  }

  /**
   * "Só deixar avançar quando…" (`Advance.when`): falsa = espera; `emit` = sai o evento com o que ela espera
   * (o jogo consulta a cada quadro, calado, enquanto o auto-avanço espera).
   */
  advanceOpen(slide: Slide, emit = true): boolean {
    const when = slide.advance.when;
    if (when === undefined) return true;
    const key = `advance:${slide.id}`;
    let ok: boolean;
    try {
      ok = testCondition(when, this.env.evalContext());
    } catch (e) {
      // condição quebrada não prende o jogador (DIRECAO #20: registra e ignora)
      if (!this.failed.has(key)) {
        this.failed.add(key);
        this.env.log('warn', `"Só deixar avançar quando…" de ${slide.id} falhou (avanço liberado): ${errorText(e)}`, {
          slide: slide.id,
          when,
        });
      }
      return true;
    }
    if (!ok && emit)
      this.env.emit?.({
        id: 'advance',
        kind: 'advance',
        owner: 'slide',
        ownerId: slide.id,
        fired: false,
        waiting: when,
        now: conditionNow(when, this.env.evalContext()),
      });
    return ok;
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------------------
// Temporizadores
// ---------------------------------------------------------------------------

interface TimerState {
  readonly timer: SlideTimer;
  due: number;
  done: boolean;
  running: number;
}

/**
 * Agenda dos temporizadores de UM slide (FORMATO §5.9.1). `t` = ms no relógio do JOGO desde o fim da
 * transição de entrada. Um disparo por quadro por temporizador; com `repeat`, o próximo é o PRÓXIMO horário
 * agendado depois de `t` (sem empilhar quando o jogo engasga) e nenhum disparo acontece enquanto a lista
 * anterior dele roda (`begin`/`end`).
 */
export class TimerRunner {
  private readonly states: TimerState[];

  constructor(timers: readonly SlideTimer[]) {
    this.states = timers
      .filter((t) => Number.isFinite(t.afterMs) && t.afterMs > 0)
      .map((timer) => ({ timer, due: timer.afterMs, done: false, running: 0 }));
  }

  get size(): number {
    return this.states.length;
  }

  /** Os que disparam em `t` (a agenda já anda; quem chama roda as ações, `begin`/`end` em volta). */
  due(t: number): SlideTimer[] {
    const out: SlideTimer[] = [];
    for (const s of this.states) {
      if (s.done || t < s.due) continue;
      const p = s.timer.afterMs;
      if (!s.timer.repeat) {
        s.done = true;
        out.push(s.timer);
        continue;
      }
      const skipped = s.running > 0;
      // próximo horário da grade (afterMs, 2·afterMs…) depois de `t`
      s.due += p * Math.max(1, Math.floor((t - s.due) / p) + 1);
      if (!skipped) out.push(s.timer);
    }
    return out;
  }

  begin(id: string): void {
    const s = this.states.find((x) => x.timer.id === id);
    if (s) s.running++;
  }

  end(id: string): void {
    const s = this.states.find((x) => x.timer.id === id);
    if (s && s.running > 0) s.running--;
  }

  /** Lista anterior do temporizador ainda roda? */
  running(id: string): boolean {
    return (this.states.find((x) => x.timer.id === id)?.running ?? 0) > 0;
  }
}

// ---------------------------------------------------------------------------
// "Mostrar na sequência só quando…" e o HUD
// ---------------------------------------------------------------------------

/**
 * O `skip` do `resolveSequential` (FORMATO §5.9.3) para o estado de agora: a cópia `Section.conditional`
 * avaliada no contexto dado; condição que FALHA = registrada (1× por slide) e o slide NÃO é pulado.
 * `undefined` quando o projeto não tem nenhum `showWhen` (custo zero).
 */
export function sequenceSkip(
  index: ProjectIndex,
  ctx: () => EvalContext,
  log?: (message: string, data: JsonObject) => void,
): ((id: SlideId) => boolean) | undefined {
  if (index.conditional.size === 0) return undefined;
  const failed = new Set<string>();
  return conditionalSkip(index, (cond) => {
    try {
      return testCondition(cond, ctx());
    } catch (e) {
      if (!failed.has(cond)) {
        failed.add(cond);
        log?.(`"Mostrar na sequência só quando…" falhou (o slide NÃO é pulado): ${errorText(e)}`, { when: cond });
      }
      return true;
    }
  });
}

/**
 * O HUD do capítulo aparece neste slide? (FORMATO §5.9.4) — `hud: 'hide'` esconde; slide com `module` só com
 * `hud: 'show'` (o padrão num minigame é OCULTO: o HUD cobriria as zonas de toque). O MESMO para o player e
 * para o editor (o HUD desenhado no palco e nas miniaturas — L08).
 */
export function hudVisibleOn(slide: Pick<Slide, 'hud' | 'module'>): boolean {
  if (slide.hud === 'hide') return false;
  if (slide.module !== undefined) return slide.hud === 'show';
  return true;
}

/** `slideTime()` aparece no texto da expressão/modelo? (a lista "a cada quadro" — FORMATO §5.9.5) */
export function usesSlideTime(source: string | undefined): boolean {
  return source !== undefined && SLIDE_TIME_RE.test(source);
}

const SLIDE_TIME_RE = /\bslideTime\s*\(/;
