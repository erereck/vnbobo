// @vitest-environment node
/**
 * A1 — a ANÁLISE e o PLANO de ponta a ponta (sem navegador: o `sharp` faz o papel de `decode.ts`): projeto SINTÉTICO
 * com versões pequenas de artes, origem = `.pptx` sintético lido pelo `ZipReader` da I1 OU a mesma coisa numa pasta.
 * Confere a proposta (marcadas: maior / vetorial; desmarcadas: menor / do mesmo tamanho; fora: outra arte, outra cor,
 * "já é esta"), que só se decodifica o que tem a proporção certa, o plano (o vetor é DESENHADO no tamanho que o jogo
 * pede quando o PNG que veio junto é pequeno) e o comando aplicado (projeto válido, cada objeto com a imagem nova).
 */
import { blobByteSource, ZipReader } from '@vnbobo/importer';
import { collectImageRefs, type AssetId } from '@vnbobo/format';
import { applyPatches } from 'immer';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyzeArtSwap, type Proposal } from '../src/art-swap/analyze.ts';
import { planSwaps, vectorTarget } from '../src/art-swap/apply.ts';
import { folderCandidates, pptxCandidates, type CandidateOrigin } from '../src/art-swap/sources.ts';
import { runCommand } from '../src/doc/command.ts';
import { swapArt } from '../src/doc/commands/art-swap.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import {
  artPng,
  artSvg,
  assetIdOf,
  derive,
  imageObject,
  imageProject,
  pptxWith,
  projectImage,
  sharp,
  sharpDecode,
  sharpRasterize,
  slideWith,
  type ProjectImage,
} from './art-swap-support.ts';
import { docProblems } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

interface World {
  doc: EditorDoc;
  ids: Record<string, AssetId>;
  bytes: Map<AssetId, Uint8Array>;
  media: Record<string, Uint8Array>;
  decoded: { n: number };
}

let world: World;

beforeAll(async () => {
  const A = await artPng(11, 900, 1200, { transparent: true }); // sprite
  const B = await artPng(12, 1600, 900); // fundo
  const Csvg = new TextEncoder().encode(artSvg(13, 600, 600)); // vetorial
  const Cpng = new Uint8Array(await sharp(Csvg, { density: 72 }).resize(300, 300).png().toBuffer());
  const D = await artPng(14, 800, 800);
  const E = await artPng(15, 1000, 700);
  const F = await artPng(16, 700, 700);
  const G = await artPng(17, 1200, 800);
  const H = await artPng(18, 640, 480);
  const images: ProjectImage[] = [
    await projectImage(await derive(A, { side: 200 }), 'a.png'), // ampliada no jogo → marcada (maior)
    await projectImage(await derive(B, { side: 640, format: 'jpeg', quality: 75 }), 'b.jpg'), // fundo → marcada
    await projectImage(Cpng, 'c.png'), // a raster do vetor → marcada (vetorial)
    await projectImage(await derive(D, { side: 400 }), 'd.png'), // a candidata é MENOR → desmarcada
    await projectImage(await derive(E, { side: 500 }), 'e.png'), // do mesmo tamanho, recomprimida → desmarcada
    await projectImage(F, 'f.png'), // sem candidata
    await projectImage(
      await derive(await artPng(11, 900, 1200, { transparent: true, hueShift: 120 }), { side: 200 }),
      'r.png',
    ), // A em OUTRA cor
    await projectImage(H, 'h.png'), // a candidata tem os MESMOS bytes ("já é esta")
  ];
  const [a, b, c, d, e, f, r, h] = images as [
    ProjectImage,
    ProjectImage,
    ProjectImage,
    ProjectImage,
    ProjectImage,
    ProjectImage,
    ProjectImage,
    ProjectImage,
  ];
  const doc = imageProject(images, [
    slideWith(
      'c.s1',
      [imageObject('c.s1/1', a.id, 100, 50, 150, 200), imageObject('c.s1/2', c.id, 500, 100, 300, 300)],
      {
        type: 'image',
        image: { asset: b.id },
        mode: 'stretch',
      } as never,
    ),
    slideWith('c.s2', [
      imageObject('c.s2/1', d.id, 0, 0, 400, 400),
      imageObject('c.s2/2', e.id, 400, 0, 250, 175),
      imageObject('c.s2/3', f.id, 0, 0, 100, 100),
      imageObject('c.s2/4', r.id, 600, 0, 150, 200),
      imageObject('c.s2/5', h.id, 0, 300, 320, 240),
      imageObject('c.s2/6', a.id, 700, 300, 75, 100),
    ]),
  ]);
  const media: Record<string, Uint8Array> = {
    'image1.png': A,
    'image2.png': B,
    'image3.png': new Uint8Array(await sharp(Csvg, { density: 72 }).resize(150, 150).png().toBuffer()), // o PNG que acompanha o SVG: PEQUENO
    'image4.svg': Csvg,
    'image5.png': await derive(D, { side: 250 }),
    'image6.jpeg': await derive(E, { side: 500, format: 'jpeg', quality: 80 }),
    'image7.png': G,
    'image8.png': H,
  };
  const bytes = new Map(images.map((i) => [i.id, i.bytes] as const));
  world = {
    doc,
    ids: { a: a.id, b: b.id, c: c.id, d: d.id, e: e.id, f: f.id, r: r.id, h: h.id },
    bytes,
    media,
    decoded: { n: 0 },
  };
}, 60_000);

