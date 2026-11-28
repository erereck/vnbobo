/**
 * IMPORTER-CORE (T02): árvore de shapes, pintura, imagens, mídia, controles e fundo.
 * XML SINTÉTICO via `test/support/context.ts` (nada dos jogos).
 */
import {
  objectId,
  validateSlide,
  type ImageObject,
  type MediaObject,
  type SceneObject,
  type ShapeObject,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  NS,
  child,
  convertBackground,
  convertControls,
  convertFill,
  convertShapeTree,
  createImportContext,
  hasLocalPath,
  loadBuiltinProfile,
  parseXml,
  preloadSlideMedia,
  readTheme,
  warnMasterShapes,
  type SlideContext,
} from '../src/index.ts';
import { XMLNS, fakeSlideContext, slideXml, type FakeSlideOptions } from './support/context.ts';

const A = `xmlns:a="${NS.a}"`;
const THEME = `<a:theme ${A} name="T"><a:themeElements>
  <a:clrScheme name="S"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
    <a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1>
    <a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>
    <a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>
  <a:fontScheme name="F"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme>
  <a:fmtScheme name="M">
    <a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
    <a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/><a:miter lim="800000"/></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
    <a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst><a:outerShdw blurRad="57150" dist="19050" dir="5400000" algn="ctr" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="63000"/></a:srgbClr></a:outerShdw></a:effectLst></a:effectStyle></a:effectStyleLst>
    <a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"><a:shade val="50000"/></a:schemeClr></a:solidFill></a:bgFillStyleLst>
  </a:fmtScheme></a:themeElements></a:theme>`;
const theme = readTheme(parseXml(THEME), parseXml(`<p:sldMaster xmlns:p="${NS.p}"/>`));

// --- bytes sintéticos --------------------------------------------------------------------
const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
function chunk(type: string, data: number[]): number[] {
  return [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
}
function png(w: number, h: number, ppm?: number, tag = 0): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...chunk('IHDR', [...u32(w), ...u32(h), 8, 6, 0, 0, 0]),
    ...(ppm ? chunk('pHYs', [...u32(ppm), ...u32(ppm), 1]) : []),
    ...chunk('tEXt', [tag]),
    ...chunk('IEND', []),
  ]);
}
const image = { id: 'rId2', type: 'image', target: 'ppt/media/image1.png' };

/** Contexto com o registro de assets REAL (lê dimensões/DPI dos cabeçalhos — o de apoio não lê). */
function realCtx(): ReturnType<typeof createImportContext> {
  return createImportContext({
    projectId: 'teste',
    title: 'Teste',
    sources: [],
    outDir: '',
    profile: loadBuiltinProfile('generic'),
    write: false,
  });
}

const MP3 = new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, 1, 2, 3]);

// --- XML ---------------------------------------------------------------------------------
const xfrm = (x: number, y: number, w: number, h: number, attrs = ''): string =>
  `<a:xfrm${attrs}><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const sp = (id: number, name: string, spPr: string, extra = '', nvAttrs = ''): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"${nvAttrs}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${spPr}</p:spPr>${extra}</p:sp>`;
const rect = '<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>';
const EMU = 12700; // 1 pt

interface Converted {
  sctx: SlideContext;
  objects: SceneObject[];
  codes: string[];
}

async function convert(inner: string, o: Partial<FakeSlideOptions> = {}): Promise<Converted> {
  const sctx = await fakeSlideContext({ xml: slideXml(inner), theme, ctx: realCtx(), ...o });
  await preloadSlideMedia(sctx);
  const tree = child(child(sctx.xml, NS.p, 'cSld'), NS.p, 'spTree');
  const objects = convertShapeTree(tree as NonNullable<typeof tree>, { slide: sctx, ancestors: [] });
  return { sctx, objects, codes: sctx.file.ctx.warnings.list.map((w) => w.code) };
}

