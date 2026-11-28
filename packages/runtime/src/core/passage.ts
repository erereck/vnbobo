/**
 * Estado de PASSAGEM (F8_DESENHO §2; FORMATO §10.5 — "desta passagem pela seção": `here`, `times`, `chosen`, variáveis
 * de seção). PURO. Criado VAZIO na F8 (S1), stubs inertes no S0 marco 1; as funções e os ganchos de verdade são da
 * F8.14 (onda 2a).
 *
 * O estado mora em `GameState.passage` (`{ section: '<capítulo>/<seção>', visits, chosen }`) — vai para o save
 * (`save.ts`), para o checkpoint e para o quadro de `call` (`state.ts`), e o "voltar fala" o leva junto (ele restaura o
 * instantâneo inteiro). Regras (normativas, FORMATO §10.5):
 *
 * - **Começa** passagem nova numa seção S quando o jogo ENTRA num slide de S vindo de FORA de S (navegação, `call` no
 *   chamado, `gameOver` com slide, `endShow`), SEMPRE em `newGame` e `startChapter` (todos os modos, mesmo na mesma
 *   seção), num estado novo sem passagem (`start`) e quando um estado sem passagem (save ou checkpoint de antes da F8)
 *   é carregado. Ao começar: `visits`/`chosen` vazios e as variáveis `scope: 'section'` voltam ao `initial`.
 * - **Não começa**: navegar DENTRO de S (o laço do menu), a pausa (não é entrada) e o `return` — que devolve a passagem
 *   guardada no quadro (`CallFrame.passage`); `return` para a MESMA seção (o `call` foi dentro dela) continua a
 *   passagem de agora (o que o chamado fez ali conta).
 * - **Restaurada como gravada**: `load` (Carregar, Continuar, código, `retry` sem checkpoint — que cai no `load latest`
 *   —, "voltar fala") e `retry` com checkpoint. A entrada restaurada NÃO soma visita: o estado gravado já contou a
 *   entrada (o autosave e o "voltar fala" gravam o instantâneo tirado DEPOIS deste gancho; o manual, o estado de agora).
 * - Toda outra ENTRADA soma 1 em `visits[slide]` (inclusive a reentrada por salto e a volta do `return`); ativar um
 *   item de `choices` grava `chosen[slide] = item` (o último vence).
 * - **Variáveis de seção** valem `initial` fora da seção: toda troca de passagem (começo ou `return`) devolve ao
 *   `initial` as variáveis de seção que não são da passagem de agora NEM de uma passagem suspensa na pilha de `call`
 *   (o chamador volta a elas com o `return`). O que ainda pode desviar (uma ação FORA da seção que escreve na variável
 *   dela) é aviso do Verificar (F8.16).
 *
 * - `passageFunctions(env)`: `here`/`times`/`chosen` do contexto `game`/`trigger`, juntadas por
 *   `eval-functions.ts#createEvalContext`.
 * - `onSlideEntered(ctx, from, to, how)`: chamado pelo `dom/game-runtime.ts` logo depois de `enterSlide`, ANTES do
 *   instantâneo de entrada, do autosave e do `onEnter`.
 * - `onChoiceActivated(ctx, slide, item)`: um item de `Slide.choices` foi ATIVADO, antes das ações dele rodarem.
 * - `passageVersion(state)`: versão da passagem (as regras — `logic.ts` — a usam para saber se `here`/`times`/`chosen`
 *   podem ter mudado).
 */
import {
  ExprEvalError,
  passageSectionKey,
  type CallFrame,
  type EntryVia,
  type ExprValue,
  type JsonValue,
  type ObjectId,
  type PassageState,
  type Project,
  type ProjectIndex,
  type SlideId,
} from '@vnbobo/format';
import type { GameEvalEnv, GameFn } from './eval-functions.ts';
import type { GameState } from './state.ts';

/** O que os ganchos de passagem recebem: o estado VIVO do jogo (eles podem gravar nele), o projeto e o índice. */
export interface PassageContext {
  readonly state: GameState;
  readonly project: Project;
  readonly index: ProjectIndex;
}

