// @vitest-environment happy-dom
/**
 * Ciclo do jogo no navegador (`createGame`) — dono: T10 PLAYER. happy-dom; relógio do jogo
 * manual (`manualScheduler`), áudio falso e saves em memória (IndexedDB/Web Audio reais só no
 * Edge, nos testes do player).
 */
import { autosaveSlot, type Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameStartError, defineModule, type SlideSource } from '../src/index.ts';
import {
  FIXTURE,
  button,
  clone,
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
async function track(p: Promise<TestGame>): Promise<TestGame> {
  const g = await p;
  games.push(g);
  return g;
}

describe('fixture minimal: do título ao fim', () => {
  it('título → Começar → fala (typewriter: 1º toque completa, 2º avança) → fim → endShow volta ao título', async () => {
    const g = await track(makeGame());
    await g.game.start();
    expect(g.game.slide?.id).toBe('demo.s256');
    expect(g.game.state.history).toEqual(['demo.s256']);
    // título (system): sem autosave
    expect(await g.storage.read(autosaveSlot('demo'))).toBeNull();

    g.game.input({ type: 'click', object: 'demo.s256/3', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s257');
    expect(g.game.state.vars['seenIntro']).toBe(true);
    // entrada no slide de fala: instantâneo + autosave (via goto, dialogue)
    await g.game.flush();
    const auto = await g.storage.read(autosaveSlot('demo'));
    expect(auto?.slideId).toBe('demo.s257');
    expect(auto?.onEnterApplied).toBe(false);

    // typewriter em andamento: o 1º toque completa, não avança
    await g.sched.advance(50);
    const letters = g.game.view?.get('demo.s257/5')?.textParts()?.letters ?? [];
    expect(letters.length).toBeGreaterThan(10);
    const last = letters[letters.length - 1] as HTMLElement;
    expect(last.style.visibility).toBe('hidden');
    g.game.tap();
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('demo.s257');
    expect(last.style.visibility).not.toBe('hidden');
    // 2º toque: tapActions (next) pula o oculto s258
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'demo.s259');
    expect(g.messages).toEqual(['Você tem 50 C.']);
    // auto-avanço depois de 3 s → fim do capítulo → endShow → título (capítulo do project.start)
    await until(g, () => g.game.halted, 5000);
    expect(g.events.some((e) => e.type === 'endShow')).toBe(true);
    // a navegação do onExit (endShow) é ignorada com aviso
    expect(g.game.errors().some((m) => m.includes('onExit'))).toBe(true);
    expect(g.game.state.visited).toEqual(['demo.s256', 'demo.s257', 'demo.s259']);
  });

  it('?slide= direto no desafio: módulo não registrado → cartão; pular = vencer (recompensa nas ações)', async () => {
    const cards: string[] = [];
    const g = await track(
      makeGame({
        ui: {
          challenge: (c) => {
            cards.push(c.title);
            return Promise.resolve('skip');
          },
          message: () => Promise.resolve(),
        },
      }),
    );
    await g.game.start({ slide: 'demo.s258' });
    await until(g, () => g.game.slide?.id === 'demo.s259');
    expect(cards).toEqual(['Batalha de teste']);
    expect(g.game.state.vars['money']).toBe(250);
    expect(g.game.state.vars['cards']).toEqual(['CartaA']);
    // checkpoint implícito na entrada do desafio
    expect(g.game.state.checkpoint?.slideId).toBe('demo.s258');
    // onEnter de s259: money >= 200 && CartaA → save auto (instantâneo de ENTRADA)
    await g.sched.advance(32);
    const auto = await g.storage.read('auto');
    expect(auto?.slideId).toBe('demo.s259');
    expect(auto?.onEnterApplied).toBe(false);
  });
});

describe('ciclo normativo', () => {
  it('onExit roda ANTES de montar o slide novo (o mundo mudado vale para ele)', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [{ do: 'goto', slide: 'demo.s2' }])],
      onExit: [{ do: 'hide', targets: ['demo.s2/9'] }],
    });
    const b = simpleSlide('demo.s2', { objects: [button('demo.s2/9', [])] });
    const g = await track(makeGame({ project: syntheticProject([a, b]), slides: [a, b] }));
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    const el = g.game.view?.get('demo.s2/9')?.el as HTMLElement;
    expect(el.style.visibility).toBe('hidden');
    expect(g.game.state.world.objects['demo.s2/9']?.visible).toBe(false);
  });

  it('save manual (onEnterApplied) não reaplica o onEnter ao carregar; autosave reaplica uma vez', async () => {
    const a = simpleSlide('demo.s1', {
      kind: 'dialogue',
      onEnter: [{ do: 'setVar', name: 'money', op: 'add', value: '10' }],
    });
    const p = syntheticProject([a]);
    const g = await track(makeGame({ project: p, slides: [a] }));
    await g.game.start();
    await g.sched.advance(32);
    expect(g.game.state.vars['money']).toBe(60);
    await g.game.save('1');
    await g.game.flush();
    // o autosave da entrada (instantâneo de ENTRADA, money 50) guardado no slot 2
    const entry = await g.storage.read(autosaveSlot('demo'));
    expect(entry).toMatchObject({ onEnterApplied: false, vars: { money: 50 } });
    await g.storage.write({ ...(entry as NonNullable<typeof entry>), slotId: '2' });
    // carregar o manual: o onEnter NÃO roda de novo
    await g.game.request({ kind: 'load', slot: '1' });
    await g.sched.advance(32);
    expect(g.game.state.vars['money']).toBe(60);
    // W15 (pedido 6 da L11): o autosave passa a ser o save carregado, como ele é (manual: `onEnterApplied`)
    await g.game.flush();
    expect(await g.storage.read(autosaveSlot('demo'))).toMatchObject({ onEnterApplied: true, vars: { money: 60 } });
    // carregar um instantâneo de ENTRADA (money 50): o onEnter roda uma vez
    await g.game.request({ kind: 'load', slot: '2' });
    await g.sched.advance(32);
    expect(g.game.state.vars['money']).toBe(60);
    // … e o autosave volta a ser um instantâneo de entrada (continuar = o onEnter uma vez, sem dobrar)
    await g.game.flush();
    const auto = await g.storage.read(autosaveSlot('demo'));
    expect(auto).toMatchObject({ onEnterApplied: false, vars: { money: 50 } });
    await g.game.request({ kind: 'load', slot: autosaveSlot('demo') });
    await g.sched.advance(32);
    expect(g.game.state.vars['money']).toBe(60);
  });

  it('afterMs conta do fim da transição; grupos click pendentes disparam antes de sair; saída = next', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/2', [])],
      advance: { onClick: false, afterMs: 1000 },
      timeline: {
        main: [
          {
            trigger: 'click',
            effects: [
              {
                target: { object: 'demo.s1/2' },
                class: 'entr',
                start: 'click',
                delay: 0,
                behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
              },
            ],
          },
        ],
      },
    } as Partial<Slide>);
    const b = simpleSlide('demo.s2');
    const g = await track(makeGame({ project: syntheticProject([a, b]), slides: [a, b] }));
    await g.game.start();
    const el = g.game.view?.get('demo.s1/2')?.el as HTMLElement;
    expect(el.style.visibility).toBe('hidden');
    await g.sched.advance(900);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(el.style.visibility).toBe('hidden');
    // 1º passo terminou: o grupo click dispara (novo passo de 1 s), depois sai
    await g.sched.advance(200);
    expect(el.style.visibility).not.toBe('hidden');
    expect(g.game.slide?.id).toBe('demo.s1');
    await until(g, () => g.game.slide?.id === 'demo.s2', 2000);
  });

  it('pausa = sobreposição (pauseSlide) fora do histórico; congela o relógio; navegação lá dentro fecha e navega do slide de baixo', async () => {
    const a = simpleSlide('demo.s1', { advance: { onClick: false, afterMs: 500 } });
    const b = simpleSlide('demo.s2');
    const c = simpleSlide('demo.s3');
    const ps = simpleSlide('demo.s9', {
      hidden: true,
      advance: { onClick: false, afterMs: 0, tapAnywhere: true },
      objects: [button('demo.s9/1', [{ do: 'resume' }]), button('demo.s9/2', [{ do: 'next' }], { x: 300 })],
      onEnter: [{ do: 'setVar', name: 'money', op: 'add', value: '1' }],
    });
    const p = syntheticProject([a, b, c, ps]);
    (p.chapters[0] as { pauseSlide?: string }).pauseSlide = 'demo.s9';
    const g = await track(makeGame({ project: p, slides: [a, b, c, ps] }));
    await g.game.start();
    await g.sched.advance(200);
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'demo.s9');
    expect(g.game.stats().mountedViews).toBe(2);
    expect(g.game.state.vars['money']).toBe(51);
    // relógio congelado: o afterMs de s1 não dispara; o avanço do pauseSlide não roda
    await g.sched.advance(1500);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.paused).toBe(true);
    // resume não reinicia: faltam ~300 ms do passo de s1
    g.game.input({ type: 'click', object: 'demo.s9/1', t: 0 });
    await g.sched.advance(48);
    expect(g.game.paused).toBe(false);
    expect(g.game.stats().mountedViews).toBe(1);
    await g.sched.advance(200);
    expect(g.game.slide?.id).toBe('demo.s1');
    await until(g, () => g.game.slide?.id === 'demo.s2', 400);
    // navegação dentro da pausa: `next` a partir do slide de BAIXO (s2 → s3); pausa fora do histórico
    g.game.pause();
    await until(g, () => g.game.view?.slide.id === 'demo.s9');
    g.game.input({ type: 'click', object: 'demo.s9/2', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s3');
    expect(g.game.paused).toBe(false);
    expect(g.game.state.history).toEqual(['demo.s1', 'demo.s2', 'demo.s3']);
  });

  it('pausa nativa (sem pauseSlide) congela e emite o menu; Esc/pause alterna', async () => {
    const a = simpleSlide('demo.s1', { advance: { onClick: false, afterMs: 300 } });
    const b = simpleSlide('demo.s2');
    const g = await track(makeGame({ project: syntheticProject([a, b]), slides: [a, b] }));
    await g.game.start();
    g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
    await g.sched.advance(16);
    expect(g.game.paused).toBe(true);
    expect(g.events.some((e) => e.type === 'menu' && e.menu === 'pause')).toBe(true);
    await g.sched.advance(1000);
    expect(g.game.slide?.id).toBe('demo.s1');
    g.game.input({ type: 'action', action: 'pause', down: false, t: 0 });
    g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
    await g.sched.advance(16);
    expect(g.game.paused).toBe(false);
    await until(g, () => g.game.slide?.id === 'demo.s2', 600);
  });

  // V08 (4) (W13 onda 2): o clique durante a transição de entrada a COMPLETA na hora (antes: só era ignorado) e
  // continua sem contar para o slide novo — o `next` do botão de s2 não roda; a pausa fica na fila e abre depois
  it('entrada durante a transição não conta para o slide novo (o toque a completa); a pausa fica na fila e abre depois', async () => {
    const a = simpleSlide('demo.s1', { objects: [button('demo.s1/1', [{ do: 'next' }])] });
    const b = simpleSlide('demo.s2', {
      transition: { type: 'fade', ms: 300 },
      objects: [button('demo.s2/1', [{ do: 'next' }])],
    });
    const c = simpleSlide('demo.s3');
    const g = await track(
      makeGame({ project: syntheticProject([a, b, c]), slides: [a, b, c], extra: { skipTransitions: false } }),
    );
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(16);
    // transição real (rAF do happy-dom): durante ela, clique e pausa
    await new Promise((r) => setTimeout(r, 60));
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
    await g.sched.advance(16);
    await new Promise((r) => setTimeout(r, 400));
    await g.sched.advance(32);
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(g.game.paused).toBe(true);
  });

  it('tapAnywhere: só objetos ui recebem clique (no jogo, toque fora = qualquer lugar); confirm = toque', async () => {
    const a = simpleSlide('demo.s1', {
      advance: { onClick: false, tapAnywhere: true, tapActions: [{ do: 'goto', slide: 'demo.s3' }] },
      objects: [button('demo.s1/1', [{ do: 'goto', slide: 'demo.s2' }], { ui: true })],
    });
    const b = simpleSlide('demo.s2');
    const c = simpleSlide('demo.s3');
    const g = await track(makeGame({ project: syntheticProject([a, b, c]), slides: [a, b, c] }));
    await g.game.start();
    await g.sched.advance(16);
    g.game.input({ type: 'action', action: 'confirm', down: true, t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s3');
    // o botão ui navega pela própria ação
    await g.game.request({ kind: 'slide', slide: 'demo.s1', via: 'goto' });
    await g.sched.advance(16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('módulo registrado roda e termina com resultado nomeado; storyMode → cartão', async () => {
    const seen: string[] = [];
    const mod = defineModule({
      id: 'battle',
      onEnter(ctx) {
        seen.push(`enter:${String(ctx.params['n'])}`);
        ctx.after(0.5, () => ctx.go.end('fugiu'));
      },
    });
    const a = simpleSlide('demo.s1', {
      module: {
        module: 'battle',
        params: { n: 3 },
        onWin: [{ do: 'goto', slide: 'demo.s2' }],
        onLose: [{ do: 'goto', slide: 'demo.s3' }],
        outcomes: {
          fugiu: [
            { do: 'setVar', name: 'money', op: 'set', value: '1' },
            { do: 'goto', slide: 'demo.s4' },
          ],
        },
      },
    });
    const slides = [a, simpleSlide('demo.s2'), simpleSlide('demo.s3'), simpleSlide('demo.s4')];
    const g = await track(makeGame({ project: syntheticProject(slides), slides, modules: [mod] }));
    await g.game.start();
    await g.sched.advance(100);
    expect(seen).toEqual(['enter:3']);
    expect(g.game.state.checkpoint?.slideId).toBe('demo.s1');
    // a pausa congela os timers do módulo
    g.game.pause();
    await g.sched.advance(1000);
    expect(g.game.slide?.id).toBe('demo.s1');
    g.game.resume();
    await until(g, () => g.game.slide?.id === 'demo.s4', 1000);
    expect(g.game.state.vars['money']).toBe(1);

    // modo história: mesmo registrado, vira cartão (perder → onLose)
    const cards: string[] = [];
    const p2 = syntheticProject(clone(slides));
    p2.player.storyMode = true;
    const g2 = await track(
      makeGame({
        project: p2,
        slides: clone(slides),
        modules: [mod],
        ui: {
          challenge: (c) => {
            cards.push(c.title);
            return Promise.resolve('lose');
          },
        },
      }),
    );
    await g2.game.start();
    await until(g2, () => g2.game.slide?.id === 'demo.s3');
    expect(cards).toEqual(['Batalha de cartas']);
  });

  it('clone de molde OCULTO: a cópia aparece ao ficar visível (sem content-visibility herdado; render, "Cópias do DOM")', async () => {
    const copies: { visible: boolean }[] = [];
    const mod = defineModule({
      id: 'battle',
      onEnter(ctx) {
        for (const name of ['molde', 'grupo']) {
          const c = ctx.obj(name).clone({ tag: `copia-${name}`, x: 200 });
          c.visible = true;
          copies.push(c);
        }
      },
    });
    const molde = button('demo.s1/1', [], { name: 'molde', hidden: true });
    const grupo = {
      id: 'demo.s1/2',
      name: 'grupo',
      kind: 'group',
      x: 10,
      y: 100,
      w: 200,
      h: 50,
      hidden: true,
      children: [
        button('demo.s1/3', [], { name: 'filho visível', y: 100 }),
        button('demo.s1/4', [], { name: 'filho oculto', x: 110, y: 100, hidden: true }),
      ],
    } as unknown as Slide['objects'][number];
    const a = simpleSlide('demo.s1', {
      objects: [molde, grupo],
      module: { module: 'battle', onWin: [], onLose: [] },
    });
    const slides = [a];
    const g = await track(makeGame({ project: syntheticProject(slides), slides, modules: [mod] }));
    await g.game.start();
    await g.sched.advance(64);
    expect(copies.every((c) => c.visible)).toBe(true);
    for (const name of ['molde', 'grupo']) {
      const copy = g.host.querySelector<HTMLElement>(`[data-nv-tag="copia-${name}"]`);
      expect(copy, name).not.toBeNull();
      expect(copy?.style.getPropertyValue('content-visibility'), name).toBe('');
      expect(copy?.style.visibility, name).toBe('');
    }
    // o filho oculto do grupo copiado continua oculto (a própria visibility dele)
    const filhoOculto = g.host
      .querySelector('[data-nv-tag="copia-grupo"]')
      ?.querySelector<HTMLElement>('[data-nv-id="demo.s1/4"]');
    expect(filhoOculto?.style.visibility).toBe('hidden');
    // o molde original continua oculto
    const original = g.host.querySelector<HTMLElement>('[data-nv-id="demo.s1/1"]:not([data-nv-tag])');
    expect(original?.style.visibility).toBe('hidden');
  });

  it('gameOver sem slide: tela nativa (evento) e retry volta ao checkpoint', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [
        button('demo.s1/1', [
          { do: 'checkpoint' },
          { do: 'setVar', name: 'money', op: 'set', value: '7' },
          { do: 'next' },
        ]),
      ],
    });
    const b = simpleSlide('demo.s2', {
      objects: [button('demo.s2/1', [{ do: 'gameOver' }])],
      onExit: [{ do: 'message', text: 'saiu' }],
    });
    const g = await track(makeGame({ project: syntheticProject([a, b]), slides: [a, b] }));
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.game.state.vars['money']).toBe(7);
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'gameOver'));
    await g.game.request({ kind: 'retry' });
    await until(g, () => g.game.slide?.id === 'demo.s1');
    // checkpoint tirado ANTES do setVar
    expect(g.game.state.vars['money']).toBe(50);
    // o onExit do slide do game over rodou UMA vez (na tela nativa e não de novo no retry)
    expect(g.messages.filter((m) => m === 'saiu').length).toBe(1);
  });

  it('startChapter pelo player: séries do save mais novo; endShow volta para quem abriu o capítulo', async () => {
    const menu = simpleSlide('menu.s1', {
      objects: [button('menu.s1/1', [{ do: 'startChapter', chapter: 'demo', mode: 'start' }])],
    });
    const d1 = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [{ do: 'setVar', name: 'money', op: 'add', value: '5' }, { do: 'endShow' }])],
    });
    const p = syntheticProject([d1]);
    p.chapters.unshift({
      id: 'menu',
      title: 'Menu',
      start: 'menu.s1',
      kind: 'launcher',
      sections: [{ id: 'm', title: 'M', file: 'chapters/menu/m.json', slides: ['menu.s1'] }],
    });
    p.start = 'menu.s1';
    const g = await track(makeGame({ project: p, slides: [menu, d1] }));
    await g.game.start();
    g.game.input({ type: 'click', object: 'menu.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s1');
    expect(g.game.state.returnTo).toBe('menu.s1');
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'menu.s1');
    expect(g.game.state.vars['money']).toBe(55);
    // launcher: sem autosave do capítulo menu
    await g.game.flush();
    expect(await g.storage.read(autosaveSlot('menu'))).toBeNull();
  });

  it('escolhas: ↑/↓ circulam pulando bloqueados; confirm ativa o selecionado', async () => {
    const a = simpleSlide('demo.s1', {
      choices: { items: ['demo.s1/1', 'demo.s1/2', 'demo.s1/3'], wrap: true },
      advance: { onClick: false, tapAnywhere: true },
      objects: [
        button('demo.s1/1', [{ do: 'goto', slide: 'demo.s2' }], { ui: true }),
        button('demo.s1/2', [{ do: 'goto', slide: 'demo.s3' }], { ui: true, y: 100, enabledWhen: 'false' }),
        button('demo.s1/3', [{ do: 'goto', slide: 'demo.s4' }], { ui: true, y: 200 }),
      ],
    });
    const slides = [a, simpleSlide('demo.s2'), simpleSlide('demo.s3'), simpleSlide('demo.s4')];
    const g = await track(makeGame({ project: syntheticProject(slides), slides }));
    await g.game.start();
    await g.sched.advance(16);
    const press = async (action: string): Promise<void> => {
      g.game.input({ type: 'action', action, down: true, t: 0 });
      g.game.input({ type: 'action', action, down: false, t: 0 });
      await g.sched.advance(16);
    };
    await press('down'); // pula o 2 (bloqueado) → 3
    expect(g.game.view?.get('demo.s1/3')?.el.dataset['nvSelected']).toBe('1');
    await press('down'); // circular → 1
    await press('up'); // → 3
    await press('confirm');
    await until(g, () => g.game.slide?.id === 'demo.s4');
  });

  it('still(): static = sem timeline; end = fim da timeline automática', async () => {
    const g = await track(makeGame());
    await g.game.still('demo.s257', 'static');
    const letters = g.game.view?.get('demo.s257/5')?.textParts();
    expect(g.game.view?.slide.id).toBe('demo.s257');
    expect(g.game.view?.get('demo.s257/5')?.el.style.visibility ?? '').not.toBe('hidden');
    void letters;
    await g.game.still('demo.s257', 'end');
    const parts = g.game.view?.get('demo.s257/5')?.textParts()?.letters ?? [];
    expect(parts.every((l) => l.style.visibility !== 'hidden')).toBe(true);
    expect(g.game.stats().mountedViews).toBe(1);
  });
});

