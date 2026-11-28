// @vitest-environment happy-dom
/**
 * L02 (F6, marco 2) — scripts do projeto no jogo (FORMATO §5.9.8): carregador INJETADO (`GameOptions.scripts`),
 * minigame de script (fábrica: estado por execução; `GameModule` objeto), `runScript` ("Executar macro:" — `args`
 * posicionais, espera a promessa, erro = registro e segue), objeto inexistente = a mensagem pt-BR, sem carregador =
 * cartão, `mountBeforeTransition` (G6 (8)), `reloadScripts`, `evaluate` (o Console) e a CONFORMIDADE do minigame de
 * script entre o hospedeiro do navegador e o falso (`@vnbobo/modules/testing`). Critério (f) da L02. Correção final:
 * as animações (`fadeOut`/`moveTo`) dentro do "Executar macro:" ANDAM (no slide, no HUD; a pausa congela) e a função
 * interrompida pela saída do slide não escreve no slide seguinte.
 */
import type { Chapter, JsonValue, ModuleDecl, Project, Slide } from '@vnbobo/format';
import { startFakeModule } from '@vnbobo/modules/testing';
import { renderSlide } from '@vnbobo/render';
import { afterEach, describe, expect, it } from 'vitest';
import { createInputState, createRng, type InputFrame, type ModuleContext, type ScriptApi } from '../src/core/index.ts';
import {
  ScriptStoppedError,
  guardScriptApi,
  scriptErrorPosition,
  scriptFunction,
  scriptModule,
} from '../src/core/scripts.ts';
import { startModule } from '../src/dom/module-host.ts';
import type { GameOptions, ScriptLoader } from '../src/index.ts';
import {
  ASSETS,
  FIXTURE,
  button,
  makeGame,
  simpleSlide,
  syntheticProject,
  until,
  type TestGame,
} from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});

const shape = (id: string, name: string, x: number, y: number, w = 60, h = 40): Slide['objects'][number] => ({
  id,
  name,
  kind: 'shape',
  x,
  y,
  w,
  h,
  geometry: { preset: 'rect' },
  fill: { type: 'solid', color: '#336699' },
});

