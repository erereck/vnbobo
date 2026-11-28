/**
 * Efeitos Artísticos — família `cinema` (docs/EFEITOS_ARTISTICOS.md §5). O CONTRATO comum (mistura 0, alfa,
 * determinismo, semente, extremos, orçamento) vem de `describeEffectContract`; aqui ficam os testes do VISUAL de
 * cada efeito, a independência de resolução (prévia 160 px × 1.600 px) e o resumo (hash) numa entrada sintética.
 * Só imagens SINTÉTICAS (`./effects-support.ts`).
 */
import { describe, expect, it } from 'vitest';
import { applyArtistic, artisticEffect, effectsOfFamily, type ArtisticOp } from '../src/effects/index.ts';
import { resizeRgba } from '../src/effects/kit.ts';
import { describeEffectContract, meanAbsDiff, meanRgba, synth } from './effects-support.ts';

describeEffectContract('cinema');

const run = (
  effect: string,
  px: Uint8Array,
  w: number,
  h: number,
  params: Record<string, number | boolean | string> = {},
  extra: Partial<ArtisticOp> = {},
): Uint8Array => applyArtistic(px, w, h, { op: 'artistic', effect, params, ...extra } as ArtisticOp);

const at = (px: Uint8Array, w: number, x: number, y: number): [number, number, number, number] => {
  const p = (y * w + x) * 4;
  return [px[p] as number, px[p + 1] as number, px[p + 2] as number, px[p + 3] as number];
};
const lumaAt = (px: Uint8Array, w: number, x: number, y: number): number => {
  const [r, g, b] = at(px, w, x, y);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};
