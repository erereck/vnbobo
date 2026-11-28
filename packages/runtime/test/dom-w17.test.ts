// @vitest-environment happy-dom
/**
 * W17 (caça a bugs pelo uso real) — consertos do grupo player no runtime (`dom/game-runtime.ts`), com o jogo de
 * verdade (happy-dom). Cada bloco nomeia o achado (`local/.cache/w17/CONFIRM.*.json`, privado). Projetos SINTÉTICOS.
 */
import type { ModuleDecl, Project, SaveData, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import type { ModuleContext } from '../src/core/index.ts';
import { defineModule, type GameModule, type ScriptLoader } from '../src/index.ts';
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

const DIALOGUE = { onClick: false, tapAnywhere: true } as const;

// ---------------------------------------------------------------------------------------------------------------------
// erick-01 — minigame num slide de FALA (`tapAnywhere`): o toque "em qualquer lugar" e o `confirm` não pulam o módulo
// ---------------------------------------------------------------------------------------------------------------------

describe('erick-01 — o toque em qualquer lugar não pula o minigame do slide', { timeout: 30_000 }, () => {
  /** s1 (fala com minigame: vencer → s3, perder → s1) → s2 (o seguinte) → s3 (vitória). */
  function minigameOnDialogue(extra: Partial<Slide> = {}): Slide[] {
    return [
      simpleSlide('demo.s1', {
        kind: 'dialogue',
        advance: { ...DIALOGUE },
        module: {
          module: 'pegaBola',
          onWin: [{ do: 'goto', slide: 'demo.s3' }],
          onLose: [{ do: 'goto', slide: 'demo.s1' }],
        },
        ...extra,
      }),
      simpleSlide('demo.s2', { kind: 'dialogue', advance: { ...DIALOGUE } }),
      simpleSlide('demo.s3'),
    ];
  }

  async function builtin(slides: Slide[]): Promise<{ g: TestGame; ctx: () => ModuleContext }> {
    let captured: ModuleContext | null = null;
    const mod: GameModule = defineModule({
      id: 'pegaBola',
      onEnter(c) {
        captured = c;
      },
    });
    const p = syntheticProject(slides);
    p.modules = [{ id: 'pegaBola', entry: 'builtin:pegaBola' }];
    const g = await track(makeGame({ project: p, slides, modules: [mod] }));
    await g.game.start();
    await until(g, () => captured !== null);
    return {
      g,
      ctx: () => {
        if (!captured) throw new Error('módulo não começou');
        return captured;
      },
    };
  }

  it('toque no palco (fora de objeto) e Enter/Fogo (confirm) com o minigame rodando: continua no slide', async () => {
    const { g, ctx } = await builtin(minigameOnDialogue());
    expect(g.game.slide?.id).toBe('demo.s1');
    g.game.input({ type: 'click', object: null, t: g.sched.now() });
    await g.sched.advance(900, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    // o botão "Fogo" da tela (`ctx.controls({ confirm })`) e o Enter do teclado = ação `confirm`
    g.game.input({ type: 'action', action: 'confirm', down: true, t: g.sched.now() });
    g.game.input({ type: 'action', action: 'confirm', down: false, t: g.sched.now() });
    await g.sched.advance(900, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    // o F5 do editor (`Game.advance`) e o pular (segurar skip) também param no módulo
    expect(g.game.advance()).toBe('blocked');
    // só o RESULTADO do módulo navega: vencer → s3 (o destino de vitória, não o seguinte)
    ctx().go.win();
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });

  it('o confirm continua chegando ao MÓDULO (atirar não sai do minigame, mas o minigame vê o Fogo)', async () => {
    const { g, ctx } = await builtin(minigameOnDialogue());
    g.game.input({ type: 'action', action: 'confirm', down: true, t: g.sched.now() });
    await g.sched.advance(32, 16);
    expect(ctx().input.pressed('confirm') || ctx().input.held('confirm')).toBe(true);
    g.game.input({ type: 'action', action: 'confirm', down: false, t: g.sched.now() });
    await g.sched.advance(300, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
  });

  it('minigame de SCRIPT ainda carregando: o toque também não pula (o módulo nem começou)', async () => {
    const slides = minigameOnDialogue();
    const p = syntheticProject(slides);
    p.modules = [{ id: 'pegaBola', entry: 'scripts/pegaBola.ts', title: 'PegaBola' } satisfies ModuleDecl];
    let release: (() => void) | null = null;
    let ctx: ModuleContext | null = null;
    const loader: ScriptLoader = () =>
      new Promise((resolve) => {
        release = () =>
          resolve({
            default: (c: ModuleContext) => {
              ctx = c;
              return {};
            },
          });
      });
    const g = await track(makeGame({ project: p, slides, extra: { scripts: loader } }));
    // o módulo de script do slide carrega ANTES da transição (a entrada espera): o toque nessa espera é ignorado
    void g.game.start();
    await until(g, () => release !== null);
    g.game.input({ type: 'click', object: null, t: g.sched.now() });
    await g.sched.advance(500, 16);
    expect(g.game.slide?.id).not.toBe('demo.s2');
    (release as unknown as () => void)();
    await until(g, () => ctx !== null && g.game.slide?.id === 'demo.s1');
    g.game.input({ type: 'click', object: null, t: g.sched.now() });
    await g.sched.advance(500, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    (ctx as unknown as ModuleContext).go.lose();
    // perder → o próprio slide (reentra; o módulo recomeça)
    await until(g, () => g.events.filter((e) => e.type === 'slide' && e.slide === 'demo.s1').length >= 2);
  });

  it('depois que o módulo TERMINA sem navegar, o toque volta a avançar (a fala segue o pipeline de sempre)', async () => {
    const slides = minigameOnDialogue();
    const s1 = slides[0] as Slide;
    s1.module = { module: 'pegaBola', onWin: [], onLose: [] };
    const { g, ctx } = await builtin(slides);
    ctx().go.win();
    await g.sched.advance(64, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    g.game.input({ type: 'click', object: null, t: g.sched.now() });
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('cartão Vencer/Perder/Pular (modo história) num slide de fala: o toque no palco não pula o cartão', async () => {
    const slides = minigameOnDialogue();
    const p = syntheticProject(slides);
    p.modules = [{ id: 'pegaBola', entry: 'builtin:pegaBola' }];
    p.player = { ...p.player, storyMode: true };
    let answer: ((o: 'win') => void) | null = null;
    const g = await track(
      makeGame({
        project: p,
        slides,
        modules: [defineModule({ id: 'pegaBola' })],
        ui: {
          message: () => Promise.resolve(),
          challenge: () => new Promise((resolve) => (answer = resolve)),
        },
      }),
    );
    await g.game.start();
    await until(g, () => answer !== null);
    g.game.input({ type: 'click', object: null, t: g.sched.now() });
    await g.sched.advance(500, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    (answer as unknown as (o: 'win') => void)('win');
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });

  it('módulo começado por AÇÃO (botão "Jogar" com startModule) num slide de fala: também não pula', async () => {
    let captured: ModuleContext | null = null;
    const slides: Slide[] = [
      simpleSlide('demo.s1', {
        kind: 'dialogue',
        advance: { ...DIALOGUE },
        objects: [
          button('demo.s1/1', [{ do: 'startModule', module: 'pegaBola', onWin: [{ do: 'goto', slide: 'demo.s3' }] }], {
            ui: true,
          }),
        ],
      }),
      simpleSlide('demo.s2'),
      simpleSlide('demo.s3'),
    ];
    const p = syntheticProject(slides);
    p.modules = [{ id: 'pegaBola', entry: 'builtin:pegaBola' }];
    const g = await track(
      makeGame({
        project: p,
        slides,
        modules: [
          defineModule({
            id: 'pegaBola',
            onEnter(c) {
              captured = c;
            },
          }),
        ],
      }),
    );
    await g.game.start();
    await g.sched.advance(32, 16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: g.sched.now() });
    await until(g, () => captured !== null);
    g.game.input({ type: 'click', object: null, t: g.sched.now() });
    await g.sched.advance(500, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    (captured as unknown as ModuleContext).go.win();
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// AMIGO-01 — a derrota decidida no "Ao entrar" (COMO_USAR §7.1) não prende o jogador em "Tentar de novo"/"Continuar"
// ---------------------------------------------------------------------------------------------------------------------

describe(
  'AMIGO-01 — derrota decidida no "Ao entrar": Tentar de novo e Continuar não voltam à derrota',
  { timeout: 30_000 },
  () => {
    const PLACAR = { name: 'Placar', type: 'number', initial: 0, scope: 'series' } as const;
    /** O "Placar que decide o fim": [checkpoint (o componente põe no 1º slide da cena), se Placar ≥ 3 → s3, senão → s9]. */
    const DECIDE: NonNullable<Slide['onEnter']> = [
      { do: 'checkpoint' },
      {
        do: 'if',
        cond: 'Placar >= 3',
        then: [{ do: 'goto', slide: 'demo.s3' }],
        else: [{ do: 'goto', slide: 'demo.s9' }],
      },
    ];

    /** s1 (jogável) → s2 (decide no "Ao entrar") → s3 (passou) | s9 (tela de derrota, `system`, Tentar de novo). */
    function scene(s1: Partial<Slide> = {}): Slide[] {
      return [
        simpleSlide('demo.s1', s1),
        simpleSlide('demo.s2', { onEnter: DECIDE }),
        simpleSlide('demo.s3'),
        simpleSlide('demo.s9', {
          kind: 'system',
          hidden: true,
          objects: [button('demo.s9/1', [{ do: 'retry' }]), button('demo.s9/2', [{ do: 'load', slot: 'latest' }])],
        }),
      ];
    }

    async function play(slides: Slide[], storage?: TestGame['storage']): Promise<TestGame> {
      const p = syntheticProject(slides, { variables: [PLACAR] });
      const g = await track(makeGame({ project: p, slides, ...(storage ? { storage } : {}) }));
      return g;
    }

    const autoSlide = async (g: TestGame): Promise<string | undefined> => {
      await g.game.flush();
      return (await g.storage.read('auto:demo'))?.slideId;
    };

    it('padrão (checkpoint no slide da decisão): o checkpoint dele sai; Tentar de novo volta ao último save jogável', async () => {
      const g = await play(scene());
      await g.game.start();
      await until(g, () => g.game.slide?.id === 'demo.s1');
      expect(await autoSlide(g)).toBe('demo.s1');
      void g.game.goto('demo.s2');
      await until(g, () => g.game.slide?.id === 'demo.s9');
      // o slide que decidiu na hora NÃO virou autosave nem ponto de volta
      expect(await autoSlide(g)).toBe('demo.s1');
      expect(g.game.state.checkpoint).toBeUndefined();
      // "Tentar de novo" ×3: nunca a tela de derrota de novo — o último ponto jogável (s1)
      for (let i = 0; i < 3; i++) {
        g.game.input({ type: 'click', object: 'demo.s9/1', t: g.sched.now() });
        await until(g, () => g.game.slide?.id === 'demo.s1');
        void g.game.goto('demo.s2');
        await until(g, () => g.game.slide?.id === 'demo.s9');
      }
      // "O último save" (load latest) também
      g.game.input({ type: 'click', object: 'demo.s9/2', t: g.sched.now() });
      await until(g, () => g.game.slide?.id === 'demo.s1');
    });

    it('Continuar (recarregar a página): o automático é o do slide jogável, não o da decisão', async () => {
      const g = await play(scene());
      await g.game.start();
      await until(g, () => g.game.slide?.id === 'demo.s1');
      void g.game.goto('demo.s2');
      await until(g, () => g.game.slide?.id === 'demo.s9');
      await g.game.flush();
      const latest = (await g.storage.latest()) as SaveData;
      expect(latest.slideId).toBe('demo.s1');
      const g2 = await play(scene(), g.storage);
      await g2.game.start({ save: latest });
      await until(g2, () => g2.game.slide?.id === 'demo.s1');
      await g2.sched.advance(200, 16);
      expect(g2.game.slide?.id).toBe('demo.s1');
    });

    it('com um checkpoint de ANTES (início da cena jogável): Tentar de novo volta a ele, com o placar de lá', async () => {
      const g = await play(scene({ onEnter: [{ do: 'checkpoint' }] }));
      await g.game.start();
      await until(g, () => g.game.slide?.id === 'demo.s1');
      void g.game.goto('demo.s2');
      await until(g, () => g.game.slide?.id === 'demo.s9');
      expect(g.game.state.checkpoint?.slideId).toBe('demo.s1');
      g.game.input({ type: 'click', object: 'demo.s9/1', t: g.sched.now() });
      await until(g, () => g.game.slide?.id === 'demo.s1');
    });

    it('a derrota por um TOQUE do jogador (slide que assentou) mantém o checkpoint do slide (pode escolher de novo)', async () => {
      const slides = scene();
      slides[1] = simpleSlide('demo.s2', {
        onEnter: [{ do: 'checkpoint' }],
        objects: [button('demo.s2/1', [{ do: 'goto', slide: 'demo.s9' }])],
      });
      const g = await play(slides);
      await g.game.start();
      void g.game.goto('demo.s2');
      await until(g, () => g.game.slide?.id === 'demo.s2');
      await g.sched.advance(32, 16);
      expect(await autoSlide(g)).toBe('demo.s2');
      g.game.input({ type: 'click', object: 'demo.s2/1', t: g.sched.now() });
      await until(g, () => g.game.slide?.id === 'demo.s9');
      expect(g.game.state.checkpoint?.slideId).toBe('demo.s2');
      g.game.input({ type: 'click', object: 'demo.s9/1', t: g.sched.now() });
      await until(g, () => g.game.slide?.id === 'demo.s2');
    });

    it('o "Ao entrar" que PASSA (placar ≥ 3) segue normal: o destino vira o automático, o checkpoint fica', async () => {
      const slides = scene();
      const g = await play(slides);
      await g.game.start();
      g.game.setVar('Placar', 3);
      void g.game.goto('demo.s2');
      await until(g, () => g.game.slide?.id === 'demo.s3');
      expect(await autoSlide(g)).toBe('demo.s3');
      expect(g.game.state.checkpoint?.slideId).toBe('demo.s2');
    });

    it('gameOver NATIVO no "Ao entrar" (sem tela desenhada): o checkpoint da decisão também sai', async () => {
      const slides = scene({ onEnter: [{ do: 'checkpoint' }] });
      slides[1] = simpleSlide('demo.s2', {
        onEnter: [
          { do: 'checkpoint' },
          { do: 'if', cond: 'Placar >= 3', then: [{ do: 'next' }], else: [{ do: 'gameOver' }] },
        ],
      });
      const g = await play(slides);
      await g.game.start();
      void g.game.goto('demo.s2');
      await until(g, () => g.events.some((e) => e.type === 'gameOver'));
      expect(g.game.state.checkpoint?.slideId).toBe('demo.s1');
      await g.game.request({ kind: 'retry' });
      await until(g, () => g.game.slide?.id === 'demo.s1');
    });
  },
);

// ---------------------------------------------------------------------------------------------------------------------
// J01 — Continuar com o slide do save apagado: perto de onde parou, com aviso (o automático não joga o progresso fora)
// ---------------------------------------------------------------------------------------------------------------------

describe('J01 — Continuar num slide que o autor apagou', { timeout: 30_000 }, () => {
  it('vai ao último slide visto que ainda existe, avisa o jogador e o automático fica ali (não no começo)', async () => {
    const slides = ['demo.s1', 'demo.s2', 'demo.s3', 'demo.s4', 'demo.s5'].map((id) => simpleSlide(id));
    const g = await track(makeGame({ project: syntheticProject(slides), slides }));
    await g.game.start();
    for (const id of ['demo.s2', 'demo.s3', 'demo.s4']) {
      void g.game.goto(id);
      await until(g, () => g.game.slide?.id === id);
    }
    const save = await g.game.save('1');
    // versão nova SEM o demo.s4 (e sem redirecionamento)
    const v2 = slides.filter((s) => s.id !== 'demo.s4');
    const g2 = await track(makeGame({ project: syntheticProject(v2), slides: v2, storage: g.storage }));
    await g2.game.start({ save });
    await until(g2, () => g2.game.slide?.id === 'demo.s3');
    expect(g2.messages.some((m) => /não existe mais/.test(m))).toBe(true);
    expect(g2.events.some((e) => e.type === 'message' && /trecho mais perto/.test(e.text))).toBe(true);
    await g2.game.flush();
    expect((await g2.storage.read('auto:demo'))?.slideId).toBe('demo.s3');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J04 — "Sair" (endShow) do menu do launcher depois de voltar de um episódio
// ---------------------------------------------------------------------------------------------------------------------

describe('J04 — Sair do menu depois de voltar de um episódio', { timeout: 30_000 }, () => {
  it('menu → episódio → Voltar ao menu (endShow) → Sair (endShow) = tela de título', async () => {
    const menu = simpleSlide('menu.s1', {
      objects: [
        button('menu.s1/1', [{ do: 'startChapter', chapter: 'ep1', mode: 'start' }]),
        button('menu.s1/2', [{ do: 'endShow' }], { x: 300 }),
      ],
    });
    const ep = simpleSlide('ep1.s1', { objects: [button('ep1.s1/1', [{ do: 'endShow' }])] });
    const slides = [menu, ep];
    const chapters: Project['chapters'] = [
      {
        id: 'menu',
        title: 'Menu',
        start: 'menu.s1',
        kind: 'launcher',
        sections: [{ id: 'm', title: 'Menu', file: 'chapters/menu/m.json', slides: ['menu.s1'] }],
      },
      {
        id: 'ep1',
        title: 'Episódio 1',
        start: 'ep1.s1',
        sections: [{ id: 'a', title: 'A', file: 'chapters/ep1/a.json', slides: ['ep1.s1'] }],
      },
    ];
    const g = await track(makeGame({ project: syntheticProject(slides, { start: 'menu.s1', chapters }), slides }));
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'menu.s1');
    g.game.input({ type: 'click', object: 'menu.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'ep1.s1');
    expect(g.game.state.returnTo).toBe('menu.s1');
    g.game.input({ type: 'click', object: 'ep1.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'menu.s1');
    expect(g.game.state.returnTo).toBeUndefined();
    g.game.input({ type: 'click', object: 'menu.s1/2', t: 0 });
    await until(g, () => g.events.some((e) => e.type === 'halt' && e.reason === 'title'));
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J05 — depois de Carregar/Continuar, a música que "toca entre slides" volta
// ---------------------------------------------------------------------------------------------------------------------

describe('J05 — a música "tocar entre slides" volta ao carregar', { timeout: 30_000 }, () => {
  const ASSET = '0123456789abcdef';
  function music(id: string): Slide['objects'][number] {
    return {
      id,
      name: id,
      kind: 'media',
      x: -50,
      y: 0,
      w: 10,
      h: 10,
      media: { type: 'audio', asset: ASSET, loop: true, playAcrossSlides: 4 },
    } as Slide['objects'][number];
  }
  /** s1 toca a música (loop, N = 4: s1, s2, s3, s4) → s2 → s3 → s4 → s5 (já sem ela). */
  function deck(play: 'onEnter' | 'timeline' | 'button', n = 4): Slide[] {
    const m = music('demo.s1/1') as { media: { playAcrossSlides: number } };
    m.media.playAcrossSlides = n;
    const s1: Partial<Slide> = { objects: [m as unknown as Slide['objects'][number]] };
    if (play === 'onEnter') s1.onEnter = [{ do: 'media', target: 'demo.s1/1', op: 'play' }];
    else if (play === 'timeline')
      s1.timeline = {
        main: [
          {
            trigger: 'auto',
            effects: [
              {
                target: { object: 'demo.s1/1' },
                class: 'media',
                start: 'with',
                delay: 0,
                behaviors: [{ type: 'cmd', cmdType: 'call', cmd: 'playFrom(0.0)', delay: 0, dur: 1 }],
              },
            ],
          },
        ],
      };
    else
      s1.objects = [
        m as unknown as Slide['objects'][number],
        button('demo.s1/2', [{ do: 'media', target: 'demo.s1/1', op: 'play' }], { x: 300 }),
      ];
    return [simpleSlide('demo.s1', s1), ...['demo.s2', 'demo.s3', 'demo.s4', 'demo.s5'].map((id) => simpleSlide(id))];
  }

  async function savedAtS3(slides: Slide[]): Promise<{ g: TestGame; save: SaveData }> {
    const g = await track(makeGame({ project: syntheticProject(slides), slides }));
    await g.audio.engine.unlock();
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s1');
    for (const id of ['demo.s2', 'demo.s3']) {
      void g.game.goto(id);
      await until(g, () => g.game.slide?.id === id);
    }
    const save = await g.game.save('1');
    // o 1º jogo sai (o carry dele também): o 2º começa em silêncio
    g.game.destroy();
    return { g, save };
  }

  async function load(g: TestGame, slides: Slide[], save: SaveData): Promise<TestGame> {
    const g2 = await track(makeGame({ project: syntheticProject(slides), slides, storage: g.storage }));
    await g2.audio.engine.unlock();
    await g2.game.start({ save });
    await until(g2, () => g2.game.slide?.id === 'demo.s3');
    return g2;
  }

  it('carregar em s3 (2 slides depois de s1): a música volta, tocando, e para quando acabaria (ao entrar em s5)', async () => {
    const slides = deck('onEnter');
    const { g, save } = await savedAtS3(slides);
    const g2 = await load(g, slides, save);
    await until(g2, () => g2.audio.engine.carrying === 1);
    const el = [...document.querySelectorAll<HTMLMediaElement>('[data-nv-carry] audio')].find(
      (e) => e.src.includes(ASSET) && !e.paused,
    );
    expect(el?.loop).toBe(true);
    void g2.game.goto('demo.s4');
    await until(g2, () => g2.game.slide?.id === 'demo.s4');
    expect(g2.audio.engine.carrying).toBe(1);
    void g2.game.goto('demo.s5');
    await until(g2, () => g2.game.slide?.id === 'demo.s5');
    expect(g2.audio.engine.carrying).toBe(0);
  });

  it('a música tocada pela timeline (Iniciar automaticamente) também volta', async () => {
    const slides = deck('timeline');
    const { g, save } = await savedAtS3(slides);
    const g2 = await load(g, slides, save);
    await until(g2, () => g2.audio.engine.carrying === 1);
  });

  it('a que só toca por um BOTÃO (dependia do jogador) não volta; nem a de além do alcance (N)', async () => {
    const slides = deck('button');
    const { g, save } = await savedAtS3(slides);
    const g2 = await load(g, slides, save);
    await g2.sched.advance(300, 16);
    expect(g2.audio.engine.carrying).toBe(0);
    // N = 2 (s1 e s2): em s3 já teria parado
    const short = deck('onEnter', 2);
    const r = await savedAtS3(short);
    const g3 = await load(r.g, short, r.save);
    await g3.sched.advance(300, 16);
    expect(g3.audio.engine.carrying).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// J07 — "Pular minigames" ligado no MEIO do minigame: ao voltar da pausa, o cartão
// ---------------------------------------------------------------------------------------------------------------------

describe('J07 — Pular minigames ligado no meio do minigame', { timeout: 30_000 }, () => {
  async function heliGame(
    cards: string[],
    counters: { exits: number },
  ): Promise<{
    g: TestGame;
    ctx: () => ModuleContext | null;
  }> {
    let ctx: ModuleContext | null = null;
    const slides: Slide[] = [
      simpleSlide('demo.s1', {
        module: { module: 'heli', onWin: [{ do: 'goto', slide: 'demo.s3' }], onLose: [] },
      }),
      simpleSlide('demo.s2'),
      simpleSlide('demo.s3'),
    ];
    const p = syntheticProject(slides);
    p.modules = [{ id: 'heli', entry: 'builtin:heli', title: 'Heli' }];
    const g = await track(
      makeGame({
        project: p,
        slides,
        modules: [
          defineModule({
            id: 'heli',
            onEnter(c) {
              ctx = c;
            },
            onExit() {
              counters.exits++;
            },
          }),
        ],
        ui: {
          message: () => Promise.resolve(),
          challenge: (c) => {
            cards.push(String(c.module));
            return Promise.resolve('win');
          },
        },
      }),
    );
    await g.game.start();
    await until(g, () => ctx !== null);
    return { g, ctx: () => ctx };
  }

  /** As Configurações mudam a preferência no perfil do jogador — o MESMO objeto que o jogo recebeu. */
  const prefsOf = (g: TestGame): { storyMode?: boolean } =>
    (g.game as unknown as { profileData: { prefs: { storyMode?: boolean } } }).profileData.prefs;

  it('pausa › Configurações › Pular minigames › voltar: o minigame vira o cartão, com os destinos do slide', async () => {
    const cards: string[] = [];
    const counters = { exits: 0 };
    const { g } = await heliGame(cards, counters);
    g.game.pause();
    prefsOf(g).storyMode = true;
    g.game.resume();
    await until(g, () => g.game.slide?.id === 'demo.s3');
    expect(cards).toEqual(['heli']);
    expect(counters.exits).toBe(1);
  });

  it('sem mudar a preferência, pausar e voltar não mexe no minigame', async () => {
    const cards: string[] = [];
    const counters = { exits: 0 };
    const { g, ctx } = await heliGame(cards, counters);
    g.game.pause();
    g.game.resume();
    await g.sched.advance(200, 16);
    expect(cards).toEqual([]);
    expect(g.game.slide?.id).toBe('demo.s1');
    ctx()?.go.win();
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// codigo-02 — `Game.save(auto…, { current: true })` grava o estado de AGORA (o "Atualizar" da versão nova)
// ---------------------------------------------------------------------------------------------------------------------

describe('codigo-02 — o save do "Atualizar" guarda o que o jogador fez no slide', { timeout: 30_000 }, () => {
  it('compra na loja → save no automático com `current` → Continuar volta com Dinheiro 70 e a Espada', async () => {
    const loja = simpleSlide('demo.s1', {
      objects: [
        button('demo.s1/1', [
          { do: 'setVar', name: 'Dinheiro', op: 'add', value: '-30' },
          { do: 'giveItem', list: 'Itens', item: '"Espada"' },
        ]),
      ],
    });
    const slides = [loja, simpleSlide('demo.s2')];
    const p = syntheticProject(slides, {
      variables: [
        { name: 'Dinheiro', type: 'number', initial: 100, scope: 'series' },
        { name: 'Itens', type: 'list', initial: [], scope: 'series' },
      ],
    });
    const g = await track(makeGame({ project: p, slides }));
    await g.game.start();
    await g.sched.advance(32, 16);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.state.vars['Dinheiro'] === 70);
    // sem `current` continua o instantâneo de ENTRADA (FORMATO §10.1)
    expect((await g.game.save('auto:demo')).vars['Dinheiro']).toBe(100);
    const saved = await g.game.save('auto:demo', { current: true });
    expect(saved.vars).toMatchObject({ Dinheiro: 70, Itens: ['Espada'] });
    expect(saved.onEnterApplied).toBe(true);
    await g.game.flush();
    const latest = (await g.storage.latest()) as SaveData;
    const g2 = await track(makeGame({ project: p, slides, storage: g.storage }));
    await g2.game.start({ save: latest });
    await until(g2, () => g2.game.slide?.id === 'demo.s1');
    expect(g2.game.state.vars).toMatchObject({ Dinheiro: 70, Itens: ['Espada'] });
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// codigo-03 / codigo-07 no jogo — a variável com tipo trocado funciona depois de carregar; o Voltar sai do slide
// ---------------------------------------------------------------------------------------------------------------------

describe('codigo-03 e codigo-07 no jogo de verdade', { timeout: 30_000 }, () => {
  it('codigo-03: save da v1 (pontos = "30", Texto) carregado na v2 (Número): pontos + 10 = 40; pontos ≥ 35 vale', async () => {
    const s1 = simpleSlide('demo.s1', {
      objects: [
        button('demo.s1/1', [
          { do: 'setVar', name: 'pontos', op: 'add', value: '10' },
          { do: 'setVar', name: 'ok', op: 'set', value: 'pontos >= 35' },
        ]),
      ],
    });
    const slides = [s1, simpleSlide('demo.s2')];
    const v1 = syntheticProject(slides, {
      variables: [
        { name: 'pontos', type: 'string', initial: '', scope: 'series' },
        { name: 'ok', type: 'boolean', initial: false, scope: 'series' },
      ],
    });
    const g = await track(makeGame({ project: v1, slides }));
    await g.game.start();
    g.game.setVar('pontos', '30');
    const save = await g.game.save('1');
    const v2 = syntheticProject(slides, {
      variables: [
        { name: 'pontos', type: 'number', initial: 0, scope: 'series' },
        { name: 'ok', type: 'boolean', initial: false, scope: 'series' },
      ],
    });
    const g2 = await track(makeGame({ project: v2, slides, storage: g.storage }));
    await g2.game.start({ save });
    await until(g2, () => g2.game.slide?.id === 'demo.s1');
    expect(g2.game.state.vars['pontos']).toBe(30);
    await g2.sched.advance(32, 16);
    g2.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g2, () => g2.game.state.vars['pontos'] === 40);
    expect(g2.game.state.vars['ok']).toBe(true);
    expect(g2.game.errors().filter((e) => /pontos/.test(e))).toEqual([]);
  });

  it('codigo-07: s10 → s11 → s13 (Voltar = lastViewed), s11 apagado → s13: depois de carregar, o Voltar vai a s10', async () => {
    const slides = [
      simpleSlide('demo.s10'),
      simpleSlide('demo.s11'),
      simpleSlide('demo.s12'),
      simpleSlide('demo.s13', { objects: [button('demo.s13/1', [{ do: 'lastViewed' }])] }),
    ];
    const g = await track(makeGame({ project: syntheticProject(slides), slides }));
    await g.game.start();
    for (const id of ['demo.s11', 'demo.s13']) {
      void g.game.goto(id);
      await until(g, () => g.game.slide?.id === id);
    }
    const save = await g.game.save('1');
    const v2 = slides.filter((s) => s.id !== 'demo.s11');
    const p2 = syntheticProject(v2, { redirects: { slides: { 'demo.s11': 'demo.s13' } } });
    const g2 = await track(makeGame({ project: p2, slides: v2, storage: g.storage }));
    await g2.game.start({ save });
    await until(g2, () => g2.game.slide?.id === 'demo.s13');
    expect(g2.game.state.history).toEqual(['demo.s10', 'demo.s13']);
    await g2.sched.advance(32, 16);
    g2.game.input({ type: 'click', object: 'demo.s13/1', t: 0 });
    await until(g2, () => g2.game.slide?.id === 'demo.s10');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// codigo-08 — a troca de versão no meio da partida não dispara a Regra por uma variável RENOMEADA
// ---------------------------------------------------------------------------------------------------------------------

describe('codigo-08 — adoptProject faz a linha de base das Regras (como o carregar)', { timeout: 30_000 }, () => {
  function proj(slides: Slide[], name: string, aliases?: string[]): Project {
    const p = syntheticProject(slides);
    p.variables = [
      ...p.variables,
      { name, type: 'number', initial: 5, scope: 'series', ...(aliases ? { aliases } : {}) },
      { name: 'Disparos', type: 'number', initial: 0, scope: 'series' },
    ];
    (p.chapters[0] as Project['chapters'][number]).watches = [
      { id: 'w1', vars: [name], actions: [{ do: 'setVar', name: 'Disparos', op: 'add', value: '1' }] },
    ];
    return p;
  }

  it('ouro → moedas (aliases): adotar a versão nova e navegar não dispara; mexer em moedas dispara 1×', async () => {
    const slides = [
      simpleSlide('demo.s1', { objects: [button('demo.s1/1', [{ do: 'goto', slide: 'demo.s2' }])] }),
      simpleSlide('demo.s2', {
        objects: [button('demo.s2/1', [{ do: 'setVar', name: 'moedas', op: 'add', value: '1' }])],
      }),
    ];
    const g = await track(makeGame({ project: proj(slides, 'ouro'), slides }));
    await g.game.start();
    await g.sched.advance(32, 16);
    g.game.adoptProject?.(proj(slides, 'moedas', ['ouro']));
    expect(g.game.state.vars['moedas']).toBe(5);
    g.game.input({ type: 'click', object: 'demo.s1/1', t: 0 });
    await until(g, () => g.game.slide?.id === 'demo.s2');
    await g.sched.advance(64, 16);
    expect(g.game.state.vars['Disparos']).toBe(0);
    g.game.input({ type: 'click', object: 'demo.s2/1', t: 0 });
    await until(g, () => g.game.state.vars['Disparos'] === 1);
  });
});