function scriptProject(
  slides: Slide[],
  modules: ModuleDecl[] = [{ id: 'heli', entry: 'scripts/heli.ts', title: 'Heli' }],
): Project {
  const p = syntheticProject(slides);
  p.modules = modules;
  p.variables = [
    ...p.variables,
    { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
    { name: 'Saida', type: 'string', initial: '', scope: 'series' },
  ];
  return p;
}

async function scriptGame(
  slides: Slide[],
  loader: ScriptLoader | undefined,
  more: { modules?: ModuleDecl[]; cards?: string[]; extra?: Partial<GameOptions> } = {},
): Promise<TestGame> {
  const cards = more.cards ?? [];
  const g = await makeGame({
    project: scriptProject(slides, more.modules),
    slides,
    ui: {
      message: () => Promise.resolve(),
      challenge: (c) => {
        cards.push(c.title);
        return Promise.resolve('lose');
      },
    },
    extra: { ...(loader ? { scripts: loader } : {}), ...(more.extra ?? {}) },
  });
  games.push(g);
  return g;
}

describe('L02 m2 — minigame de SCRIPT', { timeout: 30_000 }, () => {
  it('fábrica: estado POR EXECUÇÃO, `ctx` de verdade, resultado leva ao destino; o carregador é chamado 1×', async () => {
    const loads: string[] = [];
    const loader: ScriptLoader = (decl) => {
      loads.push(decl.entry);
      return Promise.resolve({
        default: (ctx: ModuleContext) => {
          let ticks = 0; // estado da EXECUÇÃO (some na próxima entrada)
          const heli = ctx.obj('Heli');
          return {
            tick() {
              ticks++;
              heli.x += 1;
              if (ticks === 5) {
                ctx.vars.set('Placar', (ctx.vars.get('Placar') as number) + ticks);
                ctx.go.win();
              }
            },
          };
        },
      });
    };
    const a = simpleSlide('demo.s1', {
      objects: [shape('demo.s1/1', 'Heli', 100, 100)],
      module: { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s2' }], onLose: [] },
    });
    const b = simpleSlide('demo.s2', { objects: [button('demo.s2/1', [{ do: 'goto', slide: 'demo.s1' }])] });
    const g = await scriptGame([a, b], loader);
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
    expect(g.game.state.vars['Placar']).toBe(5);
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s1');
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
    expect(g.game.state.vars['Placar']).toBe(10); // 5 de novo: a contagem recomeçou (nada vazou)
    expect(loads).toEqual(['scripts/heli.ts']);
    expect(g.game.errors()).toEqual([]);
  });

  it('`GameModule` objeto como exportação padrão também roda (com o ID do projeto)', async () => {
    const loader: ScriptLoader = () =>
      Promise.resolve({
        default: {
          id: 'qualquer',
          onTick(ctx: ModuleContext) {
            if (ctx.elapsed() > 0.05) ctx.go.end('fim');
          },
        },
      });
    const a = simpleSlide('demo.s1', {
      module: { module: 'heli', onWin: [], onLose: [], outcomes: { fim: [{ do: 'goto', slide: 'demo.s2' }] } },
    });
    const g = await scriptGame([a, simpleSlide('demo.s2')], loader);
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
  });

  it('objeto inexistente: o módulo é PULADO (onSkip ?? onWin) e o registro diz por quê, em pt-BR, com o arquivo', async () => {
    const loader: ScriptLoader = () =>
      Promise.resolve({
        default: (ctx: ModuleContext) => {
          ctx.obj('Helicoptero');
          return {};
        },
      });
    const a = simpleSlide('demo.s1', {
      module: { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s2' }], onLose: [] },
    });
    const g = await scriptGame([a, simpleSlide('demo.s2')], loader);
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
    const log = g.events.find((e) => e.type === 'log' && e.message.includes('não existe neste slide'));
    expect(log?.type === 'log' && log.message).toContain('objeto "Helicoptero" não existe neste slide');
    expect(log?.type === 'log' && log.source).toEqual({ script: 'scripts/heli.ts' });
  });

  it('sem carregador: o minigame de script vira o CARTÃO (aviso 1×); script que não carrega: cartão + erro com o arquivo', async () => {
    const a = simpleSlide('demo.s1', {
      module: { module: 'heli', onWin: [], onLose: [{ do: 'goto', slide: 'demo.s2' }] },
    });
    const cards: string[] = [];
    const g = await scriptGame([a, simpleSlide('demo.s2')], undefined, { cards });
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
    expect(cards).toEqual(['Heli']);
    expect(g.game.errors().filter((m) => m.includes('sem carregador'))).toHaveLength(1);

    const cards2: string[] = [];
    const g2 = await scriptGame(
      [a, simpleSlide('demo.s2')],
      () => Promise.reject(new SyntaxError('Unexpected token')),
      {
        cards: cards2,
      },
    );
    await g2.game.start();
    await until(g2, () => g2.game.slide?.id === 'demo.s2', 2000);
    expect(cards2).toEqual(['Heli']);
    expect(g2.game.errors().some((m) => m.includes('o script scripts/heli.ts não carregou: Unexpected token'))).toBe(
      true,
    );
  });
});

describe('L02 m2 — "Executar macro:" (`runScript`)', { timeout: 30_000 }, () => {
  it('passa os `args` POSICIONAIS, espera a promessa e SEGUE; o `api` mexe nas variáveis e nos objetos do slide', async () => {
    const order: string[] = [];
    const loader: ScriptLoader = () =>
      Promise.resolve({
        default: () => ({}),
        async bonus(api: ScriptApi, n: JsonValue, nome: JsonValue) {
          order.push(`bonus(${String(n)},${String(nome)})`);
          await new Promise((r) => setTimeout(r, 20));
          api.vars.set('Placar', (api.vars.get('Placar') as number) + (n as number));
          api.obj('Porta').visible = false;
          order.push('fim do bonus');
        },
      });
    const a = simpleSlide('demo.s1', {
      objects: [shape('demo.s1/1', 'Porta', 10, 10)],
      onEnter: [
        { do: 'runScript', module: 'heli', fn: 'bonus', args: [3, 'fim'] },
        { do: 'setVar', name: 'Saida', op: 'set', value: '"depois"' },
      ],
    });
    const g = await scriptGame([a], loader);
    await g.game.start();
    await until(g, () => g.game.state.vars['Saida'] === 'depois', 2000);
    expect(order).toEqual(['bonus(3,fim)', 'fim do bonus']);
    expect(g.game.state.vars['Placar']).toBe(3);
    expect(g.game.view?.get('demo.s1/1')?.el.style.visibility).toBe('hidden');
  });

  it('erro na função = registrado (com o arquivo) e a lista SEGUE; função inexistente = aviso', async () => {
    const loader: ScriptLoader = () =>
      Promise.resolve({
        quebra() {
          throw new Error('deu ruim');
        },
      });
    const a = simpleSlide('demo.s1', {
      onEnter: [
        { do: 'runScript', module: 'heli', fn: 'quebra' },
        { do: 'runScript', module: 'heli', fn: 'naoExiste' },
        { do: 'runScript', module: 'outro', fn: 'x' },
        { do: 'setVar', name: 'Saida', op: 'set', value: '"seguiu"' },
      ],
    });
    const g = await scriptGame([a], loader);
    await g.game.start();
    await until(g, () => g.game.state.vars['Saida'] === 'seguiu', 2000);
    const errs = g.game.errors();
    expect(errs.some((m) => m.includes('script scripts/heli.ts: quebra falhou: deu ruim'))).toBe(true);
    expect(errs.some((m) => m.includes('não tem a função "naoExiste"'))).toBe(true);
    expect(errs.some((m) => m.includes('"outro" não é um script do projeto'))).toBe(true);
    const log = g.events.find((e) => e.type === 'log' && e.message.includes('quebra falhou'));
    expect(log?.type === 'log' && log.source && 'script' in log.source && log.source.script).toBe('scripts/heli.ts');
  });
});

describe('L02 m2 — "Executar macro:" com animação (`fadeOut`/`moveTo` do `api.obj`)', { timeout: 30_000 }, () => {
  /** Um quadro do relógio manual dos testes (`until`/`advance` andam de 16 em 16 ms). */
  const QUADRO = 16;

  /** `anima`: Placar 1 → esmaece "Porta" em 300 ms → Placar 2 → move em 300 ms → Placar 3 (instantes em `marks`). */
  const animLoader =
    (marks: Record<string, number>, now: () => number): ScriptLoader =>
    () =>
      Promise.resolve({
        async anima(api: ScriptApi) {
          api.vars.set('Placar', 1);
          marks['inicio'] = now();
          await api.obj('Porta').fadeOut(0.3);
          marks['esmaeceu'] = now();
          api.vars.set('Placar', 2);
          await api.obj('Porta').moveTo({ x: 310, y: 210 }, 0.3);
          marks['moveu'] = now();
          api.vars.set('Placar', 3);
        },
      });

  /** Slide com "Porta" (10, 10) e o botão que roda `anima` e DEPOIS grava `Saida = "depois"` (a lista segue?). */
  const animSlide = (id = 'demo.s1'): Slide =>
    simpleSlide(id, {
      objects: [
        shape(`${id}/1`, 'Porta', 10, 10),
        button(`${id}/2`, [
          { do: 'runScript', module: 'heli', fn: 'anima' },
          { do: 'setVar', name: 'Saida', op: 'set', value: '"depois"' },
        ]),
      ],
    });

  const span = (marks: Record<string, number>, a: string, b: string): number => (marks[b] ?? NaN) - (marks[a] ?? NaN);

  it('a animação ANDA no relógio do jogo: cada uma termina em 300 ms ± 1 quadro, o objeto anima e a lista SEGUE', async () => {
    const marks: Record<string, number> = {};
    let clock = (): number => NaN;
    const g = await scriptGame(
      [animSlide()],
      animLoader(marks, () => clock()),
    );
    clock = () => g.sched.time;
    await g.game.start();
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => marks['inicio'] !== undefined, 1000);
    const el = g.game.view?.get('demo.s1/1')?.el as HTMLElement;
    await g.sched.advance(160);
    const mid = Number(el.style.opacity || '1');
    expect(mid).toBeGreaterThan(0.2); // no meio do esmaecer
    expect(mid).toBeLessThan(0.8);
    expect(g.game.state.vars['Saida']).toBe(''); // a lista ESPERA a função
    await until(g, () => g.game.state.vars['Saida'] === 'depois', 2000);
    expect(span(marks, 'inicio', 'esmaeceu')).toBeGreaterThanOrEqual(300);
    expect(span(marks, 'inicio', 'esmaeceu')).toBeLessThanOrEqual(300 + QUADRO);
    expect(span(marks, 'esmaeceu', 'moveu')).toBeGreaterThanOrEqual(300);
    expect(span(marks, 'esmaeceu', 'moveu')).toBeLessThanOrEqual(300 + QUADRO);
    expect(g.game.state.vars['Placar']).toBe(3);
    expect(el.style.transform).toMatch(/^translate\(300px, 200px\)/);
    expect(g.game.errors()).toEqual([]);
  });

  it('a PAUSA congela a animação (relógio do jogo): esmaecer de 300 ms com 1 s de pausa no meio = 1,3 s', async () => {
    const marks: Record<string, number> = {};
    let clock = (): number => NaN;
    const g = await scriptGame(
      [animSlide()],
      animLoader(marks, () => clock()),
    );
    clock = () => g.sched.time;
    await g.game.start();
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => marks['inicio'] !== undefined, 1000);
    await g.sched.advance(96);
    g.game.pause();
    const el = g.game.view?.get('demo.s1/1')?.el as HTMLElement;
    const frozen = el.style.opacity;
    await g.sched.advance(1000);
    expect(el.style.opacity).toBe(frozen);
    expect(marks['esmaeceu']).toBeUndefined();
    g.game.resume();
    await until(g, () => marks['esmaeceu'] !== undefined, 2000);
    expect(span(marks, 'inicio', 'esmaeceu')).toBeGreaterThanOrEqual(1300);
    expect(span(marks, 'inicio', 'esmaeceu')).toBeLessThanOrEqual(1300 + 2 * QUADRO);
    await until(g, () => g.game.state.vars['Saida'] === 'depois', 2000);
  });

  it('o slide SAI no meio da animação: a função é INTERROMPIDA (nada escrito no slide seguinte) e isso é registrado', async () => {
    const marks: Record<string, number> = {};
    let clock = (): number => NaN;
    const g = await scriptGame(
      [animSlide(), simpleSlide('demo.s2')],
      animLoader(marks, () => clock()),
    );
    clock = () => g.sched.time;
    await g.game.start();
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => marks['inicio'] !== undefined, 1000);
    await g.sched.advance(96);
    await g.game.goto('demo.s2');
    await g.sched.advance(1000);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(g.game.state.vars['Placar']).toBe(1); // o `vars.set('Placar', 2)` depois da saída NÃO valeu
    expect(g.game.state.vars['Saida']).toBe(''); // a lista abortada não seguiu
    expect(marks['moveu']).toBeUndefined();
    const stop = g.events.find((e) => e.type === 'log' && e.message.includes('anima interrompida'));
    expect(stop?.type === 'log' && stop.level).toBe('info');
    expect(g.game.errors()).toEqual([]);
  });

  it('no HUD do capítulo: o botão do HUD roda a função, a animação do objeto do HUD anda e a lista segue', async () => {
    const marks: Record<string, number> = {};
    let clock = (): number => NaN;
    const hud = animSlide('demo.s9');
    hud.hidden = true;
    hud.kind = 'system';
    const slides = [simpleSlide('demo.s1'), hud];
    const p = scriptProject(slides);
    (p.chapters[0] as Chapter).hud = { slide: 'demo.s9' };
    const g = await makeGame({
      project: p,
      slides,
      ui: { message: () => Promise.resolve() },
      extra: { scripts: animLoader(marks, () => clock()) },
    });
    games.push(g);
    clock = () => g.sched.time;
    await g.game.start();
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s9/2', t: 0 });
    await until(g, () => g.game.state.vars['Saida'] === 'depois', 2000);
    expect(span(marks, 'inicio', 'esmaeceu')).toBeLessThanOrEqual(300 + QUADRO);
    expect(g.game.state.vars['Placar']).toBe(3);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.errors()).toEqual([]);
  });

  it('`guardScriptApi` (puro): depois de parada, tudo o que lê ou muda o jogo LANÇA; `stage`/`log` seguem', () => {
    let alive = true;
    const logs: unknown[][] = [];
    const vars: Record<string, JsonValue> = {};
    const porta = { id: 'p', name: 'Porta', x: 1, y: 2, w: 3, h: 4, visible: true } as unknown as ReturnType<
      ScriptApi['obj']
    >;
    const raw = {
      stage: { w: 960, h: 540 },
      prefs: {},
      obj: () => porta,
      find: () => porta,
      all: () => [porta],
      tagged: () => [],
      rand: { int: () => 4, float: () => 0.5, pick: <T>(xs: readonly T[]) => xs[0] as T },
      vars: { get: (n: string) => vars[n] ?? null, set: (n: string, v: JsonValue) => void (vars[n] = v) },
      table: () => null,
      audio: { music: () => undefined, sfx: () => undefined },
      ui: { message: () => Promise.resolve(), prompt: () => Promise.resolve(null), toast: () => undefined },
      log: (...a: unknown[]) => void logs.push(a),
    } as unknown as ScriptApi;
    const api = guardScriptApi(raw, () => alive);
    expect(api.obj('Porta')).toBe(api.obj('Porta')); // o mesmo objeto guardado
    api.obj('Porta').x = 50;
    api.vars.set('A', 1);
    expect([porta.x, vars['A'], api.rand.int(1, 6)]).toEqual([50, 1, 4]);
    const o = api.obj('Porta');
    alive = false;
    expect(() => api.vars.set('A', 2)).toThrow(ScriptStoppedError);
    expect(() => api.vars.get('A')).toThrow(ScriptStoppedError);
    expect(() => api.obj('Porta')).toThrow(ScriptStoppedError);
    expect(() => api.rand.pick([1])).toThrow(ScriptStoppedError);
    expect(() => api.ui.toast('oi')).toThrow(ScriptStoppedError);
    expect(() => (o.x = 70)).toThrow(ScriptStoppedError);
    expect(o.x).toBe(50); // ler a pose não mexe no jogo
    expect(vars['A']).toBe(1);
    expect(api.stage).toEqual({ w: 960, h: 540 });
    api.log('ainda fala');
    expect(logs).toEqual([['ainda fala']]);
  });
});

