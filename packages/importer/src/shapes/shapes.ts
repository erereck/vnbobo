/**
 * Árvore de shapes → `SceneObject[]`: `p:sp`, `p:pic`, `p:grpSp` (chOff/chExt resolvidos
 * — convenção em `@vnbobo/format/src/types/objects.ts`), `p:cxnSp`, controles ActiveX,
 * `mc:AlternateContent`, preenchimentos (sólido com alpha, gradiente, imagem com
 * crop/stretch/tile — ladrilho RESOLVIDO em pt com o DPI da imagem (`ImageTile`) —, padrão,
 * `grpFill` resolvido; não-sólido avisa `fill.groupGradient`), contornos, efeitos (sombra
 * externa/interna, brilho, borda suave, reflexo, câmera `scene3d`; extrusão/bisel `sp3d`
 * guardados em `origin.raw` + `effect.3d`), imagens (`srcRect`, `fillRect` →
 * `stretchInsets`, preenchimento PRÓPRIO do `p:pic` → `ImageObject.fill`, `alphaModFix`,
 * `duotone`/`clrChange`/`grayscl`/`biLevel`/`lum` → `ColorOp`; `.wdp` ignorado), mídia
 * (`p:pic` com áudio/vídeo — os bytes vêm do `p14:media r:embed`, mesmo quando
 * `a:audioFile r:link` aponta para `Target="NULL"` externo), fundo do slide (slide → layout →
 * mestre) — também visto ATRAVÉS de formas `p:sp useBgFill="1"` (`backgroundInBox`) —, estilos
 * `p:style` (lnRef/fillRef/effectRef/fontRef), posição herdada de espaços reservados (layout pelo
 * `idx`, mestre pela classe). `custGeom` sempre com `path w/h > 0` (sem `w/h` no XML: o tamanho
 * da caixa em EMU).
 *
 * Mídia: chame `preloadSlideMedia(sctx)` antes (o `convertSlide` já chama) — ler bytes é
 * assíncrono e esta conversão é síncrona.
 *
 * Dono: agente IMPORTER-CORE. O texto (`p:txBody`) é delegado a `text/text.ts`;
 * as ações (`a:hlinkClick/hlinkHover`) a `actions/actions.ts`.
 */
import {
  type Action,
  type ControlObject,
  type Fill,
  type GroupObject,
  type ImageObject,
  type Insets,
  type MediaObject,
  type MediaSpec,
  type ObjectBase,
  type ObjectOrigin,
  type RasterReason,
  type SceneObject,
  type ShapeObject,
  type TextBody,
} from '@vnbobo/format';
import { convertHyperlink } from '../actions/actions.ts';
import type { ShapeContext, ShapeInfo, SlideContext } from '../context.ts';
import { isPlayableMedia, mediaFileName, mediaFormatName } from '../media/playable.ts';
import {
  NS,
  attr,
  child,
  children,
  elements,
  elementsResolved,
  parseXml,
  resolveAlternateContent,
  type XElement,
} from '../pkg/xml.ts';
import { convertTextBodyDetailed } from '../text/convert.ts';
import { textInheritanceFor } from '../text/inherit.ts';
import { plainText } from '../text/text.ts';
import { literalTemplate, readLabelCaption } from './activex.ts';
import { geometryOf } from './geometry.ts';
import {
  assetOfRel,
  backgroundInBox,
  effectsOf,
  fillFromElement,
  findFillElement,
  frac,
  imageRefOf,
  keepRaw,
  lineOf,
  num,
  paintEnv,
  pt,
  shapeFillOf,
  themeRefFill,
  type PaintEnv,
} from './paint.ts';

export { preloadSlideMedia } from './paint.ts';

type Element = ShapeInfo['element'];

// ---------------------------------------------------------------------------
// Transformações
// ---------------------------------------------------------------------------

/** Mapeamento do espaço-filho de um grupo para o referencial da caixa do grupo (EMU → EMU). */
interface ChildSpace {
  offX: number;
  offY: number;
  sx: number;
  sy: number;
  /** Origem deste referencial NO SLIDE (pt): soma das posições dos grupos ancestrais. */
  slideX: number;
  slideY: number;
  /** A cadeia de grupos é só translação + escala (nenhum girado/espelhado): `slideX/Y` exatos. */
  exact: boolean;
}

const IDENTITY: ChildSpace = { offX: 0, offY: 0, sx: 1, sy: 1, slideX: 0, slideY: 0, exact: true };

/**
 * Espaço-filho de um `p:grpSp`. `parent` = espaço em que o PRÓPRIO grupo está (o do grupo pai;
 * identidade no topo). O `ext` do grupo está no espaço-filho do pai, mas a caixa convertida do
 * grupo já leva a escala do pai (`w = ext · parent.sx`); para os filhos preencherem essa caixa
 * (0..w × 0..h, FORMATO §2.2) a escala COMPÕE: `sx = ext.cx · parent.sx / chExt.cx` (idem y).
 * Sem a composição, filhos de um grupo aninhado num grupo escalado saem 1/parent.sx menores.
 * Sem `chOff`/`chExt` (opcionais no esquema), o espaço-filho é o do PRÓPRIO grupo: `chOff = off`,
 * `chExt = ext` (com `chOff = 0`, os filhos seriam deslocados pelo `off` do grupo).
 */
