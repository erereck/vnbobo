/**
 * IMPORTER-TIMING (T04): `p:timing` → `Timeline`, `p:transition` → `Transition` + `Advance`.
 * XML SINTÉTICO (escrito à mão a partir das ESTRUTURAS medidas nos originais — nenhum conteúdo
 * dos jogos). Integração com os originais: `timing-real.test.ts`.
 * Dono: T04.
 */
import {
  TRANSITION_SPEED_MS,
  evalExpr,
  transitionDurationMs,
  validateSlide,
  type AnimBehavior,
  type Behavior,
  type ObjectId,
  type Slide,
  type Timeline,
  type Transition,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import type { SlideContext } from '../src/context.ts';
import { convertTiming, convertTransition, type TimingResult, type TransitionResult } from '../src/timing/timing.ts';
import { pruneTimeline } from '../src/timing/prune.ts';
import { resolveTransitionSound } from '../src/timing/transition.ts';
import { animAttrValue, normalizeMotionPath, parseRepeat, parseTimeFilter } from '../src/timing/values.ts';
import { fakeImportContext, fakeSlideContext, slideXml, type FakeSlideOptions } from './support/context.ts';

// ---------------------------------------------------------------------------
// Construtores de XML de timing (estrutura idêntica à que o PowerPoint grava)
// ---------------------------------------------------------------------------

let nextId = 100;
const id = (): number => nextId++;

const cond = (delay: number | string): string => `<p:stCondLst><p:cond delay="${delay}"/></p:stCondLst>`;
const tgt = (spid: number, inner = ''): string =>
  `<p:tgtEl><p:spTgt spid="${spid}"${inner ? `>${inner}</p:spTgt>` : '/>'}</p:tgtEl>`;
const ctn = (attrs: string, delay?: number): string =>
  delay === undefined ? `<p:cTn id="${id()}" ${attrs}/>` : `<p:cTn id="${id()}" ${attrs}>${cond(delay)}</p:cTn>`;
const attrName = (n: string): string => `<p:attrNameLst><p:attrName>${n}</p:attrName></p:attrNameLst>`;

const setVis = (spid: number, to = 'visible', delay = 0): string =>
  `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', delay)}${tgt(spid)}${attrName('style.visibility')}</p:cBhvr><p:to><p:strVal val="${to}"/></p:to></p:set>`;

type Tav = [tm: number, val: string, fmla?: string];
const flt = (v: number): string => `<p:fltVal val="${v}"/>`;
const str = (v: string): string => `<p:strVal val="${v}"/>`;
const anim = (spid: number, attr: string, ctnAttrs: string, tavs: Tav[], delay?: number, tgtInner = ''): string =>
  `<p:anim calcmode="lin" valueType="num"><p:cBhvr>${ctn(ctnAttrs, delay)}${tgt(spid, tgtInner)}${attrName(attr)}</p:cBhvr><p:tavLst>${tavs
    .map(([tm, val, fmla]) => `<p:tav tm="${tm}"${fmla ? ` fmla="${fmla}"` : ''}><p:val>${val}</p:val></p:tav>`)
    .join('')}</p:tavLst></p:anim>`;
const fade = (spid: number, dur: number, transition = 'in', ctnExtra = ''): string =>
  `<p:animEffect transition="${transition}" filter="fade"><p:cBhvr>${ctn(`dur="${dur}" ${ctnExtra}`)}${tgt(spid)}</p:cBhvr></p:animEffect>`;

interface EffectOpts {
  preset: number;
  cls: string;
  sub?: number;
  node?: string;
  delay?: number;
  attrs?: string;
  iterate?: string;
}
const effect = (o: EffectOpts, behaviors: string[]): string =>
  `<p:par><p:cTn id="${id()}" presetID="${o.preset}" presetClass="${o.cls}" presetSubtype="${o.sub ?? 0}" ${o.attrs ?? ''} fill="hold" nodeType="${o.node ?? 'withEffect'}">${cond(o.delay ?? 0)}${o.iterate ?? ''}<p:childTnLst>${behaviors.join('')}</p:childTnLst></p:cTn></p:par>`;
const subPar = (delay: number, effects: string[]): string =>
  `<p:par><p:cTn id="${id()}" fill="hold">${cond(delay)}<p:childTnLst>${effects.join('')}</p:childTnLst></p:cTn></p:par>`;
const autoGroup = (subPars: string[]): string =>
  `<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>${subPars.join('')}</p:childTnLst></p:cTn></p:par>`;
const clickGroup = (subPars: string[]): string =>
  `<p:par><p:cTn id="${id()}" fill="hold">${cond('indefinite')}<p:childTnLst>${subPars.join('')}</p:childTnLst></p:cTn></p:par>`;
const slideTgt = '<p:tgtEl><p:sldTgt/></p:tgtEl>';
const mainSeq = (groups: string[]): string =>
  `<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${groups.join('')}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0">${slideTgt}</p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0">${slideTgt}</p:cond></p:nextCondLst></p:seq>`;
const timing = (rootChildren: string, bld = ''): string =>
  `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${rootChildren}</p:childTnLst></p:cTn></p:par></p:tnLst>${bld ? `<p:bldLst>${bld}</p:bldLst>` : ''}</p:timing>`;

// ---------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------

interface Run {
  sctx: SlideContext;
  result: TimingResult;
  timeline: Timeline;
  oid: (spid: number) => ObjectId;
}

/** Converte o timing de um slide sintético; `spids` = shapes que "existem" no slide. */
async function runTiming(extra: string, spids: number[] = [4, 5, 6, 7]): Promise<Run> {
  const sctx = await fakeSlideContext({ xml: slideXml('', extra) });
  const map = new Map(spids.map((s) => [s, sctx.objectId(s)] as const));
  const result = convertTiming(sctx, map);
  return { sctx, result, timeline: result.timeline as Timeline, oid: (s) => sctx.objectId(s) };
}

async function runTransition(extra: string, opts: Omit<FakeSlideOptions, 'xml'> = {}) {
  const sctx = await fakeSlideContext({ xml: slideXml('', extra), ...opts });
  return { sctx, result: convertTransition(sctx) };
}

const codes = (sctx: SlideContext): string[] => sctx.file.ctx.warnings.list.map((w) => w.code);

/** O slide montado com o resultado passa no validador do formato (alvos = hotspots). */
function expectValidSlide(sctx: SlideContext, t?: TimingResult, tr?: TransitionResult): void {
  const ids = new Set<ObjectId>();
  const tl = t?.timeline;
  for (const e of [...(tl?.main ?? []), ...(tl?.interactive ?? []).flatMap((q) => q.groups)].flatMap(
    (g) => g.effects,
  )) {
    ids.add(e.target.object);
    for (const b of e.behaviors) if (b.target) ids.add(b.target.object);
  }
  for (const q of tl?.interactive ?? []) ids.add(q.trigger);
  for (const k of Object.keys(tl?.build ?? {})) ids.add(k);
  const slide: Slide = {
    id: sctx.slideId,
    hidden: false,
    background: { type: 'none' },
    objects: [...ids].map((oid) => ({ id: oid, name: oid, kind: 'hotspot' as const, x: 0, y: 0, w: 10, h: 10 })),
    ...(tl ? { timeline: tl } : {}),
    ...(tr?.transition ? { transition: tr.transition } : {}),
    advance: tr?.advance ?? { onClick: false },
  };
  const r = validateSlide(slide);
  expect(r.ok ? [] : r.errors).toEqual([]);
}

/** Avaliação NORMATIVA de quadros-chave (FORMATO §7.2) para conferir os dados importados. */
function keyframeAt(b: AnimBehavior, u: number, vars: Record<string, number>): number {
  const kfs = b.keyframes ?? [];
  const ev = (src: string, dollar: number): number =>
    evalExpr(src, { get: (n) => (n === '$' ? dollar : vars[n]) }) as number;
  const val = (v: unknown): number => (typeof v === 'number' ? v : ev(String(v), u));
  let i = 0;
  while (i < kfs.length - 2 && (kfs[i + 1]?.t ?? 1) <= u) i++;
  const a = kfs[i]!;
  const b2 = kfs[i + 1]!;
  const s = Math.min(1, Math.max(0, (u - a.t) / (b2.t - a.t)));
  const v = val(a.value) + (val(b2.value) - val(a.value)) * s;
  return a.fmla ? ev(a.fmla, v) : v;
}

const anims = (bs: Behavior[]): AnimBehavior[] => bs.filter((b): b is AnimBehavior => b.type === 'anim');

// ---------------------------------------------------------------------------
// Valores (puros)
// ---------------------------------------------------------------------------

describe('valores OOXML', () => {
  it('repeatCount em milésimos', () => {
    expect(parseRepeat('2000')).toBe(2);
    expect(parseRepeat('indefinite')).toBe('indefinite');
    expect(parseRepeat(undefined)).toBeUndefined();
  });

  it('tmFilter: espaços livres, ponto inicial, pares 0..1 crescentes de 0 a 1', () => {
    expect(parseTimeFilter('0, 0; .2, .5; .8, .5; 1, 0')).toEqual({
      filter: [
        [0, 0],
        [0.2, 0.5],
        [0.8, 0.5],
        [1, 0],
      ],
    });
    expect(parseTimeFilter('0, 0; 0.125,0.2665;  0.5,0.5;  1,1;')).toEqual({
      filter: [
        [0, 0],
        [0.125, 0.2665],
        [0.5, 0.5],
        [1, 1],
      ],
    });
    expect('error' in parseTimeFilter('0,0; 0.5,0.4; 0.5,0.6; 1,1')).toBe(true);
    expect('error' in parseTimeFilter('0.1,0; 1,1')).toBe(true);
    expect('error' in parseTimeFilter('0,0')).toBe(true);
    expect('error' in parseTimeFilter('0,0; 1,x')).toBe(true);
  });

  it('caminho: remove SÓ o E final isolado; expoentes ficam com o texto original', () => {
    expect(normalizeMotionPath('M 2.5E-6 7.5E-7 L 2.5E-6 0.02 E')).toEqual({
      path: 'M 2.5E-6 7.5E-7 L 2.5E-6 0.02',
    });
    expect(normalizeMotionPath('M 0 0 L -0.25 0 E')).toEqual({ path: 'M 0 0 L -0.25 0' });
    // sem E final (o caso de 60 dos 62 caminhos reais), com Z e curvas
    expect(normalizeMotionPath('M -1.5E-6 -2.5E-6 C .1 .2 .3 .4 .5 .6 L 0.25 -1e-3 Z ')).toEqual({
      path: 'M -1.5E-6 -2.5E-6 C .1 .2 .3 .4 .5 .6 L 0.25 -1e-3 Z',
    });
    // E "colado" no último número também é o terminador (não há dígitos depois dele)
    expect(normalizeMotionPath('M 0 0 L 0.5 0.25E')).toEqual({ path: 'M 0 0 L 0.5 0.25' });
    expect('error' in normalizeMotionPath('M 0 0 E M 1 1 L 2 2')).toBe(true);
    expect('error' in normalizeMotionPath('M 0 0 Q 1 1 2 2')).toBe(true);
    expect('error' in normalizeMotionPath('M 0 0 L 1')).toBe(true);
    expect('error' in normalizeMotionPath('circle')).toBe(true);
    expect('error' in normalizeMotionPath('E')).toBe(true);
  });

  it('valores de from/to/by: literal → número; o resto é expressão preservada', () => {
    expect(animAttrValue('0.5', 'num')).toBe(0.5);
    expect(animAttrValue('#ppt_x-#ppt_w/2', 'num')).toBe('#ppt_x-#ppt_w/2');
    expect(animAttrValue('1', 'str')).toBe('1');
  });
});

// ---------------------------------------------------------------------------
// Timeline
// ---------------------------------------------------------------------------

describe('convertTiming', () => {
  it('sem p:timing → sem timeline e sem mídia', async () => {
    const { result } = await runTiming('');
    expect(result).toEqual({ media: [] });
  });

  it('Zoom por letra (preset 23) → iterate letter fraction 0.1 + 3 comportamentos; bldP animBg', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect(
              {
                preset: 23,
                cls: 'entr',
                sub: 16,
                attrs: 'grpId="0"',
                iterate: '<p:iterate type="lt"><p:tmPct val="10000"/></p:iterate>',
              },
              [
                setVis(4),
                anim(4, 'ppt_w', 'dur="100" fill="hold"', [
                  [0, flt(0)],
                  [100000, str('#ppt_w')],
                ]),
                anim(4, 'ppt_h', 'dur="100" fill="hold"', [
                  [0, flt(0)],
                  [100000, str('#ppt_h')],
                ]),
              ],
            ),
          ]),
        ]),
      ]),
      '<p:bldP spid="4" grpId="0" animBg="1"/>',
    );
    const { sctx, result, timeline, oid } = await runTiming(xml);
    expect(timeline.main).toHaveLength(1);
    const g = timeline.main[0]!;
    expect(g.trigger).toBe('auto');
    const e = g.effects[0]!;
    expect(e).toMatchObject({
      target: { object: oid(4) },
      class: 'entr',
      presetId: 23,
      presetSubtype: 16,
      start: 'with',
      delay: 0,
      iterate: { type: 'letter', interval: { fraction: 0.1 } },
    });
    expect(e.fill).toBeUndefined(); // `hold` é o padrão do efeito
    expect(e.behaviors.map((b) => b.type)).toEqual(['set', 'anim', 'anim']);
    expect(e.behaviors[0]).toMatchObject({
      type: 'set',
      attr: 'style.visibility',
      to: 'visible',
      dur: 1,
      fill: 'hold',
    });
    expect(anims(e.behaviors)[0]).toMatchObject({
      attr: 'ppt_w',
      dur: 100,
      calc: 'lin',
      valueType: 'num',
      keyframes: [
        { t: 0, value: 0 },
        { t: 1, value: '#ppt_w' },
      ],
    });
    expect(timeline.build).toEqual({ [oid(4)]: { animBg: true } });
    expect(codes(sctx)).toEqual([]);
    expectValidSlide(sctx, result);
  });

  it('afterEffect com delay 9500 preservado (absoluto = soma dos par aninhados)', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [effect({ preset: 10, cls: 'entr', delay: 1500 }, [setVis(4), fade(4, 500)])]),
          subPar(9500, [effect({ preset: 10, cls: 'entr', node: 'afterEffect' }, [setVis(5), fade(5, 500)])]),
          subPar(10000, [
            effect({ preset: 10, cls: 'exit', node: 'afterEffect', delay: 250 }, [
              fade(5, 500, 'out'),
              setVis(5, 'hidden', 499),
            ]),
          ]),
        ]),
      ]),
    );
    const { timeline } = await runTiming(xml);
    const [a, b, c] = timeline.main[0]!.effects;
    expect(a).toMatchObject({ start: 'with', delay: 1500 });
    expect(b).toMatchObject({ start: 'after', delay: 9500 });
    expect(c).toMatchObject({ class: 'exit', start: 'after', delay: 10250 });
    // atraso do COMPORTAMENTO é relativo ao efeito; animEffect sem fill = remove (ausente)
    expect(c!.behaviors[1]).toMatchObject({ type: 'set', to: 'hidden', delay: 499 });
    expect(c!.behaviors[0]).toMatchObject({ type: 'animEffect', transition: 'out', filter: 'fade', dur: 500 });
    expect(c!.behaviors[0]!.fill).toBeUndefined();
  });

  it('Bounce: tav com fmla "#ppt_y-sin(pi*$)/3" e val 0.5 → $ é o VALOR (começa 1/3 acima, cai ao repouso)', async () => {
    const filter = '0,0; 0.14,0.36; 0.43,0.73; 0.71,0.91; 1.0,1.0';
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 26, cls: 'entr' }, [
              setVis(4),
              anim(
                4,
                'ppt_x',
                `dur="1822" tmFilter="${filter}"`,
                [
                  [0, str('#ppt_x-0.25')],
                  [100000, str('#ppt_x')],
                ],
                0,
              ),
              anim(
                4,
                'ppt_y',
                'dur="664" tmFilter="0.0,0.0; 0.25,0.07; 0.50,0.2; 0.75,0.467; 1.0,1.0"',
                [
                  [0, flt(0.5), '#ppt_y-sin(pi*$)/3'],
                  [100000, flt(1)],
                ],
                0,
              ),
              anim(
                4,
                'ppt_y',
                'dur="664" tmFilter="0, 0; 0.125,0.2665; 0.25,0.4; 0.5,0.5;  0.75,0.6; 1,1"',
                [
                  [0, flt(0), '#ppt_y-sin(pi*$)/9'],
                  [100000, flt(1)],
                ],
                664,
              ),
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, result, timeline } = await runTiming(xml);
    const e = timeline.main[0]!.effects[0]!;
    const [x, y1, y2] = anims(e.behaviors);
    expect(x!.tmFilter).toEqual([
      [0, 0],
      [0.14, 0.36],
      [0.43, 0.73],
      [0.71, 0.91],
      [1, 1],
    ]);
    expect(y1!.keyframes).toEqual([
      { t: 0, value: 0.5, fmla: '#ppt_y-sin(pi*$)/3' },
      { t: 1, value: 1 },
    ]);
    expect(y2!.delay).toBe(664);
    // Semântica normativa aplicada AOS DADOS importados: início 1/3 do slide acima, fim no repouso.
    const vars = { ppt_y: 0.6 };
    expect(keyframeAt(y1!, 0, vars)).toBeCloseTo(0.6 - 1 / 3, 9);
    expect(keyframeAt(y1!, 0.5, vars)).toBeCloseTo(0.6 - Math.sin(Math.PI * 0.75) / 3, 9);
    expect(keyframeAt(y1!, 1, vars)).toBeCloseTo(0.6, 9);
    // (com $ = progresso — o erro do protótipo — o início seria 0.6, não 0.6 − 1/3)
    expect(keyframeAt(y1!, 0, vars)).not.toBeCloseTo(0.6, 3);
    expect(e.behaviors.some((b) => b.type === 'unsupported')).toBe(false);
    expect(codes(sctx)).toEqual([]);
    expectValidSlide(sctx, result);
  });

  it('Voar (Fly In): fórmulas "0-#ppt_w/2", "1+#ppt_h/2" e com ponto inicial ("ppt_w+.3", "#ppt_y+.1") preservadas', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 2, cls: 'entr', sub: 8, attrs: 'decel="100000"' }, [
              setVis(4),
              anim(4, 'ppt_x', 'dur="500" fill="hold"', [
                [0, str('0-#ppt_w/2')],
                [100000, str('#ppt_x')],
              ]),
              anim(4, 'ppt_y', 'dur="500" fill="hold"', [
                [0, str('#ppt_y+.1')],
                [100000, str('#ppt_y')],
              ]),
            ]),
            effect({ preset: 50, cls: 'entr' }, [
              setVis(5),
              anim(5, 'ppt_w', 'dur="500" fill="hold"', [
                [0, str('ppt_w+.3')],
                [100000, str('ppt_w')],
              ]),
              anim(5, 'ppt_h', 'dur="500" fill="hold"', [
                [0, str('1+#ppt_h/2')],
                [100000, str('ppt_h')],
              ]),
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, timeline } = await runTiming(xml);
    const [fly, compress] = timeline.main[0]!.effects;
    expect(fly).toMatchObject({ presetId: 2, presetSubtype: 8, decel: 1 });
    expect(anims(fly!.behaviors).map((b) => b.keyframes?.[0]?.value)).toEqual(['0-#ppt_w/2', '#ppt_y+.1']);
    expect(anims(compress!.behaviors).map((b) => b.keyframes?.[0]?.value)).toEqual(['ppt_w+.3', '1+#ppt_h/2']);
    expect(keyframeAt(anims(compress!.behaviors)[0]!, 0, { ppt_w: 0.2 })).toBeCloseTo(0.5, 9);
    expect(codes(sctx)).toEqual([]);
  });

  it('cTn@tmFilter → tmFilter (pares); comportamento NÃO vira unsupported; inválido → aviso', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 26, cls: 'emph' }, [
              fade(4, 500, 'out', 'tmFilter="0, 0; .2, .5; .8, .5; 1, 0"'),
              fade(4, 500, 'out', 'tmFilter="0, 0; 1.5, 1"'),
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, timeline } = await runTiming(xml);
    const [ok, bad] = timeline.main[0]!.effects[0]!.behaviors;
    expect(ok).toMatchObject({
      type: 'animEffect',
      tmFilter: [
        [0, 0],
        [0.2, 0.5],
        [0.8, 0.5],
        [1, 0],
      ],
    });
    expect(bad!.type).toBe('animEffect');
    expect(bad!.tmFilter).toBeUndefined();
    expect(codes(sctx)).toEqual(['anim.behaviorUnsupported']);
  });

  it('caminho com expoente e E final; repeat indefinite + autoRev; accel/decel; rAng', async () => {
    const motion = (path: string, ctnAttrs: string, extra = ''): string =>
      `<p:animMotion origin="layout" path="${path}" pathEditMode="relative" rAng="0" ptsTypes="AA"${extra}><p:cBhvr>${ctn(ctnAttrs)}${tgt(4)}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr><p:rCtr x="0" y="0"/></p:animMotion>`;
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 0, cls: 'path', attrs: 'accel="50000" decel="50000"' }, [
              motion('M -0.5 -0.25 C -0.4 -0.2 -0.3 -0.1 -1.5E-6 -2.5E-6 ', 'dur="1000" fill="hold"'),
            ]),
            effect({ preset: 42, cls: 'path', delay: 1000, attrs: 'repeatCount="indefinite" autoRev="1"' }, [
              motion('M 2.5E-6 7.5E-7 L 2.5E-6 0.02 E', 'dur="2000" fill="hold"'),
            ]),
            effect({ preset: 8, cls: 'emph', attrs: 'repeatCount="3000"' }, [
              `<p:animRot by="21600000"><p:cBhvr>${ctn('dur="2000" fill="hold"')}${tgt(5)}${attrName('r')}</p:cBhvr></p:animRot>`,
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, result, timeline } = await runTiming(xml);
    const [path, swing, spin] = timeline.main[0]!.effects;
    expect(path).toMatchObject({ class: 'path', accel: 0.5, decel: 0.5 });
    expect(path!.behaviors[0]).toEqual({
      type: 'animMotion',
      path: 'M -0.5 -0.25 C -0.4 -0.2 -0.3 -0.1 -1.5E-6 -2.5E-6',
      origin: 'layout',
      pathEditMode: 'relative',
      delay: 0,
      dur: 1000,
      fill: 'hold',
    });
    expect(swing).toMatchObject({ delay: 1000, repeat: 'indefinite', autoReverse: true });
    expect(swing!.behaviors[0]).toMatchObject({ path: 'M 2.5E-6 7.5E-7 L 2.5E-6 0.02' });
    expect(spin).toMatchObject({ repeat: 3, target: { object: sctx.objectId(5) } });
    expect(spin!.behaviors[0]).toMatchObject({ type: 'animRot', by: 360, dur: 2000 });
    expect(codes(sctx)).toEqual([]);
    expectValidSlide(sctx, result);
  });

  it('animScale (pontos em %), cmd de mídia, alvo de parágrafo (pRg) e build allAtOnce', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 26, cls: 'emph' }, [
              `<p:animScale><p:cBhvr>${ctn('dur="26"', 650)}${tgt(4)}</p:cBhvr><p:to x="100000" y="60000"/></p:animScale>`,
              `<p:animScale><p:cBhvr>${ctn('dur="250" autoRev="1" fill="hold" decel="50000"')}${tgt(4)}</p:cBhvr><p:by x="105000" y="105000"/></p:animScale>`,
            ]),
            effect({ preset: 1, cls: 'mediacall', node: 'afterEffect' }, [
              `<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr>${ctn('dur="4600" fill="hold"')}${tgt(6)}</p:cBhvr></p:cmd>`,
            ]),
            effect({ preset: 10, cls: 'entr', attrs: 'grpId="0"' }, [
              `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', 0)}${tgt(7, '<p:txEl><p:pRg st="0" end="0"/></p:txEl>')}${attrName('style.visibility')}</p:cBhvr><p:to><p:strVal val="visible"/></p:to></p:set>`,
            ]),
          ]),
        ]),
      ]),
      '<p:bldP spid="7" grpId="0" build="allAtOnce"/><p:bldP spid="4" grpId="0"/>',
    );
    const { sctx, result, timeline, oid } = await runTiming(xml);
    const [scale, media, para] = timeline.main[0]!.effects;
    expect(scale!.behaviors).toMatchObject([
      { type: 'animScale', to: [1, 0.6], delay: 650, dur: 26 },
      { type: 'animScale', by: [1.05, 1.05], autoReverse: true, decel: 0.5, fill: 'hold' },
    ]);
    expect(media).toMatchObject({ class: 'media', start: 'after', target: { object: oid(6) } });
    expect(media!.behaviors[0]).toMatchObject({ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)' });
    expect(para!.target).toEqual({ object: oid(7), paragraphs: [0, 0] });
    expect(timeline.build).toEqual({ [oid(7)]: { animBg: false, build: 'allAtOnce' }, [oid(4)]: { animBg: false } });
    expectValidSlide(sctx, result);
  });

  it('alvo charRg → chars [st, end+1) (OOXML inclusivo → semiaberto); p:bg → background; condição de início por evento/indefinida → atraso + aviso aproximado', async () => {
    // Efeito cuja condição de início é um EVENTO (fim de outro nó) com atraso: vira só o atraso.
    const onEnd = effect({ preset: 10, cls: 'entr' }, [setVis(6), fade(6, 500)]).replace(
      '<p:cond delay="0"/>',
      '<p:cond evt="onEnd" delay="250"><p:tn val="9"/></p:cond>',
    );
    // Nó intermediário (não é efeito) com início INDEFINIDO: conta 0 ms.
    const indefinite = `<p:par><p:cTn id="${id()}" fill="hold">${cond('indefinite')}<p:childTnLst>${onEnd}</p:childTnLst></p:cTn></p:par>`;
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(400, [
            effect({ preset: 10, cls: 'entr' }, [
              `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', 0)}${tgt(4, '<p:txEl><p:charRg st="2" end="5"/></p:txEl>')}${attrName('style.visibility')}</p:cBhvr><p:to>${str('visible')}</p:to></p:set>`,
            ]),
            effect({ preset: 10, cls: 'entr' }, [
              `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', 0)}${tgt(5, '<p:bg/>')}${attrName('style.visibility')}</p:cBhvr><p:to>${str('visible')}</p:to></p:set>`,
            ]),
            indefinite,
          ]),
        ]),
      ]),
    );
    const { sctx, result, timeline, oid } = await runTiming(xml);
    const [chars, bg, evt] = timeline.main[0]!.effects;
    // charRg st=2 end=5 (inclusivos) = caracteres 2, 3, 4 e 5 → [2, 6).
    expect(chars!.target).toEqual({ object: oid(4), chars: [2, 6] });
    expect(chars!.behaviors[0]!.target).toBeUndefined();
    expect(bg!.target).toEqual({ object: oid(5), background: true });
    expect(bg!.behaviors[0]!.target).toBeUndefined();
    // 400 (par) + 0 (início indefinido) + 250 (atraso da condição onEnd); o evento em si se perde.
    expect(evt).toMatchObject({ start: 'with', delay: 650, target: { object: oid(6) } });
    expect(evt!.behaviors.map((b) => b.type)).toEqual(['set', 'animEffect']);
    const ws = sctx.file.ctx.warnings.list;
    expect(ws.map((w) => [w.code, w.data?.['evt'], w.data?.['approx']])).toEqual([
      ['anim.approx', 'indefinite', true],
      ['anim.approx', 'onEnd', true],
    ]);
    expect(ws[0]!.message).toContain('aproximada por atraso 0 ms');
    expect(ws[1]!.message).toContain('condição de início onEnd aproximada por atraso 250 ms');
    expectValidSlide(sctx, result);
  });

  it('comportamento com alvo DIFERENTE do efeito leva target próprio; alvo inexistente → aviso e sai', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 10, cls: 'entr' }, [setVis(4), setVis(5), setVis(99)]),
            effect({ preset: 10, cls: 'entr' }, [setVis(98), fade(98, 500)]),
          ]),
        ]),
      ]),
    );
    const { sctx, result, timeline, oid } = await runTiming(xml);
    expect(timeline.main[0]!.effects).toHaveLength(1);
    const e = timeline.main[0]!.effects[0]!;
    expect(e.behaviors).toHaveLength(2);
    expect(e.behaviors[0]!.target).toBeUndefined();
    expect(e.behaviors[1]!.target).toEqual({ object: oid(5) });
    const ws = sctx.file.ctx.warnings.list;
    expect(ws.map((w) => [w.code, w.data?.['dropped']])).toEqual([
      ['anim.targetMissing', 'behavior'],
      ['anim.targetMissing', 'effect'],
    ]);
    expect(ws[0]!.objectId).toBe(oid(4));
    expectValidSlide(sctx, result);
  });

  it('desconhecidos → unsupported + aviso (animClr, cor, filtro aproximado, atributo fora da lista)', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 19, cls: 'emph' }, [
              `<p:animClr clrSpc="rgb" dir="cw"><p:cBhvr>${ctn('dur="500" fill="hold"')}${tgt(4)}${attrName('fillcolor')}</p:cBhvr><p:to><a:srgbClr val="FF0000"/></p:to></p:animClr>`,
              `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', 0)}${tgt(4)}${attrName('fillcolor')}</p:cBhvr><p:to><p:clrVal><a:srgbClr val="FF0000"/></p:clrVal></p:to></p:set>`,
              `<p:animEffect transition="out" filter="wedge"><p:cBhvr>${ctn('dur="500"')}${tgt(4)}</p:cBhvr></p:animEffect>`,
              `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', 0)}${tgt(4)}${attrName('style.color')}</p:cBhvr><p:to><p:strVal val="red"/></p:to></p:set>`,
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, result, timeline } = await runTiming(xml);
    const bs = timeline.main[0]!.effects[0]!.behaviors;
    expect(bs.map((b) => b.type)).toEqual(['unsupported', 'unsupported', 'animEffect', 'set']);
    expect(bs[0]).toMatchObject({ element: 'p:animClr', dur: 500 });
    expect(codes(sctx).sort()).toEqual(
      ['anim.attrUnsupported', 'anim.behaviorUnsupported', 'anim.behaviorUnsupported', 'anim.filterApprox'].sort(),
    );
    expectValidSlide(sctx, result);
  });

  it('expressão inválida numa fórmula → unsupported (nunca chega quebrada ao runtime)', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 26, cls: 'entr' }, [
              anim(4, 'ppt_y', 'dur="500"', [
                [0, flt(0), '#ppt_y-sin(pi*$'],
                [100000, flt(1)],
              ]),
              anim(4, 'ppt_x', 'dur="500"', [
                [0, str('#ppt_x+')],
                [100000, str('#ppt_x')],
              ]),
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, timeline } = await runTiming(xml);
    expect(timeline.main[0]!.effects[0]!.behaviors.map((b) => b.type)).toEqual(['unsupported', 'unsupported']);
    expect(codes(sctx)).toEqual(['anim.behaviorUnsupported', 'anim.behaviorUnsupported']);
  });

  it('p:set de atributo numérico: texto = expressão conferida (inválida → unsupported); visibilidade não é expressão', async () => {
    const set = (attr: string, val: string): string =>
      `<p:set><p:cBhvr>${ctn('dur="1" fill="hold"', 0)}${tgt(4)}${attrName(attr)}</p:cBhvr><p:to>${str(val)}</p:to></p:set>`;
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 9, cls: 'emph' }, [
              set('ppt_x', '#ppt_x+('),
              set('style.opacity', '0.5'),
              set('ppt_y', '#ppt_y-.1'),
              set('style.visibility', 'visible'),
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, result, timeline } = await runTiming(xml);
    const bs = timeline.main[0]!.effects[0]!.behaviors;
    expect(bs.map((b) => b.type)).toEqual(['unsupported', 'set', 'set', 'set']);
    expect(bs[0]).toMatchObject({ element: 'p:set', reason: expect.stringContaining('#ppt_x+(') });
    expect(bs.slice(1).map((b) => (b.type === 'set' ? b.to : null))).toEqual(['0.5', '#ppt_y-.1', 'visible']);
    expect(codes(sctx)).toEqual(['anim.behaviorUnsupported']);
    expectValidSlide(sctx, result);
  });

  it('filhos de p:cTn sem campo (endCondLst de "repetir até o próximo clique", endSync, nó intermediário) → aviso aproximado; o efeito continua', async () => {
    const endNext = `<p:endCondLst><p:cond evt="onNext" delay="0">${slideTgt}</p:cond></p:endCondLst>`;
    // Efeito "Girar" repetindo até o próximo clique: repeatCount indefinido + endCondLst no EFEITO.
    const spin = effect({ preset: 8, cls: 'emph', attrs: 'repeatCount="indefinite"' }, [
      `<p:animRot by="21600000"><p:cBhvr>${ctn('dur="2000" fill="hold"')}${tgt(4)}${attrName('r')}</p:cBhvr></p:animRot>`,
    ]).replace('<p:childTnLst>', `${endNext}<p:childTnLst>`);
    // Comportamento cujo cTn tem endCondLst/endSync (ignorados no runtime).
    const fadeEnd = `<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${id()}" dur="500"><p:endCondLst><p:cond evt="onEnd" delay="0"><p:tn val="9"/></p:cond></p:endCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync></p:cTn>${tgt(5)}</p:cBhvr></p:animEffect>`;
    const appear = effect({ preset: 10, cls: 'entr' }, [setVis(5), fadeEnd]);
    // `p:par` intermediário (não é efeito) com endSync.
    const inner = subPar(0, [appear]).replace(
      '<p:childTnLst>',
      '<p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>',
    );
    const { sctx, result, timeline, oid } = await runTiming(timing(mainSeq([autoGroup([subPar(0, [spin]), inner])])));
    const effects = timeline.main[0]!.effects;
    expect(effects.map((e) => e.target.object)).toEqual([oid(4), oid(5)]);
    expect(effects[0]).toMatchObject({ repeat: 'indefinite', behaviors: [{ type: 'animRot', by: 360 }] });
    expect(effects[1]!.behaviors.map((b) => b.type)).toEqual(['set', 'animEffect']);
    const ws = sctx.file.ctx.warnings.list;
    expect(ws.map((w) => [w.code, w.data?.['element'], w.data?.['approx']])).toEqual([
      ['anim.approx', 'p:endCondLst', true],
      ['anim.approx', 'p:endSync', true],
      ['anim.approx', 'p:endCondLst', true],
      ['anim.approx', 'p:endSync', true],
    ]);
    // O do efeito aponta o objeto e explica o que se perde; o do nó intermediário não tem objeto.
    expect(ws[0]!.objectId).toBe(oid(4));
    expect(ws[0]!.message).toContain('próximo clique');
    expect(ws[1]!.objectId).toBeUndefined();
    expect(ws.slice(2).every((w) => w.objectId === oid(5))).toBe(true);
    expectValidSlide(sctx, result);
  });

  it('grupo "ao clicar" na mainSeq → trigger click + aviso anim.clickInKiosk', async () => {
    const xml = timing(
      mainSeq([
        clickGroup([
          subPar(0, [
            effect({ preset: 1, cls: 'mediacall', node: 'clickEffect' }, [
              `<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr>${ctn('dur="1" fill="hold"')}${tgt(4)}</p:cBhvr></p:cmd>`,
            ]),
          ]),
        ]),
      ]),
    );
    const { sctx, timeline } = await runTiming(xml);
    expect(timeline.main.map((g) => g.trigger)).toEqual(['click']);
    expect(timeline.main[0]!.effects[0]!.start).toBe('click');
    expect(codes(sctx)).toEqual(['anim.clickInKiosk']);
  });

  it('interactiveSeq (evtFilter cancelBubble, restart whenNotActive) → InteractiveSequence + mídia do cMediaNode', async () => {
    const interactive = `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id()}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick" delay="0">${tgt(5)}</p:cond></p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>${subPar(
      0,
      [
        subPar(0, [
          effect({ preset: 2, cls: 'mediacall', node: 'clickEffect' }, [
            `<p:cmd type="call" cmd="togglePause"><p:cBhvr>${ctn('dur="1" fill="hold"')}${tgt(5)}</p:cBhvr></p:cmd>`,
          ]),
        ]),
      ],
    )}</p:childTnLst></p:cTn><p:nextCondLst><p:cond evt="onClick" delay="0">${tgt(5)}</p:cond></p:nextCondLst></p:seq>`;
    const audio = `<p:audio><p:cMediaNode vol="80000" numSld="999" showWhenStopped="0"><p:cTn id="${id()}" fill="hold" display="0"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:endCondLst><p:cond evt="onStopAudio" delay="0">${slideTgt}</p:cond></p:endCondLst></p:cTn>${tgt(4)}</p:cMediaNode></p:audio>`;
    const loopAudio = `<p:audio><p:cMediaNode vol="14634" numSld="9" showWhenStopped="0"><p:cTn id="${id()}" repeatCount="indefinite" fill="hold" display="0">${cond('indefinite')}</p:cTn>${tgt(6)}</p:cMediaNode></p:audio>`;
    const video = `<p:video fullScrn="1"><p:cMediaNode vol="80000" mute="1"><p:cTn id="${id()}" fill="hold" display="0">${cond('indefinite')}</p:cTn>${tgt(5)}</p:cMediaNode></p:video>`;
    const { sctx, result, timeline, oid } = await runTiming(timing(audio + loopAudio + video + interactive));
    expect(timeline.main).toEqual([]);
    expect(timeline.interactive).toEqual([
      {
        trigger: oid(5),
        restart: 'whenNotActive',
        groups: [
          {
            trigger: 'click',
            effects: [
              expect.objectContaining({
                class: 'media',
                start: 'click',
                behaviors: [expect.objectContaining({ type: 'cmd', cmd: 'togglePause' })],
              }),
            ],
          },
        ],
      },
    ]);
    expect(result.media).toEqual([
      { object: oid(4), volume: 0.8, playAcrossSlides: 999, hideWhenStopped: true },
      { object: oid(6), volume: 0.14634, loop: true, playAcrossSlides: 9, hideWhenStopped: true },
      { object: oid(5), volume: 0, fullscreen: true },
    ]);
    expect(codes(sctx)).toEqual([]);
    expectValidSlide(sctx, result);
  });

  it('gatilho de sequência interativa inexistente → aviso e sequência descartada', async () => {
    const seq = `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id()}" restart="always" fill="hold" nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick" delay="0">${tgt(77)}</p:cond></p:stCondLst><p:childTnLst>${subPar(0, [subPar(0, [effect({ preset: 10, cls: 'exit', node: 'clickEffect' }, [fade(4, 500, 'out')])])])}</p:childTnLst></p:cTn></p:seq>`;
    const { sctx, result } = await runTiming(timing(seq));
    expect(result.timeline).toBeUndefined();
    expect(sctx.file.ctx.warnings.list).toMatchObject([{ code: 'anim.targetMissing', data: { spid: 77, effects: 1 } }]);
  });

  it('timing dentro de mc:AlternateContent (p14) é lido; p14:bounceEnd avisa (aproximado)', async () => {
    const choice = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 2, cls: 'entr', sub: 4, attrs: 'p14:presetBounceEnd="54000"' }, [
              setVis(4),
              anim(4, 'ppt_y', 'dur="500" fill="hold"', [
                [0, str('1+#ppt_h/2')],
                [100000, str('#ppt_y')],
              ]).replace('<p:anim ', '<p:anim p14:bounceEnd="54000" '),
            ]),
          ]),
        ]),
      ]),
    );
    const fallback = choice.replaceAll(/ p14:[a-zA-Z]+="\d+"/g, '');
    const ac = `<mc:AlternateContent><mc:Choice Requires="p14">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
    const { sctx, timeline, oid } = await runTiming(ac);
    expect(timeline.main[0]!.effects).toHaveLength(1);
    expect(timeline.main[0]!.effects[0]!.target.object).toBe(oid(4));
    const ws = sctx.file.ctx.warnings.list;
    expect(ws.map((w) => w.data?.['attr'])).toEqual(['p14:bounceEnd', 'p14:presetBounceEnd']);
    expect(ws.every((w) => w.code === 'anim.approx' && w.data?.['approx'] === true)).toBe(true);
  });

  it('iterate por palavra (aviso) e tmAbs em ms, de trás para frente', async () => {
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect(
              {
                preset: 10,
                cls: 'entr',
                iterate: '<p:iterate type="wd" backwards="1"><p:tmAbs val="120"/></p:iterate>',
              },
              [setVis(4), fade(4, 500)],
            ),
          ]),
        ]),
      ]),
    );
    const { sctx, timeline } = await runTiming(xml);
    expect(timeline.main[0]!.effects[0]!.iterate).toEqual({ type: 'word', interval: { ms: 120 }, backwards: true });
    expect(codes(sctx)).toEqual(['anim.iterateWord']);
  });
});

// ---------------------------------------------------------------------------
// Transição e avanço
// ---------------------------------------------------------------------------

const ac = (req: string, choice: string, fallback: string): string =>
  `<mc:AlternateContent xmlns:p15="http://schemas.microsoft.com/office/powerpoint/2012/main"><mc:Choice Requires="${req}">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;

