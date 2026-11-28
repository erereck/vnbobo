// @vitest-environment happy-dom
/**
 * API de módulos da F2b (aditiva) sobre o hospedeiro do navegador — dono: arquiteto dos minigames
 * (`docs/PLANO_F2.md`). `find`/`all`/`children`, filhos de clone, toques (`taps`/`tapped`), brilho,
 * destaque e recorte (desfeitos na limpeza), `elapsed` e animações no relógio do JOGO, `ui.toast`,
 * disposição dos controles, `Slide.challenge.module` (mesma semântica da ação `challenge`), módulo do
 * `pauseSlide` na sobreposição (sem checkpoint, fora do modo história) e o toque `unsupported`
 * entregue ao módulo. Projetos sintéticos (nada de conteúdo real).
 */
import type { Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { clipInsetCss, defineModule, type GameModule, type ModuleContext, type ObjectApi } from '../src/index.ts';
import { button, clone, makeGame, simpleSlide, syntheticProject, until, type TestGame } from './dom-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
});
async function track(p: Promise<TestGame>): Promise<TestGame> {
  const g = await p;
  games.push(g);
  return g;
}

function group(id: string, name: string, x: number, y: number, children: Slide['objects']): Slide['objects'][number] {
  return { id, name, kind: 'group', x, y, w: 200, h: 100, children } as unknown as Slide['objects'][number];
}

/** Jogo com um slide de módulo + um slide de destino; devolve o ctx capturado no `onEnter`. */
async function withModule(
  objects: Slide['objects'],
  body: Partial<GameModule> = {},
  extra: { declare?: string[] } = {},
): Promise<{ g: TestGame; ctx: () => ModuleContext }> {
  let captured: ModuleContext | null = null;
  const mod = defineModule({
    id: 'battle',
    ...body,
    onEnter(c) {
      captured = c;
      return body.onEnter?.(c);
    },
  });
  const a = simpleSlide('demo.s1', {
    objects,
    module: { module: 'battle', onWin: [{ do: 'goto', slide: 'demo.s2' }], onLose: [] },
  });
  const slides = [a, simpleSlide('demo.s2')];
  const p = syntheticProject(slides);
  if (extra.declare) p.modules = extra.declare.map((id) => ({ id, entry: `builtin:${id}` }));
  const g = await track(makeGame({ project: p, slides, modules: [mod] }));
  await g.game.start();
  await g.sched.advance(32);
  return {
    g,
    ctx: () => {
      if (!captured) throw new Error('módulo não começou');
      return captured;
    },
  };
}

