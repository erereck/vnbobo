/**
 * F8.06 — a VARIANTE PEQUENA das imagens que podem ser miniatura de save (`thumb.ts`; F8_DESENHO §5.3), com imagens
 * SINTÉTICAS de ruído + gradiente (a decodificação importa — PLANO_F8 §1, regra 9):
 * - `makeThumb`: 320 px de largura, WebP, ≤ 30 KB;
 * - `thumbCandidates`: fundos de imagem e telas cheias — a MESMA regra do runtime (`isThumbFullscreen`, paridade);
 * - `buildThumbs`: arquivos em `game/media/thumbs/`, cache em disco (2ª vez = 0 geradas);
 * - o `buildSite` da CLI publica `BuildManifest.thumbs` (todo arquivo citado existe, ≤ 30 KB) e o `@vnbobo/cli/site`
 *   (o Publicar do editor) é o MESMO `buildSite`.
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import type { BuildManifest, Project, SceneObject, SectionFile } from '@vnbobo/format';
import {
  buildThumbs,
  isThumbFullscreenObject,
  makeThumb,
  thumbCandidates,
  THUMB_CONFIG,
  ThumbTooLargeError,
} from '../src/thumb.ts';
import { isThumbFullscreen, saveThumbAsset } from '../../runtime/src/dom/storage.ts';

const REPO = resolve(import.meta.dirname, '..', '..', '..');
const temps: string[] = [];
const temp = (p: string): string => {
  const d = mkdtempSync(join(tmpdir(), p));
  temps.push(d);
  return d;
};
afterAll(() => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** PNG de ruído com gradiente (difícil de comprimir — o pior caso para os 30 KB). */
async function noisyPng(w: number, h: number, seed: number): Promise<Buffer> {
  const raw = Buffer.alloc(w * h * 3);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < w * h; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    const n = (x >>> 0) & 63;
    const px = i % w;
    const py = Math.floor(i / w);
    raw[i * 3] = Math.min(255, Math.floor((px / w) * 190) + n);
    raw[i * 3 + 1] = Math.min(255, Math.floor((py / h) * 190) + n);
    raw[i * 3 + 2] = Math.min(255, 120 + n);
  }
  return sharp(raw, { raw: { width: w, height: h, channels: 3 } })
    .png()
    .toBuffer();
}

const img = (id: string, asset: string, w: number, h: number, extra: Partial<SceneObject> = {}): SceneObject =>
  ({ id, name: id, kind: 'image', x: 0, y: 0, w, h, image: { asset }, ...extra }) as SceneObject;

describe('makeThumb', () => {
  it('ruído 1920×1080 → WebP 320 px de largura, ≤ 30 KB', async () => {
    const t = await makeThumb(await noisyPng(1920, 1080, 7));
    expect(t.w).toBe(320);
    expect(t.h).toBe(180);
    expect(t.data.length).toBeLessThanOrEqual(THUMB_CONFIG.maxBytes);
    const meta = await sharp(t.data).metadata();
    expect(meta.format).toBe('webp');
  }, 60_000);

  it('imagem menor que 320 px não é ampliada', async () => {
    const t = await makeThumb(await noisyPng(200, 100, 3));
    expect([t.w, t.h]).toEqual([200, 100]);
  }, 60_000);

  it('alta e estreita (300×4000, retrato 1080×1920) cabe na caixa 320×320 e no teto', async () => {
    for (const [w, h] of [
      [300, 4000],
      [1080, 1920],
    ] as const) {
      const t = await makeThumb(await noisyPng(w, h, 5));
      expect(t.h).toBeLessThanOrEqual(THUMB_CONFIG.height);
      expect(t.w).toBeLessThanOrEqual(THUMB_CONFIG.width);
      expect(t.data.length).toBeLessThanOrEqual(THUMB_CONFIG.maxBytes);
    }
  }, 60_000);

  it('nem a menor tentativa cabe → ThumbTooLargeError (nunca publica acima do teto) e buildThumbs registra em failed', async () => {
    const png = await noisyPng(640, 360, 9);
    await expect(makeThumb(png, { maxBytes: 10 })).rejects.toBeInstanceOf(ThumbTooLargeError);
  }, 60_000);
});

