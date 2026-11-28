// @vitest-environment happy-dom
/**
 * Pedidos da F6 aplicados pelo arquiteto da F6 de plantão (W13 onda 2 — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da W13
 * onda 2"), no jogo do navegador (happy-dom; projetos SINTÉTICOS):
 * - Pedido 1 da L07: `SaveAction.label` (o NOME DO LOCAL do Ponto de save) vai para o `SaveData.label` — com slot e
 *   pelo seletor de slots aberto pela ação (`save { label }` sem slot); fechar o seletor esquece;
 * - V08 (4) (decisão 7 da L04-B): o toque durante a transição de entrada a COMPLETA e não conta para o slide novo —
 *   nem o gesto que desceu na transição e subiu depois dela;
 * - Pedido 3 da L10: a falha de um minigame de SCRIPT (`onTick`/timer/`onEnter`) sai no registro com a LINHA do script.
 */
import type { Action, ModuleDecl, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModuleContext } from '../src/core/index.ts';
import { snapshotSave } from '../src/core/save.ts';
import { newGameState } from '../src/core/state.ts';
import type { ScriptLoader } from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});
const track = async (p: Promise<TestGame>): Promise<TestGame> => {
  const g = await p;
  games.push(g);
  return g;
};

describe('Pedido 1 da L07 — o nome do local no slot (`SaveAction.label`)', { timeout: 20_000 }, () => {
  const vars = [{ name: 'Placar', type: 'number' as const, initial: 3, scope: 'series' as const }];
  const saveSlide = (save: Action): Slide =>
    simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [save]), button('demo.s1/2', [{ do: 'save', slot: '3' }])],
    });

  it('com slot: o rótulo é o nome do local INTERPOLADO; sem `label`, o de sempre (a seção)', async () => {
    const slides = [saveSlide({ do: 'save', slot: '1', label: 'Parque ({Placar} pts)' }), simpleSlide('demo.s2')];
    const p = syntheticProject(slides, { variables: vars });
    const g = await track(makeGame({ project: p, slides }));
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'saved' && e.slot === '1'));
    expect((await g.storage.read('1'))?.label).toBe('Parque (3 pts)');
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'saved' && e.slot === '3'));
    expect((await g.storage.read('3'))?.label).toBe('Principal');
  });

  it('sem slot: o seletor de slots aberto pelo ponto de save grava com o nome do local; fechar esquece', async () => {
    const slides = [saveSlide({ do: 'save', label: 'Cassino' }), simpleSlide('demo.s2')];
    const p = syntheticProject(slides, { variables: vars });
    const g = await track(makeGame({ project: p, slides }));
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'menu' && e.menu === 'save'));
    // a tela de slots do player chama `save(slot)` e depois `resume`
    await g.game.save('2');
    g.game.resume();
    expect((await g.storage.read('2'))?.label).toBe('Cassino');
    // de novo, mas o jogador VOLTA sem escolher: o próximo save (pela pausa, sem ponto de save) é o de sempre
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.events.filter((e) => e.type === 'menu' && e.menu === 'save').length === 2);
    g.game.resume();
    await g.game.save('1');
    expect((await g.storage.read('1'))?.label).toBe('Principal');
    // o autosave nunca leva o nome do local
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.events.filter((e) => e.type === 'menu' && e.menu === 'save').length === 3);
    await g.game.save('auto:demo');
    expect((await g.storage.read('auto:demo'))?.label).toBe('Principal');
  });

  it('`snapshotSave(…, place)`: o nome do local vence o da seção; vazio/espaços = o da seção', () => {
    const slides = [simpleSlide('demo.s1')];
    const p = syntheticProject(slides);
    const state = newGameState(p, { seed: 'x' });
    const now = new Date(0);
    expect(snapshotSave(state, p, '1', now, 'current', 'Parque').label).toBe('Parque');
    expect(snapshotSave(state, p, '1', now, 'current', '   ').label).toBe('Principal');
    expect(snapshotSave(state, p, '1', now, 'current').label).toBe('Principal');
  });
});

