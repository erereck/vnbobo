/**
 * Pontos de extensão da F5 (esqueleto do arquiteto do editor, W9 — docs/PLANO_F5.md §2): cada ponto é
 * um arquivo da TAREFA recolhido por `import.meta.glob`, com contrato tipado, e este teste é o EXEMPLO de
 * cada um (as definições abaixo são o que as tarefas escrevem nos arquivos delas):
 *
 * - Painel de Animação: linha fixa da máquina de escrever (`panes/animation/typewriter-row.tsx`, V02);
 * - Formatar: Pose ▾ (`panes/format/pose.tsx`, V04) e seções de `src/**\/*.format.tsx`;
 * - Painel de Seleção: papéis (`panes/selection/roles*.tsx`, V05);
 * - faixa de miniaturas: camadas (`src/**\/*.strip.tsx`, V06/V09) — calhas, desenho, selos e blocos;
 * - barra de status: `src/**\/*.status.tsx` (seletor de alcance da V02) + o controle `link.scope` na faixa.
 *
 * Fixture SINTÉTICA `minimal`; nada aqui grava campo da F5.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { Slide } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useMemo, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { collectContributions } from '../src/app/collect.ts';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { statusItemDefs, type StatusItemDef } from '../src/app/extensions.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { viewSlide } from '../src/doc/slide-view.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { AnimationPane, ANIMATION_PANE_EXTENSIONS } from '../src/panes/animation/AnimationPane.tsx';
import {
  collectAnimationExtensions,
  fixedSections,
  listedTimelineSlide,
  type AnimationPaneExtension,
  type AnimationRowsContext,
} from '../src/panes/animation/ext.ts';
import { collectFormatSections, type FormatSectionDef } from '../src/panes/format/ext.ts';
import { FORMAT_PANE_SECTIONS, FormatPane } from '../src/panes/format/FormatPane.tsx';
import { setFormatExt } from '../src/panes/format/view.ts';
import { collectSelectionRoles, roleBadges, type SelectionRolesDef } from '../src/panes/selection/ext.ts';
import { SELECTION_PANE_ROLES, SelectionPane } from '../src/panes/selection/SelectionPane.tsx';
import { createControlRegistry, PLANNED_CONTROLS } from '../src/ribbon/controls.ts';
import { ribbonItemIds, RIBBON_TABS } from '../src/ribbon/tabs.ts';
import { StatusBar } from '../src/status/StatusBar.tsx';
import { dropTarget } from '../src/thumbnails/drag.ts';
import { collectStripLayers, slidesOfRow, stripGeometry, type StripLayerDef } from '../src/thumbnails/ext.ts';
import { SlideSorterOverlay } from '../src/thumbnails/SlideSorter.tsx';
import { STRIP_LAYER_DEFS } from '../src/thumbnails/strip-layers.tsx';
import { ThumbnailPane } from '../src/thumbnails/ThumbnailPane.tsx';
import { rowOfSlide, rowOffsets, type ThumbRow } from '../src/thumbnails/virtual.ts';
import { fixtureStore } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());

const SRC = join(import.meta.dirname, '..', 'src');
const source = (rel: string): string => readFileSync(join(SRC, rel), 'utf8');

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
  return env;
}

function select(store: EditorStore, slide: string, objects: string[] = []): void {
  act(() => store.getState().select({ slide, slides: [slide], objects }));
}

/** `a` vem antes de `b` no documento. */
const before = (a: Element, b: Element): boolean => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

// ---------------------------------------------------------------------------
// Registro (puro)
// ---------------------------------------------------------------------------