describe('convertShapeTree — transformações', () => {
  it('grupo escalado (chExt ≠ ext) e girado: filho no referencial do grupo, com x negativo', async () => {
    const { objects } = await convert(
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="7" name="Next"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
        <p:grpSpPr><a:xfrm rot="5400000"><a:off x="${100 * EMU}" y="${50 * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/>
          <a:chOff x="${50 * EMU}" y="${50 * EMU}"/><a:chExt cx="${100 * EMU}" cy="${100 * EMU}"/></a:xfrm></p:grpSpPr>
        ${sp(8, 'Seta', `${xfrm(40 * EMU, 60 * EMU, 20 * EMU, 10 * EMU, ' rot="5400000" flipH="1"')}<a:prstGeom prst="notchedRightArrow"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>`)}
      </p:grpSp>`,
    );
    const g = objects[0];
    expect(g).toMatchObject({ id: 'teste.s256/7', kind: 'group', x: 100, y: 50, w: 200, h: 100, rot: 90 });
    const c = g?.kind === 'group' ? g.children[0] : undefined;
    // sx = 2, sy = 1: x = (40 − 50)·2 = −20; y = (60 − 50)·1 = 10; w = 20·2; h = 10·1
    expect(c).toMatchObject({ id: 'teste.s256/8', x: -20, y: 10, w: 40, h: 10, rot: 90, flipH: true });
    expect((c as ShapeObject).geometry).toEqual({ preset: 'notchedRightArrow' });
    expect(c?.origin).toMatchObject({ shapeId: 8, name: 'Seta', element: 'sp' });
  });

  it('grupo ANINHADO em grupo escalado: a escala compõe (filhos preenchem a caixa 0..w × 0..h de cada grupo)', async () => {
    const grp = (id: number, off: number[], ext: number[], chExt: number[], inner: string): string =>
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="G${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
        <p:grpSpPr><a:xfrm><a:off x="${off[0]! * EMU}" y="${off[1]! * EMU}"/><a:ext cx="${ext[0]! * EMU}" cy="${ext[1]! * EMU}"/>
          <a:chOff x="0" y="0"/><a:chExt cx="${chExt[0]! * EMU}" cy="${chExt[1]! * EMU}"/></a:xfrm></p:grpSpPr>${inner}</p:grpSp>`;
    const picAt = (id: number, x: number, y: number, w: number, h: number): string =>
      `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="P${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x * EMU, y * EMU, w * EMU, h * EMU)}${rect}</p:spPr></p:pic>`;
    // Externo: ext 200×100, chExt 100×100 (sx 2, sy 1). Médio (no espaço do externo): off 10,10,
    // ext 50×50, chExt 100×100. Interno (no espaço do médio): ext 100×100, chExt 10×10.
    const { objects, sctx } = await convert(
      grp(
        2,
        [0, 0],
        [200, 100],
        [100, 100],
        grp(
          3,
          [10, 10],
          [50, 50],
          [100, 100],
          sp(4, 'A', `${xfrm(0, 0, 50 * EMU, 50 * EMU)}${rect}`) +
            picAt(5, 50, 50, 50, 50) +
            grp(6, [0, 0], [100, 100], [10, 10], sp(7, 'C', `${xfrm(0, 0, 10 * EMU, 10 * EMU)}${rect}`)),
        ),
      ),
      { rels: [image], parts: { 'ppt/media/image1.png': png(4, 4) } },
    );
    const kids = (o: SceneObject | undefined): SceneObject[] => (o?.kind === 'group' ? o.children : []);
    const outer = objects[0];
    expect(outer).toMatchObject({ x: 0, y: 0, w: 200, h: 100 });
    const mid = kids(outer)[0];
    // Caixa do médio no referencial do externo: (10·2, 10·1, 50·2, 50·1).
    expect(mid).toMatchObject({ id: 'teste.s256/3', x: 20, y: 10, w: 100, h: 50 });
    // Filhos do médio: sx = 50·2/100 = 1, sy = 50·1/100 = 0,5 (sem compor seriam 0,5 × 0,5).
    const [a, p, inner] = kids(mid);
    expect(a).toMatchObject({ x: 0, y: 0, w: 50, h: 25 });
    expect(p).toMatchObject({ kind: 'image', x: 50, y: 25, w: 50, h: 25 });
    expect(inner).toMatchObject({ x: 0, y: 0, w: 100, h: 50 });
    // 3º nível: sx = 100·1/10 = 10, sy = 100·0,5/10 = 5 → o filho preenche a caixa do interno.
    expect(kids(inner)[0]).toMatchObject({ x: 0, y: 0, w: 100, h: 50 });
    // União dos filhos = caixa do grupo, em todos os níveis.
    for (const g of [mid, inner]) {
      const cs = kids(g);
      expect([
        Math.min(...cs.map((c) => c.x)),
        Math.min(...cs.map((c) => c.y)),
        Math.max(...cs.map((c) => c.x + c.w)),
        Math.max(...cs.map((c) => c.y + c.h)),
      ]).toEqual([0, 0, g?.w, g?.h]);
    }
    // O tamanho exibido da imagem (pipeline) também leva a escala composta.
    expect(sctx.file.ctx.assets.get((p as ImageObject).image.asset)?.displayMax).toEqual({ w: 50, h: 25 });
  });

  it('mc:AlternateContent na árvore (também dentro de grupo): Choice entendido (p14) vence; Requires desconhecido → Fallback', async () => {
    const box = `${xfrm(0, 0, 10 * EMU, 10 * EMU)}${rect}`;
    const alt = (id: number, requires: string, choice: string, fallback: string, ns = ''): string =>
      `<mc:AlternateContent${ns}><mc:Choice Requires="${requires}">${sp(id, choice, box)}</mc:Choice><mc:Fallback>${sp(id, fallback, box)}</mc:Fallback></mc:AlternateContent>`;
    const { objects } = await convert(
      `${alt(10, 'p14', 'Novo', 'Antigo')}${alt(11, 'x9', 'Futuro', 'Reserva', ' xmlns:x9="urn:vnbobo:desconhecido"')}
       <p:grpSp><p:nvGrpSpPr><p:cNvPr id="12" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm(0, 0, 10 * EMU, 10 * EMU)}</p:grpSpPr>
         ${alt(13, 'p14', 'Filho', 'FilhoAntigo')}</p:grpSp>`,
    );
    expect(objects.map((o) => [o.id, o.name])).toEqual([
      ['teste.s256/10', 'Novo'],
      ['teste.s256/11', 'Reserva'],
      ['teste.s256/12', 'G'],
    ]);
    const g = objects[2];
    expect(g?.kind === 'group' ? g.children.map((c) => [c.id, c.name]) : []).toEqual([['teste.s256/13', 'Filho']]);
  });

  it('grupo SEM chOff/chExt: o espaço-filho é o do próprio grupo (chOff = off, chExt = ext)', async () => {
    const { objects } = await convert(
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="2" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
        <p:grpSpPr>${xfrm(100 * EMU, 100 * EMU, 50 * EMU, 50 * EMU)}</p:grpSpPr>
        ${sp(3, 'Filho', `${xfrm(110 * EMU, 120 * EMU, 10 * EMU, 10 * EMU)}${rect}`)}</p:grpSp>`,
    );
    const g = objects[0];
    expect(g).toMatchObject({ x: 100, y: 100, w: 50, h: 50 });
    // No slide continua em (110, 120): no referencial do grupo, (10, 20) — não (110, 120).
    expect(g?.kind === 'group' ? g.children[0] : undefined).toMatchObject({ x: 10, y: 20, w: 10, h: 10 });
  });

  it('botão invisível do autor = solid com alpha 0 (não noFill); oculto; ajustes do preset', async () => {
    const { objects } = await convert(
      sp(
        3,
        'Botao',
        `${xfrm(0, 0, 100 * EMU, 50 * EMU)}<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 25000"/></a:avLst></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:solidFill><a:ln><a:noFill/></a:ln>`,
        '',
        ' hidden="1"',
      ),
    );
    expect(objects[0]).toMatchObject({
      kind: 'shape',
      hidden: true,
      fill: { type: 'solid', color: '#FFFFFF00' },
      geometry: { preset: 'roundRect', adjust: { adj: 25000 } },
    });
    expect((objects[0] as ShapeObject).line).toBeUndefined();
  });

  it('cxnSp vira forma (linha do tema via lnRef); graphicFrame avisa e sai', async () => {
    const { objects, codes } = await convert(
      `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="4" name="Conector"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(0, 0, 50 * EMU, 0)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom></p:spPr>
        <p:style><a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="0"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="tx1"/></a:fontRef></p:style></p:cxnSp>
       <p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="9" name="Tabela"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>${xfrm(0, 0, EMU, EMU).replace('a:xfrm', 'p:xfrm').replace('/a:xfrm', '/p:xfrm')}<a:graphic/></p:graphicFrame>`,
    );
    expect(objects).toHaveLength(1);
    expect(objects[0]).toMatchObject({
      kind: 'shape',
      fill: { type: 'none' },
      geometry: { preset: 'line' },
      line: { width: 1, fill: { type: 'solid', color: '#4472C4' } },
      origin: { element: 'cxnSp' },
    });
    expect(codes).toContain('slide.graphicFrame');
  });

  it('texto alternativo com caminho local é removido (privacy.altText); comum e URL são mantidos', async () => {
    const alts = [
      'C:\\Users\\fulano\\Imagens\\x.png',
      'Um gato',
      'https://media.example.com/attachments/1/2/foto.png',
      'http://site.example/home/x.png',
    ];
    const { objects, codes } = await convert(
      alts.map((d, i) => sp(2 + i, `S${i}`, `${xfrm(0, 0, EMU, EMU)}${rect}`, '', ` descr="${d}"`)).join(''),
    );
    expect(objects.map((o) => o.alt)).toEqual([undefined, ...alts.slice(1)]);
    expect(codes.filter((c) => c === 'privacy.altText')).toHaveLength(1);
  });

  it('hasLocalPath: unidade, UNC, /Users|/home e file:// — mas não o "s:/" de https:// nem /home/ de URL', () => {
    for (const p of [
      'C:\\Users\\x\\a.png',
      'foto em d:/fotos/a.png',
      '(E:\\x)',
      '\\\\servidor\\pasta\\a.png',
      '/Users/fulano/a.png',
      'veja /home/fulano/a.png',
      'file:///C:/a.png',
    ])
      expect(hasLocalPath(p), p).toBe(true);
    for (const p of ['https://media.example.com/a.png', 'http://x.example/home/a', 'Um gato: fofo', 'Nota 10/10'])
      expect(hasLocalPath(p), p).toBe(false);
  });

  it('macro do hyperlink fica em origin.macro / origin.hoverMacro', async () => {
    const { objects } = await convert(
      `<p:sp><p:nvSpPr><p:cNvPr id="5" name="Next"><a:hlinkClick r:id="" action="ppaction://macro?name=Modulo1.PassarDlg"/><a:hlinkHover r:id="" action="ppaction://macro?name=Andar"/></p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, 0, EMU, EMU)}${rect}</p:spPr></p:sp>`,
    );
    expect(objects[0]?.origin).toMatchObject({ macro: 'Modulo1.PassarDlg', hoverMacro: 'Andar' });
  });
});