describe('objetos: find, all, children e filhos de clone', () => {
  it('find devolve null; all casa por nome exato ou RegExp, com filhos e clones', async () => {
    const objs = [
      button('demo.s1/1', [], { name: '!', x: 0, y: 0 }),
      button('demo.s1/2', [], { name: '!', x: 100, y: 0 }),
      button('demo.s1/3', [], { name: '#', x: 200, y: 0 }),
      group('demo.s1/4', 'Cano', 300, 0, [
        button('demo.s1/5', [], { name: '$1', x: 0, y: 0 }),
        button('demo.s1/6', [], { name: 'Coin', x: 0, y: 60 }),
      ]),
    ];
    const { ctx } = await withModule(objs);
    const c = ctx();
    expect(c.find('nada')).toBeNull();
    expect(() => c.obj('nada')).toThrow('objeto "nada" não existe neste slide'); // F6 (L02): a mensagem pt-BR do Console
    expect(c.all('!').map((o) => o.id)).toEqual(['demo.s1/1', 'demo.s1/2']);
    expect(c.all(/^\$\d+$/).map((o) => o.id)).toEqual(['demo.s1/5']);
    expect(c.all().length).toBe(6);
    const copy = c.obj('Cano').clone({ tag: 'cano', x: 500 });
    expect(c.all('Cano').length).toBe(2);
    expect(c.all('Cano')[1]).toBe(copy);
  });

  it('children/child de um CLONE são os filhos da cópia: caixa com o deslocamento da cópia, visibilidade própria', async () => {
    const objs = [
      group('demo.s1/4', 'Cano', 300, 20, [
        button('demo.s1/5', [], { name: '$1', x: 0, y: 0 }),
        button('demo.s1/6', [], { name: 'Coin', x: 0, y: 60 }),
      ]),
    ];
    const { g, ctx } = await withModule(objs);
    const c = ctx();
    const tmpl = c.obj('Cano');
    expect(tmpl.children().map((o) => o.name)).toEqual(['$1', 'Coin']);
    const copy = tmpl.clone({ tag: 'cano' });
    // a cópia nasce no lugar do molde
    expect(copy.bounds()).toEqual(tmpl.bounds());
    copy.x = tmpl.x - 120;
    const coin = copy.child('Coin') as ObjectApi;
    expect(coin).not.toBeNull();
    expect(coin).toBe(copy.child('Coin'));
    const tb = (tmpl.child('Coin') as ObjectApi).bounds();
    expect(coin.bounds()).toEqual({ ...tb, x: tb.x - 120 });
    // esconder a moeda da CÓPIA não mexe na do molde
    coin.visible = false;
    expect(coin.visible).toBe(false);
    expect((tmpl.child('Coin') as ObjectApi).visible).toBe(true);
    const copyEl = g.host.querySelector('[data-nv-tag="cano"]') as HTMLElement;
    expect((copyEl.querySelector('[data-nv-id="demo.s1/6"]') as HTMLElement).style.visibility).toBe('hidden');
    // colisão com o filho da cópia usa a caixa deslocada
    expect(c.overlaps(coin, copy)).toBe(true);
  });

  it('clone de molde que o módulo MOVEU nasce na posição atual, sem somar o deslocamento duas vezes', async () => {
    const { g, ctx } = await withModule([button('demo.s1/1', [], { name: 'Vó', x: 50, y: 50 })]);
    const c = ctx();
    const v = c.obj('Vó');
    v.x = 150;
    const copy = v.clone({ tag: 'velha' });
    expect(copy.x).toBe(150);
    const el = g.host.querySelector('[data-nv-tag="velha"]') as HTMLElement;
    // a cópia parte da pose base (sem a translação do molde no `transform`) + a própria translação
    expect(el.style.translate).toBe('100px 0px');
    expect(el.style.transform).not.toContain('translate(100');
    copy.x += 10;
    expect(copy.x).toBe(160);
    expect(v.x).toBe(150);
  });
});

describe('entrada: toques', () => {
  it('taps() traz os toques terminados do quadro; tapped() testa a caixa atual do objeto visível', async () => {
    const seen: { taps: number; hit: boolean; hidden: boolean }[] = [];
    const objs = [
      button('demo.s1/1', [], { name: 'Carta1', x: 100, y: 100, w: 50, h: 80, on: undefined }),
      button('demo.s1/2', [], { name: 'Oculta', x: 100, y: 100, w: 50, h: 80, hidden: true, on: undefined }),
    ];
    const { g } = await withModule(objs, {
      onTick(c) {
        const t = c.input.taps();
        if (t.length)
          seen.push({ taps: t.length, hit: c.input.tapped(c.obj('Carta1')), hidden: c.input.tapped(c.obj('Oculta')) });
      },
    });
    g.game.input({ type: 'pointer', sample: { x: 120, y: 150, down: true, touch: true }, t: 0 });
    g.game.input({ type: 'pointer', sample: { x: 120, y: 150, down: false, touch: true }, t: 0 });
    g.game.input({ type: 'click', object: null, t: 0 });
    await g.sched.advance(32);
    g.game.input({ type: 'pointer', sample: { x: 600, y: 400, down: false, touch: false }, t: 0 });
    g.game.input({ type: 'click', object: null, t: 0 });
    await g.sched.advance(32);
    expect(seen).toEqual([
      { taps: 1, hit: true, hidden: false },
      { taps: 1, hit: false, hidden: false },
    ]);
  });

  it('pointer() informa toque × mouse', async () => {
    const pts: (boolean | undefined)[] = [];
    const { g } = await withModule([], {
      onTick(c) {
        const p = c.input.pointer();
        if (p) pts.push(p.touch);
      },
    });
    g.game.input({ type: 'pointer', sample: { x: 1, y: 2, down: true, touch: true }, t: 0 });
    await g.sched.advance(16);
    expect(pts.at(-1)).toBe(true);
  });

  it('toque em objeto com ações só `unsupported` vai para o módulo (sem aviso); sem módulo rodando, o aviso continua', async () => {
    const unsupported: Slide['onEnter'] = [
      { do: 'unsupported', macro: 'EscolherCarta', reason: 'interface do módulo' },
    ];
    const { g, ctx } = await withModule([button('demo.s1/1', unsupported, { name: 'Carta1' })]);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    expect(g.messages).toEqual([]);
    expect(g.events.some((e) => e.type === 'message')).toBe(false);
    // o módulo termina: o mesmo toque volta a avisar "Disponível numa próxima versão."
    ctx().go.lose();
    await g.sched.advance(32);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    expect(g.messages.length).toBe(1);
  });
});

