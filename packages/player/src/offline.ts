/**
 * "Baixar capítulo para jogar sem internet" (PWA offline por capítulo; G7 — PLANO_F2, DECISOES #1).
 *
 * Como funciona: o service worker do player (`vite.config.ts`) responde `game/media/**` e as fontes
 * `.woff2` do cache `novelo-game-media` (CacheFirst, com pedidos `Range` atendidos a partir do
 * arquivo inteiro) e os `game/*.json`/`fonts.css` do cache `novelo-game-data` (NetworkFirst: offline,
 * o cache). Baixar um capítulo = pôr NESSES caches, pela Cache API, tudo o que ele usa:
 * `project.json`, `build.json`, as tabelas, `fonts.css` + as fontes, os PEDAÇOS das seções do
 * capítulo (e do launcher do jogo, aonde o fim do capítulo volta), as imagens (variantes do build,
 * inclusive as das tabelas — cartas), a mídia dos slides e as FAIXAS DE MÚSICA tocadas nele. A lista
 * sai dos próprios pedaços (lidos na hora; o build não precisa mudar). Um registro por capítulo
 * (cache `novelo-offline`) guarda os arquivos e o `builtAt` do build: um build novo marca o
 * capítulo como "desatualizado" (baixar de novo traz só o que mudou — o resto já está no cache).
 * "Remover" apaga só o que nenhum outro capítulo baixado usa.
 *
 * F6 (L04-B): entram também os SCRIPTS do projeto que o capítulo usa (`game/scripts/<id>.js` do `BuildManifest`, no
 * MESMO endereço que o carregador importa — `scripts.ts#scriptUrl` —, no cache `novelo-game-data`: nome fixo,
 * conteúdo muda a cada build), as imagens que podem aparecer por expressão (`collectDynamicAssetIds`: "Trocar imagem
 * conforme…" e `setImage {assetExpr}`, inclusive nas Regras do Capítulo) e o pedaço do HUD do capítulo quando ele mora
 * noutra seção já não lida.
 *
 * Tudo injetável (Cache API e `fetch`): testado em happy-dom com um cache em memória.
 */
