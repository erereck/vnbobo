// @vitest-environment happy-dom
/**
 * F5 (P02) — "voltar fala": a trilha pura (`RollbackTrail`: barreira de minigame/desafio, capítulo novo, máximo,
 * passagens) e no jogo — voltar 10 falas e avançar de novo dá o MESMO mundo (variáveis e mundo mudados no `onEnter` e
 * por escolhas: `toEqual`), o histórico é cortado no mesmo ponto, o voltar atravessa escolha e não atravessa o
 * desafio, e passa POR CIMA do que avança sozinho (o passo de movimento da fixture `vn`; o slide de fala com tempo que
 * saiu sozinho) em vez de ficar preso nele.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { SaveData } from '@vnbobo/format';
import type { Game } from '@vnbobo/runtime';
import { RollbackTrail, trailKind } from '../src/vnreader.ts';
import type { PlayerApp } from '../src/app.ts';
import { boot, click, destroyApps, until } from './support/boot.ts';
import { synthChapter, vnFiles, warpScheduler } from './support/vn.ts';

afterEach(() => destroyApps());

const snap = (slideId: string): SaveData => ({ slideId }) as unknown as SaveData;

describe('trilha pura do voltar fala', () => {
  it('volta ao anterior; desfaz; barreira e capítulo novo recomeçam; máximo', () => {
    const t = new RollbackTrail(4);
    for (let i = 1; i <= 3; i++) t.enter({ seq: i, slide: `s${i}`, chapter: 'a', snapshot: snap(`s${i}`) });
    expect(t.target()?.slide).toBe('s2');
    const taken = t.takeBack();
    expect(taken?.target.slide).toBe('s2');
    expect(t.entries().map((e) => e.slide)).toEqual(['s1']);
    t.undo(taken as NonNullable<typeof taken>);
    expect(t.entries().map((e) => e.slide)).toEqual(['s1', 's2', 's3']);
    // minigame: barreira (não entra e apaga o de antes)
    t.enter({ seq: 4, slide: 'jogo', chapter: 'a', snapshot: snap('jogo') }, { barrier: true });
    expect(t.size).toBe(0);
    t.enter({ seq: 5, slide: 's5', chapter: 'a', snapshot: snap('s5') });
    expect(t.target()).toBeNull();
    // capítulo novo
    t.enter({ seq: 6, slide: 's6', chapter: 'a', snapshot: snap('s6') });
    t.enter({ seq: 7, slide: 'b1', chapter: 'b', snapshot: snap('b1') });
    expect(t.entries().map((e) => e.slide)).toEqual(['b1']);
    for (let i = 2; i <= 9; i++) t.enter({ seq: 7 + i, slide: `b${i}`, chapter: 'b', snapshot: snap(`b${i}`) });
    expect(t.size).toBe(4);
  });

  it('passa por cima das PASSAGENS (o que avança sozinho): o alvo é a última parada; tudo depois dela sai', () => {
    const t = new RollbackTrail(10);
    t.enter({ seq: 1, slide: 's1', chapter: 'a', snapshot: snap('s1') });
    t.enter({ seq: 2, slide: 'passo', chapter: 'a', snapshot: snap('passo'), passing: true });
    t.enter({ seq: 3, slide: 's3', chapter: 'a', snapshot: snap('s3') });
    expect(t.target()?.slide).toBe('s1');
    const taken = t.takeBack();
    expect(taken?.target.slide).toBe('s1');
    expect(taken?.removed.map((e) => e.slide)).toEqual(['s1', 'passo', 's3']);
    expect(t.size).toBe(0);
    t.undo(taken as NonNullable<typeof taken>);
    expect(t.entries().map((e) => e.slide)).toEqual(['s1', 'passo', 's3']);
    // saiu sozinho antes de qualquer gesto: vira passagem depois
    t.enter({ seq: 4, slide: 'comTempo', chapter: 'a', snapshot: snap('comTempo') });
    t.enter({ seq: 5, slide: 's5', chapter: 'a', snapshot: snap('s5') });
    expect(t.target()?.slide).toBe('comTempo');
    t.markPassing(4);
    expect(t.target()?.slide).toBe('s3');
    expect(t.last()?.slide).toBe('s5');
    // só passagens antes do atual: não há para onde voltar
    const u = new RollbackTrail(10);
    u.enter({ seq: 1, slide: 'p1', chapter: 'a', snapshot: snap('p1'), passing: true });
    u.enter({ seq: 2, slide: 'x', chapter: 'a', snapshot: snap('x') });
    expect(u.target()).toBeNull();
    expect(u.takeBack()).toBeNull();
    expect(u.size).toBe(2);
  });

  it('trailKind: parada, passagem (avança sozinho sem aceitar gesto) e com tempo (aceita gesto)', () => {
    const adv = (a: object) => ({ advance: { onClick: false, ...a } }) as Parameters<typeof trailKind>[0];
    expect(trailKind(adv({ tapAnywhere: true }))).toBe('stop');
    expect(trailKind(adv({}))).toBe('stop');
    expect(trailKind(adv({ afterMs: 0 }))).toBe('pass');
    expect(trailKind(adv({ afterMs: 3000 }))).toBe('pass');
    expect(trailKind(adv({ afterMs: 0, tapAnywhere: true }))).toBe('timed');
    expect(trailKind(adv({ afterMs: 0 }), true)).toBe('timed');
    expect(trailKind({ ...adv({ afterMs: 0 }), choices: { items: ['a'] } })).toBe('stop');
  });
});

/** Estado de jogo que importa (variáveis + mundo), em cópia. */
const worldOf = (g: Game): unknown => JSON.parse(JSON.stringify({ vars: g.state.vars, world: g.state.world }));

