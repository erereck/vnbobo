/**
 * Efeitos Artísticos — família `pp-sketch` (docs/EFEITOS_ARTISTICOS.md §5). DONO: a tarefa da família.
 * O CONTRATO comum (identidade, determinismo, alfa, extremos, semente, resolução, orçamento) vem de
 * `describeEffectContract`; aqui ficam o VISUAL de cada efeito, a independência de resolução 160 px × 1.600 px e o
 * resumo (hash) de cada kernel numa entrada SINTÉTICA.
 */
import { describe, expect, it } from 'vitest';
import { applyArtistic, artisticEffect, effectsOfFamily, type ArtisticEffectDef } from '../src/effects/index.ts';
import { describeEffectContract, meanAbsDiff, meanRgba, op, synth } from './effects-support.ts';

describeEffectContract('pp-sketch');

const def = (id: string): ArtisticEffectDef => {
  const d = artisticEffect(id);
  if (!d) throw new Error(`sem efeito ${id}`);
  return d;
};
const run = (id: string, px: Uint8Array, w: number, h: number, extra: Parameters<typeof op>[1] = {}): Uint8Array =>
  applyArtistic(px, w, h, op(def(id), extra));

const lumAt = (px: Uint8Array, i: number): number =>
  0.299 * (px[i * 4] as number) + 0.587 * (px[i * 4 + 1] as number) + 0.114 * (px[i * 4 + 2] as number);

/** Luminância média de uma faixa de colunas [x0, x1) (fração da largura). */
function bandLum(px: Uint8Array, w: number, h: number, x0: number, x1: number): number {
  let s = 0;
  let n = 0;
  for (let y = 0; y < h; y++)
    for (let x = Math.floor(x0 * w); x < Math.floor(x1 * w); x++) {
      s += lumAt(px, y * w + x);
      n++;
    }
  return s / n;
}

function flat(w: number, h: number, v: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < out.length; i += 4) {
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
    out[i + 3] = 255;
  }
  return out;
}

/** Painel claro com 6 linhas de "texto": barras escuras de 6 px de altura, tracejadas a cada 40 px. */
function textPanel(w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) o.set([244, 242, 236, 255], i * 4);
  for (let r = 0; r < 6; r++)
    for (let y = 0; y < 6; y++)
      for (let x = 100; x < w - 100; x++)
        if (((x / 40) | 0) % 3 !== 2) o.set([30, 30, 40, 255], ((150 + r * 24 + y) * w + x) * 4);
  return o;
}

/** Maior lado (px) da caixa da maior mancha conexa de pixels com luz ≥ 45. */
function maxGrayBlob(o: Uint8Array, w: number, h: number): number {
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  let best = 0;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || lumAt(o, s) < 45) continue;
    let x0 = w;
    let x1 = -1;
    let y0 = h;
    let y1 = -1;
    seen[s] = 1;
    stack.push(s);
    while (stack.length > 0) {
      const i = stack.pop() as number;
      const x = i % w;
      const y = (i - x) / w;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1])
        if (j >= 0 && !seen[j] && lumAt(o, j) >= 45) {
          seen[j] = 1;
          stack.push(j);
        }
    }
    best = Math.max(best, x1 - x0 + 1, y1 - y0 + 1);
  }
  return best;
}

/** Reduz por média de blocos (para comparar a estrutura de duas resoluções). */
function shrink(px: Uint8Array, w: number, h: number, f: number): Uint8Array {
  const sw = Math.floor(w / f);
  const sh = Math.floor(h / f);
  const out = new Uint8Array(sw * sh * 4);
  for (let y = 0; y < sh; y++)
    for (let x = 0; x < sw; x++)
      for (let c = 0; c < 4; c++) {
        let s = 0;
        for (let yy = 0; yy < f; yy++)
          for (let xx = 0; xx < f; xx++) s += px[((y * f + yy) * w + x * f + xx) * 4 + c] as number;
        out[(y * sw + x) * 4 + c] = Math.round(s / (f * f));
      }
  return out;
}

/** FNV-1a 32 bits dos bytes (resumo estável do kernel). */
function fnv(px: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ (px[i] as number), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Degradê DIAGONAL entre duas cores; noise = amplitude de um ruído fino determinístico (± noise/2). */
function diag(w: number, h: number, a: number[], b: number[], noise = 0): Uint8Array {
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const t = (x / w) * 0.6 + (y / h) * 0.4;
      const n = noise ? ((((x * 73856093) ^ (y * 19349663)) >>> 0) % 1000) / 1000 - 0.5 : 0;
      for (let c = 0; c < 3; c++)
        o[(y * w + x) * 4 + c] = Math.max(
          0,
          Math.min(255, Math.round((a[c] as number) + ((b[c] as number) - (a[c] as number)) * t + n * noise)),
        );
      o[(y * w + x) * 4 + 3] = 255;
    }
  return o;
}

