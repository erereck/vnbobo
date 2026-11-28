/**
 * Camadas RENDER, TEXTO, RUNTIME e PLAYER da checagem de sanidade sobre sondas SINTÉTICAS
 * (o que o player executou), mais a classificação das transições observadas.
 */
import { describe, expect, it } from 'vitest';
import type { Slide } from '@vnbobo/format';
import { analyzeSlide, slideScore, type SlideEvents } from '../src/analyze.ts';
import { expectSlide } from '../src/expect.ts';
import type { StaticProbe, TimelineProbe, TransitionFrame } from '../src/probe-types.ts';
import { classifyFrames, expectedDirection, parseInset, transitionSamples } from '../src/transitions.ts';
import type { Finding } from '../src/types.ts';
import {
  baseSlide,
  fadeIn,
  flyIn,
  image,
  motion,
  probeObject,
  shape,
  staticProbe,
  timelineProbe,
} from './synthetic.ts';

const STAGE = { w: 960, h: 540 };
const noEvents = (): SlideEvents => ({ console: [], requests: [], errors: [] });

function run(
  slide: Slide,
  stat: StaticProbe | null,
  tl: TimelineProbe | null = null,
  events: SlideEvents = noEvents(),
): Finding[] {
  return analyzeSlide({ exp: expectSlide(slide), stat, tl, events, mask: null, mode: 'static', stage: STAGE }).findings;
}

/** Repouso correto do `baseSlide` (forma 2 desenhada; grupo 3 desenhado; foto 4 oculta). */
const goodStatic = (): StaticProbe =>
  staticProbe([
    probeObject('c.s256/2', [100, 50, 200, 100]),
    probeObject('c.s256/3', [0, 0, 200, 200]),
    probeObject('c.s256/4', [100, 0, 100, 100], { drawn: false }),
  ]);

const codes = (f: Finding[]): string[] => f.map((x) => x.code);

describe('render (repouso): DOM × projeto', () => {
  it('slide certo: nenhum achado', () => {
    const s = baseSlide();
    delete s.timeline;
    expect(run(s, goodStatic())).toEqual([]);
  });

  it('não desenhado, desenhado sem dever, fora do lugar, não montado, sobrando no DOM, imagem quebrada', () => {
    const s = baseSlide();
    delete s.timeline;
    const p = goodStatic();
    (p.objects[0] as { drawn: boolean }).drawn = false;
    (p.objects[2] as { drawn: boolean }).drawn = true;
    (p.objects[1] as { rect: number[] }).rect = [30, 0, 200, 200];
    p.extraDom.push('c.s256/77');
    const f = run(s, p);
    expect(f.map((x) => [x.code, x.objectId])).toEqual([
      ['render.objectMissing', 'c.s256/2'],
      ['render.geometry', 'c.s256/3'],
      ['render.objectExtra', 'c.s256/4'],
      ['render.objectExtra', 'c.s256/77'],
    ]);
    const q = goodStatic();
    q.objects.splice(0, 1);
    (q.objects[0] as { img?: unknown }).img = { ok: 0, broken: 1 };
    expect(codes(run(s, q))).toEqual(['render.objectMissing', 'render.imageBroken']);
  });

  it('visibleWhen falso no estado inicial é lógica do jogo (info), não objeto faltando', () => {
    const s = baseSlide();
    delete s.timeline;
    (s.objects[0] as { visibleWhen?: string }).visibleWhen = 'money > 10';
    const p = goodStatic();
    (p.objects[0] as { drawn: boolean; when?: boolean }).drawn = false;
    (p.objects[0] as { when?: boolean }).when = false;
    expect(run(s, p).map((x) => [x.code, x.severity])).toEqual([['render.hiddenByLogic', 'info']]);
  });
});