function childSpaceOf(grpSp: XElement, parent: ChildSpace = IDENTITY): ChildSpace {
  const xfrm = child(child(grpSp, NS.p, 'grpSpPr'), NS.a, 'xfrm');
  const off = child(xfrm, NS.a, 'off');
  const ext = child(xfrm, NS.a, 'ext');
  const chOff = child(xfrm, NS.a, 'chOff');
  const chExt = child(xfrm, NS.a, 'chExt');
  const cw = num(chExt, 'cx', 0) || num(ext, 'cx', 0);
  const ch = num(chExt, 'cy', 0) || num(ext, 'cy', 0);
  const box = boxOf(xfrm, parent);
  return {
    offX: chOff ? num(chOff, 'x', 0) : num(off, 'x', 0),
    offY: chOff ? num(chOff, 'y', 0) : num(off, 'y', 0),
    sx: cw ? (num(ext, 'cx', 0) * parent.sx) / cw : parent.sx,
    sy: ch ? (num(ext, 'cy', 0) * parent.sy) / ch : parent.sy,
    slideX: parent.slideX + (box?.x ?? 0),
    slideY: parent.slideY + (box?.y ?? 0),
    exact: parent.exact && !!box && !box.rot && !box.flipH && !box.flipV,
  };
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rot: number;
  flipH: boolean;
  flipV: boolean;
  /** Tamanho no espaço PRÓPRIO do shape (EMU, antes da escala do grupo) — base das guias. */
  wEmu: number;
  hEmu: number;
}

function boxOf(xfrm: XElement | undefined, space: ChildSpace): Box | undefined {
  if (!xfrm) return undefined;
  const off = child(xfrm, NS.a, 'off');
  const ext = child(xfrm, NS.a, 'ext');
  const wEmu = Math.max(0, num(ext, 'cx', 0));
  const hEmu = Math.max(0, num(ext, 'cy', 0));
  return {
    x: pt((num(off, 'x', 0) - space.offX) * space.sx),
    y: pt((num(off, 'y', 0) - space.offY) * space.sy),
    w: pt(wEmu * space.sx),
    h: pt(hEmu * space.sy),
    rot: Math.round((num(xfrm, 'rot', 0) / 60000) * 10000) / 10000,
    flipH: attr(xfrm, 'flipH') === '1' || attr(xfrm, 'flipH') === 'true',
    flipV: attr(xfrm, 'flipV') === '1' || attr(xfrm, 'flipV') === 'true',
    wEmu,
    hEmu,
  };
}

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

/** Primeiro filho `nv*Pr` (`p:nvSpPr`, `p:nvPicPr`…). */
function nvOf(el: XElement): XElement | undefined {
  return elements(el).find((e) => e.uri === NS.p && /^nv.*Pr$/.test(e.local));
}

/**
 * Caminhos locais (privacidade): `C:\…`/`C:/…`, `\\servidor\…`, `/Users/…`/`/home/…`, `file://`.
 * A letra de unidade e o `/Users/` são ANCORADOS (não precedidos de letra/dígito/`.`/`:`/`/`):
 * o `s:/` de `https://` e o `/home/` de `https://site/home/` NÃO são caminhos locais — URLs
 * continuam como texto alternativo.
 */
const LOCAL_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:[\\/]|\\\\[^\\\s]+\\|(?<![\w.:/-])\/(?:Users|home)\/|file:\/\//i;

/** O texto contém um caminho local (alt text, anotações)? */
export function hasLocalPath(text: string): boolean {
  return LOCAL_PATH_RE.test(text);
}

function macroName(hlink: XElement | undefined): string | undefined {
  const action = attr(hlink, 'action') ?? '';
  const m = /^ppaction:\/\/macro\?name=(.+)$/.exec(action);
  if (!m) return undefined;
  try {
    return decodeURIComponent(m[1] as string);
  } catch {
    return m[1];
  }
}

/** Tipo de um `p:ph` (`ST_PlaceholderType`: ausente = `obj`). */
const phType = (ph: XElement): string => attr(ph, 'type') ?? 'obj';

/**
 * Classe do espaço reservado no MESTRE (o mestre só tem título, corpo, data, rodapé, número…):
 * `title`/`ctrTitle` → `title`; `dt`/`ftr`/`sldNum`/`hdr`/`sldImg` pelo próprio tipo; o resto
 * (`obj`, `body`, `subTitle`, `pic`, `tbl`, `chart`, `media`, `clipArt`, `dgm`) → `body`.
 */
function masterPhClass(type: string): string {
  if (type === 'title' || type === 'ctrTitle') return 'title';
  if (type === 'dt' || type === 'ftr' || type === 'sldNum' || type === 'hdr' || type === 'sldImg') return type;
  return 'body';
}

interface PlaceholderEntry {
  type: string;
  /** `idx` como está no XML (ausente = `undefined`). */
  idx?: string;
  xfrm?: XElement;
  /** W19 (PPTX-06): o shape do layout/mestre (para saber o que o espaço reservado herdaria além da posição). */
  sp: XElement;
}

function placeholdersOf(host: XElement): PlaceholderEntry[] {
  const tree = child(child(host, NS.p, 'cSld'), NS.p, 'spTree');
  const out: PlaceholderEntry[] = [];
  for (const sp of tree ? elementsResolved(tree) : []) {
    const ph = child(child(nvOf(sp), NS.p, 'nvPr'), NS.p, 'ph');
    if (!ph) continue;
    const e: PlaceholderEntry = { type: phType(ph), sp };
    const idx = attr(ph, 'idx');
    if (idx !== undefined) e.idx = idx;
    const xfrm = child(child(sp, NS.p, 'spPr'), NS.a, 'xfrm');
    if (xfrm) e.xfrm = xfrm;
    out.push(e);
  }
  return out;
}

/**
 * xfrm de um espaço reservado herdado (regra do PowerPoint): no LAYOUT, primeiro pelo `idx`
 * (qualquer tipo — `<p:ph idx="1"/>` casa com `type="obj"`/`body` `idx="1"`), depois pelo tipo e
 * pela classe; no MESTRE, pela classe do tipo (do placeholder do layout, se houver; senão do slide)
 * — o corpo do mestre normalmente nem tem `idx`.
 */
function placeholderXfrm(ph: XElement, sctx: SlideContext): XElement | undefined {
  const { layout: lay, master } = inheritedPlaceholders(ph, sctx);
  if (lay?.xfrm) return lay.xfrm;
  const cls = masterPhClass(lay?.type ?? phType(ph));
  return placeholdersOf(sctx.master.xml).find((p) => p.xfrm && masterPhClass(p.type) === cls)?.xfrm ?? master?.xfrm;
}

