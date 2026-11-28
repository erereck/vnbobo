/**
 * Polimento visual da família `art` (28/10/2026): defeitos que só apareciam OLHANDO as folhas, agora presos em teste.
 * Tudo sintético. Aquarela sem crescente preto na borda de sprites; Ponto-Cruz com a paleta tirada da própria imagem
 * (o detalhe pequeno e saturado sobrevive) e com célula inteira (grade regular em qualquer resolução).
 */
import { describe, expect, it } from 'vitest';
import { applyArtistic } from '../src/effects/index.ts';
import { sidePx } from '../src/effects/kit.ts';

const luma = (img: Uint8Array, p: number): number =>
  0.299 * (img[p] as number) + 0.587 * (img[p + 1] as number) + 0.114 * (img[p + 2] as number);

/** Disco claro opaco com borda suave sobre transparente de RGB PRETO (o caso que vazava preto para dentro). */
function lightDisc(w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const R = Math.min(w, h) * 0.38;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const d = Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2);
      const a = Math.max(0, Math.min(1, R - d + 0.5));
      if (a > 0) out.set([235, 205, 180, Math.round(a * 255)], p);
    }
  return out;
}

describe('Aquarela — sem halo escuro na borda de sprites', () => {
  it('nenhum pixel visível de uma figura clara vira quase preto (a deformação não puxa o vazio)', () => {
    const w = 220;
    const h = 220;
    const src = lightDisc(w, h);
    for (const seed of [1, 7, 42]) {
      const out = applyArtistic(src, w, h, { op: 'artistic', effect: 'watercolor', seed });
      let dark = 0;
      for (let p = 0; p < out.length; p += 4) if ((out[p + 3] as number) > 128 && luma(out, p) < 110) dark++;
      expect(dark, `semente ${seed}`).toBe(0);
    }
  });
});

describe('Ponto-Cruz — paleta da própria imagem e grade regular', () => {
  it('um detalhe pequeno e saturado (vermelho) mantém a cor no meio de um degradê cinza grande', () => {
    const w = 240;
    const h = 160;
    const src = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = Math.round(30 + (190 * (x + y)) / (w + h));
        src.set([v, v, v, 255], (y * w + x) * 4);
      }
    // mancha vermelha (≈ 2 % da área), luminância no meio do degradê — a inicialização por luminância a engolia
    for (let y = 70; y < 92; y++) for (let x = 110; x < 134; x++) src.set([205, 35, 40, 255], (y * w + x) * 4);
    const out = applyArtistic(src, w, h, {
      op: 'artistic',
      effect: 'cross-stitch',
      seed: 3,
      params: { colors: 6 },
    });
    let red = 0;
    for (let y = 72; y < 90; y++)
      for (let x = 112; x < 132; x++) {
        const p = (y * w + x) * 4;
        if ((out[p] as number) > (out[p + 1] as number) + 70 && (out[p] as number) > (out[p + 2] as number) + 70) red++;
      }
    expect(red).toBeGreaterThan(18 * 20 * 0.25);
    // e o degradê cinza não ganha cor que não existe (sem sépia): croma baixo fora da mancha
    let chroma = 0;
    let n = 0;
    for (let y = 0; y < h; y += 3)
      for (let x = 0; x < 100; x += 3) {
        const p = (y * w + x) * 4;
        const r = out[p] as number;
        const g = out[p + 1] as number;
        const b = out[p + 2] as number;
        chroma += Math.max(r, g, b) - Math.min(r, g, b);
        n++;
      }
    // o tecido (creme) aparece nos vãos: algum croma vem dele, nunca o da linha
    expect(chroma / n).toBeLessThan(16);
  });

  it('célula inteira: a 640×360 (0,016 × 360 = 5,76 px) todos os pontos têm o MESMO tamanho', () => {
    const w = 640;
    const h = 360;
    const src = lightDisc(w, h);
    const out = applyArtistic(src, w, h, { op: 'artistic', effect: 'cross-stitch', seed: 1 });
    const c = Math.max(4, Math.round(sidePx(0.016, w, h, 3)));
    // as bordas do alfa (0/255 por célula) caem sempre no mesmo resto módulo c
    const res = new Set<number>();
    for (let y = 0; y < h; y += 7)
      for (let x = 1; x < w; x++) if (out[(y * w + x) * 4 + 3] !== out[(y * w + x - 1) * 4 + 3]) res.add(x % c);
    expect(res.size).toBe(1);
  });
});

