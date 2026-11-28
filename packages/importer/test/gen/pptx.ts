/**
 * Gerador de `.pptx` SINTÉTICO (F7, I1 — PLANO_F7: "para os testes de todas as tarefas da F7 e para o roteiro do
 * amigo"): N slides com texto, imagens GERADAS (PNG válido, pixels de um RNG com semente), hyperlinks (próximo,
 * salto para slide, URL), ação de macro (resolvida por um perfil SINTÉTICO), transições, animações (entrada
 * "esmaecer"), áudio embutido (WAV), seções e slides ocultos; e uma pasta de dados sintética (`Icones/*.png` para a
 * tabela de imagens do perfil). Nada de conteúdo real dos jogos (CLAUDE.md #3): textos, nomes e imagens inventados.
 *
 * Determinístico: a mesma `seed` dá os mesmos bytes (o ZIP também: data fixa nas entradas).
 *
 * Dono: I1 (F7). Uso: `generatePptx({ slides: 40, seed: 7 })` → `bytes` (escreva num arquivo temporário ou use
 * `bufferByteSource`/`Blob`).
 */
import { assertValidProfile, type MacroRuleProfile } from '@vnbobo/format';
import { strToU8, zipSync, zlibSync, type Zippable } from 'fflate';

const NS = {
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
  mc: 'http://schemas.openxmlformats.org/markup-compatibility/2006',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
  rels: 'http://schemas.openxmlformats.org/package/2006/relationships',
};
const XMLNS = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}" xmlns:p14="${NS.p14}" xmlns:mc="${NS.mc}"`;
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const REL_MEDIA = 'http://schemas.microsoft.com/office/2007/relationships/media';
const EMU = 12700;

