/**
 * Prévia F5 (E12) no app inteiro (happy-dom, fixture sintética): F5 = início do CAPÍTULO, Shift+F5 =
 * slide atual (um toque completa a fala e o seguinte avança), Do Começo do Jogo = título → Novo Jogo
 * → … → fim → título; com a prévia aberta Ctrl+D/Delete não mudam o documento; Esc fecha e volta ao
 * slide onde o jogo parou; "Ver como celular"; o botão da faixa e o ▶ da barra de status; 100
 * aberturas sem sobrar ouvinte, visão ou áudio. Relógio do jogo manual e áudio falso
 * (`PREVIEW_TEST_DEPS`).
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ShapeObject, SlideId } from '@vnbobo/format';
import type { AudioContextLike, GameScheduler } from '@vnbobo/runtime';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

configure({ asyncUtilTimeout: 60_000 });
vi.setConfig({ testTimeout: 180_000 });

import { App } from '../src/app/App.tsx';
import { orderedSlideIds } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { createDevSource } from '../src/io/dev-source.ts';
import { activeTextSession } from '../src/text/active.ts';
import type { TextEditSession } from '../src/text/session.ts';
import type { PhoneNetwork } from '../src/preview/network.ts';
import { PHONE_PANEL_TIMING } from '../src/preview/PhonePanel.tsx';
import type { PhonePush } from '../src/preview/phone-protocol.ts';
import { PREVIEW_TEST_DEPS, type PreviewSession } from '../src/preview/session.ts';
import { closePreview, openPreview, patchPreviewExt, previewExt } from '../src/preview/view.ts';
import { fixtureFiles, fixtureSource, seqUlid } from './support.ts';

const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

/** Relógio do jogo manual: só anda com `advance`. */
function manualScheduler(): GameScheduler & { advance(ms: number): void; time(): number } {
  let time = 0;
  let queue: { fn: (t: number) => void; cancelled: boolean }[] = [];
  return {
    now: () => time,
    frame(fn) {
      const item = { fn, cancelled: false };
      queue.push(item);
      return { cancel: () => void (item.cancelled = true) };
    },
    advance(ms) {
      time += ms;
      const run = queue;
      queue = [];
      for (const q of run) if (!q.cancelled) q.fn(time);
    },
    time: () => time,
  };
}

interface FakeCtx {
  state: string;
}

/** Contexto de áudio falso (happy-dom não toca áudio); guarda os criados para conferir o fechamento. */
function fakeAudioContexts(): { make: () => AudioContextLike; made: FakeCtx[] } {
  const made: FakeCtx[] = [];
  const param = () => ({
    value: 1,
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {},
  });
  const make = (): AudioContextLike => {
    const ctx = {
      state: 'suspended',
      currentTime: 0,
      destination: {},
      resume: () => ((ctx.state = 'running'), Promise.resolve()),
      suspend: () => ((ctx.state = 'suspended'), Promise.resolve()),
      close: () => ((ctx.state = 'closed'), Promise.resolve()),
      createGain: () => ({ gain: param(), connect() {}, disconnect() {} }),
      decodeAudioData: () => Promise.resolve({ duration: 1 }),
      createBufferSource: () => ({ buffer: null, connect() {}, start() {}, stop() {}, onended: null }),
      createMediaElementSource: (el: unknown) => ({ el, connect() {}, disconnect() {} }),
    };
    made.push(ctx);
    return ctx as unknown as AudioContextLike;
  };
  return { make, made };
}

let sched: ReturnType<typeof manualScheduler>;
let audio: ReturnType<typeof fakeAudioContexts>;
let sessions: PreviewSession[];

beforeEach(() => {
  sched = manualScheduler();
  audio = fakeAudioContexts();
  sessions = [];
  PREVIEW_TEST_DEPS.current = {
    scheduler: sched,
    skipTransitions: true,
    audioContext: audio.make,
    readyTimeoutMs: 20,
    seed: 'teste',
  };
  PREVIEW_TEST_DEPS.onSession = (s) => sessions.push(s);
});