async function advanceTo(app: PlayerApp, id: string): Promise<void> {
  const g = app.hooks.game?.() as Game;
  for (let guard = 0; guard < 400 && app.hooks.slide() !== id; guard++) {
    g.advance();
    await new Promise((r) => setTimeout(r, 6));
  }
  expect(app.hooks.slide()).toBe(id);
  // o `onEnter` do slide (variáveis/mundo) já rodou
  await new Promise((r) => setTimeout(r, 30));
}

/** Sai do slide atual pelo pipeline do toque (`Game.advance`: completa e avança), sem gesto na página. */
async function leave(app: PlayerApp): Promise<void> {
  const g = app.hooks.game?.() as Game;
  const from = app.hooks.slide();
  for (let k = 0; k < 100 && app.hooks.slide() === from; k++) {
    g.advance();
    await new Promise((r) => setTimeout(r, 15));
  }
  expect(app.hooks.slide()).not.toBe(from);
}

async function back(app: PlayerApp, root: HTMLElement): Promise<void> {
  const from = app.hooks.slide();
  await until(() => app.hooks.vn?.()?.canBack === true && app.hooks.vn?.()?.quick?.visible === true, 5000);
  click(root, 'quick-menu');
  click(root, 'quick-back');
  await until(() => app.hooks.slide() !== from && app.hooks.vn?.()?.rollingBack === false, 5000);
  await new Promise((r) => setTimeout(r, 30));
}

