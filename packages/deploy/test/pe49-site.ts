/**
 * Apoio dos testes da trilha PACKER (PE48–PE50): site VNbobo SINTÉTICO "já construído" (nada real — CLAUDE.md #3:
 * capítulos `cap1`…, personagens `ana`/`beto`, imagens = bytes de ruído com semente — o deploy não decodifica) e a
 * conta do "Baixar capítulo" por asset (`builtFileFetchPath`, a mesma do plano do player com pacotes).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import {
  builtFileFetchPath,
  collectAssetIds,
  createSlideResolver,
  type BuildManifest,
  type BuiltFile,
  type Project,
  type Slide,
} from '@vnbobo/format';
import { PACK_READER_MARKER } from '../src/config.ts';
import { driverFor } from '../src/driver.ts';
import type { DeployPlan, ItchZipTarget, ZipTarget } from '../src/types.ts';
import { testDeployContext } from '../testing/index.ts';
import { tempDir, write } from './helpers.ts';

export const sha = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

/** Bytes pseudoaleatórios com semente (o "conteúdo" de uma imagem sintética). */
export function noise(seed: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  let s = (seed * 2654435761 + 1) >>> 0;
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = s >> 16;
  }
  return out;
}

/** Id de asset sintético (16 hex). */
export const aid = (n: number): string => (0xc0de00000000 + n).toString(16).padStart(16, '0');

/** O layout `fala` da fixture SINTÉTICA `vn` do formato (vaga de retrato à esquerda e à direita). */
export function falaLayout(): unknown {
  const vn = JSON.parse(
    readFileSync(join(import.meta.dirname, '..', '..', 'format', 'fixtures', 'vn', 'project.json'), 'utf8'),
  ) as { layouts: { id: string }[] };
  return vn.layouts.find((l) => l.id === 'fala');
}

export interface SynthSlide {
  readonly id: string;
  /** Assets mostrados como objetos de imagem. */
  readonly images?: readonly string[];
  /** Fala (layout `fala`): personagem e expressão. */
  readonly line?: { readonly speaker: string; readonly expression?: string };
  /** Campos extras do slide (ex. `module`). */
  readonly extra?: Record<string, unknown>;
}

export interface SynthSiteSpec {
  /** Capítulos → seções → slides (ordem do projeto). */
  readonly chapters: readonly {
    readonly id: string;
    readonly kind?: string;
    readonly sections: readonly { readonly id: string; readonly slides: readonly SynthSlide[] }[];
  }[];
  /** Imagens do projeto: id → bytes (e o mime; padrão webp). */
  readonly images: Readonly<Record<string, number | { readonly bytes: number; readonly mime: string }>>;
  readonly characters?: readonly unknown[];
  readonly player?: unknown;
  /** Tabelas (nome → JSON) publicadas em `game/data/<nome>.json`. */
  readonly tables?: Readonly<Record<string, unknown>>;
  /** Arquivos extras do site (caminho → conteúdo), ex. muitos JSON para chegar perto do limite. */
  readonly extra?: Readonly<Record<string, string>>;
}

export interface SynthSite {
  readonly dir: string;
  readonly manifest: BuildManifest;
  readonly project: Project;
}

export function makeSynthSite(spec: SynthSiteSpec): SynthSite {
  const dir = join(tempDir('vnbobo-packer-'), 'site');
  const assets: Record<string, unknown> = {};
  const images: Record<string, BuiltFile> = {};
  let seed = 1;
  for (const [id, v] of Object.entries(spec.images)) {
    const bytes = typeof v === 'number' ? v : v.bytes;
    const mime = typeof v === 'number' ? 'image/webp' : v.mime;
    const ext = mime.split('/')[1] === 'svg+xml' ? 'svg' : (mime.split('/')[1] as string);
    const data = noise(seed++, bytes);
    const file = `media/${id}.${sha(data).slice(0, 8)}.${ext}`;
    write(dir, `game/${file}`, data);
    assets[id] = { kind: 'image', mime, file: `assets/${id}.${ext}`, bytes, w: 64, h: 64 };
    images[id] = { file, mime, bytes, w: 64, h: 64 };
  }
  const sections: Record<string, string[]> = {};
  const chapters = spec.chapters.map((ch) => ({
    id: ch.id,
    title: ch.id,
    start: ch.sections[0]?.slides[0]?.id,
    kind: ch.kind ?? 'story',
    onEnd: 'endShow',
    sections: ch.sections.map((sec) => {
      const slides: Slide[] = sec.slides.map((s) => {
        const slide: Record<string, unknown> = {
          id: s.id,
          hidden: false,
          background: { type: 'solid', color: '#202830' },
          objects: (s.images ?? []).map((a, k) => ({
            id: `${s.id}/${k + 1}`,
            name: `Imagem ${k + 1}`,
            kind: 'image',
            x: 10 + k * 70,
            y: 10,
            w: 64,
            h: 64,
            image: { asset: a },
          })),
          advance: { onClick: true },
          ...(s.extra ?? {}),
        };
        if (s.line) {
          slide['layout'] = 'fala';
          slide['line'] = {
            speaker: s.line.speaker,
            runs: [{ text: 'Fala sintética.' }],
            ...(s.line.expression ? { expression: s.line.expression } : {}),
          };
        }
        return slide as unknown as Slide;
      });
      const text = JSON.stringify({ format: 'novelo-section/1', chapter: ch.id, section: sec.id, slides });
      const file = `chapters/${ch.id}/${sec.id}.0.${sha(text).slice(0, 8)}.json`;
      write(dir, `game/${file}`, text);
      sections[`${ch.id}/${sec.id}`] = [file];
      return { id: sec.id, title: sec.id, file: `chapters/${ch.id}/${sec.id}.json`, slides: slides.map((x) => x.id) };
    }),
  }));
  const tables: Record<string, string> = {};
  for (const [name, json] of Object.entries(spec.tables ?? {})) {
    tables[name] = `data/${name}.json`;
    write(dir, `game/data/${name}.json`, JSON.stringify(json));
  }
  const project = {
    format: 'novelo/1',
    id: 'demo',
    title: 'Demo',
    stage: { w: 960, h: 540 },
    start: chapters[0]?.start,
    assets,
    chapters,
    characters: spec.characters ?? [],
    layouts: [falaLayout()],
    player: spec.player ?? {},
  } as unknown as Project;
  write(dir, 'game/project.json', JSON.stringify(project));
  write(dir, 'game/fonts/fonts.css', '/* sem fontes */');
  write(dir, 'index.html', '<!doctype html><title>Demo</title>');
  write(dir, 'sw.js', '// sw');
  write(dir, 'assets/index-abc123.js', `const leitor = "${PACK_READER_MARKER}";`);
  for (const [p, c] of Object.entries(spec.extra ?? {})) write(dir, p, c);
  const manifest = {
    format: 'novelo-build/1',
    projectId: 'demo',
    builtAt: '2026-10-31T12:00:00.000Z',
    engineVersion: '0.0.0',
    images,
    media: {},
    fontsCss: 'fonts/fonts.css',
    sections,
    chunkSlides: 1000,
    tables,
    totalBytes: 0,
  } as unknown as BuildManifest;
  write(dir, 'game/build.json', JSON.stringify(manifest));
  return { dir, manifest, project };
}

