/**
 * Estado do jogo (simulação). Tudo que vai para o save mora aqui; nada de DOM.
 *
 * Regras normativas (FORMATO §4.2, §8, §10):
 * - HISTÓRICO = slides mostrados, o ATUAL por último (limite `HISTORY_LIMIT`). `lastViewed`
 *   vai para `history[-2]` e empilha normalmente (vai e volta como no PowerPoint). `call`,
 *   `return`, `retry` e `load` também entram no histórico.
 * - VISITADOS = conjunto sem limite (serve a `visited()`), separado do histórico.
 * - Os slides LIDOS (`seen`) são do PERFIL do jogador (globais), não do estado da partida.
 * - `entry` = instantâneo tirado ao ENTRAR no slide, ANTES do `onEnter`; o autosave grava ele.
 *
 * MODELO DE MUTAÇÃO (T07):
 * - Funções que CRIAM um estado novo devolvem CÓPIAS e não tocam na entrada: `newGameState`,
 *   `startChapterState`, `continueChapterState`, `retryState`, `cloneState` (e `restoreSave`).
 *   O estado criado está POSICIONADO no slide de destino, mas a entrada ainda não foi
 *   registrada: o jogo chama `enterSlide` ao mostrar o slide (histórico/visitados/pilha).
 * - Mutações durante o slide alteram o objeto VIVO (`runActions`, `enterSlide`,
 *   `takeEntrySnapshot`, `writeWorld`): o contexto de expressões lê o mesmo objeto.
 */
import {
  CALL_STACK_LIMIT,
  HISTORY_LIMIT,
  effectiveOverride,
  effectiveOverrideOf,
  emptyWorld,
  type CallFrame,
  type ChapterId,
  type CheckpointData,
  type EntryVia,
  type JsonValue,
  type ObjectId,
  type PassageState,
  type ObjectRef,
  type Project,
  type ProjectIndex,
  type SaveData,
  type SceneObject,
  type SlideId,
  type TrackId,
  type VariableName,
  type WorldOverride,
  type WorldState,
} from '@vnbobo/format';
import { noteReturnedFrame } from './passage.ts';
import { createRng } from './rng.ts';

export interface GameState {
  slideId: SlideId;
  chapterId: ChapterId;
  vars: Record<VariableName, JsonValue>;
  world: WorldState;
  /** Pilha de `call` (topo = último). Limpa em newGame, startChapter, load, gameOver e retry. */
  callStack: CallFrame[];
  /** Slides mostrados, o ATUAL por último (limite `HISTORY_LIMIT`). */
  history: SlideId[];
  /** Slides visitados nesta partida (sem limite; ordem da 1ª visita). */
  visited: SlideId[];
  /** Slide que abriu o capítulo atual (`startChapter`); o `endShow` volta para ele. */
  returnTo?: SlideId;
  bgm: { track: TrackId; volume?: number } | null;
  playtimeMs: number;
  /** Estado serializado do RNG (`Rng.state()`). */
  rng: string;
  checkpoint?: CheckpointData;
  /**
   * F8 (F8.14; FORMATO §10.5): a PASSAGEM atual pela seção do slide (`here`/`times`/`chosen`, variáveis de seção) —
   * mantida por `passage.ts` (`onSlideEntered`/`onChoiceActivated`). Vai para o save, o checkpoint e o quadro de
   * `call` (a do chamador). Ausente = nenhuma ainda (a próxima entrada começa uma).
   */
  passage?: PassageState;
  /** Instantâneo de entrada do slide atual (antes do `onEnter`). Não vai para o save como campo. */
  entry?: Omit<GameState, 'entry'>;
}

/** Diagnóstico das transições de estado (o jogo liga no `ActionHost.log`). */
export type StateLog = (level: 'debug' | 'info' | 'warn' | 'error', message: string) => void;

// ---------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------

