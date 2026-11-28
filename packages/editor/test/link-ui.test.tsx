/**
 * Interface do SLIDE VINCULADO (V02 — docs/PLANO_F5.md, EDITOR §12.1/§12.2), sobre a fixture SINTÉTICA
 * `vn` do formato (nada dos jogos):
 *
 * - seletor de alcance SEMPRE à vista (barra de status e faixa — regra 7), lembrado por projeto;
 * - "O alcance nunca é invisível": a barra diz onde mais a edição valeu ("mudou também…");
 * - Painel de Animação: a linha FIXA da máquina de escrever do layout + a lista editável CRUA;
 * - Formatar › Herança com Restaurar herança (por chave e "Restaurar tudo");
 * - menus de contexto: Desvincular, Restaurar herança, Novo passo, Duplicar fala/como comum, Excluir base;
 * - janela Excluir base de falas… (herdeira escolhida; aviso do objeto do mundo que volta oculto);
 * - Nova Fala depois de um slide cuja animação faz um objeto SAIR: a barra oferece tirá-lo;
 * - fantasma do passo de movimento (a pose anterior) no palco;
 * - a ação do store que muda o documento FORA da história (E13 (9)/E02 (8)).
 */
import { FluentProvider } from '@fluentui/react-components';
import type { Effect, Slide } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs, Overlays, statusItemDefs } from '../src/app/extensions.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { LAYER as GHOST_LAYER } from '../src/canvas/layers/link-ghost.tsx';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { unlink } from '../src/doc/commands/link.ts';
import { transformObjects } from '../src/doc/commands/objects.ts';
import { deleteSlides } from '../src/doc/commands/slides.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { editScope, setEditScope, viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { ghostPoses } from '../src/link/ghost.ts';
import { watchReach } from '../src/link/scope.status.tsx';
import { linkScope, restoreLinkScope, setLinkScope } from '../src/link/scope.ts';
import { AnimationPane } from '../src/panes/animation/AnimationPane.tsx';
import { FormatPane } from '../src/panes/format/FormatPane.tsx';
import { setFormatExt } from '../src/panes/format/view.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { StatusBar } from '../src/status/StatusBar.tsx';
import { f5Problems, stageShape, syntheticLines, vnDoc } from './doc-link-support.ts';
import { fixtureStore, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => {
  cleanup();
  setEditScope('forward');
});

// as animações de entrada/saída dos menus/janelas do Fluent (Web Animations) são canceladas pelo
// happy-dom com uma rejeição solta; sem `animate` o Fluent pula a animação (como em format-ui.test.tsx)
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

function storeOf(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, doc.project.id);
  return store;
}

function mount(store: EditorStore, children: ReactNode): EditorEnv {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>{children}</UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return env;
}

function select(store: EditorStore, slide: string, objects: string[] = []): void {
  act(() => store.getState().select({ slide, slides: [slide], objects }));
}

const lastMessage = (store: EditorStore): string => store.getState().messages.at(-1)?.text ?? '';

// ---------------------------------------------------------------------------

describe('seletor de alcance sempre à vista (regra 7)', () => {
  it('barra de status: o valor atual; escolher troca o alcance dos comandos e fica lembrado por projeto', async () => {
    expect(statusItemDefs().map((d) => d.id)).toContain('link.scope');
    const store = storeOf(vnDoc());
    restoreLinkScope(store);
    select(store, 'cena.s3');
    mount(store, <StatusBar />);
    const btn = await screen.findByRole('button', { name: 'Aplicar a: Daqui em diante' });
    expect(btn.textContent).toContain('Aplicar a: Daqui em diante');
    act(() => void fireEvent.click(btn));
    const here = await screen.findByRole('menuitemradio', { name: /Só nesta fala/ });
    act(() => void fireEvent.click(here));
    expect(linkScope(store.getState().view)).toBe('here');
    expect(editScope()).toBe('here');
    await screen.findByRole('button', { name: 'Aplicar a: Só nesta fala' });
    // "Todas as falas com o layout X" só com layout no slide (a cena.s3 herda o layout "fala")
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Aplicar a: Só nesta fala' })));
    const layout = await screen.findByRole('menuitemradio', { name: /Todas as falas com o layout/ });
    expect(layout.getAttribute('aria-disabled')).not.toBe('true');
    // lembrado por PROJETO: outro store do mesmo projeto abre com o mesmo alcance
    const other = storeOf(vnDoc());
    expect(restoreLinkScope(other)).toBe('here');
    setLinkScope(store, 'forward');
  });

  it('projeto sem a F5: a barra não mostra o seletor (nada a escolher); a faixa tem o controle REAL link.scope', () => {
    const { store } = fixtureStore();
    mount(store, <StatusBar />);
    expect(document.querySelector('[data-control="link.scope"]')).toBeNull();
    const real = createControlRegistry().get('link.scope');
    expect(real?.label).toBe('Aplicar a');
    expect(String(real?.component?.name)).not.toMatch(/Planned/);
  });
});

