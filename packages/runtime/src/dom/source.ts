/**
 * Fontes de slides do jogo (`SlideSource`) — F5 (P01): devolvem o slide RESOLVIDO (FORMATO §5.3.7).
 *
 * Regras (normativas para o runtime):
 * - Os pedaços guardam os slides CRUS (o que foi publicado: 1 fala vinculada = poucos bytes); a fonte
 *   devolve o resolvido por UM `createSlideResolver` dela (cache por versão; uma página NVL de 64 falas
 *   não refaz as 64 molduras a cada slide).
 * - `get(id)` busca os pedaços da CADEIA em laço: `inheritanceChain(id).missing` é o próximo slide a
 *   buscar (a base pode estar em outro pedaço, seção ou capítulo). Enquanto um `get` resolve, os pedaços
 *   da cadeia ficam PRESOS (o LRU não os despeja no meio). Base inexistente/ausente = `InheritanceError`
 *   (`missing`); ciclo e profundidade também (o jogo trata como slide que não carrega: aviso e o slide
 *   anterior continua jogável — nunca tela preta). Falha de REDE ao buscar a base sai como o erro da rede
 *   (o aviso "sem internet" do jogo depende disso).
 * - `prefetch(ids)` traz os pedaços dos slides E das cadeias deles.
 * - Ao despejar um pedaço do LRU, `resolver.forget(slides do pedaço)`: o cache do resolvedor nunca guarda
 *   mais que os slides dos pedaços vivos (critério de memória da P01).
 * - Validação com `ENGINE_ACCEPT` (`{ f5: 'accept', f6: 'accept' }` do formato): a guarda da F5 saiu AQUI, no mesmo
 *   lugar em que se passa a resolver; a da F6, quando o runtime passou a jogar a lógica (L02, marco 1a — FORMATO §5.9.9).
 * - Um slide sem campos da F5 resolve para O MESMO objeto cru (os jogos importados não pagam nada; o
 *   resolvedor nem guarda entrada para ele: `size` continua 0).
 *
 * `resolvingSlideSource(inner, project)`: o MESMO código para uma fonte em memória que devolve slides
 * CRUS (prévia do editor, testes) — os slides lidos ficam num mapa (a fonte em memória já é memória).
 */
import {
  ENGINE_ACCEPT,
  INHERITANCE_MAX_DEPTH,
  InheritanceError,
  assertValidSectionFile,
  createSlideResolver,
  inheritanceChain,
  sectionChunkIndex,
  validateSlide,
  type BuildManifest,
  type ChapterId,
  type Project,
  type ResolveContext,
  type ResolvedSlide,
  type Slide,
  type SlideId,
  type SlideResolver,
} from '@vnbobo/format';
import { RUNTIME_CONFIG } from '../core/config.ts';

/**
 * Fonte de slides (carrega PEDAÇOS de seção sob demanda — `BuildManifest.sections` /
 * `chunkSlides`). Na F5, `get` devolve o slide RESOLVIDO (herança, layout e fala aplicados) e
 * `prefetch` inclui as bases.
 */
export interface SlideSource {
  get(id: SlideId): Promise<Slide>;
  /** Garante em memória os pedaços que contêm estes slides (e as cadeias deles). */
  prefetch(ids: readonly SlideId[]): Promise<void>;
  /** Tabelas de dados (`project.tables`). */
  table(id: string): Promise<unknown>;
  /**
   * F5 (P01, aditivo): o slide resolvido COMPLETO — fala, falas da página (NVL/chat), cadeia, objetos
   * do layout. `resolved(id).slide` é o que `get(id)` devolve. Ausente (fonte antiga): o jogo usa `get`
   * e trata o slide como sem fala; um slide que ainda tenha campos da F5 é RECUSADO pelo jogo (nunca
   * mostra só os objetos próprios).
   */
  resolved?(id: SlideId): Promise<ResolvedSlide>;
  /** F5 (P01, aditivo): diagnóstico (memória/desempenho); sai em `Game.stats().source`. */
  stats?(): SlideSourceStats;
}