describe('L02 m2 — `mountBeforeTransition` (G6 (8)), recarga e Console', { timeout: 30_000 }, () => {
  it('o objeto que o `onEnter` do módulo move JÁ está no lugar no 1º quadro da transição', async () => {
    const seen: string[] = [];
    const loader =
      (early: boolean): ScriptLoader =>
      () =>
        Promise.resolve({
          default: Object.assign(
            (ctx: ModuleContext) => {
              ctx.obj('Heli').x = 500;
              return {};
            },
            { mountBeforeTransition: early },
          ),
        });
    for (const early of [true, false]) {
      const a = simpleSlide('demo.s1');
      const b = simpleSlide('demo.s2', {
        objects: [shape('demo.s2/1', 'Heli', 100, 100)],
        transition: { type: 'fade', ms: 120, msSource: 'explicit' },
        module: { module: 'heli', onWin: [], onLose: [] },
      });
      const g = await scriptGame([a, b], loader(early), { extra: { skipTransitions: false } });
      await g.game.start();
      // o 1º quadro da transição: a raiz nova começa transparente (esmaecer) — mede ali a pose do objeto
      let first: string | null = null;
      const obs = new MutationObserver(() => {
        const root = g.host.querySelector<HTMLElement>('[data-nv-slide="demo.s2"]');
        const el = root?.querySelector<HTMLElement>('[data-nv-id="demo.s2/1"]');
        if (first === null && root && el && root.style.opacity !== '') first = el.style.transform;
      });
      obs.observe(g.host, { subtree: true, attributes: true, attributeFilter: ['style'] });
      await g.game.goto('demo.s2');
      obs.disconnect();
      seen.push(`${early}:${first ?? '?'}`);
    }
    expect(seen[0]).toMatch(/^true:translate\(400px, 0px\)/);
    expect(seen[1]).toBe('false:');
  });

  it('`reloadScripts`: o script novo vale e o slide que usa o módulo é REENTRADO pelo instantâneo de entrada', async () => {
    let version = 1;
    const loader: ScriptLoader = () => {
      const v = version;
      return Promise.resolve({
        default: (ctx: ModuleContext) => {
          ctx.vars.set('Saida', `v${v}`);
          return {};
        },
      });
    };
    const a = simpleSlide('demo.s1', {
      onEnter: [{ do: 'setVar', name: 'Placar', op: 'add', value: '1' }],
      module: { module: 'heli', onWin: [], onLose: [] },
    });
    const g = await scriptGame([a], loader);
    await g.game.start();
    await until(g, () => g.game.state.vars['Saida'] === 'v1', 1000);
    expect(g.game.state.vars['Placar']).toBe(1);
    version = 2;
    await g.game.reloadScripts(['heli']);
    await until(g, () => g.game.state.vars['Saida'] === 'v2', 1000);
    expect(g.game.state.vars['Placar']).toBe(1); // reentrou pelo instantâneo de ENTRADA (o onEnter não somou 2×)
  });

  it('`evaluate` (o Console): a linguagem do formato no estado de agora; inválida lança', async () => {
    const g = await scriptGame([simpleSlide('demo.s1')], undefined);
    await g.game.start();
    g.game.setVar('Placar', 4);
    expect(g.game.evaluate('Placar * 2 + 1')).toBe(9);
    expect(g.game.evaluate('slide()')).toBe('demo.s1');
    expect(() => g.game.evaluate('Placar = 5')).toThrow(/==/);
  });
});

