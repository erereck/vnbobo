/**
 * L02 (F6) — semântica das REGRAS no núcleo (Node): FORMATO §5.9.2 e `docs/F6_DESENHO.md` §D3.1, um teste por
 * regra (critério (a) da L02). O jogo do navegador usa a MESMA `LogicSession` (testes `dom-logic*`).
 */
import { emptyWorld, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { newGameState, writeWorld } from '../src/core/index.ts';
import {
  ChangeTracker,
  NO_CHANGES,
  crosses,
  exprDeps,
  hasChanges,
  hudVisibleOn,
  jsonEqual,
  watchDeps,
} from '../src/core/logic.ts';
import { flush, makeProject } from './core-support.ts';
import { act, logicSlide, logicWorld, varsRule, whenRule } from './logic-support.ts';

describe('L02 (a) — quando as regras rodam', () => {
  it('ordem: as do CAPÍTULO (na ordem do array) e depois as do SLIDE', async () => {
    const w = await logicWorld({
      chapterWatches: [
        whenRule('c1', 'Placar >= 1', [act.add('Log', '"C1"')]),
        whenRule('c2', 'Placar >= 1', [act.add('Log', '"C2"')]),
      ],
      slide: logicSlide('ep1.s10', { watches: [whenRule('s1', 'Placar >= 1', [act.add('Log', '"S1"')])] }),
    });
    await w.run([act.set('Placar', '1')]);
    expect(w.vars()['Log']).toBe('C1C2S1');
  });

  it('"Somar 1; Somar 1" com "Quando Placar == 2" dispara UMA vez (e "== 1", o valor do meio, nunca)', async () => {
    const w = await logicWorld({
      slide: logicSlide('ep1.s10', {
        watches: [
          whenRule('dois', 'Placar == 2', [act.add('Hits', '1')]),
          whenRule('um', 'Placar == 1', [act.add('X0', '1')]),
        ],
      }),
    });
    await w.run([act.add('Placar', '1'), act.add('Placar', '1')]);
    expect(w.vars()['Placar']).toBe(2);
    expect(w.vars()['Hits']).toBe(1);
    expect(w.vars()['X0']).toBe(0);
  });

  it('a SUBIDA não repete enquanto a condição continua verdadeira; descer e subir de novo dispara', async () => {
    const w = await logicWorld({
      chapterWatches: [whenRule('tres', 'Placar >= 3', [act.add('Hits', '1')])],
    });
    await w.run([act.set('Placar', '3')]);
    await w.run([act.set('Placar', '4')]);
    await w.run([act.set('Placar', '9')]);
    expect(w.vars()['Hits']).toBe(1);
    await w.run([act.set('Placar', '1')]);
    expect(w.vars()['Hits']).toBe(1);
    await w.run([act.set('Placar', '5')]);
    expect(w.vars()['Hits']).toBe(2);
  });

  it('com `vars`: dispara quando o VALOR muda (escrever o mesmo valor não conta) e só com `when` verdadeira', async () => {
    const w = await logicWorld({
      slide: logicSlide('ep1.s10', {
        watches: [
          varsRule('v', ['Vida'], [act.add('Hits', '1')]),
          varsRule('vw', ['Vida'], [act.add('X0', '1')], 'Vida < 5'),
        ],
      }),
    });
    await w.run([act.set('Vida', '10')]); // o mesmo valor: nada mudou
    expect(w.vars()['Hits']).toBe(0);
    await w.run([act.set('Vida', '8')]);
    await w.run([act.set('Vida', '7')]);
    expect(w.vars()['Hits']).toBe(2);
    expect(w.vars()['X0']).toBe(0);
    await w.run([act.set('Vida', '4')]);
    await w.run([act.set('Vida', '3')]); // `vars` + `when`: a cada mudança com a condição verdadeira (não é subida)
    expect(w.vars()['Hits']).toBe(4);
    expect(w.vars()['X0']).toBe(2);
  });

  it('cascata: as mudanças das regras são reavaliadas; 8 rodadas e PARA com erro registrado', async () => {
    // R1..R10 em corrente: R(i) muda X(i) quando X(i−1) muda
    const chain = Array.from({ length: 10 }, (_, i) => varsRule(`r${i + 1}`, [`X${i}`], [act.set(`X${i + 1}`, '1')]));
    const w = await logicWorld({ slide: logicSlide('ep1.s10', { watches: chain }) });
    await w.run([act.set('X0', '1')]);
    for (let i = 1; i <= 8; i++) expect(w.vars()[`X${i}`], `X${i}`).toBe(1);
    expect(w.vars()['X9']).toBe(0);
    expect(w.vars()['X10']).toBe(0);
    const err = w.fake.logs.filter((l) => l.level === 'error');
    expect(err).toHaveLength(1);
    expect(err[0]?.message).toMatch(/cascata de regras passou de 8 rodadas/);
  });

  it('cascata: cada regra dispara no máximo 1× (ping-pong A↔B termina sem erro)', async () => {
    const w = await logicWorld({
      slide: logicSlide('ep1.s10', {
        watches: [varsRule('a', ['X0'], [act.add('X1', '1')]), varsRule('b', ['X1'], [act.add('X0', '1')])],
      }),
    });
    await w.run([act.set('X0', '1')]);
    expect(w.vars()['X1']).toBe(1);
    expect(w.vars()['X0']).toBe(2);
    expect(w.fake.logs.filter((l) => l.level === 'error')).toEqual([]);
  });

  it('navegação da REGRA e da LISTA no fim da lista: vale a ÚLTIMA (a da regra), com aviso', async () => {
    const w = await logicWorld({
      chapterWatches: [whenRule('fim', 'Placar >= 3', [act.goto('ep1.s14')])],
    });
    await w.run([act.goto('ep1.s11'), act.set('Placar', '3')]);
    expect(w.navs).toEqual([{ kind: 'slide', slide: 'ep1.s14', via: 'goto' }]);
    expect(w.fake.logs.some((l) => l.level === 'warn' && /vale a última/.test(l.message))).toBe(true);
  });

  it('carregar (linha de base `fresh`) NÃO dispara; a regra do capítulo com a condição JÁ verdadeira nunca dispara', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('tres', 'Placar >= 3', [act.add('Hits', '1')])] });
    w.state.vars['Placar'] = 5; // veio do save
    await w.session.enter(true);
    await w.run([act.set('Placar', '6')]);
    expect(w.vars()['Hits']).toBe(0);
  });

  it('"Vida −10; mensagem modal" dispara "Vida ≤ 0 → Game over" ANTES da mensagem (e a mensagem não aparece)', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('morreu', 'Vida <= 0', [act.gameOver()])] });
    const r = await w.run([act.add('Vida', '-10'), act.modal('Ai!')]);
    expect(w.navs).toEqual([{ kind: 'gameOver', offerRetry: true }]);
    expect(w.fake.calls.some((c) => c[0] === 'message')).toBe(false);
    expect(r.aborted).toBe(true);
  });

  it('…e quando a regra NÃO navega, ela roda antes da mensagem e a lista segue', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('morreu', 'Vida <= 0', [act.set('Flag', 'true')])] });
    let flagAtMessage: unknown = null;
    const orig = w.fake.host.message;
    w.fake.host.message = (text, style, ms) => {
      flagAtMessage = w.vars()['Flag'];
      return orig(text, style, ms);
    };
    const p = w.run([act.add('Vida', '-10'), act.modal('Ai!'), act.set('Placar', '1')]);
    await flush();
    expect(flagAtMessage).toBe(true);
    w.fake.modals[0]?.resolve();
    await p;
    expect(w.vars()['Placar']).toBe(1);
  });

  it('"…; esperar 5 s" dispara a regra ANTES da espera (não 5 s depois)', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('tres', 'Placar >= 3', [act.set('Flag', 'true')])] });
    w.fake.instantWait = false;
    const p = w.run([act.set('Placar', '3'), act.wait(5000)]);
    await flush();
    expect(w.fake.waits).toHaveLength(1);
    expect(w.vars()['Flag']).toBe(true);
    w.fake.waits[0]?.resolve();
    await p;
  });

  it('lista ABORTADA pela saída do slide: a mudança pendente não se perde — a regra do capítulo dispara 1× na entrada seguinte', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('tres', 'Placar >= 3', [act.add('Hits', '1')])] });
    w.fake.instantWait = false;
    const p = w.run([act.wait(1000)]);
    await flush();
    w.state.vars['Placar'] = 3; // escrita fora de lista (ex.: o módulo do slide) durante a espera
    w.abort.abort(); // o slide sai: a lista suspensa é abortada
    w.abort = new AbortController();
    const r = await p;
    expect(r.aborted).toBe(true);
    expect(w.vars()['Hits']).toBe(0);
    await w.enter(logicSlide('ep1.s11'));
    expect(w.vars()['Hits']).toBe(1);
    await w.enter(logicSlide('ep1.s13'));
    await w.run([act.set('X0', '1')]);
    expect(w.vars()['Hits']).toBe(1);
  });

  it('duas listas CONCORRENTES (Ao Entrar com espera + um clique) não perdem nem repetem disparo', async () => {
    const w = await logicWorld({
      slide: logicSlide('ep1.s10', {
        watches: [varsRule('cada', ['X0'], [act.add('Hits', '1')]), whenRule('dois', 'X0 >= 2', [act.add('X1', '1')])],
      }),
    });
    w.fake.instantWait = false;
    const onEnter = w.run([act.add('X0', '1'), act.wait(1000), act.add('X0', '1')], { site: 'slide.onEnter' });
    await flush();
    expect(w.vars()['Hits']).toBe(1); // antes da espera
    await w.run([act.add('X0', '1')], { site: 'object.click:ep1.s10/1' });
    expect(w.vars()['Hits']).toBe(2);
    expect(w.vars()['X1']).toBe(1);
    w.fake.waits[0]?.resolve();
    await onEnter;
    expect(w.vars()['X0']).toBe(3);
    expect(w.vars()['Hits']).toBe(3);
    expect(w.vars()['X1']).toBe(1); // a subida "X0 >= 2" disparou uma vez só
  });

  it('a regra do slide ganha a linha de base na ENTRADA: mudanças de antes não a disparam; o `onEnter` pode', async () => {
    const w = await logicWorld();
    w.state.vars['Placar'] = 7; // mudança pendente (ex.: o `onExit` do slide anterior)
    const s11 = logicSlide('ep1.s11', {
      watches: [varsRule('p', ['Placar'], [act.add('Hits', '1')]), whenRule('w', 'Placar >= 8', [act.add('X0', '1')])],
    });
    await w.enter(s11);
    expect(w.vars()['Hits']).toBe(0);
    await w.run([act.set('Placar', '8')], { site: 'slide.onEnter' });
    expect(w.vars()['Hits']).toBe(1);
    expect(w.vars()['X0']).toBe(1);
  });

  it('ponto (v): uma Regra do Capítulo vê as mudanças da entrada (visitados) e pode navegar', async () => {
    const w = await logicWorld({
      chapterWatches: [whenRule('volta', 'visited("ep1.s11") and visited("ep1.s13")', [act.goto('ep1.s14')])],
    });
    await w.enter(logicSlide('ep1.s11'));
    expect(w.navs).toEqual([]);
    const navigated = await w.enter(logicSlide('ep1.s13'));
    expect(navigated).toBe(true);
    expect(w.navs).toEqual([{ kind: 'slide', slide: 'ep1.s14', via: 'goto' }]);
  });

  it('o evento de lógica: disparou (`fired`) e o que espera (`waiting` + `now`: "Placar ≥ 3 — agora 2")', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('tres', 'Placar >= 3', [act.add('Hits', '1')])] });
    await w.run([act.set('Placar', '2')]);
    expect(w.events.at(-1)).toEqual({
      id: 'tres',
      kind: 'watch',
      owner: 'chapter',
      ownerId: 'ep1',
      fired: false,
      waiting: 'Placar >= 3',
      now: { Placar: 2 },
    });
    await w.run([act.set('Placar', '3')]);
    expect(w.events.at(-1)).toEqual({ id: 'tres', kind: 'watch', owner: 'chapter', ownerId: 'ep1', fired: true });
  });

  it('condição que FALHA ao avaliar = falsa, registrada 1×', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('ruim', 'Placar > "x" + 1', [act.add('Hits', '1')])] });
    await w.run([act.set('Placar', '1')]);
    await w.run([act.set('Placar', '2')]);
    expect(w.vars()['Hits']).toBe(0);
    expect(w.fake.logs.filter((l) => /condição da regra/.test(l.message))).toHaveLength(1);
  });

  it('`onExit` não é ponto de avaliação (navegação de regra ali seria ignorada): a entrada seguinte consome', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('tres', 'Placar >= 3', [act.add('Hits', '1')])] });
    await w.run([act.set('Placar', '3')], { context: 'onExit' });
    expect(w.vars()['Hits']).toBe(0);
    await w.enter(logicSlide('ep1.s11'));
    expect(w.vars()['Hits']).toBe(1);
  });

  it('durante uma navegação (transição) a avaliação ESPERA a entrada', async () => {
    const w = await logicWorld({ chapterWatches: [whenRule('tres', 'Placar >= 3', [act.add('Hits', '1')])] });
    w.busy = true;
    await w.run([act.set('Placar', '3')]);
    expect(w.vars()['Hits']).toBe(0);
    w.busy = false;
    await w.enter(logicSlide('ep1.s11'));
    expect(w.vars()['Hits']).toBe(1);
  });
});

