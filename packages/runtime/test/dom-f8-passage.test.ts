// @vitest-environment happy-dom
/**
 * F8.14 — estado de PASSAGEM no JOGO (`docs/PLANO_F8.md`, F8.14, critérios (a)–(f); `docs/F8_DESENHO.md` §2; FORMATO
 * §10.5). Projeto SINTÉTICO: um capítulo `demo` com três seções — `hub` (fora do menu), `menu` (um menu de ORDEM LIVRE
 * de 5 opções; cada opção vai a um ramo da mesma seção, que soma 1 na variável de seção `hits` e volta ao menu; cada
 * opção some depois de visitada nesta passagem — `visibleWhen: !here(ramo)`) e `side` (alvo de `call`/`return`).
 */
import type { Action, Project, SaveData, SceneObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const BRANCHES = [1, 2, 3, 4, 5] as const;
const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

function slides(): Slide[] {
  const items = BRANCHES.map((n) =>
    button(`demo.m/${n}`, [{ do: 'goto', slide: `demo.b${n}` }], {
      ui: true,
      y: 10 + n * 60,
      visibleWhen: `!here("demo.b${n}")`,
    }),
  );
  const echo: SceneObject = {
    ...button('demo.m/echo', [], { y: 400 }),
    visibleWhen: 'here("demo.b1")',
  } as SceneObject;
  return [
    simpleSlide('demo.h1', {
      objects: [
        button('demo.h1/call', [{ do: 'call', slide: 'demo.m' }]),
        // F8.14 (correção): o próprio slide na 1ª chegada (sem onEnter — a visão é a da montagem)
        { ...button('demo.h1/first', [], { y: 300 }), visibleWhen: 'times("demo.h1") == 1' } as SceneObject,
      ],
    }),
    simpleSlide('demo.m', {
      choices: { items: BRANCHES.map((n) => `demo.m/${n}`), wrap: true },
      objects: [
        ...items,
        echo,
        { ...button('demo.m/flag', [], { y: 460 }), visibleWhen: 'n > 0' } as SceneObject,
        button('demo.m/call', [{ do: 'call', slide: 'demo.c1' }], { x: 500 }),
        button('demo.m/ret', [{ do: 'return' }], { x: 700 }),
        // F8.14 (correção): here/times do PRÓPRIO menu (que não tem onEnter)
        { ...button('demo.m/first', [], { x: 500, y: 300 }), visibleWhen: 'times("demo.m") == 1' } as SceneObject,
        { ...button('demo.m/second', [], { x: 500, y: 360 }), visibleWhen: 'times("demo.m") == 2' } as SceneObject,
        { ...button('demo.m/here', [], { x: 500, y: 420 }), visibleWhen: 'here("demo.m")' } as SceneObject,
      ],
    }),
    ...BRANCHES.map((n) =>
      simpleSlide(`demo.b${n}`, {
        onEnter: [{ do: 'setVar', name: 'hits', op: 'add', value: '1' }] as Action[],
        objects: [button(`demo.b${n}/back`, [{ do: 'goto', slide: 'demo.m' }])],
      }),
    ),
    simpleSlide('demo.c1', {
      onEnter: [{ do: 'setVar', name: 'n', op: 'set', value: '1' }] as Action[],
      objects: [button('demo.c1/ret', [{ do: 'return' }])],
    }),
  ];
}

function project(list: Slide[]): Project {
  const p = syntheticProject(list);
  const sec = (id: string, ids: string[]) => ({ id, title: id, file: `chapters/demo/${id}.json`, slides: ids });
  p.chapters = [
    {
      id: 'demo',
      title: 'Demo',
      start: 'demo.h1',
      sections: [
        sec('hub', ['demo.h1']),
        sec('menu', ['demo.m', ...BRANCHES.map((n) => `demo.b${n}`)]),
        sec('side', ['demo.c1']),
      ],
    },
  ];
  p.start = 'demo.h1';
  p.variables = [
    { name: 'hits', type: 'number', initial: 0, scope: 'section', chapter: 'demo', section: 'menu' },
    { name: 'n', type: 'number', initial: 0, scope: 'series' },
  ];
  return p;
}

async function game(): Promise<TestGame> {
  const list = slides();
  const g = await makeGame({ project: project(list), slides: list });
  games.push(g);
  await g.game.start();
  await until(g, () => g.game.slide?.id === 'demo.h1');
  return g;
}

const ev = (g: TestGame, src: string) => g.game.evaluate(src);
const here = (g: TestGame, n: number) => ev(g, `here("demo.b${n}")`);

async function goto(g: TestGame, slide: string): Promise<void> {
  await g.game.request({ kind: 'slide', slide, via: 'goto' });
  await until(g, () => g.game.slide?.id === slide);
}

async function click(g: TestGame, object: string, then: string): Promise<void> {
  g.game.input({ type: 'click', object, t: 0 });
  await until(g, () => g.game.slide?.id === then);
}

/** Escolhe a opção `n` do menu e volta a ele. */
async function choose(g: TestGame, n: number): Promise<void> {
  await click(g, `demo.m/${n}`, `demo.b${n}`);
  await click(g, `demo.b${n}/back`, 'demo.m');
}

/** O objeto está visível na tela agora (a amostra aplicada: `visibleWhen` reavaliado)? */
function shown(g: TestGame, id: string): boolean {
  const el = g.game.view?.get(id)?.el;
  if (!el) return false;
  return el.style.visibility !== 'hidden' && el.style.display !== 'none';
}

/** Um ramo visitado nesta passagem; devolve o jogo NO MENU com `here(b1)` verdadeiro. */
async function menuWithB1(g: TestGame): Promise<void> {
  await goto(g, 'demo.m');
  await choose(g, 1);
  expect(here(g, 1)).toBe(true);
}

describe('F8.14 (a): here() reflete só a passagem atual — 6/6 casos de rejogar o menu na mesma partida', () => {
  it('o menu de ordem livre: cada opção some depois de escolhida, a passagem conta entradas e escolhas', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    expect(BRANCHES.map((n) => shown(g, `demo.m/${n}`))).toEqual([true, true, true, true, true]);
    await choose(g, 3);
    await choose(g, 1);
    expect(BRANCHES.map((n) => shown(g, `demo.m/${n}`))).toEqual([false, true, false, true, true]);
    expect(ev(g, 'times("demo.m")')).toBe(3);
    expect(ev(g, 'times("demo.b3")')).toBe(1);
    expect(ev(g, 'chosen("demo.m")')).toBe('demo.m/1');
    expect(ev(g, 'here("demo.h1")')).toBe(false); // outra seção
    expect(ev(g, 'visited("demo.h1")')).toBe(true); // o visited() de sempre não muda
    expect(g.game.state.passage?.section).toBe('demo/menu');
  });

  const cases: [string, (g: TestGame) => Promise<void>][] = [
    [
      'Capítulos › Começar (startChapter start)',
      async (g) => {
        await g.game.request({ kind: 'startChapter', chapter: 'demo', mode: 'start' });
        await until(g, () => g.game.slide?.id === 'demo.h1');
        await goto(g, 'demo.m');
      },
    ],
    [
      'voltar no histórico ("voltar fala") ao menu de antes da escolha',
      async (g) => {
        // o instantâneo do menu ANTES da escolha (o que o "voltar fala" restaura)
        await goto(g, 'demo.h1');
        await goto(g, 'demo.m');
        const snap = g.game.snapshot() as SaveData;
        await choose(g, 1);
        expect(here(g, 1)).toBe(true);
        await g.game.rollback(snap);
        await until(g, () => g.game.slide?.id === 'demo.m' && here(g, 1) === false);
      },
    ],
    [
      'salto de outra cena (goto de outra seção)',
      async (g) => {
        await goto(g, 'demo.h1');
        await goto(g, 'demo.m');
      },
    ],
    [
      'call de outra seção (o chamado começa passagem)',
      async (g) => {
        await goto(g, 'demo.h1');
        await click(g, 'demo.h1/call', 'demo.m');
      },
    ],
    [
      'carregar um save gravado antes da escolha',
      async (g) => {
        await goto(g, 'demo.h1');
        await goto(g, 'demo.m');
        const save = await g.game.save('1');
        await choose(g, 1);
        await g.game.start({ save });
        await until(g, () => g.game.slide?.id === 'demo.m' && here(g, 1) === false);
      },
    ],
    [
      'Novo jogo',
      async (g) => {
        await g.game.request({ kind: 'newGame' });
        await until(g, () => g.game.slide?.id === 'demo.h1');
        await goto(g, 'demo.m');
      },
    ],
  ];
  for (const [name, replay] of cases)
    it(`${name}: here(ramo) falso de novo, a opção volta e os outros não`, async () => {
      const g = await game();
      await menuWithB1(g);
      await replay(g);
      expect(g.game.slide?.id).toBe('demo.m');
      expect(BRANCHES.map((n) => here(g, n))).toEqual([false, false, false, false, false]);
      expect(shown(g, 'demo.m/1')).toBe(true);
      expect(shown(g, 'demo.m/echo')).toBe(false);
      // e a passagem nova funciona como a primeira
      await choose(g, 2);
      expect(BRANCHES.map((n) => here(g, n))).toEqual([false, true, false, false, false]);
    });
});

