/**
 * Núcleo puro do runtime — dono: T07 RUNTIME-CORE (`test/core-*.test.ts`). Este arquivo guarda os
 * testes das REFERÊNCIAS do arquiteto. As partes já implementadas pelo arquiteto (RNG, código de save, `effectiveOverride`,
 * curvas e quadros-chave) são referências: não mude o comportamento sem pedido.
 */
import {
  KNOWN_ANIM_ATTRS,
  NUMERIC_ANIM_ATTRS,
  RENDERED_ANIM_FILTERS,
  countIterationUnits,
  emptySlide,
  evalExpr,
  type Behavior,
  type Keyframe,
  type SaveData,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_BINDINGS,
  applyTimeFilter,
  behaviorProgress,
  compileTimeline,
  createInputRecorder,
  createRng,
  decodeSaveCode,
  effectNaturalDuration,
  effectiveOverride,
  encodeSaveCode,
  keyframeValue,
  replayInput,
  restoreRng,
  sampleTimeline,
  smilEase,
} from '../src/core/index.ts';

const save: SaveData = {
  formatVersion: 1,
  projectId: 'minimal',
  slotId: '1',
  timestamp: '2026-10-12T03:00:00.000Z',
  slideId: 'demo.s257',
  chapterId: 'demo',
  onEnterApplied: true,
  vars: { money: 250, cards: ['CartaA', 'CartaB'], seenIntro: true },
  world: {
    objects: { 'demo.s257/9': { visible: true, chapter: 'demo' } },
    identities: { 'demo:npc-a12': { visible: false } },
  },
  callStack: [{ returnTo: 'demo.s256', callee: 'demo.s257' }],
  history: ['demo.s256', 'demo.s257'],
  visited: ['demo.s256', 'demo.s257'],
  bgm: null,
  playtimeMs: 123456,
};

describe('RNG com semente', () => {
  it('é determinístico e restaurável', () => {
    const a = createRng('partida-1');
    const b = createRng('partida-1');
    const seq = Array.from({ length: 5 }, () => a.int(1, 6));
    expect(Array.from({ length: 5 }, () => b.int(1, 6))).toEqual(seq);
    const snapshot = a.state();
    const x = a.next();
    expect(restoreRng(snapshot).next()).toBe(x);
  });

  it('int é uniforme', () => {
    const r = createRng(42);
    const counts = [0, 0, 0];
    for (let i = 0; i < 30000; i++) (counts[r.int(0, 2)] as number)++;
    for (const c of counts) expect(Math.abs(c - 10000)).toBeLessThan(400);
  });
});

describe('código de save', () => {
  it('ida e volta preserva o save e é curto', () => {
    const code = encodeSaveCode(save);
    expect(code).toMatch(/^NV1\.[A-Za-z0-9_-]+$/);
    expect(decodeSaveCode(`  ${code}\n`, 'minimal')).toEqual(save);
  });

  it('recusa código de OUTRO jogo e código corrompido', () => {
    expect(() => decodeSaveCode(encodeSaveCode(save), 'outrojogo')).toThrow(/outro jogo/);
    expect(() => decodeSaveCode('NV1.@@@', 'minimal')).toThrow();
    expect(() => decodeSaveCode('outra coisa', 'minimal')).toThrow(/não reconhecido/);
  });
});

describe('mundo, curvas e entrada', () => {
  it('override por ObjectId vence o por identidade', () => {
    const world = { objects: { 'a.s1/2': { text: 'x' } }, identities: { npc: { visible: false, text: 'y' } } };
    expect(effectiveOverride(world, 'a.s1/2', 'npc')).toEqual({ visible: false, text: 'x' });
    expect(effectiveOverride(world, 'a.s1/3', 'npc')).toEqual({ visible: false, text: 'y' });
    expect(effectiveOverride(world, 'a.s1/3')).toBeUndefined();
  });

  it('curva SMIL: extremos e simetria', () => {
    expect(smilEase(0, 0.5, 0.5)).toBe(0);
    expect(smilEase(1, 0.5, 0.5)).toBeCloseTo(1);
    expect(smilEase(0.5, 0.5, 0.5)).toBeCloseTo(0.5);
    expect(smilEase(0.3)).toBe(0.3);
  });

  it('cada tecla pertence a UMA ação (Esc só pausa; Backspace/X voltam)', () => {
    const seen = new Map<string, string>();
    for (const [action, b] of Object.entries(DEFAULT_BINDINGS)) {
      for (const k of b.keys) {
        expect(seen.get(k), `${k} em ${seen.get(k)} e ${action}`).toBeUndefined();
        seen.set(k, action);
      }
    }
    expect(seen.get('Escape')).toBe('pause');
    expect(seen.get('Backspace')).toBe('cancel');
  });
});

