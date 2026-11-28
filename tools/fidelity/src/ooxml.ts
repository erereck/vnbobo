/**
 * Leitura INDEPENDENTE do XML original dos slides (o despejo privado `local/extract/<chave>/raw/`,
 * um arquivo por parte do pacote: `ppt/slides/slide6.xml` → `ppt__slides__slide6.xml`) para
 * conferir o que o importador gravou: formas (com a caixa no slide pela convenção de grupos do
 * FORMATO §2.2), efeitos da timeline (classe, preset, alvo, grupo, atraso, comportamentos) e a
 * transição. Só LÊ arquivos já extraídos (nunca o `.pptm`); só o analisador XML é compartilhado
 * com o importador (`parseXml` e consultas), a leitura das regras é escrita de novo aqui.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EMU_PER_PT, worldBounds, type Placement, type Rect } from '@vnbobo/format';
import { NS, attr, child, children, elementsResolved, is, parseXml, type XElement } from '@vnbobo/importer';

/** Forma do `p:spTree` (recursivo nos grupos). */
export interface XmlShape {
  spid: number;
  name: string;
  element: 'sp' | 'pic' | 'grpSp' | 'cxnSp' | 'graphicFrame' | 'contentPart';
  hidden: boolean;
  /** `p:ph` (posição pode vir do layout, ausente do despejo). */
  placeholder: boolean;
  /** Caixa no slide (pt), sem animação; ausente = sem `xfrm` próprio (herdado do layout). */
  world?: Rect;
  /** Cadeia de colocações (pt, referencial do pai) — a mesma convenção do formato. */
  chain?: Placement[];
  parent: number | null;
}

/** Alvo de um comportamento (`p:tgtEl`). */
export interface XmlTarget {
  spid: number;
  paragraphs?: [number, number];
  chars?: [number, number];
  background?: boolean;
}

/** Efeito (`p:par` com `presetClass`/`nodeType` de efeito). */
export interface XmlEffect {
  /** `cTn id` (o importador grava em `Effect.id`). */
  id: number;
  cls: string;
  presetId?: number;
  presetSubtype?: number;
  nodeType?: string;
  /** `main` ou o `spid` do gatilho da sequência interativa. */
  seq: 'main' | number;
  /** Índice do grupo na sequência. */
  group: number;
  trigger: 'auto' | 'click';
  /** Atraso ABSOLUTO no grupo (ms), somando os `p:par` aninhados. */
  delay: number;
  target?: XmlTarget;
  /** Assinatura dos comportamentos visuais (`set:style.visibility`, `anim:ppt_x`, `animEffect:fade`…). */
  behaviors: string[];
}

export interface XmlTransition {
  /** Nome canônico do elemento (`p:fade`, `p14:vortex`, `p159:morph`…); `null` = sem tipo (corte). */
  element: string | null;
  dir?: string;
  thruBlk?: boolean;
}

export interface XmlSlide {
  sldId: number;
  /** Posição 1-based no arquivo (contando ocultos) — `origin.index` e o nome do render. */
  index: number;
  file: string;
  hidden: boolean;
  shapes: XmlShape[];
  effects: XmlEffect[];
  /** `undefined` = sem `p:transition`. */
  transition?: XmlTransition;
}

/** Nome do arquivo no despejo para uma parte do pacote (`ppt/slides/slide1.xml`). */
export function dumpName(partPath: string): string {
  return partPath.replace(/^\/+/, '').split('/').join('__');
}

/** Os despejos `local/extract/<chave>/raw/` de um original: `sldId` → caminho da parte. */
export interface XmlDump {
  dir: string;
  /** `sldId` → { índice 1-based, arquivo do despejo }. */
  slides: Map<number, { index: number; file: string }>;
}

