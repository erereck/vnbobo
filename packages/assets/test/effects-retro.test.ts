/**
 * Efeitos Artísticos — família `retro` (docs/EFEITOS_ARTISTICOS.md §5): o CONTRATO comum (`describeEffectContract`) e
 * uma propriedade do VISUAL por efeito, em imagens SINTÉTICAS (`./effects-support.ts`); independência de resolução
 * (prévia de 160 px × 1.600 px) e o resumo (hash) de cada efeito numa entrada sintética fixa.
 */
import { describe, expect, it } from 'vitest';
import { applyArtistic, artisticEffect, effectsOfFamily, type ArtisticOp } from '../src/effects/index.ts';
import { resizeRgba } from '../src/effects/kit.ts';
import { describeEffectContract, meanAbsDiff, meanRgba, synth } from './effects-support.ts';

describeEffectContract('retro');

const run = (
  id: string,
  img: Uint8Array,
  w: number,
  h: number,
  params: Record<string, number | boolean | string> = {},
  extra: Partial<ArtisticOp> = {},
): Uint8Array => applyArtistic(img, w, h, { op: 'artistic', effect: id as ArtisticOp['effect'], params, ...extra });

/** Cores distintas (RGB) dos pixels com alfa > 0. */
function colorsOf(px: Uint8Array): Set<number> {
  const set = new Set<number>();
  for (let p = 0; p < px.length; p += 4) if (px[p + 3]! > 0) set.add((px[p]! << 16) | (px[p + 1]! << 8) | px[p + 2]!);
  return set;
}

const lumaAt = (px: Uint8Array, w: number, x: number, y: number): number => {
  const p = (y * w + x) * 4;
  return 0.299 * px[p]! + 0.587 * px[p + 1]! + 0.114 * px[p + 2]!;
};

/** Média da luminância numa faixa de colunas [x0, x1) (todas as linhas). */
function columnLuma(px: Uint8Array, w: number, h: number, x0: number, x1: number): number {
  let s = 0;
  for (let y = 0; y < h; y++) for (let x = x0; x < x1; x++) s += lumaAt(px, w, x, y);
  return s / ((x1 - x0) * h);
}

