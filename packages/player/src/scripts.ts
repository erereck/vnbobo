/**
 * Scripts do PROJETO no player (F6, L04-B — FORMATO §5.9.8; `docs/F6_DESENHO.md` §D2.8, §D3.4, §D7.6).
 *
 * O carregador que o player injeta no runtime (`GameOptions.scripts`): importa `game/scripts/<id>.js` do
 * `BuildManifest.scripts` (o JS que o `vnbobo build` empacotou com o empacotador seguro — `cli/src/scripts.ts`) por
 * `import()` dinâmico, na MESMA origem, e devolve as exportações (o runtime faz o minigame da exportação padrão e acha
 * as funções do "Executar macro"). Regras:
 * - só módulos DECLARADOS no projeto como script (`entry = "scripts/…"`) e PUBLICADOS no manifesto; o caminho do
 *   manifesto fica DENTRO de `game/scripts/` e o endereço na origem da página. Nunca por parâmetro de URL: o
 *   `?dev=1&modules=…` só escolhe módulos da ENGINE, e um `?game=` de outro site não traz script (a CSP do site,
 *   `script-src 'self'`, também barraria);
 * - `?v=<builtAt>`: cada build tem o seu endereço — o nome do arquivo é fixo e o cache HTTP do site (10 min no GitHub
 *   Pages) não pode juntar o script velho com o projeto novo. O "Baixar capítulo" (`offline.ts`) guarda o MESMO
 *   endereço (`scriptUrl`);
 * - pré-carga junto com os pedaços (`preloadSlide`, chamado pela pré-carga do runtime — `GameOptions.preloadImages`):
 *   o `import()` do minigame já está pronto quando o slide dele entra; o "Baixar capítulo" importa os scripts do
 *   capítulo (`preload`) — com a página aberta eles ficam no mapa de módulos do navegador e o capítulo joga sem rede;
 * - falha COM internet (`navigator.onLine`): 1 nova tentativa sozinha (`&r=<n>`, `SCRIPT_RETRY_MS` depois) antes de
 *   rejeitar — uma queda passageira não vira o cartão;
 * - falha = rejeita com a frase pt-BR (o runtime registra e o slide mostra o cartão Vencer/Perder/Pular — com a frase
 *   `CARD_SCRIPT_FAILED_TEXT` do `screens.ts`); a próxima tentativa pede de novo com `&r=<n>` (um `import()` que
 *   falhou pode ficar marcado no mapa de módulos). O RUNTIME guarda a falha só até a próxima ENTRADA de slide (W16: o
 *   slide seguinte que usar o módulo pede de novo — também o 2º de dois slides seguidos com o mesmo minigame); o app
 *   ainda esquece no runtime os que falharam (`takeStale` → `Game.reloadScripts`) a cada troca de slide, na volta da
 *   internet e depois do "Baixar capítulo" — menos o minigame do slide na tela (esquecê-lo reentraria o slide);
 * - reabrir SEM rede um capítulo baixado: o service worker serve `game/scripts/*.js` do cache de dados (a regra do
 *   `vite.config.ts`, Pedido 1 da L04-B — W13 onda 2) — `SW_SERVES_PROJECT_SCRIPTS` diz ao app o que prometer no fim
 *   do download.
 * O estado de cada script (`status`) aparece no painel dev (F2).
 */
import {
  forEachAction,
  forEachChapterAction,
  forEachLayoutAction,
  type Action,
  type BuildManifest,
  type Chapter,
  type LayoutDef,
  type ModuleDecl,
  type Project,
  type Slide,
} from '@vnbobo/format';
import { isScriptDecl, type ScriptExports, type ScriptLoader } from '@vnbobo/runtime';

/** Espera antes da nova tentativa automática de um script que falhou COM internet (ms). */
export const SCRIPT_RETRY_MS = 1000;

