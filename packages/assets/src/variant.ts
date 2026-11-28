/**
 * Geração de UMA variante de imagem (com cache), Node + sharp.
 *
 * Estático: decodifica (BMP pelo decodificador próprio) → `colorOps` no tamanho ORIGINAL →
 * mede a opacidade → redimensiona (`outputSize`) → remove o alfa se tudo é opaco → WebP q80;
 * candidatos extras: WebP sem perdas (saída ≤ `losslessMaxPixels`) e o JPEG ORIGINAL (sem
 * redimensionar, sem `colorOps`) sem os metadados EXIF/XMP/IPTC — fica o MENOR.
 * Animado (GIF/WebP com > 1 quadro): mesmos quadros e atrasos (≤ 10 ms → 100 ms, como os
 * navegadores mostram o GIF), `colorOps` em todos os quadros, redimensionado QUADRO A QUADRO,
 * WebP animado com e sem perdas (fica o menor). SVG usado como imagem: rasterizado exatamente no
 * tamanho exibido.
 * O sharp remove metadados da saída e converte para sRGB.
 */
import { open, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve } from 'node:path';
import type { AssetEntry, ColorOp } from '@vnbobo/format';
import sharp, { type Sharp } from 'sharp';
import { decodeBmp } from './bmp.ts';
import { cacheGet, cachePut, sha256Hex, type CacheMeta } from './cache.ts';
import { applyColorOps, clrChangeToleranceFor, isOpaqueRgba } from './color-ops.ts';
import { artisticKernelTag } from './effects/index.ts';
import { ASSET_PIPELINE_VERSION, type AssetPipelineSettings } from './config.ts';
import { JPEG_SOF, effectiveFrameDelay, readImageHeader } from './header.ts';
import { outputSize, type ImageVariantRequest } from './plan.ts';
import { sniff } from './sniff.ts';

/** Leitura dos bytes ORIGINAIS de um asset (padrão: `projectDir/entry.file`). */
export type AssetReader = (id: string, entry: AssetEntry) => Promise<Uint8Array>;

/**
 * W16: IDENTIDADE barata do original de um asset (sem ler os bytes) — muda quando o conteúdo pode ter mudado (caminho,
 * tamanho, datas de modificação e de alteração, inode). `null` = sem identidade: lê e calcula o hash, como antes.
 */
export type AssetIdentity = (id: string, entry: AssetEntry) => Promise<string | null>;

export interface VariantContext {
  cacheDir: string;
  settings: AssetPipelineSettings;
  read: AssetReader;
  /**
   * W16: identidade do original (`projectFileIdentity`, o padrão do leitor padrão). Com ela, o pedido QUENTE (variante
   * já no cache) não relê o original nem refaz o SHA-256 dele — o hash fica lembrado por identidade.
   */
  identity?: AssetIdentity;
  /** Conversão sem cache (padrão `convertImage`). Ferramentas/testes podem observar ou trocar. */
  convert?: typeof convertImage;
}

export interface VariantResult {
  /** Arquivo pronto (no cache). */
  path: string;
  meta: CacheMeta;
  /** `true` = veio do cache (nada foi decodificado). */
  cached: boolean;
}

export class AssetConversionError extends Error {
  override name = 'AssetConversionError';
}

/** Leitor padrão: arquivo dentro da pasta do projeto (recusa caminhos que saem dela). */
export function projectFileReader(projectDir: string): AssetReader {
  const root = resolve(projectDir);
  return async (id, entry) => {
    const full = resolve(root, entry.file);
    const rel = relative(root, full);
    if (!rel || rel.startsWith('..') || isAbsolute(rel))
      throw new AssetConversionError(`caminho inválido do asset ${id}`);
    const fh = await open(full, 'r');
    try {
      return new Uint8Array(await fh.readFile());
    } finally {
      await fh.close();
    }
  };
}

// ---------------------------------------------------------------------------
// JPEG original sem metadados
// ---------------------------------------------------------------------------

/** SOFn que os navegadores decodificam: SOF0 (baseline), SOF1 (sequencial estendido), SOF2 (progressivo). */
const BROWSER_JPEG_SOF: ReadonlySet<number> = new Set([0xc0, 0xc1, 0xc2]);

function jpegAscii(b: Uint8Array, o: number, n: number): string {
  let s = '';
  for (let i = o; i < Math.min(b.length, o + n); i++) s += String.fromCharCode(b[i] as number);
  return s;
}

