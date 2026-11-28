/**
 * T07 — timeline (FORMATO §7): as 7 primitivas, iterate (typewriter), repetição/ida-e-volta,
 * accel/decel/tmFilter, `fill` padrão, `cmd`, composição, visibilidade do mundo e o relógio
 * do slide (passos de `afterMs`, toque, sequências interativas). Tudo em Node, sem DOM.
 *
 * Os números do Bounce são os do PRESET do PowerPoint (entrada 26), não conteúdo de jogo.
 */
import {
  type Behavior,
  type EffectGroup,
  type Keyframe,
  type Rect,
  type SectionFile,
  type Slide,
  type TimeFilter,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import section from '../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import {
  applyTimeFilter,
  compileTimeline,
  createSlideClock,
  sampleTimeline,
  smilEase,
  type SampleOptions,
  type SampledVisual,
  type TriggerState,
} from '../src/core/index.ts';
import { effect, shape, slideWith, textShape } from './core-support.ts';

const STAGE = { w: 960, h: 540 };
/** Caixa base: centro (480, 324) pt = (0,5; 0,6) do slide; 100 × 100 pt. */
const BOX: Rect = { x: 430, y: 274, w: 100, h: 100 };
const geo = (key: string): Rect => {
  const m = /#l(\d+)$/.exec(key);
  return m ? { x: 100 + 10 * Number(m[1]), y: 100, w: 10, h: 20 } : BOX;
};
const startedAt = (entries: Record<string, number>): TriggerState => ({ started: new Map(Object.entries(entries)) });
const AUTO = startedAt({ 'main:0': 0 });
const noParts = (): null => null;

function timelineSlide(groups: EffectGroup[], extra: Partial<Slide> = {}): Slide {
  return slideWith('t.s1', [shape('t.s1/2'), textShape('t.s1/3', 'ab cd')], { timeline: { main: groups }, ...extra });
}

function sampleAt(slide: Slide, t: number, triggers: TriggerState = AUTO, key = 't.s1/2'): SampledVisual {
  return samplerOf(slide, triggers, key)(t);
}

/** Amostrador com a timeline compilada UMA vez (varreduras finas). */
function samplerOf(slide: Slide, triggers: TriggerState = AUTO, key = 't.s1/2'): (t: number) => SampledVisual {
  const tl = compileTimeline(slide, noParts);
  return (t) => {
    const v = sampleTimeline(tl, t, triggers, geo, STAGE).visuals.get(key);
    if (!v) throw new Error(`sem visual para ${key}`);
    return v;
  };
}

const set = (to: string, delay = 0): Behavior => ({
  type: 'set',
  attr: 'style.visibility',
  to,
  delay,
  dur: 1,
  fill: 'hold',
});

describe('typewriter (iterate letter, fraction 0.1)', () => {
  const demo = (section as unknown as SectionFile).slides.find((s) => s.id === 'demo.s257') as Slide;

  it('usa iterationUnits: nº de letras visíveis por instante = regra do protótipo (letra i em t ≥ i × 10 ms)', () => {
    const tl = compileTimeline(demo, noParts);
    const letters = tl.targets.filter((k) => k.includes('#l'));
    expect(letters).toHaveLength(37); // "Ana: Isto é uma fala de teste.\nSegunda linha." sem espaços nem \n
    expect(tl.targets).toContain('demo.s257/5#bg'); // build.animBg
    expect(tl.autoEnd).toBe(36 * 10 + 100);
    for (const t of [0, 5, 10, 95, 350, 359, 360, 1000]) {
      const vis = sampleTimeline(tl, t, AUTO, geo, STAGE).visuals;
      const visible = letters.filter((k) => vis.get(k)?.visible === true).length;
      expect(visible, `t=${t}`).toBe(Math.min(37, Math.floor(t / 10) + 1));
      expect(letters.filter((k) => vis.get(k)?.visible === false)).toHaveLength(37 - visible);
    }
    // Zoom: a letra cresce de 0 a 100 % em 100 ms a partir do seu instante
    const v = sampleTimeline(tl, 350, AUTO, geo, STAGE).visuals;
    expect(v.get('demo.s257/5#l30')?.sx).toBeCloseTo(0.5);
    expect(v.get('demo.s257/5#l35')?.sx).toBeCloseTo(0);
    expect(v.get('demo.s257/5#l0')?.sx).toBeCloseTo(1);
    expect(v.get('demo.s257/5#bg')).toMatchObject({ visible: true, sx: 1, sy: 1 });
  });

  it('contagem do renderer (TextPartCounts) prevalece quando o alvo é o objeto inteiro', () => {
    const tl = compileTimeline(demo, (id) => (id === 'demo.s257/5' ? { letters: 5, words: 2, paragraphs: 1 } : null));
    expect(tl.targets.filter((k) => k.includes('#l'))).toHaveLength(5);
  });

  it('backwards inverte a ordem; word usa palavras; parágrafos limitam as partes', () => {
    const s = slideWith('t.s1', [textShape('t.s1/3', 'ab cd\nef')], {
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [
              effect('t.s1/3', [set('visible')], {
                iterate: { type: 'letter', interval: { ms: 100 }, backwards: true },
              }),
            ],
          },
        ],
      },
    });
    const tl = compileTimeline(s, noParts);
    const v = sampleTimeline(tl, 100, AUTO, geo, STAGE).visuals;
    expect(['#l0', '#l1', '#l2', '#l3', '#l4', '#l5'].map((k) => v.get(`t.s1/3${k}`)?.visible)).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
    ]);
    const w = slideWith('t.s1', [textShape('t.s1/3', 'ab cd\nef')], {
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [
              effect('t.s1/3', [set('visible')], {
                target: { object: 't.s1/3', paragraphs: [1, 1] },
                iterate: { type: 'word', interval: { ms: 50 } },
              }),
            ],
          },
        ],
      },
    });
    expect(compileTimeline(w, noParts).targets).toEqual(['t.s1/3#w2']);
    const p = slideWith('t.s1', [textShape('t.s1/3', 'a\nb\nc')], {
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [effect('t.s1/3', [set('visible')], { target: { object: 't.s1/3', paragraphs: [0, 1] } })],
          },
        ],
      },
    });
    expect(compileTimeline(p, noParts).targets).toEqual(['t.s1/3#p0', 't.s1/3#p1']);
  });

  it('animBg acompanha só a iteração por letra/palavra (build por parágrafo não anima o fundo)', () => {
    const fade = (paragraph: number, delay: number) =>
      effect('t.s1/3', [set('visible'), { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 500 }], {
        target: { object: 't.s1/3', paragraphs: [paragraph, paragraph] },
        delay,
      });
    const byParagraph = slideWith('t.s1', [textShape('t.s1/3', 'um\ndois')], {
      timeline: {
        main: [{ trigger: 'auto', effects: [fade(0, 0), fade(1, 1000)] }],
        build: { 't.s1/3': { animBg: true } },
      },
    });
    const tl = compileTimeline(byParagraph, noParts);
    expect(tl.targets).toEqual(['t.s1/3#p0', 't.s1/3#p1']); // nenhuma contribuição na chave #bg
    // antes: o fundo voltava a 0,2 de opacidade em t = 1100 (piscava a cada parágrafo)
    expect(sampleTimeline(tl, 1100, AUTO, geo, STAGE).visuals.get('t.s1/3#bg')).toBeUndefined();
    const byLetter = slideWith('t.s1', [textShape('t.s1/3', 'um\ndois')], {
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [effect('t.s1/3', [set('visible')], { iterate: { type: 'letter', interval: { ms: 10 } } })],
          },
        ],
        build: { 't.s1/3': { animBg: true } },
      },
    });
    expect(compileTimeline(byLetter, noParts).targets).toContain('t.s1/3#bg');
  });
});

