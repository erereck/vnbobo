// @vitest-environment happy-dom
/**
 * F8.07 no JOGO (DOM): o contador do runtime num capítulo SINTÉTICO com 20 tremores (o gancho `effectAllowed` que o
 * `game-runtime.ts` já chama a cada slide), a vibração dos tremores (espião no lugar de `navigator.vibrate`), as
 * transições com "Reduzir movimento" e o `RenderContext.motion` pela raiz marcada (Filtro do Slide sem granulação
 * animada). Projetos SINTÉTICOS.
 */
import { emptyPlayerProfile, type Effect, type EffectIntensity, type PlayerPrefs, type Slide } from '@vnbobo/format';
import { renderSlide } from '@vnbobo/render';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { effectCounts, resetEffectCounts } from '../src/core/effect-filter.ts';
import { MOVING_TRANSITIONS, runTransition } from '../src/dom/browser.ts';
import {
  MOTION_ATTR,
  SHAKE_VIBRATION_MS,
  attachShakeVibration,
  renderMotion,
  transitionPrefs,
} from '../src/dom/effect-prefs.ts';
import { ASSETS, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  resetEffectCounts();
});

function marked(obj: string, intensity: EffectIntensity): Effect {
  return {
    target: { object: obj },
    class: 'emph',
    start: 'with',
    delay: 0,
    intensity,
    behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
  };
}

/** 20 slides que passam sozinhos, cada um com um tremor marcado (e um clarão a cada 4). */
function shakyChapter(): Slide[] {
  return Array.from({ length: 20 }, (_, i) => {
    const id = `cap9.s${i + 1}`;
    const effects = [marked(`${id}/1`, 'shake')];
    if (i % 4 === 0) effects.push(marked(`${id}/1`, 'flash'));
    return simpleSlide(id, {
      advance: { onClick: false, afterMs: 20 },
      timeline: { main: [{ trigger: 'auto', effects }] },
    });
  });
}

async function playChapter(prefs: Partial<PlayerPrefs>): Promise<TestGame> {
  const slides = shakyChapter();
  const profile = emptyPlayerProfile('sintetico');
  Object.assign(profile.prefs, prefs);
  const g = await makeGame({ project: syntheticProject(slides), slides, extra: { profile } });
  games.push(g);
  await g.game.start();
  await until(g, () => g.game.slide?.id === 'cap9.s20');
  await g.sched.advance(100);
  return g;
}

describe('o contador do runtime (Effect.intensity) num capítulo com 20 tremores', () => {
  it('sem preferência: 20 tremores executados', async () => {
    resetEffectCounts();
    await playChapter({});
    expect(effectCounts().ran.shake).toBe(20);
    expect(effectCounts().ran.flash).toBe(5);
  });

  it('"Reduzir tremores": 0 executados (20 pulados); os clarões seguem', async () => {
    resetEffectCounts();
    await playChapter({ reduceShake: true });
    expect(effectCounts().ran.shake).toBe(0);
    expect(effectCounts().skipped.shake).toBe(20);
    expect(effectCounts().ran.flash).toBe(5);
  });

  it('"Reduzir flashes": 0 clarões executados', async () => {
    resetEffectCounts();
    await playChapter({ reduceFlashes: true });
    expect(effectCounts().ran.flash).toBe(0);
    expect(effectCounts().ran.shake).toBe(20);
  });
});