/** RNG com semente (mulberry32): os bytes gerados são reproduzíveis. */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Mídia gerada
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const p of parts) for (const b of p) c = (CRC_TABLE[(c ^ b) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function u32be(n: number): Uint8Array {
  return new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const t = strToU8(type);
  return concat([u32be(data.length), t, data, u32be(crc32([t, data]))]);
}

/** PNG RGB 8 bits VÁLIDO (CRC e zlib corretos), `w`×`h`, pixels do RNG. */
export function pngImage(w: number, h: number, rng: () => number): Uint8Array {
  const raw = new Uint8Array((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0; // filtro "nenhum"
    for (let i = 1; i <= w * 3; i++) raw[row + i] = Math.floor(rng() * 256);
  }
  const ihdr = concat([u32be(w), u32be(h), new Uint8Array([8, 2, 0, 0, 0])]);
  return concat([
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlibSync(raw, { level: 1 })),
    pngChunk('IEND', new Uint8Array(0)),
  ]);
}

/** WAV PCM 8 bits mono com `bytes` amostras do RNG (≈ `bytes` + 44). */
export function wavAudio(bytes: number, rng: () => number): Uint8Array {
  const out = new Uint8Array(44 + bytes);
  const dv = new DataView(out.buffer);
  out.set(strToU8('RIFF'), 0);
  dv.setUint32(4, 36 + bytes, true);
  out.set(strToU8('WAVEfmt '), 8);
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true); // PCM
  dv.setUint16(22, 1, true); // mono
  dv.setUint32(24, 8000, true);
  dv.setUint32(28, 8000, true);
  dv.setUint16(32, 1, true);
  dv.setUint16(34, 8, true);
  out.set(strToU8('data'), 36);
  dv.setUint32(40, bytes, true);
  for (let i = 0; i < bytes; i++) out[44 + i] = Math.floor(rng() * 256);
  return out;
}

// ---------------------------------------------------------------------------
// Pacote
// ---------------------------------------------------------------------------

export interface GenOptions {
  /** Semente do RNG (padrão 1). */
  seed?: number;
  /** Slides (padrão 12). */
  slides?: number;
  /** Uma imagem ÚNICA a cada N slides (padrão 1 = todos; 0 = nenhuma). */
  imageEvery?: number;
  /** Lado das imagens geradas em px (padrão 64×48). */
  imageSize?: { w: number; h: number };
  /** Uma imagem COMPARTILHADA por todos os slides (dedupe por hash). Padrão true. */
  sharedImage?: boolean;
  /** Áudio embutido a cada N slides (padrão 5; 0 = nenhum). */
  audioEvery?: number;
  /** Tamanho de cada áudio (padrão 4 KiB). */
  audioBytes?: number;
  /** Botão com macro (`Avancar`, do perfil sintético) a cada N slides (padrão 3; 0 = nenhum). */
  macroEvery?: number;
  /** Hyperlink de URL a cada N slides (padrão 4; 0 = nenhum). */
  urlEvery?: number;
  /** Seções (padrão 2; 0 = sem seções). */
  sections?: number;
  /** Slides OCULTOS (posição 1-based). Um oculto alcançável por salto fica; o resto é rascunho. */
  hidden?: number[];
  /** Transição "esmaecer" (padrão true). */
  transitions?: boolean;
  /** Entrada "esmaecer" no título (padrão true). */
  animations?: boolean;
  /** Nível de compressão da mídia no ZIP (padrão 0 = armazenar, como o PowerPoint faz com PNG/MP3). */
  mediaLevel?: 0 | 1 | 6 | 9;
}

export interface GeneratedPptx {
  bytes: Uint8Array;
  slides: number;
  /** Partes de mídia distintas (imagens + áudio) e seus bytes. */
  mediaParts: number;
  mediaBytes: number;
  /** Maior parte de mídia (bytes). */
  largestMedia: number;
}

const rels = (items: [string, string, string, boolean?][]): string =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="${NS.rels}">${items
    .map(
      ([id, type, target, ext]) =>
        `<Relationship Id="${id}" Type="${type.includes('://') ? type : `${REL}/${type}`}" Target="${target}"${ext ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')}</Relationships>`;

const THEME = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme ${XMLNS} name="Sintetico"><a:themeElements><a:clrScheme name="S"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F2937"/></a:dk2><a:lt2><a:srgbClr val="F3F4F6"/></a:lt2><a:accent1><a:srgbClr val="2563EB"/></a:accent1><a:accent2><a:srgbClr val="DC2626"/></a:accent2><a:accent3><a:srgbClr val="16A34A"/></a:accent3><a:accent4><a:srgbClr val="CA8A04"/></a:accent4><a:accent5><a:srgbClr val="9333EA"/></a:accent5><a:accent6><a:srgbClr val="0891B2"/></a:accent6><a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme><a:fontScheme name="F"><a:majorFont><a:latin typeface="Arial"/></a:majorFont><a:minorFont><a:latin typeface="Arial"/></a:minorFont></a:fontScheme><a:fmtScheme name="M"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;

const xfrm = (x: number, y: number, w: number, h: number): string =>
  `<a:xfrm><a:off x="${x * EMU}" y="${y * EMU}"/><a:ext cx="${w * EMU}" cy="${h * EMU}"/></a:xfrm>`;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function textBox(id: number, name: string, text: string, y: number, click = ''): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${click}</p:cNvPr><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(40, y, 600, 60)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="pt-BR" sz="2400"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

function button(id: number, name: string, click: string, x: number): string {
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}">${click}</p:cNvPr><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(x, 300, 120, 40)}<a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="pt-BR" sz="1600"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>${esc(name)}</a:t></a:r></a:p></p:txBody></p:sp>`;
}

function picture(id: number, name: string, rid: string, x: number, y: number): string {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="${name}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(x, y, 160, 120)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

function audio(id: number, linkRid: string, mediaRid: string, iconRid: string): string {
  return `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="Som ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr><a:audioFile r:link="${linkRid}"/><p:extLst><p:ext uri="{DAA4B4D4-6D76-4841-9C4A-5BF2E5B5B1E5}"><p14:media r:embed="${mediaRid}"/></p:ext></p:extLst></p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${iconRid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${xfrm(700, 20, 32, 32)}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
}

/** Entrada "esmaecer" (depois da anterior) no shape `spid`. */
function fadeIn(spid: number): string {
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst><p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" nodeType="afterEffect"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst><p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set><p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="500"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:animEffect></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

const WORDS = ['bolo', 'chuva', 'barco', 'lanterna', 'ponte', 'girafa', 'trem', 'janela', 'feira', 'cometa'];

/** Gera um `.pptx` sintético (ver o topo). */
export function generatePptx(o: GenOptions = {}): GeneratedPptx {
  const rng = seededRng(o.seed ?? 1);
  const n = Math.max(1, o.slides ?? 12);
  const imageEvery = o.imageEvery ?? 1;
  const audioEvery = o.audioEvery ?? 5;
  const macroEvery = o.macroEvery ?? 3;
  const urlEvery = o.urlEvery ?? 4;
  const sectionCount = Math.min(o.sections ?? 2, n);
  const hidden = new Set(o.hidden ?? []);
  const size = o.imageSize ?? { w: 64, h: 48 };
  const mediaLevel = o.mediaLevel ?? 0;
  const files: Zippable = {};
  const media = new Map<string, Uint8Array>();
  const putXml = (p: string, s: string): void => {
    files[p] = [strToU8(s), { level: 6, mtime: new Date('2026-10-17T00:00:00Z') }];
  };
  const putMedia = (p: string, b: Uint8Array): void => {
    media.set(p, b);
    files[p] = [b, { level: mediaLevel, mtime: new Date('2026-10-17T00:00:00Z') }];
  };

  const shared = o.sharedImage !== false ? pngImage(32, 32, seededRng((o.seed ?? 1) + 1000)) : undefined;
  if (shared) putMedia('ppt/media/compartilhada.png', shared);
  const icon = pngImage(8, 8, seededRng((o.seed ?? 1) + 2000));
  putMedia('ppt/media/icone-som.png', icon);

  const sldId = (i: number): number => 256 + i;
  for (let i = 1; i <= n; i++) {
    const r: [string, string, string, boolean?][] = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']];
    let shapes = textBox(2, 'Título', `Cena ${i}: ${WORDS[i % WORDS.length]} e ${WORDS[(i * 7) % WORDS.length]}`, 20);
    let nextId = 3;
    // próximo slide (hyperlink nativo) e, nos pares, salto para o 1º slide
    shapes += button(
      nextId++,
      'Seguir',
      '<a:hlinkClick r:id="" action="ppaction://hlinkshowjump?jump=nextslide"/>',
      40,
    );
    if (i % 2 === 0) {
      r.push(['rId2', 'slide', 'slide1.xml']);
      shapes += button(
        nextId++,
        'Voltar ao começo',
        '<a:hlinkClick r:id="rId2" action="ppaction://hlinksldjump"/>',
        180,
      );
    }
    if (urlEvery && i % urlEvery === 0) {
      r.push(['rId3', 'hyperlink', 'https://example.com/vnbobo', true]);
      shapes += textBox(nextId++, 'Link', 'Saiba mais', 380, '<a:hlinkClick r:id="rId3"/>');
    }
    if (macroEvery && i % macroEvery === 0)
      shapes += button(nextId++, 'Avançar', '<a:hlinkClick r:id="" action="ppaction://macro?name=Avancar"/>', 320);
    if (imageEvery && i % imageEvery === 0) {
      const part = `ppt/media/imagem${i}.png`;
      putMedia(part, pngImage(size.w, size.h, rng));
      r.push(['rId4', 'image', `../media/imagem${i}.png`]);
      shapes += picture(nextId++, `Imagem ${i}`, 'rId4', 500, 120);
    }
    if (shared) {
      r.push(['rId5', 'image', '../media/compartilhada.png']);
      shapes += picture(nextId++, 'Selo', 'rId5', 660, 300);
    }
    if (audioEvery && i % audioEvery === 0) {
      const part = `ppt/media/som${i}.wav`;
      putMedia(part, wavAudio(o.audioBytes ?? 4096, rng));
      r.push(['rId6', 'audio', `../media/som${i}.wav`], ['rId7', REL_MEDIA, `../media/som${i}.wav`]);
      r.push(['rId8', 'image', '../media/icone-som.png']);
      shapes += audio(nextId++, 'rId6', 'rId7', 'rId8');
    }
    const transition = o.transitions === false ? '' : '<p:transition spd="med"><p:fade/></p:transition>';
    const timing = o.animations === false ? '' : fadeIn(2);
    putXml(
      `ppt/slides/slide${i}.xml`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld ${XMLNS}${hidden.has(i) ? ' show="0"' : ''}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transition}${timing}</p:sld>`,
    );
    putXml(`ppt/slides/_rels/slide${i}.xml.rels`, rels(r));
  }

  const per = sectionCount ? Math.ceil(n / sectionCount) : 0;
  const sectionXml = sectionCount
    ? `<p:extLst><p:ext uri="{521415D9-36F7-43E2-AB2F-B90AF26B5E84}"><p14:sectionLst>${Array.from(
        { length: sectionCount },
        (_, s) =>
          `<p14:section name="Parte ${s + 1}" id="{0000000${s}-0000-4000-8000-000000000000}"><p14:sldIdLst>${Array.from(
            { length: Math.max(0, Math.min(per, n - s * per)) },
            (_, k) => `<p14:sldId id="${sldId(s * per + k + 1)}"/>`,
          ).join('')}</p14:sldIdLst></p14:section>`,
      ).join('')}</p14:sectionLst></p:ext></p:extLst>`
    : '';
  putXml(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="${NS.ct}"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="wav" ContentType="audio/wav"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/></Types>`,
  );
  putXml('_rels/.rels', rels([['rId1', 'officeDocument', 'ppt/presentation.xml']]));
  putXml(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation ${XMLNS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${Array.from(
      { length: n },
      (_, i) => `<p:sldId id="${sldId(i + 1)}" r:id="rId${100 + i}"/>`,
    ).join(
      '',
    )}</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/></a:defRPr></a:lvl1pPr></p:defaultTextStyle>${sectionXml}</p:presentation>`,
  );
  putXml(
    'ppt/_rels/presentation.xml.rels',
    rels([
      ['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'],
      ['rId2', 'presProps', 'presProps.xml'],
      ['rId3', 'theme', 'theme/theme1.xml'],
      ...Array.from({ length: n }, (_, i): [string, string, string] => [
        `rId${100 + i}`,
        'slide',
        `slides/slide${i + 1}.xml`,
      ]),
    ]),
  );
  putXml(
    'ppt/presProps.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentationPr ${XMLNS}><p:showPr showNarration="1"><p:sldAll/></p:showPr></p:presentationPr>`,
  );
  putXml(
    'ppt/slideMasters/slideMaster1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldMaster ${XMLNS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId2"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>`,
  );
  putXml(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    rels([
      ['rId1', 'theme', '../theme/theme1.xml'],
      ['rId2', 'slideLayout', '../slideLayouts/slideLayout1.xml'],
    ]),
  );
  putXml(
    'ppt/slideLayouts/slideLayout1.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldLayout ${XMLNS} type="blank"><p:cSld name="Em branco"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld></p:sldLayout>`,
  );
  putXml(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    rels([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']]),
  );
  putXml('ppt/theme/theme1.xml', THEME);

  let mediaBytes = 0;
  let largestMedia = 0;
  for (const b of media.values()) {
    mediaBytes += b.length;
    largestMedia = Math.max(largestMedia, b.length);
  }
  return { bytes: zipSync(files), slides: n, mediaParts: media.size, mediaBytes, largestMedia };
}

/** Pasta de dados sintética: `Icones/<nome>.png` (para `params.data.imageTables`) e um arquivo ignorado. */
export function generateDataDir(seed = 1, icons = 6): Record<string, Uint8Array> {
  const rng = seededRng(seed + 3000);
  const out: Record<string, Uint8Array> = {};
  for (let i = 0; i < icons; i++) out[`Icones/${WORDS[i % WORDS.length]}${i}.png`] = pngImage(16, 16, rng);
  out['Leiame.txt'] = strToU8('pasta de dados sintética do gerador de testes da F7\n');
  return out;
}

/**
 * Perfil SINTÉTICO (validado pelo formato): a macro `Avancar` vira `next`; a tabela `icones` vem da pasta
 * `Icones/` da pasta de dados; o capítulo termina em loop.
 */
export function syntheticProfile(): MacroRuleProfile {
  return assertValidProfile({
    format: 'novelo-profile/1',
    id: 'sintetico',
    title: 'Sintético (gerador de testes da F7)',
    macros: [{ id: 'sint-avancar', macro: 'Avancar', actions: [{ do: 'next' }], category: 'nav' }],
    shapes: [],
    params: {
      onEnd: { '*': 'loop' },
      data: { tables: [], variables: [], ignore: ['Leiame.txt'], imageTables: [{ id: 'icones', dir: 'Icones' }] },
    },
  });
}
