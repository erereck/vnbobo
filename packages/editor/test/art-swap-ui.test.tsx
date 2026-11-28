/**
 * A1 — a JANELA **Trocar por versões melhores…** (`src/art-swap/dialog.tsx`) e os comandos (`commands.ts`), montados
 * aqui direto (os ganchos que os ligam ao app — `*.overlay.tsx`, `*.commands.ts`, `*.menu.ts` — são pedidos para
 * depois da F5): a pasta escolhida (serviços injetados: o `sharp` no lugar do canvas), a grade com a marcação e o
 * motivo, Aplicar = 1 entrada de desfazer; num projeto "em migração", a escolha (Concluir migração e trocar) antes de
 * gravar; o botão do PowerPoint desligado sem leitor de ZIP e, com ele, o mesmo caminho. Projeto SINTÉTICO.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs } from '../src/app/extensions.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { ART_SWAP_COMMANDS, ART_SWAP_MENU_ITEMS } from '../src/art-swap/commands.ts';
import { ART_SWAP_OVERLAYS, ArtSwapDialog, reasonText, whereText } from '../src/art-swap/dialog.tsx';
import type { ArtSwapServices } from '../src/art-swap/services.ts';
import { folderCandidates } from '../src/art-swap/sources.ts';
import { artSwapView, openArtSwap } from '../src/art-swap/state.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import type { ProjectSource } from '../src/io/source.ts';
import { patchIoView } from '../src/io/view.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import {
  artPng,
  derive,
  imageObject,
  imageProject,
  projectImage,
  sharpDecode,
  sharpRasterize,
  slideWith,
  type ProjectImage,
} from './art-swap-support.ts';

configure({ asyncUtilTimeout: 20_000 });
afterEach(() => cleanup());
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

let big: Uint8Array;
let small: ProjectImage;
beforeAll(async () => {
  big = await artPng(61, 800, 1000, { transparent: true });
  small = await projectImage(await derive(big, { side: 200 }), 'heroi.png');
}, 60_000);

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ idle: null });
  store.getState().open(doc, 'teste');
  return store;
}

function project(): EditorDoc {
  return imageProject([small], [slideWith('c.s1', [imageObject('c.s1/1', small.id, 100, 50, 240, 300)])]);
}

const file = (b: Uint8Array) => ({ size: b.byteLength, arrayBuffer: async () => b.slice().buffer });

function services(extra: Partial<ArtSwapServices> = {}): ArtSwapServices {
  return {
    pickFolder: async () => ({
      name: 'Artes',
      files: [{ path: 'heroi-grande.png', file: file(big) }],
      truncated: false,
    }),
    pickPresentation: async () => null,
    zipAvailable: false,
    openZip: async () => null,
    readAsset: async () => small.bytes,
    decode: sharpDecode,
    rasterize: sharpRasterize,
    ...extra,
  };
}

/**
 * Fonte mínima com `fs` (o projeto sintético não tem tabela nem script: o texto de uso é vazio) — com ela a troca
 * pode afirmar "sem uso" e as antigas saem.
 */
const FS_SOURCE = { fs: { read: async () => null } } as unknown as ProjectSource;

/**
 * Registro do app: com o gancho aplicado (W14, `commands-ui/art-swap.commands.ts`) os comandos da A1 já vêm dele;
 * antes, entravam como extras (dois reais com o mesmo ID = erro).
 */
function appRegistry(): ReturnType<typeof createRegistry> {
  const plain = createRegistry();
  const real = plain.get('picture.betterVersionsOfImage');
  return real && !real.pending ? plain : createRegistry(ART_SWAP_COMMANDS);
}

function mount(store: EditorStore, svc: ArtSwapServices, source: ProjectSource | null = null): EditorEnv {
  const env: EditorEnv = { store, source, assets: null };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={{ commands: appRegistry(), controls: createControlRegistry() }}>
          <ArtSwapDialog services={svc} />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return env;
}