describe('"o alcance nunca é invisível": a barra diz onde mais mudou', () => {
  it('Sequência toda num herdado → "Mudou também…"; Ctrl+Z tira a mensagem', async () => {
    const doc = syntheticLines({ scenes: [{ lines: 6 }] });
    const store = storeOf(doc);
    watchReach(store);
    select(store, 'c.s3', ['c.s1/2']);
    setEditScope('all');
    act(() => void store.getState().dispatch(transformObjects, { slide: 'c.s3', items: [{ id: 'c.s1/2', x: 300 }] }));
    await waitFor(() => expect(lastMessage(store)).toMatch(/Mudou também 5 slides vinculados: slides 1–2 e 4–6/));
    act(() => void store.getState().undo());
    expect(store.getState().messages.some((m) => /Mudou também/.test(m.text))).toBe(false);
    // Só nesta fala na BASE (objeto próprio): os que herdam continuam como estavam — e a barra diz
    setEditScope('here');
    select(store, 'c.s1', ['c.s1/2']);
    act(() => void store.getState().dispatch(transformObjects, { slide: 'c.s1', items: [{ id: 'c.s1/2', x: 310 }] }));
    await waitFor(() => expect(lastMessage(store)).toMatch(/Só nesta fala: os 5 slides que herdam deste continuam/));
    // o sprite 2 do gerador nasce em x = 80 (20 + 2 × 30): as que herdam continuam lá
    expect(viewSlide(store.getState().doc, 'c.s2')?.objects.find((o) => o.id === 'c.s1/2')?.x).toBe(80);
    // mudança ESTRUTURAL (Desvincular, excluir a base): o comando diz o que fez; a frase das edições não entra
    const seen = new Set(store.getState().messages.map((m) => m.id));
    act(() => void store.getState().dispatch(unlink, { slide: 'c.s3' }));
    act(() => void store.getState().dispatch(deleteSlides, { ids: ['c.s1'], references: 'retarget' }));
    await new Promise((r) => setTimeout(r, 0));
    const texts = store
      .getState()
      .messages.filter((m) => !seen.has(m.id))
      .map((m) => m.text)
      .join(' | ');
    expect(texts).not.toMatch(/Mudou também|Só nesta fala: os/);
    expect(texts).toMatch(/passaram a herdar da cópia|continuam com o mesmo palco/);
  });
});

describe('Painel de Animação: a linha FIXA do layout e a lista CRUA', () => {
  it('fala com máquina de escrever: seção fixa "Do layout" com o botão do Slide Mestre; nada da síntese na lista', () => {
    const store = storeOf(vnDoc());
    select(store, 'cena.s2');
    mount(store, <AnimationPane />);
    const pane = screen.getByTestId('animation-pane');
    const fixed = pane.querySelector<HTMLElement>('[data-anim-fixed="typewriter"]');
    expect(fixed).toBeTruthy();
    expect(fixed!.getAttribute('aria-disabled')).toBe('true');
    expect(fixed!.textContent).toContain('Máquina de escrever (por letra, 25 ms)');
    expect(pane.querySelector('[data-anim-fixed-section]')?.getAttribute('data-anim-fixed-section')).toMatch(
      /^Do layout: /,
    );
    // a timeline CRUA da fala está vazia: nenhuma linha editável (a síntese não vira linha)
    expect(pane.querySelectorAll('[data-anim-row]').length).toBe(0);
    expect(within(pane).getByRole('button', { name: 'Editar no Slide Mestre' })).toBeTruthy();
    // passo de encenação (sem fala): as vagas somem, nada do layout
    cleanup();
    select(store, 'cena.s4');
    mount(store, <AnimationPane />);
    expect(document.querySelector('[data-anim-fixed]')).toBeNull();
  });
});

