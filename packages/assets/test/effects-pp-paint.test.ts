/**
 * Efeitos Artísticos — família `pp-paint` (docs/EFEITOS_ARTISTICOS.md §5). DONO: a tarefa da família.
 * O CONTRATO comum (identidade, determinismo, alfa, extremos, semente, resolução, orçamento) vem de
 * `describeEffectContract`; aqui ficam os testes do VISUAL de cada efeito, a independência de resolução com prévia de
 * 160 px vs. 1.600 px e o resumo (hash) numa entrada sintética. Só imagens SINTÉTICAS (`./effects-support.ts`).
 */
import { describe, expect, it } from 'vitest';
import { applyArtistic, artisticEffect, effectsOfFamily, type ArtisticEffectDef } from '../src/effects/index.ts';
import { resizeRgba } from '../src/effects/kit.ts';
import { describeEffectContract, meanAbsDiff, meanRgba, op, synth } from './effects-support.ts';

describeEffectContract('pp-paint');

const def = (id: string): ArtisticEffectDef => {
  const d = artisticEffect(id);
  if (!d) throw new Error(id);
  return d;
};
const run = (id: string, img: Uint8Array, w: number, h: number, params?: Record<string, number>, seed = 1) =>
  applyArtistic(img, w, h, op(def(id), params ? { params, seed } : { seed }));

/** Luminância média e desvio padrão (pixels opacos). */
function lumaStats(px: Uint8Array): { mean: number; sd: number } {
  let s = 0;
  let s2 = 0;
  let n = 0;
  for (let p = 0; p < px.length; p += 4) {
    if ((px[p + 3] as number) < 128) continue;
    const l = 0.299 * (px[p] as number) + 0.587 * (px[p + 1] as number) + 0.114 * (px[p + 2] as number);
    s += l;
    s2 += l * l;
    n++;
  }
  const mean = s / n;
  return { mean, sd: Math.sqrt(Math.max(0, s2 / n - mean * mean)) };
}

/** Saturação média (max − min dos canais, 0..255). */
function chroma(px: Uint8Array): number {
  let s = 0;
  let n = 0;
  for (let p = 0; p < px.length; p += 4) {
    const r = px[p] as number;
    const g = px[p + 1] as number;
    const b = px[p + 2] as number;
    s += Math.max(r, g, b) - Math.min(r, g, b);
    n++;
  }
  return s / n;
}