export function openXmlDump(dir: string): XmlDump | null {
  const pres = join(dir, dumpName('ppt/presentation.xml'));
  const rels = join(dir, dumpName('ppt/_rels/presentation.xml.rels'));
  if (!existsSync(pres) || !existsSync(rels)) return null;
  const relMap = new Map<string, string>();
  for (const r of children(parseXml(readFileSync(rels)), NS.pkgRels, 'Relationship')) {
    const id = attr(r, 'Id');
    const target = attr(r, 'Target');
    if (id && target) relMap.set(id, target);
  }
  const slides = new Map<number, { index: number; file: string }>();
  const root = parseXml(readFileSync(pres));
  const list = child(root, NS.p, 'sldIdLst');
  children(list, NS.p, 'sldId').forEach((s, i) => {
    const id = Number(attr(s, 'id'));
    const target = relMap.get(attr(s, 'id', NS.r) ?? '');
    if (!Number.isFinite(id) || !target) return;
    const part = target.startsWith('/') ? target.slice(1) : `ppt/${target}`;
    slides.set(id, { index: i + 1, file: join(dir, dumpName(part)) });
  });
  return { dir, slides };
}

/** Lista os despejos existentes (diagnóstico). */
export function listDumps(root: string): string[] {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(root, e.name, 'raw')))
    .map((e) => e.name);
}

// ---------------------------------------------------------------------------
// Formas
// ---------------------------------------------------------------------------

const SHAPE_ELEMENTS: Readonly<Record<string, XmlShape['element']>> = {
  sp: 'sp',
  pic: 'pic',
  grpSp: 'grpSp',
  cxnSp: 'cxnSp',
  graphicFrame: 'graphicFrame',
  contentPart: 'contentPart',
};

const NV: Readonly<Record<XmlShape['element'], string>> = {
  sp: 'nvSpPr',
  pic: 'nvPicPr',
  grpSp: 'nvGrpSpPr',
  cxnSp: 'nvCxnSpPr',
  graphicFrame: 'nvGraphicFramePr',
  contentPart: 'nvContentPartPr',
};

/** Mapeamento EMU do referencial dos FILHOS de um contêiner → pt no referencial local dele. */
interface ChildSpace {
  chOffX: number;
  chOffY: number;
  /** pt por EMU. */
  sx: number;
  sy: number;
}

const SLIDE_SPACE: ChildSpace = { chOffX: 0, chOffY: 0, sx: 1 / EMU_PER_PT, sy: 1 / EMU_PER_PT };

const num = (v: string | undefined, d = 0): number => {
  const n = Number(v);
  return v !== undefined && Number.isFinite(n) ? n : d;
};

function xfrmOf(el: XElement, element: XmlShape['element']): XElement | undefined {
  if (element === 'graphicFrame') return child(el, NS.p, 'xfrm');
  const pr = element === 'grpSp' ? child(el, NS.p, 'grpSpPr') : child(el, NS.p, 'spPr');
  return child(pr, NS.a, 'xfrm');
}

function readShapes(
  container: XElement,
  space: ChildSpace,
  chain: Placement[],
  parent: number | null,
  out: XmlShape[],
): void {
  for (const el of elementsResolved(container)) {
    const element = el.uri === NS.p || el.uri === NS.p14 ? SHAPE_ELEMENTS[el.local] : undefined;
    if (!element) continue;
    const nv = child(el, el.uri, NV[element]) ?? child(el, NS.p, NV[element]);
    const cNvPr = child(nv, NS.p, 'cNvPr');
    const spid = num(attr(cNvPr, 'id'), NaN);
    if (!Number.isFinite(spid)) continue;
    const nvPr = child(nv, NS.p, 'nvPr');
    const shape: XmlShape = {
      spid,
      name: attr(cNvPr, 'name') ?? '',
      element,
      hidden: attr(cNvPr, 'hidden') === '1' || attr(cNvPr, 'hidden') === 'true',
      placeholder: !!child(nvPr, NS.p, 'ph'),
      parent,
    };
    const xfrm = xfrmOf(el, element);
    const off = child(xfrm, NS.a, 'off');
    const ext = child(xfrm, NS.a, 'ext');
    let myChain: Placement[] | null = null;
    let placement: Placement | null = null;
    if (off && ext) {
      const w = num(attr(ext, 'cx')) * space.sx;
      const h = num(attr(ext, 'cy')) * space.sy;
      const rot = num(attr(xfrm, 'rot')) / 60_000;
      placement = {
        x: (num(attr(off, 'x')) - space.chOffX) * space.sx,
        y: (num(attr(off, 'y')) - space.chOffY) * space.sy,
        w,
        h,
        ...(rot ? { rot } : {}),
        ...(attr(xfrm, 'flipH') === '1' ? { flipH: true } : {}),
        ...(attr(xfrm, 'flipV') === '1' ? { flipV: true } : {}),
      };
      myChain = [...chain, placement];
      shape.chain = myChain;
      if (chain.length === 0 || chain.every((p) => Number.isFinite(p.x))) shape.world = worldBounds(myChain);
    }
    out.push(shape);
    if (element === 'grpSp') {
      // FORMATO §2.2: sx = ext.cx · sx_pai / chExt.cx (1 se chExt = 0); sem chOff/chExt: = off/ext
      const chOff = child(xfrm, NS.a, 'chOff') ?? off;
      const chExt = child(xfrm, NS.a, 'chExt') ?? ext;
      const cx = num(attr(ext, 'cx'));
      const cy = num(attr(ext, 'cy'));
      const ccx = num(attr(chExt, 'cx'));
      const ccy = num(attr(chExt, 'cy'));
      const sub: ChildSpace = {
        chOffX: num(attr(chOff, 'x')),
        chOffY: num(attr(chOff, 'y')),
        sx: ccx > 0 ? (cx * space.sx) / ccx : space.sx,
        sy: ccy > 0 ? (cy * space.sy) / ccy : space.sy,
      };
      // grupo sem xfrm: filhos ficam sem caixa (cadeia quebrada)
      readShapes(el, sub, myChain ?? [{ x: NaN, y: NaN, w: NaN, h: NaN }], spid, out);
    }
  }
}

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

