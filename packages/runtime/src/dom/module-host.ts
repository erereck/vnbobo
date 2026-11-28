/**
 * Hospedeiro de MÓDULOS (minigames) no navegador — INTERNO (não sai no barril). Dono original: T10;
 * a API (core/modules.ts) e este hospedeiro são do arquiteto dos minigames desde a F2b
 * (`docs/PLANO_F2.md`, registro em `docs/CONTRATO_MUDANCAS.md`).
 *
 * Monta o `ModuleContext` (core/modules.ts) sobre a visão do slide: objetos por nome/ID (e todos
 * pelo nome, para as convenções do VBA), clones (com os filhos da CÓPIA), entrada do quadro (ações,
 * ponteiro e toques), sorteio com o RNG do jogo, variáveis, tabelas, áudio, interface, timers e
 * animações utilitárias (`every`/`after`/`fadeOut`/`moveTo`, no relógio do JOGO — a pausa congela),
 * colisão e controles de toque. Tudo o que o módulo cria (clones, timers, animações, filtros,
 * recortes, controles) é desfeito quando ele termina ou o slide sai (ciclo de vida com limpeza
 * total). O módulo termina com `go.end(resultado)` e NUNCA navega; quem aplica o resultado é o
 * jogo (ações `onWin`/`onLose`/`outcomes`).
 *
 * Limites conhecidos: `x/y` escritos movem o objeto na VISÃO (não no mundo salvo); `rot`/`opacity`
 * usam o estado visual do objeto (uma animação da timeline no mesmo objeto, no mesmo quadro, vence);
 * colisão e toque pela caixa alinhada aos eixos.
 */
import type { JsonObject, JsonValue, PlayerPrefs, Rect, SceneObject } from '@vnbobo/format';
import { NEUTRAL_VISUAL, type ObjectHandle, type SlideView } from '@vnbobo/render';
import type { Rng } from '../core/rng.ts';
import type { InputFrame } from '../core/input.ts';
import {
  clipInsetCss,
  type ControlsOptions,
  type GameModule,
  type ModuleContext,
  type ObjectApi,
  type TapSample,
  type TimerHandle,
} from '../core/modules.ts';
import type { ModuleOutcome } from '../core/actions.ts';
import { RUNTIME_CONFIG } from '../core/config.ts';

export interface ModuleHostEnv {
  module: GameModule;
  params: JsonObject;
  config: JsonObject;
  prefs: Readonly<PlayerPrefs>;
  stage: { w: number; h: number };
  view: SlideView;
  rng: () => Rng;
  input: () => InputFrame | null;
  vars: { get(name: string): JsonValue; set(name: string, value: JsonValue): void };
  table(id: string): JsonValue;
  audio: { music(track: string | null): void; sfx(asset: string, volume?: number): void };
  ui: ModuleContext['ui'];
  /** Relógio do JOGO em ms (congela na pausa). */
  now(): number;
  controls(spec: Readonly<Record<string, string>> | null, opts?: ControlsOptions): void;
  /**
   * `error` = falha do módulo (vai para os erros do jogo); padrão `info` (o `ctx.log`). `error` (o que o módulo
   * lançou, quando há): o jogo tira dele a POSIÇÃO no script (`scriptErrorPosition` — W13 onda 2, Pedido 3 da L10).
   */
  log(message: string, level?: 'info' | 'error', error?: unknown): void;
}

export interface ModuleRun {
  /** Resultado (`go.end`); `null` = descartado sem resultado (`dispose`). Sempre termina. */
  readonly outcome: Promise<ModuleOutcome | null>;
  readonly ctx: ModuleContext;
  /** Um quadro (`dt` em s, já limitado). */
  tick(dt: number): void;
  /** Termina sem resultado (slide saiu): `onExit`, limpeza; `outcome` resolve com `null`. */
  dispose(): void;
  /** Modo dev: "vencer minigame". */
  devWin(): void;
  readonly ended: boolean;
}

interface Timer {
  due: number;
  every: number | null;
  fn: () => void;
  cancelled: boolean;
}