/** FNV-1a 32 bits (resumo estável dos bytes). */
function fnv(px: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ (px[i] as number), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

describe('família pp-paint — entrega', () => {
  it('todos os efeitos da família pertencem a ela e nenhum está pendente', () => {
    const defs = effectsOfFamily('pp-paint');
    expect(defs.map((d) => d.id)).toEqual([
      'paint-strokes',
      'paint-brush',
      'glow-diffused',
      'blur',
      'light-screen',
      'watercolor-sponge',
      'film-grain',
      'mosaic-bubbles',
      'glass',
      'cement',
      'texturizer',
      'pastels-smooth',
    ]);
    for (const d of defs) {
      expect(d.family).toBe('pp-paint');
      expect(d.pending, d.id).toBeUndefined();
      expect(d.powerpoint, d.id).toBeTruthy();
    }
  });
});

describe('família pp-paint — visual (imagens sintéticas)', () => {
  const W = 160;
  const H = 120;
  const scene = synth('scene', W, H);
  const flat = synth('flat', W, H);
  const checker = synth('checker', W, H);
  const sprite = synth('sprite', W, H);

  it('Pinceladas: área lisa ganha textura de pincel; a cor média se mantém', () => {
    const out = run('paint-strokes', flat, W, H);
    expect(lumaStats(out).sd).toBeGreaterThan(2);
    const m0 = meanRgba(flat);
    const m1 = meanRgba(out);
    for (let c = 0; c < 3; c++) expect(Math.abs((m1[c] as number) - (m0[c] as number))).toBeLessThan(12);
  });

  it('Pinceladas: a intensidade aumenta o relevo das pinceladas', () => {
    const lo = lumaStats(run('paint-strokes', flat, W, H, { intensity: 0.1 })).sd;
    const hi = lumaStats(run('paint-strokes', flat, W, H, { intensity: 1 })).sd;
    expect(hi).toBeGreaterThan(lo * 1.5);
  });

  it('Pincel: suaviza o xadrez fino (menos contraste local) sem mudar o tamanho', () => {
    const out = run('paint-brush', checker, W, H, { size: 0.02 });
    expect(lumaStats(out).sd).toBeLessThan(lumaStats(checker).sd * 0.9);
  });

  it('Brilho Difuso: dessatura e clareia (pretos erguidos)', () => {
    const out = run('glow-diffused', scene, W, H);
    expect(chroma(out)).toBeLessThan(chroma(scene) * 0.6);
    const dark = synth('flat', W, H).fill(10);
    for (let i = 3; i < dark.length; i += 4) dark[i] = 255;
    expect(lumaStats(run('glow-diffused', dark, W, H)).mean).toBeGreaterThan(25);
  });

  it('Desfoque: o xadrez vira cinza médio e a borda do sprite amacia (alfa anda junto)', () => {
    const out = run('blur', checker, W, H, { radius: 0.05 });
    expect(lumaStats(out).sd).toBeLessThan(lumaStats(checker).sd * 0.5);
    const soft = run('blur', sprite, W, H, { radius: 0.03 });
    let newlyVisible = 0;
    for (let i = 3; i < soft.length; i += 4) if (sprite[i] === 0 && (soft[i] as number) > 0) newlyVisible++;
    expect(newlyVisible).toBeGreaterThan(50);
    expect(run('blur', scene, W, H, { radius: 0 })).toEqual(scene);
  });

  it('Tela Clara: clareia e desenha uma malha periódica', () => {
    const out = run('light-screen', flat, W, H, { grid: 0.02 });
    expect(lumaStats(out).mean).toBeGreaterThan(lumaStats(flat).mean + 30);
    expect(lumaStats(out).sd).toBeGreaterThan(1);
  });

  it('Esponja de Aquarela: satura as cores e cria poros (textura) na área lisa', () => {
    const out = run('watercolor-sponge', scene, W, H);
    expect(chroma(out)).toBeGreaterThan(chroma(scene) * 1.05);
    expect(lumaStats(run('watercolor-sponge', flat, W, H)).sd).toBeGreaterThan(3);
  });

  it('Granulação do Filme: grão de média zero; força controla a amplitude', () => {
    const weak = run('film-grain', flat, W, H, { strength: 0.1, size: 0.4 });
    const strong = run('film-grain', flat, W, H, { strength: 1, size: 0.4 });
    expect(lumaStats(strong).sd).toBeGreaterThan(lumaStats(weak).sd * 2);
    expect(Math.abs(lumaStats(strong).mean - lumaStats(flat).mean)).toBeLessThan(6);
  });

  it('Bolhas de Mosaico: bolhas com brilho e aro na área lisa; a pressão realça', () => {
    const lo = lumaStats(run('mosaic-bubbles', flat, W, H, { pressure: 0 })).sd;
    const hi = lumaStats(run('mosaic-bubbles', flat, W, H, { pressure: 1 })).sd;
    expect(lo).toBeGreaterThan(3);
    expect(hi).toBeGreaterThan(lo);
  });

  it('Vidro: desloca o xadrez (distorção) e o alfa anda junto com a figura', () => {
    expect(meanAbsDiff(run('glass', checker, W, H), checker)).toBeGreaterThan(10);
    const out = run('glass', sprite, W, H, { scaling: 1, size: 0.03 });
    let changed = 0;
    for (let i = 3; i < out.length; i += 4) if (Math.abs((out[i] as number) - (sprite[i] as number)) > 64) changed++;
    expect(changed).toBeGreaterThan(20);
  });

  it('Cimento: dessatura e texturiza; mais rachaduras = mais pixels escuros finos', () => {
    const out = run('cement', scene, W, H);
    expect(chroma(out)).toBeLessThan(chroma(scene) * 0.7);
    const big = synth('flat', 400, 300);
    const darkCount = (px: Uint8Array): number => {
      const ref = lumaStats(px).mean;
      let n = 0;
      for (let p = 0; p < px.length; p += 4)
        if (0.299 * (px[p] as number) + 0.587 * (px[p + 1] as number) + 0.114 * (px[p + 2] as number) < ref * 0.55) n++;
      return n;
    };
    const few = darkCount(run('cement', big, 400, 300, { cracking: 0 }));
    const many = darkCount(run('cement', big, 400, 300, { cracking: 1 }));
    expect(many).toBeGreaterThan(few * 1.5);
  });

  it('Texturizador: trama em relevo na área lisa; relevo maior = mais contraste', () => {
    const lo = lumaStats(run('texturizer', flat, W, H, { relief: 0 })).sd;
    const hi = lumaStats(run('texturizer', flat, W, H, { relief: 1 })).sd;
    expect(lo).toBeGreaterThan(0.5);
    expect(hi).toBeGreaterThan(lo * 1.5);
  });

  it('Pastéis Suaves: mais claro e menos saturado, com traços de giz', () => {
    const out = run('pastels-smooth', scene, W, H);
    expect(lumaStats(out).mean).toBeGreaterThan(lumaStats(scene).mean + 10);
    expect(chroma(out)).toBeLessThan(chroma(scene));
    expect(lumaStats(run('pastels-smooth', flat, W, H)).sd).toBeGreaterThan(2);
  });

  it('Pastéis Suaves v2: riscos de giz FRACOS no escuro (sem cara de chuva): desvio da luz < 8 num verde escuro liso (v1: 12)', () => {
    const w = 200;
    const h = 160;
    const dark = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) dark.set([50, 70, 40, 255], i * 4);
    const st = lumaStats(run('pastels-smooth', dark, w, h));
    expect(st.sd).toBeLessThan(8);
    expect(st.sd).toBeGreaterThan(2);
  });

  it('Pastéis Suaves v3: sem "chuva" nos meio-tons (riscas curtas: correlação a 6 px ao longo da risca < 0,1, v2: 0,21; riscos claros > +12 < 3 %, v2: 15 %)', () => {
    const w = 400;
    const h = 300;
    const mid = new Uint8Array(w * h * 4);
    for (let i = 0; i < w * h; i++) mid.set([200, 80, 200, 255], i * 4);
    const o = run('pastels-smooth', mid, w, h);
    const lum = (i: number): number =>
      0.299 * (o[i * 4] as number) + 0.587 * (o[i * 4 + 1] as number) + 0.114 * (o[i * 4 + 2] as number);
    let m = 0;
    for (let i = 0; i < w * h; i++) m += lum(i);
    m /= w * h;
    // a risca segue o ângulo −0,8 rad: deslocamento (4, −4) ≈ 6 px ao longo dela
    let s = 0;
    let v = 0;
    let bright = 0;
    for (let y = 20; y < h - 20; y++)
      for (let x = 20; x < w - 20; x++) {
        const a = lum(y * w + x) - m;
        s += a * (lum((y - 4) * w + x + 4) - m);
        v += a * a;
        if (a > 12) bright++;
      }
    expect(s / v).toBeLessThan(0.1);
    expect(bright / ((w - 40) * (h - 40))).toBeLessThan(0.03);
  });
});