describe('convertTransition', () => {
  it('sem p:transition → avança no clique, sem transição', async () => {
    const { result } = await runTransition('');
    expect(result).toEqual({ advance: { onClick: true } });
  });

  it('só advClick/advTm (sem tipo) = corte; advTm=0 → afterMs 0', async () => {
    const { result } = await runTransition(
      ac('p14', '<p:transition p14:dur="100" advClick="0" advTm="0"/>', '<p:transition advClick="0" advTm="0"/>'),
    );
    expect(result).toEqual({ advance: { onClick: false, afterMs: 0 } });
  });

  it('p14:dur → explicit; p159:morph sem dur → typeDefault; p:fade spd=slow sem dur → speed/slow', async () => {
    const fadeDur = await runTransition(
      ac(
        'p14',
        '<p:transition spd="med" p14:dur="100" advClick="0"><p:fade/></p:transition>',
        '<p:transition spd="med" advClick="0"><p:fade/></p:transition>',
      ),
    );
    expect(fadeDur.result.transition).toEqual({ type: 'fade', ms: 100, msSource: 'explicit', speed: 'med' });
    expect(fadeDur.result.advance).toEqual({ onClick: false });

    const morph = await runTransition(
      ac(
        'p159',
        '<p:transition spd="slow" advClick="0" advTm="0"><p159:morph option="byObject"/></p:transition>',
        '<p:transition spd="slow" advClick="0" advTm="0"><p:fade/></p:transition>',
      ),
    );
    // Sem p14:dur o tipo novo usa o spd (TRANSITION_DEFAULT_MS vazio; decisão do arquiteto no fim
    // da onda 1, Pedido 9 do T04): Morph spd=slow = 1.000 ms (antes 2.000 [INFERIDO]).
    expect(morph.result.transition).toEqual({
      type: 'morph',
      ms: 1000,
      msSource: 'typeDefault',
      speed: 'slow',
      morph: 'object',
    });
    expect(transitionDurationMs(morph.result.transition as Transition)).toBe(1000);
    expect(morph.result.advance).toEqual({ onClick: false, afterMs: 0 });

    const slow = await runTransition('<p:transition spd="slow" advClick="0"><p:fade thruBlk="1"/></p:transition>');
    expect(slow.result.transition).toEqual({
      type: 'fade',
      ms: 1000,
      msSource: 'speed',
      speed: 'slow',
      throughBlack: true,
    });
    const fast = await runTransition('<p:transition advClick="0"><p:fade/></p:transition>');
    expect(fast.result.transition).toEqual({ type: 'fade', ms: TRANSITION_SPEED_MS.fast, msSource: 'speed' });
    for (const r of [fadeDur, morph, slow, fast]) expect(codes(r.sctx)).toEqual([]);
  });

  it('Morph com p14:dur e opção por palavra', async () => {
    const { result } = await runTransition(
      ac(
        'p159',
        '<p:transition spd="slow" p14:dur="2000" advClick="0"><p159:morph option="byWord"/></p:transition>',
        '<p:transition><p:fade/></p:transition>',
      ),
    );
    expect(result.transition).toEqual({ type: 'morph', ms: 2000, msSource: 'explicit', speed: 'slow', morph: 'word' });
  });

  it('p14:ripple → other + original + aviso; p15:prstTrans → opções em raw; p:push dir; p:split orient em raw', async () => {
    const ripple = await runTransition(
      ac(
        'p14',
        '<p:transition spd="slow" p14:dur="1400"><p14:ripple/></p:transition>',
        '<p:transition spd="slow"><p:fade/></p:transition>',
      ),
    );
    expect(ripple.result.transition).toEqual({
      type: 'other',
      ms: 1400,
      msSource: 'explicit',
      speed: 'slow',
      original: 'p14:ripple',
    });
    expect(ripple.result.raw).toBeUndefined();
    expect(codes(ripple.sctx)).toEqual(['transition.approx']);

    const flash = await runTransition(
      ac(
        'p14',
        '<p:transition spd="slow"><p14:flash/></p:transition>',
        '<p:transition spd="slow"><p:fade/></p:transition>',
      ),
    );
    expect(flash.result.transition).toEqual({ type: 'flash', ms: 1000, msSource: 'typeDefault', speed: 'slow' });

    const prst = await runTransition(
      ac(
        'p15',
        '<p:transition spd="slow" p14:dur="2000"><p15:prstTrans prst="fracture"/></p:transition>',
        '<p:transition spd="slow"><p:fade/></p:transition>',
      ),
    );
    expect(prst.result.transition).toMatchObject({ type: 'other', original: 'p15:prstTrans', msSource: 'explicit' });
    expect(prst.result.raw).toEqual({ 'p15:prstTrans': '<p15:prstTrans prst="fracture"/>' });

    const push = await runTransition('<p:transition spd="slow" advClick="0"><p:push dir="u"/></p:transition>');
    expect(push.result.transition).toEqual({ type: 'push', ms: 1000, msSource: 'speed', speed: 'slow', dir: 'u' });
    const wipe = await runTransition('<p:transition><p:wipe/></p:transition>');
    expect(wipe.result.transition).toMatchObject({ type: 'wipe', dir: 'l' });

    const split = await runTransition('<p:transition spd="slow"><p:split orient="vert" dir="in"/></p:transition>');
    expect(split.result.transition).toMatchObject({ type: 'split', dir: 'in' });
    expect(split.result.raw).toEqual({ 'p:split': '<p:split dir="in" orient="vert"/>' });
    expect(codes(split.sctx)).toEqual(['transition.approx']);

    const checker = await runTransition('<p:transition spd="slow"><p:checker/></p:transition>');
    expect(checker.result.transition).toMatchObject({
      type: 'other',
      original: 'p:checker',
      msSource: 'speed',
      ms: 1000,
    });
    for (const r of [ripple, prst, push, split, checker]) expectValidSlide(r.sctx, undefined, r.result);
  });

  it('som de transição: pendente no resultado, registrado como asset por resolveTransitionSound', async () => {
    const wav = new TextEncoder().encode('RIFF\u0024\u0000\u0000\u0000WAVEfmt ');
    const ctx = fakeImportContext();
    const { sctx, result } = await runTransition(
      ac(
        'p14',
        '<p:transition p14:dur="100" advClick="0" advTm="0"><p:fade/><p:sndAc><p:stSnd><p:snd r:embed="rId2" name="C:\\Sons\\boom.wav"/></p:stSnd></p:sndAc></p:transition>',
        '<p:transition advClick="0" advTm="0"><p:fade/></p:transition>',
      ),
      {
        ctx,
        rels: [{ id: 'rId2', type: 'audio', target: 'ppt/media/audio1.wav' }],
        parts: { 'ppt/media/audio1.wav': wav },
      },
    );
    expect(result.pendingSound).toEqual({ part: 'ppt/media/audio1.wav', name: 'boom.wav' });
    expect(result.transition?.sound).toBeUndefined();
    expect(codes(sctx)).toEqual(['transition.sound']);
    const done = await resolveTransitionSound(sctx, result);
    const asset = done.transition?.sound?.asset;
    expect(asset).toMatch(/^[0-9a-f]{16}$/);
    expect(done.pendingSound).toBeUndefined();
    expect(ctx.assets.get(asset!)).toMatchObject({
      originalName: 'boom.wav',
      origin: [{ part: 'ppt/media/audio1.wav' }],
    });
    expect(done.transition).toMatchObject({ type: 'fade', ms: 100 });
  });

  it('som de transição com mídia ausente/ilegível → aviso e transição sem som (nunca lança)', async () => {
    // Rel para uma parte que não existe no pacote: o som sai já no convertTransition.
    const { sctx, result } = await runTransition(
      '<p:transition advClick="0"><p:fade/><p:sndAc><p:stSnd><p:snd r:embed="rId9" name="x.wav"/></p:stSnd></p:sndAc></p:transition>',
      { rels: [{ id: 'rId9', type: 'audio', target: 'ppt/media/missing.wav' }] },
    );
    expect(result.pendingSound).toBeUndefined();
    expect(result.transition).toMatchObject({ type: 'fade', msSource: 'speed' });
    expect(sctx.file.ctx.warnings.list).toMatchObject([
      { code: 'transition.sound', data: { part: 'ppt/media/missing.wav', dropped: 'sound' } },
    ]);
    expect(await resolveTransitionSound(sctx, result)).toBe(result);
    // Só o som (sem tipo) e parte ausente: nada de transição "corte" vazia.
    const solo = await runTransition(
      '<p:transition><p:sndAc><p:stSnd><p:snd r:embed="rId9" name="x.wav"/></p:stSnd></p:sndAc></p:transition>',
      { rels: [{ id: 'rId9', type: 'audio', target: 'ppt/media/missing.wav' }] },
    );
    expect(solo.result).toEqual({ advance: { onClick: true } });
    // Leitura que falha depois (parte sumiu/corrompida): resolveTransitionSound avisa e segue.
    const done = await resolveTransitionSound(sctx, {
      ...result,
      pendingSound: { part: 'ppt/media/sumiu.wav', name: 'sumiu.wav' },
    });
    expect(done).toEqual({ transition: result.transition, advance: result.advance });
    expect(sctx.file.ctx.warnings.list.at(-1)).toMatchObject({
      code: 'transition.sound',
      data: { part: 'ppt/media/sumiu.wav', dropped: 'sound' },
    });
    expect(sctx.file.ctx.assets.entries()).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Poda (objetos removidos DEPOIS do timing, ex. regra `remove` do perfil)
// ---------------------------------------------------------------------------

describe('pruneTimeline', () => {
  it('tira efeitos, comportamentos, sequências e build de objetos que sumiram; mantém o resto', async () => {
    const seq = `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id()}" restart="whenNotActive" fill="hold" nodeType="interactiveSeq"><p:stCondLst><p:cond evt="onClick" delay="0">${tgt(7)}</p:cond></p:stCondLst><p:childTnLst>${subPar(0, [subPar(0, [effect({ preset: 10, cls: 'exit', node: 'clickEffect' }, [fade(4, 500, 'out')])])])}</p:childTnLst></p:cTn></p:seq>`;
    const xml = timing(
      mainSeq([
        autoGroup([
          subPar(0, [
            effect({ preset: 10, cls: 'entr' }, [setVis(4), setVis(5)]),
            effect({ preset: 10, cls: 'entr' }, [setVis(6), fade(6, 500)]),
          ]),
        ]),
      ]) + seq,
      '<p:bldP spid="4" grpId="0" animBg="1"/><p:bldP spid="6" grpId="0"/>',
    );
    const { timeline, oid } = await runTiming(xml);
    const before = JSON.stringify(timeline);
    const gone = new Set([oid(5), oid(6), oid(7)]);
    const r = pruneTimeline(timeline, (o) => !gone.has(o));
    expect(r.removed).toEqual({ effects: 2, behaviors: 1, sequences: 1, build: 1 });
    expect(r.timeline?.main[0]?.effects).toHaveLength(1);
    expect(r.timeline?.main[0]?.effects[0]?.behaviors).toHaveLength(1);
    expect(r.timeline?.interactive).toBeUndefined();
    expect(r.timeline?.build).toEqual({ [oid(4)]: { animBg: true } });
    expect(JSON.stringify(timeline)).toBe(before); // puro
    expect(pruneTimeline(timeline, () => true).timeline).toEqual(timeline);
    expect(pruneTimeline(timeline, () => false)).toEqual({
      removed: { effects: 3, behaviors: 0, sequences: 1, build: 2 },
    });
  });

  it('grupo "ao clicar" vazio continua (é um passo do auto-avanço)', () => {
    const tl: Timeline = { main: [{ trigger: 'click', effects: [] }] };
    expect(pruneTimeline(tl, () => false).timeline).toEqual(tl);
  });
});
