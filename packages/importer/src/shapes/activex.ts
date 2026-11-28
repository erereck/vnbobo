/**
 * W19 (correção final do PPTX-13): a legenda (`Caption`) de um RÓTULO ActiveX (MS Forms 2.0 `Label`), lida da
 * persistência do controle. Antes o rótulo entrava sempre vazio (`lost: ['label.caption']`) e o relatório dizia só
 * "convertido": no jogo nada aparecia onde ele estava.
 *
 * Onde a legenda fica (`ppt/activeX/activeXN.xml`, `ax:persistence`):
 * - `persistPropertyBag`: no próprio XML (`<ax:ocxPr ax:name="Caption" ax:value="…"/>`);
 * - `persistStorage`: o `.bin` da relação `activeXControlBinary` é um CFB com o stream `contents` (o controle);
 * - `persistStreamInit`/`persistStream`: o `.bin` é o stream do controle, precedido do CLSID (16 bytes) quando vem.
 *
 * O stream é o `LabelControl` de [MS-OFORMS] §2.2.4: versão 0.2, `cbLabel`, `PropMask` e o `DataBlock` (campos na
 * ordem da máscara, cada um alinhado ao próprio tamanho); a legenda é um `fmString` no `ExtraDataBlock` (tamanho em
 * bytes com o bit 31 = "comprimido": 1 byte por caractere; senão UTF-16LE), alinhado a 4 bytes.
 *
 * Qualquer coisa fora disso (outra versão, binário truncado ou sintético, CFB sem `contents`) = `undefined`: quem
 * chama avisa que o texto ficou de fora. Puro (sem `node:*`): roda igual no Worker do editor.
 *
 * Dono: grupo pipeline (W19).
 */
import CFB from 'cfb';
import type { OoxmlPackage } from '../pkg/package.ts';
import { attr, children, NS, type XElement } from '../pkg/xml.ts';

/** Teto da legenda lida (um rótulo de verdade tem poucas palavras; acima disso o binário não é um Label). */
const CAPTION_MAX_BYTES = 64 * 1024;

/** CLSID (`978C9E23-D4B0-…`) → os 16 bytes do GUID como gravados (Data1–3 little-endian, Data4 como está). */
export function guidBytes(clsid: string): Uint8Array | undefined {
  const hex = clsid.replace(/[{}-]/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) return undefined;
  const b = Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
  const order = [3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15];
  return Uint8Array.from(order.map((i) => b[i] as number));
}

/** Os campos do `LabelDataBlock` na ordem do `LabelPropMask` (bit → tamanho em bytes); o bit 5 (`fSize`) é extra. */
const LABEL_DATA_FIELDS: readonly (readonly [bit: number, size: 1 | 2 | 4])[] = [
  [0, 4], // ForeColor
  [1, 4], // BackColor
  [2, 4], // VariousPropertyBits
  [3, 4], // Caption (tamanho + compressão)
  [4, 4], // PicturePosition
  [6, 1], // MousePointer
  [7, 4], // BorderColor
  [8, 2], // BorderStyle
  [9, 2], // SpecialEffect
  [10, 2], // Picture
  [11, 2], // Accelerator
  [12, 2], // MouseIcon
];
const CAPTION_BIT = 3;

/**
 * Legenda de um stream `LabelControl` ([MS-OFORMS] §2.2.4). `''` = rótulo sem legenda (o bit `fCaption` desligado);
 * `undefined` = não é um `LabelControl` legível.
 */
export function labelControlCaption(stream: Uint8Array): string | undefined {
  if (stream.length < 8 || stream[0] !== 0x00 || stream[1] !== 0x02) return undefined;
  const dv = new DataView(stream.buffer, stream.byteOffset, stream.byteLength);
  const end = 4 + dv.getUint16(2, true);
  if (end > stream.length || end < 8) return undefined;
  const mask = dv.getUint32(4, true);
  let pos = 8;
  const align = (n: number): void => {
    pos = Math.ceil(pos / n) * n;
  };
  let captionField: number | undefined;
  for (const [bit, size] of LABEL_DATA_FIELDS) {
    if (!(mask & (1 << bit))) continue;
    align(size);
    if (pos + size > end) return undefined;
    if (bit === CAPTION_BIT) captionField = dv.getUint32(pos, true);
    pos += size;
  }
  if (captionField === undefined) return '';
  align(4); // ExtraDataBlock: a legenda vem primeiro
  const count = captionField & 0x7fffffff;
  const compressed = (captionField & 0x80000000) !== 0;
  if (count > CAPTION_MAX_BYTES || pos + count > end || (!compressed && count % 2 !== 0)) return undefined;
  const bytes = stream.subarray(pos, pos + count);
  return compressed ? String.fromCharCode(...bytes) : new TextDecoder('utf-16le').decode(bytes);
}

/** O stream do controle dentro do `.bin` (pela persistência); `undefined` = formato que não sabemos abrir. */
export function formsControlStream(bin: Uint8Array, persistence: string, clsid: string): Uint8Array | undefined {
  if (persistence === 'persistStorage') {
    if (typeof (CFB as { parse?: unknown } | undefined)?.parse !== 'function') return undefined;
    try {
      const cfb = CFB.parse(bin);
      const i = cfb.FullPaths.findIndex((p) => /^[^/]*\/contents$/i.test(p));
      const content = i >= 0 ? cfb.FileIndex[i]?.content : undefined;
      return content ? Uint8Array.from(content as ArrayLike<number>) : undefined;
    } catch {
      return undefined;
    }
  }
  if (persistence === 'persistStreamInit' || persistence === 'persistStream') {
    const guid = guidBytes(clsid);
    const prefixed = !!guid && bin.length >= 16 && guid.every((b, i) => bin[i] === b);
    return prefixed ? bin.subarray(16) : bin;
  }
  return undefined;
}

/**
 * Legenda do rótulo ActiveX cuja parte `ocxPart` (`ppt/activeX/activeXN.xml`, raiz `ocx`) já foi lida; `undefined` =
 * não deu para ler (quem chama avisa). `clsid` sem chaves, em maiúsculas.
 */
export async function readLabelCaption(
  pkg: Pick<OoxmlPackage, 'has' | 'read' | 'rels'>,
  ocxPart: string,
  ocx: XElement,
  clsid: string,
): Promise<string | undefined> {
  const persistence = attr(ocx, 'persistence', NS.ax) ?? attr(ocx, 'persistence') ?? '';
  if (persistence === 'persistPropertyBag') {
    const caption = children(ocx, NS.ax, 'ocxPr').find(
      (p) => (attr(p, 'name', NS.ax) ?? attr(p, 'name') ?? '').toLowerCase() === 'caption',
    );
    return caption ? (attr(caption, 'value', NS.ax) ?? attr(caption, 'value') ?? '') : '';
  }
  const rid = attr(ocx, 'id', NS.r);
  if (!rid) return undefined;
  const rel = (await pkg.rels(ocxPart)).get(rid);
  if (!rel || rel.external || !pkg.has(rel.target)) return undefined;
  const stream = formsControlStream(await pkg.read(rel.target), persistence, clsid);
  return stream ? labelControlCaption(stream) : undefined;
}

/** A legenda como `TemplateString` (FORMATO: `{{`/`}}` são as chaves literais). */
export function literalTemplate(text: string): string {
  return text.replace(/[{}]/g, (c) => c + c);
}
