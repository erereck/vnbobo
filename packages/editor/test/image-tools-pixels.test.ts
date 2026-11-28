// @vitest-environment node
/**
 * M1 — as peças PURAS das ferramentas de imagem, contra referências independentes:
 * - PNG EXATO (`png.ts`): decodificar todos os tipos/profundidades contra o `sharp` (o que o servidor lê),
 *   `tRNS`, entrelaçado recusado; codificar sem perda (ida e volta pelo `sharp`), RGB quando opaca, `pHYs`;
 * - Lab (`lab.ts`): valores conhecidos e o erro da quantização;
 * - Cor Transparente com tolerância (`transparent-color.ts`): imagem toda × área ligada, rampa e descontaminação;
 * - borda suave (`matte.ts`): o alfa da borda segue a cobertura verdadeira do antialias;
 * - Cortar para Proporção (`crop-ratio.ts`);
 * - o MOTOR do Worker (`engine.ts`) com dependências de Node: sessão, prévia, PNG + SHA-256, assar `colorOps`.
 */
import { applyColorOps } from '@vnbobo/assets/color-ops';
import type { ColorOp } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { cropToRatio } from '../src/image-tools/crop-ratio.ts';
import { createImageToolsEngine } from '../src/image-tools/engine.ts';
import { deltaE, labImage, rgbToLab, unitsToLab } from '../src/image-tools/lab.ts';
import { applyMatte } from '../src/image-tools/matte.ts';
import { decodePng, encodePng, streamDeflate, streamInflate } from '../src/image-tools/png.ts';
import { MAX_TOLERANCE, type FromImageWorker, type ToImageWorker } from '../src/image-tools/protocol.ts';
import { transparentColor } from '../src/image-tools/transparent-color.ts';
import { circle, render, rng } from './image-tools-synth.ts';
import {
  nodeDeflate,
  nodeDeps,
  nodeInflate,
  sha256Hex,
  sharp,
  sharpPng,
  sharpRgba,
  synthPng,
} from './image-tools-support.ts';

/** Imagem RGBA de teste com todos os valores de alfa e cores variadas. */
function testRgba(w: number, h: number, seed = 1, alpha = true): Uint8Array {
  const r = rng(seed);
  const out = new Uint8Array(w * h * 4);
  for (let p = 0; p < w * h; p++) {
    out[p * 4] = Math.floor(r() * 256);
    out[p * 4 + 1] = (p * 7) & 255;
    out[p * 4 + 2] = Math.floor(r() * 256);
    out[p * 4 + 3] = alpha ? (p * 13) & 255 : 255;
  }
  return out;
}

const maxDiff = (a: ArrayLike<number>, b: ArrayLike<number>): number => {
  let m = 0;
  for (let i = 0; i < a.length; i++) m = Math.max(m, Math.abs((a[i] as number) - (b[i] as number)));
  return a.length === b.length ? m : Infinity;
};

