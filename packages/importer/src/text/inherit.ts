/**
 * Cadeia de HERANÇA de estilos de texto do PowerPoint (o maior risco de fidelidade do texto:
 * o bug histórico deixava preta a caixa de fala do SUB, que é BRANCA).
 *
 * Ordem (precedência CRESCENTE — o que vem depois vence, atributo por atributo):
 *
 *   1. `presentation.xml/p:defaultTextStyle`
 *   2. mestre `p:txStyles`: `p:otherStyle` para shapes que NÃO são espaço reservado
 *      (`p:titleStyle`/`p:bodyStyle` para espaços reservados de título/corpo) [ver nota]
 *   3. (espaços reservados) `a:lstStyle` do placeholder do mestre e do layout
 *   4. `p:style/a:fontRef` do shape (fonte do tema + COR — é ela que pinta de branco o texto
 *      das formas inseridas pelo PowerPoint: `<a:fontRef idx="minor"><a:schemeClr val="lt1"/>`)
 *   5. `a:lstStyle` do próprio corpo de texto
 *   6. `a:pPr` do parágrafo / `a:rPr` do trecho (`a:endParaRPr` para o fim de parágrafo)
 *
 * Em cada lista vale `a:defPPr` e depois `a:lvl{N+1}pPr` do nível do parágrafo (0..8).
 * O `a:bodyPr` de um espaço reservado também herda (placeholder do mestre → do layout → o do
 * slide; `placeholderBodyPrs`). Shapes comuns não herdam `bodyPr`.
 * `a:pPr/a:defRPr` do PRÓPRIO parágrafo não entra na cadeia de trecho (o PowerPoint o
 * ignora; nos 6 jogos ele está sempre vazio).
 *
 * Nota [A VERIFICAR]: nos 6 jogos `p:defaultTextStyle` e `p:otherStyle` são IGUAIS, então a
 * posição relativa dos dois não muda nada aqui; seguimos a especificação (otherStyle cobre o
 * texto de shapes comuns) por cima do padrão da apresentação.
 *
 * Dono: agente IMPORTER-TEXT.
 */
import type { ShapeContext, SlideContext } from '../context.ts';
import { NS, attr, attrNum, child, children, elements, type XElement } from '../pkg/xml.ts';
import type { TextInheritance } from './text.ts';

// ---------------------------------------------------------------------------
// Listas de estilo herdadas
// ---------------------------------------------------------------------------

/** Espaço reservado (`p:nvPr/p:ph`) do shape, se houver. */
export function placeholderOf(shape: XElement | undefined): XElement | undefined {
  if (!shape) return undefined;
  for (const nv of elements(shape)) {
    if (nv.uri !== NS.p || !nv.local.startsWith('nv')) continue;
    return child(child(nv, NS.p, 'nvPr'), NS.p, 'ph');
  }
  return undefined;
}

type MasterStyle = 'titleStyle' | 'bodyStyle' | 'otherStyle';

function masterStyleFor(ph: XElement | undefined): MasterStyle {
  if (!ph) return 'otherStyle';
  const type = attr(ph, 'type') ?? 'obj';
  if (type === 'title' || type === 'ctrTitle') return 'titleStyle';
  if (type === 'body' || type === 'subTitle' || type === 'obj') return 'bodyStyle';
  return 'otherStyle';
}

/** Procura, numa árvore de layout/mestre, o placeholder correspondente (por `idx`, depois por tipo). */
function findPlaceholderShape(root: XElement | undefined, ph: XElement): XElement | undefined {
  const tree = child(child(root, NS.p, 'cSld'), NS.p, 'spTree');
  if (!tree) return undefined;
  const idx = attr(ph, 'idx');
  const type = attr(ph, 'type') ?? 'obj';
  const normalize = (t: string): string => (t === 'ctrTitle' ? 'title' : t === 'subTitle' || t === 'obj' ? 'body' : t);
  let byType: XElement | undefined;
  for (const sp of children(tree, NS.p, 'sp')) {
    const p = placeholderOf(sp);
    if (!p) continue;
    if (idx !== undefined && attr(p, 'idx') === idx) return sp;
    if (!byType && normalize(attr(p, 'type') ?? 'obj') === normalize(type)) byType = sp;
  }
  return byType;
}

function lstStyleOf(sp: XElement | undefined): XElement | undefined {
  return child(child(sp, NS.p, 'txBody'), NS.a, 'lstStyle');
}

/**
 * Listas de estilo HERDADAS por um shape (itens 1–3 da cadeia), em precedência crescente.
 * Não inclui `p:style/a:fontRef` nem a `a:lstStyle` do próprio corpo (aplicados depois).
 */
