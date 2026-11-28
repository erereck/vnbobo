/**
 * `p:txBody` → `TextBody` + o que não cabe nele (`origin.raw`, `origin.lost`, motivo de
 * `raster`), avisos e uso de fontes. É o núcleo de `convertTextBody` (`text.ts`).
 *
 * Por que existe uma versão "detalhada": `convertTextBody` devolve só o `TextBody`, mas o
 * texto também produz dados do OBJETO (XML original de texto 3D e de símbolos para
 * `origin.raw`, a marca de candidato a `raster`). O IMPORTER-CORE chama
 * `convertTextBodyDetailed` e mescla `raw`/`lost` na origem do objeto e `raster` em
 * `origin.rasterCandidate` (ver CONTRACT, T03).
 *
 * Dono: agente IMPORTER-TEXT.
 */
import {
  OOXML_DEFAULTS,
  ORIGIN_RAW_MAX_CHARS,
  colorAlpha,
  emuToPt,
  ooxmlAngleToDeg,
  ooxmlPercentToFraction,
  round,
  type Bullet,
  type Paragraph,
  type RasterImage,
  type Run,
  type RunStyle,
  type Spacing,
  type TabStop,
  type TextBody,
  type TextLink,
} from '@vnbobo/format';
import { findSubstitution } from '@vnbobo/fonts';
import { convertHyperlink } from '../actions/actions.ts';
import type { FontCollector, ShapeContext, ShapeInfo, SlideContext } from '../context.ts';
import {
  NS,
  attr,
  attrNum,
  child,
  children,
  elements,
  resolveAlternateContent,
  textContent,
  type XAttr,
  type XElement,
} from '../pkg/xml.ts';
import { scene3dOf } from '../shapes/paint.ts';
import type { Theme } from '../theme/theme.ts';
import {
  cloneRunProps,
  inheritedListStyles,
  levelStyle,
  mergeParaProps,
  mergeRunProps,
  placeholderBodyPrs,
  styleFontRef,
  type LevelStyle,
  type ParaProps,
} from './inherit.ts';
import {
  applyLinkLook,
  colorOf,
  fontName,
  newTextNotes,
  noteRaw,
  sameStyle,
  toRunStyle,
  type StyleEnv,
} from './style.ts';
import { convertSymbolText, isSymbolPua, symbolFontKind, type SymbolFontKind } from './symbols.ts';
import type { TextInheritance } from './text.ts';

export type RasterReason = RasterImage['reason'];

/** Resultado completo da conversão de um corpo de texto. */
export interface TextConversion {
  body: TextBody;
  /** Para `ObjectOrigin.raw` (chaves prefixadas com `txBody/`; cada valor ≤ `ORIGIN_RAW_MAX_CHARS`). */
  raw: Record<string, string>;
  /** Para `ObjectOrigin.lost` (recursos aproximados/descartados). */
  lost: string[];
  /**
   * Candidato a `raster` (imagem pronta no lugar do vetor), por prioridade: `text3d` > `warp` >
   * `symbolFont` > `decorativeFont`. O objeto NÃO recebe `raster` agora (não há imagem): o
   * IMPORTER-CORE grava o motivo em `origin.rasterCandidate` (campo do fim da onda 1, que
   * substituiu a convenção antiga `lost: ['raster:<motivo>']`) para a ferramenta de
   * rasterização (F1).
   */
  raster?: RasterReason;
}

/** Texto-dado invisível: até este tamanho (pt) o trecho conta como dado (censo: `sz ≤ 200`). */
export const DATA_TEXT_MAX_PT = 2;

const PARA_ITEMS = new Set(['r', 'br', 'fld']);
const PARA_IGNORED = new Set(['pPr', 'endParaRPr', 'extLst']);
/** Atributos de `bodyPr` tratados (ou neutros). Os outros, com valor fora do padrão, vão para `lost`. */
const BODYPR_NEUTRAL: Readonly<Record<string, string | null>> = {
  lIns: null,
  tIns: null,
  rIns: null,
  bIns: null,
  anchor: null,
  anchorCtr: null,
  wrap: null,
  vert: null,
  rot: null,
  upright: null,
  numCol: null,
  spcCol: null,
  rtlCol: '0',
  spcFirstLastPara: '0',
  forceAA: '0',
  compatLnSpc: null,
  fromWordArt: '0',
  horzOverflow: 'overflow',
  vertOverflow: 'overflow',
};