/** Como o jogo entrou no slide (`onSlideEntered`). */
export interface PassageHow {
  /** O caminho da entrada (`goto`, `next`, `call`, `return`, `load`, `newGame`, `startChapter`…). */
  readonly via: EntryVia;
  /** Estado NOVO (começo, carregar, `retry`, Novo jogo, `startChapter`, "voltar fala") — não a partida que seguia. */
  readonly fresh: boolean;
  /** Entrada de um save CARREGADO pelo jogador (Carregar, Continuar, código, `retry` sem checkpoint). */
  readonly loaded: boolean;
}

/** O argumento `slide` de uma função de passagem (texto, como o do `visited`). */
function slideArg(fn: string, v: ExprValue | undefined): string {
  if (typeof v !== 'string') throw new ExprEvalError(`${fn}: esperado texto`);
  return v;
}

/**
 * O último quadro desempilhado pelo `return` de cada estado VIVO (fora do estado: não vai para o save). `state.ts#enterSlide`
 * o anota; `onSlideEntered` o CONSOME logo depois para devolver a passagem do chamador.
 */
const returnedFrames = new WeakMap<GameState, CallFrame>();

/** F8.14 (`state.ts#enterSlide`, via `return`): o quadro que acabou de sair da pilha (`undefined` = pilha vazia). */
export function noteReturnedFrame(state: GameState, frame: CallFrame | undefined): void {
  if (frame) returnedFrames.set(state, frame);
  else returnedFrames.delete(state);
}

function takeReturnedFrame(state: GameState): CallFrame | undefined {
  const frame = returnedFrames.get(state);
  returnedFrames.delete(state);
  return frame;
}

// ---------------------------------------------------------------------------
// Versão (para as regras)
// ---------------------------------------------------------------------------

/** Escritas em cada objeto de passagem (fora do estado: não vai para o save; objeto novo = outra passagem). */
const versions = new WeakMap<PassageState, number>();

function bump(p: PassageState): void {
  versions.set(p, (versions.get(p) ?? 0) + 1);
}

/**
 * F8.14: identidade + versão da passagem do estado — `logic.ts` compara as duas para saber se `here`/`times`/`chosen`
 * podem ter mudado (cada entrada contada e cada escolha somam 1; uma passagem nova ou restaurada é outro objeto).
 */
export function passageVersion(state: Pick<GameState, 'passage'>): { ref: PassageState | null; version: number } {
  const p = state.passage ?? null;
  return { ref: p, version: p ? (versions.get(p) ?? 0) : 0 };
}

// ---------------------------------------------------------------------------
// Funções das expressões
// ---------------------------------------------------------------------------

/**
 * As funções de passagem do contexto do jogo (`here`, `times`, `chosen` — FORMATO §9, §10.5). Leem o estado VIVO a
 * cada avaliação. Só entradas na seção da passagem são contadas: um slide de outra seção dá `false`/0/`null`.
 * Enquanto o slide do contexto está sendo MONTADO (a entrada ainda não foi registrada), leem a passagem COM a entrada
 * pendente contada (`pendingPassage`).
 */
export function passageFunctions(env: GameEvalEnv): Record<string, GameFn> {
  // o jogo cria o contexto de cada slide ao MONTÁ-LO (antes da entrada): enquanto nenhuma entrada for registrada no
  // estado depois disso, a entrada deste slide está pendente
  const born = knownStates.get(env.state)?.entries ?? 0;
  const current = (): PassageState | undefined =>
    ((knownStates.get(env.state)?.entries ?? 0) === born ? pendingPassage(env) : undefined) ?? env.state.passage;
  const visits = (slide: SlideId): number => {
    const p = current();
    return p && Object.hasOwn(p.visits, slide) ? (p.visits[slide] ?? 0) : 0;
  };
  return {
    here: (slide) => visits(slideArg('here', slide)) > 0,
    times: (slide) => visits(slideArg('times', slide)),
    chosen: (slide) => {
      const id = slideArg('chosen', slide);
      const p = current();
      return p && Object.hasOwn(p.chosen, id) ? (p.chosen[id] ?? null) : null;
    },
  };
}

/**
 * Cada estado VIVO que já passou por `onSlideEntered` (fora do estado: não vai para o save): projeto e índice (as
 * funções de passagem não recebem o índice e precisam da seção do slide sendo montado) e quantas entradas registrou.
 */
const knownStates = new WeakMap<GameState, { ctx: PassageContext; entries: number }>();