import {
  INHERITANCE_MAX_DEPTH,
  collectAssetIds,
  collectDynamicAssetIds,
  collectImageRefs,
  collectLayoutAssetIds,
  createSlideResolver,
  forEachAction,
  forEachProjectReference,
  forEachReference,
  hasF5Fields,
  inheritanceChain,
  playAssetIds,
  sectionChunkIndex,
  type AssetId,
  type BuildManifest,
  type ChapterId,
  type LayoutDef,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import type { AssetResolver } from '@vnbobo/render';
import { builtFetchUrl, builtImageOf } from './assets.ts';
import { chapterModuleIds, layoutModuleIds, scriptDeclsOf, scriptUrl, slideModuleIds } from './scripts.ts';

/** Nomes de cache do service worker (`vite.config.ts` — conferido por teste). */
export const MEDIA_CACHE = 'novelo-game-media';
export const DATA_CACHE = 'novelo-game-data';
export const OFFLINE_CACHE = 'novelo-offline';
/** W17 (J02): as cópias do par `project.json` + `build.json` de cada build baixado (só a página usa; o SW não). */
export const PIN_CACHE = 'novelo-offline-pins';

/** Tamanhos já perguntados por HEAD nesta visita (as fontes são as mesmas em todos os capítulos; W7). */
const headSizes = new Map<string, number>();

/** Downloads em paralelo. */
const CONCURRENCY = 4;

export interface CacheLike {
  match(url: string): Promise<Response | undefined>;
  put(url: string, res: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
}
export interface CacheStorageLike {
  open(name: string): Promise<CacheLike>;
}
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface OfflineEnv {
  caches: CacheStorageLike;
  fetch: FetchLike;
}

/** Um arquivo a baixar (URL absoluta) e o cache dele. */
export interface PlannedFile {
  url: string;
  cache: typeof MEDIA_CACHE | typeof DATA_CACHE;
  /** Tamanho conhecido pelo manifesto (0 = só depois de baixar). */
  bytes: number;
  /**
   * Depois da F8 (PE53, aditivo): de que parte do plano o arquivo é — `'chapter'` (o capítulo e os comuns: o par, as
   * tabelas, as fontes, os scripts) ou `'return'` (só o "retorno mínimo" dos lançadores). Ausente = do capítulo.
   */
  part?: 'chapter' | 'return';
}

export interface ChapterPlan {
  chapter: ChapterId;
  /**
   * Capítulos que entram (o pedido + os launchers do jogo). Depois da F8 (PE53): dos launchers entra só o "retorno
   * mínimo" — as seções do `start` deles, do `project.start`/`titleSlide` e as com slide cuja ação leva ao capítulo.
   */
  chapters: ChapterId[];
  files: PlannedFile[];
  /** Bytes estimados (soma do manifesto + pedaços já lidos). */
  bytes: number;
  /** Quantos pedaços de seção (JSON) entraram. */
  chunks: number;
  /** F6 (L04-B): IDs dos módulos de SCRIPT que o capítulo usa e que o build publicou (os arquivos estão em `files`). */
  scripts: string[];
  /** Depois da F8 (PE53, aditivo): bytes da parte do capítulo (`PlannedFile.part` ausente ou `'chapter'`). */
  chapterBytes?: number;
  /** Depois da F8 (PE53, aditivo): bytes do "retorno mínimo" dos lançadores (`part: 'return'`). */
  returnBytes?: number;
  /** Depois da F8 (PE53, aditivo): as seções (`"<cap>/<seção>"`) dos launchers que entraram (o retorno mínimo). */
  returnSections?: string[];
  /**
   * Depois da F8 (PE53, correção final, aditivo): os pedaços (arquivos com hash) das seções de launcher que o plano LEU
   * para inspecionar e deixou de fora (nenhum slide leva ao capítulo). A adoção (`adoptUnchangedDownloads`) não relê
   * esses — o mesmo nome com hash = o mesmo conteúdo = continua sem levar ao capítulo.
   */
  skippedChunks?: string[];
}

export interface OfflineRecord {
  format: 'novelo-offline/1';
  projectId: string;
  chapter: ChapterId;
  builtAt: string;
  urls: string[];
  bytes: number;
  savedAt: string;
  /** Depois da F8 (PE53, correção final, aditivo): `ChapterPlan.returnSections` do download. Ausente = registro anterior. */
  returnSections?: string[];
  /** Depois da F8 (PE53, correção final, aditivo): `ChapterPlan.skippedChunks` do download. */
  skippedChunks?: string[];
}

export type ChapterOfflineState = { state: 'none' } | { state: 'stale' | 'done'; bytes: number; files: number };

export interface DownloadProgress {
  done: number;
  total: number;
  bytes: number;
  /**
   * W17 (J08): a porcentagem por BYTES — o tamanho planejado (`PlannedFile.bytes`; o medido quando o plano não sabia)
   * dos arquivos já prontos × o do plano inteiro. Contar ARQUIVOS dizia "96 % · 4,1 MB" de 25,4 MB: as músicas, grandes,
   * ficam para o fim.
   */
  plannedDone: number;
  plannedTotal: number;
}

/** W17 (J08): a porcentagem de um progresso (por bytes; sem tamanhos conhecidos, por arquivos), 0–100. */
export function progressPercent(p: DownloadProgress): number {
  const frac = p.plannedTotal > 0 ? p.plannedDone / p.plannedTotal : p.done / Math.max(1, p.total);
  const pct = Math.floor(100 * Math.min(1, Math.max(0, frac)));
  // 100 % só com tudo pronto
  return p.done < p.total ? Math.min(99, pct) : pct;
}

export interface OfflineContext {
  project: Project;
  manifest: BuildManifest;
  /** URL absoluta da pasta `game/` (com barra final). */
  gameBase: string;
  resolver: AssetResolver;
  env: OfflineEnv;
}

/** Chave do registro de um capítulo (fora de `game/`: o service worker nunca a vê como dado do jogo). */
export function recordKey(ctx: Pick<OfflineContext, 'gameBase' | 'project'>, chapter: ChapterId): string {
  return new URL(
    `../__novelo-offline/${encodeURIComponent(ctx.project.id)}/${encodeURIComponent(chapter)}.json`,
    ctx.gameBase,
  ).href;
}

/** Script do projeto publicado (`game/scripts/<id>.js`, nome fixo — F6). */
const SCRIPT_URL_RE = /\/game\/scripts\/[^/?#]+\.js(\?|#|$)/;

/**
 * Pedaço de seção com o hash do conteúdo no nome (`game/chapters/<cap>/<seção>.<n>.<hash8>.json` — o `vnbobo build`
 * publica assim, `cli/src/config.ts`): conteúdo IMUTÁVEL, o mesmo nome é o mesmo arquivo (W17, J03 — `netcache.ts`).
 */
export const HASHED_CHUNK_RE = /\/game\/chapters\/.+\.\d+\.[0-9a-f]{8}\.json$/;

function cacheFor(url: string): PlannedFile['cache'] {
  return /\.(json|css)(\?|$)/.test(url) || SCRIPT_URL_RE.test(url) ? DATA_CACHE : MEDIA_CACHE;
}

function pathOf(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return url.replace(/[?#].*$/, '');
  }
}

/**
 * W18 (REG-01): o arquivo do plano que o cache já tendo NÃO precisa vir de novo — a mídia/as imagens/as fontes (cache de
 * mídia: nome com o hash do conteúdo, ou fonte livre da engine) e os pedaços com hash. Os de nome FIXO do cache de dados
 * (`project.json`, `build.json`, tabelas, `fonts.css`, scripts) mudam a cada build e vêm sempre da rede.
 */
export function reusableFromCache(f: Pick<PlannedFile, 'url' | 'cache'>): boolean {
  return f.cache === MEDIA_CACHE || HASHED_CHUNK_RE.test(pathOf(f.url));
}

/** Faixas de música (`bgm` do slide e ação `music`) → assets. */
function trackAssets(project: Project, slide: Slide): string[] {
  const ids = new Set<string>();
  if (slide.bgm?.track) ids.add(slide.bgm.track);
  forEachAction(slide, (a) => {
    if (a.do === 'music' && a.track) ids.add(a.track);
  });
  const out: string[] = [];
  for (const id of ids) {
    const t = project.tracks.find((x) => x.id === id);
    if (t) out.push(t.asset);
  }
  return out;
}

/** Assets de imagem citados nas TABELAS (ex. a imagem de cada carta): strings que são AssetId de imagem. */
function tableImageAssets(project: Project, value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    if (project.assets[value]?.kind === 'image') out.add(value);
    return;
  }
  if (Array.isArray(value)) for (const v of value) tableImageAssets(project, v, out);
  else if (value && typeof value === 'object') for (const v of Object.values(value)) tableImageAssets(project, v, out);
}

/**
 * Pedaço publicado de cada slide do projeto (`game/chapters/<cap>/<seção>.<n>.json` — a mesma conta da fonte do
 * runtime, `sectionChunkIndex`): onde buscar a BASE de um slide vinculado que mora noutra seção/capítulo (F5).
 */
export function slideChunkFiles(project: Project, manifest: BuildManifest): Map<SlideId, string> {
  const out = new Map<SlideId, string>();
  for (const ch of project.chapters)
    for (const sec of ch.sections) {
      const files = manifest.sections[`${ch.id}/${sec.id}`];
      if (!files?.length) continue;
      for (const id of sec.slides) {
        const k = sectionChunkIndex(sec, id, manifest.chunkSlides);
        const f = files[Math.min(Math.max(0, k), files.length - 1)];
        if (f) out.set(id, f);
      }
    }
  return out;
}

/**
 * Lista do que um capítulo precisa para ser jogado sem internet. Lê (e devolve no plano) os pedaços
 * das seções; `getJson` = leitura de JSON relativa a `game/`.
 *
 * F5 (P02): o plano é feito sobre a FAMÍLIA RESOLVIDA — os pedaços publicados têm os slides CRUS (o player resolve),
 * então o capítulo baixado leva também: os pedaços das BASES que moram noutra seção/capítulo (`inheritanceChain`, em
 * laço: a base da base), as imagens que só existem no RESOLVIDO (objetos herdados, sobrescritas de imagem, retrato da
 * vaga, objetos do layout — `collectImageRefs` do resolvido), os assets dos layouts usados (`collectLayoutAssetIds`) e
 * os retratos/sprites das falas. Slide sem campo da F5 = o mesmo plano de antes.
 *
 * Depois da F8 (PE53): (1) a conta de imagens de cada slide é a do formato, `playAssetIds(resolvido)` — a MESMA do
 * planejador dos pacotes (`deploy/src/media-packs.ts`): `shown` (o resolvido + o retrato de cada fala) ∪ `dynamic`; as
 * variantes pelo `collectImageRefs` do resolvido. (2) Dos launchers entra só o RETORNO MÍNIMO: as seções fixas
 * (`fixedReturnSections`) e as que têm slide cuja ação leva ao capítulo (`leadsToChapter` — lidas para inspecionar e só
 * então postas no plano). Extras/galeria/créditos ficam fora (sem rede, abri-los dá o aviso do PE44). Cada arquivo diz
 * a parte (`PlannedFile.part`) e o plano soma `chapterBytes`/`returnBytes`.
 */
export async function planChapter(
  ctx: OfflineContext,
  chapter: ChapterId,
  getJson: (file: string) => Promise<unknown>,
  /**
   * Bytes NO FIO de um JSON já lido (aditivo, W7: o `content-length` da resposta, comprimida pelo servidor); sem ele
   * conta o texto inteiro — os pedaços chegam com gzip (~4–6 % do texto, medido) e a estimativa do Salve dava
   * 10,3 MB para 7,5 MB baixados.
   */
  wireBytes?: (file: string) => number | undefined,
  /**
   * W18 (correção final, aditivo): `probeSizes: false` = sem o `HEAD` dos arquivos de tamanho desconhecido (as fontes,
   * os scripts) — a adoção (`adoptUnchangedDownloads`) não mostra tamanho a ninguém: na 1ª visita com internet lenta
   * depois de uma republicação ela fazia um `HEAD` por fonte (128 no SUB) antes de a linha de Capítulos sair do "…".
   */
  opts: {
    probeSizes?: boolean;
    /**
     * PE53 (correção final, aditivo): pedaços de launcher já inspecionados num download anterior e que NÃO levam ao
     * capítulo (`OfflineRecord.skippedChunks`) — a seção cujos pedaços estão TODOS aqui fica de fora sem ler nada.
     */
    knownSkipped?: ReadonlySet<string>;
  } = {},
): Promise<ChapterPlan> {
  const { project, manifest, gameBase } = ctx;
  const files = new Map<string, PlannedFile>();
  const byFile = new Map<string, number>();
  for (const f of [...Object.values(manifest.images), ...Object.values(manifest.media)]) byFile.set(f.file, f.bytes);
  // Depois da F8 (PE43): com pacotes de mídia o resolvedor devolve `blob:` — o plano baixa os PACOTES (uma vez cada,
  // com o tamanho do pacote), pela URL de rede do manifesto (`builtFileFetchPath`)
  const packed = !!manifest.packs && Object.keys(manifest.packs).length > 0;
  for (const [file, info] of Object.entries(manifest.packs ?? {})) byFile.set(file, info.bytes);
  const resolver: Pick<AssetResolver, 'imageUrl' | 'mediaUrl'> = packed
    ? {
        imageUrl: (ref) => {
          const b = builtImageOf(manifest, ref);
          return b ? builtFetchUrl(gameBase, b) : `${gameBase}media/${ref.asset}`;
        },
        mediaUrl: (asset) => {
          const b = manifest.media[asset];
          return b ? builtFetchUrl(gameBase, b) : `${gameBase}media/${asset}`;
        },
      }
    : ctx.resolver;
  /** PE53: a parte do plano do que entra agora (o capítulo e os comuns primeiro; o retorno dos lançadores depois). */
  let part: NonNullable<PlannedFile['part']> = 'chapter';
  const add = (url: string, bytes?: number): void => {
    if (files.has(url)) return;
    const rel = url.startsWith(gameBase) ? url.slice(gameBase.length) : url;
    files.set(url, { url, cache: cacheFor(url), bytes: bytes ?? byFile.get(rel) ?? 0, part });
  };
  const rel = (file: string): string => new URL(file, gameBase).href;
  /** Arquivo de imagem/mídia do build (o que o manifesto não tem daria 404 também online: fica de fora). */
  const addBuilt = (url: string): void => {
    const r = url.startsWith(gameBase) ? url.slice(gameBase.length) : url;
    if (byFile.has(r)) add(url);
  };
  add(rel('project.json'), wireBytes?.('project.json'));
  add(rel('build.json'), wireBytes?.('build.json'));
  // fontes: o CSS e cada arquivo citado nele (relativo ao CSS)
  if (manifest.fontsCss) {
    const cssUrl = rel(manifest.fontsCss);
    add(cssUrl);
    try {
      const css = await ctx.env.fetch(cssUrl).then((r) => (r.ok ? r.text() : ''));
      for (const m of css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)) add(new URL(m[1] as string, cssUrl).href);
    } catch {
      // sem fontes: o jogo usa as do sistema
    }
  }
  // tabelas (+ imagens citadas nelas)
  const tableImages = new Set<string>();
  for (const file of Object.values(manifest.tables)) {
    try {
      tableImageAssets(project, await getJson(file), tableImages);
      add(rel(file), wireBytes?.(file));
    } catch {
      // a tabela que falhar fica de fora da lista de imagens (o download dela também vai acusar)
      add(rel(file));
    }
  }
  for (const a of tableImages) addBuilt(resolver.imageUrl({ asset: a }));
  // capítulo pedido + launchers (o fim do capítulo volta para o launcher). Depois da F8 (PE53): do launcher, só o
  // "retorno mínimo" (`fixedReturnSections` + as seções com slide cuja ação leva ao capítulo — `leadsToChapter`)
  const launchers = project.chapters.filter((c) => c.kind === 'launcher' && c.id !== chapter);
  const chapters = [chapter, ...launchers.map((c) => c.id)];
  const target = project.chapters.find((c) => c.id === chapter);
  const targetSlides = new Set<SlideId>(target?.sections.flatMap((s) => s.slides) ?? []);
  let chunks = 0;
  let chunkBytes = 0;
  /** Slides CRUS lidos (os do capítulo e os das bases de fora) e os pedaços já no plano. */
  const raw = new Map<SlideId, Slide>();
  const loaded = new Set<string>();
  const slidesOf = (json: unknown): Slide[] =>
    Array.isArray(json) ? (json as Slide[]) : [...((json as SectionFile).slides ?? [])];
  /** Põe o pedaço no plano (`json` = já lido na inspeção do retorno; senão lê agora). */
  const loadChunk = async (file: string, json?: unknown): Promise<Slide[]> => {
    loaded.add(file);
    const j = json === undefined ? await getJson(file) : json;
    const size = wireBytes?.(file) ?? JSON.stringify(j).length;
    chunkBytes += size;
    add(rel(file), size);
    chunks++;
    const slides = slidesOf(j);
    for (const s of slides) raw.set(s.id, s);
    return slides;
  };
  /** PE53: a parte de cada slide jogado (o do capítulo vence: entra primeiro). */
  const partOf = new Map<SlideId, NonNullable<PlannedFile['part']>>();
  const played: Slide[] = [];
  const take = (slides: readonly Slide[]): void => {
    for (const s of slides) {
      if (!partOf.has(s.id)) partOf.set(s.id, part);
      played.push(s);
    }
  };
  for (const sec of target?.sections ?? [])
    for (const file of manifest.sections[`${chapter}/${sec.id}`] ?? []) take(await loadChunk(file));
  part = 'return';
  const fixed = fixedReturnSections(project, chapter);
  // e as seções dos launchers aonde um slide DO CAPÍTULO leva (ex.: o último slide vai aos créditos do menu)
  const referenced = new Set<string>();
  for (const s of played)
    forEachReference(s, (r) => {
      if (r.kind === 'slide' && !r.definition && !targetSlides.has(r.id as SlideId)) referenced.add(r.id);
    });
  for (const key of launcherSectionsOf(project, chapter, referenced)) fixed.add(key);
  const returnSections: string[] = [];
  const skippedChunks: string[] = [];
  for (const ch of launchers)
    for (const sec of ch.sections) {
      const key = `${ch.id}/${sec.id}`;
      const secFiles = manifest.sections[key] ?? [];
      if (!secFiles.length) continue;
      let pre: unknown[] | undefined;
      if (!fixed.has(key)) {
        // inspeciona (lê sem pôr no plano): só entra a seção com slide cuja ação leva ao capítulo. Correção final: a
        // falha de leitura NÃO é engolida (rede que cai no plano online = o download acusa, em vez de sair "done" sem
        // a seção do retorno; na adoção = o capítulo fica como estava). Os pedaços já vistos sem levar ao capítulo
        // (`opts.knownSkipped`, mesmo nome com hash = mesmo conteúdo) não são relidos
        if (opts.knownSkipped && secFiles.every((f) => opts.knownSkipped?.has(f))) {
          skippedChunks.push(...secFiles);
          continue;
        }
        pre = [];
        let leads = false;
        for (const file of secFiles) {
          const json = await getJson(file);
          pre.push(json);
          if (!leads) leads = slidesOf(json).some((s) => leadsToChapter(s, chapter));
        }
        if (!leads) {
          skippedChunks.push(...secFiles);
          continue;
        }
      }
      returnSections.push(key);
      for (const [i, file] of secFiles.entries()) take(await loadChunk(file, pre?.[i]));
    }
  // F6: o slide do HUD do capítulo que mora fora das seções já lidas (o runtime monta por cima de todo slide dele)
  const included = [...(target ? [target] : []), ...launchers];
  const huds = included
    .map((c) => ({ id: c.hud?.slide, part: c === target ? ('chapter' as const) : ('return' as const) }))
    .filter((h): h is { id: SlideId; part: 'chapter' | 'return' } => h.id !== undefined && !raw.has(h.id));
  if (huds.length) {
    const fileOf = slideChunkFiles(project, manifest);
    for (const h of huds) {
      const file = fileOf.get(h.id);
      part = h.part;
      if (file && !loaded.has(file)) take((await loadChunk(file)).filter((s) => s.id === h.id));
    }
  }
  // F5: as bases de fora dos pedaços já lidos (outra seção/capítulo), em laço — sem elas o slide não resolve offline
  const linked = played.filter((s) => hasF5Fields(s));
  if (linked.length) {
    const fileOf = slideChunkFiles(project, manifest);
    const lookup = (id: SlideId): Slide | undefined => raw.get(id);
    for (const s of linked) {
      part = partOf.get(s.id) ?? 'return';
      for (let hop = 0; hop <= INHERITANCE_MAX_DEPTH + 1; hop++) {
        const missing = inheritanceChain(s.id, lookup).missing;
        const file = missing !== undefined ? fileOf.get(missing) : undefined;
        if (!file || loaded.has(file)) break;
        await loadChunk(file);
      }
    }
  }
  const addAsset = (id: AssetId): void => {
    const kind = project.assets[id]?.kind;
    if (kind === 'image') addBuilt(resolver.imageUrl({ asset: id }));
    else if (kind === 'audio' || kind === 'video') addBuilt(resolver.mediaUrl(id));
  };
  // PE53: TODO slide é resolvido (como o planejador dos pacotes): a conta de imagens é a do formato (`playAssetIds`)
  const slideResolver = createSlideResolver((id) => raw.get(id));
  // Depois da F8 (PE29): as dimensões/foco das imagens (encaixe da vaga `portrait`) — o mesmo resolvido do jogo
  const ctxResolve = {
    stage: project.stage,
    characters: project.characters ?? [],
    layouts: project.layouts,
    assets: project.assets,
  };
  const layoutsUsed = new Map<LayoutDef, NonNullable<PlannedFile['part']>>();
  /** F6: módulos citados (minigame do slide, "Executar macro", Regras do Capítulo) — os de SCRIPT vão para o plano. */
  const modules = new Set<string>();
  for (const c of included) for (const m of chapterModuleIds(c)) modules.add(m);
  for (const rawSlide of played) {
    part = partOf.get(rawSlide.id) ?? 'return';
    let slide = rawSlide;
    let ids: { shown: Set<AssetId>; dynamic: Set<AssetId> };
    try {
      const r = slideResolver.resolve(ctxResolve, rawSlide.id);
      slide = r.slide;
      if (r.layout && !layoutsUsed.has(r.layout)) layoutsUsed.set(r.layout, part);
      // a conta única (PE53): o resolvido + o retrato de cada fala (a pose de `line.expression` mesmo sem vaga)
      ids = playAssetIds(r, project);
    } catch {
      // cadeia que não fecha (base que não existe): o player também não monta este slide — fica o cru
      ids = { shown: collectAssetIds(rawSlide), dynamic: collectDynamicAssetIds(rawSlide, project) };
    }
    // as VARIANTES (cor/recorte) das imagens do slide: o arquivo de cada uma
    for (const ref of collectImageRefs(slide)) addBuilt(resolver.imageUrl(ref));
    for (const id of ids.shown) addAsset(id);
    // F6: imagens que podem aparecer por expressão ("Trocar imagem conforme…", `setImage {assetExpr}` do slide ou das
    // Regras do Capítulo) — sem elas o Inventário mostraria a imagem base sem rede
    for (const id of ids.dynamic) addAsset(id);
    for (const a of trackAssets(project, slide)) addBuilt(resolver.mediaUrl(a));
    for (const m of slideModuleIds(slide)) modules.add(m);
  }
  for (const [layout, p] of layoutsUsed) {
    part = p;
    for (const id of collectLayoutAssetIds(layout)) addAsset(id);
    for (const m of layoutModuleIds(layout)) modules.add(m);
  }
  part = 'chapter';
  // F6 (L04-B): os scripts do projeto que o capítulo usa, no MESMO endereço que o carregador importa
  const scripts: string[] = [];
  for (const d of scriptDeclsOf(project, modules)) {
    const url = scriptUrl(manifest, gameBase, d.id);
    if (!url) continue; // não publicado (ex.: script com import pelo empacotador sem o Vite): o jogo mostra o cartão
    add(url);
    scripts.push(d.id);
  }
  const list = [...files.values()];
  // tamanho dos que o manifesto não conhece e não foram lidos aqui (as FONTES): um HEAD de cada (W7 — sem isso a
  // estimativa do Salve ficava ~1 MB abaixo do que o download gastava). Obs.: o Playwright lista um HEAD como
  // "requestfailed net::ERR_ABORTED" mesmo com 200 na página (medido) — não é falha para o jogador.
  for (const f of list) if (f.bytes === 0) f.bytes = headSizes.get(f.url) ?? 0;
  const unknown = opts.probeSizes === false ? [] : list.filter((f) => f.bytes === 0);
  const head = async (): Promise<void> => {
    for (let f = unknown.shift(); f; f = unknown.shift()) {
      try {
        const r = await ctx.env.fetch(f.url, { method: 'HEAD' });
        const len = Number(r.headers.get('content-length'));
        if (r.ok && Number.isFinite(len) && len > 0) headSizes.set(f.url, (f.bytes = len));
      } catch {
        // fica 0 (só a estimativa perde esse arquivo)
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, head));
  const returnBytes = list.reduce((s, f) => s + (f.part === 'return' ? f.bytes : 0), 0);
  const bytes = list.reduce((s, f) => s + f.bytes, 0);
  return {
    chapter,
    chapters,
    files: list,
    bytes,
    chunks,
    scripts,
    chapterBytes: bytes - returnBytes,
    returnBytes,
    returnSections,
    skippedChunks,
  };
}

/**
 * Depois da F8 (PE53): as seções dos launchers que o "Baixar capítulo" leva SEM precisar ler os pedaços (só o
 * `project.json`): as que contêm o `project.start`, o `project.titleSlide` e o `cover.slide` (aonde o fim do capítulo
 * volta — `endShowDestination`: `returnTo`, a tela de título, o `start`), a pausa e o HUD do capítulo e os destinos das
 * Regras do Capítulo dele. O `start` PRÓPRIO de um launcher não entra (não é destino do fim: um launcher de extras
 * começa na galeria). Chaves `"<cap>/<seção>"`; o capítulo pedido não entra.
 */
export function fixedReturnSections(project: Project, chapter: ChapterId): Set<string> {
  const wanted = new Set<string>();
  forEachProjectReference(project, (r) => {
    if (r.kind !== 'slide' || r.definition) return;
    if (r.chapter === chapter || PROJECT_RETURN_REFS.has(r.where)) wanted.add(r.id);
  });
  return launcherSectionsOf(project, chapter, wanted);
}

/** As referências do `project.json` (`forEachProjectReference`) aonde o fim de QUALQUER capítulo pode ir. */
const PROJECT_RETURN_REFS = new Set(['project.start', 'project.titleSlide', 'project.cover.slide']);

/** As seções (`"<cap>/<seção>"`) dos launchers (menos `chapter`) que contêm algum dos slides. */
function launcherSectionsOf(project: Project, chapter: ChapterId, slides: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const ch of project.chapters) {
    if (ch.kind !== 'launcher' || ch.id === chapter) continue;
    for (const sec of ch.sections) if (sec.slides.some((id) => slides.has(id))) out.add(`${ch.id}/${sec.id}`);
  }
  return out;
}

/**
 * Depois da F8 (PE53): o slide (cru) tem ação que ABRE o capítulo — `startChapter` dele com `mode` `start`/`continue`?
 * É o slide aonde o `endShow` volta (`GameState.returnTo` — só o `startChapter` o grava). Fora, de propósito: o
 * `replay` (a revisita volta a quem abriu: aberta de uma seção não baixada, ela nem começa sem rede — ex. a galeria de
 * cenas dos extras) e o `goto` para um slide do capítulo (não grava `returnTo`).
 */
export function leadsToChapter(slide: Slide, chapter: ChapterId): boolean {
  let hit = false;
  forEachAction(slide, (a) => {
    if (a.do === 'startChapter' && a.chapter === chapter && a.mode !== 'replay') hit = true;
  });
  return hit;
}

async function readRecord(ctx: OfflineContext, chapter: ChapterId): Promise<OfflineRecord | null> {
  try {
    const cache = await ctx.env.caches.open(OFFLINE_CACHE);
    const r = await cache.match(recordKey(ctx, chapter));
    if (!r) return null;
    const rec = (await r.json()) as OfflineRecord;
    return rec?.format === 'novelo-offline/1' && rec.projectId === ctx.project.id ? rec : null;
  } catch {
    return null;
  }
}

/** Estado do capítulo: não baixado, baixado (e completo no cache) ou de um build anterior. */
export async function chapterOfflineState(ctx: OfflineContext, chapter: ChapterId): Promise<ChapterOfflineState> {
  const rec = await readRecord(ctx, chapter);
  if (!rec) return { state: 'none' };
  // confere que o cache ainda tem tudo (o navegador pode ter limpado por falta de espaço)
  const media = await ctx.env.caches.open(MEDIA_CACHE);
  const data = await ctx.env.caches.open(DATA_CACHE);
  let missing = 0;
  for (const url of rec.urls) if (!(await (cacheFor(url) === DATA_CACHE ? data : media).match(url))) missing++;
  const fresh = rec.builtAt === ctx.manifest.builtAt && missing === 0;
  return { state: fresh ? 'done' : 'stale', bytes: rec.bytes, files: rec.urls.length };
}

async function sizeOf(res: Response): Promise<number> {
  const len = Number(res.headers.get('content-length'));
  if (Number.isFinite(len) && len > 0) return len;
  try {
    return (await res.clone().arrayBuffer()).byteLength;
  } catch {
    return 0;
  }
}

/**
 * Baixa o plano para os caches do service worker. O que já está no cache não é baixado de novo.
 * Falha de rede num arquivo = o capítulo NÃO fica marcado como baixado (lança no fim, com a lista).
 */
export async function downloadChapter(
  ctx: OfflineContext,
  plan: ChapterPlan,
  opts: { onProgress?: (p: DownloadProgress) => void; signal?: AbortSignal } = {},
): Promise<{ bytes: number; fetched: number; reused: number }> {
  const caches = {
    [MEDIA_CACHE]: await ctx.env.caches.open(MEDIA_CACHE),
    [DATA_CACHE]: await ctx.env.caches.open(DATA_CACHE),
  };
  const total = plan.files.length;
  let done = 0;
  let bytes = 0;
  let fetched = 0;
  let reused = 0;
  // W17 (J08): a porcentagem pelos bytes do plano (o que o botão anunciou)
  const plannedTotal = plan.files.reduce((s, f) => s + f.bytes, 0);
  let plannedDone = 0;
  const failed: string[] = [];
  const queue = [...plan.files];
  const worker = async (): Promise<void> => {
    for (;;) {
      if (opts.signal?.aborted) return;
      const f = queue.shift();
      if (!f) return;
      const cache = caches[f.cache];
      try {
        // JSON de nome fixo sempre de novo (conteúdo muda a cada build); mídia e (W18, REG-01) pedaços com o hash do
        // conteúdo no nome: reaproveita — o "Baixar de novo" de um build sem mudança trafegava os pedaços todos outra vez
        const cached = reusableFromCache(f) ? await cache.match(f.url) : undefined;
        // W18 (correção final): o tamanho é lido ANTES de somar — `bytes += await …` lê o `bytes` antes do `await` e,
        // com 4 downloads em paralelo, perdia as somas dos outros (o "Baixado (N MB)" do registro saía menor que o
        // baixado e mudava de valor numa adoção, que soma sem esperar)
        if (cached) {
          const n = f.bytes || (await sizeOf(cached));
          bytes += n;
          reused++;
        } else {
          const res = await ctx.env.fetch(f.url, {
            cache: 'no-cache',
            ...(opts.signal ? { signal: opts.signal } : {}),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const n = await sizeOf(res);
          bytes += n;
          await cache.put(f.url, res);
          fetched++;
        }
      } catch (e) {
        if (opts.signal?.aborted) return;
        failed.push(`${f.url} (${e instanceof Error ? e.message : String(e)})`);
      }
      done++;
      plannedDone += f.bytes;
      opts.onProgress?.({ done, total, bytes, plannedDone, plannedTotal });
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, total)) }, worker));
  if (opts.signal?.aborted) throw new DOMException('download cancelado', 'AbortError');
  if (failed.length) throw new OfflineDownloadError(failed);
  const rec: OfflineRecord = {
    format: 'novelo-offline/1',
    projectId: ctx.project.id,
    chapter: plan.chapter,
    builtAt: ctx.manifest.builtAt,
    urls: plan.files.map((f) => f.url),
    bytes,
    savedAt: new Date().toISOString(),
    ...(plan.returnSections ? { returnSections: plan.returnSections } : {}),
    ...(plan.skippedChunks ? { skippedChunks: plan.skippedChunks } : {}),
  };
  const offline = await ctx.env.caches.open(OFFLINE_CACHE);
  // W17 (J02): a CÓPIA do par `project.json` + `build.json` deste download (o service worker troca a do cache de dados
  // na 1ª visita online a uma versão nova — os pedaços baixados deixavam de ser os que o `build.json` cita)
  await pinPair(ctx, caches[DATA_CACHE], await ctx.env.caches.open(PIN_CACHE));
  const previous = await readRecord(ctx, plan.chapter);
  await offline.put(
    recordKey(ctx, plan.chapter),
    new Response(JSON.stringify(rec), { headers: { 'content-type': 'application/json' } }),
  );
  if (previous && previous.builtAt !== rec.builtAt) await dropUnusedPin(ctx, previous.builtAt);
  return { bytes, fetched, reused };
}

// ---------------------------------------------------------------------------------------------------------------------
// W17 (J02): a versão BAIXADA continua jogável sem internet depois de uma visita online a uma versão nova
// ---------------------------------------------------------------------------------------------------------------------

const PAIR_FILES = ['project.json', 'build.json'] as const;
type PairFile = (typeof PAIR_FILES)[number];

/** Onde fica a cópia de um arquivo do par de um build baixado (fora de `game/` e do prefixo dos registros). */
export function pinKey(ctx: Pick<OfflineContext, 'gameBase' | 'project'>, builtAt: string, file: PairFile): string {
  return new URL(
    `../__novelo-offline-pin/${encodeURIComponent(ctx.project.id)}/${encodeURIComponent(builtAt)}/${file}`,
    ctx.gameBase,
  ).href;
}

/** Copia o par do cache de dados (o que o download acabou de gravar) — só se for o do build deste download. */
async function pinPair(ctx: OfflineContext, data: CacheLike, pins: CacheLike): Promise<void> {
  const texts: string[] = [];
  for (const file of PAIR_FILES) {
    const r = await data.match(new URL(file, ctx.gameBase).href).catch(() => undefined);
    if (!r?.ok) return;
    texts.push(await r.text());
  }
  try {
    if ((JSON.parse(texts[1] as string) as { builtAt?: unknown }).builtAt !== ctx.manifest.builtAt) return;
  } catch {
    return;
  }
  for (const [i, file] of PAIR_FILES.entries())
    await pins.put(
      pinKey(ctx, ctx.manifest.builtAt, file),
      new Response(texts[i] as string, { headers: { 'content-type': 'application/json' } }),
    );
}

/** Apaga a cópia do par de `builtAt` quando nenhum capítulo baixado é mais daquele build. */
async function dropUnusedPin(ctx: OfflineContext, builtAt: string): Promise<void> {
  for (const c of ctx.project.chapters) if ((await readRecord(ctx, c.id))?.builtAt === builtAt) return;
  const pins = await ctx.env.caches.open(PIN_CACHE);
  for (const file of PAIR_FILES) await pins.delete(pinKey(ctx, builtAt, file)).catch(() => false);
}

/** Capítulos baixados de um build DIFERENTE do atual (`manifest.builtAt`): "Há uma versão nova… baixe de novo". */
export async function staleDownloads(ctx: OfflineContext): Promise<ChapterId[]> {
  return (await staleDownloadInfo(ctx)).chapters;
}

/**
 * W18 (REG-01/VER-04): os capítulos baixados de OUTRO build e, deles, os SEM a cópia do par (`pinPair` — download
 * anterior à W17): sem internet, os primeiros abrem na versão baixada (`pinnedPair`); os outros não abrem (o par do cache
 * já é o novo e cita pedaços que nunca foram baixados) — o aviso do título e o da falha dizem isso.
 */
export async function staleDownloadInfo(
  ctx: OfflineContext,
): Promise<{ chapters: ChapterId[]; unpinned: ChapterId[] }> {
  const chapters: ChapterId[] = [];
  const unpinned: ChapterId[] = [];
  const pinned = new Map<string, boolean>();
  for (const c of ctx.project.chapters) {
    const rec = await readRecord(ctx, c.id);
    if (!rec || rec.builtAt === ctx.manifest.builtAt) continue;
    chapters.push(c.id);
    let has = pinned.get(rec.builtAt);
    if (has === undefined) {
      has = await hasPin(ctx, rec.builtAt);
      pinned.set(rec.builtAt, has);
    }
    if (!has) unpinned.push(c.id);
  }
  return { chapters, unpinned };
}

async function hasPin(ctx: OfflineContext, builtAt: string): Promise<boolean> {
  try {
    const pins = await ctx.env.caches.open(PIN_CACHE);
    for (const file of PAIR_FILES) if (!(await pins.match(pinKey(ctx, builtAt, file)))?.ok) return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * W18 (REG-01): o que falta no cache para um plano — os bytes que o download vai TRAFEGAR (a pergunta "Baixar N MB" e
 * o tamanho lembrado): o que `reusableFromCache` já tem não conta; os de nome fixo contam sempre. Antes a pergunta dizia
 * o capítulo inteiro ("Baixar 57,4 MB" num "Baixar de novo" que trafegava 0,7 MB).
 */
export async function missingFromCache(
  ctx: Pick<OfflineContext, 'env'>,
  plan: Pick<ChapterPlan, 'files'>,
): Promise<{ bytes: number; files: PlannedFile[] }> {
  const caches = {
    [MEDIA_CACHE]: await ctx.env.caches.open(MEDIA_CACHE),
    [DATA_CACHE]: await ctx.env.caches.open(DATA_CACHE),
  };
  const files: PlannedFile[] = [];
  for (const f of plan.files) {
    if (reusableFromCache(f) && (await caches[f.cache].match(f.url).catch(() => undefined))) continue;
    files.push(f);
  }
  return { bytes: files.reduce((s, f) => s + f.bytes, 0), files };
}

/**
 * W18 (REG-01): os capítulos baixados de OUTRO build cujo CONTEÚDO não mudou passam a valer para o build atual, sem
 * aviso e sem baixar mídia nem pedaços. Toda republicação troca o `builtAt` (o `vnbobo build` de novo, a correção só no
 * ep3, o motor novo) e o capítulo baixado virava "versão nova para baixar" — o título mandava baixar de novo 57 MB
 * "para continuar jogando sem internet", o que era falso (o jogo continuava sem internet; o "Baixar de novo" trafegava
 * 0,7 MB). Regra, por capítulo baixado de outro build:
 * 1. o plano do capítulo no build ATUAL, lendo os pedaços com hash SÓ do cache (sem rede: o pedaço que não está lá é
 *    conteúdo novo → não adota; pedaço de nome fixo, de site anterior à F7, também não) e as tabelas da rede (nome
 *    fixo; as imagens citadas nelas entram no plano);
 * 2. todo arquivo de conteúdo (`reusableFromCache`) do plano já no cache? Senão, mudou de verdade: fica o aviso;
 * 3. adota: o `downloadChapter` do plano — só os de nome fixo vêm da rede (o par, as tabelas, o `fonts.css`, os
 *    scripts: dezenas de KB) — grava o registro e a cópia do par do build atual (a do antigo sai).
 * Só com internet (o app confere): sem rede, o service worker devolveria do cache as tabelas antigas.
 * Devolve os capítulos adotados. Falha num capítulo = ele fica como estava.
 *
 * PE53 (correção final): o pedaço com hash de launcher fora do cache (seção que mudou ou é nova) é lido da REDE só para
 * inspecionar; o que o registro já viu sem levar ao capítulo (`skippedChunks`) não é relido; as `returnSections` do
 * registro têm de estar no cache.
 *
 * W18 (correção final — custo na 1ª visita com internet LENTA): (0) antes de qualquer rede, os pedaços das seções do
 * capítulo (e dos launchers) no build atual têm de estar TODOS no cache com o mesmo nome (o conteúdo mudou = fica o
 * aviso, sem pedido nenhum); o plano é feito SEM o `HEAD` dos tamanhos (`probeSizes: false` — ninguém vê esses
 * tamanhos aqui; o SUB fazia 128 `HEAD` antes de a linha de Capítulos sair do "…"); cada arquivo de nome fixo (o par,
 * as tabelas, o `fonts.css`) vem da rede UMA vez por adoção (o plano e o download liam as tabelas duas vezes); e o
 * tamanho dos pedaços é o do cache (`content-length`, o mesmo que o download de antes contou — antes contava o texto
 * inteiro e o "Baixado (51,4 MB)" virava "(57,1 MB)" em silêncio).
 */
export async function adoptUnchangedDownloads(
  ctx: OfflineContext,
  opts: { signal?: AbortSignal } = {},
): Promise<ChapterId[]> {
  const adopted: ChapterId[] = [];
  const data = await ctx.env.caches.open(DATA_CACHE);
  const signal = opts.signal ? { signal: opts.signal } : {};
  // os de nome fixo, uma vez por adoção (o plano e o download pedem os mesmos; vários capítulos também)
  const once = new Map<string, Promise<Response>>();
  const fetchOnce: FetchLike = async (url, init) => {
    if ((init?.method ?? 'GET').toUpperCase() !== 'GET') return ctx.env.fetch(url, init);
    let p = once.get(url);
    if (!p) {
      p = ctx.env.fetch(url, { cache: 'no-cache', ...signal });
      once.set(url, p);
      p.catch(() => once.delete(url));
    }
    return (await p).clone();
  };
  const actx: OfflineContext = { ...ctx, env: { caches: ctx.env.caches, fetch: fetchOnce } };
  const wire = new Map<string, number>();
  const getJson = async (file: string): Promise<unknown> => {
    const url = new URL(file, ctx.gameBase).href;
    const path = pathOf(url);
    // pedaço de nome FIXO (site de antes da F7): sem o hash não dá para saber se mudou sem baixar — fica o aviso
    if (/\/game\/chapters\//.test(path) && !HASHED_CHUNK_RE.test(path)) throw new Error(`pedaço sem hash: ${file}`);
    // PE53 (correção final): o pedaço com hash fora do cache é LIDO DA REDE (só o JSON, para o plano inspecionar a seção
    // do launcher que mudou ou é nova). Se ele entrar no plano, o `missingFromCache` o acusa e não adota (o aviso
    // fica); se não levar ao capítulo, fica de fora e adota. Antes: o plano tomava "fora do cache" por "não leva ao
    // capítulo" e adotava sem a seção nova do menu que abre o capítulo
    const cached = HASHED_CHUNK_RE.test(path) ? await data.match(url) : undefined;
    const r = cached?.ok ? cached : await fetchOnce(url);
    if (!r?.ok) throw new Error(`HTTP ${r?.status}`);
    const text = await r.text();
    const len = Number(r.headers.get('content-length'));
    wire.set(file, Number.isFinite(len) && len > 0 ? len : utf8Length(text));
    return JSON.parse(text) as unknown;
  };
  for (const c of ctx.project.chapters) {
    if (opts.signal?.aborted) break;
    const rec = await readRecord(ctx, c.id);
    if (!rec || rec.builtAt === ctx.manifest.builtAt) continue;
    try {
      if (!(await chunksAllCached(ctx, data, c.id, rec))) continue; // conteúdo novo (ou site sem hash): o aviso fica
      const plan = await planChapter(actx, c.id, getJson, (file) => wire.get(file), {
        probeSizes: false,
        knownSkipped: new Set(rec.skippedChunks ?? []),
      });
      const missing = await missingFromCache(ctx, plan);
      if (missing.files.some((f) => reusableFromCache(f))) continue; // conteúdo novo: o aviso fica
      await downloadChapter(actx, plan, signal);
      adopted.push(c.id);
    } catch {
      // pedaço novo (fora do cache), rede caiu no meio, cancelado: o capítulo fica como estava
    }
  }
  return adopted;
}

/**
 * W18 (correção final): os pedaços das seções do capítulo e dos launchers (os que o plano lê) no build ATUAL têm o
 * hash no nome e estão no cache de dados? Só lê o cache (nada de rede).
 */
async function chunksAllCached(
  ctx: OfflineContext,
  data: CacheLike,
  chapter: ChapterId,
  rec?: Pick<OfflineRecord, 'returnSections'>,
): Promise<boolean> {
  const { project, manifest, gameBase } = ctx;
  // PE53: do launcher, as seções FIXAS do retorno (`fixedReturnSections`) e as do retorno do download anterior
  // (`rec.returnSections`, correção final: a seção do menu que abre o capítulo e mudou = recusa já aqui, sem rede). As
  // outras o plano inspeciona (do cache ou, se mudaram, da rede)
  const fixed = fixedReturnSections(project, chapter);
  for (const k of rec?.returnSections ?? []) fixed.add(k);
  for (const ch of project.chapters) {
    if (ch.id !== chapter && ch.kind !== 'launcher') continue;
    for (const sec of ch.sections) {
      if (ch.id !== chapter && !fixed.has(`${ch.id}/${sec.id}`)) continue;
      for (const file of manifest.sections[`${ch.id}/${sec.id}`] ?? []) {
        const url = new URL(file, gameBase).href;
        if (!HASHED_CHUNK_RE.test(pathOf(url))) return false;
        if (!(await data.match(url).catch(() => undefined))?.ok) return false;
      }
    }
  }
  return true;
}

function utf8Length(text: string): number {
  return typeof TextEncoder === 'function' ? new TextEncoder().encode(text).length : text.length;
}

/** O par (texto) de um build baixado, para jogar a versão baixada sem internet. */
export interface PinnedPair {
  builtAt: string;
  project: string;
  build: string;
  /** Os capítulos baixados daquele build. */
  chapters: ChapterId[];
}

/**
 * W17 (J02): o par do build BAIXADO mais recente que NÃO é o atual — quando o jogador abre o jogo sem internet depois de
 * uma visita online a uma versão nova, o `build.json` do cache já é o novo e cita pedaços que nunca foram baixados ("Esta
 * parte do jogo ainda não foi baixada"): o app joga então a versão baixada inteira (este par + os pedaços dela, que o
 * download guardou). `null` = nenhum download de outro build (ou sem a cópia do par — download anterior à W17).
 */
export async function pinnedPair(ctx: OfflineContext): Promise<PinnedPair | null> {
  let best: OfflineRecord | null = null;
  const chapters = new Map<string, ChapterId[]>();
  for (const c of ctx.project.chapters) {
    const rec = await readRecord(ctx, c.id);
    if (!rec || rec.builtAt === ctx.manifest.builtAt) continue;
    chapters.set(rec.builtAt, [...(chapters.get(rec.builtAt) ?? []), c.id]);
    if (!best || rec.savedAt > best.savedAt) best = rec;
  }
  if (!best) return null;
  const pins = await ctx.env.caches.open(PIN_CACHE);
  const texts: string[] = [];
  for (const file of PAIR_FILES) {
    const r = await pins.match(pinKey(ctx, best.builtAt, file)).catch(() => undefined);
    if (!r?.ok) return null;
    texts.push(await r.text());
  }
  return {
    builtAt: best.builtAt,
    project: texts[0] as string,
    build: texts[1] as string,
    chapters: chapters.get(best.builtAt) ?? [],
  };
}

export class OfflineDownloadError extends Error {
  readonly failed: readonly string[];
  constructor(failed: readonly string[]) {
    super(`${failed.length} arquivo(s) não baixaram`);
    this.name = 'OfflineDownloadError';
    this.failed = failed;
  }
}

/** Remove o capítulo: apaga o que só ele usava (o que outro capítulo baixado usa fica). */
export async function removeChapter(ctx: OfflineContext, chapter: ChapterId): Promise<number> {
  const rec = await readRecord(ctx, chapter);
  const offline = await ctx.env.caches.open(OFFLINE_CACHE);
  if (!rec) {
    await offline.delete(recordKey(ctx, chapter));
    return 0;
  }
  const keep = new Set<string>();
  for (const c of ctx.project.chapters) {
    if (c.id === chapter) continue;
    const other = await readRecord(ctx, c.id);
    for (const u of other?.urls ?? []) keep.add(u);
  }
  const media = await ctx.env.caches.open(MEDIA_CACHE);
  const data = await ctx.env.caches.open(DATA_CACHE);
  let removed = 0;
  for (const url of rec.urls) {
    if (keep.has(url)) continue;
    if (await (cacheFor(url) === DATA_CACHE ? data : media).delete(url)) removed++;
  }
  await offline.delete(recordKey(ctx, chapter));
  await dropUnusedPin(ctx, rec.builtAt); // W17 (J02)
  return removed;
}

/**
 * Depois da F8 (PE53, S0 do plantão f8l): o texto da PERGUNTA do 1º "Baixar capítulo" e o rótulo do botão de confirmar
 * (`missing` = o que falta no cache — `missingFromCache`). Mora aqui (não no `app.ts`) para o dono do plano offline
 * mostrar quanto é do capítulo sem mexer no player. PE53 (trilha OFFLINE): a pergunta diz as duas partes do que FALTA —
 * "capítulo X + volta ao menu Y" (`PlannedFile.part`); uma parte só quando a outra é 0. Sem a lista (`files` ausente:
 * o `missingFromCache` falhou), a proporção do plano.
 */
export function downloadQuestion(
  plan: Pick<ChapterPlan, 'bytes' | 'chapterBytes' | 'returnBytes'>,
  missing: { bytes: number; files?: readonly Pick<PlannedFile, 'bytes' | 'part'>[] },
): { text: string; confirm: string } {
  const size = formatBytes(missing.bytes);
  let back = 0;
  if (missing.files) back = missing.files.reduce((s, f) => s + (f.part === 'return' ? f.bytes : 0), 0);
  else if (plan.returnBytes && plan.bytes > 0) back = Math.round((missing.bytes * plan.returnBytes) / plan.bytes);
  const own = Math.max(0, missing.bytes - back);
  const parts = back > 0 && own > 0 ? `capítulo ${formatBytes(own)} + volta ao menu ${formatBytes(back)}; ` : '';
  return {
    text: `Baixar ${size} para jogar sem internet? (${parts}use o Wi-Fi se puder)`,
    confirm: `Baixar (${size})`,
  };
}

/** "23,4 MB" (pt-BR). */
export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024)).toLocaleString('pt-BR')} KB`;
  return `${(n / (1024 * 1024)).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}

/**
 * Tamanho estimado de um capítulo JÁ calculado (W7, aceitação dos jogos: o tamanho só aparecia depois de começar a
 * baixar — o SUB tem capítulos de 65–91 MB, pesados para dados móveis). O 1º toque em "Baixar capítulo" calcula o
 * plano (lê só os pedaços JSON do capítulo) e PERGUNTA antes de baixar; o número fica guardado por build (no
 * `localStorage` deste aparelho — conveniência, nunca estado do jogo) e o botão passa a dizer o tamanho antes do toque.
 */
export interface EstimateStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function estimateKey(ctx: Pick<OfflineContext, 'project' | 'manifest'>, chapter: ChapterId): string {
  // PE53: `offline-size2` — o tamanho lembrado antes (com os launchers inteiros) não vale para o plano novo
  return `novelo:${ctx.project.id}:offline-size2:${chapter}:${ctx.manifest.builtAt}`;
}

/** Tamanho já calculado deste capítulo NESTE build, ou `null`. */
export function knownEstimate(
  ctx: Pick<OfflineContext, 'project' | 'manifest'>,
  chapter: ChapterId,
  store: EstimateStore | null,
): number | null {
  try {
    const v = Number(store?.getItem(estimateKey(ctx, chapter)) ?? Number.NaN);
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

/** Guarda o tamanho calculado (falha de armazenamento = só não lembra). */
export function rememberEstimate(
  ctx: Pick<OfflineContext, 'project' | 'manifest'>,
  chapter: ChapterId,
  bytes: number,
  store: EstimateStore | null,
): void {
  try {
    store?.setItem(estimateKey(ctx, chapter), String(Math.round(bytes)));
  } catch {
    // navegação privada / armazenamento cheio
  }
}
