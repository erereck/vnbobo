/**
 * Registro de assets da importação: SHA-256 dos bytes ORIGINAIS → AssetId (16 hex);
 * formato real pelo conteúdo (`sniff` de `@vnbobo/assets/sniff`: BMP disfarçado de .png,
 * JPEG em arquivo sem extensão…); `.wdp` ignorado; dedupe entre capítulos; tamanho
 * máximo exibido anotado para o pipeline. Mídia (áudio/vídeo) incluída; mídia EXTERNA
 * (vinculada fora do arquivo) → aviso `media.external`.
 *
 * Também lê o CABEÇALHO das imagens (puro, sem `sharp`), pelo `readImageHeader` do
 * `@vnbobo/assets/sniff` (o mesmo leitor do build): dimensões, DPI (pHYs, JFIF, EXIF, BMP), alfa
 * declarado e animação (GIF/APNG/WebP) — o DPI é necessário para resolver ladrilhos em pt
 * (`ImageTile`). O pipeline completo (`probeAsset`, sharp) é do `@vnbobo/assets`.
 *
 * F7 (I1 — F7_DESENHO §11): PURO (núcleo do Worker). O SHA-256 vem de um `DigestProvider` injetado (Node:
 * `node:crypto`; navegador: `crypto.subtle` no `addAsync` e a reserva pura nos passos síncronos) e a mídia vai em
 * FLUXO para um `AssetSink`: o registro NÃO guarda os bytes; o contador `stats.maxRetained` mede o que ficou
 * "em trânsito" no escritor (teto do núcleo: `MEDIA_RETAIN_LIMIT`, com contrapressão nos pontos assíncronos).
 * Bytes que vieram da pasta de dados podem ser RELIDOS (`known(bytes).reread`): no passo síncrono da lógica o
 * registro só anota o asset e entrega os bytes depois (`flush`), lendo de novo — assim nem o passo síncrono das
 * músicas (140 MB no SUB) prende a mídia na memória.
 *
 * Dono: agente IMPORTER-CORE (F7: I1).
 */
import { assetIdFromDigestHex, type AssetEntry, type AssetId, type AssetOrigin } from '@vnbobo/format';
import { readImageHeader, sniff } from '@vnbobo/assets/sniff';
import type { AssetRegistry, AssetSink, WarningSink } from '../context.ts';
import { JS_DIGEST, type DigestHex, type DigestProvider } from './sha256.ts';

/** Teto dos bytes de mídia retidos pelo importador "em trânsito" para o escritor (PLANO_F7 I1 (c)). */
export const MEDIA_RETAIN_LIMIT = 64 * 1024 * 1024;

/** O que o núcleo sabe de bytes que leu da pasta de dados (marcados pelo leitor, sem mudar os passos de lógica). */
export interface KnownBytes {
  /** SHA-256 já calculado na pré-leitura assíncrona (`crypto.subtle`). */
  digest?: DigestHex;
  /** Lê os MESMOS bytes de novo (para entregar ao `sink` fora do passo síncrono). */
  reread?: () => Promise<Uint8Array | undefined>;
}

export interface AssetRegistryOptions {
  /**
   * Guardar os bytes para `bytesOf` (gravação no fim, caminho antigo). `false` = só hash + metadados (importação
   * sem gravar: `ImportOptions.write = false`), economizando centenas de MB. Padrão true. Ignorado com `sink`.
   */
  keepBytes?: boolean;
  /** SHA-256 (padrão: a reserva pura `JS_DIGEST`; a entrada Node injeta o `node:crypto`). */
  digest?: DigestProvider;
  /** Mídia em FLUXO (cada asset novo vai para cá e o registro não guarda os bytes). */
  sink?: AssetSink;
  /** Bytes conhecidos (pasta de dados): hash pronto e/ou releitura. */
  known?: (bytes: Uint8Array) => KnownBytes | undefined;
  /** Teto de bytes em trânsito no `sink` antes de esperar o escritor (padrão `MEDIA_RETAIN_LIMIT`). */
  retainLimit?: number;
  /**
   * W16 (pedido 10 da I2, `start.have`): o que o DESTINO já tem (`<id>.<ext>` → bytes — a pasta `assets/` do
   * projeto numa reimportação). Asset NOVO que está aqui com o mesmo tamanho NÃO vai ao `sink` nem é relido da pasta
   * de dados: o nome é o SHA-256 dos bytes, o destino já tem exatamente esses. Só com `sink` (o registro anota igual).
   */
  have?: ReadonlyMap<string, number>;
}