describe('convertShapeTree — pintura', () => {
  it('candidato a imagem pronta do texto (T03) → origin.rasterCandidate (não mais lost "raster:<motivo>")', async () => {
    const txBody = (font: string): string =>
      `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR"><a:latin typeface="${font}"/></a:rPr><a:t>09:30h</a:t></a:r></a:p></p:txBody>`;
    const { objects } = await convert(
      sp(2, 'Relogio', `${xfrm(0, 0, 100 * EMU, 40 * EMU)}${rect}`, txBody('Algerian')) +
        sp(3, 'Comum', `${xfrm(0, 0, 100 * EMU, 40 * EMU)}${rect}`, txBody('Arial')),
    );
    const [deco, plain] = objects as ShapeObject[];
    expect(deco?.origin?.rasterCandidate).toBe('decorativeFont');
    expect((deco?.origin?.lost ?? []).filter((l) => l.startsWith('raster:'))).toEqual([]);
    expect(plain?.origin?.rasterCandidate).toBeUndefined();
    const slide = {
      id: 'teste.s256',
      hidden: false,
      background: { type: 'none' as const },
      advance: { onClick: false },
    };
    expect(validateSlide({ ...slide, objects }).ok).toBe(true);
  });

  it('estilo p:style: fillRef/lnRef/effectRef do tema; a:ln do spPr vence o do tema', async () => {
    const style = `<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent2"/></a:fillRef><a:effectRef idx="3"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>`;
    const { objects } = await convert(
      sp(2, 'Tema', `${xfrm(0, 0, EMU, EMU)}${rect}`, style) +
        sp(
          3,
          'Proprio',
          `${xfrm(0, 0, EMU, EMU)}${rect}<a:ln w="76200"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:ln><a:effectLst/>`,
          style,
        ),
    );
    const [a, b] = objects as ShapeObject[];
    expect(a?.fill).toEqual({ type: 'solid', color: '#ED7D31' });
    expect(a?.line).toMatchObject({ width: 1, fill: { type: 'solid' } });
    expect(a?.effects?.outerShadow).toMatchObject({
      blur: 4.5,
      dist: 1.5,
      dir: 90,
      color: '#000000A1',
      align: 'ctr',
      rotateWithShape: false,
    });
    expect(b?.line).toMatchObject({ width: 6, fill: { type: 'solid', color: '#FFFFFF' } });
    expect(b?.effects).toBeUndefined(); // effectLst vazio explícito anula o effectRef
  });

  it('gradientes (linear com escala, radial com foco), padrão e contorno tracejado com pontas', async () => {
    const { objects, codes } = await convert(
      sp(
        2,
        'G',
        `${xfrm(0, 0, EMU, EMU)}${rect}<a:gradFill rotWithShape="0"><a:gsLst><a:gs pos="100000"><a:srgbClr val="000000"/></a:gs><a:gs pos="0"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:lin ang="5400000" scaled="1"/></a:gradFill>`,
      ) +
        sp(
          3,
          'R',
          `${xfrm(0, 0, EMU, EMU)}${rect}<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs></a:gsLst><a:path path="circle"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>`,
        ) +
        sp(
          4,
          'P',
          `${xfrm(0, 0, EMU, EMU)}${rect}<a:pattFill prst="dkDnDiag"><a:fgClr><a:srgbClr val="FF0000"/></a:fgClr><a:bgClr><a:srgbClr val="00FF00"/></a:bgClr></a:pattFill><a:ln w="12700" cap="rnd"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:prstDash val="dash"/><a:round/><a:tailEnd type="triangle" w="lg"/></a:ln>`,
        ),
    );
    const [g, r, p] = objects as ShapeObject[];
    expect(g?.fill).toEqual({
      type: 'gradient',
      kind: 'linear',
      angle: 90,
      scaled: true,
      rotateWithShape: false,
      stops: [
        { pos: 0, color: '#FFFFFF' },
        { pos: 1, color: '#000000' },
      ],
    });
    expect(r?.fill).toMatchObject({ type: 'gradient', kind: 'radial', focus: { l: 0.5, t: 0.5, r: 0.5, b: 0.5 } });
    expect(p?.fill).toEqual({ type: 'pattern', preset: 'dkDnDiag', fg: '#FF0000', bg: '#00FF00' });
    expect(p?.line).toMatchObject({
      width: 1,
      cap: 'round',
      dash: 'dash',
      join: 'round',
      tail: { type: 'triangle', w: 'lg' },
    });
    expect(codes).toContain('fill.pattern');
  });

  it('grpFill sólido é copiado; grpFill de gradiente avisa fill.groupGradient', async () => {
    const group = (id: number, fill: string): string =>
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id}" name="G${id}"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr>${xfrm(0, 0, EMU, EMU).replace('</a:xfrm>', `<a:chOff x="0" y="0"/><a:chExt cx="${EMU}" cy="${EMU}"/></a:xfrm>`)}${fill}</p:grpSpPr>
        ${sp(id + 1, 'filho', `${xfrm(0, 0, EMU, EMU)}${rect}<a:grpFill/>`)}</p:grpSp>`;
    const { objects, codes } = await convert(
      group(10, '<a:solidFill><a:srgbClr val="373763"/></a:solidFill>') +
        group(
          20,
          '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>',
        ),
    );
    const kids = objects.map((o) => (o.kind === 'group' ? (o.children[0] as ShapeObject) : undefined));
    expect(kids[0]?.fill).toEqual({ type: 'solid', color: '#373763' });
    expect(kids[1]?.fill).toMatchObject({ type: 'gradient' });
    expect(codes.filter((c) => c === 'fill.groupGradient')).toHaveLength(1);
  });

  it('scene3d (câmera) → effects.scene3d; sp3d (bisel) → origin.raw["a:sp3d"] + effect.3d; câmera frontal some', async () => {
    const { objects, codes } = await convert(
      sp(
        2,
        'Iso',
        `${xfrm(0, 0, EMU, EMU)}${rect}<a:scene3d><a:camera prst="isometricOffAxis2Right"/><a:lightRig rig="threePt" dir="t"/></a:scene3d>`,
      ) +
        sp(
          3,
          'Bisel',
          `${xfrm(0, 0, EMU, EMU)}${rect}<a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d><a:bevelT w="63500" h="25400"/></a:sp3d>`,
        ) +
        sp(
          4,
          'Persp',
          `${xfrm(0, 0, EMU, EMU)}${rect}<a:scene3d><a:camera prst="perspectiveFront" fov="2700000"><a:rot lat="1200000" lon="0" rev="0"/></a:camera><a:lightRig rig="threePt" dir="t"/></a:scene3d>`,
        ),
    );
    const [iso, bisel, persp] = objects;
    expect((iso as ShapeObject).effects?.scene3d).toEqual({ camera: 'isometricOffAxis2Right', lat: 0, lon: 0, rev: 0 });
    expect((bisel as ShapeObject).effects).toBeUndefined();
    expect(bisel?.origin?.raw?.['a:sp3d']).toBe('<a:sp3d><a:bevelT h="25400" w="63500"/></a:sp3d>');
    expect(bisel?.origin?.raw?.['a:scene3d']).toContain('orthographicFront');
    expect(bisel?.origin?.lost).toContain('sp3d');
    expect((persp as ShapeObject).effects?.scene3d).toEqual({
      camera: 'perspectiveFront',
      lat: 20,
      lon: 0,
      rev: 0,
      fov: 45,
    });
    expect(codes).toContain('effect.3d');
    expect(codes).toContain('effect.scene3d');
  });

  it('custGeom sem path w/h → tamanho da caixa em EMU (nunca 0); com w/h → o do XML', async () => {
    const path = (attrs: string): string =>
      `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="l" t="t" r="r" b="b"/><a:pathLst><a:path${attrs}><a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="100" y="50"/></a:lnTo><a:close/></a:path></a:pathLst></a:custGeom>`;
    const { objects } = await convert(
      sp(
        2,
        'Livre',
        `${xfrm(0, 0, 200 * EMU, 100 * EMU)}${path('')}<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>`,
      ) + sp(3, 'Livre2', `${xfrm(0, 0, 200 * EMU, 100 * EMU)}${path(' w="100" h="50"')}`),
    );
    const g0 = (objects[0] as ShapeObject).geometry;
    const g1 = (objects[1] as ShapeObject).geometry;
    expect('custom' in g0 && g0.custom.paths[0]).toMatchObject({ w: 200 * EMU, h: 100 * EMU });
    expect('custom' in g1 && g1.custom.paths[0]).toMatchObject({
      w: 100,
      h: 50,
      commands: [['M', 0, 0], ['L', 100, 50], ['Z']],
    });
  });
});

describe('convertShapeTree — imagens e mídia', () => {
  it('p:pic com preenchimento próprio (solidFill + shade) + contorno → ImageObject.fill e line; máscara elipse', async () => {
    const { objects, sctx } = await convert(
      `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Foto"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
        <p:spPr>${xfrm(0, 0, 100 * EMU, 100 * EMU)}<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FFFFFF"><a:shade val="50000"/></a:srgbClr></a:solidFill><a:ln w="25400"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></p:spPr></p:pic>`,
      { rels: [image], parts: { 'ppt/media/image1.png': png(4, 4) } },
    );
    const img = objects[0] as ImageObject;
    expect(img.kind).toBe('image');
    expect(img.fill).toEqual({ type: 'solid', color: '#BCBCBC' });
    expect(img.line).toMatchObject({ width: 2, fill: { type: 'solid', color: '#FF0000' } });
    expect(img.geometry).toEqual({ preset: 'ellipse' });
    expect(img.stretchInsets).toBeUndefined();
    expect(sctx.file.ctx.assets.get(img.image.asset)?.displayMax).toEqual({ w: 100, h: 100 });
  });

  it('fillRect → stretchInsets; srcRect negativo → crop negativo; alpha/colorOps; .wdp ignorado; svgBlip', async () => {
    const { objects, codes } = await convert(
      `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Foto"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"><a:alphaModFix amt="40000"/><a:duotone><a:prstClr val="black"/><a:srgbClr val="FF0000"/></a:duotone><a:clrChange><a:clrFrom><a:srgbClr val="FFFFFF"/></a:clrFrom><a:clrTo><a:srgbClr val="FFFFFF"><a:alpha val="0"/></a:srgbClr></a:clrTo></a:clrChange><a:grayscl/><a:biLevel thresh="25000"/><a:lum bright="20000" contrast="-10000"/><a:lum/><a:tint/>
          <a:extLst><a:ext uri="{BEBA8EAE-BF5A-486C-A8C5-ECC9F3942E4B}"><a14:imgProps><a14:imgLayer r:embed="rId9"/></a14:imgProps></a:ext><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="${NS.asvg}" r:embed="rId3"/></a:ext></a:extLst></a:blip>
          <a:srcRect l="-10000" t="5000"/><a:stretch><a:fillRect l="10000" r="-5000"/></a:stretch></p:blipFill>
        <p:spPr>${xfrm(0, 0, 100 * EMU, 100 * EMU)}${rect}</p:spPr></p:pic>`,
      {
        rels: [
          image,
          { id: 'rId3', type: 'image', target: 'ppt/media/image2.svg' },
          { id: 'rId9', type: 'hdphoto', target: 'ppt/media/hdphoto1.wdp' },
        ],
        parts: {
          'ppt/media/image1.png': png(4, 4),
          'ppt/media/image2.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
        },
      },
    );
    const img = objects[0] as ImageObject;
    expect(img.image.crop).toEqual({ l: -0.1, t: 0.05, r: 0, b: 0 });
    expect(img.stretchInsets).toEqual({ l: 0.1, t: 0, r: -0.05, b: 0 });
    expect(img.image.alpha).toBe(0.4);
    expect(img.image.colorOps).toEqual([
      { op: 'duotone', dark: '#000000', light: '#FF0000' },
      { op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' },
      { op: 'grayscale' },
      { op: 'biLevel', threshold: 0.25 },
      { op: 'lum', bright: 0.2, contrast: -0.1 },
    ]);
    expect(img.image.svg).toMatch(/^[0-9a-f]{16}$/);
    expect(img.geometry).toBeUndefined();
    expect(img.origin?.raw?.['a:tint']).toBe('<a:tint/>');
    expect(codes).toEqual(expect.arrayContaining(['image.wdpIgnored', 'image.colorOpUnsupported']));
  });

  it('ladrilho: w = px·72/dpi·sx (dpi do pHYs; 96 sem metadado), tx/ty em pt; AssetEntry.dpi; sx/sy em origin.raw', async () => {
    const tile = (rid: string): string =>
      `<a:blipFill rotWithShape="1"><a:blip r:embed="${rid}"/><a:tile tx="${EMU}" ty="${2 * EMU}" sx="50000" sy="200000" flip="xy" algn="ctr"/></a:blipFill>`;
    const { objects, sctx } = await convert(
      sp(2, 'Textura72', `${xfrm(0, 0, EMU, EMU)}${rect}${tile('rId2')}`) +
        sp(3, 'Textura96', `${xfrm(0, 0, EMU, EMU)}${rect}${tile('rId3')}`),
      {
        rels: [image, { id: 'rId3', type: 'image', target: 'ppt/media/image2.png' }],
        parts: { 'ppt/media/image1.png': png(100, 50, 2835), 'ppt/media/image2.png': png(96, 48, undefined, 1) },
      },
    );
    const [a, b] = objects as ShapeObject[];
    expect(a?.fill).toMatchObject({
      type: 'image',
      mode: 'tile',
      tile: { offsetX: 1, offsetY: 2, flip: 'xy', align: 'ctr' },
    });
    const ta = a?.fill.type === 'image' ? a.fill.tile : undefined;
    expect(ta?.w).toBeCloseTo(((100 * 72) / 72.009) * 0.5, 2);
    expect(ta?.h).toBeCloseTo(((50 * 72) / 72.009) * 2, 2);
    const tb = b?.fill.type === 'image' ? b.fill.tile : undefined;
    expect(tb).toMatchObject({ w: 36, h: 72 }); // 96 px a 96 dpi = 72 pt; × 0,5 e × 2
    const assetA = a?.fill.type === 'image' ? a.fill.image.asset : '';
    const assetB = b?.fill.type === 'image' ? b.fill.image.asset : '';
    expect(sctx.file.ctx.assets.get(assetA)?.dpi?.x).toBeCloseTo(72, 0);
    expect(sctx.file.ctx.assets.get(assetB)?.dpi).toBeUndefined();
    expect(a?.origin?.raw?.['a:tile']).toContain('sx="50000"');
  });

  it('convertFill (usado também pelo texto) resolve blipFill com ladrilho depois do preloadSlideMedia', async () => {
    const sctx = await fakeSlideContext({
      xml: slideXml(''),
      theme,
      ctx: realCtx(),
      rels: [image],
      parts: { 'ppt/media/image1.png': png(10, 10) },
    });
    await preloadSlideMedia(sctx);
    const rPr = parseXml(
      `<a:rPr ${XMLNS}><a:blipFill><a:blip r:embed="rId2"/><a:tile tx="0" ty="0" sx="59000" sy="100000" flip="none" algn="tl"/></a:blipFill></a:rPr>`,
    );
    const fill = convertFill(rPr, { slide: sctx, ancestors: [] });
    expect(fill).toMatchObject({ type: 'image', mode: 'tile', tile: { w: 4.425, h: 7.5, offsetX: 0, offsetY: 0 } });
    expect(convertFill(parseXml(`<a:rPr ${XMLNS}/>`), { slide: sctx, ancestors: [] })).toBeUndefined();
  });

  it('imagem ausente: aviso + forma sem pintura no lugar (posição e ações preservadas)', async () => {
    const { objects, codes } = await convert(
      `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Sumida"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr>${xfrm(0, 0, EMU, EMU)}${rect}</p:spPr></p:pic>`,
      { rels: [image] },
    );
    expect(objects[0]).toMatchObject({ kind: 'shape', fill: { type: 'none' }, geometry: { preset: 'rect' } });
    expect(codes).toEqual(expect.arrayContaining(['pkg.partMissing', 'image.missing']));
  });

  it('áudio com a:audioFile r:link → Target="NULL" externo + p14:media r:embed = EMBUTIDO (sem media.external)', async () => {
    const pic = (link: string, media: string): string =>
      `<p:pic><p:nvPicPr><p:cNvPr id="5" name="som"/><p:cNvPicPr/><p:nvPr><a:audioFile r:link="${link}"/>${media}</p:nvPr></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(0, 0, 40 * EMU, 40 * EMU)}${rect}</p:spPr></p:pic>`;
    const embedded = `<p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media r:embed="rId4"><p14:trim st="500" end="1500.5"/><p14:fade in="250"/></p14:media></p:ext></p:extLst>`;
    const rels = [
      image,
      { id: 'rId3', type: 'audio', target: 'NULL', external: true },
      { id: 'rId4', type: 'media', target: 'ppt/media/media1.mp3' },
    ];
    const parts = { 'ppt/media/image1.png': png(4, 4), 'ppt/media/media1.mp3': MP3 };
    const ok = await convert(pic('rId3', embedded), { rels, parts });
    const m = ok.objects[0] as MediaObject;
    expect(m.kind).toBe('media');
    expect(m.media).toMatchObject({ type: 'audio', trimStartMs: 500, trimEndMs: 1500.5, fadeInMs: 250 });
    expect(ok.sctx.file.ctx.assets.get(m.media.asset)).toMatchObject({ kind: 'audio', mime: 'audio/mpeg' });
    expect(m.poster?.asset).toMatch(/^[0-9a-f]{16}$/);
    expect(ok.codes).not.toContain('media.external');

    const ext = await convert(pic('rId3', ''), { rels, parts });
    expect(ext.objects[0]?.kind).toBe('image');
    expect(ext.codes).toContain('media.external');
  });

  it('p14:trim: end = ms cortados do FIM (não o instante final) — copiado como está, mesmo com end < st', async () => {
    // end < st só faz sentido como "cortado do fim": num áudio de 15 s, toca de 7 s a 15 − 1,5 = 13,5 s.
    const media = `<p:extLst><p:ext uri="{DAA4B4D4-6D71-4841-9C94-3DE7FCFB9230}"><p14:media r:embed="rId4"><p14:trim st="7000" end="1500"/></p14:media></p:ext></p:extLst>`;
    const { objects } = await convert(
      `<p:pic><p:nvPicPr><p:cNvPr id="5" name="som"/><p:cNvPicPr/><p:nvPr><a:audioFile r:link="rId3"/>${media}</p:nvPr></p:nvPicPr>
        <p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr>${xfrm(0, 0, EMU, EMU)}${rect}</p:spPr></p:pic>`,
      {
        rels: [
          image,
          { id: 'rId3', type: 'audio', target: 'NULL', external: true },
          { id: 'rId4', type: 'media', target: 'ppt/media/media1.mp3' },
        ],
        parts: { 'ppt/media/image1.png': png(4, 4), 'ppt/media/media1.mp3': MP3 },
      },
    );
    expect((objects[0] as MediaObject).media).toMatchObject({ trimStartMs: 7000, trimEndMs: 1500 });
  });
});

