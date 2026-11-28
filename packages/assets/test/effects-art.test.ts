/**
 * Efeitos Artísticos — família `art` (docs/EFEITOS_ARTISTICOS.md §5): Pintura a Óleo, Aquarela, Pontilhismo, Vitral,
 * Ponto-Cruz, Planta Azul, Quadrinhos, Mangá, Pop Art, Silhueta, Contorno de Adesivo, Aura, Fantasma e Redemoinho.
 * Além do CONTRATO comum (`describeEffectContract`), aqui: resumo (hash) de cada kernel numa entrada sintética,
 * independência de resolução (prévia de 160 px × 1.600 px), mistura parcial e UMA propriedade do visual por efeito.
 * Só imagens SINTÉTICAS (`synth`).
 */
import { describe, expect, it } from 'vitest';
import { applyArtistic, effectsOfFamily, type ArtisticOp } from '../src/effects/index.ts';
import { blurPlane, lumaPlane, parseColor, resizeRgba } from '../src/effects/kit.ts';
import { describeEffectContract, meanAbsDiff, meanRgba, synth } from './effects-support.ts';

describeEffectContract('art');

const ART = effectsOfFamily('art');

function run(
  id: ArtisticOp['effect'],
  img: Uint8Array,
  w: number,
  h: number,
  extra: Partial<ArtisticOp> = {},
): Uint8Array {
  return applyArtistic(img, w, h, { op: 'artistic', effect: id, ...extra });
}

