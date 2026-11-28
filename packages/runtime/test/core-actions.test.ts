/**
 * T07 — intérprete de ações (FORMATO §8.1) e contextos de expressão (FORMATO §9).
 * Projeto e slides SINTÉTICOS (`core-support.ts`).
 */
import { GAME_FUNCTIONS, evalExpr, type Action } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  createEvalContext,
  createProfileEvalContext,
  createRng,
  runActions,
  sequentialRequest,
  type ActionRunResult,
} from '../src/core/index.ts';
import { IMG2, TABLES, actions, fakeHost, flush, harness, shape, slideWith, textShape } from './core-support.ts';

describe('runActions: ordem, when, falhas', () => {
  it('roda em ordem; when falso pula; falha é registrada e ignorada; unsupported é ignorada', async () => {
    const h = harness();
    const r = await runActions(
      actions(
        { do: 'setVar', name: 'money', op: 'set', value: '1' },
        { do: 'setVar', name: 'money', op: 'add', value: '1000', when: 'money > 100' },
        { do: 'setVar', name: 'money', op: 'add', value: '10' },
        { do: 'setVar', name: 'naoExiste', op: 'set', value: '5' },
        { do: 'setVar', name: 'money', op: 'set', value: '"texto"' },
        { do: 'unsupported', macro: 'Module1.Foo', reason: 'teste' },
        { do: 'setVar', name: 'money', op: 'add', value: '1', when: 'money >' },
        { do: 'goto', slide: 'ep9.s999' },
        { do: 'setVar', name: 'money', op: 'add', value: 'money' },
      ),
      h.ctx,
    );
    expect(h.state.vars['money']).toBe(22);
    expect(r).toEqual<ActionRunResult>({ navigation: null, executed: 3, failed: 4, aborted: false });
    expect(h.fake.logs.filter((l) => l.level === 'warn' && /falhou/.test(l.message))).toHaveLength(4);
  });

  it('when com erro de avaliação conta como falha e a lista continua', async () => {
    const h = harness();
    const r = await runActions(
      actions(
        { do: 'setVar', name: 'money', op: 'set', value: '7', when: 'naoDeclarada == 1' },
        { do: 'setVar', name: 'money', op: 'set', value: '8' },
      ),
      h.ctx,
    );
    expect(r.failed).toBe(1);
    expect(h.state.vars['money']).toBe(8);
  });

  it('setVar converte para o tipo declarado e soma em número, texto e lista', async () => {
    const h = harness();
    await runActions(
      actions(
        { do: 'setVar', name: 'money', op: 'add', value: '25' },
        { do: 'setVar', name: 'name', op: 'set', value: '42' },
        { do: 'setVar', name: 'name', op: 'add', value: '"!"' },
        { do: 'setVar', name: 'keyEp1', op: 'set', value: '1' },
        { do: 'setVar', name: 'cards', op: 'add', value: '"X"' },
      ),
      h.ctx,
    );
    expect(h.state.vars).toMatchObject({ money: 75, name: '42!', keyEp1: true, cards: ['X'] });
  });
});