/**
 * O service worker do player serve `game/scripts/*.js` do cache de dados (reabrir SEM rede um capítulo baixado joga o
 * minigame de script)? SIM desde a W13 onda 2: a regra é do `packages/player/vite.config.ts` (arquiteto — Pedido 1 da
 * L04-B). Sem ela, o fim do "Baixar capítulo" avisaria que os minigames do jogo pedem a página aberta
 * (`OFFLINE_DONE_SCRIPTS_TEXT`). O `test/scripts.test.ts` cobra que este valor acompanhe o `vite.config.ts`.
 */
export const SW_SERVES_PROJECT_SCRIPTS = true;

/** Importa um módulo ES pelo endereço (injetável nos testes; o padrão é o `import()` do navegador). */
export type ScriptImporter = (url: string) => Promise<ScriptExports>;

/** O `import()` do navegador (endereço calculado: o empacotador do player não mexe). */
export const browserImport: ScriptImporter = (url) => import(/* @vite-ignore */ url) as Promise<ScriptExports>;

/**
 * Caminho publicado de um script (`BuildManifest.scripts`): `scripts/<nome>.js` — o nome segue a regra do ID de script
 * da CLI (`SCRIPT_MODULE_ID_RE`); nada de subpasta, `..`, endereço ou outra extensão.
 */
export const SCRIPT_FILE_RE = /^scripts\/[A-Za-z0-9][A-Za-z0-9_-]{0,63}\.js$/;

/**
 * Endereço do script `id` neste build (com `?v=<builtAt>`), ou `null` se o manifesto não o publicou, se o caminho não
 * é um `scripts/<nome>.js` ou se cairia fora de `game/scripts/` ou de `origin` (a origem da página; ausente = não
 * confere). O "Baixar capítulo" guarda este MESMO endereço.
 */
export function scriptUrl(
  manifest: Pick<BuildManifest, 'scripts' | 'builtAt'>,
  gameBase: string,
  id: string,
  origin?: string,
): string | null {
  const file = manifest.scripts?.[id];
  if (typeof file !== 'string' || !SCRIPT_FILE_RE.test(file)) return null;
  let u: URL;
  let dir: URL;
  try {
    u = new URL(file, gameBase);
    dir = new URL('scripts/', gameBase);
  } catch {
    return null;
  }
  if (!u.href.startsWith(dir.href)) return null;
  if (origin !== undefined && origin !== 'null' && u.origin !== origin) return null;
  u.searchParams.set('v', manifest.builtAt);
  return u.href;
}

/** IDs de módulo citados numa lista de ações (`runScript`, `startModule`, `challenge`). */
function actionModule(a: Action): string | undefined {
  if (a.do === 'runScript' || a.do === 'startModule') return a.module;
  if (a.do === 'challenge') return a.module;
  return undefined;
}

/**
 * Módulos que um slide USA (minigame do slide — `module`/`challenge.module` — e as ações: "Executar macro",
 * `startModule`, `challenge`), de qualquer tipo. Use no slide RESOLVIDO (as ações dos objetos do layout entram).
 */
export function slideModuleIds(slide: Slide): Set<string> {
  const out = new Set<string>();
  if (slide.module) out.add(slide.module.module);
  if (slide.challenge?.module !== undefined) out.add(slide.challenge.module);
  forEachAction(slide, (a) => {
    const m = actionModule(a);
    if (m !== undefined) out.add(m);
  });
  return out;
}

/** Módulos citados pelas Regras do Capítulo (`Chapter.watches`) — valem em todo slide dele. */
export function chapterModuleIds(chapter: Chapter): Set<string> {
  const out = new Set<string>();
  forEachChapterAction(chapter, (a) => {
    const m = actionModule(a);
    if (m !== undefined) out.add(m);
  });
  return out;
}

/** Módulos citados pelos objetos de um layout de jogo (F5). */
export function layoutModuleIds(layout: LayoutDef): Set<string> {
  const out = new Set<string>();
  forEachLayoutAction(layout, (a) => {
    const m = actionModule(a);
    if (m !== undefined) out.add(m);
  });
  return out;
}

/** Só os que são SCRIPT do projeto (declarados com `entry = "scripts/…"`). */
export function scriptDeclsOf(project: Pick<Project, 'modules'>, ids: Iterable<string>): ModuleDecl[] {
  const want = new Set(ids);
  return (project.modules ?? []).filter((d) => want.has(d.id) && isScriptDecl(d));
}

