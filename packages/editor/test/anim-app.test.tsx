/**
 * E10 — o app inteiro (happy-dom + Fluent) com a fixture: aba ANIMAÇÕES (galeria troca/acrescenta,
 * Painel de Animação com a lista, Intervalo, Mover, Delete; Reproduzir no palco com o amostrador do
 * runtime; trajetória desenhada; Pincel de Animação pelo Alt+Shift+C e clique no objeto) e aba
 * TRANSIÇÕES (galeria nos slides selecionados, Opções de Efeito, Duração, "Ao tocar em qualquer lugar"
 * com a PERGUNTA dos objetos de clique, "Após", Visualizar). Um teste por aba (montar o app custa caro).
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { transitionDurationMs, type Project, type SectionFile } from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { matchPreset } from '../src/animation/presets.ts';
import { flattenSequence, MAIN_SEQ } from '../src/animation/timing.ts';
import { animationExt } from '../src/animation/view.ts';
import { App } from '../src/app/App.tsx';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { transitionExt } from '../src/transitions/view.ts';
import { fixtureFiles, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
const OPEN_TIMEOUT_MS = 90_000;
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

const S1 = 'demo.s256';
const LOGO = 'demo.s256/2';
const BUTTON = 'demo.s256/3';
const S2 = 'demo.s257';

afterEach(() => cleanup());
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

/** A fixture com o botão "Começar" SEM `ui` (objeto com clique que a pergunta do toque lista). */
function source() {
  const files = fixtureFiles();
  const project = JSON.parse(files['project.json'] as string) as Project;
  const file = project.chapters[0]!.sections[0]!.file;
  const sec = JSON.parse(files[file] as string) as SectionFile;
  for (const o of sec.slides[0]!.objects) if (o.id === BUTTON) delete o.ui;
  files[file] = JSON.stringify(sec);
  return createMemorySource({ key: 'minimal-e10', label: 'minimal (E10)', files });
}

async function openApp(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(<App store={store} initial={{ source: source() }} fetcher={noProjects} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true), { timeout: OPEN_TIMEOUT_MS });
  await screen.findByTestId('editor-shell', {}, { timeout: OPEN_TIMEOUT_MS });
  return store;
}

function selectObj(store: EditorStore, slide: string, ids: string[]): void {
  act(() => {
    store.getState().select({ slide, slides: [slide], objects: ids });
    store.getState().setView({ focus: 'canvas' });
  });
}

async function slideShown(slide: string): Promise<void> {
  await waitFor(
    () => expect(screen.getByTestId('slide-canvas').querySelector(`.nv-slide[data-nv-slide="${slide}"]`)).toBeTruthy(),
    { timeout: OPEN_TIMEOUT_MS },
  );
}

const control = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`[data-control="${id}"]`);
  if (!el) throw new Error(`controle ${id} não está na faixa`);
  return el;
};

/** Abre o "▾" de um controle e clica num item do painel suspenso. */
async function pick(id: string, selector: string): Promise<void> {
  act(() => void fireEvent.click(control(id)));
  await waitFor(() => expect(document.querySelector(`[data-control-popover="${id}"] ${selector}`)).toBeTruthy());
  act(() => void fireEvent.click(document.querySelector(`[data-control-popover="${id}"] ${selector}`)!));
}

function type(container: ParentNode, key: string, value: string): void {
  const el = container.querySelector<HTMLInputElement>(`[data-field="${key}"]`);
  if (!el) throw new Error(`campo ${key} não está na tela`);
  act(() => void fireEvent.change(el, { target: { value } }));
  act(() => void fireEvent.keyDown(el, { key: 'Enter' }));
}

const effects = (store: EditorStore, slide: string) =>
  flattenSequence(viewSlide(store.getState().doc, slide)?.timeline, MAIN_SEQ).map((f) => f.effect);

