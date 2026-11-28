/**
 * Pintura DrawingML → formato: preenchimentos (`Fill`), contornos (`Line`), efeitos
 * (`Effects`, `scene3d`; `sp3d` → `origin.raw`), referências de imagem (`ImageRef`, recorte,
 * alfa, `ColorOp`, `svgBlip`; `.wdp` ignorado) e o cache de mídia por pacote.
 *
 * Mídia: `convertShapeTree` é SÍNCRONO, mas ler bytes do pacote é assíncrono. Por isso o
 * orquestrador chama `preloadSlideMedia(sctx)` antes (`convertSlide` já faz): registra as
 * imagens/mídias das relações do slide (e do layout/mestre, para o fundo) em
 * `ctx.assets`, e as funções daqui só consultam o cache (`assetOfRel`).
 *
 * Dono: agente IMPORTER-CORE.
 */
import {
  ORIGIN_RAW_MAX_CHARS,
  emuToPt,
  round,
  type AssetId,
  type Color,
  type ColorOp,
  type Effects,
  type Fill,
  type GradientFill,
  type GradientStop,
  type ImageFill,
  type ImageRef,
  type ImageTile,
  type Insets,
  type Line,
  type LineDashPreset,
  type LineEnd,
  type OuterShadow,
  type RectAlign,
  type Reflection,
  type Scene3D,
  type SolidFill,
} from '@vnbobo/format';
import type { AssetRegistry, SlideContext, WarningLocation } from '../context.ts';
import { registerAssetAsync } from '../media/media.ts';
import { baseName, type OoxmlPackage, type Relationships } from '../pkg/package.ts';
import { NS, attr, child, children, elements, serializeXml, type XElement } from '../pkg/xml.ts';
import { resolveColor, themeFillStyle, type Theme } from '../theme/theme.ts';

/** Ambiente de pintura de um objeto (ou do fundo). */
export interface PaintEnv {
  slide: SlideContext;
  theme: Theme;
  /** Relações da parte onde o XML está (slide, layout ou mestre). */
  rels: Relationships;
  groupFill?: Fill;
  where: Omit<WarningLocation, 'chapter' | 'slideId'>;
  /** XML original de recursos sem campo (vai para `origin.raw`). */
  raw: Record<string, string>;
  /** Recursos aproximados/descartados (vai para `origin.lost`). */
  lost: string[];
}

export function paintEnv(
  slide: SlideContext,
  rels: Relationships,
  where: PaintEnv['where'],
  theme = slide.theme,
): PaintEnv {
  return { slide, theme, rels, where, raw: {}, lost: [] };
}

const warn = (
  env: PaintEnv,
  code: Parameters<SlideContext['warn']>[0],
  message: string,
  data?: WarningLocation['data'],
): void => env.slide.warn(code, message, data ? { ...env.where, data } : env.where);

/** Guarda o XML original canônico em `raw` (respeitando `ORIGIN_RAW_MAX_CHARS`) e anota em `lost`. */
export function keepRaw(env: Pick<PaintEnv, 'raw' | 'lost'>, el: XElement, lostName?: string): void {
  const xml = serializeXml(el);
  if (xml.length <= ORIGIN_RAW_MAX_CHARS) env.raw[el.name] = xml;
  else env.lost.push(`${el.name}: XML com ${xml.length} caracteres (acima de ${ORIGIN_RAW_MAX_CHARS})`);
  if (lostName && !env.lost.includes(lostName)) env.lost.push(lostName);
}

// ---------------------------------------------------------------------------
// Números OOXML
// ---------------------------------------------------------------------------

export function num(el: XElement | undefined, name: string, fallback: number): number {
  const v = attr(el, name);
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}
/** EMU → pt, arredondado a 3 casas. */
export const pt = (emu: number): number => round(emuToPt(emu), 3);
/** Percentual OOXML (100 000 = 1) → fração. */
export const frac = (v: number): number => round(v / 100000, 6);
/** Ângulo OOXML (60 000 = 1°) → graus. */
export const deg = (v: number): number => round(v / 60000, 4);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------------------
// Cache de mídia por pacote
// ---------------------------------------------------------------------------

/**
 * Cache por REGISTRO de assets E por pacote: o mesmo pacote aberto convertido sob outro
 * `ImportContext` (testes, CLI, prévia do editor) precisa registrar os bytes no registro NOVO —
 * com a chave só pelo pacote, o 2º contexto citaria assets que não estão no `project.assets`.
 */
const mediaCache = new WeakMap<AssetRegistry, WeakMap<OoxmlPackage, Map<string, AssetId | null>>>();
const MEDIA_REL_TYPES = new Set(['image', 'media', 'audio', 'video']);

