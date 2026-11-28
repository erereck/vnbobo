// @vitest-environment happy-dom
/**
 * V03 — o PAINEL DE FALA da F5 em happy-dom (docs/PLANO_F5.md V03):
 * 1. critério (b): 20 falas de 2 personagens com ≤ 1 ação por fala do MESMO falante e ≤ 2 na troca (contadas como
 *    no E15), agora GRAVANDO `line` em slides VINCULADOS (irmãs da mesma base, 0 objetos copiados, ≤ 600 bytes);
 *    e de novo num layout `balloon` — a âncora padrão (o sprite de quem fala) não custa ação;
 * 2. critério (c): nada se perde trocando de slide, abrindo o Modo Roteiro, desfazendo ou gravando (edição
 *    pendente); Ctrl+Z/Ctrl+Y no campo = pilha do editor; Shift+Enter = quebra na MESMA fala;
 * 3. ênfase (N/I/S/T) vira `LineRun`; "???", lado, página nova, passo de encenação.
 */
import { FluentProvider } from '@fluentui/react-components';
import { lineText, type SlideId } from '@vnbobo/format';
import { TextSelection } from '@tiptap/pm/state';
import { act, cleanup, configure, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { createDoc, orderedSlideIds, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { isScriptOpen } from '../src/script/state.ts';
import { lineEditorView } from '../src/speech/LineEditor.tsx';
import { SpeechPane } from '../src/speech/SpeechPane.tsx';
import { novelaVisualVn } from '../templates/projects.ts';
import { vnWithImages } from './characters-support.ts';
import { f5Problems, rawBytes, vnDoc } from './doc-link-support.ts';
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

function vnTemplate(): EditorDoc {
  const { project, sections } = novelaVisualVn();
  return createDoc(project, sections);
}

function setup(doc: EditorDoc, slide: SlideId) {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid(), idle: null });
  store.getState().open(doc, 'teste');
  act(() => store.getState().select({ slide, slides: [slide], objects: [] }));
  const env: EditorEnv = { store, source: null, assets: null };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <SpeechPane />
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return { store, env, clock };
}

const field = (): HTMLElement => screen.getByTestId('speech-text');

/** Digitar no campo (conteúdo, não ação): uma transação do ProseMirror, como o navegador entrega o texto. */
function type(text: string): void {
  const v = lineEditorView(field());
  if (!v) throw new Error('campo da fala sem editor');
  // no FIM da fala (como quem continua escrevendo)
  act(() => {
    const end = v.state.doc.content.size - 1;
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, end)).insertText(text));
  });
}

/** Tecla de verdade no campo (com `keyCode`: o caminho do ProseMirror). */
function key(k: string, mods: { ctrl?: boolean; shift?: boolean } = {}): void {
  const code = k === 'Enter' ? 13 : k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0;
  act(
    () =>
      void fireEvent.keyDown(field(), {
        key: k,
        keyCode: code,
        which: code,
        ctrlKey: !!mods.ctrl,
        shiftKey: !!mods.shift,
      }),
  );
}

const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

function actionCounter(): { count(): number; dispose(): void } {
  let n = 0;
  const onKey = (e: KeyboardEvent): void => {
    if (MODIFIERS.has(e.key)) return;
    const command = e.ctrlKey || e.altKey || e.metaKey || e.key.length > 1;
    if (command && !(e.key === 'Backspace' || e.key === 'Delete' || e.key.startsWith('Arrow'))) n++;
  };
  const onClick = (): void => void n++;
  window.addEventListener('keydown', onKey, { capture: true });
  window.addEventListener('click', onClick, { capture: true });
  return {
    count: () => n,
    dispose: () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('click', onClick, { capture: true });
    },
  };
}

const SCRIPT: readonly ('ana' | 'beto')[] = [
  'ana',
  'ana',
  'beto',
  'beto',
  'beto',
  'ana',
  'beto',
  'ana',
  'ana',
  'ana',
  'beto',
  'beto',
  'ana',
  'beto',
  'ana',
  'ana',
  'beto',
  'beto',
  'ana',
  'beto',
];

function after(store: EditorStore, id: SlideId, n: number): SlideId[] {
  const order = orderedSlideIds(store.getState().doc!.project);
  const at = order.indexOf(id);
  return order.slice(at + 1, at + 1 + n);
}

