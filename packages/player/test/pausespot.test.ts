/**
 * Onde fica o ❚❚ (G7 — `src/pausespot.ts`; achado 5 da aceitação da F0): na faixa lateral quando há;
 * numa tela 16:9 (sem faixa) no primeiro canto LIVRE de objetos com toque; no slide de fala só os `ui`
 * contam. Puro (sem DOM).
 */
import type { Rect, SceneObject } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { interactiveRects, pauseSpot, type PauseGeometry, type ViewLike } from '../src/pausespot.ts';

const geom = (w: number, h: number): PauseGeometry => {
  const scale = Math.min(w / 960, h / 540);
  return {
    viewportW: w,
    viewportH: h,
    scale,
    offsetX: (w - 960 * scale) / 2,
    offsetY: (h - 540 * scale) / 2,
    size: 44,
    margin: 6,
  };
};

const intersects = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('pauseSpot', () => {
  it('celular 800×360 (faixas de 80 px): na faixa da direita, fora do palco', () => {
    const s = pauseSpot(geom(800, 360), [{ x: 900, y: 0, w: 60, h: 60 }]);
    expect(s.corner).toBe('band-right');
    expect(s.onStage).toBe(false);
    expect(s.x).toBeGreaterThanOrEqual(720);
    expect(s.x + 44).toBeLessThanOrEqual(800);
  });

  it('tela mais alta que 16:9 (4:3): na faixa de cima', () => {
    const s = pauseSpot(geom(800, 600), []);
    expect(s.corner).toBe('band-top');
    expect(s.y + 44).toBeLessThanOrEqual((600 - 450) / 2);
  });

  it('16:9 sem faixa: canto de cima à direita livre → fica lá; com a seta "»" lá → vai para outro canto livre', () => {
    const g = geom(960, 540);
    const free = pauseSpot(g, [{ x: 100, y: 400, w: 700, h: 120 }]);
    expect(free.corner).toBe('tr');
    expect(free.onStage).toBe(true);
    expect(free.blocked).toBe(0);
    const arrow: Rect = { x: 880, y: 20, w: 60, h: 40 };
    const moved = pauseSpot(g, [arrow]);
    expect(moved.corner).toBe('tl');
    expect(moved.blocked).toBe(0);
    expect(intersects(moved.stageRect, arrow)).toBe(false);
    // os 4 cantos ocupados: meio da direita
    const corners: Rect[] = [
      { x: 880, y: 0, w: 80, h: 80 },
      { x: 0, y: 0, w: 80, h: 80 },
      { x: 0, y: 460, w: 80, h: 80 },
      { x: 880, y: 460, w: 80, h: 80 },
    ];
    expect(pauseSpot(g, corners).corner).toBe('mr');
  });

  it('prefer (W7): o canto em que o botão JÁ está fica enquanto continuar livre; ocupado, volta à ordem', () => {
    const g = geom(960, 540);
    expect(pauseSpot(g, [], 'bl').corner).toBe('bl');
    expect(pauseSpot(g, [{ x: 0, y: 460, w: 80, h: 80 }], 'bl').corner).toBe('tr');
    // canto que não existe na ordem (faixa): ignorado
    expect(pauseSpot(g, [], 'band-right').corner).toBe('tr');
  });

  it('nenhum lugar livre: o de menor sobreposição (e diz quanto)', () => {
    const s = pauseSpot(geom(960, 540), [
      { x: 0, y: 0, w: 960, h: 80 }, // faixa de cima: tr, tl, tc
      { x: 0, y: 460, w: 960, h: 80 }, // faixa de baixo: bl, br
      { x: 0, y: 200, w: 80, h: 140 }, // meio da esquerda
      { x: 880, y: 200, w: 80, h: 60 }, // meio da direita (cobre só um pedaço)
    ]);
    expect(s.blocked).toBeGreaterThan(0);
    expect(s.onStage).toBe(true);
    expect(s.corner).toBe('mr');
  });

  it('alvo que cobre metade do palco ou mais (vídeo de abertura com clique) não conta', () => {
    const g = geom(960, 540);
    const full = pauseSpot(g, [{ x: 0, y: 0, w: 960, h: 540 }]);
    expect(full).toMatchObject({ corner: 'tr', blocked: 0 });
    // ... mas os alvos pequenos continuam contando junto com ele
    const both = pauseSpot(g, [
      { x: -200, y: -80, w: 1400, h: 760 },
      { x: 880, y: 20, w: 60, h: 40 },
    ]);
    expect(both).toMatchObject({ corner: 'tl', blocked: 0 });
    // menos da metade conta
    expect(pauseSpot(g, [{ x: 480, y: 0, w: 480, h: 260 }]).corner).toBe('tl');
  });

  it('respeita as áreas seguras (recorte da câmera)', () => {
    const s = pauseSpot({ ...geom(960, 540), safe: { top: 0, right: 40, bottom: 0, left: 0 } }, []);
    expect(s.x + 44).toBeLessThanOrEqual(960 - 40);
  });

  it('botões EMPILHADOS (`height`, ⚙ + ⛶ da pausa sobreposta): a coluna inteira conta', () => {
    // 800×360: a coluna de 96 px cabe na faixa lateral (fora do palco)
    const band = pauseSpot({ ...geom(800, 360), height: 96 }, []);
    expect(band).toMatchObject({ corner: 'band-right', onStage: false });
    expect(band.y + 96).toBeLessThanOrEqual(360);
    expect(band.stageRect.h).toBeCloseTo(96 / (360 / 540));
    // 16:9 sem faixa: alvo LOGO ABAIXO de onde um botão só caberia — um botão fica no ↗, a coluna não
    const target: Rect = { x: 880, y: 60, w: 70, h: 30 };
    const g = geom(960, 540);
    expect(pauseSpot(g, [target]).corner).toBe('tr');
    const col = pauseSpot({ ...g, height: 96 }, [target]);
    expect(col).toMatchObject({ corner: 'tl', blocked: 0 });
    expect(intersects({ ...col.stageRect }, target)).toBe(false);
    // embaixo, a coluna sobe a partir da borda (inteira dentro do palco)
    const low = pauseSpot({ ...g, height: 96 }, [{ x: 0, y: 0, w: 960, h: 120 }]);
    expect(low.corner).toBe('bl');
    expect(low.y + 96).toBeLessThanOrEqual(540 - 6);
    // tela mais alta (faixa de cima de 75 px): a coluna não cabe na faixa → sobre o palco
    expect(pauseSpot({ ...geom(800, 600), height: 96 }, []).corner).toBe('tr');
    expect(pauseSpot(geom(800, 600), []).corner).toBe('band-top');
  });
});

