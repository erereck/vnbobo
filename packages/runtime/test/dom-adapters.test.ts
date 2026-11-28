// @vitest-environment happy-dom
/**
 * Adaptadores de navegador (T10): armazenamento (memória), áudio (contexto falso), entrada,
 * pré-carga e fonte de slides por fetch. IndexedDB e áudio reais: testes do player no Edge.
 */
import { SAVE_FORMAT_VERSION, type BuildManifest, type SaveData, type Slide } from '@vnbobo/format';
import { createStage, renderSlide, type SlideView } from '@vnbobo/render';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BGM_RETRY_DELAYS_MS,
  DEFAULT_BINDINGS,
  attachInput,
  createAudioEngine,
  createFetchSlideSource,
  createMemoryBackend,
  createPreloader,
  createSaveStore,
  runTransition,
  TOUCH_CURSOR_EVENT,
  type AttachInputOptions,
  type AudioContextLike,
  type InputEvent,
  type TouchCursorDetail,
} from '../src/index.ts';
import {
  ASSETS,
  FIXTURE,
  FIXTURE_SECTION,
  clone,
  fakeAudio,
  fakeAudioContext,
  fakeMedia,
  flush,
  simpleSlide,
  type FakeMedia,
} from './dom-support.ts';

function save(slot: string, timestamp: string, extra: Partial<SaveData> = {}): SaveData {
  return {
    formatVersion: SAVE_FORMAT_VERSION,
    projectId: 'minimal',
    slotId: slot,
    timestamp,
    slideId: 'demo.s257',
    chapterId: 'demo',
    vars: {},
    world: { objects: {}, identities: {} },
    callStack: [],
    history: ['demo.s257'],
    bgm: null,
    playtimeMs: 0,
    ...extra,
  };
}

describe('createSaveStore (memória)', () => {
  it('latest() e latest({chapter}); auto:<capítulo>; lista; outro projeto e lixo são ignorados', async () => {
    const backend = createMemoryBackend();
    const store = createSaveStore('minimal', backend);
    expect(await store.latest()).toBeNull();
    await store.write(save('1', '2026-10-12T10:00:00.000Z'));
    await store.write(save('auto:demo', '2026-10-12T11:00:00.000Z'));
    await store.write(save('auto:ep2', '2026-10-12T12:00:00.000Z', { chapterId: 'ep2', slideId: 'demo.s256' }));
    expect((await store.latest())?.slotId).toBe('auto:ep2');
    expect((await store.latest({ chapter: 'demo' }))?.slotId).toBe('auto:demo');
    expect((await store.list()).map((s) => s.slot)).toEqual(['1', 'auto:demo', 'auto:ep2']);
    await backend.set('novelo:minimal:save:2', { lixo: true });
    await backend.set('novelo:minimal:save:3', { ...save('3', '2026-10-13T00:00:00.000Z'), projectId: 'outro' });
    expect((await store.list()).length).toBe(3);
    await expect(store.write({ ...save('1', 'x'), projectId: 'outro' })).rejects.toThrow();
    await store.remove('auto:ep2');
    expect((await store.latest())?.slotId).toBe('auto:demo');
    // prefixo por projeto: outro jogo na mesma origem não vê nada
    expect(await createSaveStore('outro', backend).latest()).toBeNull();
  });

  it('profile()/saveProfile(): vazio por padrão, persiste e é migrado/validado', async () => {
    const backend = createMemoryBackend();
    const store = createSaveStore('minimal', backend);
    const p = await store.profile();
    expect(p.completedChapters).toEqual([]);
    p.completedChapters.push('demo');
    p.prefs.storyMode = true;
    await store.saveProfile(p);
    const q = await createSaveStore('minimal', backend).profile();
    expect(q.completedChapters).toEqual(['demo']);
    expect(q.prefs.storyMode).toBe(true);
    await backend.set('novelo:minimal:profile', { estragado: 1 });
    expect((await store.profile()).completedChapters).toEqual([]);
  });
});