export function inheritedListStyles(shape: XElement | undefined, slide: SlideContext): XElement[] {
  const out: XElement[] = [];
  const dts = slide.file.pkg.presentation.defaultTextStyle;
  if (dts) out.push(dts);
  const ph = placeholderOf(shape);
  const txStyles = child(slide.master.xml, NS.p, 'txStyles');
  const ms = child(txStyles, NS.p, masterStyleFor(ph));
  if (ms) out.push(ms);
  if (ph) {
    const fromMaster = lstStyleOf(findPlaceholderShape(slide.master.xml, ph));
    if (fromMaster) out.push(fromMaster);
    const fromLayout = lstStyleOf(findPlaceholderShape(slide.layout.xml, ph));
    if (fromLayout) out.push(fromLayout);
  }
  return out;
}

/**
 * `a:bodyPr` HERDADOS por um espaço reservado (placeholder do mestre, depois do layout), em
 * precedência crescente; vazio para shapes comuns. Âncora, margens, quebra, autoajuste, `vert`
 * e `rot` de um título do mestre valem no slide se o slide não os redefinir.
 */
export function placeholderBodyPrs(shape: XElement | undefined, slide: SlideContext): XElement[] {
  const ph = placeholderOf(shape);
  if (!ph) return [];
  const out: XElement[] = [];
  for (const root of [slide.master.xml, slide.layout.xml]) {
    const bp = child(child(findPlaceholderShape(root, ph), NS.p, 'txBody'), NS.a, 'bodyPr');
    if (bp) out.push(bp);
  }
  return out;
}

/** `p:style/a:fontRef` de um shape. */
export function styleFontRef(shape: XElement | undefined): XElement | undefined {
  return child(child(shape, NS.p, 'style'), NS.a, 'fontRef');
}

/** O shape é caixa de texto (`p:cNvSpPr txBox="1"`)? */
export function isTextBoxShape(shape: XElement | undefined): boolean {
  const nv = child(shape, NS.p, 'nvSpPr');
  return attr(child(nv, NS.p, 'cNvSpPr'), 'txBox') === '1';
}

/**
 * Monta a `TextInheritance` completa de um shape (`p:sp`, `p:graphicFrame`…) — o que o
 * IMPORTER-CORE deve passar a `convertTextBody`.
 */
export function textInheritanceFor(shape: XElement, sctx: ShapeContext | SlideContext): TextInheritance {
  const slide = 'slide' in sctx ? sctx.slide : sctx;
  const fontRef = styleFontRef(shape);
  return {
    lstStyles: inheritedListStyles(shape, slide),
    ...(fontRef ? { fontRef } : {}),
    isTextBox: isTextBoxShape(shape),
  };
}

// ---------------------------------------------------------------------------
// Propriedades de PARÁGRAFO acumuladas
// ---------------------------------------------------------------------------

/** Propriedades de parágrafo depois de aplicar a cadeia (elementos guardados crus). */
export interface ParaProps {
  algn?: string;
  marL?: number;
  marR?: number;
  indent?: number;
  rtl?: boolean;
  defTabSz?: number;
  fontAlgn?: string;
  lnSpc?: XElement;
  spcBef?: XElement;
  spcAft?: XElement;
  /** `buNone` | `buAutoNum` | `buChar` | `buBlip`. */
  bullet?: XElement;
  /** `buFontTx` (segue o texto) ou `buFont`. */
  buFont?: XElement;
  /** `buClrTx` ou `buClr`. */
  buClr?: XElement;
  /** `buSzTx`, `buSzPct` ou `buSzPts`. */
  buSz?: XElement;
  tabLst?: XElement;
}

const BULLET_TYPES = new Set(['buNone', 'buAutoNum', 'buChar', 'buBlip']);

/** Aplica um `a:pPr`/`a:lvlNpPr`/`a:defPPr` por cima de `acc` (muta e devolve `acc`). */
export function mergeParaProps(acc: ParaProps, el: XElement | undefined): ParaProps {
  if (!el) return acc;
  const a = attr(el, 'algn');
  if (a !== undefined) acc.algn = a;
  const marL = attrNum(el, 'marL');
  if (marL !== undefined) acc.marL = marL;
  const marR = attrNum(el, 'marR');
  if (marR !== undefined) acc.marR = marR;
  const indent = attrNum(el, 'indent');
  if (indent !== undefined) acc.indent = indent;
  const rtl = attr(el, 'rtl');
  if (rtl !== undefined) acc.rtl = rtl === '1' || rtl === 'true';
  const tab = attrNum(el, 'defTabSz');
  if (tab !== undefined) acc.defTabSz = tab;
  const fa = attr(el, 'fontAlgn');
  if (fa !== undefined) acc.fontAlgn = fa;
  for (const c of elements(el)) {
    if (c.uri !== NS.a) continue;
    switch (c.local) {
      case 'lnSpc':
        acc.lnSpc = c;
        break;
      case 'spcBef':
        acc.spcBef = c;
        break;
      case 'spcAft':
        acc.spcAft = c;
        break;
      case 'buFontTx':
      case 'buFont':
        acc.buFont = c;
        break;
      case 'buClrTx':
      case 'buClr':
        acc.buClr = c;
        break;
      case 'buSzTx':
      case 'buSzPct':
      case 'buSzPts':
        acc.buSz = c;
        break;
      case 'tabLst':
        acc.tabLst = c;
        break;
      default:
        if (BULLET_TYPES.has(c.local)) acc.bullet = c;
    }
  }
  return acc;
}

