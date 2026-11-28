/**
 * Fontes da Microsoft/Monotype (DIRECAO #26, checklist 4) — pelo NOME do arquivo e pela ASSINATURA: lê a tabela
 * `name` (família, copyright, marca, fabricante, licença) e o `achVendID` da `OS/2` de TTF/OTF/TTC, WOFF (zlib por
 * tabela) e WOFF2 (Brotli num bloco só; tabelas sem preenchimento entre elas). `.fntdata` (fonte embutida do
 * PowerPoint) bloqueia sempre. Licença livre declarada (OFL/Apache) passa mesmo com fornecedor "MONO" etc.
 */
import { brotliDecompressSync, inflateSync } from 'node:zlib';
import { MS_FONT_FAMILIES, MS_FONT_FILE_RE, MS_FONT_VENDORS } from './config.ts';
import { fold } from './normalize.ts';

export type FontVerdict = 'livre' | 'ms' | 'desconhecida';

export interface FontInfo {
  format: 'sfnt' | 'otf' | 'ttc' | 'woff' | 'woff2' | 'eot' | 'fntdata';
  family?: string;
  vendor?: string;
  copyright?: string;
  trademark?: string;
  manufacturer?: string;
  license?: string;
  licenseUrl?: string;
  verdict: FontVerdict;
  /** Por que o veredito (sem dado privado: só nomes de fonte e fornecedor). */
  reason: string;
}

const WOFF2_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ',
  'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS',
  'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc',
  'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
  'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
]; // prettier-ignore

const FREE_LICENSE_RE =
  /(sil open font license|open font license|\bofl\b|scripts\.sil\.org\/ofl|openfontlicense\.org|apache license|apache\.org\/licenses|ubuntu font licen[cs]e|gnu general public license|creative commons|public domain|cc0)/i;
const MS_TEXT_RE = /(microsoft|monotype|agfa)/i;

const tag = (b: Uint8Array, o: number): string =>
  String.fromCharCode(b[o] ?? 0, b[o + 1] ?? 0, b[o + 2] ?? 0, b[o + 3] ?? 0);

