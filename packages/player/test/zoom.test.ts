// @vitest-environment happy-dom
/**
 * F5 (P02) — LUPA por toque longo (pedido GAMES (5)): o foco puro (`pickZoomFocus`: o de cima com texto pequeno, subindo
 * até o grupo inteiro; nunca um fundo de tela cheia) e no jogo, numa "carta" SINTÉTICA (grupo de formas com texto
 * pequeno, como as da batalha do SUB): o dedo parado 500 ms abre a lupa com o menor texto ≥ 16 px CSS e a carta NÃO é
 * jogada (o runtime recebe `pointercancel`); o toque curto continua jogando a carta; arrastar anda; tocar, Esc e o
 * Voltar do Android fecham; `contextmenu` bloqueado no palco.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Game } from '@vnbobo/runtime';
import type { SceneObject, Slide } from '@vnbobo/format';
import { ZOOM_CONFIG, pickZoomFocus, type ZoomCandidate } from '../src/zoom.ts';
import type { PlayerApp } from '../src/app.ts';
import { boot, destroyApps, pointer, until } from './support/boot.ts';
import { filesFor, vnProject } from './support/vn.ts';

afterEach(() => destroyApps());

const cand = (id: string, x: number, y: number, w: number, h: number, z: number, extra: Partial<ZoomCandidate> = {}) =>
  ({ id, bounds: { x, y, w, h }, z, depth: 0, group: false, minTextPx: Infinity, ...extra }) as ZoomCandidate;

describe('foco da lupa (puro)', () => {
  const stage = { w: 960, h: 540 };
  it('o objeto de cima com texto pequeno, subindo até o grupo de nível mais alto (a carta inteira)', () => {
    const cs = [
      cand('fundo', 0, 0, 960, 540, 0, { minTextPx: 6 }),
      cand('carta', 100, 300, 100, 160, 1, { group: true, depth: 0, minTextPx: 6 }),
      cand('imagem', 100, 300, 100, 100, 2, { depth: 1 }),
      cand('desc', 100, 410, 100, 50, 3, { depth: 1, minTextPx: 6 }),
    ];
    const parents = new Map<string, string | null>([
      ['fundo', null],
      ['carta', null],
      ['imagem', 'carta'],
      ['desc', 'carta'],
    ]);
    expect(pickZoomFocus(cs, { x: 150, y: 430 }, stage, parents)?.id).toBe('carta');
    // dedo na FIGURA da carta (sem texto): a carta (o grupo tem texto pequeno)
    expect(pickZoomFocus(cs, { x: 150, y: 330 }, stage, parents)?.id).toBe('carta');
    // fora da carta: só o fundo de tela cheia — nunca foco
    expect(pickZoomFocus(cs, { x: 600, y: 100 }, stage, parents)).toBeNull();
    // texto grande não é foco
    const big = [cand('t', 0, 0, 200, 50, 0, { minTextPx: 20 })];
    expect(pickZoomFocus(big, { x: 10, y: 10 }, stage, new Map([['t', null]]))).toBeNull();
  });
});

const shape = (id: string, x: number, y: number, w: number, h: number, t?: string, size = 8): SceneObject =>
  ({
    id,
    name: id,
    kind: 'shape',
    x,
    y,
    w,
    h,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#334455' },
    ...(t
      ? {
          text: {
            insets: { l: 2, t: 2, r: 2, b: 2 },
            anchor: 't',
            wrap: true,
            autofit: 'none',
            paragraphs: [{ runs: [{ text: t, font: 'Carlito', size, color: '#FFFFFF' }] }],
          },
        }
      : {}),
  }) as SceneObject;

/** Uma "mão" de duas cartas (grupos com nome 10 pt e descrição 7 pt); tocar numa carta a joga (`jogadas` +1). */
function cardsFiles() {
  const project = vnProject();
  project.id = 'cartas';
  project.start = 'm.s1';
  project.variables = [{ name: 'jogadas', type: 'number', initial: 0, scope: 'series' }] as typeof project.variables;
  const card = (n: number, x: number): SceneObject =>
    ({
      id: `m.s1/${n}0`,
      name: `Carta${n}`,
      kind: 'group',
      x,
      y: 300,
      w: 120,
      h: 200,
      on: { click: [{ do: 'setVar', name: 'jogadas', op: 'add', value: '1' }] },
      children: [
        shape(`m.s1/${n}1`, 0, 0, 120, 200),
        shape(`m.s1/${n}2`, 0, 120, 120, 20, `Carta ${n}`, 10),
        shape(`m.s1/${n}3`, 0, 140, 120, 60, 'Descrição pequena de força 10 que trava o adversário.', 7),
      ],
    }) as SceneObject;
  const slide = {
    id: 'm.s1',
    hidden: false,
    kind: 'exploration',
    background: { type: 'solid', color: '#101010' },
    objects: [card(1, 100), card(2, 300)],
    advance: { onClick: false },
  } as unknown as Slide;
  project.chapters = [
    {
      id: 'm',
      title: 'Mão',
      start: 'm.s1',
      kind: 'story',
      onEnd: 'endShow',
      sections: [{ id: 'main', title: 'Mão', file: 'chapters/m/main.json', slides: ['m.s1'] }],
    },
  ] as typeof project.chapters;
  return filesFor(project, {
    'chapters/m/main.json': { format: 'novelo/1', chapter: 'm', section: 'main', slides: [slide] } as never,
  });
}