afterEach(() => {
  cleanup();
  PREVIEW_TEST_DEPS.current = null;
  PREVIEW_TEST_DEPS.onSession = undefined;
});

async function openFixture(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: fixtureSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

/** Anda o relógio do jogo (e os temporizadores reais curtos do `ready`) até `cond`. */
async function until(cond: () => boolean, maxSteps = 600, stepMs = 16): Promise<void> {
  for (let i = 0; i < maxSteps; i++) {
    if (cond()) return;
    await act(async () => {
      sched.advance(stepMs);
      await new Promise((r) => setTimeout(r, 2));
    });
  }
  expect(cond()).toBe(true);
}

const at = (store: EditorStore): SlideId | null => previewExt(store.getState().view).at;
const current = (): PreviewSession => sessions[sessions.length - 1] as PreviewSession;
const key = (k: Partial<KeyboardEventInit> & { key: string }) => act(() => void fireEvent.keyDown(window, k));

function selectSlide(store: EditorStore, id: SlideId): void {
  act(() => store.getState().select({ slide: id, slides: [id], objects: [] }));
}

describe('prévia F5 no editor', () => {
  it('F5 começa no início do capítulo; Ctrl+D/Delete não mudam o documento; Esc volta ao slide onde parou', async () => {
    const store = await openFixture();
    selectSlide(store, 'demo.s257');
    await key({ key: 'F5' });
    const preview = await screen.findByTestId('preview');
    expect(store.getState().view.preview).toBe('chapter');
    await until(() => at(store) === 'demo.s256');
    expect(preview.querySelector('[data-testid="preview-stage"] .nv-slide[data-nv-slide="demo.s256"]')).toBeTruthy();
    expect(screen.getByTestId('preview-label').textContent).toContain('slide 1');
    // a janela por trás fica inerte (Tab não chega a um botão escondido) e o foco está na prévia
    expect(screen.getByTestId('editor-shell').hasAttribute('inert')).toBe(true);
    expect(preview.contains(document.activeElement)).toBe(true);
    // o documento está protegido: as teclas do editor não agem por trás da prévia
    const doc = store.getState().doc;
    const n = orderedSlideIds(doc!.project).length;
    await key({ key: 'd', ctrlKey: true });
    await key({ key: 'Delete' });
    await key({ key: 'm', ctrlKey: true });
    expect(store.getState().doc).toBe(doc);
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(n);
    // joga: "Começar" leva à fala
    act(() => current().game.input({ type: 'click', object: 'demo.s256/3', t: sched.time() }));
    await until(() => at(store) === 'demo.s257');
    expect(current().game.state.vars['seenIntro']).toBe(true);
    // Esc: fecha e o editor fica no slide em que o jogo estava
    await key({ key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    expect(store.getState().view.preview).toBeNull();
    expect(store.getState().selection.slide).toBe('demo.s257');
    expect(store.getState().doc).toBe(doc);
    expect(screen.getByTestId('editor-shell').hasAttribute('inert')).toBe(false);
  });

  it('Shift+F5 começa no slide atual; o 1º toque completa a fala e o 2º avança (pula o oculto)', async () => {
    const store = await openFixture();
    selectSlide(store, 'demo.s257');
    await key({ key: 'F5', shiftKey: true });
    await screen.findByTestId('preview');
    expect(store.getState().view.preview).toBe('current');
    await until(() => at(store) === 'demo.s257');
    await until(() => current().game.view !== null);
    // toque de verdade no palco (ponteiro): o 1º completa o typewriter
    const stage = screen.getByTestId('preview-stage');
    act(() => {
      fireEvent.pointerDown(stage, { pointerId: 1, clientX: 100, clientY: 100, button: 0, isPrimary: true });
      fireEvent.pointerUp(stage, { pointerId: 1, clientX: 100, clientY: 100, button: 0, isPrimary: true });
    });
    await until(() => sched.time() > 200, 30);
    expect(at(store)).toBe('demo.s257');
    act(() => current().game.tap());
    await until(() => at(store) === 'demo.s259');
    await key({ key: 'Escape' });
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    expect(store.getState().selection.slide).toBe('demo.s259');
  });

  it('Do Começo do Jogo: título → Novo Jogo → … → fim do capítulo → título de novo', async () => {
    const store = await openFixture();
    const tab = screen.getByRole('tab', { name: 'Apresentação de Slides' });
    act(() => void fireEvent.click(tab));
    const fromGame = await screen.findByRole('button', { name: /Do Começo do Jogo/ });
    expect((fromGame as HTMLButtonElement).disabled).toBe(false);
    act(() => void fireEvent.click(fromGame));
    const preview = await screen.findByTestId('preview');
    expect(store.getState().view.preview).toBe('game');
    await waitFor(() => expect(preview.querySelector('[data-screen="title"]')).toBeTruthy());
    expect(preview.querySelector('[data-screen="title"]')?.textContent).toContain('Projeto mínimo (fixture)');
    act(() => void fireEvent.click(preview.querySelector('[data-action="new-game"]') as HTMLElement));
    await until(() => at(store) === 'demo.s256');
    expect(preview.querySelector('[data-screen="title"]')).toBeNull();
    act(() => current().game.input({ type: 'click', object: 'demo.s256/3', t: sched.time() }));
    await until(() => at(store) === 'demo.s257');
    act(() => current().game.tap());
    await until(() => sched.time() > 4000, 20, 200);
    act(() => current().game.tap());
    await until(() => at(store) === 'demo.s259');
    // o fim do capítulo (3 s depois; `onEnd: endShow`) volta à tela de título
    await until(() => !!preview.querySelector('[data-screen="title"]'), 400, 50);
    expect(current().game.halted).toBe(true);
    expect(
      current()
        .errors()
        .filter((e) => e.startsWith('error')),
    ).toEqual([]);
    // Fechar pela tela de título: volta ao último slide jogado
    act(
      () => void fireEvent.click(preview.querySelector('[data-screen="title"] [data-action="close"]') as HTMLElement),
    );
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    expect(store.getState().selection.slide).toBe('demo.s259');
  });

  it('"Ver como celular" mostra o slide atual na moldura de 800 × 360; o ▶ da barra de status abre do slide atual', async () => {
    const store = await openFixture();
    selectSlide(store, 'demo.s257');
    act(() => void fireEvent.click(screen.getByTestId('status-play')));
    await screen.findByTestId('preview');
    await until(() => at(store) === 'demo.s257');
    const frame = screen.getByTestId('preview-frame');
    expect(screen.getByTestId('preview').dataset['phone']).toBe('0');
    act(() => void fireEvent.click(screen.getByTestId('preview-phone-frame')));
    await waitFor(() => expect(screen.getByTestId('preview').dataset['phone']).toBe('1'));
    expect(previewExt(store.getState().view).phoneFrame).toBe(true);
    expect(screen.getByTestId('preview-frame')).toBe(frame);
    expect(frame.querySelector('.nv-slide[data-nv-slide="demo.s257"]')).toBeTruthy();
    expect(screen.getByTestId('preview-legibility').textContent).toContain('legíveis');
    // pausa e depuração pela barra
    act(() => void fireEvent.click(screen.getByTestId('preview-pause')));
    await waitFor(() => expect(current().game.paused).toBe(true));
    expect(screen.getByTestId('preview').querySelector('[data-screen="pause"]')).toBeTruthy();
    act(
      () => void fireEvent.click(screen.getByTestId('preview').querySelector('[data-action="resume"]') as HTMLElement),
    );
    await waitFor(() => expect(current().game.paused).toBe(false));
    act(() => void fireEvent.click(screen.getByTestId('preview-dev')));
    expect(
      screen.getByTestId('preview').querySelector('[data-testid="preview-dev"] input[data-var="money"]'),
    ).toBeTruthy();
    act(() => void fireEvent.click(screen.getByTestId('preview-close')));
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
  });

  it('abrir no meio de uma edição de texto e voltar (Esc): o cursor volta ao texto — digitar entra na caixa e o Backspace não exclui a caixa', async () => {
    const BOX = 'demo.s257/5';
    const store = await openFixture();
    act(() => {
      store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [BOX] });
      store.getState().setView({ focus: 'canvas' });
    });
    await waitFor(() =>
      expect(screen.getByTestId('slide-canvas').querySelector('.nv-slide[data-nv-slide="demo.s257"]')).toBeTruthy(),
    );
    await key({ key: 'F2' });
    await waitFor(() => expect(activeTextSession(store)).not.toBeNull());
    const text = activeTextSession(store) as TextEditSession;
    const editor = screen.getByTestId('slide-canvas').querySelector('.nv-text-editor') as HTMLElement;
    act(() => text.focus());
    expect(editor.contains(document.activeElement)).toBe(true);
    act(() => text.view.dispatch(text.view.state.tr.insertText('ABC')));
    // Shift+F5 com o cursor no texto
    act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'F5', shiftKey: true }));
    const preview = await screen.findByTestId('preview');
    expect(editor.contains(document.activeElement)).toBe(false);
    expect(preview.contains(document.activeElement)).toBe(true);
    await until(() => at(store) === 'demo.s257');
    act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' }));
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    // a edição continua E o teclado está nela (antes: foco no <body>)
    expect(store.getState().view.editingText).toBe(BOX);
    expect(activeTextSession(store)).toBe(text);
    expect(editor.contains(document.activeElement)).toBe(true);
    // digitar entra na caixa
    act(() => text.view.dispatch(text.view.state.tr.insertText('XYZ')));
    act(() => store.getState().flushPending());
    const plain = (): string =>
      ((readObject(store.getState().doc!, 'demo.s257', BOX) as ShapeObject | null)?.text?.paragraphs ?? [])
        .map((p) => p.runs.map((r) => r.text).join(''))
        .join('¶');
    expect(plain()).toBe('ABCXYZ');
    // o Backspace vai para o texto (é do campo), não para "Excluir objeto"
    act(() => void fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Backspace' }));
    expect(readObject(store.getState().doc!, 'demo.s257', BOX)).toBeTruthy();
    expect(store.getState().undoLabel()).not.toBe('Excluir objeto');
  });

  it('o Tab fica DENTRO da prévia (laço) e a janela "Jogar no Celular" por trás fica inerte', async () => {
    const store = await openFixture();
    selectSlide(store, 'demo.s257');
    act(() => patchPreviewExt(store, { phone: true }));
    const panel = await screen.findByTestId('phone-panel');
    expect(panel.hasAttribute('inert')).toBe(false);
    await key({ key: 'F5', shiftKey: true });
    const preview = await screen.findByTestId('preview');
    await until(() => at(store) === 'demo.s257');
    expect(panel.hasAttribute('inert')).toBe(true);
    const buttons = [...preview.querySelectorAll<HTMLElement>('button')].filter((b) => !b.closest('[inert]'));
    const first = screen.getByTestId('preview-pause');
    const last = buttons[buttons.length - 1] as HTMLElement;
    expect(buttons[0]).toBe(first);
    // Shift+Tab da própria janela (o foco ao abrir) → o último; Tab do último → o primeiro
    expect(document.activeElement).toBe(preview);
    act(() => void fireEvent.keyDown(preview, { key: 'Tab', shiftKey: true }));
    expect(document.activeElement).toBe(last);
    act(() => void fireEvent.keyDown(last, { key: 'Tab' }));
    expect(document.activeElement).toBe(first);
    act(() => void fireEvent.keyDown(first, { key: 'Tab', shiftKey: true }));
    expect(document.activeElement).toBe(last);
    // fechada a prévia, a janela do celular volta a funcionar
    act(() => void fireEvent.click(screen.getByTestId('preview-close')));
    await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
    expect(screen.getByTestId('phone-panel').hasAttribute('inert')).toBe(false);
  });

  it('100 aberturas: nenhum ouvinte, visão, tela ou áudio sobrando', async () => {
    const store = await openFixture();
    selectSlide(store, 'demo.s257');
    const live = new Map<EventTarget, number>();
    const targets: EventTarget[] = [window, document];
    const restore: (() => void)[] = [];
    for (const t of targets) {
      const add = t.addEventListener.bind(t);
      const remove = t.removeEventListener.bind(t);
      const seen = new Set<unknown>();
      live.set(t, 0);
      t.addEventListener = ((type: string, fn: EventListenerOrEventListenerObject | null, o?: unknown) => {
        const k = `${type}|${String(typeof o === 'object' && o && 'capture' in o ? (o as { capture?: boolean }).capture : !!o)}`;
        const id = { k, fn };
        if (![...seen].some((x) => (x as typeof id).k === k && (x as typeof id).fn === fn)) {
          seen.add(id);
          live.set(t, (live.get(t) ?? 0) + 1);
        }
        add(type, fn, o as AddEventListenerOptions);
      }) as typeof t.addEventListener;
      t.removeEventListener = ((type: string, fn: EventListenerOrEventListenerObject | null, o?: unknown) => {
        const k = `${type}|${String(typeof o === 'object' && o && 'capture' in o ? (o as { capture?: boolean }).capture : !!o)}`;
        for (const x of seen)
          if ((x as { k: string; fn: unknown }).k === k && (x as { fn: unknown }).fn === fn) {
            seen.delete(x);
            live.set(t, (live.get(t) ?? 0) - 1);
          }
        remove(type, fn, o as EventListenerOptions);
      }) as typeof t.removeEventListener;
      restore.push(() => {
        t.addEventListener = add;
        t.removeEventListener = remove;
      });
    }
    const open: number[] = [];
    try {
      const cycle = async (): Promise<void> => {
        act(() => void openPreview(store, 'current'));
        await screen.findByTestId('preview');
        await until(() => at(store) === 'demo.s257');
        open.push(live.get(window) ?? 0);
        act(() => closePreview(store));
        await waitFor(() => expect(screen.queryByTestId('preview')).toBeNull());
      };
      await cycle();
      const base = new Map(live);
      const stages = document.querySelectorAll('.nv-stage').length;
      for (let i = 0; i < 100; i++) await cycle();
      expect(sessions).toHaveLength(101);
      // aberta, a prévia escuta a janela (teclado do jogo, redimensionar…); fechada, nada sobra
      expect(Math.min(...open)).toBeGreaterThan(base.get(window) ?? 0);
      expect(new Set(open).size).toBe(1);
      for (const t of targets) expect(live.get(t)).toBe(base.get(t));
      expect(document.querySelectorAll('.nv-stage').length).toBe(stages);
      expect(document.querySelectorAll('.nve-pv-ui').length).toBe(0);
      expect(document.querySelectorAll('[data-nv-carry] *').length).toBe(0);
      for (const s of sessions) {
        expect(s.game.stats().mountedViews).toBe(0);
        expect(s.game.stats().runningLists).toBe(0);
        expect(s.ui.pendingDialogs).toBe(0);
      }
      // cada prévia que chegou a criar áudio fechou o contexto
      expect(audio.made.every((c) => c.state === 'closed')).toBe(true);
    } finally {
      for (const r of restore) r();
    }
  });
});

