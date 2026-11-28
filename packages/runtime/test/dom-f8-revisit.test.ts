// @vitest-environment happy-dom
/**
 * F8.09 — a revisita segura no JOGO (F8_DESENHO §5.5), com os 3 ganchos da `RevisitSession` MONTADOS AQUI no
 * `GameRuntime` (`mountRevisitHooks` — o `game-runtime.ts` é do arquiteto de plantão: pedido no `runtime/CONTRACT.md`;
 * quando ele ligar, o `mountRevisitHooks` vira identidade e os testes continuam valendo). Projeto SINTÉTICO: capítulos
 * `cap1`/`cap3` (história) e `ext` (`launcher`).
 *
 * Critérios: o Continuar intacto depois de revisitar o cap1 até o fim (mesmo slide, mesmas variáveis); nenhum `auto:*`
 * gravado na revisita; `at` + `set` antes do 1º `onEnter`; passagem nova (`here` falso nos pontos da campanha) sem
 * mexer na partida; volta a quem abriu; launcher aberto por botão volta e não grava automático; Salvar recusado.
 */
import type { Action, Project, SaveData, Slide } from '@vnbobo/format';
import type { SaveSlotInfo } from '../src/dom/storage.ts';
import { afterEach, describe, expect, it } from 'vitest';
import { RevisitSession, type RevisitRequest, type StartChapterEnv } from '../src/dom/revisit.ts';
import { ReplaySaveRefusedError } from '../src/dom/saves.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

/** Liga os 3 ganchos da revisita numa instância (o que o plantão escreve no `game-runtime.ts`). */
function mountRevisitHooks(g: TestGame): RevisitSession {
  const rt = g.game as any; // o gancho mexe no privado do runtime (só no teste)
  const session = rt.revisit as RevisitSession;
  if (rt.__revisitHooks) return session;
  rt.__revisitHooks = true;
  const planFor = rt.planFor.bind(rt) as (req: RevisitRequest) => Promise<unknown>;
  rt.planFor = async (req: RevisitRequest) => {
    const env: StartChapterEnv = {
      project: rt.project,
      index: rt.index,
      state: rt.gameState,
      onScreen: () => rt.cur !== null,
      saves: rt.saves,
    };
    const r = await session.intercept(req, env);
    return r ?? planFor(req);
  };
  const commit = rt.commitEntry.bind(rt) as (e: unknown, ...rest: unknown[]) => void;
  rt.commitEntry = (e: Parameters<RevisitSession['entered']>[0], ...rest: unknown[]) => {
    session.entered(e);
    commit(e, ...rest);
  };
  const halt = rt.halt.bind(rt) as (...a: unknown[]) => Promise<void>;
  rt.halt = (...a: unknown[]) => {
    session.halted();
    return halt(...a);
  };
  return session;
}

const act = (a: Record<string, unknown>) => a as unknown as Action;

function slides(): Slide[] {
  return [
    simpleSlide('cap1.s1', {
      objects: [button('cap1.s1/a', [act({ do: 'goto', slide: 'cap1.a' })])],
    }),
    simpleSlide('cap1.a', {
      objects: [button('cap1.a/next', [act({ do: 'goto', slide: 'cap1.end' })])],
    }),
    simpleSlide('cap1.end', {
      // registra o `n` visto pelo 1º `onEnter` (prova do `set` aplicado antes)
      onEnter: [act({ do: 'setVar', name: 'seen', op: 'set', value: 'n' })],
      objects: [button('cap1.end/fim', [act({ do: 'endShow' })])],
    }),
    simpleSlide('cap3.s1', {
      objects: [
        button('cap3.s1/n', [act({ do: 'setVar', name: 'n', op: 'set', value: '5' })]),
        button('cap3.s1/rev', [act({ do: 'startChapter', chapter: 'cap1', mode: 'replay' })], { y: 100 }),
        button(
          'cap3.s1/at',
          [act({ do: 'startChapter', chapter: 'cap1', mode: 'replay', at: 'cap1.end', set: { n: 9 } })],
          { y: 200 },
        ),
        button('cap3.s1/ext', [act({ do: 'startChapter', chapter: 'ext', mode: 'start' })], { y: 300 }),
        button('cap3.s1/bad', [act({ do: 'startChapter', chapter: 'cap1', mode: 'replay', at: 'cap3.s1' })], {
          y: 400,
        }),
      ],
    }),
    simpleSlide('cap3.s2'),
    simpleSlide('ext.s1', {
      objects: [button('ext.s1/fim', [act({ do: 'endShow' })])],
    }),
  ];
}