const CLASS: Readonly<Record<string, string>> = {
  entr: 'entr',
  exit: 'exit',
  emph: 'emph',
  path: 'path',
  mediacall: 'media',
  verb: 'verb',
};

const EFFECT_NODE_TYPES = new Set(['clickEffect', 'withEffect', 'afterEffect']);

const BEHAVIORS = new Set([
  'set',
  'anim',
  'animEffect',
  'animMotion',
  'animScale',
  'animRot',
  'animClr',
  'cmd',
  'audio',
  'video',
]);

/** Atraso numérico de um nó (`stCondLst/cond@delay` sem evento); evento/indefinido = 0. */
function nodeDelay(ctn: XElement | undefined): number {
  let d = 0;
  for (const cond of children(child(ctn, NS.p, 'stCondLst'), NS.p, 'cond')) {
    const v = attr(cond, 'delay');
    if (v !== undefined && v !== 'indefinite' && Number.isFinite(Number(v))) d = Math.max(d, Number(v));
  }
  return d;
}

function readTarget(cBhvr: XElement | undefined): XmlTarget | undefined {
  const tgt = child(cBhvr, NS.p, 'tgtEl');
  const sp = child(tgt, NS.p, 'spTgt');
  if (!sp) return undefined;
  const spid = num(attr(sp, 'spid'), NaN);
  if (!Number.isFinite(spid)) return undefined;
  const t: XmlTarget = { spid };
  const txEl = child(sp, NS.p, 'txEl');
  const pRg = child(txEl, NS.p, 'pRg');
  const charRg = child(txEl, NS.p, 'charRg');
  if (pRg) t.paragraphs = [num(attr(pRg, 'st')), num(attr(pRg, 'end'))];
  if (charRg) t.chars = [num(attr(charRg, 'st')), num(attr(charRg, 'end'))];
  if (child(sp, NS.p, 'bg')) t.background = true;
  return t;
}

/** Token de assinatura de um comportamento (só a FORMA da animação, não os valores). */
function behaviorToken(b: XElement): string {
  const cBhvr = child(b, NS.p, 'cBhvr');
  const attrName = children(child(cBhvr, NS.p, 'attrNameLst'), NS.p, 'attrName')
    .map((a) => a.children.map((c) => (c.kind === 'text' ? c.text : '')).join(''))
    .join('+');
  switch (b.local) {
    case 'set':
    case 'anim':
    case 'animClr':
      return `${b.local}:${attrName}`;
    case 'animEffect':
      return `animEffect:${attr(b, 'transition') ?? 'in'}:${attr(b, 'filter') ?? ''}`;
    default:
      return b.local;
  }
}