/** Os espaços reservados do LAYOUT e do MESTRE de onde este herda (a mesma regra do `placeholderXfrm`). */
function inheritedPlaceholders(
  ph: XElement,
  sctx: SlideContext,
): { layout: PlaceholderEntry | undefined; master: PlaceholderEntry | undefined } {
  const type = phType(ph);
  const idx = attr(ph, 'idx');
  const layout = placeholdersOf(sctx.layout.xml);
  const lay =
    (idx !== undefined && idx !== '0' ? layout.find((p) => p.idx === idx) : undefined) ??
    layout.find((p) => p.type === type) ??
    layout.find((p) => masterPhClass(p.type) === masterPhClass(type));
  const cls = masterPhClass(lay?.type ?? type);
  const master = placeholdersOf(sctx.master.xml).find((p) => masterPhClass(p.type) === cls);
  return { layout: lay, master };
}

/**
 * W19 (PPTX-06): o que um espaço reservado do slide PERDE na importação. Posição, texto (estilos e `bodyPr`) já são
 * herdados do layout/mestre; a APARÊNCIA da forma (preenchimento, contorno, forma pronta, efeitos e o `p:style`)
 * não — só a do próprio slide vale. Devolve o que o layout/mestre definiria e o slide não redefine (vazio = importado
 * certo: nada a avisar — antes TODO espaço reservado avisava "herança parcial" no grupo "ficou de fora").
 */
function placeholderLookLost(
  ph: XElement,
  spPr: XElement | undefined,
  style: XElement | undefined,
  sctx: SlideContext,
): string[] {
  const { layout, master } = inheritedPlaceholders(ph, sctx);
  const lost = new Set<string>();
  for (const from of [layout, master]) {
    if (!from) continue;
    const pr = child(from.sp, NS.p, 'spPr');
    const fill = findFillElement(pr);
    if (fill && fill.local !== 'noFill' && !findFillElement(spPr)) lost.add('o preenchimento');
    const ln = child(pr, NS.a, 'ln');
    const lnFill = ln ? findFillElement(ln) : undefined;
    if (lnFill && lnFill.local !== 'noFill' && !child(spPr, NS.a, 'ln')) lost.add('o contorno');
    const geom = child(pr, NS.a, 'prstGeom');
    if (
      (child(pr, NS.a, 'custGeom') || (geom && attr(geom, 'prst') !== 'rect')) &&
      !child(spPr, NS.a, 'prstGeom') &&
      !child(spPr, NS.a, 'custGeom')
    )
      lost.add('a forma');
    const fx = child(pr, NS.a, 'effectLst');
    if (fx && elements(fx).length && !child(spPr, NS.a, 'effectLst')) lost.add('os efeitos (sombra, brilho…)');
    if (child(from.sp, NS.p, 'style') && !style) lost.add('o estilo da forma');
    if (lost.size) break; // o do layout já diz; o do mestre só conta quando o layout não define nada
  }
  return [...lost];
}

// ---------------------------------------------------------------------------
// Conversão
// ---------------------------------------------------------------------------

interface Common {
  base: ObjectBase;
  info: ShapeInfo;
  env: PaintEnv;
  box: Box;
  spPr?: XElement;
  style?: XElement;
  nv?: XElement;
  /** Candidato a imagem pronta vindo do texto (T03) → `origin.rasterCandidate`. */
  rasterCandidate?: RasterReason;
}

/** Monta o que todo objeto tem (ID, nome, caixa, visibilidade, alt, ações, origem). */
function common(
  el: XElement,
  element: Element,
  kind: ObjectBase['kind'],
  sctx: ShapeContext,
  space: ChildSpace,
): Common | null {
  const slide = sctx.slide;
  const nv = nvOf(el);
  const cNvPr = child(nv, NS.p, 'cNvPr');
  const shapeId = num(cNvPr, 'id', 0);
  const name = attr(cNvPr, 'name') ?? '';
  const objectId = slide.objectId(shapeId);
  const where = { objectId, shapeName: name };
  const spPr = child(el, NS.p, element === 'grpSp' ? 'grpSpPr' : 'spPr');
  let xfrm = element === 'graphicFrame' ? child(el, NS.p, 'xfrm') : child(spPr, NS.a, 'xfrm');
  const ph = child(child(nv, NS.p, 'nvPr'), NS.p, 'ph');
  let lostXfrm = false;
  if (ph) {
    // W19 (PPTX-06): só o que de fato fica de fora (antes: um aviso "herança parcial" por espaço reservado)
    const lost = placeholderLookLost(ph, spPr, child(el, NS.p, 'style'), slide);
    if (lost.length)
      slide.warn(
        'slide.placeholder',
        `espaço reservado "${name}": ${listPt(lost)} que o layout/Slide Mestre ${lost.length > 1 ? 'dão' : 'dá'} a ele não ${lost.length > 1 ? 'foram importados' : 'foi importado'} (no jogo ele aparece sem isso)`,
        { ...where, data: { lost } },
      );
    xfrm ??= placeholderXfrm(ph, slide);
    if (!xfrm) {
      // Nunca descartar o espaço reservado (e o texto dele): sem posição no slide, no layout e no
      // mestre, usa a caixa do slide inteiro — com aviso e `lost`.
      const stage = slide.file.pkg.presentation.slideSize;
      xfrm = parseXml(
        `<a:xfrm xmlns:a="${NS.a}"><a:off x="0" y="0"/><a:ext cx="${stage.cx}" cy="${stage.cy}"/></a:xfrm>`,
      );
      lostXfrm = true;
      slide.warn(
        'slide.placeholder',
        `espaço reservado "${name}" sem posição no slide, no layout e no mestre: usada a caixa do slide`,
        where,
      );
    }
  }
  const box = boxOf(xfrm, space);
  if (!box) {
    slide.warn('slide.placeholder', `shape "${name}" sem posição (xfrm) — ignorado`, where);
    return null;
  }
  const env = paintEnv(slide, slide.rels, where);
  if (lostXfrm) env.lost.push('ph.xfrm');
  if (sctx.groupFill) env.groupFill = sctx.groupFill;
  const txBody = child(el, NS.p, 'txBody');
  const info: ShapeInfo = {
    shapeId,
    name,
    objectId,
    element,
    text: txBody ? plainText(txBody) : '',
  };
  const base: ObjectBase = { id: objectId, name, kind, x: box.x, y: box.y, w: box.w, h: box.h };
  if (box.rot) base.rot = box.rot;
  if (box.flipH) base.flipH = true;
  if (box.flipV) base.flipV = true;
  if (attr(cNvPr, 'hidden') === '1' || attr(cNvPr, 'hidden') === 'true') base.hidden = true;
  const descr = attr(cNvPr, 'descr');
  if (descr) {
    if (hasLocalPath(descr)) slide.warn('privacy.altText', 'texto alternativo com caminho local removido', where);
    else base.alt = descr;
  }
  const origin: ObjectOrigin = { shapeId, name, element };
  const click = child(cNvPr, NS.a, 'hlinkClick');
  const hover = child(cNvPr, NS.a, 'hlinkHover');
  const clickMacro = macroName(click);
  const hoverMacro = macroName(hover);
  if (clickMacro) origin.macro = clickMacro;
  if (hoverMacro) origin.hoverMacro = hoverMacro;
  base.origin = origin;
  const out: Common = { base, info, env, box };
  if (spPr) out.spPr = spPr;
  if (nv) out.nv = nv;
  const style = child(el, NS.p, 'style');
  if (style) out.style = style;
  // Ações (T05). O ShapeInfo já tem o texto, para regras `shapeText`.
  const on: { click?: Action[]; hover?: Action[] } = {};
  for (const [hl, trigger] of [
    [click, 'click'],
    [hover, 'hover'],
  ] as const) {
    if (!hl) continue;
    const actions = convertHyperlink(hl, trigger, info, sctx);
    if (actions && actions.length) on[trigger] = actions;
  }
  if (on.click || on.hover) base.on = on;
  return out;
}

