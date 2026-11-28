/**
 * E09 — sessão de edição no lugar (Tiptap de verdade, happy-dom) sobre o store com a fixture:
 * protocolo de edição pendente (500 ms / flush / coalescência), UMA pilha de desfazer (Ctrl+Z,
 * Ctrl+Y e o botão Desfazer dão o MESMO texto que o documento), ressincronizar com mudança de fora
 * (Substituir), atalhos pelo PERFIL (Ctrl+N negrita no português, Ctrl+E centraliza, Ctrl+Enter não
 * quebra), Enter/Shift+Enter, colar como texto puro, parágrafo vazio com `endStyle`, alvos de
 * animação por parágrafo acompanhando, autoajuste medido no MESMO comando, sair.
 */
import {
  checkProjectIntegrity,
  serializeDocument,
  validateProject,
  validateSectionFile,
  type ShapeObject,
  type TextBody,
} from '@vnbobo/format';
import { Slice } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';
import { afterEach, describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { createRegistry, PLANNED_COMMANDS } from '../src/commands-ui/builtin.ts';
import { keysOf } from '../src/commands-ui/registry.ts';
import { handleShortcut } from '../src/commands-ui/shortcuts.ts';
import { textShortcut } from '../src/commands-ui/text.commands.ts';
import { replaceText } from '../src/doc/commands/find.ts';
import { replaceAll } from '../src/thumbnails/find.ts';
import { setFindState } from '../src/thumbnails/view.ts';
import { normalizeRuns, setTextBody } from '../src/doc/commands/text.ts';
import { sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { activeTextSession } from '../src/text/active.ts';
import { nodeToBody } from '../src/text/mapping.ts';
import type { TextFit, TextMeasurer } from '../src/text/measure.ts';
import { SELECT_ALL_KEYS, TextEditSession, type TextSessionOptions } from '../src/text/session.ts';
import { fixtureStore } from './support.ts';

const SLIDE = 'demo.s257';
const BOX = 'demo.s257/5';

function expectValid(doc: EditorDoc): void {
  const pr = validateProject(JSON.parse(serializeDocument(doc.project)) as unknown);
  expect(pr.ok ? [] : pr.errors).toEqual([]);
  for (const f of sectionFiles(doc)) {
    const r = validateSectionFile(JSON.parse(serializeDocument(f)) as unknown);
    expect(r.ok ? [] : r.errors).toEqual([]);
  }
  expect(checkProjectIntegrity(doc.project, sectionFiles(doc)).filter((i) => i.severity === 'error')).toEqual([]);
}

const textOf = (store: EditorStore, id = BOX): TextBody =>
  (readObject(store.getState().doc!, SLIDE, id) as ShapeObject).text!;
const plain = (b: TextBody): string => b.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('¶');

const sessions: TextEditSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.close('other', false);
  document.body.innerHTML = '';
});

function open(opts: Partial<TextSessionOptions> & { profile?: 'pt' | 'en' } = {}) {
  const { store, clock } = fixtureStore();
  store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [opts.id ?? BOX] });
  store.getState().setView({ focus: 'canvas', editingText: opts.id ?? BOX, keyboardProfile: opts.profile ?? 'pt' });
  const env: EditorEnv = { store, source: null, assets: null };
  const element = document.createElement('div');
  document.body.appendChild(element);
  const session = new TextEditSession({
    store,
    slide: SLIDE,
    id: BOX,
    element,
    idleMs: 30,
    shortcut: (key) => textShortcut(env, key),
    start: { mode: 'end' },
    ...opts,
  });
  sessions.push(session);
  return { store, clock, env, session, view: session.view };
}

/** Tecla no editor (o ProseMirror escuta `keydown` no próprio elemento). */
function press(
  view: TextEditSession['view'],
  key: string,
  mods: Partial<Record<'ctrl' | 'shift' | 'alt', boolean>> = {},
) {
  const e = new KeyboardEvent('keydown', {
    key,
    ctrlKey: !!mods.ctrl,
    shiftKey: !!mods.shift,
    altKey: !!mods.alt,
    bubbles: true,
    cancelable: true,
  });
  view.dom.dispatchEvent(e);
  return e;
}

function type(view: TextEditSession['view'], text: string): void {
  view.dispatch(view.state.tr.insertText(text));
}

