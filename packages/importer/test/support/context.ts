/**
 * Apoio de TESTE compartilhado pelos agentes do importador (dono: ARQUITETO de plantão; precisou de
 * algo novo? peça na sua seção do CONTRACT.md do importador — PLANO_F0 §1.6).
 *
 * Monta contextos (`ImportContext`, `FileContext`, `SlideContext`, `ShapeContext`) a partir de
 * XML SINTÉTICO em memória, com um tema Office padrão — sem depender de `openPackage`/`readTheme`
 * (que são do IMPORTER-CORE). Assim texto, timing e lógica podem ser testados em paralelo.
 *
 * NUNCA coloque conteúdo real dos jogos aqui (privacidade): escreva XML mínimo à mão.
 */
import { createHash } from 'node:crypto';
import {
  WARNING_CODES,
  assetIdFromDigestHex,
  objectId,
  slideId,
  type AssetEntry,
  type AssetId,
  type ChapterId,
  type FontUsage,
  type ImportWarning,
  type MacroUsage,
  type ObjectId,
  type SlideId,
} from '@vnbobo/format';
import { sniff } from '@vnbobo/assets/sniff';
import type {
  AssetRegistry,
  FileContext,
  FontCollector,
  ImportContext,
  ImportOptions,
  MacroCollector,
  ProjectPass,
  ShapeContext,
  ShapeInfo,
  SlideContext,
  WarningSink,
} from '../../src/context.ts';
import { createAssetRegistry } from '../../src/media/media.ts';
import { loadBuiltinProfile } from '../../src/profiles/index.ts';
import type { OoxmlPackage, PresentationInfo, Relationship, Relationships, SlideEntry } from '../../src/pkg/package.ts';
import { NS, attr, children, parseXml, type XElement } from '../../src/pkg/xml.ts';
import { relsPartOf, resolvePartTarget } from '../../src/pkg/zip.ts';
import type { Theme } from '../../src/theme/theme.ts';

/** Declarações de namespace para colar no elemento raiz de XML sintético. */
export const XMLNS = `xmlns:a="${NS.a}" xmlns:r="${NS.r}" xmlns:p="${NS.p}" xmlns:mc="${NS.mc}" xmlns:p14="${NS.p14}" xmlns:p159="${NS.p159}" xmlns:a14="${NS.a14}"`;

/** Envolve um `p:spTree` interno num slide completo. */
export function slideXml(spTreeInner: string, extra = ''): string {
  return `<p:sld ${XMLNS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${spTreeInner}</p:spTree></p:cSld>${extra}</p:sld>`;
}

/** Tema padrão do Office (2013+), suficiente para testes de cor e fonte. */
export function defaultTheme(): Theme {
  return {
    colors: {
      dk1: '000000',
      lt1: 'FFFFFF',
      dk2: '44546A',
      lt2: 'E7E6E6',
      accent1: '4472C4',
      accent2: 'ED7D31',
      accent3: 'A5A5A5',
      accent4: 'FFC000',
      accent5: '5B9BD5',
      accent6: '70AD47',
      hlink: '0563C1',
      folHlink: '954F72',
    },
    colorMap: {
      bg1: 'lt1',
      tx1: 'dk1',
      bg2: 'lt2',
      tx2: 'dk2',
      accent1: 'accent1',
      accent2: 'accent2',
      accent3: 'accent3',
      accent4: 'accent4',
      accent5: 'accent5',
      accent6: 'accent6',
      hlink: 'hlink',
      folHlink: 'folHlink',
    },
    fonts: { major: { latin: 'Calibri Light' }, minor: { latin: 'Calibri' } },
    fillStyles: [],
    bgFillStyles: [],
    lineStyles: [],
    effectStyles: [],
  };
}

export function memoryWarnings(): WarningSink & { list: ImportWarning[] } {
  const list: ImportWarning[] = [];
  return {
    list,
    add(code, message, where = {}) {
      list.push({ code, severity: WARNING_CODES[code].severity, message, ...where });
    },
  };
}

export function memoryAssets(): AssetRegistry {
  const entries: Record<AssetId, AssetEntry> = {};
  const bytes = new Map<AssetId, Uint8Array>();
  return {
    add(data, origin, originalName) {
      const id = assetIdFromDigestHex(createHash('sha256').update(data).digest('hex'));
      const existing = entries[id];
      if (existing) {
        existing.origin.push(origin);
        return id;
      }
      const s = sniff(data);
      entries[id] = {
        kind: s?.kind ?? 'other',
        mime: s?.mime ?? 'application/octet-stream',
        file: `assets/${id}.${s?.ext ?? 'bin'}`,
        bytes: data.length,
        originalName,
        origin: [origin],
      };
      bytes.set(id, data);
      return id;
    },
    noteDisplay(id, wPt, hPt) {
      const e = entries[id];
      if (!e) return;
      const prev = e.displayMax ?? { w: 0, h: 0 };
      e.displayMax = { w: Math.max(prev.w, wPt), h: Math.max(prev.h, hPt) };
    },
    get: (id) => entries[id],
    entries: () => entries,
    bytesOf(id) {
      const b = bytes.get(id);
      if (!b) throw new Error(`asset inexistente: ${id}`);
      return b;
    },
  };
}

