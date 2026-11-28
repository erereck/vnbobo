/**
 * Depois da F8 (PE43) — pacote do itch.io com as imagens AGRUPADAS em pacotes de mídia (`./src/media-packs.ts`).
 * Repro SINTÉTICO do pedido: um site com 1.100 imagens citadas por slides era recusado ("O site tem 1130 arquivos e o
 * itch.io aceita até 1000."); agora cabe em ≤ 1.000 arquivos, sem perder nem mudar um byte de imagem. Nada real: site
 * gerado aqui (bytes aleatórios com semente no lugar das imagens — o deploy não decodifica), nomes `demo`/`cap1`/`cap2`.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, Unzip, UnzipInflate, UnzipPassThrough } from 'fflate';
import { mediaPackIssues, type BuildManifest, type BuiltFile } from '@vnbobo/format';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { PACK_READER_MARKER, PACK_TARGET_BYTES } from '../src/config.ts';
import { driverFor } from '../src/driver.ts';
import type { DeployError } from '../src/errors.ts';
import { planMediaPacks } from '../src/media-packs.ts';
import { isCompressedPath, listSiteFiles } from '../src/site.ts';
import type { DeployPlan, ItchZipTarget } from '../src/types.ts';
import { testDeployContext } from '../testing/index.ts';
import { cleanTemps, recordMeasure, tempDir, write } from './helpers.ts';

vi.setConfig({ testTimeout: 120_000 });
afterAll(cleanTemps);

const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

/** Bytes pseudoaleatórios com semente (o "conteúdo" de uma imagem sintética). */
function noise(seed: number, n: number): Uint8Array {
  const out = new Uint8Array(n);
  let s = seed * 2654435761 + 1;
  for (let i = 0; i < n; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    out[i] = s >> 16;
  }
  return out;
}

const assetId = (i: number): string => (0x1000000000000 + i).toString(16).padStart(16, 'a');

interface SiteSpec {
  /** Imagens citadas por slides. */
  images: number;
  /** Áudios citados por slides. */
  audios?: number;
  /** Imagens por slide. */
  perSlide?: number;
  /** Tamanho de cada imagem (bytes). */
  bytes?: (i: number) => number;
  /** O player do site lê pacotes (padrão sim). */
  reader?: boolean;
}

/**
 * Site VNbobo SINTÉTICO já "construído": `index.html`, `game/project.json` (2 capítulos, o tema cita 1 imagem e um
 * slide de módulo cita 1 imagem num parâmetro), pedaços com os slides, `game/build.json` e `game/media/*`.
 */