/** Diagnóstico de uma fonte que resolve (testes de memória e desempenho). */
export interface SlideSourceStats {
  /** Entradas no cache do resolvedor (`SlideResolver.size`). */
  resolverSize: number;
  /** Pedaços em memória (fetch) ou slides crus guardados (em memória). */
  chunks: number;
  /** Slides crus em memória agora (os dos pedaços vivos). */
  liveSlides: number;
  /** Tempo (ms) da última resolução (`resolver.resolve`, sem a busca dos pedaços). */
  lastResolveMs: number;
  /** Resoluções feitas (slides com campos da F5 ou sem). */
  resolves: number;
  /**
   * Tempos (ms) das últimas resoluções A FRIO (o cache do resolvedor cresceu: moldura calculada agora —
   * normalmente na pré-carga, fora da troca de slide); no máximo `COLD_SAMPLES`, a mais nova por último.
   */
  coldResolveMs: number[];
  /** Resoluções a frio desde o começo (as amostras acima são as últimas). */
  coldResolves: number;
  /**
   * As últimas resoluções (no máximo `COLD_SAMPLES`, a mais nova por último), cada uma com o slide, o tempo e se foi
   * a frio — separa o custo NA TROCA (a resolução pedida pela navegação, normalmente um acerto do cache porque a
   * pré-carga já resolveu) do custo A FRIO (o critério (d) da P01 mede os dois; `local/` tem os roteiros).
   */
  recentResolves: ResolveSample[];
}

/** Uma resolução (diagnóstico de `SlideSourceStats.recentResolves`). */
export interface ResolveSample {
  id: SlideId;
  /** `resolver.resolve` (ms), sem a busca dos pedaços. */
  ms: number;
  /** A moldura foi calculada agora (o cache do resolvedor cresceu). */
  cold: boolean;
}

/** Amostras de resolução guardadas para o diagnóstico. */
const COLD_SAMPLES = 256;

/** Fonte que resolve (o que `createFetchSlideSource` e `resolvingSlideSource` devolvem). */
export interface ResolvingSlideSource extends SlideSource {
  resolved(id: SlideId): Promise<ResolvedSlide>;
  stats(): SlideSourceStats;
}

/** Opções de `createFetchSlideSource` (aditivo, T10). */
export interface FetchSlideSourceOptions {
  /**
   * Manifesto do build: com ele, as seções vêm em PEDAÇOS (`sections`, `chunkSlides`) e as
   * tabelas de `tables`. Sem ele (pasta do projeto crua, prévia/editor), cada seção é o
   * `Section.file` inteiro e as tabelas `TableDef.file`.
   */
  manifest?: Pick<BuildManifest, 'sections' | 'chunkSlides' | 'tables'>;
  /** `fetch` injetável (testes). */
  fetch?: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** Validar os slides recebidos (padrão true): slide inválido = erro claro, nunca tela quebrada. */
  validate?: boolean;
  /** Pedaços mantidos em memória (LRU). Padrão 8. */
  maxChunks?: number;
  /**
   * Esperas (ms) entre as novas tentativas depois de falha de rede ou HTTP transitório (408/425/429/5xx);
   * `[]` = sem nova tentativa. Padrão `RUNTIME_CONFIG.fetchRetryDelaysMs` (aditivo, aceitação da F0).
   */
  retryDelaysMs?: readonly number[];
}

// ---------------------------------------------------------------------------
// Núcleo que resolve (o MESMO para a fonte por fetch e a em memória)
// ---------------------------------------------------------------------------

