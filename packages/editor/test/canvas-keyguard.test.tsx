/**
 * Contornos de TECLADO do palco (E05, `canvas/keyguard.ts`, happy-dom) com o `SlideCanvas` de
 * verdade e os ouvintes do App ligados na MESMA ordem (KeyTips do E03 em captura antes de todos;
 * atalhos na bolha; `pointerdown` em captura fecha as KeyTips):
 *
 * - Alt usado com o mouse (Alt = sem encaixe) não abre as KeyTips, e o Esc continua cancelando o
 *   arrasto (achado da revisão de 14/10: as letras abriam no meio do gesto e o Esc ia para elas);
 * - o Alt sozinho, sem mouse, continua abrindo as KeyTips;
 * - Selecionar Tudo com o foco nas miniaturas: o palco não toma a tecla, mas a segura no fim da
 *   fila (o navegador selecionava o texto da página).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { SELECT_ALL_KEYS } from '../src/canvas/keyguard.ts';
import { SlideCanvas } from '../src/canvas/SlideCanvas.tsx';
import { BUILTIN_COMMANDS, PLANNED_COMMANDS } from '../src/commands-ui/builtin.ts';
import { COMMANDS as CANVAS_COMMANDS } from '../src/commands-ui/canvas.commands.ts';
import { UiCommandRegistry } from '../src/commands-ui/registry.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { readObject } from '../src/doc/slide-view.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { createKeyTipKeys } from '../src/ribbon/KeyTips.tsx';
import { keyTipStateOf } from '../src/ribbon/keytips.ts';
import { fixtureStore } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });

const assets = { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' };
const PAGE = { left: 100, top: 50 };
const SLIDE = 'demo.s256';
const SHAPE = 'demo.s256/3'; // forma 380,320 200×60

const teardown: (() => void)[] = [];
afterEach(() => {
  for (const f of teardown.splice(0)) f();
  cleanup();
});

/**
 * O palco montado com os ouvintes do App (`App.tsx`) na mesma ordem: as KeyTips em CAPTURA na
 * janela registradas ANTES do palco, os atalhos na BOLHA, o `pointerdown` em captura fechando as
 * KeyTips. O registro tem só os comandos do palco (e os do esqueleto/planejados).
 */
function mount(profile: 'pt' | 'en' = 'pt') {
  const { store } = fixtureStore();
  store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [] });
  store.getState().setView({ keyboardProfile: profile, focus: 'canvas' });
  const env: EditorEnv = { store, source: null, assets };
  const registry = new UiCommandRegistry(profile).register(
    ...BUILTIN_COMMANDS,
    ...PLANNED_COMMANDS,
    ...CANVAS_COMMANDS,
  );
  const controls = createControlRegistry();
  const keyTips = createKeyTipKeys(() => ({ env, registry, controls }));
  const take = (e: KeyboardEvent): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onKeyDownCapture = (e: KeyboardEvent): void => {
    if (keyTips.onKeyDown(e)) take(e);
  };
  const onKeyUpCapture = (e: KeyboardEvent): void => {
    if (keyTips.onKeyUp(e)) take(e);
  };
  const onKey = (e: KeyboardEvent): void => {
    if (handleShortcut(e, registry, env) !== 'none') e.preventDefault();
  };
  const onPointerDown = (): void => keyTips.dismiss();
  window.addEventListener('keydown', onKeyDownCapture, { capture: true });
  window.addEventListener('keyup', onKeyUpCapture, { capture: true });
  window.addEventListener('keydown', onKey);
  window.addEventListener('pointerdown', onPointerDown, { capture: true });
  teardown.push(() => {
    window.removeEventListener('keydown', onKeyDownCapture, { capture: true });
    window.removeEventListener('keyup', onKeyUpCapture, { capture: true });
    window.removeEventListener('keydown', onKey);
    window.removeEventListener('pointerdown', onPointerDown, { capture: true });
  });
  const r = render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        {/* as KeyTips só aparecem com a faixa na tela (`canShow`) */}
        <div data-testid="ribbon" />
        <SlideCanvas />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  const viewport = r.getByTestId('slide-canvas');
  const page = r.getByTestId('slide-page');
  const zoom = (): number => store.getState().view.effectiveZoom;
  page.getBoundingClientRect = () => {
    const left = PAGE.left - viewport.scrollLeft;
    const top = PAGE.top - viewport.scrollTop;
    const width = 960 * zoom();
    const height = 540 * zoom();
    return { left, top, width, height, x: left, y: top, right: left + width, bottom: top + height, toJSON: () => ({}) };
  };
  const at = (x: number, y: number) => ({
    clientX: PAGE.left - viewport.scrollLeft + x * zoom(),
    clientY: PAGE.top - viewport.scrollTop + y * zoom(),
    button: 0,
    pointerId: 1,
  });
  return { store, page, at, registry, unmount: r.unmount };
}

