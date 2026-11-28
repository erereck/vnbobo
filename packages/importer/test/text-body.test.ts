/**
 * IMPORTER-TEXT (T03): `p:txBody` → `TextBody` estruturado. Dono: T03.
 * XML SINTÉTICO (nada dos jogos); integração com os originais em `text-real.test.ts`.
 */
import { validateSlide, type Run, type TextBody } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { NS, child, children, parseXml, path, type SlideContext, type XElement } from '../src/index.ts';
import { preloadSlideMedia, scene3dOf } from '../src/shapes/paint.ts';
import { convertTextBodyDetailed, plainTextOf } from '../src/text/convert.ts';
import { textInheritanceFor } from '../src/text/inherit.ts';
import { convertSymbolText, mapSymbolCode, symbolFontKind } from '../src/text/symbols.ts';
import { convertTextBody, plainText } from '../src/text/text.ts';
import {
  XMLNS,
  defaultTheme,
  fakeShapeContext,
  fakeSlideContext,
  slideXml,
  type FakeSlideOptions,
} from './support/context.ts';

// ---------------------------------------------------------------------------
// XML sintético
// ---------------------------------------------------------------------------

/** `p:style` das formas inseridas pelo PowerPoint (texto BRANCO via fontRef lt1). */
const SHAPE_STYLE =
  '<p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef>' +
  '<a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef>' +
  '<a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style>';

/** `p:defaultTextStyle` típico do Office (preto, +mn-lt, 18 pt; nível 2 com recuo e 16 pt). */
const DEFAULT_TEXT_STYLE =
  `<p:defaultTextStyle ${XMLNS}><a:defPPr><a:defRPr lang="en-US"/></a:defPPr>` +
  '<a:lvl1pPr marL="0" algn="l" defTabSz="914400" rtl="0"><a:defRPr sz="1800" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>' +
  '<a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/><a:cs typeface="+mn-cs"/></a:defRPr></a:lvl1pPr>' +
  '<a:lvl2pPr marL="457200" indent="-228600" algn="l" defTabSz="914400"><a:defRPr sz="1600" kern="1200"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill>' +
  '<a:latin typeface="+mn-lt"/></a:defRPr></a:lvl2pPr></p:defaultTextStyle>';

interface ShapeOpts {
  id?: number;
  name?: string;
  style?: boolean;
  nvPr?: string;
  txBox?: boolean;
}

function sp(txBodyInner: string, o: ShapeOpts = {}): string {
  return (
    `<p:sp><p:nvSpPr><p:cNvPr id="${o.id ?? 2}" name="${o.name ?? 'Caixa'}"/><p:cNvSpPr${o.txBox ? ' txBox="1"' : ''}/>` +
    `<p:nvPr>${o.nvPr ?? ''}</p:nvPr></p:nvSpPr><p:spPr/>${o.style ? SHAPE_STYLE : ''}<p:txBody>${txBodyInner}</p:txBody></p:sp>`
  );
}

const BODY_PR = '<a:bodyPr rtlCol="0" anchor="ctr"/><a:lstStyle/>';

function shapes(sctx: SlideContext): XElement[] {
  return children(path(sctx.xml, [NS.p, 'cSld'], [NS.p, 'spTree']), NS.p, 'sp');
}

function txBodyOf(sctx: SlideContext, i = 0): XElement {
  const t = child(shapes(sctx)[i], NS.p, 'txBody');
  if (!t) throw new Error('sem txBody');
  return t;
}

async function slideWith(spTree: string, extra: Omit<FakeSlideOptions, 'xml'> = {}): Promise<SlideContext> {
  const sctx = await fakeSlideContext({ xml: slideXml(spTree), ...extra });
  sctx.file.pkg.presentation.defaultTextStyle = parseXml(DEFAULT_TEXT_STYLE);
  return sctx;
}

/** Converte o i-ésimo shape com a herança calculada (o caminho real do importador). */
function convert(sctx: SlideContext, i = 0) {
  const shape = shapes(sctx)[i] as XElement;
  return convertTextBodyDetailed(txBodyOf(sctx, i), fakeShapeContext(sctx), textInheritanceFor(shape, sctx));
}

function body(sctx: SlideContext, i = 0): TextBody {
  const b = convert(sctx, i)?.body;
  if (!b) throw new Error('corpo vazio');
  return b;
}

function firstRun(b: TextBody): Run {
  const r = b.paragraphs[0]?.runs[0];
  if (!r) throw new Error('sem trecho');
  return r;
}

const p = (inner: string, pPr = '<a:pPr algn="ctr"/>'): string => `<a:p>${pPr}${inner}</a:p>`;
const r = (text: string, rPr = '<a:rPr lang="pt-BR" dirty="0"/>'): string => `<a:r>${rPr}<a:t>${text}</a:t></a:r>`;

/** O corpo convertido é válido para o formato (dentro de um slide mínimo). */
function expectValid(b: TextBody): void {
  const res = validateSlide({
    id: 'teste.s256',
    hidden: false,
    background: { type: 'none' },
    advance: { onClick: false },
    objects: [
      {
        id: 'teste.s256/2',
        name: 'Caixa',
        kind: 'shape',
        x: 0,
        y: 0,
        w: 100,
        h: 50,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        text: b,
      },
    ],
  });
  expect(res.ok ? [] : res.errors).toEqual([]);
}

// ---------------------------------------------------------------------------
// Precedência (o bug histórico: a caixa de fala do SUB tem que sair BRANCA)
// ---------------------------------------------------------------------------