async function analyze(origin: CandidateOrigin): Promise<Proposal> {
  world.decoded.n = 0;
  return analyzeArtSwap({
    doc: world.doc,
    origin,
    readAsset: async (id) => world.bytes.get(id) as Uint8Array,
    decode: async (b, kind, max) => {
      world.decoded.n++;
      return sharpDecode(b, kind, max);
    },
    assetIdOf,
  });
}

const summary = (p: Proposal): Record<string, string> =>
  Object.fromEntries(
    p.rows.map((r) => [
      Object.entries(world.ids).find(([, id]) => id === r.current)?.[0] ?? r.current,
      `${r.candidate.split('/').pop()} ${r.marked ? 'MARCADA' : 'desmarcada'} ${r.reason}${r.visibleGain ? ' (site melhora)' : ''}`,
    ]),
  );

describe('análise: .pptx pelo ZipReader da I1 e a mesma origem numa pasta', () => {
  it('a proposta: maior e vetorial marcadas; menor e do mesmo tamanho desmarcadas; outra cor e "já é esta" fora', async () => {
    const pkg = pptxWith(world.media, [['image3.png', 'image4.svg']]);
    const zip = await ZipReader.open(blobByteSource(new Blob([pkg as Uint8Array<ArrayBuffer>])));
    const origin = await pptxCandidates('Artes.pptx', zip);
    const p = await analyze(origin);
    await origin.close();
    expect(summary(p)).toEqual({
      a: 'image1.png MARCADA bigger (site melhora)',
      b: 'image2.png MARCADA bigger (site melhora)',
      c: 'image3.png MARCADA vector (site melhora)',
      d: 'image5.png desmarcada smaller',
      e: 'image6.jpeg desmarcada same',
    });
    expect(p.stats).toMatchObject({ candidates: 7, pairs: 5, marked: 3, identical: 1, skipped: 0 });
    // "onde é usada" e o tamanho necessário (px no palco de 1920): a do sprite aparece em 2 objetos de 1 slide… e no 2º
    const rowA = p.rows.find((r) => r.current === world.ids['a']);
    expect(rowA?.use.objects).toBe(2);
    expect(rowA?.use.slides).toEqual(['c.s1', 'c.s2']);
    expect(rowA?.needPx).toEqual({ w: 300, h: 400 });
    expect(p.rows.find((r) => r.current === world.ids['b'])?.needPx).toEqual({ w: 1920, h: 1080 });
    // só se decodifica quem tem a proporção de alguém do outro lado (a G — 3:2 — e a F não têm par de proporção)
    console.log(
      `[A1] análise sintética: ${p.stats.decodedCandidates}/${p.stats.candidates} candidatas e ${p.stats.decodedCurrents}/${p.stats.currents} imagens do projeto decodificadas (${world.decoded.n} decodificações)`,
    );
    expect(p.stats.decodedCandidates).toBeLessThan(p.stats.candidates);
  });

  it('a mesma arte numa PASTA (o SVG ao lado do PNG de mesmo nome) dá os mesmos pares', async () => {
    const file = (b: Uint8Array) => ({ size: b.byteLength, arrayBuffer: async () => b.slice().buffer });
    const m = world.media;
    const origin = folderCandidates('Artes', [
      { path: 'sprites/heroi.png', file: file(m['image1.png'] as Uint8Array) },
      { path: 'fundos/praia.png', file: file(m['image2.png'] as Uint8Array) },
      { path: 'icones/sol.png', file: file(m['image3.png'] as Uint8Array) },
      { path: 'icones/sol.svg', file: file(m['image4.svg'] as Uint8Array) },
      { path: 'velho/menor.png', file: file(m['image5.png'] as Uint8Array) },
      { path: 'velho/mesma.jpeg', file: file(m['image6.jpeg'] as Uint8Array) },
      { path: 'outra.png', file: file(m['image7.png'] as Uint8Array) },
    ]);
    const p = await analyze(origin);
    expect(summary(p)).toEqual({
      a: 'heroi.png MARCADA bigger (site melhora)',
      b: 'praia.png MARCADA bigger (site melhora)',
      c: 'sol.png MARCADA vector (site melhora)',
      d: 'menor.png desmarcada smaller',
      e: 'mesma.jpeg desmarcada same',
    });
  });

  it('cancelar para a análise (AbortSignal)', async () => {
    const ctl = new AbortController();
    const origin = folderCandidates(
      'x',
      Object.entries(world.media).map(([k, b]) => ({
        path: k,
        file: { size: b.byteLength, arrayBuffer: async () => b.slice().buffer },
      })),
    );
    const p = analyzeArtSwap({
      doc: world.doc,
      origin,
      readAsset: async (id) => world.bytes.get(id) as Uint8Array,
      decode: async (b, k, max) => {
        ctl.abort();
        return sharpDecode(b, k, max);
      },
      assetIdOf,
      signal: ctl.signal,
    });
    await expect(p).rejects.toThrow();
  });
});