describe('F8.14 (b)–(d): variável de seção, chosen depois de voltar, call/return', () => {
  it('(b) a contagem numa variável de seção zera na 2ª passagem e vale initial lida fora da seção', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 1);
    await choose(g, 2);
    await choose(g, 3);
    expect(g.game.state.vars['hits']).toBe(3);
    await goto(g, 'demo.h1');
    expect(g.game.state.vars['hits']).toBe(0); // fora da seção: initial
    await goto(g, 'demo.m');
    expect(g.game.state.vars['hits']).toBe(0);
    await choose(g, 4);
    expect(g.game.state.vars['hits']).toBe(1);
  });

  it('(c) chosen dá a última opção depois de voltar no histórico e escolher outra', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    const snap = g.game.snapshot() as SaveData;
    await click(g, 'demo.m/1', 'demo.b1');
    expect(ev(g, 'chosen("demo.m")')).toBe('demo.m/1');
    await g.game.rollback(snap);
    await until(g, () => g.game.slide?.id === 'demo.m');
    expect(ev(g, 'chosen("demo.m")')).toBeNull();
    await click(g, 'demo.m/4', 'demo.b4');
    expect(ev(g, 'chosen("demo.m")')).toBe('demo.m/4');
    expect(here(g, 1)).toBe(false);
    expect(here(g, 4)).toBe(true);
  });

  it('(d) call para outra seção e return mantêm a passagem do chamador (e as variáveis dela)', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 1);
    await choose(g, 2);
    const before = structuredClone(g.game.state.passage);
    await click(g, 'demo.m/call', 'demo.c1');
    expect(g.game.state.passage?.section).toBe('demo/side');
    expect(here(g, 1)).toBe(false);
    expect(g.game.state.vars['hits']).toBe(2); // o chamador está suspenso, não saiu
    expect(g.game.state.callStack.at(-1)?.passage).toEqual(before);
    await click(g, 'demo.c1/ret', 'demo.m');
    expect(g.game.state.passage?.section).toBe('demo/menu');
    expect(here(g, 1)).toBe(true);
    expect(here(g, 2)).toBe(true);
    expect(ev(g, 'chosen("demo.m")')).toBe('demo.m/2');
    expect(ev(g, 'times("demo.m")')).toBe((before?.visits['demo.m'] ?? 0) + 1); // a volta é uma entrada
    expect(g.game.state.vars['hits']).toBe(2);
    expect(shown(g, 'demo.m/1')).toBe(false);
  });
});

