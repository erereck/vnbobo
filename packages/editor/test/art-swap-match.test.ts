// @vitest-environment node
/**
 * A1 — pares "imagem do projeto × candidata" (PLANO_F7 A1, pronto (a)): com artes SINTÉTICAS, as versões
 * reduzidas, recomprimidas e levemente cortadas acham a ORIGINAL (revocação ≥ 95 %) e nenhuma imagem diferente — nem
 * a mesma arte em outra cor, nem com um detalhe trocado, nem a SILHUETA de outra pose — vira par (precisão 100 %).
 * Também a regra da marcação (maior × menor × do mesmo tamanho × sem ganho × vetorial que não cresce × cor fora do
 * apertado), a ESCOLHA entre várias candidatas (expressões do mesmo personagem; o empate) e as peças puras da
 * assinatura (forma assimétrica, tinta × fundo branco).
 */
import { ASSET_PIPELINE_DEFAULTS } from '@vnbobo/assets';
import { describe, expect, it } from 'vitest';
import { ART_SWAP } from '../src/art-swap/config.ts';
import { findPairs, judgePair, pairMeasure, type CandidateImage, type CurrentImage } from '../src/art-swap/match.ts';
import {
  areaResize,
  aspectDelta,
  colorDistance,
  dHashOf,
  hashCompare,
  hashDistance,
  inkGap,
  signatureOf,
  type ImageSignature,
} from '../src/art-swap/signature.ts';
import { artPng, artSvg, derive, sharp, sharpDecode, type ArtOptions, type Derive } from './art-swap-support.ts';

const sigOf = async (bytes: Uint8Array): Promise<ImageSignature> => {
  const d = await sharpDecode(bytes, 'raster', ART_SWAP.decodeMaxSide);
  return signatureOf(d.pixels, d.natural);
};

