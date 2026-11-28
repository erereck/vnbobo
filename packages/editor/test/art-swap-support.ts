/**
 * Apoio dos testes da TROCA DE ARTES (A1 — docs/PLANO_F7.md): artes SINTÉTICAS geradas por código (SVG com formas,
 * contornos e degradês, desenhado pelo `sharp`) e as versões derivadas que um jogo costuma ter — reduzida,
 * recomprimida, levemente cortada — além das "parecidas que NÃO são a mesma" (outra cor, um detalhe trocado). Nada dos
 * jogos (CLAUDE.md #3). Também o decodificador e o desenho de SVG pelo `sharp` (o papel de `src/art-swap/decode.ts`
 * no navegador).
 */
import { createRequire } from 'node:module';
import { strToU8, zipSync } from 'fflate';
import {
  emptyProject,
  emptySlide,
  type AssetEntry,
  type AssetId,
  type ImageObject,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import type { DecodedImage, ImageDecode } from '../src/art-swap/analyze.ts';
import { mediaEntry, type RasterizeSvg } from '../src/art-swap/apply.ts';
import { createDoc, type EditorDoc } from '../src/doc/model.ts';
import { decodeSize } from '../src/art-swap/signature.ts';
import { assetIdOf } from '../src/io/hash.ts';

// o `sharp` vem do `@vnbobo/assets` (já instalado; o editor não o declara — só os testes no Node o usam)
type SharpFn = (input?: Uint8Array | Buffer | { create: object }, opts?: object) => SharpChain;
interface SharpChain {
  rotate(): SharpChain;
  resize(w: number, h: number, opts?: object): SharpChain;
  extract(r: { left: number; top: number; width: number; height: number }): SharpChain;
  ensureAlpha(): SharpChain;
  extractChannel(channel: number): SharpChain;
  flatten(o: object): SharpChain;
  png(o?: object): SharpChain;
  jpeg(o?: object): SharpChain;
  webp(o?: object): SharpChain;
  raw(): SharpChain;
  metadata(): Promise<{ width?: number; height?: number; autoOrient?: { width: number; height: number } }>;
  toBuffer(): Promise<Buffer>;
  toBuffer(o: { resolveWithObject: true }): Promise<{ data: Buffer; info: { width: number; height: number } }>;
}
export const sharp = createRequire(import.meta.url)('sharp') as SharpFn;

/** Decodificador do Node (o `ImageDecode` do navegador é `decode.ts`). */
export const sharpDecode: ImageDecode = async (bytes, kind, maxSide): Promise<DecodedImage> => {
  const opts = kind === 'svg' ? { density: 72 } : { failOn: 'none' };
  const meta = await sharp(bytes, opts).rotate().metadata();
  const natural = { w: meta.autoOrient?.width ?? meta.width ?? 0, h: meta.autoOrient?.height ?? meta.height ?? 0 };
  const ds = decodeSize(natural, maxSide);
  const { data, info } = await sharp(bytes, opts)
    .rotate()
    .resize(ds.w, ds.h, { fit: 'fill' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { pixels: { data: new Uint8Array(data), w: info.width, h: info.height }, natural };
};

/** Desenho de SVG pelo `sharp` (o `RasterizeSvg` do navegador é `decode.ts`). */
export const sharpRasterize: RasterizeSvg = async (svg, w, h) =>
  new Uint8Array(await sharp(svg, { density: 72 }).resize(w, h, { fit: 'fill' }).png().toBuffer());

export { assetIdOf };

/** RNG com semente (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface ArtOptions {
  /** Gira os matizes de TODAS as cores (a mesma arte em outra cor — "não é a mesma"). */
  hueShift?: number;
  /** Troca a cor da forma de CIMA (um detalhe — a roupa, o olho — "não é a mesma"); o valor escolhe a cor nova. */
  recolorShape?: number;
  /** Fundo transparente (sprite) em vez do degradê. */
  transparent?: boolean;
  /**
   * SILHUETA: todas as formas desta cor (contorno também), fundo transparente, sem brilho — como as silhuetas pretas
   * de personagens do SUB, em que a cor não diz nada e só a FORMA separa um personagem do outro.
   */
  silhouette?: string;
  /** Tira a MENOR forma (outra pose: o braço que não está lá). */
  dropSmallest?: boolean;
  /** Move a MENOR forma por esta fração do lado menor (outra pose: o braço em outro lugar). */
  moveSmallest?: number;
  /** Desenha um "rosto" (olhos + boca, ≈ 1 % da área) no alto: 0, 1 ou 2 são EXPRESSÕES diferentes. */
  face?: number;
}

const hsl = (h: number, s: number, l: number): string => `hsl(${((h % 360) + 360) % 360.0}, ${s}%, ${l}%)`;

/** Olhos + boca no alto do desenho (≈ 1 % da área): `kind` 0, 1 e 2 são expressões diferentes. */
function faceSvg(w: number, h: number, kind: number): string {
  const cx = w * 0.5;
  const cy = h * 0.3;
  const s = Math.min(w, h);
  const stroke = `stroke="#1d1a4a" stroke-width="${(0.008 * s).toFixed(1)}"`;
  const eyes =
    kind === 1
      ? `<rect x="${cx - 0.12 * s}" y="${cy - 0.01 * s}" width="${0.08 * s}" height="${0.02 * s}" fill="#1d1a4a"/><rect x="${cx + 0.04 * s}" y="${cy - 0.01 * s}" width="${0.08 * s}" height="${0.02 * s}" fill="#1d1a4a"/>`
      : `<circle cx="${cx - 0.08 * s}" cy="${cy}" r="${0.035 * s}" fill="#ffffff" ${stroke}/><circle cx="${cx + 0.08 * s}" cy="${cy}" r="${0.035 * s}" fill="#ffffff" ${stroke}/><circle cx="${cx - 0.08 * s}" cy="${cy}" r="${0.015 * s}" fill="#111"/><circle cx="${cx + 0.08 * s}" cy="${cy}" r="${0.015 * s}" fill="#111"/>`;
  const mouth =
    kind === 2
      ? `<ellipse cx="${cx}" cy="${cy + 0.1 * s}" rx="${0.05 * s}" ry="${0.035 * s}" fill="#7a1010" ${stroke}/>`
      : `<path d="M ${cx - 0.06 * s} ${cy + 0.09 * s} Q ${cx} ${cy + (kind === 0 ? 0.14 : 0.05) * s} ${cx + 0.06 * s} ${cy + 0.09 * s}" fill="none" ${stroke}/>`;
  return eyes + mouth;
}

/**
 * Arte sintética `w × h` (SVG): fundo em degradê (ou transparente), 9–14 formas com contorno escuro grosso (como os
 * desenhos dos jogos) e um brilho. A mesma `seed` = o mesmo desenho em qualquer tamanho (as opções não mudam a
 * sequência de números da semente).
 */
export function artSvg(seed: number, w: number, h: number, o: ArtOptions = {}): string {
  const r = rng(seed);
  const hue0 = r() * 360 + (o.hueShift ?? 0);
  const shapes: { s: number; cx: number; cy: number; draw: (cx: number, cy: number, fill: string) => string }[] = [];
  const fills: string[] = [];
  const n = 9 + Math.floor(r() * 6);
  const strokeW = (0.012 * Math.min(w, h)).toFixed(2);
  for (let i = 0; i < n; i++) {
    let hue = hue0 + r() * 220;
    // a forma de CIMA (as de baixo podem estar cobertas — a troca não apareceria); o valor muda o quanto o matiz gira
    if (o.recolorShape !== undefined && i === n - 1) hue += 120 + (o.recolorShape % 3) * 40;
    fills.push(hsl(hue, 55 + r() * 40, 35 + r() * 40));
    const cx = (0.1 + r() * 0.8) * w;
    const cy = (0.1 + r() * 0.8) * h;
    const s = (0.08 + r() * 0.22) * Math.min(w, h);
    const stroke = `stroke="${o.silhouette ?? '#1d1a4a'}" stroke-width="${strokeW}"`;
    const kind = Math.floor(r() * 3);
    if (kind === 0) {
      const ry = s * (0.6 + r() * 0.8);
      shapes.push({
        s,
        cx,
        cy,
        draw: (x, y, f) => `<ellipse cx="${x}" cy="${y}" rx="${s}" ry="${ry}" fill="${f}" ${stroke}/>`,
      });
    } else if (kind === 1)
      shapes.push({
        s,
        cx,
        cy,
        draw: (x, y, f) =>
          `<rect x="${x - s}" y="${y - s * 0.7}" width="${2 * s}" height="${1.4 * s}" rx="${s * 0.3}" fill="${f}" ${stroke}/>`,
      });
    else {
      const k = 3 + Math.floor(r() * 3);
      const angles = Array.from({ length: k }, (_, j) => (j / k) * Math.PI * 2 + r() * 0.5);
      shapes.push({
        s,
        cx,
        cy,
        draw: (x, y, f) =>
          `<polygon points="${angles.map((a) => `${(x + Math.cos(a) * s).toFixed(1)},${(y + Math.sin(a) * s).toFixed(1)}`).join(' ')}" fill="${f}" ${stroke}/>`,
      });
    }
  }
  const smallest = shapes.reduce((m, sh, i) => (sh.s < (shapes[m] as (typeof shapes)[number]).s ? i : m), 0);
  const body = shapes
    .map((sh, i) => {
      if (i === smallest && o.dropSmallest) return '';
      const d = i === smallest && o.moveSmallest ? o.moveSmallest * Math.min(w, h) : 0;
      return sh.draw(sh.cx + d, sh.cy + d, o.silhouette ?? (fills[i] as string));
    })
    .join('');
  const bg =
    o.transparent || o.silhouette
      ? ''
      : `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${hsl(hue0 + 40, 60, 80)}"/><stop offset="1" stop-color="${hsl(hue0 + 90, 50, 45)}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`;
  const shine = o.silhouette
    ? ''
    : `<ellipse cx="${w * 0.3}" cy="${h * 0.2}" rx="${w * 0.08}" ry="${h * 0.04}" fill="#fff" fill-opacity="0.6"/>`;
  const face = o.face !== undefined ? faceSvg(w, h, o.face) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}${body}${shine}${face}</svg>`;
}

/** A arte desenhada como PNG (`w × h`). */
export async function artPng(seed: number, w: number, h: number, o: ArtOptions = {}): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp(Buffer.from(artSvg(seed, w, h, o)))
      .png()
      .toBuffer(),
  );
}

export interface Derive {
  /** Lado maior da versão derivada (px). */
  side: number;
  /** Corte em frações de cada lado (o "levemente cortada"). */
  crop?: { l?: number; t?: number; r?: number; b?: number };
  /** Formato da recompressão. */
  format?: 'png' | 'jpeg' | 'webp';
  quality?: number;
}

/** Versão DERIVADA de uma imagem (cortada, reduzida, recomprimida) — o que o jogo tem. */
export async function derive(src: Uint8Array, d: Derive): Promise<Uint8Array> {
  const meta = await sharp(src).metadata();
  const W = meta.width ?? 1;
  const H = meta.height ?? 1;
  const l = Math.round(W * (d.crop?.l ?? 0));
  const t = Math.round(H * (d.crop?.t ?? 0));
  const cw = W - l - Math.round(W * (d.crop?.r ?? 0));
  const ch = H - t - Math.round(H * (d.crop?.b ?? 0));
  const s = d.side / Math.max(cw, ch);
  let img = sharp(src)
    .extract({ left: l, top: t, width: cw, height: ch })
    .resize(Math.round(cw * s), Math.round(ch * s));
  if (d.format === 'jpeg') img = img.flatten({ background: '#ffffff' }).jpeg({ quality: d.quality ?? 70 });
  else if (d.format === 'webp') img = img.webp({ quality: d.quality ?? 70 });
  else img = img.png();
  return new Uint8Array(await img.toBuffer());
}

// ---------------------------------------------------------------------------
// .pptx sintético
// ---------------------------------------------------------------------------

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image';
const SVG_EXT = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}';
const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

/**
 * Um `.pptx` mínimo (só o que a troca lê): um slide com uma imagem COM versão vetorial (PNG + SVG), uma só raster, e mídia solta —
 * `image1.png` + `image2.svg` (par), `image3.jpeg` (só raster), `image6.png` (o SVG da relação não existe).
 */
export function syntheticPptx(media: Record<string, Uint8Array>): Uint8Array {
  const slide = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld ${NS}><p:cSld><p:spTree>
<p:pic><p:blipFill><a:blip r:embed="rId2"><a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId3"/></a:ext></a:extLst></a:blip></p:blipFill></p:pic>
<p:pic><p:blipFill><a:blip r:embed="rId4"/></p:blipFill></p:pic>
<p:sp><p:spPr><a:blipFill><a:blip r:embed="rId5" cstate="print"><a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rId9"/></a:ext></a:extLst></a:blip></a:blipFill></p:spPr></p:sp>
</p:spTree></p:cSld></p:sld>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId2" Type="${REL}" Target="../media/image1.png"/>
<Relationship Id="rId3" Type="${REL}" Target="../media/image2.svg"/>
<Relationship Id="rId4" Type="${REL}" Target="../media/image3.jpeg"/>
<Relationship Id="rId5" Type="${REL}" Target="../media/image6.png"/>
<Relationship Id="rId8" Type="http://x/hyperlink" Target="https://exemplo.invalido/" TargetMode="External"/>
</Relationships>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    ),
    'ppt/slides/slide1.xml': strToU8(slide),
    'ppt/slides/_rels/slide1.xml.rels': strToU8(rels),
  };
  for (const [name, bytes] of Object.entries(media)) files[`ppt/media/${name}`] = bytes;
  return zipSync(files, { level: 1, mtime: new Date('2026-01-01T00:00:00Z') });
}

// ---------------------------------------------------------------------------
// Projeto sintético com imagens de verdade
// ---------------------------------------------------------------------------

/** Uma imagem do projeto: os bytes e a entrada do manifesto (como o "Alterar Imagem" monta). */
export interface ProjectImage {
  readonly id: AssetId;
  readonly entry: AssetEntry;
  readonly bytes: Uint8Array;
}

export async function projectImage(bytes: Uint8Array, name: string): Promise<ProjectImage> {
  const m = await mediaEntry(bytes, name, { file: name }, assetIdOf);
  return { id: m.id, entry: m.entry, bytes };
}

/** Objeto imagem `w × h` pt em `(x, y)`. */
export function imageObject(id: string, asset: AssetId, x: number, y: number, w: number, h: number): ImageObject {
  return { id, name: id.split('/')[1] ?? id, kind: 'image', x, y, w, h, image: { asset } };
}

/** Projeto de 1 capítulo e 1 seção com os slides e as imagens dados (todas carregadas). */
export function imageProject(images: readonly ProjectImage[], slides: readonly Slide[]): EditorDoc {
  const project = emptyProject('artes', 'Artes', 'c', slides[0]?.id ?? 'c.s1');
  project.chapters[0]?.sections.push({
    id: 'main',
    title: 'Principal',
    file: 'chapters/c/main.json',
    slides: slides.map((s) => s.id),
  });
  for (const im of images) project.assets[im.id] = im.entry;
  const file: SectionFile = { format: 'novelo/1', chapter: 'c', section: 'main', slides: [...slides] };
  return createDoc(project, [file]);
}

/** Slide com fundo branco e os objetos dados. */
export function slideWith(id: string, objects: Slide['objects'], background?: Slide['background']): Slide {
  return { ...emptySlide(id), background: background ?? { type: 'solid', color: '#FFFFFF' }, objects: [...objects] };
}

/**
 * `.pptx` com a mídia dada e os pares raster + SVG (`asvg:svgBlip`) declarados num slide; a outra mídia fica solta
 * em `ppt/media/` (como a de um PowerPoint de artes que nem está num slide).
 */
export function pptxWith(
  media: Record<string, Uint8Array>,
  pairs: readonly (readonly [string, string])[] = [],
): Uint8Array {
  const rels: string[] = [];
  const pics: string[] = [];
  pairs.forEach(([raster, svg], i) => {
    rels.push(`<Relationship Id="rR${i}" Type="${REL}" Target="../media/${raster}"/>`);
    rels.push(`<Relationship Id="rS${i}" Type="${REL}" Target="../media/${svg}"/>`);
    pics.push(
      `<p:pic><p:blipFill><a:blip r:embed="rR${i}"><a:extLst><a:ext uri="${SVG_EXT}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="rS${i}"/></a:ext></a:extLst></a:blip></p:blipFill></p:pic>`,
    );
  });
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
    ),
    'ppt/slides/slide1.xml': strToU8(
      `<?xml version="1.0"?><p:sld ${NS}><p:cSld><p:spTree>${pics.join('')}</p:spTree></p:cSld></p:sld>`,
    ),
    'ppt/slides/_rels/slide1.xml.rels': strToU8(
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`,
    ),
  };
  for (const [name, bytes] of Object.entries(media)) files[`ppt/media/${name}`] = bytes;
  return zipSync(files, { level: 1, mtime: new Date('2026-01-01T00:00:00Z') });
}