/** Slides que o jogo monta como SOBREPOSIÇÃO (pausa, HUD): não são entrada, nunca há entrada pendente neles. */
const overlayCache = new WeakMap<Project, ReadonlySet<SlideId>>();

function overlaySlides(project: Project): ReadonlySet<SlideId> {
  let set = overlayCache.get(project);
  if (!set) {
    const ids = new Set<SlideId>();
    for (const ch of project.chapters) {
      if (ch.pauseSlide !== undefined) ids.add(ch.pauseSlide);
      if (ch.hud) ids.add(ch.hud.slide);
    }
    set = ids;
    overlayCache.set(project, set);
  }
  return set;
}

/** Visão (cópia) de `base` com mais uma entrada em `slide` (`base` ausente = passagem nova em `section`). */
function withEntry(base: PassageState | undefined, section: string, slide: SlideId): PassageState {
  const p: PassageState = base
    ? { section: base.section, visits: { ...base.visits }, chosen: { ...base.chosen } }
    : { section, visits: {}, chosen: {} };
  p.visits[slide] = (Object.hasOwn(p.visits, slide) ? (p.visits[slide] ?? 0) : 0) + 1;
  return p;
}

/**
 * CONTORNO (pedido ao plantão no `runtime/CONTRACT.md`, F8.14): o jogo MONTA o slide de destino (e avalia o
 * `visibleWhen`/`enabledWhen` dele) ANTES de registrar a entrada (`enterSlide` + `onSlideEntered`) e, sem `onEnter`, não
 * reavalia a visão depois. Para o slide sendo montado mostrar o valor da CHEGADA, as funções simulam a entrada pendente
 * (sem mexer no estado) — a mesma conta do `onSlideEntered`:
 *
 * - estado NOVO sem passagem (Novo jogo, `startChapter`, save de antes da F8), no próprio slide do estado = passagem
 *   nova com `{ slide: 1 }`; estado novo COM passagem no próprio slide (carregar, `retry` com checkpoint) = a gravada
 *   (o `onSlideEntered` não soma);
 * - estado VIVO num slide que ainda não é o atual (salto, `next`, `call`, `return`…): destino do `return` pendente
 *   (o topo da pilha aponta para ele, a passagem guardada o visitou e é de outra seção) = a guardada + 1; mesma seção da
 *   passagem = a de agora + 1; outra seção = passagem nova com `{ slide: 1 }`. Slides de sobreposição (pausa, HUD) e
 *   estados que o gancho ainda não viu (sem o índice) leem a passagem de agora.
 *
 * "Pendente" = o contexto foi criado (montagem) e o estado ainda não registrou nenhuma entrada desde então
 * (`passageFunctions`); a reentrada no MESMO slide (salto para si mesmo) também conta. Limites: um `goto` (não
 * `return`) para o slide do chamador com o `call` aberto mostra a guardada + 1 até a próxima reavaliação; uma prévia
 * (`still`) mostra o slide como na chegada.
 */
function pendingPassage(env: GameEvalEnv): PassageState | undefined {
  const slide = env.slide;
  const state = env.state;
  if (!slide) return undefined;
  const ctx = knownStates.get(state)?.ctx;
  if (!ctx) {
    // estado NOVO: com passagem = carregado (a gravada já contou a entrada); sem = a entrada pendente começa uma
    if (slide.id !== state.slideId || state.passage) return undefined;
    return withEntry(undefined, '', slide.id);
  }
  if (overlaySlides(ctx.project).has(slide.id)) return undefined;
  const section = sectionOf(ctx.index, slide.id);
  if (section === undefined) return undefined;
  const cur = state.passage;
  const top = state.callStack[state.callStack.length - 1];
  const saved = top?.passage;
  if (
    top &&
    top.returnTo === slide.id &&
    saved &&
    saved.section === section &&
    Object.hasOwn(saved.visits, slide.id) &&
    cur?.section !== section
  )
    return withEntry(saved, section, slide.id);
  return withEntry(cur && cur.section === section ? cur : undefined, section, slide.id);
}

// ---------------------------------------------------------------------------
// Ganchos
// ---------------------------------------------------------------------------

/** `<capítulo>/<seção>` do slide (`undefined` = slide fora do índice). */
function sectionOf(index: ProjectIndex, slide: SlideId): string | undefined {
  const loc = index.location.get(slide);
  return loc ? passageSectionKey(loc.chapter, loc.section) : undefined;
}