// ---------------------------------------------------------------------------------------------------
// Jogar no Celular (a janela; o servidor tem o teste dele: preview-route.test.ts)
// ---------------------------------------------------------------------------------------------------

const TOKEN = '0123456789abcdef0123456789abcdef';

/** Servidor do editor falso: os arquivos da fixture (raiz `fixture`) e as rotas `/__vnbobo/preview/*`. */
function fakeEditorServer() {
  const files = fixtureFiles();
  const pushes: PhonePush[] = [];
  const stops: string[] = [];
  let phones = 0;
  let version = 0;
  let network: PhoneNetwork | null = null;
  const json = (v: unknown, status = 200): Response =>
    new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const path = url.replace(/^https?:\/\/[^/]+/, '');
    if (path.startsWith('/__vnbobo/fixture/minimal/')) {
      const rel = decodeURIComponent(path.slice('/__vnbobo/fixture/minimal/'.length));
      const text = files[rel];
      return text === undefined ? new Response('', { status: 404 }) : new Response(text, { status: 200 });
    }
    if (path === '/__vnbobo/preview/start')
      return json({
        session: TOKEN,
        port: 4567,
        addresses: [
          { address: '192.168.0.50', name: 'Wi-Fi', primary: true, virtual: false },
          { address: '172.20.0.1', name: 'vEthernet (WSL)', primary: false, virtual: true },
        ],
      });
    if (path.startsWith('/__vnbobo/preview/status'))
      return json({ phones, ever: phones > 0, version, ...(network ? { network } : {}) });
    if (path === '/__vnbobo/preview/push') {
      pushes.push(JSON.parse(String(init?.body)) as PhonePush);
      version++;
      return json({ phones, ever: phones > 0, version });
    }
    if (path === '/__vnbobo/preview/stop') {
      stops.push((JSON.parse(String(init?.body)) as { session: string }).session);
      return new Response(null, { status: 204 });
    }
    if (path === '/__vnbobo/api/projects') return json([]);
    return new Response('', { status: 404 });
  }) as typeof fetch;
  return {
    fetchFn,
    pushes,
    stops,
    setPhones: (n: number) => void (phones = n),
    setNetwork: (n: PhoneNetwork | null) => void (network = n),
  };
}

