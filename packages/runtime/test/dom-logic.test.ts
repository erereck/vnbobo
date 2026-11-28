// @vitest-environment happy-dom
/**
 * L02 (F6, marco 1a) — a lógica no JOGO do navegador (`createGame`, happy-dom, relógio manual): regras nos pontos
 * de avaliação de verdade (cliques, `onEnter`, pausa, módulo, campo de texto, `setVar` do modo dev), temporizadores
 * no relógio do jogo (pausa, sair do slide), "Mostrar na sequência só quando…", "Só deixar avançar quando…",
 * `slideTime()` e o evento `trigger`. Projetos SINTÉTICOS.
 */
import type { Action, Chapter, Project, Slide, VariableDef, Watch } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { defineModule, type GameEvent } from '../src/index.ts';
import { button, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});
async function track(p: Promise<TestGame>): Promise<TestGame> {
  const g = await p;
  games.push(g);
  return g;
}

const VARS: VariableDef[] = [
  { name: 'Placar', type: 'number', initial: 0, scope: 'series' },
  { name: 'Vida', type: 'number', initial: 10, scope: 'series' },
  { name: 'Hits', type: 'number', initial: 0, scope: 'series' },
  { name: 'Nome', type: 'string', initial: '', scope: 'series' },
  { name: 'Ok', type: 'boolean', initial: false, scope: 'series' },
];

const set = (name: string, value: string): Action => ({ do: 'setVar', name, op: 'set', value });
const add = (name: string, value: string): Action => ({ do: 'setVar', name, op: 'add', value });
const goto = (slide: string): Action => ({ do: 'goto', slide });

/** Projeto sintético com as variáveis da lógica e (opcional) as Regras do Capítulo. */
function logicProject(slides: Slide[], extra: { watches?: Watch[]; chapter?: Partial<Chapter> } = {}): Project {
  const p = syntheticProject(slides);
  p.variables = [...p.variables, ...VARS];
  const ch = p.chapters[0] as Chapter;
  if (extra.watches) ch.watches = extra.watches;
  Object.assign(ch, extra.chapter ?? {});
  // `Section.conditional` = os `showWhen` (a cópia que a integridade confere)
  const cond: Record<string, string> = {};
  for (const s of slides) if (s.showWhen !== undefined) cond[s.id] = s.showWhen;
  if (Object.keys(cond).length) (ch.sections[0] as Chapter['sections'][number]).conditional = cond;
  return p;
}

async function logicGame(
  slides: Slide[],
  extra: Parameters<typeof logicProject>[1] = {},
  more: Parameters<typeof makeGame>[0] = {},
) {
  return track(makeGame({ project: logicProject(slides, extra), slides, ...more }));
}

const triggers = (g: TestGame) =>
  g.events.filter((e): e is Extract<GameEvent, { type: 'trigger' }> => e.type === 'trigger');