describe('quadros-chave: $ na fórmula é o VALOR interpolado (não o progresso)', () => {
  // Bounce (entrada 26): ppt_y com fórmula; centro base do alvo em y = 0,6 do slide.
  const pptY = 0.6;
  const evaluate = (expr: string, dollar: number): number =>
    evalExpr(expr, { get: (n) => (n === '$' ? dollar : n === 'ppt_y' ? pptY : undefined) }) as number;
  const fall: Keyframe[] = [
    { t: 0, value: 0.5, fmla: '#ppt_y-sin(pi*$)/3' },
    { t: 1, value: 1 },
  ];

  it('começa 1/3 do slide ACIMA e cai até o repouso (o protótipo invertia)', () => {
    expect(keyframeValue(fall, 0, evaluate)).toBeCloseTo(pptY - 1 / 3);
    expect(keyframeValue(fall, 0.5, evaluate)).toBeCloseTo(pptY - Math.sin(Math.PI * 0.75) / 3);
    expect(keyframeValue(fall, 1, evaluate)).toBeCloseTo(pptY);
    // leitura errada ($ = progresso) começaria no lugar: sin(0) = 0
    expect(keyframeValue(fall, 0, evaluate)).not.toBeCloseTo(pptY);
  });

  it('quiques seguintes (val 0→1, /9) sobem e voltam; sem fórmula = interpolação linear', () => {
    const bounce: Keyframe[] = [
      { t: 0, value: 0, fmla: '#ppt_y-sin(pi*$)/9' },
      { t: 1, value: 1 },
    ];
    expect(keyframeValue(bounce, 0, evaluate)).toBeCloseTo(pptY);
    expect(keyframeValue(bounce, 0.5, evaluate)).toBeCloseTo(pptY - 1 / 9);
    expect(keyframeValue(bounce, 1, evaluate)).toBeCloseTo(pptY);
    const lin: Keyframe[] = [
      { t: 0, value: 0 },
      { t: 0.5, value: 10 },
      { t: 1, value: 0 },
    ];
    expect(keyframeValue(lin, 0.25, evaluate)).toBeCloseTo(5);
    expect(keyframeValue(lin, 0.75, evaluate)).toBeCloseTo(5);
    expect(keyframeValue(lin, 0.75, evaluate, true)).toBe(10);
  });

  it('tmFilter remapeia o progresso por partes (depois de accel/decel)', () => {
    const f: [number, number][] = [
      [0, 0],
      [0.14, 0.36],
      [0.43, 0.73],
      [1, 1],
    ];
    expect(applyTimeFilter(f, 0)).toBe(0);
    expect(applyTimeFilter(f, 0.14)).toBeCloseTo(0.36);
    expect(applyTimeFilter(f, 0.07)).toBeCloseTo(0.18);
    expect(applyTimeFilter(f, 1)).toBe(1);
    expect(applyTimeFilter(undefined, 0.3)).toBe(0.3);
    expect(behaviorProgress(0.5, { accel: 0.5, decel: 0.5, tmFilter: f })).toBeCloseTo(applyTimeFilter(f, 0.5));
  });

  it('duração natural e intervalo do typewriter (28 letras, 250 ms, 10 % → última termina em 925 ms)', () => {
    const D = effectNaturalDuration([
      { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1 },
      { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 250 },
    ]);
    expect(D).toBe(250);
    const letters = countIterationUnits(
      [{ runs: [{ text: 'Abcdefghi j klmn opq rstuvw xyzab', font: 'A', size: 1, color: '#000000' }] }],
      'letter',
    );
    expect((letters - 1) * 0.1 * D + D).toBe(925);
    expect(
      effectNaturalDuration([
        { type: 'animRot', by: 360, delay: 100, dur: 500, repeat: 'indefinite', autoReverse: true },
      ]),
    ).toBe(1100);
  });
});