async function openDevFixture(server: ReturnType<typeof fakeEditorServer>): Promise<EditorStore> {
  vi.stubGlobal('fetch', server.fetchFn);
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App
      store={store}
      initial={{ source: createDevSource('fixture', 'minimal', server.fetchFn) }}
      fetcher={server.fetchFn}
      onOpened={() => (opened = true)}
    />,
  );
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

describe('Jogar no Celular (janela)', () => {
  const timing = { ...PHONE_PANEL_TIMING };
  afterEach(() => {
    Object.assign(PHONE_PANEL_TIMING, timing);
    vi.unstubAllGlobals();
  });

  it('QR do endereço da rota padrão (outros embaixo), "Celular conectado ✓", envia o NÃO gravado, fecha a prévia ao fechar', async () => {
    PHONE_PANEL_TIMING.pollMs = 50;
    PHONE_PANEL_TIMING.pushDebounceMs = 30;
    const server = fakeEditorServer();
    const store = await openDevFixture(server);
    selectSlide(store, 'demo.s257');
    act(() => void fireEvent.click(screen.getByRole('tab', { name: 'Apresentação de Slides' })));
    act(() => void fireEvent.click(screen.getByRole('button', { name: /Jogar no Celular/ })));
    const url = await screen.findByTestId('phone-url');
    expect(url.textContent).toBe(`http://192.168.0.50:4567/${TOKEN}/?dev=1&modules=beta&slide=demo.s257`);
    expect((screen.getByTestId('phone-qr') as HTMLImageElement).src).toMatch(/^data:image\/svg\+xml/);
    expect(screen.getByTestId('phone-others').textContent).toContain('vEthernet (WSL) (virtual)');
    expect(screen.getByTestId('phone-status').textContent).toBe('Aguardando o celular…');
    // nada a enviar no começo (o servidor já serve o gravado)
    expect(server.pushes).toHaveLength(0);
    server.setPhones(1);
    await waitFor(() => expect(screen.getByTestId('phone-status').textContent).toBe('Celular conectado ✓'));
    // edição NÃO gravada vai para o celular (só a seção dela)
    act(() => void store.getState().dispatch(setSlideNotes, { slide: 'demo.s257', notes: 'para o celular' }));
    await waitFor(() => expect(server.pushes).toHaveLength(1));
    const push = server.pushes[0] as PhonePush;
    expect(push).toMatchObject({ session: TOKEN, project: null, slide: 'demo.s257' });
    expect(push.sections.map((s) => `${s.chapter}/${s.section}`)).toEqual(['demo/main']);
    expect(push.sections[0]?.slides.find((s) => s.id === 'demo.s257')?.notes).toBe('para o celular');
    // desfazer até o gravado = o celular volta ao gravado
    act(() => void store.getState().undo());
    await waitFor(() => expect(server.pushes).toHaveLength(2));
    expect(server.pushes[1]).toMatchObject({ project: null, sections: [] });
    // fechar a janela fecha a prévia na rede
    act(() => void fireEvent.click(screen.getByTestId('phone-close')));
    await waitFor(() => expect(screen.queryByTestId('phone-panel')).toBeNull());
    expect(server.stops).toEqual([TOKEN]);
    expect(previewExt(store.getState().view).phone).toBe(false);
  });

  it('sem celular depois do tempo: o passo a passo (mesma Wi-Fi, rede Privada, firewall, isolamento)', async () => {
    PHONE_PANEL_TIMING.pollMs = 50;
    PHONE_PANEL_TIMING.helpAfterMs = 150;
    const server = fakeEditorServer();
    const store = await openDevFixture(server);
    act(() => patchPreviewExt(store, { phone: true }));
    const help = await screen.findByTestId('phone-help');
    for (const t of ['MESMA rede Wi-Fi', 'Privada', 'Firewall', 'isolamento']) expect(help.textContent).toContain(t);
    act(() => patchPreviewExt(store, { phone: false }));
    await waitFor(() => expect(server.stops).toEqual([TOKEN]));
  });

  it('rede PÚBLICA / firewall bloqueando: a janela avisa JÁ (sem esperar o passo a passo) e o aviso some quando arruma', async () => {
    PHONE_PANEL_TIMING.pollMs = 50;
    const server = fakeEditorServer();
    // o PC do Erick na verificação: Wi-Fi Pública, "Bloquear" para o Node no perfil Público
    server.setNetwork({
      name: 'Casa-Teste-2.4G',
      category: 'public',
      firewall: { public: 'blocked', private: 'none', domain: 'none' },
      blockedBy: { public: ['Node.js JavaScript Runtime'], private: [], domain: [] },
    });
    const store = await openDevFixture(server);
    act(() => patchPreviewExt(store, { phone: true }));
    const warn = await screen.findByTestId('phone-network');
    expect(warn.textContent).toContain('PÚBLICA');
    expect(warn.textContent).toContain('Casa-Teste-2.4G');
    expect(warn.querySelector('[data-code="firewall-ask"]')).toBeTruthy();
    // o passo a passo (20 s) ainda não apareceu: o aviso veio antes
    expect(screen.queryByTestId('phone-help')).toBeNull();
    // o autor troca para Privada e permite o Node: o aviso some sozinho
    server.setNetwork({
      name: 'Casa-Teste-2.4G',
      category: 'private',
      firewall: { public: 'blocked', private: 'allowed', domain: 'none' },
    });
    await waitFor(() => expect(screen.queryByTestId('phone-network')).toBeNull());
    act(() => patchPreviewExt(store, { phone: false }));
    await waitFor(() => expect(server.stops).toEqual([TOKEN]));
  });

  it('projeto fora da pasta de projetos (pasta do computador, memória): a janela explica', async () => {
    const store = await openFixture();
    act(() => patchPreviewExt(store, { phone: true }));
    const err = await screen.findByTestId('phone-error');
    expect(err.textContent).toContain('pasta de projetos');
  });
});