describe('aba Animações e Painel de Animação (app)', { timeout: 300_000 }, () => {
  it('galeria, Adicionar, painel, Intervalo, Mover, Reproduzir, trajetória e Pincel', async () => {
    const store = await openApp();
    selectObj(store, S1, [LOGO]);
    await slideShown(S1);
    act(() => store.getState().setView({ ribbonTab: 'animations' }));
    await waitFor(() => control('animation.gallery'));

    // galeria: Esmaecer no Logo (1ª animação do slide = Com o Anterior)
    await pick('animation.gallery', '[data-animation="entr.fade"]');
    expect(effects(store, S1).map((e) => [e.target.object, matchPreset(e)?.preset.key, e.start])).toEqual([
      [LOGO, 'entr.fade', 'with'],
    ]);
    // Adicionar Animação: Voar para Dentro no botão (Após o Anterior, no fim do Esmaecer)
    selectObj(store, S1, [BUTTON]);
    await pick('animation.addMenu', '[data-animation="entr.flyIn"]');
    expect(effects(store, S1).map((e) => [e.start, e.delay])).toEqual([
      ['with', 0],
      ['after', 500],
    ]);
    // Duração da faixa (o voo do botão) → 1 s
    type(document, 'animation.duration', '1');
    expect(matchPreset(effects(store, S1)[1]!)?.params.dur).toBe(1000);

    // Painel de Animação: duas linhas, passo 0, nomes
    act(() => store.getState().setView({ taskPane: 'animation' }));
    const pane = await screen.findByTestId('animation-pane');
    const rows = (): HTMLElement[] => [...pane.querySelectorAll<HTMLElement>('[data-anim-row]')];
    await waitFor(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]?.textContent).toMatch(/Logo.*Esmaecer/);
    expect(rows()[1]?.textContent).toMatch(/Começar.*Voar para Dentro/);
    // clicar na 1ª linha seleciona a animação e o objeto; Duração no painel → empurra a 2ª
    act(() => void fireEvent.click(rows()[0]!));
    expect(store.getState().selection.objects).toEqual([LOGO]);
    type(screen.getByTestId('animation-timing'), 'animation.pane.duration', '2');
    expect(effects(store, S1).map((e) => e.delay)).toEqual([0, 2000]);
    // Mover Depois (painel) e Delete
    act(() => void fireEvent.click(pane.querySelector('[data-action="down"]')!));
    expect(effects(store, S1).map((e) => e.target.object)).toEqual([BUTTON, LOGO]);
    expect(animationExt(store.getState().view).refs).toEqual([{ seq: -1, index: 1 }]);

    // Reproduzir: o palco toca com o amostrador e volta — DE NOVO também (o token do pedido voltava a 1
    // depois que a prévia terminava e o palco ignorava: só a 1ª tocava), e Parar → Reproduzir
    const playBtn = (): HTMLElement => pane.querySelector<HTMLElement>('[data-action="play"]')!;
    const ext = () => animationExt(store.getState().view);
    for (let i = 0; i < 2; i++) {
      act(() => void fireEvent.click(playBtn()));
      await waitFor(() => expect(ext().playing).toBe(true));
      await waitFor(() => expect(ext().playing).toBe(false), { timeout: 15_000 });
      expect(ext().play).toBeNull();
    }
    act(() => void fireEvent.click(playBtn()));
    await waitFor(() => expect(ext().playing).toBe(true));
    expect(playBtn().textContent).toBe('Parar');
    act(() => void fireEvent.click(playBtn()));
    expect(ext()).toMatchObject({ play: null, playing: false });
    act(() => void fireEvent.click(playBtn()));
    await waitFor(() => expect(ext().playing).toBe(true));
    await waitFor(() => expect(ext().playing).toBe(false), { timeout: 15_000 });
    expect(playBtn().textContent).toMatch(/^Reproduzir/);

    // trajetória: Linhas › Direita no Logo aparece no palco
    selectObj(store, S1, [LOGO]);
    await pick('animation.addMenu', '[data-animation="path.63"]');
    await waitFor(() => expect(document.querySelector('[data-testid="motion-paths"] path')).toBeTruthy());
    expect(document.querySelector('[data-testid="motion-paths"] path')?.getAttribute('d')).toBe('M 0 0 L 0.25 0');

    // Delete no painel tira a selecionada
    const before = effects(store, S1).length;
    act(() => void fireEvent.click(rows()[before - 1]!));
    act(() => void fireEvent.keyDown(pane.querySelector('[role="listbox"]')!, { key: 'Delete' }));
    expect(effects(store, S1)).toHaveLength(before - 1);

    // Pincel de Animação: Logo (Esmaecer) → Alt+Shift+C → clicar no objeto do slide 2
    selectObj(store, S1, [LOGO]);
    act(
      () => void fireEvent.keyDown(document.activeElement ?? document.body, { key: 'C', altKey: true, shiftKey: true }),
    );
    await waitFor(() =>
      expect(animationExt(store.getState().view).painter).toEqual({ slide: S1, object: LOGO, sticky: false }),
    );
    const armedNotice = (): boolean =>
      store.getState().messages.some((m) => m.text.startsWith('Pincel de Animação: clique no objeto'));
    expect(armedNotice()).toBe(true);
    const entries = store.getState().history.past.length;
    // clicar numa LINHA do painel (o botão) não é clicar no slide: o pincel não aplica e continua armado
    const buttonRow = rows().find((r) => r.textContent?.includes('Começar'))!;
    act(() => void fireEvent.click(buttonRow));
    await Promise.resolve();
    expect(store.getState().selection.objects).toEqual([BUTTON]);
    expect(store.getState().history.past.length).toBe(entries);
    expect(animationExt(store.getState().view).painter).not.toBeNull();
    selectObj(store, S2, ['demo.s257/9']);
    await waitFor(() => expect(effects(store, S2).some((e) => e.target.object === 'demo.s257/9')).toBe(true));
    expect(store.getState().history.past.length).toBe(entries + 1);
    expect(animationExt(store.getState().view).painter).toBeNull();
    expect(armedNotice()).toBe(false); // a instrução sai quando o pincel desarma
    const painted = effects(store, S2).filter((e) => e.target.object === 'demo.s257/9');
    expect(painted.map((e) => matchPreset(e)?.preset.key)).toEqual(['entr.fade']);
  });
});