describe('L02 (a) — mudanças por DIFERENÇA: cada caminho de escrita faz a regra disparar', () => {
  const paths: {
    name: string;
    write: (w: Awaited<ReturnType<typeof logicWorld>>) => Promise<void>;
    /** Variável que a regra soma (padrão `Hits`, a regra de subida). */
    expectVar?: string;
  }[] = [
    { name: 'ação setVar', write: async (w) => void (await w.run([act.set('Placar', '3')])) },
    { name: 'ação setVar (somar)', write: async (w) => void (await w.run([act.add('Placar', '3')])) },
    {
      name: 'ação giveItem',
      write: async (w) => void (await w.run([{ do: 'giveItem', list: 'Itens', item: '"chave"' }])),
    },
    {
      name: 'ação removeItem (a regra "Quando Itens mudar" com "não tem a chave")',
      write: async (w) => {
        w.state.vars['Itens'] = ['x', 'chave'];
        await w.session.enter(true);
        await w.run([{ do: 'removeItem', list: 'Itens', item: '"chave"' }]);
        expect(w.vars()['Itens']).toEqual(['x']);
      },
      expectVar: 'X0',
    },
    {
      name: 'ação prompt (resposta)',
      write: async (w) => {
        const p = w.run([{ do: 'prompt', variable: 'Log' }]);
        await flush();
        w.fake.prompts[0]?.resolve('chave');
        await p;
      },
    },
    {
      name: 'campo de texto (escrita direta do jogo + ponto de avaliação)',
      write: async (w) => {
        w.state.vars['Log'] = 'chave';
        await w.session.changed();
      },
    },
    {
      name: '`ctx.vars.set` de um módulo (fim do quadro)',
      write: async (w) => {
        w.state.vars['Placar'] = 3;
        await w.session.changed();
      },
    },
    {
      name: '`setVar` do modo dev',
      write: async (w) => {
        w.state.vars['Itens'] = ['chave'];
        await w.session.changed();
      },
    },
    {
      name: 'mundo (`show`/`hide` — visible())',
      write: async (w) => void (await w.run([{ do: 'hide', targets: ['ep1.s10/9'] }])),
    },
    {
      name: 'perfil (`setFlag` — flag())',
      write: async (w) => {
        await w.run([{ do: 'setFlag', name: 'k', value: '1' }]);
        // o jogo soma a versão do perfil no `setFlag` do host
        w.profileVersion++;
        w.profile.flags['k'] = 1;
        await w.session.changed();
      },
    },
  ];
  for (const p of paths)
    it(p.name, async () => {
      const w = await logicWorld({
        chapterWatches: [
          whenRule(
            'qualquer',
            'Placar >= 3 or has(Itens, "chave") or Log == "chave" or not visible("ep1.s10/9") or flag("k") == 1',
            [act.add('Hits', '1')],
          ),
          varsRule('itens', ['Itens'], [act.add('X0', '1')], 'not has(Itens, "chave")'),
        ],
      });
      await p.write(w);
      expect(w.vars()[p.expectVar ?? 'Hits']).toBe(1);
    });

  it('correções do save: a diferença vê a variável que o restaurar trocou (o carregar é linha de base: não dispara)', () => {
    const project = makeProject();
    const a = newGameState(project, { seed: 's' });
    const t = new ChangeTracker();
    t.reset(a, { profile: 0 });
    const b = { ...a, vars: { ...a.vars, money: 99 } }; // o `restoreSave` trocou o valor
    const c = t.take(b, { profile: 0 });
    expect([...c.vars]).toEqual(['money']);
  });

  it('o modo dev CONGELA as listas das variáveis (uma mutação no lugar lança — prova a regra)', async () => {
    const w = await logicWorld({ devFreeze: true, chapterWatches: [whenRule('x', 'Placar > 0', [])] });
    await w.run([{ do: 'giveItem', list: 'Itens', item: '"a"' }]);
    const list = w.vars()['Itens'] as string[];
    expect(Object.isFrozen(list)).toBe(true);
    expect(() => list.push('b')).toThrow();
  });
});

