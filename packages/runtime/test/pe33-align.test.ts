// @vitest-environment happy-dom
/**
 * PE33 (depois da F8) — `ChoiceMenu.align` no reempilhamento das opções VISÍVEIS (`src/dom/choice-targets.ts`, o
 * PE23): `top` = a 1ª visível no topo da pilha INTEIRA; `bottom` = a última visível no pé dela; `center`/ausente = como
 * o PE23 (centradas onde a pilha inteira estava; o teste do PE23 em `dom-choice-targets.test.ts` fica intocado). Menu
 * SINTÉTICO de 4 opções de 52 pt com vão de 12 pt, a 2ª e a 3ª escondidas pela condição.
 */
import type { SceneObject, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { ChoiceRefit, fitChoiceTargets, type ChoiceHandle } from '../src/dom/choice-targets.ts';
import { simpleSlide } from './dom-support.ts';

const STAGE = { w: 960, h: 540 };
const SLIDE = 'c.s01J0000000000000000000001';
const TOP = 80;
const H = 52;
const GAP = 12;
/** O pé da pilha inteira: 4 × 52 + 3 × 12. */
const BOTTOM = TOP + 4 * H + 3 * GAP;

function option(i: number): SceneObject {
  return {
    id: `${SLIDE}/o${i}`,
    name: `o${i}`,
    kind: 'shape',
    x: 192,
    y: TOP + (i - 1) * (H + GAP),
    w: 576,
    h: H,
    geometry: { preset: 'roundRect' },
    fill: { type: 'solid', color: '#1E1E2E' },
    ui: true,
    on: { click: [] },
    ...(i === 2 || i === 3 ? { visibleWhen: 'x' } : {}),
  } as SceneObject;
}

function menu(align?: 'top' | 'center' | 'bottom'): Slide {
  const objects = [1, 2, 3, 4].map(option);
  return simpleSlide(SLIDE, {
    objects,
    choices: { items: objects.map((o) => o.id), wrap: true, ...(align ? { align } : {}) },
  });
}

/** Só as sem condição (a 1ª e a 4ª) visíveis. */
const visible = (o: SceneObject): boolean => o.visibleWhen === undefined;
const obj = (s: Slide, i: number): SceneObject => s.objects.find((o) => o.id === `${SLIDE}/o${i}`) as SceneObject;

describe('PE33 — onde as visíveis se empilham (align)', () => {
  for (const scale of [4 / 3, 2 / 3, 0.375]) {
    it(`escala ${scale.toFixed(3)}: top → 1ª visível no topo da pilha inteira; bottom → última no pé`, () => {
      const top = fitChoiceTargets(menu('top'), { scale, minPx: 44, stage: STAGE, visible });
      const bottom = fitChoiceTargets(menu('bottom'), { scale, minPx: 44, stage: STAGE, visible });
      const center = fitChoiceTargets(menu('center'), { scale, minPx: 44, stage: STAGE, visible });
      const none = fitChoiceTargets(menu(), { scale, minPx: 44, stage: STAGE, visible });
      // escala de PC: a pilha inteira é a do autor (80 → 324)
      if (scale > 1) {
        expect(Math.abs(obj(top, 1).y - TOP) * scale).toBeLessThanOrEqual(0.5);
        expect(Math.abs(obj(bottom, 4).y + obj(bottom, 4).h - BOTTOM) * scale).toBeLessThanOrEqual(0.5);
      }
      // em qualquer escala: top → a 1ª visível no y da 2ª ESCONDIDA menos a 1ª linha (= topo da pilha inteira);
      // bottom → a última visível com o pé no pé da pilha inteira (o pé da 3ª escondida + vão + altura)
      const hidden2 = obj(top, 2);
      const firstTop = obj(top, 1);
      expect(firstTop.y).toBeLessThanOrEqual(hidden2.y);
      const last = obj(bottom, 4);
      const hidden3 = obj(bottom, 3);
      expect(last.y + last.h).toBeGreaterThanOrEqual(hidden3.y + hidden3.h);
      // ordem e vão entre as visíveis iguais aos do center (só o deslocamento muda)
      const gapOf = (s: Slide) => obj(s, 4).y - (obj(s, 1).y + obj(s, 1).h);
      expect(gapOf(top)).toBeCloseTo(gapOf(center), 3);
      expect(gapOf(bottom)).toBeCloseTo(gapOf(center), 3);
      // sem align = center (o PE23): o MESMO resultado, objeto por objeto
      expect(none.objects).toEqual(center.objects);
    });
  }

  it('top/bottom medidos contra a pilha inteira (onde as escondidas ficaram), ±0,5 px, em 3 escalas', () => {
    for (const scale of [4 / 3, 2 / 3, 0.375]) {
      for (const align of ['top', 'bottom'] as const) {
        const s = fitChoiceTargets(menu(align), { scale, minPx: 44, stage: STAGE, visible });
        // a pilha INTEIRA, pelas escondidas (a 2ª e a 3ª ficam onde ela as põe): vão e altura das linhas dela
        const o2 = obj(s, 2);
        const o3 = obj(s, 3);
        const gap = o3.y - (o2.y + o2.h);
        const wholeTop = o2.y - gap - o2.h;
        const wholeBottom = o3.y + o3.h + gap + o3.h;
        if (align === 'top') expect(Math.abs(obj(s, 1).y - wholeTop) * scale).toBeLessThanOrEqual(0.5);
        else expect(Math.abs(obj(s, 4).y + obj(s, 4).h - wholeBottom) * scale).toBeLessThanOrEqual(0.5);
        expect(obj(s, 1).h * scale).toBeGreaterThanOrEqual(scale > 1 ? 52 : 44);
      }
    }
  });

  it('todas visíveis: align não muda nada (o MESMO slide no PC)', () => {
    const all = (): boolean => true;
    for (const align of ['top', 'bottom', 'center'] as const) {
      const s = menu(align);
      expect(fitChoiceTargets(s, { scale: 4 / 3, minPx: 44, stage: STAGE, visible: all })).toBe(s);
    }
  });

  it('com o menu aberto (ChoiceRefit): a opção escondida depois reempilha pelo align', () => {
    const s = menu('top');
    const handles = new Map<string, ChoiceHandle & { pos: { x: number; y: number } }>();
    for (const o of s.objects) {
      const h = {
        object: o,
        pos: { x: o.x, y: o.y },
        baseBounds() {
          return { x: this.pos.x, y: this.pos.y, w: o.w, h: o.h };
        },
        setPosition(x: number, y: number) {
          this.pos = { x, y };
        },
      };
      handles.set(o.id, h);
    }
    const all = (): boolean => true;
    const refit = new ChoiceRefit(s, undefined, 4 / 3, all);
    const project = { stage: STAGE, player: { minTouchPx: 44, orientation: 'landscape' } } as never;
    const host = { clientWidth: 1280, clientHeight: 720 };
    refit.update(project, host, null, visible, (id) => handles.get(id));
    expect(handles.get(`${SLIDE}/o1`)?.pos.y).toBeCloseTo(TOP, 3);
    expect(handles.get(`${SLIDE}/o4`)?.pos.y).toBeCloseTo(TOP + H + GAP, 3);
  });
});
