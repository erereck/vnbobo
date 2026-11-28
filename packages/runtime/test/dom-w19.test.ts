// @vitest-environment happy-dom
/**
 * W19 (3ª rodada da caça a bugs) — consertos do grupo player no runtime (`dom/game-runtime.ts`, `dom/audio.ts`), com o
 * jogo de verdade (happy-dom). Cada bloco nomeia o achado (`local/.cache/w19/CONFIRM.*.json`, privado). Projetos
 * SINTÉTICOS.
 */
import type { Action, Behavior, Chapter, ObjectId, Project, SceneObject, Slide } from '@vnbobo/format';
import { afterEach, describe, expect, it } from 'vitest';
import { RUNTIME_CONFIG } from '../src/core/index.ts';
import { createAudioEngine, resolvingSlideSource, type AudioContextLike } from '../src/index.ts';
import {
  fakeAudioContext,
  makeGame,
  memorySource,
  simpleSlide,
  syntheticProject,
  until,
  type TestGame,
} from './dom-support.ts';
import { vnFixture } from './f5-support.ts';

const games: TestGame[] = [];
afterEach(() => {
  for (const g of games.splice(0)) g.dispose();
  for (const el of document.querySelectorAll('[data-nv-carry]')) el.remove();
});
async function track(p: Promise<TestGame>): Promise<TestGame> {
  const g = await p;
  games.push(g);
  return g;
}

function box(id: string, x: number): SceneObject {
  return {
    id,
    name: id,
    kind: 'shape',
    x,
    y: 100,
    w: 100,
    h: 60,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#336699' },
  } as SceneObject;
}

