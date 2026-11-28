// @vitest-environment node
/**
 * L11 (c) — o CENSO do "estado por cópia de slide" e o PLANO da reforma (`e2e/L11-census.ts`, puro) num jogo
 * SINTÉTICO feito como o PowerPoint obriga: o placar em pílulas copiadas que SOBEM (0, 0, 1, 1, 2, 2, 3 — e a pílula
 * da derrota no mesmo lugar), outro contador que vai e volta (não é placar), e o "tablet" em 3 cópias de uma grade
 * (o objetivo e os itens mudam). O plano tem de achar: as pílulas, onde o placar sobe, o intervalo do HUD, a grade que
 * fica, quem abre cada uma (passando pelos slides de fala), quem fecha e as condições por etapa.
 */
import type { Action, SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { census, copiedCounters, eraCondition, gridSlides, reformPlan } from '../e2e/L11-census.ts';

let n = 0;
const text = (t: string) => ({ paragraphs: [{ runs: [{ text: t }] }] });
function shape(slide: string, x: number, y: number, w: number, h: number, extra: Record<string, unknown> = {}) {
  n++;
  return { id: `${slide}/${n}`, name: `Forma ${n}`, kind: 'shape', x, y, w, h, ...extra } as unknown as SceneObject;
}
const click = (...a: Action[]) => ({ on: { click: a } });
const pill = (slide: string, value: string) => shape(slide, 780, 26, 150, 34, { text: text(value) });
const slide = (id: string, objects: SceneObject[], extra: Record<string, unknown> = {}): Slide =>
  ({ id, hidden: false, advance: { onClick: false }, objects, ...extra }) as unknown as Slide;

/** A grade (8 casas 2 × 4) + o objetivo (texto que muda) + itens (imagens) e o X que fecha. */
function grid(id: string, objective: string, items: string[], close: Action): Slide {
  const cells = Array.from({ length: 8 }, (_, k) =>
    shape(id, 100 + (k % 4) * 70, 200 + Math.floor(k / 4) * 70, 60, 60),
  );
  const its = items.map(
    (a, k) => ({ ...shape(id, 105 + k * 70, 205, 50, 50), kind: 'image', asset: a }) as unknown as SceneObject,
  );
  return slide(id, [
    ...cells,
    shape(id, 311, 52, 338, 41, { text: text(objective) }),
    ...its,
    shape(id, 788, 55, 66, 34, click(close)),
  ]);
}

function game(): SectionFile {
  const s: Slide[] = [];
  // hub 1 → 2 falas → tablet 1 (fecha para o hub)
  s.push(
    slide('t.h1', [
      shape('t.h1', 716, 332, 162, 117, click({ do: 'next' })),
      shape('t.h1', 40, 330, 81, 75, click({ do: 'prev' })),
    ]),
  );
  s.push(
    slide('t.f1', [shape('t.f1', 737, 89, 56, 32, click({ do: 'next' }))], {
      advance: { onClick: false, tapAnywhere: true },
    }),
  );
  s.push(slide('t.f2', [], { advance: { onClick: false, tapAnywhere: true } }));
  s.push(grid('t.g1', 'Objetivo um', [], { do: 'goto', slide: 't.h1' }));
  s.push(slide('t.x1', [shape('t.x1', 10, 10, 50, 50, click({ do: 'next' }))]));
  // o minigame: pílulas que sobem; o "Mira" leva ao slide do valor novo; a derrota no mesmo lugar
  s.push(
    slide('t.b0', [
      pill('t.b0', '0'),
      shape('t.b0', 82, 27, 127, 34, { text: text('0') }),
      shape('t.b0', 450, 410, 72, 72, click({ do: 'next' })),
    ]),
  );
  s.push(
    slide('t.b0q', [
      pill('t.b0q', '0'),
      shape('t.b0q', 82, 27, 127, 34, { text: text('1') }),
      shape('t.b0q', 228, 488, 44, 39, click({ do: 'goto', slide: 't.b1' })),
    ]),
  );
  s.push(slide('t.bx', [pill('t.bx', '-1'), shape('t.bx', 737, 89, 56, 32, click({ do: 'goto', slide: 't.b0' }))]));
  s.push(
    slide('t.b1', [
      pill('t.b1', '1'),
      shape('t.b1', 82, 27, 127, 34, { text: text('0') }),
      shape('t.b1', 450, 410, 72, 72, click({ do: 'next' })),
    ]),
  );
  s.push(slide('t.b1q', [pill('t.b1q', '1'), shape('t.b1q', 228, 488, 44, 39, click({ do: 'goto', slide: 't.b2' }))]));
  s.push(slide('t.b2', [pill('t.b2', '2'), shape('t.b2', 450, 410, 72, 72, click({ do: 'next' }))]));
  s.push(slide('t.b2q', [pill('t.b2q', '2'), shape('t.b2q', 228, 488, 44, 39, click({ do: 'next' }))]));
  s.push(slide('t.b3', [pill('t.b3', '3')]));
  // hub 2 → tablet 2 (fecha com "anterior"); hub 3 → tablet 3
  s.push(slide('t.h2', [shape('t.h2', 716, 332, 162, 117, click({ do: 'next' }))]));
  s.push(grid('t.g2', 'Objetivo número dois', ['a1'], { do: 'prev' }));
  s.push(
    slide('t.h3', [
      shape('t.h3', 716, 332, 162, 117, click({ do: 'next' })),
      shape('t.h3', 40, 330, 81, 75, click({ do: 'prev' })),
    ]),
  );
  s.push(grid('t.g3', 'O terceiro objetivo do jogo', ['a1', 'a2'], { do: 'prev' }));
  return { format: 'novelo/1', chapter: 't', section: 's', slides: s } as unknown as SectionFile;
}

describe('L11 (c) — censo e plano da reforma (sintético)', () => {
  const sec = game();
  const slides = sec.slides;

  it('o censo: 2 cadeias (o placar e o contador que vai e volta), 3 grades', () => {
    expect(copiedCounters(slides)).toEqual({ chains: 2, objects: 7 + 3, slides: 7 });
    expect(gridSlides(slides)).toEqual(['t.g1', 't.g2', 't.g3']);
    const c = census({ variables: [], chapters: [] } as never, [sec]);
    expect(c).toMatchObject({ slides: slides.length, gridSlides: 3, hudHidden: 0 });
  });

  it('o placar: a cadeia que SOBE, as pílulas (com a da derrota), onde soma 1, o 1º slide e o intervalo do HUD', () => {
    const p = reformPlan([sec]).score!;
    expect(p).not.toBeNull();
    expect(p.chain.objects.map((o) => o.text)).toEqual(['0', '0', '1', '1', '2', '2', '3']);
    expect(p.pills.map((o) => o.slide)).toEqual(['t.b0', 't.b0q', 't.b1', 't.b1q', 't.b2', 't.b2q', 't.b3', 't.bx']);
    expect(p.start).toBe('t.b0');
    expect(p.range).toEqual(['t.b0', 't.b0q', 't.bx', 't.b1', 't.b1q', 't.b2', 't.b2q', 't.b3']);
    // o "Mira" de b0q (goto b1), o de b1q (goto b2) e o de b2q ("Próximo" → b3)
    expect(p.increments.map((x) => [x.slide, x.to, x.value])).toEqual([
      ['t.b0q', 't.b1', 1],
      ['t.b1q', 't.b2', 2],
      ['t.b2q', 't.b3', 3],
    ]);
  });

  it('o tablet: fica a 1ª grade; quem abre (pelas falas), quem fecha, as condições por etapa', () => {
    const g = reformPlan([sec]).grid!;
    expect(g).not.toBeNull();
    expect(g.keep).toBe('t.g1');
    expect(g.copies).toEqual(['t.g2', 't.g3']);
    expect(g.openers.map((o) => [o.era, o.slide, o.via])).toEqual([
      [1, 't.h1', 't.f1'],
      [2, 't.h2', 't.g2'],
      [3, 't.h3', 't.g3'],
    ]);
    expect(g.closer).toMatch(/^t\.g1\//);
    const conds = g.variants.map((v) => [v.slide, v.cond.op, v.cond.value, v.eras.join(',')]).sort();
    expect(conds).toEqual(
      [
        ['t.g1', '<', 2, '1'],
        ['t.g2', '==', 2, '2'],
        ['t.g3', '>=', 2, '2,3'],
        ['t.g3', '>=', 3, '3'],
        ['t.g3', '>=', 3, '3'],
      ].sort(),
    );
  });

  it('eraCondition: as formas que o construtor faz com UMA comparação; o resto é recusado', () => {
    expect(eraCondition([1, 2, 3], 3)).toBeNull();
    expect(eraCondition([1], 3)).toEqual({ op: '<', value: 2 });
    expect(eraCondition([2, 3], 3)).toEqual({ op: '>=', value: 2 });
    expect(eraCondition([2], 3)).toEqual({ op: '==', value: 2 });
    expect(eraCondition([2, 3], 4)).toBe('unsupported');
    expect(eraCondition([1, 3], 3)).toBe('unsupported');
  });

  it('sem cadeia que sobe (ou com duas) e sem grades: plano vazio', () => {
    const plain = { ...sec, slides: slides.filter((s) => !s.id.startsWith('t.b') && !s.id.startsWith('t.g')) };
    expect(reformPlan([plain as SectionFile])).toEqual({ score: null, grid: null });
  });
});
