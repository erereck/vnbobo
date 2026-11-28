// @vitest-environment happy-dom
/**
 * W16 (D 4): PRÉ-CARGA das imagens no Mapa do Jogo (`src/map/preload.ts`) — o palco (buffer duplo) só mostra um slide
 * nunca visto quando as imagens dele ficam prontas; o mapa as deixa prontas ANTES do clique/tecla:
 *
 * - `slideImageUrls`: as URLs que o palco pede (fundo, objetos, preenchimentos, rasters), sem repetir;
 * - `createSlidePreloader`: filas com prioridade (`hover` > `neighbors` > `visible`), pedido novo de uma fila troca o
 *   que ela não começou, `concurrency`, o já pronto não volta a baixar (e passa a ser o mais recente), limite
 *   `maxImages` (solta o usado há mais tempo), falha não repete, `dispose` para tudo; `focus` (o clique): cancela o
 *   que não é do slide clicado e segura `neighbors`/`visible` por `yieldMs` (o `hover` segue);
 * - `visibleBlocks`: os blocos à vista do centro para fora;
 * - no `MapView` (happy-dom, `Image` falso): os blocos LIGADOS ao selecionado são pedidos depois do 1º desenho e o
 *   ponteiro entrando num bloco pede as imagens do slide dele NA FRENTE;
 * - W16 (fechamento): `revivableSlidePreloader` e o `MapView` dentro do `<StrictMode>` (a montagem dupla do
 *   desenvolvimento não deixa a pré-carga desligada — achado do verificador da tarefa D).
 * Projeto SINTÉTICO (`syntheticDoc`).
 */
import { FluentProvider } from '@fluentui/react-components';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { StrictMode, type ReactNode } from 'react';
import type { ImageRef, Slide } from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { createDoc } from '../src/doc/model.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import MapView from '../src/map/MapView.tsx';
import { linkedTo } from '../src/map/model.ts';
import {
  createSlidePreloader,
  MAP_PRELOAD,
  revivableSlidePreloader,
  slideImageUrls,
  visibleBlocks,
} from '../src/map/preload.ts';
import { mapView } from '../src/map/state.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { syntheticProject } from './doc-fixture.ts';
import { fakeClock, seqUlid } from './support.ts';

const urlOf = (ref: Pick<ImageRef, 'asset'>): string => `test-img:${ref.asset}`;
const ASSETS = { imageUrl: urlOf, mediaUrl: (a: string) => `test-media:${a}` };

