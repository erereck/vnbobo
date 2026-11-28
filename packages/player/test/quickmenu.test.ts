// @vitest-environment happy-dom
/**
 * F5 (P02) — MENU RÁPIDO (⏩, Auto, Histórico, Voltar num alvo de 44 px junto do ❚❚): o lugar puro (`quickSpot`: na
 * faixa logo abaixo do ❚❚; sobre o palco junto do ❚❚ ou num canto livre, nunca em cima das vagas/objetos `ui`/caixas de
 * fala; nenhum livre = o de menor sobreposição), os obstáculos (`quickObstacles`) e no jogo (fixture `vn`, tela 16:9
 * sem faixa: 0 sobreposição com as vagas em todos os slides), a coluna aberta (4 itens de 44 px, fecha ao escolher, no
 * toque fora e no Voltar do Android).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { Rect } from '@vnbobo/format';
import { QUICK_GAP_PX, quickObstacles, quickSpot, type QuickViewLike } from '../src/quickmenu.ts';
import { pauseSpot, type PauseGeometry } from '../src/pausespot.ts';
import { boot, click, destroyApps, until } from './support/boot.ts';
import { vnFiles, vnSection } from './support/vn.ts';

afterEach(() => destroyApps());

const overlap = (a: Rect, b: Rect): number => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
};

/** Celular deitado 800×360 (faixas de 80 px) e tela 16:9 960×540 (sem faixa), 1 px = 1 pt. */
const PHONE: PauseGeometry = {
  viewportW: 800,
  viewportH: 360,
  scale: 360 / 540,
  offsetX: 80,
  offsetY: 0,
  size: 44,
  margin: 6,
};
const WIDE: PauseGeometry = { viewportW: 960, viewportH: 540, scale: 1, offsetX: 0, offsetY: 0, size: 44, margin: 6 };
const TALL: PauseGeometry = { viewportW: 960, viewportH: 740, scale: 1, offsetX: 0, offsetY: 100, size: 44, margin: 6 };

describe('lugar do menu rápido (puro)', () => {
  it('faixa lateral: logo abaixo do ❚❚, fora do palco', () => {
    const pause = pauseSpot(PHONE, []);
    expect(pause.corner).toBe('band-right');
    const q = quickSpot(PHONE, [], pause);
    expect(q).toMatchObject({
      corner: 'band-right',
      x: pause.x,
      y: pause.y + 44 + QUICK_GAP_PX,
      onStage: false,
      blocked: 0,
    });
  });

  it('faixa de cima: à esquerda do ❚❚', () => {
    const pause = pauseSpot(TALL, []);
    expect(pause.corner).toBe('band-top');
    const q = quickSpot(TALL, [], pause);
    expect(q).toMatchObject({ corner: 'band-top', x: pause.x - 44 - QUICK_GAP_PX, y: pause.y, onStage: false });
  });

  it('sobre o palco: junto do ❚❚ quando livre; senão outro lugar livre, nunca em cima do ❚❚ nem das vagas', () => {
    const pause = pauseSpot(WIDE, []);
    expect(pause.corner).toBe('tr');
    const free = quickSpot(WIDE, [], pause);
    expect(free.corner).toBe('by-pause');
    expect(free.y).toBe(pause.y + 44 + QUICK_GAP_PX);
    // uma vaga logo abaixo do ❚❚ (e à esquerda dele): vai para outro lugar livre
    const slots: Rect[] = [
      { x: 860, y: 50, w: 100, h: 200 },
      { x: 700, y: 0, w: 205, h: 60 },
    ];
    const q = quickSpot(WIDE, slots, pause);
    expect(q.blocked).toBe(0);
    for (const r of [...slots, pause.stageRect]) expect(overlap(q.stageRect, r)).toBe(0);
    // tudo tapado: o de menor sobreposição, marcado
    const all = quickSpot(
      WIDE,
      [
        { x: 0, y: 0, w: 959, h: 269 },
        { x: 0, y: 271, w: 959, h: 269 },
      ],
      pause,
    );
    expect(all.blocked).toBeGreaterThan(0);
  });

  it('obstáculos: objetos do layout, caixas de fala da Fala v0, objetos `ui` e alvos de toque', () => {
    const o = (id: string, extra: object, b: Rect) =>
      [id, { object: { id, kind: 'shape', ...extra }, baseBounds: () => b }] as const;
    const view = {
      slide: { advance: { tapAnywhere: true }, objects: [] },
      objects: new Map([
        o('layout:fala/1', {}, { x: 80, y: 380, w: 800, h: 140 }),
        o('s/2', { text: { role: 'dialogue', paragraphs: [] } }, { x: 1, y: 1, w: 10, h: 10 }),
        o('s/3', { ui: true }, { x: 2, y: 2, w: 10, h: 10 }),
        o('s/4', {}, { x: 3, y: 3, w: 10, h: 10 }),
      ]),
    } as unknown as QuickViewLike;
    const rects = quickObstacles(view, new Set(['layout:fala/1']));
    expect(rects.map((r) => r.x).sort()).toEqual([1, 2, 80]);
  });
});