describe('voltar fala no jogo', () => {
  it('voltar 10 falas e avançar 10 de novo = o MESMO mundo (toEqual); o histórico corta no mesmo ponto', async () => {
    const s = synthChapter({ lines: 30, choiceAfter: [12], text: (i) => `Fala ${i}.` });
    const { app, root } = await boot('?slide=c.s1', {
      files: s.files,
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    const g = app.hooks.game?.() as Game;
    await until(() => app.hooks.slide() === 'c.s1');
    const states = new Map<string, unknown>();
    const path: string[] = [];
    for (const id of s.order) {
      if (s.order.indexOf(id) > s.order.indexOf(s.lineIds[21] as string)) break;
      if (app.hooks.slide() !== id) {
        if (s.choices.includes(app.hooks.slide() ?? '')) {
          // escolhe a opção B (+10 pontos): o voltar atravessa a escolha e o mundo volta com ela
          g.input({ type: 'click', object: `${app.hooks.slide()}/3`, t: performance.now() });
        }
        await advanceTo(app, id);
      }
      states.set(id, worldOf(g));
      path.push(id);
    }
    const at = app.hooks.slide() as string;
    expect(at).toBe(s.lineIds[21]);
    const final = worldOf(g);
    const backlogBefore = app.hooks.vn?.()?.backlog.entries.map((e) => e.text) ?? [];
    // 10 voltas (passa pela escolha: ela é um slide da trilha também)
    for (let k = 0; k < 10; k++) await back(app, root);
    const target = path[path.length - 11] as string;
    expect(app.hooks.slide()).toBe(target);
    expect(worldOf(g)).toEqual(states.get(target));
    const backlogBack = app.hooks.vn?.()?.backlog.entries.map((e) => e.text) ?? [];
    expect(backlogBack).toEqual(backlogBefore.slice(0, backlogBack.length));
    expect(backlogBack[backlogBack.length - 1]).toBe(
      backlogBefore.find((t) => t === backlogBack[backlogBack.length - 1]),
    );
    // avança de novo pelo mesmo caminho
    for (const id of path.slice(path.length - 10)) {
      if (s.choices.includes(app.hooks.slide() ?? ''))
        g.input({ type: 'click', object: `${app.hooks.slide()}/3`, t: performance.now() });
      await advanceTo(app, id);
    }
    expect(app.hooks.slide()).toBe(at);
    expect(worldOf(g)).toEqual(final);
    expect(app.hooks.vn?.()?.backlog.entries.map((e) => e.text)).toEqual(backlogBefore);
  }, 60_000);

  it('não atravessa o desafio: depois dele o Voltar só vai até a 1ª fala depois dele', async () => {
    const s = synthChapter({ lines: 10, challengeAfter: [4], text: (i) => `Fala ${i}.` });
    const { app, root } = await boot('?slide=c.s1', {
      files: s.files,
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    await until(() => app.hooks.slide() === 'c.s1');
    await advanceTo(app, s.lineIds[3] as string);
    expect(app.hooks.vn?.()?.canBack).toBe(true);
    const g = app.hooks.game?.() as Game;
    g.advance();
    g.advance();
    await until(() => app.hooks.slide() === s.challenges[0]);
    expect(app.hooks.vn?.()?.canBack).toBe(false);
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    click(root, 'win');
    await until(() => app.hooks.slide() === s.lineIds[4]);
    expect(app.hooks.vn?.()?.canBack).toBe(false);
    await advanceTo(app, s.lineIds[6] as string);
    await back(app, root);
    expect(app.hooks.slide()).toBe(s.lineIds[5]);
    await back(app, root);
    expect(app.hooks.slide()).toBe(s.lineIds[4]);
    expect(app.hooks.vn?.()?.canBack).toBe(false);
  }, 30_000);

  it('fixture `vn`: de cena.s5 (depois do passo de movimento cena.s4, que avança sozinho) o Voltar leva a cena.s3', async () => {
    const { app, root } = await boot('?slide=cena.s1', {
      files: vnFiles(),
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    await until(() => app.hooks.slide() === 'cena.s1');
    await advanceTo(app, 'cena.s3');
    await advanceTo(app, 'cena.s5');
    expect(app.hooks.vn?.()?.backTo).toBe('cena.s3');
    await back(app, root);
    expect(app.hooks.slide()).toBe('cena.s3');
    // e de novo: não fica preso (antes, o alvo era o cena.s4, que voltava para o cena.s5 na hora)
    await new Promise((r) => setTimeout(r, 300));
    expect(app.hooks.slide()).toBe('cena.s3');
    await back(app, root);
    expect(app.hooks.slide()).toBe('cena.s2');
    await back(app, root);
    expect(app.hooks.slide()).toBe('cena.s1');
    expect(app.hooks.vn?.()?.canBack).toBe(false);
  }, 30_000);

  it('slide com tempo: saiu sozinho sem gesto = passagem; com um gesto nele = parada (capítulo sintético)', async () => {
    const s = synthChapter({ lines: 8, stepAfter: [3], timedAfter: [5], timedMs: 2000, text: (i) => `Fala ${i}.` });
    const step = s.steps[0] as string;
    const timed = s.timed[0] as string;
    const { app, root } = await boot('?slide=c.s1', {
      files: s.files,
      deps: { scheduler: warpScheduler(10), modules: [] },
    });
    await until(() => app.hooks.slide() === 'c.s1');
    // o passo de movimento (afterMs 0, sem toque) entre a 3ª e a 4ª fala: o Voltar da 4ª leva à 3ª
    await advanceTo(app, s.lineIds[3] as string);
    expect(s.order.indexOf(step)).toBe(s.order.indexOf(s.lineIds[3] as string) - 1);
    await back(app, root);
    expect(app.hooks.slide()).toBe(s.lineIds[2]);
    // a fala com tempo SEM gesto: avança sozinha (2 s do jogo) — o Voltar da seguinte passa por cima dela
    await advanceTo(app, s.lineIds[4] as string);
    await leave(app);
    await until(() => app.hooks.slide() === timed);
    await until(() => app.hooks.slide() === s.lineIds[5], 5000);
    expect(app.hooks.vn?.()?.backTo).toBe(s.lineIds[4]);
    // com um gesto (tecla) enquanto ela está na tela: o jogador parou nela
    await back(app, root);
    expect(app.hooks.slide()).toBe(s.lineIds[4]);
    await leave(app);
    await until(() => app.hooks.slide() === timed);
    await new Promise((r) => setTimeout(r, 20));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
    await until(() => app.hooks.slide() === s.lineIds[5], 5000);
    expect(app.hooks.vn?.()?.backTo).toBe(timed);
    await back(app, root);
    expect(app.hooks.slide()).toBe(timed);
  }, 40_000);
});
