/**
 * @vnbobo/fonts — leitura da `cmap` (F8.11; Node apenas: zlib/Brotli do `node:zlib`).
 *
 * Lê a tabela `cmap` de uma fonte (TTF/OTF, WOFF com zlib por tabela, WOFF2 com Brotli num bloco só) e diz quais
 * caracteres ela DESENHA (glifo diferente de 0, o `.notdef`). A cobertura de um texto por uma face web livre, como o
 * navegador escolheria os arquivos pelo `unicode-range`, é o `glyphCoverage` de `./node` (que usa estas funções).
 *
 * Só LÊ bytes; não converte, não copia, não grava nada.
 */
import { brotliDecompressSync, inflateSync } from 'node:zlib';

/** Etiquetas conhecidas do WOFF2 (índice 0–62 dos `flags` do diretório; 63 = etiqueta escrita por extenso). */
const WOFF2_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ',
  'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS',
  'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc',
  'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
  'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
]; // prettier-ignore

const tagAt = (b: Uint8Array, o: number): string =>
  String.fromCharCode(b[o] ?? 0, b[o + 1] ?? 0, b[o + 2] ?? 0, b[o + 3] ?? 0);

const view = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);

function fail(msg: string): never {
  throw new Error(`fonte ilegível: ${msg}`);
}

function sfntTable(b: Uint8Array, want: string): Uint8Array | undefined {
  const dv = view(b);
  const n = dv.getUint16(4);
  for (let i = 0; i < n; i++) {
    const rec = 12 + i * 16;
    if (rec + 16 > b.length) fail('diretório de tabelas cortado');
    if (tagAt(b, rec) !== want) continue;
    const off = dv.getUint32(rec + 8);
    const len = dv.getUint32(rec + 12);
    if (off + len > b.length) fail(`tabela ${want} fora do arquivo`);
    return b.subarray(off, off + len);
  }
  return undefined;
}

function woffTable(b: Uint8Array, want: string): Uint8Array | undefined {
  const dv = view(b);
  const n = dv.getUint16(12);
  for (let i = 0; i < n; i++) {
    const rec = 44 + i * 20;
    if (rec + 20 > b.length) fail('diretório de tabelas cortado');
    if (tagAt(b, rec) !== want) continue;
    const off = dv.getUint32(rec + 4);
    const comp = dv.getUint32(rec + 8);
    const orig = dv.getUint32(rec + 12);
    if (off + comp > b.length) fail(`tabela ${want} fora do arquivo`);
    const raw = b.subarray(off, off + comp);
    return comp < orig ? new Uint8Array(inflateSync(raw)) : raw;
  }
  return undefined;
}

function readBase128(b: Uint8Array, pos: { i: number }): number {
  let v = 0;
  for (let k = 0; k < 5; k++) {
    const byte = b[pos.i++];
    if (byte === undefined) fail('UIntBase128 cortado');
    if (k === 0 && byte === 0x80) fail('UIntBase128 com zero à esquerda');
    v = v * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return v;
  }
  fail('UIntBase128 longo demais');
}