/** Estado de um script do projeto (painel dev). */
export type ScriptState = 'aguardando' | 'carregando' | 'pronto' | 'falhou' | 'não publicado';

export interface ScriptStatus {
  id: string;
  /** `scripts/heli.ts` (o fonte, como o projeto declara). */
  entry: string;
  state: ScriptState;
  /** Exporta um minigame (exportação padrão função/objeto)? Só depois de carregado. */
  minigame?: boolean;
  /** Funções nomeadas (o "Executar macro:"), depois de carregado. */
  functions?: string[];
  /** Por que falhou (a frase do log). */
  error?: string;
}

export interface PlayerScriptsOptions {
  /** O projeto em uso (a versão nova publicada no meio do jogo troca — R1). */
  project: () => Pick<Project, 'modules'>;
  /** O manifesto em uso (idem). */
  manifest: () => Pick<BuildManifest, 'scripts' | 'builtAt'>;
  /** URL absoluta da pasta `game/` (com barra final). */
  gameBase: string;
  /** Origem da página (o script precisa ser dela); ausente = não confere. */
  origin?: string | undefined;
  importer?: ScriptImporter;
  log?: (level: 'debug' | 'info' | 'warn' | 'error', message: string) => void;
  /** Um script mudou de estado (o painel dev se refaz). */
  onChange?: () => void;
  /** Há internet? (padrão `navigator.onLine !== false`). Sem internet não há nova tentativa automática. */
  online?: () => boolean;
  /** Espera antes da nova tentativa automática (ms; padrão `SCRIPT_RETRY_MS`; os testes encurtam). */
  retryMs?: number;
}

/** Opções da pré-carga. */
export interface ScriptPreloadOptions {
  /**
   * Pedir de novo também o que FALHOU (o "Baixar capítulo", ação explícita do jogador). Sem isto, a pré-carga não
   * repete o que falhou.
   */
  retryFailed?: boolean;
}

interface Entry {
  promise: Promise<ScriptExports> | null;
  state: ScriptState;
  exports?: ScriptExports;
  error?: string;
  /** Tentativas que falharam (a próxima usa `&r=<n>`). */
  failures: number;
  /**
   * O RUNTIME recebeu uma carga que falhou no `import()` e guarda a falha (o minigame vira o cartão até
   * `Game.reloadScripts`). O app pega estes por `takeStale` e pede a recarga ao runtime.
   */
  stale: boolean;
}

/**
 * O `import()` falhou ao BUSCAR o módulo (rede, servidor), e não ao rodá-lo? Os navegadores rejeitam com `TypeError`:
 * "Failed to fetch dynamically imported module" (Chromium), "error loading dynamically imported module" (Firefox),
 * "Importing a module script failed" (Safari).
 */
export function isNetworkImportError(err: unknown): boolean {
  return (
    err instanceof TypeError &&
    /dynamically imported module|module script failed|failed to fetch|networkerror|load failed/i.test(err.message)
  );
}

/** `navigator.onLine` (sem `navigator` = com internet). */
function navigatorOnline(): boolean {
  const nav = (globalThis as { navigator?: { onLine?: boolean } }).navigator;
  return nav?.onLine !== false;
}

/** O carregador de scripts do player (um por app). */
export class PlayerScripts {
  private readonly opts: PlayerScriptsOptions;
  private readonly importer: ScriptImporter;
  private readonly entries = new Map<string, Entry>();

  constructor(opts: PlayerScriptsOptions) {
    this.opts = opts;
    this.importer = opts.importer ?? browserImport;
  }