describe('L02 m1a — regras no jogo', { timeout: 30_000 }, () => {
  it('clique → regra do slide → navega; a regra do capítulo vem antes', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [add('Placar', '1')])],
      watches: [{ id: 's', when: 'Placar >= 2', actions: [add('Hits', '10'), goto('demo.s2')] }],
    });
    const b = simpleSlide('demo.s2');
    const g = await logicGame([a, b], { watches: [{ id: 'c', when: 'Placar >= 2', actions: [add('Hits', '1')] }] });
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('demo.s1');
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.state.vars['Hits']).toBe(11);
    const fired = triggers(g).filter((e) => e.fired);
    expect(fired.map((e) => `${e.owner}:${e.id}`)).toEqual(['chapter:c', 'slide:s']);
  });

  it('o `onEnter` do slide pode disparar a regra do slide; o que veio de antes, não', async () => {
    const a = simpleSlide('demo.s1', { objects: [button('demo.s1/1', [set('Placar', '5'), goto('demo.s2')])] });
    const b = simpleSlide('demo.s2', {
      onEnter: [add('Placar', '1')],
      watches: [{ id: 'p', vars: ['Placar'], actions: [add('Hits', '1')] }],
    });
    const g = await logicGame([a, b]);
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.sched.advance(32);
    expect(g.game.state.vars['Placar']).toBe(6);
    expect(g.game.state.vars['Hits']).toBe(1);
  });

  it('regra DENTRO da pausa sobreposta que navega FECHA a pausa (a partir do slide de baixo)', async () => {
    const a = simpleSlide('demo.s1');
    const b = simpleSlide('demo.s2');
    const pause = simpleSlide('demo.s9', {
      hidden: true,
      kind: 'system',
      objects: [button('demo.s9/1', [set('Vida', '0')])],
    });
    const g = await logicGame([a, b, pause], {
      watches: [{ id: 'morreu', when: 'Vida <= 0', actions: [goto('demo.s2')] }],
      chapter: { pauseSlide: 'demo.s9' },
    });
    await g.game.start();
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'demo.s9');
    g.game.input({ type: 'click', object: 'demo.s9/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.paused).toBe(false);
    expect(g.events.some((e) => e.type === 'pause' && !e.open)).toBe(true);
  });

  it('módulo que escreve variável (`ctx.vars.set`): a regra dispara no fim do quadro (ponto iv)', async () => {
    const mod = defineModule({
      id: 'conta',
      onTick(ctx) {
        if (ctx.elapsed() > 0.1) ctx.vars.set('Placar', 3);
      },
    });
    const a = simpleSlide('demo.s1', { module: { module: 'conta' } });
    const b = simpleSlide('demo.s2');
    const p = logicProject([a, b], { watches: [{ id: 'tres', when: 'Placar >= 3', actions: [goto('demo.s2')] }] });
    p.modules = [{ id: 'conta', entry: 'builtin:conta' }];
    const g = await track(makeGame({ project: p, slides: [a, b], modules: [mod] }));
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
  });

  it('campo de texto (sem ação de confirmar) e `setVar` do modo dev fazem a regra disparar', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [
        {
          id: 'demo.s1/2',
          name: 'campo',
          kind: 'control',
          x: 10,
          y: 100,
          w: 200,
          h: 40,
          control: { type: 'textInput', variable: 'Nome' },
        },
      ],
      watches: [
        { id: 'nome', when: 'Nome == "ana"', actions: [add('Hits', '1')] },
        { id: 'dev', when: 'Placar == 42', actions: [add('Hits', '10')] },
      ],
    });
    const g = await logicGame([a]);
    await g.game.start();
    g.game.input({ type: 'text', target: 'demo.s1/2', value: 'ana', t: 0 });
    await g.sched.advance(32);
    expect(g.game.state.vars['Hits']).toBe(1);
    g.game.setVar('Placar', 42);
    await g.sched.advance(32);
    expect(g.game.state.vars['Hits']).toBe(11);
  });

  it('carregar um save NÃO dispara (linha de base)', async () => {
    const a = simpleSlide('demo.s1', { objects: [button('demo.s1/1', [set('Placar', '5')])] });
    const g = await logicGame([a], { watches: [{ id: 'c', when: 'Placar >= 3', actions: [add('Hits', '1')] }] });
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    expect(g.game.state.vars['Hits']).toBe(1);
    const save = await g.game.save('1');
    await g.game.start({ save: { ...save, vars: { ...save.vars, Hits: 0 } } });
    await g.sched.advance(64);
    expect(g.game.state.vars['Placar']).toBe(5);
    expect(g.game.state.vars['Hits']).toBe(0);
  });

  it('a falha de uma ação numa regra é registrada com a ORIGEM (`source.site`)', async () => {
    const a = simpleSlide('demo.s1', { objects: [button('demo.s1/1', [set('Placar', '1')])] });
    const g = await logicGame([a], {
      watches: [{ id: 'quebra', when: 'Placar >= 1', actions: [set('NaoExiste', '1')] }],
    });
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    const log = g.events.find((e) => e.type === 'log' && /setVar/.test(e.message));
    expect(log && log.type === 'log' ? log.source : null).toEqual({ slide: 'demo.s1', site: 'chapter.watch:quebra' });
  });
});