function cacheOf(sctx: SlideContext): Map<string, AssetId | null> {
  const assets = sctx.file.ctx.assets;
  const pkg = sctx.file.pkg;
  let byPkg = mediaCache.get(assets);
  if (!byPkg) mediaCache.set(assets, (byPkg = new WeakMap()));
  let m = byPkg.get(pkg);
  if (!m) byPkg.set(pkg, (m = new Map()));
  return m;
}

/** Registra (uma vez por registro de assets e pacote) os bytes de cada parte de mídia das relações dadas. */
export async function preloadRels(sctx: SlideContext, rels: Relationships): Promise<void> {
  const pkg = sctx.file.pkg;
  const cache = cacheOf(sctx);
  for (const r of rels.values()) {
    if (r.external || !MEDIA_REL_TYPES.has(r.type) || cache.has(r.target)) continue;
    if (!pkg.has(r.target)) {
      cache.set(r.target, null);
      sctx.warn('pkg.partMissing', `mídia ${r.target} referenciada (${r.id}) mas ausente no pacote`);
      continue;
    }
    const bytes = await pkg.read(r.target);
    // ponto ASSÍNCRONO: SHA-256 pelo `crypto.subtle` no Worker e contrapressão do sink (F7, I1)
    const id = await registerAssetAsync(
      sctx.file.ctx.assets,
      bytes,
      { file: pkg.fileName, part: r.target },
      baseName(r.target),
    );
    cache.set(r.target, id);
  }
}

/**
 * Pré-carrega a mídia de um slide: relações do slide, do layout e do mestre (fundos). Chame
 * antes de `convertShapeTree`/`convertBackground`/`convertFill` (o `convertSlide` já chama).
 */
export async function preloadSlideMedia(sctx: SlideContext): Promise<void> {
  await preloadRels(sctx, sctx.rels);
  await preloadRels(sctx, sctx.layout.rels);
  await preloadRels(sctx, sctx.master.rels);
  // `a:blipFill` dos estilos do tema (`fillRef`/`bgRef`) cita as relações da parte do tema.
  if (sctx.theme.rels) await preloadRels(sctx, sctx.theme.rels);
}

/**
 * AssetId de uma relação (`r:embed`). `undefined` = relação inexistente/externa ou mídia não
 * pré-carregada; `null` = parte ausente no pacote.
 */
export function assetOfRel(env: PaintEnv, rId: string | undefined): AssetId | null | undefined {
  if (!rId) return undefined;
  const r = env.rels.get(rId);
  if (!r || r.external) return undefined;
  return cacheOf(env.slide).get(r.target);
}

/**
 * W19 (PPTX-04): `assetOfRel` por uma relação do PRÓPRIO slide (o som de um hyperlink — `a:snd r:embed` — e o de
 * uma animação — `p:sndTgt r:embed`): a mídia do slide já foi pré-carregada (`preloadSlideMedia`), então dá para
 * citar o asset no passo síncrono.
 */
export function slideAssetOfRel(sctx: SlideContext, rId: string | undefined): AssetId | null | undefined {
  if (!rId) return undefined;
  const r = sctx.rels.get(rId);
  if (!r || r.external) return undefined;
  return cacheOf(sctx).get(r.target);
}

// ---------------------------------------------------------------------------
// Cores
// ---------------------------------------------------------------------------

export function colorOf(el: XElement | undefined, env: PaintEnv, phClr?: Color, fallback: Color = '#000000'): Color {
  return resolveColor(el, env.theme, phClr) ?? fallback;
}

// ---------------------------------------------------------------------------
// Preenchimentos
// ---------------------------------------------------------------------------

const FILL_LOCALS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']);

/** Primeiro elemento de preenchimento filho (`a:solidFill`… ou `p:blipFill`). */
export function findFillElement(parent: XElement | undefined): XElement | undefined {
  if (!parent) return undefined;
  return elements(parent).find((e) => (e.uri === NS.a || e.uri === NS.p) && FILL_LOCALS.has(e.local));
}

function insetsOf(el: XElement | undefined): Insets | undefined {
  if (!el) return undefined;
  const v = { l: frac(num(el, 'l', 0)), t: frac(num(el, 't', 0)), r: frac(num(el, 'r', 0)), b: frac(num(el, 'b', 0)) };
  return v.l || v.t || v.r || v.b ? v : undefined;
}