describe('família pp-paint — independência de resolução (prévia 160 px vs. 1.600 px)', () => {
  const small = synth('scene', 160, 100);
  const big = synth('scene', 1600, 1000);
  for (const d of effectsOfFamily('pp-paint'))
    it(`${d.id}: mesma estrutura e cor média`, () => {
      const a = applyArtistic(small, 160, 100, op(d, { seed: 5 }));
      const b = applyArtistic(big, 1600, 1000, op(d, { seed: 5 }));
      const bs = resizeRgba(b, 1600, 1000, 160, 100);
      const ma = meanRgba(a);
      const mb = meanRgba(bs);
      for (let c = 0; c < 4; c++)
        expect(Math.abs((ma[c] as number) - (mb[c] as number)), `canal ${c}`).toBeLessThan(10);
      // estrutura: a versão grande reduzida fica perto da prévia (bem mais perto do que da imagem sem efeito
      // deslocada) — diferença média por byte limitada
      expect(meanAbsDiff(a, bs)).toBeLessThan(22);
    }, 30_000);
});

describe('família pp-paint — resumo (hash) numa entrada sintética', () => {
  it('saída estável byte a byte (cena 96×64, semente 7)', () => {
    const scene = synth('scene', 96, 64);
    const got: Record<string, string> = {};
    for (const d of effectsOfFamily('pp-paint')) got[d.id] = fnv(applyArtistic(scene, 96, 64, op(d, { seed: 7 })));
    expect(got).toEqual(EXPECTED_HASHES);
  });
});

/**
 * Resumos FNV-1a da saída. Mudou de propósito (kernel novo)? Suba `version` do efeito em `pp-paint.ts` e atualize
 * aqui — o cache do build e do editor (`artisticKernelTag`) refaz as variantes.
 */
const EXPECTED_HASHES: Record<string, string> = {
  'paint-strokes': '4278b3a0',
  'paint-brush': '325542af',
  'glow-diffused': 'dfe1a41c',
  blur: '86fd5f84',
  'light-screen': '9f042212',
  'watercolor-sponge': '54a81a87',
  'film-grain': '3ec42d1b',
  'mosaic-bubbles': '59426cc4',
  glass: '337ac414',
  cement: '65eb5e52',
  texturizer: 'ed04bf08',
  'pastels-smooth': '2957f9bb', // v3 (28/10/2026): riscas curtas e esfumadas, sem "chuva" nos meio-tons
};
