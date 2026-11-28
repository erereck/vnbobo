// @vitest-environment happy-dom
/**
 * V03 — o MODO ROTEIRO em happy-dom (docs/PLANO_F5.md V03): a seção como lista "Nome: fala" (falas da F5, caixas
 * da Fala v0, passos e slides em cinza), edição no lugar (a fala da F5 grava `line.runs` — a ênfase do que não
 * mudou fica —; a da Fala v0, o texto da caixa), Enter = Nova Fala com o cursor na linha nova, ↑/↓ entre as
 * linhas, e o COLAR de várias linhas: a janela mostra quantas falas, as linhas de sistema descartadas e pergunta
 * os nomes desconhecidos ANTES; aplicar = N falas vinculadas numa entrada. Nada se perde (edição pendente).
 */
import { FluentProvider } from '@fluentui/react-components';
import { lineText, type SlideId, type TextBody } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { speechPartsOf } from '../src/doc/commands/speech.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { OVERLAYS as PASTE_OVERLAYS } from '../src/script/paste.overlay.tsx';
import { ScriptView } from '../src/script/ScriptView.tsx';
import { isScriptOpen, setScriptOpen } from '../src/script/state.ts';
import { novelaVisual, novelaVisualVn } from '../templates/projects.ts';
import { f5Problems } from './doc-link-support.ts';
import { fakeClock, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
afterEach(() => cleanup());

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

const PasteOverlay = PASTE_OVERLAYS[0]!.component;

function setup(doc: EditorDoc, slide: SlideId) {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'teste');
  act(() => store.getState().select({ slide, slides: [slide], objects: [] }));
  act(() => setScriptOpen(store, true));
  const env: EditorEnv = { store, source: null, assets: null };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <ScriptView />
        <PasteOverlay />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { store, env, clock };
}

const row = (slide: SlideId): HTMLElement => {
  const el = screen.getByTestId('script-list').querySelector<HTMLElement>(`[data-slide="${slide}"]`);
  if (!el) throw new Error(`linha ${slide}`);
  return el;
};
const editField = (): HTMLTextAreaElement => screen.getByTestId('script-edit') as HTMLTextAreaElement;
const keyIn = (el: HTMLElement, key: string, mods: { shift?: boolean } = {}): void =>
  void act(() => void fireEvent.keyDown(el, { key, keyCode: key === 'Enter' ? 13 : 0, shiftKey: !!mods.shift }));

