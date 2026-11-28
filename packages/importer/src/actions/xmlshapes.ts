/**
 * Leitura da árvore de shapes do XML ORIGINAL do slide, para as regras de lógica (T05):
 * nomes, grupos ancestrais, texto plano, hyperlinks e gatilhos de sequência interativa.
 *
 * As regras são reavaliadas sobre o XML (e não sobre os campos `origin` dos objetos
 * convertidos), então `applyShapeRules` não depende de detalhes do conversor de shapes.
 * Índices são guardados por `SlideContext` (WeakMap): estado de UM slide, nunca entre
 * slides.
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import type { ShapeInfo, SlideContext } from '../context.ts';
import {
  NS,
  attr,
  child,
  children,
  descendants,
  elements,
  elementsResolved,
  path,
  textContent,
  type XElement,
} from '../pkg/xml.ts';

const SHAPE_LOCALS = new Set(['sp', 'pic', 'grpSp', 'cxnSp', 'graphicFrame', 'contentPart']);

/** Shape do XML com o seu contexto na árvore. */
export interface XmlShape {
  info: ShapeInfo;
  el: XElement;
  /** Grupos ancestrais, do topo para o mais próximo. */
  ancestors: ShapeInfo[];
  /** Está no nível de cima do slide (não dentro de grupo)? */
  topLevel: boolean;
  hlinkClick?: XElement;
  hlinkHover?: XElement;
}

/** `p:cNvPr` de um shape (`nvSpPr`, `nvPicPr`, `nvGrpSpPr`…). */
export function cNvPrOf(el: XElement): XElement | undefined {
  for (const c of elements(el)) if (c.uri === NS.p && c.local.startsWith('nv')) return child(c, NS.p, 'cNvPr');
  return undefined;
}

/** Texto plano de um `p:txBody` (parágrafos separados por `\n`; `a:br` = `\n`). */
export function txBodyText(txBody: XElement | undefined): string {
  if (!txBody) return '';
  const paras: string[] = [];
  for (const p of children(txBody, NS.a, 'p')) {
    let s = '';
    for (const r of elements(p)) {
      if (r.uri !== NS.a) continue;
      if (r.local === 'r' || r.local === 'fld') s += textContent(child(r, NS.a, 't'));
      else if (r.local === 'br') s += '\n';
    }
    paras.push(s);
  }
  return paras.join('\n');
}

function elementKind(local: string): ShapeInfo['element'] {
  return local === 'pic' ||
    local === 'grpSp' ||
    local === 'cxnSp' ||
    local === 'graphicFrame' ||
    local === 'contentPart'
    ? local
    : 'sp';
}

const indexCache = new WeakMap<SlideContext, XmlShape[]>();

/** Todos os shapes do slide, em ordem de documento (pai antes dos filhos). */
export function slideShapes(sctx: SlideContext): XmlShape[] {
  const hit = indexCache.get(sctx);
  if (hit) return hit;
  const out: XmlShape[] = [];
  const walk = (container: XElement | undefined, ancestors: ShapeInfo[]): void => {
    if (!container) return;
    for (const el of elementsResolved(container)) {
      if (el.uri !== NS.p || !SHAPE_LOCALS.has(el.local)) continue;
      const nv = cNvPrOf(el);
      const shapeId = Number(attr(nv, 'id') ?? NaN);
      const info: ShapeInfo = {
        shapeId,
        name: attr(nv, 'name') ?? '',
        objectId: Number.isFinite(shapeId) ? sctx.objectId(shapeId) : `${sctx.slideId}/0`,
        element: elementKind(el.local),
        text: txBodyText(child(el, NS.p, 'txBody')),
      };
      const hlinkClick = child(nv, NS.a, 'hlinkClick');
      const hlinkHover = child(nv, NS.a, 'hlinkHover');
      out.push({
        info,
        el,
        ancestors,
        topLevel: ancestors.length === 0,
        ...(hlinkClick ? { hlinkClick } : {}),
        ...(hlinkHover ? { hlinkHover } : {}),
      });
      if (el.local === 'grpSp') walk(el, [...ancestors, info]);
    }
  };
  walk(path(sctx.xml, [NS.p, 'cSld'], [NS.p, 'spTree']), []);
  indexCache.set(sctx, out);
  return out;
}

/** Shape do XML pelo `cNvPr id`. */
export function xmlShapeById(sctx: SlideContext, shapeId: number): XmlShape | undefined {
  return slideShapes(sctx).find((s) => s.info.shapeId === shapeId);
}

/**
 * Primeiro shape com o nome (como `Slide.Shapes(nome)` do VBA: só o nível de cima quando
 * `topLevelOnly`; senão procura também dentro de grupos, em ordem de documento).
 */
export function xmlShapeByName(sctx: SlideContext, name: string, topLevelOnly = false): XmlShape | undefined {
  const all = slideShapes(sctx);
  return (
    all.find((s) => s.info.name === name && s.topLevel) ??
    (topLevelOnly ? undefined : all.find((s) => s.info.name === name))
  );
}

const triggerCache = new WeakMap<SlideContext, Set<number>>();

/** `spid`s que são gatilho de sequência interativa (`interactiveSeq` com `evt=onClick`). */
export function interactiveTriggerSpids(sctx: SlideContext): Set<number> {
  const hit = triggerCache.get(sctx);
  if (hit) return hit;
  const out = new Set<number>();
  const timing = child(sctx.xml, NS.p, 'timing');
  for (const cTn of descendants(timing, NS.p, 'cTn')) {
    if (attr(cTn, 'nodeType') !== 'interactiveSeq') continue;
    for (const cond of children(child(cTn, NS.p, 'stCondLst'), NS.p, 'cond')) {
      const spTgt = path(cond, [NS.p, 'tgtEl'], [NS.p, 'spTgt']);
      const spid = Number(attr(spTgt, 'spid'));
      if (Number.isFinite(spid)) out.add(spid);
    }
  }
  triggerCache.set(sctx, out);
  return out;
}

/** Nome da macro de um `a:hlinkClick`/`a:hlinkHover` (`ppaction://macro?name=Mod.Proc`), ou null. */
export function macroNameOf(hlink: XElement | undefined): string | null {
  const action = attr(hlink, 'action') ?? '';
  const m = /^ppaction:\/\/macro\?name=(.*)$/i.exec(action);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1] as string);
  } catch {
    return m[1] as string;
  }
}
