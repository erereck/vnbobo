/**
 * E14 — CORREÇÃO FINAL (W7): os achados do verificador independente, cada um com o teste que FALHA sem a correção.
 *
 * - O placar (Rótulo de Variável) nascia PRETO em qualquer fundo (no Fim escuro do modelo, ~1,2:1) e a faixa não
 *   agia nele: agora a cor nasce legível sobre o que está atrás (`actions/contrast.ts`) e Fonte/Tamanho/Cor/N/I/S
 *   formatam o `control.style` (Parágrafo, não); "Ver como Celular" avisa de um rótulo com pouco contraste.
 * - Ctrl+B (Salvar do perfil português) com o texto EM EDIÇÃO era engolido pelo ProseMirror (`captureKeyDown`): a
 *   sessão de texto devolve ao app a tecla que não usou (`yieldKeyToApp`) e o Salvar roda com o pendente gravado.
 * - O menu do botão direito de uma forma tinha 24 itens (rolava num laptop): os que não valem para o objeto SOMEM
 *   (`hideWhenDisabled`/`hideWhen`) e o grupo do Link sobe.
 * - "Nome do jogo" (Arquivo › Novo): o clique seleciona o nome sugerido.
 * - Fonte/Tamanho da faixa: a seta das caixas com nome em português.
 */
// @vitest-environment happy-dom
import { FluentProvider } from '@fluentui/react-components';
import type { ControlObject, ShapeObject, Slide } from '@vnbobo/format';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { armControl } from '../src/actions/controls.overlay.tsx';
import { backdropColorAt, contrastRatio, legibleOn, legibleTextColorAt } from '../src/actions/contrast.ts';
import { EditorEnvProvider, type EditorEnv } from '../src/app/env.tsx';
import { NewProjectForm } from '../src/app/backstage/Forms.tsx';
import { menuItems } from '../src/app/menus/contrib.ts';
import { visibleMenuGroups } from '../src/app/menus/ContextMenu.tsx';
import { createRegistry } from '../src/commands-ui/builtin.ts';
import { UiCommandRegistry } from '../src/commands-ui/registry.ts';
import { handleShortcut, yieldKeyToApp } from '../src/commands-ui/shortcuts.ts';
import { textShortcut } from '../src/commands-ui/text.commands.ts';
import { CONTROL_TEXT_STYLE, insertControl, setLink } from '../src/doc/commands/actions.ts';
import { setBackground } from '../src/doc/commands/format.ts';
import { addVariable } from '../src/doc/commands/variables.ts';
import { readObject, viewSlide } from '../src/doc/slide-view.ts';
import type { EditorStore } from '../src/doc/store.ts';
import { customInsertOf } from '../src/insert/tool.ts';
import { lowContrastMessage } from '../src/preview/legibility.ts';
import { RIBBON_CONTROLS } from '../src/text/font.ribbon.tsx';
import { applyRunChange, canFormatParagraph, canFormatText, textFormatState } from '../src/text/format.ts';
import { TextEditSession } from '../src/text/session.ts';
import { textFormatKey } from '../src/text/use-text-format.ts';
import { fixtureStore } from './support.ts';

const sessions: TextEditSession[] = [];
afterEach(() => {
  for (const s of sessions.splice(0)) s.close('other', false);
  cleanup();
  document.body.innerHTML = '';
});

const envOf = (store: EditorStore): EditorEnv => ({ store, source: null, assets: null });
const DARK = 'demo.s256'; // fundo sólido #1F2A44, imagem em 380,60 e forma azul #4472C4 em 380,320
const IMAGE_BG = 'demo.s257'; // fundo de imagem
const TEXT_SLIDE = 'demo.s259'; // forma de texto SEM link e sem preenchimento
const TEXT_SHAPE = 'demo.s259/2';

