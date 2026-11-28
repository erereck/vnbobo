/**
 * Depois da F8 — PE44 (trilha BOOT): jogar SEM internet depois de UMA visita, e o aviso "sem conexão" uma vez só.
 *
 * 1. `warmFirstVisit` — na 1ª visita o service worker (`vite.config.ts`) só assume a página DEPOIS de o boot já ter
 *    buscado `project.json`, `build.json`, `fonts.css`, as fontes, o pedaço e as imagens do começo: nada disso passou
 *    por ele, e as regras de runtime (`NetworkFirst`/`CacheFirst`) não guardaram nada — offline, recarregar dava "Não
 *    foi possível abrir o jogo. Failed to fetch". Quando o SW passa a CONTROLAR nesta visita (1ª instalação:
 *    `clientsClaim` → `controllerchange` sem controlador antes — `main.ts`), cada URL de `game/` que a página buscou
 *    SEM ele (COMEÇOU antes de ele assumir e `PerformanceResourceTiming.workerStart === 0`) é buscada DE NOVO, agora pelo SW (que guarda pelas regras
 *    de sempre; o cache HTTP do navegador costuma responder), + `project.json`/`build.json` com a MESMA URL do boot e o
 *    `fonts.css` com as fontes citadas nele. Pedidos que ainda estavam no ar quando o SW assumiu entram pela
 *    observação dos recursos durante `WARM_WINDOW_MS`. Precache na instalação: rejeitado — o `sw.js` é o MESMO para
 *    todo jogo (`globIgnores: ['game/**']`) e não conhece a revisão da build; aqui a revisão é a da build ABERTA (o par
 *    que o boot conferiu).
 * 2. `OfflineSectionNotice` — uma parte do jogo nunca baixada falha sem rede (`GameEvent loadFailed` com
 *    `network: true`, a cada toque): o aviso sai UMA vez por queda; de novo só depois do evento `online` ou de uma
 *    entrada que deu certo (antes: nada na tela e um registro de erro por toque).
 *
 * Sem service worker (automação sem `?sw=1`, `file://`, captura) nada disto roda: nenhuma requisição a mais.
 */

/** Quanto tempo depois de o SW assumir os pedidos que estavam no ar ainda entram no aquecimento (ms). */
export const WARM_WINDOW_MS = 20_000;
/** Pedidos simultâneos do aquecimento (a rede do celular não engasga com o jogo abrindo). */
export const WARM_CONCURRENCY = 4;
/** Entradas de recurso guardadas pelo navegador na 1ª visita (o padrão do Chromium é 250 — um jogo grande passa). */
export const WARM_TIMING_BUFFER = 2000;

/** O aviso de uma parte do jogo que falta sem rede (PE44). */
export const OFFLINE_SECTION_TEXT =
  'Sem conexão: esta parte do jogo ainda não foi baixada. Ela abre quando a internet voltar — ou baixe o capítulo em Capítulos.';
/** Quanto tempo o aviso fica na tela (ms). */
export const OFFLINE_SECTION_TOAST_MS = 6000;

/** O que o aquecimento usa da página (injetável nos testes). */
export interface WarmEnv {
  /** O `fetch` da página (passa pelo service worker que já controla). */
  fetch(url: string): Promise<{ ok: boolean; text(): Promise<string> }>;
  /** Os recursos já buscados (`performance.getEntriesByType('resource')`). */
  entries(): readonly ResourceLike[];
  /** Observa os recursos que terminarem daqui em diante; devolve o "parar". */
  observe?(cb: (entries: readonly ResourceLike[]) => void): () => void;
  setTimeout?(fn: () => void, ms: number): unknown;
}

/** O que importa de um `PerformanceResourceTiming`. */
export interface ResourceLike {
  name: string;
  /** 0 = o pedido NÃO passou por um service worker. */
  workerStart: number;
  /** Quando o pedido começou (`performance.now()`). */
  startTime: number;
}

export interface WarmOptions {
  /** A base dos dados do jogo (URL absoluta terminando em `/` — `PlayerApp.gameBase`). */
  gameBase: string;
  /**
   * URLs que entram sempre, com a MESMA URL do boot: o par `project.json`/`build.json` (`app.ts#loadPublishedPair`) e o
   * `fonts.css` do manifesto (`installFontCss`) — um `.css` buscado traz as fontes citadas nele.
   */
  extra?: readonly string[];
  /**
   * Quando o service worker assumiu (`performance.now()` no `controllerchange`): só os pedidos que COMEÇARAM antes
   * entram (os de depois já passam por ele — ou o player os fez de propósito por fora, como o "Baixar capítulo" pela
   * Cache API, que não pode ser repetido depois de cancelado). Ausente = todos sem `workerStart`.
   */
  controlledAt?: number;
  /** Janela de observação (padrão `WARM_WINDOW_MS`; 0 = só o que já terminou). */
  windowMs?: number;
}

