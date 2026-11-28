/**
 * MEDIÇÃO do pipeline de assets nos jogos ORIGINAIS (máquina do Erick; dados em `local/`).
 *
 *   node packages/assets/scripts/measure-originals.ts [jogo] [--only menu,ep1] [--fresh] [--cache <dir>]
 *
 * - Lê `local/games.json`; abre cada .pptm/.ppsm SOMENTE LEITURA (leitor de ZIP do importador,
 *   `fs.open(..., 'r')`) — nada é escrito perto dos originais.
 * - Faz o papel do importador só no que o pipeline precisa: imagens usadas por slide (e pelos
 *   layouts/mestres usados), com o maior tamanho exibido (caixa × escala dos grupos, recorte,
 *   inserções, ladrilho com DPI), `colorOps` do `a:blip` e a mídia embutida (áudio/vídeo).
 *   Cores do duotom: resolução SIMPLIFICADA do tema (só para a medição — a de verdade é da T02).
 * - Monta um projeto sintético e roda o `buildAssets` REAL duas vezes (2ª = cache), com o cache em
 *   `local/.cache/assets-measure/cache` (`--fresh` apaga antes) e a saída em
 *   `local/.cache/assets-measure/<jogo>/game`. Relatório: `local/.cache/assets-measure/<jogo>/report.json`.
 * Nada de conteúdo dos jogos sai de `local/`: o relatório só tem números, hashes e nomes de parte.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { basename, join, resolve } from 'node:path';
import type { AssetEntry, ColorOp, ImageRef, Insets, Project, SectionFile, Slide } from '@vnbobo/format';
import sharp from 'sharp';
import { fileByteSource, relsPartOf, resolvePartTarget, ZipReader } from '../../importer/src/pkg/zip.ts';
import {
  NS,
  attr,
  child,
  children,
  descendants,
  elements,
  elementsResolved,
  parseXml,
  type XElement,
} from '../../importer/src/pkg/xml.ts';
import { buildAssets, effectiveFrameDelay, probeAsset, readImageHeader, type AssetBuildResult } from '../src/index.ts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const LOCAL = join(ROOT, 'local');
const EMU_PER_PT = 12700;

interface CatalogSource {
  chapter: string;
  file: string;
}
interface CatalogGame {
  title: string;
  sources: CatalogSource[];
}

// ---------------------------------------------------------------------------
// Cores (simplificado: só para o duotom e o clrChange da medição)
// ---------------------------------------------------------------------------

type Rgba = [number, number, number, number];
const PRESET: Record<string, Rgba> = {
  black: [0, 0, 0, 255],
  white: [255, 255, 255, 255],
  red: [255, 0, 0, 255],
  green: [0, 128, 0, 255],
  blue: [0, 0, 255, 255],
  yellow: [255, 255, 0, 255],
};

function hexToRgba(hex: string): Rgba {
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16), 255];
}
function toHex(c: Rgba): string {
  const h = (v: number): string =>
    Math.max(0, Math.min(255, Math.round(v)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${h(c[0])}${h(c[1])}${h(c[2])}${c[3] < 255 ? h(c[3]) : ''}`;
}
function rgbToHsl([r, g, b]: Rgba): [number, number, number] {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h: number, s: number, l: number, a: number): Rgba {
  if (s === 0) return [l * 255, l * 255, l * 255, a];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const f = (t: number): number => {
    let x = t;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255, a];
}

function resolveColor(el: XElement | undefined, scheme: Record<string, string>): Rgba | null {
  if (!el) return null;
  let c: Rgba | null = null;
  const val = attr(el, 'val') ?? '';
  if (el.local === 'srgbClr') c = hexToRgba(val);
  else if (el.local === 'prstClr') c = PRESET[val] ?? [0, 0, 0, 255];
  else if (el.local === 'sysClr') c = hexToRgba(attr(el, 'lastClr') ?? '000000');
  else if (el.local === 'schemeClr') {
    const map: Record<string, string> = { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2' };
    c = hexToRgba(scheme[map[val] ?? val] ?? '000000');
  }
  if (!c) return null;
  for (const m of elements(el)) {
    const v = Number(attr(m, 'val') ?? '0') / 100000;
    if (m.local === 'tint')
      c = [c[0] + (255 - c[0]) * (1 - v), c[1] + (255 - c[1]) * (1 - v), c[2] + (255 - c[2]) * (1 - v), c[3]];
    else if (m.local === 'shade') c = [c[0] * v, c[1] * v, c[2] * v, c[3]];
    else if (m.local === 'alpha') c = [c[0], c[1], c[2], 255 * v];
    else if (m.local === 'satMod' || m.local === 'lumMod' || m.local === 'lumOff') {
      const [h, s, l] = rgbToHsl(c);
      if (m.local === 'satMod') c = hslToRgb(h, Math.min(1, s * v), l, c[3]);
      else if (m.local === 'lumMod') c = hslToRgb(h, s, Math.min(1, l * v), c[3]);
      else c = hslToRgb(h, s, Math.min(1, l + v), c[3]);
    }
  }
  return c;
}

function colorOpsOf(blip: XElement, scheme: Record<string, string>): ColorOp[] {
  const ops: ColorOp[] = [];
  for (const e of elements(blip)) {
    if (e.local === 'clrChange') {
      const from = resolveColor(elements(child(e, NS.a, 'clrFrom') ?? e)[0], scheme);
      const to = resolveColor(elements(child(e, NS.a, 'clrTo') ?? e)[0], scheme);
      if (from && to) ops.push({ op: 'clrChange', from: toHex(from), to: toHex(to) });
    } else if (e.local === 'duotone') {
      const [d, l] = elements(e).map((x) => resolveColor(x, scheme));
      if (d && l) ops.push({ op: 'duotone', dark: toHex(d), light: toHex(l) });
    } else if (e.local === 'grayscl') ops.push({ op: 'grayscale' });
    else if (e.local === 'biLevel')
      ops.push({ op: 'biLevel', threshold: Number(attr(e, 'thresh') ?? '50000') / 100000 });
    else if (e.local === 'lum') {
      const bright = Number(attr(e, 'bright') ?? '0') / 100000;
      const contrast = Number(attr(e, 'contrast') ?? '0') / 100000;
      if (bright || contrast) ops.push({ op: 'lum', bright, contrast });
    }
  }
  return ops;
}

// ---------------------------------------------------------------------------
// Pacote
// ---------------------------------------------------------------------------

interface Rel {
  type: string;
  target: string;
  external: boolean;
}

class Pkg {
  readonly zip: ZipReader;
  readonly file: string;
  private relsCache = new Map<string, Map<string, Rel>>();
  private xmlCache = new Map<string, XElement>();
  constructor(zip: ZipReader, file: string) {
    this.zip = zip;
    this.file = file;
  }
  async xml(part: string): Promise<XElement> {
    let x = this.xmlCache.get(part);
    if (!x) {
      x = parseXml(await this.zip.read(part));
      if (!part.startsWith('ppt/slides/')) this.xmlCache.set(part, x);
    }
    return x;
  }
  async rels(part: string): Promise<Map<string, Rel>> {
    let m = this.relsCache.get(part);
    if (m) return m;
    m = new Map();
    const rp = relsPartOf(part);
    if (this.zip.has(rp)) {
      for (const r of children(await this.xml(rp), NS.pkgRels, 'Relationship')) {
        const external = attr(r, 'TargetMode') === 'External';
        const target = attr(r, 'Target') ?? '';
        m.set(attr(r, 'Id') ?? '', {
          type: attr(r, 'Type') ?? '',
          target: external ? target : resolvePartTarget(part, target),
          external,
        });
      }
    }
    this.relsCache.set(part, m);
    return m;
  }
}

// ---------------------------------------------------------------------------
// Coleta
// ---------------------------------------------------------------------------

interface AssetRef {
  pkg: Pkg;
  part: string;
}

interface Collected {
  assets: Map<string, AssetRef & { bytes: number; chapters: Set<string> }>;
  idOf: Map<string, string>; // `${file}|${part}` → id
}

async function assetId(c: Collected, pkg: Pkg, part: string, chapter: string): Promise<string | null> {
  const k = `${pkg.file}|${part}`;
  let id = c.idOf.get(k);
  if (!id) {
    if (!pkg.zip.has(part)) return null;
    const bytes = await pkg.zip.read(part);
    id = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    c.idOf.set(k, id);
    if (!c.assets.has(id)) c.assets.set(id, { pkg, part, bytes: bytes.length, chapters: new Set() });
  }
  c.assets.get(id)?.chapters.add(chapter);
  return id;
}

interface Xfrm {
  x: number;
  y: number;
  w: number;
  h: number;
}

function xfrmOf(x: XElement | undefined): Xfrm | null {
  const off = child(x, NS.a, 'off');
  const ext = child(x, NS.a, 'ext');
  if (!ext) return null;
  return {
    x: Number(attr(off, 'x') ?? '0') / EMU_PER_PT,
    y: Number(attr(off, 'y') ?? '0') / EMU_PER_PT,
    w: Number(attr(ext, 'cx') ?? '0') / EMU_PER_PT,
    h: Number(attr(ext, 'cy') ?? '0') / EMU_PER_PT,
  };
}

function insetsOf(el: XElement | undefined): Insets | undefined {
  if (!el) return undefined;
  const v = (k: string): number => Number(attr(el, k) ?? '0') / 100000;
  const r = { l: v('l'), t: v('t'), r: v('r'), b: v('b') };
  return r.l || r.t || r.r || r.b ? r : undefined;
}

interface Walker {
  c: Collected;
  pkg: Pkg;
  part: string;
  chapter: string;
  scheme: Record<string, string>;
  stage: { w: number; h: number };
  objects: unknown[];
  n: number;
}

async function imageRefOf(wk: Walker, blipFill: XElement): Promise<{ ref: ImageRef; tile?: XElement } | null> {
  const blip = child(blipFill, NS.a, 'blip');
  const rid = attr(blip, 'embed', NS.r);
  if (!blip || !rid) return null;
  const rel = (await wk.pkg.rels(wk.part)).get(rid);
  if (!rel || rel.external) return null;
  const id = await assetId(wk.c, wk.pkg, rel.target, wk.chapter);
  if (!id) return null;
  const ref: ImageRef = { asset: id };
  const crop = insetsOf(child(blipFill, NS.a, 'srcRect'));
  if (crop) ref.crop = crop;
  const ops = colorOpsOf(blip, wk.scheme);
  if (ops.length) ref.colorOps = ops;
  const tile = child(blipFill, NS.a, 'tile');
  return tile ? { ref, tile } : { ref };
}

async function tileSize(wk: Walker, asset: string, tile: XElement): Promise<{ w: number; h: number }> {
  const a = wk.c.assets.get(asset);
  const head = a ? readImageHeader(await a.pkg.zip.read(a.part)) : null;
  const dx = head?.dpi?.x ?? 96;
  const dy = head?.dpi?.y ?? 96;
  const sx = Number(attr(tile, 'sx') ?? '100000') / 100000;
  const sy = Number(attr(tile, 'sy') ?? '100000') / 100000;
  return { w: (((head?.w ?? 0) * 72) / dx) * sx, h: (((head?.h ?? 0) * 72) / dy) * sy };
}

async function addFill(wk: Walker, blipFill: XElement | undefined, w: number, h: number): Promise<void> {
  if (!blipFill) return;
  const r = await imageRefOf(wk, blipFill);
  if (!r) return;
  const id = `o${wk.n++}`;
  if (r.tile) {
    const t = await tileSize(wk, r.ref.asset, r.tile);
    wk.objects.push({
      id,
      name: id,
      kind: 'shape',
      x: 0,
      y: 0,
      w,
      h,
      geometry: { preset: 'rect' },
      fill: { type: 'image', image: r.ref, mode: 'tile', tile: { w: t.w, h: t.h, offsetX: 0, offsetY: 0 } },
    });
    return;
  }
  const stretch = insetsOf(child(child(blipFill, NS.a, 'stretch'), NS.a, 'fillRect'));
  wk.objects.push({
    id,
    name: id,
    kind: 'image',
    x: 0,
    y: 0,
    w,
    h,
    image: r.ref,
    ...(stretch ? { stretchInsets: stretch } : {}),
  });
}

async function walkTree(wk: Walker, tree: XElement, sx: number, sy: number): Promise<void> {
  for (const el of elementsResolved(tree)) {
    if (el.uri !== NS.p) continue;
    if (el.local === 'grpSp') {
      const gx = child(child(el, NS.p, 'grpSpPr'), NS.a, 'xfrm');
      const ext = xfrmOf(gx);
      const chExt = child(gx, NS.a, 'chExt');
      const cw = Number(attr(chExt, 'cx') ?? '0') / EMU_PER_PT;
      const ch = Number(attr(chExt, 'cy') ?? '0') / EMU_PER_PT;
      const kx = ext && cw ? ext.w / cw : 1;
      const ky = ext && ch ? ext.h / ch : 1;
      await walkTree(wk, el, sx * kx, sy * ky);
      continue;
    }
    if (el.local === 'sp' || el.local === 'pic') {
      const spPr = child(el, NS.p, 'spPr');
      const box = xfrmOf(child(spPr, NS.a, 'xfrm'));
      const w = (box?.w ?? wk.stage.w) * sx;
      const h = (box?.h ?? wk.stage.h) * sy;
      if (el.local === 'pic') await addFill(wk, child(el, NS.p, 'blipFill'), w, h);
      await addFill(wk, child(spPr, NS.a, 'blipFill'), w, h);
      for (const rPr of [...descendants(el, NS.a, 'rPr'), ...descendants(el, NS.a, 'defRPr')])
        await addFill(wk, child(rPr, NS.a, 'blipFill'), w, h);
      continue;
    }
    if (el.local === 'graphicFrame') {
      const box = xfrmOf(child(el, NS.p, 'xfrm'));
      for (const pic of descendants(el, NS.p, 'pic'))
        await addFill(wk, child(pic, NS.p, 'blipFill'), (box?.w ?? wk.stage.w) * sx, (box?.h ?? wk.stage.h) * sy);
    }
  }
}

async function walkPart(wk: Walker): Promise<void> {
  const root = await wk.pkg.xml(wk.part);
  const cSld = child(root, NS.p, 'cSld');
  await addFill(wk, child(child(child(cSld, NS.p, 'bg'), NS.p, 'bgPr'), NS.a, 'blipFill'), wk.stage.w, wk.stage.h);
  const tree = child(cSld, NS.p, 'spTree');
  if (tree) await walkTree(wk, tree, 1, 1);
}

const MEDIA_REL = /\/(audio|video|media)$/;

async function collectSource(
  c: Collected,
  src: CatalogSource,
): Promise<{ pkg: Pkg; slides: Slide[]; stage: { w: number; h: number } }> {
  const zip = await ZipReader.open(await fileByteSource(src.file));
  const pkg = new Pkg(zip, basename(src.file));
  const pres = await pkg.xml('ppt/presentation.xml');
  const sz = child(pres, NS.p, 'sldSz');
  const stage = {
    w: Number(attr(sz, 'cx') ?? '12192000') / EMU_PER_PT,
    h: Number(attr(sz, 'cy') ?? '6858000') / EMU_PER_PT,
  };
  const presRels = await pkg.rels('ppt/presentation.xml');
  const slideParts = children(child(pres, NS.p, 'sldIdLst'), NS.p, 'sldId')
    .map((s) => presRels.get(attr(s, 'id', NS.r) ?? '')?.target)
    .filter((t): t is string => !!t);
  const schemeOf = async (masterPart: string): Promise<Record<string, string>> => {
    const theme = [...(await pkg.rels(masterPart)).values()].find((r) => r.type.endsWith('/theme'));
    const out: Record<string, string> = {};
    if (!theme) return out;
    const cs = child(child(await pkg.xml(theme.target), NS.a, 'themeElements'), NS.a, 'clrScheme');
    for (const e of elements(cs ?? (await pkg.xml(theme.target)))) {
      const col = elements(e)[0];
      if (col?.local === 'srgbClr') out[e.local] = attr(col, 'val') ?? '000000';
      else if (col?.local === 'sysClr') out[e.local] = attr(col, 'lastClr') ?? '000000';
    }
    return out;
  };
  const slides: Slide[] = [];
  const doneLayouts = new Set<string>();
  let index = 0;
  for (const part of slideParts) {
    index++;
    const rels = await pkg.rels(part);
    const layout = [...rels.values()].find((r) => r.type.endsWith('/slideLayout'))?.target;
    const master = layout
      ? [...(await pkg.rels(layout)).values()].find((r) => r.type.endsWith('/slideMaster'))?.target
      : undefined;
    const scheme = master ? await schemeOf(master) : {};
    const objects: unknown[] = [];
    const wk: Walker = { c, pkg, part, chapter: src.chapter, scheme, stage, objects, n: 1 };
    await walkPart(wk);
    // Layout e mestre usados: as imagens deles contam uma vez (no 1º slide que os usa).
    for (const p of [layout, master]) {
      if (!p || doneLayouts.has(p)) continue;
      doneLayouts.add(p);
      wk.part = p;
      await walkPart(wk);
    }
    wk.part = part;
    for (const [, r] of rels) {
      if (r.external || !MEDIA_REL.test(r.type)) continue;
      const id = await assetId(c, pkg, r.target, src.chapter);
      if (id)
        objects.push({
          id: `m${wk.n++}`,
          name: 'm',
          kind: 'media',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          media: { asset: id, type: 'audio' },
        });
    }
    const sid = `${src.chapter}.s${index}`;
    slides.push({
      id: sid,
      hidden: false,
      background: { type: 'none' },
      objects: (objects as { id: string }[]).map((o) => ({ ...o, id: `${sid}/${o.id}` })),
      advance: { onClick: false },
    } as unknown as Slide);
  }
  return { pkg, slides, stage };
}

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

const MB = 1e6;
const mb = (n: number): string => (n / MB).toFixed(2);

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const game = args.find((a) => !a.startsWith('--')) ?? 'subteste';
  const onlyIdx = args.indexOf('--only');
  const only = onlyIdx >= 0 ? new Set((args[onlyIdx + 1] ?? '').split(',')) : null;
  const cacheIdx = args.indexOf('--cache');
  const measureDir = join(LOCAL, '.cache', 'assets-measure');
  const cacheDir = cacheIdx >= 0 ? resolve(args[cacheIdx + 1] ?? '') : join(measureDir, 'cache');
  const outDir = join(measureDir, game);
  const gameDir = join(outDir, 'game');
  if (args.includes('--fresh')) {
    await rm(cacheDir, { recursive: true, force: true });
    await rm(gameDir, { recursive: true, force: true });
  }
  const catalogPath = join(LOCAL, 'games.json');
  if (!existsSync(catalogPath)) throw new Error('local/games.json não encontrado (só na máquina do Erick)');
  const catalog = JSON.parse(await readFile(catalogPath, 'utf8')) as Record<string, CatalogGame>;
  const g = catalog[game];
  if (!g) throw new Error(`jogo desconhecido: ${game}`);
  const sources = g.sources.filter((s) => !only || only.has(s.chapter));

  const t0 = performance.now();
  const c: Collected = { assets: new Map(), idOf: new Map() };
  const sections: SectionFile[] = [];
  const pkgs: Pkg[] = [];
  let stage = { w: 960, h: 540 };
  for (const src of sources) {
    const r = await collectSource(c, src);
    pkgs.push(r.pkg);
    stage = r.stage;
    sections.push({ format: 'novelo/1', chapter: src.chapter, section: 'all', slides: r.slides });
    console.log(`${src.chapter}: ${r.slides.length} slides`);
  }
  const assets: Record<string, AssetEntry> = {};
  for (const [id, a] of c.assets) {
    const bytes = await a.pkg.zip.read(a.part);
    const p = await probeAsset(bytes);
    assets[id] = {
      ...p,
      file: a.part,
      bytes: bytes.length,
      originalName: basename(a.part),
      origin: [{ file: a.pkg.file, part: a.part }],
    } as AssetEntry;
  }
  const tCollect = performance.now() - t0;
  const project = {
    format: 'novelo/1',
    id: game,
    title: g.title,
    stage,
    chapters: [],
    tracks: [],
    fonts: { substitutions: {} },
    assets,
  } as unknown as Project;
  const readAsset = async (id: string): Promise<Uint8Array> => {
    const a = c.assets.get(id);
    if (!a) throw new Error(`asset ${id}`);
    return a.pkg.zip.read(a.part);
  };
  const opts = {
    projectDir: outDir,
    gameDir,
    cacheDir,
    readAsset,
    concurrency: Math.max(2, Math.min(8, availableParallelism() - 1)),
    log: (m: string) => {
      if (!/variantes$/.test(m) || /\d+0{2}\//.test(m)) console.log(m);
    },
  };
  await mkdir(outDir, { recursive: true });
  const t1 = performance.now();
  const run1: AssetBuildResult = await buildAssets(project, sections, opts);
  const ms1 = performance.now() - t1;
  const t2 = performance.now();
  const run2 = await buildAssets(project, sections, { ...opts, log: () => {} });
  const ms2 = performance.now() - t2;

  // ---- números
  const byAsset = new Map<string, number>();
  for (const [key, f] of Object.entries(run1.images)) {
    const asset = key.split('-')[0] as string;
    byAsset.set(asset, (byAsset.get(asset) ?? 0) + f.bytes);
  }
  const imgIds = [...c.assets.keys()].filter((id) => assets[id]?.kind === 'image');
  const isGif = (id: string): boolean => assets[id]?.mime === 'image/gif';
  const sum = (ids: readonly string[], f: (id: string) => number): number => ids.reduce((n, id) => n + f(id), 0);
  const uniqueBytes = (ids: readonly string[]): number => {
    const want = new Set(ids);
    const files = new Map<string, number>();
    for (const [key, f] of Object.entries(run1.images))
      if (want.has(key.split('-')[0] as string)) files.set(f.file, f.bytes);
    return [...files.values()].reduce((n, b) => n + b, 0);
  };
  const perChapter = sources.map((s) => {
    const ids = imgIds.filter((id) => c.assets.get(id)?.chapters.has(s.chapter));
    const media = Object.keys(run1.media).filter((id) => c.assets.get(id)?.chapters.has(s.chapter));
    return {
      chapter: s.chapter,
      images: ids.length,
      sourceMB: +mb(sum(ids, (id) => assets[id]?.bytes ?? 0)),
      outMB: +mb(sum(ids, (id) => byAsset.get(id) ?? 0)),
      mediaMB: +mb(sum(media, (id) => run1.media[id]?.bytes ?? 0)),
    };
  });
  const bmpEp2 = imgIds.filter((id) => assets[id]?.mime === 'image/bmp' && c.assets.get(id)?.chapters.has('ep2'));
  const staticIds = imgIds.filter((id) => !isGif(id));
  const gifIds = imgIds.filter(isGif);
  // GIFs: a animação publicada confere com a de origem (quadros, atrasos, repetição)?
  const gifs = [];
  for (const id of gifIds) {
    const a = c.assets.get(id);
    if (!a) continue;
    const src = await sharp(await a.pkg.zip.read(a.part), { animated: true }).metadata();
    for (const [key, f] of Object.entries(run1.images)) {
      if (key.split('-')[0] !== id) continue;
      const out = await sharp(join(gameDir, f.file), { animated: true }).metadata();
      const srcDelays = (src.delay ?? []).map(effectiveFrameDelay);
      const total = (d: readonly number[]): number => d.reduce((n, x) => n + x, 0);
      gifs.push({
        key,
        source: `${src.width}x${src.pageHeight ?? src.height}`,
        out: `${out.width}x${out.pageHeight ?? out.height}`,
        // o libwebp funde quadros consecutivos IDÊNTICOS (somando os atrasos): menos quadros,
        // mesma duração e a mesma imagem em cada instante
        frames: [src.pages ?? 1, out.pages ?? 1],
        durationMs: [total(srcDelays), total(out.delay ?? [])],
        sameDelays: JSON.stringify(srcDelays) === JSON.stringify(out.delay ?? []),
        loop: [src.loop ?? null, out.loop ?? null],
        sourceKB: Math.round((assets[id]?.bytes ?? 0) / 1024),
        outKB: Math.round(f.bytes / 1024),
      });
    }
  }
  const report = {
    game,
    chapters: sources.map((s) => s.chapter),
    generatedAt: new Date().toISOString(),
    uniqueImages: imgIds.length,
    publishedVariants: run1.report.variants,
    sharedFiles: run1.report.sharedFiles,
    byEncoder: run1.report.byEncoder,
    sourceImagesMB: +mb(sum(imgIds, (id) => assets[id]?.bytes ?? 0)),
    // arquivos publicados (cada um uma vez — variantes idênticas compartilham o arquivo)
    imagesMB: +mb(uniqueBytes(staticIds)),
    gifSourceMB: +mb(sum(gifIds, (id) => assets[id]?.bytes ?? 0)),
    gifWebpMB: +mb(uniqueBytes(gifIds)),
    gifs,
    mediaMB: +mb(run1.report.mediaBytes),
    imagesPlusEmbeddedMediaMB: +mb(run1.report.imageBytes + run1.report.mediaBytes),
    bmpEp2: {
      count: bmpEp2.length,
      sourceMB: +mb(sum(bmpEp2, (id) => assets[id]?.bytes ?? 0)),
      outMB: +mb(uniqueBytes(bmpEp2)),
    },
    skipped: run1.report.skipped.map((s) => ({ ...s, part: c.assets.get(s.asset)?.part })),
    perChapter,
    timing: {
      collectS: +(tCollect / 1000).toFixed(1),
      run1S: +(ms1 / 1000).toFixed(1),
      run1Converted: run1.report.converted,
      run1FromCache: run1.report.fromCache,
      run2S: +(ms2 / 1000).toFixed(1),
      run2FromCache: run2.report.fromCache,
      run2Converted: run2.report.converted,
      run2OverRun1: +(ms2 / ms1).toFixed(3),
    },
    sameManifest: JSON.stringify(run1.images) === JSON.stringify(run2.images),
  };
  await writeFile(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  for (const p of pkgs) await p.zip.close();
}

await main();