describe('F8.14 (e): save e load', () => {
  it('save no meio da passagem → carregar → here/times/chosen iguais (manual e automático)', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 1);
    await choose(g, 5);
    const read = () => [here(g, 1), here(g, 5), here(g, 3), ev(g, 'times("demo.m")'), ev(g, 'chosen("demo.m")')];
    const want = read();
    expect(want).toEqual([true, true, false, 3, 'demo.m/5']);
    const manual = await g.game.save('1');
    expect(manual.passage?.section).toBe('demo/menu');
    await goto(g, 'demo.h1');
    await g.game.start({ save: manual });
    await until(g, () => g.game.slide?.id === 'demo.m');
    expect(read()).toEqual(want);
    expect(g.game.state.vars['hits']).toBe(2);
    // o "voltar fala"/autosave grava o instantâneo de ENTRADA: a mesma passagem
    const entry = g.game.snapshot() as SaveData;
    expect(entry.passage).toEqual(manual.passage);
  });

  it('save antigo sem passage → passagem nova, sem erro', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 1);
    const save = await g.game.save('1');
    const old = structuredClone(save);
    delete old.passage;
    await g.game.start({ save: old });
    await until(g, () => g.game.slide?.id === 'demo.m');
    expect(g.game.state.passage).toEqual({ section: 'demo/menu', visits: { 'demo.m': 1 }, chosen: {} });
    expect(here(g, 1)).toBe(false);
    expect(g.game.errors()).toEqual([]);
  });
});

