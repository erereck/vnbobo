// @vitest-environment happy-dom
/**
 * W18 (2ª rodada da caça a bugs pelo uso real) — consertos do grupo player no runtime (`dom/game-runtime.ts`), com o
 * jogo de verdade (happy-dom). Cada bloco nomeia o achado (`local/.cache/w18/CONFIRM.*.json`, privado). Projetos
 * SINTÉTICOS.
 */
import type { Chapter, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { SlideSource } from '../src/index.ts';
import { makeGame, memorySource, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

/** s1 avança sozinho em 500 ms para s2 (o jogo que roda escondido "anda" sem ninguém tocar). */
function autoSlides(): Slide[] {
  return [
    simpleSlide('demo.s1', { advance: { onClick: false, afterMs: 500 } }),
    simpleSlide('demo.s2', { advance: { onClick: false, afterMs: 500 } }),
    simpleSlide('demo.s3'),
  ];
}

/** O jogo com UMA tabela que só chega quando o teste mandar (a rede lenta no começo do capítulo). */
async function slowTablesGame(): Promise<{ g: TestGame; release: () => void }> {
  const slides = autoSlides();
  const project = syntheticProject(slides, { tables: [{ id: 'cartas', file: 'data/cartas.json' }] });
  const base = memorySource(slides, { cartas: [] });
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  const source: SlideSource = { ...base, table: async (id) => (await gate, base.table(id)) };
  const g = await makeGame({ project, slides, extra: { slides: source } });
  games.push(g);
  return { g, release };
}

const flushAll = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

// ---------------------------------------------------------------------------------------------------------------------
// celular-01 — o app sai da frente enquanto o capítulo carrega: o jogo começa PAUSADO
// ---------------------------------------------------------------------------------------------------------------------

describe('celular-01 — pausa pedida enquanto o `start` ainda carrega as tabelas', () => {
  it('a pausa pedida na janela (jogo ainda parado) vale: o 1º slide entra congelado, nada avança sozinho', async () => {
    const { g, release } = await slowTablesGame();
    const started = g.game.start();
    await flushAll();
    // a janela: o `start` ainda espera as tabelas — o jogo está PARADO (antes: `pause()` aqui não fazia nada)
    expect(g.game.halted).toBe(true);
    g.game.pause(); // o app foi para o segundo plano (o mesmo do ❚❚ e do Voltar do Android)
    release();
    await started;
    await until(g, () => g.game.slide?.id === 'demo.s1');
    expect(g.game.paused).toBe(true);
    expect(g.events.some((e) => e.type === 'menu' && e.menu === 'pause')).toBe(true);
    // 3 s "em segundo plano": o auto-avanço de 500 ms não roda
    await g.sched.advance(3000, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    // Continuar: o jogo segue de onde estava
    g.game.resume();
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('controle: sem pausa na janela o jogo começa andando; o Continuar na janela desfaz o pedido', async () => {
    const a = await slowTablesGame();
    const startedA = a.g.game.start();
    await flushAll();
    a.release();
    await startedA;
    expect(a.g.game.paused).toBe(false);
    await until(a.g, () => a.g.game.slide?.id === 'demo.s2');
    const b = await slowTablesGame();
    const startedB = b.g.game.start();
    await flushAll();
    b.g.game.pause();
    b.g.game.resume(); // o jogador voltou e tocou "Continuar" (ou o 2º Voltar) antes de o slide chegar
    b.release();
    await startedB;
    expect(b.g.game.paused).toBe(false);
  });

  it('a pausa com o jogo PARADO de verdade (título, sem `start`) continua sem efeito', async () => {
    const { g } = await slowTablesGame();
    g.game.pause();
    expect(g.game.paused).toBe(false);
    expect(g.events.filter((e) => e.type === 'pause')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// celular-03 — `Game.hudView`: o HUD do capítulo na tela (o player tira o ❚❚ de cima dos botões dele)
// ---------------------------------------------------------------------------------------------------------------------

describe('celular-03 — `Game.hudView`', () => {
  it('a visão do HUD montado e visível; `null` no slide que o esconde e sem HUD', async () => {
    const hud = simpleSlide('demo.s9', {
      hidden: true,
      kind: 'system',
      objects: [
        {
          id: 'demo.s9/1',
          name: 'Mochila',
          kind: 'shape',
          x: 798,
          y: 12,
          w: 146,
          h: 66,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#336699' },
          on: { click: [{ do: 'next' }] },
        } as Slide['objects'][number],
      ],
    });
    const slides = [simpleSlide('demo.s1'), simpleSlide('demo.s2', { hud: 'hide' }), hud];
    const project = syntheticProject(slides);
    (project.chapters[0] as Chapter).hud = { slide: 'demo.s9' };
    const g = await makeGame({ project, slides });
    games.push(g);
    expect(g.game.hudView).toBeNull();
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s1');
    expect(g.game.hudView?.slide.id).toBe('demo.s9');
    expect(g.game.hudView?.get('demo.s9/1')?.baseBounds()).toMatchObject({ x: 798, y: 12, w: 146, h: 66 });
    await g.game.goto('demo.s2');
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.hudView).toBeNull();
  });
});
