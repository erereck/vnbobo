/**
 * Apoio dos testes da LÓGICA da F6 no núcleo (L02, Node): um "jogo" mínimo que liga a `LogicSession` ao
 * intérprete (`runActions`) com o host falso — as listas de nível mais alto, as listas PRÓPRIAS das regras, a
 * navegação (registrada e aplicada abortando o slide) e a entrada de slide. Projeto SINTÉTICO.
 */
import {
  buildProjectIndex,
  emptyPlayerProfile,
  emptySlide,
  type Action,
  type Chapter,
  type JsonValue,
  type PlayerProfile,
  type Project,
  type ProjectIndex,
  type Slide,
  type SlideId,
  type VariableDef,
  type Watch,
} from '@vnbobo/format';
import {
  createEvalContext,
  createRng,
  enterSlide,
  newGameState,
  runActions,
  type ActionContext,
  type ActionRunResult,
  type GameState,
  type NavigationRequest,
  type Rng,
} from '../src/core/index.ts';
import { LogicSession, sequenceSkip, type Cascade, type LogicEvent } from '../src/core/logic.ts';
import { TABLES, fakeHost, makeProject, type FakeHost } from './core-support.ts';

/** Variáveis extras dos testes de lógica (número, lista, texto). */
export const LOGIC_VARS: VariableDef[] = [
  { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
  { name: 'Vida', type: 'number', initial: 10, scope: 'series' },
  { name: 'Hits', type: 'number', initial: 0, scope: 'series' },
  { name: 'Log', type: 'string', initial: '', scope: 'series' },
  { name: 'Itens', type: 'list', initial: [], scope: 'series' },
  { name: 'Flag', type: 'boolean', initial: false, scope: 'series' },
  ...Array.from({ length: 12 }, (_, i): VariableDef => ({
    name: `X${i}`,
    type: 'number',
    initial: 0,
    scope: 'series',
  })),
];

export interface LogicWorld {
  project: Project;
  index: ProjectIndex;
  state: GameState;
  rng: Rng;
  profile: PlayerProfile;
  fake: FakeHost;
  session: LogicSession<NavigationRequest>;
  /** Navegações APLICADAS (das listas e das regras), na ordem. */
  navs: NavigationRequest[];
  events: LogicEvent[];
  /** Slide atual (dono das Regras do Slide). */
  slide: Slide;
  /** O sinal do slide atual (abortado quando uma navegação é aplicada). */
  abort: AbortController;
  /** Versão do perfil (o teste soma, como o jogo em `setFlag`). */
  profileVersion: number;
  /** Uma navegação "em andamento" (a avaliação espera a entrada). */
  busy: boolean;
  /** Roda uma lista de nível mais alto (como o jogo: pontos de avaliação + navegação aplicada). */
  run(list: readonly Action[], opts?: { site?: string; context?: ActionContext['context'] }): Promise<ActionRunResult>;
  /** Entra num slide: registra a entrada, troca o slide atual e roda a linha de base + o ponto (v). */
  enter(slide: Slide, opts?: { fresh?: boolean }): Promise<boolean>;
  vars(): Record<string, JsonValue>;
}

/**
 * Mundo de teste: o projeto de `core-support` com as variáveis de `LOGIC_VARS`, as Regras do Capítulo dadas
 * (no capítulo `ep1`) e o slide inicial dado (com as Regras do Slide dele). Já ENTRADO no slide, com a linha de
 * base feita.
 */
export async function logicWorld(
  opts: { chapterWatches?: Watch[]; slide?: Slide; cascadeLimit?: number; devFreeze?: boolean } = {},
): Promise<LogicWorld> {
  const project = makeProject();
  project.variables = [...project.variables, ...LOGIC_VARS];
  const ep1 = project.chapters.find((c) => c.id === 'ep1') as Chapter;
  if (opts.chapterWatches) ep1.watches = opts.chapterWatches;
  const index = buildProjectIndex(project);
  const slide = opts.slide ?? { ...emptySlide('ep1.s10') };
  const state = newGameState(project, { chapter: 'ep1', seed: 's' });
  state.slideId = slide.id;
  enterSlide(state, slide.id, index, 'goto');
  const rng = createRng('logic');
  const profile = emptyPlayerProfile(project.id);
  const fake = fakeHost();
  const w = {
    project,
    index,
    state,
    rng,
    profile,
    fake,
    navs: [] as NavigationRequest[],
    events: [] as LogicEvent[],
    slide,
    abort: new AbortController(),
    profileVersion: 0,
    busy: false,
  } as LogicWorld;
  const evalCtx = () =>
    createEvalContext({ state, rng, tables: TABLES, profile, slide: w.slide, tableDefs: project.tables });
  const ctxFor = (extra: Partial<ActionContext>): ActionContext => {
    const ctx: ActionContext = {
      project,
      index,
      state,
      rng,
      host: fake.host,
      eval: evalCtx(),
      signal: w.abort.signal,
      ...extra,
    };
    const skip = sequenceSkip(index, evalCtx);
    if (skip) ctx.skip = skip;
    return ctx;
  };
  const apply = (nav: NavigationRequest): void => {
    w.navs.push(nav);
    // aplicar = o slide sai: as listas dele são abortadas (o jogo faz o mesmo)
    w.abort.abort();
    w.abort = new AbortController();
  };
  w.session = new LogicSession<NavigationRequest>({
    project: () => project,
    state: () => state,
    slide: () => w.slide,
    evalContext: evalCtx,
    profileVersion: () => w.profileVersion,
    busy: () => w.busy,
    runOwn: async (actions: readonly Action[], site: string, cascade: Cascade) => {
      const r = await runActions(actions, ctxFor({ logic: w.session.hooks, cascade, site }));
      return r.navigation;
    },
    navigate: async (nav) => apply(nav),
    log: (level, message) => fake.logs.push({ level, message }),
    emit: (e) => w.events.push(e),
    debug: true,
    ...(opts.cascadeLimit !== undefined ? { cascadeLimit: opts.cascadeLimit } : {}),
  });
  w.session.tracker.freeze = opts.devFreeze ?? false;
  w.run = async (list, o = {}) => {
    const extra: Partial<ActionContext> = {};
    if (o.site) extra.site = o.site;
    if (o.context) extra.context = o.context;
    if (w.session.active && o.context !== 'onExit') extra.logic = w.session.hooks;
    const r = await runActions(list, ctxFor(extra));
    if (r.navigation) apply(r.navigation);
    return r;
  };
  w.enter = async (s: Slide, o = {}) => {
    enterSlide(state, s.id, index, 'goto');
    w.slide = s;
    return w.session.enter(o.fresh ?? false);
  };
  w.vars = () => state.vars;
  await w.session.enter(true);
  return w;
}

/** Atalhos de ações tipadas. */
export const act = {
  set: (name: string, value: string): Action => ({ do: 'setVar', name, op: 'set', value }),
  add: (name: string, value: string): Action => ({ do: 'setVar', name, op: 'add', value }),
  goto: (slide: SlideId): Action => ({ do: 'goto', slide }),
  wait: (ms: number): Action => ({ do: 'wait', ms }),
  modal: (text: string): Action => ({ do: 'message', text, style: 'modal' }),
  toast: (text: string): Action => ({ do: 'message', text, style: 'toast' }),
  gameOver: (): Action => ({ do: 'gameOver', offerRetry: true }),
};

/** Regra "Quando <when>" (subida). */
export function whenRule(id: string, when: string, actions: Action[]): Watch {
  return { id, when, actions };
}

/** Regra "Quando estas variáveis mudarem". */
export function varsRule(id: string, vars: string[], actions: Action[], when?: string): Watch {
  return when === undefined ? { id, vars, actions } : { id, vars, when, actions };
}

/** Slide com regras/temporizadores. */
export function logicSlide(id: SlideId, extra: Partial<Slide> = {}): Slide {
  return { ...emptySlide(id), ...extra };
}