function makePackSite(spec: SiteSpec): { dir: string; manifest: BuildManifest } {
  const dir = join(tempDir('vnbobo-pe43-'), 'site');
  const per = spec.perSlide ?? 10;
  const assets: Record<string, unknown> = {};
  const images: Record<string, BuiltFile> = {};
  const media: Record<string, BuiltFile> = {};
  const themeImg = assetId(900_001);
  const moduleImg = assetId(900_002);
  const bigImg = assetId(900_003);
  const extra = [themeImg, moduleImg, bigImg];
  const total = spec.images;
  const addImage = (id: string, i: number, n: number): void => {
    assets[id] = { kind: 'image', mime: 'image/webp', file: `assets/${id}.webp`, bytes: n, w: 8, h: 8 };
    const file = `media/${id}-${sha(noise(i, 8)).slice(0, 8)}.webp`;
    const data = noise(i, n);
    write(dir, `game/${file}`, data);
    images[id] = { file, mime: 'image/webp', bytes: n, w: 8, h: 8 };
  };
  for (let i = 0; i < total; i++) addImage(assetId(i), i, spec.bytes ? spec.bytes(i) : 2000 + (i % 7) * 300);
  addImage(themeImg, 900_001, 1500);
  addImage(moduleImg, 900_002, 1500);
  addImage(bigImg, 900_003, 1024 * 1024 + 10); // ≥ 1 MB: fica solta
  // uma variante de cor do asset 0 (chave `<asset>-<hash16>`): vai junto do asset
  const variantKey = `${assetId(0)}-0123456789abcdef`;
  const vfile = 'media/variante-0.webp';
  write(dir, `game/${vfile}`, noise(777, 1234));
  images[variantKey] = { file: vfile, mime: 'image/webp', bytes: 1234 };
  for (let i = 0; i < (spec.audios ?? 0); i++) {
    const id = assetId(500_000 + i);
    assets[id] = { kind: 'audio', mime: 'audio/mpeg', file: `assets/${id}.mp3`, bytes: 300 };
    const file = `media/${id}.mp3`;
    write(dir, `game/${file}`, noise(500_000 + i, 300));
    media[id] = { file, mime: 'audio/mpeg', bytes: 300 };
  }
  // slides: metade das imagens no capítulo 1, metade no 2
  const slideIds: Record<string, string[]> = { cap1: [], cap2: [] };
  const slides: Record<string, unknown[]> = { cap1: [], cap2: [] };
  const all = [...Array(total).keys()];
  const chunks = Math.ceil(total / per);
  for (let c = 0; c < Math.max(chunks, 1); c++) {
    const cap = c < chunks / 2 ? 'cap1' : 'cap2';
    const id = `${cap}.s${c + 1}`;
    const objects = all.slice(c * per, (c + 1) * per).map((i, k) => ({
      id: `${id}/${k + 1}`,
      kind: 'image',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      image: { asset: assetId(i) },
    }));
    const slide: Record<string, unknown> = {
      id,
      hidden: false,
      background: { type: 'none' },
      objects,
      advance: { onClick: true },
    };
    if (c === 0) slide.module = { id: 'demo', params: { picture: moduleImg } }; // imagem num parâmetro de módulo
    if (c === 0) objects.push({ ...objects[0], id: `${id}/99`, image: { asset: themeImg } } as never); // o tema também
    slideIds[cap]?.push(id);
    slides[cap]?.push(slide);
  }
  const audioSlides = [...Array(spec.audios ?? 0).keys()].map((i) => ({
    id: `cap2.a${i + 1}`,
    hidden: false,
    background: { type: 'none' },
    objects: [],
    advance: { onClick: true },
    transition: { type: 'fade', durationMs: 100, sound: { asset: assetId(500_000 + i) } },
  }));
  for (const s of audioSlides) {
    slideIds.cap2?.push(s.id);
    slides.cap2?.push(s);
  }
  const sections: Record<string, string[]> = {};
  const chapters = (['cap1', 'cap2'] as const).map((cap) => {
    const file = `chapters/${cap}/main.0.${sha(new TextEncoder().encode(cap)).slice(0, 8)}.json`;
    write(
      dir,
      `game/${file}`,
      JSON.stringify({ format: 'novelo-section/1', chapter: cap, section: 'main', slides: slides[cap] }),
    );
    sections[`${cap}/main`] = [file];
    return { id: cap, title: cap, sections: [{ id: 'main', title: 'Principal', slides: slideIds[cap] }] };
  });
  const project = {
    format: 'novelo/1',
    id: 'demo',
    title: 'Demo',
    assets,
    chapters,
    player: { theme: { title: { image: themeImg } } },
  };
  write(dir, 'game/project.json', JSON.stringify(project));
  write(dir, 'game/fonts/fonts.css', '/* sem fontes */');
  write(dir, 'index.html', '<!doctype html><title>Demo</title>');
  write(dir, 'sw.js', '// sw');
  // o bundle do player com o leitor de pacotes (a marca que o deploy confere)
  if (spec.reader !== false) write(dir, 'assets/index-abc123.js', `const leitor = "${PACK_READER_MARKER}";`);
  for (const id of extra) void id;
  const manifest = {
    format: 'novelo-build/1',
    projectId: 'demo',
    builtAt: '2026-10-31T12:00:00.000Z',
    engineVersion: '0.0.0',
    images,
    media,
    fontsCss: 'fonts/fonts.css',
    sections,
    chunkSlides: 1000,
    tables: {},
    totalBytes: 0,
  } as unknown as BuildManifest;
  write(dir, 'game/build.json', JSON.stringify(manifest));
  return { dir, manifest };
}