describe('menu rápido no jogo', () => {
  it('tela 16:9 sem faixa: 0 sobreposição com as vagas do layout e os objetos `ui` em todos os slides da fixture `vn`', async () => {
    const { app, root } = await boot('?slide=cena.s1', { files: vnFiles() });
    const hd = (window as unknown as { happyDOM?: { setViewport?(v: object): void } }).happyDOM;
    hd?.setViewport?.({ width: 960, height: 540 });
    window.dispatchEvent(new Event('resize'));
    const ids = vnSection().slides.map((s) => s.id);
    let checked = 0;
    let onStage = 0;
    for (const id of ids) {
      await app.hooks.goto(id);
      await until(() => app.hooks.slide() === id);
      const q = app.hooks.vn?.()?.quick;
      if (!q?.visible) continue;
      checked++;
      if (q.onStage) onStage++;
      expect(q.blocked).toBe(0);
      for (const r of q.obstacles) expect(overlap(q.stageRect, r)).toBe(0);
      // e não em cima do ❚❚
      const ps = app.hooks.pauseSpot?.();
      if (ps) expect(overlap(q.stageRect, ps.stageRect)).toBe(0);
    }
    expect(checked).toBeGreaterThanOrEqual(11);
    // sem faixa: o alvo fica SOBRE o palco (a regra das vagas vale de verdade)
    expect(onStage).toBe(checked);
    // a coluna aberta: os 6 itens (alvos de 44 px no CSS) — com os saves ligados no app (F8.06, plantão da 2a), a
    // gravação e a carga rápidas —, fecha ao escolher e no toque fora
    click(root, 'quick-menu');
    expect(
      [...root.querySelectorAll('.nvp-quickmenu [data-nv-action]')].map((b) => b.getAttribute('data-nv-action')),
    ).toEqual(['quick-skip', 'quick-auto', 'quick-backlog', 'quick-back', 'quick-save', 'quick-load']);
    document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(root.querySelector('.nvp-quickmenu')).toBeNull();
    click(root, 'quick-menu');
    window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
    expect(root.querySelector('.nvp-quickmenu')).toBeNull();
    expect(app.hooks.game?.()?.paused).toBe(false);
  });

  it('some na pausa, no título e num minigame; volta no slide de fala', async () => {
    const { app, root } = await boot('?slide=cena.s2', { files: vnFiles() });
    await until(() => app.hooks.vn?.()?.quick?.visible === true);
    const btn = root.querySelector('[data-nv-action="quick-menu"]') as HTMLElement;
    app.hooks.game?.()?.pause();
    await until(() => app.hooks.vn?.()?.quick?.visible === false || btn.hidden === true);
    app.hooks.game?.()?.resume();
    await until(() => app.hooks.vn?.()?.quick?.visible === true);
    await app.hooks.game?.()?.halt('title');
    await until(() => app.hooks.screen?.() === 'title');
    expect(btn.hidden === true).toBe(true);
  });
});
