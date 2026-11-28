// @vitest-environment happy-dom
/**
 * W19 — conserto do grupo editor, a parte com DOM (happy-dom): o "Já visitou os slides…" que voltava sozinho para "o
 * slide…" (REG3-01), o rádio das Configurações de Ação travado pela macro importada (PPTX-07), a caixa "Ao clicar com o
 * mouse" (PPTX-08), o cursor na fala depois de "Escrever fala neste slide" (autor-04) e "Do computador…" na imagem do
 * item do Inventário (autor-05). O navegador de verdade (build de produção, Edge 1366×768) está em `e2e/W19-editor.ts`.
 * Projetos SINTÉTICOS (as fixtures do formato).
 */
import { FluentProvider } from '@fluentui/react-components';
import type { Action, Slide } from '@vnbobo/format';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { produce } from 'immer';
import { useState } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setActionsExt } from '../src/actions/view.ts';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { ProjectImagePicker } from '../src/characters/ProjectImagePicker.tsx';
import type { EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { ConditionField } from '../src/logic/ConditionField.tsx';
import { ActionsPane } from '../src/panes/actions/ActionsPane.tsx';
import { SpeechPane } from '../src/speech/SpeechPane.tsx';
import { vnDoc } from './doc-link-support.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { fakeClock, seqUlid } from './support.ts';

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

const animate = Element.prototype.animate;
beforeAll(() => {
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});
afterAll(() => {
  Element.prototype.animate = animate;
});

function storeWith(doc: EditorDoc): { store: EditorStore; env: EditorEnv } {
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'teste');
  return { store, env: { store, source: null, assets: null } };
}

function mount(env: EditorEnv, node: React.ReactNode) {
  return render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>{node}</EditorEnvProvider>
    </FluentProvider>,
  );
}

async function pickOption(label: string, option: string | RegExp): Promise<void> {
  act(() => void fireEvent.click(screen.getByLabelText(label)));
  const o = await screen.findByRole('option', { name: option });
  act(() => void fireEvent.click(o));
}

// ---------------------------------------------------------------------------------------------
// REG3-01 — "Já visitou os slides…"
// ---------------------------------------------------------------------------------------------

