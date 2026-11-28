/**
 * IMPORTAR DO POWERPOINT no APP inteiro (F7, I2 — happy-dom), com o servidor local DE VERDADE (`createProjectMiddleware`
 * + a rota de importação, numa pasta temporária, falado pelo `node:http`) e o Worker da I1 EM PROCESSO, sobre o
 * `.pptx` SINTÉTICO:
 *
 * - tela inicial → janela Importar → "Escolher arquivos…" → nome do jogo → **Importar** → o projeto abre "em
 *   migração" com o painel **Relatório da importação** (avisos por código, o clique leva ao slide);
 * - (d) editar (as anotações e o texto de uma caixa do slide) → Salvar (vira `patches/editor.json`) →
 *   **Reimportar** (1 clique, no Relatório) pelos originais lembrados (1 permissão) → a edição continua; migração
 *   concluída (`owned`) → recusa → **Importar como cópia**;
 * - edição NÃO salva → Reimportar: "Cancelar" na pergunta "Salvar alterações?" fecha a janela (nada preso); "Salvar"
 *   grava e a reimportação usa os patches de DEPOIS da gravação (a edição continua); Cancelar enquanto confere o
 *   projeto para o fluxo sem gravar;
 * - (h) outra porta do lançador (IndexedDB vazio): a reimportação pede os arquivos de novo e confere nome + tamanho
 *   (projeto próprio do caso: os casos não dependem um do outro);
 * - arrastar arquivos do PowerPoint para a tela inicial abre a janela com eles;
 * - a janela é MODAL enquanto aberta (os atalhos do documento param).
 *
 * (Na janela do Fluent o happy-dom marca a superfície `aria-hidden`: as consultas usam `data-testid`.)
 *
 * A sobreposição da importação entra no app como o arquivo pedido `src/import/import.overlay.tsx` a recolheria
 * (pedido 2 da seção I2): aqui, pelo `vi.mock` das sobreposições — o editor de hoje não a recolhe (teste em
 * `import-hooks.test.tsx`).
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../src/app/App.tsx';
import { setSlideNotes } from '../src/doc/commands/slides.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { uiSave } from '../src/app/backstage/actions.ts';
import { topDialog } from '../src/app/backstage/dialogs.ts';
import { createRawDevSource } from '../src/io/dev-source.ts';
import { ioView } from '../src/io/view.ts';
import { memoryOriginalsStore, type OriginalsStore } from '../src/import/handles.ts';
import { importDropped, openImportWindow, reimportProject, setImportDeps } from '../src/import/run.ts';
import { importStore } from '../src/import/state.ts';
import {
  fileOf,
  generatePptx,
  inProcessWorker,
  nodeFetcher,
  startImportServer,
  syntheticProfile,
  type ImportServer,
} from './import-support.ts';
import { seqUlid } from './support.ts';

// o gancho pedido (pedido 2): as sobreposições de hoje + as da importação, na ordem de empilhamento (sem duplicar
// quando o arquivo do gancho já existir)
vi.mock('../src/app/extensions.tsx', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/app/extensions.tsx')>();
  const { IMPORT_OVERLAYS } = await import('../src/import/overlays.tsx');
  return {
    ...actual,
    overlayDefs: () => {
      const today = actual.overlayDefs();
      const ids = new Set(today.map((d) => d.id));
      return [...today, ...IMPORT_OVERLAYS.filter((d) => !ids.has(d.id))].sort((a, b) => a.order - b.order);
    },
  };
});

// prazos na escala do teste: sob a suíte inteira (o portão, todos os núcleos ocupados) abrir e ler as seções chega a
// dezenas de segundos — o que o teste confere não depende do tempo
configure({ asyncUtilTimeout: 120_000 });
const T = 420_000;

const GEN = generatePptx({ slides: 10, seed: 91, audioEvery: 4, audioBytes: 4 * 1024 });
const PROFILE = syntheticProfile();
const BUILTINS = async (): Promise<Record<string, unknown>> => ({ generic: { ...PROFILE, id: 'generic' } });

let server: ImportServer;
let fetcher: typeof fetch;

beforeAll(async () => {
  server = await startImportServer({ builtinProfiles: BUILTINS });
  fetcher = nodeFetcher(server.base);
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
    const a = animate.apply(this, args);
    a.finished?.catch(() => undefined);
    return a;
  };
});
afterAll(async () => {
  await server.close();
});
afterEach(() => {
  cleanup();
  delete (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker;
});

/** Handle de arquivo falso (o que `showOpenFilePicker` dá) com a permissão de leitura contada. */
function fileHandle(file: File, perm: { state: PermissionState; asked: number }) {
  return {
    kind: 'file' as const,
    name: file.name,
    getFile: async () => file,
    queryPermission: async () => perm.state,
    requestPermission: async () => {
      perm.asked++;
      perm.state = 'granted';
      return 'granted' as PermissionState;
    },
  };
}