/** Animação utilitária no relógio do JOGO (`fadeOut`/`moveTo`). */
interface Tween {
  start: number;
  ms: number;
  step: (p: number) => void;
  resolve: () => void;
  done: boolean;
}

/** Estado visual que o módulo escreveu num objeto (desfeito na limpeza). */
interface Visual {
  dx: number;
  dy: number;
  rot: number;
  opacity: number;
  clip: string | null;
  brightness: number;
  highlight: string | null;
}

/** Cópia viva (raiz): o elemento copiado e as APIs dos filhos da cópia. */
interface CloneRec {
  el: HTMLElement;
  tag: string;
  api: ObjectApi;
  vis: Visual;
  parts: Map<string, ObjectApi>;
}

/** Chave interna: o estado visual de uma API (a raiz do clone precisa dele para os filhos). */
const VIS: unique symbol = Symbol('nvModuleVisual');

const textOf = (o: SceneObject): string =>
  o.kind === 'shape' && o.text ? o.text.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n') : '';

const nameMatches = (name: string, filter: string | RegExp | undefined): boolean => {
  if (filter === undefined) return true;
  if (typeof filter === 'string') return name === filter;
  filter.lastIndex = 0;
  return filter.test(name);
};

const filterCss = (v: Visual): string => {
  const parts: string[] = [];
  if (v.brightness !== 1) parts.push(`brightness(${Math.max(0, v.brightness)})`);
  if (v.highlight) parts.push(`drop-shadow(0 0 4px ${v.highlight}) drop-shadow(0 0 2px ${v.highlight})`);
  return parts.join(' ');
};