describe('texto', () => {
  const textSlide = (): Slide => {
    const s = baseSlide();
    delete s.timeline;
    s.objects = [
      shape('c.s256/2', 2, 100, 50, 200, 100, {
        text: {
          insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
          wrap: true,
          autofit: 'none',
          anchor: 't',
          paragraphs: [{ runs: [{ text: 'Olá mundo', font: 'Calibri', size: 18, color: '#000000' }] }],
        },
      }),
      shape('c.s256/5', 5, 100, 200, 200, 60, {
        text: {
          insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
          wrap: true,
          autofit: 'none',
          anchor: 't',
          paragraphs: [{ runs: [{ text: 'Outro', font: 'Calibri', size: 18, color: '#000000' }] }],
        },
      }),
    ];
    return s;
  };
  type TextProbe = NonNullable<StaticProbe['objects'][number]['text']>;
  const text = (content: [number, number, number, number]): TextProbe => ({
    box: [100, 50, 300, 150],
    content,
    lineH: 22,
    nowrap: false,
    family: 'Carlito',
  });

  it('transborda (aviso), cai sobre outro texto (erro), sai do slide (cortado)', () => {
    const s = textSlide();
    const p = (content: [number, number, number, number]): StaticProbe =>
      staticProbe([
        probeObject('c.s256/2', [100, 50, 200, 100], { text: text(content) }),
        probeObject('c.s256/5', [100, 200, 200, 60], {
          text: { ...text([110, 205, 200, 230]), box: [100, 200, 300, 260] },
        }),
      ]);
    expect(run(s, p([110, 55, 290, 140]))).toEqual([]);
    const over = run(s, p([110, 55, 290, 175]));
    expect(over.map((x) => [x.code, x.severity])).toEqual([['text.overflow', 'aviso']]);
    expect(over[0]?.message).toMatch(/25 pt abaixo/);
    const onOther = run(s, p([110, 55, 290, 215]));
    expect(onOther.map((x) => [x.code, x.severity])).toEqual([['text.overflow', 'erro']]);
    expect(onOther[0]?.message).toMatch(/cai sobre o texto de c\.s256\/5/);
    const cut = run(s, p([-40, 55, 290, 140]));
    expect(cut.map((x) => [x.code, x.severity])).toEqual([['text.cut', 'erro']]);
  });

  it('caixa sem pintura: info, aviso se cobre outro desenho; layout herdado (métrica compatível) desce um nível', () => {
    const s = textSlide();
    s.objects.pop();
    (s.objects[0] as { fill: unknown }).fill = { type: 'none' };
    s.objects.push(image('c.s256/7', 7, 100, 160, 200, 60));
    const probe = (withImage: boolean): StaticProbe =>
      staticProbe([
        probeObject('c.s256/2', [100, 50, 200, 100], { text: text([110, 55, 290, 175]) }),
        probeObject('c.s256/7', withImage ? [100, 160, 200, 60] : [600, 400, 50, 50]),
      ]);
    const sev = (f: Finding[]): string[] => f.filter((x) => x.code === 'text.overflow').map((x) => x.severity);
    expect(sev(run(s, probe(false)))).toEqual(['info']);
    expect(sev(run(s, probe(true)))).toEqual(['aviso']);
    // Calibri → substituta de métrica compatível, texto latino e do tamanho do projeto: o original também transborda
    const f = analyzeSlide({
      exp: expectSlide(s),
      stat: probe(true),
      tl: null,
      events: noEvents(),
      mask: null,
      mode: 'static',
      stage: STAGE,
      sameLayoutFonts: new Set(['Calibri']),
    }).findings.filter((x) => x.code === 'text.overflow');
    expect(f.map((x) => x.severity)).toEqual(['info']);
    expect(f[0]?.message).toMatch(/layout herdado/);
  });

  it('fonte que não carregou', () => {
    const p = staticProbe([probeObject('c.s256/2', [100, 50, 200, 100], { text: text([110, 55, 290, 140]) })], {
      fontsFailed: ['Carlito'],
    });
    const s = textSlide();
    s.objects.pop();
    expect(codes(run(s, p))).toEqual(['text.font']);
  });
});

