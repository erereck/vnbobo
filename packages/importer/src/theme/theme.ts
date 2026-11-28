/**
 * Tema (cores, fontes, estilos de preenchimento/linha/efeito) + mapa de cores do mestre,
 * e resolução de cores DrawingML. Dono: agente IMPORTER-CORE.
 *
 * Precedência de texto verificada no protótipo: `defaultTextStyle` → `p:style/fontRef`
 * → `lstStyle` → `rPr` (sem isso o texto das caixas de diálogo saía preto).
 *
 * Modificadores de cor (ECMA-376 §20.1.2.3): aplicados NA ORDEM do XML. `lumMod`, `lumOff`,
 * `sat…` e `hue…` em HSL; `shade`/`tint` em RGB LINEAR (como o PowerPoint e o protótipo —
 * validado contra os renders); `alpha…` no canal alfa. Resultado em `#RRGGBB[AA]` maiúsculo.
 */
import { formatColor, parseColor, type Color } from '@vnbobo/format';
import type { Relationships } from '../pkg/package.ts';
import { NS, attr, child, elements, type XElement } from '../pkg/xml.ts';

export interface ThemeFonts {
  latin: string;
  ea?: string;
  cs?: string;
}

export interface Theme {
  /** `dk1`, `lt1`, `dk2`, `lt2`, `accent1..6`, `hlink`, `folHlink` → `RRGGBB`. */
  colors: Readonly<Record<string, string>>;
  /** Mapa do mestre (`bg1`→`lt1`, `tx1`→`dk1`…), com `p:clrMapOvr` aplicado quando houver. */
  colorMap: Readonly<Record<string, string>>;
  fonts: { major: ThemeFonts; minor: ThemeFonts };
  /** `a:fmtScheme`: listas indexadas por `idx` de `p:style` (1-based no XML). */
  fillStyles: readonly XElement[];
  bgFillStyles: readonly XElement[];
  lineStyles: readonly XElement[];
  effectStyles: readonly XElement[];
  /**
   * Relações da PARTE do tema (`ppt/theme/_rels/themeN.xml.rels`): um `a:blipFill` em
   * `fillStyleLst`/`bgFillStyleLst` cita `r:embed` DAQUI, não do slide/layout/mestre. Preenchido
   * por quem lê o pacote (`importProject`); ausente = tema sem relações conhecidas.
   */
  rels?: Relationships;
}

/** Mapa de cores padrão do Office (quando o mestre não traz `p:clrMap`). */
export const DEFAULT_COLOR_MAP: Readonly<Record<string, string>> = {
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
};

/** Cores de sistema mais comuns (o PowerPoint grava `lastClr`, que tem precedência). */
const SYSTEM_COLORS: Readonly<Record<string, string>> = {
  windowText: '000000',
  window: 'FFFFFF',
  btnFace: 'F0F0F0',
  btnText: '000000',
  highlight: '0078D7',
  highlightText: 'FFFFFF',
  grayText: '6D6D6D',
  menu: 'F0F0F0',
  menuText: '000000',
  infoBk: 'FFFFE1',
  infoText: '000000',
  btnShadow: 'A0A0A0',
  btnHighlight: 'FFFFFF',
  '3dDkShadow': '696969',
  '3dLight': 'E3E3E3',
  background: '000000',
  captionText: '000000',
  activeCaption: '99B4D1',
  inactiveCaption: 'BFCDDB',
  activeBorder: 'B4B4B4',
  inactiveBorder: 'F4F7FC',
  appWorkspace: 'ABABAB',
  scrollBar: 'C8C8C8',
  windowFrame: '646464',
};