// ---------------------------------------------------------------------------
// Propriedades de TRECHO acumuladas
// ---------------------------------------------------------------------------

/** Fonte declarada (`a:latin`/`a:ea`/`a:cs`/`a:sym`) com os metadados de família. */
export interface FontDecl {
  typeface: string;
  pitchFamily?: string;
  charset?: string;
}

/** Contorno de texto acumulado (`a:ln` pode vir em partes de níveis diferentes). */
export interface OutlineProps {
  w?: number;
  /** Elemento de preenchimento do contorno (`noFill`/`solidFill`/`gradFill`/`pattFill`). */
  fill?: XElement;
  dash?: XElement;
  join?: XElement;
  cap?: string;
  cmpd?: string;
  algn?: string;
}

/** Propriedades de trecho depois de aplicar a cadeia. */
export interface RunProps {
  sz?: number;
  b?: boolean;
  i?: boolean;
  u?: string;
  strike?: string;
  cap?: string;
  baseline?: number;
  spc?: number;
  kern?: number;
  lang?: string;
  latin?: FontDecl;
  ea?: FontDecl;
  cs?: FontDecl;
  sym?: FontDecl;
  /**
   * Último preenchimento da cadeia: `{ el, parent }` com `el` = `solidFill`/`noFill`/
   * `gradFill`/`blipFill`/`pattFill`/`grpFill`, ou o próprio `a:fontRef` (cor do tema).
   */
  fill?: { el: XElement; parent: XElement };
  /** Última cor SÓLIDA da cadeia (fallback de `RunStyle.color` quando o preenchimento é especial). */
  solid?: XElement;
  outline?: OutlineProps;
  /** `a:effectLst`/`a:effectDag` (lista completa: substitui a herdada). */
  effects?: XElement;
  highlight?: XElement;
  /** Elementos sem campo no formato encontrados na cadeia (`uLn`, `uFill`, `rtl`…). */
  unsupported?: XElement[];
}

const FILL_ELEMENTS = new Set(['noFill', 'solidFill', 'gradFill', 'blipFill', 'pattFill', 'grpFill']);
/** Filhos de `rPr` que não mudam a aparência ou que já são tratados em outro lugar. */
const IGNORED_RPR_CHILDREN = new Set(['hlinkClick', 'hlinkMouseOver', 'hlinkHover', 'extLst', 'uLnTx', 'uFillTx']);

function fontDecl(el: XElement): FontDecl | undefined {
  const typeface = attr(el, 'typeface');
  if (typeface === undefined || typeface === '') return undefined;
  const d: FontDecl = { typeface };
  const pf = attr(el, 'pitchFamily');
  if (pf !== undefined) d.pitchFamily = pf;
  const cs = attr(el, 'charset');
  if (cs !== undefined) d.charset = cs;
  return d;
}

function boolAttr(el: XElement, name: string): boolean | undefined {
  const v = attr(el, name);
  return v === undefined ? undefined : v === '1' || v === 'true';
}

function mergeOutline(prev: OutlineProps | undefined, ln: XElement): OutlineProps {
  const o: OutlineProps = { ...prev };
  const w = attrNum(ln, 'w');
  if (w !== undefined) o.w = w;
  const cap = attr(ln, 'cap');
  if (cap !== undefined) o.cap = cap;
  const cmpd = attr(ln, 'cmpd');
  if (cmpd !== undefined) o.cmpd = cmpd;
  const algn = attr(ln, 'algn');
  if (algn !== undefined) o.algn = algn;
  for (const c of elements(ln)) {
    if (c.uri !== NS.a) continue;
    if (c.local === 'noFill' || c.local === 'solidFill' || c.local === 'gradFill' || c.local === 'pattFill') o.fill = c;
    else if (c.local === 'prstDash' || c.local === 'custDash') o.dash = c;
    else if (c.local === 'round' || c.local === 'bevel' || c.local === 'miter') o.join = c;
  }
  return o;
}

