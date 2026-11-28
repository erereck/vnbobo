/**
 * M1 — a interface das ferramentas de imagem:
 * - os COMANDOS (`ui-commands.ts`) e o MENU da imagem (`menu-items.ts`), prontos atrás do gancho pedido
 *   (`commands-ui/image-tools.commands.ts` + `image-tools.menu.ts`): o real substitui o planejado
 *   `picture.removeBackground` da faixa; habilitam só com UMA imagem; Cortar para Proporção = 1 entrada;
 * - a SEÇÃO "Ferramentas de Imagem" do painel Formatar › Imagem (`format-section.tsx`) e a JANELA
 *   (`tool-window.tsx`), montadas aqui direto (happy-dom + Fluent) — os arquivos de gancho que as ligam ao app
 *   (`image-tools.overlay.tsx`, `image-tools.format.tsx`) são pedidos para depois da F5; o app de hoje NÃO as recolhe
 *   (conferido): a seção abre a janela; a sugestão aparece; Marcar Áreas para Manter manda o traço ao motor; Manter
 *   Alterações = imagem nova numa entrada de desfazer; o aviso "em migração" aparece ANTES de aplicar; Cor
 *   Transparente pelo conta-gotas; Descartar não muda nada.
 * O motor roda NA PÁGINA com as dependências de Node (`setImageToolsClient`) e os bytes vêm de `setImageLoader`
 * (a URL `memory://` da fixture não tem `fetch`). Imagem SINTÉTICA.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ImageObject } from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, useEditor, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs } from '../src/app/extensions.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { derivationOf, sampleDerivedEntry, deriveImage } from '../src/doc/commands/image-tools.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import {
  createImageToolsClient,
  setImageLoader,
  setImageToolsClient,
  type ImageToolsClient,
} from '../src/image-tools/client.ts';
import { IMAGE_TOOLS_RIBBON_CONTROLS } from '../src/image-tools/crop-ratio-control.tsx';
import { IMAGE_TOOLS_FORMAT_SECTIONS } from '../src/image-tools/format-section.tsx';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { IMAGE_TOOLS_OVERLAYS } from '../src/image-tools/tool-window.tsx';
import { FORMAT_PANE_SECTIONS } from '../src/panes/format/FormatPane.tsx';
import { IMAGE_TOOLS_MENU_ITEMS } from '../src/image-tools/menu-items.ts';
import type { ToImageWorker } from '../src/image-tools/protocol.ts';
import { imageToolsView, IMAGE_TOOLS_MODAL } from '../src/image-tools/state.ts';
import { IMAGE_TOOLS_COMMANDS } from '../src/image-tools/ui-commands.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import { patchIoView } from '../src/io/view.ts';
import { IMG, syntheticDoc } from './doc-fixture.ts';
import { nodeDeps, synthPng } from './image-tools-support.ts';
import { circle, render as renderSynth } from './image-tools-synth.ts';
import { fixtureDoc, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });

afterEach(() => cleanup());
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
let png: Uint8Array;
beforeAll(async () => {
  Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true });
  const img = renderSynth({
    name: 'logo',
    w: 160,
    h: 120,
    bg: { kind: 'flat', a: [250, 250, 250] },
    shapes: [circle(80, 60, 40, [200, 60, 40])],
  });
  png = await synthPng(img);
  setImageLoader(async () => new Blob([png as BlobPart], { type: 'image/png' }));
});
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
  setImageLoader(null);
  setImageToolsClient(null);
});

/** O cliente das ferramentas com o motor na página e a lista do que a janela pediu. */
function spyClient(): { client: ImageToolsClient; sent: ToImageWorker['type'][]; strokes: number[] } {
  const inner = createImageToolsClient({ createWorker: () => null, deps: nodeDeps });
  const sent: ToImageWorker['type'][] = [];
  const strokes: number[] = [];
  const client: ImageToolsClient = {
    usesWorker: false,
    newSession: () => inner.newSession(),
    request: (msg) => {
      sent.push(msg.type);
      if (msg.type === 'removeBg') strokes.push(msg.params.strokes.length);
      return inner.request(msg);
    },
    dispose: () => inner.dispose(),
  };
  return { client, sent, strokes };
}