function memoryFonts(): FontCollector {
  const map = new Map<string, FontUsage & { slideSet: Set<SlideId> }>();
  return {
    note(family, chars, slide) {
      const u = map.get(family) ?? { family, chars: 0, runs: 0, slides: 0, slideSet: new Set<SlideId>() };
      u.chars += chars;
      u.runs += 1;
      u.slideSet.add(slide);
      u.slides = u.slideSet.size;
      map.set(family, u);
    },
    has: (family) => map.has(family),
    usage: () => [...map.values()].map(({ slideSet, ...u }) => (void slideSet, u)),
  };
}

function memoryMacros(): MacroCollector {
  const map = new Map<string, MacroUsage>();
  return {
    note(u) {
      const key = `${u.chapter}|${u.trigger}|${u.macro}`;
      const cur = map.get(key) ?? { ...u, count: 0, resolved: 0, rules: [] };
      cur.count++;
      if (u.resolved) cur.resolved++;
      if (u.rule && !cur.rules.includes(u.rule)) cur.rules.push(u.rule);
      if (u.resolved && u.rule) cur.byRule = { ...cur.byRule, [u.rule]: (cur.byRule?.[u.rule] ?? 0) + 1 };
      map.set(key, cur);
    },
    list: () => [...map.values()],
  };
}

/**
 * `ImportContext` de teste. Os assets usam o registro REAL (`createAssetRegistry` do T02: dedupe por
 * SHA-256, `sniff`, dimensões/DPI/alfa dos cabeçalhos, `image.disguisedFormat`) — ladrilhos e
 * `displayMax` saem como na importação de verdade (pedido 1 do T02 / 4 do T03, fim da onda 1).
 * `memoryAssets()` continua disponível para quem quiser o registro mínimo.
 */
export function fakeImportContext(options: Partial<ImportOptions> = {}): ImportContext {
  const warnings = memoryWarnings();
  const deferred: { label: string; pass: ProjectPass }[] = [];
  return {
    defer: (label, pass) => {
      deferred.push({ label, pass });
    },
    deferred,
    options: {
      projectId: 'teste',
      title: 'Teste',
      sources: [],
      outDir: '',
      profile: loadBuiltinProfile('generic'),
      write: false,
      now: () => new Date('2026-10-12T00:00:00.000Z'),
      ...options,
    },
    warnings,
    assets: createAssetRegistry(warnings),
    fonts: memoryFonts(),
    macros: memoryMacros(),
    unresolved: [],
  };
}

function parseRels(sourcePart: string, xml: string): Relationships {
  const map = new Map<string, Relationship>();
  for (const r of children(parseXml(xml), NS.pkgRels, 'Relationship')) {
    const typeUri = attr(r, 'Type') ?? '';
    const external = attr(r, 'TargetMode') === 'External';
    const target = attr(r, 'Target') ?? '';
    map.set(attr(r, 'Id') ?? '', {
      id: attr(r, 'Id') ?? '',
      typeUri,
      type: typeUri.split('/').pop() ?? '',
      target: external ? target : resolvePartTarget(sourcePart, target),
      external,
    });
  }
  return map;
}

/** Pacote OPC em memória (partes XML como string, binárias como bytes). */
export function inMemoryPackage(
  parts: Record<string, string | Uint8Array>,
  presentation: Partial<PresentationInfo> = {},
  fileName = 'teste.pptx',
): OoxmlPackage {
  const enc = new TextEncoder();
  const cache = new Map<string, XElement>();
  const pres: PresentationInfo = {
    slideSize: { cx: 12192000, cy: 6858000 },
    slides: [],
    sections: [],
    kiosk: true,
    loop: true,
    masterParts: [],
    embeddedFonts: [],
    ...presentation,
  };
  const read = async (part: string): Promise<Uint8Array> => {
    const p = parts[part];
    if (p === undefined) throw new Error(`parte inexistente: ${part}`);
    return typeof p === 'string' ? enc.encode(p) : p;
  };
  return {
    fileName,
    bytes: 0,
    presentation: pres,
    has: (part) => part in parts,
    listParts: () => Object.keys(parts),
    read,
    async xml(part) {
      let x = cache.get(part);
      if (!x) {
        x = parseXml(await read(part));
        cache.set(part, x);
      }
      return x;
    },
    async rels(part) {
      const rp = relsPartOf(part);
      const p = parts[rp];
      return p === undefined ? new Map() : parseRels(part, typeof p === 'string' ? p : new TextDecoder().decode(p));
    },
    contentType: () => undefined,
    close: async () => {},
  };
}