/** Onde os slides CRUS moram (pedaços do LRU ou um mapa). */
interface RawStore {
  /** Slide cru JÁ em memória (síncrono: é o `lookup` do resolvedor). */
  lookup(id: SlideId): Slide | undefined;
  /**
   * Traz `id` para a memória. Rejeita com o erro da REDE/validação; `null` = o slide não existe no
   * projeto (fora de toda seção) — para a base, vira `InheritanceError('missing')`.
   */
  load(id: SlideId): Promise<void>;
  /** Prende o armazenamento de `id` (o LRU não despeja) até a função devolvida ser chamada. */
  pin(id: SlideId): () => void;
}

interface ResolvingCore {
  resolver: SlideResolver;
  resolved(id: SlideId): Promise<ResolvedSlide>;
  /** Traz para a memória o slide e a cadeia dele (sem resolver). */
  ensureChain(id: SlideId): Promise<void>;
  /** Tempo da última resolução, quantas foram, as últimas a frio e as últimas de todas (diagnóstico). */
  readonly timing: Timing;
}

interface Timing {
  lastMs: number;
  count: number;
  cold: number[];
  coldCount: number;
  recent: ResolveSample[];
}

/** O diagnóstico de tempo de `stats()` (cópias: quem lê não mexe no anel). */
function timingStats(
  t: Timing,
): Pick<SlideSourceStats, 'lastResolveMs' | 'resolves' | 'coldResolveMs' | 'coldResolves' | 'recentResolves'> {
  return {
    lastResolveMs: t.lastMs,
    resolves: t.count,
    coldResolveMs: [...t.cold],
    coldResolves: t.coldCount,
    recentResolves: t.recent.map((s) => ({ ...s })),
  };
}

/** Relógio de alta resolução (navegador e Node). */
const clockMs = (): number => globalThis.performance?.now() ?? Date.now();

function createResolvingCore(ctx: ResolveContext, store: RawStore): ResolvingCore {
  const resolver = createSlideResolver((id) => store.lookup(id));

  /** Busca a cadeia em laço; devolve as funções que soltam os pedaços presos. */
  const fetchChain = async (id: SlideId, unpins: (() => void)[], pinned: Set<SlideId>): Promise<void> => {
    for (let round = 0; ; round++) {
      const chain = inheritanceChain(id, store.lookup);
      for (const sid of chain.ids)
        if (!pinned.has(sid)) {
          pinned.add(sid);
          unpins.push(store.pin(sid));
        }
      const missing = chain.missing;
      if (missing === undefined) return; // ciclo/profundidade: o resolvedor lança o `InheritanceError` certo
      if (round > INHERITANCE_MAX_DEPTH + 1) throw new InheritanceError('missing', missing, chain.ids);
      if (!pinned.has(missing)) {
        pinned.add(missing);
        unpins.push(store.pin(missing));
      }
      if (missing === id) {
        // o próprio slide: os erros de sempre (fora do projeto, rede, inválido, ausente no pedaço)
        await store.load(missing);
        continue;
      }
      try {
        await store.load(missing);
      } catch (e) {
        if (e instanceof MissingSlideError) throw new InheritanceError('missing', missing, chain.ids);
        throw e; // rede/validação: o erro de verdade (o aviso "sem internet" depende dele)
      }
      if (!store.lookup(missing)) throw new InheritanceError('missing', missing, chain.ids);
    }
  };

  const timing: Timing = { lastMs: 0, count: 0, cold: [], coldCount: 0, recent: [] };
  return {
    resolver,
    timing,
    async resolved(id) {
      const unpins: (() => void)[] = [];
      try {
        await fetchChain(id, unpins, new Set());
        const size = resolver.size;
        const t0 = clockMs();
        const r = resolver.resolve(ctx, id);
        const ms = clockMs() - t0;
        const cold = resolver.size > size;
        timing.lastMs = ms;
        timing.count++;
        if (cold) {
          timing.cold.push(ms);
          timing.coldCount++;
          if (timing.cold.length > COLD_SAMPLES) timing.cold.shift();
        }
        timing.recent.push({ id, ms, cold });
        if (timing.recent.length > COLD_SAMPLES) timing.recent.shift();
        return r;
      } finally {
        for (const u of unpins) u();
      }
    },
    async ensureChain(id) {
      const unpins: (() => void)[] = [];
      try {
        await fetchChain(id, unpins, new Set());
      } finally {
        for (const u of unpins) u();
      }
    },
  };
}