function readEffect(
  cc: XElement,
  delay: number,
  ctx: { seq: 'main' | number; group: number; trigger: 'auto' | 'click' },
): XmlEffect {
  const behaviors: string[] = [];
  let target: XmlTarget | undefined;
  for (const b of elementsResolved(child(cc, NS.p, 'childTnLst') ?? cc)) {
    if (b.uri !== NS.p || !BEHAVIORS.has(b.local)) continue;
    // `p:audio`/`p:video` têm o alvo em `p:cMediaNode`; os outros, em `p:cBhvr`
    target ??= readTarget(child(b, NS.p, 'cBhvr') ?? child(b, NS.p, 'cMediaNode'));
    behaviors.push(behaviorToken(b));
  }
  const presetId = attr(cc, 'presetID');
  const presetSubtype = attr(cc, 'presetSubtype');
  const nodeType = attr(cc, 'nodeType');
  return {
    id: num(attr(cc, 'id'), -1),
    cls: CLASS[attr(cc, 'presetClass') ?? ''] ?? '?',
    ...(presetId !== undefined ? { presetId: Number(presetId) } : {}),
    ...(presetSubtype !== undefined ? { presetSubtype: Number(presetSubtype) } : {}),
    ...(nodeType !== undefined ? { nodeType } : {}),
    seq: ctx.seq,
    group: ctx.group,
    trigger: ctx.trigger,
    delay,
    ...(target ? { target } : {}),
    behaviors,
  };
}

function collectEffects(
  ctn: XElement,
  t0: number,
  ctx: { seq: 'main' | number; group: number; trigger: 'auto' | 'click' },
  out: XmlEffect[],
): void {
  for (const node of elementsResolved(child(ctn, NS.p, 'childTnLst') ?? ctn)) {
    if (!(is(node, NS.p, 'par') || is(node, NS.p, 'seq'))) continue;
    const cc = child(node, NS.p, 'cTn');
    if (!cc) continue;
    const delay = t0 + nodeDelay(cc);
    if (attr(cc, 'presetClass') !== undefined || EFFECT_NODE_TYPES.has(attr(cc, 'nodeType') ?? ''))
      out.push(readEffect(cc, delay, ctx));
    else collectEffects(cc, delay, ctx, out);
  }
}

function readSequence(seqCtn: XElement, seq: 'main' | number, out: XmlEffect[]): void {
  const pars = elementsResolved(child(seqCtn, NS.p, 'childTnLst') ?? seqCtn).filter(
    (p) => is(p, NS.p, 'par') || is(p, NS.p, 'seq'),
  );
  pars.forEach((par, group) => {
    const gctn = child(par, NS.p, 'cTn');
    if (!gctn) return;
    let trigger: 'auto' | 'click' = 'click';
    let groupDelay = 0;
    for (const cond of children(child(gctn, NS.p, 'stCondLst'), NS.p, 'cond')) {
      const evt = attr(cond, 'evt');
      const d = attr(cond, 'delay');
      const dn = d !== undefined && d !== 'indefinite' ? Number(d) : NaN;
      if (seq === 'main' && evt === 'onBegin') {
        trigger = 'auto';
        groupDelay = Number.isFinite(dn) ? dn : 0;
      } else if (!evt && Number.isFinite(dn)) {
        if (seq === 'main') trigger = 'auto';
        groupDelay = dn;
      }
    }
    collectEffects(gctn, groupDelay, { seq, group, trigger }, out);
  });
}