describe('aba Transições (app)', { timeout: 300_000 }, () => {
  it('galeria, Opções de Efeito, Duração, Ao tocar em qualquer lugar (pergunta), Após, Visualizar', async () => {
    const store = await openApp();
    selectObj(store, S1, []);
    await slideShown(S1);
    act(() => store.getState().setView({ ribbonTab: 'transitions' }));
    await waitFor(() => control('transition.gallery'));
    await pick('transition.gallery', '[data-transition="push"]');
    expect(viewSlide(store.getState().doc, S1)?.transition).toEqual({
      type: 'push',
      ms: 1000,
      msSource: 'explicit',
      dir: 'u',
    });
    await pick('transition.effectOptions', '[data-option="option-l"]');
    expect(viewSlide(store.getState().doc, S1)?.transition?.dir).toBe('l');
    type(document, 'transition.duration', '2,5');
    expect(transitionDurationMs(viewSlide(store.getState().doc, S1)!.transition!)).toBe(2500);

    // "Ao tocar em qualquer lugar" num slide com o botão de clique: pergunta; "Sim" marca ui
    const onTap = control('advance.onTap');
    const check = onTap.tagName === 'INPUT' ? onTap : onTap.querySelector('input')!;
    act(() => void fireEvent.click(check));
    // 1 objeto: concordância no singular
    const yes = await screen.findByRole('button', { name: 'Sim, continua' });
    expect(screen.getByText('Este slide tem 1 objeto com clique. Ele continua recebendo o toque?')).toBeTruthy();
    act(() => void fireEvent.click(yes));
    expect(viewSlide(store.getState().doc, S1)?.advance.tapAnywhere).toBe(true);
    expect(readObject(store.getState().doc!, S1, BUTTON)?.ui).toBe(true);
    // "Após": 00:02,50
    type(control('advance.after'), 'advance.after', '00:02,50');
    expect(viewSlide(store.getState().doc, S1)?.advance.afterMs).toBe(2500);

    // Visualizar no slide 2 (Esmaecer de 100 ms, vindo do slide 1): toca e termina
    selectObj(store, S2, []);
    await slideShown(S2);
    // 3 vezes seguidas: cada uma toca (antes a 2ª ficava pendurada com o token repetido)
    for (let i = 0; i < 3; i++) {
      const btn = screen.getAllByRole('button', { name: /Visualizar/ })[0]!;
      let saw = false;
      const stop = store.subscribe((s) => void (transitionExt(s.view).playing && (saw = true)));
      act(() => void fireEvent.click(btn));
      await waitFor(() => expect(transitionExt(store.getState().view).preview).not.toBeNull());
      await waitFor(() => expect(transitionExt(store.getState().view).preview).toBeNull(), { timeout: 15_000 });
      stop();
      expect(saw).toBe(true);
    }
  });
});