function codePoints(s: string): number {
  let n = 0;
  for (const _ of s) n++;
  return n;
}

/**
 * Texto de um `a:t` como o formato quer. 1) Escapes `_xHHHH_` (ST_Xstring do OOXML: caractere que
 * o XML 1.0 não aceita, ex. `_x000B_` = tabulação vertical; `_x005F_` = "_" literal) viram o
 * caractere, numa passada só (`_x005F_x000B_` → "_x000B_" literal, pela regra do ST_Xstring). 2) `\r`, `\v`
 * e `\f` viram `\n` (FORMATO §6.2: nunca `\r` nem `\v`). 0 escapes nos 6 jogos.
 */
function normalizeText(s: string): string {
  return s
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\r\n?/g, '\n')
    .replace(/[\v\f]/g, '\n');
}

/** Filhos de um `a:p` com `mc:AlternateContent` resolvido (prefere o ramo só com r/br/fld). */
function paragraphItems(p: XElement): XElement[] {
  const out: XElement[] = [];
  for (const c of elements(p)) {
    if (c.uri === NS.mc && c.local === 'AlternateContent') {
      const choice = resolveAlternateContent(c);
      const fallback = children(child(c, NS.mc, 'Fallback'), NS.a);
      const known = (els: XElement[]): boolean => els.length > 0 && els.every((e) => isParaItem(e));
      out.push(...(known(choice) ? choice : known(fallback) ? fallback : choice));
    } else out.push(c);
  }
  return out;
}

function isParaItem(e: XElement): boolean {
  return e.uri === NS.a && PARA_ITEMS.has(e.local);
}

/** Texto plano (regras de macro, `$text(Nome)`): parágrafos com `\n`, `a:br` = `\n`, sem trocas. */
export function plainTextOf(txBody: XElement | undefined): string {
  if (!txBody) return '';
  return children(txBody, NS.a, 'p')
    .map((p) =>
      paragraphItems(p)
        .map((it) =>
          !isParaItem(it) ? '' : it.local === 'br' ? '\n' : normalizeText(textContent(child(it, NS.a, 't'))),
        )
        .join(''),
    )
    .join('\n');
}

/** Informação do shape dono do corpo de texto (para links e avisos). */
function shapeInfoOf(txBody: XElement, sctx: ShapeContext): ShapeInfo | undefined {
  const shape = txBody.parent;
  if (!shape) return undefined;
  const nv = elements(shape).find((e) => e.uri === NS.p && e.local.startsWith('nv'));
  const cNvPr = child(nv, NS.p, 'cNvPr');
  const id = attrNum(cNvPr, 'id');
  if (id === undefined) return undefined;
  const element = (['sp', 'pic', 'grpSp', 'cxnSp', 'graphicFrame', 'contentPart'] as const).find(
    (k) => k === shape.local,
  );
  let text: string | undefined;
  return {
    shapeId: id,
    name: attr(cNvPr, 'name') ?? '',
    objectId: sctx.slide.objectId(id),
    element: element ?? 'sp',
    // Só os links de trecho precisam do texto plano: calculado na primeira leitura.
    get text(): string {
      return (text ??= plainTextOf(txBody));
    },
  };
}

// ---------------------------------------------------------------------------
// Corpo (bodyPr)
// ---------------------------------------------------------------------------

// `bodyPr/a:scene3d` → `TextBody.scene3d` usa o `scene3dOf` das FORMAS (`shapes/paint.ts`, T02):
// a mesma câmera no XML dá o mesmo `Scene3D` no objeto e no texto.