/** Põe um Rótulo de Variável pela interface (a janela já escolheu o texto): arma e "clica" no palco. */
function placeLabel(store: EditorStore, slide: string, box: { x: number; y: number; w: number; h: number }): string {
  const env = envOf(store);
  const st = store.getState();
  if (!st.doc!.project.variables.some((v) => v.name === 'Placar'))
    st.dispatch(addVariable, { name: 'Placar', type: 'number' });
  st.select({ slide, slides: [slide], objects: [] });
  armControl(env, { type: 'label', text: 'Pontos: {Placar}', style: { ...CONTROL_TEXT_STYLE } });
  customInsertOf(store)!.create(env, box);
  const id = store.getState().selection.objects[0]!;
  expect(readObject(store.getState().doc!, slide, id)?.kind).toBe('control');
  return id;
}

const labelOf = (store: EditorStore, slide: string, id: string): ControlObject =>
  readObject(store.getState().doc!, slide, id) as ControlObject;

describe('contraste do texto de um controle novo', () => {
  it('preto ou branco pelo maior contraste (WCAG)', () => {
    expect(legibleOn('#1E1E1E')).toBe('#FFFFFF'); // o Fim do modelo Novela visual
    expect(legibleOn('#F3D9B1')).toBe('#000000');
    expect(contrastRatio('#000000', '#1E1E1E')).toBeLessThan(1.5); // o achado: ~1,2:1
    expect(contrastRatio('#FFFFFF', '#1E1E1E')).toBeGreaterThan(15);
  });

  it('o que está atrás: a forma de cima opaca, senão o fundo; imagem = desconhecida', () => {
    const { store } = fixtureStore();
    const slide = viewSlide(store.getState().doc, DARK)!;
    expect(backdropColorAt(slide, 20, 20)).toBe('#1F2A44');
    expect(backdropColorAt(slide, 480, 350)).toBe('#4472C4');
    expect(backdropColorAt(slide, 480, 160)).toBeNull(); // sobre a imagem
    expect(backdropColorAt(viewSlide(store.getState().doc, IMAGE_BG)!, 20, 200)).toBeNull();
    expect(legibleTextColorAt(slide, { x: 0, y: 0, w: 160, h: 36 })).toBe('#FFFFFF');
    expect(legibleTextColorAt(slide, { x: 400, y: 120, w: 160, h: 36 })).toBe('#000000');
  });

  it('Inserir › Rótulo de Variável no fundo ESCURO nasce branco; no claro, preto', () => {
    const { store } = fixtureStore();
    const dark = placeLabel(store, DARK, { x: 20, y: 20, w: 160, h: 36 });
    expect(labelOf(store, DARK, dark).control.style).toEqual({ font: 'Calibri', size: 18, color: '#FFFFFF' });
    store.getState().dispatch(setBackground, { slides: [DARK], fill: { type: 'solid', color: '#F3D9B1' } });
    const light = placeLabel(store, DARK, { x: 20, y: 100, w: 160, h: 36 });
    expect(labelOf(store, DARK, light).control.style?.color).toBe('#000000');
  });

  it('"Ver como Celular" avisa do rótulo com pouco contraste (o tamanho sozinho dizia "legíveis")', () => {
    const { store } = fixtureStore();
    const id = placeLabel(store, DARK, { x: 20, y: 20, w: 160, h: 36 });
    expect(lowContrastMessage(viewSlide(store.getState().doc, DARK) as Slide)).toBeNull();
    store.getState().select({ slide: DARK, slides: [DARK], objects: [id] });
    store.getState().setView({ focus: 'canvas' });
    applyRunChange(envOf(store), { kind: 'patch', set: { color: '#000000' } }, 'Cor da Fonte');
    expect(lowContrastMessage(viewSlide(store.getState().doc, DARK) as Slide)).toMatch(
      /^1 rótulo tem pouco contraste com o fundo \(1,\d:1 — Rótulo de Variável/,
    );
  });
});

describe('Página Inicial › Fonte num Rótulo de Variável', () => {
  it('com o rótulo selecionado: Fonte/Cor/Negrito ligados, Parágrafo não; tudo grava `control.style` e desfaz', async () => {
    const { store } = fixtureStore();
    const env = envOf(store);
    const reg = createRegistry();
    const id = placeLabel(store, DARK, { x: 20, y: 20, w: 160, h: 36 });
    store.getState().select({ slide: DARK, slides: [DARK], objects: [id] });
    store.getState().setView({ focus: 'canvas' });
    expect(canFormatText(env)).toBe(true);
    expect(canFormatParagraph(env)).toBe(false);
    expect(textFormatKey(env).startsWith('f')).toBe(true); // a faixa: Fonte ligada, Parágrafo desligado
    expect(textFormatState(env)).toMatchObject({ font: 'Calibri', size: 18, color: '#FFFFFF', bold: false });
    expect(reg.isEnabled(reg.get('text.bold')!, env)).toBe(true);
    expect(reg.isEnabled(reg.get('text.alignCenter')!, env)).toBe(false);
    await reg.run('text.bold', env);
    expect(labelOf(store, DARK, id).control.style).toMatchObject({ bold: true, color: '#FFFFFF' });
    applyRunChange(env, { kind: 'patch', set: { color: '#FFC000' } }, 'Cor da Fonte');
    applyRunChange(env, { kind: 'patch', set: { font: 'Comic Sans MS' } }, 'Fonte');
    await reg.run('text.grow', env);
    const style = labelOf(store, DARK, id).control.style!;
    expect(style).toMatchObject({ bold: true, color: '#FFC000', font: 'Comic Sans MS' });
    expect(style.size).toBeGreaterThan(18);
    // a substituta livre entra no MESMO comando (DECISOES #7: nada da Microsoft é hospedado)
    expect(store.getState().doc!.project.fonts.substitutions['Comic Sans MS']?.family).toBe('Comic Relief');
    expect(textFormatState(env)).toMatchObject({ color: '#FFC000', bold: true });
    for (let i = 0; i < 4; i++) store.getState().undo();
    expect(labelOf(store, DARK, id).control.style).toEqual({ font: 'Calibri', size: 18, color: '#FFFFFF' });
  });

  it('rótulo SEM estilo (opcional no formato): parte do que o render desenha (Arial preto, 55 % da altura)', () => {
    const { store } = fixtureStore();
    const env = envOf(store);
    const st = store.getState();
    st.dispatch(addVariable, { name: 'Placar', type: 'number' });
    st.dispatch(insertControl, {
      slide: DARK,
      box: { x: 20, y: 20, w: 160, h: 40 },
      control: { type: 'label', text: '{Placar}' },
    });
    const id = store.getState().selection.objects[0]!;
    store.getState().setView({ focus: 'canvas' });
    expect(textFormatState(env)).toMatchObject({ font: 'Arial', size: 22, color: '#000000' });
    applyRunChange(env, { kind: 'patch', set: { color: '#FFFFFF' } }, 'Cor da Fonte');
    expect(labelOf(store, DARK, id).control.style).toEqual({ font: 'Arial', size: 22, color: '#FFFFFF' });
  });

  it('forma + rótulo selecionados juntos: um comando só (uma entrada no desfazer)', () => {
    const { store } = fixtureStore();
    const env = envOf(store);
    const id = placeLabel(store, DARK, { x: 20, y: 20, w: 160, h: 36 });
    store.getState().select({ slide: DARK, slides: [DARK], objects: [id, 'demo.s256/3'] });
    store.getState().setView({ focus: 'canvas' });
    expect(canFormatParagraph(env)).toBe(true);
    applyRunChange(env, { kind: 'patch', set: { italic: true } }, 'Itálico');
    expect(labelOf(store, DARK, id).control.style?.italic).toBe(true);
    const shape = readObject(store.getState().doc!, DARK, 'demo.s256/3') as ShapeObject;
    expect(shape.text!.paragraphs.every((p) => p.runs.every((r) => r.italic))).toBe(true);
    store.getState().undo();
    expect(labelOf(store, DARK, id).control.style?.italic).toBeUndefined();
  });
});

describe('Ctrl+B (Salvar, perfil português) com o texto EM EDIÇÃO', () => {
  function openSession() {
    const { store } = fixtureStore();
    const slide = 'demo.s257';
    const box = 'demo.s257/5';
    store.getState().select({ slide, slides: [slide], objects: [box] });
    store.getState().setView({ focus: 'canvas', editingText: box, keyboardProfile: 'pt' });
    const env = envOf(store);
    const element = document.createElement('div');
    document.body.appendChild(element);
    const session = new TextEditSession({
      store,
      slide,
      id: box,
      element,
      idleMs: 10_000,
      shortcut: (key) => textShortcut(env, key),
      start: { mode: 'end' },
    });
    sessions.push(session);
    return { store, env, session, slide, box };
  }
  const press = (el: HTMLElement, key: string): KeyboardEvent => {
    // `keyCode`: o `captureKeyDown` do ProseMirror olha o código da tecla (o happy-dom não o deduz do `key`)
    const e = new KeyboardEvent('keydown', {
      key,
      keyCode: key.toUpperCase().charCodeAt(0),
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    el.dispatchEvent(e);
    return e;
  };

  it('o ProseMirror segura a tecla do navegador, mas ela chega ao Salvar — com o digitado gravado antes', () => {
    const { store, env, session, slide, box } = openSession();
    session.view.dispatch(session.view.state.tr.insertText(' X1'));
    expect(session.pending).toBe(true);
    let saved = 0;
    let textAtSave = '';
    const reg = new UiCommandRegistry('pt').register({
      id: 'file.save',
      label: 'Salvar',
      keys: ['Ctrl+S'],
      keysByProfile: { pt: ['Ctrl+B'] },
      global: true,
      run: (e) => {
        saved++;
        const o = readObject(e.store.getState().doc!, slide, box) as ShapeObject;
        textAtSave = o.text!.paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n');
      },
    });
    const e = press(session.view.dom, 'b');
    expect(e.defaultPrevented).toBe(true); // nada de negrito do navegador
    expect(handleShortcut(e, reg, env)).toBe('ran');
    expect(saved).toBe(1);
    expect(textAtSave.endsWith(' X1')).toBe(true); // o pendente entrou ANTES de gravar
    const o = readObject(store.getState().doc!, slide, box) as ShapeObject;
    // Ctrl+B não é negrito no pt: o trecho digitado continua como estava
    const typed = o.text!.paragraphs.flatMap((p) => p.runs).find((r) => r.text.includes('X1'));
    expect(typed?.bold).toBeFalsy();
  });

  it('Ctrl+N (o negrito do pt) continua do texto: a tecla NÃO sobe', () => {
    const { session } = openSession();
    const reg = createRegistry();
    const e = press(session.view.dom, 'n');
    expect(e.defaultPrevented).toBe(true);
    expect(handleShortcut(e, reg, envOf(session['store'] as EditorStore))).toBe('none');
  });

  it('o roteador continua ignorando a tecla que um campo TRATOU (sem a marca)', () => {
    const { store } = fixtureStore();
    const e = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, cancelable: true });
    e.preventDefault();
    expect(handleShortcut(e, createRegistry(), envOf(store))).toBe('none');
    const y = new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, cancelable: true });
    y.preventDefault();
    yieldKeyToApp(y);
    let ran = false;
    const reg = new UiCommandRegistry('pt').register({
      id: 'file.save',
      label: 'Salvar',
      keysByProfile: { pt: ['Ctrl+B'] },
      global: true,
      run: () => void (ran = true),
    });
    expect(handleShortcut(y, reg, envOf(store))).toBe('ran');
    expect(ran).toBe(true);
  });
});