describe('L02 — peças puras da lógica', () => {
  it('`ChangeTracker`: sem instantâneo = nada; versão do mundo, visitados, perfil e posição', () => {
    const project = makeProject();
    const s = newGameState(project, { seed: 's' });
    const t = new ChangeTracker();
    expect(t.take(s, { profile: 0 })).toBe(NO_CHANGES);
    writeWorld(s.world, 'x/1', { visible: false }, 'ep1');
    expect(t.take(s, { profile: 0 }).world).toBe(true);
    s.visited.push('ep1.s10');
    expect(t.take(s, { profile: 0 }).visited).toBe(true);
    expect(t.take(s, { profile: 1 }).profile).toBe(true);
    s.slideId = 'ep1.s11';
    expect(t.take(s, { profile: 1 }).position).toBe(true);
    s.world = emptyWorld();
    expect(t.peek(s, { profile: 1 }).world).toBe(true);
    expect(hasChanges(t.take(s, { profile: 1 }))).toBe(true);
    expect(hasChanges(t.take(s, { profile: 1 }))).toBe(false);
  });

  it('dependências: `vars` > variáveis livres; funções do mundo/visitados/perfil/posição; inválida = sempre', () => {
    expect([...watchDeps({ id: 'a', vars: ['A'], when: 'B > 1', actions: [] }).vars]).toEqual(['A']);
    const d = exprDeps('Placar >= 3 and visited("x") and flag("k") and slide() == "y" and table("t", 1, "c") > 0');
    expect([...d.vars]).toEqual(['Placar']);
    expect(d).toMatchObject({ visited: true, profile: true, position: true, world: false, always: false });
    expect(exprDeps('visible("o")')).toMatchObject({ world: true, anyVar: true, position: true });
    expect(exprDeps('Placar >= (').always).toBe(true);
    expect(crosses(exprDeps('A > 1'), { ...NO_CHANGES, vars: new Set(['B']) })).toBe(false);
    expect(crosses(exprDeps('A > 1'), { ...NO_CHANGES, vars: new Set(['A']) })).toBe(true);
  });

  it('`jsonEqual` (o "valuesEqual falso" das variáveis)', () => {
    expect(jsonEqual([1, 'a', [true]], [1, 'a', [true]])).toBe(true);
    expect(jsonEqual([1], [1, 2])).toBe(false);
    expect(jsonEqual({ a: 1 }, { a: 1 })).toBe(true);
    expect(jsonEqual(null, 0)).toBe(false);
  });

  it('`hudVisibleOn`: `hide` esconde; slide com módulo só com `show`', () => {
    const s = (extra: Partial<Slide>) => extra as Pick<Slide, 'hud' | 'module'>;
    expect(hudVisibleOn(s({}))).toBe(true);
    expect(hudVisibleOn(s({ hud: 'hide' }))).toBe(false);
    expect(hudVisibleOn(s({ module: { module: 'm' } }))).toBe(false);
    expect(hudVisibleOn(s({ module: { module: 'm' }, hud: 'show' }))).toBe(true);
    expect(hudVisibleOn(s({ hud: 'show' }))).toBe(true);
  });
});
