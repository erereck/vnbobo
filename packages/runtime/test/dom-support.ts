/**
 * Apoio dos testes `dom-*` (T10): agendador manual (relógio do jogo determinístico), contexto
 * de áudio FALSO (happy-dom não tem Web Audio), `<audio>` falso, fonte de slides em memória e
 * fábrica de jogo sobre a fixture `minimal` ou projetos sintéticos. Nada de conteúdo real.
 */
import {
  buildProjectIndex,
  emptyPlayerProfile,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { createStage, type AssetResolver, type Stage } from '@vnbobo/render';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import section from '../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import {
  createAudioEngine,
  createGame,
  createMemoryBackend,
  createSaveStore,
  type AudioContextLike,
  type AudioEngine,
  type Game,
  type GameEvent,
  type GameModule,
  type GameOptions,
  type GameScheduler,
  type GameUi,
  type SaveStore,
  type SlideSource,
} from '../src/index.ts';

export const FIXTURE = project as unknown as Project;
export const FIXTURE_SECTION = section as unknown as SectionFile;

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

/** Espera as promessas pendentes (microtarefas + um ciclo de timers reais curtos). */
export async function flush(times = 3): Promise<void> {
  for (let i = 0; i < times; i++) {
    for (let k = 0; k < 10; k++) await Promise.resolve();
    await new Promise<void>((r) => setImmediate(r));
  }
}

/** Agendador manual: o relógio só anda com `advance`. */
export interface ManualScheduler extends GameScheduler {
  advance(ms: number, step?: number): Promise<void>;
  readonly time: number;
  readonly pending: number;
}

export function manualScheduler(): ManualScheduler {
  let time = 0;
  let queue: { fn: (t: number) => void; cancelled: boolean }[] = [];
  const s: ManualScheduler = {
    now: () => time,
    frame(fn) {
      const item = { fn, cancelled: false };
      queue.push(item);
      return {
        cancel() {
          item.cancelled = true;
        },
      };
    },
    async advance(ms, step = 16) {
      let left = ms;
      do {
        const dt = Math.min(step, Math.max(0, left));
        time += dt;
        left -= dt;
        const run = queue;
        queue = [];
        for (const q of run) if (!q.cancelled) q.fn(time);
        await flush(1);
      } while (left > 0);
    },
    get time() {
      return time;
    },
    get pending() {
      return queue.filter((q) => !q.cancelled).length;
    },
  };
  return s;
}

// ---------------------------------------------------------------------------
// Áudio falso
// ---------------------------------------------------------------------------

export interface FakeParam {
  value: number;
  events: { type: string; value: number; time: number }[];
  setValueAtTime(v: number, t: number): void;
  linearRampToValueAtTime(v: number, t: number): void;
  cancelScheduledValues(t: number): void;
}

function fakeParam(v: number): FakeParam {
  const p: FakeParam = {
    value: v,
    events: [],
    setValueAtTime(value, time) {
      p.events.push({ type: 'set', value, time });
      p.value = value;
    },
    linearRampToValueAtTime(value, time) {
      p.events.push({ type: 'ramp', value, time });
      p.value = value;
    },
    cancelScheduledValues(time) {
      p.events.push({ type: 'cancel', value: p.value, time });
    },
  };
  return p;
}

export interface FakeAudioContext {
  state: string;
  currentTime: number;
  destination: object;
  gains: { gain: FakeParam }[];
  sources: { el: unknown }[];
  buffers: number;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  createGain(): unknown;
  decodeAudioData(b: ArrayBuffer): Promise<unknown>;
  createBufferSource(): unknown;
  createMediaElementSource(el: unknown): unknown;
}

