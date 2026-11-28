/**
 * Hospedeiro FALSO de módulos para testes e simulações (Node, sem DOM) — `@vnbobo/modules/testing`.
 * Dono: arquiteto dos minigames.
 *
 * Mesmo contrato do hospedeiro do navegador (`runtime/src/dom/module-host.ts`), espelhado regra a
 * regra e conferido em `test/testing.test.ts`:
 * - quadro = fechar a entrada (`createInputState` do runtime: `pressed`/`held`/`released`, ponteiro
 *   que persiste, eventos) → timers vencidos → animações (`fadeOut`/`moveTo`) → `onTick(dt)`; `dt`
 *   limitado a `RUNTIME_CONFIG.maxDtSeconds`; relógio do JOGO (o teste avança);
 * - objetos pelo nome/ID (`obj` lança, `find` devolve null, `all` com filhos e clones), caixa do slide
 *   em pt do palco (`worldBounds`, como o render), visibilidade PRÓPRIA (a de um filho não olha o pai);
 * - clones: nascem no lugar atual do molde, com a visibilidade/texto dele e pose base; filhos da cópia
 *   com o deslocamento da cópia; `clone()` de filho de cópia lança; `setImage` e o TEXTO de clones não
 *   aparecem no jogo de verdade (o falso registra um aviso no log);
 * - `go.end` encerra: `onExit`, timers cancelados, animações completadas, clones removidos, pose/filtro/
 *   recorte dos objetos do slide desfeitos (visibilidade e texto ficam, como no render), controles tirados;
 * - erros do módulo: o jogo registra e segue; aqui sobem para o teste (`strict`, padrão) e ficam em `errors`.
 */
