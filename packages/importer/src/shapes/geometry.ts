/**
 * Geometria do shape: `a:prstGeom` (nome + `avLst`) ou `a:custGeom` (avaliado por
 * `evaluateCustomGeometry` do `@vnbobo/geometry` — T01). `custGeom` sempre com `path w/h > 0`
 * (sem `w/h` no XML: o tamanho da caixa em EMU — armadilha 6 do CONTRACT).
 *
 * Fórmula que o `@vnbobo/geometry` não consegue avaliar → retângulo + `geometry.customEval` + o XML
 * original em `origin.raw['a:custGeom']` (nada se perde).
 *
 * Dono: agente IMPORTER-CORE.
 */
import type { CustomGeometry, Geometry } from '@vnbobo/format';
import {
  evaluateCustomGeometry,
  hasPreset,
  type OoxmlCustomGeometrySource,
  type OoxmlGuide,
  type OoxmlPathCommandSource,
  type OoxmlPathSource,
  type OoxmlPoint,
  type PathFillMode,
} from '@vnbobo/geometry';
import { NS, attr, child, children, elements, type XElement } from '../pkg/xml.ts';
import { keepRaw, type PaintEnv } from './paint.ts';

const PATH_FILLS = new Set<PathFillMode>(['norm', 'none', 'lighten', 'lightenLess', 'darken', 'darkenLess']);

function guidesOf(el: XElement | undefined): OoxmlGuide[] {
  return children(el, NS.a, 'gd').map((g) => ({ name: attr(g, 'name') ?? '', fmla: attr(g, 'fmla') ?? '' }));
}

const ptOf = (el: XElement | undefined): OoxmlPoint => ({ x: attr(el, 'x') ?? '0', y: attr(el, 'y') ?? '0' });

/** `a:custGeom` → fonte para `evaluateCustomGeometry` (fórmulas ainda em texto). */
export function customGeometrySource(cg: XElement): OoxmlCustomGeometrySource {
  const rect = child(cg, NS.a, 'rect');
  const src: OoxmlCustomGeometrySource = {
    avLst: guidesOf(child(cg, NS.a, 'avLst')),
    gdLst: guidesOf(child(cg, NS.a, 'gdLst')),
    paths: children(child(cg, NS.a, 'pathLst'), NS.a, 'path').map((p) => {
      const out: OoxmlPathSource = { commands: [] };
      const w = Number(attr(p, 'w'));
      const h = Number(attr(p, 'h'));
      if (Number.isFinite(w) && w > 0) out.w = w;
      if (Number.isFinite(h) && h > 0) out.h = h;
      const fill = attr(p, 'fill') as PathFillMode | undefined;
      if (fill && PATH_FILLS.has(fill)) out.fill = fill;
      if (attr(p, 'stroke') === '0' || attr(p, 'stroke') === 'false') out.stroke = false;
      if (attr(p, 'extrusionOk') === '0') out.extrusionOk = false;
      for (const c of elements(p)) {
        const pts = children(c, NS.a, 'pt').map(ptOf);
        let cmd: OoxmlPathCommandSource | undefined;
        switch (c.local) {
          case 'moveTo':
            cmd = { c: 'moveTo', pt: pts[0] ?? { x: '0', y: '0' } };
            break;
          case 'lnTo':
            cmd = { c: 'lnTo', pt: pts[0] ?? { x: '0', y: '0' } };
            break;
          case 'cubicBezTo':
            if (pts.length >= 3)
              cmd = { c: 'cubicBezTo', pts: [pts[0], pts[1], pts[2]] as [OoxmlPoint, OoxmlPoint, OoxmlPoint] };
            break;
          case 'quadBezTo':
            if (pts.length >= 2) cmd = { c: 'quadBezTo', pts: [pts[0], pts[1]] as [OoxmlPoint, OoxmlPoint] };
            break;
          case 'arcTo':
            cmd = {
              c: 'arcTo',
              wR: attr(c, 'wR') ?? '0',
              hR: attr(c, 'hR') ?? '0',
              stAng: attr(c, 'stAng') ?? '0',
              swAng: attr(c, 'swAng') ?? '0',
            };
            break;
          case 'close':
            cmd = { c: 'close' };
            break;
          default:
            break;
        }
        if (cmd) out.commands.push(cmd);
      }
      return out;
    }),
  };
  if (rect)
    src.rect = {
      l: attr(rect, 'l') ?? 'l',
      t: attr(rect, 't') ?? 't',
      r: attr(rect, 'r') ?? 'r',
      b: attr(rect, 'b') ?? 'b',
    };
  return src;
}

/** Garante `w/h > 0` em todos os caminhos (o validador exige). */
function ensurePathSizes(g: CustomGeometry, wEmu: number, hEmu: number): CustomGeometry {
  for (const p of g.custom.paths) {
    if (!(p.w > 0)) p.w = wEmu > 0 ? wEmu : 1;
    if (!(p.h > 0)) p.h = hEmu > 0 ? hEmu : 1;
  }
  return g;
}

/**
 * Geometria de um `spPr`. `wEmu/hEmu` = tamanho do shape no seu PRÓPRIO espaço (EMU), base
 * das guias. `undefined` em `spPr` = retângulo.
 */
export function geometryOf(spPr: XElement | undefined, wEmu: number, hEmu: number, env: PaintEnv): Geometry {
  const prst = child(spPr, NS.a, 'prstGeom');
  if (prst) {
    const preset = attr(prst, 'prst') || 'rect';
    const adjust: Record<string, number> = {};
    for (const gd of children(child(prst, NS.a, 'avLst'), NS.a, 'gd')) {
      const m = /^\s*val\s+(-?[\d.]+)\s*$/.exec(attr(gd, 'fmla') ?? '');
      const name = attr(gd, 'name');
      if (m && name) adjust[name] = Number(m[1]);
    }
    if (!hasPreset(preset))
      env.slide.warn('geometry.unknownPreset', `forma pronta "${preset}" sem definição`, env.where);
    const safe = /^[A-Za-z0-9]+$/.test(preset) ? preset : 'rect';
    return Object.keys(adjust).length ? { preset: safe, adjust } : { preset: safe };
  }
  const cg = child(spPr, NS.a, 'custGeom');
  if (!cg) return { preset: 'rect' };
  const src = customGeometrySource(cg);
  if (src.paths.length === 0) {
    env.slide.warn('geometry.customEval', 'forma livre sem caminhos; desenhada como retângulo', env.where);
    keepRaw(env, cg, 'custGeom');
    return { preset: 'rect' };
  }
  try {
    return ensurePathSizes(evaluateCustomGeometry(src, wEmu, hEmu), wEmu, hEmu);
  } catch (e) {
    env.slide.warn('geometry.customEval', `forma livre não avaliada (${(e as Error).message}); retângulo`, env.where);
    keepRaw(env, cg, 'custGeom');
    return { preset: 'rect' };
  }
}