/** O texto do editor, convertido como seria gravado. */
const editorBody = (s: TextEditSession, base: TextBody) => normalizeRuns(nodeToBody(s.view.state.doc, base));

describe('edição pendente e despacho', () => {
  it('digitar não muda o documento até ~500 ms ocioso / flushPending; sem mudança = sem comando', async () => {
    const { store, view, session } = open();
    const before = store.getState().doc;
    type(view, ' Olá');
    expect(session.pending).toBe(true);
    expect(store.getState().doc).toBe(before);
    await new Promise((r) => setTimeout(r, 60)); // idleMs 30
    expect(session.pending).toBe(false);
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de teste.\nSegunda linha. Olá');
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().undoLabel()).toBe('Editar texto');
    // o trecho digitado herda o estilo do cursor (branco, não o azul do "Ana: ")
    const runs = textOf(store).paragraphs[0]!.runs;
    expect(runs.at(-1)).toMatchObject({ color: '#FFFFFF', font: 'Comic Sans MS', size: 20 });
    expect(runs).toHaveLength(2);
    // digitar e apagar = nada a despachar
    type(view, 'x');
    view.dispatch(view.state.tr.delete(view.state.selection.from - 1, view.state.selection.from));
    store.getState().flushPending();
    expect(store.getState().history.past).toHaveLength(1);
    expectValid(store.getState().doc!);
  });

  it('digitação seguida (coalescência text:<id>) = UMA entrada; formatação = entrada própria', () => {
    const { store, view, clock } = open();
    type(view, ' a');
    store.getState().flushPending();
    clock.advance(400);
    type(view, 'b');
    store.getState().flushPending();
    expect(store.getState().history.past).toHaveLength(1);
    press(view, 'a', { ctrl: true }); // selecionar tudo
    press(view, 'n', { ctrl: true }); // negrito (perfil português)
    expect(store.getState().history.past).toHaveLength(2);
    expect(store.getState().undoLabel()).toBe('Negrito');
    expect(textOf(store).paragraphs[0]!.runs.every((r) => r.bold)).toBe(true);
  });
});