describe('preferências', () => {
  it('velocidade do texto (typewriterSpeed) acelera o relógio só dos slides de fala', async () => {
    const speak = (id: string, tap: boolean): Slide =>
      simpleSlide(id, {
        objects: [button(`${id}/1`, [])],
        advance: tap ? { onClick: false, tapAnywhere: true } : { onClick: false },
        timeline: {
          main: [
            {
              trigger: 'auto',
              effects: [
                {
                  target: { object: `${id}/1` },
                  class: 'entr',
                  start: 'with',
                  delay: 1000,
                  behaviors: [{ type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' }],
                },
              ],
            },
          ],
        },
      } as Partial<Slide>);
    const slides = [speak('demo.s1', true), speak('demo.s2', false)];
    const p = syntheticProject(slides);
    p.player.typewriterSpeed = 2;
    const g = await track(makeGame({ project: p, slides }));
    await g.game.start();
    await g.sched.advance(600);
    expect(g.game.view?.get('demo.s1/1')?.el.style.visibility).not.toBe('hidden');
    await g.game.goto('demo.s2');
    await g.sched.advance(600);
    expect(g.game.view?.get('demo.s2/1')?.el.style.visibility).toBe('hidden');
  });
});

describe('falhas', () => {
  it('slide que não carrega: o antigo continua jogável (sinal novo) e o jogador é avisado', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [
        button('demo.s1/1', [{ do: 'next' }]),
        button('demo.s1/2', [{ do: 'goto', slide: 'demo.s3' }], { x: 300 }),
      ],
    });
    const c = simpleSlide('demo.s3');
    // demo.s2 está no projeto mas não na fonte (pedaço que falhou)
    const p = syntheticProject([a, simpleSlide('demo.s2'), c]);
    const g = await track(makeGame({ project: p, slides: [a, c] }));
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(100);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.errors().some((e) => e.includes('demo.s2'))).toBe(true);
    expect(g.messages.some((m) => m.includes('Não foi possível'))).toBe(true);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });

  it('slide que não carrega SEM internet (navigator.onLine = false): o aviso fala da internet e do "Baixar capítulo" (W7)', async () => {
    const a = simpleSlide('demo.s1', { objects: [button('demo.s1/1', [{ do: 'next' }])] });
    const p = syntheticProject([a, simpleSlide('demo.s2')]);
    const g = await track(makeGame({ project: p, slides: [a] }));
    const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    try {
      await g.game.start();
      g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
      await g.sched.advance(100);
      expect(g.game.slide?.id).toBe('demo.s1');
      expect(g.messages.at(-1)).toMatch(/^Sem internet: o próximo slide não carregou\..*baixe o capítulo/);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('vazamentos', () => {
  it('100 trocas de slide sem vazar listeners, visões, listas nem timers', async () => {
    const proto = EventTarget.prototype;
    const add = proto.addEventListener;
    const remove = proto.removeEventListener;
    const live = new Map<EventTarget, Map<string, Set<unknown>>>();
    proto.addEventListener = function (this: EventTarget, type: string, l: unknown, o?: unknown) {
      const byType = live.get(this) ?? new Map<string, Set<unknown>>();
      const set = byType.get(type) ?? new Set();
      set.add(l);
      byType.set(type, set);
      live.set(this, byType);
      return add.call(this, type, l as EventListener, o as AddEventListenerOptions);
    } as typeof proto.addEventListener;
    proto.removeEventListener = function (this: EventTarget, type: string, l: unknown, o?: unknown) {
      live.get(this)?.get(type)?.delete(l);
      return remove.call(this, type, l as EventListener, o as EventListenerOptions);
    } as typeof proto.removeEventListener;
    const count = (): number => {
      let n = 0;
      for (const [t, m] of live) {
        // alvos desconectados do documento (raízes de slide descartadas) não contam
        if (t instanceof Node && !t.isConnected) continue;
        for (const s of m.values()) n += s.size;
      }
      return n;
    };
    try {
      const p = clone(FIXTURE);
      const g = await track(makeGame({ project: p, attachInput: true }));
      await g.game.start();
      await g.sched.advance(32);
      // aquece: ida e volta uma vez
      await g.game.goto('demo.s257');
      await g.game.goto('demo.s256');
      await g.sched.advance(32);
      const before = count();
      for (let i = 0; i < 100; i++) {
        await g.game.goto(i % 2 === 0 ? 'demo.s257' : 'demo.s256');
        await g.sched.advance(16);
      }
      const after = count();
      expect(g.game.stats().slideChanges).toBeGreaterThanOrEqual(102);
      expect(after).toBe(before);
      expect(g.game.stats().mountedViews).toBe(1);
      expect(g.game.stats().runningLists).toBe(0);
      expect(g.game.stats().pendingTimers).toBe(0);
      expect(g.stage.layer.children.length).toBe(1);
    } finally {
      proto.addEventListener = add;
      proto.removeEventListener = remove;
    }
    // 100 montagens no happy-dom: ~3 s com a máquina livre, 5+ s com outros agentes rodando (o padrão de 5 s
    // estourava sem vazamento nenhum — portões de 14/10 00:52 e 15/10 00:56); o critério é a CONTAGEM, não o tempo
  }, 30_000);
});

describe('correções da revisão adversarial (T10)', () => {
  it('pausa/retomada não abre laços de quadros extras: 1 quadro por tick ("Despausar" da sobreposição e tecla pause)', async () => {
    const a = simpleSlide('demo.s1');
    const ps = simpleSlide('demo.s9', {
      hidden: true,
      objects: [button('demo.s9/1', [{ do: 'resume' }])],
    });
    const p = syntheticProject([a, ps]);
    (p.chapters[0] as { pauseSlide?: string }).pauseSlide = 'demo.s9';
    const g = await track(makeGame({ project: p, slides: [a, ps] }));
    await g.game.start();
    await g.sched.advance(32);
    const framesPerTick = async (): Promise<number> => {
      const f0 = g.game.stats().frames;
      await g.sched.advance(160, 16);
      return (g.game.stats().frames - f0) / 10;
    };
    expect(await framesPerTick()).toBe(1);
    for (let i = 0; i < 5; i++) {
      g.game.pause();
      await until(g, () => g.game.view?.slide.id === 'demo.s9');
      // o clique é processado DENTRO do quadro: o `resume` síncrono não pode agendar outro laço
      g.game.input({ type: 'click', object: 'demo.s9/1', t: 0 });
      await until(g, () => !g.game.paused);
    }
    expect(g.sched.pending).toBe(1);
    expect(await framesPerTick()).toBe(1);
    for (let i = 0; i < 5; i++) {
      g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
      g.game.input({ type: 'action', action: 'pause', down: false, t: 0 });
      await until(g, () => g.game.paused);
      g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
      g.game.input({ type: 'action', action: 'pause', down: false, t: 0 });
      await until(g, () => !g.game.paused);
    }
    expect(g.sched.pending).toBe(1);
    expect(await framesPerTick()).toBe(1);
  });

  it('tempo de jogo (playtimeMs) anda no relógio do jogo; a pausa não conta; vai para o save', async () => {
    const a = simpleSlide('demo.s1');
    const g = await track(makeGame({ project: syntheticProject([a]), slides: [a] }));
    await g.game.start();
    await g.sched.advance(1600, 16);
    g.game.pause();
    await g.sched.advance(5000, 50);
    g.game.resume();
    await g.sched.advance(800, 16);
    const save = await g.game.save('1');
    expect(save.playtimeMs).toBeGreaterThan(2300);
    expect(save.playtimeMs).toBeLessThan(2500);
    expect((await g.storage.read('1'))?.playtimeMs).toBe(save.playtimeMs);
  });

  it('segurar skip passa as falas mas PARA no fim do capítulo (não sai para o título)', async () => {
    const talk = (id: string): Slide => simpleSlide(id, { advance: { onClick: false, tapAnywhere: true } });
    const slides = [talk('demo.s1'), talk('demo.s2'), talk('demo.s3')];
    const g = await track(makeGame({ project: syntheticProject(slides), slides }));
    await g.game.start();
    await g.sched.advance(32);
    g.game.input({ type: 'action', action: 'skip', down: true, t: 0 });
    await g.sched.advance(2000, 16);
    expect(g.game.slide?.id).toBe('demo.s3');
    expect(g.game.halted).toBe(false);
    expect(g.events.some((e) => e.type === 'endShow')).toBe(false);
    g.game.input({ type: 'action', action: 'skip', down: false, t: 0 });
    // o toque de verdade ainda sai do capítulo
    g.game.tap();
    await until(g, () => g.events.some((e) => e.type === 'endShow'));
  });

  it('cartão/prompt/mensagem abandonados: o sinal aborta ao sair do slide e nada fica esperando', async () => {
    const signals: AbortSignal[] = [];
    const never = <T>(signal?: AbortSignal): Promise<T> => {
      if (signal) signals.push(signal);
      return new Promise<T>(() => undefined);
    };
    const card = simpleSlide('demo.s1', {
      challenge: { title: 'Desafio', onWin: [{ do: 'goto', slide: 'demo.s3' }], onLose: [] },
    });
    const ask = simpleSlide('demo.s2', {
      onEnter: [
        { do: 'message', text: 'oi', style: 'modal' },
        { do: 'goto', slide: 'demo.s3' },
      ],
      objects: [
        button('demo.s2/1', [
          { do: 'prompt', variable: 'money', title: 'quanto?' },
          { do: 'challenge', title: 'Outro', onWin: [{ do: 'goto', slide: 'demo.s3' }], onLose: [] },
        ]),
      ],
    });
    const end = simpleSlide('demo.s3');
    const slides = [card, ask, end];
    const g = await track(
      makeGame({
        project: syntheticProject(slides),
        slides,
        ui: {
          challenge: (_c, signal) => never(signal),
          prompt: (_r, signal) => never(signal),
          message: (_t, style, _ms, signal) => (style === 'modal' ? never(signal) : Promise.resolve()),
        },
      }),
    );
    await g.game.start();
    await g.sched.advance(64);
    expect(signals.length).toBe(1);
    // o `goto` só termina depois do `onEnter` (que espera a mensagem modal): não espera aqui
    const entering = g.game.goto('demo.s2');
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(signals[0]?.aborted).toBe(true);
    expect(signals.length).toBe(2); // a mensagem modal do onEnter
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    await g.sched.advance(64);
    expect(signals.length).toBe(3); // o prompt
    expect(g.game.stats().runningLists).toBeGreaterThan(0);
    void g.game.goto('demo.s1');
    await entering; // o onEnter abortado termina: o `goto` antigo resolve
    await g.sched.advance(64);
    // o cartão do slide de chegada pediu de novo; o resto foi abortado e NÃO navegou
    expect(signals.length).toBe(4);
    expect(signals.slice(0, 3).every((s) => s.aborted)).toBe(true);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.stats().runningLists).toBe(0);
  });

  it('cartão fechado sem escolha (null) não roda resultado; módulo descartado resolve sem resultado', async () => {
    const seen: string[] = [];
    const mod = defineModule({
      id: 'battle',
      onEnter() {
        seen.push('enter');
      },
      onExit() {
        seen.push('exit');
      },
    });
    const a = simpleSlide('demo.s1', {
      challenge: {
        title: 'Desafio',
        onWin: [{ do: 'goto', slide: 'demo.s3' }],
        onLose: [{ do: 'goto', slide: 'demo.s3' }],
        onSkip: [{ do: 'goto', slide: 'demo.s3' }],
      },
    });
    const b = simpleSlide('demo.s2', {
      module: {
        module: 'battle',
        onWin: [{ do: 'goto', slide: 'demo.s3' }],
        onLose: [{ do: 'goto', slide: 'demo.s3' }],
      },
    });
    const slides = [a, b, simpleSlide('demo.s3')];
    const g = await track(
      makeGame({
        project: syntheticProject(slides),
        slides,
        modules: [mod],
        ui: { challenge: () => Promise.resolve(null) },
      }),
    );
    await g.game.start();
    await g.sched.advance(200);
    expect(g.game.slide?.id).toBe('demo.s1');
    await g.game.goto('demo.s2');
    await g.sched.advance(64);
    expect(seen).toEqual(['enter']);
    await g.game.goto('demo.s1');
    await g.sched.advance(200);
    expect(seen).toEqual(['enter', 'exit']);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.stats().runningLists).toBe(0);
  });

  it('slide que quebra ao montar: estado anterior de volta, o antigo continua jogável, nada vaza como rejeição', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [
        button('demo.s1/1', [{ do: 'next' }]),
        button('demo.s1/2', [{ do: 'goto', slide: 'demo.s3' }], { x: 300 }),
      ],
    });
    // pedaço corrompido (sem validação): `objects` não é lista → o render lança
    const broken = { ...simpleSlide('demo.s2'), objects: null } as unknown as Slide;
    const c = simpleSlide('demo.s3');
    const g = await track(
      makeGame({ project: syntheticProject([a, simpleSlide('demo.s2'), c]), slides: [a, broken, c] }),
    );
    await g.game.start();
    const history = [...g.game.state.history];
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(100);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.state.slideId).toBe('demo.s1');
    expect(g.game.state.history).toEqual(history);
    expect(g.game.errors().some((e) => e.includes('demo.s2'))).toBe(true);
    expect(g.game.stats().mountedViews).toBe(1);
    g.game.input({ type: 'click', object: 'demo.s1/2', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });
});