  /**
   * O `GameOptions.scripts` do runtime (1× por módulo; a pré-carga e o runtime dividem o mesmo `import()`). Uma carga
   * que o runtime recebeu e que falhou no `import()` fica marcada (`stale`): o runtime guarda a falha — até a próxima
   * entrada de slide, que pede de novo (W16). A carga que o runtime recebeu e DEU CERTO desmarca: o runtime não guarda
   * mais falha nenhuma desse módulo (o 2º de dois slides seguidos com o mesmo minigame, com a internet de volta, joga).
   */
  readonly loader: ScriptLoader = (decl) => {
    const p = this.load(decl);
    p.then(
      () => {
        const e = this.entries.get(decl.id);
        if (e) e.stale = false;
      },
      () => {
        const e = this.entries.get(decl.id);
        if (e?.state === 'falhou') e.stale = true;
      },
    );
    return p;
  };

  private online(): boolean {
    return this.opts.online ? this.opts.online() : navigatorOnline();
  }

  /** Importa o script do módulo declarado (ou devolve o `import()` em andamento/pronto). */
  load(decl: Pick<ModuleDecl, 'id' | 'entry'>): Promise<ScriptExports> {
    const e = this.entry(decl.id);
    if (e.promise) return e.promise;
    if (!isScriptDecl(decl)) {
      return Promise.reject(new Error(`o módulo ${decl.id} não é um script do projeto (${decl.entry})`));
    }
    const base = scriptUrl(this.opts.manifest(), this.opts.gameBase, decl.id, this.opts.origin);
    if (!base) {
      e.state = 'não publicado';
      e.error = `o script ${decl.entry} não está publicado neste jogo (veja as notas do build)`;
      return Promise.reject(new Error(e.error));
    }
    e.state = 'carregando';
    delete e.error;
    const attempt = (): Promise<ScriptExports> => {
      const url = e.failures ? `${base}&r=${e.failures}` : base;
      try {
        return Promise.resolve(this.importer(url));
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    // COM internet, 1 nova tentativa sozinha (outro endereço) antes de rejeitar: a queda passageira não vira o cartão.
    // Só para falha de REDE — um erro do próprio script (sintaxe, exceção no topo) daria o mesmo de novo
    const call = attempt().catch(async (err: unknown) => {
      if (!this.online() || !isNetworkImportError(err)) throw err;
      e.failures++;
      const ms = this.opts.retryMs ?? SCRIPT_RETRY_MS;
      this.opts.log?.(
        'info',
        `o script ${decl.entry} não carregou (${err instanceof Error ? err.message : String(err)}): nova tentativa em ${ms} ms`,
      );
      await new Promise((r) => setTimeout(r, ms));
      return attempt();
    });
    const p = call.then(
      (x) => {
        const exp: ScriptExports = x && typeof x === 'object' ? x : {};
        e.exports = exp;
        e.state = 'pronto';
        this.opts.onChange?.();
        return exp;
      },
      (err: unknown) => {
        // a próxima tentativa pede de novo (outro endereço: o `import()` que falhou pode ficar no mapa de módulos)
        e.promise = null;
        e.failures++;
        e.state = 'falhou';
        e.error = err instanceof Error ? err.message : String(err);
        this.opts.onChange?.();
        throw err;
      },
    );
    e.promise = p;
    return p;
  }

  /**
   * Começa a importar os scripts declarados entre `ids` (a promessa termina quando todos assentam; falha = só um
   * registro `info`). O que já FALHOU não é pedido de novo pela pré-carga (sem rede, cada slide vizinho repetiria o
   * pedido; com o cartão na tela, o pedido não mudaria nada): quem tenta outra vez é o runtime, quando um slide o usar
   * (o app faz o runtime esquecer a falha — `takeStale`) — ou o "Baixar capítulo" (`retryFailed`, ação do jogador).
   */
  preload(ids: Iterable<string>, opts: ScriptPreloadOptions = {}): Promise<void> {
    const again = opts.retryFailed === true;
    const decls = scriptDeclsOf(this.opts.project(), ids).filter(
      (d) => again || this.entries.get(d.id)?.state !== 'falhou',
    );
    const all = decls.map((d) =>
      this.load(d).then(
        () => undefined,
        (err: unknown) =>
          this.opts.log?.(
            'info',
            `pré-carga do script ${d.entry}: ${err instanceof Error ? err.message : String(err)}`,
          ),
      ),
    );
    return Promise.all(all).then(() => undefined);
  }

  /** Pré-carga do que o slide (resolvido) usa — chamada junto com a das imagens do slide. */
  preloadSlide(slide: Slide): void {
    const decls = this.opts.project().modules;
    if (!decls?.some(isScriptDecl)) return;
    void this.preload(slideModuleIds(slide));
  }

  /** Estado de cada script DECLARADO no projeto (painel dev), na ordem do projeto. */
  status(): ScriptStatus[] {
    const out: ScriptStatus[] = [];
    for (const d of this.opts.project().modules ?? []) {
      if (!isScriptDecl(d)) continue;
      const e = this.entries.get(d.id);
      const published = scriptUrl(this.opts.manifest(), this.opts.gameBase, d.id, this.opts.origin) !== null;
      const s: ScriptStatus = {
        id: d.id,
        entry: d.entry,
        state: e?.state ?? (published ? 'aguardando' : 'não publicado'),
      };
      if (e?.exports) {
        const def = e.exports['default'];
        s.minigame = typeof def === 'function' || (!!def && typeof def === 'object');
        s.functions = Object.keys(e.exports)
          .filter((k) => k !== 'default' && typeof e.exports?.[k] === 'function')
          .sort();
      }
      if (e?.error) s.error = e.error;
      out.push(s);
    }
    return out;
  }

  /** IDs dos scripts cujo último `import()` falhou. */
  failedIds(): string[] {
    return [...this.entries].filter(([, e]) => e.state === 'falhou').map(([id]) => id);
  }

  /** Estado do script `id` (`undefined` = nunca pedido). */
  stateOf(id: string): ScriptState | undefined {
    return this.entries.get(id)?.state;
  }

  /**
   * O script `id` (publicado) NÃO CARREGOU — o último `import()` falhou ou o runtime ainda guarda uma falha dele (e uma
   * nova tentativa pode estar em andamento): o cartão diz "não deu para carregar", não "ainda não chegou".
   */
  loadFailed(id: string): boolean {
    const e = this.entries.get(id);
    return !!e && (e.stale || e.state === 'falhou');
  }

  /**
   * Os scripts cuja falha o RUNTIME guarda (`stale`), menos os de `keep` (o minigame do slide na tela: recarregá-lo
   * reentraria o slide) — e deixa de marcá-los: o app passa a lista ao `Game.reloadScripts` (o próximo slide que usar
   * importa de novo). Uma nova falha que chegue ao runtime marca de novo.
   */
  takeStale(keep: ReadonlySet<string> = new Set()): string[] {
    const out: string[] = [];
    for (const [id, e] of this.entries)
      if (e.stale && !keep.has(id)) {
        e.stale = false;
        out.push(id);
      }
    return out;
  }

  /**
   * O script `id` já carregou e exporta um minigame (o slide dele RODA o módulo em vez do cartão)? Não enquanto o
   * runtime ainda guarda uma falha anterior dele (`stale`: o slide mostra o cartão até a recarga).
   */
  minigameReady(id: string): boolean {
    const e = this.entries.get(id);
    const def = e?.exports?.['default'];
    return e?.state === 'pronto' && !e.stale && (typeof def === 'function' || (!!def && typeof def === 'object'));
  }

  private entry(id: string): Entry {
    let e = this.entries.get(id);
    if (!e) {
      e = { promise: null, state: 'aguardando', failures: 0, stale: false };
      this.entries.set(id, e);
    }
    return e;
  }
}

/** Linhas do painel dev: "heli — pronto (minigame; funções: bonus)". */
export function scriptStatusLines(list: readonly ScriptStatus[]): string[] {
  return list.map((s) => {
    const parts: string[] = [];
    if (s.minigame) parts.push('minigame');
    if (s.functions?.length) parts.push(`funções: ${s.functions.join(', ')}`);
    const extra = parts.length ? ` (${parts.join('; ')})` : '';
    const why = s.error ? ` — ${s.error}` : '';
    return `script ${s.id} — ${s.state}${extra}${why}`;
  });
}