describe('aparência: brilho, destaque e recorte (desfeitos na limpeza)', () => {
  it('brightness + highlight viram filtro; setClip vira clip-path; tudo some quando o módulo termina', async () => {
    const { g, ctx } = await withModule([button('demo.s1/1', [], { name: 'IniMagem' })]);
    const c = ctx();
    const o = c.obj('IniMagem');
    const el = g.host.querySelector('[data-nv-id="demo.s1/1"]') as HTMLElement;
    o.brightness = 0.5;
    o.highlight('#007AE5');
    expect(el.style.filter).toContain('brightness(0.5)');
    expect(el.style.filter).toContain('drop-shadow(0 0 4px #007AE5)');
    o.highlight('azul'); // cor inválida = sem destaque
    expect(el.style.filter).toBe('brightness(0.5)');
    o.setClip({ right: 0.25 });
    expect(el.style.clipPath).toBe('inset(0% 25% 0% 0%)');
    c.go.win();
    await until(g, () => g.game.slide?.id === 'demo.s2');
    // o elemento antigo já saiu com o slide; a limpeza roda antes (testada pelo estilo no fim do módulo)
    expect(el.style.filter).toBe('');
    expect(el.style.clipPath).toBe('');
  });

  it('clipInsetCss limita as frações e arredonda', () => {
    expect(clipInsetCss(null)).toBeNull();
    expect(clipInsetCss({ right: 1.5, left: -1, top: 0.123456 })).toBe('inset(12.35% 100% 0% 0%)');
    expect(clipInsetCss({ bottom: Number.NaN })).toBe('inset(0% 0% 0% 0%)');
  });
});