describe('recolher contribuições', () => {
  it('ordem por `order` e `id`; módulo sem a exportação é ignorado; ID repetido e não-lista são erro', () => {
    const got = collectContributions<{ id: string; order: number }>(
      {
        './b.tsx': { X: [{ id: 'b.1', order: 2 }] },
        './a.tsx': {
          X: [
            { id: 'a.2', order: 1 },
            { id: 'a.1', order: 1 },
          ],
        },
        './vazio.tsx': {},
      },
      'X',
      'teste',
    );
    expect(got.map((d) => d.id)).toEqual(['a.1', 'a.2', 'b.1']);
    expect(() =>
      collectContributions(
        { './a.tsx': { X: [{ id: 'z', order: 0 }] }, './b.tsx': { X: [{ id: 'z', order: 1 }] } },
        'X',
        't',
      ),
    ).toThrow(/ID repetido "z" \(\.\/a\.tsx e \.\/b\.tsx\)/);
    expect(() => collectContributions({ './a.tsx': { X: { id: 'z', order: 0 } } }, 'X', 't')).toThrow(
      /não é uma lista/,
    );
    expect(() => collectContributions({ './a.tsx': { X: [{ id: 'z' }] } }, 'X', 't')).toThrow(/sem id\/order/);
  });

  it('os arquivos recolhidos são os da matriz de propriedade (PLANO_F5 §3) e o que já existe é válido', () => {
    expect(source('panes/animation/AnimationPane.tsx')).toContain("import.meta.glob('./typewriter-row.tsx'");
    expect(source('panes/format/FormatPane.tsx')).toContain("import.meta.glob(['./pose.tsx', '../../**/*.format.tsx']");
    expect(source('panes/selection/SelectionPane.tsx')).toContain("import.meta.glob('./roles*.tsx'");
    expect(source('thumbnails/strip-layers.tsx')).toContain("import.meta.glob('../**/*.strip.tsx'");
    expect(source('app/extensions.tsx')).toContain("import.meta.glob('../**/*.status.tsx'");
    // hoje (antes da onda 1) as listas podem estar vazias; o que houver tem id/order (o registro já conferiu)
    for (const list of [
      ANIMATION_PANE_EXTENSIONS,
      FORMAT_PANE_SECTIONS,
      SELECTION_PANE_ROLES,
      STRIP_LAYER_DEFS,
      statusItemDefs(),
    ] as const) {
      expect(Array.isArray(list)).toBe(true);
      for (const d of list) expect(typeof d.id === 'string' && typeof d.order === 'number').toBe(true);
    }
  });

  it('os MESMOS padrões de glob acham os arquivos com os nomes da matriz (e um nome ausente dá nada)', () => {
    // `test/ext-glob/` imita os arquivos das tarefas com os mesmos padrões dos pontos (relativos à pasta)
    const ids = (list: readonly { id: string }[]): string[] => list.map((d) => d.id);
    expect(ids(collectAnimationExtensions(import.meta.glob('./ext-glob/typewriter-row.tsx', { eager: true })))).toEqual(
      ['glob.typewriter'],
    );
    expect(
      ids(
        collectFormatSections(import.meta.glob(['./ext-glob/pose.tsx', './ext-glob/**/*.format.tsx'], { eager: true })),
      ),
    ).toEqual(['glob.pose', 'glob.inheritance']);
    expect(ids(collectSelectionRoles(import.meta.glob('./ext-glob/roles*.tsx', { eager: true })))).toEqual([
      'glob.roles',
      'glob.roles-extra',
    ]);
    expect(ids(collectStripLayers(import.meta.glob('./ext-glob/**/*.strip.tsx', { eager: true })))).toEqual([
      'glob.zones',
    ]);
    expect(
      ids(collectContributions(import.meta.glob('./ext-glob/**/*.status.tsx', { eager: true }), 'STATUS_ITEMS', 't')),
    ).toEqual(['glob.scope']);
    expect(Object.keys(import.meta.glob('./ext-glob/nao-existe.tsx', { eager: true }))).toEqual([]);
  });

  it('faixa: o seletor de alcance `link.scope` está planejado em Jogo › Fala (a V02 entrega o real)', () => {
    expect(ribbonItemIds().controls).toContain('link.scope');
    const fala = RIBBON_TABS.find((t) => t.id === 'game')?.groups.find((g) => g.id === 'speech');
    expect(fala?.items.some((i) => 'control' in i && i.control === 'link.scope')).toBe(true);
    // V02 entregou o real (`src/link/scope.ribbon.tsx`): o planejado continua reservado em PLANNED_CONTROLS
    const planned = PLANNED_CONTROLS.find((c) => c.id === 'link.scope');
    expect(planned?.pending).toBe('F5');
    expect(planned?.component).toBeUndefined();
    // o real (de `src/link/*.ribbon.tsx`) substitui o planejado de mesmo ID — e um 2º real do mesmo ID é erro
    const delivered = createControlRegistry().get('link.scope');
    expect(delivered?.pending).toBeUndefined();
    expect(delivered?.component).toBeDefined();
    const Real = () => null;
    expect(() =>
      createControlRegistry([{ id: 'link.scope', label: 'Aplicar a', kind: 'menu', component: Real }]),
    ).toThrow(/duplicado: link\.scope/);
  });
});

