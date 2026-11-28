import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { imageVariantKey, type ColorOp, type Project, type SectionFile } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { planImageVariants } from '../src/index.ts';
import { planImages } from '../src/plan.ts';
import { assetEntry, slide, syntheticProject } from './helpers.ts';

const FIXTURE = join(import.meta.dirname, '..', '..', 'format', 'fixtures', 'minimal');

async function loadFixture(): Promise<{ project: Project; sections: SectionFile[] }> {
  const project = JSON.parse(await readFile(join(FIXTURE, 'project.json'), 'utf8')) as Project;
  const sections: SectionFile[] = [];
  for (const ch of project.chapters)
    for (const s of ch.sections)
      sections.push(JSON.parse(await readFile(join(FIXTURE, s.file), 'utf8')) as SectionFile);
  return { project, sections };
}

const img = (id: string, asset: string, x: Record<string, unknown> = {}) =>
  ({ id, name: id, kind: 'image', x: 0, y: 0, w: 100, h: 50, image: { asset }, ...x }) as never;

describe('planImageVariants: uma variante por (asset, colorOps), maxPx = maior tamanho exibido × 2 (1920/960)', () => {
  it('fixture minimal: logo recortado (200/0,75 × 200) e fundo esticado (960 × 540) → 1920 × 1080', async () => {
    const { project, sections } = await loadFixture();
    const plan = planImageVariants(project, sections);
    expect(plan).toEqual([{ key: 'b0bddbff73a4d537', asset: 'b0bddbff73a4d537', maxPx: { w: 1920, h: 1080 } }]);
  });

  it('colorOps geram outra chave; recorte, inserções, ladrilho, raster, grupo, pôster, texto e animScale', () => {
    const gray: ColorOp[] = [{ op: 'grayscale' }];
    const assets = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((k) => [k, assetEntry(k, { w: 4000, h: 4000 })]),
    );
    const s1 = slide(
      'c.s1',
      [
        img('c.s1/1', 'a', { w: 100, h: 50, image: { asset: 'a', crop: { l: 0.25, r: 0.25, t: 0, b: 0.5 } } }),
        img('c.s1/2', 'a', { w: 300, h: 10, image: { asset: 'a', colorOps: gray } }),
        img('c.s1/3', 'b', { w: 100, h: 100, stretchInsets: { l: -0.5, r: -0.5, t: 0, b: 0 } }),
        {
          id: 'c.s1/4',
          name: 'grupo',
          kind: 'group',
          x: 0,
          y: 0,
          w: 50,
          h: 50,
          children: [
            {
              id: 'c.s1/5',
              name: 'forma',
              kind: 'shape',
              x: 0,
              y: 0,
              w: 40,
              h: 20,
              geometry: { preset: 'rect' },
              fill: {
                type: 'image',
                image: { asset: 'c' },
                mode: 'tile',
                tile: { w: 30, h: 15, offsetX: 0, offsetY: 0 },
              },
              raster: { asset: 'd', reason: 'decorativeFont', box: { x: -5, y: -5, w: 60, h: 30 } },
              text: {
                insets: { l: 0, t: 0, r: 0, b: 0 },
                anchor: 't',
                wrap: true,
                autofit: 'none',
                paragraphs: [
                  { runs: [{ text: 'x', fill: { type: 'image', image: { asset: 'e' }, mode: 'stretch' } }] },
                ],
              },
            },
          ],
        },
        {
          id: 'c.s1/6',
          name: 'video',
          kind: 'media',
          x: 0,
          y: 0,
          w: 64,
          h: 36,
          media: { asset: 'm', type: 'video' },
          poster: { asset: 'f' },
        },
        img('c.s1/7', 'g', { w: 100, h: 100 }),
      ] as never,
      {
        timeline: {
          main: [
            {
              trigger: 'auto',
              effects: [
                {
                  target: { object: 'c.s1/7' },
                  class: 'emph',
                  start: 'with',
                  delay: 0,
                  behaviors: [{ type: 'animScale', delay: 0, dur: 500, by: [1.5, 1.5] }],
                },
              ],
            },
          ],
        },
      } as never,
    );
    const { project, sections } = syntheticProject(assets, [s1]);
    const plan = Object.fromEntries(planImageVariants(project, sections).map((r) => [r.key, r.maxPx]));
    // a: 100/0,5 = 200 pt × 50/0,5 = 100 pt → 400 × 200 px
    expect(plan['a']).toEqual({ w: 400, h: 200 });
    // a + cinza: 300 × 10 pt
    expect(plan[imageVariantKey({ asset: 'a', colorOps: gray })]).toEqual({ w: 600, h: 20 });
    // b: inserções negativas esticam para fora: 100 × 2 = 200 pt
    expect(plan['b']).toEqual({ w: 400, h: 200 });
    expect(plan['c']).toEqual({ w: 60, h: 30 }); // ladrilho 30 × 15 pt
    expect(plan['d']).toEqual({ w: 120, h: 60 }); // raster box 60 × 30
    expect(plan['e']).toEqual({ w: 80, h: 40 }); // texto: caixa da forma
    expect(plan['f']).toEqual({ w: 128, h: 72 }); // pôster
    expect(plan['g']).toEqual({ w: 300, h: 300 }); // animScale 1,5 × 100 pt
    expect(Object.keys(plan)).toHaveLength(8);
  });

  it('setImage: caixa do alvo; expressão vale para todas as imagens; não-imagens fora', () => {
    const assets = {
      a: assetEntry('a', { w: 2000, h: 2000 }),
      b: assetEntry('b', { w: 2000, h: 1000 }),
      // o displayMax do importador (do asset inteiro) não entra numa chave que o plano calculou
      c: assetEntry('c', { w: 500, h: 500, displayMax: { w: 400, h: 300 } }),
      w: assetEntry('w', { kind: 'other', mime: 'image/wmf' }),
    };
    const s1 = slide('c.s1', [
      img('c.s1/1', 'a', { w: 50, h: 50, on: { click: [{ do: 'setImage', target: 'c.s1/1', asset: 'b' }] } }),
      img('c.s1/2', 'c', { w: 10, h: 10 }),
      img('c.s1/3', 'w'),
    ] as never);
    const { project, sections } = syntheticProject(assets, [s1]);
    const plan = Object.fromEntries(planImageVariants(project, sections).map((r) => [r.key, r.maxPx]));
    expect(plan).toEqual({ a: { w: 100, h: 100 }, b: { w: 100, h: 100 }, c: { w: 20, h: 20 } });
    // expressão: todas as imagens com pelo menos a caixa do alvo (300 × 200 pt → 600 × 400 px)
    const s2 = slide('c.s2', [
      img('c.s2/1', 'a', { w: 300, h: 200, on: { click: [{ do: 'setImage', target: 'c.s2/1', assetExpr: '"b"' }] } }),
      img('c.s2/2', 'b', { w: 10, h: 10 }),
      img('c.s2/3', 'c', { w: 10, h: 10 }),
    ] as never);
    const dyn = syntheticProject(assets, [s2]);
    const plan2 = Object.fromEntries(planImageVariants(dyn.project, dyn.sections).map((r) => [r.key, r.maxPx]));
    expect(plan2).toEqual({ a: { w: 600, h: 400 }, b: { w: 600, h: 400 }, c: { w: 600, h: 400 } });
  });

  it('displayMax (um valor por ASSET) não infla a variante que só aparece pequena; vale sem uso em slide', () => {
    const gray: ColorOp[] = [{ op: 'grayscale' }];
    const assets = {
      // o importador junta TODOS os usos: 300 × 200 pt é o da variante cinza
      a: assetEntry('a', { w: 4000, h: 4000, displayMax: { w: 300, h: 200 } }),
      // sem uso em slide, mas o importador a viu maior que o palco (recortada): vale o maior
      t: assetEntry('t', { w: 4000, h: 4000, displayMax: { w: 1200, h: 800 } }),
      // sem uso em slide com displayMax pequeno: o palco inteiro continua valendo
      u: assetEntry('u', { w: 4000, h: 4000, displayMax: { w: 10, h: 10 } }),
    };
    const s1 = slide('c.s1', [
      img('c.s1/1', 'a', { w: 50, h: 40 }),
      img('c.s1/2', 'a', { w: 300, h: 200, image: { asset: 'a', colorOps: gray } }),
    ] as never);
    const { project, sections } = syntheticProject(assets, [s1]);
    const plan = Object.fromEntries(planImageVariants(project, sections).map((r) => [r.key, r.maxPx]));
    expect(plan).toEqual({
      a: { w: 100, h: 80 }, // o seu uso (50 × 40 pt), não o da variante cinza
      [imageVariantKey({ asset: 'a', colorOps: gray })]: { w: 600, h: 400 },
      t: { w: 2400, h: 1600 },
      u: { w: 1920, h: 1080 },
    });
    // o mesmo plano sem displayMax nenhum nas imagens usadas (o plano já vê todos os usos)
    const bare = structuredClone(project);
    delete bare.assets['a']?.displayMax;
    expect(planImageVariants(bare, sections).find((r) => r.key === 'a')?.maxPx).toEqual({ w: 100, h: 80 });
  });

  it('alvo de setImage em OUTRO slide (ObjectId, identidade, layout): a maior caixa de lá, não o natural', () => {
    const assets = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((k) => [k, assetEntry(k, { w: 4000, h: 4000 })]));
    // a identidade aparece em dois slides (150 × 100 e 300 × 50 pt): vale o maior de cada lado
    const s1 = slide('c.s1', [
      img('c.s1/1', 'a', { w: 150, h: 100, identity: 'ep:carta' }),
      img('c.s1/2', 'a', { w: 40, h: 30 }),
    ] as never);
    const s2 = slide(
      'c.s2',
      [img('c.s2/1', 'a', { w: 300, h: 50, identity: 'ep:carta' })] as never,
      {
        onEnter: [
          { do: 'setImage', target: { identity: 'ep:carta' }, asset: 'b' },
          { do: 'setImage', target: 'c.s1/2', asset: 'c' },
          { do: 'setImage', target: 'layout:l/retrato', asset: 'd' },
        ],
      } as never,
    );
    const { project, sections } = syntheticProject(assets, [s1, s2]);
    project.layouts = [{ id: 'l', name: 'L', objects: [img('layout:l/retrato', 'e', { w: 120, h: 160 })] }] as never;
    const plan = Object.fromEntries(planImageVariants(project, sections).map((r) => [r.key, r.maxPx]));
    expect(plan).toEqual({
      a: { w: 600, h: 200 },
      b: { w: 600, h: 200 }, // identidade: max(150, 300) × max(100, 50) pt
      c: { w: 80, h: 60 }, // ObjectId do slide 1, ação no slide 2
      d: { w: 240, h: 320 }, // objeto de layout
      e: { w: 240, h: 320 },
    });
    // expressão com alvo em outro slide: a caixa de lá vale para todas (não o tamanho natural)
    const s3 = slide(
      'c.s3',
      [] as never,
      {
        onEnter: [{ do: 'setImage', target: 'c.s1/2', assetExpr: 'table("cartas", 1, "img")' }],
      } as never,
    );
    const dyn = syntheticProject(assets, [s1, s3]);
    const plan2 = Object.fromEntries(planImageVariants(dyn.project, dyn.sections).map((r) => [r.key, r.maxPx]));
    expect(plan2['a']).toEqual({ w: 300, h: 200 });
    // b…e não aparecem em slide: o palco inteiro (≥ a caixa do alvo)
    for (const k of ['b', 'c', 'd', 'e']) expect(plan2[k]).toEqual({ w: 1920, h: 1080 });
  });

  it('alvo inexistente no projeto inteiro: a ação não exibe nada e não aumenta nenhuma imagem', () => {
    const assets = {
      a: assetEntry('a', { w: 4000, h: 4000 }),
      b: assetEntry('b', { w: 4000, h: 4000 }),
    };
    const objects = [img('c.s1/1', 'a', { w: 100, h: 50 }), img('c.s1/2', 'b', { w: 10, h: 10 })] as never;
    const base = syntheticProject(assets, [slide('c.s1', objects)]);
    const expected = planImageVariants(base.project, base.sections);
    expect(expected.map((r) => r.maxPx)).toEqual([
      { w: 200, h: 100 },
      { w: 20, h: 20 },
    ]);
    const onEnter = [
      { do: 'setImage', target: { identity: 'fora:do-slide' }, assetExpr: 'table("cartas", "x", "img")' },
      { do: 'setImage', target: 'c.s9/9', asset: 'b' },
    ];
    const out = syntheticProject(assets, [slide('c.s1', objects, { onEnter } as never)]);
    expect(planImageVariants(out.project, out.sections)).toEqual(expected);
  });

  it('imagem sem uso em slide (tabelas, módulos) → palco inteiro; alternativa ImageRef.svg sozinha não entra', () => {
    const assets = {
      a: assetEntry('a', { w: 800, h: 800 }),
      carta: assetEntry('carta', { w: 2471, h: 2475 }),
      vetor: assetEntry('vetor', { mime: 'image/svg+xml' }),
      usado: assetEntry('usado', { mime: 'image/svg+xml' }),
      wmf: assetEntry('wmf', { kind: 'other', mime: 'image/wmf' }),
      som: assetEntry('som', { kind: 'audio', mime: 'audio/mpeg' }),
    };
    const s = slide('c.s1', [
      img('c.s1/1', 'a', { w: 100, h: 100, image: { asset: 'a', svg: 'vetor' } }),
      img('c.s1/2', 'a', { w: 50, h: 50, image: { asset: 'a', svg: 'usado' } }),
      img('c.s1/3', 'usado', { w: 30, h: 30 }),
    ] as never);
    const { project, sections } = syntheticProject(assets, [s]);
    const plan = planImages(project, sections);
    expect(plan.unplaced).toEqual(['carta']);
    expect(plan.svgOnly).toEqual(['vetor']);
    expect(Object.fromEntries(plan.requests.map((r) => [r.key, r.maxPx]))).toEqual({
      a: { w: 200, h: 200 },
      carta: { w: 1920, h: 1080 }, // a saída cobre o palco: 2471 × 2475 → 1920 × 1923
      usado: { w: 60, h: 60 },
    });
    // com expressão: a alternativa SVG continua fora (o render nunca pede o svgBlip)
    const dyn = slide('c.s2', [
      img('c.s2/1', 'a', {
        w: 400,
        h: 300,
        image: { asset: 'a', svg: 'vetor' },
        on: { click: [{ do: 'setImage', target: 'c.s2/1', assetExpr: '"carta"' }] },
      }),
    ] as never);
    const p2 = syntheticProject(assets, [dyn]);
    const plan2 = planImages(p2.project, p2.sections);
    expect(plan2.requests.map((r) => r.key)).toEqual(['a', 'carta', 'usado']);
    expect(plan2.svgOnly).toEqual(['vetor']);
    expect(plan2.unplaced).toEqual(['carta', 'usado']);
  });

  it('setImage com expressão: imagem usada pequena em outro lugar vale também no tamanho do alvo', () => {
    // A miniatura da carta (20 × 20 pt) não pode virar a carta grande (400 × 400 pt) borrada.
    const assets = { carta: assetEntry('carta', { w: 1024, h: 1024 }), fundo: assetEntry('fundo', { w: 64, h: 64 }) };
    const s = slide('c.s1', [
      img('c.s1/1', 'carta', { w: 20, h: 20 }),
      img('c.s1/2', 'fundo', {
        w: 400,
        h: 400,
        on: { click: [{ do: 'setImage', target: 'c.s1/2', assetExpr: 'table("cartas", 1, "img")' }] },
      }),
    ] as never);
    const { project, sections } = syntheticProject(assets, [s]);
    const plan = Object.fromEntries(planImageVariants(project, sections).map((r) => [r.key, r.maxPx]));
    expect(plan['carta']).toEqual({ w: 800, h: 800 });
    // nunca amplia além do natural (o teto fica com `outputSize` na conversão)
    expect(plan['fundo']).toEqual({ w: 800, h: 800 });
  });

  it('teto de maxSidePx e ordem determinística', () => {
    const assets = { z: assetEntry('z'), y: assetEntry('y') };
    const s = slide('c.s1', [img('c.s1/1', 'z', { w: 5000, h: 100 }), img('c.s1/2', 'y')] as never);
    const { project, sections } = syntheticProject(assets, [s]);
    const plan = planImageVariants(project, sections);
    expect(plan.map((r) => r.key)).toEqual(['y', 'z']);
    expect(plan[1]?.maxPx).toEqual({ w: 4096, h: 200 });
  });
});
