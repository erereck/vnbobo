/**
 * PACOTE da área de transferência (dono: E06 — docs/EDITOR.md §4.3): o que Copiar/Recortar
 * guardam e Colar lê. Objetos vão no referencial do SLIDE (um filho de grupo copiado vira objeto de
 * topo onde aparecia — como o PowerPoint cola fora do grupo); slides vão inteiros (o slide VISTO).
 * Junto vai o que eles usam: as `AssetEntry`, as variáveis, as faixas, as substituições de fonte, os
 * minigames e a declaração das tabelas de dados que eles citam — para colar em OUTRO projeto sem link
 * quebrado nem imagem faltando (e avisar o que não pode vir) — e a URL de cada arquivo de asset
 * (colar em outra janela/aba busca os bytes por ela).
 *
 * Vai em três lugares: em memória (`state.ts`, com a fonte de origem para ler os bytes), no
 * `text/plain` do sistema (JSON — o único tipo que chega a QUALQUER lugar, inclusive ao `paste` de
 * outra aba) e no tipo próprio `application/x-novelo+json` (no `copy` do teclado) / `web
 * application/x-novelo+json` (pelo botão, API assíncrona do Chromium).
 */
import {
  collectAssetIds,
  emptySlide,
  forEachObject,
  hasF5Fields,
  type AssetEntry,
  type AssetId,
  type FontSubstitution,
  type ModuleDecl,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
  type TableDef,
  type TrackDef,
  type VariableDef,
} from '@vnbobo/format';
import {
  CLIP_FORMAT,
  configStrings,
  fontsUsed,
  modulesUsed,
  outermostIds,
  tablesUsed,
  tracksUsed,
  variablesUsed,
  type ClipPackage,
} from '../doc/commands/arrange.ts';
import { placementFromMatrix, worldMatrixOf } from '../doc/commands/objects.ts';
import { orderedSlideIds, type EditorDoc } from '../doc/model.ts';
import { readObject, viewSlide, walkObjects } from '../doc/slide-view.ts';

/** Tipo próprio no `copy`/`paste` do teclado (dados personalizados do Chromium). */
export const CLIP_MIME = 'application/x-novelo+json';
/** O mesmo, na API assíncrona (formatos "web" do Chromium — botão Copiar/Recortar). */
export const WEB_CLIP_MIME = `web ${CLIP_MIME}`;

export interface PackageOptions {
  clipId: string;
  cut?: boolean;
  /** URL absoluta do arquivo de um asset na origem (para colar em outra janela). */
  urlOf?: (asset: AssetId) => string | null;
}

/**
 * Tudo o que os slides do pacote citam: assets (com os das faixas), variáveis, faixas, fontes,
 * minigames e as tabelas de dados (das expressões e da configuração dos minigames — só a
 * declaração; as variáveis que a configuração cita vão com as outras).
 */
function extrasOf(
  doc: EditorDoc,
  slides: readonly Slide[],
  opts: PackageOptions,
): Omit<ClipPackage, 'format' | 'clipId' | 'kind' | 'source'> {
  const project = doc.project;
  const assetIds = new Set<AssetId>();
  const vars = new Set<string>();
  const tracks = new Set<string>();
  const families = new Set<string>();
  const mods = new Set<string>();
  const tables = new Set<string>();
  for (const s of slides) {
    for (const a of collectAssetIds(s)) assetIds.add(a);
    for (const v of variablesUsed(s)) vars.add(v);
    for (const t of tracksUsed(s)) tracks.add(t);
    for (const f of fontsUsed(s)) families.add(f);
    for (const m of modulesUsed(s)) mods.add(m);
    for (const t of tablesUsed(s)) tables.add(t);
  }
  const moduleDefs: ModuleDecl[] = (project.modules ?? []).filter((m) => mods.has(m.id));
  for (const m of moduleDefs) {
    const cited = configStrings(m);
    for (const t of project.tables) if (cited.has(t.id)) tables.add(t.id);
    for (const v of project.variables) if (cited.has(v.name)) vars.add(v.name);
  }
  const tableDefs: TableDef[] = project.tables.filter((t) => tables.has(t.id));
  const trackDefs: TrackDef[] = project.tracks.filter((t) => tracks.has(t.id));
  for (const t of trackDefs) assetIds.add(t.asset);
  const assets: Record<AssetId, AssetEntry> = {};
  const assetUrls: Record<AssetId, string> = {};
  for (const id of assetIds) {
    const entry = project.assets[id];
    if (!entry) continue;
    assets[id] = entry;
    const url = opts.urlOf?.(id);
    if (url) assetUrls[id] = url;
  }
  const variables: VariableDef[] = project.variables.filter((v) => vars.has(v.name));
  const fonts: Record<string, FontSubstitution> = {};
  for (const f of families) {
    const sub = project.fonts.substitutions[f];
    if (sub) fonts[f] = sub;
  }
  return {
    assets,
    ...(Object.keys(assetUrls).length ? { assetUrls } : {}),
    ...(variables.length ? { variables } : {}),
    ...(trackDefs.length ? { tracks: trackDefs } : {}),
    ...(Object.keys(fonts).length ? { fonts } : {}),
    ...(moduleDefs.length ? { modules: moduleDefs } : {}),
    ...(tableDefs.length ? { tables: tableDefs } : {}),
  };
}

