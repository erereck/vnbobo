// @vitest-environment node
/**
 * Remover Plano de Fundo (M1 — PLANO_F7, critério (a)): 20 imagens SINTÉTICAS (fundo liso, gradiente, ruído; formas
 * com borda suavizada, buracos, cor parecida com o fundo, fios finos, objeto cortado na borda) com a máscara
 * VERDADEIRA (cobertura do antialias). IoU binário (alfa ≥ 128 × cobertura ≥ 0,5):
 * - só com a SUGESTÃO: ≥ 0,97 em cada imagem;
 * - com até 3 MARCAS (o "usuário de teste" marca o maior pedaço errado a cada vez): ≥ 0,99 em cada imagem.
 * Mais: a grade de estresse (ruído × separação de cor × borda borrada) sem vazamento catastrófico onde a cor do
 * objeto está acima do ruído; marcas manter/remover; PNG já recortado; tempo (CPU) numa imagem maior.
 */
import { describe, expect, it } from 'vitest';
import { MARK_KEEP, MARK_REMOVE, rasterizeStrokes, type Stroke } from '../src/image-tools/marks.ts';
import { createRemoveBgSession } from '../src/image-tools/remove-bg.ts';
import { createSegmenter } from '../src/image-tools/segment.ts';
import { circle, iou, oracleStroke, render, ring, roundRect, star, syntheticSet } from './image-tools-synth.ts';

/**
 * Prazo dos casos PESADOS (a grade de 32 imagens; a imagem de 1250 × 1248 com antialias 4 × 4): no portão do pacote, com
 * a máquina compartilhada, passaram dos 60 s do pacote (medido em 18/10: 105 s e 92 s com outro processo pesado — o
 * mesmo laço de CPU 14× mais lento). O TEMPO do critério é medido por `process.cpuUsage`, não pelo relógio.
 */
const HEAVY_MS = 300_000;

interface Row {
  name: string;
  suggestion: number;
  soft: number;
  marks: number;
  withMarks: number;
  ms: number;
}

describe('M1 (a) — 20 imagens sintéticas com a máscara verdadeira', () => {
  const rows: Row[] = [];
  for (const spec of syntheticSet()) {
    it(spec.name, () => {
      const img = render(spec);
      const sess = createRemoveBgSession(img.rgba, img.w, img.h);
      const t0 = performance.now();
      const r0 = sess.run({});
      const ms = performance.now() - t0;
      const i0 = iou(r0.rgba, img.cover);
      const strokes: Stroke[] = [];
      let i1 = i0;
      for (let k = 0; k < 3 && i1.binary < 0.999; k++) {
        const s = oracleStroke(sess.run({ strokes }).rgba, img);
        if (!s) break;
        strokes.push(s);
        i1 = iou(sess.run({ strokes }).rgba, img.cover);
      }
      rows.push({
        name: spec.name,
        suggestion: i0.binary,
        soft: i0.soft,
        marks: strokes.length,
        withMarks: i1.binary,
        ms,
      });
      expect(i0.binary, 'só a sugestão').toBeGreaterThanOrEqual(0.97);
      expect(i1.binary, 'com até 3 marcas').toBeGreaterThanOrEqual(0.99);
      expect(strokes.length).toBeLessThanOrEqual(3);
    });
  }
  it('resumo', () => {
    const min = (k: 'suggestion' | 'withMarks'): number => Math.min(...rows.map((r) => r[k]));
    const mean = (k: 'suggestion' | 'withMarks' | 'soft'): number => rows.reduce((s, r) => s + r[k], 0) / rows.length;
    console.log(
      `[M1] IoU sugestão: mínimo ${min('suggestion').toFixed(4)}, média ${mean('suggestion').toFixed(4)} (suave ${mean('soft').toFixed(4)}); ` +
        `com marcas: mínimo ${min('withMarks').toFixed(4)}, média ${mean('withMarks').toFixed(4)}; ` +
        `marcas usadas ${rows.reduce((s, r) => s + r.marks, 0)} em ${rows.filter((r) => r.marks).length} imagens`,
    );
    for (const r of rows)
      console.log(
        `[M1]   ${r.name}: ${r.suggestion.toFixed(4)} → ${r.withMarks.toFixed(4)} (${r.marks} marcas, ${r.ms.toFixed(0)} ms)`,
      );
    expect(rows.length).toBe(20);
  });
});

