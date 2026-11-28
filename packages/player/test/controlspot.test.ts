// @vitest-environment happy-dom
/**
 * Direcional fora do que o jogador precisa ler (W7, aceitação dos jogos — `src/controlspot.ts`). Números SINTÉTICOS
 * no mesmo desenho das cirurgias medidas (quatro respostas 2 × 2, caixas de 267 × 58 pt num palco de 960 × 540 pt):
 * a 800 × 360 (Android deitado, faixas de 80 px) o direcional de 168 px no canto de baixo à esquerda cobria a caixa de
 * baixo à esquerda.
 */
import type { Rect } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  DPAD_CLEARANCE_PX,
  DPAD_COMPACT_ARM_PX,
  DPAD_MAX_CENTER_FRAC,
  contentRects,
  dpadSpot,
  shownNow,
  type DpadGeometry,
} from '../src/controlspot.ts';

/** Android 800 × 360: palco de 960 × 540 pt encaixado a 2/3 px por pt, faixas de 80 px. */
const android: DpadGeometry = {
  viewportW: 800,
  viewportH: 360,
  scale: 360 / 540,
  offsetX: 80,
  offsetY: 0,
  arm: 56,
  margin: 10,
};
/** Tela 16:9 com toque (960 × 540, sem faixa). */
const wide: DpadGeometry = { ...android, viewportW: 960, viewportH: 540, scale: 1, offsetX: 0 };

/** Quatro respostas 2 × 2 (esquerda/direita, em cima/embaixo). */
const grid = (topY: number, bottomY: number): Rect[] => [
  { x: 56, y: topY, w: 267, h: 58 },
  { x: 637, y: topY, w: 267, h: 58 },
  { x: 56, y: bottomY, w: 267, h: 58 },
  { x: 637, y: bottomY, w: 267, h: 58 },
];

const toPx = (g: DpadGeometry, r: Rect): Rect => ({
  x: g.offsetX + r.x * g.scale,
  y: g.offsetY + r.y * g.scale,
  w: r.w * g.scale,
  h: r.h * g.scale,
});
const overlaps = (a: Rect, b: Rect): boolean =>
  Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);

describe('dpadSpot (controlspot.ts)', () => {
  it('nada embaixo à esquerda: o lugar de sempre (canto de baixo à esquerda, braço de 56 px)', () => {
    const s = dpadSpot(android, grid(97, 433).slice(0, 2));
    expect(s).toMatchObject({
      left: 10,
      top: 360 - 10 - 168,
      size: 168,
      arm: 56,
      compact: false,
      blocked: 0,
      standard: true,
    });
  });

  it('respostas 2 × 2 com a de baixo à esquerda na altura do direcional: ele sai de cima dela (livre, ainda na metade esquerda)', () => {
    for (const g of [android, wide]) {
      const boxes = grid(159, 349);
      const s = dpadSpot(g, boxes);
      expect(s.blocked).toBe(0);
      expect(s.standard).toBe(false);
      const pad = { x: s.left, y: s.top, w: s.size, h: s.size };
      for (const b of boxes) expect(overlaps(pad, toPx(g, b))).toBe(false);
      // folga até a caixa e o centro sem passar da metade da tela (o OK fica à direita)
      expect(s.left).toBeGreaterThanOrEqual(
        toPx(g, boxes[2] as Rect).x + toPx(g, boxes[2] as Rect).w + DPAD_CLEARANCE_PX,
      );
      expect(s.left + s.size / 2).toBeLessThanOrEqual(g.viewportW * DPAD_MAX_CENTER_FRAC + 0.01);
    }
  });

  it('a faixa de baixo toda ocupada: tenta o COMPACTO (44 px); sem lugar, o de menor sobreposição (blocked > 0)', () => {
    // caixa larga na altura do direcional normal, mas acima do compacto
    const tall = [{ x: 0, y: 272, w: 700, h: 45 }];
    const c = dpadSpot(android, tall);
    expect(c).toMatchObject({ compact: true, arm: DPAD_COMPACT_ARM_PX, size: DPAD_COMPACT_ARM_PX * 3, blocked: 0 });
    // uma faixa de texto que cobre a altura inteira de baixo: ninguém fica livre
    const band = [{ x: 0, y: 380, w: 940, h: 160 }];
    const b = dpadSpot(android, band);
    expect(b.blocked).toBeGreaterThan(0);
    // o compacto cobre menos que o normal no mesmo lugar
    expect(b.compact).toBe(true);
  });

  it('caixas de meio palco ou mais (fundo, botão invisível de tela cheia) não contam', () => {
    expect(dpadSpot(android, [{ x: 0, y: 0, w: 960, h: 540 }]).standard).toBe(true);
  });
});

