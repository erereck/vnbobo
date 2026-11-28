/**
 * Intérprete de ações (camada sem código). Semântica NORMATIVA no topo de
 * `@vnbobo/format/src/types/actions.ts` (FORMATO §8.1):
 * - ordem; `when`; pontos de suspensão (`isSuspendingAction`: wait, prompt, message modal,
 *   challenge, startModule, runScript);
 * - navegação SEMPRE acumulada até o fim da lista de NÍVEL MAIS ALTO (um `wait` não a
 *   dispara); vale a ÚLTIMA (aviso no log); listas aninhadas (if, onFull, prompt.then,
 *   resultados de desafio/módulo) usam o MESMO acumulador;
 * - quando o `signal` aborta (o slide saiu por outro motivo), o resto é pulado e a navegação
 *   acumulada é DESCARTADA;
 * - `context: 'onExit'`: navegação ignorada (log); `'pauseOverlay'`: navegação fecha a pausa
 *   e navega a partir do slide de baixo (quem executa é o jogo);
 * - falha registrada e ignorada; `unsupported` ignorada.
 *
 * O intérprete é PURO em relação ao DOM. Divisão de trabalho (T07):
 * - O NÚCLEO grava o ESTADO (`ctx.state`, o objeto vivo): variáveis, mundo
 *   (`WorldOverride.chapter` = capítulo atual), `bgm` (ação `music`), checkpoint (explícito e
 *   o implícito de `startModule`/`challenge`) e o estado do RNG.
 * - O HOST (`ActionHost`) só faz os EFEITOS fora do estado: atualizar a visão montada, áudio,
 *   interface, perfil do jogador, armazenamento, módulos, relógio (`wait`) e log.
 * - A navegação NUNCA é executada aqui: volta em `ActionRunResult.navigation` já resolvida
 *   (`next`/`prev`/`first`/`last` por `resolveSequential`; `next` no último slide =
 *   `Chapter.onEnd`); o jogo a aplica (`enterSlide`, `newGameState`, `startChapterState`…).
 */
import {
  ExprEvalError,
  formatValue,
  isTruthy,
  resolveSequential,
  valuesEqual,
  type Action,
  type AssetId,
  type ChapterId,
  type EvalContext,
  type ExprValue,
  type JsonObject,
  type JsonValue,
  type ModuleId,
  type Ms,
  type ObjectRef,
  type Project,
  type StartChapterAction,
  type VariableName,
  type ProjectIndex,
  type SaveSlotId,
  type SequentialNav,
  type SlideId,
  type TrackId,
  type VariableDef,
} from '@vnbobo/format';
import { evaluate, interpolateCached, toExpr, toJson } from './expr-cache.ts';
import type { Cascade, LogicHooks } from './logic.ts';
import { confirmKindOf, runMenuAction, type ConfirmAsk, type MenuName } from './menu.ts';
import type { Rng } from './rng.ts';
import { makeCheckpoint, writeWorld, type GameState } from './state.ts';

/**
 * F8 (S1, extração mecânica): o contexto de expressões (a tabela de funções do jogo) mora em `eval-functions.ts`; a
 * API pública de antes continua saindo daqui.
 */
export { createEvalContext, createProfileEvalContext, plainTextOf, type GameEvalEnv } from './eval-functions.ts';

/** Destino de navegação já resolvido pelo intérprete. */
export type NavigationRequest =
  | {
      kind: 'slide';
      slide: SlideId;
      via: 'goto' | 'next' | 'prev' | 'first' | 'last' | 'lastViewed' | 'call' | 'return' | 'random';
    }
  | { kind: 'endShow' }
  | { kind: 'gameOver'; slide?: SlideId; offerRetry: boolean }
  | { kind: 'retry' }
  | { kind: 'load'; slot: SaveSlotId | 'latest' | null }
  | { kind: 'newGame'; chapter?: ChapterId }
  | {
      kind: 'startChapter';
      chapter: ChapterId;
      /**
       * F8 (S0 marco 1): o modo do FORMATO (`replay` = a revisita, F8.09 — até lá o jogo registra e ignora o pedido,
       * `dom/revisit.ts`); `at`/`set` só com `replay`.
       */
      mode: StartChapterAction['mode'];
      at?: SlideId;
      set?: Record<VariableName, JsonValue>;
      /** Depois da F8 (PE30) — só com `replay`: o ALCANCE da revisita (`StartChapterAction.until`; `dom/revisit.ts`). */
      until?: 'section' | 'chapter';
    };

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Resultado de um módulo/desafio: `win`, `lose`, `skip` (só desafio) ou um nome de
 * `outcomes`. Nome desconhecido → `onLose` + log.
 */
export type ModuleOutcome = 'win' | 'lose' | 'skip' | (string & {});

