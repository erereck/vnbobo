/**
 * Apoio dos testes do núcleo (T07): projeto SINTÉTICO (nada de conteúdo real), host falso
 * que grava as chamadas, contexto de ações e construtores de slides/efeitos.
 */
import {
  buildProjectIndex,
  emptyPlayerProfile,
  emptySlide,
  type Action,
  type Behavior,
  type Effect,
  type JsonValue,
  type PlayerProfile,
  type Project,
  type ProjectIndex,
  type SceneObject,
  type ShapeObject,
  type Slide,
} from '@vnbobo/format';
import {
  createEvalContext,
  createRng,
  enterSlide,
  newGameState,
  type ActionContext,
  type ActionHost,
  type CancelSignal,
  type GameState,
  type ModuleOutcome,
  type Rng,
} from '../src/core/index.ts';

export const IMG = '0123456789abcdef';
export const IMG2 = 'fedcba9876543210';

/** Projeto sintético: launcher + dois capítulos (ep1 termina em endShow, ep2 em loop). */
export function makeProject(): Project {
  return {
    format: 'novelo/1',
    id: 'teste',
    title: 'Projeto de teste',
    version: '1.2.3',
    stage: { w: 960, h: 540 },
    start: 'menu.s1',
    chapters: [
      {
        id: 'menu',
        title: 'Menu',
        start: 'menu.s1',
        kind: 'launcher',
        sections: [{ id: 'main', title: 'Menu', file: 'chapters/menu/main.json', slides: ['menu.s1', 'menu.s2'] }],
      },
      {
        id: 'ep1',
        title: 'Episódio 1',
        start: 'ep1.s10',
        onEnd: 'endShow',
        sections: [
          {
            id: 'a',
            title: 'Parte A',
            file: 'chapters/ep1/a.json',
            slides: ['ep1.s10', 'ep1.s11', 'ep1.s12', 'ep1.s13'],
            hidden: ['ep1.s12'],
          },
          { id: 'b', title: 'Parte B', file: 'chapters/ep1/b.json', slides: ['ep1.s14', 'ep1.s15'] },
        ],
      },
      {
        id: 'ep2',
        title: 'Episódio 2',
        start: 'ep2.s20',
        onEnd: 'loop',
        sections: [{ id: 'main', title: 'Único', file: 'chapters/ep2/main.json', slides: ['ep2.s20', 'ep2.s21'] }],
      },
    ],
    variables: [
      { name: 'money', type: 'number', initial: 50, scope: 'series', aliases: ['Dinheiro'] },
      { name: 'cards', type: 'list', initial: [], scope: 'series', max: 3 },
      { name: 'name', type: 'string', initial: '', scope: 'series' },
      { name: 'keyEp1', type: 'boolean', initial: false, scope: 'chapter', chapter: 'ep1' },
      { name: 'stepsEp2', type: 'number', initial: 0, scope: 'chapter', chapter: 'ep2' },
    ],
    tables: [
      { id: 'cartas', file: 'data/cartas.json' },
      { id: 'loja', file: 'data/loja.json', key: 'item' },
    ],
    tracks: [
      { id: 'TemaDoMenu', asset: IMG },
      { id: 'FimDeJogo', asset: IMG, loop: false },
    ],
    characters: [],
    fonts: { substitutions: {} },
    player: {
      kiosk: true,
      dialogueTapAdvance: true,
      typewriterSpeed: 1,
      pauseEverywhere: true,
      saveSlots: 3,
      autosave: true,
      orientation: 'landscape',
      minTouchPx: 44,
      reduceFlashes: false,
      storyMode: false,
    },
    assets: {
      [IMG]: {
        kind: 'image',
        mime: 'image/png',
        file: `assets/${IMG}.png`,
        bytes: 1,
        originalName: 'a.png',
        origin: [],
      },
      [IMG2]: {
        kind: 'image',
        mime: 'image/png',
        file: `assets/${IMG2}.png`,
        bytes: 1,
        originalName: 'b.png',
        origin: [],
      },
    },
    modules: [{ id: 'battle', entry: 'builtin:battle' }],
    contentVersion: 2,
  };
}

export const TABLES: ReadonlyMap<string, JsonValue> = new Map<string, JsonValue>([
  ['cartas', { CartaA: { Tipo: 'Fogo', Poder: 7 }, CartaB: { Tipo: 'Água', Poder: 3 } }],
  [
    'loja',
    [
      { item: 'Maçã', preco: 500 },
      { item: 'Pão', preco: 20 },
    ],
  ],
  ['inimigos', { Monstro: [41, 50, 'X', 'Y'] }],
  ['matriz', [['Maçã', 500]]],
]);

export function makeIndex(project: Project): ProjectIndex {
  return buildProjectIndex(project);
}

export function shape(id: string, extra: Partial<ShapeObject> = {}): ShapeObject {
  return {
    id,
    name: extra.name ?? id,
    kind: 'shape',
    x: 100,
    y: 100,
    w: 200,
    h: 100,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FFFFFF' },
    ...extra,
  };
}

export function textShape(id: string, text: string, extra: Partial<ShapeObject> = {}): ShapeObject {
  return shape(id, {
    text: {
      insets: { l: 0, t: 0, r: 0, b: 0 },
      anchor: 't',
      wrap: true,
      autofit: 'none',
      paragraphs: text.split('\n').map((line) => ({ runs: [{ text: line, font: 'A', size: 20, color: '#000000' }] })),
    },
    ...extra,
  });
}

