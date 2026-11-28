/**
 * Dados SINTÉTICOS dos testes da checagem de sanidade (nada dos jogos reais): construtores de
 * slides do formato, um slide OOXML equivalente e sondas (repouso/timeline) feitas à mão.
 */
import type { Behavior, Effect, GroupObject, ImageObject, SceneObject, ShapeObject, Slide } from '@vnbobo/format';
import type { ProbeObject, StaticProbe, TimelineProbe, Trace } from '../src/probe-types.ts';

export function shape(
  id: string,
  spid: number,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ShapeObject> = {},
): ShapeObject {
  return {
    id,
    name: `Forma ${spid}`,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#4472C4' },
    origin: { shapeId: spid, name: `Forma ${spid}`, element: 'sp' },
    ...extra,
  };
}

export function image(
  id: string,
  spid: number,
  x: number,
  y: number,
  w: number,
  h: number,
  extra: Partial<ImageObject> = {},
): ImageObject {
  return {
    id,
    name: `Foto ${spid}`,
    kind: 'image',
    x,
    y,
    w,
    h,
    image: { asset: 'a0a0a0a0a0a0a0a0' },
    origin: { shapeId: spid, name: `Foto ${spid}`, element: 'pic' },
    ...extra,
  };
}

export function group(
  id: string,
  spid: number,
  x: number,
  y: number,
  w: number,
  h: number,
  children: SceneObject[],
): GroupObject {
  return {
    id,
    name: `Grupo ${spid}`,
    kind: 'group',
    x,
    y,
    w,
    h,
    children,
    origin: { shapeId: spid, name: `Grupo ${spid}`, element: 'grpSp' },
  };
}

export const fadeIn = (target: string, id: number, delay = 250, dur = 500): Effect => ({
  id,
  target: { object: target },
  class: 'entr',
  presetId: 10,
  presetSubtype: 0,
  start: 'with',
  delay,
  behaviors: [
    { type: 'set', attr: 'style.visibility', delay: 0, dur: 1, fill: 'hold', to: 'visible' },
    { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur },
  ],
});

export const flyIn = (target: string, id: number, dur = 500): Effect => ({
  id,
  target: { object: target },
  class: 'entr',
  presetId: 2,
  presetSubtype: 8,
  start: 'with',
  delay: 0,
  behaviors: [
    { type: 'set', attr: 'style.visibility', delay: 0, dur: 1, fill: 'hold', to: 'visible' },
    {
      type: 'anim',
      attr: 'ppt_x',
      calc: 'lin',
      valueType: 'num',
      delay: 0,
      dur,
      fill: 'hold',
      keyframes: [
        { t: 0, value: '0-#ppt_w/2' },
        { t: 1, value: '#ppt_x' },
      ],
    } as Behavior,
  ],
});

export const motion = (target: string, id: number, path: string, delay = 0, dur = 1000): Effect => ({
  id,
  target: { object: target },
  class: 'path',
  presetId: 0,
  presetSubtype: 0,
  start: 'with',
  delay,
  behaviors: [
    { type: 'animMotion', delay: 0, dur, fill: 'hold', origin: 'layout', path, pathEditMode: 'relative' } as Behavior,
  ],
});

/**
 * Slide do formato equivalente a `SLIDE_XML`: forma 2 (100, 50, 200×100 pt) com entrada
 * "esmaecer" (cTn 5, 250 ms), grupo 3 (0, 0, 200×200 pt, filhos ×2) com a foto 4 oculta em
 * (100, 0, 100×100 pt) no mundo, transição empurrar para cima.
 */
export function baseSlide(): Slide {
  return {
    id: 'c.s256',
    origin: { file: 'sintetico.pptx', index: 1, sldId: 256 },
    hidden: false,
    background: { type: 'solid', color: '#FFFFFF' },
    objects: [
      shape('c.s256/2', 2, 100, 50, 200, 100),
      group('c.s256/3', 3, 0, 0, 200, 200, [image('c.s256/4', 4, 100, 0, 100, 100, { hidden: true })]),
    ],
    timeline: { main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5)] }] },
    transition: { type: 'push', ms: 500, dir: 'u' },
    advance: { onClick: false },
  };
}