describe('runActions: pontos de suspensão', () => {
  it('wait suspende a lista; toast não suspende', async () => {
    const fake = fakeHost({ instantWait: false });
    const h = harness({ host: fake });
    let done = false;
    const p = runActions(
      actions(
        { do: 'message', text: 'oi {money}' },
        { do: 'setVar', name: 'money', op: 'set', value: '1' },
        { do: 'wait', ms: 500 },
        { do: 'setVar', name: 'money', op: 'set', value: '2' },
      ),
      h.ctx,
    ).then((r) => {
      done = true;
      return r;
    });
    await flush();
    expect(fake.calls.map((c) => c[0])).toEqual(['message', 'wait']);
    expect(fake.calls[0]).toEqual(['message', 'oi 50', 'toast', undefined]);
    expect(h.state.vars['money']).toBe(1);
    expect(done).toBe(false);
    fake.waits[0]?.resolve();
    await p;
    expect(h.state.vars['money']).toBe(2);
  });

  it('message modal, prompt, startModule, challenge e runScript suspendem até o host responder', async () => {
    const fake = fakeHost();
    const h = harness({ host: fake });
    const p = runActions(
      actions(
        { do: 'message', text: 'modal', style: 'modal' },
        { do: 'setVar', name: 'money', op: 'set', value: '1' },
        {
          do: 'prompt',
          variable: 'name',
          title: 'Nome ({money})',
          then: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }],
        },
        { do: 'startModule', module: 'battle', onWin: [{ do: 'setVar', name: 'money', op: 'add', value: '100' }] },
        { do: 'runScript', module: 'battle', fn: 'fim', args: [1] },
        {
          do: 'challenge',
          title: 'Desafio',
          onWin: [],
          onLose: [{ do: 'setVar', name: 'money', op: 'set', value: '-1' }],
        },
        { do: 'setVar', name: 'name', op: 'add', value: '"!"' },
      ),
      h.ctx,
    );
    await flush();
    expect(h.state.vars['money']).toBe(50);
    fake.modals[0]?.resolve();
    await flush();
    expect(h.state.vars['money']).toBe(1);
    expect(fake.calls.at(-1)).toEqual(['prompt', { title: 'Nome (1)' }]);
    fake.prompts[0]?.resolve('Ana');
    await flush();
    expect(h.state.vars).toMatchObject({ name: 'Ana', money: 2 });
    expect(fake.calls.at(-1)?.[0]).toBe('startModule');
    fake.modules[0]?.resolve('win');
    await flush();
    expect(h.state.vars['money']).toBe(102);
    expect(fake.calls.at(-2)).toEqual(['runScript', 'battle', 'fim', [1]]);
    expect(fake.calls.at(-1)?.[0]).toBe('challenge');
    fake.modules[1]?.resolve('lose');
    const r = await p;
    expect(h.state.vars).toMatchObject({ money: -1, name: 'Ana!' });
    expect(r.failed).toBe(0);
  });
});

describe('runActions: navegação acumulada', () => {
  it('[goto A, wait 100, goto B] navega UMA vez, para B, depois do wait (aviso no log)', async () => {
    const fake = fakeHost({ instantWait: false });
    const h = harness({ host: fake });
    let result: ActionRunResult | null = null;
    const p = runActions(
      actions(
        { do: 'goto', slide: 'ep1.s13' },
        { do: 'wait', ms: 100 },
        { do: 'setVar', name: 'money', op: 'set', value: '9' },
        { do: 'goto', slide: 'ep1.s14' },
      ),
      h.ctx,
    ).then((r) => (result = r));
    await flush();
    expect(result).toBeNull(); // o wait NÃO dispara a navegação
    fake.waits[0]?.resolve();
    await p;
    expect(result).toEqual<ActionRunResult>({
      navigation: { kind: 'slide', slide: 'ep1.s14', via: 'goto' },
      executed: 4,
      failed: 0,
      aborted: false,
    });
    expect(h.state.vars['money']).toBe(9); // o que vem depois do goto roda (igual ao VBA)
    expect(h.fake.logs.some((l) => l.level === 'warn' && /vale a última/.test(l.message))).toBe(true);
  });

  it('listas aninhadas (if/onFull/prompt.then/resultados) usam o MESMO acumulador', async () => {
    const fake = fakeHost({ autoOutcome: 'win' });
    const h = harness({ host: fake });
    h.state.vars['cards'] = ['a', 'b', 'c'];
    const p = runActions(
      actions(
        { do: 'if', cond: 'money == 50', then: [{ do: 'goto', slide: 'ep1.s11' }] },
        { do: 'giveItem', list: 'cards', item: '"d"', onFull: [{ do: 'goto', slide: 'ep1.s13' }] },
        { do: 'prompt', variable: 'name', then: [{ do: 'goto', slide: 'ep1.s14' }] },
        { do: 'startModule', module: 'battle', onWin: [{ do: 'goto', slide: 'ep1.s15' }] },
        { do: 'setVar', name: 'money', op: 'set', value: '1' },
      ),
      h.ctx,
    );
    await flush();
    fake.prompts[0]?.resolve('x');
    const r = await p;
    expect(r.navigation).toEqual({ kind: 'slide', slide: 'ep1.s15', via: 'goto' });
    expect(h.state.vars['money']).toBe(1);
    expect(h.fake.logs.filter((l) => /vale a última/.test(l.message))).toHaveLength(3);
  });

  it('signal abortado pula o resto e DESCARTA a navegação acumulada (aborted: true)', async () => {
    const fake = fakeHost({ instantWait: false });
    const ac = new AbortController();
    const h = harness({ host: fake, signal: ac.signal });
    const p = runActions(
      actions(
        { do: 'goto', slide: 'ep1.s13' },
        { do: 'wait', ms: 1000 },
        { do: 'setVar', name: 'money', op: 'set', value: '0' },
      ),
      h.ctx,
    );
    await flush();
    ac.abort(); // o jogador tocou e o slide saiu
    const r = await p;
    expect(r).toEqual<ActionRunResult>({ navigation: null, executed: 2, failed: 0, aborted: true });
    expect(h.state.vars['money']).toBe(50);
    // o wait pendente resolver depois não ressuscita a lista
    fake.waits[0]?.resolve();
    await flush();
    expect(h.state.vars['money']).toBe(50);
  });

  it('signal já abortado: nada roda', async () => {
    const ac = new AbortController();
    ac.abort();
    const h = harness({ signal: ac.signal });
    const r = await runActions(actions({ do: 'setVar', name: 'money', op: 'set', value: '0' }), h.ctx);
    expect(r).toMatchObject({ aborted: true, executed: 0, navigation: null });
    expect(h.state.vars['money']).toBe(50);
  });

  it('context onExit ignora navegação (log); pauseOverlay devolve a navegação, resolvida a partir do slide de baixo', async () => {
    const onExit = harness({ context: 'onExit' });
    const r1 = await runActions(
      actions({ do: 'hide', targets: ['ep1.s10/2'] }, { do: 'goto', slide: 'ep1.s13' }),
      onExit.ctx,
    );
    expect(r1.navigation).toBeNull();
    expect(onExit.state.world.objects['ep1.s10/2']).toEqual({ visible: false, chapter: 'ep1' });
    expect(onExit.fake.logs.some((l) => /ignorada dentro do onExit/.test(l.message))).toBe(true);

    const pause = harness({ context: 'pauseOverlay', at: 'ep1.s11' });
    const r2 = await runActions(actions({ do: 'resume' }, { do: 'next' }), pause.ctx);
    expect(pause.fake.calls[0]).toEqual(['resume']);
    expect(r2.navigation).toEqual({ kind: 'slide', slide: 'ep1.s13', via: 'next' });
  });
});