/** Fecha a origem (raw/lost acumulados pela pintura; candidato a imagem pronta do texto). */
function finish<T extends SceneObject>(obj: T, c: Common): T {
  const o = obj.origin;
  if (o) {
    if (Object.keys(c.env.raw).length) o.raw = { ...(o.raw ?? {}), ...c.env.raw };
    const lost = [...new Set([...(o.lost ?? []), ...c.env.lost])];
    if (lost.length) o.lost = lost;
    if (c.rasterCandidate) o.rasterCandidate = c.rasterCandidate;
  }
  return obj;
}

/**
 * Texto do shape (T03); o XML/recursos sem campo (chaves `txBody/…`) vão para a origem do objeto
 * e o motivo de candidato a imagem pronta vai para `origin.rasterCandidate` (campo do fim da onda
 * 1; substitui a convenção antiga `lost: ['raster:<motivo>']`).
 */
function textOf(el: XElement, c: Common, sctx: ShapeContext): TextBody | undefined {
  const txBody = child(el, NS.p, 'txBody');
  if (!txBody) return undefined;
  const res = convertTextBodyDetailed(txBody, sctx, textInheritanceFor(el, sctx));
  if (!res) return undefined;
  Object.assign(c.env.raw, res.raw);
  c.env.lost.push(...res.lost);
  if (res.raster) c.rasterCandidate = res.raster;
  return res.body;
}

/** Fundo efetivo de cada slide em conversão (para `useBgFill`), calculado uma vez por slide. */
const slideBackgrounds = new WeakMap<SlideContext, Fill>();

function slideBackgroundOf(slide: SlideContext): Fill {
  let fill = slideBackgrounds.get(slide);
  if (!fill) {
    // Os avisos do fundo já saem (uma vez) pelo `convertBackground` do slide: aqui, silencioso.
    fill = convertBackgroundOrigin({ ...slide, warn: () => {} }).fill;
    slideBackgrounds.set(slide, fill);
  }
  return fill;
}

/**
 * `p:sp useBgFill="1"` ("preenchimento: fundo do slide"): a forma mostra a parte do fundo que está
 * ATRÁS dela (não é transparente: cobre o que está entre ela e o fundo). Vence o `spPr` e o
 * `p:style/a:fillRef`. Emulado com o fundo re-expresso na caixa da forma (`backgroundInBox`):
 * exato sem rotação/espelho na forma e nos grupos ancestrais; com eles, o fundo gira junto
 * (aproximado: aviso + `lost`). O vínculo com o fundo (o editor não o tem) fica em `origin.raw`.
 */
function useBgFillOf(c: Common, sctx: ShapeContext, space: ChildSpace): Fill {
  const { box, env } = c;
  const stage = sctx.slide.file.pkg.presentation.slideSize;
  env.raw['p:sp@useBgFill'] = 'useBgFill="1"';
  if (!space.exact || box.rot || box.flipH || box.flipV) {
    env.slide.warn(
      'fill.backgroundApprox',
      'preenchimento "fundo do slide" (useBgFill) em forma ou grupo girado/espelhado: o fundo gira junto (aproximado)',
      env.where,
    );
    env.lost.push('useBgFill');
  }
  return backgroundInBox(
    slideBackgroundOf(sctx.slide),
    { x: space.slideX + box.x, y: space.slideY + box.y, w: box.w, h: box.h },
    { w: pt(stage.cx), h: pt(stage.cy) },
  );
}

function convertSp(el: XElement, sctx: ShapeContext, space: ChildSpace, element: 'sp' | 'cxnSp'): SceneObject | null {
  const c = common(el, element, 'shape', sctx, space);
  if (!c) return null;
  const { env, box } = c;
  const useBg = element === 'sp' && (attr(el, 'useBgFill') === '1' || attr(el, 'useBgFill') === 'true');
  const obj: ShapeObject = {
    ...c.base,
    kind: 'shape',
    geometry: geometryOf(c.spPr, box.wEmu, box.hEmu, env),
    fill: useBg ? useBgFillOf(c, sctx, space) : (shapeFillOf(c.spPr, c.style, env, box) ?? { type: 'none' }),
  };
  const line = lineOf(c.spPr, c.style, env);
  if (line) obj.line = line;
  const effects = effectsOf(c.spPr, c.style, env);
  if (effects) obj.effects = effects;
  const text = textOf(el, c, sctx);
  if (text) obj.text = text;
  return finish(obj, c);
}