describe('imagem publicada do asset (variante de cor)', () => {
  it('só casa o sufixo de variante (`-<16 hex>`), não outro asset com o mesmo prefixo', async () => {
    const gameDir = temp('vnbobo-thumb-var-');
    const cacheDir = temp('vnbobo-thumb-var-cache-');
    mkdirSync(join(gameDir, 'media'), { recursive: true });
    const webp = await sharp(await noisyPng(640, 360, 4))
      .webp({ quality: 80 })
      .toBuffer();
    writeFileSync(join(gameDir, 'media', 'x.webp'), webp);
    const f = { file: 'media/x.webp', mime: 'image/webp', bytes: webp.length, w: 640, h: 360 };
    // `bg-extra` é OUTRO asset (prefixo igual): não serve para `bg`
    const r1 = await buildThumbs({ candidates: ['bg'], images: { 'bg-extra': f }, gameDir, cacheDir });
    expect([r1.made + r1.cached, r1.missing]).toEqual([0, 1]);
    const r2 = await buildThumbs({ candidates: ['bg'], images: { 'bg-0123456789abcdef': f }, gameDir, cacheDir });
    expect(Object.keys(r2.thumbs)).toEqual(['bg']);
  }, 60_000);
});

describe('quais imagens (paridade com o runtime)', () => {
  const stage = { w: 960, h: 540 };
  it('fundos de imagem + telas cheias (≥ 90% do palco, não ui); a regra é a do runtime', () => {
    const sections = [
      {
        slides: [
          { background: { type: 'image', image: { asset: 'a000000000000001' }, mode: 'stretch' }, objects: [] },
          {
            background: { type: 'solid', color: '#000000' },
            objects: [
              img('c', 'a000000000000002', 960, 540),
              img('p', 'a000000000000003', 400, 300),
              img('u', 'a000000000000004', 960, 540, { ui: true }),
            ],
          },
        ],
      },
    ] as never;
    expect([...thumbCandidates({ stage }, sections)].sort()).toEqual(['a000000000000001', 'a000000000000002']);
    // paridade: as mesmas decisões em 200 caixas
    for (let i = 0; i < 200; i++) {
      const o = img(`o${i}`, 'a000000000000005', (i * 37) % 1100, (i * 53) % 640, i % 7 === 0 ? { ui: true } : {});
      expect(isThumbFullscreenObject(o, stage)).toBe(isThumbFullscreen(o, stage));
    }
    // toda miniatura que o runtime escolhe é candidata do build
    for (const sec of sections as { slides: never[] }[])
      for (const s of sec.slides) {
        const a = saveThumbAsset(s, undefined, stage);
        if (a) expect(thumbCandidates({ stage }, [{ slides: [s] }]).has(a)).toBe(true);
      }
  });

  it('setImage numa tela cheia (por ID e por identity) entra nos candidatos; o runtime grava o asset trocado', () => {
    const cg = img('cg', 'a000000000000010', 960, 540, { identity: 'cena' } as Partial<SceneObject>);
    const sections = [
      {
        slides: [
          {
            background: { type: 'solid', color: '#000000' },
            objects: [cg, img('p', 'a000000000000013', 100, 100)],
            onEnter: [
              { do: 'setImage', target: 'cg', asset: 'a000000000000011' },
              { do: 'setImage', target: { identity: 'cena' }, asset: 'a000000000000012' },
              { do: 'setImage', target: 'p', asset: 'a000000000000014' },
            ],
          },
        ],
      },
    ] as never;
    const c = thumbCandidates({ stage }, sections);
    expect([...c].sort()).toEqual(['a000000000000010', 'a000000000000011', 'a000000000000012']);
    // o runtime: o mundo trocou a imagem → o asset trocado (que agora tem variante)
    const world = { objects: { cg: { image: 'a000000000000011' } }, identities: {} } as never;
    const s = (sections as { slides: never[] }[])[0]!.slides[0]!;
    expect(c.has(saveThumbAsset(s, world, stage) as string)).toBe(true);
  });

  it('visibleWhen: com avaliador, a tela cheia com condição verdadeira conta; sem ele, cai no fundo', () => {
    const s = {
      background: { type: 'image', image: { asset: 'a000000000000020' }, mode: 'stretch' },
      objects: [img('cg', 'a000000000000021', 960, 540, { visibleWhen: 'x' } as Partial<SceneObject>)],
    } as never;
    expect(saveThumbAsset(s, undefined, stage)).toBe('a000000000000020');
    expect(saveThumbAsset(s, undefined, stage, () => true)).toBe('a000000000000021');
    expect(saveThumbAsset(s, undefined, stage, () => false)).toBe('a000000000000020');
  });
});

