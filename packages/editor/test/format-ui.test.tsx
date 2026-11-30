/**
 * E08 — o app inteiro (happy-dom + Fluent) com a fixture: CADA controle do painel Formatar (e os da
 * faixa) grava o campo certo do formato e o RENDER do palco mostra a mudança (atributos/estilos do
 * DOM do `@vnbobo/render`). Um teste por área, com os campos em sequência (montar o app custa caro).
 */
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Fill, ImageObject, MediaObject, ShapeObject } from '@vnbobo/format';
import { cmToPt } from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { App } from '../src/app/App.tsx';
import { readObject } from '../src/doc/slide-view.ts';
import { createEditorStore, type EditorStore } from '../src/doc/store.ts';
import { pendingAssetsOf } from '../src/io/pending-assets.ts';
import { insertAudioFile, insertImageFiles } from '../src/insert/files.ts';
import { fixtureSource, seqUlid } from './support.ts';

configure({ asyncUtilTimeout: 30_000 });
const OPEN_TIMEOUT_MS = 90_000;
const noProjects: typeof fetch = async () => new Response('[]', { headers: { 'content-type': 'application/json' } });

const S1 = 'demo.s256';
const LOGO = 'demo.s256/2';
const BUTTON = 'demo.s256/3';
const S2 = 'demo.s257';
const BOX = 'demo.s257/5';

afterEach(() => cleanup());

// as animações de entrada/saída dos painéis do Fluent (Web Animations) são canceladas pelo
// happy-dom com uma rejeição solta ('The animation was canceled'); sem `animate` o Fluent pula
// a animação, como no jsdom
const animate = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
beforeAll(() => Object.defineProperty(Element.prototype, 'animate', { value: undefined, configurable: true }));
afterAll(() => {
  if (animate) Object.defineProperty(Element.prototype, 'animate', animate);
});

async function openApp(): Promise<EditorStore> {
  const store = createEditorStore({ newUlid: seqUlid() });
  let opened = false;
  render(
    <App store={store} initial={{ source: fixtureSource() }} fetcher={noProjects} onOpened={() => (opened = true)} />,
  );
  await waitFor(() => expect(opened).toBe(true), { timeout: OPEN_TIMEOUT_MS });
  await screen.findByTestId('editor-shell', {}, { timeout: OPEN_TIMEOUT_MS });
  return store;
}

function selectObj(store: EditorStore, slide: string, ids: string[]): void {
  act(() => {
    store.getState().select({ slide, slides: [slide], objects: ids });
    store.getState().setView({ focus: 'canvas' });
  });
}

/** O elemento do objeto no palco (render). */
const stageObj = (id: string): HTMLElement | null =>
  screen.getByTestId('slide-canvas').querySelector<HTMLElement>(`.nv-o[data-nv-id="${id}"]`);

async function slideShown(slide: string): Promise<void> {
  await waitFor(
    () => expect(screen.getByTestId('slide-canvas').querySelector(`.nv-slide[data-nv-slide="${slide}"]`)).toBeTruthy(),
    { timeout: OPEN_TIMEOUT_MS },
  );
}

const pane = (): HTMLElement => screen.getByTestId('format-pane');
const field = (key: string): HTMLInputElement => {
  const el = pane().querySelector<HTMLInputElement>(`[data-field="${key}"]`);
  if (!el) throw new Error(`campo ${key} não está no painel`);
  return el;
};

/** Digita num campo do painel e confirma (Enter) — protocolo de edição pendente. */
function type(key: string, value: string): void {
  const el = field(key);
  act(() => void fireEvent.change(el, { target: { value } }));
  act(() => void fireEvent.keyDown(el, { key: 'Enter' }));
}

function slide(key: string, value: number): void {
  act(() => void fireEvent.change(field(key), { target: { value: String(value) } }));
}

/** Escolhe uma opção de um `Dropdown` do Fluent pelo rótulo acessível e o texto da opção. */
async function choose(label: string, option: string): Promise<void> {
  const dd = pane().querySelector<HTMLElement>(`[role="combobox"][aria-label="${label}"]`);
  if (!dd) throw new Error(`lista ${label} não está no painel`);
  act(() => void fireEvent.click(dd));
  const opt = await screen.findByRole('option', { name: option });
  act(() => void fireEvent.click(opt));
}

