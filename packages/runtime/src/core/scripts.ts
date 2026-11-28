/**
 * Scripts do PROJETO (`ModuleDecl.entry = "scripts/…"`) — F6, L02 (FORMATO §5.9.8; `docs/F6_DESENHO.md` §D2.8).
 * PURO: transforma as exportações de um módulo de script (carregado por quem roda o jogo — o player da L04 importa
 * `game/scripts/<id>.js` do `BuildManifest.scripts`; a prévia da L10, da rota do servidor local) num `GameModule` e
 * acha as funções da ação `runScript`. O carregador é INJETADO (`GameOptions.scripts`): o runtime nunca busca script
 * por conta própria nem por parâmetro de URL.
 *
 * Contrato do arquivo (normativo):
 * - exportação PADRÃO = um `GameModule` (`onEnter`/`onTick`/`onExit`/`devWin`) OU uma FÁBRICA `(ctx) =>
 *   { tick?(dt), exit?(), devWin?() }` — estado novo a cada execução (variável de módulo vazaria de uma entrada para
 *   a outra), o mesmo `defineGame` do kit dos minigames;
 * - exportações NOMEADAS = funções `(api: ScriptApi, ...args)` da ação `runScript` ("Executar macro:");
 * - script NUNCA navega (o módulo termina com `ctx.go.end(…)`; a função grava variável);
 * - erro = registrado e ignorado; `onEnter`/fábrica que LANÇA = módulo PULADO no quadro seguinte (`go.end('skip')`
 *   = `onSkip ?? onWin`, o mesmo do cartão) — e o registro diz por quê (DIRECAO #20).
 */
import type { ModuleDecl } from '@vnbobo/format';
import type {
  GameModule,
  ModuleContext,
  ObjectApi,
  ScriptApi,
  ScriptController,
  ScriptExports,
  ScriptFunction,
} from './modules.ts';

/** O módulo declarado é um script do projeto (e não um `builtin:` da engine)? */
export function isScriptDecl(decl: Pick<ModuleDecl, 'entry'>): boolean {
  return decl.entry.startsWith('scripts/');
}

/** Termina o módulo como PULADO no próximo quadro (sem timers no contexto: só o erro sobe). */
function skipNextFrame(ctx: ModuleContext): void {
  try {
    ctx.after(0, () => ctx.go.end('skip'));
  } catch {
    // contexto sem timers
  }
}

/**
 * O `GameModule` de um script (`id` = o `ModuleDecl.id` do projeto) a partir da exportação PADRÃO; `null` = o
 * script não exporta um minigame (só funções de "Executar macro").
 */
export function scriptModule(id: string, exports: ScriptExports, title?: string): GameModule | null {
  const d = exports['default'];
  const flag = (v: unknown): boolean => v === true;
  if (typeof d === 'function') {
    const factory = d as (ctx: ModuleContext) => ScriptController | void;
    const runs = new WeakMap<ModuleContext, ScriptController>();
    const m: GameModule = {
      id,
      onEnter(ctx) {
        let c: ScriptController | void;
        try {
          c = factory(ctx);
        } catch (e) {
          skipNextFrame(ctx);
          throw e;
        }
        if (c && typeof c === 'object') runs.set(ctx, c);
      },
      onTick(ctx, dt) {
        runs.get(ctx)?.tick?.(dt);
      },
      onExit(ctx) {
        const c = runs.get(ctx);
        runs.delete(ctx);
        c?.exit?.();
      },
      devWin(ctx) {
        runs.get(ctx)?.devWin?.();
      },
    };
    if (
      flag((d as { mountBeforeTransition?: unknown }).mountBeforeTransition) ||
      flag(exports['mountBeforeTransition'])
    )
      m.mountBeforeTransition = true;
    if (title !== undefined) m.title = title;
    return m;
  }
  if (d && typeof d === 'object') {
    const g = d as Partial<GameModule>;
    if (typeof g.onEnter !== 'function' && typeof g.onTick !== 'function') return null;
    const m: GameModule = {
      id,
      onEnter(ctx) {
        let r: void | Promise<void>;
        try {
          r = g.onEnter?.(ctx);
        } catch (e) {
          skipNextFrame(ctx);
          throw e;
        }
        if (r && typeof (r as Promise<void>).then === 'function')
          return (r as Promise<void>).catch((e: unknown) => {
            skipNextFrame(ctx);
            throw e;
          });
        return r;
      },
    };
    if (typeof g.onTick === 'function') m.onTick = (ctx, dt) => g.onTick?.(ctx, dt);
    if (typeof g.onExit === 'function') m.onExit = (ctx) => g.onExit?.(ctx);
    if (typeof g.devWin === 'function') m.devWin = (ctx) => g.devWin?.(ctx);
    if (g.mountBeforeTransition === true) m.mountBeforeTransition = true;
    const t = title ?? g.title;
    if (t !== undefined) m.title = t;
    return m;
  }
  return null;
}

