/**
 * Interface de PERSONAGENS (V04 — docs/PLANO_F5.md, V04) em happy-dom, sobre a fixture SINTÉTICA `vn` (com
 * imagens distintas por personagem) e kits SINTÉTICOS da Fala v0 — nada dos jogos:
 *
 * - janela Personagens: lista + o personagem escolhido; lado padrão; **Importar imagens…** (12 arquivos de uma
 *   vez, `arco_expressão.png`) = 1 entrada na grade 3 × 4; **Usar imagem do projeto** numa célula (0 asset novo);
 *   renomear um arco, tirar uma coluna; **Criar a partir da fala selecionada**; **Excluir** com falas (virar
 *   narração); renomear na Fala v0 → **Atualizar falas já escritas**;
 * - Formatar › **Pose ▾**: UM clique na faixa troca a imagem do sprite (com o alcance à vista) e a expressão da
 *   fala na vaga de retrato;
 * - **Falante…** (menu das miniaturas): 10 falas selecionadas → um clique = 1 entrada, só `line.speaker`.
 */
import { FluentProvider } from '@fluentui/react-components';
import type { ShapeObject } from '@vnbobo/format';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { EditorEnvProvider, UiRegistriesProvider, type EditorEnv } from '../src/app/env.tsx';
import { overlayDefs, Overlays } from '../src/app/extensions.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { vnboboTheme } from '../src/app/theme.ts';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { assignSpeaker, linesOf } from '../src/doc/commands/characters.ts';
import { currentSpeakerOf } from '../src/doc/commands/speech.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { readObject, setEditScope } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { FormatPane } from '../src/panes/format/FormatPane.tsx';
import { FORMAT_SECTIONS } from '../src/panes/format/pose.tsx';
import { setFormatExt } from '../src/panes/format/view.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import { openCharacters } from '../src/speech/state.ts';
import {
  ANA_IMAGES,
  assetId,
  BETO_ICON,
  frameKitSlide,
  pillKitSlide,
  v0Doc,
  vnWithCarla,
  vnWithImages,
} from './characters-support.ts';
import { syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 15_000 });
afterEach(() => {
  cleanup();
  setEditScope('forward');
  for (const el of document.querySelectorAll('input[data-testid="insert-file-input"]')) el.remove();
});

// animações do Fluent (Web Animations) — sem `animate` o Fluent pula a animação (como em link-ui.test.tsx)
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

function storeOf(doc: EditorDoc): EditorStore {
  const store = createEditorStore({ newUlid: seqUlid() });
  store.getState().open(doc, doc.project.id);
  return store;
}

const assets = { imageUrl: ({ asset }: { asset: string }) => `blob:${asset}`, mediaUrl: (a: string) => `blob:${a}` };

function mount(store: EditorStore, children: ReactNode): EditorEnv {
  const env = { store, source: null, assets } as unknown as EditorEnv;
  const registries = { commands: createRegistry(), controls: createControlRegistry() };
  render(
    <FluentProvider theme={vnboboTheme}>
      <EditorEnvProvider env={env}>
        <UiRegistriesProvider value={registries}>{children}</UiRegistriesProvider>
      </EditorEnvProvider>
    </FluentProvider>,
  );
  return env;
}

function select(store: EditorStore, slide: string, objects: string[] = [], slides: string[] = [slide]): void {
  act(() => store.getState().select({ slide, slides, objects }));
}

const past = (store: EditorStore): number => store.getState().history.past.length;
const doc = (store: EditorStore): EditorDoc => store.getState().doc!;

/** PNG mínimo válido (só o cabeçalho importa para o editor). */
function pngBytes(w: number, h: number, seed: number): Uint8Array<ArrayBuffer> {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const ihdr = [...be(13), ...[0x49, 0x48, 0x44, 0x52], ...be(w), ...be(h), 8, 2, 0, 0, 0, 0, 0, 0, 0];
  // um bloco privado com a semente: bytes diferentes = assets diferentes
  const priv = [...be(4), 0x76, 0x6e, 0x54, 0x73, ...be(seed), 0, 0, 0, 0];
  const iend = [...be(0), 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  return new Uint8Array([...sig, ...ihdr, ...priv, ...iend]);
}

/** Responde ao seletor de arquivos do editor (`pickFiles`) com `files`. */
async function chooseFiles(files: File[]): Promise<void> {
  const input = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('input[data-testid="insert-file-input"]');
    expect(el).not.toBeNull();
    return el as HTMLInputElement;
  });
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event('change'));
    await new Promise((r) => setTimeout(r, 50));
  });
}