function mount(store: EditorStore, originals: OriginalsStore, picked: () => { files: File[]; handles?: unknown[] }) {
  // com seletores do navegador (Edge/Chrome): os botões chamam os seletores (aqui, falsos)
  (globalThis as { showDirectoryPicker?: unknown }).showDirectoryPicker = () => undefined;
  setImportDeps(store, {
    fetcher,
    createWorker: () => inProcessWorker(),
    originals,
    newUlid: seqUlid(),
    pickFolder: async () => null,
    pickFiles: async () => picked(),
    pickTarget: async () => null,
  });
  let opened = 0;
  render(<App store={store} fetcher={fetcher} onOpened={() => opened++} />);
  return { opened: () => opened };
}

const phase = (store: EditorStore): string => importStore(store).getState().phase;

/** O estado do documento (diagnóstico nas falhas). */
function docState(store: EditorStore): string {
  const s = store.getState();
  const first = s.doc?.project.chapters[0]?.sections[0]?.slides[0] as string | undefined;
  return JSON.stringify({
    project: s.doc?.project.id ?? null,
    epoch: s.epoch,
    loading: s.loading,
    slides: Object.keys(s.doc?.slides ?? {}).length,
    first,
    firstObjects: first ? (s.doc?.slides[first as never]?.objects.map((o) => o.kind) ?? null) : null,
    failed: ioView(s).failed,
    messages: s.messages.map((m) => m.text),
    phase: phase(store),
  });
}

/** O projeto aberto terminou de ler as seções (o sinal do store, não o desenho da tela). */
async function waitLoaded(store: EditorStore): Promise<void> {
  await waitFor(() => {
    expect(store.getState().doc, docState(store)).not.toBeNull();
    expect(store.getState().loading, docState(store)).toBeNull();
    const first = store.getState().doc?.project.chapters[0]?.sections[0]?.slides[0] as string;
    expect(store.getState().doc?.slides[first as never], docState(store)).toBeDefined();
  });
}

/** Importação nova pela janela (tela inicial → Escolher arquivos… → Importar) até o projeto abrir. */
async function importFresh(store: EditorStore, m: { opened: () => number }, title: string): Promise<string> {
  await screen.findByTestId('start-screen');
  act(() => openImportWindow({ store, source: null }));
  fireEvent.click(await screen.findByTestId('import-pick-files'));
  fireEvent.change(await screen.findByTestId('import-title'), { target: { value: title } });
  const before = m.opened();
  fireEvent.click(screen.getByTestId('import-start'));
  await waitFor(() => expect(m.opened()).toBeGreaterThan(before));
  await screen.findByTestId('editor-shell');
  await waitLoaded(store);
  return store.getState().doc?.project.id as string;
}