describe('tempo e interface', () => {
  it('elapsed, fadeOut e moveTo andam no relógio do JOGO (a pausa congela) e completam ao terminar', async () => {
    let done = 0;
    const { g, ctx } = await withModule([button('demo.s1/1', [], { name: 'Explo', x: 0, y: 0 })]);
    const c = ctx();
    const o = c.obj('Explo');
    void o.fadeOut(1).then(() => done++);
    void o.moveTo({ x: 100, y: 0 }, 1).then(() => done++);
    await g.sched.advance(500);
    expect(c.elapsed()).toBeGreaterThan(0.45);
    expect(c.elapsed()).toBeLessThan(0.6);
    expect(o.opacity).toBeGreaterThan(0.4);
    expect(o.opacity).toBeLessThan(0.6);
    g.game.pause();
    await g.sched.advance(2000);
    const frozen = c.elapsed();
    expect(frozen).toBeLessThan(0.6);
    expect(done).toBe(0);
    g.game.resume();
    await g.sched.advance(700);
    expect(done).toBe(2);
    expect(o.opacity).toBe(0);
    expect(o.x).toBe(100);
    // animação pendente quando o módulo termina: resolve (ninguém fica preso)
    void o.moveTo({ x: 0, y: 0 }, 10).then(() => done++);
    c.go.win();
    await until(g, () => done === 3, 500);
  });

  it('ui.toast vira mensagem curta do jogo; controls passa a disposição e é retirado no fim', async () => {
    const calls: { spec: Readonly<Record<string, string>> | null; layout?: string | undefined }[] = [];
    const toasts: string[] = [];
    let ctx: ModuleContext | null = null;
    const mod = defineModule({
      id: 'battle',
      onEnter(c) {
        ctx = c;
        c.controls({ up: '↑', down: '↓', confirm: 'Fogo' }, { layout: 'split' });
        c.ui.toast('Aviso de teste');
      },
    });
    const a = simpleSlide('demo.s1', { module: { module: 'battle', onWin: [{ do: 'goto', slide: 'demo.s2' }] } });
    const slides = [a, simpleSlide('demo.s2')];
    const g = await track(
      makeGame({
        project: syntheticProject(slides),
        slides,
        modules: [mod],
        ui: {
          message: (text, style) => {
            if (style === 'toast') toasts.push(text);
            return Promise.resolve();
          },
          controls: (spec, _press, opts) => calls.push({ spec, layout: opts?.layout }),
        },
      }),
    );
    await g.game.start();
    await g.sched.advance(32);
    expect(toasts).toEqual(['Aviso de teste']);
    expect(g.events.some((e) => e.type === 'message' && e.style === 'toast')).toBe(true);
    expect(calls).toEqual([{ spec: { up: '↑', down: '↓', confirm: 'Fogo' }, layout: 'split' }]);
    (ctx as unknown as ModuleContext).go.win();
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(calls.at(-1)).toEqual({ spec: null, layout: undefined });
  });
});

describe('falhas do módulo', () => {
  it('erro no onEnter/onTick vai para os ERROS do jogo (registrado e ignorado: o jogo não trava)', async () => {
    let ticks = 0;
    const { g } = await withModule([], {
      onTick() {
        ticks++;
        if (ticks === 2) throw new Error('quebrou no quadro');
      },
    });
    await g.sched.advance(64);
    expect(g.game.errors().some((e) => e.startsWith('error:') && e.includes('onTick do módulo falhou'))).toBe(true);
    expect(ticks).toBeGreaterThan(2);
    const bad = defineModule({
      id: 'battle',
      onEnter() {
        throw new Error('sem objetos');
      },
    });
    const a = simpleSlide('demo.s1', { module: { module: 'battle', onWin: [], onLose: [] } });
    const g2 = await track(makeGame({ project: syntheticProject([a]), slides: [a], modules: [bad] }));
    await g2.game.start();
    await g2.sched.advance(32);
    expect(g2.game.errors().some((e) => e.includes('onEnter do módulo falhou') && e.includes('sem objetos'))).toBe(
      true,
    );
  });
});

describe('modo dev', () => {
  it('devWinModule (cheat U oficial): só no modo dev; chama devWin e o resultado `win` roda', async () => {
    const seen: string[] = [];
    const mod = defineModule({
      id: 'battle',
      devWin() {
        seen.push('devWin');
      },
    });
    const a = simpleSlide('demo.s1', { module: { module: 'battle', onWin: [{ do: 'goto', slide: 'demo.s2' }] } });
    const slides = [a, simpleSlide('demo.s2')];
    const off = await track(makeGame({ project: syntheticProject(slides), slides, modules: [mod] }));
    await off.game.start();
    await off.sched.advance(32);
    expect(off.game.devWinModule()).toBe(false);
    const on = await track(
      makeGame({
        project: syntheticProject(clone(slides)),
        slides: clone(slides),
        modules: [mod],
        extra: { devMode: true },
      }),
    );
    await on.game.start();
    await on.sched.advance(32);
    expect(on.game.devWinModule()).toBe(true);
    await until(on, () => on.game.slide?.id === 'demo.s2');
    expect(seen).toEqual(['devWin']);
    expect(on.game.devWinModule()).toBe(false);
  });
});