import {
  worldBounds,
  type JsonObject,
  type JsonValue,
  type PlayerPrefs,
  type Placement,
  type Rect,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import {
  RUNTIME_CONFIG,
  createInputState,
  createRng,
  type ClipInset,
  type ControlsOptions,
  type GameModule,
  type InputFrame,
  type ModuleContext,
  type ObjectApi,
  type TapSample,
  type TimerHandle,
} from '@vnbobo/runtime/core';

/** Objeto sintético. Caixas em pt do PALCO (também as dos filhos — sem referencial do pai). */
export interface FakeObjectSpec {
  id?: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  hidden?: boolean;
  text?: string;
  tags?: string[];
  children?: FakeObjectSpec[];
}

export interface FakeHostOptions {
  /** Objetos do slide (sintéticos) — ou `slide`. */
  objects?: readonly FakeObjectSpec[];
  /** Um `Slide` do formato (fixture sintética ou slide real lido de `local/` num teste `skipIf`). */
  slide?: Slide;
  params?: JsonObject;
  /** `ctx.config` (o runtime já mistura `ModuleDecl.config` + `prefs.modules[id]`). */
  config?: JsonObject;
  prefs?: PlayerPrefs;
  vars?: Record<string, JsonValue>;
  tables?: Record<string, JsonValue>;
  seed?: string | number;
  stage?: { w: number; h: number };
  /** Erros do módulo sobem para o teste (padrão true). */
  strict?: boolean;
  /** Respostas do `ui.prompt`, em ordem (acabou = `null`). */
  promptAnswers?: (string | null)[];
}

/** Retrato de um objeto (para asserções). */
export interface FakeObjectState {
  id: string;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  text: string;
  opacity: number;
  rot: number;
  brightness: number;
  highlight: string | null;
  clip: ClipInset | null;
  image: string | null;
  /** Etiqueta do clone (`null` = objeto do slide). */
  tag: string | null;
  isClone: boolean;
}

export interface FakeHost {
  readonly ctx: ModuleContext;
  /** Segundos de jogo desde o início. */
  readonly time: number;
  readonly outcome: string | null;
  readonly ended: boolean;
  readonly errors: readonly string[];
  readonly logs: readonly string[];
  readonly toasts: readonly string[];
  readonly messages: readonly string[];
  readonly music: readonly (string | null)[];
  readonly sfx: readonly string[];
  /** Controles de toque pedidos agora (ou null). */
  readonly controls: { spec: Readonly<Record<string, string>>; opts: ControlsOptions } | null;
  /** Variáveis do jogo (o módulo escreve aqui). */
  readonly vars: Record<string, JsonValue>;
  /** Um quadro de `dt` segundos (padrão 1/60). */
  frame(dt?: number): void;
  /** Avança `seconds` em quadros de `step` (padrão 1/60). */
  advance(seconds: number, step?: number): void;
  /** Avança até `cond()` (checada depois de cada quadro) ou `maxSeconds`; devolve se chegou. */
  runUntil(cond: () => boolean, maxSeconds: number, step?: number): boolean;
  // Entrada: vale a partir do PRÓXIMO quadro (como no jogo).
  press(action: string): void;
  release(action: string): void;
  /** Aperta e solta antes do próximo quadro (`pressed` E `released` no mesmo quadro). */
  tapAction(action: string): void;
  pointer(x: number, y: number, down: boolean, touch?: boolean): void;
  /** Toque/clique sem arrasto em (x, y): ponteiro desce e sobe + `click` (o mesmo que o navegador manda). */
  tap(x: number, y: number, touch?: boolean): void;
  /** Só o evento `click` (o ponteiro vem à parte, por `pointer`) — para roteiros gravados do navegador. */
  click(): void;
  /** Toque no CENTRO da caixa atual do objeto. */
  tapObject(target: string | ObjectApi, touch?: boolean): void;
  state(target: string | ObjectApi): FakeObjectState;
  /** Clones vivos (com a etiqueta, se dada). */
  clones(tag?: string): ObjectApi[];
  /** Slide saiu sem resultado (`onExit` + limpeza). */
  dispose(): void;
  /** Modo dev: "vencer minigame". */
  devWin(): void;
}

interface Node {
  id: string;
  name: string;
  base: Rect;
  tags: string[];
  children: Node[];
  dx: number;
  dy: number;
  rot: number;
  opacity: number;
  visible: boolean;
  text: string;
  brightness: number;
  highlight: string | null;
  clip: ClipInset | null;
  image: string | null;
  /** Cópia: raiz da cópia e etiqueta (a raiz aponta para si). */
  clone: { root: Node; tag: string } | null;
  api: ObjectApi | null;
}

interface Timer {
  due: number;
  every: number | null;
  fn: () => void;
  cancelled: boolean;
}

interface Tween {
  start: number;
  ms: number;
  step: (p: number) => void;
  resolve: () => void;
  done: boolean;
}

const textOfObject = (o: SceneObject): string =>
  o.kind === 'shape' && o.text ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '';

/** Objetos de um `Slide` como especificações do falso (caixas no palco pelo `worldBounds`, igual ao render). */
export function specsFromSlide(slide: Slide): FakeObjectSpec[] {
  const conv = (o: SceneObject, chain: Placement[]): FakeObjectSpec => {
    const c = [...chain, o];
    const b = worldBounds(c);
    const spec: FakeObjectSpec = { id: o.id, name: o.name, x: b.x, y: b.y, w: b.w, h: b.h };
    if (o.hidden) spec.hidden = true;
    const t = textOfObject(o);
    if (t) spec.text = t;
    if (o.tags?.length) spec.tags = [...o.tags];
    if (o.kind === 'group') spec.children = o.children.map((ch) => conv(ch, c));
    return spec;
  };
  return slide.objects.map((o) => conv(o, []));
}

const nameMatches = (name: string, filter: string | RegExp | undefined): boolean => {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return name === filter;
  filter.lastIndex = 0;
  return filter.test(name);
};

export function startFakeModule(module: GameModule, opts: FakeHostOptions = {}): FakeHost {
  const strict = opts.strict ?? true;
  const stage = opts.stage ?? { w: 960, h: 540 };
  const rng = createRng(opts.seed ?? 'fake');
  const input = createInputState();
  const vars: Record<string, JsonValue> = { ...(opts.vars ?? {}) };
  const prompts = [...(opts.promptAnswers ?? [])];
  const errors: string[] = [];
  const logs: string[] = [];
  const toasts: string[] = [];
  const messages: string[] = [];
  const music: (string | null)[] = [];
  const sfx: string[] = [];
  const timers: Timer[] = [];
  const tweens: Tween[] = [];
  const clones: Node[] = [];
  let controls: FakeHost['controls'] = null;
  let controlsUsed = false;
  let now = 0;
  let lastFrame: InputFrame | null = null;
  let outcome: string | null = null;
  let ended = false;
  let disposed = false;
  let autoId = 0;

  const fail = (where: string, e: unknown): void => {
    const msg = `${where}: ${e instanceof Error ? e.message : String(e)}`;
    errors.push(msg);
    if (strict) throw e instanceof Error ? e : new Error(msg);
  };

  const build = (s: FakeObjectSpec): Node => ({
    id: s.id ?? `fake/${++autoId}`,
    name: s.name,
    base: { x: s.x, y: s.y, w: s.w, h: s.h },
    tags: s.tags ?? [],
    children: (s.children ?? []).map(build),
    dx: 0,
    dy: 0,
    rot: 0,
    opacity: 1,
    visible: !s.hidden,
    text: s.text ?? '',
    brightness: 1,
    highlight: null,
    clip: null,
    image: null,
    clone: null,
    api: null,
  });
  const roots: Node[] = (opts.slide ? specsFromSlide(opts.slide) : (opts.objects ?? [])).map(build);
  const walk = (list: readonly Node[], out: Node[]): Node[] => {
    for (const n of list) {
      out.push(n);
      walk(n.children, out);
    }
    return out;
  };
  const slideNodes = walk(roots, []);

  const addTween = (ms: number, step: (p: number) => void): Promise<void> =>
    new Promise<void>((resolve) => {
      if (ms <= 0 || disposed) {
        step(1);
        resolve();
        return;
      }
      step(0);
      tweens.push({ start: now, ms, step, resolve, done: false });
    });

  const ownerOffset = (n: Node): { dx: number; dy: number } =>
    n.clone && n.clone.root !== n ? { dx: n.clone.root.dx, dy: n.clone.root.dy } : { dx: 0, dy: 0 };

  const copyTree = (n: Node, rootTag: string, root: Node | null): Node => {
    const c: Node = {
      ...n,
      base: { ...n.base },
      tags: [...n.tags],
      dx: 0,
      dy: 0,
      rot: 0,
      opacity: 1,
      brightness: 1,
      highlight: null,
      clip: null,
      children: [],
      clone: null,
      api: null,
    };
    const r = root ?? c;
    c.clone = { root: r, tag: rootTag };
    c.children = n.children.map((ch) => copyTree(ch, rootTag, r));
    return c;
  };

  const apiFor = (n: Node): ObjectApi => {
    if (n.api) return n.api;
    const isCopy = !!n.clone;
    const api: ObjectApi = {
      id: n.id,
      name: n.name,
      get x() {
        return n.base.x + ownerOffset(n).dx + n.dx;
      },
      set x(v: number) {
        n.dx = v - n.base.x - ownerOffset(n).dx;
      },
      get y() {
        return n.base.y + ownerOffset(n).dy + n.dy;
      },
      set y(v: number) {
        n.dy = v - n.base.y - ownerOffset(n).dy;
      },
      w: n.base.w,
      h: n.base.h,
      get rot() {
        return n.rot;
      },
      set rot(v: number) {
        n.rot = v;
      },
      get opacity() {
        return n.opacity;
      },
      set opacity(v: number) {
        n.opacity = Math.max(0, Math.min(1, v));
      },
      get visible() {
        return n.visible;
      },
      set visible(v: boolean) {
        n.visible = v;
      },
      get text() {
        return n.text;
      },
      set text(v: string) {
        if (isCopy) logs.push(`aviso: texto de clone (${n.name}) não aparece no jogo de verdade`);
        n.text = v;
      },
      get brightness() {
        return n.brightness;
      },
      set brightness(v: number) {
        n.brightness = Number.isFinite(v) ? Math.max(0, v) : 1;
      },
      setImage(asset) {
        if (isCopy) logs.push(`aviso: setImage em clone (${n.name}) é ignorado no jogo de verdade`);
        else n.image = asset;
      },
      bounds() {
        const o = ownerOffset(n);
        return { x: n.base.x + o.dx + n.dx, y: n.base.y + o.dy + n.dy, w: n.base.w, h: n.base.h };
      },
      child(name) {
        return api.children().find((c) => c.name === name) ?? null;
      },
      children() {
        return n.children.map(apiFor);
      },
      clone(o = {}) {
        if (n.clone && n.clone.root !== n) throw new Error(`clone() de filho de cópia não é suportado (${n.name})`);
        const start = api.bounds();
        // a cópia guarda a caixa do MOLDE como base; a posição vem do deslocamento (igual ao navegador)
        const c = copyTree(n, o.tag ?? '', null);
        clones.push(c);
        const ca = apiFor(c);
        ca.x = o.x ?? start.x;
        ca.y = o.y ?? start.y;
        return ca;
      },
      destroy() {
        const i = clones.indexOf(n);
        if (i >= 0) clones.splice(i, 1);
        else n.visible = false;
      },
      highlight(color) {
        n.highlight = color && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(color) ? color.slice(0, 7) : null;
      },
      setClip(inset) {
        n.clip = inset ? { ...inset } : null;
      },
      fadeOut(seconds) {
        const from = n.opacity;
        return addTween(seconds * 1000, (p) => {
          n.opacity = from * (1 - p);
        });
      },
      moveTo(target, seconds = 0) {
        const tx = target.x;
        const ty = target.y;
        const fx = api.x;
        const fy = api.y;
        return addTween(seconds * 1000, (p) => {
          api.x = fx + (tx - fx) * p;
          api.y = fy + (ty - fy) * p;
        });
      },
    };
    n.api = api;
    return api;
  };

  const findNode = (nameOrId: string): Node | null =>
    slideNodes.find((n) => n.id === nameOrId) ?? slideNodes.find((n) => n.name === nameOrId) ?? null;

  const taps = (): TapSample[] => {
    const f = lastFrame;
    if (!f?.pointer) return [];
    const out: TapSample[] = [];
    for (const e of f.events) if (e.type === 'click') out.push({ x: f.pointer.x, y: f.pointer.y });
    return out;
  };

  const end = (o: string): void => {
    if (ended) return;
    ended = true;
    outcome = o;
    cleanup();
  };

  const addTimer = (seconds: number, fn: () => void, every: boolean): TimerHandle => {
    const ms = Math.max(0, seconds * 1000);
    const t: Timer = { due: now + ms, every: every ? Math.max(1, ms) : null, fn, cancelled: false };
    timers.push(t);
    return {
      cancel() {
        t.cancelled = true;
      },
    };
  };

  const ctx: ModuleContext = {
    params: opts.params ?? {},
    config: opts.config ?? {},
    prefs: opts.prefs ?? {},
    stage,
    obj(nameOrId) {
      const o = ctx.find(nameOrId);
      if (!o) throw new Error(`módulo ${module.id}: objeto inexistente "${nameOrId}"`);
      return o;
    },
    find(nameOrId) {
      const n = findNode(nameOrId);
      return n ? apiFor(n) : null;
    },
    all(name) {
      const out: ObjectApi[] = [];
      for (const n of slideNodes) if (nameMatches(n.name, name)) out.push(apiFor(n));
      for (const c of clones) if (nameMatches(c.name, name)) out.push(apiFor(c));
      return out;
    },
    tagged(tag) {
      const out: ObjectApi[] = [];
      for (const n of slideNodes) if (n.tags.includes(tag)) out.push(apiFor(n));
      for (const c of clones) if (c.clone?.tag === tag) out.push(apiFor(c));
      return out;
    },
    input: {
      pressed: (a) => lastFrame?.pressed.has(a) ?? false,
      held: (a) => lastFrame?.held.has(a) ?? false,
      axis(which) {
        const f = lastFrame;
        if (!f) return 0;
        const [neg, pos] = which === 'horizontal' ? ['left', 'right'] : ['up', 'down'];
        return (f.held.has(pos) ? 1 : 0) - (f.held.has(neg) ? 1 : 0);
      },
      pointer() {
        const p = lastFrame?.pointer;
        return p ? { x: p.x, y: p.y, down: p.down, touch: p.touch } : null;
      },
      taps,
      tapped(target) {
        if (!target.visible) return false;
        const b = target.bounds();
        return taps().some((t) => t.x >= b.x && t.x <= b.x + b.w && t.y >= b.y && t.y <= b.y + b.h);
      },
    },
    rand: {
      int: (min, max) => rng.int(min, max),
      float: () => rng.next(),
      pick: (items) => rng.pick(items),
    },
    vars: {
      get: (name) => vars[name] ?? null,
      set: (name, value) => {
        vars[name] = value;
      },
    },
    table: (id) => opts.tables?.[id] ?? null,
    audio: {
      music: (track) => {
        music.push(track);
      },
      sfx: (asset) => {
        sfx.push(asset);
      },
    },
    ui: {
      message: (text) => {
        messages.push(text);
        return Promise.resolve();
      },
      prompt: () => Promise.resolve(prompts.length ? (prompts.shift() as string | null) : null),
      toast: (text) => {
        toasts.push(text);
      },
    },
    go: {
      end: (o) => end(o),
      win: () => end('win'),
      lose: () => end('lose'),
    },
    elapsed: () => now / 1000,
    every: (s, fn) => addTimer(s, fn, true),
    after: (s, fn) => addTimer(s, fn, false),
    overlaps(a, b) {
      const p = a.bounds();
      const q = b.bounds();
      return p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    },
    controls(spec, o) {
      controlsUsed = true;
      controls = Object.keys(spec).length ? { spec: { ...spec }, opts: { ...(o ?? {}) } } : null;
    },
    log(...args) {
      logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    },
  };

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    try {
      module.onExit?.(ctx);
    } catch (e) {
      errors.push(`onExit: ${e instanceof Error ? e.message : String(e)}`);
    }
    for (const t of timers) t.cancelled = true;
    timers.length = 0;
    for (const tw of tweens.splice(0)) {
      if (tw.done) continue;
      tw.done = true;
      tw.resolve();
    }
    clones.length = 0;
    for (const n of slideNodes) {
      n.dx = 0;
      n.dy = 0;
      n.rot = 0;
      n.opacity = 1;
      n.clip = null;
      n.brightness = 1;
      n.highlight = null;
    }
    if (controlsUsed) controls = null;
  };

  const frame = (dt = 1 / 60): void => {
    if (ended || disposed) return;
    const step = Math.max(0, Math.min(dt, RUNTIME_CONFIG.maxDtSeconds));
    now += step * 1000;
    lastFrame = input.frame();
    for (const t of [...timers]) {
      if (t.cancelled || now < t.due) continue;
      try {
        t.fn();
      } catch (e) {
        fail('timer', e);
      }
      if (t.every !== null && !t.cancelled) t.due += t.every * Math.max(1, Math.ceil((now - t.due + 1) / t.every));
      else t.cancelled = true;
      if (ended) return;
    }
    for (let i = timers.length - 1; i >= 0; i--) if ((timers[i] as Timer).cancelled) timers.splice(i, 1);
    for (const tw of [...tweens]) {
      if (tw.done) continue;
      const p = Math.min(1, (now - tw.start) / tw.ms);
      try {
        tw.step(p);
      } catch (e) {
        fail('animação', e);
      }
      if (p >= 1) {
        tw.done = true;
        tw.resolve();
      }
    }
    for (let i = tweens.length - 1; i >= 0; i--) if ((tweens[i] as Tween).done) tweens.splice(i, 1);
    try {
      module.onTick?.(ctx, step);
    } catch (e) {
      fail('onTick', e);
    }
  };

  const resolveTarget = (target: string | ObjectApi): ObjectApi =>
    typeof target === 'string' ? ctx.obj(target) : target;

  const stateOf = (api: ObjectApi): FakeObjectState => {
    const n = [...slideNodes, ...clones.flatMap((c) => walk([c], []))].find((x) => x.api === api);
    if (!n) throw new Error(`objeto desconhecido (clone destruído?): ${api.name}`);
    const b = api.bounds();
    return {
      id: n.id,
      name: n.name,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      visible: n.visible,
      text: n.text,
      opacity: n.opacity,
      rot: n.rot,
      brightness: n.brightness,
      highlight: n.highlight,
      clip: n.clip,
      image: n.image,
      tag: n.clone?.tag ?? null,
      isClone: !!n.clone,
    };
  };

  try {
    const r = module.onEnter?.(ctx);
    if (r && typeof (r as Promise<void>).catch === 'function')
      (r as Promise<void>).catch((e: unknown) => errors.push(`onEnter: ${e instanceof Error ? e.message : String(e)}`));
  } catch (e) {
    fail('onEnter', e);
  }

  const host: FakeHost = {
    ctx,
    get time() {
      return now / 1000;
    },
    get outcome() {
      return outcome;
    },
    get ended() {
      return ended;
    },
    errors,
    logs,
    toasts,
    messages,
    music,
    sfx,
    get controls() {
      return controls;
    },
    vars,
    frame,
    advance(seconds, step = 1 / 60) {
      let left = seconds;
      while (left > 1e-9 && !ended && !disposed) {
        const dt = Math.min(step, left);
        frame(dt);
        left -= dt;
      }
    },
    runUntil(cond, maxSeconds, step = 1 / 60) {
      let t = 0;
      while (t < maxSeconds && !ended && !disposed) {
        if (cond()) return true;
        frame(step);
        t += step;
      }
      return cond();
    },
    press(action) {
      input.push({ type: 'action', action, down: true, t: now });
    },
    release(action) {
      input.push({ type: 'action', action, down: false, t: now });
    },
    tapAction(action) {
      input.push({ type: 'action', action, down: true, t: now });
      input.push({ type: 'action', action, down: false, t: now });
    },
    pointer(x, y, down, touch = false) {
      input.push({ type: 'pointer', sample: { x, y, down, touch }, t: now });
    },
    tap(x, y, touch = false) {
      input.push({ type: 'pointer', sample: { x, y, down: true, touch }, t: now });
      input.push({ type: 'pointer', sample: { x, y, down: false, touch }, t: now });
      input.push({ type: 'click', object: null, t: now });
    },
    click() {
      input.push({ type: 'click', object: null, t: now });
    },
    tapObject(target, touch = false) {
      const b = resolveTarget(target).bounds();
      host.tap(b.x + b.w / 2, b.y + b.h / 2, touch);
    },
    state: (target) => stateOf(resolveTarget(target)),
    clones(tag) {
      return clones.filter((c) => tag === undefined || c.clone?.tag === tag).map(apiFor);
    },
    dispose() {
      if (ended) return;
      ended = true;
      cleanup();
    },
    devWin() {
      if (ended) return;
      try {
        module.devWin?.(ctx);
      } catch (e) {
        fail('devWin', e);
      }
      if (!ended) end('win');
    },
  };
  return host;
}