describe('uma pilha de desfazer', () => {
  it('Ctrl+Z / Ctrl+Y no editor e o botão Desfazer dão o MESMO texto que o documento', () => {
    const { store, view, session, env, clock } = open();
    const original = textOf(store);
    type(view, ' um');
    store.getState().flushPending();
    clock.advance(5000); // nova digitação depois de > 1 s = outra entrada
    type(view, ' dois'); // pendente
    press(view, 'z', { ctrl: true }); // descarrega " dois" e desfaz essa entrada
    expect(plain(textOf(store))).toMatch(/ um$/);
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
    press(view, 'y', { ctrl: true });
    expect(plain(textOf(store))).toMatch(/ um dois$/);
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
    // botão Desfazer da barra de Acesso Rápido (mesmo caminho: registry.run → flush → undo)
    const reg = createRegistry();
    expect(reg.run('edit.undo', env)).toBe(true);
    expect(reg.run('edit.undo', env)).toBe(true);
    expect(textOf(store)).toBe(original);
    expect(editorBody(session, original)).toEqual(normalizeRuns(original));
    expect(activeTextSession(store)).toBe(session);
  });

  it('ressincroniza com mudança de FORA (Substituir em todos os slides) e mantém o cursor', () => {
    const { store, view, session } = open({ start: { mode: 'end' } });
    const t = textOf(store);
    const replaced: TextBody = {
      ...t,
      paragraphs: t.paragraphs.map((p) => ({
        ...p,
        runs: p.runs.map((r) => ({ ...r, text: r.text.replace('teste', 'TESTE') })),
      })),
    };
    store.getState().dispatch(setTextBody, { slide: SLIDE, id: BOX, text: replaced });
    expect(view.state.doc.textContent).toContain('TESTE');
    expect(session.pending).toBe(false);
    expect(view.state.selection.from).toBe(view.state.doc.content.size - 1); // ainda no fim
    // nada a despachar de volta
    store.getState().flushPending();
    expect(store.getState().history.past).toHaveLength(1);
  });

  it('Substituir Tudo do painel (replaceAll REAL do E04) descarrega a digitação pendente ANTES da troca (W5)', () => {
    const { store, view, session, env } = open({ start: { mode: 'end' } });
    type(view, ' teste extra'); // pendente (ainda não despachado), SEM blur
    expect(session.pending).toBe(true);
    setFindState(store, { query: 'teste', replacement: 'PROVA' });
    // o replaceAll chama flushPending antes do dispatch (pedido do E09 ao E04, aplicado pelo arquiteto na W5)
    expect(replaceAll(env)).toBe(2);
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Editar texto', 'Substituir tudo']);
    expect(session.pending).toBe(false);
    expect(view.state.doc.textContent).toBe('Ana: Isto é uma fala de PROVA.Segunda linha. PROVA extra');
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
  });

  it('troca de FORA despachada direto (sem flush) com digitação pendente: nada se perde (rebase)', () => {
    const { store, view, session } = open({ start: { mode: 'end' } });
    const original = textOf(store);
    type(view, ' teste extra'); // pendente (ainda não despachado)
    expect(session.pending).toBe(true);
    // um despacho DIRETO, sem flushPending (o pior caso — ex. um atalho futuro sem blur antes)
    const report = { replaced: 0, slides: 0 };
    store.getState().dispatch(replaceText, { query: 'teste', replacement: 'PROVA', report });
    expect(report.replaced).toBe(1); // só o "teste" do documento (o digitado ainda não estava lá)
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Substituir tudo']);
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de PROVA.\nSegunda linha.');
    // a digitação foi reaplicada por cima da troca e continua PENDENTE (o editor mostra as duas)
    expect(view.state.doc.textContent).toBe('Ana: Isto é uma fala de PROVA.Segunda linha. teste extra');
    expect(session.pending).toBe(true);
    expect(view.state.selection.from).toBe(view.state.doc.content.size - 1); // cursor no fim do digitado
    store.getState().flushPending();
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de PROVA.\nSegunda linha. teste extra');
    expect(store.getState().history.past).toHaveLength(2);
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
    // o trecho digitado mantém o estilo do cursor (branco)
    expect(textOf(store).paragraphs[0]!.runs.at(-1)).toMatchObject({
      text: expect.stringContaining('teste extra'),
      color: '#FFFFFF',
    });
    // desfazer: tira a digitação, depois a troca (o editor acompanha)
    store.getState().undo();
    expect(view.state.doc.textContent).toBe('Ana: Isto é uma fala de PROVA.Segunda linha.');
    store.getState().undo();
    expect(textOf(store)).toBe(original);
    expect(editorBody(session, original)).toEqual(normalizeRuns(original));
    expectValid(store.getState().doc!);
  });

  it('digitação que caiu DENTRO do trecho trocado por fora: o resto fica e a barra avisa (nada em silêncio)', async () => {
    const { store, view, session } = open({ start: { mode: 'end' } });
    // cursor dentro de "teste" (antes do "e" final) e digita lá
    const at = view.state.doc.textContent.indexOf('teste') + 4;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at + 1)));
    type(view, 'X');
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    type(view, ' fim');
    // despacho DIRETO (sem flush): a troca de fora pega o texto do documento por baixo da digitação
    const report = { replaced: 0, slides: 0 };
    store.getState().dispatch(replaceText, { query: 'teste', replacement: 'PROVA', report });
    expect(report.replaced).toBe(1);
    await Promise.resolve();
    expect(view.state.doc.textContent).toBe('Ana: Isto é uma fala de PROVA.Segunda linha. fim');
    expect(session.pending).toBe(true);
    expect(store.getState().messages.at(-1)).toMatchObject({ level: 'warning' });
    store.getState().flushPending();
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de PROVA.\nSegunda linha. fim');
  });

  it('sair do campo (blur — o clique num botão de painel) descarrega a digitação antes do clique', () => {
    const { store, view, session, env } = open({ start: { mode: 'end' } });
    type(view, ' teste extra');
    expect(session.pending).toBe(true);
    view.dom.dispatchEvent(new FocusEvent('blur'));
    expect(session.pending).toBe(false);
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de teste.\nSegunda linha. teste extra');
    // o fluxo real do botão Substituir Tudo: mousedown (blur → flush) e depois o clique
    setFindState(store, { query: 'teste', replacement: 'PROVA' });
    expect(replaceAll(env)).toBe(2);
    expect(store.getState().history.past.map((e) => e.label)).toEqual(['Editar texto', 'Substituir tudo']);
    expect(view.state.doc.textContent).toBe('Ana: Isto é uma fala de PROVA.Segunda linha. PROVA extra');
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
  });

  it('flushPending antes do despacho (o caminho de todo UiCommand): a digitação é entrada própria', () => {
    const { store, view, session } = open({ start: { mode: 'end' } });
    type(view, ' teste extra'); // pendente (ainda não despachado)
    // a interface roda qualquer comando pelo registro → flushPending → o pendente vira entrada própria
    store.getState().flushPending();
    store.getState().dispatch(replaceText, { query: 'teste', replacement: 'PROVA' });
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de PROVA.\nSegunda linha. PROVA extra');
    expect(view.state.doc.textContent).toBe('Ana: Isto é uma fala de PROVA.Segunda linha. PROVA extra');
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
    expect(session.pending).toBe(false);
    // continuar digitando depois da troca grava em cima do texto substituído (nada se perde)
    type(view, '!');
    store.getState().flushPending();
    expect(plain(textOf(store))).toBe('Ana: Isto é uma fala de PROVA.\nSegunda linha. PROVA extra!');
    // desfazer: tira o "!", depois a substituição (o editor acompanha cada passo)
    store.getState().undo();
    store.getState().undo();
    expect(view.state.doc.textContent).toContain('teste extra');
    expect(editorBody(session, textOf(store))).toEqual(normalizeRuns(textOf(store)));
    expectValid(store.getState().doc!);
  });
});

