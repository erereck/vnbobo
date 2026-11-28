// @vitest-environment happy-dom
/**
 * W19 (3ª rodada da caça a bugs) — consertos do grupo player no app (happy-dom, fixture `minimal` com mudanças
 * SINTÉTICAS por teste). Cada bloco nomeia o achado (`local/.cache/w19/CONFIRM.*.json`, privado).
 */
import type { SceneObject, SectionFile, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { boot, defaultFiles, destroyApps, pointer, until } from './support/boot.ts';

afterEach(() => destroyApps());

/** A fala `demo.s257` com "Só deixar avançar quando…" (`when`) e um botão `ui` que libera (`money` = 999). */
function filesWith(when: string | undefined): ReturnType<typeof defaultFiles> {
  const files = defaultFiles();
  const section = files['chapters/demo/main.0.json'] as SectionFile;
  const s257 = section.slides.find((s) => s.id === 'demo.s257') as Slide;
  if (when !== undefined) s257.advance = { ...s257.advance, when };
  const btn = {
    id: 'demo.s257/20',
    name: 'Abrir a porta',
    kind: 'shape',
    x: 700,
    y: 40,
    w: 200,
    h: 60,
    ui: true,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#4472C4' },
    on: { click: [{ do: 'setVar', name: 'money', op: 'set', value: '999' }] },
  } as SceneObject;
  s257.objects = [...s257.objects, btn];
  return files;
}

/** pt do palco → px pelo encaixe (o happy-dom não mede o palco: o mesmo cálculo do `stage.toStage`). */
function px(x: number, y: number): { x: number; y: number } {
  const scale = Math.min(window.innerWidth / 960, window.innerHeight / 540);
  return {
    x: (window.innerWidth - 960 * scale) / 2 + x * scale,
    y: (window.innerHeight - 540 * scale) / 2 + y * scale,
  };
}

describe('REG3-02 — toque no palco segurado pelo "Só deixar avançar quando…"', () => {
  it('com a condição falsa, o toque (fala completa) não avança e os botões `ui` do slide PULSAM; liberada, o toque avança', async () => {
    const { app, root } = await boot('?slide=demo.s257', {
      files: filesWith('money >= 999'),
      deps: { touch: () => true },
    });
    await until(() => app.hooks.slide() === 'demo.s257');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    const game = app.hooks.game?.();
    // a fala termina de aparecer (o 1º toque com o texto ainda aparecendo só o completa)
    await until(() => game?.advance !== undefined && game.view !== null, 3000);
    await new Promise((r) => setTimeout(r, 1500));
    const away = px(480, 200);
    pointer(host, 'pointerdown', 1, away.x, away.y);
    pointer(host, 'pointerup', 1, away.x, away.y);
    await new Promise((r) => setTimeout(r, 300));
    if ((app.hooks.missPulses?.() ?? 0) === 0) {
      // o 1º toque pode ter só completado a fala: o 2º é o que o "Só deixar avançar" segura
      pointer(host, 'pointerdown', 2, away.x, away.y);
      pointer(host, 'pointerup', 2, away.x, away.y);
    }
    // antes: nada acontecia (o player nunca olhava o evento `trigger` do avanço segurado)
    await until(() => (app.hooks.missPulses?.() ?? 0) === 1);
    const btnEl = game?.view?.get('demo.s257/20')?.el as HTMLElement;
    expect(btnEl.classList.contains('nvp-pulse')).toBe(true);
    // o que não é `ui` (não recebe o toque numa fala) não pulsa
    expect(game?.view?.get('demo.s257/9')?.el.classList.contains('nvp-pulse')).toBe(false);
    expect(app.hooks.slide()).toBe('demo.s257');
    // o botão libera; o toque avança (e não pulsa mais nada)
    const on = px(800, 70);
    pointer(host, 'pointerdown', 3, on.x, on.y);
    pointer(host, 'pointerup', 3, on.x, on.y);
    await until(() => game?.state.vars['money'] === 999);
    await new Promise((r) => setTimeout(r, 50));
    pointer(host, 'pointerdown', 4, away.x, away.y);
    pointer(host, 'pointerup', 4, away.x, away.y);
    await until(() => app.hooks.slide() !== 'demo.s257');
    expect(app.hooks.missPulses?.()).toBe(1);
  });

  it('controle: sem a condição o toque avança e nada pulsa', async () => {
    const { app, root } = await boot('?slide=demo.s257', { files: filesWith(undefined), deps: { touch: () => true } });
    await until(() => app.hooks.slide() === 'demo.s257');
    const host = root.querySelector('.nvp-host') as HTMLElement;
    await new Promise((r) => setTimeout(r, 1500));
    const away = px(480, 200);
    for (let i = 1; i <= 2 && app.hooks.slide() === 'demo.s257'; i++) {
      pointer(host, 'pointerdown', i, away.x, away.y);
      pointer(host, 'pointerup', i, away.x, away.y);
      await new Promise((r) => setTimeout(r, 150));
    }
    await until(() => app.hooks.slide() !== 'demo.s257');
    expect(app.hooks.missPulses?.()).toBe(0);
  });
});