function readTiming(sld: XElement): XmlEffect[] {
  const out: XmlEffect[] = [];
  const timing = elementsResolved(sld).find((e) => is(e, NS.p, 'timing'));
  const root = child(child(child(timing, NS.p, 'tnLst'), NS.p, 'par'), NS.p, 'cTn');
  for (const seq of elementsResolved(child(root, NS.p, 'childTnLst') ?? root ?? sld)) {
    if (!is(seq, NS.p, 'seq')) continue;
    const sctn = child(seq, NS.p, 'cTn');
    if (!sctn) continue;
    const nodeType = attr(sctn, 'nodeType');
    if (nodeType === 'mainSeq') readSequence(sctn, 'main', out);
    else if (nodeType === 'interactiveSeq') {
      let spid = NaN;
      for (const cond of children(child(sctn, NS.p, 'stCondLst'), NS.p, 'cond')) {
        const sp = child(child(cond, NS.p, 'tgtEl'), NS.p, 'spTgt');
        if (attr(cond, 'evt') === 'onClick' && sp) spid = num(attr(sp, 'spid'), NaN);
      }
      if (Number.isFinite(spid)) readSequence(sctn, spid, out);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Transição
// ---------------------------------------------------------------------------

function qname(el: XElement): string {
  const prefix =
    el.uri === NS.p ? 'p' : el.uri === NS.p14 ? 'p14' : el.uri === NS.p15 ? 'p15' : el.uri === NS.p159 ? 'p159' : '';
  return prefix ? `${prefix}:${el.local}` : el.name;
}

function readTransition(sld: XElement): XmlTransition | undefined {
  const tr = elementsResolved(sld).find((e) => is(e, NS.p, 'transition'));
  if (!tr) return undefined;
  const typeEl = elementsResolved(tr).find((e) => !is(e, NS.p, 'sndAc') && !is(e, NS.p, 'extLst'));
  if (!typeEl) return { element: null };
  const dir = attr(typeEl, 'dir');
  const thru = attr(typeEl, 'thruBlk');
  return {
    element: qname(typeEl),
    ...(dir !== undefined ? { dir } : {}),
    ...(thru === '1' || thru === 'true' ? { thruBlk: true } : {}),
  };
}

// ---------------------------------------------------------------------------
// Slide
// ---------------------------------------------------------------------------

export function parseSlideXml(
  xml: string | Uint8Array,
  meta: { sldId: number; index: number; file: string },
): XmlSlide {
  const sld = parseXml(xml);
  const tree = child(child(sld, NS.p, 'cSld'), NS.p, 'spTree');
  const shapes: XmlShape[] = [];
  if (tree) readShapes(tree, SLIDE_SPACE, [], null, shapes);
  // controles ActiveX (`p:controls`, fora do spTree): contam como formas (o importador converte)
  const controls = elementsResolved(child(sld, NS.p, 'cSld') ?? sld).find((e) => is(e, NS.p, 'controls'));
  for (const entry of controls ? controls.children : []) {
    if (entry.kind !== 'element') continue;
    // o `spid` fica no `p:control` do `mc:Choice` (VML, não entendido) e a imagem de reserva no
    // do `mc:Fallback`: junta os dois ramos
    const variants =
      entry.uri === NS.mc && entry.local === 'AlternateContent'
        ? [...children(entry, NS.mc, 'Choice'), ...children(entry, NS.mc, 'Fallback')].flatMap((b) =>
            children(b, NS.p, 'control'),
          )
        : is(entry, NS.p, 'control')
          ? [entry]
          : [];
    const c = variants.find((v) => attr(v, 'spid') !== undefined);
    if (!c) continue;
    const spid = num(attr(c, 'spid'), NaN);
    if (!Number.isFinite(spid) || shapes.some((s) => s.spid === spid)) continue;
    const shape: XmlShape = {
      spid,
      name: attr(c, 'name') ?? '',
      element: 'pic',
      hidden: false,
      placeholder: false,
      parent: null,
    };
    // caixa do controle = a da imagem de reserva (`p:pic` do `mc:Fallback`)
    const pic = variants.map((v) => child(v, NS.p, 'pic')).find((p) => p !== undefined);
    const xfrm = child(child(pic, NS.p, 'spPr'), NS.a, 'xfrm');
    const off = child(xfrm, NS.a, 'off');
    const ext = child(xfrm, NS.a, 'ext');
    if (off && ext) {
      const p: Placement = {
        x: num(attr(off, 'x')) / EMU_PER_PT,
        y: num(attr(off, 'y')) / EMU_PER_PT,
        w: num(attr(ext, 'cx')) / EMU_PER_PT,
        h: num(attr(ext, 'cy')) / EMU_PER_PT,
      };
      shape.chain = [p];
      shape.world = worldBounds([p]);
    }
    shapes.push(shape);
  }
  const show = attr(sld, 'show');
  const transition = readTransition(sld);
  return {
    ...meta,
    hidden: show === '0' || show === 'false',
    shapes,
    effects: readTiming(sld),
    ...(transition ? { transition } : {}),
  };
}

/** Lê o slide `sldId` do despejo (ou `null` se ausente). */
export function readXmlSlide(dump: XmlDump, sldId: number): XmlSlide | null {
  const meta = dump.slides.get(sldId);
  if (!meta || !existsSync(meta.file)) return null;
  return parseSlideXml(readFileSync(meta.file), { sldId, index: meta.index, file: meta.file });
}