describe('createAudioEngine (contexto falso)', () => {
  const track = { id: 'Tema', asset: '0123456789abcdef', url: '/m/tema.mp3', volume: 0.5 };

  it('nada toca antes do destravamento; o último pedido começa no unlock', async () => {
    const { engine, created } = fakeAudio();
    engine.music(track);
    expect(created.length).toBe(0);
    expect(engine.currentTrack).toBe('Tema');
    await engine.unlock();
    expect(created.length).toBe(1);
    expect(created[0]?.plays).toBe(1);
  });

  it('mesma faixa não reinicia; terminada (sem loop) recomeça; volume diferente faz rampa', async () => {
    const { engine, ctx, created } = fakeAudio();
    await engine.unlock();
    engine.music(track);
    engine.music(track);
    expect(created.length).toBe(1);
    expect(engine.currentTrack).toBe('Tema');
    // rampa de volume sem reiniciar
    const gainsBefore = ctx.gains.length;
    engine.music(track, { volume: 0.5 });
    expect(created.length).toBe(1);
    const g = ctx.gains[gainsBefore - 1];
    expect(g?.gain.events.some((e) => e.type === 'ramp' && Math.abs(e.value - 0.25) < 1e-9)).toBe(true);
    // faixa sem loop que terminou recomeça
    engine.music({ ...track, id: 'Fim', loop: false, url: '/m/fim.mp3' });
    expect(created.length).toBe(2);
    created[1]?.fire('ended');
    expect(engine.currentTrack).toBeNull();
    engine.music({ ...track, id: 'Fim', loop: false, url: '/m/fim.mp3' });
    expect(created.length).toBe(3);
    engine.music(null);
    expect(engine.currentTrack).toBeNull();
  });

  it('trocar de faixa reaproveita as vozes (no máximo 3 <audio>; o Chromium não coleta os capturados)', async () => {
    const { engine, created, ctx } = fakeAudio();
    await engine.unlock();
    for (let i = 0; i < 20; i++) engine.music({ ...track, id: i % 2 ? 'A' : 'B', url: i % 2 ? '/a.mp3' : '/b.mp3' });
    expect(created.length).toBeLessThanOrEqual(3);
    expect(ctx.sources.length).toBe(created.length);
    expect(engine.currentTrack).toBe('A');
    expect(created.filter((m) => !m.paused).length).toBeGreaterThanOrEqual(1);
  });

  /**
   * Regra do NAVEGADOR (HTML, "removed from a document"): mídia fora do documento é pausada. O
   * happy-dom não a aplica, então o teste a aplica depois de cada mudança de DOM — foi assim que o
   * carry antigo (que DESANEXAVA o elemento) passou aqui e falhou no Edge.
   */
  const browserPausesDetached = (...els: HTMLMediaElement[]): void => {
    for (const m of els) if (!m.isConnected) m.pause();
  };
  const playingAudio = async (parent: HTMLElement): Promise<HTMLAudioElement> => {
    const el = document.createElement('audio');
    parent.appendChild(el);
    await el.play();
    return el;
  };

  it('carry: a mídia é MOVIDA para um contêiner no documento (fora da raiz do slide) e continua tocando', async () => {
    const { engine } = fakeAudio();
    await engine.unlock();
    const slideRoot = document.createElement('div');
    document.body.appendChild(slideRoot);
    const el = await playingAudio(slideRoot);
    engine.carry(el, 1);
    slideRoot.remove(); // `SlideView.dispose()` do slide de origem
    browserPausesDetached(el);
    expect(el.isConnected).toBe(true);
    expect(el.closest('[data-nv-carry]')).not.toBeNull();
    expect(slideRoot.contains(el)).toBe(false);
    expect(el.paused).toBe(false);
    expect(engine.carrying).toBe(1);
    engine.slideEntered(); // 2º slide (o de destino): continua
    expect(engine.carrying).toBe(1);
    expect(el.paused).toBe(false);
    engine.slideEntered(); // 3º: para e sai do contêiner
    expect(engine.carrying).toBe(0);
    expect(el.paused).toBe(true);
    expect(el.isConnected).toBe(false);
    engine.destroy();
  });

  it('carry: recorte do FIM (trimEndMs) continua valendo; loop volta ao trimStartMs; suspend/stopCarry/stopSfx', async () => {
    const { engine } = fakeAudio();
    await engine.unlock();
    const withDuration = async (loop: boolean): Promise<HTMLAudioElement> => {
      const el = await playingAudio(document.body);
      Object.defineProperty(el, 'duration', { value: 10, configurable: true });
      el.loop = loop;
      el.currentTime = 5;
      return el;
    };
    // sem loop: para em duração − trimEnd (10 − 2 = 8 s)
    const once = await withDuration(false);
    engine.carry(once, 999, { trimStartMs: 1000, trimEndMs: 2000 });
    once.currentTime = 7.0;
    once.dispatchEvent(new Event('timeupdate'));
    expect(engine.carrying).toBe(1);
    once.currentTime = 8.0;
    once.dispatchEvent(new Event('timeupdate'));
    expect(engine.carrying).toBe(0);
    expect(once.paused).toBe(true);
    // com loop: volta ao início do recorte (1 s) e continua no carry
    const looped = await withDuration(true);
    engine.carry(looped, 999, { trimStartMs: 1000, trimEndMs: 2000 });
    looped.currentTime = 8.2;
    looped.dispatchEvent(new Event('timeupdate'));
    expect(engine.carrying).toBe(1);
    expect(looped.currentTime).toBe(1);
    expect(looped.paused).toBe(false);
    // pausa do jogo suspende; voltar retoma; stopCarry e stopSfx param
    engine.suspend();
    expect(looped.paused).toBe(true);
    engine.resume();
    expect(looped.paused).toBe(false);
    engine.stopCarry();
    expect(engine.carrying).toBe(0);
    expect(looped.isConnected).toBe(false);
    const b = await playingAudio(document.body);
    engine.carry(b, 999);
    engine.stopSfx();
    expect(engine.carrying).toBe(0);
    expect(b.paused).toBe(true);
    engine.destroy();
  });

  it('carry com volume/canal: mudar o volume (mestre ou canal) reaplica no elemento; onVolumeChange avisa', async () => {
    const { engine } = fakeAudio();
    await engine.unlock();
    const changes: number[] = [];
    const off = engine.onVolumeChange?.(() => changes.push(engine.channelVolume('music')));
    const music = await playingAudio(document.body);
    const fx = await playingAudio(document.body);
    const bare = await playingAudio(document.body);
    music.volume = 0.5;
    fx.volume = 0.8;
    bare.volume = 0.3;
    engine.carry(music, 5, { volume: 0.5, channel: 'music' });
    engine.carry(fx, 5, { volume: 0.8 }); // canal padrão: efeitos
    engine.carry(bare, 5); // sem volume: o motor não mexe
    engine.setChannelVolume('music', 0.5);
    expect(music.volume).toBeCloseTo(0.25);
    expect(fx.volume).toBeCloseTo(0.8);
    engine.setChannelVolume('sfx', 0);
    expect(fx.volume).toBe(0);
    engine.setMasterVolume(0.5);
    expect(music.volume).toBeCloseTo(0.125);
    expect(bare.volume).toBeCloseTo(0.3);
    expect(changes).toEqual([0.5, 0.5, 0.25]);
    off?.();
    engine.setChannelVolume('music', 1);
    expect(changes.length).toBe(3);
    expect(music.volume).toBeCloseTo(0.25);
    engine.destroy();
  });

  it('sfx decodifica uma vez por URL; volume mestre e de canal', async () => {
    const { engine, ctx } = fakeAudio();
    await engine.unlock();
    engine.sfx('/m/a.wav');
    engine.sfx('/m/a.wav');
    await flush();
    expect(ctx.buffers).toBe(1);
    engine.setMasterVolume(0.5);
    engine.setChannelVolume('sfx', 0.5);
    expect(engine.channelVolume('sfx')).toBeCloseTo(0.25);
    engine.destroy();
    expect(ctx.state).toBe('closed');
  });

  /** Motor com a rede (evento `online`) e o `fetch` dos SFX trocáveis; `<audio>` falsos. */
  const netAudio = (fetchBytes: (url: string) => Promise<ArrayBuffer> = () => Promise.resolve(new ArrayBuffer(8))) => {
    const ctx = fakeAudioContext();
    const created: FakeMedia[] = [];
    const network = new EventTarget();
    const logs: string[] = [];
    const engine = createAudioEngine({
      context: () => ctx as unknown as AudioContextLike,
      createAudio: () => {
        const m = fakeMedia();
        created.push(m);
        return m as unknown as HTMLAudioElement;
      },
      fetch: fetchBytes,
      network,
      log: (_l, m) => logs.push(m),
    });
    return { engine, ctx, created, network, logs };
  };

  it('queda de rede (W7): a faixa que deu ERRO é tentada de novo no `online` (mesma URL, toca) e para de tentar quando toca', async () => {
    const { engine, created, network } = netAudio();
    await engine.unlock();
    engine.music(track);
    const el = created[0] as FakeMedia;
    expect(el.plays).toBe(1);
    // começou sem internet: o <audio> dá erro (readyState 0) — a mesma faixa NÃO reiniciava, a música sumia
    el.fire('error');
    expect(engine.currentTrack).toBe('Tema');
    engine.music(track); // a zona pede a mesma faixa: tenta de novo (não fica em silêncio)
    expect(el.plays).toBe(2);
    el.fire('error');
    // a internet volta: tenta na hora, com a mesma URL
    el.src = '';
    network.dispatchEvent(new Event('online'));
    expect(el.src).toBe('/m/tema.mp3');
    expect(el.plays).toBe(3);
    // tocou: a falha acabou (outro `online` não recarrega nada)
    el.fire('playing');
    network.dispatchEvent(new Event('online'));
    expect(el.plays).toBe(3);
    expect(created.length).toBe(1);
    engine.destroy();
  });

  it('queda de rede: sem o `online`, tenta por TEMPO (espera crescente) e na entrada de slide; trocar de faixa cancela; a pausa não toca a tentativa', async () => {
    vi.useFakeTimers();
    try {
      const { engine, created } = netAudio();
      await engine.unlock();
      engine.music(track);
      const el = created[0] as FakeMedia;
      el.fire('error');
      vi.advanceTimersByTime(BGM_RETRY_DELAYS_MS[0] as number);
      expect(el.plays).toBe(2);
      el.fire('error');
      vi.advanceTimersByTime((BGM_RETRY_DELAYS_MS[1] as number) - 1);
      expect(el.plays).toBe(2);
      // a entrada de slide também tenta (passados BGM_RETRY_SLIDE_MS da última tentativa)
      engine.slideEntered();
      expect(el.plays).toBe(3);
      engine.slideEntered(); // logo em seguida: não martela
      expect(el.plays).toBe(3);
      el.fire('error');
      // pausado: a tentativa recarrega sem tocar; a volta da pausa toca
      engine.suspend();
      vi.advanceTimersByTime(60_000);
      const playsPaused = el.plays;
      expect(el.paused).toBe(true);
      engine.resume();
      expect(el.plays).toBe(playsPaused + 1);
      el.fire('error');
      // outra faixa: a antiga não é mais tentada (nenhuma tentativa pendente toca o elemento velho)
      engine.music({ ...track, id: 'Outra', url: '/m/outra.mp3' });
      const before = el.plays;
      vi.advanceTimersByTime(120_000);
      expect(el.plays).toBe(before);
      expect(engine.currentTrack).toBe('Outra');
      engine.destroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('queda de rede: o som curto (SFX) que não baixou é baixado de novo no próximo pedido', async () => {
    let fail = true;
    let fetches = 0;
    const { engine, ctx } = netAudio(() => {
      fetches++;
      return fail ? Promise.reject(new TypeError('Failed to fetch')) : Promise.resolve(new ArrayBuffer(8));
    });
    await engine.unlock();
    engine.sfx('/m/a.wav');
    await flush();
    expect(ctx.buffers).toBe(0);
    fail = false;
    engine.sfx('/m/a.wav');
    await flush();
    expect(fetches).toBe(2);
    expect(ctx.buffers).toBe(1);
    engine.destroy();
  });
});

describe('attachInput', () => {
  let cleanup: (() => void)[] = [];
  afterEach(() => {
    for (const c of cleanup.splice(0)) c();
  });

  function setup(
    slide: Slide,
    extra: Partial<AttachInputOptions> = {},
  ): {
    events: InputEvent[];
    view: SlideView;
    host: HTMLElement;
    setView(v: SlideView | null): void;
  } {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const stage = createStage(host, FIXTURE);
    let view: SlideView | null = renderSlide(stage.layer, slide, { project: FIXTURE, assets: ASSETS, mode: 'player' });
    const events: InputEvent[] = [];
    const detach = attachInput(stage, DEFAULT_BINDINGS, (e) => events.push(e), {
      view: () => view,
      startZone: () => view?.slide.touch?.startZone,
      coarsePointer: () => false,
      ...extra,
    });
    cleanup.push(() => {
      detach();
      stage.destroy();
      host.remove();
    });
    // happy-dom sem layout: o palco converte 1:1 (escala 1, sem deslocamento)
    return {
      events,
      view: view as SlideView,
      host,
      setView: (v) => (view = v),
    };
  }

  const pointer = (host: HTMLElement, type: string, x: number, y: number, pointerType = 'touch'): void => {
    const e = new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, pointerType, bubbles: true, button: 0 });
    host.dispatchEvent(e);
  };

  it('tecla única por ação; repetição ignorada; campo de texto focado bloqueia', () => {
    const { events } = setup(simpleSlide('demo.s1'));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', repeat: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Escape' }));
    expect(events.filter((e) => e.type === 'action')).toMatchObject([
      { action: 'pause', down: true },
      { action: 'pause', down: false },
    ]);
    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
    expect(events.filter((e) => e.type === 'action').length).toBe(2);
    input.remove();
  });

  it('foco num controle da interface: Enter/Espaço são DELE (sem ação, sem preventDefault); Esc ainda pausa', () => {
    const { events } = setup(simpleSlide('demo.s1'));
    const ui = document.createElement('div');
    ui.setAttribute('data-nv-ui', '');
    const btn = document.createElement('button');
    const range = document.createElement('input');
    range.type = 'range';
    ui.append(btn, range);
    document.body.appendChild(ui);
    const key = (target: EventTarget, code: string): KeyboardEvent => {
      const e = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
      target.dispatchEvent(e);
      target.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
      return e;
    };
    btn.focus();
    expect(key(btn, 'Enter').defaultPrevented).toBe(false);
    expect(key(btn, 'Space').defaultPrevented).toBe(false);
    expect(key(range, 'ArrowRight').defaultPrevented).toBe(false);
    expect(events.filter((e) => e.type === 'action')).toEqual([]);
    // a pausa (e o painel dev) valem com o foco num botão: Esc fecha a pausa nativa
    expect(key(btn, 'Escape').defaultPrevented).toBe(true);
    expect(events.filter((e) => e.type === 'action')).toMatchObject([
      { action: 'pause', down: true },
      { action: 'pause', down: false },
    ]);
    // nada focado (alvo = body): a tecla é do jogo
    btn.blur();
    expect(key(document.body, 'Enter').defaultPrevented).toBe(true);
    expect(events.filter((e) => e.type === 'action' && e.action === 'confirm').length).toBe(2);
    ui.remove();
  });

  it('toque sem arrasto = click (ui só em tapAnywhere); arrasto não clica', () => {
    const slide = simpleSlide('demo.s1', {
      advance: { onClick: false, tapAnywhere: true },
      objects: [
        {
          id: 'demo.s1/1',
          name: 'a',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 100,
          h: 100,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#FF0000' },
          on: { click: [{ do: 'next' }] },
        },
        {
          id: 'demo.s1/2',
          name: 'b',
          kind: 'shape',
          x: 200,
          y: 0,
          w: 100,
          h: 100,
          ui: true,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#FF0000' },
          on: { click: [{ do: 'next' }] },
        },
      ],
    });
    const { events, host } = setup(slide);
    pointer(host, 'pointerdown', 50, 50);
    pointer(host, 'pointerup', 50, 50);
    pointer(host, 'pointerdown', 250, 50);
    pointer(host, 'pointerup', 250, 50);
    pointer(host, 'pointerdown', 250, 50);
    pointer(host, 'pointermove', 400, 300);
    pointer(host, 'pointerup', 400, 300);
    expect(events.filter((e) => e.type === 'click')).toMatchObject([{ object: null }, { object: 'demo.s1/2' }]);
  });

  it('sem o cursor de toque (touchCursor: false): hover reavaliado a cada quadro com o dedo parado; exige a zona de início; termina na troca de slide', async () => {
    const slide = simpleSlide('demo.s1', {
      touch: { startZone: { x: 0, y: 0, w: 50, h: 50 } },
      objects: [
        {
          id: 'demo.s1/1',
          name: 'alvo',
          kind: 'shape',
          x: 300,
          y: 0,
          w: 100,
          h: 100,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#FF0000' },
          on: { hover: [{ do: 'next' }] },
        },
      ],
    });
    const { events, host, view, setView } = setup(slide, { touchCursor: false });
    // começou fora da zona: nada
    pointer(host, 'pointerdown', 350, 50);
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointerup', 350, 50);
    expect(events.filter((e) => e.type === 'hoverEnter').length).toBe(0);
    // começa na zona e fica parado em (25,25); o alvo ANDA até o dedo
    pointer(host, 'pointerdown', 25, 25);
    await new Promise((r) => setTimeout(r, 40));
    expect(events.filter((e) => e.type === 'hoverEnter').length).toBe(0);
    view.get('demo.s1/1')?.setVisual({ tx: -300, ty: 0, sx: 1, sy: 1, rot: 0, opacity: 1, visible: null, clip: null });
    await new Promise((r) => setTimeout(r, 60));
    expect(events.filter((e) => e.type === 'hoverEnter')).toMatchObject([{ object: 'demo.s1/1' }]);
    // troca de slide: o gesto acaba (mesmo com o dedo no mesmo lugar)
    const other = renderSlide(host.querySelector('.nv-stage') as HTMLElement, clone(slide), {
      project: FIXTURE,
      assets: ASSETS,
      mode: 'player',
    });
    other.get('demo.s1/1')?.setVisual({ tx: -300, ty: 0, sx: 1, sy: 1, rot: 0, opacity: 1, visible: null, clip: null });
    setView(other);
    await new Promise((r) => setTimeout(r, 60));
    expect(events.filter((e) => e.type === 'hoverEnter').length).toBe(1);
    pointer(host, 'pointerup', 25, 25);
    other.dispose();
  });

  it('mouse em cima de um item de choices (só com click) dispara hoverEnter dele — seleciona (FORMATO §5.7); toque não', async () => {
    const item = (n: number, x: number): Slide['objects'][number] => ({
      id: `demo.s1/${n}`,
      name: `item ${n}`,
      kind: 'shape',
      x,
      y: 0,
      w: 100,
      h: 100,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#FF0000' },
      on: { click: [{ do: 'next' }] },
    });
    const slide = simpleSlide('demo.s1', {
      objects: [item(1, 0), item(2, 200), item(3, 400)],
      choices: { items: ['demo.s1/1', 'demo.s1/2'] },
    });
    const { events, host } = setup(slide);
    pointer(host, 'pointermove', 250, 50, 'mouse');
    await new Promise((r) => setTimeout(r, 40));
    expect(events.filter((e) => e.type === 'hoverEnter')).toMatchObject([{ object: 'demo.s1/2' }]);
    // fora de choices: nada (o item 3 só tem click)
    pointer(host, 'pointermove', 450, 50, 'mouse');
    await new Promise((r) => setTimeout(r, 40));
    expect(events.filter((e) => e.type === 'hoverEnter').length).toBe(1);
    pointer(host, 'pointerleave', 450, 50, 'mouse');
    // toque arrastando por cima do item: não seleciona (toque ativa direto)
    pointer(host, 'pointerdown', 260, 50);
    pointer(host, 'pointermove', 50, 50);
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointerup', 50, 50);
    expect(events.filter((e) => e.type === 'hoverEnter').length).toBe(1);
  });

  /** Labirinto em linha: zona (0–50), PAREDE (100–140) e ALVO (300–400), todos de hover. */
  const lineMaze = (startZone: boolean): Slide => {
    const rect = (n: number, name: string, x: number, w: number): Slide['objects'][number] => ({
      id: `demo.s1/${n}`,
      name,
      kind: 'shape',
      x,
      y: 0,
      w,
      h: 100,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#FF0000' },
      on: { hover: [{ do: 'next' }] },
    });
    return simpleSlide('demo.s1', {
      ...(startZone ? { touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } } } : {}),
      objects: [rect(1, 'parede', 100, 40), rect(2, 'alvo', 300, 100)],
    });
  };
  const hovers = (events: InputEvent[]): string[] => events.flatMap((e) => (e.type === 'hoverEnter' ? [e.object] : []));

  it('labirinto (startZone): um PETELECO não atravessa a parede — a reta entre dois quadros é varrida (G7, pedido 4 da G5)', async () => {
    // o dedo no lugar do hover: sem o cursor de toque (com ele, o mesmo vale para o trajeto do CURSOR — G7b, abaixo)
    const { events, host } = setup(lineMaze(true), { touchCursor: false });
    pointer(host, 'pointerdown', 25, 50);
    await new Promise((r) => setTimeout(r, 40));
    // UM evento só, da zona direto ao centro do alvo (o que um arrasto rápido de verdade entrega)
    pointer(host, 'pointermove', 350, 50);
    await new Promise((r) => setTimeout(r, 40));
    // a PAREDE entra primeiro (a ação dela troca de slide no jogo; aqui nada troca e a reta continua depois)
    expect(hovers(events)[0]).toBe('demo.s1/1');
    await new Promise((r) => setTimeout(r, 60));
    expect(hovers(events)).toEqual(['demo.s1/1', 'demo.s1/2']);
    pointer(host, 'pointerup', 350, 50);
    // mouse (PC, sem botão): o mesmo trajeto dentro do palco também é varrido
    events.length = 0;
    pointer(host, 'pointermove', 25, 50, 'mouse');
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointermove', 350, 50, 'mouse');
    await new Promise((r) => setTimeout(r, 40));
    expect(hovers(events)[0]).toBe('demo.s1/1');
    // (o mouse que SAI do palco: G7b, "mouse no labirinto" abaixo — antes recomeçava do ponto de volta)
    pointer(host, 'pointerleave', 350, 50, 'mouse');
  });

  it('fora dos labirintos (sem startZone) o hover segue só no ponto de cada quadro (nada muda)', async () => {
    const { events, host } = setup(lineMaze(false));
    pointer(host, 'pointerdown', 25, 50);
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointermove', 350, 50);
    await new Promise((r) => setTimeout(r, 60));
    pointer(host, 'pointerup', 350, 50);
    expect(hovers(events)).toEqual(['demo.s1/2']);
  });

  it('labirinto: um toque NOVO recomeça no ponto dele (não varre desde o último ponto); arrastar devagar dispara o que o dedo toca', async () => {
    const { events, host } = setup(lineMaze(true), { touchCursor: false });
    // o último ponto avaliado fica DEPOIS da parede (mouse parado entre a parede e o alvo); o 1º ponto do mouse é
    // varrido desde o centro da zona (G7b: sem posição conhecida) e passa pela parede — aqui só interessa onde ele PAROU
    pointer(host, 'pointermove', 200, 50, 'mouse');
    await new Promise((r) => setTimeout(r, 40));
    events.length = 0;
    // toque novo na zona: a reta parte dele (senão a "volta" até a zona passaria pela parede)
    pointer(host, 'pointerdown', 25, 50);
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointerup', 25, 50);
    await new Promise((r) => setTimeout(r, 40));
    expect(hovers(events)).toEqual([]);
    // devagar (vários quadros) até dentro da parede: dispara a parede, uma vez
    pointer(host, 'pointerdown', 40, 50);
    for (let x = 44; x <= 120; x += 4) {
      pointer(host, 'pointermove', x, 50);
      await new Promise((r) => setTimeout(r, 5));
    }
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointerup', 120, 50);
    expect(hovers(events)).toEqual(['demo.s1/1']);
    pointer(host, 'pointerleave', 200, 50, 'mouse');
  });

  it('startZone por objeto e por lista de objetos', async () => {
    const slide = simpleSlide('demo.s1', {
      touch: { startZone: ['demo.s1/9', 'demo.s1/8'] },
      objects: [
        {
          id: 'demo.s1/8',
          name: 'z',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 40,
          h: 40,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#00FF00' },
        },
        {
          id: 'demo.s1/1',
          name: 'alvo',
          kind: 'shape',
          x: 100,
          y: 0,
          w: 100,
          h: 100,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#FF0000' },
          on: { hover: [{ do: 'next' }] },
        },
      ],
    });
    const { events, host } = setup(slide, { touchCursor: false });
    pointer(host, 'pointerdown', 20, 20);
    pointer(host, 'pointermove', 150, 50);
    await new Promise((r) => setTimeout(r, 40));
    pointer(host, 'pointerup', 150, 50);
    expect(events.filter((e) => e.type === 'hoverEnter')).toMatchObject([{ object: 'demo.s1/1' }]);
  });

  /** Corredor em L: zona (0–50), PAREDE no canto de dentro (60–190 × 60–240) e ALVO no fim (170–230 × 240–300). */
  const elbowMaze = (): Slide => {
    const rect = (n: number, name: string, x: number, y: number, w: number, h: number): Slide['objects'][number] => ({
      id: `demo.s1/${n}`,
      name,
      kind: 'shape',
      x,
      y,
      w,
      h,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#FF0000' },
      on: { hover: [{ do: 'next' }] },
    });
    return simpleSlide('demo.s1', {
      touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } },
      objects: [rect(1, 'parede', 60, 60, 130, 180), rect(2, 'alvo', 170, 240, 60, 60)],
    });
  };
  const ptr = (
    host: HTMLElement,
    type: string,
    x: number,
    y: number,
    o: { id?: number; primary?: boolean; coalesced?: [number, number][] } = {},
  ): void => {
    const init = { clientX: x, clientY: y, pointerId: o.id ?? 1, pointerType: 'touch', bubbles: true, button: 0 };
    const e = new PointerEvent(type, { ...init, isPrimary: o.primary ?? false });
    if (o.coalesced) {
      const list = o.coalesced.map(([cx, cy]) => new PointerEvent(type, { ...init, clientX: cx, clientY: cy }));
      Object.defineProperty(e, 'getCoalescedEvents', { value: () => list });
    }
    host.dispatchEvent(e);
  };
  const frames = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));

  it('labirinto: a varredura segue o TRAJETO reportado (vários eventos num quadro, e os agrupados), não a corda que corta o canto (W5)', async () => {
    // a corda (25,50) → (200,250) atravessa a parede; o dedo de verdade foi por (200,50), fora dela
    const a = setup(elbowMaze(), { touchCursor: false });
    ptr(a.host, 'pointerdown', 25, 50);
    await frames(40);
    ptr(a.host, 'pointermove', 200, 50);
    ptr(a.host, 'pointermove', 200, 250);
    await frames();
    ptr(a.host, 'pointerup', 200, 250);
    expect(hovers(a.events)).toEqual(['demo.s1/2']);
    // o mesmo trajeto num ÚNICO evento com os agrupados (o Chrome junta os movimentos de um quadro)
    const b = setup(elbowMaze(), { touchCursor: false });
    ptr(b.host, 'pointerdown', 25, 50);
    await frames(40);
    ptr(b.host, 'pointermove', 200, 250, {
      coalesced: [
        [120, 50],
        [200, 50],
        [200, 250],
      ],
    });
    await frames();
    ptr(b.host, 'pointerup', 200, 250);
    expect(hovers(b.events)).toEqual(['demo.s1/2']);
    // o peteleco (um evento só, em linha reta pela parede) continua sendo pego
    const c = setup(elbowMaze(), { touchCursor: false });
    ptr(c.host, 'pointerdown', 25, 50);
    await frames(40);
    ptr(c.host, 'pointermove', 200, 250);
    await frames();
    ptr(c.host, 'pointerup', 200, 250);
    expect(hovers(c.events)[0]).toBe('demo.s1/1');
  });

  it('2º dedo: assume o gesto (o toque dele clica); ao sair, o gesto VOLTA ao dedo que ficou — depois do quadro do clique, sem clique ao soltar (revisão da G4)', async () => {
    const slide = simpleSlide('demo.s1', {
      objects: [
        {
          id: 'demo.s1/1',
          name: 'placar',
          kind: 'shape',
          x: 300,
          y: 0,
          w: 100,
          h: 100,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#FF0000' },
          on: { click: [{ do: 'next' }] },
        },
      ],
    });
    const { events, host } = setup(slide);
    const samples = (): string[] =>
      events.flatMap((e) => (e.type === 'pointer' ? [`${e.sample.x},${e.sample.y},${e.sample.down ? 'd' : 'u'}`] : []));
    ptr(host, 'pointerdown', 10, 200, { id: 1, primary: true });
    ptr(host, 'pointermove', 20, 210, { id: 1 });
    // 2º dedo toca o placar: o gesto é dele (como antes) e o toque vira clique no placar
    ptr(host, 'pointerdown', 350, 50, { id: 2 });
    ptr(host, 'pointerup', 350, 50, { id: 2 });
    expect(events.filter((e) => e.type === 'click')).toMatchObject([{ object: 'demo.s1/1' }]);
    // no MESMO despacho nada do 1º dedo: o quadro do clique tem o ponteiro no placar (os taps() dos módulos)
    expect(samples().at(-1)).toBe('350,50,u');
    // o 1º dedo, parado, volta a guiar em 2 quadros
    await frames();
    expect(samples().at(-1)).toBe('20,210,d');
    // e se mexe: guia na hora
    ptr(host, 'pointermove', 40, 230, { id: 1 });
    expect(samples().at(-1)).toBe('40,230,d');
    // soltar o dedo que voltou NÃO é clique (ele ficou na tela o tempo todo)
    ptr(host, 'pointerup', 40, 230, { id: 1 });
    expect(events.filter((e) => e.type === 'click').length).toBe(1);
    expect(samples().at(-1)).toBe('40,230,u');
    // um 2º dedo que sai ANTES do dono não mexe no gesto (o dono segue)
    events.length = 0;
    ptr(host, 'pointerdown', 10, 200, { id: 3, primary: true });
    ptr(host, 'pointerdown', 200, 200, { id: 4 });
    ptr(host, 'pointermove', 220, 220, { id: 4 });
    ptr(host, 'pointerup', 10, 200, { id: 3 });
    ptr(host, 'pointermove', 230, 230, { id: 4 });
    expect(samples().at(-1)).toBe('230,230,d');
    ptr(host, 'pointerup', 230, 230, { id: 4 });
    await frames();
    // nada voltou para o 3 (já saiu)
    expect(samples().at(-1)).toBe('230,230,u');
  });

  it('labirinto: o dedo que recebe o gesto de volta NÃO tem hover (andou sem ser avaliado — recomeça na zona)', async () => {
    const { events, host } = setup(lineMaze(true), { touchCursor: false });
    ptr(host, 'pointerdown', 25, 50, { id: 1, primary: true });
    await frames(40);
    // 2º dedo fora da zona assume (sem hover); o 1º anda até o alvo sem ser visto
    ptr(host, 'pointerdown', 450, 300, { id: 2 });
    ptr(host, 'pointermove', 350, 50, { id: 1 });
    ptr(host, 'pointerup', 450, 300, { id: 2 });
    await frames();
    ptr(host, 'pointermove', 360, 50, { id: 1 });
    await frames();
    ptr(host, 'pointerup', 360, 50, { id: 1 });
    expect(hovers(events)).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // G7b (W6): cursor de toque nos labirintos, mouse preso no palco, 2º dedo nos módulos
  // (happy-dom sem layout: 1 px do cliente = 1 pt do palco)
  // -------------------------------------------------------------------------

  /** O que o player recebe para desenhar (`TOUCH_CURSOR_EVENT`). */
  const cursorDraws = (host: HTMLElement): (TouchCursorDetail | null)[] => {
    const out: (TouchCursorDetail | null)[] = [];
    host.addEventListener(TOUCH_CURSOR_EVENT, (e) => out.push((e as CustomEvent<TouchCursorDetail | null>).detail));
    return out;
  };
  const shape = (
    n: number,
    name: string,
    r: { x: number; y: number; w: number; h: number },
    on: Slide['objects'][number]['on'],
  ): Slide['objects'][number] => ({
    id: `demo.s1/${n}`,
    name,
    kind: 'shape',
    ...r,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#FF0000' },
    ...(on ? { on } : {}),
  });
  /** Ponteiro com `timeStamp` escolhido (a aceleração do cursor usa o instante de cada ponto). */
  const ptrAt = (host: HTMLElement, type: string, x: number, y: number, t: number, id = 1): void => {
    const e = new PointerEvent(type, {
      clientX: x,
      clientY: y,
      pointerId: id,
      pointerType: 'touch',
      bubbles: true,
      button: 0,
      isPrimary: true,
    });
    Object.defineProperty(e, 'timeStamp', { value: t });
    host.dispatchEvent(e);
  };
  const samples = (events: InputEvent[]): string[] =>
    events.flatMap((e) => (e.type === 'pointer' ? [`${e.sample.x},${e.sample.y},${e.sample.down ? 'd' : 'u'}`] : []));

  it('cursor de toque (G7b): nasce no centro da zona; anda ganho 1/4 × Δdedo; descer/levantar não move; o traço seguinte continua dele; preso no palco', async () => {
    const { events, host } = setup(lineMaze(true));
    const draws = cursorDraws(host);
    await frames(40);
    // PC sem toque: nada a desenhar
    expect(draws).toEqual([]);
    // o dedo desce LONGE da zona (no meio da tela): o cursor nasce no centro da zona e não se move
    ptr(host, 'pointerdown', 500, 300, { id: 1, primary: true });
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 25, y: 50 });
    // 40 px → 10 pt (ganho 1/4), na hora (o desenho acompanha o dedo)
    ptr(host, 'pointermove', 540, 320, { id: 1 });
    expect(draws.at(-1)).toEqual({ x: 35, y: 55 });
    ptr(host, 'pointerup', 540, 320, { id: 1 });
    // desce noutro lugar: o cursor fica
    ptr(host, 'pointerdown', 100, 400, { id: 2, primary: true });
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 35, y: 55 });
    // e continua dele
    ptr(host, 'pointermove', 60, 380, { id: 2 });
    expect(draws.at(-1)).toEqual({ x: 25, y: 50 });
    // preso no palco (960×540)
    ptr(host, 'pointermove', -2000, -2000, { id: 2 });
    expect(draws.at(-1)).toEqual({ x: 0, y: 0 });
    ptr(host, 'pointermove', 9000, 9000, { id: 2 });
    expect(draws.at(-1)).toEqual({ x: 960, y: 540 });
    ptr(host, 'pointerup', 9000, 9000, { id: 2 });
    await frames(40);
    // a amostra de ponteiro continua sendo o DEDO; nenhum clique (os dois traços arrastaram)
    expect(samples(events).slice(0, 3)).toEqual(['500,300,d', '540,320,d', '540,320,u']);
    expect(events.filter((e) => e.type === 'click')).toEqual([]);
    // o cursor passou pela parede e pelo alvo ao ir para o canto (varrido): a parede primeiro
    expect(hovers(events)[0]).toBe('demo.s1/1');
  });

  it('cursor de toque: tocar DIRETO no alvo não faz nada; toque sem arrasto = clique no ponto do DEDO; a parede no CAMINHO do cursor dispara antes do alvo (varredura); o dedo nunca precisou estar na zona', async () => {
    const slide = simpleSlide('demo.s1', {
      touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } },
      objects: [
        shape(1, 'parede', { x: 100, y: 0, w: 40, h: 100 }, { hover: [{ do: 'next' }] }),
        shape(2, 'alvo', { x: 300, y: 0, w: 100, h: 100 }, { hover: [{ do: 'next' }] }),
        shape(3, 'sair', { x: 600, y: 300, w: 100, h: 100 }, { click: [{ do: 'next' }] }),
      ],
    });
    const { events, host } = setup(slide);
    const draws = cursorDraws(host);
    // toque direto no centro do alvo: sem hover (o alvo não é tocado pelo dedo) e o cursor parado no centro da zona
    ptr(host, 'pointerdown', 350, 50, { id: 1, primary: true });
    ptr(host, 'pointerup', 350, 50, { id: 1 });
    await frames(40);
    expect(hovers(events)).toEqual([]);
    expect(draws.at(-1)).toEqual({ x: 25, y: 50 });
    // toque no botão de sair (≤ 12 px): clique no ponto do DEDO
    ptr(host, 'pointerdown', 650, 350, { id: 2, primary: true });
    ptr(host, 'pointermove', 656, 354, { id: 2 });
    ptr(host, 'pointerup', 656, 354, { id: 2 });
    expect(events.filter((e) => e.type === 'click')).toMatchObject([{ object: null }, { object: 'demo.s1/3' }]);
    await frames(40);
    // o tremor do toque mexeu o cursor 1,5 × 1 pt, só
    expect(draws.at(-1)).toEqual({ x: 26.5, y: 51 });
    // um traço RÁPIDO (um evento) de 1300 px: o cursor vai da zona ao alvo e a parede no caminho dispara primeiro
    events.length = 0;
    ptr(host, 'pointerdown', 500, 400, { id: 3, primary: true });
    ptr(host, 'pointermove', 1794, 396, { id: 3 });
    await frames();
    expect(hovers(events)[0]).toBe('demo.s1/1');
    ptr(host, 'pointerup', 1794, 396, { id: 3 });
  });

  it('cursor de toque: aparelho de toque (pointer: coarse) já o mostra na entrada e ele é avaliado a CADA quadro sem dedo na tela (um alvo que anda até ele dispara)', async () => {
    const slide = simpleSlide('demo.s1', {
      touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } },
      objects: [shape(1, 'fantasma', { x: 300, y: 0, w: 100, h: 100 }, { hover: [{ do: 'next' }] })],
    });
    const { events, host, view } = setup(slide, { coarsePointer: () => true });
    const draws = cursorDraws(host);
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 25, y: 50 });
    expect(hovers(events)).toEqual([]);
    view.get('demo.s1/1')?.setVisual({ tx: -300, ty: 0, sx: 1, sy: 1, rot: 0, opacity: 1, visible: null, clip: null });
    await frames();
    expect(hovers(events)).toEqual(['demo.s1/1']);
    expect(events.filter((e) => e.type === 'pointer')).toEqual([]);
  });

  it('cursor de toque: trocar de slide põe o cursor no centro da zona NOVA e o dedo que vinha de antes não o conduz; a pausa (outra visão) o esconde e ele volta no mesmo lugar', async () => {
    const { host, setView, view } = setup(lineMaze(true));
    const draws = cursorDraws(host);
    ptr(host, 'pointerdown', 500, 300, { id: 1, primary: true });
    ptr(host, 'pointermove', 540, 300, { id: 1 });
    expect(draws.at(-1)).toEqual({ x: 35, y: 50 });
    // pausa (sobreposição sem zona): escondido; volta: o mesmo lugar
    const layer = host.querySelector('.nv-stage') as HTMLElement;
    const pause = renderSlide(layer, simpleSlide('demo.s9'), { project: FIXTURE, assets: ASSETS, mode: 'player' });
    setView(pause);
    await frames(40);
    expect(draws.at(-1)).toBeNull();
    setView(view);
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 35, y: 50 });
    // slide novo (zona em 200–250 × 100–200): centro da zona nova
    const next = renderSlide(
      layer,
      { ...lineMaze(true), id: 'demo.s2', touch: { startZone: { x: 200, y: 100, w: 50, h: 100 } } },
      { project: FIXTURE, assets: ASSETS, mode: 'player' },
    );
    setView(next);
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 225, y: 150 });
    // o dedo 1 (do slide anterior) anda: nada
    ptr(host, 'pointermove', 600, 300, { id: 1 });
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 225, y: 150 });
    ptr(host, 'pointerup', 600, 300, { id: 1 });
    // dedo novo: conduz
    ptr(host, 'pointerdown', 600, 300, { id: 2, primary: true });
    ptr(host, 'pointermove', 640, 300, { id: 2 });
    expect(draws.at(-1)).toEqual({ x: 235, y: 150 });
    ptr(host, 'pointerup', 640, 300, { id: 2 });
    pause.dispose();
    next.dispose();
  });

  it('cursor de toque: o MOUSE o desliga (no mouse nada muda: o hover é o próprio mouse) e o toque o liga de novo, no mesmo lugar', async () => {
    const { events, host } = setup(lineMaze(true), { coarsePointer: () => true });
    const draws = cursorDraws(host);
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 25, y: 50 });
    pointer(host, 'pointermove', 200, 50, 'mouse');
    expect(draws.at(-1)).toBeNull();
    await frames(40);
    // o mouse em (200, 50), entre a parede e o alvo (o 1º ponto varrido desde o centro da zona — G7b, pedido 8b)
    expect(hovers(events)).toEqual(['demo.s1/1']);
    pointer(host, 'pointermove', 350, 50, 'mouse');
    await frames(40);
    expect(hovers(events)).toEqual(['demo.s1/1', 'demo.s1/2']);
    ptr(host, 'pointerdown', 500, 300, { id: 1, primary: true });
    await frames(40);
    expect(draws.at(-1)).toEqual({ x: 25, y: 50 });
    ptr(host, 'pointerup', 500, 300, { id: 1 });
    pointer(host, 'pointerleave', 350, 50, 'mouse');
  });

  it('cursor de toque: aceleração OPCIONAL (maxGain) — o dedo lento anda com o ganho base, o rápido com o maior', async () => {
    const slide = simpleSlide('demo.s1', { touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } } });
    const fixed = setup(slide);
    const d1 = cursorDraws(fixed.host);
    ptrAt(fixed.host, 'pointerdown', 500, 300, 1000);
    ptrAt(fixed.host, 'pointermove', 510, 300, 1100); // 0,1 px/ms
    ptrAt(fixed.host, 'pointermove', 710, 300, 1200); // 2 px/ms
    expect(d1.at(-1)).toEqual({ x: 25 + 2.5 + 50, y: 50 });
    const accel = setup(slide, { touchCursor: { maxGain: 0.5 } });
    const d2 = cursorDraws(accel.host);
    ptrAt(accel.host, 'pointerdown', 500, 300, 1000);
    ptrAt(accel.host, 'pointermove', 510, 300, 1100);
    ptrAt(accel.host, 'pointermove', 710, 300, 1200);
    expect(d2.at(-1)).toEqual({ x: 25 + 2.5 + 100, y: 50 });
  });

  it('mouse no labirinto (G7b, pedido 8a): fora do palco vale a BORDA mais próxima, varrida — sair por um lado e voltar por outro passa pelas paredes da borda; sair do palco não zera o trajeto', async () => {
    // zona à esquerda, parede encostada na borda de CIMA, alvo no canto de cima à direita
    const slide = simpleSlide('demo.s1', {
      touch: { startZone: { x: 0, y: 0, w: 50, h: 100 } },
      objects: [
        shape(1, 'parede', { x: 100, y: 0, w: 760, h: 20 }, { hover: [{ do: 'next' }] }),
        shape(2, 'alvo', { x: 900, y: 0, w: 60, h: 60 }, { hover: [{ do: 'next' }] }),
      ],
    });
    const { events, host } = setup(slide);
    pointer(host, 'pointermove', 25, 50, 'mouse');
    await frames(40);
    // sai pela esquerda (faixa), contorna POR FORA do palco (em cima) e desce no alvo
    pointer(host, 'pointermove', -30, 50, 'mouse');
    pointer(host, 'pointerleave', -30, 50, 'mouse');
    document.body.dispatchEvent(
      new PointerEvent('pointermove', { clientX: -30, clientY: -30, pointerType: 'mouse', bubbles: true }),
    );
    document.body.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 930, clientY: -30, pointerType: 'mouse', bubbles: true }),
    );
    pointer(host, 'pointermove', 930, 30, 'mouse');
    await frames();
    // preso na borda de cima, o mouse ENCOSTOU na parede antes de chegar ao alvo
    expect(hovers(events)[0]).toBe('demo.s1/1');
    pointer(host, 'pointerleave', 930, 30, 'mouse');
  });

  it('mouse no labirinto (G7b, pedido 8b): o 1º ponto depois de trocar de slide é varrido desde a última posição conhecida; sem nenhuma (carregou direto), desde o centro da zona', async () => {
    const plain = simpleSlide('demo.s0');
    const { events, host, setView } = setup(plain);
    pointer(host, 'pointermove', 25, 50, 'mouse');
    await frames(40);
    const layer = host.querySelector('.nv-stage') as HTMLElement;
    const maze = renderSlide(layer, lineMaze(true), { project: FIXTURE, assets: ASSETS, mode: 'player' });
    setView(maze);
    // o mouse "pula" para o centro do alvo NUM evento (o `mouse.click` de um roteiro), antes de qualquer quadro
    pointer(host, 'pointermove', 350, 50, 'mouse');
    await frames();
    expect(hovers(events)[0]).toBe('demo.s1/1');
    pointer(host, 'pointerleave', 350, 50, 'mouse');
    maze.dispose();
    // carregou direto no labirinto: o 1º ponto do mouse parte do centro da zona
    const fresh = setup(lineMaze(true));
    pointer(fresh.host, 'pointermove', 350, 50, 'mouse');
    await frames();
    expect(hovers(fresh.events)[0]).toBe('demo.s1/1');
    pointer(fresh.host, 'pointerleave', 350, 50, 'mouse');
    // o CLIQUE "teletransportado" (mover + apertar + soltar no mesmo instante, como o `mouse.click` de um roteiro):
    // apertar o botão não recomeça o trajeto do mouse
    const click = setup(lineMaze(true));
    pointer(click.host, 'pointermove', 350, 50, 'mouse');
    pointer(click.host, 'pointerdown', 350, 50, 'mouse');
    pointer(click.host, 'pointerup', 350, 50, 'mouse');
    await frames();
    expect(hovers(click.events)[0]).toBe('demo.s1/1');
    pointer(click.host, 'pointerleave', 350, 50, 'mouse');
  });

  /** Slide de MÓDULO (Bird): placar que pausa, botão só `unsupported` (interface do módulo). */
  const moduleSlide = (): Slide =>
    simpleSlide('demo.s1', {
      module: { module: 'bird' },
      objects: [
        shape(1, 'Pontos', { x: 300, y: 0, w: 100, h: 100 }, { click: [{ do: 'pause' }] }),
        shape(
          2,
          'Carta',
          { x: 500, y: 0, w: 100, h: 100 },
          { click: [{ do: 'unsupported', macro: 'Jogar', reason: 'módulo' }] },
        ),
      ],
    });

  it('2º dedo num slide de MÓDULO com o 1º ARRASTANDO (G7b): perto ou longe, não toma o gesto (0 saltos); o toque dele no placar pausa; o 1º segue guiando; ao sair o 1º, o 2º não herda', async () => {
    const { events, host } = setup(moduleSlide());
    ptr(host, 'pointerdown', 100, 300, { id: 1, primary: true });
    ptr(host, 'pointermove', 100, 320, { id: 1 });
    const before = samples(events).length;
    // longe (toque e arrasto) e PERTO (a 14 px): nenhuma amostra, nenhum clique
    for (const [id, x, y] of [
      [2, 700, 450],
      [3, 110, 330],
    ] as const) {
      ptr(host, 'pointerdown', x, y, { id });
      ptr(host, 'pointerup', x, y, { id });
    }
    ptr(host, 'pointerdown', 700, 450, { id: 4 });
    ptr(host, 'pointermove', 600, 400, { id: 4 });
    ptr(host, 'pointerup', 600, 400, { id: 4 });
    // no botão do MÓDULO (só `unsupported`): nada — o módulo só vê o ponteiro do arrasto
    ptr(host, 'pointerdown', 550, 50, { id: 5 });
    ptr(host, 'pointerup', 550, 50, { id: 5 });
    await frames();
    expect(samples(events).length).toBe(before);
    expect(events.filter((e) => e.type === 'click')).toEqual([]);
    // no placar: clique (a pausa do slide), ainda sem amostra do 2º dedo
    ptr(host, 'pointerdown', 350, 50, { id: 6 });
    ptr(host, 'pointerup', 350, 50, { id: 6 });
    expect(events.filter((e) => e.type === 'click')).toMatchObject([{ object: 'demo.s1/1' }]);
    expect(samples(events).at(-1)).toBe('100,320,d');
    // o 1º continua guiando, na hora
    ptr(host, 'pointermove', 100, 340, { id: 1 });
    expect(samples(events).at(-1)).toBe('100,340,d');
    // um 2º dedo fica; o 1º sai: o 2º NÃO herda o gesto (sem salto até ele)
    ptr(host, 'pointerdown', 700, 100, { id: 7 });
    ptr(host, 'pointerup', 100, 340, { id: 1 });
    await frames();
    ptr(host, 'pointermove', 690, 110, { id: 7 });
    expect(samples(events).at(-1)).toBe('100,340,u');
    ptr(host, 'pointerup', 690, 110, { id: 7 });
    expect(events.filter((e) => e.type === 'click').length).toBe(1);
  });

  it('2º dedo num slide de módulo: com o 1º PARADO há ≥ 250 ms também é convidado; dois toques RÁPIDOS sobrepostos continuam valendo (o 2º toma o gesto, como antes)', async () => {
    const a = setup(moduleSlide());
    ptr(a.host, 'pointerdown', 100, 300, { id: 1, primary: true });
    await frames(300);
    ptr(a.host, 'pointerdown', 700, 450, { id: 2 });
    ptr(a.host, 'pointerup', 700, 450, { id: 2 });
    expect(samples(a.events)).toEqual(['100,300,d']);
    expect(a.events.filter((e) => e.type === 'click')).toEqual([]);
    ptr(a.host, 'pointerup', 100, 300, { id: 1 });
    // toque rápido do 1º ainda na tela + toque do 2º: o 2º é um toque normal (clique "qualquer lugar")
    const b = setup(moduleSlide());
    ptr(b.host, 'pointerdown', 100, 300, { id: 1, primary: true });
    ptr(b.host, 'pointerdown', 700, 450, { id: 2 });
    ptr(b.host, 'pointerup', 700, 450, { id: 2 });
    expect(samples(b.events)).toEqual(['100,300,d', '700,450,d', '700,450,u']);
    expect(b.events.filter((e) => e.type === 'click')).toMatchObject([{ object: null }]);
    ptr(b.host, 'pointerup', 100, 300, { id: 1 });
    // o 1º dedo vinha ARRASTANDO do slide anterior (o módulo já o segue): o 2º também é convidado
    const c = setup(simpleSlide('demo.s0'));
    ptr(c.host, 'pointerdown', 100, 300, { id: 1, primary: true });
    ptr(c.host, 'pointermove', 100, 330, { id: 1 });
    const layer = c.host.querySelector('.nv-stage') as HTMLElement;
    const mod = renderSlide(layer, moduleSlide(), { project: FIXTURE, assets: ASSETS, mode: 'player' });
    c.setView(mod);
    await frames(40);
    ptr(c.host, 'pointerdown', 700, 450, { id: 2 });
    ptr(c.host, 'pointerup', 700, 450, { id: 2 });
    expect(samples(c.events)).toEqual(['100,300,d', '100,330,d']);
    ptr(c.host, 'pointerup', 100, 330, { id: 1 });
    mod.dispose();
  });

  it('campo de texto nativo: o valor confirmado vira evento text; tocar nele não é "qualquer lugar"', () => {
    const slide = simpleSlide('demo.s1', {
      advance: { onClick: false, tapAnywhere: true },
      objects: [
        {
          id: 'demo.s1/5',
          name: 'campo',
          kind: 'control',
          x: 0,
          y: 0,
          w: 200,
          h: 40,
          control: { type: 'textInput', variable: 'money' },
        },
      ],
    });
    const { events, host } = setup(slide);
    const input = host.querySelector('input') as HTMLInputElement;
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1, pointerType: 'touch' }));
    input.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, pointerType: 'touch' }));
    input.value = '1234';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(events.filter((e) => e.type === 'click').length).toBe(0);
    expect(events.filter((e) => e.type === 'text')).toMatchObject([{ target: 'demo.s1/5', value: '1234' }]);
  });
});

