/**
 * Comandos de interface: registro (planejado × real), controles da faixa, atalhos (forma
 * canônica, foco em campo de texto, Ctrl+D slide × objeto, prioridade por escopo, teclas do
 * navegador seguradas, modal) e pesquisa.
 */
import { describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { animationExt, setAnimationExt } from '../src/animation/view.ts';
import { createRegistry, PLANNED_COMMANDS } from '../src/commands-ui/builtin.ts';
import { pendingNote, UiCommandRegistry, type UiCommand } from '../src/commands-ui/registry.ts';
import {
  handleShortcut,
  isInteractiveTarget,
  isTypingTarget,
  RESERVED_BROWSER_KEYS,
  shortcutOf,
} from '../src/commands-ui/shortcuts.ts';
import { orderedSlideIds } from '../src/doc/model.ts';
import { menuItems } from '../src/app/menus/contrib.ts';
import { collapsePlan, COLLAPSED_GROUP_W } from '../src/ribbon/adaptive.ts';
import { createControlRegistry, PLANNED_CONTROLS } from '../src/ribbon/controls.ts';
import { RIBBON_TABS, ribbonItemIds } from '../src/ribbon/tabs.ts';
import { fixtureStore } from './support.ts';

const envOf = (store: EditorEnv['store']): EditorEnv => ({ store, source: null, assets: null });
const key = (k: string, mods: Partial<Record<'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey', boolean>> = {}) =>
  new KeyboardEvent('keydown', { key: k, ...mods, cancelable: true });
function on(e: KeyboardEvent, target: EventTarget): KeyboardEvent {
  Object.defineProperty(e, 'target', { value: target });
  return e;
}

describe('registro de comandos e controles da faixa', () => {
  it('todo botão e todo controle da faixa (e do acesso rápido) estão registrados', () => {
    const reg = createRegistry();
    const controls = createControlRegistry();
    const { commands, controls: controlIds } = ribbonItemIds();
    expect(commands.filter((id) => !reg.get(id))).toEqual([]);
    expect(controlIds.filter((id) => !controls.get(id))).toEqual([]);
    // nenhum planejado "solto" (registrado mas fora da faixa e sem atalho)
    const used = new Set(controlIds);
    expect(PLANNED_CONTROLS.filter((c) => !used.has(c.id)).map((c) => c.id)).toEqual([]);
  });

  it('itens de menu de contexto (contribuições por tarefa) apontam para comandos registrados', () => {
    const reg = createRegistry();
    const items = (['thumbnails', 'section', 'canvas', 'object', 'selectionPane', 'animationPane'] as const).flatMap(
      (m) => menuItems(m),
    );
    expect(items.length).toBeGreaterThan(0);
    expect(items.filter((i) => !reg.get(i.command)).map((i) => i.command)).toEqual([]);
    expect(menuItems('thumbnails').map((i) => i.command)).toContain('speech.newLine');
  });

  it('abas: as do PowerPoint em pt-BR ("Desenhar", grupo "Edição") e as contextuais', () => {
    expect(RIBBON_TABS.map((t) => t.label)).toEqual([
      'Página Inicial',
      'Inserir',
      'Desenhar',
      'Design',
      // Efeitos Artísticos (27/10): aba não contextual entre Design e Transições
      'Efeitos Artísticos',
      'Transições',
      'Animações',
      'Apresentação de Slides',
      'Jogo',
      'Exibir',
      'Desenvolvedor',
      'Formato da Forma',
      'Formato da Imagem',
      'Reprodução',
      // F6 (L01): guia contextual do componente (a seleção é a raiz ou parte de um componente)
      'Componente',
    ]);
    const home = RIBBON_TABS[0]!;
    expect(home.groups.map((g) => g.label)).toContain('Edição');
    const { store } = fixtureStore();
    const env = envOf(store);
    const shapeTab = RIBBON_TABS.find((t) => t.id === 'shapeFormat')!;
    expect(shapeTab.contextual!.when(env)).toBe(false);
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: ['demo.s256/3'] });
    expect(shapeTab.contextual!.when(env)).toBe(true);
    expect(RIBBON_TABS.find((t) => t.id === 'pictureFormat')!.contextual!.when(env)).toBe(false);
  });

  it('faixa adaptativa: recolhe da direita para a esquerda até caber; grupos estreitos ficam', () => {
    expect(collapsePlan([200, 300, 250], 1000)).toEqual([false, false, false]);
    expect(collapsePlan([200, 300, 250], 600)).toEqual([false, false, true]);
    expect(collapsePlan([200, 300, 250], 420)).toEqual([false, true, true]);
    expect(collapsePlan([200, 60, 250], 300)).toEqual([true, false, true]);
    expect(collapsePlan([0, 0], 0)).toEqual([false, false]); // sem medida (happy-dom): nada recolhe
    // prioridade: o grupo marcado para recolher primeiro sai antes dos da direita
    expect(collapsePlan([200, 300, 250], 650, 76, [2, 0, 0])).toEqual([true, false, false]);
    expect(collapsePlan([200, 300, 250], 460, 76, [2, 0, 1])).toEqual([true, false, true]);
    expect(COLLAPSED_GROUP_W).toBeGreaterThan(40);
  });

  it('comando real substitui o planejado (e o atalho dele); dois reais = erro', () => {
    // perfil em inglês: Ctrl+B = negrito (no português, Ctrl+B = salvar — teste próprio abaixo)
    const reg = new UiCommandRegistry('en').register(...PLANNED_COMMANDS);
    const { store } = fixtureStore();
    expect(reg.isEnabled(reg.get('text.bold')!, envOf(store))).toBe(false);
    let ran = 0;
    const real: UiCommand = { id: 'text.bold', label: 'Negrito', keys: ['Ctrl+B'], run: () => void ran++ };
    reg.register(real);
    expect(reg.get('text.bold')).toBe(real);
    expect(reg.forKey('Ctrl+B')).toEqual([real]);
    expect(reg.run('text.bold', envOf(store))).toBe(true);
    expect(ran).toBe(1);
    // um planejado que chega depois não derruba o real
    reg.register({ id: 'text.bold', label: 'x', pending: 'E09', run: () => undefined });
    expect(reg.get('text.bold')).toBe(real);
    expect(() => reg.register({ ...real })).toThrow(/duplicado/);
  });

  it('pesquisa ignora acento e caixa e lista também os planejados', () => {
    const reg = createRegistry();
    expect(reg.search('transicao').map((c) => c.id)).toContain('transition.preview');
    expect(reg.search('NOVO SLIDE').map((c) => c.id)).toContain('slide.new');
    expect(reg.search('negrito').map((c) => c.id)).toEqual(['text.bold']);
    expect(reg.search('  ')).toEqual([]);
  });

  it('texto de "em breve": com a tarefa só no build de desenvolvimento', () => {
    expect(pendingNote({ pending: 'E12' }, true)).toBe('em breve (tarefa E12)');
    expect(pendingNote({ pending: 'E12' }, false)).toBe('em breve');
    expect(pendingNote({}, true)).toBe('');
  });
});