describe('atalhos pelo perfil de teclado', () => {
  it('português: Ctrl+N negrita, Ctrl+S sublinha, Ctrl+E centraliza; Ctrl+B não é do texto (é Salvar)', () => {
    const { store, view } = open({ profile: 'pt' });
    press(view, 'a', { ctrl: true });
    expect(press(view, 'n', { ctrl: true }).defaultPrevented).toBe(true);
    expect(textOf(store).paragraphs[0]!.runs.every((r) => r.bold === true)).toBe(true);
    press(view, 's', { ctrl: true });
    expect(textOf(store).paragraphs[0]!.runs.every((r) => r.underline === 'sng')).toBe(true);
    press(view, 'e', { ctrl: true });
    expect(textOf(store).paragraphs[0]!.align).toBe('ctr');
    expect(press(view, 'b', { ctrl: true }).defaultPrevented).toBe(false);
    expectValid(store.getState().doc!);
  });

  it('inglês: Ctrl+B negrita, Ctrl+U sublinha; Ctrl+N não faz nada no texto', () => {
    const { store, view } = open({ profile: 'en' });
    press(view, 'a', { ctrl: true });
    expect(press(view, 'n', { ctrl: true }).defaultPrevented).toBe(false);
    expect(textOf(store).paragraphs[0]!.runs.some((r) => r.bold !== true)).toBe(true);
    press(view, 'b', { ctrl: true });
    expect(textOf(store).paragraphs[0]!.runs.every((r) => r.bold === true)).toBe(true);
    press(view, 'u', { ctrl: true });
    expect(textOf(store).paragraphs[0]!.runs.every((r) => r.underline === 'sng')).toBe(true);
    press(view, 'l', { ctrl: true });
    expect(textOf(store).paragraphs[0]!.align).toBeUndefined(); // esquerda = padrão (sai do JSON)
  });

  it('Selecionar Tudo no texto pelo perfil (português: Ctrl+T, como o PowerPoint) — as mesmas teclas do object.selectAll', () => {
    const planned = PLANNED_COMMANDS.find((c) => c.id === 'object.selectAll')!;
    for (const profile of ['pt', 'en'] as const) {
      expect([...SELECT_ALL_KEYS[profile]].sort()).toEqual([...keysOf(planned, profile)].sort());
    }
    const pt = open({ profile: 'pt' });
    const all = pt.view.state.doc.content.size - 1;
    expect(press(pt.view, 't', { ctrl: true }).defaultPrevented).toBe(true); // não sobe ao navegador
    expect([pt.view.state.selection.from, pt.view.state.selection.to]).toEqual([1, all]);
    press(pt.view, 'n', { ctrl: true });
    expect(textOf(pt.store).paragraphs[0]!.runs.every((r) => r.bold === true)).toBe(true);
    pt.session.close('other', false);
    // inglês: Ctrl+T não é Selecionar Tudo (fica com o navegador/app); Ctrl+A é
    const en = open({ profile: 'en' });
    expect(press(en.view, 't', { ctrl: true }).defaultPrevented).toBe(false);
    expect(en.view.state.selection.empty).toBe(true);
    expect(press(en.view, 'a', { ctrl: true }).defaultPrevented).toBe(true);
    expect(en.view.state.selection.empty).toBe(false);
  });

  it('Ctrl+Espaço com a forma selecionada SEM edição (atalho do app) limpa a formatação da forma inteira', () => {
    const { store, env, session } = open();
    session.close('other', false);
    store.getState().setView({ editingText: null, focus: 'canvas' });
    expect(textOf(store).paragraphs[0]!.runs.some((r) => r.bold)).toBe(true);
    const e = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, cancelable: true });
    expect(handleShortcut(e, createRegistry(), env)).toBe('ran');
    expect(textOf(store).paragraphs[0]!.runs.some((r) => r.bold)).toBe(false);
    expect(store.getState().undoLabel()).toBe('Limpar Toda a Formatação');
    expectValid(store.getState().doc!);
  });

  it('Ctrl+Enter não quebra (a tecla é da Nova Fala); Enter = parágrafo com as mesmas propriedades; Shift+Enter = quebra', () => {
    const { store, view } = open();
    press(view, 'e', { ctrl: true }); // centraliza o parágrafo
    const size = view.state.doc.content.size;
    const e = press(view, 'Enter', { ctrl: true });
    expect(e.defaultPrevented).toBe(false); // sobe para o app (speech.newLine, E15)
    expect(view.state.doc.content.size).toBe(size);
    press(view, 'Enter');
    type(view, 'nova');
    press(view, 'Enter', { shift: true });
    type(view, 'linha');
    store.getState().flushPending();
    const ps = textOf(store).paragraphs;
    expect(ps).toHaveLength(2);
    expect(ps[1]!.align).toBe('ctr');
    expect(ps[1]!.runs).toEqual([expect.objectContaining({ text: 'nova\nlinha', color: '#FFFFFF' })]);
    expectValid(store.getState().doc!);
  });

  it('Ctrl+Shift+> / < e Ctrl+Espaço na seleção', () => {
    const { store, view } = open();
    press(view, 'a', { ctrl: true });
    press(view, '>', { ctrl: true, shift: true });
    expect(textOf(store).paragraphs[0]!.runs.map((r) => r.size)).toEqual([24, 24]);
    press(view, '<', { ctrl: true, shift: true });
    press(view, '<', { ctrl: true, shift: true });
    expect(textOf(store).paragraphs[0]!.runs.map((r) => r.size)).toEqual([18, 18]);
    press(view, ' ', { ctrl: true }); // limpar: o "Ana: " perde o negrito
    expect(textOf(store).paragraphs[0]!.runs.some((r) => r.bold)).toBe(false);
  });
});