describe('W19 REG3-01 — "Já visitou os slides…" fica escolhido (com "Adicionar slide…")', () => {
  function Controlled(props: { doc: EditorDoc; seen: (string | undefined)[]; initial?: string }) {
    const [value, setValue] = useState<string | undefined>(props.initial);
    return (
      <ConditionField
        doc={props.doc}
        slide="a.s7"
        label="Se"
        fieldKey="t.cond"
        value={value}
        optional
        onChange={(t) => {
          props.seen.push(t);
          setValue(t);
        }}
      />
    );
  }

  it('escolhido sem condição: o modo "os slides…" com o slide de referência e o botão de adicionar', async () => {
    const { env } = storeWith(syntheticDoc());
    const seen: (string | undefined)[] = [];
    mount(env, <Controlled doc={syntheticDoc()} seen={seen} />);
    await pickOption('Se: tipo', 'Já visitou os slides…');
    expect(seen.at(-1)).toBe('visited("a.s7")');
    // antes: o seletor voltava para "Já visitou o slide…" e não havia "Adicionar slide…"
    expect(screen.getByLabelText('Se: tipo').textContent).toMatch(/Já visitou os slides…/);
    expect(screen.getByLabelText('Se: slides: adicionar').textContent).toMatch(/Adicionar slide…/);
    expect(screen.queryByLabelText('Se: slide')).toBeNull();
  });

  it('a partir de "Já visitou o slide…" (um slide): o mesmo slide, no modo "os slides…"', async () => {
    const { env } = storeWith(syntheticDoc());
    const seen: (string | undefined)[] = [];
    mount(env, <Controlled doc={syntheticDoc()} seen={seen} initial={'visited("a.s4")'} />);
    expect(screen.getByLabelText('Se: tipo').textContent).toMatch(/Já visitou o slide…/);
    await pickOption('Se: tipo', 'Já visitou os slides…');
    // nada a gravar: o texto de um slide é o mesmo nos dois modos — o modo escolhido fica
    expect(seen).toEqual([]);
    expect(screen.getByLabelText('Se: tipo').textContent).toMatch(/Já visitou os slides…/);
    expect(screen.getByLabelText('Se: slides: adicionar')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------
// PPTX-07 / PPTX-08 — Configurações de Ação
// ---------------------------------------------------------------------------------------------

describe('W19 PPTX-07 — o rádio num botão com a macro importada troca a ação (e diz o que saiu)', () => {
  const MACRO = { do: 'unsupported', macro: 'MacroDoBotao', reason: 'sem regra no perfil' } as Action;

  it('"Hiperlink para:" com a lista "Ignorada pelo jogo: MacroDoBotao": vira Próximo slide', async () => {
    const doc = produce(syntheticDoc(), (d) => {
      const s = d.slides['a.s2'] as Slide;
      (s.objects[0] as { on?: unknown }).on = { click: [MACRO] };
    });
    const { store, env } = storeWith(doc);
    act(() => store.getState().select({ slide: 'a.s2', slides: ['a.s2'], objects: ['a.s2/2'] }));
    act(() => setActionsExt(store, { mode: 'object' }));
    mount(env, <ActionsPane />);
    const radio = screen.getByRole('radio', { name: 'Hiperlink para:' });
    expect((screen.getByRole('radio', { name: 'Mais ações (lista)' }) as HTMLInputElement).checked).toBe(true);
    act(() => void fireEvent.click(radio));
    const o = readObject(store.getState().doc!, 'a.s2', 'a.s2/2') as unknown as { on?: { click?: Action[] } };
    expect(o.on?.click).toEqual([{ do: 'next' }]);
    expect(store.getState().messages.at(-1)?.text).toMatch(/Saiu da lista: "Ignorada pelo jogo: MacroDoBotao/);
    // um desfazer volta a macro
    act(() => store.getState().undo());
    const back = readObject(store.getState().doc!, 'a.s2', 'a.s2/2') as unknown as { on?: { click?: Action[] } };
    expect(back.on?.click).toEqual([MACRO]);
  });
});

describe('W19 PPTX-08 — "Ao clicar com o mouse" na aba Slide (fora do quiosque)', () => {
  it('mostra o avanço por clique que o slide tem e deixa tirar; no quiosque não aparece', async () => {
    const doc = produce(syntheticDoc(), (d) => {
      d.project.player.kiosk = false;
      (d.slides['a.s10'] as Slide).advance = { onClick: true };
    });
    const { store, env } = storeWith(doc);
    act(() => store.getState().select({ slide: 'a.s10', slides: ['a.s10'], objects: [] }));
    act(() => setActionsExt(store, { mode: 'slide' }));
    const view = mount(env, <ActionsPane />);
    const box = screen.getByRole('checkbox', { name: /Ao clicar com o mouse/ }) as HTMLInputElement;
    expect(box.checked).toBe(true);
    act(() => void fireEvent.click(box));
    expect((store.getState().doc!.slides['a.s10'] as Slide).advance.onClick).toBe(false);
    view.unmount();
    // o padrão (quiosque): o clique solto não avança — a caixa não aparece
    const k = storeWith(syntheticDoc());
    act(() => k.store.getState().select({ slide: 'a.s10', slides: ['a.s10'], objects: [] }));
    act(() => setActionsExt(k.store, { mode: 'slide' }));
    mount(k.env, <ActionsPane />);
    expect(screen.queryByRole('checkbox', { name: /Ao clicar com o mouse/ })).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// autor-04 — "Escrever fala neste slide"
// ---------------------------------------------------------------------------------------------

describe('W19 autor-04 — "Escrever fala neste slide" põe o cursor no campo da fala', () => {
  it('o foco vai para o campo (antes ficava no BODY e o que se digitava sumia)', async () => {
    const { store, env } = storeWith(vnDoc());
    act(() => store.getState().select({ slide: 'cena.s4', slides: ['cena.s4'], objects: [] }));
    mount(env, <SpeechPane />);
    act(() => void fireEvent.click(screen.getByTestId('speech-add-line')));
    const field = await screen.findByTestId('speech-text');
    await waitFor(() => expect(field.contains(document.activeElement) || field === document.activeElement).toBe(true));
  });
});

// ---------------------------------------------------------------------------------------------
// autor-05 — "Imagem do item…" num projeto sem imagens
// ---------------------------------------------------------------------------------------------

/** PNG 1×1 (sintético). */
const PNG_1X1 = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='),
  (c) => c.charCodeAt(0),
);

describe('W19 autor-05 — "Do computador…" no seletor de imagem do item', () => {
  it('o arquivo entra no projeto (um desfazer) e é escolhido', async () => {
    const doc = produce(syntheticDoc(), (d) => {
      for (const [id, a] of Object.entries(d.project.assets)) if (a.kind === 'image') delete d.project.assets[id];
    });
    const { store, env } = storeWith(doc);
    const file = new File([PNG_1X1], 'mapa.png', { type: 'image/png' });
    const click = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
      Object.defineProperty(this, 'files', { value: [file], configurable: true });
      this.dispatchEvent(new Event('change'));
    });
    const onPick = vi.fn();
    try {
      mount(env, <ProjectImagePicker importable title="Imagem de Mapa" onPick={onPick} onClose={() => undefined} />);
      expect(screen.getByText(/Nenhuma imagem no projeto ainda/)).toBeTruthy();
      act(() => void fireEvent.click(screen.getByTestId('project-image-import')));
      await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
      const id = onPick.mock.calls[0]![0] as string;
      expect(store.getState().doc!.project.assets[id]).toMatchObject({ kind: 'image', originalName: 'mapa.png', w: 1 });
      // sem "importable" (as células do personagem já têm o arquivo ao lado): sem o botão
      cleanup();
      mount(env, <ProjectImagePicker title="Imagem" onPick={() => undefined} onClose={() => undefined} />);
      expect(screen.queryByTestId('project-image-import')).toBeNull();
    } finally {
      click.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------------------------
// Pedidos de outros grupos ao dono do editor nesta onda
// ---------------------------------------------------------------------------------------------

describe('W19 pedidos ao editor — textos', () => {
  it('pedido 4 do grupo player: o áudio diz "Ocultar durante a apresentação" (sem o "quando parado")', async () => {
    const { FormatPane } = await import('../src/panes/format/FormatPane.tsx');
    const { store, env } = storeWith(syntheticDoc());
    act(() => store.getState().select({ slide: 'a.s1', slides: ['a.s1'], objects: ['a.s1/13'] }));
    act(() => store.getState().setView({ focus: 'canvas' }));
    mount(env, <FormatPane />);
    expect(screen.getByRole('checkbox', { name: 'Ocultar durante a apresentação' })).toBeTruthy();
    expect(screen.queryByText(/quando parado/)).toBeNull();
  });

  it('pedido 3 do grupo pipeline: o título de slide.placeholder fala do Slide Mestre e do layout', async () => {
    const { WARNING_TEXTS } = await import('../src/import/report.ts');
    expect(WARNING_TEXTS['slide.placeholder']).toBe(
      'Parte do Slide Mestre ou do layout (formas, logotipo, aparência de um espaço reservado) que ficou de fora.',
    );
  });
});
