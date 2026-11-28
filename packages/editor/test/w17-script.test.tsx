// @vitest-environment happy-dom
/**
 * W17 — Modo Roteiro (projeto do modelo SINTÉTICO "Novela visual" com layout):
 * - erick-05: digitar "Nome: fala" numa linha troca o falante (como o Colar roteiro), em vez de deixar o nome
 *   dentro da fala; nome que não é personagem fica no texto e a barra diz uma vez;
 * - erick-09: Backspace na linha vazia que o Enter criou tira a fala (Ctrl+Z traz de volta) e volta à de cima.
 */
import { FluentProvider } from '@fluentui/react-components';
import { lineText, type SlideId } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { ScriptView, typedSpeaker } from '../src/script/ScriptView.tsx';
import { setScriptOpen } from '../src/script/state.ts';
import { novelaVisualVn } from '../templates/projects.ts';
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

function setup(doc: EditorDoc, slide: SlideId) {
  const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'teste');
  act(() => store.getState().select({ slide, slides: [slide], objects: [] }));
  act(() => setScriptOpen(store, true));
  const env: EditorEnv = { store, source: null, assets: null };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <ScriptView />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { store };
}

const vnDoc = (): EditorDoc => createDoc(novelaVisualVn().project, novelaVisualVn().sections);
const editField = (): HTMLTextAreaElement => screen.getByTestId('script-edit') as HTMLTextAreaElement;
const keyIn = (el: HTMLElement, key: string): void =>
  void act(() => void fireEvent.keyDown(el, { key, keyCode: key === 'Enter' ? 13 : key === 'Backspace' ? 8 : 0 }));

describe('W17 erick-05 — "Nome: fala" digitado troca o falante', { timeout: 180_000 }, () => {
  it('o prefixo puro', () => {
    const doc = vnDoc();
    expect(typedSpeaker(doc, 'ana: Oi')?.character.id).toBe('ana');
    expect(typedSpeaker(doc, 'Beto:  Tudo bem?')).toMatchObject({ rest: ' Tudo bem?' });
    expect(typedSpeaker(doc, 'Fulano: Oi')).toBeNull();
    expect(typedSpeaker(doc, 'Veja: https://x')).toBeNull();
    expect(typedSpeaker(doc, 'Sem nome nenhum')).toBeNull();
  });

  it('na linha do Beto, "Ana: …" + Enter: a fala fica da Ana, sem o nome no texto; nome desconhecido avisa uma vez', () => {
    const { store } = setup(vnDoc(), 'cap1.s3');
    expect(store.getState().doc!.slides['cap1.s3']!.line!.speaker).toBe('beto');
    act(() => void fireEvent.change(editField(), { target: { value: 'Ana: Fala escrita no roteiro.' } }));
    keyIn(editField(), 'Enter');
    const line = store.getState().doc!.slides['cap1.s3']!.line!;
    expect(line.speaker).toBe('ana');
    expect(lineText(line)).toBe('Fala escrita no roteiro.');
    // a linha nova (Enter): um nome que não é personagem fica no texto, e a barra diz o porquê
    const created = store.getState().selection.slide as SlideId;
    act(() => void fireEvent.change(editField(), { target: { value: 'Fulano: oi' } }));
    act(() => void fireEvent.blur(editField()));
    expect(lineText(store.getState().doc!.slides[created]!.line!)).toBe('Fulano: oi');
    const warned = store.getState().messages.filter((m) => /"Fulano:" ficou no texto/.test(m.text));
    expect(warned.length).toBe(1);
    act(() => void fireEvent.change(editField(), { target: { value: 'Fulano: oi, tudo bem?' } }));
    act(() => void fireEvent.blur(editField()));
    expect(store.getState().messages.filter((m) => /"Fulano:" ficou no texto/.test(m.text)).length).toBe(1);
    expect(f5Problems(store.getState().doc!)).toEqual([]);
  });
});

describe('W17 erick-09 — Backspace na linha vazia', { timeout: 180_000 }, () => {
  it('Enter cria a fala; Backspace na linha vazia a tira e volta à de cima; Ctrl+Z traz de volta', () => {
    const { store } = setup(vnDoc(), 'cap1.s3');
    const before = orderedSlideIds(store.getState().doc!.project).length;
    keyIn(editField(), 'Enter');
    const created = store.getState().selection.slide as SlideId;
    expect(orderedSlideIds(store.getState().doc!.project).length).toBe(before + 1);
    expect(editField().value).toBe('');
    keyIn(editField(), 'Backspace');
    expect(orderedSlideIds(store.getState().doc!.project).length).toBe(before);
    expect(store.getState().doc!.slides[created]).toBeUndefined();
    expect(store.getState().selection.slide).toBe('cap1.s3');
    expect(editField().value).toMatch(/Beto/);
    act(() => store.getState().undo());
    expect(orderedSlideIds(store.getState().doc!.project).length).toBe(before + 1);
  });

  it('linha com texto, ou a 1ª da seção: Backspace é só apagar caractere (nenhum slide sai)', () => {
    const { store } = setup(vnDoc(), 'cap1.s2');
    const before = orderedSlideIds(store.getState().doc!.project).length;
    keyIn(editField(), 'Backspace');
    expect(orderedSlideIds(store.getState().doc!.project).length).toBe(before);
  });
});
