// @vitest-environment happy-dom
/**
 * W17 — fechamento (arquiteto de plantão), pedido 3 do grupo editor (codigo-06, lado do runtime): o SCRIPT que grava
 * (`ctx.vars.set`/`api.vars.set`) uma variável NÃO declarada avisa no registro do jogo (o painel F2 e o Console do
 * editor), uma vez por nome, com o arquivo do script como origem. O valor continua valendo na partida (como antes);
 * só o save não o leva. Variável declarada: nada. E o achado menor do verificador do grupo player no J01: o aviso
 * do save relocado com 6 s de tela. Projeto sintético.
 */
import type { JsonValue, Project, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/config.ts';
import type { ScriptApi } from '../src/core/index.ts';
import type { ScriptLoader } from '../src/index.ts';
import { makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

function project(slides: Slide[]): Project {
  const p = syntheticProject(slides);
  p.modules = [{ id: 'heli', entry: 'scripts/heli.ts', title: 'Heli' }];
  p.variables = [
    ...p.variables,
    { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
    { name: 'Saida', type: 'string', initial: '', scope: 'series' },
  ];
  return p;
}

describe(
  'W17 J01 (verificador do grupo player) — o aviso do save relocado fica tempo para ler',
  { timeout: 30_000 },
  () => {
    it('o toast "o ponto onde você parou não existe mais" pede RUNTIME_CONFIG.relocatedNoticeMs (6 s), não o padrão', async () => {
      const slides = ['demo.s1', 'demo.s2', 'demo.s3'].map((id) => simpleSlide(id));
      const g = await makeGame({ project: syntheticProject(slides), slides });
      games.push(g);
      await g.game.start();
      for (const id of ['demo.s2', 'demo.s3']) {
        void g.game.goto(id);
        await until(g, () => g.game.slide?.id === id);
      }
      const save = await g.game.save('1');
      const v2 = slides.filter((s) => s.id !== 'demo.s3');
      const toasts: [string, number | undefined][] = [];
      const g2 = await makeGame({
        project: syntheticProject(v2),
        slides: v2,
        storage: g.storage,
        ui: {
          message: (text, style, ms) => {
            if (style === 'toast') toasts.push([text, ms]);
            return Promise.resolve();
          },
          challenge: () => Promise.resolve('skip'),
        },
      });
      games.push(g2);
      await g2.game.start({ save });
      await until(g2, () => g2.game.slide?.id === 'demo.s2');
      expect(RUNTIME_CONFIG.relocatedNoticeMs).toBe(6000);
      expect(toasts.filter(([t]) => /não existe mais/.test(t)).map(([, ms]) => ms)).toEqual([6000]);
    });
  },
);

describe('W17 codigo-06 — vars.set de variável não declarada avisa no F2', { timeout: 30_000 }, () => {
  it('"Executar macro:" que grava Recorde (não declarada) 2× e Placar (declarada): 1 aviso, com o script; o valor vale', async () => {
    const loader: ScriptLoader = () =>
      Promise.resolve({
        default: () => ({}),
        recorde(api: ScriptApi, n: JsonValue) {
          api.vars.set('Recorde', n);
          api.vars.set('Recorde', (n as number) + 1);
          api.vars.set('Placar', 5);
        },
      });
    const a = simpleSlide('demo.s1', {
      onEnter: [
        { do: 'runScript', module: 'heli', fn: 'recorde', args: [7] },
        { do: 'setVar', name: 'Saida', op: 'set', value: '"fim"' },
      ],
    });
    const g = await makeGame({ project: project([a]), slides: [a], extra: { scripts: loader } });
    games.push(g);
    await g.game.start();
    await until(g, () => g.game.state.vars['Saida'] === 'fim', 2000);
    expect(g.game.state.vars['Recorde']).toBe(8);
    expect(g.game.state.vars['Placar']).toBe(5);
    const warns = g.game.errors().filter((m) => m.includes('vars.set'));
    expect(warns).toEqual([
      'warn: script scripts/heli.ts: vars.set("Recorde") — a variável não está declarada (Jogo › Variáveis): o valor vale nesta partida, mas some ao carregar um save',
    ]);
    const log = g.events.find((e) => e.type === 'log' && e.message.includes('vars.set("Recorde")'));
    expect(log?.type === 'log' && log.source && 'script' in log.source && log.source.script).toBe('scripts/heli.ts');
  });

  it('só variáveis declaradas: nenhum aviso', async () => {
    const loader: ScriptLoader = () =>
      Promise.resolve({
        default: () => ({}),
        ok(api: ScriptApi) {
          api.vars.set('Placar', 1);
        },
      });
    const a = simpleSlide('demo.s1', {
      onEnter: [
        { do: 'runScript', module: 'heli', fn: 'ok' },
        { do: 'setVar', name: 'Saida', op: 'set', value: '"fim"' },
      ],
    });
    const g = await makeGame({ project: project([a]), slides: [a], extra: { scripts: loader } });
    games.push(g);
    await g.game.start();
    await until(g, () => g.game.state.vars['Saida'] === 'fim', 2000);
    expect(g.game.errors()).toEqual([]);
  });
});