/** Disco claro e quente com brilho em degradê até um fundo lilás (transição que passa pelo dessaturado). */
function disc(w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h * 4);
  const a = [235, 190, 120];
  const b = [120, 100, 200];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - w / 2, y - h / 2) / (Math.min(w, h) * 0.45);
      const t = Math.max(0, Math.min(1, (d - 0.3) / 0.7));
      for (let c = 0; c < 3; c++)
        o[(y * w + x) * 4 + c] = Math.round((a[c] as number) + ((b[c] as number) - (a[c] as number)) * t);
      o[(y * w + x) * 4 + 3] = 255;
    }
  return o;
}

/** Maior salto de luz entre vizinhos (interior, sem as 4 px da borda): degrau de posterização serrilhada. */
function maxJump(px: Uint8Array, w: number, h: number): number {
  let m = 0;
  for (let y = 4; y < h - 4; y++)
    for (let x = 4; x < w - 5; x++) {
      const i = y * w + x;
      m = Math.max(m, Math.abs(lumAt(px, i) - lumAt(px, i + 1)), Math.abs(lumAt(px, i) - lumAt(px, i + w)));
    }
  return m;
}

describe('família pp-sketch — entrega', () => {
  it('todos os efeitos da família pertencem a ela; nenhum pendente; 12 efeitos (10 do PowerPoint)', () => {
    const defs = effectsOfFamily('pp-sketch');
    for (const d of defs) expect(d.family).toBe('pp-sketch');
    expect(defs.filter((d) => d.pending).map((d) => d.id)).toEqual([]);
    expect(defs.length).toBe(12);
    expect(defs.filter((d) => d.powerpoint).length).toBe(10);
  });

  it('independente da resolução: prévia de 160 px × imagem de 1.600 px (cor média e estrutura)', () => {
    const W = 1600;
    const H = 1000;
    const big0 = synth('scene', W, H);
    const small0 = synth('scene', 160, 100);
    for (const d of effectsOfFamily('pp-sketch')) {
      const big = applyArtistic(big0, W, H, op(d, { seed: 4 }));
      const small = applyArtistic(small0, 160, 100, op(d, { seed: 4 }));
      const mb = meanRgba(big);
      const ms = meanRgba(small);
      for (let c = 0; c < 3; c++)
        expect(Math.abs((mb[c] as number) - (ms[c] as number)), `${d.id} canal ${c}`).toBeLessThan(25);
      // estrutura: a grande reduzida a 160 px se parece com a prévia (diferença média por byte)
      expect(meanAbsDiff(shrink(big, W, H, 10), small), d.id).toBeLessThan(45);
    }
  }, 60_000);
});