/** Cópia profunda de JSON puro (a lib ES pura não tem `structuredClone`). */
function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Cópia profunda de um estado (sem campos `undefined`). */
export function cloneState(state: GameState): GameState {
  return cloneJson(state);
}

/** Semente nova quando o chamador não passa uma (o jogo deve passar; testes sempre passam). */
function freshSeed(): string {
  return `seed-${Math.floor(Math.random() * 0x7fffffff).toString(36)}-${Math.floor(Math.random() * 0x7fffffff).toString(36)}`;
}

/** Capítulo que contém o slide, pela ordem de `project.chapters` (sem índice). */
function chapterContaining(project: Pick<Project, 'chapters'>, slide: SlideId): ChapterId | undefined {
  for (const ch of project.chapters) for (const sec of ch.sections) if (sec.slides.includes(slide)) return ch.id;
  return undefined;
}

/** Valores iniciais de todas as variáveis declaradas (cópias). */
export function initialVars(project: Pick<Project, 'variables'>): Record<VariableName, JsonValue> {
  const out: Record<VariableName, JsonValue> = {};
  for (const def of project.variables) out[def.name] = cloneJson(def.initial);
  return out;
}

function chapterDef(project: Pick<Project, 'chapters'>, chapter: ChapterId) {
  const ch = project.chapters.find((c) => c.id === chapter);
  if (!ch) throw new RangeError(`Capítulo inexistente: ${chapter}`);
  return ch;
}

// ---------------------------------------------------------------------------
// Construtores de estado (devolvem cópias)
// ---------------------------------------------------------------------------

/**
 * Estado de "Novo Jogo": variáveis nos valores iniciais, mundo vazio, histórico/visitados/
 * pilha/checkpoint limpos, semente NOVA (ou `seed`), tempo 0; no `project.start` (ou no
 * início do capítulo pedido). A entrada no slide é registrada depois por `enterSlide`.
 */
export function newGameState(project: Project, opts: { chapter?: ChapterId; seed?: string } = {}): GameState {
  const ch = opts.chapter !== undefined ? chapterDef(project, opts.chapter) : undefined;
  const slideId = ch ? ch.start : project.start;
  const chapterId = ch?.id ?? chapterContaining(project, slideId) ?? project.chapters[0]?.id ?? '';
  return {
    slideId,
    chapterId,
    vars: initialVars(project),
    world: emptyWorld(),
    callStack: [],
    history: [],
    visited: [],
    bgm: null,
    playtimeMs: 0,
    rng: createRng(opts.seed ?? freshSeed()).state(),
  };
}

/**
 * F8 (S1, extração mecânica): `startChapterState`/`continueChapterState` moram em `chapter-start.ts` (dono: F8.09) e
 * `endShowDestination` em `end.ts` (dono: F8.04); a API pública de antes continua saindo daqui.
 */
export { continueChapterState, startChapterState } from './chapter-start.ts';
export { endShowDestination } from './end.ts';

// ---------------------------------------------------------------------------
// Entrada em slide, checkpoint, retry
// ---------------------------------------------------------------------------

/**
 * Registra a ENTRADA num slide (muta e devolve `state`): posição e capítulo (por
 * `index.location`), histórico (o atual por último; reentrar no MESMO slide não duplica;
 * limite `HISTORY_LIMIT`, sai o mais antigo), visitados (sem limite) e a pilha de chamadas
 * conforme `via`:
 * - `call`: empilha `{ returnTo: slide anterior, callee }`; estouro de `CALL_STACK_LIMIT`
 *   descarta o quadro MAIS ANTIGO (aviso);
 * - `return`: desempilha (o destino já foi resolvido pelo intérprete);
 * - `gameOver`: limpa a pilha;
 * - `endShow` que entra no `returnTo`: apaga o `returnTo` (W17, J04 — de volta ao capítulo que abriu este).
 * `newGame`/`startChapter`/`load`/`retry` já recebem a pilha do construtor de estado
 * (vazia ou a do save/checkpoint). Apaga `entry` (o jogo tira um novo com
 * `takeEntrySnapshot` antes do `onEnter`).
 */
