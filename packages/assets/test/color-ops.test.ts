import type { ColorOp } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { bakeColorOps, clrChangeToleranceFor, lumTable, parseHexColor } from '../src/index.ts';

/** Pixels RGBA de uma lista de cores. */
function pixels(...colors: [number, number, number, number?][]): Uint8Array {
  return new Uint8Array(colors.flatMap(([r, g, b, a = 255]) => [r, g, b, a]));
}
function at(px: Uint8Array, i: number): number[] {
  return [...px.subarray(i * 4, i * 4 + 4)];
}

describe('bakeColorOps: cada ColorOp com pixels conferidos', () => {
  it('clrChange: cor alvo (± tolerância por canal) fica transparente; o resto não muda', async () => {
    const op: ColorOp = { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' };
    const input = pixels([255, 255, 255], [254, 255, 255], [240, 255, 255], [10, 20, 30, 200]);
    // PNG: tolerância 1
    const pngOut = await bakeColorOps(input, [op], { clrChangeTolerance: clrChangeToleranceFor('image/png') });
    expect(at(pngOut, 0)).toEqual([255, 255, 255, 0]);
    expect(at(pngOut, 1)).toEqual([255, 255, 255, 0]);
    expect(at(pngOut, 2)).toEqual([240, 255, 255, 255]);
    expect(at(pngOut, 3)).toEqual([10, 20, 30, 200]);
    // JPEG: tolerância 15 pega o 240
    const jpgOut = await bakeColorOps(input, [op], { clrChangeTolerance: clrChangeToleranceFor('image/jpeg') });
    expect(at(jpgOut, 2)[3]).toBe(0);
    // BMP: exato
    const bmpOut = await bakeColorOps(input, [op], { clrChangeTolerance: clrChangeToleranceFor('image/bmp') });
    expect(at(bmpOut, 1)[3]).toBe(255);
    // a entrada não é alterada
    expect(at(input, 0)).toEqual([255, 255, 255, 255]);
    // troca por cor opaca: muda a cor e mantém o alfa do pixel
    const swap = await bakeColorOps(pixels([0, 0, 0, 128]), [{ op: 'clrChange', from: '#000000', to: '#FF0000' }]);
    expect(at(swap, 0)).toEqual([255, 0, 0, 128]);
    expect(clrChangeToleranceFor('image/gif')).toBe(9);
  });

  it('clrChange com `tolerance` (F7, W15): a fração do projeto vale mais que a do formato de origem', async () => {
    // 0,1 × 255 = 25,5 → 26 por canal: pega Δ 26 e não Δ 27, mesmo com a tolerância de PNG (1) nas opções
    const op: ColorOp = { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00', tolerance: 0.1 };
    const input = pixels([229, 255, 255], [228, 255, 255], [255, 229, 240]);
    const out = await bakeColorOps(input, [op], { clrChangeTolerance: clrChangeToleranceFor('image/png') });
    expect(at(out, 0)[3]).toBe(0);
    expect(at(out, 1)).toEqual([228, 255, 255, 255]);
    expect(at(out, 2)[3]).toBe(0);
    // tolerância 0 = exata (mesmo com a de JPEG nas opções)
    const exact = await bakeColorOps(pixels([254, 255, 255]), [{ ...op, tolerance: 0 }], {
      clrChangeTolerance: clrChangeToleranceFor('image/jpeg'),
    });
    expect(at(exact, 0)[3]).toBe(255);
  });

  it('duotone: luminância 0 → escura, 255 → clara, meio-termo interpolado; alfa intacto', async () => {
    const out = await bakeColorOps(pixels([0, 0, 0], [255, 255, 255, 77], [128, 128, 128]), [
      { op: 'duotone', dark: '#000000', light: '#FF8040' },
    ]);
    expect(at(out, 0)).toEqual([0, 0, 0, 255]);
    expect(at(out, 1)).toEqual([255, 128, 64, 77]);
    // lum(128,128,128) = (128·256)>>8 = 128 → 128/255 ≈ 0,502
    expect(at(out, 2)).toEqual([128, 64, 32, 255]);
  });

  it('grayscale: Rec. 601 em inteiros (R·76 + G·151 + B·29) >> 8; alfa intacto', async () => {
    const out = await bakeColorOps(pixels([255, 0, 0, 9], [0, 255, 0], [0, 0, 255]), [{ op: 'grayscale' }]);
    expect(at(out, 0)).toEqual([75, 75, 75, 9]);
    expect(at(out, 1)).toEqual([150, 150, 150, 255]);
    expect(at(out, 2)).toEqual([28, 28, 28, 255]);
  });

  it('biLevel: luminância ≥ limiar → branco, abaixo → preto', async () => {
    const out = await bakeColorOps(pixels([127, 127, 127], [128, 128, 128, 3], [255, 0, 0]), [
      { op: 'biLevel', threshold: 0.5 },
    ]);
    expect(at(out, 0)).toEqual([0, 0, 0, 255]);
    expect(at(out, 1)).toEqual([255, 255, 255, 3]);
    expect(at(out, 2)).toEqual([0, 0, 0, 255]);
    const low = await bakeColorOps(pixels([70, 70, 70]), [{ op: 'biLevel', threshold: 0.25 }]);
    expect(at(low, 0)).toEqual([255, 255, 255, 255]);
  });

  it('lum: brilho −100 % = preto; fórmula do PowerPoint (metade do brilho antes e metade depois do contraste)', async () => {
    const black = await bakeColorOps(pixels([10, 200, 255]), [{ op: 'lum', bright: -1, contrast: 0 }]);
    expect(at(black, 0)).toEqual([0, 0, 0, 255]);
    const darker = await bakeColorOps(pixels([100, 20, 255]), [{ op: 'lum', bright: -0.1, contrast: 0 }]);
    expect(at(darker, 0)).toEqual([75, 0, 230, 255]); // x − 25,5 arredondado
    // contraste +50 %: m = 128 / (128 − 63,5) ≈ 1,9845; x = 200 → (200 − 128)·m + 128 ≈ 270,9 → 255
    const t = lumTable(0, 0.5);
    expect(t[200]).toBe(255);
    expect(t[128]).toBe(128);
    expect(t[100]).toBe(72);
    // "desbotar" (bright 70 %, contrast −70 %): tudo claro
    const wash = lumTable(0.7, -0.7);
    expect(wash[0]).toBe(205);
    expect(wash[255]).toBe(255);
    // sem efeito
    const same = await bakeColorOps(pixels([1, 2, 3]), [{ op: 'lum', bright: 0, contrast: 0 }]);
    expect(at(same, 0)).toEqual([1, 2, 3, 255]);
  });

  it('operações em sequência na ordem do XML; entrada inválida rejeitada', async () => {
    const out = await bakeColorOps(pixels([255, 255, 255]), [
      { op: 'grayscale' },
      { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' },
    ]);
    expect(at(out, 0)[3]).toBe(0);
    await expect(bakeColorOps(new Uint8Array(3), [])).rejects.toThrow();
    expect(parseHexColor('#11223344')).toEqual([0x11, 0x22, 0x33, 0x44]);
    expect(() => parseHexColor('azul')).toThrow();
  });
});

// Entrada PURA `@vnbobo/assets/color-ops` (W5, pedido 5 do editor / 4 do E02): o navegador (pasta do computador
// aberta no editor, sem servidor) assa as cores sem carregar o sharp — a mesma função do pipeline.
describe('@vnbobo/assets/color-ops (entrada pura, sem sharp)', () => {
  it('exporta applyColorOps e dá o mesmo que o bakeColorOps do pipeline', async () => {
    const pure = await import('@vnbobo/assets/color-ops');
    const op: ColorOp = { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' };
    const input = pixels([255, 255, 255], [10, 20, 30, 200]);
    const viaPure = pure.applyColorOps(input.slice(), [op], {
      clrChangeTolerance: pure.clrChangeToleranceFor('image/png'),
    });
    const viaPipeline = await bakeColorOps(input.slice(), [op], {
      clrChangeTolerance: clrChangeToleranceFor('image/png'),
    });
    expect([...viaPure]).toEqual([...viaPipeline]);
    expect(at(viaPure, 0)).toEqual([255, 255, 255, 0]);
  });
});