describe('colar, parágrafo vazio, alvos por faixa', () => {
  it('colar HTML vira texto PURO com o estilo do cursor; linhas viram parágrafos', () => {
    const { store, view } = open();
    const event = {
      clipboardData: {
        getData: (t: string) => (t === 'text/plain' ? 'colado\r\nsegunda' : '<b style="color:red">colado</b>'),
      },
      preventDefault() {},
    } as unknown as ClipboardEvent;
    const handled = view.someProp('handlePaste', (f) => f(view, event, Slice.empty));
    expect(handled).toBe(true);
    store.getState().flushPending();
    const ps = textOf(store).paragraphs;
    expect(ps).toHaveLength(2);
    expect(ps[0]!.runs.at(-1)!.text.endsWith('Segunda linha.colado')).toBe(true);
    expect(ps[0]!.runs.at(-1)).toMatchObject({ color: '#FFFFFF' });
    expect(ps[0]!.runs.at(-1)!.bold).toBeUndefined();
    expect(ps[1]!.runs).toEqual([expect.objectContaining({ text: 'segunda', color: '#FFFFFF' })]);
    expectValid(store.getState().doc!);
  });

  it('digitar num parágrafo vazio usa o endStyle dele; apagar tudo deixa o endStyle', () => {
    const { store } = fixtureStore();
    const t = textOf(store);
    const withEmpty: TextBody = {
      ...t,
      paragraphs: [...t.paragraphs, { runs: [], endStyle: { font: 'Calibri', size: 32, color: '#FF0000' } }],
    };
    store.getState().dispatch(setTextBody, { slide: SLIDE, id: BOX, text: withEmpty });
    const element = document.createElement('div');
    document.body.appendChild(element);
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [BOX] });
    store.getState().setView({ focus: 'canvas', editingText: BOX });
    const s = new TextEditSession({ store, slide: SLIDE, id: BOX, element, start: { mode: 'end' } });
    sessions.push(s);
    type(s.view, 'X');
    store.getState().flushPending();
    expect(textOf(store).paragraphs[1]!.runs).toEqual([{ font: 'Calibri', size: 32, color: '#FF0000', text: 'X' }]);
    // apagar o 1º parágrafo inteiro (sem endStyle) → ele ganha o estilo do texto que estava lá
    const first = s.view.state.doc.child(0);
    s.view.dispatch(s.view.state.tr.delete(1, 1 + first.content.size));
    store.getState().flushPending();
    const p0 = textOf(store).paragraphs[0]!;
    expect(p0.runs).toEqual([]);
    expect(p0.endStyle).toMatchObject({ font: 'Comic Sans MS', size: 20 });
    expectValid(store.getState().doc!);
  });

  it('alvos de animação por parágrafo acompanham a inserção de um parágrafo antes (mesmo comando)', () => {
    const { store } = fixtureStore();
    const t = textOf(store);
    store.getState().dispatch(setTextBody, {
      slide: SLIDE,
      id: BOX,
      text: { ...t, paragraphs: [t.paragraphs[0]!, { runs: [{ ...t.paragraphs[0]!.runs[1]!, text: 'alvo' }] }] },
    });
    // efeito do typewriter da fixture passa a mirar só o 2º parágrafo
    const doc = store.getState().doc!;
    const slide = doc.slides[SLIDE]!;
    const effect = slide.timeline!.main[0]!.effects[0]!;
    const targeted = {
      ...slide.timeline!,
      main: [
        {
          ...slide.timeline!.main[0]!,
          effects: [{ ...effect, target: { object: BOX, paragraphs: [1, 1] as [number, number] } }],
        },
      ],
    };
    (store as unknown as { setState(p: object): void }).setState({
      doc: { ...doc, slides: { ...doc.slides, [SLIDE]: { ...slide, timeline: targeted } } },
    });
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [BOX] });
    store.getState().setView({ focus: 'canvas', editingText: BOX });
    const element = document.createElement('div');
    document.body.appendChild(element);
    const s = new TextEditSession({ store, slide: SLIDE, id: BOX, element, start: { mode: 'end' } });
    sessions.push(s);
    // cursor no início do 1º parágrafo + Enter = parágrafo novo ANTES do alvo
    s.view.dispatch(s.view.state.tr.setSelection(TextSelection.create(s.view.state.doc, 1)));
    press(s.view, 'Enter');
    store.getState().flushPending();
    const tl = store.getState().doc!.slides[SLIDE]!.timeline!;
    expect(tl.main[0]!.effects[0]!.target.paragraphs).toEqual([2, 2]);
    // desfazer volta o texto E o alvo (uma entrada)
    store.getState().undo();
    expect(store.getState().doc!.slides[SLIDE]!.timeline!.main[0]!.effects[0]!.target.paragraphs).toEqual([1, 1]);
  });
});