describe('L02 m1a (b) — temporizadores no relógio do jogo', { timeout: 30_000 }, () => {
  it('"Após 1 s" dispara em 1.000 ms ± 1 quadro depois do fim da transição', async () => {
    const a = simpleSlide('demo.s1', { timers: [{ id: 't', afterMs: 1000, actions: [add('Hits', '1')] }] });
    const g = await logicGame([a]);
    await g.game.start();
    await g.sched.advance(32); // o relógio do slide começa no fim do `onEnter`
    const t0 = g.sched.time;
    await until(g, () => g.game.state.vars['Hits'] === 1, 3000, 4);
    expect(Math.abs(g.sched.time - t0 - 1000)).toBeLessThanOrEqual(17 + 32);
    await g.sched.advance(2000);
    expect(g.game.state.vars['Hits']).toBe(1);
  });

  it('pausa de 3 s no meio = +3 s (o relógio do jogo congela)', async () => {
    const a = simpleSlide('demo.s1', { timers: [{ id: 't', afterMs: 1000, actions: [add('Hits', '1')] }] });
    const g = await logicGame([a]);
    await g.game.start();
    await g.sched.advance(512, 16);
    g.game.pause();
    await g.sched.advance(3000, 50);
    expect(g.game.state.vars['Hits']).toBe(0);
    g.game.resume();
    await g.sched.advance(400, 16);
    expect(g.game.state.vars['Hits']).toBe(0);
    await g.sched.advance(200, 16);
    expect(g.game.state.vars['Hits']).toBe(1);
  });

  it('sair do slide CANCELA os temporizadores', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [goto('demo.s2')])],
      timers: [{ id: 't', afterMs: 1000, actions: [add('Hits', '1')] }],
    });
    const b = simpleSlide('demo.s2');
    const g = await logicGame([a, b]);
    await g.game.start();
    await g.sched.advance(500);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.sched.advance(2000);
    expect(g.game.state.vars['Hits']).toBe(0);
  });

  it('"A cada 200 ms" com `when`: só dispara com a condição verdadeira; a lista anterior dele não empilha', async () => {
    const a = simpleSlide('demo.s1', {
      timers: [
        { id: 'r', afterMs: 200, repeat: true, when: 'Placar < 3', actions: [add('Placar', '1')] },
        { id: 'lento', afterMs: 16, repeat: true, actions: [add('Hits', '1'), { do: 'wait', ms: 100 }] },
      ],
    });
    // modo dev: o "esperando" do temporizador (o painel F2) sai só nele
    const g = await logicGame([a], {}, { extra: { devMode: true } });
    await g.game.start();
    await g.sched.advance(2000, 16);
    expect(g.game.state.vars['Placar']).toBe(3);
    expect(g.game.stats().runningLists).toBeLessThanOrEqual(1);
    // ~2000 / (100 + 16) listas, nunca uma por quadro
    expect(g.game.state.vars['Hits']).toBeLessThan(25);
    expect(g.game.state.vars['Hits']).toBeGreaterThan(10);
    expect(triggers(g).some((e) => e.kind === 'timer' && e.id === 'r' && !e.fired && e.waiting === 'Placar < 3')).toBe(
      true,
    );
  });
});

describe('L02 m1a (c) — "Mostrar na sequência só quando…" e "Só deixar avançar quando…"', { timeout: 30_000 }, () => {
  it('`next` pula o slide com a condição falsa; `goto` ENTRA mesmo assim; a pré-carga não pede o pulado', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [{ do: 'next' }]), button('demo.s1/2', [goto('demo.s2')], { x: 300 })],
    });
    const b = simpleSlide('demo.s2', { showWhen: 'Ok', objects: [button('demo.s2/1', [{ do: 'next' }])] });
    const c = simpleSlide('demo.s3');
    const g = await logicGame([a, b, c]);
    const asked: string[][] = [];
    const prefetch = g.source.prefetch.bind(g.source);
    g.source.prefetch = (ids) => {
      asked.push([...ids]);
      return prefetch(ids);
    };
    await g.game.start();
    await g.sched.advance(32);
    // a cadeia de `next` pula o s2 (condição falsa) — ele só aparece como destino do `goto` do 2º botão
    expect(asked.at(-1)).toEqual(['demo.s3', 'demo.s2']);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s3');
    await g.game.goto('demo.s1');
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    // a condição muda: a sequência passa por ele
    await g.game.goto('demo.s1');
    g.game.setVar('Ok', true);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('`Advance.when` falsa num slide de fala: o toque NÃO avança (evento `trigger` com o que espera); verdadeira avança', async () => {
    const a = simpleSlide('demo.s1', {
      kind: 'dialogue',
      advance: { onClick: false, tapAnywhere: true, when: 'Placar >= 1' },
      objects: [button('demo.s1/1', [add('Placar', '1')], { ui: true })],
    });
    const b = simpleSlide('demo.s2');
    const g = await logicGame([a, b]);
    await g.game.start();
    await g.sched.advance(32);
    g.game.tap();
    await g.sched.advance(64);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.advance()).toBe('blocked');
    expect(triggers(g).at(-1)).toMatchObject({
      kind: 'advance',
      fired: false,
      waiting: 'Placar >= 1',
      now: { Placar: 0 },
    });
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('`Advance.when` falsa com `afterMs`: espera (1 aviso, sem travar calado) e avança quando ficar verdadeira', async () => {
    const a = simpleSlide('demo.s1', {
      advance: { onClick: false, afterMs: 300, when: 'Ok' },
      timers: [{ id: 'libera', afterMs: 1200, actions: [set('Ok', 'true')] }],
    });
    const b = simpleSlide('demo.s2');
    const g = await logicGame([a, b]);
    await g.game.start();
    await g.sched.advance(1000, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.errors().filter((m) => m.includes('Só deixar avançar quando'))).toHaveLength(1);
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
    expect(g.game.errors().filter((m) => m.includes('Só deixar avançar quando'))).toHaveLength(1);
  });
});