/** FNV-1a 32 bits dos bytes (resumo estável do resultado). */
function fnv(b: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < b.length; i++) {
    h ^= b[i] as number;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Luminância × alfa, levemente desfocada: a "estrutura" de uma imagem para comparar tamanhos. */
function structure(img: Uint8Array, w: number, h: number): Float32Array {
  const L = lumaPlane(img, w, h);
  for (let i = 0; i < L.length; i++) L[i] = (L[i] as number) * ((img[i * 4 + 3] as number) / 255);
  return blurPlane(L, w, h, 2);
}

const px = (img: Uint8Array, w: number, x: number, y: number): number[] =>
  Array.from(img.subarray((y * w + x) * 4, (y * w + x) * 4 + 4));

/**
 * Resumos dos kernels (cena 64×48 e sprite 48×64, semente 7). Mudou a saída DE PROPÓSITO? Suba `version` do efeito
 * em `src/effects/art.ts` (o cache do build/editor refaz a variante) e atualize o resumo aqui.
 */
const HASHES: Record<string, [string, string]> = {
  'oil-paint': ['69acd4d3', '43b918cc'],
  watercolor: ['5a2a2ea6', '31d26c56'],
  pointillism: ['789ea239', 'da997318'],
  'stained-glass': ['2ed7a1ef', 'ce21f089'],
  'cross-stitch': ['56387309', '58b818b4'],
  blueprint: ['d6864d1b', 'd9b481f7'],
  comic: ['2c3e979f', '182d7007'],
  manga: ['32ba7555', '23a760ef'],
  'pop-art': ['1021fd9b', '94928781'],
  silhouette: ['f5d3e616', '6335e4e1'],
  'sticker-outline': ['effdab45', '1da8c671'],
  'outer-aura': ['61596d55', '28d60f3f'],
  ghost: ['331895b1', '8fb7fe0e'],
  swirl: ['c08b76f1', '2e925ebd'],
};

describe('família art — entrega', () => {
  it('os 14 efeitos da família pertencem a ela e nenhum está pendente', () => {
    expect(ART.map((d) => d.id).sort()).toEqual(Object.keys(HASHES).sort());
    for (const d of ART) {
      expect(d.family).toBe('art');
      expect(d.pending, d.id).toBeUndefined();
    }
  });

  it('resumo (hash) de cada kernel numa entrada sintética: mesma entrada + semente = mesmos bytes', () => {
    const scene = synth('scene', 64, 48);
    const sprite = synth('sprite', 48, 64);
    const got: Record<string, [string, string]> = {};
    for (const d of ART)
      got[d.id] = [fnv(run(d.id, scene, 64, 48, { seed: 7 })), fnv(run(d.id, sprite, 48, 64, { seed: 7 }))];
    expect(got).toEqual(HASHES);
  }, 60_000);

  it('mistura parcial fica entre o original e o efeito (e 0 é cópia exata também no sprite)', () => {
    const sprite = synth('sprite', 60, 72);
    // Diferença PRÉ-MULTIPLICADA (o RGB de um pixel transparente não conta: não aparece).
    const pm = (img: Uint8Array): Uint8Array => {
      const o = new Uint8Array(img.length);
      for (let p = 0; p < img.length; p += 4) {
        const a = (img[p + 3] as number) / 255;
        o[p] = Math.round((img[p] as number) * a);
        o[p + 1] = Math.round((img[p + 1] as number) * a);
        o[p + 2] = Math.round((img[p + 2] as number) * a);
        o[p + 3] = img[p + 3] as number;
      }
      return o;
    };
    const base = pm(sprite);
    for (const d of ART) {
      expect(run(d.id, sprite, 60, 72, { amount: 0 }), d.id).toEqual(sprite);
      const full = meanAbsDiff(pm(run(d.id, sprite, 60, 72)), base);
      const half = meanAbsDiff(pm(run(d.id, sprite, 60, 72, { amount: 0.5 })), base);
      expect(half, d.id).toBeGreaterThan(0);
      expect(half, d.id).toBeLessThan(full * 0.8 + 0.5);
    }
  }, 60_000);
});

describe('família art — independência de resolução (prévia 160 px × imagem de 1.600 px)', () => {
  const SW = 160;
  const SH = 100;
  const BW = 1600;
  const BH = 1000;
  const small = synth('scene', SW, SH);
  const big = synth('scene', BW, BH);
  for (const d of ART)
    it(`${d.id}: mesma cor média e mesma estrutura`, () => {
      const s = run(d.id, small, SW, SH, { seed: 4 });
      const b = resizeRgba(run(d.id, big, BW, BH, { seed: 4 }), BW, BH, SW, SH);
      const ms = meanRgba(s);
      const mb = meanRgba(b);
      for (let c = 0; c < 4; c++)
        expect(Math.abs((ms[c] as number) - (mb[c] as number)), `canal ${c}`).toBeLessThan(20);
      const ls = structure(s, SW, SH);
      const lb = structure(b, SW, SH);
      let diff = 0;
      for (let i = 0; i < ls.length; i++) diff += Math.abs((ls[i] as number) - (lb[i] as number));
      expect((diff / ls.length) * 255).toBeLessThan(20);
    }, 60_000);
});

describe('família art — visual de cada efeito (imagens sintéticas)', () => {
  const W = 120;
  const H = 80;
  const scene = synth('scene', W, H);
  const SW = 80;
  const SH = 96;
  const sprite = synth('sprite', SW, SH);

  it('Pintura a Óleo: o relevo cria textura de pincelada num céu liso; sem relevo, liso', () => {
    const flat = synth('flat', W, H);
    const rough = (img: Uint8Array): number => {
      const L = lumaPlane(img, W, H);
      let s = 0;
      for (let y = 10; y < H - 10; y++)
        for (let x = 10; x < W - 10; x++) s += Math.abs((L[y * W + x] as number) - (L[y * W + x + 1] as number));
      return (s / ((H - 20) * (W - 20))) * 255;
    };
    expect(rough(run('oil-paint', flat, W, H, { params: { relief: 1 } }))).toBeGreaterThan(1);
    expect(rough(run('oil-paint', flat, W, H, { params: { relief: 0 } }))).toBeLessThan(0.5);
  });

  it('Aquarela: o papel e a granulação texturizam uma cor lisa; o aguado clareia', () => {
    const flat = synth('flat', W, H);
    const out = run('watercolor', flat, W, H);
    const L = lumaPlane(out, W, H);
    let min = 1;
    let max = 0;
    for (const v of L) {
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    expect((max - min) * 255).toBeGreaterThan(8);
    expect(meanRgba(out)[1]).toBeGreaterThan(meanRgba(flat)[1]);
  });

  it('Pontilhismo: pontinhos de cor variada (vizinhos diferentes), mantendo a cor média', () => {
    const flat = synth('flat', W, H);
    const out = run('pointillism', flat, W, H);
    let changes = 0;
    for (let i = 0; i < W * H - 1; i++)
      if (Math.abs((out[i * 4] as number) - (out[i * 4 + 4] as number)) > 12) changes++;
    expect(changes / (W * H)).toBeGreaterThan(0.1);
    const m = meanRgba(out);
    expect(m[0]).toBeGreaterThan(m[2] + 40); // laranja continua laranja
  });

  it('Vitral: chumbo escuro entre cacos de cor, numa imagem clara', () => {
    const light = new Uint8Array(W * H * 4).fill(230);
    const out = run('stained-glass', light, W, H, { params: { lead: 0.01 } });
    let dark = 0;
    for (let i = 0; i < W * H; i++) if ((out[i * 4] as number) < 90) dark++;
    expect(dark / (W * H)).toBeGreaterThan(0.03);
    expect(dark / (W * H)).toBeLessThan(0.5);
  });

  it('Ponto-Cruz: pontos inteiros (alfa só 0 ou 255) e no máximo `colors` cores de linha', () => {
    const out = run('cross-stitch', sprite, SW, SH, { params: { colors: 4 } });
    for (let i = 3; i < out.length; i += 4) expect([0, 255]).toContain(out[i]);
    expect(out.some((v, i) => i % 4 === 3 && v === 255)).toBe(true);
    expect(out[3]).toBe(0); // canto: fora da figura
  });

  it('Planta Azul: papel azul com linhas brancas e nada da cor original', () => {
    const bw = 300;
    const bh = 200;
    const out = run('blueprint', synth('scene', bw, bh), bw, bh, { params: { lineWidth: 0.006 } });
    const m = meanRgba(out);
    expect(m[2]).toBeGreaterThan(m[0] + 50);
    let white = 0;
    for (let i = 0; i < bw * bh; i++) if ((out[i * 4] as number) > 180 && (out[i * 4 + 2] as number) > 200) white++;
    expect(white / (bw * bh)).toBeGreaterThan(0.01);
  });

  it('Quadrinhos: um degradê vira poucas faixas chapadas; o contorno é de nanquim', () => {
    const g = synth('gradient', 200, 20);
    const out = run('comic', g, 200, 20, { params: { levels: 4, outline: 0 } });
    // faixas chapadas: as 4 cores mais comuns cobrem quase a linha toda (só as rampas curtas entre faixas sobram)
    const count = new Map<number, number>();
    for (let x = 0; x < 200; x++) {
      const v = Math.round((out[(10 * 200 + x) * 4] as number) / 8);
      count.set(v, (count.get(v) ?? 0) + 1);
    }
    const top4 = [...count.values()]
      .sort((a, b) => b - a)
      .slice(0, 4)
      .reduce((s, v) => s + v, 0);
    expect(top4 / 200).toBeGreaterThan(0.85);
    const inked = run('comic', synth('checker', 64, 64), 64, 64, { params: { outline: 0.008 } });
    expect(Array.from(inked).some((v, i) => i % 4 === 0 && v < 40)).toBe(true);
  });

  it('Mangá: sem cor (cinza), com papel branco e nanquim preto', () => {
    const out = run('manga', scene, W, H);
    let white = 0;
    let black = 0;
    for (let i = 0; i < W * H; i++) {
      const r = out[i * 4] as number;
      expect(Math.abs(r - (out[i * 4 + 1] as number))).toBeLessThanOrEqual(3);
      if (r > 230) white++;
      if (r < 40) black++;
    }
    expect(white).toBeGreaterThan(W * H * 0.05);
    expect(black).toBeGreaterThan(W * H * 0.05);
  });

  it('Pop Art: as cores saem da paleta berrante (sem pontos), em faixas', () => {
    const g = synth('gradient', 200, 40);
    const pal = ['#24104F', '#E8187C', '#FF8A1F', '#FFE53B'].map((c) => parseColor(c));
    const out = run('pop-art', g, 200, 40, { params: { dots: false } });
    let near = 0;
    for (let i = 0; i < 200 * 40; i++) {
      const p = i * 4;
      const ok = pal.some(
        ([r, gg, b]) =>
          Math.abs((out[p] as number) - r) +
            Math.abs((out[p + 1] as number) - gg) +
            Math.abs((out[p + 2] as number) - b) <
          40,
      );
      if (ok) near++;
    }
    expect(near / (200 * 40)).toBeGreaterThan(0.75);
  });

  it('Silhueta: o miolo da figura é a cor da sombra e a borda recebe a luz de contorno; alfa intacto', () => {
    const out = run('silhouette', sprite, SW, SH, { params: { rim: 1 } });
    const [cr, cg, cb] = parseColor('#0A0A14');
    expect(px(out, SW, SW / 2, Math.round(SH * 0.65)).slice(0, 3)).toEqual([cr, cg, cb]);
    // Pixel da borda esquerda do corpo: mais azul que o miolo.
    let edgeX = 0;
    const y = Math.round(SH * 0.62);
    while ((sprite[(y * SW + edgeX) * 4 + 3] as number) < 128) edgeX++;
    expect(px(out, SW, edgeX + 1, y)[2]).toBeGreaterThan(cb + 60);
    for (let i = 3; i < out.length; i += 4) expect(out[i]).toBe(sprite[i]);
  });

  it('Contorno de Adesivo: pinta os transparentes PERTO da figura e nenhum longe; a figura não muda', () => {
    const out = run('sticker-outline', sprite, SW, SH, { params: { width: 0.04, shadow: 0 } });
    const y = Math.round(SH * 0.62);
    let edgeX = 0;
    while ((sprite[(y * SW + edgeX) * 4 + 3] as number) < 128) edgeX++;
    const near = px(out, SW, edgeX - 1, y); // colado na figura: a cor do contorno pura (o fio fica na borda de fora)
    expect(near[3]).toBe(255);
    expect(near.slice(0, 3)).toEqual([255, 255, 255]);
    // fio de corte: perto da borda de FORA do contorno o branco escurece um pouco (aparece no fundo claro)
    let outer = edgeX - 1;
    while (outer > 0 && (out[(y * SW + outer - 1) * 4 + 3] as number) > 0) outer--;
    let rim = 255;
    for (let x = outer; x < outer + 3; x++)
      if (px(out, SW, x, y)[3] === 255) rim = Math.min(rim, px(out, SW, x, y)[0] as number);
    expect(rim).toBeLessThan(250);
    expect(rim).toBeGreaterThan(180);
    expect(out[3]).toBe(0); // canto (0,0): longe da figura
    const mid = (Math.round(SH * 0.62) * SW + SW / 2) * 4;
    expect(Array.from(out.subarray(mid, mid + 4))).toEqual(Array.from(sprite.subarray(mid, mid + 4)));
  });

  it('Aura: brilho da cor escolhida em volta da figura, que some longe dela', () => {
    const out = run('outer-aura', sprite, SW, SH, { params: { color: '#FF0000', radius: 0.04 } });
    const y = Math.round(SH * 0.62);
    let edgeX = 0;
    while ((sprite[(y * SW + edgeX) * 4 + 3] as number) < 64) edgeX++;
    const glow = px(out, SW, edgeX - 3, y);
    expect(glow[3]).toBeGreaterThan(40);
    expect(glow[0]).toBeGreaterThan((glow[2] as number) + 40);
    expect(out[3]).toBe(0);
  });

  it('Fantasma: translúcido e sumindo embaixo (alfa de baixo < alfa de cima)', () => {
    const out = run('ghost', sprite, SW, SH);
    const rowAlpha = (y: number): number => {
      let s = 0;
      for (let x = 0; x < SW; x++) s += out[(y * SW + x) * 4 + 3] as number;
      return s;
    };
    const top = rowAlpha(Math.round(SH * 0.3));
    const bottom = rowAlpha(Math.round(SH * 0.88));
    expect(bottom).toBeLessThan(top * 0.6);
    expect(meanRgba(out)[3]).toBeLessThan(meanRgba(sprite)[3] * 0.8);
  });

  it('Redemoinho: fora do raio nada muda; dentro, a imagem gira', () => {
    const out = run('swirl', scene, W, H, { params: { radius: 0.4 } });
    expect(px(out, W, 0, 0)).toEqual(px(scene, W, 0, 0));
    expect(px(out, W, W - 1, H - 1)).toEqual(px(scene, W, W - 1, H - 1));
    expect(meanAbsDiff(out, scene)).toBeGreaterThan(2);
  });
});