export function fakeAudioContext(): FakeAudioContext {
  const ctx: FakeAudioContext = {
    state: 'suspended',
    currentTime: 0,
    destination: {},
    gains: [],
    sources: [],
    buffers: 0,
    resume() {
      ctx.state = 'running';
      return Promise.resolve();
    },
    suspend() {
      ctx.state = 'suspended';
      return Promise.resolve();
    },
    close() {
      ctx.state = 'closed';
      return Promise.resolve();
    },
    createGain() {
      const g = { gain: fakeParam(1), connect: () => undefined, disconnect: () => undefined };
      ctx.gains.push(g);
      return g;
    },
    decodeAudioData() {
      ctx.buffers++;
      return Promise.resolve({ duration: 1 });
    },
    createBufferSource() {
      return { buffer: null, connect: () => undefined, start: () => undefined, stop: () => undefined, onended: null };
    },
    createMediaElementSource(el) {
      const s = { el, connect: () => undefined, disconnect: () => undefined };
      ctx.sources.push(s);
      return s;
    },
  };
  return ctx;
}

/** `<audio>` falso (happy-dom não toca mídia). */
export interface FakeMedia {
  src: string;
  loop: boolean;
  volume: number;
  paused: boolean;
  ended: boolean;
  currentTime: number;
  duration: number;
  preload: string;
  parentNode: { removeChild(n: unknown): void } | null;
  plays: number;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  removeAttribute(n: string): void;
  addEventListener(t: string, l: () => void): void;
  removeEventListener(t: string, l: () => void): void;
  fire(t: string): void;
}

export function fakeMedia(): FakeMedia {
  const listeners = new Map<string, Set<() => void>>();
  const m: FakeMedia = {
    src: '',
    loop: false,
    volume: 1,
    paused: true,
    ended: false,
    currentTime: 0,
    duration: 10,
    preload: '',
    parentNode: null,
    plays: 0,
    play() {
      m.paused = false;
      m.ended = false;
      m.plays++;
      return Promise.resolve();
    },
    pause() {
      m.paused = true;
    },
    load() {
      m.paused = true;
    },
    removeAttribute(n) {
      if (n === 'src') m.src = '';
    },
    addEventListener(t, l) {
      const s = listeners.get(t) ?? new Set();
      s.add(l);
      listeners.set(t, s);
    },
    removeEventListener(t, l) {
      listeners.get(t)?.delete(l);
    },
    fire(t) {
      if (t === 'ended') {
        m.ended = true;
        m.paused = true;
      }
      for (const l of listeners.get(t) ?? []) l();
    },
  };
  return m;
}

export function fakeAudio(): { engine: AudioEngine; ctx: FakeAudioContext; created: FakeMedia[] } {
  const ctx = fakeAudioContext();
  const created: FakeMedia[] = [];
  const engine = createAudioEngine({
    context: () => ctx as unknown as AudioContextLike,
    createAudio: () => {
      const m = fakeMedia();
      created.push(m);
      return m as unknown as HTMLAudioElement;
    },
    fetch: () => Promise.resolve(new ArrayBuffer(8)),
  });
  return { engine, ctx, created };
}

// ---------------------------------------------------------------------------
// Fonte de slides e jogo
// ---------------------------------------------------------------------------

export function memorySource(
  slides: readonly Slide[],
  tables: Record<string, unknown> = {},
): SlideSource & { gets: number } {
  const map = new Map(slides.map((s) => [s.id, s]));
  const src = {
    gets: 0,
    get(id: SlideId) {
      src.gets++;
      const s = map.get(id);
      return s ? Promise.resolve(s) : Promise.reject(new Error(`slide ${id} inexistente`));
    },
    prefetch() {
      return Promise.resolve();
    },
    table(id: string) {
      return id in tables ? Promise.resolve(tables[id]) : Promise.reject(new Error(`tabela ${id}`));
    },
  };
  return src;
}

export const ASSETS: AssetResolver = {
  imageUrl: (r) => `/img/${r.asset}.png`,
  mediaUrl: (a) => `/media/${a}`,
};