/** O slide não existe no projeto (ou não está no pedaço que devia tê-lo). */
class MissingSlideError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingSlideError';
  }
}

// ---------------------------------------------------------------------------
// Fonte por fetch
// ---------------------------------------------------------------------------

/** HTTP que vale tentar de novo (o resto — 404, 403… — é definitivo). */
function retryableStatus(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface SlideLocationInfo {
  chapter: ChapterId;
  section: string;
  file: string;
  slides: readonly SlideId[];
}

/**
 * Fonte de slides por `fetch` relativo a `baseUrl` (pasta `game/` publicada ou servidor de prévia).
 *
 * Pedaço publicado: aceita um `SectionFile` com SÓ os slides do pedaço (forma preferida) ou uma lista
 * de slides. Os pedaços ficam num LRU de `maxChunks` (seções do SUB têm ~16 KB por slide; o pedaço em
 * uso — e os da cadeia que está sendo resolvida — nunca saem). Falha de rede ou HTTP transitório tenta
 * de novo (`retryDelaysMs`); o pedido que falhou de vez sai do cache (a próxima vez busca de novo).
 * Devolve o slide RESOLVIDO (regras no topo deste arquivo).
 */
export function createFetchSlideSource(
  baseUrl: string,
  project: Project,
  opts: FetchSlideSourceOptions = {},
): ResolvingSlideSource {
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  // `no-cache` = revalida com o servidor (304 barato): os pedaços não têm hash no nome, e um pedaço
  // velho do cache HTTP (GitHub Pages: max-age=600) com um `project.json` novo daria "slide ausente".
  // Os pedaços já lidos ficam no LRU em memória, então cada um é pedido uma vez por sessão.
  const doFetch = opts.fetch ?? ((url: string) => fetch(url, { cache: 'no-cache' }));
  const validate = opts.validate ?? true;
  const maxChunks = Math.max(2, opts.maxChunks ?? 8);
  const where = new Map<SlideId, SlideLocationInfo>();
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const info: SlideLocationInfo = { chapter: ch.id, section: sec.id, file: sec.file, slides: sec.slides };
      for (const id of sec.slides) where.set(id, info);
    }
  /** Pedaços (promessas) na ordem do LRU: o mais antigo primeiro. */
  const chunks = new Map<string, Promise<Map<SlideId, Slide>>>();
  /** Pedaços JÁ lidos (o `lookup` síncrono do resolvedor). */
  const loaded = new Map<string, Map<SlideId, Slide>>();
  /** Pedaços presos pelas cadeias em resolução (contagem). */
  const pins = new Map<string, number>();
  const urls = new Map<SlideId, string | null>();
  const tables = new Map<string, Promise<unknown>>();
  const retryDelays = opts.retryDelaysMs ?? RUNTIME_CONFIG.fetchRetryDelaysMs;
  let core: ResolvingCore | null = null;

  /**
   * Rede de celular falha de vez em quando (requisição abortada, corpo cortado no meio): tenta de novo
   * `retryDelays.length` vezes antes de desistir. HTTP definitivo (404…) falha na hora.
   */
  const getJson = async (url: string): Promise<unknown> => {
    for (let attempt = 0; ; attempt++) {
      const last = attempt >= retryDelays.length;
      let status = 0;
      try {
        const r = await doFetch(url);
        status = r.status;
        if (r.ok) return await r.json();
      } catch (e) {
        // rede (offline, abortada, corpo incompleto): tenta de novo
        if (last) throw e instanceof Error ? e : new Error(String(e));
        await sleep(retryDelays[attempt] ?? 0);
        continue;
      }
      if (last || !retryableStatus(status)) throw new Error(`HTTP ${status} ao carregar ${url}`);
      await sleep(retryDelays[attempt] ?? 0);
    }
  };

  /** URL do pedaço de um slide (`null` = fora do projeto); em cache (o `indexOf` da seção é O(n)). */
  const urlOf = (id: SlideId): string | null => {
    const known = urls.get(id);
    if (known !== undefined) return known;
    const loc = where.get(id);
    let url: string | null = null;
    if (loc) {
      url = base + loc.file;
      const m = opts.manifest;
      if (m) {
        const files = m.sections[`${loc.chapter}/${loc.section}`];
        if (files && files.length) {
          // semântica do formato (`sectionChunkIndex`), não reescrita aqui
          const k = sectionChunkIndex(loc, id, m.chunkSlides);
          const f = files[Math.min(Math.max(0, k), files.length - 1)];
          if (f) url = base + f;
        }
      }
    }
    urls.set(id, url);
    return url;
  };

  const chunkUrl = (id: SlideId): string => {
    const url = urlOf(id);
    if (url === null) throw new MissingSlideError(`slide fora do projeto: ${id}`);
    return url;
  };

  const parseChunk = (json: unknown, url: string): Map<SlideId, Slide> => {
    let list: unknown[];
    let validated = false;
    if (Array.isArray(json)) list = json;
    else if (json && typeof json === 'object' && Array.isArray((json as { slides?: unknown }).slides)) {
      if (validate && 'format' in json) {
        // F5 (P01): este programa RESOLVE — a guarda dos campos da F5 sai aqui; F6 (L02): e joga a lógica
        list = assertValidSectionFile(json, ENGINE_ACCEPT).slides;
        validated = true;
      } else list = (json as { slides: unknown[] }).slides;
    } else throw new Error(`pedaço de seção inválido: ${url}`);
    const out = new Map<SlideId, Slide>();
    for (const raw of list) {
      let slide: Slide;
      if (validate && !validated) {
        const r = validateSlide(raw, ENGINE_ACCEPT);
        if (!r.ok) throw new Error(`slide inválido em ${url}: ${r.errors[0]?.message ?? '?'}`);
        slide = r.value;
      } else slide = raw as Slide;
      out.set(slide.id, slide);
    }
    return out;
  };

  /** Despeja os pedaços mais antigos que não estão presos (o resolvedor esquece os slides deles). */
  const evict = (): void => {
    if (chunks.size <= maxChunks) return;
    for (const url of [...chunks.keys()]) {
      if (chunks.size <= maxChunks) break;
      if (pins.has(url)) continue;
      chunks.delete(url);
      const m = loaded.get(url);
      loaded.delete(url);
      if (m) core?.resolver.forget(m.keys());
    }
  };

  const loadChunk = (url: string): Promise<Map<SlideId, Slide>> => {
    let p = chunks.get(url);
    if (p) {
      // LRU: usado agora vai para o fim
      chunks.delete(url);
      chunks.set(url, p);
      return p;
    }
    const mine: Promise<Map<SlideId, Slide>> = getJson(url).then((j) => {
      const m = parseChunk(j, url);
      // despejado enquanto chegava: não volta para a memória (quem pediu recebe o mapa mesmo assim)
      if (chunks.get(url) === mine) loaded.set(url, m);
      return m;
    });
    p = mine;
    chunks.set(url, p);
    p.catch(() => {
      if (chunks.get(url) === mine) chunks.delete(url);
    });
    evict();
    return p;
  };

  const store: RawStore = {
    lookup(id) {
      const url = urlOf(id);
      return url === null ? undefined : loaded.get(url)?.get(id);
    },
    async load(id) {
      const url = chunkUrl(id);
      const map = await loadChunk(url);
      if (!map.has(id)) throw new MissingSlideError(`slide ${id} ausente em ${url}`);
      // o pedaço chegou depois de ser despejado (só sem pino): volta a valer enquanto for usado
      if (!loaded.has(url) && chunks.get(url) === undefined) {
        chunks.set(url, Promise.resolve(map));
        loaded.set(url, map);
        evict();
      }
    },
    pin(id) {
      const url = urlOf(id);
      if (url === null) return () => undefined;
      pins.set(url, (pins.get(url) ?? 0) + 1);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        const n = (pins.get(url) ?? 1) - 1;
        if (n > 0) pins.set(url, n);
        else {
          pins.delete(url);
          evict();
        }
      };
    },
  };
  core = createResolvingCore(project, store);
  const c = core;

  return {
    async get(id) {
      return (await c.resolved(id)).slide;
    },
    resolved(id) {
      return c.resolved(id);
    },
    async prefetch(ids) {
      await Promise.all(
        ids.map(async (id) => {
          if (urlOf(id) === null) return; // fora do projeto: ignora
          try {
            await c.ensureChain(id);
          } catch {
            // a navegação avisa quando for o caso
          }
        }),
      );
    },
    table(id) {
      let p = tables.get(id);
      if (!p) {
        const file = opts.manifest?.tables[id] ?? project.tables.find((t) => t.id === id)?.file;
        p = file ? getJson(base + file) : Promise.reject(new Error(`tabela inexistente: ${id}`));
        tables.set(id, p);
        p.catch(() => tables.delete(id));
      }
      return p;
    },
    stats() {
      let live = 0;
      for (const m of loaded.values()) live += m.size;
      return { resolverSize: c.resolver.size, chunks: chunks.size, liveSlides: live, ...timingStats(c.timing) };
    },
  };
}