describe('Bounce (entrada 26): $ na fórmula é o VALOR interpolado', () => {
  const TF_X: TimeFilter = [
    [0, 0],
    [0.14, 0.36],
    [0.43, 0.73],
    [0.71, 0.91],
    [1, 1],
  ];
  const TF_Y1: TimeFilter = [
    [0, 0],
    [0.25, 0.07],
    [0.5, 0.2],
    [0.75, 0.467],
    [1, 1],
  ];
  const TF_Y: TimeFilter = [
    [0, 0],
    [0.125, 0.2665],
    [0.25, 0.4],
    [0.375, 0.465],
    [0.5, 0.5],
    [0.625, 0.535],
    [0.75, 0.6],
    [0.875, 0.7335],
    [1, 1],
  ];
  const seg = (delay: number, dur: number, div: number, tmFilter: TimeFilter, start = 0): Behavior => ({
    type: 'anim',
    attr: 'ppt_y',
    calc: 'lin',
    valueType: 'num',
    delay,
    dur,
    tmFilter,
    keyframes: [
      { t: 0, value: start, fmla: `#ppt_y-sin(pi*$)/${div}` },
      { t: 1, value: 1 },
    ] satisfies Keyframe[],
  });
  const squash = (delay: number, dur: number, y: number, decel?: number): Behavior => ({
    type: 'animScale',
    delay,
    dur,
    to: [1, y],
    ...(decel ? { decel } : {}),
  });
  const bounce = timelineSlide([
    {
      trigger: 'auto',
      effects: [
        effect('t.s1/2', [
          set('visible'),
          { type: 'animEffect', transition: 'in', filter: 'wipe(down)', delay: 0, dur: 580 },
          {
            type: 'anim',
            attr: 'ppt_x',
            calc: 'lin',
            valueType: 'num',
            delay: 0,
            dur: 1822,
            tmFilter: TF_X,
            keyframes: [
              { t: 0, value: '#ppt_x-0.25' },
              { t: 1, value: '#ppt_x' },
            ],
          },
          seg(0, 664, 3, TF_Y1, 0.5),
          seg(664, 664, 9, TF_Y),
          seg(1324, 332, 27, TF_Y),
          seg(1656, 164, 81, TF_Y),
          squash(650, 26, 0.6),
          squash(676, 166, 1, 0.5),
        ]),
      ],
    },
  ]);
  const y = (t: number): number => sampleAt(bounce, t).ty / 540 + 0.6;

  it('começa 1/3 do slide ACIMA (o protótipo começava no lugar) e quica em 1/9, 1/27, 1/81', () => {
    expect(sampleAt(bounce, 0).ty).toBeCloseTo(-180); // 0,6 − sin(π·0,5)/3 → −1/3 de 540 pt
    expect(y(332)).toBeCloseTo(0.6 - Math.sin(Math.PI * (0.5 + 0.5 * applyTimeFilter(TF_Y1, 0.5))) / 3);
    expect(sampleAt(bounce, 664).ty).toBeCloseTo(0); // chão
    expect(sampleAt(bounce, 664 + 332).ty).toBeCloseTo(-60); // topo do 2º quique: 1/9
    expect(sampleAt(bounce, 1324 + 166).ty).toBeCloseTo(-20); // 1/27
    expect(sampleAt(bounce, 1656 + 82).ty).toBeCloseTo(-540 / 81); // 1/81
    expect(sampleAt(bounce, 1822)).toMatchObject({ tx: 0, ty: 0, sx: 1, sy: 1, visible: true, clip: null });
  });

  it('ppt_x com tmFilter, wipe e achatamento nos instantes chave', () => {
    const p = 332 / 1822;
    expect(sampleAt(bounce, 332).tx).toBeCloseTo((0.25 + 0.25 * applyTimeFilter(TF_X, p) - 0.5) * 960);
    // wipe(down): a revelação começa EMBAIXO (o protótipo começava em cima)
    expect(sampleAt(bounce, 0)).toMatchObject({ tx: -240, visible: true, clip: 'inset(100.000% 0% 0% 0%)' });
    expect(sampleAt(bounce, 290).clip).toBe('inset(50.000% 0% 0% 0%)');
    expect(sampleAt(bounce, 663).sy).toBeCloseTo(0.8); // animScale to [1, 0,6] na metade
    expect(sampleAt(bounce, 663).sx).toBeCloseTo(1);
  });

  it('achatamento contínuo: o `to [1, 1]` (sem fill) parte do 0,6 congelado do anterior', () => {
    expect(sampleAt(bounce, 676).sy).toBeCloseTo(0.6);
    expect(sampleAt(bounce, 680).sy).toBeGreaterThan(0.6);
    expect(sampleAt(bounce, 680).sy).toBeLessThan(0.7);
    const at = samplerOf(bounce);
    for (let t = 0; t < 2000; t++) expect(Math.abs(at(t + 1).sy - at(t).sy), `t=${t}`).toBeLessThan(0.05);
  });
});