/** Contadores do fluxo de mídia (medida do PLANO_F7 I1 (c)). */
export interface AssetStreamStats {
  /** Assets novos entregues ao `sink`. */
  puts: number;
  putBytes: number;
  /** Maior soma de bytes entregues e ainda não confirmados pelo escritor (ou guardados à espera de `flush`). */
  maxRetained: number;
  /** Bytes em trânsito agora. */
  retained: number;
  /** Assets da pasta de dados entregues por releitura (`flush`). */
  reread: number;
  /** W16: assets novos que o destino JÁ TINHA (`have`) — nem entregues nem relidos — e os bytes deles. */
  have: number;
  haveBytes: number;
  /** Hashes calculados por via: `sync`, `async`, `known`. */
  digests: { sync: number; async: number; known: number };
  /** Tempo (ms) esperando o hash assíncrono e esperando espaço no escritor (contrapressão). */
  digestMs: number;
  waitMs: number;
}

/** Registro com as operações assíncronas do fluxo (o que o núcleo usa). */
export interface StreamingAssetRegistry extends AssetRegistry {
  addAsync(bytes: Uint8Array, origin: AssetOrigin, originalName: string): Promise<AssetId>;
  flush(): Promise<void>;
  readonly stats: AssetStreamStats;
}

/**
 * Registra bytes lidos num ponto ASSÍNCRONO (mídia do pacote): `addAsync` quando o registro tem (hash pelo
 * `crypto.subtle` + contrapressão do `sink`), senão o `add` síncrono de sempre.
 */
export function registerAssetAsync(
  assets: AssetRegistry,
  bytes: Uint8Array,
  origin: AssetOrigin,
  originalName: string,
): Promise<AssetId> {
  return assets.addAsync
    ? assets.addAsync(bytes, origin, originalName)
    : Promise.resolve(assets.add(bytes, origin, originalName));
}

