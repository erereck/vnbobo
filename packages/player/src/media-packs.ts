/**
 * Depois da F8 (PE43) — pacotes de mídia no player (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7
 * (PE43–PE46)"; FORMATO §12). Só o pacote do itch.io grava pacotes (`BuildManifest.packs`, `BuiltFile.pack`): as
 * imagens dos slides concatenadas em poucos arquivos `game/media/packs/<n>.<hash8>.bin`.
 *
 * - `bootAssetIds` (S0 do plantão): as imagens que o player usa FORA dos slides antes do 1º `prepare` do runtime (o
 *   tema das telas nativas); o boot (`app.ts`) chama `resolver.prepare?.(bootAssetIds(project))` antes do tema.
 * - `MediaPackStore` (trilha PACK): o leitor — `fetch` do pacote inteiro, `Blob.slice` + `URL.createObjectURL` por
 *   arquivo, LRU com `revokeObjectURL`. O `versionedAssetResolver` (`version/assets.ts`) o usa quando há pacotes.
 * - PE47 (trilha LOAD): fila com prioridade (o `prepare` de FUNDO — a pré-carga — só busca sem `prepare` de primeiro
 *   plano pendente), poucos pacotes por vez (a imagem do slide que entra chega primeiro) e a URL PROVISÓRIA de um
 *   arquivo cujo pacote está a caminho (`pendingUrl`: o slide entrou com o teto vencido; o runtime troca depois).
 * - R1-06 (trilha LOAD): política por SEÇÃO (`enterSection`) — na troca, revoga o que nem a seção atual nem a anterior
 *   usaram.
 */
import type { AssetId, BuildManifest, BuiltFile, Project } from '@vnbobo/format';

/**
 * Os assets de IMAGEM citados pelo tema do player (`project.player.theme`, em qualquer profundidade): toda string que é
 * a chave de um asset de imagem do projeto. Sem tema = vazio.
 */
export function bootAssetIds(project: Pick<Project, 'assets' | 'player'>): Set<AssetId> {
  const out = new Set<AssetId>();
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (project.assets[v]?.kind === 'image') out.add(v);
    } else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(project.player.theme);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// PE43 (trilha PACK): o leitor dos pacotes de mídia
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Marca do leitor de pacotes no bundle do player: o pacote do itch.io (`@vnbobo/deploy`, `PACK_READER_MARKER`) só
 * agrupa as imagens de um site cujo player a contém (um site gerado com um player de antes leria os pacotes como 404).
 * O texto é CONTRATO entre os dois pacotes (conferido por teste); fica no bundle porque a loja o guarda (`reader`).
 */
export const MEDIA_PACK_READER = 'vnbobo-media-packs/1';

/** Memória de Blobs de pacotes guardada (LRU por bytes; os pacotes dos últimos `prepare` fixos nunca saem). */
export const PACK_MEMORY_BYTES = 48 * 1024 * 1024;

/** Quantos `prepare` recentes ficam fixos (o slide montado e a pré-carga). */
export const PACK_PINNED_PREPARES = 2;

/**
 * PE47: quantos pacotes baixam ao mesmo tempo. Poucos: a banda de uma rede lenta vai inteira para os primeiros pacotes
 * do slide que entra (a primeira imagem aparece cedo), sem deixar a rede parada entre um pacote e outro.
 */
export const PACK_FETCH_CONCURRENCY = 4;

/**
 * PNG 1×1 TRANSPARENTE (RGBA 0,0,0,0): o que um pedido SEM `prepare` recebe enquanto o pacote baixa (não deveria
 * acontecer — continua diagnosticável por `stats.misses` e pelo registro `warn`). PE52 (VIEW, f8l): até a 90f5214 era
 * um PNG AZUL 50 % (RGBA 0,0,255,127) e cada imagem a caminho virava um retângulo azul do tamanho dela.
 */
export const MISS_IMAGE_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';

/**
 * PE47: a URL PROVISÓRIA de um arquivo agrupado cujo pacote está a caminho — o mesmo PNG 1×1 transparente, com o
 * arquivo no fragmento (o `data:` ignora o fragmento): UMA por arquivo, para o `SlideView.rebindImages` saber qual
 * elemento trocar quando o pacote chegar.
 */
export function pendingImageUrl(file: string): string {
  return `${MISS_IMAGE_URL}#${encodeURIComponent(file)}`;
}

/** Opções de um `prepare` (o `PrepareOptions` do render). */
export interface PackPrepareOptions {
  /** PE47: pedido de FUNDO (a pré-carga): só busca quando nenhum `prepare` de primeiro plano estiver pendente. */
  background?: boolean;
}

