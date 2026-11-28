// @vitest-environment happy-dom
/**
 * W19 — fechamento (arquiteto de plantão; pedido 3 do grupo editor ao runtime): o `endShow` do FIM de um capítulo que
 * volta à TELA DE TÍTULO (o capítulo de `project.start` — num jogo de 1 capítulo, o fim do jogo) apaga o autosave do
 * capítulo. Antes: o autosave era o slide do fim, e "Continuar" → fim → toque → título → "Continuar" → fim… (laço). Os
 * saves manuais, o `quick` e os automáticos de OUTROS capítulos ficam; sair ao título pela pausa (halt) não apaga nada.
 * Saves em memória; relógio de parede controlado.
 */
import { autosaveSlot, type Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryBackend, createSaveStore } from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

function steppingClock(): () => Date {
  let t = Date.parse('2026-10-25T01:00:00.000Z');
  return () => new Date((t += 60_000));
}

const AUTO = autosaveSlot('demo');
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

/** s1 (fala) → s2 (fala, o FIM: o botão "Seguir" faz `next` → fim do capítulo → `endShow` → título). */
async function world(): Promise<TestGame> {
  const slides: Slide[] = [
    simpleSlide('demo.s1', { kind: 'dialogue', objects: [button('demo.s1/1', [{ do: 'next' }])] }),
    simpleSlide('demo.s2', { kind: 'dialogue', objects: [button('demo.s2/1', [{ do: 'next' }])] }),
  ];
  const p = syntheticProject(slides);
  const storage = createSaveStore(p.id, createMemoryBackend());
  const g = await makeGame({ project: p, slides, storage, extra: { clock: steppingClock() } });
  games.push(g);
  return g;
}

async function toTheEnd(g: TestGame, opts: { flushFirst: boolean }): Promise<void> {
  await g.game.start();
  await g.sched.advance(32);
  g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
  await until(g, () => g.game.slide?.id === 'demo.s2');
  if (opts.flushFirst) {
    await g.game.flush();
    expect((await g.storage.read(AUTO))?.slideId).toBe('demo.s2');
  }
  g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
  await until(g, () => g.game.halted);
  await settle();
  await g.game.flush();
}

describe('W19 fechamento — o fim do jogo (endShow → título) não deixa "Continuar" voltar ao fim', () => {
  it('autosave gravado no slide do fim: sai; sem outro save, "Continuar" some (latest = nada)', async () => {
    const g = await world();
    await toTheEnd(g, { flushFirst: true });
    expect(g.events.some((e) => e.type === 'endShow')).toBe(true);
    // sem o conserto: auto:demo = demo.s2 e latest() = o fim (o laço)
    expect(await g.storage.read(AUTO)).toBeNull();
    expect(await g.storage.latest()).toBeNull();
  });

  it('autosave ainda PENDENTE (na espera entre autosaves) quando o jogo termina: não é gravado depois', async () => {
    const g = await world();
    await toTheEnd(g, { flushFirst: false });
    expect(await g.storage.read(AUTO)).toBeNull();
  });

  it('o save manual fica: "Continuar" vai a ele (não ao fim)', async () => {
    const g = await world();
    await g.game.start();
    await g.sched.advance(32);
    await g.game.save('1');
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.game.flush();
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    await until(g, () => g.game.halted);
    await settle();
    expect(await g.storage.read(AUTO)).toBeNull();
    expect((await g.storage.latest())?.slotId).toBe('1');
    expect((await g.storage.latest())?.slideId).toBe('demo.s1');
  });

  it('controle: sair ao título pela pausa (halt) NÃO apaga o autosave — "Continuar" volta aonde parou', async () => {
    const g = await world();
    await g.game.start();
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.game.flush();
    await g.game.halt('title');
    await settle();
    expect((await g.storage.read(AUTO))?.slideId).toBe('demo.s2');
    expect((await g.storage.latest())?.slideId).toBe('demo.s2');
  });
});
