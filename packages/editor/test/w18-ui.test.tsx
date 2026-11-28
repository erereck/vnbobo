// @vitest-environment happy-dom
/**
 * W18 — conserto do grupo editor, a parte com DOM (happy-dom): Home num item com marcador (avancado-03), Tab/Shift+Tab
 * no nível da lista (avancado-07), as fontes que o documento passa a usar depois de aberto (avancado-06) e o passo de
 * encenação da aba Fala com o botão primeiro (avancado-09). O comportamento do navegador de verdade (o Home nativo, a
 * fonte carregada, o botão fora da barra de status a 1366×768) está no roteiro do Edge `e2e/W18-editor.ts`.
 * Projetos SINTÉTICOS (a fixture `minimal`/`vn` do formato).
 */
import { FluentProvider } from '@fluentui/react-components';
import type { ShapeObject, TextBody } from '@vnbobo/format';
import { TextSelection } from '@tiptap/pm/state';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { defineCommand } from '../src/doc/command.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import * as textCmds from '../src/doc/commands/text.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import * as assetsMod from '../src/io/assets.ts';
import { createRawDevSource } from '../src/io/dev-source.ts';
import { SpeechPane } from '../src/speech/SpeechPane.tsx';
import { TextEditSession } from '../src/text/session.ts';
import { vnDoc } from './doc-link-support.ts';
import { fakeClock, fixtureStore, seqUlid } from './support.ts';

// (namespaces: a contraprova roda ESTE arquivo no código de ANTES — export que não existia = `undefined` e o teste
// falha na asserção, não na carga do arquivo)
const { LIST_HANG_PT, listMargin } = textCmds;
const { watchProjectFonts } = assetsMod;

const SLIDE = 'demo.s257';
const BOX = 'demo.s257/5';
const NUMBERED = { type: 'autoNum', scheme: 'arabicPeriod' } as const;

const sessions: TextEditSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.close('other', false);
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

/** Caixa de texto com 3 itens NUMERADOS em edição (o roteiro do achado); `listHang` = o recuo deslocado (pt). */
function numberedList(listHang?: number) {
  const { store } = fixtureStore();
  store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [BOX] });
  store.getState().setView({ focus: 'canvas', editingText: BOX, keyboardProfile: 'pt' });
  const element = document.createElement('div');
  document.body.appendChild(element);
  const session = new TextEditSession({ store, slide: SLIDE, id: BOX, element, idleMs: 30, start: { mode: 'all' } });
  sessions.push(session);
  session.insertPlainText('Primeiro item da lista\nSegundo item com um texto mais comprido\nTerceiro');
  const view = session.view;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 1)));
  session.applyParagraphChange(
    { set: { bullet: NUMBERED }, listIndent: 'hang', ...(listHang === undefined ? {} : { listHang }) },
    'Marcadores',
  );
  return { store, session, view };
}

/** Começo do TEXTO do parágrafo `i` (0-based) no editor. */
function paragraphStart(view: TextEditSession['view'], i: number): number {
  let pos = 0;
  for (let k = 0; k < i; k++) pos += view.state.doc.child(k).nodeSize;
  return pos + 1;
}

function press(view: TextEditSession['view'], key: string, mods: { shift?: boolean } = {}): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, shiftKey: !!mods.shift, bubbles: true, cancelable: true });
  view.dom.dispatchEvent(e);
  return e;
}

const texts = (view: TextEditSession['view']): string[] => {
  const out: string[] = [];
  view.state.doc.forEach((p) => out.push(p.textContent));
  return out;
};