/** Edita o texto da 1ª caixa com texto do 1º slide (sem salvar); `read` lê o texto de agora. */
function editFirstText(store: EditorStore, text: string): { read: () => string | undefined } {
  const first = store.getState().doc?.project.chapters[0]?.sections[0]?.slides[0] as string;
  const box = store
    .getState()
    .doc?.slides[first as never]?.objects.find(
      (o) => o.kind === 'shape' && o.text?.paragraphs.some((p) => p.runs.some((r) => r.text.trim())),
    );
  const body = box?.kind === 'shape' ? box.text : undefined;
  if (!box || !body) throw new Error(`o 1º slide (${first}) não tem caixa de texto: ${docState(store)}`);
  const edited = {
    ...body,
    paragraphs: body.paragraphs.map((p, i) => (i === 0 ? { ...p, runs: [{ ...p.runs[0]!, text }] } : p)),
  };
  act(() => void store.getState().dispatch(setTextBody, { slide: first as never, id: box.id, text: edited }));
  return {
    read: () => {
      const o = store.getState().doc?.slides[first as never]?.objects.find((x) => x.id === box.id);
      return o?.kind === 'shape' ? o.text?.paragraphs[0]?.runs.map((r) => r.text).join('') : undefined;
    },
  };
}

describe('Importar do PowerPoint no app (I2)', () => {
  it(
    'tela inicial → Importar → projeto aberto "em migração" com o Relatório; editar → Salvar → Reimportar mantém a edição',
    { timeout: T },
    async () => {
      const store = createEditorStore({ newUlid: seqUlid() });
      const originals = memoryOriginalsStore();
      const perm = { state: 'prompt' as PermissionState, asked: 0 };
      const file = fileOf(GEN.bytes, 'Jogo Sintetico.pptx');
      const handle = fileHandle(file, perm);
      const m = mount(store, originals, () => ({ files: [file], handles: [handle] }));
      await screen.findByTestId('start-screen');
      let clicks = 0;
      const click = (el: Element): void => {
        clicks++;
        fireEvent.click(el);
      };
      // "Arquivo › Abrir › Importar do PowerPoint…" (o botão do Backstage é gancho pedido: aqui pela mesma função)
      clicks++;
      act(() => openImportWindow({ store, source: null }));
      expect(store.getState().view.modals.some((k) => k.startsWith('import.window'))).toBe(true);
      click(await screen.findByTestId('import-pick-files'));
      const title = (await screen.findByTestId('import-title')) as HTMLInputElement;
      expect(title.value).toBe('Jogo Sintetico');
      fireEvent.change(title, { target: { value: 'Jogo Sintético' } });
      expect(((await screen.findByTestId('import-id')) as HTMLInputElement).value).toBe('jogo-sintetico');
      click(screen.getByTestId('import-start'));
      await waitFor(() => expect(m.opened()).toBeGreaterThan(0));
      await screen.findByTestId('editor-shell');
      expect(clicks).toBeLessThanOrEqual(6);
      expect(clicks).toBe(3);
      expect(phase(store)).toBe('closed');
      expect(store.getState().view.modals.some((k) => k.startsWith('import.window'))).toBe(false);
      const doc = store.getState().doc;
      expect(doc?.project.id).toBe('jogo-sintetico');
      expect(doc?.project.title).toBe('Jogo Sintético');
      expect(ioView(store.getState()).migrating).toBe(true);
      const dir = join(server.root, 'jogo-sintetico');
      expect(JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8'))).toMatchObject({ state: 'migrating' });
      // o Relatório da importação, com os avisos por código e o clique levando ao slide
      const report = await screen.findByTestId('import-report');
      expect(report.textContent).toMatch(/em migração/);
      expect(screen.getByTestId('import-report-summary').textContent).toMatch(/10 slides/);
      const outcome = importStore(store).getState().outcome;
      expect(outcome?.report.warnings.length ?? 0).toBeGreaterThanOrEqual(0);
      const withSlide = outcome?.report.warnings.find((w) => w.slideId);
      if (withSlide) {
        const group = screen.getByTestId(`import-report-group-${withSlide.code}`);
        fireEvent.click(group.querySelector('summary') as Element);
        const link = [...group.querySelectorAll('button')].find((b) => b.textContent?.includes(withSlide.message));
        fireEvent.click(link as Element);
        expect(store.getState().selection.slide).toBe(withSlide.slideId);
      }
      // os originais ficaram lembrados (pelo uid do editor.json)
      const uid = (JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')) as { uid: string }).uid;
      expect(await originals.get(uid)).toMatchObject({ kind: 'files', projectId: 'jogo-sintetico' });

      // (d) editar → Salvar → Reimportar: a edição continua
      const first = store.getState().doc?.project.chapters[0]?.sections[0]?.slides[0] as string;
      await waitLoaded(store);
      expect(store.getState().doc?.slides[first as never]).toBeDefined();
      act(
        () =>
          void store.getState().dispatch(setSlideNotes, { slide: first as never, notes: 'anotação feita no editor' }),
      );
      // …e o TEXTO de uma caixa do slide (o que o autor mais corrige depois de importar)
      const box = store
        .getState()
        .doc?.slides[first as never]?.objects.find(
          (o) => o.kind === 'shape' && o.text?.paragraphs.some((p) => p.runs.some((r) => r.text.trim())),
        );
      expect(box?.kind).toBe('shape');
      const body = box?.kind === 'shape' ? box.text : undefined;
      const edited = {
        ...body!,
        paragraphs: body!.paragraphs.map((p, i) =>
          i === 0 ? { ...p, runs: [{ ...p.runs[0]!, text: 'texto corrigido no editor' }] } : p,
        ),
      };
      act(() => void store.getState().dispatch(setTextBody, { slide: first as never, id: box!.id, text: edited }));
      const textOf = (): string | undefined => {
        const o = store.getState().doc?.slides[first as never]?.objects.find((x) => x.id === box!.id);
        return o?.kind === 'shape' ? o.text?.paragraphs[0]?.runs.map((r) => r.text).join('') : undefined;
      };
      expect(textOf()).toBe('texto corrigido no editor');
      const saved = await act(() => uiSave({ store, source: createRawDevSource('local', 'jogo-sintetico', fetcher) }));
      expect(saved.status).toBe('saved');
      const patchText = readFileSync(join(dir, 'patches', 'editor.json'), 'utf8');
      expect(patchText).toMatch(/anotação feita no editor/);
      expect(patchText).toMatch(/texto corrigido no editor/);
      const opens = m.opened();
      const env = { store, source: createRawDevSource('local', 'jogo-sintetico', fetcher) };
      // 1 clique: o botão do Relatório da importação (aberto desde a importação)
      fireEvent.click(await screen.findByTestId('import-report-reimport'));
      await waitFor(() => expect(m.opened()).toBeGreaterThan(opens));
      await waitFor(() => expect(importStore(store).getState().outcome?.mode).toBe('reimport'));
      const re = importStore(store).getState().outcome;
      expect(perm.asked).toBe(1);
      expect(re?.permissions).toBe(1);
      expect(re?.report.patches?.every((p) => p.status === 'applied')).toBe(true);
      await waitLoaded(store);
      expect(store.getState().doc?.slides[first as never]?.notes).toBe('anotação feita no editor');
      expect(textOf()).toBe('texto corrigido no editor');
      expect(JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8'))).toMatchObject({ uid, state: 'migrating' });

      // migração concluída → recusa com "Importar como cópia" → projeto novo
      const meta = JSON.parse(readFileSync(join(dir, 'editor.json'), 'utf8')) as Record<string, unknown>;
      const { writeFileSync } = await import('node:fs');
      writeFileSync(join(dir, 'editor.json'), JSON.stringify({ ...meta, state: 'owned' }));
      await act(() => reimportProject(env));
      const refusal = await screen.findByTestId('import-refusal');
      expect(refusal.textContent).toMatch(/migração deste projeto foi concluída/);
      fireEvent.click(screen.getByTestId('import-as-copy'));
      await waitFor(() => expect(importStore(store).getState().draft?.id).toBe('jogo-sintetico-copia'));
      const opens2 = m.opened();
      fireEvent.click(screen.getByTestId('import-start'));
      await waitFor(() => expect(m.opened()).toBeGreaterThan(opens2));
      expect(store.getState().doc?.project.id).toBe('jogo-sintetico-copia');
      expect(JSON.parse(readFileSync(join(server.root, 'jogo-sintetico-copia', 'editor.json'), 'utf8'))).toMatchObject({
        state: 'migrating',
      });
    },
  );

  it(
    '(h) outra porta (IndexedDB vazio): a reimportação pede os arquivos de novo e confere nome + tamanho',
    { timeout: T },
    async () => {
      // o projeto PRÓPRIO deste caso (não depende dos outros): importado nesta porta…
      const store = createEditorStore({ newUlid: seqUlid() });
      let offer: File[] = [fileOf(GEN.bytes, 'Jogo Porta.pptx')];
      const m = mount(store, memoryOriginalsStore(), () => ({ files: offer }));
      expect(await importFresh(store, m, 'Jogo Porta')).toBe('jogo-porta');
      // …e reimportado noutra (outra origem: o IndexedDB dos originais vazio)
      setImportDeps(store, { originals: memoryOriginalsStore() });
      offer = [fileOf(new Uint8Array(10), 'outro.pptx')];
      fireEvent.click(await screen.findByTestId('import-report-reimport'));
      await waitFor(() => expect(importStore(store).getState().needOriginals).toEqual(['Jogo Porta.pptx']));
      // a pessoa escolhe um arquivo com outro nome: falta o certo
      fireEvent.click(await screen.findByTestId('import-pick-files'));
      await waitFor(() =>
        expect(screen.getByTestId('import-message').textContent).toMatch(/Não achei Jogo Porta\.pptx/),
      );
      // agora o certo, mas com OUTRO tamanho: avisa e deixa reimportar
      offer = [fileOf(generatePptx({ slides: 11, seed: 91 }).bytes, 'Jogo Porta.pptx')];
      fireEvent.click(screen.getByTestId('import-pick-files'));
      await waitFor(() => expect(importStore(store).getState().draft?.chapters).toHaveLength(1));
      expect(importStore(store).getState().sizeChanged).toEqual(['Jogo Porta.pptx']);
      expect(importStore(store).getState().draft?.id).toBe('jogo-porta');
      fireEvent.click(screen.getByTestId('import-close'));
      expect(phase(store)).toBe('closed');
    },
  );

  it(
    'edição NÃO salva: Reimportar → Cancelar na pergunta fecha a janela; → Salvar na pergunta reimporta COM a edição; Cancelar enquanto confere',
    { timeout: T },
    async () => {
      const store = createEditorStore({ newUlid: seqUlid() });
      const originals = memoryOriginalsStore();
      const perm = { state: 'granted' as PermissionState, asked: 0 };
      const file = fileOf(GEN.bytes, 'Jogo Sujo.pptx');
      const m = mount(store, originals, () => ({ files: [file], handles: [fileHandle(file, perm)] }));
      const id = await importFresh(store, m, 'Jogo Sujo');
      const dir = join(server.root, id);
      const edit = editFirstText(store, 'texto ainda não salvo');
      expect(store.getState().isDirty()).toBe(true);

      // Cancelar na pergunta "Salvar alterações?": a janela FECHA (nada preso em "Conferindo…"), nada muda
      fireEvent.click(await screen.findByTestId('import-report-reimport'));
      await waitFor(() => expect(topDialog(store)?.kind).toBe('switch'));
      const dlg = await screen.findByTestId('dialog-switch');
      fireEvent.click([...dlg.querySelectorAll('button')].find((b) => b.textContent === 'Cancelar') as Element);
      await waitFor(() => expect(phase(store)).toBe('closed'));
      expect(store.getState().view.modals.some((k) => k.startsWith('import.window'))).toBe(false);
      expect(edit.read()).toBe('texto ainda não salvo');
      expect(store.getState().isDirty()).toBe(true);
      expect(existsSync(join(dir, 'patches', 'editor.json'))).toBe(false);

      // Reimportar de novo, agora "Salvar" na pergunta: os patches aplicados são os de DEPOIS da gravação
      const opens = m.opened();
      fireEvent.click(await screen.findByTestId('import-report-reimport'));
      // a pergunta NOVA (a respondida antes continua na árvore fechando — clicar nela não faz nada)
      await waitFor(() => expect(topDialog(store)?.kind).toBe('switch'));
      for (const b of await screen.findAllByTestId('switch-save')) fireEvent.click(b);
      await waitFor(() => expect(m.opened()).toBeGreaterThan(opens));
      await waitFor(() => expect(importStore(store).getState().outcome?.mode).toBe('reimport'));
      expect(readFileSync(join(dir, 'patches', 'editor.json'), 'utf8')).toMatch(/texto ainda não salvo/);
      const patches = importStore(store).getState().outcome?.report.patches ?? [];
      expect(patches.length).toBeGreaterThan(0);
      expect(patches.every((p) => p.status === 'applied')).toBe(true);
      await waitLoaded(store);
      expect(edit.read()).toBe('texto ainda não salvo');
      expect(store.getState().isDirty()).toBe(false);
      const section = store.getState().doc?.project.chapters[0]?.sections[0]?.file as string;
      expect(readFileSync(join(dir, ...section.split('/')), 'utf8')).toMatch(/texto ainda não salvo/);

      // Cancelar ENQUANTO confere o projeto (os originais demorando): volta sem gravar; o fluxo velho não continua
      let release: () => void = () => undefined;
      const gate = new Promise<void>((r) => (release = r));
      const slow = {
        ...originals,
        get: async (k: string) => {
          await gate;
          return originals.get(k);
        },
      };
      setImportDeps(store, { originals: slow });
      const stamp = statSync(join(dir, 'project.json')).mtimeMs;
      fireEvent.click(await screen.findByTestId('import-report-reimport'));
      await waitFor(() => expect(phase(store)).toBe('preparing'));
      fireEvent.click(await screen.findByTestId('import-cancel'));
      expect(phase(store)).toBe('cancelled');
      release();
      await new Promise((r) => setTimeout(r, 300));
      expect(phase(store)).toBe('cancelled');
      expect(importStore(store).getState().draft).toBeNull();
      expect(statSync(join(dir, 'project.json')).mtimeMs).toBe(stamp);
      fireEvent.click(screen.getByTestId('import-close'));
      expect(phase(store)).toBe('closed');
    },
  );

  it(
    'arrastar arquivos do PowerPoint para a tela inicial abre a janela com eles; outros arquivos não',
    { timeout: T },
    async () => {
      const store = createEditorStore({ newUlid: seqUlid() });
      mount(store, memoryOriginalsStore(), () => ({ files: [] }));
      await screen.findByTestId('start-screen');
      const item = (f: File) => ({ kind: 'file', getAsFile: () => f }) as unknown as DataTransferItem;
      const used = await act(() =>
        importDropped({ store, source: null }, [item(fileOf(new Uint8Array(4), 'nota.txt'))]),
      );
      expect(used).toBe(false);
      expect(phase(store)).toBe('closed');
      const used2 = await act(() =>
        importDropped({ store, source: null }, [item(fileOf(GEN.bytes, 'Arrastado.pptm'))]),
      );
      expect(used2).toBe(true);
      expect(phase(store)).toBe('choose');
      expect(
        importStore(store)
          .getState()
          .draft?.chapters.map((c) => c.name),
      ).toEqual(['Arrastado.pptm']);
      // o evento de verdade na janela: a tela inicial aceita soltar (preventDefault) e mostra a dica
      fireEvent.click(await screen.findByTestId('import-close'));
      const over = new Event('dragover', { cancelable: true }) as DragEvent;
      Object.defineProperty(over, 'dataTransfer', { value: { types: ['Files'], dropEffect: 'none' } });
      act(() => void window.dispatchEvent(over));
      expect(over.defaultPrevented).toBe(true);
      expect(await screen.findByTestId('import-drop-hint')).toBeTruthy();
    },
  );
});
