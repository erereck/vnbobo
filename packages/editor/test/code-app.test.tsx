/**
 * L10 — a guia Desenvolvedor no APP INTEIRO (happy-dom, fixture SINTÉTICA `logic`, que tem o minigame de script
 * `heli`): pela INTERFACE, como o Erick faria (o store só para conferir):
 *
 * - (g) projeto RECEBIDO com script: "Este projeto tem scripts" aparece UMA vez; a resposta fica no navegador;
 *   sem confiança o Editor de Scripts só LÊ (Salvar desligado, aviso com "Confiar neste projeto");
 * - **Alt+F11** abre o Editor de Scripts (CodeMirror no bloco preguiçoso) com os Arquivos, a Ajuda e Problemas;
 * - digitar `ctx.go.next()` mostra o lint pt-BR em Problemas; **Ctrl+S** grava o texto no projeto;
 * - **Novo Script ▾ › Minigame (módulo)** → nome → Criar: o arquivo e o módulo, a janela no arquivo novo;
 * - **Usar neste slide**: as peças no slide e o Minigame deste slide aberto (Configurações de Ação, modo Slide);
 * - (m) "Executar macro:" (L06) lista `arquivo.função` com os parâmetros tipados das exportações (`code/exports.ts`);
 * - o RASCUNHO nunca some: Fechar, F5 com o foco no código (Jogar) e, com a prévia aberta, o Alt+F11 que esconde a
 *   janela encaixada e o Fechar dela — o texto entra no documento (sujo) e volta ao reabrir.
 */
import type { AudioContextLike, GameScheduler } from '@vnbobo/runtime';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EditorView } from '@codemirror/view';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App.tsx';
import { actionsExt } from '../src/actions/view.ts';
import { setScriptsFetch } from '../src/code/client.ts';
import { projectTrustKey, setTrust, setTrustStorage, type TrustStorage } from '../src/code/trust.ts';
import { codeExt } from '../src/code/view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { createMemorySource } from '../src/io/memory-source.ts';
import { macrosOf } from '../src/logic/macros.ts';
import { PREVIEW_TEST_DEPS } from '../src/preview/session.ts';
import { closePreview } from '../src/preview/view.ts';
import { LOGIC_DIR, logicFiles } from './logic-support.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
vi.setConfig({ testTimeout: 180_000 });

const noServer: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

beforeAll(() => {
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
  // o CodeMirror mede o texto: o happy-dom não tem `getClientRects` em `Range`
  const proto = (globalThis as unknown as { Range?: { prototype: Record<string, unknown> } }).Range?.prototype;
  if (proto && !proto['getClientRects']) proto['getClientRects'] = () => [];
  if (proto && !proto['getBoundingClientRect'])
    proto['getBoundingClientRect'] = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 });
});

let memory: Map<string, string>;
beforeEach(() => {
  memory = new Map();
  const s: TrustStorage = { getItem: (k) => memory.get(k) ?? null, setItem: (k, v) => void memory.set(k, v) };
  setTrustStorage(s);
  // sem servidor local: a rota dos scripts não responde (status = null)
  setScriptsFetch(async () => new Response('', { status: 404 }));
});

afterEach(() => {
  cleanup();
  setScriptsFetch(null);
  setTrustStorage(null);
  PREVIEW_TEST_DEPS.current = null;
});

/** A prévia no happy-dom: relógio parado (só anda à mão) e áudio falso. */
function quietPreview(): void {
  const scheduler: GameScheduler = { now: () => 0, frame: () => ({ cancel: () => undefined }) };
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  const audioContext = (): AudioContextLike => {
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
  };
  PREVIEW_TEST_DEPS.current = { scheduler, skipTransitions: true, audioContext, readyTimeoutMs: 20, seed: 'teste' };
}

function logicSource() {
  const { project } = logicFiles();
  const files: Record<string, string> = { 'project.json': readFileSync(join(LOGIC_DIR, 'project.json'), 'utf8') };
  for (const c of project.chapters)
    for (const s of c.sections) files[s.file] = readFileSync(join(LOGIC_DIR, s.file), 'utf8');
  for (const t of project.tables) files[t.file] = readFileSync(join(LOGIC_DIR, t.file), 'utf8');
  files['scripts/heli.ts'] = readFileSync(join(LOGIC_DIR, 'scripts', 'heli.ts'), 'utf8');
  const binary = new Map<string, Uint8Array>([
    ['assets/b0bddbff73a4d537.png', new Uint8Array(readFileSync(join(LOGIC_DIR, 'assets', 'b0bddbff73a4d537.png')))],
  ]);
  return createMemorySource({ key: 'logic', label: 'logic (teste)', files, binary });
}

async function openApp(source = logicSource()): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(<App store={store} initial={{ source }} fetcher={noServer} onOpened={() => (opened = true)} />);
  await waitFor(() => expect(opened).toBe(true));
  await screen.findByTestId('editor-shell');
  return store;
}