const MEDIA_FILES = [
  ['audioFile', 'audio'],
  ['videoFile', 'video'],
  ['wavAudioFile', 'audio'],
  ['quickTimeFile', 'video'],
] as const;

/** Mídia de um `p:pic` (`a:audioFile`/`a:videoFile` + `p14:media`). `null` = não é mídia. */
function mediaOf(c: Common): { spec?: MediaSpec; missing?: string } | null {
  const nvPr = child(c.nv, NS.p, 'nvPr');
  let kind: 'audio' | 'video' | undefined;
  let linkId: string | undefined;
  let embedId: string | undefined;
  for (const [local, type] of MEDIA_FILES) {
    const mf = child(nvPr, NS.a, local);
    if (!mf) continue;
    kind = type;
    linkId = attr(mf, 'link', NS.r);
    embedId = attr(mf, 'embed', NS.r);
    break;
  }
  if (!kind) return null;
  const p14 = children(child(nvPr, NS.p, 'extLst'), NS.p, 'ext')
    .map((e) => child(e, NS.p14, 'media'))
    .find((m) => !!m);
  // Armadilha 1: os bytes vêm do p14:media r:embed mesmo quando o r:link aponta para "NULL".
  const embedded =
    assetOfRel(c.env, attr(p14, 'embed', NS.r)) ?? assetOfRel(c.env, embedId) ?? assetOfRel(c.env, linkId);
  if (!embedded) {
    const rel = linkId ? c.env.rels.get(linkId) : undefined;
    return { missing: rel?.external ? `mídia vinculada fora do arquivo (${rel.target})` : 'mídia sem dados embutidos' };
  }
  const spec: MediaSpec = { asset: embedded, type: kind };
  const trim = child(p14, NS.p14, 'trim');
  const fade = child(p14, NS.p14, 'fade');
  const ms = (el: XElement | undefined, name: string): number | undefined => {
    const v = Number(attr(el, name));
    return Number.isFinite(v) && v > 0 ? Math.round(v * 1000) / 1000 : undefined;
  };
  // `p14:trim`: `st` = ms cortados do INÍCIO; `end` = ms cortados do FIM (NÃO é o instante final:
  // há arquivos reais com end < st). Os dois vão como estão: `trimEndMs` = cortado do fim; fim
  // absoluto = duração − trimEndMs (ex. 15 s com st=7000 end=1500 → toca de 7 s a 13,5 s).
  const st = ms(trim, 'st');
  const end = ms(trim, 'end');
  const fin = ms(fade, 'in');
  const fout = ms(fade, 'out');
  if (st !== undefined) spec.trimStartMs = st;
  if (end !== undefined) spec.trimEndMs = end;
  if (fin !== undefined) spec.fadeInMs = fin;
  if (fout !== undefined) spec.fadeOutMs = fout;
  return { spec };
}

/** `p:blipFill/a:stretch/a:fillRect` → `stretchInsets` (frações; negativos = para fora). */
function stretchOf(blipFill: XElement | undefined): Insets | undefined {
  const fr = child(child(blipFill, NS.a, 'stretch'), NS.a, 'fillRect');
  if (!fr) return undefined;
  const v = { l: frac(num(fr, 'l', 0)), t: frac(num(fr, 't', 0)), r: frac(num(fr, 'r', 0)), b: frac(num(fr, 'b', 0)) };
  return v.l || v.t || v.r || v.b ? v : undefined;
}