const NS =
  'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

/** OOXML sintético do mesmo slide (EMU: 12 700 por pt). */
export const SLIDE_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld ${NS}><p:cSld><p:spTree>
<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Forma 2"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="1270000" y="635000"/><a:ext cx="2540000" cy="1270000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>
<p:grpSp><p:nvGrpSpPr><p:cNvPr id="3" name="Grupo 3"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="2540000" cy="2540000"/><a:chOff x="0" y="0"/><a:chExt cx="1270000" cy="1270000"/></a:xfrm></p:grpSpPr>
<p:pic><p:nvPicPr><p:cNvPr id="4" name="Foto 4" hidden="1"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill/><p:spPr><a:xfrm><a:off x="635000" y="0"/><a:ext cx="635000" cy="635000"/></a:xfrm></p:spPr></p:pic>
</p:grpSp>
</p:spTree></p:cSld>
<p:transition spd="med"><p:push dir="u"/></p:transition>
<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>
<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>
<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>
<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>
<p:par><p:cTn id="5" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" nodeType="withEffect"><p:stCondLst><p:cond delay="250"/></p:stCondLst><p:childTnLst>
<p:set><p:cBhvr><p:cTn id="6" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="2"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>
<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="7" dur="500"/><p:tgtEl><p:spTgt spid="2"/></p:tgtEl></p:cBhvr></p:animEffect>
</p:childTnLst></p:cTn></p:par>
</p:childTnLst></p:cTn></p:par>
</p:childTnLst></p:cTn></p:par>
</p:childTnLst></p:cTn></p:seq>
</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>
</p:sld>`;

// ---------------------------------------------------------------------------
// Sondas sintéticas
// ---------------------------------------------------------------------------

export function probeObject(
  id: string,
  rect: [number, number, number, number],
  extra: Partial<ProbeObject> = {},
): ProbeObject {
  return { id, drawn: true, op: 1, rect, base: rect, ...extra };
}

export function staticProbe(objects: ProbeObject[], extra: Partial<StaticProbe> = {}): StaticProbe {
  return { ok: true, scale: 1, objects, extraDom: [], fontsFailed: [], errorsCount: 0, ...extra };
}

/**
 * Timeline sintética de UM grupo (`main:0`, início 0, janela `window` ms) com amostras a cada
 * `step` ms; `at(t)` dá o estado do alvo em cada instante.
 */
export function timelineProbe(
  window: number,
  step: number,
  traces: Record<
    string,
    (t: number) => {
      v: number;
      op?: number;
      cx: number;
      cy: number;
      w?: number;
      h?: number;
      rot?: number;
      clip?: string;
    }
  >,
): TimelineProbe {
  const times: number[] = [-1];
  for (let t = 0; t <= window + 300; t += step) times.push(t);
  const clips = [''];
  const out: Record<string, Trace> = {};
  for (const [id, at] of Object.entries(traces)) {
    const tr: Trace = { v: [], op: [], cx: [], cy: [], w: [], h: [], rot: [], sx: [], sy: [], clip: [] };
    for (const t of times) {
      const s = at(t);
      tr.v.push(s.v);
      tr.op.push(s.op ?? (s.v ? 1 : 0));
      tr.cx.push(s.cx);
      tr.cy.push(s.cy);
      tr.w.push(s.w ?? 100);
      tr.h.push(s.h ?? 100);
      tr.rot.push(s.rot ?? 0);
      tr.sx.push(1);
      tr.sy.push(1);
      let ci = clips.indexOf(s.clip ?? '');
      if (ci < 0) {
        ci = clips.length;
        clips.push(s.clip ?? '');
      }
      tr.clip.push(ci);
    }
    out[id] = tr;
  }
  return {
    ok: true,
    groups: [{ key: 'main:0', start: 0, end: window, window, trigger: 'auto' }],
    times,
    traces: out,
    clips,
    warnings: [],
  };
}