describe('atalhos', () => {
  it('forma canônica', () => {
    expect(shortcutOf({ key: 'd', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBe('Ctrl+D');
    expect(shortcutOf({ key: 'Z', ctrlKey: true, metaKey: false, altKey: false, shiftKey: true })).toBe('Ctrl+Shift+Z');
    expect(shortcutOf({ key: 'F5', ctrlKey: false, metaKey: false, altKey: false, shiftKey: true })).toBe('Shift+F5');
    expect(shortcutOf({ key: 'Control', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false })).toBeNull();
  });

  it('campo de texto: só atalhos globais; as teclas perigosas do navegador ficam seguradas', () => {
    const input = document.createElement('input');
    const div = document.createElement('div');
    div.contentEditable = 'true';
    expect(isTypingTarget(input)).toBe(true);
    expect(isTypingTarget(document.createElement('textarea'))).toBe(true);
    expect(isTypingTarget(document.createElement('button'))).toBe(false);
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    expect(handleShortcut(on(key('m', { ctrlKey: true }), input), reg, env)).toBe('blocked'); // segura, não cria slide
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(4);
    expect(handleShortcut(on(key('a', { ctrlKey: true }), input), reg, env)).toBe('none'); // selecionar o texto
    expect(handleShortcut(on(key('r', { ctrlKey: true }), input), reg, env)).toBe('blocked'); // nada de recarregar
    // global (Do Começo, real desde o E12): vale mesmo no campo de texto e nunca chega ao navegador
    expect(handleShortcut(on(key('F5'), input), reg, env)).not.toBe('none');
  });

  it('teclas de comando planejado ou desabilitado NUNCA chegam ao navegador', () => {
    const { store } = fixtureStore();
    // planejado SINTÉTICO (o F5, exemplo antigo, é real desde o E12 — pedido 1 do E12, W6)
    const planned: UiCommand = {
      id: 'test.planned',
      label: 'Planejado de teste',
      keys: ['F9'],
      pending: 'E99',
      run() {},
    };
    const reg = createRegistry([planned]);
    const env = envOf(store);
    expect(handleShortcut(key('F9'), reg, env)).toBe('pending');
    expect(store.getState().messages.at(-1)?.text).toBe('Planejado de teste: em breve (tarefa E99).');
    for (const k of [
      key('s', { ctrlKey: true }),
      key('F5', { shiftKey: true }),
      key('F12'),
      key('r', { ctrlKey: true }),
      key('f', { ctrlKey: true }),
      key('h', { ctrlKey: true }),
      key('ArrowLeft', { altKey: true }),
    ]) {
      expect(handleShortcut(k, reg, env), shortcutOf(k) ?? '').not.toBe('none');
    }
    for (const k of ['Ctrl+P', 'Ctrl+J', 'Ctrl+L', 'Alt+Home', 'F1', 'F6', 'F7', 'Ctrl+Shift+C']) {
      expect(RESERVED_BROWSER_KEYS.has(k), k).toBe(true);
    }
    expect(handleShortcut(key('p', { ctrlKey: true }), reg, env)).toBe('blocked');
    expect(handleShortcut(key('x'), reg, env)).toBe('none');
    // Falante (Ctrl+1..9) num campo de texto qualquer (Anotações): segurado, não troca de aba (pedido 1 do E15, W6)
    const notes = document.createElement('textarea');
    for (const d of ['1', '5', '9'])
      expect(handleShortcut(on(key(d, { ctrlKey: true }), notes), reg, env), `Ctrl+${d}`).toBe('blocked');
  });

  it('Esc com o Pincel de Animação armado e nada selecionado desarma o pincel (pedido 2 do E10, W6)', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: [] });
    store.getState().setView({ focus: 'canvas' });
    setAnimationExt(env, { painter: { slide: 'demo.s256', object: 'demo.s256/3', sticky: true } });
    expect(handleShortcut(key('Escape'), reg, env)).toBe('ran');
    expect(animationExt(store.getState().view).painter).toBeNull();
    // desarmado, o Esc sem seleção não é de ninguém
    expect(handleShortcut(key('Escape'), reg, env)).not.toBe('ran');
  });

  it('Ctrl+D: duplica o SLIDE com foco nas miniaturas e o OBJETO com foco no palco', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    expect(handleShortcut(key('d', { ctrlKey: true }), reg, env)).toBe('ran');
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(5);
    store.getState().select({ slide: 'demo.s256', slides: ['demo.s256'], objects: ['demo.s256/3'] });
    store.getState().setView({ focus: 'canvas' });
    expect(handleShortcut(key('d', { ctrlKey: true }), reg, env)).toBe('ran');
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(5);
    expect(store.getState().doc!.slides['demo.s256']!.objects).toHaveLength(3);
  });

  it('Delete/Backspace: objeto no palco, slide nas miniaturas; Enter nas miniaturas = Novo Slide', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    const count = (): number => orderedSlideIds(store.getState().doc!.project).length;
    // palco sem seleção: a tecla é do editor, mas não exclui o slide
    store.getState().setView({ focus: 'canvas' });
    expect(handleShortcut(key('Delete'), reg, env)).toBe('blocked');
    expect(count()).toBe(4);
    // o BOTÃO "Excluir Slide" fica habilitado com o foco no palco
    expect(reg.isEnabled(reg.get('slide.delete')!, env)).toBe(true);
    store.getState().setView({ focus: 'slides' });
    store.getState().select({ slide: 'demo.s259', slides: ['demo.s259'] });
    expect(handleShortcut(key('Backspace'), reg, env)).toBe('ran');
    expect(count()).toBe(3);
    expect(handleShortcut(key('Enter'), reg, env)).toBe('ran');
    expect(count()).toBe(4);
    // Enter num botão (da faixa) é do botão
    expect(handleShortcut(on(key('Enter'), document.createElement('button')), reg, env)).toBe('none');
    expect(isInteractiveTarget(document.createElement('button'))).toBe(true);
  });

  it('Excluir Slide com links de outros slides: redireciona os links (1 desfazer) e avisa', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    store.getState().select({ slide: 'demo.s257', slides: ['demo.s257'] });
    expect(reg.run('slide.delete', env)).toBe(true);
    const doc = store.getState().doc!;
    const button = doc.slides['demo.s256']!.objects.find((o) => o.id === 'demo.s256/3')!;
    expect(button.on?.click?.[1]).toEqual({ do: 'goto', slide: 'demo.s259' });
    expect(store.getState().messages.at(-1)?.text).toBe(
      '1 link que levava ao slide excluído agora leva ao slide 3 (Ctrl+Z desfaz).',
    );
    expect(store.getState().history.past).toHaveLength(1);
  });

  it('Backstage/modal: só os globais; o documento escondido não é editado', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    expect(handleShortcut(key('d', { ctrlKey: true }), reg, env, { modal: true })).toBe('blocked');
    expect(handleShortcut(key('Delete'), reg, env, { modal: true })).toBe('none');
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(4);
    expect(handleShortcut(key('F1', { ctrlKey: true }), reg, env, { modal: true })).toBe('ran'); // global
  });

  it('prioridade por escopo, não pela ordem de registro (Esc da prévia vence limpar seleção)', () => {
    const order: string[] = [];
    const mk = (id: string, scope: UiCommand['scope']): UiCommand => ({
      id,
      label: id,
      keys: ['Escape'],
      ...(scope ? { scope } : {}),
      run: () => void order.push(id),
    });
    const reg = new UiCommandRegistry().register(
      mk('app', undefined),
      mk('slides', 'slides'),
      mk('canvas', 'canvas'),
      mk('preview', 'preview'),
      mk('modal', 'modal'),
      mk('text', 'textEdit'),
    );
    expect(reg.forKey('Escape').map((c) => c.id)).toEqual(['preview', 'modal', 'text', 'canvas', 'slides', 'app']);
    const { store } = fixtureStore();
    // prévia aberta: só o escopo preview
    store.getState().setView({ preview: 'current' });
    expect(handleShortcut(key('Escape'), reg, envOf(store))).toBe('ran');
    // janela modal (do store): o Esc é da janela
    store.getState().setView({ preview: null });
    const close = store.getState().openModal('find');
    expect(handleShortcut(key('Escape'), reg, envOf(store))).toBe('ran');
    close();
    // sem prévia nem janela: textEdit (com keyWhen de verdade no E09) vence o palco
    expect(handleShortcut(key('Escape'), reg, envOf(store))).toBe('ran');
    expect(order).toEqual(['preview', 'modal', 'text']);
  });
});