describe('Bounce (saída 26): comportamentos sem fill congelados até o fim do efeito; ppt_* sem # = valor atual', () => {
  // números do PRESET do PowerPoint (saída 26), não conteúdo de jogo
  const curve = (pts: number[]): TimeFilter => {
    const out: TimeFilter = [];
    for (let i = 0; i < pts.length; i += 2) out.push([pts[i] as number, pts[i + 1] as number]);
    return out;
  };
  const TF_X = curve([0, 0, 0.14, 0.31, 0.43, 0.73, 0.71, 0.91, 1, 1]);
  const TF_Y1 = curve([0, 0, 0.25, 0.07, 0.5, 0.2, 0.75, 0.467, 1, 1]);
  const TF_Y = curve([
    0, 0, 0.125, 0.2665, 0.25, 0.4, 0.375, 0.465, 0.5, 0.5, 0.625, 0.535, 0.75, 0.6, 0.875, 0.7335, 1, 1,
  ]);
  const anim = (
    attr: string,
    delay: number,
    dur: number,
    values: string[],
    ts: number[],
    extra: Partial<Behavior> = {},
  ) =>
    ({
      type: 'anim',
      attr,
      calc: 'lin',
      valueType: 'num',
      delay,
      dur,
      keyframes: values.map((value, i) => ({ t: ts[i] as number, value })),
      ...extra,
    }) as Behavior;
  const tenths = Array.from({ length: 11 }, (_, i) => i / 10);
  const hop = (delay: number, dur: number, peak: number[]) =>
    anim(
      'ppt_y',
      delay,
      dur,
      [0, ...peak, ...[...peak].reverse().slice(1), 0].map((d) => (d ? `ppt_y-${d}` : 'ppt_y')),
      tenths,
      { tmFilter: TF_Y },
    );
  const squash = (delay: number, dur: number, y: number, decel?: number): Behavior => ({
    type: 'animScale',
    delay,
    dur,
    to: [1, y],
    ...(decel ? { decel } : {}),
  });
  const exit = timelineSlide([
    {
      trigger: 'auto',
      effects: [
        effect(
          't.s1/2',
          [
            { type: 'animEffect', transition: 'out', filter: 'wipe(down)', delay: 1820, dur: 180, accel: 0.5 },
            anim('ppt_x', 0, 1822, ['ppt_x', '#ppt_x+0.25'], [0, 1], { tmFilter: TF_X }),
            anim('ppt_x', 1822, 178, ['ppt_x', 'ppt_x'], [0, 1]),
            anim(
              'ppt_y',
              0,
              664,
              [
                'ppt_y',
                ...['.026', '.052', '.078', '.103', '.151', '.196', '.236', '.270', '.297', '.317', '.329', '.333'].map(
                  (d) => `ppt_y+${d}`,
                ),
              ],
              [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
              { tmFilter: TF_Y1 },
            ),
            hop(664, 664, [0.034, 0.065, 0.09, 0.106, 0.111]),
            hop(1324, 332, [0.011, 0.022, 0.03, 0.035, 0.037]),
            hop(1656, 164, [0.004, 0.007, 0.01, 0.012, 0.0123]),
            anim('ppt_y', 1820, 180, ['ppt_y', 'ppt_y+ppt_h'], [0, 1], { accel: 0.5 }),
            squash(620, 26, 0.6),
            squash(646, 166, 1, 0.5),
            squash(1312, 26, 0.8),
            squash(1338, 166, 1, 0.5),
            squash(1642, 26, 0.9),
            squash(1668, 166, 1, 0.5),
            squash(1808, 26, 0.95),
            squash(1834, 166, 1, 0.5),
            set('hidden', 1999),
          ],
          { class: 'exit', presetId: 26 },
        ),
      ],
    },
  ]);
  const FLOOR = 0.333 * 540; // a queda inicial: 1/3 do slide abaixo

  it('cai 1/3 do slide, quica A PARTIR DO CHÃO e anda 0,25 do slide para a direita, sem saltos', () => {
    expect(sampleAt(exit, 0)).toMatchObject({ tx: 0, ty: 0, sy: 1 });
    expect(sampleAt(exit, 664).ty).toBeCloseTo(FLOOR); // chão
    expect(sampleAt(exit, 664 + 332).ty).toBeCloseTo(FLOOR - 0.111 * 540); // topo do 1º quique, a partir do chão
    expect(sampleAt(exit, 1324 + 166).ty).toBeCloseTo(FLOOR - 0.037 * 540);
    expect(sampleAt(exit, 1820)).toMatchObject({ ty: expect.closeTo(FLOOR, 6), visible: null });
    // o `ppt_x` → `ppt_x` final só MANTÉM o deslocamento (sem # = valor atual)
    for (const t of [1822, 1900, 1998]) expect(sampleAt(exit, t).tx, `t=${t}`).toBeCloseTo(240);
    const at = samplerOf(exit);
    for (let t = 0; t < 1999; t++) {
      const a = at(t);
      const b = at(t + 1);
      expect(Math.max(Math.abs(b.tx - a.tx), Math.abs(b.ty - a.ty)), `t=${t}`).toBeLessThan(2);
      expect(Math.abs(b.sy - a.sy), `t=${t}`).toBeLessThan(0.05);
    }
    expect(sampleAt(exit, 2000).visible).toBe(false);
  });

  it('afunda no chão: o wipe(down) da saída esconde a faixa de BAIXO e a borda visível fica parada', () => {
    const bottomEdge = (t: number): number => {
      const v = sampleAt(exit, t);
      const m = /^inset\(([\d.]+)% ([\d.]+)% ([\d.]+)% ([\d.]+)%\)$/.exec(v.clip ?? '');
      if (!m) throw new Error(`recorte inesperado em ${t}: ${v.clip}`);
      expect(Number(m[1]), `topo em ${t}`).toBe(0);
      return BOX.y + v.ty + BOX.h * (1 - Number(m[3]) / 100);
    };
    expect(sampleAt(exit, 1819).clip).toBeNull();
    for (const t of [1820, 1850, 1910, 1960, 1998])
      expect(bottomEdge(t), `t=${t}`).toBeCloseTo(BOX.y + FLOOR + BOX.h, 1);
    expect(sampleAt(exit, 1910).ty).toBeGreaterThan(FLOOR + 20); // e o objeto desce enquanto isso
  });
});

describe('primitivas em instantes chave', () => {
  it('Fly In (ppt_x de "0-#ppt_w/2" a "#ppt_x") com decel; fica no lugar (fill hold)', () => {
    const fly = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect('t.s1/2', [
            set('visible'),
            {
              type: 'anim',
              attr: 'ppt_x',
              delay: 0,
              dur: 500,
              decel: 0.5,
              fill: 'hold',
              keyframes: [
                { t: 0, value: '0-#ppt_w/2' },
                { t: 1, value: '#ppt_x' },
              ],
            },
            {
              type: 'anim',
              attr: 'ppt_y',
              delay: 0,
              dur: 500,
              fill: 'hold',
              keyframes: [
                { t: 0, value: '#ppt_y' },
                { t: 1, value: '#ppt_y' },
              ],
            },
          ]),
        ],
      },
    ]);
    const w = 100 / 960;
    const from = 0 - w / 2;
    expect(sampleAt(fly, 0).tx).toBeCloseTo((from - 0.5) * 960); // fora da tela, à esquerda
    expect(sampleAt(fly, 250).tx).toBeCloseTo((from + (0.5 - from) * smilEase(0.5, 0, 0.5) - 0.5) * 960);
    expect(sampleAt(fly, 500).tx).toBeCloseTo(0);
    expect(sampleAt(fly, 5000)).toMatchObject({ tx: expect.closeTo(0, 9), ty: expect.closeTo(0, 9), visible: true });
  });

  it('Spin (animRot by 360) com repeat e indefinido', () => {
    const spin = (repeat: number | 'indefinite') =>
      timelineSlide([
        {
          trigger: 'auto',
          effects: [
            effect('t.s1/2', [{ type: 'animRot', by: 360, delay: 0, dur: 2000, fill: 'hold' }], {
              class: 'emph',
              repeat,
            }),
          ],
        },
      ]);
    expect(sampleAt(spin(2), 500).rot).toBeCloseTo(90);
    expect(sampleAt(spin(2), 2500).rot).toBeCloseTo(90); // 2ª volta
    expect(sampleAt(spin(2), 9000).rot).toBeCloseTo(360); // fim (hold)
    expect(sampleAt(spin(2), 9000).visible).toBeNull(); // ênfase: começa visível (base)
    const inf = compileTimeline(spin('indefinite'), noParts);
    expect(inf.hasInfinite).toBe(true);
    expect(inf.autoEnd).toBe(0);
    expect(sampleTimeline(inf, 61_000, AUTO, geo, STAGE).visuals.get('t.s1/2')?.rot).toBeCloseTo(180);
  });

  it('Fade in/out e Circle (filtros): opacidade/recorte só enquanto ativos; exit some no fim', () => {
    const fadeIn = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect('t.s1/2', [
            set('visible'),
            { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 500 },
          ]),
        ],
      },
    ]);
    expect(sampleAt(fadeIn, 250)).toMatchObject({ opacity: 0.5, visible: true, clip: null });
    expect(sampleAt(fadeIn, 600)).toMatchObject({ opacity: 1, visible: true });
    const fadeOut = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect(
            't.s1/2',
            [{ type: 'animEffect', transition: 'out', filter: 'fade', delay: 0, dur: 500 }, set('hidden', 499)],
            { class: 'exit' },
          ),
        ],
      },
    ]);
    expect(sampleAt(fadeOut, 250)).toMatchObject({ opacity: 0.5, visible: null });
    expect(sampleAt(fadeOut, 600)).toMatchObject({ opacity: 1, visible: false });
    const circle = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect('t.s1/2', [{ type: 'animEffect', transition: 'in', filter: 'circle(in)', delay: 0, dur: 400 }]),
        ],
      },
    ]);
    expect(sampleAt(circle, 200).clip).toBe('circle(37.500% at 50% 50%)');
  });

  /** Faixa VISÍVEL (em % da caixa) de um `inset(topo direita base esquerda)`. */
  const visibleBand = (clip: string | null): { x0: number; x1: number; y0: number; y1: number } => {
    const m = /^inset\(([\d.]+)% ([\d.]+)% ([\d.]+)% ([\d.]+)%\)$/.exec(clip ?? '');
    if (!m) throw new Error(`recorte inesperado: ${clip}`);
    const [top, right, bottom, left] = m.slice(1).map(Number) as [number, number, number, number];
    return { x0: left, x1: 100 - right, y0: top, y1: 100 - bottom };
  };

  it('Wipe "Da esquerda" (entrada 22, subtype 8 = wipe(left)) num texto: com 20 % só os 20 % da ESQUERDA', () => {
    // o caso dos dados: caixa de texto larga revelada da esquerda para a direita em 500 ms
    const wipe = (filter: string, transition: 'in' | 'out' = 'in') =>
      slideWith('t.s1', [textShape('t.s1/3', 'uma fala revelada')], {
        timeline: {
          main: [
            {
              trigger: 'auto',
              effects: [
                effect(
                  't.s1/3',
                  transition === 'in'
                    ? [set('visible'), { type: 'animEffect', transition, filter, delay: 0, dur: 500 }]
                    : [{ type: 'animEffect', transition, filter, delay: 0, dur: 500 }, set('hidden', 499)],
                  { presetId: 22, presetSubtype: 8, ...(transition === 'out' ? { class: 'exit' as const } : {}) },
                ),
              ],
            },
          ],
        },
      });
    const at = (filter: string, t: number, transition: 'in' | 'out' = 'in') =>
      sampleAt(wipe(filter, transition), t, AUTO, 't.s1/3');
    expect(at('wipe(left)', 100)).toMatchObject({ visible: true, clip: 'inset(0% 80.000% 0% 0%)' });
    expect(visibleBand(at('wipe(left)', 100).clip)).toEqual({ x0: 0, x1: 20, y0: 0, y1: 100 });
    expect(visibleBand(at('wipe(left)', 250).clip)).toEqual({ x0: 0, x1: 50, y0: 0, y1: 100 });
    expect(at('wipe(left)', 500)).toMatchObject({ visible: true, clip: null }); // terminado: inteiro
    // os outros lados seguem a mesma convenção (o lado nomeado aparece primeiro)
    expect(visibleBand(at('wipe(right)', 100).clip)).toEqual({ x0: 80, x1: 100, y0: 0, y1: 100 });
    expect(visibleBand(at('wipe(down)', 100).clip)).toEqual({ x0: 0, x1: 100, y0: 80, y1: 100 });
    expect(visibleBand(at('wipe(up)', 100).clip)).toEqual({ x0: 0, x1: 100, y0: 0, y1: 20 });
    // saída: a borda anda no MESMO sentido da entrada — o lado nomeado SOME primeiro (com 20 %
    // da saída, os 20 % da esquerda já sumiram); no fim, oculto
    expect(visibleBand(at('wipe(left)', 100, 'out').clip)).toEqual({ x0: 20, x1: 100, y0: 0, y1: 100 });
    expect(visibleBand(at('wipe(right)', 100, 'out').clip)).toEqual({ x0: 0, x1: 80, y0: 0, y1: 100 });
    expect(visibleBand(at('wipe(down)', 100, 'out').clip)).toEqual({ x0: 0, x1: 100, y0: 0, y1: 80 });
    expect(visibleBand(at('wipe(up)', 100, 'out').clip)).toEqual({ x0: 0, x1: 100, y0: 20, y1: 100 });
    expect(at('wipe(left)', 600, 'out')).toMatchObject({ visible: false, clip: null });
  });

  it('animMotion percorre o caminho por comprimento de arco (em pt) e aceita expoentes e E final', () => {
    const motion = (path: string) =>
      timelineSlide([
        {
          trigger: 'auto',
          effects: [
            effect('t.s1/2', [{ type: 'animMotion', path, origin: 'layout', delay: 0, dur: 1000, fill: 'hold' }], {
              class: 'path',
            }),
          ],
        },
      ]);
    const m = motion('M 0 0 L 0.25 0 L 0.25 0.5 E');
    // 240 pt + 270 pt = 510 pt; metade = 255 pt → 15 pt depois da curva
    expect(sampleAt(m, 500)).toMatchObject({ tx: expect.closeTo(240, 6), ty: expect.closeTo(15, 6) });
    expect(sampleAt(m, 1000)).toMatchObject({ tx: expect.closeTo(240, 6), ty: expect.closeTo(270, 6) });
    expect(sampleAt(m, 3000).ty).toBeCloseTo(270); // hold
    const e = motion('M 1.66667E-6 7.40741E-7 L 1.66667E-6 0.01389 E');
    expect(sampleAt(e, 1000).ty).toBeCloseTo(0.01389 * 540);
    const curve = motion('M 0 0 C 0.1 0 0.2 0 0.3 0');
    expect(sampleAt(curve, 500).tx).toBeCloseTo(0.15 * 960, 1);
    // dois subcaminhos: o salto do 2º `M` não é percorrido nem conta (comprimento = 0,1 + 0,1)
    const two = motion('M 0 0 L 0.1 0 M 0.5 0 L 0.6 0');
    expect(sampleAt(two, 0).tx).toBeCloseTo(0);
    expect(sampleAt(two, 250).tx).toBeCloseTo(0.05 * 960); // metade do 1º subcaminho
    expect(sampleAt(two, 750).tx).toBeCloseTo(0.55 * 960); // metade do 2º
    expect(sampleAt(two, 1000).tx).toBeCloseTo(0.6 * 960);
    expect(compileTimeline(motion('M 0 0 Q 1 1'), noParts).warnings.join()).toMatch(/caminho de movimento inválido/);
  });

  it('animScale by multiplica (Pulse com ida e volta) e set de opacidade substitui', () => {
    const pulse = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect(
            't.s1/2',
            [
              { type: 'animScale', by: [1.1, 1.1], delay: 0, dur: 250, autoReverse: true, fill: 'hold' },
              { type: 'set', attr: 'style.opacity', to: '0.5', delay: 0, dur: 600, fill: 'remove' },
            ],
            { class: 'emph' },
          ),
        ],
      },
    ]);
    expect(sampleAt(pulse, 250)).toMatchObject({ sx: expect.closeTo(1.1, 6), opacity: 0.5 });
    expect(sampleAt(pulse, 375).sx).toBeCloseTo(1.05);
    expect(sampleAt(pulse, 700)).toMatchObject({ sx: 1, opacity: 1 });
  });
});

