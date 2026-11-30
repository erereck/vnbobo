/**
 * W20 — as partes do NAVEGADOR do Publicar sem servidor (`site.ts` é o núcleo): o player e as fontes vêm do PRÓPRIO
 * site do editor (`./player/files.json`, `./fonts/index.json`, gerados por `scripts/build-site.ts`); as imagens são
 * reduzidas/convertidas pelo canvas do navegador (WebP 0,8; operações de cor e efeitos assados pelo Worker das
 * ferramentas de imagem, o mesmo `applyColorOps` do build); as miniaturas de save, idem (≤ 30 KB).
 */
import { outputSize, pipelineSettings, THUMB_CONFIG } from '@vnbobo/assets/plan';
import { sniff } from '@vnbobo/assets/sniff';
import { sha256Hex } from '@vnbobo/format';
import { imageToolsClient } from '../../image-tools/client.ts';
import type { ImageEncoder, PlayerFile, SiteFontsIndex, ThumbEncoder } from './site.ts';

/** Onde o site do editor guarda o player e as fontes (relativo à página do editor). */
export const SITE_PLAYER_BASE = './player/';
export const SITE_FONTS_BASE = './fonts/';

/** Formatos que o navegador mostra (o resto — WMF/EMF/JPEG XR/TIFF — fica fora do site, com aviso). */
const WEB_IMAGE = /^image\/(?:png|jpeg|gif|webp|avif|svg\+xml|bmp)$/;
/** Já servem na web como estão (sem operação nem redução). */
const KEEP_AS_IS = /^image\/(?:png|jpeg|gif|webp|avif|svg\+xml)$/;

async function getBytes(url: string): Promise<Uint8Array> {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url} respondeu ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

/** O player do site do editor (conferido pelo sha256 de `files.json`). */
export async function loadSitePlayer(base = SITE_PLAYER_BASE): Promise<PlayerFile[]> {
  const list = JSON.parse(new TextDecoder().decode(await getBytes(`${base}files.json`))) as {
    files: { path: string; bytes: number; sha256: string }[];
  };
  const out: PlayerFile[] = [];
  for (const f of list.files) {
    const data = await getBytes(`${base}${f.path.split('/').map(encodeURIComponent).join('/')}`);
    if (sha256Hex(data) !== f.sha256)
      throw new Error(`o arquivo ${f.path} do player veio diferente (recarregue a página)`);
    out.push({ path: f.path, data });
  }
  return out;
}

/** O índice das fontes livres do site do editor e a leitura de cada arquivo. */
export async function loadSiteFonts(
  base = SITE_FONTS_BASE,
): Promise<{ index: SiteFontsIndex; read(file: string): Promise<Uint8Array> }> {
  const index = JSON.parse(new TextDecoder().decode(await getBytes(`${base}index.json`))) as SiteFontsIndex;
  return { index, read: (file) => getBytes(`${base}${encodeURIComponent(file)}`) };
}

async function canvasWebp(src: ImageBitmap, size: { w: number; h: number }, quality: number): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(size.w, size.h);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('o navegador não desenhou a imagem');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, size.w, size.h);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  return new Uint8Array(await blob.arrayBuffer());
}

async function bakeOps(blob: Blob, job: Parameters<ImageEncoder>[0]): Promise<Blob> {
  const r = await imageToolsClient().request({
    type: 'bake',
    blob,
    ops: job.request.colorOps ?? [],
    ...(job.mime ? { mime: job.mime } : {}),
  });
  if (r.type === 'baked') return r.blob;
  throw new Error(r.type === 'error' ? r.message : 'resposta inesperada do Worker');
}

/**
 * A variante de imagem pelo navegador: com operações de cor/efeito → assada; sem operação e no tamanho → os bytes
 * ORIGINAIS; maior que o tamanho exibido (a regra do build, `outputSize`) → reduzida para WebP 0,8 (fica a menor entre a
 * original e a reduzida); BMP → WebP. GIF animado sem operação fica como está (o canvas perderia a animação).
 */
export const browserImageEncoder: ImageEncoder = async (job) => {
  const mime = job.mime;
  if (!mime || !WEB_IMAGE.test(mime)) return null;
  const ext = sniff(job.bytes)?.ext ?? 'bin';
  const ops = job.request.colorOps?.length ? job.request.colorOps : null;
  if (mime === 'image/svg+xml') return { data: job.bytes, mime, ext: 'svg' };
  let blob: Blob = new Blob([job.bytes as BlobPart], { type: mime });
  if (ops) blob = await bakeOps(blob, job);
  const bmp = await createImageBitmap(blob);
  try {
    const natural = { w: bmp.width, h: bmp.height };
    const st = pipelineSettings();
    const target = outputSize(natural, job.request.maxPx, {
      maxSidePx: st.maxSidePx,
      resizeThreshold: st.resizeThreshold,
    });
    if (!ops && !target && KEEP_AS_IS.test(mime)) return { data: job.bytes, mime, ext, ...natural };
    if (!ops && mime === 'image/gif') return { data: job.bytes, mime, ext, ...natural };
    const size = target ?? natural;
    const webp = await canvasWebp(bmp, size, st.webpQuality / 100);
    if (!ops && KEEP_AS_IS.test(mime) && job.bytes.byteLength <= webp.byteLength && !target)
      return { data: job.bytes, mime, ext, ...natural };
    return { data: webp, mime: 'image/webp', ext: 'webp', ...size };
  } finally {
    bmp.close();
  }
};

/** Miniatura de save: cabe em 320 × 320, WebP com a qualidade descendo até caber em 30 KB (a regra do build). */
export const browserThumbEncoder: ThumbEncoder = async (bytes, mime) => {
  const bmp = await createImageBitmap(new Blob([bytes as BlobPart], { type: mime }));
  try {
    for (const scale of THUMB_CONFIG.scales) {
      const k = Math.min(1, (THUMB_CONFIG.width * scale) / bmp.width, (THUMB_CONFIG.height * scale) / bmp.height);
      const size = { w: Math.max(1, Math.round(bmp.width * k)), h: Math.max(1, Math.round(bmp.height * k)) };
      for (const q of THUMB_CONFIG.qualities) {
        const data = await canvasWebp(bmp, size, q / 100);
        if (data.byteLength <= THUMB_CONFIG.maxBytes) return { data, ...size };
      }
    }
    return null;
  } finally {
    bmp.close();
  }
};