describe('menu do botão direito de uma forma', () => {
  const visibleIds = (store: EditorStore): string[] =>
    visibleMenuGroups('object', createRegistry(), envOf(store)).flatMap((g) => g.map((i) => i.command));

  it('forma de texto: some o que é de imagem, áudio, grupo e link inexistente; o Link fica perto do topo', () => {
    const { store } = fixtureStore();
    store.getState().select({ slide: TEXT_SLIDE, slides: [TEXT_SLIDE], objects: [TEXT_SHAPE] });
    store.getState().setView({ focus: 'canvas' });
    const ids = visibleIds(store);
    for (const gone of [
      'picture.change',
      'picture.setAsBackground',
      'playback.background',
      'object.group',
      'object.ungroup',
      'link.edit',
      'link.remove',
    ])
      expect(ids).not.toContain(gone);
    expect(ids).toEqual(expect.arrayContaining(['clipboard.cut', 'text.edit', 'insert.link', 'format.object']));
    expect(ids.indexOf('insert.link')).toBeLessThan(ids.indexOf('clipboard.formatPainter'));
    // (18 desde que a V03 ligou a camada de VN: "Criar layout a partir da seleção…" vale em todo projeto — a
    // altura no laptop é conferida no Edge pelo roteiro dos novatos do E14)
    expect(ids.length).toBeLessThanOrEqual(18);
    // todas as que sobraram estão HABILITADAS (nada esmaecido que não vale para a forma)
    const reg = createRegistry();
    const disabled = ids.filter((c) => !reg.isEnabled(reg.get(c)!, envOf(store)));
    expect(disabled).toEqual([]);
  });

  it('botão com link: "Editar Link…" e "Remover Link" no lugar de "Link"; sem "Marcar como Caixa de Fala"', () => {
    const { store } = fixtureStore();
    // a forma de texto da fixture (sem link) vira um botão (link para outro slide)
    store.getState().select({ slide: TEXT_SLIDE, slides: [TEXT_SLIDE], objects: [TEXT_SHAPE] });
    store.getState().setView({ focus: 'canvas' });
    const before = visibleIds(store);
    expect(before).toContain('speech.markDialogue'); // forma de texto sem link: pode ser a caixa de fala
    expect(before).toContain('insert.link');
    store
      .getState()
      .dispatch(setLink, { slide: TEXT_SLIDE, ids: [TEXT_SHAPE], target: { kind: 'slide', slide: 'demo.s258' } });
    const after = visibleIds(store);
    expect(after).toEqual(expect.arrayContaining(['link.edit', 'link.remove', 'game.actionSettings']));
    expect(after).not.toContain('insert.link');
    expect(after).not.toContain('speech.markDialogue');
    expect(after).not.toContain('speech.markSpeaker');
    expect(after.indexOf('link.edit')).toBeLessThan(after.indexOf('format.object'));
    expect(after.length).toBeLessThan(menuItems('object').length - 7);
  });

  it('as definições: Agrupar/Desagrupar juntos (antes o "Editar Texto" ficava no meio deles)', () => {
    const ids = menuItems('object').map((i) => i.command);
    expect(ids.indexOf('object.ungroup') - ids.indexOf('object.group')).toBe(1);
  });
});