async function mounted(page: HTMLElement): Promise<void> {
  await waitFor(() => {
    const root = page.querySelector<HTMLElement>('.nv-slide');
    expect(root).not.toBeNull();
    expect(root!.style.opacity).toBe('');
  });
}

/** Tecla na janela (pelo `body`, para passar por captura E bolha). Devolve `defaultPrevented`. */
function key(type: 'keydown' | 'keyup', k: string, mods: { alt?: boolean; ctrl?: boolean } = {}, target?: Element) {
  const e = new KeyboardEvent(type, {
    key: k,
    code: k.length === 1 ? `Key${k.toUpperCase()}` : k === 'Alt' ? 'AltLeft' : k,
    altKey: !!mods.alt,
    ctrlKey: !!mods.ctrl,
    bubbles: true,
    cancelable: true,
  });
  act(() => void (target ?? document.body).dispatchEvent(e));
  return e.defaultPrevented;
}

/** Espera os microtasks (o palco fecha as letras num microtask, antes da pintura). */
const settle = (): Promise<void> => act(async () => void (await Promise.resolve()));

const tipsOpen = (store: EditorStore): boolean => keyTipStateOf(store.getState().view) !== null;

describe('Alt usado com o mouse não abre as KeyTips (como no Office)', () => {
  it('Alt apertado e solto NO MEIO do arrasto: sem letras, e o Esc ainda cancela o gesto', async () => {
    const { store, page, at } = mount();
    await mounted(page);
    const before = readObject(store.getState().doc!, SLIDE, SHAPE);
    fireEvent.pointerDown(page, { ...at(480, 350), buttons: 1 });
    fireEvent.pointerMove(page, { ...at(490, 355), buttons: 1 });
    key('keydown', 'Alt', { alt: true });
    fireEvent.pointerMove(page, { ...at(510, 365), buttons: 1, altKey: true });
    key('keyup', 'Alt');
    await settle();
    expect(tipsOpen(store)).toBe(false);
    expect(store.getState().view.keyTips).toBe(false);
    // o Esc vai para o palco (não para as KeyTips): cancela o arrasto
    expect(key('keydown', 'Escape')).toBe(true);
    fireEvent.pointerMove(page, { ...at(530, 375), buttons: 1 });
    fireEvent.pointerUp(page, { ...at(530, 375), buttons: 0 });
    expect(store.getState().history.past).toHaveLength(0);
    expect(readObject(store.getState().doc!, SLIDE, SHAPE)).toEqual(before);
    expect(tipsOpen(store)).toBe(false);
  });

  it('Alt apertado no arrasto e solto DEPOIS de soltar o mouse: o gesto grava e as letras não abrem', async () => {
    const { store, page, at } = mount();
    await mounted(page);
    fireEvent.pointerDown(page, { ...at(480, 350), buttons: 1 });
    fireEvent.pointerMove(page, { ...at(490, 355), buttons: 1 });
    key('keydown', 'Alt', { alt: true });
    fireEvent.pointerMove(page, { ...at(520, 370), buttons: 1, altKey: true });
    fireEvent.pointerUp(page, { ...at(520, 370), buttons: 0, altKey: true });
    expect(store.getState().history.past).toHaveLength(1);
    key('keyup', 'Alt');
    await settle();
    expect(tipsOpen(store)).toBe(false);
    expect(readObject(store.getState().doc!, SLIDE, SHAPE)).toMatchObject({ x: 420, y: 340 });
  });

  it('Alt apertado ANTES do clique e solto depois: as KeyTips não abrem e o Alt solto é segurado', async () => {
    const { store, page, at } = mount();
    await mounted(page);
    key('keydown', 'Alt', { alt: true });
    fireEvent.pointerDown(page, { ...at(480, 350), buttons: 1, altKey: true });
    fireEvent.pointerMove(page, { ...at(500, 360), buttons: 1, altKey: true });
    fireEvent.pointerUp(page, { ...at(500, 360), buttons: 0, altKey: true });
    // sem o `preventDefault`, o navegador levaria o foco do teclado para a barra dele
    expect(key('keyup', 'Alt')).toBe(true);
    await settle();
    expect(tipsOpen(store)).toBe(false);
  });

  it('Alt sozinho, sem mouse, continua abrindo e fechando as KeyTips (o palco não atrapalha)', async () => {
    const { store, page, at } = mount();
    await mounted(page);
    // um arrasto com Alt ANTES não deixa marca: o Alt seguinte é um Alt comum
    fireEvent.pointerDown(page, { ...at(480, 350), buttons: 1 });
    key('keydown', 'Alt', { alt: true });
    fireEvent.pointerUp(page, { ...at(480, 350), buttons: 0, altKey: true });
    key('keyup', 'Alt');
    await settle();
    expect(tipsOpen(store)).toBe(false);

    key('keydown', 'Alt', { alt: true });
    expect(key('keyup', 'Alt')).toBe(true);
    await settle();
    expect(tipsOpen(store)).toBe(true);
    expect(keyTipStateOf(store.getState().view)).toEqual({ level: 'root', typed: '' });
    key('keydown', 'Alt', { alt: true });
    key('keyup', 'Alt');
    await settle();
    expect(tipsOpen(store)).toBe(false);
  });

  it('F10 com o botão segurado no palco não deixa as letras na tela; sem o botão, abre', async () => {
    const { store, page, at } = mount();
    await mounted(page);
    fireEvent.pointerDown(page, { ...at(480, 350), buttons: 1 });
    key('keydown', 'F10');
    await settle();
    expect(tipsOpen(store)).toBe(false);
    fireEvent.pointerUp(page, { ...at(480, 350), buttons: 0 });
    key('keydown', 'F10');
    await settle();
    expect(tipsOpen(store)).toBe(true);
  });

  it('marca velha não vale: Alt do arrasto consumido sem abrir (janela modal) e o Alt seguinte abre', async () => {
    const { store, page, at } = mount();
    await mounted(page);
    fireEvent.pointerDown(page, { ...at(480, 350), buttons: 1 });
    key('keydown', 'Alt', { alt: true });
    fireEvent.pointerUp(page, { ...at(480, 350), buttons: 0, altKey: true });
    // com uma janela modal as KeyTips consomem o Alt solto e não abrem nada
    let close = (): void => {};
    act(() => void (close = store.getState().openModal('teste')));
    key('keyup', 'Alt');
    await settle();
    act(() => close());
    expect(tipsOpen(store)).toBe(false);
    // Alt sozinho depois: abre e fica
    key('keydown', 'Alt', { alt: true });
    key('keyup', 'Alt');
    await settle();
    expect(tipsOpen(store)).toBe(true);
  });
});

