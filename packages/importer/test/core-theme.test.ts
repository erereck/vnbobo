/**
 * IMPORTER-CORE (T02): tema, cores DrawingML e registro de assets (cabeçalhos de imagem).
 * XML e bytes SINTÉTICOS (nada dos jogos).
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  NS,
  applyColorMapOverride,
  createAssetRegistry,
  parseXml,
  presetColorHex,
  probeImageHeader,
  readTheme,
  resolveColor,
  resolveThemeFont,
} from '../src/index.ts';
import { memoryWarnings } from './support/context.ts';

const A = `xmlns:a="${NS.a}"`;
const P = `xmlns:p="${NS.p}"`;

const THEME = `<a:theme ${A} name="T"><a:themeElements>
  <a:clrScheme name="S">
    <a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1>
    <a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2>
    <a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2>
    <a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>
    <a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>
    <a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink>
  </a:clrScheme>
  <a:fontScheme name="F">
    <a:majorFont><a:latin typeface="Calibri Light"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
    <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface="MS Gothic"/><a:cs typeface=""/></a:minorFont>
  </a:fontScheme>
  <a:fmtScheme name="M">
    <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:solidFill><a:noFill/></a:fillStyleLst>
    <a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"/></a:lnStyleLst>
    <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000"><a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst>
    <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="50000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst>
  </a:fmtScheme>
</a:themeElements></a:theme>`;
const MASTER = `<p:sldMaster ${P} ${A}><p:cSld><p:spTree/></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:sldMaster>`;

const theme = readTheme(parseXml(THEME), parseXml(MASTER));
/** Resolve um elemento de cor escrito sem declaração de namespace (`<a:srgbClr val="…"/>`). */
const color = (xml: string, ph?: string): string | null =>
  resolveColor(parseXml(xml.replace(/^<a:(\w+)/, `<a:$1 ${A}`)), theme, ph);

describe('readTheme', () => {
  it('cores (srgbClr e sysClr lastClr), mapa do mestre, fontes e listas de estilos', () => {
    expect(theme.colors).toMatchObject({ dk1: '000000', lt1: 'FFFFFF', accent1: '4472C4', folHlink: '954F72' });
    expect(theme.colorMap).toMatchObject({ bg1: 'lt1', tx1: 'dk1' });
    expect(theme.fonts.major.latin).toBe('Calibri Light');
    expect(theme.fonts.minor).toMatchObject({ latin: 'Calibri', ea: 'MS Gothic' });
    expect(theme.fillStyles).toHaveLength(3);
    expect(theme.lineStyles).toHaveLength(3);
    expect(theme.effectStyles).toHaveLength(3);
    expect(theme.bgFillStyles).toHaveLength(2);
  });

  it('p:clrMapOvr com overrideClrMapping troca o mapa; masterClrMapping mantém', () => {
    const ovr = parseXml(
      `<p:clrMapOvr ${P} ${A}><a:overrideClrMapping bg1="dk1" tx1="lt1" bg2="dk2" tx2="lt2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/></p:clrMapOvr>`,
    );
    const t2 = applyColorMapOverride(theme, ovr);
    expect(resolveColor(parseXml(`<a:schemeClr ${A} val="tx1"/>`), t2)).toBe('#FFFFFF');
    const keep = parseXml(`<p:clrMapOvr ${P} ${A}><a:masterClrMapping/></p:clrMapOvr>`);
    expect(applyColorMapOverride(theme, keep)).toBe(theme);
  });

  it('resolveThemeFont: +mj-lt/+mn-lt/+mn-ea; nome literal passa direto', () => {
    expect(resolveThemeFont('+mj-lt', theme)).toBe('Calibri Light');
    expect(resolveThemeFont('+mn-lt', theme)).toBe('Calibri');
    expect(resolveThemeFont('+mn-ea', theme)).toBe('MS Gothic');
    expect(resolveThemeFont('+mj-ea', theme)).toBe('Calibri Light'); // ea vazio → latin
    expect(resolveThemeFont('Comic Sans MS', theme)).toBe('Comic Sans MS');
  });
});