describe('precedência defaultTextStyle → mestre → fontRef → lstStyle → pPr/rPr', () => {
  it('1. sem p:style: herda o defaultTextStyle (tx1 = preto, +mn-lt = Calibri, 18 pt)', async () => {
    const sctx = await slideWith(sp(BODY_PR + p(r('Oi, mundo')), { txBox: true }));
    const run = firstRun(body(sctx));
    expect(run).toMatchObject({
      text: 'Oi, mundo',
      font: 'Calibri',
      size: 18,
      color: '#000000',
      kern: 12,
      lang: 'pt-BR',
    });
  });

  it('2. p:style/fontRef lt1 vence o defaultTextStyle: caixa de fala BRANCA (trecho e fim de parágrafo)', async () => {
    const sctx = await slideWith(
      sp(BODY_PR + p(r('Fala do personagem', '<a:rPr lang="pt-BR" sz="2000" b="1"/>')), {
        style: true,
        name: 'Dialogue',
      }),
    );
    const b = body(sctx);
    expect(firstRun(b)).toMatchObject({ color: '#FFFFFF', font: 'Calibri', size: 20, bold: true });
    expect(b.paragraphs[0]?.endStyle?.color).toBe('#FFFFFF');
    expect(b.paragraphs[0]?.align).toBe('ctr');
    expectValid(b);
  });

  it('3. a:lstStyle do PRÓPRIO shape vence o fontRef (mesmo que o chamador a passe na lista herdada)', async () => {
    const own =
      '<a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr sz="2400"><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>';
    const sctx = await slideWith(sp(own + p(r('Azul')), { style: true }));
    expect(firstRun(body(sctx))).toMatchObject({ color: '#4472C4', size: 24 });
    // Chamador que põe a lstStyle do corpo na lista herdada: ela é tirada dali e volta ao lugar certo.
    const shape = shapes(sctx)[0] as XElement;
    const inh = textInheritanceFor(shape, sctx);
    const ownLst = child(txBodyOf(sctx), NS.a, 'lstStyle') as XElement;
    const b = convertTextBody(txBodyOf(sctx), fakeShapeContext(sctx), {
      ...inh,
      lstStyles: [...inh.lstStyles, ownLst],
    });
    expect(b && firstRun(b).color).toBe('#4472C4');
  });

  it('lista passada SÓ com a lstStyle do corpo = cadeia calculada (não perde defaultTextStyle/otherStyle)', async () => {
    const own = '<a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr sz="2400"/></a:lvl1pPr></a:lstStyle>';
    const master =
      `<p:sldMaster ${XMLNS}><p:cSld><p:spTree/></p:cSld><p:txStyles><p:otherStyle><a:lvl1pPr><a:defRPr b="1"/></a:lvl1pPr>` +
      '</p:otherStyle></p:txStyles></p:sldMaster>';
    const sctx = await slideWith(sp(own + p(r('Calculada'))), { masterXml: master });
    const ownLst = child(txBodyOf(sctx), NS.a, 'lstStyle') as XElement;
    const b = convertTextBody(txBodyOf(sctx), fakeShapeContext(sctx), { lstStyles: [ownLst], isTextBox: false });
    // kern 12 vem do defaultTextStyle, negrito do otherStyle, 24 pt da lstStyle do corpo.
    expect(b && firstRun(b)).toMatchObject({ size: 24, kern: 12, bold: true, color: '#000000' });
  });

  it('4. a:rPr vence a lstStyle; a:latin do trecho troca a fonte mas a cor continua a do fontRef', async () => {
    const own =
      '<a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>';
    const sctx = await slideWith(
      sp(own + p(r('Vermelho', '<a:rPr lang="pt-BR"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:rPr>')), {
        style: true,
      }) +
        sp(
          BODY_PR +
            p(
              r(
                'Comic',
                '<a:rPr lang="pt-BR"><a:latin typeface="Comic Sans MS" pitchFamily="66" charset="0"/></a:rPr>',
              ),
            ),
          { id: 3, style: true },
        ),
    );
    expect(firstRun(body(sctx, 0)).color).toBe('#FF0000');
    expect(firstRun(body(sctx, 1))).toMatchObject({
      font: 'Comic Sans MS',
      generic: 'cursive',
      color: '#FFFFFF',
    });
  });

  it('5. fontRef major = fonte de títulos do tema; fontRef SEM cor não muda a cor; cadeia vazia é calculada do slide', async () => {
    const style =
      '<p:style><a:lnRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:lnRef><a:fillRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:fillRef>' +
      '<a:effectRef idx="0"><a:scrgbClr r="0" g="0" b="0"/></a:effectRef><a:fontRef idx="major"/></p:style>';
    const shapeXml = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr/>${style}<p:txBody>${BODY_PR}${p(r('Título'))}</p:txBody></p:sp>`;
    const master =
      `<p:sldMaster ${XMLNS}><p:cSld><p:spTree/></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="4400"/></a:lvl1pPr></p:titleStyle>` +
      '<p:otherStyle><a:lvl1pPr><a:defRPr sz="2000"><a:solidFill><a:schemeClr val="accent2"/></a:solidFill></a:defRPr></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>';
    const sctx = await slideWith(shapeXml, { masterXml: master });
    // lstStyles vazio → convertTextBody calcula: defaultTextStyle → otherStyle do mestre.
    const b = convertTextBody(txBodyOf(sctx), fakeShapeContext(sctx), { lstStyles: [], isTextBox: false });
    expect(b && firstRun(b)).toMatchObject({ font: 'Calibri Light', size: 20, color: '#ED7D31' });
  });

  it('espaço reservado de título usa p:titleStyle do mestre + lstStyle do placeholder do layout', async () => {
    const master =
      `<p:sldMaster ${XMLNS}><p:cSld><p:spTree/></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400">` +
      '<a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:otherStyle/></p:txStyles></p:sldMaster>';
    const layout =
      `<p:sldLayout ${XMLNS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Título 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/>` +
      '<p:txBody><a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr sz="6000"/></a:lvl1pPr></a:lstStyle><a:p/></p:txBody></p:sp></p:spTree></p:cSld></p:sldLayout>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Capa'), ''), { nvPr: '<p:ph type="ctrTitle"/>' }), {
      masterXml: master,
      layoutXml: layout,
    });
    const b = body(sctx);
    expect(firstRun(b)).toMatchObject({ font: 'Calibri Light', size: 60, color: '#000000' });
    expect(b.paragraphs[0]?.align).toBe('ctr');
  });

  it('textInheritanceFor: listas herdadas + fontRef + txBox', async () => {
    const sctx = await slideWith(sp(BODY_PR + p(r('x')), { style: true, txBox: true }));
    const inh = textInheritanceFor(shapes(sctx)[0] as XElement, sctx);
    expect(inh.lstStyles.map((l) => l.local)).toEqual(['defaultTextStyle']);
    expect(inh.fontRef?.local).toBe('fontRef');
    expect(inh.isTextBox).toBe(true);
  });

  it('nenhum nível define cor → tx1 do tema pelo mapa de cores (mapa escuro tx1 → lt1 = branco)', async () => {
    const dark = defaultTheme();
    dark.colorMap = { ...dark.colorMap, tx1: 'lt1', bg1: 'dk1' };
    const noColor = sp(BODY_PR + p(r('Noite')), { txBox: true });
    const night = await fakeSlideContext({ xml: slideXml(noColor), theme: dark });
    expect(night.file.pkg.presentation.defaultTextStyle).toBeUndefined();
    expect(firstRun(body(night)).color).toBe('#FFFFFF');
    const day = await fakeSlideContext({ xml: slideXml(noColor) });
    expect(firstRun(body(day)).color).toBe('#000000');
  });
});