describe('fill, composição e comandos', () => {
  const by = (fill?: 'hold' | 'remove'): Behavior => ({
    type: 'anim',
    attr: 'ppt_x',
    by: 0.1,
    delay: 0,
    dur: 100,
    ...(fill ? { fill } : {}),
  });

  it('fill ausente no comportamento: congelado até o fim do EFEITO, e então sai; efeito = hold', () => {
    // um 2º comportamento (opacidade até 300 ms) faz o efeito durar mais que o `by`
    const longer: Behavior = { type: 'set', attr: 'style.opacity', to: '1', delay: 0, dur: 300, fill: 'hold' };
    const g = (b: Behavior, effectFill?: 'remove') =>
      timelineSlide([
        {
          trigger: 'auto',
          effects: [effect('t.s1/2', [b, longer], { class: 'emph', ...(effectFill ? { fill: effectFill } : {}) })],
        },
      ]);
    const removeFill: Behavior = { ...by(), fill: 'remove' };
    expect(sampleAt(g(by()), 50).tx).toBeCloseTo(48);
    expect(sampleAt(g(by()), 200).tx).toBeCloseTo(96); // sem fill: congelado enquanto o efeito dura
    expect(sampleAt(g(by()), 300).tx).toBe(0); // efeito terminou: sai (volta ao valor de baixo)
    expect(sampleAt(g(removeFill), 200).tx).toBe(0); // `remove` explícito: sai no fim do próprio comportamento
    expect(sampleAt(g(by('hold')), 400).tx).toBeCloseTo(96); // hold mantém depois do efeito
    expect(sampleAt(g(by('hold'), 'remove'), 400).tx).toBe(0); // efeito remove derruba tudo
    // efeito de um comportamento só: termina junto com ele
    const alone = timelineSlide([{ trigger: 'auto', effects: [effect('t.s1/2', [by()], { class: 'emph' })] }]);
    expect(sampleAt(alone, 200).tx).toBe(0);
  });

  it('ppt_* SEM # = valor atual do canal (a saída parte de onde o objeto está); #ppt_* = base', () => {
    const exit = (from: string, to: string): Slide =>
      timelineSlide([
        {
          trigger: 'auto',
          effects: [
            effect(
              't.s1/2',
              [{ type: 'anim', attr: 'ppt_x', from: '#ppt_x+0.1', to: '#ppt_x+0.1', delay: 0, dur: 100, fill: 'hold' }],
              { class: 'emph' },
            ),
            effect(
              't.s1/2',
              [
                {
                  type: 'anim',
                  attr: 'ppt_x',
                  calc: 'lin',
                  valueType: 'num',
                  delay: 0,
                  dur: 200,
                  keyframes: [
                    { t: 0, value: from },
                    { t: 1, value: to },
                  ],
                },
                { type: 'anim', attr: 'ppt_y', from: 'ppt_y', to: 'ppt_y+ppt_h', delay: 0, dur: 200 },
                set('hidden', 199),
              ],
              { class: 'exit', delay: 200 },
            ),
          ],
        },
      ]);
    // sem #: parte do lugar atual (+96 pt) — sem salto — e anda mais 0,2 do slide
    const bare = exit('ppt_x', 'ppt_x+0.2');
    expect(sampleAt(bare, 199).tx).toBeCloseTo(96);
    expect(sampleAt(bare, 200).tx).toBeCloseTo(96);
    expect(sampleAt(bare, 300).tx).toBeCloseTo(96 + 96);
    // ppt_h sem # em OUTRO canal (y) = a base: cai a própria altura (100 pt)
    expect(sampleAt(bare, 300).ty).toBeCloseTo(50);
    // com #: a base — o mesmo efeito volta ao lugar original
    const hash = exit('#ppt_x', '#ppt_x+0.2');
    expect(sampleAt(hash, 200).tx).toBeCloseTo(0);
    expect(sampleAt(hash, 300).tx).toBeCloseTo(96);
  });

  it('dois caminhos de movimento encadeados: o 2º SUBSTITUI o 1º (sem salto; fim = fim do 2º)', () => {
    // como o PowerPoint grava: o 2º caminho começa onde o 1º terminou, relativo à posição original
    const path = (p: string, delay: number, extra: Partial<Behavior> = {}) =>
      effect(
        't.s1/2',
        [
          {
            type: 'animMotion',
            path: p,
            origin: 'layout',
            delay: 0,
            dur: delay ? 250 : 1000,
            fill: 'hold',
            ...extra,
          } as Behavior,
        ],
        { class: 'path', delay },
      );
    const chained = timelineSlide([
      { trigger: 'auto', effects: [path('M 0 0 L 0.25 0', 0), path('M 0.25 0 L 0.25 0.3', 1000)] },
    ]);
    expect(sampleAt(chained, 999.9).tx).toBeCloseTo(240, 0);
    expect(sampleAt(chained, 1000)).toMatchObject({ tx: expect.closeTo(240, 6), ty: expect.closeTo(0, 6) });
    expect(sampleAt(chained, 1125)).toMatchObject({ tx: expect.closeTo(240, 6), ty: expect.closeTo(81, 6) });
    expect(sampleAt(chained, 5000)).toMatchObject({ tx: expect.closeTo(240, 6), ty: expect.closeTo(162, 6) });
    const at = samplerOf(chained);
    for (let t = 0; t <= 1300; t += 5) {
      const a = at(t);
      const b = at(t + 5);
      expect(Math.hypot(b.tx - a.tx, b.ty - a.ty), `t=${t}`).toBeLessThan(10);
    }
    // `additive: sum` soma ao caminho de baixo (mesmo fim com um 2º caminho a partir de 0,0)
    const summed = timelineSlide([
      { trigger: 'auto', effects: [path('M 0 0 L 0.25 0', 0), path('M 0 0 L 0 0.3', 1000, { additive: 'sum' })] },
    ]);
    expect(sampleAt(summed, 5000)).toMatchObject({ tx: expect.closeTo(240, 6), ty: expect.closeTo(162, 6) });
  });

  it('o mais recente vence (substituição); o movimento fica por cima de ppt_x/ppt_y', () => {
    const s = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect(
            't.s1/2',
            [{ type: 'anim', attr: 'ppt_x', to: '#ppt_x+0.1', from: '#ppt_x+0.1', delay: 0, dur: 100, fill: 'hold' }],
            {
              class: 'emph',
            },
          ),
          effect(
            't.s1/2',
            [{ type: 'anim', attr: 'ppt_x', to: '#ppt_x-0.2', from: '#ppt_x-0.2', delay: 0, dur: 100, fill: 'hold' }],
            {
              class: 'emph',
              delay: 200,
            },
          ),
          effect(
            't.s1/2',
            [{ type: 'animMotion', path: 'M 0 0 L 0 0.1', origin: 'layout', delay: 0, dur: 100, fill: 'hold' }],
            {
              class: 'path',
              delay: 100,
            },
          ),
        ],
      },
    ]);
    expect(sampleAt(s, 150)).toMatchObject({ tx: expect.closeTo(96, 6), ty: expect.closeTo(27, 6) });
    expect(sampleAt(s, 300)).toMatchObject({ tx: expect.closeTo(-192 + 0, 6), ty: expect.closeTo(54, 6) });
  });

  it('cmd dispara uma vez quando o instante é cruzado (e de novo se o grupo recomeçar)', () => {
    const media = slideWith('t.s1', [shape('t.s1/2')], {
      timeline: {
        main: [
          {
            trigger: 'click',
            effects: [
              effect(
                't.s1/2',
                [{ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)', delay: 0, dur: 2160, fill: 'hold' }],
                {
                  class: 'media',
                },
              ),
            ],
          },
        ],
      },
    });
    const tl = compileTimeline(media, noParts);
    expect(tl.clickGroups).toBe(1);
    const tr = startedAt({ 'main:0': 500 });
    expect(sampleTimeline(tl, 400, tr, geo, STAGE, 300).commands).toEqual([]);
    expect(sampleTimeline(tl, 510, tr, geo, STAGE, 490).commands).toEqual([{ target: 't.s1/2', cmd: 'playFrom(0.0)' }]);
    expect(sampleTimeline(tl, 520, tr, geo, STAGE, 510).commands).toEqual([]);
    expect(sampleTimeline(tl, 2000, startedAt({ 'main:0': 1990 }), geo, STAGE, 1980).commands).toHaveLength(1);
  });

  it('fórmulas e atributos inválidos viram aviso (sem lançar); comportamento unsupported ignorado', () => {
    const s = timelineSlide([
      {
        trigger: 'auto',
        effects: [
          effect('t.s1/2', [
            { type: 'anim', attr: 'ppt_x', to: '#ppt_zz+1', delay: 0, dur: 100 },
            { type: 'anim', attr: 'fillcolor', to: '#FF0000', delay: 0, dur: 100, valueType: 'clr' },
            { type: 'unsupported', element: 'p:animClr', reason: 'cor', delay: 0, dur: 100 },
            set('visible'),
          ]),
        ],
      },
    ]);
    const tl = compileTimeline(s, noParts);
    expect(tl.warnings).toHaveLength(3);
    expect(sampleTimeline(tl, 50, AUTO, geo, STAGE).visuals.get('t.s1/2')).toMatchObject({ tx: 0, visible: true });
  });
});