describe('PNG exato — decodificar (contra o sharp)', () => {
  const W = 37;
  const H = 23;

  it('RGBA 8, RGB 8, cinza 8, cinza + alfa: pixel a pixel igual ao sharp; alfa declarado', async () => {
    const rgba = testRgba(W, H);
    const cases: [string, Uint8Array, boolean][] = [
      ['rgba', await sharpPng(rgba, W, H, 4), true],
      [
        'rgb',
        await sharpPng(
          testRgba(W, H, 2, false).filter((_, i) => i % 4 !== 3),
          W,
          H,
          3,
        ),
        false,
      ],
      [
        'cinza',
        await sharpPng(
          testRgba(W, H, 3).filter((_, i) => i % 4 === 0),
          W,
          H,
          1,
        ),
        false,
      ],
      [
        'cinza+alfa',
        await sharpPng(
          testRgba(W, H, 4).filter((_, i) => i % 4 === 0 || i % 4 === 3),
          W,
          H,
          2,
        ),
        true,
      ],
    ];
    for (const [name, png, alpha] of cases) {
      const d = await decodePng(png, nodeInflate);
      expect(d, name).not.toBeNull();
      const ref = await sharpRgba(png);
      expect([d?.w, d?.h], name).toEqual([ref.w, ref.h]);
      expect(maxDiff(d?.rgba ?? [], ref.rgba), name).toBe(0);
      expect(d?.hasAlpha, name).toBe(alpha);
    }
  });

  it('paleta com tRNS (8, 4, 2 e 1 bit) e 16 bits (o byte alto, como o servidor)', async () => {
    const rgba = testRgba(W, H, 5);
    for (const [colours, bitdepth] of [
      [200, 8],
      [16, 4],
      [4, 2],
      [2, 1],
    ] as const) {
      const png = await sharpPng(rgba, W, H, 4, { palette: true, colours, bitdepth, dither: 0 });
      const d = await decodePng(png, nodeInflate);
      expect(d, `paleta ${bitdepth}`).not.toBeNull();
      expect(maxDiff(d?.rgba ?? [], (await sharpRgba(png)).rgba), `paleta ${bitdepth}`).toBe(0);
    }
    const png16 = new Uint8Array(
      await sharp(rgba, { raw: { width: W, height: H, channels: 4 } })
        .toColourspace('rgb16')
        .png()
        .toBuffer(),
    );
    expect(png16[24]).toBe(16); // profundidade no IHDR
    const d16 = await decodePng(png16, nodeInflate);
    expect(maxDiff(d16?.rgba ?? [], (await sharpRgba(png16)).rgba)).toBe(0);
  });

  it('entrelaçado (Adam7) e não-PNG: null (quem chama usa o canvas); os fluxos do navegador decodificam igual', async () => {
    const rgba = testRgba(W, H, 6);
    expect(await decodePng(await sharpPng(rgba, W, H, 4, { progressive: true }), nodeInflate)).toBeNull();
    expect(await decodePng(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5]), nodeInflate)).toBeNull();
    const png = await sharpPng(rgba, W, H, 4);
    const a = await decodePng(png, streamInflate);
    expect(maxDiff(a?.rgba ?? [], rgba)).toBe(0);
  });
});

describe('PNG exato — codificar sem perda', () => {
  it('ida e volta pelo sharp (com e sem alfa); opaca vira RGB; resolução em pHYs; pedaços de cor copiados', async () => {
    const W = 64;
    const H = 40;
    const rgba = testRgba(W, H, 7);
    const png = await encodePng(rgba, W, H, nodeDeflate);
    expect(png[25]).toBe(6); // RGBA
    expect(maxDiff((await sharpRgba(png)).rgba, rgba)).toBe(0);
    const opaque = testRgba(W, H, 8, false);
    const rgb = await encodePng(opaque, W, H, streamDeflate, { dpi: { x: 144, y: 144 } });
    expect(rgb[25]).toBe(2); // RGB
    expect(maxDiff((await sharpRgba(rgb)).rgba, opaque)).toBe(0);
    expect((await sharp(rgb).metadata()).density).toBe(144);
    const gama = { type: 'gAMA', data: new Uint8Array([0, 0, 0xb1, 0x8f]) };
    const withGamma = await encodePng(rgba, W, H, nodeDeflate, { colorChunks: [gama] });
    expect((await decodePng(withGamma, nodeInflate))?.colorChunks).toEqual([gama]);
    // determinístico: os mesmos pixels dão os mesmos bytes (o asset é por hash)
    expect(sha256Hex(await encodePng(rgba, W, H, nodeDeflate))).toBe(sha256Hex(png));
  });
});

describe('Lab', () => {
  it('valores conhecidos (D65) e a quantização com erro ≤ 0,75 ΔE', () => {
    const white = rgbToLab(255, 255, 255);
    expect(white.L).toBeCloseTo(100, 2);
    expect(Math.abs(white.a) + Math.abs(white.b)).toBeLessThan(0.01);
    const red = rgbToLab(255, 0, 0);
    expect(red.L).toBeCloseTo(53.24, 1);
    expect(red.a).toBeCloseTo(80.09, 1);
    expect(red.b).toBeCloseTo(67.2, 1);
    const r = rng(9);
    const n = 20000;
    const rgba = new Uint8Array(n * 4);
    for (let i = 0; i < n * 4; i++) rgba[i] = Math.floor(r() * 256);
    const q = labImage(rgba, n);
    let worst = 0;
    for (let p = 0; p < n; p++) {
      const exact = rgbToLab(rgba[p * 4] as number, rgba[p * 4 + 1] as number, rgba[p * 4 + 2] as number);
      // o quantizado prende a e b em [-128, 127] (o sRGB passa um pouco disso só no a/b extremos)
      if (Math.abs(exact.a) > 127 || Math.abs(exact.b) > 127) continue;
      worst = Math.max(
        worst,
        deltaE(exact, unitsToLab(q[p * 3] as number, q[p * 3 + 1] as number, q[p * 3 + 2] as number)),
      );
    }
    expect(worst).toBeLessThanOrEqual(0.75);
  });
});