/** `ST_PresetColorVal` (nomes CSS; `dk`/`lt`/`med` são normalizados em `presetColorHex`). */
const PRESET_COLORS: Readonly<Record<string, string>> = {
  aliceblue: 'F0F8FF',
  antiquewhite: 'FAEBD7',
  aqua: '00FFFF',
  aquamarine: '7FFFD4',
  azure: 'F0FFFF',
  beige: 'F5F5DC',
  bisque: 'FFE4C4',
  black: '000000',
  blanchedalmond: 'FFEBCD',
  blue: '0000FF',
  blueviolet: '8A2BE2',
  brown: 'A52A2A',
  burlywood: 'DEB887',
  cadetblue: '5F9EA0',
  chartreuse: '7FFF00',
  chocolate: 'D2691E',
  coral: 'FF7F50',
  cornflowerblue: '6495ED',
  cornsilk: 'FFF8DC',
  crimson: 'DC143C',
  cyan: '00FFFF',
  darkblue: '00008B',
  darkcyan: '008B8B',
  darkgoldenrod: 'B8860B',
  darkgray: 'A9A9A9',
  darkgreen: '006400',
  darkkhaki: 'BDB76B',
  darkmagenta: '8B008B',
  darkolivegreen: '556B2F',
  darkorange: 'FF8C00',
  darkorchid: '9932CC',
  darkred: '8B0000',
  darksalmon: 'E9967A',
  darkseagreen: '8FBC8F',
  darkslateblue: '483D8B',
  darkslategray: '2F4F4F',
  darkturquoise: '00CED1',
  darkviolet: '9400D3',
  deeppink: 'FF1493',
  deepskyblue: '00BFFF',
  dimgray: '696969',
  dodgerblue: '1E90FF',
  firebrick: 'B22222',
  floralwhite: 'FFFAF0',
  forestgreen: '228B22',
  fuchsia: 'FF00FF',
  gainsboro: 'DCDCDC',
  ghostwhite: 'F8F8FF',
  gold: 'FFD700',
  goldenrod: 'DAA520',
  gray: '808080',
  green: '008000',
  greenyellow: 'ADFF2F',
  honeydew: 'F0FFF0',
  hotpink: 'FF69B4',
  indianred: 'CD5C5C',
  indigo: '4B0082',
  ivory: 'FFFFF0',
  khaki: 'F0E68C',
  lavender: 'E6E6FA',
  lavenderblush: 'FFF0F5',
  lawngreen: '7CFC00',
  lemonchiffon: 'FFFACD',
  lightblue: 'ADD8E6',
  lightcoral: 'F08080',
  lightcyan: 'E0FFFF',
  lightgoldenrodyellow: 'FAFAD2',
  lightgray: 'D3D3D3',
  lightgreen: '90EE90',
  lightpink: 'FFB6C1',
  lightsalmon: 'FFA07A',
  lightseagreen: '20B2AA',
  lightskyblue: '87CEFA',
  lightslategray: '778899',
  lightsteelblue: 'B0C4DE',
  lightyellow: 'FFFFE0',
  lime: '00FF00',
  limegreen: '32CD32',
  linen: 'FAF0E6',
  magenta: 'FF00FF',
  maroon: '800000',
  mediumaquamarine: '66CDAA',
  mediumblue: '0000CD',
  mediumorchid: 'BA55D3',
  mediumpurple: '9370DB',
  mediumseagreen: '3CB371',
  mediumslateblue: '7B68EE',
  mediumspringgreen: '00FA9A',
  mediumturquoise: '48D1CC',
  mediumvioletred: 'C71585',
  midnightblue: '191970',
  mintcream: 'F5FFFA',
  mistyrose: 'FFE4E1',
  moccasin: 'FFE4B5',
  navajowhite: 'FFDEAD',
  navy: '000080',
  oldlace: 'FDF5E6',
  olive: '808000',
  olivedrab: '6B8E23',
  orange: 'FFA500',
  orangered: 'FF4500',
  orchid: 'DA70D6',
  palegoldenrod: 'EEE8AA',
  palegreen: '98FB98',
  paleturquoise: 'AFEEEE',
  palevioletred: 'DB7093',
  papayawhip: 'FFEFD5',
  peachpuff: 'FFDAB9',
  peru: 'CD853F',
  pink: 'FFC0CB',
  plum: 'DDA0DD',
  powderblue: 'B0E0E6',
  purple: '800080',
  red: 'FF0000',
  rosybrown: 'BC8F8F',
  royalblue: '4169E1',
  saddlebrown: '8B4513',
  salmon: 'FA8072',
  sandybrown: 'F4A460',
  seagreen: '2E8B57',
  seashell: 'FFF5EE',
  sienna: 'A0522D',
  silver: 'C0C0C0',
  skyblue: '87CEEB',
  slateblue: '6A5ACD',
  slategray: '708090',
  snow: 'FFFAFA',
  springgreen: '00FF7F',
  steelblue: '4682B4',
  tan: 'D2B48C',
  teal: '008080',
  thistle: 'D8BFD8',
  tomato: 'FF6347',
  turquoise: '40E0D0',
  violet: 'EE82EE',
  wheat: 'F5DEB3',
  white: 'FFFFFF',
  whitesmoke: 'F5F5F5',
  yellow: 'FFFF00',
  yellowgreen: '9ACD32',
};