describe('attachInput: ajuste de toque do navegador', () => {
  it('toque puxado para um campo nativo, mas FORA da caixa dele, é do palco (confirma o campo antes do clique)', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const stage = createStage(host, FIXTURE);
    const slide = simpleSlide('demo.s1', {
      objects: [
        {
          id: 'demo.s1/5',
          name: 'campo',
          kind: 'control',
          x: 0,
          y: 0,
          w: 200,
          h: 40,
          control: { type: 'textInput', variable: 'money' },
        },
        {
          id: 'demo.s1/6',
          name: 'ok',
          kind: 'shape',
          x: 0,
          y: 50,
          w: 200,
          h: 40,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#00FF00' },
          on: { click: [{ do: 'next' }] },
        },
      ],
    });
    const view = renderSlide(stage.layer, slide, { project: FIXTURE, assets: ASSETS, mode: 'player' });
    const events: InputEvent[] = [];
    const detach = attachInput(stage, DEFAULT_BINDINGS, (e) => events.push(e), {
      view: () => view,
      startZone: () => undefined,
    });
    const input = host.querySelector('input') as HTMLInputElement;
    // happy-dom: a caixa do campo é 0×0 em (0,0); o toque em (100, 70) está no botão "ok"
    input.getBoundingClientRect = () =>
      ({ left: 0, top: 0, right: 200, bottom: 40, width: 200, height: 40, x: 0, y: 0, toJSON() {} }) as DOMRect;
    input.focus();
    input.value = '1234';
    input.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 70 }),
    );
    host.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 3, pointerType: 'touch', clientX: 100, clientY: 70 }),
    );
    const kinds = events.filter((e) => e.type !== 'pointer').map((e) => e.type);
    expect(kinds).toEqual(['text', 'click']);
    expect(events.find((e) => e.type === 'click')).toMatchObject({ object: 'demo.s1/6' });
    // dentro da caixa: é do campo (o jogo não recebe nada)
    events.length = 0;
    input.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, pointerId: 4, pointerType: 'touch', clientX: 10, clientY: 10 }),
    );
    input.dispatchEvent(
      new PointerEvent('pointerup', { bubbles: true, pointerId: 4, pointerType: 'touch', clientX: 10, clientY: 10 }),
    );
    expect(events.length).toBe(0);
    detach();
    view.dispose();
    stage.destroy();
    host.remove();
  });
});