describe('extensões mínimas e link de trecho', () => {
  it('regra 1: só doc/text/hardBreak + os nós do VNbobo; sem history do ProseMirror, sem marcas do Tiptap', () => {
    const { session, view } = open();
    const names = session.editor.extensionManager.extensions.map((e) => e.name);
    for (const n of ['undoRedo', 'history', 'bold', 'italic', 'strike', 'code', 'textStyle', 'textAlign', 'heading'])
      expect(names).not.toContain(n);
    expect(Object.keys(view.state.schema.marks)).toEqual(['nvRun']);
    expect(Object.keys(view.state.schema.nodes).sort()).toEqual(['doc', 'hardBreak', 'nvField', 'nvParagraph', 'text']);
    // nenhum plugin de história (o ProseMirror marca com a chave `history$`)
    expect(
      view.state.plugins.map((p) => (p as unknown as { key: string }).key).filter((k) => /history/i.test(k)),
    ).toEqual([]);
  });

  it('regra 10: link na SELEÇÃO de texto (um desfazer); o cursor dentro dele mostra o link; texto fora fica sem', () => {
    const { store, view, session } = open();
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 4))); // "Ana"
    const link = { click: [{ do: 'goto' as const, slide: 'demo.s256' }] };
    session.applyRunChange({ kind: 'link', link }, 'Link');
    const runs = textOf(store).paragraphs[0]!.runs;
    expect(runs[0]).toMatchObject({ text: 'Ana', link });
    expect(runs.slice(1).some((r) => r.link)).toBe(false);
    expect(store.getState().undoLabel()).toBe('Link');
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2))); // dentro de "Ana"
    expect(session.formatState().link).toEqual(link);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 8))); // na fala
    expect(session.formatState().link).toBeNull();
    // remover o link da palavra com o cursor nela (como "Remover Link")
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    session.applyRunChange({ kind: 'link', link: null }, 'Remover Link');
    expect(textOf(store).paragraphs[0]!.runs.some((r) => r.link)).toBe(false);
    store.getState().undo();
    expect(textOf(store).paragraphs[0]!.runs[0]).toMatchObject({ text: 'Ana', link });
    expectValid(store.getState().doc!);
  });
});