describe('comandos, menu e sobreposição (prontos atrás dos ganchos)', () => {
  it('Trocar por versões melhores…: com projeto; a versão do menu só com uma imagem selecionada; abre a janela', () => {
    const reg = appRegistry();
    const cmd = reg.get('picture.betterVersions');
    const here = reg.get('picture.betterVersionsOfImage');
    expect(cmd?.label).toBe('Trocar por versões melhores…');
    expect(cmd?.pending).toBeUndefined();
    const store = storeWith(project());
    const env: EditorEnv = { store, source: null, assets: null };
    expect(reg.isEnabled(cmd!, env)).toBe(true);
    expect(reg.isEnabled(here!, env)).toBe(false); // nada selecionado
    act(() => store.getState().select({ slide: 'c.s1', slides: ['c.s1'], objects: ['c.s1/1'] }));
    expect(reg.isEnabled(here!, env)).toBe(true);
    expect(reg.isEnabled(cmd!, { store: createEditorStore({ idle: null }), source: null, assets: null })).toBe(false);
    void reg.run('picture.betterVersions', env);
    expect(artSwapView(store.getState().view)).toEqual({ open: true });
    expect(ART_SWAP_MENU_ITEMS).toEqual([
      { menu: 'object', command: 'picture.betterVersionsOfImage', group: 'picture', order: 61, hideWhenDisabled: true },
    ]);
    // ID sem colidir com as sobreposições que o app recolhe (com o gancho da W14, `art-swap.overlay.tsx`, uma vez só)
    const ids = overlayDefs().map((d) => d.id);
    expect(ids.filter((id) => id === ART_SWAP_OVERLAYS[0]?.id).length).toBeLessThanOrEqual(1);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('textos: motivo e onde é usada', () => {
    expect(reasonText({ reason: 'bigger', marked: true, visibleGain: true })).toBe(
      'Maior que a atual. O jogo publicado fica mais nítido.',
    );
    expect(reasonText({ reason: 'bigger', marked: true, visibleGain: false })).toMatch(/não muda/);
    expect(reasonText({ reason: 'smaller', marked: false, visibleGain: false })).toMatch(/Menor/);
    expect(reasonText({ reason: 'vectorSame', marked: false, visibleGain: false })).toMatch(/mesmo tamanho da atual/);
    expect(reasonText({ reason: 'ambiguous', marked: false, visibleGain: false })).toMatch(
      /mais de uma imagem parecida/,
    );
    expect(reasonText({ reason: 'vector', marked: true, visibleGain: false })).toMatch(/fica maior que a atual/);
    expect(
      whereText({
        use: {
          asset: 'x',
          objects: 3,
          slides: ['a', 'b'],
          layouts: 1,
          characters: 0,
          cover: true,
          actions: 0,
          displayPt: null,
          unsized: true,
        },
      }),
    ).toBe('3 objetos em 2 slides · 1 layout · capa');
  });
});

describe('a janela', () => {
  it('pasta → grade (marcada, com o motivo) → Aplicar = 1 entrada de desfazer, bytes no PendingAssets', async () => {
    const store = storeWith(project());
    openArtSwap(store);
    mount(store, services());
    expect(screen.getByTestId('art-swap-pptx')).toHaveProperty('disabled', true); // sem o gancho do leitor de ZIP
    fireEvent.click(screen.getByTestId('art-swap-folder'));
    const row = await screen.findByRole('listitem');
    expect(row.textContent).toContain('heroi.png → heroi-grande.png');
    expect(row.textContent).toContain('160 × 200 → 800 × 1000 px · 1 objeto em 1 slide');
    expect(row.textContent).toContain('Maior que a atual. O jogo publicado fica mais nítido.');
    const box = screen.getByRole('checkbox', { name: /Trocar heroi.png/ });
    expect(box).toHaveProperty('checked', true);
    const past = store.getState().history.past.length;
    fireEvent.click(screen.getByTestId('art-swap-apply'));
    await waitFor(() => expect(document.querySelector('[data-art-swap-state="done"]')).not.toBeNull());
    expect(store.getState().history.past.length).toBe(past + 1);
    const to = Object.keys(store.getState().doc?.project.assets ?? {}).find((id) => id !== small.id) as string;
    expect(pendingAssetsOf(store).has(to)).toBe(true);
    store.getState().undo();
    expect(store.getState().doc?.project.assets[to]).toBeUndefined();
  });

  it('desmarcar tudo desliga o Aplicar; nenhum par explica', async () => {
    const store = storeWith(project());
    mount(
      store,
      services({
        pickFolder: async () => ({
          name: 'Outras',
          files: [{ path: 'x.png', file: file(await artPng(62, 640, 480)) }],
          truncated: false,
        }),
      }),
    );
    fireEvent.click(screen.getByTestId('art-swap-folder'));
    await screen.findByText(/Nenhuma imagem desta origem é a mesma arte/);
    expect(screen.getByTestId('art-swap-apply')).toHaveProperty('disabled', true);
  });

  it('projeto "em migração": Aplicar pede a escolha (nada gravado) → Concluir migração e trocar', async () => {
    const store = storeWith(project());
    patchIoView(store, { migrating: true });
    let concluded = 0;
    mount(
      store,
      services({
        applyDeps: {
          conclude: async (e) => {
            concluded++;
            patchIoView(e.store, { migrating: false });
          },
          saveAsCopy: async () => undefined,
        },
      }),
    );
    expect(screen.getByText(/ainda está "em migração"/)).toBeTruthy();
    fireEvent.click(screen.getByTestId('art-swap-folder'));
    await screen.findByRole('listitem');
    const before = store.getState().doc;
    fireEvent.click(screen.getByTestId('art-swap-apply'));
    await screen.findByTestId('art-swap-conclude');
    expect(store.getState().doc).toBe(before);
    expect(pendingAssetsOf(store).list()).toEqual([]);
    fireEvent.click(screen.getByTestId('art-swap-conclude'));
    await waitFor(() => expect(document.querySelector('[data-art-swap-state="done"]')).not.toBeNull());
    expect(concluded).toBe(1);
    expect(store.getState().doc).not.toBe(before);
  });

  it('o plano vale só para o conjunto marcado: desmarcar 1 → Aplicar (pede a escolha) → Voltar → Marcar todas → troca AS DUAS', async () => {
    const bigB = await artPng(62, 1200, 900);
    const b = await projectImage(await derive(bigB, { side: 300 }), 'b.png');
    const doc = imageProject(
      [small, b],
      [
        slideWith('c.s1', [
          imageObject('c.s1/1', small.id, 100, 50, 240, 300),
          imageObject('c.s1/2', b.id, 400, 50, 300, 225),
        ]),
      ],
    );
    const store = storeWith(doc);
    patchIoView(store, { migrating: true });
    mount(
      store,
      services({
        pickFolder: async () => ({
          name: 'Artes',
          files: [
            { path: 'heroi-grande.png', file: file(big) },
            { path: 'b-grande.png', file: file(bigB) },
          ],
          truncated: false,
        }),
        readAsset: async (_e, id) => (id === small.id ? small.bytes : b.bytes),
        applyDeps: {
          conclude: async (e) => patchIoView(e.store, { migrating: false }),
          saveAsCopy: async () => undefined,
        },
      }),
    );
    fireEvent.click(screen.getByTestId('art-swap-folder'));
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2));
    fireEvent.click(screen.getByRole('checkbox', { name: /Trocar b.png/ }));
    fireEvent.click(screen.getByTestId('art-swap-apply'));
    await screen.findByTestId('art-swap-conclude');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todas' }));
    await waitFor(() => expect(screen.getByTestId('art-swap-apply').textContent).toBe('Aplicar (2)'));
    fireEvent.click(screen.getByTestId('art-swap-apply'));
    fireEvent.click(await screen.findByTestId('art-swap-conclude'));
    await waitFor(() => expect(document.querySelector('[data-art-swap-state="done"]')).not.toBeNull());
    const shown = (store.getState().doc?.slides['c.s1']?.objects ?? []).map(
      (o) => (o as { image: { asset: string } }).image.asset,
    );
    expect(shown.filter((x) => x === small.id || x === b.id)).toEqual([]);
    expect(document.querySelector('[data-art-swap-state="done"]')?.textContent).toMatch(/^2 imagens trocadas/);
  });

  it('Cancelar durante "Lendo a pasta…" para a leitura: a pasta que chega depois não abre a grade', async () => {
    const store = storeWith(project());
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let aborted: boolean | null = null;
    mount(
      store,
      services({
        pickFolder: async (signal) => {
          await gate;
          aborted = signal?.aborted ?? null;
          return { name: 'Artes', files: [{ path: 'heroi-grande.png', file: file(big) }], truncated: false };
        },
      }),
    );
    fireEvent.click(screen.getByTestId('art-swap-folder'));
    await screen.findByText('Lendo a pasta…');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    await screen.findByTestId('art-swap-folder'); // voltou à escolha
    await act(async () => {
      release();
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(aborted).toBe(true); // o leitor recebeu o cancelamento
    expect(document.querySelectorAll('[data-art-swap-row]')).toHaveLength(0);
    expect(screen.getByTestId('art-swap-folder')).toBeTruthy();
  });

  it('a grade diz que as antigas saem do projeto (e da pasta, ao salvar) e a mensagem final conta; "Manter" as deixa', async () => {
    for (const keepOld of [false, true]) {
      const store = storeWith(project());
      mount(store, services(), FS_SOURCE);
      fireEvent.click(screen.getByTestId('art-swap-folder'));
      await screen.findByRole('listitem');
      const keep = screen.getByRole('checkbox', {
        name: /Manter as versões antigas no projeto \(senão, as que ficarem sem uso saem do projeto e, ao salvar, da pasta dele\)/,
      });
      expect(keep).toHaveProperty('checked', false);
      if (keepOld) fireEvent.click(keep);
      fireEvent.click(screen.getByTestId('art-swap-apply'));
      await waitFor(() => expect(document.querySelector('[data-art-swap-state="done"]')).not.toBeNull());
      const done = document.querySelector('[data-art-swap-state="done"]')?.textContent ?? '';
      if (keepOld) {
        expect(store.getState().doc?.project.assets[small.id]).toBeDefined();
        expect(done).not.toMatch(/saiu|saíram/);
      } else {
        expect(store.getState().doc?.project.assets[small.id]).toBeUndefined();
        expect(done).toMatch(
          /A versão antiga ficou sem uso e saiu do projeto: ao salvar, o arquivo dela sai da pasta do projeto/,
        );
      }
      cleanup();
    }
  });

  it('o arquivo do PowerPoint (com o leitor de ZIP) entra pelo mesmo caminho', async () => {
    const store = storeWith(project());
    let opened = 0;
    mount(
      store,
      services({
        zipAvailable: true,
        // o real é `ZipReader.open(blobByteSource(arquivo))` (`zip-core.ts`); aqui uma "pasta" no lugar do pacote
        openZip: async () => async () => {
          opened++;
          const origin = folderCandidates('x', [{ path: 'ppt/media/image1.png', file: file(big) }]);
          const part = origin.candidates[0]?.raster;
          return {
            entries: () => [{ name: 'ppt/media/image1.png', size: part?.size ?? 0 }],
            read: async () => big,
            close: async () => undefined,
          };
        },
        pickPresentation: async () => ({
          name: 'Artes.pptx',
          size: 1,
          arrayBuffer: async () => new ArrayBuffer(1),
          slice: () => ({ size: 1, arrayBuffer: async () => new ArrayBuffer(1) }),
        }),
      }),
    );
    expect(screen.getByTestId('art-swap-pptx')).toHaveProperty('disabled', false);
    fireEvent.click(screen.getByTestId('art-swap-pptx'));
    const row = await screen.findByRole('listitem');
    expect(row.textContent).toContain('heroi.png → image1.png');
    expect(opened).toBe(1);
  });
});