// ---------------------------------------------------------------------------

describe('janela Personagens', () => {
  it('lado padrão; Importar 12 imagens de uma vez = grade 3 × 4 em 1 entrada; imagem do projeto numa célula; renomear e tirar', async () => {
    const store = storeOf(vnWithImages());
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCharacters(store));
    const dialog = await screen.findByTestId('characters-dialog');
    act(() => void fireEvent.click(within(dialog).getByTestId('character-pick-beto')));
    await screen.findByTestId('character-details-beto');
    // lado padrão
    const side = screen.getByTestId('character-side-beto');
    act(() => void fireEvent.click(within(side).getByLabelText('Esquerda')));
    expect(doc(store).project.characters[1]!.side).toBe('left');
    // importar 12 de uma vez
    const n0 = past(store);
    const a0 = Object.keys(doc(store).project.assets).length;
    act(() => void fireEvent.click(screen.getByTestId('character-import')));
    const files: File[] = [];
    let seed = 1;
    for (const arc of ['ato1', 'ato2', 'ato3'])
      for (const e of ['feliz', 'triste', 'bravo', 'surpreso'])
        files.push(new File([pngBytes(8, 8, seed++)], `${arc}_${e}.png`, { type: 'image/png' }));
    await chooseFiles(files);
    await waitFor(() => expect(Object.keys(doc(store).project.characters[1]!.sprites ?? {})).toHaveLength(13));
    expect(past(store)).toBe(n0 + 1);
    expect(Object.keys(doc(store).project.assets)).toHaveLength(a0 + 12);
    const grid = screen.getByTestId('character-images-beto');
    expect(grid.querySelectorAll('[data-cell][data-filled="true"]').length).toBe(14); // + padrão + serio
    expect(within(grid).getByLabelText('Beto — ato2 · bravo: com imagem')).toBeTruthy();
    // usar imagem do projeto numa célula vazia (0 asset novo)
    const empty = grid.querySelector<HTMLElement>('[data-cell="ato1/serio"]')!;
    act(() => void fireEvent.click(empty));
    act(() => void fireEvent.click(screen.getByText('Usar imagem do projeto…')));
    const picker = await screen.findByTestId('project-image-picker');
    act(
      () =>
        void fireEvent.click(picker.querySelector<HTMLElement>(`[data-project-image="${ANA_IMAGES['ep2/bravo']}"]`)!),
    );
    await waitFor(() => expect(doc(store).project.characters[1]!.sprites!['ato1/serio']).toBe(ANA_IMAGES['ep2/bravo']));
    expect(Object.keys(doc(store).project.assets)).toHaveLength(a0 + 12);
    // renomear o arco (as chaves acompanham) e tirar uma coluna (as imagens dela saem numa entrada)
    act(() => void fireEvent.click(grid.querySelector<HTMLElement>('[data-rename="arc:ato1"]')!));
    const rename = screen.getByLabelText('Novo nome do arco ato1');
    act(() => void fireEvent.change(rename, { target: { value: 'Ato Um' } }));
    act(() => void fireEvent.keyDown(rename, { key: 'Enter' }));
    await waitFor(() => expect(doc(store).project.characters[1]!.sprites!['ato-um/feliz']).toBeDefined());
    const before = past(store);
    act(() => void fireEvent.click(grid.querySelector<HTMLElement>('[data-remove="expression:surpreso"]')!));
    expect(Object.keys(doc(store).project.characters[1]!.sprites!).some((k) => k.endsWith('/surpreso'))).toBe(false);
    expect(past(store)).toBe(before + 1);
    // linha nova (vazia) aparece e pode ser preenchida
    act(() => void fireEvent.change(screen.getByLabelText('Novo arco'), { target: { value: 'Ato 9' } }));
    act(() => void fireEvent.click(screen.getByTestId('character-add-arc')));
    expect(grid.querySelector('[data-cell="ato-9/feliz"]')).not.toBeNull();
  });

  it('Criar a partir da fala selecionada (kit "moldura"): nome, cor do contorno, retrato do projeto, 0 arquivo', async () => {
    const store = storeOf(v0Doc([frameKitSlide('k.s1', 'Fulana', 'Bom dia.', assetId(8), assetId(9), '#01ADED')]));
    select(store, 'k.s1');
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCharacters(store));
    await screen.findByTestId('characters-dialog');
    const a0 = Object.keys(doc(store).project.assets).length;
    act(() => void fireEvent.click(screen.getByTestId('character-from-line')));
    await screen.findByTestId('character-details-fulana');
    expect(doc(store).project.characters).toEqual([
      { id: 'fulana', name: 'Fulana', color: '#01ADED', icon: assetId(8) },
    ]);
    expect(Object.keys(doc(store).project.assets)).toHaveLength(a0);
    expect((screen.getByTestId('character-name-fulana') as HTMLInputElement).value).toBe('Fulana');
  });

  it('Excluir com falas: pergunta quem fala no lugar; "Virar narração e excluir" = 1 entrada', async () => {
    const store = storeOf(vnWithImages());
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCharacters(store));
    await screen.findByTestId('character-details-ana');
    const lines = linesOf(doc(store), 'ana');
    act(() => void fireEvent.click(screen.getByTestId('character-delete-ana')));
    const ask = await screen.findByTestId('character-delete-ask');
    expect(ask.textContent).toMatch(new RegExp(`Ana fala em ${lines.length} slides`));
    const n0 = past(store);
    act(() => void fireEvent.click(screen.getByTestId('character-delete-narration')));
    expect(doc(store).project.characters.map((c) => c.id)).toEqual(['beto']);
    for (const s of lines) expect(doc(store).slides[s]!.line!.speaker).toBeUndefined();
    expect(past(store)).toBe(n0 + 1);
    await screen.findByTestId('character-details-beto');
  });

  it('Fala v0: renomear mostra quantas falas ainda estão com o nome de antes; "Atualizar falas já escritas" muda as dele', async () => {
    const store = storeOf(
      v0Doc(
        [
          pillKitSlide('k.s1', 'Ana', 'Um.', assetId(7), '#D2486C'),
          pillKitSlide('k.s2', 'Beto', 'Dois.', assetId(7), '#2F6FDB'),
          pillKitSlide('k.s3', 'Ana', 'Três.', assetId(7), '#D2486C'),
        ],
        [
          { id: 'ana', name: 'Ana', color: '#D2486C' },
          { id: 'beto', name: 'Beto', color: '#2F6FDB' },
        ],
      ),
    );
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCharacters(store));
    const name = (await screen.findByTestId('character-name-ana')) as HTMLInputElement;
    act(() => void fireEvent.change(name, { target: { value: 'Ana Lúcia' } }));
    act(() => void fireEvent.keyDown(name, { key: 'Enter' }));
    expect(doc(store).project.characters[0]!.name).toBe('Ana Lúcia');
    const banner = await screen.findByTestId('character-stale');
    expect(banner.textContent).toMatch(
      /2 falas já escritas sem layout de jogo ainda mostram o nome de antes \("Ana"\)/,
    );
    expect(banner.textContent).not.toMatch(/Fala v0/);
    // fechar e abrir a janela de novo NÃO esquece o nome de antes (a sessão lembra): o aviso continua
    act(() => void fireEvent.click(screen.getByTestId('characters-close')));
    await waitFor(() => expect(screen.queryByTestId('characters-dialog')).toBeNull());
    act(() => openCharacters(store));
    const again = await screen.findByTestId('character-stale');
    expect(again.textContent).toMatch(/2 falas já escritas/);
    act(() => void fireEvent.click(within(again).getByRole('button', { name: /Atualizar falas já escritas/ })));
    const label = readObject(doc(store), 'k.s3', 'k.s3/20') as ShapeObject;
    expect(label.text!.paragraphs[0]!.runs[0]!.text).toBe('Ana Lúcia');
    expect(currentSpeakerOf(doc(store), 'k.s2')?.id).toBe('beto');
    await waitFor(() => expect(screen.queryByTestId('character-stale')).toBeNull());
    // sem falas com layout de jogo, a dica dos atalhos é a simples
    expect(screen.getByTestId('characters-keys-hint').textContent).toBe(
      'A ordem da lista é a dos atalhos do Falante (Ctrl+1…9).',
    );
  });

  it('a imagem do projeto escolhida pelo teclado devolve o foco à célula (Esc continua fechando a janela)', async () => {
    const store = storeOf(vnWithImages());
    mount(store, <Overlays defs={overlayDefs()} />);
    act(() => openCharacters(store));
    await screen.findByTestId('character-details-ana');
    const grid = screen.getByTestId('character-images-ana');
    const cell = grid.querySelector<HTMLElement>('[data-cell="ep1/bravo"]')!;
    act(() => void fireEvent.click(cell));
    act(() => void fireEvent.click(screen.getByText('Usar imagem do projeto…')));
    const picker = await screen.findByTestId('project-image-picker');
    act(() => void fireEvent.click(picker.querySelector<HTMLElement>(`[data-project-image="${BETO_ICON}"]`)!));
    await waitFor(() => expect(doc(store).project.characters[0]!.sprites!['ep1/bravo']).toBe(BETO_ICON));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-cell')).toBe('ep1/bravo'));
    // a 1ª janela de escolha SAIU de vez (com a máquina carregada a saída dela ainda estava no DOM e o 2º
    // `findByTestId` achava a velha, que sumia em seguida — W9)
    await waitFor(() => expect(screen.queryByTestId('project-image-picker')).toBeNull());
    // e cancelar também devolve
    const other = grid.querySelector<HTMLElement>('[data-cell="ep2"]')!;
    act(() => void fireEvent.click(other));
    act(() => void fireEvent.click(screen.getByText('Usar imagem do projeto…')));
    const again = await screen.findByTestId('project-image-picker');
    // pelo TEXTO (a consulta por papel percorre a árvore de acessibilidade inteira a cada tentativa: 15 s aqui)
    const cancel = await waitFor(() => {
      const b = within(again).getByText('Cancelar').closest('button');
      expect(b).not.toBeNull();
      return b as HTMLButtonElement;
    });
    act(() => void fireEvent.click(cancel));
    await waitFor(() => expect(document.activeElement?.getAttribute('data-cell')).toBe('ep2'));
  });
});