describe('Painel de Fala (F5)', { timeout: 180_000 }, () => {
  it('(b) 20 falas de 2 personagens gravando `line` em slides VINCULADOS: ≤ 1 ação (mesmo falante), ≤ 2 (troca)', () => {
    const doc = vnTemplate();
    const { store } = setup(doc, 'cap1.s3');
    expect(screen.getByTestId('speech-pane').getAttribute('data-speech-mode')).toBe('line');
    expect(field().textContent).toBe(lineText(doc.slides['cap1.s3']!.line!));
    field().focus();
    const counter = actionCounter();
    const perLine: { changed: boolean; actions: number }[] = [];
    let previous: 'ana' | 'beto' = 'beto';
    SCRIPT.forEach((who, i) => {
      const before = counter.count();
      key('Enter');
      if (who !== previous) key(who === 'ana' ? '1' : '2', { ctrl: true });
      expect(document.activeElement).toBe(field());
      expect(field().textContent).toBe('');
      type(`Fala ${i + 1} de ${who === 'ana' ? 'Ana' : 'Beto'}.`);
      perLine.push({ changed: who !== previous, actions: counter.count() - before });
      previous = who;
    });
    act(() => void fireEvent.blur(field()));
    counter.dispose();
    const same = perLine.filter((l) => !l.changed);
    const swap = perLine.filter((l) => l.changed);
    console.log(
      `[V03] 20 falas (F5): ações ${perLine.map((l) => l.actions).join(' ')} — máx. ${Math.max(...same.map((l) => l.actions))} (mesmo) / ${Math.max(...swap.map((l) => l.actions))} (troca)`,
    );
    expect(same.every((l) => l.actions <= 1)).toBe(true);
    expect(swap.every((l) => l.actions <= 2)).toBe(true);
    const lines = after(store, 'cap1.s3', 20);
    const d = store.getState().doc!;
    lines.forEach((id, i) => {
      const who = SCRIPT[i] as string;
      const s = d.slides[id]!;
      expect(lineText(s.line!)).toBe(`Fala ${i + 1} de ${who === 'ana' ? 'Ana' : 'Beto'}.`);
      expect(s.line?.speaker).toBe(who);
      expect(s.inherits?.from).toBe('cap1.s2');
      expect(s.objects).toEqual([]);
      expect(rawBytes(s)).toBeLessThanOrEqual(600);
    });
    expect(f5Problems(d)).toEqual([]);
    act(() => {
      while (store.getState().canUndo()) store.getState().undo();
    });
    expect(store.getState().doc).toEqual(doc);
  });

  it('(b) num layout BALÃO: trocar o falante leva o balão ao sprite dele sozinho (a âncora padrão não custa ação)', () => {
    const doc = vnWithImages();
    const { store } = setup(doc, 'cena.s6');
    field().focus();
    const counter = actionCounter();
    key('Enter');
    key('2', { ctrl: true });
    type('Agora eu.');
    expect(counter.count()).toBe(2);
    counter.dispose();
    act(() => void fireEvent.blur(field()));
    const id = store.getState().selection.slide as SlideId;
    const line = store.getState().doc!.slides[id]!.line!;
    expect(line.speaker).toBe('beto');
    expect(line.anchor).toBe('cena.s1/3');
    expect(lineText(line)).toBe('Agora eu.');
    expect(f5Problems(store.getState().doc!)).toEqual([]);
  });

  it('(c) nada se perde: trocar de slide, abrir o Modo Roteiro, desfazer e gravar com digitação pendente', () => {
    const { store, env, clock } = setup(vnTemplate(), 'cap1.s2');
    const reg = createRegistry();
    field().focus();
    // trocar de slide antes dos 500 ms
    act(() => {
      const v = lineEditorView(field())!;
      v.dispatch(v.state.tr.insertText(' (trocado)', v.state.doc.content.size - 1));
    });
    act(() => store.getState().select({ slide: 'cap1.s3', slides: ['cap1.s3'], objects: [] }));
    expect(lineText(store.getState().doc!.slides['cap1.s2']!.line!)).toMatch(/ \(trocado\)$/);
    // abrir o Modo Roteiro pelo comando (o registro descarrega o pendente antes)
    type(' (roteiro)');
    act(() => void reg.run('speech.script', env));
    expect(isScriptOpen(store.getState().view)).toBe(true);
    expect(lineText(store.getState().doc!.slides['cap1.s3']!.line!)).toMatch(/ \(roteiro\)$/);
    act(() => void reg.run('speech.script', env));
    // gravar com digitação pendente: o instantâneo tem o texto
    type(' (gravado)');
    const snap = store.getState().saveSnapshot()!;
    expect(lineText(snap.doc.slides['cap1.s3']!.line!)).toMatch(/ \(gravado\)$/);
    // desfazer pela barra com digitação pendente: o digitado vira entrada e é ELA que sai; refazer devolve
    clock.advance(2000);
    type(' mais');
    act(() => void store.getState().undo());
    expect(field().textContent).toMatch(/ \(gravado\)$/);
    act(() => void store.getState().redo());
    expect(field().textContent).toMatch(/ \(gravado\) mais$/);
    // Ctrl+Z / Ctrl+Y DENTRO do campo = a pilha do editor
    key('z', { ctrl: true });
    expect(lineText(store.getState().doc!.slides['cap1.s3']!.line!)).toMatch(/ \(gravado\)$/);
    key('y', { ctrl: true });
    expect(field().textContent).toMatch(/ mais$/);
    // (correção final) o cursor vai para o FIM do trecho que voltou: o que se digita em seguida entra DEPOIS dele
    act(() => {
      const v = lineEditorView(field())!;
      expect(v.state.selection.head).toBe(v.state.doc.content.size - 1);
      v.dispatch(v.state.tr.insertText(' BBB'));
    });
    act(() => void fireEvent.blur(field()));
    expect(lineText(store.getState().doc!.slides['cap1.s3']!.line!)).toMatch(/ mais BBB$/);
    // Shift+Enter = quebra na MESMA fala (nada de Nova Fala)
    const n = orderedSlideIds(store.getState().doc!.project).length;
    act(() => {
      const v = lineEditorView(field())!;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
    });
    key('Enter', { shift: true });
    type('linha 2');
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(n);
    act(() => void fireEvent.blur(field()));
    expect(lineText(store.getState().doc!.slides['cap1.s3']!.line!)).toMatch(/ mais BBB\nlinha 2$/);
    expect(f5Problems(store.getState().doc!)).toEqual([]);
  });

  it('numa fala da F5 a vaga do layout não oferece "Marcar como Caixa de Fala/Nome do Falante" (o papel é do layout)', () => {
    const { store, env } = setup(vnTemplate(), 'cap1.s2');
    const reg = createRegistry();
    act(() => store.getState().select({ slide: 'cap1.s2', slides: ['cap1.s2'], objects: ['layout:fala/2'] }));
    expect(reg.isEnabled(reg.get('speech.markDialogue')!, env)).toBe(false);
    expect(reg.isEnabled(reg.get('speech.markSpeaker')!, env)).toBe(false);
  });

  it('ênfase do trecho (N/I/S/T) vira `LineRun`; "???" e lado numa entrada cada; passo de encenação', () => {
    const { store } = setup(vnDoc(), 'cena.s2');
    const v = lineEditorView(field())!;
    // seleciona a 1ª palavra e liga o negrito pelo botão
    act(() => {
      const text = v.state.doc.textContent;
      const end = text.indexOf(' ') > 0 ? text.indexOf(' ') : text.length;
      v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, 1, 1 + end)));
    });
    act(() => void fireEvent.click(screen.getByTestId('speech-mark-bold')));
    act(() => void fireEvent.blur(field()));
    const runs = store.getState().doc!.slides['cena.s2']!.line!.runs;
    expect(runs[0]?.bold).toBe(true);
    expect(runs.slice(1).every((r) => !r.bold)).toBe(true);
    act(() => void fireEvent.click(screen.getByTestId('speech-hidden-name')));
    expect(store.getState().doc!.slides['cena.s2']!.line!.name).toBe('???');
    act(() => void fireEvent.click(screen.getByTestId('speech-side-left')));
    expect(store.getState().doc!.slides['cena.s2']!.line!.side).toBe('left');
    expect(f5Problems(store.getState().doc!)).toEqual([]);
    // passo de encenação: explica e oferece Nova Fala / escrever aqui
    act(() => store.getState().select({ slide: 'cena.s4', slides: ['cena.s4'], objects: [] }));
    expect(screen.getByTestId('speech-pane').getAttribute('data-speech-mode')).toBe('step');
    act(() => void fireEvent.click(screen.getByTestId('speech-add-line')));
    expect(store.getState().doc!.slides['cena.s4']!.line).toEqual({ runs: [], speaker: 'ana' });
  });
});