// ---------------------------------------------------------------------------
// Parágrafos, níveis, marcadores, quebras, tabulação
// ---------------------------------------------------------------------------

describe('parágrafos e trechos', () => {
  it('níveis de lista: lvl=1 usa lvl2pPr (recuo, tamanho); marcador "-" com buFontTx; parágrafo vazio sem marcador', async () => {
    const bullet = '<a:pPr marL="171450" indent="-171450"><a:buFontTx/><a:buChar char="-"/></a:pPr>';
    const sctx = await slideWith(
      sp(BODY_PR + p(r('item'), bullet) + p(r('sub'), '<a:pPr lvl="1"/>') + p('<a:endParaRPr lang="pt-BR"/>', bullet)),
    );
    const b = body(sctx);
    const [p0, p1, p2] = b.paragraphs;
    expect(p0).toMatchObject({ marginLeft: 13.5, indent: -13.5, bullet: { type: 'char', char: '-' } });
    expect(p0?.bullet).not.toHaveProperty('font');
    expect(p1).toMatchObject({ level: 1, marginLeft: 36, indent: -18 });
    expect(p1?.runs[0]?.size).toBe(16);
    expect(p2?.bullet).toBeUndefined();
    expectValid(b);
  });

  it('marcador Wingdings "Ø" vira ➢ (Unicode, sem a fonte de símbolos); buNone = sem marcador', async () => {
    const wing =
      '<a:pPr marL="285750" indent="-285750"><a:buFont typeface="Wingdings" pitchFamily="2" charset="2"/><a:buChar char="Ø"/></a:pPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('seta'), wing) + p(r('nada'), '<a:pPr><a:buNone/></a:pPr>')));
    const b = body(sctx);
    expect(b.paragraphs[0]?.bullet).toEqual({ type: 'char', char: '➢' });
    expect(b.paragraphs[1]?.bullet).toBeUndefined();
  });

  it('a:br vira "\\n" (junto ao trecho anterior de mesmo estilo; separado se o estilo muda); a:fld vira texto com field', async () => {
    const sctx = await slideWith(
      sp(
        BODY_PR +
          p(
            r('linha 1') +
              '<a:br><a:rPr lang="pt-BR" dirty="0"/></a:br>' +
              r('linha 2') +
              '<a:br><a:rPr lang="pt-BR" sz="4000"/></a:br>' +
              '<a:fld id="{1}" type="slidenum"><a:rPr lang="pt-BR"/><a:t>7</a:t></a:fld>',
          ),
      ),
    );
    const runs = body(sctx).paragraphs[0]?.runs ?? [];
    expect(runs.map((x) => x.text)).toEqual(['linha 1\n', 'linha 2', '\n', '7']);
    expect(runs[2]?.size).toBe(40);
    expect(runs[3]?.field).toBe('slidenum');
  });

  it('\\r (referência &#13;) vira \\n: o formato proíbe \\r e \\v', async () => {
    const sctx = await slideWith(sp(BODY_PR + p(r('a&#13;b&#13;&#10;c'))));
    expect(firstRun(body(sctx)).text).toBe('a\nb\nc');
  });

  it('escapes _xHHHH_ (ST_Xstring) viram o caractere; _x000B_/_x000D_ → \\n; _x005F_ protege um "_x…_" literal', async () => {
    const sctx = await slideWith(
      sp(BODY_PR + p(r('a_x000B_b_x000D_c') + r('_x0041__x00e9_')) + p(r('_x005F_x000B_ fica'))),
    );
    const b = body(sctx);
    expect(b.paragraphs[0]?.runs.map((x) => x.text)).toEqual(['a\nb\nc', 'Aé']);
    expect(firstRun({ ...b, paragraphs: b.paragraphs.slice(1) }).text).toBe('_x000B_ fica');
    expect(plainText(txBodyOf(sctx))).toBe('a\nb\ncAé\n_x000B_ fica');
    expectValid(b);
  });

  it('defTabSz/tabLst → Paragraph.tabSize/tabs (padrão 72 pt); "\\t" preservado no trecho', async () => {
    const sctx = await slideWith(
      sp(
        BODY_PR +
          p(r('Nome\tValor')) +
          p(
            r('a\tb'),
            '<a:pPr defTabSz="457200"><a:tabLst><a:tab pos="1828800" algn="r"/><a:tab pos="914400" algn="l"/></a:tabLst></a:pPr>',
          ) +
          p(r('sem tab')),
      ),
    );
    const [p0, p1, p2] = body(sctx).paragraphs;
    expect(p0?.runs[0]?.text).toBe('Nome\tValor');
    expect(p0?.tabSize).toBe(72);
    expect(p1?.tabSize).toBe(36);
    expect(p1?.tabs).toEqual([
      { pos: 72, align: 'l' },
      { pos: 144, align: 'r' },
    ]);
    expect(p2?.tabSize).toBeUndefined();
  });

  it('espaçamentos: lnSpc 150 % → {pct:1,5}; 100 % omitido; spcBef em pt; spcAft 0 omitido', async () => {
    const pPr =
      '<a:pPr><a:lnSpc><a:spcPct val="150000"/></a:lnSpc><a:spcBef><a:spcPts val="600"/></a:spcBef><a:spcAft><a:spcPts val="0"/></a:spcAft></a:pPr>';
    const sctx = await slideWith(
      sp(BODY_PR + p(r('x'), pPr) + p(r('y'), '<a:pPr><a:lnSpc><a:spcPct val="100000"/></a:lnSpc></a:pPr>')),
    );
    const [p0, p1] = body(sctx).paragraphs;
    expect(p0).toMatchObject({ lineSpacing: { pct: 1.5 }, spaceBefore: { pt: 6 } });
    expect(p0?.spaceAfter).toBeUndefined();
    expect(p1?.lineSpacing).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Corpo (bodyPr)
// ---------------------------------------------------------------------------

describe('bodyPr', () => {
  it('margens, âncora, quebra, spAutoFit/noAutofit/normAutofit, vert', async () => {
    const sctx = await slideWith(
      sp(
        '<a:bodyPr wrap="none" lIns="288000" tIns="0" rIns="288000" bIns="0" anchor="b"><a:spAutoFit/></a:bodyPr>' +
          p(r('a')),
      ) +
        sp('<a:bodyPr vert="vert270" anchorCtr="1"><a:noAutofit/></a:bodyPr>' + p(r('b')), { id: 3 }) +
        sp('<a:bodyPr><a:normAutofit fontScale="62500" lnSpcReduction="10000"/></a:bodyPr>' + p(r('c')), { id: 4 }),
    );
    const b0 = body(sctx, 0);
    expect(b0).toMatchObject({
      insets: { l: 22.6772, t: 0, r: 22.6772, b: 0 },
      anchor: 'b',
      wrap: false,
      autofit: 'shape',
    });
    expect(body(sctx, 1)).toMatchObject({
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor: 't',
      wrap: true,
      autofit: 'none',
      vert: 'vert270',
      anchorCenter: true,
    });
    expect(body(sctx, 2)).toMatchObject({ autofit: 'normal', fontScale: 0.625, lineSpaceReduction: 0.1 });
    expectValid(b0);
  });

  it('espaço reservado herda o bodyPr do placeholder do mestre e do layout (atributo a atributo; autoajuste por vaga)', async () => {
    const master =
      `<p:sldMaster ${XMLNS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Título"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>` +
      '<p:spPr/><p:txBody><a:bodyPr lIns="0" anchor="b"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld>' +
      '<p:txStyles><p:titleStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';
    const layout =
      `<p:sldLayout ${XMLNS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Título 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr>` +
      '<p:spPr/><p:txBody><a:bodyPr wrap="none"/><a:lstStyle/><a:p/></p:txBody></p:sp></p:spTree></p:cSld></p:sldLayout>';
    const sctx = await slideWith(
      sp('<a:bodyPr/>' + p(r('Herda')), { nvPr: '<p:ph type="title"/>' }) +
        sp('<a:bodyPr anchor="t"><a:noAutofit/></a:bodyPr>' + p(r('Redefine')), {
          id: 3,
          nvPr: '<p:ph type="ctrTitle"/>',
        }) +
        sp('<a:bodyPr/>' + p(r('Comum')), { id: 4 }),
      { masterXml: master, layoutXml: layout },
    );
    expect(body(sctx, 0)).toMatchObject({ anchor: 'b', wrap: false, autofit: 'normal', insets: { l: 0, t: 3.6 } });
    expect(body(sctx, 1)).toMatchObject({ anchor: 't', wrap: false, autofit: 'none', insets: { l: 0 } });
    expect(body(sctx, 2)).toMatchObject({ anchor: 't', wrap: true, autofit: 'none', insets: { l: 7.2 } });
  });

  it('bodyPr/scene3d → TextBody.scene3d; sp3d (extrusão) → origin.raw + text.3d + candidato a raster', async () => {
    const bp =
      '<a:bodyPr><a:spAutoFit/><a:scene3d><a:camera prst="orthographicFront"><a:rot lat="738000" lon="20832000" rev="0"/></a:camera>' +
      '<a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d extrusionH="127000"><a:contourClr><a:schemeClr val="bg1"/></a:contourClr></a:sp3d></a:bodyPr>';
    const sctx = await slideWith(sp(bp + p(r('3D'))));
    const res = convert(sctx);
    expect(res?.body.scene3d).toEqual({ camera: 'orthographicFront', lat: 12.3, lon: 347.2, rev: 0 });
    expect(res?.raw['txBody/a:sp3d']).toContain('extrusionH="127000"');
    expect(res?.raw['txBody/a:scene3d']).toContain('lightRig');
    expect(res?.raster).toBe('text3d');
    // O motivo vai para `origin.rasterCandidate` (pelo CORE), não mais para `lost` ('raster:<motivo>').
    expect(res?.lost.filter((l) => l.startsWith('raster:'))).toEqual([]);
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toContain('text.3d');
    expectValid(res?.body as TextBody);
  });

  it('a mesma câmera dá o mesmo Scene3D no texto e na forma (scene3dOf de shapes/paint.ts)', async () => {
    const scene =
      '<a:scene3d><a:camera prst="perspectiveRelaxed" fov="2700000" zoom="100000"><a:rot lat="300000" lon="0" rev="0"/></a:camera>' +
      '<a:lightRig rig="threePt" dir="t"/></a:scene3d>';
    const sctx = await slideWith(sp(`<a:bodyPr>${scene}</a:bodyPr>` + p(r('câmera'))));
    const res = convert(sctx);
    const el = child(child(txBodyOf(sctx), NS.a, 'bodyPr'), NS.a, 'scene3d');
    expect(res?.body.scene3d).toEqual(scene3dOf(el));
    expect(res?.body.scene3d).toMatchObject({ camera: 'perspectiveRelaxed', lat: 5, fov: 45 });
    expect(res?.raster).toBeUndefined(); // câmera sem sp3d não é texto 3D
    expectValid(res?.body as TextBody);
  });

  it('câmera identidade (frente, sem rotação) e sp3d vazio não geram nada', async () => {
    const bp =
      '<a:bodyPr><a:scene3d><a:camera prst="orthographicFront"/><a:lightRig rig="threePt" dir="t"/></a:scene3d><a:sp3d/></a:bodyPr>';
    const sctx = await slideWith(sp(bp + p(r('plano'))));
    const res = convert(sctx);
    expect(res?.body.scene3d).toBeUndefined();
    expect(res?.raster).toBeUndefined();
    expect(sctx.file.ctx.warnings.list).toEqual([]);
  });

  it('corpo vazio é mantido com o estilo efetivo (alvo de setText: o texto novo sai branco, como no PowerPoint)', async () => {
    const sctx = await slideWith(
      sp(BODY_PR + p('<a:endParaRPr lang="pt-BR" dirty="0"/>'), { style: true }) +
        sp(BODY_PR + p('<a:endParaRPr lang="pt-BR" sz="2800" dirty="0"/>'), { id: 3, style: true }) +
        sp('<a:bodyPr/><a:lstStyle/>', { id: 4 }),
    );
    const b0 = body(sctx, 0);
    expect(b0.paragraphs[0]?.runs).toEqual([]);
    expect(b0.paragraphs[0]?.endStyle).toMatchObject({ size: 18, color: '#FFFFFF', font: 'Calibri' });
    expect(body(sctx, 1).paragraphs[0]?.endStyle).toMatchObject({ size: 28, color: '#FFFFFF' });
    // Sem nenhum a:p não há o que guardar.
    expect(convert(sctx, 2)).toBeUndefined();
    expectValid(b0);
  });
});

// ---------------------------------------------------------------------------
// Efeitos de trecho
// ---------------------------------------------------------------------------

describe('efeitos de trecho', () => {
  it('negrito/itálico/sublinhado/tachado/caixa alta/sobrescrito/espaçamento/realce', async () => {
    const rPr =
      '<a:rPr lang="pt-BR" b="1" i="1" u="sng" strike="sngStrike" cap="all" baseline="30000" spc="150">' +
      '<a:highlight><a:srgbClr val="FFFF00"/></a:highlight></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Fx', rPr))));
    expect(firstRun(body(sctx))).toMatchObject({
      bold: true,
      italic: true,
      underline: 'sng',
      strike: 'sng',
      caps: 'all',
      baseline: 0.3,
      spacing: 1.5,
      highlight: '#FFFF00',
    });
  });

  it('contorno a:ln (sólido, tracejado), sombra externa e brilho; reflexo → effect.unsupported + origin.raw', async () => {
    const rPr =
      '<a:rPr lang="pt-BR"><a:ln w="28575" cap="rnd"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill><a:prstDash val="dash"/><a:round/></a:ln>' +
      '<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>' +
      '<a:effectLst><a:glow rad="63500"><a:srgbClr val="FFC000"><a:alpha val="40000"/></a:srgbClr></a:glow>' +
      '<a:outerShdw blurRad="38100" dist="38100" dir="2700000" algn="tl"><a:prstClr val="black"><a:alpha val="60000"/></a:prstClr></a:outerShdw>' +
      '<a:reflection blurRad="6350" stA="50000" endA="300" endPos="55000" dir="5400000" sy="-100000" algn="bl" rotWithShape="0"/></a:effectLst></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('WordArt', rPr))));
    const res = convert(sctx);
    const run = firstRun(res?.body as TextBody);
    expect(run.outline).toEqual({
      width: 2.25,
      fill: { type: 'solid', color: '#C00000' },
      dash: 'dash',
      cap: 'round',
      join: 'round',
    });
    expect(run.glow).toEqual({ color: '#FFC00066', radius: 5 });
    expect(run.shadow).toEqual({ color: '#00000099', blur: 3, dist: 3, dir: 45 });
    expect(res?.raw['txBody/a:effectLst']).toContain('a:reflection');
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toContain('effect.unsupported');
    expectValid(res?.body as TextBody);
  });

  it('contorno acumulado por partes: a:ln/a:noFill no trecho desliga o contorno sólido herdado da lstStyle', async () => {
    const lst =
      '<a:bodyPr/><a:lstStyle><a:lvl1pPr><a:defRPr><a:ln w="19050"><a:solidFill><a:srgbClr val="00B050"/></a:solidFill></a:ln></a:defRPr></a:lvl1pPr></a:lstStyle>';
    const sctx = await slideWith(
      sp(lst + p(r('herdado') + r('sem contorno', '<a:rPr lang="pt-BR"><a:ln><a:noFill/></a:ln></a:rPr>'))),
    );
    const [inherited, off] = body(sctx).paragraphs[0]?.runs ?? [];
    expect(inherited?.outline).toEqual({ width: 1.5, fill: { type: 'solid', color: '#00B050' } });
    expect(off?.outline).toBeUndefined();
  });

  it('preenchimento de texto com gradiente (cor = 1ª parada) e com imagem em ladrilho (ImageTile em pt)', async () => {
    // O tamanho do ladrilho em pt (px·72/dpi·escala) é do IMPORTER-CORE (`convertFill`): aqui só
    // conferimos que o texto delega e recebe um ImageTile resolvido.
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    const grad =
      '<a:rPr lang="pt-BR"><a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst>' +
      '<a:lin ang="5400000" scaled="0"/></a:gradFill></a:rPr>';
    const blip =
      '<a:rPr lang="pt-BR"><a:blipFill><a:blip r:embed="rId2"/><a:srcRect/><a:tile tx="0" ty="0" sx="50000" sy="50000" flip="none" algn="tl"/></a:blipFill></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Grad', grad) + r('Textura', blip))), {
      rels: [{ id: 'rId2', type: 'image', target: 'ppt/media/image1.png' }],
      parts: { 'ppt/media/image1.png': png },
    });
    await preloadSlideMedia(sctx);
    const b = body(sctx);
    const [g, t] = b.paragraphs[0]?.runs ?? [];
    expect(g?.fill).toMatchObject({ type: 'gradient', kind: 'linear', angle: 90 });
    expect(g?.color).toBe('#FF0000');
    expect(t?.fill).toMatchObject({ type: 'image', mode: 'tile', tile: { offsetX: 0, offsetY: 0 } });
    const tile = t?.fill?.type === 'image' ? t.fill.tile : undefined;
    expect(tile?.w).toBeGreaterThan(0);
    expect(tile?.h).toBeGreaterThan(0);
    expectValid(b);
  });

  it('imagem do texto que não resolve (mídia ausente) NÃO deixa o texto invisível: fica a cor + lost/origin.raw', async () => {
    const blip =
      '<a:rPr lang="pt-BR" sz="8800" b="1"><a:ln w="95250"><a:noFill/></a:ln><a:blipFill dpi="0" rotWithShape="1"><a:blip r:embed="rId9"/>' +
      '<a:srcRect/><a:tile tx="0" ty="0" sx="59000" sy="100000" flip="none" algn="tl"/></a:blipFill></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Título', blip))));
    const res = convert(sctx);
    const run = firstRun(res?.body as TextBody);
    expect(run.fill).toBeUndefined();
    expect(run.outline).toBeUndefined();
    expect(run.color).toBe('#000000');
    expect(res?.body.role).toBeUndefined();
    expect(res?.lost).toContain('a:rPr/a:blipFill');
    expect(res?.raw['txBody/a:rPr']).toContain('a:blipFill');
  });

  it('texto sem preenchimento (noFill) → fill none; a cor fica como reserva', async () => {
    const sctx = await slideWith(
      sp(BODY_PR + p(r('Vazado', '<a:rPr lang="pt-BR"><a:noFill/></a:rPr>')), { style: true }),
    );
    expect(firstRun(body(sctx))).toMatchObject({ fill: { type: 'none' }, color: '#FFFFFF' });
  });

  it('fonte decorativa → text.decorativeFont + candidato a raster', async () => {
    const sctx = await slideWith(
      sp(
        BODY_PR +
          p(r('09:30h', '<a:rPr lang="pt-BR"><a:latin typeface="Algerian" pitchFamily="82" charset="0"/></a:rPr>')),
      ),
    );
    const res = convert(sctx);
    expect(firstRun(res?.body as TextBody)).toMatchObject({ font: 'Algerian', generic: 'fantasy' });
    expect(res?.raster).toBe('decorativeFont');
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toEqual(['text.decorativeFont']);
  });
});