function cloneJson<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/**
 * Variáveis de seção valem `initial` fora da seção: volta ao `initial` toda variável `scope: 'section'` cuja seção
 * não é `keep` nem a de uma passagem SUSPENSA na pilha de `call`. `restart` = a seção que começa passagem agora (as
 * dela voltam ao `initial` mesmo estando em `keep`).
 */
function settleSectionVars(state: GameState, project: Project, keep: string, restart: boolean): void {
  let suspended: Set<string> | null = null;
  for (const def of project.variables) {
    if (def.scope !== 'section' || def.chapter === undefined || def.section === undefined) continue;
    const key = passageSectionKey(def.chapter, def.section);
    if (key === keep) {
      if (!restart) continue;
    } else {
      suspended ??= new Set(state.callStack.flatMap((f) => (f.passage ? [f.passage.section] : [])));
      if (suspended.has(key)) continue;
    }
    const cur = state.vars[def.name];
    if (cur === def.initial || JSON.stringify(cur) === JSON.stringify(def.initial)) continue;
    state.vars[def.name] = cloneJson(def.initial as JsonValue);
  }
}

/** Começa passagem nova em `section` (e acerta as variáveis de seção). */
function beginPassage(state: GameState, project: Project, section: string): PassageState {
  const p: PassageState = { section, visits: {}, chosen: {} };
  state.passage = p;
  settleSectionVars(state, project, section, true);
  return p;
}

function countEntry(p: PassageState, slide: SlideId): void {
  p.visits[slide] = (Object.hasOwn(p.visits, slide) ? (p.visits[slide] ?? 0) : 0) + 1;
  bump(p);
}

/** Entradas que SEMPRE começam passagem nova (mesmo na mesma seção). */
const ALWAYS_NEW: ReadonlySet<EntryVia> = new Set<EntryVia>(['newGame', 'startChapter']);

/**
 * Gancho (F8.14): o jogo entrou em `to` vindo de `from` (`null` = nenhum slide na tela antes). Mantém a passagem
 * (regras no topo do arquivo). Muta o estado VIVO.
 */
export function onSlideEntered(ctx: PassageContext, from: SlideId | null, to: SlideId, how: PassageHow): void {
  void from;
  const { state, project, index } = ctx;
  const known = knownStates.get(state);
  if (known) {
    known.ctx = ctx;
    known.entries++;
  } else knownStates.set(state, { ctx, entries: 1 });
  const section = sectionOf(index, to);
  // o quadro desempilhado pelo `return` é consumido SEMPRE (não fica para a próxima entrada)
  const frame = how.via === 'return' ? takeReturnedFrame(state) : undefined;
  if (section === undefined) return;
  const cur = state.passage;

  // restaurada como gravada: carregar, "voltar fala", `retry` com checkpoint — a entrada já foi contada
  if (how.via === 'load' || (how.via === 'retry' && how.fresh)) {
    if (cur && cur.section === section) return;
    countEntry(beginPassage(state, project, section), to);
    return;
  }

  if (how.via === 'return') {
    if (cur && cur.section === section) {
      countEntry(cur, to);
      return;
    }
    const saved = frame?.passage;
    if (saved && saved.section === section) {
      const p = cloneJson(saved);
      state.passage = p;
      settleSectionVars(state, project, section, false);
      countEntry(p, to);
      return;
    }
    countEntry(beginPassage(state, project, section), to);
    return;
  }

  if (cur && cur.section === section && !ALWAYS_NEW.has(how.via)) {
    countEntry(cur, to);
    return;
  }
  countEntry(beginPassage(state, project, section), to);
}

/**
 * Gancho (F8.14): o item `item` das escolhas do slide `slide` foi ativado — `chosen[slide] = item` na passagem de
 * agora (o último vence). Slide fora da passagem (não deveria acontecer: as escolhas são do slide na tela) é ignorado.
 */
export function onChoiceActivated(ctx: PassageContext, slide: SlideId, item: ObjectId): void {
  const p = ctx.state.passage;
  if (!p || sectionOf(ctx.index, slide) !== p.section) return;
  if (p.chosen[slide] === item && Object.hasOwn(p.chosen, slide)) return;
  p.chosen[slide] = item;
  bump(p);
}