describe('L02 m2 — peças puras dos scripts', { timeout: 30_000 }, () => {
  it('`scriptModule`/`scriptFunction`/`scriptErrorPosition`', () => {
    expect(scriptModule('x', { bonus: () => undefined })).toBeNull();
    expect(scriptModule('x', { default: { title: 'só título' } })).toBeNull();
    expect(scriptModule('x', { default: () => ({}) }, 'Título')).toMatchObject({ id: 'x', title: 'Título' });
    expect(scriptFunction({ default: () => undefined, a: 1, f: () => undefined }, 'f')).toBeTypeOf('function');
    expect(scriptFunction({ default: () => undefined }, 'default')).toBeNull();
    expect(scriptFunction({ a: 1 }, 'a')).toBeNull();
    const e = new Error('x');
    e.stack = 'Error: x\n    at bonus (http://127.0.0.1:5173/game/scripts/heli.js:12:7)\n    at run (app.js:1:1)';
    expect(scriptErrorPosition(e, 'scripts/heli.ts')).toEqual({ script: 'scripts/heli.ts', line: 12, column: 7 });
    expect(scriptErrorPosition('nada', 'scripts/a.ts')).toEqual({ script: 'scripts/a.ts' });
  });
});

// ---------------------------------------------------------------------------
// Conformidade: o minigame de SCRIPT (fábrica) no hospedeiro do navegador × no falso
// ---------------------------------------------------------------------------