describe('plano + comando', () => {
  it('o vetor com PNG pequeno é desenhado no tamanho necessário; o comando troca e o projeto continua válido', async () => {
    const pkg = pptxWith(world.media, [['image3.png', 'image4.svg']]);
    const origin = await pptxCandidates(
      'Artes.pptx',
      await ZipReader.open(blobByteSource(new Blob([pkg as Uint8Array<ArrayBuffer>]))),
    );
    const p = await analyze(origin);
    const marked = new Set(p.rows.filter((r) => r.marked).map((r) => r.current));
    const plan = await planSwaps(p.rows, marked, {
      assetIdOf,
      rasterize: sharpRasterize,
      originName: 'Artes.pptx',
      originKind: 'pptx',
    });
    expect(plan.rasterized).toBe(1);
    expect(plan.args.swaps).toHaveLength(3);
    const c = plan.args.swaps.find((s) => s.from === world.ids['c']);
    expect(c?.svg).toBeDefined();
    const cEntry = plan.args.entries?.[c?.to as string];
    // a imagem do jogo é 300 × 300 pt → 600 × 600 px no palco de referência; o PNG que veio junto tinha 150
    expect([cEntry?.w, cEntry?.h]).toEqual([600, 600]);
    expect(plan.args.entries?.[c?.svg as string]?.mime).toBe('image/svg+xml');
    expect(cEntry?.origin).toEqual([{ file: 'Artes.pptx', part: 'ppt/media/image4.svg' }]);
    const a = plan.args.swaps.find((s) => s.from === world.ids['a']);
    expect(plan.args.entries?.[a?.to as string]).toMatchObject({
      w: 900,
      h: 1200,
      hasAlpha: true,
      origin: [{ file: 'Artes.pptx', part: 'ppt/media/image1.png' }],
    });
    expect(plan.media.map((m) => m.id).sort()).toEqual(Object.keys(plan.args.entries ?? {}).sort());
    await origin.close();

    const r = runCommand(world.doc, swapArt, plan.args, { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
    expect(docProblems(r.doc)).toEqual([]);
    const refs = (id: string) => collectImageRefs(viewSlide(r.doc, id) as never).map((x) => x.asset);
    const to = (k: string) => plan.args.swaps.find((s) => s.from === world.ids[k])?.to;
    expect(refs('c.s1')).toEqual([to('b'), to('a'), to('c')]);
    expect(refs('c.s2')).toEqual([
      world.ids['d'],
      world.ids['e'],
      world.ids['f'],
      world.ids['r'],
      world.ids['h'],
      to('a'),
    ]);
    expect(applyPatches(r.doc, r.inverse)).toEqual(world.doc);
  });

  it('sem quem desenhe o SVG, a raster que NÃO cobre o necessário é recusada (a troca nunca deixa a imagem menor)', async () => {
    const pkg = pptxWith(world.media, [['image3.png', 'image4.svg']]);
    const origin = await pptxCandidates(
      'Artes.pptx',
      await ZipReader.open(blobByteSource(new Blob([pkg as Uint8Array<ArrayBuffer>]))),
    );
    const p = await analyze(origin);
    const c = p.rows.find((r) => r.current === world.ids['c']);
    expect(c?.reason).toBe('vector');
    await expect(
      planSwaps(p.rows, new Set([c?.current as AssetId]), { assetIdOf, originName: 'Artes.pptx', originKind: 'pptx' }),
    ).rejects.toThrow(/menor do que o jogo precisa/);
    // com a raster que cobre (a do sprite, sem vetor) o plano sai normalmente sem o desenhista
    const a = p.rows.find((r) => r.current === world.ids['a']);
    const plan = await planSwaps(p.rows, new Set([a?.current as AssetId]), {
      assetIdOf,
      originName: 'Artes.pptx',
      originKind: 'pptx',
    });
    expect(plan.args.swaps).toHaveLength(1);
    await origin.close();
  });

  it('vectorTarget: cobre o necessário E o tamanho atual, na proporção do SVG, com o teto do build', () => {
    expect(
      vectorTarget({ needPx: { w: 600, h: 600 }, entry: { w: 300, h: 300 } as never }, { w: 100, h: 100 }),
    ).toEqual({ w: 600, h: 600 });
    expect(
      vectorTarget({ needPx: { w: 400, h: 100 }, entry: { w: 900, h: 450 } as never }, { w: 200, h: 100 }),
    ).toEqual({ w: 900, h: 450 });
    expect(vectorTarget({ needPx: { w: 9000, h: 9000 }, entry: { w: 10, h: 10 } as never }, { w: 50, h: 25 })).toEqual({
      w: 4096,
      h: 2048,
    });
  });
});
