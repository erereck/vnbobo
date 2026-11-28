// @vitest-environment happy-dom
/**
 * Pontos de extensão da F6 (esqueleto do arquiteto do editor — PLANO_F6 L01 (c), (h)): cada ponto é um arquivo da
 * TAREFA recolhido por `import.meta.glob`, com contrato tipado, e este teste é o EXEMPLO de cada um (as definições
 * abaixo são o molde do arquivo de cada tarefa) — e "sem arquivo da tarefa = nada muda na tela":
 *
 * - `VIEW_MODES` (`src/**\/*.view.tsx` — o Mapa do Jogo da L09): um modo de exibição além de Normal/Classificação;
 * - `PREVIEW_HOOKS` (`src/**\/*.preview.ts` — L06/L10/L05): módulos e opções extras da prévia, ouvintes de
 *   `GameEvent` e SEÇÕES do painel F2; `usePreviewGame()` (a partida da prévia aberta);
 * - `UiCommand.keywords`/`RibbonControlDef.keywords` na Pesquisar comandos (PLANO_F6 §1.2);
 * - os IDs PLANEJADOS da F6 na faixa (PLANO_F6 §3), Alt+F11 nos dois perfis, Desenvolvedor › Código sem
 *   `pending`, a guia contextual "Componente".
 *
 * Fixture SINTÉTICA `minimal`.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { SceneObject } from '@vnbobo/format';
import type { AudioContextLike, GameEvent, GameModule, GameScheduler } from '@vnbobo/runtime';
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { collectViewModes, type ViewModeDef } from '../src/app/view-modes.ts';
import { ViewModeLayer, VIEW_MODE_DEFS } from '../src/app/view-modes.overlay.tsx';
import { createRegistry, F6_PLANNED_COMMAND_IDS } from '../src/commands-ui/builtin.ts';
import { keysOf, UiCommandRegistry } from '../src/commands-ui/registry.ts';
import { defineCommand } from '../src/doc/command.ts';
import { componentRootOf } from '../src/doc/f6.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { previewGame, usePreviewGame } from '../src/preview/current-game.ts';
import { collectPreviewHooks, type PreviewHookDef, type PreviewRunContext } from '../src/preview/ext.ts';
import { PREVIEW_HOOK_DEFS } from '../src/preview/hooks.ts';
import { createPreviewSession, type PreviewSession } from '../src/preview/session.ts';
import { createControlRegistry, F6_PLANNED_CONTROL_IDS } from '../src/ribbon/controls.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { RIBBON_TABS } from '../src/ribbon/tabs.ts';
import { fixtureDoc, fixtureStore } from './support.ts';

afterEach(() => cleanup());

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

// ---------------------------------------------------------------------------------------------
// VIEW_MODES
// ---------------------------------------------------------------------------------------------

/** O MOLDE do arquivo da L09 (`src/map/map.view.tsx`). */
const MAP_MODE: ViewModeDef = {
  id: 'map',
  order: 10,
  label: 'Mapa do Jogo',
  component: ({ area }) => <div data-testid="mapa">{`mapa ${Math.round(area.width)}`}</div>,
};

