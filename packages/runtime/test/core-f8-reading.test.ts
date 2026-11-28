/**
 * F8.07 — leitura, intensidade e teclado no NÚCLEO (puro): o filtro dos efeitos por `Effect.intensity` (com contagem
 * por marca), a caixa de fala com opacidade e alto contraste (`prefsSlide`), o ritmo do Auto (`autoRhythm`, o Pular no
 * `autoStop`) e o teclado da apresentação comum (`presentationKeyAction`). Dados SINTÉTICOS.
 */
import {
  contrastRatio,
  emptyPlayerProfile,
  type Effect,
  type EffectIntensity,
  type LayoutDef,
  type PlayerPrefs,
  type ResolvedSlide,
  type SceneObject,
  type Slide,
} from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_BINDINGS } from '../src/core/config.ts';
import {
  HIGH_CONTRAST_MIN,
  effectAllowed,
  effectCounts,
  effectiveBoxOpacity,
  highContrastPair,
  onEffectDecision,
  prefsSlide,
  resetEffectCounts,
} from '../src/core/effect-filter.ts';
import { PRESENTATION_KEYS, QUICK_SAVE_BINDINGS, presentationKeyAction } from '../src/core/input.ts';
import { autoRhythm, readerCanSkip } from '../src/core/reader.ts';
import { compileTimeline } from '../src/core/timeline.ts';

afterEach(() => resetEffectCounts());

function fx(obj: string, intensity?: EffectIntensity, extra: Partial<Effect> = {}): Effect {
  return {
    target: { object: obj },
    class: 'emph',
    start: 'with',
    delay: 0,
    behaviors: [{ type: 'anim', attr: 'ppt_x', from: '#ppt_x', to: '#ppt_x+0.01', dur: 100, delay: 0 } as never],
    ...(intensity ? { intensity } : {}),
    ...extra,
  };
}

const prefs = (p: Partial<PlayerPrefs> = {}): PlayerPrefs => ({ ...emptyPlayerProfile('sintetico').prefs, ...p });

/** Um "capítulo" de 20 slides, cada um com um tremor, um clarão e um movimento marcados e um efeito sem marca. */
function chapter(): Slide[] {
  return Array.from({ length: 20 }, (_, i) => ({
    id: `cap9.s${i + 1}`,
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    objects: [],
    advance: { onClick: false },
    timeline: {
      main: [
        {
          trigger: 'auto',
          effects: [
            fx(`cap9.s${i + 1}/1`, 'shake'),
            fx(`cap9.s${i + 1}/1`, 'flash'),
            fx(`cap9.s${i + 1}/1`, 'motion'),
            fx(`cap9.s${i + 1}/2`),
          ],
        },
      ],
    },
  }));
}

/** Compila o capítulo como o jogo faz (`prepareTimeline`: `allow` = `effectAllowed` com as preferências de agora). */
function play(p: PlayerPrefs): number {
  let tracks = 0;
  for (const s of chapter())
    tracks += compileTimeline(s, () => null, { allow: (e) => effectAllowed(e, p) }).targets.length;
  return tracks;
}

