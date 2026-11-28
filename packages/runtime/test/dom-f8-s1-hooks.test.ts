// @vitest-environment happy-dom
/**
 * F8 (S1) — os GANCHOS que a extração deixou no jogo (`dom/game-runtime.ts`), testados VAZIOS: cada um é chamado no
 * lugar certo, com o que promete, e hoje não muda nada (`docs/PLANO_F8.md`, S1; F8_DESENHO §1, §2, §5). Os módulos dos
 * ganchos são trocados por espiões que chamam o de verdade (`vi.mock` + `importOriginal`). Projetos SINTÉTICOS.
 */
import { emptyPlayerProfile, type PlayerProfile, type Slide } from '@vnbobo/format';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectAllowed, prefsSlide } from '../src/core/effect-filter.ts';
import { menuEffect } from '../src/core/menu.ts';
import { onChoiceActivated, onSlideEntered, type PassageContext, type PassageHow } from '../src/core/passage.ts';
import { sensitiveSlide } from '../src/core/sensitive.ts';
import { transformResolvedSlide } from '../src/dom/game-runtime.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

vi.mock('../src/core/passage.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core/passage.ts')>();
  return {
    ...real,
    onSlideEntered: vi.fn(real.onSlideEntered),
    onChoiceActivated: vi.fn(real.onChoiceActivated),
  };
});
vi.mock('../src/core/sensitive.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core/sensitive.ts')>();
  return { ...real, sensitiveSlide: vi.fn(real.sensitiveSlide) };
});
vi.mock('../src/core/effect-filter.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core/effect-filter.ts')>();
  return { ...real, effectAllowed: vi.fn(real.effectAllowed), prefsSlide: vi.fn(real.prefsSlide) };
});
vi.mock('../src/core/menu.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core/menu.ts')>();
  return { ...real, menuEffect: vi.fn(real.menuEffect) };
});

const games: TestGame[] = [];
beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

/** Dois slides: o 1º com um botão que vai ao 2º (e um efeito de entrada), o 2º com um botão de menu. */
function twoSlides(): Slide[] {
  return [
    simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [{ do: 'goto', slide: 'demo.s2' }])],
      timeline: {
        main: [
          {
            trigger: 'auto',
            effects: [
              {
                target: { object: 'demo.s1/1' },
                class: 'entr',
                start: 'with',
                delay: 0,
                behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
              },
            ],
          },
        ],
      },
    }),
    simpleSlide('demo.s2', { objects: [button('demo.s2/1', [{ do: 'menu', menu: 'settings' }])] }),
  ];
}

async function game(slides: Slide[], extra: Parameters<typeof makeGame>[0] = {}): Promise<TestGame> {
  const g = await makeGame({ project: syntheticProject(slides), slides, ...extra });
  games.push(g);
  return g;
}

describe('transformResolvedSlide (F8.07 + F8.15)', () => {
  it('todo slide carregado passa pelas preferências de leitura e pelo conteúdo sensível, com as preferências e o perfil do jogo; hoje o MESMO slide', async () => {
    const slides = twoSlides();
    const profile: PlayerProfile = emptyPlayerProfile('sintetico');
    const g = await game(slides, { extra: { profile } });
    await g.game.start();
    const prefsCalls = vi.mocked(prefsSlide).mock.calls;
    const sensCalls = vi.mocked(sensitiveSlide).mock.calls;
    expect(prefsCalls.map((c) => c[0].slide.id)).toEqual(['demo.s1']);
    expect(prefsCalls[0]?.[1]).toBe(profile.prefs);
    expect(sensCalls.map((c) => c[0].slide.id)).toEqual(['demo.s1']);
    expect(sensCalls[0]?.[1]).toBe(profile.prefs);
    expect(sensCalls[0]?.[2]).toBe(profile);
    // a ordem: leitura e depois sensível (a saída de uma é a entrada da outra) — hoje o mesmo objeto
    expect(sensCalls[0]?.[0]).toBe(vi.mocked(prefsSlide).mock.results[0]?.value);
    expect(g.game.resolved).toBe(sensCalls[0]?.[0]);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(vi.mocked(sensitiveSlide).mock.calls.map((c) => c[0].slide.id)).toEqual(['demo.s1', 'demo.s2']);
  });

  it('a função pura: identidade (o mesmo objeto), sem tocar no slide', () => {
    const profile = emptyPlayerProfile('sintetico');
    const slide = simpleSlide('demo.s1');
    const resolved = { slide, chain: [], inherited: new Map(), layoutObjects: new Set(), lines: [], line: null };
    const before = JSON.stringify(slide);
    const out = transformResolvedSlide(resolved as never, profile.prefs, profile);
    expect(out).toBe(resolved);
    expect(JSON.stringify(slide)).toBe(before);
  });
});

describe('effectAllowed (F8.07)', () => {
  it('o filtro dos efeitos recebe cada efeito do slide com as preferências de agora; hoje deixa todos (o efeito roda)', async () => {
    const slides = twoSlides();
    const profile = emptyPlayerProfile('sintetico');
    const g = await game(slides, { extra: { profile } });
    await g.game.start();
    const calls = vi.mocked(effectAllowed).mock.calls;
    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0].target.object).toBe('demo.s1/1');
    expect(calls[0]?.[1]).toBe(profile.prefs);
    expect(vi.mocked(effectAllowed).mock.results[0]?.value).toBe(true);
    await g.sched.advance(100);
    expect(g.game.view?.get('demo.s1/1')?.el.style.visibility).not.toBe('hidden');
  });
});