// ---------------------------------------------------------------------------
// Texto-dado e fontes
// ---------------------------------------------------------------------------

describe('texto-dado e uso de fontes', () => {
  it('trechos de 1 pt com alpha 0 (dados do VBA) → role "data"; texto normal no mesmo corpo desfaz', async () => {
    const data =
      '<a:rPr lang="pt-BR" sz="100"><a:solidFill><a:schemeClr val="lt1"><a:alpha val="0"/></a:schemeClr></a:solidFill></a:rPr>';
    const sctx = await slideWith(
      sp(BODY_PR + p(r('12345,678', data)), { name: 'Contador' }) +
        sp(BODY_PR + p(r('invisível', '<a:rPr lang="pt-BR"><a:noFill/></a:rPr>')), { id: 3 }) +
        sp(BODY_PR + p(r('12', data) + r(' moedas')), { id: 4 }),
    );
    expect(body(sctx, 0).role).toBe('data');
    expect(firstRun(body(sctx, 0))).toMatchObject({ size: 1, color: '#FFFFFF00' });
    expect(body(sctx, 1).role).toBe('data');
    expect(body(sctx, 2).role).toBeUndefined();
  });

  it('registra cada trecho em ctx.fonts com a família EFETIVA (herdada do tema ou explícita)', async () => {
    const sctx = await slideWith(
      sp(BODY_PR + p(r('Herdada') + r('Rubik!', '<a:rPr lang="pt-BR"><a:latin typeface="Rubik"/></a:rPr>'))),
    );
    convert(sctx);
    const usage = sctx.file.ctx.fonts.usage();
    expect(usage).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ family: 'Calibri', chars: 7, runs: 1, slides: 1 }),
        expect.objectContaining({ family: 'Rubik', chars: 6, runs: 1 }),
      ]),
    );
  });

  it('fonte só de parágrafo SEM texto (corpo vazio = alvo de setText) entra em ctx.fonts com 0 caractere, uma vez', async () => {
    const empty = sp(BODY_PR + p('<a:endParaRPr lang="pt-BR"><a:latin typeface="Fonte Inventada"/></a:endParaRPr>'), {
      style: true,
    });
    const sctx = await slideWith(
      empty +
        sp(BODY_PR + p(r('Linha')) + p('<a:endParaRPr lang="pt-BR"/>'), { id: 3 }) +
        empty.replace('id="2"', 'id="4"'),
    );
    for (const i of [0, 1, 2]) convert(sctx, i);
    const usage = sctx.file.ctx.fonts.usage();
    expect(usage).toEqual(
      expect.arrayContaining([
        // Duas caixas vazias na mesma fonte: 1 registro (FontUsage.runs continua contando trechos).
        expect.objectContaining({ family: 'Fonte Inventada', chars: 0, runs: 1, slides: 1 }),
        // A linha em branco em Calibri não conta de novo: a fonte já veio de um trecho.
        expect.objectContaining({ family: 'Calibri', chars: 5, runs: 1 }),
      ]),
    );
  });

  it('corpo vazio consulta o próprio ctx.fonts (sem estado entre conversões): família já registrada não ganha registro', async () => {
    const empty = sp(BODY_PR + p('<a:endParaRPr lang="pt-BR"><a:latin typeface="Fonte Inventada"/></a:endParaRPr>'));
    // Família registrada antes por outro caminho (outro módulo, outro capítulo): nada a acrescentar.
    const a = await slideWith(empty);
    a.file.ctx.fonts.note('Fonte Inventada', 3, a.slideId);
    convert(a);
    expect(a.file.ctx.fonts.usage()).toEqual([
      expect.objectContaining({ family: 'Fonte Inventada', chars: 3, runs: 1, slides: 1 }),
    ]);
    // Outra importação (coletor novo) com o MESMO XML: registra de novo, 0 caractere.
    const b = await slideWith(empty);
    convert(b);
    convert(b);
    expect(b.file.ctx.fonts.usage()).toEqual([
      expect.objectContaining({ family: 'Fonte Inventada', chars: 0, runs: 1, slides: 1 }),
    ]);
  });
});