/** A função NOMEADA `fn` do script (a ação `runScript`); `null` = não existe ou não é função. */
export function scriptFunction(exports: ScriptExports, fn: string): ScriptFunction | null {
  if (fn === 'default' || !Object.hasOwn(exports, fn)) return null;
  const f = exports[fn];
  return typeof f === 'function' ? (f as ScriptFunction) : null;
}

/**
 * A função de script ("Executar macro:") continuou DEPOIS que o slide saiu (ou que a lista de ações que a chamou foi
 * abortada): a API dela recusa tudo o que lê ou muda o jogo — a função para na próxima chamada e nada é escrito no
 * slide seguinte. Quem roda o jogo registra (`info`) e segue; não é erro do script.
 */
export class ScriptStoppedError extends Error {
  constructor() {
    super('interrompida: o slide saiu (ou a lista que a chamou foi abortada) — o resto da função não roda');
    this.name = 'ScriptStoppedError';
  }
}

/** Métodos do `ObjectApi` que devolvem outros objetos (a cópia também passa pela guarda). */
const OBJECT_RESULTS: ReadonlySet<PropertyKey> = new Set(['child', 'children', 'clone']);

/**
 * A `ScriptApi` de UMA chamada da ação `runScript`, viva enquanto `alive()` — depois, toda chamada que lê ou muda o
 * jogo (`vars`, `table`, `rand`, `audio`, `ui`, `obj`/`find`/`all`/`tagged` e os objetos que eles devolveram:
 * propriedades escritas e métodos) lança `ScriptStoppedError`. `stage`, `prefs` e `log` continuam (não mexem no
 * jogo). O mesmo objeto do hospedeiro devolve sempre o mesmo objeto guardado (`api.obj('A') === api.obj('A')`).
 */
export function guardScriptApi(api: ScriptApi, alive: () => boolean): ScriptApi {
  const guard = (): void => {
    if (!alive()) throw new ScriptStoppedError();
  };
  const wrapped = new WeakMap<ObjectApi, ObjectApi>();
  const wrap = (o: ObjectApi): ObjectApi => {
    let p = wrapped.get(o);
    if (!p) {
      p = new Proxy(o, {
        get(t, k) {
          const v: unknown = Reflect.get(t, k, t);
          if (typeof v !== 'function') return v;
          const fn = v as (...a: unknown[]) => unknown;
          return (...a: unknown[]): unknown => {
            guard();
            const r = fn.apply(t, a);
            if (!OBJECT_RESULTS.has(k)) return r;
            if (Array.isArray(r)) return (r as ObjectApi[]).map(wrap);
            return r ? wrap(r as ObjectApi) : r;
          };
        },
        set(t, k, v) {
          guard();
          return Reflect.set(t, k, v, t);
        },
      });
      wrapped.set(o, p);
    }
    return p;
  };
  const guarded =
    <A extends unknown[], R>(f: (...a: A) => R) =>
    (...a: A): R => {
      guard();
      return f(...a);
    };
  return {
    stage: api.stage,
    prefs: api.prefs,
    obj: (nameOrId) => {
      guard();
      return wrap(api.obj(nameOrId));
    },
    find: (nameOrId) => {
      guard();
      const o = api.find(nameOrId);
      return o ? wrap(o) : null;
    },
    all: (name) => {
      guard();
      return api.all(name).map(wrap);
    },
    tagged: (tag) => {
      guard();
      return api.tagged(tag).map(wrap);
    },
    rand: {
      int: guarded((min: number, max: number) => api.rand.int(min, max)),
      float: guarded(() => api.rand.float()),
      pick: <T>(items: readonly T[]): T => {
        guard();
        return api.rand.pick(items);
      },
    },
    vars: {
      get: guarded((name: string) => api.vars.get(name)),
      set: guarded((name: string, value: Parameters<ScriptApi['vars']['set']>[1]) => api.vars.set(name, value)),
    },
    table: guarded((id: string) => api.table(id)),
    audio: {
      music: guarded((track: string | null) => api.audio.music(track)),
      sfx: guarded((asset: string, volume?: number) => api.audio.sfx(asset, volume)),
    },
    ui: {
      message: guarded((text: string) => api.ui.message(text)),
      prompt: guarded((title: string, opts?: { numeric?: boolean; maxLength?: number }) => api.ui.prompt(title, opts)),
      toast: guarded((text: string, ms?: number) => api.ui.toast(text, ms)),
    },
    log: (...args) => api.log(...args),
  };
}

/**
 * Arquivo:linha:coluna de um erro de script, pela PILHA (o 1º quadro num arquivo de `scripts/`); `null` = a pilha
 * não diz. O caminho fica o do projeto (`entry`); linha/coluna são as do arquivo CARREGADO (o mapa de código da
 * prévia traduz para o fonte — L10).
 */
export function scriptErrorPosition(e: unknown, entry: string): { script: string; line?: number; column?: number } {
  const stack = e instanceof Error && typeof e.stack === 'string' ? e.stack : '';
  const m = /(?:^|[\s(@])([^\s()@]*scripts\/[^\s():]+):(\d+):(\d+)/m.exec(stack);
  if (!m) return { script: entry };
  return { script: entry, line: Number(m[2]), column: Number(m[3]) };
}