/** FNV-1a 32 bits dos bytes (resumo estável da saída). */
function fnv(px: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < px.length; i++) h = Math.imul(h ^ px[i]!, 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

describe('família retro — entrega', () => {
  it('os 13 efeitos pertencem à família e nenhum está pendente', () => {
    const defs = effectsOfFamily('retro');
    expect(defs.map((d) => d.id)).toEqual([
      'pixel-art',
      'dither-8bit',
      'game-boy',
      'crt',
      'vhs',
      'glitch',
      'halftone',
      'hologram',
      'night-vision',
      'thermal',
      'x-ray',
      'neon',
      'posterize',
    ]);
    for (const d of defs) {
      expect(d.family).toBe('retro');
      expect(d.pending, d.id).toBeUndefined();
    }
  });
});

describe('família retro — visual de cada efeito (sintético)', () => {
  const W = 200;
  const H = 200;
  const scene = synth('scene', W, H);
  const sprite = synth('sprite', W, H);
  const gradient = synth('gradient', W, H);
  const flat = synth('flat', W, H);

  it('Pixel Art: blocos constantes do tamanho da célula, alfa inteiro e cores só da paleta', () => {
    // célula 0,05 × 200 = 10 px
    const out = run('pixel-art', sprite, W, H, { cell: 0.05, palette: 'pico-8' });
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const p = (y * W + x) * 4;
        const q = (Math.floor(y / 10) * 10 * W + Math.floor(x / 10) * 10) * 4;
        for (let c = 0; c < 4; c++) if (out[p + c] !== out[q + c]) throw new Error(`bloco não constante em ${x},${y}`);
        if (out[p + 3] !== 0 && out[p + 3] !== 255) throw new Error(`alfa parcial em ${x},${y}`);
      }
    expect(colorsOf(out).size).toBeLessThanOrEqual(16);
    // automática: no máximo `colors` cores
    expect(colorsOf(run('pixel-art', scene, W, H, { colors: 6 })).size).toBeLessThanOrEqual(6);
  });

  it('Pixel Art: o contorno pinta a borda da figura de escuro e nunca fora dela', () => {
    const plain = run('pixel-art', sprite, W, H, { cell: 0.03, palette: 'pico-8' });
    const lined = run('pixel-art', sprite, W, H, { cell: 0.03, palette: 'pico-8', outline: true });
    let dark = 0;
    for (let p = 0; p < lined.length; p += 4) {
      if (lined[p + 3] !== plain[p + 3]) throw new Error('o contorno mudou o alfa'); // o objeto não cresce
      if (lined[p + 3] && lined[p]! + lined[p + 1]! + lined[p + 2]! === 0) dark++;
    }
    expect(dark).toBeGreaterThan(50);
  });

  it('8 Bits: 2 níveis = cada canal só 0 ou 255; mono = cinza; CGA ≤ 16 cores', () => {
    const out = run('dither-8bit', scene, W, H, { levels: 2 });
    let bad = 0;
    for (let p = 0; p < out.length; p += 4)
      for (let c = 0; c < 3; c++) if (out[p + c] !== 0 && out[p + c] !== 255) bad++;
    expect(bad).toBe(0);
    const mono = run('dither-8bit', scene, W, H, { palette: 'mono' });
    for (let p = 0; p < mono.length; p += 4) if (mono[p] !== mono[p + 1] || mono[p] !== mono[p + 2]) bad++;
    expect(bad).toBe(0);
    expect(colorsOf(run('dither-8bit', scene, W, H, { palette: 'cga' })).size).toBeLessThanOrEqual(16);
    // o pontilhado conserva o tom médio do degradê
    expect(Math.abs(meanRgba(run('dither-8bit', gradient, W, H, { levels: 2 }))[0] - 127.5)).toBeLessThan(12);
  });

  it('Game Boy: só os 4 verdes da paleta clássica (sem a grade do LCD)', () => {
    const out = run('game-boy', scene, W, H, { cell: 0.002 });
    const dmg = new Set([0x0f380f, 0x306230, 0x8bac0f, 0x9bbc0f]);
    for (const c of colorsOf(out)) expect(dmg.has(c), c.toString(16)).toBe(true);
    expect(colorsOf(out).size).toBe(4);
  });

  it('Tela CRT: cantos viram moldura preta (opaca); linhas de varredura modulam as linhas', () => {
    const big = synth('flat', 400, 400);
    const out = run('crt', big, 400, 400, { curvature: 1, lineSpacing: 0.01, mask: 0, glow: 0 });
    expect(Array.from(out.subarray(0, 4))).toEqual([0, 0, 0, 255]);
    // período 4 px: linhas claras e escuras alternam no centro
    const rows = [200, 201, 202, 203].map((y) => lumaAt(out, 400, 200, y));
    expect(Math.max(...rows) - Math.min(...rows)).toBeGreaterThan(25);
    // figura com alfa: fora da tela fica transparente (não ganha moldura)
    const sp = run('crt', sprite, W, H, { curvature: 1 });
    expect(sp[3]).toBe(0);
  });

  it('VHS: a faixa de falha de trilha no pé é mais ruidosa que o meio da imagem', () => {
    const out = run('vhs', flat, W, H, { tracking: 1, noise: 0.4 }, { seed: 4 });
    const variance = (y0: number, y1: number): number => {
      let s = 0;
      let s2 = 0;
      let n = 0;
      for (let y = y0; y < y1; y++)
        for (let x = 0; x < W; x++) {
          const l = lumaAt(out, W, x, y);
          s += l;
          s2 += l * l;
          n++;
        }
      return s2 / n - (s / n) ** 2;
    };
    expect(variance(H - 8, H)).toBeGreaterThan(variance(40, 60) * 4);
  });

  it('Glitch: intensidade 0 e separação 0 = imagem igual; padrão desloca faixas', () => {
    // distorção (alfa anda junto): sem deslocamento nada se move — o alfa e a cor visível ficam iguais
    const still = run('glitch', sprite, W, H, { intensity: 0, rgbSplit: 0 }, { seed: 9 });
    let diff = 0;
    for (let p = 0; p < still.length; p += 4) {
      if (still[p + 3] !== sprite[p + 3]) diff++;
      else if (sprite[p + 3]! > 0) for (let c = 0; c < 3; c++) if (Math.abs(still[p + c]! - sprite[p + c]!) > 1) diff++;
    }
    expect(diff).toBe(0);
    const out = run('glitch', scene, W, H, {}, { seed: 9 });
    let rowsChanged = 0;
    for (let y = 0; y < H; y++) {
      const a = scene.subarray(y * W * 4, (y + 1) * W * 4);
      const b = out.subarray(y * W * 4, (y + 1) * W * 4);
      if (meanAbsDiff(a, b) > 2) rowsChanged++;
    }
    expect(rowsChanged).toBeGreaterThan(H * 0.2);
  });

  it('Meio-Tom: pontos chapados (poucos meios-tons) e o tom acompanha o degradê', () => {
    const out = run('halftone', gradient, W, H, { cell: 0.04, mode: 'mono' });
    let mid = 0;
    for (let p = 0; p < out.length; p += 4) if (out[p]! > 60 && out[p]! < 200) mid++;
    expect(mid / (W * H)).toBeLessThan(0.3);
    expect(columnLuma(out, W, H, 0, 40)).toBeLessThan(columnLuma(out, W, H, 160, 200) - 100);
  });

  it('Holograma: tinge com a cor, deixa a figura translúcida e não acende longe dela', () => {
    const out = run('hologram', sprite, W, H, { transparency: 0.3 }, { seed: 2 });
    const [r, , b, a] = meanRgba(out);
    expect(b).toBeGreaterThan(r + 40);
    expect(out[3]).toBe(0); // canto: longe da figura
    // dentro da figura o alfa cai (translúcido)
    const c = (Math.floor(H * 0.62) * W + W / 2) * 4;
    expect(out[c + 3]).toBeLessThan(sprite[c + 3]!);
    expect(a).toBeGreaterThan(0);
  });

  it('Visão Noturna: domina o verde e a lente circular apaga os cantos', () => {
    const out = run('night-vision', scene, W, H, {}, { seed: 1 });
    const [r, g, b] = meanRgba(out);
    expect(g).toBeGreaterThan(r * 1.5);
    expect(g).toBeGreaterThan(b * 1.5);
    expect(lumaAt(out, W, 1, 1)).toBeLessThan(10);
    expect(lumaAt(run('night-vision', scene, W, H, { scope: false }, { seed: 1 }), W, 100, 100)).toBeGreaterThan(30);
  });

  it('Câmera Térmica: escuro = frio (escuro/azulado), claro = quente (amarelo/branco)', () => {
    const out = run('thermal', gradient, W, H, { smooth: 0 });
    const cold = (100 * W + 2) * 4;
    const hot = (100 * W + W - 3) * 4;
    expect(out[cold]! + out[cold + 1]! + out[cold + 2]!).toBeLessThan(60);
    expect(out[hot]).toBeGreaterThan(230);
    expect(out[hot + 1]).toBeGreaterThan(200);
    expect(columnLuma(out, W, H, 0, 50)).toBeLessThan(columnLuma(out, W, H, 100, 150));
  });

  it('Raio-X: negativo azulado (o escuro vira claro)', () => {
    const out = run('x-ray', gradient, W, H);
    expect(columnLuma(out, W, H, 0, 30)).toBeGreaterThan(columnLuma(out, W, H, 170, 200) + 80);
    const [r, , b] = meanRgba(out);
    expect(b).toBeGreaterThan(r);
  });

  it('Neon: fundo liso escurece; bordas da cena acendem', () => {
    const f = run('neon', flat, W, H);
    expect(meanRgba(f)[0]).toBeLessThan(180 * 0.25);
    const out = run('neon', scene, W, H);
    let bright = 0;
    for (let p = 0; p < out.length; p += 4) if (out[p]! + out[p + 1]! + out[p + 2]! > 600) bright++;
    expect(bright).toBeGreaterThan(100);
  });

  it('Pôster: reduz às cores DA PRÓPRIA imagem (sem cinza neutro nem matiz alheio)', () => {
    // pastéis pouco saturados lado a lado (malva, pêssego, verde-musgo) + degradê diagonal: a v1 (tabela fixa por
    // canal) jogava o malva num cinza neutro e o pêssego num salmão
    const pastel = pastelScene(W, H);
    const out = run('posterize', pastel, W, H);
    expect(colorsOf(out).size).toBeLessThanOrEqual(13); // round(5 × 2,5)
    let grayed = 0;
    let colored = 0;
    let dist = 0;
    for (let p = 0; p < out.length; p += 4) {
      const sat = (px: Uint8Array): number =>
        Math.max(px[p]!, px[p + 1]!, px[p + 2]!) - Math.min(px[p]!, px[p + 1]!, px[p + 2]!);
      if (sat(pastel) > 25) {
        colored++;
        if (sat(out) < 8) grayed++;
      }
      dist += Math.hypot(out[p]! - pastel[p]!, out[p + 1]! - pastel[p + 1]!, out[p + 2]! - pastel[p + 2]!);
    }
    expect(grayed / colored).toBeLessThan(0.01);
    expect(dist / (W * H)).toBeLessThan(14);
    // as regiões chapadas mantêm a própria cor (≤ 10 de distância)
    for (const [x, y] of [
      [20, 20],
      [180, 20],
      [100, 180],
    ] as const) {
      const p = (y * W + x) * 4;
      expect(Math.hypot(out[p]! - pastel[p]!, out[p + 1]! - pastel[p + 1]!, out[p + 2]! - pastel[p + 2]!)).toBeLessThan(
        10,
      );
    }
    // 2 níveis = 5 cores no máximo
    expect(colorsOf(run('posterize', scene, W, H, { levels: 2, smooth: 0 })).size).toBeLessThanOrEqual(5);
  });

  it('Pixel Art (automática): tons médios vizinhos não se fundem (pele ≠ creme do halo)', () => {
    const pastel = pastelScene(W, H);
    const out = run('pixel-art', pastel, W, H, { colors: 8, cell: 0.02 });
    const p = (20 * W + 180) * 4; // pêssego chapado
    expect(Math.hypot(out[p]! - 237, out[p + 1]! - 189, out[p + 2]! - 159)).toBeLessThan(16);
  });

  it('Pôster e Pixel Art: manchas pequenas de cor mantêm o matiz num fundo neutro cheio de tons', () => {
    // fundo neutro quente com MUITOS tons (ondas largas de luz) + 6 manchas de ~0,5 % da área cada (azul-marinho,
    // vermelho, roxo, verde, dourado, verde-azulado): a v2 escolhia a paleta só pela área e gastava as cores com os
    // tons do fundo — azul-marinho virava marrom, verde e verde-azulado viravam cinza (até 164° de desvio de matiz)
    const S = 240;
    const img = accentScene(S);
    const check = (out: Uint8Array, label: string): void =>
      ACCENTS.forEach(([cx, cy, col], k) => {
        const p = (Math.round(cy * S) * S + Math.round(cx * S)) * 4;
        const h0 = hueOf(col[0], col[1], col[2]);
        const h1 = hueOf(out[p]!, out[p + 1]!, out[p + 2]!);
        expect(h1, `${label} mancha ${k} virou neutro`).toBeGreaterThanOrEqual(0);
        expect(Math.abs(((h1 - h0 + 540) % 360) - 180), `${label} mancha ${k}`).toBeLessThan(35);
      });
    check(run('posterize', img, S, S), 'Pôster');
    check(run('pixel-art', img, S, S, { cell: 0.01 }), 'Pixel Art');
    // a paleta continua do tamanho pedido (os destaques entram no lugar de cores, não somam)
    expect(colorsOf(run('posterize', img, S, S)).size).toBeLessThanOrEqual(13);
    expect(colorsOf(run('pixel-art', img, S, S, { cell: 0.01, colors: 6 })).size).toBeLessThanOrEqual(6);
  });

  it('Pôster: tira o granulado da textura sem apagar traço fino escuro', () => {
    // bege com ruído de ±14 (grão) e uma linha preta de 1 px, a 600 px: o grão vira área chapada, a linha fica
    const S = 600;
    const img = grainScene(S);
    const out = run('posterize', img, S, S);
    const line = S * 0.6; // y da linha preta em grainScene
    // (a paleta sai das células de 0,006 do lado: a linha de 1 px entra misturada com o bege — fica um traço escuro
    // nítido, não preto puro)
    let dark = 0;
    for (let x = 0; x < S; x++) if (lumaAt(out, S, x, line) < lumaAt(out, S, x, line - 6) - 50) dark++;
    expect(dark).toBeGreaterThan(S * 0.95);
    // grão: quase todo pixel tem a mesma cor do vizinho da direita
    let diff = 0;
    let n = 0;
    for (let y = S * 0.3; y < S * 0.5; y++)
      for (let x = S * 0.3; x < S * 0.7; x++, n++) {
        const p = (y * S + x) * 4;
        if (out[p] !== out[p + 4] || out[p + 1] !== out[p + 5] || out[p + 2] !== out[p + 6]) diff++;
      }
    expect(diff / n).toBeLessThan(0.2); // v3: 0,11; com o Suavizar 0,001 da v2: 0,24
  });

  it('Visão Noturna: figura com transparência não ganha lente (cabeça e pés não viram preto)', () => {
    const out = run('night-vision', sprite, W, H, {}, { seed: 1 });
    // topo da cabeça (opaco) continua visível
    let y = 0;
    while (sprite[(y * W + W / 2) * 4 + 3]! < 255) y++;
    expect(lumaAt(out, W, W / 2, y + 1)).toBeGreaterThan(40);
  });

  it('Raio-X: traços de 1 px não mudam o tom geral conforme a resolução', () => {
    // degradê suave de meios-tons com poucos traços pretos de 1 px (~1 % da área): reduzida a 1/4, os traços
    // viram cinza — a v1 tirava a faixa dos percentis crus e a prévia saía bem mais clara
    const big = new Uint8Array(600 * 600 * 4);
    for (let y = 0; y < 600; y++)
      for (let x = 0; x < 600; x++) {
        const v = y % 100 === 50 ? 10 : Math.round(90 + (x / 600) * 100);
        big.set([v, v, v, 255], (y * 600 + x) * 4);
      }
    const small = resizeRgba(big, 600, 600, 150, 150);
    const a = meanRgba(run('x-ray', small, 150, 150));
    const b = meanRgba(run('x-ray', big, 600, 600));
    expect(Math.abs(a[2] - b[2])).toBeLessThan(8);
  });
});