/** As APIs de URL de objeto (injetáveis nos testes). */
export interface ObjectUrlApi {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

export interface MediaPackStoreOptions {
  /** `fetch` (padrão: o global). */
  fetch?: (url: string, init?: RequestInit) => Promise<Response>;
  /** `URL.createObjectURL`/`revokeObjectURL` (padrão: os globais). */
  urls?: ObjectUrlApi;
  /** Memória de Blobs (padrão `PACK_MEMORY_BYTES`). */
  memoryBytes?: number;
  /** Registro (padrão: `console.warn` nos avisos). */
  log?: (level: 'info' | 'warn', message: string) => void;
}

/** Números do leitor (testes e diagnóstico). */
export interface MediaPackStats {
  /** Pedidos de URL de um arquivo agrupado cujo pacote não estava pronto (sem `prepare` antes). */
  misses: number;
  /**
   * PE47: arquivos (distintos) que receberam a URL PROVISÓRIA porque o pacote deles estava a caminho (o slide entrou
   * com o teto vencido) — não é miss: o runtime troca a imagem quando o pacote chega.
   */
  pending: number;
  /** Pacotes baixados (o mesmo pacote de novo depois de sair conta outra vez). */
  fetched: number;
  /** Pacotes vivos e os bytes de Blob deles. */
  livePacks: number;
  liveBytes: number;
  /** URLs `blob:` criadas e revogadas. */
  created: number;
  revoked: number;
  /** URLs revogadas por pacotes que SAÍRAM pela memória (LRU) e esses pacotes. */
  revokedByEviction: number;
  evicted: string[];
  /** R1-06: URLs revogadas pela troca de seção (`enterSection`) e quantas trocas de seção houve. */
  revokedBySection: number;
  sections: number;
}

interface LivePack {
  bytes: number;
  /** Arquivo lógico → URL `blob:` (estável enquanto o pacote vive). */
  urls: Map<string, string>;
  lastUse: number;
  /** R1-06: a seção (o número da troca, `MediaPackStore.sectionSeq`) em que o pacote foi usado por último. */
  section: number;
}

/** PE47: um pacote na fila de busca (ou baixando). */
interface PackJob {
  pack: string;
  /** Pedido por um `prepare` de primeiro plano (ou um miss)? Um pedido de fundo sobe de prioridade se o slide o pede. */
  fg: boolean;
  /**
   * PE52 (VIEW, f8l): pedido só por um `prepare` que CONTÉM o `prepare` de primeiro plano pendente que veio antes (a
   * entrada pede o FUNDO e depois o slide inteiro): não começa enquanto aquele não acabar — a banda vai inteira para o
   * fundo. Outro `prepare` de primeiro plano que o peça tira a espera.
   */
  follow: boolean;
  promise: Promise<void>;
  resolve: () => void;
  reject: (e: unknown) => void;
}

/** Um arquivo agrupado: o arquivo lógico, o pacote, onde começa e o tamanho. */
interface PackedFile {
  file: string;
  pack: string;
  offset: number;
  bytes: number;
  mime: string;
}

/** O asset de uma chave de `images` (`<asset>` ou `<asset>-<hash16 dos colorOps>` — `imageVariantKey`). */
function assetOfKey(key: string): string {
  return key.length > 16 && key[16] === '-' ? key.slice(0, 16) : key;
}

/**
 * PE43 — o leitor dos pacotes de mídia do manifesto (`BuildManifest.packs`): `prepare(assets)` baixa os pacotes que
 * faltam (o pacote INTEIRO, sem `Range` — o servidor do itch não é garantido; pedidos iguais juntos) e cria uma URL
 * `blob:` por arquivo lógico (`blob.slice(offset, offset + bytes, mime)`); `urlFor` devolve essa URL (ESTÁVEL enquanto
 * o pacote vive: a pré-carga e o `seen` comparam URL). Memória: LRU de pacotes por bytes de Blob; os pacotes dos
 * últimos `PACK_PINNED_PREPARES` `prepare` nunca saem; sair = revogar todas as URLs dele (a imagem já desenhada
 * continua; montar de novo faz outro `prepare`, que vem do cache do SW/HTTP). `dispose` (troca de versão) revoga tudo.
 */
export class MediaPackStore {
  private readonly files = new Map<string, PackedFile>();
  /** Asset → arquivos lógicos agrupados dele (todas as variantes). */
  private readonly byAsset = new Map<AssetId, string[]>();
  private readonly live = new Map<string, LivePack>();
  /** PE47: pacotes na fila ou baixando. */
  private readonly inflight = new Map<string, PackJob>();
  /** PE47: a fila (ainda não começaram) e quantos baixam agora. */
  private readonly queue: PackJob[] = [];
  private active = 0;
  /** PE47: `prepare` de primeiro plano pendentes (a pré-carga espera chegar a 0). */
  private foreground = 0;
  /** PE52: os pacotes do `prepare` de primeiro plano que abriu a leva (o fundo), enquanto ele está pendente. */
  private leadPacks: Set<string> | null = null;
  /** PE47: arquivos que já receberam a URL provisória (`stats.pending` conta uma vez cada). */
  private readonly pendingFiles = new Set<string>();
  /** R1-06: a seção atual, o número da troca e o índice por seção do manifesto (`MediaPackInfo.sections`). */
  private section: string | null = null;
  private sectionSeq = 0;
  private readonly pinned: Set<string>[] = [];
  private readonly missed = new Set<string>();
  private readonly fetchFn: (url: string, init?: RequestInit) => Promise<Response>;
  private readonly urls: ObjectUrlApi;
  private readonly memory: number;
  private readonly log: (level: 'info' | 'warn', message: string) => void;
  private clock = 0;
  private disposed = false;
  /** A versão do leitor (`MEDIA_PACK_READER`; mantém a marca no bundle). */
  readonly reader: string = MEDIA_PACK_READER;
  readonly stats: MediaPackStats = {
    misses: 0,
    pending: 0,
    fetched: 0,
    livePacks: 0,
    liveBytes: 0,
    created: 0,
    revoked: 0,
    revokedByEviction: 0,
    evicted: [],
    revokedBySection: 0,
    sections: 0,
  };