/** Clica numa cor da paleta de um `ColorField` (rótulo acessível do botão). */
async function pickColor(label: string, color: string): Promise<void> {
  const btn = pane().querySelector<HTMLElement>(`button[aria-label="${label}"]`);
  if (!btn) throw new Error(`cor ${label} não está no painel`);
  act(() => void fireEvent.click(btn));
  await waitFor(() => expect(document.querySelector(`[data-color="${color}"]`)).toBeTruthy());
  act(() => void fireEvent.click(document.querySelector(`[data-color="${color}"]`)!));
}

const shapeAt = (store: EditorStore, slide: string, id: string) =>
  readObject(store.getState().doc!, slide, id) as ShapeObject;

describe('painel Formatar e faixa (app)', { timeout: 300_000 }, () => {
  it('Preenchimento e Linha + Efeitos + Tamanho: cada campo grava o seu e o palco redesenha', async () => {
    const store = await openApp();
    selectObj(store, S1, [BUTTON]);
    await slideShown(S1);
    act(() => store.getState().setView({ taskPane: 'format' }));
    await screen.findByTestId('format-pane');
    const undos0 = store.getState().history.past.length;

    // --- preenchimento sólido: cor + transparência
    await pickColor('Cor do preenchimento', '#C00000');
    expect(shapeAt(store, S1, BUTTON).fill).toEqual({ type: 'solid', color: '#C00000' });
    await waitFor(() => expect(stageObj(BUTTON)?.innerHTML).toMatch(/#C00000|rgb\(192, 0, 0\)/i));
    slide('fill-transparency', 50);
    expect(shapeAt(store, S1, BUTTON).fill).toEqual({ type: 'solid', color: '#C0000080' });
    await waitFor(() => expect(stageObj(BUTTON)?.innerHTML).toMatch(/fill-opacity="0\.5\d*"/));

    // --- gradiente (tipo) → paradas e ângulo
    act(() => void fireEvent.click(pane().querySelector('input[data-fill-kind="gradient"]')!));
    let fill = shapeAt(store, S1, BUTTON).fill as Extract<Fill, { type: 'gradient' }>;
    expect(fill).toMatchObject({ type: 'gradient', kind: 'linear', angle: 90 });
    expect(fill.stops).toHaveLength(2);
    type('gradient-angle', '45°');
    fill = shapeAt(store, S1, BUTTON).fill as Extract<Fill, { type: 'gradient' }>;
    expect(fill.angle).toBe(45);
    await waitFor(() => expect(stageObj(BUTTON)?.innerHTML).toMatch(/fill="url\(#/));

    // --- padrão e "sem preenchimento"
    act(() => void fireEvent.click(pane().querySelector('input[data-fill-kind="pattern"]')!));
    expect(shapeAt(store, S1, BUTTON).fill).toMatchObject({ type: 'pattern', preset: 'pct50' });
    act(() => void fireEvent.click(pane().querySelector('input[data-fill-kind="none"]')!));
    expect(shapeAt(store, S1, BUTTON).fill).toEqual({ type: 'none' });

    // --- linha: sólida, largura, traço, seta
    // o botão da fixture tem contorno branco de 1,5 pt: Sem linha tira a chave; Linha sólida volta ao padrão
    expect(shapeAt(store, S1, BUTTON).line).toEqual({ width: 1.5, fill: { type: 'solid', color: '#FFFFFF' } });
    act(() => void fireEvent.click(pane().querySelector('input[data-line-kind="none"]')!));
    expect('line' in shapeAt(store, S1, BUTTON)).toBe(false);
    act(() => void fireEvent.click(pane().querySelector('input[data-line-kind="solid"]')!));
    expect(shapeAt(store, S1, BUTTON).line).toEqual({ width: 1, fill: { type: 'solid', color: '#2F528F' } });
    type('line-width', '4,5 pt');
    expect(shapeAt(store, S1, BUTTON).line?.width).toBe(4.5);
    await waitFor(() => expect(stageObj(BUTTON)?.innerHTML).toMatch(/stroke-width="?4\.5|stroke-width:\s*4\.5/));
    await choose('Tipo de traço', 'Traço');
    expect(shapeAt(store, S1, BUTTON).line?.dash).toBe('dash');
    await choose('Tipo de seta final', 'Seta');
    expect(shapeAt(store, S1, BUTTON).line?.tail).toEqual({ type: 'triangle' });

    // --- efeitos
    act(() => void fireEvent.click(pane().querySelector('[data-format-tab="effects"]')!));
    await choose('Sombra', 'Deslocamento: Inferior Direito');
    expect(shapeAt(store, S1, BUTTON).effects?.outerShadow).toEqual({ color: '#00000066', blur: 4, dist: 3, dir: 45 });
    await waitFor(() =>
      expect(stageObj(BUTTON)?.innerHTML + (stageObj(BUTTON)?.getAttribute('style') ?? '')).toMatch(/drop-shadow/),
    );
    type('shadow-blur', '10');
    expect(shapeAt(store, S1, BUTTON).effects?.outerShadow?.blur).toBe(10);
    type('glow-radius', '8');
    expect(shapeAt(store, S1, BUTTON).effects?.glow).toEqual({ color: '#4472C499', radius: 8 });
    type('soft-radius', '5');
    expect(shapeAt(store, S1, BUTTON).effects?.softEdge).toEqual({ radius: 5 });
    await choose('Reflexo', 'Meio Reflexo');
    expect(shapeAt(store, S1, BUTTON).effects?.reflection?.endPos).toBe(0.55);

    // --- tamanho e propriedades (cm na interface)
    act(() => void fireEvent.click(pane().querySelector('[data-format-tab="size"]')!));
    type('height', '3 cm');
    expect(shapeAt(store, S1, BUTTON).h).toBeCloseTo(cmToPt(3), 2);
    type('width', '10');
    expect(shapeAt(store, S1, BUTTON).w).toBeCloseTo(cmToPt(10), 2);
    type('rotation', '30');
    expect(shapeAt(store, S1, BUTTON).rot).toBe(30);
    await waitFor(() => expect(stageObj(BUTTON)?.getAttribute('style') ?? '').toMatch(/rotate\(30deg\)/));
    type('x', '1 cm');
    expect(shapeAt(store, S1, BUTTON).x).toBeCloseTo(cmToPt(1), 2);
    type('alt', 'Botão começar');
    expect(shapeAt(store, S1, BUTTON).alt).toBe('Botão começar');

    // cada gesto = uma entrada (nada coalesceu com outro campo)
    expect(store.getState().history.past.length).toBeGreaterThan(undos0 + 15);
    // desfazer tudo volta ao original
    while (store.getState().history.past.length > undos0) act(() => void store.getState().undo());
    expect(shapeAt(store, S1, BUTTON).fill).toEqual({ type: 'solid', color: '#4472C4' });
  });

  it('Imagem (transparência, correções, recolorir, cor transparente), Caixa de Texto e Plano de Fundo', async () => {
    const store = await openApp();
    selectObj(store, S1, [LOGO]);
    await slideShown(S1);
    act(() => store.getState().setView({ taskPane: 'format' }));
    await screen.findByTestId('format-pane');
    act(() => void fireEvent.click(pane().querySelector('[data-format-tab="picture"]')!));
    const img = () => readObject(store.getState().doc!, S1, LOGO) as ImageObject;
    const srcBefore = stageObj(LOGO)?.querySelector('img')?.getAttribute('src');

    slide('picture-transparency', 50);
    expect(img().image.alpha).toBe(0.5);
    await waitFor(() => expect(stageObj(LOGO)?.querySelector('img')?.style.opacity).toBe('0.5'));
    slide('picture-bright', 20);
    expect(img().image.colorOps).toEqual([{ op: 'lum', bright: 0.2, contrast: 0 }]);
    await choose('Recolorir', 'Escala de Cinza');
    expect(img().image.colorOps).toEqual([{ op: 'grayscale' }, { op: 'lum', bright: 0.2, contrast: 0 }]);
    await pickColor('Cor transparente', '#FFFFFF');
    expect(img().image.colorOps?.[0]).toEqual({ op: 'clrChange', from: '#FFFFFF', to: '#FFFFFF00' });
    // o corte original ficou; o palco pede a VARIANTE nova (chave = asset + hash das operações)
    expect(img().image.crop).toEqual({ l: 0, t: 0, r: 0.25, b: 0 });
    await waitFor(() => expect(stageObj(LOGO)?.querySelector('img')?.getAttribute('src')).not.toBe(srcBefore));

    // --- Caixa de Texto (a caixa de fala do slide 2)
    selectObj(store, S2, [BOX]);
    await slideShown(S2);
    act(() => void fireEvent.click(pane().querySelector('[data-format-tab="textbox"]')!));
    await choose('Alinhamento vertical', 'Inferior');
    expect(shapeAt(store, S2, BOX).text?.anchor).toBe('b');
    type('inset-l', '0,5 cm');
    expect(shapeAt(store, S2, BOX).text?.insets.l).toBeCloseTo(cmToPt(0.5), 2);
    act(() => void fireEvent.click(pane().querySelector('input[type="checkbox"]')!));
    expect(shapeAt(store, S2, BOX).text?.wrap).toBe(false);

    // --- Plano de Fundo (sem seleção): sólido no slide, depois "Aplicar a Todos"
    act(() => store.getState().select({ objects: [] }));
    await waitFor(() => expect(pane().getAttribute('data-format-mode')).toBe('background'));
    act(() => void fireEvent.click(pane().querySelector('input[data-fill-kind="solid"]')!));
    await pickColor('Cor do preenchimento', '#00B050');
    expect(store.getState().doc!.slides[S2]?.background).toEqual({ type: 'solid', color: '#00B050' });
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Aplicar a Todos' })));
    for (const s of Object.values(store.getState().doc!.slides))
      expect(s.background).toEqual({ type: 'solid', color: '#00B050' });

    // --- Design › Formatar Plano de Fundo COM a imagem selecionada: o preenchimento vai ao FUNDO do
    // slide (o painel mostra o fundo), nunca ao objeto; "Aplicar a Todos" copia o fundo novo
    selectObj(store, S1, [LOGO]);
    await slideShown(S1);
    const logoBefore = JSON.stringify(img());
    act(() => store.getState().setViewExt('format', { mode: 'background', tab: 'fill' }));
    await waitFor(() => expect(pane().getAttribute('data-format-mode')).toBe('background'));
    expect(screen.getByRole('button', { name: 'Formatar o objeto selecionado' })).toBeTruthy();
    expect(store.getState().selection.objects).toEqual([LOGO]);
    act(() => void fireEvent.click(pane().querySelector('input[data-fill-kind="gradient"]')!));
    expect(store.getState().doc!.slides[S1]?.background).toMatchObject({ type: 'gradient', kind: 'linear' });
    expect(JSON.stringify(img())).toBe(logoBefore);
    act(() => void fireEvent.click(pane().querySelector('input[data-fill-kind="pattern"]')!));
    const pattern = store.getState().doc!.slides[S1]?.background;
    expect(pattern).toMatchObject({ type: 'pattern', preset: 'pct50' });
    await pickColor('Cor do primeiro plano', '#C00000');
    expect(store.getState().doc!.slides[S1]?.background).toMatchObject({ type: 'pattern', fg: '#C00000' });
    expect(JSON.stringify(img())).toBe(logoBefore);
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Aplicar a Todos' })));
    const applied = store.getState().doc!.slides[S1]?.background;
    for (const s of Object.values(store.getState().doc!.slides)) expect(s.background).toEqual(applied);
    expect(JSON.stringify(img())).toBe(logoBefore);
  });

  it('Inserir imagem (bytes pendentes, mesmo arquivo = um asset) → Definir como Plano de Fundo; áudio → Reproduzir em Segundo Plano', async () => {
    const store = await openApp();
    selectObj(store, S2, []);
    await slideShown(S2);
    const env = { store, source: null, assets: null };
    const png = new File([pngBytes(4, 2)], 'cenario.png', { type: 'image/png' });
    const n0 = Object.keys(store.getState().doc!.project.assets).length;
    await act(async () => void (await insertImageFiles(env, [png])));
    await act(async () => void (await insertImageFiles(env, [png])));
    const assets = store.getState().doc!.project.assets;
    expect(Object.keys(assets)).toHaveLength(n0 + 1);
    const id = Object.keys(assets).find((k) => assets[k]?.originalName === 'cenario.png')!;
    expect(assets[id]).toMatchObject({ kind: 'image', mime: 'image/png', w: 4, h: 2, file: `assets/${id}.png` });
    expect(pendingAssetsOf(store).ids()).toEqual([id]);
    const imageId = store.getState().selection.objects[0]!;
    // natural: 4×2 px = 3×1,5 pt, centrado
    expect(readObject(store.getState().doc!, S2, imageId)).toMatchObject({
      kind: 'image',
      w: 3,
      h: 1.5,
      x: 478.5,
      y: 269.25,
    });
    await waitFor(() => expect(stageObj(imageId)?.querySelector('img')?.getAttribute('src') ?? '').toMatch(/^blob:/));
    // Definir como Plano de Fundo (menu/comando)
    act(() => store.getState().setView({ taskPane: 'format' }));
    const fp = await screen.findByTestId('format-pane');
    act(() => void fireEvent.click(fp.querySelector('[data-format-tab="picture"]')!));
    act(() => void fireEvent.click(screen.getByRole('button', { name: 'Definir como Plano de Fundo' })));
    expect(store.getState().doc!.slides[S2]?.background).toEqual({
      type: 'image',
      image: { asset: id },
      mode: 'stretch',
    });
    expect(readObject(store.getState().doc!, S2, imageId)).toBeNull();

    // --- áudio: insere (ícone oculto parado + Automaticamente) e vira música de fundo até o slide 4
    const wav = new File([wavBytes()], 'Tema Calmo.wav', { type: 'audio/wav' });
    await act(async () => void (await insertAudioFile(env, wav)));
    const audioId = store.getState().selection.objects[0]!;
    expect((readObject(store.getState().doc!, S2, audioId) as MediaObject).media).toMatchObject({
      type: 'audio',
      hideWhenStopped: true,
    });
    act(() => void store.getState().setView({ ribbonTab: 'playback' }));
    const bg = await screen.findByRole('button', { name: 'Reproduzir em Segundo Plano' });
    act(() => void fireEvent.click(bg));
    const dialog = await screen.findByRole('dialog', { name: 'Reproduzir em Segundo Plano' });
    expect(dialog.textContent).toMatch(/Tema Calmo\.wav/);
    // happy-dom: o MutationObserver do Tabster processa o `data-tabster` da janela DEPOIS do foco que o
    // Dialog do Fluent dá ao abrir — o modalizador nasce INATIVO e o Tabster põe `aria-hidden` na própria
    // janela (o botão some das consultas por papel). No Edge a ordem é a outra (E08 A5 clica o OK pelo
    // papel). Um foco DENTRO da janela já montada ativa o modalizador, como o primeiro foco no navegador.
    act(() => [...dialog.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === 'Cancelar')?.focus());
    await waitFor(() => expect(dialog.getAttribute('aria-hidden')).toBeNull());
    // W13 onda 1 (Pedido 5 da L01): sob carga o botão chega um instante depois da janela — esperar por ele
    const ok = await screen.findByRole('button', { name: 'OK' });
    act(() => void fireEvent.click(ok));
    const doc = store.getState().doc!;
    const track = doc.project.tracks.find((t) => t.title === 'Tema Calmo')!;
    expect(track).toBeTruthy();
    // do slide 2 até o último (padrão do seletor); o slide 1 continua em silêncio
    expect(doc.slides['demo.s256']?.bgm).toBeNull();
    for (const s of ['demo.s257', 'demo.s258', 'demo.s259']) expect(doc.slides[s]?.bgm).toEqual({ track: track.id });
    expect(readObject(doc, S2, audioId)).toBeNull();

    // --- Jogo › Músicas: onde a faixa toca, título, volume, repetir; excluir só sem uso
    act(() => store.getState().setView({ taskPane: 'music' }));
    const mp = await screen.findByTestId('music-pane');
    const card = mp.querySelector<HTMLElement>(`[data-track="${track.id}"]`)!;
    expect(card.querySelector('[data-range]')?.textContent).toMatch(/slides 2–4 \(3\)/);
    const title = card.querySelector<HTMLInputElement>(`[data-field="track-title-${track.id}"]`)!;
    act(() => void fireEvent.change(title, { target: { value: 'Tema da Praia' } }));
    act(() => void fireEvent.keyDown(title, { key: 'Enter' }));
    expect(store.getState().doc!.project.tracks.find((t) => t.id === track.id)?.title).toBe('Tema da Praia');
    act(() => void fireEvent.change(card.querySelector('input[type="range"]')!, { target: { value: '40' } }));
    expect(store.getState().doc!.project.tracks.find((t) => t.id === track.id)?.volume).toBe(0.4);
    act(() => void fireEvent.click(card.querySelector('input[type="checkbox"]')!));
    expect(store.getState().doc!.project.tracks.find((t) => t.id === track.id)?.loop).toBe(false);
    act(() => store.getState().select({ slide: 'demo.s259', slides: ['demo.s259'], objects: [] }));
    act(() => void fireEvent.click(card.querySelector('[data-range]')!));
    expect(store.getState().selection.slide).toBe('demo.s257');
    expect(card.querySelector<HTMLButtonElement>('button[aria-label="Excluir música"]')?.disabled).toBe(true);
  });

  it('controles da FAIXA: Preenchimento/Contorno/Efeitos/Tamanho, Correções/Cor/Transparência, Música do Slide, Reprodução', async () => {
    const store = await openApp();
    selectObj(store, S1, [BUTTON]);
    await slideShown(S1);
    act(() => store.getState().setView({ ribbonTab: 'shapeFormat' }));
    // o controle VISÍVEL (a faixa tem cópias escondidas só para medir a largura)
    const ctrl = async (id: string): Promise<HTMLElement> => {
      let el: HTMLElement | undefined;
      await waitFor(() => {
        el = [...document.querySelectorAll<HTMLElement>(`[data-control="${id}"]`)].find(
          (e) => !e.closest('[aria-hidden="true"]'),
        );
        expect(el).toBeTruthy();
      });
      return el!;
    };
    const openMenu = async (id: string): Promise<HTMLElement> => {
      const trigger = await ctrl(id);
      act(() => void fireEvent.click(trigger));
      let pop: HTMLElement | null = null;
      await waitFor(() => {
        pop = document.querySelector<HTMLElement>(`[data-control-popover="${id}"]`);
        expect(pop).toBeTruthy();
      });
      return pop!;
    };
    const option = async (id: string, opt: string): Promise<void> => {
      const pop = await openMenu(id);
      const el = pop.querySelector<HTMLElement>(`[data-option="${opt}"], [data-color="${opt}"]`);
      if (!el) throw new Error(`opção ${opt} não está em ${id}`);
      act(() => void fireEvent.click(el));
    };
    const shape = () => shapeAt(store, S1, BUTTON);

    await option('shape.fill.menu', '#FFC000');
    expect(shape().fill).toEqual({ type: 'solid', color: '#FFC000' });
    // a parte principal do botão aplica a última cor
    act(() => store.getState().undo());
    act(() => void fireEvent.click(document.querySelector('[data-split-main="shape.fill"]')!));
    expect(shape().fill).toEqual({ type: 'solid', color: '#FFC000' });
    await option('shape.fill.menu', 'gradient-dark');
    expect(shape().fill).toMatchObject({ type: 'gradient', kind: 'linear', angle: 90 });
    await option('shape.fill.menu', 'none');
    expect(shape().fill).toEqual({ type: 'none' });
    await option('shape.outline.menu', 'weight-6');
    expect(shape().line?.width).toBe(6);
    await option('shape.outline.menu', 'dash-sysDot');
    expect(shape().line?.dash).toBe('sysDot');
    await option('shape.outline.menu', 'arrow-both');
    expect([shape().line?.head, shape().line?.tail]).toEqual([{ type: 'triangle' }, { type: 'triangle' }]);
    await option('shape.outline.menu', 'none');
    expect('line' in shape()).toBe(false);
    await option('shape.effects', 'shadow-b');
    expect(shape().effects?.outerShadow?.dir).toBe(90);
    await option('shape.effects', 'glow-11');
    expect(shape().effects?.glow?.radius).toBe(11);
    await option('shape.effects', 'soft-25');
    expect(shape().effects?.softEdge).toEqual({ radius: 25 });
    await option('shape.effects', 'reflection-full');
    expect(shape().effects?.reflection?.endPos).toBe(0.9);
    await option('shape.effects', 'shadow-none');
    expect(shape().effects?.outerShadow).toBeUndefined();
    // Tamanho (cm)
    const h = (await ctrl('object.size')).querySelector<HTMLInputElement>('[data-field="height"]')!;
    act(() => void fireEvent.change(h, { target: { value: '2 cm' } }));
    act(() => void fireEvent.keyDown(h, { key: 'Enter' }));
    expect(shape().h).toBeCloseTo(cmToPt(2), 2);

    // --- imagem
    selectObj(store, S1, [LOGO]);
    act(() => store.getState().setView({ ribbonTab: 'pictureFormat' }));
    const img = () => readObject(store.getState().doc!, S1, LOGO) as ImageObject;
    const corrections = await openMenu('picture.corrections');
    act(() => void fireEvent.click(corrections.querySelector('[data-correction="0.2|-0.2"]')!));
    expect(img().image.colorOps).toEqual([{ op: 'lum', bright: 0.2, contrast: -0.2 }]);
    await option('picture.color', 'recolor-sepia');
    expect(img().image.colorOps).toEqual([
      { op: 'duotone', dark: '#3E2A14', light: '#F5E6C8' },
      { op: 'lum', bright: 0.2, contrast: -0.2 },
    ]);
    await option('picture.transparency', 'transparency-30');
    expect(img().image.alpha).toBe(0.7);

    // --- Música do Slide (Transições) nos slides selecionados
    act(() => {
      store.getState().select({ slide: S2, slides: [S2, 'demo.s258'], objects: [] });
      store.getState().setView({ ribbonTab: 'transitions' });
    });
    await option('slide.music', 'silence');
    expect(store.getState().doc!.slides[S2]?.bgm).toBeNull();
    expect(store.getState().doc!.slides['demo.s258']?.bgm).toBeNull();
    await option('slide.music', 'continue');
    expect('bgm' in store.getState().doc!.slides[S2]!).toBe(false);

    // --- Reprodução (áudio inserido)
    const env = { store, source: null, assets: null };
    const wav = new File([wavBytes()], 'Sino.wav', { type: 'audio/wav' });
    await act(async () => void (await insertAudioFile(env, wav, { start: 'none' })));
    const audioId = store.getState().selection.objects[0]!;
    const media = () => (readObject(store.getState().doc!, S2, audioId) as MediaObject).media;
    act(() => store.getState().setView({ ribbonTab: 'playback' }));
    await option('playback.volume', 'volume-0.25');
    expect(media().volume).toBe(0.25);
    const across = await ctrl('playback.acrossSlides');
    act(() => void fireEvent.click(across.querySelector('input') ?? across));
    expect(media().playAcrossSlides).toBe(999);
    const start = (await ctrl('playback.start')).querySelector<HTMLElement>('[role="combobox"]')!;
    act(() => void fireEvent.click(start));
    act(() => void fireEvent.click(screen.getByRole('option', { name: 'Ao Ser Clicado' })));
    const tl = store.getState().doc!.slides[S2]!.timeline!;
    expect(tl.interactive?.some((q) => q.trigger === audioId)).toBe(true);
    // slide de fala: o ícone passa a receber o toque
    expect((readObject(store.getState().doc!, S2, audioId) as MediaObject).ui).toBe(true);
  });
});

/** PNG mínimo válido (RGB, `w × h`, um IDAT de bytes zerados — só o cabeçalho importa aqui). */
function pngBytes(w: number, h: number): Uint8Array<ArrayBuffer> {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const be = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const ihdr = [...be(13), ...[0x49, 0x48, 0x44, 0x52], ...be(w), ...be(h), 8, 2, 0, 0, 0, 0, 0, 0, 0];
  const iend = [...be(0), 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  return new Uint8Array([...sig, ...ihdr, ...iend]);
}

/** WAV mínimo (cabeçalho RIFF/WAVE). */
function wavBytes(): Uint8Array<ArrayBuffer> {
  const s =
    'RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x44\xac\x00\x00\x88\x58\x01\x00\x02\x00\x10\x00data\x00\x00\x00\x00';
  return new Uint8Array([...s].map((c) => c.charCodeAt(0)));
}
