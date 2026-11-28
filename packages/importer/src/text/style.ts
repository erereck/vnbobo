/**
 * Propriedades de trecho acumuladas (`RunProps`) → `RunStyle` EFETIVO do formato: fonte (tema
 * resolvido), tamanho, cor, preenchimento especial (gradiente/imagem/nenhum), contorno,
 * sombra, brilho, realce, caixa alta, sobrescrito, espaçamento.
 *
 * Cores: `resolveColor` do IMPORTER-CORE (tema + mapa de cores do slide + modificadores).
 * Gradiente/imagem no texto: `convertFill` do IMPORTER-CORE (mesma semântica das formas; a
 * imagem é registrada no `AssetRegistry` e o ladrilho sai resolvido em pt — a caixa de
 * referência do texto, o retângulo de texto, é decisão do renderer).
 *
 * Dono: agente IMPORTER-TEXT.
 */
import {
  OOXML_DEFAULTS,
  emuToPt,
  ooxmlAngleToDeg,
  ooxmlFontSizeToPt,
  ooxmlPercentToFraction,
  ooxmlSpcToPt,
  round,
  type Color,
  type Fill,
  type GenericFontFamily,
  type Glow,
  type GradientFill,
  type ImageFill,
  type Line,
  type LineDash,
  type NoFill,
  type OuterShadow,
  type RectAlign,
  type RunStyle,
  type SolidFill,
  type UnderlineStyle,
} from '@vnbobo/format';
import type { ShapeContext } from '../context.ts';
import { NS, attr, attrNum, child, children, elements, parseXml, serializeXml, type XElement } from '../pkg/xml.ts';
import { convertFill } from '../shapes/shapes.ts';
import { resolveColor, resolveThemeFont, type Theme } from '../theme/theme.ts';
import type { FontDecl, OutlineProps, RunProps } from './inherit.ts';

/** Coletor de pendências de um corpo de texto (vira `origin.raw`/`origin.lost` e avisos). */
export interface TextNotes {
  /** `origin.raw`: chave → trechos de XML original (sem repetição). */
  raw: Map<string, string[]>;
  lost: Set<string>;
  /** Efeitos de trecho sem campo no formato (nomes de elemento). */
  effects: Set<string>;
}

export function newTextNotes(): TextNotes {
  return { raw: new Map(), lost: new Set(), effects: new Set() };
}

/** Guarda um XML original em `origin.raw[key]` (uma vez por conteúdo). */
export function noteRaw(notes: TextNotes, key: string, el: XElement): void {
  const xml = serializeXml(el);
  const list = notes.raw.get(key) ?? [];
  if (!list.includes(xml)) list.push(xml);
  notes.raw.set(key, list);
}

/** Ambiente de conversão de um corpo de texto. */
export interface StyleEnv {
  sctx: ShapeContext;
  theme: Theme;
  notes: TextNotes;
}

/** Cor padrão de SOMBRA/BRILHO sem cor (padrão OOXML dos efeitos: preto). */
const DEFAULT_COLOR: Color = '#000000';
/** Largura padrão do contorno de texto sem `w` (9 525 EMU = 0,75 pt, a "linha fina" do Office). */
const DEFAULT_OUTLINE_PT = 0.75;
/** `tx1` do tema (passa pelo mapa de cores do mestre/layout/slide). */
const TX1 = parseXml(`<a:schemeClr xmlns:a="${NS.a}" val="tx1"/>`);
/** `hlink` do tema (cor dos links de trecho; também passa pelo mapa de cores). */
const HLINK = parseXml(`<a:schemeClr xmlns:a="${NS.a}" val="hlink"/>`);
/** Extensão do Office 2019+ "cor do hiperlink" (`ahyp:hlinkClr val="tx"` = usar a cor do texto). */
const HLINK_COLOR_EXT_URI = '{A12FA001-AC4F-418D-AE19-62706E023703}';