export function gradientOf(el: XElement, env: PaintEnv, phClr?: Color): GradientFill | undefined {
  const stops: GradientStop[] = children(child(el, NS.a, 'gsLst'), NS.a, 'gs')
    .map((gs) => ({ pos: frac(num(gs, 'pos', 0)), color: colorOf(gs, env, phClr) }))
    .sort((a, b) => a.pos - b.pos);
  if (stops.length === 0) return undefined;
  const lin = child(el, NS.a, 'lin');
  const path = child(el, NS.a, 'path');
  const g: GradientFill = { type: 'gradient', kind: 'linear', stops };
  if (path) {
    const p = attr(path, 'path');
    g.kind = p === 'circle' ? 'radial' : p === 'rect' ? 'rect' : 'shape';
    const focus = insetsOf(child(path, NS.a, 'fillToRect'));
    if (focus) g.focus = focus;
  } else {
    g.angle = deg(num(lin, 'ang', 0));
    if (attr(lin, 'scaled') === '1' || attr(lin, 'scaled') === 'true') g.scaled = true;
  }
  const tileRect = insetsOf(child(el, NS.a, 'tileRect'));
  if (tileRect) g.tileRect = tileRect;
  if (attr(el, 'rotWithShape') === '0' || attr(el, 'rotWithShape') === 'false') g.rotateWithShape = false;
  return g;
}

const UNSUPPORTED_BLIP_FX = new Set([
  'alphaBiLevel',
  'alphaCeiling',
  'alphaFloor',
  'alphaInv',
  'alphaMod',
  'alphaRepl',
  'blur',
  'clrRepl',
  'fillOverlay',
  'hsl',
  'tint',
]);

/**
 * `a:blip` (dentro de `a:blipFill`/`p:blipFill`) → `ImageRef`. `null` = imagem ausente
 * (já avisado). `display` = tamanho (pt) em que a imagem INTEIRA aparece (para o pipeline).
 */
export function imageRefOf(blipFill: XElement, env: PaintEnv, display?: { w: number; h: number }): ImageRef | null {
  const blip = child(blipFill, NS.a, 'blip');
  const embed = attr(blip, 'embed', NS.r);
  const link = attr(blip, 'link', NS.r);
  const asset = assetOfRel(env, embed);
  if (!asset) {
    const target = embed ? env.rels.get(embed)?.target : link ? env.rels.get(link)?.target : undefined;
    const why =
      link && !embed
        ? `imagem vinculada fora do arquivo (${target ?? link})`
        : asset === undefined && embed && env.rels.get(embed) && !env.rels.get(embed)?.external
          ? `imagem ${target} não pré-carregada (chame preloadSlideMedia)`
          : `imagem ausente (${embed ?? 'sem r:embed'})`;
    warn(env, 'image.missing', why);
    env.lost.push('blip');
    return null;
  }
  const ref: ImageRef = { asset };
  const crop = insetsOf(child(blipFill, NS.a, 'srcRect'));
  if (crop) ref.crop = crop;
  const ops: ColorOp[] = [];
  for (const fx of elements(blip ?? blipFill)) {
    if (fx.uri !== NS.a) continue;
    switch (fx.local) {
      case 'alphaModFix': {
        const a = clamp(frac(num(fx, 'amt', 100000)), 0, 1);
        if (a < 1) ref.alpha = a;
        break;
      }
      case 'duotone': {
        const cols = elements(fx);
        ops.push({ op: 'duotone', dark: colorOf(cols[0], env), light: colorOf(cols[1], env, undefined, '#FFFFFF') });
        break;
      }
      case 'clrChange':
        ops.push({
          op: 'clrChange',
          from: colorOf(child(fx, NS.a, 'clrFrom'), env),
          to: colorOf(child(fx, NS.a, 'clrTo'), env),
        });
        break;
      case 'grayscl':
        ops.push({ op: 'grayscale' });
        break;
      case 'biLevel':
        ops.push({ op: 'biLevel', threshold: clamp(frac(num(fx, 'thresh', 50000)), 0, 1) });
        break;
      case 'lum': {
        const bright = clamp(frac(num(fx, 'bright', 0)), -1, 1);
        const contrast = clamp(frac(num(fx, 'contrast', 0)), -1, 1);
        if (bright || contrast) ops.push({ op: 'lum', bright, contrast });
        break;
      }
      case 'extLst':
        for (const ext of children(fx, NS.a, 'ext')) {
          for (const e of elements(ext)) {
            if (e.uri === NS.a14 && e.local === 'imgProps') {
              warn(env, 'image.wdpIgnored', 'camada de edição .wdp (a14:imgLayer) ignorada; o blip já tem os efeitos');
            } else if (e.uri === NS.asvg && e.local === 'svgBlip') {
              const svg = assetOfRel(env, attr(e, 'embed', NS.r));
              if (svg) ref.svg = svg;
            }
          }
        }
        break;
      default:
        if (UNSUPPORTED_BLIP_FX.has(fx.local)) {
          warn(env, 'image.colorOpUnsupported', `ajuste de imagem a:${fx.local} não suportado`);
          keepRaw(env, fx, fx.local);
        }
    }
  }
  if (ops.length) ref.colorOps = ops;
  if (display) env.slide.file.ctx.assets.noteDisplay(asset, display.w, display.h);
  return ref;
}