const itchT = (packMedia?: ItchZipTarget['packMedia']): ItchZipTarget => ({
  id: 'itch',
  kind: 'itch-zip',
  ...(packMedia ? { packMedia } : {}),
});

async function itch(siteDir: string, outFile: string, packMedia?: ItchZipTarget['packMedia']) {
  const ctx = testDeployContext();
  const d = driverFor('itch-zip');
  const input = { target: itchT(packMedia), projectId: 'demo', siteDir, hideFromSearch: true, outFile };
  const plan: DeployPlan = await d.plan(input, ctx);
  const res = await d.commit(plan, input, ctx, ctx.collect);
  return { plan, res, ctx };
}

const fileSha = (f: string): string => sha(readFileSync(f));

/** Método de compressão de cada entrada do zip (0 = guardado, 8 = deflate). */
function zipMethods(file: string): Map<string, number> {
  const out = new Map<string, number>();
  const u = new Unzip((f) => {
    out.set(f.name, f.compression);
  });
  u.register(UnzipPassThrough);
  u.register(UnzipInflate);
  u.push(readFileSync(file), true);
  return out;
}

describe('PE43 — pacote do itch.io com imagens agrupadas', () => {
  it('site com ≤ 1.000 arquivos: auto = never (o MESMO zip de antes) e o build.json igual', async () => {
    const { dir } = makePackSite({ images: 60 });
    const out = tempDir();
    const a = await itch(dir, join(out, 'auto.zip'));
    const n = await itch(dir, join(out, 'never.zip'), 'never');
    expect(fileSha(a.res.output?.file as string)).toBe(fileSha(n.res.output?.file as string));
    expect((a.plan.driverData as { mediaPacks?: unknown }).mediaPacks).toBeUndefined();
    const z = unzipSync(readFileSync(a.res.output?.file as string));
    expect(Buffer.from(z['game/build.json'] as Uint8Array).equals(readFileSync(join(dir, 'game', 'build.json')))).toBe(
      true,
    );
    expect(Object.keys(z).some((p) => p.includes('media/packs/'))).toBe(false);
  });

  it('1.100 imagens citadas em slides: ≤ 1.000 arquivos, mediaPackIssues = [], recorte = arquivo solto, 2 rodadas = mesmos bytes', async () => {
    const { dir, manifest } = makePackSite({ images: 1100 });
    const before = listSiteFiles(dir).length;
    expect(before).toBeGreaterThan(1000);
    const out = tempDir();
    const t0 = performance.now();
    const a = await itch(dir, join(out, 'a.zip'));
    const ms = Math.round(performance.now() - t0);
    const b = await itch(dir, join(out, 'b.zip'));
    const zipA = a.res.output?.file as string;
    expect(fileSha(zipA)).toBe(fileSha(b.res.output?.file as string));
    const z = unzipSync(readFileSync(zipA));
    const names = Object.keys(z);
    expect(names.length).toBeLessThanOrEqual(1000);
    expect(a.res.output?.files).toBe(names.length);
    const packed = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
    expect(mediaPackIssues(packed)).toEqual([]);
    const packs = Object.entries(packed.packs ?? {});
    expect(packs.length).toBeGreaterThan(0);
    // todo pacote existe no zip com o tamanho e o hash do build.json, com o nome <n>.<hash8>.bin
    for (const [p, info] of packs) {
      const bytes = z[`game/${p}`] as Uint8Array;
      expect(bytes.length).toBe(info.bytes);
      expect(sha(bytes)).toBe(info.sha256);
      expect(p).toMatch(new RegExp(`^media/packs/\\d+\\.${info.sha256.slice(0, 8)}\\.bin$`));
    }
    // sem perda: o recorte de CADA arquivo agrupado = o arquivo solto do site (e ele não está no zip)
    let agrupados = 0;
    for (const [key, built] of Object.entries(packed.images)) {
      if (!built.pack) {
        expect(z[`game/${built.file}`], key).toBeDefined();
        continue;
      }
      agrupados++;
      const pack = z[`game/${built.pack.file}`] as Uint8Array;
      const slice = pack.subarray(built.pack.offset, built.pack.offset + built.bytes);
      expect(sha(slice)).toBe(sha(readFileSync(join(dir, 'game', built.file))));
      expect(z[`game/${built.file}`]).toBeUndefined();
      // o resto da entrada é o de antes
      const { pack: _p, ...rest } = built;
      void _p;
      expect(rest).toEqual(manifest.images[key]);
    }
    expect(agrupados).toBe(1101); // as 1.100 + a variante de cor do asset 0
    // o tema, o parâmetro de módulo e a imagem ≥ 1 MB ficam soltos
    for (const id of [assetId(900_001), assetId(900_002), assetId(900_003)])
      expect(packed.images[id]?.pack, id).toBeUndefined();
    // a variante vai no MESMO pacote do asset dela (o prepare do asset traz as duas)
    expect(packed.images[`${assetId(0)}-0123456789abcdef`]?.pack?.file).toBe(packed.images[assetId(0)]?.pack?.file);
    // o pacote fecha na troca de capítulo: nenhum pacote mistura cap1 e cap2
    const capOf = new Map<string, Set<number>>();
    for (const [key, built] of Object.entries(packed.images)) {
      if (!built.pack) continue;
      const i = parseInt(key.slice(0, 16), 16) - 0x1000000000000;
      const set = capOf.get(built.pack.file) ?? new Set();
      set.add(i < 550 ? 1 : 2);
      capOf.set(built.pack.file, set);
    }
    expect([...capOf.values()].every((s) => s.size === 1)).toBe(true);
    // ~512 KB por pacote (nenhum passa do alvo: as imagens são pequenas)
    const largest = Math.max(...packs.map(([, i]) => i.bytes));
    expect(largest).toBeLessThanOrEqual(PACK_TARGET_BYTES);
    // os pacotes vão GUARDADOS (sem deflate) no zip
    const methods = zipMethods(zipA);
    for (const [p] of packs) expect(methods.get(`game/${p}`)).toBe(0);
    expect(isCompressedPath('game/media/packs/1.abcdef01.bin')).toBe(true);
    expect(isCompressedPath('game/data/x.bin')).toBe(false);
    // o resumo
    const mp = (a.plan.driverData as { mediaPacks: { files: number; packs: unknown[]; filesAfter: number } })
      .mediaPacks;
    expect(mp.files).toBe(1101);
    expect(mp.packs.length).toBe(packs.length);
    expect(mp.filesAfter).toBe(names.length);
    expect(a.ctx.events.some((e) => e.type === 'log' && /Imagens agrupadas: 1101 arquivo/.test(e.message))).toBe(true);
    recordMeasure('pe43-itch-packs', {
      siteFiles: before,
      zipFiles: names.length,
      packs: packs.length,
      largestPack: largest,
      packedFiles: agrupados,
      zipBytes: a.res.output?.bytes,
      ms,
    });
  });

  it('1.100 ÁUDIOS: recusa com o texto novo e NADA gravado', async () => {
    const { dir } = makePackSite({ images: 10, audios: 1100 });
    const outFile = join(tempDir(), 'audios.zip');
    const e = (await itch(dir, outFile).catch((x: unknown) => x)) as DeployError;
    expect(e.code).toBe('limit.over');
    expect(e.message).toMatch(
      /^Mesmo com as imagens agrupadas em 1 pacote\(s\), o site tem \d+ arquivos e o itch\.io aceita até 1000\./,
    );
    expect(e.whatToDo).toMatch(/^O itch\.io não aceita este pacote\..*áudio, vídeo, fontes, miniaturas/);
    expect(existsSync(outFile)).toBe(false);
    expect(existsSync(`${outFile}.tmp`)).toBe(false);
    // só áudios (nenhuma imagem de slide para agrupar): a recusa de sempre do limite
    const { dir: d2 } = makePackSite({ images: 0, audios: 1100 });
    const e2 = (await itch(d2, outFile).catch((x: unknown) => x)) as DeployError;
    expect(e2.code).toBe('limit.over');
    expect(e2.message).toMatch(/^O site tem \d+ arquivos e o itch\.io aceita até 1000\./);
    expect(existsSync(outFile)).toBe(false);
  });

  it('never acima do limite: a recusa de antes; always abaixo: agrupa', async () => {
    const big = makePackSite({ images: 1100 });
    const e = (await itch(big.dir, join(tempDir(), 'n.zip'), 'never').catch((x: unknown) => x)) as DeployError;
    expect(e.code).toBe('limit.over');
    expect(e.message).toMatch(/^O site tem \d+ arquivos e o itch\.io aceita até 1000\./);
    const small = makePackSite({ images: 30 });
    const r = await itch(small.dir, join(tempDir(), 'a.zip'), 'always');
    const z = unzipSync(readFileSync(r.res.output?.file as string));
    const packed = JSON.parse(Buffer.from(z['game/build.json'] as Uint8Array).toString('utf8')) as BuildManifest;
    expect(Object.keys(packed.packs ?? {}).length).toBe(2); // um por capítulo
    expect(mediaPackIssues(packed)).toEqual([]);
  });

  it('site com o player de ANTES dos pacotes: acima do limite, a recusa de SEMPRE; always abaixo = sem pacotes', async () => {
    const old = makePackSite({ images: 1100, reader: false });
    const outFile = join(tempDir(), 'velho.zip');
    const e = (await itch(old.dir, outFile).catch((x: unknown) => x)) as DeployError;
    expect(e.code).toBe('limit.over');
    expect(e.message).toMatch(/^O site tem \d+ arquivos e o itch\.io aceita até 1000\./);
    expect(e.whatToDo).toMatch(/^O itch\.io não aceita este pacote\. Diminua o jogo/);
    expect(e.whatToDo).not.toMatch(/Gere o site de novo/);
    expect(existsSync(outFile)).toBe(false);
    const small = makePackSite({ images: 30, reader: false });
    const r = await itch(small.dir, join(tempDir(), 's.zip'), 'always');
    expect((r.plan.driverData as { mediaPacks?: unknown }).mediaPacks).toBeUndefined();
  });

  it('a imagem trocada por EXPRESSÃO em algum slide: nenhuma imagem é agrupada (o prepare não a conhece)', async () => {
    const { dir, manifest } = makePackSite({ images: 20 });
    const file = (manifest.sections['cap1/main'] as string[])[0] as string;
    const sec = JSON.parse(readFileSync(join(dir, 'game', file), 'utf8')) as { slides: { objects: unknown[] }[] };
    (sec.slides[0] as { objects: { imageExpr?: string }[] }).objects[0] = {
      ...(sec.slides[0]?.objects[0] as object),
      imageExpr: 'x',
    };
    write(dir, `game/${file}`, JSON.stringify(sec));
    const sizes = new Map(listSiteFiles(dir).map((f) => [f.path, f.size]));
    const layout = await planMediaPacks(dir, manifest, sizes);
    expect(layout.packs).toEqual([]);
    expect(layout.dynamicSlide).toEqual({ chapter: 'cap1', slide: (sec.slides[0] as unknown as { id: string }).id });
  });

  it('imagem por EXPRESSÃO acima do limite: a recusa cita o slide e nada é gravado', async () => {
    const { dir, manifest } = makePackSite({ images: 1100 });
    const file = (manifest.sections['cap1/main'] as string[])[0] as string;
    const sec = JSON.parse(readFileSync(join(dir, 'game', file), 'utf8')) as {
      slides: { id: string; objects: unknown[] }[];
    };
    const target = sec.slides[1] as { id: string; objects: { imageExpr?: string }[] };
    target.objects[0] = { ...(target.objects[0] as object), imageExpr: 'x' };
    write(dir, `game/${file}`, JSON.stringify(sec));
    const outFile = join(tempDir(), 'dyn.zip');
    const e = (await itch(dir, outFile).catch((x: unknown) => x)) as DeployError;
    expect(e.code).toBe('limit.over');
    expect(e.message).toMatch(/^O site tem \d+ arquivos e o itch\.io aceita até 1000\./);
    expect(e.message).toContain(`o slide "${target.id}" (capítulo "cap1") troca imagem por expressão`);
    expect(e.whatToDo).toMatch(/^O itch\.io não aceita este pacote\./);
    expect(existsSync(outFile)).toBe(false);
  });
});