describe('pp-sketch — o visual de cada efeito (imagens sintéticas)', () => {
  const W = 120;
  const H = 80;
  const scene = synth('scene', W, H);
  const grad = synth('gradient', W, H);

  it('marker: contorno escuro na borda do xadrez; cinza continua cinza (croma como vetor)', () => {
    const ck = synth('checker', 64, 64);
    const o2 = run('marker', ck, 64, 64, { params: { size: 0.02 } });
    // quadrado branco x 8..15, y 0..7: o pixel colado na borda (x = 8) fica mais escuro que o centro (x = 12)
    expect(lumAt(o2, 4 * 64 + 8)).toBeLessThan(lumAt(o2, 4 * 64 + 12));
    const g = diag(W * 2, H * 2, [40, 40, 40], [230, 230, 230]);
    const o = run('marker', g, W * 2, H * 2);
    for (let i = 0; i < o.length; i += 4) {
      expect(Math.abs((o[i] as number) - (o[i + 1] as number))).toBeLessThanOrEqual(1);
      expect(Math.abs((o[i + 1] as number) - (o[i + 2] as number))).toBeLessThanOrEqual(1);
    }
  });

  it('marker v2: degradê diagonal sem ESCADA (maior salto de luz entre vizinhos ≤ 15; v1: 55)', () => {
    const w = 240;
    const h = 160;
    const o = run('marker', diag(w, h, [150, 60, 200], [230, 140, 60]), w, h);
    expect(maxJump(o, w, h)).toBeLessThanOrEqual(15);
  });

  it('pencil-grayscale: só cinza (R = G = B) e mais escuro no lado escuro do degradê', () => {
    const out = run('pencil-grayscale', grad, W, H);
    for (let i = 0; i < out.length; i += 4) {
      expect(out[i]).toBe(out[i + 1]);
      expect(out[i + 1]).toBe(out[i + 2]);
    }
    expect(bandLum(out, W, H, 0, 0.3)).toBeLessThan(bandLum(out, W, H, 0.7, 1) - 40);
  });

  it('pencil-sketch: papel claro com pouca cor; a pressão escurece', () => {
    const out = run('pencil-sketch', scene, W, H);
    let spread = 0;
    for (let i = 0; i < out.length; i += 4)
      spread +=
        Math.max(out[i] as number, out[i + 1] as number, out[i + 2] as number) -
        Math.min(out[i] as number, out[i + 1] as number, out[i + 2] as number);
    expect(spread / (W * H)).toBeLessThan(40);
    const soft = meanRgba(run('pencil-sketch', grad, W, H, { params: { pressure: 0 } }))[1];
    const hard = meanRgba(run('pencil-sketch', grad, W, H, { params: { pressure: 1 } }))[1];
    expect(hard).toBeLessThan(soft);
  });

  it('line-drawing: ≥ 80 % de pixels claros num degradê; linha escura na borda da cena', () => {
    const out = run('line-drawing', grad, W, H);
    let light = 0;
    for (let i = 0; i < W * H; i++) if (lumAt(out, i) > 200) light++;
    expect(light / (W * H)).toBeGreaterThanOrEqual(0.8);
    const o2 = run('line-drawing', scene, W, H);
    let dark = 0;
    for (let i = 0; i < W * H; i++) if (lumAt(o2, i) < 100) dark++;
    expect(dark).toBeGreaterThan(20);
  });

  it('chalk-sketch: fundo escuro no preto, giz claro no branco', () => {
    const black = meanRgba(run('chalk-sketch', flat(64, 64, 0), 64, 64))[1];
    const white = meanRgba(run('chalk-sketch', flat(64, 64, 255), 64, 64))[1];
    expect(black).toBeLessThan(70);
    expect(white).toBeGreaterThan(black + 80);
  });

  it('crisscross-etching: mais tinta no escuro; o branco continua papel', () => {
    const out = run('crisscross-etching', grad, W, H);
    expect(bandLum(out, W, H, 0, 0.2)).toBeLessThan(bandLum(out, W, H, 0.8, 1) - 80);
    expect(meanRgba(run('crisscross-etching', flat(64, 64, 255), 64, 64))[1]).toBeGreaterThan(220);
  });

  it('photocopy: quase tudo preto ou branco (≥ 85 %)', () => {
    const out = run('photocopy', scene, W, H);
    let bw = 0;
    for (let i = 0; i < W * H; i++) {
      const l = lumAt(out, i);
      if (l < 70 || l > 200) bw++;
    }
    expect(bw / (W * H)).toBeGreaterThanOrEqual(0.85);
  });

  it('cutout: no máximo `shades` × 7 cores; menos tons → menos cores', () => {
    const colors = (px: Uint8Array): number => {
      const s = new Set<number>();
      for (let i = 0; i < px.length; i += 4)
        s.add(((px[i] as number) << 16) | ((px[i + 1] as number) << 8) | (px[i + 2] as number));
      return s.size;
    };
    // sem a sombrinha do papel (que escurece 18 %), cada grupo tem 1 cor: conta no degradê cinza
    const c3 = colors(run('cutout', grad, W, H, { params: { shades: 3 } }));
    const c8 = colors(run('cutout', grad, W, H, { params: { shades: 8 } }));
    expect(c3).toBeLessThanOrEqual(3 * 2);
    expect(c3).toBeLessThan(c8);
    expect(colors(run('cutout', scene, W, H, { params: { shades: 4 } }))).toBeLessThanOrEqual(4 * 7 * 2);
  });

  it('glow-edges: imagem lisa vira preto; bordas do xadrez brilham', () => {
    expect(meanRgba(run('glow-edges', flat(64, 64, 128), 64, 64))[1]).toBeLessThan(2);
    const out = run('glow-edges', synth('checker', 64, 64), 64, 64);
    let bright = 0;
    for (let i = 0; i < 64 * 64; i++) if (lumAt(out, i) > 150) bright++;
    expect(bright).toBeGreaterThan(200);
  });

  it('plastic-wrap: reflexos mais claros que o original; liso só escurece de leve', () => {
    const out = run('plastic-wrap', scene, W, H);
    let brighter = 0;
    for (let i = 0; i < W * H; i++) if (lumAt(out, i) > lumAt(scene, i) + 25) brighter++;
    expect(brighter).toBeGreaterThan(10);
    const f = meanRgba(run('plastic-wrap', flat(64, 64, 200), 64, 64))[1];
    expect(f).toBeGreaterThan(160);
    expect(f).toBeLessThan(200);
  });

  it('photocopy v2: degradê LISO vira preto e papel (≥ 98 % binário; v1: 93 %)', () => {
    const w = 240;
    const h = 160;
    const o = run('photocopy', diag(w, h, [40, 40, 40], [230, 230, 230]), w, h);
    let bw = 0;
    for (let i = 0; i < w * h; i++) {
      const l = lumAt(o, i);
      if (l < 60 || l > 200) bw++;
    }
    expect(bw / (w * h)).toBeGreaterThanOrEqual(0.98);
  });

  it('cutout v2: a faixa de transição do disco não vira anel de cor própria (área de grupos < 3 % ≤ 3,5 %; v1: 4,9 %, v2/v3: 3,1 %)', () => {
    const w = 240;
    const h = 160;
    const o = run('cutout', disc(w, h), w, h);
    const cnt = new Map<number, number>();
    for (let i = 0; i < w * h; i++) {
      const k = ((o[i * 4] as number) << 16) | ((o[i * 4 + 1] as number) << 8) | (o[i * 4 + 2] as number);
      cnt.set(k, (cnt.get(k) ?? 0) + 1);
    }
    let small = 0;
    for (const v of cnt.values()) if (v < w * h * 0.03) small += v;
    expect(small / (w * h)).toBeLessThanOrEqual(0.035);
  });

  it('plastic-wrap v2: sem grade nas áreas lisas (2ª diferença média < 0,8; v1: 1,5) e não escurece o claro', () => {
    const w = 800;
    const h = 500;
    const R = Math.min(w, h) * 0.3;
    const src = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = Math.hypot(x - w / 2, y - h / 2) < R ? 220 : 60;
        src.set([v, v * 0.8, v * 0.6, 255], (y * w + x) * 4);
      }
    const o = run('plastic-wrap', src, w, h);
    let s = 0;
    let k = 0;
    let disc = 0;
    let m = 0;
    for (let y = 2; y < h - 2; y++)
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x;
        const d = Math.hypot(x - w / 2, y - h / 2);
        if (d < R) {
          disc += lumAt(o, i);
          m++;
        }
        if (Math.abs(d - R) < 4) continue;
        s +=
          Math.abs(lumAt(o, i - 1) - 2 * lumAt(o, i) + lumAt(o, i + 1)) +
          Math.abs(lumAt(o, i - w) - 2 * lumAt(o, i) + lumAt(o, i + w));
        k++;
      }
    expect(s / k).toBeLessThan(0.8);
    expect(disc / m).toBeGreaterThan(lumAt(src, (h / 2) * w + w / 2) - 10);
  }, 20_000);

  it('line-drawing v2: plano com ruído fino de foto não vira chuvisco (< 0,5 % de pontos; v1: 11 %)', () => {
    const w = 320;
    const h = 200;
    const o = run('line-drawing', diag(w, h, [120, 120, 130], [140, 140, 150], 12), w, h);
    let dark = 0;
    for (let i = 0; i < w * h; i++) if (lumAt(o, i) < 200) dark++;
    expect(dark / (w * h)).toBeLessThan(0.005);
  });

  it('photocopy v3: o toner falhado é ruído FINO (num preto liso, nenhum cinza maior que 1 % do menor lado; v2: 29 px a 300)', () => {
    for (const [w, h] of [
      [400, 300],
      [1000, 750],
    ] as const) {
      const o = run('photocopy', flat(w, h, 15), w, h);
      expect(maxGrayBlob(o, w, h)).toBeLessThanOrEqual(Math.max(3, 0.01 * h));
    }
  }, 20_000);

  it('marker v3: texto fino sem auréola cinza nem filete claro (anel ≥ 225, v2: 148; barra uniforme, v2: 27..140)', () => {
    const w = 1280;
    const h = 720;
    const o = run('marker', textPanel(w, h), w, h);
    let ring = 255;
    let inMin = 255;
    let inMax = 0;
    for (let r = 0; r < 6; r++)
      for (let x = 130; x < 150; x++) {
        const y0 = 150 + r * 24;
        for (const y of [y0 - 4, y0 - 3, y0 + 8, y0 + 9]) ring = Math.min(ring, lumAt(o, y * w + x));
        for (let y = y0 + 1; y < y0 + 5; y++) {
          inMin = Math.min(inMin, lumAt(o, y * w + x));
          inMax = Math.max(inMax, lumAt(o, y * w + x));
        }
      }
    expect(ring).toBeGreaterThanOrEqual(225);
    expect(inMax).toBeLessThan(60);
    expect(inMax - inMin).toBeLessThanOrEqual(20);
  }, 20_000);

  it('cutout v3: traço fino escuro continua escuro (texto < 50, v2: 75; estaca de 3 px < 60, v2: 185)', () => {
    const w = 1280;
    const h = 720;
    const src = textPanel(w, h);
    for (let y = 40; y < 320; y++) for (let x = 560; x < 563; x++) src.set([20, 15, 20, 255], (y * w + x) * 4);
    const o = run('cutout', src, w, h);
    let s = 0;
    let k = 0;
    for (let r = 0; r < 6; r++)
      for (let y = 151 + r * 24; y < 155 + r * 24; y++)
        for (let x = 125; x < 155; x++) {
          s += lumAt(o, y * w + x);
          k++;
        }
    expect(s / k).toBeLessThan(50);
    let st = 0;
    for (let y = 60; y < 300; y++) st += lumAt(o, y * w + 561);
    expect(st / 240).toBeLessThan(60);
  }, 20_000);

  it('charcoal: branco = cor do papel; preto = carvão quase preto', () => {
    const paper = run('charcoal', flat(64, 64, 255), 64, 64, { params: { paper: '#FF0000' } });
    const m = meanRgba(paper);
    expect(m[0]).toBeGreaterThan(200);
    expect(m[1]).toBeLessThan(30);
    expect(meanRgba(run('charcoal', flat(64, 64, 0), 64, 64))[1]).toBeLessThan(45);
  });

  it('woodcut: só tinta e papel (cada pixel na reta entre as duas cores); preto chapado = tinta', () => {
    const ink = [0x1a, 0x14, 0x10];
    const paper = [0xf2, 0xe8, 0xd0];
    const out = run('woodcut', scene, W, H);
    for (let i = 0; i < W * H; i++) {
      const t = ((out[i * 4] as number) - (paper[0] as number)) / ((ink[0] as number) - (paper[0] as number));
      for (let c = 1; c < 3; c++) {
        const exp = (paper[c] as number) + ((ink[c] as number) - (paper[c] as number)) * t;
        expect(Math.abs((out[i * 4 + c] as number) - exp)).toBeLessThan(2);
      }
    }
    expect(meanRgba(run('woodcut', flat(64, 64, 0), 64, 64, { params: { grain: false } }))[0]).toBeLessThan(0x1a + 2);
    const horiz = run('woodcut', grad, W, H, { params: { direction: 'horizontal', grain: false } });
    expect(horiz).not.toEqual(run('woodcut', grad, W, H, { params: { grain: false } }));
  });
});

