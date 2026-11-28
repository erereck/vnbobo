// @vitest-environment happy-dom
/**
 * F8.04 no JOGO (`dom/game-runtime.ts`; F8_DESENHO §5.1 e §1): o título desenhado (um slide `launcher` com escolhas)
 * e a saída. Projeto SINTÉTICO.
 *
 * 1. Continuar (`load latest`, `enabledWhen: "hasSave()"`): sem save fica desabilitado (`aria-disabled`) e as
 *    escolhas do teclado (↑/↓, as mesmas que o Tab do título desenhado manda) NUNCA o selecionam; gravar o 1º save e
 *    voltar ao título o habilita; Enter nele carrega o save mais novo.
 * 2. `menu: 'backlog'` sai como evento e `resume` volta ao MESMO slide.
 * 3. O gancho `quitlessSlide` MONTADO LOCALMENTE (a fonte de slides do teste aplica no resolvido o que o
 *    `transformResolvedSlide` do jogo fará quando o plantão ligar): sem `capabilities.quit` o "Sair" não monta e as
 *    escolhas o pulam; com a capacidade, monta.
 * 4. Fim do capítulo no jogo: sem `returnTo`, num jogo SEM `import`, o `endShow` de um capítulo que não é o do
 *    começo vai à tela de título (`halt 'title'`); com `lastChapterEnd: 'start'`, ao 1º slide do jogo (a regra F0).
 */