  private readonly manifest: Pick<BuildManifest, 'images' | 'media' | 'packs'>;
  private readonly gameBase: string;

  constructor(
    manifest: Pick<BuildManifest, 'images' | 'media' | 'packs'>,
    gameBase: string,
    opts: MediaPackStoreOptions = {},
  ) {
    this.manifest = manifest;
    this.gameBase = gameBase;
    this.fetchFn = opts.fetch ?? ((url, init) => globalThis.fetch(url, init));
    this.urls = opts.urls ?? {
      createObjectURL: (b) => URL.createObjectURL(b),
      revokeObjectURL: (u) => URL.revokeObjectURL(u),
    };
    this.memory = opts.memoryBytes ?? PACK_MEMORY_BYTES;
    this.log = opts.log ?? ((level, m) => (level === 'warn' ? console.warn(m) : undefined));
    const add = (asset: string, b: BuiltFile): void => {
      if (!b.pack || !manifest.packs?.[b.pack.file]) return;
      if (!this.files.has(b.file))
        this.files.set(b.file, {
          file: b.file,
          pack: b.pack.file,
          offset: b.pack.offset,
          bytes: b.bytes,
          mime: b.mime,
        });
      const list = this.byAsset.get(asset);
      if (!list) this.byAsset.set(asset, [b.file]);
      else if (!list.includes(b.file)) list.push(b.file);
    };
    for (const [key, b] of Object.entries(manifest.images)) add(assetOfKey(key), b);
    for (const [asset, b] of Object.entries(manifest.media)) add(asset, b);
  }

  /** Há algum arquivo agrupado? */
  get empty(): boolean {
    return this.files.size === 0;
  }