/** Ruído determinístico inteiro em [-amp, amp] por pixel. */
function grain(x: number, y: number, amp: number): number {
  let hsh = Math.imul(x * 374761393 + y * 668265263, 1274126177);
  hsh ^= hsh >>> 15;
  return ((hsh >>> 0) % (2 * amp + 1)) - amp;
}

/** Matiz (graus) de uma cor RGB; -1 quando é praticamente neutra (máx − mín < 12). */
function hueOf(r: number, g: number, b: number): number {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 12) return -1;
  const d = mx - mn;
  const h = 60 * (mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d);
  return h < 0 ? h + 360 : h;
}

/** Manchas de `accentScene`: centro (fração do lado) e cor. */
const ACCENTS: readonly (readonly [number, number, readonly [number, number, number]])[] = [
  [0.15, 0.7, [40, 50, 110]],
  [0.29, 0.3, [170, 35, 40]],
  [0.43, 0.7, [115, 65, 135]],
  [0.57, 0.3, [60, 120, 55]],
  [0.71, 0.7, [200, 160, 40]],
  [0.85, 0.3, [40, 120, 125]],
];

/**
 * Fundo neutro quente com muitos tons (ondas largas de luz, do escuro ao claro, e leve variação terra/pedra) + grão
 * de ±10 + as 6 manchas de `ACCENTS` (raio 0,04 do lado ≈ 0,5 % da área cada).
 */