describe('fonte única da semântica de animação (formato × runtime, Pedido 8 do T04)', () => {
  const BOX = { x: 100, y: 100, w: 100, h: 100 };
  const sampleOf = (behaviors: Behavior[]) => {
    const slide: Slide = {
      ...emptySlide('u.s1'),
      objects: [
        {
          id: 'u.s1/2',
          name: 'A',
          kind: 'shape',
          ...BOX,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#FFFFFF' },
        },
      ],
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [{ target: { object: 'u.s1/2' }, class: 'entr', start: 'with', delay: 0, behaviors }],
          },
        ],
      },
    };
    const tl = compileTimeline(slide, () => null);
    const s = sampleTimeline(tl, 500, { started: new Map([['main:0', 0]]) }, () => BOX, { w: 960, h: 540 });
    return { tl, visual: s.visuals.get('u.s1/2') };
  };
  const effectOf = (filter: string): Behavior => ({
    type: 'animEffect',
    transition: 'in',
    filter,
    delay: 0,
    dur: 1000,
  });

  it('cada filtro de RENDERED_ANIM_FILTERS (menos fade) vira RECORTE; fora da lista cai em esmaecer', () => {
    for (const name of RENDERED_ANIM_FILTERS) {
      const arg = name === 'wipe' ? '(left)' : name === 'fade' ? '' : name === 'barn' ? '(inVertical)' : '(in)';
      const v = sampleOf([effectOf(`${name}${arg}`)]).visual;
      if (name === 'fade') expect(v?.clip ?? null, name).toBeNull();
      else expect(v?.clip, name).toMatch(/^(inset|circle|polygon|ellipse)\(/);
    }
    // filtro que o runtime não desenha: sem recorte (o importador avisa `anim.filterApprox`)
    expect(sampleOf([effectOf('checkerboard(across)')]).visual?.clip ?? null).toBeNull();
  });

  it('atributos NUMERIC_ANIM_ATTRS aceitam expressão; style.visibility é o único não numérico', () => {
    for (const attr of NUMERIC_ANIM_ATTRS) {
      const { tl } = sampleOf([{ type: 'set', attr, to: '#ppt_x*0+0.5', delay: 0, dur: 1, fill: 'hold' }]);
      expect(tl.warnings, attr).toEqual([]);
    }
    const nonNumeric = KNOWN_ANIM_ATTRS.filter((a) => !(NUMERIC_ANIM_ATTRS as readonly string[]).includes(a));
    expect(nonNumeric).toEqual(['style.visibility']);
  });
});

describe('entrada: link de trecho no evento de clique (aditivo, fim da onda 1)', () => {
  it('gravação e replay preservam `link` ({ paragraph, run }) em click e hoverEnter', () => {
    const rec = createInputRecorder('semente');
    rec.push({ type: 'click', object: 'a.s1/2', link: { paragraph: 1, run: 0 }, t: 10 });
    rec.push({ type: 'hoverEnter', object: 'a.s1/2', link: { paragraph: 0, run: 2 }, t: 20 });
    const [frame] = replayInput(rec.recording, [30]);
    expect(frame?.events).toEqual([
      { type: 'click', object: 'a.s1/2', link: { paragraph: 1, run: 0 }, t: 10 },
      { type: 'hoverEnter', object: 'a.s1/2', link: { paragraph: 0, run: 2 }, t: 20 },
    ]);
  });
});

// As regras de T07 (ações, estado, saves, timeline, Morph, entrada) estão em core-actions,
// core-state, core-save, core-timeline, core-morph, core-input e core-realdata.test.ts.