describe('Formatar › Pose ▾', () => {
  it('UM clique na faixa troca a imagem do sprite (alcance à vista); na vaga de retrato, a expressão da fala', async () => {
    const store = storeOf(vnWithImages());
    select(store, 'cena.s3', ['cena.s1/2']);
    const env = mount(store, <FormatPane sections={FORMAT_SECTIONS} />);
    act(() => setFormatExt(env, { tab: 'picture' }));
    const pose = await screen.findByTestId('format-pose');
    expect(pose.getAttribute('data-pose-mode')).toBe('sprite');
    expect(within(pose).getByTestId('pose-menu').textContent).toContain('ep1 · feliz');
    // o alcance de quem edita um vinculado: o seletor à vista na própria seção
    expect(pose.querySelector('[data-control="link.scope"]')).not.toBeNull();
    // a faixa: TODAS as imagens (são 6, ≤ 16), em linhas por arco
    const quick = [...pose.querySelectorAll<HTMLElement>('[data-pose]')].map((b) => b.dataset['pose']);
    expect(quick).toEqual(['', 'surpresa', 'ep1/feliz', 'ep1/triste', 'ep2/bravo', 'ep2/feliz']);
    expect(within(pose).getByRole('group', { name: 'Arco ep2' })).toBeTruthy();
    act(() => setEditScope('here'));
    const n0 = past(store);
    act(() => void fireEvent.click(pose.querySelector<HTMLElement>('[data-pose="ep1/triste"]')!));
    expect(past(store)).toBe(n0 + 1);
    const img = (s: string) => {
      const o = readObject(doc(store), s, 'cena.s1/2');
      return o?.kind === 'image' ? o.image.asset : null;
    };
    expect(img('cena.s3')).toBe(ANA_IMAGES['ep1/triste']);
    expect(img('cena.s2')).toBe(ANA_IMAGES['ep1/feliz']);
    // a guia Preenchimento também mostra a Pose (a guia padrão do painel)
    act(() => setFormatExt(env, { tab: 'fill' }));
    expect(await screen.findByTestId('format-pose')).toBeTruthy();
    // a vaga de retrato do layout: a expressão da fala (só nesta fala)
    select(store, 'cena.s3', ['layout:fala/4']);
    act(() => setFormatExt(env, { tab: 'picture' }));
    const portrait = await screen.findByTestId('format-pose');
    await waitFor(() => expect(portrait.getAttribute('data-pose-mode')).toBe('portrait'));
    const n1 = past(store);
    act(() => void fireEvent.click(portrait.querySelector<HTMLElement>('[data-pose="surpresa"]')!));
    expect(past(store)).toBe(n1 + 1);
    expect(doc(store).slides['cena.s3']!.line!.expression).toBe('surpresa');
    // pelo menu Pose ▾ (todas as imagens, por arco)
    act(() => void fireEvent.click(screen.getByTestId('pose-menu')));
    const item = await screen.findByRole('menuitemradio', { name: 'ep2 · bravo' });
    act(() => void fireEvent.click(item));
    expect(doc(store).slides['cena.s3']!.line!.expression).toBe('ep2/bravo');
    // objeto comum: sem Pose
    select(store, 'cena.s3', ['cena.s1/4']);
    await waitFor(() => expect(screen.queryByTestId('format-pose')).toBeNull());
  });
});