function accentScene(s: number): Uint8Array {
  const o = new Uint8Array(s * s * 4);
  const r = s * 0.04;
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const n = grain(x, y, 10);
      const u = x / s;
      const v = y / s;
      const L = 0.5 + 0.35 * Math.sin(u * 7 + Math.sin(v * 5) * 1.5) * Math.cos(v * 4.3);
      const warm = 0.5 + 0.5 * Math.sin(u * 3 + v * 2);
      let c = [L * 240 + 18 * warm + n, L * 225 + 8 * warm + n, L * 200 - 10 * warm + n];
      for (const [cx, cy, col] of ACCENTS) if (Math.hypot(x - cx * s, y - cy * s) < r) c = col.map((q) => q + n);
      o.set([...c.map((q) => Math.max(0, Math.min(255, Math.round(q)))), 255], (y * s + x) * 4);
    }
  return o;
}

/** Bege chapado com grão de ±14 + uma linha preta de 1 px em y = 0,6 × lado. */
function grainScene(s: number): Uint8Array {
  const o = new Uint8Array(s * s * 4);
  const line = Math.round(s * 0.6);
  for (let y = 0; y < s; y++)
    for (let x = 0; x < s; x++) {
      const n = grain(x, y, 14);
      const c = y === line ? [15, 15, 15] : [200 + n, 178 + n, 140 + n];
      o.set([...c, 255], (y * s + x) * 4);
    }
  return o;
}