describe('M1 — grade de estresse (sem vazamento onde a cor do objeto passa do ruído)', () => {
  it(
    'ruído σ 0–8 (RGB) × separação ≥ 14 ΔE × borda nítida/borrada: IoU ≥ 0,97 em todas',
    () => {
      const bg = [190, 200, 210] as const;
      // primeiro plano a ~14, ~20, ~30 e ~60 ΔE do fundo (escurece puxando para o azul)
      const fgs: Record<number, [number, number, number]> = {
        14: [158, 176, 203],
        20: [146, 168, 200],
        30: [124, 152, 196],
        60: [62, 108, 182],
      };
      const bad: string[] = [];
      for (const blur of [false, true]) {
        for (const noise of [0, 3, 5, 8]) {
          for (const sep of [14, 20, 30, 60]) {
            const fg = fgs[sep] as [number, number, number];
            const img = render({
              name: 'x',
              w: 240,
              h: 180,
              bg: { kind: noise ? 'noise' : 'flat', a: bg, noise },
              blur,
              shapes: [circle(120, 90, 55, fg), star(120, 90, 20, 40, 5, fg)],
              seed: noise * 7 + sep,
            });
            const r = createRemoveBgSession(img.rgba, img.w, img.h).run({});
            const v = iou(r.rgba, img.cover).binary;
            if (v < 0.97) bad.push(`borrada=${blur} σ=${noise} Δ${sep}: ${v.toFixed(3)} (tol ${r.stats.tolerance})`);
          }
        }
      }
      expect(bad).toEqual([]);
    },
    HEAVY_MS,
  );
});