/** Gera o pacote (itch ou .zip) e devolve o plano, o resultado, os eventos e as entradas do zip. */
export async function packSite(
  kind: 'itch-zip' | 'zip',
  siteDir: string,
  outFile: string,
  packMedia?: ItchZipTarget['packMedia'],
) {
  const ctx = testDeployContext();
  const d = driverFor(kind);
  const target: ItchZipTarget | ZipTarget =
    kind === 'itch-zip' ? { id: 'itch', kind, ...(packMedia ? { packMedia } : {}) } : { id: 'zip', kind };
  const input = { target, projectId: 'demo', siteDir, hideFromSearch: true, outFile };
  const plan: DeployPlan = await d.plan(input as never, ctx);
  const res = await d.commit(plan, input as never, ctx, ctx.collect);
  const zip = unzipSync(readFileSync(res.output?.file as string));
  const packed = JSON.parse(Buffer.from(zip['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
  return { plan, res, ctx, zip, packed };
}

/**
 * "Baixar capítulo" com pacotes, pela conta do plano do player (por asset → `builtFileFetchPath`): os bytes pedidos,
 * os bytes das mesmas imagens soltas, os pacotes pedidos e quantos deles trazem imagem que o capítulo não usa.
 */
export function chapterDownload(
  site: SynthSite,
  packed: BuildManifest,
  chapter: string,
): { packedBytes: number; looseBytes: number; overheadPct: number; packs: number; foreignPacks: number } {
  const used = usedAssets(site, chapter);
  const fetches = new Map<string, number>();
  let looseBytes = 0;
  const usedFiles = new Set<string>();
  for (const [key, b] of Object.entries(packed.images)) {
    if (!used.has(key.slice(0, 16))) continue;
    usedFiles.add(b.file);
    looseBytes += b.bytes;
    const path = builtFileFetchPath(b);
    fetches.set(path, b.pack ? (packed.packs?.[path]?.bytes ?? 0) : b.bytes);
  }
  const packedBytes = [...fetches.values()].reduce((s, n) => s + n, 0);
  const packPaths = [...fetches.keys()].filter((p) => packed.packs?.[p]);
  let foreignPacks = 0;
  for (const p of packPaths)
    if (Object.values(packed.images).some((b) => b.pack?.file === p && !usedFiles.has(b.file))) foreignPacks++;
  return {
    packedBytes,
    looseBytes,
    overheadPct: looseBytes ? +((packedBytes / looseBytes - 1) * 100).toFixed(2) : 0,
    packs: packPaths.length,
    foreignPacks,
  };
}

/** Assets citados pelos slides resolvidos de um capítulo. */
export function usedAssets(site: SynthSite, chapter: string): Set<string> {
  const byId = new Map<string, Slide>();
  for (const files of Object.values(site.manifest.sections))
    for (const f of files) {
      const j = JSON.parse(readFileSync(join(site.dir, 'game', f), 'utf8')) as { slides: Slide[] };
      for (const s of j.slides) byId.set(s.id, s);
    }
  const resolver = createSlideResolver((id) => byId.get(id));
  const out = new Set<string>();
  const ch = site.project.chapters.find((c) => c.id === chapter);
  for (const sec of ch?.sections ?? [])
    for (const id of sec.slides) for (const a of collectAssetIds(resolver.resolve(site.project, id).slide)) out.add(a);
  return out;
}

/** Os assets que um slide (resolvido) cita → os pacotes que o `prepare` dele pede. */
export function slidePacks(site: SynthSite, packed: BuildManifest, slideId: string): Set<string> {
  const byId = new Map<string, Slide>();
  for (const files of Object.values(site.manifest.sections))
    for (const f of files) {
      const j = JSON.parse(readFileSync(join(site.dir, 'game', f), 'utf8')) as { slides: Slide[] };
      for (const s of j.slides) byId.set(s.id, s);
    }
  const r = createSlideResolver((id) => byId.get(id)).resolve(site.project, slideId).slide;
  const out = new Set<string>();
  for (const a of collectAssetIds(r)) {
    const p = packed.images[a]?.pack?.file;
    if (p) out.add(p);
  }
  return out;
}
