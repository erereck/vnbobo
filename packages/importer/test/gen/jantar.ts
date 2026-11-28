/**
 * W19 (correção final do grupo pipeline): fixtures SINTÉTICAS de controles ActiveX e de um .pptm no ESTILO do JANTAR
 * (nada do jogo: nomes de shape genéricos do PowerPoint, código VBA e legendas inventados — CLAUDE.md #3). Usadas pelo
 * `w19-finalfix.test.ts` e pelo roteiro de ponta a ponta no Edge (site publicado pela CLI).
 *
 * Dono: grupo pipeline (W19).
 */
import CFB from 'cfb';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { generatePptx } from './pptx.ts';
import { fakeVbaBin, type FakeModule } from './vba.ts';

/** CLSID do `Label` do MS Forms 2.0. */
export const LABEL_CLSID = '978C9E23-D4B0-11CE-BF2D-00AA003F40D0';
const AX = 'http://schemas.microsoft.com/office/2006/activeX';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

const u16 = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff];
const u32 = (n: number): number[] => [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];

/**
 * Um `LabelControl` ([MS-OFORMS] §2.2.4) com a legenda dada (`null` = sem o bit `fCaption`). `compressed` (padrão)
 * = 1 byte por caractere; senão UTF-16LE. `borders` acrescenta MousePointer (1 byte) + BorderColor (4, alinhado) +
 * BorderStyle (2) — a conta do alinhamento dos campos.
 */
export function labelControl(caption: string | null, o: { compressed?: boolean; borders?: boolean } = {}): Uint8Array {
  const compressed = o.compressed ?? true;
  let mask = (1 << 0) | (1 << 1) | (1 << 5); // ForeColor, BackColor, Size
  if (caption !== null) mask |= 1 << 3;
  if (o.borders) mask |= (1 << 6) | (1 << 7) | (1 << 8);
  const data: number[] = [];
  const align = (n: number): void => {
    while ((8 + data.length) % n) data.push(0);
  };
  data.push(...u32(0x80000012), ...u32(0x8000000f)); // ForeColor, BackColor
  const text =
    caption === null
      ? []
      : compressed
        ? [...caption].map((c) => c.charCodeAt(0))
        : [...caption].flatMap((c) => u16(c.charCodeAt(0)));
  if (caption !== null) data.push(...u32(text.length | (compressed ? 0x80000000 : 0)));
  if (o.borders) {
    data.push(3); // MousePointer
    align(4);
    data.push(...u32(0x80000006)); // BorderColor
    align(2);
    data.push(...u16(1)); // BorderStyle
  }
  align(4);
  data.push(...text);
  align(4);
  data.push(...u32(2000), ...u32(500)); // Size (HIMETRIC)
  const body = [...u32(mask), ...data];
  return Uint8Array.from([0x00, 0x02, ...u16(body.length), ...body]);
}

/** `persistStorage`: CFB com o stream `contents` (como o PowerPoint grava o rótulo). */
export function labelStorage(contents: Uint8Array): Uint8Array {
  const cfb = CFB.utils.cfb_new();
  CFB.utils.cfb_add(cfb, '/contents', contents);
  return new Uint8Array(CFB.write(cfb, { type: 'buffer' }) as Uint8Array);
}

/** `ppt/activeX/activeXN.xml`; com `inner` (as `ax:ocxPr` do `persistPropertyBag`) não cita o `.bin`. */
export const ocxXml = (persistence: string, inner = '', clsid = LABEL_CLSID): string =>
  `<ax:ocx xmlns:ax="${AX}" xmlns:r="${R}" ax:classid="{${clsid}}" ax:persistence="${persistence}"${inner ? '' : ' r:id="rId1"'}>${inner}</ax:ocx>`;

/** As relações da parte do controle: `rId1` → o `.bin`. */
export const activeXBinRels = (target: string): string =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/activeXControlBinary" Target="${target}"/></Relationships>`;

/** O hack de save do Slide215 (a marca do JANTAR no perfil `generic`), com código inventado. */
export const SLIDE215: FakeModule = {
  name: 'Slide215',
  procedural: false,
  code: 'Sub Save()\r\nEnd Sub\r\nSub Continuar()\r\nEnd Sub\r\nSub NovoJogo()\r\nEnd Sub\r\nSub Label1_Click()\r\nEnd Sub\r\n',
};

const EMU = 12700;
const box = (x: number, y: number, w: number, h: number): string =>
  `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;
const shape = (id: number, name: string, click: string, x: number): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${click}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${box(x, 200, 40, 40)}<a:prstGeom prst="triangle"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="2563EB"/></a:solidFill></p:spPr></p:sp>`;
const macro = (name: string): string => `<a:hlinkClick r:id="" action="ppaction://macro?name=${name}"/>`;

/**
 * Um .pptm no ESTILO do JANTAR (4 slides): no 1º o menu (Salvar/Continuar/Novo jogo pelas macros do Slide215) e o
 * rótulo ActiveX `Label1` (legenda `caption`, persistência CFB); no 2º e no 3º a seta de fala ("Triângulo isósceles
 * 9" com Próximo slide); modo quiosque, como o JANTAR (sem a regra, só o triângulo avança). `vba: false` = o mesmo
 * arquivo sem o VBA (outro jogo, sem a marca do JANTAR).
 */
export function jantarLikePptm(o: { vba?: boolean; caption?: string } = {}): Uint8Array {
  const gen = generatePptx({ slides: 4, sections: 0, seed: 9, audioEvery: 0, macroEvery: 0, urlEvery: 0 });
  const files: Record<string, Uint8Array> = unzipSync(gen.bytes);
  const edit = (part: string, f: (s: string) => string): void => {
    files[part] = strToU8(f(strFromU8(files[part] as Uint8Array)));
  };
  const menu =
    shape(40, 'Lixeira', macro('Slide215.Save'), 40) +
    shape(41, 'Continuar', macro('Slide215.Continuar'), 120) +
    shape(42, 'Novo jogo', macro('Slide215.NovoJogo'), 200);
  const label = `<p:controls><p:control name="Label1" r:id="rIdC" imgW="100" imgH="20"><p:pic><p:nvPicPr><p:cNvPr id="43" name="Label1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId4"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box(300, 20, 100, 20)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:control></p:controls>`;
  edit('ppt/slides/slide1.xml', (s) => s.replace('</p:spTree></p:cSld>', `${menu}</p:spTree>${label}</p:cSld>`));
  edit('ppt/slides/_rels/slide1.xml.rels', (s) =>
    s.replace(
      '</Relationships>',
      '<Relationship Id="rIdC" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/control" Target="../activeX/activeX1.xml"/></Relationships>',
    ),
  );
  edit('ppt/presProps.xml', (s) => s.replace('<p:sldAll/>', '<p:kiosk/><p:sldAll/>'));
  files['ppt/activeX/activeX1.xml'] = strToU8(ocxXml('persistStorage'));
  files['ppt/activeX/_rels/activeX1.xml.rels'] = strToU8(activeXBinRels('activeX1.bin'));
  files['ppt/activeX/activeX1.bin'] = labelStorage(labelControl(o.caption ?? '761'));
  for (const i of [2, 3])
    edit(`ppt/slides/slide${i}.xml`, (s) =>
      s.replace(
        '</p:spTree>',
        `${shape(50, 'Triângulo isósceles 9', '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/>', 700)}</p:spTree>`,
      ),
    );
  if (o.vba ?? true) files['ppt/vbaProject.bin'] = fakeVbaBin([SLIDE215]);
  return zipSync(files);
}
