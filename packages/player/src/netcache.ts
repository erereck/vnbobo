/**
 * W17 (J02/J03) — os dados do jogo (`game/*.json`) pelo cache, do lado da PÁGINA, quando a rede não ajuda.
 *
 * O service worker (`vite.config.ts`) serve `game/*.json` com NetworkFirst SEM prazo: com a rede ruim (o servidor
 * responde, mas cada pedido leva 25 s — sinal fraco, rede da operadora travando) o jogo esperava a rede mesmo com o
 * capítulo BAIXADO ("Carregando…" 25 s; cada slide novo, outros 25 s). Sem internet nenhuma era imediato (o fetch
 * falha na hora e o SW cai no cache). Aqui, antes do SW:
 * - os PEDAÇOS das seções com hash no nome (`game/chapters/<cap>/<seção>.<n>.<hash8>.json` — conteúdo IMUTÁVEL) saem
 *   do cache de dados (`novelo-game-data`) quando estão lá, sem ir à rede (o capítulo baixado abre e avança na hora);
 * - os de nome FIXO (`project.json`, `build.json`, tabelas, `fonts.css`) esperam a rede no máximo
 *   `GAME_DATA_TIMEOUT_MS`; depois, se o cache tiver o arquivo, ele vale (a resposta da rede, quando chegar, o SW guarda
 *   para a próxima vez); sem cópia no cache, continua esperando a rede;
 * - a rede FALHOU (sem internet, sem SW controlando): o cache, se tiver.
 * A regra do próprio SW (CacheFirst nos pedaços com hash, `networkTimeoutSeconds`) é do arquiteto (configs): pedido em
 * `player/CONTRACT.md`, W17 — este contorno continua certo depois dela (só deixa de ter o que fazer).
 */
import { DATA_CACHE, HASHED_CHUNK_RE, type CacheLike, type CacheStorageLike } from './offline.ts';

/** Prazo da rede para os JSON de nome fixo quando há cópia no cache (ms). */
export const GAME_DATA_TIMEOUT_MS = 3000;

/**
 * Pedaço de seção com o hash do conteúdo no nome (o `vnbobo build` publica assim — `cli/src/config.ts`). W18: a
 * definição mora em `offline.ts` (o download também reaproveita esses pedaços do cache); daqui continua exportada.
 */
export { HASHED_CHUNK_RE };

/** Arquivo de dados do jogo que este contorno trata (o mesmo que a regra NetworkFirst do SW cobre, menos scripts). */
const GAME_DATA_RE = /\/game\/.*\.(?:json|css)$/;

/** A resposta mínima que o player lê (a do `fetch` — e a do cache, que é um `Response`). */
export interface DataResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text?(): Promise<string>;
  headers?: { get(name: string): string | null };
}

export type DataFetch = (url: string) => Promise<DataResponse>;

export interface GameDataFetchOptions {
  /** O `fetch` de verdade (padrão do navegador com `cache: 'no-cache'`). */
  fetch: DataFetch;
  /** A Cache API (a do service worker); `null` = sem cache (o `fetch` puro). */
  caches: CacheStorageLike | null;
  timeoutMs?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.replace(/[?#].*$/, '');
  }
}

/** `fetch` dos dados do jogo com as regras do topo (devolve o mesmo tipo de resposta do `fetch`). */
export function gameDataFetch(opts: GameDataFetchOptions): DataFetch {
  const timeoutMs = opts.timeoutMs ?? GAME_DATA_TIMEOUT_MS;
  const later = opts.setTimeout ?? ((fn, ms) => setTimeout(fn, ms));
  const cancel = opts.clearTimeout ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  let cache: Promise<CacheLike | null> | null = null;
  const dataCache = (): Promise<CacheLike | null> =>
    (cache ??= opts.caches ? opts.caches.open(DATA_CACHE).catch(() => null) : Promise.resolve(null));
  const cached = async (url: string): Promise<Response | undefined> => {
    const c = await dataCache();
    if (!c) return undefined;
    try {
      const r = await c.match(url);
      return r?.ok ? r : undefined;
    } catch {
      return undefined;
    }
  };
  return async (url) => {
    const path = pathOf(url);
    if (!opts.caches || !GAME_DATA_RE.test(path)) return opts.fetch(url);
    if (HASHED_CHUNK_RE.test(path)) {
      const hit = await cached(url);
      if (hit) return hit;
    }
    const net = opts.fetch(url);
    return new Promise<DataResponse>((resolve, reject) => {
      let settled = false;
      const finish = (r: DataResponse): void => {
        if (settled) return;
        settled = true;
        resolve(r);
      };
      const timer = later(() => {
        void cached(url).then((hit) => {
          if (hit) finish(hit);
        });
      }, timeoutMs);
      net.then(
        (r) => {
          cancel(timer);
          finish(r);
        },
        (e: unknown) => {
          cancel(timer);
          if (settled) return;
          void cached(url).then((hit) => {
            if (settled) return;
            settled = true;
            if (hit) resolve(hit);
            else reject(e instanceof Error ? e : new Error(String(e)));
          });
        },
      );
    });
  };
}
