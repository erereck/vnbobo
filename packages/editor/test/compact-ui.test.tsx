/**
 * Interface da COMPACTAÇÃO (V07 — docs/PLANO_F5.md), sobre o projeto SINTÉTICO "como um importado" da V07a (nada
 * dos jogos):
 *
 * - o comando real `compact.open` (pesquisa de comandos) e os itens dos menus da seção e das miniaturas;
 * - projeto "em migração": a janela explica e oferece Concluir migração; concluída, segue sozinha;
 * - projeto carregando: espera; só leitura: explica;
 * - procurar → o que vai mudar ANTES (falas, antes → depois, layouts com o nome editável, personagens) →
 *   Compactar (uma entrada de desfazer por seção, a mensagem na barra) → o relatório → Desfazer a compactação;
 * - o capítulo inteiro (tabela por seção).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs, Overlays } from '../src/app/extensions.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { compactGate, compactView, MIGRATING_TEXT, openCompact } from '../src/compact/state.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, topModal, type EditorStore } from '../src/doc/store.ts';
import { EMPTY_IO_VIEW, patchIoView } from '../src/io/view.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { CHAPTER, SECTION, vnDoc, type SlideSpec } from './compact-detect-support.ts';
import { compactStore } from './compact-support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

const SPECS: SlideSpec[] = [
  { kind: 'beat' },
  { speaker: 'Ana', text: 'Bom dia.' },
  { speaker: 'Beto', text: 'Bom dia, Ana.' },
  { speaker: 'Ana', text: 'Vou ali.', a: { x: 340 } },
  { speaker: 'Beto', text: 'Volta logo.' },
  { speaker: null, text: 'Silêncio.' },
  { kind: 'minigame' },
  { speaker: 'Ana', text: 'Um', secondParagraph: 'e dois.' },
];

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

function select(store: EditorStore, slide: string): void {
  act(() => store.getState().select({ slide, slides: [slide], objects: [] }));
}

describe('V07 — comando e menus', () => {
  it('Compactar falas… é real, nos menus da seção e das miniaturas, e a janela é um overlay', () => {
    const reg = createRegistry();
    const cmd = reg.get('compact.open');
    expect(cmd?.pending).toBeUndefined();
    expect(cmd?.label).toBe('Compactar falas…');
    expect(menuItems('section').map((i) => i.command)).toContain('compact.open');
    expect(menuItems('thumbnails').map((i) => i.command)).toContain('compact.open');
    expect(overlayDefs().map((d) => d.id)).toContain('compact.dialog');
    const store = compactStore(vnDoc(SPECS));
    const env: EditorEnv = { store, source: null, assets: null };
    select(store, `${CHAPTER}.s3`);
    expect(reg.isEnabled(cmd!, env)).toBe(true);
    const none: EditorEnv = { store: createEditorStore({ idle: null }), source: null, assets: null };
    expect(reg.isEnabled(cmd!, none)).toBe(false); // sem projeto
    act(() => void reg.run('compact.open', env));
    expect(compactView(store.getState().view)).toEqual({ chapter: CHAPTER, section: SECTION, scope: 'section' });
  });

  it('a regra de quando vale: sem projeto, só leitura, em migração, carregando', () => {
    const doc = vnDoc(SPECS);
    expect(compactGate(null, EMPTY_IO_VIEW)).toBe('noDoc');
    expect(compactGate(doc, { ...EMPTY_IO_VIEW, readOnly: 'outra aba' })).toBe('readOnly');
    expect(compactGate(doc, { ...EMPTY_IO_VIEW, migrating: true })).toBe('migrating');
    const partial: EditorDoc = createDoc(doc.project, []);
    expect(compactGate(partial, EMPTY_IO_VIEW)).toBe('loading');
    expect(compactGate(doc, EMPTY_IO_VIEW)).toBe('ok');
  });
});

describe('V07 — a janela', () => {
  it('em migração: explica e oferece Concluir migração; concluída, procura sozinha', async () => {
    const store = compactStore(vnDoc(SPECS));
    patchIoView(store, { migrating: true });
    select(store, `${CHAPTER}.s2`);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: SECTION, scope: 'section' }));
    const dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(topModal(store.getState().view)).toBe('compact.dialog'));
    expect(dlg.textContent).toContain(MIGRATING_TEXT);
    expect(within(dlg).getByTestId('compact-conclude').textContent).toBe('Concluir migração…');
    expect(within(dlg).queryByTestId('compact-run')).toBeNull();
    // a migração concluída (o que Arquivo › Concluir migração faz no estado de visão)
    act(() => patchIoView(store, { migrating: false }));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
  });

  it('projeto ainda carregando: espera (nada a compactar antes)', async () => {
    const doc = vnDoc(SPECS);
    const store = compactStore(createDoc(doc.project, []));
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: SECTION, scope: 'section' }));
    const dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    expect(dlg.querySelector('[data-compact-state="loading"]')?.textContent).toMatch(/terminar de carregar/);
    // as seções chegam: procura sozinha
    act(() => void store.getState().hydrate(sectionFiles(doc)));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
  });

  it('procurar → mostrar ANTES → Compactar (1 entrada) → relatório → Desfazer a compactação', async () => {
    const doc = vnDoc(SPECS);
    const store = compactStore(doc);
    select(store, `${CHAPTER}.s2`);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: SECTION, scope: 'section' }));
    const dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
    // nada mudou ainda
    expect(store.getState().doc).toBe(doc);
    expect(store.getState().history.past.length).toBe(0);
    const summary = dlg.querySelector('[data-compact-summary]')?.textContent ?? '';
    expect(summary).toMatch(/falas viram/);
    expect(summary).toMatch(/menor/);
    // o layout a criar, com o nome editável
    const layoutRow = dlg.querySelector('[data-compact-layout]') as HTMLElement;
    expect(layoutRow).not.toBeNull();
    const input = within(layoutRow).getByRole('textbox') as HTMLInputElement;
    act(() => void fireEvent.change(input, { target: { value: 'Caixa da conversa' } }));
    expect(dlg.querySelector('[data-compact-characters]')?.getAttribute('data-compact-characters')).toBe('2');
    expect(dlg.textContent).toContain('Ana');
    expect(dlg.querySelector('[data-compact-leftout]')).not.toBeNull(); // os dois parágrafos ficam
    // Compactar
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-run')));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="done"]')).not.toBeNull());
    const after = store.getState().doc as EditorDoc;
    expect(after.project.layouts?.map((l) => l.name)).toEqual(['Caixa da conversa']);
    expect(after.project.characters.map((c) => c.name).sort()).toEqual(['Ana', 'Beto']);
    expect(Object.values(after.slides).filter((s) => s.inherits).length).toBeGreaterThan(2);
    expect(store.getState().history.past.map((e) => e.label)).toEqual([`Compactar falas — ${SECTION}`]);
    expect(store.getState().messages.at(-1)?.text).toMatch(/^Falas compactadas: /);
    const done = dlg.querySelector('[data-compact-state="done"]') as HTMLElement;
    expect(Number(done.getAttribute('data-compact-applied'))).toBeGreaterThan(0);
    expect(done.getAttribute('data-compact-excluded')).toBe('0');
    expect(dlg.querySelectorAll('[data-compact-outcome="applied"]').length).toBe(1);
    // Desfazer a compactação: o documento de antes
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-undo')));
    await waitFor(() => expect(dlg.textContent).toContain('Compactação desfeita'));
    expect(store.getState().doc).toEqual(doc);
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-close')));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Compactar falas' })).toBeNull());
    expect(topModal(store.getState().view)).toBeNull();
  });

  it('o capítulo inteiro: uma linha por seção, uma entrada de desfazer por seção', async () => {
    const doc = vnDoc(SPECS.slice(5), { extraSections: [['abertura', SPECS.slice(0, 5)]] });
    const store = compactStore(doc);
    select(store, `${CHAPTER}.s2`);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: 'abertura', scope: 'section' }));
    const dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
    act(() => void fireEvent.click(within(dlg).getByRole('radio', { name: /O capítulo inteiro/ })));
    await waitFor(() => expect(dlg.querySelector('[data-compact-sections]')).not.toBeNull());
    expect(dlg.querySelectorAll('[data-compact-sections] tbody tr').length).toBe(2);
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-run')));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="done"]')).not.toBeNull());
    const labels = store.getState().history.past.map((e) => e.label);
    expect(labels[0]).toBe('Compactar falas — abertura');
    expect(labels.length).toBe(dlg.querySelectorAll('[data-compact-outcome="applied"]').length);
  });
});

describe('V07 — correção final: foco, região viva, colunas e layouts que já existem', () => {
  it('depois de Compactar o foco fica DENTRO da janela (região viva com o resultado) e o Esc fecha', async () => {
    const doc = vnDoc(SPECS);
    const store = compactStore(doc);
    select(store, `${CHAPTER}.s2`);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: SECTION, scope: 'section' }));
    const dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-run')));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="done"]')).not.toBeNull());
    const region = dlg.querySelector('[data-compact-result-region]') as HTMLElement;
    expect(region.getAttribute('role')).toBe('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toMatch(/^Falas compactadas: /);
    await waitFor(() => expect(document.activeElement).toBe(region));
    expect(dlg.contains(document.activeElement)).toBe(true);
    // a tabela do relatório conta SLIDES (falas e passos)
    expect([...dlg.querySelectorAll('[data-compact-report] th')].map((th) => th.textContent)).toContain(
      'Slides compactados',
    );
    act(() => void fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Compactar falas' })).toBeNull());
  });

  it('o capítulo: falas compactadas e passos sem fala em colunas separadas (nunca mais que as falas)', async () => {
    const doc = vnDoc(SPECS.slice(0, 6), { extraSections: [['abertura', [{ kind: 'beat' }, ...SPECS.slice(1, 6)]]] });
    const store = compactStore(doc);
    select(store, `${CHAPTER}.s2`);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: 'abertura', scope: 'chapter' }));
    const dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(dlg.querySelector('[data-compact-sections]')).not.toBeNull());
    const heads = [...dlg.querySelectorAll('[data-compact-sections] th')].map((th) => th.textContent);
    expect(heads).toEqual(['Seção', 'Falas', 'Falas compactadas', 'Passos sem fala', 'Antes → depois']);
    for (const tr of dlg.querySelectorAll('[data-compact-sections] tbody tr')) {
      const [, falas, compactadas] = [...tr.querySelectorAll('td')].map((td) => Number(td.textContent));
      expect(compactadas).toBeLessThanOrEqual(falas as number);
    }
  });

  it('a 2ª seção reaproveita o layout da 1ª: a janela o lista como "já existe", sem nome a editar', async () => {
    const doc = vnDoc(SPECS.slice(0, 6), { extraSections: [['abertura', [{ kind: 'beat' }, ...SPECS.slice(1, 6)]]] });
    const store = compactStore(doc);
    select(store, `${CHAPTER}.s2`);
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCompact(store, { chapter: CHAPTER, section: 'abertura', scope: 'section' }));
    let dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
    // a dica do capítulo inteiro (o capítulo tem 2 seções)
    expect(dlg.querySelector('[data-compact-scope-hint]')).not.toBeNull();
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-run')));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="done"]')).not.toBeNull());
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-close')));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Compactar falas' })).toBeNull());
    expect(store.getState().doc?.project.layouts?.length).toBe(1);
    // a seção seguinte
    act(() => openCompact(store, { chapter: CHAPTER, section: SECTION, scope: 'section' }));
    dlg = await screen.findByRole('dialog', { name: 'Compactar falas' });
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="review"]')).not.toBeNull());
    expect(dlg.querySelector('[data-compact-layout]')).toBeNull();
    const existing = dlg.querySelector('[data-compact-layout-existing]') as HTMLElement;
    expect(existing).not.toBeNull();
    expect(within(existing).queryByRole('textbox')).toBeNull();
    expect(dlg.querySelector('[data-compact-characters]')).toBeNull(); // Ana e Beto já existem
    act(() => void fireEvent.click(within(dlg).getByTestId('compact-run')));
    await waitFor(() => expect(dlg.querySelector('[data-compact-state="done"]')).not.toBeNull());
    const after = store.getState().doc as EditorDoc;
    expect(after.project.layouts?.length).toBe(1);
    expect(after.project.characters.map((c) => c.name).sort()).toEqual(['Ana', 'Beto']);
    expect(store.getState().history.past.length).toBe(2);
  });
});