describe('runActions: destinos de navegação', () => {
  it('next/prev/first/last via resolveSequential; next no último = endShow ou loop (Chapter.onEnd)', async () => {
    const nav = async (at: string, a: Action) => (await runActions([a], harness({ at }).ctx)).navigation;
    expect(await nav('ep1.s11', { do: 'next' })).toEqual({ kind: 'slide', slide: 'ep1.s13', via: 'next' });
    expect(await nav('ep1.s13', { do: 'prev' })).toEqual({ kind: 'slide', slide: 'ep1.s11', via: 'prev' });
    expect(await nav('ep1.s12', { do: 'next' })).toEqual({ kind: 'slide', slide: 'ep1.s13', via: 'next' });
    expect(await nav('ep1.s13', { do: 'next' })).toEqual({ kind: 'slide', slide: 'ep1.s14', via: 'next' });
    expect(await nav('ep1.s14', { do: 'first' })).toEqual({ kind: 'slide', slide: 'ep1.s10', via: 'first' });
    expect(await nav('ep1.s10', { do: 'last' })).toEqual({ kind: 'slide', slide: 'ep1.s15', via: 'last' });
    expect(await nav('ep1.s10', { do: 'prev' })).toBeNull();
    expect(await nav('ep1.s15', { do: 'next' })).toEqual({ kind: 'endShow' });
    expect(await nav('ep2.s21', { do: 'next' })).toEqual({ kind: 'slide', slide: 'ep2.s20', via: 'next' });
    const h = harness();
    expect(sequentialRequest(h.project, h.index, 'ep2.s21', 'next')).toEqual({
      kind: 'slide',
      slide: 'ep2.s20',
      via: 'next',
    });
  });

  it('lastViewed vai a history[-2]; sem anterior não faz nada', async () => {
    const h = harness({ at: 'ep1.s13' });
    h.state.history = ['ep1.s10', 'ep1.s14', 'ep1.s13'];
    expect((await runActions([{ do: 'lastViewed' }], h.ctx)).navigation).toEqual({
      kind: 'slide',
      slide: 'ep1.s14',
      via: 'lastViewed',
    });
    const h2 = harness();
    expect((await runActions([{ do: 'lastViewed' }], h2.ctx)).navigation).toBeNull();
  });

  it('call/return resolvem pela pilha; pilha vazia → fallback next (ou none)', async () => {
    const h = harness({ at: 'ep1.s14' });
    expect((await runActions([{ do: 'call', slide: 'ep1.s10' }], h.ctx)).navigation).toEqual({
      kind: 'slide',
      slide: 'ep1.s10',
      via: 'call',
    });
    h.state.callStack.push({ returnTo: 'ep1.s11', callee: 'ep1.s14' });
    expect((await runActions([{ do: 'return' }], h.ctx)).navigation).toEqual({
      kind: 'slide',
      slide: 'ep1.s11',
      via: 'return',
    });
    expect(h.state.callStack).toHaveLength(1); // desempilha só ao ENTRAR (enterSlide)
    h.state.callStack = [];
    expect((await runActions([{ do: 'return' }], h.ctx)).navigation).toEqual({
      kind: 'slide',
      slide: 'ep1.s15',
      via: 'next',
    });
    expect((await runActions([{ do: 'return', fallback: 'none' }], h.ctx)).navigation).toBeNull();
  });

  it('randomGoto é determinístico pelo RNG do jogo e respeita os pesos; estado do RNG vai para o estado', async () => {
    const pick = async (seed: string, weights?: number[]) => {
      const h = harness();
      h.ctx.rng = createRng(seed);
      const a: Action = weights
        ? { do: 'randomGoto', slides: ['ep1.s11', 'ep1.s13', 'ep1.s14'], weights }
        : { do: 'randomGoto', slides: ['ep1.s11', 'ep1.s13', 'ep1.s14'] };
      const r = await runActions([a], h.ctx);
      expect(h.state.rng).toBe(h.ctx.rng.state());
      return r.navigation;
    };
    expect(await pick('x')).toEqual(await pick('x'));
    for (const seed of ['a', 'b', 'c', 'd', 'e'])
      expect(await pick(seed, [0, 0, 1])).toEqual({ kind: 'slide', slide: 'ep1.s14', via: 'random' });
  });

  it('gameOver/retry/load/newGame/startChapter/endShow viram pedidos (offerRetry padrão: sem slide = true)', async () => {
    const one = async (a: Action) => (await runActions([a], harness().ctx)).navigation;
    expect(await one({ do: 'gameOver' })).toEqual({ kind: 'gameOver', offerRetry: true });
    expect(await one({ do: 'gameOver', slide: 'ep1.s15' })).toEqual({
      kind: 'gameOver',
      slide: 'ep1.s15',
      offerRetry: false,
    });
    expect(await one({ do: 'retry' })).toEqual({ kind: 'retry' });
    expect(await one({ do: 'load', slot: 'latest' })).toEqual({ kind: 'load', slot: 'latest' });
    expect(await one({ do: 'load' })).toEqual({ kind: 'load', slot: null });
    expect(await one({ do: 'newGame' })).toEqual({ kind: 'newGame' });
    expect(await one({ do: 'startChapter', chapter: 'ep2', mode: 'continue' })).toEqual({
      kind: 'startChapter',
      chapter: 'ep2',
      mode: 'continue',
    });
    expect(await one({ do: 'endShow' })).toEqual({ kind: 'endShow' });
    expect(await one({ do: 'startChapter', chapter: 'ep9', mode: 'start' })).toBeNull();
  });
});