describe('economia: alvo assentado é reaproveitado (mesmo resultado que recalcular)', () => {
  // x ABSOLUTO (0,25 do slide): o estado final depende da caixa base; o 2º objeto anima em 300 ms
  const s = timelineSlide([
    {
      trigger: 'auto',
      effects: [
        effect('t.s1/2', [
          set('visible'),
          { type: 'anim', attr: 'ppt_x', to: '0.25', delay: 0, dur: 100, fill: 'hold' },
        ]),
        effect('t.s1/3', [
          set('visible'),
          { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 300 },
        ]),
      ],
    },
  ]);
  const fresh = (t: number, triggers: TriggerState, g: (k: string) => Rect) =>
    sampleTimeline(compileTimeline(s, noParts), t, triggers, g, STAGE).visuals;

  it('devolve cópias, aplica hiddenObjects sempre e acompanha gatilhos, palco, caixa base e tempo', () => {
    const tl = compileTimeline(s, noParts);
    const at = (t: number, triggers = AUTO, g = geo, opts: SampleOptions = {}) =>
      sampleTimeline(tl, t, triggers, g, STAGE, undefined, opts).visuals;
    // o objeto 2 assenta em 100 ms enquanto o 3 ainda anima: o 2 vem da memória
    expect(at(200).get('t.s1/2')).toEqual(fresh(200, AUTO, geo).get('t.s1/2'));
    const a = at(250).get('t.s1/2') as SampledVisual;
    expect(a.tx).toBeCloseTo((0.25 - 0.5) * 960);
    a.tx = 12345; // mexer na amostra devolvida não contamina a memória
    expect(at(260).get('t.s1/2')?.tx).toBeCloseTo((0.25 - 0.5) * 960);
    expect(at(250).get('t.s1/3')?.opacity).toBeCloseTo(250 / 300); // o que anima segue o tempo
    // hiddenObjects: aplicado mesmo no estado reaproveitado (e só nele)
    expect(at(400, AUTO, geo, { hiddenObjects: (o: string) => o === 't.s1/2' }).get('t.s1/2')?.visible).toBe(false);
    expect(at(400).get('t.s1/2')?.visible).toBe(true);
    // outra caixa base (renderer remediu): recalcula
    const moved = (k: string): Rect => (k === 't.s1/2' ? { ...BOX, x: BOX.x + 96 } : geo(k));
    expect(at(400, AUTO, moved).get('t.s1/2')?.tx).toBeCloseTo((0.25 - 0.6) * 960);
    expect(at(400, AUTO, moved)).toEqual(fresh(400, AUTO, moved));
    // outros gatilhos (grupo disparado depois): recalcula
    const later = startedAt({ 'main:0': 1000 });
    expect(at(1050, later).get('t.s1/2')).toEqual(fresh(1050, later, geo).get('t.s1/2'));
    expect(at(1050, later).get('t.s1/2')?.tx).toBeCloseTo((0.5 * 0.25 + 0.5 * 0.5 - 0.5) * 960);
    // voltar no tempo (antes de assentar) recalcula; depois volta a reaproveitar
    expect(at(50)).toEqual(fresh(50, AUTO, geo));
    expect(at(5000)).toEqual(fresh(5000, AUTO, geo));
  });
});