describe('W18 avancado-03 — Home num parágrafo com marcador/numeração', () => {
  it('Home no meio de "Segundo" vai ao começo do texto do item: "Novo " entra antes de "Segundo"', () => {
    const { view } = numberedList();
    const start = paragraphStart(view, 1);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + 6)));
    const e = press(view, 'Home');
    expect(e.defaultPrevented).toBe(true);
    expect(view.state.selection.from).toBe(start);
    view.dispatch(view.state.tr.insertText('Novo '));
    expect(texts(view)[1]).toBe('Novo Segundo item com um texto mais comprido');
  });

  it('palavra selecionada + Shift+Home estende até o começo do texto; Home + Backspace não apaga a palavra', () => {
    const { view } = numberedList();
    const start = paragraphStart(view, 1);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, start + 7)));
    press(view, 'Home');
    expect(view.state.selection.empty && view.state.selection.from === start).toBe(true);
    press(view, 'Backspace');
    // o Backspace no começo do item junta com o de cima — "Segundo" continua inteiro
    expect(texts(view).join('|')).toContain('Segundo item com um texto mais comprido');
    const v2 = numberedList().view;
    const s2 = paragraphStart(v2, 1);
    v2.dispatch(v2.state.tr.setSelection(TextSelection.create(v2.state.doc, s2 + 10)));
    press(v2, 'Home', { shift: true });
    expect([v2.state.selection.anchor, v2.state.selection.head]).toEqual([s2 + 10, s2]);
  });

  it('o cursor do DOM dentro do número (Home do navegador, clique no número): a tecla seguinte age no começo do texto', () => {
    const { view } = numberedList();
    const start = paragraphStart(view, 1);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + 6)));
    const marker = view.dom.querySelectorAll('.nv-ebu')[1] as HTMLElement;
    expect(marker.textContent?.trim()).toBe('2.');
    // o navegador pôs o cursor DENTRO do marcador (o ProseMirror ignora essa seleção: `ignoreSelection`)
    document.getSelection()?.setBaseAndExtent(marker.firstChild as Node, 0, marker.firstChild as Node, 0);
    press(view, 'Enter');
    // Enter no começo do item: um item vazio antes — antes a palavra era quebrada ("Segund" / "o item…")
    expect(texts(view)).toEqual(['Primeiro item da lista', '', 'Segundo item com um texto mais comprido', 'Terceiro']);
  });
});

describe('W18 avancado-07 — Tab/Shift+Tab no item com marcador = nível da lista', () => {
  it('Tab no começo do item desce um nível (sem tabulação no texto); Shift+Tab sobe; Tab no meio continua tabulação', () => {
    const { view, store } = numberedList();
    const start = paragraphStart(view, 1);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start)));
    press(view, 'Tab');
    expect(texts(view)[1]).toBe('Segundo item com um texto mais comprido');
    const props = () => view.state.doc.child(1).attrs['props'] as Record<string, unknown>;
    // (fechamento: com o recuo deslocado padrão — `DEFAULT_LIST_HANG_PT` 27 — a margem do nível + o recuo deslocado)
    expect(props()).toMatchObject({ level: 1, marginLeft: listMargin(1), indent: -LIST_HANG_PT });
    press(view, 'Tab', { shift: true });
    expect(props()['level']).toBeUndefined();
    expect(props()).toMatchObject({ marginLeft: listMargin(0), indent: -LIST_HANG_PT });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + 7)));
    press(view, 'Tab');
    expect(texts(view)[1]).toBe('Segundo\t item com um texto mais comprido');
    // e o que vai para o documento (o formato): o marcador com o recuo deslocado padrão (fechamento da W18)
    store.getState().flushPending();
    const body = (readObject(store.getState().doc!, SLIDE, BOX) as ShapeObject).text as TextBody;
    expect(body.paragraphs[0]).toMatchObject({ bullet: NUMBERED, marginLeft: LIST_HANG_PT, indent: -LIST_HANG_PT });
  });

  it('com o recuo deslocado (o dos importados, 27/-27): Tab desce um nível e o recuo deslocado fica', () => {
    const { view } = numberedList(LIST_HANG_PT);
    const start = paragraphStart(view, 1);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start)));
    const props = () => view.state.doc.child(1).attrs['props'] as Record<string, unknown>;
    expect(props()).toMatchObject({ marginLeft: listMargin(0, LIST_HANG_PT), indent: -LIST_HANG_PT });
    press(view, 'Tab');
    expect(props()).toMatchObject({ level: 1, marginLeft: listMargin(1, LIST_HANG_PT), indent: -LIST_HANG_PT });
    press(view, 'Tab', { shift: true });
    expect(props()).toMatchObject({ marginLeft: listMargin(0, LIST_HANG_PT), indent: -LIST_HANG_PT });
  });
});