// ---------------------------------------------------------------------------
// Painel de Animação — `typewriter-row.tsx` (V02)
// ---------------------------------------------------------------------------

/** EXEMPLO do arquivo da V02: a linha fixa da máquina de escrever do layout. */
const TYPEWRITER: AnimationPaneExtension = {
  id: 'layout.typewriter',
  order: 0,
  fixed: ({ slideId }: AnimationRowsContext) =>
    slideId === 'demo.s257'
      ? {
          title: 'Do layout: Caixa ADV',
          rows: [
            {
              key: 'typewriter',
              family: 'entr',
              objectName: 'Fala',
              label: 'Máquina de escrever (por letra)',
              start: 0,
              end: 1200,
              tip: 'Do layout Caixa ADV — muda-se no Slide Mestre',
            },
          ],
          command: { id: 'view.ribbonToggle', label: 'Editar no Slide Mestre' },
        }
      : null,
};

describe('Painel de Animação: linha fixa (V02)', () => {
  it('a seção fixa vem antes da timeline, com cadeado, e não é selecionável nem conta como linha', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s257');
    mount(store, <AnimationPane extensions={[]} />);
    const plain = document.querySelectorAll('[data-anim-row]').length;
    expect(plain).toBeGreaterThan(0);
    cleanup();

    mount(store, <AnimationPane extensions={[TYPEWRITER]} />);
    const pane = screen.getByTestId('animation-pane');
    const fixed = pane.querySelector<HTMLElement>('[data-anim-fixed="typewriter"]')!;
    expect(fixed).toBeTruthy();
    expect(fixed.getAttribute('aria-disabled')).toBe('true');
    expect(fixed.title).toContain('Slide Mestre');
    expect(within(pane).getByText('Do layout: Caixa ADV')).toBeTruthy();
    // a timeline continua igual e a fixa fica ANTES dela (placement padrão `start`)
    const rows = pane.querySelectorAll('[data-anim-row]');
    expect(rows.length).toBe(plain);
    expect(before(fixed, rows[0]!)).toBe(true);
    // clicar na fixa não seleciona nada; o botão da seção roda o comando pelo ID
    act(() => void fireEvent.click(fixed));
    expect(pane.querySelectorAll('[aria-selected="true"]').length).toBe(0);
    const collapsedBefore = store.getState().view.ribbonCollapsed;
    act(() => void fireEvent.click(within(pane).getByRole('button', { name: 'Editar no Slide Mestre' })));
    expect(store.getState().view.ribbonCollapsed).toBe(!collapsedBefore);
    // num slide sem layout, nada muda
    cleanup();
    select(store, 'demo.s256');
    mount(store, <AnimationPane extensions={[TYPEWRITER]} />);
    expect(document.querySelector('[data-anim-fixed]')).toBeNull();
  });

  it('`timelineSlide` escolhe o slide da lista (o CRU na V02); `placement: end` vai depois; comando planejado = desabilitado', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s257');
    const raw = (s: Slide): Slide => {
      const copy = { ...s };
      delete copy.timeline;
      return copy;
    };
    const source: AnimationPaneExtension = {
      id: 'link.raw',
      order: 1,
      timelineSlide: (doc, id) => {
        const s = viewSlide(doc, id);
        return s ? raw(s) : null;
      },
    };
    const end: AnimationPaneExtension = {
      id: 'layout.end',
      order: 2,
      fixed: () => ({
        title: 'Do layout: depois do texto',
        placement: 'end',
        rows: [{ key: 'arrow', family: 'entr', objectName: '▶', label: 'Esmaecer', start: 1200, end: 1700 }],
        command: { id: 'view.master', label: 'Slide Mestre' },
      }),
    };
    mount(store, <AnimationPane extensions={[TYPEWRITER, source, end]} />);
    const pane = screen.getByTestId('animation-pane');
    expect(pane.querySelectorAll('[data-anim-row]').length).toBe(0);
    expect(pane.textContent).toContain('não tem animações próprias');
    expect(pane.querySelectorAll('[data-anim-fixed]').length).toBe(2);
    // Reproduzir continua possível (o palco toca o slide visto, com o que o layout faz)
    expect(pane.querySelector<HTMLButtonElement>('[data-action="play"]')!.disabled).toBe(false);
    // `view.master` é real (V05) e, com a camada de VN ligada (V03), vale em todo projeto: o botão da seção roda
    expect(within(pane).getByRole('button', { name: 'Slide Mestre' }).hasAttribute('disabled')).toBe(false);
  });

  it('puro: as seções vazias somem; o 1º `timelineSlide` que responde vence; sem documento, o visto', () => {
    const { store } = fixtureStore();
    const doc = store.getState().doc!;
    const viewed = viewSlide(doc, 'demo.s257')!;
    const ctx = { doc, slideId: 'demo.s257', slide: viewed, viewed };
    const empty: AnimationPaneExtension = { id: 'a', order: 0, fixed: () => ({ title: 'x', rows: [] }) };
    const many: AnimationPaneExtension = {
      id: 'b',
      order: 1,
      fixed: () => [
        { title: 'um', rows: [{ key: 'k', family: 'entr', objectName: 'o', label: 'l', start: 0, end: 1 }] },
        { title: 'dois', rows: [] },
      ],
    };
    expect(fixedSections([empty, many], ctx).map((s) => s.title)).toEqual(['um']);
    const other = viewSlide(doc, 'demo.s256')!;
    const undecided: AnimationPaneExtension = { id: 'c', order: 0, timelineSlide: () => undefined };
    const decides: AnimationPaneExtension = { id: 'd', order: 1, timelineSlide: () => other };
    expect(listedTimelineSlide([undecided, decides], doc, 'demo.s257', viewed)).toBe(other);
    expect(listedTimelineSlide([undecided], doc, 'demo.s257', viewed)).toBe(viewed);
    expect(listedTimelineSlide([decides], null, 'demo.s257', viewed)).toBe(viewed);
  });
});

