/**
 * Efeitos Artísticos — registro, kit e despacho (arquiteto, 27/10/2026; docs/EFEITOS_ARTISTICOS.md §4). Imagens
 * SINTÉTICAS. O visual de cada efeito é testado pela família dele (`effects-<família>.test.ts`).
 */
import { ARTISTIC_EFFECT_IDS, imageVariantKey, type ColorOp } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { applyColorOps } from '../src/color-ops.ts';
import {
  ARTISTIC_CATEGORIES,
  ARTISTIC_EFFECTS,
  ARTISTIC_RUNTIME,
  applyArtistic,
  applyArtisticFrames,
  artisticEffect,
  artisticKernelTag,
  effectsOfFamily,
  pendingArtisticEffects,
  resolveArtisticParams,
  type ArtisticEffectDef,
  type ArtisticFamily,
} from '../src/effects/index.ts';
import {
  alphaPlane,
  blendSoftLight,
  blurPlane,
  blurRgba,
  boxesForGauss,
  cellAverages,
  createRng,
  distanceToShape,
  fbm,
  hash2,
  hslToRgb,
  kuwahara,
  lumaPlane,
  mixImages,
  posterize,
  resizeRgba,
  rgbToHsl,
  sampleBilinear,
  sidePx,
  sobel,
  valueNoise,
  voronoi,
} from '../src/effects/kit.ts';
import { meanAbsDiff, synth } from './effects-support.ts';

const FAMILIES: ArtisticFamily[] = ['pp-sketch', 'pp-paint', 'cinema', 'retro', 'art'];