describe('contentRects / shownNow', () => {
  const bounds = (r: Rect) => () => r;
  it('conta texto e alvos de toque visíveis ou que VÃO aparecer; ignora texto vazio, grupos e o oculto no slide (mesmo dentro de grupo oculto) até o runtime mostrar', () => {
    const el = (hidden = false): HTMLElement => {
      const d = document.createElement('div');
      if (hidden) d.style.visibility = 'hidden';
      document.body.appendChild(d);
      return d;
    };
    const shape = (id: string, text: string, extra: object = {}) => ({
      id,
      kind: 'shape',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      text: { paragraphs: [{ runs: [{ text }] }] },
      ...extra,
    });
    const objects = new Map<string, { object: never; el: HTMLElement; baseBounds(): Rect }>([
      ['a', { object: shape('a', 'Resposta') as never, el: el(), baseBounds: bounds({ x: 1, y: 1, w: 5, h: 5 }) }],
      ['b', { object: shape('b', '   ') as never, el: el(), baseBounds: bounds({ x: 2, y: 2, w: 5, h: 5 }) }],
      // oculta no slide e ainda escondida: não conta
      [
        'c',
        {
          object: shape('c', 'Escondida', { hidden: true }) as never,
          el: el(true),
          baseBounds: bounds({ x: 3, y: 3, w: 5, h: 5 }),
        },
      ],
      // NÃO oculta no slide, ainda invisível (entra com animação — as respostas da cirurgia): conta
      [
        'e',
        { object: shape('e', 'Vai entrar') as never, el: el(true), baseBounds: bounds({ x: 5, y: 5, w: 5, h: 5 }) },
      ],
      // dentro de um grupo oculto no slide: não conta
      [
        'f',
        {
          object: shape('f', 'No grupo oculto') as never,
          el: el(true),
          baseBounds: bounds({ x: 6, y: 6, w: 5, h: 5 }),
        },
      ],
      // oculta no slide mas o runtime MOSTROU: conta
      [
        'k',
        {
          object: shape('k', 'Mostrada', { hidden: true }) as never,
          el: el(),
          baseBounds: bounds({ x: 7, y: 7, w: 5, h: 5 }),
        },
      ],
      [
        'd',
        {
          object: shape('d', '', { on: { click: [{ do: 'next' }] } }) as never,
          el: el(),
          baseBounds: bounds({ x: 4, y: 4, w: 5, h: 5 }),
        },
      ],
      [
        'g',
        {
          object: { id: 'g', kind: 'group', children: [] } as never,
          el: el(),
          baseBounds: bounds({ x: 9, y: 9, w: 99, h: 99 }),
        },
      ],
    ]);
    const slide = {
      objects: [
        ...['a', 'b', 'c', 'd', 'e', 'k'].map((id) => objects.get(id)?.object as never),
        { id: 'hg', kind: 'group', hidden: true, children: [objects.get('f')?.object] } as never,
      ],
    };
    expect(
      contentRects({ slide, objects })
        .map((r) => r.x)
        .sort(),
    ).toEqual([1, 4, 5, 7]);
    // figura pequena sem texto (a seta da cirurgia): só com `spriteMaxArea`, e só as pequenas
    const sprite = { id: 's', kind: 'shape', x: 0, y: 0, w: 4, h: 4 } as never;
    const big = { id: 'z', kind: 'image', x: 0, y: 0, w: 99, h: 99 } as never;
    objects.set('s', { object: sprite, el: el(), baseBounds: bounds({ x: 8, y: 8, w: 4, h: 4 }) });
    objects.set('z', { object: big, el: el(), baseBounds: bounds({ x: 9, y: 9, w: 99, h: 99 }) });
    expect(
      contentRects({ slide, objects })
        .map((r) => r.x)
        .sort(),
    ).toEqual([1, 4, 5, 7]);
    // (a forma com texto VAZIO também é figura sem texto)
    expect(
      contentRects({ slide, objects }, { spriteMaxArea: 100 })
        .map((r) => r.x)
        .sort(),
    ).toEqual([1, 2, 4, 5, 7, 8]);
    const inner = document.createElement('span');
    const outer = el(true);
    outer.appendChild(inner);
    expect(shownNow(inner)).toBe(false);
    expect(shownNow(null)).toBe(true);
  });
});