describe('runtime: timeline EXECUTADA × efeitos importados', () => {
  // forma 2 em (100, 50, 200×100): centro (200, 100)
  const one = (effects: NonNullable<Slide['timeline']>): Slide => {
    const s = baseSlide();
    s.timeline = effects;
    return s;
  };

  it('esmaecer executado como esmaecer: nenhum achado', () => {
    const s = one({ main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5, 250, 500)] }] });
    const tl = timelineProbe(750, 20, {
      'c.s256/2': (t) => ({ v: t >= 250 ? 1 : 0, op: t < 250 ? 0 : Math.min(1, (t - 250) / 500), cx: 200, cy: 100 }),
    });
    expect(run(s, goodStatic(), tl)).toEqual([]);
  });

  it('devia esmaecer e MOVEU (animação trocada); nunca apareceu (estado final); nada mudou', () => {
    const s = one({ main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5, 250, 500)] }] });
    const moved = timelineProbe(750, 20, {
      'c.s256/2': (t) => ({ v: t >= 250 ? 1 : 0, cx: t < 250 ? -100 : Math.min(200, -100 + (t - 250) * 0.6), cy: 100 }),
    });
    const f = run(s, goodStatic(), moved);
    expect(codes(f)).toEqual(['anim.channels']);
    expect(f[0]?.message).toMatch(/devia esmaecer; executou .*mover/);
    const never = timelineProbe(750, 20, { 'c.s256/2': () => ({ v: 0, cx: 200, cy: 100 }) });
    expect(codes(run(s, goodStatic(), never))).toEqual(expect.arrayContaining(['anim.endState']));
    const already = timelineProbe(750, 20, { 'c.s256/2': () => ({ v: 1, cx: 200, cy: 100 }) });
    expect(codes(run(s, goodStatic(), already))).toEqual(
      expect.arrayContaining(['anim.startState', 'anim.notExecuted']),
    );
  });

  it('apareceu em outro momento', () => {
    const s = one({ main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5, 250, 500)] }] });
    const late = timelineProbe(2000, 20, {
      'c.s256/2': (t) => ({ v: t >= 1250 ? 1 : 0, op: t < 1250 ? 0 : Math.min(1, (t - 1250) / 500), cx: 200, cy: 100 }),
    });
    const f = run(s, goodStatic(), late);
    expect(codes(f)).toContain('anim.timing');
    expect(codes(f)).toContain('anim.endState');
  });

  it('voar executado como voar; caminho que termina longe; salto no meio', () => {
    const s = one({ main: [{ trigger: 'auto', effects: [flyIn('c.s256/2', 5, 500)] }] });
    const fly = timelineProbe(500, 20, {
      'c.s256/2': (t) => ({ v: t >= 0 ? 1 : 0, cx: Math.min(200, -100 + Math.max(0, t) * 0.6), cy: 100 }),
    });
    expect(run(s, goodStatic(), fly)).toEqual([]);
    const p = one({ main: [{ trigger: 'auto', effects: [motion('c.s256/2', 5, 'M 0 0 L 0.25 0', 0, 1000)] }] });
    // devia andar 240 pt; andou 120
    const short = timelineProbe(1000, 20, {
      'c.s256/2': (t) => ({ v: 1, cx: 200 + Math.min(120, t * 0.12), cy: 100 }),
    });
    expect(codes(run(p, goodStatic(), short))).toEqual(['anim.path']);
    // salto de 200 pt no meio do caminho
    const jump = timelineProbe(1000, 20, {
      'c.s256/2': (t) => ({ v: 1, cx: 200 + (t < 1000 ? t * 0.04 : 40) + (t >= 500 && t < 1000 ? 200 : 0), cy: 100 }),
    });
    expect(codes(run(p, goodStatic(), jump))).toContain('anim.jump');
  });

  it('timeline que não pôde ser sondada vira achado (não inventa nada)', () => {
    const s = one({ main: [{ trigger: 'auto', effects: [fadeIn('c.s256/2', 5)] }] });
    const f = run(s, goodStatic(), {
      ok: false,
      error: 'interno mudou',
      groups: [],
      times: [],
      traces: {},
      clips: [''],
      warnings: [],
    });
    expect(codes(f)).toEqual(['anim.probe']);
  });
});

