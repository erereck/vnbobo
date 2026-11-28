/**
 * E15 — aba Fala, Falante e Personagens em happy-dom, sobre o modelo "Novela visual" da FALA V0 (sintético; o
 * construtor `novelaVisual` — a pasta do Novo projeto é a camada de VN desde a V03, e as falas novas da Nova Fala
 * são VINCULADAS: a Fala v0 irmã com a caixa por `overrides.text`):
 *
 * 1. **20 falas de 2 personagens CONTANDO as ações de interface** (critério do PLANO_F4 E15): um
 *    contador na CAPTURA da janela soma cada tecla de comando (Enter, Ctrl+…) e cada clique; o texto
 *    digitado é conteúdo (não conta). Cada fala: ≤ 1 ação com o MESMO falante da anterior, ≤ 2 na
 *    TROCA. No fim, as 20 falas estão em ordem, com o texto, o nome e as cores certas, e o projeto
 *    passa no formato, na integridade e no verificador.
 * 2. **A aba não perde texto** ao trocar de slide, desfazer (pela barra) ou gravar (`saveSnapshot`) —
 *    protocolo de edição pendente — e Ctrl+Z/Ctrl+Y DENTRO da aba usam a pilha do editor.
 * 3. **O app inteiro** (o "Novela visual" do Novo projeto, na camada de VN): a aba "Fala" ao lado das
 *    Anotações, Ctrl+Enter com o foco no palco cria a fala VINCULADA e leva o cursor à aba, Ctrl+2 no palco troca
 *    o falante (só `line.speaker`), Ctrl+Enter DENTRO do texto em edição no palco (a tecla com `keyCode` 13, como
 *    o navegador entrega — a sessão de texto a roteia ao registro desde a V03, pedido E15 (3)), o controle
 *    Falante ▾ da faixa e a janela Personagens (modal pelo store; novo personagem; Ctrl+3 passa a valer).
 */