describe('Formatar › Herança: Restaurar herança', () => {
  it('herdado com mudança só nesta fala: lista a chave e Restaurar tira a sobrescrita (1 entrada)', async () => {
    const store = storeOf(vnDoc());
    select(store, 'cena.s2', ['cena.s1/2']);
    const env = mount(store, <FormatPane />);
    act(() => setFormatExt(env, { tab: 'size' }));
    const box = await screen.findByTestId('format-inheritance');
    expect(box.textContent).toContain('Herdado do slide 1');
    expect(box.textContent).toContain('Inverter na horizontal');
    const past = store.getState().history.past.length;
    act(() => void fireEvent.click(within(box).getByRole('button', { name: 'Restaurar' })));
    expect(store.getState().history.past.length).toBe(past + 1);
    expect(store.getState().doc?.slides['cena.s2']?.overrides?.['cena.s1/2']).toBeUndefined();
    expect(f5Problems(store.getState().doc!)).toEqual([]);
    await waitFor(() =>
      expect(screen.getByTestId('format-inheritance').textContent).toContain('Igual ao que vem de cima'),
    );
    // objeto PRÓPRIO (slide sem vínculo): a seção não aparece
    select(store, 'cena.s12', ['cena.s12/2']);
    await waitFor(() => expect(screen.queryByTestId('format-inheritance')).toBeNull());
  });
});

describe('menus de contexto e comandos de interface do vínculo', () => {
  it('somem num slide comum; valem no vinculado; Restaurar herança só com sobrescrita nesta fala', () => {
    const store = storeOf(vnDoc());
    const env: EditorEnv = { store, source: null, assets: null };
    const reg = createRegistry();
    const on = (id: string): boolean => !!reg.get(id)?.enabled?.(env);
    const thumbs = menuItems('thumbnails').map((i) => i.command);
    for (const id of [
      'speech.newStep',
      'link.duplicateLine',
      'link.duplicatePlain',
      'link.unlink',
      'link.deleteBase',
    ]) {
      expect(thumbs).toContain(id);
    }
    expect(menuItems('object').map((i) => i.command)).toContain('link.restore');
    select(store, 'cena.s3');
    expect([on('link.unlink'), on('link.unlinkInheritance'), on('link.duplicateLine'), on('speech.newStep')]).toEqual([
      true,
      true,
      true,
      true,
    ]);
    expect(on('link.deleteBase')).toBe(false); // ninguém herda da cena.s3
    select(store, 'cena.s1');
    expect(on('link.deleteBase')).toBe(true);
    expect(on('link.unlinkInheritance')).toBe(false); // a base não herda de ninguém
    select(store, 'cena.s12');
    expect([on('link.unlink'), on('link.duplicatePlain'), on('link.deleteBase')]).toEqual([false, false, false]);
    select(store, 'cena.s2', ['cena.s1/2']);
    expect(on('link.restore')).toBe(true);
    select(store, 'cena.s3', ['cena.s1/2']);
    expect(on('link.restore')).toBe(false);
    // projeto sem a F5: o Novo passo de movimento (que grava um vinculado) ficava fora antes da P01; a V03 ligou a
    // camada de VN (`LINKED_BY_DEFAULT`) e ele vale em todo projeto
    const plain = fixtureStore().store;
    const envPlain: EditorEnv = { store: plain, source: null, assets: null };
    expect(reg.get('speech.newStep')?.enabled?.(envPlain)).toBe(true);
  });
});

