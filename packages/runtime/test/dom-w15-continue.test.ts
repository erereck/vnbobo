// @vitest-environment happy-dom
/**
 * W15 (pedido 6 da L11 — "Continuar" depois de Carregar): carregar um slot ATUALIZA o autosave do capítulo (FORMATO
 * §10.1). Antes: Pausa › Carregar (slot de s1) e recarregar a página logo depois → "Continuar" voltava ao automático de
 * ANTES do Carregar (s2). Agora o autosave passa a ser o ponto carregado NA HORA (sem a espera entre autosaves), com o
 * `onEnterApplied` e o nome do local do save carregado; o "voltar fala" (rollback) não é um Carregar; slides em que o
 * autosave não vale (`system`, `minigame`, capítulo `launcher`) continuam fora. Saves em memória; relógio de parede
 * controlado (`clock`).
 */
import { autosaveSlot, type Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryBackend, createSaveStore } from '../src/index.ts';
import { makeGame, simpleSlide, syntheticProject, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

/** Relógio de parede que anda 1 min a cada leitura (timestamps sempre crescentes). */
function steppingClock(): () => Date {
  let t = Date.parse('2026-10-21T12:00:00.000Z');
  return () => new Date((t += 60_000));
}

async function world(slides: Slide[]): Promise<TestGame> {
  const p = syntheticProject(slides);
  const storage = createSaveStore(p.id, createMemoryBackend());
  const g = await makeGame({ project: p, slides, storage, extra: { clock: steppingClock() } });
  games.push(g);
  return g;
}

const AUTO = autosaveSlot('demo');
/** Espera as gravações sem `await` (o `writeSave` do autosave) assentarem. */
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('W15 — "Continuar" depois de Carregar', () => {
  it('carregar o slot de s1 com o autosave em s2: o autosave vira s1 NA HORA e "Continuar" (latest) volta a s1', async () => {
    const s1 = simpleSlide('demo.s1', { kind: 'dialogue' });
    const s2 = simpleSlide('demo.s2', {
      kind: 'dialogue',
      onEnter: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }],
    });
    const g = await world([s1, s2]);
    await g.game.start();
    await g.sched.advance(32);
    await g.game.save('1');
    await g.game.goto('demo.s2');
    await g.sched.advance(32);
    await g.game.flush();
    expect((await g.storage.read(AUTO))?.slideId).toBe('demo.s2');
    expect((await g.storage.latest())?.slideId).toBe('demo.s2');
    // Pausa › Carregar › slot 1 — e a página "recarrega" logo depois (sem `flush`)
    await g.game.request({ kind: 'load', slot: '1' });
    await g.sched.advance(32);
    await settle();
    const auto = await g.storage.read(AUTO);
    expect(auto?.slideId).toBe('demo.s1');
    expect(auto?.onEnterApplied).toBe(true); // manual: carregar de novo não reaplica o onEnter
    expect(auto?.vars['money']).toBe(50);
    expect((await g.storage.latest())?.slideId).toBe('demo.s1');
    // "Continuar" num jogo novo (o player recarregado): volta a s1 com o mesmo estado
    const g2 = await makeGame({
      project: syntheticProject([s1, s2]),
      slides: [s1, s2],
      storage: g.storage,
      extra: { clock: steppingClock() },
    });
    games.push(g2);
    const latest = await g2.storage.latest();
    await g2.game.start({ save: latest as NonNullable<typeof latest> });
    await g2.sched.advance(32);
    expect(g2.game.slide?.id).toBe('demo.s1');
    expect(g2.game.state.vars['money']).toBe(50);
  });

  it('o nome do local do save carregado vai junto; o "voltar fala" (rollback) NÃO mexe no autosave', async () => {
    const s1 = simpleSlide('demo.s1', { kind: 'dialogue' });
    const s2 = simpleSlide('demo.s2', { kind: 'dialogue' });
    const g = await world([s1, s2]);
    await g.game.start();
    await g.sched.advance(32);
    const snap = g.game.snapshot();
    const saved = await g.game.save('3');
    await g.storage.write({ ...saved, label: 'Parque' });
    await g.game.goto('demo.s2');
    await g.sched.advance(32);
    await g.game.flush();
    // voltar fala até s1: o autosave continua em s2
    expect(snap).toBeTruthy();
    await g.game.rollback(snap as NonNullable<typeof snap>);
    await g.sched.advance(32);
    await g.game.flush();
    expect(g.game.slide?.id).toBe('demo.s1');
    expect((await g.storage.read(AUTO))?.slideId).toBe('demo.s2');
    // carregar o slot 3 ("Parque"): o autosave é s1 com o nome do local
    await g.game.request({ kind: 'load', slot: '3' });
    await g.sched.advance(32);
    await settle();
    expect(await g.storage.read(AUTO)).toMatchObject({ slideId: 'demo.s1', label: 'Parque' });
  });

  it('save carregado num slide em que o autosave não vale (system/minigame): o autosave fica como estava', async () => {
    for (const kind of ['system', 'minigame'] as const) {
      const s1 = simpleSlide('demo.s1', { kind: 'dialogue' });
      const s2 = simpleSlide('demo.s2', { kind });
      const g = await world([s1, s2]);
      await g.game.start();
      await g.sched.advance(32);
      await g.game.flush();
      await g.game.goto('demo.s2');
      await g.sched.advance(32);
      await g.game.save('1');
      await g.game.request({ kind: 'load', slot: '1' });
      await g.sched.advance(32);
      await settle();
      await g.game.flush();
      expect((await g.storage.read(AUTO))?.slideId, kind).toBe('demo.s1');
    }
  });
});