describe('Effect.intensity — o filtro conta e pula (FORMATO §7.5)', () => {
  it('sem preferência: os 20 de cada marca rodam; o efeito sem marca nunca conta', () => {
    play(prefs());
    expect(effectCounts()).toEqual({
      ran: { shake: 20, flash: 20, motion: 20 },
      skipped: { shake: 0, flash: 0, motion: 0 },
    });
  });

  it('"Reduzir tremores": 0 tremores executados num capítulo com 20; os outros rodam', () => {
    play(prefs({ reduceShake: true }));
    const c = effectCounts();
    expect(c.ran.shake).toBe(0);
    expect(c.skipped.shake).toBe(20);
    expect(c.ran.flash).toBe(20);
    expect(c.ran.motion).toBe(20);
  });

  it('"Reduzir flashes" → 0 `flash`; "Reduzir movimento" → 0 `motion` (e o padrão do projeto vale para os flashes)', () => {
    play(prefs({ reduceFlashes: true }));
    expect(effectCounts().ran.flash).toBe(0);
    resetEffectCounts();
    play(prefs({ reduceMotion: true }));
    expect(effectCounts().ran.motion).toBe(0);
    expect(effectCounts().ran.shake).toBe(20);
    resetEffectCounts();
    expect(effectAllowed(fx('a', 'flash'), prefs(), { reduceFlashes: true })).toBe(false);
    expect(effectAllowed(fx('a', 'flash'), prefs({ reduceFlashes: false }), { reduceFlashes: true })).toBe(true);
  });

  it('o efeito pulado fica de fora da timeline (sem trilha): o objeto fica no estado final', () => {
    const s = chapter()[0] as Slide;
    const all = compileTimeline(s, () => null, { allow: (e) => effectAllowed(e, prefs()) });
    const none = compileTimeline(s, () => null, {
      allow: (e) => effectAllowed(e, prefs({ reduceShake: true, reduceFlashes: true, reduceMotion: true })),
    });
    expect(all.targets).toContain('cap9.s1/1');
    expect(none.targets).toEqual(['cap9.s1/2']);
  });

  it('"Reduzir movimento" para as ÊNFASES REPETIDAS (sem marca), não as de uma vez', () => {
    const rep = fx('a', undefined, { repeat: 'indefinite' });
    const twice = fx('a', undefined, { repeat: 2 });
    const once = fx('a');
    const entr = fx('a', undefined, { class: 'entr', repeat: 3 });
    const p = prefs({ reduceMotion: true });
    expect([rep, twice, once, entr].map((e) => effectAllowed(e, p))).toEqual([false, false, true, true]);
    expect([rep, twice].map((e) => effectAllowed(e, prefs()))).toEqual([true, true]);
  });

  it('os ouvintes recebem cada decisão marcada (a vibração usa) e um ouvinte quebrado não derruba nada', () => {
    const seen: string[] = [];
    const off = onEffectDecision((d) => seen.push(`${d.mark}:${d.allowed}`));
    const off2 = onEffectDecision(() => {
      throw new Error('quebrado');
    });
    effectAllowed(fx('a', 'shake'), prefs({ reduceShake: true }));
    effectAllowed(fx('a', 'shake'), prefs());
    effectAllowed(fx('a'), prefs());
    off();
    off2();
    effectAllowed(fx('a', 'shake'), prefs());
    expect(seen).toEqual(['shake:false', 'shake:true']);
  });
});

// ---------------------------------------------------------------------------
// Caixa de fala
// ---------------------------------------------------------------------------

const LAYOUT: LayoutDef = {
  id: 'fala',
  name: 'Fala',
  slots: [
    { role: 'dialogue', object: 'layout:fala/2' },
    { role: 'box', object: 'layout:fala/1' },
    { role: 'speaker', object: 'layout:fala/3' },
  ],
};

function shape(id: string, fill: string | null, text?: { role: 'dialogue' | 'speaker'; color: string }): SceneObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x: 80,
    y: 380,
    w: 800,
    h: 140,
    geometry: { preset: 'rect' },
    fill: fill ? { type: 'solid', color: fill } : { type: 'none' },
    ...(text
      ? {
          text: {
            anchor: 't',
            wrap: true,
            insets: { l: 7, t: 3, r: 7, b: 3 },
            role: text.role,
            paragraphs: [{ runs: [{ text: 'Olá, Ana.', font: 'Nunito', size: 24, color: text.color }] }],
          },
        }
      : {}),
  } as SceneObject;
}

function resolved(boxFill: string | null, layout: LayoutDef | null = LAYOUT): ResolvedSlide {
  const slide: Slide = {
    id: 'cap9.s1',
    hidden: false,
    background: { type: 'solid', color: '#FFFFFF' },
    advance: { onClick: false, tapAnywhere: true },
    objects: [
      shape('cap9.s1/1', '#123456'),
      shape('layout:fala/1', boxFill),
      shape('layout:fala/2', null, { role: 'dialogue', color: '#DDDDDD' }),
      shape('layout:fala/3', '#777777', { role: 'speaker', color: '#888888' }),
    ],
  };
  return {
    slide,
    chain: ['cap9.s1'],
    layout,
    behavior: 'adv',
    line: null,
    lines: [],
    inherited: new Map(),
    layoutObjects: new Set(['layout:fala/1', 'layout:fala/2', 'layout:fala/3']),
    issues: [],
  } as ResolvedSlide;
}