  /**
   * Garante as URLs dos arquivos agrupados destes assets (baixa os pacotes que faltam, na ordem dos assets). PE47: com
   * `{ background: true }` (a pré-carga) os pacotes só começam a baixar quando nenhum `prepare` de primeiro plano estiver
   * pendente (o que já baixa não é cancelado).
   */
  async prepare(assets: ReadonlySet<AssetId>, signal?: AbortSignal, opts: PackPrepareOptions = {}): Promise<void> {
    signal?.throwIfAborted();
    const packs = new Set<string>();
    for (const a of assets)
      for (const f of this.byAsset.get(a) ?? []) packs.add((this.files.get(f) as PackedFile).pack);
    // PE52 (VIEW): a entrada pede o FUNDO e depois o slide inteiro (que o contém) — o 2º toma o lugar do 1º entre os
    // fixos, e a pré-carga anterior continua fixa como antes. Um `prepare` sem pacote (o fundo é um arquivo SOLTO) não
    // entra entre os fixos: não empurra para fora a pré-carga de antes (achado da verificação da VIEW, plantão f8l)
    if (!packs.size) return;
    const last = this.pinned[this.pinned.length - 1];
    if (last && last.size && [...last].every((p) => packs.has(p))) this.pinned[this.pinned.length - 1] = packs;
    else this.pinned.push(packs);
    while (this.pinned.length > PACK_PINNED_PREPARES) this.pinned.shift();
    if (!packs.size) return;
    const fg = opts.background !== true;
    // PE52: o 1º `prepare` de primeiro plano de uma leva (o fundo do slide que entra) passa na frente do seguinte que o
    // contém (o slide inteiro); um `prepare` que não o contém (outro slide) segue como antes, em paralelo
    const lead = fg && this.foreground === 0;
    const follow = fg && !lead && this.leadPacks !== null && [...this.leadPacks].every((p) => packs.has(p));
    if (lead) this.leadPacks = packs;
    if (fg) this.foreground++;
    try {
      await Promise.all([...packs].map((p) => this.load(p, fg, follow)));
    } finally {
      if (lead && this.leadPacks === packs) this.leadPacks = null;
      if (fg) {
        this.foreground--;
        this.pump();
      }
    }
    signal?.throwIfAborted();
    const now = ++this.clock;
    for (const p of packs) {
      const lp = this.live.get(p);
      if (lp) {
        lp.lastUse = now;
        lp.section = this.sectionSeq;
      }
    }
    this.evict();
  }

  /**
   * R1-06: o jogo entrou na seção `key` (`"<capítulo>/<seção>"`; `next` = a seguinte na ordem do projeto). Na TROCA,
   * revoga os pacotes que nenhum `prepare`/`urlFor` usou desde o começo da seção ANTERIOR — ficam os da atual e da
   * anterior, os dos últimos `PACK_PINNED_PREPARES` `prepare` e, com o índice do manifesto (`MediaPackInfo.sections`),
   * os que a atual ou a seguinte citam. O LRU por bytes continua como teto. Voltar a uma seção revogada = o `prepare` da
   * montagem recria (do cache do SW/HTTP). A mesma seção de novo: nada.
   */
  enterSection(key: string, next?: string): void {
    if (this.disposed || key === this.section) return;
    this.section = key;
    const seq = ++this.sectionSeq;
    this.stats.sections++;
    const pinned = new Set(this.pinned.flatMap((s) => [...s]));
    // o slide que abriu a seção foi preparado ANTES do aviso: os pacotes do último `prepare` contam como da seção nova
    for (const p of this.pinned[this.pinned.length - 1] ?? []) {
      const lp = this.live.get(p);
      if (lp) lp.section = seq;
    }
    const wanted = new Set([key, ...(next !== undefined ? [next] : [])]);
    for (const [p, lp] of [...this.live]) {
      if (lp.section >= seq - 1 || pinned.has(p)) continue;
      if (this.manifest.packs?.[p]?.sections?.some((s) => wanted.has(s))) continue;
      this.stats.revokedBySection += lp.urls.size;
      this.drop(p, false);
    }
  }

  /** A URL `blob:` de um arquivo agrupado; `null` = não é agrupado ou o pacote dele não está pronto. */
  urlFor(built: Pick<BuiltFile, 'file'>): string | null {
    const f = this.files.get(built.file);
    if (!f) return null;
    const lp = this.live.get(f.pack);
    if (!lp) return null;
    lp.lastUse = ++this.clock;
    lp.section = this.sectionSeq;
    return lp.urls.get(f.file) ?? null;
  }

  /**
   * PE47: a URL PROVISÓRIA (`pendingImageUrl`) de um arquivo agrupado cujo pacote está a caminho (na fila ou
   * baixando — o slide entrou com o teto vencido); conta em `stats.pending` (uma vez por arquivo), sem aviso. `null` =
   * não é agrupado ou o pacote não está a caminho (aí é um miss).
   */
  pendingUrl(built: Pick<BuiltFile, 'file'>): string | null {
    const f = this.files.get(built.file);
    if (!f || !this.inflight.has(f.pack)) return null;
    if (!this.pendingFiles.has(f.file)) {
      this.pendingFiles.add(f.file);
      this.stats.pending++;
    }
    return pendingImageUrl(f.file);
  }

  /** O arquivo mora num pacote deste manifesto? */
  packed(built: Pick<BuiltFile, 'file'>): boolean {
    return this.files.has(built.file);
  }