export interface FakeSlideOptions {
  /** XML do slide (use `slideXml()`). */
  xml: string;
  /** Relações do slide: `[{ id: 'rId2', type: 'image', target: 'ppt/media/image1.png' }]`. */
  rels?: { id: string; type: string; target: string; external?: boolean }[];
  /** Partes extras do pacote (mídia etc.). */
  parts?: Record<string, string | Uint8Array>;
  layoutXml?: string;
  masterXml?: string;
  chapter?: ChapterId;
  index?: number;
  sldId?: number;
  hidden?: boolean;
  /** Outros slides do arquivo (para `$slide(N)`): índice 1-based → sldId. */
  otherSlides?: { index: number; sldId: number; hidden?: boolean }[];
  ctx?: ImportContext;
  theme?: Theme;
  vbaProcedures?: string[];
}

/** Monta um `SlideContext` completo a partir de XML sintético. */
export async function fakeSlideContext(o: FakeSlideOptions): Promise<SlideContext> {
  const chapter = o.chapter ?? 'teste';
  const index = o.index ?? 1;
  const sldId = o.sldId ?? 256;
  const slidePart = `ppt/slides/slide${index}.xml`;
  const layoutPart = 'ppt/slideLayouts/slideLayout1.xml';
  const masterPart = 'ppt/slideMasters/slideMaster1.xml';
  const entries: SlideEntry[] = [
    { index, sldId, part: slidePart, hidden: o.hidden ?? false },
    ...(o.otherSlides ?? []).map((s) => ({
      index: s.index,
      sldId: s.sldId,
      part: `ppt/slides/slide${s.index}.xml`,
      hidden: s.hidden ?? false,
    })),
  ].sort((a, b) => a.index - b.index);
  const relXml = `<Relationships xmlns="${NS.pkgRels}">${(o.rels ?? [])
    .map(
      (r) =>
        `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${r.type}" Target="${r.external ? r.target : `/${r.target}`}"${r.external ? ' TargetMode="External"' : ''}/>`,
    )
    .join('')}</Relationships>`;
  const pkg = inMemoryPackage(
    {
      [slidePart]: o.xml,
      [relsPartOf(slidePart)]: relXml,
      [layoutPart]: o.layoutXml ?? `<p:sldLayout ${XMLNS}><p:cSld><p:spTree/></p:cSld></p:sldLayout>`,
      [masterPart]: o.masterXml ?? `<p:sldMaster ${XMLNS}><p:cSld><p:spTree/></p:cSld><p:txStyles/></p:sldMaster>`,
      ...(o.parts ?? {}),
    },
    { slides: entries, masterParts: [masterPart] },
  );
  const ctx = o.ctx ?? fakeImportContext();
  const theme = o.theme ?? defaultTheme();
  const idOf = (e: SlideEntry): SlideId => slideId(chapter, e.sldId);
  const file: FileContext = {
    ctx,
    chapter,
    source: { chapter, file: pkg.fileName },
    pkg,
    theme,
    slides: entries,
    slideIdByIndex: (n) => {
      const e = entries.find((x) => x.index === n);
      return e ? idOf(e) : null;
    },
    slideIdByPart: (part) => {
      const e = entries.find((x) => x.part === part);
      return e ? idOf(e) : null;
    },
    vba: null,
    vbaProcedures: new Set(o.vbaProcedures ?? []),
  };
  const entry = entries.find((e) => e.index === index) as SlideEntry;
  const sid = idOf(entry);
  return {
    file,
    entry,
    slideId: sid,
    xml: await pkg.xml(slidePart),
    rels: await pkg.rels(slidePart),
    layout: { part: layoutPart, xml: await pkg.xml(layoutPart), rels: new Map() },
    master: { part: masterPart, xml: await pkg.xml(masterPart), rels: new Map() },
    theme,
    objectId: (shapeId): ObjectId => objectId(sid, shapeId),
    warn: (code, message, where = {}) => ctx.warnings.add(code, message, { chapter, slideId: sid, ...where }),
  };
}

export function fakeShapeContext(slide: SlideContext, ancestors: ShapeInfo[] = []): ShapeContext {
  return { slide, ancestors };
}