/**
 * Cópia do JPEG SEM metadados — privacidade: fotos podem ter GPS, autor, câmera, miniatura da
 * foto ORIGINAL (antes do recorte) e uma 2ª imagem (MPF dos celulares). Mantém só o necessário
 * para decodificar igual: APP0 `JFIF` (sem a miniatura), APP2 `ICC_PROFILE` (cores — o PowerPoint
 * aplica o perfil, medido nos renders) e APP14 `Adobe` (transformada de cor). Descarta APP1
 * (EXIF/XMP), APP2 que não seja ICC (MPF, FPXR), APP3–APP13 (IPTC…), APP15, COM, APP0 que não
 * seja JFIF (JFXX = miniatura) e TUDO depois do EOI (trailers, imagens extras). Percorre também
 * os dados comprimidos (JPEG progressivo tem vários SOS). Sem recompressão (bytes de imagem
 * idênticos). `null` = não convém manter o original (orientação EXIF ≠ 1, que o navegador
 * aplicaria e a saída do sharp não; componentes ≠ 1/3, ex. CMYK; JPEG sem perdas, de 12 bits ou
 * com codificação aritmética, que os navegadores não abrem; arquivo truncado ou estranho).
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array | null {
  const b = bytes;
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const head = readImageHeader(b);
  if (!head) return null;
  if (head.orientation !== undefined && head.orientation !== 1) return null;
  const keep: Uint8Array[] = [b.subarray(0, 2)];
  let o = 2;
  let ended = false;
  while (o + 2 <= b.length) {
    if (b[o] !== 0xff) return null;
    const marker = b[o + 1] as number;
    if (marker === 0xff) {
      o++; // preenchimento antes de um marcador
      continue;
    }
    if (marker === 0xd9) {
      keep.push(b.subarray(o, o + 2)); // EOI: o que vier depois fica de fora
      ended = true;
      break;
    }
    if (marker === 0xd8 || marker === 0x00) return null;
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      keep.push(b.subarray(o, o + 2)); // marcadores sem comprimento (RSTn, TEM)
      o += 2;
      continue;
    }
    if (o + 4 > b.length) return null;
    const len = ((b[o + 2] as number) << 8) | (b[o + 3] as number);
    if (len < 2 || o + 2 + len > b.length) return null;
    const end = o + 2 + len;
    if (JPEG_SOF.has(marker)) {
      // Só o que TODO navegador decodifica: Huffman baseline/estendido/progressivo de 8 bits.
      // Sem perdas (SOF3), 12 bits e codificação aritmética (SOF9–15) o sharp lê, o player não.
      if (!BROWSER_JPEG_SOF.has(marker) || b[o + 4] !== 8) return null;
      const comps = b[o + 9] as number;
      if (comps !== 1 && comps !== 3) return null;
    }
    if (marker === 0xda) {
      // SOS: cabeçalho + dados comprimidos até o próximo marcador que não seja enchimento (FF 00)
      // nem reinício (FF D0–D7).
      let p = end;
      while (p + 1 < b.length) {
        if (b[p] === 0xff) {
          const n = b[p + 1] as number;
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) {
            p += 2;
            continue;
          }
          if (n !== 0xff) break;
        }
        p++;
      }
      keep.push(b.subarray(o, p));
      o = p;
      continue;
    }
    const id = jpegAscii(b, o + 4, Math.min(len - 2, 12));
    if (marker === 0xe0) {
      if (id.startsWith('JFIF\0') && len >= 16) {
        // JFIF sem miniatura (X/Y da miniatura = 0, sem os pixels dela)
        const app0 = new Uint8Array(18);
        app0.set(b.subarray(o, o + 16));
        app0[2] = 0;
        app0[3] = 16;
        app0[16] = 0;
        app0[17] = 0;
        keep.push(app0);
      }
    } else if (marker === 0xe2) {
      if (id.startsWith('ICC_PROFILE\0')) keep.push(b.subarray(o, end));
    } else if (marker === 0xee) {
      keep.push(b.subarray(o, end));
    } else if (marker !== 0xfe && !(marker >= 0xe1 && marker <= 0xef)) {
      keep.push(b.subarray(o, end)); // DQT, DHT, SOFn, DRI, DNL…
    }
    o = end;
  }
  if (!ended) return null;
  const total = keep.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of keep) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Conversão
// ---------------------------------------------------------------------------

interface Candidate {
  data: Uint8Array;
  mime: string;
  ext: string;
  encoder: string;
}

function smallest(cands: readonly Candidate[]): Candidate {
  let best = cands[0] as Candidate;
  for (const c of cands) if (c.data.length < best.data.length) best = c;
  return best;
}

interface RawImage {
  data: Uint8Array;
  w: number;
  h: number;
  channels: 3 | 4;
}

function rawSharp(raw: RawImage, pageHeight?: number): Sharp {
  return sharp(raw.data, {
    raw: { width: raw.w, height: raw.h, channels: raw.channels, ...(pageHeight ? { pageHeight } : {}) },
  });
}

/** RGBA 8 bits em sRGB (cinza, 16 bits e CMYK são convertidos antes). */
async function toRgbaRaw(img: Sharp): Promise<RawImage> {
  const r = await img.toColourspace('srgb').ensureAlpha().raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true });
  if (r.info.channels !== 4) throw new AssetConversionError(`esperado RGBA, veio ${r.info.channels} canais`);
  return {
    data: new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.length),
    w: r.info.width,
    h: r.info.height,
    channels: 4,
  };
}