/** Hex (sem `#`) de uma cor `ST_PresetColorVal` (`dkBlue` = `darkBlue`, `ltGray` = `lightGray`, `medPurple`…). */
export function presetColorHex(name: string): string | undefined {
  const n = name
    .toLowerCase()
    .replace(/^dk/, 'dark')
    .replace(/^lt/, 'light')
    .replace(/^med(?!ium)/, 'medium')
    .replace(/grey/g, 'gray');
  return PRESET_COLORS[n];
}

const COLOR_ELEMENTS = new Set(['srgbClr', 'schemeClr', 'sysClr', 'prstClr', 'scrgbClr', 'hslClr']);

function colorHex(el: XElement | undefined): string | undefined {
  if (!el) return undefined;
  const c = elements(el).find((e) => e.uri === NS.a && COLOR_ELEMENTS.has(e.local));
  if (!c) return undefined;
  if (c.local === 'srgbClr') return (attr(c, 'val') ?? '000000').toUpperCase();
  if (c.local === 'sysClr')
    return (attr(c, 'lastClr') ?? SYSTEM_COLORS[attr(c, 'val') ?? ''] ?? '000000').toUpperCase();
  const resolved = resolveColor(c, EMPTY_THEME);
  return resolved ? resolved.slice(1, 7) : undefined;
}

const EMPTY_THEME: Theme = {
  colors: {},
  colorMap: DEFAULT_COLOR_MAP,
  fonts: { major: { latin: '' }, minor: { latin: '' } },
  fillStyles: [],
  bgFillStyles: [],
  lineStyles: [],
  effectStyles: [],
};

function readFonts(el: XElement | undefined): ThemeFonts {
  const f: ThemeFonts = { latin: attr(child(el, NS.a, 'latin'), 'typeface') ?? '' };
  const ea = attr(child(el, NS.a, 'ea'), 'typeface');
  const cs = attr(child(el, NS.a, 'cs'), 'typeface');
  if (ea) f.ea = ea;
  if (cs) f.cs = cs;
  return f;
}

/** Atributos de um `p:clrMap`/`a:overrideClrMapping` como mapa. */
function colorMapOf(el: XElement | undefined): Record<string, string> | undefined {
  if (!el) return undefined;
  const map: Record<string, string> = {};
  for (const a of el.attrs) if (a.uri === '') map[a.local] = a.value;
  return Object.keys(map).length ? map : undefined;
}

export function readTheme(themeXml: XElement, masterXml: XElement): Theme {
  const te = child(themeXml, NS.a, 'themeElements');
  const colors: Record<string, string> = {};
  const scheme = child(te, NS.a, 'clrScheme');
  for (const c of scheme ? elements(scheme) : []) {
    if (c.uri !== NS.a) continue;
    const hex = colorHex(c);
    if (hex) colors[c.local] = hex;
  }
  const fs = child(te, NS.a, 'fontScheme');
  const fmt = child(te, NS.a, 'fmtScheme');
  const list = (local: string): XElement[] => {
    const el = child(fmt, NS.a, local);
    return el ? elements(el) : [];
  };
  return {
    colors,
    colorMap: colorMapOf(child(masterXml, NS.p, 'clrMap')) ?? { ...DEFAULT_COLOR_MAP },
    fonts: { major: readFonts(child(fs, NS.a, 'majorFont')), minor: readFonts(child(fs, NS.a, 'minorFont')) },
    fillStyles: list('fillStyleLst'),
    bgFillStyles: list('bgFillStyleLst'),
    lineStyles: list('lnStyleLst'),
    effectStyles: list('effectStyleLst'),
  };
}

/**
 * Aplica um `p:clrMapOvr` (slide ou layout): `a:overrideClrMapping` troca o mapa;
 * `a:masterClrMapping` (ou ausente) mantém o do mestre.
 */
export function applyColorMapOverride(theme: Theme, clrMapOvr: XElement | undefined): Theme {
  const map = colorMapOf(child(clrMapOvr, NS.a, 'overrideClrMapping'));
  return map ? { ...theme, colorMap: map } : theme;
}

