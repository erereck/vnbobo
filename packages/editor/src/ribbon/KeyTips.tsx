/**
 * KeyTips com o DOM (docs/EDITOR.md §3.2; letras em `keytips.ts`): a CAMADA que desenha as letras
 * sobre a faixa (`KeyTipLayer`) e o CONTROLADOR do teclado (`createKeyTipKeys`, ligado no App em
 * CAPTURA na janela, ANTES de qualquer outro ouvinte — a tecla consumida não chega a mais ninguém,
 * nem ao "começar a digitar substitui o texto" do palco):
 *
 * - Alt sozinho (apertar e soltar) ou F10 mostra/esconde as letras; o Alt solto é SEGURADO
 *   (medido no Edge com teclas do SISTEMA, `e2e/E03-window.ts --os-keys`: sem isso o navegador
 *   leva o foco do teclado para a barra dele e a letra seguinte não chega à página);
 * - Alt+letra SEGURANDO o Alt (Alt+C) = Alt, C — como no Office —, quando a tecla não é atalho
 *   de comando (Alt+Q/Alt+G = Pesquisar); Alt + teclado NUMÉRICO é código Alt do Windows (Alt+0233
 *   = é) e nunca vira KeyTip (`isNumpad`); Alt usado com o MOUSE (botão apertado — Alt+arrastar)
 *   não abre as letras, e o Alt solto é segurado (`pointer`);
 * - com as letras na tela, letra/dígito escolhe (letras de 2 caracteres esperam a 2ª), Backspace
 *   apaga a última, Esc volta um nível (grupo → aba → abas → fecha), Ctrl+tecla fecha e deixa o
 *   atalho rodar, clique em qualquer lugar fecha;
 * - escolher uma aba mostra as letras dos itens dela; um grupo recolhido ("Z…") abre o grupo; um
 *   comando RODA (planejado: "em breve" na barra); um controle recebe o foco (caixa) ou o clique.
 *
 * Alvos: elementos com `data-keytip-id` (`file`, `search`, `qat:<id>`, `tab:<id>`,
 * `command:<id>`, `control:<id>`, `group:<id>`) dentro de regiões `data-keytip-scope` (`title`,
 * `tabs`, `body`, `group:<id>`; `measure` = as cópias invisíveis da faixa, ignoradas).
 */
import { useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import { pendingNote, type UiCommandRegistry } from '../commands-ui/registry.ts';
import { shortcutOf } from '../commands-ui/shortcuts.ts';
import type { EditorStore, RibbonTabId } from '../doc/store.ts';
import type { RibbonControlRegistry } from './controls.ts';
import {
  KEYTIPS_EXT,
  KEYTIPS_ROOT,
  keyTipLetters,
  keyTipStateOf,
  matchKeyTip,
  rootKeyTips,
  tabKeyTips,
  itemKey,
  type KeyTipState,
  type TabKeyTips,
} from './keytips.ts';
import { currentTab, OPEN_GROUP_EXT, PEEK_EXT, visibleTabs } from './Ribbon.tsx';
import { QUICK_ACCESS, type RibbonItemDef, type RibbonTabDef } from './tabs.ts';

export interface KeyTipDeps {
  env: EditorEnv;
  registry: UiCommandRegistry;
  controls: RibbonControlRegistry;
}

const cache = new WeakMap<UiCommandRegistry, Map<RibbonTabId, TabKeyTips>>();

/** Letras de uma aba (memo por registro — os rótulos não mudam). */
export function tipsOfTab(tab: RibbonTabDef, registry: UiCommandRegistry, controls: RibbonControlRegistry): TabKeyTips {
  let byTab = cache.get(registry);
  if (!byTab) cache.set(registry, (byTab = new Map()));
  let tips = byTab.get(tab.id);
  if (!tips) {
    const labelOf = (it: RibbonItemDef): string =>
      'command' in it
        ? (registry.get(it.command)?.label ?? it.command)
        : (controls.get(it.control)?.label ?? it.control);
    tips = tabKeyTips(tab, labelOf);
    byTab.set(tab.id, tips);
  }
  return tips;
}

/** O elemento-alvo de uma KeyTip numa região (a região MAIS PRÓXIMA dele tem de ser `scope`). */
export function findKeyTipTarget(root: ParentNode, id: string, scopes: readonly string[]): HTMLElement | null {
  // os IDs não têm aspas (`command:text.bold`): entre aspas, `:` e `.` dispensam escape
  for (const el of root.querySelectorAll<HTMLElement>(`[data-keytip-id="${id}"]`)) {
    const scope = el.closest('[data-keytip-scope]')?.getAttribute('data-keytip-scope');
    if (scope && scopes.includes(scope)) return el;
  }
  return null;
}

/** Regiões de um nível. */
function scopesOf(state: KeyTipState): string[] {
  if (state.level === 'root') return ['title', 'tabs'];
  if (state.level === 'group') return [`group:${state.group ?? ''}`];
  return ['body'];
}

/** Letras VIVAS no nível (alvo → letras), só de alvos que existem na tela. */
export function activeKeyTips(deps: KeyTipDeps, state: KeyTipState, root: ParentNode = document): Map<string, string> {
  const { env, registry, controls } = deps;
  const out = new Map<string, string>();
  const scopes = scopesOf(state);
  const present = (id: string): boolean => findKeyTipTarget(root, id, scopes) !== null;
  if (state.level === 'root') {
    for (const [id, tip] of rootKeyTips(visibleTabs(env), QUICK_ACCESS)) if (present(id)) out.set(id, tip);
    return out;
  }
  const tab = currentTab(env);
  if (!tab) return out;
  const tips = tipsOfTab(tab, registry, controls);
  for (const g of tab.groups) {
    if (state.level === 'group' && g.id !== state.group) continue;
    const groupId = `group:${g.id}`;
    if (state.level === 'tab' && present(groupId)) {
      out.set(groupId, tips.groups.get(g.id) as string);
      continue;
    }
    for (const it of g.items) {
      const key = itemKey(it);
      const tip = tips.items.get(key);
      if (tip && present(key)) out.set(key, tip);
    }
  }
  return out;
}

export function openKeyTips(store: EditorStore): void {
  const st = store.getState();
  st.setView({ keyTips: true });
  st.setViewExt(KEYTIPS_EXT, KEYTIPS_ROOT);
}

export function closeKeyTips(store: EditorStore): void {
  const st = store.getState();
  if (st.view.keyTips) st.setView({ keyTips: false });
  st.setViewExt(KEYTIPS_EXT, undefined);
}

function pending(deps: KeyTipDeps, label: string, task: string): void {
  deps.env.store.getState().notify('info', `${label}: ${pendingNote({ pending: task })}.`);
}

/** Roda o alvo de uma KeyTip; devolve o próximo estado (`null` = fechar). */
function activate(deps: KeyTipDeps, state: KeyTipState, target: string, root: ParentNode): KeyTipState | null {
  const { env, registry, controls } = deps;
  const st = env.store.getState();
  const [kind, ...rest] = target.split(':');
  const id = rest.join(':');
  const el = findKeyTipTarget(root, target, scopesOf(state));
  switch (kind) {
    case 'tab':
      st.setView({ ribbonTab: id as RibbonTabId });
      return { level: 'tab', typed: '' };
    case 'group':
      st.setViewExt(OPEN_GROUP_EXT, id);
      return { level: 'group', group: id, typed: '' };
    case 'file':
      el?.click();
      return null;
    case 'search':
      (el?.querySelector('input') ?? el)?.focus();
      return null;
    case 'qat':
    case 'command': {
      const cmd = registry.get(id);
      st.setViewExt(OPEN_GROUP_EXT, undefined);
      if (st.view.ext[PEEK_EXT] !== undefined) st.setViewExt(PEEK_EXT, undefined);
      if (cmd?.pending) pending(deps, cmd.label, cmd.pending);
      else if (cmd) registry.run(id, env);
      return null;
    }
    case 'control': {
      const def = controls.get(id);
      if (!def || def.pending || !def.component) {
        if (def?.pending) pending(deps, def.label, def.pending);
        return null;
      }
      // faixa recolhida: a aba fica por cima (espiada) com o controle focado — sem isto ela sumia
      // junto com as letras e levava o controle recém-focado
      if (st.view.ribbonCollapsed) st.setViewExt(PEEK_EXT, true);
      const focusable = el?.querySelector<HTMLElement>(
        'input, textarea, [role="combobox"], button, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable?.matches('input, textarea, [role="combobox"]')) focusable.focus();
      else focusable?.click();
      return null;
    }
    default:
      return null;
  }
}

/** As letras podem aparecer agora? (projeto aberto, faixa na tela, sem janela modal nem prévia) */
function canShow(env: EditorEnv): boolean {
  const s = env.store.getState();
  return (
    s.doc !== null &&
    s.view.modals.length === 0 &&
    s.view.preview === null &&
    typeof document !== 'undefined' &&
    document.querySelector('[data-testid="ribbon"]') !== null
  );
}

/**
 * Tecla do teclado NUMÉRICO? Com o Alt segurando, os dígitos de lá são um CÓDIGO Alt do Windows
 * (Alt+0233 = é, Alt+0199 = Ç) — nunca as letras do Acesso Rápido (1 Salvar, 2 Desfazer, 3 Refazer):
 * o Office também não os trata como KeyTips.
 */
export function isNumpad(e: Pick<KeyboardEvent, 'code' | 'location'>): boolean {
  return e.location === 3 || (typeof e.code === 'string' && e.code.startsWith('Numpad'));
}

export interface KeyTipKeys {
  /** `true` = a tecla foi das KeyTips (o chamador faz `preventDefault` e não roda atalhos). */
  onKeyDown(e: KeyboardEvent): boolean;
  onKeyUp(e: KeyboardEvent): boolean;
  /** Clique/toque em qualquer lugar, janela perdeu o foco: fecha. */
  dismiss(): void;
  /**
   * Botão do ponteiro apertado (`true`: `pointerdown`, `pointermove` com botão) ou solto. Com o botão
   * apertado o Alt é modificador do MOUSE (Alt+arrastar = sem encaixe no palco): apertado ou solto no
   * meio do gesto, ele NÃO abre as letras (como no Office; pedido do E05, W5).
   */
  pointer(held: boolean): void;
}

/** Controlador do teclado das KeyTips (um por App). */
export function createKeyTipKeys(deps: () => KeyTipDeps, root: () => ParentNode = () => document): KeyTipKeys {
  let altArmed = false;
  let pointerHeld = false;
  /** O Alt apertado agora foi usado com o MOUSE (não abre as letras, mas o solto é segurado). */
  let altMouse = false;
  const store = (): EditorStore => deps().env.store;
  const state = (): KeyTipState | null => keyTipStateOf(store().getState().view);
  const set = (next: KeyTipState | null): void => {
    if (next) store().getState().setViewExt(KEYTIPS_EXT, next);
    else closeKeyTips(store());
  };
  const toggle = (): void => {
    if (state()) {
      store().getState().setViewExt(OPEN_GROUP_EXT, undefined);
      closeKeyTips(store());
    } else if (canShow(deps().env)) openKeyTips(store());
  };
  /**
   * Alt+letra SEGURANDO o Alt (como no Office: Alt+C = Alt, C): abre as letras já com a 1ª
   * digitada — só quando a tecla não é atalho de um comando (Alt+Q/Alt+G = Pesquisar, Alt+F10…)
   * e alguma letra do nível de cima começa com ela (senão o navegador fica com a tecla).
   */
  const chord = (e: KeyboardEvent): boolean => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.key.length !== 1 || isNumpad(e)) return false;
    const ch = keyTipLetters(e.key);
    const key = shortcutOf(e);
    if (!ch || !key || deps().registry.forKey(key).length > 0 || !canShow(deps().env)) return false;
    const m = matchKeyTip(ch, activeKeyTips(deps(), KEYTIPS_ROOT, root()));
    if (m.kind === 'none') return false;
    openKeyTips(store());
    set(m.kind === 'match' ? activate(deps(), KEYTIPS_ROOT, m.target, root()) : { ...KEYTIPS_ROOT, typed: ch });
    return true;
  };
  return {
    onKeyDown(e) {
      const plainAlt = e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey;
      if (e.key === 'Alt') {
        altArmed = plainAlt && !e.repeat && !pointerHeld;
        if (!e.repeat) altMouse = plainAlt && pointerHeld;
        return false;
      }
      altArmed = false;
      const cur = state();
      const noMods = !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!cur) {
        if (e.key === 'F10' && noMods && !e.shiftKey && canShow(deps().env)) {
          openKeyTips(store());
          return true;
        }
        return chord(e);
      }
      if (e.ctrlKey || e.metaKey) {
        set(null); // Ctrl+tecla fecha e o atalho roda (como no Office)
        return false;
      }
      if (e.altKey && isNumpad(e)) {
        // código Alt do Windows com as letras na tela (Alt, depois Alt+0233): as letras fecham e
        // os dígitos seguem para o campo, que recebe o caractere
        set(null);
        return false;
      }
      if (e.key === 'F10' || e.key === 'Tab') {
        set(null);
        return e.key === 'F10';
      }
      if (e.key === 'Escape') {
        if (cur.typed) set({ ...cur, typed: '' });
        else if (cur.level === 'group') {
          store().getState().setViewExt(OPEN_GROUP_EXT, undefined);
          set({ level: 'tab', typed: '' });
        } else if (cur.level === 'tab') set(KEYTIPS_ROOT);
        else set(null);
        return true;
      }
      if (e.key === 'Backspace') {
        set({ ...cur, typed: cur.typed.slice(0, -1) });
        return true;
      }
      const ch = e.key.length === 1 ? keyTipLetters(e.key) : '';
      if (!ch) return true; // outras teclas não digitam nada enquanto as letras estão na tela
      const typed = cur.typed + ch;
      const tips = activeKeyTips(deps(), cur, root());
      const m = matchKeyTip(typed, tips);
      if (m.kind === 'match') set(activate(deps(), cur, m.target, root()));
      else if (m.kind === 'partial') set({ ...cur, typed });
      // nenhuma: ignora a tecla (como o Office)
      return true;
    },
    onKeyUp(e) {
      if (e.key !== 'Alt') return false;
      const armed = altArmed;
      const withMouse = altMouse;
      altArmed = false;
      altMouse = false;
      // Alt usado com o mouse: as letras não abrem, mas o Alt solto é SEGURADO (senão o navegador leva
      // o foco do teclado para a barra dele)
      if (!armed) return withMouse;
      toggle();
      return true;
    },
    dismiss() {
      altArmed = false;
      if (state()) set(null);
    },
    pointer(held) {
      pointerHeld = held;
      if (held && altArmed) {
        altArmed = false;
        altMouse = true;
      }
    },
  };
}