describe('Expressão da fala sem a vaga de retrato à vista (3 arcos × 4 expressões, sem ícone)', () => {
  it('Formatar aberto: com NADA selecionado (ir à fala) e com a caixa da fala selecionada, UM clique troca a expressão', async () => {
    const { doc: d0, images } = vnWithCarla();
    const store = storeOf(d0);
    select(store, 'cena.s3');
    mount(store, <FormatPane sections={FORMAT_SECTIONS} />);
    // nada selecionado: o Formatar mostra o plano de fundo, com a Expressão da fala em cima
    const sec = await screen.findByTestId('format-pose');
    expect(sec.getAttribute('data-pose-mode')).toBe('portrait');
    expect(sec.textContent).toContain('Expressão de Carla nesta fala');
    // as 12 imagens, de qualquer arco, a um clique (a vaga de retrato está oculta: nada a selecionar no palco)
    expect(sec.querySelectorAll('[data-pose]')).toHaveLength(12);
    const n0 = past(store);
    act(() => void fireEvent.click(sec.querySelector<HTMLElement>('[data-pose="ato2/bravo"]')!));
    expect(past(store)).toBe(n0 + 1);
    expect(doc(store).slides['cena.s3']!.line!.expression).toBe('ato2/bravo');
    const p = readObject(doc(store), 'cena.s3', 'layout:fala/4');
    expect(p?.kind === 'image' && p.image.asset).toBe(images['ato2/bravo']);
    // a caixa da fala (vaga do layout) selecionada: a mesma seção, outro arco a um clique
    select(store, 'cena.s3', ['layout:fala/2']);
    const sec2 = await waitFor(() => {
      const el = screen.getByTestId('format-pose');
      expect(el.querySelector('[data-pose="ato3/triste"]')).not.toBeNull();
      return el;
    });
    expect(sec2.querySelector('[data-pose="ato2/bravo"]')!.getAttribute('aria-pressed')).toBe('true');
    const n1 = past(store);
    act(() => void fireEvent.click(sec2.querySelector<HTMLElement>('[data-pose="ato3/triste"]')!));
    expect(past(store)).toBe(n1 + 1);
    expect(doc(store).slides['cena.s3']!.line!.expression).toBe('ato3/triste');
  });

  it('Expressão da fala… (menu da miniatura): 3 falas selecionadas, um clique = 1 entrada, só `line.expression`', async () => {
    const { doc: d0 } = vnWithCarla();
    // três falas da Carla
    const lines = Object.keys(d0.slides)
      .filter((s) => d0.slides[s]!.line && s !== 'cena.s1')
      .slice(0, 3);
    const store = storeOf(d0);
    act(() => void store.getState().dispatch(assignSpeaker, { slides: lines, character: 'carla' }));
    select(store, lines[0]!, [], lines);
    act(() => store.getState().setView({ focus: 'slides' }));
    const env = mount(store, <Overlays defs={overlayDefs()} />);
    const reg = createRegistry();
    expect(reg.get('character.expression')!.enabled!(env)).toBe(true);
    act(() => void reg.get('character.expression')!.run(env));
    const dialog = await screen.findByTestId('line-expression');
    expect(dialog.textContent).toContain('Expressão de Carla nas 3 falas selecionadas');
    const before = lines.map((s) => doc(store).slides[s]!);
    const n0 = past(store);
    act(() => void fireEvent.click(dialog.querySelector<HTMLElement>('[data-pose="ato1/feliz"]')!));
    expect(past(store)).toBe(n0 + 1);
    lines.forEach((s, i) => {
      const now = doc(store).slides[s]!;
      expect(now.line!.expression).toBe('ato1/feliz');
      expect(now.objects).toBe(before[i]!.objects);
    });
    await waitFor(() => expect(screen.queryByTestId('line-expression')).toBeNull());
    // falantes diferentes na seleção (as imagens são de cada um): o item some
    act(() => void store.getState().dispatch(assignSpeaker, { slides: [lines[1]!], character: 'ana' }));
    expect(reg.get('character.expression')!.enabled!(env)).toBe(false);
    // no palco: um objeto do kit da fala dá a expressão; um sprite comum, não
    select(store, 'cena.s3', ['layout:fala/2']);
    act(() => store.getState().setView({ focus: 'canvas' }));
    expect(reg.get('character.expression')!.enabled!(env)).toBe(true);
    expect(reg.get('character.pose')!.enabled!(env)).toBe(false);
    select(store, 'cena.s3', ['cena.s1/4']);
    expect(reg.get('character.expression')!.enabled!(env)).toBe(false);
  });
});