describe('Cor Transparente com tolerância', () => {
  const W = 60;
  const H = 40;
  /** Fundo verde-limão, um quadrado azul no meio, uma "ilha" verde-limão dentro do azul e uma mistura 50 % na borda. */
  function scene(): Uint8Array {
    const out = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const inBox = x >= 15 && x < 45 && y >= 8 && y < 32;
        const island = x >= 27 && x < 33 && y >= 17 && y < 23;
        const c = inBox && !island ? [30, 60, 200] : [120, 230, 40];
        out.set([...c, 255], i);
      }
    }
    // coluna x = 14 meio a meio (borda suavizada): 50 % azul + 50 % limão
    for (let y = 8; y < 32; y++) out.set([75, 145, 120, 255], (y * W + 14) * 4);
    return out;
  }

  it('imagem toda: o limão some (inclusive a ilha), o azul fica; a borda vira meio transparente e azul de novo', () => {
    const rgba = scene();
    const r = transparentColor(rgba, W, H, { color: [120, 230, 40], tolerance: 10 });
    const a = (x: number, y: number): number => r.rgba[(y * W + x) * 4 + 3] as number;
    expect(a(0, 0)).toBe(0);
    expect(a(30, 20)).toBe(0); // a ilha
    expect(a(20, 20)).toBe(255);
    // a mistura: longe da cor (ΔE > tolerância + rampa) → fica opaca, sem mudar de cor
    expect(a(14, 20)).toBe(255);
    const soft = transparentColor(rgba, W, H, { color: [120, 230, 40], tolerance: 8, softness: 80 });
    const i = (20 * W + 14) * 4;
    const alpha = (soft.rgba[i + 3] as number) / 255;
    expect(alpha).toBeGreaterThan(0.2);
    expect(alpha).toBeLessThan(0.95);
    // descontaminada: C = α·X + (1 − α)·limão → X fica mais azul que a mistura
    expect(soft.rgba[i + 2] as number).toBeGreaterThan(120);
    expect(soft.rgba[i + 1] as number).toBeLessThan(145);
  });

  it('só a área ligada ao ponto clicado: a ilha (fechada pelo azul) fica', () => {
    const rgba = scene();
    const r = transparentColor(rgba, W, H, { color: [120, 230, 40], tolerance: 10, contiguous: { x: 2, y: 2 } });
    expect(r.rgba[3]).toBe(0);
    expect(r.rgba[(20 * W + 30) * 4 + 3]).toBe(255);
    const inner = transparentColor(rgba, W, H, { color: [120, 230, 40], tolerance: 10, contiguous: { x: 30, y: 20 } });
    expect(inner.rgba[(20 * W + 30) * 4 + 3]).toBe(0);
    expect(inner.rgba[3]).toBe(255);
    expect(inner.changed).toBe(36);
  });

  it('tolerância maior leva cores parecidas; zero leva só a exata', () => {
    const rgba = new Uint8Array([120, 230, 40, 255, 124, 226, 44, 255, 200, 20, 20, 255]);
    const exact = transparentColor(rgba, 3, 1, { color: [120, 230, 40], tolerance: 0, softness: 0.01 });
    expect([exact.rgba[3], exact.rgba[7], exact.rgba[11]]).toEqual([0, 255, 255]);
    const wide = transparentColor(rgba, 3, 1, { color: [120, 230, 40], tolerance: 6 });
    expect([wide.rgba[3], wide.rgba[7], wide.rgba[11]]).toEqual([0, 0, 255]);
  });
});

