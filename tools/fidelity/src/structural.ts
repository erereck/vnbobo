/**
 * Camada IMPORTAÇÃO da checagem de sanidade: XML original (lido de novo por `ooxml.ts`) × slide
 * importado. Acha objeto faltando/sobrando, caixa grosseiramente errada, efeito trocado (alvo,
 * classe, preset, comportamentos), efeito em outro momento e transição trocada. O que o
 * importador removeu COM aviso (`cleanup.removed`, efeito descartado com `data.cTn`…) não é
 * achado: nada é descartado em silêncio (DIRECAO #15), então só o silencioso aparece.
 */
import type { Behavior, Effect, ImportWarning, Slide, Transition } from '@vnbobo/format';
import { SANITY_CONFIG } from './config.ts';
import type { ExpectedSlide } from './expect.ts';
import type { XmlEffect, XmlSlide } from './ooxml.ts';
import { SANITY_CODES, type Finding, type SanityCode } from './types.ts';

export function finding(
  code: SanityCode,
  message: string,
  extra: Omit<Finding, 'code' | 'category' | 'layer' | 'severity' | 'message'> & {
    severity?: Finding['severity'];
  } = {},
): Finding {
  const info = SANITY_CODES[code];
  const { severity, ...rest } = extra;
  return {
    code,
    category: info.category,
    layer: info.layer,
    severity: severity ?? info.severity,
    message,
    ...rest,
  };
}

/** Token de assinatura de um comportamento importado (mesma forma de `ooxml.behaviorToken`). */
export function importedToken(b: Behavior): string {
  switch (b.type) {
    case 'set':
    case 'anim':
      return `${b.type}:${b.attr}`;
    case 'animEffect':
      return `animEffect:${b.transition}:${b.filter}`;
    case 'unsupported':
      return b.element.replace(/^[a-z0-9]+:/i, '');
    default:
      return b.type;
  }
}

/** Só os comportamentos que desenham (a forma da animação); mídia, cor e afins ficam de fora. */
const VISUAL_TOKEN = /^(set:|anim:|animEffect:|animMotion$|animScale$|animRot$)/;

function multiset(tokens: readonly string[]): string {
  return tokens
    .filter((t) => VISUAL_TOKEN.test(t))
    .sort()
    .join(' ');
}

const LEGACY_TYPES: Readonly<Record<string, Transition['type']>> = {
  'p:cut': 'cut',
  'p:fade': 'fade',
  'p:push': 'push',
  'p:wipe': 'wipe',
  'p:cover': 'cover',
  'p:pull': 'pull',
  'p:split': 'split',
  'p:zoom': 'zoom',
  'p:dissolve': 'dissolve',
  'p:circle': 'circle',
  'p14:flash': 'flash',
  'p159:morph': 'morph',
};

/** Direção padrão do esquema quando falta o atributo (ECMA-376). */
const DEFAULT_DIR: Readonly<Partial<Record<Transition['type'], string>>> = {
  push: 'l',
  wipe: 'l',
  cover: 'l',
  pull: 'l',
  split: 'out',
  zoom: 'out',
};

interface Ctx {
  slide: Slide;
  exp: ExpectedSlide;
  xml: XmlSlide;
  /** Avisos do relatório de importação deste slide. */
  warnings: readonly ImportWarning[];
}

const rectText = (r: { x: number; y: number; w: number; h: number }): string =>
  `(${r.x.toFixed(0)}, ${r.y.toFixed(0)}) ${r.w.toFixed(0)}×${r.h.toFixed(0)} pt`;