const click = (el: Element): void => act(() => void fireEvent.click(el));
const key = (k: Partial<KeyboardEventInit> & { key: string }, target: Window | Element = window) =>
  act(() => void fireEvent.keyDown(target, k));

/** A vista do CodeMirror da janela (para "digitar" como o teclado faria). */
function cmView(): EditorView {
  const el = document.querySelector('[data-testid="code-surface"] .cm-editor') as HTMLElement | null;
  expect(el).toBeTruthy();
  const v = EditorView.findFromDOM(el!);
  expect(v).toBeTruthy();
  return v!;
}

describe('guia Desenvolvedor no app (L10)', () => {
  it('(g) a pergunta aparece UMA vez, quando os scripts importam; sem confiança o Editor de Scripts só lê', async () => {
    const store = await openApp();
    // abrir o projeto NÃO pergunta (nada de janela modal para quem só edita slides)
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId('code-trust')).toBeNull();
    // abrir o Editor de Scripts pergunta
    key({ key: 'F11', altKey: true });
    const dialog = await screen.findByTestId('code-trust');
    expect(await within(dialog).findByText('Este projeto tem scripts')).toBeTruthy();
    // W16 (fechamento; achado da tarefa D, 1 vez em 3 portões do editor sob carga): o Tabster do Fluent no happy-dom
    // às vezes deixa a PRÓPRIA superfície do diálogo com `aria-hidden="true"` (o modalizador de uma instância velha —
    // "Keyborg instance … disposed incorrectly" no log) por mais que os 30 s da espera; o botão está lá e o clique não
    // depende disso (no Edge, o diálogo é acessível: roteiros da L10). Mesma regra do `w16-publish-start.test.tsx`
    click(await within(dialog).findByRole('button', { name: 'Não confiar (só ler)', hidden: true }));
    await waitFor(() => expect(screen.queryByTestId('code-trust')).toBeNull());
    expect([...memory.values()].join()).toMatch(/distrusted/);
    // o Editor de Scripts abre só para LER
    const win = await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    expect(within(win).getByText(/não tem a sua confiança/)).toBeTruthy();
    expect((within(win).getByRole('button', { name: 'Salvar' }) as HTMLButtonElement).disabled).toBe(true);
    await waitFor(() => expect(cmView().state.readOnly).toBe(true));
    cleanup();
    // reabrir o MESMO projeto e o Editor de Scripts: a pergunta não volta
    await openApp();
    key({ key: 'F11', altKey: true });
    await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByTestId('code-trust')).toBeNull();
    void store;
  });

  it('Alt+F11, lint pt-BR em Problemas, Ctrl+S grava; Novo Script › Minigame; Usar neste slide', async () => {
    const store = await openApp();
    // a pergunta pela interface é o caso (g) acima; aqui o projeto já tem a confiança deste navegador (o Tabster do
    // Fluent guarda o "modal" do caso anterior entre os casos do mesmo arquivo no happy-dom)
    act(() => setTrust(projectTrustKey(store)!, 'trusted'));
    key({ key: 'F11', altKey: true });
    const win = await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    expect(screen.queryByTestId('code-trust')).toBeNull();
    expect(codeExt(store.getState().view).open).toBe(true);
    // Arquivos, Ajuda e o código
    const files = await within(win).findByRole('navigation', { name: 'Arquivos' });
    expect(await within(files).findByText('heli.ts')).toBeTruthy();
    expect(within(win).getByRole('complementary', { name: 'Ajuda da API' })).toBeTruthy();
    await waitFor(() => expect(cmView().state.doc.toString()).toMatch(/export default/));
    // "digita" a navegação do VBA: o lint pt-BR aparece em Problemas
    const v = cmView();
    act(() => v.dispatch({ changes: { from: v.state.doc.length, insert: '\nctx.go.next();\n' } }));
    const problems = await screen.findByTestId('code-problems');
    await waitFor(() => expect(within(problems).getByText(/scripts não navegam/)).toBeTruthy());
    // Ctrl+S (Ctrl+B no perfil português): o rascunho entra no documento e é gravado
    key({ key: 's', ctrlKey: true });
    key({ key: 'b', ctrlKey: true });
    await waitFor(() => expect(store.getState().doc!.files['scripts/heli.ts']).toMatch(/ctx\.go\.next\(\);/));
    await waitFor(() => expect(store.getState().isDirty()).toBe(false));

    // Novo Script ▾ › Minigame (módulo)
    click(within(win).getByRole('button', { name: 'Novo Script ▾' }));
    click(await screen.findByRole('menuitem', { name: 'Minigame (módulo)' }));
    const dlg = await screen.findByTestId('code-new-script', {}, { timeout: 30_000 });
    const name = within(dlg).getByRole('textbox');
    await waitFor(() => expect((name as HTMLInputElement).value).toBe('minigame1'));
    click(within(dlg).getByRole('button', { name: 'Criar' }));
    await waitFor(() => expect(store.getState().doc!.files['scripts/minigame1.ts']).toMatch(/ctx\.controls/));
    expect(store.getState().doc!.project.modules?.some((m) => m.id === 'minigame1')).toBe(true);
    await waitFor(() => expect(codeExt(store.getState().view).file).toBe('scripts/minigame1.ts'));

    // Usar neste slide: o 1º slide do jogo
    const first = store.getState().doc!.project.chapters[0]!.sections[0]!.slides[0]!;
    act(() => store.getState().select({ slide: first, slides: [first], objects: [] }));
    const use = await within(screen.getByTestId('code-window')).findByRole('button', { name: 'Usar neste slide' });
    await waitFor(() => expect((use as HTMLButtonElement).disabled).toBe(false));
    click(use);
    await waitFor(() => expect(store.getState().doc!.slides[first]!.module?.module).toBe('minigame1'));
    expect(screen.queryByTestId('code-window')).toBeNull();
    expect(store.getState().view.taskPane).toBe('actions');
    expect(actionsExt(store.getState().view)).toMatchObject({ mode: 'slide', focus: 'module' });
  });

  it('o rascunho NUNCA some: Fechar, F5 no código, e com a prévia o Alt+F11 que esconde e o Fechar encaixado', async () => {
    quietPreview();
    const store = await openApp();
    act(() => setTrust(projectTrustKey(store)!, 'trusted'));
    const type = async (mark: string): Promise<void> => {
      await waitFor(() => expect(cmView().state.doc.toString()).toMatch(/export default/));
      const v = cmView();
      act(() => v.dispatch({ changes: { from: v.state.doc.length, insert: `\n// ${mark}\n` } }));
    };
    const inDoc = (mark: string): boolean => (store.getState().doc!.files['scripts/heli.ts'] ?? '').includes(mark);
    // 1) tela inteira: digita e Fechar
    key({ key: 'F11', altKey: true });
    let win = await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    await type('R_FECHAR');
    expect(store.getState().isDirty()).toBe(false); // ainda só rascunho
    click(within(win).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByTestId('code-window')).toBeNull());
    expect(inDoc('R_FECHAR')).toBe(true);
    expect(store.getState().isDirty()).toBe(true); // "Alterações não salvas" e o aviso de sair da página valem
    // reabrir: o texto está lá
    key({ key: 'F11', altKey: true });
    win = await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    await waitFor(() => expect(cmView().state.doc.toString()).toMatch(/R_FECHAR/));
    // 2) F5 com o foco no código = Jogar (descarrega e abre a prévia; o navegador não recarrega)
    await type('R_F5');
    const content = win.querySelector('.cm-content') as HTMLElement;
    let prevented = false;
    act(() => {
      prevented = !fireEvent.keyDown(content, { key: 'F5' });
    });
    expect(prevented).toBe(true);
    await waitFor(() => expect(store.getState().view.preview).not.toBeNull());
    expect(inDoc('R_F5')).toBe(true);
    // 3) prévia aberta: Alt+F11 encaixa; digita; Alt+F11 esconde → o texto entrou
    key({ key: 'F11', altKey: true });
    win = await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    expect(win.getAttribute('data-docked')).toBe('1');
    await type('R_DOCK');
    key({ key: 'F11', altKey: true });
    await waitFor(() => expect(screen.queryByTestId('code-window')).toBeNull());
    expect(inDoc('R_DOCK')).toBe(true);
    // 4) de novo encaixado: digita e Fechar (o da janela encaixada)
    key({ key: 'F11', altKey: true });
    win = await screen.findByTestId('code-window', {}, { timeout: 30_000 });
    await waitFor(() => expect(cmView().state.doc.toString()).toMatch(/R_DOCK/));
    await type('R_DOCK_FECHAR');
    click(within(win).getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(screen.queryByTestId('code-window')).toBeNull());
    expect(inDoc('R_DOCK_FECHAR')).toBe(true);
    act(() => closePreview(store));
    await waitFor(() => expect(store.getState().view.preview).toBeNull());
  });

  it('(m) "Executar macro:" (L06) lista arquivo.função com os parâmetros tipados das exportações', async () => {
    const store = await openApp();
    act(() => {
      store.getState().hydrateFiles({});
    });
    const doc = store.getState().doc!;
    const withFn = {
      ...doc,
      files: {
        ...doc.files,
        'scripts/heli.ts':
          "import type { ScriptApi } from 'vnbobo';\nexport default () => ({});\nexport function bonus(api: ScriptApi, pontos: number, motivo: string): void {}\n",
      },
    };
    expect(macrosOf(withFn, 'heli')).toEqual([
      {
        file: 'scripts/heli.ts',
        module: 'heli',
        name: 'bonus',
        params: [
          { name: 'pontos', type: 'number' },
          { name: 'motivo', type: 'string' },
        ],
      },
    ]);
  });
});