// ---------------------------------------------------------------------------
// Fontes de símbolos
// ---------------------------------------------------------------------------

describe('fontes de símbolos', () => {
  it('a:sym Wingdings U+F0E0 → "→" (original em origin.raw) + text.symbolFont; sem PUA cru', async () => {
    const rPr =
      '<a:rPr lang="pt-BR" b="1"><a:latin typeface="Rubik"/><a:sym typeface="Wingdings" panose="05000000000000000000" pitchFamily="2" charset="2"/></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Ir \uF0E0 sala', rPr))));
    const res = convert(sctx);
    const run = firstRun(res?.body as TextBody);
    expect(run).toMatchObject({ text: 'Ir → sala', font: 'Rubik', fontSym: 'Wingdings' });
    expect(/[\uF000-\uF0FF]/.test(run.text)).toBe(false);
    expect(res?.raw['txBody/a:sym']).toContain('\uF0E0');
    expect(res?.raster).toBeUndefined();
    const w = sctx.file.ctx.warnings.list.find((x) => x.code === 'text.symbolFont');
    expect(w).toMatchObject({ objectId: 'teste.s256/2', data: { mapped: 1, unmapped: [] } });
  });

  it('Webdings como fonte latina sem mapeamento → texto intacto + candidato a raster (symbolFont) + text.symbolFont', async () => {
    const rPr =
      '<a:rPr lang="pt-BR" sz="2800" b="1"><a:latin typeface="Webdings" panose="05030102010509060703" pitchFamily="18" charset="2"/></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Nível 9', rPr))));
    const res = convert(sctx);
    expect(firstRun(res?.body as TextBody).text).toBe('Nível 9');
    expect(res?.raster).toBe('symbolFont');
    expect(res?.lost).toContain('a:sym');
    expect(res?.lost.filter((l) => l.startsWith('raster:'))).toEqual([]);
    expect(sctx.file.ctx.warnings.list.map((w) => w.code)).toEqual(['text.symbolFont']);
  });

  it('a:sym sem caracteres da área privada (":(" literal) não gera aviso', async () => {
    const rPr = '<a:rPr lang="pt-BR"><a:sym typeface="Wingdings" charset="2"/></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r(':( texto', rPr))));
    expect(firstRun(body(sctx)).text).toBe(':( texto');
    expect(sctx.file.ctx.warnings.list).toEqual([]);
  });

  it('tabelas: Wingdings (AutoCorreção e marcadores do Word) e Symbol (gregas)', () => {
    expect(symbolFontKind('Wingdings')).toBe('wingdings');
    expect(symbolFontKind('Fonte Qualquer', '2')).toBe('other');
    expect(symbolFontKind('Rubik', '-79')).toBeNull();
    expect(mapSymbolCode('wingdings', 0xe0)).toBe('→');
    expect(mapSymbolCode('wingdings', 0xdf)).toBe('←');
    expect(mapSymbolCode('wingdings', 0x4a)).toBe('☺');
    expect(mapSymbolCode('wingdings', 0xfc)).toBe('✓');
    expect(mapSymbolCode('webdings', 0x61)).toBeNull();
    expect(convertSymbolText('apb', 'symbol', 'all').text).toBe('απβ');
    expect(convertSymbolText('x\uF0E0', 'wingdings', 'pua')).toEqual({ text: 'x→', mapped: 1, unmapped: [] });
    // Toda tabela usa só o plano básico (não muda deslocamentos UTF-16 dos alvos por caractere).
    for (let c = 0; c < 256; c++) {
      for (const k of ['wingdings', 'symbol'] as const) {
        const m = mapSymbolCode(k, c);
        if (m !== null) expect(m.length).toBe(1);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Texto plano e links
// ---------------------------------------------------------------------------

describe('texto plano e links de trecho', () => {
  it('plainText: parágrafos com \\n, a:br = \\n; undefined = ""', async () => {
    const sctx = await slideWith(sp(BODY_PR + p(r('a') + '<a:br><a:rPr/></a:br>' + r('b')) + p(r('#1.2.3.4'))));
    expect(plainText(txBodyOf(sctx))).toBe('a\nb\n#1.2.3.4');
    expect(plainTextOf(undefined)).toBe('');
    expect(plainText(undefined)).toBe('');
  });

  it('links de trecho (clique e hover) delegam a convertHyperlink (T05); trecho sem link não ganha link', async () => {
    const rPr =
      '<a:rPr lang="pt-BR"><a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/>' +
      '<a:hlinkMouseOver r:id="" action="ppaction://hlinkshowjump?jump=previousslide"/></a:rPr>';
    const sctx = await slideWith(sp(BODY_PR + p(r('Próximo', rPr) + r(' fim'))));
    const res = convert(sctx);
    const [linked, plain] = res?.body.paragraphs[0]?.runs ?? [];
    expect(linked?.link).toEqual({ click: [{ do: 'next' }], hover: [{ do: 'prev' }] });
    expect(linked).toMatchObject({ color: '#0563C1', underline: 'sng' });
    expect(plain?.link).toBeUndefined();
    expect(plain?.underline).toBeUndefined();
    expect(plain?.color).toBe('#000000');
    expectValid(res?.body as TextBody);
  });

  it('link de clique sai como no PowerPoint: cor hlink do tema + sublinhado, por cima da cor própria', async () => {
    const next = (inner = ''): string =>
      `<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide">${inner}</a:hlinkClick>`;
    const white = '<a:solidFill><a:schemeClr val="bg1"/></a:solidFill>';
    const useText =
      '<a:extLst><a:ext uri="{A12FA001-AC4F-418D-AE19-62706E023703}">' +
      '<ahyp:hlinkClr xmlns:ahyp="http://schemas.microsoft.com/office/drawing/2018/hyperlinkcolor" val="tx"/></a:ext></a:extLst>';
    const grad =
      '<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst>' +
      '<a:lin ang="0" scaled="0"/></a:gradFill>';
    const rp = (inner: string, attrs = ''): string => `<a:rPr lang="pt-BR"${attrs}>${inner}</a:rPr>`;
    const sctx = await slideWith(
      sp(
        BODY_PR +
          p(
            r('cor explícita', rp(white + next())) +
              r('usa a cor do texto', rp('<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>' + next(useText))) +
              r('duplo', rp(white + next(), ' u="dbl"')) +
              r(
                'só hover',
                rp(white + '<a:hlinkMouseOver r:id="" action="ppaction://hlinkshowjump?jump=previousslide"/>'),
              ) +
              r('sem destino', rp(white + '<a:hlinkClick r:id=""/>')) +
              r('gradiente', rp(grad + next())),
          ),
      ) + sp(BODY_PR + p(r('herdada', rp(next()))), { id: 3, style: true }),
    );
    const runs = body(sctx, 0).paragraphs[0]?.runs ?? [];
    const look = (x: Run | undefined) => ({ color: x?.color, underline: x?.underline, fill: x?.fill?.type });
    expect(runs.map(look)).toEqual([
      { color: '#0563C1', underline: 'sng', fill: undefined }, // bg1 explícito perde para o hlink
      { color: '#FF0000', underline: 'sng', fill: undefined }, // ahyp:hlinkClr="tx": mantém a cor
      { color: '#0563C1', underline: 'dbl', fill: undefined }, // sublinhado próprio fica
      { color: '#FFFFFF', underline: undefined, fill: undefined }, // só hover: sem aparência de link
      { color: '#FFFFFF', underline: undefined, fill: undefined }, // hlinkClick sem destino
      { color: '#FF0000', underline: 'sng', fill: 'gradient' }, // gradiente fica (cor = 1ª parada)
    ]);
    // Branco herdado do fontRef (a caixa de fala) também vira hlink.
    expect(firstRun(body(sctx, 1))).toMatchObject({ color: '#0563C1', underline: 'sng' });
    expectValid(body(sctx, 0));
  });
});
