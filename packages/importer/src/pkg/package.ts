/**
 * Pacote OPC (.pptx/.pptm/.ppsm): partes, content types, relações, apresentação.
 * Dono: agente IMPORTER-CORE. Usa `zip.ts` e `xml.ts` (prontos).
 *
 * SOMENTE LEITURA: o pacote é lido de uma `ByteSource` (Node: `fileByteSource`, modo `'r'`; navegador:
 * `blobByteSource`) e nada é gravado.
 * Memória: o ZIP é lido por acesso aleatório; partes XML analisadas ficam em cache, exceto
 * slides/anotações (lidos uma vez por importação), que passam por um cache pequeno (LRU).
 *
 * PURO (F7, I1): `openPackage(caminho)` (Node) mora na entrada Node (`import.ts`) e é reexportado pelo barril.
 */
import { NS, attr, child, children, parseXml, type XElement } from './xml.ts';
import { ZipReader, relsPartOf, resolvePartTarget, type ByteSource } from './zip-core.ts';

/** Relação resolvida. `type` é o sufixo do URI (`slide`, `slideLayout`, `image`, `hyperlink`, `media`, `audio`, `video`, `vbaProject`, `control`…). */
export interface Relationship {
  id: string;
  type: string;
  /** URI completo do tipo. */
  typeUri: string;
  /** Parte resolvida (`ppt/media/image1.png`) ou URL externa. */
  target: string;
  external: boolean;
}

export type Relationships = ReadonlyMap<string, Relationship>;

/** Entrada de slide na ordem da apresentação. */
export interface SlideEntry {
  /** Posição 1-based CONTANDO ocultos (= número de slide do VBA). */
  index: number;
  sldId: number;
  part: string;
  hidden: boolean;
  /** Nome da seção do PowerPoint, se houver. */
  section?: string;
  /**
   * Índice (0-based) da seção em `PresentationInfo.sections`. O PowerPoint aceita seções com
   * NOMES REPETIDOS: agrupar pelo nome fundiria seções e reordenaria slides — agrupe por aqui.
   */
  sectionIndex?: number;
}

export interface PresentationInfo {
  /** Tamanho do slide em EMU (12192000 × 6858000 nos 3 jogos). */
  slideSize: { cx: number; cy: number };
  slides: SlideEntry[];
  /** W19 (PPTX-05): `id` = o GUID da seção (`p14:section@id`), que o Zoom de Seção cita (`sectionId`). */
  sections: { name: string; sldIds: number[]; id?: string }[];
  /**
   * W19 (PPTX-10): apresentações personalizadas (`p:custShowLst/p:custShow`: Apresentação de Slides › Apresentação
   * Personalizada), com os slides na ORDEM da apresentação (pode repetir e pular). Ausente = nenhuma.
   */
  customShows?: { id: string; name: string; sldIds: number[] }[];
  /** `presProps showPr`: modo quiosque e loop. */
  kiosk: boolean;
  loop: boolean;
  /** `p:defaultTextStyle` de `presentation.xml`. */
  defaultTextStyle?: XElement;
  masterParts: string[];
  /** Partes de fonte embutidas (`ppt/fonts/*.fntdata`) — só para o relatório (NUNCA publicadas). */
  embeddedFonts: string[];
}

export interface OoxmlPackage {
  /** Nome do arquivo (sem caminho). */
  readonly fileName: string;
  readonly bytes: number;
  readonly presentation: PresentationInfo;
  has(part: string): boolean;
  listParts(): string[];
  read(part: string): Promise<Uint8Array>;
  /** Parte XML analisada (com cache). */
  xml(part: string): Promise<XElement>;
  /** Relações de uma parte (vazio se não houver `_rels`). */
  rels(part: string): Promise<Relationships>;
  contentType(part: string): string | undefined;
  close(): Promise<void>;
}

/** Erro de pacote (parte ausente, XML inválido) com o nome da parte. */
export class PackageError extends Error {
  override readonly name = 'PackageError';
  readonly part: string;
  constructor(part: string, message: string, options?: { cause?: unknown }) {
    super(`${part}: ${message}`, options);
    this.part = part;
  }
}

/** Tamanho do cache LRU de partes "de uso único" (slides, anotações). */
const TRANSIENT_CACHE_SIZE = 4;
const TRANSIENT_PART_RE = /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/;

/** Nome do arquivo sem o caminho (`C:/x/Jogo (3).pptm` → `Jogo (3).pptm`). */
export function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * Abre um pacote a partir de uma fonte de bytes (arquivo no Node, buffer em teste ou um `File`
 * no navegador — `blobByteSource`). `fileName` é só o nome (sem caminho), usado em `origin.file`.
 * Falha ao abrir FECHA a fonte (quem chama não precisa).
 */