function woff2Table(b: Uint8Array, want: string): Uint8Array | undefined {
  const dv = view(b);
  if (tagAt(b, 4) === 'ttcf') fail('coleção (ttcf) em WOFF2 não é lida');
  const n = dv.getUint16(12);
  const totalCompressed = dv.getUint32(20);
  const pos = { i: 48 };
  const dir: { tag: string; length: number }[] = [];
  for (let k = 0; k < n; k++) {
    const flags = b[pos.i++] ?? fail('diretório cortado');
    const idx = flags & 0x3f;
    let t = WOFF2_TAGS[idx] ?? '';
    if (idx === 63) {
      t = tagAt(b, pos.i);
      pos.i += 4;
    }
    const orig = readBase128(b, pos);
    const version = (flags >> 6) & 3;
    // glyf/loca: versão 0 = transformada (3 = sem transformação); nas outras, 0 = sem transformação
    const transformed = t === 'glyf' || t === 'loca' ? version !== 3 : version !== 0;
    dir.push({ tag: t, length: transformed ? readBase128(b, pos) : orig });
  }
  if (!dir.some((d) => d.tag === want)) return undefined;
  if (pos.i + totalCompressed > b.length) fail('bloco comprimido fora do arquivo');
  const stream = new Uint8Array(brotliDecompressSync(b.subarray(pos.i, pos.i + totalCompressed)));
  // as tabelas vêm concatenadas na ordem do diretório, sem preenchimento entre elas
  let off = 0;
  for (const d of dir) {
    if (d.tag === want) {
      if (off + d.length > stream.length) fail(`tabela ${want} fora do bloco`);
      return stream.subarray(off, off + d.length);
    }
    off += d.length;
  }
  return undefined;
}

/** Os bytes de uma tabela (`cmap`, `name`, `OS/2`…) de uma fonte TTF/OTF, WOFF ou WOFF2; `undefined` se não houver. */
export function fontTable(bytes: Uint8Array, tag: string): Uint8Array | undefined {
  if (bytes.length < 12) fail('arquivo curto demais');
  const sig = tagAt(bytes, 0);
  if (sig === 'wOF2') return woff2Table(bytes, tag);
  if (sig === 'wOFF') return woffTable(bytes, tag);
  if (sig === 'OTTO' || sig === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0))
    return sfntTable(bytes, tag);
  return fail(`assinatura desconhecida "${sig}"`);
}

/** Subtabela da `cmap` que mapeia Unicode? (plataforma 0; Windows 3 com codificação 1 = BMP ou 10 = completo). */
const isUnicode = (platform: number, encoding: number): boolean =>
  platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));

function addFormat4(t: Uint8Array, at: number, out: Set<number>): void {
  const dv = view(t);
  const segX2 = dv.getUint16(at + 6);
  const seg = segX2 / 2;
  const ends = at + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffs = deltas + segX2;
  if (rangeOffs + segX2 > t.length) fail('cmap formato 4 cortada');
  for (let s = 0; s < seg; s++) {
    const end = dv.getUint16(ends + s * 2);
    const start = dv.getUint16(starts + s * 2);
    const delta = dv.getUint16(deltas + s * 2);
    const ro = dv.getUint16(rangeOffs + s * 2);
    for (let c = start; c <= end && c !== 0xffff; c++) {
      let glyph: number;
      if (ro === 0) glyph = (c + delta) & 0xffff;
      else {
        const g = rangeOffs + s * 2 + ro + (c - start) * 2;
        if (g + 2 > t.length) continue;
        const raw = dv.getUint16(g);
        glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
      }
      if (glyph !== 0) out.add(c);
    }
  }
}

function addFormat12(t: Uint8Array, at: number, out: Set<number>): void {
  const dv = view(t);
  const groups = dv.getUint32(at + 12);
  if (at + 16 + groups * 12 > t.length) fail('cmap formato 12 cortada');
  for (let g = 0; g < groups; g++) {
    const rec = at + 16 + g * 12;
    const start = dv.getUint32(rec);
    const end = Math.min(dv.getUint32(rec + 4), 0x10ffff);
    const glyph = dv.getUint32(rec + 8);
    for (let c = start; c <= end; c++) if (glyph + (c - start) !== 0) out.add(c);
  }
}

function addFormat6(t: Uint8Array, at: number, out: Set<number>): void {
  const dv = view(t);
  const first = dv.getUint16(at + 6);
  const count = dv.getUint16(at + 8);
  if (at + 10 + count * 2 > t.length) fail('cmap formato 6 cortada');
  for (let i = 0; i < count; i++) if (dv.getUint16(at + 10 + i * 2) !== 0) out.add(first + i);
}