describe('Modo Roteiro', { timeout: 180_000 }, () => {
  it('lista a seção: "Nome: fala" das falas, os passos e os slides em cinza', () => {
    setup(createDoc(novelaVisualVn().project, novelaVisualVn().sections), 'cap1.s2');
    const kinds = [...screen.getByTestId('script-list').querySelectorAll<HTMLElement>('[data-slide]')].map(
      (e) => `${e.dataset['slide']}:${e.dataset['kind']}`,
    );
    // a seção Cenas do modelo (a abertura é outra seção)
    expect(kinds).toEqual(['cap1.s2:line', 'cap1.s3:line', 'cap1.s4:slide', 'cap1.s5:slide']);
    expect(within(row('cap1.s2')).getByTestId('script-name').textContent).toBe('Ana:');
    expect(within(row('cap1.s3')).getByTestId('script-name').textContent).toBe('Beto:');
    // abrir o Modo Roteiro põe a linha do slide ativo em edição
    expect(editField().value).toMatch(/^Oi! Esta é a primeira fala/);
    expect(within(row('cap1.s3')).getByTestId('script-text').textContent).toMatch(/^E eu sou o Beto/);
    expect(row('cap1.s2').getAttribute('aria-current')).toBe('true');
    expect(screen.getByTestId('script-count').textContent).toMatch(/2 falas com layout/);
  });

  it('edita no lugar (F5: `line.runs` com a ênfase do resto); Enter = Nova Fala com o cursor na linha nova; ↑ volta', () => {
    const vn = novelaVisualVn();
    // a 2ª fala com uma palavra em negrito: editar outra parte não tira o negrito
    const s3 = vn.sections.flatMap((x) => x.slides).find((x) => x.id === 'cap1.s3')!;
    s3.line = { ...s3.line!, runs: [{ text: 'Eu sou ' }, { text: 'o Beto', bold: true }, { text: '.' }] };
    const { store } = setup(createDoc(vn.project, vn.sections), 'cap1.s2');
    act(() => void fireEvent.mouseDown(within(row('cap1.s3')).getByTestId('script-text')));
    expect(store.getState().selection.slide).toBe('cap1.s3');
    expect(editField().value).toBe('Eu sou o Beto.');
    // o texto novo leva a ênfase do caractere ANTES do cursor (como no editor de texto); o negrito do meio fica
    act(() => void fireEvent.change(editField(), { target: { value: 'Ei, eu sou o Beto.' } }));
    keyIn(editField(), 'Enter');
    const d = store.getState().doc!;
    expect(d.slides['cap1.s3']!.line!.runs).toEqual([
      { text: 'Ei, eu sou ' },
      { text: 'o Beto', bold: true },
      { text: '.' },
    ]);
    const created = store.getState().selection.slide as SlideId;
    expect(created).not.toBe('cap1.s3');
    expect(d.slides[created]?.inherits?.from).toBe('cap1.s2');
    expect(d.slides[created]?.line?.speaker).toBe('beto');
    // o cursor está na linha nova (vazia)
    expect(editField().value).toBe('');
    expect(row(created).querySelector('textarea')).toBe(editField());
    act(() => void fireEvent.change(editField(), { target: { value: 'Linha nova.' } }));
    // ↑ no começo: a linha de cima (o digitado vai para o documento antes)
    act(() => editField().setSelectionRange(0, 0));
    keyIn(editField(), 'ArrowUp');
    expect(lineText(store.getState().doc!.slides[created]!.line!)).toBe('Linha nova.');
    expect(store.getState().selection.slide).toBe('cap1.s3');
    // Esc sai da edição; Esc de novo fecha o Modo Roteiro
    keyIn(editField(), 'Escape');
    expect(screen.queryByTestId('script-edit')).toBeNull();
    keyIn(screen.getByTestId('script-list'), 'Escape');
    expect(isScriptOpen(store.getState().view)).toBe(false);
    expect(f5Problems(store.getState().doc!)).toEqual([]);
  });

  it('Fala v0 (sem layout): a linha mostra o nome da etiqueta e edita o texto da caixa', () => {
    const v0 = novelaVisual();
    const { store } = setup(createDoc(v0.project, v0.sections), 'cap1.s2');
    expect(row('cap1.s2').dataset['kind']).toBe('v0');
    expect(within(row('cap1.s2')).getByTestId('script-name').textContent).toBe('Ana:');
    // (abrir põe a linha do slide ativo em edição)
    expect(row('cap1.s2').querySelector('textarea')).toBe(editField());
    act(() => void fireEvent.change(editField(), { target: { value: 'Texto novo da caixa.' } }));
    act(() => void fireEvent.blur(editField()));
    const doc = store.getState().doc!;
    const box = speechPartsOf(doc, 'cap1.s2').dialogue[0]!;
    const o = readObject(doc, 'cap1.s2', box);
    const body = o?.kind === 'shape' ? (o.text as TextBody | undefined) : undefined;
    expect((body?.paragraphs ?? []).flatMap((p) => p.runs.map((r) => r.text)).join('')).toBe('Texto novo da caixa.');
  });

  it('COLAR várias linhas numa linha em edição: a janela conta, pergunta o nome desconhecido e aplica numa entrada', async () => {
    const { store } = setup(createDoc(novelaVisualVn().project, novelaVisualVn().sections), 'cap1.s3');
    expect(row('cap1.s3').querySelector('textarea')).toBe(editField());
    const text = [
      '17/10/2026 14:05 - Ana: Chegou o bolo?',
      '17/10/2026 14:06 - Beto: <Mídia oculta>',
      '17/10/2026 14:06 - Beto: Chegou sim',
      'e está enorme',
      '17/10/2026 14:07 - Zeca: Guardem um pedaço!',
    ].join('\n');
    act(
      () =>
        void fireEvent.paste(editField(), {
          clipboardData: { getData: (t: string) => (t === 'text/plain' ? text : '') },
        }),
    );
    const dialog = await screen.findByTestId('script-paste-dialog');
    expect(within(dialog).getByTestId('script-paste-summary').textContent).toMatch(/^3 falas .*1 linha de sistema/);
    // o nome desconhecido: padrão = criar personagem
    expect(within(dialog).getByText(/Zeca \(1 fala\)/)).toBeTruthy();
    const before = store.getState().history.past.length;
    const order0 = orderedSlideIds(store.getState().doc!.project);
    act(() => void fireEvent.click(within(dialog).getByTestId('script-paste-apply')));
    await waitFor(() => expect(screen.queryByTestId('script-paste-dialog')).toBeNull());
    const doc = store.getState().doc!;
    expect(store.getState().history.past.length).toBe(before + 1);
    const at = order0.indexOf('cap1.s3');
    const created = orderedSlideIds(doc.project).slice(at + 1, at + 4);
    expect(created.map((id) => [doc.slides[id]?.line?.speaker, lineText(doc.slides[id]!.line!)])).toEqual([
      ['ana', 'Chegou o bolo?'],
      ['beto', 'Chegou sim\ne está enorme'],
      ['zeca', 'Guardem um pedaço!'],
    ]);
    expect(doc.project.characters.map((c) => c.name)).toEqual(['Ana', 'Beto', 'Zeca']);
    expect(f5Problems(doc)).toEqual([]);
    // desfazer = o colar inteiro (falas e o personagem novo)
    act(() => void store.getState().undo());
    expect(store.getState().doc!.project.characters).toHaveLength(2);
    expect(orderedSlideIds(store.getState().doc!.project)).toEqual(order0);
  });
});