describe('V08 (4) — um toque NÃO vale para dois slides (decisão 7 da L04-B)', { timeout: 20_000 }, () => {
  const pointer = (g: TestGame, type: string, x = 300, y = 300): void => {
    g.host.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, pointerId: 7, pointerType: 'touch', bubbles: true, button: 0 }),
    );
  };
  /** A transição anda no rAF DE VERDADE do happy-dom: espera em tempo real, com os quadros do jogo andando. */
  const untilReal = async (g: TestGame, cond: () => boolean, maxMs: number): Promise<void> => {
    const t0 = performance.now();
    while (!cond()) {
      if (performance.now() - t0 > maxMs) throw new Error(`não chegou em ${maxMs} ms (slide ${g.game.slide?.id})`);
      await new Promise((r) => setTimeout(r, 10));
      await g.sched.advance(16);
    }
  };
  const world = async (ms: number) => {
    // s1 → (toque em qualquer lugar) → s2 com uma transição LONGA; tocar em s2 vai a s3
    const tap = { onClick: false, tapAnywhere: true } as const;
    const a = simpleSlide('demo.s1', { advance: tap });
    const b = simpleSlide('demo.s2', { advance: tap, transition: { type: 'fade', ms } });
    const c = simpleSlide('demo.s3');
    const slides = [a, b, c];
    return track(
      makeGame({ project: syntheticProject(slides), slides, attachInput: true, extra: { skipTransitions: false } }),
    );
  };

  it('o toque DURANTE a transição de entrada a completa na hora e não avança o slide novo', async () => {
    const g = await world(2000);
    await g.game.start();
    await g.sched.advance(32);
    pointer(g, 'pointerdown');
    pointer(g, 'pointerup');
    await g.sched.advance(16);
    // a transição de 2 s está rodando (rAF de verdade do happy-dom — o esmaecer do slide novo começou): um 2º toque a
    // completa
    const fading = (): boolean => {
      const o = g.host.querySelector<HTMLElement>('[data-nv-slide="demo.s2"]')?.style.opacity ?? '';
      return o !== '' && Number(o) < 1;
    };
    await untilReal(g, fading, 1500);
    expect(g.game.slide?.id).toBe('demo.s1');
    const t0 = performance.now();
    pointer(g, 'pointerdown');
    pointer(g, 'pointerup');
    await untilReal(g, () => g.game.slide?.id === 'demo.s2', 4000);
    // sem o toque, a transição levaria os 2 s inteiros
    expect(performance.now() - t0).toBeLessThan(1500);
    // e NÃO contou para o slide novo
    await g.sched.advance(200);
    expect(g.game.slide?.id).toBe('demo.s2');
  });

  it('o gesto que desceu na transição e subiu DEPOIS dela não vira clique no slide novo', async () => {
    const g = await world(300);
    await g.game.start();
    await g.sched.advance(32);
    pointer(g, 'pointerdown');
    pointer(g, 'pointerup');
    await g.sched.advance(16);
    await untilReal(g, () => g.host.querySelector('[data-nv-slide="demo.s2"]') !== null, 1500);
    expect(g.game.slide?.id).toBe('demo.s1');
    pointer(g, 'pointerdown'); // o dedo desce no meio da transição…
    await untilReal(g, () => g.game.slide?.id === 'demo.s2', 4000);
    await new Promise((r) => setTimeout(r, 100));
    pointer(g, 'pointerup'); // …e sobe com o slide novo na tela
    await g.sched.advance(200);
    expect(g.game.slide?.id).toBe('demo.s2');
    // um toque NOVO, inteiro no slide novo, avança como sempre
    pointer(g, 'pointerdown');
    pointer(g, 'pointerup');
    await untilReal(g, () => g.game.slide?.id === 'demo.s3', 4000);
  });
});

describe('Pedido 3 da L10 — a falha de um minigame de script com a LINHA', { timeout: 20_000 }, () => {
  it('onTick que lança: o registro sai com o arquivo e a linha/coluna do script', async () => {
    const modules: ModuleDecl[] = [{ id: 'heli', entry: 'scripts/heli.ts', title: 'Heli' }];
    const loader: ScriptLoader = () =>
      Promise.resolve({
        default: (ctx: ModuleContext) => ({
          tick() {
            if (ctx.elapsed() < 0.03) return;
            const e = new Error('velocidade indefinida');
            e.stack = 'Error: velocidade indefinida\n    at tick (http://localhost/game/scripts/heli.js?v=1:12:7)';
            throw e;
          },
        }),
      });
    const a = simpleSlide('demo.s1', { module: { module: 'heli', onWin: [], onLose: [] } });
    const slides = [a, simpleSlide('demo.s2')];
    const p = syntheticProject(slides);
    p.modules = modules;
    const g = await track(makeGame({ project: p, slides, extra: { scripts: loader } }));
    await g.game.start();
    await until(g, () => g.events.some((e) => e.type === 'log' && e.message.includes('onTick do módulo falhou')), 2000);
    const log = g.events.find((e) => e.type === 'log' && e.message.includes('onTick do módulo falhou'));
    expect(log?.type === 'log' && log.level).toBe('error');
    expect(log?.type === 'log' && log.source).toEqual({ script: 'scripts/heli.ts', line: 12, column: 7 });
  });
});