describe('borda suave', () => {
  it('a máscara binária vira alfa que segue a cobertura do antialias (erro médio na faixa ≤ 0,1)', () => {
    const img = render({
      name: 'c',
      w: 160,
      h: 120,
      bg: { kind: 'flat', a: [240, 240, 235] },
      shapes: [circle(80, 60, 41.3, [180, 40, 60])],
    });
    const n = img.w * img.h;
    const mask = new Uint8Array(n);
    for (let p = 0; p < n; p++) mask[p] = (img.cover[p] as number) >= 0.5 ? 1 : 0;
    const out = new Uint8Array(n * 4);
    const r = applyMatte(img.rgba, img.w, img.h, mask, out);
    expect(r.band).toBeGreaterThan(0);
    expect(r.projected / r.band).toBeGreaterThan(0.9);
    let err = 0;
    let k = 0;
    for (let p = 0; p < n; p++) {
      const c = img.cover[p] as number;
      if (c <= 0 || c >= 1) continue;
      err += Math.abs((out[p * 4 + 3] as number) / 255 - c);
      k++;
    }
    expect(err / k).toBeLessThanOrEqual(0.1);
    // descontaminação: a cor do pixel meio transparente é a do objeto, não a mistura com o fundo
    let worst = 0;
    for (let p = 0; p < n; p++) {
      const a = out[p * 4 + 3] as number;
      if (a < 64 || a > 230) continue;
      worst = Math.max(worst, Math.abs((out[p * 4 + 1] as number) - 40));
    }
    expect(worst).toBeLessThanOrEqual(24);
  });
});

describe('Cortar para Proporção', () => {
  it('o maior pedaço na proporção, no meio do visível, na mesma escala; já na proporção = nada', () => {
    const o = { x: 100, y: 50, w: 400, h: 200, rot: 0 } as never;
    const sq = cropToRatio(o, undefined, 1);
    expect(sq).not.toBeNull();
    expect(sq?.box.w).toBeCloseTo(200, 6);
    expect(sq?.box.h).toBeCloseTo(200, 6);
    expect(sq?.box.x).toBeCloseTo(200, 6);
    expect(sq?.crop.l).toBeCloseTo(0.25, 6);
    expect(sq?.crop.r).toBeCloseTo(0.25, 6);
    expect(sq?.crop.t).toBeCloseTo(0, 6);
    expect(cropToRatio(o, undefined, 2)).toBeNull();
    // 16:9 de um retrato 9:16 cortado no topo: a imagem inteira é a referência (a escala não muda)
    const tall = { x: 0, y: 0, w: 90, h: 160, rot: 0 } as never;
    const wide = cropToRatio(tall, { l: 0, t: 0.1, r: 0, b: 0 }, 16 / 9);
    expect((wide?.box.w ?? 0) / (wide?.box.h ?? 1)).toBeCloseTo(16 / 9, 6);
    expect(wide?.box.w).toBeCloseTo(90, 6);
  });
});

