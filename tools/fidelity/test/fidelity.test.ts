/**
 * Métrica, pixels (só ordenam), cache, relatório HTML e conferências da onda 2 — dados sintéticos.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { afterAll, describe, expect, it } from 'vitest';
import type { Slide } from '@vnbobo/format';
import { readCache, writeCache, type CacheEntry } from '../src/cache.ts';
import { expectSlide } from '../src/expect.ts';
import { checkFeatures, type FeatureItem } from '../src/features.ts';
import {
  SANITY_CODES,
  bandDiff,
  compareImages,
  compareLow,
  diffBlobs,
  regionColor,
  regionDiff,
  renderFidelityHtml,
  renderFileName,
  type SanityReport,
} from '../src/index.ts';
import { readRgba } from '../src/pixels.ts';
import { baseSlide, image, motion, timelineProbe } from './synthetic.ts';

const STAGE = { w: 960, h: 540 };
const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-fidelity-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function solid(
  w: number,
  h: number,
  rgb: [number, number, number],
  box?: { x: number; y: number; w: number; h: number; rgb: [number, number, number] },
): Uint8Array {
  const p = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const inside = box && x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
      p.data.set([...(inside ? box.rgb : rgb), 255], (y * w + x) * 4);
    }
  return PNG.sync.write(p);
}

describe('métrica oficial e pixels tolerantes (só ordenam)', () => {
  it('idênticas → 0; totalmente diferentes → 1; tamanhos diferentes lançam', () => {
    expect(compareImages(solid(8, 4, [10, 20, 30]), solid(8, 4, [10, 20, 30])).diff).toBe(0);
    expect(compareImages(solid(8, 4, [0, 0, 0]), solid(8, 4, [255, 255, 255])).diff).toBe(1);
    expect(() => compareImages(solid(2, 2, [0, 0, 0]), solid(3, 2, [0, 0, 0]))).toThrow(/Tamanhos/);
    expect(renderFileName(7)).toBe('s0007.png');
    expect(renderFileName(1071)).toBe('s1071.png');
  });

  it('baixa resolução: a mancha cai na região do objeto e vira blob; faixa e cor média', async () => {
    // objeto "faltando": quadrado vermelho de 120×90 px (180×135 pt) só no PowerPoint
    const shot = solid(640, 360, [240, 240, 240]);
    const ref = solid(640, 360, [240, 240, 240], { x: 100, y: 60, w: 120, h: 90, rgb: [200, 30, 30] });
    const low = await compareLow(shot, ref, STAGE);
    expect(low.diff).toBeGreaterThan(0.04);
    const region = regionDiff(low, { x: 150, y: 90, w: 180, h: 135 });
    expect(region.frac).toBeGreaterThan(0.9);
    expect(regionDiff(low, { x: 600, y: 300, w: 100, h: 100 }).frac).toBe(0);
    const blobs = diffBlobs(low);
    expect(blobs).toHaveLength(1);
    expect(blobs[0]?.box.x).toBeCloseTo(150, -1);
    // faixa (moldura) de 18 pt em volta: só a borda conta
    expect(bandDiff(low, { x: 132, y: 72, w: 216, h: 171 }, { x: 150, y: 90, w: 180, h: 135 }).frac).toBeLessThan(0.5);
    const a = await readRgba(shot);
    const b = await readRgba(ref);
    const c = regionColor(a, b, { x: 150, y: 90, w: 180, h: 135 }, STAGE);
    expect(c?.meanB).toEqual([200, 30, 30]);
    expect(c?.dMean).toBeGreaterThan(100);
  });

  const render = resolve(import.meta.dirname, '../../../local/renders/sub_ep3/s0001.png');
  it.skipIf(!existsSync(render))('renders do PowerPoint são 640×360 (só na máquina do autor)', () => {
    const png = PNG.sync.read(readFileSync(render));
    expect([png.width, png.height]).toEqual([640, 360]);
  });
});

describe('cache de capturas', () => {
  it('ida e volta (gzip), nome seguro e ausente → null', () => {
    const e: CacheEntry = {
      key: 'k',
      slideId: 'ep3.s2761',
      shot: 'shots/ep3/s0157.webp',
      shotSha: 'x',
      stat: null,
      tl: null,
      events: { console: [], requests: [], errors: [] },
      timings: { still: 1, probe: 2, timeline: 3 },
    };
    writeCache(join(tmp, 'cache'), e);
    expect(readCache(join(tmp, 'cache'), 'ep3.s2761')).toEqual(e);
    expect(readCache(join(tmp, 'cache'), 'ep3.s9999')).toBeNull();
  });
});

describe('relatório HTML (offline)', () => {
  const report: SanityReport = {
    format: 'novelo-sanity/1',
    run: {
      projectId: 'demo',
      generatedAt: '2026-10-13T00:00:00.000Z',
      mode: 'static',
      baseUrl: 'http://127.0.0.1:1/',
      player: 'abc',
      durationMs: 1000,
      slides: 2,
      captured: 2,
      cached: 0,
      failed: 0,
      noXml: [],
      noRenders: ['c'],
    },
    summary: { generatedAt: '2026-10-13T00:00:00.000Z', mode: 'static', meanDiff: 0.1, slides: [] },
    totals: {
      bySeverity: { erro: 1, aviso: 0, info: 0 },
      byCategory: {},
      byCode: { 'render.objectMissing': 1 },
      slidesWithFindings: 1,
    },
    slides: [
      {
        slideId: 'c.s256',
        chapter: 'c',
        section: 'x',
        index: 1,
        hidden: false,
        shot: 'shots/c/s0001.webp',
        findings: [
          {
            code: 'render.objectMissing',
            category: 'objeto',
            layer: 'render',
            severity: 'erro',
            message: 'objeto </script><b>x</b> não foi desenhado',
            box: { x: 1, y: 2, w: 3, h: 4 },
          },
        ],
        known: [],
        score: 1000,
      },
    ],
    transitions: [],
    features: [
      { id: 'f', title: 'Conferência', occurrences: [], measures: { a: 1 }, verdict: 'sem-ocorrencia', notes: ['n'] },
    ],
  };
  const html = renderFidelityHtml({ summary: report.summary, slides: [], sanity: report });

  it('autocontido: sem recurso externo, dados embutidos e escapados, todos os códigos na legenda', () => {
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).not.toMatch(/(src|href)="https?:/);
    expect(html).not.toMatch(/<script[^>]+src=/);
    // o `</script>` da mensagem não fecha o bloco de dados
    expect(html.split('</script>')).toHaveLength(3);
    const data = JSON.parse(
      /<script type="application\/json" id="data">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}',
    ) as {
      slides: { slideId: string }[];
    };
    expect(data.slides[0]?.slideId).toBe('c.s256');
    for (const code of Object.keys(SANITY_CODES)) expect(html).toContain(code);
    expect(html).toContain('Conferências da onda 2');
    expect(html).toContain('Sem renders do PowerPoint: c');
  });
});

describe('conferências da onda 2 (traços sintéticos)', () => {
  /** Item com a timeline executada já "capturada". */
  const item = (slide: Slide, tl: CacheEntry['tl'], extra: Partial<CacheEntry> = {}): FeatureItem => ({
    slide,
    chapter: 'c',
    index: 1,
    exp: expectSlide(slide),
    entry: {
      key: 'k',
      slideId: slide.id,
      shot: null,
      shotSha: null,
      stat: null,
      tl,
      events: { console: [], requests: [], errors: [] },
      timings: { still: 0, probe: 0, timeline: 0 },
      ...extra,
    },
    renderPath: null,
  });

  it('wipe(left) de entrada que aparece pela esquerda: confirmado; pela direita: divergente', async () => {
    const wipe = (filter: string): Slide => {
      const s = baseSlide();
      s.timeline = {
        main: [
          {
            trigger: 'auto',
            effects: [
              {
                id: 5,
                target: { object: 'c.s256/2' },
                class: 'entr',
                presetId: 22,
                presetSubtype: 8,
                start: 'with',
                delay: 0,
                behaviors: [
                  { type: 'set', attr: 'style.visibility', delay: 0, dur: 1, fill: 'hold', to: 'visible' },
                  { type: 'animEffect', transition: 'in', filter, delay: 0, dur: 500 },
                ],
              },
            ],
          },
        ],
      };
      return s;
    };
    // inset(topo direita base esquerda): a DIREITA encolhe → a esquerda aparece primeiro
    const fromLeft = timelineProbe(500, 20, {
      'c.s256/2': (t) => ({
        v: t >= 0 ? 1 : 0,
        cx: 200,
        cy: 100,
        clip: t >= 0 && t < 500 ? `inset(0% ${(100 - t / 5).toFixed(1)}% 0% 0%)` : '',
      }),
    });
    const ctx = (tl: CacheEntry['tl']) => ({
      items: [item(wipe('wipe(left)'), tl)],
      outDir: tmp,
      stage: STAGE,
      audits: [],
      project: {} as never,
    });
    const ok = (await checkFeatures(ctx(fromLeft))).find((f) => f.id === 'wipe-entrada');
    expect(ok?.verdict).toBe('confirmado');
    expect(ok?.measures['wipe(left)']).toMatch(/^1\/1/);
    const fromRight = timelineProbe(500, 20, {
      'c.s256/2': (t) => ({
        v: t >= 0 ? 1 : 0,
        cx: 200,
        cy: 100,
        clip: t >= 0 && t < 500 ? `inset(0% 0% 0% ${(100 - t / 5).toFixed(1)}%)` : '',
      }),
    });
    expect((await checkFeatures(ctx(fromRight))).find((f) => f.id === 'wipe-entrada')?.verdict).toBe('divergente');
  });

  it('dois caminhos encadeados: contínuo e terminando no fim do 2º → confirmado; salto na emenda → divergente', async () => {
    const s = baseSlide();
    s.timeline = {
      main: [
        {
          trigger: 'auto',
          effects: [
            motion('c.s256/2', 5, 'M 0 0 L 0.25 0', 0, 1000),
            motion('c.s256/2', 6, 'M 0.25 0 L 0.25 0.5', 1000, 1000),
          ],
        },
      ],
    };
    // forma 2: centro (200, 100); 1º anda 240 pt para a direita, 2º 270 pt para baixo
    const pos = (t: number, gap = 0): { v: number; cx: number; cy: number } => ({
      v: 1,
      cx: 200 + 240 * Math.min(1, Math.max(0, t / 1000)) + (t >= 1000 ? gap : 0),
      cy: 100 + 270 * Math.min(1, Math.max(0, (t - 1000) / 1000)),
    });
    const run = async (gap: number) =>
      (
        await checkFeatures({
          items: [item(s, timelineProbe(2000, 20, { 'c.s256/2': (t) => pos(t, gap) }))],
          outDir: tmp,
          stage: STAGE,
          audits: [],
          project: {} as never,
        })
      ).find((f) => f.id === 'caminhos-encadeados');
    expect((await run(0))?.verdict).toBe('confirmado');
    expect((await run(120))?.verdict).toBe('divergente');
  });

  it('duotom: mesma cor que o PowerPoint → confirmado; cor trocada → divergente; recortes gravados', async () => {
    const s = baseSlide();
    s.objects = [
      image('c.s256/2', 2, 150, 90, 180, 135, {
        image: { asset: 'a0a0a0a0a0a0a0a0', colorOps: [{ op: 'duotone', dark: '#000000', light: '#FF8800' }] },
      }),
    ];
    delete s.timeline;
    const box = { x: 100, y: 60, w: 120, h: 90 };
    const ref = join(tmp, 'ref.png');
    await sharp(Buffer.from(solid(640, 360, [240, 240, 240], { ...box, rgb: [200, 120, 30] }))).toFile(ref);
    const check = async (rgb: [number, number, number]) => {
      const shot = `shots/${rgb.join('-')}.webp`;
      await sharp(Buffer.from(solid(640, 360, [240, 240, 240], { ...box, rgb })))
        .webp({ quality: 95 })
        .toFile(join(tmp, shot.replace('shots/', '')));
      const low = await compareLow(
        await sharp(readFileSync(join(tmp, shot.replace('shots/', ''))))
          .png()
          .toBuffer(),
        readFileSync(ref),
        STAGE,
      );
      const it2: FeatureItem = {
        ...item(s, null, {
          shot: shot.replace('shots/', ''),
          pixels: {
            key: 'r',
            diff: 0,
            diffPixels: 0,
            diffLow: low.diff,
            mask: Buffer.from(low.cells).toString('base64'),
            diffImage: '',
          },
        }),
        renderPath: ref,
      };
      return (await checkFeatures({ items: [it2], outDir: tmp, stage: STAGE, audits: [], project: {} as never })).find(
        (f) => f.id === 'duotone',
      );
    };
    const same = await check([200, 120, 30]);
    expect(same?.verdict).toBe('confirmado');
    expect(same?.crops?.[0]?.ours).toMatch(/^features\/duotone\//);
    expect(existsSync(join(tmp, same?.crops?.[0]?.ours ?? 'x'))).toBe(true);
    expect((await check([30, 60, 200]))?.verdict).toBe('divergente');
  });
});