describe('Falante… e menus', () => {
  it('10 falas selecionadas: um clique troca o falante de todas numa entrada (só `line.speaker`)', async () => {
    const d0 = syntheticLines({ scenes: [{ lines: 11 }] });
    const store = storeOf(d0);
    const ten = Array.from({ length: 10 }, (_, i) => `c.s${i + 2}`);
    select(store, ten[0]!, [], ten);
    const env = mount(store, <Overlays defs={overlayDefs()} />);
    const reg = createRegistry();
    expect(reg.get('character.assign')!.enabled!(env)).toBe(true);
    act(() => void reg.get('character.assign')!.run(env));
    const dialog = await screen.findByTestId('assign-speaker');
    expect(dialog.textContent).toContain('Quem fala nas 10 falas selecionadas?');
    // falas com layout de jogo: desde a V03 os Ctrl+1..9 trocam o falante delas também — o rótulo do atalho aparece
    // (W9, fim da onda 2: pedido 3 da V03)
    expect(dialog.textContent).toMatch(/AnaCtrl\+1BetoCtrl\+2/);
    const n0 = past(store);
    act(() => void fireEvent.click(dialog.querySelector<HTMLElement>('[data-assign="beto"]')!));
    expect(past(store)).toBe(n0 + 1);
    for (const s of ten) {
      expect(doc(store).slides[s]!.line!.speaker).toBe('beto');
      expect(doc(store).slides[s]!.objects).toBe(d0.slides[s]!.objects);
    }
    await waitFor(() => expect(screen.queryByTestId('assign-speaker')).toBeNull());
  });

  it('menus: Falante… e Criar personagem nas miniaturas; Trocar pose… e Criar no objeto — somem quando não valem', () => {
    expect(menuItems('thumbnails').map((i) => i.command)).toEqual(
      expect.arrayContaining(['character.assign', 'character.fromLine']),
    );
    expect(menuItems('object').map((i) => i.command)).toEqual(
      expect.arrayContaining(['character.pose', 'character.fromLine']),
    );
    const store = storeOf(vnWithImages());
    const env = { store, source: null, assets: null } as EditorEnv;
    const reg = createRegistry();
    select(store, 'cena.s3', ['cena.s1/2']);
    expect(reg.get('character.pose')!.enabled!(env)).toBe(true);
    act(() => void reg.get('character.pose')!.run(env));
    expect(store.getState().view.taskPane).toBe('format');
    select(store, 'cena.s3', ['cena.s1/4']);
    expect(reg.get('character.pose')!.enabled!(env)).toBe(false);
    // a fala da cena.s3 já tem falante e o nome dela é de personagem: nada a criar
    expect(reg.get('character.fromLine')!.enabled!(env)).toBe(false);
    const v0 = storeOf(v0Doc([frameKitSlide('k.s1', 'Fulana', 'Oi.', assetId(8), assetId(9), '#01ADED')]));
    select(v0, 'k.s1');
    const env2 = { store: v0, source: null, assets: null } as EditorEnv;
    expect(reg.get('character.fromLine')!.enabled!(env2)).toBe(true);
    expect(reg.get('character.fromLine')!.describe!(env2)).toBe('Criar personagem "Fulana" a partir desta fala');
    act(() => void reg.get('character.fromLine')!.run(env2));
    expect(v0.getState().doc!.project.characters.map((c) => c.name)).toEqual(['Fulana']);
  });
});