function rgbToRgba(raw: RawImage): RawImage {
  if (raw.channels === 4) return raw;
  const n = raw.w * raw.h;
  const out = new Uint8Array(n * 4);
  for (let i = 0, j = 0; i < n; i++, j += 3) {
    out[i * 4] = raw.data[j] as number;
    out[i * 4 + 1] = raw.data[j + 1] as number;
    out[i * 4 + 2] = raw.data[j + 2] as number;
    out[i * 4 + 3] = 255;
  }
  return { data: out, w: raw.w, h: raw.h, channels: 4 };
}

async function encodeStatic(
  input: Uint8Array,
  mime: string,
  ops: readonly ColorOp[],
  req: ImageVariantRequest,
  st: AssetPipelineSettings,
): Promise<Candidate & { w: number; h: number }> {
  let raw: RawImage | null = null;
  let source: Sharp | null = null;
  let sourceHasAlpha = false;
  let natW: number;
  let natH: number;
  let rendered = false;
  if (mime === 'image/bmp') {
    const d = decodeBmp(input);
    raw = { data: d.data, w: d.width, h: d.height, channels: d.channels };
    natW = d.width;
    natH = d.height;
  } else if (mime === 'image/svg+xml') {
    // Vetor: rasteriza já no tamanho exibido (pode AMPLIAR; o SVG não perde nitidez).
    const m = await sharp(input).metadata();
    const w0 = m.width ?? req.maxPx.w;
    const h0 = m.height ?? req.maxPx.h;
    let scale = Math.max(req.maxPx.w / w0, req.maxPx.h / h0);
    scale = Math.min(scale, st.maxSidePx / Math.max(w0, h0));
    const density = Math.max(1, Math.min(100000, 72 * scale));
    raw = await toRgbaRaw(sharp(input, { density }));
    natW = raw.w;
    natH = raw.h;
    rendered = true;
  } else {
    source = sharp(input);
    const m = await source.metadata();
    natW = m.width ?? 0;
    natH = m.height ?? 0;
    sourceHasAlpha = m.hasAlpha;
  }
  if (ops.length > 0) {
    raw = raw ? rgbToRgba(raw) : await toRgbaRaw(sharp(input));
    // Efeitos Artísticos (27/10): o tamanho vai junto (os efeitos olham a vizinhança)
    raw = {
      ...raw,
      data: applyColorOps(raw.data, ops, {
        clrChangeTolerance: clrChangeToleranceFor(mime),
        width: raw.w,
        height: raw.h,
      }),
    };
  }
  const opaque = raw
    ? raw.channels === 3 || isOpaqueRgba(raw.data)
    : !sourceHasAlpha || (await sharp(input).stats()).isOpaque;
  const size = rendered ? null : outputSize({ w: natW, h: natH }, req.maxPx, st);
  let base = raw ? rawSharp(raw) : (source as Sharp);
  if (size) base = base.resize(size.w, size.h, { fit: 'fill', kernel: 'lanczos3' });
  if (opaque) base = base.removeAlpha();
  const outW = size?.w ?? natW;
  const outH = size?.h ?? natH;
  const cands: Candidate[] = [];
  cands.push({
    data: await base.clone().webp({ quality: st.webpQuality, effort: st.webpEffort }).toBuffer(),
    mime: 'image/webp',
    ext: 'webp',
    encoder: 'webp',
  });
  if (outW * outH <= st.losslessMaxPixels) {
    cands.push({
      data: await base.clone().webp({ lossless: true, effort: st.webpEffort }).toBuffer(),
      mime: 'image/webp',
      ext: 'webp',
      encoder: 'webp-lossless',
    });
  }
  if (mime === 'image/jpeg' && ops.length === 0 && !size) {
    const stripped = stripJpegMetadata(input);
    if (stripped) cands.push({ data: stripped, mime: 'image/jpeg', ext: 'jpg', encoder: 'jpeg-original' });
  }
  return { ...smallest(cands), w: outW, h: outH };
}