/**
 * `sp3d` do TEXTO com profundidade/bisel/contorno de verdade (um `<a:sp3d/>` vazio não muda nada).
 * Mais estrito que o `hasSp3d` das formas (qualquer atributo/filho): aqui o resultado decide o
 * candidato a raster `text3d` + aviso `text.3d`, e só extrusão, contorno e bisel dão volume ao
 * texto (material ou cor de extrusão sem profundidade nem bisel não). Nos 6 jogos: 156/32/1
 * corpos = linha `bodyPr sp3d` do censo.
 */
function isRealSp3d(sp3d: XElement | undefined): boolean {
  if (!sp3d) return false;
  if ((attrNum(sp3d, 'extrusionH') ?? 0) > 0 || (attrNum(sp3d, 'contourW') ?? 0) > 0) return true;
  return elements(sp3d).some((e) => e.local === 'bevelT' || e.local === 'bevelB');
}

/** Percentual que pode vir como "62500" ou "62.5%". */
function percentAttr(el: XElement | undefined, name: string): number | undefined {
  const v = attr(el, name);
  if (v === undefined) return undefined;
  const n = v.endsWith('%') ? Number(v.slice(0, -1)) * 1000 : Number(v);
  return Number.isFinite(n) ? ooxmlPercentToFraction(n) : undefined;
}

const ANCHORS = new Set(['t', 'ctr', 'b', 'just', 'dist']);
const VERTS = new Set(['vert', 'vert270', 'wordArtVert', 'eaVert', 'mongolianVert', 'wordArtVertRtl']);

interface BodyFlags {
  raster: Set<RasterReason>;
  warnings: { code: 'text.3d' | 'text.warp'; message: string }[];
}

/** Filhos de `bodyPr` que ocupam a mesma "vaga" (um substitui o outro na herança). */
const AUTOFIT_ELEMENTS = new Set(['noAutofit', 'spAutoFit', 'normAutofit']);

/**
 * Propriedades do corpo a partir das camadas de `a:bodyPr` em precedência CRESCENTE (placeholder
 * do mestre → do layout → o do próprio corpo; shapes comuns só têm a última): cada atributo vale
 * o do último nível que o define; filhos por vaga (autoajuste, `scene3d`, `sp3d`…), o último vence.
 */