describe('runActions: estado, mundo, perfil, módulos', () => {
  it('giveItem respeita max e duplicatas (onFull roda quando cheia); removeItem', async () => {
    const h = harness();
    await runActions(
      actions(
        { do: 'giveItem', list: 'cards', item: '"A"' },
        { do: 'giveItem', list: 'cards', item: '"A"' },
        { do: 'giveItem', list: 'cards', item: '"B"' },
        {
          do: 'giveItem',
          list: 'cards',
          item: '"C"',
          max: 2,
          onFull: [{ do: 'setVar', name: 'name', op: 'set', value: '"cheia"' }],
        },
        { do: 'giveItem', list: 'cards', item: '"C"' },
        {
          do: 'giveItem',
          list: 'cards',
          item: '"D"',
          onFull: [{ do: 'setVar', name: 'money', op: 'set', value: '0' }],
        },
        { do: 'removeItem', list: 'cards', item: '"B"' },
      ),
      h.ctx,
    );
    expect(h.state.vars).toMatchObject({ cards: ['A', 'C'], name: 'cheia', money: 0 });
  });

  it('setFlag/completeChapter vão para o host (perfil global)', async () => {
    const h = harness();
    await runActions(
      actions(
        { do: 'setFlag', name: 'viuFinal', value: 'money > 10' },
        { do: 'completeChapter' },
        { do: 'completeChapter', chapter: 'ep2' },
      ),
      h.ctx,
    );
    expect(h.fake.calls).toEqual([
      ['setFlag', 'viuFinal', true],
      ['completeChapter', 'ep1'],
      ['completeChapter', 'ep2'],
    ]);
  });

  it('mundo: hide/show/setText/setImage/setPos gravam WorldOverride.chapter = capítulo atual e avisam o host', async () => {
    const h = harness({ at: 'ep2.s20' });
    await runActions(
      actions(
        { do: 'hide', targets: ['ep1.s10/5', { identity: 'ep1:A12' }], fadeMs: 200 },
        { do: 'show', targets: ['ep1.s10/5'] },
        { do: 'setText', target: 'ep2.s20/3', text: 'Você tem {money} C' },
        { do: 'setImage', target: { identity: 'carta' }, asset: IMG2 },
        { do: 'setImage', target: 'ep2.s20/4', assetExpr: '"naoexiste00000000"' },
        { do: 'setPos', target: 'ep2.s20/3', x: '10 + 5' },
      ),
      h.ctx,
    );
    expect(h.state.world).toEqual({
      objects: {
        'ep1.s10/5': { visible: true, chapter: 'ep2' },
        'ep2.s20/3': { text: 'Você tem 50 C', x: 15, chapter: 'ep2' },
      },
      identities: {
        'ep1:A12': { visible: false, chapter: 'ep2' },
        carta: { image: IMG2, chapter: 'ep2' },
      },
    });
    expect(h.fake.calls).toEqual([
      ['setVisible', ['ep1.s10/5', { identity: 'ep1:A12' }], false, 200],
      ['setVisible', ['ep1.s10/5'], true, undefined],
      ['setText', 'ep2.s20/3', 'Você tem 50 C'],
      ['setImage', { identity: 'carta' }, IMG2],
      ['setPosition', 'ep2.s20/3', 15, undefined],
    ]);
  });

  it('music grava state.bgm (faixa inexistente falha); sound/media/url (só http/https/mailto) vão ao host', async () => {
    const h = harness();
    const r = await runActions(
      actions(
        { do: 'music', track: 'TemaDoMenu', volume: 0.5, fadeMs: 300 },
        { do: 'music', track: 'NaoExiste' },
        { do: 'sound', asset: IMG2, volume: 0.3 },
        { do: 'sound', stopAll: true },
        { do: 'media', target: 'ep1.s10/9', op: 'toggle' },
        { do: 'url', href: 'https://exemplo.org' },
        { do: 'url', href: 'javascript:alert(1)' },
      ),
      h.ctx,
    );
    expect(h.state.bgm).toEqual({ track: 'TemaDoMenu', volume: 0.5 });
    expect(r.failed).toBe(2);
    expect(h.fake.calls).toEqual([
      ['music', 'TemaDoMenu', { fadeMs: 300, volume: 0.5 }],
      ['sound', IMG2, { volume: 0.3 }],
      ['sound', null, { stopAll: true }],
      ['media', 'ep1.s10/9', 'toggle', undefined],
      ['openUrl', 'https://exemplo.org'],
    ]);
    await runActions([{ do: 'music', track: null }], h.ctx);
    expect(h.state.bgm).toBeNull();
  });

  it('checkpoint explícito e implícito (startModule/challenge) gravam state.checkpoint com a música', async () => {
    const fake = fakeHost({ autoOutcome: 'fugiu' });
    const h = harness({ host: fake, at: 'ep1.s11' });
    h.state.bgm = { track: 'TemaDoMenu' };
    await runActions(actions({ do: 'checkpoint', label: 'antes' }), h.ctx);
    expect(h.state.checkpoint).toMatchObject({ slideId: 'ep1.s11', label: 'antes', bgm: { track: 'TemaDoMenu' } });
    await runActions(
      actions({
        do: 'startModule',
        module: 'battle',
        checkpoint: 'ep1.s10',
        onLose: [{ do: 'setVar', name: 'money', op: 'set', value: '0' }],
        outcomes: { escapou: [{ do: 'setVar', name: 'money', op: 'set', value: '1' }] },
      }),
      h.ctx,
    );
    // resultado com nome desconhecido → onLose + log
    expect(h.state.vars['money']).toBe(0);
    expect(h.state.checkpoint).toMatchObject({ slideId: 'ep1.s10', vars: { money: 50 } });
    expect(fake.calls.find((c) => c[0] === 'startModule')).toEqual(['startModule', 'battle', {}, 'ep1.s10']);
    expect(fake.logs.some((l) => /desconhecido "fugiu"/.test(l.message))).toBe(true);
  });

  it('challenge: skip roda onSkip (ausente = onWin); outcomes com nome', async () => {
    const run = async (outcome: string, withSkip: boolean) => {
      const fake = fakeHost({ autoOutcome: outcome });
      const h = harness({ host: fake });
      const a: Action = {
        do: 'challenge',
        title: 'Batalha',
        module: 'battle',
        onWin: [{ do: 'setVar', name: 'name', op: 'set', value: '"win"' }],
        onLose: [{ do: 'setVar', name: 'name', op: 'set', value: '"lose"' }],
        outcomes: { fugiu: [{ do: 'setVar', name: 'name', op: 'set', value: '"fugiu"' }] },
        ...(withSkip ? { onSkip: [{ do: 'setVar', name: 'name', op: 'set', value: '"skip"' }] as Action[] } : {}),
      };
      await runActions([a], h.ctx);
      return h.state.vars['name'];
    };
    expect(await run('skip', true)).toBe('skip');
    expect(await run('skip', false)).toBe('win');
    expect(await run('fugiu', false)).toBe('fugiu');
    expect(await run('lose', false)).toBe('lose');
  });

  it('prompt numérico converte; cancelado mantém a variável e não roda then', async () => {
    const fake = fakeHost();
    const h = harness({ host: fake });
    const p1 = runActions(
      actions({
        do: 'prompt',
        variable: 'money',
        numeric: true,
        then: [{ do: 'setVar', name: 'name', op: 'set', value: '"ok"' }],
      }),
      h.ctx,
    );
    await flush();
    fake.prompts[0]?.resolve(' 12,5 ');
    await p1;
    expect(h.state.vars).toMatchObject({ money: 12.5, name: 'ok' });
    const p2 = runActions(
      actions({ do: 'prompt', variable: 'money', then: [{ do: 'setVar', name: 'name', op: 'set', value: '"no"' }] }),
      h.ctx,
    );
    await flush();
    fake.prompts[1]?.resolve(null);
    await p2;
    expect(h.state.vars).toMatchObject({ money: 12.5, name: 'ok' });
  });
});