/** Objetos: faltando, sobrando, oculto trocado, caixa longe da do XML. */
function compareObjects(c: Ctx, out: Finding[]): void {
  const { slide, exp, xml, warnings } = c;
  const reported = new Set(warnings.map((w) => w.objectId).filter((x): x is string => !!x));
  const byShape = new Map<number, (typeof exp.objects)[number]>();
  for (const o of exp.objects) if (o.shapeId !== undefined) byShape.set(o.shapeId, o);
  const xmlBySpid = new Map(xml.shapes.map((s) => [s.spid, s] as const));
  const removedAncestor = (spid: number): boolean => {
    for (let cur = xmlBySpid.get(spid); cur; cur = cur.parent === null ? undefined : xmlBySpid.get(cur.parent)) {
      const id = `${slide.id}/${cur.spid}`;
      if (reported.has(id) && !exp.byId.has(id)) return true;
    }
    return false;
  };
  const g = SANITY_CONFIG.geometry;
  for (const s of xml.shapes) {
    const o = byShape.get(s.spid);
    if (!o) {
      if (removedAncestor(s.spid)) continue;
      out.push(
        finding('import.objectMissing', `forma ${s.element} spid ${s.spid} do original não virou objeto (sem aviso)`, {
          objectId: `${slide.id}/${s.spid}`,
          ...(s.world ? { box: s.world } : {}),
          data: { spid: s.spid, element: s.element, placeholder: s.placeholder },
        }),
      );
      continue;
    }
    // o importador copia o `hidden` do XML; só regra do perfil (`objectHidden`) muda: info
    if (s.hidden !== o.hidden)
      out.push(
        finding(
          'import.hidden',
          `objeto ${o.id}: ${o.hidden ? 'oculto no projeto e visível' : 'visível no projeto e oculto'} no original (regra do perfil?)`,
          { objectId: o.id, box: o.world, severity: 'info' },
        ),
      );
    if (!s.world || !Number.isFinite(s.world.x)) continue;
    const a = s.world;
    const b = o.world;
    const dc = Math.hypot(a.x + a.w / 2 - (b.x + b.w / 2), a.y + a.h / 2 - (b.y + b.h / 2));
    const dw = Math.abs(a.w - b.w);
    const dh = Math.abs(a.h - b.h);
    const sizeBad =
      (dw > g.sizePt && dw > g.sizeFrac * Math.max(a.w, b.w)) ||
      (dh > g.sizePt && dh > g.sizeFrac * Math.max(a.h, b.h));
    if (dc > g.centerPt || sizeBad)
      out.push(
        finding('import.geometry', `objeto ${o.id}: caixa ${rectText(b)} × original ${rectText(a)}`, {
          objectId: o.id,
          box: b,
          data: { centerPt: Math.round(dc * 10) / 10, dw: Math.round(dw), dh: Math.round(dh) },
        }),
      );
  }
  for (const o of exp.objects) {
    if (o.shapeId === undefined || xmlBySpid.has(o.shapeId)) continue;
    out.push(
      finding('import.objectExtra', `objeto ${o.id} (shapeId ${o.shapeId}) não existe no XML original`, {
        objectId: o.id,
        box: o.world,
      }),
    );
  }
}

interface ImportedEffect {
  effect: Effect;
  seq: 'main' | string;
  group: number;
  trigger: 'auto' | 'click';
}

function importedEffects(slide: Slide): ImportedEffect[] {
  const out: ImportedEffect[] = [];
  slide.timeline?.main.forEach((g, i) => {
    for (const effect of g.effects) out.push({ effect, seq: 'main', group: i, trigger: g.trigger });
  });
  for (const q of slide.timeline?.interactive ?? [])
    q.groups.forEach((g, i) => {
      for (const effect of g.effects) out.push({ effect, seq: q.trigger, group: i, trigger: 'click' });
    });
  return out;
}