export function createAssetRegistry(warnings: WarningSink, opts: AssetRegistryOptions = {}): StreamingAssetRegistry {
  const sink = opts.sink;
  const keepBytes = !sink && (opts.keepBytes ?? true);
  const digest = opts.digest ?? JS_DIGEST;
  const limit = opts.retainLimit ?? MEDIA_RETAIN_LIMIT;
  const entries: Record<AssetId, AssetEntry> = {};
  const bytes = new Map<AssetId, Uint8Array>();
  const stats: AssetStreamStats = {
    puts: 0,
    putBytes: 0,
    maxRetained: 0,
    retained: 0,
    reread: 0,
    have: 0,
    haveBytes: 0,
    digests: { sync: 0, async: 0, known: 0 },
    digestMs: 0,
    waitMs: 0,
  };
  /** Entregas em andamento (o escritor ainda não confirmou). */
  const inflight = new Set<Promise<void>>();
  /** Assets da pasta de dados registrados no passo síncrono, à espera da releitura (`flush`). */
  const deferred: {
    id: AssetId;
    ext: string;
    size: number;
    digest: DigestHex;
    reread: () => Promise<Uint8Array | undefined>;
  }[] = [];
  let failure: unknown;

  /** O destino já tem `<id>.<ext>` com esse tamanho (`have`)? Só com `sink`. */
  const destinationHas = (id: AssetId, ext: string, size: number): boolean =>
    !!sink && opts.have?.get(`${id}.${ext}`) === size;

  /** Entrega ao `sink` (sem esperar): conta em trânsito até o escritor confirmar. */
  const deliver = (id: AssetId, ext: string, data: Uint8Array): void => {
    if (!sink) return;
    stats.puts++;
    stats.putBytes += data.length;
    const size = data.length;
    stats.retained += size;
    stats.maxRetained = Math.max(stats.maxRetained, stats.retained);
    let r: void | Promise<void>;
    try {
      r = sink.put(id, ext, data);
    } catch (e) {
      stats.retained -= size;
      throw e;
    }
    if (!r) {
      stats.retained -= size;
      return;
    }
    const p: Promise<void> = r.then(
      () => {
        stats.retained -= size;
        inflight.delete(p);
      },
      (e: unknown) => {
        stats.retained -= size;
        inflight.delete(p);
        failure ??= e;
      },
    );
    inflight.add(p);
  };

  /** Espera o escritor até ficar abaixo do teto (contrapressão). */
  const settle = async (max: number): Promise<void> => {
    while (stats.retained > max && inflight.size) await Promise.race(inflight);
    if (failure) throw failure;
  };
  /**
   * Espera ESPAÇO para mais `size` bytes antes de entregar: em trânsito nunca passa de `limit` (ou de um asset
   * sozinho maior que o teto, que vai com o escritor vazio).
   */
  const room = async (size: number): Promise<void> => {
    const max = Math.max(0, limit - size);
    if (stats.retained <= max) return settle(max);
    const t0 = performance.now();
    await settle(max);
    stats.waitMs += performance.now() - t0;
  };

  /**
   * Registro com o hash já calculado (a MESMA lógica de sempre: dedupe, origens, `sniff`, cabeçalho). Asset novo:
   * guarda os bytes (caminho antigo, `keepBytes`), agenda a releitura (pasta de dados, com `sink`) ou entrega.
   */
  const register = (
    data: Uint8Array,
    hex: DigestHex,
    origin: AssetOrigin,
    originalName: string,
    reread: KnownBytes['reread'],
  ): { id: AssetId; isNew: boolean } => {
    const id = assetIdFromDigestHex(hex);
    const existing = entries[id];
    if (existing) {
      if (!existing.origin.some((o) => o.file === origin.file && o.part === origin.part)) existing.origin.push(origin);
      return { id, isNew: false };
    }
    const s = sniff(data);
    const nameExt = extensionOf(originalName);
    const ext = fileExtOf(s, nameExt);
    if (s && nameExt && normalizeExt(nameExt) !== normalizeExt(s.ext) && s.kind === 'image') {
      warnings.add('image.disguisedFormat', `${originalName} é ${s.mime} (extensão .${nameExt})`, {
        data: { asset: id, file: origin.file, part: origin.part ?? '', real: s.ext },
      });
    }
    const entry: AssetEntry = {
      kind: s?.kind ?? 'other',
      mime: s?.mime ?? 'application/octet-stream',
      file: `assets/${id}.${ext}`,
      bytes: data.length,
      originalName,
      origin: [origin],
    };
    const info = s?.kind === 'image' ? probeImageHeader(data) : null;
    if (info) {
      if (info.w > 0) entry.w = info.w;
      if (info.h > 0) entry.h = info.h;
      if (info.dpi) entry.dpi = info.dpi;
      if (info.hasAlpha !== undefined) entry.hasAlpha = info.hasAlpha;
      if (info.animated) entry.animated = true;
    }
    entries[id] = entry;
    if (keepBytes) bytes.set(id, data);
    else if (destinationHas(id, ext, data.length)) {
      // W16: o destino já tem estes bytes — nada a entregar (nem a reler da pasta de dados)
      stats.have++;
      stats.haveBytes += data.length;
    } else if (sink && reread) deferred.push({ id, ext, size: data.length, digest: hex, reread });
    else deliver(id, ext, data);
    return { id, isNew: true };
  };

  /** SHA-256 síncrono (ou o já calculado na pré-leitura). */
  const digestSync = (data: Uint8Array, known: KnownBytes | undefined): DigestHex => {
    if (known?.digest) {
      stats.digests.known++;
      return known.digest;
    }
    stats.digests.sync++;
    return digest.sync(data);
  };

  return {
    add(data, origin, originalName) {
      const known = opts.known?.(data);
      return register(data, digestSync(data, known), origin, originalName, known?.reread).id;
    },
    async addAsync(data, origin, originalName) {
      const known = opts.known?.(data);
      let hex: DigestHex;
      if (!known?.digest && digest.async) {
        stats.digests.async++;
        const t0 = performance.now();
        hex = await digest.async(data);
        stats.digestMs += performance.now() - t0;
      } else hex = digestSync(data, known);
      // asset novo indo para o sink: primeiro o espaço (contrapressão), depois o registro + a entrega (o que o destino
      // já tem não vai: sem espera)
      const id = assetIdFromDigestHex(hex);
      const had = !!opts.have && destinationHas(id, fileExtOf(sniff(data), extensionOf(originalName)), data.length);
      if (sink && !entries[id] && !had) await room(data.length);
      return register(data, hex, origin, originalName, known?.reread).id;
    },
    async flush() {
      // Releitura dos assets da pasta de dados, em ordem, com a mesma contrapressão; os bytes relidos têm de ser
      // OS MESMOS (tamanho e SHA-256) — um arquivo trocado no meio da importação é erro, não asset errado.
      while (deferred.length) {
        const d = deferred.shift() as (typeof deferred)[number];
        await room(d.size);
        const data = await d.reread();
        if (!data || data.length !== d.size)
          throw new Error(`arquivo de dados mudou durante a importação (asset ${d.id}: tamanho diferente)`);
        const again = digest.async ? await digest.async(data) : digest.sync(data);
        if (again !== d.digest) throw new Error(`arquivo de dados mudou durante a importação (asset ${d.id})`);
        stats.reread++;
        deliver(d.id, d.ext, data);
      }
      await settle(0);
    },
    stats,
    noteDisplay(id, wPt, hPt) {
      const e = entries[id];
      if (!e || !Number.isFinite(wPt) || !Number.isFinite(hPt)) return;
      const prev = e.displayMax ?? { w: 0, h: 0 };
      e.displayMax = { w: Math.max(prev.w, Math.abs(wPt)), h: Math.max(prev.h, Math.abs(hPt)) };
    },
    get: (id) => entries[id],
    entries: () => entries,
    bytesOf(id) {
      const b = bytes.get(id);
      if (!b) throw new Error(`bytes do asset ${id} não disponíveis (inexistente ou registro sem keepBytes)`);
      return b;
    },
  };
}