describe('createPreloader', () => {
  it('decodedMB = Σ w×h×4 do atual + próximos que couberem em maxDecodedMB (prioridade = ordem)', async () => {
    const slides = new Map<string, Slide>([
      ['demo.s1', simpleSlide('demo.s1')],
      ['demo.s2', simpleSlide('demo.s2')],
      ['demo.s3', simpleSlide('demo.s3')],
    ]);
    const imgs: Record<string, { url: string; w: number; h: number }[]> = {
      'demo.s1': [{ url: '/a', w: 1024, h: 1024 }],
      'demo.s2': [
        { url: '/b', w: 1024, h: 1024 },
        { url: '/a', w: 1024, h: 1024 },
      ],
      'demo.s3': [{ url: '/c', w: 2048, h: 1024 }],
    };
    const created: HTMLImageElement[] = [];
    const pre = createPreloader({
      maxDecodedMB: 10,
      images: (s) => imgs[s.id] ?? [],
      load: (id) => Promise.resolve(slides.get(id) as Slide),
      createImage: () => {
        const i = document.createElement('img');
        created.push(i);
        return i;
      },
    });
    pre.update(slides.get('demo.s1') as Slide, ['demo.s2', 'demo.s3']);
    await flush();
    // 4 MB (atual) + 4 MB (s2) = 8; s3 (8 MB) não cabe
    expect(pre.decodedMB).toBeCloseTo(8);
    expect(created.map((i) => i.getAttribute('src'))).toEqual(['/b']);
    // anda para s3: /a e /b saem da janela (só a referência é solta: tirar o src de um <img> com
    // decode() pendente o deixava vivo no Chromium)
    pre.update(slides.get('demo.s3') as Slide, []);
    await flush();
    expect(pre.decodedMB).toBeCloseTo(8);
    pre.dispose();
    expect(pre.decodedMB).toBe(0);
  });
});