describe('revisão 2: perfis de teclado, janelas modais, escopo de texto, atalhos ambíguos', () => {
  it('perfil "PowerPoint em português": negrito, sublinhado, salvar, selecionar tudo, localizar, substituir', () => {
    const reg = createRegistry();
    expect(reg.profile).toBe('pt');
    // o comando esperado está na tecla (as tarefas podem rotear por foco com `keyWhen`); sem
    // concorrente sem `keyWhen` na frente dele
    const first = (k: string): string | undefined => {
      const list = reg.forKey(k);
      return (list.find((c) => !c.keyWhen) ?? list[0])?.id;
    };
    expect(first('Ctrl+N')).toBe('text.bold');
    expect(first('Ctrl+S')).toBe('text.underline');
    expect(first('Ctrl+B')).toBe('file.save');
    // Selecionar Tudo: o do palco e o dos SLIDES (com o foco nas miniaturas — E14), cada um com o seu `keyWhen`
    expect(reg.forKey('Ctrl+T').map((c) => c.id)).toEqual(
      expect.arrayContaining(['object.selectAll', 'slide.selectAll']),
    );
    expect(first('Ctrl+L')).toBe('find.find');
    expect(first('Ctrl+U')).toBe('find.replace');
    expect(first('Ctrl+I')).toBe('text.italic');
    expect(first('Ctrl+K')).toBe('insert.link');
    // a dica mostra o atalho do perfil
    expect(reg.keysOf(reg.get('file.save')!)[0]).toBe('Ctrl+B');
    // perfil em inglês
    reg.setProfile('en');
    expect(first('Ctrl+B')).toBe('text.bold');
    expect(first('Ctrl+S')).toBe('file.save');
    expect(first('Ctrl+U')).toBe('text.underline');
    expect(reg.forKey('Ctrl+A').map((c) => c.id)).toEqual(
      expect.arrayContaining(['object.selectAll', 'slide.selectAll']),
    );
    expect(first('Ctrl+F')).toBe('find.find');
    expect(first('Ctrl+L')).toBe('text.alignLeft');
    expect(first('Ctrl+K')).toBe('insert.link');
    expect(reg.forKey('Ctrl+N')).toEqual([]);
  });

  it('Ctrl+K = Link (como no PowerPoint); Ação fica sem atalho; Link está na faixa', () => {
    const reg = createRegistry();
    expect(reg.get('insert.action')!.keys ?? []).toEqual([]);
    expect(ribbonItemIds().commands).toEqual(expect.arrayContaining(['insert.link', 'insert.action']));
  });

  it('nenhum par (tecla, escopo) repetido sem keyWhen, nos dois perfis', () => {
    const reg = createRegistry();
    for (const profile of ['pt', 'en'] as const) {
      const clashes: string[] = [];
      for (const [k, cmds] of reg.keyMap(profile)) {
        const byScope = new Map<string, UiCommand[]>();
        for (const c of cmds) byScope.set(c.scope ?? 'app', [...(byScope.get(c.scope ?? 'app') ?? []), c]);
        for (const [scope, list] of byScope) {
          if (list.length > 1 && list.some((c) => !c.keyWhen)) {
            clashes.push(`${profile} ${k} [${scope}]: ${list.map((c) => c.id).join(', ')}`);
          }
        }
      }
      expect(clashes).toEqual([]);
    }
  });

  it('janela modal do STORE (openModal): Ctrl+D e Delete não mexem no documento por trás', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    const close = store.getState().openModal('actions');
    expect(handleShortcut(key('d', { ctrlKey: true }), reg, env)).toBe('blocked');
    expect(handleShortcut(key('Delete'), reg, env)).toBe('none');
    expect(handleShortcut(key('m', { ctrlKey: true }), reg, env)).toBe('blocked');
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(4);
    expect(handleShortcut(key('F1', { ctrlKey: true }), reg, env)).toBe('ran'); // global
    close();
    expect(handleShortcut(key('d', { ctrlKey: true }), reg, env)).toBe('ran');
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(5);
  });

  it('prévia aberta: só o escopo preview; Ctrl+D não age no editor por trás', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    store.getState().setView({ preview: 'chapter' });
    expect(handleShortcut(key('d', { ctrlKey: true }), reg, env)).toBe('blocked');
    expect(handleShortcut(key('F5'), reg, env)).toBe('blocked'); // segurado: não recarrega a página
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(4);
  });

  it('campo de texto: comandos de escopo textEdit valem DENTRO dele (com keyWhen)', () => {
    const { store } = fixtureStore();
    let ran = 0;
    const reg = createRegistry([
      {
        id: 'test.leaveText',
        label: 'Sair da edição',
        keys: ['Escape'],
        scope: 'textEdit',
        keyWhen: (env) => env.store.getState().view.editingText !== null,
        run: () => void ran++,
      },
    ]);
    const env = envOf(store);
    const div = document.createElement('div');
    div.contentEditable = 'true';
    expect(handleShortcut(on(key('Escape'), div), reg, env)).toBe('none'); // não está editando
    store.getState().setView({ editingText: 'demo.s257/5' });
    expect(handleShortcut(on(key('Escape'), div), reg, env)).toBe('ran');
    expect(ran).toBe(1);
  });
});