describe('player: console, rede, erros do jogo', () => {
  it('cada tipo de evento vira um achado (repetidos agrupados)', () => {
    const s = baseSlide();
    delete s.timeline;
    const ev: SlideEvents = {
      console: [
        { type: 'error', text: 'Falhou X' },
        { type: 'error', text: 'Falhou X' },
      ],
      requests: [{ url: 'http://127.0.0.1:1/game/media/abc.webp', status: 404 }],
      errors: ['ação ignorada: goto inexistente'],
    };
    const f = run(s, goodStatic(), null, ev);
    expect(f.map((x) => [x.code, x.message])).toEqual([
      ['player.console', 'error: Falhou X (×2)'],
      ['player.request', 'HTTP 404 /game/media/abc.webp'],
      ['player.errors', 'ação ignorada: goto inexistente'],
    ]);
    expect(codes(run(s, null, null, { ...noEvents(), stillError: 'still > 20000 ms' }))).toEqual(['player.still']);
  });

  it('ordem: severidade primeiro, pixels desempatam', () => {
    const s = baseSlide();
    delete s.timeline;
    const erro = run(s, null, null, { ...noEvents(), stillError: 'x' });
    expect(slideScore(erro, 0.01)).toBeGreaterThan(slideScore([], 0.9));
    expect(slideScore([], 0.5)).toBeGreaterThan(slideScore([], 0.1));
  });
});

describe('transições observadas', () => {
  const frame = (t: number, kids: Partial<TransitionFrame['kids'][number]>[]): TransitionFrame => ({
    t,
    current: 'b',
    kids: kids.map((k) => ({
      id: null,
      slide: true,
      op: 1,
      tf: 'none',
      clip: 'none',
      vis: 'visible',
      bg: 'rgba(0, 0, 0, 0)',
      ...k,
    })),
  });

  it('empurrar para cima: o novo sobe de baixo, o antigo sai por cima', () => {
    const frames = [0, 1, 2, 3].map((i) =>
      frame(i * 16.7, [
        { id: 'a', tf: `matrix(1, 0, 0, 1, 0, ${-120 * i})` },
        { id: 'b', tf: `matrix(1, 0, 0, 1, 0, ${360 - 120 * i})` },
      ]),
    );
    expect(classifyFrames(frames, 'b', 'a')).toMatchObject({ kind: 'push', dir: 'u' });
  });

  it('wipe para a direita (revela da esquerda), esmaecer via preto, morph, flash', () => {
    const wipe = [80, 50, 20].map((q, i) =>
      frame(i * 16.7, [{ id: 'a' }, { id: 'b', clip: `inset(0px ${q}% 0px 0px)` }]),
    );
    expect(classifyFrames(wipe, 'b', 'a')).toMatchObject({ kind: 'wipe', dir: 'r' });
    const black = [0, 1].map((i) =>
      frame(i * 16.7, [
        { id: 'b', op: 0.5 },
        { slide: false, op: 0.6, bg: 'rgb(0, 0, 0)' },
      ]),
    );
    expect(classifyFrames(black, 'b', 'a').kind).toBe('fadeBlack');
    const morph = [0, 1].map((i) => frame(i * 16.7, [{ id: 'b' }, { id: null }]));
    expect(classifyFrames(morph, 'b', 'a').kind).toBe('morph');
    const flash = [0, 1].map((i) =>
      frame(i * 16.7, [{ id: 'b' }, { slide: false, op: 0.8, bg: 'rgb(255, 255, 255)' }]),
    );
    expect(classifyFrames(flash, 'b', 'a').kind).toBe('flash');
    const none = [frame(0, [{ id: 'b' }])];
    expect(classifyFrames(none, 'b', 'a')).toMatchObject({ kind: 'cut', ms: null });
  });

  it('sentido esperado = sentido do MOVIMENTO; amostras por tipo', () => {
    expect(expectedDirection({ type: 'push', dir: 'u' })).toBe('u');
    expect(expectedDirection({ type: 'wipe' })).toBe('l');
    expect(expectedDirection({ type: 'split', dir: 'in' })).toBe('in');
    expect(expectedDirection({ type: 'fade' })).toBeUndefined();
    expect(parseInset('inset(0px 12.5% 0px 0px)')).toEqual([0, 12.5, 0, 0]);
    const a = baseSlide();
    const b = { ...baseSlide(), id: 'c.s257' };
    const c = { ...baseSlide(), id: 'c.s258', transition: { type: 'fade' as const, ms: 300 } };
    const samples = transitionSamples([{ format: 'novelo/1', chapter: 'c', section: 'x', slides: [a, b, c] }], 1);
    expect(samples.map((x) => [x.key, x.from.id, x.to.id])).toEqual([
      ['push|u|', 'c.s256', 'c.s257'],
      ['fade||', 'c.s257', 'c.s258'],
    ]);
  });
});