/**
 * Efeitos colaterais que o intérprete pede ao jogo (implementado em `dom/game.ts`, ou por
 * fakes nos testes). O ESTADO (`ctx.state`) já foi gravado pelo núcleo quando o host é
 * chamado: o host só reflete na visão montada / áudio / interface.
 */
export interface ActionHost {
  // mundo/objetos: o núcleo JÁ gravou `state.world` (com `WorldOverride.chapter`); o host
  // atualiza a visão montada (o objeto pode estar em outro slide: aí não há o que atualizar)
  setVisible(targets: readonly ObjectRef[], visible: boolean, fadeMs?: number): void;
  setText(target: ObjectRef, text: string): void;
  setImage(target: ObjectRef, asset: AssetId): void;
  setPosition(target: ObjectRef, x: number | undefined, y: number | undefined): void;
  // mídia e áudio
  media(target: string, op: 'play' | 'pause' | 'toggle' | 'stop', fromMs?: number): void;
  /** `stopAll` também para o canal "carry" (mídia que toca entre slides). */
  sound(asset: AssetId | null, opts: { volume?: number; stopAll?: boolean }): void;
  /** O núcleo já gravou `state.bgm`; o host toca (regras de `BgmCue`). */
  music(track: TrackId | null, opts: { fadeMs?: number; volume?: number; restart?: boolean }): void;
  // interface
  /** `toast` resolve na hora; `modal` resolve quando o jogador confirma (suspende a lista). */
  message(text: string, style: 'toast' | 'modal', ms?: number): Promise<void>;
  prompt(opts: {
    title?: string;
    placeholder?: string;
    maxLength?: number;
    numeric?: boolean;
    password?: boolean;
  }): Promise<string | null>;
  /**
   * Ação `wait`: resolve depois de `ms` do RELÓGIO DO JOGO (a pausa congela a espera). O
   * intérprete também abandona a espera se o `signal` abortar.
   */
  wait(ms: Ms, signal: CancelSignal): Promise<void>;
  /** Abre a pausa (`Chapter.pauseSlide` como sobreposição, ou a nativa). */
  pause(): void;
  /** Fecha a pausa/menu e retoma o slide congelado. */
  resume(): void;
  /** Abre um menu do player (`menu.ts`: o que o jogo faz com cada um). */
  openMenu(menu: MenuName): void;
  /**
   * Depois da F8 (PE31): pergunta Sim/Não ANTES de uma saída que perde o que não foi salvo (`menu` `title`/`chapters`
   * e `newGame` com `confirm`; `menu.ts#confirmKindOf`). `true` = seguir. Ausente = segue sem perguntar (como antes).
   * No jogo: `GameUi.confirm` (o diálogo nativo do player).
   */
  confirm?(req: ConfirmAsk, signal: CancelSignal): Promise<boolean>;
  /** Só `http:`, `https:` e `mailto:` chegam aqui (o núcleo recusa o resto). */
  openUrl(href: string): void;
  /**
   * Save manual (`current`) ou autosave pedido por ação (`slot` `auto…` = instantâneo de
   * entrada); `null` abre o seletor. O host deve CAPTURAR o estado de forma síncrona (as
   * ações seguintes da lista não podem entrar no save); a lista aguarda só a gravação.
   * F6 (`SaveAction.label`, FORMATO §5.9.8 — W13 onda 2, Pedido 1 da L07): `label` = o NOME DO LOCAL já interpolado
   * ("Parque") — vai para o `SaveData.label` no lugar do capítulo · seção; com `slot` `null`, vale para o slot que o
   * jogador escolher no seletor aberto por esta ação.
   */
  save(slot: SaveSlotId | null, label?: string): Promise<void>;
  /** Aviso de checkpoint explícito (o núcleo JÁ gravou `state.checkpoint`). */
  checkpoint(label?: string): void;
  // perfil do jogador (global, sobrevive a Novo Jogo)
  completeChapter(chapter: ChapterId): void;
  setFlag(name: string, value: JsonValue): void;
  // módulos e scripts: o núcleo JÁ marcou o checkpoint implícito (`state.checkpoint`) antes
  // de chamar; o host decide módulo × cartão (declarado + registrado + `storyMode`)
  startModule(module: ModuleId, params: JsonObject, checkpoint?: SlideId): Promise<ModuleOutcome>;
  challenge(opts: {
    title: string;
    description?: string;
    module?: ModuleId;
    params?: JsonObject;
    checkpoint?: SlideId;
  }): Promise<ModuleOutcome>;
  /**
   * F6 (L02): a função `fn` do script `module` ("Executar macro:"). `signal` = o da lista que chama: abortado (o
   * slide saiu), a função não lê nem escreve mais nada no jogo (FORMATO §5.9.8).
   */
  runScript(module: ModuleId, fn: string, args: readonly JsonValue[], signal?: CancelSignal): Promise<void>;
  // diagnóstico
  log(level: LogLevel, message: string, data?: JsonObject): void;
}