// ---------------------------------------------------------------------------
// Formatar — `pose.tsx` (V04) e `*.format.tsx`
// ---------------------------------------------------------------------------

/** EXEMPLO do arquivo da V04: Pose ▾ no começo da guia Imagem, só para UMA imagem. */
const POSE: FormatSectionDef = {
  id: 'character.pose',
  order: 0,
  title: 'Pose',
  tabs: ['picture'],
  placement: 'start',
  when: (ctx) => ctx.objects.length === 1 && ctx.objects[0]?.kind === 'image',
  component: ({ ctx }) => <span data-testid="pose">{ctx.objects[0]?.id}</span>,
};
/** EXEMPLO de `src/link/*.format.tsx` (V02): "Herança" no fim de Preenchimento e Linha. */
const INHERITANCE: FormatSectionDef = {
  id: 'link.inheritance',
  order: 0,
  title: 'Herança',
  tabs: ['fill'],
  component: ({ ctx }) => <span data-testid="heranca">{ctx.background ? 'fundo' : ctx.objects.length}</span>,
};

describe('Formatar: Pose ▾ (V04) e seções de outras tarefas', () => {
  it('cada seção na guia, no lugar e com o título pedidos; `when` decide', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s256', ['demo.s256/2']);
    const env = mount(store, <FormatPane sections={[INHERITANCE, POSE]} />);
    const pane = screen.getByTestId('format-pane');
    act(() => setFormatExt(env, { tab: 'picture' }));
    expect(screen.getByTestId('pose').textContent).toBe('demo.s256/2');
    const titles = [...pane.querySelectorAll('section')].map((s) => s.getAttribute('aria-label'));
    expect(titles[0]).toBe('Pose');
    expect(titles).toContain('Transparência da Imagem');
    expect(screen.queryByTestId('heranca')).toBeNull();
    act(() => setFormatExt(env, { tab: 'fill' }));
    const fill = [...pane.querySelectorAll('section')].map((s) => s.getAttribute('aria-label'));
    expect(fill[fill.length - 1]).toBe('Herança');
    expect(fill.indexOf('Linha')).toBeLessThan(fill.indexOf('Herança'));
    expect(screen.getByTestId('heranca').textContent).toBe('1');
    expect(screen.queryByTestId('pose')).toBeNull();
    // uma forma: sem guia Imagem, sem Pose
    select(store, 'demo.s256', ['demo.s256/3']);
    act(() => setFormatExt(env, { tab: 'picture' }));
    expect(screen.queryByTestId('pose')).toBeNull();
    // sem seleção: o Plano de Fundo (guia Preenchimento) — a seção recebe `background`
    select(store, 'demo.s256', []);
    expect(screen.getByTestId('heranca').textContent).toBe('fundo');
  });
});

