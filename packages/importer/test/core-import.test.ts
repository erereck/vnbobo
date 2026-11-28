/**
 * IMPORTER-CORE (T02): pacote OPC, orquestração (`importProject`, `convertSlide`, `writeProject`).
 * Pacotes SINTÉTICOS montados em memória (fflate) e gravados numa pasta temporária; os
 * originais dos jogos só com `it.skipIf` (catálogo privado `local/games.json`, SOMENTE LEITURA).
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import {
  DEFAULT_PLAYER_SETTINGS,
  SYNTHETIC_SECTION_SLIDES,
  checkProjectIntegrity,
  forEachObject,
  serializeDocument,
  validateImportReport,
  validateProject,
  validateSectionFile,
  type AssetEntry,
  type Fill,
  type MacroRuleProfile,
  type SectionFile,
  type Slide,
} from '@vnbobo/format';
import { strToU8, zipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import {
  ImportValidationError,
  NS,
  PackageError,
  bufferByteSource,
  convertSlide,
  createFileContext,
  createImportContext,
  createSlideContext,
  dropUnreachableDrafts,
  importProject,
  loadBuiltinProfile,
  openPackage,
  openPackageFromSource,
  pruneAssets,
  type ImportHooks,
  type ImportOptions,
  type ImportResult,
  type ProjectDraft,
} from '../src/index.ts';
import { loadProfile } from './fixtures/profiles/index.ts';
import { XMLNS, fakeImportContext } from './support/context.ts';

// ---------------------------------------------------------------------------
// Pacote sintético
// ---------------------------------------------------------------------------

const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const rels = (items: [string, string, string, boolean?][]): string =>
  `<Relationships xmlns="${NS.pkgRels}">${items
    .map(
      ([id, type, target, ext]) =>
        `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')}</Relationships>`;

const THEME = `<a:theme ${XMLNS} name="T"><a:themeElements><a:clrScheme name="S"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="44546A"/></a:dk2><a:lt2><a:srgbClr val="E7E6E6"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2><a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4><a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6><a:hlink><a:srgbClr val="0563C1"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme><a:fontScheme name="F"><a:majorFont><a:latin typeface="Calibri Light"/></a:majorFont><a:minorFont><a:latin typeface="Calibri"/></a:minorFont></a:fontScheme><a:fmtScheme name="M"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

interface SynthSlide {
  sldId: number;
  hidden?: boolean;
  /** Conteúdo do `p:spTree` (depois do cabeçalho do grupo raiz). */
  shapes?: string;
  /** Depois do `p:spTree`, dentro de `p:cSld` (ex. `p:controls`). */
  cSldExtra?: string;
  rels?: [string, string, string, boolean?][];
}

interface SynthOptions {
  sections?: { name: string; ids: number[] }[];
  parts?: Record<string, Uint8Array>;
  embeddedFont?: boolean;
}

function buildPptx(slides: SynthSlide[], o: SynthOptions = {}): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const put = (p: string, s: string): void => {
    files[p] = strToU8(s);
  };
  put(
    '[Content_Types].xml',
    `<Types xmlns="${NS.contentTypes}"><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>`,
  );
  put('_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]));
  const sections = o.sections?.length
    ? `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst>${o.sections
        .map(
          (s, i) =>
            `<p14:section name="${s.name}" id="{0000000${i}-0000-0000-0000-000000000000}"><p14:sldIdLst>${s.ids.map((id) => `<p14:sldId id="${id}"/>`).join('')}</p14:sldIdLst></p14:section>`,
        )
        .join('')}</p14:sectionLst></p:ext></p:extLst>`
    : '';
  put(
    'ppt/presentation.xml',
    `<p:presentation ${XMLNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides
      .map((s, i) => `<p:sldId id="${s.sldId}" r:id="rId${100 + i}"/>`)
      .join('')}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/>${
      o.embeddedFont
        ? '<p:embeddedFontLst><p:embeddedFont><p:font typeface="X"/><p:regular r:id="rId9"/></p:embeddedFont></p:embeddedFontLst>'
        : ''
    }<p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle>${sections}</p:presentation>`,
  );
  put(
    'ppt/_rels/presentation.xml.rels',
    rels([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'presProps', 'presProps.xml'],
      ['rId3', 'theme', 'theme/theme1.xml'],
      ...(o.embeddedFont ? ([['rId9', 'font', 'fonts/font1.fntdata']] as [string, string, string][]) : []),
      ...slides.map((_s, i): [string, string, string] => [`rId${100 + i}`, 'slide', `slides/slide${i + 1}.xml`]),
    ]),
  );
  if (o.embeddedFont) files['ppt/fonts/font1.fntdata'] = new Uint8Array([1, 2, 3]);
  put(
    'ppt/presProps.xml',
    `<p:presentationPr ${XMLNS}><p:showPr loop="1" showNarration="1"><p:kiosk/><p:sldAll/></p:showPr></p:presentationPr>`,
  );
  put(
    'ppt/slideMasters/slideMaster1.xml',
    `<p:sldMaster ${XMLNS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree/></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:txStyles><p:otherStyle/></p:txStyles></p:sldMaster>`,
  );
  put(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    rels([
      ['rId1', 'theme', '../theme/theme1.xml'],
      ['rId2', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
    ]),
  );
  put('ppt/slideLayouts/slideLayout1.xml', `<p:sldLayout ${XMLNS}><p:cSld><p:spTree/></p:cSld></p:sldLayout>`);
  put(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
  );
  put('ppt/theme/theme1.xml', THEME);
  slides.forEach((s, i) => {
    put(
      `ppt/slides/slide${i + 1}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${XMLNS}${s.hidden ? ' show="0"' : ''}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${s.shapes ?? ''}</p:spTree>${s.cSldExtra ?? ''}</p:cSld><mc:AlternateContent><mc:Choice Requires="p14"><p:transition p14:dur="0" advClick="0" advTm="0"/></mc:Choice><mc:Fallback><p:transition advClick="0" advTm="0"/></mc:Fallback></mc:AlternateContent></p:sld>`,
    );
    put(
      `ppt/slides/_rels/slide${i + 1}.xml.rels`,
      rels([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ...(s.rels ?? [])]),
    );
  });
  Object.assign(files, o.parts ?? {});
  return zipSync(files);
}