function addFormat0(t: Uint8Array, at: number, out: Set<number>): void {
  if (at + 6 + 256 > t.length) fail('cmap formato 0 cortada');
  for (let c = 0; c < 256; c++) if (t[at + 6 + c] !== 0) out.add(c);
}

/** Pontos de código com glifo numa tabela `cmap` (união das subtabelas Unicode nos formatos 0, 4, 6 e 12). */
export function cmapCodepoints(cmap: Uint8Array): Set<number> {
  const dv = view(cmap);
  if (cmap.length < 4) fail('cmap vazia');
  const n = dv.getUint16(2);
  const out = new Set<number>();
  const seen = new Set<number>();
  for (let i = 0; i < n; i++) {
    const rec = 4 + i * 8;
    if (rec + 8 > cmap.length) fail('cmap: registros cortados');
    const platform = dv.getUint16(rec);
    const encoding = dv.getUint16(rec + 2);
    const at = dv.getUint32(rec + 4);
    if (!isUnicode(platform, encoding) || seen.has(at) || at + 4 > cmap.length) continue;
    seen.add(at);
    const format = dv.getUint16(at);
    if (format === 4) addFormat4(cmap, at, out);
    else if (format === 12) addFormat12(cmap, at, out);
    else if (format === 6) addFormat6(cmap, at, out);
    else if (format === 0) addFormat0(cmap, at, out);
  }
  return out;
}

/** Pontos de código que uma fonte (bytes de TTF/OTF, WOFF ou WOFF2) desenha. */
export function fontCodepoints(bytes: Uint8Array): Set<number> {
  const cmap = fontTable(bytes, 'cmap');
  if (!cmap) fail('sem tabela cmap');
  return cmapCodepoints(cmap);
}

/** `unicode-range` CSS (`U+0000-00FF,U+0131,U+1E??`) → intervalos fechados. */
export function parseUnicodeRange(range: string): [number, number][] {
  const out: [number, number][] = [];
  for (const raw of range.split(',')) {
    const part = raw.trim().replace(/^u\+/i, '');
    if (!part) continue;
    const m = /^([0-9a-f?]{1,6})(?:-([0-9a-f]{1,6}))?$/i.exec(part);
    if (!m) throw new Error(`unicode-range inválido: ${raw.trim()}`);
    const a = m[1] as string;
    if (a.includes('?')) out.push([parseInt(a.replace(/\?/g, '0'), 16), parseInt(a.replace(/\?/g, 'f'), 16)]);
    else out.push([parseInt(a, 16), parseInt(m[2] ?? a, 16)]);
  }
  return out;
}

/** O ponto de código cai em algum dos intervalos (`parseUnicodeRange`)? */
export const inUnicodeRanges = (cp: number, ranges: readonly (readonly [number, number])[]): boolean =>
  ranges.some(([a, b]) => cp >= a && cp <= b);

/**
 * Caracteres de controle e de formatação invisível não pedem glifo: C0/C1, espaço de largura zero, ZWNJ/ZWJ, marcas
 * de direção, junções invisíveis (U+2060–2064), seletores de variação (U+FE00–FE0F) e o BOM.
 */
const needsGlyph = (cp: number): boolean =>
  cp >= 0x20 &&
  !(cp >= 0x7f && cp <= 0x9f) &&
  !(cp >= 0x200b && cp <= 0x200f) &&
  !(cp >= 0x2060 && cp <= 0x2064) &&
  !(cp >= 0xfe00 && cp <= 0xfe0f) &&
  cp !== 0xfeff;

/** Caracteres distintos de um texto que pedem glifo, na ordem em que aparecem (por ponto de código). */
export function glyphChars(text: string): string[] {
  const chars: string[] = [];
  const seen = new Set<number>();
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (!needsGlyph(cp) || seen.has(cp)) continue;
    seen.add(cp);
    chars.push(ch);
  }
  return chars;
}