export interface TestGame {
  game: Game;
  sched: ManualScheduler;
  stage: Stage;
  storage: SaveStore;
  audio: ReturnType<typeof fakeAudio>;
  events: GameEvent[];
  messages: string[];
  host: HTMLElement;
  source: ReturnType<typeof memorySource>;
  dispose(): void;
}

export async function makeGame(
  opts: {
    project?: Project;
    slides?: readonly Slide[];
    modules?: readonly GameModule[];
    ui?: GameUi;
    extra?: Partial<GameOptions>;
    storage?: SaveStore;
    attachInput?: boolean;
  } = {},
): Promise<TestGame> {
  const p = opts.project ?? clone(FIXTURE);
  const slides = opts.slides ?? clone(FIXTURE_SECTION).slides;
  const host = document.createElement('div');
  host.style.width = '960px';
  host.style.height = '540px';
  document.body.appendChild(host);
  const stage = createStage(host, p);
  const storage = opts.storage ?? createSaveStore(p.id, createMemoryBackend());
  const audio = fakeAudio();
  const sched = manualScheduler();
  const messages: string[] = [];
  const ui: GameUi = opts.ui ?? {
    message: (text) => {
      messages.push(text);
      return Promise.resolve();
    },
    challenge: () => Promise.resolve('skip'),
  };
  const source = memorySource(slides);
  const game = createGame({
    project: p,
    slides: source,
    stage,
    assets: ASSETS,
    storage,
    audio: audio.engine,
    profile: await storage.profile().catch(() => emptyPlayerProfile(p.id)),
    seed: 'teste',
    scheduler: sched,
    skipTransitions: true,
    readyTimeoutMs: 200,
    attachInput: opts.attachInput ?? false,
    ui,
    ...(opts.modules ? { modules: opts.modules } : {}),
    ...opts.extra,
  });
  const events: GameEvent[] = [];
  game.on((e) => events.push(e));
  return {
    game,
    sched,
    stage,
    storage,
    audio,
    events,
    messages,
    host,
    source,
    dispose() {
      game.destroy();
      stage.destroy();
      host.remove();
    },
  };
}

/** Avança até a condição valer (ou estoura). */
export async function until(g: TestGame, cond: () => boolean, maxMs = 10_000, step = 16): Promise<void> {
  for (let t = 0; t <= maxMs; t += step) {
    if (cond()) return;
    await g.sched.advance(step, step);
  }
  await flush(5);
  if (cond()) return;
  throw new Error(`condição não chegou em ${maxMs} ms (slide atual: ${g.game.slide?.id ?? '-'})`);
}

/** Projeto sintético com N slides simples num capítulo (para os testes de ciclo). */
export function syntheticProject(slides: Slide[], over: Partial<Project> = {}): Project {
  const p = clone(FIXTURE);
  p.id = 'sintetico';
  p.start = slides[0]?.id ?? 'demo.s256';
  p.chapters = [
    {
      id: 'demo',
      title: 'Demo',
      start: p.start,
      sections: [
        {
          id: 'main',
          title: 'Principal',
          file: 'chapters/demo/main.json',
          slides: slides.map((s) => s.id),
          hidden: slides.filter((s) => s.hidden).map((s) => s.id),
        },
      ],
    },
  ];
  Object.assign(p, over);
  buildProjectIndex(p);
  return p;
}

export function simpleSlide(id: SlideId, extra: Partial<Slide> = {}): Slide {
  return {
    id,
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects: [],
    advance: { onClick: false },
    ...extra,
  };
}

export function button(
  id: string,
  actions: Slide['onEnter'],
  extra: Record<string, unknown> = {},
): Slide['objects'][number] {
  return {
    id,
    name: `btn ${id}`,
    kind: 'shape',
    x: 10,
    y: 10,
    w: 100,
    h: 50,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FF0000' },
    on: { click: actions ?? [] },
    ...extra,
  } as Slide['objects'][number];
}