const PROBE_SLIDE = simpleSlide('demo.s1', {
  objects: [shape('demo.s1/1', 'Heli', 100, 200, 80, 50), shape('demo.s1/2', 'Alvo', 300, 200, 100, 100)],
});

const round = (v: number): number => Math.round(v * 1e4) / 1e4;

/** Fábrica-sonda (a forma que o Novo Script › Minigame da L10 gera): anota o que vê a cada quadro. */
function probeFactory(trace: unknown[]) {
  return (ctx: ModuleContext) => {
    let frame = 0;
    const heli = ctx.obj('Heli');
    ctx.after(0.05, () => trace.push(['after', round(ctx.elapsed())]));
    trace.push(['enter', ctx.find('nada'), ctx.all().length, heli.name, [heli.x, heli.y, heli.w, heli.h]]);
    return {
      tick(dt: number) {
        frame++;
        heli.y += ctx.input.axis('vertical') * 3;
        trace.push([
          'tick',
          frame,
          round(dt),
          round(heli.y),
          ctx.input.pressed('confirm'),
          ctx.input.taps().length,
          ctx.overlaps(heli, ctx.obj('Alvo')),
        ]);
        if (frame === 3) {
          ctx.vars.set('Placar', ctx.rand.int(1, 100));
          trace.push(['vars', ctx.vars.get('Placar'), round(ctx.rand.float())]);
        }
        if (frame === 6) heli.x = 290;
        if (frame === 10) ctx.go.end(ctx.overlaps(heli, ctx.obj('Alvo')) ? 'win' : 'lose');
      },
      exit() {
        trace.push(['exit']);
      },
    };
  };
}

