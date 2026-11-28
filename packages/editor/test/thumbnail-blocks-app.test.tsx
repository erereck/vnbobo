// @vitest-environment happy-dom
/**
 * FAIXA COM BLOCOS DE FALAS (V09 — docs/PLANO_F5.md, V09), em happy-dom, sobre a fixture SINTÉTICA `vn` do formato e
 * o gerador do V02 (nada dos jogos): a camada recolhida pela faixa (`src/thumbnails/blocks/blocks.strip.tsx`), os
 * selos (faixa e Classificação de Slides), o realce da família, o colchete com ▾/▸, o bloco RECOLHIDO (linha
 * `custom`: contagem curta, 1ª fala, números, item "Bloco de N falas, recolhido" para o leitor de tela), clique (ativo =
 * o último slide)/clique duplo, ARRASTAR o bloco (1 entrada, o palco de cada slide igual), o teclado (→/← e ↓/↑ pelo
 * registro de atalhos), excluir o bloco recolhido (a barra diz quantos slides), o alvo do ▾/▸ até a moldura e os
 * itens do menu; projeto sem vínculo = a faixa de sempre (sem calha, sem selo, as MESMAS linhas).
 *
 * Sem layout no happy-dom: a faixa usa 220 px de largura e 900 px de janela; topo da lista = 0 na tela, então o Y do
 * ponteiro = Y do conteúdo (as posições vêm do `style.top` das linhas).
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { STRIP_LAYERS } from '../src/thumbnails/blocks/blocks.strip.tsx';
import { blocksOf } from '../src/thumbnails/blocks/model.ts';
import { collapsedBlocks, setBlocksCollapsed } from '../src/thumbnails/blocks/state.ts';
import { SlideSorterOverlay } from '../src/thumbnails/SlideSorter.tsx';
import { STRIP_LAYER_DEFS } from '../src/thumbnails/strip-layers.tsx';
import { ThumbnailPane } from '../src/thumbnails/ThumbnailPane.tsx';
import { syntheticLines, vnDoc } from './doc-link-support.ts';
import { fixtureStore, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
beforeEach(() => {
  try {
    globalThis.localStorage?.clear();
  } catch {
    // sem preferência do navegador
  }
});
afterEach(() => cleanup());

function storeWith(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, doc.project.id);
  return store;
}

function mount(store: EditorStore, children: ReactNode) {
  const env: EditorEnv = { store, source: null, assets: null };
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>{children}</UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { env, registries };
}

const strip = () => screen.getByTestId('thumbnails');
const slideRow = (id: string) =>
  strip().querySelector<HTMLElement>(`[data-slide="${id}"][role="option"]:not([data-layer])`);
const blockRow = (head: string) => strip().querySelector<HTMLElement>(`[data-strip-row="block:${head}"]`);
const toggle = (head: string) => strip().querySelector<HTMLElement>(`[data-block-toggle="${head}"]`)!;
const badge = (id: string) => slideRow(id)?.querySelector('[data-testid="strip-badges"]')?.textContent ?? null;
const select = (store: EditorStore, id: string) => act(() => store.getState().select({ slide: id, slides: [id] }));
const topOf = (el: HTMLElement) => Number.parseFloat(el.style.top);

describe('selos, calha, colchetes e realce', () => {
  it('selos "base de N" / "vinculada a N"; a calha só em projeto com vínculo; um colchete com ▾ por bloco', () => {
    const store = storeWith(vnDoc());
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    expect(STRIP_LAYER_DEFS.map((d) => d.id)).toEqual(expect.arrayContaining(['blocks.family', 'blocks.families']));
    expect(badge('cena.s1')).toBe('base de 5');
    expect(badge('cena.s2')).toBe('vinculada a 1');
    expect(badge('cena.s5')).toBe('vinculada a 4');
    expect(badge('cena.s12')).toBeNull();
    // calha de 12 px (a linha do slide é empurrada: 4 + 12)
    expect(slideRow('cena.s1')!.style.paddingLeft).toBe('16px');
    const toggles = [...strip().querySelectorAll<HTMLElement>('[data-block-toggle]')];
    expect(
      toggles.map((t) => [t.dataset['blockToggle'], t.dataset['blockCollapsed'], t.dataset['blockSlides']]),
    ).toEqual([
      ['cena.s1', 'false', '6'],
      ['cena.s7', 'false', '2'],
      ['cena.s10', 'false', '2'],
    ]);
    expect(toggles.every((t) => t.textContent === '▾' && t.hasAttribute('data-strip-interactive'))).toBe(true);
    // o colchete vai do topo do bloco ao fim da última linha dele
    const bracket = strip().querySelector<HTMLElement>('[data-block-bracket="cena.s1"]')!;
    const s1 = topOf(slideRow('cena.s1')!);
    const s6 = slideRow('cena.s6')!;
    expect(topOf(bracket)).toBe(s1 + 22);
    expect(topOf(bracket) + Number.parseFloat(bracket.style.height)).toBe(
      topOf(s6) + Number.parseFloat(s6.style.height) - 6,
    );
    // clique no colchete = seleciona o bloco
    act(() => void fireEvent.click(bracket));
    expect(store.getState().selection).toMatchObject({
      slide: 'cena.s1',
      slides: ['cena.s1', 'cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6'],
    });
  });

  it('realce da família: selecionar a base (ou uma fala) tinge a cena inteira; a base e a base direta, mais forte', () => {
    const store = storeWith(vnDoc());
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    select(store, 'cena.s12');
    expect(screen.queryByTestId('family-highlight')).toBeNull();
    select(store, 'cena.s1');
    const fam = screen.getByTestId('family-highlight');
    expect(fam.dataset['familyRoot']).toBe('cena.s1');
    expect([...fam.querySelectorAll<HTMLElement>('[data-family-row]')].map((r) => r.dataset['familyRow'])).toEqual([
      'cena.s1',
      'cena.s2',
      'cena.s3',
      'cena.s4',
      'cena.s5',
      'cena.s6',
    ]);
    // por baixo das linhas (a camada vem antes das linhas no DOM)
    const layer = fam.closest('[data-strip-layer]')!;
    expect(layer.getAttribute('data-strip-layer')).toBe('blocks.family');
    expect(!!(layer.compareDocumentPosition(slideRow('cena.s1')!) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true);
    // de uma fala depois do passo: a base direta (o passo) também fica forte
    select(store, 'cena.s5');
    const rows = [...screen.getByTestId('family-highlight').querySelectorAll<HTMLElement>('[data-family-row]')];
    const strong = rows.filter((r) => r.className.split(' ').length > rows[1]!.className.split(' ').length);
    expect(rows).toHaveLength(6);
    expect(strong.map((r) => r.dataset['familyRow']).sort()).toEqual(['cena.s1', 'cena.s4']);
  });

  it('projeto SEM vínculo (fixture minimal): sem calha, sem selo, sem colchete, as mesmas linhas', () => {
    const { store } = fixtureStore();
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const row = strip().querySelector<HTMLElement>('[data-slide="demo.s256"][role="option"]')!;
    expect(row.style.paddingLeft).toBe('');
    expect(strip().querySelector('[data-testid="strip-badges"]')).toBeNull();
    expect(strip().querySelector('[data-block-toggle]')).toBeNull();
    expect(strip().querySelectorAll('[role="option"]')).toHaveLength(4);
  });
});

describe('bloco recolhido', () => {
  it('▾ recolhe: UMA linha no lugar das 6 — contagem, 1ª fala, números, item do leitor de tela; ▸/clique duplo abre', () => {
    const store = storeWith(vnDoc());
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    // o alvo do ▾ vai até a moldura (o número do 1º slide): 32 px à direita da calha de 12
    expect(toggle('cena.s1').querySelector<HTMLElement>('[data-block-hit]')!.style.right).toBe('-32px');
    act(() => void fireEvent.click(toggle('cena.s1').querySelector('[data-block-hit]')!));
    expect([...collapsedBlocks(store.getState().view, store.getState().doc!.project.id)]).toEqual([
      'cena.s1',
      'cena.s2',
      'cena.s3',
      'cena.s4',
      'cena.s5',
      'cena.s6',
    ]);
    for (const id of ['cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6']) expect(slideRow(id)).toBeNull();
    const row = blockRow('cena.s1')!;
    expect(row.getAttribute('role')).toBe('option');
    expect(row.dataset['layer']).toBe('blocks.families');
    expect(within(row).getByTestId('block-title').textContent).toBe('Ana: Oi, Beto!');
    // o rótulo CURTO cabe na moldura; o texto inteiro fica na dica e no nome acessível
    expect(row.querySelector('[data-block-expand]')!.textContent).toBe('▸ 6 slides · 5 falas');
    expect(row.querySelector<HTMLElement>('[data-block-expand]')!.title).toBe(
      'Abrir o bloco: 5 falas e 1 slide sem fala',
    );
    // o leitor de tela lê o item pelo conteúdo: só o texto escondido (o resto é aria-hidden)
    const visible = [...row.querySelectorAll('[data-block-row] > :not([aria-hidden="true"])')].map(
      (e) => e.textContent,
    );
    expect(visible).toEqual(['Bloco de 5 falas e 1 slide sem fala, recolhido: slides 1 a 6. Ana: Oi, Beto!']);
    expect(row.querySelector('[aria-hidden="true"]')!.textContent).toBe('1–6');
    expect(toggle('cena.s1').textContent).toBe('▸');
    // o ativo dentro do bloco = a linha do bloco selecionada (a faixa segue o ativo)
    select(store, 'cena.s12');
    expect(row.getAttribute('aria-selected')).toBe('false');
    select(store, 'cena.s4');
    expect(row.getAttribute('aria-selected')).toBe('true');
    // clique = seleciona o bloco, como o cabeçalho de seção; o ativo = o ÚLTIMO (Novo Slide/Nova Fala nascem depois)
    act(() => void fireEvent.click(row.querySelector('[data-block-row]')!));
    expect(store.getState().selection).toMatchObject({
      slide: 'cena.s6',
      slides: ['cena.s1', 'cena.s2', 'cena.s3', 'cena.s4', 'cena.s5', 'cena.s6'],
    });
    expect(blockRow('cena.s1')!.getAttribute('aria-selected')).toBe('true');
    // Ctrl+clique põe/tira o bloco inteiro da seleção
    select(store, 'cena.s12');
    const inner = () => blockRow('cena.s1')!.querySelector('[data-block-row]')!;
    act(() => void fireEvent.pointerDown(inner(), { button: 0, pointerId: 1, ctrlKey: true }));
    act(() => void fireEvent.click(inner(), { ctrlKey: true }));
    expect(store.getState().selection.slides).toEqual([
      'cena.s12',
      'cena.s1',
      'cena.s2',
      'cena.s3',
      'cena.s4',
      'cena.s5',
      'cena.s6',
    ]);
    act(() => void fireEvent.pointerDown(inner(), { button: 0, pointerId: 1, ctrlKey: true }));
    act(() => void fireEvent.click(inner(), { ctrlKey: true }));
    expect(store.getState().selection).toMatchObject({ slide: 'cena.s12', slides: ['cena.s12'] });
    // o ▸ do bloco abre
    act(() => void fireEvent.click(blockRow('cena.s1')!.querySelector('[data-block-expand]')!));
    expect(blockRow('cena.s1')).toBeNull();
    for (const id of ['cena.s2', 'cena.s6']) expect(slideRow(id)).not.toBeNull();
    // clique duplo também abre
    act(() => void fireEvent.click(toggle('cena.s7')));
    expect(blockRow('cena.s7')).not.toBeNull();
    act(() => void fireEvent.doubleClick(blockRow('cena.s7')!.querySelector('[data-block-row]')!));
    expect(blockRow('cena.s7')).toBeNull();
    // nada disso entra na história (é visão)
    expect(store.getState().history.past).toHaveLength(0);
  });

  it('ARRASTAR o bloco recolhido move o bloco inteiro: 1 entrada, o palco de cada slide igual', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }, { lines: 3, kind: 'nvl' }] });
    const store = storeWith(doc);
    mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    act(() => void setBlocksCollapsed(store, [blocksOf(doc).blocks[0]!], true));
    const box = blockRow('c.s1')!;
    const target = slideRow('c.s7')!;
    const y0 = topOf(box) + 20;
    const y1 = topOf(target) + Number.parseFloat(target.style.height) - 4; // metade de baixo do último slide
    const thumbs = strip();
    act(
      () =>
        void fireEvent.pointerDown(box.querySelector('[data-block-row]')!, {
          button: 0,
          pointerId: 1,
          clientX: 80,
          clientY: y0,
        }),
    );
    // começar a arrastar seleciona o bloco inteiro
    act(() => void fireEvent.pointerMove(thumbs, { pointerId: 1, clientX: 80, clientY: y0 + 40 }));
    expect(store.getState().selection.slides).toEqual(['c.s1', 'c.s2', 'c.s3', 'c.s4']);
    // o ativo = o ÚLTIMO do bloco (Enter/Nova Fala depois de soltar nascem depois dele)
    expect(store.getState().selection.slide).toBe('c.s4');
    act(() => void fireEvent.pointerMove(thumbs, { pointerId: 1, clientX: 80, clientY: y1 }));
    act(() => void fireEvent.pointerUp(thumbs, { pointerId: 1, clientX: 80, clientY: y1 }));
    const after = store.getState().doc!;
    expect(store.getState().history.past).toHaveLength(1);
    expect(orderedSlideIds(after.project)).toEqual(['c.s5', 'c.s6', 'c.s7', 'c.s1', 'c.s2', 'c.s3', 'c.s4']);
    for (const id of orderedSlideIds(doc.project)) {
      expect(JSON.stringify(viewSlide(after, id)), id).toBe(JSON.stringify(viewSlide(doc, id)));
    }
    // o bloco continua recolhido, agora embaixo
    expect(topOf(blockRow('c.s1')!)).toBeGreaterThan(topOf(slideRow('c.s7')!));
  });

  it('teclado: ← recolhe e → abre o bloco do slide ativo (foco na faixa, modo Normal); fora de bloco, nada', () => {
    const store = storeWith(vnDoc());
    const { env, registries } = mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const press = (key: string) =>
      act(() => void handleShortcut(new KeyboardEvent('keydown', { key }), registries.commands, env));
    act(() => store.getState().setView({ focus: 'slides', mode: 'normal' }));
    select(store, 'cena.s3');
    press('ArrowLeft');
    expect(blockRow('cena.s1')).not.toBeNull();
    expect(store.getState().messages.at(-1)?.text).toMatch(/Bloco de falas recolhido: 5 falas e 1 slide sem fala/);
    press('ArrowLeft'); // já recolhido: nada
    expect(collapsedBlocks(store.getState().view, store.getState().doc!.project.id).size).toBe(6);
    press('ArrowRight');
    expect(blockRow('cena.s1')).toBeNull();
    // com o foco no palco ou na Classificação, as setas não são da faixa
    act(() => store.getState().setView({ focus: 'canvas' }));
    press('ArrowLeft');
    expect(blockRow('cena.s1')).toBeNull();
    act(() => store.getState().setView({ focus: 'slides', mode: 'sorter' }));
    press('ArrowLeft');
    expect(collapsedBlocks(store.getState().view, store.getState().doc!.project.id).size).toBe(0);
    act(() => store.getState().setView({ mode: 'normal' }));
    select(store, 'cena.s12');
    press('ArrowLeft');
    expect(collapsedBlocks(store.getState().view, store.getState().doc!.project.id).size).toBe(0);
  });

  it('↓/↑ passam pelo bloco recolhido como UM item; Delete num bloco recolhido diz quantos slides saíram', () => {
    const doc = syntheticLines({ scenes: [{ lines: 3 }, { lines: 4 }, { lines: 3 }] });
    const store = storeWith(doc);
    const { env, registries } = mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const press = (key: string) =>
      act(() => void handleShortcut(new KeyboardEvent('keydown', { key }), registries.commands, env));
    act(() => store.getState().setView({ focus: 'slides', mode: 'normal' }));
    const [, b] = blocksOf(doc).blocks;
    act(() => void setBlocksCollapsed(store, [b!], true));
    select(store, 'c.s3');
    press('ArrowDown');
    // entrou no bloco recolhido: o bloco inteiro selecionado, o ativo = o último; a linha do bloco é a ativa
    expect(store.getState().selection).toMatchObject({ slide: 'c.s7', slides: ['c.s4', 'c.s5', 'c.s6', 'c.s7'] });
    expect(blockRow('c.s4')!.getAttribute('aria-selected')).toBe('true');
    press('ArrowDown');
    expect(store.getState().selection).toMatchObject({ slide: 'c.s8', slides: ['c.s8'] });
    press('ArrowUp');
    expect(store.getState().selection.slide).toBe('c.s7');
    press('ArrowUp');
    expect(store.getState().selection).toMatchObject({ slide: 'c.s3', slides: ['c.s3'] });
    // longe do bloco: as setas de sempre (nav.up/down)
    press('ArrowUp');
    expect(store.getState().selection.slide).toBe('c.s2');
    // Delete com o bloco recolhido selecionado: 1 entrada e a frase com quantos slides saíram
    select(store, 'c.s3');
    press('ArrowDown');
    press('Delete');
    expect(orderedSlideIds(store.getState().doc!.project)).not.toContain('c.s5');
    expect(store.getState().history.past).toHaveLength(1);
    expect(
      store
        .getState()
        .messages.map((m) => m.text)
        .join(' | '),
    ).toMatch(/Excluído o bloco recolhido ".+: Cena 2, fala 1": 4 slides \(Ctrl\+Z desfaz\)/);
    // Ctrl+Z: o bloco volta, recolhido
    act(() => void store.getState().undo());
    expect(blockRow('c.s4')).not.toBeNull();
  });

  it('comandos e menu: Selecionar/Recolher Todos/Expandir Todos; os itens somem quando não valem', () => {
    expect(menuItems('thumbnails').map((i) => i.command)).toEqual(
      expect.arrayContaining([
        'blocks.expand',
        'blocks.collapse',
        'blocks.select',
        'blocks.collapseAll',
        'blocks.expandAll',
      ]),
    );
    expect(
      menuItems('thumbnails')
        .filter((i) => i.command.startsWith('blocks.'))
        .every((i) => i.hideWhenDisabled),
    ).toBe(true);
    const store = storeWith(vnDoc());
    const { env, registries } = mount(store, <ThumbnailPane layers={STRIP_LAYERS} />);
    const cmd = (id: string) => registries.commands.get(id)!;
    const on = (id: string) => registries.commands.isEnabled(cmd(id), env);
    select(store, 'cena.s8');
    expect([
      on('blocks.select'),
      on('blocks.collapse'),
      on('blocks.expand'),
      on('blocks.collapseAll'),
      on('blocks.expandAll'),
    ]).toEqual([true, true, false, true, false]);
    act(() => void cmd('blocks.select').run(env));
    // bloco aberto: o ativo fica onde estava
    expect(store.getState().selection).toMatchObject({ slide: 'cena.s8', slides: ['cena.s7', 'cena.s8'] });
    act(() => void cmd('blocks.collapseAll').run(env));
    expect(strip().querySelectorAll('[data-strip-row^="block:"]')).toHaveLength(3);
    expect([on('blocks.collapseAll'), on('blocks.expandAll'), on('blocks.expand')]).toEqual([false, true, true]);
    act(() => void cmd('blocks.expandAll').run(env));
    expect(strip().querySelectorAll('[data-strip-row^="block:"]')).toHaveLength(0);
    // fora de bloco e em projeto sem vínculo: desabilitados (o menu os esconde)
    select(store, 'cena.s12');
    expect([on('blocks.select'), on('blocks.collapse'), on('blocks.expand')]).toEqual([false, false, false]);
    const plain = fixtureStore().store;
    const env2 = { store: plain, source: null, assets: null };
    for (const id of ['blocks.select', 'blocks.collapse', 'blocks.expand', 'blocks.collapseAll', 'blocks.expandAll']) {
      expect(registries.commands.isEnabled(cmd(id), env2), id).toBe(false);
    }
  });

  it('lembrado por projeto: outra faixa (sessão nova) do mesmo projeto abre com o bloco recolhido', () => {
    const doc = vnDoc();
    const a = storeWith(doc);
    mount(a, <ThumbnailPane layers={STRIP_LAYERS} />);
    act(() => void fireEvent.click(toggle('cena.s10')));
    cleanup();
    const b = storeWith(doc);
    mount(b, <ThumbnailPane layers={STRIP_LAYERS} />);
    expect(blockRow('cena.s10')).not.toBeNull();
    expect(blockRow('cena.s1')).toBeNull();
  });
});

describe('Classificação de Slides', () => {
  it('mostra os MESMOS selos (os blocos na grade são pedido ao arquiteto do editor)', () => {
    const store = storeWith(vnDoc());
    act(() => store.getState().setView({ mode: 'sorter' }));
    mount(
      store,
      <div data-testid="editor-shell">
        <ThumbnailPane layers={[]} />
        <SlideSorterOverlay layers={STRIP_LAYERS} />
      </div>,
    );
    const grid = screen.getByTestId('slide-sorter');
    const cell = (id: string) =>
      grid.querySelector(`[data-slide="${id}"] [data-testid="strip-badges"]`)?.textContent ?? null;
    expect(cell('cena.s1')).toBe('base de 5');
    expect(cell('cena.s3')).toBe('vinculada a 1');
    expect(cell('cena.s12')).toBeNull();
  });
});