describe('janela Excluir base de falas…', () => {
  it('herdeira padrão; trocar para uma que removeu um objeto do mundo AVISA; Excluir = 1 entrada, mesmo palco', async () => {
    let doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const raw2 = doc.slides['c.s2'] as Slide;
    const raw3 = doc.slides['c.s3'] as Slide;
    doc = {
      ...doc,
      slides: {
        ...doc.slides,
        'c.s2': { ...raw2, removed: ['c.s1/2'] },
        'c.s3': { ...raw3, onEnter: [{ do: 'show', targets: ['c.s1/2'] }] },
      },
    };
    const store = storeOf(doc);
    select(store, 'c.s1');
    const env = mount(store, <Overlays defs={overlayDefs()} />);
    expect(overlayDefs().map((d) => d.id)).toContain('link.deleteBase');
    const reg = createRegistry();
    act(() => void reg.get('link.deleteBase')!.run(env));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir base de falas' });
    expect(store.getState().view.modals.length).toBeGreaterThan(0);
    // padrão = a 1ª que não remove nada (a 3), sem aviso
    const dd = within(dialog).getByRole('combobox');
    expect(dd.textContent).toContain('slide 3');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    // escolher a 2 (que tinha REMOVIDO o sprite que a 3 mostra): aviso + "Excluir mesmo assim"
    act(() => void fireEvent.click(dd));
    act(() => void fireEvent.click(screen.getByRole('option', { name: 'slide 2' })));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toMatch(/OCULTO.*ação do jogo pode mostrá/);
    expect(within(dialog).getByTestId('delete-base-confirm').textContent).toBe('Excluir mesmo assim');
    // volta para a 3 e exclui
    act(() => void fireEvent.click(within(dialog).getByRole('combobox')));
    act(() => void fireEvent.click(screen.getByRole('option', { name: 'slide 3' })));
    await waitFor(() => expect(within(dialog).queryByRole('alert')).toBeNull());
    const before = ['c.s2', 'c.s3', 'c.s4'].map((id) => stageShape(doc, id));
    const past = store.getState().history.past.length;
    act(() => void fireEvent.click(within(dialog).getByTestId('delete-base-confirm')));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Excluir base de falas' })).toBeNull());
    const after = store.getState().doc!;
    expect(store.getState().history.past.length).toBe(past + 1);
    expect(after.slides['c.s1']).toBeUndefined();
    expect(after.project.redirects?.slides?.['c.s1']).toBe('c.s3');
    expect(['c.s2', 'c.s3', 'c.s4'].map((id) => stageShape(after, id))).toEqual(before);
    expect(f5Problems(after)).toEqual([]);
  });

  it('Excluir Slide (Delete) numa base cuja herdeira traria de volta um objeto do mundo ABRE a janela (W9, pedido 1 da V02); sem o caso, exclui direto', async () => {
    let doc = syntheticLines({ scenes: [{ lines: 3 }] });
    const raw = (id: string) => doc.slides[id] as Slide;
    // todas as falas tiram o sprite e uma ação do jogo o mostra: qualquer herdeira o traz de volta OCULTO
    doc = {
      ...doc,
      slides: {
        ...doc.slides,
        'c.s2': { ...raw('c.s2'), removed: ['c.s1/2'] },
        'c.s3': { ...raw('c.s3'), removed: ['c.s1/2'], onEnter: [{ do: 'show', targets: ['c.s1/2'] }] },
      },
    };
    const store = storeOf(doc);
    select(store, 'c.s1');
    const env = mount(store, <Overlays defs={overlayDefs()} />);
    const reg = createRegistry();
    const past = store.getState().history.past.length;
    act(() => void reg.get('slide.delete')!.run(env));
    const dialog = await screen.findByRole('dialog', { name: 'Excluir base de falas' });
    expect(within(dialog).getByRole('alert').textContent).toMatch(/OCULTO/);
    expect(store.getState().doc!.slides['c.s1']).toBeDefined();
    expect(store.getState().history.past.length).toBe(past);
    // o caso comum (nada do mundo volta): Delete exclui direto, 1 entrada
    const plain = storeOf(syntheticLines({ scenes: [{ lines: 3 }] }));
    select(plain, 'c.s1');
    const env2: EditorEnv = { store: plain, source: null, assets: null };
    const past2 = plain.getState().history.past.length;
    act(() => void reg.get('slide.delete')!.run(env2));
    expect(plain.getState().doc!.slides['c.s1']).toBeUndefined();
    expect(plain.getState().history.past.length).toBe(past2 + 1);
  });
});