describe('correções da 2ª revisão adversarial (T10)', () => {
  it('volume das Configurações vale na mídia de slide que JÁ toca: loop/longa entre slides = Música, curta = Efeitos; carry também', async () => {
    const media = (id: string, spec: Record<string, unknown>): Slide['objects'][number] =>
      ({
        id,
        name: id,
        kind: 'media',
        x: 0,
        y: 0,
        w: 10,
        h: 10,
        media: { type: 'audio', asset: '0123456789abcdef', ...spec },
      }) as Slide['objects'][number];
    const a = simpleSlide('demo.s1', {
      objects: [
        media('demo.s1/1', { loop: true, volume: 0.5 }),
        media('demo.s1/2', { volume: 0.8 }),
        media('demo.s1/3', { volume: 0.4, playAcrossSlides: 3 }),
        button('demo.s1/9', [{ do: 'next' }], { x: 300 }),
      ],
      onEnter: [
        { do: 'media', target: 'demo.s1/1', op: 'play' },
        { do: 'media', target: 'demo.s1/2', op: 'play' },
        { do: 'media', target: 'demo.s1/3', op: 'play' },
      ],
    });
    const b = simpleSlide('demo.s2');
    const g = await track(makeGame({ project: syntheticProject([a, b]), slides: [a, b] }));
    await g.audio.engine.unlock();
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s1');
    const el = (id: string): HTMLMediaElement => g.game.view?.get(id)?.media() as HTMLMediaElement;
    const [loop, fx, across] = [el('demo.s1/1'), el('demo.s1/2'), el('demo.s1/3')];
    expect([loop.volume, fx.volume, across.volume]).toEqual([0.5, 0.8, 0.4]);
    // a duração chega depois (metadados): 2 min levada entre slides = música
    Object.defineProperty(across, 'duration', { value: 120, configurable: true });
    g.audio.engine.setChannelVolume('music', 0.5);
    expect(loop.volume).toBeCloseTo(0.25);
    expect(across.volume).toBeCloseTo(0.2);
    expect(fx.volume).toBeCloseTo(0.8);
    g.audio.engine.setChannelVolume('sfx', 0.25);
    expect(fx.volume).toBeCloseTo(0.2);
    expect(loop.volume).toBeCloseTo(0.25);
    // a longa vai para o carry tocando: o MOTOR reaplica o volume dela
    for (const m of [loop, fx, across]) if (m.paused) await m.play();
    g.game.input({ type: 'click', object: 'demo.s1/9', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(across.closest('[data-nv-carry]')).not.toBeNull();
    g.audio.engine.setMasterVolume(0.5);
    expect(across.volume).toBeCloseTo(0.1);
    g.audio.engine.setChannelVolume('music', 1);
    expect(across.volume).toBeCloseTo(0.2);
  });
});

// ---------------------------------------------------------------------------
// Aceitação da F0 (integração final): tela preta sem saída quando o 1º slide não carrega
// ---------------------------------------------------------------------------

/** Fonte de slides controlável: falha (rede), segura (rede lenta) ou entrega. */
function controlledSource(slides: readonly Slide[]): {
  source: SlideSource;
  ctl: { fail: boolean; gets: number; holdNext(): void; release(): void };
} {
  const map = new Map(slides.map((s) => [s.id, s]));
  let hold: Promise<void> | null = null;
  let release = (): void => undefined;
  const ctl = {
    fail: false,
    gets: 0,
    /** Os próximos pedidos esperam o `release` (rede lenta). */
    holdNext(): void {
      hold = new Promise<void>((r) => {
        release = () => {
          hold = null;
          r();
        };
      });
    },
    release(): void {
      release();
    },
  };
  const source: SlideSource = {
    get(id) {
      ctl.gets++;
      const deliver = (): Promise<Slide> => {
        const s = map.get(id);
        if (ctl.fail || !s) return Promise.reject(new TypeError('Failed to fetch'));
        return Promise.resolve(s);
      };
      return hold ? hold.then(deliver) : deliver();
    },
    prefetch: () => Promise.resolve(),
    table: (id) => Promise.reject(new Error(`tabela ${id}`)),
  };
  return { source, ctl };
}

describe('aceitação da F0: o 1º slide que não carrega não deixa tela preta sem saída', () => {
  it('start REJEITA com GameStartError, o jogo volta a ficar parado (sem evento halt) e um novo start funciona', async () => {
    const a = simpleSlide('demo.s1');
    const p = syntheticProject([a, simpleSlide('demo.s2')]);
    const { source, ctl } = controlledSource([a]);
    ctl.fail = true;
    const g = await track(makeGame({ project: p, extra: { slides: source } }));
    const err = await g.game.start().then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GameStartError);
    expect((err as GameStartError).slide).toBe('demo.s1');
    expect((err as GameStartError).message).toMatch(/demo\.s1 não carregou: Failed to fetch/);
    expect(g.game.halted).toBe(true);
    expect(g.game.paused).toBe(false);
    expect(g.game.slide).toBeNull();
    expect(g.events.some((e) => e.type === 'halt')).toBe(false);
    expect(g.sched.pending).toBe(0); // o laço de quadros parou
    // a rede voltou: "Tentar de novo"
    ctl.fail = false;
    await g.game.start();
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.halted).toBe(false);
  });

  it('request com o jogo parado também rejeita; com slide na tela o slide continua (toast, sem rejeitar)', async () => {
    const a = simpleSlide('demo.s1');
    const b = simpleSlide('demo.s2');
    const p = syntheticProject([a, b]);
    const { source, ctl } = controlledSource([a, b]);
    const g = await track(makeGame({ project: p, extra: { slides: source } }));
    ctl.fail = true;
    await expect(g.game.request({ kind: 'newGame' })).rejects.toBeInstanceOf(GameStartError);
    expect(g.game.halted).toBe(true);
    ctl.fail = false;
    await g.game.request({ kind: 'newGame' });
    expect(g.game.slide?.id).toBe('demo.s1');
    ctl.fail = true;
    await expect(g.game.request({ kind: 'slide', slide: 'demo.s2', via: 'goto' })).resolves.toBeUndefined();
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.messages.some((m) => m.includes('Não foi possível'))).toBe(true);
  });

  it('pausa com o 1º slide ainda carregando abre a pausa NATIVA; "Sair para o título" abandona o carregamento', async () => {
    const a = simpleSlide('demo.s1');
    const p = syntheticProject([a, simpleSlide('demo.s2')]);
    const { source, ctl } = controlledSource([a]);
    const g = await track(makeGame({ project: p, extra: { slides: source } }));
    ctl.holdNext();
    const started = g.game.start();
    await g.sched.advance(100);
    expect(g.game.slide).toBeNull();
    expect(g.game.halted).toBe(false);
    g.game.pause();
    expect(g.game.paused).toBe(true);
    expect(g.events).toContainEqual({ type: 'menu', menu: 'pause' });
    expect(g.events).toContainEqual({ type: 'pause', open: true, overlay: false });
    await g.game.halt('title');
    expect(g.events).toContainEqual({ type: 'halt', reason: 'title' });
    expect(g.game.halted).toBe(true);
    expect(g.game.paused).toBe(false);
    // o pedaço chega DEPOIS: não monta nada e o start termina sem erro (o jogador escolheu sair)
    ctl.release();
    await expect(started).resolves.toBeUndefined();
    expect(g.game.slide).toBeNull();
    expect(g.game.stats().mountedViews).toBe(0);
    expect(g.game.errors()).toEqual([]);
    // começar de novo funciona
    await g.game.start();
    expect(g.game.slide?.id).toBe('demo.s1');
  });

  it('o slide que chega com a pausa aberta entra CONGELADO por baixo dela (mídia do onEnter espera o Continuar)', async () => {
    const media = {
      id: 'demo.s1/1',
      name: 'som',
      kind: 'media',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      media: { type: 'audio', asset: '0123456789abcdef' },
    } as Slide['objects'][number];
    const a = simpleSlide('demo.s1', {
      objects: [media],
      advance: { onClick: false, afterMs: 500 },
      onEnter: [{ do: 'media', target: 'demo.s1/1', op: 'play' }],
    });
    const b = simpleSlide('demo.s2');
    const { source, ctl } = controlledSource([a, b]);
    const g = await track(makeGame({ project: syntheticProject([a, b]), extra: { slides: source } }));
    ctl.holdNext();
    const started = g.game.start();
    await g.sched.advance(50);
    // Esc/P (tecla pause) com o slide carregando também abre a pausa na hora
    g.game.input({ type: 'action', action: 'pause', down: true, t: 0 });
    await g.sched.advance(16);
    expect(g.game.paused).toBe(true);
    ctl.release();
    await started;
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(g.game.paused).toBe(true);
    const el = g.game.view?.get('demo.s1/1')?.media() as HTMLMediaElement;
    expect(el.paused).toBe(true);
    await g.sched.advance(2000);
    expect(g.game.slide?.id).toBe('demo.s1'); // o afterMs não correu na pausa
    g.game.resume();
    expect(el.paused).toBe(false);
    await until(g, () => g.game.slide?.id === 'demo.s2', 1000);
  });

  it('"Carregar" na pausa aberta durante o carregamento: o novo start SUBSTITUI o anterior (sem erro, pausa fecha)', async () => {
    const a = simpleSlide('demo.s1');
    const b = simpleSlide('demo.s2');
    const { source, ctl } = controlledSource([a, b]);
    const g = await track(makeGame({ project: syntheticProject([a, b]), extra: { slides: source } }));
    ctl.holdNext();
    const first = g.game.start();
    await g.sched.advance(50);
    g.game.pause();
    expect(g.game.paused).toBe(true);
    const second = g.game.start({ slide: 'demo.s2' });
    // o 1º começo foi abandonado: resolve sem erro e sem parar o jogo
    await expect(first).resolves.toBeUndefined();
    expect(g.game.halted).toBe(false);
    ctl.release();
    await second;
    expect(g.game.slide?.id).toBe('demo.s2');
    expect(g.game.paused).toBe(false);
    expect(g.events).toContainEqual({ type: 'pause', open: false, overlay: false });
    expect(g.game.stats().mountedViews).toBe(1);
    expect(g.game.errors()).toEqual([]);
  });

  it('tabela que falhou (offline) é buscada de novo no próximo start — o jogo não segue sem ela depois que a rede volta', async () => {
    const a = simpleSlide('demo.s1', {
      onEnter: [
        {
          do: 'if',
          cond: 'table("precos", "a", "valor") == 7',
          then: [{ do: 'setVar', name: 'money', op: 'set', value: '7' }],
          else: [{ do: 'setVar', name: 'money', op: 'set', value: '-1' }],
        },
      ],
    });
    const p = syntheticProject([a], { tables: [{ id: 'precos', file: 'data/precos.json' }] });
    let online = false;
    let tableGets = 0;
    const source: SlideSource = {
      get: (id) => (id === 'demo.s1' ? Promise.resolve(a) : Promise.reject(new Error(id))),
      prefetch: () => Promise.resolve(),
      table: () => {
        tableGets++;
        return online ? Promise.resolve([{ id: 'a', valor: 7 }]) : Promise.reject(new TypeError('Failed to fetch'));
      },
    };
    const g = await track(makeGame({ project: p, extra: { slides: source } }));
    await g.game.start();
    expect(g.game.state.vars['money']).toBe(-1);
    expect(g.game.errors().some((e) => e.includes('tabela precos não carregou'))).toBe(true);
    await g.game.halt('title');
    online = true;
    await g.game.start();
    expect(g.game.state.vars['money']).toBe(7);
    expect(tableGets).toBe(2);
    // carregada uma vez, não busca de novo
    await g.game.halt('title');
    await g.game.start();
    expect(tableGets).toBe(2);
  });

  it('toque num objeto só com ações unsupported (recurso de fase posterior) avisa com toast', async () => {
    const a = simpleSlide('demo.s1', {
      objects: [button('demo.s1/1', [{ do: 'unsupported', macro: 'Modulo', reason: 'interface de um módulo (F2b)' }])],
    });
    const g = await track(makeGame({ project: syntheticProject([a]), slides: [a] }));
    await g.game.start();
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await g.sched.advance(32);
    expect(g.messages).toContain('Disponível numa próxima versão.');
    expect(g.events).toContainEqual({ type: 'message', text: 'Disponível numa próxima versão.', style: 'toast' });
  });
});
