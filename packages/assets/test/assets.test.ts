import { PNG } from 'pngjs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { sniff } from '../src/index.ts';

function bytesOf(text: string): Uint8Array {
  return new Uint8Array([...text].map((c) => c.charCodeAt(0)));
}

describe('sniff (formato real pelos bytes)', () => {
  it('PNG verdadeiro e BMP disfarçado de .png', () => {
    const png = PNG.sync.write(new PNG({ width: 1, height: 1 }));
    expect(sniff(png)?.mime).toBe('image/png');
    const bmp = new Uint8Array(54);
    bmp.set(bytesOf('BM'));
    expect(sniff(bmp)).toEqual({ mime: 'image/bmp', ext: 'bmp', kind: 'image' });
  });

  it('JPEG sem extensão (o arquivo "1" das músicas), GIF, WAV, MP3, MP4, WDP, SVG', () => {
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))?.ext).toBe('jpg');
    expect(sniff(bytesOf('GIF89a......'))?.ext).toBe('gif');
    expect(sniff(bytesOf('RIFF\0\0\0\0WAVEfmt '))?.kind).toBe('audio');
    expect(sniff(bytesOf('ID3\u0004\0'))?.mime).toBe('audio/mpeg');
    expect(sniff(bytesOf('\0\0\0\u0018ftypmp42'))?.mime).toBe('video/mp4');
    expect(sniff(new Uint8Array([0x49, 0x49, 0xbc, 0x01]))?.ext).toBe('wdp');
    expect(sniff(bytesOf('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'))?.mime).toBe(
      'image/svg+xml',
    );
    expect(sniff(bytesOf('qualquer coisa'))).toBeNull();
  });

  it('WMF sem cabeçalho "placeable" (os 9 dos jogos), WMF placeable e EMF: tipo `other`', () => {
    // METAHEADER: tipo 1 (memória), 9 palavras, versão 0x0300, tamanho, nº de objetos…
    const wmf = new Uint8Array([1, 0, 9, 0, 0, 3, 0x93, 0, 0, 0, 2, 0, 0x20, 0, 0, 0, 0, 0]);
    expect(sniff(wmf)).toEqual({ mime: 'image/wmf', ext: 'wmf', kind: 'other' });
    expect(sniff(new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, 0, 0]))?.mime).toBe('image/wmf');
    const emf = new Uint8Array(48);
    emf.set([1, 0, 0, 0]);
    emf.set(bytesOf(' EMF'), 40);
    expect(sniff(emf)?.mime).toBe('image/emf');
    // parecido, mas não é WMF (versão inválida)
    expect(sniff(new Uint8Array([1, 0, 9, 0, 0, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBeNull();
  });

  it('EOT (as .fntdata do PowerPoint) é fonte que nunca é publicada; OTF e TTF', () => {
    const eot = new Uint8Array(80);
    const dv = new DataView(eot.buffer);
    dv.setUint32(0, eot.length, true); // EOTSize
    dv.setUint32(4, 0, true); // FontDataSize
    dv.setUint32(8, 0x00020002, true); // Version
    dv.setUint16(34, 0x504c, true); // MagicNumber
    expect(sniff(eot)).toEqual({ mime: 'application/vnd.ms-fontobject', ext: 'eot', kind: 'font' });
    dv.setUint32(8, 0x00030000, true);
    expect(sniff(eot)).toBeNull();
    expect(sniff(bytesOf('OTTO\0\u0009\0\u0080'))).toEqual({ mime: 'font/otf', ext: 'otf', kind: 'font' });
    expect(sniff(new Uint8Array([0, 1, 0, 0, 0, 12]))).toEqual({ mime: 'font/ttf', ext: 'ttf', kind: 'font' });
    expect(sniff(bytesOf('wOF2\0\u0001'))?.ext).toBe('woff2');
  });

  it('sharp carrega (binário nativo instalado)', async () => {
    const out = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#ff0000' } })
      .webp()
      .toBuffer();
    expect(sniff(out)?.mime).toBe('image/webp');
  });
});

// Os antigos `it.todo` do esqueleto viraram testes reais:
// - BMP → WebP no tamanho exibido, JPEG menor mantido, PNG opaco sem alfa, GIF animado, cache:
//   `variant.test.ts`; cada ColorOp com pixels: `color-ops.test.ts`; plano de variantes na
//   fixture: `plan.test.ts`; build completo: `build.test.ts`; DPI e BMP: `header.test.ts`;
//   medições nos originais (pulado sem `local/`): `originals.test.ts`.

describe('sniff: SVG com BOM', () => {
  it('reconhece SVG precedido de BOM UTF-8', () => {
    const svg = new Uint8Array(
      [0xef, 0xbb, 0xbf, ...'<svg xmlns="http://www.w3.org/2000/svg"/>'].map((c) =>
        typeof c === 'number' ? c : c.charCodeAt(0),
      ),
    );
    expect(sniff(svg)?.mime).toBe('image/svg+xml');
  });
});