describe('Nova Fala depois de um slide cuja animação faz um objeto SAIR', () => {
  it('a barra oferece tirar (botão "Tirar daqui em diante" = 1 entrada; Ctrl+Z volta)', async () => {
    const vn = vnDoc();
    const exit: Effect = {
      target: { object: 'cena.s1/3' },
      class: 'exit',
      start: 'click',
      delay: 0,
      behaviors: [{ type: 'set', delay: 0, dur: 1, attr: 'style.visibility', to: 'hidden' }],
    };
    const s1 = vn.slides['cena.s1'] as Slide;
    const doc: EditorDoc = {
      ...vn,
      slides: { ...vn.slides, 'cena.s1': { ...s1, timeline: { main: [{ trigger: 'click', effects: [exit] }] } } },
    };
    const store = storeOf(doc);
    watchReach(store);
    select(store, 'cena.s1');
    act(() => void store.getState().dispatch(newLine, { after: 'cena.s1', mode: 'linked' }));
    const made = store.getState().selection.slide as string;
    expect(made).not.toBe('cena.s1');
    await waitFor(() => expect(store.getState().messages.at(-1)?.action?.label).toBe('Tirar daqui em diante'));
    const msg = store.getState().messages.at(-1)!;
    expect(msg.text).toMatch(/sai com uma animação, mas continua no palco deste/);
    expect(viewSlide(store.getState().doc, made)?.objects.some((o) => o.id === 'cena.s1/3')).toBe(true);
    act(() => void store.getState().runMessageAction(msg.id));
    const after = store.getState().doc!;
    const has = (slide: string): boolean => !!viewSlide(after, slide)?.objects.some((o) => o.id === 'cena.s1/3');
    // "Daqui em diante" a partir da fala nova: ela e o trecho contíguo da família na faixa (até o balão,
    // a cena.s6); a base — que define o objeto e o faz sair — continua com ele
    expect([has(made), has('cena.s2'), has('cena.s3'), has('cena.s6')]).toEqual([false, false, false, false]);
    expect(has('cena.s1')).toBe(true);
    expect(f5Problems(after)).toEqual([]);
    act(() => void store.getState().undo());
    expect(viewSlide(store.getState().doc, made)?.objects.some((o) => o.id === 'cena.s1/3')).toBe(true);
  });
});

describe('fantasma do passo de movimento', () => {
  it('passo (vinculado sem fala) com a pose mudada: o contorno na pose ANTERIOR; fala ou slide comum: nada', () => {
    const doc = vnDoc();
    const poses = ghostPoses(doc, 'cena.s4');
    expect(poses.map((g) => g.id)).toEqual(['cena.s1/2']);
    const baseX = viewSlide(doc, 'cena.s1')?.objects.find((o) => o.id === 'cena.s1/2')?.x as number;
    expect(Math.min(...poses[0]!.corners.map((c) => c.x))).toBeCloseTo(baseX, 3);
    expect(ghostPoses(doc, 'cena.s4')).toBe(poses); // memoizado
    expect(ghostPoses(doc, 'cena.s2')).toEqual([]); // fala (tem `line`)
    expect(ghostPoses(doc, 'cena.s12')).toEqual([]);
    const store = storeOf(doc);
    const Layer = GHOST_LAYER.component;
    mount(
      store,
      <svg>
        <Layer
          slideId="cena.s4"
          slide={viewSlide(doc, 'cena.s4')!}
          stage={{ w: 960, h: 540 }}
          scale={1}
          selected={[]}
        />
      </svg>,
    );
    expect(document.querySelector('[data-ghost="cena.s1/2"]')).toBeTruthy();
  });
});

describe('store: mudar o documento FORA da história (E13 (9) / E02 (8))', () => {
  it('reescreve as entradas que trariam o valor velho; sujo até gravar; recusa com transação aberta', () => {
    const { store } = fixtureStore();
    const st = () => store.getState();
    act(() => void st().dispatch(transformObjects, { slide: 'demo.s256', items: [{ id: 'demo.s256/2', x: 11 }] }));
    const id0 = st().doc!.project.id;
    const rewrite = (p: { path: (string | number)[]; value?: unknown }) =>
      p.path.join('.') === 'project.id' ? { ...p, value: 'novo' } : p;
    expect(st().rebaseOutsideHistory((d) => ({ ...d, project: { ...d.project, id: 'novo' } }), rewrite as never)).toBe(
      true,
    );
    expect(st().doc!.project.id).toBe('novo');
    expect(st().isDirty()).toBe(true);
    act(() => void st().undo());
    expect(st().doc!.project.id).toBe('novo');
    expect(id0).not.toBe('novo');
    // mesmo documento: só a história; transação aberta: recusa
    expect(
      st().rebaseOutsideHistory(
        (d) => d,
        (p) => p,
      ),
    ).toBe(true);
    const tx = st().begin('teste');
    expect(
      st().rebaseOutsideHistory(
        (d) => d,
        (p) => p,
      ),
    ).toBe(false);
    tx.cancel();
    expect(
      st().rebaseOutsideHistory(
        (d) => d,
        (p) => p,
      ),
    ).toBe(true);
  });
});