describe('Selecionar Tudo com o foco nas miniaturas', () => {
  it('o palco não toma a tecla (seleção e foco iguais), mas a segura: o navegador não seleciona a página', async () => {
    const { store, page, registry } = mount('pt');
    await mounted(page);
    act(() => store.getState().setView({ focus: 'slides' }));
    for (const k of SELECT_ALL_KEYS.keysByProfile.pt ?? []) {
      const letter = k.split('+')[1] as string;
      expect(key('keydown', letter.toLowerCase(), { ctrl: true }), k).toBe(true);
      expect(store.getState().selection.objects).toEqual([]);
      expect(store.getState().view.focus).toBe('slides');
    }
    // num campo de texto a tecla é do campo
    const input = document.createElement('input');
    document.body.append(input);
    teardown.push(() => input.remove());
    expect(key('keydown', 'a', { ctrl: true }, input)).toBe(false);
    // outra tecla sem comando não é segurada
    const free = ['W', 'J', 'Q', 'Y'].find((l) => registry.forKey(`Ctrl+${l}`).length === 0) as string;
    expect(free).toBeDefined();
    expect(key('keydown', free.toLowerCase(), { ctrl: true })).toBe(false);
  });

  it('com o foco no palco o comando roda (todos os objetos visíveis); desmontado, nada é segurado', async () => {
    const { store, page, unmount } = mount('en');
    await mounted(page);
    expect(key('keydown', 'a', { ctrl: true })).toBe(true);
    expect(store.getState().selection.objects.length).toBeGreaterThan(1);
    act(() => store.getState().setView({ focus: 'slides' }));
    unmount();
    expect(key('keydown', 'a', { ctrl: true })).toBe(false);
  });

  it('quem trata a tecla antes (as miniaturas, quando o E04 entregar) vence: o palco não faz nada', async () => {
    const { store, page } = mount('en');
    await mounted(page);
    act(() => store.getState().setView({ focus: 'slides' }));
    let seen = 0;
    const thumbs = (e: KeyboardEvent): void => {
      if (e.ctrlKey && e.key === 'a') {
        seen++;
        e.preventDefault();
      }
    };
    document.body.addEventListener('keydown', thumbs);
    teardown.push(() => document.body.removeEventListener('keydown', thumbs));
    expect(key('keydown', 'a', { ctrl: true })).toBe(true);
    expect(seen).toBe(1);
    expect(store.getState().selection.objects).toEqual([]);
  });
});