/** Cor de um contêiner (`solidFill`, `fontRef`, `gs`, `outerShdw`…) ou `null`. */
export function colorOf(el: XElement | undefined, env: StyleEnv): Color | null {
  return el ? resolveColor(el, env.theme) : null;
}

/**
 * Cor do texto quando NENHUM nível da cadeia define cor: `tx1` do tema (como o protótipo e o
 * `defaultTextStyle` do Office), que num tema escuro mapeado (`tx1 → lt1`) é branco, não preto.
 * Nos 6 jogos a cadeia sempre traz cor (o `defaultTextStyle` tem `tx1`); é só a reserva.
 */
function themeTextColor(env: StyleEnv): Color {
  return resolveColor(TX1, env.theme) ?? DEFAULT_COLOR;
}

// ---------------------------------------------------------------------------
// Fontes
// ---------------------------------------------------------------------------

/** Nome real de uma fonte declarada (`+mn-lt` → `Calibri`); `undefined` se vazia. */
export function fontName(decl: FontDecl | undefined, theme: Theme): string | undefined {
  if (!decl) return undefined;
  // `+mn-ea`/`+mj-cs`… com a vaga do tema VAZIA (o padrão do Office) = "sem fonte própria":
  // não vira a fonte latina do tema (senão todo trecho ganharia `fontEa: "Calibri"`).
  const m = /^\+(mj|mn)-(ea|cs)$/.exec(decl.typeface.trim());
  if (m) {
    const slot = (m[1] === 'mj' ? theme.fonts.major : theme.fonts.minor)[m[2] as 'ea' | 'cs'];
    if (!slot?.trim()) return undefined;
  }
  const name = resolveThemeFont(decl.typeface, theme).trim();
  return name === '' || name.startsWith('+') ? undefined : name;
}

/**
 * Classe genérica a partir do `pitchFamily` (byte do LOGFONT: 4 bits altos = família,
 * 2 bits baixos = passo). `sans-serif` (o padrão) não é gravado.
 */
export function genericOf(pitchFamily: string | undefined): GenericFontFamily | undefined {
  if (pitchFamily === undefined) return undefined;
  const pf = Number(pitchFamily);
  if (!Number.isInteger(pf)) return undefined;
  const family = pf & 0xf0;
  if (family === 0x30 || (pf & 0x03) === 1) return 'monospace';
  if (family === 0x10) return 'serif';
  if (family === 0x40) return 'cursive';
  if (family === 0x50) return 'fantasy';
  return undefined;
}

// ---------------------------------------------------------------------------
// Preenchimentos
// ---------------------------------------------------------------------------

/**
 * `convertFill` do CORE para o contêiner (`a:rPr`/`a:defRPr`/`a:ln`): mesma semântica das
 * formas (gradiente, imagem registrada no `AssetRegistry`, ladrilho em pt).
 *
 * Gradiente/imagem que NÃO resolve (mídia ausente/não pré-carregada, gradiente sem paradas)
 * volta do CORE como `none` — certo para uma forma, mas num TEXTO isso o deixaria invisível.
 * Aqui vira `undefined` (o texto fica com a cor de reserva), com `lost` + XML em `origin.raw`.
 */
function fillFromCore(parent: XElement, el: XElement, env: StyleEnv): Fill | undefined {
  const fill = convertFill(parent, env.sctx);
  const unresolved = !fill || (fill.type === 'none' && el.local !== 'noFill');
  if (unresolved) {
    env.notes.lost.add(`a:rPr/a:${el.local}`);
    noteRaw(env.notes, 'txBody/a:rPr', el);
    return undefined;
  }
  return fill;
}