/**
 * Cancelamento sem depender do `AbortSignal` do DOM (núcleo puro). Um `AbortSignal`
 * satisfaz esta interface estruturalmente.
 */
export interface CancelSignal {
  readonly aborted: boolean;
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void;
}

export interface ActionContext {
  project: Project;
  index: ProjectIndex;
  /** Estado VIVO do jogo: o intérprete grava nele (variáveis, mundo, música, checkpoint, RNG). */
  state: GameState;
  rng: Rng;
  host: ActionHost;
  /** Contexto de expressões (variáveis + funções do jogo). Ver `createEvalContext`. */
  eval: EvalContext;
  /** Abortado quando o slide sai: pula o resto e descarta a navegação acumulada. */
  signal: CancelSignal;
  /** Onde a lista roda. Padrão `slide`. */
  context?: 'slide' | 'onExit' | 'pauseOverlay';
  // ---- F6 (L02, aditivos; FORMATO §5.9) ----
  /**
   * Pontos de avaliação das regras (`core/logic.ts`): (i) no fim da lista — as ações das regras entram no FIM
   * dela, no MESMO acumulador —, (ii) antes de cada suspensão — se uma regra navegar, a lista é ABORTADA —,
   * (iii) no aborto. Ausente = sem regras (custo zero).
   */
  logic?: LogicHooks;
  /** A lista é de uma REGRA disparada nesta cascata (as suspensões e o fim dela continuam a mesma cascata). */
  cascade?: Cascade;
  /** Onde a lista mora (`object.click:<id>`, `slide.timer:<id>`, `chapter.watch:<id>`…) — vai nos logs. */
  site?: string;
  /**
   * "Mostrar na sequência só quando…" (`Slide.showWhen`): o `skip` do `resolveSequential` no estado atual
   * (`sequenceSkip`). Ausente = nenhum slide condicional.
   */
  skip?: (id: SlideId) => boolean;
}

export interface ActionRunResult {
  /** Navegação pedida (a última vence), ou null (também quando abortada ou em `onExit`). */
  navigation: NavigationRequest | null;
  /** Ações executadas (para log/gravação). */
  executed: number;
  /** Ações que falharam (registradas e ignoradas). */
  failed: number;
  /** A lista foi abortada pelo `signal`. */
  aborted: boolean;
}

/** Profundidade máxima de listas aninhadas (proteção contra JSON patológico). */
const MAX_NESTING = 32;
/** Esquemas aceitos pela ação `url`. */
const SAFE_URL = /^(https?:|mailto:)/i;

// Caches de expressões/templates e as conversões JSON ↔ `ExprValue`: `expr-cache.ts` (F8, S1).

const variableDefs = new WeakMap<Project, Map<string, VariableDef>>();
function variableDef(project: Project, name: string): VariableDef | undefined {
  let m = variableDefs.get(project);
  if (!m) {
    m = new Map(project.variables.map((d) => [d.name, d]));
    variableDefs.set(project, m);
  }
  return m.get(name);
}

/** Ajusta um valor ao tipo declarado da variável (lança se não der). */
function coerceToVariable(def: VariableDef, v: JsonValue): JsonValue {
  switch (def.type) {
    case 'number':
      if (typeof v === 'number' && Number.isFinite(v)) return v;
      throw new ExprEvalError(`${def.name}: esperado número, veio ${JSON.stringify(v)}`);
    case 'string':
      return typeof v === 'string' ? v : formatValue(toExpr(v));
    case 'boolean':
      return typeof v === 'boolean' ? v : isTruthy(toExpr(v));
    case 'list':
      if (Array.isArray(v)) return [...v];
      throw new ExprEvalError(`${def.name}: esperado lista, veio ${JSON.stringify(v)}`);
  }
}

// ---------------------------------------------------------------------------
// Navegação sequencial (também usada pelo jogo no auto-avanço e no fim do capítulo)
// ---------------------------------------------------------------------------

/**
 * `next`/`prev`/`first`/`last` a partir de `from` (sempre por `resolveSequential`).
 * `next` no último slide aplica `Chapter.onEnd`: `endShow` (padrão) ou `loop` (vai ao
 * `start` do capítulo). `prev` no primeiro = `null` (não faz nada).
 */
export function sequentialRequest(
  project: Pick<Project, 'chapters'>,
  index: ProjectIndex,
  from: SlideId,
  nav: SequentialNav,
  skip?: (id: SlideId) => boolean,
): NavigationRequest | null {
  const target = resolveSequential(index, from, nav, skip ? { skip } : {});
  if (target !== null) return { kind: 'slide', slide: target, via: nav };
  if (nav !== 'next') return null;
  const loc = index.location.get(from);
  const ch = loc ? project.chapters.find((c) => c.id === loc.chapter) : undefined;
  if (!ch) return null;
  return (ch.onEnd ?? 'endShow') === 'loop' ? { kind: 'slide', slide: ch.start, via: 'next' } : { kind: 'endShow' };
}