function bodyProps(layers: readonly XElement[], env: StyleEnv, flags: BodyFlags): Omit<TextBody, 'paragraphs'> {
  const attrs = new Map<string, XAttr>();
  const slots = new Map<string, XElement>();
  for (const bp of layers) {
    for (const a of bp.attrs) attrs.set(`${a.uri} ${a.local}`, a);
    for (const c of elements(bp)) {
      if (c.uri === NS.a) slots.set(AUTOFIT_ELEMENTS.has(c.local) ? 'autofit' : c.local, c);
    }
  }
  const get = (n: string): string | undefined => attrs.get(` ${n}`)?.value;
  const num = (n: string): number | undefined => {
    const v = get(n);
    const x = v === undefined || v === '' ? NaN : Number(v);
    return Number.isFinite(x) ? x : undefined;
  };
  const ins = OOXML_DEFAULTS.textInsets;
  const pt = (n: string, d: number): number => {
    const v = num(n);
    return v === undefined ? d : round(emuToPt(v), 4);
  };
  const anchor = get('anchor') ?? 't';
  const body: Omit<TextBody, 'paragraphs'> = {
    insets: { l: pt('lIns', ins.l), t: pt('tIns', ins.t), r: pt('rIns', ins.r), b: pt('bIns', ins.b) },
    anchor: (ANCHORS.has(anchor) ? anchor : 't') as TextBody['anchor'],
    wrap: get('wrap') !== 'none',
    autofit: 'none',
  };
  if (get('anchorCtr') === '1' || get('anchorCtr') === 'true') body.anchorCenter = true;
  const vert = get('vert');
  if (vert && VERTS.has(vert)) body.vert = vert as NonNullable<TextBody['vert']>;
  const rot = num('rot');
  if (rot) body.rot = round(ooxmlAngleToDeg(rot), 4);
  if (get('upright') === '1' || get('upright') === 'true') body.upright = true;
  const numCol = num('numCol');
  if (numCol !== undefined && numCol > 1) {
    body.columns = { count: Math.round(numCol), spacing: round(emuToPt(num('spcCol') ?? 0), 4) };
  }
  for (const a of attrs.values()) {
    if (a.uri !== '' || !(a.local in BODYPR_NEUTRAL)) {
      env.notes.lost.add(`a:bodyPr@${a.local}`);
      continue;
    }
    const neutral = BODYPR_NEUTRAL[a.local];
    if (neutral !== null && neutral !== undefined && a.value !== neutral && a.value !== 'false') {
      env.notes.lost.add(`a:bodyPr@${a.local}`);
    }
  }
  const scene = slots.get('scene3d');
  for (const c of slots.values()) {
    switch (c.local) {
      case 'noAutofit':
        body.autofit = 'none';
        break;
      case 'spAutoFit':
        body.autofit = 'shape';
        break;
      case 'normAutofit': {
        body.autofit = 'normal';
        const fs = percentAttr(c, 'fontScale');
        if (fs !== undefined && fs !== 1) body.fontScale = round(fs, 6);
        const lr = percentAttr(c, 'lnSpcReduction');
        if (lr) body.lineSpaceReduction = round(lr, 6);
        break;
      }
      case 'scene3d': {
        const s = scene3dOf(c);
        if (s) body.scene3d = s;
        break;
      }
      case 'sp3d':
        if (isRealSp3d(c)) {
          noteRaw(env.notes, 'txBody/a:sp3d', c);
          if (scene) noteRaw(env.notes, 'txBody/a:scene3d', scene);
          env.notes.lost.add('txBody/a:sp3d');
          flags.raster.add('text3d');
          flags.warnings.push({
            code: 'text.3d',
            message: 'Texto com extrusão/bisel 3D (sp3d) sem campo no formato: XML em origin.raw; candidato a raster.',
          });
        }
        break;
      case 'prstTxWarp': {
        const prst = attr(c, 'prst') ?? 'textNoShape';
        if (prst !== 'textNoShape') {
          noteRaw(env.notes, 'txBody/a:prstTxWarp', c);
          env.notes.lost.add('txBody/a:prstTxWarp');
          flags.raster.add('warp');
          flags.warnings.push({
            code: 'text.warp',
            message: `WordArt deformado (${prst}) não suportado; candidato a raster.`,
          });
        }
        break;
      }
      case 'flatTx':
        if ((attrNum(c, 'z') ?? 0) !== 0) {
          noteRaw(env.notes, 'txBody/a:flatTx', c);
          env.notes.lost.add('txBody/a:flatTx');
        }
        break;
      case 'extLst':
        break;
      default:
        env.notes.lost.add(`a:bodyPr/a:${c.local}`);
        noteRaw(env.notes, `txBody/a:${c.local}`, c);
    }
  }
  return body;
}

// ---------------------------------------------------------------------------
// Parágrafo
// ---------------------------------------------------------------------------

const ALIGNS: Readonly<Record<string, Paragraph['align']>> = {
  l: 'l',
  ctr: 'ctr',
  r: 'r',
  just: 'just',
  justLow: 'just',
  dist: 'dist',
  thaiDist: 'dist',
};

function spacingOf(el: XElement | undefined, skipValue: number): Spacing | undefined {
  const pct = child(el, NS.a, 'spcPct');
  if (pct) {
    const v = round(ooxmlPercentToFraction(percentAttrRaw(pct)), 6);
    return v === skipValue ? undefined : { pct: v };
  }
  const pts = child(el, NS.a, 'spcPts');
  if (pts) {
    const v = round((attrNum(pts, 'val') ?? 0) / 100, 4);
    return v === 0 && skipValue === 0 ? undefined : { pt: v };
  }
  return undefined;
}