const TILE_ALIGN = new Set<RectAlign>(['tl', 't', 'tr', 'l', 'ctr', 'r', 'bl', 'b', 'br']);

/** `a:tile` → `ImageTile` em pt (px × 72 / dpi da imagem × escala; 96 dpi sem metadado). */
export function tileOf(tile: XElement, asset: AssetId, env: PaintEnv): ImageTile {
  const entry = env.slide.file.ctx.assets.get(asset);
  const dpiX = entry?.dpi?.x ?? 96;
  const dpiY = entry?.dpi?.y ?? 96;
  const sx = num(tile, 'sx', 100000) / 100000;
  const sy = num(tile, 'sy', 100000) / 100000;
  if (!entry?.w || !entry.h)
    warn(env, 'image.missing', `ladrilho sem tamanho conhecido da imagem ${asset} (usado 96 px)`);
  const t: ImageTile = {
    w: Math.max(0.001, round((((entry?.w ?? 96) * 72) / dpiX) * Math.abs(sx || 1), 3)),
    h: Math.max(0.001, round((((entry?.h ?? 96) * 72) / dpiY) * Math.abs(sy || 1), 3)),
    offsetX: pt(num(tile, 'tx', 0)),
    offsetY: pt(num(tile, 'ty', 0)),
  };
  const flip = attr(tile, 'flip');
  if (flip === 'x' || flip === 'y' || flip === 'xy') t.flip = flip;
  const algn = attr(tile, 'algn') as RectAlign | undefined;
  if (algn && algn !== 'tl' && TILE_ALIGN.has(algn)) t.align = algn;
  keepRaw(env, tile);
  env.slide.file.ctx.assets.noteDisplay(asset, t.w, t.h);
  return t;
}

/** `a:blipFill` como PREENCHIMENTO (forma, fundo, texto). `box` = caixa de referência (pt). */
export function imageFillOf(el: XElement, env: PaintEnv, box?: { w: number; h: number }): ImageFill | undefined {
  const stretchEl = child(child(el, NS.a, 'stretch'), NS.a, 'fillRect');
  const stretch = insetsOf(stretchEl);
  const tileEl = child(el, NS.a, 'tile');
  const crop = insetsOf(child(el, NS.a, 'srcRect'));
  let display: { w: number; h: number } | undefined;
  if (box && !tileEl) {
    const fw = (1 - (stretch?.l ?? 0) - (stretch?.r ?? 0)) / Math.max(0.01, 1 - (crop?.l ?? 0) - (crop?.r ?? 0));
    const fh = (1 - (stretch?.t ?? 0) - (stretch?.b ?? 0)) / Math.max(0.01, 1 - (crop?.t ?? 0) - (crop?.b ?? 0));
    display = { w: box.w * Math.abs(fw), h: box.h * Math.abs(fh) };
  }
  const image = imageRefOf(el, env, display);
  if (!image) return undefined;
  const fill: ImageFill = { type: 'image', image, mode: tileEl ? 'tile' : 'stretch' };
  if (tileEl) fill.tile = tileOf(tileEl, image.asset, env);
  else if (stretch) fill.stretchInsets = stretch;
  if (attr(el, 'rotWithShape') === '0' || attr(el, 'rotWithShape') === 'false') fill.rotateWithShape = false;
  return fill;
}

/**
 * Converte UM elemento de preenchimento. `phClr` = cor de espaço reservado (estilos do tema).
 * `grpFill` usa `env.groupFill` (cópia; não sólido avisa `fill.groupGradient`).
 */
export function fillFromElement(
  el: XElement,
  env: PaintEnv,
  phClr?: Color,
  box?: { w: number; h: number },
): Fill | undefined {
  switch (el.local) {
    case 'noFill':
      return { type: 'none' };
    case 'solidFill':
      return { type: 'solid', color: colorOf(el, env, phClr) };
    case 'gradFill':
      return gradientOf(el, env, phClr) ?? { type: 'none' };
    case 'blipFill':
      return imageFillOf(el, env, box) ?? { type: 'none' };
    case 'pattFill':
      warn(env, 'fill.pattern', `padrão ${attr(el, 'prst') ?? '?'}`);
      return {
        type: 'pattern',
        preset: attr(el, 'prst') || 'pct5',
        fg: colorOf(child(el, NS.a, 'fgClr'), env, phClr, '#000000'),
        bg: colorOf(child(el, NS.a, 'bgClr'), env, phClr, '#FFFFFF'),
      };
    case 'grpFill': {
      const g = env.groupFill;
      if (!g) return { type: 'none' };
      if (g.type !== 'solid' && g.type !== 'none') {
        warn(env, 'fill.groupGradient', `preenchimento de grupo (${g.type}) copiado para o filho`);
        env.lost.push('grpFill');
      }
      return structuredClone(g);
    }
    default:
      return undefined;
  }
}