/** Cópia JSON (desfaz o congelamento do documento). */
const plain = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/**
 * Pacote dos OBJETOS `ids` do slide (um objeto com o grupo dele também na lista vai com o grupo),
 * na ordem de desenho, cada um no referencial do SLIDE (filho de grupo: a matriz de mundo vira a
 * colocação dele — o grupo é rígido, o tamanho não muda). `null` = nada para copiar.
 */
export function objectsPackage(
  doc: EditorDoc,
  slide: SlideId,
  ids: readonly ObjectId[],
  opts: PackageOptions,
): ClipPackage | null {
  if (!viewSlide(doc, slide)) return null;
  const wanted = new Set(outermostIds(doc, slide, ids));
  if (!wanted.size) return null;
  const order: ObjectId[] = [];
  walkObjects(doc, slide, (o) => {
    if (wanted.has(o.id)) order.push(o.id);
  });
  const objects: SceneObject[] = [];
  for (const id of order) {
    const o = readObject(doc, slide, id);
    const m = worldMatrixOf(doc, slide, id);
    if (!o || !m) continue;
    const copy = plain(o) as SceneObject;
    const p = placementFromMatrix(m, o.w, o.h, o);
    copy.x = p.x;
    copy.y = p.y;
    if (p.rot) copy.rot = p.rot;
    else delete copy.rot;
    if (p.flipH) copy.flipH = true;
    else delete copy.flipH;
    if (p.flipV) copy.flipV = true;
    else delete copy.flipV;
    objects.push(copy);
  }
  if (!objects.length) return null;
  const holder: Slide = { ...emptySlide(slide), objects };
  return {
    format: CLIP_FORMAT,
    clipId: opts.clipId,
    kind: 'objects',
    ...(opts.cut ? { cut: true } : {}),
    source: { projectId: doc.project.id, projectTitle: doc.project.title, slide },
    objects,
    ...extrasOf(doc, [holder], opts),
  };
}

/** Pacote dos SLIDES `ids` (na ordem do projeto; seção ainda lendo = fora). `null` = nada. */
export function slidesPackage(doc: EditorDoc, ids: readonly SlideId[], opts: PackageOptions): ClipPackage | null {
  const set = new Set(ids);
  const slides: Slide[] = [];
  // recortar (V08): o CRU de cada slide da F5 vai junto — recortar + colar no MESMO projeto = MOVER, e o slide volta
  // como era (layout, herança); o congelado (o resolvido) continua sendo o que se cola em outro lugar
  const raw: (Slide | null)[] = [];
  for (const id of orderedSlideIds(doc.project)) {
    if (!set.has(id)) continue;
    const s = viewSlide(doc, id);
    if (!s) continue;
    slides.push(plain(s));
    const r = doc.slides[id];
    raw.push(opts.cut && r && hasF5Fields(r) ? plain(r) : null);
  }
  if (!slides.length) return null;
  return {
    format: CLIP_FORMAT,
    clipId: opts.clipId,
    kind: 'slides',
    ...(opts.cut ? { cut: true } : {}),
    source: { projectId: doc.project.id, projectTitle: doc.project.title },
    slides,
    ...(raw.some(Boolean) ? { raw } : {}),
    ...extrasOf(doc, slides, opts),
  };
}

/** O pacote como TEXTO (o `text/plain` do sistema). */
export function packageText(pkg: ClipPackage): string {
  return JSON.stringify(pkg);
}

/**
 * Lê um pacote do texto da área de transferência (`null` = não é um pacote do VNbobo: texto
 * comum). Confere só a forma (o comando de colar recusa o que não servir).
 */
export function parsePackage(text: string | null | undefined): ClipPackage | null {
  if (!text || !text.trimStart().startsWith('{') || !text.includes(CLIP_FORMAT)) return null;
  try {
    const v = JSON.parse(text) as Partial<ClipPackage>;
    if (v.format !== CLIP_FORMAT || typeof v.clipId !== 'string') return null;
    if (v.kind === 'objects' && Array.isArray(v.objects) && v.objects.length) return v as ClipPackage;
    if (v.kind === 'slides' && Array.isArray(v.slides) && v.slides.length) return v as ClipPackage;
  } catch {
    // texto que só parece JSON
  }
  return null;
}

/** Texto puro de um pacote (Colar Especial › Texto sem formatação): o texto das formas, por linha. */
export function packagePlainText(pkg: ClipPackage): string {
  const lines: string[] = [];
  const collect = (objects: readonly SceneObject[]): void =>
    forEachObject(objects, (o) => {
      if (o.kind === 'shape' && o.text)
        for (const p of o.text.paragraphs) lines.push(p.runs.map((r) => r.text).join(''));
    });
  if (pkg.objects) collect(pkg.objects);
  for (const s of pkg.slides ?? []) collect(s.objects);
  return lines.join('\n').trim();
}