async function encodeAnimated(
  input: Uint8Array,
  mime: string,
  ops: readonly ColorOp[],
  req: ImageVariantRequest,
  st: AssetPipelineSettings,
): Promise<Candidate & { w: number; h: number; frames: number }> {
  const m = await sharp(input, { animated: true }).metadata();
  const pages = m.pages ?? 1;
  const w = m.width ?? 0;
  const pageH = m.pageHeight ?? m.height ?? 0;
  const delays = (m.delay ?? []).map(effectiveFrameDelay);
  while (delays.length < pages) delays.push(effectiveFrameDelay(0));
  // Todos os quadros JÁ COMPOSTOS (o libvips aplica o descarte do GIF), empilhados numa tira
  // RGBA 8 bits de `pages × pageH` linhas.
  let strip = await toRgbaRaw(sharp(input, { animated: true }));
  if (strip.w !== w || strip.h !== pageH * pages)
    throw new AssetConversionError(`quadros inesperados (${strip.w}×${strip.h} para ${pages} × ${w}×${pageH})`);
  if (ops.length > 0) {
    // Efeitos Artísticos (27/10): cada quadro processado sozinho (`frames`)
    strip = {
      ...strip,
      data: applyColorOps(strip.data, ops, {
        clrChangeTolerance: clrChangeToleranceFor(mime),
        width: strip.w,
        height: strip.h,
        frames: pages,
      }),
    };
  }
  const opaque = isOpaqueRgba(strip.data);
  const size = outputSize({ w, h: pageH }, req.maxPx, st);
  let outW = w;
  let outH = pageH;
  if (size) {
    // Quadro a quadro: redimensionar a tira inteira faria o filtro misturar a borda de um quadro
    // com a do vizinho (e, com a tira crua, juntaria todos os quadros numa imagem só).
    const frameBytes = w * pageH * 4;
    const out = new Uint8Array(size.w * size.h * 4 * pages);
    for (let f = 0; f < pages; f++) {
      const frame = strip.data.subarray(f * frameBytes, (f + 1) * frameBytes);
      const r = await rawSharp({ data: frame, w, h: pageH, channels: 4 })
        .resize(size.w, size.h, { fit: 'fill', kernel: 'lanczos3' })
        .raw()
        .toBuffer();
      out.set(r, f * size.w * size.h * 4);
    }
    strip = { data: out, w: size.w, h: size.h * pages, channels: 4 };
    outW = size.w;
    outH = size.h;
  }
  let base: Sharp = rawSharp(strip, outH);
  if (opaque) base = base.removeAlpha();
  const anim = { loop: m.loop ?? 0, delay: delays };
  const cands: Candidate[] = [
    {
      data: await base
        .clone()
        .webp({ quality: st.webpQuality, effort: st.webpEffort, ...anim })
        .toBuffer(),
      mime: 'image/webp',
      ext: 'webp',
      encoder: 'webp-animated',
    },
    {
      data: await base
        .clone()
        .webp({ lossless: true, effort: st.webpEffort, ...anim })
        .toBuffer(),
      mime: 'image/webp',
      ext: 'webp',
      encoder: 'webp-animated-lossless',
    },
  ];
  return { ...smallest(cands), w: outW, h: outH, frames: pages };
}

/** Converte (sem cache). Exportado para testes e ferramentas. */
export async function convertImage(
  input: Uint8Array,
  req: ImageVariantRequest,
  st: AssetPipelineSettings,
): Promise<{ data: Uint8Array; meta: Omit<CacheMeta, 'sha256' | 'bytes'> }> {
  const s = sniff(input);
  if (!s || s.kind !== 'image')
    throw new AssetConversionError(`não é imagem publicável (${s?.mime ?? 'desconhecido'})`);
  const ops = req.colorOps ?? [];
  const head = readImageHeader(input);
  if (head && head.frames > 1 && (s.mime === 'image/gif' || s.mime === 'image/webp')) {
    const r = await encodeAnimated(input, s.mime, ops, req, st);
    return { data: r.data, meta: { mime: r.mime, ext: r.ext, w: r.w, h: r.h, encoder: r.encoder, frames: r.frames } };
  }
  const r = await encodeStatic(input, s.mime, ops, req, st);
  return { data: r.data, meta: { mime: r.mime, ext: r.ext, w: r.w, h: r.h, encoder: r.encoder } };
}