describe('assinatura: peças puras', () => {
  it('redução por média de área é exata (média de blocos; soma preservada; ampliar repete)', () => {
    const src = Float32Array.from([0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150]); // 4×4
    expect([...areaResize(src, 4, 4, 1, 2, 2)]).toEqual([25, 45, 105, 125]);
    const third = areaResize(Float32Array.from([0, 30, 60]), 3, 1, 1, 2, 1); // 1,5 px por célula
    expect([...third].map((v) => +v.toFixed(4))).toEqual([10, 50]);
    expect([...areaResize(Float32Array.from([7]), 1, 1, 1, 3, 2)]).toEqual([7, 7, 7, 7, 7, 7]);
  });

  it('dHash: 64 bits; gradiente → bits constantes; distância de Hamming e proporção', () => {
    const w = 90;
    const h = 80;
    const ramp = new Float32Array(w * h).map((_, i) => 255 - (i % w) * 2); // mais claro à esquerda
    expect(dHashOf(ramp, w, h)).toEqual({ dhash: 'ffffffffffffffff', dmask: 'ffffffffffffffff' });
    expect(
      dHashOf(
        ramp.map((v) => 255 - v),
        w,
        h,
      ).dhash,
    ).toBe('0000000000000000');
    // liso: nenhum bit firme (o empate não decide nada)
    expect(dHashOf(new Float32Array(w * h).fill(128), w, h).dmask).toBe('0000000000000000');
    const a = { dhash: 'ffff0000ffff0000', dmask: 'ffffffff00000000' };
    expect(hashCompare(a, { dhash: '0fff0000ffffffff', dmask: 'ffffffffffffffff' })).toEqual({ distance: 4, bits: 32 });
    expect(hashDistance('ffffffffffffffff', '0000000000000000')).toBe(64);
    expect(hashDistance('f0f0f0f0f0f0f0f0', 'f0f0f0f0f0f0f0f1')).toBe(1);
    expect(aspectDelta({ w: 100, h: 100 }, { w: 103, h: 100 })).toBeCloseTo(0.029, 3);
  });

  it('cor: só as células visíveis nas duas contam (o recorte transparente não é diferença); a pior célula aparece', () => {
    const cell = (r: number, g: number, b: number, a: number): number[] => [r, g, b, a];
    const full = new Uint8Array(Array.from({ length: 4 }, () => cell(200, 10, 10, 255)).flat());
    const clipped = new Uint8Array([
      ...cell(200, 10, 10, 255),
      ...cell(200, 10, 10, 255),
      ...cell(0, 0, 0, 0),
      ...cell(0, 0, 0, 0),
    ]);
    expect(colorDistance(full, clipped)).toEqual({ mean: 0, max: 0, cells: 2 });
    const detail = new Uint8Array([
      ...cell(200, 10, 10, 255),
      ...cell(200, 10, 10, 255),
      ...cell(200, 10, 10, 255),
      ...cell(10, 10, 200, 255),
    ]);
    const d = colorDistance(full, detail);
    expect(d.max).toBeCloseTo(380 / 3, 3);
    expect(d.mean).toBeCloseTo(380 / 12, 3);
    expect(
      colorDistance(
        clipped.map((v, i) => (i % 4 === 3 ? 0 : v)),
        full,
      ),
    ).toEqual({ mean: 255, max: 255, cells: 0 });
    // célula da borda (meio transparente numa, toda visível na outra — sprite salvo sobre branco) não conta
    const edge = new Uint8Array([
      ...cell(200, 10, 10, 255),
      ...cell(200, 10, 10, 128),
      ...cell(0, 0, 0, 0),
      ...cell(0, 0, 0, 0),
    ]);
    const onWhite = new Uint8Array([
      ...cell(200, 10, 10, 255),
      ...cell(228, 133, 133, 255),
      ...cell(255, 255, 255, 255),
      ...cell(255, 255, 255, 255),
    ]);
    expect(colorDistance(edge, onWhite)).toEqual({ mean: 0, max: 0, cells: 1 });
  });

  it('forma: a tinta da atual tem de estar coberta pela candidata (assimétrico; vizinhança de 1 célula)', () => {
    const S = ART_SWAP.maskSide;
    const mask = (f: (x: number, y: number) => boolean): Uint8Array =>
      Uint8Array.from({ length: S * S }, (_, i) => (f(i % S, Math.floor(i / S)) ? 255 : 0));
    const disk = (cx: number, cy: number, r: number): Uint8Array =>
      mask((x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r);
    const a = disk(32, 32, 16);
    const full = mask(() => true);
    expect(inkGap({ ink: a }, { cover: full })).toBe(0); // a candidata desenha A MAIS: vale
    expect(inkGap({ ink: full }, { cover: a })).toBeGreaterThan(0.7); // falta a forma: não vale
    expect(inkGap({ ink: a }, { cover: disk(33, 32, 16) })).toBe(0); // 1 célula de desalinhamento: coberta
    expect(inkGap({ ink: a }, { cover: disk(33, 32, 16) }, 0)).toBeGreaterThan(0);
    expect(inkGap({ ink: a }, { cover: disk(38, 32, 16) })).toBeGreaterThan(0.1); // outra pose
    expect(inkGap({ ink: new Uint8Array(S * S) }, { cover: a })).toBe(0); // sem tinta: nada a cobrir
    expect(() => inkGap({ ink: a }, { cover: new Uint8Array(4) })).toThrow(/tamanhos/);
  });

  it('tinta: o fundo BRANCO de um sprite salvo sem transparência não é tinta; a cobertura é o alfa', () => {
    const w = 64;
    const data = new Uint8Array(w * w * 4);
    for (let i = 0; i < w * w; i++) {
      const left = i % w < w / 2;
      data.set(left ? [20, 20, 20, 255] : [255, 255, 255, 255], i * 4);
    }
    const s = signatureOf({ data, w, h: w });
    const sum = (m: Uint8Array): number => m.reduce((n, v) => n + v, 0) / (255 * m.length);
    expect(sum(s.cover)).toBeCloseTo(1, 5);
    expect(sum(s.ink)).toBeCloseTo(0.5, 2);
    // o mesmo desenho transparente à direita: a mesma tinta, metade da cobertura
    const clear = data.slice();
    for (let i = 0; i < w * w; i++) if (i % w >= w / 2) clear[i * 4 + 3] = 0;
    const t = signatureOf({ data: clear, w, h: w });
    expect(sum(t.cover)).toBeCloseTo(0.5, 2);
    expect(inkGap(s, t)).toBe(0); // a tinta da opaca está toda na transparente
  });

  it('o palco de referência e o teto são os do build (`ASSET_PIPELINE_DEFAULTS`)', () => {
    expect(ART_SWAP.targetStagePx).toEqual(ASSET_PIPELINE_DEFAULTS.targetStagePx);
    expect(ART_SWAP.maxSidePx).toBe(ASSET_PIPELINE_DEFAULTS.maxSidePx);
    expect(ASSET_PIPELINE_DEFAULTS.zoomFactor).toBe(1); // `usage.ts` não aplica folga
  });
});

describe('marcação por padrão (só o que deixa a imagem do jogo MAIOR, com a evidência forte)', () => {
  const sig = (w: number, h: number): ImageSignature => ({
    w,
    h,
    dhash: '0'.repeat(16),
    dmask: 'f'.repeat(16),
    thumb: new Uint8Array(1024),
    cover: new Uint8Array(ART_SWAP.maskSide ** 2),
    ink: new Uint8Array(ART_SWAP.maskSide ** 2),
  });
  const cur = (w: number, h: number, need: { w: number; h: number }): CurrentImage => ({
    asset: 'a'.repeat(16),
    sig: sig(w, h),
    needPx: need,
  });
  const cand = (w: number, h: number, vector = false, svgOnly = false): CandidateImage => ({
    key: 'c',
    sig: sig(w, h),
    vector,
    ...(svgOnly ? { svgOnly } : {}),
  });
  const m = (distance: number, mean: number, max: number) => ({ distance, color: { mean, max, cells: 100 } });
  const need = { w: 640, h: 1340 };
  const tight = m(0, 0.2, 1);

  it.each([
    [
      'maior e a atual aparece ampliada → marcada (o site melhora)',
      cur(159, 334, need),
      cand(476, 1000),
      tight,
      true,
      'bigger',
      true,
    ],
    [
      'maior, distância 4 com a cor só apertada → desmarcada',
      cur(159, 334, need),
      cand(476, 1000),
      m(4, 1.5, 6),
      false,
      'far',
      true,
    ],
    [
      'maior, distância 4 com a cor MUITO apertada (o fundo do SUB) → marcada',
      cur(1000, 996, need),
      cand(2500, 2496),
      m(4, 0.22, 9),
      true,
      'bigger',
      true,
    ],
    [
      'maior, mas uma célula diferente (outra expressão) → desmarcada',
      cur(159, 334, need),
      cand(476, 1000),
      m(0, 0.4, 10),
      false,
      'far',
      true,
    ],
    [
      'maior, mas a cor média longe (recomprimida forte / outra variante) → desmarcada',
      cur(159, 334, need),
      cand(476, 1000),
      m(1, 2.5, 6),
      false,
      'far',
      true,
    ],
    [
      'maior, mas 0,5 % da forma sem cobertura (uma parte mudou de lugar) → desmarcada',
      cur(159, 334, need),
      cand(476, 1000),
      { ...tight, gap: 0.005 },
      false,
      'far',
      true,
    ],
    ['menor → desmarcada', cur(945, 933, need), cand(593, 585), tight, false, 'smaller', false],
    ['do mesmo tamanho (recomprimida) → desmarcada', cur(500, 500, need), cand(505, 503), tight, false, 'same', false],
    [
      'maior, e a atual já cobre o tamanho do jogo → marcada, sem ganho no site',
      cur(716, 866, { w: 190, h: 229 }),
      cand(1432, 1732),
      tight,
      true,
      'bigger',
      false,
    ],
    [
      'vetorial e o jogo pede mais que a atual (mesmo com a raster menor) → marcada',
      cur(2164, 2156, { w: 2400, h: 2400 }),
      cand(806, 805, true),
      m(1, 0.1, 2),
      true,
      'vector',
      true,
    ],
    [
      'vetorial com a raster MAIOR, o jogo não pede mais → marcada, sem ganho no site',
      cur(1144, 1140, { w: 152, h: 152 }),
      cand(2500, 2496, true),
      tight,
      true,
      'vector',
      false,
    ],
    [
      'vetorial com a raster do MESMO tamanho e o jogo não pede mais → desmarcada (nada muda)',
      cur(2500, 2496, { w: 152, h: 152 }),
      cand(2500, 2496, true),
      m(1, 0.01, 1.7),
      false,
      'vectorSame',
      false,
    ],
    [
      'vetorial com a raster MENOR e o jogo não pede mais → desmarcada',
      cur(600, 800, { w: 300, h: 400 }),
      cand(300, 400, true),
      tight,
      false,
      'vectorSame',
      false,
    ],
    [
      'só o SVG e o jogo pede mais que a atual → marcada',
      cur(500, 500, need),
      cand(100, 100, true, true),
      tight,
      true,
      'vector',
      true,
    ],
    [
      'só o SVG e a atual já cobre o jogo → desmarcada',
      cur(500, 500, { w: 200, h: 200 }),
      cand(2000, 2000, true, true),
      tight,
      false,
      'vectorSame',
      false,
    ],
    [
      'vetorial parecida (distância 5) → desmarcada',
      cur(500, 500, need),
      cand(806, 805, true),
      m(5, 2, 5),
      false,
      'far',
      true,
    ],
  ] as const)('%s', (_label, c, k, measure, marked, reason, visibleGain) => {
    expect(judgePair(c, k, measure)).toEqual({ marked, reason, visibleGain });
  });
});

describe('precisão e revocação com artes SINTÉTICAS (PLANO_F7 A1 pronto (a))', () => {
  it('reduzidas/recomprimidas/levemente cortadas acham a original; diferentes, recoloridas e com detalhe trocado não', async () => {
    const ARTS = 32;
    const t0 = performance.now();
    // candidatas: as originais grandes (umas em retrato, outras em paisagem, umas sprite transparente)
    const originals: { seed: number; bytes: Uint8Array; w: number; h: number; transparent: boolean }[] = [];
    for (let i = 0; i < ARTS; i++) {
      const portrait = i % 3 !== 0;
      const w = portrait ? 900 + (i % 4) * 100 : 1600;
      const h = portrait ? 1200 + (i % 5) * 80 : 900 + (i % 3) * 60;
      const transparent = i % 4 === 1;
      originals.push({ seed: 100 + i, bytes: await artPng(100 + i, w, h, { transparent }), w, h, transparent });
    }
    const candidates: CandidateImage[] = [];
    for (const o of originals) candidates.push({ key: `arte-${o.seed}`, sig: await sigOf(o.bytes), vector: false });

    // positivas: 3 versões derivadas de cada original
    const variants: Derive[] = [
      { side: 320, format: 'png' },
      { side: 480, format: 'jpeg', quality: 62 },
      { side: 400, format: 'webp', quality: 70, crop: { l: 0.012, t: 0.008 } },
      { side: 260, format: 'png', crop: { r: 0.015, b: 0.01 } },
    ];
    type Case = { id: string; bytes: Uint8Array; expect: string | null; kind: string };
    const cases: Case[] = [];
    originals.forEach((o, i) => {
      for (const [k, v] of variants.entries()) {
        if ((i + k) % 4 === 3) continue; // 3 de 4 variantes por arte (96 positivas)
        cases.push({ id: `p${i}-${k}`, bytes: new Uint8Array(), expect: `arte-${o.seed}`, kind: `derivada ${k}` });
        (cases.at(-1) as Case & { make?: () => Promise<Uint8Array> }).make = () => derive(o.bytes, v);
      }
    });
    // negativas: artes que não estão entre as candidatas, a MESMA arte em outra cor e com um detalhe trocado
    for (let i = 0; i < ARTS; i++) {
      const o = originals[i] as (typeof originals)[number];
      const neg: [string, () => Promise<Uint8Array>][] = [
        [
          'diferente',
          async () => derive(await artPng(900 + i, o.w, o.h, { transparent: o.transparent }), { side: 360 }),
        ],
        [
          'outra cor',
          async () =>
            derive(await artPng(o.seed, o.w, o.h, { hueShift: 90 + (i % 3) * 60, transparent: o.transparent }), {
              side: 360,
            }),
        ],
        [
          'detalhe trocado',
          async () =>
            derive(await artPng(o.seed, o.w, o.h, { recolorShape: i % 5, transparent: o.transparent }), { side: 360 }),
        ],
      ];
      for (const [kind, make] of neg) {
        cases.push({ id: `n${i}-${kind}`, bytes: new Uint8Array(), expect: null, kind });
        (cases.at(-1) as Case & { make?: () => Promise<Uint8Array> }).make = make;
      }
    }
    const currents: CurrentImage[] = [];
    const want = new Map<string, Case>();
    for (const [n, c] of cases.entries()) {
      const bytes = await (c as Case & { make: () => Promise<Uint8Array> }).make();
      const asset = n.toString(16).padStart(16, '0');
      want.set(asset, c);
      currents.push({ asset, sig: await sigOf(bytes), needPx: { w: 4000, h: 4000 } });
    }
    const pairs = findPairs(currents, candidates);
    const got = new Map(pairs.map((p) => [p.current, p] as const));
    let tp = 0;
    const wrong: string[] = [];
    const missed: string[] = [];
    for (const cur of currents) {
      const c = want.get(cur.asset) as Case;
      const p = got.get(cur.asset);
      if (c.expect && p?.candidate === c.expect) tp++;
      else if (p)
        wrong.push(
          `${c.id} (${c.kind}) → ${p.candidate} d=${p.distance} cor=${p.color.mean.toFixed(1)}/${p.color.max.toFixed(1)}`,
        );
      else if (c.expect) missed.push(`${c.id} (${c.kind})`);
    }
    const positives = cases.filter((c) => c.expect).length;
    const precision = tp / (tp + wrong.length);
    const recall = tp / positives;
    const negatives = cases.length - positives;
    // folgas: as medidas SEM limite das positivas (contra a original) e das negativas (contra a candidata mais
    // parecida na proporção) — para ver que o limiar não está no fio da navalha
    const loose = { maxDistance: 64, maxColorMean: 255, maxColorCell: 255, maxInkGap: 1 };
    const pos = { d: 0, mean: 0, cell: 0, gap: 0 };
    const neg = { d: 64, mean: 255, cell: 255 };
    for (const cur of currents) {
      const c = want.get(cur.asset) as Case;
      if (c.expect) {
        const m = pairMeasure(cur.sig, (candidates.find((k) => k.key === c.expect) as CandidateImage).sig, loose);
        if (!m) continue;
        pos.d = Math.max(pos.d, m.distance);
        pos.mean = Math.max(pos.mean, m.color.mean);
        pos.cell = Math.max(pos.cell, m.color.max);
        pos.gap = Math.max(pos.gap, m.gap);
      } else {
        for (const k of candidates) {
          const m = pairMeasure(cur.sig, k.sig, loose);
          if (!m) continue;
          if (m.color.mean <= ART_SWAP.maxColorMean && m.color.max <= ART_SWAP.maxColorCell)
            neg.d = Math.min(neg.d, m.distance);
          if (m.distance <= ART_SWAP.maxDistance) {
            neg.mean = Math.min(neg.mean, Math.max(m.color.mean, m.color.max > ART_SWAP.maxColorCell ? 255 : 0));
            neg.cell = Math.min(neg.cell, Math.max(m.color.max, m.color.mean > ART_SWAP.maxColorMean ? 255 : 0));
          }
        }
      }
    }
    console.log(
      `[A1] sintéticas: ${ARTS} originais, ${positives} derivadas, ${negatives} negativas (diferente/outra cor/detalhe) — ` +
        `precisão ${(precision * 100).toFixed(1)} %, revocação ${(recall * 100).toFixed(1)} % ` +
        `(${tp}/${positives}); ${((performance.now() - t0) / 1000).toFixed(1)} s` +
        (missed.length ? `; perdidas: ${missed.join(', ')}` : '') +
        `\n[A1] folgas — positivas: distância ≤ ${pos.d}, cor média ≤ ${pos.mean.toFixed(1)}, pior célula ≤ ${pos.cell.toFixed(1)}, ` +
        `forma sem cobertura ≤ ${(pos.gap * 100).toFixed(2)} % (limite ${(ART_SWAP.maxInkGap * 100).toFixed(1)} %); ` +
        `negativas: com a cor passando, distância ≥ ${neg.d}; com a distância passando, média ≥ ${neg.mean.toFixed(1)} ` +
        `(só as que passam na pior célula) e pior célula ≥ ${neg.cell.toFixed(1)} (só as que passam na média)`,
    );
    expect(wrong).toEqual([]);
    expect(precision).toBe(1);
    expect(recall).toBeGreaterThanOrEqual(0.95);
  }, 180_000);

  it('SILHUETAS (a cor não diz nada): outra pose não vira par (nem marcada); a mesma silhueta reduzida/cortada sim', async () => {
    const SIL: ArtOptions = { silhouette: '#151515' };
    const W = 900;
    const H = 1200;
    const svgPng = async (seed: number, o: ArtOptions): Promise<Uint8Array> =>
      new Uint8Array(
        await sharp(Buffer.from(artSvg(seed, W, H, { ...SIL, ...o })))
          .png()
          .toBuffer(),
      );
    const alphaOf = async (b: Uint8Array): Promise<Uint8Array> =>
      new Uint8Array(await sharp(b).ensureAlpha().extractChannel(3).raw().toBuffer());
    /** Fração da forma da atual que a candidata não tem, medida em TODOS os pixels (a verdade, sem miniatura). */
    const trueMiss = async (cur: Uint8Array, cand: Uint8Array): Promise<number> => {
      const a = await alphaOf(cur);
      const b = await alphaOf(cand);
      let total = 0;
      let miss = 0;
      for (let k = 0; k < a.length; k++) {
        total += a[k] as number;
        miss += Math.max(0, (a[k] as number) - (b[k] as number));
      }
      return miss / total;
    };
    const candidates: CandidateImage[] = [];
    type Case = { asset: string; expect: string | null; kind: string; miss: number; sig: ImageSignature };
    const cases: Case[] = [];
    const add = async (bytes: Uint8Array, expectKey: string | null, kind: string, miss = 0): Promise<void> => {
      cases.push({
        asset: cases.length.toString(16).padStart(16, '0'),
        expect: expectKey,
        kind,
        miss,
        sig: await sigOf(bytes),
      });
    };
    for (let i = 0; i < 12; i++) {
      // grupo A: a candidata é a silhueta inteira; a atual em OUTRA pose (a menor forma noutro lugar)
      const full = await svgPng(500 + i, {});
      candidates.push({ key: `inteira-${i}`, sig: await sigOf(full), vector: false });
      await add(await derive(full, { side: 320 }), `inteira-${i}`, 'reduzida');
      await add(
        await derive(full, { side: 400, format: 'webp', quality: 70, crop: { l: 0.012, t: 0.008 } }),
        `inteira-${i}`,
        'cortada',
      );
      const moved = await svgPng(500 + i, { moveSmallest: 0.15 });
      await add(await derive(moved, { side: 320 }), null, 'outra pose', await trueMiss(moved, full));
      // grupo B: a candidata NÃO tem uma parte que a atual tem (a atual tem um braço a mais)
      const dropped = await svgPng(600 + i, { dropSmallest: true });
      const whole = await svgPng(600 + i, {});
      candidates.push({ key: `sem-parte-${i}`, sig: await sigOf(dropped), vector: false });
      await add(await derive(dropped, { side: 320 }), `sem-parte-${i}`, 'reduzida');
      await add(await derive(whole, { side: 320 }), null, 'com a parte a mais', await trueMiss(whole, dropped));
    }
    const currents: CurrentImage[] = cases.map((c) => ({ asset: c.asset, sig: c.sig, needPx: { w: 4000, h: 4000 } }));
    const got = new Map(findPairs(currents, candidates).map((p) => [p.current, p] as const));
    const positives = cases.filter((c) => c.expect);
    const tp = positives.filter((c) => got.get(c.asset)?.candidate === c.expect && got.get(c.asset)?.marked).length;
    // as negativas pela diferença DE VERDADE: ≥ 2 % da forma = outra pose (não pode ser par); 1–2 % = quase a mesma
    // (pode ser par, nunca marcada); < 1 % = uma lasca da menor forma (ou ela estava escondida): na prática a mesma
    const different = cases.filter((c) => !c.expect && c.miss >= 0.02);
    const close = cases.filter((c) => !c.expect && c.miss >= 0.01 && c.miss < 0.02);
    const paired = different.filter((c) => got.has(c.asset));
    const closeMarked = close.filter((c) => got.get(c.asset)?.marked);
    const positivesWrong = positives.filter((c) => got.has(c.asset) && got.get(c.asset)?.candidate !== c.expect);
    // quantas ENGANARIAM sem a conferência de forma (dHash e cor passando): o teste precisa delas
    const fooling = different.filter((c) =>
      candidates.some((k) => pairMeasure(c.sig, k.sig, { maxInkGap: 1 }) !== null),
    ).length;
    console.log(
      `[A1] silhuetas: ${positives.length} positivas (${tp} achadas e marcadas); outra pose de verdade (≥ 2 % da forma): ` +
        `${different.length}, ${fooling} passariam no dHash e na cor sem a conferência de forma, ${paired.length} viraram par; ` +
        `quase a mesma (1–2 %): ${close.length}, ${closeMarked.length} marcadas`,
    );
    expect(paired.map((c) => `${c.kind} (${(c.miss * 100).toFixed(1)} %) → ${got.get(c.asset)?.candidate}`)).toEqual(
      [],
    );
    expect(
      closeMarked.map(
        (c) => `${c.kind} ${(c.miss * 100).toFixed(2)} % forma ${((got.get(c.asset)?.gap ?? 0) * 100).toFixed(2)} %`,
      ),
    ).toEqual([]);
    expect(positivesWrong).toEqual([]);
    expect(tp / positives.length).toBeGreaterThanOrEqual(0.95);
    expect(different.length).toBeGreaterThanOrEqual(8);
    expect(fooling).toBeGreaterThanOrEqual(4);
  }, 180_000);
});

describe('a ESCOLHA entre várias candidatas e a marcação em variantes (expressões, detalhes, acessórios)', () => {
  const W = 900;
  const H = 1200;
  const png = async (svg: string): Promise<Uint8Array> =>
    new Uint8Array(await sharp(Buffer.from(svg)).png().toBuffer());
  const SEEDS = [11, 23, 37, 51, 77, 91];

  it('3 EXPRESSÕES por personagem (mesma pose, rosto ≈ 1 % da área): cada atual fica com a SUA, nunca a errada marcada', async () => {
    const currents: CurrentImage[] = [];
    const candidates: CandidateImage[] = [];
    const want = new Map<string, string>();
    for (const seed of SEEDS) {
      for (const transparent of [true, false]) {
        for (const face of [0, 1, 2]) {
          const big = await png(artSvg(seed, W, H, { transparent, face }));
          const key = `${seed}-${transparent ? 't' : 'o'}-e${face}`;
          candidates.push({ key, sig: await sigOf(big), vector: false });
          const asset = (currents.length + 1).toString(16).padStart(16, '0');
          currents.push({ asset, sig: await sigOf(await derive(big, { side: 320 })), needPx: { w: 1000, h: 1300 } });
          want.set(asset, key);
        }
      }
    }
    const pairs = findPairs(currents, candidates);
    const right = pairs.filter((p) => p.candidate === want.get(p.current));
    const wrong = pairs.filter((p) => p.candidate !== want.get(p.current));
    console.log(
      `[A1] expressões: ${currents.length} atuais, ${right.length} com a SUA (${right.filter((p) => p.marked).length} marcadas), ` +
        `${wrong.length} com outra (${wrong.filter((p) => p.marked).length} marcadas)`,
    );
    expect(wrong.filter((p) => p.marked)).toEqual([]);
    expect(wrong).toEqual([]);
    // a certa vem marcada — ou desmarcada pelo empate/cor (nunca outra coisa), e quase sempre marcada
    for (const p of right.filter((x) => !x.marked)) expect(['ambiguous', 'far']).toContain(p.reason);
    expect(right.filter((p) => p.marked).length).toBeGreaterThanOrEqual(30);
  }, 120_000);

  it('só OUTRA expressão na origem: o par pode existir, mas nunca vem marcado', async () => {
    const currents: CurrentImage[] = [];
    const candidates: CandidateImage[] = [];
    for (const seed of SEEDS) {
      for (const transparent of [true, false]) {
        candidates.push({
          key: `${seed}-${transparent}`,
          sig: await sigOf(await png(artSvg(seed, W, H, { transparent, face: 0 }))),
          vector: false,
        });
        for (const face of [1, 2]) {
          const small = await derive(await png(artSvg(seed, W, H, { transparent, face })), { side: 320 });
          currents.push({
            asset: (currents.length + 1).toString(16).padStart(16, '0'),
            sig: await sigOf(small),
            needPx: { w: 1000, h: 1300 },
          });
        }
      }
    }
    const pairs = findPairs(currents, candidates);
    console.log(
      `[A1] outra expressão sozinha: ${pairs.length} de ${currents.length} viraram par, ${pairs.filter((p) => p.marked).length} marcados`,
    );
    expect(pairs.filter((p) => p.marked)).toEqual([]);
  }, 120_000);

  it('detalhe pequeno a MAIS sobre o desenho (0,3–4 % da área): nunca marcado', async () => {
    const withDetail = (svg: string, frac: number, color: string): string => {
      const r = Math.sqrt((frac * W * H) / Math.PI);
      return svg.replace(
        '</svg>',
        `<ellipse cx="${W * 0.5}" cy="${H * 0.35}" rx="${r}" ry="${r}" fill="${color}" stroke="#1d1a4a" stroke-width="10.8"/></svg>`,
      );
    };
    let n = 0;
    let pairs = 0;
    const marked: string[] = [];
    for (const seed of SEEDS) {
      const base = artSvg(seed, W, H); // fundo opaco: o detalhe cai sempre sobre o desenho
      const current: CurrentImage = {
        asset: 'a'.repeat(16),
        sig: await sigOf(await derive(await png(base), { side: 300 })),
        needPx: { w: 1000, h: 1300 },
      };
      for (const frac of [0.003, 0.006, 0.01, 0.02, 0.04]) {
        for (const color of ['#111111', '#e02020']) {
          const sig = await sigOf(await png(withDetail(base, frac, color)));
          const [p] = findPairs([current], [{ key: `${seed}-${frac}-${color}`, sig, vector: false }]);
          n++;
          if (p) pairs++;
          if (p?.marked) marked.push(`${p.candidate} cor ${p.color.mean.toFixed(2)}/${p.color.max.toFixed(1)}`);
        }
      }
    }
    console.log(`[A1] detalhe a mais: ${n} variantes, ${pairs} viraram par (desmarcadas), ${marked.length} marcadas`);
    expect(marked).toEqual([]);
  }, 120_000);

  it('a mesma pose com um ACESSÓRIO FORA da silhueta (gota de suor) junto da sem: empate — desmarcada', async () => {
    let checked = 0;
    for (const seed of SEEDS) {
      const base = artSvg(seed, W, H, { transparent: true });
      // a gota no canto de cima à esquerda — só vale onde a arte é transparente (conferido abaixo)
      const drop = base.replace(
        '</svg>',
        `<ellipse cx="${W * 0.04}" cy="${H * 0.04}" rx="${W * 0.025}" ry="${H * 0.03}" fill="#38a8ff" stroke="#1d1a4a" stroke-width="8"/></svg>`,
      );
      const plain = await png(base);
      const corner = await sharp(plain)
        .extract({ left: 0, top: 0, width: Math.round(W * 0.08), height: Math.round(H * 0.08) })
        .raw()
        .toBuffer();
      if (corner.some((_, i) => i % 4 === 3 && corner[i] !== 0)) continue; // o canto tem desenho: a gota não fica de fora
      checked++;
      const current: CurrentImage = {
        asset: 'a'.repeat(16),
        sig: await sigOf(await derive(plain, { side: 320 })),
        needPx: { w: 1000, h: 1300 },
      };
      const [p] = findPairs(
        [current],
        [
          { key: 'com-gota', sig: await sigOf(await png(drop)), vector: false },
          { key: 'sem-gota', sig: await sigOf(plain), vector: false },
        ],
      );
      expect(p).toBeDefined();
      // ou escolhe a certa, ou não marca: nunca a com gota MARCADA
      if (p?.candidate === 'com-gota') expect(p.marked).toBe(false);
      if (p && !p.marked) expect(p.reason).toBe('ambiguous');
    }
    expect(checked).toBeGreaterThanOrEqual(3);
  }, 120_000);

  it('a mesma arte em DOIS tamanhos na origem: vale a maior (não é empate)', async () => {
    const big = await artPng(41, 1800, 2400, { transparent: true });
    const mid = await derive(big, { side: 1200 });
    const current: CurrentImage = {
      asset: 'a'.repeat(16),
      sig: await sigOf(await derive(big, { side: 300 })),
      needPx: { w: 2000, h: 2600 },
    };
    const [p] = findPairs(
      [current],
      [
        { key: 'media', sig: await sigOf(mid), vector: false },
        { key: 'grande', sig: await sigOf(big), vector: false },
      ],
    );
    expect(p).toMatchObject({ candidate: 'grande', marked: true, reason: 'bigger', others: 1 });
  }, 60_000);

  it('troca ENCADEADA (A → B, e B → C na mesma proposta): a de A fica desmarcada — o Aplicar padrão nunca é recusado', () => {
    const S = ART_SWAP.maskSide ** 2;
    const thumb = (bump = 0): Uint8Array => {
      const t = new Uint8Array(1024).fill(120);
      for (let i = 3; i < 1024; i += 4) t[i] = 255;
      t[0] = 120 + bump; // uma célula um pouco diferente (C não é a MESMA arte que B entre si, mas é parecida o bastante)
      return t;
    };
    const sig = (w: number, h: number, bump = 0): ImageSignature => ({
      w,
      h,
      dhash: 'f0f0f0f0f0f0f0f0',
      dmask: 'ffffffffffffffff',
      thumb: thumb(bump),
      cover: new Uint8Array(S).fill(255),
      ink: new Uint8Array(S).fill(255),
    });
    const A = 'a'.repeat(16);
    const B = 'b'.repeat(16);
    const pairs = findPairs(
      [
        { asset: A, sig: sig(200, 300), needPx: { w: 2000, h: 3000 } },
        { asset: B, sig: sig(400, 600), needPx: { w: 2000, h: 3000 } },
      ],
      [
        { key: 'b.png', sig: sig(400, 600), assetId: B, vector: false }, // os bytes de B: "já é esta" para B
        { key: 'c.png', sig: sig(800, 1200, 18), vector: false },
      ],
    );
    expect(pairs.map((p) => [p.current, p.candidate, p.marked, p.reason])).toEqual([
      [A, 'b.png', false, 'chain'],
      [B, 'c.png', true, 'bigger'],
    ]);
  });
});