describe('autoajuste medido no mesmo comando', () => {
  const fake = (fit: TextFit): TextMeasurer => ({ contentHeight: () => 0, fit: () => fit, dispose: () => undefined });

  it('"Redimensionar forma": h medido vai junto no setTextBody (um desfazer)', () => {
    const { store } = fixtureStore();
    const t = textOf(store);
    store.getState().dispatch(setTextBody, { slide: SLIDE, id: BOX, text: { ...t, autofit: 'shape' } });
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [BOX] });
    store.getState().setView({ focus: 'canvas', editingText: BOX });
    const element = document.createElement('div');
    document.body.appendChild(element);
    const s = new TextEditSession({ store, slide: SLIDE, id: BOX, element, measurer: fake({ h: 222 }) });
    sessions.push(s);
    type(s.view, ' mais texto');
    store.getState().flushPending();
    expect((readObject(store.getState().doc!, SLIDE, BOX) as ShapeObject).h).toBe(222);
    store.getState().undo();
    expect((readObject(store.getState().doc!, SLIDE, BOX) as ShapeObject).h).toBe(130);
  });

  it('"Reduzir o texto quando houver excesso": fontScale/lineSpaceReduction medidos gravados', () => {
    const { store } = fixtureStore();
    const t = textOf(store);
    store.getState().dispatch(setTextBody, { slide: SLIDE, id: BOX, text: { ...t, autofit: 'normal' } });
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [BOX] });
    store.getState().setView({ focus: 'canvas', editingText: BOX });
    const element = document.createElement('div');
    document.body.appendChild(element);
    const s = new TextEditSession({
      store,
      slide: SLIDE,
      id: BOX,
      element,
      measurer: fake({ fontScale: 0.85, lineSpaceReduction: 0.1 }),
    });
    sessions.push(s);
    type(s.view, ' '.padEnd(240, 'x'));
    store.getState().flushPending();
    expect(textOf(store)).toMatchObject({ autofit: 'normal', fontScale: 0.85, lineSpaceReduction: 0.1 });
    expect((s.view.dom as HTMLElement).style.getPropertyValue('--nv-fs')).toBe('0.85');
  });
});