describe('vibração nos tremores (espião no lugar de navigator.vibrate)', () => {
  for (const [label, prefs, calls] of [
    ['vibrate + sem "Reduzir tremores" → 1 por tremor', { vibrate: true }, 20],
    ['vibrate + "Reduzir tremores" → 0', { vibrate: true, reduceShake: true }, 0],
    ['sem vibrate → 0', {}, 0],
  ] as const) {
    it(label, async () => {
      const spy = vi.fn(() => true);
      const live: PlayerPrefs = { ...emptyPlayerProfile('sintetico').prefs, ...prefs };
      const off = attachShakeVibration(() => live, { vibrate: spy });
      try {
        await playChapter(prefs);
      } finally {
        off();
      }
      expect(spy).toHaveBeenCalledTimes(calls);
      if (calls) expect(spy).toHaveBeenCalledWith(SHAKE_VIBRATION_MS);
    });
  }

  it('sem navigator.vibrate (PC sem a API, iPhone): nada, sem erro', () => {
    const off = attachShakeVibration(() => ({ vibrate: true }), {});
    off();
    expect(attachShakeVibration(() => ({ vibrate: true }), undefined)).toBeTypeOf('function');
  });
});

describe('"Reduzir movimento" nas transições e no render', () => {
  it('as opções de transição carregam a preferência; Morph/empurrar/cobrir/puxar/zoom viram esmaecer', async () => {
    const project = { player: { reduceFlashes: false } } as never;
    expect(transitionPrefs({ reduceMotion: true }, project)).toEqual({ reduceFlashes: false, reduceMotion: true });
    expect(transitionPrefs({}, project)).toEqual({ reduceFlashes: false, reduceMotion: false });
    expect([...MOVING_TRANSITIONS].sort()).toEqual(['cover', 'morph', 'pull', 'push', 'zoom']);
    // cada valor escrito em `style.transform` (o fim da transição limpa o estilo: olha-se o caminho)
    const writes: string[] = [];
    const view = (): { root: HTMLElement } => {
      const root = document.createElement('div');
      const style = new Proxy({} as Record<string | symbol, unknown>, {
        set(t, k, v) {
          if (k === 'transform') writes.push(String(v));
          t[k] = v;
          return true;
        },
        get: (t, k) => (k === 'removeProperty' || k === 'setProperty' ? () => undefined : (t[k] ?? '')),
      });
      Object.defineProperty(root, 'style', { configurable: true, value: style });
      document.body.appendChild(root);
      return { root };
    };
    const done = new AbortController();
    done.abort(); // o passo final na hora (o tween termina já)
    const a = view();
    await runTransition(view() as never, a as never, { type: 'push', ms: 500, dir: 'l' } as never, {
      reduceFlashes: false,
      signal: done.signal,
    });
    expect(writes.some((w) => w.includes('translate'))).toBe(true);
    writes.length = 0;
    const b = view();
    await runTransition(view() as never, b as never, { type: 'push', ms: 500, dir: 'l' } as never, {
      reduceFlashes: false,
      reduceMotion: true,
      signal: done.signal,
    });
    expect(writes.filter((w) => w.includes('translate'))).toEqual([]);
  });

  it('a raiz marcada (`data-nv-motion="reduced"`) = `motion: reduced`: a granulação do Filtro do Slide fica estática', () => {
    expect(renderMotion({ reduceMotion: true })).toBe('reduced');
    expect(renderMotion({})).toBeUndefined();
    const slide = simpleSlide('cap9.s1', { filter: { grain: { amount: 0.3, animated: true } } });
    const project = syntheticProject([slide]);
    const mount = (marked: boolean): HTMLElement => {
      const root = document.createElement('div');
      if (marked) root.setAttribute(MOTION_ATTR, 'reduced');
      const layer = document.createElement('div');
      root.appendChild(layer);
      document.body.appendChild(root);
      const v = renderSlide(layer, slide, { project, assets: ASSETS, mode: 'player' });
      return v.root;
    };
    expect(mount(false).querySelector('.nv-fl-grain-anim')).not.toBeNull();
    const reduced = mount(true);
    expect(reduced.querySelector('.nv-fl-grain')).not.toBeNull();
    expect(reduced.querySelector('.nv-fl-grain-anim')).toBeNull();
    // a regra CSS para a granulação já montada quando a raiz é marcada depois (a do prefers-reduced-motion, irmã)
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
    expect(css).toContain('[data-nv-motion="reduced"] .nv-fl-grain-anim{animation:none');
  });
});