/** Preenchimento de um `spPr` com fallback para `p:style/a:fillRef`. `undefined` = nada definido. */
export function shapeFillOf(
  spPr: XElement | undefined,
  style: XElement | undefined,
  env: PaintEnv,
  box?: { w: number; h: number },
): Fill | undefined {
  const own = findFillElement(spPr);
  if (own) return fillFromElement(own, env, undefined, box);
  const ref = child(style, NS.a, 'fillRef');
  return ref ? themeRefFill(ref, env, box) : undefined;
}

const NO_RELS: Relationships = new Map();

/**
 * Preenchimento por referência ao tema (`a:fillRef` de `p:style` ou `p:bgRef` do fundo): `idx`
 * 0 = nenhum, 1..999 = `fillStyleLst`, 1001+ = `bgFillStyleLst`; a cor do elemento é o `phClr`.
 */
export function themeRefFill(ref: XElement, env: PaintEnv, box?: { w: number; h: number }): Fill | undefined {
  const idx = num(ref, 'idx', 0);
  if (idx === 0) return { type: 'none' };
  const st = themeFillStyle(env.theme, idx);
  const phClr = resolveColor(ref, env.theme) ?? undefined;
  if (!st) return phClr ? { type: 'solid', color: phClr } : undefined;
  // O `r:embed` de um estilo do tema é das relações do TEMA (as do slide dariam a imagem errada).
  // `raw`/`lost` são os mesmos objetos (a cópia rasa os compartilha).
  const themeEnv: PaintEnv = st.local === 'blipFill' ? { ...env, rels: env.theme.rels ?? NO_RELS } : env;
  return fillFromElement(st, themeEnv, phClr, box);
}

/** Fatores do ponto de alinhamento (`RectAlign`) na caixa: tl = (0, 0), ctr = (½, ½), br = (1, 1). */
function alignFactors(a: RectAlign | undefined): [number, number] {
  const s = a ?? 'tl';
  const fx = s === 'tl' || s === 'l' || s === 'bl' ? 0 : s === 'tr' || s === 'r' || s === 'br' ? 1 : 0.5;
  const fy = s === 'tl' || s === 't' || s === 'tr' ? 0 : s === 'bl' || s === 'b' || s === 'br' ? 1 : 0.5;
  return [fx, fy];
}

/**
 * Preenchimento do FUNDO DO SLIDE visto através de uma forma (`p:sp useBgFill="1"`): o fundo
 * (cuja caixa de referência é o slide inteiro, `stage` em pt) re-expresso na caixa da forma
 * (`box`, em pt NO SLIDE), para que o renderer desenhe exatamente a parte do fundo que está
 * atrás dela (sem rotação/espelho — quem chama avisa o caso aproximado).
 * - sólido/nenhum/padrão: copiados;
 * - imagem esticada: `stretchInsets` = retângulo da imagem no slide (o `stage` com os
 *   `stretchInsets` do próprio fundo) em frações da caixa — normalmente NEGATIVOS (a imagem passa
 *   da caixa e é recortada por ela); o `ImageRef` (recorte, alfa, cores) é o mesmo;
 * - ladrilho: mesma grade — origem do 1º ladrilho no slide (regra `ImageTile.align` + offset)
 *   menos a posição da caixa, com alinhamento `tl`;
 * - gradiente: `tileRect` = o retângulo do gradiente no slide em frações da caixa (`shape` vira
 *   `rect`: no fundo, a "forma" é o retângulo do slide).
 * Caixa sem área: `none` (nada aparece; evita divisão por zero).
 */