describe('convertControls / convertBackground', () => {
  it('ActiveX TextBox (mc:Fallback com p:pic) → control textInput; ID pelo spid do mc:Choice', async () => {
    const xml = `<p:sld ${XMLNS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>
      <p:controls><mc:AlternateContent><mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v"><p:control spid="1426" name="TextBox1" r:id="rId5" imgW="100" imgH="20"/></mc:Choice>
        <mc:Fallback><p:control name="TextBox1" r:id="rId5" imgW="100" imgH="20"><p:pic><p:nvPicPr><p:cNvPr id="2" name="TextBox1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
          <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(10 * EMU, 20 * EMU, 100 * EMU, 20 * EMU)}${rect}</p:spPr></p:pic></p:control></mc:Fallback></mc:AlternateContent></p:controls></p:cSld></p:sld>`;
    const sctx = await fakeSlideContext({
      xml,
      theme,
      ctx: realCtx(),
      rels: [image, { id: 'rId5', type: 'control', target: 'ppt/activeX/activeX1.xml' }],
      parts: {
        'ppt/media/image1.png': png(4, 4),
        'ppt/activeX/activeX1.xml': `<ax:ocx xmlns:ax="${NS.ax}" xmlns:r="${NS.r}" ax:classid="{8BD21D10-EC42-11CE-9E0D-00AA006002F3}" ax:persistence="persistStreamInit" r:id="rId1"/>`,
      },
    });
    await preloadSlideMedia(sctx);
    const controls = await convertControls(sctx);
    expect(controls).toHaveLength(1);
    expect(controls[0]).toMatchObject({
      id: objectId(sctx.slideId, 1426),
      kind: 'control',
      name: 'TextBox1',
      x: 10,
      y: 20,
      w: 100,
      h: 20,
      control: { type: 'textInput', variable: 'TextBox1' },
      origin: { shapeId: 1426, element: 'control' },
    });
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toContain('control.activex');
  });

  it('pré-visualização do controle: avisos com o ID do CONTROLE (spid); image.* some quando a imagem não é usada', async () => {
    const WMF = new Uint8Array([0xd7, 0xcd, 0xc6, 0x9a, ...new Array<number>(40).fill(0)]);
    const ctl = (spid: number, name: string, rid: string): string =>
      `<mc:AlternateContent><mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v"><p:control spid="${spid}" name="${name}" r:id="${rid}" imgW="1" imgH="1"/></mc:Choice>
        <mc:Fallback><p:control name="${name}" r:id="${rid}" imgW="1" imgH="1"><p:pic><p:nvPicPr><p:cNvPr id="2" name="${name}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>
          <p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(0, 0, 10 * EMU, 10 * EMU)}${rect}</p:spPr></p:pic></p:control></mc:Fallback></mc:AlternateContent>`;
    const xml = `<p:sld ${XMLNS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree>
      <p:controls>${ctl(1026, 'TextBox1', 'rId5')}${ctl(1027, 'CommandButton1', 'rId6')}</p:controls></p:cSld></p:sld>`;
    const ocx = (clsid: string): string => `<ax:ocx xmlns:ax="${NS.ax}" ax:classid="{${clsid}}"/>`;
    const sctx = await fakeSlideContext({
      xml,
      theme,
      ctx: realCtx(),
      rels: [
        { id: 'rId2', type: 'image', target: 'ppt/media/image1.wmf' },
        { id: 'rId5', type: 'control', target: 'ppt/activeX/activeX1.xml' },
        { id: 'rId6', type: 'control', target: 'ppt/activeX/activeX2.xml' },
      ],
      parts: {
        'ppt/media/image1.wmf': WMF,
        'ppt/activeX/activeX1.xml': ocx('8BD21D10-EC42-11CE-9E0D-00AA006002F3'),
        'ppt/activeX/activeX2.xml': ocx('D7053240-CE69-11CD-A777-00DD01143C57'),
      },
    });
    await preloadSlideMedia(sctx);
    const controls = await convertControls(sctx);
    expect(controls.map((c) => [c.id, c.kind])).toEqual([
      [objectId(sctx.slideId, 1026), 'control'],
      [objectId(sctx.slideId, 1027), 'image'],
    ]);
    const warnings = sctx.file.ctx.warnings.list.map((w) => [w.code, w.objectId]);
    // O botão vira a imagem WMF (aviso com o ID do controle); a caixa de texto não usa a imagem.
    expect(warnings.filter(([code]) => code === 'image.vector')).toEqual([
      ['image.vector', objectId(sctx.slideId, 1027)],
    ]);
    // Nenhum aviso sai com o ID do p:pic da pré-visualização (2), que colidiria com shapes do slide.
    expect(warnings.some(([, id]) => id === objectId(sctx.slideId, 2))).toBe(false);
    expect(controls[0]?.origin?.lost).toBeUndefined();
  });

  it('estilo do TEMA com a:blipFill (bgRef/fillRef): r:embed resolvido nas relações do TEMA, nunca nas do slide', async () => {
    const blipTheme = THEME.replace(
      '</a:bgFillStyleLst>',
      `<a:blipFill><a:blip xmlns:r="${NS.r}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></a:bgFillStyleLst>`,
    ).replace(
      '</a:fillStyleLst>',
      `<a:blipFill><a:blip xmlns:r="${NS.r}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></a:blipFill></a:fillStyleLst>`,
    );
    const base = readTheme(parseXml(blipTheme), parseXml(`<p:sldMaster xmlns:p="${NS.p}"/>`));
    const themeRels = new Map([
      ['rId1', { id: 'rId1', type: 'image', typeUri: '', target: 'ppt/media/image9.png', external: false }],
    ]);
    const master = `<p:sldMaster ${XMLNS}><p:cSld><p:bg><p:bgRef idx="1003"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree/></p:cSld></p:sldMaster>`;
    const shape = sp(
      3,
      'Estilo',
      `${xfrm(0, 0, EMU, EMU)}${rect}`,
      '<p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="4"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"/></p:style>',
    );
    // O slide TAMBÉM tem um rId1 (outra imagem): é o que o código antigo pegava por engano.
    const opts = {
      xml: slideXml(shape),
      masterXml: master,
      ctx: realCtx(),
      rels: [{ id: 'rId1', type: 'image', target: 'ppt/media/image1.png' }],
      parts: { 'ppt/media/image1.png': png(4, 4), 'ppt/media/image9.png': png(9, 9) },
    };
    const sctx = await fakeSlideContext({ ...opts, theme: { ...base, rels: themeRels } });
    await preloadSlideMedia(sctx);
    const partOf = (f: ReturnType<typeof convertBackground> | undefined): string | undefined =>
      f?.type === 'image' ? sctx.file.ctx.assets.get(f.image.asset)?.origin[0]?.part : undefined;
    expect(partOf(convertBackground(sctx))).toBe('ppt/media/image9.png');
    const tree = child(child(sctx.xml, NS.p, 'cSld'), NS.p, 'spTree');
    const [obj] = convertShapeTree(tree as NonNullable<typeof tree>, { slide: sctx, ancestors: [] });
    expect(partOf((obj as ShapeObject).fill)).toBe('ppt/media/image9.png');

    // Sem as relações do tema: imagem ausente (aviso), NUNCA a imagem do slide.
    const bare = await fakeSlideContext({ ...opts, ctx: realCtx(), theme: base });
    await preloadSlideMedia(bare);
    expect(convertBackground(bare)).toEqual({ type: 'none' });
    expect(bare.file.ctx.warnings.list.map((w) => w.code)).toContain('image.missing');
  });

  it('formas não-placeholder do layout/mestre não são importadas: aviso UMA vez por parte', async () => {
    const layoutXml = `<p:sldLayout ${XMLNS}><p:cSld><p:spTree>${sp(2, 'Logo', `${xfrm(0, 0, EMU, EMU)}${rect}`)}
      <p:sp><p:nvSpPr><p:cNvPr id="3" name="Título"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp></p:spTree></p:cSld></p:sldLayout>`;
    const ctx = realCtx();
    const a = await fakeSlideContext({ xml: slideXml(''), theme, ctx, layoutXml });
    warnMasterShapes(a);
    warnMasterShapes(a);
    const codes = ctx.warnings.list.map((w) => [w.code, w.data?.['shapes']]);
    expect(codes).toEqual([['slide.placeholder', 1]]);
    const hidden = await fakeSlideContext({
      xml: slideXml('').replace('<p:sld ', '<p:sld showMasterSp="0" '),
      theme,
      layoutXml,
    });
    warnMasterShapes(hidden);
    expect(hidden.file.ctx.warnings.list).toEqual([]);
  });

  it('fundo: slide → layout → mestre (bgRef idx 1001+ = bgFillStyleLst com phClr); sem nada = branco', async () => {
    const bg = (inner: string): string => `<p:bg>${inner}</p:bg>`;
    const layout = (inner: string): string =>
      `<p:sldLayout ${XMLNS}><p:cSld>${inner}<p:spTree/></p:cSld></p:sldLayout>`;
    const master = (inner: string): string =>
      `<p:sldMaster ${XMLNS}><p:cSld>${inner}<p:spTree/></p:cSld></p:sldMaster>`;
    const own = await fakeSlideContext({
      xml: `<p:sld ${XMLNS}><p:cSld>${bg('<p:bgPr><a:solidFill><a:srgbClr val="112233"/></a:solidFill><a:effectLst/></p:bgPr>')}<p:spTree/></p:cSld></p:sld>`,
      theme,
    });
    expect(convertBackground(own)).toEqual({ type: 'solid', color: '#112233' });
    const fromLayout = await fakeSlideContext({
      xml: slideXml(''),
      theme,
      layoutXml: layout(bg('<p:bgPr><a:noFill/></p:bgPr>')),
      masterXml: master(bg('<p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef>')),
    });
    expect(convertBackground(fromLayout)).toEqual({ type: 'none' });
    const fromMaster = await fakeSlideContext({
      xml: slideXml(''),
      theme,
      masterXml: master(bg('<p:bgRef idx="1002"><a:schemeClr val="bg1"/></p:bgRef>')),
    });
    expect(convertBackground(fromMaster)).toEqual({ type: 'solid', color: '#BCBCBC' });
    const nothing = await fakeSlideContext({ xml: slideXml(''), theme });
    expect(convertBackground(nothing)).toEqual({ type: 'solid', color: '#FFFFFF' });
  });
});