/** Extensão do arquivo do asset (`assets/<id>.<ext>`): a do formato real pelo conteúdo, senão a do nome, senão `bin`. */
function fileExtOf(s: ReturnType<typeof sniff>, nameExt: string | undefined): string {
  return s?.ext ?? (nameExt && /^[a-z0-9]{1,8}$/.test(nameExt) ? nameExt : 'bin');
}

function extensionOf(name: string): string | undefined {
  const base = name.split(/[\\/]/).pop() ?? name;
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : undefined;
}

function normalizeExt(ext: string): string {
  const e = ext.toLowerCase();
  if (e === 'jpeg' || e === 'jpe' || e === 'jfif') return 'jpg';
  if (e === 'tif') return 'tiff';
  return e;
}

// ---------------------------------------------------------------------------
// Cabeçalhos de imagem (puro)
// ---------------------------------------------------------------------------

export interface ImageHeaderInfo {
  w: number;
  h: number;
  /** Só quando o arquivo traz resolução absoluta (sem metadado = ausente; o PowerPoint usa 96). */
  dpi?: { x: number; y: number };
  /** Canal alfa DECLARADO (PNG 4/6 ou tRNS, GIF transparente, WebP com alfa, BMP com máscara alfa). */
  hasAlpha?: boolean;
  animated?: boolean;
}

/**
 * Dimensões/DPI/alfa/animação pelo cabeçalho — pelo leitor ÚNICO do `@vnbobo/assets`
 * (`readImageHeader`, puro e síncrono), o mesmo que o build usa: `AssetEntry.w/h/dpi/hasAlpha`
 * gravados aqui e a sondagem do build nunca divergem. `null` = não é imagem rasterizada conhecida
 * (SVG, WMF/EMF, WDP…) ou cabeçalho corrompido.
 */
export function probeImageHeader(b: Uint8Array): ImageHeaderInfo | null {
  const h = readImageHeader(b);
  if (!h) return null;
  const info: ImageHeaderInfo = { w: h.w, h: h.h, hasAlpha: h.alphaChannel };
  if (h.dpi) info.dpi = { x: h.dpi.x, y: h.dpi.y };
  if (h.frames > 1) info.animated = true;
  return info;
}