describe('M1 — marcas e casos especiais', () => {
  it('rasterizar: o traço mais novo vence; um clique é um disco', () => {
    const m = rasterizeStrokes(
      [
        { kind: 'keep', points: [{ x: 5, y: 5 }], radius: 2 },
        {
          kind: 'remove',
          points: [
            { x: 0, y: 5 },
            { x: 20, y: 5 },
          ],
          radius: 1,
        },
      ],
      20,
      10,
    )!;
    expect(m[5 * 20 + 5]).toBe(MARK_REMOVE); // o mais novo por cima
    expect(m[3 * 20 + 5]).toBe(MARK_KEEP); // o disco de raio 2 fora da linha
    expect(m[0]).toBe(0);
    expect(rasterizeStrokes([], 4, 4)).toBeNull();
  });

  it('MANTER protege uma região fechada da cor do fundo (os "olhos claros"); REMOVER tira uma área do primeiro plano', () => {
    const W = [250, 250, 250] as const;
    const img = render({
      name: 'olhos',
      w: 200,
      h: 160,
      bg: { kind: 'flat', a: W },
      shapes: [circle(100, 80, 60, [230, 150, 90]), circle(80, 70, 12, W), circle(140, 110, 10, [40, 44, 60])],
    });
    const sess = createRemoveBgSession(img.rgba, img.w, img.h);
    const a0 = (x: number, y: number, r = sess.run({})) => r.rgba[(y * img.w + x) * 4 + 3];
    expect(a0(80, 70)).toBe(0); // o olho (fechado, da cor do fundo) saiu como buraco
    const keep: Stroke = { kind: 'keep', points: [{ x: 80, y: 70 }], radius: 2 };
    expect(a0(80, 70, sess.run({ strokes: [keep] }))).toBe(255);
    // remover o ponto escuro: um traço em cima dele leva a região da cor dele
    const remove: Stroke = { kind: 'remove', points: [{ x: 140, y: 110 }], radius: 2 };
    const r = sess.run({ strokes: [keep, remove] });
    expect(r.rgba[(110 * img.w + 146) * 4 + 3]).toBe(0);
    expect(r.rgba[(110 * img.w + 100) * 4 + 3]).toBe(255); // o rosto fica
  });

  it('PNG já recortado (transparência em volta): o recorte continua e o objeto fica', () => {
    const w = 80;
    const h = 60;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const inside = (x - 40) ** 2 + (y - 30) ** 2 < 400;
        rgba.set(inside ? [200, 40, 40, 255] : [255, 255, 255, 0], i);
      }
    }
    const r = createRemoveBgSession(rgba, w, h).run({});
    expect(r.rgba[(30 * w + 40) * 4 + 3]).toBe(255);
    expect(r.rgba[3]).toBe(0);
    // sai tudo menos o círculo (raio 20 numa imagem de 80 × 60: ~26 % fica)
    expect(r.removed).toBeCloseTo(1 - (Math.PI * 400) / (w * h), 1);
  });

  it('gradiente: o vão do anel sai (o buraco tem a cor do gradiente NAQUELE lugar, não a da borda)', () => {
    const img = render({
      name: 'anel no gradiente',
      w: 300,
      h: 240,
      bg: { kind: 'gradient', a: [120, 170, 230], b: [250, 240, 220], angle: 90 },
      shapes: [ring(150, 120, 40, 90, [40, 120, 60])],
    });
    const r = createRemoveBgSession(img.rgba, img.w, img.h).run({});
    expect(r.stats.holes).toBe(1);
    expect(iou(r.rgba, img.cover).binary).toBeGreaterThanOrEqual(0.99);
  });

  it('tolerância automática pelo ruído da borda (liso 6; com ruído, mais) e a escolhida vale', () => {
    const flat = render({ name: 'f', w: 120, h: 90, bg: { kind: 'flat', a: [240, 240, 240] }, shapes: [] });
    const noisy = render({
      name: 'n',
      w: 120,
      h: 90,
      bg: { kind: 'noise', a: [200, 200, 200], noise: 10 },
      shapes: [],
    });
    expect(createSegmenter(flat.rgba, 120, 90).segment().stats.tolerance).toBe(6);
    expect(createSegmenter(noisy.rgba, 120, 90).segment().stats.tolerance).toBeGreaterThan(6);
    expect(createSegmenter(noisy.rgba, 120, 90).segment({ tolerance: 20 }).stats.tolerance).toBe(20);
  });

  it('nunca deixa a imagem VAZIA por um objeto da cor do fundo: tenta de novo mais estrito', () => {
    const img = render({
      name: 'quase igual',
      w: 200,
      h: 150,
      bg: { kind: 'noise', a: [200, 200, 200], noise: 6 },
      shapes: [roundRect(50, 40, 150, 110, 10, [178, 186, 196])],
      seed: 4,
    });
    const r = createRemoveBgSession(img.rgba, img.w, img.h).run({});
    expect(r.removed).toBeLessThan(0.98);
  });

  it(
    'tempo (CPU deste processo) numa imagem de 1250 × 1248: sugestão ≤ 1,5 s; marca nova ≤ 1,2 s',
    () => {
      const img = render({
        name: 'grande',
        w: 1250,
        h: 1248,
        bg: { kind: 'gradient-noise', a: [235, 240, 250], b: [250, 230, 210], noise: 5, angle: 70 },
        shapes: [circle(625, 650, 400, [200, 90, 60]), star(625, 550, 150, 350, 7, [60, 70, 140])],
        seed: 3,
      });
      const sess = createRemoveBgSession(img.rgba, img.w, img.h);
      const c0 = process.cpuUsage();
      const r = sess.run({});
      const c1 = process.cpuUsage(c0);
      const first = (c1.user + c1.system) / 1000;
      const c2 = process.cpuUsage();
      sess.run({ strokes: [{ kind: 'remove', points: [{ x: 10, y: 10 }], radius: 4 }] });
      const c3 = process.cpuUsage(c2);
      const again = (c3.user + c3.system) / 1000;
      console.log(
        `[M1] 1250×1248: sugestão ${first.toFixed(0)} ms de CPU (${JSON.stringify(Object.fromEntries(Object.entries(r.ms).map(([k, v]) => [k, Math.round(v)])))}), com marca ${again.toFixed(0)} ms; IoU ${iou(r.rgba, img.cover).binary.toFixed(4)}`,
      );
      expect(iou(r.rgba, img.cover).binary).toBeGreaterThanOrEqual(0.99);
      expect(first).toBeLessThan(1500);
      expect(again).toBeLessThan(1200);
    },
    HEAVY_MS,
  );
});