  /** Pedido sem `prepare`: começa a baixar o pacote, conta, avisa uma vez por arquivo e devolve o PNG 1×1. */
  miss(built: Pick<BuiltFile, 'file'>): string {
    this.stats.misses++;
    const f = this.files.get(built.file);
    if (f && !this.missed.has(f.file)) {
      this.missed.add(f.file);
      this.log('warn', `imagem de pacote pedida antes de pronta: ${f.file} (${f.pack})`);
      void this.load(f.pack, true).catch(() => undefined);
    }
    return MISS_IMAGE_URL;
  }

  /** Revoga todas as URLs (troca de versão / fim). */
  dispose(): void {
    this.disposed = true;
    for (const p of [...this.live.keys()]) this.drop(p, false);
  }

  /** PE47: o pacote entra na fila (ou sobe de prioridade, se já estava nela como fundo). */
  private load(pack: string, fg: boolean, follow = false): Promise<void> {
    if (this.live.has(pack)) return Promise.resolve();
    const known = this.inflight.get(pack);
    if (known) {
      if (fg && (!known.fg || (known.follow && !follow))) {
        known.fg = true;
        known.follow = follow;
        this.pump();
      }
      return known.promise;
    }
    let resolve: () => void = () => undefined;
    let reject: (e: unknown) => void = () => undefined;
    const promise = new Promise<void>((ok, fail) => {
      resolve = ok;
      reject = fail;
    });
    const job: PackJob = { pack, fg, follow, promise, resolve, reject };
    this.inflight.set(pack, job);
    this.queue.push(job);
    this.pump();
    return promise;
  }

  /**
   * PE47: começa o que cabe (`PACK_FETCH_CONCURRENCY`): primeiro os pedidos de primeiro plano, na ordem (FIFO); os de
   * fundo só quando nenhum `prepare` de primeiro plano está pendente. PE52: os pedidos `follow` (o resto do slide que entra)
   * esperam o `prepare` do fundo dele acabar.
   */
  private pump(): void {
    while (this.active < PACK_FETCH_CONCURRENCY && this.queue.length) {
      // PE52: o resto do slide que entra (`follow`) espera o fundo dele
      const waits = this.leadPacks !== null;
      let i = this.queue.findIndex((j) => j.fg && !(waits && j.follow));
      if (i < 0 && this.foreground === 0) i = 0;
      if (i < 0) return;
      const job = this.queue.splice(i, 1)[0] as PackJob;
      this.active++;
      const done = (): void => {
        this.active--;
        this.inflight.delete(job.pack);
        this.pump();
      };
      this.fetchPack(job.pack).then(
        () => {
          done();
          job.resolve();
        },
        (e: unknown) => {
          done();
          job.reject(e);
        },
      );
    }
  }

  private async fetchPack(pack: string): Promise<void> {
    const info = this.manifest.packs?.[pack];
    const res = await this.fetchFn(this.gameBase + pack);
    if (!res.ok) throw new Error(`pacote de mídia ${pack}: HTTP ${res.status}`);
    const blob = await res.blob();
    this.stats.fetched++;
    if (info && blob.size !== info.bytes)
      throw new Error(`pacote de mídia ${pack}: ${blob.size} bytes, o build.json diz ${info.bytes}`);
    if (this.disposed || this.live.has(pack)) return;
    const urls = new Map<string, string>();
    for (const f of this.files.values()) {
      if (f.pack !== pack) continue;
      urls.set(f.file, this.urls.createObjectURL(blob.slice(f.offset, f.offset + f.bytes, f.mime)));
      this.stats.created++;
    }
    this.live.set(pack, { bytes: blob.size, urls, lastUse: ++this.clock, section: this.sectionSeq });
    this.stats.livePacks = this.live.size;
    this.stats.liveBytes += blob.size;
  }

  private evict(): void {
    if (this.stats.liveBytes <= this.memory) return;
    const keep = new Set(this.pinned.flatMap((s) => [...s]));
    const order = [...this.live.entries()].filter(([p]) => !keep.has(p)).sort((a, b) => a[1].lastUse - b[1].lastUse);
    for (const [p] of order) {
      if (this.stats.liveBytes <= this.memory) break;
      this.drop(p, true);
    }
  }

  private drop(pack: string, evicted: boolean): void {
    const lp = this.live.get(pack);
    if (!lp) return;
    for (const u of lp.urls.values()) {
      this.urls.revokeObjectURL(u);
      this.stats.revoked++;
      if (evicted) this.stats.revokedByEviction++;
    }
    this.live.delete(pack);
    this.stats.livePacks = this.live.size;
    this.stats.liveBytes -= lp.bytes;
    if (evicted) this.stats.evicted.push(pack);
  }
}
