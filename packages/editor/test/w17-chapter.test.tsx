// @vitest-environment happy-dom
/**
 * W17 (erick-04) — criar e renomear CAPÍTULO pela interface (fixture SINTÉTICA `minimal`): "capítulo" na Pesquisar
 * comandos acha Novo Capítulo… e Renomear Capítulo…; os dois estão no menu Seção ▾ (faixa e cabeçalho de seção);
 * Novo Capítulo… cria o capítulo depois do atual (uma entrada, desfazível); Renomear Capítulo… muda o título e, se
 * marcado, o início no slide selecionado.
 */
import { FluentProvider } from '@fluentui/react-components';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { buildSearchIndex, searchEntries } from '../src/ribbon/search.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { OVERLAYS } from '../src/thumbnails/dialogs.overlay.tsx';
import { currentSection, setCurrentSection } from '../src/thumbnails/sections.ts';
import { docProblems } from './doc-fixture.ts';
import { fixtureStore } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => cleanup());
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

const Dialogs = OVERLAYS.find((o) => o.id === 'thumbnails.dialogs')!.component;

function mount(): { env: EditorEnv; reg: ReturnType<typeof createRegistry> } {
  const { store } = fixtureStore();
  const env: EditorEnv = { store, source: null, assets: null };
  const reg = createRegistry();
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={{ commands: reg, controls: createControlRegistry() }}>
          <Dialogs />
        </UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { env, reg };
}

describe('W17 erick-04 — capítulo pela interface', () => {
  it('a pesquisa acha "capítulo" e o menu Seção tem os dois comandos', () => {
    const index = buildSearchIndex(createRegistry(), createControlRegistry());
    const ids = searchEntries(index, 'capitulo').map((e) => e.id);
    expect(ids.slice(0, 3)).toEqual(expect.arrayContaining(['chapter.new']));
    expect(ids).toContain('chapter.rename');
    expect(searchEntries(index, 'novo capítulo')[0]?.id).toBe('chapter.new');
    const section = menuItems('section').map((i) => i.command);
    expect(section).toEqual(expect.arrayContaining(['chapter.new', 'chapter.rename']));
  });

  it('Novo Capítulo… cria depois do atual, seleciona o slide novo; Ctrl+Z desfaz', () => {
    const { env, reg } = mount();
    const st = () => env.store.getState();
    const before = st().doc!;
    act(() => st().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: [] }));
    act(() => void reg.run('chapter.new', env));
    const field = screen.getByTestId('chapter-title') as HTMLInputElement;
    act(() => void fireEvent.change(field, { target: { value: 'Ato III' } }));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Criar' })));
    const chapters = st().doc!.project.chapters;
    expect(chapters.map((c) => c.title)).toEqual([...before.project.chapters.map((c) => c.title), 'Ato III']);
    const created = chapters.at(-1)!;
    expect(st().selection.slide).toBe(created.start);
    expect(docProblems(st().doc!)).toEqual([]);
    act(() => st().undo());
    expect(st().doc!.project.chapters.length).toBe(before.project.chapters.length);
  });

  it('Renomear Capítulo… muda o título e o início no slide selecionado', () => {
    const { env, reg } = mount();
    const st = () => env.store.getState();
    const ch = st().doc!.project.chapters[0]!;
    const other = ch.sections.flatMap((s) => s.slides).find((id) => id !== ch.start)!;
    act(() => st().select({ slide: other, slides: [other], objects: [] }));
    act(() => void reg.run('chapter.rename', env));
    act(() => void fireEvent.change(screen.getByTestId('chapter-title'), { target: { value: 'Prólogo' } }));
    act(() => void fireEvent.click(screen.getByTestId('chapter-start-here')));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'OK' })));
    const after = st().doc!.project.chapters[0]!;
    expect(after.title).toBe('Prólogo');
    expect(after.start).toBe(other);
  });
  it('cabeçalho clicado antes → Novo Capítulo… → Renomear Capítulo… abre e renomeia o capítulo NOVO', () => {
    const { env, reg } = mount();
    const st = () => env.store.getState();
    const first = st().doc!.project.chapters[0]!;
    const head = { chapter: first.id, section: first.sections[0]!.id };
    // botão direito (ou clique) no cabeçalho da 1ª seção: fixa a "seção atual"
    act(() => setCurrentSection(env, head));
    expect(currentSection(env)).toEqual(head);
    act(() => void reg.run('chapter.new', env));
    act(() => void fireEvent.change(screen.getByTestId('chapter-title'), { target: { value: 'Ato IV' } }));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Criar' })));
    const created = st().doc!.project.chapters.find((c) => c.title === 'Ato IV')!;
    expect(st().selection.slide).toBe(created.start);
    expect(currentSection(env)?.chapter).toBe(created.id);
    act(() => void reg.run('chapter.rename', env));
    const field = screen.getByTestId('chapter-title') as HTMLInputElement;
    expect(field.value).toBe('Ato IV');
    act(() => void fireEvent.change(field, { target: { value: 'Ato IV — renomeado' } }));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'OK' })));
    const titles = st().doc!.project.chapters.map((c) => [c.id, c.title]);
    expect(titles).toContainEqual([created.id, 'Ato IV — renomeado']);
    expect(titles).toContainEqual([first.id, first.title]);
  });

  it('Novo Capítulo… cancelado não solta o cabeçalho clicado', () => {
    const { env, reg } = mount();
    const first = env.store.getState().doc!.project.chapters[0]!;
    const head = { chapter: first.id, section: first.sections[0]!.id };
    act(() => setCurrentSection(env, head));
    act(() => void reg.run('chapter.new', env));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Cancelar' })));
    expect(currentSection(env)).toEqual(head);
  });
});