import type { Project, ResolvedSlide, Slide, SlideId } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { quitlessSlide, type HostCapabilities } from '../src/core/menu.ts';
import type { SlideSource } from '../src/dom/source.ts';
import { button, makeGame, memorySource, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

const T = 'menu.s1';
const CONT = 'menu.s1/1';
const NEW = 'menu.s1/2';
const HIST = 'menu.s1/3';
const QUIT = 'menu.s1/4';

/** Título desenhado: Continuar, Novo jogo, Histórico, Sair — nas escolhas do teclado. */
function titleSlide(): Slide {
  return simpleSlide(T, {
    objects: [
      button(CONT, [{ do: 'load', slot: 'latest' }], { enabledWhen: 'hasSave()', ui: true }),
      button(NEW, [{ do: 'goto', slide: 'cap1.s1' }], { y: 80, ui: true }),
      button(HIST, [{ do: 'menu', menu: 'backlog' }], { y: 150, ui: true }),
      button(QUIT, [{ do: 'menu', menu: 'quit' }], { y: 220, ui: true }),
    ],
    choices: { items: [CONT, NEW, HIST, QUIT] },
  });
}

/** Projeto: `menu` (launcher, com o título) + `cap1` (história, termina em endShow) + `cap2`. */
function project(slides: Slide[], over: (p: Project) => void = () => undefined): Project {
  const p = syntheticProject(slides);
  p.start = T;
  p.titleSlide = T;
  p.chapters = [
    {
      id: 'menu',
      title: 'Menu',
      start: T,
      kind: 'launcher',
      sections: [{ id: 'm', title: 'M', file: 'chapters/menu/m.json', slides: [T] }],
    },
    {
      id: 'cap1',
      title: 'Capítulo 1',
      start: 'cap1.s1',
      sections: [{ id: 'a', title: 'A', file: 'chapters/cap1/a.json', slides: ['cap1.s1', 'cap1.s2'] }],
    },
  ];
  over(p);
  return p;
}

function storySlides(): Slide[] {
  return [
    simpleSlide('cap1.s1', { objects: [button('cap1.s1/1', [{ do: 'goto', slide: 'cap1.s2' }])] }),
    simpleSlide('cap1.s2', { objects: [button('cap1.s2/1', [{ do: 'endShow' }])] }),
  ];
}

/** Fonte com o gancho `quitlessSlide` montado aqui (o que o jogo fará no `transformResolvedSlide`). */
function hookedSource(slides: readonly Slide[], caps: HostCapabilities): SlideSource {
  const base = memorySource(slides);
  const plain = (s: Slide): ResolvedSlide => ({
    slide: s,
    chain: [s.id],
    layout: null,
    behavior: null,
    line: null,
    lines: [],
    inherited: new Map(),
    layoutObjects: new Set(),
    issues: [],
  });
  return { ...base, resolved: async (id: SlideId) => quitlessSlide(plain(await base.get(id)), caps) };
}

async function game(
  opts: { over?: (p: Project) => void; caps?: HostCapabilities; hook?: boolean } = {},
): Promise<TestGame> {
  const slides = [titleSlide(), ...storySlides()];
  const p = project(slides, opts.over);
  const extra = opts.hook ? { slides: hookedSource(slides, opts.caps ?? {}) } : {};
  const g = await makeGame({
    project: p,
    slides,
    extra: { ...extra, ...(opts.caps ? { host: { capabilities: opts.caps } } : {}) },
  });
  games.push(g);
  return g;
}

const selected = (g: TestGame): string | null => {
  for (const id of [CONT, NEW, HIST, QUIT]) if (g.game.view?.get(id)?.el.dataset['nvSelected'] === '1') return id;
  return null;
};

async function press(g: TestGame, action: 'up' | 'down' | 'confirm'): Promise<void> {
  const t = g.sched.now();
  g.game.input({ type: 'action', action, down: true, t });
  await g.sched.advance(16);
  g.game.input({ type: 'action', action, down: false, t });
  await g.sched.advance(16);
}

describe('F8.04 — título desenhado no jogo', () => {
  it('sem save: Continuar desabilitado e fora das escolhas do teclado; com save: habilitado e Enter carrega', async () => {
    // com a capacidade `quit` (o "Sair" monta: sem ela o jogo o tira — pedido 1 da F8.04, ligado pelo plantão)
    const g = await game({ caps: { quit: () => undefined } });
    await g.game.start({ slide: T });
    await until(g, () => g.game.slide?.id === T);
    const cont = g.game.view?.get(CONT)?.el;
    expect(cont?.getAttribute('aria-disabled')).toBe('true');
    // o inicial pula o Continuar; ↓ dá a volta inteira (2×) sem nunca selecioná-lo; ↑ também
    expect(selected(g)).toBe(NEW);
    const seen = new Set<string | null>();
    for (let i = 0; i < 8; i++) {
      await press(g, 'down');
      seen.add(selected(g));
    }
    for (let i = 0; i < 4; i++) {
      await press(g, 'up');
      seen.add(selected(g));
    }
    expect([...seen].sort()).toEqual([NEW, HIST, QUIT].sort());
    // Enter no item selecionado age (Novo jogo → cap1)
    while (selected(g) !== NEW) await press(g, 'down');
    await press(g, 'confirm');
    await until(g, () => g.game.slide?.id === 'cap1.s1');
    // gravar o 1º save e voltar ao título (sem recarregar): o Continuar habilita e entra nas escolhas
    await g.game.save('1');
    await g.game.halt('title');
    await g.game.start({ slide: T });
    await until(g, () => g.game.slide?.id === T);
    expect(g.game.view?.get(CONT)?.el.getAttribute('aria-disabled')).toBeNull();
    expect(selected(g)).toBe(CONT);
    await press(g, 'confirm');
    await until(g, () => g.game.slide?.id === 'cap1.s1');
    // apagar o último save e voltar ao título: desabilita de novo
    await g.storage.remove('1');
    for (const s of await g.storage.list()) await g.storage.remove(s.slot);
    await g.game.halt('title');
    await g.game.start({ slide: T });
    await until(g, () => g.game.slide?.id === T);
    expect(g.game.evaluate('hasSave()')).toBe(false);
    expect(g.game.view?.get(CONT)?.el.getAttribute('aria-disabled')).toBe('true');
    expect(selected(g)).toBe(NEW);
  });

  it('menu backlog: evento + resume = o MESMO slide (o título continua)', async () => {
    const g = await game();
    await g.game.start({ slide: T });
    await until(g, () => g.game.slide?.id === T);
    g.game.input({ type: 'click', object: HIST, t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'menu' && e.menu === 'backlog'));
    expect(g.game.paused).toBe(true);
    g.game.resume();
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe(T);
    expect(g.game.paused).toBe(false);
  });

  it('gancho quitlessSlide montado: sem capabilities.quit o "Sair" não monta e as escolhas o pulam', async () => {
    const g = await game({ hook: true });
    await g.game.start({ slide: T });
    await until(g, () => g.game.slide?.id === T);
    expect(g.game.view?.get(QUIT)).toBeUndefined();
    expect(g.game.slide?.choices?.items).toEqual([CONT, NEW, HIST]);
    const seen = new Set<string | null>();
    for (let i = 0; i < 6; i++) {
      await press(g, 'down');
      seen.add(selected(g));
    }
    expect([...seen].sort()).toEqual([NEW, HIST].sort());
  });

  it('gancho quitlessSlide montado: com capabilities.quit (hospedeiro FALSO) o "Sair" monta e pede o menu quit', async () => {
    const calls: string[] = [];
    const g = await game({ hook: true, caps: { quit: () => void calls.push('quit') } });
    await g.game.start({ slide: T });
    await until(g, () => g.game.slide?.id === T);
    expect(g.game.view?.get(QUIT)).toBeDefined();
    g.game.input({ type: 'click', object: QUIT, t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'menu' && e.menu === 'quit'));
    // quem chama capabilities.quit é o player (`player/src/title/menus.ts`); o jogo só congela e avisa
    expect(calls).toEqual([]);
  });
});

describe('F8.04 — fim do capítulo no jogo (lastChapterEnd)', () => {
  it('jogo sem import, sem returnTo: o endShow do capítulo de história vai à tela de título', async () => {
    const g = await game();
    await g.game.start({ slide: 'cap1.s2' });
    await until(g, () => g.game.slide?.id === 'cap1.s2');
    g.game.input({ type: 'click', object: 'cap1.s2/1', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'halt'));
    expect(g.events.find((e) => e.type === 'halt')).toMatchObject({ type: 'halt', reason: 'title' });
  });

  it("lastChapterEnd: 'start' (a regra da F0): o endShow vai ao 1º slide do jogo", async () => {
    const g = await game({ over: (p) => (p.player = { ...p.player, lastChapterEnd: 'start' }) });
    await g.game.start({ slide: 'cap1.s2' });
    await until(g, () => g.game.slide?.id === 'cap1.s2');
    g.game.input({ type: 'click', object: 'cap1.s2/1', t: 0 });
    await until(g, () => g.game.slide?.id === T);
    expect(g.events.some((e) => e.type === 'halt')).toBe(false);
  });
});