describe('registro', () => {
  it('cobre EXATAMENTE os IDs do formato, na ordem da galeria', () => {
    expect(ARTISTIC_EFFECTS.map((d) => d.id)).toEqual([...ARTISTIC_EFFECT_IDS]);
    expect(artisticEffect('marker')?.label).toBe('Marcador');
    expect(artisticEffect('nope')).toBeUndefined();
  });

  it('22 do PowerPoint (nas duas famílias pp-*), ≥ 35 novos; 5 famílias de 11 a 14', () => {
    const pp = ARTISTIC_EFFECTS.filter((d) => d.powerpoint);
    expect(pp.length).toBe(22);
    for (const d of pp) expect(['pp-sketch', 'pp-paint']).toContain(d.family);
    expect(ARTISTIC_EFFECTS.length - pp.length).toBeGreaterThanOrEqual(35);
    for (const f of FAMILIES) {
      const n = effectsOfFamily(f).length;
      expect(n, f).toBeGreaterThanOrEqual(11);
      expect(n, f).toBeLessThanOrEqual(14);
    }
  });

  it('metadados: pt-BR, categoria conhecida, parâmetros bem formados e únicos', () => {
    const cats = new Set(ARTISTIC_CATEGORIES.map((c) => c.id));
    for (const d of ARTISTIC_EFFECTS) {
      expect(cats.has(d.category), d.id).toBe(true);
      expect(d.label.trim()).toBe(d.label);
      const keys = d.params.map((p) => p.key);
      expect(new Set(keys).size, d.id).toBe(keys.length);
      expect(keys.length, d.id).toBeLessThanOrEqual(12);
      for (const p of d.params) {
        expect(p.key, d.id).toMatch(/^[a-z][A-Za-z0-9]{0,31}$/);
        if (p.kind === 'number') {
          expect(p.min, `${d.id}.${p.key}`).toBeLessThan(p.max);
          expect(p.default, `${d.id}.${p.key}`).toBeGreaterThanOrEqual(p.min);
          expect(p.default, `${d.id}.${p.key}`).toBeLessThanOrEqual(p.max);
          if (p.unit === 'side') expect(p.max, `${d.id}.${p.key} (fração do menor lado)`).toBeLessThanOrEqual(0.25);
          if (p.unit === 'count') expect(Number.isInteger(p.default)).toBe(true);
        }
        if (p.kind === 'color') expect(p.default).toMatch(/^#[0-9A-F]{6}$/);
        if (p.kind === 'choice') expect(p.choices.map((c) => c.value)).toContain(p.default);
      }
    }
  });

  it('resolveArtisticParams: padrões, grampo, inteiros, tipos errados e chaves desconhecidas', () => {
    const def = artisticEffect('pixel-art') as ArtisticEffectDef;
    expect(resolveArtisticParams(def, undefined)).toEqual({
      cell: 0.012,
      palette: 'auto',
      colors: 16,
      outline: false,
    });
    expect(
      resolveArtisticParams(def, { cell: 9, colors: 7.6, palette: 'msx', outline: 'yes', other: 1 } as never),
    ).toEqual({ cell: 0.05, palette: 'auto', colors: 8, outline: false });
    const vig = artisticEffect('vignette') as ArtisticEffectDef;
    expect(resolveArtisticParams(vig, { color: '#ff00aa' })['color']).toBe('#FF00AA');
    expect(resolveArtisticParams(vig, { color: 'red' })['color']).toBe('#000000');
  });

  it('etiqueta de versão dos kernels (cache): vazia sem efeito artístico', () => {
    expect(artisticKernelTag([{ op: 'grayscale' }])).toBe('');
    const tag = artisticKernelTag([
      { op: 'artistic', effect: 'blur' },
      { op: 'grayscale' },
      { op: 'artistic', effect: 'noir' },
    ]);
    expect(tag).toMatch(/^blur@(p|\d+),noir@(p|\d+)$/);
  });

  it('pendentes listados (esqueleto: o relatório mostra quantos faltam)', () => {
    const pending = pendingArtisticEffects();
    expect(pending.length).toBeLessThanOrEqual(ARTISTIC_EFFECTS.length);
    for (const id of pending) expect(artisticEffect(id)?.pending).toBe(true);
  });
});

describe('despacho', () => {
  const w = 24;
  const h = 16;
  const img = synth('scene', w, h);

  it('amount 0 = identidade exata; ausente = 1; ID desconhecido e tamanho errado lançam', () => {
    for (const d of ARTISTIC_EFFECTS)
      expect(applyArtistic(img, w, h, { op: 'artistic', effect: d.id, amount: 0 })).toEqual(img);
    expect(() => applyArtistic(img, w, h, { op: 'artistic', effect: 'x' as never })).toThrow(/desconhecido/);
    expect(() => applyArtistic(img, w + 1, h, { op: 'artistic', effect: 'blur' })).toThrow(/esperado/);
  });

  it('alfa `preserve` é garantido pelo despacho (mesmo que o kernel mexa no alfa)', () => {
    const def = artisticEffect('noir') as ArtisticEffectDef & { apply: ArtisticEffectDef['apply'] };
    const saved = def.apply;
    try {
      (def as { apply: ArtisticEffectDef['apply'] }).apply = (src) => src.map(() => 77);
      const sprite = synth('sprite', 20, 24);
      const out = applyArtistic(sprite, 20, 24, { op: 'artistic', effect: 'noir' });
      for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(sprite[i]);
      expect(out[0]).toBe(77);
      // mistura pela metade: entre a entrada e o efeito
      const half = applyArtistic(img, w, h, { op: 'artistic', effect: 'noir', amount: 0.5 });
      expect(Math.abs((half[0] as number) - ((img[0] as number) + 77) / 2)).toBeLessThanOrEqual(1);
    } finally {
      (def as { apply: ArtisticEffectDef['apply'] }).apply = saved;
    }
  });

  it('tamanho de trabalho: efeito caro em imagem grande roda reduzido e volta ao tamanho cheio', () => {
    const def = artisticEffect('oil-paint') as ArtisticEffectDef;
    const saved = def.apply;
    const seen: [number, number][] = [];
    try {
      (def as { apply: ArtisticEffectDef['apply'] }).apply = (src, ww, hh) => {
        seen.push([ww, hh]);
        return src.slice();
      };
      const W = 2000;
      const H = 1200; // 2,4 MP > 2 MP do pesado
      const out = applyArtistic(new Uint8Array(W * H * 4).fill(200), W, H, { op: 'artistic', effect: 'oil-paint' });
      expect(out.length).toBe(W * H * 4);
      const [ww, hh] = seen[0] as [number, number];
      expect(ww * hh).toBeLessThanOrEqual(ARTISTIC_RUNTIME.workMaxPixels.heavy * 1.01);
      expect(ww / hh).toBeCloseTo(W / H, 1);
      expect(out[0]).toBe(200);
    } finally {
      (def as { apply: ArtisticEffectDef['apply'] }).apply = saved;
    }
  });

  it('tira de GIF: cada quadro sozinho com semente + índice', () => {
    const def = artisticEffect('film-grain') as ArtisticEffectDef;
    const saved = def.apply;
    const seeds: number[] = [];
    try {
      (def as { apply: ArtisticEffectDef['apply'] }).apply = (src, _w, hh, ctx) => {
        seeds.push(ctx.seed);
        expect(hh).toBe(h);
        return src.slice();
      };
      const strip = new Uint8Array(w * h * 3 * 4).fill(9);
      const out = applyArtisticFrames(strip, w, h, 3, { op: 'artistic', effect: 'film-grain', seed: 10 });
      expect(out).toEqual(strip);
      expect(seeds).toEqual([10, 11, 12]);
    } finally {
      (def as { apply: ArtisticEffectDef['apply'] }).apply = saved;
    }
  });

  it('applyColorOps: artistic no meio da lista, exige width/height, frames divide a altura', () => {
    const ops: ColorOp[] = [
      { op: 'grayscale' },
      { op: 'artistic', effect: 'blur', amount: 0 },
      { op: 'lum', bright: 0.1, contrast: 0 },
    ];
    const viaOps = applyColorOps(img, ops, { width: w, height: h });
    const manual = applyColorOps(applyColorOps(img, [{ op: 'grayscale' }]), [{ op: 'lum', bright: 0.1, contrast: 0 }]);
    expect(viaOps).toEqual(manual);
    expect(() => applyColorOps(img, [{ op: 'artistic', effect: 'blur' }])).toThrow(/width\/height/);
    expect(() =>
      applyColorOps(img, [{ op: 'artistic', effect: 'blur' }], { width: w, height: h, frames: 3 }),
    ).toThrow();
    // sem artistic, width/height são opcionais (os chamadores de antes continuam iguais)
    expect(applyColorOps(img, [{ op: 'grayscale' }])).toEqual(
      applyColorOps(img, [{ op: 'grayscale' }], { width: w, height: h }),
    );
  });

  it('a chave da variante muda com o efeito (formato)', () => {
    expect(imageVariantKey({ asset: 'a1b2c3d4e5f60718', colorOps: [{ op: 'artistic', effect: 'noir' }] })).not.toBe(
      imageVariantKey({ asset: 'a1b2c3d4e5f60718', colorOps: [{ op: 'artistic', effect: 'vhs' }] }),
    );
  });
});

describe('kit', () => {
  it('PRNG com semente: determinístico, uniforme, inteiros e normal', () => {
    const a = createRng(42);
    const b = createRng(42);
    const xs = Array.from({ length: 1000 }, () => a.next());
    expect(xs).toEqual(Array.from({ length: 1000 }, () => b.next()));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThan(1);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
    expect(createRng(43).next()).not.toBe(createRng(42).next());
    const r = createRng(1);
    for (let i = 0; i < 100; i++) expect(r.int(5)).toBeLessThan(5);
    const g = Array.from({ length: 4000 }, () => r.gauss());
    const gm = g.reduce((s, x) => s + x, 0) / g.length;
    const gv = g.reduce((s, x) => s + (x - gm) ** 2, 0) / g.length;
    expect(Math.abs(gm)).toBeLessThan(0.08);
    expect(gv).toBeGreaterThan(0.85);
    expect(gv).toBeLessThan(1.15);
  });

  it('hash2/valueNoise/fbm: [0,1), determinísticos, contínuos', () => {
    expect(hash2(3, 4, 5)).toBe(hash2(3, 4, 5));
    expect(hash2(3, 4, 5)).not.toBe(hash2(4, 3, 5));
    for (let i = 0; i < 200; i++) {
      const v = valueNoise(i * 0.37, i * 0.11, 9);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      const f = fbm(i * 0.21, i * 0.05, 9);
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
    }
    expect(Math.abs(valueNoise(2.5, 3.5, 1) - valueNoise(2.501, 3.5, 1))).toBeLessThan(0.01);
    expect(valueNoise(2, 3, 1)).toBeCloseTo(hash2(2, 3, 1), 10);
  });

  it('desfoque: conserva a média, caixas ≈ gaussiano, sigma pequeno = cópia', () => {
    expect(boxesForGauss(3).length).toBe(3);
    const w = 64;
    const h = 40;
    const plane = lumaPlane(synth('checker', w, h), w, h);
    const blurred = blurPlane(plane, w, h, 4);
    const avg = (p: Float32Array): number => p.reduce((s, x) => s + x, 0) / p.length;
    expect(avg(blurred)).toBeCloseTo(avg(plane), 2);
    // no MEIO (longe da borda replicada) o xadrez de 8 px quase some: resposta do gaussiano em período 16 ≈ 0,29
    const inner: number[] = [];
    for (let y = 12; y < h - 12; y++) for (let x = 12; x < w - 12; x++) inner.push(blurred[y * w + x] as number);
    expect(Math.max(...inner) - Math.min(...inner)).toBeLessThan(0.5);
    expect(blurPlane(plane, w, h, 0.1)).toEqual(plane);
  });

  it('desfoque ponderado pelo alfa: sem halo escuro na borda da figura', () => {
    const w = 60;
    const h = 60;
    // quadrado BRANCO opaco no meio, fora: transparente com RGB preto (o caso que dá halo no desfoque ingênuo)
    const img = new Uint8Array(w * h * 4);
    for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) img.set([255, 255, 255, 255], (y * w + x) * 4);
    const out = blurRgba(img, w, h, 3);
    let darkest = 255;
    for (let p = 0; p < out.length; p += 4)
      if ((out[p + 3] as number) > 8) darkest = Math.min(darkest, out[p] as number);
    expect(darkest).toBeGreaterThanOrEqual(250);
    // o alfa amacia (borda desfocada) e longe da figura continua 0
    expect(out[(30 * w + 19) * 4 + 3]).toBeGreaterThan(0);
    expect(out[3]).toBe(0);
  });

  it('Sobel: borda vertical acha gx, plano liso dá zero', () => {
    const w = 16;
    const h = 8;
    const p = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 8; x < w; x++) p[y * w + x] = 1;
    const g = sobel(p, w, h);
    expect(g.mag[4 * w + 7]).toBeGreaterThan(3);
    expect(g.gx[4 * w + 7]).toBeGreaterThan(0);
    expect(g.mag[4 * w + 2]).toBe(0);
  });

  it('posterize, soft-light, HSL ida e volta, sidePx', () => {
    expect(posterize(0.49, 2)).toBe(0);
    expect(posterize(0.51, 2)).toBe(1);
    expect(posterize(0.5, 3)).toBe(0.5);
    expect(blendSoftLight(0.3, 0.5)).toBeCloseTo(0.3);
    const [hh, s, l] = rgbToHsl(0.8, 0.2, 0.4);
    const back = hslToRgb(hh, s, l);
    expect(back[0]).toBeCloseTo(0.8);
    expect(back[1]).toBeCloseTo(0.2);
    expect(back[2]).toBeCloseTo(0.4);
    expect(sidePx(0.01, 1920, 1080)).toBeCloseTo(10.8);
    expect(sidePx(0.0001, 100, 100, 1)).toBe(1);
  });

  it('mixImages: 0 e 1 exatos; meio-termo ponderado pelo alfa', () => {
    const a = synth('scene', 8, 8);
    const b = synth('flat', 8, 8);
    expect(mixImages(a, b, 0)).toEqual(a);
    expect(mixImages(a, b, 1)).toEqual(b);
    const m = mixImages(a, b, 0.5);
    expect(meanAbsDiff(m, a)).toBeGreaterThan(0);
    expect(meanAbsDiff(m, b)).toBeGreaterThan(0);
    // transparente + opaco: a cor vem do opaco (sem escurecer)
    const t = new Uint8Array([0, 0, 0, 0]);
    const o = new Uint8Array([200, 100, 50, 255]);
    expect([...mixImages(t, o, 0.5)]).toEqual([200, 100, 50, 128]);
  });

  it('amostragem bilinear e redimensionar: pré-multiplicados, ida e volta', () => {
    const w = 40;
    const h = 30;
    const img = synth('gradient', w, h);
    const out = new Uint8Array(4);
    sampleBilinear(img, w, h, 20, 15, out, 0);
    expect(Math.abs((out[0] as number) - 127)).toBeLessThanOrEqual(4);
    const small = resizeRgba(img, w, h, 20, 15);
    expect(small.length).toBe(20 * 15 * 4);
    const back = resizeRgba(small, 20, 15, w, h);
    expect(meanAbsDiff(back, img)).toBeLessThan(4);
    expect(resizeRgba(img, w, h, w, h)).toEqual(img);
  });

  it('Voronoi: toda célula válida, borda ~0 entre células, médias por célula', () => {
    const w = 80;
    const h = 50;
    const v = voronoi(w, h, 12, 7);
    expect(v.cell.length).toBe(w * h);
    for (const c of v.cell) expect(c).toBeLessThan(v.count);
    const again = voronoi(w, h, 12, 7);
    expect(again.cell).toEqual(v.cell);
    let border = 0;
    for (let i = 0; i < v.edge.length; i++) if ((v.edge[i] as number) < 1) border++;
    expect(border).toBeGreaterThan(w); // há fronteiras
    expect(border).toBeLessThan((w * h) / 2);
    const avg = cellAverages(synth('flat', w, h), v.cell, v.count);
    const k = v.cell[0] as number;
    expect(avg[k * 4]).toBeCloseTo(180);
    expect(avg[k * 4 + 3]).toBeCloseTo(255);
  });

  it('Kuwahara: achata o ruído e mantém a borda; alfa igual; cor lisa = ela mesma', () => {
    const w = 40;
    const h = 20;
    const img = new Uint8Array(w * h * 4);
    const rng = createRng(5);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const base = x < 20 ? 40 : 210;
        const v = base + Math.round((rng.next() - 0.5) * 40);
        img.set([v, v, v, 255], (y * w + x) * 4);
      }
    const out = kuwahara(img, w, h, 3);
    const at = (x: number, y: number): number => out[(y * w + x) * 4] as number;
    expect(Math.abs(at(5, 10) - 40)).toBeLessThan(12);
    expect(Math.abs(at(35, 10) - 210)).toBeLessThan(12);
    expect(at(19, 10)).toBeLessThan(90); // a borda continua dura
    expect(at(20, 10)).toBeGreaterThan(160);
    const flat = synth('flat', 10, 10);
    expect(kuwahara(flat, 10, 10, 2)).toEqual(flat);
  });

  it('distância à figura: 0 dentro, cresce para fora, exata em linha reta', () => {
    const w = 30;
    const h = 20;
    const img = new Uint8Array(w * h * 4);
    img[(10 * w + 10) * 4 + 3] = 255;
    const d = distanceToShape(img, w, h);
    expect(d[10 * w + 10]).toBe(0);
    expect(d[10 * w + 15]).toBeCloseTo(5);
    expect(d[13 * w + 14]).toBeCloseTo(5);
    expect(distanceToShape(new Uint8Array(16), 2, 2)[0]).toBe(Infinity);
    expect(alphaPlane(img, w, h)[10 * w + 10]).toBe(1);
  });
});