/** Degradê diagonal com ruído fino de foto (±10), opaco — o caso que salpicava entre faixas. */
function noisyGradient(w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  let st = 12345;
  const rnd = (): number => (st = (st * 1103515245 + 12345) >>> 0) / 4294967296;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = (x / w + y / h) / 2;
      const n = (rnd() - 0.5) * 20;
      const v = (k: number): number => Math.max(0, Math.min(255, Math.round(k + n)));
      out.set([v(40 + 190 * d), v(60 + 150 * d), v(120 + 60 * d), 255], (y * w + x) * 4);
    }
  return out;
}

/** Pixels "sal e pimenta": mais claros (ou mais escuros) que os DOIS vizinhos horizontais por mais de `t`. */
function spikes(img: Uint8Array, w: number, h: number, t: number): number {
  let n = 0;
  for (let y = 0; y < h; y++)
    for (let x = 1; x < w - 1; x++) {
      const p = (y * w + x) * 4;
      const c = luma(img, p);
      const l = luma(img, p - 4);
      const r = luma(img, p + 4);
      if ((c - l > t && c - r > t) || (l - c > t && r - c > t)) n++;
    }
  return n;
}

describe('Quadrinhos e Silhueta — degradê com ruído sem salpicado', () => {
  const w = 320;
  const h = 180;
  const src = noisyGradient(w, h);
  it('Quadrinhos: a passagem entre faixas é uma linha, não sal e pimenta', () => {
    const out = applyArtistic(src, w, h, { op: 'artistic', effect: 'comic', params: { outline: 0 } });
    // antes do polimento: 1,6 % (salpicado); depois: 0,3 %
    expect(spikes(out, w, h, 12) / (w * h)).toBeLessThan(0.006);
  });
  it('Silhueta (imagem opaca): o limiar não granula o degradê', () => {
    const out = applyArtistic(src, w, h, { op: 'artistic', effect: 'silhouette' });
    // antes do polimento: 14,7 %; depois: 2,5 % (o lado claro guarda a textura da própria foto)
    expect(spikes(out, w, h, 12) / (w * h)).toBeLessThan(0.06);
  });
});

// ---------------------------------------------------------------------------
// Fechamento G3 (28/10): Quadrinhos em área chapada com ruído, Óleo e Ponto-Cruz independentes da resolução.
// ---------------------------------------------------------------------------

/** Gerador determinístico simples (LCG) para o ruído de foto das cenas sintéticas. */
function lcg(seed: number): () => number {
  let st = seed >>> 0;
  return () => (st = (st * 1103515245 + 12345) >>> 0) / 4294967296;
}

/** Disco de cor `rgb` sobre azul, ambos com ruído ±7, opaco. */
function noisyDisc(w: number, h: number, rgb: readonly number[]): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  const rnd = lcg(77);
  const R = Math.min(w, h) * 0.3;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const n = (rnd() - 0.5) * 14;
      const c = Math.hypot(x - w / 2, y - h / 2) < R ? rgb : [20, 110, 190];
      const v = (k: number): number => Math.max(0, Math.min(255, Math.round(k + n)));
      out.set([v(c[0] as number), v(c[1] as number), v(c[2] as number), 255], (y * w + x) * 4);
    }
  return out;
}

/** Cena de "entardecer": céu em degradê diagonal, mar, lua clara, vaso verde, flor vermelha e rosto; ruído ±7. */
function dusk(w: number, h: number): Uint8Array {
  const o = new Uint8Array(w * h * 4);
  const s = Math.min(w, h);
  const rnd = lcg(999);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      const d = u * 0.7 + (1 - v) * 0.3;
      let r = 90 + 160 * d;
      let g = 40 + 110 * d;
      let b = 140 - 80 * d;
      if (v > 0.6 - 0.15 * u) {
        const e = (1 - u + v) / 2;
        r = 10 + 40 * e;
        g = 80 + 90 * e;
        b = 140 + 90 * e;
      }
      if (Math.hypot((x - w * 0.2) / s, (y - h * 0.22) / s) < 0.09) [r, g, b] = [250, 250, 235];
      const vx = (x - w * 0.7) / s;
      const vy = (y - h * 0.7) / s;
      if (Math.abs(vx) < 0.07 && vy > -0.05 && vy < 0.2) [r, g, b] = [30, 170, 60];
      if (Math.hypot(vx, vy + 0.12) < 0.06) [r, g, b] = [220, 25, 40];
      if (Math.hypot((x - w * 0.42) / s, (y - h * 0.45) / s) < 0.13) [r, g, b] = [250, 225, 205];
      const n = (rnd() - 0.5) * 14;
      const q = (k: number): number => Math.max(0, Math.min(255, Math.round(k + n)));
      o.set([q(r), q(g), q(b), 255], (y * w + x) * 4);
    }
  return o;
}