function view(objects: SceneObject[], slide: Partial<ViewLike['slide']> = {}): ViewLike {
  const map = new Map<string, { object: SceneObject; baseBounds(): Rect }>();
  const walk = (list: SceneObject[], dx: number, dy: number): void => {
    for (const o of list) {
      map.set(o.id, { object: o, baseBounds: () => ({ x: o.x + dx, y: o.y + dy, w: o.w, h: o.h }) });
      if (o.kind === 'group') walk(o.children, dx, dy);
    }
  };
  walk(objects, 0, 0);
  return { slide: { advance: {}, ...slide }, objects: map };
}

const shape = (id: string, x: number, y: number, extra: Partial<SceneObject> = {}): SceneObject =>
  ({ id, name: id, kind: 'shape', x, y, w: 50, h: 30, geometry: { preset: 'rect' }, ...extra }) as SceneObject;

describe('interactiveRects (o que conta como "objeto com toque")', () => {
  it('clique, hover, link de trecho, item de escolha, campo de texto e gatilho de sequência contam; cenário não', () => {
    const objs: SceneObject[] = [
      shape('bg', 0, 0, { w: 960, h: 540 } as Partial<SceneObject>),
      shape('click', 10, 10, { on: { click: [{ do: 'next' }] } } as Partial<SceneObject>),
      shape('hover', 100, 10, { on: { hover: [{ do: 'next' }] } } as Partial<SceneObject>),
      shape('link', 200, 10, {
        text: { paragraphs: [{ runs: [{ text: 'x', link: { click: [{ do: 'next' }] } }] }] },
      } as unknown as Partial<SceneObject>),
      shape('choice', 300, 10),
      {
        id: 'field',
        name: 'field',
        kind: 'control',
        x: 400,
        y: 10,
        w: 100,
        h: 25,
        control: { type: 'textInput', variable: 'v' },
      } as SceneObject,
      shape('trigger', 500, 10),
      shape('none', 600, 10, { hit: 'none', on: { click: [{ do: 'next' }] } } as Partial<SceneObject>),
    ];
    const rects = interactiveRects(
      view(objs, { choices: { items: ['choice'] }, timeline: { interactive: [{ trigger: 'trigger' }] } }),
    );
    expect(rects.map((r) => r.x).sort((a, b) => a - b)).toEqual([10, 100, 200, 300, 400, 500]);
  });

  it('slide de fala (tapAnywhere): só os `ui` (e filhos de grupo `ui`) contam', () => {
    const objs: SceneObject[] = [
      shape('a', 10, 10, { on: { click: [{ do: 'next' }] } } as Partial<SceneObject>),
      shape('seta', 880, 20, { ui: true, on: { click: [{ do: 'next' }] } } as Partial<SceneObject>),
      {
        id: 'g',
        name: 'g',
        kind: 'group',
        x: 0,
        y: 400,
        w: 200,
        h: 100,
        ui: true,
        children: [shape('g/1', 0, 400, { on: { click: [{ do: 'next' }] } } as Partial<SceneObject>)],
      } as unknown as SceneObject,
    ];
    const rects = interactiveRects(view(objs, { advance: { tapAnywhere: true } }));
    expect(rects.map((r) => r.x).sort((a, b) => a - b)).toEqual([0, 880]);
  });
});