const tmp = mkdtempSync(join(tmpdir(), 'vnbobo-t02-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let fileSeq = 0;
function writePptx(bytes: Uint8Array, name = `teste${++fileSeq}.pptx`): string {
  const dir = join(tmp, `src${fileSeq}`);
  mkdirSync(dir, { recursive: true });
  const p = join(dir, name);
  writeFileSync(p, bytes);
  return p;
}

const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]): number[] => [
  ...u32(data.length),
  ...[...type].map((c) => c.charCodeAt(0)),
  ...data,
  0,
  0,
  0,
  0,
];
const PNG = new Uint8Array([
  0x89,
  0x50,
  0x4e,
  0x47,
  0x0d,
  0x0a,
  0x1a,
  0x0a,
  ...chunk('IHDR', [...u32(8), ...u32(8), 8, 6, 0, 0, 0]),
  ...chunk('IEND', []),
]);

const xfrm = (x: number, y: number, w: number, h: number): string =>
  `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm>`;
const box = (id: number, name: string): string =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(0, 0, 127000, 127000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></p:spPr></p:sp>`;
const pic = (id: number, rid: string): string =>
  `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Imagem ${id}"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(0, 0, 127000, 127000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

/** Perfil de teste sem regras (independe do trabalho em andamento de T05). */
function profile(params: MacroRuleProfile['params'] = { onEnd: { '*': 'loop' } }): MacroRuleProfile {
  return { ...loadBuiltinProfile('generic'), id: 'teste', macros: [], shapes: [], params: params ?? {} };
}

function options(
  files: { chapter: string; file: string; title?: string }[],
  extra: Partial<ImportOptions> = {},
): ImportOptions {
  return {
    projectId: 'teste',
    title: 'Teste',
    sources: files,
    outDir: join(tmp, 'out-nao-usado'),
    profile: profile(),
    write: false,
    now: () => new Date('2026-10-12T12:00:00.000Z'),
    ...extra,
  };
}

// ---------------------------------------------------------------------------
// openPackage
// ---------------------------------------------------------------------------

describe('openPackage', () => {
  it('apresentação: sldIds na ordem, ocultos, seções, quiosque/loop, defaultTextStyle, mestres, fontes embutidas', async () => {
    const bytes = buildPptx([{ sldId: 300, hidden: true }, { sldId: 256 }, { sldId: 257 }], {
      sections: [
        { name: 'Secreto', ids: [300] },
        { name: 'Ch 3 - Parte 1', ids: [256, 257] },
      ],
      embeddedFont: true,
    });
    const pkg = await openPackageFromSource(bufferByteSource(bytes), 'x.pptm');
    const p = pkg.presentation;
    expect(p.slideSize).toEqual({ cx: 12192000, cy: 6858000 });
    expect(p.slides).toEqual([
      { index: 1, sldId: 300, part: 'ppt/slides/slide1.xml', hidden: true, section: 'Secreto', sectionIndex: 0 },
      {
        index: 2,
        sldId: 256,
        part: 'ppt/slides/slide2.xml',
        hidden: false,
        section: 'Ch 3 - Parte 1',
        sectionIndex: 1,
      },
      {
        index: 3,
        sldId: 257,
        part: 'ppt/slides/slide3.xml',
        hidden: false,
        section: 'Ch 3 - Parte 1',
        sectionIndex: 1,
      },
    ]);
    // W19 (PPTX-05): com o GUID da seção (o Zoom de Seção cita a seção por ele)
    expect(p.sections).toEqual([
      { name: 'Secreto', sldIds: [300], id: '{00000000-0000-0000-0000-000000000000}' },
      { name: 'Ch 3 - Parte 1', sldIds: [256, 257], id: '{00000001-0000-0000-0000-000000000000}' },
    ]);
    expect(p).toMatchObject({
      kiosk: true,
      loop: true,
      masterParts: ['ppt/slideMasters/slideMaster1.xml'],
      embeddedFonts: ['ppt/fonts/font1.fntdata'],
    });
    expect(p.defaultTextStyle?.local).toBe('defaultTextStyle');
    expect(pkg.fileName).toBe('x.pptm');
    expect(pkg.contentType('ppt/presentation.xml')).toContain('presentation.main+xml');
    expect(pkg.contentType('ppt/media/a.png')).toBe('image/png');
    const slideRels = await pkg.rels('ppt/slides/slide2.xml');
    expect(slideRels.get('rId1')).toMatchObject({
      type: 'slideLayout',
      target: 'ppt/slideLayouts/slideLayout1.xml',
      external: false,
    });
    expect((await pkg.rels('ppt/slideLayouts/slideLayout1.xml')).get('rId1')?.target).toBe(
      'ppt/slideMasters/slideMaster1.xml',
    );
    expect(await pkg.rels('ppt/theme/theme1.xml')).toEqual(new Map());
    expect(pkg.listParts()).toContain('ppt/theme/theme1.xml');
    await expect(pkg.read('ppt/nao-existe.xml')).rejects.toBeInstanceOf(PackageError);
    expect(await pkg.xml('ppt/presentation.xml')).toBe(await pkg.xml('ppt/presentation.xml')); // cache
    await pkg.close();
  });

  it('abre arquivo do disco SOMENTE para leitura (bytes não mudam)', async () => {
    const path = writePptx(buildPptx([{ sldId: 256 }]));
    const before = readFileSync(path);
    const pkg = await openPackage(path);
    expect(pkg.presentation.slides).toHaveLength(1);
    expect(pkg.bytes).toBe(before.length);
    await pkg.close();
    expect(readFileSync(path).equals(before)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// importProject
// ---------------------------------------------------------------------------

describe('importProject', () => {
  it('arquivo sem seções → seções sintéticas de SYNTHETIC_SECTION_SLIDES; Chapter.onEnd do perfil (armadilha 5)', async () => {
    const n = SYNTHETIC_SECTION_SLIDES + 1;
    const path = writePptx(buildPptx(Array.from({ length: n }, (_v, i) => ({ sldId: 256 + i, shapes: box(2, 'B') }))));
    const r = await importProject(options([{ chapter: 'cap1', file: path, title: 'Capítulo 1' }]));
    const ch = r.project.chapters[0];
    expect(ch).toMatchObject({ id: 'cap1', title: 'Capítulo 1', start: 'cap1.s256', onEnd: 'loop' });
    expect(ch?.sections.map((s) => [s.id, s.title, s.slides.length, s.file])).toEqual([
      ['parte-1', 'Parte 1', SYNTHETIC_SECTION_SLIDES, 'chapters/cap1/parte-1.json'],
      ['parte-2', 'Parte 2', 1, 'chapters/cap1/parte-2.json'],
    ]);
    expect(r.sections.map((f) => f.slides.length)).toEqual([SYNTHETIC_SECTION_SLIDES, 1]);
    expect(r.sections[0]?.slides[0]).toMatchObject({
      id: 'cap1.s256',
      hidden: false,
      origin: { file: expect.stringMatching(/^teste\d+\.pptx$/), index: 1, sldId: 256, layout: 'slideLayout1.xml' },
      background: { type: 'solid', color: '#FFFFFF' },
      advance: { onClick: false },
    });
    expect(r.project.import).toMatchObject({
      profile: 'teste',
      sources: [{ chapter: 'cap1', file: expect.not.stringContaining('/') }],
    });
    expect(r.project.player.kiosk).toBe(true);
  });

  it('seções do PowerPoint viram slugs; ocultos em Section.hidden; início = 1º visível; launcher pelo perfil', async () => {
    const menu = writePptx(buildPptx([{ sldId: 256, shapes: box(2, 'Logo') }]));
    const ep = writePptx(
      buildPptx([{ sldId: 300, hidden: true }, { sldId: 256 }, { sldId: 257 }], {
        sections: [
          { name: 'Secreto', ids: [300] },
          { name: 'Ch 3 - Parte 1', ids: [256, 257] },
        ],
      }),
    );
    const r = await importProject(
      options(
        [
          { chapter: 'ep3', file: ep },
          { chapter: 'menu', file: menu },
        ],
        { profile: profile({ chapterKind: { menu: 'launcher' }, onEnd: { menu: 'endShow' } }), keepDrafts: true },
      ),
    );
    const [ep3, m] = r.project.chapters;
    expect(ep3?.sections).toEqual([
      {
        id: 'secreto',
        title: 'Secreto',
        file: 'chapters/ep3/secreto.json',
        slides: ['ep3.s300'],
        hidden: ['ep3.s300'],
      },
      {
        id: 'ch-3-parte-1',
        title: 'Ch 3 - Parte 1',
        file: 'chapters/ep3/ch-3-parte-1.json',
        slides: ['ep3.s256', 'ep3.s257'],
      },
    ]);
    expect(ep3?.start).toBe('ep3.s256');
    expect(ep3?.onEnd).toBeUndefined();
    expect(m).toMatchObject({ kind: 'launcher', onEnd: 'endShow', start: 'menu.s256' });
    expect(r.project.start).toBe('menu.s256'); // o launcher abre o jogo
  });

  it('ImportContext.deferred roda NA ORDEM (inclusive passos agendados por passos), antes de zonas/limpeza/validação', async () => {
    const path = writePptx(
      buildPptx([
        { sldId: 256, shapes: box(2, 'A') },
        { sldId: 257, hidden: true },
      ]),
    );
    const order: string[] = [];
    const r = await importProject(options([{ chapter: 'ep1', file: path }]), {
      onContext: (ctx) => {
        ctx.defer('primeiro', (draft) => {
          order.push(`primeiro:${draft.sections.flatMap((f) => f.slides).length}`);
          ctx.defer('agendado-no-meio', () => order.push('agendado-no-meio'));
        });
        ctx.defer('segundo', (draft) => {
          order.push('segundo');
          const s = draft.sections[0]?.slides[0] as Slide;
          s.objects[0]!.identity = 'ep1:A';
          s.bgm = null;
        });
      },
    });
    expect(order).toEqual(['primeiro:2', 'segundo', 'agendado-no-meio']);
    const first = r.sections[0]?.slides[0];
    expect(first?.objects[0]?.identity).toBe('ep1:A');
    expect(first?.bgm).toBeNull(); // zonas de música não sobrescrevem o que um passo definiu
  });

  it('projeto inválido NUNCA é gravado: ImportValidationError (validação depois dos passos)', async () => {
    const path = writePptx(buildPptx([{ sldId: 256, shapes: box(2, 'A') }]));
    const outDir = join(tmp, 'out-invalido');
    const run = importProject(options([{ chapter: 'ep1', file: path }], { write: true, outDir }), {
      onContext: (ctx) =>
        ctx.defer('quebra', (draft) => {
          const s = draft.sections[0]?.slides[0] as Slide;
          s.objects[0]!.on = { click: [{ do: 'goto', slide: 'ep1.s999' }] };
        }),
    });
    await expect(run).rejects.toBeInstanceOf(ImportValidationError);
    await run.catch((e: ImportValidationError) => {
      expect(e.issues.some((i) => i.message.includes('ep1.s999'))).toBe(true);
      expect(e.result.project.id).toBe('teste');
    });
    expect(existsSync(outDir)).toBe(false);
  });

  it('ActiveX TextBox → control textInput + variável declarada; mídia registrada uma vez por hash', async () => {
    const controls = `<p:controls><mc:AlternateContent><mc:Choice xmlns:v="urn:schemas-microsoft-com:vml" Requires="v"><p:control spid="1026" name="TextBox1" r:id="rId5" imgW="1" imgH="1"/></mc:Choice><mc:Fallback><p:control name="TextBox1" r:id="rId5" imgW="1" imgH="1"><p:pic><p:nvPicPr><p:cNvPr id="3" name="TextBox1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(0, 0, 254000, 127000)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic></p:control></mc:Fallback></mc:AlternateContent></p:controls>`;
    const path = writePptx(
      buildPptx(
        [
          {
            sldId: 256,
            shapes: pic(2, 'rId2'),
            cSldExtra: controls,
            rels: [
              ['rId2', 'image', '../media/image1.png'],
              ['rId5', 'control', '../activeX/activeX1.xml'],
            ],
          },
          { sldId: 257, shapes: pic(2, 'rId2'), rels: [['rId2', 'image', '../media/image1.png']] },
        ],
        {
          parts: {
            'ppt/media/image1.png': PNG,
            'ppt/activeX/activeX1.xml': strToU8(
              `<ax:ocx xmlns:ax="${NS.ax}" ax:classid="{8BD21D10-EC42-11CE-9E0D-00AA006002F3}"/>`,
            ),
          },
        },
      ),
    );
    const r = await importProject(options([{ chapter: 'ep3', file: path }]));
    const objs = r.sections[0]?.slides[0]?.objects ?? [];
    expect(objs.map((o) => [o.id, o.kind])).toEqual([
      ['ep3.s256/2', 'image'],
      ['ep3.s256/1026', 'control'],
    ]);
    // O nome da variável é convenção do perfil (T05: `<capítulo>_<nome>`); ela PRECISA existir.
    const control = objs[1];
    const variable =
      control?.kind === 'control' && control.control.type === 'textInput' ? control.control.variable : '';
    expect(variable).toMatch(/TextBox1$/);
    expect(r.project.variables).toContainEqual(
      expect.objectContaining({ name: variable, type: 'string', initial: '', scope: 'chapter', chapter: 'ep3' }),
    );
    const assets = Object.values(r.project.assets);
    expect(assets).toHaveLength(1);
    expect(assets[0]?.origin).toEqual([{ file: expect.stringMatching(/\.pptx$/), part: 'ppt/media/image1.png' }]);
    // 10×10 pt nos dois slides; a pré-visualização do controle (20×10 pt) usa a mesma imagem.
    expect(assets[0]?.displayMax).toEqual({ w: 20, h: 10 });
  });

  it('grava com serializeDocument; a data só no import/report.json; limpa só o gerado (patches/ intactos)', async () => {
    const path = writePptx(
      buildPptx([{ sldId: 256, shapes: pic(2, 'rId2'), rels: [['rId2', 'image', '../media/image1.png']] }], {
        parts: { 'ppt/media/image1.png': PNG },
      }),
    );
    const outDir = join(tmp, 'out-ok');
    mkdirSync(join(outDir, 'patches'), { recursive: true });
    writeFileSync(join(outDir, 'patches', 'meu.json'), '{"x":1}');
    mkdirSync(join(outDir, 'chapters', 'velho'), { recursive: true });
    writeFileSync(join(outDir, 'chapters', 'velho', 'lixo.json'), '{}');
    const r = await importProject(options([{ chapter: 'ep1', file: path }], { write: true, outDir }));
    const projectJson = readFileSync(join(outDir, 'project.json'), 'utf8');
    expect(projectJson).toBe(serializeDocument(r.project));
    expect(projectJson).not.toMatch(/generatedAt|importedAt|2026-10-12T12/);
    const section = readFileSync(join(outDir, 'chapters', 'ep1', 'parte-1.json'), 'utf8');
    expect(section).toBe(serializeDocument(r.sections[0]));
    const report = JSON.parse(readFileSync(join(outDir, 'import', 'report.json'), 'utf8'));
    expect(report.generatedAt).toBe('2026-10-12T12:00:00.000Z');
    expect(validateImportReport(report).ok).toBe(true);
    expect(existsSync(join(outDir, 'import', 'report.html'))).toBe(true);
    const [id, entry] = Object.entries(r.project.assets)[0] ?? [];
    expect(readFileSync(join(outDir, entry?.file ?? 'x')).equals(Buffer.from(PNG))).toBe(true);
    expect(entry?.file).toBe(`assets/${id}.png`);
    expect(readFileSync(join(outDir, 'patches', 'meu.json'), 'utf8')).toBe('{"x":1}');
    expect(existsSync(join(outDir, 'chapters', 'velho'))).toBe(false);
  });

  it('recusa outDir que contém o original (somente leitura)', async () => {
    const path = writePptx(buildPptx([{ sldId: 256 }]));
    await expect(
      importProject(options([{ chapter: 'ep1', file: path }], { write: true, outDir: resolve(path, '..') })),
    ).rejects.toThrow(/somente leitura|pasta do original/);
  });

  it('recusa outDir DENTRO da pasta do original ou ligado à pasta Data (igual, dentro ou contendo); nada é criado', async () => {
    const path = writePptx(buildPptx([{ sldId: 256 }]));
    const gameDir = dirname(path);
    const projectDir = join(tmp, 'projeto-com-data');
    const dataDir = join(projectDir, 'Data');
    mkdirSync(dataDir, { recursive: true });
    const cases: { outDir: string; dataDir?: string; why: RegExp }[] = [
      { outDir: join(gameDir, 'vnbobo-out'), why: /pasta do original/ },
      { outDir: join(gameDir, 'Data'), why: /pasta do original/ },
      { outDir: join(gameDir, 'a', 'b', '..', 'c'), why: /pasta do original/ },
      { outDir: dataDir, dataDir, why: /pasta de dados/ },
      { outDir: join(dataDir, 'sub'), dataDir, why: /pasta de dados/ },
      { outDir: projectDir, dataDir, why: /contém a pasta de dados/ },
    ];
    for (const c of cases) {
      const run = importProject(
        options([{ chapter: 'ep1', file: path }], {
          write: true,
          outDir: c.outDir,
          ...(c.dataDir ? { dataDir: c.dataDir } : {}),
        }),
      );
      await expect(run, c.outDir).rejects.toThrow(c.why);
      await expect(run).rejects.toThrow(/somente leitura/);
    }
    for (const c of cases.slice(0, 3)) expect(existsSync(c.outDir), c.outDir).toBe(false);
    expect(existsSync(join(dataDir, 'sub'))).toBe(false);
    // Junção/link para a pasta do jogo: o caminho canônico (realpath) denuncia.
    const link = join(tmp, 'atalho-para-o-jogo');
    let linked = false;
    try {
      symlinkSync(gameDir, link, 'junction');
      linked = true;
    } catch {
      // sem permissão para criar o link neste sistema: o resto do teste vale
    }
    if (linked) {
      await expect(
        importProject(options([{ chapter: 'ep1', file: path }], { write: true, outDir: join(link, 'saida') })),
      ).rejects.toThrow(/pasta do original/);
      expect(existsSync(join(gameDir, 'saida'))).toBe(false);
    }
    // Pasta irmã (fora da pasta do original e da Data) continua aceita.
    await importProject(
      options([{ chapter: 'ep1', file: path }], { write: true, outDir: join(tmp, 'irmao-ok'), dataDir }),
    );
    expect(existsSync(join(tmp, 'irmao-ok', 'project.json'))).toBe(true);
  });

  it('seções com NOME REPETIDO continuam separadas e na ordem do PowerPoint (slugs únicos)', async () => {
    const path = writePptx(
      buildPptx([{ sldId: 256 }, { sldId: 257 }, { sldId: 258 }], {
        sections: [
          { name: 'Parte', ids: [256] },
          { name: 'Meio', ids: [257] },
          { name: 'Parte', ids: [258] },
        ],
      }),
    );
    const r = await importProject(options([{ chapter: 'ep1', file: path }]));
    expect(r.project.chapters[0]?.sections.map((s) => [s.id, s.title, s.slides])).toEqual([
      ['parte', 'Parte', ['ep1.s256']],
      ['meio', 'Meio', ['ep1.s257']],
      ['parte-2', 'Parte', ['ep1.s258']],
    ]);
    expect(r.sections.flatMap((f) => f.slides.map((s) => s.id))).toEqual(['ep1.s256', 'ep1.s257', 'ep1.s258']);
    expect(r.sections.flatMap((f) => f.slides.map((s) => s.origin?.section))).toEqual(['Parte', 'Meio', 'Parte']);
  });

  it('com only: referência a slide/capítulo não importado vira AVISO no relatório (project.integrity + caminho), não some', async () => {
    const path = writePptx(
      buildPptx([
        { sldId: 256, shapes: box(2, 'A') },
        { sldId: 257, shapes: box(2, 'B') },
      ]),
    );
    const other = writePptx(buildPptx([{ sldId: 256, shapes: box(2, 'C') }]));
    const linkTo = (target: string) => (ctx: Parameters<NonNullable<ImportHooks['onContext']>>[0]) =>
      ctx.defer('link', (draft) => {
        const s = draft.sections[0]?.slides[0] as Slide;
        s.objects[0]!.on = {
          click: [
            { do: 'goto', slide: target },
            { do: 'startChapter', chapter: 'ep2', mode: 'start' },
          ],
        };
      });
    const r = await importProject(
      options(
        [
          { chapter: 'ep1', file: path },
          { chapter: 'ep2', file: other },
        ],
        { only: { ep1: [1] } },
      ),
      { onContext: linkTo('ep1.s257') },
    );
    expect(r.sections.flatMap((f) => f.slides.map((s) => s.id))).toEqual(['ep1.s256']);
    const w = r.report.warnings.filter((x) => x.code === 'project.integrity');
    expect(w.every((x) => x.severity === 'warn')).toBe(true);
    const at = { chapter: 'ep1', slideId: 'ep1.s256', objectId: 'ep1.s256/2' };
    expect(w).toEqual([
      expect.objectContaining({
        ...at,
        message: expect.stringContaining('ep1.s257'),
        data: { path: expect.stringContaining('ep1.s256') },
      }),
      // Capítulo das fontes deixado de fora pelo `only` (ex. launcher → ep2): idem.
      expect.objectContaining({ ...at, message: expect.stringContaining('capítulo inexistente: ep2') }),
    ]);
    expect(validateImportReport(r.report).ok).toBe(true);
    // Sem `only`, a mesma referência pendente é ERRO (projeto não é gravado).
    await expect(
      importProject(options([{ chapter: 'ep1', file: path }]), { onContext: linkTo('ep1.s999') }),
    ).rejects.toBeInstanceOf(ImportValidationError);
  });

  it('anotações: com caminho local saem (privacy.altText); com URL ficam', async () => {
    const notes = (text: string): Uint8Array =>
      strToU8(
        `<p:notes ${XMLNS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="N"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>`,
      );
    const path = writePptx(
      buildPptx(
        [
          { sldId: 256, rels: [['rId7', 'notesSlide', '../notesSlides/notesSlide1.xml']] },
          { sldId: 257, rels: [['rId7', 'notesSlide', '../notesSlides/notesSlide2.xml']] },
        ],
        {
          parts: {
            'ppt/notesSlides/notesSlide1.xml': notes('veja https://example.com/a/b'),
            'ppt/notesSlides/notesSlide2.xml': notes('C:\\Users\\fulano\\roteiro.txt'),
          },
        },
      ),
    );
    const r = await importProject(options([{ chapter: 'ep1', file: path }]));
    const [a, b] = r.sections.flatMap((f) => f.slides);
    expect(a?.notes).toBe('veja https://example.com/a/b');
    expect(b?.notes).toBeUndefined();
    expect(r.report.warnings.filter((w) => w.code === 'privacy.altText').map((w) => w.slideId)).toEqual(['ep1.s257']);
  });
});

describe('pruneAssets', () => {
  const entry = (id: string): AssetEntry => ({
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: 1,
    originalName: `${id}.png`,
    origin: [{ file: 'x.pptx', part: `ppt/media/${id}.png` }],
  });
  const ids = ['aaaaaaaaaaaaaaa1', 'aaaaaaaaaaaaaaa2', 'aaaaaaaaaaaaaaa3', 'aaaaaaaaaaaaaaa4'] as const;
  const draft = (extra: Partial<Slide> = {}): ProjectDraft => ({
    project: {
      format: 'novelo/1',
      id: 't',
      title: 't',
      stage: { w: 960, h: 540 },
      start: 'ep1.s1',
      chapters: [],
      variables: [],
      tables: [{ id: 'cartas', file: 'data/cartas.json' }],
      tracks: [],
      characters: [{ id: 'c', name: 'C', icon: ids[3] }],
      fonts: { substitutions: {} },
      player: DEFAULT_PLAYER_SETTINGS,
      assets: Object.fromEntries(ids.map((id) => [id, entry(id)])),
    },
    sections: [
      {
        format: 'novelo/1',
        chapter: 'ep1',
        section: 'a',
        slides: [
          {
            id: 'ep1.s1',
            hidden: false,
            background: { type: 'image', image: { asset: ids[0] }, mode: 'stretch' },
            objects: [],
            advance: { onClick: false },
            ...extra,
          },
        ],
      },
    ],
  });

  it('tabelas citam assets pelo ID literal: ficam; só o que nada cita sai (com tabelas presentes)', () => {
    const d = draft();
    const tables = {
      cartas: [
        { nome: 'x', image: ids[1] },
        { nome: 'y', outra: 'não é asset' },
      ],
    };
    expect(pruneAssets(d, tables)).toBe(1);
    expect(Object.keys(d.project.assets).sort()).toEqual([ids[0], ids[1], ids[3]]);
  });

  it('setImage com assetExpr (ID calculado em runtime) desliga a poda', () => {
    const d = draft({
      onEnter: [{ do: 'setImage', target: 'ep1.s1/2', assetExpr: '"aaaaaaaaaaaaaaa" & 3' }],
    });
    expect(pruneAssets(d, {})).toBe(0);
    expect(Object.keys(d.project.assets)).toHaveLength(4);
  });
});

describe('dropUnreachableDrafts (privacidade)', () => {
  const slide = (id: string, hidden: boolean, extra: Partial<Slide> = {}): Slide => ({
    id,
    hidden,
    background: { type: 'none' },
    objects: [],
    advance: { onClick: false },
    ...extra,
  });
  const draftOf = (slides: Slide[]): ProjectDraft => {
    const file: SectionFile = { format: 'novelo/1', chapter: 'ep1', section: 'a', slides };
    return {
      sections: [file],
      project: {
        format: 'novelo/1',
        id: 't',
        title: 't',
        stage: { w: 960, h: 540 },
        start: 'ep1.s1',
        chapters: [
          {
            id: 'ep1',
            title: 'ep1',
            start: 'ep1.s1',
            sections: [
              {
                id: 'a',
                title: 'a',
                file: 'chapters/ep1/a.json',
                slides: slides.map((s) => s.id),
                hidden: slides.filter((s) => s.hidden).map((s) => s.id),
              },
            ],
          },
        ],
        variables: [],
        tables: [],
        tracks: [],
        characters: [],
        fonts: { substitutions: {} },
        player: {
          kiosk: true,
          dialogueTapAdvance: true,
          typewriterSpeed: 1,
          pauseEverywhere: true,
          saveSlots: 3,
          autosave: true,
          orientation: 'landscape',
          minTouchPx: 44,
          reduceFlashes: false,
          storyMode: false,
        },
        assets: {},
      },
    };
  };

  it('oculto sem referência sai; referenciado (e o oculto vizinho, por next/prev) fica', () => {
    const draft = draftOf([
      slide('ep1.s1', false, {
        advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'goto', slide: 'ep1.s3' }] },
      }),
      slide('ep1.s2', false),
      slide('ep1.s3', true),
      slide('ep1.s4', true),
      slide('ep1.s5', false),
      slide('ep1.s6', true),
      slide('ep1.s7', false),
      slide('ep1.s8', true),
      slide('ep1.s9', true),
    ]);
    const ctx = fakeImportContext();
    expect(dropUnreachableDrafts(draft, ctx)).toBe(3);
    expect(draft.sections[0]?.slides.map((s) => s.id)).toEqual([
      'ep1.s1',
      'ep1.s2',
      'ep1.s3',
      'ep1.s4',
      'ep1.s5',
      'ep1.s7',
    ]);
    expect(draft.project.chapters[0]?.sections[0]?.hidden).toEqual(['ep1.s3', 'ep1.s4']);
    expect(ctx.warnings.list.map((w) => w.slideId)).toEqual(['ep1.s6', 'ep1.s8', 'ep1.s9']);
  });

  it('conservador: capítulo com ação unsupported (macro não resolvida) mantém todos os ocultos', () => {
    const draft = draftOf([
      slide('ep1.s1', false, { onEnter: [{ do: 'unsupported', macro: 'GoToSlideX', reason: 'teste' }] }),
      slide('ep1.s2', true),
    ]);
    expect(dropUnreachableDrafts(draft, fakeImportContext())).toBe(0);
    expect(draft.sections[0]?.slides).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Originais (catálogo privado; SOMENTE LEITURA) — números do censo
// ---------------------------------------------------------------------------

const CATALOG = resolve(import.meta.dirname, '../../../local/games.json');
interface CatalogSource {
  chapter: string;
  title?: string;
  file: string;
}
interface CatalogGame {
  title: string;
  profile: string;
  dataDir?: string;
  sources: CatalogSource[];
}
const catalog: Record<string, CatalogGame> = Object.fromEntries(
  Object.entries<CatalogGame>(existsSync(CATALOG) ? JSON.parse(readFileSync(CATALOG, 'utf8')) : {}).filter(
    ([k, g]) => !k.startsWith('$') && Array.isArray(g?.sources),
  ),
);
const allSources = Object.values(catalog).flatMap((g) => g.sources);
const hasOriginals = allSources.length > 0 && allSources.every((s) => existsSync(s.file));

/** Censo (`local/analise/relatorios/census_tabelas.md`): slides, ocultos, seções, sp, pic, grpSp, cxnSp. */
const CENSUS: Record<string, [number, number, number, number, number, number, number]> = {
  menu: [5, 0, 0, 39, 15, 6, 0],
  ep1: [1071, 49, 8, 7352, 3876, 972, 88],
  ep2: [1125, 4, 8, 6831, 6722, 1415, 1],
  ep3: [272, 6, 2, 1677, 2034, 272, 0],
  salve: [821, 4, 11, 5136, 2323, 136, 0],
  cap1: [1046, 4, 0, 3535, 6654, 152, 0],
};

interface MoreCounts {
  /** `p:pic` com preenchimento próprio → `ImageObject.fill` (PLANO_F0 T02: 9 ep1 + 45 ep2). */
  picFill: number;
  /** Ladrilhos resolvidos em pt: fundo + forma (image_fx "tile fill") + trecho de texto ("a:blipFill text"). */
  tiles: number;
  /** Objetos de mídia (pic_kind: pôster de áudio + de vídeo). */
  media: number;
  /** `p:sp useBgFill="1"` (contagem no XML bruto de `local/extract`): preenchidos com o fundo do slide. */
  useBgFill: number;
  /** Avisos `image.wdpIgnored` (image_fx "a14:imgLayer"). */
  wdp: number;
  /** Avisos `image.disguisedFormat` (tabela bmp: ".png" que são BMP). */
  disguised: number;
  /** Avisos `effect.3d` (shape_effect "sp3d"). */
  sp3d: number;
}

/** Mais números do censo, por capítulo (totais: 54 / 92 / 31 / 83 / 2 628 / 41 / 2 686). */
const CENSUS_MORE: Record<string, MoreCounts> = {
  menu: { picFill: 0, tiles: 3, media: 2, useBgFill: 0, wdp: 3, disguised: 0, sp3d: 0 },
  ep1: { picFill: 9, tiles: 27, media: 8, useBgFill: 55, wdp: 836, disguised: 4, sp3d: 2042 },
  ep2: { picFill: 45, tiles: 56, media: 2, useBgFill: 18, wdp: 856, disguised: 34, sp3d: 631 },
  ep3: { picFill: 0, tiles: 2, media: 1, useBgFill: 10, wdp: 80, disguised: 1, sp3d: 7 },
  salve: { picFill: 0, tiles: 4, media: 3, useBgFill: 0, wdp: 256, disguised: 2, sp3d: 6 },
  cap1: { picFill: 0, tiles: 0, media: 15, useBgFill: 0, wdp: 597, disguised: 0, sp3d: 0 },
};

const isTile = (f: Fill | undefined): boolean => f?.type === 'image' && f.mode === 'tile';

interface BareConversion {
  /** ObjectId → elemento de origem (`sp`, `pic`, `grpSp`, `cxnSp`, `control`). */
  ids: Map<string, string>;
  more: MoreCounts;
  /** `useBgFill` cujo preenchimento NÃO é o fundo do slide (tipo/asset diferente) ou ficou aproximado. */
  useBgWrong: string[];
}

/**
 * Converte TODOS os slides de um original com o perfil VAZIO (sem regras de shape/macro NEM
 * parâmetros — os passos de projeto do T05 guiados por `params` também removem shapes técnicos):
 * o que sobra é só a conversão do CORE.
 */
async function convertBare(source: CatalogSource, game: CatalogGame): Promise<BareConversion> {
  const real = loadProfile(game.profile, dirname(CATALOG));
  const bare: MacroRuleProfile = { ...real, macros: [], shapes: [], params: {} };
  const ctx = createImportContext({
    projectId: 'censo',
    title: 'censo',
    sources: [source],
    outDir: join(tmp, 'nao-gravado'),
    profile: bare,
    write: false,
  });
  const pkg = await openPackage(source.file);
  const ids = new Map<string, string>();
  const more: MoreCounts = { picFill: 0, tiles: 0, media: 0, useBgFill: 0, wdp: 0, disguised: 0, sp3d: 0 };
  const useBgWrong: string[] = [];
  try {
    const file = await createFileContext(ctx, source, pkg);
    for (const entry of pkg.presentation.slides) {
      const slide = await convertSlide(await createSlideContext(file, entry));
      const bg = slide.background;
      if (isTile(bg)) more.tiles++;
      forEachObject(slide.objects, (o) => {
        ids.set(o.id, o.origin?.element ?? '?');
        const useBg = o.origin?.raw?.['p:sp@useBgFill'] !== undefined;
        if (o.kind === 'image' && o.fill) more.picFill++;
        if (o.kind === 'media') more.media++;
        if (o.kind !== 'shape') return;
        if (useBg) {
          more.useBgFill++;
          const same =
            o.fill.type === bg.type &&
            (o.fill.type !== 'image' || bg.type !== 'image' || o.fill.image.asset === bg.image.asset);
          if (!same || o.origin?.lost?.includes('useBgFill')) useBgWrong.push(o.id);
        } else if (isTile(o.fill)) more.tiles++;
        for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) if (isTile(r.fill)) more.tiles++;
      });
    }
  } finally {
    await pkg.close();
  }
  const count = (code: string): number => ctx.warnings.list.filter((w) => w.code === code).length;
  more.wdp = count('image.wdpIgnored');
  more.disguised = count('image.disguisedFormat');
  more.sp3d = count('effect.3d');
  return { ids, more, useBgWrong };
}

const ELEMENTS = ['sp', 'pic', 'grpSp', 'cxnSp'];
const countElements = (ids: ReadonlyMap<string, string>): number[] =>
  ELEMENTS.map((el) => [...ids.values()].filter((v) => v === el).length);

describe.skipIf(!hasOriginals)('originais (somente leitura, censo)', () => {
  it('openPackage: slides/ocultos/seções dos 6 arquivos = censo', { timeout: 120_000 }, async () => {
    for (const s of allSources) {
      const pkg = await openPackage(s.file);
      const p = pkg.presentation;
      const [slides, hidden, sections] = CENSUS[s.chapter] ?? [];
      expect([s.chapter, p.slides.length, p.slides.filter((e) => e.hidden).length, p.sections.length]).toEqual([
        s.chapter,
        slides,
        hidden,
        sections,
      ]);
      expect(p.kiosk && p.loop).toBe(true); // armadilha 5: loop forçado pelo quiosque em TODOS
      await pkg.close();
    }
  });

  it(
    'perfil VAZIO: sp/pic/grpSp/cxnSp, fill de p:pic, ladrilhos, mídia, useBgFill e avisos = censo nos 6; com o perfil, todo removido tem cleanup.removed próprio',
    { timeout: 300_000 },
    async () => {
      const totals: MoreCounts = { picFill: 0, tiles: 0, media: 0, useBgFill: 0, wdp: 0, disguised: 0, sp3d: 0 };
      for (const [, game] of Object.entries(catalog)) {
        const real = loadProfile(game.profile, dirname(CATALOG));
        for (const s of game.sources) {
          const bare = await convertBare(s, game);
          expect([s.chapter, ...countElements(bare.ids)]).toEqual([s.chapter, ...(CENSUS[s.chapter] ?? []).slice(3)]);
          expect([s.chapter, bare.more]).toEqual([s.chapter, CENSUS_MORE[s.chapter]]);
          // Toda forma `useBgFill` mostra o FUNDO do slide (mesmo tipo/asset), exata (sem rotação nos jogos).
          expect([s.chapter, bare.useBgWrong]).toEqual([s.chapter, []]);
          for (const k of Object.keys(totals) as (keyof MoreCounts)[]) totals[k] += bare.more[k];

          // Com o perfil real (capítulo sozinho: referências a outros capítulos podem invalidar;
          // só interessam os objetos), cada objeto que sumiu tem o PRÓPRIO aviso `cleanup.removed`.
          let ruled: ImportResult;
          try {
            ruled = await importProject({
              projectId: 'censo',
              title: 'censo',
              sources: [s],
              outDir: join(tmp, 'nao-gravado'),
              profile: real,
              write: false,
              keepDrafts: true,
              ...(game.dataDir ? { dataDir: game.dataDir } : {}),
            });
          } catch (e) {
            if (!(e instanceof ImportValidationError)) throw e;
            ruled = e.result;
          }
          const kept = new Set<string>();
          for (const f of ruled.sections) for (const sl of f.slides) forEachObject(sl.objects, (o) => kept.add(o.id));
          const reported = new Set(
            ruled.report.warnings.filter((w) => w.code === 'cleanup.removed').map((w) => w.objectId),
          );
          const removed = [...bare.ids.keys()].filter((id) => !kept.has(id));
          expect([s.chapter, removed.filter((id) => !reported.has(id))]).toEqual([s.chapter, []]);
        }
      }
      if (Object.keys(catalog).length === 3)
        expect(totals).toEqual({
          picFill: 54,
          tiles: 92,
          media: 31,
          useBgFill: 83,
          wdp: 2628,
          disguised: 41,
          sp3d: 2686,
        });
    },
  );

  it(
    'importProject do ep3 (write) passa em validateProject + validateSectionFile + checkProjectIntegrity',
    { timeout: 300_000 },
    async () => {
      const game = Object.values(catalog).find((g) => g.sources.some((s) => s.chapter === 'ep3')) as CatalogGame;
      const src = game.sources.find((s) => s.chapter === 'ep3') as CatalogSource;
      const outDir = join(tmp, 'ep3');
      const r = await importProject({
        projectId: 'subteste',
        title: game.title,
        sources: [src],
        outDir,
        profile: loadProfile(game.profile, dirname(CATALOG)),
        ...(game.dataDir ? { dataDir: game.dataDir } : {}),
        write: true,
      });
      // Relê do DISCO (o que foi gravado) e valida.
      const project = JSON.parse(readFileSync(join(outDir, 'project.json'), 'utf8'));
      expect(validateProject(project).ok).toBe(true);
      const files = project.chapters.flatMap((c: { sections: { file: string }[] }) =>
        c.sections.map((s) => JSON.parse(readFileSync(join(outDir, s.file), 'utf8')) as SectionFile),
      );
      for (const f of files) expect(validateSectionFile(f).ok).toBe(true);
      expect(checkProjectIntegrity(project, files).filter((i) => i.severity === 'error')).toEqual([]);
      for (const a of Object.values<{ file: string }>(project.assets))
        expect(existsSync(join(outDir, a.file))).toBe(true);
      const [slides, hidden, sections] = CENSUS['ep3'] ?? [];
      const all = files.flatMap((f: SectionFile) => f.slides);
      expect([all.length, all.filter((s: Slide) => s.hidden).length, project.chapters[0]?.sections.length]).toEqual([
        slides,
        hidden,
        sections,
      ]);
      // Contagens EXATAS: o gravado = a conversão do CORE (perfil vazio, = censo) menos os objetos que
      // o perfil removeu — cada um com o próprio `cleanup.removed`; nenhum objeto a mais.
      const bare = await convertBare(src, game);
      expect(countElements(bare.ids)).toEqual((CENSUS['ep3'] ?? []).slice(3));
      const written = new Map<string, string>();
      for (const f of files)
        for (const s of f.slides) forEachObject(s.objects, (o) => written.set(o.id, o.origin?.element ?? '?'));
      expect([...written].filter(([id, el]) => bare.ids.get(id) !== el)).toEqual([]);
      const reported = new Set(r.report.warnings.filter((w) => w.code === 'cleanup.removed').map((w) => w.objectId));
      const missing = [...bare.ids.keys()].filter((id) => !written.has(id));
      expect(missing.filter((id) => !reported.has(id))).toEqual([]);
      expect(countElements(written)).toEqual(
        ELEMENTS.map(
          (el, i) => ((CENSUS['ep3'] ?? [])[3 + i] ?? 0) - missing.filter((id) => bare.ids.get(id) === el).length,
        ),
      );
    },
  );
});