function convertPic(el: XElement, sctx: ShapeContext, space: ChildSpace): SceneObject | null {
  const c = common(el, 'pic', 'image', sctx, space);
  if (!c) return null;
  const { env, box } = c;
  const blipFill = child(el, NS.p, 'blipFill');
  const stretch = stretchOf(blipFill);
  const srcRect = child(blipFill, NS.a, 'srcRect');
  const cropW = 1 - frac(num(srcRect, 'l', 0)) - frac(num(srcRect, 'r', 0));
  const cropH = 1 - frac(num(srcRect, 't', 0)) - frac(num(srcRect, 'b', 0));
  const display = {
    w: (box.w * (1 - (stretch?.l ?? 0) - (stretch?.r ?? 0))) / Math.max(0.01, cropW),
    h: (box.h * (1 - (stretch?.t ?? 0) - (stretch?.b ?? 0))) / Math.max(0.01, cropH),
  };
  const ref = blipFill ? imageRefOf(blipFill, env, display) : null;
  const tile = child(blipFill, NS.a, 'tile');
  if (tile) {
    env.slide.warn('effect.unsupported', 'imagem (p:pic) lado a lado: desenhada esticada', env.where);
    keepRaw(env, tile, 'pic.tile');
  }
  const geomEl = child(c.spPr, NS.a, 'prstGeom');
  const geometry =
    child(c.spPr, NS.a, 'custGeom') || (geomEl && attr(geomEl, 'prst') !== 'rect')
      ? geometryOf(c.spPr, box.wEmu, box.hEmu, env)
      : undefined;
  const ownFill = findFillElement(c.spPr);
  const fill: Fill | undefined = ownFill
    ? fillFromElement(ownFill, env, undefined, box)
    : shapeFillOf(undefined, c.style, env, box);
  const line = lineOf(c.spPr, c.style, env);
  const effects = effectsOf(c.spPr, c.style, env);
  const media = mediaOf(c);

  const decorate = <T extends ImageObject | MediaObject>(o: T): T => {
    if (geometry) o.geometry = geometry;
    if (fill && fill.type !== 'none') o.fill = fill;
    if (stretch) o.stretchInsets = stretch;
    if (line) o.line = line;
    if (effects) o.effects = effects;
    return o;
  };

  if (media?.spec) {
    const m: MediaObject = { ...c.base, kind: 'media', media: media.spec };
    if (ref) m.poster = ref;
    // W19 (PPTX-03): vídeo/som num formato que o navegador não toca (WMV/ASF, AVI, MIDI…) — o objeto fica (o autor
    // troca o arquivo no editor), mas avisado: o build não publica o arquivo e o jogo mostra só o pôster
    const entry = env.slide.file.ctx.assets.get(media.spec.asset);
    if (entry && !isPlayableMedia(entry)) {
      const what = media.spec.type === 'video' ? 'vídeo' : 'som';
      env.slide.warn(
        'media.unsupportedFormat',
        `${what} "${mediaFileName(entry.originalName, entry.originalName)}" em ${mediaFormatName(entry)}, que o navegador não toca: ` +
          `no jogo ${ref ? 'aparece só a imagem parada' : 'não aparece nem toca'} e o site publicado não leva o arquivo — ` +
          `troque por um ${media.spec.type === 'video' ? 'MP4' : 'MP3'}`,
        { ...env.where, data: { asset: media.spec.asset, mime: entry.mime } },
      );
    }
    return finish(decorate(m), c);
  }
  if (media?.missing) {
    env.slide.warn('media.external', media.missing, env.where);
    env.lost.push('media');
  }
  if (!ref) {
    // Sem imagem: mantém posição, contorno e ações (hotspot com a forma).
    const s: ShapeObject = {
      ...c.base,
      kind: 'shape',
      geometry: geometry ?? { preset: 'rect' },
      fill: fill ?? { type: 'none' },
    };
    if (line) s.line = line;
    if (effects) s.effects = effects;
    return finish(s, c);
  }
  const entry = env.slide.file.ctx.assets.get(ref.asset);
  if (entry && (entry.mime === 'image/wmf' || entry.mime === 'image/emf')) {
    // W19 (PPTX-12): o que acontece no jogo (o build não publica o arquivo e a versão publicada tira a imagem)
    env.slide.warn(
      'image.vector',
      `imagem ${entry.originalName} (${entry.mime}) não exibível no navegador: no jogo publicado o lugar fica vazio — troque por uma PNG`,
      env.where,
    );
  }
  return finish(decorate({ ...c.base, kind: 'image', image: ref }), c);
}

function convertGroup(el: XElement, sctx: ShapeContext, space: ChildSpace): SceneObject | null {
  const c = common(el, 'grpSp', 'group', sctx, space);
  if (!c) return null;
  const { env } = c;
  // Preenchimento do grupo: só serve aos filhos com `a:grpFill` (o grupo não é pintado).
  const own = findFillElement(c.spPr);
  let groupFill: Fill | undefined = sctx.groupFill;
  if (own) {
    const quiet: PaintEnv = { ...env, raw: {}, lost: [] };
    groupFill = own.local === 'grpFill' ? sctx.groupFill : fillFromElement(own, quiet);
  }
  const childCtx: ShapeContext = {
    slide: sctx.slide,
    ancestors: [...sctx.ancestors, c.info],
    ...(groupFill ? { groupFill } : {}),
  };
  // Escala composta com a do grupo pai (`space`): ver `childSpaceOf`.
  const g: GroupObject = { ...c.base, kind: 'group', children: convertChildren(el, childCtx, childSpaceOf(el, space)) };
  const effects = effectsOf(c.spPr, undefined, env);
  if (effects) g.effects = effects;
  return finish(g, c);
}

/**
 * Converte `p:spTree` (ou o conteúdo de um `p:grpSp`) em objetos, na ordem de desenho. Um
 * `p:grpSp` passado direto é tratado como grupo de TOPO (sem escala de ancestrais); a recursão
 * interna leva a escala composta dos grupos aninhados.
 */
export function convertShapeTree(spTree: XElement, sctx: ShapeContext): SceneObject[] {
  const space = spTree.uri === NS.p && spTree.local === 'grpSp' ? childSpaceOf(spTree) : IDENTITY;
  return convertChildren(spTree, sctx, space);
}

function convertChildren(spTree: XElement, sctx: ShapeContext, space: ChildSpace): SceneObject[] {
  const out: SceneObject[] = [];
  for (const el of elementsResolved(spTree)) {
    if (el.uri !== NS.p) continue;
    let obj: SceneObject | null = null;
    switch (el.local) {
      case 'sp':
        obj = convertSp(el, sctx, space, 'sp');
        break;
      case 'cxnSp':
        obj = convertSp(el, sctx, space, 'cxnSp');
        break;
      case 'pic':
        obj = convertPic(el, sctx, space);
        break;
      case 'grpSp':
        obj = convertGroup(el, sctx, space);
        break;
      case 'graphicFrame':
      case 'contentPart': {
        const cNvPr = child(nvOf(el), NS.p, 'cNvPr');
        sctx.slide.warn('slide.graphicFrame', `${el.name} "${attr(cNvPr, 'name') ?? ''}" não suportado (ignorado)`, {
          shapeName: attr(cNvPr, 'name') ?? '',
        });
        break;
      }
      default:
        break;
    }
    if (obj) out.push(obj);
  }
  return out;
}

/**
 * Fundo efetivo + o XML guardado no caminho (ex. `a:tile` com `sx/sy` originais → vai para
 * `SlideOrigin.raw`). Ordem: `p:bg` do slide → layout → mestre; sem nenhum, branco.
 */