describe('onde o módulo roda', () => {
  it('Slide.challenge com `module` registrado roda o módulo (mesma semântica da ação challenge); modo história → cartão', async () => {
    const entered: string[] = [];
    const mod = defineModule({
      id: 'battle',
      onEnter(c) {
        entered.push(String(c.params['enemy']));
        c.after(0.2, () => c.go.win());
      },
    });
    const a = simpleSlide('demo.s1', {
      challenge: {
        title: 'Batalha',
        module: 'battle',
        params: { enemy: 'Inimigo X' },
        onWin: [{ do: 'goto', slide: 'demo.s2' }],
        onLose: [{ do: 'goto', slide: 'demo.s3' }],
      },
    });
    const slides = [a, simpleSlide('demo.s2'), simpleSlide('demo.s3')];
    const cards: string[] = [];
    const ui = {
      challenge: (card: { title: string }) => {
        cards.push(card.title);
        return Promise.resolve('lose' as const);
      },
    };
    const g = await track(makeGame({ project: syntheticProject(slides), slides, modules: [mod], ui }));
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(entered).toEqual(['Inimigo X']);
    expect(cards).toEqual([]);
    expect(g.game.state.checkpoint?.slideId).toBe('demo.s1');

    // modo história: cartão (perder → onLose)
    const p2 = syntheticProject(clone(slides));
    p2.player.storyMode = true;
    const g2 = await track(makeGame({ project: p2, slides: clone(slides), modules: [mod], ui }));
    await g2.game.start();
    await until(g2, () => g2.game.slide?.id === 'demo.s3');
    expect(cards).toEqual(['Batalha']);
    expect(entered).toEqual(['Inimigo X']);

    // não registrado: cartão
    const g3 = await track(makeGame({ project: syntheticProject(clone(slides)), slides: clone(slides), ui }));
    await g3.game.start();
    await until(g3, () => g3.game.slide?.id === 'demo.s3');
    expect(cards).toEqual(['Batalha', 'Batalha']);
  });

  it('Slide.module do pauseSlide roda na SOBREPOSIÇÃO: sem checkpoint, mesmo no modo história; o resultado roda na pausa', async () => {
    const log: string[] = [];
    let deck: ModuleContext | null = null;
    const deckMod = defineModule({
      id: 'deck',
      onEnter(c) {
        deck = c;
        log.push(`deck:${String(c.vars.get('money'))}`);
        c.vars.set('money', 7);
      },
      onExit() {
        log.push('deck:exit');
      },
    });
    const a = simpleSlide('demo.s1');
    const ps = simpleSlide('demo.s9', {
      hidden: true,
      objects: [button('demo.s9/1', [{ do: 'resume' }])],
      module: { module: 'deck', onWin: [{ do: 'resume' }] },
    });
    const slides = [a, ps];
    const p = syntheticProject(slides);
    p.player.storyMode = true;
    p.modules = [{ id: 'deck', entry: 'builtin:deck' }];
    (p.chapters[0] as { pauseSlide?: string }).pauseSlide = 'demo.s9';
    const g = await track(makeGame({ project: p, slides, modules: [deckMod] }));
    await g.game.start();
    await g.sched.advance(32);
    const cp = g.game.state.checkpoint;
    g.game.pause();
    await until(g, () => log.length > 0);
    expect(log).toEqual(['deck:50']);
    expect(g.game.state.vars['money']).toBe(7);
    expect(g.game.state.checkpoint).toEqual(cp);
    // o resultado (`resume`) fecha a pausa; o módulo sai com a sobreposição
    (deck as unknown as ModuleContext).go.win();
    await until(g, () => !g.game.paused);
    expect(log).toEqual(['deck:50', 'deck:exit']);
    expect(g.game.slide?.id).toBe('demo.s1');

    // fechar a pausa por fora descarta o módulo (sem resultado)
    g.game.pause();
    await until(g, () => log.length === 3);
    g.game.resume();
    await g.sched.advance(32);
    expect(log).toEqual(['deck:50', 'deck:exit', 'deck:7', 'deck:exit']);

    // resultado com nome fora de `outcomes` = `onLose` e fica REGISTRADO (mesma regra do slide)
    ps.module = { module: 'deck', onWin: [], onLose: [{ do: 'resume' }] };
    const g2 = await track(makeGame({ project: p, slides, modules: [deckMod] }));
    await g2.game.start();
    await g2.sched.advance(32);
    g2.game.pause();
    await until(g2, () => log.length === 5);
    (deck as unknown as ModuleContext).go.end('fugiu');
    await until(g2, () => !g2.game.paused);
    expect(g2.game.errors().some((e) => e.startsWith('warn:') && e.includes('"fugiu" na pausa'))).toBe(true);
  });
});

