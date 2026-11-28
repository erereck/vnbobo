// @vitest-environment happy-dom
/**
 * G7b (`docs/PLANO_F2.md` — entrada de toque no runtime): o player DESENHA o cursor de toque dos labirintos de hover
 * (o runtime diz onde, pelo `TOUCH_CURSOR_EVENT`) e tira o ❚❚ do caminho do mouse num minigame rodando (pedido 6b
 * da G4). O comportamento do cursor (ganho, varredura, troca de slide…) é testado no runtime
 * (`runtime/test/dom-adapters.test.ts`); aqui, o desenho e a ligação com o jogo de verdade (fixture `minimal`).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SectionFile, Slide } from '@vnbobo/format';
import { TOUCH_CURSOR_EVENT, defineModule, type ModuleContext, type TouchCursorDetail } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import { HINT_LEARNED_PT, TOUCH_CURSOR_HINT, attachTouchCursor } from '../src/touchcursor.ts';
import { boot, defaultFiles, destroyApps, pointer, until } from './support/boot.ts';

afterEach(() => destroyApps());

const send = (host: HTMLElement, detail: TouchCursorDetail | null): void => {
  host.dispatchEvent(new CustomEvent(TOUCH_CURSOR_EVENT, { detail }));
};

describe('cursor de toque: desenho (touchcursor.ts)', () => {
  it('desenha no ponto do runtime pelo encaixe do palco (px = deslocamento + pt × escala), esconde com null, acompanha o encaixe e sai no destroy', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    let fit = { scale: 2 / 3, offsetX: 40, offsetY: 0 };
    const layer = attachTouchCursor({ root, host, fit: () => fit });
    const el = (): HTMLElement | null => root.querySelector('.nvp-touchcursor');
    expect(el()).toBeNull();
    send(host, { x: 30, y: 60 });
    expect(el()?.hidden).toBe(false);
    expect(el()?.style.left).toBe('60px');
    expect(el()?.style.top).toBe('40px');
    // o ponto de teste marcado no centro e nada que pegue toque
    expect(el()?.querySelector('.nvp-touchcursor-dot')).not.toBeNull();
    expect(el()?.getAttribute('aria-hidden')).toBe('true');
    expect(layer.state()).toMatchObject({ x: 30, y: 60 });
    // redimensionou (Android 960×540, sem faixa)
    fit = { scale: 1, offsetX: 0, offsetY: 0 };
    layer.refresh();
    expect(el()?.style.left).toBe('30px');
    send(host, null);
    expect(el()?.hidden).toBe(true);
    expect(layer.state()).toBeNull();
    send(host, { x: 1, y: 2 });
    layer.destroy();
    expect(el()).toBeNull();
    // depois do destroy, o evento não desenha mais nada
    send(host, { x: 5, y: 5 });
    expect(el()).toBeNull();
    root.remove();
  });

  it('dica de 1ª vez (W7): aparece com o cursor, do lado LONGE dele; some no 1º arrasto; depois de guiar de verdade não volta', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    const fit = { scale: 1, offsetX: 0, offsetY: 0 };
    const layer = attachTouchCursor({ root, host, fit: () => fit });
    const hint = (): HTMLElement | null => root.querySelector('.nvp-touchhint');
    // apareceu embaixo (y grande) → dica EM CIMA, com o texto da regra
    send(host, { x: 100, y: 700 });
    expect(hint()?.hidden).toBe(false);
    expect(hint()?.textContent).toBe(TOUCH_CURSOR_HINT);
    expect(hint()?.classList.contains('nvp-touchhint-top')).toBe(true);
    expect(layer.state()?.hint).toBe(TOUCH_CURSOR_HINT);
    // o 1º arrasto: some
    send(host, { x: 105, y: 700 });
    expect(hint()?.hidden).toBe(true);
    expect(layer.state()?.hint).toBeNull();
    // saiu do labirinto e entrou noutro (andou pouco): a dica volta, agora embaixo (cursor em cima)
    send(host, null);
    send(host, { x: 100, y: 10 });
    expect(hint()?.hidden).toBe(false);
    expect(hint()?.classList.contains('nvp-touchhint-bottom')).toBe(true);
    // guiou de verdade (≥ HINT_LEARNED_PT somados): a dica não volta mais nesta visita
    for (let i = 1; i <= 10; i++) send(host, { x: 100 + i * (HINT_LEARNED_PT / 8), y: 10 });
    send(host, null);
    send(host, { x: 100, y: 10 });
    expect(hint()?.hidden).toBe(true);
    // sem dica (opção `hint: null`): nada aparece
    layer.destroy();
    expect(hint()).toBeNull();
    const quiet = attachTouchCursor({ root, host, fit: () => fit, hint: null });
    send(host, { x: 1, y: 1 });
    expect(hint()).toBeNull();
    quiet.destroy();
    root.remove();
  });

  it('CSS: anel de pelo menos 44 px (o alvo mínimo do projeto), centrado no ponto, sem pegar toque, escondido com `hidden`', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/style.css'), 'utf8');
    const rule = (sel: string): string => {
      const m = css.match(new RegExp(`\\n${sel.replace(/[.[\]]/g, '\\$&')} \\{([^}]*)\\}`));
      return m?.[1] ?? '';
    };
    const ring = rule('.nvp-touchcursor');
    expect(ring).toMatch(/width: max\(44px, var\(--vnbobo-touch-min\)\)/);
    expect(ring).toMatch(/height: max\(44px, var\(--vnbobo-touch-min\)\)/);
    expect(ring).toMatch(/transform: translate\(-50%, -50%\)/);
    expect(ring).toMatch(/pointer-events: none/);
    expect(rule('.nvp-touchcursor[hidden]')).toMatch(/display: none/);
  });
});

/** A fixture com um LABIRINTO de hover (zona de início, parede, alvo) no lugar do `demo.s259`. */
function filesWithMaze(): ReturnType<typeof defaultFiles> {
  const files = defaultFiles();
  const sec = files['chapters/demo/main.0.json'] as SectionFile;
  const maze: Slide = {
    id: 'demo.s259',
    hidden: false,
    background: { type: 'solid', color: '#000000' },
    advance: { onClick: false },
    touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } },
    objects: [
      {
        id: 'demo.s259/1',
        name: 'parede',
        kind: 'shape',
        x: 100,
        y: 0,
        w: 40,
        h: 100,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#FF0000' },
        on: { hover: [{ do: 'goto', slide: 'demo.s256' }] },
      },
    ],
  };
  sec.slides = sec.slides.map((s) => (s.id === 'demo.s259' ? maze : s));
  return files;
}