describe('motor do Worker (dependências de Node)', () => {
  const handle = async (
    engine: ReturnType<typeof createImageToolsEngine>,
    msg: ToImageWorker,
  ): Promise<FromImageWorker> => (await engine.handle(msg)).reply;

  it('abrir → sugestão → gravar (PNG com alfa + SHA-256 dos bytes) → fechar solta a memória', async () => {
    const img = render({
      name: 'e',
      w: 120,
      h: 90,
      bg: { kind: 'flat', a: [250, 250, 250] },
      shapes: [circle(60, 45, 30, [30, 90, 200])],
    });
    const png = await synthPng(img);
    const deps = nodeDeps();
    const engine = createImageToolsEngine(deps);
    const preview = { maxW: 200, maxH: 200 };
    const opened = await handle(engine, {
      type: 'open',
      id: 1,
      session: 7,
      blob: new Blob([png as BlobPart]),
      preview,
    });
    expect(opened).toMatchObject({ type: 'opened', w: 120, h: 90, hasAlpha: false, exact: true });
    expect(await handle(engine, { type: 'encode', id: 2, session: 7 })).toMatchObject({
      type: 'error',
      message: expect.stringMatching(/Nada a gravar/),
    });
    const pv = await handle(engine, {
      type: 'removeBg',
      id: 3,
      session: 7,
      params: { tolerance: 'auto', strokes: [] },
      preview,
    });
    expect(pv.type).toBe('preview');
    if (pv.type !== 'preview') return;
    expect(pv.removed).toBeCloseTo(1 - (Math.PI * 900) / (120 * 90), 1);
    expect(pv.ms['worker']).toBeGreaterThan(0);
    const enc = await handle(engine, { type: 'encode', id: 4, session: 7, dpi: { x: 96, y: 96 } });
    expect(enc.type).toBe('encoded');
    if (enc.type !== 'encoded') return;
    const bytes = new Uint8Array(await enc.blob.arrayBuffer());
    expect(enc.sha256).toBe(sha256Hex(bytes));
    expect(enc.bytes).toBe(bytes.length);
    const back = await decodePng(bytes, nodeInflate);
    expect(back?.hasAlpha).toBe(true);
    expect(back?.rgba[3]).toBe(0); // o canto saiu
    expect(back?.rgba[(45 * 120 + 60) * 4 + 3]).toBe(255); // o meio ficou
    expect((await sharp(bytes).metadata()).density).toBe(96);
    expect(engine.sessions()).toBe(1);
    expect(await handle(engine, { type: 'close', id: 5, session: 7 })).toEqual({ type: 'closed', id: 5 });
    expect(engine.sessions()).toBe(0);
    expect(
      await handle(engine, {
        type: 'removeBg',
        id: 6,
        session: 7,
        params: { tolerance: 'auto', strokes: [] },
        preview,
      }),
    ).toMatchObject({
      type: 'error',
      message: expect.stringMatching(/não está mais aberta/),
    });
  });

  it('Cor Transparente, conta-gotas e "original"', async () => {
    const img = render({
      name: 't',
      w: 50,
      h: 40,
      bg: { kind: 'flat', a: [0, 255, 0] },
      shapes: [circle(25, 20, 10, [200, 0, 0])],
    });
    const engine = createImageToolsEngine(nodeDeps());
    const preview = { maxW: 50, maxH: 40 };
    await handle(engine, {
      type: 'open',
      id: 1,
      session: 1,
      blob: new Blob([(await synthPng(img)) as BlobPart]),
      preview,
    });
    expect(await handle(engine, { type: 'pick', id: 2, session: 1, x: 999, y: -3 })).toEqual({
      type: 'picked',
      id: 2,
      color: [0, 255, 0],
    });
    const t = await handle(engine, {
      type: 'transparent',
      id: 3,
      session: 1,
      params: { color: [0, 255, 0], tolerance: 10, contiguous: null },
      preview,
    });
    expect(t.type === 'preview' && t.removed).toBeGreaterThan(0.8);
    const enc = await handle(engine, { type: 'encode', id: 4, session: 1 });
    const out =
      enc.type === 'encoded' ? await decodePng(new Uint8Array(await enc.blob.arrayBuffer()), nodeInflate) : null;
    expect(out?.rgba[3]).toBe(0);
    expect(await handle(engine, { type: 'original', id: 5, session: 1, preview })).toMatchObject({
      type: 'preview',
      removed: 0,
    });
    expect(await handle(engine, { type: 'encode', id: 6, session: 1 })).toMatchObject({ type: 'error' });
  });

  it('"Definir Cor Transparente" ASSADA na abertura (tolerância do formato da ORIGINAL): Cor Transparente noutra cor e Remover Plano de Fundo a mantêm; tolerância presa', async () => {
    // fundo branco (com um pixel 245 — o ruído de um JPEG: some com a tolerância 15 do JPEG, não com a 1 do PNG),
    // quadrado verde, círculo vermelho com um "olho" branco de 3 × 3 dentro
    const W = 64;
    const H = 48;
    const rgba = new Uint8Array(W * H * 4);
    const at = (x: number, y: number): number => (y * W + x) * 4;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inSquare = x >= 6 && x < 22 && y >= 16 && y < 32;
        const inCircle = (x - 44) ** 2 + (y - 24) ** 2 <= 12 ** 2;
        const eye = Math.abs(x - 44) <= 1 && Math.abs(y - 24) <= 1;
        const c = eye ? [255, 255, 255] : inSquare ? [20, 170, 40] : inCircle ? [210, 30, 30] : [255, 255, 255];
        rgba.set([...c, 255], at(x, y));
      }
    rgba.set([245, 245, 245, 255], at(1, 1));
    const png = await encodePng(rgba, W, H, nodeDeflate);
    const engine = createImageToolsEngine(nodeDeps());
    const preview = { maxW: W, maxH: H };
    const bake = { ops: [{ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' }] as ColorOp[], mime: 'image/jpeg' };
    const open = (session: number) =>
      handle(engine, { type: 'open', id: 1, session, blob: new Blob([png as BlobPart]), preview, bake });
    const decoded = async (session: number) => {
      const enc = await handle(engine, { type: 'encode', id: 9, session });
      expect(enc.type).toBe('encoded');
      return enc.type === 'encoded' ? decodePng(new Uint8Array(await enc.blob.arrayBuffer()), nodeInflate) : null;
    };
    // Cor Transparente no VERDE: o branco continua transparente (o PNG derivado leva a "Definir Cor Transparente")
    expect(await open(1)).toMatchObject({ type: 'opened', hasAlpha: true });
    expect(await handle(engine, { type: 'original', id: 2, session: 1, preview })).toMatchObject({ removed: 0 });
    expect(await handle(engine, { type: 'pick', id: 3, session: 1, x: 10, y: 20 })).toMatchObject({
      color: [20, 170, 40],
    });
    const t = await handle(engine, {
      type: 'transparent',
      id: 4,
      session: 1,
      params: { color: [20, 170, 40], tolerance: 1e9, contiguous: null },
      preview,
    });
    expect(t).toMatchObject({ type: 'preview', tolerance: MAX_TOLERANCE }); // presa
    const t2 = await handle(engine, {
      type: 'transparent',
      id: 5,
      session: 1,
      params: { color: [20, 170, 40], tolerance: 10, contiguous: null },
      preview,
    });
    expect(t2.type).toBe('preview');
    const tc = await decoded(1);
    expect(tc?.rgba[at(0, 0) + 3]).toBe(0); // branco: assado
    expect(tc?.rgba[at(1, 1) + 3]).toBe(0); // 245: tolerância do JPEG (a da original), não a do PNG
    expect(tc?.rgba[at(10, 20) + 3]).toBe(0); // verde: a cor escolhida
    expect(tc?.rgba[at(38, 24) + 3]).toBe(255); // vermelho fica
    expect(tc?.rgba[at(44, 24) + 3]).toBe(0); // o "olho" branco: assado
    // Remover Plano de Fundo: a sugestão lê a foto inteira; a "Definir Cor Transparente" vai no resultado
    await open(2);
    const rb = await handle(engine, {
      type: 'removeBg',
      id: 6,
      session: 2,
      params: { tolerance: 'auto', strokes: [] },
      preview,
    });
    expect(rb.type).toBe('preview');
    const rbOut = await decoded(2);
    expect(rbOut?.rgba[at(0, 0) + 3]).toBe(0);
    expect(rbOut?.rgba[at(38, 24) + 3]).toBe(255);
    expect(rbOut?.rgba[at(44, 24) + 3]).toBe(0); // o olho (minúsculo: a sugestão o manteria) sai pela cor assada
    // tolerância absurda fora da janela: presa em MAX_TOLERANCE (antes: 1000 estourava a memória)
    const t0 = performance.now();
    const huge = await handle(engine, {
      type: 'removeBg',
      id: 7,
      session: 2,
      params: { tolerance: 1e6, strokes: [] },
      preview,
    });
    expect(huge).toMatchObject({ type: 'preview', tolerance: MAX_TOLERANCE });
    expect(performance.now() - t0).toBeLessThan(10_000);
    // sem cores assadas: os pixels de partida são os originais (o branco opaco)
    await handle(engine, { type: 'open', id: 1, session: 3, blob: new Blob([png as BlobPart]), preview });
    await handle(engine, {
      type: 'transparent',
      id: 8,
      session: 3,
      params: { color: [20, 170, 40], tolerance: 10, contiguous: null },
      preview,
    });
    expect((await decoded(3))?.rgba[at(0, 0) + 3]).toBe(255);
  });

  it('assar colorOps (pasta do computador) = o applyColorOps do build sobre os pixels EXATOS do arquivo', async () => {
    const W = 33;
    const H = 21;
    const rgba = testRgba(W, H, 11);
    const png = await encodePng(rgba, W, H, nodeDeflate);
    const engine = createImageToolsEngine(nodeDeps());
    const families: ColorOp[][] = [
      [{ op: 'grayscale' }],
      [{ op: 'duotone', dark: '#202060', light: '#F0E0A0' }],
      [{ op: 'biLevel', threshold: 0.5 }],
      [{ op: 'lum', bright: 0.2, contrast: -0.3 }],
      [
        {
          op: 'clrChange',
          from: `#${[...rgba.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')}`,
          to: '#00000000',
        },
      ],
    ];
    for (const ops of families) {
      const r = await handle(engine, {
        type: 'bake',
        id: 1,
        blob: new Blob([png as BlobPart]),
        ops,
        mime: 'image/png',
      });
      expect(r.type, ops[0]?.op).toBe('baked');
      if (r.type !== 'baked') continue;
      expect(r.exact).toBe(true);
      const got = await decodePng(new Uint8Array(await r.blob.arrayBuffer()), nodeInflate);
      const want = applyColorOps(rgba.slice(), ops, { clrChangeTolerance: 0 });
      expect(maxDiff(got?.rgba ?? [], want), ops[0]?.op).toBe(0);
    }
  });
});