describe('F8.14 (f): visibleWhen reavaliado a cada exibição (4 casos)', () => {
  it('chegada por salto', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    expect(shown(g, 'demo.m/echo')).toBe(false);
    await click(g, 'demo.m/1', 'demo.b1');
    await goto(g, 'demo.m'); // salto (goto), não "próximo"
    expect(shown(g, 'demo.m/echo')).toBe(true);
    expect(shown(g, 'demo.m/1')).toBe(false);
  });

  it('chegada por return', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 1);
    expect(shown(g, 'demo.m/flag')).toBe(false);
    await click(g, 'demo.m/call', 'demo.c1'); // o chamado muda n (n > 0)
    await click(g, 'demo.c1/ret', 'demo.m');
    expect(shown(g, 'demo.m/flag')).toBe(true);
    expect(shown(g, 'demo.m/echo')).toBe(true); // a passagem devolvida
    expect(shown(g, 'demo.m/1')).toBe(false);
  });

  it('depois de carregar', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 1);
    const save = await g.game.save('1');
    await goto(g, 'demo.h1');
    await goto(g, 'demo.m');
    expect(shown(g, 'demo.m/echo')).toBe(false);
    await g.game.start({ save });
    await until(g, () => g.game.slide?.id === 'demo.m');
    expect(shown(g, 'demo.m/echo')).toBe(true);
    expect(shown(g, 'demo.m/1')).toBe(false);
  });

  it('ao sair da pausa (a pausa não começa passagem; o que mudou nela aparece)', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await choose(g, 2);
    expect(shown(g, 'demo.m/flag')).toBe(false);
    const passage = structuredClone(g.game.state.passage);
    g.game.pause();
    // uma mudança feita na pausa (a ferramenta de depuração, F2) aparece ao sair; a pausa não começa passagem
    g.game.setVar('n', 1);
    g.game.resume();
    await g.sched.advance(32);
    await until(g, () => shown(g, 'demo.m/flag'));
    expect(shown(g, 'demo.m/2')).toBe(false);
    expect(g.game.state.passage).toEqual(passage);
  });
});

describe('F8.14 (f): here/times do PRÓPRIO slide (sem onEnter) valem o da chegada', () => {
  it('1ª chegada por salto de outra seção: times(menu) == 1 e here(menu) já na montagem; a 2ª entrada troca', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    expect(ev(g, 'times("demo.m")')).toBe(1);
    expect(shown(g, 'demo.m/first')).toBe(true);
    expect(shown(g, 'demo.m/here')).toBe(true);
    expect(shown(g, 'demo.m/second')).toBe(false);
    await choose(g, 1); // volta ao menu DENTRO da seção: 2ª entrada
    expect(ev(g, 'times("demo.m")')).toBe(2);
    expect(shown(g, 'demo.m/first')).toBe(false);
    expect(shown(g, 'demo.m/second')).toBe(true);
    // sai da seção e volta: passagem nova, 1ª chegada de novo
    await goto(g, 'demo.h1');
    await goto(g, 'demo.m');
    expect(shown(g, 'demo.m/first')).toBe(true);
    expect(shown(g, 'demo.m/second')).toBe(false);
  });

  it('Novo jogo e startChapter: o slide inicial mostra a 1ª chegada', async () => {
    const g = await game();
    expect(shown(g, 'demo.h1/first')).toBe(true);
    await goto(g, 'demo.h1'); // reentrada na mesma seção: 2ª
    expect(shown(g, 'demo.h1/first')).toBe(false);
    await g.game.request({ kind: 'newGame' });
    await until(g, () => g.game.slide?.id === 'demo.h1' && g.game.state.passage?.visits['demo.h1'] === 1);
    expect(shown(g, 'demo.h1/first')).toBe(true);
    await goto(g, 'demo.h1');
    expect(shown(g, 'demo.h1/first')).toBe(false);
    await g.game.request({ kind: 'startChapter', chapter: 'demo', mode: 'start' });
    await until(g, () => g.game.state.passage?.visits['demo.h1'] === 1);
    expect(shown(g, 'demo.h1/first')).toBe(true);
  });

  it('return de outra seção: a passagem devolvida com a volta contada; carregar não soma', async () => {
    const g = await game();
    await goto(g, 'demo.m');
    await click(g, 'demo.m/call', 'demo.c1');
    await click(g, 'demo.c1/ret', 'demo.m');
    expect(ev(g, 'times("demo.m")')).toBe(2);
    expect(shown(g, 'demo.m/second')).toBe(true);
    expect(shown(g, 'demo.m/first')).toBe(false);
    const save = await g.game.save('1');
    await goto(g, 'demo.h1');
    await g.game.start({ save });
    await until(g, () => g.game.slide?.id === 'demo.m');
    expect(ev(g, 'times("demo.m")')).toBe(2);
    expect(shown(g, 'demo.m/second')).toBe(true);
  });
});