// ---------------------------------------------------------------------------
// Cores
// ---------------------------------------------------------------------------

interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);
const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number): number => {
  const v = clamp01(c);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
};

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h: number;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const hue = (p: number, q: number, t0: number): number => {
    let t = t0 % 1;
    if (t < 0) t += 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3)];
}

function hexToRgb(hex: string): Rgb {
  const h = /^[0-9A-Fa-f]{6}$/.test(hex) ? hex : '000000';
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
    a: 1,
  };
}

/** Valor percentual OOXML de um modificador (`val`, 100 000 = 1). */
function pct(m: XElement): number {
  const v = Number(attr(m, 'val') ?? '0');
  return Number.isFinite(v) ? v / 100000 : 0;
}

function applyModifiers(base: Rgb, colorEl: XElement): Rgb {
  let { r, g, b, a } = base;
  /**
   * `satUnclamped`: em `satMod`/`satOff` a saturação NÃO é limitada a 1 antes de voltar para RGB
   * (só ≥ 0); o corte fica nos canais RGB, no fim de cada modificador. É o que o PowerPoint faz:
   * medido por pixel nos duotons (Pedido 10 do T06: `accent2` tint 45 % satMod 400 % = `#FFAB7C`,
   * não `#FFCEBE`; `accent4` shade 45 % satMod 135 % = `#D29500`, cor que já tinha S = 1).
   */
  const hsl = (fn: (h: number, s: number, l: number) => [number, number, number], satUnclamped = false): void => {
    const [h, s, l] = rgbToHsl(r, g, b);
    const [h2, s2, l2] = fn(h, s, l);
    const sat = satUnclamped ? (Number.isFinite(s2) && s2 > 0 ? s2 : 0) : clamp01(s2);
    [r, g, b] = hslToRgb(((h2 % 1) + 1) % 1, sat, clamp01(l2));
  };
  for (const m of elements(colorEl)) {
    if (m.uri !== NS.a) continue;
    const v = pct(m);
    switch (m.local) {
      case 'alpha':
        a = v;
        break;
      case 'alphaMod':
        a *= v;
        break;
      case 'alphaOff':
        a += v;
        break;
      case 'lumMod':
        hsl((h, s, l) => [h, s, l * v]);
        break;
      case 'lumOff':
        hsl((h, s, l) => [h, s, l + v]);
        break;
      case 'lum':
        hsl((h, s) => [h, s, v]);
        break;
      case 'satMod':
        hsl((h, s, l) => [h, s * v, l], true);
        break;
      case 'satOff':
        hsl((h, s, l) => [h, s + v, l], true);
        break;
      case 'sat':
        hsl((h, _s, l) => [h, v, l]);
        break;
      case 'hue':
        hsl((_h, s, l) => [Number(attr(m, 'val') ?? 0) / 21600000, s, l]);
        break;
      case 'hueMod':
        hsl((h, s, l) => [h * v, s, l]);
        break;
      case 'hueOff':
        hsl((h, s, l) => [h + Number(attr(m, 'val') ?? 0) / 21600000, s, l]);
        break;
      case 'shade':
        [r, g, b] = [r, g, b].map((c) => toSrgb(toLinear(c) * v)) as [number, number, number];
        break;
      case 'tint':
        [r, g, b] = [r, g, b].map((c) => toSrgb(1 - (1 - toLinear(c)) * v)) as [number, number, number];
        break;
      case 'gray': {
        const y = 0.3 * r + 0.59 * g + 0.11 * b;
        r = g = b = y;
        break;
      }
      case 'inv':
        [r, g, b] = [1 - r, 1 - g, 1 - b];
        break;
      case 'comp':
        hsl((h, s, l) => [h + 0.5, s, l]);
        break;
      case 'gamma':
        [r, g, b] = [r, g, b].map(toSrgb) as [number, number, number];
        break;
      case 'invGamma':
        [r, g, b] = [r, g, b].map(toLinear) as [number, number, number];
        break;
      case 'red':
        r = v;
        break;
      case 'redMod':
        r *= v;
        break;
      case 'redOff':
        r += v;
        break;
      case 'green':
        g = v;
        break;
      case 'greenMod':
        g *= v;
        break;
      case 'greenOff':
        g += v;
        break;
      case 'blue':
        b = v;
        break;
      case 'blueMod':
        b *= v;
        break;
      case 'blueOff':
        b += v;
        break;
      default:
        break;
    }
    r = clamp01(r);
    g = clamp01(g);
    b = clamp01(b);
    a = clamp01(a);
  }
  return { r, g, b, a };
}