/** Redução por média de área (fator inteiro `f`), só RGB. */
function shrink(img: Uint8Array, w: number, h: number, f: number): Uint8Array {
  const nw = Math.floor(w / f);
  const nh = Math.floor(h / f);
  const out = new Uint8Array(nw * nh * 4);
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) {
      const acc = [0, 0, 0];
      for (let j = 0; j < f; j++)
        for (let i = 0; i < f; i++) {
          const p = ((y * f + j) * w + x * f + i) * 4;
          for (let c = 0; c < 3; c++) acc[c] = (acc[c] as number) + (img[p + c] as number);
        }
      out.set([...acc.map((a) => Math.round(a / (f * f))), 255], (y * nw + x) * 4);
    }
  return out;
}

/** Energia de textura fina: média de |luma − média 3×3|. */
function texEnergy(img: Uint8Array, w: number, h: number): number {
  let s = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      let m = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) m += luma(img, ((y + j) * w + x + i) * 4);
      s += Math.abs(luma(img, (y * w + x) * 4) - m / 9);
      n++;
    }
  return s / n;
}

describe('Quadrinhos — área chapada saturada com ruído não mancha', () => {
  it('flor vermelha (luminosidade bem em cima do limiar de faixa) sai lisa', () => {
    const w = 640;
    const h = 360;
    const out = applyArtistic(noisyDisc(w, h, [220, 25, 40]), w, h, {
      op: 'artistic',
      effect: 'comic',
      params: { outline: 0 },
    });
    let s = 0;
    let s2 = 0;
    let n = 0;
    const R = Math.min(w, h) * 0.25;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++)
        if (Math.hypot(x - w / 2, y - h / 2) < R) {
          const L = luma(out, (y * w + x) * 4);
          s += L;
          s2 += L * L;
          n++;
        }
    // antes do fechamento: desvio 12,8 (manchas de dois tons); depois: 2,8
    expect(Math.sqrt(s2 / n - (s / n) ** 2)).toBeLessThan(5);
  });
});

describe('Pintura a Óleo — a pincelada não muda de cara com a resolução', () => {
  it('a 640 a textura fina tem a energia da de 1280 reduzida (não vira borrão grosso)', () => {
    const a = applyArtistic(dusk(640, 360), 640, 360, { op: 'artistic', effect: 'oil-paint' });
    const b = shrink(applyArtistic(dusk(1280, 720), 1280, 720, { op: 'artistic', effect: 'oil-paint' }), 1280, 720, 2);
    const ea = texEnergy(a, 640, 360);
    const eb = texEnergy(b, 640, 360);
    // antes do fechamento: razão ≈ 0,45 (a 640 o alisamento fixo de 0,7 px apagava a pincelada fina)
    expect(ea / eb).toBeGreaterThan(0.75);
    expect(ea / eb).toBeLessThan(1.35);
  });
});

describe('Ponto-Cruz — a paleta quase não depende da resolução (guarda)', () => {
  // Fechamento 28/10: grade canônica, empates quantizados e mais rodadas de k-médias NÃO melhoraram esta medida em duas
  // cenas × 5 resoluções (a escolha da paleta é discreta; a 1,1–1,8 níveis por bloco o código atual já é o melhor).
  // Fica a guarda para nada piorar.
  it('640 × 360 e 1920 × 1080 dão quase as mesmas cores por região', () => {
    const a = applyArtistic(dusk(640, 360), 640, 360, { op: 'artistic', effect: 'cross-stitch', seed: 3 });
    const b = applyArtistic(dusk(1920, 1080), 1920, 1080, { op: 'artistic', effect: 'cross-stitch', seed: 3 });
    // Média por bloco de 1/16 × 1/9 do quadro (apaga a fase da grade, guarda a cor da linha).
    const blocks = (img: Uint8Array, w: number, h: number): number[] => {
      const out: number[] = [];
      for (let by = 0; by < 9; by++)
        for (let bx = 0; bx < 16; bx++) {
          const acc = [0, 0, 0];
          let n = 0;
          for (let y = Math.floor((by * h) / 9); y < Math.floor(((by + 1) * h) / 9); y++)
            for (let x = Math.floor((bx * w) / 16); x < Math.floor(((bx + 1) * w) / 16); x++) {
              const p = (y * w + x) * 4;
              for (let c = 0; c < 3; c++) acc[c] = (acc[c] as number) + (img[p + c] as number);
              n++;
            }
          out.push(...acc.map((v) => v / n));
        }
      return out;
    };
    const A = blocks(a, 640, 360);
    const B = blocks(b, 1920, 1080);
    let worst = 0;
    let sum = 0;
    for (let i = 0; i < A.length; i++) {
      const d = Math.abs((A[i] as number) - (B[i] as number));
      worst = Math.max(worst, d);
      sum += d;
    }
    expect(sum / A.length).toBeLessThan(6);
    expect(worst).toBeLessThan(40);
  });
});