interface Badge {
  id: string;
  tip: string;
  x: number;
  y: number;
}

const BADGE_STYLE = {
  position: 'fixed',
  transform: 'translate(-50%, 0)',
  padding: '0 4px',
  minWidth: '10px',
  textAlign: 'center',
  font: '600 11px/16px "Segoe UI", system-ui, sans-serif',
  color: '#FFFFFF',
  background: '#3B3A39',
  borderRadius: '2px',
  boxShadow: '0 1px 3px rgba(0,0,0,0.35)',
  pointerEvents: 'none',
  zIndex: 1_000_000,
} as const;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

/**
 * Retângulo de um alvo de KeyTip. A VAGA de um controle real da faixa (`data-control-slot`) é
 * `display: contents` — sem caixa (0 × 0 em 0,0): vale a UNIÃO das caixas dos filhos (descendo por
 * outros `display: contents`). Alvo sem caixa nenhuma numa página COM layout = fora da tela → `null`
 * (sem letra no canto); sem layout (happy-dom) fica o retângulo dele, para as letras existirem.
 */
export function keyTipBox(el: Element): Box | null {
  const own = el.getBoundingClientRect();
  if (own.width > 0 || own.height > 0) return own;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  const visit = (node: Element): void => {
    for (const child of node.children) {
      const r = child.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        left = Math.min(left, r.left);
        top = Math.min(top, r.top);
        right = Math.max(right, r.right);
        bottom = Math.max(bottom, r.bottom);
      } else visit(child);
    }
  };
  visit(el);
  if (left === Infinity) return el.ownerDocument.documentElement.clientWidth > 0 ? null : own;
  return { left, top, right, bottom, width: right - left, height: bottom - top };
}