import { FluentProvider } from '@fluentui/react-components';
import type { ShapeObject, TextBody } from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { hasBlockingIssues, verifyProject } from '@vnbobo/verify';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../src/app/App.tsx';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { vnboboTheme } from '../src/app/theme.ts';
import { currentSpeakerOf, speechPartsOf } from '../src/doc/commands/speech.ts';
import { createDoc, orderedSlideIds, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { templateFiles } from '../src/io/templates.ts';
import { bodyPlainText } from '../src/speech/plain.ts';
import { SpeechPane } from '../src/speech/SpeechPane.tsx';
import { activeTextSession } from '../src/text/active.ts';
import type { TextEditSession } from '../src/text/session.ts';
import { novelaVisual } from '../templates/projects.ts';
import { docProblems } from './doc-fixture.ts';
import { f5Problems } from './doc-link-support.ts';
import { fakeClock, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
afterEach(() => cleanup());

/**
 * Janelas do Fluent animam ao fechar; desmontar no meio CANCELA a animação — no navegador a promessa
 * `finished` cancelada nasce "tratada", no happy-dom não (o mesmo contorno de `publish-app.test.tsx`).
 */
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

/** O "Novela visual" da Fala v0 (o construtor). */
function templateDoc(): EditorDoc {
  const { project, sections } = novelaVisual();
  return createDoc(project, sections);
}

function paneStore(): { store: EditorStore; env: EditorEnv; clock: ReturnType<typeof fakeClock> } {
  const clock = fakeClock();
  const store = createEditorStore({ now: clock.now, newUlid: seqUlid(), idle: null });
  store.getState().open(templateDoc(), 'novela (teste)');
  return { store, env: { store, source: null, assets: null }, clock };
}

function renderPane(env: EditorEnv) {
  return render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <SpeechPane />
      </EditorEnvProvider>
    </FluentProvider>,
  );
}

const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta']);

/**
 * Conta as AÇÕES de interface (o critério do PLANO_F4): tecla de comando = Enter, Esc, Tab, teclas
 * de função ou qualquer tecla com Ctrl/Alt (Shift+letra é texto; o modificador sozinho não conta);
 * clique = `click`. Digitar o texto da fala é conteúdo — não conta.
 */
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

/** Digitar o texto da fala (conteúdo: um `input` por fala, como o navegador entrega a digitação). */
function typeLine(field: HTMLTextAreaElement, text: string): void {
  fireEvent.change(field, { target: { value: field.value + text } });
}

const textOf = (doc: EditorDoc, slide: string): string => {
  const box = speechPartsOf(doc, slide).dialogue[0];
  return box ? bodyPlainText((readObject(doc, slide, box) as ShapeObject).text as TextBody) : '';
};

/** As 20 falas do roteiro: quem fala (Ana = Ctrl+1, Beto = Ctrl+2). */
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

describe('aba Fala (componente)', { timeout: 180_000 }, () => {
  it('20 falas de 2 personagens: ≤ 1 ação por fala do mesmo falante e ≤ 2 na troca (contadas)', () => {
    const { store, env } = paneStore();
    const original = store.getState().doc!;
    // começa na última fala do modelo (Beto); a aba já está na tela e o cursor nela (preparação)
    act(() => store.getState().select({ slide: 'cap1.s3', slides: ['cap1.s3'] }));
    renderPane(env);
    const field = screen.getByTestId('speech-text') as HTMLTextAreaElement;
    expect(field.value).toBe(textOf(original, 'cap1.s3'));
    field.focus();
    const counter = actionCounter();
    const perLine: { speaker: string; changed: boolean; actions: number }[] = [];
    let previous: 'ana' | 'beto' = 'beto';
    const t0 = performance.now();
    SCRIPT.forEach((who, i) => {
      const before = counter.count();
      // Enter = Nova Fala (a fala nova nasce com o falante da anterior)
      act(() => void fireEvent.keyDown(field, { key: 'Enter' }));
      if (who !== previous) act(() => void fireEvent.keyDown(field, { key: who === 'ana' ? '1' : '2', ctrlKey: true }));
      // o cursor continua na aba, na fala nova e vazia
      expect(document.activeElement).toBe(field);
      expect(field.value).toBe('');
      act(() => typeLine(field, `Fala ${i + 1} de ${who === 'ana' ? 'Ana' : 'Beto'}.`));
      perLine.push({ speaker: who, changed: who !== previous, actions: counter.count() - before });
      previous = who;
    });
    // a última fala vai para o documento ao sair do campo (edição pendente)
    act(() => void fireEvent.blur(field));
    const ms = performance.now() - t0;
    counter.dispose();

    const same = perLine.filter((l) => !l.changed);
    const swap = perLine.filter((l) => l.changed);
    console.log(
      `[E15] 20 falas (${same.length} do mesmo falante, ${swap.length} trocas): ações por fala ` +
        `${perLine.map((l) => l.actions).join(' ')} — máx. ${Math.max(...same.map((l) => l.actions))} (mesmo) / ` +
        `${Math.max(...swap.map((l) => l.actions))} (troca); ${ms.toFixed(0)} ms`,
    );
    expect(same.length).toBeGreaterThan(0);
    expect(swap.length).toBeGreaterThan(0);
    expect(same.every((l) => l.actions <= 1)).toBe(true);
    expect(swap.every((l) => l.actions <= 2)).toBe(true);

    // o documento: as 20 falas logo depois da 2ª fala do modelo, na ordem, com texto e falante
    const doc = store.getState().doc!;
    const order = orderedSlideIds(doc.project);
    const lines = order.slice(order.indexOf('cap1.s3') + 1, order.indexOf('cap1.s3') + 21);
    expect(order[order.indexOf('cap1.s3') + 21]).toBe('cap1.s4');
    lines.forEach((id, i) => {
      const who = SCRIPT[i] as 'ana' | 'beto';
      const ch = doc.project.characters.find((c) => c.id === who)!;
      expect(textOf(doc, id)).toBe(`Fala ${i + 1} de ${ch.name}.`);
      expect(currentSpeakerOf(doc, id)?.id).toBe(who);
      const parts = speechPartsOf(doc, id);
      const label = readObject(doc, id, parts.speaker[0]!) as ShapeObject;
      expect(bodyPlainText(label.text)).toBe(ch.name);
      expect(label.fill).toEqual({ type: 'solid', color: ch.color });
      expect((readObject(doc, id, parts.dialogue[0]!) as ShapeObject).line?.fill).toEqual({
        type: 'solid',
        color: ch.color,
      });
      expect((readObject(doc, id, parts.advance[0]!) as ShapeObject).fill).toEqual({ type: 'solid', color: ch.color });
      // (a Nova Fala da Fala v0 grava a fala VINCULADA desde a V03: irmã da mesma base, a caixa por sobrescrita)
      expect(doc.slides[id]?.inherits).toBeTruthy();
    });
    expect(f5Problems(doc)).toEqual([]);
    const files = new Set(['project.json', ...doc.project.chapters.flatMap((c) => c.sections.map((s) => s.file))]);
    const report = verifyProject(doc.project, sectionFiles(doc), { files, freeFontFamilies: Object.keys(WEB_FONTS) });
    expect(report.issues.filter((i) => i.severity === 'error').map((i) => i.code)).toEqual([]);
    expect(hasBlockingIssues(report)).toBe(false);
    // desfazer TUDO volta ao modelo (uma pilha só: texto, Nova Fala e Falante)
    act(() => {
      while (store.getState().canUndo()) store.getState().undo();
    });
    expect(store.getState().doc).toEqual(original);
  });

  it('não perde texto ao trocar de slide, desfazer pela barra ou gravar; Ctrl+Z/Ctrl+Y na aba = pilha do editor', () => {
    const { store, env, clock } = paneStore();
    act(() => store.getState().select({ slide: 'cap1.s2', slides: ['cap1.s2'] }));
    renderPane(env);
    const field = screen.getByTestId('speech-text') as HTMLTextAreaElement;
    const first = textOf(store.getState().doc!, 'cap1.s2');
    // 1. trocar de slide ANTES dos 500 ms: o digitado vai para o slide certo
    act(() => void fireEvent.change(field, { target: { value: 'Trocado antes de sair.' } }));
    act(() => store.getState().select({ slide: 'cap1.s3', slides: ['cap1.s3'] }));
    expect(textOf(store.getState().doc!, 'cap1.s2')).toBe('Trocado antes de sair.');
    expect(field.value).toBe(textOf(store.getState().doc!, 'cap1.s3'));
    // 2. gravar com digitação pendente: o instantâneo tem o texto
    act(() => void fireEvent.change(field, { target: { value: 'Gravado.' } }));
    const snap = store.getState().saveSnapshot()!;
    expect(textOf(snap.doc, 'cap1.s3')).toBe('Gravado.');
    // 3. desfazer pela barra com digitação pendente: o digitado vira entrada e é ELA que sai (refazer devolve);
    // digitação seguida (dentro de 1 s) seria UMA entrada com a anterior (coalescência `text:<id>`)
    clock.advance(2000);
    act(() => void fireEvent.change(field, { target: { value: 'Gravado. E mais.' } }));
    act(() => void store.getState().undo());
    expect(field.value).toBe('Gravado.');
    act(() => void store.getState().redo());
    expect(field.value).toBe('Gravado. E mais.');
    // 4. Ctrl+Z / Ctrl+Y DENTRO da aba = desfazer/refazer do editor
    act(() => void fireEvent.keyDown(field, { key: 'z', ctrlKey: true }));
    expect(textOf(store.getState().doc!, 'cap1.s3')).toBe('Gravado.');
    expect(field.value).toBe('Gravado.');
    act(() => void fireEvent.keyDown(field, { key: 'y', ctrlKey: true }));
    expect(field.value).toBe('Gravado. E mais.');
    // 5. Shift+Enter = quebra na MESMA fala (o navegador insere; nada de Nova Fala)
    const slides = orderedSlideIds(store.getState().doc!.project).length;
    act(() => void fireEvent.keyDown(field, { key: 'Enter', shiftKey: true }));
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(slides);
    act(() => void fireEvent.change(field, { target: { value: 'Linha 1\nLinha 2' } }));
    act(() => void fireEvent.blur(field));
    const box = speechPartsOf(store.getState().doc!, 'cap1.s3').dialogue[0]!;
    const body = (readObject(store.getState().doc!, 'cap1.s3', box) as ShapeObject).text!;
    expect(body.paragraphs).toHaveLength(1);
    expect(body.paragraphs[0]!.runs.map((r) => r.text).join('')).toBe('Linha 1\nLinha 2');
    expect(textOf(store.getState().doc!, 'cap1.s2')).not.toBe(first);
    expect(docProblems(store.getState().doc!)).toEqual([]);
  });

  it('slide sem caixa de fala: aviso + "Marcar a forma selecionada como Caixa de Fala"', () => {
    const { store, env } = paneStore();
    act(() => store.getState().select({ slide: 'cap1.s4', slides: ['cap1.s4'] }));
    renderPane(env);
    expect(screen.getByText('Este slide não tem caixa de fala.')).toBeTruthy();
    expect(screen.queryByTestId('speech-text')).toBeNull();
    // a abertura tem o título numa forma com texto: marcá-la faz a aba editar o texto dela
    act(() => store.getState().select({ slide: 'cap1.s1', slides: ['cap1.s1'] }));
    const title = 'cap1.s1/2';
    act(() => store.getState().select({ objects: [title] }));
    act(() => void fireEvent.click(screen.getByTestId('speech-mark-dialogue')));
    expect(speechPartsOf(store.getState().doc!, 'cap1.s1').dialogue).toEqual([title]);
    expect((screen.getByTestId('speech-text') as HTMLTextAreaElement).value).toBe('Minha novela');
  });
});

// ---------------------------------------------------------------------------
// O app inteiro
// ---------------------------------------------------------------------------

/** Montar o app com o Fluent sob a carga do portão (outros agentes) leva 25–50 s (medido pelo E09). */
const OPEN_TIMEOUT_MS = 90_000;
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

describe('Fala no app inteiro', { timeout: 240_000 }, () => {
  it('aba "Fala" ao lado das Anotações; Ctrl+Enter e Ctrl+2 no palco; Falante ▾; Personagens', async () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    let opened = false;
    const source = createMemorySource({
      key: 'novela',
      label: 'novela (teste)',
      files: templateFiles('novela-visual'),
    });
    render(<App store={store} initial={{ source }} fetcher={noProjects} onOpened={() => (opened = true)} />);
    await waitFor(() => expect(opened).toBe(true), { timeout: OPEN_TIMEOUT_MS });
    await screen.findByTestId('editor-shell', {}, { timeout: OPEN_TIMEOUT_MS });
    // a área inferior tem as duas abas
    const tab = await screen.findByRole('tab', { name: 'Fala' });
    expect(screen.getByRole('tab', { name: 'Anotações' })).toBeTruthy();
    act(() => {
      store.getState().select({ slide: 'cap1.s2', slides: ['cap1.s2'], objects: [] });
      store.getState().setView({ focus: 'canvas' });
    });
    // Ctrl+Enter com o foco no palco: Nova Fala + a aba Fala aparece com o cursor nela
    const before = orderedSlideIds(store.getState().doc!.project).length;
    act(() => void fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true }));
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(before + 1);
    const line = store.getState().selection.slide!;
    expect(line).not.toBe('cap1.s2');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('speech-text')));
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(currentSpeakerOf(store.getState().doc!, line)?.id).toBe('ana');
    // Ctrl+2 com o foco no palco (sem campo de texto em foco) troca o falante
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    act(() => void fireEvent.keyDown(window, { key: '2', ctrlKey: true }));
    expect(currentSpeakerOf(store.getState().doc!, line)?.id).toBe('beto');
    // a camada de VN: a fala é DADO do slide (só `line.speaker` mudou) e o slide é vinculado
    expect(store.getState().doc!.slides[line]?.line?.speaker).toBe('beto');
    expect(store.getState().doc!.slides[line]?.inherits).toBeTruthy();
    // DENTRO do texto em edição no palco (Tiptap do E09): o ProseMirror faz `preventDefault` em TODO
    // Enter (`captureKeyDown`, pelo `keyCode` 13 — sem ele o evento sintético não passava por lá e o
    // teste antigo dava falso positivo); a sessão de texto roteia o Ctrl+Enter ao REGISTRO (pedido E15 (3),
    // V03 — antes era a captura `stage-keys.overlay.tsx`): o digitado entra na fala e a Nova Fala nasce depois
    const box = speechPartsOf(store.getState().doc!, line).dialogue[0]!;
    act(() => {
      store.getState().select({ objects: [box] });
      store.getState().setView({ focus: 'canvas' });
    });
    act(() => void fireEvent.keyDown(window, { key: 'F2' }));
    await waitFor(() => expect(activeTextSession(store)).not.toBeNull());
    const session = activeTextSession(store) as TextEditSession;
    act(() => session.view.dispatch(session.view.state.tr.insertText('Escrita no palco.')));
    const editorEl = screen.getByTestId('slide-canvas').querySelector('.nv-text-editor') as HTMLElement;
    act(() => editorEl.focus());
    const count = orderedSlideIds(store.getState().doc!.project).length;
    // a tecla como o navegador entrega (com `keyCode`): o caminho do ProseMirror que engolia a tecla
    const ctrlEnter = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, ctrlKey: true };
    act(() => void fireEvent.keyDown(editorEl, ctrlEnter));
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(count + 1);
    expect(textOf(store.getState().doc!, line)).toBe('Escrita no palco.');
    const fromCanvas = store.getState().selection.slide!;
    expect(orderedSlideIds(store.getState().doc!.project).indexOf(fromCanvas)).toBe(
      orderedSlideIds(store.getState().doc!.project).indexOf(line) + 1,
    );
    expect(textOf(store.getState().doc!, fromCanvas)).toBe('');
    await waitFor(() => expect(activeTextSession(store)).toBeNull());
    // o controle Falante ▾ da faixa (aba Jogo) é o real
    act(() => store.getState().setView({ ribbonTab: 'game' }));
    const control = await screen.findByRole('button', { name: 'Falante' });
    expect(control.getAttribute('data-control')).toBe('speech.speaker');
    // Personagens: janela modal pelo store; personagem novo → Ctrl+3 passa a valer
    act(() => void fireEvent.click(screen.getAllByTestId('speech-characters')[0]!));
    await screen.findByTestId('characters-dialog');
    expect(store.getState().view.modals.some((m) => m.startsWith('speech.characters#'))).toBe(true);
    act(() => void fireEvent.click(screen.getByTestId('character-add')));
    expect(store.getState().doc!.project.characters).toHaveLength(3);
    const novo = store.getState().doc!.project.characters[2]!;
    const name = screen.getByTestId(`character-name-${novo.id}`) as HTMLInputElement;
    act(() => void fireEvent.change(name, { target: { value: 'Carla' } }));
    act(() => void fireEvent.click(screen.getByTestId('characters-close')));
    await waitFor(() => expect(screen.queryByTestId('characters-dialog')).toBeNull());
    expect(store.getState().view.modals).toEqual([]);
    expect(store.getState().doc!.project.characters[2]!.name).toBe('Carla');
    // Ctrl+3 (o personagem novo) na fala ativa — a criada pelo Ctrl+Enter no texto do palco
    act(() => (document.activeElement as HTMLElement | null)?.blur());
    act(() => void fireEvent.keyDown(window, { key: '3', ctrlKey: true }));
    const doc = store.getState().doc!;
    expect(currentSpeakerOf(doc, fromCanvas)?.name).toBe('Carla');
    expect(currentSpeakerOf(doc, line)?.id).toBe('beto');
    expect(doc.slides[fromCanvas]?.line?.speaker).toBe(doc.project.characters[2]!.id);
    expect(f5Problems(doc)).toEqual([]);
  });
});