/** Aplica um `a:rPr`/`a:defRPr`/`a:endParaRPr` por cima de `acc` (muta e devolve `acc`). */
export function mergeRunProps(acc: RunProps, el: XElement | undefined): RunProps {
  if (!el) return acc;
  const sz = attrNum(el, 'sz');
  if (sz !== undefined) acc.sz = sz;
  const b = boolAttr(el, 'b');
  if (b !== undefined) acc.b = b;
  const i = boolAttr(el, 'i');
  if (i !== undefined) acc.i = i;
  const u = attr(el, 'u');
  if (u !== undefined) acc.u = u;
  const strike = attr(el, 'strike');
  if (strike !== undefined) acc.strike = strike;
  const cap = attr(el, 'cap');
  if (cap !== undefined) acc.cap = cap;
  const baseline = attrNum(el, 'baseline');
  if (baseline !== undefined) acc.baseline = baseline;
  const spc = attrNum(el, 'spc');
  if (spc !== undefined) acc.spc = spc;
  const kern = attrNum(el, 'kern');
  if (kern !== undefined) acc.kern = kern;
  const lang = attr(el, 'lang');
  if (lang !== undefined && lang !== '') acc.lang = lang;
  for (const c of elements(el)) {
    if (c.uri !== NS.a) continue;
    if (FILL_ELEMENTS.has(c.local)) {
      if (c.local === 'grpFill') continue; // "o do grupo": sem efeito em texto
      acc.fill = { el: c, parent: el };
      if (c.local === 'solidFill') acc.solid = c;
      continue;
    }
    switch (c.local) {
      case 'latin': {
        const d = fontDecl(c);
        if (d) acc.latin = d;
        break;
      }
      case 'ea': {
        const d = fontDecl(c);
        if (d) acc.ea = d;
        break;
      }
      case 'cs': {
        const d = fontDecl(c);
        if (d) acc.cs = d;
        break;
      }
      case 'sym': {
        const d = fontDecl(c);
        if (d) acc.sym = d;
        break;
      }
      case 'ln':
        acc.outline = mergeOutline(acc.outline, c);
        break;
      case 'effectLst':
      case 'effectDag':
        acc.effects = c;
        break;
      case 'highlight':
        acc.highlight = c;
        break;
      default:
        if (!IGNORED_RPR_CHILDREN.has(c.local)) (acc.unsupported ??= []).push(c);
    }
  }
  return acc;
}

/**
 * Aplica `p:style/a:fontRef`: fonte do tema (`idx="minor"|"major"`; `none` = não muda) e a
 * cor (se houver elemento de cor dentro).
 */
export function mergeFontRef(acc: RunProps, fontRef: XElement | undefined): RunProps {
  if (!fontRef) return acc;
  const idx = attr(fontRef, 'idx');
  if (idx === 'minor' || idx === 'major') {
    const p = idx === 'minor' ? '+mn' : '+mj';
    acc.latin = { typeface: `${p}-lt` };
    acc.ea = { typeface: `${p}-ea` };
    acc.cs = { typeface: `${p}-cs` };
  }
  if (elements(fontRef).some((e) => e.uri === NS.a && e.local.endsWith('Clr'))) {
    acc.fill = { el: fontRef, parent: fontRef };
    acc.solid = fontRef;
  }
  return acc;
}

/** Elemento de nível (`a:lvl{N+1}pPr`) de uma lista de estilos. */
export function levelOf(list: XElement | undefined, level: number): XElement | undefined {
  return child(list, NS.a, `lvl${level + 1}pPr`);
}

/** Estilo de um nível numa cadeia: `{ para, run }` já acumulados (defPPr → lvlNpPr, lista por lista). */
export interface LevelStyle {
  para: ParaProps;
  run: RunProps;
}

/**
 * Acumula as listas herdadas, o `fontRef` e a lista do próprio corpo para um nível.
 * O resultado é a BASE de cada parágrafo daquele nível (antes do `a:pPr`/`a:rPr`).
 */
export function levelStyle(
  inherited: readonly XElement[],
  fontRef: XElement | undefined,
  own: XElement | undefined,
  level: number,
): LevelStyle {
  const para: ParaProps = {};
  const run: RunProps = {};
  const apply = (list: XElement): void => {
    for (const el of [child(list, NS.a, 'defPPr'), levelOf(list, level)]) {
      if (!el) continue;
      mergeParaProps(para, el);
      mergeRunProps(run, child(el, NS.a, 'defRPr'));
    }
  };
  for (const list of inherited) apply(list);
  mergeFontRef(run, fontRef);
  if (own) apply(own);
  return { para, run };
}

/** Cópia rasa (as listas internas são copiadas para não vazar mutações entre trechos). */
export function cloneRunProps(r: RunProps): RunProps {
  const c: RunProps = { ...r };
  if (r.outline) c.outline = { ...r.outline };
  if (r.unsupported) c.unsupported = [...r.unsupported];
  return c;
}