describe('useBgFill / espaços reservados / reuso do pacote', () => {
  /** Estilo padrão de forma do PowerPoint (fillRef idx 1 = accent1, o azul #4472C4). */
  const STYLE =
    '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>';
  const bgSp = (id: number, name: string, x: number, y: number, w: number, h: number, attrs = ''): string =>
    sp(id, name, `${xfrm(x * EMU, y * EMU, w * EMU, h * EMU, attrs)}${rect}`, STYLE).replace(
      '<p:sp>',
      '<p:sp useBgFill="1">',
    );
  const withBg = (bg: string, inner: string): string =>
    slideXml(inner).replace('<p:cSld>', `<p:cSld><p:bg><p:bgPr>${bg}<a:effectLst/></p:bgPr></p:bg>`);
  const treeOf = (sctx: SlideContext): NonNullable<ReturnType<typeof child>> =>
    child(child(sctx.xml, NS.p, 'cSld'), NS.p, 'spTree') as NonNullable<ReturnType<typeof child>>;

  it('useBgFill com fundo de imagem esticada: ImageFill do fundo na caixa da forma (stretchInsets negativos), nunca a cor do fillRef', async () => {
    // Fundo como o do ep3: imagem esticada com fillRect t/b = −6 % (passa do slide em cima e embaixo).
    const bg =
      '<a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId2"><a:lum/></a:blip><a:srcRect/><a:stretch><a:fillRect t="-6000" b="-6000"/></a:stretch></a:blipFill>';
    const group = `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="4" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="${100 * EMU}" y="${50 * EMU}"/><a:ext cx="${200 * EMU}" cy="${100 * EMU}"/><a:chOff x="0" y="0"/><a:chExt cx="${100 * EMU}" cy="${100 * EMU}"/></a:xfrm></p:grpSpPr>${bgSp(5, 'Janela2', 10, 10, 20, 20)}</p:grpSp>`;
    const sctx = await fakeSlideContext({
      xml: withBg(
        bg,
        bgSp(2, 'Janela', 96, 54, 192, 108) + group + bgSp(6, 'Girada', 96, 54, 192, 108, ' rot="5400000"'),
      ),
      theme,
      ctx: realCtx(),
      rels: [image],
      parts: { 'ppt/media/image1.png': png(1920, 1080) },
    });
    await preloadSlideMedia(sctx);
    const objects = convertShapeTree(treeOf(sctx), { slide: sctx, ancestors: [] });
    const background = convertBackground(sctx);
    expect(background).toMatchObject({
      type: 'image',
      mode: 'stretch',
      stretchInsets: { l: 0, t: -0.06, r: 0, b: -0.06 },
    });
    const bgImage = background.type === 'image' ? background.image : undefined;
    const [a, g, rotated] = objects as [ShapeObject, SceneObject, ShapeObject];
    // Imagem no slide: (0, −32,4) a (960, 572,4). Caixa (96, 54, 192 × 108):
    // l = −96/192, t = (−32,4 − 54)/108, r = (288 − 960)/192, b = (162 − 572,4)/108.
    expect(a.fill).toEqual({
      type: 'image',
      image: bgImage,
      mode: 'stretch',
      stretchInsets: { l: -0.5, t: -0.8, r: -3.5, b: -3.8 },
      rotateWithShape: false,
    });
    expect(a.origin?.raw?.['p:sp@useBgFill']).toBe('useBgFill="1"');
    expect(a.origin?.lost).toBeUndefined();
    // Filho de grupo escalado (sx 2): caixa no slide = (100 + 20, 50 + 10, 40 × 20).
    const inner = g.kind === 'group' ? (g.children[0] as ShapeObject) : undefined;
    expect(inner).toMatchObject({ x: 20, y: 10, w: 40, h: 20 });
    expect(inner?.fill).toMatchObject({ type: 'image', stretchInsets: { l: -3, t: -4.62, r: -20, b: -24.62 } });
    // Girada: mesmo mapeamento pela caixa, mas aproximado (o renderer gira o preenchimento junto).
    expect(rotated.fill).toMatchObject({ type: 'image', stretchInsets: { l: -0.5, t: -0.8, r: -3.5, b: -3.8 } });
    expect(rotated.origin?.lost).toEqual(['useBgFill']);
    // Código próprio do caso aproximado (`fill.backgroundApprox`, `info` — fim da onda 1), não `effect.unsupported`.
    const warned = sctx.file.ctx.warnings.list.filter((w) => w.code === 'fill.backgroundApprox').map((w) => w.objectId);
    expect(warned).toEqual([objectId(sctx.slideId, 6)]);
    expect(sctx.file.ctx.warnings.list.filter((w) => w.code === 'effect.unsupported')).toEqual([]);
    expect(JSON.stringify(objects)).not.toContain('#4472C4');
  });

  it('useBgFill com fundo em ladrilho (mesma grade), gradiente (tileRect do slide) e sólido (copiado)', async () => {
    const run = async (bg: string, parts: Record<string, Uint8Array> = {}) => {
      const sctx = await fakeSlideContext({
        xml: withBg(bg, bgSp(2, 'Janela', 96, 54, 192, 108)),
        theme,
        ctx: realCtx(),
        rels: [image],
        parts,
      });
      await preloadSlideMedia(sctx);
      const [o] = convertShapeTree(treeOf(sctx), { slide: sctx, ancestors: [] }) as ShapeObject[];
      return { bg: convertBackground(sctx), fill: o?.fill };
    };
    const tile = await run(
      '<a:blipFill><a:blip r:embed="rId2"/><a:tile tx="0" ty="0" sx="100000" sy="100000" algn="ctr"/></a:blipFill>',
      { 'ppt/media/image1.png': png(96, 48) },
    );
    expect(tile.bg).toMatchObject({ mode: 'tile', tile: { w: 72, h: 36, offsetX: 0, offsetY: 0, align: 'ctr' } });
    // 1º ladrilho do fundo (centro do slide): (480 − 36, 270 − 18) = (444, 252) → na caixa, (444 − 96, 252 − 54).
    expect(tile.fill).toMatchObject({
      type: 'image',
      mode: 'tile',
      rotateWithShape: false,
      tile: { w: 72, h: 36, offsetX: 348, offsetY: 198 },
    });
    expect(tile.fill?.type === 'image' ? tile.fill.tile?.align : 'ctr').toBeUndefined();

    const grad = await run(
      '<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="000000"/></a:gs><a:gs pos="100000"><a:srgbClr val="FFFFFF"/></a:gs></a:gsLst><a:path path="shape"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path></a:gradFill>',
    );
    expect(grad.fill).toMatchObject({
      type: 'gradient',
      kind: 'rect',
      focus: { l: 0.5, t: 0.5, r: 0.5, b: 0.5 },
      tileRect: { l: -0.5, t: -0.5, r: -3.5, b: -3.5 },
      rotateWithShape: false,
    });

    const solid = await run('<a:solidFill><a:srgbClr val="112233"/></a:solidFill>');
    expect(solid.fill).toEqual({ type: 'solid', color: '#112233' });
  });

  it('espaço reservado: posição pelo idx no layout (qualquer tipo) e pela CLASSE no mestre; sem nenhuma, a caixa do slide (nunca some)', async () => {
    const ph = (id: number, name: string, phAttrs: string, spPr = ''): string =>
      `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr><p:ph${phAttrs}/></p:nvPr></p:nvSpPr><p:spPr>${spPr}</p:spPr></p:sp>`;
    const cSld = (inner: string): string =>
      `<p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${inner}</p:spTree></p:cSld>`;
    // Mestre: título e corpo (o corpo SEM idx, como no PowerPoint).
    const masterXml = `<p:sldMaster ${XMLNS}>${cSld(
      ph(2, 'Título', ' type="title"', xfrm(10 * EMU, 10 * EMU, 900 * EMU, 80 * EMU)) +
        ph(3, 'Corpo', ' type="body"', xfrm(50 * EMU, 60 * EMU, 300 * EMU, 200 * EMU)),
    )}<p:txStyles/></p:sldMaster>`;
    // Layout: conteúdo `obj` idx 1 SEM xfrm; outro `obj` idx 2 com xfrm próprio.
    const layoutXml = `<p:sldLayout ${XMLNS}>${cSld(
      ph(2, 'Conteúdo', ' type="obj" idx="1"') +
        ph(3, 'Lado', ' type="obj" idx="2"', xfrm(500 * EMU, 100 * EMU, 200 * EMU, 100 * EMU)),
    )}</p:sldLayout>`;
    const { objects } = await convert(
      ph(4, 'A', ' idx="1"') + ph(5, 'B', ' idx="2"') + ph(6, 'C', ' type="title"') + ph(7, 'D', ' type="dt" idx="10"'),
      { layoutXml, masterXml },
    );
    expect(objects.map((o) => [o.name, o.x, o.y, o.w, o.h])).toEqual([
      ['A', 50, 60, 300, 200], // layout idx 1 sem xfrm → corpo do mestre (classe body, sem idx)
      ['B', 500, 100, 200, 100], // layout idx 2 (type obj) com xfrm
      ['C', 10, 10, 900, 80], // título pelo mestre
      ['D', 0, 0, 960, 540], // sem posição em lugar nenhum: caixa do slide, com lost
    ]);
    expect(objects[0]?.origin?.lost).toBeUndefined();
    expect(objects[3]?.origin?.lost).toEqual(['ph.xfrm']);
  });

  it('o MESMO pacote aberto sob dois ImportContext: cada registro recebe os bytes que os slides citam; avisos de layout em cada um', async () => {
    const layoutXml = `<p:sldLayout ${XMLNS}><p:cSld><p:spTree>${sp(9, 'Logo', `${xfrm(0, 0, EMU, EMU)}${rect}`)}</p:spTree></p:cSld></p:sldLayout>`;
    const pic = `<p:pic><p:nvPicPr><p:cNvPr id="4" name="Foto"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(0, 0, 10 * EMU, 10 * EMU)}${rect}</p:spPr></p:pic>`;
    const first = await fakeSlideContext({
      xml: slideXml(pic),
      theme,
      ctx: realCtx(),
      rels: [image],
      parts: { 'ppt/media/image1.png': png(4, 4) },
      layoutXml,
    });
    const ctx2 = realCtx();
    const second: SlideContext = {
      ...first,
      file: { ...first.file, ctx: ctx2 },
      warn: (code, message, where = {}) => ctx2.warnings.add(code, message, { slideId: first.slideId, ...where }),
    };
    expect(second.file.pkg).toBe(first.file.pkg);
    for (const s of [first, second]) {
      await preloadSlideMedia(s);
      const [img] = convertShapeTree(treeOf(s), { slide: s, ancestors: [] }) as ImageObject[];
      expect(img?.kind).toBe('image');
      expect(s.file.ctx.assets.get(img?.image.asset ?? '')).toBeDefined();
      warnMasterShapes(s);
      expect(s.file.ctx.warnings.list.filter((w) => w.code === 'slide.placeholder')).toHaveLength(1);
    }
  });
});