export interface WarmReport {
  /** URLs buscadas de novo (sem repetir). */
  urls: string[];
  /** As que falharam (rede caiu no meio; o SW não guardou). */
  failed: string[];
}

/** As `url(...)` de um CSS (o `fonts.css` do build), absolutas contra `base`. */
export function cssUrls(css: string, base: string): string[] {
  const out: string[] = [];
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)) {
    const raw = (m[2] ?? '').trim();
    if (!raw || raw.startsWith('data:')) continue;
    try {
      out.push(new URL(raw, base).href);
    } catch {
      // URL inválida no CSS: ignora
    }
  }
  return out;
}

/** A URL é um arquivo do jogo (`<gameBase>…`, mesma origem)? Sem o fragmento. */
function inGame(url: string, gameBase: string): string | null {
  try {
    const u = new URL(url);
    u.hash = '';
    return u.href.startsWith(gameBase) ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * Busca de novo, pelo service worker que acabou de assumir, o que a 1ª visita já buscou sem ele (regra no topo).
 * Resolve quando o que já tinha terminado foi buscado; os recursos observados na janela entram depois (sem esperar).
 */
export async function warmFirstVisit(env: WarmEnv, opts: WarmOptions): Promise<WarmReport> {
  const base = opts.gameBase;
  const seen = new Set<string>();
  const report: WarmReport = { urls: [], failed: [] };
  const queue: string[] = [];
  let running = 0;
  let idle: (() => void) | null = null;
  const pump = (): void => {
    while (running < WARM_CONCURRENCY && queue.length) {
      const url = queue.shift() as string;
      running++;
      void env
        .fetch(url)
        .then(
          async (r) => {
            if (!r.ok) {
              report.failed.push(url);
              return;
            }
            // o `fonts.css` traz as fontes: entram também (o CacheFirst das `.woff2` as guarda)
            if (/\.css(?:\?|$)/.test(url)) for (const f of cssUrls(await r.text(), url)) add(f);
          },
          () => void report.failed.push(url),
        )
        .finally(() => {
          running--;
          pump();
          if (!running && !queue.length) idle?.();
        });
    }
  };
  const add = (url: string): void => {
    const u = inGame(url, base);
    if (!u || seen.has(u)) return;
    seen.add(u);
    report.urls.push(u);
    queue.push(u);
    pump();
  };
  const fromEntries = (list: readonly ResourceLike[]): void => {
    const before = opts.controlledAt ?? Infinity;
    for (const e of list) if (!(e.workerStart > 0) && e.startTime < before) add(e.name);
  };
  for (const u of opts.extra ?? []) add(u);
  fromEntries(env.entries());
  const windowMs = opts.windowMs ?? WARM_WINDOW_MS;
  if (windowMs > 0 && env.observe) {
    const stop = env.observe(fromEntries);
    (env.setTimeout ?? setTimeout)(stop, windowMs);
  }
  if (running || queue.length) await new Promise<void>((done) => (idle = done));
  idle = null;
  return report;
}

/** O ambiente de verdade do navegador para `warmFirstVisit`. */
export function browserWarmEnv(win: Window & typeof globalThis): WarmEnv {
  return {
    fetch: (url) => win.fetch(url),
    entries: () => win.performance.getEntriesByType('resource') as PerformanceResourceTiming[],
    observe: (cb) => {
      if (typeof win.PerformanceObserver !== 'function') return () => undefined;
      const obs = new win.PerformanceObserver((list) => cb(list.getEntries() as PerformanceResourceTiming[]));
      try {
        obs.observe({ type: 'resource' });
      } catch {
        return () => undefined;
      }
      return () => obs.disconnect();
    },
    setTimeout: (fn, ms) => win.setTimeout(fn, ms),
  };
}

/**
 * O aviso "sem conexão" de uma parte do jogo que falta (regra 2 no topo): `failed` a cada falha de carga; `true` =
 * mostrar agora. `entered` (uma entrada deu certo) e `online` (a rede voltou) rearmam.
 */
export class OfflineSectionNotice {
  private warned = false;

  failed(network: boolean): boolean {
    if (!network || this.warned) return false;
    this.warned = true;
    return true;
  }

  entered(): void {
    this.warned = false;
  }

  online(): void {
    this.warned = false;
  }
}