export function backgroundInBox(
  bg: Fill,
  box: { x: number; y: number; w: number; h: number },
  stage: { w: number; h: number },
): Fill {
  if (bg.type !== 'image' && bg.type !== 'gradient') return structuredClone(bg);
  if (!(box.w > 0) || !(box.h > 0)) return { type: 'none' };
  /** Retângulo no slide (`stage` menos as margens em fração) → margens em fração da caixa. */
  const insetsIn = (ins: Insets | undefined): Insets => {
    const x0 = (ins?.l ?? 0) * stage.w;
    const y0 = (ins?.t ?? 0) * stage.h;
    const x1 = stage.w - (ins?.r ?? 0) * stage.w;
    const y1 = stage.h - (ins?.b ?? 0) * stage.h;
    return {
      l: round((x0 - box.x) / box.w, 6),
      t: round((y0 - box.y) / box.h, 6),
      r: round((box.x + box.w - x1) / box.w, 6),
      b: round((box.y + box.h - y1) / box.h, 6),
    };
  };
  const nonZero = (i: Insets): boolean => !!(i.l || i.t || i.r || i.b);
  if (bg.type === 'gradient') {
    const g = structuredClone(bg);
    const tileRect = insetsIn(bg.tileRect);
    if (nonZero(tileRect)) g.tileRect = tileRect;
    else delete g.tileRect;
    if (g.kind === 'shape') g.kind = 'rect';
    g.rotateWithShape = false;
    return g;
  }
  const f = structuredClone(bg);
  f.rotateWithShape = false;
  if (bg.mode === 'tile' && bg.tile) {
    const t = bg.tile;
    const [ax, ay] = alignFactors(t.align);
    const tile: ImageTile = {
      ...structuredClone(t),
      offsetX: round(ax * stage.w - ax * t.w + t.offsetX - box.x, 3),
      offsetY: round(ay * stage.h - ay * t.h + t.offsetY - box.y, 3),
    };
    delete tile.align;
    f.tile = tile;
    return f;
  }
  const stretch = insetsIn(bg.stretchInsets);
  if (nonZero(stretch)) f.stretchInsets = stretch;
  else delete f.stretchInsets;
  return f;
}

// ---------------------------------------------------------------------------
// Contornos
// ---------------------------------------------------------------------------

const DASH_PRESETS = new Set<LineDashPreset>([
  'solid',
  'dot',
  'dash',
  'lgDash',
  'dashDot',
  'lgDashDot',
  'lgDashDotDot',
  'sysDash',
  'sysDot',
  'sysDashDot',
  'sysDashDotDot',
]);
const END_TYPES = new Set<LineEnd['type']>(['none', 'triangle', 'stealth', 'diamond', 'oval', 'arrow']);
const END_SIZES = new Set(['sm', 'med', 'lg']);

function lineEndOf(el: XElement | undefined): LineEnd | undefined {
  const type = attr(el, 'type') as LineEnd['type'] | undefined;
  if (!type || type === 'none' || !END_TYPES.has(type)) return undefined;
  const end: LineEnd = { type };
  const w = attr(el, 'w');
  const len = attr(el, 'len');
  if (w && END_SIZES.has(w)) end.w = w as NonNullable<LineEnd['w']>;
  if (len && END_SIZES.has(len)) end.len = len as NonNullable<LineEnd['len']>;
  return end;
}

/**
 * `a:ln` do `spPr` mesclado com a linha do tema (`p:style/a:lnRef`). Sem linha visível =
 * `undefined` (o formato representa "sem contorno" pela ausência do campo).
 */