function project(list: Slide[]): Project {
  const p = syntheticProject(list);
  const sec = (ch: string, ids: string[]) => ({
    id: 'main',
    title: 'P',
    file: `chapters/${ch}/main.json`,
    slides: ids,
  });
  p.chapters = [
    { id: 'cap1', title: 'Um', start: 'cap1.s1', sections: [sec('cap1', ['cap1.s1', 'cap1.a', 'cap1.end'])] },
    { id: 'cap3', title: 'Três', start: 'cap3.s1', sections: [sec('cap3', ['cap3.s1', 'cap3.s2'])] },
    { id: 'ext', title: 'Extras', kind: 'launcher', start: 'ext.s1', sections: [sec('ext', ['ext.s1'])] },
  ];
  p.start = 'cap1.s1';
  p.player.autosave = true;
  p.variables = [
    { name: 'n', type: 'number', initial: 0, scope: 'series' },
    { name: 'seen', type: 'number', initial: -1, scope: 'series' },
  ];
  return p;
}

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

async function game(hooks = true): Promise<TestGame> {
  const list = slides();
  const g = await makeGame({ project: project(list), slides: list });
  games.push(g);
  if (hooks) mountRevisitHooks(g);
  return g;
}

async function click(g: TestGame, object: string, then: string): Promise<void> {
  g.game.input({ type: 'click', object, t: 0 });
  await until(g, () => g.game.slide?.id === then);
}

/** A campanha no capítulo 3 com `n = 5` (o automático da entrada no cap3 e o save manual 3, o mais novo). */
async function campaignAtCap3(g: TestGame): Promise<void> {
  await g.game.start({ chapter: { id: 'cap3', mode: 'start' } });
  await until(g, () => g.game.slide?.id === 'cap3.s1');
  g.game.input({ type: 'click', object: 'cap3.s1/n', t: 0 });
  await until(g, () => g.game.state.vars['n'] === 5);
  await g.game.flush();
  await g.game.save('3');
}

const startReplay = (g: TestGame, chapter: string) =>
  g.game.start({ chapter: { id: chapter, mode: 'replay' as 'start' } });

const autos = async (g: TestGame): Promise<SaveSlotInfo[]> =>
  (await g.storage.list()).filter((s) => s.slot.startsWith('auto:'));