describe('começar e sair', () => {
  it('F2 = tudo selecionado; digitar por cima substitui; Esc sai e grava', () => {
    const { store, view, session } = open({ start: { mode: 'replace', text: 'N' } });
    type(view, 'ovo');
    expect(store.getState().doc!.slides[SLIDE]).toBeDefined();
    press(view, 'Escape');
    expect(session.isClosed).toBe(true);
    expect(store.getState().view.editingText).toBeNull();
    expect(plain(textOf(store))).toBe('Novo');
    expect(textOf(store).paragraphs[0]!.runs[0]).toMatchObject({ bold: true, color: '#00B0F0' }); // estilo do início
    expect(activeTextSession(store)).toBeNull();
    expect(store.getState().selection.objects).toEqual([BOX]);
  });

  it('trocar a seleção encerra a edição (com o pendente gravado)', async () => {
    const { store, view, session } = open();
    type(view, '!');
    store.getState().select({ objects: [] });
    await Promise.resolve();
    expect(session.isClosed).toBe(true);
    expect(plain(textOf(store)).endsWith('!')).toBe(true);
  });

  it('seleção com MAIS objetos (Selecionar Tudo da faixa, Ctrl+clique) encerra a edição — nada de estado misto', async () => {
    const { store, view, session } = open();
    type(view, '?');
    store.getState().select({ objects: [BOX, 'demo.s257/9'] });
    await Promise.resolve();
    expect(session.isClosed).toBe(true);
    expect(store.getState().view.editingText).toBeNull();
    expect(activeTextSession(store)).toBeNull();
    expect(store.getState().selection.objects).toEqual([BOX, 'demo.s257/9']);
    expect(plain(textOf(store)).endsWith('?')).toBe(true);
  });

  it('selectAll() da sessão ativa (para o Selecionar Tudo da faixa agir no texto, como o PowerPoint)', () => {
    const { store, view } = open();
    expect(view.state.selection.empty).toBe(true);
    expect(activeTextSession(store)!.selectAll()).toBe(true);
    expect([view.state.selection.from, view.state.selection.to]).toEqual([1, view.state.doc.content.size - 1]);
    expect(store.getState().view.editingText).toBe(BOX);
  });

  it('Esc sai no 1º toque mesmo com a dica de um botão da faixa segurando o Esc na captura do documento', () => {
    // o Tooltip do Fluent (mouse parado sobre Negrito/Desfazer) faz preventDefault no Esc na captura
    // do `document`; o ProseMirror ignora tecla já tratada — a sessão escuta na captura da JANELA
    const tooltip = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') e.preventDefault();
    };
    document.addEventListener('keydown', tooltip, { capture: true });
    try {
      const { store, view, session } = open();
      type(view, ' tchau');
      const e = press(view, 'Escape');
      expect(e.defaultPrevented).toBe(true);
      expect(session.isClosed).toBe(true);
      expect(store.getState().view.editingText).toBeNull();
      expect(plain(textOf(store)).endsWith(' tchau')).toBe(true);
      expect(store.getState().selection.objects).toEqual([BOX]);
    } finally {
      document.removeEventListener('keydown', tooltip, { capture: true });
    }
  });

  it('Esc FORA do texto (outro campo) não encerra a edição; Esc durante composição (IME) também não', () => {
    const { view, session } = open();
    const other = document.createElement('input');
    document.body.appendChild(other);
    other.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(session.isClosed).toBe(false);
    view.dom.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true, cancelable: true }),
    );
    expect(session.isClosed).toBe(false);
  });

  it('forma SEM texto: o texto novo nasce centralizado e a substituta livre entra no projeto', () => {
    const { store } = fixtureStore();
    const id = 'demo.s257/9'; // "Forma livre" sem texto
    store.getState().select({ slide: SLIDE, slides: [SLIDE], objects: [id] });
    store.getState().setView({ focus: 'canvas', editingText: id });
    const element = document.createElement('div');
    document.body.appendChild(element);
    const s = new TextEditSession({ store, slide: SLIDE, id, element });
    sessions.push(s);
    s.close(); // sair sem digitar: nada gravado
    expect(store.getState().history.past).toHaveLength(0);
    store.getState().setView({ editingText: id });
    const s2 = new TextEditSession({ store, slide: SLIDE, id, element });
    sessions.push(s2);
    type(s2.view, 'Oi');
    s2.close();
    const o = readObject(store.getState().doc!, SLIDE, id) as ShapeObject;
    expect(o.text!.paragraphs[0]).toMatchObject({ align: 'ctr', runs: [{ text: 'Oi', font: 'Calibri', size: 18 }] });
    expect(store.getState().doc!.project.fonts.substitutions['Calibri']).toBeDefined();
    expectValid(store.getState().doc!);
  });
});