describe('onSlideEntered (F8.14)', () => {
  it('toda entrada: de onde veio, para onde, como — depois de registrar a entrada e antes do instantâneo; nada muda', async () => {
    const slides = twoSlides();
    const g = await game(slides);
    const seen: { from: string | null; to: string; how: PassageHow; last: string | undefined; entry: boolean }[] = [];
    vi.mocked(onSlideEntered).mockImplementation((ctx: PassageContext, from, to, how) => {
      seen.push({ from, to, how, last: ctx.state.history[ctx.state.history.length - 1], entry: !!ctx.state.entry });
    });
    await g.game.start();
    expect(seen[0]).toEqual({
      from: null,
      to: 'demo.s1',
      how: { via: 'newGame', fresh: true, loaded: false },
      last: 'demo.s1',
      entry: false,
    });
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(seen[1]).toEqual({
      from: 'demo.s1',
      to: 'demo.s2',
      how: { via: 'goto', fresh: false, loaded: false },
      last: 'demo.s2',
      entry: false,
    });
    // o instantâneo de entrada foi tirado DEPOIS do gancho
    expect(g.game.state.entry).toBeDefined();
    // carregar um save: entrada `load` de um save carregado
    const save = await g.game.save('1');
    await g.game.start({ save });
    expect(seen[2]).toMatchObject({ to: 'demo.s2', how: { via: 'load', fresh: true, loaded: true } });
    // o contexto é o estado VIVO do jogo, com o projeto e o índice
    const ctx = vi.mocked(onSlideEntered).mock.calls[2]?.[0];
    expect(ctx?.state).toBe(g.game.state);
    expect(ctx?.index.location.has('demo.s2')).toBe(true);
  });
});

describe('onChoiceActivated (F8.14)', () => {
  it('clique num item das escolhas e Enter (confirm) no selecionado; clique fora das escolhas não', async () => {
    const menu = simpleSlide('demo.s1', {
      choices: { items: ['demo.s1/1', 'demo.s1/2'], wrap: true },
      advance: { onClick: false, tapAnywhere: true },
      objects: [
        button('demo.s1/1', [{ do: 'setVar', name: 'n', op: 'set', value: '1' }], { ui: true }),
        button('demo.s1/2', [{ do: 'setVar', name: 'n', op: 'set', value: '2' }], { ui: true, y: 100 }),
        button('demo.s1/3', [], { ui: true, y: 200 }),
      ],
    });
    const project = syntheticProject([menu]);
    project.variables = [{ name: 'n', type: 'number', scope: 'series', initial: 0 }];
    const g = await makeGame({ project, slides: [menu] });
    games.push(g);
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/3', t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'action', action: 'up', down: true, t: 0 });
    g.game.input({ type: 'action', action: 'up', down: false, t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'action', action: 'confirm', down: true, t: 0 });
    g.game.input({ type: 'action', action: 'confirm', down: false, t: 0 });
    await g.sched.advance(16);
    const calls = vi.mocked(onChoiceActivated).mock.calls;
    expect(calls.map((c) => [c[1], c[2]])).toEqual([
      ['demo.s1', 'demo.s1/2'],
      ['demo.s1', 'demo.s1/1'],
    ]);
    expect(calls[0]?.[0].state).toBe(g.game.state);
    // as ações dos itens rodaram como sempre
    expect(g.game.state.vars['n']).toBe(1);
  });
});

describe('host.capabilities (F8.04, F8.10)', () => {
  it('o que o hospedeiro sabe fazer (GameOptions.host) chega ao menuEffect; sem host, nenhuma capacidade; o menu sai igual', async () => {
    const quit = vi.fn();
    const capabilities = { quit };
    for (const host of [{ capabilities }, undefined]) {
      vi.clearAllMocks();
      const slides = twoSlides();
      const g = await game(slides, host ? { extra: { host } } : {});
      await g.game.start({ slide: 'demo.s2' });
      g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
      await until(g, () => g.events.some((e) => e.type === 'menu'));
      const call = vi.mocked(menuEffect).mock.calls.find((c) => c[0] === 'settings');
      if (host) expect(call?.[1]).toBe(capabilities);
      else expect(call?.[1]).toEqual({});
      expect(g.events.filter((e) => e.type === 'menu')).toEqual([{ type: 'menu', menu: 'settings' }]);
      // o jogo congela para o player abrir a tela por cima (o de sempre)
      expect(g.game.paused).toBe(true);
      expect(quit).not.toHaveBeenCalled();
    }
  });
});

describe('replayState (F8.09; F8.06 consulta)', () => {
  it('hoje a revisita está sempre inativa', async () => {
    const g = await game(twoSlides());
    expect(g.game.replayState?.()).toEqual({ active: false });
    await g.game.start();
    expect(g.game.replayState?.()).toEqual({ active: false });
  });
});