describe('resolveColor', () => {
  it('srgbClr, schemeClr via mapa (tx1→dk1, bg1→lt1), prstClr (dkBlue = darkBlue), sysClr', () => {
    expect(color('<a:srgbClr val="ff8000"/>')).toBe('#FF8000');
    expect(color('<a:schemeClr val="tx1"/>')).toBe('#000000');
    expect(color('<a:schemeClr val="bg1"/>')).toBe('#FFFFFF');
    expect(color('<a:schemeClr val="accent2"/>')).toBe('#ED7D31');
    expect(color('<a:prstClr val="dkBlue"/>')).toBe('#00008B');
    expect(presetColorHex('ltGray')).toBe('D3D3D3');
    expect(presetColorHex('medPurple')).toBe('9370DB');
    expect(color('<a:sysClr val="window" lastClr="F0F0F0"/>')).toBe('#F0F0F0');
  });

  it('alpha / alphaMod / alphaOff → #RRGGBBAA (alpha 0 = botão invisível)', () => {
    expect(color('<a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr>')).toBe('#FFFFFF00');
    expect(color('<a:srgbClr val="000000"><a:alpha val="50000"/></a:srgbClr>')).toBe('#00000080');
    expect(color('<a:srgbClr val="000000"><a:alpha val="50000"/><a:alphaMod val="50000"/></a:srgbClr>')).toBe(
      '#00000040',
    );
    expect(color('<a:srgbClr val="000000"><a:alpha val="20000"/><a:alphaOff val="30000"/></a:srgbClr>')).toBe(
      '#00000080',
    );
  });

  it('lumMod/lumOff em HSL (o "mais claro 40%" do PowerPoint)', () => {
    // accent1 #4472C4, lumMod 60% + lumOff 40% = #8FAADC (valor do PowerPoint)
    expect(color('<a:schemeClr val="accent1"><a:lumMod val="60000"/><a:lumOff val="40000"/></a:schemeClr>')).toBe(
      '#8FAADC',
    );
    // "mais escuro 25%": lumMod 75% = #2F5597
    expect(color('<a:schemeClr val="accent1"><a:lumMod val="75000"/></a:schemeClr>')).toBe('#2F5597');
  });

  it('shade/tint em RGB linear; ordem dos modificadores importa', () => {
    expect(color('<a:srgbClr val="FFFFFF"><a:shade val="50000"/></a:srgbClr>')).toBe('#BCBCBC');
    expect(color('<a:srgbClr val="000000"><a:tint val="50000"/></a:srgbClr>')).toBe('#BCBCBC');
    const a = color('<a:srgbClr val="4472C4"><a:shade val="50000"/><a:lumMod val="50000"/></a:srgbClr>');
    const b = color('<a:srgbClr val="4472C4"><a:lumMod val="50000"/><a:shade val="50000"/></a:srgbClr>');
    expect(a).not.toBe(b);
  });

  it('satMod, hueOff, gray, inv, comp', () => {
    expect(color('<a:srgbClr val="FF0000"><a:hueOff val="7200000"/></a:srgbClr>')).toBe('#00FF00'); // +120°
    expect(color('<a:srgbClr val="FF0000"><a:comp/></a:srgbClr>')).toBe('#00FFFF');
    expect(color('<a:srgbClr val="FF0000"><a:inv/></a:srgbClr>')).toBe('#00FFFF');
    expect(color('<a:srgbClr val="FF0000"><a:satMod val="0"/></a:srgbClr>')).toBe('#808080');
    expect(color('<a:srgbClr val="FFFFFF"><a:gray/></a:srgbClr>')).toBe('#FFFFFF');
  });

  it('satMod/satOff sem limitar a saturação (corte só nos canais RGB; medido nos duotons — Pedido 10 do T06)', () => {
    // duotom `light` do ep2/ep1: accent2 tint 45 % satMod 400 % — o PowerPoint desenha #FFAB7C (não #FFCEBE)
    expect(color('<a:schemeClr val="accent2"><a:tint val="45000"/><a:satMod val="400000"/></a:schemeClr>')).toBe(
      '#FFAB7C',
    );
    // duotom `dark` com a cor que já tinha S = 1: accent4 shade 45 % satMod 135 % = #D29500 (ajuste por pixel exato)
    expect(color('<a:schemeClr val="accent4"><a:shade val="45000"/><a:satMod val="135000"/></a:schemeClr>')).toBe(
      '#D29500',
    );
    // S·v ≤ 1 não muda nada (roxo do ep1 s625)
    expect(color('<a:srgbClr val="7030A0"><a:tint val="45000"/><a:satMod val="400000"/></a:srgbClr>')).toBe('#CAA6FB');
    // saturação negativa continua 0 (cinza)
    expect(color('<a:srgbClr val="FF0000"><a:satOff val="-200000"/></a:srgbClr>')).toBe('#808080');
  });

  it('scrgbClr (linear → sRGB) e hslClr', () => {
    // 0,21405 linear ≈ 0,5 sRGB (sRGB 0,5 = 0,2140411 linear)
    expect(color('<a:scrgbClr r="100000" g="0" b="21405"/>')).toBe('#FF0080');
    expect(color('<a:hslClr hue="14400000" sat="100000" lum="50000"/>')).toBe('#0000FF');
  });

  it('phClr (estilos do tema) e contêiner de cor (solidFill/fontRef)', () => {
    expect(color('<a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr>', '#000000')).toBe('#BCBCBC');
    expect(resolveColor(parseXml(`<a:solidFill ${A}><a:schemeClr val="accent6"/></a:solidFill>`), theme)).toBe(
      '#70AD47',
    );
    expect(resolveColor(parseXml(`<a:solidFill ${A}/>`), theme)).toBeNull();
    expect(resolveColor(undefined, theme)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Registro de assets e cabeçalhos
// ---------------------------------------------------------------------------

function chunk(type: string, data: number[]): number[] {
  const len = data.length;
  return [
    (len >>> 24) & 255,
    (len >>> 16) & 255,
    (len >>> 8) & 255,
    len & 255,
    ...[...type].map((c) => c.charCodeAt(0)),
    ...data,
    0,
    0,
    0,
    0,
  ];
}
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** PNG mínimo (sem IDAT): só o que o cabeçalho precisa. `ppm` = pixels por metro (pHYs). */
function syntheticPng(w: number, h: number, opts: { ppm?: number; colorType?: number } = {}): Uint8Array {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const ihdr = chunk('IHDR', [...u32(w), ...u32(h), 8, opts.colorType ?? 6, 0, 0, 0]);
  const phys = opts.ppm ? chunk('pHYs', [...u32(opts.ppm), ...u32(opts.ppm), 1]) : [];
  return new Uint8Array([...sig, ...ihdr, ...phys, ...chunk('IEND', [])]);
}

function syntheticBmp(w: number, h: number): Uint8Array {
  const b = new Uint8Array(54);
  const dv = new DataView(b.buffer);
  b[0] = 0x42;
  b[1] = 0x4d;
  dv.setUint32(2, 54, true);
  dv.setUint32(10, 54, true);
  dv.setUint32(14, 40, true);
  dv.setInt32(18, w, true);
  dv.setInt32(22, -h, true);
  dv.setUint16(26, 1, true);
  dv.setUint16(28, 24, true);
  dv.setInt32(38, 2835, true);
  dv.setInt32(42, 2835, true);
  return b;
}

function syntheticJpeg(w: number, h: number, dpi: number): Uint8Array {
  const app0 = [
    0xff,
    0xe0,
    0,
    16,
    ...'JFIF'.split('').map((c) => c.charCodeAt(0)),
    0,
    1,
    1,
    1,
    dpi >> 8,
    dpi & 255,
    dpi >> 8,
    dpi & 255,
    0,
    0,
  ];
  const sof = [0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 0x11, 0];
  return new Uint8Array([0xff, 0xd8, ...app0, ...sof, 0xff, 0xd9]);
}

describe('createAssetRegistry / probeImageHeader', () => {
  it('ID = 16 hex do SHA-256; dedupe entre capítulos (origens acumuladas)', () => {
    const w = memoryWarnings();
    const reg = createAssetRegistry(w);
    const png = syntheticPng(4, 2);
    const id = reg.add(png, { file: 'a.pptx', part: 'ppt/media/image1.png' }, 'image1.png');
    expect(id).toBe(createHash('sha256').update(png).digest('hex').slice(0, 16));
    expect(reg.add(png, { file: 'b.pptx', part: 'ppt/media/image9.png' }, 'image9.png')).toBe(id);
    expect(reg.add(png, { file: 'a.pptx', part: 'ppt/media/image1.png' }, 'image1.png')).toBe(id);
    const e = reg.get(id);
    expect(e).toMatchObject({ kind: 'image', mime: 'image/png', file: `assets/${id}.png`, w: 4, h: 2, hasAlpha: true });
    expect(e?.origin).toHaveLength(2);
    expect(reg.bytesOf(id)).toBe(png);
    reg.noteDisplay(id, 100, 50);
    reg.noteDisplay(id, 80, 90);
    expect(e?.displayMax).toEqual({ w: 100, h: 90 });
  });

  it('BMP disfarçado de .png: formato real pelos bytes + aviso image.disguisedFormat', () => {
    const w = memoryWarnings();
    const reg = createAssetRegistry(w);
    const id = reg.add(syntheticBmp(1920, 1080), { file: 'ep2.pptm', part: 'ppt/media/image44.png' }, 'image44.png');
    expect(reg.get(id)).toMatchObject({ mime: 'image/bmp', file: `assets/${id}.bmp`, w: 1920, h: 1080 });
    expect(reg.get(id)?.dpi?.x).toBeCloseTo(72, 0);
    expect(w.list.map((x) => x.code)).toEqual(['image.disguisedFormat']);
  });

  it('DPI: pHYs do PNG, JFIF do JPEG; sem metadado = ausente', () => {
    expect(probeImageHeader(syntheticPng(10, 10, { ppm: 2835 }))?.dpi?.x).toBeCloseTo(72, 1);
    expect(probeImageHeader(syntheticPng(10, 10, { ppm: 3780 }))?.dpi?.y).toBeCloseTo(96, 1);
    expect(probeImageHeader(syntheticPng(10, 10))?.dpi).toBeUndefined();
    expect(probeImageHeader(syntheticPng(10, 10, { colorType: 2 }))?.hasAlpha).toBe(false);
    const jpg = probeImageHeader(syntheticJpeg(640, 480, 300));
    expect(jpg).toMatchObject({ w: 640, h: 480, dpi: { x: 300, y: 300 }, hasAlpha: false });
  });

  it('GIF animado (2 quadros) e mídia sem cabeçalho de imagem; keepBytes=false não guarda bytes', () => {
    const gif = new Uint8Array([
      ...'GIF89a'.split('').map((c) => c.charCodeAt(0)),
      2,
      0,
      2,
      0,
      0,
      0,
      0,
      0x2c,
      0,
      0,
      0,
      0,
      2,
      0,
      2,
      0,
      0,
      2,
      1,
      0,
      0,
      0x2c,
      0,
      0,
      0,
      0,
      2,
      0,
      2,
      0,
      0,
      2,
      1,
      0,
      0,
      0x3b,
    ]);
    expect(probeImageHeader(gif)).toMatchObject({ w: 2, h: 2, animated: true });
    const reg = createAssetRegistry(memoryWarnings(), { keepBytes: false });
    const id = reg.add(
      new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0]),
      { file: 'x.pptm', part: 'ppt/media/media1.mp3' },
      'media1.mp3',
    );
    expect(reg.get(id)).toMatchObject({ kind: 'audio', mime: 'audio/mpeg', file: `assets/${id}.mp3` });
    expect(() => reg.bytesOf(id)).toThrow();
  });
});