describe('Arquivo › Novo e a faixa', () => {
  it('clicar no "Nome do jogo" seleciona o nome sugerido (digitar troca, não emenda)', async () => {
    const { store } = fixtureStore();
    render(
      <FluentProvider>
        <EditorEnvProvider env={envOf(store)}>
          <NewProjectForm fetcher={(async () => new Response('[]')) as typeof fetch} />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const input = screen.getByLabelText('Nome do jogo') as HTMLInputElement;
    act(() => {
      fireEvent.mouseDown(input);
      input.focus();
      fireEvent.focus(input);
    });
    const up = fireEvent.mouseUp(input);
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(up).toBe(false); // o mouseup do clique que deu o foco não desfaz a seleção
    // com o foco já no campo, o clique seguinte põe o cursor (não segura o mouseup)
    fireEvent.mouseDown(input);
    expect(fireEvent.mouseUp(input)).toBe(true);
  });

  it('as setas das caixas Fonte e Tamanho da Fonte têm nome em português', () => {
    const { store } = fixtureStore();
    store.getState().select({ slide: DARK, slides: [DARK], objects: ['demo.s256/3'] });
    store.getState().setView({ focus: 'canvas' });
    const env = envOf(store);
    const Family = RIBBON_CONTROLS.find((c) => c.id === 'font.family')!.component!;
    const Size = RIBBON_CONTROLS.find((c) => c.id === 'font.size')!.component!;
    render(
      <FluentProvider>
        <EditorEnvProvider env={env}>
          <Family env={env} size="small" />
          <Size env={env} size="small" />
        </EditorEnvProvider>
      </FluentProvider>,
    );
    const names = [...document.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label'));
    expect(names).toEqual(expect.arrayContaining(['Abrir lista de fontes', 'Abrir lista de tamanhos']));
    expect(names.filter((n) => /^Open\b/.test(n ?? ''))).toEqual([]);
  });
});
