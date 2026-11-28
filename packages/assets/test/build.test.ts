import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AssetEntry, Project, SectionFile } from '@vnbobo/format';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAssets, buildImageVariant, projectFileReader, sniff, variantOnDemand } from '../src/index.ts';
import { animatedGif, assetEntry, bmp24, eotBytes, png, slide, syntheticProject } from './helpers.ts';

let root = '';
let projectDir = '';
let project: Project;
let sections: SectionFile[];

function wavBytes(): Uint8Array {
  const data = 800;
  const b = new Uint8Array(44 + data);
  const dv = new DataView(b.buffer);
  b.set(new TextEncoder().encode('RIFF'), 0);
  dv.setUint32(4, 36 + data, true);
  b.set(new TextEncoder().encode('WAVEfmt '), 8);
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 1, true);
  dv.setUint32(24, 8000, true);
  dv.setUint32(28, 16000, true);
  dv.setUint16(32, 2, true);
  dv.setUint16(34, 16, true);
  b.set(new TextEncoder().encode('data'), 36);
  dv.setUint32(40, data, true);
  return b;
}

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'vnbobo-assets-build-'));
  projectDir = join(root, 'proj');
  await mkdir(join(projectDir, 'assets'), { recursive: true });
  await mkdir(join(projectDir, 'chapters', 'c'), { recursive: true });
  const photoBmp = bmp24(800, 600, (x, y) => [x % 256, y % 256, 90]);
  const files: Record<string, [Uint8Array, Partial<AssetEntry>]> = {
    // BMP disfarçado de .png (como nos jogos)
    bmp0000000000000: [photoBmp, { mime: 'image/bmp', w: 800, h: 600 }],
    // outro asset que dá EXATAMENTE a mesma variante (a mesma arte importada duas vezes)
    cpy0000000000000: [photoBmp, { mime: 'image/bmp', w: 800, h: 600 }],
    png0000000000000: [await png(64, 64, (x) => (x < 32 ? [255, 255, 255] : [0, 128, 0])), { w: 64, h: 64 }],
    // só a tabela usa (arte de carta): publicada com no máximo o palco inteiro
    tab0000000000000: [await png(2400, 1600, (x, y) => [x % 256, y % 256, 40]), { w: 2400, h: 1600 }],
    // alternativa vetorial (ImageRef.svg) da foto: não publicada
    svg0000000000000: [
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="6"/>'),
      { mime: 'image/svg+xml' },
    ],
    gif0000000000000: [
      await animatedGif(
        20,
        20,
        [
          [255, 0, 0, 255],
          [0, 0, 255, 255],
        ],
        [100, 100],
      ),
      { mime: 'image/gif', w: 20, h: 20, animated: true },
    ],
    wav0000000000000: [wavBytes(), { kind: 'audio', mime: 'audio/wav' }],
    wmf0000000000000: [new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, 0, 0]), { kind: 'other', mime: 'image/wmf' }],
    fnt0000000000000: [new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 1, 0, 0]), { kind: 'font', mime: 'font/woff2' }],
    otf0000000000000: [new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0, 9, 0, 0x80]), { kind: 'font', mime: 'font/otf' }],
    eot0000000000000: [eotBytes(), { kind: 'font', mime: 'application/vnd.ms-fontobject' }],
  };
  const assets: Record<string, AssetEntry> = {};
  for (const [id, [bytes, over]] of Object.entries(files)) {
    const ext = id.slice(0, 3) === 'bmp' ? 'png' : id.slice(0, 3) === 'fnt' ? 'woff2' : id.slice(0, 3);
    await writeFile(join(projectDir, 'assets', `${id}.${ext}`), bytes);
    assets[id] = assetEntry(id, { file: `assets/${id}.${ext}`, bytes: bytes.length, ...over });
  }
  const s1 = slide(
    'c.s1',
    [
      {
        id: 'c.s1/1',
        name: 'foto',
        kind: 'image',
        x: 0,
        y: 0,
        w: 200,
        h: 150,
        image: { asset: 'bmp0000000000000', svg: 'svg0000000000000' },
      },
      {
        id: 'c.s1/2',
        name: 'ícone',
        kind: 'image',
        x: 0,
        y: 0,
        w: 32,
        h: 32,
        image: { asset: 'png0000000000000', colorOps: [{ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' }] },
      },
      { id: 'c.s1/3', name: 'gif', kind: 'image', x: 0, y: 0, w: 20, h: 20, image: { asset: 'gif0000000000000' } },
      { id: 'c.s1/4', name: 'wmf', kind: 'image', x: 0, y: 0, w: 20, h: 20, image: { asset: 'wmf0000000000000' } },
      { id: 'c.s1/5', name: 'cópia', kind: 'image', x: 0, y: 0, w: 200, h: 150, image: { asset: 'cpy0000000000000' } },
    ] as never,
    { transition: { type: 'fade', ms: 100, sound: { asset: 'wav0000000000000' } } } as never,
  );
  ({ project, sections } = syntheticProject(assets, [s1]));
  project.fonts.substitutions = { 'Comic Sans MS': { family: 'Comic Relief', metricCompatible: true } };
  project.fonts.faces = [
    { family: 'Calibri', asset: 'png0000000000000', license: 'proprietária' },
    { family: 'Minha Fonte', asset: 'png0000000000000' },
    { family: 'Minha Livre', asset: 'fnt0000000000000', license: 'OFL-1.1', weight: 700 },
    { family: 'Minha OTF', asset: 'otf0000000000000', license: 'OFL-1.1' },
    // mesmo com licença declarada, EOT (.fntdata do PowerPoint) nunca é publicada
    { family: 'Embutida', asset: 'eot0000000000000', license: 'OFL-1.1' },
  ];
  await writeFile(join(projectDir, 'project.json'), JSON.stringify(project));
  await writeFile(join(projectDir, 'chapters', 'c', 'main.json'), JSON.stringify(sections[0]));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('buildAssets', () => {
  it('imagens, mídia, fontes livres, relatório; segunda execução usa o cache', async () => {
    const gameDir = join(root, 'game');
    const cacheDir = join(root, 'cache');
    const logs: string[] = [];
    // `ffmpeg: null`: a conversão de áudio (W8) tem teste próprio (`audio.test.ts`); aqui o WAV vai como está
    const out = await buildAssets(project, sections, {
      projectDir,
      gameDir,
      cacheDir,
      ffmpeg: null,
      log: (m) => logs.push(m),
    });

    // imagens: BMP → WebP 400×300 (200 × 150 pt × 2); ícone com clrChange; GIF animado; a imagem
    // só da tabela; a alternativa SVG fica de fora
    const keys = Object.keys(out.images).sort();
    expect(keys.slice(0, 3)).toEqual(['bmp0000000000000', 'cpy0000000000000', 'gif0000000000000']);
    expect(keys[3]).toMatch(/^png0000000000000-[0-9a-f]{16}$/);
    expect(keys.slice(4)).toEqual(['tab0000000000000']);
    // sem uso em slide: cobre o palco 1920×1080 (2400×1600 → 1920×1280), não some do site
    expect(out.images['tab0000000000000']).toMatchObject({ mime: 'image/webp', w: 1920, h: 1280 });
    expect(out.report.notes.join(' ')).toMatch(/1 imagem\(ns\) sem uso em slide .* palco inteiro \(1920×1080 px\)/);
    expect(out.report.notes.join(' ')).toMatch(/1 alternativa\(s\) SVG \(ImageRef\.svg\) não publicada/);
    const photo = out.images['bmp0000000000000'];
    expect(photo).toMatchObject({ mime: 'image/webp', w: 400, h: 300 });
    expect(photo?.file).toMatch(/^media\/bmp0000000000000\.[0-9a-f]{8}\.webp$/);
    const photoBytes = await readFile(join(gameDir, photo?.file ?? ''));
    expect(sniff(photoBytes)?.mime).toBe('image/webp');
    expect(photoBytes.length).toBe(photo?.bytes);
    // conteúdo idêntico: o mesmo arquivo (o da 1ª chave), contado uma vez no peso
    expect(out.images['cpy0000000000000']).toEqual(photo);
    expect(out.report.sharedFiles).toBe(1);
    const unique = new Map(Object.values(out.images).map((f) => [f.file, f.bytes]));
    expect(out.report.imageBytes).toBe([...unique.values()].reduce((n, b) => n + b, 0));
    expect((await readdir(join(gameDir, 'media'))).filter((f) => f.startsWith('cpy'))).toEqual([]);
    const gif = out.images['gif0000000000000'];
    expect((await sharp(await readFile(join(gameDir, gif?.file ?? '')), { animated: true }).metadata()).pages).toBe(2);

    // mídia: sem ffmpeg, o WAV vai como está (nota com o motivo)
    expect(out.media['wav0000000000000']).toMatchObject({ file: 'media/wav0000000000000.wav', mime: 'audio/wav' });
    expect(out.report.notes.join(' ')).toMatch(
      /áudio sem conversão — conversão de áudio desligada no build: 1 arquivo.*\(1 WAV\)/,
    );
    expect(out.report.audio).toMatchObject({ ffmpeg: null, files: 1, copied: 1, transcoded: 0 });

    // WMF e fontes proibidas/sem licença ficam de fora, relatadas
    const skipped = out.report.skipped.map((s) => s.reason).join(' | ');
    expect(out.report.skipped.some((s) => s.asset === 'wmf0000000000000')).toBe(true);
    expect(skipped).toMatch(/proprietária \(Microsoft\/Monotype\)/);
    expect(skipped).toMatch(/sem licença declarada/);

    // fontes livres: CSS + woff2 + licença
    expect(out.fontsCss).toBe('fonts/fonts.css');
    const css = await readFile(join(gameDir, 'fonts', 'fonts.css'), 'utf8');
    expect(css).toContain('font-family: "Comic Relief"');
    expect(css).not.toMatch(/Calibri|Comic Sans/);
    // fonte própria livre (licença declarada): publicada e no CSS
    expect(css).toContain('font-family: "Minha Livre"');
    expect(css).toContain('src: url("fnt0000000000000.woff2") format("woff2")');
    expect(out.media['fnt0000000000000']).toMatchObject({ file: 'fonts/fnt0000000000000.woff2', mime: 'font/woff2' });
    expect(css).toContain('src: url("otf0000000000000.otf") format("opentype")');
    expect(out.media['eot0000000000000']).toBeUndefined();
    expect(css).not.toContain('Embutida');
    expect(skipped).toMatch(/EOT\/\.fntdata .* nunca é publicada/);
    expect(out.report.notes.join(' ')).toMatch(/1 fonte\(s\) do projeto não publicada\(s\) \(1 EOT/);
    const fontFiles = await readdir(join(gameDir, 'fonts'));
    expect(fontFiles.some((f) => /^comic-relief-latin-400-normal\.woff2$/.test(f))).toBe(true);
    expect(fontFiles).toContain('LICENSE-comic-relief.txt');

    expect(out.report.variants).toBe(5);
    expect(out.report.converted + out.report.fromCache).toBe(5); // a cópia pode vir do cache ou da mesma conversão
    expect(out.totalBytes).toBe(out.report.imageBytes + out.report.mediaBytes + out.report.fontBytes);
    expect(logs.at(-1)).toMatch(/5 variantes/);

    // segunda execução: tudo do cache, mesmo manifesto, nada apagado
    const again = await buildAssets(project, sections, { projectDir, gameDir, cacheDir, ffmpeg: null });
    expect(again.report).toMatchObject({ variants: 5, converted: 0, fromCache: 5, sharedFiles: 1, pruned: [] });
    expect(again.images).toEqual(out.images);
  });

  it('build de novo na mesma pasta apaga o que saiu do resultado (variante velha, imagem e fonte removidas)', async () => {
    const gameDir = join(root, 'game-prune');
    const cacheDir = join(root, 'cache');
    const first = await buildAssets(project, sections, { projectDir, gameDir, cacheDir });
    expect(first.report.pruned).toEqual([]);
    // coisas de fora: arquivo solto e subpasta em media/; o resto de game/ não é deste pacote
    await writeFile(join(gameDir, 'media', 'solto.txt'), 'x');
    await mkdir(join(gameDir, 'media', 'sub'), { recursive: true });
    await writeFile(join(gameDir, 'media', 'sub', 'dentro.txt'), 'x');
    await writeFile(join(gameDir, 'project.json'), '{}');

    // o autor diminuiu a foto, tirou o GIF do projeto e a fonte OTF da lista de faces
    const p2 = structuredClone(project);
    const s2 = structuredClone(sections);
    const objs = s2[0]?.slides[0]?.objects ?? [];
    const foto = objs.find((o) => o.id === 'c.s1/1') as { w: number; h: number };
    foto.w = 100;
    foto.h = 75;
    objs.splice(
      objs.findIndex((o) => o.id === 'c.s1/3'),
      1,
    );
    delete p2.assets['gif0000000000000'];
    p2.fonts.faces = (p2.fonts.faces ?? []).filter((f) => f.asset !== 'otf0000000000000');
    const second = await buildAssets(p2, s2, { projectDir, gameDir, cacheDir });

    const oldPhoto = first.images['bmp0000000000000']?.file ?? '';
    expect(second.images['bmp0000000000000']?.file).not.toBe(oldPhoto); // 200 × 150 px agora
    expect(second.report.pruned).toEqual(
      [oldPhoto, first.images['gif0000000000000']?.file ?? '', 'media/solto.txt', 'fonts/otf0000000000000.otf'].sort(),
    );
    // game/media tem exatamente os arquivos do manifesto (mais a subpasta estranha, com nota)
    const media = await readdir(join(gameDir, 'media'), { withFileTypes: true });
    const published = new Set([...Object.values(second.images), ...Object.values(second.media)].map((f) => f.file));
    expect(media.filter((e) => e.isFile()).map((e) => `media/${e.name}`)).toEqual(
      [...published].filter((f) => f.startsWith('media/')).sort(),
    );
    expect(existsSync(join(gameDir, 'media', 'sub', 'dentro.txt'))).toBe(true);
    expect(second.report.notes.join(' ')).toMatch(/subpasta media\/sub\/ .* mantida/);
    expect(existsSync(join(gameDir, 'project.json'))).toBe(true);
    // fontes: a OTF saiu; o resto (CSS, livres, licenças, a fonte própria) continua
    const fonts = await readdir(join(gameDir, 'fonts'));
    expect(fonts).not.toContain('otf0000000000000.otf');
    expect(fonts).toEqual(expect.arrayContaining(['fonts.css', 'fnt0000000000000.woff2', 'LICENSE-comic-relief.txt']));
    expect(await readFile(join(gameDir, 'fonts', 'fonts.css'), 'utf8')).not.toContain('otf0000000000000');

    // terceira execução igual: nada a apagar
    const third = await buildAssets(p2, s2, { projectDir, gameDir, cacheDir });
    expect(third.report.pruned).toEqual([]);
    expect(third.images).toEqual(second.images);
  });

  it('buildImageVariant publica uma variante; variantOnDemand serve do cache e lê as seções da pasta', async () => {
    const gameDir = join(root, 'game2');
    const cacheDir = join(root, 'cache2');
    const entry = project.assets['bmp0000000000000'] as AssetEntry;
    const built = await buildImageVariant(
      { key: 'bmp0000000000000', asset: 'bmp0000000000000', maxPx: { w: 100, h: 75 } },
      entry,
      { projectDir, gameDir, cacheDir },
    );
    expect(built).toMatchObject({ w: 100, h: 75, mime: 'image/webp' });
    expect(existsSync(join(gameDir, built.file))).toBe(true);

    const prj = JSON.parse(await readFile(join(projectDir, 'project.json'), 'utf8')) as Project;
    const v = await variantOnDemand(prj, 'bmp0000000000000', { projectDir, gameDir, cacheDir });
    expect(v.mime).toBe('image/webp');
    expect((await sharp(await readFile(v.path)).metadata()).width).toBe(400);
    // imagem só da tabela: o MESMO pedido do build (prévia = site publicado)
    const table = await variantOnDemand(prj, 'tab0000000000000', { projectDir, gameDir, cacheDir });
    expect((await sharp(await readFile(table.path)).metadata()).width).toBe(1920);
    // chave fora do plano (o asset só é usado com colorOps) → tamanho natural
    const natural = await variantOnDemand(prj, 'png0000000000000', { projectDir, gameDir, cacheDir });
    expect((await sharp(await readFile(natural.path)).metadata()).width).toBe(64);
    await expect(variantOnDemand(prj, 'nao-existe', { projectDir, gameDir, cacheDir })).rejects.toThrow(
      /variante desconhecida/,
    );

    // o servidor relê o project.json a cada pedido: mesmo resultado (plano reaproveitado)
    const reread = JSON.parse(await readFile(join(projectDir, 'project.json'), 'utf8')) as Project;
    expect((await variantOnDemand(reread, 'bmp0000000000000', { projectDir, gameDir, cacheDir })).path).toBe(v.path);
    // seção editada (a foto ficou menor): o plano é refeito
    const secPath = join(projectDir, 'chapters', 'c', 'main.json');
    const sec = JSON.parse(await readFile(secPath, 'utf8')) as SectionFile;
    const foto = sec.slides[0]?.objects[0] as { w: number; h: number };
    foto.w = 100;
    foto.h = 75;
    await writeFile(secPath, JSON.stringify(sec, null, 1));
    const smaller = await variantOnDemand(reread, 'bmp0000000000000', { projectDir, gameDir, cacheDir });
    expect((await sharp(await readFile(smaller.path)).metadata()).width).toBe(200);
    await writeFile(secPath, JSON.stringify(sections[0]));
  }, 30_000); // W9 (pedido 7 da P04): sharp + variantes; 2,6–3,0 s sozinho, estourava os 5 s com a máquina carregada

  it('leitor padrão recusa caminho fora da pasta do projeto', async () => {
    const read = projectFileReader(projectDir);
    await expect(read('x', assetEntry('x', { file: '../fora.png' }))).rejects.toThrow(/caminho inválido/);
  });
});