describe('F8.09 — revisita segura no jogo', () => {
  it('Continuar intacto: revisitar o cap1 até o fim a partir do título → o Continuar abre o cap3 igual', async () => {
    const g = await game();
    await campaignAtCap3(g);
    const latestBefore = await g.storage.latest();
    expect(latestBefore?.slideId).toBe('cap3.s1');
    expect(latestBefore?.vars['n']).toBe(5);
    const autosBefore = await autos(g);
    await g.game.halt('title');
    // Capítulos › Começar (revisita) do título
    await startReplay(g, 'cap1');
    await until(g, () => g.game.slide?.id === 'cap1.s1');
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'cap1', opener: null });
    expect(g.game.state.vars['n']).toBe(5); // as séries vêm da campanha
    await expect(g.game.save('1')).rejects.toBeInstanceOf(ReplaySaveRefusedError);
    await click(g, 'cap1.s1/a', 'cap1.a');
    await click(g, 'cap1.a/next', 'cap1.end');
    await g.game.flush();
    const halts = g.events.filter((e) => e.type === 'halt').length;
    g.game.input({ type: 'click', object: 'cap1.end/fim', t: 0 });
    await until(g, () => g.events.filter((e) => e.type === 'halt').length > halts);
    expect(g.game.slide).toBeNull(); // a tela de título (aberta de lá)
    expect(g.game.replayState?.().active).toBe(false);
    expect(await autos(g)).toEqual(autosBefore); // nenhum auto:* gravado (nem apagado) na revisita
    const latest = await g.storage.latest();
    expect(latest).toEqual(latestBefore);
    // o Continuar (o save mais novo) abre o cap3 no mesmo slide, com as mesmas variáveis
    await g.game.start({ save: latest as SaveData });
    await until(g, () => g.game.slide?.id === 'cap3.s1');
    expect(g.game.state.vars['n']).toBe(5);
    expect(g.game.replayState?.().active).toBe(false);
  });

  it('aberta por botão desenhado: at + set antes do 1º onEnter; volta a quem abriu com a partida como estava', async () => {
    const g = await game();
    await campaignAtCap3(g);
    const autosBefore = await autos(g);
    await click(g, 'cap3.s1/at', 'cap1.end');
    expect(g.game.state.vars['seen']).toBe(9); // o onEnter viu o `set`
    expect(g.game.replayState?.()).toEqual({ active: true, chapter: 'cap1', opener: 'cap3.s1' });
    await g.game.flush();
    await click(g, 'cap1.end/fim', 'cap3.s1');
    expect(g.game.replayState?.().active).toBe(false);
    expect(g.game.state.vars['n']).toBe(5);
    expect(g.game.state.vars['seen']).toBe(-1);
    expect(g.game.state.chapterId).toBe('cap3');
    await g.game.flush();
    expect((await autos(g)).map((s) => s.slot)).toEqual(autosBefore.map((s) => s.slot));
    expect((await g.storage.read('auto:cap1' as never)) ?? null).toBeNull();
    // de volta à campanha, gravar funciona
    expect((await g.game.save('1')).slideId).toBe('cap3.s1');
  });

  it('passagem nova na revisita (here/visited falsos nos pontos da campanha) sem mexer na partida', async () => {
    const g = await game();
    await g.game.start();
    await click(g, 'cap1.s1/a', 'cap1.a');
    await g.game.request({ kind: 'slide', slide: 'cap1.s1', via: 'goto' });
    await until(g, () => g.game.slide?.id === 'cap1.s1');
    expect(g.game.evaluate('here("cap1.a")')).toBe(true);
    await g.game.request({ kind: 'startChapter', chapter: 'cap3', mode: 'start' });
    await until(g, () => g.game.slide?.id === 'cap3.s1');
    await click(g, 'cap3.s1/rev', 'cap1.s1');
    expect(g.game.evaluate('here("cap1.a")')).toBe(false);
    expect(g.game.evaluate('visited("cap1.a")')).toBe(false);
    await click(g, 'cap1.s1/a', 'cap1.a');
    await click(g, 'cap1.a/next', 'cap1.end');
    await click(g, 'cap1.end/fim', 'cap3.s1');
    // a partida volta como estava: o cap1 visitado na campanha continua visitado
    expect(g.game.evaluate('visited("cap1.a")')).toBe(true);
    expect(g.game.state.passage?.section).toBe('cap3/main');
  });

  it('launcher aberto por botão desenhado volta a quem abriu e não grava automático (start e replay)', async () => {
    const g = await game();
    await campaignAtCap3(g);
    const autosBefore = (await autos(g)).map((s) => s.slot);
    await click(g, 'cap3.s1/ext', 'ext.s1');
    await g.game.flush();
    await click(g, 'ext.s1/fim', 'cap3.s1');
    await g.game.flush();
    expect((await autos(g)).map((s) => s.slot)).toEqual(autosBefore);
    await g.game.request({ kind: 'startChapter', chapter: 'ext', mode: 'replay' } as never);
    await until(g, () => g.game.slide?.id === 'ext.s1');
    expect(g.game.replayState?.().active).toBe(true);
    await click(g, 'ext.s1/fim', 'cap3.s1');
    expect(g.game.replayState?.().active).toBe(false);
    expect(g.game.state.vars['n']).toBe(5);
  });

  it('Carregar sai da revisita; at inválido é registrado e ignorado (o slide continua)', async () => {
    const g = await game();
    await campaignAtCap3(g);
    await g.game.save('2');
    g.game.input({ type: 'click', object: 'cap3.s1/bad', t: 0 });
    await until(g, () => g.messages.length > 0 || g.game.errors().some((e) => e.includes('revisita')), 2000).catch(
      () => undefined,
    );
    expect(g.game.slide?.id).toBe('cap3.s1');
    expect(g.game.replayState?.().active).toBe(false);
    await click(g, 'cap3.s1/rev', 'cap1.s1');
    expect(g.game.replayState?.().active).toBe(true);
    await g.game.request({ kind: 'load', slot: '2' } as never);
    await until(g, () => g.game.slide?.id === 'cap3.s1');
    expect(g.game.replayState?.().active).toBe(false);
  });

  it('na revisita, startChapter comum continua revisita; Novo jogo e sair para o título a encerram', async () => {
    const g = await game();
    await campaignAtCap3(g);
    await click(g, 'cap3.s1/rev', 'cap1.s1');
    await g.game.request({ kind: 'startChapter', chapter: 'cap3', mode: 'start' });
    await until(g, () => g.game.slide?.id === 'cap3.s1');
    expect(g.game.replayState?.()).toMatchObject({ active: true, chapter: 'cap3', opener: 'cap3.s1' });
    await g.game.request({ kind: 'newGame' } as never);
    await until(g, () => g.game.slide?.id === 'cap1.s1');
    expect(g.game.replayState?.().active).toBe(false);
    await click(g, 'cap1.s1/a', 'cap1.a');
    await g.game.request({ kind: 'startChapter', chapter: 'cap3', mode: 'replay' } as never);
    await until(g, () => g.game.slide?.id === 'cap3.s1');
    expect(g.game.replayState?.().active).toBe(true);
    await g.game.halt('title');
    expect(g.game.replayState?.().active).toBe(false);
  });

  it('ganchos ligados no próprio jogo (plantão, fechamento da 2b): sem o mountRevisitHooks a revisita entra', async () => {
    const g = await game(false);
    await campaignAtCap3(g);
    await click(g, 'cap3.s1/rev', 'cap1.s1');
    expect(g.game.replayState?.().active).toBe(true);
    expect(g.game.errors().some((e) => e.includes('revisita'))).toBe(false);
  });
});