/** Efeitos: faltando, sobrando, alvo trocado, efeito trocado, momento diferente. */
function compareEffects(c: Ctx, out: Finding[]): void {
  const { slide, xml, warnings, exp } = c;
  const imported = importedEffects(slide);
  const byId = new Map<number, ImportedEffect>();
  for (const ie of imported) if (ie.effect.id !== undefined) byId.set(ie.effect.id, ie);
  const droppedCtn = new Set(
    warnings
      .map((w) => (w.data && typeof w.data['cTn'] === 'string' ? Number(w.data['cTn']) : NaN))
      .filter((n) => Number.isFinite(n)),
  );
  const reported = new Set(warnings.map((w) => w.objectId).filter((x): x is string => !!x));
  const seen = new Set<number>();
  for (const xe of xml.effects) {
    seen.add(xe.id);
    const ie = byId.get(xe.id);
    const targetId = xe.target ? `${slide.id}/${xe.target.spid}` : undefined;
    if (!ie) {
      const removedTarget = targetId !== undefined && !exp.byId.has(targetId) && reported.has(targetId);
      if (removedTarget || droppedCtn.has(xe.id) || !xe.target) continue;
      out.push(
        finding('import.effectMissing', `efeito cTn ${xe.id} (${xe.cls} ${xe.presetId ?? '?'}) sumiu na importação`, {
          effectId: xe.id,
          ...(targetId ? { objectId: targetId } : {}),
        }),
      );
      continue;
    }
    const e = ie.effect;
    if (targetId !== undefined && e.target.object !== targetId)
      out.push(
        finding('import.effectTarget', `efeito cTn ${xe.id}: alvo ${e.target.object} × original ${targetId}`, {
          effectId: xe.id,
          objectId: e.target.object,
        }),
      );
    const kindDiffs: string[] = [];
    if (xe.cls !== '?' && xe.cls !== e.class) kindDiffs.push(`classe ${e.class} × ${xe.cls}`);
    if (xe.presetId !== undefined && xe.presetId !== e.presetId)
      kindDiffs.push(`preset ${e.presetId} × ${xe.presetId}`);
    if (xe.presetSubtype !== undefined && xe.presetSubtype !== e.presetSubtype)
      kindDiffs.push(`subtipo ${e.presetSubtype} × ${xe.presetSubtype}`);
    const mi = multiset(e.behaviors.map(importedToken));
    const mx = multiset(xe.behaviors);
    if (mi !== mx) kindDiffs.push(`comportamentos [${mi}] × [${mx}]`);
    if (kindDiffs.length)
      out.push(
        finding('import.effectKind', `efeito cTn ${xe.id} em ${e.target.object}: ${kindDiffs.join('; ')}`, {
          effectId: xe.id,
          objectId: e.target.object,
        }),
      );
    const timeDiffs: string[] = [];
    const xseq = xe.seq === 'main' ? 'main' : `${slide.id}/${xe.seq}`;
    if (xseq !== ie.seq) timeDiffs.push(`sequência ${ie.seq} × ${xseq}`);
    if (xe.group !== ie.group) timeDiffs.push(`grupo ${ie.group} × ${xe.group}`);
    if (xe.trigger !== ie.trigger) timeDiffs.push(`gatilho ${ie.trigger} × ${xe.trigger}`);
    if (Math.abs(xe.delay - e.delay) > 1) timeDiffs.push(`atraso ${e.delay} × ${xe.delay} ms`);
    if (timeDiffs.length)
      out.push(
        finding('import.effectTiming', `efeito cTn ${xe.id} em ${e.target.object}: ${timeDiffs.join('; ')}`, {
          effectId: xe.id,
          objectId: e.target.object,
        }),
      );
  }
  for (const ie of imported) {
    const id = ie.effect.id;
    if (id !== undefined && seen.has(id)) continue;
    out.push(
      finding(
        'import.effectExtra',
        `efeito ${id === undefined ? 'sem id' : `cTn ${id}`} em ${ie.effect.target.object} não existe no original`,
        { ...(id !== undefined ? { effectId: id } : {}), objectId: ie.effect.target.object },
      ),
    );
  }
}

/** Tipo de transição que o XML pede, pela leitura independente. */
export function xmlTransitionType(t: XmlSlide['transition']): { type: Transition['type'] | null; dir?: string } {
  if (!t || t.element === null) return { type: null };
  const type = LEGACY_TYPES[t.element] ?? 'other';
  const dir = t.dir ?? DEFAULT_DIR[type];
  return { type: type === 'cut' ? null : type, ...(dir !== undefined ? { dir } : {}) };
}

function compareTransition(c: Ctx, out: Finding[]): void {
  const want = xmlTransitionType(c.xml.transition);
  const got = c.slide.transition && c.slide.transition.type !== 'cut' ? c.slide.transition : undefined;
  const gotType = got?.type ?? null;
  const diffs: string[] = [];
  if (gotType !== want.type) diffs.push(`tipo ${gotType ?? 'corte'} × ${want.type ?? 'corte'}`);
  else if (got && want.type === 'other' && got.original !== c.xml.transition?.element)
    diffs.push(`exótica ${got.original ?? '?'} × ${c.xml.transition?.element ?? '?'}`);
  else if (
    got &&
    want.dir !== undefined &&
    DEFAULT_DIR[got.type] !== undefined &&
    (got.dir ?? DEFAULT_DIR[got.type]) !== want.dir
  )
    diffs.push(`direção ${got.dir ?? '(padrão)'} × ${want.dir}`);
  if (diffs.length) out.push(finding('import.transition', `transição: ${diffs.join('; ')}`));
}

/** Achados da camada de importação para um slide. */
export function compareWithXml(
  slide: Slide,
  exp: ExpectedSlide,
  xml: XmlSlide,
  warnings: readonly ImportWarning[],
): Finding[] {
  const out: Finding[] = [];
  const c: Ctx = { slide, exp, xml, warnings };
  compareObjects(c, out);
  compareEffects(c, out);
  compareTransition(c, out);
  return out;
}