/** Luminância média de um retângulo. */
function regionLuma(px: Uint8Array, w: number, x0: number, y0: number, x1: number, y1: number): number {
  let s = 0;
  let n = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      s += lumaAt(px, w, x, y);
      n++;
    }
  return s / n;
}
/** Diferença média entre vizinhos na horizontal (dx = 1) ou na vertical. */
function neighbourDiff(px: Uint8Array, w: number, h: number, horizontal: boolean): number {
  let s = 0;
  let n = 0;
  for (let y = 0; y < h - 1; y++)
    for (let x = 0; x < w - 1; x++) {
      s += Math.abs(lumaAt(px, w, x, y) - (horizontal ? lumaAt(px, w, x + 1, y) : lumaAt(px, w, x, y + 1)));
      n++;
    }
  return s / n;
}
/** FNV-1a 32 bits (resumo dos bytes). */
function fnv(u8: Uint8Array): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < u8.length; i++) {
    h ^= u8[i] as number;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

describe('família cinema — entrega', () => {
  it('todos os efeitos da família pertencem a ela e nenhum está pendente', () => {
    const defs = effectsOfFamily('cinema');
    expect(defs.map((d) => d.id)).toEqual([
      'sepia-memory',
      'old-photo',
      'noir',
      'vignette',
      'cinema-duotone',
      'faded-film',
      'tilt-shift',
      'motion-blur',
      'zoom-blur',
      'chromatic-aberration',
      'dreamy-glow',
      'light-rays',
      'water-ripple',
    ]);
    for (const d of defs) {
      expect(d.family).toBe('cinema');
      expect(d.pending, d.id).toBeUndefined();
    }
  });

  it(
    'independente da resolução: prévia de 160 px ≈ 1.600 px reduzido (estrutura e cor média)',
    { timeout: 120_000 },
    () => {
      const big = synth('scene', 1600, 1000);
      const small = synth('scene', 160, 100);
      for (const d of effectsOfFamily('cinema')) {
        const op = { op: 'artistic', effect: d.id, seed: 7 } as ArtisticOp;
        const b = resizeRgba(applyArtistic(big, 1600, 1000, op), 1600, 1000, 160, 100);
        const s = applyArtistic(small, 160, 100, op);
        expect(meanAbsDiff(s, b), `${d.id}: estrutura`).toBeLessThan(8);
        const ms = meanRgba(s);
        const mb = meanRgba(b);
        for (let c = 0; c < 4; c++)
          expect(Math.abs((ms[c] as number) - (mb[c] as number)), `${d.id}: canal ${c}`).toBeLessThan(4);
      }
    },
  );

  it('resumo (hash) numa entrada sintética — muda só quando o kernel muda (aí suba `version`)', () => {
    const sc = synth('scene', 64, 40);
    const got: Record<string, string> = {};
    for (const d of effectsOfFamily('cinema'))
      got[d.id] = fnv(applyArtistic(sc, 64, 40, { op: 'artistic', effect: d.id, seed: 7 } as ArtisticOp));
    expect(got).toEqual(HASHES);
  });
});

const HASHES: Record<string, string> = {
  'sepia-memory': '04fb56ad',
  'old-photo': '17a067da',
  noir: '6857a1ff',
  vignette: 'dfc61c82',
  'cinema-duotone': '27da6dd8',
  'faded-film': '5b6c6958',
  'tilt-shift': 'f22a8ba0',
  'motion-blur': '52a8663f',
  'zoom-blur': '45a7b7a4',
  'chromatic-aberration': '2dffecb1',
  'dreamy-glow': 'f666c37c',
  'light-rays': 'aca91da2',
  'water-ripple': 'fb11a9d7',
};

describe('família cinema — visual de cada efeito', () => {
  const W = 120;
  const H = 80;
  const scene = synth('scene', W, H);
  const grad = synth('gradient', W, H);
  const checker = synth('checker', W, H);

  it('sepia-memory: sem cor fria, quente (R ≥ G ≥ B) e quase monocromático', () => {
    const out = run('sepia-memory', scene, W, H);
    const [r, g, b] = meanRgba(out);
    expect(r).toBeGreaterThan(g);
    expect(g).toBeGreaterThan(b);
    // o céu azul vira tom quente
    const [sr, , sb] = at(out, W, 60, 5);
    expect(sr).toBeGreaterThan(sb);
  });

  it('old-photo: sépia, bordas mais escuras que o centro, semente muda os arranhões', () => {
    const out = run('old-photo', scene, W, H, { scratches: 0, stains: 0 });
    const [r, , b] = meanRgba(out);
    expect(r).toBeGreaterThan(b);
    const flat = synth('flat', W, H);
    const v = run('old-photo', flat, W, H, { scratches: 0, stains: 0, vignette: 1 });
    expect(regionLuma(v, W, 0, 0, 8, 8)).toBeLessThan(regionLuma(v, W, 55, 35, 65, 45) - 10);
    const a = run('old-photo', scene, W, H, {}, { seed: 1 });
    const c = run('old-photo', scene, W, H, {}, { seed: 2 });
    expect(meanAbsDiff(a, c)).toBeGreaterThan(0.5);
  });

  it('noir: cinza puro (R = G = B), mais contraste e vinheta', () => {
    const out = run('noir', grad, W, H, { grain: 0, vignette: 0 });
    for (let p = 0; p < out.length; p += 4) {
      expect(out[p]).toBe(out[p + 1]);
      expect(out[p + 1]).toBe(out[p + 2]);
    }
    // curva em S: o quarto escuro fica mais escuro e o claro mais claro
    expect(lumaAt(out, W, 30, 40)).toBeLessThan(lumaAt(grad, W, 30, 40) - 15);
    expect(lumaAt(out, W, 95, 40)).toBeGreaterThan(lumaAt(grad, W, 95, 40));
    const flat = synth('flat', W, H);
    const v = run('noir', flat, W, H, { grain: 0, vignette: 1 });
    expect(regionLuma(v, W, 0, 0, 6, 6)).toBeLessThan(regionLuma(v, W, 57, 37, 63, 43) * 0.6);
  });

  it('vignette: centro intacto, quinas escurecidas; cor branca clareia', () => {
    const flat = synth('flat', W, H);
    const out = run('vignette', flat, W, H);
    expect(at(out, W, 60, 40)).toEqual(at(flat, W, 60, 40));
    expect(regionLuma(out, W, 0, 0, 4, 4)).toBeLessThan(regionLuma(flat, W, 0, 0, 4, 4) - 30);
    const white = run('vignette', flat, W, H, { color: '#FFFFFF' });
    expect(regionLuma(white, W, 0, 0, 4, 4)).toBeGreaterThan(regionLuma(flat, W, 0, 0, 4, 4) + 30);
    // cor com alfa 0 = nada muda
    expect(run('vignette', flat, W, H, { color: '#00000000' })).toEqual(flat);
  });

  it('cinema-duotone: sombras frias (azul-petróleo) e luzes quentes (laranja)', () => {
    const out = run('cinema-duotone', grad, W, H);
    const [dr, , db] = at(out, W, 15, 40);
    const [lr, , lb] = at(out, W, 105, 40);
    expect(db).toBeGreaterThan(dr);
    expect(lr).toBeGreaterThan(lb);
  });

  it('faded-film: pretos lavados, brancos rebaixados; temperatura troca o lado', () => {
    const out = run('faded-film', grad, W, H, { grain: 0, warmth: 0 });
    expect(lumaAt(out, W, 0, 40)).toBeGreaterThan(25);
    expect(lumaAt(out, W, W - 1, 40)).toBeLessThan(245);
    const warm = meanRgba(run('faded-film', grad, W, H, { grain: 0, warmth: 1 }));
    const cold = meanRgba(run('faded-film', grad, W, H, { grain: 0, warmth: -1 }));
    expect(warm[0] - warm[2]).toBeGreaterThan(10);
    expect(cold[2] - cold[0]).toBeGreaterThan(10);
  });

  it('tilt-shift: faixa de foco nítida, alto e baixo desfocados', () => {
    const out = run('tilt-shift', checker, W, H, { saturation: 0, blur: 0.04 });
    const sharp = (y0: number, y1: number): number => {
      let s = 0;
      for (let y = y0; y < y1; y++)
        for (let x = 0; x < W - 1; x++) s += Math.abs(lumaAt(out, W, x, y) - lumaAt(out, W, x + 1, y));
      return s;
    };
    expect(sharp(38, 42)).toBeGreaterThan(sharp(0, 4) * 1.6);
    expect(sharp(38, 42)).toBeGreaterThan(sharp(H - 4, H) * 1.6);
  });

  it('motion-blur: borra na direção do ângulo e não na perpendicular', () => {
    // listras verticais: borrar na horizontal apaga; borrar na vertical não muda
    const stripes = synth('flat', W, H);
    for (let p = 0; p < stripes.length; p += 4) {
      const v = Math.floor(((p / 4) % W) / 6) % 2 ? 255 : 0;
      stripes[p] = v;
      stripes[p + 1] = v;
      stripes[p + 2] = v;
    }
    const hor = run('motion-blur', stripes, W, H, { angle: 0, length: 0.15 });
    expect(neighbourDiff(hor, W, H, true)).toBeLessThan(neighbourDiff(stripes, W, H, true) * 0.3);
    const ver = run('motion-blur', stripes, W, H, { angle: 90, length: 0.15 });
    expect(meanAbsDiff(ver, stripes)).toBeLessThan(2);
    expect(meanAbsDiff(hor, stripes)).toBeGreaterThan(40);
    // diagonal também funciona (cisalhamento) e o comprimento 0 é identidade
    const diag = run('motion-blur', checker, W, H, { angle: 45, length: 0.15 });
    expect(meanAbsDiff(diag, checker)).toBeGreaterThan(20);
    expect(run('motion-blur', checker, W, H, { length: 0 })).toEqual(checker);
  });

  it('motion-blur e zoom-blur: o alfa anda junto (sprite borrado ganha borda translúcida)', () => {
    const sprite = synth('sprite', 80, 96);
    for (const id of ['motion-blur', 'zoom-blur']) {
      const out = run(id, sprite, 80, 96, id === 'motion-blur' ? { length: 0.1 } : { strength: 0.6 });
      let grown = 0;
      for (let i = 3; i < out.length; i += 4) if ((sprite[i] as number) === 0 && (out[i] as number) > 0) grown++;
      expect(grown, id).toBeGreaterThan(20);
    }
  });

  it('zoom-blur: centro quase intacto, bordas mais borradas', () => {
    const out = run('zoom-blur', checker, W, H, { strength: 0.6 });
    const dCenter = Math.abs(lumaAt(out, W, 60, 40) - lumaAt(checker, W, 60, 40));
    expect(dCenter).toBeLessThan(40);
    // a mudança cresce com a distância ao centro
    const changeIn = (x0: number, y0: number, x1: number, y1: number): number => {
      let d = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) d += Math.abs(lumaAt(out, W, x, y) - lumaAt(checker, W, x, y));
      return d / ((x1 - x0) * (y1 - y0));
    };
    expect(changeIn(0, 0, 16, 16)).toBeGreaterThan(changeIn(52, 32, 68, 48) * 2);
    expect(run('zoom-blur', checker, W, H, { strength: 0 })).toEqual(checker);
  });

  it('chromatic-aberration: vermelho e azul deslocados, verde fixo', () => {
    const out = run('chromatic-aberration', checker, W, H, { radial: false, shift: 0.05 });
    // shift 0,02 (o máximo) × 80 = 1,6 px — o grampo do parâmetro vale
    let moved = 0;
    for (let p = 0; p < out.length; p += 4) {
      expect(out[p + 1]).toBe(checker[p + 1]);
      if (out[p] !== checker[p] || out[p + 2] !== checker[p + 2]) moved++;
    }
    expect(moved).toBeGreaterThan(200);
    // radial: o centro quase não muda, as bordas sim
    const rad = run('chromatic-aberration', checker, W, H, { radial: true, shift: 0.02 });
    const [r0, g0, b0] = at(rad, W, 60, 40);
    expect(Math.abs(r0 - g0) + Math.abs(b0 - g0)).toBeLessThan(10);
  });

  it('dreamy-glow: mais claro e com brilho em volta das luzes', () => {
    const out = run('dreamy-glow', scene, W, H);
    expect(meanRgba(out)[0]).toBeGreaterThan(meanRgba(scene)[0] + 5);
    // logo fora do "sol" o céu clareia (halo)
    expect(lumaAt(out, W, 84 + 14, 20)).toBeGreaterThan(lumaAt(scene, W, 84 + 14, 20));
  });

  it('light-rays: raios nascem das luzes; imagem sem luzes acima do limiar não muda', () => {
    const out = run('light-rays', scene, W, H, { sourceX: 0.5, sourceY: 0 });
    expect(meanRgba(out)[0]).toBeGreaterThan(meanRgba(scene)[0] + 3);
    // abaixo do sol (longe da origem, na direção do raio) clareia
    expect(lumaAt(out, W, 92, 45)).toBeGreaterThan(lumaAt(scene, W, 92, 45) + 5);
    const flat = synth('flat', W, H);
    expect(meanAbsDiff(run('light-rays', flat, W, H), flat)).toBeLessThan(0.5);
  });

  it('water-ripple: amplitude 0 = identidade; ondas deslocam e sombreiam em anéis', () => {
    expect(run('water-ripple', scene, W, H, { amplitude: 0 })).toEqual(scene);
    const out = run('water-ripple', grad, W, H, { amplitude: 0.03 });
    expect(meanAbsDiff(out, grad)).toBeGreaterThan(2);
    // anéis: ao longo de uma linha a partir do centro, a diferença troca de sinal várias vezes
    let flips = 0;
    let last = 0;
    for (let x = 60; x < W; x++) {
      const d = Math.sign(lumaAt(out, W, x, 40) - lumaAt(grad, W, x, 40));
      if (d !== 0 && last !== 0 && d !== last) flips++;
      if (d !== 0) last = d;
    }
    expect(flips).toBeGreaterThanOrEqual(3);
  });

  it('metadados: custos e alfa como o desenho (§1)', () => {
    expect(artisticEffect('light-rays')?.cost).toBe('heavy');
    for (const id of ['tilt-shift', 'motion-blur', 'zoom-blur', 'chromatic-aberration', 'water-ripple'])
      expect(artisticEffect(id)?.alpha, id).toBe('warp');
  });
});