export function slideWith(id: string, objects: SceneObject[], extra: Partial<Slide> = {}): Slide {
  return { ...emptySlide(id), objects, ...extra };
}

/** Promessa controlada pelo teste. */
export interface Deferred<T> {
  promise: Promise<T>;
  resolve(v: T): void;
  reject(e: unknown): void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export interface FakeHost {
  host: ActionHost;
  /** Chamadas na ordem: `[método, ...args]`. */
  calls: unknown[][];
  logs: { level: string; message: string }[];
  /** Esperas pendentes (`wait`) — o teste resolve. */
  waits: Deferred<void>[];
  modals: Deferred<void>[];
  prompts: Deferred<string | null>[];
  modules: Deferred<ModuleOutcome>[];
  /** Resposta automática de `startModule`/`challenge` (sem usar `modules`). */
  autoOutcome?: ModuleOutcome;
  /** Esperas resolvem na hora. */
  instantWait: boolean;
}

export function fakeHost(opts: { instantWait?: boolean; autoOutcome?: ModuleOutcome } = {}): FakeHost {
  const f: FakeHost = {
    calls: [],
    logs: [],
    waits: [],
    modals: [],
    prompts: [],
    modules: [],
    instantWait: opts.instantWait ?? true,
    host: undefined as unknown as ActionHost,
  };
  if (opts.autoOutcome !== undefined) f.autoOutcome = opts.autoOutcome;
  const rec =
    (name: string) =>
    (...args: unknown[]): void => {
      f.calls.push([name, ...args]);
    };
  const outcome = (): Promise<ModuleOutcome> => {
    if (f.autoOutcome !== undefined) return Promise.resolve(f.autoOutcome);
    const d = deferred<ModuleOutcome>();
    f.modules.push(d);
    return d.promise;
  };
  f.host = {
    setVisible: rec('setVisible'),
    setText: rec('setText'),
    setImage: rec('setImage'),
    setPosition: rec('setPosition'),
    media: rec('media'),
    sound: rec('sound'),
    music: rec('music'),
    message(text, style, ms) {
      f.calls.push(['message', text, style, ms]);
      if (style === 'toast') return Promise.resolve();
      const d = deferred<void>();
      f.modals.push(d);
      return d.promise;
    },
    prompt(o) {
      f.calls.push(['prompt', o]);
      const d = deferred<string | null>();
      f.prompts.push(d);
      return d.promise;
    },
    wait(ms) {
      f.calls.push(['wait', ms]);
      if (f.instantWait) return Promise.resolve();
      const d = deferred<void>();
      f.waits.push(d);
      return d.promise;
    },
    pause: rec('pause'),
    resume: rec('resume'),
    openMenu: rec('openMenu'),
    openUrl: rec('openUrl'),
    save(slot) {
      f.calls.push(['save', slot]);
      return Promise.resolve();
    },
    checkpoint: rec('checkpoint'),
    completeChapter: rec('completeChapter'),
    setFlag: rec('setFlag'),
    startModule(module, params, checkpoint) {
      f.calls.push(['startModule', module, params, checkpoint]);
      return outcome();
    },
    challenge(o) {
      f.calls.push(['challenge', o]);
      return outcome();
    },
    runScript(module, fn, args) {
      f.calls.push(['runScript', module, fn, args]);
      return Promise.resolve();
    },
    log(level, message) {
      f.logs.push({ level, message });
    },
  };
  return f;
}

/** Sinal que nunca aborta. */
export const NEVER: CancelSignal = { aborted: false, addEventListener: () => undefined };

export interface Harness {
  project: Project;
  index: ProjectIndex;
  state: GameState;
  rng: Rng;
  profile: PlayerProfile;
  fake: FakeHost;
  ctx: ActionContext;
  slide: Slide | null;
}

/** Contexto de ações num slide (estado de novo jogo já ENTRADO no slide). */
export function harness(
  opts: {
    slide?: Slide;
    at?: string;
    host?: FakeHost;
    signal?: CancelSignal;
    context?: ActionContext['context'];
    state?: GameState;
  } = {},
): Harness {
  const project = makeProject();
  const index = makeIndex(project);
  const at = opts.at ?? opts.slide?.id ?? 'ep1.s10';
  const state = opts.state ?? newGameState(project, { chapter: index.location.get(at)?.chapter ?? 'ep1', seed: 's' });
  if (!opts.state) {
    state.slideId = at;
    enterSlide(state, at, index, 'goto');
  }
  const rng = createRng('harness');
  const profile = emptyPlayerProfile(project.id);
  const fake = opts.host ?? fakeHost();
  const slide = opts.slide ?? null;
  const ctx: ActionContext = {
    project,
    index,
    state,
    rng,
    host: fake.host,
    eval: createEvalContext({ state, rng, tables: TABLES, profile, slide, tableDefs: project.tables }),
    signal: opts.signal ?? NEVER,
  };
  if (opts.context) ctx.context = opts.context;
  return { project, index, state, rng, profile, fake, ctx, slide };
}

/** Atalho para listas de ações tipadas nos testes. */
export function actions(...list: Action[]): Action[] {
  return list;
}

/** Efeito com comportamentos (atalho). */
export function effect(object: string, behaviors: Behavior[], extra: Partial<Effect> = {}): Effect {
  return { target: { object }, class: 'entr', start: 'with', delay: 0, behaviors, ...extra };
}

/** Esvazia as microtarefas (deixa `runActions` avançar até a próxima suspensão). */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
