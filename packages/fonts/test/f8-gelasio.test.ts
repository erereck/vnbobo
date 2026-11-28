/**
 * F8.11 — Gelasio (OFL-1.1, desenhada com a métrica da Georgia) como substituta livre da Georgia, e a leitura da
 * `cmap` que confere a cobertura de glifos. A comparação de quebra de linha com a Georgia do sistema, no Edge, é o
 * `f8-georgia-edge.test.ts`. Fontes sintéticas montadas aqui mesmo (CLAUDE.md #3); nenhum arquivo de fonte da
 * Microsoft é lido.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { brotliCompressSync, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SUBSTITUTIONS, WEB_FONTS, cssFontStack, requiredFaces, substitutionsFor } from '../src/index.ts';
import {
  cmapCodepoints,
  fontCodepoints,
  fontTable,
  glyphChars,
  glyphCoverage,
  inUnicodeRanges,
  locateFontFiles,
  parseUnicodeRange,
} from '../src/node.ts';

const require = createRequire(import.meta.url);
const GELASIO_DIR = dirname(require.resolve('@fontsource/gelasio/package.json'));
const PKG = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8')) as {
  dependencies: Record<string, string>;
};

/** O conjunto do critério (PLANO_F8, F8.11) e as minúsculas, aspas simples e travessão curto que o pt-BR usa. */
const REQUIRED = 'ÁÉÍÓÚÂÊÔÃÕÇÀ“”—…';
const EXTRA = 'á é í ó ú â ê ô ã õ ç à ‘ ’ – « » ª º ° Ü ü';
const STYLES = [
  { weight: 400, style: 'normal' },
  { weight: 700, style: 'normal' },
  { weight: 400, style: 'italic' },
  { weight: 700, style: 'italic' },
] as const;

describe('F8.11 — a tabela', () => {
  it('Georgia → Gelasio, de mesma métrica; a pilha CSS cai na Georgia e depois na serifada genérica', () => {
    expect(DEFAULT_SUBSTITUTIONS['Georgia']).toEqual({ family: 'Gelasio', metricCompatible: true });
    expect(cssFontStack('georgia', DEFAULT_SUBSTITUTIONS, 'serif')).toBe('"Gelasio", "georgia", serif');
    const r = substitutionsFor(['Georgia', 'Comic Sans MS']);
    expect(r.unknown).toEqual([]);
    expect(r.substitutions['Georgia']?.family).toBe('Gelasio');
  });

  it('as faces publicadas para a Georgia são regular, negrito e os itálicos da Gelasio', () => {
    expect(requiredFaces({ Georgia: DEFAULT_SUBSTITUTIONS['Georgia']! })).toEqual([
      { family: 'Gelasio', weight: 400, style: 'italic' },
      { family: 'Gelasio', weight: 400, style: 'normal' },
      { family: 'Gelasio', weight: 700, style: 'italic' },
      { family: 'Gelasio', weight: 700, style: 'normal' },
    ]);
  });
});

