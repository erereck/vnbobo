/**
 * Janela, faixa e comandos de interface (E03), sem React: atalhos pela posição (ABNT2), tabela
 * pt-BR completa, KeyTips (sem prefixo, todas apontando para algo registrado), faixa adaptativa em
 * etapas, Pesquisar (índice e ordem), regiões dos menus de contexto, preferências por pessoa,
 * contagem de avisos e janela de aplicativo.
 */
import { describe, expect, it } from 'vitest';
import type { EditorEnv } from '../src/app/env.tsx';
import { menuItems, type MenuId } from '../src/app/menus/contrib.ts';
import { menuZoneAt, prepareZone } from '../src/app/menus/zones.ts';
import {
  applyStoredPrefs,
  chooseKeyboardProfile,
  dismiss,
  formatLength,
  isDismissed,
  loadPrefs,
  parseLength,
  persistViewPrefs,
  savePrefs,
  storedKeyboardProfile,
  UNITS_EXT,
  unitsOf,
  type PrefsStorage,
} from '../src/app/preferences.ts';
import { BUILTIN_COMMANDS, createRegistry, PLANNED_COMMANDS } from '../src/commands-ui/builtin.ts';
import { keysOf, UiCommandRegistry, type UiCommand } from '../src/commands-ui/registry.ts';
import { displayShortcut, handleShortcut, isAppWindow, shortcutOf } from '../src/commands-ui/shortcuts.ts';
import { orderedSlideIds } from '../src/doc/model.ts';
import { stagePlan } from '../src/ribbon/adaptive.ts';
import { createControlRegistry } from '../src/ribbon/controls.ts';
import {
  assignKeyTips,
  GROUP_KEYTIP_PREFIX,
  isPrefixFree,
  itemKey,
  ITEM_KEYTIPS,
  keyTipLetters,
  keyTipStateOf,
  KEYTIPS_EXT,
  matchKeyTip,
  rootKeyTips,
  tabKeyTips,
} from '../src/ribbon/keytips.ts';
import { buildSearchIndex, normalizeSearch, searchEntries } from '../src/ribbon/search.ts';
import { QUICK_ACCESS, RIBBON_TABS, type RibbonItemDef } from '../src/ribbon/tabs.ts';
import { setWarnings, warningsOf } from '../src/status/warnings.ts';
import { fixtureStore } from './support.ts';

const envOf = (store: EditorEnv['store']): EditorEnv => ({ store, source: null, assets: null });

/** Armazenamento falso (e um que lança, como numa janela com dados bloqueados). */
function memoryStorage(): PrefsStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
}
const throwingStorage: PrefsStorage = {
  getItem: () => {
    throw new Error('bloqueado');
  },
  setItem: () => {
    throw new Error('bloqueado');
  },
};