/** `val` de `spcPct`/`buSzPct` (inteiro em 1/1000 de % ou "NN%"), em unidades OOXML (100 000 = 100 %). */
function percentAttrRaw(el: XElement): number {
  const v = attr(el, 'val') ?? '0';
  const n = v.endsWith('%') ? Number(v.slice(0, -1)) * 1000 : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const TAB_ALIGNS = new Set(['l', 'ctr', 'r', 'dec']);

function tabsOf(tabLst: XElement | undefined): TabStop[] {
  return children(tabLst, NS.a, 'tab')
    .map((t) => {
      const algn = attr(t, 'algn') ?? 'l';
      return {
        pos: round(emuToPt(attrNum(t, 'pos') ?? 0), 4),
        align: (TAB_ALIGNS.has(algn) ? algn : 'l') as TabStop['align'],
      };
    })
    .filter((t) => t.pos >= 0)
    .sort((a, b) => a.pos - b.pos);
}

function bulletOf(pp: ParaProps, firstSize: number, env: StyleEnv, sym: SymbolTally): Bullet | undefined {
  const b = pp.bullet;
  if (!b || b.local === 'buNone') return undefined;
  const extra: { font?: string; color?: string; size?: number } = {};
  let symKind: SymbolFontKind | null = null;
  if (pp.buFont?.local === 'buFont') {
    const f = fontName({ typeface: attr(pp.buFont, 'typeface') ?? '' }, env.theme);
    if (f) {
      extra.font = f;
      symKind = symbolFontKind(f, attr(pp.buFont, 'charset'));
    }
  }
  if (pp.buClr?.local === 'buClr') {
    const c = colorOf(pp.buClr, env);
    if (c) extra.color = c;
  }
  if (pp.buSz?.local === 'buSzPct') extra.size = round(ooxmlPercentToFraction(percentAttrRaw(pp.buSz)), 6);
  else if (pp.buSz?.local === 'buSzPts' && firstSize > 0) {
    extra.size = round((attrNum(pp.buSz, 'val') ?? 0) / 100 / firstSize, 6);
  }
  if (b.local === 'buChar') {
    let ch = attr(b, 'char') ?? '•';
    if (symKind) {
      const conv = convertSymbolText(ch, symKind, 'all');
      sym.mapped += conv.mapped;
      for (const u of conv.unmapped) sym.unmapped.add(`${extra.font}:0x${u.toString(16).toUpperCase()}`);
      if (conv.unmapped.length === 0) {
        ch = conv.text;
        delete extra.font; // já é Unicode: a fonte do texto desenha
      }
      sym.fonts.add(extra.font ?? 'símbolo');
    }
    return { type: 'char', char: ch || '•', ...extra };
  }
  if (b.local === 'buAutoNum') {
    const startAt = attrNum(b, 'startAt');
    return {
      type: 'autoNum',
      scheme: attr(b, 'type') ?? 'arabicPeriod',
      ...(startAt !== undefined ? { startAt } : {}),
      ...extra,
    };
  }
  // buBlip (marcador com imagem): sem campo; vira "•" e o XML fica guardado.
  env.notes.lost.add('a:pPr/a:buBlip');
  noteRaw(env.notes, 'txBody/a:buBlip', b);
  return { type: 'char', char: '•', ...extra };
}

interface SymbolTally {
  mapped: number;
  unmapped: Set<string>;
  fonts: Set<string>;
}

// ---------------------------------------------------------------------------
// Conversão principal
// ---------------------------------------------------------------------------

/** Trecho invisível usado como DADO pelo VBA (1 pt, alpha 0…). */
function isDataRun(r: Run): boolean {
  if (r.text.trim() === '') return false;
  if (r.size <= DATA_TEXT_MAX_PT) return true;
  if (r.outline) return false;
  return r.fill?.type === 'none' || (!r.fill && colorAlpha(r.color) === 0);
}

/**
 * Registra com 0 caractere as famílias de parágrafos SEM texto que `fonts` ainda não conhece.
 * `runFonts` (já registradas por este corpo) evita consultar o coletor no caso comum; a consulta
 * (`usage()`, ~30 famílias) só acontece quando sobra família desconhecida.
 */
function noteEmptyParagraphFonts(
  fonts: FontCollector,
  emptyFonts: ReadonlySet<string>,
  runFonts: ReadonlySet<string>,
  slideId: SlideContext['slideId'],
): void {
  // `FontCollector.has` (Pedido 6 do T03, aplicado pelo arquiteto no fim da onda 1): mesma
  // regra de antes (só família nova), sem montar `usage()` a cada corpo.
  for (const f of emptyFonts) if (!runFonts.has(f) && !fonts.has(f)) fonts.note(f, 0, slideId);
}

/**
 * Converte um corpo de texto. `undefined` só se não houver nenhum `a:p`: corpos vazios são
 * mantidos com o estilo efetivo (alvos de `setText` do VBA; ver o comentário no fim).
 */
export function convertTextBodyDetailed(
  txBody: XElement,
  sctx: ShapeContext,
  inherit: Partial<TextInheritance> = {},
): TextConversion | undefined {
  const slide = sctx.slide;
  const theme: Theme = slide.theme;
  const notes = newTextNotes();
  const env: StyleEnv = { sctx, theme, notes };
  const shapeEl = txBody.parent ?? undefined;
  const info = shapeInfoOf(txBody, sctx);
  const where = info ? { objectId: info.objectId, shapeName: info.name } : {};
  const own = child(txBody, NS.a, 'lstStyle');
  // A lstStyle do próprio corpo sai da lista (é aplicada depois do fontRef). Lista que fica
  // vazia (nada passado, ou SÓ a do corpo) = cadeia calculada do slide.
  const passed = (inherit.lstStyles ?? []).filter((l) => l !== own);
  const inheritedLists = passed.length ? passed : inheritedListStyles(shapeEl, slide);
  const fontRef = inherit.fontRef ?? styleFontRef(shapeEl);

  const flags: BodyFlags = { raster: new Set(), warnings: [] };
  const ownBodyPr = child(txBody, NS.a, 'bodyPr');
  const bodyLayers = [...placeholderBodyPrs(shapeEl, slide), ...(ownBodyPr ? [ownBodyPr] : [])];
  const bodyBase = bodyProps(bodyLayers, env, flags);

  const levels = new Map<number, LevelStyle>();
  const styleOfLevel = (lvl: number): LevelStyle => {
    let s = levels.get(lvl);
    if (!s) levels.set(lvl, (s = levelStyle(inheritedLists, fontRef, own, lvl)));
    return s;
  };

  const sym: SymbolTally = { mapped: 0, unmapped: new Set(), fonts: new Set() };
  const decorative = new Set<string>();
  const runFonts = new Set<string>();
  const emptyFonts = new Set<string>();
  const paragraphs: Paragraph[] = [];

  for (const p of children(txBody, NS.a, 'p')) {
    const pPr = child(p, NS.a, 'pPr');
    const level = Math.min(8, Math.max(0, Math.round(attrNum(pPr, 'lvl') ?? 0)));
    const base = styleOfLevel(level);
    const pp: ParaProps = mergeParaProps({ ...base.para }, pPr);
    const runs: Run[] = [];
    for (const it of paragraphItems(p)) {
      if (!isParaItem(it)) {
        if (!(it.uri === NS.a && PARA_IGNORED.has(it.local))) {
          notes.lost.add(`a:p/${it.name}`);
          noteRaw(notes, `txBody/${it.name}`, it);
        }
        continue;
      }
      const rp = mergeRunProps(cloneRunProps(base.run), child(it, NS.a, 'rPr'));
      const style = toRunStyle(rp, env);
      if (it.local === 'br') {
        const prev = runs[runs.length - 1];
        if (prev && !prev.link && prev.field === undefined && sameStyle(prev, style)) prev.text += '\n';
        else runs.push({ ...style, text: '\n' });
        continue;
      }
      let text = normalizeText(textContent(child(it, NS.a, 't')));
      // Fonte de símbolos: latina de símbolos (todo o texto) ou a:sym (só a área privada).
      const latinKind = symbolFontKind(style.font, rp.latin?.charset);
      const symKind = latinKind ? null : symbolFontKind(style.fontSym, rp.sym?.charset ?? '2');
      const mode: 'all' | 'pua' = latinKind ? 'all' : 'pua';
      const kind: SymbolFontKind | null =
        latinKind ?? symKind ?? ([...text].some((c) => isSymbolPua(c.codePointAt(0) as number)) ? 'other' : null);
      if (kind) {
        const conv = convertSymbolText(text, kind, mode);
        if (conv.mapped || conv.unmapped.length) {
          const fam = (latinKind ? style.font : style.fontSym) ?? '(sem fonte de símbolos)';
          sym.fonts.add(fam);
          sym.mapped += conv.mapped;
          for (const u of conv.unmapped) sym.unmapped.add(`${fam}:0x${u.toString(16).toUpperCase()}`);
          noteRaw(notes, 'txBody/a:sym', it);
          text = conv.text;
        }
      }
      const run: Run = { ...style, text };
      if (it.local === 'fld') {
        run.field = attr(it, 'type') ?? 'field';
      }
      applyLinkLook(run, child(it, NS.a, 'rPr'), env);
      const link = runLink(it, info, sctx);
      if (link) run.link = link;
      runs.push(run);
      slide.file.ctx.fonts.note(style.font, codePoints(text), slide.slideId);
      runFonts.add(style.font);
      if (findSubstitution(style.font)?.decorative) decorative.add(style.font);
    }
    const endPr = child(p, NS.a, 'endParaRPr');
    const endStyle = toRunStyle(mergeRunProps(cloneRunProps(base.run), endPr), env);
    if (!runs.some((x) => x.text.replace(/\n/g, '') !== '')) emptyFonts.add(endStyle.font);
    paragraphs.push(paragraphOf(pp, level, runs, endStyle, env, sym));
  }
  // Fonte de parágrafo SEM texto (corpo vazio = alvo de `setText`; linha em branco): também é
  // usada (texto que o VBA escreve, altura da linha), então entra em `ctx.fonts` — senão some
  // de `project.fonts.substitutions` e do aviso de fonte desconhecida. Com 0 caractere e só para
  // família que `ctx.fonts` ainda não tem (de qualquer módulo; os trechos deste corpo já foram
  // registrados acima): `FontUsage.runs` continua contando trechos (no máximo +1 por família;
  // medido: Calibri do ep1 iria de 430 a 3 904 "trechos" sem isso). Consulta o próprio coletor —
  // nenhum estado do texto sobrevive entre chamadas.
  noteEmptyParagraphFonts(slide.file.ctx.fonts, emptyFonts, runFonts, slide.slideId);

  // Corpo sem nenhum parágrafo (XML inválido para o PowerPoint): nada a guardar. Corpos VAZIOS
  // (só `a:endParaRPr`) são mantidos: o VBA escreve em caixas vazias (`setText`) e o texto novo
  // usa o estilo efetivo do corpo (ex.: branco do fontRef) — sem ele o renderer cairia no padrão
  // preto. Custo medido (CONTRACT, T03): até ~960 KB de JSON cru por episódio do SUB (~5 KB
  // gzip); podar os que nada escreve é passo de projeto (Pedido 7). O renderer não testa toque
  // em texto vazio.
  if (!paragraphs.length) return undefined;

  const body: TextBody = { ...bodyBase, paragraphs };
  const textRuns = paragraphs.flatMap((pa) => pa.runs).filter((r) => r.text.trim() !== '');
  if (textRuns.length && textRuns.every(isDataRun)) body.role = 'data';

  // Avisos e marcas por corpo de texto (um por código).
  for (const w of flags.warnings) slide.warn(w.code, w.message, where);
  if (sym.mapped || sym.unmapped.size) {
    const fonts = [...sym.fonts].join(', ');
    if (sym.unmapped.size) {
      flags.raster.add('symbolFont');
      notes.lost.add('a:sym');
    }
    slide.warn(
      'text.symbolFont',
      sym.unmapped.size
        ? `Fonte de símbolos (${fonts}): ${sym.mapped} caractere(s) trocado(s) por Unicode; sem equivalente: ${[...sym.unmapped].join(' ')} — candidato a raster.`
        : `Fonte de símbolos (${fonts}): ${sym.mapped} caractere(s) trocado(s) pelo equivalente Unicode (original em origin.raw).`,
      { ...where, data: { mapped: sym.mapped, unmapped: [...sym.unmapped] } },
    );
  }
  for (const f of decorative) {
    flags.raster.add('decorativeFont');
    slide.warn('text.decorativeFont', `Fonte decorativa "${f}" (substituta aproximada; candidata a imagem).`, where);
  }
  if (notes.effects.size) {
    slide.warn(
      'effect.unsupported',
      `Efeito(s) de texto sem suporte: ${[...notes.effects].join(', ')} (XML em origin.raw).`,
      where,
    );
    for (const e of notes.effects) notes.lost.add(`a:rPr/a:effectLst/a:${e}`);
  }

  // Motivo de candidato a imagem pronta → `origin.rasterCandidate` (o CORE grava; não vai mais em `lost`).
  const raster = (['text3d', 'warp', 'symbolFont', 'decorativeFont'] as const).find((r) => flags.raster.has(r));
  const raw: Record<string, string> = {};
  for (const [k, list] of notes.raw) {
    let s = '';
    for (const x of list) {
      if (s.length + x.length > ORIGIN_RAW_MAX_CHARS) {
        notes.lost.add(`${k}(origin.raw truncado)`);
        break;
      }
      s += x;
    }
    if (s) raw[k] = s;
  }
  return { body, raw, lost: [...notes.lost].sort(), ...(raster ? { raster } : {}) };
}

function paragraphOf(
  pp: ParaProps,
  level: number,
  runs: Run[],
  endStyle: RunStyle,
  env: StyleEnv,
  sym: SymbolTally,
): Paragraph {
  const para: Paragraph = { runs };
  const align = ALIGNS[pp.algn ?? 'l'];
  if (align && align !== 'l') para.align = align;
  if (level) para.level = level;
  if (pp.marL) para.marginLeft = round(emuToPt(pp.marL), 4);
  if (pp.indent) para.indent = round(emuToPt(pp.indent), 4);
  if (pp.marR) env.notes.lost.add('a:pPr@marR');
  if (pp.fontAlgn && pp.fontAlgn !== 'auto' && pp.fontAlgn !== 'base') env.notes.lost.add('a:pPr@fontAlgn');
  const ls = spacingOf(pp.lnSpc, 1);
  if (ls) para.lineSpacing = ls;
  const sb = spacingOf(pp.spcBef, 0);
  if (sb) para.spaceBefore = sb;
  const sa = spacingOf(pp.spcAft, 0);
  if (sa) para.spaceAfter = sa;
  const hasText = runs.some((r) => r.text.replace(/\n/g, '') !== '');
  if (hasText) {
    const bullet = bulletOf(pp, runs[0]?.size ?? endStyle.size, env, sym);
    if (bullet) para.bullet = bullet;
  }
  if (pp.rtl) para.rtl = true;
  const tabs = tabsOf(pp.tabLst);
  const tabSize = round(emuToPt(pp.defTabSz ?? OOXML_DEFAULTS.tabSizePt * 12700), 4);
  const hasTabChar = runs.some((r) => r.text.includes('\t'));
  if (tabSize > 0 && (hasTabChar || tabs.length || tabSize !== OOXML_DEFAULTS.tabSizePt)) para.tabSize = tabSize;
  if (tabs.length) para.tabs = tabs;
  para.endStyle = endStyle;
  return para;
}

/** Links de trecho (`a:hlinkClick`, `a:hlinkMouseOver`/`a:hlinkHover`) → ações via `convertHyperlink` (T05). */
function runLink(r: XElement, info: ShapeInfo | undefined, sctx: ShapeContext): TextLink | undefined {
  const rPr = child(r, NS.a, 'rPr');
  if (!rPr || !info) return undefined;
  const link: TextLink = {};
  const pairs: [XElement | undefined, 'click' | 'hover'][] = [
    [child(rPr, NS.a, 'hlinkClick'), 'click'],
    [child(rPr, NS.a, 'hlinkMouseOver') ?? child(rPr, NS.a, 'hlinkHover'), 'hover'],
  ];
  for (const [h, trigger] of pairs) {
    if (!h) continue;
    const actions = convertHyperlink(h, trigger, info, sctx);
    if (actions?.length) link[trigger] = actions;
  }
  return link.click || link.hover ? link : undefined;
}