/**
 * Identidade padrão (W16): o arquivo dentro da pasta do projeto — `null` para o caminho que o leitor recusaria ou que não
 * existe (o leitor dá o erro de sempre).
 */
export function projectFileIdentity(projectDir: string): AssetIdentity {
  const root = resolve(projectDir);
  return async (_id, entry) => {
    const full = resolve(root, entry.file);
    const rel = relative(root, full);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
    try {
      const s = await stat(full, { bigint: true });
      return `${full}|${s.size}|${s.mtimeNs}|${s.ctimeNs}|${s.ino}`;
    } catch {
      return null;
    }
  };
}

/** Parâmetros que mudam a saída (entram na chave do cache). */
function cacheParams(req: ImageVariantRequest, st: AssetPipelineSettings): string {
  const ops = req.colorOps ?? [];
  // Efeitos Artísticos (27/10): a VERSÃO dos kernels usados entra na chave (kernel novo = cache refeito); sem efeito
  // artístico, a chave é a de antes (o cache dos projetos existentes continua valendo)
  const fx = artisticKernelTag(ops);
  return JSON.stringify({
    v: ASSET_PIPELINE_VERSION,
    ops,
    maxPx: req.maxPx,
    q: st.webpQuality,
    e: st.webpEffort,
    side: st.maxSidePx,
    rt: st.resizeThreshold,
    ll: st.losslessMaxPixels,
    ...(fx ? { fx } : {}),
  });
}

const inflight = new Map<string, Promise<VariantResult>>();

/** W16: SHA-256 dos bytes originais por identidade (`VariantContext.identity`), os usados mais recentemente. */
const digestByIdentity = new Map<string, string>();
/** Entradas lembradas (cada uma ~200 B). */
export const VARIANT_DIGEST_MEMO = 8192;

function rememberDigest(identity: string, digest: string): void {
  digestByIdentity.delete(identity);
  digestByIdentity.set(identity, digest);
  while (digestByIdentity.size > VARIANT_DIGEST_MEMO)
    digestByIdentity.delete(digestByIdentity.keys().next().value as string);
}

/**
 * Garante a variante no cache (gera se preciso) e devolve o caminho do arquivo pronto.
 * Pedidos simultâneos da mesma variante compartilham a mesma conversão.
 * W16: com `ctx.identity`, o pedido QUENTE custa uma consulta de metadados do original + o `cacheGet` (antes: ler o
 * original inteiro e calcular o SHA-256 dele a cada pedido — o servidor do editor faz isso por imagem do palco e por
 * miniatura). A chave continua a do CONTEÚDO: numa conversão (cache vazio), os bytes lidos conferem o hash lembrado.
 */
export async function ensureVariant(
  req: ImageVariantRequest,
  entry: AssetEntry,
  ctx: VariantContext,
): Promise<VariantResult> {
  const identity = ctx.identity ? await ctx.identity(req.asset, entry) : null;
  let digest = identity ? digestByIdentity.get(identity) : undefined;
  let input: Uint8Array | undefined;
  if (digest === undefined) {
    input = await ctx.read(req.asset, entry);
    digest = sha256Hex(input);
    if (identity) rememberDigest(identity, digest);
  }
  const params = cacheParams(req, ctx.settings);
  let key = sha256Hex(digest, '\n', params);
  let hit = await cacheGet(ctx.cacheDir, key);
  if (hit) return { ...hit, cached: true };
  if (!input) {
    // vai converter: os bytes de AGORA mandam (o arquivo pode ter mudado sem mudar a identidade)
    input = await ctx.read(req.asset, entry);
    const now = sha256Hex(input);
    if (identity) rememberDigest(identity, now);
    if (now !== digest) {
      key = sha256Hex(now, '\n', params);
      hit = await cacheGet(ctx.cacheDir, key);
      if (hit) return { ...hit, cached: true };
    }
  }
  const bytes = input;
  const running = inflight.get(`${ctx.cacheDir}|${key}`);
  if (running) return running;
  const job = (async (): Promise<VariantResult> => {
    const { data, meta } = await (ctx.convert ?? convertImage)(bytes, req, ctx.settings);
    const put = await cachePut(ctx.cacheDir, key, data, { ...meta, bytes: data.length, sha256: sha256Hex(data) });
    return { ...put, cached: false };
  })();
  inflight.set(`${ctx.cacheDir}|${key}`, job);
  try {
    return await job;
  } finally {
    inflight.delete(`${ctx.cacheDir}|${key}`);
  }
}