// ---------------------------------------------------------------------------
// Painel de Seleção — `roles*.tsx` (V05)
// ---------------------------------------------------------------------------

describe('Painel de Seleção: papéis (V05)', () => {
  it('selo na linha, clique roda `activate` sem selecionar, faixa no topo, UMA conta por slide', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s256');
    const activate = vi.fn();
    let calls = 0;
    /** EXEMPLO do arquivo da V05 (as vagas do layout no Slide Mestre). */
    const ROLES: SelectionRolesDef = {
      id: 'layout.roles',
      order: 0,
      roles: ({ slide }) => {
        calls++;
        return slide.id === 'demo.s256'
          ? new Map([
              ['demo.s256/3', { label: 'Fala', tip: 'Vaga da fala: recebe o texto de cada fala', tone: 'brand' }],
            ])
          : null;
      },
      activate,
      header: ({ ctx }) => <div data-testid="roles-header">Vagas de {ctx.slideId}</div>,
    };
    const env = mount(store, <SelectionPane roles={[ROLES]} />);
    const list = screen.getByTestId('selection-pane');
    const row = list.querySelector<HTMLElement>('li[data-object="demo.s256/3"]')!;
    const badge = row.querySelector<HTMLElement>('[data-role-badge="layout.roles"]')!;
    expect(badge.textContent).toBe('Fala');
    expect(badge.title).toContain('Vaga da fala');
    expect(list.querySelector('li[data-object="demo.s256/2"] [data-role-badge]')).toBeNull();
    expect(screen.getByTestId('roles-header').textContent).toBe('Vagas de demo.s256');
    const callsAfterMount = calls;
    // selecionar (sem mudar o documento) não refaz a conta
    act(() => store.getState().select({ objects: ['demo.s256/2'] }));
    expect(calls).toBe(callsAfterMount);
    act(() => void fireEvent.click(badge));
    expect(activate).toHaveBeenCalledWith(env, 'demo.s256', 'demo.s256/3');
    expect(store.getState().selection.objects).toEqual(['demo.s256/2']);
    // outro slide: sem selos
    select(store, 'demo.s257');
    expect(screen.getByTestId('selection-pane').querySelector('[data-role-badge]')).toBeNull();
  });

  it('puro: várias extensões somam selos na ordem; sem `activate` o selo não é clicável', () => {
    const { store } = fixtureStore();
    const doc = store.getState().doc!;
    const slide = viewSlide(doc, 'demo.s256')!;
    const a: SelectionRolesDef = { id: 'a', order: 0, roles: () => new Map([['o', { label: 'Fala', tip: '' }]]) };
    const b: SelectionRolesDef = {
      id: 'b',
      order: 1,
      roles: () => new Map([['o', { label: 'Nome', tip: '' }]]),
      activate: () => undefined,
    };
    const got = roleBadges([a, b], { doc, project: doc.project, slideId: slide.id, slide });
    expect(got?.get('o')?.map((r) => `${r.def}:${r.label}:${r.clickable}`)).toEqual(['a:Fala:false', 'b:Nome:true']);
    expect(roleBadges([], { doc, project: doc.project, slideId: slide.id, slide })).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Faixa de miniaturas — camadas `*.strip.tsx` (V06 / V09)
// ---------------------------------------------------------------------------

/** EXEMPLO de camada (V09): calha, desenho, selo e um bloco recolhido no lugar de 2 falas. */
const BLOCKS: StripLayerDef = {
  id: 'blocks.families',
  order: 0,
  gutter: { side: 'start', width: 12 },
  component: (p) => (
    <div
      data-testid="layer-geometry"
      data-rows={p.rows.length}
      data-gutter={`${p.gutter?.x}:${p.gutter?.width}`}
      data-frame={`${p.frame.x}:${p.frame.width}`}
      data-window={`${p.from}:${p.to}`}
    />
  ),
  useBadges: () => (id) => (id === 'demo.s256' ? { label: 'base de 2', tip: 'Base de 2 falas', tone: 'brand' } : null),
  useRows: (rows) =>
    useMemo(() => {
      const out: ThumbRow[] = [];
      for (const r of rows) {
        if (r.kind === 'slide' && r.slide === 'demo.s257')
          out.push({
            kind: 'custom',
            key: 'block:demo.s257',
            layer: 'blocks.families',
            chapter: r.chapter,
            section: r.section,
            index: r.index,
            slides: ['demo.s257', 'demo.s258'],
            height: 40,
            data: { title: 'Caixa de fala' },
          });
        else if (r.kind !== 'slide' || r.slide !== 'demo.s258') out.push(r);
      }
      return out;
    }, [rows]),
  row: ({ row, startDrag, active }) => (
    <div data-testid="block" data-active={active} onPointerDown={startDrag}>
      {row.slides.length} falas — {(row.data as { title: string }).title}
    </div>
  ),
};

describe('faixa de miniaturas: camadas (V06/V09)', () => {
  it('calha, desenho, selo e bloco recolhido; o bloco seleciona a família ao começar o arrastar', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s256');
    mount(store, <ThumbnailPane layers={[BLOCKS]} />);
    const strip = screen.getByTestId('thumbnails');
    // selo na moldura
    const first = strip.querySelector<HTMLElement>('[data-slide="demo.s256"][role="option"]')!;
    expect(within(first).getByTestId('strip-badges').textContent).toBe('base de 2');
    // a calha empurra a linha e a miniatura encolhe (220 px sem medida − 44 − 12)
    expect(first.style.paddingLeft).toBe('16px');
    const geo = screen.getByTestId('layer-geometry');
    expect(geo.dataset['gutter']).toBe('0:12');
    expect(geo.dataset['frame']).toBe(`48:${220 - 44 - 12}`);
    // bloco no lugar de s257 + s258 (s258 não tem linha)
    expect(screen.getByTestId('block').textContent).toBe('2 falas — Caixa de fala');
    expect(strip.querySelector('[data-slide="demo.s258"]')).toBeNull();
    expect(Number(geo.dataset['rows'])).toBe(4); // seção + s256 + bloco + s259
    // o ativo dentro do bloco = o bloco "ativo"
    select(store, 'demo.s258');
    expect(screen.getByTestId('block').dataset['active']).toBe('true');
    // começar a arrastar o bloco seleciona os slides dele
    select(store, 'demo.s256');
    act(() => void fireEvent.pointerDown(screen.getByTestId('block'), { button: 0 }));
    expect(store.getState().selection.slides).toEqual(['demo.s257', 'demo.s258']);
  });

  it('Classificação de Slides mostra os selos das mesmas camadas', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s256');
    act(() => store.getState().setView({ mode: 'sorter' }));
    mount(
      store,
      <div data-testid="editor-shell">
        <ThumbnailPane layers={[]} />
        <SlideSorterOverlay layers={[BLOCKS]} />
      </div>,
    );
    const grid = screen.getByTestId('slide-sorter');
    const cell = grid.querySelector<HTMLElement>('[data-slide="demo.s256"]')!;
    expect(within(cell).getByTestId('strip-badges').textContent).toBe('base de 2');
    expect(grid.querySelector('[data-slide="demo.s257"] [data-testid="strip-badges"]')).toBeNull();
  });

  it('puro: calhas dos dois lados, linha `custom` no soltar e no seguir o ativo', () => {
    const g = stripGeometry(
      [
        { id: 'a', order: 0, gutter: { side: 'start', width: 10 } },
        { id: 'b', order: 1, gutter: { side: 'end', width: 6 } },
        { id: 'c', order: 2, gutter: { side: 'start', width: 4 } },
        { id: 'd', order: 3 },
      ],
      200,
    );
    expect([g.start, g.end]).toEqual([14, 6]);
    expect(g.gutters.get('a')).toEqual({ x: 0, width: 10 });
    expect(g.gutters.get('c')).toEqual({ x: 10, width: 4 });
    expect(g.gutters.get('b')).toEqual({ x: 194, width: 6 });
    expect(g.gutters.has('d')).toBe(false);
    // calha que não vale agora (`useGutter` → false, W9): fica de fora e as outras encostam
    const off = stripGeometry(
      [
        { id: 'a', order: 0, gutter: { side: 'start', width: 10 } },
        { id: 'c', order: 2, gutter: { side: 'start', width: 4 } },
      ],
      200,
      new Set(['a']),
    );
    expect([off.start, off.end]).toEqual([4, 0]);
    expect(off.gutters.get('c')).toEqual({ x: 0, width: 4 });
    expect(off.gutters.has('a')).toBe(false);

    const { store } = fixtureStore();
    const project = store.getState().doc!.project;
    const rows: ThumbRow[] = [
      {
        kind: 'section',
        key: 's',
        chapter: 'demo',
        section: 'main',
        title: 'main',
        slides: 4,
        collapsed: false,
        height: 26,
      },
      {
        kind: 'slide',
        key: 'demo.s256',
        slide: 'demo.s256',
        chapter: 'demo',
        section: 'main',
        index: 0,
        number: 1,
        named: false,
        height: 100,
      },
      {
        kind: 'custom',
        key: 'b',
        layer: 'x',
        chapter: 'demo',
        section: 'main',
        index: 1,
        slides: ['demo.s257', 'demo.s258'],
        height: 40,
      },
      {
        kind: 'slide',
        key: 'demo.s259',
        slide: 'demo.s259',
        chapter: 'demo',
        section: 'main',
        index: 3,
        number: 4,
        named: false,
        height: 100,
      },
    ];
    const { offsets } = rowOffsets(rows);
    expect(rowOfSlide(rows, 'demo.s258')).toBe(2);
    expect(rowOfSlide(rows, 'demo.s259')).toBe(3);
    const top = offsets[2]!;
    expect(dropTarget(project, rows, offsets, top + 5)).toMatchObject({ index: 1, lineY: top });
    expect(dropTarget(project, rows, offsets, top + 35)).toMatchObject({ index: 3, lineY: top + 40 });
    expect(slidesOfRow(rows[2]!)).toEqual(['demo.s257', 'demo.s258']);
    expect(slidesOfRow(rows[0]!)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Barra de status — `*.status.tsx` (V02: seletor de alcance)
// ---------------------------------------------------------------------------

describe('barra de status: itens das tarefas', () => {
  it('`start` depois dos avisos, `end` antes de "Anotações", na ordem', () => {
    const { store } = fixtureStore();
    select(store, 'demo.s256');
    /** EXEMPLO de `src/link/scope.status.tsx` (V02). */
    const items: StatusItemDef[] = [
      {
        id: 'link.scope',
        order: 0,
        side: 'start',
        component: () => <button type="button">Aplicar a: Só nesta fala</button>,
      },
      { id: 'test.b', order: 2, side: 'end', component: () => <span>fim 2</span> },
      { id: 'test.a', order: 1, side: 'end', component: () => <span>fim 1</span> },
    ];
    mount(store, <StatusBar items={items} />);
    const bar = screen.getByTestId('status-bar');
    const scope = within(bar).getByRole('button', { name: 'Aplicar a: Só nesta fala' });
    const notes = within(bar).getByRole('button', { name: 'Anotações' });
    expect(before(screen.getByTestId('slide-position'), scope)).toBe(true);
    expect(before(scope, notes)).toBe(true);
    const ends = [...bar.querySelectorAll('[data-status-item]')].map((e) => e.getAttribute('data-status-item'));
    expect(ends).toEqual(['link.scope', 'test.a', 'test.b']);
    expect(before(within(bar).getByText('fim 2'), notes)).toBe(true);
  });
});