describe('F8.11 — o pacote @fontsource/gelasio', () => {
  it('versão FIXA no package.json = a instalada (DECISOES #21)', () => {
    const installed = JSON.parse(readFileSync(join(GELASIO_DIR, 'package.json'), 'utf8')) as {
      version: string;
      license: string;
    };
    expect(PKG.dependencies['@fontsource/gelasio']).toMatch(/^\d+\.\d+\.\d+$/);
    expect(installed.version).toBe(PKG.dependencies['@fontsource/gelasio']);
    expect(installed.license).toBe('OFL-1.1');
  });

  it('licença conferida: OFL-1.1 no LICENSE, no metadata e na tabela WEB_FONTS', () => {
    const license = readFileSync(join(GELASIO_DIR, 'LICENSE'), 'utf8');
    expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
    expect(license).toContain('The Gelasio Project Authors');
    expect(license).not.toMatch(/microsoft|monotype/i);
    const meta = JSON.parse(readFileSync(join(GELASIO_DIR, 'metadata.json'), 'utf8')) as {
      family: string;
      weights: number[];
      styles: string[];
      license: { type: string };
    };
    expect(meta.family).toBe('Gelasio');
    expect(meta.license.type).toBe('OFL-1.1');
    expect(WEB_FONTS['Gelasio']).toEqual({
      package: '@fontsource/gelasio',
      weights: meta.weights,
      italic: meta.styles.includes('italic'),
      license: 'OFL-1.1',
    });
  });

  it('cada face tem latin + latin-ext (o que o build publica) e a licença ao lado', () => {
    for (const s of STYLES) {
      const files = locateFontFiles({ family: 'Gelasio', ...s });
      expect(files.map((f) => f.subset)).toEqual(['latin', 'latin-ext']);
      for (const f of files) {
        expect(f.unicodeRange).toBeTruthy();
        expect(existsSync(f.licensePath)).toBe(true);
      }
    }
  });

  it('a própria fonte se declara Gelasio, com licença livre e fornecedor que não é a Microsoft/Monotype', () => {
    for (const f of locateFontFiles({ family: 'Gelasio', weight: 400, style: 'normal' })) {
      const bytes = new Uint8Array(readFileSync(f.path));
      const name = nameStrings(fontTable(bytes, 'name')!);
      expect(name.get(1)).toBe('Gelasio');
      expect(name.get(14)).toMatch(/openfontlicense\.org|scripts\.sil\.org\/OFL/i);
      expect([...name.values()].join('\n')).not.toMatch(/microsoft|monotype|georgia/i);
      const os2 = fontTable(bytes, 'OS/2')!;
      const vendor = String.fromCharCode(...os2.subarray(58, 62));
      expect(['MS  ', 'MSFT', 'MONO', 'MT  ', 'AGFA', 'TMC ']).not.toContain(vendor);
    }
  });
});

