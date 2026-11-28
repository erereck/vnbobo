/**
 * W19 (3ª rodada da caça a bugs) — consertos do grupo player no núcleo PURO do runtime (`core/timeline.ts`). Cada bloco
 * nomeia o achado (`local/.cache/w19/CONFIRM.*.json`, privado). Slides SINTÉTICOS.
 */
import type { Behavior, EffectGroup } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { compileTimeline, createSlideClock, sampleTimeline, type TriggerState } from '../src/core/index.ts';
import { effect, shape, slideWith } from './core-support.ts';

const STAGE = { w: 960, h: 540 };
const noParts = (): null => null;
const geo = (): { x: number; y: number; w: number; h: number } => ({ x: 100, y: 100, w: 100, h: 100 });

/** Entrada "Aparecer" (+ um esmaecer de `ms`, para haver efeito EM ANDAMENTO). */
const appear = (ms: number): Behavior[] => [
  { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
  { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: ms },
];

/** Título automático + 3 parágrafos "Ao Clicar" (o corpo de um slide comum do PowerPoint). */
function clickSlide(extraGroups: EffectGroup[] = []) {
  return slideWith('t.s1', [shape('t.s1/1'), shape('t.s1/2'), shape('t.s1/3'), shape('t.s1/4')], {
    timeline: {
      main: [
        { trigger: 'auto', effects: [effect('t.s1/1', appear(400))] },
        { trigger: 'click', effects: [effect('t.s1/2', appear(500))] },
        { trigger: 'click', effects: [effect('t.s1/3', appear(500))] },
        { trigger: 'click', effects: [effect('t.s1/4', appear(500))] },
        ...extraGroups,
      ],
    },
  });
}

const visibleAt = (tl: ReturnType<typeof compileTimeline>, t: number, tr: TriggerState, id: string): boolean =>
  sampleTimeline(tl, t, tr, geo, STAGE).visuals.get(id)?.visible === true;

describe('PPTX-01 — clique genérico fora do quiosque dispara o próximo grupo "Ao Clicar" (`SlideClock.clickStep`)', () => {
  it('cada clique mostra o próximo grupo; sem pendentes devolve false (o clique é do avanço)', () => {
    const tl = compileTimeline(clickSlide(), noParts);
    const c = createSlideClock(tl, {});
    c.update(0);
    expect(visibleAt(tl, 1000, c.triggers, 't.s1/2')).toBe(false);
    expect(c.clickStep(1000)).toBe(true);
    expect(c.update(1000).started).toEqual(['main:1']);
    expect(visibleAt(tl, 1600, c.triggers, 't.s1/2')).toBe(true);
    expect(visibleAt(tl, 1600, c.triggers, 't.s1/3')).toBe(false);
    expect(c.clickStep(2000)).toBe(true);
    expect(c.clickStep(3000)).toBe(true);
    expect(visibleAt(tl, 3600, c.triggers, 't.s1/4')).toBe(true);
    expect(c.clickStep(4000)).toBe(false);
    expect(c.isComplete(4000)).toBe(true);
  });

  it('clique com efeito EM ANDAMENTO: ele vai ao fim (estado final na hora) e o próximo grupo começa', () => {
    const tl = compileTimeline(clickSlide(), noParts);
    const c = createSlideClock(tl, {});
    c.update(0);
    // o título (auto, 400 ms) ainda entra em 100 ms: o clique o completa e dispara o 1º parágrafo
    expect(c.clickStep(100)).toBe(true);
    const v = sampleTimeline(tl, 100, c.triggers, geo, STAGE).visuals;
    expect(v.get('t.s1/1')).toMatchObject({ visible: true, opacity: 1 });
    expect(v.get('t.s1/2')?.visible).toBe(true);
    expect(c.triggers.started.get('main:1')).toBe(100);
  });

  it('os grupos auto encadeados depois de um click vêm junto (um passo, como no `afterMs`)', () => {
    const s = clickSlide([{ trigger: 'auto', effects: [effect('t.s1/1', appear(200), { class: 'emph' })] }]);
    // o grupo auto encadeado vem DEPOIS do último click
    const tl = compileTimeline(s, noParts);
    const c = createSlideClock(tl, {});
    c.update(0);
    c.clickStep(500);
    c.clickStep(1500);
    c.clickStep(2500);
    expect(c.triggers.started.get('main:3')).toBe(2500);
    expect(c.triggers.started.get('main:4')).toBe(3000); // começa quando o click anterior termina
    expect(c.clickStep(5000)).toBe(false);
  });

  it('com `afterMs`, o passo disparado pelo clique recomeça a espera (o tempo conta do clique)', () => {
    const tl = compileTimeline(clickSlide(), noParts);
    const c = createSlideClock(tl, { afterMs: 3000 });
    c.update(0);
    expect(c.clickStep(1000)).toBe(true); // antes dos 3 s do 1º passo
    expect(c.update(3500).started).toEqual(['main:1']); // o relatório do clique; nada disparou pelo tempo
    expect(c.update(3999).started).toEqual([]);
    expect(c.update(4000).started).toEqual(['main:2']); // 1000 + 3000
  });

  it('o slide que já saiu pelo auto-avanço não dispara nada', () => {
    const tl = compileTimeline(clickSlide(), noParts);
    const c = createSlideClock(tl, { afterMs: 0 });
    expect(c.update(10_000).exit).toBe(true);
    expect(c.clickStep(10_001)).toBe(false);
  });
});