export function enterSlide(
  state: GameState,
  slide: SlideId,
  index: ProjectIndex,
  via: EntryVia,
  log?: StateLog,
): GameState {
  const previous = state.slideId;
  if (via === 'call') {
    // F8.14: o quadro guarda a passagem do CHAMADOR (o `return` a devolve — `passage.ts`)
    const frame: CallFrame = { returnTo: previous, callee: slide };
    if (state.passage) frame.passage = cloneJson(state.passage);
    state.callStack.push(frame);
    if (state.callStack.length > CALL_STACK_LIMIT) {
      const dropped = state.callStack.splice(0, state.callStack.length - CALL_STACK_LIMIT);
      log?.(
        'warn',
        `pilha de chamadas cheia (${CALL_STACK_LIMIT}): ${dropped.length} quadro(s) mais antigo(s) descartado(s)`,
      );
    }
  } else if (via === 'return') {
    const frame = state.callStack.pop();
    // F8.14: o quadro desempilhado fica com o `passage.ts`, que devolve a passagem do chamador na entrada
    noteReturnedFrame(state, frame);
  } else if (via === 'gameOver') {
    state.callStack = [];
  } else if (via === 'endShow' && state.returnTo === slide) {
    // W17 (J04): o `endShow` que VOLTA ao slide que abriu o capítulo (o menu do episódio no launcher) consome o
    // `returnTo` — o jogador saiu daquele capítulo. Antes ele ficava apontando para o próprio menu e o "Sair" do menu
    // (`endShow`) voltava para ele mesmo: não acontecia nada.
    delete state.returnTo;
  }
  state.slideId = slide;
  state.chapterId = index.location.get(slide)?.chapter ?? state.chapterId;
  if (state.history[state.history.length - 1] !== slide) state.history.push(slide);
  if (state.history.length > HISTORY_LIMIT) state.history.splice(0, state.history.length - HISTORY_LIMIT);
  if (!state.visited.includes(slide)) state.visited.push(slide);
  delete state.entry;
  return state;
}

/**
 * Guarda o INSTANTÂNEO DE ENTRADA (`state.entry`, cópia sem `entry`), a ser tirado depois de
 * `enterSlide` e ANTES do `onEnter`. Quando o `onEnter` for PULADO (carregou um save manual,
 * `onEnterApplied`), NÃO tire o instantâneo: sem `entry`, `snapshotSave(…, 'entry')` grava o
 * estado atual com `onEnterApplied: true` (nada é aplicado duas vezes).
 */
export function takeEntrySnapshot(state: GameState): GameState {
  const { entry: _old, ...rest } = state;
  void _old;
  state.entry = cloneJson(rest);
  return state;
}

/** Checkpoint (estado completo + música) para `retry`. `slide` padrão = o atual. */
export function makeCheckpoint(state: GameState, slide: SlideId = state.slideId, label?: string): CheckpointData {
  const cp: CheckpointData = {
    slideId: slide,
    vars: cloneJson(state.vars),
    world: cloneJson(state.world),
    callStack: cloneJson(state.callStack),
    visited: [...state.visited],
    bgm: state.bgm ? cloneJson(state.bgm) : null,
  };
  if (label !== undefined) cp.label = label;
  // F8.14: a passagem no momento do checkpoint (o `retry` a restaura)
  if (state.passage) cp.passage = cloneJson(state.passage);
  return cp;
}

/**
 * `retry` (PURO): estado do último checkpoint — variáveis, mundo, pilha (a do checkpoint
 * SUBSTITUI a atual), visitados e música do checkpoint; histórico, tempo, RNG, `returnTo` e o
 * próprio checkpoint continuam. `null` sem checkpoint (o jogo cai em `load latest` e, sem
 * save, no início do capítulo). A entrada é registrada depois com `enterSlide(…, 'retry')`.
 */