/** O registro do app com os comandos da M1 (só os acrescenta se o gancho ainda não os recolheu). */
function m1Registry(): ReturnType<typeof createRegistry> {
  const plain = createRegistry();
  return plain.get('picture.markKeep') ? plain : createRegistry(IMAGE_TOOLS_COMMANDS);
}

describe('comandos e menu (prontos atrás do gancho)', () => {
  it('o real substitui o planejado da faixa; só com UMA imagem; abre a janela; pincéis só com ela aberta', () => {
    const reg = m1Registry();
    const cmd = reg.get('picture.removeBackground');
    expect(cmd?.pending).toBeUndefined();
    expect(cmd?.label).toBe('Remover Plano de Fundo');
    // sem o gancho, o app tem o planejado ("F7"); com ele, o real (o teste vale nos dois casos)
    expect(['F7', undefined]).toContain(createRegistry().get('picture.removeBackground')?.pending);
    const store = createEditorStore({ idle: null, newUlid: seqUlid() });
    store.getState().open(syntheticDoc(), 'teste');
    const env: EditorEnv = { store, source: null, assets: null };
    expect(reg.isEnabled(cmd!, env)).toBe(false);
    act(() => store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/12'] }));
    expect(reg.isEnabled(cmd!, env)).toBe(true);
    expect(reg.isEnabled(reg.get('picture.markKeep')!, env)).toBe(false);
    expect(reg.isEnabled(reg.get('picture.restoreOriginal')!, env)).toBe(false);
    expect(reg.run('picture.removeBackground', env)).toBe(true);
    expect(imageToolsView(store.getState().view)).toEqual({
      mode: 'removeBackground',
      slide: 'a.s1',
      object: 'a.s1/12',
    });
    expect(reg.isEnabled(reg.get('picture.markKeep')!, env)).toBe(true);
    reg.run('picture.markKeep', env);
    expect(imageToolsView(store.getState().view)?.brush).toBe('keep');
    expect(reg.get('picture.markKeep')?.checked?.(env)).toBe(true);
    reg.run('picture.markRemove', env);
    expect(imageToolsView(store.getState().view)?.brush).toBe('remove');
    reg.run('picture.markRemove', env);
    expect(imageToolsView(store.getState().view)?.brush).toBeNull();
    // duas imagens/uma forma: não
    act(() => store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/12', 'a.s1/11'] }));
    expect(reg.isEnabled(cmd!, env)).toBe(false);
    // somente leitura: não
    act(() => store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/12'] }));
    patchIoView(store, { readOnly: 'outra aba' });
    expect(reg.isEnabled(cmd!, env)).toBe(false);
    patchIoView(store, { readOnly: null });
    // Restaurar: só numa imagem derivada
    store.getState().dispatch(deriveImage, {
      slide: 'a.s1',
      id: 'a.s1/12',
      asset: 'e5e5e5e5e5e5e5e5',
      entry: sampleDerivedEntry(IMG, 'e5e5e5e5e5e5e5e5'),
    });
    expect(reg.isEnabled(reg.get('picture.restoreOriginal')!, env)).toBe(true);
    reg.run('picture.restoreOriginal', env);
    expect((readObject(store.getState().doc as EditorDoc, 'a.s1', 'a.s1/12') as ImageObject).image.asset).toBe(IMG);
  });

  it('Cortar para Proporção 1:1 = uma entrada (o picture.crop do Cortar); de novo = "já está"', () => {
    const reg = m1Registry();
    const store = createEditorStore({ idle: null, newUlid: seqUlid() });
    store.getState().open(syntheticDoc(), 'teste');
    const env: EditorEnv = { store, source: null, assets: null };
    act(() => store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/12'] }));
    expect(reg.run('picture.cropRatio.1x1', env)).toBe(true);
    expect(store.getState().history.past.length).toBe(1);
    const o = readObject(store.getState().doc as EditorDoc, 'a.s1', 'a.s1/12') as ImageObject;
    expect(o.w).toBeCloseTo(o.h, 6);
    expect(o.image.crop?.l).toBeGreaterThan(0);
    reg.run('picture.cropRatio.1x1', env);
    expect(store.getState().history.past.length).toBe(1);
    expect(store.getState().messages.at(-1)?.text).toMatch(/já está nessa proporção/);
  });

  it('faixa › Proporção ▾ (controle picture.cropRatio, atrás do gancho): 16:9 = uma entrada; sem imagem, itens desabilitados', async () => {
    const def = IMAGE_TOOLS_RIBBON_CONTROLS[0]!;
    expect(def).toMatchObject({ id: 'picture.cropRatio', label: 'Proporção', kind: 'menu' });
    // enquanto o gancho não existe, o app tem só o que já tinha (nenhum "picture.cropRatio" planejado nem real
    // duplicado); com o gancho, o real
    expect(['picture.cropRatio', undefined]).toContain(createControlRegistry().get('picture.cropRatio')?.id);
    const store = createEditorStore({ idle: null, newUlid: seqUlid() });
    store.getState().open(syntheticDoc(), 'teste');
    const env: EditorEnv = { store, source: null, assets: null };
    const Control = def.component!;
    render(
      <FluentProvider theme={vnboboTheme}>
        <Control env={env} size="small" />
      </FluentProvider>,
    );
    const trigger = document.querySelector('[data-control="picture.cropRatio"]') as HTMLElement;
    expect(trigger.textContent).toMatch(/Proporção/);
    // sem imagem selecionada: os itens aparecem desabilitados
    act(() => void fireEvent.click(trigger));
    const off = await screen.findByRole('menuitem', { name: '16:9' });
    expect(off.getAttribute('aria-disabled')).toBe('true');
    act(() => void fireEvent.keyDown(off, { key: 'Escape' }));
    await waitFor(() => expect(screen.queryByRole('menuitem', { name: '16:9' })).toBeNull());
    act(() => store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/12'] }));
    act(() => void fireEvent.click(trigger));
    const item = await screen.findByRole('menuitem', { name: '16:9' });
    act(() => void fireEvent.click(item));
    expect(store.getState().history.past.length).toBe(1);
    const o = readObject(store.getState().doc as EditorDoc, 'a.s1', 'a.s1/12') as ImageObject;
    expect(o.w / o.h).toBeCloseTo(16 / 9, 6);
  });

  it('o menu da imagem aponta para comandos que existem e some numa forma; IDs sem colidir', () => {
    const reg = m1Registry();
    for (const m of IMAGE_TOOLS_MENU_ITEMS) {
      expect(reg.get(m.command), m.command).toBeDefined();
      expect(m.hideWhenDisabled).toBe(true);
    }
    const ids = IMAGE_TOOLS_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['picture.removeBackground', 'picture.markKeep', 'picture.markRemove']));
    // enquanto a F5 fecha, o app de hoje NÃO recolhe a janela nem a seção (os ganchos são pedidos); depois dos
    // ganchos, cada uma entra UMA vez (o teste continua valendo)
    expect(overlayDefs().filter((d) => d.id === IMAGE_TOOLS_MODAL).length).toBeLessThanOrEqual(1);
    expect(FORMAT_PANE_SECTIONS.filter((d) => d.id === IMAGE_TOOLS_FORMAT_SECTIONS[0]?.id).length).toBeLessThanOrEqual(
      1,
    );
    expect(IMAGE_TOOLS_OVERLAYS.map((d) => d.id)).toEqual([IMAGE_TOOLS_MODAL]);
  });
});

// ---------------------------------------------------------------------------
// A seção do painel + a janela (montadas direto: os ganchos são pedidos)
// ---------------------------------------------------------------------------

const S1 = 'demo.s256';
const LOGO = 'demo.s256/2';

/** A seção "Ferramentas de Imagem" com o contexto do painel (a seleção de agora) + a janela por cima. */
function Harness({ env }: { env: EditorEnv }) {
  const doc = useEditor((s) => s.doc) as EditorDoc;
  const selected = useEditor((s) => s.selection.objects);
  const def = IMAGE_TOOLS_FORMAT_SECTIONS[0]!;
  const objects = selected.map((id) => readObject(doc, S1, id)!);
  const ctx = {
    env,
    doc,
    slideId: S1,
    slide: viewSlide(doc, S1)!,
    objects,
    background: false,
    tab: 'picture' as const,
  };
  const Section = def.component;
  const Window = IMAGE_TOOLS_OVERLAYS[0]!.component;
  return (
    <>
      <div data-testid="section">{def.when?.(ctx) === false ? null : <Section ctx={ctx} />}</div>
      <Window />
    </>
  );
}

function mount(): EditorStore {
  const store = createEditorStore({ idle: null, newUlid: seqUlid() });
  store.getState().open(fixtureDoc(), 'minimal');
  act(() => store.getState().select({ slide: S1, slides: [S1], objects: [LOGO] }));
  const env: EditorEnv = {
    store,
    source: null,
    assets: {
      imageUrl: () => 'memory://img',
      mediaUrl: () => 'memory://media',
      thumbUrl: () => 'memory://thumb',
    } as unknown as EditorEnv['assets'],
  };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <Harness env={env} />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return store;
}

const toolWindow = (): HTMLElement | null => document.querySelector<HTMLElement>('[data-image-tool]');

async function openTool(button: 'picture.removeBackground' | 'picture.transparentColor'): Promise<HTMLElement> {
  const btn = await waitFor(() => {
    const b = screen.getByTestId('section').querySelector<HTMLButtonElement>(`[data-command="${button}"]`);
    expect(b).toBeTruthy();
    expect(b?.disabled).toBe(false);
    return b as HTMLButtonElement;
  });
  act(() => void fireEvent.click(btn));
  return waitFor(() => {
    const w = toolWindow();
    expect(w?.getAttribute('data-image-tool-state')).toBe('ready');
    return w as HTMLElement;
  });
}

/** O canvas da prévia com tamanho de tela (o happy-dom não faz layout). */
function sizedCanvas(win: HTMLElement): HTMLCanvasElement {
  const c = win.querySelector<HTMLCanvasElement>('[data-image-tool-canvas]')!;
  Object.defineProperty(c, 'getBoundingClientRect', {
    value: () => ({
      left: 0,
      top: 0,
      width: 160,
      height: 120,
      right: 160,
      bottom: 120,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  });
  return c;
}

describe('Formatar › Imagem › Ferramentas de Imagem → a janela', () => {
  it('Remover Plano de Fundo: sugestão, marca, aviso "em migração", Manter Alterações = imagem nova numa entrada; Ctrl+Z volta', async () => {
    const spy = spyClient();
    setImageToolsClient(spy.client);
    const store = mount();
    act(() => patchIoView(store, { migrating: true }));
    const win = await openTool('picture.removeBackground');
    // aviso ANTES de aplicar
    expect(win.querySelector('[data-image-tool-migrating]')?.textContent).toMatch(/Concluir a migração/);
    await waitFor(() => expect(win.querySelector('[data-image-tool-status]')?.textContent).toMatch(/da imagem sai/));
    expect(spy.sent.slice(0, 2)).toEqual(['open', 'removeBg']);
    // Marcar Áreas para Manter: um traço no canvas vai ao motor
    act(() => void fireEvent.click(win.querySelector('[data-command="picture.markKeep"]')!));
    await waitFor(() => expect(imageToolsView(store.getState().view)?.brush).toBe('keep'));
    const c = sizedCanvas(win);
    act(() => {
      fireEvent.pointerDown(c, { clientX: 80, clientY: 60, pointerId: 1 });
      fireEvent.pointerMove(c, { clientX: 90, clientY: 62, pointerId: 1 });
      fireEvent.pointerUp(c, { clientX: 90, clientY: 62, pointerId: 1 });
    });
    await waitFor(() => expect(spy.strokes.at(-1)).toBe(1));
    // Excluir Marca (Ctrl+Z na janela) tira o traço sem mexer no documento
    act(() => void fireEvent.keyDown(win, { key: 'z', ctrlKey: true }));
    await waitFor(() => expect(spy.strokes.at(-1)).toBe(0));
    expect(store.getState().history.past.length).toBe(0);
    const before = (readObject(store.getState().doc as EditorDoc, S1, LOGO) as ImageObject).image;
    act(() => void fireEvent.click(screen.getByTestId('image-tool-apply')));
    await waitFor(() => expect(toolWindow()).toBeNull());
    const after = (readObject(store.getState().doc as EditorDoc, S1, LOGO) as ImageObject).image;
    expect(after.asset).not.toBe(before.asset);
    expect({ ...after, asset: before.asset }).toEqual(before); // corte e transparência ficam
    const entry = store.getState().doc?.project.assets[after.asset];
    expect(entry?.hasAlpha).toBe(true);
    expect(derivationOf(entry)).toEqual({ op: 'removeBackground', source: before.asset });
    expect(pendingAssetsOf(store).has(after.asset)).toBe(true);
    expect(store.getState().history.past.length).toBe(1);
    expect(store.getState().messages.at(-1)?.text).toMatch(/Concluir a migração/);
    expect(spy.sent).toContain('encode');
    act(() => void store.getState().undo());
    expect((readObject(store.getState().doc as EditorDoc, S1, LOGO) as ImageObject).image).toEqual(before);
    // a sessão do motor foi fechada com a janela
    await waitFor(() => expect(spy.sent).toContain('close'));
  }, 120_000);

  it('Cor Transparente: o conta-gotas escolhe a cor; Manter Alterações; Descartar fecha sem mudar nada', async () => {
    const spy = spyClient();
    setImageToolsClient(spy.client);
    const store = mount();
    let win = await openTool('picture.transparentColor');
    expect((screen.getByTestId('image-tool-apply') as HTMLButtonElement).disabled).toBe(true); // sem cor ainda
    const c = sizedCanvas(win);
    act(() => void fireEvent.pointerDown(c, { clientX: 2, clientY: 2, pointerId: 1 }));
    await waitFor(() =>
      expect(win.querySelector('[data-image-tool-color]')?.getAttribute('data-image-tool-color')).toBe('250,250,250'),
    );
    await waitFor(() =>
      expect(win.querySelector('[data-image-tool-status]')?.textContent).toMatch(/fica transparente/),
    );
    act(() => void fireEvent.click(screen.getByTestId('image-tool-discard')));
    await waitFor(() => expect(toolWindow()).toBeNull());
    expect(store.getState().history.past.length).toBe(0);
    win = await openTool('picture.transparentColor');
    act(() => void fireEvent.pointerDown(sizedCanvas(win), { clientX: 2, clientY: 2, pointerId: 1 }));
    await waitFor(() => expect((screen.getByTestId('image-tool-apply') as HTMLButtonElement).disabled).toBe(false));
    await waitFor(() => expect(win.getAttribute('data-image-tool-state')).toBe('ready'));
    act(() => void fireEvent.click(screen.getByTestId('image-tool-apply')));
    await waitFor(() => expect(toolWindow()).toBeNull());
    const after = (readObject(store.getState().doc as EditorDoc, S1, LOGO) as ImageObject).image;
    expect(derivationOf(store.getState().doc?.project.assets[after.asset])?.op).toBe('transparentColor');
    expect(store.getState().undoLabel()).toBe('Cor Transparente');
  }, 120_000);
});

// ---------------------------------------------------------------------------
// Corrida do "Manter Alterações" com o cálculo (motor LENTO de mentira)
// ---------------------------------------------------------------------------

/** Cliente que SEGURA os pedidos escolhidos até `release()` — o cálculo lento de uma imagem grande. */
function slowClient(): {
  client: ImageToolsClient;
  log: string[];
  hold: Set<ToImageWorker['type']>;
  release(): void;
  held(): number;
} {
  const inner = createImageToolsClient({ createWorker: () => null, deps: nodeDeps });
  const log: string[] = [];
  const hold = new Set<ToImageWorker['type']>();
  let waiting: (() => void)[] = [];
  const client: ImageToolsClient = {
    usesWorker: false,
    newSession: () => inner.newSession(),
    request: async (msg) => {
      log.push(msg.type === 'removeBg' ? `removeBg:${msg.params.strokes.length}` : msg.type);
      if (hold.has(msg.type)) await new Promise<void>((go) => waiting.push(go));
      return inner.request(msg);
    },
    dispose: () => inner.dispose(),
  };
  return {
    client,
    log,
    hold,
    release: () => {
      const w = waiting;
      waiting = [];
      for (const go of w) go();
    },
    held: () => waiting.length,
  };
}

describe('Manter Alterações × cálculo em andamento', () => {
  it('desabilitado durante "Procurando…"; grava a ÚLTIMA marca; "Gravando…" não volta a "Procurando…"; controles travados', async () => {
    const slow = slowClient();
    setImageToolsClient(slow.client);
    const store = mount();
    const win = await openTool('picture.removeBackground');
    await waitFor(() => expect(win.querySelector('[data-image-tool-status]')?.textContent).toMatch(/da imagem sai/));
    const applyBtn = (): HTMLButtonElement => screen.getByTestId('image-tool-apply') as HTMLButtonElement;
    expect(applyBtn().disabled).toBe(false);
    // daqui em diante o cálculo fica "lento": marca A → o motor demora
    slow.hold.add('removeBg');
    act(() => void fireEvent.click(win.querySelector('[data-command="picture.markRemove"]')!));
    await waitFor(() => expect(imageToolsView(store.getState().view)?.brush).toBe('remove'));
    const c = sizedCanvas(win);
    const stroke = (x: number, y: number): void =>
      act(() => {
        fireEvent.pointerDown(c, { clientX: x, clientY: y, pointerId: 1 });
        fireEvent.pointerMove(c, { clientX: x + 6, clientY: y + 2, pointerId: 1 });
        fireEvent.pointerUp(c, { clientX: x + 6, clientY: y + 2, pointerId: 1 });
      });
    stroke(4, 4);
    await waitFor(() => expect(slow.held()).toBe(1));
    expect(win.getAttribute('data-image-tool-state')).toBe('busy');
    expect(applyBtn().disabled).toBe(true); // a marca A ainda não voltou do motor
    // marca B com a A ainda calculando: espera na fila
    stroke(140, 100);
    act(() => void fireEvent.click(applyBtn())); // desabilitado: nada acontece
    expect(slow.log).not.toContain('encode');
    // o motor termina A, e logo depois B (2 marcas)
    slow.hold.delete('removeBg');
    act(() => slow.release());
    await waitFor(() => expect(win.getAttribute('data-image-tool-state')).toBe('ready'));
    expect(slow.log.filter((l) => l.startsWith('removeBg')).slice(-2)).toEqual(['removeBg:1', 'removeBg:2']);
    expect(applyBtn().disabled).toBe(false);
    // Manter Alterações com a gravação lenta: a fase fica "applying" e os controles travam
    slow.hold.add('encode');
    act(() => void fireEvent.click(applyBtn()));
    await waitFor(() => expect(slow.held()).toBe(1));
    expect(win.getAttribute('data-image-tool-state')).toBe('applying');
    expect((win.querySelector('[data-command="picture.markKeep"]') as HTMLButtonElement).disabled).toBe(true);
    expect(applyBtn().disabled).toBe(true);
    act(() => slow.release());
    await waitFor(() => expect(toolWindow()).toBeNull());
    // o PNG gravado é o da ÚLTIMA marca: o 'encode' veio depois do cálculo com as 2 marcas
    const i = slow.log.indexOf('encode');
    expect(
      slow.log
        .slice(0, i)
        .filter((l) => l.startsWith('removeBg'))
        .at(-1),
    ).toBe('removeBg:2');
    expect(store.getState().history.past.length).toBe(1);
  }, 120_000);
});