/** px do cliente de um ponto do palco (a conta do `stage.toStage`, ao contrário). */
function client(app: PlayerApp, x: number, y: number): { x: number; y: number } {
  const fit = (app as unknown as { lastFit: { scale: number; offsetX: number; offsetY: number } }).lastFit;
  return { x: fit.offsetX + x * fit.scale, y: fit.offsetY + y * fit.scale };
}

describe('lupa no jogo', () => {
  it('toque longo amplia a carta (texto ≥ 16 px) sem jogá-la; toque curto joga; tocar na lente fecha', async () => {
    const { app, root } = await boot('?slide=m.s1', { files: cardsFiles(), deps: { touch: () => true } });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'm.s1');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    const p = client(app, 160, 470);
    // toque CURTO: a carta é jogada
    pointer(host, 'pointerdown', 1, p.x, p.y);
    pointer(host, 'pointerup', 1, p.x, p.y);
    await until(() => g.state.vars['jogadas'] === 1);
    // toque LONGO: a lupa abre na carta, e a carta NÃO é jogada
    pointer(host, 'pointerdown', 2, p.x, p.y);
    await new Promise((r) => setTimeout(r, ZOOM_CONFIG.holdMs + 80));
    const z = app.hooks.vn?.()?.zoom;
    expect(z?.open).toBe(true);
    expect(z?.focus).toBe('m.s1/10');
    expect(z?.zoomedTextPx).toBeGreaterThanOrEqual(ZOOM_CONFIG.targetPx);
    expect(z?.textPx).toBeLessThan(ZOOM_CONFIG.smallTextPx);
    expect(root.querySelector('.nvp-zoom [data-nv-zoom-id="m.s1/13"]')).not.toBeNull();
    expect(root.querySelector('.nvp-zoom [data-nv-id]')).toBeNull();
    pointer(host, 'pointerup', 2, p.x, p.y);
    await new Promise((r) => setTimeout(r, 60));
    expect(g.state.vars['jogadas']).toBe(1);
    expect(app.hooks.vn?.()?.zoom.open).toBe(true);
    // tocar (sem arrastar) na lente fecha — e não joga nada
    const lens = root.querySelector('.nvp-zoom') as HTMLElement;
    pointer(lens, 'pointerdown', 3, 400, 200);
    pointer(lens, 'pointerup', 3, 400, 200);
    expect(app.hooks.vn?.()?.zoom.open).toBe(false);
    await new Promise((r) => setTimeout(r, 60));
    expect(g.state.vars['jogadas']).toBe(1);
  });

  it('arrastar antes dos 500 ms não abre (é arrasto); fora de texto pequeno não abre; Voltar e Esc fecham', async () => {
    const { app, root } = await boot('?slide=m.s1', { files: cardsFiles(), deps: { touch: () => true } });
    await until(() => app.hooks.slide() === 'm.s1');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    const p = client(app, 160, 470);
    pointer(host, 'pointerdown', 1, p.x, p.y);
    pointer(host, 'pointermove', 1, p.x + 40, p.y);
    await new Promise((r) => setTimeout(r, ZOOM_CONFIG.holdMs + 80));
    expect(app.hooks.vn?.()?.zoom.open).toBe(false);
    pointer(host, 'pointerup', 1, p.x + 40, p.y);
    // longe das cartas (só o fundo)
    const far = client(app, 800, 100);
    pointer(host, 'pointerdown', 2, far.x, far.y);
    await new Promise((r) => setTimeout(r, ZOOM_CONFIG.holdMs + 80));
    expect(app.hooks.vn?.()?.zoom.open).toBe(false);
    pointer(host, 'pointerup', 2, far.x, far.y);
    // abre e fecha pelo Voltar do Android
    pointer(host, 'pointerdown', 3, p.x, p.y);
    await new Promise((r) => setTimeout(r, ZOOM_CONFIG.holdMs + 80));
    expect(app.hooks.vn?.()?.zoom.open).toBe(true);
    pointer(host, 'pointerup', 3, p.x, p.y);
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    expect(app.hooks.vn?.()?.zoom.open).toBe(false);
    expect(app.hooks.game?.()?.paused).toBe(false);
    // Esc
    pointer(host, 'pointerdown', 4, p.x, p.y);
    await new Promise((r) => setTimeout(r, ZOOM_CONFIG.holdMs + 80));
    pointer(host, 'pointerup', 4, p.x, p.y);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(app.hooks.vn?.()?.zoom.open).toBe(false);
    expect(app.hooks.game?.()?.paused).toBe(false);
    // o menu do toque longo do sistema não abre no palco
    const ev = new Event('contextmenu', { bubbles: true, cancelable: true });
    host.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
  });
});