/** Cena sintética de pastéis: malva (em cima à esquerda), pêssego (em cima à direita), musgo (embaixo) + degradê. */
function pastelScene(w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      let c: [number, number, number];
      if (v > 0.7) c = [96, 128, 84];
      else if (u < 0.35 && v < 0.35) c = [141, 134, 167];
      else if (u > 0.65 && v < 0.35) c = [237, 189, 159];
      else {
        const t = (u + v) / 1.7;
        c = [Math.round(141 + 96 * t), Math.round(134 + 55 * t), Math.round(167 - 8 * t)];
      }
      o.set([...c, 255], (y * w + x) * 4);
    }
  return o;
}

describe('família retro — independência de resolução (prévia 160 px × 1.600 px)', () => {
  const sw = 160;
  const sh = 107;
  const bw = 1600;
  const bh = 1067;
  const small = synth('scene', sw, sh);
  const big = synth('scene', bw, bh);
  for (const def of effectsOfFamily('retro'))
    it(`${def.id}: mesma cor média e mesma estrutura`, () => {
      const a = applyArtistic(small, sw, sh, { op: 'artistic', effect: def.id, seed: 5 });
      const b = applyArtistic(big, bw, bh, { op: 'artistic', effect: def.id, seed: 5 });
      const ma = meanRgba(a);
      const mb = meanRgba(b);
      for (let c = 0; c < 4; c++) expect(Math.abs(ma[c]! - mb[c]!), `canal ${c}`).toBeLessThan(20);
      // estrutura: a grande reduzida à prévia fica perto da prévia (ruído e padrões finos viram média)
      const down = resizeRgba(b, bw, bh, sw, sh);
      expect(meanAbsDiff(down, a)).toBeLessThan(STRUCTURE_TOLERANCE[def.id] ?? 22);
      // 1,7 MP com a máquina ocupada (outras suítes em paralelo) pode passar dos 5 s padrão
    }, 30_000);
});

