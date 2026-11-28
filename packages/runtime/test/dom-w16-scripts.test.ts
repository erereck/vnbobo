// @vitest-environment happy-dom
/**
 * W16 (tarefa C, item 2) — a FALHA de carga de um script do projeto vale só para a entrada de slide em que aconteceu
 * (`GameOptions.scripts`, `dom/game-runtime.ts` `loadScript`/`forgetScriptFailures`). Caso: dois slides SEGUIDOS com
 * o mesmo minigame de script que não carregou (sem internet). Decisão (DECISOES #5/#19 — o cartão é a QUEDA do
 * minigame daquele slide; cada slide de minigame é um desafio com os destinos dele): o cartão já respondido NÃO vale
 * para o 2º; o 2º tenta carregar de novo — sem internet, o cartão DELE; com a internet de volta, o minigame. Antes, o
 * runtime resolvia o módulo do 2º slide com a falha do 1º guardada (o player só a esquecia no evento `slide`, que vem
 * depois) e o 2º mostrava o cartão sem tentar. Projetos SINTÉTICOS.
 */
import type { ModuleDecl, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModuleContext } from '../src/core/index.ts';
import type { ScriptLoader } from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

const MODULES: ModuleDecl[] = [
  { id: 'heli', entry: 'scripts/heli.ts', title: 'Heli' },
  { id: 'macro', entry: 'scripts/macro.ts' },
];

/** A → B (o MESMO minigame `heli`, destinos próprios) → C. */
function twoMinigames(): Slide[] {
  return [
    simpleSlide('demo.s1', {
      module: { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s2' }], onLose: [] },
    }),
    simpleSlide('demo.s2', {
      module: { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s3' }], onLose: [] },
    }),
    simpleSlide('demo.s3'),
  ];
}

async function game(slides: Slide[], loader: ScriptLoader, cards: string[]): Promise<TestGame> {
  const p = syntheticProject(slides);
  p.modules = MODULES;
  p.variables = [...p.variables, { name: 'Placar', type: 'number', initial: 0, scope: 'series' }];
  const g = await makeGame({
    project: p,
    slides,
    ui: {
      message: () => Promise.resolve(),
      challenge: (c) => {
        cards.push(`${String(c.module)}@${g.game.slide?.id ?? '-'}`);
        return Promise.resolve('win');
      },
    },
    extra: { scripts: loader },
  });
  games.push(g);
  return g;
}

/** Fábrica que vence no 1º quadro e conta as execuções. */
const winner = (runs: string[]) => ({
  default: (ctx: ModuleContext) => ({
    tick() {
      runs.push('heli');
      ctx.go.win();
    },
  }),
});

const offlineError = (): TypeError => new TypeError('Failed to fetch dynamically imported module');

describe('W16 — a falha de carga de um script vale só para a entrada de slide', { timeout: 30_000 }, () => {
  it('ainda sem internet: o 2º slide pede de NOVO e mostra o cartão DELE (a resposta do 1º não decide o 2º)', async () => {
    const loads: string[] = [];
    const cards: string[] = [];
    const loader: ScriptLoader = (decl) => {
      loads.push(decl.id);
      return Promise.reject(offlineError());
    };
    const g = await game(twoMinigames(), loader, cards);
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s3', 3000);
    // um pedido por ENTRADA de slide (antes: 1 só — o 2º reusava a falha do 1º)
    expect(loads).toEqual(['heli', 'heli']);
    expect(cards).toEqual(['heli@demo.s1', 'heli@demo.s2']);
    expect(g.game.errors().filter((m) => m.includes('o script scripts/heli.ts não carregou'))).toHaveLength(2);
  });

  it('a internet volta depois do 1º cartão: o 2º slide JOGA o minigame (sem cartão)', async () => {
    const loads: string[] = [];
    const cards: string[] = [];
    const runs: string[] = [];
    let offline = true;
    const loader: ScriptLoader = (decl) => {
      loads.push(decl.id);
      return offline ? Promise.reject(offlineError()) : Promise.resolve(winner(runs));
    };
    const slides = twoMinigames();
    const g = await game(slides, loader, cards);
    // o cartão do 1º: a internet volta ANTES da resposta (o `challenge` responde no mesmo instante)
    g.game.on((e) => {
      if (e.type === 'log' && e.message.includes('não carregou')) offline = false;
    });
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s3', 3000);
    expect(cards).toEqual(['heli@demo.s1']);
    expect(runs).toEqual(['heli']);
    expect(loads).toEqual(['heli', 'heli']);
  });

  it('dentro da MESMA entrada a falha continua guardada (1 pedido); a entrada seguinte do mesmo slide pede de novo', async () => {
    const loads: string[] = [];
    const loader: ScriptLoader = (decl) => {
      loads.push(decl.id);
      return Promise.reject(offlineError());
    };
    // "Executar macro" 2× na entrada do slide (a 2ª na mesma entrada: sem pedido novo)
    const a = simpleSlide('demo.s1', {
      onEnter: [
        { do: 'runScript', module: 'macro', fn: 'f' },
        { do: 'runScript', module: 'macro', fn: 'f' },
      ],
    });
    const b = simpleSlide('demo.s2');
    const g = await game([a, b], loader, []);
    await g.game.start();
    await until(g, () => loads.length === 1, 1000);
    await g.game.goto('demo.s2');
    await g.game.goto('demo.s1');
    await until(g, () => loads.length === 2, 1000);
    expect(loads).toEqual(['macro', 'macro']);
  });

  it('carga que DEU CERTO continua 1× por módulo (as entradas seguintes não pedem de novo)', async () => {
    const loads: string[] = [];
    const runs: string[] = [];
    const cards: string[] = [];
    const loader: ScriptLoader = (decl) => {
      loads.push(decl.id);
      return Promise.resolve(winner(runs));
    };
    const g = await game(twoMinigames(), loader, cards);
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s3', 3000);
    expect(loads).toEqual(['heli']);
    expect(runs).toEqual(['heli', 'heli']);
    expect(cards).toEqual([]);
  });

  it('`reloadScripts` no meio de uma carga que falha depois: a falha velha não marca a carga NOVA', async () => {
    const loads: string[] = [];
    const calls: string[] = [];
    let rejectFirst: (e: Error) => void = () => undefined;
    const loader: ScriptLoader = (decl) => {
      loads.push(decl.id);
      if (loads.length === 1) return new Promise((_, reject) => (rejectFirst = reject));
      return Promise.resolve({ f: () => void calls.push('f') });
    };
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [{ do: 'runScript', module: 'macro', fn: 'f' }])],
    });
    const g = await game([a, simpleSlide('demo.s2')], loader, []);
    await g.game.start();
    const press = async (): Promise<void> => {
      g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
      await g.sched.advance(16, 16);
    };
    // 1ª carga PENDENTE; a prévia recarrega os scripts; a 2ª carga dá certo e fica; a 1ª falha DEPOIS
    await press();
    await until(g, () => loads.length === 1, 1000);
    await g.game.reloadScripts(['macro']);
    await press();
    await until(g, () => calls.length === 1, 1000);
    rejectFirst(offlineError());
    await g.sched.advance(16, 16);
    // entradas novas: a carga boa continua (a falha velha não a apagou)
    await g.game.goto('demo.s2');
    await g.game.goto('demo.s1');
    await press();
    await until(g, () => calls.length === 2, 1000);
    expect(loads).toEqual(['macro', 'macro']);
  });
});