describe('atalhos pela POSIÇÃO da tecla (ABNT2) e tabela do PowerPoint em português', () => {
  const ev = (key: string, code: string, mods: { ctrl?: boolean; shift?: boolean } = {}) => ({
    key,
    code,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: false,
    metaKey: false,
  });

  it('[ ] < > e \\ pelo `code`; o resto pelo `key`; sem `code`, o `key`', () => {
    // ABNT2: à direita do P fica a tecla MORTA ´ (key = Dead) — é a posição do [ americano
    expect(shortcutOf(ev('Dead', 'BracketLeft', { ctrl: true }))).toBe('Ctrl+[');
    // ABNT2: o "[" fica onde o americano tem o "]" (posição física, como as teclas virtuais do Office)
    expect(shortcutOf(ev('[', 'BracketRight', { ctrl: true }))).toBe('Ctrl+]');
    expect(shortcutOf(ev(']', 'Backslash', { ctrl: true }))).toBe('Ctrl+\\');
    // Ctrl+Shift+> e < (fonte maior/menor): mesma tecla nos dois teclados
    expect(shortcutOf(ev('>', 'Period', { ctrl: true, shift: true }))).toBe('Ctrl+Shift+>');
    expect(shortcutOf(ev('<', 'Comma', { ctrl: true, shift: true }))).toBe('Ctrl+Shift+<');
    expect(shortcutOf(ev(',', 'Comma', { ctrl: true }))).toBe('Ctrl+,');
    // letras e o resto continuam pelo caractere
    expect(shortcutOf(ev('n', 'KeyN', { ctrl: true }))).toBe('Ctrl+N');
    expect(shortcutOf(ev('=', 'Equal', { ctrl: true }))).toBe('Ctrl+=');
    expect(shortcutOf({ key: ']', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toBe('Ctrl+]');
  });

  it('atalho como TEXTO da interface (dicas, menus, Pesquisar): setas e Espaço por nome', () => {
    expect(displayShortcut('Ctrl+ArrowUp')).toBe('Ctrl+↑');
    expect(displayShortcut('Alt+ArrowLeft')).toBe('Alt+←');
    expect(displayShortcut('Ctrl+Space')).toBe('Ctrl+Espaço');
    expect(displayShortcut('PageDown')).toBe('Page Down');
    expect(displayShortcut('Ctrl+Shift+>')).toBe('Ctrl+Shift+>');
    expect(displayShortcut('Ctrl+=')).toBe('Ctrl+=');
    expect(displayShortcut('F5')).toBe('F5');
  });

  it('a tecla do ABNT2 chega ao comando certo (Ctrl+´ = posição do "[" = Diminuir Fonte)', () => {
    const { store } = fixtureStore();
    const shrink: UiCommand = {
      id: 'test.shrink',
      label: 'Diminuir',
      keys: ['Ctrl+['],
      run: () => store.getState().notify('info', 'diminuiu'),
    };
    const reg = new UiCommandRegistry().register(shrink);
    const e = new KeyboardEvent('keydown', { key: 'Dead', code: 'BracketLeft', ctrlKey: true, cancelable: true });
    expect(handleShortcut(e, reg, envOf(store))).toBe('ran');
    expect(store.getState().messages.at(-1)?.text).toBe('diminuiu');
  });

  it('Ctrl+Espaço chega como "Ctrl+Space" (com e sem `code`) e roda o comando (Pedido do E09)', () => {
    // antes: o `key` ' ' tem 1 caractere e virava "Ctrl+ " — Limpar Formatação nunca casava
    expect(shortcutOf(ev(' ', 'Space', { ctrl: true }))).toBe('Ctrl+Space');
    expect(shortcutOf({ key: ' ', ctrlKey: true, shiftKey: false, altKey: false, metaKey: false })).toBe('Ctrl+Space');
    expect(shortcutOf(ev(' ', 'Space', { shift: true }))).toBe('Shift+Space');
    const { store } = fixtureStore();
    const clear: UiCommand = {
      id: 'test.clear',
      label: 'Limpar',
      keys: ['Ctrl+Space'],
      run: () => store.getState().notify('info', 'limpou'),
    };
    const reg = new UiCommandRegistry().register(clear);
    const e = new KeyboardEvent('keydown', { key: ' ', code: 'Space', ctrlKey: true, cancelable: true });
    expect(handleShortcut(e, reg, envOf(store))).toBe('ran');
    expect(store.getState().messages.at(-1)?.text).toBe('limpou');
  });

  /**
   * A TABELA de atalhos é do E03 (`PLANNED_COMMANDS`); a tarefa que entrega o comando copia as
   * teclas. O pedido ao E09 (alinhar à esquerda no perfil pt = Ctrl+Q; fonte ±1 = Ctrl+] / Ctrl+[)
   * já foi atendido: nenhuma divergência é tolerada. Pedido NOVO de troca de tecla entra aqui com
   * o ID até a tarefa dona copiar (CONTRACT, E03 › Pedidos).
   */
  const KEY_REQUESTS_OPEN: readonly string[] = [];

  it('tabela pt COMPLETA (planejada): negrito, sublinhado, salvar, selecionar tudo, localizar, substituir, alinhar, agrupar', () => {
    const planned = new UiCommandRegistry('pt').register(...BUILTIN_COMMANDS, ...PLANNED_COMMANDS);
    const first = (r: UiCommandRegistry, k: string): string | undefined => r.forKey(k).find((c) => !c.keyWhen)?.id;
    const pt: Record<string, string> = {
      'Ctrl+N': 'text.bold',
      'Ctrl+I': 'text.italic',
      'Ctrl+S': 'text.underline',
      'Ctrl+B': 'file.save',
      'Ctrl+T': 'object.selectAll',
      'Ctrl+A': 'object.selectAll',
      'Ctrl+L': 'find.find',
      'Ctrl+U': 'find.replace',
      'Ctrl+Q': 'text.alignLeft',
      'Ctrl+E': 'text.alignCenter',
      'Ctrl+R': 'text.alignRight',
      'Ctrl+J': 'text.justify',
      'Ctrl+G': 'object.group',
      'Ctrl+Shift+G': 'object.ungroup',
      'Ctrl+K': 'insert.link',
      'Ctrl+Shift+>': 'text.grow',
      'Ctrl+]': 'text.grow',
      'Ctrl+[': 'text.shrink',
    };
    for (const [k, id] of Object.entries(pt)) expect(first(planned, k), `pt ${k}`).toBe(id);
    planned.setProfile('en');
    const en: Record<string, string> = {
      'Ctrl+B': 'text.bold',
      'Ctrl+U': 'text.underline',
      'Ctrl+S': 'file.save',
      'Ctrl+A': 'object.selectAll',
      'Ctrl+F': 'find.find',
      'Ctrl+H': 'find.replace',
      'Ctrl+L': 'text.alignLeft',
      'Ctrl+G': 'object.group',
    };
    for (const [k, id] of Object.entries(en)) expect(first(planned, k), `en ${k}`).toBe(id);
    expect(planned.forKey('Ctrl+Q')).toEqual([]);
    // no registro do app (com os reais das tarefas, que podem rotear por foco com `keyWhen`) o
    // essencial continua na tecla certa, e a Pesquisa tem Alt+G (pt) / Alt+Q (en)
    const app = createRegistry();
    for (const k of ['Ctrl+N', 'Ctrl+S', 'Ctrl+B', 'Ctrl+T', 'Ctrl+L', 'Ctrl+U', 'Ctrl+K', 'Alt+G'])
      expect(
        app.forKey(k).map((c) => c.id),
        `app pt ${k}`,
      ).toContain(pt[k] ?? 'app.search');
    app.setProfile('en');
    expect(app.forKey('Alt+Q').map((c) => c.id)).toContain('app.search');
  });

  it('comandos reais usam as MESMAS teclas da tabela planejada (fora os pedidos abertos)', () => {
    const app = createRegistry();
    const diverging: string[] = [];
    for (const p of PLANNED_COMMANDS) {
      const real = app.get(p.id);
      if (!real || real.pending) continue;
      for (const profile of ['pt', 'en'] as const) {
        if (keysOf(real, profile).join() !== keysOf(p, profile).join()) diverging.push(`${p.id} (${profile})`);
      }
    }
    const unexpected = diverging.filter((d) => !KEY_REQUESTS_OPEN.some((id) => d.startsWith(`${id} `)));
    expect(unexpected).toEqual([]);
  });

  it('"Desfazer <rótulo>" na dica do Acesso Rápido', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    const undo = reg.get('edit.undo')!;
    expect(undo.describe?.(env)).toBe('Desfazer');
    expect(handleShortcut(new KeyboardEvent('keydown', { key: 'd', ctrlKey: true }), reg, env)).toBe('ran');
    const label = store.getState().undoLabel();
    expect(label).toBeTruthy();
    expect(undo.describe?.(env)).toBe(`Desfazer ${label}`);
    store.getState().undo();
    expect(reg.get('edit.redo')!.describe?.(env)).toBe(`Refazer ${label}`);
  });

  it('janela de aplicativo (--app) = display-mode standalone (medido no Edge)', () => {
    const win = (matches: boolean) => ({
      matchMedia: (q: string) => ({ matches: matches && q.includes('standalone') }),
    });
    expect(isAppWindow(win(true) as unknown as Window)).toBe(true);
    expect(isAppWindow(win(false) as unknown as Window)).toBe(false);
    expect(
      isAppWindow({
        matchMedia: () => {
          throw new Error('x');
        },
      } as unknown as Window),
    ).toBe(false);
  });
});

describe('KeyTips', () => {
  const reg = createRegistry();
  const controls = createControlRegistry();
  const labelOf = (it: RibbonItemDef): string =>
    'command' in it ? (reg.get(it.command)?.label ?? '') : (controls.get(it.control)?.label ?? '');

  it('letras só A–Z/0–9 sem acento', () => {
    expect(keyTipLetters('Área de Transferência')).toBe('AREADETRANSFERENCIA');
    expect(keyTipLetters('100%')).toBe('100');
  });

  it('atribuição: única → 1 letra; repetida → 2 letras; nunca uma é prefixo de outra; fixas respeitadas', () => {
    const tips = assignKeyTips(
      [
        { key: 'a', label: 'Colar' },
        { key: 'b', label: 'Copiar' },
        { key: 'c', label: 'Recortar' },
        { key: 'd', label: 'Negrito', fixed: '1' },
        { key: 'e', label: 'Zoom' },
      ],
      new Set(['Z']),
    );
    expect(tips.get('c')).toBe('R');
    expect(tips.get('d')).toBe('1');
    expect(tips.get('a')).toHaveLength(2);
    expect(tips.get('a')?.[0]).toBe('C');
    expect(tips.get('e')?.[0]).not.toBe('Z');
    expect(isPrefixFree([...tips.values()])).toBe(true);
  });

  it('cada aba: itens sem prefixo comum, nenhum começa com o "Z" dos grupos, N/I/S = 1/2/3; todos os alvos existem', () => {
    for (const tab of RIBBON_TABS) {
      const { items, groups } = tabKeyTips(tab, labelOf);
      const all = [...items.values(), ...groups.values()];
      expect(isPrefixFree(all), `aba ${tab.id}: ${all.join(' ')}`).toBe(true);
      for (const [key, tip] of items) {
        expect(tip.startsWith(GROUP_KEYTIP_PREFIX), `${tab.id} ${key}`).toBe(false);
        const [kind, id] = key.split(/:(.*)/) as [string, string];
        expect(kind === 'command' ? reg.get(id) : controls.get(id), key).toBeTruthy();
      }
      for (const tip of groups.values()) expect(tip.startsWith(GROUP_KEYTIP_PREFIX)).toBe(true);
      // todo item da aba tem letra; todo grupo também
      expect(items.size).toBe(new Set(tab.groups.flatMap((g) => g.items.map(itemKey))).size);
      expect(groups.size).toBe(tab.groups.length);
    }
    const home = tabKeyTips(RIBBON_TABS[0]!, labelOf).items;
    expect([
      home.get('command:text.bold'),
      home.get('command:text.italic'),
      home.get('command:text.underline'),
    ]).toEqual(Object.values(ITEM_KEYTIPS).slice(0, 3));
  });

  it('nível de cima: abas (inclusive contextuais), Arquivo, Acesso Rápido e Pesquisar sem prefixo comum', () => {
    const root = rootKeyTips(RIBBON_TABS, QUICK_ACCESS);
    expect(root.size).toBe(RIBBON_TABS.length + QUICK_ACCESS.length + 2);
    expect(isPrefixFree([...root.values()])).toBe(true);
    expect(root.get('tab:home')).toBe('C');
    expect(root.get('file')).toBe('A');
    expect(root.get(`qat:${QUICK_ACCESS[0]}`)).toBe('1');
    for (const id of QUICK_ACCESS) expect(reg.get(id), id).toBeTruthy();
  });

  it('letras digitadas: inteira, começo (espera a 2ª) ou nenhuma (ignora)', () => {
    const tips = new Map([
      ['x', 'FO'],
      ['y', 'C'],
    ]);
    expect(matchKeyTip('C', tips)).toEqual({ kind: 'match', target: 'y' });
    expect(matchKeyTip('F', tips)).toEqual({ kind: 'partial' });
    expect(matchKeyTip('FO', tips)).toEqual({ kind: 'match', target: 'x' });
    expect(matchKeyTip('Q', tips)).toEqual({ kind: 'none' });
  });

  it('estado no store: `view.keyTips` + `view.ext.keyTips` (estável)', () => {
    const { store } = fixtureStore();
    expect(keyTipStateOf(store.getState().view)).toBeNull();
    store.getState().setView({ keyTips: true });
    const a = keyTipStateOf(store.getState().view);
    expect(a).toEqual({ level: 'root', typed: '' });
    expect(keyTipStateOf(store.getState().view)).toBe(a); // mesma referência (seletor estável)
    store.getState().setViewExt(KEYTIPS_EXT, { level: 'tab', typed: '' });
    expect(keyTipStateOf(store.getState().view)?.level).toBe('tab');
  });
});

describe('faixa adaptativa em ETAPAS', () => {
  it('encolhe (grandes → pequenos → só ícone) antes de recolher; prioridade primeiro; da direita entre iguais', () => {
    // 3 grupos: [etapa0, etapa1, etapa2]
    const w = [
      [200, 160, 120],
      [300, 240, 200],
      [250, 250, 150],
    ];
    expect(stagePlan(w, 1000)).toEqual([0, 0, 0]);
    // falta 60: a etapa 1 do grupo da DIREITA que encolhe (o 2º; o 3º não muda na etapa 1)
    expect(stagePlan(w, 690)).toEqual([0, 1, 0]);
    // falta mais: etapa 1 em TODOS os que encolhem, depois a etapa 2 da direita para a esquerda
    expect(stagePlan(w, 600)).toEqual([1, 1, 2]);
    // só recolhe (3) quando encolher todos não bastou — e o da direita primeiro
    expect(stagePlan(w, 400, 76)).toEqual([2, 2, 3]);
    // prioridade: o de collapseFirst maior encolhe e recolhe antes
    expect(stagePlan(w, 690, 76, [2, 0, 0])).toEqual([1, 1, 0]);
    expect(stagePlan([[0, 0, 0]], 0)).toEqual([0]); // sem medida (happy-dom): nada muda
  });

  it('a largura do botão RECOLHIDO medida (4ª entrada) vale no lugar da estimativa', () => {
    // Celular, 800 px (medido no Edge): o botão recolhido de verdade tem ~95 px ("Área de
    // Transferência ▾" em duas linhas), não os 76 da estimativa — com a estimativa a faixa sobrava
    // 12 px além da janela e o último grupo saía cortado
    const w = [
      [300, 220, 160, 95],
      [330, 330, 330, 95],
      [280, 200, 120, 95],
    ];
    const p = [0, -1, 3];
    // estimativa (sem a 4ª entrada): 76 + 330 + 76 = 482 "cabe" em 500 — medido, 95 + 330 + 95 = 520 não
    expect(
      stagePlan(
        w.map((x) => x.slice(0, 3)),
        500,
        76,
        p,
      ),
    ).toEqual([3, 0, 3]);
    expect(stagePlan(w, 500, 76, p)).toEqual([3, 3, 3]);
    // medida 0 (cópia ainda sem caixa) = a estimativa
    expect(stagePlan([[300, 220, 160, 0]], 100)).toEqual([3]);
  });

  it('Fonte (linhas só com ícone, `collapseFirst` −1) é a ÚLTIMA a recolher; Edição (3) a primeira', () => {
    const w = [
      [300, 220, 160], // Área de Transferência (0)
      [330, 330, 330], // Fonte: mesmas larguras nas etapas (−1)
      [280, 200, 120], // Edição (3)
    ];
    const p = [0, -1, 3];
    expect(stagePlan(w, 620, 76, p)).toEqual([2, 0, 2]);
    expect(stagePlan(w, 600, 76, p)).toEqual([2, 0, 3]);
    expect(stagePlan(w, 500, 76, p)).toEqual([3, 0, 3]);
    expect(stagePlan(w, 200, 76, p)).toEqual([3, 3, 3]);
    // na faixa de verdade: Fonte e Parágrafo marcados para recolher por último
    const home = RIBBON_TABS[0]!.groups;
    for (const id of ['font', 'paragraph']) {
      const g = home.find((x) => x.id === id)!;
      expect(g.collapseFirst ?? 0, id).toBeLessThan(
        Math.min(
          ...home.filter((x) => x !== g && !['font', 'paragraph'].includes(x.id)).map((x) => x.collapseFirst ?? 0),
        ),
      );
    }
  });
});

describe('Pesquisar comandos', () => {
  const index = buildSearchIndex(createRegistry(), createControlRegistry());

  it('acha comandos e CONTROLES, com o lugar na faixa; sem acento nem caixa; planejados por último no empate', () => {
    expect(normalizeSearch('  Transição  PARA ')).toBe('transicao para');
    const negrito = searchEntries(index, 'negr');
    expect(negrito[0]).toMatchObject({ kind: 'command', id: 'text.bold' });
    expect(negrito[0]?.location).toMatchObject({ tab: 'home', groupLabel: 'Fonte' });
    const fonte = searchEntries(index, 'fonte');
    expect(fonte.map((e) => `${e.kind}:${e.id}`)).toContain('control:font.family');
    expect(searchEntries(index, 'opcoes')[0]).toMatchObject({ kind: 'command', id: 'file.options' });
    expect(searchEntries(index, 'novo slide')[0]?.id).toBe('slide.new');
    // "Próximo slide" (PageDown e ↓) aparece uma vez
    expect(searchEntries(index, 'proximo slide').filter((e) => e.label === 'Próximo slide')).toHaveLength(1);
    expect(searchEntries(index, '   ')).toEqual([]);
    expect(searchEntries(index, 'xyzzy')).toEqual([]);
  });

  it('todas as palavras precisam aparecer; limite de resultados', () => {
    expect(searchEntries(index, 'slide').length).toBeLessThanOrEqual(12);
    const del = searchEntries(index, 'excluir slide').map((e) => e.id);
    expect(del[0]).toBe('slide.delete');
    expect(del).not.toContain('object.delete');
  });
});

describe('menus de contexto: regiões', () => {
  it('miniaturas (slide/seção), palco (objeto × slide), painéis; `data-menu` explícito vence', () => {
    const { store } = fixtureStore();
    const root = document.createElement('div');
    root.innerHTML = `
      <div data-testid="thumbnails"><div role="button" aria-expanded="true"><span id="sec">Seção</span></div>
        <div role="option" data-slide="demo.s257"><span id="thumb">2</span></div></div>
      <div data-testid="slide-canvas"><div id="stage"></div></div>
      <ul data-testid="selection-pane"><li id="row">Forma</li></ul>
      <div data-menu="animationPane"><span id="anim">efeito</span></div>
      <div data-menu="thumbnails" data-slide="demo.s258"><span id="marked">3</span></div>
      <div id="ribbon"></div>`;
    document.body.append(root);
    const at = (id: string) => menuZoneAt(document.getElementById(id), store);
    expect(at('thumb')).toEqual({ menu: 'thumbnails', slide: 'demo.s257' });
    expect(at('sec')).toEqual({ menu: 'section' });
    expect(at('stage')).toEqual({ menu: 'canvas' });
    store.getState().select({ objects: ['demo.s256/3'] });
    expect(at('stage')).toEqual({ menu: 'object' });
    expect(at('row')).toEqual({ menu: 'selectionPane' });
    expect(at('anim')).toEqual({ menu: 'animationPane' });
    // miniatura com `data-menu` explícito (como a faixa de miniaturas marca) leva o slide junto
    expect(at('marked')).toEqual({ menu: 'thumbnails', slide: 'demo.s258' });
    expect(at('ribbon')).toBeNull();
    // botão direito numa miniatura FORA da seleção a seleciona (como o PowerPoint)
    prepareZone({ menu: 'thumbnails', slide: 'demo.s257' }, store);
    expect(store.getState().selection.slides).toEqual(['demo.s257']);
    expect(store.getState().view.focus).toBe('slides');
    root.remove();
  });

  it('todo item de menu (todas as regiões) aponta para um comando registrado', () => {
    const reg = createRegistry();
    const ids: MenuId[] = ['canvas', 'object', 'thumbnails', 'section', 'selectionPane', 'animationPane'];
    const missing = ids.flatMap((m) => menuItems(m)).filter((i) => !reg.get(i.command));
    expect(missing).toEqual([]);
  });
});

describe('preferências por pessoa (navegador)', () => {
  it('guarda/lê perfil, guia Desenvolvedor, unidades, faixa recolhida, painéis e dicas; ignora lixo', () => {
    const mem = memoryStorage();
    const { store } = fixtureStore();
    chooseKeyboardProfile(store, 'en', mem);
    expect(store.getState().view.keyboardProfile).toBe('en');
    expect(storedKeyboardProfile(mem)).toBe('en');
    expect(savePrefs({ developer: true, units: 'in', panels: { thumbnails: 300 } }, mem)).toBe(true);
    savePrefs({ panels: { notes: 120 } }, mem);
    expect(loadPrefs(mem)).toEqual({ developer: true, units: 'in', panels: { thumbnails: 300, notes: 120 } });
    dismiss('x', mem);
    expect(isDismissed('x', mem)).toBe(true);
    // abrir o app aplica
    const other = fixtureStore().store;
    applyStoredPrefs(other, mem);
    expect(other.getState().view).toMatchObject({ keyboardProfile: 'en', developer: true });
    expect(unitsOf(other.getState().view)).toBe('in');
    // lixo no armazenamento vira padrão
    mem.data.set('novelo.editor.prefs', '{"units":"km","panels":{"task":-3,"notes":"a"},"developer":1}');
    expect(loadPrefs(mem)).toEqual({ panels: {} });
    mem.data.set('novelo.editor.prefs', '{quebrado');
    expect(loadPrefs(mem)).toEqual({});
  });

  it('Ctrl+F1, guia Desenvolvedor e unidades mudados na janela ficam guardados', () => {
    const mem = memoryStorage();
    const { store } = fixtureStore();
    const stop = persistViewPrefs(store, mem);
    store.getState().setView({ ribbonCollapsed: true });
    store.getState().setView({ developer: true });
    store.getState().setViewExt(UNITS_EXT, 'pt');
    store.getState().setView({ focus: 'canvas' }); // não é preferência
    expect(loadPrefs(mem)).toEqual({ ribbonCollapsed: true, developer: true, units: 'pt' });
    stop();
    store.getState().setView({ ribbonCollapsed: false });
    expect(loadPrefs(mem).ribbonCollapsed).toBe(true);
  });

  it('armazenamento bloqueado: nada quebra, vale só na sessão', () => {
    const { store } = fixtureStore();
    expect(storedKeyboardProfile(throwingStorage)).toBeNull();
    expect(loadPrefs(throwingStorage)).toEqual({});
    expect(savePrefs({ developer: true }, throwingStorage)).toBe(false);
    chooseKeyboardProfile(store, 'en', throwingStorage);
    expect(store.getState().view.keyboardProfile).toBe('en');
    expect(() => applyStoredPrefs(store, throwingStorage)).not.toThrow();
    expect(isDismissed('x', null)).toBe(false);
  });

  it('medidas na interface: cm com vírgula (padrão), polegadas, pontos; e de volta', () => {
    expect(formatLength(72, 'cm')).toBe('2,54 cm');
    expect(formatLength(72, 'in')).toBe('1 "');
    expect(formatLength(13.5, 'pt')).toBe('13,5 pt');
    expect(parseLength('2,54', 'cm')).toBeCloseTo(72, 6);
    expect(parseLength('1"', 'cm')).toBeCloseTo(72, 6);
    expect(parseLength('20 pt', 'cm')).toBe(20);
    expect(parseLength('3 cm', 'in')).toBeCloseTo(85.0394, 3);
    expect(parseLength('abc', 'cm')).toBeNull();
  });
});

describe('avisos na barra de status', () => {
  it('resumo publicado no store (estável); igual não muda a visão', () => {
    const { store } = fixtureStore();
    expect(warningsOf(store.getState().view)).toBeNull();
    setWarnings(store, { count: 3, source: 'open' });
    const view = store.getState().view;
    expect(warningsOf(view)).toEqual({ count: 3, source: 'open' });
    setWarnings(store, { count: 3, source: 'open' });
    expect(store.getState().view).toBe(view);
    setWarnings(store, null);
    expect(warningsOf(store.getState().view)).toBeNull();
  });
});

describe('comandos da janela', () => {
  it('Opções abre a janela (visão); JSON do Objeto alterna o painel; Pesquisar é global', () => {
    const { store } = fixtureStore();
    const reg = createRegistry();
    const env = envOf(store);
    expect(reg.run('file.options', env)).toBe(true);
    expect(store.getState().view.ext['options.open']).toBe(true);
    expect(reg.run('dev.inspector', env)).toBe(true);
    expect(store.getState().view.taskPane).toBe('inspector');
    expect(reg.get('dev.inspector')!.checked?.(env)).toBe(true);
    reg.run('dev.inspector', env);
    expect(store.getState().view.taskPane).toBeNull();
    const search: UiCommand = reg.get('app.search')!;
    expect(search.global).toBe(true);
    // nada disto mexe no documento
    expect(orderedSlideIds(store.getState().doc!.project)).toHaveLength(4);
    expect(store.getState().history.past).toHaveLength(0);
  });
});