export function convertBackgroundOrigin(sctx: SlideContext): {
  fill: Fill;
  raw: Record<string, string>;
  lost: string[];
} {
  const stage = sctx.file.pkg.presentation.slideSize;
  const box = { w: pt(stage.cx), h: pt(stage.cy) };
  const hosts = [
    { xml: sctx.xml, rels: sctx.rels },
    { xml: sctx.layout.xml, rels: sctx.layout.rels },
    { xml: sctx.master.xml, rels: sctx.master.rels },
  ];
  for (const host of hosts) {
    const bg = child(child(host.xml, NS.p, 'cSld'), NS.p, 'bg');
    if (!bg) continue;
    const env = paintEnv(sctx, host.rels, {});
    let fill: Fill | undefined;
    const bgPr = child(bg, NS.p, 'bgPr');
    const bgRef = child(bg, NS.p, 'bgRef');
    if (bgPr) {
      const f = findFillElement(bgPr);
      fill = f ? fillFromElement(f, env, undefined, box) : { type: 'none' };
      const fx = child(bgPr, NS.a, 'effectLst');
      if (fx && elements(fx).length) {
        sctx.warn('effect.unsupported', 'efeitos no fundo do slide ignorados');
        keepRaw(env, fx, 'background.effects');
      }
    } else if (bgRef) {
      fill = themeRefFill(bgRef, env, box);
    }
    return { fill: fill ?? { type: 'solid', color: '#FFFFFF' }, raw: env.raw, lost: env.lost };
  }
  return { fill: { type: 'solid', color: '#FFFFFF' }, raw: {}, lost: [] };
}

/** Fundo efetivo do slide (`p:bg` do slide → layout → mestre; `bgRef` usa o tema). */
export function convertBackground(sctx: SlideContext): Fill {
  return convertBackgroundOrigin(sctx).fill;
}

/** Lê um preenchimento DrawingML (`a:noFill`, `a:solidFill`, `a:gradFill`, `a:blipFill`, `a:pattFill`, `a:grpFill`). */
export function convertFill(spPrOrParent: XElement | undefined, sctx: ShapeContext): Fill | undefined {
  const el = findFillElement(spPrOrParent);
  if (!el) return undefined;
  const env = paintEnv(sctx.slide, sctx.slide.rels, {});
  if (sctx.groupFill) env.groupFill = sctx.groupFill;
  return fillFromElement(el, env);
}

// ---------------------------------------------------------------------------
// Formas do layout/mestre
// ---------------------------------------------------------------------------

/** Partes já avisadas, por coletor de avisos E pacote (outro `ImportContext` avisa de novo). */
const warnedMasterParts = new WeakMap<
  SlideContext['file']['ctx']['warnings'],
  WeakMap<SlideContext['file']['pkg'], Set<string>>
>();

/**
 * O PowerPoint desenha nos slides as formas NÃO-placeholder do layout e do mestre (logotipos,
 * molduras), salvo `showMasterSp="0"`. O formato não tem camada de layout (F5): elas não são
 * importadas — avisa UMA vez por parte e por importação (`slide.placeholder`). Nos 6 jogos não há nenhuma.
 */
export function warnMasterShapes(sctx: SlideContext): void {
  const pkg = sctx.file.pkg;
  const sink = sctx.file.ctx.warnings;
  let byPkg = warnedMasterParts.get(sink);
  if (!byPkg) warnedMasterParts.set(sink, (byPkg = new WeakMap()));
  let seen = byPkg.get(pkg);
  if (!seen) byPkg.set(pkg, (seen = new Set()));
  const hosts = [sctx.layout, sctx.master];
  if (attr(sctx.xml, 'showMasterSp') === '0') return;
  for (const host of hosts) {
    if (!host.part || seen.has(host.part)) continue;
    seen.add(host.part);
    const tree = child(child(host.xml, NS.p, 'cSld'), NS.p, 'spTree');
    const shapes = tree
      ? elementsResolved(tree).filter(
          (e) =>
            e.uri === NS.p &&
            ['sp', 'pic', 'grpSp', 'cxnSp', 'graphicFrame'].includes(e.local) &&
            !child(child(nvOf(e), NS.p, 'nvPr'), NS.p, 'ph'),
        )
      : [];
    if (shapes.length) {
      // W19 (PPTX-06): em português simples, com os nomes das formas e onde elas apareceriam (antes: "N forma(s) de
      // ppt/slideMasters/slideMaster1.xml não importada(s) (sem camada de layout)", no meio dos espaços reservados)
      const names = shapes.map((e) => attr(child(nvOf(e), NS.p, 'cNvPr'), 'name') ?? '').filter((n) => n);
      const shown = names.slice(0, MASTER_SHAPE_NAMES).map((n) => `«${n}»`);
      const list = shown.length
        ? ` (${listPt(shown)}${names.length > shown.length ? ` e mais ${names.length - shown.length}` : ''})`
        : '';
      const isMaster = host === sctx.master;
      const layoutName = attr(child(host.xml, NS.p, 'cSld'), 'name');
      const n = shapes.length;
      const what = n === 1 ? `1 forma${list} não aparece` : `${n} formas${list} não aparecem`;
      sctx.warn(
        'slide.placeholder',
        isMaster
          ? `Slide Mestre: ${what} em nenhum slide — o VNbobo ainda não importa as formas do Slide Mestre e dos layouts (copie-as para os slides que precisam delas)`
          : `layout${layoutName ? ` «${layoutName}»` : ''}: ${what} nos slides com este layout — o VNbobo ainda não importa as formas do Slide Mestre e dos layouts (copie-as para os slides que precisam delas)`,
        { data: { part: host.part, shapes: n, names } },
      );
    }
    if (host === sctx.layout && attr(host.xml, 'showMasterSp') === '0') break;
  }
}

/** Quantos nomes de forma do mestre/layout citar no aviso. */
const MASTER_SHAPE_NAMES = 3;