describe('F8.11 — cobertura de glifos', () => {
  it('Á É Í Ó Ú Â Ê Ô Ã Õ Ç À “ ” — … = 100 % nas quatro faces publicadas (e nas minúsculas e afins)', () => {
    for (const s of STYLES) {
      const req = glyphCoverage({ family: 'Gelasio', ...s }, REQUIRED);
      expect(req.total).toBe(16);
      expect(req, `${s.weight} ${s.style}`).toMatchObject({ covered: 16, missing: [], ratio: 1, files: 2 });
      expect(glyphCoverage({ family: 'Gelasio', ...s }, EXTRA).missing).toEqual([]);
    }
  });

  it('o caractere que falta aparece em `missing`, na ordem do texto', () => {
    const c = glyphCoverage({ family: 'Gelasio', weight: 400, style: 'normal' }, 'Olá 漢 ç 字');
    expect(c.missing).toEqual(['漢', '字']);
    expect(c.covered).toBe(c.total - 2);
    expect(c.ratio).toBeLessThan(1);
  });

  it('só os subconjuntos pedidos contam (sem latin-ext, o Ā some)', () => {
    const face = { family: 'Gelasio', weight: 400, style: 'normal' } as const;
    expect(glyphCoverage(face, 'Ā').missing).toEqual([]);
    expect(glyphCoverage(face, 'Ā', ['latin']).missing).toEqual(['Ā']);
    expect(glyphCoverage(face, '')).toMatchObject({ total: 0, ratio: 1 });
  });

  it('caracteres invisíveis não pedem glifo; repetidos contam uma vez', () => {
    expect(glyphChars('a‍b️a\n\tç ﻿')).toEqual(['a', 'b', 'ç', ' ']);
  });

  it('WOFF e WOFF2 do mesmo arquivo dão o MESMO mapa (dois leitores independentes concordam)', () => {
    for (const f of locateFontFiles({ family: 'Gelasio', weight: 700, style: 'italic' })) {
      const w2 = fontCodepoints(new Uint8Array(readFileSync(f.path)));
      const w1 = fontCodepoints(new Uint8Array(readFileSync(f.path.replace(/\.woff2$/, '.woff'))));
      expect(w2.size).toBeGreaterThan(100);
      expect([...w2].sort((a, b) => a - b)).toEqual([...w1].sort((a, b) => a - b));
    }
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Fontes SINTÉTICAS (só a `cmap`) nos três contêineres.

const u16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff];
const u32 = (v: number): number[] => [(v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff];
const ascii = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));

/** cmap: (3,1) formato 4, (3,10) formato 12, (0,3) formato 0 e (1,0) Mac (ignorada). */
function syntheticCmap(): Uint8Array {
  // formato 4: A–C → glifos 1–3 (delta); á–â por idRangeOffset → [5, 0] (â = glifo 0 = sem desenho); 0xFFFF final
  const seg = 3;
  const f4 = [
    ...u16(4), ...u16(0), ...u16(0), ...u16(seg * 2), ...u16(4), ...u16(1), ...u16(2),
    ...u16(0x43), ...u16(0xe2), ...u16(0xffff), ...u16(0),
    ...u16(0x41), ...u16(0xe1), ...u16(0xffff),
    ...u16(0xffc0), ...u16(0), ...u16(1),
    ...u16(0), ...u16(4), ...u16(0),
    ...u16(5), ...u16(0),
  ]; // prettier-ignore
  f4.splice(2, 2, ...u16(f4.length));
  // formato 12: 😀–😁 → glifos 10–11; € → glifo 0 (sem desenho)
  const f12 = [
    ...u16(12), ...u16(0), ...u32(16 + 24), ...u32(0), ...u32(2),
    ...u32(0x1f600), ...u32(0x1f601), ...u32(10),
    ...u32(0x20ac), ...u32(0x20ac), ...u32(0),
  ]; // prettier-ignore
  // formato 0: só o espaço → glifo 7 (256 bytes quase todos zero: comprime bem no WOFF)
  const f0 = [...u16(0), ...u16(262), ...u16(0), ...Array.from({ length: 256 }, (_, c) => (c === 0x20 ? 7 : 0))];
  // Mac (1,0) formato 0 que mapearia 'Z' — não é Unicode: ignorada
  const mac = [...u16(0), ...u16(262), ...u16(0), ...Array.from({ length: 256 }, (_, c) => (c === 0x5a ? 9 : 0))];
  const subs: [number, number, number[]][] = [
    [3, 1, f4],
    [3, 10, f12],
    [0, 3, f0],
    [1, 0, mac],
  ];
  const head = [...u16(0), ...u16(subs.length)];
  let off = head.length + subs.length * 8;
  const recs: number[] = [];
  const body: number[] = [];
  for (const [p, e, t] of subs) {
    recs.push(...u16(p), ...u16(e), ...u32(off));
    body.push(...t);
    off += t.length;
  }
  return new Uint8Array([...head, ...recs, ...body]);
}

const EXPECTED = [0x20, 0x41, 0x42, 0x43, 0xe1, 0x1f600, 0x1f601];

function sfnt(cmap: Uint8Array): Uint8Array {
  const header = [...u32(0x00010000), ...u16(1), ...u16(16), ...u16(0), ...u16(0)];
  const rec = [...ascii('cmap'), ...u32(0), ...u32(12 + 16), ...u32(cmap.length)];
  return new Uint8Array([...header, ...rec, ...cmap]);
}

function woff(cmap: Uint8Array): Uint8Array {
  const comp = new Uint8Array(deflateSync(cmap));
  expect(comp.length).toBeLessThan(cmap.length); // exercita o caminho comprimido
  const total = 44 + 20 + comp.length;
  const header = [
    ...ascii('wOFF'), ...u32(0x00010000), ...u32(total), ...u16(1), ...u16(0), ...u32(12 + 16 + cmap.length),
    ...u16(1), ...u16(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0),
  ]; // prettier-ignore
  const dir = [...ascii('cmap'), ...u32(44 + 20), ...u32(comp.length), ...u32(cmap.length), ...u32(0)];
  return new Uint8Array([...header, ...dir, ...comp]);
}

/** UIntBase128 do WOFF2. */
function base128(v: number): number[] {
  const out = [v & 0x7f];
  for (let x = Math.floor(v / 128); x > 0; x = Math.floor(x / 128)) out.unshift((x & 0x7f) | 0x80);
  return out;
}

function woff2(cmap: Uint8Array, extra?: { tag: string; bytes: Uint8Array }): Uint8Array {
  // diretório: 'name' (índice 5) ou uma etiqueta por extenso (63) antes da cmap (índice 0) — o deslocamento conta
  const dir: number[] = [];
  const tables: number[] = [];
  if (extra) {
    const known = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name'].indexOf(extra.tag);
    dir.push(...(known >= 0 ? [known] : [63, ...ascii(extra.tag)]), ...base128(extra.bytes.length));
    tables.push(...extra.bytes);
  }
  dir.push(0, ...base128(cmap.length));
  tables.push(...cmap);
  const stream = new Uint8Array(brotliCompressSync(new Uint8Array(tables)));
  const n = extra ? 2 : 1;
  const total = 48 + dir.length + stream.length;
  const header = [
    ...ascii('wOF2'), ...u32(0x00010000), ...u32(total), ...u16(n), ...u16(0), ...u32(12 + 16 * n + tables.length),
    ...u32(stream.length), ...u16(1), ...u16(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0), ...u32(0),
  ]; // prettier-ignore
  return new Uint8Array([...header, ...dir, ...stream]);
}

const sorted = (s: Set<number>): number[] => [...s].sort((a, b) => a - b);

describe('F8.11 — leitura da cmap (fontes sintéticas)', () => {
  it('formatos 4 (delta e idRangeOffset), 12 e 0; glifo 0 e subtabela não Unicode ficam de fora', () => {
    expect(sorted(cmapCodepoints(syntheticCmap()))).toEqual(EXPECTED);
  });

  it('TTF, WOFF (zlib) e WOFF2 (Brotli) dão o mesmo mapa', () => {
    const cmap = syntheticCmap();
    expect(sorted(fontCodepoints(sfnt(cmap)))).toEqual(EXPECTED);
    expect(sorted(fontCodepoints(woff(cmap)))).toEqual(EXPECTED);
    expect(sorted(fontCodepoints(woff2(cmap)))).toEqual(EXPECTED);
  });

  it('WOFF2: a cmap depois de outra tabela (conhecida ou por extenso) é achada pelo deslocamento', () => {
    const cmap = syntheticCmap();
    const pad = new Uint8Array(37).fill(0xab);
    expect(sorted(fontCodepoints(woff2(cmap, { tag: 'name', bytes: pad })))).toEqual(EXPECTED);
    expect(sorted(fontCodepoints(woff2(cmap, { tag: 'Xtra', bytes: pad })))).toEqual(EXPECTED);
    expect(fontTable(woff2(cmap, { tag: 'Xtra', bytes: pad }), 'Xtra')).toEqual(pad);
    expect(fontTable(woff2(cmap), 'name')).toBeUndefined();
    expect(fontTable(sfnt(cmap), 'OS/2')).toBeUndefined();
  });

  it('arquivo que não é fonte, cortado ou sem cmap: erro claro', () => {
    expect(() => fontCodepoints(new TextEncoder().encode('isto não é uma fonte'))).toThrow(/fonte ilegível/);
    expect(() => fontCodepoints(new Uint8Array(4))).toThrow(/curto demais/);
    const noCmap = sfnt(syntheticCmap());
    noCmap.set(ascii('xxxx'), 12);
    expect(() => fontCodepoints(noCmap)).toThrow(/sem tabela cmap/);
    const cut = sfnt(syntheticCmap()).subarray(0, 40);
    expect(() => fontCodepoints(cut)).toThrow(/fora do arquivo/);
  });
});

describe('F8.11 — unicode-range', () => {
  it('intervalos, pontos soltos e curingas', () => {
    expect(parseUnicodeRange('U+0000-00FF, U+0131,u+1E??')).toEqual([
      [0, 0xff],
      [0x131, 0x131],
      [0x1e00, 0x1eff],
    ]);
    expect(inUnicodeRanges(0x1e9e, parseUnicodeRange('U+1E??'))).toBe(true);
    expect(inUnicodeRanges(0x1f00, parseUnicodeRange('U+1E??'))).toBe(false);
    expect(() => parseUnicodeRange('U+XYZ')).toThrow(/inválido/);
  });
});

/** Tabela `name`: registros Windows (plataforma 3) por nameID, em UTF-16BE. */
function nameStrings(t: Uint8Array): Map<number, string> {
  const dv = new DataView(t.buffer, t.byteOffset, t.byteLength);
  const count = dv.getUint16(2);
  const strOff = dv.getUint16(4);
  const out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (dv.getUint16(r) !== 3) continue;
    const id = dv.getUint16(r + 6);
    const len = dv.getUint16(r + 8);
    const off = dv.getUint16(r + 10);
    let s = '';
    for (let k = 0; k < len; k += 2) s += String.fromCharCode(dv.getUint16(strOff + off + k));
    out.set(id, s);
  }
  return out;
}