// ---------------------------------------------------------------------------
// Invólucro para fontes em memória
// ---------------------------------------------------------------------------

/**
 * Faz uma fonte que devolve slides CRUS (em memória: a prévia do editor, testes) devolver o RESOLVIDO,
 * pelo MESMO código da fonte por fetch (cadeia buscada em laço, um resolvedor por fonte). Os slides
 * crus lidos de `inner` ficam num mapa enquanto a fonte viver (a fonte em memória já é memória); o
 * documento é tratado como IMUTÁVEL (a prévia do editor é um instantâneo — mudou o documento, crie outra
 * fonte). `prefetch` e `table` passam para `inner` (o `prefetch` também traz as cadeias).
 */
export function resolvingSlideSource(inner: SlideSource, project: ResolveContext): ResolvingSlideSource {
  const raws = new Map<SlideId, Slide>();
  const pending = new Map<SlideId, Promise<void>>();
  const store: RawStore = {
    lookup: (id) => raws.get(id),
    load(id) {
      let p = pending.get(id);
      if (!p) {
        // fonte em memória não tem rede: o que ela não entrega não existe (base → `InheritanceError`)
        p = inner.get(id).then(
          (s) => {
            raws.set(id, s);
          },
          (e: unknown) => {
            throw new MissingSlideError(e instanceof Error ? e.message : String(e));
          },
        );
        pending.set(id, p);
        p.catch(() => {
          if (pending.get(id) === p) pending.delete(id);
        });
      }
      return p;
    },
    pin: () => () => undefined,
  };
  const core = createResolvingCore(project, store);
  return {
    async get(id) {
      return (await core.resolved(id)).slide;
    },
    resolved: (id) => core.resolved(id),
    async prefetch(ids) {
      await inner.prefetch(ids).catch(() => undefined);
      await Promise.all(ids.map((id) => core.ensureChain(id).catch(() => undefined)));
    },
    table: (id) => inner.table(id),
    stats: () => ({
      resolverSize: core.resolver.size,
      chunks: raws.size,
      liveSlides: raws.size,
      ...timingStats(core.timing),
    }),
  };
}
