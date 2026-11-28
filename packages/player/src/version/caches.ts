/**
 * R1 (F7) — limpeza dos caches do jogo na TROCA de versão e depois de "Baixar capítulo" de novo (PLANO_F7 R1,
 * F7_DESENHO §10): com os pedaços de nome por hash (B1), o cache `novelo-game-data` do service worker (NetworkFirst,
 * sem expiração) e o "Baixar capítulo" (`offline.ts`) acumulariam os pedaços de todas as versões. Sai de lá todo
 * pedaço (`game/chapters/**.json`) que NÃO é citado:
 * - pelo `build.json` NOVO (todas as seções — o que o jogador pode pedir agora);
 * - pelo `game/retained.json` (os pedaços da versão publicada anterior que o site mantém no ar — B1);
 * - por um capítulo BAIXADO (os registros `novelo-offline` deste jogo: o que o jogador escolheu guardar).
 * Só toca em URLs DESTE jogo (`gameBase`): vários jogos no mesmo `<usuário>.github.io` dividem a origem e os caches.
 * Mídia (`novelo-game-media`) e os JSON de nome fixo (`project.json`, `build.json`, tabelas, `fonts.css`) ficam.
 */
import type { BuildManifest } from '@vnbobo/format';
import { DATA_CACHE, OFFLINE_CACHE, type OfflineRecord } from '../offline.ts';

/** O mínimo da Cache API que a limpeza usa (`Cache.keys()` devolve `Request`s; os testes, `{ url }`). */
export interface PrunableCache {
  keys(): Promise<readonly { url: string }[]>;
  match(url: string): Promise<{ json(): Promise<unknown> } | undefined>;
  delete(url: string): Promise<boolean>;
}
export interface PrunableCaches {
  open(name: string): Promise<PrunableCache>;
}

export interface PruneOptions {
  caches: PrunableCaches;
  /** URL absoluta da pasta `game/` (com barra final). */
  gameBase: string;
  projectId: string;
  /** O manifesto NOVO (o que vale agora). */
  manifest: Pick<BuildManifest, 'sections'>;
  /** Caminhos do `game/retained.json` (relativos a `game/`; `readRetained`). */
  retained?: Iterable<string>;
}

export interface PruneReport {
  /** Pedaços deste jogo achados no cache. */
  scanned: number;
  removed: number;
  kept: number;
  /** Capítulos baixados cujos pedaços foram mantidos. */
  downloaded: number;
}

/**
 * Lê a lista do `game/retained.json` (formato ainda não fixado no FORMATO §12 — B1): aceita `{ "files": [...] }`,
 * `{ "sections": { "<cap>/<seção>": [...] } }` ou uma lista, caminhos relativos a `game/` (com ou sem `game/`). Lixo =
 * lista vazia (nunca lança). O mesmo leitor tolerante do `@vnbobo/deploy` (`retainedPaths`).
 */
export function parseRetained(json: unknown): string[] {
  const out = new Set<string>();
  const add = (v: unknown): void => {
    if (typeof v !== 'string' || !v || v.startsWith('/') || v.includes('\\') || v.split('/').includes('..')) return;
    out.add(v.startsWith('game/') ? v.slice('game/'.length) : v);
  };
  const walk = (v: unknown, depth: number): void => {
    if (depth > 4) return;
    if (Array.isArray(v)) for (const x of v) typeof x === 'string' ? add(x) : walk(x, depth + 1);
    else if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      if (Array.isArray(o['files'])) walk(o['files'], depth + 1);
      if (o['sections'] && typeof o['sections'] === 'object')
        for (const l of Object.values(o['sections'] as Record<string, unknown>)) walk(l, depth + 1);
      if (typeof o['file'] === 'string') add(o['file']);
    }
  };
  walk(json, 0);
  return [...out];
}

/** `game/retained.json` SEM cache; ausente (404), sem rede ou inválido = lista vazia. */
export async function readRetained(
  fetchFn: (url: string, init?: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>,
  gameBase: string,
): Promise<string[]> {
  try {
    const r = await fetchFn(`${gameBase}retained.json`, { cache: 'no-store' });
    return r.ok ? parseRetained(await r.json()) : [];
  } catch {
    return [];
  }
}

/** Pasta dos registros do "Baixar capítulo" deste jogo (`offline.ts#recordKey`, sem o capítulo). */
function recordPrefix(gameBase: string, projectId: string): string {
  return new URL(`../__novelo-offline/${encodeURIComponent(projectId)}/`, gameBase).href;
}

/** Tira dos caches os pedaços deste jogo que ninguém cita mais (regras no topo do arquivo). */
export async function pruneGameCaches(opts: PruneOptions): Promise<PruneReport> {
  const chunkBase = `${opts.gameBase}chapters/`;
  const keep = new Set<string>();
  for (const files of Object.values(opts.manifest.sections)) for (const f of files) keep.add(opts.gameBase + f);
  for (const f of opts.retained ?? []) keep.add(opts.gameBase + f);
  // capítulos baixados: o que eles guardaram continua (o registro diz se ficou desatualizado)
  let downloaded = 0;
  const offline = await opts.caches.open(OFFLINE_CACHE);
  const prefix = recordPrefix(opts.gameBase, opts.projectId);
  for (const req of await offline.keys()) {
    if (!req.url.startsWith(prefix)) continue;
    try {
      const rec = (await (await offline.match(req.url))?.json()) as OfflineRecord | undefined;
      if (rec?.format !== 'novelo-offline/1' || rec.projectId !== opts.projectId) continue;
      downloaded++;
      for (const u of rec.urls) keep.add(u);
    } catch {
      // registro ilegível: não protege nada (o capítulo aparece como "não baixado"/"desatualizado")
    }
  }
  const data = await opts.caches.open(DATA_CACHE);
  let scanned = 0;
  let removed = 0;
  for (const req of await data.keys()) {
    const url = req.url;
    if (!url.startsWith(chunkBase) || !/\.json(\?|$)/.test(url)) continue;
    scanned++;
    if (keep.has(url) || keep.has(url.replace(/\?.*$/, ''))) continue;
    if (await data.delete(url)) removed++;
  }
  return { scanned, removed, kept: scanned - removed, downloaded };
}

/** A Cache API do navegador (`window.caches`), se houver. */
export function browserCaches(win: { caches?: unknown } | null | undefined): PrunableCaches | null {
  const c = win?.caches as { open?: unknown } | undefined;
  return c && typeof c.open === 'function' ? (c as unknown as PrunableCaches) : null;
}