const fillOf = (r: ResolvedSlide, id: string): string => {
  const o = r.slide.objects.find((x) => x.id === id) as { fill: { type: string; color?: string } };
  return o.fill.color ?? o.fill.type;
};
const textOf = (r: ResolvedSlide, id: string): string => {
  const o = r.slide.objects.find((x) => x.id === id) as { text: { paragraphs: { runs: { color: string }[] }[] } };
  return o.text.paragraphs[0]?.runs[0]?.color as string;
};

describe('prefsSlide — opacidade da caixa (nunca abaixo do mínimo do projeto)', () => {
  it('sem preferência: o MESMO objeto', () => {
    const r = resolved('#000000CC');
    expect(prefsSlide(r, prefs())).toBe(r);
  });

  it('a opacidade troca o alfa da vaga `box` (só ela) e o cru não muda', () => {
    const r = resolved('#000000CC');
    const before = JSON.stringify(r.slide);
    const out = prefsSlide(r, prefs({ boxOpacity: 0.9 }));
    expect(out).not.toBe(r);
    expect(fillOf(out, 'layout:fala/1')).toBe('#000000E6');
    expect(fillOf(out, 'cap9.s1/1')).toBe('#123456');
    expect(out.slide.objects[0]).toBe(r.slide.objects[0]);
    expect(JSON.stringify(r.slide)).toBe(before);
  });

  it('abaixo do mínimo → o mínimo (padrão 0,7; o do projeto quando passado); acima de 1 → 1', () => {
    expect(effectiveBoxOpacity(prefs({ boxOpacity: 0.1 }))).toBe(0.7);
    expect(effectiveBoxOpacity(prefs({ boxOpacity: 0.1 }), { minBoxOpacity: 0.6 })).toBe(0.6);
    expect(effectiveBoxOpacity(prefs({ boxOpacity: 3 }))).toBe(1);
    expect(effectiveBoxOpacity(prefs())).toBeNull();
    const out = prefsSlide(resolved('#000000CC'), prefs({ boxOpacity: 0 }), { minBoxOpacity: 0.6 });
    expect(fillOf(out, 'layout:fala/1')).toBe('#00000099');
  });

  it('sem vaga `box`, a forma da vaga `dialogue` recebe a opacidade', () => {
    const layout: LayoutDef = { id: 'f', name: 'f', slots: [{ role: 'dialogue', object: 'layout:fala/3' }] };
    const out = prefsSlide(resolved('#000000CC', layout), prefs({ boxOpacity: 0.8 }));
    expect(fillOf(out, 'layout:fala/3')).toBe('#777777CC');
  });
});

describe('prefsSlide — alto contraste: a fala sobre a caixa ≥ 7:1 sobre fundo branco', () => {
  for (const box of ['#000000CC', '#FFFFFF80', '#808080', '#E0A43A40', '#2F6FDB', null]) {
    it(`caixa ${box ?? 'sem preenchimento'}`, () => {
      const out = prefsSlide(resolved(box), prefs({ highContrast: true, boxOpacity: 0.7 }));
      const fill = fillOf(out, 'layout:fala/1');
      const text = textOf(out, 'layout:fala/2');
      // a caixa sobre o fundo BRANCO do slide; o texto sobre a caixa
      const ratio = contrastRatio(text, fill, '#FFFFFF');
      expect(ratio).toBeGreaterThanOrEqual(HIGH_CONTRAST_MIN);
      // a placa do nome também
      expect(
        contrastRatio(textOf(out, 'layout:fala/3'), fillOf(out, 'layout:fala/3'), '#FFFFFF'),
      ).toBeGreaterThanOrEqual(7);
    });
  }

  it('o par: branco no escuro, preto no claro, o cinza médio escurece até chegar lá', () => {
    expect(highContrastPair('#000000CC')).toEqual({ box: '#000000', text: '#FFFFFF' });
    expect(highContrastPair('#FFFFFF')).toEqual({ box: '#FFFFFF', text: '#000000' });
    const mid = highContrastPair('#808080');
    expect(contrastRatio(mid.text, mid.box, '#FFFFFF')).toBeGreaterThanOrEqual(7);
  });
});