/** Carregador controlado: cada URL espera `finish(url)` (ou `fail(url)`). */
function controlled() {
  const pending = new Map<string, { ok: (v: unknown) => void; ko: (e: unknown) => void }>();
  const started: string[] = [];
  const signals = new Map<string, AbortSignal>();
  return {
    started,
    pending,
    signals,
    load: (url: string, signal: AbortSignal) =>
      new Promise((ok, ko) => {
        started.push(url);
        signals.set(url, signal);
        pending.set(url, { ok, ko });
        signal.addEventListener('abort', () => ko(new Error('abortado')), { once: true });
      }),
    finish: async (url: string) => {
      pending.get(url)?.ok({ url });
      pending.delete(url);
      await Promise.resolve();
      await Promise.resolve();
    },
    fail: async (url: string) => {
      pending.get(url)?.ko(new Error('x'));
      pending.delete(url);
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

describe('slideImageUrls', () => {
  it('fundo, imagem, preenchimento de forma, rasters de forma e de grupo, pôster — sem repetir', () => {
    const slide = {
      id: 'c.s1',
      hidden: false,
      background: { type: 'image', image: { asset: 'aaaaaaaaaaaaaaaa' }, mode: 'stretch' },
      advance: { onClick: false },
      objects: [
        { id: 'c.s1/1', name: 'F', kind: 'image', x: 0, y: 0, w: 1, h: 1, image: { asset: 'bbbbbbbbbbbbbbbb' } },
        { id: 'c.s1/2', name: 'F2', kind: 'image', x: 0, y: 0, w: 1, h: 1, image: { asset: 'aaaaaaaaaaaaaaaa' } },
        {
          id: 'c.s1/3',
          name: 'S',
          kind: 'shape',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          geometry: { preset: 'rect' },
          fill: { type: 'image', image: { asset: 'cccccccccccccccc' }, mode: 'stretch' },
          raster: { asset: 'dddddddddddddddd' },
        },
        {
          id: 'c.s1/4',
          name: 'G',
          kind: 'group',
          x: 0,
          y: 0,
          w: 1,
          h: 1,
          raster: { asset: 'eeeeeeeeeeeeeeee' },
          children: [],
        },
      ],
    } as unknown as Slide;
    expect(slideImageUrls(slide, ASSETS).sort()).toEqual(
      ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc', 'dddddddddddddddd', 'eeeeeeeeeeeeeeee']
        .map((a) => urlOf({ asset: a }))
        .sort(),
    );
    const plain = { ...slide, background: { type: 'solid', color: '#000000' }, objects: [] } as unknown as Slide;
    expect(slideImageUrls(plain, ASSETS)).toEqual([]);
  });
});

describe('createSlidePreloader', () => {
  const urls: Record<string, string[]> = {
    h: ['u:h1'],
    n1: ['u:n1', 'u:shared'],
    n2: ['u:n2'],
    v1: ['u:v1'],
    v2: ['u:v2', 'u:shared'],
  };
  const make = (c: ReturnType<typeof controlled>, extra: { maxImages?: number; concurrency?: number } = {}) =>
    createSlidePreloader({ urlsOf: (id) => urls[id] ?? [], load: c.load, concurrency: 1, ...extra });

  it('prioridade hover > neighbors > visible; uma de cada vez com concurrency 1', async () => {
    const c = controlled();
    const p = make(c);
    p.want('visible', ['v1', 'v2']);
    expect(c.started).toEqual(['u:v1']); // o 1º começa na hora
    p.want('neighbors', ['n1', 'n2']);
    p.want('hover', ['h']);
    await c.finish('u:v1');
    expect(c.started).toEqual(['u:v1', 'u:h1']);
    await c.finish('u:h1');
    await c.finish('u:n1');
    await c.finish('u:shared');
    await c.finish('u:n2');
    await c.finish('u:v2');
    expect(c.started).toEqual(['u:v1', 'u:h1', 'u:n1', 'u:shared', 'u:n2', 'u:v2']);
    for (const u of c.started) expect(p.ready(u)).toBe(true);
    expect(p.stats).toMatchObject({ requested: 6, loaded: 6, failed: 0 });
  });

  it('pedido novo da MESMA fila troca o que ela não começou; o já pronto não baixa de novo', async () => {
    const c = controlled();
    const p = make(c);
    p.want('visible', ['v1', 'v2']);
    p.want('visible', ['n2']); // o mapa andou: os de antes que não começaram saem
    await c.finish('u:v1');
    expect(c.started).toEqual(['u:v1', 'u:n2']);
    await c.finish('u:n2');
    p.want('hover', ['v1']);
    expect(c.started).toHaveLength(2);
    expect(p.stats.hits).toBe(1);
  });

  it('limite maxImages: solta a usada há mais tempo (a pedida de novo vira a mais recente)', async () => {
    const c = controlled();
    const p = make(c, { maxImages: 2 });
    p.want('visible', ['v1']);
    await c.finish('u:v1');
    p.want('visible', ['h']);
    await c.finish('u:h1');
    p.want('hover', ['v1']); // v1 é a mais recente agora
    p.want('visible', ['n2']);
    await c.finish('u:n2');
    expect(p.ready('u:v1')).toBe(true);
    expect(p.ready('u:n2')).toBe(true);
    expect(p.ready('u:h1')).toBe(false);
    expect(p.stats.evicted).toBe(1);
  });

  it('falha não repete; dispose para tudo; carregador que lança = falha', async () => {
    const c = controlled();
    const p = make(c, { concurrency: 2 });
    p.want('visible', ['v1', 'n2']);
    await c.fail('u:v1');
    p.want('visible', ['v1']);
    expect(c.started).toEqual(['u:v1', 'u:n2']);
    expect(p.stats.failed).toBe(1);
    p.dispose();
    await c.finish('u:n2');
    expect(p.ready('u:n2')).toBe(false);
    p.want('hover', ['h']);
    expect(c.started).toHaveLength(2);
    const throwing = createSlidePreloader({
      urlsOf: () => ['u:x'],
      load: () => {
        throw new Error('sem decode');
      },
    });
    throwing.want('hover', ['x']);
    await Promise.resolve();
    await Promise.resolve();
    expect(throwing.stats.failed).toBe(1);
  });
});

describe('revivableSlidePreloader (W16, fechamento)', () => {
  it('depois do dispose, o próximo uso cria outro (a montagem dupla do StrictMode); antes, nada pedido', async () => {
    const c = controlled();
    const p = revivableSlidePreloader({ urlsOf: (id) => [`u:${id}`], load: c.load, concurrency: 1 });
    expect(p.ready('u:a')).toBe(false); // consultar não cria nada
    p.dispose(); // a limpeza simulada do StrictMode, antes de qualquer uso
    p.want('hover', ['a']);
    expect(c.started).toEqual(['u:a']);
    await c.finish('u:a');
    expect(p.ready('u:a')).toBe(true);
    p.dispose(); // desmontou: para tudo e esquece
    expect(p.ready('u:a')).toBe(false);
    p.want('hover', ['b']); // remontou com o MESMO objeto: volta a pedir
    expect(c.started).toEqual(['u:a', 'u:b']);
    expect(p.stats.requested).toBe(1);
  });
});

describe('createSlidePreloader — focus (o clique tem a vez)', () => {
  const urls: Record<string, string[]> = { a: ['u:a'], b: ['u:b'], c: ['u:c'], d: ['u:d'], h: ['u:h'], z: ['u:z'] };
  it('cancela o que não é do slide clicado, segura neighbors/visible por yieldMs; o hover segue', async () => {
    const c = controlled();
    const p = createSlidePreloader({ urlsOf: (id) => urls[id] ?? [], load: c.load, concurrency: 2, yieldMs: 40 });
    p.want('visible', ['a', 'b', 'c']);
    expect(c.started).toEqual(['u:a', 'u:b']);
    p.focus('b'); // clicou no bloco b: a carga de b continua (é a do palco); a de a é largada
    expect(c.signals.get('u:a')?.aborted).toBe(true);
    expect(c.signals.get('u:b')?.aborted).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(p.stats.aborted).toBe(1);
    expect(p.stats.failed).toBe(0); // cancelada não é falha
    p.want('neighbors', ['d']); // durante a vez do palco: espera
    expect(c.started).toEqual(['u:a', 'u:b']);
    p.want('hover', ['h']); // o ponteiro: segue
    expect(c.started).toEqual(['u:a', 'u:b', 'u:h']);
    await c.finish('u:b');
    await c.finish('u:h');
    expect(c.started).toHaveLength(3);
    await new Promise((r) => setTimeout(r, 60)); // passou a vez: neighbors (e o que sobrou do visible) andam
    expect(c.started.slice(3)).toEqual(['u:d', 'u:c']);
    // a cancelada pode ser pedida de novo
    await c.finish('u:d');
    await c.finish('u:c');
    p.want('visible', ['a']);
    expect(c.started.at(-1)).toBe('u:a');
    expect(p.ready('u:b') && p.ready('u:h') && p.ready('u:d')).toBe(true);
    p.dispose();
  });
});

describe('visibleBlocks', () => {
  it('à vista (centro do bloco na área), do centro para fora, no máximo n', () => {
    const pos = { a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, c: { x: 600, y: 0 }, d: { x: 5000, y: 0 } };
    const view = { x: 0, y: 0, zoom: 1, width: 800, height: 200 };
    const size = { w: 200, h: 80 };
    // a e c empatam na distância: pelo ID
    expect(visibleBlocks(['a', 'b', 'c', 'd'], pos, size, view, 10)).toEqual(['b', 'a', 'c']);
    expect(visibleBlocks(['a', 'b', 'c', 'd'], pos, size, view, 1)).toEqual(['b']);
    // zoom e deslocamento da vista: o centro de d em (5100 × 0,5 − 2400) = 150 px; a, b e c à esquerda, fora
    expect(visibleBlocks(['a', 'b', 'c', 'd'], pos, size, { ...view, zoom: 0.5, x: -2400 }, 10)).toEqual(['d']);
  });
});

// --- no MapView ---------------------------------------------------------------------------------------------
const SIZE = { offsetWidth: 1200, offsetHeight: 700, clientWidth: 1200, clientHeight: 700 };
const saved: Record<string, PropertyDescriptor | undefined> = {};
const created: { src: string }[] = [];
let savedImage: typeof Image;
beforeAll(() => {
  for (const [k, v] of Object.entries(SIZE)) {
    saved[k] = Object.getOwnPropertyDescriptor(HTMLElement.prototype, k);
    Object.defineProperty(HTMLElement.prototype, k, { configurable: true, get: () => v });
  }
  savedImage = globalThis.Image;
  globalThis.Image = class {
    decoding = 'auto';
    src = '';
    constructor() {
      created.push(this);
    }
    decode(): Promise<void> {
      return Promise.resolve();
    }
  } as unknown as typeof Image;
});
afterAll(() => {
  for (const k of Object.keys(SIZE)) {
    const d = saved[k];
    if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[k];
  }
  globalThis.Image = savedImage;
});
afterEach(() => cleanup());

/** O projeto sintético com uma imagem de fundo PRÓPRIA em cada slide (a URL diz de que slide é). */
function openStore(): EditorStore {
  const { project, sections } = syntheticProject();
  let i = 0;
  for (const file of sections)
    for (const sl of file.slides) {
      const asset = (++i).toString(16).padStart(16, 'e');
      project.assets[asset] = {
        kind: 'image',
        mime: 'image/png',
        file: `assets/${asset}.png`,
        bytes: 100,
        w: 960,
        h: 540,
        originalName: `${asset}.png`,
        origin: [{ file: `${asset}.png` }],
      };
      (sl as { background: Slide['background'] }).background = {
        type: 'image',
        image: { asset },
        mode: 'stretch',
      } as Slide['background'];
    }
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid() });
  store.getState().open(createDoc(project, sections), 'sintetico');
  return store;
}

function renderMap(env: EditorEnv, strict = false): void {
  const tree: ReactNode = (
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={{ commands: createRegistry(), controls: createControlRegistry() }}>
          <MapView area={{ top: 0, left: 0, width: 1200, height: 700 }} />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>
  );
  render(strict ? <StrictMode>{tree}</StrictMode> : tree);
}

describe('MapView — a pré-carga ligada', () => {
  it('W16 (fechamento): dentro do <StrictMode> (desenvolvimento) a pré-carga continua pedindo', async () => {
    created.length = 0;
    const store = openStore();
    store.getState().setView({ mode: 'map' });
    renderMap({ store, source: null, assets: ASSETS }, true);
    await waitFor(() => expect(document.querySelector('[data-map-ready="1"]')).not.toBeNull(), { timeout: 20_000 });
    const doc = store.getState().doc!;
    const urlsOfBlock = (id: string): string[] => slideImageUrls(viewSlide(doc, id) as Slide, ASSETS);
    const requested = (): string[] => created.map((i) => i.src);
    // os LIGADOS ao selecionado, depois do 1º desenho (antes do conserto: nada — o pré-carregador já descartado)
    const m = mapView(store.getState());
    const linked = linkedTo(m.result!.graph, m.selected as string, new Set(m.result!.ids));
    const want = [...linked].slice(0, MAP_PRELOAD.neighbors).flatMap(urlsOfBlock);
    expect(want.length).toBeGreaterThan(0);
    await waitFor(() => expect(requested()).toEqual(expect.arrayContaining(want)), { timeout: 5_000 });
    // o ponteiro num bloco ainda não pedido: na hora
    const el = [...document.querySelectorAll<HTMLElement>('.react-flow__node')].find(
      (n) => !requested().includes(urlsOfBlock(n.getAttribute('data-id') ?? '')[0] ?? ''),
    );
    if (el) {
      const before = requested().length;
      fireEvent.mouseEnter(el, { clientX: 100, clientY: 100 });
      expect(requested().slice(before)).toEqual(urlsOfBlock(el.getAttribute('data-id')!));
    }
  }, 60_000);

  it('o ponteiro entrando num bloco pede o slide dele NA HORA; depois do 1º desenho, os LIGADOS ao selecionado', async () => {
    created.length = 0;
    const store = openStore();
    store.getState().setView({ mode: 'map' });
    const env: EditorEnv = { store, source: null, assets: ASSETS };
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={env}>
          <UiRegistriesProvider value={{ commands: createRegistry(), controls: createControlRegistry() }}>
            <MapView area={{ top: 0, left: 0, width: 1200, height: 700 }} />
          </UiRegistriesProvider>
        </EditorEnvProvider>
      </FluentProvider>,
    );
    await waitFor(() => expect(document.querySelectorAll('[data-map-node]').length).toBeGreaterThan(2), {
      timeout: 20_000,
    });
    const doc = store.getState().doc!;
    const urlsOfBlock = (id: string): string[] => slideImageUrls(viewSlide(doc, id) as Slide, ASSETS);
    const requested = (): string[] => created.map((i) => i.src);
    const m = mapView(store.getState());
    const res = m.result!;
    const sel = m.selected as string;
    const linked = linkedTo(res.graph, sel, new Set(res.ids));
    // 1) o ponteiro: um bloco que não é o selecionado nem ligado a ele (nada mais o pediria agora)
    const rendered = new Map(
      [...document.querySelectorAll<HTMLElement>('.react-flow__node')].map((el) => [el.getAttribute('data-id'), el]),
    );
    const target = res.ids.find(
      (id) => rendered.has(id) && id !== sel && !linked.has(id) && !requested().includes(urlsOfBlock(id)[0]!),
    );
    expect(target).toBeDefined();
    const el = rendered.get(target!) as HTMLElement;
    const before = requested().length;
    fireEvent.mouseEnter(el, { clientX: 100, clientY: 100 });
    expect(urlsOfBlock(target!)).toHaveLength(1);
    expect(requested().slice(before)).toEqual(urlsOfBlock(target!)); // na hora (síncrono), só as dele
    // 2) os ligados ao selecionado, depois do 1º desenho
    await waitFor(() => expect(document.querySelector('[data-map-ready="1"]')).not.toBeNull(), { timeout: 20_000 });
    const want = [...linked].slice(0, MAP_PRELOAD.neighbors).flatMap(urlsOfBlock);
    expect(want.length).toBeGreaterThan(0);
    await waitFor(() => expect(requested()).toEqual(expect.arrayContaining(want)), { timeout: 5_000 });
    // 3) com o mapa parado, os à vista (o mapa sintético cabe inteiro): até `MAP_PRELOAD.visible` blocos, além dos de cima
    const blocksRequested = (): number => res.ids.filter((id) => requested().includes(urlsOfBlock(id)[0]!)).length;
    const visibleWant = Math.min(res.ids.length, MAP_PRELOAD.visible);
    await waitFor(() => expect(blocksRequested()).toBeGreaterThanOrEqual(visibleWant), { timeout: 5_000 });
    // só imagens do projeto, pelo resolvedor do editor, cada uma uma vez
    expect(requested().every((u) => u.startsWith('test-img:'))).toBe(true);
    expect(new Set(requested()).size).toBe(requested().length);
  }, 60_000);
});