/** "a", "a e b", "a, b e c". */
function listPt(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Controles ActiveX (`p:cSld/p:controls`)
// ---------------------------------------------------------------------------

/** CLSIDs dos controles MS Forms. */
const CONTROL_CLASSES: Readonly<Record<string, 'textInput' | 'label' | 'button'>> = {
  '8BD21D10-EC42-11CE-9E0D-00AA006002F3': 'textInput',
  '978C9E23-D4B0-11CE-BF2D-00AA003F40D0': 'label',
  'D7053240-CE69-11CD-A777-00DD01143C57': 'button',
};

/** Nome de variável válido a partir do nome do controle (`TextBox1`). */
export function controlVariableName(name: string): string {
  const s = name.replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(s) ? s : `_${s}`;
}

/**
 * Controles ActiveX do slide (`p:controls`), pela imagem do `mc:Fallback` (posição): TextBox →
 * `control textInput` (variável = nome do controle), Label → `control label` com a legenda lida da persistência
 * do controle (W19, `activex.ts`; ilegível = rótulo vazio + aviso `control.unsupported`); outros →
 * imagem de pré-visualização + `control.unsupported`. Os controles ficam POR CIMA dos shapes
 * (como no PowerPoint). ID: o `spid` do `mc:Choice` (ID real do shape), senão o do `p:pic`.
 */
export async function convertControls(sctx: SlideContext): Promise<SceneObject[]> {
  const controls = child(child(sctx.xml, NS.p, 'cSld'), NS.p, 'controls');
  if (!controls) return [];
  const out: SceneObject[] = [];
  for (const item of elements(controls)) {
    let choice: XElement | undefined;
    let ctl: XElement | undefined;
    if (item.uri === NS.mc && item.local === 'AlternateContent') {
      choice = children(item, NS.mc, 'Choice')
        .map((ch) => child(ch, NS.p, 'control'))
        .find((x) => !!x);
      ctl = resolveAlternateContent(item).find((e) => e.uri === NS.p && e.local === 'control');
    } else if (item.uri === NS.p && item.local === 'control') ctl = item;
    if (!ctl) continue;
    const name = attr(ctl, 'name') ?? attr(choice, 'name') ?? '';
    const pic = child(ctl, NS.p, 'pic');
    if (!pic) {
      sctx.warn('control.unsupported', `controle ActiveX "${name}" sem imagem de posição (ignorado)`, {
        shapeName: name,
      });
      continue;
    }
    const rel = sctx.rels.get(attr(ctl, 'id', NS.r) ?? attr(choice, 'id', NS.r) ?? '');
    let clsid = '';
    let ocx: XElement | undefined;
    if (rel && !rel.external && sctx.file.pkg.has(rel.target)) {
      ocx = await sctx.file.pkg.xml(rel.target);
      clsid = (attr(ocx, 'classid', NS.ax) ?? attr(ocx, 'classid') ?? '').replace(/[{}]/g, '').toUpperCase();
    }
    const type = CONTROL_CLASSES[clsid];
    // W19 (PPTX-13): a legenda do rótulo, da persistência do controle (`undefined` = não deu para ler)
    const caption =
      type === 'label' && rel && ocx ? await readLabelCaption(sctx.file.pkg, rel.target, ocx, clsid) : undefined;
    // A pré-visualização é convertida com avisos RETIDOS: o `cNvPr id` do `p:pic` do Fallback
    // pode colidir com shapes reais do slide, então os avisos saem com o ID do CONTROLE; e os
    // de imagem (`image.*`, ex. WMF) somem quando a imagem não é usada (textInput/label).
    const pending: Parameters<SlideContext['warn']>[] = [];
    const quiet: SlideContext = { ...sctx, warn: (...args) => void pending.push(args) };
    const converted = convertPic(pic, { slide: quiet, ancestors: [] }, IDENTITY);
    const spid = Number(attr(choice, 'spid'));
    const hasSpid = Number.isInteger(spid) && spid > 0;
    const usesPreview = type !== 'textInput' && type !== 'label';
    const controlId = hasSpid
      ? sctx.objectId(spid)
      : (converted?.id ?? sctx.objectId(num(child(nvOf(pic), NS.p, 'cNvPr'), 'id', 0)));
    for (const [code, message, where] of pending) {
      if (!usesPreview && code.startsWith('image.')) continue;
      sctx.warn(code, message, { ...where, objectId: controlId, shapeName: name || where?.shapeName || '' });
    }
    if (!converted) continue;
    converted.id = controlId;
    if (converted.origin && hasSpid) converted.origin.shapeId = spid;
    if (converted.origin) {
      converted.origin.element = 'control';
      converted.origin.name = name || converted.origin.name;
    }
    converted.name = name || converted.name;
    if (type === 'textInput' || type === 'label') {
      const { id, x, y, w, h, rot, flipH, flipV, hidden, alt, origin } = converted;
      const obj: ControlObject = {
        id,
        name: converted.name,
        kind: 'control',
        x,
        y,
        w,
        h,
        control:
          type === 'textInput'
            ? { type: 'textInput', variable: controlVariableName(name) }
            : { type: 'label', text: literalTemplate(caption ?? '') },
      };
      if (rot) obj.rot = rot;
      if (flipH) obj.flipH = flipH;
      if (flipV) obj.flipV = flipV;
      if (hidden) obj.hidden = hidden;
      if (alt) obj.alt = alt;
      if (origin) {
        // `raw`/`lost` da pré-visualização não se aplicam ao controle (a imagem não é usada).
        const o = { ...origin };
        delete o.raw;
        delete o.lost;
        // o texto lido entra; a fonte e as cores do rótulo original, não (o rótulo usa a letra padrão)
        if (type === 'label') o.lost = [caption === undefined ? 'label.caption' : 'label.style'];
        obj.origin = o;
      }
      if (type === 'label' && caption === undefined)
        // W19 (PPTX-13): sem a legenda o rótulo entra VAZIO — aviso de verdade, não "convertido"
        sctx.warn(
          'control.unsupported',
          `rótulo ActiveX "${name}": o texto dele não foi importado (não deu para ler o controle) — o rótulo entra vazio; escreva o texto no editor`,
          { objectId: id, shapeName: name },
        );
      else
        sctx.warn('control.activex', `controle ActiveX "${name}" → ${obj.control.type}`, {
          objectId: id,
          shapeName: name,
        });
      out.push(obj);
    } else {
      sctx.warn('control.unsupported', `controle ActiveX "${name}" (${clsid || 'classe desconhecida'}) → imagem`, {
        objectId: converted.id,
        shapeName: name,
      });
      out.push(converted);
    }
  }
  return out;
}