describe('VIEW_MODES — modos de exibição das tarefas', () => {
  it('recolher: ordem/ID repetido como os outros pontos; `normal`/`sorter` são da janela (erro)', () => {
    expect(collectViewModes({ './map/map.view.tsx': { VIEW_MODES: [MAP_MODE] } }).map((d) => d.id)).toEqual(['map']);
    expect(() => collectViewModes({ './x.view.tsx': { VIEW_MODES: [{ ...MAP_MODE, id: 'sorter' }] } })).toThrow(
      /modo da janela/,
    );
    expect(() =>
      collectViewModes({ './a.view.tsx': { VIEW_MODES: [MAP_MODE] }, './b.view.tsx': { VIEW_MODES: [MAP_MODE] } }),
    ).toThrow(/repetido/);
    // os recolhidos do app são uma lista (vazia enquanto nenhuma tarefa entregou o seu)
    expect(Array.isArray(VIEW_MODE_DEFS)).toBe(true);
  });

  it('o modo ativo (`view.mode === id`) desenha por cima da área principal; Normal e janela modal = nada', async () => {
    const { store } = fixtureStore();
    mount(
      store,
      <>
        <div data-testid="editor-shell" style={{ width: 800, height: 600 }}>
          <div data-testid="thumbnails" />
        </div>
        <ViewModeLayer modes={[MAP_MODE]} />
      </>,
    );
    expect(screen.queryByTestId('view-mode')).toBeNull();
    act(() => store.getState().setView({ mode: 'map' }));
    const region = await screen.findByRole('region', { name: 'Mapa do Jogo' });
    expect(region.getAttribute('data-view-mode')).toBe('map');
    expect(screen.getByTestId('mapa')).toBeTruthy();
    // uma janela modal tira o modo da tela; fechar devolve
    let close: () => void = () => undefined;
    act(() => void (close = store.getState().openModal('teste')));
    expect(screen.queryByTestId('view-mode')).toBeNull();
    act(() => close());
    expect(await screen.findByTestId('mapa')).toBeTruthy();
    act(() => store.getState().setView({ mode: 'normal' }));
    expect(screen.queryByTestId('view-mode')).toBeNull();
  });

  it('sem arquivo da tarefa: modo desconhecido (ou nenhum) não desenha nada', () => {
    const { store } = fixtureStore();
    mount(store, <ViewModeLayer modes={[]} />);
    act(() => store.getState().setView({ mode: 'map' }));
    expect(screen.queryByTestId('view-mode')).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// PREVIEW_HOOKS + usePreviewGame()
// ---------------------------------------------------------------------------------------------

function manualScheduler(): GameScheduler & { advance(ms: number): void } {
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
  };
}

function fakeAudio(): AudioContextLike {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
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
  return ctx as unknown as AudioContextLike;
}

function openSession(hooks: readonly PreviewHookDef[]): PreviewSession {
  const host = document.createElement('div');
  const layer = document.createElement('div');
  document.body.append(host, layer);
  return createPreviewSession({
    host,
    layer,
    doc: fixtureDoc(),
    read: null,
    assets: { imageUrl: () => 'data:,', mediaUrl: () => 'data:,' },
    start: { kind: 'slide', slide: 'demo.s256' },
    onClose: () => undefined,
    hooks,
    deps: {
      scheduler: manualScheduler(),
      skipTransitions: true,
      audioContext: fakeAudio,
      readyTimeoutMs: 20,
      seed: 'teste',
      attachInput: false,
      modules: [],
    },
  });
}

describe('PREVIEW_HOOKS — o que as tarefas acrescentam à prévia', () => {
  it('o MOLDE (regras da L06): módulo extra, ouvinte de eventos, seção no F2 com linhas; `dispose` no fim', async () => {
    const seen: GameEvent['type'][] = [];
    const extraModule = { id: 'script:heli' } as unknown as GameModule;
    let ctxSeen: PreviewRunContext | null = null;
    let disposed = 0;
    const RULES: PreviewHookDef = {
      id: 'logic.rules',
      order: 10,
      modules: () => [extraModule],
      gameOptions: () => ({ textScale: 1 }),
      start(ctx) {
        ctxSeen = ctx;
        return {
          onEvent: (e) => void seen.push(e.type),
          devSection: {
            title: 'Regras',
            rows: () => [
              { id: 'fired', label: 'disparou', value: 'Após 5 s → Falhou' },
              { id: 'wait', label: 'esperando Placar ≥ 3', value: 'agora 2', tone: 'warning' },
            ],
          },
          dispose: () => void disposed++,
        };
      },
    };
    const BROKEN: PreviewHookDef = {
      id: 'zz.broken',
      order: 20,
      start: () => {
        throw new Error('quebrou de propósito');
      },
    };
    const s = openSession(collectPreviewHooks({ './logic/rules.preview.ts': { PREVIEW_HOOKS: [RULES, BROKEN] } }));
    await s.started;
    expect(ctxSeen!.game).toBe(s.game);
    expect(ctxSeen!.project.id).toBe(fixtureDoc().project.id);
    expect(seen).toContain('slide');
    // a partida aberta para os painéis do editor
    expect(previewGame()).toBe(s.game);
    // o painel F2 mostra a seção da extensão
    s.toggleDev();
    const section = document.querySelector('[data-dev-section="logic.rules"]')!;
    expect(section.getAttribute('aria-label')).toBe('Regras');
    expect(section.textContent).toContain('disparou: Após 5 s → Falhou');
    expect(section.querySelector('[data-dev-row="wait"]')!.textContent).toBe('esperando Placar ≥ 3: agora 2');
    // o gancho que lança vai para o log da prévia (Problemas ao fechar) e a prévia segue
    expect(s.errors().some((e) => e.includes('zz.broken') && e.includes('quebrou de propósito'))).toBe(true);
    s.dispose();
    expect(disposed).toBe(1);
    expect(previewGame()).toBeNull();
  });

  it('sem arquivo da tarefa: o F2 não ganha seção e a prévia é a de sempre', async () => {
    expect(Array.isArray(PREVIEW_HOOK_DEFS)).toBe(true);
    const s = openSession([]);
    await s.started;
    s.toggleDev();
    expect(document.querySelector('[data-dev="ext"]')!.children.length).toBe(0);
    s.dispose();
  });

  it('usePreviewGame(): `null` sem prévia; a partida enquanto aberta; `null` de novo ao fechar', async () => {
    const { result } = renderHook(() => usePreviewGame());
    expect(result.current).toBeNull();
    let s: PreviewSession | null = null;
    await act(async () => {
      s = openSession([]);
      await s.started;
    });
    expect(result.current).toBe(s!.game);
    act(() => s!.dispose());
    expect(result.current).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// Pesquisar comandos: keywords (PLANO_F6 §1.2)
// ---------------------------------------------------------------------------------------------

describe('Pesquisar comandos com as palavras do usuário (L01 h)', () => {
  const reg = createRegistry();
  const index = buildSearchIndex(reg, createControlRegistry());
  const top3 = (q: string): string[] => searchEntries(index, q, 3).map((e) => e.id);

  it('uma palavra da §1.2 acha o comando planejado entre os 3 primeiros', () => {
    // a tabela da PLANO_F6 §1.2 (as tarefas ajustam as do comando delas depois do T0)
    const table: [string, string][] = [
      ['placar', 'game.hud'],
      ['pontos', 'game.hud'],
      ['pontuação', 'game.hud'],
      ['vida', 'game.hud'],
      ['todos os slides', 'game.hud'],
      ['aparecer sempre', 'game.hud'],
      ['mochila', 'insert.component'],
      ['inventário', 'insert.component'],
      ['cronômetro', 'insert.component'],
      ['QTE', 'insert.component'],
      ['senha', 'insert.component'],
      ['lixeira', 'insert.component'],
      ['regra', 'game.slideRules'],
      ['condição', 'game.slideRules'],
      ['pular slide', 'slide.showWhen'],
      ['fluxograma', 'view.map'],
      ['mapa', 'view.map'],
      ['macro', 'dev.scripts'],
      ['VBA', 'dev.scripts'],
      ['script', 'dev.scripts'],
    ];
    const misses = table.filter(([q, id]) => !top3(q).includes(id)).map(([q, id]) => `${q} → ${id}: ${top3(q)}`);
    expect(misses).toEqual([]);
  });

  it('guia Desenvolvedor DESLIGADA: o que só mora nela vem depois de todo o resto (verificador da L01; §1.2)', () => {
    const off = (q: string, limit = 12) => searchEntries(index, q, limit, { developer: false });
    // "código" (de senha): Componentes em 1º, o Editor de Scripts depois
    const codigo = off('código').map((e) => e.id);
    expect(codigo[0]).toBe('insert.component');
    expect(codigo.indexOf('dev.scripts')).toBeGreaterThan(codigo.indexOf('insert.component'));
    // nenhuma entrada da guia escondida ANTES de uma que se vê
    for (const q of ['código', 'script', 'macro', 'VBA', 'console', 'erro', 'log']) {
      const list = off(q);
      const firstDev = list.findIndex((e) => e.location?.developer);
      if (firstDev >= 0)
        expect(
          list.slice(firstDev).every((e) => e.location?.developer),
          q,
        ).toBe(true);
    }
    // continua ACHÁVEL quando nada mais serve (VBA), e ligada é como antes
    expect(off('VBA').map((e) => e.id)).toContain('dev.scripts');
    for (const q of ['macro', 'VBA', 'script', 'código'])
      expect(
        searchEntries(index, q, 3, { developer: true }).map((e) => e.id),
        q,
      ).toContain('dev.scripts');
    // "minigame" não leva a uma guia escondida (o "Minigame deste slide" é da L06)
    expect(off('minigame').filter((e) => e.location?.developer)).toEqual([]);
  });

  it('o registro (`search`) também acha pelas palavras-chave; sem palavra-chave, como antes', () => {
    const r = new UiCommandRegistry().register(
      { id: 'a.x', label: 'HUD do Capítulo', keywords: ['placar'], run: () => undefined },
      { id: 'a.y', label: 'Outra coisa', run: () => undefined },
    );
    expect(r.search('placar').map((c) => c.id)).toEqual(['a.x']);
    expect(r.search('outra').map((c) => c.id)).toEqual(['a.y']);
  });
});

// ---------------------------------------------------------------------------------------------
// Faixa: IDs planejados da F6, Alt+F11, Código, guia contextual Componente
// ---------------------------------------------------------------------------------------------

describe('faixa: os IDs planejados da F6 (PLANO_F6 §3)', () => {
  const reg = createRegistry();
  const controls = createControlRegistry();
  const where = (id: string): string | null => {
    for (const t of RIBBON_TABS)
      for (const g of t.groups)
        if (g.items.some((i) => ('command' in i ? i.command : i.control) === id)) return `${t.id}/${g.id}`;
    return null;
  };

  it('cada ID existe (planejado "F6" ou já real) e mora no lugar do F6_DESENHO §D5.1', () => {
    for (const id of F6_PLANNED_COMMAND_IDS) expect(reg.get(id), id).toBeTruthy();
    for (const id of F6_PLANNED_CONTROL_IDS) expect(controls.get(id), id).toBeTruthy();
    expect(where('game.data')).toBe('game/logic');
    expect(where('game.slideRules')).toBe('game/interaction');
    expect(where('game.hud')).toBe('game/project');
    expect(where('game.chapterRules')).toBe('game/project');
    expect(where('insert.component')).toBe('insert/game');
    expect(where('slide.showWhen')).toBe('slideshow/setup');
    expect(where('slide.hideHud')).toBe('design/customize');
    expect(where('view.map')).toBe('view/modes');
    expect(where('dev.scripts')).toBe('developer/code');
    expect(where('component.edit')).toBe('component/component');
    expect(where('component.convert')).toBe('component/component');
    // Desenvolvedor › Código saiu do `pending`
    const code = RIBBON_TABS.find((t) => t.id === 'developer')!.groups.find((g) => g.id === 'code')!;
    expect(code.pending).toBeUndefined();
    expect(code.items.length).toBeGreaterThan(0);
  });

  it('Alt+F11 = Editor de Scripts nos DOIS perfis de teclado (o atalho do Visual Basic do PowerPoint)', () => {
    const cmd = reg.get('dev.scripts')!;
    expect(keysOf(cmd, 'pt')).toContain('Alt+F11');
    expect(keysOf(cmd, 'en')).toContain('Alt+F11');
    for (const profile of ['pt', 'en'] as const) {
      const r = createRegistry();
      r.setProfile(profile);
      expect(r.forKey('Alt+F11').map((c) => c.id)).toEqual(['dev.scripts']);
    }
  });

  it('guia contextual "Componente": aparece com a RAIZ ou uma PARTE de um componente selecionada', () => {
    const { store } = fixtureStore();
    const env: EditorEnv = { store, source: null, assets: null };
    const tab = RIBBON_TABS.find((t) => t.id === 'component')!;
    expect(tab.label).toBe('Componente');
    // sem componente: não aparece
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: ['demo.s256/3'] });
    expect(tab.contextual!.when(env)).toBe(false);
    // um grupo marcado como componente, com 2 partes
    const mark = defineCommand<Record<string, never>>({
      id: 'test.componentMark',
      label: 'Componente (teste)',
      apply(draft) {
        const s = draft.slides['demo.s256']!;
        const kids = s.objects
          .slice(0, 2)
          .map((o, i) => ({ ...o, component: { type: 'x', version: 1, part: `p${i}` } }));
        const group = {
          id: 'demo.s256/g1',
          kind: 'group',
          name: 'Contador',
          x: 0,
          y: 0,
          w: 100,
          h: 100,
          children: kids,
          component: { type: 'meter', version: 1 },
        } as unknown as SceneObject;
        draft.slides['demo.s256'] = { ...s, objects: [group, ...s.objects.slice(2)] } as typeof s;
      },
    });
    expect(store.getState().dispatch(mark, {})).toBe(true);
    const objects = store.getState().doc!.slides['demo.s256']!.objects;
    const part = (objects[0] as { children: SceneObject[] }).children[0]!.id;
    expect(componentRootOf(objects, part)?.id).toBe('demo.s256/g1');
    expect(componentRootOf(objects, 'demo.s256/g1')?.id).toBe('demo.s256/g1');
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: [part] });
    expect(tab.contextual!.when(env)).toBe(true);
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: ['demo.s256/g1'] });
    expect(tab.contextual!.when(env)).toBe(true);
  });
});