function toColor(c: Rgb): Color {
  return formatColor({ r: c.r * 255, g: c.g * 255, b: c.b * 255, a: c.a });
}

/**
 * Resolve um elemento de cor DrawingML (`a:srgbClr`, `a:schemeClr`, `a:prstClr`,
 * `a:sysClr`, `a:scrgbClr`, `a:hslClr`) com seus modificadores (`alpha`, `lumMod`,
 * `lumOff`, `tint`, `shade`, `satMod`, `hueOff`…) para `#RRGGBB[AA]`.
 * `phClr` = cor de espaço reservado (estilos do tema). Retorna `null` se não houver cor.
 *
 * Aceita também um CONTÊINER de cor (`a:solidFill`, `a:fontRef`, `a:gs`, `a:outerShdw`…):
 * usa o primeiro elemento de cor filho.
 */
export function resolveColor(colorEl: XElement | undefined, theme: Theme, phClr?: Color): Color | null {
  if (!colorEl) return null;
  const c =
    colorEl.uri === NS.a && COLOR_ELEMENTS.has(colorEl.local)
      ? colorEl
      : elements(colorEl).find((e) => e.uri === NS.a && COLOR_ELEMENTS.has(e.local));
  if (!c) return null;
  let base: Rgb;
  switch (c.local) {
    case 'srgbClr':
      base = hexToRgb(attr(c, 'val') ?? '000000');
      break;
    case 'schemeClr': {
      const val = attr(c, 'val') ?? 'tx1';
      if (val === 'phClr') {
        if (phClr) {
          const p = parseColor(phClr);
          base = { r: p.r / 255, g: p.g / 255, b: p.b / 255, a: p.a };
        } else base = hexToRgb('000000');
      } else {
        const mapped = theme.colorMap[val] ?? val;
        base = hexToRgb(theme.colors[mapped] ?? theme.colors[val] ?? '000000');
      }
      break;
    }
    case 'sysClr':
      base = hexToRgb(attr(c, 'lastClr') ?? SYSTEM_COLORS[attr(c, 'val') ?? ''] ?? '000000');
      break;
    case 'prstClr':
      base = hexToRgb(presetColorHex(attr(c, 'val') ?? '') ?? '000000');
      break;
    case 'scrgbClr':
      base = {
        r: toSrgb(Number(attr(c, 'r') ?? 0) / 100000),
        g: toSrgb(Number(attr(c, 'g') ?? 0) / 100000),
        b: toSrgb(Number(attr(c, 'b') ?? 0) / 100000),
        a: 1,
      };
      break;
    default: {
      const [r, g, b] = hslToRgb(
        (Number(attr(c, 'hue') ?? 0) / 21600000) % 1,
        clamp01(Number(attr(c, 'sat') ?? 0) / 100000),
        clamp01(Number(attr(c, 'lum') ?? 0) / 100000),
      );
      base = { r, g, b, a: 1 };
    }
  }
  return toColor(applyModifiers(base, c));
}

/** Resolve `+mj-lt`/`+mn-lt`/`+mj-ea`… para o nome real da fonte do tema. */
export function resolveThemeFont(typeface: string, theme: Theme): string {
  const m = /^\+(mj|mn)-(lt|ea|cs)$/.exec(typeface.trim());
  if (!m) return typeface;
  const fonts = m[1] === 'mj' ? theme.fonts.major : theme.fonts.minor;
  const v = m[2] === 'lt' ? fonts.latin : m[2] === 'ea' ? fonts.ea : fonts.cs;
  return v || fonts.latin || typeface;
}

/** Lista de estilos do tema por `idx` de `p:style` (`fillRef`: 1..999 = preenchimentos, 1001+ = fundos). */
export function themeFillStyle(theme: Theme, idx: number): XElement | undefined {
  if (idx >= 1001) return theme.bgFillStyles[idx - 1001];
  if (idx >= 1) return theme.fillStyles[idx - 1];
  return undefined;
}