describe('W18 correção final (avancado-07) — o marcador do F2 na margem, dentro da caixa', () => {
  it('o widget do marcador (.nv-ebu) não herda o text-indent do parágrafo (com recuo deslocado o glifo saía da caixa)', () => {
    const { view } = numberedList(LIST_HANG_PT);
    const markers = [...view.dom.querySelectorAll<HTMLElement>('.nv-ebu')];
    expect(markers.map((m) => m.textContent)).toEqual(['1.', '2.', '3.']);
    // o parágrafo tem o text-indent negativo; o marcador zera o dele (o glifo começa na margem da 1ª linha)
    const p = markers[0]?.closest('.nv-ep') as HTMLElement;
    expect(p.style.textIndent).toBe(`${-LIST_HANG_PT}px`);
    for (const m of markers) {
      expect(m.style.textIndent).toMatch(/^0(px)?$/);
      expect(m.style.minWidth).toBe(`${LIST_HANG_PT}px`);
    }
  });
});

describe('W18 avancado-06 — as fontes que o documento passa a usar depois de aberto', () => {
  it('a família nova (modelo de layout, fonte da faixa) ganha o @font-face na hora, sem reabrir', () => {
    const { store } = fixtureStore();
    const source = createRawDevSource('local', 'teste', (() => Promise.reject(new Error('sem rede'))) as typeof fetch);
    // um documento de mentira (o <link> não entra numa página: o happy-dom não tenta baixar o CSS)
    const appended: HTMLLinkElement[] = [];
    const page = {
      createElement: (tag: string) => document.createElement(tag),
      head: { appendChild: (l: HTMLLinkElement) => appended.push(l) },
    } as unknown as Document;
    const stop = watchProjectFonts(store, () => source, page);
    const links = (): string[] => appended.map((l) => l.dataset['nvFonts'] ?? '');
    const before = links();
    // a abertura pede as famílias do documento (cobre o que veio do diário de recuperação)
    expect(before.every((u) => u.startsWith('/__vnbobo/api/fonts.css?f='))).toBe(true);
    store.getState().dispatch(
      defineCommand<null>({
        id: 'test.font',
        label: 'fonte',
        apply(d) {
          d.project.fonts.substitutions['Caladea'] = { family: 'Caladea', metricCompatible: true };
        },
      }),
      null,
    );
    expect(links().filter((u) => !before.includes(u))).toEqual(['/__vnbobo/api/fonts.css?f=Caladea']);
    // a mesma família de novo não pede outra vez
    store.getState().dispatch(
      defineCommand<null>({
        id: 'test.font2',
        label: 'fonte',
        apply(d) {
          d.project.fonts.substitutions['Cambria'] = { family: 'Caladea', metricCompatible: true };
        },
      }),
      null,
    );
    expect(links().filter((u) => !before.includes(u))).toEqual(['/__vnbobo/api/fonts.css?f=Caladea']);
    stop();
  });
});

describe('W18 avancado-09 — passo de encenação na aba Fala: o botão primeiro', () => {
  it('"Escrever fala neste slide" vem antes da explicação, num painel que rola', () => {
    const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid(), idle: null });
    store.getState().open(vnDoc(), 'teste');
    act(() => store.getState().select({ slide: 'cena.s4', slides: ['cena.s4'], objects: [] }));
    const env: EditorEnv = { store, source: null, assets: null };
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={env}>
          <SpeechPane />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    expect(screen.getByTestId('speech-pane').getAttribute('data-speech-mode')).toBe('step');
    const button = screen.getByTestId('speech-add-line');
    const box = button.parentElement as HTMLElement;
    expect(box.firstElementChild).toBe(button);
    expect(getComputedStyle(box).overflowY).toBe('auto');
  });
});

describe('W18 pedido 4 do pipeline — a aba Anotações diz que elas não vão para o site', () => {
  it('a dica do campo vazio e a dica do campo', async () => {
    const { NotesPane } = await import('../src/panes/NotesPane.tsx');
    const { store } = fixtureStore();
    act(() => store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'], objects: [] }));
    const env: EditorEnv = { store, source: null, assets: null };
    render(
      <FluentProvider theme={vnboboTheme}>
        <EditorEnvProvider env={env}>
          <NotesPane />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const field = screen.getByLabelText('Anotações');
    expect(field.getAttribute('placeholder')).toMatch(/só você vê: não vão para o site publicado/);
    expect(field.closest('[title]')?.getAttribute('title') ?? field.getAttribute('title')).toMatch(
      /não vão para o site/,
    );
  });
});