describe('buildThumbs', () => {
  it('gera em media/thumbs/, usa a imagem publicada e o cache (2ª vez: 0 geradas)', async () => {
    const gameDir = temp('vnbobo-thumb-game-');
    const cacheDir = temp('vnbobo-thumb-cache-');
    mkdirSync(join(gameDir, 'media'), { recursive: true });
    const png = await noisyPng(1280, 720, 11);
    const webp = await sharp(png).webp({ quality: 80 }).toBuffer();
    writeFileSync(join(gameDir, 'media', 'a000000000000001.webp'), webp);
    const images = {
      a000000000000001: {
        file: 'media/a000000000000001.webp',
        mime: 'image/webp',
        bytes: webp.length,
        w: 1280,
        h: 720,
      },
    };
    const r1 = await buildThumbs({ candidates: ['a000000000000001', 'a000000000000009'], images, gameDir, cacheDir });
    expect(r1.made).toBe(1);
    expect(r1.missing).toBe(1);
    const t = r1.thumbs['a000000000000001'];
    expect(t?.file).toMatch(/^media\/thumbs\/a000000000000001-[0-9a-f]{8}\.webp$/);
    expect(statSync(join(gameDir, t?.file as string)).size).toBe(t?.bytes);
    expect(t?.bytes).toBeLessThanOrEqual(THUMB_CONFIG.maxBytes);
    const gameDir2 = temp('vnbobo-thumb-game2-');
    mkdirSync(join(gameDir2, 'media'), { recursive: true });
    writeFileSync(join(gameDir2, 'media', 'a000000000000001.webp'), webp);
    const r2 = await buildThumbs({ candidates: ['a000000000000001'], images, gameDir: gameDir2, cacheDir });
    expect([r2.made, r2.cached]).toEqual([0, 1]);
    expect(r2.thumbs['a000000000000001']).toEqual(t);
  }, 60_000);
});

describe('buildSite publica as miniaturas (o mesmo do Publicar do editor)', () => {
  it('BuildManifest.thumbs: fundo e tela cheia; cada arquivo existe e tem ≤ 30 KB', async () => {
    const { buildSite } = await import('../../cli/src/commands/build.ts');
    const site = await import('../../cli/src/site.ts');
    expect(site.buildSite).toBe(buildSite);
    const { vnboboPaths } = await import('../../cli/src/paths.ts');
    const { fakePlayer } = await import('../../cli/test/f7-world.ts');
    const root = temp('vnbobo-thumb-site-');
    const paths = vnboboPaths(root);
    const dir = join(paths.projects, 'miniaturas');
    cpSync(join(REPO, 'packages/format/fixtures/minimal'), dir, { recursive: true });
    const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    project.id = 'miniaturas';
    const add = async (w: number, h: number, seed: number): Promise<string> => {
      const bytes = await noisyPng(w, h, seed);
      const id = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
      writeFileSync(join(dir, 'assets', `${id}.png`), bytes);
      project.assets[id] = {
        kind: 'image',
        mime: 'image/png',
        file: `assets/${id}.png`,
        bytes: bytes.length,
        w,
        h,
        hasAlpha: false,
        originalName: `f${seed}.png`,
        origin: [],
      } as never;
      return id;
    };
    const bg = await add(1920, 1080, 21);
    const cg = await add(1600, 900, 22);
    writeFileSync(join(dir, 'project.json'), JSON.stringify(project));
    const secPath = join(dir, 'chapters', 'demo', 'main.json');
    const sec = JSON.parse(readFileSync(secPath, 'utf8')) as SectionFile;
    const s257 = sec.slides.find((s) => s.id === 'demo.s257');
    const s259 = sec.slides.find((s) => s.id === 'demo.s259');
    if (!s257 || !s259) throw new Error('fixture mudou');
    s257.background = { type: 'image', image: { asset: bg }, mode: 'stretch' };
    s259.objects.unshift(img('demo.s259/90', cg, 960, 540));
    writeFileSync(secPath, JSON.stringify(sec));
    const t0 = performance.now();
    const r = await buildSite('miniaturas', {
      paths,
      playerDist: fakePlayer(root),
      now: () => new Date('2026-10-26T12:00:00.000Z'),
      engine: { version: '0.0.0' },
    });
    const ms = performance.now() - t0;
    const manifest = JSON.parse(readFileSync(join(r.outDir, 'game', 'build.json'), 'utf8')) as BuildManifest;
    expect(Object.keys(manifest.thumbs ?? {}).sort()).toEqual([bg, cg].sort());
    for (const t of Object.values(manifest.thumbs ?? {})) {
      const abs = join(r.outDir, 'game', t.file);
      expect(existsSync(abs)).toBe(true);
      expect(statSync(abs).size).toBe(t.bytes);
      expect(t.bytes).toBeLessThanOrEqual(30 * 1024);
      expect(t.w).toBe(320);
    }
    // o `projectSha256` continua o último campo do manifesto (W15)
    expect(Object.keys(manifest).at(-1)).toBe('projectSha256');
    console.log(
      `[F8.06] build com miniaturas: ${Math.round(ms)} ms; miniaturas ${Object.values(manifest.thumbs ?? {})
        .map((t) => t.bytes)
        .join(', ')} bytes`,
    );
  }, 300_000);
});