// Pedido 6 da G1 (W5): o toque/clique no ⏵ do `pauseSlide` que FECHA a pausa não chega ao módulo do SLIDE (`taps()`),
// seja a pausa aberta entre quadros (❚❚ do player = `game.pause()`) ou por TECLA dentro de um quadro (Esc/P = ação
// `pause`). O toque seguinte, sim. Sem o `pausedAtStart` do `frame`, os dois casos veem o toque do ⏵ (conferido).
describe('o toque que FECHA a pausa não chega ao módulo do slide (pedido 6 da G1)', () => {
  async function setup(): Promise<{ g: TestGame; taps: number[] }> {
    const taps: number[] = [];
    const mod = defineModule({
      id: 'battle',
      onTick(c) {
        if (c.input.taps().length) taps.push(c.input.taps().length);
      },
    });
    const a = simpleSlide('demo.s1', {
      objects: [
        button('demo.s1/1', [], { name: 'Overlay', x: 0, y: 0, w: 960, h: 540, on: undefined }),
      ] as Slide['objects'],
      module: { module: 'battle', onWin: [], onLose: [] },
    });
    const ps = simpleSlide('demo.s9', {
      hidden: true,
      objects: [
        button('demo.s9/1', [{ do: 'resume' }], { name: 'Despausar', x: 32, y: 29, w: 42, h: 42 }),
      ] as Slide['objects'],
    });
    const slides = [a, ps];
    const p = syntheticProject(slides);
    p.modules = [{ id: 'battle', entry: 'builtin:battle' }];
    (p.chapters[0] as { pauseSlide?: string }).pauseSlide = 'demo.s9';
    const g = await track(makeGame({ project: p, slides, modules: [mod] }));
    await g.game.start();
    await g.sched.advance(48);
    return { g, taps };
  }
  const clickResume = (g: TestGame): void => {
    g.game.input({ type: 'pointer', sample: { x: 50, y: 50, down: true, touch: false }, t: 0 });
    g.game.input({ type: 'pointer', sample: { x: 50, y: 50, down: false, touch: false }, t: 0 });
    g.game.input({ type: 'click', object: 'demo.s9/1', t: 0 });
  };
  const tapOverlay = (g: TestGame): void => {
    g.game.input({ type: 'pointer', sample: { x: 480, y: 270, down: true, touch: true }, t: 0 });
    g.game.input({ type: 'pointer', sample: { x: 480, y: 270, down: false, touch: true }, t: 0 });
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
  };

  it('pausa aberta entre quadros (❚❚ do player) + clique no ⏵', async () => {
    const { g, taps } = await setup();
    g.game.pause();
    await g.sched.advance(200);
    expect(g.game.paused).toBe(true);
    clickResume(g);
    await until(g, () => !g.game.paused);
    await g.sched.advance(64);
    expect(taps).toEqual([]);
    tapOverlay(g);
    await g.sched.advance(32);
    expect(taps).toEqual([1]);
  });

  it('pausa aberta por TECLA (Esc/P, dentro de um quadro) + clique no ⏵', async () => {
    const { g, taps } = await setup();
    g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
    await g.sched.advance(16);
    g.game.input({ type: 'action', action: 'pause', down: false, t: 0 });
    await g.sched.advance(200);
    expect(g.game.paused).toBe(true);
    clickResume(g);
    await until(g, () => !g.game.paused);
    await g.sched.advance(64);
    expect(taps).toEqual([]);
    tapOverlay(g);
    await g.sched.advance(32);
    expect(taps).toEqual([1]);
  });
});