describe('createFetchSlideSource', () => {
  it('com manifesto: pedaço certo por sectionChunkIndex, cache LRU e validação', async () => {
    const project = clone(FIXTURE);
    const slides = clone(FIXTURE_SECTION).slides;
    const manifest: Pick<BuildManifest, 'sections' | 'chunkSlides' | 'tables'> = {
      sections: { 'demo/main': ['chapters/demo/main.0.json', 'chapters/demo/main.1.json'] },
      chunkSlides: 2,
      tables: {},
    };
    const fetched: string[] = [];
    const files: Record<string, unknown> = {
      'https://x.test/game/chapters/demo/main.0.json': {
        format: 'novelo/1',
        chapter: 'demo',
        section: 'main',
        slides: slides.slice(0, 2),
      },
      'https://x.test/game/chapters/demo/main.1.json': slides.slice(2),
    };
    const src = createFetchSlideSource('https://x.test/game', project, {
      manifest,
      fetch: (url) => {
        fetched.push(url);
        const body = files[url];
        return Promise.resolve({ ok: body !== undefined, status: body ? 200 : 404, json: () => Promise.resolve(body) });
      },
    });
    expect((await src.get('demo.s259')).id).toBe('demo.s259');
    expect((await src.get('demo.s258')).id).toBe('demo.s258');
    expect((await src.get('demo.s256')).id).toBe('demo.s256');
    expect(fetched).toEqual([
      'https://x.test/game/chapters/demo/main.1.json',
      'https://x.test/game/chapters/demo/main.0.json',
    ]);
    await expect(src.get('demo.s999')).rejects.toThrow(/fora do projeto/);
    // slide inválido = erro claro
    files['https://x.test/game/chapters/demo/main.1.json'] = [{ id: 'demo.s258' }];
    const src2 = createFetchSlideSource('https://x.test/game/', project, {
      manifest,
      fetch: (url) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(files[url]) }),
    });
    await expect(src2.get('demo.s258')).rejects.toThrow(/inválido/);
  });

  it('sem manifesto: o Section.file inteiro (pasta do projeto crua)', async () => {
    const project = clone(FIXTURE);
    const src = createFetchSlideSource('/p/', project, {
      fetch: (url) =>
        Promise.resolve({
          ok: url === '/p/chapters/demo/main.json',
          status: 200,
          json: () => Promise.resolve(clone(FIXTURE_SECTION)),
        }),
    });
    expect((await src.get('demo.s257')).id).toBe('demo.s257');
  });

  it('rede instável (aceitação da F0): falha de rede e HTTP transitório tentam de novo; 404 não; desiste no fim', async () => {
    const project = clone(FIXTURE);
    const ok = (): { ok: boolean; status: number; json(): Promise<unknown> } => ({
      ok: true,
      status: 200,
      json: () => Promise.resolve(clone(FIXTURE_SECTION)),
    });
    const http = (status: number): { ok: boolean; status: number; json(): Promise<unknown> } => ({
      ok: false,
      status,
      json: () => Promise.reject(new Error('sem corpo')),
    });
    const script = (steps: (() => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>)[]) => {
      let i = 0;
      const calls = { n: 0 };
      const fetch = (): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> => {
        calls.n++;
        const step = steps[Math.min(i++, steps.length - 1)] as () => Promise<{
          ok: boolean;
          status: number;
          json(): Promise<unknown>;
        }>;
        return step();
      };
      return { fetch, calls };
    };
    // 1 requisição abortada (o caso do revisor: route.abort uma vez) → a 2ª tentativa entrega
    const once = script([() => Promise.reject(new TypeError('Failed to fetch')), () => Promise.resolve(ok())]);
    const a = createFetchSlideSource('/p/', project, { fetch: once.fetch, retryDelaysMs: [0, 0] });
    expect((await a.get('demo.s257')).id).toBe('demo.s257');
    expect(once.calls.n).toBe(2);
    // corpo cortado no meio (JSON inválido) e 503 também repetem
    const cut = script([
      () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('fim inesperado')) }),
      () => Promise.resolve(http(503)),
      () => Promise.resolve(ok()),
    ]);
    const b = createFetchSlideSource('/p/', project, { fetch: cut.fetch, retryDelaysMs: [0, 0] });
    expect((await b.get('demo.s256')).id).toBe('demo.s256');
    expect(cut.calls.n).toBe(3);
    // 404 é definitivo: uma requisição só
    const missing = script([() => Promise.resolve(http(404))]);
    const c = createFetchSlideSource('/p/', project, { fetch: missing.fetch, retryDelaysMs: [0, 0] });
    await expect(c.get('demo.s256')).rejects.toThrow(/HTTP 404/);
    expect(missing.calls.n).toBe(1);
    // offline: 1 + 2 tentativas e desiste com o erro da rede; o pedido que falhou sai do cache
    const offline = script([() => Promise.reject(new TypeError('Failed to fetch'))]);
    const d = createFetchSlideSource('/p/', project, { fetch: offline.fetch, retryDelaysMs: [0, 0] });
    await expect(d.get('demo.s256')).rejects.toThrow(/Failed to fetch/);
    expect(offline.calls.n).toBe(3);
    await expect(d.get('demo.s256')).rejects.toThrow(/Failed to fetch/);
    expect(offline.calls.n).toBe(6);
    // sem novas tentativas (`[]`)
    const none = script([() => Promise.reject(new TypeError('Failed to fetch'))]);
    const e = createFetchSlideSource('/p/', project, { fetch: none.fetch, retryDelaysMs: [] });
    await expect(e.get('demo.s256')).rejects.toThrow(/Failed to fetch/);
    expect(none.calls.n).toBe(1);
  });

  it('fetch padrão revalida (cache: no-cache): pedaço sem hash no nome nunca vem velho do cache HTTP', async () => {
    const calls: { url: string; init: RequestInit | undefined }[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = ((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(new Response(JSON.stringify(clone(FIXTURE_SECTION)), { status: 200 }));
    }) as typeof fetch;
    try {
      const src = createFetchSlideSource('/p/', clone(FIXTURE));
      expect((await src.get('demo.s257')).id).toBe('demo.s257');
      await src.get('demo.s256'); // mesmo pedaço: LRU em memória, sem novo pedido
      expect(calls.length).toBe(1);
      expect(calls[0]?.init?.cache).toBe('no-cache');
    } finally {
      globalThis.fetch = original;
    }
  });
});

describe('runTransition', () => {
  it('corte/sem transição resolve na hora; esmaecer termina sem estilos; signal abortado completa', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const stage = createStage(host, FIXTURE);
    const a = renderSlide(stage.layer, simpleSlide('demo.s1'), { project: FIXTURE, assets: ASSETS, mode: 'player' });
    const b = renderSlide(stage.layer, simpleSlide('demo.s2'), { project: FIXTURE, assets: ASSETS, mode: 'player' });
    await runTransition(a, b, undefined, { reduceFlashes: false });
    const ctrl = new AbortController();
    const p = runTransition(a, b, { type: 'push', ms: 5000, dir: 'u' }, { reduceFlashes: false, signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 30));
    expect(b.root.style.transform).toMatch(/translate/);
    ctrl.abort();
    await p;
    expect(b.root.style.transform).toBe('');
    await runTransition(a, b, { type: 'flash', ms: 60 }, { reduceFlashes: true });
    expect(b.root.style.opacity).toBe('');
    a.dispose();
    b.dispose();
    stage.destroy();
    host.remove();
  });
});