describe('visibilidade: entrada começa oculta; mundo/visibleWhen vencem a timeline', () => {
  const s = timelineSlide([
    { trigger: 'auto', effects: [effect('t.s1/2', [set('visible', 100)])] },
    {
      trigger: 'click',
      effects: [effect('t.s1/3', [set('visible')], { iterate: { type: 'letter', interval: { ms: 10 } } })],
    },
  ]);
  const tl = compileTimeline(s, noParts);

  it('alvo cuja 1ª classe é entr começa oculto até o set (grupo click não disparado = oculto)', () => {
    const v0 = sampleTimeline(tl, 50, AUTO, geo, STAGE).visuals;
    expect(v0.get('t.s1/2')?.visible).toBe(false);
    expect(v0.get('t.s1/3#l0')?.visible).toBe(false);
    expect(sampleTimeline(tl, 100, AUTO, geo, STAGE).visuals.get('t.s1/2')?.visible).toBe(true);
  });

  it('mundo visible:false / visibleWhen falso → a timeline não mostra o objeto (nem as letras)', () => {
    const hidden = (id: string) => id === 't.s1/2' || id === 't.s1/3';
    const v = sampleTimeline(tl, 5000, startedAt({ 'main:0': 0, 'main:1': 0 }), geo, STAGE, undefined, {
      hiddenObjects: hidden,
    }).visuals;
    expect(v.get('t.s1/2')?.visible).toBe(false);
    expect(v.get('t.s1/3#l3')?.visible).toBe(false);
  });
});