function describe(req: NavigationRequest): string {
  switch (req.kind) {
    case 'slide':
      return `${req.via} → ${req.slide}`;
    case 'gameOver':
      return `gameOver${req.slide ? ` → ${req.slide}` : ''}`;
    case 'load':
      return `load ${req.slot ?? '(seletor)'}`;
    case 'newGame':
      return `newGame${req.chapter ? ` ${req.chapter}` : ''}`;
    case 'startChapter':
      return `startChapter ${req.chapter} (${req.mode})`;
    default:
      return req.kind;
  }
}

// ---------------------------------------------------------------------------
// Intérprete
// ---------------------------------------------------------------------------

interface Run {
  nav: NavigationRequest | null;
  executed: number;
  failed: number;
  /** F6: a cascata em que a lista (ou o trecho acrescentado por uma regra) roda. */
  cascade: Cascade | null;
  /** F6: uma regra navegou numa suspensão — o resto da lista é ABORTADO. */
  stopped: boolean;
  /** F6: site das ações em execução (logs). */
  site: string | undefined;
}

const ABORTED: unique symbol = Symbol('aborted');

/** Espera `p`, mas devolve `ABORTED` assim que o sinal abortar. */
function untilAborted<T>(p: Promise<T>, signal: CancelSignal): Promise<T | typeof ABORTED> {
  if (signal.aborted) {
    p.catch(() => undefined);
    return Promise.resolve(ABORTED);
  }
  return new Promise<T | typeof ABORTED>((resolve, reject) => {
    signal.addEventListener('abort', () => resolve(ABORTED), { once: true });
    p.then(resolve, reject);
  });
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function fail(ctx: ActionContext, run: Run, a: Action, e: unknown): void {
  run.failed++;
  const data: JsonObject = { action: a.do, error: errorText(e), slide: ctx.state.slideId };
  if (a.note !== undefined) data['note'] = a.note;
  if (run.site !== undefined) data['site'] = run.site;
  ctx.host.log('warn', `ação "${a.do}" falhou e foi ignorada: ${errorText(e)}`, data);
}

/** Acumula um pedido de navegação (a ÚLTIMA vence; em `onExit`, ignora). */
function request(ctx: ActionContext, run: Run, req: NavigationRequest): void {
  if (ctx.context === 'onExit') {
    ctx.host.log('warn', `navegação ignorada dentro do onExit (${describe(req)})`, { slide: ctx.state.slideId });
    return;
  }
  if (run.nav)
    ctx.host.log('warn', `mais de uma navegação na mesma lista: vale a última (${describe(req)})`, {
      replaced: describe(run.nav),
      slide: ctx.state.slideId,
    });
  run.nav = req;
}

function requireSlide(ctx: ActionContext, slide: SlideId, what: string): SlideId {
  if (!ctx.index.location.has(slide)) throw new Error(`${what}: slide inexistente ${slide}`);
  return slide;
}

function numberOrUndefined(src: string | undefined, ctx: ActionContext, what: string): number | undefined {
  if (src === undefined) return undefined;
  const v = evaluate(src, ctx.eval);
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new ExprEvalError(`${what}: esperado número`);
  return v;
}

/**
 * Depois da F8 (PE31): a pergunta Sim/Não ao jogo (`host.confirm`). Abortada (o slide saiu) = `false`; falha da
 * interface = registrada e `false` (na dúvida, não sai).
 */
async function askConfirm(ctx: ActionContext, req: ConfirmAsk): Promise<boolean> {
  const ask = ctx.host.confirm;
  if (!ask) return true;
  try {
    const r = await untilAborted(ask.call(ctx.host, req, ctx.signal), ctx.signal);
    if (r === ABORTED) return false;
    if (!r) ctx.host.log('info', `confirmação recusada (${req.kind}): nada acontece`);
    return r === true;
  } catch (e) {
    ctx.host.log('warn', `confirmação falhou (${req.kind}): ${errorText(e)} — nada acontece`);
    return false;
  }
}

/**
 * Executa uma lista de ações (nível mais alto) conforme a semântica do formato. F6: com `ctx.logic`, o fim da
 * lista é o ponto de avaliação (i) das regras — as ações delas rodam AQUI, no fim, com o MESMO acumulador.
 */
export async function runActions(list: readonly Action[], ctx: ActionContext): Promise<ActionRunResult> {
  const run: Run = { nav: null, executed: 0, failed: 0, cascade: ctx.cascade ?? null, stopped: false, site: ctx.site };
  try {
    await runList(list, ctx, run, 0);
    const logic = ctx.logic;
    if (logic && ctx.context !== 'onExit' && !ctx.signal.aborted && !run.stopped)
      await logic.listEnd(run.cascade, async (actions, site, cascade) => {
        const prevCascade = run.cascade;
        const prevSite = run.site;
        run.cascade = cascade;
        run.site = site;
        try {
          await runList(actions, ctx, run, 0);
        } finally {
          run.cascade = prevCascade;
          run.site = prevSite;
        }
      });
  } finally {
    ctx.state.rng = ctx.rng.state();
  }
  if (ctx.signal.aborted || run.stopped) {
    if (ctx.signal.aborted) ctx.logic?.aborted(run.cascade);
    if (run.nav)
      ctx.host.log(
        'debug',
        run.stopped
          ? `navegação descartada: uma regra navegou antes (${describe(run.nav)})`
          : `navegação descartada: o slide saiu (${describe(run.nav)})`,
      );
    return { navigation: null, executed: run.executed, failed: run.failed, aborted: true };
  }
  return {
    navigation: ctx.context === 'onExit' ? null : run.nav,
    executed: run.executed,
    failed: run.failed,
    aborted: false,
  };
}

async function runList(list: readonly Action[], ctx: ActionContext, run: Run, depth: number): Promise<void> {
  if (depth > MAX_NESTING) {
    run.failed++;
    ctx.host.log('error', `listas de ações aninhadas demais (> ${MAX_NESTING}); resto ignorado`);
    return;
  }
  for (const a of list) {
    if (ctx.signal.aborted || run.stopped) return;
    if (a.when !== undefined) {
      let ok: boolean;
      try {
        ok = isTruthy(evaluate(a.when, ctx.eval));
      } catch (e) {
        fail(ctx, run, a, e);
        continue;
      }
      if (!ok) continue;
    }
    try {
      await runOne(a, ctx, run, depth);
    } catch (e) {
      fail(ctx, run, a, e);
    }
  }
}

/**
 * F6: ponto de avaliação (ii) — ANTES de uma suspensão as regras olham as mudanças do trecho síncrono que
 * acabou ("Vida −10; mensagem" dispara "Vida ≤ 0 → Game over" ANTES da mensagem). `true` = não suspenda: uma
 * regra navegou (a lista é ABORTADA) ou o slide saiu.
 */
async function suspendPoint(ctx: ActionContext, run: Run): Promise<boolean> {
  if (!ctx.logic) return false;
  if (await ctx.logic.beforeSuspend(run.cascade)) run.stopped = true;
  return run.stopped || ctx.signal.aborted;
}

/** Rodar uma lista aninhada com o MESMO acumulador. */
function nested(list: readonly Action[] | undefined, ctx: ActionContext, run: Run, depth: number): Promise<void> {
  return list && list.length ? runList(list, ctx, run, depth + 1) : Promise.resolve();
}

function routeOutcome(
  outcome: ModuleOutcome,
  lists: { onWin?: Action[]; onLose?: Action[]; onSkip?: Action[]; outcomes?: Record<string, Action[]> },
  ctx: ActionContext,
): Action[] | undefined {
  switch (outcome) {
    case 'win':
      return lists.onWin;
    case 'lose':
      return lists.onLose;
    case 'skip':
      // pular = vencer (o módulo nunca aplica recompensa: só as ações do resultado aplicam)
      return lists.onSkip ?? lists.onWin;
    default: {
      const named = lists.outcomes?.[outcome];
      if (named) return named;
      ctx.host.log('warn', `resultado de módulo desconhecido "${outcome}": rodando onLose`, {
        slide: ctx.state.slideId,
      });
      return lists.onLose;
    }
  }
}

async function runOne(a: Action, ctx: ActionContext, run: Run, depth: number): Promise<void> {
  const { state, host, index, project } = ctx;
  switch (a.do) {
    // --- navegação (acumulada) -------------------------------------------------
    case 'goto':
      request(ctx, run, { kind: 'slide', slide: requireSlide(ctx, a.slide, 'goto'), via: 'goto' });
      break;
    case 'next':
    case 'prev':
    case 'first':
    case 'last': {
      const req = sequentialRequest(project, index, state.slideId, a.do, ctx.skip);
      if (req) request(ctx, run, req);
      else if (a.do === 'prev') host.log('debug', 'prev no primeiro slide do capítulo: nada a fazer');
      else throw new Error(`${a.do}: slide atual fora do índice (${state.slideId})`);
      break;
    }
    case 'lastViewed': {
      const prev = state.history[state.history.length - 2];
      if (prev === undefined) host.log('debug', 'lastViewed sem slide anterior no histórico: nada a fazer');
      else request(ctx, run, { kind: 'slide', slide: requireSlide(ctx, prev, 'lastViewed'), via: 'lastViewed' });
      break;
    }
    case 'endShow':
      request(ctx, run, { kind: 'endShow' });
      break;
    case 'call':
      request(ctx, run, { kind: 'slide', slide: requireSlide(ctx, a.slide, 'call'), via: 'call' });
      break;
    case 'return': {
      const frame = state.callStack[state.callStack.length - 1];
      if (frame)
        request(ctx, run, { kind: 'slide', slide: requireSlide(ctx, frame.returnTo, 'return'), via: 'return' });
      else if (a.else !== undefined) {
        // Depois da F8 (PE34): pilha VAZIA com reserva — o `else` no lugar do `fallback` (mesmo acumulador)
        run.executed++;
        await nested(a.else, ctx, run, depth);
        return;
      } else if ((a.fallback ?? 'next') === 'next') {
        const req = sequentialRequest(project, index, state.slideId, 'next', ctx.skip);
        if (req) request(ctx, run, req);
        else throw new Error(`return: pilha vazia e slide atual fora do índice (${state.slideId})`);
      } else host.log('debug', 'return com pilha vazia e fallback "none": nada a fazer');
      break;
    }
    case 'randomGoto': {
      if (a.slides.length === 0) throw new Error('randomGoto sem destinos');
      let i: number;
      const w = a.weights;
      const valid = w !== undefined && w.length === a.slides.length && w.every((x) => Number.isFinite(x) && x >= 0);
      const total = valid ? w.reduce((s, x) => s + x, 0) : 0;
      if (valid && total > 0) {
        let r = ctx.rng.next() * total;
        i = 0;
        while (i < w.length - 1 && r >= (w[i] as number)) r -= w[i++] as number;
      } else {
        if (w !== undefined) host.log('warn', 'randomGoto: pesos inválidos; sorteio uniforme');
        i = ctx.rng.int(0, a.slides.length - 1);
      }
      request(ctx, run, {
        kind: 'slide',
        slide: requireSlide(ctx, a.slides[i] as SlideId, 'randomGoto'),
        via: 'random',
      });
      break;
    }
    case 'gameOver':
      if (a.slide !== undefined) requireSlide(ctx, a.slide, 'gameOver');
      request(
        ctx,
        run,
        a.slide !== undefined
          ? { kind: 'gameOver', slide: a.slide, offerRetry: a.offerRetry ?? false }
          : { kind: 'gameOver', offerRetry: a.offerRetry ?? true },
      );
      break;
    case 'retry':
      request(ctx, run, { kind: 'retry' });
      break;
    case 'load':
      request(ctx, run, { kind: 'load', slot: a.slot ?? null });
      break;
    case 'newGame':
      if (a.chapter !== undefined && !project.chapters.some((c) => c.id === a.chapter))
        throw new Error(`newGame: capítulo inexistente ${a.chapter}`);
      // Depois da F8 (PE31): `confirm` pergunta antes (Não = nada acontece)
      if (a.confirm === true && host.confirm) {
        if (await suspendPoint(ctx, run)) return;
        run.executed++;
        if (!(await askConfirm(ctx, { kind: 'newGame' }))) return;
        request(ctx, run, a.chapter !== undefined ? { kind: 'newGame', chapter: a.chapter } : { kind: 'newGame' });
        return;
      }
      request(ctx, run, a.chapter !== undefined ? { kind: 'newGame', chapter: a.chapter } : { kind: 'newGame' });
      break;
    case 'startChapter':
      if (!project.chapters.some((c) => c.id === a.chapter))
        throw new Error(`startChapter: capítulo inexistente ${a.chapter}`);
      // F8 (S0 marco 1): `replay` + `at`/`set` seguem no pedido (o jogo decide — `dom/revisit.ts`)
      request(ctx, run, {
        kind: 'startChapter',
        chapter: a.chapter,
        mode: a.mode,
        ...(a.at !== undefined ? { at: a.at } : {}),
        ...(a.set !== undefined ? { set: a.set } : {}),
        ...(a.until !== undefined && a.mode === 'replay' ? { until: a.until } : {}),
      });
      break;

    // --- mídia / externo --------------------------------------------------------
    case 'url':
      if (!SAFE_URL.test(a.href)) throw new Error(`url com esquema não permitido: ${a.href.slice(0, 40)}`);
      host.openUrl(a.href);
      break;
    case 'media':
      host.media(a.target, a.op, a.fromMs);
      break;
    case 'sound': {
      const opts: { volume?: number; stopAll?: boolean } = {};
      if (a.volume !== undefined) opts.volume = a.volume;
      if (a.stopAll !== undefined) opts.stopAll = a.stopAll;
      host.sound(a.asset ?? null, opts);
      break;
    }
    case 'music': {
      if (a.track !== null && !project.tracks.some((t) => t.id === a.track))
        throw new Error(`music: faixa inexistente ${a.track}`);
      state.bgm =
        a.track === null ? null : a.volume !== undefined ? { track: a.track, volume: a.volume } : { track: a.track };
      const opts: { fadeMs?: number; volume?: number; restart?: boolean } = {};
      if (a.fadeMs !== undefined) opts.fadeMs = a.fadeMs;
      if (a.volume !== undefined) opts.volume = a.volume;
      if (a.restart !== undefined) opts.restart = a.restart;
      host.music(a.track, opts);
      break;
    }

    // --- variáveis e lógica -----------------------------------------------------
    case 'setVar': {
      const def = variableDef(project, a.name);
      if (!def) throw new Error(`setVar: variável não declarada ${a.name}`);
      const value = toJson(evaluate(a.value, ctx.eval));
      let next: JsonValue = value;
      if (a.op === 'add') {
        const cur = state.vars[a.name] ?? def.initial;
        if (typeof cur === 'number' && typeof value === 'number') next = cur + value;
        else if (typeof cur === 'string') next = cur + formatValue(toExpr(value));
        else if (Array.isArray(cur)) next = [...cur, ...(Array.isArray(value) ? value : [value])];
        else throw new ExprEvalError(`setVar add: não dá para somar a ${a.name}`);
      }
      state.vars[a.name] = coerceToVariable(def, next);
      break;
    }
    case 'if': {
      const cond = isTruthy(evaluate(a.cond, ctx.eval));
      run.executed++;
      await nested(cond ? a.then : a.else, ctx, run, depth);
      return;
    }
    case 'giveItem': {
      const def = variableDef(project, a.list);
      if (!def || def.type !== 'list') throw new Error(`giveItem: ${a.list} não é variável-lista`);
      const cur = state.vars[a.list] ?? def.initial;
      if (!Array.isArray(cur)) throw new Error(`giveItem: ${a.list} não contém lista`);
      const item = toJson(evaluate(a.item, ctx.eval));
      run.executed++;
      if (cur.some((x) => valuesEqual(toExpr(x), toExpr(item)))) {
        host.log('debug', `giveItem: ${a.list} já tem ${JSON.stringify(item)} (duplicata ignorada)`);
        return;
      }
      const max = a.max ?? def.max;
      if (max !== undefined && cur.length >= max) {
        host.log('info', `giveItem: ${a.list} cheia (${max})`);
        await nested(a.onFull, ctx, run, depth);
        return;
      }
      state.vars[a.list] = [...cur, item];
      return;
    }
    case 'removeItem': {
      const def = variableDef(project, a.list);
      if (!def || def.type !== 'list') throw new Error(`removeItem: ${a.list} não é variável-lista`);
      const cur = state.vars[a.list] ?? def.initial;
      if (!Array.isArray(cur)) throw new Error(`removeItem: ${a.list} não contém lista`);
      const item = toExpr(toJson(evaluate(a.item, ctx.eval)));
      state.vars[a.list] = cur.filter((x) => !valuesEqual(toExpr(x), item));
      break;
    }

    // --- mundo (persistente) ----------------------------------------------------
    case 'show':
    case 'hide': {
      const visible = a.do === 'show';
      for (const t of a.targets) writeWorld(state.world, t, { visible }, state.chapterId);
      host.setVisible(a.targets, visible, a.fadeMs);
      break;
    }
    case 'setText': {
      const text = interpolateCached(a.text, ctx.eval);
      writeWorld(state.world, a.target, { text }, state.chapterId);
      host.setText(a.target, text);
      break;
    }
    case 'setImage': {
      let asset: AssetId;
      if (a.asset !== undefined) asset = a.asset;
      else if (a.assetExpr !== undefined) {
        const v = evaluate(a.assetExpr, ctx.eval);
        if (typeof v !== 'string') throw new ExprEvalError('setImage: a expressão não deu um AssetId');
        asset = v;
      } else throw new Error('setImage sem asset');
      if (!Object.hasOwn(project.assets, asset)) throw new Error(`setImage: asset inexistente ${asset}`);
      writeWorld(state.world, a.target, { image: asset }, state.chapterId);
      host.setImage(a.target, asset);
      break;
    }
    case 'setPos': {
      const x = numberOrUndefined(a.x, ctx, 'setPos.x');
      const y = numberOrUndefined(a.y, ctx, 'setPos.y');
      const change: { x?: number; y?: number } = {};
      if (x !== undefined) change.x = x;
      if (y !== undefined) change.y = y;
      writeWorld(state.world, a.target, change, state.chapterId);
      host.setPosition(a.target, x, y);
      break;
    }

    // --- sistema ------------------------------------------------------------------
    case 'save': {
      if (await suspendPoint(ctx, run)) return;
      run.executed++;
      // F6: o nome do local (`label`, modelo `{…}`) interpolado na hora do toque
      const label = a.label !== undefined ? interpolateCached(a.label, ctx.eval).trim() : '';
      const r = await untilAborted(label ? host.save(a.slot ?? null, label) : host.save(a.slot ?? null), ctx.signal);
      void r;
      return;
    }
    case 'pause':
      host.pause();
      break;
    case 'resume':
      host.resume();
      break;
    case 'menu': {
      // Depois da F8 (PE31): `confirm` em `title`/`chapters` pergunta antes (Não = fica onde está)
      const kind = confirmKindOf(a);
      if (kind && host.confirm) {
        if (await suspendPoint(ctx, run)) return;
        run.executed++;
        if (await askConfirm(ctx, { kind })) runMenuAction(a, host);
        return;
      }
      runMenuAction(a, host);
      break;
    }
    case 'completeChapter':
      host.completeChapter(a.chapter ?? state.chapterId);
      break;
    case 'setFlag':
      host.setFlag(a.name, toJson(evaluate(a.value, ctx.eval)));
      break;
    case 'wait':
      if (a.ms > 0 && (await suspendPoint(ctx, run))) return;
      run.executed++;
      if (a.ms > 0) await untilAborted(host.wait(a.ms, ctx.signal), ctx.signal);
      return;
    case 'prompt': {
      const def = variableDef(project, a.variable);
      if (!def) throw new Error(`prompt: variável não declarada ${a.variable}`);
      const opts: { title?: string; placeholder?: string; maxLength?: number; numeric?: boolean; password?: boolean } =
        {};
      if (a.title !== undefined) opts.title = interpolateCached(a.title, ctx.eval);
      if (a.placeholder !== undefined) opts.placeholder = a.placeholder;
      if (a.maxLength !== undefined) opts.maxLength = a.maxLength;
      if (a.numeric !== undefined) opts.numeric = a.numeric;
      if (a.password !== undefined) opts.password = a.password;
      if (await suspendPoint(ctx, run)) return;
      run.executed++;
      const answer = await untilAborted(host.prompt(opts), ctx.signal);
      if (answer === ABORTED) return;
      if (answer === null) {
        host.log('info', `prompt cancelado (${a.variable} mantida; "then" não roda)`);
        return;
      }
      let value: JsonValue = answer;
      if (def.type === 'number') {
        const n = Number(answer.trim().replace(',', '.'));
        if (answer.trim() === '' || !Number.isFinite(n)) throw new ExprEvalError(`prompt: "${answer}" não é número`);
        value = n;
      }
      state.vars[a.variable] = coerceToVariable(def, value);
      await nested(a.then, ctx, run, depth);
      return;
    }
    case 'message': {
      const text = interpolateCached(a.text, ctx.eval);
      const style = a.style ?? 'toast';
      if (style === 'modal' && (await suspendPoint(ctx, run))) return;
      run.executed++;
      if (style === 'modal') await untilAborted(host.message(text, 'modal', a.ms), ctx.signal);
      else host.message(text, 'toast', a.ms).catch((e: unknown) => host.log('warn', `message falhou: ${errorText(e)}`));
      return;
    }
    case 'checkpoint':
      state.checkpoint = makeCheckpoint(state, state.slideId, a.label);
      host.checkpoint(a.label);
      break;

    // --- scripts e módulos ----------------------------------------------------------
    case 'runScript':
      if (await suspendPoint(ctx, run)) return;
      run.executed++;
      await untilAborted(host.runScript(a.module, a.fn, a.args ?? [], ctx.signal), ctx.signal);
      return;
    case 'startModule': {
      if (await suspendPoint(ctx, run)) return;
      const cp = a.checkpoint ?? state.slideId;
      state.checkpoint = makeCheckpoint(state, cp);
      run.executed++;
      const outcome = await untilAborted(host.startModule(a.module, a.params ?? {}, cp), ctx.signal);
      if (outcome === ABORTED) return;
      await nested(routeOutcome(outcome, a, ctx), ctx, run, depth);
      return;
    }
    case 'challenge': {
      if (await suspendPoint(ctx, run)) return;
      const cp = a.checkpoint ?? state.slideId;
      state.checkpoint = makeCheckpoint(state, cp);
      const opts: {
        title: string;
        description?: string;
        module?: ModuleId;
        params?: JsonObject;
        checkpoint?: SlideId;
      } = { title: a.title, checkpoint: cp };
      if (a.description !== undefined) opts.description = a.description;
      if (a.module !== undefined) opts.module = a.module;
      if (a.params !== undefined) opts.params = a.params;
      run.executed++;
      const outcome = await untilAborted(host.challenge(opts), ctx.signal);
      if (outcome === ABORTED) return;
      await nested(routeOutcome(outcome, a, ctx), ctx, run, depth);
      return;
    }

    case 'unsupported':
      host.log('debug', `ação não suportada ignorada: ${a.macro} (${a.reason})`);
      return;
    default: {
      const never: never = a;
      throw new Error(`ação desconhecida: ${JSON.stringify((never as { do?: unknown }).do)}`);
    }
  }
  run.executed++;
}

// ---------------------------------------------------------------------------
// Contextos de expressão: `eval-functions.ts` (F8, S1 — reexportados no topo deste arquivo)
// ---------------------------------------------------------------------------