describe('autoRhythm e o Pular no "momento de peso" (FORMATO §5.1)', () => {
  it('sem os campos: nada muda; com eles: para / segura', () => {
    expect(autoRhythm(null)).toEqual({ stop: false, holdMs: 0 });
    expect(autoRhythm({})).toEqual({ stop: false, holdMs: 0 });
    expect(autoRhythm({ autoStop: true })).toEqual({ stop: true, holdMs: 0 });
    expect(autoRhythm({ autoHoldMs: 1500 })).toEqual({ stop: false, holdMs: 1500 });
    expect(autoRhythm({ autoHoldMs: -5 })).toEqual({ stop: false, holdMs: 0 });
  });

  it('o Pular para no `autoStop` (mesmo lido e com "pular tudo"); `autoHoldMs` não o segura', () => {
    expect(readerCanSkip({ seenBefore: true, hasTextInput: false, slide: { autoStop: true } }, {})).toBe(false);
    expect(
      readerCanSkip({ seenBefore: true, hasTextInput: false, slide: { autoStop: true } }, { skipUnread: true }),
    ).toBe(false);
    expect(readerCanSkip({ seenBefore: true, hasTextInput: false, slide: {} }, {})).toBe(true);
    expect(readerCanSkip({ seenBefore: true, hasTextInput: false }, {})).toBe(true);
  });
});

describe('teclado da apresentação comum (W19: espaço/→/PageDown = clique; ←/PageUp voltam; Enter confirma)', () => {
  const pres = { advance: { onClick: true } };
  const speech = { advance: { onClick: false, tapAnywhere: true } };

  it('numa apresentação comum, as 5 teclas; o Enter nunca', () => {
    for (const k of ['Space', 'ArrowRight', 'PageDown']) expect(presentationKeyAction(k, pres)).toBe('click');
    for (const k of ['ArrowLeft', 'PageUp']) expect(presentationKeyAction(k, pres)).toBe('back');
    for (const k of ['Enter', 'NumpadEnter', 'KeyZ', 'F5', 'F9']) expect(presentationKeyAction(k, pres)).toBeNull();
  });

  it('no quiosque (os jogos importados), em escolha, minigame ou slide que não avança pelo clique: nada', () => {
    expect(presentationKeyAction('ArrowRight', pres, { kiosk: true })).toBeNull();
    expect(presentationKeyAction('ArrowRight', { ...pres, choices: { items: [] } })).toBeNull();
    expect(presentationKeyAction('ArrowRight', { ...pres, module: { module: 'x' } })).toBeNull();
    expect(presentationKeyAction('ArrowRight', { advance: { onClick: false } })).toBeNull();
    expect(presentationKeyAction('ArrowRight', null)).toBeNull();
  });

  it('o slide que usa a ação da tecla fica com ela; espaço num slide de fala já é o confirmar', () => {
    expect(presentationKeyAction('ArrowRight', { ...pres, input: { right: [] } })).toBeNull();
    expect(presentationKeyAction('ArrowLeft', { ...pres, input: { left: [] } })).toBeNull();
    expect(presentationKeyAction('Space', { ...pres, input: { confirm: [] } })).toBeNull();
    expect(presentationKeyAction('PageDown', { ...pres, input: { confirm: [] } })).toBe('click');
    expect(presentationKeyAction('Space', speech)).toBeNull();
    expect(presentationKeyAction('ArrowRight', speech)).toBe('click');
  });

  it('sem colisão com F5/F9 nem com as ligações do projeto (uma tecla, uma ação)', () => {
    const all = [...PRESENTATION_KEYS.click, ...PRESENTATION_KEYS.back];
    for (const b of Object.values(QUICK_SAVE_BINDINGS)) for (const k of b.keys) expect(all).not.toContain(k);
    expect(presentationKeyAction('PageDown', pres, { bindings: { quickSave: { keys: ['PageDown'] } } })).toBeNull();
    expect(presentationKeyAction('ArrowRight', pres, { bindings: { chart: { keys: ['ArrowRight'] } } })).toBeNull();
    // Enter continua sendo o confirmar das ligações padrão
    expect(DEFAULT_BINDINGS['confirm']?.keys).toContain('Enter');
  });
});