/**
 * Tolerância da estrutura por efeito (diferença absoluta média por byte, 0..255): os de pixels grandes ou pontos
 * (pixel art, 8 bits, Game Boy, retícula) têm grade alinhada de outro jeito na prévia — o desenho é o mesmo, os
 * pixels não; o glitch e o VHS têm ruído/faixas por semente.
 */
const STRUCTURE_TOLERANCE: Record<string, number> = {
  'pixel-art': 30,
  'dither-8bit': 40,
  'game-boy': 45,
  halftone: 45,
  glitch: 30,
};

describe('família retro — resumo (hash) numa entrada sintética', () => {
  const img = synth('scene', 64, 48);
  const sprite = synth('sprite', 48, 64);
  it('os bytes de saída não mudam sem subir a versão do kernel', () => {
    const got: Record<string, string> = {};
    for (const d of effectsOfFamily('retro'))
      got[d.id] = `${fnv(applyArtistic(img, 64, 48, { op: 'artistic', effect: d.id, seed: 7 }))}/${fnv(
        applyArtistic(sprite, 48, 64, { op: 'artistic', effect: d.id, seed: 7 }),
      )}@${artisticEffect(d.id)?.version ?? 1}`;
    expect(got).toEqual(EXPECTED_HASHES);
  });
});

/** Resumo esperado (cena 64×48 / sprite 48×64, semente 7) @ versão do kernel. */
const EXPECTED_HASHES: Record<string, string> = {
  crt: 'a0d259cd/11952e35@1',
  'dither-8bit': 'afe51761/2fc064fc@1',
  'game-boy': 'a8761545/040f3247@1',
  glitch: '40d20d08/cb3aa771@1',
  halftone: '45f7ffff/6a28bc2e@1',
  hologram: 'dc575dc9/88f1d11a@1',
  neon: 'da52339a/5bb8aaaf@1',
  'night-vision': '94d6864e/7f7b0824@2',
  'pixel-art': '7211a075/88e5b70f@3',
  posterize: '0a8da4fd/35b54e09@3',
  thermal: '3aa86d3a/4276234b@1',
  vhs: 'ea9ae302/bae92ae2@1',
  'x-ray': '778d1692/2e4f59b8@2',
};