describe('contextos de expressão', () => {
  const slide = slideWith('ep1.s10', [
    textShape('ep1.s10/2', 'Olá\nmundo', { identity: 'ep1:placa' }),
    shape('ep1.s10/3', { hidden: true }),
    shape('ep1.s10/4', { visibleWhen: 'money > 100' }),
    {
      id: 'ep1.s10/5',
      name: 'G',
      kind: 'group',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      hidden: true,
      children: [shape('ep1.s10/6')],
    },
  ]);

  it('funções = EXATAMENTE GAME_FUNCTIONS; perfil só completed/flag', () => {
    const h = harness({ slide });
    expect(Object.keys(h.ctx.eval.functions ?? {}).sort()).toEqual(GAME_FUNCTIONS.map((f) => f.name).sort());
    const pctx = createProfileEvalContext(h.profile);
    expect(Object.keys(pctx.functions ?? {}).sort()).toEqual(
      GAME_FUNCTIONS.filter((f) => f.contexts.includes('profile'))
        .map((f) => f.name)
        .sort(),
    );
  });

  it('visible(ref): mundo > base no slide atual (hidden, visibleWhen, grupo) > true', () => {
    const h = harness({ slide });
    const v = (src: string) => evalExpr(src, h.ctx.eval);
    expect(v('visible("ep1.s10/2")')).toBe(true);
    expect(v('visible("ep1.s10/3")')).toBe(false); // hidden base
    expect(v('visible("ep1.s10/4")')).toBe(false); // visibleWhen falso
    expect(v('visible("ep1.s10/6")')).toBe(false); // grupo pai oculto
    expect(v('visible("ep9.s1/1")')).toBe(true); // outro slide sem estado → true
    expect(v('visible("ep1:placa")')).toBe(true); // identidade presente no slide
    h.state.world.identities['ep1:placa'] = { visible: false, chapter: 'ep1' };
    h.state.world.objects['ep1.s10/3'] = { visible: true, chapter: 'ep1' };
    h.state.world.objects['ep9.s1/1'] = { visible: false };
    h.state.vars['money'] = 500;
    expect(v('visible("ep1:placa")')).toBe(false);
    expect(v('visible("ep1.s10/2")')).toBe(false); // identidade esconde o objeto
    expect(v('visible("ep1.s10/3")')).toBe(true); // mundo tira o hidden base
    expect(v('visible("ep1.s10/4")')).toBe(true);
    expect(v('visible("ep9.s1/1")')).toBe(false);
    expect(v('visible("ep1:outra")')).toBe(true);
    h.state.world.identities['ep1:outra'] = { visible: false };
    expect(v('visible("ep1:outra")')).toBe(false); // ChecarSeMorreu
  });

  it('textOf(ref): mundo > texto do objeto no slide atual > ""', () => {
    const h = harness({ slide });
    const v = (src: string) => evalExpr(src, h.ctx.eval);
    expect(v('textOf("ep1.s10/2")')).toBe('Olá\nmundo');
    expect(v('textOf("ep9.s1/1")')).toBe('');
    h.state.world.objects['ep1.s10/2'] = { text: 'novo' };
    expect(v('textOf("ep1.s10/2")')).toBe('novo');
    expect(v('textOf("ep1:placa")')).toBe('novo');
  });

  it('visited/table/chapter/slide/completed/flag/rand', () => {
    const h = harness({ slide });
    const v = (src: string) => evalExpr(src, h.ctx.eval);
    expect(v('visited("ep1.s10") && !visited("ep1.s11")')).toBe(true);
    expect(v('table("cartas", "CartaA", "Poder")')).toBe(7);
    expect(v('table("cartas", "Nada", "Poder")')).toBeNull();
    expect(v('table("loja", "Pão", "preco")')).toBe(20);
    expect(v('table("inimigos", "Monstro", 1)')).toBe(50);
    expect(v('table("matriz", "Maçã", 1)')).toBe(500);
    expect(v('table("naoexiste", 1, "x")')).toBeNull();
    expect(v('chapter() + "/" + slide()')).toBe('ep1/ep1.s10');
    h.profile.completedChapters.push('ep1');
    h.profile.flags['final'] = 'bom';
    expect(v('completed("ep1") && !completed("ep2")')).toBe(true);
    expect(v('flag("final")')).toBe('bom');
    expect(v('flag("nada")')).toBeNull();
    const pctx = createProfileEvalContext(h.profile);
    expect(evalExpr('completed("ep1") && flag("final") == "bom"', pctx)).toBe(true);
    expect(() => evalExpr('money', pctx)).toThrow(/desconhecida/);
    expect(() => evalExpr('visited("ep1.s10")', pctx)).toThrow(/desconhecida/);
    const a = createEvalContext({ state: h.state, rng: createRng(1), tables: TABLES, profile: h.profile, slide });
    const b = createEvalContext({ state: h.state, rng: createRng(1), tables: TABLES, profile: h.profile, slide });
    expect(evalExpr('rand(1, 6)', a)).toBe(evalExpr('rand(1, 6)', b));
  });
});