describe('L02 m1a — `slideTime()`', { timeout: 30_000 }, () => {
  it('0 durante a transição/antes de começar; conta no relógio do jogo; o rótulo com `slideTime()` muda a cada quadro', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [
        {
          id: 'demo.s1/1',
          name: 'tempo',
          kind: 'control',
          x: 0,
          y: 0,
          w: 200,
          h: 40,
          control: { type: 'label', text: '{floor(slideTime() / 100)}' },
        },
      ],
    });
    const g = await logicGame([a]);
    await g.game.start();
    const label = (): string => g.game.view?.get('demo.s1/1')?.el.textContent ?? '';
    await g.sched.advance(16);
    const first = Number(label());
    expect(first).toBeLessThanOrEqual(1);
    await g.sched.advance(500, 16);
    expect(Number(label())).toBeGreaterThanOrEqual(4);
    g.game.pause();
    const paused = label();
    await g.sched.advance(1000, 50);
    expect(label()).toBe(paused);
  });
});

describe('L02 m1b (e) — "Trocar imagem conforme…" com imagem inválida', { timeout: 30_000 }, () => {
  it('fica a imagem BASE e o registro sai 1× por objeto e valor (não a cada reavaliação)', async () => {
    const base = 'b0bddbff73a4d537';
    const img = {
      id: 'demo.s1/9',
      name: 'Mochila',
      kind: 'image',
      x: 300,
      y: 10,
      w: 100,
      h: 100,
      image: { asset: base },
      imageExpr: 'Nome',
    } as Slide['objects'][number];
    const g = await logicGame([simpleSlide('demo.s1', { objects: [img] })]);
    await g.game.start();
    await g.sched.advance(32);
    const src = (): string | null | undefined =>
      g.game.view?.get('demo.s1/9')?.el.querySelector('img')?.getAttribute('src');
    const warns = (): string[] => g.game.errors().filter((m) => m.includes('Trocar imagem conforme'));
    // `""` (o inicial) = a base, sem registro
    expect(src()).toBe(`/img/${base}.png`);
    expect(warns()).toEqual([]);
    // asset que não existe: a base continua e UM aviso, com a origem
    g.game.setVar('Nome', 'nao-existe');
    await g.sched.advance(200, 16);
    g.game.setVar('Placar', 1); // outra mudança reavalia o slide: sem repetir o aviso
    await g.sched.advance(32);
    expect(src()).toBe(`/img/${base}.png`);
    expect(warns()).toHaveLength(1);
    expect(warns()[0]).toMatch(/demo\.s1\/9.*"nao-existe".*imagem base/);
    const logs = g.events.filter((e) => e.type === 'log' && e.message.includes('Trocar imagem conforme'));
    expect(logs[0]).toMatchObject({ level: 'warn', source: { slide: 'demo.s1', site: 'object.imageExpr:demo.s1/9' } });
    // um valor válido e depois o MESMO inválido: nada novo; outro inválido (número): +1
    g.game.setVar('Nome', base);
    await g.sched.advance(32);
    g.game.setVar('Nome', 'nao-existe');
    await g.sched.advance(32);
    expect(warns()).toHaveLength(1);
    g.game.setVar('Nome', 'outro-que-nao-existe');
    await g.sched.advance(32);
    expect(warns()).toHaveLength(2);
    expect(src()).toBe(`/img/${base}.png`);
  });
});