export function startModule(env: ModuleHostEnv): ModuleRun {
  const timers: Timer[] = [];
  const tweens: Tween[] = [];
  const clones: CloneRec[] = [];
  const objects = new Map<string, ObjectApi>();
  /** Objetos do slide com estado visual escrito pelo módulo (para `resetVisual` + filtro na limpeza). */
  const touched = new Set<ObjectHandle>();
  const startedAt = env.now();
  let controlsUsed = false;
  let ended = false;
  let disposed = false;
  let resolveOutcome: (o: ModuleOutcome | null) => void = () => undefined;
  const outcome = new Promise<ModuleOutcome | null>((r) => (resolveOutcome = r));

  const newVisual = (): Visual => ({ dx: 0, dy: 0, rot: 0, opacity: 1, clip: null, brightness: 1, highlight: null });

  const addTween = (ms: number, step: (p: number) => void): Promise<void> =>
    new Promise<void>((resolve) => {
      if (ms <= 0 || disposed) {
        step(1);
        resolve();
        return;
      }
      step(0);
      tweens.push({ start: env.now(), ms, step, resolve, done: false });
    });

  /**
   * API de um objeto. `h` = handle do objeto (num filho de clone, o handle do filho NO MOLDE);
   * `copy` = elemento da cópia (raiz ou descendente) e `owner` = a cópia dona (deslocamento).
   */
  const apiFor = (h: ObjectHandle, copy?: { el: HTMLElement; owner: CloneRec | null }): ObjectApi => {
    if (!copy) {
      const cached = objects.get(h.id);
      if (cached) return cached;
    }
    const base = h.baseBounds();
    const vis = newVisual();
    const el = copy?.el ?? h.el;
    const isClonePart = !!copy;
    /** Deslocamento herdado da cópia dona (filho de clone). */
    const ownerOffset = (): { dx: number; dy: number } =>
      copy?.owner && copy.owner.vis !== vis ? { dx: copy.owner.vis.dx, dy: copy.owner.vis.dy } : { dx: 0, dy: 0 };
    const applyVisual = (): void => {
      if (isClonePart) {
        el.style.translate = vis.dx || vis.dy ? `${vis.dx}px ${vis.dy}px` : '';
        el.style.opacity = vis.opacity < 1 ? String(vis.opacity) : '';
        el.style.rotate = vis.rot ? `${vis.rot}deg` : '';
        el.style.clipPath = vis.clip ?? '';
      } else {
        touched.add(h);
        h.setVisual({ ...NEUTRAL_VISUAL, tx: vis.dx, ty: vis.dy, rot: vis.rot, opacity: vis.opacity, clip: vis.clip });
      }
    };
    const applyFilter = (): void => {
      if (!isClonePart) touched.add(h);
      el.style.filter = filterCss(vis);
    };
    let text = textOf(h.object);
    let visibleFlag = !isClonePart && h.el.style.visibility !== 'hidden';
    const api: ObjectApi = {
      id: h.id,
      name: h.object.name,
      get x() {
        return base.x + ownerOffset().dx + vis.dx;
      },
      set x(v: number) {
        vis.dx = v - base.x - ownerOffset().dx;
        applyVisual();
      },
      get y() {
        return base.y + ownerOffset().dy + vis.dy;
      },
      set y(v: number) {
        vis.dy = v - base.y - ownerOffset().dy;
        applyVisual();
      },
      w: base.w,
      h: base.h,
      get rot() {
        return vis.rot;
      },
      set rot(v: number) {
        vis.rot = v;
        applyVisual();
      },
      get opacity() {
        return vis.opacity;
      },
      set opacity(v: number) {
        vis.opacity = Math.max(0, Math.min(1, v));
        applyVisual();
      },
      get visible() {
        return isClonePart ? el.style.visibility !== 'hidden' : visibleFlag;
      },
      set visible(v: boolean) {
        if (isClonePart) {
          if (v) {
            el.style.removeProperty('visibility');
            // o render esconde com DUAS propriedades (render CONTRACT, "Cópias do DOM")
            el.style.removeProperty('content-visibility');
          } else el.style.visibility = 'hidden';
        } else {
          visibleFlag = v;
          h.setVisible(v);
        }
      },
      get text() {
        return text;
      },
      set text(v: string) {
        text = v;
        if (!isClonePart) h.setText(v);
      },
      get brightness() {
        return vis.brightness;
      },
      set brightness(v: number) {
        vis.brightness = Number.isFinite(v) ? Math.max(0, v) : 1;
        applyFilter();
      },
      setImage(asset) {
        if (!isClonePart) h.setImage(asset);
      },
      bounds(): Rect {
        const o = ownerOffset();
        return { x: base.x + o.dx + vis.dx, y: base.y + o.dy + vis.dy, w: base.w, h: base.h };
      },
      child(name) {
        return api.children().find((c) => c.name === name) ?? null;
      },
      children() {
        if (h.object.kind !== 'group') return [];
        const out: ObjectApi[] = [];
        for (const c of h.object.children) {
          const ch = env.view.get(c.id);
          if (!ch) continue;
          if (!copy) {
            out.push(apiFor(ch));
            continue;
          }
          const owner = copy.owner as CloneRec;
          let part = owner.parts.get(c.id);
          if (!part) {
            const partEl = el.querySelector<HTMLElement>(`[data-nv-id="${c.id}"]`);
            if (!partEl) continue;
            part = apiFor(ch, { el: partEl, owner });
            owner.parts.set(c.id, part);
          }
          out.push(part);
        }
        return out;
      },
      clone(o = {}) {
        if (isClonePart && copy?.owner?.api !== api)
          throw new Error(`módulo ${env.module.id}: clone() de filho de cópia não é suportado (${h.object.name})`);
        const start = api.bounds();
        // a cópia parte da pose BASE do molde (sem o deslocamento/opacidade/recorte/filtro escritos
        // pelo módulo, que iriam junto no estilo inline e somariam com os da cópia)
        if (!isClonePart && touched.has(h)) h.setVisual({ ...NEUTRAL_VISUAL });
        const node = el.cloneNode(true) as HTMLElement;
        if (!isClonePart && touched.has(h)) applyVisual();
        node.style.filter = '';
        // O render esconde com DUAS propriedades inline (`visibility` + `content-visibility`; render
        // CONTRACT, "Cópias do DOM"): a cópia de um molde oculto herdaria o `content-visibility:
        // hidden` e não desenharia nada ao ficar visível. A `visibility` continua (a cópia nasce com o
        // estado do molde; os descendentes ocultos seguem ocultos). Medido no Edge: 0 → 3 724/3 724 px.
        node.style.removeProperty('content-visibility');
        if (o.tag) node.dataset['nvTag'] = o.tag;
        el.parentNode?.appendChild(node);
        const rec = { el: node, tag: o.tag ?? '', parts: new Map<string, ObjectApi>() } as CloneRec;
        // a cópia começa no lugar ATUAL do molde (inclusive o deslocamento escrito pelo módulo)
        const c = apiFor(h, { el: node, owner: rec });
        rec.api = c;
        rec.vis = (c as ObjectApi & { [VIS]: Visual })[VIS];
        clones.push(rec);
        c.x = o.x ?? start.x;
        c.y = o.y ?? start.y;
        return c;
      },
      destroy() {
        const i = clones.findIndex((r) => r.api === api);
        if (i >= 0) {
          (clones[i] as CloneRec).el.remove();
          clones.splice(i, 1);
        } else api.visible = false;
      },
      highlight(color) {
        vis.highlight = color && /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(color) ? color.slice(0, 7) : null;
        applyFilter();
      },
      setClip(inset) {
        vis.clip = clipInsetCss(inset);
        applyVisual();
      },
      fadeOut(seconds) {
        const from = vis.opacity;
        return addTween(seconds * 1000, (p) => {
          vis.opacity = from * (1 - p);
          applyVisual();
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
    Object.defineProperty(api, VIS, { value: vis, enumerable: false });
    if (!copy) objects.set(h.id, api);
    return api;
  };

  /** Objetos do slide na ordem de desenho (com filhos de grupos). */
  const walk = (list: readonly SceneObject[], out: ObjectHandle[]): void => {
    for (const o of list) {
      const h = env.view.get(o.id);
      if (h) out.push(h);
      if (o.kind === 'group') walk(o.children, out);
    }
  };

  const end = (o: ModuleOutcome): void => {
    if (ended) return;
    ended = true;
    cleanup();
    resolveOutcome(o);
  };

  const addTimer = (seconds: number, fn: () => void, every: boolean): TimerHandle => {
    const ms = Math.max(0, seconds * 1000);
    const t: Timer = { due: env.now() + ms, every: every ? Math.max(1, ms) : null, fn, cancelled: false };
    timers.push(t);
    return {
      cancel() {
        t.cancelled = true;
      },
    };
  };

  const taps = (): TapSample[] => {
    const f = env.input();
    if (!f?.pointer) return [];
    const out: TapSample[] = [];
    for (const e of f.events) if (e.type === 'click') out.push({ x: f.pointer.x, y: f.pointer.y });
    return out;
  };

  const ctx: ModuleContext = {
    params: env.params,
    config: env.config,
    prefs: env.prefs,
    stage: env.stage,
    obj(nameOrId) {
      const found = ctx.find(nameOrId);
      // F6 (L02): a mensagem em pt-BR que o autor do script lê no Console (o 1º contato não pode ser um minigame
      // que some calado — FORMATO §5.9.8)
      if (!found) throw new Error(`módulo ${env.module.id}: objeto "${nameOrId}" não existe neste slide`);
      return found;
    },
    find(nameOrId) {
      const h = env.view.get(nameOrId) ?? env.view.byName(nameOrId)[0];
      return h ? apiFor(h) : null;
    },
    all(name) {
      const hs: ObjectHandle[] = [];
      walk(env.view.slide.objects, hs);
      const out: ObjectApi[] = [];
      for (const h of hs) if (nameMatches(h.object.name, name)) out.push(apiFor(h));
      for (const c of clones) if (nameMatches(c.api.name, name)) out.push(c.api);
      return out;
    },
    tagged(tag) {
      const out: ObjectApi[] = [];
      for (const h of env.view.objects.values()) if (h.object.tags?.includes(tag)) out.push(apiFor(h));
      for (const c of clones) if (c.tag === tag) out.push(c.api);
      return out;
    },
    input: {
      pressed: (a) => env.input()?.pressed.has(a) ?? false,
      held: (a) => env.input()?.held.has(a) ?? false,
      axis(axis) {
        const f = env.input();
        if (!f) return 0;
        const [neg, pos] = axis === 'horizontal' ? ['left', 'right'] : ['up', 'down'];
        return (f.held.has(pos) ? 1 : 0) - (f.held.has(neg) ? 1 : 0);
      },
      pointer() {
        const p = env.input()?.pointer;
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
      int: (min, max) => env.rng().int(min, max),
      float: () => env.rng().next(),
      pick: (items) => env.rng().pick(items),
    },
    vars: env.vars,
    table: (id) => env.table(id),
    audio: env.audio,
    ui: env.ui,
    go: {
      end: (o) => end(o),
      win: () => end('win'),
      lose: () => end('lose'),
    },
    elapsed: () => Math.max(0, (env.now() - startedAt) / 1000),
    every: (s, fn) => addTimer(s, fn, true),
    after: (s, fn) => addTimer(s, fn, false),
    overlaps(a, b) {
      const p = a.bounds();
      const q = b.bounds();
      return p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;
    },
    controls(spec, opts) {
      controlsUsed = true;
      env.controls(Object.keys(spec).length ? spec : null, opts ?? {});
    },
    log(...args) {
      env.log(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
    },
  };

  const cleanup = (): void => {
    if (disposed) return;
    disposed = true;
    try {
      env.module.onExit?.(ctx);
    } catch (e) {
      env.log(`onExit do módulo falhou: ${String(e)}`, 'error', e);
    }
    for (const t of timers) t.cancelled = true;
    timers.length = 0;
    // quem espera uma animação não fica preso: completa na hora
    for (const tw of tweens.splice(0)) {
      if (tw.done) continue;
      tw.done = true;
      tw.resolve();
    }
    for (const c of clones) c.el.remove();
    clones.length = 0;
    for (const h of touched) {
      h.resetVisual();
      h.el.style.filter = '';
    }
    touched.clear();
    objects.clear();
    if (controlsUsed) env.controls(null);
  };

  try {
    const r = env.module.onEnter?.(ctx);
    if (r && typeof (r as Promise<void>).catch === 'function')
      (r as Promise<void>).catch((e: unknown) => env.log(`onEnter do módulo falhou: ${String(e)}`, 'error', e));
  } catch (e) {
    env.log(`onEnter do módulo falhou: ${String(e)}`, 'error', e);
  }

  return {
    outcome,
    ctx,
    get ended() {
      return ended;
    },
    tick(dt) {
      if (ended || disposed) return;
      const now = env.now();
      for (const t of [...timers]) {
        if (t.cancelled || now < t.due) continue;
        try {
          t.fn();
        } catch (e) {
          env.log(`timer do módulo falhou: ${String(e)}`, 'error', e);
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
          env.log(`animação do módulo falhou: ${String(e)}`, 'error', e);
        }
        if (p >= 1) {
          tw.done = true;
          tw.resolve();
        }
      }
      for (let i = tweens.length - 1; i >= 0; i--) if ((tweens[i] as Tween).done) tweens.splice(i, 1);
      try {
        env.module.onTick?.(ctx, Math.min(dt, RUNTIME_CONFIG.maxDtSeconds));
      } catch (e) {
        env.log(`onTick do módulo falhou: ${String(e)}`, 'error', e);
      }
    },
    dispose() {
      if (!ended) {
        ended = true;
        cleanup();
        // ninguém fica esperando um módulo descartado (lista, `startSlideModule`, SlideRun preso)
        resolveOutcome(null);
      }
    },
    devWin() {
      if (ended) return;
      if (env.module.devWin) {
        try {
          env.module.devWin(ctx);
        } catch (e) {
          env.log(`devWin falhou: ${String(e)}`, 'error', e);
        }
      }
      if (!ended) end('win');
    },
  };
}