/** Entrada "Aparecer" + esmaecer de `ms` (o "Esmaecer"/"Voar" dos parágrafos). */
const appear = (ms: number): Behavior[] => [
  { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
  { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: ms },
];
const entr = (object: string, ms = 300) => ({
  target: { object },
  class: 'entr' as const,
  start: 'click' as const,
  delay: 0,
  behaviors: appear(ms),
});

// ---------------------------------------------------------------------------------------------------------------------
// PPTX-01 — apresentação COMUM (fora do quiosque): o clique mostra os grupos "Ao Clicar" antes de trocar de slide
// ---------------------------------------------------------------------------------------------------------------------

describe('PPTX-01 — animações "Ao Clicar" de um PowerPoint comum (não quiosque)', { timeout: 30_000 }, () => {
  /** s1: título sem animação + corpo com 3 parágrafos "Ao Clicar" (avanço "Ao clicar com o mouse"); s2 depois. */
  function deck(): Slide[] {
    const s1 = simpleSlide('demo.s1', {
      advance: { onClick: true },
      objects: [box('demo.s1/1', 0), box('demo.s1/2', 120), box('demo.s1/3', 240), box('demo.s1/4', 360)],
      timeline: {
        main: [
          { trigger: 'click', effects: [entr('demo.s1/2')] },
          { trigger: 'click', effects: [entr('demo.s1/3')] },
          { trigger: 'click', effects: [entr('demo.s1/4')] },
        ],
      },
    });
    return [s1, simpleSlide('demo.s2', { advance: { onClick: true } }), simpleSlide('demo.s3')];
  }
  async function play(kiosk: boolean): Promise<{ g: TestGame; vis: (id: string) => string | undefined }> {
    const slides = deck();
    const project = syntheticProject(slides);
    project.player.kiosk = kiosk;
    const g = await track(makeGame({ project, slides }));
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s1');
    await g.sched.advance(100, 16);
    return { g, vis: (id) => g.game.view?.get(id)?.el.style.visibility };
  }

  it('cada toque mostra o próximo parágrafo; só depois do último o toque troca de slide', async () => {
    const { g, vis } = await play(false);
    expect(vis('demo.s1/1')).toBe('');
    expect(vis('demo.s1/2')).toBe('hidden');
    g.game.tap();
    await g.sched.advance(500, 16);
    // antes: o 1º toque já levava a demo.s2 e os parágrafos nunca apareciam
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(vis('demo.s1/2')).toBe('');
    expect(vis('demo.s1/3')).toBe('hidden');
    g.game.tap();
    await g.sched.advance(500, 16);
    expect(vis('demo.s1/3')).toBe('');
    expect(vis('demo.s1/4')).toBe('hidden');
    g.game.tap();
    await g.sched.advance(500, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(vis('demo.s1/4')).toBe('');
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'demo.s2');
  });

  it('toque no MEIO da entrada de um parágrafo: ela vai ao fim e o próximo já começa (como no PowerPoint)', async () => {
    const { g, vis } = await play(false);
    g.game.tap();
    await g.sched.advance(48, 16); // o 1º parágrafo ainda esmaecendo (300 ms)
    g.game.tap();
    await g.sched.advance(32, 16);
    const op = (id: string): string | undefined => g.game.view?.get(id)?.el.style.opacity;
    expect(vis('demo.s1/2')).toBe('');
    expect(op('demo.s1/2') === '' || op('demo.s1/2') === '1').toBe(true);
    expect(vis('demo.s1/3')).toBe('');
    expect(g.game.slide?.id).toBe('demo.s1');
  });

  it('controle: no QUIOSQUE (o padrão dos jogos importados) o toque fora de objeto continua sem efeito', async () => {
    const { g, vis } = await play(true);
    g.game.tap();
    await g.sched.advance(500, 16);
    expect(g.game.slide?.id).toBe('demo.s1');
    expect(vis('demo.s1/2')).toBe('hidden');
  });

  it('3 toques mostram os parágrafos, o 4º troca; no slide SEM grupos "Ao Clicar" o 1º toque já troca', async () => {
    const { g } = await play(false);
    for (let i = 0; i < 4; i++) {
      g.game.tap();
      await g.sched.advance(400, 16);
    }
    await until(g, () => g.game.slide?.id === 'demo.s2');
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'demo.s3');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// PPTX-02 — a música "Tocar entre slides" não se empilha ao voltar ao slide que a inicia
// ---------------------------------------------------------------------------------------------------------------------

describe('PPTX-02 — música "Tocar entre slides" não empilha', { timeout: 30_000 }, () => {
  const ASSET = '0123456789abcdef';
  /** s1 toca "tema" sozinho (Iniciar automaticamente, repetir, entre slides até o fim); s2 → s3 (o "Fim" volta a s1). */
  function deck(): Slide[] {
    const music = {
      id: 'demo.s1/1',
      name: 'tema',
      kind: 'media',
      x: 900,
      y: 0,
      w: 20,
      h: 20,
      media: { type: 'audio', asset: ASSET, loop: true, playAcrossSlides: 999, hideWhenStopped: true },
    } as SceneObject;
    const s1 = simpleSlide('demo.s1', {
      objects: [music],
      timeline: {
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
      },
    });
    return [s1, simpleSlide('demo.s2'), simpleSlide('demo.s3')];
  }
  const playingCopies = (): number =>
    [...document.querySelectorAll<HTMLMediaElement>('audio')].filter((e) => e.src.includes(ASSET) && !e.paused).length;

  it('cada volta ao slide 1 (o "Fim" que volta ao começo, o "Jogar de novo") deixa UMA cópia tocando', async () => {
    const slides = deck();
    const g = await track(makeGame({ project: syntheticProject(slides), slides }));
    await g.audio.engine.unlock();
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s1' && playingCopies() === 1);
    for (let lap = 1; lap <= 3; lap++) {
      for (const id of ['demo.s2', 'demo.s3', 'demo.s1']) {
        void g.game.goto(id);
        await until(g, () => g.game.slide?.id === id);
        await g.sched.advance(64, 16);
      }
      // antes: 1 → 2 → 3 → 4 cópias (a do carry continuava e o slide 1 tocava outra)
      expect(playingCopies(), `volta ${lap}`).toBe(1);
      expect(g.audio.engine.carrying, `volta ${lap}`).toBe(0);
    }
    // saindo do slide 1 de novo: a cópia que toca é a do carry (uma só)
    void g.game.goto('demo.s2');
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.audio.engine.carrying).toBe(1);
    expect(playingCopies()).toBe(1);
  });

  it('a pausa sobreposta que toca o MESMO arquivo não cala a música do carry (ela some com a pausa)', async () => {
    const slides = deck();
    const pause = simpleSlide('demo.s9', {
      hidden: true,
      kind: 'system',
      objects: [
        {
          id: 'demo.s9/1',
          name: 'tema da pausa',
          kind: 'media',
          x: 900,
          y: 0,
          w: 20,
          h: 20,
          media: { type: 'audio', asset: ASSET, hideWhenStopped: true },
        } as SceneObject,
      ],
      onEnter: [{ do: 'media', target: 'demo.s9/1', op: 'play' } as Action],
    });
    const all = [...slides, pause];
    const project = syntheticProject(all);
    (project.chapters[0] as Chapter).pauseSlide = 'demo.s9';
    const g = await track(makeGame({ project, slides: all }));
    await g.audio.engine.unlock();
    await g.game.start();
    await until(g, () => g.game.slide?.id === 'demo.s1' && playingCopies() === 1);
    void g.game.goto('demo.s2');
    await until(g, () => g.game.slide?.id === 'demo.s2');
    expect(g.audio.engine.carrying).toBe(1);
    const carried = (): HTMLMediaElement | undefined =>
      [...document.querySelectorAll<HTMLMediaElement>('[data-nv-carry] audio')].find((e) => e.src.includes(ASSET));
    g.game.pause();
    // a pausa suspende o carry e toca o tema dela (a cópia da pausa, na sobreposição)
    await until(g, () => g.game.paused && playingCopies() === 1 && carried()?.paused === true);
    await g.sched.advance(200, 16);
    // antes do ajuste: a mídia da pausa parava a do carry (carrying 0) e a música não voltava no Continuar
    expect(g.audio.engine.carrying).toBe(1);
    g.game.resume();
    await until(g, () => !g.game.paused && carried()?.paused === false);
    expect(g.audio.engine.carrying).toBe(1);
    expect(playingCopies()).toBe(1);
  });

  it('motor: levar ao carry outra cópia com a MESMA chave para a anterior; chaves diferentes convivem', async () => {
    const { engine } = (() => {
      const ctx = fakeAudioContext();
      return { engine: createAudioEngine({ context: () => ctx as unknown as AudioContextLike }) };
    })();
    await engine.unlock();
    const mk = async (): Promise<HTMLAudioElement> => {
      const el = document.createElement('audio');
      document.body.appendChild(el);
      await el.play();
      return el;
    };
    const a = await mk();
    const b = await mk();
    const c = await mk();
    engine.carry(a, 999, { key: 'tema' });
    engine.carry(b, 999, { key: 'tema' });
    expect(engine.carrying).toBe(1);
    expect(a.paused).toBe(true);
    expect(b.paused).toBe(false);
    engine.carry(c, 999, { key: 'outra' });
    expect(engine.carrying).toBe(2);
    engine.stopCarry('tema');
    expect(engine.carrying).toBe(1);
    expect(b.paused).toBe(true);
    expect(c.paused).toBe(false);
    // sem chave: nunca trocada (o comportamento de antes)
    const d = await mk();
    const e = await mk();
    engine.carry(d, 5);
    engine.carry(e, 5);
    expect(engine.carrying).toBe(3);
    engine.stopCarry();
    expect(engine.carrying).toBe(0);
    engine.destroy();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// REG3-02 — o ▶ some enquanto o "Só deixar avançar quando…" segura o avanço
// ---------------------------------------------------------------------------------------------------------------------

describe('REG3-02 — o ▶ e o "Só deixar avançar quando…"', { timeout: 30_000 }, () => {
  const ARROW = 'layout:fala/6' as ObjectId;
  async function gated(when: string | undefined): Promise<{ g: TestGame; arrow: () => string | undefined }> {
    const { project, section } = vnFixture();
    const slides = section.slides;
    const s1 = slides.find((s) => s.id === 'cena.s1') as Slide;
    if (when !== undefined) s1.advance = { ...s1.advance, when };
    project.variables = [...project.variables, { name: 'Chave', type: 'boolean', initial: false, scope: 'series' }];
    // o ▶ da Caixa padrão do editor: sem clique próprio (o da fixture é botão — `ui` com `next`)
    const arrowObj = (project as Project).layouts?.find((l) => l.id === 'fala')?.objects?.find((x) => x.id === ARROW);
    if (!arrowObj) throw new Error('fixture sem o ▶');
    delete arrowObj.on;
    delete arrowObj.ui;
    const src = resolvingSlideSource(memorySource(slides), project);
    const g = await track(makeGame({ project, slides, extra: { slides: src } }));
    await g.game.start({ slide: 'cena.s1' });
    return { g, arrow: () => g.game.view?.get(ARROW)?.el.style.visibility };
  }

  it('condição falsa: o ▶ não aparece no fim do texto e o toque não avança; ela vale → o ▶ volta e o toque avança', async () => {
    const { g, arrow } = await gated('Chave');
    await g.sched.advance(1500, 16);
    // antes: o ▶ aparecia ('') prometendo o toque, e tocar nele não fazia nada
    expect(arrow()).toBe('hidden');
    g.game.tap();
    await g.sched.advance(300, 16);
    expect(g.game.slide?.id).toBe('cena.s1');
    expect(arrow()).toBe('hidden');
    g.game.setVar('Chave', true);
    await until(g, () => arrow() === '');
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'cena.s2');
  });

  it('a condição que volta a ficar falsa esconde o ▶ de novo', async () => {
    const { g, arrow } = await gated('Chave');
    g.game.setVar('Chave', true);
    await g.sched.advance(1500, 16);
    expect(arrow()).toBe('');
    g.game.setVar('Chave', false);
    await until(g, () => arrow() === 'hidden');
  });

  it('condição que FALHA ao avaliar não segura (o avanço fica liberado e o ▶ aparece)', async () => {
    const { g, arrow } = await gated('NaoExiste >= (');
    await g.sched.advance(1500, 16);
    expect(arrow()).toBe('');
    g.game.tap();
    await until(g, () => g.game.slide?.id === 'cena.s2');
  });

  it('controle: sem a condição o ▶ aparece no fim do texto', async () => {
    const { g, arrow } = await gated(undefined);
    await g.sched.advance(32);
    expect(arrow()).toBe('hidden');
    await g.sched.advance(1500, 16);
    expect(arrow()).toBe('');
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// SES-01 — o cache de sons decodificados tem teto e esvazia fora do jogo
// ---------------------------------------------------------------------------------------------------------------------

describe('SES-01 — sons do "Tocar som…" não ficam na memória para sempre', { timeout: 30_000 }, () => {
  /** Contexto falso cujos buffers têm o tamanho de verdade (10 s mono a 48 kHz = 1,83 MB) e contam as decodificações. */
  function sizedContext(seconds = 10) {
    const base = fakeAudioContext();
    const decoded: string[] = [];
    const started: unknown[] = [];
    const ctx = {
      ...base,
      decodeAudioData(b: ArrayBuffer) {
        decoded.push(new TextDecoder().decode(b));
        return Promise.resolve({
          length: seconds * 48_000,
          numberOfChannels: 1,
          sampleRate: 48_000,
          duration: seconds,
        });
      },
      createBufferSource() {
        const src = {
          buffer: null as unknown,
          onended: null as null | (() => void),
          connect: () => undefined,
          disconnect: () => undefined,
          start: () => started.push(src.buffer),
          stop: () => src.onended?.(),
        };
        return src;
      },
    };
    return { ctx, decoded, started };
  }
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  const ONE = 10 * 48_000 * 4;

  it('motor: passando do teto, saem os sons usados há mais tempo; o recente fica (sem baixar de novo)', async () => {
    const { ctx, decoded } = sizedContext();
    const engine = createAudioEngine({
      context: () => ctx as unknown as AudioContextLike,
      fetch: (url) => Promise.resolve(new TextEncoder().encode(url).buffer as ArrayBuffer),
      sfxCacheBytes: 3 * ONE,
    });
    await engine.unlock();
    for (let i = 0; i < 100; i++) {
      engine.sfx(`/voz/${i}.m4a`);
      await settle();
    }
    expect(decoded).toHaveLength(100);
    // antes: 100 sons = 183 MB guardados até fechar o jogo
    expect(engine.soundCacheBytes).toBeLessThanOrEqual(3 * ONE);
    expect(engine.soundCacheBytes).toBeGreaterThan(0);
    // o mais recente continua no cache: tocar de novo não decodifica
    engine.sfx('/voz/99.m4a');
    await settle();
    expect(decoded).toHaveLength(100);
    // o antigo saiu: tocar de novo baixa e decodifica outra vez
    engine.sfx('/voz/0.m4a');
    await settle();
    expect(decoded).toHaveLength(101);
    engine.destroy();
  });

  it('motor: o uso renova (LRU); um som maior que o teto toca e não fica; releaseSounds esvazia', async () => {
    const { ctx, decoded, started } = sizedContext();
    const engine = createAudioEngine({
      context: () => ctx as unknown as AudioContextLike,
      fetch: (url) => Promise.resolve(new TextEncoder().encode(url).buffer as ArrayBuffer),
      sfxCacheBytes: 2 * ONE,
    });
    await engine.unlock();
    engine.sfx('/a');
    await settle();
    engine.sfx('/b');
    await settle();
    engine.sfx('/a'); // /a passa a ser o mais recente
    await settle();
    engine.sfx('/c'); // passa do teto: sai /b (o usado há mais tempo), não /a
    await settle();
    expect(decoded).toEqual(['/a', '/b', '/c']);
    engine.sfx('/a');
    await settle();
    expect(decoded).toHaveLength(3);
    engine.sfx('/b');
    await settle();
    expect(decoded).toHaveLength(4);
    expect(started).toHaveLength(6); // todos tocaram
    engine.releaseSounds?.();
    expect(engine.soundCacheBytes).toBe(0);
    engine.sfx('/a');
    await settle();
    expect(decoded).toHaveLength(5);
    // teto menor que um som: toca e não fica
    const tiny = createAudioEngine({
      context: () => sizedContext().ctx as unknown as AudioContextLike,
      fetch: () => Promise.resolve(new ArrayBuffer(4)),
      sfxCacheBytes: ONE / 2,
    });
    await tiny.unlock();
    tiny.sfx('/grande');
    await settle();
    expect(tiny.soundCacheBytes).toBe(0);
    tiny.destroy();
    engine.destroy();
  });

  it('o padrão do teto é o da configuração (16 MiB) e a decodificação que falha não conta', async () => {
    expect(RUNTIME_CONFIG.sfxCacheBytes).toBe(16 * 1024 * 1024);
    const { ctx } = sizedContext();
    let fail = true;
    const engine = createAudioEngine({
      context: () => ctx as unknown as AudioContextLike,
      fetch: () => (fail ? Promise.reject(new Error('sem internet')) : Promise.resolve(new ArrayBuffer(4))),
      log: () => undefined,
    });
    await engine.unlock();
    engine.sfx('/x');
    await settle();
    expect(engine.soundCacheBytes).toBe(0);
    fail = false;
    engine.sfx('/x');
    await settle();
    expect(engine.soundCacheBytes).toBe(ONE);
    engine.destroy();
  });

  it('jogo: a ação "Tocar som…" de cada fala decodifica; voltar ao título devolve o cache', async () => {
    const { ctx } = sizedContext();
    const engine = createAudioEngine({
      context: () => ctx as unknown as AudioContextLike,
      fetch: (url) => Promise.resolve(new TextEncoder().encode(url).buffer as ArrayBuffer),
    });
    const assets = ['aaaaaaaaaaaaaaa1', 'aaaaaaaaaaaaaaa2', 'aaaaaaaaaaaaaaa3'];
    const slides = assets.map((asset, i) =>
      simpleSlide(`demo.s${i + 1}`, { onEnter: [{ do: 'sound', asset } as Action] }),
    );
    const g = await track(makeGame({ project: syntheticProject(slides), slides, extra: { audio: engine } }));
    await engine.unlock();
    await g.game.start();
    for (const id of ['demo.s2', 'demo.s3']) {
      await g.sched.advance(64, 16);
      void g.game.goto(id);
      await until(g, () => g.game.slide?.id === id);
    }
    await g.sched.advance(64, 16);
    await settle();
    expect(engine.soundCacheBytes).toBe(3 * ONE);
    await g.game.halt('title');
    // antes: os sons continuavam decodificados no título (o motor vive a sessão inteira)
    expect(engine.soundCacheBytes).toBe(0);
    engine.destroy();
  });
});