export function retryState(state: GameState, index: ProjectIndex): GameState | null {
  const cp = state.checkpoint;
  if (!cp) return null;
  const next = cloneState(state);
  delete next.entry;
  next.slideId = cp.slideId;
  next.chapterId = index.location.get(cp.slideId)?.chapter ?? state.chapterId;
  next.vars = cloneJson(cp.vars);
  next.world = cloneJson(cp.world);
  next.callStack = cloneJson(cp.callStack);
  if (cp.visited) next.visited = [...cp.visited];
  if (cp.bgm !== undefined) next.bgm = cp.bgm ? cloneJson(cp.bgm) : null;
  // F8.14: a passagem do checkpoint (sem ela — checkpoint de antes da F8 — a entrada do `retry` começa uma nova)
  if (cp.passage) next.passage = cloneJson(cp.passage);
  else delete next.passage;
  return next;
}

// ---------------------------------------------------------------------------
// Mundo
// ---------------------------------------------------------------------------

/**
 * Sobrescrita efetiva de um objeto: por ObjectId > por identidade > nenhuma. MORA NO FORMATO
 * (`@vnbobo/format`, `rules.ts`) desde o fim da onda 1 — render, runtime e editor usam a mesma
 * implementação; reexportada aqui para não mudar a API pública do runtime.
 */
export { effectiveOverride };

/**
 * F6 (L02): contador de versão do MUNDO (FORMATO §5.9.2, "mudanças por diferença"): cada `writeWorld`
 * soma 1 no mundo dado. Fica FORA do `WorldState` (não vai para o save nem para o checkpoint): um mundo
 * novo (carregar, `retry`, `startChapter`) é OUTRO objeto, e quem compara guarda a referência junto.
 */
const worldVersions = new WeakMap<WorldState, number>();

/** Versão do mundo (F6): quantas escritas `writeWorld` ele recebeu (0 = nenhuma). */
export function worldVersion(world: WorldState): number {
  return worldVersions.get(world) ?? 0;
}

/**
 * Grava uma mudança de mundo (muta `world`): ObjectId → `world.objects`, `{ identity }` →
 * `world.identities`. `chapter` = capítulo ATUAL (onde a mudança foi feita; o
 * `startChapter start` desfaz as mudanças daquele capítulo). Soma 1 na versão do mundo (F6).
 */
export function writeWorld(
  world: WorldState,
  ref: ObjectRef,
  change: Omit<WorldOverride, 'chapter'>,
  chapter: ChapterId,
): WorldOverride {
  const rec = typeof ref === 'string' ? world.objects : world.identities;
  const key = typeof ref === 'string' ? ref : ref.identity;
  const next: WorldOverride = { ...rec[key], ...change, chapter };
  rec[key] = next;
  worldVersions.set(world, worldVersion(world) + 1);
  return next;
}

/**
 * Visibilidade efetiva de um objeto SEM a timeline (normativa, FORMATO §6): mundo
 * `visible:false` OU `visibleWhen` falso escondem; mundo `visible:true` tira o `hidden`
 * base. `visibleWhen` = resultado já avaliado (ausente = sem condição). F5: o mundo pela LINHAGEM
 * (`effectiveOverrideOf` — a cópia desvinculada segue o `hide`/`show` gravado no ID do original).
 */
export function baseVisible(
  object: Pick<SceneObject, 'id' | 'identity' | 'hidden' | 'aliases'>,
  world: WorldState,
  visibleWhen?: boolean,
): boolean {
  if (visibleWhen === false) return false;
  return effectiveOverrideOf(world, object)?.visible ?? !object.hidden;
}

/** Campos do save que vêm do estado (o resto é metadado do slot). */
export type SaveStateFields = Pick<
  SaveData,
  | 'slideId'
  | 'chapterId'
  | 'vars'
  | 'world'
  | 'callStack'
  | 'history'
  | 'visited'
  | 'returnTo'
  | 'bgm'
  | 'playtimeMs'
  | 'passage'
>;