describe('relógio do slide: afterMs em passos, toque, sequências interativas', () => {
  const dur = (ms: number, extra: Partial<Behavior> = {}): Behavior =>
    ({ type: 'anim', attr: 'ppt_x', by: 0.1, delay: 0, dur: ms, fill: 'hold', ...extra }) as Behavior;
  const steps = timelineSlide([
    {
      trigger: 'auto',
      effects: [
        effect('t.s1/2', [dur(300)], { class: 'emph' }),
        effect('t.s1/3', [{ type: 'animRot', by: 360, delay: 0, dur: 1000, fill: 'hold' }], {
          class: 'emph',
          repeat: 'indefinite',
        }),
      ],
    },
    { trigger: 'click', effects: [effect('t.s1/2', [dur(200)], { class: 'emph' })] },
    { trigger: 'click', effects: [effect('t.s1/2', [dur(100)], { class: 'emph' })] },
  ]);
  const tl = compileTimeline(steps, noParts);

  it('autoEnd ignora repetição infinita', () => {
    expect(tl).toMatchObject({ autoEnd: 300, hasInfinite: true, clickGroups: 2 });
    expect(tl.main.map((g) => g.end)).toEqual([300, 200, 100]);
  });

  it('passos de afterMs disparam grupos click pendentes antes de sair (cada passo: o que vier por último)', () => {
    const c = createSlideClock(tl, { afterMs: 1000 });
    expect(c.update(0)).toEqual({ started: ['main:0'], exit: false });
    expect(c.update(999)).toEqual({ started: [], exit: false });
    expect(c.update(1000)).toEqual({ started: ['main:1'], exit: false });
    expect(c.update(2999)).toEqual({ started: ['main:2'], exit: false });
    expect(c.triggers.started.get('main:2')).toBe(2000);
    expect(c.update(3000)).toEqual({ started: [], exit: true });
    expect(c.update(4000).exit).toBe(false); // sai uma vez só
    expect(c.exited).toBe(true);
    const fast = createSlideClock(tl, { afterMs: 0 });
    expect(fast.update(10_000).exit).toBe(true);
    expect([...fast.triggers.started]).toEqual([
      ['main:0', 0],
      ['main:1', 300],
      ['main:2', 500],
    ]);
    // sem afterMs: grupos click nunca disparam e o slide não sai sozinho
    const kiosk = createSlideClock(tl, {});
    expect(kiosk.update(1e9)).toEqual({ started: ['main:0'], exit: false });
  });

  it('slide cujo único grupo é click (um som) com afterMs 0: o som toca e só então o slide sai', () => {
    const s = slideWith('t.s1', [shape('t.s1/2')], {
      timeline: {
        main: [
          {
            trigger: 'click',
            effects: [
              effect('t.s1/2', [{ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)', delay: 0, dur: 2160 }], {
                class: 'media',
              }),
            ],
          },
        ],
      },
    });
    const c = createSlideClock(compileTimeline(s, noParts), { afterMs: 0 });
    expect(c.update(0)).toEqual({ started: ['main:0'], exit: false });
    expect(c.update(2159).exit).toBe(false);
    expect(c.update(2160).exit).toBe(true);
  });

  it('toque: o 1º completa a timeline automática (grupos auto encadeados inclusive); o 2º pede tapActions', () => {
    const chained = timelineSlide([
      { trigger: 'auto', effects: [effect('t.s1/2', [set('visible'), dur(300)])] },
      { trigger: 'auto', effects: [effect('t.s1/3', [set('visible'), dur(200)])] },
      { trigger: 'click', effects: [effect('t.s1/3', [dur(100)], { class: 'emph' })] },
    ]);
    const ctl = compileTimeline(chained, noParts);
    expect(ctl.autoEnd).toBe(500);
    const c = createSlideClock(ctl, {});
    c.update(0);
    expect(c.triggers.started.get('main:1')).toBe(300);
    expect(c.isComplete(100)).toBe(false);
    expect(c.tap(100)).toBe('completed');
    expect(c.isComplete(100)).toBe(true);
    const v = sampleTimeline(ctl, 100, c.triggers, geo, STAGE).visuals;
    expect(v.get('t.s1/2')).toMatchObject({ visible: true, tx: expect.closeTo(96, 6) });
    expect(v.get('t.s1/3')).toMatchObject({ visible: true, tx: expect.closeTo(96, 6) });
    expect(c.tap(100)).toBe('actions');
    expect(c.triggers.started.has('main:2')).toBe(false); // o toque NÃO dispara grupos click

    const demo = (section as unknown as SectionFile).slides.find((x) => x.id === 'demo.s257') as Slide;
    const dtl = compileTimeline(demo, noParts);
    const dc = createSlideClock(dtl, demo.advance);
    dc.update(0);
    expect(dc.tap(50)).toBe('completed');
    const dv = sampleTimeline(dtl, 50, dc.triggers, geo, STAGE).visuals;
    expect([...dv.values()].every((x) => x.visible === true && Math.abs(x.sx - 1) < 1e-9)).toBe(true);
  });

  it('toque no meio de um grupo POSTERIOR leva ao estado final natural; o que dispara depois do toque fica por cima', () => {
    // grupo 0 (auto): Fly In de X (fill hold, 500 ms); grupo 1 (click, disparado pelo afterMs 0
    // em 500): "mover" X +0,1 com 2 s de atraso por 3 s; sequência interativa: põe X em −0,2
    const s = slideWith('t.s1', [shape('t.s1/2'), shape('t.s1/9')], {
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [
              effect('t.s1/2', [
                set('visible'),
                {
                  type: 'anim',
                  attr: 'ppt_x',
                  delay: 0,
                  dur: 500,
                  fill: 'hold',
                  keyframes: [
                    { t: 0, value: '0-#ppt_w/2' },
                    { t: 1, value: '#ppt_x' },
                  ],
                },
              ]),
            ],
          },
          {
            trigger: 'click',
            effects: [
              effect('t.s1/2', [{ type: 'anim', attr: 'ppt_x', to: '#ppt_x+0.1', delay: 0, dur: 3000, fill: 'hold' }], {
                class: 'emph',
                delay: 2000,
              }),
            ],
          },
        ],
        interactive: [
          {
            trigger: 't.s1/9',
            groups: [
              {
                trigger: 'click',
                effects: [
                  effect(
                    't.s1/2',
                    [
                      {
                        type: 'anim',
                        attr: 'ppt_x',
                        from: '#ppt_x-0.2',
                        to: '#ppt_x-0.2',
                        delay: 0,
                        dur: 100,
                        fill: 'hold',
                      },
                    ],
                    { class: 'emph' },
                  ),
                ],
              },
            ],
          },
        ],
      },
    });
    const ctl = compileTimeline(s, noParts);
    const tx = (t: number, triggers: TriggerState) =>
      sampleTimeline(ctl, t, triggers, geo, STAGE).visuals.get('t.s1/2')?.tx;
    // sem toque: no fim natural (500 + 2000 + 3000) X está 0,1 do slide (96 pt) à direita
    const natural = createSlideClock(ctl, { afterMs: 0 });
    for (let t = 0; t <= 6000; t += 10) natural.update(t);
    expect(tx(6000, natural.triggers)).toBeCloseTo(96);
    // toque em 600 (grupo 1 disparado em 500, ainda no atraso): o grupo 1 é puxado para trás
    // (início −4400), mas a prioridade continua a natural → o mesmo estado final
    const c = createSlideClock(ctl, { afterMs: 0 });
    for (let t = 0; t <= 600; t += 10) c.update(t);
    const before = new Map(c.triggers.started);
    expect(before.get('main:1')).toBe(500);
    expect(c.tap(600)).toBe('completed');
    expect(c.triggers.started.get('main:1')).toBe(600 - 5000);
    expect(c.triggers.priority?.get('main:1')).toBe(500);
    expect(tx(600, c.triggers)).toBeCloseTo(96); // antes da correção: 0 (o Fly In "vencia")
    expect(tx(600, c.triggers)).toBeCloseTo(tx(5501, { started: before }) as number);
    // depois do toque, o que dispara fica ACIMA dos grupos completados (no tempo natural o
    // efeito do grupo 1 só começaria em 2500, depois deste clique)
    expect(c.triggerInteractive('t.s1/9', 700)).toBe(true);
    expect(tx(800, c.triggers)).toBeCloseTo(-192);
    // sem relógio (TriggerState montado à mão, sem `priority`): prioridade = `started`
    expect(tx(800, { started: c.triggers.started })).toBeCloseTo(-192);
  });

  it('commands: cada cmd uma vez por disparo; os pulados pelo toque disparam na hora; recomeçar dispara de novo', () => {
    const cmd = (c: string): Behavior => ({ type: 'cmd', cmdType: 'call', cmd: c, delay: 0, dur: 1 });
    const s = slideWith('t.s1', [shape('t.s1/2'), shape('t.s1/9')], {
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [
              effect('t.s1/2', [set('visible'), dur(300)]),
              effect('t.s1/2', [cmd('playFrom(0.0)')], { class: 'media', delay: 200 }),
            ],
          },
        ],
        interactive: [
          {
            trigger: 't.s1/9',
            groups: [{ trigger: 'click', effects: [effect('t.s1/2', [cmd('togglePause')], { class: 'media' })] }],
          },
        ],
      },
    });
    const ctl = compileTimeline(s, noParts);
    const c = createSlideClock(ctl, {});
    c.update(0);
    expect(c.commands(90)).toEqual([]);
    expect(c.tap(100)).toBe('completed'); // pula o trecho onde estava o cmd de 200 ms
    // a janela (prevT, t] da amostra perderia o comando (o grupo foi deslocado para trás)…
    expect(sampleTimeline(ctl, 100, c.triggers, geo, STAGE, 90).commands).toEqual([]);
    // …o relógio não perde
    expect(c.commands(100)).toEqual([{ target: 't.s1/2', cmd: 'playFrom(0.0)' }]);
    expect(c.commands(5000)).toEqual([]);
    expect(c.triggerInteractive('t.s1/9', 6000)).toBe(true);
    expect(c.commands(6000)).toEqual([{ target: 't.s1/2', cmd: 'togglePause' }]);
    expect(c.triggerInteractive('t.s1/9', 7000)).toBe(true); // recomeça (whenNotActive)
    expect(c.commands(7000)).toEqual([{ target: 't.s1/2', cmd: 'togglePause' }]);
  });

  it('sequência interativa: whenNotActive recomeça depois do último grupo; never acaba; always recomeça rodando', () => {
    const mk = (restart: 'whenNotActive' | 'never' | 'always') =>
      compileTimeline(
        slideWith('t.s1', [shape('t.s1/2'), shape('t.s1/9')], {
          timeline: {
            main: [],
            interactive: [
              {
                trigger: 't.s1/9',
                restart,
                groups: [
                  { trigger: 'click', effects: [effect('t.s1/2', [set('visible'), dur(100)])] },
                  { trigger: 'click', effects: [effect('t.s1/2', [set('hidden'), dur(100)], { class: 'exit' })] },
                ],
              },
            ],
          },
        }),
        noParts,
      );
    const w = mk('whenNotActive');
    const c = createSlideClock(w, {});
    expect(c.triggerInteractive('t.s1/0', 0)).toBe(false);
    expect(c.triggerInteractive('t.s1/9', 0)).toBe(true);
    expect(c.triggerInteractive('t.s1/9', 50)).toBe(true);
    expect(c.triggerInteractive('t.s1/9', 100)).toBe(false); // último grupo ainda rodando
    expect(sampleTimeline(w, 160, c.triggers, geo, STAGE).visuals.get('t.s1/2')?.visible).toBe(false);
    expect(c.triggerInteractive('t.s1/9', 200)).toBe(true); // recomeça
    expect([...c.triggers.started.keys()]).toEqual(['int:0:0']);
    expect(c.update(200).started).toEqual(['int:0:0', 'int:0:1', 'int:0:0']);
    expect(sampleTimeline(w, 210, c.triggers, geo, STAGE).visuals.get('t.s1/2')?.visible).toBe(true);

    const n = createSlideClock(mk('never'), {});
    n.triggerInteractive('t.s1/9', 0);
    n.triggerInteractive('t.s1/9', 10);
    expect(n.triggerInteractive('t.s1/9', 1000)).toBe(false);
    const a = createSlideClock(mk('always'), {});
    a.triggerInteractive('t.s1/9', 0);
    a.triggerInteractive('t.s1/9', 10);
    expect(a.triggerInteractive('t.s1/9', 20)).toBe(true);
  });
});