export function lineOf(spPr: XElement | undefined, style: XElement | undefined, env: PaintEnv): Line | undefined {
  const lnRef = child(style, NS.a, 'lnRef');
  const refIdx = num(lnRef, 'idx', 0);
  const base = refIdx > 0 ? env.theme.lineStyles[refIdx - 1] : undefined;
  const phClr = base ? (resolveColor(lnRef, env.theme) ?? undefined) : undefined;
  const ln = child(spPr, NS.a, 'ln');
  if (!base && !ln) return undefined;
  const layers = [base, ln].filter((x): x is XElement => !!x);
  const pick = <T>(fn: (l: XElement) => T | undefined): T | undefined => {
    let v: T | undefined;
    for (const l of layers) {
      const x = fn(l);
      if (x !== undefined) v = x;
    }
    return v;
  };
  // Preenchimento: o do `a:ln` explícito vence o do tema.
  let fillEl: XElement | undefined;
  let fillPh: Color | undefined;
  for (const l of layers) {
    const f = elements(l).find(
      (e) => e.uri === NS.a && ['noFill', 'solidFill', 'gradFill', 'pattFill'].includes(e.local),
    );
    if (f) {
      fillEl = f;
      fillPh = l === base ? phClr : undefined;
    }
  }
  if (!fillEl || fillEl.local === 'noFill') return undefined;
  let fill: SolidFill | GradientFill;
  if (fillEl.local === 'solidFill') fill = { type: 'solid', color: colorOf(fillEl, env, fillPh) };
  else if (fillEl.local === 'gradFill') {
    const g = gradientOf(fillEl, env, fillPh);
    if (!g) return undefined;
    warn(env, 'line.gradient', 'contorno com gradiente');
    fill = g;
  } else {
    warn(env, 'fill.pattern', 'contorno com padrão aproximado pela cor de frente');
    fill = { type: 'solid', color: colorOf(child(fillEl, NS.a, 'fgClr'), env, fillPh) };
  }
  const line: Line = {
    width: pt(pick((l) => (attr(l, 'w') !== undefined ? num(l, 'w', 9525) : undefined)) ?? 9525),
    fill,
  };
  const cap = pick((l) => attr(l, 'cap'));
  if (cap === 'rnd') line.cap = 'round';
  else if (cap === 'sq') line.cap = 'square';
  const cmpd = pick((l) => attr(l, 'cmpd'));
  if (cmpd && cmpd !== 'sng' && ['dbl', 'thickThin', 'thinThick', 'tri'].includes(cmpd))
    line.compound = cmpd as NonNullable<Line['compound']>;
  if (pick((l) => attr(l, 'algn')) === 'in') line.align = 'in';
  const dash = pick((l): Line['dash'] | undefined => {
    const p = attr(child(l, NS.a, 'prstDash'), 'val') as LineDashPreset | undefined;
    if (p && DASH_PRESETS.has(p)) return p;
    const cd = child(l, NS.a, 'custDash');
    if (cd) {
      return {
        custom: children(cd, NS.a, 'ds').map((ds) => ({
          dash: Math.max(0, num(ds, 'd', 100000) / 100000),
          space: Math.max(0, num(ds, 'sp', 100000) / 100000),
        })),
      };
    }
    return undefined;
  });
  if (dash && dash !== 'solid') line.dash = dash;
  const join = pick((l) =>
    child(l, NS.a, 'round')
      ? 'round'
      : child(l, NS.a, 'bevel')
        ? 'bevel'
        : child(l, NS.a, 'miter')
          ? 'miter'
          : undefined,
  );
  if (join) line.join = join;
  const head = pick((l) => (child(l, NS.a, 'headEnd') ? (lineEndOf(child(l, NS.a, 'headEnd')) ?? null) : undefined));
  const tail = pick((l) => (child(l, NS.a, 'tailEnd') ? (lineEndOf(child(l, NS.a, 'tailEnd')) ?? null) : undefined));
  if (head) line.head = head;
  if (tail) line.tail = tail;
  return line;
}

// ---------------------------------------------------------------------------
// Efeitos
// ---------------------------------------------------------------------------

const ALIGNS = new Set<RectAlign>(['tl', 't', 'tr', 'l', 'ctr', 'r', 'bl', 'b', 'br']);
const alignOf = (el: XElement, fallback: RectAlign): RectAlign => {
  const a = attr(el, 'algn') as RectAlign | undefined;
  return a && ALIGNS.has(a) ? a : fallback;
};

/** `a:scene3d` → `Scene3D`; `undefined` se a câmera for a identidade (frontal sem rotação). */
export function scene3dOf(el: XElement | undefined): Scene3D | undefined {
  const cam = child(el, NS.a, 'camera');
  if (!cam) return undefined;
  const camera = attr(cam, 'prst') ?? 'orthographicFront';
  const rot = child(cam, NS.a, 'rot');
  const s: Scene3D = {
    camera: /^[A-Za-z0-9]+$/.test(camera) ? camera : 'orthographicFront',
    lat: deg(num(rot, 'lat', 0)),
    lon: deg(num(rot, 'lon', 0)),
    rev: deg(num(rot, 'rev', 0)),
  };
  if (attr(cam, 'fov') !== undefined) s.fov = clamp(deg(num(cam, 'fov', 0)), 0, 180);
  if (attr(cam, 'zoom') !== undefined) s.zoom = Math.max(0, frac(num(cam, 'zoom', 100000)));
  const identity =
    s.camera === 'orthographicFront' && !s.lat && !s.lon && !s.rev && s.fov === undefined && (s.zoom ?? 1) === 1;
  return identity ? undefined : s;
}

/** `a:sp3d` com conteúdo (bisel, extrusão, contorno, material)? */
export function hasSp3d(el: XElement | undefined): boolean {
  return !!el && (el.attrs.length > 0 || elements(el).length > 0);
}