function inputScript(frame: number, push: (e: Parameters<ReturnType<typeof createInputState>['push']>[0]) => void) {
  if (frame === 2) push({ type: 'action', action: 'down', down: true, t: 0 });
  if (frame === 4) push({ type: 'action', action: 'down', down: false, t: 0 });
  if (frame === 5) push({ type: 'action', action: 'confirm', down: true, t: 0 });
  if (frame === 6) push({ type: 'action', action: 'confirm', down: false, t: 0 });
  if (frame === 7) {
    push({ type: 'pointer', sample: { x: 10, y: 10, down: true, touch: true }, t: 0 });
    push({ type: 'pointer', sample: { x: 10, y: 10, down: false, touch: true }, t: 0 });
    push({ type: 'click', object: null, t: 0 });
  }
}

describe('L02 (f) — conformidade do minigame de SCRIPT', { timeout: 30_000 }, () => {
  it('a mesma fábrica dá o MESMO rastro no hospedeiro do navegador e no falso (`@vnbobo/modules/testing`)', () => {
    const real: unknown[] = [];
    const host = document.createElement('div');
    document.body.appendChild(host);
    const view = renderSlide(host, PROBE_SLIDE, { project: FIXTURE, assets: ASSETS, mode: 'player', document });
    const input = createInputState();
    let frame: InputFrame | null = null;
    let now = 0;
    const rng = createRng('conformidade');
    const vars: Record<string, JsonValue> = {};
    const mod = scriptModule('probe', { default: probeFactory(real) }) as NonNullable<ReturnType<typeof scriptModule>>;
    const run = startModule({
      module: mod,
      params: {},
      config: {},
      prefs: {},
      stage: { w: 960, h: 540 },
      view,
      rng: () => rng,
      input: () => frame,
      vars: { get: (n) => vars[n] ?? null, set: (n, v) => (vars[n] = v) },
      table: () => null,
      audio: { music: () => undefined, sfx: () => undefined },
      ui: { message: () => Promise.resolve(), prompt: () => Promise.resolve(null), toast: () => undefined },
      now: () => now,
      controls: () => undefined,
      log: () => undefined,
    });
    let outcome: unknown = null;
    void run.outcome.then((o) => (outcome = o));
    for (let f = 1; f <= 30 && !run.ended; f++) {
      inputScript(f, (e) => input.push(e));
      now += 1000 / 60;
      frame = input.frame();
      run.tick(1 / 60);
    }
    view.dispose();
    host.remove();

    const fakeTrace: unknown[] = [];
    const fakeMod = scriptModule('probe', { default: probeFactory(fakeTrace) }) as NonNullable<
      ReturnType<typeof scriptModule>
    >;
    const fake = startFakeModule(fakeMod, { slide: PROBE_SLIDE, seed: 'conformidade' });
    for (let f = 1; f <= 30 && !fake.ended; f++) {
      inputScript(f, (e) => {
        if (e.type === 'action') (e.down ? fake.press : fake.release)(e.action);
        else if (e.type === 'pointer') fake.pointer(e.sample.x, e.sample.y, e.sample.down, e.sample.touch);
        else if (e.type === 'click') fake.click();
      });
      fake.frame(1 / 60);
    }
    expect(real.length).toBeGreaterThan(10);
    expect(fakeTrace).toEqual(real);
    expect(real.at(-1)).toEqual(['exit']);
    expect(fake.outcome).toBe('win');
    return Promise.resolve().then(() => expect(outcome).toBe('win'));
  });
});