/** Cor + preenchimento especial de um trecho. */
function textPaint(rp: RunProps, env: StyleEnv): { color: Color; fill?: GradientFill | ImageFill | NoFill } {
  const solid = colorOf(rp.solid, env) ?? themeTextColor(env);
  const f = rp.fill;
  if (!f || f.el.local === 'solidFill' || f.el.local === 'fontRef') {
    return { color: (f ? colorOf(f.el, env) : null) ?? solid };
  }
  if (f.el.local === 'noFill') return { color: solid, fill: { type: 'none' } };
  const fill = fillFromCore(f.parent, f.el, env);
  if (!fill) return { color: solid };
  switch (fill.type) {
    case 'none':
      return { color: solid, fill };
    case 'solid':
      return { color: fill.color };
    case 'gradient':
      return { color: fill.stops[0]?.color ?? solid, fill };
    case 'image':
      return { color: solid, fill };
    case 'pattern':
      // Texto não tem padrão no formato: aproximado pela cor de frente (XML em origin.raw).
      env.notes.lost.add('a:rPr/a:pattFill');
      noteRaw(env.notes, 'txBody/a:rPr', f.el);
      return { color: fill.fg };
  }
}

// ---------------------------------------------------------------------------
// Contorno e efeitos
// ---------------------------------------------------------------------------