/** Os 4 primeiros bytes dizem que é fonte? (também pega fonte renomeada para `.png`). */
export function sniffFont(bytes: Uint8Array): FontInfo['format'] | undefined {
  if (bytes.length < 12) return undefined;
  const t = tag(bytes, 0);
  if (t === 'wOF2') return 'woff2';
  if (t === 'wOFF') return 'woff';
  if (t === 'ttcf') return 'ttc';
  if (t === 'OTTO') return 'otf';
  if (t === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'sfnt';
  // EOT: MagicNumber 0x504C em 34 (little-endian)
  if (bytes.length > 36 && bytes[34] === 0x4c && bytes[35] === 0x50) return 'eot';
  return undefined;
}

interface Tables {
  name?: Uint8Array;
  os2?: Uint8Array;
}

function sfntTables(b: Uint8Array, start = 0): Tables {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = dv.getUint16(start + 4);
  const out: Tables = {};
  for (let i = 0; i < n; i++) {
    const rec = start + 12 + i * 16;
    if (rec + 16 > b.length) break;
    const t = tag(b, rec);
    const off = dv.getUint32(rec + 8);
    const len = dv.getUint32(rec + 12);
    if (off + len > b.length) continue;
    if (t === 'name') out.name = b.subarray(off, off + len);
    if (t === 'OS/2') out.os2 = b.subarray(off, off + len);
  }
  return out;
}

function woffTables(b: Uint8Array): Tables {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = dv.getUint16(12);
  const out: Tables = {};
  for (let i = 0; i < n; i++) {
    const rec = 44 + i * 20;
    const t = tag(b, rec);
    if (t !== 'name' && t !== 'OS/2') continue;
    const off = dv.getUint32(rec + 4);
    const comp = dv.getUint32(rec + 8);
    const orig = dv.getUint32(rec + 12);
    const raw = b.subarray(off, off + comp);
    const data = comp < orig ? new Uint8Array(inflateSync(raw)) : raw;
    if (t === 'name') out.name = data;
    else out.os2 = data;
  }
  return out;
}

function readBase128(b: Uint8Array, pos: { i: number }): number {
  let v = 0;
  for (let k = 0; k < 5; k++) {
    const byte = b[pos.i++] ?? 0;
    v = v * 128 + (byte & 0x7f);
    if ((byte & 0x80) === 0) return v;
  }
  throw new Error('UIntBase128 inválido');
}

function woff2Tables(b: Uint8Array): Tables {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (tag(b, 4) === 'ttcf') return {}; // coleção em WOFF2: rara; fica "desconhecida" (pelo nome do arquivo ainda pega)
  const n = dv.getUint16(12);
  const totalCompressed = dv.getUint32(20);
  const pos = { i: 48 };
  const dir: { tag: string; length: number }[] = [];
  for (let k = 0; k < n; k++) {
    const flags = b[pos.i++] ?? 0;
    const idx = flags & 0x3f;
    let t = WOFF2_TAGS[idx] ?? '';
    if (idx === 63) {
      t = tag(b, pos.i);
      pos.i += 4;
    }
    const orig = readBase128(b, pos);
    const version = (flags >> 6) & 3;
    const transformed = t === 'glyf' || t === 'loca' ? version !== 3 : version !== 0;
    const length = transformed ? readBase128(b, pos) : orig;
    dir.push({ tag: t, length });
  }
  const stream = new Uint8Array(brotliDecompressSync(b.subarray(pos.i, pos.i + totalCompressed)));
  const out: Tables = {};
  let off = 0;
  for (const d of dir) {
    if (d.tag === 'name') out.name = stream.subarray(off, off + d.length);
    if (d.tag === 'OS/2') out.os2 = stream.subarray(off, off + d.length);
    off += d.length;
  }
  return out;
}

/** Registros da tabela `name` que interessam (Windows UTF-16BE ou Mac Roman). */
function nameRecords(name: Uint8Array): Map<number, string> {
  const dv = new DataView(name.buffer, name.byteOffset, name.byteLength);
  const count = dv.getUint16(2);
  const strOff = dv.getUint16(4);
  const out = new Map<number, string>();
  for (let i = 0; i < count; i++) {
    const r = 6 + i * 12;
    if (r + 12 > name.length) break;
    const platform = dv.getUint16(r);
    const lang = dv.getUint16(r + 4);
    const id = dv.getUint16(r + 6);
    const len = dv.getUint16(r + 8);
    const off = strOff + dv.getUint16(r + 10);
    if (off + len > name.length) continue;
    const bytes = name.subarray(off, off + len);
    let s: string;
    if (platform === 3 || platform === 0) {
      let t = '';
      for (let k = 0; k + 1 < bytes.length; k += 2)
        t += String.fromCharCode(((bytes[k] ?? 0) << 8) | (bytes[k + 1] ?? 0));
      s = t;
    } else s = Buffer.from(bytes).toString('latin1');
    // prefere inglês (0x409) do Windows; senão o primeiro
    if (!out.has(id) || (platform === 3 && lang === 0x409)) out.set(id, s);
  }
  return out;
}

function verdictOf(info: Omit<FontInfo, 'verdict' | 'reason'>): Pick<FontInfo, 'verdict' | 'reason'> {
  const license = `${info.license ?? ''} ${info.licenseUrl ?? ''}`;
  if (FREE_LICENSE_RE.test(license)) return { verdict: 'livre', reason: 'licença livre declarada na fonte' };
  if (info.vendor && MS_FONT_VENDORS.has(info.vendor))
    return { verdict: 'ms', reason: `fornecedor ${info.vendor.trim()} sem licença livre` };
  const owner = `${info.copyright ?? ''} ${info.trademark ?? ''} ${info.manufacturer ?? ''}`;
  if (MS_TEXT_RE.test(owner)) return { verdict: 'ms', reason: 'copyright/marca/fabricante Microsoft/Monotype' };
  if (info.family && MS_FONT_FAMILIES.includes(fold(info.family).trim()))
    return { verdict: 'ms', reason: `família ${info.family}` };
  return { verdict: 'desconhecida', reason: 'sem licença livre declarada (conferir à mão)' };
}

/** Lê a assinatura de uma fonte. `undefined` = não é fonte. */
export function inspectFont(bytes: Uint8Array, fileName = ''): FontInfo | undefined {
  if (/\.fntdata$/i.test(fileName))
    return { format: 'fntdata', verdict: 'ms', reason: 'fonte embutida do PowerPoint (.fntdata)' };
  const format = sniffFont(bytes);
  if (!format) return undefined;
  if (format === 'eot') {
    // o cabeçalho do EOT traz o nome da família em UTF-16LE: confere pelas famílias da Microsoft
    const head = Buffer.from(bytes.subarray(0, Math.min(bytes.length, 4096))).toString('utf16le');
    const family = MS_FONT_FAMILIES.find((f) => fold(head).includes(f));
    return family
      ? { format, family, verdict: 'ms', reason: `família ${family} (EOT)` }
      : { format, verdict: 'desconhecida', reason: 'EOT sem família conhecida (conferir à mão)' };
  }
  let tables: Tables = {};
  try {
    if (format === 'woff2') tables = woff2Tables(bytes);
    else if (format === 'woff') tables = woffTables(bytes);
    else if (format === 'ttc') {
      const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      tables = sfntTables(bytes, dv.getUint32(12));
    } else tables = sfntTables(bytes);
  } catch {
    return { format, verdict: 'desconhecida', reason: 'fonte ilegível (conferir à mão)' };
  }
  const names = tables.name ? nameRecords(tables.name) : new Map<number, string>();
  const os2 = tables.os2;
  const vendor = os2 && os2.length >= 62 ? tag(os2, 58) : undefined;
  const base: Omit<FontInfo, 'verdict' | 'reason'> = { format };
  const family = names.get(16) ?? names.get(1);
  if (family) base.family = family;
  if (vendor) base.vendor = vendor;
  for (const [id, key] of [
    [0, 'copyright'],
    [7, 'trademark'],
    [8, 'manufacturer'],
    [13, 'license'],
    [14, 'licenseUrl'],
  ] as const) {
    const v = names.get(id);
    if (v) base[key] = v;
  }
  return { ...base, ...verdictOf(base) };
}

/** Nome de arquivo de fonte da Microsoft (`comic.ttf`, `segoeui.ttf`…) ou `.fntdata`. */
export const isMsFontFileName = (name: string): boolean => MS_FONT_FILE_RE.test(name) || /\.fntdata$/i.test(name);