function effectListInto(list: XElement, env: PaintEnv, phClr: Color | undefined, out: Effects): void {
  for (const e of elements(list)) {
    if (e.uri !== NS.a) continue;
    switch (e.local) {
      case 'outerShdw': {
        const s: OuterShadow = {
          color: colorOf(e, env, phClr),
          blur: pt(Math.max(0, num(e, 'blurRad', 0))),
          dist: pt(Math.max(0, num(e, 'dist', 0))),
          dir: deg(num(e, 'dir', 0)),
        };
        const sx = frac(num(e, 'sx', 100000));
        const sy = frac(num(e, 'sy', 100000));
        const kx = deg(num(e, 'kx', 0));
        const ky = deg(num(e, 'ky', 0));
        if (sx !== 1) s.sx = sx;
        if (sy !== 1) s.sy = sy;
        if (kx) s.kx = kx;
        if (ky) s.ky = ky;
        if (sx !== 1 || sy !== 1 || kx || ky) {
          warn(env, 'effect.perspectiveShadow', 'sombra com escala/inclinação');
          env.lost.push('perspectiveShadow');
        }
        const algn = alignOf(e, 'b');
        if (algn !== 'b') s.align = algn;
        if (attr(e, 'rotWithShape') === '0') s.rotateWithShape = false;
        out.outerShadow = s;
        break;
      }
      case 'innerShdw':
        out.innerShadow = {
          color: colorOf(e, env, phClr),
          blur: pt(Math.max(0, num(e, 'blurRad', 0))),
          dist: pt(Math.max(0, num(e, 'dist', 0))),
          dir: deg(num(e, 'dir', 0)),
        };
        break;
      case 'glow':
        out.glow = { color: colorOf(e, env, phClr), radius: pt(Math.max(0, num(e, 'rad', 0))) };
        break;
      case 'softEdge':
        out.softEdge = { radius: pt(Math.max(0, num(e, 'rad', 0))) };
        break;
      case 'reflection': {
        const r: Reflection = {
          blur: pt(Math.max(0, num(e, 'blurRad', 0))),
          startAlpha: clamp(frac(num(e, 'stA', 100000)), 0, 1),
          startPos: clamp(frac(num(e, 'stPos', 0)), 0, 1),
          endAlpha: clamp(frac(num(e, 'endA', 0)), 0, 1),
          endPos: clamp(frac(num(e, 'endPos', 100000)), 0, 1),
          dist: pt(num(e, 'dist', 0)),
          dir: deg(num(e, 'dir', 0)),
          fadeDir: deg(num(e, 'fadeDir', 5400000)),
          sx: frac(num(e, 'sx', 100000)),
          sy: frac(num(e, 'sy', 100000)),
          kx: deg(num(e, 'kx', 0)),
          ky: deg(num(e, 'ky', 0)),
          align: alignOf(e, 'b'),
          rotateWithShape: attr(e, 'rotWithShape') !== '0',
        };
        out.reflection = r;
        break;
      }
      default:
        warn(env, 'effect.unsupported', `efeito a:${e.local} não suportado`);
        keepRaw(env, e, e.local);
    }
  }
}

/**
 * Efeitos de um `spPr`/`grpSpPr` (com fallback para `p:style/a:effectRef`), câmera `scene3d`
 * e extrusão/bisel (`sp3d` → `origin.raw` + `effect.3d`). `undefined` = nenhum.
 */
export function effectsOf(spPr: XElement | undefined, style: XElement | undefined, env: PaintEnv): Effects | undefined {
  const out: Effects = {};
  const ref = child(style, NS.a, 'effectRef');
  const refIdx = num(ref, 'idx', 0);
  const themeStyle = refIdx > 0 ? env.theme.effectStyles[refIdx - 1] : undefined;
  const refPh = themeStyle ? (resolveColor(ref, env.theme) ?? undefined) : undefined;

  const ownList = child(spPr, NS.a, 'effectLst');
  const ownDag = child(spPr, NS.a, 'effectDag');
  if (ownList) effectListInto(ownList, env, undefined, out);
  else if (ownDag) {
    warn(env, 'effect.unsupported', 'a:effectDag não suportado');
    keepRaw(env, ownDag, 'effectDag');
  } else if (themeStyle) {
    const l = child(themeStyle, NS.a, 'effectLst');
    if (l) effectListInto(l, env, refPh, out);
  }
  const sceneEl = child(spPr, NS.a, 'scene3d') ?? child(themeStyle, NS.a, 'scene3d');
  const sp3d = child(spPr, NS.a, 'sp3d') ?? child(themeStyle, NS.a, 'sp3d');
  const scene = scene3dOf(sceneEl);
  if (scene) {
    out.scene3d = scene;
    warn(env, 'effect.scene3d', `câmera 3D ${scene.camera}`);
  }
  if (hasSp3d(sp3d)) {
    warn(env, 'effect.3d', 'extrusão/bisel (a:sp3d) sem campo no formato');
    keepRaw(env, sp3d as XElement, 'sp3d');
    if (sceneEl) keepRaw(env, sceneEl);
  }
  return Object.keys(out).length ? out : undefined;
}