export async function openPackageFromSource(src: ByteSource, fileName: string): Promise<OoxmlPackage> {
  try {
    return await openPackageUnchecked(src, fileName);
  } catch (e) {
    await src.close();
    throw e;
  }
}

async function openPackageUnchecked(src: ByteSource, fileName: string): Promise<OoxmlPackage> {
  const zip = await ZipReader.open(src);
  const xmlCache = new Map<string, XElement>();
  const transient = new Map<string, XElement>();
  const relsCache = new Map<string, Relationships>();

  const read = async (part: string): Promise<Uint8Array> => {
    if (!zip.has(part)) throw new PackageError(part, 'parte inexistente no pacote');
    return zip.read(part);
  };

  const xml = async (part: string): Promise<XElement> => {
    const cached = xmlCache.get(part) ?? transient.get(part);
    if (cached) return cached;
    const bytes = await read(part);
    let el: XElement;
    try {
      el = parseXml(bytes);
    } catch (e) {
      throw new PackageError(part, `XML inválido (${(e as Error).message})`, { cause: e });
    }
    if (TRANSIENT_PART_RE.test(part)) {
      transient.set(part, el);
      if (transient.size > TRANSIENT_CACHE_SIZE) transient.delete(transient.keys().next().value as string);
    } else xmlCache.set(part, el);
    return el;
  };

  const rels = async (part: string): Promise<Relationships> => {
    const cached = relsCache.get(part);
    if (cached) return cached;
    const rp = relsPartOf(part);
    const map = zip.has(rp) ? parseRelationships(part, await xml(rp)) : new Map<string, Relationship>();
    relsCache.set(part, map);
    return map;
  };

  // --- content types ------------------------------------------------------------------
  const defaults = new Map<string, string>();
  const overrides = new Map<string, string>();
  if (zip.has('[Content_Types].xml')) {
    const ct = await xml('[Content_Types].xml');
    for (const d of children(ct, NS.contentTypes, 'Default'))
      defaults.set((attr(d, 'Extension') ?? '').toLowerCase(), attr(d, 'ContentType') ?? '');
    for (const o of children(ct, NS.contentTypes, 'Override'))
      overrides.set((attr(o, 'PartName') ?? '').replace(/^\//, ''), attr(o, 'ContentType') ?? '');
  }
  const contentType = (part: string): string | undefined => {
    const o = overrides.get(part);
    if (o !== undefined) return o;
    const ext = part.includes('.') ? (part.split('.').pop() ?? '').toLowerCase() : '';
    return defaults.get(ext);
  };

  // --- apresentação ---------------------------------------------------------------------
  const rootRels = await rels('');
  const presPart =
    [...rootRels.values()].find((r) => r.type === 'officeDocument' && !r.external)?.target ?? 'ppt/presentation.xml';
  const presentation = await readPresentation(presPart, { xml, rels, read, has: (p) => zip.has(p) });

  const totalBytes = src.size;
  return {
    fileName,
    bytes: totalBytes,
    presentation,
    has: (part) => zip.has(part),
    listParts: () => zip.entries().map((e) => e.name),
    read,
    xml,
    rels,
    contentType,
    close: () => zip.close(),
  };
}

function parseRelationships(sourcePart: string, root: XElement): Map<string, Relationship> {
  const map = new Map<string, Relationship>();
  for (const r of children(root, NS.pkgRels, 'Relationship')) {
    const id = attr(r, 'Id') ?? '';
    const typeUri = attr(r, 'Type') ?? '';
    const external = attr(r, 'TargetMode') === 'External';
    const rawTarget = attr(r, 'Target') ?? '';
    // A parte de origem do pacote raiz é '' (`_rels/.rels`): os alvos são relativos à raiz.
    const target = external ? rawTarget : resolvePartTarget(sourcePart === '' ? '_' : sourcePart, rawTarget);
    map.set(id, { id, typeUri, type: typeUri.split('/').pop() ?? '', target, external });
  }
  return map;
}

interface PartReader {
  xml(part: string): Promise<XElement>;
  rels(part: string): Promise<Relationships>;
  read(part: string): Promise<Uint8Array>;
  has(part: string): boolean;
}

const latin1 = new TextDecoder('latin1');

/** `show="0"` no elemento raiz do slide, lendo só o começo do XML (sem analisar o slide inteiro). */
async function isHiddenSlide(reader: PartReader, part: string): Promise<boolean> {
  const bytes = await reader.read(part);
  const head = latin1.decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  const m = /<(?![?!])[^>]*>/.exec(head);
  if (!m) return false;
  return /\sshow\s*=\s*["'](0|false)["']/.test(m[0]);
}

async function readPresentation(presPart: string, reader: PartReader): Promise<PresentationInfo> {
  const pres = await reader.xml(presPart);
  const presRels = await reader.rels(presPart);
  const relTarget = (el: XElement | undefined): string | undefined => {
    const rid = attr(el, 'id', NS.r);
    const r = rid ? presRels.get(rid) : undefined;
    return r && !r.external ? r.target : undefined;
  };

  const sz = child(pres, NS.p, 'sldSz');
  const slideSize = { cx: Number(attr(sz, 'cx') ?? 12192000), cy: Number(attr(sz, 'cy') ?? 6858000) };

  // Seções (p14:sectionLst no extLst da apresentação).
  const sections: { name: string; sldIds: number[]; id?: string }[] = [];
  for (const ext of children(child(pres, NS.p, 'extLst'), NS.p, 'ext')) {
    for (const lst of children(ext, NS.p14, 'sectionLst')) {
      for (const s of children(lst, NS.p14, 'section')) {
        const ids = children(child(s, NS.p14, 'sldIdLst'), NS.p14, 'sldId').map((x) => Number(attr(x, 'id')));
        const id = attr(s, 'id');
        sections.push({
          name: attr(s, 'name') ?? '',
          sldIds: ids.filter((n) => Number.isFinite(n)),
          ...(id ? { id: id.toUpperCase() } : {}),
        });
      }
    }
  }
  const sectionOf = new Map<number, { name: string; index: number }>();
  sections.forEach((s, index) => {
    for (const id of s.sldIds) sectionOf.set(id, { name: s.name, index });
  });

  const slides: SlideEntry[] = [];
  let index = 0;
  for (const sid of children(child(pres, NS.p, 'sldIdLst'), NS.p, 'sldId')) {
    index++;
    const part = relTarget(sid);
    const sldId = Number(attr(sid, 'id'));
    if (!part || !Number.isFinite(sldId)) throw new PackageError(presPart, `sldId inválido na posição ${index}`);
    if (!reader.has(part)) throw new PackageError(part, `slide ${index} referenciado mas ausente`);
    const entry: SlideEntry = { index, sldId, part, hidden: await isHiddenSlide(reader, part) };
    const section = sectionOf.get(sldId);
    if (section !== undefined) {
      entry.section = section.name;
      entry.sectionIndex = section.index;
    }
    slides.push(entry);
  }

  // W19 (PPTX-10): apresentações personalizadas — `p:sld r:id` cita a parte do slide (relação da apresentação)
  const sldIdByPart = new Map(slides.map((e) => [e.part, e.sldId] as const));
  const customShows: NonNullable<PresentationInfo['customShows']> = [];
  for (const cs of children(child(pres, NS.p, 'custShowLst'), NS.p, 'custShow')) {
    const id = attr(cs, 'id');
    if (id === undefined) continue;
    const sldIds = children(child(cs, NS.p, 'sldLst'), NS.p, 'sld')
      .map((x) => sldIdByPart.get(relTarget(x) ?? ''))
      .filter((n): n is number => n !== undefined);
    customShows.push({ id, name: attr(cs, 'name') ?? '', sldIds });
  }

  const masterParts = children(child(pres, NS.p, 'sldMasterIdLst'), NS.p, 'sldMasterId')
    .map(relTarget)
    .filter((p): p is string => !!p);

  const embeddedFonts: string[] = [];
  for (const ef of children(child(pres, NS.p, 'embeddedFontLst'), NS.p, 'embeddedFont')) {
    for (const face of ['regular', 'bold', 'italic', 'boldItalic']) {
      const t = relTarget(child(ef, NS.p, face));
      if (t && !embeddedFonts.includes(t)) embeddedFonts.push(t);
    }
  }

  let kiosk = false;
  let loop = false;
  const propsPart = [...presRels.values()].find((r) => r.type === 'presProps' && !r.external)?.target;
  if (propsPart && reader.has(propsPart)) {
    const showPr = child(await reader.xml(propsPart), NS.p, 'showPr');
    kiosk = !!child(showPr, NS.p, 'kiosk');
    const lv = attr(showPr, 'loop');
    loop = lv === '1' || lv === 'true';
  }

  const info: PresentationInfo = { slideSize, slides, sections, kiosk, loop, masterParts, embeddedFonts };
  if (customShows.length) info.customShows = customShows;
  const dts = child(pres, NS.p, 'defaultTextStyle');
  if (dts) info.defaultTextStyle = dts;
  return info;
}