describe('pp-sketch — resumo dos kernels (hash numa entrada sintética)', () => {
  // Mudou de propósito? Suba `version` do efeito no registro (o cache refaz a variante) e atualize o resumo aqui.
  // v2 (28/10/2026, polimento visual): marker, pencil-grayscale, line-drawing, crisscross-etching, plastic-wrap,
  // cutout, photocopy. v3 (28/10/2026, fechamento): marker (texto sem auréola), cutout (traço fino escuro),
  // photocopy (toner fino).
  const EXPECTED: Record<string, string> = {
    marker: 'c93a837d-a0647bcf',
    'pencil-grayscale': 'fba77d9f-04b78d15',
    'pencil-sketch': 'd539e334-4709dc5f',
    'line-drawing': '81d2cfed-cfd91c12',
    'chalk-sketch': '9beae7dd-318a5060',
    'crisscross-etching': 'f1cc4de3-22132c39',
    'plastic-wrap': '5cf36bcb-91a0d53e',
    cutout: '5f2ca0a0-a3a850cc',
    photocopy: 'eb445324-9d9c7f5a',
    'glow-edges': '523c0241-b6174174',
    charcoal: '3417e126-69c058a9',
    woodcut: '9d5964b3-e66bd27a',
  };
  const scene = synth('scene', 96, 64);
  const sprite = synth('sprite', 48, 64);
  for (const d of effectsOfFamily('pp-sketch'))
    it(d.id, () => {
      const a = applyArtistic(scene, 96, 64, op(d, { seed: 7 }));
      const b = applyArtistic(sprite, 48, 64, op(d, { seed: 7, amount: 0.6 }));
      const got = `${fnv(a)}-${fnv(b)}`;
      expect(got).toBe(EXPECTED[d.id]);
    });
});