/** As letras na tela (portal no `body`, por cima de tudo, inclusive dos grupos recolhidos). */
export function KeyTipLayer({ registry, controls }: { registry: UiCommandRegistry; controls: RibbonControlRegistry }) {
  const env = useEditorEnv();
  const state = useEditor((s) => keyTipStateOf(s.view));
  const tab = useEditor((s) => s.view.ribbonTab);
  const openGroup = useEditor((s) => s.view.ext[OPEN_GROUP_EXT]);
  const [badges, setBadges] = useState<readonly Badge[]>([]);

  useLayoutEffect(() => {
    if (!state) {
      setBadges([]);
      return;
    }
    const scopes = scopesOf(state);
    const compute = (): void => {
      const tips = activeKeyTips({ env, registry, controls }, state);
      const next: Badge[] = [];
      for (const [id, tip] of tips) {
        if (state.typed && !tip.startsWith(state.typed)) continue;
        const el = findKeyTipTarget(document, id, scopes);
        const r = el ? keyTipBox(el) : null;
        if (!r) continue;
        const below = id.startsWith('tab:') || id === 'file' || id.startsWith('qat:') || id === 'search';
        next.push({ id, tip, x: r.left + r.width / 2, y: below ? r.bottom - 8 : r.bottom - 12 });
      }
      setBadges(next);
    };
    compute();
    // o grupo recolhido abre por um portal posicionado depois: medir de novo no quadro seguinte
    const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(compute) : 0;
    window.addEventListener('resize', compute);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('resize', compute);
    };
  }, [state, tab, openGroup, env, registry, controls]);

  if (!state || typeof document === 'undefined') return null;
  return createPortal(
    <div data-testid="keytips" data-level={state.level} aria-hidden="true">
      {badges.map((b) => (
        <span
          key={b.id}
          data-keytip-badge={b.tip}
          data-keytip-for={b.id}
          style={{ ...BADGE_STYLE, left: b.x, top: b.y }}
        >
          {b.tip}
        </span>
      ))}
    </div>,
    document.body,
  );
}