describe('cursor de toque no player (jogo de verdade)', () => {
  it('no labirinto, o 1º toque mostra o cursor no centro da zona (gancho touchCursor) com a dica de 1ª vez; arrastar o move e tira a dica; sair do labirinto o esconde', async () => {
    const { app, root } = await boot('?slide=demo.s259', { files: filesWithMaze(), deps: { touch: () => true } });
    await until(() => app.hooks.slide() === 'demo.s259');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    expect(app.hooks.touchCursor?.()).toBeNull();
    pointer(host, 'pointerdown', 1, 600, 300);
    await until(() => app.hooks.touchCursor?.() != null);
    expect(app.hooks.touchCursor?.()).toMatchObject({ x: 25, y: 50 });
    // dica de 1ª vez (W7): o que fazer com o anel
    expect(app.hooks.touchCursor?.()?.hint).toBe(TOUCH_CURSOR_HINT);
    const el = root.querySelector('.nvp-touchcursor') as HTMLElement;
    expect(el.hidden).toBe(false);
    const left0 = Number.parseFloat(el.style.left);
    pointer(host, 'pointermove', 1, 640, 300);
    await until(() => (app.hooks.touchCursor?.()?.x ?? 0) > 25);
    expect(Number.parseFloat(el.style.left)).toBeGreaterThan(left0);
    expect(app.hooks.touchCursor?.()?.hint).toBeNull();
    pointer(host, 'pointerup', 1, 640, 300);
    // fora do labirinto: escondido
    await app.hooks.goto('demo.s256');
    await until(() => app.hooks.touchCursor?.() === null);
    expect(el.hidden).toBe(true);
  });
});

describe('❚❚ com o MOUSE num minigame (G7b — pedido 6b da G4)', () => {
  /** Módulo de teste no lugar do `battle` da fixture (roda até o teste mandar vencer). */
  const idle = defineModule({
    id: 'battle',
    onTick(ctx: ModuleContext) {
      if (ctx.input.pressed('confirm')) ctx.go.win();
    },
    devWin(ctx: ModuleContext) {
      ctx.go.win();
    },
  });
  const pauseBtn = (root: HTMLElement): HTMLElement | null => root.querySelector('[data-nv-action="pause"]');

  it('PC (mouse): sem ❚❚ enquanto o minigame roda — Esc pausa; ao voltar a um slide comum ele volta', async () => {
    const { app, root } = await boot('?slide=demo.s258', { deps: { modules: [idle], touch: () => false } });
    await until(() => (app.hooks.game?.()?.stats().frames ?? 0) > 3);
    expect(app.hooks.slide()).toBe('demo.s258');
    expect(pauseBtn(root)).toBeNull();
    expect(app.hooks.pauseSpot?.()).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' }));
    await until(() => app.hooks.game?.()?.paused === true);
    app.hooks.game?.()?.resume();
    await until(() => app.hooks.game?.()?.paused === false);
    expect(pauseBtn(root)).toBeNull();
    // o minigame termina (onWin → demo.s259, slide comum): o ❚❚ volta
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter' }));
    await until(() => app.hooks.slide() === 'demo.s259');
    await until(() => pauseBtn(root) !== null);
  });

  it('toque: o ❚❚ fica no minigame; o mesmo aparelho passando ao mouse o tira e o toque o devolve', async () => {
    const { app, root } = await boot('?slide=demo.s258', { deps: { modules: [idle], touch: () => true } });
    await until(() => (app.hooks.game?.()?.stats().frames ?? 0) > 3);
    expect(pauseBtn(root)).not.toBeNull();
    window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', clientX: 10, clientY: 10 }));
    await until(() => pauseBtn(root) === null);
    window.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', clientX: 10, clientY: 10 }));
    await until(() => pauseBtn(root) !== null);
  });

  it('modo história (o cartão no lugar do minigame): o ❚❚ fica, mesmo com o mouse', async () => {
    const files = defaultFiles();
    const project = files['project.json'] as { player: { storyMode?: boolean } };
    project.player.storyMode = true;
    const { app, root } = await boot('?slide=demo.s258', { files, deps: { modules: [idle], touch: () => false } });
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    expect(app.hooks.slide()).toBe('demo.s258');
    expect(pauseBtn(root)).not.toBeNull();
  });
});