const DASHES = new Set([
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

function dashOf(el: XElement | undefined): LineDash | undefined {
  if (!el) return undefined;
  if (el.local === 'prstDash') {
    const v = attr(el, 'val') ?? 'solid';
    return v === 'solid' || !DASHES.has(v) ? undefined : (v as LineDash);
  }
  const ds = children(el, NS.a, 'ds').map((d) => ({
    dash: round(ooxmlPercentToFraction(attrNum(d, 'd') ?? 0), 6),
    space: round(ooxmlPercentToFraction(attrNum(d, 'sp') ?? 0), 6),
  }));
  return ds.length ? { custom: ds } : undefined;
}

/** Contorno do texto (`a:ln` do trecho); `undefined` = sem contorno visível. */
function outlineOf(o: OutlineProps | undefined, env: StyleEnv): Line | undefined {
  if (!o?.fill || o.fill.local === 'noFill') return undefined;
  let fill: SolidFill | GradientFill | undefined;
  if (o.fill.local === 'solidFill') {
    const c = colorOf(o.fill, env);
    if (c) fill = { type: 'solid', color: c };
  } else if (o.fill.local === 'gradFill') {
    const parent = o.fill.parent ?? o.fill;
    const f = fillFromCore(parent, o.fill, env);
    if (f?.type === 'gradient') fill = f;
    else if (f?.type === 'solid') fill = f;
  } else {
    // pattFill no contorno: aproximado pela cor de frente.
    const c = colorOf(child(o.fill, NS.a, 'fgClr'), env);
    if (c) fill = { type: 'solid', color: c };
    env.notes.lost.add('a:rPr/a:ln/a:pattFill');
  }
  if (!fill) return undefined;
  const line: Line = { width: o.w !== undefined ? round(emuToPt(o.w), 4) : DEFAULT_OUTLINE_PT, fill };
  const dash = dashOf(o.dash);
  if (dash) line.dash = dash;
  if (o.cap === 'rnd') line.cap = 'round';
  else if (o.cap === 'sq') line.cap = 'square';
  else if (o.cap === 'flat') line.cap = 'flat';
  if (o.join) line.join = o.join.local as 'round' | 'bevel' | 'miter';
  if (o.cmpd && o.cmpd !== 'sng') line.compound = o.cmpd as NonNullable<Line['compound']>;
  if (o.algn === 'in') line.align = 'in';
  return line;
}

const RECT_ALIGNS = new Set(['tl', 't', 'tr', 'l', 'ctr', 'r', 'bl', 'b', 'br']);

function outerShadowOf(el: XElement, env: StyleEnv): OuterShadow {
  const s: OuterShadow = {
    color: colorOf(el, env) ?? DEFAULT_COLOR,
    blur: round(emuToPt(attrNum(el, 'blurRad') ?? 0), 4),
    dist: round(emuToPt(attrNum(el, 'dist') ?? 0), 4),
    dir: round(ooxmlAngleToDeg(attrNum(el, 'dir') ?? 0), 4),
  };
  const sx = attrNum(el, 'sx');
  const sy = attrNum(el, 'sy');
  const kx = attrNum(el, 'kx');
  const ky = attrNum(el, 'ky');
  if (sx !== undefined && sx !== 100000) s.sx = round(ooxmlPercentToFraction(sx), 6);
  if (sy !== undefined && sy !== 100000) s.sy = round(ooxmlPercentToFraction(sy), 6);
  if (kx) s.kx = round(ooxmlAngleToDeg(kx), 4);
  if (ky) s.ky = round(ooxmlAngleToDeg(ky), 4);
  const algn = attr(el, 'algn');
  if (algn && RECT_ALIGNS.has(algn) && (s.sx !== undefined || s.sy !== undefined || s.kx || s.ky)) {
    s.align = algn as RectAlign;
  }
  if (attr(el, 'rotWithShape') === '0') s.rotateWithShape = false;
  return s;
}

/** Sombra e brilho de trecho; o resto da lista de efeitos vai para `notes` (sem campo). */
function effectsOf(el: XElement | undefined, env: StyleEnv): { shadow?: OuterShadow; glow?: Glow } {
  if (!el) return {};
  if (el.local === 'effectDag') {
    env.notes.effects.add('effectDag');
    noteRaw(env.notes, 'txBody/a:effectLst', el);
    return {};
  }
  const out: { shadow?: OuterShadow; glow?: Glow } = {};
  for (const e of elements(el)) {
    if (e.uri !== NS.a) continue;
    if (e.local === 'outerShdw') out.shadow = outerShadowOf(e, env);
    else if (e.local === 'glow') {
      out.glow = { color: colorOf(e, env) ?? DEFAULT_COLOR, radius: round(emuToPt(attrNum(e, 'rad') ?? 0), 4) };
    } else {
      env.notes.effects.add(e.local);
      noteRaw(env.notes, 'txBody/a:effectLst', e);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// RunProps → RunStyle
// ---------------------------------------------------------------------------

const UNDERLINES = new Set<string>([
  'sng',
  'dbl',
  'heavy',
  'dotted',
  'dottedHeavy',
  'dash',
  'dashHeavy',
  'dashLong',
  'dashLongHeavy',
  'dotDash',
  'dotDashHeavy',
  'dotDotDash',
  'dotDotDashHeavy',
  'wavy',
  'wavyHeavy',
  'wavyDbl',
  'words',
]);

/** Estilo EFETIVO de um trecho (ou do fim de parágrafo). */
export function toRunStyle(rp: RunProps, env: StyleEnv): RunStyle {
  const theme = env.theme;
  const font = fontName(rp.latin, theme) ?? (theme.fonts.minor.latin || 'Calibri');
  const paint = textPaint(rp, env);
  const style: RunStyle = {
    font,
    size: round(ooxmlFontSizeToPt(rp.sz ?? OOXML_DEFAULTS.fontSizePt * 100), 3),
    color: paint.color,
  };
  const ea = fontName(rp.ea, theme);
  if (ea && ea !== font) style.fontEa = ea;
  const cs = fontName(rp.cs, theme);
  if (cs && cs !== font) style.fontCs = cs;
  const sym = fontName(rp.sym, theme);
  if (sym) style.fontSym = sym;
  // A classe genérica só vale para a fonte que a declarou (não para fontes do tema).
  if (rp.latin && !rp.latin.typeface.startsWith('+')) {
    const g = genericOf(rp.latin.pitchFamily);
    if (g) style.generic = g;
  }
  if (rp.b) style.bold = true;
  if (rp.i) style.italic = true;
  if (rp.u && UNDERLINES.has(rp.u)) style.underline = rp.u as UnderlineStyle;
  if (rp.strike === 'sngStrike') style.strike = 'sng';
  else if (rp.strike === 'dblStrike') style.strike = 'dbl';
  if (rp.cap === 'all' || rp.cap === 'small') style.caps = rp.cap;
  if (rp.baseline) style.baseline = round(ooxmlPercentToFraction(rp.baseline), 6);
  if (rp.spc) style.spacing = round(ooxmlSpcToPt(rp.spc), 4);
  if (rp.kern) style.kern = round(ooxmlFontSizeToPt(rp.kern), 3);
  if (paint.fill) style.fill = paint.fill;
  const outline = outlineOf(rp.outline, env);
  if (outline) style.outline = outline;
  const fx = effectsOf(rp.effects, env);
  if (fx.shadow) style.shadow = fx.shadow;
  if (fx.glow) style.glow = fx.glow;
  const hl = colorOf(rp.highlight, env);
  if (hl) style.highlight = hl;
  if (rp.lang) style.lang = rp.lang;
  for (const u of rp.unsupported ?? []) {
    env.notes.lost.add(`a:rPr/a:${u.local}`);
    noteRaw(env.notes, 'txBody/a:rPr', u);
  }
  return style;
}

/** `a:hlinkClick` com destino (`r:id` ou `action` não vazios) de um `a:rPr`, se houver. */
export function clickLinkOf(rPr: XElement | undefined): XElement | undefined {
  const h = child(rPr, NS.a, 'hlinkClick');
  return h && (attr(h, 'id', NS.r) || attr(h, 'action')) ? h : undefined;
}

/** `ahyp:hlinkClr val="tx"` (Office 2019+: o link usa a cor do TEXTO, não a `hlink` do tema). */
function linkUsesTextColor(h: XElement): boolean {
  for (const ext of children(child(h, NS.a, 'extLst'), NS.a, 'ext')) {
    if (attr(ext, 'uri') !== HLINK_COLOR_EXT_URI) continue;
    if (elements(ext).some((e) => e.local === 'hlinkClr' && attr(e, 'val') === 'tx')) return true;
  }
  return false;
}

/**
 * Aparência de LINK de trecho, como o PowerPoint desenha: um `a:r`/`a:fld` com `a:hlinkClick`
 * de destino sai SUBLINHADO e na cor `hlink` do tema, por cima da cor própria (explícita ou
 * herdada). Medido: os 3 links de trecho dos jogos têm no XML cor herdada (branco) ou `bg1`
 * explícito, sem `u`, e saem `#0563C1` (o `hlink` dos temas) e sublinhados nos renders do
 * PowerPoint. As cores do formato já vêm resolvidas (FORMATO §2.1): só o importador sabe isso.
 *
 * - Decide pelo XML (não pelo `convertHyperlink` ter resolvido uma ação).
 * - `ahyp:hlinkClr val="tx"` (Office 2019+, "usar a cor do texto"): mantém a cor; sublinha.
 * - Só a cor SÓLIDA é trocada: preenchimento especial (gradiente/imagem/nenhum) fica — o
 *   gradiente é o contorno conhecido para mudar a cor de link no PowerPoint [A VERIFICAR: não
 *   há caso nos 6 jogos]. Contorno, sombra etc. ficam.
 * - Sublinhado de outro estilo já definido fica; ausente/`none` vira `sng`.
 * - Link só de hover (`hlinkMouseOver`) não muda a aparência [A VERIFICAR: não há caso].
 */
export function applyLinkLook(style: RunStyle, rPr: XElement | undefined, env: StyleEnv): void {
  const h = clickLinkOf(rPr);
  if (!h) return;
  if (!style.fill && !linkUsesTextColor(h)) style.color = resolveColor(HLINK, env.theme) ?? style.color;
  style.underline ??= 'sng';
}

/** Igualdade estrutural de dois estilos (para juntar `a:br` ao trecho anterior). */
export function sameStyle(a: RunStyle, b: RunStyle): boolean {
  return JSON.stringify(styleKey(a)) === JSON.stringify(styleKey(b));
}

function styleKey(s: RunStyle): unknown {
  const { font, size, color, ...rest } = s as RunStyle & { text?: string; link?: unknown; field?: string };
  const r = rest as Record<string, unknown>;
  delete r.text;
  delete r.link;
  delete r.field;
  return [font, size, color, Object.entries(r).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))];
}
